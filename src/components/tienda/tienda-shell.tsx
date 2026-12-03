'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatARS, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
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

interface CartGroupLine {
  codigo: string;
  etiqueta: string;
  cantidad: number;
  disponible: number;
}

interface CartModelGroup {
  idGrupo: string;
  nombre: string;
  rubro: string;
  slug: string;
  img?: string;
  precioUnitarioNeto: number;
  totalUnidades: number;
  subtotalNeto: number;
  lineas: CartGroupLine[];
}

const SUGGESTED_CATEGORIES = [
  'Chalecos',
  'Antiparras',
  'Zapatillas',
  'Mochilas',
  'Ponchos',
  'Pilusos'
];

const createClientIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mibi_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

const calcularNetoBonificado = (precioNeto: number, descuentoPorc: number): number => {
  if (descuentoPorc <= 0) return precioNeto;
  const baseCents = toCents(precioNeto);
  const descCents = multiplyPercentCents(baseCents, descuentoPorc);
  return fromCents(baseCents - descCents);
};

const getFocusableElements = (container: HTMLElement | null): HTMLElement[] => {
  if (!container) return [];
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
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

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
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
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, descuentoCliente),
    [cart.items, catalogoIndex, descuentoCliente]
  );

  const groupedItems = useMemo<CartModelGroup[]>(() => {
    const groupsMap = new Map<string, CartModelGroup>();
    const order: string[] = [];

    for (const item of cart.items) {
      const code = item.codigo.toUpperCase();
      const info = catalogoIndex.get(code);
      const idGrupo = info?.producto.idGrupo ?? code;
      const unitNeto = calcularNetoBonificado(info?.producto.precioNeto ?? 0, descuentoCliente);
      const disponible = info?.disponible ?? 0;

      let group = groupsMap.get(idGrupo);
      if (!group) {
        group = {
          idGrupo,
          nombre: info?.producto.nombre ?? `Artículo ${code}`,
          rubro: info?.producto.rubro ?? '',
          slug: info?.producto.slug ?? '',
          img: info?.producto.imagenes[0]?.url,
          precioUnitarioNeto: unitNeto,
          totalUnidades: 0,
          subtotalNeto: 0,
          lineas: []
        };
        groupsMap.set(idGrupo, group);
        order.push(idGrupo);
      }

      group.lineas.push({
        codigo: code,
        etiqueta: info?.variante.etiqueta ?? code,
        cantidad: item.cantidad,
        disponible
      });
      group.totalUnidades += item.cantidad;
      group.subtotalNeto = fromCents(toCents(unitNeto) * group.totalUnidades);
    }

    return order.map((id) => groupsMap.get(id)!);
  }, [cart.items, catalogoIndex, descuentoCliente]);

  useEffect(() => {
    setIdempotencyKey(createClientIdempotencyKey());
    setCheckoutError('');
  }, [cart.items, metodoPago, cart.observaciones]);

  // Cerrar menú móvil o buscador al navegar
  useEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  // Bloquear scroll del body cuando un panel lateral está abierto
  useEffect(() => {
    if (!cart.drawerOpen && !mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [cart.drawerOpen, mobileMenuOpen]);

  // Atajos de teclado globales y focus trap en diálogo
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (ev.key === '/' && !isInput && cliente && !searchOpen && !cart.drawerOpen && !mobileMenuOpen) {
        ev.preventDefault();
        setSearchOpen(true);
        window.setTimeout(() => searchInputRef.current?.focus(), 20);
        return;
      }

      if (ev.key === 'Escape') {
        if (searchOpen) {
          setSearchOpen(false);
        } else if (mobileMenuOpen) {
          setMobileMenuOpen(false);
        } else if (cart.drawerOpen) {
          cart.closeDrawer();
        }
        return;
      }

      if (ev.key === 'Tab') {
        const activeDialog = cart.drawerOpen
          ? drawerRef.current
          : mobileMenuOpen
            ? mobileMenuRef.current
            : null;
        if (!activeDialog) return;

        const focusables = getFocusableElements(activeDialog);
        if (focusables.length === 0) return;
        const first = focusables[0]!;
        const last = focusables[focusables.length - 1]!;

        if (ev.shiftKey && document.activeElement === first) {
          ev.preventDefault();
          last.focus();
        } else if (!ev.shiftKey && document.activeElement === last) {
          ev.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [cliente, searchOpen, cart, mobileMenuOpen]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    window.setTimeout(() => mobileMenuCloseRef.current?.focus(), 20);
  }, [mobileMenuOpen]);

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

  const handleAddQuickCurveFromSearch = (prod: ProductoTiendaDTO) => {
    const entries: CarritoItemEntrada[] = [];
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      const disp = Math.max(0, v.stockActual - v.stockReservado);
      if (disp <= 0) continue;
      entries.push({ codigo: v.codigo, cantidad: Math.min(2, disp) });
    }
    if (entries.length > 0) {
      cart.addMany(entries, prod.nombre);
    }
  };

  const handleDuplicateGroupCurve = (group: CartModelGroup) => {
    const entries: CarritoItemEntrada[] = [];
    for (const ln of group.lineas) {
      const targetQty =
        ln.disponible > 0 ? Math.min(ln.disponible, ln.cantidad * 2) : ln.cantidad * 2;
      const delta = targetQty - ln.cantidad;
      if (delta > 0) {
        entries.push({ codigo: ln.codigo, cantidad: delta });
      }
    }
    if (entries.length > 0) {
      cart.addMany(entries, `Curva ×2 ${group.nombre}`);
    }
  };

  const handleRemoveGroup = (group: CartModelGroup) => {
    for (const ln of group.lineas) {
      cart.removeItem(ln.codigo);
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

  const faltanteMinimo = Math.max(0, config.compraMinimaMontoNeto - summary.baseImponible);
  const faltanteUnidades = Math.max(0, config.compraMinimaUnidades - summary.totalUnidades);
  const cumpleMinimoMonto =
    config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto;
  const cumpleMinimoUnidades =
    config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades;
  const cumpleCompraMinima = cumpleMinimoMonto && cumpleMinimoUnidades;

  const tramosQrEstimados = useMemo(() => {
    if (metodoPago !== 'QR_MODO' || config.topeQrTramo <= 0) return 1;
    const totalCents = toCents(summary.totalFacturado);
    const topeCents = toCents(config.topeQrTramo);
    if (topeCents <= 0 || totalCents <= topeCents) return 1;
    return Math.ceil(totalCents / topeCents);
  }, [metodoPago, config.topeQrTramo, summary.totalFacturado]);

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
      label: 'Colección',
      active: pathname === '/tienda' || pathname?.startsWith('/tienda/producto')
    },
    {
      href: '/tienda/pedido-rapido',
      label: 'Pedido rápido',
      active: pathname === '/tienda/pedido-rapido'
    },
    {
      href: '/tienda/mi-cuenta',
      label: 'Mis pedidos',
      active: pathname === '/tienda/mi-cuenta'
    }
  ];

  const waUrl = buildWhatsappCommercialUrl(
    config.whatsappComercial,
    'Hola Mibi, quiero consultar sobre mi pedido mayorista.'
  );

  const showGlobalPrintBudget = pathname !== '/tienda/pedido-rapido' && groupedItems.length > 0;

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111111]">
      {/* Header Silencioso 56px con centrado óptico exacto */}
      <header className="mibi-no-print sticky top-0 z-40 h-14 bg-white border-b border-[#E6E6E6]">
        <div className="max-w-[1440px] mx-auto w-full h-14 px-4 sm:px-6 lg:px-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
          {/* Columna izquierda */}
          <div className="justify-self-start flex items-center">
            {cliente ? (
              <>
                <nav aria-label="Navegación principal" className="hidden lg:flex items-center gap-7">
                  {navLinks.map((item) => (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`text-[12px] font-normal tracking-[0.01em] transition-colors duration-200 ${
                        item.active
                          ? 'text-[#111111] underline underline-offset-[6px] decoration-1 decoration-[#111111]'
                          : 'text-[#525252] hover:text-[#111111]'
                      }`}
                    >
                      {item.label}
                    </Link>
                  ))}
                </nav>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Abrir menú"
                  className="lg:hidden min-h-[44px] flex items-center text-[12px] font-normal text-[#111111]"
                >
                  Menú
                </button>
              </>
            ) : (
              <span className="text-[12px] font-normal text-[#525252]">Portal mayorista</span>
            )}
          </div>

          {/* Columna central (logo centrado ópticamente en px reales) */}
          <div className="justify-self-center">
            <Link
              href={cliente ? '/tienda' : '/tienda/ingresar'}
              aria-label="Mibi Mayorista"
              className="block focus:outline-none"
            >
              <img
                src="/mibi-logo-pink.png"
                alt="Mibi"
                className="h-[20px] lg:h-[22px] w-auto block"
              />
            </Link>
          </div>

          {/* Columna derecha */}
          <div className="justify-self-end flex items-center">
            {cliente ? (
              <>
                <div className="hidden lg:flex items-center gap-6 text-[12px] font-normal">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !searchOpen;
                      setSearchOpen(next);
                      if (next) {
                        window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      }
                    }}
                    className="text-[#525252] hover:text-[#111111] transition-colors duration-200"
                  >
                    {searchOpen ? 'Cerrar' : 'Buscar'}
                  </button>

                  <Link
                    href="/tienda/mi-cuenta"
                    className="flex items-center text-[#111111] hover:text-[#525252] transition-colors duration-200"
                    title={cliente.razonSocial}
                  >
                    <span className="max-w-[170px] truncate">{cliente.nombreFantasia}</span>
                    {descuentoCliente > 0 && (
                      <span className="text-[#767676] ml-1.5 mibi-tabular">
                        -{descuentoCliente}%
                      </span>
                    )}
                  </Link>

                  <button
                    type="button"
                    onClick={(e) => cart.openDrawer(e.currentTarget)}
                    aria-label="Abrir bolsa mayorista"
                    className="text-[12px] font-normal mibi-tabular text-[#111111] hover:text-[#525252] transition-colors duration-200"
                  >
                    Bolsa ({cart.hydrated ? summary.totalUnidades : 0})
                  </button>
                </div>

                <div className="flex lg:hidden items-center gap-4 text-[12px] font-normal">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !searchOpen;
                      setSearchOpen(next);
                      if (next) {
                        window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      }
                    }}
                    className="min-h-[44px] flex items-center text-[#111111]"
                  >
                    {searchOpen ? 'Cerrar' : 'Buscar'}
                  </button>
                  <button
                    type="button"
                    onClick={(e) => cart.openDrawer(e.currentTarget)}
                    aria-label="Abrir bolsa mayorista"
                    className="min-h-[44px] flex items-center mibi-tabular text-[#111111]"
                  >
                    Bolsa ({cart.hydrated ? summary.totalUnidades : 0})
                  </button>
                </div>
              </>
            ) : (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[12px] font-normal text-[#111111] underline underline-offset-4"
              >
                WhatsApp
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Menú Móvil Desplegable (Drawer izquierdo plano) */}
      {mobileMenuOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 lg:hidden flex bg-black/25"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            ref={mobileMenuRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menú principal"
            className="w-full max-w-[320px] h-full bg-white border-r border-[#E6E6E6] flex flex-col justify-between p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-6 border-b border-[#E6E6E6]">
                <img src="/mibi-logo-pink.png" alt="Mibi" className="h-5 w-auto block" />
                <button
                  ref={mobileMenuCloseRef}
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-[12px] font-normal text-[#525252] hover:text-[#111111]"
                >
                  Cerrar
                </button>
              </div>

              <nav aria-label="Menú móvil" className="mt-2 divide-y divide-[#F0F0F0]">
                <Link
                  href="/tienda"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[14px] font-normal text-[#111111] block"
                >
                  Colección
                </Link>
                <Link
                  href="/tienda/pedido-rapido"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[14px] font-normal text-[#111111] block"
                >
                  Pedido rápido
                </Link>
                <Link
                  href="/tienda/mi-cuenta"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[14px] font-normal text-[#111111] block"
                >
                  Mis pedidos
                </Link>
                <Link
                  href="/tienda/mi-cuenta?tab=datos"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[14px] font-normal text-[#111111] block"
                >
                  Datos comerciales
                </Link>
              </nav>
            </div>

            <div className="pt-6 border-t border-[#E6E6E6] space-y-2 text-[12px] font-normal text-[#525252]">
              <p className="text-[#111111]">{cliente.nombreFantasia}</p>
              {descuentoCliente > 0 && (
                <p className="mibi-tabular">Bonificación -{descuentoCliente}%</p>
              )}
              <p>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4 hover:text-[#111111]"
                >
                  WhatsApp 11-5606-9384
                </a>
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="pt-2 text-[#111111] underline underline-offset-4"
              >
                {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Buscador Editorial Desplegable debajo del Header */}
      {searchOpen && cliente && (
        <>
          <div
            className="mibi-no-print fixed inset-0 top-14 z-30 bg-black/20"
            onClick={() => setSearchOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buscador de colección"
            className="mibi-no-print fixed inset-x-0 top-14 z-40 bg-white border-b border-[#111111]"
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6">
              <div className="flex items-center gap-4 border-b border-[#111111]">
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={handleSearchKeyDown}
                  placeholder="Buscar por nombre, código o rubro..."
                  className="w-full h-11 bg-transparent text-[14px] font-normal text-[#111111] placeholder:text-[#767676] focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => {
                      setSearchQuery('');
                      searchInputRef.current?.focus();
                    }}
                    className="shrink-0 text-[12px] font-normal text-[#767676] hover:text-[#111111]"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
                  className="shrink-0 text-[12px] font-normal text-[#111111] hover:text-[#525252]"
                >
                  Cerrar
                </button>
              </div>

              {!searchQuery.trim() ? (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12px] text-[#767676]">
                  <span>Sugerencias:</span>
                  {SUGGESTED_CATEGORIES.map((cat, idx) => (
                    <React.Fragment key={cat}>
                      {idx > 0 && <span aria-hidden="true">·</span>}
                      <button
                        type="button"
                        onClick={() => {
                          setSearchQuery(cat);
                          searchInputRef.current?.focus();
                        }}
                        className="text-[#111111] hover:underline underline-offset-4"
                      >
                        {cat}
                      </button>
                    </React.Fragment>
                  ))}
                </div>
              ) : searchResults.length === 0 ? (
                <p className="mt-6 text-[13px] text-[#525252]">
                  Sin coincidencias para &ldquo;{searchQuery}&rdquo;. Probá con otro código o nombre.
                </p>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto mt-4 divide-y divide-[#F0F0F0]">
                  {searchResults.map((prod, idx) => {
                    const variantesActivas = prod.variantes.filter((v) => v.activo);
                    const stockTotal = variantesActivas.reduce(
                      (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                      0
                    );
                    const active = idx === searchActiveIdx;
                    const netCliente = calcularNetoBonificado(prod.precioNeto, descuentoCliente);
                    const codigos = variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;

                    return (
                      <div
                        key={prod.idGrupo}
                        className={`py-3 flex items-center justify-between gap-4 transition-colors ${
                          active ? 'bg-[#FBF6F8]' : ''
                        }`}
                      >
                        <Link
                          href={`/tienda/producto/${prod.slug}`}
                          onClick={() => {
                            setSearchOpen(false);
                            setSearchQuery('');
                          }}
                          className="flex items-center gap-4 min-w-0 flex-1"
                        >
                          <div className="w-[44px] h-[55px] bg-[#F7F6F4] shrink-0 overflow-hidden flex items-center justify-center">
                            {prod.imagenes[0]?.url ? (
                              <img
                                src={prod.imagenes[0].url}
                                alt={prod.nombre}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <span className="mibi-serif text-[12px] text-[#767676]">Mibi</span>
                            )}
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13px] font-normal text-[#111111] truncate">
                              {prod.nombre}
                            </p>
                            <p className="text-[11px] font-normal text-[#767676] mibi-tabular truncate">
                              {codigos} · {labelRubro(prod.rubro)}
                            </p>
                          </div>
                        </Link>

                        <div className="flex items-center gap-5 shrink-0">
                          <span className="text-[13px] font-normal text-[#111111] mibi-tabular">
                            {formatARS(netCliente)}
                          </span>
                          <button
                            type="button"
                            disabled={stockTotal <= 0}
                            onClick={() => handleAddQuickCurveFromSearch(prod)}
                            className="text-[11px] uppercase tracking-[0.06em] text-[#111111] underline underline-offset-4 hover:text-[#525252] disabled:text-[#9A9A9A] disabled:no-underline disabled:cursor-not-allowed"
                          >
                            + Curva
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
      )}

      {/* Contenido principal */}
      <main className="flex-1 bg-white">{children}</main>

      {/* Notificación silenciosa al sumar artículos */}
      {cart.floatingNotice && cliente && !cart.drawerOpen && (
        <div className="mibi-no-print fixed bottom-5 right-5 z-40 bg-[#111111] text-white px-4 py-3 text-[12px] font-normal flex items-center gap-4">
          <span className="mibi-tabular">{cart.floatingNotice.text}</span>
          <button
            type="button"
            onClick={() => {
              cart.dismissFloatingNotice();
              cart.openDrawer();
            }}
            className="underline underline-offset-4 hover:text-[#F4B6CE] transition-colors duration-200"
          >
            Ver bolsa
          </button>
        </div>
      )}

      {/* Hoja imprimible limpia para presupuestos fuera de /tienda/pedido-rapido */}
      {showGlobalPrintBudget && cliente && (
        <div className="mibi-print-only max-w-[900px] mx-auto p-6 text-[#111111] bg-white">
          <div className="border-b border-[#111111] pb-4 mb-4 flex justify-between items-start">
            <div>
              <h2 className="mibi-serif text-[24px] font-normal">Presupuesto Mayorista Mibi</h2>
              <p className="text-[12px]">
                Comercio: {cliente.razonSocial} ({cliente.nombreFantasia}) · CUIT {cliente.cuit}
              </p>
            </div>
            <div className="text-right text-[12px] mibi-tabular">
              <p>Unidades: {summary.totalUnidades}</p>
              <p>Total c/ IVA: {formatARS(summary.totalFacturado)}</p>
            </div>
          </div>
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-[#111111]">
                <th className="py-2 font-normal">Código</th>
                <th className="py-2 font-normal">Artículo</th>
                <th className="py-2 font-normal">Talles</th>
                <th className="py-2 text-right font-normal">Unid.</th>
                <th className="py-2 text-right font-normal">Subtotal neto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E6E6E6]">
              {groupedItems.map((g) => (
                <tr key={g.idGrupo}>
                  <td className="py-2 mibi-tabular">{g.idGrupo}</td>
                  <td className="py-2">{g.nombre}</td>
                  <td className="py-2 mibi-tabular">
                    {g.lineas.map((l) => `${l.etiqueta}: ${l.cantidad}`).join(' · ')}
                  </td>
                  <td className="py-2 text-right mibi-tabular">{g.totalUnidades}</td>
                  <td className="py-2 text-right mibi-tabular">{formatARS(g.subtotalNeto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 pt-3 border-t border-[#111111] text-right text-[12px] mibi-tabular space-y-1">
            <p>Subtotal neto: {formatARS(summary.subtotalNeto)}</p>
            {summary.descuentoPorc > 0 && (
              <p>Bonificación (-{summary.descuentoPorc}%): -{formatARS(summary.montoDescuento)}</p>
            )}
            <p>Base imponible: {formatARS(summary.baseImponible)}</p>
            <p>IVA 21%: {formatARS(summary.iva21)}</p>
            <p className="text-[14px] font-medium">
              Total final (Factura A): {formatARS(summary.totalFacturado)}
            </p>
          </div>
        </div>
      )}

      {/* Bolsa Lateral (Drawer Agrupado por Modelo) */}
      {cart.drawerOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-black/25 transition-opacity duration-200 flex justify-end"
          onClick={() => cart.closeDrawer()}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Bolsa mayorista"
            className="ml-auto w-full max-w-[460px] h-full bg-white border-l border-[#E6E6E6] flex flex-col transition-transform duration-300 ease-out"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="px-6 py-5 border-b border-[#E6E6E6] flex items-center justify-between">
              <h2 className="text-[13px] font-normal text-[#111111] mibi-tabular">
                Bolsa ({summary.totalUnidades}{' '}
                {summary.totalUnidades === 1 ? 'unidad' : 'unidades'})
              </h2>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => cart.closeDrawer()}
                className="text-[12px] font-normal text-[#525252] hover:text-[#111111]"
              >
                Cerrar
              </button>
            </div>

            {/* Cuerpo scrolleable */}
            <div className="flex-1 overflow-y-auto px-6">
              {validacion && validacion.ajustesStock.length > 0 && (
                <div className="my-4 p-4 bg-[#FDF5F5] border border-[#E6E6E6] text-[12px] text-[#111111] space-y-2">
                  <p>Disponibilidad actualizada en depósito:</p>
                  <ul className="space-y-0.5 text-[#525252] mibi-tabular">
                    {validacion.ajustesStock.map((aj) => (
                      <li key={aj.codigo}>
                        {aj.nombreProducto} ({aj.etiqueta}): pedido {aj.solicitado}, disponible{' '}
                        {aj.disponible} u.
                      </li>
                    ))}
                  </ul>
                  <button
                    type="button"
                    onClick={handleAjustarStock}
                    className="text-[12px] text-[#111111] underline underline-offset-4"
                  >
                    Ajustar al stock disponible
                  </button>
                </div>
              )}

              {groupedItems.length === 0 ? (
                <div className="py-20 text-center space-y-3">
                  <p className="text-[13px] font-normal text-[#525252]">Tu bolsa está vacía.</p>
                  <button
                    type="button"
                    onClick={() => cart.closeDrawer()}
                    className="text-[12px] font-normal text-[#111111] underline underline-offset-4"
                  >
                    Explorar colección
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-[#E6E6E6]">
                    {groupedItems.map((group) => (
                      <div key={group.idGrupo} className="py-5 flex gap-4">
                        <div className="w-[56px] h-[70px] bg-[#F7F6F4] shrink-0 overflow-hidden flex items-center justify-center">
                          {group.img ? (
                            <img
                              src={group.img}
                              alt={group.nombre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="mibi-serif text-[13px] text-[#767676]">Mibi</span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-3">
                            {group.slug ? (
                              <Link
                                href={`/tienda/producto/${group.slug}`}
                                onClick={() => cart.closeDrawer()}
                                className="text-[13px] font-normal text-[#111111] truncate hover:underline underline-offset-4"
                              >
                                {group.nombre}
                              </Link>
                            ) : (
                              <span className="text-[13px] font-normal text-[#111111] truncate">
                                {group.nombre}
                              </span>
                            )}
                            <span className="text-[13px] font-normal text-[#111111] mibi-tabular shrink-0">
                              {formatARS(group.subtotalNeto)}
                            </span>
                          </div>

                          <p className="text-[11px] text-[#767676] mibi-tabular mt-0.5">
                            {formatARS(group.precioUnitarioNeto)} c/u
                          </p>

                          <div className="mt-3 space-y-2">
                            {group.lineas.map((ln) => (
                              <div
                                key={ln.codigo}
                                className="flex items-center justify-between text-[12px]"
                              >
                                <span className="text-[#525252] mibi-tabular">
                                  {ln.etiqueta} · {ln.codigo}
                                </span>

                                <div className="flex items-center">
                                  <button
                                    type="button"
                                    onClick={() => cart.setQty(ln.codigo, ln.cantidad - 1)}
                                    aria-label={`Restar ${ln.etiqueta}`}
                                    className="w-7 h-7 flex items-center justify-center text-[#111111] hover:bg-[#F7F6F4]"
                                  >
                                    −
                                  </button>
                                  <span className="w-7 text-center text-[12px] text-[#111111] mibi-tabular">
                                    {ln.cantidad}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={ln.disponible > 0 && ln.cantidad >= ln.disponible}
                                    onClick={() =>
                                      cart.setQty(
                                        ln.codigo,
                                        ln.disponible > 0
                                          ? Math.min(ln.disponible, ln.cantidad + 1)
                                          : ln.cantidad + 1
                                      )
                                    }
                                    aria-label={`Sumar ${ln.etiqueta}`}
                                    className="w-7 h-7 flex items-center justify-center text-[#111111] hover:bg-[#F7F6F4] disabled:text-[#9A9A9A]"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 flex items-center gap-4 text-[11px] text-[#767676]">
                            <button
                              type="button"
                              onClick={() => handleDuplicateGroupCurve(group)}
                              aria-label={`Duplicar curva ${group.nombre}`}
                              className="hover:text-[#111111] underline underline-offset-4"
                            >
                              ×2 curva
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveGroup(group)}
                              aria-label={`Quitar ${group.nombre}`}
                              className="hover:text-[#111111] underline underline-offset-4"
                            >
                              Quitar
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="py-5 border-t border-[#E6E6E6] space-y-4">
                    <div>
                      <label
                        htmlFor="mibi-cart-obs"
                        className="block text-[11px] uppercase tracking-[0.06em] text-[#767676] mb-1"
                      >
                        Observaciones del pedido
                      </label>
                      <textarea
                        id="mibi-cart-obs"
                        rows={2}
                        value={cart.observaciones}
                        onChange={(e) => cart.setObservaciones(e.target.value)}
                        placeholder="Indicaciones para armado o transporte..."
                        className="w-full py-2 bg-transparent border-b border-[#D4D4D4] focus:border-[#111111] text-[12px] text-[#111111] placeholder:text-[#767676] focus:outline-none resize-none"
                      />
                    </div>

                    <div className="text-[11px]">
                      {!confirmClearOpen ? (
                        <button
                          type="button"
                          onClick={() => setConfirmClearOpen(true)}
                          className="text-[#767676] hover:text-[#111111] underline underline-offset-4"
                        >
                          Vaciar bolsa
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 text-[#111111]">
                          <span>¿Vaciar toda la bolsa?</span>
                          <button
                            type="button"
                            onClick={() => {
                              cart.clearCart();
                              setConfirmClearOpen(false);
                            }}
                            className="text-[#991B1B] underline underline-offset-4"
                          >
                            Sí, vaciar
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => setConfirmClearOpen(false)}
                            className="text-[#525252] underline underline-offset-4"
                          >
                            Cancelar
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>

            {/* Pie fijo */}
            {cart.items.length > 0 && (
              <div className="px-6 py-5 border-t border-[#111111] bg-white">
                <p
                  className={`text-[11px] mibi-tabular mb-3 ${
                    cumpleCompraMinima ? 'text-[#14532D]' : 'text-[#767676]'
                  }`}
                >
                  {cumpleCompraMinima
                    ? 'Compra mínima alcanzada'
                    : !cumpleMinimoMonto
                      ? `Compra mínima: faltan ${formatARS(faltanteMinimo)} neto`
                      : `Compra mínima: faltan ${faltanteUnidades} unidades`}
                </p>

                <div className="space-y-1.5 text-[12px] font-normal mibi-tabular text-[#525252]">
                  <div className="flex justify-between">
                    <span>Subtotal neto</span>
                    <span className="text-[#111111]">{formatARS(summary.subtotalNeto)}</span>
                  </div>
                  {summary.descuentoPorc > 0 && (
                    <div className="flex justify-between text-[#14532D]">
                      <span>Bonificación (-{summary.descuentoPorc}%)</span>
                      <span>-{formatARS(summary.montoDescuento)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Base imponible</span>
                    <span className="text-[#111111]">{formatARS(summary.baseImponible)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>IVA 21%</span>
                    <span className="text-[#111111]">{formatARS(summary.iva21)}</span>
                  </div>
                  <div className="pt-2.5 mt-2 border-t border-[#E6E6E6] flex justify-between text-[14px] font-medium text-[#111111]">
                    <span>Total final (Factura A)</span>
                    <span>{formatARS(summary.totalFacturado)}</span>
                  </div>
                </div>

                <div
                  className={`mt-4 grid gap-2 ${
                    cliente.permiteCuentaCorriente ? 'grid-cols-3' : 'grid-cols-2'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setMetodoPago('QR_MODO')}
                    className={`h-9 text-[11px] uppercase tracking-[0.06em] border transition-colors ${
                      metodoPago === 'QR_MODO'
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-[#525252] border-[#E6E6E6] hover:border-[#111111]'
                    }`}
                  >
                    QR / MODO
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetodoPago('TARJETA')}
                    className={`h-9 text-[11px] uppercase tracking-[0.06em] border transition-colors ${
                      metodoPago === 'TARJETA'
                        ? 'bg-[#111111] text-white border-[#111111]'
                        : 'bg-white text-[#525252] border-[#E6E6E6] hover:border-[#111111]'
                    }`}
                  >
                    Tarjeta
                  </button>
                  {cliente.permiteCuentaCorriente && (
                    <button
                      type="button"
                      onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                      className={`h-9 text-[11px] uppercase tracking-[0.06em] border transition-colors ${
                        metodoPago === 'CUENTA_CORRIENTE'
                          ? 'bg-[#111111] text-white border-[#111111]'
                          : 'bg-white text-[#525252] border-[#E6E6E6] hover:border-[#111111]'
                      }`}
                    >
                      Cta. cte.
                    </button>
                  )}
                </div>

                {tramosQrEstimados > 1 && (
                  <p className="mt-2 text-[11px] text-[#767676] mibi-tabular">
                    Se abonará en {tramosQrEstimados} tramos QR sucesivos en la pantalla de pago.
                  </p>
                )}

                {checkoutError && (
                  <p className="mt-2 text-[12px] text-[#991B1B] bg-[#FDF5F5] border border-[#E6E6E6] px-3 py-2">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleConfirmarPedido}
                  disabled={submittingCheckout || !cumpleCompraMinima}
                  className="mt-4 w-full h-12 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200 disabled:bg-[#E6E6E6] disabled:text-[#767676]"
                >
                  {submittingCheckout ? 'Procesando...' : 'Confirmar pedido'}
                </button>

                <div className="mt-3 text-center">
                  <Link
                    href="/tienda/pedido-rapido?print=1"
                    onClick={() => cart.closeDrawer()}
                    className="text-[11px] text-[#525252] underline underline-offset-4 hover:text-[#111111]"
                  >
                    Imprimir presupuesto
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Pleno en Rosa Original MIBI #F4B6CE */}
      <footer className="mibi-no-print bg-[#F4B6CE] text-[#111111]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-14 md:py-20">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12 text-[12px] leading-[1.7] font-normal">
            <div>
              <p className="text-[11px] uppercase tracking-[0.08em] text-[#111111]/70 mb-3">
                Portal mayorista
              </p>
              <nav aria-label="Navegación pie de página" className="flex flex-col items-start gap-1">
                <Link href="/tienda" className="hover:underline underline-offset-4">
                  Colección
                </Link>
                <Link href="/tienda/pedido-rapido" className="hover:underline underline-offset-4">
                  Pedido rápido
                </Link>
                <Link href="/tienda/mi-cuenta" className="hover:underline underline-offset-4">
                  Mis pedidos
                </Link>
                <Link
                  href="/tienda/mi-cuenta?tab=datos"
                  className="hover:underline underline-offset-4"
                >
                  Datos comerciales
                </Link>
              </nav>
            </div>

            <div>
              <p className="text-[11px] uppercase tracking-[0.08em] text-[#111111]/70 mb-3">
                Contacto comercial
              </p>
              <p>Ciudad de la Paz 2467, Belgrano, CABA</p>
              <p>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hover:underline underline-offset-4"
                >
                  WhatsApp 11-5606-9384
                </a>
              </p>
              <p>{config.emailComercial || 'contacto@mibi.com.ar'}</p>
              <p>Lunes a viernes, 9 a 18 hs</p>
            </div>

            <div>
              <p className="text-[11px] uppercase tracking-[0.08em] text-[#111111]/70 mb-3">
                Tu cuenta
              </p>
              {cliente ? (
                <div className="space-y-1">
                  <p>
                    {cliente.nombreFantasia} ({cliente.razonSocial})
                  </p>
                  <p>
                    {descuentoCliente > 0
                      ? `Bonificación comercial -${descuentoCliente}%`
                      : 'Lista mayorista oficial'}
                  </p>
                  <div className="pt-2">
                    <button
                      type="button"
                      onClick={handleSignOut}
                      disabled={signingOut}
                      className="underline underline-offset-4 hover:text-[#111111]/75"
                    >
                      {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
                    </button>
                  </div>
                </div>
              ) : (
                <p>Acceso exclusivo por enlace privado de invitación comercial.</p>
              )}
            </div>
          </div>

          <div className="mt-12 pt-6 border-t border-[#111111]/15 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <img src="/mibi-logo-ink.png" alt="Mibi" className="h-[18px] w-auto self-start" />
            <p className="text-[11px] text-[#111111]/80">
              © Mibi · Venta mayorista directa · Buenos Aires.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
