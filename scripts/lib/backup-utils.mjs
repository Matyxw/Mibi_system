import { createHash, timingSafeEqual } from 'node:crypto';

const VOLATILE_SESSION_LINE_RE =
  /^(?:SET\s+(?:statement_timeout|lock_timeout|idle_in_transaction_session_timeout|transaction_timeout|client_encoding|standard_conforming_strings|check_function_bodies|xmloption|client_min_messages|row_security|default_tablespace|default_table_access_method)\s*=|SELECT\s+pg_catalog\.set_config\(\s*'search_path'\s*,)/i;

const COPY_STDIN_RE = /^COPY\s+.+\s+FROM\s+stdin;\s*$/i;
const ASSET_NAME_RE = /^mibi_backup_(\d{4})-(\d{2})-(\d{2})_(\d{2})(\d{2})_AR\.sql\.zst\.age$/;
const AGE_PUBLIC_KEY_RE = /^age1[0-9a-z]{50,}$/;
const SHA256_HEX_RE = /^[0-9a-f]{64}$/i;

const REQUIRED_ROW_COUNT_TABLES = [
  'pedidos',
  'pedido_lineas',
  'pedido_pagos',
  'pedido_cheques',
  'guias_expreso',
  'clientes',
  'catalogo_productos',
  'catalogo_variantes',
  'usuarios'
];

/**
 * Normaliza un dump plain de pg_dump eliminando comentarios, líneas vacías y
 * cabeceras volátiles de sesión, preservando intactos DDL, bloques COPY/INSERT y setval().
 */
export function normalizePgDumpSql(rawSql) {
  if (typeof rawSql !== 'string') {
    throw new TypeError('normalizePgDumpSql espera un string SQL válido.');
  }

  const unified = rawSql.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const lines = unified.split('\n');
  const out = [];
  let inCopyBlock = false;

  for (const line of lines) {
    if (inCopyBlock) {
      out.push(line);
      if (line === '\\.') {
        inCopyBlock = false;
      }
      continue;
    }

    const trimmed = line.trim();
    if (trimmed === '' || trimmed.startsWith('--')) {
      continue;
    }
    if (VOLATILE_SESSION_LINE_RE.test(trimmed)) {
      continue;
    }

    out.push(line);

    if (COPY_STDIN_RE.test(trimmed)) {
      inCopyBlock = true;
    }
  }

  const normalizedSql = out.join('\n');
  const canonicalSha256 = createHash('sha256').update(normalizedSql, 'utf8').digest('hex');

  return { normalizedSql, canonicalSha256 };
}

function computeIsoWeekKey(year, month, day) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const dayNum = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - dayNum);
  const isoYear = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(isoYear, 0, 1));
  const isoWeek = Math.ceil(((date.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
  return `${isoYear}-W${String(isoWeek).padStart(2, '0')}`;
}

/**
 * Parsea nombres de backup con formato estricto mibi_backup_YYYY-MM-DD_HHMM_AR.sql.zst.age.
 * Devuelve null si el nombre no corresponde o la fecha/hora es inválida.
 */
export function parseBackupAssetName(assetName) {
  if (typeof assetName !== 'string') {
    return null;
  }

  const match = ASSET_NAME_RE.exec(assetName.trim());
  if (!match) {
    return null;
  }

  const yearStr = match[1];
  const monthStr = match[2];
  const dayStr = match[3];
  const hourStr = match[4];
  const minuteStr = match[5];

  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  const hour = Number(hourStr);
  const minute = Number(minuteStr);

  if (month < 1 || month > 12 || day < 1 || day > 31 || hour < 0 || hour > 23 || minute < 0 || minute > 59) {
    return null;
  }

  const utcDate = new Date(Date.UTC(year, month - 1, day, hour, minute, 0, 0));
  if (
    utcDate.getUTCFullYear() !== year ||
    utcDate.getUTCMonth() !== month - 1 ||
    utcDate.getUTCDate() !== day
  ) {
    return null;
  }

  const dateStr = `${yearStr}-${monthStr}-${dayStr}`;
  const monthKey = `${yearStr}-${monthStr}`;
  const weekKey = computeIsoWeekKey(year, month, day);
  const sortKey = `${dateStr}_${hourStr}${minuteStr}`;

  return {
    assetName: assetName.trim(),
    dateStr,
    year,
    month,
    day,
    hour,
    minute,
    monthKey,
    weekKey,
    sortKey,
    timestampMs: utcDate.getTime()
  };
}

/**
 * Planifica retención GFS (14 diarios, 8 semanales ISO, 12 mensuales) de forma determinística.
 * Nunca marca el backup más reciente para borrado e ignora assets que no son backups.
 */
export function planGfsRetention(assetNames, options = {}) {
  if (!Array.isArray(assetNames)) {
    throw new TypeError('planGfsRetention espera un arreglo de nombres de assets.');
  }

  const dailyKeep = Number.isInteger(options.dailyKeep) && options.dailyKeep >= 0 ? options.dailyKeep : 14;
  const weeklyKeep = Number.isInteger(options.weeklyKeep) && options.weeklyKeep >= 0 ? options.weeklyKeep : 8;
  const monthlyKeep = Number.isInteger(options.monthlyKeep) && options.monthlyKeep >= 0 ? options.monthlyKeep : 12;

  const uniqueByName = new Map();
  for (const name of assetNames) {
    const parsed = parseBackupAssetName(name);
    if (parsed && !uniqueByName.has(parsed.assetName)) {
      uniqueByName.set(parsed.assetName, parsed);
    }
  }

  const sorted = Array.from(uniqueByName.values()).sort(
    (a, b) => b.timestampMs - a.timestampMs || b.assetName.localeCompare(a.assetName)
  );

  if (sorted.length === 0) {
    return { keep: [], remove: [] };
  }

  const keepSet = new Set();

  // Invariante de seguridad: el respaldo más reciente jamás puede eliminarse.
  keepSet.add(sorted[0].assetName);

  // Nivel 1 (Son): últimos dailyKeep backups más recientes.
  for (let i = 0; i < Math.min(dailyKeep, sorted.length); i++) {
    keepSet.add(sorted[i].assetName);
  }

  // Nivel 2 (Father): último backup de cada una de las últimas weeklyKeep semanas ISO con respaldo.
  if (weeklyKeep > 0) {
    const seenWeeks = new Set();
    for (const item of sorted) {
      if (!seenWeeks.has(item.weekKey)) {
        seenWeeks.add(item.weekKey);
        keepSet.add(item.assetName);
        if (seenWeeks.size >= weeklyKeep) {
          break;
        }
      }
    }
  }

  // Nivel 3 (Grandfather): último backup de cada uno de los últimos monthlyKeep meses con respaldo.
  if (monthlyKeep > 0) {
    const seenMonths = new Set();
    for (const item of sorted) {
      if (!seenMonths.has(item.monthKey)) {
        seenMonths.add(item.monthKey);
        keepSet.add(item.assetName);
        if (seenMonths.size >= monthlyKeep) {
          break;
        }
      }
    }
  }

  const keep = [];
  const remove = [];
  for (const item of sorted) {
    if (keepSet.has(item.assetName)) {
      keep.push(item.assetName);
    } else {
      remove.push(item.assetName);
    }
  }

  return { keep, remove };
}

/**
 * Valida que BACKUP_AGE_PUBLIC_KEY sea una llave pública age1... válida y rechaza llaves privadas.
 */
export function validateAgePublicKey(key) {
  if (typeof key !== 'string') {
    return {
      valid: false,
      reason: 'BACKUP_AGE_PUBLIC_KEY debe ser una cadena de texto no vacía.'
    };
  }

  const trimmed = key.trim();
  if (!trimmed) {
    return {
      valid: false,
      reason: 'BACKUP_AGE_PUBLIC_KEY está vacía.'
    };
  }

  if (/AGE-SECRET-KEY-/i.test(trimmed)) {
    return {
      valid: false,
      reason:
        'Se detectó una llave privada (AGE-SECRET-KEY-) en BACKUP_AGE_PUBLIC_KEY. Por seguridad Zero-Trust solo debe configurarse la clave pública age1...'
    };
  }

  if (!AGE_PUBLIC_KEY_RE.test(trimmed)) {
    return {
      valid: false,
      reason:
        'Formato inválido para BACKUP_AGE_PUBLIC_KEY. Debe comenzar con age1 seguido de al menos 50 caracteres alfanuméricos en minúscula.'
    };
  }

  return { valid: true, key: trimmed };
}

function assertSha256Hex(value, label) {
  if (typeof value !== 'string' || !SHA256_HEX_RE.test(value.trim())) {
    throw new TypeError(`${label} debe ser un hash SHA-256 hexadecimal válido de 64 caracteres.`);
  }
  return value.trim().toLowerCase();
}

function normalizeRowCounts(rawCounts) {
  if (!rawCounts || typeof rawCounts !== 'object') {
    throw new TypeError('rowCounts es obligatorio para construir el manifiesto.');
  }
  const normalized = {};
  for (const table of REQUIRED_ROW_COUNT_TABLES) {
    const val = Number(rawCounts[table]);
    if (!Number.isInteger(val) || val < 0) {
      throw new TypeError(`rowCounts.${table} debe ser un entero >= 0.`);
    }
    normalized[table] = val;
  }
  return normalized;
}

function normalizeFinancialChecksum(rawFinancial) {
  if (!rawFinancial || typeof rawFinancial !== 'object') {
    throw new TypeError('financialChecksum es obligatorio para construir el manifiesto.');
  }
  const keys = ['totalFacturadoSum', 'montoAbonadoSum', 'montoChequeSum'];
  const out = {};
  for (const k of keys) {
    const raw = rawFinancial[k];
    if (typeof raw !== 'string' && typeof raw !== 'number') {
      throw new TypeError(`financialChecksum.${k} debe ser string o número.`);
    }
    const str = String(raw).trim();
    if (!/^-?\d+(?:\.\d+)?$/.test(str)) {
      throw new TypeError(`financialChecksum.${k} no tiene formato numérico decimal válido.`);
    }
    out[k] = str;
  }
  return out;
}

/**
 * Genera el objeto JSON canónico manifest.json (schemaVersion 1).
 */
export function buildBackupManifest(params) {
  if (!params || typeof params !== 'object') {
    throw new TypeError('buildBackupManifest requiere un objeto de parámetros.');
  }

  const createdAtAR = typeof params.createdAtAR === 'string' ? params.createdAtAR.trim() : '';
  if (!createdAtAR) {
    throw new TypeError('createdAtAR es obligatorio.');
  }

  const canonicalSha256 = assertSha256Hex(params.canonicalSha256, 'canonicalSha256');
  const encryptedSha256 = assertSha256Hex(params.encryptedSha256, 'encryptedSha256');

  const encryptedBytes = Number(params.encryptedBytes);
  if (!Number.isInteger(encryptedBytes) || encryptedBytes <= 0) {
    throw new TypeError('encryptedBytes debe ser un entero mayor a 0.');
  }

  const parsedAsset = parseBackupAssetName(params.assetName);
  if (!parsedAsset) {
    throw new TypeError('assetName debe cumplir el formato mibi_backup_YYYY-MM-DD_HHMM_AR.sql.zst.age.');
  }

  const postgresVersion = typeof params.postgresVersion === 'string' ? params.postgresVersion.trim() : '';
  if (!postgresVersion) {
    throw new TypeError('postgresVersion es obligatorio.');
  }

  if (params.restoreDrillPassed !== true) {
    throw new Error('No se permite emitir manifiesto sin restoreDrillPassed: true.');
  }
  if (params.rlsVerified !== true) {
    throw new Error('No se permite emitir manifiesto sin rlsVerified: true.');
  }

  const vaultsInput = params.vaults;
  if (!vaultsInput || typeof vaultsInput !== 'object') {
    throw new TypeError('vaults es obligatorio.');
  }

  return {
    schemaVersion: 1,
    createdAtAR,
    canonicalSha256,
    encryptedSha256,
    encryptedBytes,
    assetName: parsedAsset.assetName,
    postgresVersion,
    rowCounts: normalizeRowCounts(params.rowCounts),
    financialChecksum: normalizeFinancialChecksum(params.financialChecksum),
    restoreDrillPassed: true,
    rlsVerified: true,
    vaults: {
      githubRelease: Boolean(vaultsInput.githubRelease),
      r2Worm: Boolean(vaultsInput.r2Worm)
    }
  };
}

/**
 * Compara en tiempo constante (timingSafeEqual) que actualEncryptedSha256 coincida
 * exactamente con manifest.encryptedSha256.
 */
export function verifyManifestConsistency(manifest, actualEncryptedSha256) {
  if (!manifest || typeof manifest !== 'object') {
    return { valid: false, reason: 'Manifiesto inválido o ausente.' };
  }

  const expectedRaw = typeof manifest.encryptedSha256 === 'string' ? manifest.encryptedSha256.trim().toLowerCase() : '';
  const actualRaw = typeof actualEncryptedSha256 === 'string' ? actualEncryptedSha256.trim().toLowerCase() : '';

  if (!SHA256_HEX_RE.test(expectedRaw)) {
    return { valid: false, reason: 'manifest.encryptedSha256 no es un SHA-256 hexadecimal válido.' };
  }
  if (!SHA256_HEX_RE.test(actualRaw)) {
    return { valid: false, reason: 'actualEncryptedSha256 no es un SHA-256 hexadecimal válido.' };
  }

  const bufExpected = Buffer.from(expectedRaw, 'hex');
  const bufActual = Buffer.from(actualRaw, 'hex');

  if (bufExpected.length !== bufActual.length) {
    return { valid: false, reason: 'Longitud de digest SHA-256 incompatible.' };
  }

  if (!timingSafeEqual(bufExpected, bufActual)) {
    return {
      valid: false,
      reason: 'Integridad comprometida: el SHA-256 del archivo cifrado no coincide con el manifiesto.'
    };
  }

  return { valid: true };
}
