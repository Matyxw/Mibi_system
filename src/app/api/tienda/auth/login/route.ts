import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import {
  assertSameOriginCsrf,
  extractClientIp,
  setClienteSessionCookie
} from '@/lib/auth/cliente-session';
import {
  checkBucketRateLimit,
  clearBucketAttempts,
  recordBucketAttempt
} from '@/lib/auth/rate-limit';
import { AuthError } from '@/lib/dal/auth';
import { autenticarClienteDal } from '@/lib/dal/clientes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const LoginSchema = z.object({
  identificador: z.string().trim().min(1, 'Ingresá tu email o CUIT.').max(160),
  password: z.string().min(1, 'Ingresá tu contraseña.').max(120)
});

const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_ATTEMPTS = 5;

export async function POST(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return jsonTiendaError(
        'DATOS_INVALIDOS',
        parsed.error.issues[0]?.message ?? 'Completá tus credenciales.',
        400
      );
    }

    const ip = extractClientIp(req);
    const normIdent = parsed.data.identificador.trim().toLowerCase();
    const keys = [`cli-ip:${ip}`, `cli-ident:${normIdent}`];
    const rl = checkBucketRateLimit(keys, LOGIN_MAX_ATTEMPTS);
    if (!rl.allowed) {
      return jsonTiendaError(
        'RATE_LIMITED',
        `Demasiados intentos fallidos. Esperá ${rl.retryAfterSec} segundos.`,
        429
      );
    }

    const authRes = await autenticarClienteDal(parsed.data.identificador, parsed.data.password);
    if (!authRes.ok) {
      if (authRes.code === 'CUENTA_PENDIENTE') {
        return jsonTiendaError(
          'CUENTA_PENDIENTE',
          'Tu cuenta está pendiente de habilitación por Administración.',
          403
        );
      }
      if (authRes.code === 'CUENTA_SUSPENDIDA') {
        return jsonTiendaError(
          'CUENTA_SUSPENDIDA',
          'Tu cuenta mayorista fue suspendida. Contactanos por WhatsApp.',
          403
        );
      }
      recordBucketAttempt(keys, LOGIN_WINDOW_MS);
      return jsonTiendaError(
        'CREDENCIALES_INVALIDAS',
        'Email/CUIT o contraseña incorrectos.',
        401
      );
    }

    clearBucketAttempts(keys);
    await setClienteSessionCookie(authRes.session);
    return jsonTiendaOk({
      cliente: authRes.cliente,
      redirectTo: '/tienda'
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('ACCESO_DENEGADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_INGRESO', 'No se pudo iniciar sesión.', 500);
  }
}
