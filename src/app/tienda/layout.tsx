import type { Metadata } from 'next';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

export const metadata: Metadata = {
  title: 'MIBI Mayorista · Catálogo y Pedidos B2B',
  description:
    'Portal privado mayorista de MIBI Kids Argentina. Indumentaria UV50+, chalecos y accesorios con stock real.',
  robots: {
    index: false,
    follow: false
  }
};

export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mibi-store min-h-screen bg-white text-[#111111]">
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
