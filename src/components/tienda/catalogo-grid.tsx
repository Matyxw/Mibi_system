'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  buildTiendaFilterUrl,
  filtrarImagenesValidas,
  labelRubro,
  preloadImagesInBackground,
  prewarmProduct,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import { obtenerMundosDestacados, type MundoCatalogoResumen } from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { CatalogListView } from './catalog-list-view';
import { FamiliasRail, type FamiliaVisualItem } from './familias-rail';
import { FilterBar, type OrdenCatalogo, type VistaCatalogoModo } from './filter-bar';
import { MundosShowcase } from './mundos-showcase';
import { ProductCard } from './product-card';
import { useReveal } from './use-reveal';

interface CatalogoGridProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
}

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

export function CatalogoGrid({ catalogo, cliente }: CatalogoGridProps) {
  const cart = useCart();
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialRubro = (searchParams.get('rubro') ?? '').toUpperCase();
  const initialOrdenRaw = searchParams.get('orden') ?? 'destacados';
  const initialOrden: OrdenCatalogo =
    initialOrdenRaw === 'precio_asc' ||
    initialOrdenRaw === 'precio_desc' ||
    initialOrdenRaw === 'codigo'
      ? initialOrdenRaw
      : 'destacados';
  const initialDisp = searchParams.get('disponibles') === '1';
  const initialQ = searchParams.get('q') ?? '';
  const initialMundo = (searchParams.get('mundo') ?? '').toLowerCase();

  const [rubroActivo, setRubroActivo] = useState(initialRubro);
  const [orden, setOrden] = useState<OrdenCatalogo>(initialOrden);
  const [soloDisponibles, setSoloDisponibles] = useState(initialDisp);
  const [busqueda, setBusqueda] = useState(initialQ);
  const [vistaModo, setVistaModo] = useState<VistaCatalogoModo>('catalogo');
  const [openMobileId, setOpenMobileId] = useState<string | null>(null);
  const [curvaFeedbackId, setCurvaFeedbackId] = useState<string>('');
  const [selectedMundoId, setSelectedMundoId] = useState<string>(initialMundo);
  const [setFeedbackMundoId, setSetFeedbackMundoId] = useState<string>('');
  const [videoPlaying, setVideoPlaying] = useState(false);

  const catalogAnchorRef = useRef<HTMLElement | null>(null);
  const resultsAnchorRef = useRef<HTMLElement | null>(null);
  const curvaTimerRef = useRef<number | null>(null);
  const setMundoTimerRef = useRef<number | null>(null);
  const scrollTimerRef = useRef<number | null>(null);
  const videoReveal = useReveal(40);

  useEffect(
    () => () => {
      if (curvaTimerRef.current !== null) window.clearTimeout(curvaTimerRef.current);
      if (setMundoTimerRef.current !== null) window.clearTimeout(setMundoTimerRef.current);
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    },
    []
  );

  useEffect(() => {
    const urlRubro = (searchParams.get('rubro') ?? '').toUpperCase();
    const urlQ = searchParams.get('q') ?? '';
    const urlDisp = searchParams.get('disponibles') === '1';
    const urlOrdRaw = searchParams.get('orden') ?? 'destacados';
    const urlOrd: OrdenCatalogo =
      urlOrdRaw === 'precio_asc' || urlOrdRaw === 'precio_desc' || urlOrdRaw === 'codigo'
        ? urlOrdRaw
        : 'destacados';
    const urlMundo = (searchParams.get('mundo') ?? '').toLowerCase();

    setRubroActivo(urlRubro);
    setBusqueda(urlQ);
    setSoloDisponibles(urlDisp);
    setOrden(urlOrd);
    if (urlMundo) setSelectedMundoId(urlMundo);
  }, [searchParams]);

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

  const familiasVisuales = useMemo<FamiliaVisualItem[]>(() => {
    const salida: FamiliaVisualItem[] = [];
    for (const rub of rubrosDisponibles) {
      const prods = catalogo.filter((p) => p.rubro.toUpperCase() === rub);
      if (prods.length === 0) continue;
      let thumb = '';
      for (const prod of prods) {
        const imgs = filtrarImagenesValidas(prod.imagenes);
        if (imgs[0]?.url) {
          thumb = imgs[0].url;
          break;
        }
      }
      if (!thumb) continue;
      salida.push({
        rubro: rub,
        label: labelRubro(rub),
        cantidad: prods.length,
        imagenUrl: thumb
      });
    }
    return salida;
  }, [catalogo, rubrosDisponibles]);

  const mundosDestacados = useMemo<MundoCatalogoResumen[]>(
    () => obtenerMundosDestacados(catalogo, 3),
    [catalogo]
  );

  // Precarga silenciosa en segundo plano de las fotos hero de Mundos para swap instantáneo
  useEffect(() => {
    const urls = mundosDestacados.map((m) => m.heroFotoUrl || m.imagenUrl).filter(Boolean);
    preloadImagesInBackground(urls);
  }, [mundosDestacados]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const list = catalogo.filter((prod) => {
      if (rubroActivo && prod.rubro.toUpperCase() !== rubroActivo) return false;
      const tieneStockActivo = prod.variantes.some(
        (v) => v.activo && Math.max(0, v.stockActual - v.stockReservado) > 0
      );
      if (soloDisponibles && !tieneStockActivo) return false;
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
  const mostrarDiptico = !rubroActivo && !busqueda.trim();
  const mostrarBandaMundos =
    mostrarDiptico &&
    !soloDisponibles &&
    vistaModo === 'catalogo' &&
    mundosDestacados.length > 0 &&
    filtrados.length > 8;

  const handleQuickAddSingle = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    const codeNorm = codigo.trim().toUpperCase();
    const variante = prod.variantes.find(
      (v) => v.activo && v.codigo.trim().toUpperCase() === codeNorm
    );
    const disp = variante ? Math.max(0, variante.stockActual - variante.stockReservado) : 0;
    const enBolsa = cartQtyMap.get(codeNorm) ?? 0;
    if (disp - enBolsa <= 0) return;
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
      if (curvaTimerRef.current !== null) window.clearTimeout(curvaTimerRef.current);
      curvaTimerRef.current = window.setTimeout(() => {
        setCurvaFeedbackId((prev) => (prev === prod.idGrupo ? '' : prev));
        curvaTimerRef.current = null;
      }, 1200);
    }
  };

  const scrollToCatalogo = () => {
    const targetEl = resultsAnchorRef.current ?? catalogAnchorRef.current;
    if (!targetEl || typeof window === 'undefined') return;
    const headerEl = document.querySelector('header');
    const headerH = headerEl ? headerEl.getBoundingClientRect().height : 60;
    const filterH = catalogAnchorRef.current
      ? catalogAnchorRef.current.getBoundingClientRect().height
      : 56;
    const offsetPx = headerH + filterH + 12;
    const targetTop = targetEl.getBoundingClientRect().top + window.scrollY - offsetPx;
    window.scrollTo({ top: Math.max(0, Math.round(targetTop)), behavior: 'smooth' });
  };

  const handlePrewarm = (slug: string, imgUrl?: string) => {
    prewarmProduct(slug, imgUrl, router.prefetch);
  };

  const handleSeleccionarMundo = (nombreMundo: string) => {
    setRubroActivo('');
    setBusqueda(nombreMundo);
    setVistaModo('catalogo');
    syncUrlParams({ rubro: '', q: nombreMundo });
    if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    scrollTimerRef.current = window.setTimeout(() => {
      scrollTimerRef.current = null;
      scrollToCatalogo();
    }, 40);
  };

  const gridItemsTop = mostrarBandaMundos ? filtrados.slice(0, 8) : filtrados;
  const gridItemsBottom = mostrarBandaMundos ? filtrados.slice(8) : [];

  const activeMundo = useMemo<MundoCatalogoResumen | null>(() => {
    if (mundosDestacados.length === 0) return null;
    if (selectedMundoId) {
      const found = mundosDestacados.find((m) => m.id === selectedMundoId);
      if (found) return found;
    }
    return mundosDestacados[0] ?? null;
  }, [mundosDestacados, selectedMundoId]);

  const activeMundoSetEntries = useMemo<CarritoItemEntrada[]>(() => {
    if (!activeMundo) return [];
    const entries: CarritoItemEntrada[] = [];
    for (const pieza of activeMundo.piezasMuestra) {
      const firstAvail = pieza.variantes.find((v) => {
        if (!v.activo) return false;
        const disp = Math.max(0, v.stockActual - v.stockReservado);
        const enBolsa = cartQtyMap.get(v.codigo.trim().toUpperCase()) ?? 0;
        return disp - enBolsa > 0;
      });
      if (firstAvail) {
        entries.push({ codigo: firstAvail.codigo, cantidad: 1 });
      }
    }
    return entries;
  }, [activeMundo, cartQtyMap]);

  const handleSumarSetMundo = (mundo: MundoCatalogoResumen) => {
    if (!cliente || activeMundoSetEntries.length === 0) return;
    cart.addMany(activeMundoSetEntries, `Set muestra ${mundo.nombre}`);
    setSetFeedbackMundoId(mundo.id);
    if (setMundoTimerRef.current !== null) window.clearTimeout(setMundoTimerRef.current);
    setMundoTimerRef.current = window.setTimeout(() => {
      setSetFeedbackMundoId((prev) => (prev === mundo.id ? '' : prev));
      setMundoTimerRef.current = null;
    }, 1800);
  };

  return (
    <div className="bg-[#FFFDFE]">
      {mostrarDiptico ? (
        <>
          <section className="w-full grid grid-cols-1 md:grid-cols-2 gap-0">
            <div className="h-[50vh] min-h-[320px] max-h-[440px] md:h-[52vh] md:min-h-[380px] md:max-h-[490px] w-full bg-[#FFF4F8] overflow-hidden group">
              <img
                src={HERO_DIPTYCH.left.src}
                alt={HERO_DIPTYCH.left.alt}
                loading="eager"
                fetchPriority="high"
                className={`mibi-hero-settle w-full h-full object-cover ${HERO_DIPTYCH.left.pos} transition-transform duration-[750ms] ease-[var(--ease-editorial)] group-hover:scale-[1.022]`}
              />
            </div>
            <div className="hidden md:block md:h-[52vh] md:min-h-[380px] md:max-h-[490px] w-full bg-[#FFF4F8] overflow-hidden group">
              <img
                src={HERO_DIPTYCH.right.src}
                alt={HERO_DIPTYCH.right.alt}
                loading="eager"
                fetchPriority="high"
                className={`mibi-hero-settle w-full h-full object-cover ${HERO_DIPTYCH.right.pos} transition-transform duration-[750ms] ease-[var(--ease-editorial)] group-hover:scale-[1.022]`}
              />
            </div>
          </section>

          <section className="bg-[#F4B6CE] text-[#1B1718] border-b border-[#EC9FBD]">
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-7 md:py-9 flex flex-col md:flex-row md:items-end md:justify-between gap-6">
              <div>
                <h1 className="mibi-display mibi-stagger-0 text-[36px] md:text-[52px] font-medium leading-[1.03] tracking-[-0.015em] text-[#1B1718]">
                  Colección Verano 26/27
                </h1>
                <p className="mibi-stagger-1 mt-2 text-[15px] font-normal text-[#1B1718] leading-[1.55] max-w-[560px]">
                  Los diseños más seguros y más lindos para sus primeras experiencias en el agua ·
                  Venta mayorista directa.
                </p>
              </div>

              <div className="mibi-stagger-2 md:text-right max-w-[460px]">
                <p className="text-[13px] font-semibold text-[#1B1718] leading-[1.5] mibi-tabular">
                  {cliente
                    ? `${cliente.nombreFantasia}${descuentoCliente > 0 ? ` · Bonificación -${descuentoCliente}% aplicada` : ''} · Precios netos más IVA`
                    : 'Desde Belgrano, Buenos Aires · Precios netos más IVA'}
                </p>
                <div className="mt-4 flex flex-wrap md:justify-end items-center gap-5 text-[13px] font-semibold text-[#1B1718]">
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('catalogo');
                      scrollToCatalogo();
                    }}
                    className="mibi-btn-sweep h-11 px-7 rounded-full text-[13px] tracking-[0.02em]"
                  >
                    <span>Explorar catálogo</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setVistaModo('lista');
                      scrollToCatalogo();
                    }}
                    className="text-[#1B1718] underline underline-offset-[5px] decoration-2 hover:text-[#4E4348] transition-colors duration-200"
                  >
                    Cargar en modo lista
                  </button>
                </div>
              </div>
            </div>
          </section>

          <FamiliasRail
            familias={familiasVisuales}
            rubroActivo={rubroActivo}
            totalCatalogo={catalogo.length}
            onSelectRubro={(rub) => {
              setRubroActivo(rub);
              syncUrlParams({ rubro: rub });
              scrollToCatalogo();
            }}
          />
        </>
      ) : (
        <h1 className="sr-only mibi-display">Colección Verano 26/27</h1>
      )}

      <div className="relative">
        <FilterBar
          barRef={catalogAnchorRef}
          rubrosDisponibles={rubrosDisponibles}
          rubroActivo={rubroActivo}
          orden={orden}
          soloDisponibles={soloDisponibles}
          busqueda={busqueda}
          vistaModo={vistaModo}
          onSelectRubro={(rub) => {
            setRubroActivo(rub);
            syncUrlParams({ rubro: rub });
          }}
          onChangeOrden={(nextOrd) => {
            setOrden(nextOrd);
            syncUrlParams({ orden: nextOrd });
          }}
          onToggleDisponibles={() => {
            const next = !soloDisponibles;
            setSoloDisponibles(next);
            syncUrlParams({ disponibles: next });
          }}
          onClearBusqueda={() => {
            setBusqueda('');
            syncUrlParams({ q: '' });
          }}
          onChangeVista={setVistaModo}
        />

        <section
          ref={resultsAnchorRef}
          className="scroll-mt-[124px] lg:scroll-mt-[132px] max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-10 md:py-14"
        >
          {busqueda.trim() && (
            <div className="mb-8 pb-4 border-b border-[#F2DCE6] flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] text-[#4E4348] mibi-tabular">
                Colección coordinada / filtro:{' '}
                <span className="text-[#1B1718] font-semibold">&ldquo;{busqueda.trim()}&rdquo;</span>{' '}
                · {filtrados.length} artículos
              </p>
              <button
                type="button"
                onClick={() => {
                  setBusqueda('');
                  syncUrlParams({ q: '' });
                }}
                className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-4 py-1.5 text-[12px] font-semibold text-[#1B1718] transition-colors"
              >
                Ver colección completa
              </button>
            </div>
          )}

          {filtrados.length === 0 ? (
            <div className="py-16 text-center space-y-4">
              <p className="text-[14px] text-[#4E4348]">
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
                className="mibi-btn-pink-sweep h-11 px-7 rounded-full text-[13px]"
              >
                <span>Ver toda la colección</span>
              </button>
            </div>
          ) : vistaModo === 'catalogo' ? (
            <div key={`${vistaModo}_${rubroActivo}_${busqueda}`} className="mibi-view-fade">
              <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
                {gridItemsTop.map((prod, idx) => (
                  <ProductCard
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

              {mostrarBandaMundos && (
                <MundosShowcase
                  mundos={mundosDestacados}
                  activeMundo={activeMundo}
                  activeMundoSetEntries={activeMundoSetEntries}
                  setFeedbackMundoId={setFeedbackMundoId}
                  cliente={cliente}
                  descuentoCliente={descuentoCliente}
                  onSelectMundoId={setSelectedMundoId}
                  onQuickAddSingle={handleQuickAddSingle}
                  onSumarSetMundo={handleSumarSetMundo}
                  onExplorarMundo={handleSeleccionarMundo}
                  onPrewarm={handlePrewarm}
                />
              )}

              {gridItemsBottom.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-x-3 gap-y-11 md:gap-x-5 md:gap-y-16">
                  {gridItemsBottom.map((prod, idx) => (
                    <ProductCard
                      key={prod.idGrupo}
                      prod={prod}
                      idx={idx + 8}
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
              )}
            </div>
          ) : (
            <CatalogListView
              productos={filtrados}
              cliente={cliente}
              descuentoCliente={descuentoCliente}
              cartQtyMap={cartQtyMap}
              onSetQty={(codigo, qty) => cart.setQty(codigo, qty)}
              onAddCurva={(p) => handleAddCurvaBalanceada(p, 2)}
              onPrewarm={handlePrewarm}
            />
          )}
        </section>
      </div>

      {/* Película de Campaña en rubor #FFF4F8 */}
      <section className="border-t border-[#F2DCE6] bg-[#FFF4F8]">
        <div
          ref={videoReveal.ref}
          data-visible={videoReveal.visible ? 'true' : 'false'}
          className="mibi-reveal max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-10 py-16 md:py-24"
        >
          <div className="mb-6 flex items-baseline justify-between gap-4">
            <h2 className="mibi-display text-[28px] md:text-[34px] font-medium text-[#1B1718]">
              Película de campaña
            </h2>
            <span className="text-[13px] font-medium text-[#76686F]">Mibi · Buenos Aires</span>
          </div>

          <div className="relative aspect-video w-full rounded-[18px] border border-[#E9C1D3] bg-[#FCEBF2] overflow-hidden">
            {videoPlaying ? (
              <iframe
                src="https://www.youtube-nocookie.com/embed/XIZgK3PZcKE?autoplay=1&rel=0&modestbranding=1&playsinline=1"
                title="Película de campaña Mibi"
                referrerPolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowFullScreen
                className="w-full h-full border-0"
              />
            ) : (
              <>
                <img
                  src="/tienda/banners/video-mibi-poster.webp"
                  alt="Película de campaña Mibi"
                  loading="eager"
                  className="w-full h-full object-cover"
                />
                <div className="absolute inset-0 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={() => setVideoPlaying(true)}
                    className="mibi-btn-pink-sweep rounded-full px-8 py-3.5 text-[14px]"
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
