'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { buildTiendaFilterUrl, labelRubro, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';

interface CatalogoGridProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
  compraMinimaMontoNeto: number;
}

type OrdenCatalogo = 'destacados' | 'precio_asc' | 'precio_desc' | 'codigo';
type VistaCatalogoModo = 'catalogo' | 'lista';

const HERO_DIPTYCH = {
  left: {
    src: '/tienda/productos/chaleco-bug-flotacion-retirable-6540-6568-3.webp',
    alt: 'Colección agua y verano Mibi Kids en playa',
    pos: 'object-[50%_54%]'
  },
  right: {
    src: '/tienda/productos/gorras-polyester-con-red-6527-2.webp',
    alt: 'Antiparras y gorras de colección Mibi Kids',
    pos: 'object-[50%_50%]'
  }
} as const;

const RUBROS_ORDEN = [
  'CH',
  'ANTI',
  'MASCA',
  'ZAPA',
  'PAÑA',
  'MOCHI',
  'PONCHOS',
  'TOALLAS',
  'PILUSOS',
  'GORRAS',
  'INFLA',
  'PELELAS',
  'FLOTA',
  'BAG'
];

const calcularPrecioNetoCliente = (precioNeto: number, descuentoPorc: number): number => {
  if (descuentoPorc <= 0) return precioNeto;
  const baseCents = toCents(precioNeto);
  const descCents = multiplyPercentCents(baseCents, descuentoPorc);
  return fromCents(baseCents - descCents);
};

