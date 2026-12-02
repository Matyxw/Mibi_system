import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { listarPedidosClienteDal } from '@/lib/dal/clientes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { session } = await requireClienteSession();
    const pedidos = await listarPedidosClienteDal(session.clienteId);
    return jsonTiendaOk({ pedidos });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_PEDIDOS', 'No se pudieron obtener tus pedidos.', 500);
  }
}
