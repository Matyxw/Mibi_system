#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { verifyManifestConsistency } from './lib/backup-utils.mjs';

function parseFlags(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) continue;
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

function printUsageAndExit() {
  process.stderr.write(
    'Uso:\n' +
      '  node scripts/restaurar-backup-mibi.mjs --input <archivo.sql.zst.age> --key <ruta-clave-privada.txt> [--manifest <archivo.manifest.json>] [--output <restore.sql>]\n'
  );
  process.exit(1);
}

function ensureFileExists(filePath, label) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`No existe ${label}: ${filePath}`);
  }
  const stat = fs.statSync(filePath);
  if (!stat.isFile() || stat.size === 0) {
    throw new Error(`${label} no es un archivo regular no vacío: ${filePath}`);
  }
  return stat;
}

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', reject);
    stream.on('end', () => resolve(hash.digest('hex')));
  });
}

function checkBinaryInPath(binaryName, installHint) {
  const res = spawnSync(binaryName, ['--version'], { encoding: 'utf8', shell: false });
  if (res.error) {
    throw new Error(
      `No se encontró el binario "${binaryName}" en PATH.\n` +
        `Instalalo según tu sistema operativo:\n` +
        `  Windows (PowerShell): ${installHint.windows}\n` +
        `  macOS (Homebrew):     ${installHint.macos}\n` +
        `  Ubuntu/Debian:        ${installHint.linux}`
    );
  }
}

function resolveDefaultOutputPath(inputPath) {
  const dir = path.dirname(inputPath);
  const base = path.basename(inputPath);
  if (base.endsWith('.sql.zst.age')) {
    return path.join(dir, base.slice(0, -'.zst.age'.length));
  }
  if (base.endsWith('.age')) {
    return path.join(dir, `${base.slice(0, -'.age'.length)}.sql`);
  }
  return path.join(dir, `${base}.restore.sql`);
}

function runDecryptAndDecompress(inputPath, keyPath, outputPath) {
  return new Promise((resolve, reject) => {
    const ageProc = spawn('age', ['-d', '-i', keyPath, inputPath], {
      stdio: ['ignore', 'pipe', 'pipe'],
      shell: false
    });

    const zstdProc = spawn('zstd', ['-d', '-f', '-o', outputPath], {
      stdio: ['pipe', 'ignore', 'pipe'],
      shell: false
    });

    let ageStderr = '';
    let zstdStderr = '';
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      if (!ageProc.killed) ageProc.kill();
      if (!zstdProc.killed) zstdProc.kill();
      reject(err);
    };

    ageProc.stderr.on('data', (chunk) => {
      ageStderr += String(chunk);
    });
    zstdProc.stderr.on('data', (chunk) => {
      zstdStderr += String(chunk);
    });

    ageProc.on('error', (err) => fail(new Error(`Error ejecutando age: ${err.message}`)));
    zstdProc.on('error', (err) => fail(new Error(`Error ejecutando zstd: ${err.message}`)));

    // Pipe en memoria entre age -d y zstd -d (sin archivo .sql.zst intermedio en disco)
    ageProc.stdout.pipe(zstdProc.stdin);
    ageProc.stdout.on('error', (err) => fail(new Error(`Error en pipe age -> zstd: ${err.message}`)));
    zstdProc.stdin.on('error', (err) => {
      if (err && err.code !== 'EPIPE') {
        fail(new Error(`Error escribiendo entrada en zstd: ${err.message}`));
      }
    });

    let ageExit = null;
    let zstdExit = null;

    const maybeFinish = () => {
      if (ageExit === null || zstdExit === null || settled) return;
      if (ageExit !== 0) {
        fail(new Error(`age -d falló (código ${ageExit}): ${ageStderr.trim() || 'llave incorrecta o archivo corrupto'}`));
        return;
      }
      if (zstdExit !== 0) {
        fail(new Error(`zstd -d falló (código ${zstdExit}): ${zstdStderr.trim() || 'flujo comprimido inválido'}`));
        return;
      }
      settled = true;
      resolve();
    };

    ageProc.on('close', (code) => {
      ageExit = code ?? 1;
      if (ageExit !== 0 && !zstdProc.stdin.destroyed) {
        zstdProc.stdin.destroy();
      }
      maybeFinish();
    });

    zstdProc.on('close', (code) => {
      zstdExit = code ?? 1;
      maybeFinish();
    });
  });
}

async function main() {
  const flags = parseFlags(process.argv.slice(2));
  const inputArg = flags.get('input');
  const keyArg = flags.get('key');

  if (!inputArg || !keyArg) {
    printUsageAndExit();
  }

  const inputPath = path.resolve(inputArg);
  const keyPath = path.resolve(keyArg);
  const outputPath = path.resolve(flags.get('output') || resolveDefaultOutputPath(inputPath));

  ensureFileExists(inputPath, 'archivo de backup cifrado (--input)');
  ensureFileExists(keyPath, 'archivo de llave privada age (--key)');

  if (flags.has('manifest')) {
    const manifestPath = path.resolve(flags.get('manifest'));
    ensureFileExists(manifestPath, 'archivo manifest (--manifest)');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8').replace(/^\uFEFF/, ''));
    const actualSha256 = await sha256File(inputPath);
    const integrity = verifyManifestConsistency(manifest, actualSha256);
    if (!integrity.valid) {
      throw new Error(`${integrity.reason} Esperado=${manifest.encryptedSha256} Calculado=${actualSha256}`);
    }
    process.stdout.write(`[OK] SHA-256 verificado contra manifiesto (${actualSha256}).\n`);
  }

  checkBinaryInPath('age', {
    windows: 'winget install FiloSottile.age',
    macos: 'brew install age',
    linux: 'sudo apt-get install -y age'
  });

  checkBinaryInPath('zstd', {
    windows: 'winget install Facebook.Zstandard',
    macos: 'brew install zstd',
    linux: 'sudo apt-get install -y zstd'
  });

  process.stdout.write(`Descifrando y descomprimiendo en streaming hacia: ${outputPath} ...\n`);

  try {
    await runDecryptAndDecompress(inputPath, keyPath, outputPath);
  } catch (err) {
    if (fs.existsSync(outputPath)) {
      fs.rmSync(outputPath, { force: true });
    }
    throw err;
  }

  const outStat = fs.statSync(outputPath);
  if (!outStat.isFile() || outStat.size <= 0) {
    fs.rmSync(outputPath, { force: true });
    throw new Error('El archivo SQL restaurado quedó vacío tras descifrar/descomprimir.');
  }

  process.stdout.write(
    `\n[OK] SQL restaurado correctamente (${outStat.size} bytes): ${outputPath}\n\n` +
      `Siguiente paso para restaurar en PostgreSQL 17 / Supabase limpio:\n` +
      `  psql "<NUEVA_DB_URL>" -v ON_ERROR_STOP=1 -f "${outputPath}"\n\n` +
      `IMPORTANTE (Seguridad): Al finalizar la restauración, eliminá inmediatamente "${outputPath}" del disco para no dejar datos productivos sin cifrar.\n`
  );
}

main().catch((err) => {
  process.stderr.write(`ERROR: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
