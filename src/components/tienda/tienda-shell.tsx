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
  Printer,
  Search,
  ShoppingBag,
  Trash2,
  X
} from 'lucide-react';
import { formatARS, formatARSCompacto, fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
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

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const descuentoCliente = cliente?.descuentoPorc ?? 0;

  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, descuentoCliente),
    [cart.items, catalogoIndex, descuentoCliente]
  );

  // Agrupación inteligente de Order Sheet por modelo (idGrupo)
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

  const handleAddQuickCurveFromSearch = (
    ev: React.MouseEvent<HTMLButtonElement>,
    prod: ProductoTiendaDTO
  ) => {
    ev.preventDefault();
    ev.stopPropagation();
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

  const minMontoPct = useMemo(() => {
    if (config.compraMinimaMontoNeto <= 0) return 100;
    return Math.min(100, Math.round((summary.baseImponible / config.compraMinimaMontoNeto) * 100));
  }, [summary.baseImponible, config.compraMinimaMontoNeto]);

  const faltanteMinimo = Math.max(0, config.compraMinimaMontoNeto - summary.baseImponible);
  const faltanteUnidades = Math.max(0, config.compraMinimaUnidades - summary.totalUnidades);
  const cumpleMinimoMonto =
    config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto;
  const cumpleMinimoUnidades =
    config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades;
  const cumpleMoqCompleto = cumpleMinimoMonto && cumpleMinimoUnidades;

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
      label: 'Line Sheet',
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

  const showGlobalPrintBudget = pathname !== '/tienda/pedido-rapido' && groupedItems.length > 0;

  return (
    <div className="min-h-screen flex flex-col bg-white text-[#111113]">
      {/* Franja fija superior de Showroom (28px, cero marquee) */}
      <div className="mibi-no-print h-[28px] bg-[#F4B6CE] text-[#111113] border-b border-[#F0D4E0]">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-full flex items-center justify-between gap-4 sr-mono text-[11px] uppercase tracking-[0.06em]">
          <span className="truncate font-medium">
            SHOWROOM MAYORISTA PRIVADO · TEMPORADA 26/27 · BELGRANO, CABA
          </span>
          <span className="hidden sm:inline shrink-0 font-semibold">
            {cliente
              ? descuentoCliente > 0
                ? `BONIFICACIÓN -${descuentoCliente}% · FACTURA A`
                : 'LISTA MAYORISTA NETA · FACTURA A'
              : 'ACCESO PRIVADO POR INVITACIÓN'}
          </span>
        </div>
      </div>

      {/* Header Arquitectónico + Live MOQ Telemetry Rail */}
      <header className="mibi-no-print sticky top-0 z-30 bg-white/[0.92] backdrop-blur-md border-b border-[#EAE7E3]">
        <div
          className={`max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-3 transition-[height] duration-300 ${
            scrolled ? 'h-14' : 'h-16'
          }`}
        >
          <div className="flex items-center gap-6 min-w-0">
            <Link
              href={cliente ? '/tienda' : '/tienda/ingresar'}
              className="flex items-center gap-2.5 shrink-0 focus:outline-none group"
            >
              <img
                src="/mibi-logo-pink.png"
                alt="MIBI Kids"
                className="h-6 sm:h-7 w-auto object-contain transition-transform duration-200 group-hover:scale-[1.03]"
              />
              <span className="hidden sm:inline-block sr-mono text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 border border-[#EAE7E3] bg-[#FDF2F7] text-[#111113] rounded-[3px]">
                B2B
              </span>
            </Link>

            {cliente && (
              <nav aria-label="Navegación principal" className="hidden md:flex items-center gap-6 h-full">
                {navLinks.map((item) => (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`relative py-2 text-[13px] font-medium transition-colors ${
                      item.active ? 'text-[#111113] font-semibold' : 'text-[#46464D] hover:text-[#111113]'
                    }`}
                  >
                    {item.label}
                    {item.active && (
                      <span
                        aria-hidden="true"
                        className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F4B6CE]"
                      />
                    )}
                  </Link>
                ))}
              </nav>
            )}
          </div>

          {cliente ? (
            <div className="flex items-center gap-2 sm:gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSearchOpen(true);
                  window.setTimeout(() => searchInputRef.current?.focus(), 20);
                }}
                aria-label="Buscar código o prenda"
                className="h-9 px-3 border border-[#EAE7E3] bg-[#FBF9F7] hover:border-[#111113] text-[#111113] rounded-[3px] flex items-center gap-2 text-[12px] font-medium transition-colors"
              >
                <Search className="w-3.5 h-3.5 text-[#46464D]" />
                <span className="hidden sm:inline">Buscar código o prenda</span>
                <kbd className="hidden lg:inline-block sr-mono px-1.5 py-0.5 text-[10px] border border-[#EAE7E3] bg-white text-[#6E6E77] rounded-[3px]">
                  ⌘K
                </kbd>
              </button>

              <Link
                href="/tienda/mi-cuenta"
                className="hidden sm:flex h-9 px-3 border border-[#EAE7E3] bg-white hover:border-[#111113] rounded-[3px] items-center gap-2 text-[12px] text-[#111113] max-w-[200px] transition-colors"
                title={cliente.razonSocial}
              >
                <span className="truncate font-semibold">{cliente.nombreFantasia}</span>
                {descuentoCliente > 0 && (
                  <span className="sr-mono shrink-0 bg-[#F4B6CE] text-[#111113] px-1.5 py-0.5 text-[10px] font-semibold rounded-[3px]">
                    -{descuentoCliente}%
                  </span>
                )}
              </Link>

              <button
                type="button"
                onClick={(e) => cart.openDrawer(e.currentTarget)}
                aria-label="Abrir Order Sheet de compra mayorista"
                className="h-9 pl-3 pr-1.5 bg-[#111113] hover:bg-[#27272B] text-white rounded-[3px] flex items-center gap-2 text-[12px] font-semibold transition-colors"
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Order Sheet</span>
                <span className="sr-mono bg-[#F4B6CE] text-[#111113] px-2 py-0.5 text-[11px] font-semibold rounded-[3px]">
                  {cart.hydrated ? summary.totalUnidades : 0} u. ·{' '}
                  {formatARSCompacto(cart.hydrated ? summary.baseImponible : 0)}
                </span>
              </button>

              <button
                type="button"
                onClick={handleSignOut}
                disabled={signingOut}
                aria-label="Cerrar sesión"
                title="Cerrar sesión"
                className="h-9 w-9 border border-[#EAE7E3] hover:border-[#111113] bg-white rounded-[3px] inline-flex items-center justify-center text-[#46464D] hover:text-[#111113] transition-colors"
              >
                <LogOut className="w-3.5 h-3.5" />
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-3">
              <span className="hidden sm:inline sr-eyebrow text-[#46464D]">
                Portal Exclusivo Mayorista
              </span>
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="px-3.5 py-1.5 rounded-[3px] border border-[#111113] bg-white hover:bg-[#FDF2F7] text-[12px] font-semibold text-[#111113] transition-colors"
              >
                Asesoramiento comercial
              </a>
            </div>
          )}
        </div>

        {/* Navegación móvil */}
        {cliente && (
          <div className="md:hidden bg-white px-4 h-10 flex items-center justify-between gap-2 overflow-x-auto border-t border-[#EAE7E3]">
            <div className="flex items-center gap-4">
              {navLinks.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`relative py-2 text-[12px] whitespace-nowrap font-semibold ${
                    item.active ? 'text-[#111113]' : 'text-[#46464D]'
                  }`}
                >
                  {item.label}
                  {item.active && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F4B6CE]"
                    />
                  )}
                </Link>
              ))}
            </div>
            {descuentoCliente > 0 && (
              <span className="sr-mono shrink-0 bg-[#F4B6CE] text-[#111113] px-2 py-0.5 text-[10px] font-semibold rounded-[3px]">
                -{descuentoCliente}%
              </span>
            )}
          </div>
        )}

        {/* Signature Detail #1: Live MOQ Telemetry Rail (2px) */}
        {cliente && (
          <>
            <div
              role="progressbar"
              aria-label="Progreso de compra mínima mayorista"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={cart.hydrated ? minMontoPct : 0}
              className="w-full h-[2px] bg-[#EAE7E3] overflow-hidden"
            >
              <div
                className={`h-full transition-[width,background-color] duration-500 ease-out ${
                  cumpleMoqCompleto ? 'bg-[#14532D]' : 'bg-[#F4B6CE]'
                }`}
                style={{ width: `${cart.hydrated ? minMontoPct : 0}%` }}
              />
            </div>

            {cart.hydrated && summary.totalUnidades > 0 && (
              <button
                type="button"
                onClick={(e) => cart.openDrawer(e.currentTarget)}
                className={`w-full border-t border-[#EAE7E3] text-left transition-colors ${
                  cumpleMoqCompleto
                    ? 'bg-[#ECFDF5] hover:bg-[#ECFDF5]'
                    : 'bg-[#FDF2F7] hover:bg-[#F4B6CE]/25'
                }`}
              >
                <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-7 flex items-center justify-between gap-4 sr-mono text-[11px]">
                  <span
                    className={`truncate font-medium ${
                      cumpleMoqCompleto ? 'text-[#14532D]' : 'text-[#111113]'
                    }`}
                  >
                    {cumpleMoqCompleto
                      ? `MOQ cumplido · ${summary.totalUnidades} u. · ${formatARS(summary.baseImponible)} netos`
                      : `MOQ ${minMontoPct}% · Faltan ${formatARS(faltanteMinimo)} neto${
                          faltanteUnidades > 0 ? ` (${faltanteUnidades} u.)` : ''
                        }`}
                  </span>
                  <span className="shrink-0 font-semibold text-[#111113] inline-flex items-center gap-1">
                    <span>Ver Order Sheet</span>
                    <ArrowRight className="w-3 h-3" />
                  </span>
                </div>
              </button>
            )}
          </>
        )}
      </header>

      {/* Command Bar (/ o ⌘K) */}
      {searchOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#111113]/35 backdrop-blur-[2px] flex items-start justify-center pt-14 px-4"
          onClick={() => setSearchOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Command Bar mayorista"
            className="sr-zoom-fade w-full max-w-[700px] bg-white border border-[#111113] rounded-[4px] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center border-b border-[#EAE7E3] bg-[#FBF9F7] px-4">
              <Search className="w-4 h-4 text-[#111113] shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                onKeyDown={handleSearchKeyDown}
                placeholder="Buscar código exacto (ej. 6504), prenda, rubro o talle..."
                className="w-full h-12 px-3 bg-transparent text-[13px] text-[#111113] placeholder:text-[#6E6E77] focus:outline-none"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                aria-label="Cerrar buscador"
                className="p-1.5 rounded-[3px] text-[#46464D] hover:text-[#111113] hover:bg-[#FDF2F7] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="max-h-[420px] overflow-y-auto divide-y divide-[#EAE7E3]">
              {searchResults.length === 0 ? (
                <div className="px-4 py-10 text-center text-[13px] text-[#6E6E77]">
                  No encontramos prendas para &ldquo;{searchQuery}&rdquo;.
                </div>
              ) : (
                searchResults.map((prod, idx) => {
                  const variantesActivas = prod.variantes.filter((v) => v.activo);
                  const stockTotal = variantesActivas.reduce(
                    (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
                    0
                  );
                  const active = idx === searchActiveIdx;
                  const netCliente = calcularNetoBonificado(prod.precioNeto, descuentoCliente);
                  return (
                    <div
                      key={prod.idGrupo}
                      className={`flex items-center justify-between gap-3 px-4 py-2.5 transition-colors ${
                        active ? 'bg-[#FDF2F7]' : 'hover:bg-[#FBF9F7]'
                      }`}
                    >
                      <Link
                        href={`/tienda/producto/${prod.slug}`}
                        onClick={() => {
                          setSearchOpen(false);
                          setSearchQuery('');
                        }}
                        className="flex items-center gap-3 min-w-0 flex-1"
                      >
                        <div className="w-10 h-12 bg-[#FBF9F7] border border-[#EAE7E3] rounded-[3px] shrink-0 overflow-hidden flex items-center justify-center">
                          {prod.imagenes[0]?.url ? (
                            <img
                              src={prod.imagenes[0].url}
                              alt={prod.nombre}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="sr-mono text-[10px] text-[#6E6E77]">
                              {prod.idGrupo}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0">
                          <p className="sr-mono text-[10px] uppercase tracking-[0.06em] text-[#6E6E77]">
                            {labelRubro(prod.rubro)} · {prod.idGrupo}
                          </p>
                          <p className="text-[13px] font-medium text-[#111113] truncate">
                            {prod.nombre}
                          </p>
                          <p className="sr-mono text-[11px] text-[#46464D]">
                            {stockTotal > 0 ? `${stockTotal} u. en stock` : 'Agotado'} ·{' '}
                            {formatARS(netCliente)} neto
                          </p>
                        </div>
                      </Link>

                      <button
                        type="button"
                        disabled={stockTotal <= 0}
                        onClick={(ev) => handleAddQuickCurveFromSearch(ev, prod)}
                        className="shrink-0 h-8 px-2.5 rounded-[3px] bg-[#F4B6CE] hover:bg-[#ECA2BF] disabled:bg-[#EAE7E3] disabled:text-[#6E6E77] text-[#111113] sr-mono text-[11px] font-semibold transition-colors"
                      >
                        + Curva
                      </button>
                    </div>
                  );
                })
              )}
            </div>

            <div className="px-4 py-2 bg-[#FBF9F7] border-t border-[#EAE7E3] flex items-center justify-between sr-mono text-[10px] text-[#6E6E77]">
              <span>↑↓ navegar · Enter abrir ficha · + Curva suma sin salir</span>
              <span>ESC cerrar</span>
            </div>
          </div>
        </div>
      )}

      {/* Contenido principal */}
      <main className="flex-1 bg-white">{children}</main>

      {/* Micro-aviso flotante discreto en esquina inferior */}
      {cart.floatingNotice && cliente && !cart.drawerOpen && (
        <div className="mibi-no-print fixed bottom-5 right-5 z-40">
          <button
            key={cart.floatingNotice.key}
            type="button"
            onClick={() => {
              cart.dismissFloatingNotice();
              cart.openDrawer();
            }}
            className="sr-toast-in flex items-center gap-2.5 pl-3 pr-4 py-2.5 rounded-[3px] bg-[#111113] text-white border border-[#111113] text-[12px] font-semibold hover:bg-[#27272B] transition-colors"
          >
            <span className="w-5 h-5 rounded-[3px] bg-[#F4B6CE] text-[#111113] inline-flex items-center justify-center">
              <Check className="w-3 h-3" />
            </span>
            <span className="sr-mono text-[11px]">{cart.floatingNotice.text}</span>
          </button>
        </div>
      )}

      {/* Impresión limpia en papel blanco cuando se imprime presupuesto desde catálogo/drawer */}
      {showGlobalPrintBudget && cliente && (
        <div className="mibi-print-only max-w-[900px] mx-auto p-6 text-black bg-white">
          <div className="border-b border-black pb-4 mb-4 flex justify-between items-start">
            <div>
              <h2 className="text-[18px] font-bold">Presupuesto Mayorista · MIBI Kids</h2>
              <p className="text-[12px]">
                Comercio: {cliente.razonSocial} ({cliente.nombreFantasia}) · CUIT {cliente.cuit}
              </p>
            </div>
            <div className="text-right text-[12px] sr-mono">
              <p>Unidades: {summary.totalUnidades}</p>
              <p>Total c/ IVA: {formatARS(summary.totalFacturado)}</p>
            </div>
          </div>
          <table className="w-full text-left border-collapse text-[12px]">
            <thead>
              <tr className="border-b border-black">
                <th className="py-2">Cód.</th>
                <th className="py-2">Artículo</th>
                <th className="py-2">Desglose</th>
                <th className="py-2 text-right">Unid.</th>
                <th className="py-2 text-right">Subtotal neto</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-300">
              {groupedItems.map((g) => (
                <tr key={g.idGrupo}>
                  <td className="py-2 sr-mono">{g.idGrupo}</td>
                  <td className="py-2">{g.nombre}</td>
                  <td className="py-2 sr-mono">
                    {g.lineas.map((l) => `${l.etiqueta}:${l.cantidad}`).join(' · ')}
                  </td>
                  <td className="py-2 text-right sr-mono">{g.totalUnidades}</td>
                  <td className="py-2 text-right sr-mono">{formatARS(g.subtotalNeto)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="mt-4 pt-3 border-t border-black text-right text-[12px] sr-mono space-y-1">
            <p>Subtotal neto: {formatARS(summary.subtotalNeto)}</p>
            {summary.descuentoPorc > 0 && (
              <p>Bonificación (-{summary.descuentoPorc}%): -{formatARS(summary.montoDescuento)}</p>
            )}
            <p>Base imponible: {formatARS(summary.baseImponible)}</p>
            <p>IVA 21%: {formatARS(summary.iva21)}</p>
            <p className="text-[14px] font-bold">Total Final (Factura A): {formatARS(summary.totalFacturado)}</p>
          </div>
        </div>
      )}

      {/* Order Sheet Drawer Agrupado por Modelo */}
      {cart.drawerOpen && cliente && (
        <div
          className="mibi-no-print fixed inset-0 z-50 bg-[#111113]/35 backdrop-blur-[2px] flex justify-end"
          onClick={() => cart.closeDrawer()}
        >
          <div
            ref={drawerRef}
            role="dialog"
            aria-modal="true"
            aria-label="Order Sheet Mayorista"
            className="sr-drawer-in w-full max-w-[520px] h-full bg-white border-l border-[#EAE7E3] rounded-none flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Drawer */}
            <div className="px-6 py-4 bg-[#FDF2F7] border-b border-[#EAE7E3] flex items-center justify-between">
              <div>
                <p className="sr-eyebrow text-[#46464D]">Order Sheet · {cliente.nombreFantasia}</p>
                <h2 className="text-[18px] font-semibold text-[#111113] sr-tabular">
                  Hoja de Pedido ({groupedItems.length} modelos · {summary.totalUnidades} u.)
                </h2>
              </div>
              <button
                ref={drawerCloseBtnRef}
                type="button"
                onClick={() => cart.closeDrawer()}
                aria-label="Cerrar Order Sheet"
                className="w-9 h-9 bg-white border border-[#EAE7E3] hover:border-[#111113] rounded-[3px] inline-flex items-center justify-center text-[#111113] transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Telemetría MOQ */}
            <div className="px-6 py-3 bg-[#FBF9F7] border-b border-[#EAE7E3]">
              <div className="flex items-center justify-between sr-mono text-[11px] mb-1.5">
                <span className={cumpleMoqCompleto ? 'text-[#14532D] font-semibold' : 'text-[#111113]'}>
                  {cumpleMoqCompleto
                    ? 'MOQ cumplido · Listo para confirmar'
                    : `MOQ: faltan ${formatARS(faltanteMinimo)} neto${
                        faltanteUnidades > 0 ? ` (${faltanteUnidades} u.)` : ''
                      }`}
                </span>
                <span className="font-semibold text-[#111113]">{minMontoPct}%</span>
              </div>
              <div className="w-full h-1.5 bg-[#EAE7E3] overflow-hidden">
                <div
                  className={`h-full transition-[width,background-color] duration-500 ease-out ${
                    cumpleMoqCompleto ? 'bg-[#14532D]' : 'bg-[#F4B6CE]'
                  }`}
                  style={{ width: `${minMontoPct}%` }}
                />
              </div>
            </div>

            {validacion && validacion.ajustesStock.length > 0 && (
              <div className="mx-6 mt-3 p-3.5 rounded-[4px] border border-[#854D0E]/30 bg-[#FEFCE8] text-[#111113] text-[12px]">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-[#854D0E] shrink-0 mt-0.5" />
                  <div className="flex-1">
                    <p className="font-semibold">Ajuste por disponibilidad real en depósito:</p>
                    <ul className="mt-1 space-y-0.5 sr-mono text-[11px] text-[#46464D]">
                      {validacion.ajustesStock.map((aj) => (
                        <li key={aj.codigo}>
                          {aj.nombreProducto} ({aj.etiqueta}): pedido {aj.solicitado}, disp.{' '}
                          {aj.disponible} u.
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={handleAjustarStock}
                      className="mt-2 px-3 py-1.5 bg-[#111113] text-white sr-mono text-[11px] font-semibold rounded-[3px]"
                    >
                      Ajustar al stock disponible
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Lista agrupada por modelo (idGrupo) */}
            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {groupedItems.length === 0 ? (
                <div className="py-12 px-6 rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] text-center space-y-3">
                  <p className="text-[14px] font-semibold text-[#111113]">
                    Tu Order Sheet está vacío.
                  </p>
                  <p className="text-[12px] text-[#46464D]">
                    Cargá curvas directo desde la Colección o ingresá talles en el modo Line Sheet.
                  </p>
                  <Link
                    href="/tienda/pedido-rapido"
                    onClick={() => cart.closeDrawer()}
                    className="sr-btn-pink inline-flex text-[12px]"
                  >
                    Ir al Line Sheet completo
                  </Link>
                </div>
              ) : (
                groupedItems.map((group) => (
                  <div
                    key={group.idGrupo}
                    className="p-3.5 rounded-[4px] border border-[#EAE7E3] bg-white space-y-2.5"
                  >
                    <div className="flex items-start gap-3">
                      <div className="w-[52px] h-[65px] rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] shrink-0 overflow-hidden flex items-center justify-center">
                        {group.img ? (
                          <img
                            src={group.img}
                            alt={group.nombre}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <span className="sr-mono text-[10px] text-[#6E6E77]">{group.idGrupo}</span>
                        )}
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="sr-mono text-[10px] uppercase tracking-[0.06em] text-[#6E6E77]">
                              {group.rubro ? `${labelRubro(group.rubro)} · ` : ''}
                              {group.idGrupo}
                            </p>
                            <p className="text-[13px] font-medium text-[#111113] truncate">
                              {group.nombre}
                            </p>
                            <p className="sr-mono text-[11px] text-[#46464D]">
                              {formatARS(group.precioUnitarioNeto)} neto c/u
                            </p>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleDuplicateGroupCurve(group)}
                              title="Duplicar curva del modelo respetando stock"
                              aria-label={`Duplicar curva ${group.nombre}`}
                              className="h-7 px-2 rounded-[3px] border border-[#EAE7E3] bg-[#FDF2F7] hover:bg-[#F4B6CE] text-[#111113] sr-mono text-[11px] font-semibold transition-colors"
                            >
                              ×2
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveGroup(group)}
                              aria-label={`Quitar ${group.nombre}`}
                              className="w-7 h-7 rounded-[3px] border border-[#EAE7E3] hover:border-[#B91C1C] text-[#6E6E77] hover:text-[#B91C1C] inline-flex items-center justify-center transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="mt-2 flex items-center justify-between sr-mono text-[11px]">
                          <span className="text-[#46464D]">{group.totalUnidades} u. en línea</span>
                          <span className="font-semibold text-[#111113]">
                            {formatARS(group.subtotalNeto)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Steppers por talle en línea */}
                    <div className="pt-2.5 border-t border-[#EAE7E3] flex flex-wrap gap-2">
                      {group.lineas.map((ln) => (
                        <div
                          key={ln.codigo}
                          className="inline-flex items-center gap-1.5 px-2 py-1 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7]"
                        >
                          <span className="sr-mono text-[11px] font-semibold text-[#111113]">
                            {ln.etiqueta}
                          </span>
                          <span className="sr-mono text-[10px] text-[#6E6E77]">{ln.codigo}</span>
                          <div className="inline-flex items-center border border-[#EAE7E3] bg-white rounded-[3px] overflow-hidden ml-1">
                            <button
                              type="button"
                              onClick={() => cart.setQty(ln.codigo, ln.cantidad - 1)}
                              aria-label={`Restar ${ln.etiqueta}`}
                              className="w-6 h-6 inline-flex items-center justify-center hover:bg-[#FDF2F7] text-[#111113]"
                            >
                              <Minus className="w-2.5 h-2.5" />
                            </button>
                            <span className="sr-mono w-7 text-center text-[11px] font-semibold text-[#111113]">
                              {ln.cantidad}
                            </span>
                            <button
                              type="button"
                              onClick={() =>
                                cart.setQty(
                                  ln.codigo,
                                  ln.disponible > 0
                                    ? Math.min(ln.disponible, ln.cantidad + 1)
                                    : ln.cantidad + 1
                                )
                              }
                              disabled={ln.disponible > 0 && ln.cantidad >= ln.disponible}
                              aria-label={`Sumar ${ln.etiqueta}`}
                              className="w-6 h-6 inline-flex items-center justify-center hover:bg-[#FDF2F7] text-[#111113] disabled:opacity-40"
                            >
                              <Plus className="w-2.5 h-2.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>

            {/* Liquidación & Pago */}
            {cart.items.length > 0 && (
              <div className="bg-[#FBF9F7] border-t border-[#EAE7E3] px-6 py-4 space-y-3">
                <div>
                  <label className="sr-eyebrow text-[#46464D] block mb-1.5">
                    Medio de pago mayorista
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setMetodoPago('QR_MODO')}
                      className={`py-2 px-3 text-[12px] font-semibold rounded-[3px] border text-center transition-colors ${
                        metodoPago === 'QR_MODO'
                          ? 'bg-[#F4B6CE] text-[#111113] border-[#111113]'
                          : 'bg-white text-[#46464D] border-[#EAE7E3] hover:border-[#111113]'
                      }`}
                    >
                      QR / MODO
                    </button>
                    <button
                      type="button"
                      onClick={() => setMetodoPago('TARJETA')}
                      className={`py-2 px-3 text-[12px] font-semibold rounded-[3px] border text-center transition-colors ${
                        metodoPago === 'TARJETA'
                          ? 'bg-[#F4B6CE] text-[#111113] border-[#111113]'
                          : 'bg-white text-[#46464D] border-[#EAE7E3] hover:border-[#111113]'
                      }`}
                    >
                      Tarjeta 1 pago
                    </button>
                    {cliente.permiteCuentaCorriente && (
                      <button
                        type="button"
                        onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                        className={`col-span-2 py-2 px-3 text-[12px] font-semibold rounded-[3px] border flex items-center justify-between transition-colors ${
                          metodoPago === 'CUENTA_CORRIENTE'
                            ? 'bg-[#F4B6CE] text-[#111113] border-[#111113]'
                            : 'bg-white text-[#46464D] border-[#EAE7E3] hover:border-[#111113]'
                        }`}
                      >
                        <span>Cuenta Corriente habilitada</span>
                        {metodoPago === 'CUENTA_CORRIENTE' && <Check className="w-3.5 h-3.5" />}
                      </button>
                    )}
                  </div>
                </div>

                {tramosQrEstimados > 1 && (
                  <p className="sr-mono text-[11px] px-3 py-2 rounded-[3px] border border-[#F0D4E0] bg-[#FDF2F7] text-[#111113]">
                    Pago dividido automáticamente en {tramosQrEstimados} tramos QR
                  </p>
                )}

                <div>
                  <input
                    type="text"
                    value={cart.observaciones}
                    onChange={(e) => cart.setObservaciones(e.target.value)}
                    placeholder="Nota para depósito o expreso (opcional)..."
                    className="sr-input h-9 min-h-[36px] py-1.5 text-[12px]"
                  />
                </div>

                <div className="space-y-1 sr-mono text-[12px] pt-1">
                  <div className="flex justify-between text-[#46464D]">
                    <span>Subtotal neto</span>
                    <span>{formatARS(summary.subtotalNeto)}</span>
                  </div>
                  {summary.descuentoPorc > 0 && (
                    <div className="flex justify-between text-[#14532D] font-semibold">
                      <span>Bonificación (-{summary.descuentoPorc}%)</span>
                      <span>-{formatARS(summary.montoDescuento)}</span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#46464D]">
                    <span>Base imponible</span>
                    <span>{formatARS(summary.baseImponible)}</span>
                  </div>
                  <div className="flex justify-between text-[#46464D]">
                    <span>IVA (21%)</span>
                    <span>{formatARS(summary.iva21)}</span>
                  </div>
                  <div className="flex justify-between text-[15px] font-semibold text-[#111113] pt-1.5 border-t border-[#EAE7E3]">
                    <span>Total Final (Factura A)</span>
                    <span>{formatARS(summary.totalFacturado)}</span>
                  </div>
                </div>

                {checkoutError && (
                  <p className="text-[12px] text-[#991B1B] bg-[#FEE2E2] border border-[#FECACA] rounded-[3px] px-3 py-2">
                    {checkoutError}
                  </p>
                )}

                <div className="space-y-2">
                  <button
                    type="button"
                    onClick={handleConfirmarPedido}
                    disabled={submittingCheckout || !cumpleMoqCompleto}
                    className="sr-btn-ink w-full"
                  >
                    <span>
                      {submittingCheckout
                        ? 'Generando pedido...'
                        : `Confirmar pedido y pagar (${summary.totalUnidades} u.)`}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <button
                      type="button"
                      onClick={() => window.print()}
                      className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#111113] hover:underline underline-offset-4"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Imprimir presupuesto</span>
                    </button>

                    {!confirmClearOpen ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(true)}
                        className="text-[11px] font-medium text-[#6E6E77] hover:text-[#111113] underline underline-offset-2"
                      >
                        Vaciar hoja
                      </button>
                    ) : (
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="text-[#46464D]">¿Vaciar?</span>
                        <button
                          type="button"
                          onClick={() => {
                            cart.clearCart();
                            setConfirmClearOpen(false);
                          }}
                          className="font-semibold text-[#991B1B] underline"
                        >
                          Sí, vaciar
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearOpen(false)}
                          className="text-[#46464D]"
                        >
                          No
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Footer de Autoridad color-block MIBI (#F4B6CE + #111113 AAA 11.2:1) */}
      <footer className="mibi-no-print mt-16 bg-[#F4B6CE] text-[#111113] border-t border-[#111113]/15">
        <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-8">
          <div className="space-y-3">
            <img src="/mibi-logo-ink.png" alt="MIBI Kids" className="h-7 w-auto object-contain" />
            <p className="text-[13px] text-[#111113] leading-relaxed">
              Showroom privado mayorista. Indumentaria de agua, verano y accesorios infantiles con
              reposición real para comercios de Argentina.
            </p>
            <p className="inline-flex items-center gap-1.5 sr-mono text-[11px] font-medium text-[#111113]">
              <MapPin className="w-3.5 h-3.5 shrink-0" />
              <span>Belgrano, CABA · Despacho Nacional</span>
            </p>
          </div>

          <div className="space-y-2.5">
            <p className="sr-eyebrow text-[#111113]">Navegación Showroom</p>
            {cliente ? (
              <div className="flex flex-col items-start gap-2 text-[13px] font-medium text-[#111113]">
                <Link href="/tienda" className="hover:underline underline-offset-4">
                  Colección Mayorista
                </Link>
                <Link href="/tienda/pedido-rapido" className="hover:underline underline-offset-4">
                  Planilla Line Sheet
                </Link>
                <Link href="/tienda/mi-cuenta" className="hover:underline underline-offset-4">
                  Mis Pedidos y Cuenta
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  disabled={signingOut}
                  className="hover:underline underline-offset-4"
                >
                  Cerrar sesión
                </button>
              </div>
            ) : (
              <p className="text-[13px] text-[#111113]">
                Acceso exclusivo con credenciales o enlace privado de invitación comercial.
              </p>
            )}
          </div>

          <div className="space-y-2.5">
            <p className="sr-eyebrow text-[#111113]">Atención Comercial</p>
            <p className="sr-mono text-[12px] font-medium text-[#111113]">
              LUN a VIE · 09:00 — 17:30 HS
            </p>
            <p className="sr-mono text-[12px] text-[#111113]">{config.emailComercial}</p>
            <div className="pt-1">
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-2 px-4 py-2 rounded-[3px] bg-[#111113] text-white text-[12px] font-semibold hover:bg-[#27272B] transition-colors"
              >
                <Phone className="w-3.5 h-3.5" />
                <span>WhatsApp Comercial</span>
              </a>
            </div>
          </div>

          <div className="space-y-2.5">
            <p className="sr-eyebrow text-[#111113]">Condiciones B2B</p>
            <ul className="space-y-1.5 text-[12px] text-[#111113] leading-relaxed">
              <li className="sr-mono">
                Mínimo: {formatARS(config.compraMinimaMontoNeto)} netos
              </li>
              <li>Precios expresados sin IVA (+21%). Facturación electrónica A o B.</li>
              <li>Reserva inmediata de talles y despacho por expreso designado.</li>
            </ul>
          </div>
        </div>
      </footer>
    </div>
  );
}
