'use client';

import React, { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Printer, Search, ShoppingBag } from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import {
  computeCartSummary,
  indexCatalogoByCodigo,
  labelRubro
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
      {/* Cabecera solo impresión (blanca limpia) */}
      <div className="mibi-print-only mb-6 pb-4 border-b border-black">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-[20px] font-bold">Presupuesto Mayorista MIBI</h1>
            <p className="text-[12px]">
              Cliente: {cliente.razonSocial} ({cliente.nombreFantasia}) · CUIT {cliente.cuit}
            </p>
          </div>
          <div className="text-right text-[12px] mibi-tabular">
            <p>Unidades totales: {summary.totalUnidades}</p>
            <p>Total estimado c/ IVA: {formatARS(summary.totalFacturado)}</p>
          </div>
        </div>
      </div>

      {/* Cabecera interactiva */}
      <div className="mibi-no-print flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-6 border-b border-[rgba(234,176,200,0.3)]">
        <div className="space-y-1.5">
          <p className="mibi-eyebrow text-[#EAB0C8]">Carga Veloz B2B · Planilla por Código</p>
          <h1 className="text-[24px] sm:text-[28px] font-bold mibi-display-title text-[#18181B]">
            Pedido Rápido Mayorista
          </h1>
          <p className="text-[13px] text-[#52525B]">
            Cargá cantidades directamente por artículo y talle usando Tab o Enter. Los cambios se
            guardan automáticamente en tu bolsa.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => window.print()}
            className="mibi-btn-secondary h-10 min-h-[40px] px-4 text-[12px]"
          >
            <Printer className="w-3.5 h-3.5" />
            <span>Imprimir presupuesto</span>
          </button>
          <Link
            href="/tienda"
            className="mibi-btn-secondary h-10 min-h-[40px] px-4 text-[12px]"
          >
            Ver con fotos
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
            className="mibi-input h-10 min-h-[40px] py-1.5 text-[13px] mibi-tabular rounded-full"
          />
          <button
            type="submit"
            className="px-5 h-10 bg-[#EAB0C8] hover:bg-[#DF9AB8] text-white text-[12px] font-bold rounded-full shrink-0 transition-colors active:scale-[0.96]"
          >
            Ir
          </button>
        </form>

        <div className="lg:col-span-8 flex flex-wrap items-center gap-2.5 lg:justify-end">
          <div className="relative w-full sm:w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-4 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filtroTexto}
              onChange={(e) => setFiltroTexto(e.target.value)}
              placeholder="Filtrar nombre o código..."
              className="mibi-input h-10 min-h-[40px] pl-10 pr-4 py-1.5 text-[13px] rounded-full"
            />
          </div>

          <select
            value={rubroFiltro}
            onChange={(e) => setRubroFiltro(e.target.value)}
            aria-label="Filtrar por rubro"
            className="h-10 px-4 rounded-full bg-[#FDF5F8] text-[12px] font-semibold text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#EAB0C8]/50"
          >
            <option value="">Todos los rubros</option>
            {rubros.map((r) => (
              <option key={r} value={r}>
                {labelRubro(r)}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-[#18181B] px-4 py-2 rounded-full bg-[#FDF5F8] cursor-pointer">
            <input
              type="checkbox"
              checked={soloCargados}
              onChange={(e) => setSoloCargados(e.target.checked)}
              className="w-4 h-4 accent-[#EAB0C8]"
            />
            <span>Solo cargados ({cart.items.length})</span>
          </label>
        </div>

        {saltoAviso && (
          <p className="lg:col-span-12 text-[12px] text-[#B91C1C]">{saltoAviso}</p>
        )}
      </div>

      {/* Tabla fluida */}
      <div className="mt-2 rounded-[24px] overflow-x-auto bg-white shadow-[0_12px_32px_-16px_rgba(234,176,200,0.45)]">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="bg-[#FDF5F8] text-[11px] uppercase tracking-[0.06em] text-[#52525B]">
              <th className="py-3.5 px-4 font-semibold w-[96px]">Código</th>
              <th className="py-3.5 px-4 font-semibold">Artículo</th>
              <th className="py-3.5 px-4 font-semibold w-[130px] text-right">Precio neto</th>
              <th className="py-3.5 px-4 font-semibold">Variantes y cantidades</th>
              <th className="py-3.5 px-4 font-semibold w-[130px] text-right">Subtotal</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[rgba(234,176,200,0.22)]">
            {productosFiltrados.length === 0 ? (
              <tr>
                <td colSpan={5} className="py-10 text-center text-[13px] text-[#71717A]">
                  No hay artículos que coincidan con los filtros seleccionados.
                </td>
              </tr>
            ) : (
              productosFiltrados.map((prod) => {
                const precioCliente = calcularPrecioNetoCliente(
                  prod.precioNeto,
                  cliente.descuentoPorc
                );
                const unidadesProd = prod.variantes.reduce(
                  (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
                  0
                );
                const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);

                return (
                  <tr
                    key={prod.idGrupo}
                    ref={(el) => {
                      if (el) rowRefs.current.set(prod.idGrupo, el);
                      else rowRefs.current.delete(prod.idGrupo);
                    }}
                    className={`transition-colors ${
                      unidadesProd > 0
                        ? 'bg-[#FDF5F8] border-l-4 border-l-[#EAB0C8]'
                        : 'bg-white hover:bg-[#FDF5F8]/50'
                    }`}
                  >
                    <td className="py-3.5 px-4 align-top text-[13px] font-bold text-[#18181B] mibi-tabular">
                      {prod.idGrupo}
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <div className="flex items-start gap-3">
                        <div className="mibi-no-print w-10 h-12 rounded-xl bg-[#FDF5F8] shrink-0 overflow-hidden hidden sm:flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[9px] text-[#71717A] mibi-tabular">
                              {prod.idGrupo}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <Link
                            href={`/tienda/producto/${prod.slug}`}
                            className="text-[13px] font-semibold text-[#18181B] hover:underline underline-offset-4"
                          >
                            {prod.nombre}
                          </Link>
                          <p className="text-[11px] font-medium text-[#71717A]">
                            {labelRubro(prod.rubro)}
                          </p>
                        </div>
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top text-right mibi-tabular">
                      <span className="text-[13px] font-bold text-[#18181B]">
                        {formatARS(precioCliente)}
                      </span>
                      <p className="text-[10px] text-[#71717A]">+ IVA</p>
                    </td>

                    <td className="py-3.5 px-4 align-top">
                      <div className="flex flex-wrap gap-2">
                        {prod.variantes
                          .filter((v) => v.activo)
                          .map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const qty = cartQtyMap.get(code) ?? 0;
                            const orderIdx = orderedCodes.indexOf(code);

                            return (
                              <div
                                key={v.codigo}
                                className={`flex items-center rounded-2xl px-2.5 py-1.5 gap-2 transition-colors ${
                                  disp <= 0
                                    ? 'bg-[#FDF5F8] opacity-55'
                                    : qty > 0
                                      ? 'bg-[#F7DCE7] ring-1 ring-[#EAB0C8]'
                                      : 'bg-[#FDF5F8]'
                                }`}
                              >
                                <div className="text-[11px] leading-tight">
                                  <span className="font-semibold text-[#18181B] block">
                                    {v.etiqueta}
                                  </span>
                                  <span
                                    className={`mibi-tabular ${
                                      disp <= 0 ? 'text-[#B91C1C]' : 'text-[#71717A]'
                                    }`}
                                  >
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
                                  className="w-12 h-8 text-center text-[13px] font-bold text-[#18181B] rounded-xl border border-[rgba(234,176,200,0.45)] focus:border-[#EAB0C8] focus:outline-none mibi-tabular bg-white"
                                />
                              </div>
                            );
                          })}
                      </div>
                    </td>

                    <td className="py-3.5 px-4 align-top text-right mibi-tabular">
                      <span
                        className={`text-[13px] font-bold ${
                          unidadesProd > 0 ? 'text-[#18181B]' : 'text-[#71717A]'
                        }`}
                      >
                        {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                      </span>
                      {unidadesProd > 0 && (
                        <p className="text-[11px] text-[#71717A]">{unidadesProd} u.</p>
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
      <div className="mibi-print-only mt-6 border-t border-black pt-4 text-right text-[13px] space-y-1 mibi-tabular">
        <p>Subtotal neto: {formatARS(summary.subtotalNeto)}</p>
        {summary.descuentoPorc > 0 && (
          <p>Descuento (-{summary.descuentoPorc}%): -{formatARS(summary.montoDescuento)}</p>
        )}
        <p>IVA 21%: {formatARS(summary.iva21)}</p>
        <p className="text-[15px] font-bold">Total final: {formatARS(summary.totalFacturado)}</p>
      </div>

      {/* Barra inferior fija */}
      <div className="mibi-no-print fixed bottom-0 left-0 right-0 z-20 bg-white/95 backdrop-blur-md border-t border-[rgba(234,176,200,0.3)]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-[13px]">
            <div>
              <span className="text-[#71717A]">Total cargado: </span>
              <strong className="text-[#18181B] mibi-tabular">{summary.totalUnidades} u.</strong>
            </div>
            <div>
              <span className="text-[#71717A]">Neto: </span>
              <strong className="text-[#18181B] mibi-tabular">
                {formatARS(summary.baseImponible)}
              </strong>
            </div>
            <div>
              <span className="text-[#71717A]">Total c/ IVA: </span>
              <strong className="text-[#18181B] mibi-tabular">
                {formatARS(summary.totalFacturado)}
              </strong>
            </div>
            <div className="hidden md:flex items-center gap-2">
              <div className="w-28 h-2.5 bg-[#F7DCE7] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width] duration-300 ${
                    minPct >= 100 ? 'bg-[#15803D]' : 'bg-[#EAB0C8]'
                  }`}
                  style={{ width: `${minPct}%` }}
                />
              </div>
              <span className="text-[11px] font-bold text-[#18181B] mibi-tabular">
                Mínimo {minPct}%
              </span>
            </div>
          </div>

          <button
            type="button"
            disabled={summary.totalUnidades <= 0}
            onClick={(e) => cart.openDrawer(e.currentTarget)}
            className="mibi-btn-primary"
          >
            <ShoppingBag className="w-4 h-4" />
            <span>Revisar carrito y pagar ({summary.totalUnidades} u.)</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
