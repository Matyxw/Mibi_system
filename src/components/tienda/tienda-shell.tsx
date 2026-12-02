'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  LogOut,
  MapPin,
  Minus,
  Phone,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  X
} from 'lucide-react';
import { formatARS } from '@/lib/finanzas';
import {
  buildWhatsappCommercialUrl,
  computeCartSummary,
  indexCatalogoByCodigo,
  labelRubro,
  requestTiendaData,
  type CarritoItemEntrada
} from '@/lib/tienda-client';
import type {
  ClientePublicoDTO,
  MetodoPagoOnline,
  ProductoTiendaDTO,
  TiendaConfigRecord
} from '@/lib/types';
import { useCart } from './cart-context';
import { MibiFlowWave } from './mibi-art';

interface TiendaShellProps {
  cliente: ClientePublicoDTO | null;
  config: TiendaConfigRecord;
  catalogo: ProductoTiendaDTO[];
  children: React.ReactNode;
}

interface ValidacionServerState {
  ajustesStock: Array<{
    codigo: string;
    nombreProducto: string;
    etiqueta: string;
    solicitado: number;
    disponible: number;
    ajustadoA: number;
  }>;
  itemsValidos: CarritoItemEntrada[];
  minimosNoAlcanzados: Array<{
    idGrupo: string;
    nombre: string;
    minimo: number;
    actual: number;
  }>;
  cumpleCompraMinima: boolean;
}

const createClientIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mibi_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

