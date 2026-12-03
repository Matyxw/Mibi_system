import type { Metadata } from 'next';
import { Fredoka, Nunito } from 'next/font/google';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

const fredoka = Fredoka({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mibi-display',
  display: 'swap'
});

const nunito = Nunito({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mibi-sans',
  display: 'swap'
});

export const metadata: Metadata = {
  title: 'Mibi · Tienda Mayorista Oficial',
  description:
    'Los diseños más seguros y más lindos para sus primeras experiencias en el agua. Colección mayorista Mibi desde Belgrano, Buenos Aires.',
  robots: {
    index: false,
    follow: false
  }
};

export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${fredoka.variable} ${nunito.variable} mibi-store min-h-screen bg-[#FFFDFE] text-[#1B1718]`}
    >
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
