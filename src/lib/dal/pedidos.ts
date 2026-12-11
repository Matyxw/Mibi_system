import 'server-only';

import { randomUUID } from 'node:crypto';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { CATALOGO_EXTENDIDO_BY_GRUPO } from '@/lib/catalogo-mibi';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore, type LocalDevStore } from '@/lib/db';
import {
  catalogoVariantes,
  guiasExpreso,
  pagosOnline,
  pedidoAsignaciones,
  pedidoChequeComprobantes,
  pedidoCheques,
  pedidoHistorial,
  pedidoLineas,
  pedidoPagos,
  pedidos,
  productosCustom,
  stockReservas,
  usuarios
} from '@/lib/db/schema';
import { normalizarTexto } from '@/lib/excel-parser';
import {
  addDaysISO,
  formatARS,
  formatNowDateTime,
  formatShortDate,
  fromCents,
  getTodayISO,
  MEDIOS_PAGO_LEDGER_LABELS,
  ordenarChequesPedido,
  ordenarPagosPedido,
  recalcularPedido,
  round2,
  sortLineasDeterministico,
  toCents
} from '@/lib/finanzas';
import { formatDateTimeAR } from '@/lib/tiempo-ar';
import {
  isDepositoRole,
  rolUsuarioToLabel,
  type CambioArticuloAjuste,
  type ChequeInput,
  type ChequePedido,
  type CuentaDestinoPago,
  type DesgloseVariante,
  type EstadoArmado,
  type EstadoEnvio,
  type HistorialEvento,
  type LineaPedido,
  type MedioPago,
  type MedioPagoLedger,
  type OrigenCargaPago,
  type PagoPedido,
  type PagoPedidoInput,
  type Pedido,
  type PedidoAsignacion,
  type PedidoBase,
  type PrioridadAsignacion,
  type ProductoCustomRecord,
  type ResumenAjusteArticulos,
  type RolUsuario,
  type SessionUser,
  type StorageProviderComprobante
} from '@/lib/types';
import { AuthError, requireAdmin, requireSession } from './auth';
import { listarProductosCustomDal } from './catalogo';
import { deleteComprobanteObjectBestEffort } from './cheques-comprobantes';
import { derivarClientRequestIdItem } from './tesoreria-idempotency';
import { revalidateCatalogoSafely } from './tienda-catalogo';

export { derivarClientRequestIdItem };

export interface CrearPedidoInput {
  cliente: string;
  vendedor: string;
  whatsapp: string;
  fechaPedido: string;
  despachoPrevisto: string;
  observaciones: string;
  descuentoPorc: number;
  medioPago: MedioPago;
  montoAbonado: number;
  montoAbonadoDirecto?: number;
  montoCheque: number;
  fechaRecepcionCheque: string;
  fechaAcreditacionCheque: string;
  detalleCheque: string;
  cheques?: ChequeInput[];
  pagosIniciales?: PagoPedidoInput[];
  lineas: LineaPedido[];
}

export interface RegistrarPagoPedidoInput {
  pedidoId: string;
  expectedVersion: number;
  pago: PagoPedidoInput;
}

export interface AnularPagoPedidoInput {
  pedidoId: string;
  pagoId: string;
  expectedVersion: number;
  motivo: string;
}

export interface PatchPedidoInput {
  cliente?: string;
  vendedor?: string;
  whatsapp?: string;
  despachoPrevisto?: string;
  descuentoPorc?: number;
  medioPago?: MedioPago;
  montoAbonado?: number;
  montoAbonadoDirecto?: number;
  montoCheque?: number;
  chequeAcreditado?: boolean;
  fechaRecepcionCheque?: string;
  fechaAcreditacionCheque?: string;
  detalleCheque?: string;
  estadoArmado?: EstadoArmado;
  estadoEnvio?: EstadoEnvio;
  fechaDespacho?: string;
  fechaEntrega?: string;
  transporte?: string;
  nroSeguimiento?: string;
  observaciones?: string;
  lineas?: LineaPedido[];
}

export interface AgregarChequesInput {
  pedidoId: string;
  expectedVersion: number;
  cheques: ChequeInput[];
}

export type AccionEstadoCheque = 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR';

export interface ActualizarEstadoChequeInput {
  pedidoId: string;
  chequeId: string;
  expectedVersion: number;
  accion: AccionEstadoCheque;
  motivoRechazo?: string;
}

export interface EditarChequeInput {
  pedidoId: string;
  chequeId: string;
  expectedVersion: number;
  campos: Partial<ChequeInput>;
}

export interface EliminarChequeInput {
  pedidoId: string;
  chequeId: string;
  expectedVersion: number;
}

export class ConflictError extends Error {
  constructor(message = 'Este pedido fue modificado por otro usuario. Actualizá antes de guardar.') {
    super(message);
    this.name = 'ConflictError';
  }
}

export type BatchActionInput =
  | { type: 'armado'; estadoArmado: 'En armado' | 'Listo' }
  | { type: 'envio'; estadoEnvio: 'Despachado' | 'Entregado'; transporte?: string }
  | { type: 'pago'; estado: 'Pagado' | 'Falta pago' }
  | { type: 'vendedor'; vendedor: string };

export interface EnviarCuentasInput {
  pedidoIds: string[];
  usuarioIds: string[];
  prioridad: PrioridadAsignacion;
  notaEnvio: string;
  forzarSinPago?: boolean;
}

export interface EnviarCuentasResult {
  ok: boolean;
  enviados: number;
  omitidosTalle: string[];
  omitidosSinLineas: string[];
  requiereConfirmacionSinPago?: boolean;
  pedidosSinPago?: string[];
  error?: string;
}

export interface SyncStatusResult {
  maxUpdatedAt: number;
  activeCount: number;
  fingerprint: string;
}

const ADMIN_ONLY_PATCH_KEYS: ReadonlyArray<keyof PatchPedidoInput> = [
  'vendedor',
  'descuentoPorc',
  'medioPago',
  'montoAbonado',
  'montoAbonadoDirecto',
  'montoCheque',
  'chequeAcreditado',
  'fechaRecepcionCheque',
  'fechaAcreditacionCheque',
  'detalleCheque'
];

const DEPOSITO_ALLOWED_PATCH_KEYS = new Set<keyof PatchPedidoInput>([
  'estadoArmado',
  'estadoEnvio',
  'fechaDespacho',
  'fechaEntrega',
  'transporte',
  'nroSeguimiento',
  'observaciones'
]);

const toNumericString = (val: number): string => val.toFixed(2);
const fromNumericString = (val: string | null | undefined): number => {
  if (!val) return 0;
  const n = Number(val);
  return Number.isFinite(n) ? n : 0;
};

export interface ActualizarArticulosInput {
  pedidoId: string;
  expectedVersion: number;
  lineas: LineaPedido[];
  resolverIncidencia?: boolean;
  confirmarSobreDespachado?: boolean;
}

export interface ActualizarArticulosResult {
  pedido: Pedido;
  resumenAjuste: ResumenAjusteArticulos;
}

const ordenarDesgloseDeterministico = (
  desglose: ReadonlyArray<DesgloseVariante>,
  ordenPreferidoCodigos: ReadonlyArray<string>
): DesgloseVariante[] => {
  if (desglose.length <= 1 || ordenPreferidoCodigos.length === 0) {
    return [...desglose];
  }
  const rankByCodigo = new Map<string, number>();
  ordenPreferidoCodigos.forEach((cod, idx) => {
    const key = cod.trim().toUpperCase();
    if (key && !rankByCodigo.has(key)) {
      rankByCodigo.set(key, idx);
    }
  });
  return desglose
    .map((d, idx) => ({ d, idx }))
    .sort((a, b) => {
      const ra = rankByCodigo.get(a.d.codigo.trim().toUpperCase());
      const rb = rankByCodigo.get(b.d.codigo.trim().toUpperCase());
      if (ra !== undefined && rb !== undefined && ra !== rb) return ra - rb;
      if (ra !== undefined && rb === undefined) return -1;
      if (ra === undefined && rb !== undefined) return 1;
      return a.idx - b.idx;
    })
    .map((entry) => entry.d);
};

const asignarOrdenLineas = (
  nuevas: ReadonlyArray<LineaPedido>,
  existentes?: ReadonlyArray<LineaPedido>
): LineaPedido[] => {
  const existingByIdLinea = new Map<string, number>();
  const existingByGrupo = new Map<string, number>();
  let maxOrden = -1;

  if (existentes) {
    existentes.forEach((h, idx) => {
      const ord = typeof h.orden === 'number' && Number.isFinite(h.orden) ? h.orden : idx;
      if (ord > maxOrden) maxOrden = ord;
      if (h.idLinea && !existingByIdLinea.has(h.idLinea)) {
        existingByIdLinea.set(h.idLinea, ord);
      }
      if (h.idGrupo && !existingByGrupo.has(h.idGrupo)) {
        existingByGrupo.set(h.idGrupo, ord);
      }
    });
  }

  let nextNewOrden = maxOrden + 1;
  const conOrden = nuevas.map((l, idx) => {
    if (existentes && existentes.length > 0) {
      const prevOrd = existingByIdLinea.get(l.idLinea) ?? existingByGrupo.get(l.idGrupo);
      if (prevOrd !== undefined) {
        return { ...l, orden: prevOrd };
      }
      const assigned = nextNewOrden;
      nextNewOrden += 1;
      return { ...l, orden: assigned };
    }
    const ord = typeof l.orden === 'number' && Number.isFinite(l.orden) ? l.orden : idx;
    return { ...l, orden: ord };
  });

  return sortLineasDeterministico(conOrden);
};

const sanitizarLineasContraCatalogo = (
  lineas: ReadonlyArray<LineaPedido>,
  customCatalogo: ReadonlyArray<ProductoCustomRecord>,
  lineasExistentes?: ReadonlyArray<LineaPedido>
): LineaPedido[] => {
  const customActivosByGrupo = new Map<string, ProductoCustomRecord>();
  for (const c of customCatalogo) {
    if (c.activo) {
      customActivosByGrupo.set(c.idGrupo, c);
    }
  }

  const historicasByGrupo = new Map<string, LineaPedido>();
  if (lineasExistentes) {
    for (const h of lineasExistentes) {
      historicasByGrupo.set(h.idGrupo, h);
    }
  }

  const sanitizadas = lineas.map((l) => {
    const rawDesglose = l.desglose.map((d) => ({
      codigo: d.codigo.trim(),
      etiqueta: d.etiqueta.trim(),
      cantidad: Math.max(0, Math.trunc(d.cantidad))
    }));
    const prodOficialRef = CATALOGO_EXTENDIDO_BY_GRUPO.get(l.idGrupo);
    const prodCustomRef = customActivosByGrupo.get(l.idGrupo);
    const historica = historicasByGrupo.get(l.idGrupo);
    const ordenCodigosPreferido = historica?.desglose.length
      ? historica.desglose.map((d) => d.codigo)
      : prodOficialRef
        ? prodOficialRef.variantes.map((v) => v.codigo)
        : prodCustomRef
          ? prodCustomRef.variantes.map((v) => v.codigo)
          : [];
    const desgloseLimpio = ordenarDesgloseDeterministico(rawDesglose, ordenCodigosPreferido);

    const cantidadTotal = Math.max(1, Math.trunc(l.cantidadTotal));
    const sumaDesglose = desgloseLimpio.reduce((acc, d) => acc + d.cantidad, 0);
    const desgloseValido =
      desgloseLimpio.length > 0 && l.estado === 'OK' && !l.requiereRevision && sumaDesglose === cantidadTotal;

    // Precio histórico congelado para cualquier línea cuyo idGrupo ya existía en el pedido
    if (historica) {
      return {
        ...l,
        nombreProducto: historica.nombreProducto,
        rubro: historica.rubro,
        precioUnitarioNeto: historica.precioUnitarioNeto,
        cantidadTotal,
        notaCliente: l.notaCliente.trim(),
        estado: desgloseValido ? 'OK' : 'REQUIERE_REVISION',
        requiereRevision: !desgloseValido,
        motivoRevision: desgloseValido ? undefined : (l.motivoRevision ?? 'Falta definir talle o color'),
        desglose: desgloseLimpio
      } satisfies LineaPedido;
    }

    const prodOficial = prodOficialRef;
    const prodCustom = prodCustomRef;
    const esAdhoc = l.idGrupo.startsWith('ADHOC-');

    if (!prodOficial && !prodCustom && !esAdhoc) {
      throw new Error(`Producto desconocido o inactivo en catálogo: ${l.idGrupo}`);
    }

    if (prodOficial) {
      return {
        ...l,
        nombreProducto: prodOficial.nombre,
        rubro: prodOficial.rubro,
        precioUnitarioNeto: prodOficial.precioNeto,
        cantidadTotal,
        notaCliente: l.notaCliente.trim(),
        estado: desgloseValido ? 'OK' : 'REQUIERE_REVISION',
        requiereRevision: !desgloseValido,
        motivoRevision: desgloseValido ? undefined : (l.motivoRevision ?? 'Falta definir talle o color'),
        desglose: desgloseLimpio
      } satisfies LineaPedido;
    }

    if (prodCustom) {
      return {
        ...l,
        nombreProducto: prodCustom.nombre,
        rubro: prodCustom.rubro,
        precioUnitarioNeto: prodCustom.precioNeto,
        cantidadTotal,
        notaCliente: l.notaCliente.trim(),
        estado: desgloseValido ? 'OK' : 'REQUIERE_REVISION',
        requiereRevision: !desgloseValido,
        motivoRevision: desgloseValido ? undefined : (l.motivoRevision ?? 'Falta definir talle o color'),
        desglose: desgloseLimpio
      } satisfies LineaPedido;
    }

    // Producto fuera de planilla ad-hoc nuevo (solo para este pedido)
    const nombre = l.nombreProducto.trim();
    if (!nombre || desgloseLimpio.length === 0) {
      throw new Error('Producto fuera de planilla inválido.');
    }
    return {
      ...l,
      nombreProducto: nombre,
      rubro: l.rubro.trim().toUpperCase() || 'OTROS',
      precioUnitarioNeto: round2(Math.max(0, l.precioUnitarioNeto)),
      cantidadTotal,
      notaCliente: l.notaCliente.trim(),
      estado: desgloseValido ? 'OK' : 'REQUIERE_REVISION',
      requiereRevision: !desgloseValido,
      motivoRevision: desgloseValido ? undefined : (l.motivoRevision ?? 'Falta definir talle o color'),
      desglose: desgloseLimpio
    } satisfies LineaPedido;
  });

  return asignarOrdenLineas(sanitizadas, lineasExistentes);
};

const sortPedidos = (list: Pedido[]): Pedido[] =>
  list.sort((a, b) => {
    const diff = b.createdAt - a.createdAt;
    if (diff !== 0) return diff;
    return (parseInt(b.numeroPedido, 10) || 0) - (parseInt(a.numeroPedido, 10) || 0);
  });

const FINANCIAL_HISTORY_RE = /\$|pagad|cobrad|cheque|monto|descuento|acredit|facturado|sin pagar|falta pago/i;

export const sanitizePedidoForRole = (pedido: Pedido, rol: RolUsuario, viewerUserId?: string): Pedido => {
  const lineasOrdenadas = sortLineasDeterministico(pedido.lineas);
  if (!isDepositoRole(rol)) {
    return lineasOrdenadas === pedido.lineas ? pedido : { ...pedido, lineas: lineasOrdenadas };
  }

  const observacionesLimpias = pedido.observaciones
    .split('·')
    .map((seg) => seg.trim())
    .filter((seg) => seg && !/\$|cheque acredit|cobro confirm/i.test(seg))
    .join(' · ');

  const historialLimpio = pedido.historial
    .filter((h) => !FINANCIAL_HISTORY_RE.test(h.accion))
    .map((h) => ({ ...h, accion: h.accion.replace(/\$\s*[\d.,]+/g, '[oculto]') }));

  const asignacionesVisibles = viewerUserId
    ? pedido.asignaciones.filter((a) => a.usuarioId === viewerUserId)
    : pedido.asignaciones.filter((a) => isDepositoRole(a.usuarioRol));

  return {
    ...pedido,
    lineas: lineasOrdenadas.map((l) => ({
      ...l,
      precioUnitarioNeto: 0
    })),
    descuentoPorc: 0,
    subtotalNeto: 0,
    montoDescuento: 0,
    baseImponible: 0,
    iva21: 0,
    totalFacturado: 0,
    totalFacturadoOverride: undefined,
    medioPago: 'Sin pagar',
    montoAbonado: 0,
    montoAbonadoDirecto: 0,
    montoCheque: 0,
    chequeAcreditado: false,
    fechaRecepcionCheque: '',
    fechaAcreditacionCheque: '',
    detalleCheque: '',
    cheques: [],
    pagos: [],
    saldoPendiente: 0,
    deudaSinRespaldo: 0,
    estadoPago: 'Falta pago',
    observaciones: observacionesLimpias,
    historial: historialLimpio,
    asignaciones: asignacionesVisibles
  };
};

const isPedidoVisibleForSession = (pedido: Pedido, session: SessionUser): boolean => {
  if (session.rol === 'ADMIN') return true;
  const asignado = pedido.asignaciones.some((a) => a.usuarioId === session.userId);
  if (isDepositoRole(session.rol)) {
    return asignado;
  }
  // VENTAS o VENTAS_DEPOSITO
  if (pedido.createdBy && pedido.createdBy === session.userId) return true;
  if (asignado) return true;
  if (!pedido.createdBy && normalizarTexto(pedido.vendedor) === normalizarTexto(session.nombre)) {
    return true;
  }
  return false;
};

export const normalizarDesgloseJson = (raw: unknown): DesgloseVariante[] => {
  let actual: unknown = raw;
  for (let i = 0; i < 2 && typeof actual === 'string'; i++) {
    const trimmed = actual.trim();
    if (!trimmed) return [];
    try {
      actual = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(actual)) return [];

  const result: DesgloseVariante[] = [];
  for (const item of actual) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
    const obj = item as Record<string, unknown>;
    const codigo = typeof obj.codigo === 'string' ? obj.codigo.trim() : String(obj.codigo ?? '').trim();
    const etiqueta = typeof obj.etiqueta === 'string' ? obj.etiqueta.trim() : String(obj.etiqueta ?? '').trim();
    const qtyNum = Number(obj.cantidad ?? 0);
    const cantidad = Number.isFinite(qtyNum) ? Math.max(0, Math.trunc(qtyNum)) : 0;
    if (!codigo && !etiqueta) continue;
    result.push({ codigo, etiqueta: etiqueta || 'Único', cantidad });
  }
  return result;
};

