import type { NextRequest } from 'next/server';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { CheckoutError, regenerarPagoExpiradoDal } from '@/lib/dal/tienda-checkout';
import { generarQrSvg } from '@/lib/pagos/qr-svg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pagoId: string }> }
) {
  try {
    assertSameOriginCsrf(req);
    const { session } = await requireClienteSession();
    const { pagoId } = await context.params;

    const pago = await regenerarPagoExpiradoDal(pagoId, session.clienteId);
    const qrSvg = pago.qrData ? generarQrSvg(pago.qrData) : '';
    return jsonTiendaOk({ pago, qrSvg }, 201);
  } catch (err) {
    if (err instanceof CheckoutError) {
      return jsonTiendaError(err.code, err.message, err.status, err.details);
    }
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_REGENERAR', 'No se pudo generar un nuevo código de pago.', 500);
  }
}
