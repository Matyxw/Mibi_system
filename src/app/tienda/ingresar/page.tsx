import { redirect } from 'next/navigation';
import { IngresarForm } from '@/components/tienda/ingresar-form';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaIngresarPage() {
  const { cliente, config } = await getTiendaViewerContext();
  if (cliente) {
    redirect('/tienda');
  }

  return <IngresarForm whatsappComercial={config.whatsappComercial} />;
}