export const mapDbRowsToPedidos = (
  pedidoRows: Array<typeof pedidos.$inferSelect>,
  lineasRows: Array<typeof pedidoLineas.$inferSelect>,
  historialRows: Array<typeof pedidoHistorial.$inferSelect>,
  asignacionesRows: Array<{
    asig: typeof pedidoAsignaciones.$inferSelect;
    usuarioNombre: string | null;
    usuarioRol: RolUsuario | null;
  }>,
  chequesRows: Array<typeof pedidoCheques.$inferSelect> = [],
  pagosRows: Array<typeof pedidoPagos.$inferSelect> = []
): Pedido[] => {
  const lineasByPedido = new Map<string, LineaPedido[]>();
  for (const lr of lineasRows) {
    const arr = lineasByPedido.get(lr.pedidoId) ?? [];
    arr.push({
      idLinea: lr.idLinea,
      idGrupo: lr.idGrupo,
      orden: lr.orden,
      nombreProducto: lr.nombreProducto,
      rubro: lr.rubro,
      precioUnitarioNeto: fromNumericString(lr.precioUnitarioNeto),
      cantidadTotal: lr.cantidadTotal,
      notaCliente: lr.notaCliente,
      estado: lr.estado,
      requiereRevision: lr.requiereRevision,
      motivoRevision: lr.motivoRevision ?? undefined,
      desglose: normalizarDesgloseJson(lr.desgloseJson)
    });
    lineasByPedido.set(lr.pedidoId, arr);
  }
  for (const [pedId, arr] of lineasByPedido) {
    lineasByPedido.set(pedId, sortLineasDeterministico(arr));
  }

  const histByPedido = new Map<string, HistorialEvento[]>();
  for (const hr of historialRows) {
    const arr = histByPedido.get(hr.pedidoId) ?? [];
    arr.push({
      fechaHora: formatDateTimeAR(hr.createdAt),
      usuario: hr.usuarioNombre,
      rol:
        hr.rol === 'Administración'
          ? 'Administración'
          : hr.rol === 'Depósito'
            ? 'Depósito'
            : hr.rol === 'Ventas'
              ? 'Ventas'
              : 'Ventas / Depósito',
      accion: hr.accion
    });
    histByPedido.set(hr.pedidoId, arr);
  }

  const asigByPedido = new Map<string, PedidoAsignacion[]>();
  for (const row of asignacionesRows) {
    const a = row.asig;
    const arr = asigByPedido.get(a.pedidoId) ?? [];
    arr.push({
      id: a.id,
      pedidoId: a.pedidoId,
      usuarioId: a.usuarioId,
      usuarioNombre: row.usuarioNombre ?? 'Cuenta',
      usuarioRol: row.usuarioRol ?? 'DEPOSITO',
      enviadoPor: a.enviadoPor ?? null,
      enviadoPorNombre: a.enviadoPorNombre,
      notaEnvio: a.notaEnvio,
      prioridad: a.prioridad,
      vistoAt: a.vistoAt ? a.vistoAt.getTime() : null,
      requiereRelectura: a.requiereRelectura,
      createdAt: a.createdAt.getTime(),
      updatedAt: a.updatedAt.getTime()
    });
    asigByPedido.set(a.pedidoId, arr);
  }

  const chequesByPedido = new Map<string, ChequePedido[]>();
  for (const cr of chequesRows) {
    const arr = chequesByPedido.get(cr.pedidoId) ?? [];
    arr.push({
      id: cr.id,
      monto: fromNumericString(cr.monto),
      tipo: cr.tipo === 'ECHEQ' ? 'ECHEQ' : 'FISICO',
      numeroCheque: cr.numeroCheque,
      banco: cr.banco,
      emisor: cr.emisor,
      fechaRecepcion: cr.fechaRecepcion,
      fechaAcreditacion: cr.fechaAcreditacion,
      estado: cr.estado,
      acreditadoAt: cr.acreditadoAt ? cr.acreditadoAt.toISOString() : undefined,
      motivoRechazo: cr.motivoRechazo,
      observaciones: cr.observaciones,
      origenCarga: cr.origenCarga,
      recibidoAt: cr.recibidoAt ? cr.recibidoAt.toISOString() : undefined,
      recibidoPor: cr.recibidoPor || undefined,
      tieneComprobante: cr.tieneComprobante,
      createdAt: cr.createdAt.toISOString()
    });
    chequesByPedido.set(cr.pedidoId, arr);
  }

  const pagosByPedido = new Map<string, PagoPedido[]>();
  for (const pgr of pagosRows) {
    const arr = pagosByPedido.get(pgr.pedidoId) ?? [];
    arr.push({
      id: pgr.id,
      ...(pgr.clientRequestId ? { clientRequestId: pgr.clientRequestId } : {}),
      fechaPago: pgr.fechaPago,
      monto: fromNumericString(pgr.monto),
      medio: pgr.medio,
      cuentaDestino: pgr.cuentaDestino,
      referencia: pgr.referencia,
      observaciones: pgr.observaciones,
      estado: pgr.estado,
      motivoAnulacion: pgr.motivoAnulacion,
      ...(pgr.anuladoAt ? { anuladoAt: pgr.anuladoAt.toISOString() } : {}),
      ...(pgr.anuladoPor ? { anuladoPor: pgr.anuladoPor } : {}),
      origenCarga: pgr.origenCarga,
      pagoOnlineId: pgr.pagoOnlineId ?? null,
      tieneComprobante: Boolean(pgr.comprobanteStorageKey),
      comprobanteMimeType: pgr.comprobanteMimeType ?? null,
      ...(pgr.comprobanteNombreArchivo ? { comprobanteNombreArchivo: pgr.comprobanteNombreArchivo } : {}),
      creadoPorNombre: pgr.creadoPorNombre,
      createdAt: pgr.createdAt.toISOString()
    });
    pagosByPedido.set(pgr.pedidoId, arr);
  }

  const result = pedidoRows.map((pr) => {
    const override =
      pr.totalFacturadoOverride !== null ? fromNumericString(pr.totalFacturadoOverride) : undefined;
    const pedCheques = chequesByPedido.get(pr.id);
    const pedPagos = pagosByPedido.get(pr.id);
    const legacyChequeAmt = fromNumericString(pr.montoCheque);
    const useLegacyNoRows = (!pedCheques || pedCheques.length === 0) && legacyChequeAmt > 0;
    const rawAbonado = fromNumericString(pr.montoAbonado);
    const rawDirecto = fromNumericString(pr.montoAbonadoDirecto);
    const directoFallback =
      rawDirecto === 0 && rawAbonado > 0 && (!pedCheques || pedCheques.length === 0)
        ? rawAbonado
        : rawDirecto;
    const incluirPagos =
      pedPagos && pedPagos.length > 0
        ? { pagos: ordenarPagosPedido(pedPagos) }
        : directoFallback === 0
          ? { pagos: [] as PagoPedido[] }
          : {};

    const base: PedidoBase = {
      id: pr.id,
      numeroPedido: pr.numeroPedido,
      cliente: pr.cliente,
      vendedor: pr.vendedor,
      whatsapp: pr.whatsapp,
      fechaPedido: pr.fechaPedido,
      despachoPrevisto: pr.despachoPrevisto ?? '',
      fechaDespacho: pr.fechaDespacho ?? undefined,
      fechaEntrega: pr.fechaEntrega ?? undefined,
      lineas: lineasByPedido.get(pr.id) ?? [],
      descuentoPorc: fromNumericString(pr.descuentoPorc),
      medioPago: pr.medioPago,
      montoAbonado: rawAbonado,
      montoAbonadoDirecto: directoFallback,
      montoCheque: legacyChequeAmt,
      chequeAcreditado: pr.chequeAcreditado,
      fechaRecepcionCheque: pr.fechaRecepcionCheque ?? '',
      fechaAcreditacionCheque: pr.fechaAcreditacionCheque ?? '',
      detalleCheque: pr.detalleCheque,
      ...(useLegacyNoRows ? {} : { cheques: pedCheques ?? [] }),
      ...incluirPagos,
      estadoArmado: pr.estadoArmado,
      estadoEnvio: pr.estadoEnvio,
      transporte: pr.transporte,
      nroSeguimiento: pr.nroSeguimiento,
      observaciones: pr.observaciones,
      createdBy: pr.createdBy ?? null,
      incidenciaDeposito: pr.incidenciaDeposito,
      incidenciaAt: pr.incidenciaAt ? pr.incidenciaAt.getTime() : null,
      incidenciaPor: pr.incidenciaPor,
      asignaciones: asigByPedido.get(pr.id) ?? [],
      version: pr.version,
      deletedAt: pr.deletedAt ? pr.deletedAt.toISOString() : null,
      createdAt: pr.createdAt.getTime(),
      updatedAt: pr.updatedAt.getTime(),
      historial: histByPedido.get(pr.id) ?? [],
      detalleManualImportado: pr.detalleManualImportado ?? undefined,
      totalFacturadoOverride: override,
      clienteId: pr.clienteId ?? null,
      origen: pr.origen ?? 'ERP',
      checkoutIdempotencyKey: pr.checkoutIdempotencyKey ?? null,
      checkoutPayloadHash: pr.checkoutPayloadHash ?? null
    };
    return recalcularPedido(base);
  });

  return sortPedidos(result);
};

type DbQueryExecutor = Pick<ReturnType<typeof getDb>, 'select'>;

export const fetchRelacionesPedidosExported = async (
  dbOrTx: DbQueryExecutor,
  ids: ReadonlyArray<string>
) => fetchRelacionesPedidos(dbOrTx, ids);

const fetchRelacionesPedidos = async (dbOrTx: DbQueryExecutor, ids: ReadonlyArray<string>) => {
  if (ids.length === 0) {
    return {
      lineasRows: [] as Array<typeof pedidoLineas.$inferSelect>,
      historialRows: [] as Array<typeof pedidoHistorial.$inferSelect>,
      asignacionesRows: [] as Array<{
        asig: typeof pedidoAsignaciones.$inferSelect;
        usuarioNombre: string | null;
        usuarioRol: RolUsuario | null;
      }>,
      chequesRows: [] as Array<typeof pedidoCheques.$inferSelect>,
      pagosRows: [] as Array<typeof pedidoPagos.$inferSelect>
    };
  }
  const idArr = [...ids];
  const [lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows] = await Promise.all([
    dbOrTx
      .select()
      .from(pedidoLineas)
      .where(inArray(pedidoLineas.pedidoId, idArr))
      .orderBy(asc(pedidoLineas.orden), asc(pedidoLineas.idLinea)),
    dbOrTx
      .select()
      .from(pedidoHistorial)
      .where(inArray(pedidoHistorial.pedidoId, idArr))
      .orderBy(desc(pedidoHistorial.createdAt)),
    dbOrTx
      .select({
        asig: pedidoAsignaciones,
        usuarioNombre: usuarios.nombre,
        usuarioRol: usuarios.rol
      })
      .from(pedidoAsignaciones)
      .leftJoin(usuarios, eq(pedidoAsignaciones.usuarioId, usuarios.id))
      .where(inArray(pedidoAsignaciones.pedidoId, idArr)),
    dbOrTx
      .select()
      .from(pedidoCheques)
      .where(inArray(pedidoCheques.pedidoId, idArr))
      .orderBy(
        asc(pedidoCheques.estado),
        asc(pedidoCheques.fechaAcreditacion),
        asc(pedidoCheques.createdAt)
      ),
    dbOrTx
      .select()
      .from(pedidoPagos)
      .where(inArray(pedidoPagos.pedidoId, idArr))
      .orderBy(desc(pedidoPagos.fechaPago), desc(pedidoPagos.createdAt))
  ]);
  return { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows };
};

const attachLocalAsignaciones = (
  pedidosList: ReadonlyArray<Pedido>,
  allAsig: ReadonlyArray<PedidoAsignacion>
): Pedido[] => {
  const byPedido = new Map<string, PedidoAsignacion[]>();
  for (const a of allAsig) {
    const arr = byPedido.get(a.pedidoId) ?? [];
    arr.push(a);
    byPedido.set(a.pedidoId, arr);
  }
  return pedidosList.map((p) => {
    const tieneChequesArr = Array.isArray(p.cheques);
    const useLegacyNoRows = !tieneChequesArr && p.montoCheque > 0;
    const directo =
      p.montoAbonadoDirecto !== undefined
        ? p.montoAbonadoDirecto
        : Math.max(
            0,
            p.montoAbonado -
              (tieneChequesArr
                ? fromCents(
                    p.cheques!.reduce(
                      (acc, c) => acc + (c.estado === 'ACREDITADO' ? toCents(c.monto) : 0),
                      0
                    )
                  )
                : 0)
          );
    const tienePagosArr = Array.isArray(p.pagos);
    return recalcularPedido({
      ...p,
      montoAbonadoDirecto: directo,
      ...(useLegacyNoRows ? {} : { cheques: p.cheques ?? [] }),
      ...(tienePagosArr ? { pagos: ordenarPagosPedido(p.pagos!) } : directo === 0 ? { pagos: [] } : {}),
      asignaciones: byPedido.get(p.id) ?? []
    });
  });
};

export const listarPedidosDal = async (): Promise<Pedido[]> => {
  const session = await requireSession();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const activos = attachLocalAsignaciones(
      store.pedidos.filter((p) => !p.deletedAt),
      store.pedidoAsignaciones
    );
    const visibles = activos
      .filter((p) => isPedidoVisibleForSession(p, session))
      .map((p) => sanitizePedidoForRole(p, session.rol, session.userId));
    return sortPedidos(visibles);
  }

  const db = getDb();
  const pedidoRows = await db
    .select()
    .from(pedidos)
    .where(isNull(pedidos.deletedAt))
    .orderBy(desc(pedidos.createdAt));

  if (pedidoRows.length === 0) return [];
  const ids = pedidoRows.map((p) => p.id);

  const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } = await fetchRelacionesPedidos(db, ids);

  const mapped = mapDbRowsToPedidos(
    pedidoRows,
    lineasRows,
    historialRows,
    asignacionesRows,
    chequesRows,
    pagosRows
  );
  return mapped
    .filter((p) => isPedidoVisibleForSession(p, session))
    .map((p) => sanitizePedidoForRole(p, session.rol, session.userId));
};

export const obtenerPedidoPorIdDal = async (id: string): Promise<Pedido | null> => {
  const session = await requireSession();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const found = store.pedidos.find((p) => p.id === id && !p.deletedAt);
    if (!found) return null;
    const withAsig = attachLocalAsignaciones([found], store.pedidoAsignaciones)[0]!;
    if (!isPedidoVisibleForSession(withAsig, session)) {
      throw new AuthError('No tenés acceso a este pedido.', 403);
    }
    return sanitizePedidoForRole(withAsig, session.rol, session.userId);
  }

  const db = getDb();
  const pedidoRows = await db
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, id), isNull(pedidos.deletedAt)))
    .limit(1);

  if (pedidoRows.length === 0) return null;
  const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } = await fetchRelacionesPedidos(db, [id]);

  const ped = mapDbRowsToPedidos(
    pedidoRows,
    lineasRows,
    historialRows,
    asignacionesRows,
    chequesRows,
    pagosRows
  )[0];
  if (!ped) return null;
  if (!isPedidoVisibleForSession(ped, session)) {
    throw new AuthError('No tenés acceso a este pedido.', 403);
  }
  return sanitizePedidoForRole(ped, session.rol, session.userId);
};

export const obtenerPedidosPorIdsDal = async (ids: ReadonlyArray<string>): Promise<Pedido[]> => {
  const session = await requireSession();
  if (ids.length === 0) return [];

  if (isLocalFallbackMode()) {
    const idSet = new Set(ids);
    const store = readLocalStore();
    const matched = attachLocalAsignaciones(
      store.pedidos.filter((p) => !p.deletedAt && idSet.has(p.id)),
      store.pedidoAsignaciones
    );
    return sortPedidos(
      matched
        .filter((p) => isPedidoVisibleForSession(p, session))
        .map((p) => sanitizePedidoForRole(p, session.rol, session.userId))
    );
  }

  const db = getDb();
  const pedidoRows = await db
    .select()
    .from(pedidos)
    .where(and(inArray(pedidos.id, [...ids]), isNull(pedidos.deletedAt)))
    .orderBy(desc(pedidos.createdAt));
  if (pedidoRows.length === 0) return [];

  const foundIds = pedidoRows.map((p) => p.id);
  const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } = await fetchRelacionesPedidos(db, foundIds);

  return mapDbRowsToPedidos(pedidoRows, lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows)
    .filter((p) => isPedidoVisibleForSession(p, session))
    .map((p) => sanitizePedidoForRole(p, session.rol, session.userId));
};

export const getSyncStatusDal = async (): Promise<SyncStatusResult> => {
  const session = await requireSession();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const visibles = attachLocalAsignaciones(
      store.pedidos.filter((p) => !p.deletedAt),
      store.pedidoAsignaciones
    ).filter((p) => isPedidoVisibleForSession(p, session));

    const maxPed = visibles.reduce((acc, p) => Math.max(acc, p.updatedAt), 0);
    const maxAsig = visibles.reduce(
      (acc, p) => Math.max(acc, ...p.asignaciones.map((a) => a.updatedAt)),
      0
    );
    const maxCat = store.productosCustom.reduce((acc, c) => Math.max(acc, c.updatedAt), 0);
    const maxGuia = store.guiasExpreso.reduce((acc, g) => Math.max(acc, g.updatedAt), 0);
    const maxPago = store.comprobantesPagos.reduce((acc, c) => Math.max(acc, c.updatedAt), 0);
    const asigCount = visibles.reduce((acc, p) => acc + p.asignaciones.length, 0);
    const chequesCount = visibles.reduce((acc, p) => acc + (p.cheques?.length ?? 0), 0);
    const pagosCount = visibles.reduce((acc, p) => acc + (p.pagos?.length ?? 0), 0);
    const maxUpdatedAt = Math.max(maxPed, maxAsig, maxCat, maxGuia, maxPago);
    const fingerprint = `${visibles.length}:${asigCount}:${chequesCount}:${pagosCount}:${store.productosCustom.length}:${store.guiasExpreso.length}:${maxUpdatedAt}`;
    return { maxUpdatedAt, activeCount: visibles.length, fingerprint };
  }

  const db = getDb();
  const [pedRows, asigRows, catRows, chequeRows, guiaRows, pagoRows] = await Promise.all([
    db
      .select({
        maxUpdated: sql<Date | null>`max(${pedidos.updatedAt})`,
        count: sql<number>`count(*)::int`
      })
      .from(pedidos)
      .where(isNull(pedidos.deletedAt)),
    session.rol === 'ADMIN'
      ? db
          .select({
            maxUpdated: sql<Date | null>`max(${pedidoAsignaciones.updatedAt})`,
            count: sql<number>`count(*)::int`
          })
          .from(pedidoAsignaciones)
      : db
          .select({
            maxUpdated: sql<Date | null>`max(${pedidoAsignaciones.updatedAt})`,
            count: sql<number>`count(*)::int`
          })
          .from(pedidoAsignaciones)
          .where(eq(pedidoAsignaciones.usuarioId, session.userId)),
    db
      .select({
        maxUpdated: sql<Date | null>`max(${productosCustom.updatedAt})`,
        count: sql<number>`count(*)::int`
      })
      .from(productosCustom),
    db
      .select({
        maxUpdated: sql<Date | null>`max(${pedidoCheques.updatedAt})`,
        count: sql<number>`count(*)::int`
      })
      .from(pedidoCheques),
    db
      .select({
        maxUpdated: sql<Date | null>`max(${guiasExpreso.updatedAt})`,
        count: sql<number>`count(*)::int`
      })
      .from(guiasExpreso),
    db
      .select({
        maxUpdated: sql<Date | null>`max(${pedidoPagos.updatedAt})`,
        count: sql<number>`count(*)::int`
      })
      .from(pedidoPagos)
  ]);

  const maxPed = pedRows[0]?.maxUpdated ? new Date(pedRows[0].maxUpdated).getTime() : 0;
  const maxAsig = asigRows[0]?.maxUpdated ? new Date(asigRows[0].maxUpdated).getTime() : 0;
  const maxCat = catRows[0]?.maxUpdated ? new Date(catRows[0].maxUpdated).getTime() : 0;
  const maxChq = chequeRows[0]?.maxUpdated ? new Date(chequeRows[0].maxUpdated).getTime() : 0;
  const maxGuia = guiaRows[0]?.maxUpdated ? new Date(guiaRows[0].maxUpdated).getTime() : 0;
  const maxPg = pagoRows[0]?.maxUpdated ? new Date(pagoRows[0].maxUpdated).getTime() : 0;
  const maxUpdatedAt = Math.max(maxPed, maxAsig, maxCat, maxChq, maxGuia, maxPg);
  const pCount = pedRows[0]?.count ?? 0;
  const aCount = asigRows[0]?.count ?? 0;
  const cCount = catRows[0]?.count ?? 0;
  const qCount = chequeRows[0]?.count ?? 0;
  const gCount = guiaRows[0]?.count ?? 0;
  const pgCount = pagoRows[0]?.count ?? 0;
  return {
    maxUpdatedAt,
    activeCount: pCount,
    fingerprint: `${pCount}:${aCount}:${qCount}:${pgCount}:${cCount}:${gCount}:${maxUpdatedAt}`
  };
};

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

const normalizarChequeInput = (input: ChequeInput, hoy: string): ChequePedido => {
  const montoCents = toCents(input.monto);
  if (montoCents <= 0) {
    throw new Error('Cada cheque debe tener un monto mayor a $0.');
  }
  const fechaRecepcion = (input.fechaRecepcion ?? '').trim() || hoy;
  if (!ISO_DATE_REGEX.test(fechaRecepcion)) {
    throw new Error(`Fecha de recepción de cheque inválida (${fechaRecepcion}).`);
  }
  const fechaAcreditacion = (input.fechaAcreditacion ?? '').trim() || addDaysISO(fechaRecepcion, 30);
  if (!ISO_DATE_REGEX.test(fechaAcreditacion)) {
    throw new Error(`Fecha de acreditación de cheque inválida (${fechaAcreditacion}).`);
  }
  return {
    id: randomUUID(),
    monto: fromCents(montoCents),
    tipo: input.tipo === 'ECHEQ' ? 'ECHEQ' : 'FISICO',
    numeroCheque: (input.numeroCheque ?? '').trim(),
    banco: (input.banco ?? '').trim(),
    emisor: (input.emisor ?? '').trim(),
    fechaRecepcion,
    fechaAcreditacion,
    estado: 'PENDIENTE',
    motivoRechazo: '',
    observaciones: (input.observaciones ?? '').trim()
  };
};

const calcularCoberturaChequesCents = (
  directoCents: number,
  cheques: ReadonlyArray<ChequePedido>
): { acreditadosCents: number; pendientesCents: number; cubiertoCents: number } => {
  let acreditadosCents = 0;
  let pendientesCents = 0;
  for (const c of cheques) {
    if (c.estado === 'ACREDITADO') {
      acreditadosCents += toCents(c.monto);
    } else if (c.estado === 'PENDIENTE') {
      pendientesCents += toCents(c.monto);
    }
  }
  return {
    acreditadosCents,
    pendientesCents,
    cubiertoCents: directoCents + acreditadosCents + pendientesCents
  };
};

const assertSinExcesoCheques = (
  directoCents: number,
  cheques: ReadonlyArray<ChequePedido>,
  totalFacturadoCents: number,
  contexto = 'Los cheques superan el saldo del pedido'
): void => {
  const { cubiertoCents } = calcularCoberturaChequesCents(directoCents, cheques);
  if (cubiertoCents > totalFacturadoCents) {
    const exceso = fromCents(cubiertoCents - totalFacturadoCents);
    throw new Error(`${contexto} por ${formatARS(exceso)}.`);
  }
};

const toChequeDbInsertRow = (pedidoId: string, c: ChequePedido) => ({
  id: c.id,
  pedidoId,
  monto: toNumericString(c.monto),
  tipo: c.tipo,
  numeroCheque: c.numeroCheque,
  banco: c.banco,
  emisor: c.emisor,
  fechaRecepcion: c.fechaRecepcion,
  fechaAcreditacion: c.fechaAcreditacion,
  estado: c.estado,
  acreditadoAt: c.acreditadoAt ? new Date(c.acreditadoAt) : null,
  motivoRechazo: c.motivoRechazo,
  observaciones: c.observaciones
});

const MEDIOS_LEDGER_VALIDOS = new Set<MedioPagoLedger>([
  'TRANSFERENCIA',
  'EFECTIVO',
  'QR_MODO',
  'TARJETA',
  'RETENCION_NC'
]);

const CUENTAS_DESTINO_VALIDAS = new Set<CuentaDestinoPago>([
  'Santander',
  'Supervielle',
  'Caja Belgrano',
  'Otra'
]);

const normalizarPagoInput = (
  input: PagoPedidoInput,
  hoy: string,
  nowMs: number,
  creadoPorNombre: string,
  origenCarga: OrigenCargaPago = 'ERP',
  pagoOnlineId: string | null = null
): PagoPedido => {
  const monto = fromCents(toCents(input.monto));
  if (!Number.isFinite(monto) || monto <= 0) {
    throw new Error('El monto del cobro debe ser mayor a $0.');
  }
  const medio: MedioPagoLedger = MEDIOS_LEDGER_VALIDOS.has(input.medio)
    ? input.medio
    : 'TRANSFERENCIA';
  const cuentaDefault: CuentaDestinoPago = medio === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander';
  const cuentaDestino: CuentaDestinoPago = CUENTAS_DESTINO_VALIDAS.has(input.cuentaDestino)
    ? input.cuentaDestino
    : cuentaDefault;
  const fechaPago = /^\d{4}-\d{2}-\d{2}$/.test((input.fechaPago ?? '').trim())
    ? input.fechaPago.trim()
    : hoy;
  const clientRequestId = (input.clientRequestId ?? '').trim() || randomUUID();

  return {
    id: randomUUID(),
    clientRequestId,
    pagoOnlineId,
    fechaPago,
    monto,
    medio,
    cuentaDestino,
    referencia: (input.referencia ?? '').trim().slice(0, 120),
    observaciones: (input.observaciones ?? '').trim().slice(0, 300),
    estado: 'ACREDITADO',
    motivoAnulacion: '',
    origenCarga,
    creadoPorNombre,
    tieneComprobante: false,
    createdAt: new Date(nowMs).toISOString()
  };
};

const toPagoDbInsertRow = (
  p: PagoPedido,
  pedidoId: string,
  creadoPorId: string | null = null
) => ({
  id: p.id,
  pedidoId,
  clientRequestId: p.clientRequestId ?? null,
  pagoOnlineId: p.pagoOnlineId ?? null,
  fechaPago: p.fechaPago,
  monto: toNumericString(p.monto),
  medio: p.medio,
  cuentaDestino: p.cuentaDestino,
  referencia: p.referencia,
  observaciones: p.observaciones,
  estado: p.estado,
  origenCarga: p.origenCarga,
  motivoAnulacion: p.motivoAnulacion,
  anuladoAt: p.anuladoAt ? new Date(p.anuladoAt) : null,
  anuladoPor: p.anuladoPor ?? '',
  creadoPorId,
  creadoPorNombre: p.creadoPorNombre
});

