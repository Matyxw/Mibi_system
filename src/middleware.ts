import { NextResponse, type NextRequest } from 'next/server';
import {
  CLIENTE_SESSION_DURATION_SECONDS,
  getClienteSessionCookieName,
  getSessionCookieName,
  SESSION_DURATION_SECONDS,
  signClienteSessionToken,
  signSessionToken,
  verifyClienteSessionToken,
  verifySessionToken
} from '@/lib/auth/jwt';

const ERP_PUBLIC_PATHS = new Set(['/login', '/robots.txt']);

const normalizeHost = (raw: string | null): string =>
  (raw ?? '')
    .split(',')[0]!
    .trim()
    .toLowerCase()
    .split(':')[0] ?? '';

const resolveRewriteForTiendaHost = (pathname: string): string | null => {
  if (pathname === '/') return '/tienda';
  if (pathname === '/ingresar') return '/tienda/ingresar';
  if (pathname === '/pedido-rapido') return '/tienda/pedido-rapido';
  if (pathname === '/mi-cuenta') return '/tienda/mi-cuenta';
  if (pathname.startsWith('/invitacion/')) return `/tienda${pathname}`;
  if (pathname.startsWith('/producto/')) return `/tienda${pathname}`;
  if (pathname.startsWith('/checkout/')) return `/tienda${pathname}`;
  return null;
};

const isErpRestrictedPathOnTiendaHost = (pathname: string): boolean =>
  pathname === '/login' ||
  pathname.startsWith('/api/sync') ||
  pathname.startsWith('/api/export') ||
  pathname.startsWith('/api/import') ||
  pathname.startsWith('/api/pagos/');

const isDualAuthComprobantePath = (pathname: string): boolean =>
  pathname.startsWith('/api/cheques/');

const isPublicTiendaPage = (pathname: string): boolean =>
  pathname === '/tienda/ingresar' ||
  pathname.startsWith('/tienda/invitacion/');

const isPublicTiendaApi = (pathname: string): boolean =>
  pathname === '/api/tienda/auth/login' ||
  pathname === '/api/tienda/auth/register' ||
  pathname === '/api/tienda/auth/logout';

