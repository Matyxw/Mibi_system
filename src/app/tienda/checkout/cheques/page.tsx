import { redirect } from 'next/navigation';
import { CheckoutChequesView } from '@/components/tienda/checkout-cheques-view';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { listarCatalogoTiendaDal } from '@/lib/dal/tienda-catalogo';
import { requireTiendaPortalCliente } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaCheckoutChequesPage() {
  const [{ cliente, config }, catalogo] = await Promise.all([
    requireTiendaPortalCliente(),
    listarCatalogoTiendaDal({ incluirOcultos: false })
  ]);

  if (!cliente.permiteCheques) {
    redirect('/tienda');
  }

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={catalogo}>
      <CheckoutChequesView cliente={cliente} config={config} catalogo={catalogo} />
    </TiendaShell>
  );
}
