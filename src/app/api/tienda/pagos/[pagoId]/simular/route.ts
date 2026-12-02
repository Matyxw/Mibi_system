import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import {
  CheckoutError,
  obtenerEstadoPagoClienteDal,
  procesarWebhookPagoDal
} from '@/lib/dal/tienda-checkout';
import { getSimuladorWebhookSecret, signWebhookHmac } from '@/lib/pagos/adapter';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SimularSchema = z.object({
  estado: z.enum(['APROBADO', 'RECHAZADO', 'EXPIRADO']).default('APROBADO')
});

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pagoId: string }> }
) {
  if (process.env.NODE_ENV === 'production' && process.env.ALLOW_PAYMENT_SIMULATOR !== 'true') {
    return jsonTiendaError(
      'SIMULADOR_DESHABILITADO',
      'Esta operación solo está disponible en entorno de pruebas.',
      403
    );
  }

  try {
    assertSameOriginCsrf(req);
    const { session } = await requireClienteSession();
    const { pagoId } = await context.params;

    const raw = (await req.json().catch(() => ({}))) as unknown;
    const parsed = SimularSchema.safeParse(raw);
    const estado = parsed.success ? parsed.data.estado : 'APROBADO';

    const actual = await obtenerEstadoPagoClienteDal(pagoId, session.clienteId);
    if (actual.pago.proveedor !== 'SIMULADOR' || !actual.pago.externalPaymentId) {
      return jsonTiendaError(
        'PROVEEDOR_NO_SIMULADOR',
        'El pago seleccionado no corresponde a una orden de simulación válida.',
        400
      );
    }

    const payloadBody = JSON.stringify({
      externalPaymentId: actual.pago.externalPaymentId,
      estado
    });
    const secret = getSimuladorWebhookSecret();
    const sig = signWebhookHmac(payloadBody, secret);
    const headers = new Headers({
      'content-type': 'application/json',
      'x-mibi-signature': sig
    });

    const res = await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: actual.pago.externalPaymentId,
      rawBody: payloadBody,
      headers,
      estadoForzado: estado
    });

    return jsonTiendaOk(res, 200);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    if (err instanceof CheckoutError) {
      return jsonTiendaError(err.code, err.message, err.status, err.details);
    }
    return jsonTiendaError('ERROR_SIMULACION', 'No se pudo procesar la simulación.', 500);
  }
}
