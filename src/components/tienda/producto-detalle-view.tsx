'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { labelRubro, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';

interface ProductoDetalleViewProps {
  producto: ProductoTiendaDTO;
  relacionados: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
}

const MULTIPLICADORES: Array<1.8 | 2.0 | 2.2> = [1.8, 2.0, 2.2];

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
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);
  const [mobileSlideIdx, setMobileSlideIdx] = useState(1);
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [addedOk, setAddedOk] = useState(false);

  const [acordeonDesc, setAcordeonDesc] = useState(true);
  const [acordeonTalles, setAcordeonTalles] = useState(false);
  const [acordeonDespacho, setAcordeonDespacho] = useState(false);
  const [acordeonReventa, setAcordeonReventa] = useState(false);
  const [multiploReventa, setMultiploReventa] = useState<1.8 | 2.0 | 2.2>(2.0);

  const variantes = useMemo(
    () => producto.variantes.filter((v) => v.activo),
    [producto.variantes]
  );

  const imgs = producto.imagenes;
  const descuentoCliente = cliente?.descuentoPorc ?? 0;
  const precioFinal = calcularPrecioNetoCliente(producto.precioNeto, descuentoCliente);
  const codigosResumen = variantes.map((v) => v.codigo).join('/') || producto.idGrupo;

  const stockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of variantes) {
      map.set(v.codigo, Math.max(0, v.stockActual - v.stockReservado));
    }
    return map;
  }, [variantes]);

  const tieneStockGeneral = useMemo(
    () => variantes.some((v) => (stockMap.get(v.codigo) ?? 0) > 0),
    [variantes, stockMap]
  );

  useEffect(() => {
    if (!lightboxOpen) return;
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        setLightboxOpen(false);
      } else if (ev.key === 'Arrow\u0052ight' && imgs.length > 1) {
        setLightboxIdx((prev) => (prev + 1) % imgs.length);
      } else if (ev.key === 'ArrowLeft' && imgs.length > 1) {
        setLightboxIdx((prev) => (prev - 1 + imgs.length) % imgs.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxOpen, imgs.length]);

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

  const reventaStats = useMemo(() => {
    const netoCents = toCents(precioFinal);
    const ivaUnitCents = multiplyPercentCents(netoCents, 21);
    const costoConIvaCents = netoCents + ivaUnitCents;
    const pvpCents = Math.round(costoConIvaCents * multiploReventa);
    const margenUnitCents = pvpCents - costoConIvaCents;
    const variantesConStock = variantes.filter((v) => (stockMap.get(v.codigo) ?? 0) > 0).length;
    const unidadesRef =
      totalUnidadesSeleccionadas > 0
        ? totalUnidadesSeleccionadas
        : Math.max(1, variantesConStock) * 2;

    return {
      costoConIva: fromCents(costoConIvaCents),
      pvpSugerido: fromCents(pvpCents),
      margenUnitario: fromCents(margenUnitCents),
      unidadesRef,
      margenTotal: fromCents(margenUnitCents * unidadesRef)
    };
  }, [precioFinal, multiploReventa, variantes, stockMap, totalUnidadesSeleccionadas]);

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
      window.setTimeout(() => setAddedOk(false), 1500);
    }
  };

  const handleMobileCarouselScroll = (ev: React.UIEvent<HTMLDivElement>) => {
    const el = ev.currentTarget;
    const width = el.clientWidth;
    if (width <= 0) return;
    const idx = Math.min(imgs.length, Math.max(1, Math.round(el.scrollLeft / width) + 1));
    setMobileSlideIdx(idx);
  };

  const tieneDescuentoLista =
    producto.precioListaAnterior !== null && producto.precioListaAnterior > producto.precioNeto;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12 pb-28 md:pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
        {/* Izquierda: Galería Editorial Apilada (lg:col-span-7) */}
        <div className="lg:col-span-7">
          {imgs.length > 0 ? (
            <>
              <div className="hidden lg:block">
                {imgs.length <= 2 ? (
                  <div className="space-y-4">
                    {imgs.map((img, i) => (
                      <button
                        key={`${img.url}_${i}`}
                        type="button"
                        onClick={() => {
                          setLightboxIdx(i);
                          setLightboxOpen(true);
                        }}
                        aria-label={`Ampliar imagen ${i + 1} de ${producto.nombre}`}
                        className="block aspect-[4/5] w-full bg-[#F7F6F4] overflow-hidden cursor-zoom-in"
                      >
                        <img
                          src={img.url}
                          alt={`${producto.nombre} ${i + 1}`}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => {
                        setLightboxIdx(0);
                        setLightboxOpen(true);
                      }}
                      aria-label={`Ampliar imagen principal de ${producto.nombre}`}
                      className="block aspect-[4/5] w-full bg-[#F7F6F4] overflow-hidden cursor-zoom-in"
                    >
                      <img
                        src={imgs[0]!.url}
                        alt={producto.nombre}
                        className="w-full h-full object-cover"
                      />
                    </button>
                    <div className="grid grid-cols-2 gap-4 mt-4">
                      {imgs.slice(1).map((img, idx) => (
                        <button
                          key={`${img.url}_${idx + 1}`}
                          type="button"
                          onClick={() => {
                            setLightboxIdx(idx + 1);
                            setLightboxOpen(true);
                          }}
                          aria-label={`Ampliar imagen ${idx + 2} de ${producto.nombre}`}
                          className="block aspect-[4/5] w-full bg-[#F7F6F4] overflow-hidden cursor-zoom-in"
                        >
                          <img
                            src={img.url}
                            alt={`${producto.nombre} ${idx + 2}`}
                            className="w-full h-full object-cover"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile / Tablet Carrusel */}
              <div className="lg:hidden">
                <div
                  onScroll={handleMobileCarouselScroll}
                  className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
                >
                  {imgs.map((img, i) => (
                    <button
                      key={`${img.url}_m_${i}`}
                      type="button"
                      onClick={() => {
                        setLightboxIdx(i);
                        setLightboxOpen(true);
                      }}
                      className="w-full shrink-0 snap-center aspect-[4/5] bg-[#F7F6F4]"
                    >
                      <img
                        src={img.url}
                        alt={`${producto.nombre} ${i + 1}`}
                        className="w-full h-full object-cover"
                      />
                    </button>
                  ))}
                </div>
                {imgs.length > 1 && (
                  <p className="mt-2 text-right text-[11px] text-[#767676] mibi-tabular">
                    {mobileSlideIdx} / {imgs.length}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="aspect-[4/5] w-full bg-[#F7F6F4] flex flex-col items-center justify-center p-8 text-center">
              <span className="mibi-serif text-[26px] font-normal text-[#767676]">Mibi</span>
              <span className="mt-1 text-[11px] text-[#9A9A9A] mibi-tabular">
                {producto.idGrupo}
              </span>
            </div>
          )}
        </div>

        {/* Derecha: Panel Editorial Sticky (lg:col-span-5) */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-24 lg:self-start max-w-[440px] w-full">
            <nav
              aria-label="Ruta de navegación"
              className="text-[11px] text-[#767676] mb-4 flex items-center gap-1.5 flex-wrap mibi-tabular"
            >
              <Link href="/tienda" className="hover:text-[#111111]">
                Colección
              </Link>
              <span>/</span>
              <Link
                href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
                className="hover:text-[#111111]"
              >
                {labelRubro(producto.rubro)}
              </Link>
              <span>/</span>
              <span className="text-[#111111]">{codigosResumen}</span>
            </nav>

            <h1 className="mibi-serif text-[28px] lg:text-[38px] font-normal leading-[1.06] tracking-[-0.015em] text-[#111111]">
              {producto.nombre}
            </h1>

            {cliente ? (
              <div className="mt-4">
                <div className="flex items-baseline flex-wrap">
                  <span className="text-[16px] lg:text-[17px] font-normal text-[#111111] mibi-tabular">
                    {formatARS(precioFinal)}
                  </span>
                  {(descuentoCliente > 0 || tieneDescuentoLista) && (
                    <span className="text-[13px] text-[#9A9A9A] line-through ml-2.5 mibi-tabular">
                      {formatARS(
                        descuentoCliente > 0
                          ? producto.precioNeto
                          : (producto.precioListaAnterior ?? producto.precioNeto)
                      )}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[12px] text-[#767676] mibi-tabular">
                  Final con IVA 21%: {formatARS(reventaStats.costoConIva)}
                  {descuentoCliente > 0 ? ` · Bonificación -${descuentoCliente}% incluida` : ''}
                </p>
              </div>
            ) : (
              <div className="mt-5">
                <Link
                  href="/tienda/ingresar"
                  className="inline-flex items-center justify-center h-12 px-8 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
                >
                  Ingresar para ver precios
                </Link>
              </div>
            )}

            <div className="border-t border-[#E6E6E6] my-6" />

            {cliente && (
              <div>
                <div className="flex items-baseline justify-between mb-3 gap-4">
                  <span className="text-[12px] font-normal text-[#111111]">
                    Cantidad por talle
                  </span>
                  {tieneStockGeneral && (
                    <div className="flex items-center gap-2 text-[11px] text-[#525252] mibi-tabular">
                      {[2, 4, 6].map((n, idx) => (
                        <React.Fragment key={n}>
                          {idx > 0 && <span aria-hidden="true">·</span>}
                          <button
                            type="button"
                            onClick={() => sumarCurva(n)}
                            className="hover:text-[#111111] hover:underline underline-offset-4"
                          >
                            +{n} c/u
                          </button>
                        </React.Fragment>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-[#F0F0F0] divide-y divide-[#F0F0F0]">
                  {variantes.map((v) => {
                    const disp = stockMap.get(v.codigo) ?? 0;
                    const qty = cantidades[v.codigo] ?? 0;
                    return (
                      <div
                        key={v.codigo}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="text-[13px] font-normal text-[#111111]">
                            {v.etiqueta}
                          </span>
                          <span className="text-[11px] text-[#767676] mibi-tabular ml-2">
                            {v.codigo}
                          </span>
                        </div>

                        <span
                          className={`text-[11px] mibi-tabular ${
                            disp <= 0 ? 'text-[#991B1B]' : 'text-[#767676]'
                          }`}
                        >
                          {disp <= 0
                            ? 'Sin stock'
                            : disp <= 6
                              ? `Últimas ${disp} u.`
                              : 'Disponible'}
                        </span>

                        <div className="flex items-center shrink-0">
                          <button
                            type="button"
                            disabled={disp <= 0 || qty <= 0}
                            onClick={() => setQtyVariante(v.codigo, qty - 1)}
                            aria-label={`Restar ${v.etiqueta}`}
                            className="w-8 h-8 flex items-center justify-center text-[#111111] hover:bg-[#F7F6F4] disabled:text-[#9A9A9A]"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={disp}
                            disabled={disp <= 0}
                            value={qty}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) => setQtyVariante(v.codigo, Number(e.target.value || 0))}
                            aria-label={`Cantidad ${v.etiqueta}`}
                            className="w-10 h-8 text-center text-[13px] font-normal text-[#111111] mibi-tabular bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={disp <= 0 || qty >= disp}
                            onClick={() => setQtyVariante(v.codigo, qty + 1)}
                            aria-label={`Sumar ${v.etiqueta}`}
                            className="w-8 h-8 flex items-center justify-center text-[#111111] hover:bg-[#F7F6F4] disabled:text-[#9A9A9A]"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>

                <button
                  type="button"
                  disabled={totalUnidadesSeleccionadas <= 0}
                  onClick={() => handleAgregarBolsa(false)}
                  className="mt-6 w-full h-12 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200 disabled:bg-[#E6E6E6] disabled:text-[#767676] mibi-tabular"
                >
                  {totalUnidadesSeleccionadas === 0
                    ? 'Seleccioná cantidades'
                    : `Agregar ${totalUnidadesSeleccionadas} u. · ${formatARS(subtotalSeleccionado)} neto`}
                </button>

                {addedOk && (
                  <div className="mt-3 flex items-center justify-between text-[12px]">
                    <span className="text-[#14532D]">Sumado a la bolsa</span>
                    <button
                      type="button"
                      onClick={() => cart.openDrawer()}
                      className="text-[#111111] underline underline-offset-4"
                    >
                      Abrir bolsa
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 4 Acordeones Planos 1px */}
            <div className="mt-8 border-t border-[#E6E6E6] divide-y divide-[#E6E6E6]">
              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonDesc((p) => !p)}
                  aria-expanded={acordeonDesc}
                  className="w-full py-4 flex items-center justify-between text-left text-[12px] font-normal text-[#111111]"
                >
                  <span>Descripción y materiales</span>
                  <span className="text-[15px] font-light text-[#525252]">
                    {acordeonDesc ? '−' : '+'}
                  </span>
                </button>
                {acordeonDesc && (
                  <div className="pb-4 text-[13px] font-normal text-[#525252] leading-[1.6] space-y-2">
                    <p>
                      {producto.descripcion ||
                        'Prenda diseñada por Mibi Argentina para uso intensivo en agua, playa y pileta.'}
                    </p>
                    <p className="text-[11px] text-[#767676] mibi-tabular">
                      Rubro: {labelRubro(producto.rubro)} · Código: {producto.idGrupo}
                    </p>
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonTalles((p) => !p)}
                  aria-expanded={acordeonTalles}
                  className="w-full py-4 flex items-center justify-between text-left text-[12px] font-normal text-[#111111]"
                >
                  <span>Guía de talles</span>
                  <span className="text-[15px] font-light text-[#525252]">
                    {acordeonTalles ? '−' : '+'}
                  </span>
                </button>
                {acordeonTalles && (
                  <div className="pb-4 text-[13px] font-normal text-[#525252] leading-[1.6] whitespace-pre-line">
                    {producto.guiaTalles ||
                      'Moldería infantil estándar Mibi Argentina. Consultanos por medidas específicas de partida antes de confirmar tu pedido.'}
                  </div>
                )}
              </div>

              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonDespacho((p) => !p)}
                  aria-expanded={acordeonDespacho}
                  className="w-full py-4 flex items-center justify-between text-left text-[12px] font-normal text-[#111111]"
                >
                  <span>Despacho y condiciones mayoristas</span>
                  <span className="text-[15px] font-light text-[#525252]">
                    {acordeonDespacho ? '−' : '+'}
                  </span>
                </button>
                {acordeonDespacho && (
                  <div className="pb-4 text-[13px] font-normal text-[#525252] leading-[1.6]">
                    Armado y despacho desde Belgrano, CABA mediante tu expreso habitual. Precios
                    netos más IVA 21% con Factura A o B, reserva inmediata de stock al confirmar y
                    acreditación por QR / MODO, Tarjeta o Cuenta corriente habilitada.
                  </div>
                )}
              </div>

              {cliente && (
                <div>
                  <button
                    type="button"
                    onClick={() => setAcordeonReventa((p) => !p)}
                    aria-expanded={acordeonReventa}
                    className="w-full py-4 flex items-center justify-between text-left text-[12px] font-normal text-[#111111]"
                  >
                    <span>Referencia de reventa para tu local</span>
                    <span className="text-[15px] font-light text-[#525252]">
                      {acordeonReventa ? '−' : '+'}
                    </span>
                  </button>
                  {acordeonReventa && (
                    <div className="pb-4 space-y-3 text-[12px] text-[#525252]">
                      <div className="flex items-center justify-between">
                        <span>Multiplicador sugerido</span>
                        <div className="flex items-center gap-3 mibi-tabular">
                          {MULTIPLICADORES.map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setMultiploReventa(m)}
                              className={
                                multiploReventa === m
                                  ? 'text-[#111111] underline underline-offset-4'
                                  : 'text-[#767676] hover:text-[#111111]'
                              }
                            >
                              {m.toFixed(1)}×
                            </button>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-1.5 mibi-tabular pt-1 border-t border-[#F0F0F0]">
                        <div className="flex justify-between">
                          <span>Costo unitario final c/ IVA</span>
                          <span className="text-[#111111]">
                            {formatARS(reventaStats.costoConIva)}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span>PVP sugerido ({multiploReventa.toFixed(1)}×)</span>
                          <span className="text-[#111111]">
                            {formatARS(reventaStats.pvpSugerido)}
                          </span>
                        </div>
                        <div className="flex justify-between text-[#14532D]">
                          <span>
                            Margen estimado ({reventaStats.unidadesRef} u.)
                          </span>
                          <span>+{formatARS(reventaStats.margenTotal)}</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Relacionados */}
      {relacionados.length > 0 && (
        <section className="mt-20 pt-14 border-t border-[#E6E6E6]">
          <h2 className="mibi-serif text-[26px] font-normal text-[#111111] mb-8">
            También en {labelRubro(producto.rubro)}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-12">
            {relacionados.map((rel) => {
              const relPrecio = calcularPrecioNetoCliente(rel.precioNeto, descuentoCliente);
              return (
                <article key={rel.idGrupo} className="flex flex-col">
                  <Link
                    href={`/tienda/producto/${rel.slug}`}
                    className="block aspect-[4/5] w-full bg-[#F7F6F4] overflow-hidden"
                  >
                    {rel.imagenes[0]?.url ? (
                      <img
                        src={rel.imagenes[0].url}
                        alt={rel.nombre}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center mibi-serif text-[18px] text-[#767676]">
                        Mibi
                      </div>
                    )}
                  </Link>
                  <div className="pt-3 flex flex-col md:flex-row md:items-baseline md:justify-between gap-1 md:gap-3">
                    <Link
                      href={`/tienda/producto/${rel.slug}`}
                      className="text-[12.5px] md:text-[13px] font-normal text-[#111111] line-clamp-1 hover:underline underline-offset-4"
                    >
                      {rel.nombre}
                    </Link>
                    {cliente && (
                      <span className="text-[12.5px] md:text-[13px] font-normal text-[#111111] mibi-tabular shrink-0">
                        {formatARS(relPrecio)}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Lightbox Plano sobre Blanco Puro */}
      {lightboxOpen && imgs.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Galería ampliada de ${producto.nombre}`}
          className="fixed inset-0 z-50 bg-white flex flex-col"
        >
          <div className="h-14 px-6 lg:px-10 border-b border-[#E6E6E6] flex items-center justify-between text-[12px] text-[#111111]">
            <span className="mibi-tabular">
              {lightboxIdx + 1} / {imgs.length}
            </span>
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="text-[#525252] hover:text-[#111111]"
            >
              Cerrar
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center px-6 py-4">
            <img
              src={imgs[lightboxIdx]?.url}
              alt={producto.nombre}
              className="max-h-[82vh] w-auto max-w-full object-contain"
            />
          </div>

          {imgs.length > 1 && (
            <div className="h-14 px-6 lg:px-10 border-t border-[#E6E6E6] flex items-center justify-between text-[12px] text-[#111111]">
              <button
                type="button"
                onClick={() => setLightboxIdx((prev) => (prev - 1 + imgs.length) % imgs.length)}
                className="hover:underline underline-offset-4"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => setLightboxIdx((prev) => (prev + 1) % imgs.length)}
                className="hover:underline underline-offset-4"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}

      {/* Barra Fija Inferior Móvil (390px) */}
      {cliente && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-40 bg-white border-t border-[#111111] px-4 py-3 flex items-center justify-between gap-4">
          <span className="text-[12px] text-[#111111] mibi-tabular">
            {totalUnidadesSeleccionadas} u. · {formatARS(subtotalSeleccionado)} neto
          </span>
          <button
            type="button"
            disabled={totalUnidadesSeleccionadas <= 0}
            onClick={() => handleAgregarBolsa(true)}
            className="h-10 px-5 bg-[#111111] text-white text-[11px] uppercase tracking-[0.1em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200 disabled:bg-[#E6E6E6] disabled:text-[#767676]"
          >
            Agregar
          </button>
        </div>
      )}
    </div>
  );
}
