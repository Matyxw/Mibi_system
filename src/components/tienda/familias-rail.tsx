'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';

export interface FamiliaVisualItem {
  rubro: string;
  label: string;
  cantidad: number;
  imagenUrl: string;
}

interface FamiliasRailProps {
  familias: ReadonlyArray<FamiliaVisualItem>;
  rubroActivo: string;
  totalCatalogo: number;
  onSelectRubro: (rubro: string) => void;
}

export function FamiliasRail({
  familias,
  rubroActivo,
  totalCatalogo,
  onSelectRubro
}: FamiliasRailProps) {
  const railRef = useRef<HTMLDivElement | null>(null);
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [isDragging, setIsDragging] = useState(false);

  const dragStateRef = useRef<{
    active: boolean;
    startX: number;
    startScrollLeft: number;
    moved: boolean;
  }>({ active: false, startX: 0, startScrollLeft: 0, moved: false });
  const suppressNextClickRef = useRef(false);

  const SCROLL_EPSILON = 2;

  const updateScrollBounds = useCallback(() => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    setCanScrollLeft(el.scrollLeft > SCROLL_EPSILON);
    setCanScrollRight(maxScroll - el.scrollLeft > SCROLL_EPSILON);
  }, []);

  useEffect(() => {
    let cancelled = false;
    updateScrollBounds();
    const el = railRef.current;
    if (!el) return;

    const onScroll = () => updateScrollBounds();
    el.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll, { passive: true });

    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(() => updateScrollBounds());
      ro.observe(el);
    }

    if (typeof document !== 'undefined' && document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        if (!cancelled) updateScrollBounds();
      });
    }

    return () => {
      cancelled = true;
      el.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      ro?.disconnect();
    };
  }, [familias.length, updateScrollBounds]);

  useEffect(() => {
    const onWindowMouseMove = (ev: MouseEvent) => {
      const ds = dragStateRef.current;
      const el = railRef.current;
      if (!ds.active || !el) return;
      const dx = ev.clientX - ds.startX;
      if (Math.abs(dx) > 6) {
        ds.moved = true;
      }
      if (ds.moved) {
        el.scrollLeft = ds.startScrollLeft - dx;
      }
    };

    const onWindowMouseUp = () => {
      if (!dragStateRef.current.active) return;
      suppressNextClickRef.current = dragStateRef.current.moved;
      dragStateRef.current.active = false;
      dragStateRef.current.moved = false;
      setIsDragging(false);
      updateScrollBounds();
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [updateScrollBounds]);

  const scrollByFraction = (dir: -1 | 1) => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const delta = Math.max(220, Math.round(el.clientWidth * 0.72));
    const rawTarget = el.scrollLeft + dir * delta;
    const target =
      rawTarget <= SCROLL_EPSILON
        ? 0
        : maxScroll - rawTarget <= SCROLL_EPSILON
          ? maxScroll
          : rawTarget;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  const handleRailKeyDown = (ev: React.KeyboardEvent<HTMLDivElement>) => {
    const el = railRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (ev.key === 'ArrowRight') {
      ev.preventDefault();
      scrollByFraction(1);
    } else if (ev.key === 'ArrowLeft') {
      ev.preventDefault();
      scrollByFraction(-1);
    } else if (ev.key === 'Home') {
      ev.preventDefault();
      el.scrollTo({ left: 0, behavior: 'smooth' });
    } else if (ev.key === 'End') {
      ev.preventDefault();
      el.scrollTo({ left: maxScroll, behavior: 'smooth' });
    }
  };

  if (familias.length === 0) return null;

  return (
    <section aria-label="Familias de producto" className="border-b border-[#F2DCE6] bg-[#FFF5F9]">
      <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6 md:py-8">
        <div className="flex items-center justify-between gap-4 mb-4">
          <div className="flex items-baseline gap-3">
            <h2 className="mibi-display text-[22px] md:text-[26px] font-medium text-[#1B1718]">
              Familias de temporada
            </h2>
            <span className="hidden sm:inline text-[12px] font-medium text-[#76686F] mibi-tabular">
              {totalCatalogo} modelos
            </span>
          </div>

          <div className="flex items-center gap-2">
            <span className="sm:hidden text-[12px] font-medium text-[#76686F] mibi-tabular mr-1">
              {totalCatalogo} modelos
            </span>
            <button
              type="button"
              onClick={() => scrollByFraction(-1)}
              disabled={!canScrollLeft}
              aria-label="Desplazar familias hacia la izquierda"
              className="hidden md:inline-flex w-8 h-8 rounded-full border border-[#EBC6D7] bg-[#FFFDFE] text-[#1B1718] items-center justify-center hover:bg-[#F4B6CE] hover:border-[#F4B6CE] disabled:opacity-35 disabled:hover:bg-[#FFFDFE] transition-colors duration-200"
            >
              ‹
            </button>
            <button
              type="button"
              onClick={() => scrollByFraction(1)}
              disabled={!canScrollRight}
              aria-label="Desplazar familias hacia la derecha"
              className="hidden md:inline-flex w-8 h-8 rounded-full border border-[#EBC6D7] bg-[#FFFDFE] text-[#1B1718] items-center justify-center hover:bg-[#F4B6CE] hover:border-[#F4B6CE] disabled:opacity-35 disabled:hover:bg-[#FFFDFE] transition-colors duration-200"
            >
              ›
            </button>
          </div>
        </div>

        <div className="relative">
          {/* Flecha flotante izquierda */}
          <button
            type="button"
            onClick={() => scrollByFraction(-1)}
            aria-label="Ver familias anteriores"
            tabIndex={canScrollLeft ? 0 : -1}
            className={`hidden md:flex absolute left-2 top-[40%] -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/95 border border-[#EBC6D7] text-[#1B1718] hover:bg-[#F4B6CE] hover:border-[#F4B6CE] items-center justify-center text-[18px] leading-none transition-all duration-200 ${
              canScrollLeft
                ? 'opacity-100 translate-x-0 pointer-events-auto'
                : 'opacity-0 -translate-x-2 pointer-events-none'
            }`}
          >
            ‹
          </button>

          {/* Pista horizontal con edge mask pura y drag con mouse */}
          <div
            ref={railRef}
            tabIndex={0}
            role="region"
            aria-label="Carrusel de familias de temporada"
            data-fade-left={canScrollLeft ? 'true' : 'false'}
            data-fade-right={canScrollRight ? 'true' : 'false'}
            onKeyDown={handleRailKeyDown}
            onClickCapture={(ev) => {
              if (suppressNextClickRef.current) {
                suppressNextClickRef.current = false;
                ev.preventDefault();
                ev.stopPropagation();
              }
            }}
            onMouseDown={(ev) => {
              if (ev.button !== 0 || !railRef.current) return;
              suppressNextClickRef.current = false;
              dragStateRef.current = {
                active: true,
                startX: ev.clientX,
                startScrollLeft: railRef.current.scrollLeft,
                moved: false
              };
              setIsDragging(true);
            }}
            onWheel={(ev) => {
              if (ev.shiftKey && railRef.current) {
                ev.preventDefault();
                railRef.current.scrollLeft += ev.deltaY;
              }
            }}
            className={`mibi-edge-mask flex items-start gap-3.5 md:gap-5 overflow-x-auto no-scrollbar select-none focus:outline-none ${
              isDragging ? 'cursor-grabbing' : 'snap-x cursor-grab'
            }`}
          >
            {familias.map((fam) => (
              <button
                key={fam.rubro}
                type="button"
                onClick={() => onSelectRubro(fam.rubro)}
                className="group snap-start shrink-0 w-[120px] sm:w-[138px] text-left focus:outline-none"
              >
                <div className="aspect-[4/5] w-full rounded-[10px] bg-[#FFF4F8] overflow-hidden">
                  <img
                    src={fam.imagenUrl}
                    alt={fam.label}
                    draggable={false}
                    loading="eager"
                    onLoad={updateScrollBounds}
                    className="w-full h-full object-cover transition-transform duration-500 ease-[var(--ease-editorial)] group-hover:scale-[1.04]"
                  />
                </div>
                <div className="pt-2.5 flex items-baseline justify-between gap-2">
                  <span
                    data-active={rubroActivo === fam.rubro ? 'true' : 'false'}
                    className="mibi-family-underline text-[13px] font-semibold text-[#1B1718] truncate"
                  >
                    {fam.label}
                  </span>
                  <span className="text-[12px] text-[#76686F] mibi-tabular shrink-0">
                    {fam.cantidad}
                  </span>
                </div>
              </button>
            ))}
          </div>

          {/* Flecha flotante derecha */}
          <button
            type="button"
            onClick={() => scrollByFraction(1)}
            aria-label="Ver más familias a la derecha"
            tabIndex={canScrollRight ? 0 : -1}
            className={`hidden md:flex absolute right-2 top-[40%] -translate-y-1/2 z-10 w-10 h-10 rounded-full bg-white/95 border border-[#EBC6D7] text-[#1B1718] hover:bg-[#F4B6CE] hover:border-[#F4B6CE] items-center justify-center text-[18px] leading-none transition-all duration-200 ${
              canScrollRight
                ? 'opacity-100 translate-x-0 pointer-events-auto'
                : 'opacity-0 translate-x-2 pointer-events-none'
            }`}
          >
            ›
          </button>
        </div>
      </div>
    </section>
  );
}
