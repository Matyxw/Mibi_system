import { redirect } from 'next/navigation';
import { IngresarForm } from '@/components/tienda/ingresar-form';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaIngresarPage() {
  const { cliente, config } = await getTiendaViewerContext();
  if (cliente) {
    redirect('/tienda');
  }

  return (
    <TiendaShell cliente={null} config={config} catalogo={[]}>
      <IngresarForm whatsappComercial={config.whatsappComercial} />
    </TiendaShell>
  );
}