export const crearPedidoDal = async (input: CrearPedidoInput): Promise<Pedido> => {
  const session = await requireSession();
  if (isDepositoRole(session.rol)) {
    throw new AuthError('Las cuentas de Depósito no pueden crear pedidos.', 403);
  }
  const esAdmin = session.rol === 'ADMIN';

  if (!esAdmin) {
    if (
      input.medioPago !== 'Sin pagar' ||
      input.montoAbonado > 0 ||
      (input.montoAbonadoDirecto ?? 0) > 0 ||
      input.montoCheque > 0 ||
      (input.cheques && input.cheques.length > 0) ||
      (input.pagosIniciales && input.pagosIniciales.length > 0) ||
      input.descuentoPorc > 0
    ) {
      throw new AuthError('Solo Administración puede registrar pagos, cheques o descuentos.', 403);
    }
  }

  const customCatalogo = await listarProductosCustomDal(false);
  const lineasSeguras = sanitizarLineasContraCatalogo(input.lineas, customCatalogo);
  if (lineasSeguras.length === 0) {
    throw new Error('El pedido debe tener al menos un artículo.');
  }

  const hoy = getTodayISO();
  const ahora = Date.now();
  const rolLabel = rolUsuarioToLabel(session.rol);

  const chequesNormalizados: ChequePedido[] =
    esAdmin && input.cheques && input.cheques.length > 0
      ? input.cheques.map((c) => normalizarChequeInput(c, hoy))
      : esAdmin && input.medioPago === 'Cheque' && toCents(input.montoCheque) > 0
        ? [
            normalizarChequeInput(
              {
                monto: input.montoCheque,
                tipo: 'FISICO',
                numeroCheque: '',
                banco: '',
                emisor: '',
                fechaRecepcion: input.fechaRecepcionCheque || hoy,
                fechaAcreditacion:
                  input.fechaAcreditacionCheque || addDaysISO(input.fechaRecepcionCheque || hoy, 30),
                observaciones: input.detalleCheque.trim()
              },
              hoy
            )
          ]
        : [];

  const directoLegacyInicial = esAdmin
    ? fromCents(Math.max(0, toCents(input.montoAbonadoDirecto ?? input.montoAbonado)))
    : 0;

  const construirPagosIniciales = (): PagoPedido[] => {
    if (!esAdmin) return [];
    if (input.pagosIniciales && input.pagosIniciales.length > 0) {
      const seenReqIds = new Set<string>();
      return ordenarPagosPedido(
        input.pagosIniciales
          .filter((item) => toCents(item.monto) > 0)
          .map((item) => {
            const norm = normalizarPagoInput(item, hoy, ahora, session.nombre, 'ERP');
            if (norm.clientRequestId && seenReqIds.has(norm.clientRequestId)) {
              throw new Error('Pagos iniciales duplicados en la solicitud.');
            }
            if (norm.clientRequestId) seenReqIds.add(norm.clientRequestId);
            return norm;
          })
      );
    }
    if (toCents(directoLegacyInicial) > 0) {
      return [
        normalizarPagoInput(
          {
            fechaPago: input.fechaPedido || hoy,
            monto: directoLegacyInicial,
            medio: 'TRANSFERENCIA',
            cuentaDestino: 'Santander',
            referencia: '',
            observaciones: 'Cobro inicial al crear pedido'
          },
          hoy,
          ahora,
          session.nombre,
          'ERP'
        )
      ];
    }
    return [];
  };

  const pagosPreview = construirPagosIniciales();
  const directoInicial =
    pagosPreview.length > 0
      ? fromCents(pagosPreview.reduce((acc, pg) => acc + toCents(pg.monto), 0))
      : directoLegacyInicial;

  const baseComun = (id: string, numeroPedido: string, pagosForPedido: PagoPedido[]): PedidoBase => ({
    id,
    numeroPedido,
    cliente: input.cliente.trim(),
    vendedor: input.vendedor,
    whatsapp: input.whatsapp.trim(),
    fechaPedido: input.fechaPedido || hoy,
    despachoPrevisto: input.despachoPrevisto || addDaysISO(hoy, 5),
    lineas: lineasSeguras,
    descuentoPorc: esAdmin ? input.descuentoPorc : 0,
    medioPago: esAdmin
      ? pagosForPedido.length > 0 && input.medioPago === 'Sin pagar'
        ? 'Transferencia / Efectivo'
        : input.medioPago
      : 'Sin pagar',
    montoAbonado: directoInicial,
    montoAbonadoDirecto: directoInicial,
    montoCheque: esAdmin ? input.montoCheque : 0,
    chequeAcreditado: false,
    fechaRecepcionCheque: esAdmin && input.medioPago === 'Cheque' ? input.fechaRecepcionCheque : '',
    fechaAcreditacionCheque: esAdmin && input.medioPago === 'Cheque' ? input.fechaAcreditacionCheque : '',
    detalleCheque: esAdmin && input.medioPago === 'Cheque' ? input.detalleCheque.trim() : '',
    cheques: chequesNormalizados,
    pagos: pagosForPedido,
    estadoArmado: 'Por armar',
    estadoEnvio: 'Pendiente',
    transporte: '',
    nroSeguimiento: '',
    observaciones: input.observaciones.trim(),
    createdBy: session.userId,
    incidenciaDeposito: '',
    incidenciaAt: null,
    incidenciaPor: '',
    asignaciones: [],
    version: 1,
    deletedAt: null,
    createdAt: ahora,
    updatedAt: ahora,
    historial: [
      {
        fechaHora: formatNowDateTime(),
        usuario: session.nombre,
        rol: rolLabel,
        accion:
          pagosForPedido.length > 0 && chequesNormalizados.length > 0
            ? `Creó el pedido #${numeroPedido} con ${pagosForPedido.length} cobro(s) y ${chequesNormalizados.length} cheque(s)`
            : pagosForPedido.length > 0
              ? `Creó el pedido #${numeroPedido} con ${pagosForPedido.length} cobro${pagosForPedido.length === 1 ? '' : 's'} (${formatARS(directoInicial)})`
              : chequesNormalizados.length > 0
                ? `Creó el pedido #${numeroPedido} con ${chequesNormalizados.length} cheque${chequesNormalizados.length === 1 ? '' : 's'}`
                : `Creó el pedido #${numeroPedido}`
      }
    ]
  });

  if (esAdmin && chequesNormalizados.length > 0) {
    const preview = recalcularPedido(baseComun('preview', '0000', pagosPreview));
    assertSinExcesoCheques(
      toCents(directoInicial),
      chequesNormalizados,
      toCents(preview.totalFacturado),
      'La suma de cobro directo y cheques supera el total del pedido'
    );
  }

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const maxActual = store.pedidos.reduce((acc, p) => {
      const n = parseInt(p.numeroPedido.replace(/\D/g, ''), 10);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, store.nextNumeroSeq);
    const nextSeq = maxActual + 1;
    const numeroPedido = String(nextSeq).padStart(4, '0');
    store.nextNumeroSeq = nextSeq;

    const nuevoId = randomUUID();
    const pagosLocal = construirPagosIniciales();
    const nuevo = recalcularPedido(baseComun(nuevoId, numeroPedido, pagosLocal));
    store.pedidos.unshift(nuevo);
    writeLocalStore(store);
    return nuevo;
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const seqRes = await tx.execute(sql`SELECT nextval('public.pedidos_numero_seq')::bigint AS num`);
    const rawNum = Number((seqRes[0] as { num?: string | number } | undefined)?.num ?? 1);
    const numeroPedido = String(rawNum).padStart(4, '0');

    const nuevoId = randomUUID();
    const pagosDb = construirPagosIniciales();
    const nuevo = recalcularPedido(baseComun(nuevoId, numeroPedido, pagosDb));

    await tx.insert(pedidos).values({
      id: nuevo.id,
      numeroPedido: nuevo.numeroPedido,
      cliente: nuevo.cliente,
      vendedor: nuevo.vendedor,
      whatsapp: nuevo.whatsapp,
      fechaPedido: nuevo.fechaPedido,
      despachoPrevisto: nuevo.despachoPrevisto || null,
      descuentoPorc: toNumericString(nuevo.descuentoPorc),
      subtotalNeto: toNumericString(nuevo.subtotalNeto),
      montoDescuento: toNumericString(nuevo.montoDescuento),
      baseImponible: toNumericString(nuevo.baseImponible),
      iva21: toNumericString(nuevo.iva21),
      totalFacturado: toNumericString(nuevo.totalFacturado),
      totalFacturadoOverride: null,
      medioPago: nuevo.medioPago,
      montoAbonado: toNumericString(nuevo.montoAbonado),
      montoAbonadoDirecto: toNumericString(nuevo.montoAbonadoDirecto ?? directoInicial),
      montoCheque: toNumericString(nuevo.montoCheque),
      chequeAcreditado: nuevo.chequeAcreditado,
      fechaRecepcionCheque: nuevo.fechaRecepcionCheque || null,
      fechaAcreditacionCheque: nuevo.fechaAcreditacionCheque || null,
      detalleCheque: nuevo.detalleCheque,
      saldoPendiente: toNumericString(nuevo.saldoPendiente),
      deudaSinRespaldo: toNumericString(nuevo.deudaSinRespaldo),
      estadoPago: nuevo.estadoPago,
      estadoArmado: nuevo.estadoArmado,
      estadoEnvio: nuevo.estadoEnvio,
      transporte: nuevo.transporte,
      nroSeguimiento: nuevo.nroSeguimiento,
      observaciones: nuevo.observaciones,
      createdBy: session.userId,
      incidenciaDeposito: '',
      incidenciaPor: '',
      version: 1
    });

    if (nuevo.cheques && nuevo.cheques.length > 0) {
      await tx
        .insert(pedidoCheques)
        .values(nuevo.cheques.map((c) => toChequeDbInsertRow(nuevo.id, c)));
    }

    if (nuevo.pagos && nuevo.pagos.length > 0) {
      await tx
        .insert(pedidoPagos)
        .values(nuevo.pagos.map((pg) => toPagoDbInsertRow(pg, nuevo.id, session.userId)));
    }

    await tx.insert(pedidoLineas).values(
      nuevo.lineas.map((l, idx) => ({
        pedidoId: nuevo.id,
        idLinea: l.idLinea,
        idGrupo: l.idGrupo,
        orden: typeof l.orden === 'number' && Number.isFinite(l.orden) ? l.orden : idx,
        nombreProducto: l.nombreProducto,
        rubro: l.rubro,
        precioUnitarioNeto: toNumericString(l.precioUnitarioNeto),
        cantidadTotal: l.cantidadTotal,
        notaCliente: l.notaCliente,
        estado: l.estado,
        requiereRevision: l.requiereRevision,
        motivoRevision: l.motivoRevision ?? null,
        desgloseJson: l.desglose
      }))
    );

    await tx.insert(pedidoHistorial).values({
      pedidoId: nuevo.id,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion:
        nuevo.pagos && nuevo.pagos.length > 0 && chequesNormalizados.length > 0
          ? `Creó el pedido #${numeroPedido} con ${nuevo.pagos.length} cobro(s) y ${chequesNormalizados.length} cheque(s)`
          : nuevo.pagos && nuevo.pagos.length > 0
            ? `Creó el pedido #${numeroPedido} con ${nuevo.pagos.length} cobro${nuevo.pagos.length === 1 ? '' : 's'} (${formatARS(directoInicial)})`
            : chequesNormalizados.length > 0
              ? `Creó el pedido #${numeroPedido} con ${chequesNormalizados.length} cheque${chequesNormalizados.length === 1 ? '' : 's'}`
              : `Creó el pedido #${numeroPedido}`
    });

    return nuevo;
  });
};

const applyPatchToPedido = (
  actual: Pedido,
  patch: PatchPedidoInput,
  actorNombre: string,
  actorRol: ReturnType<typeof rolUsuarioToLabel>,
  motivo: string,
  customCatalogo: ReadonlyArray<ProductoCustomRecord>
): Pedido => {
  const hoy = getTodayISO();
  const nextLineas = patch.lineas
    ? sanitizarLineasContraCatalogo(patch.lineas, customCatalogo, actual.lineas)
    : actual.lineas;
  const faltantesSiguiente = nextLineas.filter((l) => l.requiereRevision || l.estado !== 'OK').length;

  if (
    faltantesSiguiente > 0 &&
    (patch.estadoArmado === 'Listo' || patch.estadoEnvio === 'Despachado' || patch.estadoEnvio === 'Entregado')
  ) {
    throw new Error(
      'No se puede marcar como Listo, Despachado ni Entregado mientras falte definir talle o color.'
    );
  }

  let nextEstadoArmado: EstadoArmado =
    patch.estadoArmado !== undefined ? patch.estadoArmado : actual.estadoArmado;
  const nextEstadoEnvio = patch.estadoEnvio ?? actual.estadoEnvio;
  let nextFechaDespacho = patch.fechaDespacho !== undefined ? patch.fechaDespacho : actual.fechaDespacho;
  let nextFechaEntrega = patch.fechaEntrega !== undefined ? patch.fechaEntrega : actual.fechaEntrega;

  if (patch.estadoEnvio === 'Despachado') {
    if (faltantesSiguiente === 0 && (nextEstadoArmado === 'Por armar' || nextEstadoArmado === 'En armado')) {
      nextEstadoArmado = 'Listo';
    }
    if (!nextFechaDespacho) nextFechaDespacho = hoy;
    if (patch.fechaEntrega === undefined) nextFechaEntrega = '';
  } else if (patch.estadoEnvio === 'Entregado') {
    if (faltantesSiguiente === 0) {
      nextEstadoArmado = 'Listo';
    }
    if (!nextFechaDespacho) nextFechaDespacho = hoy;
    if (!nextFechaEntrega) nextFechaEntrega = hoy;
  } else if (patch.estadoEnvio === 'Pendiente') {
    if (patch.fechaDespacho === undefined) nextFechaDespacho = '';
    if (patch.fechaEntrega === undefined) nextFechaEntrega = '';
  }

  let nextFechaAcreditacionCheque =
    patch.fechaAcreditacionCheque !== undefined ? patch.fechaAcreditacionCheque : actual.fechaAcreditacionCheque;
  if (
    patch.fechaRecepcionCheque !== undefined &&
    /^\d{4}-\d{2}-\d{2}$/.test(patch.fechaRecepcionCheque) &&
    patch.fechaAcreditacionCheque === undefined
  ) {
    nextFechaAcreditacionCheque = addDaysISO(patch.fechaRecepcionCheque, 30);
  }

  const evento: HistorialEvento = {
    fechaHora: formatNowDateTime(),
    usuario: actorNombre,
    rol: actorRol,
    accion: motivo
  };

  const ahoraMs = Date.now();
  const tieneMultiCheques = Array.isArray(actual.cheques);
  let nextCheques = actual.cheques;

  if (tieneMultiCheques && nextCheques && nextCheques.length === 1) {
    const unico = nextCheques[0]!;
    if (
      patch.fechaRecepcionCheque !== undefined ||
      patch.fechaAcreditacionCheque !== undefined ||
      patch.detalleCheque !== undefined ||
      patch.montoCheque !== undefined
    ) {
      nextCheques = [
        {
          ...unico,
          fechaRecepcion:
            patch.fechaRecepcionCheque !== undefined ? patch.fechaRecepcionCheque : unico.fechaRecepcion,
          fechaAcreditacion: nextFechaAcreditacionCheque || unico.fechaAcreditacion,
          observaciones:
            patch.detalleCheque !== undefined ? patch.detalleCheque.trim() : unico.observaciones,
          ...(patch.montoCheque !== undefined && toCents(patch.montoCheque) > 0
            ? { monto: fromCents(toCents(patch.montoCheque)) }
            : {})
        }
      ];
    }
  }

  const marcarPendientesAcreditadosPorTotal =
    tieneMultiCheques &&
    patch.chequeAcreditado === undefined &&
    patch.montoAbonadoDirecto === undefined &&
    patch.montoAbonado !== undefined &&
    actual.totalFacturado > 0 &&
    toCents(patch.montoAbonado) >= toCents(actual.totalFacturado);

  if (tieneMultiCheques && (patch.chequeAcreditado === true || marcarPendientesAcreditadosPorTotal)) {
    const ahoraIso = new Date(ahoraMs).toISOString();
    nextCheques = (nextCheques ?? []).map((c) =>
      c.estado === 'PENDIENTE' ? { ...c, estado: 'ACREDITADO' as const, acreditadoAt: ahoraIso, motivoRechazo: '' } : c
    );
  } else if (tieneMultiCheques && patch.chequeAcreditado === false && patch.medioPago === 'Sin pagar') {
    nextCheques = (nextCheques ?? []).map((c) =>
      c.estado === 'ACREDITADO' ? { ...c, estado: 'PENDIENTE' as const, acreditadoAt: undefined } : c
    );
  }

  let nextDirecto = actual.montoAbonadoDirecto;
  if (patch.montoAbonadoDirecto !== undefined) {
    nextDirecto = fromCents(Math.max(0, toCents(patch.montoAbonadoDirecto)));
  } else if (patch.montoAbonado !== undefined) {
    if (tieneMultiCheques) {
      const acreditadosCents = (nextCheques ?? []).reduce(
        (acc, c) => (c.estado === 'ACREDITADO' ? acc + toCents(c.monto) : acc),
        0
      );
      nextDirecto = fromCents(Math.max(0, toCents(patch.montoAbonado) - acreditadosCents));
    } else {
      nextDirecto = fromCents(Math.max(0, toCents(patch.montoAbonado)));
    }
  }

  let nextPagos = actual.pagos;
  if (
    Array.isArray(actual.pagos) &&
    (patch.montoAbonadoDirecto !== undefined || patch.montoAbonado !== undefined)
  ) {
    const prevDirectoCents = toCents(actual.montoAbonadoDirecto ?? 0);
    const targetDirectoCents = toCents(nextDirecto ?? 0);
    if (targetDirectoCents > prevDirectoCents) {
      const diff = fromCents(targetDirectoCents - prevDirectoCents);
      nextPagos = ordenarPagosPedido([
        ...actual.pagos,
        normalizarPagoInput(
          {
            fechaPago: hoy,
            monto: diff,
            medio: 'TRANSFERENCIA',
            cuentaDestino: 'Santander',
            referencia: '',
            observaciones: 'Registro directo vía edición de pedido'
          },
          hoy,
          ahoraMs,
          actorNombre,
          'ERP'
        )
      ]);
    } else if (targetDirectoCents < prevDirectoCents) {
      const anulados = actual.pagos.map((pg) =>
        pg.estado === 'ACREDITADO'
          ? {
              ...pg,
              estado: 'ANULADO' as const,
              motivoAnulacion: motivo || 'Ajustado desde edición de pedido',
              anuladoAt: new Date(ahoraMs).toISOString(),
              anuladoPor: actorNombre
            }
          : pg
      );
      if (targetDirectoCents > 0) {
        anulados.push(
          normalizarPagoInput(
            {
              fechaPago: hoy,
              monto: fromCents(targetDirectoCents),
              medio: 'TRANSFERENCIA',
              cuentaDestino: 'Santander',
              referencia: '',
              observaciones: 'Ajuste directo vía edición de pedido'
            },
            hoy,
            ahoraMs,
            actorNombre,
            'ERP'
          )
        );
      }
      nextPagos = ordenarPagosPedido(anulados);
    }
  }

  const merged: PedidoBase = {
    ...actual,
    cliente: patch.cliente !== undefined ? patch.cliente.trim() : actual.cliente,
    vendedor: patch.vendedor !== undefined ? patch.vendedor : actual.vendedor,
    whatsapp: patch.whatsapp !== undefined ? patch.whatsapp.trim() : actual.whatsapp,
    despachoPrevisto: patch.despachoPrevisto !== undefined ? patch.despachoPrevisto : actual.despachoPrevisto,
    descuentoPorc: patch.descuentoPorc !== undefined ? patch.descuentoPorc : actual.descuentoPorc,
    medioPago: patch.medioPago !== undefined ? patch.medioPago : actual.medioPago,
    montoAbonado: patch.montoAbonado !== undefined ? patch.montoAbonado : actual.montoAbonado,
    montoAbonadoDirecto: nextDirecto,
    montoCheque: patch.montoCheque !== undefined ? patch.montoCheque : actual.montoCheque,
    chequeAcreditado: patch.chequeAcreditado !== undefined ? patch.chequeAcreditado : actual.chequeAcreditado,
    fechaRecepcionCheque:
      patch.fechaRecepcionCheque !== undefined ? patch.fechaRecepcionCheque : actual.fechaRecepcionCheque,
    fechaAcreditacionCheque: nextFechaAcreditacionCheque,
    detalleCheque: patch.detalleCheque !== undefined ? patch.detalleCheque : actual.detalleCheque,
    cheques: nextCheques,
    ...(nextPagos !== undefined ? { pagos: nextPagos } : {}),
    estadoArmado: nextEstadoArmado,
    estadoEnvio: nextEstadoEnvio,
    fechaDespacho: nextFechaDespacho,
    fechaEntrega: nextFechaEntrega,
    transporte: patch.transporte !== undefined ? patch.transporte : actual.transporte,
    nroSeguimiento: patch.nroSeguimiento !== undefined ? patch.nroSeguimiento : actual.nroSeguimiento,
    observaciones: patch.observaciones !== undefined ? patch.observaciones : actual.observaciones,
    lineas: nextLineas,
    version: actual.version + 1,
    updatedAt: ahoraMs,
    historial: [evento, ...actual.historial]
  };

  return recalcularPedido(merged);
};

