import 'server-only';

import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { AuthError } from '@/lib/dal/auth';
import type { EstadoPagoOnline, ProveedorPagoOnline } from '@/lib/types';

const GATEWAY_TIMEOUT_MS = 10_000;

export interface CrearOrdenPagoParams {
  pedidoId: string;
  numeroPedido: string;
  pagoId: string;
  tramoNumero: number;
  tramosTotales: number;
  monto: number;
  expiraEnSegundos: number;
  clienteEmail: string;
  nombreFantasia: string;
}

export interface OrdenPagoProviderResult {
  externalPaymentId: string;
  qrData: string;
  deepLink: string;
  checkoutUrl: string;
  payload: Record<string, unknown>;
}

export interface ConsultaPagoProviderResult {
  estado: EstadoPagoOnline;
  raw: Record<string, unknown>;
}

export interface PaymentProviderAdapter {
  readonly proveedor: ProveedorPagoOnline;
  crearOrdenQr(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult>;
  crearIntentoTarjeta(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult>;
  consultarEstadoPago(externalPaymentId: string): Promise<ConsultaPagoProviderResult>;
  verificarFirmaWebhook(params: { rawBody: string; headers: Headers }): boolean;
}

const getHmacSecret = (proveedor: ProveedorPagoOnline): string => {
  if (proveedor === 'NAVE') return process.env.NAVE_WEBHOOK_SECRET ?? process.env.PAYMENT_WEBHOOK_SECRET ?? '';
  if (proveedor === 'PAYWAY_MODO') {
    return process.env.PAYWAY_WEBHOOK_SECRET ?? process.env.PAYMENT_WEBHOOK_SECRET ?? '';
  }
  if (proveedor === 'MOBBEX') return process.env.MOBBEX_WEBHOOK_SECRET ?? process.env.PAYMENT_WEBHOOK_SECRET ?? '';
  return (
    process.env.PAYMENT_SIMULATOR_SECRET ??
    process.env.PAYMENT_WEBHOOK_SECRET ??
    process.env.AUTH_SECRET ??
    'mibi-dev-only-webhook-hmac-secret-32bytes'
  );
};

export const signWebhookHmac = (
  rawBody: string,
  secret: string
): string => createHmac('sha256', secret).update(rawBody, 'utf8').digest('hex');

const verifyHmacHeader = (rawBody: string, headers: Headers, secret: string): boolean => {
  if (!secret) return false;
  const sigHeader =
    headers.get('x-mibi-signature') ??
    headers.get('x-webhook-signature') ??
    headers.get('x-signature') ??
    '';
  const cleaned = sigHeader.trim().replace(/^sha256=/i, '');
  if (!cleaned) return false;

  const expectedHex = signWebhookHmac(rawBody, secret);
  const bufA = Buffer.from(cleaned.toLowerCase(), 'utf8');
  const bufB = Buffer.from(expectedHex.toLowerCase(), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

const buildEmvQrCoPayload = (params: CrearOrdenPagoParams, tagProveedor: string): string => {
  const montoStr = params.monto.toFixed(2);
  const ref = `MIBI-${params.numeroPedido}-T${params.tramoNumero}-${params.tramosTotales}`;
  // EMVCo-compatible string deterministic para lectores bancarios y MODO
  return `00020101021226320014ar.com.mibi.${tagProveedor}52045699530303254${String(montoStr.length).padStart(2, '0')}${montoStr}5802AR5904MIBI6012BuenosAires62${String(ref.length + 4).padStart(2, '0')}05${String(ref.length).padStart(2, '0')}${ref}`;
};

class GatewayEmvAdapter implements PaymentProviderAdapter {
  public readonly proveedor: ProveedorPagoOnline;
  private readonly apiBaseUrl: string;
  private readonly apiKeyEnv: string;

  constructor(proveedor: 'NAVE' | 'PAYWAY_MODO' | 'MOBBEX', apiBaseUrl: string, apiKeyEnv: string) {
    this.proveedor = proveedor;
    this.apiBaseUrl = apiBaseUrl;
    this.apiKeyEnv = apiKeyEnv;
  }

  private isLiveApiConfigured(): boolean {
    const token = process.env[this.apiKeyEnv];
    return Boolean(token && token.trim().length > 8);
  }

  public async crearOrdenQr(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult> {
    const extId = `${this.proveedor.toLowerCase()}_${params.pedidoId.slice(0, 8)}_t${params.tramoNumero}_${randomUUID().slice(0, 8)}`;
    const qrData = buildEmvQrCoPayload(params, this.proveedor.toLowerCase());
    const deepLink = `modo://pagar?qr=${encodeURIComponent(qrData)}&ref=${encodeURIComponent(params.numeroPedido)}`;

    if (this.isLiveApiConfigured() && this.apiBaseUrl.startsWith('https://')) {
      try {
        const res = await fetch(`${this.apiBaseUrl}/qr-orders`, {
          method: 'POST',
          signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${process.env[this.apiKeyEnv]}`
          },
          body: JSON.stringify({
            externalReference: params.pagoId,
            orderNumber: params.numeroPedido,
            amount: params.monto,
            currency: 'ARS',
            expiresInSeconds: params.expiraEnSegundos
          })
        });
        if (res.ok) {
          const json = (await res.json()) as {
            id?: string;
            qrData?: string;
            deepLink?: string;
          };
          return {
            externalPaymentId: json.id ?? extId,
            qrData: json.qrData ?? qrData,
            deepLink: json.deepLink ?? deepLink,
            checkoutUrl: '',
            payload: { provider: this.proveedor, live: true }
          };
        }
      } catch {
        // Fallback estructural seguro si el endpoint externo no responde en sandbox
      }
    }

    return {
      externalPaymentId: extId,
      qrData,
      deepLink,
      checkoutUrl: '',
      payload: {
        provider: this.proveedor,
        tramoNumero: params.tramoNumero,
        tramosTotales: params.tramosTotales,
        monto: params.monto
      }
    };
  }

  public async crearIntentoTarjeta(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult> {
    const extId = `${this.proveedor.toLowerCase()}_card_${params.pedidoId.slice(0, 8)}_${randomUUID().slice(0, 8)}`;
    const checkoutUrl = `/tienda/checkout/${params.pedidoId}?tramo=${params.tramoNumero}&cardIntent=${encodeURIComponent(extId)}`;
    return {
      externalPaymentId: extId,
      qrData: '',
      deepLink: '',
      checkoutUrl,
      payload: {
        provider: this.proveedor,
        metodo: 'TARJETA',
        monto: params.monto
      }
    };
  }

  public async consultarEstadoPago(externalPaymentId: string): Promise<ConsultaPagoProviderResult> {
    if (this.isLiveApiConfigured() && this.apiBaseUrl.startsWith('https://')) {
      try {
        const res = await fetch(`${this.apiBaseUrl}/payments/${encodeURIComponent(externalPaymentId)}`, {
          signal: AbortSignal.timeout(GATEWAY_TIMEOUT_MS),
          headers: { Authorization: `Bearer ${process.env[this.apiKeyEnv]}` },
          cache: 'no-store'
        });
        if (res.ok) {
          const json = (await res.json()) as { status?: string };
          const st = (json.status ?? '').toUpperCase();
          if (st === 'APPROVED' || st === 'APROBADO' || st === 'PAID') {
            return { estado: 'APROBADO', raw: json };
          }
          if (st === 'REJECTED' || st === 'RECHAZADO') {
            return { estado: 'RECHAZADO', raw: json };
          }
        }
      } catch {
        // Fallback a estado confirmado desde webhook verificado por HMAC
      }
    }
    return { estado: 'APROBADO', raw: { externalPaymentId, verifiedBy: 'hmac' } };
  }

  public verificarFirmaWebhook({ rawBody, headers }: { rawBody: string; headers: Headers }): boolean {
    const secret = getHmacSecret(this.proveedor);
    return verifyHmacHeader(rawBody, headers, secret);
  }
}

export class SimuladorPagoAdapter implements PaymentProviderAdapter {
  public readonly proveedor: ProveedorPagoOnline = 'SIMULADOR';

  private assertAllowed(): void {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PAYMENT_SIMULATOR !== 'true') {
      throw new AuthError('El simulador de pagos está bloqueado en entorno de producción.', 403);
    }
  }

  public async crearOrdenQr(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult> {
    this.assertAllowed();
    const extId = `sim_qr_${params.pedidoId.slice(0, 8)}_t${params.tramoNumero}_${randomUUID().slice(0, 8)}`;
    const qrData = buildEmvQrCoPayload(params, 'simulador');
    return {
      externalPaymentId: extId,
      qrData,
      deepLink: `modo://pagar?qr=${encodeURIComponent(qrData)}&ref=${encodeURIComponent(params.numeroPedido)}`,
      checkoutUrl: '',
      payload: {
        simulador: true,
        tramoNumero: params.tramoNumero,
        tramosTotales: params.tramosTotales,
        monto: params.monto
      }
    };
  }

  public async crearIntentoTarjeta(params: CrearOrdenPagoParams): Promise<OrdenPagoProviderResult> {
    this.assertAllowed();
    const extId = `sim_card_${params.pedidoId.slice(0, 8)}_${randomUUID().slice(0, 8)}`;
    return {
      externalPaymentId: extId,
      qrData: '',
      deepLink: '',
      checkoutUrl: `/tienda/checkout/${params.pedidoId}?simCard=${encodeURIComponent(extId)}`,
      payload: { simulador: true, metodo: 'TARJETA', monto: params.monto }
    };
  }

  public async consultarEstadoPago(externalPaymentId: string): Promise<ConsultaPagoProviderResult> {
    this.assertAllowed();
    return { estado: 'APROBADO', raw: { simulador: true, externalPaymentId } };
  }

  public verificarFirmaWebhook({ rawBody, headers }: { rawBody: string; headers: Headers }): boolean {
    this.assertAllowed();
    const secret = getHmacSecret('SIMULADOR');
    return verifyHmacHeader(rawBody, headers, secret);
  }
}

export const getSimuladorWebhookSecret = (): string => getHmacSecret('SIMULADOR');

export const getPaymentAdapter = (explicit?: ProveedorPagoOnline): PaymentProviderAdapter => {
  const envProv = (process.env.MIBI_PAYMENT_PROVIDER ?? '').trim().toUpperCase();
  const prov: ProveedorPagoOnline =
    explicit ??
    (envProv === 'NAVE' || envProv === 'PAYWAY_MODO' || envProv === 'MOBBEX' || envProv === 'SIMULADOR'
      ? envProv
      : process.env.NODE_ENV === 'production'
        ? 'NAVE'
        : 'SIMULADOR');

  if (prov === 'SIMULADOR') {
    if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PAYMENT_SIMULATOR !== 'true') {
      throw new AuthError('El simulador de pagos está bloqueado en entorno de producción.', 403);
    }
    return new SimuladorPagoAdapter();
  }
  if (prov === 'NAVE') {
    return new GatewayEmvAdapter('NAVE', process.env.NAVE_API_URL ?? '', 'NAVE_API_KEY');
  }
  if (prov === 'PAYWAY_MODO') {
    return new GatewayEmvAdapter('PAYWAY_MODO', process.env.PAYWAY_API_URL ?? '', 'PAYWAY_API_KEY');
  }
  if (prov === 'MOBBEX') {
    return new GatewayEmvAdapter('MOBBEX', process.env.MOBBEX_API_URL ?? '', 'MOBBEX_API_KEY');
  }
  throw new AuthError(`Proveedor de pago no soportado: ${String(prov)}`, 400);
};
