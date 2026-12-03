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
}

export const getTiendaViewerContext = cache(async (): Promise<TiendaViewerContext> => {
  const [sessionToken, config] = await Promise.all([
    getClienteSessionFromCookies(),
    obtenerTiendaConfigDal()
  ]);

  if (!sessionToken) {
    return { cliente: null, config };
  }

  const verified = await verifyActiveClienteSession(sessionToken);
  if (!verified) {
    return { cliente: null, config };
  }

  return {
    cliente: verified.cliente,
    config
  };
});

export const requireTiendaPortalCliente = async (): Promise<{
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
}> => {
  const ctx = await getTiendaViewerContext();
  if (!ctx.cliente) {
    redirect('/tienda/ingresar');
  }
  return {
    cliente: ctx.cliente,
    config: ctx.config
  };
};
