import 'server-only';

import { createHash, createHmac } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { StorageProviderComprobante } from '@/lib/types';

const STORAGE_TIMEOUT_MS = 15_000;

export interface ComprobanteStorageAdapter {
  readonly provider: StorageProviderComprobante;
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getObject(key: string): Promise<{ body: Buffer; contentType: string } | null>;
  deleteObject(key: string): Promise<void>;
}

export class StorageNotConfiguredError extends Error {
  public readonly status = 503;

  constructor(
    message = 'El almacenamiento privado de comprobantes no está configurado en este entorno.'
  ) {
    super(message);
    this.name = 'StorageNotConfiguredError';
  }
}

const sanitizeObjectKey = (rawKey: string): string => {
  const cleaned = rawKey.replace(/\\/g, '/').replace(/^\/+/, '').trim();
  if (!cleaned || cleaned.includes('..') || cleaned.includes('\0')) {
    throw new Error('Clave de comprobante inválida.');
  }
  return cleaned;
};

const inferContentTypeFromKey = (key: string): string => {
  const lower = key.toLowerCase();
  if (lower.endsWith('.pdf')) return 'application/pdf';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.png')) return 'image/png';
  return 'image/webp';
};

const sha256Hex = (data: Buffer | string): string =>
  createHash('sha256').update(data).digest('hex');

const hmacSha256 = (key: Buffer | string, data: string): Buffer =>
  createHmac('sha256', key).update(data, 'utf8').digest();

export interface SignAwsSigV4Params {
  method: 'PUT' | 'GET' | 'DELETE';
  url: string;
  region?: string;
  service?: string;
  accessKeyId: string;
  secretAccessKey: string;
  payloadHashHex: string;
  contentType?: string;
  date?: Date;
}

