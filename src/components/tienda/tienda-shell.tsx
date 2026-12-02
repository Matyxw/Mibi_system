'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  LogOut,
  Minus,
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

  const [anuncioIdx, setAnuncioIdx] = useState(0);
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

  const anuncios = useMemo(() => {
    const base =
      config.barraAnuncios.length > 0
        ? config.barraAnuncios
        : [
            `Compra mínima mayorista ${formatARS(config.compraMinimaMontoNeto)} netos`,
            'Stock real sincronizado · Envíos a todo el país'
          ];
    return base;
  }, [config.barraAnuncios, config.compraMinimaMontoNeto]);

  useEffect(() => {
    if (anuncios.length <= 1) return;
    const timer = window.setInterval(() => {
      setAnuncioIdx((prev) => (prev + 1) % anuncios.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [anuncios.length]);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, cliente?.descuentoPorc ?? 0),
    [cart.items, catalogoIndex, cliente?.descuentoPorc]
  );

  // Reinicia clave de checkout si cambia la composición del carrito o método
  useEffect(() => {
    setIdempotencyKey(createClientIdempotencyKey());
    setCheckoutError('');
  }, [cart.items, metodoPago, cart.observaciones]);

  // Atajos globales: `/` o Cmd/Ctrl+K para buscador, Escape para cerrar buscador o drawer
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

  // Focus inicial al abrir drawer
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
      // Revalida stock para mostrar botón de ajuste si hubo faltante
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
    { href: '/tienda', label: 'Catálogo', active: pathname === '/tienda' || pathname?.startsWith('/tienda/producto') },
    { href: '/tienda/pedido-rapido', label: 'Pedido Rápido', active: pathname === '/tienda/pedido-rapido' },
    { href: '/tienda/mi-cuenta', label: 'Mis Pedidos', active: pathname === '/tienda/mi-cuenta' }
  ];

  const waUrl = buildWhatsappCommercialUrl(
    config.whatsappComercial,
    'Hola MIBI, quiero consultar sobre mi pedido mayorista.'
  );

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111111]">
      {/* Barra editorial de anuncios */}
      <div className="mibi-no-print h-[30px] bg-[#111111] text-white px-4 flex items-center justify-center border-b border-[#111111]">
        <p className="mibi-eyebrow text-[11px] text-white truncate text-center">
          {anuncios[anuncioIdx % anuncios.length]}
        </p>
      </div>

      {/* Header editorial 64px */}
      <header className="mibi-no-print sticky top-0 z-30 h-16 bg-white border-b border-[#E8E6E1]">
        <div className="max-w-[1360px] mx-auto h-full px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <Link
              href={cliente ? '/tienda' : '/tienda/ingresar'}
              className="flex items-center gap-2.5 shrink-0 focus:outline-none"
            >
              <img
                src="/mibi-logo-ink.png"
                alt="MIBI"
                className="h-6 sm:h-7 w-auto object-contain"
              />
              <span className="hidden sm:inline-block border-l border-[#E8E6E1] pl-2.5 mibi-eyebrow text-[#63636B]">
                Mayorista
              </span>
            </Link>
          </div>

          {cliente ? (
            <>
              <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-7">
                {navLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`text-[13px] tracking-[0.02em] py-1 border-b transition-colors ${
                      item.active
                        ? 'text-[#111111] font-medium border-[#111111]'
                        : 'text-[#3F3F46] border-transparent hover:text-[#111111]'
                    }`}
                  >
                    {item.label}
                  </Link>
                ))}
              </nav>

              <div className="flex items-center gap-2 sm:gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(true);
                    window.setTimeout(() => searchInputRef.current?.focus(), 20);
                  }}
                  aria-label="Buscar artículos por nombre o código"
                  className="h-9 px-2.5 sm:px-3 border border-[#E8E6E1] hover:border-[#111111] bg-[#FAF9F7] text-[#111111] rounded-[2px] flex items-center gap-2 text-[12px] transition-colors"
                >
                  <Search className="w-3.5 h-3.5 text-[#3F3F46]" />
                  <span className="hidden sm:inline text-[#3F3F46]">Buscar</span>
                  <kbd className="hidden lg:inline-block px-1 py-0.5 text-[10px] border border-[#E8E6E1] bg-white text-[#63636B]">
                    /
                  </kbd>
                </button>

                <Link
                  href="/tienda/mi-cuenta"
                  className="hidden sm:flex h-9 px-3 border border-[#E8E6E1] bg-[#FAF9F7] hover:border-[#111111] rounded-[2px] items-center gap-2 text-[12px] text-[#111111] max-w-[220px]"
                  title={cliente.razonSocial}
                >
                  <span className="truncate font-medium">{cliente.nombreFantasia}</span>
                  {cliente.descuentoPorc > 0 && (
                    <span className="shrink-0 bg-[#F4B6CE] text-[#111111] px-1.5 py-0.5 text-[10px] font-semibold rounded-[2px] mibi-tabular">
                      -{cliente.descuentoPorc}%
                    </span>
                  )}
                </Link>

                <button
                  type="button"
                  onClick={(e) => cart.openDrawer(e.currentTarget)}
                  aria-label="Abrir bolsa de compra mayorista"
                  className="h-9 px-3 border border-[#111111] bg-[#111111] text-white hover:bg-[#27272A] rounded-[2px] flex items-center gap-2 text-[12px] font-medium transition-colors"
                >
                  <ShoppingBag className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Bolsa</span>
                  <span className="min-w-[18px] h-[18px] px-1 bg-white text-[#111111] text-[11px] font-semibold rounded-[2px] inline-flex items-center justify-center mibi-tabular">
                    {cart.hydrated ? cart.totalUnits : 0}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  aria-label="Cerrar sesión"
                  title="Cerrar sesión"
                  className="h-9 w-9 border border-[#E8E6E1] hover:border-[#111111] rounded-[2px] inline-flex items-center justify-center text-[#3F3F46] hover:text-[#111111]"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            </>
          ) : (
            <div className="flex items-center gap-4">
              <span className="hidden sm:inline mibi-eyebrow text-[#63636B]">
                Portal Exclusivo Mayorista
              </span>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] font-medium text-[#111111] underline underline-offset-4 hover:text-[#3F3F46]"
              >
                Asesoramiento comercial
              </a>
            </div>
          )}
        </div>

        {/* Navegación móvil compacta */}
        {cliente && (
          <div className="md:hidden border-t border-[#E8E6E1] bg-white px-4 h-10 flex items-center justify-between gap-2 overflow-x-auto">
            {navLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={`text-[12px] whitespace-nowrap py-1 border-b ${
                  item.active
                    ? 'text-[#111111] font-medium border-[#111111]'
                    : 'text-[#63636B] border-transparent'
                }`}
              >
                {item.label}
              </Link>
            ))}
            {cliente.descuentoPorc > 0 && (
              <span className="shrink-0 bg-[#F4B6CE] text-[#111111] px-1.5 py-0.5 text-[10px] font-semibold rounded-[2px] mibi-tabular">
                -{cliente.descuentoPorc}%
              </span>
            )}
          </div>
        )}
      </header>

      {/* Buscador instantáneo 0ms */}
      {searchOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#111111]/40 flex items-start justify-center pt-16 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buscar en catálogo mayorista"
            className="w-full max-w-[680px] bg-white border border-[#111111] rounded-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center border-b border-[#E8E6E1] px-4">
              <Search className="w-4 h-4 text-[#63636B] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar por nombre o código (ej. 6504, chaleco, antiparra)..."
                className="w-full h-12 px-3 bg-white text-[14px] text-[#111111] placeholder:text-[#63636B] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Cerrar buscador"
                className="p-2 text-[#63636B] hover:text-[#111111]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[400px] overflow-y-auto divide-y divide-[#E8E6E1]">
              {searchResults.length === 0 ? (
                <div className="px-4 py-8 text-center text-[13px] text-[#63636B]">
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
                      className={`flex items-center justify-between gap-4 px-4 py-3 transition-colors ${
                        active ? 'bg-[#FAF9F7]' : 'bg-white hover:bg-[#FAF9F7]'
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-11 h-14 bg-[#F6F5F2] border border-[#E8E6E1] shrink-0 overflow-hidden flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt={prod.nombre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[10px] text-[#63636B] mibi-tabular">
                              {prod.idGrupo}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="text-[11px] uppercase tracking-[0.06em] text-[#63636B]">
                            {labelRubro(prod.rubro)} · Art. {prod.idGrupo}
                          </p>
                          <p className="text-[14px] font-medium text-[#111111] truncate">
                            {prod.nombre}
                          </p>
                          <p className="text-[12px] text-[#63636B] mibi-tabular">
                            {stockTotal > 0 ? `${stockTotal} u. disponibles` : 'Sin stock'}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-[14px] font-semibold text-[#111111] mibi-tabular">
                          {formatARS(prod.precioNeto)}
                        </p>
                        <p className="text-[11px] text-[#63636B]">+ IVA</p>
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

      {/* Drawer de bolsa / carrito */}
      {cart.drawerOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#111111]/40 flex justify-end"
          onClick={() => cart.closeDrawer()}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Bolsa de compra mayorista"
            className="w-full max-w-[460px] h-full bg-white border-l border-[#E8E6E1] flex flex-col rounded-none"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-4 border-b border-[#E8E6E1] flex items-center justify-between">
              <div>
                <p className="mibi-eyebrow text-[#63636B]">Pedido Mayorista</p>
                <h2 className="text-[16px] font-semibold text-[#111111] mibi-tabular">
                  Bolsa ({summary.totalUnidades} u.)
                </h2>
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => cart.closeDrawer()}
                aria-label="Cerrar bolsa"
                className="w-9 h-9 border border-[#E8E6E1] hover:border-[#111111] rounded-[2px] inline-flex items-center justify-center text-[#111111]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Progreso de compra mínima */}
            <div className="px-5 py-3 bg-[#FAF9F7] border-b border-[#E8E6E1]">
              <div className="flex items-center justify-between text-[12px] mb-1.5">
                <span className="font-medium text-[#111111]">
                  {cumpleMinimoMonto && cumpleMinimoUnidades
                    ? 'Compra mínima mayorista alcanzada'
                    : `Faltan ${formatARS(faltanteMinimo)} netos para el mínimo`}
                </span>
                <span className="mibi-tabular text-[#63636B]">{minMontoPct}%</span>
              </div>
              <div className="w-full h-1 bg-[#E8E6E1] overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${
                    cumpleMinimoMonto && cumpleMinimoUnidades ? 'bg-[#15803D]' : 'bg-[#111111]'
                  }`}
                  style={{ width: `${minMontoPct}%` }}
                />
              </div>
            </div>

            {/* Aviso de revalidación de stock */}
            {validacion && validacion.ajustesStock.length > 0 && (
              <div className="mx-5 mt-4 p-3 border border-[#A16207] bg-[#FEF9C3] text-[#111111] text-[12px]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#A16207] shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">Actualizamos disponibilidad real de stock:</p>
                    <ul className="mt-1 space-y-0.5 text-[#3F3F46]">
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
                      className="mt-2 px-2.5 py-1 bg-[#111111] text-white text-[11px] font-medium rounded-[2px]"
                    >
                      Ajustar al stock disponible
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Lista de ítems */}
            <div className="flex-1 overflow-y-auto px-5 py-4 divide-y divide-[#E8E6E1]">
              {cart.items.length === 0 ? (
                <div className="py-12 text-center space-y-3">
                  <p className="text-[14px] text-[#3F3F46]">Tu bolsa mayorista está vacía.</p>
                  <Link
                    href="/tienda/pedido-rapido"
                    onClick={() => cart.closeDrawer()}
                    className="mibi-btn-secondary inline-flex text-[12px]"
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
                    <div key={item.codigo} className="py-3.5 flex gap-3">
                      <div className="w-16 h-20 bg-[#F6F5F2] border border-[#E8E6E1] shrink-0 overflow-hidden flex items-center justify-center">
                        {img ? (
                          <img src={img} alt={nombre} className="w-full h-full object-cover" />
                        ) : (
                          <span className="text-[10px] text-[#63636B] mibi-tabular">
                            {info?.producto.idGrupo ?? item.codigo}
                          </span>
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[#111111] truncate">
                              {nombre}
                            </p>
                            <p className="text-[12px] text-[#63636B] mibi-tabular">
                              {etiqueta} · {item.codigo}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => cart.removeItem(item.codigo)}
                            aria-label={`Quitar ${nombre}`}
                            className="p-1 text-[#63636B] hover:text-[#B91C1C]"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="mt-2.5 flex items-center justify-between gap-2">
                          <div className="inline-flex items-center border border-[#E8E6E1]">
                            <button
                              type="button"
                              onClick={() => cart.setQty(item.codigo, item.cantidad - 1)}
                              aria-label="Restar unidad"
                              className="w-8 h-8 inline-flex items-center justify-center hover:bg-[#FAF9F7]"
                            >
                              <Minus className="w-3 h-3" />
                            </button>
                            <span className="w-10 text-center text-[13px] font-medium mibi-tabular">
                              {item.cantidad}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                cart.setQty(
                                  item.codigo,
                                  disponible > 0 ? Math.min(disponible, item.cantidad + 1) : item.cantidad + 1
                                )
                              }
                              disabled={disponible > 0 && item.cantidad >= disponible}
                              aria-label="Sumar unidad"
                              className="w-8 h-8 inline-flex items-center justify-center hover:bg-[#FAF9F7] disabled:opacity-40"
                            >
                              <Plus className="w-3 h-3" />
                            </button>
                          </div>
                          <div className="text-right">
                            <p className="text-[13px] font-semibold text-[#111111] mibi-tabular">
                              {formatARS(unitPrice * item.cantidad)}
                            </p>
                            <p className="text-[11px] text-[#63636B] mibi-tabular">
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

            {/* Footer del drawer: método + totales + confirmación */}
            {cart.items.length > 0 && (
              <div className="border-t border-[#E8E6E1] bg-[#FAF9F7] px-5 py-4 space-y-3">
                <div>
                  <label className="mibi-eyebrow text-[#63636B] block mb-1.5">
                    Medio de pago mayorista
                  </label>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMetodoPago('QR_MODO')}
                      className={`py-2 px-2.5 text-[12px] font-medium border rounded-[2px] text-left transition-colors ${
                        metodoPago === 'QR_MODO'
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-[#111111] border-[#E8E6E1] hover:border-[#111111]'
                      }`}
                    >
                      QR / MODO
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPago('TARJETA')}
                      className={`py-2 px-2.5 text-[12px] font-medium border rounded-[2px] text-left transition-colors ${
                        metodoPago === 'TARJETA'
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-[#111111] border-[#E8E6E1] hover:border-[#111111]'
                      }`}
                    >
                      Tarjeta 1 pago
                    </button>
                    {cliente.permiteCuentaCorriente && (
                      <button
                        type="button"
                        onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                        className={`col-span-2 py-2 px-2.5 text-[12px] font-medium border rounded-[2px] text-left flex items-center justify-between transition-colors ${
                          metodoPago === 'CUENTA_CORRIENTE'
                            ? 'bg-[#111111] text-white border-[#111111]'
                            : 'bg-white text-[#111111] border-[#E8E6E1] hover:border-[#111111]'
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
                    className="w-full h-9 px-2.5 bg-white border border-[#E8E6E1] text-[12px] text-[#111111] placeholder:text-[#63636B] focus:outline-none focus:border-[#111111]"
                  />
                </div>

                <div className="space-y-1 text-[12px] pt-1 border-t border-[#E8E6E1]">
                  <div className="flex justify-between text-[#3F3F46]">
                    <span>Subtotal neto</span>
                    <span className="mibi-tabular">{formatARS(summary.subtotalNeto)}</span>
                  </div>
                  {summary.descuentoPorc > 0 && (
                    <div className="flex justify-between text-[#15803D]">
                      <span>Descuento mayorista (-{summary.descuentoPorc}%)</span>
                      <span className="mibi-tabular">-{formatARS(summary.montoDescuento)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#3F3F46]">
                    <span>IVA (21%)</span>
                    <span className="mibi-tabular">{formatARS(summary.iva21)}</span>
                  </div>
                  <div className="flex justify-between text-[15px] font-semibold text-[#111111] pt-1 border-t border-[#E8E6E1]">
                    <span>Total final</span>
                    <span className="mibi-tabular">{formatARS(summary.totalFacturado)}</span>
                  </div>
                </div>

                {checkoutError && (
                  <p className="text-[12px] text-[#B91C1C] bg-[#FEE2E2] border border-[#B91C1C]/30 px-3 py-2">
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
                      className="text-[11px] text-[#63636B] hover:text-[#111111] underline underline-offset-2"
                    >
                      Vaciar bolsa
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 text-[11px]">
                      <span className="text-[#3F3F46]">¿Confirmar?</span>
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
                        className="text-[#63636B]"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}

                  <Link
                    href="/tienda/pedido-rapido"
                    onClick={() => cart.closeDrawer()}
                    className="text-[11px] font-medium text-[#111111] underline underline-offset-2"
                  >
                    Cargar en planilla rápida
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer editorial */}
      <footer className="mibi-no-print bg-[#FAF9F7] border-t border-[#E8E6E1] mt-16">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-10 grid grid-cols-1 md:grid-cols-3 gap-8">
          <div className="space-y-2.5">
            <img src="/mibi-logo-ink.png" alt="MIBI" className="h-6 w-auto" />
            <p className="text-[13px] text-[#3F3F46] max-w-[320px] leading-relaxed">
              Indumentaria técnica UV y accesorios infantiles de flotación. Canal exclusivo para
              comercios adheridos en toda la República Argentina.
            </p>
          </div>

          <div className="space-y-2">
            <p className="mibi-eyebrow text-[#63636B]">Atención Mayorista</p>
            <p className="text-[13px] text-[#111111]">
              Lunes a Viernes · 9:00 a 17:30 hs
            </p>
            <p className="text-[13px] text-[#3F3F46]">
              WhatsApp comercial:{' '}
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="underline underline-offset-4 text-[#111111]"
              >
                Consultar por WhatsApp
              </a>
            </p>
            <p className="text-[13px] text-[#3F3F46]">{config.emailComercial}</p>
          </div>

          <div className="space-y-2">
            <p className="mibi-eyebrow text-[#63636B]">Condiciones Comerciales</p>
            <p className="text-[13px] text-[#3F3F46]">
              Precios netos mayoristas (+ 21% IVA). Facturación electrónica A o B según condición
              fiscal registrada.
            </p>
            {cliente && (
              <div className="pt-1 flex flex-wrap gap-4 text-[12px] font-medium text-[#111111]">
                <Link href="/tienda" className="underline underline-offset-4">
                  Catálogo
                </Link>
                <Link href="/tienda/pedido-rapido" className="underline underline-offset-4">
                  Pedido Rápido
                </Link>
                <Link href="/tienda/mi-cuenta" className="underline underline-offset-4">
                  Mis Pedidos
                </Link>
              </div>
            )}
          </div>
        </div>
      </footer>
    </div>
  );
}
