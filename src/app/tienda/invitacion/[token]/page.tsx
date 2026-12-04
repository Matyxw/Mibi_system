import { unstable_noStore as noStore } from 'next/cache';
import { redirect } from 'next/navigation';
import { InvitacionForm } from '@/components/tienda/invitacion-form';
import { normalizeInviteToken, verificarInvitacionMayoristaDal } from '@/lib/dal/clientes';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function TiendaInvitacionPage({
  params
}: {
  params: Promise<{ token: string }>;
}) {
  noStore();
  const { token: rawParam } = await params;
  const codigoAcceso = normalizeInviteToken(rawParam ?? '');
  const { cliente } = await getTiendaViewerContext();

  if (cliente) {
    redirect('/tienda');
  }

  const verificacion = await verificarInvitacionMayoristaDal(codigoAcceso);

  return (
    <InvitacionForm
      claveInvitacion={codigoAcceso}
      valida={verificacion.valida}
      whatsappComercial={verificacion.whatsappComercial}
    />
  );
}
