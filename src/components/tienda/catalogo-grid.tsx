'use client';

import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import {
  buildTiendaFilterUrl,
  labelRubro,
  prewarmProduct,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import {
  obtenerContextoTalleTarjeta,
  obtenerMundosDestacados,
  type MundoCatalogoResumen
} from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { useReveal } from './use-reveal';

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
    alt: 'Chaleco Bug de flotación retirable Mibi frente al mar',
    pos: 'object-[50%_54%]'
  },
  right: {
    src: '/tienda/productos/gorras-polyester-con-red-6527-2.webp',
    alt: 'Antiparras y gorras de colección verano Mibi',
    pos: 'object-[50%_50%]'
  }
} as const;

const WORLD_FEATURE_IMAGE =
  '/tienda/productos/chaleco-margarita-flotacion-retirable-6541-6569-3.webp';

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

function EditorialProductCard({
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
      {/* Bloque fotográfico 4:5 en arena suave #FAF6F0 */}
      <div className="relative aspect-[4/5] w-full rounded-[4px] bg-[#FAF6F0] overflow-hidden group">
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
              <span className="mibi-serif text-[20px] font-normal text-[#787073]">Mibi</span>
              <span className="mt-1 text-[11px] text-[#9E9599] mibi-tabular">{prod.idGrupo}</span>
            </div>
          )}
        </Link>

        {/* Etiqueta única cuando corresponde (Nuevo, -X% real o Sin stock) */}
        {cornerBadge && (
          <span
            className={`absolute top-2.5 left-2.5 rounded-[4px] px-2 py-0.5 text-[10px] uppercase tracking-[0.07em] font-normal pointer-events-none ${
              cornerBadge.pink
                ? 'bg-[#F4B6CE] text-[#1B1718]'
                : 'bg-[#FAF6F0]/95 text-[#544D50]'
            }`}
          >
            {cornerBadge.label}
          </span>
        )}

        {/* Franja Quick-Order Desktop deslizando desde borde inferior */}
        {cliente && variantesActivas.length > 0 && !sinStock && (
          <div className="hidden md:flex items-center justify-between gap-2 absolute inset-x-0 bottom-0 bg-[#FFFEFC]/95 border-t border-[#EBE4DD] px-3 py-2.5 translate-y-full opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-within:translate-y-0 focus-within:opacity-100 transition-[transform,opacity] duration-[280ms] ease-[var(--ease-editorial)]">
            <div className="flex items-center gap-2.5 flex-wrap">
              {variantesActivas.map((v) => {
                const code = v.codigo.toUpperCase();
                const disp = Math.max(0, v.stockActual - v.stockReservado);
                const enBolsa = cartQtyMap.get(code) ?? 0;
                if (disp <= 0) {
                  return (
                    <span
                      key={v.codigo}
                      className="text-[11px] text-[#9E9599] line-through cursor-not-allowed mibi-tabular"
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
                    className="text-[11px] text-[#1B1718] hover:underline underline-offset-4 disabled:text-[#9E9599] disabled:no-underline mibi-tabular"
                  >
                    {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onAddCurva(prod)}
              className="text-[11px] uppercase tracking-[0.06em] text-[#1B1718] hover:underline underline-offset-4 shrink-0"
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
            className="md:hidden absolute right-1.5 bottom-1.5 w-9 h-9 rounded-[4px] bg-[#FFFEFC]/95 border border-[#EBE4DD] text-[#1B1718] text-[16px] font-light flex items-center justify-center"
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
            className="text-[13px] font-normal text-[#1B1718] leading-[1.35] truncate hover:underline underline-offset-4"
          >
            {prod.nombre}
          </Link>

          {cliente ? (
            <div className="shrink-0 mibi-tabular text-right">
              {(descuentoCliente > 0 || tieneDescuentoLista) && (
                <span className="text-[11px] text-[#9E9599] line-through mr-1.5">
                  {formatARS(
                    descuentoCliente > 0
                      ? prod.precioNeto
                      : (prod.precioListaAnterior ?? prod.precioNeto)
                  )}
                </span>
              )}
              <span className="text-[13px] font-normal text-[#1B1718]">
                {formatARS(precioFinal)}
              </span>
            </div>
          ) : (
            <Link
              href="/tienda/ingresar"
              className="shrink-0 text-[12px] text-[#544D50] underline underline-offset-4"
            >
              Ingresar
            </Link>
          )}
        </div>

        {/* Mobile (390px) */}
        <div className="md:hidden">
          <Link
            href={`/tienda/producto/${prod.slug}`}
            prefetch={wantsFullPrefetch ? true : false}
            onFocus={triggerPrewarm}
            className="block text-[12.5px] font-normal leading-[1.35] text-[#1B1718] line-clamp-1"
          >
            {prod.nombre}
          </Link>
          {cliente ? (
            <p className="text-[12.5px] font-normal text-[#1B1718] mibi-tabular mt-0.5">
              {formatARS(precioFinal)}
              {(descuentoCliente > 0 || tieneDescuentoLista) && (
                <span className="ml-1.5 text-[11px] text-[#9E9599] line-through">
                  {formatARS(
                    descuentoCliente > 0
                      ? prod.precioNeto
                      : (prod.precioListaAnterior ?? prod.precioNeto)
                  )}
                </span>
              )}
            </p>
          ) : (
            <p className="text-[12px] text-[#544D50] mt-0.5">
              <Link href="/tienda/ingresar" className="underline underline-offset-4">
                Ingresar para ver precios
              </Link>
            </p>
          )}
        </div>

        <p className="mt-1 text-[11px] font-normal text-[#787073] mibi-tabular truncate">
          {contextoReal} · {codigos}
        </p>

        {/* Selector móvil expandible */}
        {cliente && mobileExpanded && !sinStock && (
          <div className="md:hidden mt-2.5 pt-2.5 border-t border-[#EBE4DD] flex flex-wrap items-center gap-2">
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
                  className="min-h-[36px] px-2.5 rounded-[4px] border border-[#EBE4DD] bg-[#FFFEFC] text-[11px] font-normal text-[#1B1718] mibi-tabular disabled:text-[#9E9599]"
                >
                  {enBolsa > 0 ? `${v.etiqueta} (${enBolsa})` : v.etiqueta}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => onAddCurva(prod)}
              className="mibi-btn-sweep min-h-[36px] px-3 rounded-[4px] text-[11px] font-normal uppercase tracking-[0.06em]"
            >
              <span>{curvaJustAdded ? 'Sumado' : '+ Curva'}</span>
            </button>
          </div>
        )}
      </div>
    </article>
  );
}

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

  // Refs para línea rosa física deslizante (2px #F4B6CE) en filtros desktop y switch vista
  const rubrosContainerRef = useRef<HTMLDivElement | null>(null);
  const rubroBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [rubroBar, setRubroBar] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  const vistaContainerRef = useRef<HTMLDivElement | null>(null);
  const vistaCatalogBtnRef = useRef<HTMLButtonElement | null>(null);
  const vistaListaBtnRef = useRef<HTMLButtonElement | null>(null);
  const [vistaBar, setVistaBar] = useState<{ left: number; width: number }>({ left: 0, width: 0 });

  const worldsReveal = useReveal(0);
  const videoReveal = useReveal(0);

  // Sincronizar estado local si cambia la URL desde afuera (ej. breadcrumb o back/forward)
  useEffect(() => {
    setRubroActivo((searchParams.get('rubro') ?? '').toUpperCase());
    setBusqueda(searchParams.get('q') ?? '');
    setSoloDisponibles(searchParams.get('disponibles') === '1');
  }, [searchParams]);

  // Atajo silencioso tecla V para alternar Catálogo / Lista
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

  // Familias visuales reales para la cinta de entrada bajo el Díptico
  const familiasVisuales = useMemo(() => {
    const salida: Array<{ rubro: string; label: string; cantidad: number; imagenUrl: string }> =
      [];
    for (const rub of rubrosDisponibles) {
      const prods = catalogo.filter((p) => p.rubro.toUpperCase() === rub);
      if (prods.length === 0) continue;
      const conFoto = prods.find((p) => Boolean(p.imagenes[0]?.url));
      if (!conFoto?.imagenes[0]?.url) continue;
      salida.push({
        rubro: rub,
        label: labelRubro(rub),
        cantidad: prods.length,
        imagenUrl: conFoto.imagenes[0].url
      });
    }
    return salida;
  }, [catalogo, rubrosDisponibles]);

  const mundosDestacados = useMemo<MundoCatalogoResumen[]>(
    () => obtenerMundosDestacados(catalogo, 3),
    [catalogo]
  );

  // Medición física exacta de barras deslizantes #F4B6CE
  useLayoutEffect(() => {
    const measureRubroBar = () => {
      const btn = rubroBtnRefs.current.get(rubroActivo);
      if (btn) {
        setRubroBar({ left: btn.offsetLeft, width: btn.offsetWidth });
      }
    };
    const measureVistaBar = () => {
      const btn = vistaModo === 'catalogo' ? vistaCatalogBtnRef.current : vistaListaBtnRef.current;
      if (btn) {
        setVistaBar({ left: btn.offsetLeft, width: btn.offsetWidth });
      }
    };
    measureRubroBar();
    measureVistaBar();

    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      measureRubroBar();
      measureVistaBar();
    });
    if (rubrosContainerRef.current) ro.observe(rubrosContainerRef.current);
    if (vistaContainerRef.current) ro.observe(vistaContainerRef.current);
    return () => ro.disconnect();
  }, [rubroActivo, vistaModo, rubrosDisponibles]);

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
  const mostrarBandaMundos =
    mostrarDiptico &&
    !soloDisponibles &&
    vistaModo === 'catalogo' &&
    mundosDestacados.length > 0 &&
    filtrados.length > 8;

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

  const handlePrewarm = (slug: string, imgUrl?: string) => {
    prewarmProduct(slug, imgUrl, router.prefetch);
  };

  const handleSeleccionarMundo = (nombreMundo: string) => {
    setRubroActivo('');
    setBusqueda(nombreMundo);
    setVistaModo('catalogo');
    syncUrlParams({ rubro: '', q: nombreMundo });
    window.setTimeout(() => scrollToCatalogo(), 40);
  };

  const gridItemsTop = mostrarBandaMundos ? filtrados.slice(0, 8) : filtrados;
  const gridItemsBottom = mostrarBandaMundos ? filtrados.slice(8) : [];

  return (
    <div className="bg-[#FFFEFC]">
      {/* A. Apertura Editorial: Díptico Fotográfico Solar a Sangre Completa */}
      {mostrarDiptico ? (
        <>
          <section className="w-full grid grid-cols-1 md:grid-cols-2 gap-0">
            <div className="h-[52vh] min-h-[340px] max-h-[460px] md:h-[56vh] md:min-h-[400px] md:max-h-[520px] w-full bg-[#FAF6F0] overflow-hidden group">
              <img
                src={HERO_DIPTYCH.left.src}
                alt={HERO_DIPTYCH.left.alt}
                loading="eager"
                fetchPriority="high"
                className={`mibi-hero-settle w-full h-full object-cover ${HERO_DIPTYCH.left.pos} transition-transform duration-[750ms] ease-[var(--ease-editorial)] group-hover:scale-[1.022]`}
              />
            </div>
            <div className="hidden md:block md:h-[56vh] md:min-h-[400px] md:max-h-[520px] w-full bg-[#FAF6F0] overflow-hidden group">
              <img
                src={HERO_DIPTYCH.right.src}
                alt={HERO_DIPTYCH.right.alt}
                loading="eager"
                fetchPriority="high"
                className={`mibi-hero-settle w-full h-full object-cover ${HERO_DIPTYCH.right.pos} transition-transform duration-[750ms] ease-[var(--ease-editorial)] group-hover:scale-[1.022]`}
              />
            </div>
          </section>

          {/* Franja Editorial Rubor Solar MIBI */}
          <section className="border-b border-[#F0D6E1] bg-[#FDF3F7]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-8 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
              <div>
                <h1 className="mibi-serif mibi-stagger-0 text-[36px] md:text-[52px] font-light leading-[1.02] tracking-[-0.02em] text-[#1B1718]">
                  Colección Verano <em className="italic font-normal">26/27</em>
                </h1>
                <p className="mibi-stagger-1 mt-2.5 text-[13px] font-normal text-[#544D50] leading-[1.55] max-w-[540px]">
                  Los diseños más seguros y más lindos para sus primeras experiencias en el agua ·
                  Venta mayorista directa.
                </p>
              </div>

              <div className="mibi-stagger-2 md:text-right max-w-[460px]">
                <p className="text-[12px] font-normal text-[#544D50] leading-[1.5] mibi-tabular">
                  {cliente
                    ? `${cliente.nombreFantasia}${descuentoCliente > 0 ? ` · Bonificación -${descuentoCliente}% aplicada` : ''} · Precios netos más IVA`
                    : 'Desde Belgrano, Buenos Aires · Precios netos más IVA'}
                </p>
                <div className="mt-4 flex md:justify-end items-center gap-5 text-[12px] font-normal text-[#1B1718]">
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('catalogo');
                      scrollToCatalogo();
                    }}
                    className="mibi-btn-sweep h-10 px-6 rounded-[4px] text-[12px] uppercase tracking-[0.09em] font-normal"
                  >
                    <span>Explorar catálogo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('lista');
                      scrollToCatalogo();
                    }}
                    className="text-[#1B1718] underline underline-offset-[5px] decoration-1 hover:text-[#544D50] transition-colors duration-200"
                  >
                    Cargar en modo lista
                  </button>
                </div>
              </div>
            </div>
          </section>

          {/* Tira Fotográfica de Familias reales MIBI */}
          {familiasVisuales.length > 0 && (
            <section
              aria-label="Familias de producto"
              className="border-b border-[#EBE4DD] bg-[#FFFEFC]"
            >
              <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-8">
                <div className="flex items-baseline justify-between mb-4">
                  <h2 className="mibi-serif text-[20px] md:text-[22px] font-light text-[#1B1718]">
                    Familias de temporada
                  </h2>
                  <span className="text-[11px] text-[#787073] mibi-tabular">
                    {catalogo.length} modelos publicados
                  </span>
                </div>

                <div className="flex items-start gap-3.5 md:gap-5 overflow-x-auto no-scrollbar snap-x">
                  {familiasVisuales.map((fam) => (
                    <button
                      key={fam.rubro}
                      type="button"
                      onClick={() => {
                        setRubroActivo(fam.rubro);
                        syncUrlParams({ rubro: fam.rubro });
                        scrollToCatalogo();
                      }}
                      className="group snap-start shrink-0 w-[118px] sm:w-[138px] text-left focus:outline-none"
                    >
                      <div className="aspect-[4/5] w-full rounded-[4px] bg-[#FAF6F0] overflow-hidden">
                        <img
                          src={fam.imagenUrl}
                          alt={fam.label}
                          loading="eager"
                          className="w-full h-full object-cover transition-transform duration-[550ms] ease-[var(--ease-editorial)] group-hover:scale-[1.045]"
                        />
                      </div>
                      <div className="pt-2.5 flex items-baseline justify-between gap-2">
                        <span
                          data-active={rubroActivo === fam.rubro ? 'true' : 'false'}
                          className="mibi-family-underline text-[12px] font-normal text-[#1B1718] truncate"
                        >
                          {fam.label}
                        </span>
                        <span className="text-[11px] text-[#787073] mibi-tabular shrink-0">
                          {fam.cantidad}
                        </span>
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            </section>
          )}
        </>
      ) : (
        <h1 className="sr-only mibi-serif">Colección Verano 26/27</h1>
      )}

      {/* B + C/D. Contenedor propio para liberar la barra sticky antes de Película y Footer */}
      <div className="relative">
        {/* B. Barra Sticky de Filtros y Cambio de Vista con Línea Rosa Física Deslizante */}
        <section
          id="catalogo"
          ref={catalogAnchorRef}
          className="sticky top-[59px] z-30 bg-[#FFFEFC] border-b border-[#EBE4DD]"
        >
          {/* Desktop >= 1024px */}
          <div className="hidden lg:flex max-w-[1440px] mx-auto px-6 lg:px-10 h-12 items-center justify-between gap-5">
            <div
              ref={rubrosContainerRef}
              className="relative flex items-center gap-3.5 xl:gap-4 overflow-x-auto no-scrollbar whitespace-nowrap h-full"
            >
              <button
                ref={(el) => {
                  if (el) rubroBtnRefs.current.set('', el);
                  else rubroBtnRefs.current.delete('');
                }}
                type="button"
                onClick={() => {
                  setRubroActivo('');
                  syncUrlParams({ rubro: '' });
                }}
                className={`h-full flex items-center text-[12px] font-normal transition-colors ${
                  rubroActivo === ''
                    ? 'text-[#1B1718]'
                    : 'text-[#787073] hover:text-[#1B1718]'
                }`}
              >
                Todos
              </button>
              {rubrosDisponibles.map((rub) => {
                const active = rubroActivo === rub;
                return (
                  <button
                    key={rub}
                    ref={(el) => {
                      if (el) rubroBtnRefs.current.set(rub, el);
                      else rubroBtnRefs.current.delete(rub);
                    }}
                    type="button"
                    onClick={() => {
                      setRubroActivo(rub);
                      syncUrlParams({ rubro: rub });
                    }}
                    className={`h-full flex items-center text-[12px] font-normal transition-colors ${
                      active ? 'text-[#1B1718]' : 'text-[#787073] hover:text-[#1B1718]'
                    }`}
                  >
                    {labelRubro(rub)}
                  </button>
                );
              })}

              {rubroBar.width > 0 && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#F4B6CE] transition-[transform,width] duration-300 ease-[var(--ease-editorial)]"
                  style={{
                    transform: `translate3d(${rubroBar.left}px, 0, 0)`,
                    width: `${rubroBar.width}px`
                  }}
                />
              )}
            </div>

            <div className="flex items-center gap-4 xl:gap-5 shrink-0 text-[12px] font-normal h-full">
              <button
                type="button"
                onClick={() => {
                  const next = !soloDisponibles;
                  setSoloDisponibles(next);
                  syncUrlParams({ disponibles: next });
                }}
                className={`transition-colors ${
                  soloDisponibles
                    ? 'text-[#1B1718] underline underline-offset-[6px] decoration-[#F4B6CE] decoration-2'
                    : 'text-[#787073] hover:text-[#1B1718]'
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
                className="bg-transparent text-[12px] font-normal text-[#1B1718] focus:outline-none cursor-pointer"
              >
                <option value="destacados">Destacados</option>
                <option value="precio_asc">Menor precio</option>
                <option value="precio_desc">Mayor precio</option>
                <option value="codigo">Código</option>
              </select>

              <div ref={vistaContainerRef} className="relative flex items-center gap-2 h-full">
                <button
                  ref={vistaCatalogBtnRef}
                  type="button"
                  role="tab"
                  aria-selected={vistaModo === 'catalogo'}
                  onClick={() => setVistaModo('catalogo')}
                  className={`h-full flex items-center transition-colors ${
                    vistaModo === 'catalogo'
                      ? 'text-[#1B1718]'
                      : 'text-[#787073] hover:text-[#1B1718]'
                  }`}
                >
                  Catálogo
                </button>
                <span aria-hidden="true" className="text-[#D9D0C9]">
                  /
                </span>
                <button
                  ref={vistaListaBtnRef}
                  type="button"
                  role="tab"
                  aria-selected={vistaModo === 'lista'}
                  onClick={() => setVistaModo('lista')}
                  className={`h-full flex items-center transition-colors ${
                    vistaModo === 'lista'
                      ? 'text-[#1B1718]'
                      : 'text-[#787073] hover:text-[#1B1718]'
                  }`}
                >
                  Lista
                </button>

                {vistaBar.width > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 h-[2px] bg-[#F4B6CE] transition-[transform,width] duration-300 ease-[var(--ease-editorial)]"
                    style={{
                      transform: `translate3d(${vistaBar.left}px, 0, 0)`,
                      width: `${vistaBar.width}px`
                    }}
                  />
                )}
              </div>
            </div>
          </div>

          {/* Mobile < 1024px */}
          <div className="lg:hidden">
            <div className="px-4 h-11 flex items-center gap-5 overflow-x-auto no-scrollbar whitespace-nowrap border-b border-[#EBE4DD]">
              <button
                type="button"
                onClick={() => {
                  setRubroActivo('');
                  syncUrlParams({ rubro: '' });
                }}
                className={`text-[12px] font-normal ${
                  rubroActivo === ''
                    ? 'text-[#1B1718] underline underline-offset-[6px] decoration-[#F4B6CE] decoration-2'
                    : 'text-[#787073]'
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
                        ? 'text-[#1B1718] underline underline-offset-[6px] decoration-[#F4B6CE] decoration-2'
                        : 'text-[#787073]'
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
                    ? 'text-[#1B1718] underline underline-offset-[5px] decoration-[#F4B6CE] decoration-2'
                    : 'text-[#787073]'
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
                className="bg-transparent text-[12px] font-normal text-[#1B1718] focus:outline-none"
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
                      ? 'text-[#1B1718] underline underline-offset-[5px] decoration-[#F4B6CE] decoration-2'
                      : 'text-[#787073]'
                  }
                >
                  Catálogo
                </button>
                <span aria-hidden="true" className="text-[#D9D0C9]">
                  /
                </span>
                <button
                  type="button"
                  role="tab"
                  aria-selected={vistaModo === 'lista'}
                  onClick={() => setVistaModo('lista')}
                  className={
                    vistaModo === 'lista'
                      ? 'text-[#1B1718] underline underline-offset-[5px] decoration-[#F4B6CE] decoration-2'
                      : 'text-[#787073]'
                  }
                >
                  Lista
                </button>
              </div>
            </div>
          </div>
        </section>

        {/* C / D. Colección Principal */}
        <section className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14">
          {busqueda.trim() && (
            <div className="mb-8 pb-4 border-b border-[#EBE4DD] flex flex-wrap items-center justify-between gap-3">
              <p className="text-[13px] text-[#544D50] mibi-tabular">
                Colección coordinada / filtro:{' '}
                <span className="text-[#1B1718] font-medium">&ldquo;{busqueda.trim()}&rdquo;</span>{' '}
                · {filtrados.length} artículos
              </p>
              <button
                type="button"
                onClick={() => {
                  setBusqueda('');
                  syncUrlParams({ q: '' });
                }}
                className="text-[12px] text-[#1B1718] underline underline-offset-4 hover:text-[#544D50]"
              >
                Ver colección completa
              </button>
            </div>
          )}

          {filtrados.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <p className="text-[13px] text-[#544D50]">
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
                className="mibi-btn-sweep h-11 px-7 rounded-[4px] text-[12px] uppercase tracking-[0.12em] font-normal"
              >
                <span>Ver toda la colección</span>
              </button>
            </div>
          ) : vistaModo === 'catalogo' ? (
            <div key={`${vistaModo}_${rubroActivo}_${busqueda}`} className="mibi-view-fade">
              {/* Primeras 2 filas (o grilla completa cuando hay filtro activo) */}
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
                {gridItemsTop.map((prod, idx) => (
                  <EditorialProductCard
                    key={prod.idGrupo}
                    prod={prod}
                    idx={idx}
                    cliente={cliente}
                    descuentoCliente={descuentoCliente}
                    cartQtyMap={cartQtyMap}
                    mobileExpanded={openMobileId === prod.idGrupo}
                    curvaJustAdded={curvaFeedbackId === prod.idGrupo}
                    onToggleMobile={(id) => setOpenMobileId((prev) => (prev === id ? null : id))}
                    onQuickAddSingle={handleQuickAddSingle}
                    onAddCurva={(p) => handleAddCurvaBalanceada(p, 2)}
                    onPrewarm={handlePrewarm}
                  />
                ))}
              </div>

              {/* Pieza Estrella MIBI: Explorador Editorial de Mundos de Personajes Coordinados */}
              {mostrarBandaMundos && (
                <div
                  ref={worldsReveal.ref}
                  data-visible={worldsReveal.visible ? 'true' : 'false'}
                  className="mibi-reveal my-14 md:my-20 bg-[#FDF3F7] rounded-[4px] border border-[#F0D6E1] overflow-hidden grid grid-cols-1 md:grid-cols-12"
                >
                  <div className="md:col-span-5 bg-[#FAF6F0] aspect-[4/3] md:aspect-auto md:min-h-[340px] overflow-hidden">
                    <img
                      src={WORLD_FEATURE_IMAGE}
                      alt="Mundos coordinados Mibi en playa y agua"
                      loading="lazy"
                      className="w-full h-full object-cover object-[50%_28%]"
                    />
                  </div>

                  <div className="md:col-span-7 p-7 sm:p-10 lg:p-14 flex flex-col justify-center">
                    <h2 className="mibi-serif text-[28px] md:text-[34px] font-light leading-[1.1] tracking-[-0.015em] text-[#1B1718]">
                      Diseñados para combinar en tu vidriera
                    </h2>
                    <p className="mt-3 text-[13px] font-normal text-[#544D50] leading-[1.65] max-w-[540px]">
                      Chalecos de flotación en neoprene con espuma EPE retirable y protección UPF
                      50+, coordinados con pañales de agua, zapatillas, mochilas de red, ponchos y
                      antiparras del mismo personaje.
                    </p>

                    <div className="mt-6 flex flex-wrap gap-2.5">
                      {mundosDestacados.map((item) => (
                        <button
                          key={item.mundo.id}
                          type="button"
                          onClick={() => handleSeleccionarMundo(item.mundo.nombre)}
                          className="rounded-[4px] border border-[#F0D6E1] bg-[#FFFEFC] px-3.5 py-2 text-[12px] font-normal text-[#1B1718] hover:bg-[#F4B6CE] hover:border-[#F4B6CE] transition-colors duration-200 inline-flex items-center gap-2 mibi-tabular"
                        >
                          <span>{item.mundo.nombre}</span>
                          <span className="text-[11px] text-[#787073]">{item.cantidad}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}

              {/* Resto del catálogo debajo de la banda editorial */}
              {gridItemsBottom.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
                  {gridItemsBottom.map((prod, idx) => (
                    <EditorialProductCard
                      key={prod.idGrupo}
                      prod={prod}
                      idx={idx + 8}
                      cliente={cliente}
                      descuentoCliente={descuentoCliente}
                      cartQtyMap={cartQtyMap}
                      mobileExpanded={openMobileId === prod.idGrupo}
                      curvaJustAdded={curvaFeedbackId === prod.idGrupo}
                      onToggleMobile={(id) =>
                        setOpenMobileId((prev) => (prev === id ? null : id))
                      }
                      onQuickAddSingle={handleQuickAddSingle}
                      onAddCurva={(p) => handleAddCurvaBalanceada(p, 2)}
                      onPrewarm={handlePrewarm}
                    />
                  ))}
                </div>
              )}
            </div>
          ) : (
            /* D. Vista Lista Inline */
            <div key={`lista_${rubroActivo}_${busqueda}`} className="mibi-view-fade">
              {/* Desktop Table */}
              <div className="hidden md:block">
                <table className="w-full border-collapse text-left rounded-none">
                  <thead>
                    <tr className="border-b border-[#1B1718] text-[11px] uppercase tracking-[0.08em] text-[#787073] font-normal">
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
                          className={`border-b border-[#EBE4DD] transition-colors ${
                            unidadesProd > 0 ? 'bg-[#FDF3F7]' : 'bg-[#FFFEFC]'
                          }`}
                        >
                          <td className="py-3.5 pr-4 align-middle">
                            <div className="flex items-center gap-3.5">
                              <div className="w-[44px] h-[55px] rounded-[4px] bg-[#FAF6F0] shrink-0 overflow-hidden flex items-center justify-center">
                                {prod.imagenes[0]?.url ? (
                                  <img
                                    src={prod.imagenes[0].url}
                                    alt=""
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                  />
                                ) : (
                                  <span className="mibi-serif text-[12px] text-[#787073]">
                                    Mibi
                                  </span>
                                )}
                              </div>
                              <div className="min-w-0">
                                <Link
                                  href={`/tienda/producto/${prod.slug}`}
                                  onMouseEnter={() =>
                                    handlePrewarm(prod.slug, prod.imagenes[0]?.url)
                                  }
                                  className="text-[13px] font-normal text-[#1B1718] hover:underline underline-offset-4"
                                >
                                  {prod.nombre}
                                </Link>
                                <p className="text-[11px] text-[#787073]">
                                  {labelRubro(prod.rubro)} · {obtenerContextoTalleTarjeta(prod)}
                                </p>
                              </div>
                            </div>
                          </td>

                          <td className="py-3.5 px-4 align-middle text-[11px] text-[#787073] mibi-tabular">
                            {prod.idGrupo}
                          </td>

                          <td className="py-3.5 px-4 align-middle text-right text-[13px] text-[#1B1718] mibi-tabular">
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
                                        disp <= 0 ? 'text-[#9E9599] line-through' : 'text-[#544D50]'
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
                                      className="w-14 h-8 text-center bg-transparent border-b border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] mibi-tabular focus:outline-none disabled:opacity-40"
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
                                className="text-[11px] text-[#544D50] hover:text-[#1B1718] hover:underline underline-offset-4"
                              >
                                +2 c/u
                              </button>
                            ) : (
                              <span className="text-[11px] text-[#9E9599]">—</span>
                            )}
                          </td>

                          <td className="py-3.5 pl-4 align-middle text-right text-[13px] text-[#1B1718] mibi-tabular">
                            {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Mobile Lista */}
              <div className="md:hidden divide-y divide-[#EBE4DD] border-t border-[#EBE4DD]">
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
                      className={`py-4 ${unidadesProd > 0 ? 'bg-[#FDF3F7]' : 'bg-[#FFFEFC]'}`}
                    >
                      <div className="flex gap-3">
                        <div className="w-[52px] h-[65px] rounded-[4px] bg-[#FAF6F0] shrink-0 overflow-hidden flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt=""
                              loading="lazy"
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="mibi-serif text-[12px] text-[#787073]">Mibi</span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-2">
                            <Link
                              href={`/tienda/producto/${prod.slug}`}
                              className="text-[13px] font-normal text-[#1B1718] line-clamp-1"
                            >
                              {prod.nombre}
                            </Link>
                            <span className="text-[12.5px] text-[#1B1718] mibi-tabular shrink-0">
                              {formatARS(precioCliente)}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#787073] mibi-tabular mt-0.5">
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
                                <span
                                  className={disp <= 0 ? 'text-[#9E9599] line-through' : 'text-[#544D50]'}
                                >
                                  {v.etiqueta}
                                </span>
                                <button
                                  type="button"
                                  disabled={!cliente || disp <= 0 || qty <= 0}
                                  onClick={() => cart.setQty(code, qty - 1)}
                                  aria-label={`Restar ${v.etiqueta}`}
                                  className="w-7 h-7 rounded-[4px] flex items-center justify-center border border-[#EBE4DD] bg-[#FFFEFC] text-[#1B1718] disabled:text-[#9E9599]"
                                >
                                  −
                                </button>
                                <span className="w-6 text-center text-[#1B1718]">{qty}</span>
                                <button
                                  type="button"
                                  disabled={!cliente || disp <= 0 || qty >= disp}
                                  onClick={() => cart.setQty(code, Math.min(disp, qty + 1))}
                                  aria-label={`Sumar ${v.etiqueta}`}
                                  className="w-7 h-7 rounded-[4px] flex items-center justify-center border border-[#EBE4DD] bg-[#FFFEFC] text-[#1B1718] disabled:text-[#9E9599]"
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
                            className="text-[11px] text-[#1B1718] underline underline-offset-4"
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
      <section className="border-t border-[#EBE4DD] bg-[#FAF6F0]">
        <div
          ref={videoReveal.ref}
          data-visible={videoReveal.visible ? 'true' : 'false'}
          className="mibi-reveal max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-10 py-16 md:py-24"
        >
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 className="mibi-serif text-[26px] md:text-[32px] font-light text-[#1B1718]">
              Película de campaña
            </h2>
            <span className="text-[12px] font-normal text-[#787073]">Mibi · Buenos Aires</span>
          </div>

          <div className="relative aspect-video w-full rounded-[4px] bg-[#FAF6F0] overflow-hidden">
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
                  loading="lazy"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setVideoPlaying(true)}
                    className="mibi-btn-sweep rounded-[4px] px-7 py-3.5 text-[12px] uppercase tracking-[0.12em] font-normal"
                  >
                    <span>Reproducir</span>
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
