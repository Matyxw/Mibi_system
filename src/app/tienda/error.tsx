'use client';

import Link from 'next/link';

export default function TiendaError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[75vh] bg-white text-[#111111] flex items-center justify-center px-4">
      <div className="max-w-[440px] w-full border border-[#E6E6E6] bg-white p-8 space-y-5 text-center">
        <h1 className="mibi-serif text-[32px] font-normal leading-[1.08] tracking-[-0.015em] text-[#111111]">
          No pudimos cargar esta pantalla
        </h1>
        <p className="text-[13px] text-[#525252] leading-[1.6]">
          Intentá recargar la vista o volvé al inicio de la colección mayorista.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
          <button
            type="button"
            onClick={reset}
            className="h-11 px-7 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
          >
            Reintentar
          </button>
          <Link
            href="/tienda"
            className="h-11 px-7 border border-[#111111] bg-white text-[#111111] text-[12px] uppercase tracking-[0.12em] font-normal inline-flex items-center justify-center hover:bg-[#F7F6F4] transition-colors duration-200"
          >
            Volver a la colección
          </Link>
        </div>
      </div>
    </div>
  );
}
