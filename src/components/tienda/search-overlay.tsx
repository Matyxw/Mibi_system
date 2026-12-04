'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatARS } from '@/lib/finanzas';
import {
  calcularPrecioNetoCliente,
  filtrarImagenesValidas,
  labelRubro,
  prewarmProduct,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import type { ProductoTiendaDTO } from '@/lib/types';

interface SearchOverlayProps {
  open: boolean;
  catalogo: ReadonlyArray<ProductoTiendaDTO>;
  descuentoCliente: number;
  cartQtyMap: ReadonlyMap<string, number>;
  inputRef: React.RefObject<HTMLInputElement | null>;
  onClose: () => void;
  onAddMany: (entries: ReadonlyArray<CarritoItemEntrada>, label: string) => void;
}

const SUGGESTED_SEARCHES = [
  'Shark',
  'Lovely',
  'Chalecos',
  'Antiparras',
  'Zapatillas',
  'Mochilas',
  'Ponchos',
  'Pilusos'
];

export function SearchOverlay({
  open,
  catalogo,
  descuentoCliente,
  cartQtyMap,
  inputRef,
  onClose,
  onAddMany
}: SearchOverlayProps) {
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState('');
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const resultRefs = useRef<Array<HTMLDivElement | null>>([]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return catalogo
      .filter((p) => {
        if (
          p.nombre.toLowerCase().includes(q) ||
          p.idGrupo.toLowerCase().includes(q) ||
          labelRubro(p.rubro).toLowerCase().includes(q)
        ) {
          return true;
        }
        return p.variantes.some(
          (v) => v.codigo.toLowerCase().includes(q) || v.etiqueta.toLowerCase().includes(q)
        );
      })
      .slice(0, 14);
  }, [catalogo, searchQuery]);

  useEffect(() => {
    setSearchActiveIdx(0);
  }, [searchQuery]);

  useEffect(() => {
    if (!open) {
      setSearchQuery('');
    }
  }, [open]);

  useEffect(() => {
    if (!open || searchResults.length === 0) return;
    resultRefs.current[searchActiveIdx]?.scrollIntoView({ block: 'nearest' });
  }, [open, searchActiveIdx, searchResults.length]);

  if (!open) return null;

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
    if (ev.key === 'Escape') {
      ev.preventDefault();
      onClose();
      return;
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault();
      setSearchActiveIdx((prev) =>
        searchResults.length === 0 ? 0 : (prev + 1) % searchResults.length
      );
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault();
      setSearchActiveIdx((prev) =>
        searchResults.length === 0
          ? 0
          : (prev - 1 + searchResults.length) % searchResults.length
      );
    } else if (ev.key === 'Enter' && searchResults[searchActiveIdx]) {
      ev.preventDefault();
      const chosen = searchResults[searchActiveIdx];
      onClose();
      setSearchQuery('');
      router.push(`/tienda/producto/${chosen.slug}`);
    }
  };

  const handleAddQuickCurveFromSearch = (prod: ProductoTiendaDTO) => {
    const entries: CarritoItemEntrada[] = [];
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      const enBolsa = cartQtyMap.get(v.codigo.trim().toUpperCase()) ?? 0;
      const restante = Math.max(0, disp - enBolsa);
      const toAdd = Math.min(2, restante);
      if (toAdd > 0) {
        entries.push({ codigo: v.codigo, cantidad: toAdd });
      }
    }
    if (entries.length > 0) {
      onAddMany(entries, prod.nombre);
    }
  };

  return (
    <>
      <div
        className="mibi-no-print mibi-backdrop-fade fixed inset-0 top-[60px] z-30 bg-[#1B1718]/20"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Buscador de colección"
        className="mibi-no-print mibi-search-drop fixed inset-x-0 top-[60px] z-40 bg-[#FFFDFE] border-b border-[#E9C1D3]"
      >
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6">
          <div className="flex items-center gap-4 border-b border-[#E9C1D3]">
            <input
              ref={inputRef}
              type="text"
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={searchResults.length > 0}
              aria-controls="tienda-search-listbox"
              aria-activedescendant={
                searchResults[searchActiveIdx] ? `tienda-search-opt-${searchActiveIdx}` : undefined
              }
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearchKeyDown}
              placeholder="Buscar por personaje, prenda, código o rubro..."
              className="w-full h-11 bg-transparent text-[15px] font-normal text-[#1B1718] placeholder:text-[#76686F] focus:outline-none"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('');
                  inputRef.current?.focus();
                }}
                className="shrink-0 text-[12px] font-medium text-[#76686F] hover:text-[#1B1718]"
              >
                Limpiar
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 text-[12px] font-semibold text-[#1B1718] hover:text-[#4E4348]"
            >
              Cerrar
            </button>
          </div>

          {!searchQuery.trim() ? (
            <div className="mt-4 flex flex-wrap items-center gap-2 text-[12px] text-[#76686F]">
              <span>Sugerencias:</span>
              {SUGGESTED_SEARCHES.map((term) => (
                <button
                  key={term}
                  type="button"
                  onClick={() => {
                    setSearchQuery(term);
                    inputRef.current?.focus();
                  }}
                  className="rounded-full px-3 py-1 bg-[#FCEBF2] text-[#1B1718] font-medium hover:bg-[#F9D5E4] transition-colors duration-200"
                >
                  {term}
                </button>
              ))}
            </div>
          ) : searchResults.length === 0 ? (
            <p className="mt-6 text-[13px] text-[#4E4348]">
              Sin coincidencias para &ldquo;{searchQuery}&rdquo;. Probá con otro personaje, código o
              rubro.
            </p>
          ) : (
            <div
              id="tienda-search-listbox"
              role="listbox"
              aria-label="Resultados de búsqueda"
              className="max-h-[60vh] overflow-y-auto mt-4 divide-y divide-[#F2DCE6]"
            >
              {searchResults.map((prod, idx) => {
                const variantesActivas = prod.variantes.filter((v) => v.activo);
                const stockTotal = variantesActivas.reduce(
                  (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                  0
                );
                const tieneCupoRestante = variantesActivas.some((v) => {
                  const disp = Math.max(0, v.stockActual - v.stockReservado);
                  const enBolsa = cartQtyMap.get(v.codigo.trim().toUpperCase()) ?? 0;
                  return disp - enBolsa > 0;
                });
                const active = idx === searchActiveIdx;
                const netCliente = calcularPrecioNetoCliente(prod.precioNeto, descuentoCliente);
                const codigos = variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;
                const thumbUrl = filtrarImagenesValidas(prod.imagenes)[0]?.url;

                return (
                  <div
                    key={prod.idGrupo}
                    id={`tienda-search-opt-${idx}`}
                    ref={(el) => {
                      resultRefs.current[idx] = el;
                    }}
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => prewarmProduct(prod.slug, thumbUrl, router.prefetch)}
                    className={`py-3 px-3 rounded-[12px] flex items-center justify-between gap-4 transition-colors duration-150 ${
                      active ? 'bg-[#FCEBF2]' : 'hover:bg-[#FFF4F8]'
                    }`}
                  >
                    <Link
                      href={`/tienda/producto/${prod.slug}`}
                      onFocus={() => prewarmProduct(prod.slug, thumbUrl, router.prefetch)}
                      onTouchStart={() => prewarmProduct(prod.slug, thumbUrl, router.prefetch)}
                      onClick={() => {
                        onClose();
                        setSearchQuery('');
                      }}
                      className="flex items-center gap-4 min-w-0 flex-1"
                    >
                      <div className="w-[46px] h-[58px] rounded-[12px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                        {thumbUrl ? (
                          <img
                            src={thumbUrl}
                            alt={prod.nombre}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="mibi-display text-[13px] text-[#76686F]">Mibi</span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <p className="text-[14px] font-semibold text-[#1B1718] truncate">
                          {prod.nombre}
                        </p>
                        <p className="text-[12px] font-normal text-[#76686F] mibi-tabular truncate">
                          {codigos} · {labelRubro(prod.rubro)}
                        </p>
                      </div>
                    </Link>

                    <div className="flex items-center gap-4 shrink-0">
                      <span className="text-[14px] font-semibold text-[#1B1718] mibi-tabular">
                        {formatARS(netCliente)}
                      </span>
                      <button
                        type="button"
                        disabled={!tieneCupoRestante}
                        title={
                          stockTotal > 0 && !tieneCupoRestante
                            ? 'Ya cargaste el stock disponible en tu bolsa'
                            : undefined
                        }
                        onClick={() => handleAddQuickCurveFromSearch(prod)}
                        className="rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] px-3 py-1 text-[11px] font-semibold text-[#1B1718] disabled:bg-[#F2DCE6] disabled:text-[#76686F] disabled:cursor-not-allowed transition-colors"
                      >
                        {stockTotal > 0 && !tieneCupoRestante ? 'En bolsa' : '+ Curva'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}
