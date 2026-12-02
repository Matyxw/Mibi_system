import { PedidoRapidoView } from '@/components/tienda/pedido-rapido-view';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { listarCatalogoTiendaDal } from '@/lib/dal/tienda-catalogo';
import { requireTiendaPortalCliente } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaPedidoRapidoPage() {
  const [{ cliente, config }, catalogo] = await Promise.all([
    requireTiendaPortalCliente(),
    listarCatalogoTiendaDal({ incluirOcultos: false })
  ]);

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={catalogo}>
      <PedidoRapidoView catalogo={catalogo} cliente={cliente} config={config} />
    </TiendaShell>
  );
}
