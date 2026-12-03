'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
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
  const [soloConStock, setSoloConStock] = useState(false);
  const [soloCargados, setSoloCargados] = useState(false);
  const [saltoAviso, setSaltoAviso] = useState('');

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('print') === '1') {
      window.setTimeout(() => window.print(), 250);
    }
  }, []);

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
      const stockTotal = prod.variantes.reduce(
        (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
        0
      );
      if (soloConStock && stockTotal <= 0) return false;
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
  }, [catalogo, rubroFiltro, soloConStock, soloCargados, filtroTexto, cartQtyMap]);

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
    setSoloConStock(false);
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

  const faltanteMinimo = Math.max(0, config.compraMinimaMontoNeto - summary.baseImponible);
  const cumpleCompraMinima =
    (config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto) &&
    (config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades);

  return (
    <div className="bg-white">
      {/* Cabecera solo impresión (papel blanco puro) */}
      <div className="mibi-print-only max-w-[1440px] mx-auto px-6 pt-6 pb-4 border-b border-[#111111]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="mibi-serif text-[26px] font-normal text-[#111111]">
              Presupuesto Mayorista Mibi
            </h2>
            <p className="text-[12px] text-[#525252]">
              Cliente: {cliente.razonSocial} ({cliente.nombreFantasia}) · CUIT {cliente.cuit}
            </p>
          </div>
          <div className="text-right text-[12px] mibi-tabular text-[#111111]">
            <p>Unidades totales: {summary.totalUnidades}</p>
            <p>Total estimado c/ IVA: {formatARS(summary.totalFacturado)}</p>
          </div>
        </div>
      </div>

      {/* Encabezado limpio */}
      <div className="mibi-no-print max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-6 border-b border-[#E6E6E6] flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <h1 className="mibi-serif text-[30px] md:text-[36px] font-normal leading-[1.06] tracking-[-0.015em] text-[#111111]">
            Pedido rápido
          </h1>
          <p className="mt-2 text-[13px] font-normal text-[#525252]">
            Cargá cantidades por talle usando Tab o Enter, o escribí un código exacto para saltar
            directo.
          </p>
        </div>

        <Link
          href="/tienda"
          className="text-[12px] font-normal text-[#111111] underline underline-offset-4 hover:text-[#525252] self-start md:self-auto"
        >
          Volver a la colección
        </Link>
      </div>

      {/* Barra sticky de herramientas */}
      <div className="mibi-no-print sticky top-14 z-30 bg-white border-b border-[#E6E6E6]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-3 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <form onSubmit={handleSaltoCodigo} className="flex items-center gap-3 w-full lg:w-[320px]">
              <input
                type="text"
                value={codigoSalto}
                onChange={(e) => setCodigoSalto(e.target.value)}
                placeholder="Salto por código exacto + Enter"
                className="w-full h-9 bg-transparent border-b border-[#111111] text-[13px] font-normal text-[#111111] placeholder:text-[#767676] mibi-tabular focus:outline-none"
              />
              <button
                type="submit"
                className="shrink-0 text-[12px] font-normal text-[#111111] underline underline-offset-4 hover:text-[#525252]"
              >
                Ir
              </button>
            </form>

            <div className="flex items-center gap-5 overflow-x-auto no-scrollbar whitespace-nowrap text-[12px] font-normal">
              <button
                type="button"
                onClick={() => setRubroFiltro('')}
                className={
                  rubroFiltro === ''
                    ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                    : 'text-[#767676] hover:text-[#111111]'
                }
              >
                Todos
              </button>
              {rubros.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRubroFiltro(r)}
                  className={
                    rubroFiltro === r
                      ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                      : 'text-[#767676] hover:text-[#111111]'
                  }
                >
                  {labelRubro(r)}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-5 shrink-0 text-[12px] font-normal">
              <input
                type="text"
                value={filtroTexto}
                onChange={(e) => setFiltroTexto(e.target.value)}
                placeholder="Filtrar nombre..."
                className="w-36 h-8 bg-transparent border-b border-[#D4D4D4] focus:border-[#111111] text-[12px] text-[#111111] placeholder:text-[#767676] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSoloConStock((p) => !p)}
                className={
                  soloConStock
                    ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                    : 'text-[#767676] hover:text-[#111111]'
                }
              >
                Con stock
              </button>
              <button
                type="button"
                onClick={() => setSoloCargados((p) => !p)}
                className={
                  soloCargados
                    ? 'text-[#111111] underline underline-offset-[5px] decoration-1 mibi-tabular'
                    : 'text-[#767676] hover:text-[#111111] mibi-tabular'
                }
              >
                Solo cargados ({cart.items.length})
              </button>
            </div>
          </div>

          {saltoAviso && <p className="text-[12px] text-[#991B1B]">{saltoAviso}</p>}
        </div>
      </div>

      {/* Tabla principal */}
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 pb-28">
        {/* Desktop Table */}
        <div className="hidden md:block">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#111111] text-[11px] uppercase tracking-[0.08em] text-[#767676] font-normal">
                <th className="py-3 pr-4 font-normal w-[90px]">Código</th>
                <th className="py-3 px-4 font-normal">Artículo</th>
                <th className="py-3 px-4 font-normal w-[130px] text-right">Neto</th>
                <th className="py-3 px-4 font-normal">Variantes y cantidades</th>
                <th className="py-3 pl-4 font-normal w-[130px] text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[13px] text-[#525252]">
                    No hay artículos que coincidan con los filtros seleccionados.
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
                      className={`border-b border-[#E6E6E6] transition-colors ${
                        unidadesProd > 0 ? 'bg-[#FBF6F8]' : 'bg-white'
                      }`}
                    >
                      <td className="py-3.5 pr-4 align-middle text-[11px] text-[#767676] mibi-tabular">
                        {prod.idGrupo}
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        <div className="flex items-center gap-3.5">
                          <div className="mibi-no-print w-[44px] h-[55px] bg-[#F7F6F4] shrink-0 overflow-hidden flex items-center justify-center">
                            {prod.imagenes[0]?.url ? (
                              <img
                                src={prod.imagenes[0].url}
                                alt=""
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="mibi-serif text-[12px] text-[#767676]">Mibi</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/tienda/producto/${prod.slug}`}
                              className="text-[13px] font-normal text-[#111111] hover:underline underline-offset-4"
                            >
                              {prod.nombre}
                            </Link>
                            <p className="text-[11px] text-[#767676]">{labelRubro(prod.rubro)}</p>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-middle text-right text-[13px] text-[#111111] mibi-tabular">
                        {formatARS(precioCliente)}
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        <div className="flex flex-wrap items-center gap-4">
                          {variantesActivas.map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const qty = cartQtyMap.get(code) ?? 0;
                            const orderIdx = orderedCodes.indexOf(code);

                            return (
                              <div key={v.codigo} className="flex items-center gap-2">
                                <span
                                  className={`text-[11px] mibi-tabular ${
                                    disp <= 0 ? 'text-[#9A9A9A] line-through' : 'text-[#525252]'
                                  }`}
                                >
                                  {v.etiqueta} ({disp})
                                </span>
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
                                  onWheel={(e) => e.currentTarget.blur()}
                                  onChange={(e) => {
                                    const rawNum = Math.trunc(Number(e.target.value || 0));
                                    cart.setQty(code, Math.max(0, Math.min(disp, rawNum)));
                                  }}
                                  onKeyDown={(e) => handleInputKeyDown(e, orderedCodes, orderIdx)}
                                  className="w-14 h-8 text-center bg-transparent border-b border-[#CCCCCC] focus:border-[#111111] text-[13px] font-normal text-[#111111] mibi-tabular focus:outline-none disabled:opacity-40"
                                />
                              </div>
                            );
                          })}

                          {tieneStock && (
                            <button
                              type="button"
                              onClick={() => handleAddCurvaRow(prod, 2)}
                              className="mibi-no-print text-[11px] text-[#525252] hover:text-[#111111] hover:underline underline-offset-4"
                            >
                              +2 c/u
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 pl-4 align-middle text-right text-[13px] text-[#111111] mibi-tabular">
                        {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile Lista sin overflow */}
        <div className="md:hidden divide-y divide-[#E6E6E6] border-t border-[#E6E6E6]">
          {productosFiltrados.map((prod) => {
            const precioCliente = calcularPrecioNetoCliente(
              prod.precioNeto,
              cliente.descuentoPorc
            );
            const variantesActivas = prod.variantes.filter((v) => v.activo);
            const unidadesProd = variantesActivas.reduce(
              (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
              0
            );
            return (
              <div
                key={`m_${prod.idGrupo}`}
                className={`py-4 ${unidadesProd > 0 ? 'bg-[#FBF6F8]' : 'bg-white'}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <Link
                    href={`/tienda/producto/${prod.slug}`}
                    className="text-[13px] font-normal text-[#111111] line-clamp-1"
                  >
                    {prod.nombre}
                  </Link>
                  <span className="text-[12.5px] text-[#111111] mibi-tabular shrink-0">
                    {formatARS(precioCliente)}
                  </span>
                </div>
                <p className="text-[11px] text-[#767676] mibi-tabular mt-0.5">
                  {prod.idGrupo} · {labelRubro(prod.rubro)}
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {variantesActivas.map((v) => {
                    const code = v.codigo.toUpperCase();
                    const disp = Math.max(0, v.stockActual - v.stockReservado);
                    const qty = cartQtyMap.get(code) ?? 0;
                    return (
                      <div
                        key={v.codigo}
                        className="inline-flex items-center gap-1.5 text-[11px] mibi-tabular"
                      >
                        <span className={disp <= 0 ? 'text-[#9A9A9A] line-through' : 'text-[#525252]'}>
                          {v.etiqueta}
                        </span>
                        <button
                          type="button"
                          disabled={disp <= 0 || qty <= 0}
                          onClick={() => cart.setQty(code, qty - 1)}
                          aria-label={`Restar ${v.etiqueta}`}
                          className="w-7 h-7 flex items-center justify-center border border-[#E6E6E6] bg-white text-[#111111] disabled:text-[#9A9A9A]"
                        >
                          −
                        </button>
                        <span className="w-6 text-center text-[#111111]">{qty}</span>
                        <button
                          type="button"
                          disabled={disp <= 0 || qty >= disp}
                          onClick={() => cart.setQty(code, Math.min(disp, qty + 1))}
                          aria-label={`Sumar ${v.etiqueta}`}
                          className="w-7 h-7 flex items-center justify-center border border-[#E6E6E6] bg-white text-[#111111] disabled:text-[#9A9A9A]"
                        >
                          +
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>

        {/* Resumen solo impresión */}
        <div className="mibi-print-only mt-8 border-t border-[#111111] pt-4 text-right text-[12px] space-y-1 mibi-tabular">
          <p>Subtotal neto: {formatARS(summary.subtotalNeto)}</p>
          {summary.descuentoPorc > 0 && (
            <p>
              Bonificación (-{summary.descuentoPorc}%): -{formatARS(summary.montoDescuento)}
            </p>
          )}
          <p>Base imponible: {formatARS(summary.baseImponible)}</p>
          <p>IVA 21%: {formatARS(summary.iva21)}</p>
          <p className="text-[14px] font-medium text-[#111111]">
            Total final (Factura A): {formatARS(summary.totalFacturado)}
          </p>
        </div>
      </div>

      {/* Barra inferior sticky */}
      <div className="mibi-no-print sticky bottom-0 z-30 bg-white border-t border-[#111111]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[12px] mibi-tabular">
            <span className="text-[#111111]">{summary.totalUnidades} u.</span>
            <span className="text-[#525252]">Neto {formatARS(summary.baseImponible)}</span>
            <span className="text-[#111111]">
              Total c/ IVA {formatARS(summary.totalFacturado)}
            </span>
            <span className={cumpleCompraMinima ? 'text-[#14532D]' : 'text-[#767676]'}>
              {cumpleCompraMinima
                ? 'Compra mínima alcanzada'
                : `Faltan ${formatARS(faltanteMinimo)} neto`}
            </span>
          </div>

          <div className="flex items-center gap-5 justify-between sm:justify-end">
            <button
              type="button"
              onClick={() => window.print()}
              className="text-[12px] font-normal text-[#111111] underline underline-offset-4 hover:text-[#525252]"
            >
              Imprimir presupuesto
            </button>
            <button
              type="button"
              disabled={summary.totalUnidades <= 0}
              onClick={(e) => cart.openDrawer(e.currentTarget)}
              className="h-10 px-6 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200 disabled:bg-[#E6E6E6] disabled:text-[#767676]"
            >
              Revisar bolsa
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
