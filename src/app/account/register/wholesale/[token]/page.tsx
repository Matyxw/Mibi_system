import { redirect } from 'next/navigation';

export default async function LegacyWholesaleInviteRedirect(props: {
  params: Promise<{ token: string }>;
}): Promise<never> {
  const { token } = await props.params;
  redirect(token ? `/tienda/invitacion/${encodeURIComponent(token)}` : '/tienda/ingresar');
}
