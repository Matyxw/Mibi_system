import { redirect } from 'next/navigation';

export default function LegacyWholesaleRedirect(): never {
  redirect('/tienda/ingresar');
}
