import { Suspense } from 'react';
import { redirect } from 'next/navigation';
import { CatalogoGrid } from '@/components/tienda/catalogo-grid';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { listarCatalogoTiendaDal } from '@/lib/dal/tienda-catalogo';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaCatalogoPage() {
  const { cliente, config } = await getTiendaViewerContext();

  if (!cliente && config.modoAcceso === 'CERRADO_LINK_PRIVADO') {
    redirect('/tienda/ingresar');
  }

  const catalogo = await listarCatalogoTiendaDal({ incluirOcultos: false });

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={cliente ? catalogo : []}>
      <Suspense fallback={<div className="p-8 text-[13px] text-[#544D50]">Cargando colección...</div>}>
        <CatalogoGrid
          catalogo={catalogo}
          cliente={cliente}
          compraMinimaMontoNeto={config.compraMinimaMontoNeto}
        />
      </Suspense>
    </TiendaShell>
  );
}
