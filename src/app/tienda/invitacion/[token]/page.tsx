import { redirect } from 'next/navigation';
import { InvitacionForm } from '@/components/tienda/invitacion-form';
import { TiendaShell } from '@/components/tienda/tienda-shell';
import { verificarInvitacionMayoristaDal } from '@/lib/dal/clientes';
import { getTiendaViewerContext } from '@/lib/tienda-server';

export const dynamic = 'force-dynamic';

export default async function TiendaInvitacionPage({
  params
}: {
  params: Promise<{ token: string }>;
}) {
  const { token: codigoAcceso } = await params;
  const { cliente, config } = await getTiendaViewerContext();

  if (cliente) {
    redirect('/tienda');
  }

  const verificacion = await verificarInvitacionMayoristaDal(codigoAcceso);

  return (
    <TiendaShell cliente={null} config={config} catalogo={[]}>
      <InvitacionForm
        claveInvitacion={codigoAcceso}
        valida={verificacion.valida}
        whatsappComercial={verificacion.whatsappComercial}
      />
    </TiendaShell>
  );
}
