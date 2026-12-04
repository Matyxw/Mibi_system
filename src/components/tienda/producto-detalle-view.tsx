'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import {
  calcularPrecioNetoCliente,
  filtrarImagenesValidas,
  labelRubro,
  prewarmProduct,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import {
  detectarMundoMibi,
  obtenerFichaTecnicaPorRubro,
  obtenerPiezasCoordinadas
} from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { useReveal } from './use-reveal';

interface ProductoDetalleViewProps {
  producto: ProductoTiendaDTO;
  relacionados: ProductoTiendaDTO[];
  catalogo?: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
}

const MULTIPLICADORES: Array<1.8 | 2.0 | 2.2> = [1.8, 2.0, 2.2];

export function ProductoDetalleView({
  producto,
  relacionados,
  catalogo = [],
  cliente
}: ProductoDetalleViewProps) {
  const router = useRouter();
  const cart = useCart();
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxIdx, setLightboxIdx] = useState(0);
  const [mobileSlideIdx, setMobileSlideIdx] = useState(1);
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [addedOk, setAddedOk] = useState(false);
  const [coordAddedId, setCoordAddedId] = useState('');
  const lightboxDialogRef = useRef<HTMLDivElement | null>(null);
  const lightboxCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const lastActiveBeforeLightboxRef = useRef<HTMLElement | null>(null);
  const wasLightboxOpenRef = useRef(false);
  const mobileGalleryRef = useRef<HTMLDivElement | null>(null);
  const addedOkTimerRef = useRef<number | null>(null);
  const coordAddedTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (addedOkTimerRef.current !== null) window.clearTimeout(addedOkTimerRef.current);
      if (coordAddedTimerRef.current !== null) window.clearTimeout(coordAddedTimerRef.current);
    },
    []
  );

  const [acordeonDesc, setAcordeonDesc] = useState(true);
  const [acordeonTalles, setAcordeonTalles] = useState(false);
  const [acordeonDespacho, setAcordeonDespacho] = useState(false);
  const [acordeonReventa, setAcordeonReventa] = useState(false);
  const [multiploReventa, setMultiploReventa] = useState<1.8 | 2.0 | 2.2>(2.0);

  const worldReveal = useReveal(0);
  const relReveal = useReveal(0);

  const variantes = useMemo(
    () => producto.variantes.filter((v) => v.activo),
    [producto.variantes]
  );

  const imgs = useMemo(() => filtrarImagenesValidas(producto.imagenes), [producto.imagenes]);
  const descuentoCliente = cliente?.descuentoPorc ?? 0;
  const precioFinal = calcularPrecioNetoCliente(producto.precioNeto, descuentoCliente);
  const codigosResumen = variantes.map((v) => v.codigo).join('/') || producto.idGrupo;

  const mundoMibi = useMemo(() => detectarMundoMibi(producto.nombre), [producto.nombre]);

  const piezasCoordinadas = useMemo(
    () => obtenerPiezasCoordinadas(producto, catalogo, 4),
    [producto, catalogo]
  );

  const fichaTecnica = useMemo(
    () =>
      obtenerFichaTecnicaPorRubro(
        producto.rubro,
        producto.nombre,
        producto.descripcion,
        producto.guiaTalles
      ),
    [producto.rubro, producto.nombre, producto.descripcion, producto.guiaTalles]
  );

  const stockMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const v of variantes) {
      map.set(v.codigo, Math.max(0, v.stockActual - v.stockReservado));
    }
    return map;
  }, [variantes]);

  const enBolsaPorCodigo = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of cart.items) {
      const codeNorm = item.codigo.trim().toUpperCase();
      if (!codeNorm) continue;
      map.set(codeNorm, (map.get(codeNorm) ?? 0) + Math.max(0, Math.trunc(item.cantidad)));
    }
    return map;
  }, [cart.items]);

  const getMaxAgregable = (codigo: string): number => {
    const disp = stockMap.get(codigo) ?? 0;
    const enBolsa = enBolsaPorCodigo.get(codigo.trim().toUpperCase()) ?? 0;
    return Math.max(0, disp - enBolsa);
  };

  const tieneStockAgregable = useMemo(
    () =>
      variantes.some((v) => {
        const disp = stockMap.get(v.codigo) ?? 0;
        const enBolsa = enBolsaPorCodigo.get(v.codigo.trim().toUpperCase()) ?? 0;
        return disp - enBolsa > 0;
      }),
    [variantes, stockMap, enBolsaPorCodigo]
  );

  useEffect(() => {
    setCantidades({});
    setLightboxOpen(false);
    setLightboxIdx(0);
    setMobileSlideIdx(1);
    setAddedOk(false);
    setCoordAddedId('');
  }, [producto.idGrupo]);

  useEffect(() => {
    setCantidades((prev) => {
      let changed = false;
      const next: Record<string, number> = {};
      for (const [code, q] of Object.entries(prev)) {
        const disp = stockMap.get(code) ?? 0;
        const enBolsa = enBolsaPorCodigo.get(code.trim().toUpperCase()) ?? 0;
        const cap = Math.max(0, disp - enBolsa);
        const clamped = Math.max(0, Math.min(cap, Math.trunc(q)));
        if (clamped !== q) changed = true;
        next[code] = clamped;
      }
      return changed ? next : prev;
    });
  }, [enBolsaPorCodigo, stockMap]);

  const openLightbox = (idx: number) => {
    lastActiveBeforeLightboxRef.current = document.activeElement as HTMLElement | null;
    setLightboxIdx(idx);
    setLightboxOpen(true);
  };

  useEffect(() => {
    if (!lightboxOpen) {
      if (wasLightboxOpenRef.current) {
        wasLightboxOpenRef.current = false;
        const trigger = lastActiveBeforeLightboxRef.current;
        if (trigger) {
          window.requestAnimationFrame(() => trigger.focus());
        }
      }
      return;
    }

    wasLightboxOpenRef.current = true;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      lightboxCloseBtnRef.current?.focus();
    }, 10);

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        setLightboxOpen(false);
      } else if (ev.key === 'ArrowRight' && imgs.length > 1) {
        ev.preventDefault();
        setLightboxIdx((prev) => (prev + 1) % imgs.length);
      } else if (ev.key === 'ArrowLeft' && imgs.length > 1) {
        ev.preventDefault();
        setLightboxIdx((prev) => (prev - 1 + imgs.length) % imgs.length);
      } else if (ev.key === 'Tab' && lightboxDialogRef.current) {
        const focusables = Array.from(
          lightboxDialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])'
          )
        );
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (!first || !last) return;
        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(focusTimer);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [lightboxOpen, imgs.length]);

  const setQtyVariante = (codigo: string, nextQty: number) => {
    const maxAgregable = getMaxAgregable(codigo);
    const clamped = Math.max(0, Math.min(maxAgregable, Math.trunc(nextQty)));
    setCantidades((prev) => ({ ...prev, [codigo]: clamped }));
    setAddedOk(false);
  };

  const sumarCurva = (porTalle: number) => {
    setCantidades((prev) => {
      const next: Record<string, number> = { ...prev };
      for (const v of variantes) {
        const maxAgregable = getMaxAgregable(v.codigo);
        if (maxAgregable <= 0) {
          next[v.codigo] = 0;
          continue;
        }
        next[v.codigo] = Math.min(maxAgregable, (next[v.codigo] ?? 0) + porTalle);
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
      if (addedOkTimerRef.current !== null) window.clearTimeout(addedOkTimerRef.current);
      addedOkTimerRef.current = window.setTimeout(() => {
        setAddedOk(false);
        addedOkTimerRef.current = null;
      }, 1500);
    }
  };

  const handleAddPiezaCoordinada = (coord: ProductoTiendaDTO) => {
    if (!cliente) return;
    const activas = coord.variantes.filter((v) => v.activo);
    const firstAvail = activas.find((v) => {
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      const enBolsa = enBolsaPorCodigo.get(v.codigo.trim().toUpperCase()) ?? 0;
      return disp - enBolsa > 0;
    });
    if (!firstAvail) return;
    const disp = Math.max(0, firstAvail.stockActual - firstAvail.stockReservado);
    const enBolsa = enBolsaPorCodigo.get(firstAvail.codigo.trim().toUpperCase()) ?? 0;
    const restante = Math.max(0, disp - enBolsa);
    const porVariante = activas.length === 1 ? 2 : 1;
    const cantidad = Math.min(porVariante, restante);
    if (cantidad <= 0) return;

    cart.addMany([{ codigo: firstAvail.codigo, cantidad }], coord.nombre);
    setCoordAddedId(coord.idGrupo);
    if (coordAddedTimerRef.current !== null) window.clearTimeout(coordAddedTimerRef.current);
    coordAddedTimerRef.current = window.setTimeout(() => {
      setCoordAddedId((prev) => (prev === coord.idGrupo ? '' : prev));
      coordAddedTimerRef.current = null;
    }, 1300);
  };

  const handleMobileCarouselScroll = (ev: React.UIEvent<HTMLDivElement>) => {
    const el = ev.currentTarget;
    const width = el.clientWidth;
    if (width <= 0) return;
    const idx = Math.min(imgs.length, Math.max(1, Math.round(el.scrollLeft / width) + 1));
    setMobileSlideIdx(idx);
  };

  const stepMobileSlide = (delta: -1 | 1) => {
    if (imgs.length <= 1) return;
    const nextIdx = (mobileSlideIdx - 1 + delta + imgs.length) % imgs.length;
    const el = mobileGalleryRef.current;
    if (el && el.clientWidth > 0) {
      el.scrollTo({ left: nextIdx * el.clientWidth, behavior: 'smooth' });
    }
    setMobileSlideIdx(nextIdx + 1);
  };

  const tieneDescuentoLista =
    producto.precioListaAnterior !== null && producto.precioListaAnterior > producto.precioNeto;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12 pb-28 md:pb-16">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-16">
        {/* Izquierda: Galería en #FFF4F8 rounded-[12px] (lg:col-span-7) */}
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
                        onClick={() => openLightbox(i)}
                        aria-label={`Ampliar imagen ${i + 1} de ${producto.nombre}`}
                        className="group block aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] overflow-hidden cursor-zoom-in"
                      >
                        <img
                          src={img.url}
                          alt={`${producto.nombre} ${i + 1}`}
                          loading={i === 0 ? 'eager' : 'lazy'}
                          fetchPriority={i === 0 ? 'high' : undefined}
                          className="w-full h-full object-cover transition-transform duration-[650ms] ease-[var(--ease-editorial)] group-hover:scale-[1.025]"
                        />
                      </button>
                    ))}
                  </div>
                ) : (
                  <div>
                    <button
                      type="button"
                      onClick={() => openLightbox(0)}
                      aria-label={`Ampliar imagen principal de ${producto.nombre}`}
                      className="group block aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] overflow-hidden cursor-zoom-in"
                    >
                      <img
                        src={imgs[0]!.url}
                        alt={producto.nombre}
                        loading="eager"
                        fetchPriority="high"
                        className="w-full h-full object-cover transition-transform duration-[650ms] ease-[var(--ease-editorial)] group-hover:scale-[1.025]"
                      />
                    </button>
                    <div className="grid grid-cols-2 gap-4 mt-4">
                      {imgs.slice(1).map((img, idx) => (
                        <button
                          key={`${img.url}_${idx + 1}`}
                          type="button"
                          onClick={() => openLightbox(idx + 1)}
                          aria-label={`Ampliar imagen ${idx + 2} de ${producto.nombre}`}
                          className="group block aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] overflow-hidden cursor-zoom-in"
                        >
                          <img
                            src={img.url}
                            alt={`${producto.nombre} ${idx + 2}`}
                            loading="eager"
                            className="w-full h-full object-cover transition-transform duration-[650ms] ease-[var(--ease-editorial)] group-hover:scale-[1.025]"
                          />
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Mobile / Tablet Carrusel */}
              <div className="lg:hidden">
                <div className="relative">
                  <div
                    ref={mobileGalleryRef}
                    onScroll={handleMobileCarouselScroll}
                    className="flex overflow-x-auto snap-x snap-mandatory no-scrollbar"
                  >
                    {imgs.map((img, i) => (
                      <button
                        key={`${img.url}_m_${i}`}
                        type="button"
                        onClick={() => openLightbox(i)}
                        className="w-full shrink-0 snap-center aspect-[4/5] rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] overflow-hidden"
                      >
                        <img
                          src={img.url}
                          alt={`${producto.nombre} ${i + 1}`}
                          loading={i === 0 ? 'eager' : 'lazy'}
                          className="w-full h-full object-cover"
                        />
                      </button>
                    ))}
                  </div>
                  {imgs.length > 1 && (
                    <>
                      <button
                        type="button"
                        aria-label="Foto anterior"
                        onClick={() => stepMobileSlide(-1)}
                        className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#FFFDFE]/90 border border-[#E5C8D6] text-[#1B1718] hover:bg-[#F4B6CE] flex items-center justify-center transition-colors"
                      >
                        ‹
                      </button>
                      <button
                        type="button"
                        aria-label="Foto siguiente"
                        onClick={() => stepMobileSlide(1)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full bg-[#FFFDFE]/90 border border-[#E5C8D6] text-[#1B1718] hover:bg-[#F4B6CE] flex items-center justify-center transition-colors"
                      >
                        ›
                      </button>
                    </>
                  )}
                </div>
                {imgs.length > 1 && (
                  <p className="mt-2 text-right text-[12px] text-[#76686F] mibi-tabular">
                    {mobileSlideIdx} / {imgs.length}
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] flex flex-col items-center justify-center p-8 text-center">
              <span className="mibi-display text-[28px] font-medium text-[#76686F]">Mibi</span>
              <span className="mt-1 text-[12px] text-[#9B8E94] mibi-tabular">
                {producto.idGrupo}
              </span>
            </div>
          )}
        </div>

        {/* Derecha: Panel Sticky (lg:col-span-5) */}
        <div className="lg:col-span-5">
          <div className="lg:sticky lg:top-[84px] lg:self-start max-w-[440px] w-full">
            <nav
              aria-label="Ruta de navegación"
              className="text-[12px] text-[#76686F] mb-4 flex items-center gap-1.5 flex-wrap mibi-tabular"
            >
              <Link href="/tienda" className="hover:text-[#1B1718]">
                Colección
              </Link>
              <span>/</span>
              <Link
                href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
                className="hover:text-[#1B1718]"
              >
                {labelRubro(producto.rubro)}
              </Link>
              {mundoMibi && (
                <>
                  <span>/</span>
                  <Link
                    href={`/tienda?q=${encodeURIComponent(mundoMibi.nombre)}`}
                    className="rounded-full bg-[#FCEBF2] px-2.5 py-0.5 text-[#1B1718] font-semibold hover:bg-[#F4B6CE] transition-colors"
                  >
                    Mundo {mundoMibi.nombre}
                  </Link>
                </>
              )}
              <span>/</span>
              <span className="text-[#1B1718] font-medium">{codigosResumen}</span>
            </nav>

            <h1 className="mibi-display text-[30px] lg:text-[40px] font-medium leading-[1.08] tracking-[-0.015em] text-[#1B1718]">
              {producto.nombre}
            </h1>

            {mundoMibi && (
              <p className="mt-1.5 text-[13px] font-medium text-[#4E4348]">
                Línea {mundoMibi.nombre} · {mundoMibi.tagline}
              </p>
            )}

            {cliente ? (
              <div className="mt-4">
                <div className="flex items-baseline flex-wrap">
                  <span className="text-[18px] lg:text-[20px] font-semibold text-[#1B1718] mibi-tabular">
                    {formatARS(precioFinal)}
                  </span>
                  {(descuentoCliente > 0 || tieneDescuentoLista) && (
                    <span className="text-[14px] text-[#9B8E94] line-through ml-2.5 mibi-tabular">
                      {formatARS(
                        descuentoCliente > 0
                          ? producto.precioNeto
                          : (producto.precioListaAnterior ?? producto.precioNeto)
                      )}
                    </span>
                  )}
                </div>
                <p className="mt-1 text-[12px] text-[#76686F] mibi-tabular">
                  Final con IVA 21%: {formatARS(reventaStats.costoConIva)}
                  {descuentoCliente > 0 ? ` · Bonificación -${descuentoCliente}% incluida` : ''}
                </p>
              </div>
            ) : (
              <div className="mt-5">
                <Link
                  href="/tienda/ingresar"
                  className="mibi-btn-pink-sweep inline-flex items-center justify-center h-12 px-8 rounded-full text-[13px]"
                >
                  <span>Ingresar para ver precios</span>
                </Link>
              </div>
            )}

            <div className="border-t border-[#F2DCE6] my-6" />

            {cliente && (
              <div>
                <div className="flex items-baseline justify-between mb-3 gap-4">
                  <span className="text-[13px] font-semibold text-[#1B1718]">
                    Cantidad por talle
                  </span>
                  {tieneStockAgregable && (
                    <div className="flex items-center gap-2 text-[12px] font-semibold text-[#1B1718] mibi-tabular">
                      {[2, 4, 6].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => sumarCurva(n)}
                          className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-2.5 py-0.5 transition-colors"
                        >
                          +{n} c/u
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="border-t border-[#F2DCE6] divide-y divide-[#F2DCE6]">
                  {variantes.map((v) => {
                    const disp = stockMap.get(v.codigo) ?? 0;
                    const enBolsa = enBolsaPorCodigo.get(v.codigo.trim().toUpperCase()) ?? 0;
                    const maxAgregable = Math.max(0, disp - enBolsa);
                    const qty = Math.min(maxAgregable, cantidades[v.codigo] ?? 0);
                    return (
                      <div
                        key={v.codigo}
                        className="py-3 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <span className="text-[14px] font-semibold text-[#1B1718]">
                            {v.etiqueta}
                          </span>
                          <span className="text-[12px] text-[#76686F] mibi-tabular ml-2">
                            {v.codigo}
                          </span>
                        </div>

                        <div className="text-right">
                          <span
                            className={`text-[12px] mibi-tabular block ${
                              disp <= 0
                                ? 'text-[#991B1B]'
                                : maxAgregable === 0
                                  ? 'text-[#14532D] font-medium'
                                  : 'text-[#76686F]'
                            }`}
                          >
                            {disp <= 0
                              ? 'Sin stock'
                              : maxAgregable === 0
                                ? 'Ya cargaste todo el stock disponible en tu bolsa'
                                : disp <= 6
                                  ? `Últimas ${disp} u.`
                                  : 'Disponible'}
                          </span>
                          {enBolsa > 0 && disp > 0 && maxAgregable > 0 && (
                            <span className="text-[11px] text-[#4E4348] mibi-tabular block">
                              Ya tenés {enBolsa} u. en bolsa
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={maxAgregable <= 0 || qty <= 0}
                            onClick={() => setQtyVariante(v.codigo, qty - 1)}
                            aria-label={`Restar ${v.etiqueta}`}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2] disabled:text-[#9B8E94]"
                          >
                            −
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={maxAgregable}
                            disabled={maxAgregable <= 0}
                            value={qty}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) => setQtyVariante(v.codigo, Number(e.target.value || 0))}
                            aria-label={`Cantidad ${v.etiqueta}`}
                            className="w-10 h-8 text-center text-[14px] font-semibold text-[#1B1718] mibi-tabular bg-transparent focus:outline-none"
                          />
                          <button
                            type="button"
                            disabled={maxAgregable <= 0 || qty >= maxAgregable}
                            onClick={() => setQtyVariante(v.codigo, qty + 1)}
                            aria-label={`Sumar ${v.etiqueta}`}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2] disabled:text-[#9B8E94]"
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
                  className="mibi-btn-pink-sweep mt-6 w-full h-12 rounded-full text-[14px] mibi-tabular"
                >
                  <span>
                    {totalUnidadesSeleccionadas === 0
                      ? 'Seleccioná cantidades'
                      : `Agregar ${totalUnidadesSeleccionadas} u. · ${formatARS(subtotalSeleccionado)} neto`}
                  </span>
                </button>

                {addedOk && (
                  <div className="mt-3 flex items-center justify-between text-[13px]">
                    <span className="text-[#14532D] font-medium">Sumado a la bolsa</span>
                    <button
                      type="button"
                      onClick={() => cart.openDrawer()}
                      className="text-[#1B1718] font-semibold underline underline-offset-4"
                    >
                      Abrir bolsa
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* 4 Acordeones Líquidos CSS Grid con rotación de + */}
            <div className="mt-8 border-t border-[#F2DCE6] divide-y divide-[#F2DCE6]">
              {/* 1. Descripción y materiales reales MIBI */}
              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonDesc((p) => !p)}
                  aria-expanded={acordeonDesc}
                  className="w-full py-4 flex items-center justify-between text-left text-[13px] font-semibold text-[#1B1718]"
                >
                  <span>Descripción y materiales</span>
                  <span
                    data-open={acordeonDesc ? 'true' : 'false'}
                    className="mibi-accordion-plus text-[16px] font-medium text-[#4E4348] w-5 h-5"
                  >
                    +
                  </span>
                </button>
                <div
                  data-open={acordeonDesc ? 'true' : 'false'}
                  className="mibi-accordion-panel"
                >
                  <div className="mibi-accordion-inner">
                    <div className="pb-4 text-[13px] font-normal text-[#4E4348] leading-[1.6] space-y-3">
                      <p>{fichaTecnica.resumenMaterial}</p>
                      <dl className="pt-2.5 border-t border-[#F2DCE6] space-y-2 text-[12px]">
                        {fichaTecnica.especificaciones.map((esp) => (
                          <div
                            key={esp.etiqueta}
                            className="grid grid-cols-1 sm:grid-cols-[155px_1fr] gap-x-4 gap-y-0.5 items-baseline"
                          >
                            <dt className="text-[#76686F]">{esp.etiqueta}</dt>
                            <dd className="text-[#1B1718] font-medium leading-[1.45]">{esp.valor}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  </div>
                </div>
              </div>

              {/* 2. Guía de talles por peso/medida + nota de seguridad oficial MIBI */}
              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonTalles((p) => !p)}
                  aria-expanded={acordeonTalles}
                  className="w-full py-4 flex items-center justify-between text-left text-[13px] font-semibold text-[#1B1718]"
                >
                  <span>Guía de talles</span>
                  <span
                    data-open={acordeonTalles ? 'true' : 'false'}
                    className="mibi-accordion-plus text-[16px] font-medium text-[#4E4348] w-5 h-5"
                  >
                    +
                  </span>
                </button>
                <div
                  data-open={acordeonTalles ? 'true' : 'false'}
                  className="mibi-accordion-panel"
                >
                  <div className="mibi-accordion-inner">
                    <div className="pb-4 text-[13px] font-normal text-[#4E4348] leading-[1.6] space-y-3">
                      <p className="whitespace-pre-line">{fichaTecnica.guiaTallesTexto}</p>
                      {fichaTecnica.notaSeguridad && (
                        <p className="p-3.5 rounded-[12px] bg-[#FCEBF2] border border-[#E9C1D3] text-[12px] text-[#1B1718] leading-[1.55]">
                          {fichaTecnica.notaSeguridad}
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Despacho */}
              <div>
                <button
                  type="button"
                  onClick={() => setAcordeonDespacho((p) => !p)}
                  aria-expanded={acordeonDespacho}
                  className="w-full py-4 flex items-center justify-between text-left text-[13px] font-semibold text-[#1B1718]"
                >
                  <span>Despacho y condiciones mayoristas</span>
                  <span
                    data-open={acordeonDespacho ? 'true' : 'false'}
                    className="mibi-accordion-plus text-[16px] font-medium text-[#4E4348] w-5 h-5"
                  >
                    +
                  </span>
                </button>
                <div
                  data-open={acordeonDespacho ? 'true' : 'false'}
                  className="mibi-accordion-panel"
                >
                  <div className="mibi-accordion-inner">
                    <div className="pb-4 text-[13px] font-normal text-[#4E4348] leading-[1.6]">
                      Armado y despacho desde Belgrano, CABA mediante tu expreso habitual. Precios
                      netos más IVA 21% con Factura A o B, reserva inmediata de stock al confirmar y
                      acreditación por QR / MODO, Tarjeta o Cuenta corriente habilitada.
                    </div>
                  </div>
                </div>
              </div>

              {/* 4. Referencia de reventa */}
              {cliente && (
                <div>
                  <button
                    type="button"
                    onClick={() => setAcordeonReventa((p) => !p)}
                    aria-expanded={acordeonReventa}
                    className="w-full py-4 flex items-center justify-between text-left text-[13px] font-semibold text-[#1B1718]"
                  >
                    <span>Referencia de reventa para tu local</span>
                    <span
                      data-open={acordeonReventa ? 'true' : 'false'}
                      className="mibi-accordion-plus text-[16px] font-medium text-[#4E4348] w-5 h-5"
                    >
                      +
                    </span>
                  </button>
                  <div
                    data-open={acordeonReventa ? 'true' : 'false'}
                    className="mibi-accordion-panel"
                  >
                    <div className="mibi-accordion-inner">
                      <div className="pb-4 space-y-3 text-[12px] text-[#4E4348]">
                        <div className="flex items-center justify-between">
                          <span>Multiplicador sugerido</span>
                          <div className="flex items-center gap-2 mibi-tabular">
                            {MULTIPLICADORES.map((m) => (
                              <button
                                key={m}
                                type="button"
                                onClick={() => setMultiploReventa(m)}
                                className={`rounded-full px-2.5 py-0.5 font-semibold transition-colors ${
                                  multiploReventa === m
                                    ? 'bg-[#F4B6CE] text-[#1B1718]'
                                    : 'bg-[#FFF4F8] text-[#76686F] hover:text-[#1B1718]'
                                }`}
                              >
                                {m.toFixed(1)}×
                              </button>
                            ))}
                          </div>
                        </div>
                        <div className="space-y-1.5 mibi-tabular pt-2 border-t border-[#F2DCE6]">
                          <div className="flex justify-between">
                            <span>Costo unitario final c/ IVA</span>
                            <span className="text-[#1B1718] font-medium">
                              {formatARS(reventaStats.costoConIva)}
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>PVP sugerido ({multiploReventa.toFixed(1)}×)</span>
                            <span className="text-[#1B1718] font-semibold">
                              {formatARS(reventaStats.pvpSugerido)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[#14532D] font-semibold">
                            <span>Margen estimado ({reventaStats.unidadesRef} u.)</span>
                            <span>+{formatARS(reventaStats.margenTotal)}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Sección Exclusiva: Combiná la línea [Personaje] en formato lookbook aireado */}
      {mundoMibi && piezasCoordinadas.length > 0 && (
        <section
          ref={worldReveal.ref}
          data-visible={worldReveal.visible ? 'true' : 'false'}
          className="mibi-reveal mt-16 pt-12 border-t border-[#F2DCE6]"
        >
          <div className="flex flex-col sm:flex-row sm:items-baseline justify-between gap-2 mb-8">
            <div>
              <h2 className="mibi-display text-[26px] md:text-[32px] font-medium text-[#1B1718]">
                Combiná la línea {mundoMibi.nombre}
              </h2>
              <p className="mt-1 text-[13px] text-[#5D5056]">
                Piezas del mismo personaje para exhibir el look completo en tu vidriera.
              </p>
            </div>
            <Link
              href={`/tienda?q=${encodeURIComponent(mundoMibi.nombre)}`}
              className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-4 py-1.5 text-[12px] font-semibold text-[#1B1718] transition-colors self-start sm:self-auto"
            >
              Ver toda la línea {mundoMibi.nombre}
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {piezasCoordinadas.map((coord) => {
              const coordPrecio = calcularPrecioNetoCliente(coord.precioNeto, descuentoCliente);
              const imgUrl = filtrarImagenesValidas(coord.imagenes)[0]?.url;
              const coordActivas = coord.variantes.filter((v) => v.activo);
              const coordStock = coordActivas.reduce(
                (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                0
              );
              const coordCupoRestante = coordActivas.some((v) => {
                const disp = Math.max(0, v.stockActual - v.stockReservado);
                const enBolsa = enBolsaPorCodigo.get(v.codigo.trim().toUpperCase()) ?? 0;
                return disp - enBolsa > 0;
              });
              const justSummed = coordAddedId === coord.idGrupo;

              return (
                <article
                  key={coord.idGrupo}
                  onMouseEnter={() => prewarmProduct(coord.slug, imgUrl, router.prefetch)}
                  onTouchStart={() => prewarmProduct(coord.slug, imgUrl, router.prefetch)}
                  className="group flex items-center gap-3.5 p-2 -mx-2 rounded-[12px] hover:bg-[#FFF5F9] transition-colors"
                >
                  <Link
                    href={`/tienda/producto/${coord.slug}`}
                    onFocus={() => prewarmProduct(coord.slug, imgUrl, router.prefetch)}
                    className="w-[72px] h-[90px] rounded-[10px] bg-[#FFF4F8] shrink-0 overflow-hidden block"
                  >
                    {imgUrl ? (
                      <img
                        src={imgUrl}
                        alt={coord.nombre}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-[550ms] ease-[var(--ease-editorial)] group-hover:scale-[1.04]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center mibi-display text-[13px] text-[#76686F]">
                        Mibi
                      </div>
                    )}
                  </Link>

                  <div className="flex-1 min-w-0">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#76686F]">
                      {labelRubro(coord.rubro)}
                    </p>
                    <Link
                      href={`/tienda/producto/${coord.slug}`}
                      className="mt-0.5 block text-[13px] font-medium text-[#1B1718] line-clamp-1 hover:underline underline-offset-2 decoration-[#F4B6CE] decoration-2"
                    >
                      {coord.nombre}
                    </Link>
                    {cliente && (
                      <p className="mt-1 text-[13px] font-semibold text-[#1B1718] mibi-tabular">
                        {formatARS(coordPrecio)}
                      </p>
                    )}
                  </div>

                  {cliente && coordStock > 0 && (
                    <button
                      type="button"
                      disabled={!coordCupoRestante}
                      title={
                        !coordCupoRestante
                          ? 'Ya cargaste el stock disponible en tu bolsa'
                          : undefined
                      }
                      onClick={() => handleAddPiezaCoordinada(coord)}
                      aria-label={`Sumar ${coord.nombre}`}
                      className={`h-8 px-2.5 rounded-full text-[11px] font-semibold shrink-0 transition-colors disabled:bg-[#F2DCE6] disabled:text-[#76686F] disabled:cursor-not-allowed ${
                        justSummed
                          ? 'bg-[#F4B6CE] text-[#1B1718]'
                          : 'bg-[#FCEBF2] hover:bg-[#F4B6CE] text-[#1B1718]'
                      }`}
                    >
                      {justSummed ? '✓' : '+'}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>
      )}

      {/* Relacionados del mismo rubro */}
      {relacionados.length > 0 && (
        <section
          ref={relReveal.ref}
          data-visible={relReveal.visible ? 'true' : 'false'}
          className="mibi-reveal mt-16 pt-14 border-t border-[#F2DCE6]"
        >
          <h2 className="mibi-display text-[26px] md:text-[30px] font-medium text-[#1B1718] mb-8">
            También en {labelRubro(producto.rubro)}
          </h2>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-12">
            {relacionados.map((rel) => {
              const relPrecio = calcularPrecioNetoCliente(rel.precioNeto, descuentoCliente);
              const relImg = filtrarImagenesValidas(rel.imagenes)[0]?.url;
              return (
                <article
                  key={rel.idGrupo}
                  onMouseEnter={() => prewarmProduct(rel.slug, relImg, router.prefetch)}
                  onTouchStart={() => prewarmProduct(rel.slug, relImg, router.prefetch)}
                  className="flex flex-col group"
                >
                  <Link
                    href={`/tienda/producto/${rel.slug}`}
                    onFocus={() => prewarmProduct(rel.slug, relImg, router.prefetch)}
                    className="block aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] hover:border-[#F4B6CE] mibi-rose-card overflow-hidden"
                  >
                    {relImg ? (
                      <img
                        src={relImg}
                        alt={rel.nombre}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-[550ms] ease-[var(--ease-editorial)] group-hover:scale-[1.035]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center mibi-display text-[18px] text-[#76686F]">
                        Mibi
                      </div>
                    )}
                  </Link>
                  <div className="pt-3 flex flex-col md:flex-row md:items-baseline md:justify-between gap-1 md:gap-3">
                    <Link
                      href={`/tienda/producto/${rel.slug}`}
                      className="text-[13px] font-semibold text-[#1B1718] line-clamp-1 hover:underline underline-offset-4"
                    >
                      {rel.nombre}
                    </Link>
                    {cliente && (
                      <span className="text-[13px] font-semibold text-[#1B1718] mibi-tabular shrink-0">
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

      {/* Lightbox */}
      {lightboxOpen && imgs.length > 0 && (
        <div
          ref={lightboxDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={`Galería ampliada de ${producto.nombre}`}
          className="mibi-lightbox-pop fixed inset-0 z-50 bg-[#FFFDFE] flex flex-col"
        >
          <div className="h-14 px-6 lg:px-10 border-b border-[#F2DCE6] bg-[#FCEBF2] flex items-center justify-between text-[13px] text-[#1B1718]">
            <span className="mibi-tabular font-semibold">
              {lightboxIdx + 1} / {imgs.length}
            </span>
            <button
              ref={lightboxCloseBtnRef}
              type="button"
              onClick={() => setLightboxOpen(false)}
              className="rounded-full bg-[#FFFDFE] hover:bg-[#F4B6CE] px-3.5 py-1 text-[12px] font-semibold text-[#1B1718]"
            >
              Cerrar
            </button>
          </div>

          <div className="flex-1 flex items-center justify-center px-6 py-4 bg-[#FFF4F8]">
            <img
              src={imgs[lightboxIdx]?.url}
              alt={producto.nombre}
              className="max-h-[82vh] w-auto max-w-full rounded-[12px] object-contain"
            />
          </div>

          {imgs.length > 1 && (
            <div className="h-14 px-6 lg:px-10 border-t border-[#F2DCE6] flex items-center justify-between text-[13px] font-semibold text-[#1B1718]">
              <button
                type="button"
                onClick={() => setLightboxIdx((prev) => (prev - 1 + imgs.length) % imgs.length)}
                className="rounded-full px-4 py-1 hover:bg-[#FCEBF2]"
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={() => setLightboxIdx((prev) => (prev + 1) % imgs.length)}
                className="rounded-full px-4 py-1 hover:bg-[#FCEBF2]"
              >
                Siguiente
              </button>
            </div>
          )}
        </div>
      )}

      {/* Barra Fija Inferior Móvil (390px) */}
      {cliente && (
        <div className="md:hidden fixed inset-x-0 bottom-0 z-40 bg-[#FFFDFE] border-t border-[#E9C1D3] px-4 py-3 flex items-center justify-between gap-4">
          <span className="text-[13px] font-semibold text-[#1B1718] mibi-tabular">
            {totalUnidadesSeleccionadas} u. · {formatARS(subtotalSeleccionado)} neto
          </span>
          <button
            type="button"
            disabled={totalUnidadesSeleccionadas <= 0}
            onClick={() => handleAgregarBolsa(true)}
            className="mibi-btn-pink-sweep h-10 px-6 rounded-full text-[13px]"
          >
            <span>Agregar</span>
          </button>
        </div>
      )}
    </div>
  );
}
