'use client';

import Link from 'next/link';

export default function TiendaError({
  reset
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="min-h-[70vh] bg-white text-[#111111] flex items-center justify-center px-4">
      <div className="max-w-[440px] w-full border border-[#E8E6E1] bg-[#FAF9F7] p-8 text-center space-y-4">
        <p className="mibi-eyebrow text-[#63636B]">Portal Mayorista MIBI</p>
        <h1 className="text-[20px] font-semibold mibi-display-title">
          Ocurrió un inconveniente al cargar esta pantalla
        </h1>
        <p className="text-[13px] text-[#3F3F46]">
          Podés intentar recargar o volver al inicio del catálogo mayorista.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-2 justify-center">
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
