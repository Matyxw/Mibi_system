import type { NextRequest } from 'next/server';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { CheckoutError, obtenerEstadoPagoClienteDal } from '@/lib/dal/tienda-checkout';
import { generarQrSvg } from '@/lib/pagos/qr-svg';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pagoId: string }> }
) {
  try {
    const { session } = await requireClienteSession();
    const { pagoId } = await context.params;
    const res = await obtenerEstadoPagoClienteDal(pagoId, session.clienteId);
    const qrSvg = res.pago.qrData ? generarQrSvg(res.pago.qrData) : '';

    return jsonTiendaOk({
      ...res,
      qrSvg
    });
  } catch (err) {
    if (err instanceof CheckoutError) {
      return jsonTiendaError(err.code, err.message, err.status, err.details);
    }
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_PAGO', 'No se pudo consultar el estado del pago.', 500);
  }
}
