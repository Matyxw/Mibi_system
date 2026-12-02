import Link from 'next/link';

export default function TiendaNotFound() {
  return (
    <div className="min-h-[70vh] bg-white text-[#18181B] flex items-center justify-center px-4">
      <div className="max-w-[460px] w-full rounded-[28px] bg-[#FDF5F8] p-8 text-center space-y-4">
        <p className="mibi-eyebrow text-[#52525B]">Página no disponible</p>
        <h1 className="text-[22px] font-bold mibi-display-title">
          No encontramos este artículo o enlace
        </h1>
        <p className="text-[13px] text-[#52525B]">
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
