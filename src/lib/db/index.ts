import 'server-only';

import fs from 'node:fs';
import path from 'node:path';
import postgres, { type Sql } from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import * as schema from './schema';
import type {
  CatalogoProductoTiendaRecord,
  CatalogoVarianteTiendaRecord,
  ClienteMayorista,
  ComprobanteChequeRecord,
  ComprobantePagoRecord,
  GuiaExpresoRecord,
  PagoOnlineRecord,
  Pedido,
  PedidoAsignacion,
  ProductoCustomRecord,
  RolUsuario,
  StockReservaRecord,
  TiendaConfigRecord
} from '@/lib/types';
import { hashPassword } from '@/lib/auth/password';

export interface LocalUsuarioRecord {
  id: string;
  username: string;
  nombre: string;
  rol: RolUsuario;
  passwordHash: string;
  activo: boolean;
  tokenVersion: number;
  createdAt: number;
  updatedAt: number;
}

export interface LocalDevStore {
  nextNumeroSeq: number;
  nextCustomCodeSeq: number;
  nextGuiaExpresoNum: number;
  usuarios: LocalUsuarioRecord[];
  pedidos: Pedido[];
  productosCustom: ProductoCustomRecord[];
  pedidoAsignaciones: PedidoAsignacion[];
  catalogoProductos: CatalogoProductoTiendaRecord[];
  catalogoVariantes: CatalogoVarianteTiendaRecord[];
  stockReservas: StockReservaRecord[];
  clientes: ClienteMayorista[];
  tiendaConfig: TiendaConfigRecord;
  pagosOnline: PagoOnlineRecord[];
  comprobantesCheques: ComprobanteChequeRecord[];
  comprobantesPagos: ComprobantePagoRecord[];
  guiasExpreso: GuiaExpresoRecord[];
}

export const buildDefaultTiendaConfig = (): TiendaConfigRecord => ({
  id: 1,
  modoAcceso: 'CERRADO_LINK_PRIVADO',
  tokenInvitacionMayorista: '6978ce8e-8e86-422f-a2d3-840d290c2115',
  invitacionActiva: true,
  autoAprobarPorInvitacion: true,
  compraMinimaMontoNeto: 300000,
  compraMinimaUnidades: 12,
  topeQrTramo: 2500000,
  minutosReservaStock: 20,
  chequesPlazoMaxDias: 90,
  chequesCantidadMax: 6,
  chequesCuitDestinatario: '27-31098659-9',
  chequesRazonDestinatario: 'MIBI',
  chequesHorasAlertaDemora: 48,
  barraAnuncios: [
    'Portal Mayorista Exclusivo MIBI',
    'Envíos a todo el país desde Belgrano, CABA',
    'Pago inmediato con QR / MODO y Tarjetas'
  ],
  whatsappComercial: '541156069384',
  emailComercial: 'contacto@mibi.com.ar',
  updatedAt: Date.now()
});

export type DrizzleDb = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as {
  __mibiSql?: Sql;
  __mibiDb?: DrizzleDb;
};

const assertProdEnv = (): void => {
  if (process.env.NODE_ENV === 'production') {
    if (!process.env.DATABASE_URL) {
      throw new Error('FATAL: Falta DATABASE_URL en entorno de producción.');
    }
    if (!process.env.AUTH_SECRET || process.env.AUTH_SECRET.length < 32) {
      throw new Error('FATAL: AUTH_SECRET debe existir y tener al menos 32 bytes en producción.');
    }
  }
};

export const isLocalFallbackMode = (): boolean => {
  assertProdEnv();
  return !process.env.DATABASE_URL && process.env.NODE_ENV !== 'production';
};

export const getDb = (): DrizzleDb => {
  assertProdEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL no está configurada.');
  }

  if (!globalForDb.__mibiDb) {
    const sqlClient = postgres(databaseUrl, {
      prepare: false,
      max: 5,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: 'require'
    });
    globalForDb.__mibiSql = sqlClient;
    globalForDb.__mibiDb = drizzle(sqlClient, { schema });
  }
  return globalForDb.__mibiDb;
};

const LOCAL_DATA_DIR = path.join(process.cwd(), '.local-data');
const LOCAL_DATA_FILE = path.join(LOCAL_DATA_DIR, 'mibi-dev.json');
const getLocalDataFile = (): string =>
  process.env.MIBI_LOCAL_STORE_FILE
    ? path.resolve(process.env.MIBI_LOCAL_STORE_FILE)
    : LOCAL_DATA_FILE;

const buildDefaultLocalUsers = (): LocalUsuarioRecord[] => {
  const now = Date.now();
  const adminPass = process.env.ADMIN_INITIAL_PASSWORD || 'mibi-admin-dev';
  const ventasPass = process.env.VENTAS_INITIAL_PASSWORD || 'mibi-ventas-dev';
  const adminHash = hashPassword(adminPass);
  const ventasHash = hashPassword(ventasPass);

  return [
    {
      id: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      passwordHash: adminHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: '00000000-0000-4000-8000-000000000002',
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS_DEPOSITO',
      passwordHash: ventasHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: '00000000-0000-4000-8000-000000000003',
      username: 'pablo',
      nombre: 'Pablo Palacios',
      rol: 'VENTAS_DEPOSITO',
      passwordHash: ventasHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: '00000000-0000-4000-8000-000000000004',
      username: 'agustin',
      nombre: 'Agustín',
      rol: 'VENTAS_DEPOSITO',
      passwordHash: ventasHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: '00000000-0000-4000-8000-000000000005',
      username: 'rocio',
      nombre: 'Rocío',
      rol: 'VENTAS_DEPOSITO',
      passwordHash: ventasHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    },
    {
      id: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      passwordHash: ventasHash,
      activo: true,
      tokenVersion: 1,
      createdAt: now,
      updatedAt: now
    }
  ];
};

