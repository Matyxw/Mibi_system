import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import {
  assertSameOriginCsrf,
  extractClientIp,
  setClienteSessionCookie
} from '@/lib/auth/cliente-session';
import { checkBucketRateLimit, recordBucketAttempt } from '@/lib/auth/rate-limit';
import { AuthError } from '@/lib/dal/auth';
import {
  ClienteConflictError,
  InvitacionInvalidaError,
  registrarClientePorInvitacionDal
} from '@/lib/dal/clientes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const RegisterSchema = z.object({
  inviteToken: z.string().trim().min(1, 'Enlace de invitación requerido.').max(200),
  razonSocial: z.string().trim().min(2, 'Ingresá la razón social o nombre legal.').max(180),
  nombreFantasia: z.string().trim().min(2, 'Ingresá el nombre del local o marca.').max(180),
  cuit: z.string().trim().min(11, 'Ingresá un CUIT de 11 dígitos.').max(20),
  condicionIva: z.enum(['RI', 'MONOTRIBUTO', 'EXENTO', 'CF']),
  email: z.string().trim().email('Ingresá un email comercial válido.').max(160),
  password: z
    .string()
    .min(8, 'La contraseña debe tener al menos 8 caracteres.')
    .max(120),
  whatsapp: z.string().trim().min(6, 'Ingresá un WhatsApp de contacto.').max(60),
  domicilioFiscal: z.string().trim().max(240).optional(),
  domicilioEntrega: z.string().trim().min(4, 'Ingresá el domicilio de entrega.').max(240),
  localidad: z.string().trim().min(2, 'Ingresá la localidad.').max(120),
  provincia: z.string().trim().min(2, 'Ingresá la provincia.').max(120),
  transporteHabitual: z.string().trim().max(120).optional(),
  website_url: z.string().max(300).optional()
});

const REGISTER_WINDOW_MS = 60 * 60 * 1000; // 1 hora
const REGISTER_MAX_PER_IP = 5;

export async function POST(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);

    const ip = extractClientIp(req);
    const rlKey = [`reg-ip:${ip}`];
    const rl = checkBucketRateLimit(rlKey, REGISTER_MAX_PER_IP);
    if (!rl.allowed) {
      return jsonTiendaError(
        'RATE_LIMITED',
        `Demasiadas solicitudes. Intentá nuevamente en ${rl.retryAfterSec} segundos.`,
        429
      );
    }

    const body = (await req.json().catch(() => null)) as unknown;
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return jsonTiendaError(
        'DATOS_INVALIDOS',
        parsed.error.issues[0]?.message ?? 'Revisá los campos ingresados.',
        400,
        parsed.error.flatten()
      );
    }

    // Honeypot anti-bots: responde 200 silencioso sin crear cuenta ni emitir sesión
    if (parsed.data.website_url && parsed.data.website_url.trim().length > 0) {
      return jsonTiendaOk({ autoLogin: false, redirectTo: '/tienda/ingresar' }, 200);
    }

    recordBucketAttempt(rlKey, REGISTER_WINDOW_MS);

    const res = await registrarClientePorInvitacionDal({
      inviteToken: parsed.data.inviteToken,
      razonSocial: parsed.data.razonSocial,
      nombreFantasia: parsed.data.nombreFantasia,
      cuit: parsed.data.cuit,
      condicionIva: parsed.data.condicionIva,
      email: parsed.data.email,
      password: parsed.data.password,
      whatsapp: parsed.data.whatsapp,
      domicilioFiscal: parsed.data.domicilioFiscal,
      domicilioEntrega: parsed.data.domicilioEntrega,
      localidad: parsed.data.localidad,
      provincia: parsed.data.provincia,
      transporteHabitual: parsed.data.transporteHabitual
    });

    if (res.autoApproved && res.session) {
      await setClienteSessionCookie(res.session);
      return jsonTiendaOk(
        {
          cliente: res.cliente,
          autoLogin: true,
          redirectTo: '/tienda'
        },
        201
      );
    }

    return jsonTiendaOk(
      {
        cliente: res.cliente,
        autoLogin: false,
        redirectTo: '/tienda/ingresar'
      },
      201
    );
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('ACCESO_DENEGADO', err.message, err.status);
    }
    if (err instanceof InvitacionInvalidaError) {
      return jsonTiendaError('INVITACION_INVALIDA', err.message, 403);
    }
    if (err instanceof ClienteConflictError) {
      return jsonTiendaError('CLIENTE_EXISTENTE', err.message, 409);
    }
    const msg = err instanceof Error && err.message ? err.message : 'No se pudo completar el alta.';
    return jsonTiendaError('ERROR_ALTA', msg, 400);
  }
}