export const patchPedidoDal = async (
  pedidoId: string,
  patch: PatchPedidoInput,
  motivo: string,
  expectedVersion?: number
): Promise<Pedido> => {
  const session = await requireSession();
  const esAdmin = session.rol === 'ADMIN';
  const esDeposito = isDepositoRole(session.rol);

  if (esDeposito) {
    for (const key of Object.keys(patch) as Array<keyof PatchPedidoInput>) {
      if (patch[key] !== undefined && !DEPOSITO_ALLOWED_PATCH_KEYS.has(key)) {
        throw new AuthError(`Campo "${String(key)}" no permitido para cuenta de Depósito.`, 403);
      }
    }
  } else if (!esAdmin) {
    for (const key of ADMIN_ONLY_PATCH_KEYS) {
      if (patch[key] !== undefined) {
        throw new AuthError(`Campo "${String(key)}" restringido a Administración.`, 403);
      }
    }
  }

  const customCatalogo = patch.lineas ? await listarProductosCustomDal(false) : [];
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const actualWithAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
    if (!isPedidoVisibleForSession(actualWithAsig, session)) {
      throw new AuthError('No tenés acceso a este pedido.', 403);
    }
    if (expectedVersion !== undefined && actualWithAsig.version !== expectedVersion) {
      throw new ConflictError();
    }

    let actualizado = applyPatchToPedido(
      actualWithAsig,
      patch,
      session.nombre,
      rolLabel,
      motivo,
      customCatalogo
    );

    // Detección inteligente: si ADMIN modifica artículos de un pedido ya enviado a DEPOSITO -> requiere_relectura
    if (esAdmin && patch.lineas !== undefined) {
      let huboCambioEnDeposito = false;
      const now = Date.now();
      for (const asig of store.pedidoAsignaciones) {
        if (asig.pedidoId === pedidoId && isDepositoRole(asig.usuarioRol)) {
          asig.requiereRelectura = true;
          asig.vistoAt = null;
          asig.updatedAt = now;
          huboCambioEnDeposito = true;
        }
      }
      if (huboCambioEnDeposito) {
        actualizado = {
          ...actualizado,
          historial: [
            {
              fechaHora: formatNowDateTime(),
              usuario: session.nombre,
              rol: rolLabel,
              accion: 'Artículos modificados después de enviar a Depósito — requiere revisar hoja'
            },
            ...actualizado.historial
          ]
        };
      }
    }

    const finalAsig = store.pedidoAsignaciones.filter((a) => a.pedidoId === pedidoId);
    store.pedidos[idx] = { ...actualizado, asignaciones: finalAsig };
    writeLocalStore(store);
    return sanitizePedidoForRole({ ...actualizado, asignaciones: finalAsig }, session.rol, session.userId);
  }

  const db = getDb();
  const res = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = rows[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } =
      await fetchRelacionesPedidos(tx, [pedidoId]);

    const actual = mapDbRowsToPedidos(
      [pr],
      lineasRows,
      historialRows,
      asignacionesRows,
      chequesRows,
      pagosRows
    )[0]!;
    if (!isPedidoVisibleForSession(actual, session)) {
      throw new AuthError('No tenés acceso a este pedido.', 403);
    }
    if (expectedVersion !== undefined && actual.version !== expectedVersion) {
      throw new ConflictError();
    }

    let actualizado = applyPatchToPedido(
      actual,
      patch,
      session.nombre,
      rolLabel,
      motivo,
      customCatalogo
    );

    const nowDate = new Date(actualizado.updatedAt);

    if (
      chequesRows.length === 1 &&
      actualizado.cheques &&
      actualizado.cheques.length === 1 &&
      (patch.fechaRecepcionCheque !== undefined ||
        patch.fechaAcreditacionCheque !== undefined ||
        patch.detalleCheque !== undefined ||
        patch.montoCheque !== undefined)
    ) {
      const unico = actualizado.cheques[0]!;
      await tx
        .update(pedidoCheques)
        .set({
          monto: toNumericString(unico.monto),
          fechaRecepcion: unico.fechaRecepcion,
          fechaAcreditacion: unico.fechaAcreditacion,
          observaciones: unico.observaciones,
          updatedAt: nowDate
        })
        .where(eq(pedidoCheques.id, unico.id));
    }

    const todosAcreditadosEnNext =
      (patch.chequeAcreditado === true ||
        (patch.montoAbonado !== undefined &&
          patch.montoAbonadoDirecto === undefined &&
          actualizado.chequeAcreditado)) &&
      chequesRows.some((c) => c.estado === 'PENDIENTE');

    if (todosAcreditadosEnNext) {
      await tx
        .update(pedidoCheques)
        .set({
          estado: 'ACREDITADO',
          acreditadoAt: nowDate,
          motivoRechazo: '',
          updatedAt: nowDate
        })
        .where(and(eq(pedidoCheques.pedidoId, pedidoId), eq(pedidoCheques.estado, 'PENDIENTE')));
    } else if (
      patch.chequeAcreditado === false &&
      patch.medioPago === 'Sin pagar' &&
      chequesRows.some((c) => c.estado === 'ACREDITADO')
    ) {
      await tx
        .update(pedidoCheques)
        .set({
          estado: 'PENDIENTE',
          acreditadoAt: null,
          updatedAt: nowDate
        })
        .where(and(eq(pedidoCheques.pedidoId, pedidoId), eq(pedidoCheques.estado, 'ACREDITADO')));
    }

    if (Array.isArray(actualizado.pagos)) {
      const prevIds = new Set((actual.pagos ?? []).map((pg) => pg.id));
      for (const pg of actualizado.pagos) {
        if (!prevIds.has(pg.id)) {
          await tx.insert(pedidoPagos).values(toPagoDbInsertRow(pg, pedidoId, session.userId));
        } else if (pg.estado === 'ANULADO') {
          const prevPg = (actual.pagos ?? []).find((x) => x.id === pg.id);
          if (prevPg && prevPg.estado !== 'ANULADO') {
            await tx
              .update(pedidoPagos)
              .set({
                estado: 'ANULADO',
                motivoAnulacion: pg.motivoAnulacion ?? '',
                anuladoAt: pg.anuladoAt ? new Date(pg.anuladoAt) : nowDate,
                anuladoPor: pg.anuladoPor ?? session.nombre,
                updatedAt: nowDate
              })
              .where(eq(pedidoPagos.id, pg.id));
          }
        }
      }
    }

    await tx
      .update(pedidos)
      .set({
        ...(patch.cliente !== undefined ? { cliente: actualizado.cliente } : {}),
        ...(patch.vendedor !== undefined ? { vendedor: actualizado.vendedor } : {}),
        ...(patch.whatsapp !== undefined ? { whatsapp: actualizado.whatsapp } : {}),
        ...(patch.despachoPrevisto !== undefined
          ? { despachoPrevisto: actualizado.despachoPrevisto || null }
          : {}),
        ...(patch.descuentoPorc !== undefined
          ? { descuentoPorc: toNumericString(actualizado.descuentoPorc) }
          : {}),
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericString(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericString(actualizado.montoAbonadoDirecto ?? 0),
        montoCheque: toNumericString(actualizado.montoCheque),
        chequeAcreditado: actualizado.chequeAcreditado,
        fechaRecepcionCheque: actualizado.fechaRecepcionCheque || null,
        fechaAcreditacionCheque: actualizado.fechaAcreditacionCheque || null,
        detalleCheque: actualizado.detalleCheque,
        ...(patch.transporte !== undefined ? { transporte: actualizado.transporte } : {}),
        ...(patch.nroSeguimiento !== undefined ? { nroSeguimiento: actualizado.nroSeguimiento } : {}),
        ...(patch.observaciones !== undefined ? { observaciones: actualizado.observaciones } : {}),
        ...(patch.estadoEnvio !== undefined
          ? {
              estadoEnvio: actualizado.estadoEnvio,
              fechaDespacho: actualizado.fechaDespacho || null,
              fechaEntrega: actualizado.fechaEntrega || null
            }
          : {}),
        estadoArmado: actualizado.estadoArmado,
        subtotalNeto: toNumericString(actualizado.subtotalNeto),
        montoDescuento: toNumericString(actualizado.montoDescuento),
        baseImponible: toNumericString(actualizado.baseImponible),
        iva21: toNumericString(actualizado.iva21),
        totalFacturado: toNumericString(actualizado.totalFacturado),
        saldoPendiente: toNumericString(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericString(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(eq(pedidos.id, pedidoId));

    if (patch.lineas !== undefined) {
      await tx.delete(pedidoLineas).where(eq(pedidoLineas.pedidoId, pedidoId));
      if (actualizado.lineas.length > 0) {
        await tx.insert(pedidoLineas).values(
          actualizado.lineas.map((l, idx) => ({
            pedidoId,
            idLinea: l.idLinea,
            idGrupo: l.idGrupo,
            orden: typeof l.orden === 'number' && Number.isFinite(l.orden) ? l.orden : idx,
            nombreProducto: l.nombreProducto,
            rubro: l.rubro,
            precioUnitarioNeto: toNumericString(l.precioUnitarioNeto),
            cantidadTotal: l.cantidadTotal,
            notaCliente: l.notaCliente,
            estado: l.estado,
            requiereRevision: l.requiereRevision,
            motivoRevision: l.motivoRevision ?? null,
            desgloseJson: l.desglose
          }))
        );
      }

      if (esAdmin) {
        const depositoAsigIds = actual.asignaciones
          .filter((a) => isDepositoRole(a.usuarioRol))
          .map((a) => a.id);

        if (depositoAsigIds.length > 0) {
          const now = new Date();
          await tx
            .update(pedidoAsignaciones)
            .set({
              requiereRelectura: true,
              vistoAt: null,
              updatedAt: now
            })
            .where(inArray(pedidoAsignaciones.id, depositoAsigIds));

          const notaRelectura = 'Artículos modificados después de enviar a Depósito — requiere revisar hoja';
          await tx.insert(pedidoHistorial).values({
            pedidoId,
            usuarioId: session.userId,
            usuarioNombre: session.nombre,
            rol: rolLabel,
            accion: notaRelectura
          });

          actualizado = {
            ...actualizado,
            asignaciones: actual.asignaciones.map((a) =>
              depositoAsigIds.includes(a.id)
                ? { ...a, requiereRelectura: true, vistoAt: null, updatedAt: now.getTime() }
                : a
            ),
            historial: [
              {
                fechaHora: formatNowDateTime(),
                usuario: session.nombre,
                rol: rolLabel,
                accion: notaRelectura
              },
              ...actualizado.historial
            ]
          };
        }
      }
    }

    await tx.insert(pedidoHistorial).values({
      pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: motivo
    });

    return actualizado;
  });

  return sanitizePedidoForRole(res, session.rol, session.userId);
};
export const enviarPedidosACuentasDal = async (
  input: EnviarCuentasInput
): Promise<EnviarCuentasResult> => {
  const session = await requireAdmin();
  const rolLabel = rolUsuarioToLabel(session.rol);
  const pedidoIds = Array.from(new Set(input.pedidoIds));
  const usuarioIds = Array.from(new Set(input.usuarioIds));

  if (pedidoIds.length === 0 || usuarioIds.length === 0) {
    return {
      ok: false,
      enviados: 0,
      omitidosTalle: [],
      omitidosSinLineas: [],
      error: 'Seleccioná al menos un pedido y una cuenta de destino.'
    };
  }

  const notaEnvio = input.notaEnvio.trim();
  const prioridad: PrioridadAsignacion = input.prioridad === 'URGENTE' ? 'URGENTE' : 'NORMAL';

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const cuentas = store.usuarios.filter(
      (u) => usuarioIds.includes(u.id) && u.activo && u.rol !== 'ADMIN'
    );
    if (cuentas.length === 0) {
      return {
        ok: false,
        enviados: 0,
        omitidosTalle: [],
        omitidosSinLineas: [],
        error: 'Las cuentas seleccionadas no existen o están inactivas.'
      };
    }

    const incluyeDeposito = cuentas.some((c) => isDepositoRole(c.rol));
    const targetPedidos = store.pedidos.filter((p) => !p.deletedAt && pedidoIds.includes(p.id));
    const omitidosTalle: string[] = [];
    const omitidosSinLineas: string[] = [];
    const validos: Pedido[] = [];

    for (const p of targetPedidos) {
      if (incluyeDeposito) {
        if (p.faltantesVariante > 0) {
          omitidosTalle.push(`#${p.numeroPedido}`);
          continue;
        }
        if (p.lineas.length === 0) {
          omitidosSinLineas.push(`#${p.numeroPedido}`);
          continue;
        }
      }
      validos.push(p);
    }

    if (validos.length === 0) {
      const msg =
        omitidosTalle.length > 0
          ? 'No se puede enviar a Depósito porque falta definir talle o color. Resolvelo antes o derivalo a Ventas.'
          : 'No se puede enviar a Depósito un pedido sin artículos desglosados para armar.';
      return {
        ok: false,
        enviados: 0,
        omitidosTalle,
        omitidosSinLineas,
        error: msg
      };
    }

    if (incluyeDeposito) {
      const conPorRecibir = validos.filter((p) =>
        (p.cheques ?? []).some((c) => c.estado === 'POR_RECIBIR')
      );
      if (conPorRecibir.length > 0 && !input.forzarSinPago) {
        const cantCh = conPorRecibir.reduce(
          (acc, p) => acc + (p.cheques ?? []).filter((c) => c.estado === 'POR_RECIBIR').length,
          0
        );
        return {
          ok: false,
          enviados: 0,
          omitidosTalle,
          omitidosSinLineas,
          requiereConfirmacionSinPago: true,
          pedidosSinPago: conPorRecibir.map((p) => `#${p.numeroPedido}`),
          error: `Este pedido tiene ${cantCh} cheque(s) declarados por el cliente todavía sin recibir. Confirmá la recepción o marcá forzar envío.`
        };
      }
      const sinPago = validos
        .filter((p) => p.estadoPago === 'Falta pago')
        .map((p) => `#${p.numeroPedido}`);
      if (sinPago.length > 0 && !input.forzarSinPago) {
        return {
          ok: false,
          enviados: 0,
          omitidosTalle,
          omitidosSinLineas,
          requiereConfirmacionSinPago: true,
          pedidosSinPago: sinPago
        };
      }
    }

    const now = Date.now();
    const nombresCuentas = cuentas.map((c) => c.nombre).join(', ');

    for (const p of validos) {
      for (const cta of cuentas) {
        const existingIdx = store.pedidoAsignaciones.findIndex(
          (a) => a.pedidoId === p.id && a.usuarioId === cta.id
        );
        if (existingIdx !== -1) {
          const prev = store.pedidoAsignaciones[existingIdx]!;
          store.pedidoAsignaciones[existingIdx] = {
            ...prev,
            usuarioNombre: cta.nombre,
            usuarioRol: cta.rol,
            enviadoPor: session.userId,
            enviadoPorNombre: session.nombre,
            notaEnvio,
            prioridad,
            vistoAt: null,
            requiereRelectura: false,
            updatedAt: now
          };
        } else {
          store.pedidoAsignaciones.push({
            id: randomUUID(),
            pedidoId: p.id,
            usuarioId: cta.id,
            usuarioNombre: cta.nombre,
            usuarioRol: cta.rol,
            enviadoPor: session.userId,
            enviadoPorNombre: session.nombre,
            notaEnvio,
            prioridad,
            vistoAt: null,
            requiereRelectura: false,
            createdAt: now,
            updatedAt: now
          });
        }
      }

      const pIdx = store.pedidos.findIndex((x) => x.id === p.id);
      if (pIdx !== -1) {
        const cur = store.pedidos[pIdx]!;
        cur.updatedAt = now;
        cur.historial.unshift({
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion: `Envió pedido a ${nombresCuentas} (${prioridad === 'URGENTE' ? 'Urgente' : 'Normal'})${
            notaEnvio ? ` · Nota: ${notaEnvio}` : ''
          }`
        });
      }
    }

    writeLocalStore(store);
    return {
      ok: true,
      enviados: validos.length,
      omitidosTalle,
      omitidosSinLineas
    };
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const cuentas = await tx
      .select()
      .from(usuarios)
      .where(and(inArray(usuarios.id, usuarioIds), eq(usuarios.activo, true)));
    const cuentasValidas = cuentas.filter((c) => c.rol !== 'ADMIN');
    if (cuentasValidas.length === 0) {
      return {
        ok: false,
        enviados: 0,
        omitidosTalle: [],
        omitidosSinLineas: [],
        error: 'Las cuentas seleccionadas no existen o están inactivas.'
      };
    }

    const incluyeDeposito = cuentasValidas.some((c) => isDepositoRole(c.rol));
    const pedidoRows = await tx
      .select()
      .from(pedidos)
      .where(and(inArray(pedidos.id, pedidoIds), isNull(pedidos.deletedAt)));

    const foundIds = pedidoRows.map((p) => p.id);
    const [lineasRows, chequesRows, pagosRows] =
      foundIds.length > 0
        ? await Promise.all([
            tx
              .select()
              .from(pedidoLineas)
              .where(inArray(pedidoLineas.pedidoId, foundIds))
              .orderBy(asc(pedidoLineas.orden), asc(pedidoLineas.idLinea)),
            tx.select().from(pedidoCheques).where(inArray(pedidoCheques.pedidoId, foundIds)),
            tx.select().from(pedidoPagos).where(inArray(pedidoPagos.pedidoId, foundIds))
          ])
        : [[], [], []];
    const targetPedidos = mapDbRowsToPedidos(
      pedidoRows,
      lineasRows,
      [],
      [],
      chequesRows,
      pagosRows
    );

    const omitidosTalle: string[] = [];
    const omitidosSinLineas: string[] = [];
    const validos: Pedido[] = [];

    for (const p of targetPedidos) {
      if (incluyeDeposito) {
        if (p.faltantesVariante > 0) {
          omitidosTalle.push(`#${p.numeroPedido}`);
          continue;
        }
        if (p.lineas.length === 0) {
          omitidosSinLineas.push(`#${p.numeroPedido}`);
          continue;
        }
      }
      validos.push(p);
    }

    if (validos.length === 0) {
      const msg =
        omitidosTalle.length > 0
          ? 'No se puede enviar a Depósito porque falta definir talle o color. Resolvelo antes o derivalo a Ventas.'
          : 'No se puede enviar a Depósito un pedido sin artículos desglosados para armar.';
      return {
        ok: false,
        enviados: 0,
        omitidosTalle,
        omitidosSinLineas,
        error: msg
      };
    }

    if (incluyeDeposito) {
      const conPorRecibir = validos.filter((p) =>
        (p.cheques ?? []).some((c) => c.estado === 'POR_RECIBIR')
      );
      if (conPorRecibir.length > 0 && !input.forzarSinPago) {
        const cantCh = conPorRecibir.reduce(
          (acc, p) => acc + (p.cheques ?? []).filter((c) => c.estado === 'POR_RECIBIR').length,
          0
        );
        return {
          ok: false,
          enviados: 0,
          omitidosTalle,
          omitidosSinLineas,
          requiereConfirmacionSinPago: true,
          pedidosSinPago: conPorRecibir.map((p) => `#${p.numeroPedido}`),
          error: `Este pedido tiene ${cantCh} cheque(s) declarados por el cliente todavía sin recibir. Confirmá la recepción o marcá forzar envío.`
        };
      }
      const sinPago = validos
        .filter((p) => p.estadoPago === 'Falta pago')
        .map((p) => `#${p.numeroPedido}`);
      if (sinPago.length > 0 && !input.forzarSinPago) {
        return {
          ok: false,
          enviados: 0,
          omitidosTalle,
          omitidosSinLineas,
          requiereConfirmacionSinPago: true,
          pedidosSinPago: sinPago
        };
      }
    }

    const now = new Date();
    const nombresCuentas = cuentasValidas.map((c) => c.nombre).join(', ');

    for (const p of validos) {
      for (const cta of cuentasValidas) {
        await tx
          .insert(pedidoAsignaciones)
          .values({
            pedidoId: p.id,
            usuarioId: cta.id,
            enviadoPor: session.userId,
            enviadoPorNombre: session.nombre,
            notaEnvio,
            prioridad,
            vistoAt: null,
            requiereRelectura: false,
            updatedAt: now
          })
          .onConflictDoUpdate({
            target: [pedidoAsignaciones.pedidoId, pedidoAsignaciones.usuarioId],
            set: {
              enviadoPor: session.userId,
              enviadoPorNombre: session.nombre,
              notaEnvio,
              prioridad,
              vistoAt: null,
              requiereRelectura: false,
              updatedAt: now
            }
          });
      }

      await tx.update(pedidos).set({ updatedAt: now }).where(eq(pedidos.id, p.id));
      await tx.insert(pedidoHistorial).values({
        pedidoId: p.id,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion: `Envió pedido a ${nombresCuentas} (${prioridad === 'URGENTE' ? 'Urgente' : 'Normal'})${
          notaEnvio ? ` · Nota: ${notaEnvio}` : ''
        }`
      });
    }

    return {
      ok: true,
      enviados: validos.length,
      omitidosTalle,
      omitidosSinLineas
    };
  });
};

export const retirarAsignacionDal = async (pedidoId: string, usuarioId: string): Promise<void> => {
  const session = await requireAdmin();
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidoAsignaciones.findIndex(
      (a) => a.pedidoId === pedidoId && a.usuarioId === usuarioId
    );
    if (idx === -1) return;
    const removed = store.pedidoAsignaciones[idx]!;
    store.pedidoAsignaciones.splice(idx, 1);

    const p = store.pedidos.find((x) => x.id === pedidoId);
    if (p) {
      p.updatedAt = Date.now();
      p.historial.unshift({
        fechaHora: formatNowDateTime(),
        usuario: session.nombre,
        rol: rolLabel,
        accion: `Retiró el envío asignado a ${removed.usuarioNombre}`
      });
    }
    writeLocalStore(store);
    return;
  }

  const db = getDb();
  await db.transaction(async (tx) => {
    const targetUser = await tx
      .select({ nombre: usuarios.nombre })
      .from(usuarios)
      .where(eq(usuarios.id, usuarioId))
      .limit(1);

    await tx
      .delete(pedidoAsignaciones)
      .where(and(eq(pedidoAsignaciones.pedidoId, pedidoId), eq(pedidoAsignaciones.usuarioId, usuarioId)));

    await tx.update(pedidos).set({ updatedAt: new Date() }).where(eq(pedidos.id, pedidoId));
    await tx.insert(pedidoHistorial).values({
      pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: `Retiró el envío asignado a ${targetUser[0]?.nombre ?? 'cuenta'}`
    });
  });
};

export const marcarPedidoVistoDal = async (pedidoId: string): Promise<void> => {
  const session = await requireSession();
  if (session.rol === 'ADMIN') return;

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const asig = store.pedidoAsignaciones.find(
      (a) => a.pedidoId === pedidoId && a.usuarioId === session.userId
    );
    if (!asig) return;
    if (asig.vistoAt !== null && !asig.requiereRelectura) return;
    const now = Date.now();
    asig.vistoAt = now;
    asig.requiereRelectura = false;
    asig.updatedAt = now;
    const p = store.pedidos.find((x) => x.id === pedidoId);
    if (p) p.updatedAt = now;
    writeLocalStore(store);
    return;
  }

  const db = getDb();
  const now = new Date();
  await db
    .update(pedidoAsignaciones)
    .set({
      vistoAt: now,
      requiereRelectura: false,
      updatedAt: now
    })
    .where(
      and(eq(pedidoAsignaciones.pedidoId, pedidoId), eq(pedidoAsignaciones.usuarioId, session.userId))
    );
  await db.update(pedidos).set({ updatedAt: now }).where(eq(pedidos.id, pedidoId));
};

