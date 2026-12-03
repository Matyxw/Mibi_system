'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { formatARS } from '@/lib/finanzas';
import { calcularPrecioNetoCliente, filtrarImagenesValidas } from '@/lib/tienda-client';
import { obtenerContextoTalleTarjeta } from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useReveal } from './use-reveal';

interface ProductCardProps {
  prod: ProductoTiendaDTO;
  idx: number;
  cliente: ClientePublicoDTO | null;
  descuentoCliente: number;
  cartQtyMap: Map<string, number>;
  mobileExpanded: boolean;
  curvaJustAdded: boolean;
  onToggleMobile: (idGrupo: string) => void;
  onQuickAddSingle: (prod: ProductoTiendaDTO, code: string, etiqueta: string) => void;
  onAddCurva: (prod: ProductoTiendaDTO) => void;
  onPrewarm: (slug: string, imgUrl?: string) => void;
}

export function ProductCard({
  prod,
  idx,
  cliente,
  descuentoCliente,
  cartQtyMap,
  mobileExpanded,
  curvaJustAdded,
  onToggleMobile,
  onQuickAddSingle,
  onAddCurva,
  onPrewarm
}: ProductCardProps) {
  const belowFold = idx >= 4;
  const { ref, visible, style } = useReveal(belowFold ? (idx % 4) * 45 : 0);
  const [wantsFullPrefetch, setWantsFullPrefetch] = useState(idx < 4);

  const validImgs = filtrarImagenesValidas(prod.imagenes);
  const primaryImg = validImgs[0]?.url;
  const secondaryImg = validImgs[1]?.url;

  const variantesActivas = prod.variantes.filter((v) => v.activo);
  const stockTotal = variantesActivas.reduce(
    (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
    0
  );
  const sinStock = stockTotal <= 0;
  const precioFinal = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
  const tieneDescuentoLista =
    prod.precioListaAnterior !== null && prod.precioListaAnterior > prod.precioNeto;
  const descuentoPorcLista = tieneDescuentoLista
    ? Math.round(
        ((prod.precioListaAnterior! - prod.precioNeto) / prod.precioListaAnterior!) * 100
      )
    : 0;
  const codigos = variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;
  const contextoReal = sinStock ? 'Sin stock' : obtenerContextoTalleTarjeta(prod);

  const cornerBadge = sinStock
    ? { label: 'Sin stock', pink: false }
    : tieneDescuentoLista && descuentoPorcLista > 0
      ? { label: `-${descuentoPorcLista}%`, pink: true }
      : prod.novedad
        ? { label: 'Nuevo', pink: true }
        : null;

  const triggerPrewarm = () => {
    if (!wantsFullPrefetch) setWantsFullPrefetch(true);
    onPrewarm(prod.slug, primaryImg);
  };

  return (
    <article
      ref={belowFold ? ref : undefined}
      data-visible={belowFold ? (visible ? 'true' : 'false') : 'true'}
      style={belowFold ? style : undefined}
      onMouseEnter={triggerPrewarm}
      onTouchStart={triggerPrewarm}
      className={`flex flex-col ${belowFold ? 'mibi-reveal' : ''}`}
    >
      {/* Bloque fotográfico limpio 4:5 en rubor MIBI #FFF4F8 */}
      <div className="relative aspect-[4/5] w-full rounded-[12px] bg-[#FFF4F8] mibi-rose-card overflow-hidden group">
        <Link
          href={`/tienda/producto/${prod.slug}`}
          prefetch={wantsFullPrefetch ? true : false}
          onFocus={triggerPrewarm}
          className="block w-full h-full"
        >
          {primaryImg ? (
            <>
              <img
                src={primaryImg}
                alt={prod.nombre}
                loading={idx < 4 ? 'eager' : 'lazy'}
                fetchPriority={idx < 4 ? 'high' : undefined}
                decoding={idx < 4 ? 'sync' : 'async'}
                className="w-full h-full object-cover transition-transform duration-[650ms] ease-[var(--ease-editorial)] group-hover:scale-[1.032]"
              />
              {secondaryImg && (
                <img
                  src={secondaryImg}
                  alt=""
                  loading="lazy"
                  decoding="async"
                  className="absolute inset-0 w-full h-full object-cover opacity-0 transition-[opacity,transform] duration-[380ms] ease-[var(--ease-editorial)] group-hover:opacity-100 group-hover:scale-[1.032]"
                />
              )}
            </>
          ) : (
            <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
              <span className="mibi-display text-[22px] font-medium text-[#76686F]">Mibi</span>
              <span className="mt-1 text-[11px] text-[#9B8E94] mibi-tabular">{prod.idGrupo}</span>
            </div>
          )}
        </Link>

        {cornerBadge && (
          <span
            className={`absolute top-2.5 left-2.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-[0.02em] pointer-events-none ${
              cornerBadge.pink
                ? 'bg-[#F4B6CE] text-[#1B1718]'
                : 'bg-[#FFFDFE]/95 text-[#4E4348]'
            }`}
          >
            {cornerBadge.label}
          </span>
        )}

        {/* Franja Quick-Order Desktop */}
        {cliente && variantesActivas.length > 0 && !sinStock && (
          <div className="hidden md:flex items-center justify-between gap-2 absolute inset-x-0 bottom-0 bg-[#FFFDFE]/95 border-t border-[#F2DCE6] px-3 py-2.5 translate-y-full opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-within:translate-y-0 focus-within:opacity-100 transition-[transform,opacity] duration-[280ms] ease-[var(--ease-editorial)]">
            <div className="flex items-center gap-2 flex-wrap">
              {variantesActivas.map((v) => {
                const code = v.codigo.toUpperCase();
                const disp = Math.max(0, v.stockActual - v.stockReservado);
                const enBolsa = cartQtyMap.get(code) ?? 0;
                if (disp <= 0) {
                  return (
                    <span
                      key={v.codigo}
                      className="text-[11px] text-[#9B8E94] line-through cursor-not-allowed mibi-tabular"
                    >
                      {v.etiqueta}
                    </span>
                  );
                }
                return (
                  <button
                    key={v.codigo}
                    type="button"
                    disabled={enBolsa >= disp}
                    onClick={() => onQuickAddSingle(prod, code, v.etiqueta)}
                    className="rounded-full px-2 py-0.5 text-[11px] font-medium text-[#1B1718] hover:bg-[#FCEBF2] disabled:text-[#9B8E94] disabled:bg-transparent mibi-tabular transition-colors"
                  >
                    {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onAddCurva(prod)}
              className="rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] px-2.5 py-1 text-[11px] font-semibold text-[#1B1718] shrink-0 transition-colors"
            >
              {curvaJustAdded ? 'Sumado' : '+ Curva'}
            </button>
          </div>
        )}

        {/* Botón táctil móvil */}
        {cliente && variantesActivas.length > 0 && !sinStock && (
          <button
            type="button"
            onClick={() => onToggleMobile(prod.idGrupo)}
            aria-label="Elegir talles"
            className="md:hidden absolute right-2 bottom-2 w-9 h-9 rounded-full bg-[#F4B6CE] text-[#1B1718] text-[16px] font-semibold flex items-center justify-center"
          >
            {mobileExpanded ? '−' : '+'}
          </button>
        )}
      </div>

      {/* Máximo 2 líneas limpias debajo de la foto */}
      <div className="pt-3">
        <div className="hidden md:flex items-baseline justify-between gap-3">
          <Link
            href={`/tienda/producto/${prod.slug}`}
            prefetch={wantsFullPrefetch ? true : false}
            onFocus={triggerPrewarm}
            className="text-[14px] font-semibold text-[#1B1718] leading-[1.35] truncate hover:underline underline-offset-4"
          >
            {prod.nombre}
          </Link>

          {cliente ? (
            <div className="shrink-0 mibi-tabular text-right">
              {(descuentoCliente > 0 || tieneDescuentoLista) && (
                <span className="text-[11px] text-[#9B8E94] line-through mr-1.5">
                  {formatARS(
                    descuentoCliente > 0
                      ? prod.precioNeto
                      : (prod.precioListaAnterior ?? prod.precioNeto)
                  )}
                </span>
              )}
              <span className="text-[14px] font-semibold text-[#1B1718]">
                {formatARS(precioFinal)}
              </span>
            </div>
          ) : (
            <Link
              href="/tienda/ingresar"
              className="shrink-0 text-[12px] font-semibold text-[#4E4348] underline underline-offset-4"
            >
              Ingresar
            </Link>
          )}
        </div>

        {/* Mobile */}
        <div className="md:hidden">
          <Link
            href={`/tienda/producto/${prod.slug}`}
            prefetch={wantsFullPrefetch ? true : false}
            onFocus={triggerPrewarm}
            className="block text-[13px] font-semibold leading-[1.35] text-[#1B1718] line-clamp-1"
          >
            {prod.nombre}
          </Link>
          {cliente ? (
            <p className="text-[13px] font-semibold text-[#1B1718] mibi-tabular mt-0.5">
              {formatARS(precioFinal)}
              {(descuentoCliente > 0 || tieneDescuentoLista) && (
                <span className="ml-1.5 text-[11px] font-normal text-[#9B8E94] line-through">
                  {formatARS(
                    descuentoCliente > 0
                      ? prod.precioNeto
                      : (prod.precioListaAnterior ?? prod.precioNeto)
                  )}
                </span>
              )}
            </p>
          ) : (
            <p className="text-[12px] text-[#4E4348] mt-0.5">
              <Link href="/tienda/ingresar" className="underline underline-offset-4">
                Ingresar para ver precios
              </Link>
            </p>
          )}
        </div>

        <p className="mt-1 text-[12px] font-normal text-[#76686F] mibi-tabular truncate">
          {contextoReal} · {codigos}
        </p>

        {/* Selector móvil expandible */}
        {cliente && mobileExpanded && !sinStock && (
          <div className="md:hidden mt-2.5 pt-2.5 border-t border-[#F2DCE6] flex flex-wrap items-center gap-2">
            {variantesActivas.map((v) => {
              const code = v.codigo.toUpperCase();
              const disp = Math.max(0, v.stockActual - v.stockReservado);
              const enBolsa = cartQtyMap.get(code) ?? 0;
              return (
                <button
                  key={v.codigo}
                  type="button"
                  disabled={disp <= 0 || enBolsa >= disp}
                  onClick={() => onQuickAddSingle(prod, code, v.etiqueta)}
                  className="min-h-[36px] px-3 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] text-[12px] font-medium text-[#1B1718] mibi-tabular disabled:text-[#9B8E94]"
                >
                  {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onAddCurva(prod)}
              className="mibi-btn-pink-sweep min-h-[36px] px-3.5 rounded-full text-[12px]"
            >
              <span>{curvaJustAdded ? 'Sumado' : '+ Curva'}</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}
