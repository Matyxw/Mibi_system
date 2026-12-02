'use client';

import Link from 'next/link';

export default function TiendaError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[70vh] bg-[#FFFDFE] text-[#1F181B] flex items-center justify-center px-4">
      <div className="max-w-[460px] w-full rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FFF4F8] p-8 text-center space-y-4">
        <p className="mibi-eyebrow text-[#8E2F5A]">Portal Mayorista MIBI</p>
        <h1 className="text-[20px] font-bold mibi-display-title">
          Ocurrió un inconveniente al cargar esta pantalla
        </h1>
        <p className="text-[13px] text-[#4A3E44]">
          Podés intentar recargar o volver al inicio del catálogo mayorista.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2.5 justify-center">
          <button type="button" onClick={reset} className="mibi-btn-primary">
            Reintentar
          </button>
          <Link href="/tienda" className="mibi-btn-secondary">
            Ir al catálogo
          </Link>
        </div>
      </div>
    </div>
  );
}
