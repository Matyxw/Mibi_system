'use client';

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  LayoutGrid,
  Minus,
  Play,
  Plus,
  Search,
  TableProperties,
  X
} from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { buildTiendaFilterUrl, labelRubro, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { MibiShowroomStamp, MibiSwissHairlineRule } from './mibi-art';

interface CatalogoGridProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
  compraMinimaMontoNeto: number;
}

type OrdenCatalogo = 'destacados' | 'precio_asc' | 'precio_desc' | 'codigo';
type VistaCatalogoModo = 'showroom' | 'linesheet';

interface LookbookScene {
  id: string;
  code: string;
  title: string;
  caption: string;
  img: string;
  objectPos: string;
  rubroFilter: string;
}

const LOOKBOOK_SCENES: LookbookScene[] = [
  {
    id: '01',
    code: 'ESCENA 01 / 03',
    title: 'Chalecos de Flotación Técnica',
    caption: 'Colección Agua 26/27 · Paneles de flotación retirable con moldería anatómica.',
    img: '/tienda/productos/chaleco-bug-flotacion-retirable-6540-6568-3.webp',
    objectPos: 'object-center',
    rubroFilter: 'CH'
  },
  {
    id: '02',
    code: 'ESCENA 02 / 03',
    title: 'Ponchos & Microfibra de Playa',
    caption: 'Secado rápido 60×60 cm y estampas propias diseñadas para exhibición en local.',
    img: '/tienda/productos/poncho-shark-60x60-6514-2.webp',
    objectPos: 'object-top',
    rubroFilter: 'PONCHOS'
  },
  {
    id: '03',
    code: 'ESCENA 03 / 03',
    title: 'Antiparras & Línea Verano',
    caption: 'Antiparras siliconadas con ajuste rápido y packaging individual para retail.',
    img: '/tienda/productos/antiparras-siren-6536-3.webp',
    objectPos: 'object-top',
    rubroFilter: 'ANTI'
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
  const [vistaModo, setVistaModo] = useState<VistaCatalogoModo>('showroom');
  const [addedFeedback, setAddedFeedback] = useState<string>('');
  const [openMobileMatrixId, setOpenMobileMatrixId] = useState<string | null>(null);

  // Lookbook Editorial interactivo
  const [sceneIdx, setSceneIdx] = useState(0);
  const [lookbookPaused, setLookbookPaused] = useState(false);
  const touchStartX = useRef<number | null>(null);

  // Carruseles horizontales y refs
  const rubrosTrackRef = useRef<HTMLDivElement | null>(null);
  const favoritosTrackRef = useRef<HTMLDivElement | null>(null);
  const lineSheetInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const [videoPlaying, setVideoPlaying] = useState(false);

  // Píldora deslizante elástica sobre rubros
  const filterTrackRef = useRef<HTMLDivElement | null>(null);
  const pillBtnRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const [pillMetrics, setPillMetrics] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false
  });

  const catalogAnchorRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (lookbookPaused) return;
    const timer = window.setInterval(() => {
      setSceneIdx((prev) => (prev + 1) % LOOKBOOK_SCENES.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [lookbookPaused]);

  // Atajo tecla V para alternar Showroom <-> Line Sheet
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
        setVistaModo((prev) => (prev === 'showroom' ? 'linesheet' : 'showroom'));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const goScene = (nextIdx: number) => {
    setSceneIdx((nextIdx + LOOKBOOK_SCENES.length) % LOOKBOOK_SCENES.length);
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

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of cart.items) {
      map.set(it.codigo.toUpperCase(), it.cantidad);
    }
    return map;
  }, [cart.items]);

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

  const mostrarFavoritos =
    vistaModo === 'showroom' && rubroActivo === '' && !busqueda.trim() && !soloDisponibles;

  const favoritos = useMemo(() => {
    const picked = catalogo.filter((p) => p.destacado || p.novedad);
    return (picked.length >= 6 ? picked : catalogo).slice(0, 8);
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

  const orderedLineSheetCodes = useMemo(() => {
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

  const handleQuickAddSingle = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    cart.addItem(codigo, 1, `${prod.nombre} (${etiqueta})`);
    setAddedFeedback(codigo);
    window.setTimeout(() => {
      setAddedFeedback((prev) => (prev === codigo ? '' : prev));
    }, 1200);
  };

  const handleAddCurvaBalanceada = (prod: ProductoTiendaDTO, porVariante = 2) => {
    const entries: CarritoItemEntrada[] = [];
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      if (disp <= 0) continue;
      const current = cartQtyMap.get(v.codigo.toUpperCase()) ?? 0;
      const disponibleParaSumar = disp - current;
      const toAdd = Math.min(porVariante, disponibleParaSumar);
      if (toAdd > 0) {
        entries.push({ codigo: v.codigo, cantidad: toAdd });
      }
    }
    if (entries.length > 0) {
      cart.addMany(entries, `Curva ${prod.nombre}`);
      setAddedFeedback(`CURVA_${prod.idGrupo}`);
      window.setTimeout(() => {
        setAddedFeedback((prev) => (prev === `CURVA_${prod.idGrupo}` ? '' : prev));
      }, 1300);
    }
  };

  const scrollToCatalogo = () => {
    catalogAnchorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleSelectRubroAndScroll = (rub: string) => {
    setRubroActivo(rub);
    syncUrlParams({ rubro: rub });
    scrollToCatalogo();
  };

  const scrollTrackBy = (el: HTMLDivElement | null, delta: number) => {
    el?.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const activeScene = LOOKBOOK_SCENES[sceneIdx] ?? LOOKBOOK_SCENES[0]!;

  return (
    <div className="bg-white">
      {/* 1. Hero Editorial Split de Showroom (12 cols, cero banners retail "3 cuotas") */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 pt-6 lg:pt-8 pb-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Izquierda (5 cols): Bienvenida privada + condiciones comerciales */}
          <div className="lg:col-span-5 rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 sm:p-8 flex flex-col justify-between gap-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <p className="sr-eyebrow text-[#46464D]">PRIVATE SHOWROOM · COLEC. 26/27</p>
                <MibiShowroomStamp label="ACCESO B2B" />
              </div>

              <h1 className="text-[28px] sm:text-[34px] font-medium leading-[1.12] sr-display-title text-[#111113]">
                {cliente ? `Hola, ${cliente.nombreFantasia}.` : 'MIBI Kids.'}
                <span className="block font-normal text-[#46464D] mt-1">
                  Colección Mayorista.
                </span>
              </h1>

              <p className="text-[13px] text-[#46464D] leading-relaxed">
                Selección completa de temporada verano e indumentaria de agua con disponibilidad
                unificada por talle y reposición directa.
              </p>
            </div>

            {/* Bloque técnico suizo 1px con 3 condiciones reales del cliente */}
            <div className="space-y-4">
              <div className="border border-[#EAE7E3] bg-white rounded-[3px] divide-y divide-[#EAE7E3] sr-mono text-[12px]">
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#6E6E77]">Bonificación comercial</span>
                  <span className="font-semibold text-[#111113]">
                    {cliente && descuentoCliente > 0
                      ? `-${descuentoCliente}% sobre lista`
                      : 'Lista neta mayorista'}
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#6E6E77]">Mínimo mayorista</span>
                  <span className="font-semibold text-[#111113]">
                    {formatARS(compraMinimaMontoNeto)} netos
                  </span>
                </div>
                <div className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <span className="text-[#6E6E77]">Despacho y logística</span>
                  <span className="font-semibold text-[#111113]">Belgrano, CABA · País</span>
                </div>
              </div>

              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setVistaModo('showroom');
                    scrollToCatalogo();
                  }}
                  className="sr-btn-pink flex-1 sm:flex-none"
                >
                  <span>Explorar colección</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setVistaModo('linesheet');
                    scrollToCatalogo();
                  }}
                  className="sr-btn-outline flex-1 sm:flex-none"
                >
                  <TableProperties className="w-3.5 h-3.5" />
                  <span>Modo Line Sheet</span>
                </button>
              </div>
            </div>
          </div>

          {/* Derecha (7 cols): Lookbook Editorial Interactivo (3 escenas curadas con sr-curtain) */}
          <div
            className="lg:col-span-7 flex flex-col border border-[#EAE7E3] rounded-[4px] bg-[#FBF9F7] overflow-hidden"
            onMouseEnter={() => setLookbookPaused(true)}
            onMouseLeave={() => setLookbookPaused(false)}
            onTouchStart={(e) => {
              touchStartX.current = e.changedTouches[0]?.clientX ?? null;
            }}
            onTouchEnd={(e) => {
              const start = touchStartX.current;
              const end = e.changedTouches[0]?.clientX ?? null;
              touchStartX.current = null;
              if (start !== null && end !== null && Math.abs(end - start) > 40) {
                goScene(end < start ? sceneIdx + 1 : sceneIdx - 1);
              }
            }}
          >
            <div className="relative flex-1 min-h-[290px] sm:min-h-[360px] lg:min-h-[380px] overflow-hidden bg-[#FBF9F7]">
              <img
                key={activeScene.img}
                src={activeScene.img}
                alt={activeScene.title}
                className={`sr-curtain w-full h-full object-cover ${activeScene.objectPos}`}
              />

              {/* Contador suizo superior */}
              <div className="absolute top-3 left-3 px-2.5 py-1 rounded-[3px] bg-white/[0.92] border border-[#EAE7E3] sr-mono text-[11px] font-semibold text-[#111113]">
                {activeScene.code}
              </div>

              {/* Flechas mínimas */}
              <div className="absolute top-3 right-3 flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => goScene(sceneIdx - 1)}
                  aria-label="Escena editorial anterior"
                  className="w-8 h-8 rounded-[3px] bg-white/[0.92] border border-[#EAE7E3] hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => goScene(sceneIdx + 1)}
                  aria-label="Escena editorial siguiente"
                  className="w-8 h-8 rounded-[3px] bg-white/[0.92] border border-[#EAE7E3] hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Pie técnico del Lookbook */}
            <div className="px-5 py-3.5 bg-white border-t border-[#EAE7E3] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[14px] font-semibold text-[#111113] truncate">
                  {activeScene.title}
                </p>
                <p className="text-[12px] text-[#46464D] truncate">{activeScene.caption}</p>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <div className="flex items-center gap-1.5">
                  {LOOKBOOK_SCENES.map((sc, i) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => goScene(i)}
                      aria-label={`Ver escena ${sc.id}`}
                      className={`sr-mono text-[11px] px-2 py-0.5 rounded-[3px] border transition-colors ${
                        i === sceneIdx
                          ? 'bg-[#F4B6CE] border-[#111113] text-[#111113] font-semibold'
                          : 'bg-[#FBF9F7] border-[#EAE7E3] text-[#46464D] hover:border-[#111113]'
                      }`}
                    >
                      {sc.id}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => handleSelectRubroAndScroll(activeScene.rubroFilter)}
                  className="text-[12px] font-semibold text-[#111113] underline decoration-[#F4B6CE] decoration-2 underline-offset-4 hover:text-[#46464D]"
                >
                  Ver línea
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Índice Editorial de Rubros (mini-lookbooks 4:5, cero burbujas) */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-6">
        <MibiSwissHairlineRule className="mb-6" />
        <div className="flex items-end justify-between gap-3 mb-4">
          <div>
            <p className="sr-eyebrow text-[#46464D]">Índice de Colección</p>
            <h2 className="text-[20px] sm:text-[24px] font-medium sr-display-title text-[#111113]">
              Líneas & Categorías
            </h2>
          </div>

          <div className="hidden md:flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => scrollTrackBy(rubrosTrackRef.current, -320)}
              aria-label="Desplazar líneas hacia atrás"
              className="w-8 h-8 rounded-[3px] border border-[#EAE7E3] bg-white hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => scrollTrackBy(rubrosTrackRef.current, 320)}
              aria-label="Desplazar líneas hacia adelante"
              className="w-8 h-8 rounded-[3px] border border-[#EAE7E3] bg-white hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div
          ref={rubrosTrackRef}
          className="flex gap-3.5 overflow-x-auto pb-2 snap-x scroll-smooth"
        >
          {rubrosCards
            .filter((r) => Boolean(r.imgUrl))
            .map((rc) => {
              const active = rubroActivo === rc.rubro;
              return (
                <button
                  key={rc.rubro}
                  type="button"
                  onClick={() => handleSelectRubroAndScroll(active ? '' : rc.rubro)}
                  className={`group shrink-0 snap-start w-[124px] sm:w-[144px] rounded-[3px] border p-1.5 text-left transition-colors focus:outline-none ${
                    active
                      ? 'border-[#F4B6CE] bg-[#FDF2F7]'
                      : 'border-[#EAE7E3] bg-white hover:border-[#111113]'
                  }`}
                >
                  <div className="aspect-[4/5] w-full rounded-[3px] overflow-hidden bg-[#FBF9F7]">
                    <img
                      src={rc.imgUrl}
                      alt={labelRubro(rc.rubro)}
                      loading="eager"
                      className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                    />
                  </div>
                  <div className="pt-2 px-0.5 flex items-baseline justify-between gap-1">
                    <span className="text-[12px] font-medium text-[#111113] truncate">
                      {labelRubro(rc.rubro)}
                    </span>
                    <span className="sr-mono text-[10px] text-[#6E6E77] shrink-0">
                      {rc.count}
                    </span>
                  </div>
                </button>
              );
            })}
        </div>
      </section>

      {/* 3. Franja Selección de Temporada (numeración suiza 01..08 en vista Todos) */}
      {mostrarFavoritos && favoritos.length > 0 && (
        <section className="bg-[#FBF9F7] border-y border-[#EAE7E3] py-8 my-2">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 space-y-5">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="sr-eyebrow text-[#46464D]">Curaduría 26/27</p>
                <h2 className="text-[20px] sm:text-[24px] font-medium sr-display-title text-[#111113]">
                  Selección de Temporada
                </h2>
              </div>

              <div className="hidden md:flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => scrollTrackBy(favoritosTrackRef.current, -360)}
                  aria-label="Selección anterior"
                  className="w-8 h-8 rounded-[3px] border border-[#EAE7E3] bg-white hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => scrollTrackBy(favoritosTrackRef.current, 360)}
                  aria-label="Selección siguiente"
                  className="w-8 h-8 rounded-[3px] border border-[#EAE7E3] bg-white hover:border-[#111113] text-[#111113] inline-flex items-center justify-center transition-colors"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div
              ref={favoritosTrackRef}
              className="flex gap-4 overflow-x-auto pb-2 snap-x scroll-smooth"
            >
              {favoritos.map((prod, idx) => {
                const img1 = prod.imagenes[0]?.url;
                const precio = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
                const numCode = String(idx + 1).padStart(2, '0');
                return (
                  <Link
                    key={`sel_${prod.idGrupo}`}
                    href={`/tienda/producto/${prod.slug}`}
                    className="group shrink-0 snap-start w-[196px] sm:w-[228px] flex flex-col"
                  >
                    <div className="relative aspect-[4/5] w-full rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden">
                      {img1 ? (
                        <img
                          src={img1}
                          alt={prod.nombre}
                          loading="eager"
                          className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.035]"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center sr-mono text-[12px] text-[#6E6E77]">
                          {prod.idGrupo}
                        </div>
                      )}
                      <span className="sr-mono absolute top-2.5 left-2.5 px-2 py-0.5 rounded-[3px] bg-white/[0.94] border border-[#EAE7E3] text-[#111113] text-[10px] font-semibold">
                        {numCode}
                      </span>
                      {prod.novedad && (
                        <span className="sr-mono absolute top-2.5 right-2.5 px-2 py-0.5 rounded-[3px] bg-[#F4B6CE] text-[#111113] text-[10px] font-semibold">
                          NUEVO
                        </span>
                      )}
                    </div>
                    <div className="pt-2.5 space-y-0.5">
                      <p className="sr-mono text-[10px] text-[#6E6E77]">
                        {labelRubro(prod.rubro)} · {prod.idGrupo}
                      </p>
                      <p className="text-[13px] font-medium text-[#111113] group-hover:underline underline-offset-4 line-clamp-1">
                        {prod.nombre}
                      </p>
                      {cliente && (
                        <p className="sr-mono text-[13px] font-semibold text-[#111113]">
                          {formatARS(precio)} <span className="text-[10px] text-[#6E6E77]">+ IVA</span>
                        </p>
                      )}
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>
        </section>
      )}

      {/* 4. Barra Sticky de Filtros + Switch Morphing [ Showroom | Line Sheet ] */}
      <section
        id="catalogo-showroom"
        ref={catalogAnchorRef}
        className="sticky top-[56px] z-20 bg-white/[0.96] backdrop-blur-md border-b border-[#EAE7E3]"
      >
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-3 space-y-3">
          {/* Píldoras con Sliding Pill física */}
          <div className="overflow-x-auto pb-1">
            <div
              ref={filterTrackRef}
              className="relative inline-flex items-center gap-1 p-1 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7]"
            >
              {pillMetrics.ready && (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-[3px] bg-[#F4B6CE] transition-all duration-300"
                  style={{
                    width: `${pillMetrics.width}px`,
                    transform: `translate3d(${pillMetrics.left}px, 0, 0)`,
                    transitionTimingFunction: 'cubic-bezier(0.16, 1, 0.3, 1)'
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
                className={`relative z-10 px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap rounded-[3px] transition-colors ${
                  rubroActivo === '' ? 'text-[#111113]' : 'text-[#46464D] hover:text-[#111113]'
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
                    className={`relative z-10 px-3 py-1.5 text-[12px] font-semibold whitespace-nowrap rounded-[3px] transition-colors ${
                      active ? 'text-[#111113]' : 'text-[#46464D] hover:text-[#111113]'
                    }`}
                  >
                    {labelRubro(rub)}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Controles + Switch Showroom | Line Sheet (atajo V) */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative w-full sm:w-[270px]">
                <Search className="w-3.5 h-3.5 text-[#6E6E77] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => {
                    const v = e.target.value;
                    setBusqueda(v);
                    syncUrlParams({ q: v });
                  }}
                  placeholder="Filtrar nombre o código..."
                  className="sr-input h-9 min-h-[36px] pl-9 pr-8 py-1 text-[12px]"
                />
                {busqueda && (
                  <button
                    type="button"
                    onClick={() => {
                      setBusqueda('');
                      syncUrlParams({ q: '' });
                    }}
                    aria-label="Limpiar búsqueda"
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#6E6E77] hover:text-[#111113]"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <label className="inline-flex items-center gap-2 h-9 px-3 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] text-[12px] font-medium text-[#111113] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={soloDisponibles}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setSoloDisponibles(checked);
                    syncUrlParams({ disponibles: checked });
                  }}
                  className="w-3.5 h-3.5 accent-[#111113]"
                />
                <span>Solo con stock</span>
              </label>

              <select
                value={orden}
                onChange={(e) => {
                  const nextOrd = e.target.value as OrdenCatalogo;
                  setOrden(nextOrd);
                  syncUrlParams({ orden: nextOrd });
                }}
                aria-label="Ordenar prendas"
                className="h-9 px-3 rounded-[3px] border border-[#EAE7E3] bg-white text-[12px] font-medium text-[#111113] focus:outline-none focus:border-[#111113]"
              >
                <option value="destacados">Destacados</option>
                <option value="precio_asc">Menor precio</option>
                <option value="precio_desc">Mayor precio</option>
                <option value="codigo">Por código</option>
              </select>
            </div>

            <div className="flex items-center justify-between lg:justify-end gap-3">
              <span className="sr-mono text-[11px] text-[#6E6E77]">
                {filtrados.length} prendas
              </span>

              {/* Signature Detail #2: Switch táctil [ Showroom | Line Sheet ] (Tecla V) */}
              <div
                role="tablist"
                aria-label="Modo de visualización del catálogo"
                className="inline-flex items-center p-0.5 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7]"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={vistaModo === 'showroom'}
                  onClick={() => setVistaModo('showroom')}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[12px] font-semibold transition-colors ${
                    vistaModo === 'showroom'
                      ? 'bg-[#F4B6CE] text-[#111113]'
                      : 'text-[#46464D] hover:text-[#111113]'
                  }`}
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>Showroom</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={vistaModo === 'linesheet'}
                  onClick={() => setVistaModo('linesheet')}
                  className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[3px] text-[12px] font-semibold transition-colors ${
                    vistaModo === 'linesheet'
                      ? 'bg-[#F4B6CE] text-[#111113]'
                      : 'text-[#46464D] hover:text-[#111113]'
                  }`}
                >
                  <TableProperties className="w-3.5 h-3.5" />
                  <span>Line Sheet</span>
                </button>
                <kbd
                  title="Atajo de teclado: tecla V"
                  className="hidden sm:inline-block sr-mono ml-1 mr-1.5 px-1.5 py-0.5 text-[10px] border border-[#EAE7E3] bg-white text-[#6E6E77] rounded-[3px]"
                >
                  V
                </kbd>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 5. Colección Principal (Modo Showroom O Modo Line Sheet inline) */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10">
        {filtrados.length === 0 ? (
          <div className="p-12 rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] text-center space-y-3">
            <p className="text-[15px] font-semibold text-[#111113]">
              No encontramos prendas con esos criterios.
            </p>
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                setBusqueda('');
                setSoloDisponibles(false);
                syncUrlParams({ rubro: '', q: '', disponibles: false });
              }}
              className="sr-btn-pink"
            >
              Ver toda la colección
            </button>
          </div>
        ) : vistaModo === 'showroom' ? (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-6 gap-y-12">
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
              const mobileMatrixOpen = openMobileMatrixId === prod.idGrupo;
              const variantCodesLabel =
                variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;
              const curvaJustAdded = addedFeedback === `CURVA_${prod.idGrupo}`;

              return (
                <article
                  key={prod.idGrupo}
                  style={{ animationDelay: `${(idx % 4) * 45}ms` }}
                  className="sr-fade-up group flex flex-col"
                >
                  {/* Fotografía aspect-[4/5] rounded-[4px] con crossfade óptico 380ms */}
                  <div className="relative aspect-[4/5] w-full rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] overflow-hidden">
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
                            className={`w-full h-full object-cover transition-all duration-[380ms] ease-out group-hover:scale-[1.035] ${
                              secondaryImg ? 'group-hover:opacity-0' : ''
                            }`}
                          />
                          {secondaryImg && (
                            <img
                              src={secondaryImg}
                              alt=""
                              loading="lazy"
                              className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 group-hover:scale-[1.035] transition-all duration-[380ms] ease-out"
                            />
                          )}
                        </>
                      ) : (
                        <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                          <span className="sr-eyebrow text-[#6E6E77]">
                            {labelRubro(prod.rubro)}
                          </span>
                          <span className="mt-1 sr-mono text-[15px] font-semibold text-[#111113]">
                            {prod.idGrupo}
                          </span>
                        </div>
                      )}
                    </Link>

                    {/* Badges arquitectónicos mínimos */}
                    <div className="absolute top-2.5 left-2.5 flex flex-col gap-1 pointer-events-none">
                      {sinStock && (
                        <span className="sr-mono px-2 py-0.5 rounded-[3px] bg-[#FBF9F7] border border-[#EAE7E3] text-[#46464D] text-[10px] font-semibold uppercase tracking-[0.06em]">
                          Agotado
                        </span>
                      )}
                      {!sinStock && prod.novedad && (
                        <span className="sr-mono px-2 py-0.5 rounded-[3px] bg-[#F4B6CE] text-[#111113] text-[10px] font-semibold uppercase tracking-[0.06em]">
                          Nuevo
                        </span>
                      )}
                      {!sinStock && !prod.novedad && cliente && descuentoCliente > 0 && (
                        <span className="sr-mono px-2 py-0.5 rounded-[3px] bg-white/[0.94] border border-[#EAE7E3] text-[#111113] text-[10px] font-semibold">
                          -{descuentoCliente}%
                        </span>
                      )}
                    </div>

                    {/* Quick-Order Matrix Inline Desktop (hover/focus slide-up desde base de la foto) */}
                    {cliente && variantesActivas.length > 0 && !sinStock && (
                      <div className="hidden md:block absolute inset-x-0 bottom-0 z-20 translate-y-full group-hover:translate-y-0 group-focus-within:translate-y-0 transition-transform duration-300 ease-out bg-white/[0.97] border-t border-[#EAE7E3] p-2.5 space-y-2">
                        <button
                          type="button"
                          onClick={() => handleAddCurvaBalanceada(prod, 2)}
                          className={`w-full h-8 rounded-[3px] sr-mono text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 transition-colors ${
                            curvaJustAdded
                              ? 'bg-[#ECFDF5] border border-[#14532D] text-[#14532D]'
                              : 'bg-[#F4B6CE] hover:bg-[#ECA2BF] text-[#111113]'
                          }`}
                        >
                          {curvaJustAdded ? (
                            <>
                              <Check className="w-3.5 h-3.5" />
                              <span>Curva sumada</span>
                            </>
                          ) : (
                            <>
                              <Plus className="w-3.5 h-3.5" />
                              <span>
                                {variantesActivas.length > 1 ? '+ Curva (2·2)' : '+ Sumar 2 u.'}
                              </span>
                            </>
                          )}
                        </button>

                        <div className="flex flex-wrap gap-1.5">
                          {variantesActivas.map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const enBolsa = cartQtyMap.get(code) ?? 0;
                            return (
                              <div
                                key={v.codigo}
                                className="flex-1 min-w-[92px] flex items-center justify-between gap-1 px-1.5 py-1 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7]"
                              >
                                <span className="sr-mono text-[10px] font-semibold text-[#111113] truncate">
                                  {v.etiqueta}
                                </span>
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={enBolsa <= 0}
                                    onClick={() => cart.setQty(code, enBolsa - 1)}
                                    aria-label={`Restar ${v.etiqueta}`}
                                    className="w-5 h-5 rounded-[3px] border border-[#EAE7E3] bg-white text-[#111113] disabled:opacity-35 inline-flex items-center justify-center"
                                  >
                                    <Minus className="w-2.5 h-2.5" />
                                  </button>
                                  <span className="sr-mono text-[10px] font-semibold text-[#111113] w-4 text-center">
                                    {enBolsa}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={disp <= 0 || enBolsa >= disp}
                                    onClick={() => handleQuickAddSingle(prod, code, v.etiqueta)}
                                    aria-label={`Sumar ${v.etiqueta}`}
                                    className="w-5 h-5 rounded-[3px] border border-[#EAE7E3] bg-white hover:bg-[#FDF2F7] text-[#111113] disabled:opacity-35 inline-flex items-center justify-center"
                                  >
                                    <Plus className="w-2.5 h-2.5" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Móvil botón discreto + para abrir quick-order sin romper grilla */}
                    {cliente && variantesActivas.length > 0 && !sinStock && !mobileMatrixOpen && (
                      <button
                        type="button"
                        onClick={() => setOpenMobileMatrixId(prod.idGrupo)}
                        aria-label={`Carga rápida ${prod.nombre}`}
                        className="md:hidden absolute bottom-2 right-2 w-8 h-8 rounded-[3px] bg-white border border-[#111113] text-[#111113] inline-flex items-center justify-center"
                      >
                        <Plus className="w-4 h-4" />
                      </button>
                    )}

                    {cliente && mobileMatrixOpen && (
                      <div className="md:hidden sr-slide-down absolute inset-x-2 bottom-2 z-20 rounded-[3px] border border-[#111113] bg-white p-2.5 space-y-2">
                        <div className="flex items-center justify-between sr-mono text-[10px] font-semibold text-[#111113]">
                          <span>CARGA RÁPIDA</span>
                          <button
                            type="button"
                            onClick={() => setOpenMobileMatrixId(null)}
                            aria-label="Cerrar carga rápida"
                            className="p-0.5"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddCurvaBalanceada(prod, 2)}
                          className="w-full h-7 rounded-[3px] bg-[#F4B6CE] text-[#111113] sr-mono text-[10px] font-semibold"
                        >
                          {variantesActivas.length > 1 ? '+ Curva (2·2)' : '+ Sumar 2 u.'}
                        </button>
                        <div className="flex flex-wrap gap-1">
                          {variantesActivas.map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            return (
                              <button
                                key={v.codigo}
                                type="button"
                                disabled={disp <= 0}
                                onClick={() => handleQuickAddSingle(prod, code, v.etiqueta)}
                                className="px-2 py-1 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] text-[#111113] sr-mono text-[10px] font-semibold disabled:opacity-40"
                              >
                                {v.etiqueta} +
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Metadata editorial debajo de la fotografía */}
                  <div className="pt-3 space-y-1">
                    <p className="sr-mono text-[11px] text-[#6E6E77] truncate">{variantCodesLabel}</p>
                    <Link
                      href={`/tienda/producto/${prod.slug}`}
                      className="block text-[14px] font-medium text-[#111113] hover:underline underline-offset-4 line-clamp-2"
                    >
                      {prod.nombre}
                    </Link>

                    {cliente ? (
                      <div className="flex items-baseline gap-2 flex-wrap pt-0.5 sr-mono">
                        <span className="text-[14px] font-semibold text-[#111113]">
                          {formatARS(precioFinal)}
                        </span>
                        {(descuentoCliente > 0 || tieneDescuentoLista) && (
                          <span className="text-[11px] text-[#6E6E77] line-through">
                            {formatARS(
                              descuentoCliente > 0
                                ? prod.precioNeto
                                : (prod.precioListaAnterior ?? prod.precioNeto)
                            )}
                          </span>
                        )}
                        <span className="text-[10px] text-[#6E6E77]">+ IVA</span>
                      </div>
                    ) : (
                      <p className="text-[12px] font-semibold text-[#111113]">
                        <Link href="/tienda/ingresar" className="underline underline-offset-4">
                          Ingresá para ver precio mayorista
                        </Link>
                      </p>
                    )}

                    {/* Micro-puntos de stock real por talle */}
                    {variantesActivas.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1 sr-mono text-[10px] text-[#46464D]">
                        {variantesActivas.map((v) => {
                          const disp = Math.max(0, v.stockActual - v.stockReservado);
                          return (
                            <span key={v.codigo} className="inline-flex items-center gap-1">
                              <span
                                aria-hidden="true"
                                className={`w-1.5 h-1.5 rounded-full ${
                                  disp > 0 ? 'bg-[#14532D]' : 'bg-[#D4D4D8]'
                                }`}
                              />
                              <span>{v.etiqueta}</span>
                            </span>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        ) : (
          /* Modo Line Sheet (Tabla Suiza de Carga Masiva dentro de /tienda) */
          <div className="rounded-[4px] border border-[#EAE7E3] bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-[#FBF9F7] border-b border-[#EAE7E3] sr-mono text-[11px] uppercase tracking-[0.06em] text-[#46464D]">
                  <th className="py-3 px-4 font-semibold w-[84px]">Código</th>
                  <th className="py-3 px-4 font-semibold">Prenda</th>
                  <th className="py-3 px-4 font-semibold w-[130px] text-right">Neto</th>
                  <th className="py-3 px-4 font-semibold">Talles / Carga rápida</th>
                  <th className="py-3 px-4 font-semibold w-[130px] text-right">Subtotal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EAE7E3]">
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
                      className={`transition-colors ${
                        unidadesProd > 0
                          ? 'bg-[#FDF2F7] border-l-[3px] border-l-[#F4B6CE]'
                          : 'bg-white hover:bg-[#FBF9F7]'
                      }`}
                    >
                      <td className="py-3 px-4 align-middle sr-mono text-[12px] font-semibold text-[#111113]">
                        {prod.idGrupo}
                      </td>

                      <td className="py-3 px-4 align-middle">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-[60px] rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] shrink-0 overflow-hidden hidden sm:flex items-center justify-center">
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

                      <td className="py-3 px-4 align-middle text-right sr-mono">
                        <span className="text-[13px] font-semibold text-[#111113]">
                          {formatARS(precioCliente)}
                        </span>
                        <span className="block text-[10px] text-[#6E6E77]">+ IVA</span>
                      </td>

                      <td className="py-3 px-4 align-middle">
                        <div className="flex flex-wrap items-center gap-2">
                          {variantesActivas.map((v) => {
                            const code = v.codigo.toUpperCase();
                            const disp = Math.max(0, v.stockActual - v.stockReservado);
                            const qty = cartQtyMap.get(code) ?? 0;
                            const curIdx = orderedLineSheetCodes.indexOf(code);

                            return (
                              <div
                                key={v.codigo}
                                className={`inline-flex items-center gap-2 px-2 py-1 rounded-[3px] border ${
                                  disp <= 0
                                    ? 'border-[#EAE7E3] bg-[#FBF9F7] opacity-50'
                                    : qty > 0
                                      ? 'border-[#111113] bg-white'
                                      : 'border-[#EAE7E3] bg-[#FBF9F7]'
                                }`}
                              >
                                <div className="sr-mono text-[10px] leading-tight">
                                  <span className="font-semibold text-[#111113] block">
                                    {v.etiqueta}
                                  </span>
                                  <span className={disp <= 0 ? 'text-[#991B1B]' : 'text-[#6E6E77]'}>
                                    {disp <= 0 ? '0 disp.' : `${disp} u.`}
                                  </span>
                                </div>
                                <input
                                  ref={(el) => {
                                    if (el) lineSheetInputRefs.current.set(code, el);
                                    else lineSheetInputRefs.current.delete(code);
                                  }}
                                  type="number"
                                  min={0}
                                  max={disp}
                                  disabled={!cliente || disp <= 0}
                                  value={qty === 0 ? '' : qty}
                                  placeholder="0"
                                  aria-label={`${prod.nombre} ${v.etiqueta}`}
                                  onChange={(e) => {
                                    const raw = Math.trunc(Number(e.target.value || 0));
                                    cart.setQty(code, Math.max(0, Math.min(disp, raw)));
                                  }}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') {
                                      e.preventDefault();
                                      const nextCode = orderedLineSheetCodes[curIdx + 1];
                                      if (nextCode) {
                                        const nextEl = lineSheetInputRefs.current.get(nextCode);
                                        nextEl?.focus();
                                        nextEl?.select();
                                      }
                                    }
                                  }}
                                  className="sr-mono w-12 h-8 text-center text-[12px] font-semibold text-[#111113] rounded-[3px] border border-[#EAE7E3] bg-white focus:border-[#111113] focus:outline-none"
                                />
                              </div>
                            );
                          })}

                          {cliente && hasStock && (
                            <button
                              type="button"
                              onClick={() => handleAddCurvaBalanceada(prod, 2)}
                              className="h-8 px-2.5 rounded-[3px] bg-[#F4B6CE] hover:bg-[#ECA2BF] text-[#111113] sr-mono text-[11px] font-semibold transition-colors"
                            >
                              +2 c/u
                            </button>
                          )}
                        </div>
                      </td>

                      <td className="py-3 px-4 align-middle text-right sr-mono">
                        <span
                          className={`text-[13px] font-semibold ${
                            unidadesProd > 0 ? 'text-[#111113]' : 'text-[#6E6E77]'
                          }`}
                        >
                          {unidadesProd > 0 ? formatARS(subtotalProd) : '—'}
                        </span>
                        {unidadesProd > 0 && (
                          <span className="block text-[10px] text-[#46464D]">
                            {unidadesProd} u.
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 6. Universo MIBI (sobrio sobre #FDF2F7, cero olas SVG) */}
      <section className="bg-[#FDF2F7] border-t border-[#EAE7E3] py-14">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-4">
            <div className="aspect-video w-full rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden relative">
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
                  <div className="absolute inset-0 bg-[#111113]/15 group-hover:bg-[#111113]/10 transition-colors flex items-center justify-center">
                    <span className="w-14 h-14 rounded-[4px] bg-[#F4B6CE] border border-[#111113] text-[#111113] inline-flex items-center justify-center group-hover:bg-[#ECA2BF] transition-colors">
                      <Play className="w-5 h-5 fill-current ml-0.5" />
                    </span>
                  </div>
                </button>
              )}
            </div>

            <div className="aspect-[1200/346] w-full rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden">
              <img
                src="/tienda/hero-editorial.webp"
                alt="Campaña Verano MIBI Kids"
                className="w-full h-full object-cover"
              />
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            <div className="space-y-2">
              <p className="sr-eyebrow text-[#46464D]">Marca y Diseño Argentino</p>
              <h2 className="text-[24px] sm:text-[30px] font-medium sr-display-title text-[#111113]">
                Indumentaria de agua pensada para rotación real en local
              </h2>
              <p className="text-[14px] text-[#46464D] leading-relaxed">
                Cada línea combina moldería infantil segura, estampa propia e inventario real
                sincronizado con depósito central en Belgrano para reponer curvas sin demoras.
              </p>
            </div>

            <div className="border border-[#EAE7E3] bg-white rounded-[4px] divide-y divide-[#EAE7E3]">
              {[
                {
                  code: '01',
                  text: 'Diseño propio y moldería testeada para el agua y el verano'
                },
                {
                  code: '02',
                  text: 'Stock vivo reservado por talle desde Belgrano, CABA'
                },
                {
                  code: '03',
                  text: 'Atención comercial directa y facturación electrónica A / B'
                }
              ].map((fact) => (
                <div key={fact.code} className="px-4 py-3 flex items-center gap-3">
                  <span className="sr-mono text-[11px] font-semibold px-2 py-0.5 rounded-[3px] bg-[#F4B6CE] text-[#111113]">
                    {fact.code}
                  </span>
                  <span className="text-[13px] font-medium text-[#111113]">{fact.text}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
