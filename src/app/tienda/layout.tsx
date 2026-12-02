import type { Metadata } from 'next';
import { Montserrat } from 'next/font/google';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap'
});

export const metadata: Metadata = {
  title: 'MIBI Mayorista · Catálogo y Pedidos B2B',
  description:
    'Portal privado mayorista de MIBI Kids Argentina. Indumentaria de agua, verano y accesorios con stock real.',
  robots: {
    index: false,
    follow: false
  }
};

export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${montserrat.className} mibi-store min-h-screen bg-white text-[#18181B]`}>
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
