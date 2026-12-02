import { MiCuentaView } from '@/components/tienda/mi-cuenta-view';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { listarPedidosClienteDal } from '@/lib/dal/clientes';
import { listarCatalogoTiendaDal } from '@/lib/dal/tienda-catalogo';
import { requireTiendaPortalCliente } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaMiCuentaPage() {
  const { cliente, config } = await requireTiendaPortalCliente();
  const [pedidos, catalogo] = await Promise.all([
    listarPedidosClienteDal(cliente.id),
    listarCatalogoTiendaDal({ incluirOcultos: false })
  ]);

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={catalogo}>
      <MiCuentaView clienteInicial={cliente} pedidos={pedidos} catalogo={catalogo} />
    </TiendaShell>
  );
}
