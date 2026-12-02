'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Plus,
  Search
} from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { buildTiendaFilterUrl, labelRubro } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { MibiBlushPattern, MibiWaveDivider } from './mibi-art';
import { useReveal } from './use-reveal';

interface CatalogoGridProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
  compraMinimaMontoNeto: number;
}

type OrdenCatalogo = 'destacados' | 'precio_asc' | 'precio_desc' | 'codigo';

interface HeroSlide {
  id: number;
  desktopImg: string;
  mobileImg: string;
  alt: string;
}

const HERO_SLIDES: HeroSlide[] = [
  {
    id: 1,
    desktopImg: '/tienda/banners/hero-desktop-1.webp',
    mobileImg: '/tienda/banners/hero-mobile-1.webp',
    alt: 'Colección verano e indumentaria técnica infantil MIBI'
  },
  {
    id: 2,
    desktopImg: '/tienda/banners/hero-desktop-2.webp',
    mobileImg: '/tienda/banners/hero-mobile-2.webp',
    alt: 'Chalecos de flotación y accesorios de agua MIBI Kids'
  },
  {
    id: 3,
    desktopImg: '/tienda/banners/hero-desktop-3.webp',
    mobileImg: '/tienda/banners/hero-mobile-3.webp',
    alt: 'Novedades de temporada mayorista MIBI Argentina'
  }
];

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
  compraMinimaMontoNeto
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
  const [addedFeedback, setAddedFeedback] = useState<string>('');
  const [openMatrixId, setOpenMatrixId] = useState<string | null>(null);

  // Carrusel Hero
  const [slideIdx, setSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  // Video Universo MIBI (lazy iframe al click)
  const [videoPlaying, setVideoPlaying] = useState(false);

  const catalogAnchorRef = useRef<HTMLElement | null>(null);
  const { ref: rubrosRevealRef, visible: rubrosVisible } = useReveal<HTMLElement>();
  const { ref: universoRevealRef, visible: universoVisible } = useReveal<HTMLElement>();

  useEffect(() => {
    if (heroPaused) return;
    const timer = window.setInterval(() => {
      setSlideIdx((prev) => (prev + 1) % HERO_SLIDES.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [heroPaused]);

  const goSlide = (nextIdx: number) => {
    setSlideIdx((nextIdx + HERO_SLIDES.length) % HERO_SLIDES.length);
  };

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

  // Tarjetas visuales de rubro con primera foto real .webp
  const rubrosCards = useMemo(() => {
    const map = new Map<string, { rubro: string; count: number; imgUrl: string }>();
    for (const p of catalogo) {
      const code = p.rubro.toUpperCase();
      const cur = map.get(code) ?? { rubro: code, count: 0, imgUrl: '' };
      cur.count += 1;
      if (!cur.imgUrl && p.imagenes[0]?.url) {
        cur.imgUrl = p.imagenes[0].url;
      }
      map.set(code, cur);
    }
    return Array.from(map.values()).sort((a, b) => {
      const ia = RUBROS_ORDEN.indexOf(a.rubro);
      const ib = RUBROS_ORDEN.indexOf(b.rubro);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return a.rubro.localeCompare(b.rubro);
    });
  }, [catalogo]);

  const rubrosDisponibles = useMemo(
    () => rubrosCards.map((r) => r.rubro),
    [rubrosCards]
  );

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

  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const handleQuickAdd = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    cart.addItem(codigo, 1, `${prod.nombre} (${etiqueta})`);
    setAddedFeedback(codigo);
    window.setTimeout(() => {
      setAddedFeedback((prev) => (prev === codigo ? '' : prev));
    }, 1500);
  };

  const handleSelectRubroAndScroll = (rub: string) => {
    setRubroActivo(rub);
    syncUrlParams({ rubro: rub });
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div>
      {/* Hero Carrusel Interactivo con Arte Real de MIBI */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-4 space-y-4">
        <div
          className="relative rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FAF5F7] overflow-hidden shadow-[0_12px_30px_-14px_rgba(234,176,200,0.5)]"
          onMouseEnter={() => setHeroPaused(true)}
          onMouseLeave={() => setHeroPaused(false)}
          onTouchStart={(e) => {
            touchStartX.current = e.changedTouches[0]?.clientX ?? null;
          }}
          onTouchEnd={(e) => {
            const start = touchStartX.current;
            const end = e.changedTouches[0]?.clientX ?? null;
            touchStartX.current = null;
            if (start !== null && end !== null) {
              const delta = end - start;
              if (Math.abs(delta) > 40) {
                goSlide(delta < 0 ? slideIdx + 1 : slideIdx - 1);
              }
            }
          }}
        >
          {/* Contenedor aspect ratio real de los banners (1600x461 desktop / 820x1000 mobile) */}
          <div className="relative aspect-[820/1000] md:aspect-[1600/461] w-full overflow-hidden">
            {HERO_SLIDES.map((slide, i) => {
              const active = i === slideIdx;
              return (
                <div
                  key={slide.id}
                  aria-hidden={!active}
                  className={`absolute inset-0 transition-opacity duration-700 ease-out ${
                    active ? 'opacity-100 z-10' : 'opacity-0 z-0 pointer-events-none'
                  }`}
                >
                  <img
                    src={slide.desktopImg}
                    alt={slide.alt}
                    className={`hidden md:block w-full h-full object-cover ${
                      active ? 'mibi-ken-burns' : ''
                    }`}
                  />
                  <img
                    src={slide.mobileImg}
                    alt={slide.alt}
                    className={`block md:hidden w-full h-full object-cover ${
                      active ? 'mibi-ken-burns' : ''
                    }`}
                  />
                </div>
              );
            })}

            {/* Flechas circulares blancas/rosas */}
            <button
              type="button"
              onClick={() => goSlide(slideIdx - 1)}
              aria-label="Banner anterior"
              className="hidden sm:inline-flex absolute left-3.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/90 hover:bg-[#EAB0C8] border border-[#E4BDCE] text-[#1F181B] items-center justify-center shadow-[0_4px_12px_rgba(31,24,27,0.12)] transition-all active:scale-[0.95]"
            >
              <ChevronLeft className="w-5 h-5" />
            </button>
            <button
              type="button"
              onClick={() => goSlide(slideIdx + 1)}
              aria-label="Banner siguiente"
              className="hidden sm:inline-flex absolute right-3.5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/90 hover:bg-[#EAB0C8] border border-[#E4BDCE] text-[#1F181B] items-center justify-center shadow-[0_4px_12px_rgba(31,24,27,0.12)] transition-all active:scale-[0.95]"
            >
              <ChevronRight className="w-5 h-5" />
            </button>

            {/* Indicadores inferiores de progreso */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1.5 rounded-full bg-white/85 border border-[#F1DCE5]">
              {HERO_SLIDES.map((s, i) => (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => goSlide(i)}
                  aria-label={`Ver banner ${i + 1}`}
                  className={`h-2 rounded-full transition-all duration-300 ${
                    i === slideIdx ? 'w-7 bg-[#B4527D]' : 'w-2 bg-[#EAB0C8] hover:bg-[#D993B1]'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Franja cálida de saludo mayorista integrada debajo del carrusel */}
        <div className="rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FFF4F8] px-5 sm:px-7 py-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="mibi-eyebrow text-[#8E2F5A]">
                Colección Oficial · Stock Sincronizado
              </span>
              {cliente && descuentoCliente > 0 && (
                <span className="px-2.5 py-0.5 rounded-full bg-[#EAB0C8] text-[#1F181B] text-[11px] font-bold mibi-tabular">
                  Bonificación comercial -{descuentoCliente}%
                </span>
              )}
            </div>
            <h1 className="text-[22px] sm:text-[26px] font-bold mibi-display-title text-[#1F181B]">
              {cliente
                ? `Catálogo Mayorista · ${cliente.nombreFantasia}`
                : 'Catálogo Mayorista MIBI Kids'}
            </h1>
            <p className="text-[13px] text-[#4A3E44]">
              {cliente
                ? `Hola, ${cliente.nombreFantasia}. Operás con precios netos de fábrica y compra mínima de ${formatARS(compraMinimaMontoNeto)} netos.`
                : 'Ingresá con tu cuenta comercial habilitada para operar precios mayoristas por talle.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
              }
              className="mibi-btn-primary"
            >
              <span>Explorar catálogo</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            {cliente ? (
              <Link href="/tienda/pedido-rapido" className="mibi-btn-secondary">
                Armar pedido rápido
              </Link>
            ) : (
              <Link href="/tienda/ingresar" className="mibi-btn-secondary">
                Ingresar como mayorista
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Onda orgánica + Tira Visual "Comprá por Rubro" */}
      <MibiWaveDivider topColor="#FFFDFE" bottomColor="#FFF4F8" />
      <section
        ref={rubrosRevealRef}
        className={`bg-[#FFF4F8] py-7 transition-opacity duration-500 ${
          rubrosVisible ? 'opacity-100' : 'opacity-95'
        }`}
      >
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-4">
          <div className="flex items-end justify-between gap-3">
            <div>
              <p className="mibi-eyebrow text-[#8E2F5A]">Líneas de producto</p>
              <h2 className="text-[20px] sm:text-[22px] font-bold mibi-display-title text-[#1F181B]">
                Comprá por Rubro
              </h2>
            </div>
            {rubroActivo && (
              <button
                type="button"
                onClick={() => {
                  setRubroActivo('');
                  syncUrlParams({ rubro: '' });
                }}
                className="text-[12px] font-semibold text-[#8E2F5A] underline underline-offset-4"
              >
                Ver todos los rubros
              </button>
            )}
          </div>

          <div className="flex gap-3.5 overflow-x-auto pb-2 snap-x">
            {rubrosCards
              .filter((r) => Boolean(r.imgUrl))
              .map((rc) => {
                const active = rubroActivo === rc.rubro;
                return (
                  <button
                    key={rc.rubro}
                    type="button"
                    onClick={() => handleSelectRubroAndScroll(rc.rubro)}
                    className={`group shrink-0 snap-start w-[132px] sm:w-[148px] text-left rounded-2xl p-2 border-[1.5px] transition-all duration-200 hover:-translate-y-1 ${
                      active
                        ? 'bg-white border-[#B4527D] shadow-[0_10px_24px_-10px_rgba(234,176,200,0.75)]'
                        : 'bg-[#FFFDFE] border-[#F1DCE5] hover:border-[#EAB0C8] hover:shadow-[0_10px_24px_-12px_rgba(234,176,200,0.6)]'
                    }`}
                  >
                    <div className="aspect-[4/4] w-full rounded-xl bg-[#FAF5F7] overflow-hidden border border-[#F1DCE5]">
                      <img
                        src={rc.imgUrl}
                        alt={labelRubro(rc.rubro)}
                        loading="lazy"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                    <div className="pt-2 px-0.5">
                      <p className="text-[12px] font-semibold text-[#1F181B] truncate">
                        {labelRubro(rc.rubro)}
                      </p>
                      <p className="text-[11px] text-[#76676F] mibi-tabular">
                        {rc.count} {rc.count === 1 ? 'artículo' : 'artículos'}
                      </p>
                    </div>
                  </button>
                );
              })}
          </div>
        </div>
      </section>
      <MibiWaveDivider topColor="#FFF4F8" bottomColor="#FFFDFE" />

      {/* Barra de filtros en pastillas + Buscador */}
      <section ref={catalogAnchorRef} className="border-b border-[#F1DCE5] bg-[#FFFDFE]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-5 space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                syncUrlParams({ rubro: '' });
              }}
              className={`px-4 py-1.5 text-[12px] whitespace-nowrap border rounded-full transition-all active:scale-[0.97] ${
                rubroActivo === ''
                  ? 'bg-[#EAB0C8] text-[#1F181B] border-[#D993B1] font-semibold'
                  : 'bg-[#FFF4F8] text-[#4A3E44] border-[#F1DCE5] hover:border-[#EAB0C8]'
              }`}
            >
              Todo ({catalogo.length})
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
                  className={`px-4 py-1.5 text-[12px] whitespace-nowrap border rounded-full transition-all active:scale-[0.97] ${
                    active
                      ? 'bg-[#EAB0C8] text-[#1F181B] border-[#D993B1] font-semibold'
                      : 'bg-white text-[#4A3E44] border-[#F1DCE5] hover:bg-[#FFF4F8] hover:border-[#EAB0C8]'
                  }`}
                >
                  {labelRubro(rub)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative w-full sm:w-[290px]">
                <Search className="w-3.5 h-3.5 text-[#8E2F5A] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBusqueda(val);
                    syncUrlParams({ q: val });
                  }}
                  placeholder="Filtrar por código o artículo..."
                  className="mibi-input h-10 min-h-[40px] pl-9 pr-3 py-1.5 text-[13px]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-[12px] font-medium text-[#1F181B] cursor-pointer select-none px-3 py-2 rounded-full bg-[#FFF4F8] border border-[#F1DCE5]">
                <input
                  type="checkbox"
                  checked={soloDisponibles}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setSoloDisponibles(val);
                    syncUrlParams({ disponibles: val });
                  }}
                  className="w-4 h-4 accent-[#B4527D]"
                />
                <span>Solo con stock disponible</span>
              </label>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <span className="text-[12px] font-semibold text-[#8E2F5A] mibi-tabular">
                {filtrados.length} artículos
              </span>
              <select
                value={orden}
                onChange={(e) => {
                  const val = e.target.value as OrdenCatalogo;
                  setOrden(val);
                  syncUrlParams({ orden: val });
                }}
                aria-label="Ordenar artículos"
                className="h-10 px-3 border-[1.5px] border-[#EAD2DD] rounded-xl bg-white text-[12px] font-medium text-[#1F181B] focus:outline-none focus:border-[#C76D94]"
              >
                <option value="destacados">Orden: Destacados</option>
                <option value="codigo">Orden: Código</option>
                <option value="precio_asc">Precio: menor a mayor</option>
                <option value="precio_desc">Precio: mayor a menor</option>
              </select>
            </div>
          </div>
        </div>
      </section>

      {/* Grilla de productos vivas */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
        {filtrados.length === 0 ? (
          <div className="rounded-2xl border-[1.5px] border-[#F1DCE5] bg-[#FFF4F8] py-16 px-6 text-center space-y-3">
            <p className="text-[15px] font-semibold text-[#1F181B]">
              No hay artículos que coincidan con los filtros actuales.
            </p>
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                setSoloDisponibles(false);
                setBusqueda('');
                syncUrlParams({ rubro: '', disponibles: false, q: '' });
              }}
              className="mibi-btn-secondary"
            >
              Limpiar filtros
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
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
                prod.precioListaAnterior !== null &&
                prod.precioListaAnterior > prod.precioNeto;
              const matrixOpen = openMatrixId === prod.idGrupo;

              return (
                <article
                  key={prod.idGrupo}
                  style={{ animationDelay: `${Math.min(idx, 11) * 35}ms` }}
                  className="mibi-card mibi-fade-up group flex flex-col p-2.5 sm:p-3 hover:-translate-y-1.5"
                >
                  <Link
                    href={`/tienda/producto/${prod.slug}`}
                    className="relative aspect-[4/5] w-full bg-[#FAF5F7] border border-[#F1DCE5] rounded-xl overflow-hidden block"
                  >
                    {primaryImg ? (
                      <>
                        <img
                          src={primaryImg}
                          alt={prod.nombre}
                          loading={idx < 8 ? 'eager' : 'lazy'}
                          className={`w-full h-full object-cover transition-all duration-300 group-hover:scale-[1.04] ${
                            secondaryImg ? 'group-hover:opacity-0' : ''
                          }`}
                        />
                        {secondaryImg && (
                          <img
                            src={secondaryImg}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 group-hover:scale-[1.04] transition-all duration-300"
                          />
                        )}
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center bg-[#FFF4F8]">
                        <span className="mibi-eyebrow text-[#8E2F5A]">
                          {labelRubro(prod.rubro)}
                        </span>
                        <span className="mt-1 text-[16px] font-bold text-[#1F181B] mibi-tabular">
                          Art. {prod.idGrupo}
                        </span>
                      </div>
                    )}

                    {/* Badges cápsula con datos reales únicamente */}
                    <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                      {sinStock && (
                        <span className="px-2.5 py-0.5 bg-[#FAF5F7] border border-[#E4BDCE] text-[#76676F] text-[10px] font-semibold uppercase tracking-[0.06em] rounded-full">
                          Sin stock
                        </span>
                      )}
                      {!sinStock && prod.novedad && (
                        <span className="px-2.5 py-0.5 bg-[#FCE7F0] border border-[#EAB0C8] text-[#8E2F5A] text-[10px] font-bold uppercase tracking-[0.06em] rounded-full">
                          Nuevo
                        </span>
                      )}
                      {!sinStock && !prod.novedad && cliente && descuentoCliente > 0 && (
                        <span className="px-2.5 py-0.5 bg-[#EAB0C8] text-[#1F181B] text-[10px] font-bold rounded-full mibi-tabular">
                          -{descuentoCliente}%
                        </span>
                      )}
                    </div>
                  </Link>

                  <div className="pt-3 flex-1 flex flex-col justify-between space-y-2.5 px-0.5">
                    <div>
                      <p className="text-[10px] uppercase tracking-[0.08em] font-semibold text-[#8E2F5A]">
                        {labelRubro(prod.rubro)} · {prod.idGrupo}
                      </p>
                      <Link
                        href={`/tienda/producto/${prod.slug}`}
                        className="mt-0.5 block text-[14px] font-semibold text-[#1F181B] hover:text-[#8E2F5A] transition-colors line-clamp-2"
                      >
                        {prod.nombre}
                      </Link>
                    </div>

                    {cliente ? (
                      <div className="space-y-2.5">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-[16px] font-bold text-[#8E2F5A] mibi-tabular">
                            {formatARS(precioFinal)}
                          </span>
                          {(descuentoCliente > 0 || tieneDescuentoLista) && (
                            <span className="text-[12px] text-[#76676F] line-through mibi-tabular">
                              {formatARS(
                                descuentoCliente > 0
                                  ? prod.precioNeto
                                  : (prod.precioListaAnterior ?? prod.precioNeto)
                              )}
                            </span>
                          )}
                          <span className="text-[11px] text-[#76676F]">+ IVA</span>
                        </div>

                        {variantesActivas.length > 0 && (
                          <div className="space-y-1.5">
                            {variantesActivas.length === 1 ? (
                              (() => {
                                const v = variantesActivas[0]!;
                                const disp = Math.max(0, v.stockActual - v.stockReservado);
                                const justAdded = addedFeedback === v.codigo;
                                return (
                                  <button
                                    type="button"
                                    disabled={disp <= 0}
                                    onClick={() => handleQuickAdd(prod, v.codigo, v.etiqueta)}
                                    className={`w-full h-9 px-3 rounded-full text-[12px] font-semibold border transition-all active:scale-[0.97] inline-flex items-center justify-center gap-1.5 ${
                                      disp <= 0
                                        ? 'bg-[#FAF5F7] border-[#F1DCE5] text-[#76676F] cursor-not-allowed'
                                        : justAdded
                                          ? 'bg-[#DCFCE7] border-[#15803D] text-[#15803D]'
                                          : 'bg-[#FFF4F8] border-[#E4BDCE] text-[#1F181B] hover:bg-[#EAB0C8] hover:border-[#D993B1]'
                                    }`}
                                  >
                                    {disp <= 0 ? (
                                      <span>Sin stock</span>
                                    ) : justAdded ? (
                                      <>
                                        <Check className="w-3.5 h-3.5" />
                                        <span>¡Sumado!</span>
                                      </>
                                    ) : (
                                      <>
                                        <Plus className="w-3.5 h-3.5 text-[#8E2F5A]" />
                                        <span>Sumar {v.etiqueta}</span>
                                      </>
                                    )}
                                  </button>
                                );
                              })()
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={sinStock}
                                  onClick={() =>
                                    setOpenMatrixId(matrixOpen ? null : prod.idGrupo)
                                  }
                                  className={`w-full h-9 px-3 rounded-full text-[12px] font-semibold border transition-all active:scale-[0.97] inline-flex items-center justify-center gap-1.5 ${
                                    sinStock
                                      ? 'bg-[#FAF5F7] border-[#F1DCE5] text-[#76676F] cursor-not-allowed'
                                      : matrixOpen
                                        ? 'bg-[#EAB0C8] border-[#D993B1] text-[#1F181B]'
                                        : 'bg-[#FFF4F8] border-[#E4BDCE] text-[#1F181B] hover:bg-[#EAB0C8] hover:border-[#D993B1]'
                                  }`}
                                >
                                  <span>
                                    {sinStock
                                      ? 'Sin stock'
                                      : matrixOpen
                                        ? 'Cerrar talles'
                                        : 'Elegir talles'}
                                  </span>
                                </button>

                                {matrixOpen && (
                                  <div className="mibi-slide-down pt-1 flex flex-wrap gap-1.5">
                                    {variantesActivas.map((v) => {
                                      const disp = Math.max(0, v.stockActual - v.stockReservado);
                                      const justAdded = addedFeedback === v.codigo;
                                      return (
                                        <button
                                          key={v.codigo}
                                          type="button"
                                          disabled={disp <= 0}
                                          onClick={() => handleQuickAdd(prod, v.codigo, v.etiqueta)}
                                          title={
                                            disp > 0
                                              ? `Sumar 1 u. (${v.etiqueta}) — ${disp} disponibles`
                                              : `${v.etiqueta} sin stock`
                                          }
                                          className={`h-8 px-2.5 text-[11px] font-semibold border rounded-full inline-flex items-center gap-1 transition-all active:scale-[0.95] mibi-tabular ${
                                            disp <= 0
                                              ? 'border-[#F1DCE5] text-[#76676F] bg-[#FAF5F7] opacity-60 line-through cursor-not-allowed'
                                              : justAdded
                                                ? 'border-[#15803D] bg-[#DCFCE7] text-[#15803D]'
                                                : 'border-[#E4BDCE] bg-white text-[#1F181B] hover:bg-[#EAB0C8] hover:border-[#D993B1]'
                                          }`}
                                        >
                                          <span>{justAdded ? '¡Sumado!' : v.etiqueta}</span>
                                          {disp > 0 &&
                                            (justAdded ? (
                                              <Check className="w-3 h-3" />
                                            ) : (
                                              <Plus className="w-3 h-3 text-[#8E2F5A]" />
                                            ))}
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[12px] text-[#8E2F5A] font-medium">
                        <Link href="/tienda/ingresar" className="underline underline-offset-4">
                          Ingresá para ver precio mayorista
                        </Link>
                      </p>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Sección "Universo MIBI" con Video Real (lazy al clic) */}
      <MibiWaveDivider topColor="#FFFDFE" bottomColor="#FFF4F8" />
      <section
        ref={universoRevealRef}
        className={`relative bg-[#FFF4F8] py-12 overflow-hidden transition-opacity duration-500 ${
          universoVisible ? 'opacity-100' : 'opacity-95'
        }`}
      >
        <div className="absolute inset-0 opacity-35 pointer-events-none">
          <MibiBlushPattern idPrefix="mibi-universo" />
        </div>

        <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6">
            <div className="aspect-video w-full rounded-2xl border-2 border-[#EAB0C8] bg-white overflow-hidden shadow-[0_14px_34px_-14px_rgba(234,176,200,0.65)] relative">
              {videoPlaying ? (
                <iframe
                  src="https://www.youtube-nocookie.com/embed/XIZgK3PZcKE?autoplay=1"
                  title="Video Universo MIBI Kids"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                  allowFullScreen
                  className="w-full h-full border-0"
                />
              ) : (
                <button
                  type="button"
                  onClick={() => setVideoPlaying(true)}
                  aria-label="Reproducir video oficial de MIBI"
                  className="group relative w-full h-full block focus:outline-none"
                >
                  <img
                    src="/tienda/banners/video-mibi-poster.webp"
                    alt="Universo MIBI Kids"
                    className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
                  />
                  <div className="absolute inset-0 bg-[#1F181B]/20 group-hover:bg-[#1F181B]/10 transition-colors flex items-center justify-center">
                    <span className="relative inline-flex items-center justify-center">
                      <span className="mibi-pulse-ring absolute w-16 h-16 rounded-full bg-[#EAB0C8]" />
                      <span className="relative w-14 h-14 rounded-full bg-[#EAB0C8] border-2 border-white text-[#1F181B] inline-flex items-center justify-center shadow-[0_6px_18px_rgba(31,24,27,0.22)] group-hover:bg-[#B4527D] group-hover:text-white transition-colors">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <p className="mibi-eyebrow text-[#8E2F5A]">Universo MIBI</p>
            <h2 className="text-[24px] sm:text-[28px] font-bold mibi-display-title text-[#1F181B]">
              Calidad técnica y color pensados para disfrutar el agua
            </h2>
            <p className="text-[14px] text-[#4A3E44] leading-relaxed">
              Trabajamos cada colección junto a comercios de todo el país con reposición ágil,
              atención cercana y stock unificado en tiempo real.
            </p>
            <ul className="space-y-2.5 pt-1">
              {[
                'Diseño propio pensado para el agua y el juego',
                'Showroom y despacho desde Belgrano, CABA',
                'Atención mayorista directa por WhatsApp'
              ].map((fact) => (
                <li
                  key={fact}
                  className="flex items-center gap-2.5 bg-white border border-[#F1DCE5] rounded-xl px-4 py-2.5 text-[13px] font-medium text-[#1F181B]"
                >
                  <span className="w-5 h-5 rounded-full bg-[#FCE7F0] text-[#8E2F5A] inline-flex items-center justify-center shrink-0">
                    <Check className="w-3 h-3" />
                  </span>
                  <span>{fact}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>
      <MibiWaveDivider topColor="#FFF4F8" bottomColor="#FFFDFE" />
    </div>
  );
}
