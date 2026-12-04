import { redirect } from 'next/navigation';
import { IngresarForm } from '@/components/tienda/ingresar-form';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function TiendaIngresarPage({
  searchParams
}: {
  searchParams: Promise<{ revoked?: string }>;
}) {
  const [{ cliente, config }, resolvedParams] = await Promise.all([
    getTiendaViewerContext(),
    searchParams
  ]);
  if (cliente) {
    redirect('/tienda');
  }

  return (
    <IngresarForm
      whatsappComercial={config.whatsappComercial}
      revokedReason={resolvedParams?.revoked === '1'}
    />
  );
}