export const reportarIncidenciaDepositoDal = async (
  pedidoId: string,
  mensaje: string
): Promise<Pedido> => {
  const session = await requireSession();
  if (!isDepositoRole(session.rol) && session.rol !== 'ADMIN') {
    throw new AuthError('Solo Depósito o Administración pueden reportar incidencias de armado.', 403);
  }
  const texto = mensaje.trim();
  if (!texto) throw new Error('Describí el faltante o problema antes de enviar el aviso.');
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const withAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
    if (!isPedidoVisibleForSession(withAsig, session)) {
      throw new AuthError('No tenés acceso a este pedido.', 403);
    }
    const now = Date.now();
    const updated = recalcularPedido({
      ...withAsig,
      incidenciaDeposito: texto,
      incidenciaAt: now,
      incidenciaPor: session.nombre,
      updatedAt: now,
      version: withAsig.version + 1,
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion: `Reportó problema en armado: ${texto}`
        },
        ...withAsig.historial
      ]
    });
    store.pedidos[idx] = updated;
    writeLocalStore(store);
    return sanitizePedidoForRole(updated, session.rol, session.userId);
  }

  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = existing[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    if (isDepositoRole(session.rol)) {
      const asig = await tx
        .select({ id: pedidoAsignaciones.id })
        .from(pedidoAsignaciones)
        .where(
          and(eq(pedidoAsignaciones.pedidoId, pedidoId), eq(pedidoAsignaciones.usuarioId, session.userId))
        )
        .limit(1);
      if (asig.length === 0) {
        throw new AuthError('No tenés acceso a este pedido.', 403);
      }
    }

    const now = new Date();
    await tx
      .update(pedidos)
      .set({
        incidenciaDeposito: texto,
        incidenciaAt: now,
        incidenciaPor: session.nombre,
        version: pr.version + 1,
        updatedAt: now
      })
      .where(eq(pedidos.id, pedidoId));

    await tx.insert(pedidoHistorial).values({
      pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: `Reportó problema en armado: ${texto}`
    });

    const [pedidoRows, relaciones] = await Promise.all([
      tx.select().from(pedidos).where(eq(pedidos.id, pedidoId)).limit(1),
      fetchRelacionesPedidos(tx, [pedidoId])
    ]);

    return mapDbRowsToPedidos(
      pedidoRows,
      relaciones.lineasRows,
      relaciones.historialRows,
      relaciones.asignacionesRows,
      relaciones.chequesRows,
      relaciones.pagosRows
    )[0]!;
  });

  return sanitizePedidoForRole(updated, session.rol, session.userId);
};

export const resolverIncidenciaDepositoDal = async (pedidoId: string): Promise<Pedido> => {
  const session = await requireAdmin();
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const withAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
    const now = Date.now();
    const updated = recalcularPedido({
      ...withAsig,
      incidenciaDeposito: '',
      incidenciaAt: null,
      incidenciaPor: '',
      updatedAt: now,
      version: withAsig.version + 1,
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion: 'Marcó como resuelto el aviso de Depósito'
        },
        ...withAsig.historial
      ]
    });
    store.pedidos[idx] = updated;
    writeLocalStore(store);
    return updated;
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const existing = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = existing[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const now = new Date();
    await tx
      .update(pedidos)
      .set({
        incidenciaDeposito: '',
        incidenciaAt: null,
        incidenciaPor: '',
        version: pr.version + 1,
        updatedAt: now
      })
      .where(eq(pedidos.id, pedidoId));

    await tx.insert(pedidoHistorial).values({
      pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: 'Marcó como resuelto el aviso de Depósito'
    });

    const [pedidoRows, relaciones] = await Promise.all([
      tx.select().from(pedidos).where(eq(pedidos.id, pedidoId)).limit(1),
      fetchRelacionesPedidos(tx, [pedidoId])
    ]);

    return mapDbRowsToPedidos(
      pedidoRows,
      relaciones.lineasRows,
      relaciones.historialRows,
      relaciones.asignacionesRows,
      relaciones.chequesRows,
      relaciones.pagosRows
    )[0]!;
  });
};

export const batchUpdatePedidosDal = async (
  ids: ReadonlyArray<string>,
  action: BatchActionInput
): Promise<{ actualizados: number; omitidos: string[] }> => {
  const session =
    action.type === 'pago' || action.type === 'vendedor' ? await requireAdmin() : await requireSession();
  const rolLabel = rolUsuarioToLabel(session.rol);
  const hoy = getTodayISO();

  const omitidos: string[] = [];
  let actualizados = 0;

  const targetPedidos = await obtenerPedidosPorIdsDal(ids);
  for (const p of targetPedidos) {
    if (action.type === 'armado') {
      if (action.estadoArmado === 'Listo' && p.faltantesVariante > 0) {
        omitidos.push(`#${p.numeroPedido}`);
        continue;
      }
      await patchPedidoDal(
        p.id,
        { estadoArmado: action.estadoArmado },
        `Acción en lote (${rolLabel}): pasó armado a ${action.estadoArmado}`
      );
      actualizados += 1;
    } else if (action.type === 'envio') {
      if (p.faltantesVariante > 0) {
        omitidos.push(`#${p.numeroPedido}`);
        continue;
      }
      const transp = action.transporte?.trim();
      await patchPedidoDal(
        p.id,
        {
          estadoEnvio: action.estadoEnvio,
          ...(transp ? { transporte: transp } : {})
        },
        transp
          ? `Acción en lote: ${action.estadoEnvio} por ${transp}`
          : `Acción en lote: envío marcado como ${action.estadoEnvio}`
      );
      actualizados += 1;
    } else if (action.type === 'pago') {
      if (action.estado === 'Pagado') {
        const tieneCheques = Array.isArray(p.cheques) && p.cheques.length > 0;
        const pendientesCount = (p.cheques ?? []).filter((c) => c.estado === 'PENDIENTE').length;
        const totalCents = toCents(p.totalFacturado);
        const chequesActivosAfterCents = (p.cheques ?? []).reduce(
          (acc, c) => (c.estado === 'PENDIENTE' || c.estado === 'ACREDITADO' ? acc + toCents(c.monto) : acc),
          0
        );
        const directoObjetivo = tieneCheques
          ? fromCents(
              Math.max(
                toCents(p.montoAbonadoDirecto ?? p.montoAbonado),
                Math.max(0, totalCents - chequesActivosAfterCents)
              )
            )
          : p.totalFacturado;
        const nota =
          p.medioPago === 'Cheque' || pendientesCount > 0
            ? `${pendientesCount > 1 ? `${pendientesCount} cheques acreditados` : 'Cheque acreditado'} en lote el ${formatShortDate(hoy)}`
            : `Cobro confirmado en lote el ${formatShortDate(hoy)}`;
        await patchPedidoDal(
          p.id,
          {
            ...(tieneCheques ? {} : { medioPago: 'Transferencia / Efectivo' }),
            chequeAcreditado: true,
            montoAbonadoDirecto: directoObjetivo,
            ...(tieneCheques ? {} : { montoCheque: 0 }),
            observaciones: [p.observaciones, nota].filter(Boolean).join(' · ')
          },
          'Acción en lote: marcado como Pagado'
        );
      } else {
        await patchPedidoDal(
          p.id,
          {
            medioPago: 'Sin pagar',
            chequeAcreditado: false,
            montoAbonado: 0,
            montoAbonadoDirecto: 0,
            montoCheque: 0
          },
          'Acción en lote: pasado a Falta pago'
        );
      }
      actualizados += 1;
    } else if (action.type === 'vendedor') {
      const vend = action.vendedor.trim();
      if (!vend) continue;
      await patchPedidoDal(p.id, { vendedor: vend }, `Acción en lote: vendedor asignado a ${vend}`);
      actualizados += 1;
    }
  }

  return { actualizados, omitidos };
};

export const softDeletePedidosDal = async (ids: ReadonlyArray<string>): Promise<number> => {
  const session = await requireAdmin();
  if (ids.length === 0) return 0;
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);
  const nowIso = nowDate.toISOString();

  if (isLocalFallbackMode()) {
    const idSet = new Set(ids);
    const store = readLocalStore();
    let count = 0;
    let tocoStock = false;

    for (const p of store.pedidos) {
      if (!idSet.has(p.id) || p.deletedAt) continue;
      p.deletedAt = nowIso;
      p.updatedAt = nowMs;
      p.historial.unshift({
        fechaHora: formatNowDateTime(),
        usuario: session.nombre,
        rol: rolLabel,
        accion: 'Eliminó el pedido (ventana Deshacer)'
      });
      count += 1;

      if (p.origen === 'TIENDA_WEB' && p.estadoEnvio === 'Pendiente') {
        let devueltas = 0;
        for (const res of store.stockReservas) {
          if (res.pedidoId !== p.id) continue;
          if (res.estado !== 'ACTIVA' && res.estado !== 'CONFIRMADA') continue;
          const vr = store.catalogoVariantes.find((v) => v.codigo === res.codigo);
          if (vr) {
            if (res.estado === 'ACTIVA') {
              vr.stockReservado = Math.max(0, vr.stockReservado - res.cantidad);
            } else {
              vr.stockActual = vr.stockActual + res.cantidad;
            }
            vr.updatedAt = nowMs;
          }
          res.estado = 'LIBERADA';
          res.updatedAt = nowMs;
          devueltas += res.cantidad;
          tocoStock = true;
        }
        for (const po of store.pagosOnline) {
          if (po.pedidoId === p.id && po.estado === 'PENDIENTE') {
            po.estado = 'EXPIRADO';
            po.updatedAt = nowMs;
          }
        }
        if (devueltas > 0) {
          p.historial.unshift({
            fechaHora: formatNowDateTime(),
            usuario: session.nombre,
            rol: rolLabel,
            accion: `Stock devuelto automáticamente al catálogo (${devueltas} unidades) por anulación del pedido`
          });
        }
      }
    }

    writeLocalStore(store);
    if (tocoStock) revalidateCatalogoSafely();
    return count;
  }

  const db = getDb();
  let tocoStock = false;
  const count = await db.transaction(async (tx) => {
    const updated = await tx
      .update(pedidos)
      .set({ deletedAt: nowDate, updatedAt: nowDate })
      .where(and(inArray(pedidos.id, [...ids]), isNull(pedidos.deletedAt)))
      .returning({
        id: pedidos.id,
        origen: pedidos.origen,
        estadoEnvio: pedidos.estadoEnvio
      });

    if (updated.length === 0) return 0;

    await tx.insert(pedidoHistorial).values(
      updated.map((u) => ({
        pedidoId: u.id,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion: 'Eliminó el pedido'
      }))
    );

    const webPendienteIds = updated
      .filter((u) => u.origen === 'TIENDA_WEB' && u.estadoEnvio === 'Pendiente')
      .map((u) => u.id);

    if (webPendienteIds.length > 0) {
      const reservas = await tx
        .select()
        .from(stockReservas)
        .where(
          and(
            inArray(stockReservas.pedidoId, webPendienteIds),
            inArray(stockReservas.estado, ['ACTIVA', 'CONFIRMADA'])
          )
        );

      if (reservas.length > 0) {
        const codigos = Array.from(new Set(reservas.map((r) => r.codigo))).sort();
        await tx
          .select()
          .from(catalogoVariantes)
          .where(inArray(catalogoVariantes.codigo, codigos))
          .orderBy(asc(catalogoVariantes.codigo))
          .for('update');

        const deltaActiva = new Map<string, number>();
        const deltaConfirmada = new Map<string, number>();
        const devueltasPorPedido = new Map<string, number>();

        for (const r of reservas) {
          if (r.estado === 'ACTIVA') {
            deltaActiva.set(r.codigo, (deltaActiva.get(r.codigo) ?? 0) + r.cantidad);
          } else {
            deltaConfirmada.set(r.codigo, (deltaConfirmada.get(r.codigo) ?? 0) + r.cantidad);
          }
          devueltasPorPedido.set(r.pedidoId, (devueltasPorPedido.get(r.pedidoId) ?? 0) + r.cantidad);
        }

        for (const codigo of codigos) {
          const decRes = deltaActiva.get(codigo) ?? 0;
          const incAct = deltaConfirmada.get(codigo) ?? 0;
          if (decRes === 0 && incAct === 0) continue;
          await tx
            .update(catalogoVariantes)
            .set({
              stockActual: sql`${catalogoVariantes.stockActual} + ${incAct}`,
              stockReservado: sql`GREATEST(0, ${catalogoVariantes.stockReservado} - ${decRes})`,
              updatedAt: nowDate
            })
            .where(eq(catalogoVariantes.codigo, codigo));
        }

        await tx
          .update(stockReservas)
          .set({ estado: 'LIBERADA', updatedAt: nowDate })
          .where(
            inArray(
              stockReservas.id,
              reservas.map((r) => r.id)
            )
          );

        await tx.insert(pedidoHistorial).values(
          Array.from(devueltasPorPedido.entries()).map(([pid, qty]) => ({
            pedidoId: pid,
            usuarioId: session.userId,
            usuarioNombre: session.nombre,
            rol: rolLabel,
            accion: `Stock devuelto automáticamente al catálogo (${qty} unidades) por anulación del pedido`
          }))
        );
        tocoStock = true;
      }

      await tx
        .update(pagosOnline)
        .set({ estado: 'EXPIRADO', updatedAt: nowDate })
        .where(
          and(
            inArray(pagosOnline.pedidoId, webPendienteIds),
            eq(pagosOnline.estado, 'PENDIENTE')
          )
        );
    }

    return updated.length;
  });

  if (tocoStock) revalidateCatalogoSafely();
  return count;
};

export const restorePedidosDal = async (ids: ReadonlyArray<string>): Promise<number> => {
  const session = await requireAdmin();
  if (ids.length === 0) return 0;
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nowMs = Date.now();
  const nowDate = new Date(nowMs);

  const resolverEstadoReservaRestaurada = (
    ped: Pick<Pedido, 'estadoPago' | 'cheques'>,
    tipoReserva: string
  ): 'ACTIVA' | 'CONFIRMADA' => {
    const tienePorRecibir = (ped.cheques ?? []).some((c) => c.estado === 'POR_RECIBIR');
    if (tienePorRecibir) return 'ACTIVA';
    if (tipoReserva === 'PAGO_ONLINE' && ped.estadoPago === 'Falta pago') return 'ACTIVA';
    return 'CONFIRMADA';
  };

  if (isLocalFallbackMode()) {
    const idSet = new Set(ids);
    const store = readLocalStore();
    let count = 0;
    let tocoStock = false;

    for (const p of store.pedidos) {
      if (!idSet.has(p.id) || !p.deletedAt) continue;
      p.deletedAt = null;
      p.updatedAt = nowMs;
      p.historial.unshift({
        fechaHora: formatNowDateTime(),
        usuario: session.nombre,
        rol: rolLabel,
        accion: 'Restauró el pedido (Deshacer)'
      });
      count += 1;

      if (p.origen === 'TIENDA_WEB' && p.estadoEnvio === 'Pendiente') {
        const resPed = store.stockReservas.filter(
          (r) => r.pedidoId === p.id && r.estado === 'LIBERADA'
        );
        if (resPed.length > 0) {
          const faltantesCodigos: string[] = [];
          for (const r of resPed) {
            const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo);
            const disp = vr ? Math.max(0, vr.stockActual - vr.stockReservado) : 0;
            if (!vr || disp < r.cantidad) {
              faltantesCodigos.push(r.codigo);
            }
          }

          if (faltantesCodigos.length === 0) {
            for (const r of resPed) {
              const targetEstado = resolverEstadoReservaRestaurada(p, r.tipoReserva);
              const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo)!;
              if (targetEstado === 'ACTIVA') {
                vr.stockReservado += r.cantidad;
              } else {
                vr.stockActual = Math.max(0, vr.stockActual - r.cantidad);
              }
              vr.updatedAt = nowMs;
              r.estado = targetEstado;
              r.updatedAt = nowMs;
              tocoStock = true;
            }
          } else {
            const aviso = `Pedido restaurado tras borrado accidental — verificar stock físico de código ${faltantesCodigos.join(', ')}`;
            p.incidenciaDeposito = aviso;
            p.incidenciaAt = nowMs;
            p.incidenciaPor = session.nombre;
            p.historial.unshift({
              fechaHora: formatNowDateTime(),
              usuario: session.nombre,
              rol: rolLabel,
              accion: aviso
            });
          }
        }
      }
    }

    writeLocalStore(store);
    if (tocoStock) revalidateCatalogoSafely();
    return count;
  }

  const db = getDb();
  let tocoStock = false;
  const count = await db.transaction(async (tx) => {
    const restored = await tx
      .update(pedidos)
      .set({ deletedAt: null, updatedAt: nowDate })
      .where(and(inArray(pedidos.id, [...ids]), isNotNull(pedidos.deletedAt)))
      .returning({
        id: pedidos.id,
        origen: pedidos.origen,
        estadoEnvio: pedidos.estadoEnvio,
        estadoPago: pedidos.estadoPago
      });

    if (restored.length === 0) return 0;

    await tx.insert(pedidoHistorial).values(
      restored.map((u) => ({
        pedidoId: u.id,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion: 'Restauró el pedido (Deshacer)'
      }))
    );

    const webPendientes = restored.filter(
      (u) => u.origen === 'TIENDA_WEB' && u.estadoEnvio === 'Pendiente'
    );
    if (webPendientes.length > 0) {
      const webIds = webPendientes.map((u) => u.id);
      const [reservas, chequesRows] = await Promise.all([
        tx
          .select()
          .from(stockReservas)
          .where(and(inArray(stockReservas.pedidoId, webIds), eq(stockReservas.estado, 'LIBERADA'))),
        tx.select().from(pedidoCheques).where(inArray(pedidoCheques.pedidoId, webIds))
      ]);

      if (reservas.length > 0) {
        const allCodigos = Array.from(new Set(reservas.map((r) => r.codigo))).sort();
        const lockedVars = await tx
          .select()
          .from(catalogoVariantes)
          .where(inArray(catalogoVariantes.codigo, allCodigos))
          .orderBy(asc(catalogoVariantes.codigo))
          .for('update');
        const varMap = new Map(lockedVars.map((v) => [v.codigo, v]));

        for (const pedRow of webPendientes) {
          const resPed = reservas.filter((r) => r.pedidoId === pedRow.id);
          if (resPed.length === 0) continue;

          const chPed = chequesRows.filter((c) => c.pedidoId === pedRow.id);
          const tienePorRecibir = chPed.some((c) => c.estado === 'POR_RECIBIR');

          const faltantesCodigos: string[] = [];
          for (const r of resPed) {
            const vr = varMap.get(r.codigo);
            const disp = vr ? Math.max(0, vr.stockActual - vr.stockReservado) : 0;
            if (!vr || disp < r.cantidad) {
              faltantesCodigos.push(r.codigo);
            }
          }

          if (faltantesCodigos.length === 0) {
            for (const r of resPed) {
              const vr = varMap.get(r.codigo)!;
              const targetEstado: 'ACTIVA' | 'CONFIRMADA' =
                tienePorRecibir || (r.tipoReserva === 'PAGO_ONLINE' && pedRow.estadoPago === 'Falta pago')
                  ? 'ACTIVA'
                  : 'CONFIRMADA';
              if (targetEstado === 'ACTIVA') {
                vr.stockReservado += r.cantidad;
              } else {
                vr.stockActual = Math.max(0, vr.stockActual - r.cantidad);
              }
              await tx
                .update(catalogoVariantes)
                .set({
                  stockActual: vr.stockActual,
                  stockReservado: vr.stockReservado,
                  updatedAt: nowDate
                })
                .where(eq(catalogoVariantes.codigo, r.codigo));
              await tx
                .update(stockReservas)
                .set({ estado: targetEstado, updatedAt: nowDate })
                .where(eq(stockReservas.id, r.id));
              tocoStock = true;
            }
          } else {
            const aviso = `Pedido restaurado tras borrado accidental — verificar stock físico de código ${faltantesCodigos.join(', ')}`;
            await tx
              .update(pedidos)
              .set({
                incidenciaDeposito: aviso,
                incidenciaAt: nowDate,
                incidenciaPor: session.nombre,
                updatedAt: nowDate
              })
              .where(eq(pedidos.id, pedRow.id));
            await tx.insert(pedidoHistorial).values({
              pedidoId: pedRow.id,
              usuarioId: session.userId,
              usuarioNombre: session.nombre,
              rol: rolLabel,
              accion: aviso
            });
          }
        }
      }
    }

    return restored.length;
  });

  if (tocoStock) revalidateCatalogoSafely();
  return count;
};

export const importarPedidosHistoricosDal = async (
  nuevos: ReadonlyArray<Pedido>
): Promise<{ importados: number; duplicadosOmitidos: number }> => {
  const session = await requireAdmin();
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const claves = new Set(
      store.pedidos
        .filter((p) => !p.deletedAt)
        .map((p) => `${p.numeroPedido.replace(/^0+/, '')}|${normalizarTexto(p.cliente)}`)
    );
    const nums = new Set(store.pedidos.map((p) => p.numeroPedido));
    let importados = 0;
    let duplicadosOmitidos = 0;

    for (const p of nuevos) {
      const clave = `${p.numeroPedido.replace(/^0+/, '')}|${normalizarTexto(p.cliente)}`;
      if (claves.has(clave) || nums.has(p.numeroPedido)) {
        duplicadosOmitidos += 1;
        continue;
      }
      claves.add(clave);
      nums.add(p.numeroPedido);
      const id = randomUUID();
      store.pedidos.unshift({
        ...p,
        id,
        createdBy: session.userId,
        incidenciaDeposito: '',
        incidenciaAt: null,
        incidenciaPor: '',
        asignaciones: [],
        historial: [
          {
            fechaHora: formatNowDateTime(),
            usuario: session.nombre,
            rol: rolLabel,
            accion: 'Importado desde planilla general'
          }
        ]
      });
      importados += 1;
    }

    const maxActual = store.pedidos.reduce((acc, p) => {
      const n = parseInt(p.numeroPedido.replace(/\D/g, ''), 10);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, store.nextNumeroSeq);
    store.nextNumeroSeq = maxActual;
    writeLocalStore(store);
    return { importados, duplicadosOmitidos };
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const existentes = await tx
      .select({ numeroPedido: pedidos.numeroPedido, cliente: pedidos.cliente })
      .from(pedidos);

    const claves = new Set(
      existentes.map((p) => `${p.numeroPedido.replace(/^0+/, '')}|${normalizarTexto(p.cliente)}`)
    );
    const nums = new Set(existentes.map((p) => p.numeroPedido));

    let importados = 0;
    let duplicadosOmitidos = 0;

    for (const p of nuevos) {
      const clave = `${p.numeroPedido.replace(/^0+/, '')}|${normalizarTexto(p.cliente)}`;
      if (claves.has(clave) || nums.has(p.numeroPedido)) {
        duplicadosOmitidos += 1;
        continue;
      }
      claves.add(clave);
      nums.add(p.numeroPedido);

      const newId = randomUUID();
      const hoyImport = getTodayISO();
      const directoImport = p.montoAbonadoDirecto ?? p.montoAbonado;
      await tx.insert(pedidos).values({
        id: newId,
        numeroPedido: p.numeroPedido,
        cliente: p.cliente,
        vendedor: p.vendedor,
        whatsapp: p.whatsapp,
        fechaPedido: p.fechaPedido,
        despachoPrevisto: p.despachoPrevisto || null,
        fechaDespacho: p.fechaDespacho || null,
        fechaEntrega: p.fechaEntrega || null,
        descuentoPorc: toNumericString(p.descuentoPorc),
        subtotalNeto: toNumericString(p.subtotalNeto),
        montoDescuento: toNumericString(p.montoDescuento),
        baseImponible: toNumericString(p.baseImponible),
        iva21: toNumericString(p.iva21),
        totalFacturado: toNumericString(p.totalFacturado),
        totalFacturadoOverride:
          p.totalFacturadoOverride !== undefined ? toNumericString(p.totalFacturadoOverride) : null,
        medioPago: p.medioPago,
        montoAbonado: toNumericString(p.montoAbonado),
        montoAbonadoDirecto: toNumericString(directoImport),
        montoCheque: toNumericString(p.montoCheque),
        chequeAcreditado: p.chequeAcreditado,
        fechaRecepcionCheque: p.fechaRecepcionCheque || null,
        fechaAcreditacionCheque: p.fechaAcreditacionCheque || null,
        detalleCheque: p.detalleCheque,
        saldoPendiente: toNumericString(p.saldoPendiente),
        deudaSinRespaldo: toNumericString(p.deudaSinRespaldo),
        estadoPago: p.estadoPago,
        estadoArmado: p.estadoArmado,
        estadoEnvio: p.estadoEnvio,
        transporte: p.transporte,
        nroSeguimiento: p.nroSeguimiento,
        observaciones: p.observaciones,
        detalleManualImportado: p.detalleManualImportado ?? null,
        createdBy: session.userId,
        incidenciaDeposito: '',
        incidenciaPor: '',
        version: 1
      });

      if (p.cheques && p.cheques.length > 0) {
        await tx
          .insert(pedidoCheques)
          .values(p.cheques.map((c) => toChequeDbInsertRow(newId, c)));
      } else if (toCents(p.montoCheque) > 0) {
        const recep = p.fechaRecepcionCheque || p.fechaPedido || hoyImport;
        const acred = p.fechaAcreditacionCheque || addDaysISO(recep, 30);
        await tx.insert(pedidoCheques).values(
          toChequeDbInsertRow(newId, {
            id: randomUUID(),
            monto: p.montoCheque,
            tipo: 'FISICO',
            numeroCheque: '',
            banco: '',
            emisor: '',
            fechaRecepcion: recep,
            fechaAcreditacion: acred,
            estado: p.chequeAcreditado ? 'ACREDITADO' : 'PENDIENTE',
            ...(p.chequeAcreditado ? { acreditadoAt: new Date().toISOString() } : {}),
            motivoRechazo: '',
            observaciones: p.detalleCheque || 'Cheque importado'
          })
        );
      }

      await tx.insert(pedidoHistorial).values({
        pedidoId: newId,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion: 'Importado desde planilla general'
      });

      importados += 1;
    }

    await tx.execute(sql`SELECT public.sync_pedidos_numero_seq()`);
    return { importados, duplicadosOmitidos };
  });
};

