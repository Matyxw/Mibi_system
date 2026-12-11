#!/usr/bin/env node
import fs from 'node:fs';
import {
  buildBackupManifest,
  normalizePgDumpSql,
  planGfsRetention,
  validateAgePublicKey,
  verifyManifestConsistency
} from './lib/backup-utils.mjs';

function parseFlags(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      continue;
    }
    const eqIdx = token.indexOf('=');
    if (eqIdx !== -1) {
      flags.set(token.slice(2, eqIdx), token.slice(eqIdx + 1));
      continue;
    }
    const key = token.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags.set(key, next);
      i++;
    } else {
      flags.set(key, 'true');
    }
  }
  return flags;
}

function requireFlag(flags, name) {
  const val = flags.get(name);
  if (typeof val !== 'string' || val.trim() === '') {
    throw new Error(`Falta el argumento obligatorio --${name}`);
  }
  return val;
}

function parseBoolFlag(value) {
  return String(value).trim().toLowerCase() === 'true';
}

function extractAssetNames(parsedJson) {
  if (Array.isArray(parsedJson)) {
    return parsedJson
      .map((entry) => {
        if (typeof entry === 'string') return entry;
        if (entry && typeof entry === 'object' && typeof entry.name === 'string') return entry.name;
        return null;
      })
      .filter((v) => typeof v === 'string');
  }
  if (parsedJson && typeof parsedJson === 'object' && Array.isArray(parsedJson.assets)) {
    return extractAssetNames(parsedJson.assets);
  }
  throw new TypeError('El JSON de assets debe ser un arreglo de nombres o { assets: [...] }.');
}

function cmdHash(flags) {
  const inputPath = requireFlag(flags, 'input');
  const rawSql = fs.readFileSync(inputPath, 'utf8');
  const { canonicalSha256 } = normalizePgDumpSql(rawSql);
  process.stdout.write(`${canonicalSha256}\n`);
}

function cmdValidateAgeKey() {
  const key = process.env.BACKUP_AGE_PUBLIC_KEY ?? '';
  const result = validateAgePublicKey(key);
  if (!result.valid) {
    process.stderr.write(`ERROR: ${result.reason}\n`);
    process.exit(1);
  }
  process.stdout.write('OK: BACKUP_AGE_PUBLIC_KEY válida\n');
}

function readJsonFile(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8').replace(/^\uFEFF/, ''));
}

function cmdPlanGfs(flags) {
  const assetsJsonPath = requireFlag(flags, 'assets-json');
  const parsed = readJsonFile(assetsJsonPath);
  const allAssetNames = extractAssetNames(parsed);
  const allAssetSet = new Set(allAssetNames);

  const options = {};
  if (flags.has('daily')) options.dailyKeep = Number(flags.get('daily'));
  if (flags.has('weekly')) options.weeklyKeep = Number(flags.get('weekly'));
  if (flags.has('monthly')) options.monthlyKeep = Number(flags.get('monthly'));

  const plan = planGfsRetention(allAssetNames, options);
  const toDelete = [];
  for (const expiredAsset of plan.remove) {
    toDelete.push(expiredAsset);
    const pairedManifest = `${expiredAsset}.manifest.json`;
    if (allAssetSet.has(pairedManifest)) {
      toDelete.push(pairedManifest);
    }
  }

  for (const line of toDelete) {
    process.stdout.write(`${line}\n`);
  }
}

function cmdBuildManifest(flags) {
  const outputPath = requireFlag(flags, 'output');
  const createdAtAR = requireFlag(flags, 'created-at-ar');
  const canonicalSha256 = requireFlag(flags, 'canonical-sha256');
  const encryptedSha256 = requireFlag(flags, 'encrypted-sha256');
  const encryptedBytes = Number(requireFlag(flags, 'encrypted-bytes'));
  const assetName = requireFlag(flags, 'asset-name');
  const postgresVersion = requireFlag(flags, 'postgres-version');

  const rowCountsRaw = flags.has('row-counts-json')
    ? readJsonFile(requireFlag(flags, 'row-counts-json'))
    : JSON.parse(requireFlag(flags, 'row-counts'));

  const financialRaw = flags.has('financial-json')
    ? readJsonFile(requireFlag(flags, 'financial-json'))
    : JSON.parse(requireFlag(flags, 'financial'));

  const manifest = buildBackupManifest({
    createdAtAR,
    canonicalSha256,
    encryptedSha256,
    encryptedBytes,
    assetName,
    postgresVersion,
    rowCounts: rowCountsRaw,
    financialChecksum: financialRaw,
    restoreDrillPassed: parseBoolFlag(flags.get('restore-drill-passed') ?? 'true'),
    rlsVerified: parseBoolFlag(flags.get('rls-verified') ?? 'true'),
    vaults: {
      githubRelease: parseBoolFlag(flags.get('github-release') ?? 'false'),
      r2Worm: parseBoolFlag(flags.get('r2-worm') ?? 'false')
    }
  });

  const selfCheck = verifyManifestConsistency(manifest, encryptedSha256);
  if (!selfCheck.valid) {
    throw new Error(selfCheck.reason);
  }

  const serialized = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(outputPath, serialized, 'utf8');

  if (flags.has('last-output')) {
    fs.writeFileSync(requireFlag(flags, 'last-output'), serialized, 'utf8');
  }
}

function main() {
  const [subcommand, ...rest] = process.argv.slice(2);
  const flags = parseFlags(rest);

  switch (subcommand) {
    case 'hash':
      cmdHash(flags);
      break;
    case 'validate-age-key':
      cmdValidateAgeKey();
      break;
    case 'plan-gfs':
      cmdPlanGfs(flags);
      break;
    case 'build-manifest':
      cmdBuildManifest(flags);
      break;
    default:
      process.stderr.write(
        'Uso: node scripts/backup-cli.mjs <hash|validate-age-key|plan-gfs|build-manifest> [opciones]\n'
      );
      process.exit(1);
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
