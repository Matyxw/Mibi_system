'use client';

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { readBrowserStorage, writeBrowserStorage, type CarritoItemEntrada } from '@/lib/tienda-client';

const CART_STORAGE_KEY = 'mibi_b2b_cart_v1';
const CART_CHANNEL_NAME = 'mibi_b2b_cart_sync_v1';

interface StoredCartState {
  items: CarritoItemEntrada[];
  observaciones: string;
}

interface FloatingCartNotice {
  text: string;
  key: number;
}

interface CartContextValue {
  items: CarritoItemEntrada[];
  observaciones: string;
  totalUnits: number;
  drawerOpen: boolean;
  hydrated: boolean;
  announcement: string;
  floatingNotice: FloatingCartNotice | null;
  dismissFloatingNotice: () => void;
  addItem: (codigo: string, cantidad: number, label?: string) => void;
  addMany: (entries: ReadonlyArray<CarritoItemEntrada>, label?: string) => void;
  setQty: (codigo: string, cantidad: number) => void;
  removeItem: (codigo: string) => void;
  replaceItems: (nextItems: CarritoItemEntrada[]) => void;
  setObservaciones: (obs: string) => void;
  clearCart: () => void;
  openDrawer: (triggerEl?: HTMLElement | null) => void;
  closeDrawer: () => void;
}

const CartContext = createContext<CartContextValue | null>(null);

const sanitizeCartItems = (raw: unknown): CarritoItemEntrada[] => {
  if (!Array.isArray(raw)) return [];
  const map = new Map<string, number>();
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue;
    const obj = row as Record<string, unknown>;
    const codigo = typeof obj.codigo === 'string' ? obj.codigo.trim().toUpperCase() : '';
    const cantidad = typeof obj.cantidad === 'number' ? Math.trunc(obj.cantidad) : 0;
    if (!codigo || cantidad <= 0) continue;
    map.set(codigo, Math.min(10000, (map.get(codigo) ?? 0) + cantidad));
  }
  return Array.from(map.entries()).map(([codigo, cantidad]) => ({ codigo, cantidad }));
};