export const reiniciarSistemaDal = async (): Promise<void> => {
  await requireAdmin();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    store.pedidos = [];
    store.pedidoAsignaciones = [];
    store.nextNumeroSeq = 0;
    writeLocalStore(store);
    return;
  }

  const db = getDb();
  await db.transaction(async (tx) => {
    await tx.delete(pedidos);
    await tx.execute(sql`SELECT setval('public.pedidos_numero_seq', 1, false)`);
  });
};

const computarDiffArticulos = (
  anteriores: ReadonlyArray<LineaPedido>,
  nuevas: ReadonlyArray<LineaPedido>,
  totalAnterior: number,
  totalNuevo: number
): {
  cambios: CambioArticuloAjuste[];
  partesHistorial: string[];
  unidadesAnteriores: number;
  unidadesNuevas: number;
} => {
  const antesByGrupo = new Map<string, LineaPedido>();
  for (const l of anteriores) antesByGrupo.set(l.idGrupo, l);

  const nuevasByGrupo = new Map<string, LineaPedido>();
  for (const l of nuevas) nuevasByGrupo.set(l.idGrupo, l);

  const ordenGrupos: string[] = [];
  const vistos = new Set<string>();
  for (const l of anteriores) {
    if (!vistos.has(l.idGrupo)) {
      vistos.add(l.idGrupo);
      ordenGrupos.push(l.idGrupo);
    }
  }
  for (const l of nuevas) {
    if (!vistos.has(l.idGrupo)) {
      vistos.add(l.idGrupo);
      ordenGrupos.push(l.idGrupo);
    }
  }

  const cambios: CambioArticuloAjuste[] = [];
  const partesHistorial: string[] = [];

  for (const idGrupo of ordenGrupos) {
    const antes = antesByGrupo.get(idGrupo);
    const despues = nuevasByGrupo.get(idGrupo);

    if (antes && !despues) {
      cambios.push({
        tipo: 'quitado',
        nombreProducto: antes.nombreProducto,
        cantidadAnterior: antes.cantidadTotal,
        cantidadNueva: 0
      });
      partesHistorial.push(`Quitó: ${antes.nombreProducto} (${antes.cantidadTotal} u.)`);
      continue;
    }

    if (!antes && despues) {
      const detalle =
        despues.estado === 'OK' && despues.desglose.length >= 2
          ? despues.desglose
              .filter((d) => d.cantidad > 0)
              .map((d) => `${d.etiqueta}: ${d.cantidad}`)
              .join(', ')
          : undefined;
      cambios.push({
        tipo: 'agregado',
        nombreProducto: despues.nombreProducto,
        ...(detalle ? { detalle } : {}),
        cantidadAnterior: 0,
        cantidadNueva: despues.cantidadTotal
      });
      partesHistorial.push(`Agregó: ${despues.nombreProducto} (${despues.cantidadTotal} u.)`);
      continue;
    }

    if (antes && despues) {
      if (antes.estado === 'OK' && despues.estado === 'OK' && (antes.desglose.length >= 2 || despues.desglose.length >= 2)) {
        const varMapAntes = new Map<string, { etiqueta: string; qty: number }>();
        for (const d of antes.desglose) {
          varMapAntes.set(d.codigo, { etiqueta: d.etiqueta, qty: d.cantidad });
        }
        const varMapDespues = new Map<string, { etiqueta: string; qty: number }>();
        for (const d of despues.desglose) {
          varMapDespues.set(d.codigo, { etiqueta: d.etiqueta, qty: d.cantidad });
        }
        const codigosVar = Array.from(new Set([...varMapAntes.keys(), ...varMapDespues.keys()]));
        for (const cod of codigosVar) {
          const prevVar = varMapAntes.get(cod);
          const nextVar = varMapDespues.get(cod);
          const qAntes = prevVar?.qty ?? 0;
          const qDespues = nextVar?.qty ?? 0;
          if (qAntes !== qDespues) {
            const etiqueta = nextVar?.etiqueta || prevVar?.etiqueta || cod;
            const delta = qDespues - qAntes;
            const deltaSign = delta > 0 ? `+${delta}` : `${delta}`;
            cambios.push({
              tipo: 'modificado',
              nombreProducto: despues.nombreProducto,
              detalle: etiqueta,
              cantidadAnterior: qAntes,
              cantidadNueva: qDespues
            });
            partesHistorial.push(`${despues.nombreProducto} · ${etiqueta} (${cod}): ${qAntes} → ${qDespues} u. (${deltaSign})`);
          }
        }
      } else if (antes.cantidadTotal !== despues.cantidadTotal || antes.estado !== despues.estado) {
        const delta = despues.cantidadTotal - antes.cantidadTotal;
        const deltaSign = delta > 0 ? `+${delta}` : `${delta}`;
        cambios.push({
          tipo: 'modificado',
          nombreProducto: despues.nombreProducto,
          cantidadAnterior: antes.cantidadTotal,
          cantidadNueva: despues.cantidadTotal
        });
        partesHistorial.push(
          `${despues.nombreProducto}: ${antes.cantidadTotal} → ${despues.cantidadTotal} u.${delta !== 0 ? ` (${deltaSign})` : ''}`
        );
      }
    }
  }

  const unidadesAnteriores = anteriores.reduce((acc, l) => acc + l.cantidadTotal, 0);
  const unidadesNuevas = nuevas.reduce((acc, l) => acc + l.cantidadTotal, 0);

  if (partesHistorial.length === 0) {
    partesHistorial.push(
      `Sin cambios de unidades (${unidadesNuevas} u.) · Total: ${formatARS(totalAnterior)} → ${formatARS(totalNuevo)}`
    );
  }

  return {
    cambios,
    partesHistorial,
    unidadesAnteriores,
    unidadesNuevas
  };
};

const ejecutarAjusteArticulosCore = (
  actual: Pedido,
  input: ActualizarArticulosInput,
  session: SessionUser,
  customCatalogo: ReadonlyArray<ProductoCustomRecord>
): {
  actualizado: Pedido;
  resumenAjuste: ResumenAjusteArticulos;
  accionesHistorial: string[];
  depositoAsigIds: string[];
} => {
  if (!isPedidoVisibleForSession(actual, session)) {
    throw new AuthError('No tenés acceso a este pedido.', 403);
  }
  if (isDepositoRole(session.rol)) {
    throw new AuthError('Las cuentas de Depósito no pueden editar artículos ni montos de un pedido.', 403);
  }
  const esAdmin = session.rol === 'ADMIN';
  if (!esAdmin) {
    if (actual.montoAbonado > 0 || actual.chequeAcreditado) {
      throw new AuthError('Ya tiene cobros registrados; pedile el ajuste a Administración.', 403);
    }
    if (actual.estadoEnvio !== 'Pendiente' || actual.estadoArmado === 'Listo') {
      throw new AuthError('El pedido ya fue marcado Listo o Despachado; pedile el ajuste a Administración.', 403);
    }
    if (actual.asignaciones.some((a) => isDepositoRole(a.usuarioRol))) {
      throw new AuthError('Ya fue enviado a Depósito; pedile el ajuste a Administración.', 403);
    }
  }

  if (actual.version !== input.expectedVersion) {
    throw new ConflictError();
  }
  if (input.lineas.length === 0) {
    throw new Error('El pedido debe tener al menos un artículo.');
  }

  const lineasSeguras = sanitizarLineasContraCatalogo(input.lineas, customCatalogo, actual.lineas);
  const faltantesSiguiente = lineasSeguras.filter((l) => l.requiereRevision || l.estado !== 'OK').length;

  if (actual.estadoEnvio !== 'Pendiente') {
    if (!input.confirmarSobreDespachado) {
      throw new Error('Confirmá explícitamente el ajuste sobre este pedido ya despachado o entregado.');
    }
    if (faltantesSiguiente > 0) {
      throw new Error('Definí los talles/colores de los artículos nuevos antes de guardar en un pedido ya despachado.');
    }
  }

  const prevTotalCents = toCents(actual.totalFacturado);
  const prevAbonadoCents = toCents(actual.montoAbonado);
  const prevChequeCents = toCents(actual.montoCheque);

  const previewBase: PedidoBase = {
    ...actual,
    lineas: lineasSeguras,
    totalFacturadoOverride: undefined
  };
  const preview = recalcularPedido(previewBase);
  const nuevoTotalCents = toCents(preview.totalFacturado);

  let saldoAFavorGenerado = 0;
  let nextObservaciones = actual.observaciones;
  const accionesExtra: string[] = [];

  if (prevAbonadoCents > nuevoTotalCents) {
    saldoAFavorGenerado = fromCents(prevAbonadoCents - nuevoTotalCents);
    const notaSaldoAFavor = `Saldo a favor del cliente por ajuste de stock: ${formatARS(saldoAFavorGenerado)} (había abonado ${formatARS(actual.montoAbonado)} · nuevo total ${formatARS(preview.totalFacturado)})`;
    nextObservaciones = [actual.observaciones.trim(), notaSaldoAFavor].filter(Boolean).join(' · ');
    accionesExtra.push(notaSaldoAFavor);
  }

  let diferenciaCheque = 0;
  const tieneMultiCheques = Array.isArray(actual.cheques) && actual.cheques.length > 0;
  const chequesPendientesCents = tieneMultiCheques
    ? (actual.cheques ?? []).reduce(
        (acc, c) => (c.estado === 'PENDIENTE' ? acc + toCents(c.monto) : acc),
        0
      )
    : actual.medioPago === 'Cheque' && !actual.chequeAcreditado
      ? prevChequeCents
      : 0;

  if (chequesPendientesCents > 0) {
    const saldoDisponibleParaPendientesCents = Math.max(
      0,
      nuevoTotalCents - Math.min(prevAbonadoCents, nuevoTotalCents)
    );
    if (chequesPendientesCents > saldoDisponibleParaPendientesCents) {
      diferenciaCheque = fromCents(chequesPendientesCents - saldoDisponibleParaPendientesCents);
      if (diferenciaCheque > 0) {
        if (tieneMultiCheques) {
          accionesExtra.push(
            `Revisar cartera de cheques: los cheques pendientes (${formatARS(fromCents(chequesPendientesCents))}) superan el saldo restante (${formatARS(fromCents(saldoDisponibleParaPendientesCents))}) tras el ajuste de stock`
          );
        } else {
          accionesExtra.push(`Revisar el cheque recibido por una diferencia de ${formatARS(diferenciaCheque)}`);
        }
      }
    }
  }

  const depositoAsigIds = actual.asignaciones
    .filter((a) => isDepositoRole(a.usuarioRol))
    .map((a) => a.id);
  const avisoRelecturaDeposito = depositoAsigIds.length > 0;
  if (avisoRelecturaDeposito) {
    accionesExtra.push('Artículos modificados después de enviar a Depósito — requiere revisar hoja');
  }

  const incidenciaResuelta = Boolean(actual.incidenciaDeposito && esAdmin && input.resolverIncidencia === true);
  if (incidenciaResuelta) {
    accionesExtra.push('Marcó como resuelto el aviso de Depósito al ajustar artículos');
  }

  const diff = computarDiffArticulos(actual.lineas, lineasSeguras, actual.totalFacturado, preview.totalFacturado);
  const accionPrincipal = `Ajustó artículos: ${diff.partesHistorial.join(' · ')} · Total: ${formatARS(fromCents(prevTotalCents))} → ${formatARS(preview.totalFacturado)}`;
  const accionesHistorial = [accionPrincipal, ...accionesExtra];

  const now = Date.now();
  const hora = formatNowDateTime();
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nuevosEventos: HistorialEvento[] = [...accionesHistorial].reverse().map((accion) => ({
    fechaHora: hora,
    usuario: session.nombre,
    rol: rolLabel,
    accion
  }));

  const actualizado = recalcularPedido({
    ...previewBase,
    observaciones: nextObservaciones,
    incidenciaDeposito: incidenciaResuelta ? '' : actual.incidenciaDeposito,
    incidenciaAt: incidenciaResuelta ? null : actual.incidenciaAt,
    incidenciaPor: incidenciaResuelta ? '' : actual.incidenciaPor,
    asignaciones: actual.asignaciones.map((a) =>
      depositoAsigIds.includes(a.id)
        ? { ...a, requiereRelectura: true, vistoAt: null, updatedAt: now }
        : a
    ),
    version: actual.version + 1,
    updatedAt: now,
    historial: [...nuevosEventos, ...actual.historial]
  });

  const resumenAjuste: ResumenAjusteArticulos = {
    cambios: diff.cambios,
    totalAnterior: actual.totalFacturado,
    totalNuevo: actualizado.totalFacturado,
    unidadesAnteriores: diff.unidadesAnteriores,
    unidadesNuevas: diff.unidadesNuevas,
    saldoAFavorGenerado,
    diferenciaCheque,
    avisoRelecturaDeposito,
    incidenciaResuelta
  };

  return {
    actualizado,
    resumenAjuste,
    accionesHistorial,
    depositoAsigIds
  };
};