export async function middleware(request: NextRequest): Promise<NextResponse> {
  const { pathname } = request.nextUrl;

  if (
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/_vercel/') ||
    pathname === '/favicon.ico' ||
    pathname === '/favicon.png' ||
    pathname === '/favicon.svg' ||
    pathname === '/robots.txt' ||
    pathname === '/mibi-logo-pink.png' ||
    pathname === '/mibi-logo-ink.png' ||
    pathname === '/mibi-logo-white.png' ||
    pathname.startsWith('/tienda/productos/') ||
    pathname.startsWith('/tienda/banners/') ||
    pathname === '/tienda/hero-editorial.webp'
  ) {
    return NextResponse.next();
  }

  // Endpoint público SRE solo-lectura de salud (sin secretos ni cookies)
  if (pathname === '/api/health') {
    const res = NextResponse.next();
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  // Webhooks externos validan firma criptográfica HMAC en el handler
  if (pathname.startsWith('/api/webhooks/')) {
    const res = NextResponse.next();
    res.headers.set('Cache-Control', 'no-store');
    return res;
  }

  // Compatibilidad con URL previa de invitación mayorista en Tiendanube
  if (pathname.startsWith('/account/register/wholesale/')) {
    const rawSegment = pathname.slice('/account/register/wholesale/'.length);
    let decodedSegment = rawSegment;
    try {
      decodedSegment = decodeURIComponent(rawSegment);
    } catch {
      decodedSegment = rawSegment;
    }
    const token = decodedSegment.trim().replace(/\/+$/, '').replace(/[.,;:!?)\]]+$/g, '').trim();
    const dest = token ? `/tienda/invitacion/${encodeURIComponent(token)}` : '/tienda/ingresar';
    return NextResponse.redirect(new URL(dest, request.url), 307);
  }
  if (pathname === '/account/register/wholesale') {
    return NextResponse.redirect(new URL('/tienda/ingresar', request.url), 307);
  }

  const tiendaHostEnv = normalizeHost(process.env.TIENDA_HOST ?? null);
  const reqHost = normalizeHost(
    request.headers.get('x-forwarded-host') || request.headers.get('host') || request.nextUrl.host
  );
  const isTiendaHost = Boolean(tiendaHostEnv && reqHost === tiendaHostEnv);

  if (isTiendaHost && isErpRestrictedPathOnTiendaHost(pathname)) {
    return NextResponse.json({ ok: false, code: 'NOT_FOUND', error: 'No encontrado.' }, { status: 404 });
  }

  // ZONA COMPARTIDA: Descarga segura de comprobantes de cheques (ADMIN del ERP o CLIENTE dueño)
  if (isDualAuthComprobantePath(pathname)) {
    const erpCookieName = getSessionCookieName();
    const clienteCookieName = getClienteSessionCookieName();
    const erpToken = request.cookies.get(erpCookieName)?.value ?? '';
    const clienteToken = request.cookies.get(clienteCookieName)?.value ?? '';

    const [erpSession, clienteSession] = await Promise.all([
      verifySessionToken(erpToken),
      verifyClienteSessionToken(clienteToken)
    ]);

    if (!erpSession && !clienteSession) {
      return NextResponse.json(
        { ok: false, code: 'NO_AUTORIZADO', error: 'No autorizado' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const res = NextResponse.next();
    res.headers.set('Cache-Control', 'private, no-store');

    const secureCookie = process.env.NODE_ENV === 'production';
    if (erpSession) {
      const refreshedErp = await signSessionToken(erpSession);
      res.cookies.set(erpCookieName, refreshedErp, {
        httpOnly: true,
        secure: secureCookie,
        sameSite: 'lax',
        path: '/',
        maxAge: SESSION_DURATION_SECONDS
      });
    }
    if (clienteSession) {
      const refreshedCli = await signClienteSessionToken(clienteSession);
      res.cookies.set(clienteCookieName, refreshedCli, {
        httpOnly: true,
        secure: secureCookie,
        sameSite: 'lax',
        path: '/',
        maxAge: CLIENTE_SESSION_DURATION_SECONDS
      });
    }
    return res;
  }

  const rewriteTarget = isTiendaHost ? resolveRewriteForTiendaHost(pathname) : null;
  const effectivePath = rewriteTarget ?? pathname;

  // ZONA A: TIENDA MAYORISTA B2B (aislamiento estricto con cookie propia CLIENTE)
  if (effectivePath.startsWith('/tienda') || effectivePath.startsWith('/api/tienda/')) {
    const clienteCookieName = getClienteSessionCookieName();
    const clienteToken = request.cookies.get(clienteCookieName)?.value ?? '';
    const clienteSession = await verifyClienteSessionToken(clienteToken);

    if (isPublicTiendaApi(effectivePath) || isPublicTiendaPage(effectivePath)) {
      const res = rewriteTarget
        ? (() => {
            const url = request.nextUrl.clone();
            url.pathname = rewriteTarget;
            return NextResponse.rewrite(url);
          })()
        : NextResponse.next();
      res.headers.set('Cache-Control', 'no-store');
      if (effectivePath.startsWith('/tienda')) {
        res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
      }
      if (
        effectivePath === '/tienda/ingresar' &&
        request.nextUrl.searchParams.get('revoked') === '1'
      ) {
        res.cookies.set(clienteCookieName, '', {
          httpOnly: true,
          secure: process.env.NODE_ENV === 'production',
          sameSite: 'lax',
          path: '/',
          maxAge: 0
        });
      }
      return res;
    }

    if (!clienteSession) {
      if (effectivePath.startsWith('/api/tienda/')) {
        return NextResponse.json(
          { ok: false, code: 'NO_AUTORIZADO', error: 'Ingresá con tu cuenta mayorista.' },
          { status: 401, headers: { 'Cache-Control': 'no-store' } }
        );
      }
      const loginUrl = new URL(isTiendaHost ? '/ingresar' : '/tienda/ingresar', request.url);
      return NextResponse.redirect(loginUrl);
    }

    const refreshed = await signClienteSessionToken(clienteSession);
    const res = rewriteTarget
      ? (() => {
          const url = request.nextUrl.clone();
          url.pathname = rewriteTarget;
          return NextResponse.rewrite(url);
        })()
      : NextResponse.next();

    res.headers.set('Cache-Control', 'no-store');
    if (effectivePath.startsWith('/tienda')) {
      res.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    }
    res.cookies.set(clienteCookieName, refreshed, {
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
      path: '/',
      maxAge: CLIENTE_SESSION_DURATION_SECONDS
    });
    return res;
  }

  // ZONA B: ERP INTERNO MIBI (solo scope ERP)
  const erpCookieName = getSessionCookieName();
  const erpToken = request.cookies.get(erpCookieName)?.value ?? '';
  const erpSession = await verifySessionToken(erpToken);

  if (ERP_PUBLIC_PATHS.has(pathname)) {
    if (pathname === '/login' && request.nextUrl.searchParams.get('revoked') === '1') {
      const response = NextResponse.next();
      response.cookies.set(erpCookieName, '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'lax',
        path: '/',
        maxAge: 0
      });
      return response;
    }
    return NextResponse.next();
  }

  if (!erpSession) {
    if (pathname.startsWith('/api/')) {
      return NextResponse.json(
        { error: 'No autorizado' },
        { status: 401, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.redirect(new URL('/login', request.url));
  }

  const response = NextResponse.next();
  response.headers.set('Cache-Control', 'no-store');
  const refreshedToken = await signSessionToken(erpSession);
  response.cookies.set(erpCookieName, refreshedToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DURATION_SECONDS
  });
  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image).*)']
};
