'use client';

import React, { useMemo, useRef } from 'react';
import Link from 'next/link';
import { formatARS, fromCents, toCents } from '@/lib/finanzas';
import {
  calcularPrecioNetoCliente,
  filtrarImagenesValidas,
  labelRubro
} from '@/lib/tienda-client';
import { obtenerContextoTalleTarjeta } from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';

interface CatalogListViewProps {
  productos: ReadonlyArray<ProductoTiendaDTO>;
  cliente: ClientePublicoDTO | null;
  descuentoCliente: number;
  cartQtyMap: Map<string, number>;
  onSetQty: (codigo: string, qty: number) => void;
  onAddCurva: (prod: ProductoTiendaDTO) => void;
  onPrewarm: (slug: string, imgUrl?: string) => void;
}

export function CatalogListView({
  productos,
  cliente,
  descuentoCliente,
  cartQtyMap,
  onSetQty,
  onAddCurva,
  onPrewarm
}: CatalogListViewProps) {
  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  const orderedCodes = useMemo(() => {
    const list: string[] = [];
    for (const p of productos) {
      for (const v of p.variantes) {
        if (!v.activo) continue;
        if (v.stockActual - v.stockReservado <= 0) continue;
        list.push(v.codigo.toUpperCase());
      }
    }
    return list;
  }, [productos]);

  return (
    <div>
      {/* Desktop Table */}
      <div className="hidden md:block">
        <table className="w-full border-collapse text-left rounded-none">
          <thead>
            <tr className="border-b border-[#E9C1D3] text-[12px] font-semibold text-[#76686F]">
              <th className="py-3 pr-4 font-semibold">Artículo</th>
              <th className="py-3 px-4 font-semibold w-[100px]">Código</th>
              <th className="py-3 px-4 font-semibold w-[130px] text-right">Neto</th>
              <th className="py-3 px-4 font-semibold">Cantidades por talle</th>
              <th className="py-3 px-4 font-semibold w-[90px] text-center">Curva</th>
              <th className="py-3 pl-4 font-semibold w-[140px] text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            {productos.map((prod) => {
              const validImgs = filtrarImagenesValidas(prod.imagenes);
              const thumb = validImgs[0]?.url;
              const variantesActivas = prod.variantes.filter((v) => v.activo);
              const precioCliente = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
              const unidadesProd = variantesActivas.reduce(
                (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
                0
              );
              const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);
              const hasStock = variantesActivas.some((v) => v.stockActual - v.stockReservado > 0);

              return (
                <tr
                  key={prod.idGrupo}
                  className={`border-b border-[#F2DCE6] transition-colors ${
                    unidadesProd > 0 ? 'bg-[#FCEBF2]/65' : 'bg-[#FFFDFE]'
                  }`}
                >
                  <td className="py-3.5 pr-4 align-middle">
                    <div className="flex items-center gap-3.5">
                      <div className="w-[46px] h-[58px] rounded-[10px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                        {thumb ? (
                          <img src={thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
                        ) : (
                          <span className="mibi-display text-[12px] text-[#76686F]">Mibi</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <Link
                          href={`/tienda/producto/${prod.slug}`}
                          onMouseEnter={() => onPrewarm(prod.slug, thumb)}
                          className="text-[14px] font-semibold text-[#1B1718] hover:underline underline-offset-4"
                        >
                          {prod.nombre}
                        </Link>
                        <p className="text-[12px] text-[#76686F]">
                          {labelRubro(prod.rubro)} · {obtenerContextoTalleTarjeta(prod)}
                        </p>
                      </div>
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-middle text-[12px] text-[#76686F] mibi-tabular">
                    {prod.idGrupo}
                  </td>

                  <td className="py-3.5 px-4 align-middle text-right text-[14px] font-semibold text-[#1B1718] mibi-tabular">
                    {formatARS(precioCliente)}
                  </td>

                  <td className="py-3.5 px-4 align-middle">
                    <div className="flex flex-wrap items-center gap-4">
                      {variantesActivas.map((v) => {
                        const code = v.codigo.toUpperCase();
                        const disp = Math.max(0, v.stockActual - v.stockReservado);
                        const qty = cartQtyMap.get(code) ?? 0;
                        const curIdx = orderedCodes.indexOf(code);

                        return (
                          <div key={v.codigo} className="inline-flex items-center gap-2">
                            <span
                              className={`text-[12px] mibi-tabular ${
                                disp <= 0 ? 'text-[#9B8E94] line-through' : 'text-[#4E4348]'
                              }`}
                            >
                              {v.etiqueta}
                            </span>
                            <input
                              ref={(el) => {
                                if (el) inputRefs.current.set(code, el);
                                else inputRefs.current.delete(code);
                              }}
                              type="number"
                              min={0}
                              max={disp}
                              disabled={!cliente || disp <= 0}
                              value={qty === 0 ? '' : qty}
                              placeholder="0"
                              aria-label={`${prod.nombre} ${v.etiqueta}`}
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) => {
                                const raw = Math.trunc(Number(e.target.value || 0));
                                onSetQty(code, Math.max(0, Math.min(disp, raw)));
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const nextCode = orderedCodes[curIdx + 1];
                                  if (nextCode) {
                                    const nextEl = inputRefs.current.get(nextCode);
                                    nextEl?.focus();
                                    nextEl?.select();
                                  }
                                }
                              }}
                              className="w-14 h-8 text-center rounded-[10px] bg-[#FFF4F8]/50 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] font-semibold text-[#1B1718] mibi-tabular focus:outline-none disabled:opacity-40"
                            />
                          </div>
                        );
                      })}
                    </div>
                  </td>

                  <td className="py-3.5 px-4 align-middle text-center">
                    {cliente && hasStock ? (
                      <button
                        type="button"
                        onClick={() => onAddCurva(prod)}
                        className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-3 py-1 text-[11px] font-semibold text-[#1B1718] transition-colors"
                      >
                        +2 c/u
                      </button>
                    ) : (
                      <span className="text-[12px] text-[#9B8E94]">—</span>
                    )}
                  </td>

                  <td className="py-3.5 pl-4 align-middle text-right text-[14px] font-semibold text-[#1B1718] mibi-tabular">
                    {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Mobile Lista */}
      <div className="md:hidden divide-y divide-[#F2DCE6] border-t border-[#F2DCE6]">
        {productos.map((prod) => {
          const validImgs = filtrarImagenesValidas(prod.imagenes);
          const thumb = validImgs[0]?.url;
          const variantesActivas = prod.variantes.filter((v) => v.activo);
          const precioCliente = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
          const unidadesProd = variantesActivas.reduce(
            (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
            0
          );
          const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);
          const hasStock = variantesActivas.some((v) => v.stockActual - v.stockReservado > 0);

          return (
            <div
              key={prod.idGrupo}
              className={`py-4 px-2 ${unidadesProd > 0 ? 'bg-[#FCEBF2]/65' : 'bg-[#FFFDFE]'}`}
            >
              <div className="flex gap-3">
                <div className="w-[52px] h-[65px] rounded-[10px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                  {thumb ? (
                    <img src={thumb} alt="" loading="lazy" className="w-full h-full object-cover" />
                  ) : (
                    <span className="mibi-display text-[12px] text-[#76686F]">Mibi</span>
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-baseline justify-between gap-2">
                    <Link
                      href={`/tienda/producto/${prod.slug}`}
                      className="text-[13px] font-semibold text-[#1B1718] line-clamp-1"
                    >
                      {prod.nombre}
                    </Link>
                    <span className="text-[13px] font-semibold text-[#1B1718] mibi-tabular shrink-0">
                      {formatARS(precioCliente)}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#76686F] mibi-tabular mt-0.5">
                    {prod.idGrupo} · {labelRubro(prod.rubro)}
                    {unidadesProd > 0 ? ` · ${formatARS(subtotalProd)}` : ''}
                  </p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  {variantesActivas.map((v) => {
                    const code = v.codigo.toUpperCase();
                    const disp = Math.max(0, v.stockActual - v.stockReservado);
                    const qty = cartQtyMap.get(code) ?? 0;
                    return (
                      <div
                        key={v.codigo}
                        className="inline-flex items-center gap-1.5 text-[12px] mibi-tabular"
                      >
                        <span
                          className={disp <= 0 ? 'text-[#9B8E94] line-through' : 'text-[#4E4348]'}
                        >
                          {v.etiqueta}
                        </span>
                        <button
                          type="button"
                          disabled={!cliente || disp <= 0 || qty <= 0}
                          onClick={() => onSetQty(code, qty - 1)}
                          aria-label={`Restar ${v.etiqueta}`}
                          className="w-7 h-7 rounded-full flex items-center justify-center border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] disabled:text-[#9B8E94]"
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-semibold text-[#1B1718]">{qty}</span>
                        <button
                          type="button"
                          disabled={!cliente || disp <= 0 || qty >= disp}
                          onClick={() => onSetQty(code, Math.min(disp, qty + 1))}
                          aria-label={`Sumar ${v.etiqueta}`}
                          className="w-7 h-7 rounded-full flex items-center justify-center border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] disabled:text-[#9B8E94]"
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
                </div>

                {cliente && hasStock && (
                  <button
                    type="button"
                    onClick={() => onAddCurva(prod)}
                    className="rounded-full bg-[#FCEBF2] px-3 py-1 text-[11px] font-semibold text-[#1B1718]"
                  >
                    +2 c/u
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
