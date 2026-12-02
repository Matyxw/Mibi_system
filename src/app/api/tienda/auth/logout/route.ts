import type { NextRequest } from 'next/server';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, clearClienteSessionCookie } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);
    await clearClienteSessionCookie();
    return jsonTiendaOk({ closed: true });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('ACCESO_DENEGADO', err.message, err.status);
    }
    await clearClienteSessionCookie();
    return jsonTiendaOk({ closed: true });
  }
}
