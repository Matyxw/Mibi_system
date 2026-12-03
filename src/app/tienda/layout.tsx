import type { Metadata } from 'next';
import { Fraunces, Hanken_Grotesk } from 'next/font/google';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

const fraunces = Fraunces({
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
      className={`${fraunces.variable} ${hanken.variable} mibi-store min-h-screen bg-[#FFFEFC] text-[#1B1718]`}
    >
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
