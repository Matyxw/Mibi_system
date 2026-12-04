'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { formatARS, fromCents, toCents } from '@/lib/finanzas';
import {
  buildWhatsappCommercialUrl,
  calcularPrecioNetoCliente,
  computeCartSummary,
  filtrarImagenesValidas,
  indexCatalogoByCodigo
} from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO, TiendaConfigRecord } from '@/lib/types';
import { useCart } from './cart-context';
import { CartDrawer, type CartModelGroup } from './cart-drawer';
import { HoverDropdown } from './hover-dropdown';
import { SearchOverlay } from './search-overlay';

interface TiendaShellProps {
  cliente: ClientePublicoDTO | null;
  config: TiendaConfigRecord;
  catalogo: ProductoTiendaDTO[];
  children: React.ReactNode;
}

const getFocusableElements = (container: HTMLElement | null): HTMLElement[] => {
  if (!container) return [];
  const selectors =
    'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  return Array.from(container.querySelectorAll<HTMLElement>(selectors)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
};

export function TiendaShell({ cliente, config, catalogo, children }: TiendaShellProps) {
  const pathname = usePathname();
  const router = useRouter();
  const cart = useCart();

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [navProgressVisible, setNavProgressVisible] = useState(false);
  const [navProgressDone, setNavProgressDone] = useState(false);
  const [bagPulseKey, setBagPulseKey] = useState(0);

  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const searchFocusTimerRef = useRef<number | null>(null);
  const lastActiveBeforeSearchRef = useRef<HTMLElement | null>(null);
  const mobileMenuRef = useRef<HTMLDivElement | null>(null);
  const mobileMenuTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mobileMenuCloseRef = useRef<HTMLButtonElement | null>(null);
  const mobileMenuFocusTimerRef = useRef<number | null>(null);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const drawerCloseBtnRef = useRef<HTMLButtonElement | null>(null);
  const prevUnitsRef = useRef<number | null>(null);
  const navTimerRef = useRef<number | null>(null);
  const navDoneTimerRef = useRef<number | null>(null);
  const navSafetyTimerRef = useRef<number | null>(null);
  const navPendingRef = useRef(false);
  const navVisibleRef = useRef(false);

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const cartQtyMap = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of cart.items) {
      const codeNorm = it.codigo.trim().toUpperCase();
      if (!codeNorm) continue;
      map.set(codeNorm, (map.get(codeNorm) ?? 0) + Math.max(0, Math.trunc(it.cantidad)));
    }
    return map;
  }, [cart.items]);

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, descuentoCliente),
    [cart.items, catalogoIndex, descuentoCliente]
  );

  const closeMobileMenu = useCallback((restoreFocus = true) => {
    setMobileMenuOpen(false);
    if (restoreFocus) {
      window.requestAnimationFrame(() => mobileMenuTriggerRef.current?.focus());
    }
  }, []);

  useEffect(() => {
    if (!cart.hydrated) return;
    const prev = prevUnitsRef.current;
    prevUnitsRef.current = summary.totalUnidades;
    if (prev !== null && summary.totalUnidades > prev) {
      setBagPulseKey((k) => k + 1);
    }
  }, [cart.hydrated, summary.totalUnidades]);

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

  const clearNavTimers = () => {
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (navDoneTimerRef.current !== null) {
      window.clearTimeout(navDoneTimerRef.current);
      navDoneTimerRef.current = null;
    }
    if (navSafetyTimerRef.current !== null) {
      window.clearTimeout(navSafetyTimerRef.current);
      navSafetyTimerRef.current = null;
    }
  };

  useEffect(
    () => () => {
      if (searchFocusTimerRef.current !== null) {
        window.clearTimeout(searchFocusTimerRef.current);
        searchFocusTimerRef.current = null;
      }
      if (mobileMenuFocusTimerRef.current !== null) {
        window.clearTimeout(mobileMenuFocusTimerRef.current);
        mobileMenuFocusTimerRef.current = null;
      }
    },
    []
  );

  useEffect(() => {
    const onDocClick = (ev: MouseEvent) => {
      if (
        ev.defaultPrevented ||
        ev.button !== 0 ||
        ev.metaKey ||
        ev.ctrlKey ||
        ev.shiftKey ||
        ev.altKey
      ) {
        return;
      }
      const target = ev.target as HTMLElement | null;
      const anchor = target?.closest('a[href]') as HTMLAnchorElement | null;
      if (!anchor || anchor.target) return;
      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref.startsWith('/tienda')) return;
      const targetPath = rawHref.split('?')[0]?.split('#')[0] || '';
      if (!targetPath || targetPath === pathname) return;

      clearNavTimers();
      navPendingRef.current = true;
      setNavProgressDone(false);
      navTimerRef.current = window.setTimeout(() => {
        if (!navPendingRef.current) return;
        navVisibleRef.current = true;
        setNavProgressVisible(true);
        navSafetyTimerRef.current = window.setTimeout(() => {
          navPendingRef.current = false;
          navVisibleRef.current = false;
          setNavProgressVisible(false);
          setNavProgressDone(false);
        }, 4000);
      }, 100);
    };

    document.addEventListener('click', onDocClick);
    return () => {
      document.removeEventListener('click', onDocClick);
      clearNavTimers();
    };
  }, [pathname]);

  useEffect(() => {
    if (!navPendingRef.current && !navVisibleRef.current) return;
    navPendingRef.current = false;
    if (navTimerRef.current !== null) {
      window.clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (navSafetyTimerRef.current !== null) {
      window.clearTimeout(navSafetyTimerRef.current);
      navSafetyTimerRef.current = null;
    }
    setNavProgressDone(true);
    if (navDoneTimerRef.current !== null) {
      window.clearTimeout(navDoneTimerRef.current);
    }
    navDoneTimerRef.current = window.setTimeout(() => {
      navVisibleRef.current = false;
      setNavProgressVisible(false);
      setNavProgressDone(false);
      navDoneTimerRef.current = null;
    }, 220);
  }, [pathname]);

  const openSearchOverlay = () => {
    lastActiveBeforeSearchRef.current = document.activeElement as HTMLElement | null;
    setSearchOpen(true);
    if (searchFocusTimerRef.current !== null) {
      window.clearTimeout(searchFocusTimerRef.current);
    }
    searchFocusTimerRef.current = window.setTimeout(() => {
      searchFocusTimerRef.current = null;
      searchInputRef.current?.focus();
    }, 20);
  };

  const closeSearchOverlay = (restoreFocus = true) => {
    setSearchOpen(false);
    if (restoreFocus) {
      const trigger = lastActiveBeforeSearchRef.current;
      window.requestAnimationFrame(() => trigger?.focus());
    }
  };

  const groupedItems = useMemo<CartModelGroup[]>(() => {
    const groupsMap = new Map<string, CartModelGroup>();
    const order: string[] = [];

    for (const item of cart.items) {
      const code = item.codigo.toUpperCase();
      const info = catalogoIndex.get(code);
      const idGrupo = info?.producto.idGrupo ?? code;
      const unitNeto = calcularPrecioNetoCliente(info?.producto.precioNeto ?? 0, descuentoCliente);
      const disponible = info?.disponible ?? 0;

      let group = groupsMap.get(idGrupo);
      if (!group) {
        const imgUrl = info ? filtrarImagenesValidas(info.producto.imagenes)[0]?.url : undefined;
        group = {
          idGrupo,
          nombre: info?.producto.nombre ?? `Artículo ${code}`,
          rubro: info?.producto.rubro ?? '',
          slug: info?.producto.slug ?? '',
          img: imgUrl,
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

      if (
        ev.key === '/' &&
        !isInput &&
        cliente &&
        !searchOpen &&
        !cart.drawerOpen &&
        !mobileMenuOpen
      ) {
        ev.preventDefault();
        openSearchOverlay();
        return;
      }

      if (ev.key === 'Escape') {
        if (searchOpen) {
          closeSearchOverlay(true);
        } else if (mobileMenuOpen) {
          closeMobileMenu(true);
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
  }, [cliente, searchOpen, cart, mobileMenuOpen, closeMobileMenu]);

  useEffect(() => {
    if (!mobileMenuOpen) return;
    if (mobileMenuFocusTimerRef.current !== null) {
      window.clearTimeout(mobileMenuFocusTimerRef.current);
    }
    mobileMenuFocusTimerRef.current = window.setTimeout(() => {
      mobileMenuFocusTimerRef.current = null;
      mobileMenuCloseRef.current?.focus();
    }, 20);
    return () => {
      if (mobileMenuFocusTimerRef.current !== null) {
        window.clearTimeout(mobileMenuFocusTimerRef.current);
        mobileMenuFocusTimerRef.current = null;
      }
    };
  }, [mobileMenuOpen]);

  const handleSignOut = async () => {
    if (signingOut) return;
    setSigningOut(true);
    try {
      await fetch('/api/tienda/auth/logout', { method: 'POST', credentials: 'same-origin' });
    } catch {
      // Incluso ante error de red local, limpiar bolsa y salir a login
    } finally {
      cart.clearCart();
      setSigningOut(false);
      router.push('/tienda/ingresar');
      router.refresh();
    }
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

      {/* Cabecera fina: tira 3px #F4B6CE + nav 57px (total 60px exactos) */}
      <header className="mibi-no-print sticky top-0 z-40 h-[60px] bg-[#FFFDFE] border-b border-[#F2DCE6]">
        <div className="h-[3px] w-full bg-[#F4B6CE]" aria-hidden="true" />
        <div className="max-w-[1440px] mx-auto w-full h-[57px] px-4 sm:px-6 lg:px-10 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center">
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
                  ref={mobileMenuTriggerRef}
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

          {/* Columna central */}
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
                      if (searchOpen) closeSearchOverlay(true);
                      else openSearchOverlay();
                    }}
                    className="text-[#4E4348] hover:text-[#1B1718] transition-colors duration-200"
                  >
                    {searchOpen ? 'Cerrar' : 'Buscar'}
                  </button>

                  <HoverDropdown
                    variant="inline"
                    align="right"
                    ariaLabel="Menú de cuenta mayorista"
                    triggerLabel={`${cliente.nombreFantasia}${descuentoCliente > 0 ? ` · -${descuentoCliente}%` : ''}`}
                    panelWidthClass="min-w-[230px]"
                    items={[
                      {
                        type: 'info',
                        key: 'cuenta',
                        label: cliente.razonSocial,
                        badge: descuentoCliente > 0 ? `-${descuentoCliente}%` : undefined
                      },
                      {
                        type: 'link',
                        key: 'pedidos',
                        label: 'Mis pedidos',
                        href: '/tienda/mi-cuenta'
                      },
                      {
                        type: 'link',
                        key: 'datos',
                        label: 'Datos comerciales',
                        href: '/tienda/mi-cuenta?tab=datos'
                      },
                      {
                        type: 'button',
                        key: 'salir',
                        label: signingOut ? 'Cerrando sesión...' : 'Cerrar sesión',
                        onClick: handleSignOut,
                        disabled: signingOut,
                        danger: true
                      }
                    ]}
                  />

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
                      if (searchOpen) closeSearchOverlay(true);
                      else openSearchOverlay();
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
          onClick={() => closeMobileMenu(true)}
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
                  onClick={() => closeMobileMenu(true)}
                  className="text-[13px] font-medium text-[#4E4348] hover:text-[#1B1718]"
                >
                  Cerrar
                </button>
              </div>

              <nav aria-label="Menú móvil" className="mt-2 divide-y divide-[#F2DCE6]">
                <Link
                  href="/tienda"
                  prefetch={true}
                  onClick={() => closeMobileMenu(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Colección
                </Link>
                <Link
                  href="/tienda/pedido-rapido"
                  prefetch={true}
                  onClick={() => closeMobileMenu(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Pedido rápido
                </Link>
                <Link
                  href="/tienda/mi-cuenta"
                  prefetch={true}
                  onClick={() => closeMobileMenu(false)}
                  className="py-4 text-[15px] font-medium text-[#1B1718] block"
                >
                  Mis pedidos
                </Link>
                <Link
                  href="/tienda/mi-cuenta?tab=datos"
                  onClick={() => closeMobileMenu(false)}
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

      {cliente && (
        <SearchOverlay
          open={searchOpen}
          catalogo={catalogo}
          descuentoCliente={descuentoCliente}
          cartQtyMap={cartQtyMap}
          inputRef={searchInputRef}
          onClose={() => closeSearchOverlay(true)}
          onAddMany={cart.addMany}
        />
      )}

      <main className="flex-1 bg-[#FFFDFE]">{children}</main>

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

      <CartDrawer
        open={cart.drawerOpen}
        cliente={cliente}
        config={config}
        summary={summary}
        groupedItems={groupedItems}
        drawerRef={drawerRef}
        closeBtnRef={drawerCloseBtnRef}
      />

      {/* Footer Pleno en Rosa Oficial MIBI #F4B6CE */}
      <footer className="mibi-no-print bg-[#F4B6CE] text-[#1B1718]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-10 py-14 md:py-16">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-10 md:gap-12 text-[13px] leading-[1.7] font-normal">
            <div>
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">Portal mayorista</p>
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
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">Contacto comercial</p>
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
              <p className="text-[12px] font-semibold text-[#1B1718] mb-3">Tu cuenta</p>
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
