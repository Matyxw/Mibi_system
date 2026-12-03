import Link from 'next/link';

export default function TiendaNotFound() {
  return (
    <div className="min-h-[75vh] bg-[#FFFEFC] text-[#1B1718] flex items-center justify-center px-4">
      <div className="max-w-[440px] w-full rounded-[4px] border border-[#EBE4DD] bg-[#FFFEFC] p-8 space-y-5 text-center">
        <h1 className="mibi-serif text-[34px] font-light leading-[1.08] tracking-[-0.015em] text-[#1B1718]">
          Página no encontrada
        </h1>
        <p className="text-[13px] text-[#544D50] leading-[1.6]">
          El artículo o enlace que buscás no se encuentra disponible en la colección actual.
        </p>
        <div className="pt-2 flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/tienda"
            className="mibi-btn-sweep h-11 px-7 rounded-[4px] text-[12px] uppercase tracking-[0.12em] font-normal inline-flex items-center justify-center"
          >
            <span>Volver a la colección</span>
          </Link>
          <Link
            href="/tienda/ingresar"
            className="h-11 px-7 rounded-[4px] border border-[#1B1718] bg-[#FFFEFC] text-[#1B1718] text-[12px] uppercase tracking-[0.12em] font-normal inline-flex items-center justify-center hover:bg-[#FAF6F0] transition-colors duration-200"
          >
            Ingresar
          </Link>
        </div>
      </div>
    </div>
  );
}