export const actualizarArticulosPedidoDal = async (
  input: ActualizarArticulosInput
): Promise<ActualizarArticulosResult> => {
  const session = await requireSession();
  const customCatalogo = await listarProductosCustomDal(false);
  const rolLabel = rolUsuarioToLabel(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === input.pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const actualWithAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;

    const { actualizado, resumenAjuste, depositoAsigIds } = ejecutarAjusteArticulosCore(
      actualWithAsig,
      input,
      session,
      customCatalogo
    );

    const now = actualizado.updatedAt;
    for (const asig of store.pedidoAsignaciones) {
      if (depositoAsigIds.includes(asig.id)) {
        asig.requiereRelectura = true;
        asig.vistoAt = null;
        asig.updatedAt = now;
      }
    }

    store.pedidos[idx] = actualizado;
    writeLocalStore(store);

    return {
      pedido: sanitizePedidoForRole(actualizado, session.rol, session.userId),
      resumenAjuste
    };
  }

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, input.pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = rows[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } =
      await fetchRelacionesPedidos(tx, [input.pedidoId]);

    const actual = mapDbRowsToPedidos(
      [pr],
      lineasRows,
      historialRows,
      asignacionesRows,
      chequesRows,
      pagosRows
    )[0]!;
    const { actualizado, resumenAjuste, accionesHistorial, depositoAsigIds } = ejecutarAjusteArticulosCore(
      actual,
      input,
      session,
      customCatalogo
    );

    const nowDate = new Date(actualizado.updatedAt);
    const updatedRows = await tx
      .update(pedidos)
      .set({
        subtotalNeto: toNumericString(actualizado.subtotalNeto),
        montoDescuento: toNumericString(actualizado.montoDescuento),
        baseImponible: toNumericString(actualizado.baseImponible),
        iva21: toNumericString(actualizado.iva21),
        totalFacturado: toNumericString(actualizado.totalFacturado),
        totalFacturadoOverride: null,
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericString(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericString(actualizado.montoAbonadoDirecto ?? 0),
        montoCheque: toNumericString(actualizado.montoCheque),
        chequeAcreditado: actualizado.chequeAcreditado,
        fechaRecepcionCheque: actualizado.fechaRecepcionCheque || null,
        fechaAcreditacionCheque: actualizado.fechaAcreditacionCheque || null,
        detalleCheque: actualizado.detalleCheque,
        saldoPendiente: toNumericString(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericString(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        estadoArmado: actualizado.estadoArmado,
        observaciones: actualizado.observaciones,
        incidenciaDeposito: actualizado.incidenciaDeposito,
        incidenciaAt: actualizado.incidenciaAt ? new Date(actualizado.incidenciaAt) : null,
        incidenciaPor: actualizado.incidenciaPor,
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(and(eq(pedidos.id, input.pedidoId), eq(pedidos.version, actual.version)))
      .returning({ id: pedidos.id });

    if (updatedRows.length === 0) {
      throw new ConflictError();
    }

    await tx.delete(pedidoLineas).where(eq(pedidoLineas.pedidoId, input.pedidoId));
    await tx.insert(pedidoLineas).values(
      actualizado.lineas.map((l, idx) => ({
        pedidoId: input.pedidoId,
        idLinea: l.idLinea,
        idGrupo: l.idGrupo,
        orden: typeof l.orden === 'number' && Number.isFinite(l.orden) ? l.orden : idx,
        nombreProducto: l.nombreProducto,
        rubro: l.rubro,
        precioUnitarioNeto: toNumericString(l.precioUnitarioNeto),
        cantidadTotal: l.cantidadTotal,
        notaCliente: l.notaCliente,
        estado: l.estado,
        requiereRevision: l.requiereRevision,
        motivoRevision: l.motivoRevision ?? null,
        desgloseJson: l.desglose
      }))
    );

    if (depositoAsigIds.length > 0) {
      await tx
        .update(pedidoAsignaciones)
        .set({
          requiereRelectura: true,
          vistoAt: null,
          updatedAt: nowDate
        })
        .where(inArray(pedidoAsignaciones.id, depositoAsigIds));
    }

    await tx.insert(pedidoHistorial).values(
      accionesHistorial.map((accion) => ({
        pedidoId: input.pedidoId,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion
      }))
    );

    return { actualizado, resumenAjuste };
  });

  return {
    pedido: sanitizePedidoForRole(result.actualizado, session.rol, session.userId),
    resumenAjuste: result.resumenAjuste
  };
};

type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

interface MutacionChequesOutcome {
  nextCheques: ChequePedido[];
  accionesHistorial: string[];
  applyDbOp: (tx: DbTransaction, nowDate: Date) => Promise<void>;
  applyLocalOp?: (store: LocalDevStore, nowDate: Date) => void;
  onAfterCommit?: () => Promise<void> | void;
}

const consolidarReservasChequesPorRecibirLocal = (
  store: LocalDevStore,
  pedidoId: string,
  nowMs: number
): number => {
  let totalUnidades = 0;
  for (const r of store.stockReservas) {
    if (
      r.pedidoId === pedidoId &&
      r.estado === 'ACTIVA' &&
      r.tipoReserva === 'CHEQUE_POR_RECIBIR'
    ) {
      r.estado = 'CONFIRMADA';
      r.updatedAt = nowMs;
      const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo);
      if (vr) {
        vr.stockActual = Math.max(0, vr.stockActual - r.cantidad);
        vr.stockReservado = Math.max(0, vr.stockReservado - r.cantidad);
        vr.updatedAt = nowMs;
      }
      totalUnidades += r.cantidad;
    }
  }
  return totalUnidades;
};

const consolidarReservasChequesPorRecibirDb = async (
  tx: DbTransaction,
  pedidoId: string,
  nowDate: Date
): Promise<number> => {
  const reservas = await tx
    .select({
      id: stockReservas.id,
      codigo: stockReservas.codigo,
      cantidad: stockReservas.cantidad
    })
    .from(stockReservas)
    .where(
      and(
        eq(stockReservas.pedidoId, pedidoId),
        eq(stockReservas.estado, 'ACTIVA'),
        eq(stockReservas.tipoReserva, 'CHEQUE_POR_RECIBIR')
      )
    );

  if (reservas.length === 0) return 0;

  const porCodigo = new Map<string, number>();
  let totalUnidades = 0;
  for (const r of reservas) {
    porCodigo.set(r.codigo, (porCodigo.get(r.codigo) ?? 0) + r.cantidad);
    totalUnidades += r.cantidad;
  }

  const codigos = Array.from(porCodigo.keys()).sort();
  await tx
    .select({ codigo: catalogoVariantes.codigo })
    .from(catalogoVariantes)
    .where(inArray(catalogoVariantes.codigo, codigos))
    .orderBy(asc(catalogoVariantes.codigo))
    .for('update');

  for (const codigo of codigos) {
    const qty = porCodigo.get(codigo) ?? 0;
    if (qty > 0) {
      await tx
        .update(catalogoVariantes)
        .set({
          stockActual: sql`GREATEST(0, ${catalogoVariantes.stockActual} - ${qty})`,
          stockReservado: sql`GREATEST(0, ${catalogoVariantes.stockReservado} - ${qty})`,
          updatedAt: nowDate
        })
        .where(eq(catalogoVariantes.codigo, codigo));
    }
  }

  await tx
    .update(stockReservas)
    .set({
      estado: 'CONFIRMADA',
      updatedAt: nowDate
    })
    .where(inArray(stockReservas.id, reservas.map((r) => r.id)));

  return totalUnidades;
};

const prepararChequesBase = (
  actual: Pedido,
  hoy: string
): { cheques: ChequePedido[]; legacyCreated: ChequePedido | null } => {
  if (Array.isArray(actual.cheques)) {
    return { cheques: [...actual.cheques], legacyCreated: null };
  }
  if (toCents(actual.montoCheque) > 0) {
    const fechaRecep = actual.fechaRecepcionCheque || actual.fechaPedido || hoy;
    const fechaAcred = actual.fechaAcreditacionCheque || addDaysISO(fechaRecep, 30);
    const legacy: ChequePedido = {
      id: randomUUID(),
      monto: fromCents(toCents(actual.montoCheque)),
      tipo: 'FISICO',
      numeroCheque: '',
      banco: '',
      emisor: '',
      fechaRecepcion: fechaRecep,
      fechaAcreditacion: fechaAcred,
      estado: 'PENDIENTE',
      motivoRechazo: '',
      observaciones: actual.detalleCheque || 'Cheque previo migrado'
    };
    return { cheques: [legacy], legacyCreated: legacy };
  }
  return { cheques: [], legacyCreated: null };
};

const etiquetaChequeHistorial = (cheque: ChequePedido): string =>
  cheque.numeroCheque ? `#${cheque.numeroCheque}` : 'S/N';

const ejecutarMutacionChequesDal = async (
  pedidoId: string,
  expectedVersion: number,
  buildMutation: (
    actual: Pedido,
    chequesBase: ChequePedido[],
    directoCents: number,
    hoy: string,
    nowMs: number,
    sessionNombre: string
  ) => MutacionChequesOutcome
): Promise<Pedido> => {
  const session = await requireAdmin();
  const hoy = getTodayISO();
  const rolLabel = rolUsuarioToLabel(session.rol);

  const construirActualizado = (
    actual: Pedido,
    nextCheques: ChequePedido[],
    directoCents: number,
    accionesHistorial: string[],
    nowMs: number
  ): Pedido => {
    const hora = formatNowDateTime();
    const nuevosEventos: HistorialEvento[] = [...accionesHistorial].reverse().map((accion) => ({
      fechaHora: hora,
      usuario: session.nombre,
      rol: rolLabel,
      accion
    }));

    return recalcularPedido({
      ...actual,
      montoAbonadoDirecto: fromCents(directoCents),
      cheques: ordenarChequesPedido(nextCheques),
      version: actual.version + 1,
      updatedAt: nowMs,
      historial: [...nuevosEventos, ...actual.historial]
    });
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const actualWithAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
    if (actualWithAsig.version !== expectedVersion) {
      throw new ConflictError();
    }

    const { cheques: chequesBase } = prepararChequesBase(actualWithAsig, hoy);
    const directoCents = toCents(actualWithAsig.montoAbonadoDirecto ?? actualWithAsig.montoAbonado);
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const outcome = buildMutation(actualWithAsig, chequesBase, directoCents, hoy, nowMs, session.nombre);
    const actualizado = construirActualizado(
      actualWithAsig,
      outcome.nextCheques,
      directoCents,
      outcome.accionesHistorial,
      nowMs
    );

    const finalAsig = store.pedidoAsignaciones.filter((a) => a.pedidoId === pedidoId);
    store.pedidos[idx] = { ...actualizado, asignaciones: finalAsig };
    outcome.applyLocalOp?.(store, nowDate);
    writeLocalStore(store);
    await outcome.onAfterCommit?.();
    return sanitizePedidoForRole({ ...actualizado, asignaciones: finalAsig }, session.rol, session.userId);
  }

  let afterCommitHook: (() => Promise<void> | void) | undefined;
  const db = getDb();
  const updated = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = rows[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const { lineasRows, historialRows, asignacionesRows, chequesRows, pagosRows } =
      await fetchRelacionesPedidos(tx, [pedidoId]);
    const actual = mapDbRowsToPedidos(
      [pr],
      lineasRows,
      historialRows,
      asignacionesRows,
      chequesRows,
      pagosRows
    )[0]!;
    if (actual.version !== expectedVersion) {
      throw new ConflictError();
    }

    const { cheques: chequesBase, legacyCreated } = prepararChequesBase(actual, hoy);
    const directoCents = toCents(actual.montoAbonadoDirecto ?? actual.montoAbonado);
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);
    const outcome = buildMutation(actual, chequesBase, directoCents, hoy, nowMs, session.nombre);
    afterCommitHook = outcome.onAfterCommit;
    const actualizado = construirActualizado(
      actual,
      outcome.nextCheques,
      directoCents,
      outcome.accionesHistorial,
      nowMs
    );

    const updatedRows = await tx
      .update(pedidos)
      .set({
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericString(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericString(actualizado.montoAbonadoDirecto ?? 0),
        montoCheque: toNumericString(actualizado.montoCheque),
        chequeAcreditado: actualizado.chequeAcreditado,
        fechaRecepcionCheque: actualizado.fechaRecepcionCheque || null,
        fechaAcreditacionCheque: actualizado.fechaAcreditacionCheque || null,
        detalleCheque: actualizado.detalleCheque,
        saldoPendiente: toNumericString(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericString(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(and(eq(pedidos.id, pedidoId), eq(pedidos.version, actual.version), isNull(pedidos.deletedAt)))
      .returning({ id: pedidos.id });

    if (updatedRows.length === 0) {
      throw new ConflictError();
    }

    if (legacyCreated) {
      await tx.insert(pedidoCheques).values(toChequeDbInsertRow(pedidoId, legacyCreated));
    }

    await outcome.applyDbOp(tx, nowDate);

    if (outcome.accionesHistorial.length > 0) {
      await tx.insert(pedidoHistorial).values(
        outcome.accionesHistorial.map((accion) => ({
          pedidoId,
          usuarioId: session.userId,
          usuarioNombre: session.nombre,
          rol: rolLabel,
          accion
        }))
      );
    }

    return actualizado;
  });

  await afterCommitHook?.();
  return sanitizePedidoForRole(updated, session.rol, session.userId);
};

export const agregarChequesPedidoDal = async (input: AgregarChequesInput): Promise<Pedido> => {
  if (!input.cheques || input.cheques.length === 0) {
    throw new Error('Ingresá al menos un cheque.');
  }

  return ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (actual, chequesBase, directoCents, hoy) => {
      const nuevos = input.cheques.map((c) => normalizarChequeInput(c, hoy));
      const nextCheques = [...chequesBase, ...nuevos];
      assertSinExcesoCheques(
        directoCents,
        nextCheques,
        toCents(actual.totalFacturado),
        'Los cheques superan el saldo restante del pedido'
      );

      const sumaNuevosCents = nuevos.reduce((acc, c) => acc + toCents(c.monto), 0);
      const accion =
        nuevos.length === 1
          ? `Agregó cheque ${etiquetaChequeHistorial(nuevos[0]!)} (${formatARS(nuevos[0]!.monto)} · vence ${formatShortDate(nuevos[0]!.fechaAcreditacion)})`
          : `Agregó ${nuevos.length} cheques por ${formatARS(fromCents(sumaNuevosCents))}`;

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyDbOp: async (tx) => {
          await tx
            .insert(pedidoCheques)
            .values(nuevos.map((c) => toChequeDbInsertRow(input.pedidoId, c)));
        }
      };
    }
  );
};

export const actualizarEstadoChequeDal = async (
  input: ActualizarEstadoChequeInput
): Promise<Pedido> => {
  let stockTocado = false;
  return ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (actual, chequesBase, directoCents, _hoy, nowMs, sessionNombre) => {
      const idx = chequesBase.findIndex((c) => c.id === input.chequeId);
      if (idx === -1) {
        throw new Error('Cheque no encontrado en el pedido.');
      }
      const target = chequesBase[idx]!;
      const nowIso = new Date(nowMs).toISOString();
      let actualizadoCheque: ChequePedido;
      let accion: string;

      if (input.accion === 'CONFIRMAR_RECIBIDO') {
        if (target.estado !== 'POR_RECIBIR') {
          throw new Error('Solo se pueden confirmar cheques en estado "Por recibir".');
        }
        actualizadoCheque = {
          ...target,
          estado: 'PENDIENTE',
          recibidoAt: nowIso,
          recibidoPor: sessionNombre,
          motivoRechazo: ''
        };
        accion = `Confirmó recepción de cheque ${etiquetaChequeHistorial(target)} (${formatARS(target.monto)})`;
      } else if (input.accion === 'ACREDITAR') {
        if (target.estado === 'POR_RECIBIR') {
          throw new Error('Confirmá primero la recepción del cheque antes de acreditarlo.');
        }
        if (target.estado === 'RECHAZADO') {
          throw new Error('No se puede acreditar un cheque rechazado; revertilo a pendiente primero.');
        }
        if (target.estado === 'ACREDITADO') {
          throw new Error('Este cheque ya figura acreditado.');
        }
        actualizadoCheque = {
          ...target,
          estado: 'ACREDITADO',
          acreditadoAt: nowIso,
          motivoRechazo: ''
        };
        accion = `Acreditó cheque ${etiquetaChequeHistorial(target)} (${formatARS(target.monto)})`;
      } else if (input.accion === 'REVERTIR_PENDIENTE') {
        if (target.estado === 'POR_RECIBIR') {
          throw new Error('Confirmá la recepción del cheque para pasarlo a En cartera.');
        }
        if (target.estado === 'PENDIENTE') {
          throw new Error('Este cheque ya está pendiente.');
        }
        actualizadoCheque = {
          ...target,
          estado: 'PENDIENTE',
          acreditadoAt: undefined,
          motivoRechazo: ''
        };
        const nextPreview = chequesBase.map((c, i) => (i === idx ? actualizadoCheque : c));
        if (target.estado === 'RECHAZADO') {
          assertSinExcesoCheques(
            directoCents,
            nextPreview,
            toCents(actual.totalFacturado),
            'Al reactivar este cheque se supera el total del pedido'
          );
        }
        accion = `Revirtió cheque ${etiquetaChequeHistorial(target)} (${formatARS(target.monto)}) a Pendiente`;
      } else {
        const motivo = (input.motivoRechazo ?? '').trim();
        if (!motivo) {
          throw new Error('Indicá el motivo del rechazo del cheque.');
        }
        actualizadoCheque = {
          ...target,
          estado: 'RECHAZADO',
          acreditadoAt: undefined,
          motivoRechazo: motivo
        };
        accion = `Marcó cheque ${etiquetaChequeHistorial(target)} (${formatARS(target.monto)}) como Rechazado: ${motivo}`;
      }

      const nextCheques = chequesBase.map((c, i) => (i === idx ? actualizadoCheque : c));
      const sinPorRecibirPendientes = !nextCheques.some((c) => c.estado === 'POR_RECIBIR');
      const debeConsolidarStock =
        target.estado === 'POR_RECIBIR' &&
        sinPorRecibirPendientes &&
        (input.accion === 'CONFIRMAR_RECIBIDO' ||
          nextCheques.some((c) => c.estado === 'PENDIENTE' || c.estado === 'ACREDITADO'));

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyLocalOp: (store) => {
          if (debeConsolidarStock) {
            const unidades = consolidarReservasChequesPorRecibirLocal(store, actual.id, nowMs);
            if (unidades > 0) stockTocado = true;
          }
        },
        applyDbOp: async (tx, nowDate) => {
          await tx
            .update(pedidoCheques)
            .set({
              estado: actualizadoCheque.estado,
              acreditadoAt: actualizadoCheque.acreditadoAt ? new Date(actualizadoCheque.acreditadoAt) : null,
              recibidoAt: actualizadoCheque.recibidoAt ? new Date(actualizadoCheque.recibidoAt) : null,
              recibidoPor: actualizadoCheque.recibidoPor ?? '',
              motivoRechazo: actualizadoCheque.motivoRechazo,
              updatedAt: nowDate
            })
            .where(and(eq(pedidoCheques.id, input.chequeId), eq(pedidoCheques.pedidoId, input.pedidoId)));

          if (debeConsolidarStock) {
            const unidades = await consolidarReservasChequesPorRecibirDb(tx, input.pedidoId, nowDate);
            if (unidades > 0) stockTocado = true;
          }
        },
        onAfterCommit: () => {
          if (stockTocado) revalidateCatalogoSafely();
        }
      };
    }
  );
};

export const confirmarChequesRecibidosPedidoDal = async (input: {
  pedidoId: string;
  expectedVersion: number;
}): Promise<Pedido> => {
  let stockTocado = false;
  return ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (actual, chequesBase, _directoCents, _hoy, nowMs, sessionNombre) => {
      const porRecibir = chequesBase.filter((c) => c.estado === 'POR_RECIBIR');
      if (porRecibir.length === 0) {
        throw new Error('No hay cheques "Por recibir" para confirmar en este pedido.');
      }
      const nowIso = new Date(nowMs).toISOString();
      const idsConfirmados = porRecibir.map((c) => c.id);
      const nextCheques: ChequePedido[] = chequesBase.map((c) =>
        c.estado === 'POR_RECIBIR'
          ? {
              ...c,
              estado: 'PENDIENTE',
              recibidoAt: nowIso,
              recibidoPor: sessionNombre,
              motivoRechazo: ''
            }
          : c
      );
      const sumaCents = porRecibir.reduce((acc, c) => acc + toCents(c.monto), 0);
      const accion =
        porRecibir.length === 1
          ? `Confirmó recepción de cheque ${etiquetaChequeHistorial(porRecibir[0]!)} (${formatARS(porRecibir[0]!.monto)})`
          : `Confirmó recepción de ${porRecibir.length} cheques por ${formatARS(fromCents(sumaCents))}`;

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyLocalOp: (store) => {
          const unidades = consolidarReservasChequesPorRecibirLocal(store, actual.id, nowMs);
          if (unidades > 0) stockTocado = true;
        },
        applyDbOp: async (tx, nowDate) => {
          await tx
            .update(pedidoCheques)
            .set({
              estado: 'PENDIENTE',
              recibidoAt: nowDate,
              recibidoPor: sessionNombre,
              motivoRechazo: '',
              updatedAt: nowDate
            })
            .where(and(eq(pedidoCheques.pedidoId, input.pedidoId), inArray(pedidoCheques.id, idsConfirmados)));

          const unidades = await consolidarReservasChequesPorRecibirDb(tx, input.pedidoId, nowDate);
          if (unidades > 0) stockTocado = true;
        },
        onAfterCommit: () => {
          if (stockTocado) revalidateCatalogoSafely();
        }
      };
    }
  );
};

export const acreditarChequesVencidosPedidoDal = async (input: {
  pedidoId: string;
  expectedVersion: number;
}): Promise<Pedido> =>
  ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (_actual, chequesBase, _directoCents, hoy, nowMs) => {
      const nowIso = new Date(nowMs).toISOString();
      const vencidos = chequesBase.filter(
        (c) => c.estado === 'PENDIENTE' && (!c.fechaAcreditacion || c.fechaAcreditacion <= hoy)
      );
      if (vencidos.length === 0) {
        throw new Error('No hay cheques al cobro o vencidos para acreditar en este pedido.');
      }

      const vencidosIds = new Set(vencidos.map((c) => c.id));
      const totalCents = vencidos.reduce((acc, c) => acc + toCents(c.monto), 0);
      const nextCheques = chequesBase.map((c) =>
        vencidosIds.has(c.id)
          ? { ...c, estado: 'ACREDITADO' as const, acreditadoAt: nowIso, motivoRechazo: '' }
          : c
      );

      const accion =
        vencidos.length === 1
          ? `Acreditó cheque vencido ${etiquetaChequeHistorial(vencidos[0]!)} (${formatARS(vencidos[0]!.monto)})`
          : `Acreditó ${vencidos.length} cheques vencidos por ${formatARS(fromCents(totalCents))}`;

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyDbOp: async (tx, nowDate) => {
          await tx
            .update(pedidoCheques)
            .set({
              estado: 'ACREDITADO',
              acreditadoAt: nowDate,
              motivoRechazo: '',
              updatedAt: nowDate
            })
            .where(
              and(
                eq(pedidoCheques.pedidoId, input.pedidoId),
                inArray(pedidoCheques.id, [...vencidosIds])
              )
            );
        }
      };
    }
  );

export const editarChequePedidoDal = async (input: EditarChequeInput): Promise<Pedido> =>
  ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (actual, chequesBase, directoCents) => {
      const idx = chequesBase.findIndex((c) => c.id === input.chequeId);
      if (idx === -1) {
        throw new Error('Cheque no encontrado en el pedido.');
      }
      const target = chequesBase[idx]!;
      const c = input.campos;

      let nextMonto = target.monto;
      if (c.monto !== undefined) {
        const nuevoCents = toCents(c.monto);
        if (nuevoCents <= 0) {
          throw new Error('El monto del cheque debe ser mayor a $0.');
        }
        if (target.estado === 'ACREDITADO' && nuevoCents !== toCents(target.monto)) {
          throw new Error('Revertí el cheque a Pendiente antes de modificar su monto.');
        }
        nextMonto = fromCents(nuevoCents);
      }

      const nextFechaRecepcion =
        c.fechaRecepcion !== undefined ? c.fechaRecepcion.trim() : target.fechaRecepcion;
      if (!ISO_DATE_REGEX.test(nextFechaRecepcion)) {
        throw new Error('Fecha de recepción de cheque inválida.');
      }
      const nextFechaAcreditacion =
        c.fechaAcreditacion !== undefined ? c.fechaAcreditacion.trim() : target.fechaAcreditacion;
      if (!ISO_DATE_REGEX.test(nextFechaAcreditacion)) {
        throw new Error('Fecha de acreditación de cheque inválida.');
      }

      const editado: ChequePedido = {
        ...target,
        monto: nextMonto,
        tipo: c.tipo !== undefined ? (c.tipo === 'ECHEQ' ? 'ECHEQ' : 'FISICO') : target.tipo,
        numeroCheque: c.numeroCheque !== undefined ? c.numeroCheque.trim() : target.numeroCheque,
        banco: c.banco !== undefined ? c.banco.trim() : target.banco,
        emisor: c.emisor !== undefined ? c.emisor.trim() : target.emisor,
        fechaRecepcion: nextFechaRecepcion,
        fechaAcreditacion: nextFechaAcreditacion,
        observaciones: c.observaciones !== undefined ? c.observaciones.trim() : target.observaciones
      };

      const nextCheques = chequesBase.map((item, i) => (i === idx ? editado : item));
      assertSinExcesoCheques(
        directoCents,
        nextCheques,
        toCents(actual.totalFacturado),
        'Los cheques superan el saldo restante del pedido'
      );

      const accion = `Editó cheque ${etiquetaChequeHistorial(editado)} (${formatARS(editado.monto)} · vence ${formatShortDate(editado.fechaAcreditacion)})`;

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyDbOp: async (tx, nowDate) => {
          await tx
            .update(pedidoCheques)
            .set({
              monto: toNumericString(editado.monto),
              tipo: editado.tipo,
              numeroCheque: editado.numeroCheque,
              banco: editado.banco,
              emisor: editado.emisor,
              fechaRecepcion: editado.fechaRecepcion,
              fechaAcreditacion: editado.fechaAcreditacion,
              observaciones: editado.observaciones,
              updatedAt: nowDate
            })
            .where(and(eq(pedidoCheques.id, input.chequeId), eq(pedidoCheques.pedidoId, input.pedidoId)));
        }
      };
    }
  );

export const eliminarChequePedidoDal = async (input: EliminarChequeInput): Promise<Pedido> => {
  const objetosAEliminar: Array<{
    storageProvider: StorageProviderComprobante;
    storageKey: string;
  }> = [];

  return ejecutarMutacionChequesDal(
    input.pedidoId,
    input.expectedVersion,
    (_actual, chequesBase) => {
      const target = chequesBase.find((c) => c.id === input.chequeId);
      if (!target) {
        throw new Error('Cheque no encontrado en el pedido.');
      }
      if (target.estado === 'ACREDITADO') {
        throw new Error('Revertí el cheque a Pendiente antes de eliminarlo.');
      }
      const nextCheques = chequesBase.filter((c) => c.id !== input.chequeId);
      const accion = `Eliminó cheque ${etiquetaChequeHistorial(target)} (${formatARS(target.monto)})`;

      return {
        nextCheques,
        accionesHistorial: [accion],
        applyLocalOp: (store) => {
          const matches = store.comprobantesCheques.filter(
            (comp) => comp.chequeId === input.chequeId && comp.pedidoId === input.pedidoId
          );
          for (const comp of matches) {
            objetosAEliminar.push({
              storageProvider: comp.storageProvider,
              storageKey: comp.storageKey
            });
          }
          if (matches.length > 0) {
            store.comprobantesCheques = store.comprobantesCheques.filter(
              (comp) => !(comp.chequeId === input.chequeId && comp.pedidoId === input.pedidoId)
            );
          }
        },
        applyDbOp: async (tx) => {
          const compRows = await tx
            .select({
              storageProvider: pedidoChequeComprobantes.storageProvider,
              storageKey: pedidoChequeComprobantes.storageKey
            })
            .from(pedidoChequeComprobantes)
            .where(
              and(
                eq(pedidoChequeComprobantes.chequeId, input.chequeId),
                eq(pedidoChequeComprobantes.pedidoId, input.pedidoId)
              )
            );
          for (const row of compRows) {
            objetosAEliminar.push({
              storageProvider: row.storageProvider,
              storageKey: row.storageKey
            });
          }
          await tx
            .delete(pedidoChequeComprobantes)
            .where(
              and(
                eq(pedidoChequeComprobantes.chequeId, input.chequeId),
                eq(pedidoChequeComprobantes.pedidoId, input.pedidoId)
              )
            );
          await tx
            .delete(pedidoCheques)
            .where(and(eq(pedidoCheques.id, input.chequeId), eq(pedidoCheques.pedidoId, input.pedidoId)));
        },
        onAfterCommit: async () => {
          for (const obj of objetosAEliminar) {
            await deleteComprobanteObjectBestEffort(obj.storageProvider, obj.storageKey);
          }
        }
      };
    }
  );
};

