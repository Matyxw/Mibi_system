import { SignJWT, jwtVerify } from 'jose';
import type { RolUsuario, SessionCliente, SessionUser } from '@/lib/types';

export const SESSION_DURATION_SECONDS = 60 * 60 * 12; // 12 horas
export const CLIENTE_SESSION_DURATION_SECONDS = 60 * 60 * 24 * 7; // 7 días

export const getSessionCookieName = (): string =>
  process.env.NODE_ENV === 'production' ? '__Host-mibi_session' : 'mibi_session';

export const getClienteSessionCookieName = (): string =>
  process.env.NODE_ENV === 'production' ? '__Host-mibi_cliente_session' : 'mibi_cliente_session';

const getJwtSecretKey = (): Uint8Array => {
  const raw = process.env.AUTH_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!raw || raw.length < 32) {
      throw new Error('FATAL: AUTH_SECRET debe configurarse con al menos 32 bytes en producción.');
    }
    return new TextEncoder().encode(raw);
  }
  const devSecret =
    raw && raw.length >= 32 ? raw : 'mibi-dev-only-local-bunker-secret-key-min-32-bytes';
  return new TextEncoder().encode(devSecret);
};

export const signSessionToken = async (user: SessionUser): Promise<string> => {
  return new SignJWT({
    scope: 'ERP',
    userId: user.userId,
    username: user.username,
    nombre: user.nombre,
    rol: user.rol,
    tokenVersion: user.tokenVersion
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(user.userId)
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DURATION_SECONDS}s`)
    .sign(getJwtSecretKey());
};

export const verifySessionToken = async (token: string): Promise<SessionUser | null> => {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ['HS256']
    });
    const scope = payload['scope'];
    if (scope !== undefined && scope !== 'ERP') {
      return null;
    }
    if (typeof payload['clienteId'] === 'string') {
      return null;
    }
    const userId = typeof payload['userId'] === 'string' ? payload['userId'] : '';
    const username = typeof payload['username'] === 'string' ? payload['username'] : '';
    const nombre = typeof payload['nombre'] === 'string' ? payload['nombre'] : '';
    const rolRaw = payload['rol'];
    const rol: RolUsuario | null =
      rolRaw === 'ADMIN' ||
      rolRaw === 'VENTAS' ||
      rolRaw === 'DEPOSITO' ||
      rolRaw === 'VENTAS_DEPOSITO'
        ? rolRaw
        : null;
    const tokenVersion = typeof payload['tokenVersion'] === 'number' ? payload['tokenVersion'] : 0;

    if (!userId || !username || !nombre || !rol || tokenVersion < 1) {
      return null;
    }
    return { userId, username, nombre, rol, tokenVersion };
  } catch {
    return null;
  }
};

export const signClienteSessionToken = async (session: SessionCliente): Promise<string> => {
  return new SignJWT({
    scope: 'CLIENTE',
    clienteId: session.clienteId,
    email: session.email,
    nombreFantasia: session.nombreFantasia,
    razonSocial: session.razonSocial,
    cuit: session.cuit,
    descuentoPorc: session.descuentoPorc,
    permiteCuentaCorriente: session.permiteCuentaCorriente,
    tokenVersion: session.tokenVersion
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(session.clienteId)
    .setIssuedAt()
    .setExpirationTime(`${CLIENTE_SESSION_DURATION_SECONDS}s`)
    .sign(getJwtSecretKey());
};

export const verifyClienteSessionToken = async (token: string): Promise<SessionCliente | null> => {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, getJwtSecretKey(), {
      algorithms: ['HS256']
    });
    if (payload['scope'] !== 'CLIENTE') {
      return null;
    }
    const clienteId = typeof payload['clienteId'] === 'string' ? payload['clienteId'] : '';
    const email = typeof payload['email'] === 'string' ? payload['email'] : '';
    const nombreFantasia =
      typeof payload['nombreFantasia'] === 'string' ? payload['nombreFantasia'] : '';
    const razonSocial = typeof payload['razonSocial'] === 'string' ? payload['razonSocial'] : '';
    const cuit = typeof payload['cuit'] === 'string' ? payload['cuit'] : '';
    const descuentoPorc =
      typeof payload['descuentoPorc'] === 'number' ? payload['descuentoPorc'] : 0;
    const permiteCuentaCorriente = payload['permiteCuentaCorriente'] === true;
    const tokenVersion = typeof payload['tokenVersion'] === 'number' ? payload['tokenVersion'] : 0;

    if (!clienteId || !email || !cuit || tokenVersion < 1) {
      return null;
    }
    return {
      scope: 'CLIENTE',
      clienteId,
      email,
      nombreFantasia: nombreFantasia || razonSocial || email,
      razonSocial: razonSocial || nombreFantasia || email,
      cuit,
      descuentoPorc,
      permiteCuentaCorriente,
      tokenVersion
    };
  } catch {
    return null;
  }
};
