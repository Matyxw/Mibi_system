export interface NormalizedDumpResult {
  normalizedSql: string;
  canonicalSha256: string;
}

export interface ParsedBackupAsset {
  assetName: string;
  dateStr: string;
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  monthKey: string;
  weekKey: string;
  sortKey: string;
  timestampMs: number;
}

export interface GfsRetentionOptions {
  dailyKeep?: number;
  weeklyKeep?: number;
  monthlyKeep?: number;
}

export interface GfsRetentionPlan {
  keep: string[];
  remove: string[];
}

export type AgePublicKeyValidationResult =
  | { valid: true; key: string }
  | { valid: false; reason: string };

export interface BackupRowCounts {
  pedidos: number;
  pedido_lineas: number;
  pedido_pagos: number;
  pedido_cheques: number;
  guias_expreso: number;
  clientes: number;
  catalogo_productos: number;
  catalogo_variantes: number;
  usuarios: number;
}

export interface BackupFinancialChecksum {
  totalFacturadoSum: string;
  montoAbonadoSum: string;
  montoChequeSum: string;
}

export interface BackupVaults {
  githubRelease: boolean;
  r2Worm: boolean;
}

export interface BackupManifest {
  schemaVersion: 1;
  createdAtAR: string;
  canonicalSha256: string;
  encryptedSha256: string;
  encryptedBytes: number;
  assetName: string;
  postgresVersion: string;
  rowCounts: BackupRowCounts;
  financialChecksum: BackupFinancialChecksum;
  restoreDrillPassed: true;
  rlsVerified: true;
  vaults: BackupVaults;
}

export interface BuildBackupManifestParams {
  createdAtAR: string;
  canonicalSha256: string;
  encryptedSha256: string;
  encryptedBytes: number;
  assetName: string;
  postgresVersion: string;
  rowCounts: BackupRowCounts;
  financialChecksum: BackupFinancialChecksum;
  restoreDrillPassed: true;
  rlsVerified: true;
  vaults: BackupVaults;
}

export type ManifestConsistencyResult =
  | { valid: true }
  | { valid: false; reason: string };

export function normalizePgDumpSql(rawSql: string): NormalizedDumpResult;
export function parseBackupAssetName(assetName: string): ParsedBackupAsset | null;
export function planGfsRetention(assetNames: readonly string[], options?: GfsRetentionOptions): GfsRetentionPlan;
export function validateAgePublicKey(key: unknown): AgePublicKeyValidationResult;
export function buildBackupManifest(params: BuildBackupManifestParams): BackupManifest;
export function verifyManifestConsistency(
  manifest: BackupManifest | Record<string, unknown>,
  actualEncryptedSha256: string
): ManifestConsistencyResult;
