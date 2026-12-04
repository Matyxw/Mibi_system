import { fromCents, multiplyPercentCents, toCents } from '@/lib/finanzas';
import type { CarritoItemPayload, ProductoTiendaDTO, VarianteStockTienda } from '@/lib/types';

export type CarritoItemEntrada = CarritoItemPayload;

export const buildTiendaFilterUrl = (
  pathname: string,
  filters: { rubro?: string; orden?: string; disponibles?: boolean; q?: string }
): string => {
  const params = new URLSearchParams();
  if (filters.rubro) params.set('rubro', filters.rubro);
  if (filters.orden && filters.orden !== 'destacados') params.set('orden', filters.orden);
  if (filters.disponibles) params.set('disponibles', '1');
  if (filters.q && filters.q.trim()) params.set('q', filters.q.trim());
  const qs = params.toString();
  return qs ? `${pathname}?${qs}` : pathname;
};

export interface TiendaApiEnvelope<T> {
  ok: boolean;
  data?: T;
  code?: string;
  error?: string;
  details?: unknown;
}

export const RUBRO_ETIQUETAS: Record<string, string> = {
  CH: 'Chalecos',
  ANTI: 'Antiparras',
  MASCA: 'Máscaras',
  ZAPA: 'Zapatillas',
  PAÑA: 'Pañales de Agua',
  MOCHI: 'Mochilas',
  PONCHOS: 'Ponchos',
  TOALLAS: 'Toallas',
  PILUSOS: 'Pilusos',
  GORRAS: 'Gorras',
  INFLA: 'Inflables',
  PELELAS: 'Pelelas',
  FLOTA: 'Bracitos y Flotadores',
  BAG: 'Packaging',
  CHAL: 'Chalecos',
  PON: 'Ponchos',
  REM: 'Remeras UV',
  BZO: 'Buzos y Enteritos',
  GOR: 'Gorros y Pilusos',
  ANT: 'Antiparras',
  TRJ: 'Trajes de Baño',
  ACC: 'Accesorios',
  OTR: 'Otros'
};

export const labelRubro = (rubro: string): string => {
  const up = rubro.trim().toUpperCase();
  return RUBRO_ETIQUETAS[up] ?? up;
};

export const REMOVED_PLACEHOLDER_URLS: ReadonlySet<string> = new Set([
  '/tienda/productos/mochila-de-arena-margarita-6591-4.webp',
  '/tienda/productos/pilusos-gabardina-6526-4.webp'
]);

export const filtrarImagenesValidas = <T extends { url: string }>(
  imagenes: ReadonlyArray<T>
): T[] => imagenes.filter((img) => Boolean(img.url) && !REMOVED_PLACEHOLDER_URLS.has(img.url));

export const calcularPrecioNetoCliente = (precioNeto: number, descuentoPorc: number): number => {
  if (descuentoPorc <= 0) return precioNeto;
  const baseCents = toCents(precioNeto);
  const descCents = multiplyPercentCents(baseCents, descuentoPorc);
  return fromCents(baseCents - descCents);
};

const prewarmedSlugs = new Set<string>();
const prewarmedImages = new Set<string>();

export const preloadImagesInBackground = (urls: ReadonlyArray<string>): void => {
  if (typeof window === 'undefined') return;
  for (const url of urls) {
    if (!url || prewarmedImages.has(url)) continue;
    prewarmedImages.add(url);
    const img = new window.Image();
    img.decoding = 'async';
    img.src = url;
  }
};

export const prewarmProduct = (
  slug: string,
  primaryImgUrl: string | undefined,
  prefetchFn?: (href: string) => void
): void => {
  if (typeof window === 'undefined') return;
  if (slug && prefetchFn && !prewarmedSlugs.has(slug)) {
    prewarmedSlugs.add(slug);
    prefetchFn(`/tienda/producto/${slug}`);
  }
  if (primaryImgUrl && !prewarmedImages.has(primaryImgUrl)) {
    prewarmedImages.add(primaryImgUrl);
    const img = new window.Image();
    img.decoding = 'async';
    img.src = primaryImgUrl;
  }
};

export const readBrowserStorage = <T>(key: string, fallback: T): T => {
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
};

export const writeBrowserStorage = (key: string, value: unknown): void => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Almacenamiento lleno o bloqueado por navegador
  }
};

