'use client';

import Link from 'next/link';

export default function TiendaError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[75vh] bg-[#FFFDFE] text-[#1B1718] flex items-center justify-center px-4">
      <div className="max-w-[440px] w-full rounded-[18px] border border-[#E9C1D3] bg-[#FFF4F8] p-8 space-y-5 text-center">
        <h1 className="mibi-display text-[32px] font-medium leading-[1.08] tracking-[-0.015em] text-[#1B1718]">
          No pudimos cargar esta pantalla
        </h1>
        <p className="text-[14px] text-[#4E4348] leading-[1.6]">
          Intentá recargar la vista o volvé al inicio de la colección mayorista.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
            onClick={reset}
            className="mibi-btn-pink-sweep h-11 px-7 rounded-full text-[13px] tracking-[0.04em]"
          >
            <span>Reintentar</span>
          </button>
          <Link
            href="/tienda"
            className="h-11 px-7 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] text-[13px] font-semibold tracking-[0.04em] inline-flex items-center justify-center hover:bg-[#FCEBF2] transition-colors duration-200"
          >
            Volver a la colección
          </Link>
        </div>
      </div>
    </div>
  );
}
