'use client';

import Link from 'next/link';

export default function TiendaError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[70vh] bg-white text-[#111113] flex items-center justify-center px-4">
      <div className="max-w-[460px] w-full rounded-[4px] border border-[#EAE7E3] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-8 space-y-4">
        <p className="sr-eyebrow text-[#46464D]">Portal Mayorista MIBI</p>
        <h1 className="text-[20px] font-semibold sr-display-title text-[#111113]">
          Ocurrió un inconveniente al cargar esta pantalla
        </h1>
        <p className="text-[13px] text-[#46464D]">
          Podés intentar recargar o volver al inicio del showroom mayorista.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2.5">
          <button type="button" onClick={reset} className="sr-btn-pink">
            Reintentar
          </button>
          <Link href="/tienda" className="sr-btn-outline">
            Ir al catálogo
          </Link>
        </div>
      </div>
    </div>
  );
}
