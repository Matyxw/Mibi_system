import { notFound } from 'next/navigation';
import { CheckoutView } from '@/components/tienda/checkout-view';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { listarCatalogoTiendaDal } from '@/lib/dal/tienda-catalogo';
import { obtenerCheckoutPedidoClienteDal } from '@/lib/dal/tienda-checkout';
import { generarQrSvg } from '@/lib/pagos/qr-svg';
import { requireTiendaPortalCliente } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaCheckoutPage({
  params
}: {
  params: Promise<{ pedidoId: string }>;
}) {
  const { pedidoId } = await params;
  const { cliente, config } = await requireTiendaPortalCliente();

  const [checkoutData, catalogo] = await Promise.all([
    obtenerCheckoutPedidoClienteDal(pedidoId, cliente.id),
    listarCatalogoTiendaDal({ incluirOcultos: false })
  ]);

  if (!checkoutData) {
    notFound();
  }

  const qrSvgInicial = checkoutData.tramoActivo?.qrData
    ? generarQrSvg(checkoutData.tramoActivo.qrData)
    : '';
  const simuladorDisponible =
    process.env.NODE_ENV !== 'production' || process.env.ALLOW_PAYMENT_SIMULATOR === 'true';

  return (
    <TiendaShell cliente={cliente} config={config} catalogo={catalogo}>
      <CheckoutView
        cliente={cliente}
        config={config}
        pedidoInicial={checkoutData.pedido}
        pagosIniciales={checkoutData.pagos}
        tramoActivoInicial={checkoutData.tramoActivo}
        qrSvgInicial={qrSvgInicial}
        simuladorDisponible={simuladorDisponible}
      />
    </TiendaShell>
  );
}
