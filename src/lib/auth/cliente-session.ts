import 'server-only';

import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import { AuthError } from '@/lib/dal/auth';
import { verifyActiveClienteSession } from '@/lib/dal/clientes';
import type { ClientePublicoDTO, SessionCliente } from '@/lib/types';
import {
  CLIENTE_SESSION_DURATION_SECONDS,
  getClienteSessionCookieName,
  signClienteSessionToken,
  verifyClienteSessionToken
} from './jwt';

export const setClienteSessionCookie = async (session: SessionCliente): Promise<void> => {
  const token = await signClienteSessionToken(session);
  const cookieStore = await cookies();
  cookieStore.set(getClienteSessionCookieName(), token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: CLIENTE_SESSION_DURATION_SECONDS
  });
};

export const clearClienteSessionCookie = async (): Promise<void> => {
  const cookieStore = await cookies();
  cookieStore.set(getClienteSessionCookieName(), '', {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 0
  });
};

export const getClienteSessionFromCookies = async (): Promise<SessionCliente | null> => {
  const cookieStore = await cookies();
  const token = cookieStore.get(getClienteSessionCookieName())?.value;
  if (!token) return null;
  return verifyClienteSessionToken(token);
};

export const requireClienteSession = async (): Promise<{
  session: SessionCliente;
  cliente: ClientePublicoDTO;
}> => {
  const tokenSession = await getClienteSessionFromCookies();
  if (!tokenSession) {
    throw new AuthError('Ingresá con tu cuenta mayorista para continuar.', 401);
  }
  const verified = await verifyActiveClienteSession(tokenSession);
  if (!verified) {
    throw new AuthError('Tu sesión comercial expiró o fue suspendida.', 401);
  }
  return verified;
};

const normalizeHostHeader = (raw: string | null): string =>
  (raw ?? '')
    .split(',')[0]!
    .trim()
    .toLowerCase();

export const assertSameOriginCsrf = (req: NextRequest): void => {
  const secFetchSite = (req.headers.get('sec-fetch-site') ?? '').toLowerCase();
  if (secFetchSite === 'cross-site') {
    throw new AuthError('Solicitud bloqueada por protección entre sitios.', 403);
  }

  const allowedHosts = new Set<string>();
  const reqHost = normalizeHostHeader(req.headers.get('x-forwarded-host') || req.headers.get('host'));
  if (reqHost) allowedHosts.add(reqHost);
  if (req.nextUrl.host) allowedHosts.add(req.nextUrl.host.toLowerCase());
  const tiendaHost = (process.env.TIENDA_HOST ?? '').trim().toLowerCase();
  const erpHost = (process.env.ERP_HOST ?? '').trim().toLowerCase();
  if (tiendaHost) allowedHosts.add(tiendaHost);
  if (erpHost) allowedHosts.add(erpHost);

  const origin = req.headers.get('origin');
  if (origin !== null) {
    if (origin === 'null' || !origin.trim()) {
      throw new AuthError('Origen de solicitud inválido.', 403);
    }
    try {
      const originHost = new URL(origin).host.toLowerCase();
      if (!allowedHosts.has(originHost)) {
        throw new AuthError('Origen de solicitud no permitido.', 403);
      }
      return;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('Encabezado Origin inválido.', 403);
    }
  }

  const referer = req.headers.get('referer');
  if (referer) {
    try {
      const refHost = new URL(referer).host.toLowerCase();
      if (!allowedHosts.has(refHost)) {
        throw new AuthError('Referer no permitido.', 403);
      }
      return;
    } catch (err) {
      if (err instanceof AuthError) throw err;
      throw new AuthError('Encabezado Referer inválido.', 403);
    }
  }

  if (process.env.NODE_ENV === 'production' && secFetchSite !== 'same-origin') {
    throw new AuthError('Falta validación de origen de la solicitud.', 403);
  }
};

export const extractClientIp = (req: NextRequest): string => {
  const forwarded = req.headers.get('x-forwarded-for');
  if (forwarded) {
    return forwarded.split(',')[0]?.trim() || '127.0.0.1';
  }
  return req.headers.get('x-real-ip')?.trim() || '127.0.0.1';
};