export const signAwsSigV4Headers = (params: SignAwsSigV4Params): Record<string, string> => {
  const parsed = new URL(params.url);
  const now = params.date ?? new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = params.region ?? 'auto';
  const service = params.service ?? 's3';

  const encodedPath = parsed.pathname
    .split('/')
    .map((seg) => encodeURIComponent(decodeURIComponent(seg)))
    .join('/');

  const headersToSign: Record<string, string> = {
    host: parsed.host,
    'x-amz-content-sha256': params.payloadHashHex,
    'x-amz-date': amzDate
  };
  if (params.contentType) {
    headersToSign['content-type'] = params.contentType;
  }

  const sortedHeaderKeys = Object.keys(headersToSign).sort();
  const canonicalHeaders = sortedHeaderKeys.map((k) => `${k}:${headersToSign[k]}\n`).join('');
  const signedHeaders = sortedHeaderKeys.join(';');

  const canonicalRequest = [
    params.method,
    encodedPath,
    parsed.search ? parsed.search.slice(1) : '',
    canonicalHeaders,
    signedHeaders,
    params.payloadHashHex
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest)
  ].join('\n');

  const kDate = hmacSha256(`AWS4${params.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = createHmac('sha256', kSigning).update(stringToSign, 'utf8').digest('hex');

  const authorization = `AWS4-HMAC-SHA256 Credential=${params.accessKeyId}/${credentialScope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;

  return {
    Authorization: authorization,
    'x-amz-date': amzDate,
    'x-amz-content-sha256': params.payloadHashHex,
    ...(params.contentType ? { 'Content-Type': params.contentType } : {})
  };
};

export interface R2AdapterConfig {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucketName: string;
  endpoint?: string;
}

export class R2StorageAdapter implements ComprobanteStorageAdapter {
  public readonly provider = 'R2' as const;
  private readonly cfg: R2AdapterConfig;

  constructor(cfg: R2AdapterConfig) {
    this.cfg = cfg;
  }

  private buildObjectUrl(key: string): string {
    const cleanKey = sanitizeObjectKey(key)
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const base = (
      this.cfg.endpoint?.trim() || `https://${this.cfg.accountId}.r2.cloudflarestorage.com`
    ).replace(/\/+$/, '');
    return `${base}/${encodeURIComponent(this.cfg.bucketName)}/${cleanKey}`;
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const url = this.buildObjectUrl(params.key);
    const headers = signAwsSigV4Headers({
      method: 'PUT',
      url,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payloadHashHex: sha256Hex(params.body),
      contentType: params.contentType
    });
    const res = await fetch(url, {
      method: 'PUT',
      headers,
      body: new Uint8Array(params.body),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (!res.ok) {
      throw new Error(`No se pudo almacenar el comprobante en R2 (${res.status}).`);
    }
  }

  async getObject(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    const url = this.buildObjectUrl(key);
    const headers = signAwsSigV4Headers({
      method: 'GET',
      url,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payloadHashHex: 'UNSIGNED-PAYLOAD'
    });
    const res = await fetch(url, {
      method: 'GET',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (res.status === 404) return null;
    if (!res.ok) {
      throw new Error(`No se pudo leer el comprobante desde R2 (${res.status}).`);
    }
    const arr = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || inferContentTypeFromKey(key);
    return { body: Buffer.from(arr), contentType };
  }

  async deleteObject(key: string): Promise<void> {
    const url = this.buildObjectUrl(key);
    const headers = signAwsSigV4Headers({
      method: 'DELETE',
      url,
      accessKeyId: this.cfg.accessKeyId,
      secretAccessKey: this.cfg.secretAccessKey,
      payloadHashHex: 'UNSIGNED-PAYLOAD'
    });
    const res = await fetch(url, {
      method: 'DELETE',
      headers,
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`No se pudo eliminar el comprobante en R2 (${res.status}).`);
    }
  }
}

export class SupabaseStorageAdapter implements ComprobanteStorageAdapter {
  public readonly provider = 'SUPABASE_STORAGE' as const;
  private readonly baseUrl: string;
  private readonly serviceRoleKey: string;
  private readonly bucket: string;

  constructor(params: { supabaseUrl: string; serviceRoleKey: string; bucket: string }) {
    this.baseUrl = params.supabaseUrl.replace(/\/+$/, '');
    this.serviceRoleKey = params.serviceRoleKey;
    this.bucket = params.bucket || 'comprobantes-cheques';
  }

  private encodeKey(key: string): string {
    return sanitizeObjectKey(key)
      .split('/')
      .map((s) => encodeURIComponent(s))
      .join('/');
  }

  private authHeaders(extra?: Record<string, string>): Record<string, string> {
    return {
      Authorization: `Bearer ${this.serviceRoleKey}`,
      apikey: this.serviceRoleKey,
      ...extra
    };
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${this.encodeKey(params.key)}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: this.authHeaders({
        'Content-Type': params.contentType,
        'x-upsert': 'true'
      }),
      body: new Uint8Array(params.body),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (!res.ok) {
      throw new Error(`No se pudo almacenar el comprobante en Supabase Storage (${res.status}).`);
    }
  }

  async getObject(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    const url = `${this.baseUrl}/storage/v1/object/authenticated/${encodeURIComponent(this.bucket)}/${this.encodeKey(key)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: this.authHeaders(),
      cache: 'no-store',
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (res.status === 404 || res.status === 400) return null;
    if (!res.ok) {
      throw new Error(`No se pudo leer el comprobante desde Supabase Storage (${res.status}).`);
    }
    const arr = await res.arrayBuffer();
    const contentType = res.headers.get('content-type') || inferContentTypeFromKey(key);
    return { body: Buffer.from(arr), contentType };
  }

  async deleteObject(key: string): Promise<void> {
    const url = `${this.baseUrl}/storage/v1/object/${encodeURIComponent(this.bucket)}/${this.encodeKey(key)}`;
    const res = await fetch(url, {
      method: 'DELETE',
      headers: this.authHeaders(),
      signal: AbortSignal.timeout(STORAGE_TIMEOUT_MS)
    });
    if (!res.ok && res.status !== 404) {
      throw new Error(`No se pudo eliminar el comprobante de Supabase Storage (${res.status}).`);
    }
  }
}

const getLocalComprobantesDir = (): string =>
  process.env.MIBI_LOCAL_COMPROBANTES_DIR
    ? path.resolve(process.env.MIBI_LOCAL_COMPROBANTES_DIR)
    : path.join(process.cwd(), '.local-data', 'comprobantes');

export class LocalDevStorageAdapter implements ComprobanteStorageAdapter {
  public readonly provider = 'LOCAL' as const;

  private resolveSafePath(key: string): string {
    const rootDir = getLocalComprobantesDir();
    const cleanKey = sanitizeObjectKey(key);
    const fullPath = path.resolve(rootDir, cleanKey);
    const rel = path.relative(rootDir, fullPath);
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) {
      throw new Error('Ruta de comprobante fuera de directorio permitido.');
    }
    return fullPath;
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const fullPath = this.resolveSafePath(params.key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.body);
  }

  async getObject(key: string): Promise<{ body: Buffer; contentType: string } | null> {
    const fullPath = this.resolveSafePath(key);
    try {
      const body = await fs.readFile(fullPath);
      return { body, contentType: inferContentTypeFromKey(key) };
    } catch {
      return null;
    }
  }

  async deleteObject(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await fs.rm(fullPath, { force: true });
  }
}

const getR2Config = (): R2AdapterConfig | null => {
  const accountId = process.env.R2_ACCOUNT_ID?.trim() ?? '';
  const accessKeyId = process.env.R2_ACCESS_KEY_ID?.trim() ?? '';
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY?.trim() ?? '';
  const bucketName = process.env.R2_BUCKET_NAME?.trim() ?? '';
  const endpoint = process.env.R2_ENDPOINT?.trim() ?? '';

  if ((!accountId && !endpoint) || !accessKeyId || !secretAccessKey || !bucketName) {
    return null;
  }
  return { accountId, accessKeyId, secretAccessKey, bucketName, endpoint: endpoint || undefined };
};

const getSupabaseStorageConfig = (): {
  supabaseUrl: string;
  serviceRoleKey: string;
  bucket: string;
} | null => {
  const supabaseUrl = process.env.SUPABASE_URL?.trim() ?? '';
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ?? '';
  const bucket = process.env.SUPABASE_STORAGE_BUCKET?.trim() || 'comprobantes-cheques';
  if (!supabaseUrl || !serviceRoleKey) return null;
  return { supabaseUrl, serviceRoleKey, bucket };
};

export const getComprobanteStorage = (): ComprobanteStorageAdapter => {
  const r2Cfg = getR2Config();
  if (r2Cfg) {
    return new R2StorageAdapter(r2Cfg);
  }

  const sbCfg = getSupabaseStorageConfig();
  if (sbCfg) {
    return new SupabaseStorageAdapter(sbCfg);
  }

  const allowLocalOverride = process.env.ALLOW_LOCAL_STORAGE_DEV === 'true';
  if (process.env.NODE_ENV === 'production' && !allowLocalOverride) {
    throw new StorageNotConfiguredError(
      'Falta configurar Object Storage privado (R2_* o SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY) en producción.'
    );
  }

  return new LocalDevStorageAdapter();
};

export const getComprobanteStorageForProvider = (
  provider: StorageProviderComprobante
): ComprobanteStorageAdapter => {
  if (provider === 'R2') {
    const r2Cfg = getR2Config();
    if (!r2Cfg) {
      throw new StorageNotConfiguredError('Falta configuración R2 para leer el comprobante.');
    }
    return new R2StorageAdapter(r2Cfg);
  }
  if (provider === 'SUPABASE_STORAGE') {
    const sbCfg = getSupabaseStorageConfig();
    if (!sbCfg) {
      throw new StorageNotConfiguredError(
        'Falta SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY para leer el comprobante.'
      );
    }
    return new SupabaseStorageAdapter(sbCfg);
  }

  const allowLocalOverride = process.env.ALLOW_LOCAL_STORAGE_DEV === 'true';
  if (process.env.NODE_ENV === 'production' && !allowLocalOverride) {
    throw new StorageNotConfiguredError('Lectura de almacenamiento local deshabilitada en producción.');
  }
  return new LocalDevStorageAdapter();
};
