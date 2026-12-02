'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Play,
  Plus,
  Search,
  X
} from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { buildTiendaFilterUrl, labelRubro } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { MibiBlushPattern, MibiFlowWave } from './mibi-art';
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

  // Hero carousel
  const [slideIdx, setSlideIdx] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  // Carruseles horizontales y refs
  const rubrosTrackRef = useRef<HTMLDivElement | null>(null);
  const favoritosTrackRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{ active: boolean; startX: number; scrollLeft: number }>({
    active: false,
    startX: 0,
    scrollLeft: 0
  });
  const [videoPlaying, setVideoPlaying] = useState(false);

  // Sliding pill física en barra de filtros
  const filterTrackRef = useRef<HTMLDivElement | null>(null);
  const pillBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [pillMetrics, setPillMetrics] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false
  });

  const catalogAnchorRef = useRef<HTMLElement | null>(null);
  const { ref: rubrosRevealRef, visible: rubrosVisible } = useReveal<HTMLElement>();
  const { ref: favRevealRef, visible: favVisible } = useReveal<HTMLElement>();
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

  const rubrosDisponibles = useMemo(() => rubrosCards.map((r) => r.rubro), [rubrosCards]);

  const measureSlidingPill = useCallback(() => {
    const key = rubroActivo || '__ALL__';
    const btn = pillBtnRefs.current.get(key);
    const track = filterTrackRef.current;
    if (!btn || !track) return;
    setPillMetrics({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true
    });
  }, [rubroActivo]);

  useLayoutEffect(() => {
    measureSlidingPill();
  }, [measureSlidingPill, rubrosDisponibles.length]);

  useEffect(() => {
    window.addEventListener('resize', measureSlidingPill, { passive: true });
    return () => window.removeEventListener('resize', measureSlidingPill);
  }, [measureSlidingPill]);

  // Carrusel de Novedades & Favoritos (solo en vista general sin filtros activos)
  const mostrarFavoritos =
    rubroActivo === '' && !busqueda.trim() && !soloDisponibles;

  const favoritos = useMemo(() => {
    const picked = catalogo.filter((p) => p.destacado || p.novedad);
    return (picked.length >= 6 ? picked : catalogo).slice(0, 12);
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

  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const handleQuickAdd = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    cart.addItem(codigo, 1, `${prod.nombre} (${etiqueta})`);
    setAddedFeedback(codigo);
    window.setTimeout(() => {
      setAddedFeedback((prev) => (prev === codigo ? '' : prev));
    }, 1400);
  };

  const handleSelectRubroAndScroll = (rub: string) => {
    setRubroActivo(rub);
    syncUrlParams({ rubro: rub });
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollTrackBy = (el: HTMLDivElement | null, delta: number) => {
    el?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  return (
    <div className="bg-white">
      {/* 1. Hero Full-Bleed edge-to-edge + doble ola SVG viva en el pie */}
      <section
        className="group relative w-full overflow-hidden bg-[#FDF5F8]"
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

          {/* Flechas minimalistas traslúcidas */}
          <button
            type="button"
            onClick={() => goSlide(slideIdx - 1)}
            aria-label="Banner anterior"
            className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 focus:opacity-100 absolute left-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/80 backdrop-blur-sm hover:bg-[#EAB0C8] text-[#18181B] hover:text-white items-center justify-center transition-all duration-200 active:scale-[0.95]"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            onClick={() => goSlide(slideIdx + 1)}
            aria-label="Banner siguiente"
            className="hidden sm:inline-flex opacity-0 group-hover:opacity-100 focus:opacity-100 absolute right-5 top-1/2 -translate-y-1/2 z-20 w-10 h-10 rounded-full bg-white/80 backdrop-blur-sm hover:bg-[#EAB0C8] text-[#18181B] hover:text-white items-center justify-center transition-all duration-200 active:scale-[0.95]"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          {/* Barritas finas de progreso encima de la ola */}
          <div className="absolute bottom-11 sm:bottom-14 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 px-3 py-1 rounded-full bg-white/75 backdrop-blur-sm">
            {HERO_SLIDES.map((s, i) => (
              <button
                key={s.id}
                type="button"
                onClick={() => goSlide(i)}
                aria-label={`Ver banner ${i + 1}`}
                className={`h-1.5 rounded-full transition-all duration-300 ${
                  i === slideIdx ? 'w-7 bg-[#EAB0C8]' : 'w-2 bg-[#18181B]/25 hover:bg-[#EAB0C8]'
                }`}
              />
            ))}
          </div>
        </div>

        {/* Doble ola orgánica animada fundiendo el banner hacia el lienzo blanco */}
        <div className="-mt-[34px] sm:-mt-[46px] relative z-20">
          <MibiFlowWave
            topColor="transparent"
            bottomColor="#FFFFFF"
            backColor="rgba(234, 176, 200, 0.38)"
          />
        </div>
      </section>

      {/* Saludo flotante limpio e integrado con flow */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-2 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-2.5 bg-[#FDF5F8] px-4 py-2 rounded-full">
          <h1 className="text-[14px] sm:text-[15px] font-bold text-[#18181B]">
            {cliente ? `Hola, ${cliente.nombreFantasia}` : 'MIBI Mayorista'}
          </h1>
          {cliente && descuentoCliente > 0 && (
            <span className="px-2.5 py-0.5 rounded-full bg-[#EAB0C8] text-white text-[11px] font-bold mibi-tabular">
              -{descuentoCliente}%
            </span>
          )}
          <span className="text-[12px] text-[#52525B] mibi-tabular">
            · Mínimo {formatARS(compraMinimaMontoNeto)} netos
          </span>
        </div>

        <div className="flex items-center gap-2">
          {cliente ? (
            <Link
              href="/tienda/pedido-rapido"
              className="mibi-btn-secondary h-9 min-h-[36px] px-4 py-1.5 text-[12px]"
            >
              <span>Armar pedido rápido</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          ) : (
            <Link
              href="/tienda/ingresar"
              className="mibi-btn-primary h-9 min-h-[36px] px-4 py-1.5 text-[12px]"
            >
              <span>Ingresar como mayorista</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          )}
        </div>
      </section>

      {/* 2. Burbujas Orgánicas MIBI ("Comprá por Rubro" — cero cajitas) */}
      <section
        ref={rubrosRevealRef}
        className={`max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 transition-all duration-500 ${
          rubrosVisible ? 'opacity-100 translate-y-0' : 'opacity-95 translate-y-2'
        }`}
      >
        <div className="flex items-end justify-between gap-3 mb-5">
          <div>
            <p className="mibi-eyebrow text-[#EAB0C8]">Universo MIBI</p>
            <h2 className="text-[22px] sm:text-[26px] font-bold mibi-display-title text-[#18181B]">
              Explorá por línea
            </h2>
          </div>

          <div className="hidden md:flex items-center gap-2">
            <button
              type="button"
              onClick={() => scrollTrackBy(rubrosTrackRef.current, -320)}
              aria-label="Desplazar rubros hacia atrás"
              className="w-9 h-9 rounded-full bg-[#FDF5F8] hover:bg-[#EAB0C8] text-[#18181B] hover:text-white inline-flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollTrackBy(rubrosTrackRef.current, 320)}
              aria-label="Desplazar rubros hacia adelante"
              className="w-9 h-9 rounded-full bg-[#FDF5F8] hover:bg-[#EAB0C8] text-[#18181B] hover:text-white inline-flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={rubrosTrackRef}
          className="flex gap-5 sm:gap-7 overflow-x-auto pb-3 snap-x scroll-smooth"
        >
          {rubrosCards
            .filter((r) => Boolean(r.imgUrl))
            .map((rc) => {
              const active = rubroActivo === rc.rubro;
              return (
                <button
                  key={rc.rubro}
                  type="button"
                  onClick={() => handleSelectRubroAndScroll(rc.rubro)}
                  className="group shrink-0 snap-start flex flex-col items-center text-center focus:outline-none"
                >
                  <div className="relative w-24 h-24 md:w-28 md:h-28 rounded-full p-1.5 transition-transform duration-300 group-hover:-translate-y-1.5">
                    {/* Halo giratorio rosa pastel MIBI */}
                    <span
                      aria-hidden="true"
                      className={`absolute inset-0 rounded-full transition-all duration-300 ${
                        active
                          ? 'bg-[#EAB0C8] scale-105 mibi-halo-spin'
                          : 'bg-[#F7DCE7] group-hover:bg-[#EAB0C8] group-hover:scale-105'
                      }`}
                    />
                    <div className="relative w-full h-full rounded-full overflow-hidden bg-white ring-2 ring-white">
                      <img
                        src={rc.imgUrl}
                        alt={labelRubro(rc.rubro)}
                        loading="eager"
                        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    </div>
                  </div>
                  <span
                    className={`mt-2.5 text-[12px] font-semibold transition-colors ${
                      active ? 'text-[#18181B]' : 'text-[#52525B] group-hover:text-[#18181B]'
                    }`}
                  >
                    {labelRubro(rc.rubro)}
                  </span>
                </button>
              );
            })}
        </div>
      </section>

      {/* 3. Carrusel Fluido "Novedades & Favoritos" antes de la grilla */}
      {mostrarFavoritos && favoritos.length > 0 && (
        <>
          <MibiFlowWave
            topColor="#FFFFFF"
            bottomColor="#FDF5F8"
            backColor="rgba(234, 176, 200, 0.25)"
          />
          <section
            ref={favRevealRef}
            className={`bg-[#FDF5F8] py-8 transition-opacity duration-500 ${
              favVisible ? 'opacity-100' : 'opacity-95'
            }`}
          >
            <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="mibi-eyebrow text-[#EAB0C8]">Selección de Temporada</p>
                  <h2 className="text-[22px] sm:text-[26px] font-bold mibi-display-title text-[#18181B]">
                    Novedades & Favoritos
                  </h2>
                </div>

                <div className="hidden md:flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(favoritosTrackRef.current, -360)}
                    aria-label="Favoritos anteriores"
                    className="w-9 h-9 rounded-full bg-white hover:bg-[#EAB0C8] text-[#18181B] hover:text-white inline-flex items-center justify-center shadow-[0_6px_14px_-8px_rgba(24,24,27,0.16)] transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => scrollTrackBy(favoritosTrackRef.current, 360)}
                    aria-label="Favoritos siguientes"
                    className="w-9 h-9 rounded-full bg-white hover:bg-[#EAB0C8] text-[#18181B] hover:text-white inline-flex items-center justify-center shadow-[0_6px_14px_-8px_rgba(24,24,27,0.16)] transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div
                ref={favoritosTrackRef}
                onMouseDown={(e) => {
                  const el = favoritosTrackRef.current;
                  if (!el) return;
                  dragStateRef.current = {
                    active: true,
                    startX: e.pageX - el.offsetLeft,
                    scrollLeft: el.scrollLeft
                  };
                }}
                onMouseLeave={() => {
                  dragStateRef.current.active = false;
                }}
                onMouseUp={() => {
                  dragStateRef.current.active = false;
                }}
                onMouseMove={(e) => {
                  const el = favoritosTrackRef.current;
                  if (!el || !dragStateRef.current.active) return;
                  const x = e.pageX - el.offsetLeft;
                  el.scrollLeft = dragStateRef.current.scrollLeft - (x - dragStateRef.current.startX);
                }}
                className="flex gap-5 overflow-x-auto pb-2 snap-x scroll-smooth cursor-grab active:cursor-grabbing"
              >
                {favoritos.map((prod) => {
                  const img1 = prod.imagenes[0]?.url;
                  const precio = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
                  return (
                    <Link
                      key={`fav_${prod.idGrupo}`}
                      href={`/tienda/producto/${prod.slug}`}
                      className="group shrink-0 snap-start w-[210px] sm:w-[245px] flex flex-col"
                    >
                      <div className="relative aspect-[4/5] w-full rounded-[26px] bg-white overflow-hidden shadow-[0_10px_28px_-14px_rgba(234,176,200,0.6)]">
                        {img1 ? (
                          <img
                            src={img1}
                            alt={prod.nombre}
                            loading="eager"
                            className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-[13px] font-semibold text-[#71717A] mibi-tabular">
                            Art. {prod.idGrupo}
                          </div>
                        )}
                        {prod.novedad && (
                          <span className="absolute top-3 left-3 px-2.5 py-0.5 rounded-full bg-[#EAB0C8] text-white text-[10px] font-bold uppercase tracking-[0.06em]">
                            Nuevo
                          </span>
                        )}
                      </div>
                      <div className="pt-3 px-1 space-y-0.5">
                        <p className="text-[11px] font-medium text-[#71717A]">
                          {labelRubro(prod.rubro)}
                        </p>
                        <p className="text-[14px] font-semibold text-[#18181B] group-hover:text-[#52525B] line-clamp-1">
                          {prod.nombre}
                        </p>
                        {cliente && (
                          <p className="text-[15px] font-bold text-[#18181B] mibi-tabular">
                            {formatARS(precio)}{' '}
                            <span className="text-[11px] font-normal text-[#71717A]">+ IVA</span>
                          </p>
                        )}
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          </section>
          <MibiFlowWave
            topColor="#FDF5F8"
            bottomColor="#FFFFFF"
            backColor="rgba(234, 176, 200, 0.25)"
          />
        </>
      )}

      {/* 4. Barra flotante minimalista con Sliding Pill Física */}
      <section ref={catalogAnchorRef} className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 pb-3 space-y-4">
        <div className="overflow-x-auto pb-1">
          <div
            ref={filterTrackRef}
            className="relative inline-flex items-center gap-1 p-1.5 rounded-full bg-[#FDF5F8]"
          >
            {/* Pastilla rosa deslizante con curva elástica */}
            {pillMetrics.ready && (
              <span
                aria-hidden="true"
                className="absolute top-1.5 bottom-1.5 rounded-full bg-[#EAB0C8] shadow-[0_6px_16px_-6px_rgba(234,176,200,0.9)] transition-[transform,width] duration-300"
                style={{
                  width: `${pillMetrics.width}px`,
                  transform: `translate3d(${pillMetrics.left}px, 0, 0)`,
                  transitionTimingFunction: 'cubic-bezier(0.34, 1.3, 0.64, 1)'
                }}
              />
            )}

            <button
              ref={(el) => {
                if (el) pillBtnRefs.current.set('__ALL__', el);
                else pillBtnRefs.current.delete('__ALL__');
              }}
              type="button"
              onClick={() => {
                setRubroActivo('');
                syncUrlParams({ rubro: '' });
              }}
              className={`relative z-10 px-4 py-1.5 text-[12px] whitespace-nowrap rounded-full transition-colors ${
                rubroActivo === ''
                  ? 'text-white font-bold'
                  : 'text-[#52525B] font-semibold hover:text-[#18181B]'
              }`}
            >
              Todos ({catalogo.length})
            </button>

            {rubrosDisponibles.map((rub) => {
              const active = rubroActivo === rub;
              return (
                <button
                  key={rub}
                  ref={(el) => {
                    if (el) pillBtnRefs.current.set(rub, el);
                    else pillBtnRefs.current.delete(rub);
                  }}
                  type="button"
                  onClick={() => {
                    setRubroActivo(rub);
                    syncUrlParams({ rubro: rub });
                  }}
                  className={`relative z-10 px-4 py-1.5 text-[12px] whitespace-nowrap rounded-full transition-colors ${
                    active
                      ? 'text-white font-bold'
                      : 'text-[#52525B] font-semibold hover:text-[#18181B]'
                  }`}
                >
                  {labelRubro(rub)}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-3 flex-wrap">
            <div className="relative w-full sm:w-[290px]">
              <Search className="w-3.5 h-3.5 text-[#71717A] absolute left-4 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => {
                  const val = e.target.value;
                  setBusqueda(val);
                  syncUrlParams({ q: val });
                }}
                placeholder="Filtrar por código o artículo..."
                className="mibi-input h-10 min-h-[40px] pl-10 pr-4 py-1.5 text-[13px] rounded-full"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-[12px] font-semibold text-[#18181B] cursor-pointer select-none px-4 py-2 rounded-full bg-[#FDF5F8] hover:bg-[#F7DCE7] transition-colors">
              <input
                type="checkbox"
                checked={soloDisponibles}
                onChange={(e) => {
                  const val = e.target.checked;
                  setSoloDisponibles(val);
                  syncUrlParams({ disponibles: val });
                }}
                className="w-4 h-4 accent-[#EAB0C8]"
              />
              <span>Solo con stock</span>
            </label>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3">
            <span className="text-[12px] font-semibold text-[#52525B] mibi-tabular">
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
              className="h-10 px-4 rounded-full bg-[#FDF5F8] text-[12px] font-semibold text-[#18181B] focus:outline-none focus:ring-2 focus:ring-[#EAB0C8]/50"
            >
              <option value="destacados">Orden: Destacados</option>
              <option value="codigo">Orden: Código</option>
              <option value="precio_asc">Precio: menor a mayor</option>
              <option value="precio_desc">Precio: mayor a menor</option>
            </select>
          </div>
        </div>
      </section>

      {/* 5. Grilla Fluida de Fotos Libres (Cero cajas encerradas!) */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        {filtrados.length === 0 ? (
          <div className="rounded-[28px] bg-[#FDF5F8] py-16 px-6 text-center space-y-3">
            <p className="text-[15px] font-semibold text-[#18181B]">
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
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-10">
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
              const staggerDelayMs = (idx % 4) * 60;

              return (
                <article
                  key={prod.idGrupo}
                  style={{ animationDelay: `${staggerDelayMs}ms` }}
                  className="mibi-fade-up group flex flex-col"
                >
                  {/* Foto libre flotando sobre blanco (rounded-[26px], cero marco cuadrado) */}
                  <div className="relative aspect-[4/5] w-full rounded-[26px] bg-[#FDF5F8] overflow-hidden">
                    <Link
                      href={`/tienda/producto/${prod.slug}`}
                      className="block w-full h-full"
                    >
                      {primaryImg ? (
                        <>
                          <img
                            src={primaryImg}
                            alt={prod.nombre}
                            loading={idx < 8 ? 'eager' : 'lazy'}
                            className={`w-full h-full object-cover transition-all duration-500 group-hover:scale-[1.04] ${
                              secondaryImg ? 'group-hover:opacity-0' : ''
                            }`}
                          />
                          {secondaryImg && (
                            <img
                              src={secondaryImg}
                              alt=""
                              loading="lazy"
                              className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 group-hover:scale-[1.04] transition-all duration-500"
                            />
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <span className="mibi-eyebrow text-[#52525B]">
                            {labelRubro(prod.rubro)}
                          </span>
                          <span className="mt-1 text-[16px] font-bold text-[#18181B] mibi-tabular">
                            Art. {prod.idGrupo}
                          </span>
                        </div>
                      )}
                    </Link>

                    {/* Badges cápsula suaves sin ruido */}
                    <div className="absolute top-3 left-3 flex flex-col gap-1 pointer-events-none">
                      {sinStock && (
                        <span className="px-2.5 py-0.5 bg-white/90 backdrop-blur-sm text-[#71717A] text-[10px] font-semibold uppercase tracking-[0.06em] rounded-full">
                          Sin stock
                        </span>
                      )}
                      {!sinStock && prod.novedad && (
                        <span className="px-2.5 py-0.5 bg-[#EAB0C8] text-white text-[10px] font-bold uppercase tracking-[0.06em] rounded-full">
                          Nuevo
                        </span>
                      )}
                      {!sinStock && !prod.novedad && cliente && descuentoCliente > 0 && (
                        <span className="px-2.5 py-0.5 bg-white/90 backdrop-blur-sm text-[#18181B] text-[10px] font-bold rounded-full mibi-tabular">
                          -{descuentoCliente}%
                        </span>
                      )}
                    </div>

                    {/* Quick-Add flotante con flow (hover desktop / + circular móvil) */}
                    {cliente && variantesActivas.length > 0 && !sinStock && !matrixOpen && (
                      <>
                        {variantesActivas.length === 1 ? (
                          (() => {
                            const v = variantesActivas[0]!;
                            const justAdded = addedFeedback === v.codigo;
                            return (
                              <>
                                {/* Desktop barra deslizante al pie de la foto */}
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdd(prod, v.codigo, v.etiqueta)}
                                  className={`hidden md:inline-flex opacity-0 translate-y-3 group-hover:opacity-100 group-hover:translate-y-0 focus:opacity-100 focus:translate-y-0 transition-all duration-300 absolute bottom-3 left-3 right-3 h-10 rounded-full items-center justify-center gap-1.5 text-[12px] font-bold shadow-[0_8px_20px_-6px_rgba(24,24,27,0.2)] active:scale-[0.96] ${
                                    justAdded
                                      ? 'bg-[#DCFCE7] text-[#15803D]'
                                      : 'bg-white/95 backdrop-blur-sm hover:bg-[#EAB0C8] text-[#18181B] hover:text-white'
                                  }`}
                                >
                                  {justAdded ? (
                                    <>
                                      <Check className="w-3.5 h-3.5" />
                                      <span>¡Sumado!</span>
                                    </>
                                  ) : (
                                    <>
                                      <Plus className="w-3.5 h-3.5" />
                                      <span>Sumar {v.etiqueta}</span>
                                    </>
                                  )}
                                </button>

                                {/* Móvil botón circular discreto en esquina */}
                                <button
                                  type="button"
                                  onClick={() => handleQuickAdd(prod, v.codigo, v.etiqueta)}
                                  aria-label={`Sumar ${prod.nombre}`}
                                  className={`md:hidden absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full inline-flex items-center justify-center shadow-[0_6px_16px_rgba(24,24,27,0.16)] active:scale-[0.94] transition-colors ${
                                    justAdded
                                      ? 'bg-[#DCFCE7] text-[#15803D]'
                                      : 'bg-white/95 text-[#18181B]'
                                  }`}
                                >
                                  {justAdded ? (
                                    <Check className="w-4 h-4" />
                                  ) : (
                                    <Plus className="w-4 h-4" />
                                  )}
                                </button>
                              </>
                            );
                          })()
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => setOpenMatrixId(prod.idGrupo)}
                              className="hidden md:inline-flex opacity-0 translate-y-3 group-hover:opacity-100 group-hover:translate-y-0 focus:opacity-100 focus:translate-y-0 transition-all duration-300 absolute bottom-3 left-3 right-3 h-10 rounded-full bg-white/95 backdrop-blur-sm hover:bg-[#EAB0C8] text-[#18181B] hover:text-white items-center justify-center gap-1.5 text-[12px] font-bold shadow-[0_8px_20px_-6px_rgba(24,24,27,0.2)] active:scale-[0.96]"
                            >
                              <Plus className="w-3.5 h-3.5" />
                              <span>Elegir talles</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => setOpenMatrixId(prod.idGrupo)}
                              aria-label={`Elegir talles de ${prod.nombre}`}
                              className="md:hidden absolute bottom-2.5 right-2.5 w-10 h-10 rounded-full bg-white/95 text-[#18181B] inline-flex items-center justify-center shadow-[0_6px_16px_rgba(24,24,27,0.16)] active:scale-[0.94]"
                            >
                              <Plus className="w-4 h-4" />
                            </button>
                          </>
                        )}
                      </>
                    )}

                    {/* Popover flotante de talles sobre la foto (sin romper altura de la fila!) */}
                    {cliente && matrixOpen && (
                      <div className="mibi-slide-down absolute inset-x-2.5 bottom-2.5 z-20 rounded-[20px] bg-white/95 backdrop-blur-md p-3 shadow-[0_14px_30px_-8px_rgba(24,24,27,0.25)] space-y-2">
                        <div className="flex items-center justify-between text-[11px] font-bold text-[#18181B]">
                          <span>Sumar talle</span>
                          <button
                            type="button"
                            onClick={() => setOpenMatrixId(null)}
                            aria-label="Cerrar talles"
                            className="p-1 rounded-full hover:bg-[#F7DCE7]"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {variantesActivas.map((v) => {
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const justAdded = addedFeedback === v.codigo;
                            return (
                              <button
                                key={v.codigo}
                                type="button"
                                disabled={disp <= 0}
                                onClick={() => handleQuickAdd(prod, v.codigo, v.etiqueta)}
                                className={`h-8 px-2.5 text-[11px] font-semibold rounded-full inline-flex items-center gap-1 transition-all active:scale-[0.95] mibi-tabular ${
                                  disp <= 0
                                    ? 'bg-[#FDF5F8] text-[#71717A] opacity-55 line-through cursor-not-allowed'
                                    : justAdded
                                      ? 'bg-[#DCFCE7] text-[#15803D]'
                                      : 'bg-[#FDF5F8] text-[#18181B] hover:bg-[#EAB0C8] hover:text-white'
                                }`}
                              >
                                <span>{justAdded ? '¡Sumado!' : v.etiqueta}</span>
                                {disp > 0 &&
                                  (justAdded ? (
                                    <Check className="w-3 h-3" />
                                  ) : (
                                    <Plus className="w-3 h-3" />
                                  ))}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Información aérea y libre debajo de la foto (sin caja encerrada) */}
                  <div className="pt-3 px-1 space-y-1">
                    <p className="text-[11px] font-medium text-[#71717A]">
                      {labelRubro(prod.rubro)} · Art. {prod.idGrupo}
                    </p>
                    <Link
                      href={`/tienda/producto/${prod.slug}`}
                      className="block text-[14px] font-semibold text-[#18181B] hover:text-[#52525B] transition-colors line-clamp-2"
                    >
                      {prod.nombre}
                    </Link>
                    {cliente ? (
                      <div className="flex items-baseline gap-2 flex-wrap pt-0.5">
                        <span className="text-[16px] font-bold text-[#18181B] mibi-tabular">
                          {formatARS(precioFinal)}
                        </span>
                        {(descuentoCliente > 0 || tieneDescuentoLista) && (
                          <span className="text-[12px] text-[#71717A] line-through mibi-tabular">
                            {formatARS(
                              descuentoCliente > 0
                                ? prod.precioNeto
                                : (prod.precioListaAnterior ?? prod.precioNeto)
                            )}
                          </span>
                        )}
                        <span className="text-[11px] text-[#71717A]">+ IVA</span>
                      </div>
                    ) : (
                      <p className="text-[12px] font-semibold text-[#18181B]">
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

      {/* 6. Sección "Universo MIBI" con Video Real (lazy al clic) */}
      <MibiFlowWave
        topColor="#FFFFFF"
        bottomColor="#FDF5F8"
        backColor="rgba(234, 176, 200, 0.25)"
      />
      <section
        ref={universoRevealRef}
        className={`relative bg-[#FDF5F8] py-12 overflow-hidden transition-opacity duration-500 ${
          universoVisible ? 'opacity-100' : 'opacity-95'
        }`}
      >
        <div className="absolute inset-0 opacity-25 pointer-events-none">
          <MibiBlushPattern idPrefix="mibi-universo" />
        </div>

        <div className="relative max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6">
            <div className="aspect-video w-full rounded-[28px] bg-white overflow-hidden shadow-[0_18px_42px_-16px_rgba(234,176,200,0.75)] relative">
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
                  <div className="absolute inset-0 bg-[#18181B]/15 group-hover:bg-[#18181B]/10 transition-colors flex items-center justify-center">
                    <span className="relative inline-flex items-center justify-center">
                      <span className="mibi-pulse-ring absolute w-16 h-16 rounded-full bg-[#EAB0C8]" />
                      <span className="relative w-14 h-14 rounded-full bg-[#EAB0C8] text-white inline-flex items-center justify-center shadow-[0_8px_20px_rgba(24,24,27,0.22)] group-hover:bg-[#DF9AB8] transition-colors">
                        <Play className="w-5 h-5 fill-current ml-0.5" />
                      </span>
                    </span>
                  </div>
                </button>
              )}
            </div>
          </div>

          <div className="lg:col-span-6 space-y-4">
            <p className="mibi-eyebrow text-[#52525B]">Universo MIBI</p>
            <h2 className="text-[24px] sm:text-[30px] font-bold mibi-display-title text-[#18181B]">
              Calidad técnica y color pensados para disfrutar el agua
            </h2>
            <p className="text-[14px] text-[#52525B] leading-relaxed">
              Trabajamos cada colección junto a comercios de todo el país con reposición ágil,
              atención cercana y stock unificado en tiempo real.
            </p>
            <div className="flex flex-col gap-2.5 pt-1">
              {[
                'Diseño propio pensado para el agua y el juego',
                'Showroom y despacho desde Belgrano, CABA',
                'Atención mayorista directa por WhatsApp'
              ].map((fact) => (
                <div
                  key={fact}
                  className="inline-flex items-center gap-3 bg-white/90 rounded-full px-4 py-2.5 text-[13px] font-semibold text-[#18181B] shadow-[0_6px_18px_-12px_rgba(24,24,27,0.12)]"
                >
                  <span className="w-6 h-6 rounded-full bg-[#F7DCE7] text-[#18181B] inline-flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                  <span>{fact}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
      <MibiFlowWave
        topColor="#FDF5F8"
        bottomColor="#FFFFFF"
        backColor="rgba(234, 176, 200, 0.25)"
      />
    </div>
  );
}