export const registrarPagoPedidoDal = async (
  input: RegistrarPagoPedidoInput
): Promise<Pedido> => {
  const session = await requireAdmin();
  const hoy = getTodayISO();
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nowMs = Date.now();
  const nuevoPago = normalizarPagoInput(
    input.pago,
    hoy,
    nowMs,
    session.nombre,
    'ERP'
  );
  const montoCents = toCents(nuevoPago.monto);
  const cleanReqId = nuevoPago.clientRequestId!;

  const construirActualizadoConPago = (actual: Pedido): Pedido => {
    const chequesAcredCents = Array.isArray(actual.cheques)
      ? actual.cheques.reduce((acc, c) => (c.estado === 'ACREDITADO' ? acc + toCents(c.monto) : acc), 0)
      : actual.chequeAcreditado
        ? toCents(actual.montoCheque)
        : 0;
    const directoActualCents = toCents(actual.montoAbonadoDirecto ?? 0);
    const cobradoActualCents = directoActualCents + chequesAcredCents;
    const totalCents = toCents(actual.totalFacturado);

    if (cobradoActualCents + montoCents > totalCents) {
      throw new Error(
        `El cobro supera el saldo pendiente del pedido (${formatARS(actual.saldoPendiente)}).`
      );
    }

    const basePagos: PagoPedido[] = Array.isArray(actual.pagos)
      ? [...actual.pagos]
      : directoActualCents > 0
        ? [
            normalizarPagoInput(
              {
                fechaPago: actual.fechaPedido || hoy,
                monto: fromCents(directoActualCents),
                medio: 'TRANSFERENCIA',
                cuentaDestino: 'Santander',
                referencia: '',
                observaciones: 'Saldo previo consolidado'
              },
              hoy,
              actual.createdAt || nowMs,
              'Migración',
              'MIGRACION'
            )
          ]
        : [];

    const nextPagos = ordenarPagosPedido([nuevoPago, ...basePagos]);
    const refPart = nuevoPago.referencia ? ` · Ref: ${nuevoPago.referencia}` : '';
    const accion = `Registró cobro de ${formatARS(nuevoPago.monto)} (${nuevoPago.medio} · ${nuevoPago.cuentaDestino}${refPart})`;

    return recalcularPedido({
      ...actual,
      medioPago: actual.medioPago === 'Sin pagar' ? 'Transferencia / Efectivo' : actual.medioPago,
      pagos: nextPagos,
      version: actual.version + 1,
      updatedAt: nowMs,
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion
        },
        ...actual.historial
      ]
    });
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === input.pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const actualWithAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;

    const yaRegistrado = (actualWithAsig.pagos ?? []).find(
      (pg) => pg.clientRequestId && pg.clientRequestId === cleanReqId
    );
    if (yaRegistrado) {
      return sanitizePedidoForRole(actualWithAsig, session.rol, session.userId);
    }

    if (actualWithAsig.version !== input.expectedVersion) {
      throw new ConflictError();
    }

    const actualizado = construirActualizadoConPago(actualWithAsig);
    const finalAsig = store.pedidoAsignaciones.filter((a) => a.pedidoId === input.pedidoId);
    store.pedidos[idx] = { ...actualizado, asignaciones: finalAsig };
    writeLocalStore(store);
    return sanitizePedidoForRole({ ...actualizado, asignaciones: finalAsig }, session.rol, session.userId);
  }

  const db = getDb();
  const res = await db.transaction(async (tx) => {
    const existentes = await tx
      .select()
      .from(pedidoPagos)
      .where(eq(pedidoPagos.clientRequestId, cleanReqId))
      .limit(1);
    const dupRow = existentes[0];
    if (dupRow) {
      if (dupRow.pedidoId !== input.pedidoId) {
        throw new Error('Identificador de cobro duplicado en otro pedido.');
      }
      const pedExist = await tx
        .select()
        .from(pedidos)
        .where(and(eq(pedidos.id, input.pedidoId), isNull(pedidos.deletedAt)))
        .limit(1);
      if (!pedExist[0]) throw new Error('Pedido no encontrado.');
      const rel = await fetchRelacionesPedidos(tx, [input.pedidoId]);
      return mapDbRowsToPedidos(
        pedExist,
        rel.lineasRows,
        rel.historialRows,
        rel.asignacionesRows,
        rel.chequesRows,
        rel.pagosRows
      )[0]!;
    }

    const rows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, input.pedidoId), isNull(pedidos.deletedAt)))
      .for('update')
      .limit(1);
    const pr = rows[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const rel = await fetchRelacionesPedidos(tx, [input.pedidoId]);
    const actual = mapDbRowsToPedidos(
      [pr],
      rel.lineasRows,
      rel.historialRows,
      rel.asignacionesRows,
      rel.chequesRows,
      rel.pagosRows
    )[0]!;

    if (actual.version !== input.expectedVersion) {
      throw new ConflictError();
    }

    const actualizado = construirActualizadoConPago(actual);
    const nowDate = new Date(nowMs);

    await tx.insert(pedidoPagos).values(toPagoDbInsertRow(nuevoPago, input.pedidoId, session.userId));

    const updatedRows = await tx
      .update(pedidos)
      .set({
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericString(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericString(actualizado.montoAbonadoDirecto ?? 0),
        montoCheque: toNumericString(actualizado.montoCheque),
        chequeAcreditado: actualizado.chequeAcreditado,
        saldoPendiente: toNumericString(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericString(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(and(eq(pedidos.id, input.pedidoId), eq(pedidos.version, actual.version)))
      .returning({ id: pedidos.id });

    if (updatedRows.length === 0) {
      throw new ConflictError();
    }

    const refPart = nuevoPago.referencia ? ` · Ref: ${nuevoPago.referencia}` : '';
    await tx.insert(pedidoHistorial).values({
      pedidoId: input.pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: `Registró cobro de ${formatARS(nuevoPago.monto)} (${nuevoPago.medio} · ${nuevoPago.cuentaDestino}${refPart})`
    });

    return actualizado;
  });

  return sanitizePedidoForRole(res, session.rol, session.userId);
};
export const anularPagoPedidoDal = async (
  input: AnularPagoPedidoInput
): Promise<Pedido> => {
  const session = await requireAdmin();
  const motivoLimpio = input.motivo.trim();
  if (motivoLimpio.length < 3) {
    throw new Error('Indicá el motivo de anulación (mínimo 3 caracteres).');
  }
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const construirActualizadoAnulado = (actual: Pedido): { actualizado: Pedido; target: PagoPedido } => {
    const lista = actual.pagos ?? [];
    const target = lista.find((pg) => pg.id === input.pagoId);
    if (!target) {
      throw new Error('Movimiento de cobro no encontrado en el pedido.');
    }
    if (target.estado === 'ANULADO') {
      throw new Error('Este cobro ya se encuentra anulado.');
    }

    const nextPagos = ordenarPagosPedido(
      lista.map((pg) =>
        pg.id === input.pagoId
          ? {
              ...pg,
              estado: 'ANULADO' as const,
              motivoAnulacion: motivoLimpio,
              anuladoAt: nowIso,
              anuladoPor: session.nombre
            }
          : pg
      )
    );

    const accion = `Anuló cobro de ${formatARS(target.monto)} (${target.cuentaDestino}) · Motivo: ${motivoLimpio}`;
    const actualizado = recalcularPedido({
      ...actual,
      pagos: nextPagos,
      version: actual.version + 1,
      updatedAt: nowMs,
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion
        },
        ...actual.historial
      ]
    });

    return { actualizado, target };
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.pedidos.findIndex((p) => p.id === input.pedidoId && !p.deletedAt);
    if (idx === -1) throw new Error('Pedido no encontrado.');
    const actualWithAsig = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
    if (actualWithAsig.version !== input.expectedVersion) {
      throw new ConflictError();
    }
    const { actualizado } = construirActualizadoAnulado(actualWithAsig);
    const finalAsig = store.pedidoAsignaciones.filter((a) => a.pedidoId === input.pedidoId);
    store.pedidos[idx] = { ...actualizado, asignaciones: finalAsig };
    writeLocalStore(store);
    return sanitizePedidoForRole({ ...actualizado, asignaciones: finalAsig }, session.rol, session.userId);
  }

  const db = getDb();
  const res = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, input.pedidoId), isNull(pedidos.deletedAt)))
      .for('update')
      .limit(1);
    const pr = rows[0];
    if (!pr) throw new Error('Pedido no encontrado.');

    const rel = await fetchRelacionesPedidos(tx, [input.pedidoId]);
    const actual = mapDbRowsToPedidos(
      [pr],
      rel.lineasRows,
      rel.historialRows,
      rel.asignacionesRows,
      rel.chequesRows,
      rel.pagosRows
    )[0]!;

    if (actual.version !== input.expectedVersion) {
      throw new ConflictError();
    }

    const { actualizado, target } = construirActualizadoAnulado(actual);
    const nowDate = new Date(nowMs);

    await tx
      .update(pedidoPagos)
      .set({
        estado: 'ANULADO',
        motivoAnulacion: motivoLimpio,
        anuladoAt: nowDate,
        anuladoPor: session.nombre,
        updatedAt: nowDate
      })
      .where(and(eq(pedidoPagos.id, input.pagoId), eq(pedidoPagos.pedidoId, input.pedidoId)));

    const updatedRows = await tx
      .update(pedidos)
      .set({
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericString(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericString(actualizado.montoAbonadoDirecto ?? 0),
        montoCheque: toNumericString(actualizado.montoCheque),
        chequeAcreditado: actualizado.chequeAcreditado,
        saldoPendiente: toNumericString(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericString(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(and(eq(pedidos.id, input.pedidoId), eq(pedidos.version, actual.version)))
      .returning({ id: pedidos.id });

    if (updatedRows.length === 0) {
      throw new ConflictError();
    }

    await tx.insert(pedidoHistorial).values({
      pedidoId: input.pedidoId,
      usuarioId: session.userId,
      usuarioNombre: session.nombre,
      rol: rolLabel,
      accion: `Anuló cobro de ${formatARS(target.monto)} (${target.cuentaDestino}) · Motivo: ${motivoLimpio}`
    });

    return actualizado;
  });

  return sanitizePedidoForRole(res, session.rol, session.userId);
};

export interface ImputacionMultiPedidoAsignacionInput {
  pedidoId: string;
  expectedVersion: number;
  monto: number;
}

export interface ImputacionMultiPedidoInput {
  clientRequestId: string;
  fechaPago: string;
  medio: MedioPagoLedger;
  cuentaDestino: CuentaDestinoPago;
  referencia?: string;
  observaciones?: string;
  asignaciones: ImputacionMultiPedidoAsignacionInput[];
}

export interface ImputacionMultiPedidoResult {
  pedidosActualizados: Pedido[];
  totalImputado: number;
  cantidadPedidos: number;
  idempotente: boolean;
}

export const imputarPagoMultiPedidoDal = async (
  input: ImputacionMultiPedidoInput,
  sessionOverride?: SessionUser
): Promise<ImputacionMultiPedidoResult> => {
  const session = sessionOverride
    ? (() => {
        if (sessionOverride.rol !== 'ADMIN') {
          throw new AuthError('Solo Administración puede imputar cobros en lote.', 403);
        }
        return sessionOverride;
      })()
    : await requireAdmin();

  if (session.rol !== 'ADMIN') {
    throw new AuthError('Solo Administración puede imputar cobros en lote.', 403);
  }

  const baseRequestId = (input.clientRequestId ?? '').trim();
  if (!baseRequestId) {
    throw new Error('Identificador de operación inválido.');
  }

  if (!Array.isArray(input.asignaciones) || input.asignaciones.length < 1 || input.asignaciones.length > 30) {
    throw new Error('La imputación en lote admite entre 1 y 30 pedidos.');
  }

  const seenIds = new Set<string>();
  for (const a of input.asignaciones) {
    const pid = (a.pedidoId ?? '').trim();
    if (!pid) {
      throw new Error('Todos los pedidos de la imputación deben ser válidos.');
    }
    if (seenIds.has(pid)) {
      throw new Error('No se permiten pedidos duplicados en el mismo lote de imputación.');
    }
    seenIds.add(pid);
    if (!Number.isFinite(a.monto) || toCents(a.monto) <= 0) {
      throw new Error('Todos los montos de imputación deben ser mayores a $0.');
    }
  }

  const hoy = getTodayISO();
  const rolLabel = rolUsuarioToLabel(session.rol);
  const nowMs = Date.now();
  const fechaPagoValidada = /^\d{4}-\d{2}-\d{2}$/.test((input.fechaPago ?? '').trim())
    ? input.fechaPago.trim()
    : hoy;
  const medioValidado: MedioPagoLedger = MEDIOS_LEDGER_VALIDOS.has(input.medio)
    ? input.medio
    : 'TRANSFERENCIA';
  const cuentaDefault: CuentaDestinoPago = medioValidado === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander';
  const cuentaValidada: CuentaDestinoPago = CUENTAS_DESTINO_VALIDAS.has(input.cuentaDestino)
    ? input.cuentaDestino
    : cuentaDefault;
  const refLimpia = (input.referencia ?? '').trim().slice(0, 120);
  const obsLimpia = (input.observaciones ?? '').trim().slice(0, 300);

  // Ordenamiento determinístico por pedidoId para prevenir deadlocks (40P01) bajo FOR UPDATE
  const asignacionesOrdenadas = [...input.asignaciones]
    .map((a) => ({
      pedidoId: a.pedidoId.trim(),
      expectedVersion: a.expectedVersion,
      monto: fromCents(toCents(a.monto))
    }))
    .sort((a, b) => a.pedidoId.localeCompare(b.pedidoId));

  const targetIds = asignacionesOrdenadas.map((a) => a.pedidoId);
  const itemReqIdByPedido = new Map<string, string>(
    asignacionesOrdenadas.map((a) => [a.pedidoId, derivarClientRequestIdItem(baseRequestId, a.pedidoId)])
  );

  const prepararActualizacionPedido = (actual: Pedido, montoItem: number, expectedVersion: number, itemReqId: string) => {
    if (actual.version !== expectedVersion) {
      throw new ConflictError(
        `El pedido #${actual.numeroPedido} fue modificado por otro usuario. Actualizá e intentá nuevamente.`
      );
    }

    const chequesAcredCents = Array.isArray(actual.cheques)
      ? actual.cheques.reduce((acc, c) => (c.estado === 'ACREDITADO' ? acc + toCents(c.monto) : acc), 0)
      : actual.chequeAcreditado
        ? toCents(actual.montoCheque)
        : 0;
    const directoActualCents = toCents(actual.montoAbonadoDirecto ?? 0);
    const abonadoActualCents = directoActualCents + chequesAcredCents;
    const chequesPendientesCents = toCents(actual.montoCheque);
    const totalFacturadoCents = toCents(actual.totalFacturado);
    const montoCents = toCents(montoItem);

    if (abonadoActualCents + chequesPendientesCents + montoCents > totalFacturadoCents) {
      throw new Error(
        `El monto imputado al pedido #${actual.numeroPedido} supera su saldo sin cubrir (${formatARS(actual.deudaSinRespaldo)}).`
      );
    }

    const migrationPagos: PagoPedido[] =
      !Array.isArray(actual.pagos) && directoActualCents > 0
        ? [
            normalizarPagoInput(
              {
                fechaPago: actual.fechaPedido || hoy,
                monto: fromCents(directoActualCents),
                medio: 'TRANSFERENCIA',
                cuentaDestino: 'Santander',
                referencia: '',
                observaciones: 'Saldo previo consolidado'
              },
              hoy,
              actual.createdAt || nowMs,
              'Migración',
              'MIGRACION'
            )
          ]
        : [];

    const basePagos: PagoPedido[] = Array.isArray(actual.pagos) ? [...actual.pagos] : [...migrationPagos];
    const nuevoPago = normalizarPagoInput(
      {
        clientRequestId: itemReqId,
        fechaPago: fechaPagoValidada,
        monto: montoItem,
        medio: medioValidado,
        cuentaDestino: cuentaValidada,
        referencia: refLimpia,
        observaciones: obsLimpia
      },
      hoy,
      nowMs,
      session.nombre,
      'ERP'
    );

    const nextPagos = ordenarPagosPedido([nuevoPago, ...basePagos]);
    const refPart = nuevoPago.referencia ? ` · Ref. ${nuevoPago.referencia}` : '';

    const preliminar = recalcularPedido({
      ...actual,
      medioPago: actual.medioPago === 'Sin pagar' ? 'Transferencia / Efectivo' : actual.medioPago,
      pagos: nextPagos,
      version: actual.version + 1,
      updatedAt: nowMs,
      historial: actual.historial
    });

    const accion = `Imputó cobro en lote (${MEDIOS_PAGO_LEDGER_LABELS[nuevoPago.medio]} · ${nuevoPago.cuentaDestino}): ${formatARS(nuevoPago.monto)}${refPart} · Saldo pendiente: ${formatARS(preliminar.saldoPendiente)}`;

    const actualizado: Pedido = {
      ...preliminar,
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: session.nombre,
          rol: rolLabel,
          accion
        },
        ...actual.historial
      ]
    };

    return { actualizado, nuevoPago, migrationPagos, accion, montoCents };
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const indexById = new Map<string, number>();
    const actualById = new Map<string, Pedido>();

    for (const pid of targetIds) {
      const idx = store.pedidos.findIndex((p) => p.id === pid && !p.deletedAt);
      if (idx === -1) {
        throw new Error('Uno o más pedidos no existen o fueron eliminados.');
      }
      indexById.set(pid, idx);
      const enriched = attachLocalAsignaciones([store.pedidos[idx]!], store.pedidoAsignaciones)[0]!;
      actualById.set(pid, enriched);
    }

    // Chequeo de idempotencia del lote antes de validar versiones o mutar
    let encontradosReqIds = 0;
    let sumaIdempotenteCents = 0;
    for (const a of asignacionesOrdenadas) {
      const ped = actualById.get(a.pedidoId)!;
      const reqId = itemReqIdByPedido.get(a.pedidoId)!;
      const matchPago = (ped.pagos ?? []).find((pg) => pg.clientRequestId === reqId);
      if (matchPago) {
        encontradosReqIds += 1;
        sumaIdempotenteCents += toCents(matchPago.monto);
      }
    }

    if (encontradosReqIds === asignacionesOrdenadas.length) {
      const pedidosExistentes = asignacionesOrdenadas.map((a) =>
        sanitizePedidoForRole(actualById.get(a.pedidoId)!, session.rol, session.userId)
      );
      return {
        pedidosActualizados: pedidosExistentes,
        totalImputado: fromCents(sumaIdempotenteCents),
        cantidadPedidos: pedidosExistentes.length,
        idempotente: true
      };
    }

    if (encontradosReqIds > 0) {
      throw new ConflictError('El identificador de operación ya fue utilizado parcialmente.');
    }

    // Todo-o-Nada: validar el 100% de las asignaciones antes de mutar el store
    const staged: Array<{ idx: number; actualizado: Pedido; montoCents: number }> = [];
    for (const a of asignacionesOrdenadas) {
      const actual = actualById.get(a.pedidoId)!;
      const idx = indexById.get(a.pedidoId)!;
      const reqId = itemReqIdByPedido.get(a.pedidoId)!;
      const prep = prepararActualizacionPedido(actual, a.monto, a.expectedVersion, reqId);
      const finalAsig = store.pedidoAsignaciones.filter((asig) => asig.pedidoId === a.pedidoId);
      staged.push({
        idx,
        actualizado: { ...prep.actualizado, asignaciones: finalAsig },
        montoCents: prep.montoCents
      });
    }

    let totalImputadoCents = 0;
    for (const entry of staged) {
      store.pedidos[entry.idx] = entry.actualizado;
      totalImputadoCents += entry.montoCents;
    }
    writeLocalStore(store);

    const pedidosActualizados = staged.map((s) =>
      sanitizePedidoForRole(s.actualizado, session.rol, session.userId)
    );
    return {
      pedidosActualizados,
      totalImputado: fromCents(totalImputadoCents),
      cantidadPedidos: pedidosActualizados.length,
      idempotente: false
    };
  }

  const db = getDb();
  const result = await db.transaction(async (tx) => {
    const lockedRows = await tx
      .select()
      .from(pedidos)
      .where(and(inArray(pedidos.id, targetIds), isNull(pedidos.deletedAt)))
      .orderBy(asc(pedidos.id))
      .for('update');

    if (lockedRows.length !== targetIds.length) {
      throw new Error('Uno o más pedidos no existen o fueron eliminados.');
    }

    const reqIds = Array.from(itemReqIdByPedido.values());
    const existingPagos = await tx
      .select({
        pedidoId: pedidoPagos.pedidoId,
        clientRequestId: pedidoPagos.clientRequestId,
        monto: pedidoPagos.monto
      })
      .from(pedidoPagos)
      .where(inArray(pedidoPagos.clientRequestId, reqIds));

    if (existingPagos.length === targetIds.length) {
      const validSubset = existingPagos.every(
        (ep) => ep.clientRequestId && itemReqIdByPedido.get(ep.pedidoId) === ep.clientRequestId
      );
      if (!validSubset) {
        throw new ConflictError('El identificador de operación ya fue utilizado con otro lote de pedidos.');
      }
      const rel = await fetchRelacionesPedidos(tx, targetIds);
      const mapped = mapDbRowsToPedidos(
        lockedRows,
        rel.lineasRows,
        rel.historialRows,
        rel.asignacionesRows,
        rel.chequesRows,
        rel.pagosRows
      );
      const totalExistenteCents = existingPagos.reduce(
        (acc, row) => acc + toCents(fromNumericString(row.monto)),
        0
      );
      return {
        pedidosActualizados: mapped,
        totalImputado: fromCents(totalExistenteCents),
        cantidadPedidos: mapped.length,
        idempotente: true
      };
    }

    if (existingPagos.length > 0) {
      throw new ConflictError('El identificador de operación ya fue utilizado parcialmente.');
    }

    const rel = await fetchRelacionesPedidos(tx, targetIds);
    const mappedActuales = mapDbRowsToPedidos(
      lockedRows,
      rel.lineasRows,
      rel.historialRows,
      rel.asignacionesRows,
      rel.chequesRows,
      rel.pagosRows
    );
    const actualById = new Map<string, Pedido>(mappedActuales.map((p) => [p.id, p]));

    const staged = asignacionesOrdenadas.map((a) => {
      const actual = actualById.get(a.pedidoId);
      if (!actual) {
        throw new Error('Uno o más pedidos no existen o fueron eliminados.');
      }
      const reqId = itemReqIdByPedido.get(a.pedidoId)!;
      return {
        pedidoId: a.pedidoId,
        versionEsperada: actual.version,
        ...prepararActualizacionPedido(actual, a.monto, a.expectedVersion, reqId)
      };
    });

    const nowDate = new Date(nowMs);
    let totalImputadoCents = 0;

    for (const item of staged) {
      const rowsToInsert = [
        ...item.migrationPagos.map((mp) => toPagoDbInsertRow(mp, item.pedidoId, session.userId)),
        toPagoDbInsertRow(item.nuevoPago, item.pedidoId, session.userId)
      ];
      await tx.insert(pedidoPagos).values(rowsToInsert);

      const updatedRows = await tx
        .update(pedidos)
        .set({
          medioPago: item.actualizado.medioPago,
          montoAbonado: toNumericString(item.actualizado.montoAbonado),
          montoAbonadoDirecto: toNumericString(item.actualizado.montoAbonadoDirecto ?? 0),
          montoCheque: toNumericString(item.actualizado.montoCheque),
          chequeAcreditado: item.actualizado.chequeAcreditado,
          saldoPendiente: toNumericString(item.actualizado.saldoPendiente),
          deudaSinRespaldo: toNumericString(item.actualizado.deudaSinRespaldo),
          estadoPago: item.actualizado.estadoPago,
          version: item.actualizado.version,
          updatedAt: nowDate
        })
        .where(and(eq(pedidos.id, item.pedidoId), eq(pedidos.version, item.versionEsperada)))
        .returning({ id: pedidos.id });

      if (updatedRows.length === 0) {
        throw new ConflictError();
      }

      await tx.insert(pedidoHistorial).values({
        pedidoId: item.pedidoId,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolLabel,
        accion: item.accion
      });

      totalImputadoCents += item.montoCents;
    }

    return {
      pedidosActualizados: staged.map((s) => s.actualizado),
      totalImputado: fromCents(totalImputadoCents),
      cantidadPedidos: staged.length,
      idempotente: false
    };
  });

  return {
    ...result,
    pedidosActualizados: result.pedidosActualizados.map((p) =>
      sanitizePedidoForRole(p, session.rol, session.userId)
    )
  };
};
