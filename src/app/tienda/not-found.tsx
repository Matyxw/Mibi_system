import Link from 'next/link';

export default function TiendaNotFound() {
  return (
    <div className="min-h-[70vh] bg-white text-[#111113] flex items-center justify-center px-4">
      <div className="max-w-[460px] w-full rounded-[4px] border border-[#EAE7E3] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-8 space-y-4">
        <p className="sr-eyebrow text-[#46464D]">Página no disponible</p>
        <h1 className="text-[22px] font-semibold sr-display-title text-[#111113]">
          No encontramos este artículo o enlace
        </h1>
        <p className="text-[13px] text-[#46464D]">
          Verificá el enlace recibido o regresá al showroom mayorista activo.
        </p>
        <div className="pt-2 flex flex-wrap gap-3">
          <Link href="/tienda" className="sr-btn-pink">
            Volver al catálogo
          </Link>
          <Link href="/tienda/ingresar" className="sr-btn-outline">
            Ingresar
          </Link>
        </div>
      </div>
    </div>
  );
}
