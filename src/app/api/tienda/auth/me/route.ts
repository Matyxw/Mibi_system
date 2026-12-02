import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { cliente } = await requireClienteSession();
    return jsonTiendaOk({ cliente });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_SESION', 'No se pudo validar tu sesión.', 500);
  }
}
