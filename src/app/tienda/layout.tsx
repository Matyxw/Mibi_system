import type { Metadata } from 'next';
import { IBM_Plex_Mono, Montserrat } from 'next/font/google';
import './tienda.css';
import { CartProvider } from '@/components/tienda/cart-context';

const montserrat = Montserrat({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mibi-editorial',
  display: 'swap'
});

const ibmPlexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-mibi-mono',
  display: 'swap'
});

export const metadata: Metadata = {
  title: 'MIBI Mayorista · Showroom Privado B2B',
  description:
    'Showroom privado mayorista de MIBI Kids Argentina. Indumentaria técnica de agua, verano y accesorios con stock real sincronizado.',
  robots: {
    index: false,
    follow: false
  }
};

export default function TiendaLayout({ children }: { children: React.ReactNode }) {
  return (
    <div
      className={`${montserrat.variable} ${ibmPlexMono.variable} ${montserrat.className} mibi-store min-h-screen bg-white text-[#111113]`}
    >
      <CartProvider>{children}</CartProvider>
    </div>
  );
}