export const requestTiendaData = async <T>(
  url: string,
  options: { method?: 'GET' | 'POST' | 'PATCH' | 'DELETE'; body?: unknown; signal?: AbortSignal } = {}
): Promise<TiendaApiEnvelope<T>> => {
  try {
    const res = await fetch(url, {
      method: options.method ?? 'GET',
      credentials: 'same-origin',
      headers:
        options.body !== undefined
          ? { 'Content-Type': 'application/json' }
          : undefined,
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      cache: 'no-store',
      signal: options.signal
    });
    const parsed = (await res.json().catch(() => null)) as TiendaApiEnvelope<T> | null;
    if (!parsed || typeof parsed !== 'object') {
      return { ok: false, error: 'No pudimos completar la solicitud. Intentá nuevamente.' };
    }
    return parsed;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { ok: false, code: 'ABORTED', error: '' };
    }
    return { ok: false, error: 'Error de conexión. Verificá tu internet e intentá otra vez.' };
  }
};

export interface CartFinancialSummary {
  subtotalNeto: number;
  descuentoPorc: number;
  montoDescuento: number;
  baseImponible: number;
  iva21: number;
  totalFacturado: number;
  totalUnidades: number;
}

export interface EnrichedVariantEntry {
  producto: ProductoTiendaDTO;
  variante: VarianteStockTienda;
  disponible: number;
}

export const indexCatalogoByCodigo = (
  catalogo: ReadonlyArray<ProductoTiendaDTO>
): Map<string, EnrichedVariantEntry> => {
  const map = new Map<string, EnrichedVariantEntry>();
  for (const prod of catalogo) {
    for (const v of prod.variantes) {
      if (!v.activo) continue;
      map.set(v.codigo.toUpperCase(), {
        producto: prod,
        variante: v,
        disponible: Math.max(0, v.stockActual - v.stockReservado)
      });
    }
  }
  return map;
};

export const computeCartSummary = (
  items: ReadonlyArray<CarritoItemPayload>,
  catalogoIndex: Map<string, EnrichedVariantEntry>,
  descuentoPorc: number
): CartFinancialSummary => {
  let subtotalCents = 0;
  let totalUnidades = 0;

  for (const item of items) {
    const entry = catalogoIndex.get(item.codigo.toUpperCase());
    if (!entry) continue;
    const qty = Math.max(0, Math.trunc(item.cantidad));
    if (qty <= 0) continue;
    subtotalCents += toCents(entry.producto.precioNeto) * qty;
    totalUnidades += qty;
  }

  const descSafe = Math.max(0, Math.min(100, descuentoPorc));
  const descCents = multiplyPercentCents(subtotalCents, descSafe);
  const baseCents = subtotalCents - descCents;
  const ivaCents = multiplyPercentCents(baseCents, 21);
  const totalCents = baseCents + ivaCents;

  return {
    subtotalNeto: fromCents(subtotalCents),
    descuentoPorc: descSafe,
    montoDescuento: fromCents(descCents),
    baseImponible: fromCents(baseCents),
    iva21: fromCents(ivaCents),
    totalFacturado: fromCents(totalCents),
    totalUnidades
  };
};

export const buildWhatsappCommercialUrl = (whatsappComercial: string, message: string): string => {
  const digits = whatsappComercial.replace(/\D/g, '') || '5491156069384';
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
};

export interface RegistroMayoristaClientInput {
  claveInvitacion: string;
  razonSocial: string;
  nombreFantasia: string;
  cuit: string;
  condicionIva: 'RI' | 'MONOTRIBUTO' | 'EXENTO' | 'CF';
  email: string;
  password: string;
  whatsapp: string;
  domicilioFiscal?: string;
  domicilioEntrega: string;
  localidad: string;
  provincia: string;
  transporteHabitual?: string;
  website_url?: string;
}

export const postRegistroMayorista = async (
  input: RegistroMayoristaClientInput
): Promise<TiendaApiEnvelope<{ autoLogin: boolean; redirectTo: string }>> => {
  const { claveInvitacion, ...rest } = input;
  return requestTiendaData<{ autoLogin: boolean; redirectTo: string }>(
    '/api/tienda/auth/register',
    {
      method: 'POST',
      body: {
        inviteToken: claveInvitacion,
        ...rest
      }
    }
  );
};
