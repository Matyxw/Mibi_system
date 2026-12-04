'use client';

import React, { useLayoutEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { formatARS } from '@/lib/finanzas';
import {
  calcularPrecioNetoCliente,
  filtrarImagenesValidas,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import { etiquetaRubroMibi, type MundoCatalogoResumen } from '@/lib/tienda-identidad';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useReveal } from './use-reveal';

interface MundosShowcaseProps {
  mundos: ReadonlyArray<MundoCatalogoResumen>;
  activeMundo: MundoCatalogoResumen | null;
  activeMundoSetEntries: ReadonlyArray<CarritoItemEntrada>;
  setFeedbackMundoId: string;
  cliente: ClientePublicoDTO | null;
  descuentoCliente: number;
  onSelectMundoId: (mundoId: string) => void;
  onQuickAddSingle: (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => void;
  onSumarSetMundo: (mundo: MundoCatalogoResumen) => void;
  onExplorarMundo: (nombreMundo: string) => void;
  onPrewarm: (slug: string, imgUrl?: string) => void;
}

export function MundosShowcase({
  mundos,
  activeMundo,
  activeMundoSetEntries,
  setFeedbackMundoId,
  cliente,
  descuentoCliente,
  onSelectMundoId,
  onQuickAddSingle,
  onSumarSetMundo,
  onExplorarMundo,
  onPrewarm
}: MundosShowcaseProps) {
  const reveal = useReveal(40);
  const tabsNavRef = useRef<HTMLDivElement | null>(null);
  const tabRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const [tabsFade, setTabsFade] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false
  });
  const [underline, setUnderline] = useState<{ left: number; width: number }>({
    left: 0,
    width: 0
  });

  const SCROLL_EPSILON = 2;

  useLayoutEffect(() => {
    let cancelled = false;
    const syncTabsGeometry = (ensureActiveVisible = false) => {
      const nav = tabsNavRef.current;
      if (nav) {
        const max = Math.max(0, nav.scrollWidth - nav.clientWidth);
        setTabsFade({
          left: nav.scrollLeft > SCROLL_EPSILON,
          right: max - nav.scrollLeft > SCROLL_EPSILON
        });
      }
      if (!activeMundo) return;
      const btn = tabRefs.current.get(activeMundo.id);
      if (btn) {
        setUnderline({ left: btn.offsetLeft, width: btn.offsetWidth });
        if (ensureActiveVisible && nav) {
          const viewLeft = nav.scrollLeft;
          const viewRight = viewLeft + nav.clientWidth;
          const btnLeft = btn.offsetLeft;
          const btnRight = btnLeft + btn.offsetWidth;
          if (btnLeft < viewLeft + 24 || btnRight > viewRight - 24) {
            const targetLeft = Math.max(
              0,
              Math.min(
                nav.scrollWidth - nav.clientWidth,
                btnLeft - Math.round((nav.clientWidth - btn.offsetWidth) / 2)
              )
            );
            nav.scrollTo({ left: targetLeft, behavior: 'smooth' });
          }
        }
      }
    };
    syncTabsGeometry(true);
    const nav = tabsNavRef.current;
    const onResizeOrScroll = () => syncTabsGeometry(false);
    nav?.addEventListener('scroll', onResizeOrScroll, { passive: true });
    window.addEventListener('resize', onResizeOrScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined' && nav) {
      ro = new ResizeObserver(onResizeOrScroll);
      ro.observe(nav);
    }
    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) syncTabsGeometry(false);
      });
    }
    return () => {
      cancelled = true;
      nav?.removeEventListener('scroll', onResizeOrScroll);
      window.removeEventListener('resize', onResizeOrScroll);
      ro?.disconnect();
    };
  }, [activeMundo?.id, mundos]);

  if (!activeMundo || mundos.length === 0) return null;

  const activeIdx = Math.max(
    0,
    mundos.findIndex((m) => m.id === activeMundo.id)
  );
  const selectByIndex = (nextIdx: number, focusTab = false) => {
    if (mundos.length === 0) return;
    const wrapped = ((nextIdx % mundos.length) + mundos.length) % mundos.length;
    const target = mundos[wrapped];
    if (!target) return;
    onSelectMundoId(target.id);
    if (focusTab) {
      window.requestAnimationFrame(() => {
        tabRefs.current.get(target.id)?.focus();
      });
    }
  };
  const handleStep = (delta: -1 | 1) => {
    if (mundos.length <= 1) return;
    selectByIndex(activeIdx + delta, false);
  };

  const heroSrc = activeMundo.heroFotoUrl || activeMundo.imagenUrl;

  return (
    <section
      id="mundos-vidriera"
      aria-label="Explorador editorial de mundos coordinados"
      ref={reveal.ref}
      data-visible={reveal.visible ? 'true' : 'false'}
      className="mibi-reveal scroll-mt-[124px] lg:scroll-mt-[132px] my-10 md:my-14"
    >
      <div className="grid grid-cols-1 lg:grid-cols-12 rounded-[18px] overflow-hidden border border-[#F2DCE6] bg-[#FFFDFE] lg:h-[calc(100svh-116px)] lg:min-h-[580px] lg:max-h-[776px]">
        {/* Columna Izquierda: Fotografía hero a sangre completa sin cajas internas */}
        <div
          onTouchStart={(ev) => {
            const touch = ev.touches[0];
            if (touch) touchStartRef.current = { x: touch.clientX, y: touch.clientY };
          }}
          onTouchEnd={(ev) => {
            const start = touchStartRef.current;
            touchStartRef.current = null;
            const touch = ev.changedTouches[0];
            if (!start || !touch) return;
            const dx = touch.clientX - start.x;
            const dy = touch.clientY - start.y;
            if (Math.abs(dx) >= 44 && Math.abs(dx) > Math.abs(dy) * 1.25) {
              if (dx < 0) handleStep(1);
              else handleStep(-1);
            }
          }}
          className="lg:col-span-6 relative h-[360px] sm:h-[440px] lg:h-full w-full bg-[#FCEBF2] overflow-hidden group"
        >
          {heroSrc ? (
            <img
              key={heroSrc}
              src={heroSrc}
              alt={`Estampa ${activeMundo.nombre} Mibi en colección`}
              loading="eager"
              className="mibi-editorial-photo w-full h-full object-cover object-[50%_38%] transition-transform duration-[900ms] ease-[var(--ease-editorial)] group-hover:scale-[1.02]"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <span className="mibi-display text-[28px] text-[#76686F]">{activeMundo.nombre}</span>
            </div>
          )}

          {/* Discreta lectura editorial inferior sobre la fotografía */}
          <div className="absolute inset-x-4 bottom-4 flex items-end justify-between gap-3 pointer-events-none">
            <div className="pointer-events-auto rounded-full bg-[#1B1718]/80 backdrop-blur-[6px] px-4 py-2 text-[#FFFDFE]">
              <p className="text-[12.5px] font-semibold leading-tight tracking-[0.01em]">
                Línea {activeMundo.nombre}
              </p>
              <p className="text-[11px] text-[#FCEBF2] mibi-tabular mt-0.5">
                {activeMundo.cantidadTotal} modelos · {activeMundo.rubrosCount} rubros coordinados
              </p>
            </div>

            {mundos.length > 1 && (
              <div className="pointer-events-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => handleStep(-1)}
                  aria-label="Mundo anterior"
                  className="w-9 h-9 rounded-full bg-[#FFFDFE]/95 hover:bg-[#F4B6CE] text-[#1B1718] border border-[#E5C8D6] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B1718]"
                >
                  <svg
                    className="w-4 h-4"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <path d="m15 18-6-6 6-6" />
                  </svg>
                </button>
                <button
                  type="button"
                  onClick={() => handleStep(1)}
                  aria-label="Mundo siguiente"
                  className="w-9 h-9 rounded-full bg-[#FFFDFE]/95 hover:bg-[#F4B6CE] text-[#1B1718] border border-[#E5C8D6] flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B1718]"
                >
                  <svg
                    className="w-4 h-4"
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
              </div>
            )}
          </div>
        </div>

        {/* Columna Derecha: Navegación tipográfica + 4 piezas limpias + CTA */}
        <div className="lg:col-span-6 flex flex-col justify-between p-5 sm:p-7 lg:p-8 xl:p-10 bg-[#FFFDFE] min-h-0">
          <div>
            <div className="flex items-baseline justify-between gap-3">
              <h2 className="mibi-display text-[clamp(23px,2.1vw,32px)] font-medium leading-[1.08] tracking-[-0.015em] text-[#1B1718]">
                Combiná por mundo
              </h2>
              <span className="text-[11.5px] font-medium text-[#76686F] mibi-tabular hidden sm:inline">
                {activeIdx + 1} / {mundos.length}
              </span>
            </div>

            {/* Navegador tipográfico horizontal limpio sin cajas ni conteos */}
            <div className="mt-3.5 flex items-center gap-1.5 border-b border-[#F2DCE6]">
              {tabsFade.left && (
                <button
                  type="button"
                  aria-label="Ver mundos anteriores en la barra"
                  onClick={() => tabsNavRef.current?.scrollBy({ left: -180, behavior: 'smooth' })}
                  className="shrink-0 mb-2 w-6 h-6 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[12px]"
                >
                  ‹
                </button>
              )}
              <div
                ref={tabsNavRef}
                role="tablist"
                aria-label="Seleccionar mundo coordinado"
                data-fade-left={tabsFade.left ? 'true' : 'false'}
                data-fade-right={tabsFade.right ? 'true' : 'false'}
                className="mibi-edge-mask relative flex-1 min-w-0 flex items-center gap-3.5 xl:gap-4 overflow-x-auto no-scrollbar pb-2.5"
              >
                {mundos.map((mundo, mIdx) => {
                  const isSelected = mundo.id === activeMundo.id;
                  return (
                    <button
                      key={mundo.id}
                      id={`mundo-tab-${mundo.id}`}
                      ref={(el) => {
                        if (el) tabRefs.current.set(mundo.id, el);
                        else tabRefs.current.delete(mundo.id);
                      }}
                      type="button"
                      role="tab"
                      tabIndex={isSelected ? 0 : -1}
                      aria-selected={isSelected}
                      aria-controls={`mundo-panel-${mundo.id}`}
                      onClick={() => onSelectMundoId(mundo.id)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'ArrowRight') {
                          ev.preventDefault();
                          selectByIndex(mIdx + 1, true);
                        } else if (ev.key === 'ArrowLeft') {
                          ev.preventDefault();
                          selectByIndex(mIdx - 1, true);
                        } else if (ev.key === 'Home') {
                          ev.preventDefault();
                          selectByIndex(0, true);
                        } else if (ev.key === 'End') {
                          ev.preventDefault();
                          selectByIndex(mundos.length - 1, true);
                        }
                      }}
                      className={`shrink-0 whitespace-nowrap text-[13.5px] transition-colors focus-visible:outline-none ${
                        isSelected
                          ? 'font-semibold text-[#1B1718]'
                          : 'font-medium text-[#76686F] hover:text-[#1B1718]'
                      }`}
                    >
                      {mundo.nombre}
                    </button>
                  );
                })}

                {underline.width > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute bottom-0 left-0 h-[2.5px] rounded-full bg-[#F4B6CE] transition-[transform,width] duration-300 ease-[var(--ease-editorial)]"
                    style={{
                      transform: `translate3d(${underline.left}px, 0, 0)`,
                      width: `${underline.width}px`
                    }}
                  />
                )}
              </div>
              {tabsFade.right && (
                <button
                  type="button"
                  aria-label="Ver más mundos en la barra"
                  onClick={() => tabsNavRef.current?.scrollBy({ left: 180, behavior: 'smooth' })}
                  className="shrink-0 mb-2 w-6 h-6 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[12px]"
                >
                  ›
                </button>
              )}
            </div>

            <p className="mt-2.5 text-[12.5px] text-[#5D5056] leading-[1.45] line-clamp-1">
              {activeMundo.resumenCorto}
            </p>
          </div>

          {/* 4 Filas Lookbook Aireadas (sin cajas cerradas ni sombras) */}
          <div
            key={activeMundo.id}
            id={`mundo-panel-${activeMundo.id}`}
            role="tabpanel"
            aria-labelledby={`mundo-tab-${activeMundo.id}`}
            className="mibi-lookbook-settle grid grid-cols-1 sm:grid-cols-2 gap-x-5 gap-y-2.5 xl:gap-y-3.5 my-auto py-4"
          >
            {activeMundo.piezasMuestra.slice(0, 4).map((pieza) => {
              const validImgs = filtrarImagenesValidas(pieza.imagenes);
              const thumbUrl = validImgs[0]?.url;
              const primeraDisp = pieza.variantes.find(
                (v) => v.activo && v.stockActual - v.stockReservado > 0
              );
              const precioCliente = calcularPrecioNetoCliente(pieza.precioNeto, descuentoCliente);

              return (
                <div
                  key={pieza.idGrupo}
                  onMouseEnter={() => onPrewarm(pieza.slug, thumbUrl)}
                  className="group flex items-center gap-3 p-1.5 -mx-1.5 rounded-[12px] hover:bg-[#FFF5F9] transition-colors"
                >
                  <Link
                    href={`/tienda/producto/${pieza.slug}`}
                    onFocus={() => onPrewarm(pieza.slug, thumbUrl)}
                    className="w-[64px] h-[80px] xl:w-[74px] xl:h-[92px] rounded-[10px] bg-[#FFF4F8] shrink-0 overflow-hidden block"
                  >
                    {thumbUrl ? (
                      <img
                        src={thumbUrl}
                        alt={pieza.nombre}
                        loading="eager"
                        className="w-full h-full object-cover transition-transform duration-500 ease-[var(--ease-editorial)] group-hover:scale-[1.04]"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <span className="mibi-display text-[11px] text-[#76686F]">Mibi</span>
                      </div>
                    )}
                  </Link>

                  <div className="flex-1 min-w-0">
                    <p className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[#76686F]">
                      {etiquetaRubroMibi(pieza.rubro)}
                    </p>
                    <Link
                      href={`/tienda/producto/${pieza.slug}`}
                      className="mt-0.5 block text-[13px] font-medium text-[#1B1718] leading-snug line-clamp-1 hover:underline underline-offset-2 decoration-[#F4B6CE] decoration-2"
                    >
                      {pieza.nombre}
                    </Link>
                    <p className="mt-1 text-[13px] font-semibold text-[#1B1718] mibi-tabular">
                      {cliente ? formatARS(precioCliente) : 'Consultar'}
                    </p>
                  </div>

                  {cliente && primeraDisp && (
                    <button
                      type="button"
                      onClick={() =>
                        onQuickAddSingle(pieza, primeraDisp.codigo, primeraDisp.etiqueta)
                      }
                      aria-label={`Sumar 1 unidad de ${pieza.nombre}`}
                      title={`Sumar 1 × ${primeraDisp.etiqueta}`}
                      className="w-8 h-8 rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] text-[#1B1718] flex items-center justify-center shrink-0 lg:opacity-0 lg:group-hover:opacity-100 focus-visible:opacity-100 transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B1718]"
                    >
                      <svg
                        className="w-4 h-4"
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2.2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M12 5v14" />
                        <path d="M5 12h14" />
                      </svg>
                    </button>
                  )}
                </div>
              );
            })}
          </div>

          {/* Barra inferior de acciones */}
          <div className="pt-3.5 border-t border-[#F2DCE6] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onExplorarMundo(activeMundo.nombre)}
              className="mibi-btn-pink-sweep rounded-full px-5 sm:px-6 py-2.5 text-[13px]"
            >
              <span>
                Explorar línea {activeMundo.nombre} ({activeMundo.cantidadTotal})
              </span>
            </button>

            {cliente && activeMundoSetEntries.length > 0 && (
              <button
                type="button"
                onClick={() => onSumarSetMundo(activeMundo)}
                className={`rounded-full px-4 py-2 text-[12.5px] font-semibold border transition-colors ${
                  setFeedbackMundoId === activeMundo.id
                    ? 'bg-[#F4B6CE] border-[#F4B6CE] text-[#1B1718]'
                    : 'bg-[#FFFDFE] border-[#E9C1D3] text-[#1B1718] hover:bg-[#FCEBF2] hover:border-[#F4B6CE]'
                }`}
              >
                {setFeedbackMundoId === activeMundo.id
                  ? '✓ Set sumado a la bolsa'
                  : `Sumar set muestra (+${activeMundoSetEntries.length} u.)`}
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
