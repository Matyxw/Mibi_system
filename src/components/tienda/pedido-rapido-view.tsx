'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Printer, Search, ShoppingBag } from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import {
  computeCartSummary,
  indexCatalogoByCodigo,
  labelRubro,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO, TiendaConfigRecord } from '@/lib/types';
import { useCart } from './cart-context';

interface PedidoRapidViewProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
}

const calcularPrecioNetoCliente = (precioNeto: number, descuentoPorc: number): number => {
  if (descuentoPorc <= 0) return precioNeto;
  const baseCents = toCents(precioNeto);
  const descCents = multiplyPercentCents(baseCents, descuentoPorc);
  return fromCents(baseCents - descCents);
};

export function PedidoRapidoView({
  catalogo,
  cliente,
  config
}: PedidoRapidViewProps) {
  const cart = useCart();
  const [codigoSalto, setCodigoSalto] = useState('');
  const [filtroTexto, setFiltroTexto] = useState('');
  const [rubroFiltro, setRubroFiltro] = useState('');
  const [soloCargados, setSoloCargados] = useState(false);
  const [saltoAviso, setSaltoAviso] = useState('');

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of cart.items) {
      map.set(it.codigo.toUpperCase(), it.cantidad);
    }
    return map;
  }, [cart.items]);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, cliente.descuentoPorc),
    [cart.items, catalogoIndex, cliente.descuentoPorc]
  );

  const rubros = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalogo) set.add(p.rubro.toUpperCase());
    return Array.from(set).sort();
  }, [catalogo]);

  const productosFiltrados = useMemo(() => {
    const q = filtroTexto.trim().toLowerCase();
    return catalogo.filter((prod) => {
      if (rubroFiltro && prod.rubro.toUpperCase() !== rubroFiltro) return false;
      const tieneCargado = prod.variantes.some(
        (v) => (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0) > 0
      );
      if (soloCargados && !tieneCargado) return false;
      if (q) {
        const hitBase =
          prod.nombre.toLowerCase().includes(q) || prod.idGrupo.toLowerCase().includes(q);
        const hitVar = prod.variantes.some(
          (v) => v.codigo.toLowerCase().includes(q) || v.etiqueta.toLowerCase().includes(q)
        );
        if (!hitBase && !hitVar) return false;
      }
      return true;
    });
  }, [catalogo, rubroFiltro, soloCargados, filtroTexto, cartQtyMap]);

  const handleSaltoCodigo = (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    const target = codigoSalto.trim().toUpperCase();
    if (!target) return;

    const matchProd = catalogo.find(
      (p) =>
        p.idGrupo.toUpperCase() === target ||
        p.variantes.some((v) => v.codigo.toUpperCase() === target)
    );
    if (!matchProd) {
      setSaltoAviso(`No encontramos el código "${target}".`);
      return;
    }

    setSaltoAviso('');
    setRubroFiltro('');
    setFiltroTexto('');
    setSoloCargados(false);

    window.setTimeout(() => {
      const firstActiveVar =
        matchProd.variantes.find(
          (v) =>
            v.codigo.toUpperCase() === target && v.activo && v.stockActual - v.stockReservado > 0
        ) ??
        matchProd.variantes.find((v) => v.activo && v.stockActual - v.stockReservado > 0) ??
        matchProd.variantes[0];

      if (firstActiveVar) {
        const row = rowRefs.current.get(matchProd.idGrupo);
        row?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        const input = inputRefs.current.get(firstActiveVar.codigo.toUpperCase());
        input?.focus();
        input?.select();
      }
    }, 30);
  };

  const handleInputKeyDown = (
    ev: React.KeyboardEvent<HTMLInputElement>,
    codesList: string[],
    currentIdx: number
  ) => {
    if (ev.key === 'Enter') {
      ev.preventDefault();
      const nextCode = codesList[currentIdx + 1];
      if (nextCode) {
        const nextEl = inputRefs.current.get(nextCode);
        nextEl?.focus();
        nextEl?.select();
      }
    }
  };

  const handleAddCurvaRow = (prod: ProductoTiendaDTO, porVariante = 2) => {
    const entries: CarritoItemEntrada[] = [];
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      const current = cartQtyMap.get(v.codigo.toUpperCase()) ?? 0;
      const toAdd = Math.min(porVariante, disp - current);
      if (toAdd > 0) {
        entries.push({ codigo: v.codigo, cantidad: toAdd });
      }
    }
    if (entries.length > 0) {
      cart.addMany(entries, prod.nombre);
    }
  };

  const orderedCodes = useMemo(() => {
    const list: string[] = [];
    for (const p of productosFiltrados) {
      for (const v of p.variantes) {
        if (!v.activo) continue;
        if (v.stockActual - v.stockReservado <= 0) continue;
        list.push(v.codigo.toUpperCase());
      }
    }
    return list;
  }, [productosFiltrados]);

  const minPct =
    config.compraMinimaMontoNeto <= 0
      ? 100
      : Math.min(100, Math.round((summary.baseImponible / config.compraMinimaMontoNeto) * 100));

  return (
    <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8 pb-28">
      {/* Cabecera solo impresión (papel blanco puro) */}
      <div className="mibi-print-only mb-6 pb-4 border-b border-black">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[20px] font-bold">Presupuesto Mayorista MIBI</h1>
            <p className="text-[12px]">
              Cliente: {cliente.razonSocial} ({cliente.nombreFantasia}) · CUIT {cliente.cuit}
            </p>
          </div>
          <div className="text-right text-[12px] sr-mono">
            <p>Unidades totales: {summary.totalUnidades}</p>
            <p>Total estimado c/ IVA: {formatARS(summary.totalFacturado)}</p>
          </div>
        </div>
      </div>

      {/* Cabecera interactiva */}
      <div className="mibi-no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[#EAE7E3]">
        <div className="space-y-1.5">
          <p className="sr-eyebrow text-[#46464D]">Carga Veloz B2B · Line Sheet por Código</p>
          <h1 className="text-[24px] sm:text-[28px] font-medium sr-display-title text-[#111113]">
            Planilla Line Sheet Mayorista
          </h1>
          <p className="text-[13px] text-[#46464D]">
            Ingresá cantidades por código y talle usando Tab o Enter. Los cambios se sincronizan en
            vivo con tu Order Sheet.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="sr-btn-outline h-10 min-h-[40px] px-4 text-[12px]"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir presupuesto</span>
          </button>
          <Link
            href="/tienda"
            className="sr-btn-pink h-10 min-h-[40px] px-4 text-[12px]"
          >
            Ver en Showroom
          </Link>
        </div>
      </div>

      {/* Barra salto por código + filtros */}
      <div className="mibi-no-print py-4 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
        <form onSubmit={handleSaltoCodigo} className="lg:col-span-4 flex gap-2">
          <input
            type="text"
            value={codigoSalto}
            onChange={(e) => setCodigoSalto(e.target.value)}
            placeholder="Salto por código exacto (ej. 6504) + Enter"
            className="sr-input sr-mono h-10 min-h-[40px] py-1.5 text-[12px]"
          />
          <button
            type="submit"
            className="px-5 h-10 bg-[#F4B6CE] hover:bg-[#ECA2BF] text-[#111113] border border-[#111113] text-[12px] font-semibold rounded-[3px] shrink-0 transition-colors"
          >
            Ir
          </button>
        </form>

        <div className="lg:col-span-8 flex flex-wrap items-center gap-2.5 lg:justify-end">
          <div className="relative w-full sm:w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#6E6E77] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filtroTexto}
              onChange={(e) => setFiltroTexto(e.target.value)}
              placeholder="Filtrar prenda o código..."
              className="sr-input h-10 min-h-[40px] pl-9 pr-4 py-1.5 text-[12px]"
            />
          </div>

          <select
            value={rubroFiltro}
            onChange={(e) => setRubroFiltro(e.target.value)}
            aria-label="Filtrar por rubro"
            className="h-10 px-3.5 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] text-[12px] font-semibold text-[#111113] focus:outline-none focus:border-[#111113]"
          >
            <option value="">Todos los rubros</option>
            {rubros.map((r) => (
              <option key={r} value={r}>
                {labelRubro(r)}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-[#111113] px-3.5 py-2 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] cursor-pointer">
            <input
              type="checkbox"
              checked={soloCargados}
              onChange={(e) => setSoloCargados(e.target.checked)}
              className="w-4 h-4 accent-[#111113]"
            />
            <span>Solo cargados ({cart.items.length})</span>
          </label>
        </div>

        {saltoAviso && (
          <p className="lg:col-span-12 text-[12px] text-[#991B1B]">{saltoAviso}</p>
        )}
      </div>

      {/* Tabla suiza Line Sheet */}
      <div className="mt-2 rounded-[4px] border border-[#EAE7E3] overflow-x-auto bg-white">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#FBF9F7] border-b border-[#EAE7E3] sr-mono text-[11px] uppercase tracking-[0.06em] text-[#46464D]">
              <th className="py-3 px-4 font-semibold w-[90px]">Código</th>
              <th className="py-3 px-4 font-semibold">Prenda</th>
              <th className="py-3 px-4 font-semibold w-[130px] text-right">Precio neto</th>
              <th className="py-3 px-4 font-semibold">Variantes y cantidades</th>
              <th className="py-3 px-4 font-semibold w-[130px] text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#EAE7E3]">
            {productosFiltrados.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-[13px] text-[#6E6E77]">
                  No hay prendas que coincidan con los filtros seleccionados.
                </td>
              </tr>
            ) : (
              productosFiltrados.map((prod) => {
                const precioCliente = calcularPrecioNetoCliente(
                  prod.precioNeto,
                  cliente.descuentoPorc
                );
                const variantesActivas = prod.variantes.filter((v) => v.activo);
                const unidadesProd = variantesActivas.reduce(
                  (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
                  0
                );
                const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);
                const tieneStock = variantesActivas.some(
                  (v) => v.stockActual - v.stockReservado > 0
                );

                return (
                  <tr
                    key={prod.idGrupo}
                    ref={(el) => {
                      if (el) rowRefs.current.set(prod.idGrupo, el);
                      else rowRefs.current.delete(prod.idGrupo);
                    }}
                    className={`transition-colors ${
                      unidadesProd > 0
                        ? 'bg-[#FDF2F7] border-l-[3px] border-l-[#F4B6CE]'
                        : 'bg-white hover:bg-[#FBF9F7]'
                    }`}
                  >
                    <td className="py-3.5 px-4 align-middle sr-mono text-[12px] font-semibold text-[#111113]">
                      {prod.idGrupo}
                    </td>

                    <td className="py-3.5 px-4 align-middle">
                      <div className="flex items-center gap-3">
                        <div className="mibi-no-print w-12 h-[60px] rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] shrink-0 overflow-hidden hidden sm:flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="sr-mono text-[9px] text-[#6E6E77]">
                              {prod.idGrupo}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/tienda/producto/${prod.slug}`}
                            className="text-[13px] font-medium text-[#111113] hover:underline underline-offset-4"
                          >
                            {prod.nombre}
                          </Link>
                          <p className="sr-mono text-[10px] text-[#6E6E77]">
                            {labelRubro(prod.rubro)}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-middle text-right sr-mono">
                      <span className="text-[13px] font-semibold text-[#111113]">
                        {formatARS(precioCliente)}
                      </span>
                      <p className="text-[10px] text-[#6E6E77]">+ IVA</p>
                    </td>

                    <td className="py-3.5 px-4 align-middle">
                      <div className="flex flex-wrap items-center gap-2">
                        {variantesActivas.map((v) => {
                          const code = v.codigo.toUpperCase();
                          const disp = Math.max(0, v.stockActual - v.stockReservado);
                          const qty = cartQtyMap.get(code) ?? 0;
                          const orderIdx = orderedCodes.indexOf(code);

                          return (
                            <div
                              key={v.codigo}
                              className={`flex items-center rounded-[3px] border px-2.5 py-1.5 gap-2 transition-colors ${
                                disp <= 0
                                  ? 'border-[#EAE7E3] bg-[#FBF9F7] opacity-50'
                                  : qty > 0
                                    ? 'border-[#111113] bg-white'
                                    : 'border-[#EAE7E3] bg-[#FBF9F7]'
                              }`}
                            >
                              <div className="sr-mono text-[11px] leading-tight">
                                <span className="font-semibold text-[#111113] block">
                                  {v.etiqueta}
                                </span>
                                <span className={disp <= 0 ? 'text-[#991B1B]' : 'text-[#6E6E77]'}>
                                  {disp <= 0 ? 'Sin stock' : `Disp: ${disp}`}
                                </span>
                              </div>
                              <input
                                ref={(el) => {
                                  if (el) inputRefs.current.set(code, el);
                                  else inputRefs.current.delete(code);
                                }}
                                type="number"
                                min={0}
                                max={disp}
                                disabled={disp <= 0}
                                value={qty === 0 ? '' : qty}
                                placeholder="0"
                                aria-label={`${prod.nombre} ${v.etiqueta}`}
                                onChange={(e) => {
                                  const rawNum = Math.trunc(Number(e.target.value || 0));
                                  const clamped = Math.max(0, Math.min(disp, rawNum));
                                  cart.setQty(code, clamped);
                                }}
                                onKeyDown={(e) => handleInputKeyDown(e, orderedCodes, orderIdx)}
                                className="sr-mono w-12 h-8 text-center text-[13px] font-semibold text-[#111113] rounded-[3px] border border-[#EAE7E3] focus:border-[#111113] focus:outline-none bg-white"
                              />
                            </div>
                          );
                        })}

                        {tieneStock && (
                          <button
                            type="button"
                            onClick={() => handleAddCurvaRow(prod, 2)}
                            className="mibi-no-print h-8 px-2.5 rounded-[3px] bg-[#F4B6CE] hover:bg-[#ECA2BF] text-[#111113] sr-mono text-[11px] font-semibold transition-colors"
                          >
                            +2 c/u
                          </button>
                        )}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-middle text-right sr-mono">
                      <span
                        className={`text-[13px] font-semibold ${
                          unidadesProd > 0 ? 'text-[#111113]' : 'text-[#6E6E77]'
                        }`}
                      >
                        {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                      </span>
                      {unidadesProd > 0 && (
                        <p className="text-[11px] text-[#46464D]">{unidadesProd} u.</p>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Resumen solo impresión */}
      <div className="mibi-print-only mt-6 border-t border-black pt-4 text-right text-[13px] space-y-1 sr-mono">
        <p>Subtotal neto: {formatARS(summary.subtotalNeto)}</p>
        {summary.descuentoPorc > 0 && (
          <p>Descuento (-{summary.descuentoPorc}%): -{formatARS(summary.montoDescuento)}</p>
        )}
        <p>Base imponible: {formatARS(summary.baseImponible)}</p>
        <p>IVA 21%: {formatARS(summary.iva21)}</p>
        <p className="text-[15px] font-bold">Total final: {formatARS(summary.totalFacturado)}</p>
      </div>

      {/* Barra inferior fija */}
      <div className="mibi-no-print fixed bottom-0 left-0 right-0 z-20 bg-white/[0.96] backdrop-blur-md border-t border-[#EAE7E3]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 sr-mono text-[12px]">
            <div>
              <span className="text-[#6E6E77]">Total: </span>
              <strong className="text-[#111113]">{summary.totalUnidades} u.</strong>
            </div>
            <div>
              <span className="text-[#6E6E77]">Neto: </span>
              <strong className="text-[#111113]">{formatARS(summary.baseImponible)}</strong>
            </div>
            <div>
              <span className="text-[#6E6E77]">Total c/ IVA: </span>
              <strong className="text-[#111113]">{formatARS(summary.totalFacturado)}</strong>
            </div>
            <div className="hidden md:flex items-center gap-2">
              <div className="w-28 h-2 bg-[#EAE7E3] overflow-hidden">
                <div
                  className={`h-full transition-[width] duration-300 ${
                    minPct >= 100 ? 'bg-[#14532D]' : 'bg-[#F4B6CE]'
                  }`}
                  style={{ width: `${minPct}%` }}
                />
              </div>
              <span className="text-[11px] font-semibold text-[#111113]">
                MOQ {minPct}%
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={summary.totalUnidades <= 0}
            onClick={(e) => cart.openDrawer(e.currentTarget)}
            className="sr-btn-ink"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Abrir Order Sheet ({summary.totalUnidades} u.)</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
