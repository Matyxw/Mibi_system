import 'server-only';

import { cache } from 'react';
import { redirect } from 'next/navigation';
import { getClienteSessionFromCookies } from '@/lib/auth/cliente-session';
import { verifyActiveClienteSession } from '@/lib/dal/clientes';
import { obtenerTiendaConfigDal } from '@/lib/dal/tienda-catalogo';
import type { ClientePublicoDTO, TiendaConfigRecord } from '@/lib/types';

export interface TiendaViewerContext {
  cliente: ClientePublicoDTO | null;
  config: TiendaConfigRecord;
  hadStaleCookie: boolean;
}

export const getTiendaViewerContext = cache(async (): Promise<TiendaViewerContext> => {
  const [sessionToken, config] = await Promise.all([
    getClienteSessionFromCookies(),
    obtenerTiendaConfigDal({ bypassCache: true })
  ]);

  if (!sessionToken) {
    return { cliente: null, config, hadStaleCookie: false };
  }

  const verified = await verifyActiveClienteSession(sessionToken);
  if (!verified) {
    return { cliente: null, config, hadStaleCookie: true };
  }

  return {
    cliente: verified.cliente,
    config,
    hadStaleCookie: false
  };
});

export const requireTiendaPortalCliente = async (): Promise<{
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
}> => {
  const ctx = await getTiendaViewerContext();
  if (!ctx.cliente) {
    redirect(ctx.hadStaleCookie ? '/tienda/ingresar?revoked=1' : '/tienda/ingresar');
  }
  return {
    cliente: ctx.cliente,
    config: ctx.config
  };
};
