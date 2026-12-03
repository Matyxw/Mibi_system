import { redirect } from 'next/navigation';
import { InvitacionForm } from '@/components/tienda/invitacion-form';
import { verificarInvitacionMayoristaDal } from '@/lib/dal/clientes';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaInvitacionPage({
  params
}: {
  params: Promise<{ token: string }>;
}) {
  const { token: codigoAcceso } = await params;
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
