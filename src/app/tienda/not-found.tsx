import Link from 'next/link';

export default function TiendaNotFound() {
  return (
    <div className="min-h-[70vh] bg-[#FFFDFE] text-[#1F181B] flex items-center justify-center px-4">
      <div className="max-w-[460px] w-full rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FFF4F8] p-8 text-center space-y-4">
        <p className="mibi-eyebrow text-[#8E2F5A]">Página no disponible</p>
        <h1 className="text-[22px] font-bold mibi-display-title">
          No encontramos este artículo o enlace
        </h1>
        <p className="text-[13px] text-[#4A3E44]">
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
