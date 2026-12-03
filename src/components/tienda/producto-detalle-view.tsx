'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Maximize2,
  Minus,
  Plus,
  ShoppingBag,
  X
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

const CURVA_PRESETS: Array<{ label: string; unidadesPorTalle: number }> = [
  { label: 'Curva Base (+2 c/u)', unidadesPorTalle: 2 },
  { label: 'Curva Temporada (+4 c/u)', unidadesPorTalle: 4 },
  { label: 'Curva Local (+6 c/u)', unidadesPorTalle: 6 }
];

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
  const [imgIdx, setImgIdx] = useState(0);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [cantidades, setCantidades] = useState<Record<string, number>>({});
  const [addedOk, setAddedOk] = useState(false);

  const [proyeccionAbierta, setProyeccionAbierta] = useState(false);
  const [multiploReventa, setMultiploReventa] = useState<1.8 | 2.0 | 2.2>(2.0);
  const [acordeonDetalle, setAcordeonDetalle] = useState(true);
  const [acordeonTalles, setAcordeonTalles] = useState(false);
  const [acordeonDespacho, setAcordeonDespacho] = useState(false);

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

  // Cálculo financiero exacto en centavos para la proyección comercial del local
  const proyeccion = useMemo(() => {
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
      inversionTotalCiva: fromCents(costoConIvaCents * unidadesRef),
      ventaEstimada: fromCents(pvpCents * unidadesRef),
      gananciaBrutaEstimada: fromCents(margenUnitCents * unidadesRef)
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
      window.setTimeout(() => setAddedOk(false), 2500);
    }
  };

  const imgs = producto.imagenes;
  const activeImg = imgs[imgIdx] ?? imgs[0] ?? null;

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-10 pb-28 md:pb-14">
      {/* Breadcrumb suizo en IBM Plex Mono */}
      <nav
        aria-label="Ruta de navegación"
        className="mb-6 flex items-center gap-2 sr-mono text-[11px] uppercase tracking-[0.06em] text-[#6E6E77]"
      >
        <Link href="/tienda" className="hover:text-[#111113] font-semibold">
          Colección
        </Link>
        <span>/</span>
        <Link
          href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
          className="hover:text-[#111113] font-semibold"
        >
          {labelRubro(producto.rubro)}
        </Link>
        <span>/</span>
        <span className="text-[#111113] font-semibold truncate">Art. {producto.idGrupo}</span>
      </nav>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start">
        {/* Galería (7 cols) + Lightbox zoom */}
        <div className="lg:col-span-7">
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
                        className={`aspect-[4/5] rounded-[4px] border bg-[#FBF9F7] overflow-hidden transition-all ${
                          imgIdx === i
                            ? 'border-[#111113] ring-2 ring-[#F4B6CE]'
                            : 'border-[#EAE7E3] opacity-75 hover:opacity-100'
                        }`}
                      >
                        <img src={img.url} alt="" className="w-full h-full object-cover" />
                      </button>
                    ))}
                  </div>
                )}

                <div className="relative flex-1 aspect-[4/5] rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] overflow-hidden group">
                  {activeImg && (
                    <button
                      type="button"
                      onClick={() => setLightboxOpen(true)}
                      aria-label="Ampliar fotografía del artículo"
                      className="block w-full h-full focus:outline-none"
                    >
                      <img
                        key={activeImg.url}
                        src={activeImg.url}
                        alt={producto.nombre}
                        className="sr-zoom-fade w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                      />
                      <span className="sr-mono absolute bottom-3 right-3 px-2.5 py-1 rounded-[3px] bg-white/[0.94] border border-[#EAE7E3] text-[#111113] text-[10px] font-semibold inline-flex items-center gap-1.5">
                        <Maximize2 className="w-3 h-3" />
                        <span>Zoom</span>
                      </span>
                    </button>
                  )}
                </div>
              </div>

              <div className="md:hidden">
                <div className="flex overflow-x-auto snap-x snap-mandatory rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7]">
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
                  <p className="mt-2 text-center sr-mono text-[11px] text-[#46464D]">
                    Deslizá para ver {imgs.length} fotos
                  </p>
                )}
              </div>
            </>
          ) : (
            <div className="aspect-[4/5] rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] flex flex-col items-center justify-center p-8 text-center">
              <span className="sr-eyebrow text-[#46464D]">{labelRubro(producto.rubro)}</span>
              <span className="mt-2 sr-mono text-[22px] font-semibold text-[#111113]">
                Art. {producto.idGrupo}
              </span>
            </div>
          )}
        </div>

        {/* Panel Comercial Sticky (5 cols) */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
          <div className="space-y-2 pb-5 border-b border-[#EAE7E3]">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="sr-eyebrow text-[#46464D]">
                {labelRubro(producto.rubro)} · Art. {producto.idGrupo}
              </span>
              {producto.novedad && (
                <span className="sr-mono px-2 py-0.5 rounded-[3px] bg-[#F4B6CE] text-[#111113] text-[10px] font-semibold uppercase tracking-[0.06em]">
                  Nuevo
                </span>
              )}
            </div>

            <h1 className="text-[24px] sm:text-[30px] font-medium sr-display-title text-[#111113]">
              {producto.nombre}
            </h1>

            {cliente ? (
              <div className="pt-2 space-y-1.5">
                <div className="flex items-baseline gap-3 flex-wrap sr-mono">
                  <span className="text-[26px] font-semibold text-[#111113]">
                    {formatARS(precioFinal)}
                  </span>
                  {descuentoCliente > 0 && (
                    <span className="text-[13px] text-[#6E6E77] line-through">
                      {formatARS(producto.precioNeto)}
                    </span>
                  )}
                  <span className="text-[11px] text-[#46464D]">neto c/u (+ 21% IVA)</span>
                </div>
                <p className="sr-mono text-[11px] text-[#46464D]">
                  Referencia final c/ IVA: {formatARS(proyeccion.costoConIva)}
                  {descuentoCliente > 0 ? ` · Incluye bonificación -${descuentoCliente}%` : ''}
                </p>
              </div>
            ) : (
              <div className="pt-2">
                <Link href="/tienda/ingresar" className="sr-btn-pink inline-flex">
                  Ingresar para ver precios y cargar curva
                </Link>
              </div>
            )}
          </div>

          {producto.minimoPorArticulo > 1 && (
            <div className="px-3.5 py-2.5 rounded-[3px] border border-[#F0D4E0] bg-[#FDF2F7] text-[12px] text-[#111113]">
              Mínimo sugerido por modelo: <strong className="sr-mono">{producto.minimoPorArticulo} u.</strong>{' '}
              combinando talles disponibles.
            </div>
          )}

          {/* Matriz de Curvas por Variante */}
          {cliente && (
            <div className="space-y-4">
              <div className="space-y-2">
                <p className="sr-eyebrow text-[#46464D]">Curvas sugeridas en 1 clic</p>
                <div className="grid grid-cols-3 gap-1.5">
                  {CURVA_PRESETS.map((preset) => (
                    <button
                      key={preset.unidadesPorTalle}
                      type="button"
                      onClick={() => sumarCurva(preset.unidadesPorTalle)}
                      className="px-2 py-2 rounded-[3px] border border-[#EAE7E3] bg-[#FDF2F7] hover:bg-[#F4B6CE] hover:border-[#111113] text-[#111113] sr-mono text-[11px] font-semibold text-center transition-colors"
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Tabla suiza de variantes */}
              <div className="rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden">
                <div className="grid grid-cols-12 gap-2 px-3.5 py-2 bg-[#FBF9F7] border-b border-[#EAE7E3] sr-mono text-[10px] uppercase tracking-[0.06em] text-[#46464D]">
                  <span className="col-span-3">Código</span>
                  <span className="col-span-3">Talle</span>
                  <span className="col-span-3">Stock</span>
                  <span className="col-span-3 text-right">Cant.</span>
                </div>

                <div className="divide-y divide-[#EAE7E3]">
                  {variantes.map((v) => {
                    const disp = stockMap.get(v.codigo) ?? 0;
                    const qty = cantidades[v.codigo] ?? 0;
                    return (
                      <div
                        key={v.codigo}
                        className={`grid grid-cols-12 gap-2 px-3.5 py-2.5 items-center transition-colors ${
                          qty > 0 ? 'bg-[#FDF2F7]' : 'bg-white'
                        }`}
                      >
                        <span className="col-span-3 sr-mono text-[11px] text-[#46464D] truncate">
                          {v.codigo}
                        </span>
                        <span className="col-span-3 text-[12px] font-semibold text-[#111113] truncate">
                          {v.etiqueta}
                        </span>
                        <span
                          className={`col-span-3 sr-mono text-[11px] font-semibold ${
                            disp <= 0
                              ? 'text-[#991B1B]'
                              : disp <= 6
                                ? 'text-[#854D0E]'
                                : 'text-[#14532D]'
                          }`}
                        >
                          {disp <= 0 ? 'Agotado' : `${disp} u.`}
                        </span>

                        <div className="col-span-3 flex justify-end">
                          <div className="inline-flex items-center rounded-[3px] border border-[#EAE7E3] bg-white overflow-hidden">
                            <button
                              type="button"
                              disabled={disp <= 0 || qty <= 0}
                              onClick={() => setQtyVariante(v.codigo, qty - 1)}
                              aria-label={`Restar ${v.etiqueta}`}
                              className="w-7 h-8 inline-flex items-center justify-center hover:bg-[#FDF2F7] text-[#111113] disabled:opacity-35"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <input
                              type="number"
                              min={0}
                              max={disp}
                              disabled={disp <= 0}
                              value={qty}
                              onChange={(e) => setQtyVariante(v.codigo, Number(e.target.value || 0))}
                              aria-label={`Cantidad ${v.etiqueta}`}
                              className="sr-mono w-10 h-8 text-center text-[12px] font-semibold text-[#111113] bg-white focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={disp <= 0 || qty >= disp}
                              onClick={() => setQtyVariante(v.codigo, qty + 1)}
                              aria-label={`Sumar ${v.etiqueta}`}
                              className="w-7 h-8 inline-flex items-center justify-center hover:bg-[#FDF2F7] text-[#111113] disabled:opacity-35"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Resumen y CTA Desktop */}
              <div className="p-4 rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] space-y-3">
                <div className="flex items-center justify-between sr-mono text-[12px]">
                  <span className="text-[#46464D]">
                    Seleccionado:{' '}
                    <strong className="text-[#111113]">{totalUnidadesSeleccionadas} u.</strong>
                  </span>
                  <span className="text-[15px] font-semibold text-[#111113]">
                    {formatARS(subtotalSeleccionado)} + IVA
                  </span>
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    disabled={totalUnidadesSeleccionadas <= 0}
                    onClick={() => handleAgregarBolsa(false)}
                    className="sr-btn-pink flex-1"
                  >
                    {addedOk ? (
                      <>
                        <Check className="w-4 h-4" />
                        <span>Sumado al Order Sheet</span>
                      </>
                    ) : (
                      <>
                        <ShoppingBag className="w-4 h-4" />
                        <span>Agregar a Order Sheet</span>
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    disabled={totalUnidadesSeleccionadas <= 0}
                    onClick={() => handleAgregarBolsa(true)}
                    className="sr-btn-ink"
                  >
                    <span>Ver hoja</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Signature Detail #3: Bloque colapsable Proyección comercial para tu local */}
              <div className="rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden">
                <button
                  type="button"
                  onClick={() => setProyeccionAbierta((prev) => !prev)}
                  aria-expanded={proyeccionAbierta}
                  className="w-full px-4 py-3 bg-[#FDF2F7] hover:bg-[#F4B6CE]/35 flex items-center justify-between text-left transition-colors"
                >
                  <div>
                    <p className="text-[13px] font-semibold text-[#111113]">
                      Proyección comercial para tu local
                    </p>
                    <p className="sr-mono text-[10px] text-[#46464D]">
                      Simulador de reventa · Costo c/ IVA + multiplicador {multiploReventa.toFixed(1)}×
                    </p>
                  </div>
                  {proyeccionAbierta ? (
                    <ChevronUp className="w-4 h-4 text-[#111113]" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#111113]" />
                  )}
                </button>

                {proyeccionAbierta && (
                  <div className="sr-slide-down p-4 space-y-3 border-t border-[#EAE7E3]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="sr-mono text-[11px] text-[#46464D]">
                        Multiplicador PVP
                      </span>
                      <div className="inline-flex items-center gap-1">
                        {MULTIPLICADORES.map((m) => (
                          <button
                            key={m}
                            type="button"
                            onClick={() => setMultiploReventa(m)}
                            className={`px-2.5 py-1 rounded-[3px] border sr-mono text-[11px] font-semibold transition-colors ${
                              multiploReventa === m
                                ? 'bg-[#F4B6CE] border-[#111113] text-[#111113]'
                                : 'bg-[#FBF9F7] border-[#EAE7E3] text-[#46464D] hover:border-[#111113]'
                            }`}
                          >
                            {m.toFixed(1)}×
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="divide-y divide-[#EAE7E3] border border-[#EAE7E3] rounded-[3px] sr-mono text-[12px]">
                      <div className="px-3 py-2 flex justify-between">
                        <span className="text-[#46464D]">Costo unitario c/ IVA (21%)</span>
                        <span className="font-semibold text-[#111113]">
                          {formatARS(proyeccion.costoConIva)}
                        </span>
                      </div>
                      <div className="px-3 py-2 flex justify-between">
                        <span className="text-[#46464D]">PVP sugerido ({multiploReventa.toFixed(1)}×)</span>
                        <span className="font-semibold text-[#111113]">
                          {formatARS(proyeccion.pvpSugerido)}
                        </span>
                      </div>
                      <div className="px-3 py-2 flex justify-between bg-[#ECFDF5] text-[#14532D]">
                        <span>Margen bruto unitario estimado</span>
                        <span className="font-semibold">+{formatARS(proyeccion.margenUnitario)}</span>
                      </div>
                      <div className="px-3 py-2 flex justify-between bg-[#FBF9F7]">
                        <span className="text-[#46464D]">
                          Margen total ({proyeccion.unidadesRef} u.)
                        </span>
                        <span className="font-semibold text-[#111113]">
                          +{formatARS(proyeccion.gananciaBrutaEstimada)}
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Acordeones 1px sobrios */}
          <div className="border-y border-[#EAE7E3] divide-y divide-[#EAE7E3]">
            <div>
              <button
                type="button"
                onClick={() => setAcordeonDetalle((p) => !p)}
                aria-expanded={acordeonDetalle}
                className="w-full py-3 flex items-center justify-between text-left text-[13px] font-semibold text-[#111113]"
              >
                <span>Detalle y confección</span>
                {acordeonDetalle ? (
                  <ChevronUp className="w-4 h-4 text-[#46464D]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#46464D]" />
                )}
              </button>
              {acordeonDetalle && (
                <div className="pb-3 text-[13px] text-[#46464D] leading-relaxed space-y-1.5">
                  <p>
                    {producto.descripcion ||
                      'Diseño propio MIBI Argentina desarrollado para temporada de verano, agua y uso intensivo infantil.'}
                  </p>
                  <p className="sr-mono text-[11px] text-[#6E6E77]">
                    Rubro: {labelRubro(producto.rubro)} · Código de colección: {producto.idGrupo}
                  </p>
                </div>
              )}
            </div>

            <div>
              <button
                type="button"
                onClick={() => setAcordeonTalles((p) => !p)}
                aria-expanded={acordeonTalles}
                className="w-full py-3 flex items-center justify-between text-left text-[13px] font-semibold text-[#111113]"
              >
                <span>Guía de talles y edades</span>
                {acordeonTalles ? (
                  <ChevronUp className="w-4 h-4 text-[#46464D]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#46464D]" />
                )}
              </button>
              {acordeonTalles && (
                <div className="pb-3 text-[13px] text-[#46464D] leading-relaxed whitespace-pre-line">
                  {producto.guiaTalles ||
                    'Moldería infantil estándar MIBI Argentina. Ante consultas por medidas específicas de lote, podés comunicarte con tu asesor comercial.'}
                </div>
              )}
            </div>

            <div>
              <button
                type="button"
                onClick={() => setAcordeonDespacho((p) => !p)}
                aria-expanded={acordeonDespacho}
                className="w-full py-3 flex items-center justify-between text-left text-[13px] font-semibold text-[#111113]"
              >
                <span>Despacho y condiciones mayoristas</span>
                {acordeonDespacho ? (
                  <ChevronUp className="w-4 h-4 text-[#46464D]" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#46464D]" />
                )}
              </button>
              {acordeonDespacho && (
                <div className="pb-3 text-[13px] text-[#46464D] leading-relaxed">
                  Armado y despacho desde depósito central en Belgrano, CABA mediante tu expreso o
                  transporte asignado. Stock reservado al generar el pedido mayorista.
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Relacionados */}
      {relacionados.length > 0 && (
        <section className="mt-16 pt-10 border-t border-[#EAE7E3]">
          <div className="flex items-center justify-between mb-6">
            <h2 className="text-[20px] font-medium sr-display-title text-[#111113]">
              Más artículos de {labelRubro(producto.rubro)}
            </h2>
            <Link
              href={`/tienda?rubro=${encodeURIComponent(producto.rubro)}`}
              className="text-[12px] font-semibold text-[#111113] underline decoration-[#F4B6CE] decoration-2 underline-offset-4"
            >
              Ver toda la línea
            </Link>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6">
            {relacionados.map((rel) => (
              <Link
                key={rel.idGrupo}
                href={`/tienda/producto/${rel.slug}`}
                className="group space-y-2"
              >
                <div className="aspect-[4/5] rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] overflow-hidden">
                  {rel.imagenes[0]?.url ? (
                    <img
                      src={rel.imagenes[0].url}
                      alt={rel.nombre}
                      loading="lazy"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.035]"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center sr-mono text-[12px] text-[#6E6E77]">
                      {rel.idGrupo}
                    </div>
                  )}
                </div>
                <div>
                  <p className="sr-mono text-[10px] text-[#6E6E77]">{rel.idGrupo}</p>
                  <p className="text-[13px] font-medium text-[#111113] group-hover:underline underline-offset-4 line-clamp-1">
                    {rel.nombre}
                  </p>
                  {cliente && (
                    <p className="sr-mono text-[13px] font-semibold text-[#111113]">
                      {formatARS(calcularPrecioNetoCliente(rel.precioNeto, descuentoCliente))}{' '}
                      <span className="text-[10px] text-[#6E6E77]">+ IVA</span>
                    </p>
                  )}
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Lightbox Modal Zoom */}
      {lightboxOpen && activeImg && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Vista ampliada de ${producto.nombre}`}
          className="fixed inset-0 z-50 bg-[#111113]/75 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setLightboxOpen(false)}
        >
          <div
            className="relative max-w-[720px] w-full bg-white rounded-[4px] border border-[#111113] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              onClick={() => setLightboxOpen(false)}
              aria-label="Cerrar zoom"
              className="absolute top-3 right-3 z-10 w-9 h-9 rounded-[3px] bg-white border border-[#111113] text-[#111113] inline-flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
            <img
              src={activeImg.url}
              alt={producto.nombre}
              className="w-full max-h-[82vh] object-contain bg-[#FBF9F7]"
            />
          </div>
        </div>
      )}

      {/* Barra fija inferior móvil (390px) */}
      {cliente && (
        <div className="md:hidden fixed bottom-0 left-0 right-0 z-20 bg-white/[0.96] backdrop-blur-md border-t border-[#EAE7E3] px-4 py-3 flex items-center justify-between gap-3">
          <div className="sr-mono">
            <p className="text-[11px] text-[#46464D]">
              {totalUnidadesSeleccionadas} u. seleccionadas
            </p>
            <p className="text-[15px] font-semibold text-[#111113]">
              {formatARS(subtotalSeleccionado)}
            </p>
          </div>
          <button
            type="button"
            disabled={totalUnidadesSeleccionadas <= 0}
            onClick={() => handleAgregarBolsa(true)}
            className="sr-btn-pink px-5"
          >
            Agregar ({totalUnidadesSeleccionadas})
          </button>
        </div>
      )}
    </div>
  );
}
