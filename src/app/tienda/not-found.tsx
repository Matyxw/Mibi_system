import Link from 'next/link';

export default function TiendaNotFound() {
  return (
    <div className="min-h-[70vh] bg-white text-[#111111] flex items-center justify-center px-4">
      <div className="max-w-[440px] w-full border border-[#E8E6E1] bg-[#FAF9F7] p-8 text-center space-y-4">
        <p className="mibi-eyebrow text-[#63636B]">Página no disponible</p>
        <h1 className="text-[22px] font-semibold mibi-display-title">
          No encontramos este artículo o enlace
        </h1>
        <p className="text-[13px] text-[#3F3F46]">
          Verificá el enlace recibido o regresá al catálogo mayorista activo.
        </p>
        <div className="pt-2 flex justify-center gap-3">
          <Link href="/tienda" className="mibi-btn-primary">
            Volver al catálogo
          </Link>
          <Link href="/tienda/ingresar" className="mibi-btn-secondary">
            Ingresar
          </Link>
        </div>
      </div>
    </div>
  );
}