export function CatalogoGrid({
  catalogo,
  cliente,
  compraMinimaMontoNeto: _compraMinimaMontoNeto
}: CatalogoGridProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const cart = useCart();

  const initialRubro = (searchParams.get('rubro') ?? '').toUpperCase();
  const initialOrden = (searchParams.get('orden') ?? 'destacados') as OrdenCatalogo;
  const initialDisponibles = searchParams.get('disponibles') === '1';
  const initialQ = searchParams.get('q') ?? '';

  const [rubroActivo, setRubroActivo] = useState(initialRubro);
  const [orden, setOrden] = useState<OrdenCatalogo>(
    initialOrden === 'precio_asc' || initialOrden === 'precio_desc' || initialOrden === 'codigo'
      ? initialOrden
      : 'destacados'
  );
  const [soloDisponibles, setSoloDisponibles] = useState(initialDisponibles);
  const [busqueda, setBusqueda] = useState(initialQ);
  const [vistaModo, setVistaModo] = useState<VistaCatalogoModo>('catalogo');
  const [curvaFeedbackId, setCurvaFeedbackId] = useState<string>('');
  const [openMobileId, setOpenMobileId] = useState<string | null>(null);
  const [videoPlaying, setVideoPlaying] = useState(false);

  const catalogAnchorRef = useRef<HTMLElement | null>(null);
  const listInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());

  // Atajo silencioso tecla V para alternar Catálogo / Lista cuando foco no está en un input
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);
      if (isInput || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      if (ev.key.toLowerCase() === 'v') {
        ev.preventDefault();
        setVistaModo((prev) => (prev === 'catalogo' ? 'lista' : 'catalogo'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const syncUrlParams = (next: {
    rubro?: string;
    orden?: OrdenCatalogo;
    disponibles?: boolean;
    q?: string;
  }) => {
    router.replace(
      buildTiendaFilterUrl(pathname, {
        rubro: next.rubro ?? rubroActivo,
        orden: next.orden ?? orden,
        disponibles: next.disponibles ?? soloDisponibles,
        q: next.q ?? busqueda
      }),
      { scroll: false }
    );
  };

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of cart.items) {
      map.set(it.codigo.toUpperCase(), it.cantidad);
    }
    return map;
  }, [cart.items]);

  const rubrosDisponibles = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalogo) {
      set.add(p.rubro.toUpperCase());
    }
    return Array.from(set).sort((a, b) => {
      const ia = RUBROS_ORDEN.indexOf(a);
      const ib = RUBROS_ORDEN.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.localeCompare(b);
    });
  }, [catalogo]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const list = catalogo.filter((prod) => {
      if (rubroActivo && prod.rubro.toUpperCase() !== rubroActivo) return false;
      const stockTotal = prod.variantes.reduce(
        (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
        0
      );
      if (soloDisponibles && stockTotal <= 0) return false;
      if (q) {
        const hitBase =
          prod.nombre.toLowerCase().includes(q) ||
          prod.idGrupo.toLowerCase().includes(q) ||
          labelRubro(prod.rubro).toLowerCase().includes(q);
        const hitVar = prod.variantes.some(
          (v) => v.codigo.toLowerCase().includes(q) || v.etiqueta.toLowerCase().includes(q)
        );
        if (!hitBase && !hitVar) return false;
      }
      return true;
    });

    const sorted = [...list];
    if (orden === 'precio_asc') {
      sorted.sort((a, b) => a.precioNeto - b.precioNeto);
    } else if (orden === 'precio_desc') {
      sorted.sort((a, b) => b.precioNeto - a.precioNeto);
    } else if (orden === 'codigo') {
      sorted.sort((a, b) => a.idGrupo.localeCompare(b.idGrupo));
    } else {
      sorted.sort((a, b) => {
        if (a.destacado !== b.destacado) return a.destacado ? -1 : 1;
        return a.ordenVisual - b.ordenVisual || a.idGrupo.localeCompare(b.idGrupo);
      });
    }
    return sorted;
  }, [catalogo, rubroActivo, soloDisponibles, busqueda, orden]);

  const orderedListCodes = useMemo(() => {
    const list: string[] = [];
    for (const p of filtrados) {
      for (const v of p.variantes) {
        if (!v.activo) continue;
        if (v.stockActual - v.stockReservado <= 0) continue;
        list.push(v.codigo.toUpperCase());
      }
    }
    return list;
  }, [filtrados]);

  const descuentoCliente = cliente?.descuentoPorc ?? 0;
  const mostrarDiptico = !rubroActivo && !busqueda.trim();

  const handleQuickAddSingle = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    cart.addItem(codigo, 1, `${prod.nombre} (${etiqueta})`);
  };

  const handleAddCurvaBalanceada = (prod: ProductoTiendaDTO, porVariante = 2) => {
    const entries: CarritoItemEntrada[] = [];
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      if (disp <= 0) continue;
      const current = cartQtyMap.get(v.codigo.toUpperCase()) ?? 0;
      const toAdd = Math.min(porVariante, disp - current);
      if (toAdd > 0) {
        entries.push({ codigo: v.codigo, cantidad: toAdd });
      }
    }
    if (entries.length > 0) {
      cart.addMany(entries, `Curva ${prod.nombre}`);
      setCurvaFeedbackId(prod.idGrupo);
      window.setTimeout(() => {
        setCurvaFeedbackId((prev) => (prev === prod.idGrupo ? '' : prev));
      }, 1200);
    }
  };

  const scrollToCatalogo = () => {
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="bg-white">
      {/* A. Apertura Editorial: Díptico Fotográfico a Sangre Completa */}
      {mostrarDiptico ? (
        <>
          <section className="w-full grid grid-cols-1 md:grid-cols-2 gap-0">
            <div className="h-[56vh] min-h-[380px] max-h-[520px] md:h-[72vh] md:min-h-[500px] md:max-h-[760px] w-full bg-[#F7F6F4] overflow-hidden">
              <img
                src={HERO_DIPTYCH.left.src}
                alt={HERO_DIPTYCH.left.alt}
                className={`w-full h-full object-cover ${HERO_DIPTYCH.left.pos}`}
              />
            </div>
            <div className="hidden md:block md:h-[72vh] md:min-h-[500px] md:max-h-[760px] w-full bg-[#F7F6F4] overflow-hidden">
              <img
                src={HERO_DIPTYCH.right.src}
                alt={HERO_DIPTYCH.right.alt}
                className={`w-full h-full object-cover ${HERO_DIPTYCH.right.pos}`}
              />
            </div>
          </section>

          {/* Franja Editorial bajo el Díptico */}
          <section className="border-b border-[#E6E6E6] bg-white">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-9 md:py-14 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
              <h1 className="mibi-serif text-[36px] md:text-[54px] font-light leading-[0.98] tracking-[-0.02em] text-[#111111]">
                Colección Mayorista <em className="italic font-normal">26/27</em>
              </h1>

              <div className="md:text-right max-w-[460px]">
                <p className="text-[13px] font-normal text-[#525252] leading-[1.5]">
                  Venta directa desde Belgrano, Buenos Aires · Precios netos más IVA
                  {cliente && descuentoCliente > 0 ? ` · Bonificación -${descuentoCliente}% aplicada` : ''}
                </p>
                <div className="mt-4 flex md:justify-end items-center gap-6 text-[12px] font-normal text-[#111111]">
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('catalogo');
                      scrollToCatalogo();
                    }}
                    className="underline underline-offset-[5px] decoration-1 hover:text-[#525252] transition-colors duration-200"
                  >
                    Explorar catálogo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('lista');
                      scrollToCatalogo();
                    }}
                    className="underline underline-offset-[5px] decoration-1 hover:text-[#525252] transition-colors duration-200"
                  >
                    Cargar en modo lista
                  </button>
                </div>
              </div>
            </div>
          </section>
        </>
      ) : (
        <h1 className="sr-only mibi-serif">Colección Mayorista 26/27</h1>
      )}

      {/* B + C/D. Contenedor propio para liberar la barra sticky antes del video y footer */}
      <div className="relative">
        {/* B. Barra Sticky de Filtros y Cambio de Vista */}
        <section
          id="catalogo"
          ref={catalogAnchorRef}
          className="sticky top-14 z-30 bg-white border-b border-[#E6E6E6]"
        >
          {/* Desktop >= 1024px */}
          <div className="hidden lg:flex max-w-[1440px] mx-auto px-6 lg:px-10 h-12 items-center justify-between gap-5">
            <div className="flex items-center gap-3.5 xl:gap-4 overflow-x-auto no-scrollbar whitespace-nowrap">
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                syncUrlParams({ rubro: '' });
              }}
              className={`text-[12px] font-normal transition-colors ${
                rubroActivo === ''
                  ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                  : 'text-[#767676] hover:text-[#111111]'
              }`}
            >
              Todos
            </button>
            {rubrosDisponibles.map((rub) => {
              const active = rubroActivo === rub;
              return (
                <button
                  key={rub}
                  type="button"
                  onClick={() => {
                    setRubroActivo(rub);
                    syncUrlParams({ rubro: rub });
                  }}
                  className={`text-[12px] font-normal transition-colors ${
                    active
                      ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                      : 'text-[#767676] hover:text-[#111111]'
                  }`}
                >
                  {labelRubro(rub)}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-4 xl:gap-5 shrink-0 text-[12px] font-normal">
            <button
              type="button"
              onClick={() => {
                const next = !soloDisponibles;
                setSoloDisponibles(next);
                syncUrlParams({ disponibles: next });
              }}
              className={`transition-colors ${
                soloDisponibles
                  ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                  : 'text-[#767676] hover:text-[#111111]'
              }`}
            >
              Con stock
            </button>

            <select
              value={orden}
              onChange={(e) => {
                const nextOrd = e.target.value as OrdenCatalogo;
                setOrden(nextOrd);
                syncUrlParams({ orden: nextOrd });
              }}
              aria-label="Ordenar prendas"
              className="bg-transparent text-[12px] font-normal text-[#111111] focus:outline-none cursor-pointer"
            >
              <option value="destacados">Destacados</option>
              <option value="precio_asc">Menor precio</option>
              <option value="precio_desc">Mayor precio</option>
              <option value="codigo">Código</option>
            </select>

            <div className="flex items-center gap-2">
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'catalogo'}
                onClick={() => setVistaModo('catalogo')}
                className={
                  vistaModo === 'catalogo'
                    ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                    : 'text-[#767676] hover:text-[#111111]'
                }
              >
                Catálogo
              </button>
              <span aria-hidden="true" className="text-[#D4D4D4]">
                /
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'lista'}
                onClick={() => setVistaModo('lista')}
                className={
                  vistaModo === 'lista'
                    ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                    : 'text-[#767676] hover:text-[#111111]'
                }
              >
                Lista
              </button>
            </div>
          </div>
        </div>

        {/* Mobile < 1024px */}
        <div className="lg:hidden">
          <div className="px-4 h-11 flex items-center gap-5 overflow-x-auto no-scrollbar whitespace-nowrap border-b border-[#F0F0F0]">
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                syncUrlParams({ rubro: '' });
              }}
              className={`text-[12px] font-normal ${
                rubroActivo === ''
                  ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                  : 'text-[#767676]'
              }`}
            >
              Todos
            </button>
            {rubrosDisponibles.map((rub) => {
              const active = rubroActivo === rub;
              return (
                <button
                  key={rub}
                  type="button"
                  onClick={() => {
                    setRubroActivo(rub);
                    syncUrlParams({ rubro: rub });
                  }}
                  className={`text-[12px] font-normal ${
                    active
                      ? 'text-[#111111] underline underline-offset-[6px] decoration-1'
                      : 'text-[#767676]'
                  }`}
                >
                  {labelRubro(rub)}
                </button>
              );
            })}
          </div>

          <div className="px-4 h-10 flex items-center justify-between gap-3 text-[12px] font-normal">
            <button
              type="button"
              onClick={() => {
                const next = !soloDisponibles;
                setSoloDisponibles(next);
                syncUrlParams({ disponibles: next });
              }}
              className={
                soloDisponibles
                  ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                  : 'text-[#767676]'
              }
            >
              Con stock
            </button>

            <select
              value={orden}
              onChange={(e) => {
                const nextOrd = e.target.value as OrdenCatalogo;
                setOrden(nextOrd);
                syncUrlParams({ orden: nextOrd });
              }}
              aria-label="Ordenar prendas"
              className="bg-transparent text-[12px] font-normal text-[#111111] focus:outline-none"
            >
              <option value="destacados">Destacados</option>
              <option value="precio_asc">Menor precio</option>
              <option value="precio_desc">Mayor precio</option>
              <option value="codigo">Código</option>
            </select>

            <div className="flex items-center gap-2">
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'catalogo'}
                onClick={() => setVistaModo('catalogo')}
                className={
                  vistaModo === 'catalogo'
                    ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                    : 'text-[#767676]'
                }
              >
                Catálogo
              </button>
              <span aria-hidden="true" className="text-[#D4D4D4]">
                /
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'lista'}
                onClick={() => setVistaModo('lista')}
                className={
                  vistaModo === 'lista'
                    ? 'text-[#111111] underline underline-offset-[5px] decoration-1'
                    : 'text-[#767676]'
                }
              >
                Lista
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* C / D. Colección Principal: Grilla Editorial o Tabla Lista Inline */}
      <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14">
        {filtrados.length === 0 ? (
          <div className="py-16 text-center space-y-4">
            <p className="text-[13px] text-[#525252]">
              No hay artículos disponibles para los filtros seleccionados.
            </p>
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                setBusqueda('');
                setSoloDisponibles(false);
                syncUrlParams({ rubro: '', q: '', disponibles: false });
              }}
              className="h-11 px-7 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
            >
              Ver toda la colección
            </button>
          </div>
        ) : vistaModo === 'catalogo' ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
            {filtrados.map((prod, idx) => {
              const primaryImg = prod.imagenes[0]?.url;
              const secondaryImg = prod.imagenes[1]?.url;
              const variantesActivas = prod.variantes.filter((v) => v.activo);
              const stockTotal = variantesActivas.reduce(
                (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                0
              );
              const sinStock = stockTotal <= 0;
              const precioFinal = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
              const tieneDescuentoLista =
                prod.precioListaAnterior !== null && prod.precioListaAnterior > prod.precioNeto;
              const codigos = variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;
              const variantesConStock = variantesActivas.filter(
                (v) => v.stockActual - v.stockReservado > 0
              );
              const tallesResumen = sinStock
                ? 'Sin stock'
                : variantesConStock.map((v) => v.etiqueta).join(', ');
              const mobileExpanded = openMobileId === prod.idGrupo;
              const curvaJustAdded = curvaFeedbackId === prod.idGrupo;

              return (
                <article key={prod.idGrupo} className="flex flex-col">
                  {/* Bloque fotográfico 4:5 en estudio #F7F6F4 */}
                  <div className="relative aspect-[4/5] w-full bg-[#F7F6F4] overflow-hidden group">
                    <Link href={`/tienda/producto/${prod.slug}`} className="block w-full h-full">
                      {primaryImg ? (
                        <>
                          <img
                            src={primaryImg}
                            alt={prod.nombre}
                            loading={idx < 8 ? 'eager' : 'lazy'}
                            className="w-full h-full object-cover"
                          />
                          {secondaryImg && (
                            <img
                              src={secondaryImg}
                              alt=""
                              loading="lazy"
                              className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 transition-opacity duration-300 ease-out"
                            />
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <span className="mibi-serif text-[20px] font-normal text-[#767676]">
                            Mibi
                          </span>
                          <span className="mt-1 text-[11px] text-[#9A9A9A] mibi-tabular">
                            {prod.idGrupo}
                          </span>
                        </div>
                      )}
                    </Link>

                    {/* Etiqueta única si Sin stock o descuento real de lista anterior */}
                    {(sinStock || tieneDescuentoLista) && (
                      <span className="absolute top-2.5 left-2.5 bg-white px-2 py-0.5 text-[10px] uppercase tracking-[0.08em] text-[#111111] font-normal pointer-events-none">
                        {sinStock ? 'Sin stock' : 'Precio especial'}
                      </span>
                    )}

                    {/* Franja Quick-Order Desktop en hover/focus */}
                    {cliente && variantesActivas.length > 0 && !sinStock && (
                      <div className="hidden md:flex items-center justify-between gap-2 absolute inset-x-0 bottom-0 bg-white/95 border-t border-[#E6E6E6] px-3 py-2.5 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200">
                        <div className="flex items-center gap-2.5 flex-wrap">
                          {variantesActivas.map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const enBolsa = cartQtyMap.get(code) ?? 0;
                            if (disp <= 0) {
                              return (
                                <span
                                  key={v.codigo}
                                  className="text-[11px] text-[#B3B3B3] line-through cursor-not-allowed mibi-tabular"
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
                                onClick={() => handleQuickAddSingle(prod, code, v.etiqueta)}
                                className="text-[11px] text-[#111111] hover:underline underline-offset-4 disabled:text-[#9A9A9A] disabled:no-underline mibi-tabular"
                              >
                                {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                              </button>
                            );
                          })}
                        </div>

                        <button
                          type="button"
                          onClick={() => handleAddCurvaBalanceada(prod, 2)}
                          className="text-[11px] uppercase tracking-[0.06em] text-[#111111] hover:underline underline-offset-4 shrink-0"
                        >
                          {curvaJustAdded ? 'Sumado' : '+ Curva'}
                        </button>
                      </div>
                    )}

                    {/* Botón táctil móvil en esquina inferior derecha */}
                    {cliente && variantesActivas.length > 0 && !sinStock && (
                      <button
                        type="button"
                        onClick={() =>
                          setOpenMobileId(mobileExpanded ? null : prod.idGrupo)
                        }
                        aria-label="Elegir talles"
                        className="md:hidden absolute right-0 bottom-0 w-9 h-9 bg-white/95 border-t border-l border-[#E6E6E6] text-[#111111] text-[16px] font-light flex items-center justify-center"
                      >
                        {mobileExpanded ? '−' : '+'}
                      </button>
                    )}
                  </div>

                  {/* Bloque de texto debajo de la foto (sin choque en móvil 390px) */}
                  <div className="pt-3">
                    {/* Desktop: título izq + precio der */}
                    <div className="hidden md:flex items-baseline justify-between gap-3">
                      <Link
                        href={`/tienda/producto/${prod.slug}`}
                        className="text-[13px] font-normal text-[#111111] leading-[1.35] truncate hover:underline underline-offset-4"
                      >
                        {prod.nombre}
                      </Link>

                      {cliente ? (
                        <div className="shrink-0 mibi-tabular text-right">
                          {(descuentoCliente > 0 || tieneDescuentoLista) && (
                            <span className="text-[11px] text-[#9A9A9A] line-through mr-1.5">
                              {formatARS(
                                descuentoCliente > 0
                                  ? prod.precioNeto
                                  : (prod.precioListaAnterior ?? prod.precioNeto)
                              )}
                            </span>
                          )}
                          <span className="text-[13px] font-normal text-[#111111]">
                            {formatARS(precioFinal)}
                          </span>
                        </div>
                      ) : (
                        <Link
                          href="/tienda/ingresar"
                          className="shrink-0 text-[12px] text-[#525252] underline underline-offset-4"
                        >
                          Ingresar
                        </Link>
                      )}
                    </div>

                    {/* Mobile (390px): título 1 línea arriba + precio limpio debajo */}
                    <div className="md:hidden">
                      <Link
                        href={`/tienda/producto/${prod.slug}`}
                        className="block text-[12.5px] font-normal leading-[1.35] text-[#111111] line-clamp-1"
                      >
                        {prod.nombre}
                      </Link>
                      {cliente ? (
                        <p className="text-[12.5px] font-normal text-[#111111] mibi-tabular mt-0.5">
                          {formatARS(precioFinal)}
                          {(descuentoCliente > 0 || tieneDescuentoLista) && (
                            <span className="ml-1.5 text-[11px] text-[#9A9A9A] line-through">
                              {formatARS(
                                descuentoCliente > 0
                                  ? prod.precioNeto
                                  : (prod.precioListaAnterior ?? prod.precioNeto)
                              )}
                            </span>
                          )}
                        </p>
                      ) : (
                        <p className="text-[12px] text-[#525252] mt-0.5">
                          <Link href="/tienda/ingresar" className="underline underline-offset-4">
                            Ingresar para ver precios
                          </Link>
                        </p>
                      )}
                    </div>

                    {/* Línea 2: códigos · talles disponibles */}
                    <p className="mt-1 text-[11px] font-normal text-[#767676] mibi-tabular truncate">
                      {codigos} · {tallesResumen}
                    </p>

                    {/* Fila desplegable móvil para carga con el pulgar */}
                    {cliente && mobileExpanded && !sinStock && (
                      <div className="md:hidden mt-2.5 pt-2.5 border-t border-[#E6E6E6] flex flex-wrap items-center gap-2">
                        {variantesActivas.map((v) => {
                          const code = v.codigo.toUpperCase();
                          const disp = Math.max(0, v.stockActual - v.stockReservado);
                          const enBolsa = cartQtyMap.get(code) ?? 0;
                          return (
                            <button
                              key={v.codigo}
                              type="button"
                              disabled={disp <= 0 || enBolsa >= disp}
                              onClick={() => handleQuickAddSingle(prod, code, v.etiqueta)}
                              className="min-h-[36px] px-2.5 border border-[#E6E6E6] bg-white text-[11px] font-normal text-[#111111] mibi-tabular disabled:text-[#9A9A9A]"
                            >
                              {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => handleAddCurvaBalanceada(prod, 2)}
                          className="min-h-[36px] px-2.5 bg-[#111111] text-white text-[11px] font-normal uppercase tracking-[0.06em]"
                        >
                          {curvaJustAdded ? 'Sumado' : '+ Curva'}
                        </button>
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* D. Vista Lista Inline */
          <div>
            {/* Desktop Table */}
            <div className="hidden md:block">
              <table className="w-full border-collapse text-left">
                <thead>
                  <tr className="border-b border-[#111111] text-[11px] uppercase tracking-[0.08em] text-[#767676] font-normal">
                    <th className="py-3 pr-4 font-normal">Artículo</th>
                    <th className="py-3 px-4 font-normal w-[100px]">Código</th>
                    <th className="py-3 px-4 font-normal w-[130px] text-right">Neto</th>
                    <th className="py-3 px-4 font-normal">Cantidades por talle</th>
                    <th className="py-3 px-4 font-normal w-[90px] text-center">Curva</th>
                    <th className="py-3 pl-4 font-normal w-[140px] text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody>
                  {filtrados.map((prod) => {
                    const variantesActivas = prod.variantes.filter((v) => v.activo);
                    const precioCliente = calcularPrecioNetoCliente(
                      prod.precioNeto,
                      descuentoCliente
                    );
                    const unidadesProd = variantesActivas.reduce(
                      (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
                      0
                    );
                    const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);
                    const hasStock = variantesActivas.some(
                      (v) => v.stockActual - v.stockReservado > 0
                    );

                    return (
                      <tr
                        key={prod.idGrupo}
                        className={`border-b border-[#E6E6E6] transition-colors ${
                          unidadesProd > 0 ? 'bg-[#FBF6F8]' : 'bg-white'
                        }`}
                      >
                        <td className="py-3.5 pr-4 align-middle">
                          <div className="flex items-center gap-3.5">
                            <div className="w-[44px] h-[55px] bg-[#F7F6F4] shrink-0 overflow-hidden flex items-center justify-center">
                              {prod.imagenes[0]?.url ? (
                                <img
                                  src={prod.imagenes[0].url}
                                  alt=""
                                  loading="lazy"
                                  className="w-full h-full object-cover"
                                />
                              ) : (
                                <span className="mibi-serif text-[12px] text-[#767676]">
                                  Mibi
                                </span>
                              )}
                            </div>
                            <div className="min-w-0">
                              <Link
                                href={`/tienda/producto/${prod.slug}`}
                                className="text-[13px] font-normal text-[#111111] hover:underline underline-offset-4"
                              >
                                {prod.nombre}
                              </Link>
                              <p className="text-[11px] text-[#767676]">
                                {labelRubro(prod.rubro)}
                              </p>
                            </div>
                          </div>
                        </td>

                        <td className="py-3.5 px-4 align-middle text-[11px] text-[#767676] mibi-tabular">
                          {prod.idGrupo}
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
                              const curIdx = orderedListCodes.indexOf(code);

                              return (
                                <div key={v.codigo} className="inline-flex items-center gap-2">
                                  <span
                                    className={`text-[11px] mibi-tabular ${
                                      disp <= 0 ? 'text-[#9A9A9A] line-through' : 'text-[#525252]'
                                    }`}
                                  >
                                    {v.etiqueta}
                                  </span>
                                  <input
                                    ref={(el) => {
                                      if (el) listInputRefs.current.set(code, el);
                                      else listInputRefs.current.delete(code);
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
                                      cart.setQty(code, Math.max(0, Math.min(disp, raw)));
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        const nextCode = orderedListCodes[curIdx + 1];
                                        if (nextCode) {
                                          const nextEl = listInputRefs.current.get(nextCode);
                                          nextEl?.focus();
                                          nextEl?.select();
                                        }
                                      }
                                    }}
                                    className="w-14 h-8 text-center bg-transparent border-b border-[#CCCCCC] focus:border-[#111111] text-[13px] text-[#111111] mibi-tabular focus:outline-none disabled:opacity-40"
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
                              onClick={() => handleAddCurvaBalanceada(prod, 2)}
                              className="text-[11px] text-[#525252] hover:text-[#111111] hover:underline underline-offset-4"
                            >
                              +2 c/u
                            </button>
                          ) : (
                            <span className="text-[11px] text-[#9A9A9A]">—</span>
                          )}
                        </td>

                        <td className="py-3.5 pl-4 align-middle text-right text-[13px] text-[#111111] mibi-tabular">
                          {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Lista */}
            <div className="md:hidden divide-y divide-[#E6E6E6] border-t border-[#E6E6E6]">
              {filtrados.map((prod) => {
                const variantesActivas = prod.variantes.filter((v) => v.activo);
                const precioCliente = calcularPrecioNetoCliente(
                  prod.precioNeto,
                  descuentoCliente
                );
                const unidadesProd = variantesActivas.reduce(
                  (acc, v) => acc + (cartQtyMap.get(v.codigo.toUpperCase()) ?? 0),
                  0
                );
                const subtotalProd = fromCents(toCents(precioCliente) * unidadesProd);
                const hasStock = variantesActivas.some(
                  (v) => v.stockActual - v.stockReservado > 0
                );

                return (
                  <div
                    key={prod.idGrupo}
                    className={`py-4 ${unidadesProd > 0 ? 'bg-[#FBF6F8]' : 'bg-white'}`}
                  >
                    <div className="flex gap-3">
                      <div className="w-[52px] h-[65px] bg-[#F7F6F4] shrink-0 overflow-hidden flex items-center justify-center">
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

                      <div className="flex-1 min-w-0">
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
                              className="inline-flex items-center gap-1.5 text-[11px] mibi-tabular"
                            >
                              <span className={disp <= 0 ? 'text-[#9A9A9A] line-through' : 'text-[#525252]'}>
                                {v.etiqueta}
                              </span>
                              <button
                                type="button"
                                disabled={!cliente || disp <= 0 || qty <= 0}
                                onClick={() => cart.setQty(code, qty - 1)}
                                aria-label={`Restar ${v.etiqueta}`}
                                className="w-7 h-7 flex items-center justify-center border border-[#E6E6E6] bg-white text-[#111111] disabled:text-[#9A9A9A]"
                              >
                                −
                              </button>
                              <span className="w-6 text-center text-[#111111]">{qty}</span>
                              <button
                                type="button"
                                disabled={!cliente || disp <= 0 || qty >= disp}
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

                      {cliente && hasStock && (
                        <button
                          type="button"
                          onClick={() => handleAddCurvaBalanceada(prod, 2)}
                          className="text-[11px] text-[#111111] underline underline-offset-4"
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
        )}
      </section>
      </div>

      {/* E. Banda de Película de Campaña */}
      <section className="border-t border-[#E6E6E6] bg-white">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-10 py-16 md:py-24">
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 className="mibi-serif text-[26px] md:text-[32px] font-normal text-[#111111]">
              Película de campaña
            </h2>
            <span className="text-[12px] font-normal text-[#767676]">Mibi · Buenos Aires</span>
          </div>

          <div className="relative aspect-video w-full bg-[#F7F6F4] overflow-hidden">
            {videoPlaying ? (
              <iframe
                src="https://www.youtube-nocookie.com/embed/XIZgK3PZcKE?autoplay=1"
                title="Película de campaña Mibi"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                className="w-full h-full border-0"
              />
            ) : (
              <>
                <img
                  src="/tienda/banners/video-mibi-poster.webp"
                  alt="Película de campaña Mibi"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setVideoPlaying(true)}
                    className="bg-white text-[#111111] px-7 py-3.5 text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] transition-colors duration-200"
                  >
                    Reproducir
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
