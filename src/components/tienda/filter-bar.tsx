'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { labelRubro } from '@/lib/tienda-client';
import { HoverDropdown } from './hover-dropdown';

export type OrdenCatalogo = 'destacados' | 'precio_asc' | 'precio_desc' | 'codigo';
export type VistaCatalogoModo = 'catalogo' | 'lista';

const ORDEN_OPTIONS = [
  { value: 'destacados', label: 'Destacados' },
  { value: 'precio_asc', label: 'Menor precio' },
  { value: 'precio_desc', label: 'Mayor precio' },
  { value: 'codigo', label: 'Código A–Z' }
] as const;

interface FilterBarProps {
  rubrosDisponibles: ReadonlyArray<string>;
  rubroActivo: string;
  orden: OrdenCatalogo;
  soloDisponibles: boolean;
  busqueda: string;
  vistaModo: VistaCatalogoModo;
  onSelectRubro: (rubro: string) => void;
  onChangeOrden: (orden: OrdenCatalogo) => void;
  onToggleDisponibles: () => void;
  onClearBusqueda: () => void;
  onChangeVista: (vista: VistaCatalogoModo) => void;
  barRef?: React.Ref<HTMLElement>;
}

export function FilterBar({
  rubrosDisponibles,
  rubroActivo,
  orden,
  soloDisponibles,
  busqueda,
  vistaModo,
  onSelectRubro,
  onChangeOrden,
  onToggleDisponibles,
  onClearBusqueda,
  onChangeVista,
  barRef
}: FilterBarProps) {
  const [desktopRubrosOpen, setDesktopRubrosOpen] = useState(false);
  const [mobileRubrosOpen, setMobileRubrosOpen] = useState(false);
  const [trayCanLeft, setTrayCanLeft] = useState(false);
  const [trayCanRight, setTrayCanRight] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const desktopContainerRef = useRef<HTMLDivElement | null>(null);
  const desktopTriggerRef = useRef<HTMLButtonElement | null>(null);
  const desktopTrayScrollRef = useRef<HTMLDivElement | null>(null);
  const openedModeRef = useRef<'hover' | 'click' | null>(null);
  const openedAtRef = useRef<number>(0);
  const escSuppressedRef = useRef<boolean>(false);

  const SCROLL_EPSILON = 2;

  const updateTrayScrollBounds = useCallback(() => {
    const el = desktopTrayScrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setTrayCanLeft(el.scrollLeft > SCROLL_EPSILON);
    setTrayCanRight(maxScroll - el.scrollLeft > SCROLL_EPSILON);
  }, []);

  const clearGrace = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const openDesktopRubros = (mode: 'hover' | 'click') => {
    if (mode === 'hover' && escSuppressedRef.current) return;
    escSuppressedRef.current = false;
    clearGrace();
    if (!desktopRubrosOpen) {
      openedAtRef.current = Date.now();
    }
    openedModeRef.current = mode;
    setDesktopRubrosOpen(true);
  };

  const closeDesktopRubrosDelayed = () => {
    escSuppressedRef.current = false;
    if (openedModeRef.current !== 'hover') return;
    clearGrace();
    closeTimerRef.current = window.setTimeout(() => {
      openedModeRef.current = null;
      setDesktopRubrosOpen(false);
    }, 180);
  };

  const handleDesktopTriggerClick = () => {
    escSuppressedRef.current = false;
    if (!desktopRubrosOpen) {
      openDesktopRubros('click');
      return;
    }
    if (openedModeRef.current === 'hover' && Date.now() - openedAtRef.current < 350) {
      clearGrace();
      openedModeRef.current = 'click';
      return;
    }
    clearGrace();
    openedModeRef.current = null;
    setDesktopRubrosOpen(false);
  };

  useEffect(() => () => clearGrace(), []);

  useEffect(() => {
    const el = desktopTrayScrollRef.current;
    if (!el) return;
    const onScroll = () => updateTrayScrollBounds();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(onScroll);
      ro.observe(el);
    }
    const raf = window.requestAnimationFrame(updateTrayScrollBounds);
    const settleTimer = window.setTimeout(updateTrayScrollBounds, 380);
    return () => {
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      ro?.disconnect();
      window.cancelAnimationFrame(raf);
      window.clearTimeout(settleTimer);
    };
  }, [desktopRubrosOpen, rubrosDisponibles.length, updateTrayScrollBounds]);

  useEffect(() => {
    if (!desktopRubrosOpen) return;
    const onDocDown = (ev: MouseEvent) => {
      if (desktopContainerRef.current && !desktopContainerRef.current.contains(ev.target as Node)) {
        clearGrace();
        openedModeRef.current = null;
        setDesktopRubrosOpen(false);
      }
    };
    const onEsc = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        clearGrace();
        escSuppressedRef.current = true;
        openedModeRef.current = null;
        setDesktopRubrosOpen(false);
        window.requestAnimationFrame(() => desktopTriggerRef.current?.focus());
      }
    };
    document.addEventListener('mousedown', onDocDown);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onDocDown);
      window.removeEventListener('keydown', onEsc);
    };
  }, [desktopRubrosOpen]);

  const scrollTray = (dir: -1 | 1) => {
    const el = desktopTrayScrollRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const delta = 180;
    const rawTarget = el.scrollLeft + dir * delta;
    const target =
      rawTarget <= SCROLL_EPSILON
        ? 0
        : maxScroll - rawTarget <= SCROLL_EPSILON
          ? maxScroll
          : rawTarget;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  const handleChooseRubroDesktop = (rubro: string) => {
    clearGrace();
    openedModeRef.current = null;
    onSelectRubro(rubro);
    setDesktopRubrosOpen(false);
  };

  const handleChooseRubroMobile = (rubro: string) => {
    onSelectRubro(rubro);
    setMobileRubrosOpen(false);
  };

  return (
    <section
      id="catalogo"
      ref={barRef}
      className="sticky top-[60px] z-30 scroll-mt-[68px] bg-[#FFFDFE] border-b border-[#F2DCE6]"
    >
      {/* Desktop >= 1024px: Botón compacto + despliegue horizontal al hover + HoverDropdown ordenamiento */}
      <div className="hidden lg:flex max-w-[1440px] mx-auto px-6 lg:px-10 h-14 items-center justify-between gap-4">
        <div
          ref={desktopContainerRef}
          onMouseEnter={() => openDesktopRubros('hover')}
          onMouseLeave={closeDesktopRubrosDelayed}
          onBlur={(ev) => {
            if (desktopRubrosOpen && !desktopContainerRef.current?.contains(ev.relatedTarget as Node)) {
              clearGrace();
              openedModeRef.current = null;
              setDesktopRubrosOpen(false);
            }
          }}
          className="flex items-center gap-2 min-w-0 flex-1"
        >
          {/* Botón disparador compacto */}
          {rubroActivo ? (
            <div className="shrink-0 h-9 rounded-full bg-[#F4B6CE] text-[#1B1718] pl-4 pr-1.5 inline-flex items-center gap-1.5 text-[13px] font-semibold">
              <button
                ref={desktopTriggerRef}
                type="button"
                onClick={handleDesktopTriggerClick}
                aria-expanded={desktopRubrosOpen}
                aria-label="Cambiar filtro de rubro"
                className="inline-flex items-center gap-1.5"
              >
                <span>Rubro: {labelRubro(rubroActivo)}</span>
                <span
                  aria-hidden="true"
                  className={`inline-block text-[14px] leading-none transition-transform duration-200 ${
                    desktopRubrosOpen ? 'rotate-180' : 'rotate-0'
                  }`}
                >
                  ›
                </span>
              </button>
              <button
                type="button"
                onClick={() => handleChooseRubroDesktop('')}
                aria-label="Quitar filtro de rubro"
                className="w-6 h-6 rounded-full hover:bg-[#1B1718]/10 inline-flex items-center justify-center text-[13px] transition-colors"
              >
                ×
              </button>
            </div>
          ) : (
            <button
              ref={desktopTriggerRef}
              type="button"
              onClick={handleDesktopTriggerClick}
              aria-expanded={desktopRubrosOpen}
              className="shrink-0 h-9 px-4 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FFF4F8] text-[#1B1718] text-[13px] font-medium inline-flex items-center gap-2 transition-colors duration-200"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 16 16"
                fill="none"
                aria-hidden="true"
                className="text-[#4E4348]"
              >
                <path
                  d="M2.5 4.5H13.5M4.5 8H11.5M6.5 11.5H9.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                />
              </svg>
              <span>Filtrar por rubro</span>
              <span
                aria-hidden="true"
                className={`text-[14px] leading-none text-[#4E4348] transition-transform duration-200 ${
                  desktopRubrosOpen ? 'rotate-180' : 'rotate-0'
                }`}
              >
                ›
              </span>
            </button>
          )}

          {/* Riel horizontal que se despliega suavemente hacia la derecha al hover */}
          <div
            aria-hidden={!desktopRubrosOpen}
            className={`flex items-center min-w-0 transition-[max-width,opacity,transform] duration-[360ms] ease-[var(--ease-editorial)] overflow-hidden ${
              desktopRubrosOpen
                ? 'max-w-[740px] opacity-100 translate-x-0 pointer-events-auto'
                : 'max-w-0 opacity-0 -translate-x-2 pointer-events-none'
            }`}
          >
            {trayCanLeft && (
              <button
                type="button"
                tabIndex={desktopRubrosOpen ? 0 : -1}
                aria-label="Desplazar rubros hacia la izquierda"
                onClick={() => scrollTray(-1)}
                className="shrink-0 w-7 h-7 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[13px] mr-1"
              >
                ‹
              </button>
            )}
            <div
              ref={desktopTrayScrollRef}
              data-fade-left={trayCanLeft ? 'true' : 'false'}
              data-fade-right={trayCanRight ? 'true' : 'false'}
              className="mibi-edge-mask flex items-center gap-1.5 overflow-x-auto no-scrollbar whitespace-nowrap py-1 pr-2 min-w-0"
            >
              <button
                type="button"
                tabIndex={desktopRubrosOpen ? 0 : -1}
                onClick={() => handleChooseRubroDesktop('')}
                className={`h-8 px-3 rounded-full text-[12.5px] transition-colors duration-150 ${
                  rubroActivo === ''
                    ? 'bg-[#FCEBF2] font-semibold text-[#1B1718]'
                    : 'text-[#4E4348] hover:bg-[#FFF4F8] hover:text-[#1B1718]'
                }`}
              >
                Todos
              </button>
              {rubrosDisponibles.map((rub, idx) => {
                const active = rubroActivo === rub;
                return (
                  <button
                    key={rub}
                    type="button"
                    tabIndex={desktopRubrosOpen ? 0 : -1}
                    style={{
                      transitionDelay: desktopRubrosOpen ? `${Math.min(idx * 16, 160)}ms` : '0ms'
                    }}
                    onClick={() => handleChooseRubroDesktop(rub)}
                    className={`h-8 px-3 rounded-full text-[12.5px] transition-all duration-200 ${
                      active
                        ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                        : 'text-[#4E4348] hover:bg-[#FFF4F8] hover:text-[#1B1718]'
                    }`}
                  >
                    {labelRubro(rub)}
                  </button>
                );
              })}
            </div>

            {trayCanRight && (
              <button
                type="button"
                tabIndex={desktopRubrosOpen ? 0 : -1}
                aria-label="Desplazar rubros hacia la derecha"
                onClick={() => scrollTray(1)}
                className="shrink-0 w-7 h-7 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] hover:bg-[#FCEBF2] text-[#1B1718] flex items-center justify-center text-[13px] ml-1"
              >
                ›
              </button>
            )}
          </div>
        </div>

        {/* Controles derechos compactos */}
        <div className="flex items-center gap-3 shrink-0">
          {busqueda.trim() && (
            <div className="h-8 pl-3 pr-1.5 rounded-full bg-[#FCEBF2] text-[#1B1718] text-[12px] font-medium inline-flex items-center gap-1.5">
              <span className="truncate max-w-[140px]">Buscando: {busqueda.trim()}</span>
              <button
                type="button"
                onClick={onClearBusqueda}
                aria-label="Limpiar búsqueda"
                className="w-5 h-5 rounded-full hover:bg-[#F4B6CE] inline-flex items-center justify-center"
              >
                ×
              </button>
            </div>
          )}

          <HoverDropdown
            ariaLabel="Ordenar colección"
            prefix="Ordenar ·"
            options={ORDEN_OPTIONS}
            value={orden}
            onSelect={(val) => onChangeOrden(val as OrdenCatalogo)}
            align="right"
          />

          <button
            type="button"
            onClick={onToggleDisponibles}
            className={`h-9 px-3.5 rounded-full text-[12.5px] font-semibold transition-colors duration-200 ${
              soloDisponibles
                ? 'bg-[#F4B6CE] text-[#1B1718]'
                : 'text-[#4E4348] hover:bg-[#FFF4F8] hover:text-[#1B1718]'
            }`}
          >
            Con stock
          </button>

          <div
            role="tablist"
            aria-label="Modo de visualización"
            className="h-9 p-0.5 rounded-full bg-[#FFF4F8] border border-[#F2DCE6] inline-flex items-center text-[12.5px]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={vistaModo === 'catalogo'}
              onClick={() => onChangeVista('catalogo')}
              className={`h-full px-3 rounded-full transition-colors duration-200 ${
                vistaModo === 'catalogo'
                  ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                  : 'font-medium text-[#76686F] hover:text-[#1B1718]'
              }`}
            >
              Catálogo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={vistaModo === 'lista'}
              onClick={() => onChangeVista('lista')}
              className={`h-full px-3 rounded-full transition-colors duration-200 ${
                vistaModo === 'lista'
                  ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                  : 'font-medium text-[#76686F] hover:text-[#1B1718]'
              }`}
            >
              Lista
            </button>
          </div>
        </div>
      </div>

      {/* Mobile < 1024px: Barra compacta + banda horizontal desplegable al tocar */}
      <div className="lg:hidden">
        <div className="px-3 h-12 flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0 shrink-0">
            {rubroActivo ? (
              <div className="h-8 rounded-full bg-[#F4B6CE] text-[#1B1718] pl-2.5 pr-1 inline-flex items-center gap-1 text-[11.5px] font-semibold max-w-[136px] whitespace-nowrap">
                <button
                  type="button"
                  onClick={() => setMobileRubrosOpen((p) => !p)}
                  className="truncate"
                >
                  {labelRubro(rubroActivo)}
                </button>
                <button
                  type="button"
                  onClick={() => handleChooseRubroMobile('')}
                  aria-label="Quitar rubro"
                  className="w-5 h-5 rounded-full hover:bg-[#1B1718]/10 shrink-0"
                >
                  ×
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setMobileRubrosOpen((p) => !p)}
                aria-expanded={mobileRubrosOpen}
                aria-label="Filtrar por rubro"
                className="h-8 px-2.5 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] text-[11.5px] font-semibold text-[#1B1718] inline-flex items-center gap-1 whitespace-nowrap shrink-0"
              >
                <span>Rubros</span>
                <span aria-hidden="true">{mobileRubrosOpen ? '−' : '›'}</span>
              </button>
            )}

            <button
              type="button"
              onClick={onToggleDisponibles}
              className={`h-8 px-2.5 rounded-full text-[11.5px] font-semibold whitespace-nowrap shrink-0 ${
                soloDisponibles
                  ? 'bg-[#F4B6CE] text-[#1B1718]'
                  : 'text-[#76686F] bg-[#FFF4F8]'
              }`}
            >
              Con stock
            </button>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <HoverDropdown
              ariaLabel="Ordenar colección móvil"
              options={ORDEN_OPTIONS}
              value={orden}
              onSelect={(val) => onChangeOrden(val as OrdenCatalogo)}
              align="right"
              panelWidthClass="min-w-[170px]"
            />

            <div
              role="tablist"
              aria-label="Modo de visualización móvil"
              className="h-8 p-0.5 rounded-full bg-[#FFF4F8] border border-[#F2DCE6] inline-flex items-center text-[11.5px]"
            >
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'catalogo'}
                onClick={() => onChangeVista('catalogo')}
                className={`h-full px-2 rounded-full ${
                  vistaModo === 'catalogo'
                    ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                    : 'text-[#76686F]'
                }`}
              >
                Cat.
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={vistaModo === 'lista'}
                onClick={() => onChangeVista('lista')}
                className={`h-full px-2 rounded-full ${
                  vistaModo === 'lista'
                    ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                    : 'text-[#76686F]'
                }`}
              >
                Lista
              </button>
            </div>
          </div>
        </div>

        {mobileRubrosOpen && (
          <div className="px-4 py-2.5 border-t border-[#F2DCE6] bg-[#FFF4F8]/60 flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => handleChooseRubroMobile('')}
              className={`shrink-0 h-8 px-3 rounded-full text-[12px] ${
                rubroActivo === ''
                  ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                  : 'bg-[#FFFDFE] border border-[#E9C1D3] text-[#4E4348]'
              }`}
            >
              Todos
            </button>
            {rubrosDisponibles.map((rub) => (
              <button
                key={rub}
                type="button"
                onClick={() => handleChooseRubroMobile(rub)}
                className={`shrink-0 h-8 px-3 rounded-full text-[12px] ${
                  rubroActivo === rub
                    ? 'bg-[#F4B6CE] font-semibold text-[#1B1718]'
                    : 'bg-[#FFFDFE] border border-[#E9C1D3] text-[#4E4348]'
                }`}
              >
                {labelRubro(rub)}
              </button>
            ))}
          </div>
        )}

        {busqueda.trim().length > 0 && (
          <div className="px-3 py-2 border-t border-[#F2DCE6] bg-[#FFF4F8]/40 flex items-center justify-between gap-2">
            <span className="text-[12px] font-medium text-[#1B1718] truncate">
              Buscando: {busqueda.trim()}
            </span>
            <button
              type="button"
              onClick={onClearBusqueda}
              aria-label="Limpiar búsqueda"
              className="min-h-[32px] px-2.5 rounded-full hover:bg-[#FCEBF2] text-[#1B1718] text-[13px] font-semibold inline-flex items-center justify-center shrink-0"
            >
              ×
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
