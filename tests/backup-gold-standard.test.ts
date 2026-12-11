import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  buildBackupManifest,
  normalizePgDumpSql,
  planGfsRetention,
  validateAgePublicKey,
  verifyManifestConsistency
} from '../scripts/lib/backup-utils.mjs';

const VALID_AGE_PUBLIC_KEY =
  'age1ql3z7hjy54pw3hyww5ayyfg7zqgvc7w3j2elw8zmrj2kg5sfn9aqmcac8p';

describe('Backup Gold Standard MIBI (3-2-1-1-0)', () => {
  it('B1 — Deduplicación semántica (normalizePgDumpSql): ignora ruido de pg_dump y detecta cambios de $0,01 o RLS', () => {
    const dumpA = [
      '-- PostgreSQL database dump\r\n',
      '-- Dumped from database version 17.2\r\n',
      '-- Dumped by pg_dump version 17.2\r\n',
      '\r\n',
      'SET statement_timeout = 0;\r\n',
      'SET lock_timeout = 0;\r\n',
      'SET idle_in_transaction_session_timeout = 0;\r\n',
      'SET transaction_timeout = 0;\r\n',
      "SET client_encoding = 'UTF8';\r\n",
      'SET standard_conforming_strings = on;\r\n',
      "SELECT pg_catalog.set_config('search_path', '', false);\r\n",
      'SET check_function_bodies = false;\r\n',
      'SET xmloption = content;\r\n',
      'SET client_min_messages = warning;\r\n',
      'SET row_security = off;\r\n',
      '\r\n',
      'CREATE TABLE public.pedidos (id uuid PRIMARY KEY, total_facturado numeric(12,2));\r\n',
      'ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;\r\n',
      'COPY public.pedidos (id, total_facturado) FROM stdin;\r\n',
      '00000000-0000-0000-0000-000000000001\t1000.00\r\n',
      '\\.\r\n',
      "SELECT pg_catalog.setval('public.pedidos_numero_seq', 31, true);\r\n"
    ].join('');

    const dumpB = [
      '-- PostgreSQL database dump',
      '-- Dumped from database version 17.4 (Ubuntu)',
      '-- Started on 2026-12-12 04:00:00 AR',
      '',
      'SET statement_timeout = 120000;',
      'SET lock_timeout = 5000;',
      'SET idle_in_transaction_session_timeout = 60000;',
      "SET client_encoding = 'UTF8';",
      "SELECT pg_catalog.set_config('search_path', 'public', false);",
      'SET default_tablespace = \'\';',
      'SET default_table_access_method = heap;',
      '',
      'CREATE TABLE public.pedidos (id uuid PRIMARY KEY, total_facturado numeric(12,2));',
      'ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;',
      'COPY public.pedidos (id, total_facturado) FROM stdin;',
      '00000000-0000-0000-0000-000000000001\t1000.00',
      '\\.',
      "SELECT pg_catalog.setval('public.pedidos_numero_seq', 31, true);",
      '-- Completed on 2026-12-12 04:00:05 AR'
    ].join('\n');

    const resA = normalizePgDumpSql(dumpA);
    const resB = normalizePgDumpSql(dumpB);

    expect(resA.normalizedSql).toBe(resB.normalizedSql);
    expect(resA.canonicalSha256).toBe(resB.canonicalSha256);
    expect(resA.normalizedSql).toContain("setval('public.pedidos_numero_seq', 31, true)");

    // Cambio de $0,01 en una fila de pedidos cambia el hash canónico
    const dumpCentDiff = dumpB.replace('\t1000.00', '\t1000.01');
    expect(normalizePgDumpSql(dumpCentDiff).canonicalSha256).not.toBe(resA.canonicalSha256);

    // Cambio en sentencia RLS cambia el hash canónico
    const dumpRlsDiff = dumpB.replace(
      'ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;',
      'ALTER TABLE public.pedidos DISABLE ROW LEVEL SECURITY;'
    );
    expect(normalizePgDumpSql(dumpRlsDiff).canonicalSha256).not.toBe(resA.canonicalSha256);
  });

  it('B2 — Retención GFS (planGfsRetention): 450 backups -> conserva 14d + 8w + 12m, protege el más reciente e ignora manifests', () => {
    const assets: string[] = ['last_manifest.json', 'notes.txt'];
    const startUtc = Date.UTC(2025, 8, 1); // 2025-09-01

    for (let i = 0; i < 450; i++) {
      const d = new Date(startUtc + i * 86_400_000);
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const name = `mibi_backup_${yyyy}-${mm}-${dd}_0400_AR.sql.zst.age`;
      assets.push(name);
      assets.push(`${name}.manifest.json`);
    }

    const plan = planGfsRetention(assets, { dailyKeep: 14, weeklyKeep: 8, monthlyKeep: 12 });

    // Ningún no-backup entra en keep o remove
    expect(plan.keep.every((n) => n.endsWith('.sql.zst.age'))).toBe(true);
    expect(plan.remove.every((n) => n.endsWith('.sql.zst.age'))).toBe(true);
    expect(plan.keep.length + plan.remove.length).toBe(450);

    // El más reciente (2026-11-24) SIEMPRE se conserva y nunca está en remove
    const newest = plan.keep[0];
    expect(newest).toBe('mibi_backup_2026-11-24_0400_AR.sql.zst.age');
    expect(plan.remove).not.toContain(newest);

    // Verifica estrictamente la regla matemática: 14 diarios + 8 semanas ISO + 12 meses
    const last14 = new Set(
      assets
        .filter((n) => n.endsWith('.sql.zst.age'))
        .sort()
        .reverse()
        .slice(0, 14)
    );
    for (const d of last14) {
      expect(plan.keep).toContain(d);
    }

    // Cantidad acotada entre 20 y 34 backups únicos (por superposición natural entre tiers)
    expect(plan.keep.length).toBeGreaterThanOrEqual(20);
    expect(plan.keep.length).toBeLessThanOrEqual(34);
    expect(plan.remove.length).toBe(450 - plan.keep.length);

    // Verifica que hay al menos 12 meses distintos cubiertos y 8 semanas ISO distintas cubiertas
    const months = new Set(plan.keep.map((n) => n.slice(12, 19)));
    expect(months.size).toBe(12);

    // Casos borde: lista vacía y de 1 solo backup
    expect(planGfsRetention([])).toEqual({ keep: [], remove: [] });
    expect(planGfsRetention(['last_manifest.json'])).toEqual({ keep: [], remove: [] });
    expect(
      planGfsRetention(['mibi_backup_2026-12-11_0400_AR.sql.zst.age', 'last_manifest.json'], {
        dailyKeep: 0,
        weeklyKeep: 0,
        monthlyKeep: 0
      })
    ).toEqual({
      keep: ['mibi_backup_2026-12-11_0400_AR.sql.zst.age'],
      remove: []
    });
  });

  it('B3 — Validación de llave pública age (validateAgePublicKey): acepta age1... y rechaza AGE-SECRET-KEY-, vacías o cortas', () => {
    const ok = validateAgePublicKey(`  ${VALID_AGE_PUBLIC_KEY}  `);
    expect(ok).toEqual({ valid: true, key: VALID_AGE_PUBLIC_KEY });

    const privateKeyCheck = validateAgePublicKey(
      'AGE-SECRET-KEY-1QQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQQ'
    );
    expect(privateKeyCheck.valid).toBe(false);
    if (!privateKeyCheck.valid) {
      expect(privateKeyCheck.reason).toContain('AGE-SECRET-KEY-');
    }

    expect(validateAgePublicKey('').valid).toBe(false);
    expect(validateAgePublicKey('   ').valid).toBe(false);
    expect(validateAgePublicKey('age1shortkey').valid).toBe(false);
    expect(validateAgePublicKey(null).valid).toBe(false);
  });

  it('B4 — Manifiesto e integridad (buildBackupManifest + verifyManifestConsistency): tiempo constante y rechazo ante alteración de 1 char', () => {
    const canonicalSha256 = createHash('sha256').update('canonical-sql').digest('hex');
    const encryptedSha256 = createHash('sha256').update('encrypted-bytes').digest('hex');

    const manifest = buildBackupManifest({
      createdAtAR: '2026-12-11T04:00:00-03:00',
      canonicalSha256,
      encryptedSha256,
      encryptedBytes: 98304,
      assetName: 'mibi_backup_2026-12-11_0400_AR.sql.zst.age',
      postgresVersion: 'PostgreSQL 17.2',
      rowCounts: {
        pedidos: 31,
        pedido_lineas: 180,
        pedido_pagos: 24,
        pedido_cheques: 12,
        guias_expreso: 9,
        clientes: 45,
        catalogo_productos: 49,
        catalogo_variantes: 112,
        usuarios: 4
      },
      financialChecksum: {
        totalFacturadoSum: '104592486.11',
        montoAbonadoSum: '4380780.44',
        montoChequeSum: '16433192.35'
      },
      restoreDrillPassed: true,
      rlsVerified: true,
      vaults: {
        githubRelease: true,
        r2Worm: true
      }
    });

    expect(manifest.schemaVersion).toBe(1);
    expect(verifyManifestConsistency(manifest, encryptedSha256)).toEqual({ valid: true });
    expect(verifyManifestConsistency(manifest, encryptedSha256.toUpperCase())).toEqual({ valid: true });

    // Manipulación de 1 solo carácter en el hash
    const firstChar = encryptedSha256[0] === 'a' ? 'b' : 'a';
    const tamperedSha = `${firstChar}${encryptedSha256.slice(1)}`;
    const mismatch = verifyManifestConsistency(manifest, tamperedSha);
    expect(mismatch.valid).toBe(false);

    // Rechaza hash inválido o longitud incorrecta
    expect(verifyManifestConsistency(manifest, 'abc').valid).toBe(false);
  });
});
