'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatARS, fromCents, toCents } from '@/lib/finanzas';
import {
  calcularPrecioNetoCliente,
  computeCartSummary,
  filtrarImagenesValidas,
  indexCatalogoByCodigo,
  labelRubro,
  prewarmProduct,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO, TiendaConfigRecord } from '@/lib/types';
import { useCart } from './cart-context';
import { HoverDropdown } from './hover-dropdown';

interface PedidoRapidoViewProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
}

export function PedidoRapidoView({
  catalogo,
  cliente,
  config
}: PedidoRapidoViewProps) {
  const router = useRouter();
  const cart = useCart();
  const [codigoSalto, setCodigoSalto] = useState('');
  const [filtroTexto, setFiltroTexto] = useState('');
  const [rubroFiltro, setRubroFiltro] = useState('');
  const [soloConStock, setSoloConStock] = useState(false);
  const [soloCargados, setSoloCargados] = useState(false);
  const [saltoAviso, setSaltoAviso] = useState('');
  const [catsOpen, setCatsOpen] = useState(false);
  const [catsCanLeft, setCatsCanLeft] = useState(false);
  const [catsCanRight, setCatsCanRight] = useState(false);
  const [highlightedGrupoId, setHighlightedGrupoId] = useState('');

  const SCROLL_EPSILON = 2;
  const catsContainerRef = useRef<HTMLDivElement | null>(null);
  const catsTriggerRef = useRef<HTMLButtonElement | null>(null);
  const catsScrollRef = useRef<HTMLDivElement | null>(null);
  const catsTimerRef = useRef<number | null>(null);
  const catsOpenedModeRef = useRef<'hover' | 'click' | null>(null);
  const catsOpenedAtRef = useRef<number>(0);
  const catsEscSuppressedRef = useRef<boolean>(false);

  const inputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const rowRefs = useRef<Map<string, HTMLTableRowElement>>(new Map());
  const mobileRowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const mobileFirstActionRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const highlightTimerRef = useRef<number | null>(null);
  const saltoTimerRef = useRef<number | null>(null);
  const printTimerRef = useRef<number | null>(null);

  const clearCatsTimer = () => {
    if (catsTimerRef.current !== null) {
      window.clearTimeout(catsTimerRef.current);
      catsTimerRef.current = null;
    }
  };

  const openCats = (mode: 'hover' | 'click') => {
    if (mode === 'hover' && catsEscSuppressedRef.current) return;
    catsEscSuppressedRef.current = false;
    clearCatsTimer();
    if (!catsOpen) {
      catsOpenedAtRef.current = Date.now();
    }
    catsOpenedModeRef.current = mode;
    setCatsOpen(true);
  };

  const closeCatsImmediate = (restoreFocus = false) => {
    clearCatsTimer();
    if (restoreFocus) {
      catsEscSuppressedRef.current = true;
    }
    catsOpenedModeRef.current = null;
    setCatsOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => catsTriggerRef.current?.focus());
    }
  };

  const scheduleCatsClose = () => {
    catsEscSuppressedRef.current = false;
    if (catsOpenedModeRef.current !== 'hover') return;
    clearCatsTimer();
    catsTimerRef.current = window.setTimeout(() => {
      catsOpenedModeRef.current = null;
      setCatsOpen(false);
    }, 180);
  };

  const handleCatsTriggerClick = () => {
    catsEscSuppressedRef.current = false;
    if (!catsOpen) {
      openCats('click');
      return;
    }
    if (
      catsOpenedModeRef.current === 'hover' &&
      Date.now() - catsOpenedAtRef.current < 450
    ) {
      clearCatsTimer();
      catsOpenedModeRef.current = 'click';
      return;
    }
    closeCatsImmediate(false);
  };

  const updateCatsBounds = useCallback(() => {
    const el = catsScrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCatsCanLeft(el.scrollLeft > SCROLL_EPSILON);
    setCatsCanRight(maxScroll - el.scrollLeft > SCROLL_EPSILON);
  }, []);

  const scrollCats = (dir: -1 | 1) => {
    const el = catsScrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const delta = Math.max(180, Math.round(el.clientWidth * 0.65));
    const rawTarget = el.scrollLeft + dir * delta;
    const target =
      rawTarget <= SCROLL_EPSILON
        ? 0
        : maxScroll - rawTarget <= SCROLL_EPSILON
          ? maxScroll
          : rawTarget;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  useEffect(
    () => () => {
      clearCatsTimer();
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
        highlightTimerRef.current = null;
      }
      if (saltoTimerRef.current !== null) {
        window.clearTimeout(saltoTimerRef.current);
        saltoTimerRef.current = null;
      }
      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
        printTimerRef.current = null;
      }
    },
    []
  );

  useEffect(() => {
    if (!catsOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      if (catsContainerRef.current && !catsContainerRef.current.contains(ev.target as Node)) {
        closeCatsImmediate(false);
      }
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        closeCatsImmediate(true);
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [catsOpen]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('print') === '1') {
      if (printTimerRef.current !== null) window.clearTimeout(printTimerRef.current);
      printTimerRef.current = window.setTimeout(() => {
        window.print();
        printTimerRef.current = null;
      }, 250);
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

  useEffect(() => {
    if (!catsOpen) {
      setCatsCanLeft(false);
      setCatsCanRight(false);
      return;
    }
    const el = catsScrollRef.current;
    if (!el) return;
    const onBounds = () => updateCatsBounds();
    el.addEventListener('scroll', onBounds, { passive: true });
    window.addEventListener('resize', onBounds, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onBounds);
      ro.observe(el);
    }
    const raf = window.requestAnimationFrame(updateCatsBounds);
    return () => {
      el.removeEventListener('scroll', onBounds);
      window.removeEventListener('resize', onBounds);
      ro?.disconnect();
      window.cancelAnimationFrame(raf);
    };
  }, [catsOpen, rubros.length, updateCatsBounds]);

  const productosFiltrados = useMemo(() => {
    const q = filtroTexto.trim().toLowerCase();
    return catalogo.filter((prod) => {
      if (rubroFiltro && prod.rubro.toUpperCase() !== rubroFiltro) return false;
      const tieneStockActivo = prod.variantes.some(
        (v) => v.activo && Math.max(0, v.stockActual - v.stockReservado) > 0
      );
      if (soloConStock && !tieneStockActivo) return false;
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

    if (saltoTimerRef.current !== null) window.clearTimeout(saltoTimerRef.current);
    saltoTimerRef.current = window.setTimeout(() => {
      saltoTimerRef.current = null;
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;

      setHighlightedGrupoId(matchProd.idGrupo);
      if (highlightTimerRef.current !== null) window.clearTimeout(highlightTimerRef.current);
      highlightTimerRef.current = window.setTimeout(() => {
        setHighlightedGrupoId((prev) => (prev === matchProd.idGrupo ? '' : prev));
        highlightTimerRef.current = null;
      }, 2000);

      if (isMobile) {
        const card = mobileRowRefs.current.get(matchProd.idGrupo);
        card?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        mobileFirstActionRefs.current.get(matchProd.idGrupo)?.focus({ preventScroll: true });
        return;
      }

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
    <div className="bg-[#FFFDFE]">
      {/* Cabecera solo impresión (papel blanco puro) */}
      <div className="mibi-print-only max-w-[1440px] mx-auto px-6 pt-6 pb-4 border-b border-[#111111]">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="mibi-display text-[26px] font-medium text-[#111111]">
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

      {/* Encabezado rubor pastel MIBI */}
      <div className="mibi-no-print bg-[#FCEBF2] border-b border-[#E9C1D3]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 pt-10 pb-6 flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1 className="mibi-display text-[32px] md:text-[42px] font-medium leading-[1.06] tracking-[-0.015em] text-[#1B1718]">
              Pedido rápido
            </h1>
            <p className="mt-2 text-[14px] font-normal text-[#4E4348]">
              Cargá cantidades por talle usando Tab o Enter, o escribí un código exacto para saltar
              directo.
            </p>
          </div>

          <Link
            href="/tienda"
            className="rounded-full bg-[#FFFDFE] hover:bg-[#F4B6CE] border border-[#E9C1D3] px-4 py-2 text-[12px] font-semibold text-[#1B1718] transition-colors self-start md:self-auto"
          >
            Volver a la colección
          </Link>
        </div>
      </div>

      {/* Barra sticky de herramientas */}
      <div className="mibi-no-print sticky top-[60px] z-30 bg-[#FFFDFE] border-b border-[#F2DCE6]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-3 space-y-2.5">
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap lg:flex-nowrap min-w-0 flex-1">
              <form onSubmit={handleSaltoCodigo} className="flex items-center gap-2 w-full sm:w-[240px] shrink-0">
                <input
                  type="text"
                  value={codigoSalto}
                  onChange={(e) => setCodigoSalto(e.target.value)}
                  placeholder="Salto por código exacto + Enter"
                  className="w-full h-9 px-3 rounded-[10px] bg-[#FFF4F8]/60 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] font-normal text-[#1B1718] placeholder:text-[#76686F] mibi-tabular focus:outline-none"
                />
                <button
                  type="submit"
                  className="shrink-0 rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] px-3.5 h-9 text-[12px] font-semibold text-[#1B1718] transition-colors"
                >
                  Ir
                </button>
              </form>

              {/* Categoría compacta que se despliega en horizontal al pasar el cursor */}
              <div
                ref={catsContainerRef}
                onMouseEnter={() => openCats('hover')}
                onMouseLeave={scheduleCatsClose}
                onBlur={(ev) => {
                  if (catsOpen && !catsContainerRef.current?.contains(ev.relatedTarget as Node)) {
                    closeCatsImmediate(false);
                  }
                }}
                className="hidden lg:flex items-center gap-2 min-w-0 flex-1"
              >
                <div className="inline-flex items-center shrink-0">
                  <button
                    ref={catsTriggerRef}
                    type="button"
                    aria-expanded={catsOpen}
                    onClick={handleCatsTriggerClick}
                    className={`rounded-full px-3.5 h-9 text-[12.5px] font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                      rubroFiltro
                        ? 'bg-[#F4B6CE] border-[#F4B6CE] text-[#1B1718]'
                        : 'bg-[#FFF5F9] border-[#E9C1D3] text-[#1B1718] hover:border-[#F4B6CE]'
                    }`}
                  >
                    <span>
                      {rubroFiltro ? `Categoría: ${labelRubro(rubroFiltro)}` : 'Categorías'}
                    </span>
                    <svg
                      className={`w-3.5 h-3.5 transition-transform duration-200 ${
                        catsOpen ? 'rotate-90' : ''
                      }`}
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m9 18 6-6-6-6" />
                    </svg>
                  </button>
                  {rubroFiltro && (
                    <button
                      type="button"
                      onClick={() => setRubroFiltro('')}
                      aria-label="Quitar filtro de categoría"
                      className="ml-1 w-6 h-6 rounded-full hover:bg-[#FCEBF2] text-[12px] text-[#4E4348]"
                    >
                      ×
                    </button>
                  )}
                </div>

                {catsOpen && (
                  <div className="flex items-center min-w-0 flex-1">
                    {catsCanLeft && (
                      <button
                        type="button"
                        aria-label="Desplazar categorías hacia la izquierda"
                        onClick={() => scrollCats(-1)}
                        className="shrink-0 w-7 h-7 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[13px] mr-1"
                      >
                        ‹
                      </button>
                    )}
                    <div
                      ref={catsScrollRef}
                      data-fade-left={catsCanLeft ? 'true' : 'false'}
                      data-fade-right={catsCanRight ? 'true' : 'false'}
                      className="mibi-menu-unfold mibi-edge-mask flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap px-2 min-w-0 flex-1"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setRubroFiltro('');
                          closeCatsImmediate(false);
                        }}
                        className={`rounded-full px-3 py-1 text-[12px] shrink-0 transition-colors ${
                          rubroFiltro === ''
                            ? 'bg-[#F4B6CE] text-[#1B1718] font-semibold'
                            : 'text-[#6E6067] hover:bg-[#FCEBF2] hover:text-[#1B1718]'
                        }`}
                      >
                        Todos
                      </button>
                      {rubros.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => {
                            setRubroFiltro(r);
                            closeCatsImmediate(false);
                          }}
                          className={`rounded-full px-3 py-1 text-[12px] shrink-0 transition-colors ${
                            rubroFiltro === r
                              ? 'bg-[#F4B6CE] text-[#1B1718] font-semibold'
                              : 'text-[#6E6067] hover:bg-[#FCEBF2] hover:text-[#1B1718]'
                          }`}
                        >
                          {labelRubro(r)}
                        </button>
                      ))}
                    </div>
                    {catsCanRight && (
                      <button
                        type="button"
                        aria-label="Desplazar categorías hacia la derecha"
                        onClick={() => scrollCats(1)}
                        className="shrink-0 w-7 h-7 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[13px] ml-1"
                      >
                        ›
                      </button>
                    )}
                  </div>
                )}
              </div>

              <div className="lg:hidden">
                <HoverDropdown
                  variant="pill"
                  align="left"
                  ariaLabel="Categoría"
                  prefix="Rubro"
                  value={rubroFiltro}
                  options={[
                    { value: '', label: 'Todos' },
                    ...rubros.map((r) => ({ value: r, label: labelRubro(r) }))
                  ]}
                  onSelect={setRubroFiltro}
                />
              </div>
            </div>

            <div className="flex items-center gap-3 shrink-0 text-[12px]">
              <input
                type="text"
                value={filtroTexto}
                onChange={(e) => setFiltroTexto(e.target.value)}
                placeholder="Filtrar nombre..."
                className="w-36 h-8 px-2.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[12px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSoloConStock((p) => !p)}
                className={`rounded-full px-3 py-1 font-semibold transition-colors ${
                  soloConStock
                    ? 'bg-[#F4B6CE] text-[#1B1718]'
                    : 'text-[#76686F] hover:bg-[#FCEBF2] hover:text-[#1B1718]'
                }`}
              >
                Con stock
              </button>
              <button
                type="button"
                onClick={() => setSoloCargados((p) => !p)}
                className={`rounded-full px-3 py-1 font-semibold mibi-tabular transition-colors ${
                  soloCargados
                    ? 'bg-[#F4B6CE] text-[#1B1718]'
                    : 'text-[#76686F] hover:bg-[#FCEBF2] hover:text-[#1B1718]'
                }`}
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
          <table className="w-full text-left border-collapse rounded-none">
            <thead>
              <tr className="border-b border-[#E9C1D3] text-[12px] font-semibold text-[#76686F]">
                <th className="py-3 pr-4 font-semibold w-[90px]">Código</th>
                <th className="py-3 px-4 font-semibold">Artículo</th>
                <th className="py-3 px-4 font-semibold w-[130px] text-right">Neto</th>
                <th className="py-3 px-4 font-semibold">Variantes y cantidades</th>
                <th className="py-3 pl-4 font-semibold w-[130px] text-right">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              {productosFiltrados.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-[14px] text-[#4E4348]">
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
                      className={`border-b border-[#F2DCE6] transition-colors ${
                        highlightedGrupoId === prod.idGrupo
                          ? 'bg-[#FCEBF2] ring-1 ring-inset ring-[#F4B6CE]'
                          : unidadesProd > 0
                            ? 'bg-[#FCEBF2]/65'
                            : 'bg-[#FFFDFE]'
                      }`}
                    >
                      <td className="py-3.5 pr-4 align-middle text-[12px] text-[#76686F] mibi-tabular">
                        {prod.idGrupo}
                      </td>

                      <td className="py-3.5 px-4 align-middle">
                        <div className="flex items-center gap-3.5">
                          <div className="mibi-no-print w-[46px] h-[58px] rounded-[12px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                            {filtrarImagenesValidas(prod.imagenes)[0]?.url ? (
                              <img
                                src={filtrarImagenesValidas(prod.imagenes)[0]!.url}
                                alt=""
                                loading="lazy"
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="mibi-display text-[12px] text-[#76686F]">Mibi</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <Link
                              href={`/tienda/producto/${prod.slug}`}
                              onMouseEnter={() =>
                                prewarmProduct(
                                  prod.slug,
                                  filtrarImagenesValidas(prod.imagenes)[0]?.url,
                                  router.prefetch
                                )
                              }
                              className="text-[14px] font-semibold text-[#1B1718] hover:underline underline-offset-4"
                            >
                              {prod.nombre}
                            </Link>
                            <p className="text-[12px] text-[#76686F]">{labelRubro(prod.rubro)}</p>
                          </div>
                        </div>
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
                            const orderIdx = orderedCodes.indexOf(code);

                            return (
                              <div key={v.codigo} className="flex items-center gap-2">
                                <span
                                  className={`text-[12px] mibi-tabular ${
                                    disp <= 0 ? 'text-[#9B8E94] line-through' : 'text-[#4E4348]'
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
                                  className="w-14 h-8 text-center rounded-[10px] bg-[#FFF4F8]/50 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] font-semibold text-[#1B1718] mibi-tabular focus:outline-none disabled:opacity-40"
                                />
                              </div>
                            );
                          })}

                          {tieneStock && (
                            <button
                              type="button"
                              onClick={() => handleAddCurvaRow(prod, 2)}
                              className="mibi-no-print rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-3 py-1 text-[11px] font-semibold text-[#1B1718] transition-colors"
                            >
                              +2 c/u
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 pl-4 align-middle text-right text-[14px] font-semibold text-[#1B1718] mibi-tabular">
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
        <div className="md:hidden divide-y divide-[#F2DCE6] border-t border-[#F2DCE6]">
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
            const primerIdxFocus = variantesActivas.findIndex(
              (v) => Math.max(0, v.stockActual - v.stockReservado) > 0
            );
            return (
              <div
                key={`m_${prod.idGrupo}`}
                ref={(el) => {
                  if (el) mobileRowRefs.current.set(prod.idGrupo, el);
                  else mobileRowRefs.current.delete(prod.idGrupo);
                }}
                className={`py-4 px-2 transition-colors ${
                  highlightedGrupoId === prod.idGrupo
                    ? 'bg-[#FCEBF2] ring-1 ring-inset ring-[#F4B6CE]'
                    : unidadesProd > 0
                      ? 'bg-[#FCEBF2]/65'
                      : 'bg-[#FFFDFE]'
                }`}
              >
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
                </p>
                <div className="mt-3 flex flex-wrap items-center gap-3">
                  {variantesActivas.map((v, vIdx) => {
                    const code = v.codigo.toUpperCase();
                    const disp = Math.max(0, v.stockActual - v.stockReservado);
                    const qty = cartQtyMap.get(code) ?? 0;
                    const attachMobileActionRef =
                      primerIdxFocus === vIdx || (primerIdxFocus === -1 && vIdx === 0);
                    return (
                      <div
                        key={v.codigo}
                        className="inline-flex items-center gap-1.5 text-[12px] mibi-tabular"
                      >
                        <span className={disp <= 0 ? 'text-[#9B8E94] line-through' : 'text-[#4E4348]'}>
                          {v.etiqueta}
                        </span>
                        <button
                          type="button"
                          disabled={disp <= 0 || qty <= 0}
                          onClick={() => cart.setQty(code, qty - 1)}
                          aria-label={`Restar ${v.etiqueta}`}
                          className="w-7 h-7 rounded-full flex items-center justify-center border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] disabled:text-[#9B8E94]"
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-semibold text-[#1B1718]">{qty}</span>
                        <button
                          ref={
                            attachMobileActionRef
                              ? (el) => {
                                  if (el) mobileFirstActionRefs.current.set(prod.idGrupo, el);
                                  else mobileFirstActionRefs.current.delete(prod.idGrupo);
                                }
                              : undefined
                          }
                          type="button"
                          disabled={disp <= 0 || qty >= disp}
                          onClick={() => cart.setQty(code, Math.min(disp, qty + 1))}
                          aria-label={`Sumar ${v.etiqueta}`}
                          className="w-7 h-7 rounded-full flex items-center justify-center border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] disabled:text-[#9B8E94]"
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
          <p className="text-[14px] font-semibold text-[#111111]">
            Total final (Factura A): {formatARS(summary.totalFacturado)}
          </p>
        </div>
      </div>

      {/* Barra inferior sticky */}
      <div className="mibi-no-print sticky bottom-0 z-30 bg-[#FFF4F8] border-t border-[#E9C1D3]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[13px] mibi-tabular">
            <span className="font-semibold text-[#1B1718]">{summary.totalUnidades} u.</span>
            <span className="text-[#4E4348]">Neto {formatARS(summary.baseImponible)}</span>
            <span className="font-semibold text-[#1B1718]">
              Total c/ IVA {formatARS(summary.totalFacturado)}
            </span>
            <span className={cumpleCompraMinima ? 'text-[#14532D] font-semibold' : 'text-[#76686F]'}>
              {cumpleCompraMinima
                ? 'Compra mínima alcanzada'
                : `Faltan ${formatARS(faltanteMinimo)} neto`}
            </span>
          </div>

          <div className="flex items-center gap-4 justify-between sm:justify-end">
            <button
              type="button"
              onClick={() => window.print()}
              className="text-[12px] font-semibold text-[#1B1718] underline underline-offset-4 hover:text-[#4E4348]"
            >
              Imprimir presupuesto
            </button>
            <button
              type="button"
              disabled={summary.totalUnidades <= 0}
              onClick={(e) => cart.openDrawer(e.currentTarget)}
              className="mibi-btn-pink-sweep h-10 px-6 rounded-full text-[13px]"
            >
              <span>Revisar bolsa</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
