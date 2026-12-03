import type { Metadata } from 'next';
import { Cormorant_Garamond, Hanken_Grotesk } from 'next/font/google';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

const cormorant = Cormorant_Garamond({
  subsets: ['latin'],
  weight: ['300', '400', '500'],
  style: ['normal', 'italic'],
  variable: '--font-mibi-serif',
  display: 'swap'
});

const hanken = Hanken_Grotesk({
  subsets: ['latin'],
  weight: ['300', '400', '500'],
  variable: '--font-mibi-sans',
  display: 'swap'
});

export const metadata: Metadata = {
  title: 'Mibi · Venta mayorista',
  description: 'Colección mayorista de Mibi. Venta directa desde Belgrano, Buenos Aires.',
  robots: {
    index: false,
    follow: false
  }
};

export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${cormorant.variable} ${hanken.variable} mibi-store min-h-screen bg-white text-[#111111]`}
    >
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
