import type { NextRequest } from 'next/server';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { AuthError } from '@/lib/dal/auth';
import { CheckoutError, procesarWebhookPagoDal } from '@/lib/dal/tienda-checkout';
import type { EstadoPagoOnline, ProveedorPagoOnline } from '@/lib/types';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const normalizarProveedor = (raw: string): ProveedorPagoOnline | null => {
  const up = raw.trim().toUpperCase().replace(/-/g, '_');
  if (up === 'NAVE') return 'NAVE';
  if (up === 'PAYWAY_MODO' || up === 'PAYWAY' || up === 'MODO') return 'PAYWAY_MODO';
  if (up === 'MOBBEX') return 'MOBBEX';
  if (up === 'SIMULADOR') return 'SIMULADOR';
  return null;
};

const extractExternalPaymentId = (payload: Record<string, unknown>): string => {
  const candidates = [
    payload.externalPaymentId,
    payload.external_payment_id,
    payload.payment_id,
    payload.paymentId,
    payload.id
  ];
  for (const val of candidates) {
    if (typeof val === 'string' && val.trim().length > 0) return val.trim();
  }
  const nestedData = payload.data;
  if (nestedData && typeof nestedData === 'object') {
    const obj = nestedData as Record<string, unknown>;
    for (const key of ['externalPaymentId', 'external_payment_id', 'payment_id', 'id']) {
      const val = obj[key];
      if (typeof val === 'string' && val.trim().length > 0) return val.trim();
    }
  }
  return '';
};

const extractEstadoForzado = (
  proveedor: ProveedorPagoOnline,
  payload: Record<string, unknown>
): EstadoPagoOnline | undefined => {
  if (proveedor !== 'SIMULADOR') return undefined;
  const raw = typeof payload.estado === 'string' ? payload.estado.trim().toUpperCase() : '';
  if (raw === 'APROBADO' || raw === 'RECHAZADO' || raw === 'EXPIRADO') {
    return raw;
  }
  return undefined;
};

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ proveedor: string }> }
) {
  try {
    const { proveedor: paramProv } = await context.params;
    const proveedor = normalizarProveedor(paramProv);
    if (!proveedor) {
      return jsonTiendaError('PROVEEDOR_INVALIDO', 'Proveedor de pago no soportado.', 400);
    }

    const rawBody = await req.text();
    let parsedJson: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(rawBody) as unknown;
      if (candidate && typeof candidate === 'object') {
        parsedJson = candidate as Record<string, unknown>;
      }
    } catch {
      return jsonTiendaError('PAYLOAD_INVALIDO', 'Cuerpo JSON de webhook inválido.', 400);
    }

    const externalPaymentId = extractExternalPaymentId(parsedJson);
    if (!externalPaymentId) {
      return jsonTiendaError('PAYMENT_ID_FALTANTE', 'Falta identificador externo del pago.', 400);
    }

    const resultado = await procesarWebhookPagoDal({
      proveedor,
      externalPaymentId,
      rawBody,
      headers: req.headers,
      estadoForzado: extractEstadoForzado(proveedor, parsedJson)
    });

    return jsonTiendaOk(resultado, 200);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('WEBHOOK_NO_AUTORIZADO', err.message, err.status);
    }
    if (err instanceof CheckoutError) {
      return jsonTiendaError(err.code, err.message, err.status, err.details);
    }
    return jsonTiendaError('ERROR_WEBHOOK', 'Error al procesar notificación de pago.', 500);
  }
}
