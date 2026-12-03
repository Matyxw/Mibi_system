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
  prewarmProduct,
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
  const [navProgressVisible, setNavProgressVisible] = useState(false);
  const [navProgressDone, setNavProgressDone] = useState(false);
  const [bagPulseKey, setBagPulseKey] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevUnitsRef = useRef<number | null>(null);
  const navTimerRef = useRef<number | null>(null);
  const navDoneTimerRef = useRef<number | null>(null);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, descuentoCliente),
    [cart.items, catalogoIndex, descuentoCliente]
  );

  // Micro-pulso sutil en Bolsa (N) cuando aumenta la cantidad de unidades
  useEffect(() => {
    if (!cart.hydrated) return;
    const prev = prevUnitsRef.current;
    prevUnitsRef.current = summary.totalUnidades;
    if (prev !== null && summary.totalUnidades > prev) {
      setBagPulseKey((k) => k + 1);
    }
  }, [cart.hydrated, summary.totalUnidades]);

  // Prefetch pasivo en tiempo libre de rutas principales para navegación instantánea
  useEffect(() => {
    if (!cliente) return;
    const prefetchCore = () => {
      router.prefetch('/tienda');
      router.prefetch('/tienda/pedido-rapido');
      router.prefetch('/tienda/mi-cuenta');
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const id = w.requestIdleCallback(prefetchCore);
      return () => w.cancelIdleCallback?.(id);
    }
    const timer = window.setTimeout(prefetchCore, 600);
    return () => window.clearTimeout(timer);
  }, [cliente, router]);

  // Barra de progreso ultra-fina 2px #F4B6CE solo si una transición tarda > 100ms
  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (ev.defaultPrevented || ev.button !== 0 || ev.metaKey || ev.ctrlKey || ev.shiftKey || ev.altKey) {
        return;
      }
      const target = ev.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target) return;
      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref.startsWith('/tienda')) return;
      const targetPath = rawHref.split('?')[0]?.split('#')[0] || '';
      if (!targetPath || targetPath === pathname) return;

      if (navTimerRef.current) window.clearTimeout(navTimerRef.current);
      if (navDoneTimerRef.current) window.clearTimeout(navDoneTimerRef.current);
      setNavProgressDone(false);
      navTimerRef.current = window.setTimeout(() => {
        setNavProgressVisible(true);
      }, 100);
    };

    document.addEventListener('click', onDocClick);
    return () => document.removeEventListener('click', onDocClick);
  }, [pathname]);

  useEffect(() => {
    if (navTimerRef.current) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (navProgressVisible) {
      setNavProgressDone(true);
      navDoneTimerRef.current = window.setTimeout(() => {
        setNavProgressVisible(false);
        setNavProgressDone(false);
      }, 220);
    }
    return () => {
      if (navDoneTimerRef.current) window.clearTimeout(navDoneTimerRef.current);
    };
  }, [pathname, navProgressVisible]);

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

  useEffect(() => {
    setMobileMenuOpen(false);
    setSearchOpen(false);
  }, [pathname]);

  useEffect(() => {
    if (!cart.drawerOpen && !mobileMenuOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [cart.drawerOpen, mobileMenuOpen]);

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
    <div className="min-h-screen flex flex-col bg-[#FFFDFE] text-[#1B1718]">
      {/* Barra de progreso ultra-fina solo si una transición tarda > 100ms */}
      {navProgressVisible && (
        <div
          aria-hidden="true"
          className="mibi-no-print fixed top-0 left-0 right-0 h-[2px] z-[60] pointer-events-none bg-transparent"
        >
          <div
            className="h-full bg-[#1B1718] origin-left transition-transform duration-300 ease-[var(--ease-editorial)]"
            style={{
              transform: navProgressDone ? 'scaleX(1)' : 'scaleX(0.72)'
            }}
          />
        </div>
      )}

      {/* Banda Superior Rosa MIBI Fija (30px, sin marquee) + Header Sticky (56px) */}
      <header className="mibi-no-print sticky top-0 z-40 bg-[#FFFDFE] border-b border-[#F2DCE6]">
        <div className="h-[30px] w-full bg-[#F4B6CE] text-[#1B1718] px-4 sm:px-6 lg:px-10">
          <div className="max-w-[1440px] mx-auto h-full flex items-center justify-between text-[11px] font-semibold tracking-[0.02em]">
            <span className="truncate">
              Mibi Mayorista · Verano 26/27 · Belgrano, Buenos Aires
            </span>
            <span className="hidden sm:inline shrink-0 mibi-tabular">
              {cliente
                ? descuentoCliente > 0
                  ? `${cliente.nombreFantasia} · -${descuentoCliente}%`
                  : `${cliente.nombreFantasia} · Precios netos más IVA`
                : 'Precios netos más IVA'}
            </span>
          </div>
        </div>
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
                      prefetch={true}
                      className={`relative py-1 text-[13px] tracking-[0.01em] transition-colors duration-200 ${
                        item.active
                          ? 'font-semibold text-[#1B1718]'
                          : 'font-medium text-[#4E4348] hover:text-[#1B1718]'
                      }`}
                    >
                      {item.label}
                      {item.active && (
                        <span
                          aria-hidden="true"
                          className="absolute inset-x-0 -bottom-0.5 h-[2.5px] rounded-full bg-[#F4B6CE]"
                        />
                      )}
                    </Link>
                  ))}
                </nav>

                <button
                  type="button"
                  onClick={() => setMobileMenuOpen(true)}
                  aria-label="Abrir menú"
                  className="lg:hidden min-h-[44px] flex items-center text-[13px] font-semibold text-[#1B1718]"
                >
                  Menú
                </button>
              </>
            ) : (
              <span className="text-[13px] font-medium text-[#4E4348]">Portal mayorista</span>
            )}
          </div>

          {/* Columna central (logo centrado ópticamente en px reales) */}
          <div className="justify-self-center">
            <Link
              href={cliente ? '/tienda' : '/tienda/ingresar'}
              prefetch={true}
              aria-label="Mibi Mayorista"
              className="block focus:outline-none transition-opacity duration-200 hover:opacity-80"
            >
              <img
                src="/mibi-logo-pink.png"
                alt="Mibi"
                className="h-[22px] lg:h-[24px] w-auto block"
              />
            </Link>
          </div>

          {/* Columna derecha */}
          <div className="justify-self-end flex items-center">
            {cliente ? (
              <>
                <div className="hidden lg:flex items-center gap-5 text-[13px] font-medium">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !searchOpen;
                      setSearchOpen(next);
                      if (next) {
                        window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      }
                    }}
                    className="text-[#4E4348] hover:text-[#1B1718] transition-colors duration-200"
                  >
                    {searchOpen ? 'Cerrar' : 'Buscar'}
                  </button>

                  <Link
                    href="/tienda/mi-cuenta"
                    prefetch={true}
                    className="flex items-center text-[#1B1718] hover:text-[#4E4348] transition-colors duration-200"
                    title={cliente.razonSocial}
                  >
                    <span className="max-w-[165px] truncate">{cliente.nombreFantasia}</span>
                    {descuentoCliente > 0 && (
                      <span className="text-[#76686F] ml-1.5 mibi-tabular">
                        -{descuentoCliente}%
                      </span>
                    )}
                  </Link>

                  <button
                    key={bagPulseKey}
                    type="button"
                    onClick={(e) => cart.openDrawer(e.currentTarget)}
                    aria-label="Abrir bolsa mayorista"
                    className={`rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] px-4 py-1.5 text-[13px] font-semibold mibi-tabular text-[#1B1718] transition-colors duration-200 ${
                      bagPulseKey > 0 ? 'mibi-bag-pulse' : ''
                    }`}
                  >
                    Bolsa ({cart.hydrated ? summary.totalUnidades : 0})
                  </button>
                </div>

                <div className="flex lg:hidden items-center gap-2.5 text-[12px] font-semibold">
                  <button
                    type="button"
                    onClick={() => {
                      const next = !searchOpen;
                      setSearchOpen(next);
                      if (next) {
                        window.setTimeout(() => searchInputRef.current?.focus(), 20);
                      }
                    }}
                    className="min-h-[44px] px-1 flex items-center text-[#1B1718]"
                  >
                    {searchOpen ? 'Cerrar' : 'Buscar'}
                  </button>
                  <button
                    key={`m_${bagPulseKey}`}
                    type="button"
                    onClick={(e) => cart.openDrawer(e.currentTarget)}
                    aria-label="Abrir bolsa mayorista"
                    className={`min-h-[36px] px-3.5 py-1.5 rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] flex items-center mibi-tabular text-[#1B1718] font-semibold ${
                      bagPulseKey > 0 ? 'mibi-bag-pulse' : ''
                    }`}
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
                className="text-[13px] font-semibold text-[#1B1718] underline underline-offset-4"
              >
                WhatsApp
              </a>
            )}
          </div>
        </div>
      </header>

      {/* Menú Móvil Desplegable */}
      {mobileMenuOpen && cliente && (
        <div
          className="mibi-no-print mibi-backdrop-fade fixed inset-0 z-50 lg:hidden flex bg-[#1B1718]/25"
          onClick={() => setMobileMenuOpen(false)}
        >
          <div
            ref={mobileMenuRef}
            role="dialog"
            aria-modal="true"
            aria-label="Menú principal"
            className="mibi-drawer-left-slide w-full max-w-[320px] h-full bg-[#FFFDFE] border-r border-[#F2DCE6] flex flex-col justify-between p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div>
              <div className="flex items-center justify-between pb-6 border-b border-[#F2DCE6]">
                <img src="/mibi-logo-pink.png" alt="Mibi" className="h-5 w-auto block" />
                <button
                  ref={mobileMenuCloseRef}
                  type="button"
                  onClick={() => setMobileMenuOpen(false)}
                  className="text-[13px] font-medium text-[#4E4348] hover:text-[#1B1718]"
                >
                  Cerrar
                </button>
              </div>

              <nav aria-label="Menú móvil" className="mt-2 divide-y divide-[#F2DCE6]">
                <Link
                  href="/tienda"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Colección
                </Link>
                <Link
                  href="/tienda/pedido-rapido"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Pedido rápido
                </Link>
                <Link
                  href="/tienda/mi-cuenta"
                  prefetch={true}
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Mis pedidos
                </Link>
                <Link
                  href="/tienda/mi-cuenta?tab=datos"
                  onClick={() => setMobileMenuOpen(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Datos comerciales
                </Link>
              </nav>
            </div>

            <div className="pt-6 border-t border-[#F2DCE6] space-y-2 text-[13px] font-normal text-[#4E4348]">
              <p className="font-semibold text-[#1B1718]">{cliente.nombreFantasia}</p>
              {descuentoCliente > 0 && (
                <p className="mibi-tabular">Bonificación -{descuentoCliente}%</p>
              )}
              <p>
                <a
                  href={waUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-4 hover:text-[#1B1718]"
                >
                  WhatsApp 11-5606-9384
                </a>
              </p>
              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                className="pt-2 font-semibold text-[#1B1718] underline underline-offset-4"
              >
                {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Buscador Inline */}
      {searchOpen && cliente && (
        <>
          <div
            className="mibi-no-print mibi-backdrop-fade fixed inset-0 top-[86px] z-30 bg-[#1B1718]/20"
            onClick={() => setSearchOpen(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Buscador de colección"
            className="mibi-no-print mibi-search-drop fixed inset-x-0 top-[86px] z-40 bg-[#FFFDFE] border-b border-[#E9C1D3]"
          >
            <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-6">
              <div className="flex items-center gap-4 border-b border-[#E9C1D3]">
                <input
                  ref={searchInputRef}
                  type="text"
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
                      searchInputRef.current?.focus();
                    }}
                    className="shrink-0 text-[12px] font-medium text-[#76686F] hover:text-[#1B1718]"
                  >
                    Limpiar
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSearchOpen(false)}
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
                        searchInputRef.current?.focus();
                      }}
                      className="rounded-full px-3 py-1 bg-[#FCEBF2] text-[#1B1718] font-medium hover:bg-[#F9D5E4] transition-colors duration-200"
                    >
                      {term}
                    </button>
                  ))}
                </div>
              ) : searchResults.length === 0 ? (
                <p className="mt-6 text-[13px] text-[#4E4348]">
                  Sin coincidencias para &ldquo;{searchQuery}&rdquo;. Probá con otro personaje,
                  código o rubro.
                </p>
              ) : (
                <div className="max-h-[60vh] overflow-y-auto mt-4 divide-y divide-[#F2DCE6]">
                  {searchResults.map((prod, idx) => {
                    const variantesActivas = prod.variantes.filter((v) => v.activo);
                    const stockTotal = variantesActivas.reduce(
                      (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                      0
                    );
                    const active = idx === searchActiveIdx;
                    const netCliente = calcularNetoBonificado(prod.precioNeto, descuentoCliente);
                    const codigos = variantesActivas.map((v) => v.codigo).join('/') || prod.idGrupo;
                    const thumbUrl = prod.imagenes[0]?.url;

                    return (
                      <div
                        key={prod.idGrupo}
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
                            setSearchOpen(false);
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
                            disabled={stockTotal <= 0}
                            onClick={() => handleAddQuickCurveFromSearch(prod)}
                            className="rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] px-3 py-1 text-[11px] font-semibold text-[#1B1718] disabled:bg-[#F2DCE6] disabled:text-[#76686F] disabled:cursor-not-allowed transition-colors"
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
      <main className="flex-1 bg-[#FFFDFE]">{children}</main>

      {/* Notificación táctil al sumar artículos */}
      {cart.floatingNotice && cliente && !cart.drawerOpen && (
        <div
          key={cart.floatingNotice.key}
          className="mibi-no-print mibi-toast-slide fixed bottom-5 right-5 z-40 rounded-full bg-[#1B1718] text-white pl-5 pr-2 py-2 text-[13px] font-medium flex items-center gap-3"
        >
          <span className="mibi-tabular">{cart.floatingNotice.text}</span>
          <button
            type="button"
            onClick={() => {
              cart.dismissFloatingNotice();
              cart.openDrawer();
            }}
            className="rounded-full bg-[#F4B6CE] hover:bg-[#EC9FBD] text-[#1B1718] font-semibold px-3.5 py-1 text-[12px] transition-colors duration-200"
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
              <h2 className="mibi-display text-[24px] font-medium">Presupuesto Mayorista Mibi</h2>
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
            <tbody className="divide-y divide-[#EBE4DD]">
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
            <p className="text-[14px] font-semibold">
              Total final (Factura A): {formatARS(summary.totalFacturado)}
            </p>
          </div>
        </div>
      )}

      {/* Bolsa Lateral (Drawer Agrupado por Modelo) */}
      {cart.drawerOpen && cliente && (
        <div
          className="mibi-no-print mibi-backdrop-fade fixed inset-0 z-50 bg-[#1B1718]/25 flex justify-end"
          onClick={() => cart.closeDrawer()}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Bolsa mayorista"
            className="mibi-drawer-slide ml-auto w-full max-w-[460px] h-full bg-[#FFFDFE] border-l border-[#E9C1D3] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera */}
            <div className="px-6 py-4 border-b border-[#E9C1D3] flex items-center justify-between bg-[#FCEBF2]">
              <h2 className="mibi-display text-[20px] font-medium text-[#1B1718] mibi-tabular">
                Bolsa ({summary.totalUnidades}{' '}
                {summary.totalUnidades === 1 ? 'unidad' : 'unidades'})
              </h2>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => cart.closeDrawer()}
                className="rounded-full px-3 py-1 text-[12px] font-semibold text-[#1B1718] hover:bg-[#F9D5E4] transition-colors"
              >
                Cerrar
              </button>
            </div>

            {/* Cuerpo scrolleable */}
            <div className="flex-1 overflow-y-auto px-6">
              {validacion && validacion.ajustesStock.length > 0 && (
                <div className="my-4 p-4 rounded-[12px] bg-[#FDF5F5] border border-[#F2DCE6] text-[12px] text-[#1B1718] space-y-2">
                  <p className="font-semibold">Disponibilidad actualizada en depósito:</p>
                  <ul className="space-y-0.5 text-[#4E4348] mibi-tabular">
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
                    className="text-[12px] font-semibold text-[#1B1718] underline underline-offset-4"
                  >
                    Ajustar al stock disponible
                  </button>
                </div>
              )}

              {groupedItems.length === 0 ? (
                <div className="py-20 text-center space-y-3">
                  <p className="text-[14px] font-normal text-[#4E4348]">Tu bolsa está vacía.</p>
                  <button
                    type="button"
                    onClick={() => cart.closeDrawer()}
                    className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-5 py-2 text-[12px] font-semibold text-[#1B1718] transition-colors"
                  >
                    Explorar colección
                  </button>
                </div>
              ) : (
                <>
                  <div className="divide-y divide-[#F2DCE6]">
                    {groupedItems.map((group) => (
                      <div key={group.idGrupo} className="py-5 flex gap-4">
                        <div className="w-[56px] h-[70px] rounded-[12px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                          {group.img ? (
                            <img
                              src={group.img}
                              alt={group.nombre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="mibi-display text-[13px] text-[#76686F]">Mibi</span>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="flex items-baseline justify-between gap-3">
                            {group.slug ? (
                              <Link
                                href={`/tienda/producto/${group.slug}`}
                                onClick={() => cart.closeDrawer()}
                                className="text-[14px] font-semibold text-[#1B1718] truncate hover:underline underline-offset-4"
                              >
                                {group.nombre}
                              </Link>
                            ) : (
                              <span className="text-[14px] font-semibold text-[#1B1718] truncate">
                                {group.nombre}
                              </span>
                            )}
                            <span className="text-[14px] font-semibold text-[#1B1718] mibi-tabular shrink-0">
                              {formatARS(group.subtotalNeto)}
                            </span>
                          </div>

                          <p className="text-[12px] text-[#76686F] mibi-tabular mt-0.5">
                            {formatARS(group.precioUnitarioNeto)} c/u
                          </p>

                          <div className="mt-3 space-y-2">
                            {group.lineas.map((ln) => (
                              <div
                                key={ln.codigo}
                                className="flex items-center justify-between text-[12px]"
                              >
                                <span className="text-[#4E4348] mibi-tabular">
                                  {ln.etiqueta} · {ln.codigo}
                                </span>

                                <div className="flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => cart.setQty(ln.codigo, ln.cantidad - 1)}
                                    aria-label={`Restar ${ln.etiqueta}`}
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2]"
                                  >
                                    −
                                  </button>
                                  <span className="w-7 text-center text-[12px] font-semibold text-[#1B1718] mibi-tabular">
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
                                    className="w-7 h-7 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2] disabled:text-[#9B8E94]"
                                  >
                                    +
                                  </button>
                                </div>
                              </div>
                            ))}
                          </div>

                          <div className="mt-3 flex items-center gap-4 text-[12px] text-[#76686F]">
                            <button
                              type="button"
                              onClick={() => handleDuplicateGroupCurve(group)}
                              aria-label={`Duplicar curva ${group.nombre}`}
                              className="hover:text-[#1B1718] font-medium underline underline-offset-4"
                            >
                              ×2 curva
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveGroup(group)}
                              aria-label={`Quitar ${group.nombre}`}
                              className="hover:text-[#1B1718] font-medium underline underline-offset-4"
                            >
                              Quitar
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="py-5 border-t border-[#F2DCE6] space-y-4">
                    <div>
                      <label
                        htmlFor="mibi-cart-obs"
                        className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                      >
                        Observaciones del pedido
                      </label>
                      <textarea
                        id="mibi-cart-obs"
                        rows={2}
                        value={cart.observaciones}
                        onChange={(e) => cart.setObservaciones(e.target.value)}
                        placeholder="Indicaciones para armado o transporte..."
                        className="w-full px-3 py-2 rounded-[10px] bg-[#FFF4F8]/60 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none resize-none"
                      />
                    </div>

                    <div className="text-[12px]">
                      {!confirmClearOpen ? (
                        <button
                          type="button"
                          onClick={() => setConfirmClearOpen(true)}
                          className="text-[#76686F] hover:text-[#1B1718] underline underline-offset-4"
                        >
                          Vaciar bolsa
                        </button>
                      ) : (
                        <div className="flex items-center gap-2 text-[#1B1718]">
                          <span>¿Vaciar toda la bolsa?</span>
                          <button
                            type="button"
                            onClick={() => {
                              cart.clearCart();
                              setConfirmClearOpen(false);
                            }}
                            className="text-[#991B1B] font-semibold underline underline-offset-4"
                          >
                            Sí, vaciar
                          </button>
                          <span aria-hidden="true">·</span>
                          <button
                            type="button"
                            onClick={() => setConfirmClearOpen(false)}
                            className="text-[#4E4348] underline underline-offset-4"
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
              <div className="px-6 py-5 border-t border-[#E9C1D3] bg-[#FFF4F8]">
                <p
                  className={`text-[12px] font-medium mibi-tabular mb-3 ${
                    cumpleCompraMinima ? 'text-[#14532D]' : 'text-[#4E4348]'
                  }`}
                >
                  {cumpleCompraMinima
                    ? 'Compra mínima alcanzada'
                    : !cumpleMinimoMonto
                      ? `Compra mínima: faltan ${formatARS(faltanteMinimo)} neto`
                      : `Compra mínima: faltan ${faltanteUnidades} unidades`}
                </p>

                <div className="space-y-1.5 text-[13px] font-normal mibi-tabular text-[#4E4348]">
                  <div className="flex justify-between">
                    <span>Subtotal neto</span>
                    <span className="text-[#1B1718]">{formatARS(summary.subtotalNeto)}</span>
                  </div>
                  {summary.descuentoPorc > 0 && (
                    <div className="flex justify-between text-[#14532D] font-medium">
                      <span>Bonificación (-{summary.descuentoPorc}%)</span>
                      <span>-{formatARS(summary.montoDescuento)}</span>
                    </div>
                  )}
                  <div className="flex justify-between">
                    <span>Base imponible</span>
                    <span className="text-[#1B1718]">{formatARS(summary.baseImponible)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>IVA 21%</span>
                    <span className="text-[#1B1718]">{formatARS(summary.iva21)}</span>
                  </div>
                  <div className="pt-2.5 mt-2 border-t border-[#E9C1D3] flex justify-between text-[15px] font-semibold text-[#1B1718]">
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
                    className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                      metodoPago === 'QR_MODO'
                        ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                        : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                    }`}
                  >
                    QR / MODO
                  </button>
                  <button
                    type="button"
                    onClick={() => setMetodoPago('TARJETA')}
                    className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                      metodoPago === 'TARJETA'
                        ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                        : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                    }`}
                  >
                    Tarjeta
                  </button>
                  {cliente.permiteCuentaCorriente && (
                    <button
                      type="button"
                      onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                      className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                        metodoPago === 'CUENTA_CORRIENTE'
                          ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                          : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                      }`}
                    >
                      Cta. cte.
                    </button>
                  )}
                </div>

                {tramosQrEstimados > 1 && (
                  <p className="mt-2 text-[11px] text-[#76686F] mibi-tabular">
                    Se abonará en {tramosQrEstimados} tramos QR sucesivos en la pantalla de pago.
                  </p>
                )}

                {checkoutError && (
                  <p className="mt-2 rounded-[10px] text-[12px] text-[#991B1B] bg-[#FDF5F5] border border-[#F2DCE6] px-3 py-2">
                    {checkoutError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleConfirmarPedido}
                  disabled={submittingCheckout || !cumpleCompraMinima}
                  className="mibi-btn-pink-sweep mt-4 w-full h-12 rounded-full text-[14px] tracking-[0.02em]"
                >
                  <span>{submittingCheckout ? 'Procesando...' : 'Confirmar pedido'}</span>
                </button>

                <div className="mt-3 text-center">
                  <Link
                    href="/tienda/pedido-rapido?print=1"
                    onClick={() => cart.closeDrawer()}
                    className="text-[12px] font-medium text-[#4E4348] underline underline-offset-4 hover:text-[#1B1718]"
                  >
                    Imprimir presupuesto
                  </Link>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer Pleno en Rosa Oficial MIBI #F4B6CE */}
      <footer className="mibi-no-print bg-[#F4B6CE] text-[#1B1718]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-14 md:py-16">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12 text-[13px] leading-[1.7] font-normal">
            <div>
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">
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
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">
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
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">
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
                      className="font-semibold underline underline-offset-4 hover:text-[#1B1718]/75"
                    >
                      {signingOut ? 'Cerrando sesión...' : 'Cerrar sesión'}
                    </button>
                  </div>
                </div>
              ) : (
                <p>Acceso exclusivo por enlace comercial.</p>
              )}
            </div>
          </div>

          <div className="mt-12 pt-8 border-t border-[#1B1718]/15 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <img src="/mibi-logo-ink.png" alt="Mibi" className="h-[22px] w-auto block" />
            <p className="text-[12px] text-[#1B1718] mibi-tabular">
              © Mibi · Los diseños más seguros y más lindos · Buenos Aires.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