export function CartProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<CarritoItemEntrada[]>([]);
  const [observaciones, setObservacionesState] = useState('');
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const [floatingNotice, setFloatingNotice] = useState<FloatingCartNotice | null>(null);

  const lastTriggerRef = useRef<HTMLElement | null>(null);
  const channelRef = useRef<BroadcastChannel | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const showFloatingNotice = useCallback((text: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setFloatingNotice({ text, key: Date.now() });
    toastTimerRef.current = window.setTimeout(() => {
      setFloatingNotice(null);
    }, 2600);
  }, []);

  const dismissFloatingNotice = useCallback(() => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setFloatingNotice(null);
  }, []);

  const broadcastState = useCallback((next: StoredCartState) => {
    writeBrowserStorage(CART_STORAGE_KEY, next);
    try {
      channelRef.current?.postMessage(next);
    } catch {
      // Canal cerrado o no soportado
    }
  }, []);

  useEffect(() => {
    const initial = readBrowserStorage<StoredCartState>(CART_STORAGE_KEY, {
      items: [],
      observaciones: ''
    });
    setItems(sanitizeCartItems(initial.items));
    setObservacionesState(typeof initial.observaciones === 'string' ? initial.observaciones : '');
    setHydrated(true);

    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      const ch = new BroadcastChannel(CART_CHANNEL_NAME);
      channelRef.current = ch;
      ch.onmessage = (ev: MessageEvent) => {
        const data = ev.data as StoredCartState | null;
        if (!data || typeof data !== 'object') return;
        setItems(sanitizeCartItems(data.items));
        if (typeof data.observaciones === 'string') {
          setObservacionesState(data.observaciones);
        }
      };
    }

    const onStorage = (ev: StorageEvent) => {
      if (ev.key !== CART_STORAGE_KEY) return;
      const synced = readBrowserStorage<StoredCartState>(CART_STORAGE_KEY, {
        items: [],
        observaciones: ''
      });
      setItems(sanitizeCartItems(synced.items));
      setObservacionesState(typeof synced.observaciones === 'string' ? synced.observaciones : '');
    };
    window.addEventListener('storage', onStorage);

    return () => {
      window.removeEventListener('storage', onStorage);
      channelRef.current?.close();
      channelRef.current = null;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  const commit = useCallback(
    (nextItems: CarritoItemEntrada[], nextObs?: string) => {
      const cleaned = sanitizeCartItems(nextItems);
      const obsVal = nextObs !== undefined ? nextObs : observaciones;
      setItems(cleaned);
      if (nextObs !== undefined) {
        setObservacionesState(obsVal);
      }
      broadcastState({ items: cleaned, observaciones: obsVal });
    },
    [observaciones, broadcastState]
  );

  const announce = useCallback((text: string) => {
    setAnnouncement('');
    window.requestAnimationFrame(() => {
      setAnnouncement(text);
    });
  }, []);

  const addItem = useCallback(
    (codigo: string, cantidad: number, label?: string) => {
      const code = codigo.trim().toUpperCase();
      const qty = Math.trunc(cantidad);
      if (!code || qty <= 0) return;

      setItems((prev) => {
        const idx = prev.findIndex((i) => i.codigo === code);
        const next =
          idx >= 0
            ? prev.map((it, i) => (i === idx ? { ...it, cantidad: Math.min(10000, it.cantidad + qty) } : it))
            : [...prev, { codigo: code, cantidad: Math.min(10000, qty) }];
        broadcastState({ items: next, observaciones });
        return next;
      });
      announce(label ? `Agregado a la bolsa: ${label} (${qty} u.)` : `Agregadas ${qty} unidades a la bolsa.`);
      showFloatingNotice(`+${qty} u. sumadas a tu bolsa`);
    },
    [observaciones, broadcastState, announce, showFloatingNotice]
  );

  const addMany = useCallback(
    (entries: ReadonlyArray<CarritoItemEntrada>, label?: string) => {
      if (entries.length === 0) return;
      let addedTotal = 0;
      setItems((prev) => {
        const map = new Map<string, number>();
        for (const it of prev) {
          map.set(it.codigo, it.cantidad);
        }
        for (const e of entries) {
          const code = e.codigo.trim().toUpperCase();
          const qty = Math.trunc(e.cantidad);
          if (!code || qty <= 0) continue;
          map.set(code, Math.min(10000, (map.get(code) ?? 0) + qty));
          addedTotal += qty;
        }
        const next = Array.from(map.entries()).map(([codigo, cantidad]) => ({ codigo, cantidad }));
        broadcastState({ items: next, observaciones });
        return next;
      });
      if (addedTotal > 0) {
        announce(
          label
            ? `${label}: ${addedTotal} unidades agregadas a la bolsa.`
            : `${addedTotal} unidades agregadas a la bolsa.`
        );
        showFloatingNotice(`+${addedTotal} u. sumadas a tu bolsa`);
      }
    },
    [observaciones, broadcastState, announce, showFloatingNotice]
  );

  const setQty = useCallback(
    (codigo: string, cantidad: number) => {
      const code = codigo.trim().toUpperCase();
      const qty = Math.trunc(cantidad);
      setItems((prev) => {
        const next =
          qty <= 0
            ? prev.filter((it) => it.codigo !== code)
            : prev.some((it) => it.codigo === code)
              ? prev.map((it) => (it.codigo === code ? { ...it, cantidad: Math.min(10000, qty) } : it))
              : [...prev, { codigo: code, cantidad: Math.min(10000, qty) }];
        broadcastState({ items: next, observaciones });
        return next;
      });
      announce(qty <= 0 ? 'Artículo quitado de la bolsa.' : 'Cantidad actualizada.');
    },
    [observaciones, broadcastState, announce]
  );

  const removeItem = useCallback(
    (codigo: string) => {
      const code = codigo.trim().toUpperCase();
      setItems((prev) => {
        const next = prev.filter((it) => it.codigo !== code);
        broadcastState({ items: next, observaciones });
        return next;
      });
      announce('Artículo eliminado de la bolsa.');
    },
    [observaciones, broadcastState, announce]
  );

  const replaceItems = useCallback(
    (nextItems: CarritoItemEntrada[]) => {
      commit(nextItems);
      announce('Cantidades ajustadas al stock disponible.');
    },
    [commit, announce]
  );

  const setObservaciones = useCallback(
    (obs: string) => {
      setObservacionesState(obs);
      broadcastState({ items, observaciones: obs });
    },
    [items, broadcastState]
  );

  const clearCart = useCallback(() => {
    setItems([]);
    setObservacionesState('');
    broadcastState({ items: [], observaciones: '' });
    announce('Bolsa vaciada.');
  }, [broadcastState, announce]);

  const openDrawer = useCallback((triggerEl?: HTMLElement | null) => {
    if (triggerEl) {
      lastTriggerRef.current = triggerEl;
    } else if (typeof document !== 'undefined' && document.activeElement instanceof HTMLElement) {
      lastTriggerRef.current = document.activeElement;
    }
    setDrawerOpen(true);
  }, []);

  const closeDrawer = useCallback(() => {
    setDrawerOpen(false);
    window.requestAnimationFrame(() => {
      lastTriggerRef.current?.focus();
    });
  }, []);

  const totalUnits = useMemo(
    () => items.reduce((acc, it) => acc + Math.max(0, Math.trunc(it.cantidad)), 0),
    [items]
  );

  const value = useMemo<CartContextValue>(
    () => ({
      items,
      observaciones,
      totalUnits,
      drawerOpen,
      hydrated,
      announcement,
      floatingNotice,
      dismissFloatingNotice,
      addItem,
      addMany,
      setQty,
      removeItem,
      replaceItems,
      setObservaciones,
      clearCart,
      openDrawer,
      closeDrawer
    }),
    [
      items,
      observaciones,
      totalUnits,
      drawerOpen,
      hydrated,
      announcement,
      floatingNotice,
      dismissFloatingNotice,
      addItem,
      addMany,
      setQty,
      removeItem,
      replaceItems,
      setObservaciones,
      clearCart,
      openDrawer,
      closeDrawer
    ]
  );

  return (
    <CartContext.Provider value={value}>
      {children}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {announcement}
      </div>
    </CartContext.Provider>
  );
}

export function useCart(): CartContextValue {
  const ctx = useContext(CartContext);
  if (!ctx) {
    throw new Error('useCart debe utilizarse dentro de CartProvider.');
  }
  return ctx;
}