export const readLocalStore = (): LocalDevStore => {
  const filePath = getLocalDataFile();
  const dirPath = path.dirname(filePath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  if (!fs.existsSync(filePath)) {
    const initial: LocalDevStore = {
      nextNumeroSeq: 0,
      nextCustomCodeSeq: 0,
      nextGuiaExpresoNum: 0,
      usuarios: buildDefaultLocalUsers(),
      pedidos: [],
      productosCustom: [],
      pedidoAsignaciones: [],
      catalogoProductos: [],
      catalogoVariantes: [],
      stockReservas: [],
      clientes: [],
      tiendaConfig: buildDefaultTiendaConfig(),
      pagosOnline: [],
      comprobantesCheques: [],
      comprobantesPagos: [],
      guiasExpreso: []
    };
    fs.writeFileSync(filePath, JSON.stringify(initial, null, 2), 'utf-8');
    return initial;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw) as Partial<LocalDevStore>;
    const usuarios = Array.isArray(parsed.usuarios) && parsed.usuarios.length > 0
      ? parsed.usuarios
      : buildDefaultLocalUsers();
    const pedidos = Array.isArray(parsed.pedidos) ? parsed.pedidos : [];
    const productosCustom = Array.isArray(parsed.productosCustom) ? parsed.productosCustom : [];
    const pedidoAsignaciones = Array.isArray(parsed.pedidoAsignaciones) ? parsed.pedidoAsignaciones : [];
    const catalogoProductos = Array.isArray(parsed.catalogoProductos) ? parsed.catalogoProductos : [];
    const catalogoVariantes = Array.isArray(parsed.catalogoVariantes) ? parsed.catalogoVariantes : [];
    const stockReservas = Array.isArray(parsed.stockReservas)
      ? parsed.stockReservas.map((r) => ({ ...r, tipoReserva: r.tipoReserva ?? 'PAGO_ONLINE' }))
      : [];
    const clientes = Array.isArray(parsed.clientes)
      ? parsed.clientes.map((c) => ({
          ...c,
          permiteCheques: c.permiteCheques ?? false,
          plazoMaxChequesDias: c.plazoMaxChequesDias ?? null
        }))
      : [];
    const tiendaConfig: TiendaConfigRecord =
      parsed.tiendaConfig && typeof parsed.tiendaConfig === 'object'
        ? { ...buildDefaultTiendaConfig(), ...parsed.tiendaConfig }
        : buildDefaultTiendaConfig();
    const pagosOnline = Array.isArray(parsed.pagosOnline) ? parsed.pagosOnline : [];
    const comprobantesCheques = Array.isArray(parsed.comprobantesCheques)
      ? parsed.comprobantesCheques
      : [];
    const comprobantesPagos = Array.isArray(parsed.comprobantesPagos)
      ? parsed.comprobantesPagos
      : [];
    const guiasExpreso = Array.isArray(parsed.guiasExpreso) ? parsed.guiasExpreso : [];
    const nextNumeroSeq = typeof parsed.nextNumeroSeq === 'number' ? parsed.nextNumeroSeq : 0;
    const nextCustomCodeSeq = typeof parsed.nextCustomCodeSeq === 'number' ? parsed.nextCustomCodeSeq : 0;
    const nextGuiaExpresoNum = typeof parsed.nextGuiaExpresoNum === 'number' ? parsed.nextGuiaExpresoNum : 0;
    return {
      nextNumeroSeq,
      nextCustomCodeSeq,
      nextGuiaExpresoNum,
      usuarios,
      pedidos,
      productosCustom,
      pedidoAsignaciones,
      catalogoProductos,
      catalogoVariantes,
      stockReservas,
      clientes,
      tiendaConfig,
      pagosOnline,
      comprobantesCheques,
      comprobantesPagos,
      guiasExpreso
    };
  } catch {
    const fallback: LocalDevStore = {
      nextNumeroSeq: 0,
      nextCustomCodeSeq: 0,
      nextGuiaExpresoNum: 0,
      usuarios: buildDefaultLocalUsers(),
      pedidos: [],
      productosCustom: [],
      pedidoAsignaciones: [],
      catalogoProductos: [],
      catalogoVariantes: [],
      stockReservas: [],
      clientes: [],
      tiendaConfig: buildDefaultTiendaConfig(),
      pagosOnline: [],
      comprobantesCheques: [],
      comprobantesPagos: [],
      guiasExpreso: []
    };
    fs.writeFileSync(filePath, JSON.stringify(fallback, null, 2), 'utf-8');
    return fallback;
  }
};

export const writeLocalStore = (store: LocalDevStore): void => {
  const filePath = getLocalDataFile();
  const dirPath = path.dirname(filePath);
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  const tmpFile = `${filePath}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf-8');
  fs.renameSync(tmpFile, filePath);
};