export function TiendaShell({
  cliente,
  config,
  catalogo,
  children
}: TiendaShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const cart = useCart();

  const [scrolled, setScrolled] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchActiveIdx, setSearchActiveIdx] = useState(0);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPagoOnline>('QR_MODO');
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [validacion, setValidacion] = useState<ValidacionServerState | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createClientIdempotencyKey());
  const [signingOut, setSigningOut] = useState(false);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 24);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const anuncios = useMemo(() => {
    return config.barraAnuncios.length > 0
      ? config.barraAnuncios
      : [
          `Compra mínima mayorista ${formatARS(config.compraMinimaMontoNeto)} netos`,
          'Stock real sincronizado · Envíos a todo el país desde Belgrano, CABA',
          'Pago inmediato con QR / MODO y Tarjetas'
        ];
  }, [config.barraAnuncios, config.compraMinimaMontoNeto]);

  const marqueeTexto = useMemo(() => anuncios.join('   ·   '), [anuncios]);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, cliente?.descuentoPorc ?? 0),
    [cart.items, catalogoIndex, cliente?.descuentoPorc]
  );

  useEffect(() => {
    setIdempotencyKey(createClientIdempotencyKey());
    setCheckoutError('');
  }, [cart.items, metodoPago, cart.observaciones]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        if (!cliente) return;
        ev.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
        return;
      }

      if (ev.key === '/' && !isInput && cliente && !searchOpen && !cart.drawerOpen) {
        ev.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
        return;
      }

      if (ev.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (cart.drawerOpen) {
          cart.closeDrawer();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cliente, searchOpen, cart]);

  useEffect(() => {
    if (!cart.drawerOpen) {
      setConfirmClearOpen(false);
      return;
    }
    window.setTimeout(() => drawerCloseBtnRef.current?.focus(), 30);

    if (cliente && cart.items.length > 0) {
      void requestTiendaData<ValidacionServerState>('/api/tienda/carrito/validar', {
        method: 'POST',
        body: { items: cart.items }
      }).then((res) => {
        if (res.ok && res.data) {
          setValidacion(res.data);
        }
      });
    } else {
      setValidacion(null);
    }
  }, [cart.drawerOpen, cart.items, cliente]);

  const searchResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return catalogo.slice(0, 8);
    return catalogo
      .filter((p) => {
        if (p.nombre.toLowerCase().includes(q) || p.idGrupo.toLowerCase().includes(q)) return true;
        return p.variantes.some(
          (v) => v.codigo.toLowerCase().includes(q) || v.etiqueta.toLowerCase().includes(q)
        );
      })
      .slice(0, 10);
  }, [catalogo, searchQuery]);

  useEffect(() => {
    setSearchActiveIdx(0);
  }, [searchQuery]);

  const handleSearchKeyDown = (ev: React.KeyboardEvent<HTMLInputElement>) => {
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
      setSearchOpen(false);
      setSearchQuery('');
      router.push(`/tienda/producto/${chosen.slug}`);
    }
  };

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    await requestTiendaData('/api/tienda/auth/logout', { method: 'POST', body: {} });
    router.push('/tienda/ingresar');
    router.refresh();
  };

  const handleAjustarStock = () => {
    if (!validacion) return;
    cart.replaceItems(validacion.itemsValidos);
    setValidacion(null);
    setCheckoutError('');
  };

  const minMontoPct = useMemo(() => {
    if (config.compraMinimaMontoNeto <= 0) return 100;
    return Math.min(100, Math.round((summary.baseImponible / config.compraMinimaMontoNeto) * 100));
  }, [summary.baseImponible, config.compraMinimaMontoNeto]);

  const faltanteMinimo = Math.max(0, config.compraMinimaMontoNeto - summary.baseImponible);
  const cumpleMinimoMonto =
    config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto;
  const cumpleMinimoUnidades =
    config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades;

  const handleConfirmarPedido = async () => {
    if (!cliente || submittingCheckout || cart.items.length === 0) return;
    setSubmittingCheckout(true);
    setCheckoutError('');

    const res = await requestTiendaData<{
      pedido: { id: string };
    }>('/api/tienda/checkout', {
      method: 'POST',
      body: {
        items: cart.items,
        metodo: metodoPago,
        idempotencyKey,
        domicilioEntrega: cliente.domicilioEntrega,
        localidad: cliente.localidad,
        provincia: cliente.provincia,
        transporte: cliente.transporteHabitual,
        observaciones: cart.observaciones
      }
    });

    if (!res.ok || !res.data?.pedido?.id) {
      setCheckoutError(res.error ?? 'No pudimos generar el pedido. Verificá los artículos.');
      const checkRes = await requestTiendaData<ValidacionServerState>(
        '/api/tienda/carrito/validar',
        { method: 'POST', body: { items: cart.items } }
      );
      if (checkRes.ok && checkRes.data) {
        setValidacion(checkRes.data);
      }
      setSubmittingCheckout(false);
      return;
    }

    const pedidoId = res.data.pedido.id;
    cart.clearCart();
    cart.closeDrawer();
    setSubmittingCheckout(false);
    router.push(`/tienda/checkout/${pedidoId}`);
  };

  const navLinks = [
    {
      href: '/tienda',
      label: 'Catálogo',
      active: pathname === '/tienda' || pathname?.startsWith('/tienda/producto')
    },
    {
      href: '/tienda/pedido-rapido',
      label: 'Pedido Rápido',
      active: pathname === '/tienda/pedido-rapido'
    },
    {
      href: '/tienda/mi-cuenta',
      label: 'Mis Pedidos',
      active: pathname === '/tienda/mi-cuenta'
    }
  ];

  const waUrl = buildWhatsappCommercialUrl(
    config.whatsappComercial,
    'Hola MIBI, quiero consultar sobre mi pedido mayorista.'
  );

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#18181B]">
      {/* Marquee superior sedoso en rosa original MIBI */}
      <div className="mibi-no-print mibi-marquee-wrap h-[32px] bg-[#EAB0C8] text-[#18181B] overflow-hidden flex items-center">
        <div className="mibi-marquee-track text-[12px] font-semibold tracking-[0.02em] whitespace-nowrap">
          <span className="px-8">{marqueeTexto}</span>
          <span className="px-8" aria-hidden="true">
            {marqueeTexto}
          </span>
        </div>
      </div>

      {/* Header que respira al hacer scroll */}
      <header
        className={`mibi-no-print sticky top-0 z-30 bg-white/85 backdrop-blur-md border-b border-[rgba(234,176,200,0.28)] transition-[height] duration-300 ${
          scrolled ? 'shadow-[0_6px_24px_-12px_rgba(234,176,200,0.45)]' : ''
        }`}
      >
        <div
          className={`max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 transition-[height] duration-300 ${
            scrolled ? 'h-14' : 'h-16'
          }`}
        >
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={cliente ? '/tienda' : '/tienda/ingresar'}
              className="flex items-center gap-2.5 shrink-0 focus:outline-none group"
            >
              <img
                src="/mibi-logo-pink.png"
                alt="MIBI Kids"
                className="h-7 sm:h-8 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.04]"
              />
              <span className="hidden sm:inline-flex items-center px-2.5 py-0.5 rounded-full bg-[#FDF5F8] text-[#18181B] text-[11px] font-semibold">
                Mayorista
              </span>
            </Link>
          </div>

          {cliente ? (
            <>
              <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-1.5">
                {navLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`px-4 py-1.5 rounded-full text-[13px] font-semibold transition-all duration-200 ${
                      item.active
                        ? 'bg-[#F7DCE7] text-[#18181B]'
                        : 'text-[#52525B] hover:bg-[#FDF5F8] hover:text-[#18181B]'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>

              <div className="flex items-center gap-2 sm:gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(true);
                    window.setTimeout(() => searchInputRef.current?.focus(), 20);
                  }}
                  aria-label="Buscar artículos por nombre o código"
                  className="h-9 px-3.5 bg-[#FDF5F8] hover:bg-[#F7DCE7] text-[#18181B] rounded-full flex items-center gap-2 text-[12px] font-semibold transition-all hover:-translate-y-0.5 active:scale-[0.96]"
                >
                  <Search className="w-3.5 h-3.5 text-[#18181B]" />
                  <span className="hidden sm:inline">Buscar</span>
                  <kbd className="hidden lg:inline-block px-1.5 py-0.5 text-[10px] rounded-full bg-white text-[#71717A]">
                    /
                  </kbd>
                </button>

                <Link
                  href="/tienda/mi-cuenta"
                  className="hidden sm:flex h-9 px-3.5 bg-[#FDF5F8] hover:bg-[#F7DCE7] rounded-full items-center gap-2 text-[12px] text-[#18181B] max-w-[230px] transition-colors"
                  title={cliente.razonSocial}
                >
                  <span className="truncate font-semibold">{cliente.nombreFantasia}</span>
                  {cliente.descuentoPorc > 0 && (
                    <span className="shrink-0 bg-[#EAB0C8] text-white px-2 py-0.5 text-[10px] font-bold rounded-full mibi-tabular">
                      -{cliente.descuentoPorc}%
                    </span>
                  )}
                </Link>

                <button
                  type="button"
                  onClick={(e) => cart.openDrawer(e.currentTarget)}
                  aria-label="Abrir bolsa de compra mayorista"
                  className="h-9 px-4 bg-[#EAB0C8] hover:bg-[#DF9AB8] text-white rounded-full flex items-center gap-2 text-[12px] font-bold transition-all hover:-translate-y-0.5 active:scale-[0.96] shadow-[0_8px_20px_-8px_rgba(234,176,200,0.85)]"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Bolsa</span>
                  <span
                    key={cart.hydrated ? cart.totalUnits : 0}
                    className="mibi-spring-pop min-w-[20px] h-[20px] px-1.5 bg-white text-[#18181B] text-[11px] font-bold rounded-full inline-flex items-center justify-center mibi-tabular"
                  >
                    {cart.hydrated ? cart.totalUnits : 0}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  aria-label="Cerrar sesión"
                  title="Cerrar sesión"
                  className="h-9 w-9 hover:bg-[#FDF5F8] rounded-full inline-flex items-center justify-center text-[#52525B] hover:text-[#18181B] transition-colors active:scale-[0.96]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline mibi-eyebrow text-[#52525B]">
                Portal Exclusivo Mayorista
              </span>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-4 py-1.5 rounded-full bg-[#FDF5F8] hover:bg-[#F7DCE7] text-[12px] font-semibold text-[#18181B] transition-colors"
              >
                Asesoramiento comercial
              </a>
            </div>
          )}
        </div>

        {/* Navegación móvil en píldoras fluidas */}
        {cliente && (
          <div className="md:hidden bg-white/95 px-4 h-11 flex items-center justify-between gap-2 overflow-x-auto border-t border-[rgba(234,176,200,0.2)]">
            <div className="flex items-center gap-1.5">
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`px-3.5 py-1 rounded-full text-[12px] whitespace-nowrap font-semibold transition-colors ${
                    item.active
                      ? 'bg-[#EAB0C8] text-white'
                      : 'text-[#52525B] bg-[#FDF5F8]'
                  }`}
                >
                  {item.label}
                </Link>
              ))}
            </div>
            {cliente.descuentoPorc > 0 && (
              <span className="shrink-0 bg-[#EAB0C8] text-white px-2.5 py-0.5 text-[10px] font-bold rounded-full mibi-tabular">
                -{cliente.descuentoPorc}%
              </span>
            )}
          </div>
        )}
      </header>

      {/* Buscador instantáneo aireado */}
      {searchOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#18181B]/25 backdrop-blur-[3px] flex items-start justify-center pt-16 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buscar en catálogo mayorista"
            className="mibi-zoom-fade w-full max-w-[680px] bg-white rounded-[24px] overflow-hidden shadow-[0_24px_60px_-15px_rgba(24,24,27,0.18)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center bg-[#FDF5F8] px-5">
              <Search className="w-4 h-4 text-[#18181B] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar por nombre o código (ej. 6504, chaleco, antiparra)..."
                className="w-full h-14 px-3 bg-transparent text-[14px] text-[#18181B] placeholder:text-[#71717A] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Cerrar buscador"
                className="p-2 rounded-full text-[#71717A] hover:text-[#18181B] hover:bg-[#F7DCE7] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[400px] overflow-y-auto p-2 space-y-1">
              {searchResults.length === 0 ? (
                <div className="px-4 py-10 text-center text-[13px] text-[#71717A]">
                  No encontramos artículos para &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                searchResults.map((prod, idx) => {
                  const stockTotal = prod.variantes.reduce(
                    (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                    0
                  );
                  const active = idx === searchActiveIdx;
                  return (
                    <Link
                      key={prod.idGrupo}
                      href={`/tienda/producto/${prod.slug}`}
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchQuery('');
                      }}
                      className={`flex items-center justify-between gap-4 px-3.5 py-2.5 rounded-2xl transition-colors ${
                        active ? 'bg-[#F7DCE7]/70' : 'hover:bg-[#FDF5F8]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-14 bg-[#FDF5F8] rounded-xl shrink-0 overflow-hidden flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt={prod.nombre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-[#71717A] mibi-tabular">
                              {prod.idGrupo}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] uppercase tracking-[0.06em] text-[#71717A] font-semibold">
                            {labelRubro(prod.rubro)} · Art. {prod.idGrupo}
                          </p>
                          <p className="text-[14px] font-semibold text-[#18181B] truncate">
                            {prod.nombre}
                          </p>
                          <p className="text-[12px] text-[#71717A] mibi-tabular">
                            {stockTotal > 0 ? `${stockTotal} u. disponibles` : 'Sin stock'}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[14px] font-bold text-[#18181B] mibi-tabular">
                          {formatARS(prod.precioNeto)}
                        </p>
                        <p className="text-[11px] text-[#71717A]">+ IVA</p>
                      </div>
                    </Link>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Contenido principal */}
      <main className="flex-1 bg-white">{children}</main>

      {/* Micro-píldora flotante en esquina inferior al sumar artículos */}
      {cart.floatingNotice && cliente && !cart.drawerOpen && (
        <div className="mibi-no-print fixed bottom-5 right-5 z-40">
          <button
            key={cart.floatingNotice.key}
            type="button"
            onClick={() => {
              cart.dismissFloatingNotice();
              cart.openDrawer();
            }}
            className="mibi-toast-in flex items-center gap-2.5 pl-3.5 pr-4 py-2.5 rounded-full bg-[#18181B] text-white text-[12px] font-semibold shadow-[0_14px_30px_-8px_rgba(24,24,27,0.35)] hover:scale-[1.02] active:scale-[0.97] transition-transform"
          >
            <span className="w-5 h-5 rounded-full bg-[#EAB0C8] text-[#18181B] inline-flex items-center justify-center">
              <Check className="w-3 h-3" />
            </span>
            <span>{cart.floatingNotice.text}</span>
          </button>
        </div>
      )}

      {/* Carrito lateral orgánico */}
      {cart.drawerOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#18181B]/25 backdrop-blur-[3px] flex justify-end"
          onClick={() => cart.closeDrawer()}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Bolsa de compra mayorista"
            className="mibi-drawer-in w-full max-w-[460px] h-full bg-white flex flex-col rounded-l-[28px] overflow-hidden shadow-[-20px_0_50px_-15px_rgba(24,24,27,0.2)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-5 bg-[#FDF5F8] flex items-center justify-between">
              <div>
                <p className="mibi-eyebrow text-[#71717A]">Pedido Mayorista MIBI</p>
                <h2 className="text-[18px] font-bold text-[#18181B] mibi-tabular">
                  Bolsa ({summary.totalUnidades} u.)
                </h2>
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => cart.closeDrawer()}
                aria-label="Cerrar bolsa"
                className="w-9 h-9 bg-white hover:bg-[#F7DCE7] rounded-full inline-flex items-center justify-center text-[#18181B] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Barra de progreso líquida en rosa original MIBI */}
            <div className="px-6 py-3.5 bg-white">
              <div className="flex items-center justify-between text-[12px] mb-2">
                <span className="font-semibold text-[#18181B]">
                  {cumpleMinimoMonto && cumpleMinimoUnidades
                    ? 'Compra mínima mayorista alcanzada'
                    : `Faltan ${formatARS(faltanteMinimo)} netos para el mínimo`}
                </span>
                <span className="mibi-tabular font-bold text-[#18181B]">{minMontoPct}%</span>
              </div>
              <div className="w-full h-2.5 bg-[#F7DCE7] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-[width,background-color] duration-500 ease-out ${
                    cumpleMinimoMonto && cumpleMinimoUnidades ? 'bg-[#15803D]' : 'bg-[#EAB0C8]'
                  }`}
                  style={{ width: `${minMontoPct}%` }}
                />
              </div>
            </div>

            {validacion && validacion.ajustesStock.length > 0 && (
              <div className="mx-6 mt-2 p-3.5 rounded-2xl bg-[#FEF9C3] text-[#18181B] text-[12px]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#A16207] shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">Actualizamos disponibilidad real de stock:</p>
                    <ul className="mt-1 space-y-0.5 text-[#52525B]">
                      {validacion.ajustesStock.map((aj) => (
                        <li key={aj.codigo}>
                          {aj.nombreProducto} ({aj.etiqueta}): pediste {aj.solicitado}, hay{' '}
                          {aj.disponible} u.
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={handleAjustarStock}
                      className="mt-2.5 px-3.5 py-1.5 bg-[#18181B] text-white text-[11px] font-semibold rounded-full active:scale-[0.97] transition-transform"
                    >
                      Ajustar al stock disponible
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Lista aérea de ítems */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {cart.items.length === 0 ? (
                <div className="py-14 px-6 rounded-[24px] bg-[#FDF5F8] text-center space-y-3">
                  <p className="text-[14px] font-semibold text-[#18181B]">
                    Tu bolsa mayorista todavía está vacía.
                  </p>
                  <p className="text-[12px] text-[#52525B]">
                    Sumá artículos desde el catálogo visual o cargá por código en planilla.
                  </p>
                  <Link
                    href="/tienda/pedido-rapido"
                    onClick={() => cart.closeDrawer()}
                    className="mibi-btn-primary inline-flex text-[12px]"
                  >
                    Ir a Pedido Rápido
                  </Link>
                </div>
              ) : (
                cart.items.map((item) => {
                  const info = catalogoIndex.get(item.codigo.toUpperCase());
                  const nombre = info?.producto.nombre ?? `Artículo ${item.codigo}`;
                  const etiqueta = info?.variante.etiqueta ?? item.codigo;
                  const img = info?.producto.imagenes[0]?.url;
                  const unitPrice = info?.producto.precioNeto ?? 0;
                  const disponible = info?.disponible ?? 0;
                  return (
                    <div
                      key={item.codigo}
                      className="p-3 rounded-[20px] bg-[#FDF5F8]/80 hover:bg-[#FDF5F8] flex gap-3 transition-colors"
                    >
                      <div className="w-16 h-20 bg-white rounded-2xl shrink-0 overflow-hidden flex items-center justify-center">
                        {img ? (
                          <img src={img} alt={nombre} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-[#71717A] mibi-tabular">
                            {info?.producto.idGrupo ?? item.codigo}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold text-[#18181B] truncate">
                              {nombre}
                            </p>
                            <p className="text-[12px] text-[#71717A] mibi-tabular">
                              {etiqueta} · {item.codigo}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => cart.removeItem(item.codigo)}
                            aria-label={`Quitar ${nombre}`}
                            className="p-1.5 rounded-full text-[#71717A] hover:text-[#B91C1C] hover:bg-[#FEE2E2] transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center rounded-full bg-white shadow-[0_2px_8px_rgba(24,24,27,0.06)] overflow-hidden">
                            <button
                              type="button"
                              onClick={() => cart.setQty(item.codigo, item.cantidad - 1)}
                              aria-label="Restar unidad"
                              className="w-8 h-8 inline-flex items-center justify-center hover:bg-[#F7DCE7] text-[#18181B]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-9 text-center text-[13px] font-bold text-[#18181B] mibi-tabular">
                              {item.cantidad}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                cart.setQty(
                                  item.codigo,
                                  disponible > 0
                                    ? Math.min(disponible, item.cantidad + 1)
                                    : item.cantidad + 1
                                )
                              }
                              disabled={disponible > 0 && item.cantidad >= disponible}
                              aria-label="Sumar unidad"
                              className="w-8 h-8 inline-flex items-center justify-center hover:bg-[#F7DCE7] text-[#18181B] disabled:opacity-40"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-right">
                            <p className="text-[13px] font-bold text-[#18181B] mibi-tabular">
                              {formatARS(unitPrice * item.cantidad)}
                            </p>
                            <p className="text-[11px] text-[#71717A] mibi-tabular">
                              {formatARS(unitPrice)} c/u + IVA
                            </p>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {cart.items.length > 0 && (
              <div className="bg-[#FDF5F8] px-6 py-5 space-y-3.5">
                <div>
                  <label className="mibi-eyebrow text-[#52525B] block mb-1.5">
                    Medio de pago mayorista
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetodoPago('QR_MODO')}
                      className={`py-2 px-3 text-[12px] font-bold rounded-full text-center transition-all active:scale-[0.96] ${
                        metodoPago === 'QR_MODO'
                          ? 'bg-[#EAB0C8] text-white shadow-[0_6px_14px_-6px_rgba(234,176,200,0.8)]'
                          : 'bg-white text-[#52525B] hover:bg-[#F7DCE7]'
                      }`}
                    >
                      QR / MODO
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPago('TARJETA')}
                      className={`py-2 px-3 text-[12px] font-bold rounded-full text-center transition-all active:scale-[0.96] ${
                        metodoPago === 'TARJETA'
                          ? 'bg-[#EAB0C8] text-white shadow-[0_6px_14px_-6px_rgba(234,176,200,0.8)]'
                          : 'bg-white text-[#52525B] hover:bg-[#F7DCE7]'
                      }`}
                    >
                      Tarjeta 1 pago
                    </button>
                    {cliente.permiteCuentaCorriente && (
                      <button
                        type="button"
                        onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                        className={`col-span-2 py-2 px-4 text-[12px] font-bold rounded-full flex items-center justify-between transition-all active:scale-[0.96] ${
                          metodoPago === 'CUENTA_CORRIENTE'
                            ? 'bg-[#EAB0C8] text-white shadow-[0_6px_14px_-6px_rgba(234,176,200,0.8)]'
                            : 'bg-white text-[#52525B] hover:bg-[#F7DCE7]'
                        }`}
                      >
                        <span>Cuenta Corriente habilitada</span>
                        {metodoPago === 'CUENTA_CORRIENTE' && <Check className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                <div>
                  <input
                    type="text"
                    value={cart.observaciones}
                    onChange={(e) => cart.setObservaciones(e.target.value)}
                    placeholder="Nota para depósito o transporte (opcional)..."
                    className="mibi-input h-10 min-h-[40px] py-1.5 text-[12px]"
                  />
                </div>

                <div className="space-y-1 text-[12px] pt-2">
                  <div className="flex justify-between text-[#52525B]">
                    <span>Subtotal neto</span>
                    <span className="mibi-tabular">{formatARS(summary.subtotalNeto)}</span>
                  </div>
                  {summary.descuentoPorc > 0 && (
                    <div className="flex justify-between text-[#15803D] font-semibold">
                      <span>Descuento mayorista (-{summary.descuentoPorc}%)</span>
                      <span className="mibi-tabular">-{formatARS(summary.montoDescuento)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#52525B]">
                    <span>IVA (21%)</span>
                    <span className="mibi-tabular">{formatARS(summary.iva21)}</span>
                  </div>
                  <div className="flex justify-between text-[16px] font-bold text-[#18181B] pt-1.5">
                    <span>Total final</span>
                    <span className="mibi-tabular">{formatARS(summary.totalFacturado)}</span>
                  </div>
                </div>

                {checkoutError && (
                  <p className="text-[12px] text-[#B91C1C] bg-[#FEE2E2] rounded-2xl px-3.5 py-2.5">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleConfirmarPedido}
                  disabled={submittingCheckout || !cumpleMinimoMonto || !cumpleMinimoUnidades}
                  className="mibi-btn-primary w-full"
                >
                  <span>
                    {submittingCheckout
                      ? 'Generando pedido...'
                      : `Confirmar pedido y pagar (${summary.totalUnidades} u.)`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <div className="flex items-center justify-between pt-1">
                  {!confirmClearOpen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(true)}
                      className="text-[11px] font-medium text-[#71717A] hover:text-[#18181B] underline underline-offset-2"
                    >
                      Vaciar bolsa
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-[#52525B]">¿Confirmar?</span>
                      <button
                        type="button"
                        onClick={() => {
                          cart.clearCart();
                          setConfirmClearOpen(false);
                        }}
                        className="font-semibold text-[#B91C1C] underline"
                      >
                        Sí, vaciar
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(false)}
                        className="text-[#71717A]"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}

                  <Link
                    href="/tienda/pedido-rapido"
                    onClick={() => cart.closeDrawer()}
                    className="text-[11px] font-semibold text-[#18181B] underline underline-offset-2"
                  >
                    Cargar en planilla rápida
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer envolvente en rosa pastel original MIBI con ola viva arriba */}
      <div className="mibi-no-print mt-12">
        <MibiFlowWave
          topColor="transparent"
          bottomColor="#F7DCE7"
          backColor="rgba(234, 176, 200, 0.35)"
        />
        <footer className="bg-[#F7DCE7]">
          <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-11 grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="space-y-3">
              <div className="inline-flex items-center px-3.5 py-2 rounded-2xl bg-white/85">
                <img src="/mibi-logo-pink.png" alt="MIBI Kids" className="h-7 w-auto" />
              </div>
              <p className="text-[13px] text-[#18181B] max-w-[340px] leading-relaxed">
                Diseño propio pensado para el agua, el sol y el juego infantil. Canal oficial para
                comercios mayoristas en toda la República Argentina.
              </p>
              <p className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-[#18181B]">
                <MapPin className="w-3.5 h-3.5" />
                <span>Showroom y despacho · Belgrano, CABA</span>
              </p>
            </div>

            <div className="space-y-2.5">
              <p className="mibi-eyebrow text-[#52525B]">Atención Mayorista</p>
              <p className="text-[13px] text-[#18181B] font-semibold">
                Lunes a Viernes · 9:00 a 17:30 hs
              </p>
              <p className="text-[13px] text-[#18181B]">{config.emailComercial}</p>
              <div className="pt-1">
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white text-[12px] font-bold text-[#18181B] hover:bg-[#EAB0C8] hover:text-white transition-all hover:-translate-y-0.5 shadow-[0_6px_16px_-8px_rgba(24,24,27,0.16)]"
                >
                  <Phone className="w-3.5 h-3.5" />
                  <span>Consultar por WhatsApp</span>
                </a>
              </div>
            </div>

            <div className="space-y-2.5">
              <p className="mibi-eyebrow text-[#52525B]">Condiciones Comerciales</p>
              <p className="text-[13px] text-[#18181B] leading-relaxed">
                Precios netos mayoristas (+ 21% IVA). Facturación electrónica A o B según condición
                fiscal registrada.
              </p>
              {cliente && (
                <div className="pt-1 flex flex-wrap items-center gap-4 text-[12px] font-bold text-[#18181B]">
                  <Link href="/tienda" className="hover:underline underline-offset-4">
                    Catálogo
                  </Link>
                  <Link href="/tienda/pedido-rapido" className="hover:underline underline-offset-4">
                    Pedido Rápido
                  </Link>
                  <Link href="/tienda/mi-cuenta" className="hover:underline underline-offset-4">
                    Mis Pedidos
                  </Link>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={signingOut}
                    className="text-[#52525B] hover:text-[#18181B] underline underline-offset-4"
                  >
                    Cerrar sesión
                  </button>
                </div>
              )}
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
