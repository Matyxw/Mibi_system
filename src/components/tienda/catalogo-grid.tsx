'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Check, Plus, Search } from 'lucide-react';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import { buildTiendaFilterUrl, labelRubro } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';

interface CatalogoGridProps {
  catalogo: ProductoTiendaDTO[];
  cliente: ClientePublicoDTO | null;
  compraMinimaMontoNeto: number;
}

type OrdenCatalogo = 'destacados' | 'precio_asc' | 'precio_desc' | 'codigo';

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

  const rubrosDisponibles = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalogo) {
      set.add(p.rubro.toUpperCase());
    }
    const orderHint = ['CHAL', 'PON', 'REM', 'BZO', 'GOR', 'ANT', 'TRJ', 'ACC', 'BAG', 'OTR'];
    return Array.from(set).sort((a, b) => {
      const ia = orderHint.indexOf(a);
      const ib = orderHint.indexOf(b);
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

  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const handleQuickAdd = (prod: ProductoTiendaDTO, codigo: string, etiqueta: string) => {
    cart.addItem(codigo, 1, `${prod.nombre} (${etiqueta})`);
    setAddedFeedback(codigo);
    window.setTimeout(() => {
      setAddedFeedback((prev) => (prev === codigo ? '' : prev));
    }, 1500);
  };

  return (
    <div>
      {/* Cabecera editorial 2 columnas sobre alabastro */}
      <section className="bg-[#FAF9F7] border-b border-[#E8E6E1]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-4">
            <p className="mibi-eyebrow text-[#63636B]">
              Colección Vigente · Stock Real en Depósito
            </p>
            <h1 className="text-[28px] sm:text-[36px] leading-[1.15] font-semibold mibi-display-title text-[#111111]">
              {cliente
                ? `Catálogo Mayorista · ${cliente.nombreFantasia}`
                : 'Catálogo Mayorista MIBI Kids Argentina'}
            </h1>
            <p className="text-[14px] text-[#3F3F46] max-w-[540px] leading-relaxed">
              Chalecos de flotación, ponchos, remeras con protección UV50+ y accesorios de temporada.
              {cliente
                ? ` Tu cuenta opera con precios netos${descuentoCliente > 0 ? ` y bonificación automática del ${descuentoCliente}%` : ''} (compra mínima ${formatARS(compraMinimaMontoNeto)} netos).`
                : ' Ingresá con tu cuenta comercial habilitada para operar precios mayoristas y disponibilidad por talle.'}
            </p>
            <div className="pt-1 flex flex-wrap gap-3">
              {cliente ? (
                <Link href="/tienda/pedido-rapido" className="mibi-btn-primary">
                  <span>Cargar en Planilla Rápida</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              ) : (
                <Link href="/tienda/ingresar" className="mibi-btn-primary">
                  <span>Ingresar como mayorista</span>
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
              {cliente && (
                <Link href="/tienda/mi-cuenta" className="mibi-btn-secondary">
                  Ver mis pedidos
                </Link>
              )}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="aspect-[16/10] bg-[#F6F5F2] border border-[#E8E6E1] overflow-hidden">
              <img
                src="/tienda/hero-editorial.webp"
                alt="Editorial MIBI Kids Mayorista"
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        </div>
      </section>

      {/* Barra de filtros y categorías */}
      <section className="border-b border-[#E8E6E1] bg-white">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-4 space-y-4">
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                setRubroActivo('');
                syncUrlParams({ rubro: '' });
              }}
              className={`px-3 py-1.5 text-[12px] whitespace-nowrap border rounded-[2px] transition-colors ${
                rubroActivo === ''
                  ? 'bg-[#111111] text-white border-[#111111] font-medium'
                  : 'bg-white text-[#3F3F46] border-[#E8E6E1] hover:border-[#111111]'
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
                  className={`px-3 py-1.5 text-[12px] whitespace-nowrap border rounded-[2px] transition-colors ${
                    active
                      ? 'bg-[#111111] text-white border-[#111111] font-medium'
                      : 'bg-white text-[#3F3F46] border-[#E8E6E1] hover:border-[#111111]'
                  }`}
                >
                  {labelRubro(rub)}
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="relative w-full sm:w-[280px]">
                <Search className="w-3.5 h-3.5 text-[#63636B] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={busqueda}
                  onChange={(e) => {
                    const val = e.target.value;
                    setBusqueda(val);
                    syncUrlParams({ q: val });
                  }}
                  placeholder="Filtrar por código o artículo..."
                  className="w-full h-9 pl-8 pr-3 border border-[#E8E6E1] bg-white text-[13px] text-[#111111] placeholder:text-[#63636B] focus:outline-none focus:border-[#111111]"
                />
              </div>

              <label className="inline-flex items-center gap-2 text-[12px] text-[#111111] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={soloDisponibles}
                  onChange={(e) => {
                    const val = e.target.checked;
                    setSoloDisponibles(val);
                    syncUrlParams({ disponibles: val });
                  }}
                  className="w-4 h-4 accent-[#111111]"
                />
                <span>Solo con stock disponible</span>
              </label>
            </div>

            <div className="flex items-center justify-between sm:justify-end gap-3">
              <span className="text-[12px] text-[#63636B] mibi-tabular">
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
                className="h-9 px-2.5 border border-[#E8E6E1] bg-white text-[12px] text-[#111111] focus:outline-none focus:border-[#111111]"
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

      {/* Grilla editorial */}
      <section className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10">
        {filtrados.length === 0 ? (
          <div className="border border-[#E8E6E1] bg-[#FAF9F7] py-16 px-6 text-center space-y-3">
            <p className="text-[15px] font-medium text-[#111111]">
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
            {filtrados.map((prod) => {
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

              return (
                <article key={prod.idGrupo} className="group flex flex-col">
                  <Link
                    href={`/tienda/producto/${prod.slug}`}
                    className="relative aspect-[4/5] w-full bg-[#F6F5F2] border border-[#E8E6E1] overflow-hidden block rounded-none"
                  >
                    {primaryImg ? (
                      <>
                        <img
                          src={primaryImg}
                          alt={prod.nombre}
                          loading="lazy"
                          className={`w-full h-full object-cover transition-opacity duration-300 ${
                            secondaryImg ? 'group-hover:opacity-0' : ''
                          }`}
                        />
                        {secondaryImg && (
                          <img
                            src={secondaryImg}
                            alt=""
                            loading="lazy"
                            className="absolute inset-0 w-full h-full object-cover opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                          />
                        )}
                      </>
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center p-4 text-center">
                        <span className="mibi-eyebrow text-[#63636B]">
                          {labelRubro(prod.rubro)}
                        </span>
                        <span className="mt-1 text-[16px] font-semibold text-[#111111] mibi-tabular">
                          Art. {prod.idGrupo}
                        </span>
                      </div>
                    )}

                    {/* Insignias reales únicamente */}
                    <div className="absolute top-2.5 left-2.5 flex flex-col gap-1">
                      {sinStock && (
                        <span className="px-2 py-0.5 bg-[#111111] text-white text-[10px] font-medium uppercase tracking-[0.06em] rounded-[2px]">
                          Sin stock
                        </span>
                      )}
                      {!sinStock && prod.novedad && (
                        <span className="px-2 py-0.5 bg-[#F4B6CE] text-[#111111] text-[10px] font-semibold uppercase tracking-[0.06em] rounded-[2px]">
                          Nuevo
                        </span>
                      )}
                      {!sinStock && !prod.novedad && cliente && descuentoCliente > 0 && (
                        <span className="px-2 py-0.5 bg-white border border-[#E8E6E1] text-[#111111] text-[10px] font-medium rounded-[2px] mibi-tabular">
                          -{descuentoCliente}%
                        </span>
                      )}
                    </div>
                  </Link>

                  <div className="pt-3 flex-1 flex flex-col justify-between space-y-2.5">
                    <div>
                      <p className="mibi-eyebrow text-[#63636B]">
                        {labelRubro(prod.rubro)} · {prod.idGrupo}
                      </p>
                      <Link
                        href={`/tienda/producto/${prod.slug}`}
                        className="mt-0.5 block text-[14px] font-medium text-[#111111] hover:underline underline-offset-4 line-clamp-2"
                      >
                        {prod.nombre}
                      </Link>
                    </div>

                    {cliente ? (
                      <div className="space-y-2">
                        <div className="flex items-baseline gap-2 flex-wrap">
                          <span className="text-[15px] font-semibold text-[#111111] mibi-tabular">
                            {formatARS(precioFinal)}
                          </span>
                          {(descuentoCliente > 0 || tieneDescuentoLista) && (
                            <span className="text-[12px] text-[#63636B] line-through mibi-tabular">
                              {formatARS(
                                descuentoCliente > 0
                                  ? prod.precioNeto
                                  : (prod.precioListaAnterior ?? prod.precioNeto)
                              )}
                            </span>
                          )}
                          <span className="text-[11px] text-[#63636B]">+ IVA</span>
                        </div>

                        {/* Talles rápidos */}
                        {variantesActivas.length > 0 && (
                          <div className="flex flex-wrap gap-1 pt-0.5">
                            {variantesActivas.slice(0, 5).map((v) => {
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
                                      ? `Agregar 1 u. (${v.etiqueta}) — ${disp} disponibles`
                                      : `${v.etiqueta} sin stock`
                                  }
                                  className={`h-7 px-2 text-[11px] border rounded-[2px] inline-flex items-center gap-1 transition-colors mibi-tabular ${
                                    disp <= 0
                                      ? 'border-[#E8E6E1] text-[#63636B] bg-[#FAF9F7] opacity-50 line-through cursor-not-allowed'
                                      : justAdded
                                        ? 'border-[#15803D] bg-[#DCFCE7] text-[#15803D] font-medium'
                                        : 'border-[#E8E6E1] bg-white text-[#111111] hover:border-[#111111]'
                                  }`}
                                >
                                  <span>{v.etiqueta}</span>
                                  {disp > 0 &&
                                    (justAdded ? (
                                      <Check className="w-2.5 h-2.5" />
                                    ) : (
                                      <Plus className="w-2.5 h-2.5 text-[#63636B]" />
                                    ))}
                                </button>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    ) : (
                      <p className="text-[12px] text-[#63636B]">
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
    </div>
  );
}
