import { notFound, redirect } from 'next/navigation';
import { ProductoDetalleView } from '@/components/tienda/producto-detalle-view';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import {
  listarCatalogoTiendaDal,
  obtenerProductoTiendaPorSlugDal
} from '@/lib/dal/tienda-catalogo';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaProductoPage({
  params
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const { cliente, config } = await getTiendaViewerContext();

  if (!cliente && config.modoAcceso === 'CERRADO_LINK_PRIVADO') {
    redirect('/tienda/ingresar');
  }

  const [encontrado, catalogo] = await Promise.all([
    obtenerProductoTiendaPorSlugDal(slug),
    listarCatalogoTiendaDal({ incluirOcultos: false })
  ]);

  if (!encontrado || !encontrado.producto.publicadoTienda) {
    notFound();
  }

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={cliente ? catalogo : []}>
      <ProductoDetalleView
        producto={encontrado.producto}
        relacionados={encontrado.relacionados}
        catalogo={catalogo}
        cliente={cliente}
      />
    </TiendaShell>
  );
}
