'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Minus,
  Plus,
  ShoppingBag
} from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { labelRubro, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';

interface ProductoDetalleViewProps {
  producto: ProductoTiendaDTO;
  relacionados: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
}

const calcularPrecioNetoCliente = (precioNeto: number, descuentoPorc: number): number => {
  if (descuentoPorc <= 0) return precioNeto;
  const baseCents = toCents(precioNeto);
  const descCents = multiplyPercentCents(baseCents, descuentoPorc);
  return fromCents(baseCents - descCents);
};

export function ProductoDetalleView({
  producto,
  relacionados,
  cliente
}: ProductoDetalleViewProps) {
  const cart = useCart();
  const [imgIdx, setImgIdx] = useState(0);
  const [guiaAbierta, setGuiaAbierta] = useState(false);
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [addedOk, setAddedOk] = useState(false);

  const variantes = useMemo(
    () => producto.variantes.filter((v) => v.activo),
    [producto.variantes]
  );

  const descuentoCliente = cliente?.descuentoPorc ?? 0;
  const precioFinal = calcularPrecioNetoCliente(producto.precioNeto, descuentoCliente);

  const stockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of variantes) {
      map.set(v.codigo, Math.max(0, v.stockActual - v.stockReservado));
    }
    return map;
  }, [variantes]);

  const setQtyVariante = (codigo: string, nextQty: number) => {
    const maxStock = stockMap.get(codigo) ?? 0;
    const clamped = Math.max(0, Math.min(maxStock, Math.trunc(nextQty)));
    setCantidades((prev) => ({ ...prev, [codigo]: clamped }));
    setAddedOk(false);
  };

  const sumarCurva = (porTalle: number) => {
    setCantidades((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const v of variantes) {
        const maxStock = stockMap.get(v.codigo) ?? 0;
        if (maxStock <= 0) continue;
        next[v.codigo] = Math.min(maxStock, (next[v.codigo] ?? 0) + porTalle);
      }
      return next;
    });
    setAddedOk(false);
  };

  const totalUnidadesSeleccionadas = useMemo(
    () =>
      Object.values(cantidades).reduce((acc, q) => acc + Math.max(0, Math.trunc(q)), 0),
    [cantidades]
  );

  const subtotalSeleccionado = useMemo(() => {
    const unitCents = toCents(precioFinal);
    return fromCents(unitCents * totalUnidadesSeleccionadas);
  }, [precioFinal, totalUnidadesSeleccionadas]);

  const handleAgregarBolsa = (openDrawerAfter = false) => {
    if (!cliente) return;
    const entries: CarritoItemEntrada[] = [];
    for (const v of variantes) {
      const qty = Math.trunc(cantidades[v.codigo] ?? 0);
      if (qty > 0) {
        entries.push({ codigo: v.codigo, cantidad: qty });
      }
    }
    if (entries.length === 0) return;

    cart.addMany(entries, producto.nombre);
    setCantidades({});
    setAddedOk(true);
    if (openDrawerAfter) {
      cart.openDrawer();
    } else {
      window.setTimeout(() => setAddedOk(false), 2500);
    }
  };

  const imgs = producto.imagenes;
  const activeImg = imgs[imgIdx] ?? imgs[0] ?? null;

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-10 pb-28 md:pb-12">
      <nav
        aria-label="Ruta de navegación"
        className="mb-6 flex items-center gap-2 text-[12px] text-[#71717A]"
      >
        <Link href="/tienda" className="hover:text-[#18181B] font-semibold">
          Catálogo
        </Link>
        <span>/</span>
        <Link
          href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
          className="hover:text-[#18181B] font-semibold"
        >
          {labelRubro(producto.rubro)}
        </Link>
        <span>/</span>
        <span className="text-[#18181B] font-semibold truncate">{producto.nombre}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12">
        {/* Galería fluida redondeada */}
        <div className="lg:col-span-6">
          {imgs.length > 0 ? (
            <>
              <div className="hidden md:flex gap-4">
                {imgs.length > 1 && (
                  <div className="w-20 flex flex-col gap-3 shrink-0">
                    {imgs.map((img, i) => (
                      <button
                        key={`${img.url}_${i}`}
                        type="button"
                        onClick={() => setImgIdx(i)}
                        aria-label={`Ver imagen ${i + 1}`}
                        className={`aspect-[4/5] rounded-2xl bg-[#FDF5F8] overflow-hidden transition-all ${
                          imgIdx === i
                            ? 'ring-2 ring-[#EAB0C8] ring-offset-2 scale-[1.03]'
                            : 'opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img src={img.url} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex-1 aspect-[4/5] rounded-[26px] bg-[#FDF5F8] overflow-hidden shadow-[0_16px_38px_-16px_rgba(234,176,200,0.55)]">
                  {activeImg && (
                    <img
                      key={activeImg.url}
                      src={activeImg.url}
                      alt={producto.nombre}
                      className="mibi-zoom-fade w-full h-full object-cover"
                    />
                  )}
                </div>
              </div>

              <div className="md:hidden">
                <div className="flex overflow-x-auto snap-x snap-mandatory rounded-[26px] bg-[#FDF5F8]">
                  {imgs.map((img, i) => (
                    <div
                      key={`${img.url}_m_${i}`}
                      className="w-full shrink-0 snap-center aspect-[4/5]"
                    >
                      <img
                        src={img.url}
                        alt={producto.nombre}
                        className="w-full h-full object-cover"
                      />
                    </div>
                  ))}
                </div>
                {imgs.length > 1 && (
                  <p className="mt-2 text-center text-[11px] font-semibold text-[#52525B] mibi-tabular">
                    Deslizá para ver {imgs.length} fotos
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="aspect-[4/5] rounded-[26px] bg-[#FDF5F8] flex flex-col items-center justify-center p-8 text-center">
              <span className="mibi-eyebrow text-[#52525B]">{labelRubro(producto.rubro)}</span>
              <span className="mt-2 text-[22px] font-bold text-[#18181B] mibi-tabular">
                Art. {producto.idGrupo}
              </span>
            </div>
          )}
        </div>

        {/* Matriz comercial aireada sin líneas pesadas */}
        <div className="lg:col-span-6 space-y-6">
          <div className="space-y-2 pb-4 border-b border-[rgba(234,176,200,0.3)]">
            <div className="flex items-center gap-2">
              <span className="mibi-eyebrow text-[#71717A]">
                {labelRubro(producto.rubro)} · Art. {producto.idGrupo}
              </span>
              {producto.novedad && (
                <span className="px-2.5 py-0.5 bg-[#EAB0C8] text-white text-[10px] font-bold uppercase tracking-[0.06em] rounded-full">
                  Nuevo
                </span>
              )}
            </div>

            <h1 className="text-[26px] sm:text-[32px] font-bold mibi-display-title text-[#18181B]">
              {producto.nombre}
            </h1>

            {cliente ? (
              <div className="pt-2 space-y-1">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="text-[28px] font-bold text-[#18181B] mibi-tabular">
                    {formatARS(precioFinal)}
                  </span>
                  {descuentoCliente > 0 && (
                    <span className="text-[14px] text-[#71717A] line-through mibi-tabular">
                      {formatARS(producto.precioNeto)}
                    </span>
                  )}
                  <span className="text-[12px] text-[#71717A]">neto c/u · + IVA 21%</span>
                </div>
                {descuentoCliente > 0 && (
                  <p className="inline-flex items-center px-3 py-1 rounded-full bg-[#F7DCE7] text-[#18181B] text-[12px] font-semibold">
                    Incluye tu bonificación comercial del {descuentoCliente}%
                  </p>
                )}
              </div>
            ) : (
              <div className="pt-2">
                <Link href="/tienda/ingresar" className="mibi-btn-primary inline-flex">
                  Ingresar para ver precios y cargar curva
                </Link>
              </div>
            )}
          </div>

          {producto.descripcion && (
            <p className="text-[14px] text-[#52525B] leading-relaxed">{producto.descripcion}</p>
          )}

          {producto.minimoPorArticulo > 1 && (
            <div className="px-4 py-3 rounded-2xl bg-[#FDF5F8] text-[12px] text-[#18181B]">
              Mínimo sugerido por artículo: <strong>{producto.minimoPorArticulo} unidades</strong>{' '}
              combinando talles disponibles.
            </div>
          )}

          {cliente && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="mibi-eyebrow text-[#52525B]">Selección rápida por curva / talle</p>
                <div className="flex items-center gap-1.5">
                  {[2, 4, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => sumarCurva(n)}
                      className="px-3.5 py-1.5 bg-[#F7DCE7] hover:bg-[#EAB0C8] hover:text-white text-[11px] font-bold text-[#18181B] rounded-full mibi-tabular transition-all active:scale-[0.95]"
                    >
                      +{n} c/u
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2.5">
                {variantes.map((v) => {
                  const disp = stockMap.get(v.codigo) ?? 0;
                  const qty = cantidades[v.codigo] ?? 0;
                  return (
                    <div
                      key={v.codigo}
                      className={`px-4 py-3.5 rounded-[20px] flex items-center justify-between gap-4 transition-colors ${
                        qty > 0 ? 'bg-[#F7DCE7]/75' : 'bg-[#FDF5F8]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-bold text-[#18181B]">
                            {v.etiqueta}
                          </span>
                          <span className="text-[11px] text-[#71717A] mibi-tabular">
                            {v.codigo}
                          </span>
                        </div>
                        <p className="text-[12px] mt-0.5 mibi-tabular">
                          {disp <= 0 ? (
                            <span className="text-[#B91C1C] font-semibold">Sin stock inmediato</span>
                          ) : disp <= 6 ? (
                            <span className="text-[#A16207] font-semibold">
                              Últimas {disp} unidades
                            </span>
                          ) : (
                            <span className="text-[#15803D] font-semibold">
                              {disp} u. disponibles
                            </span>
                          )}
                        </p>
                      </div>

                      <div className="inline-flex items-center rounded-full bg-white shadow-[0_2px_10px_rgba(24,24,27,0.06)] overflow-hidden">
                        <button
                          type="button"
                          disabled={disp <= 0 || qty <= 0}
                          onClick={() => setQtyVariante(v.codigo, qty - 1)}
                          aria-label={`Restar ${v.etiqueta}`}
                          className="w-10 h-10 inline-flex items-center justify-center hover:bg-[#F7DCE7] disabled:opacity-35"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>
                        <input
                          type="number"
                          min={0}
                          max={disp}
                          disabled={disp <= 0}
                          value={qty}
                          onChange={(e) => setQtyVariante(v.codigo, Number(e.target.value || 0))}
                          aria-label={`Cantidad ${v.etiqueta}`}
                          className="w-14 h-10 text-center text-[14px] font-bold text-[#18181B] focus:outline-none mibi-tabular bg-white"
                        />
                        <button
                          type="button"
                          disabled={disp <= 0 || qty >= disp}
                          onClick={() => setQtyVariante(v.codigo, qty + 1)}
                          aria-label={`Sumar ${v.etiqueta}`}
                          className="w-10 h-10 inline-flex items-center justify-center hover:bg-[#F7DCE7] disabled:opacity-35"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Resumen y CTA Desktop */}
              <div className="p-5 rounded-[24px] bg-[#FDF5F8] space-y-3">
                <div className="flex items-center justify-between text-[13px]">
                  <span className="text-[#52525B]">
                    Seleccionado:{' '}
                    <strong className="text-[#18181B] mibi-tabular">
                      {totalUnidadesSeleccionadas} u.
                    </strong>
                  </span>
                  <span className="text-[17px] font-bold text-[#18181B] mibi-tabular">
                    {formatARS(subtotalSeleccionado)} + IVA
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2.5">
                  <button
                    type="button"
                    disabled={totalUnidadesSeleccionadas <= 0}
                    onClick={() => handleAgregarBolsa(false)}
                    className="mibi-btn-primary flex-1"
                  >
                    {addedOk ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>¡Sumado a la bolsa!</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-4 h-4" />
                        <span>Agregar a la bolsa</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={totalUnidadesSeleccionadas <= 0}
                    onClick={() => handleAgregarBolsa(true)}
                    className="mibi-btn-secondary"
                  >
                    <span>Agregar y revisar bolsa</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* Guía de talles */}
          <div className="border-t border-[rgba(234,176,200,0.3)] pt-4">
            <button
              type="button"
              onClick={() => setGuiaAbierta((prev) => !prev)}
              aria-expanded={guiaAbierta}
              className="w-full py-2 flex items-center justify-between text-left text-[13px] font-semibold text-[#18181B]"
            >
              <span>Guía de talles y especificaciones técnicas</span>
              {guiaAbierta ? (
                <ChevronUp className="w-4 h-4 text-[#52525B]" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#52525B]" />
              )}
            </button>
            {guiaAbierta && (
              <div className="mibi-slide-down pt-2 pb-1 text-[13px] text-[#52525B] leading-relaxed whitespace-pre-line">
                {producto.guiaTalles ||
                  'Indumentaria confeccionada con moldería infantil estándar MIBI Argentina. Ante consultas por medidas específicas de lote, podés comunicarte con tu asesor mayorista.'}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Relacionados sin cajas encerradas */}
      {relacionados.length > 0 && (
        <section className="mt-16 pt-10 border-t border-[rgba(234,176,200,0.3)]">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-[20px] font-bold mibi-display-title text-[#18181B]">
              Más artículos de {labelRubro(producto.rubro)}
            </h2>
            <Link
              href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
              className="text-[12px] font-bold text-[#18181B] underline decoration-[#EAB0C8] decoration-2 underline-offset-4"
            >
              Ver toda la línea
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {relacionados.map((rel) => (
              <Link
                key={rel.idGrupo}
                href={`/tienda/producto/${rel.slug}`}
                className="group space-y-2.5"
              >
                <div className="aspect-[4/5] rounded-[24px] bg-[#FDF5F8] overflow-hidden">
                  {rel.imagenes[0]?.url ? (
                    <img
                      src={rel.imagenes[0].url}
                      alt={rel.nombre}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-[13px] font-semibold text-[#71717A] mibi-tabular">
                      Art. {rel.idGrupo}
                    </div>
                  )}
                </div>
                <div className="px-1">
                  <p className="text-[13px] font-semibold text-[#18181B] group-hover:text-[#52525B] line-clamp-1">
                    {rel.nombre}
                  </p>
                  {cliente && (
                    <p className="text-[14px] font-bold text-[#18181B] mibi-tabular">
                      {formatARS(calcularPrecioNetoCliente(rel.precioNeto, descuentoCliente))} + IVA
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Barra fija inferior móvil */}
      {cliente && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white/95 backdrop-blur-md border-t border-[rgba(234,176,200,0.3)] px-4 py-3 flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] text-[#71717A] mibi-tabular">
              {totalUnidadesSeleccionadas} u. seleccionadas
            </p>
            <p className="text-[15px] font-bold text-[#18181B] mibi-tabular">
              {formatARS(subtotalSeleccionado)}
            </p>
          </div>
          <button
            type="button"
            disabled={totalUnidadesSeleccionadas <= 0}
            onClick={() => handleAgregarBolsa(true)}
            className="mibi-btn-primary px-5 min-h-[44px]"
          >
            Agregar ({totalUnidadesSeleccionadas})
          </button>
        </div>
      )}
    </div>
  );
}
