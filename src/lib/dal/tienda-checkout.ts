import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNull, lt, sql } from 'drizzle-orm';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore, type LocalDevStore } from '@/lib/db';
import {
  catalogoProductos,
  catalogoVariantes,
  clientes,
  pagosOnline,
  pedidoCheques,
  pedidoHistorial,
  pedidoLineas,
  pedidoPagos,
  pedidos,
  stockReservas
} from '@/lib/db/schema';
import {
  addDaysISO,
  calcularTramosPagoQr,
  formatARS,
  formatNowDateTime,
  fromCents,
  getTodayISO,
  ordenarPagosPedido,
  recalcularPedido,
  round2,
  toCents,
  validarChequesDeclaradosTienda
} from '@/lib/finanzas';
import { notificarPagoAprobadoEmail, notificarPedidoRecibidoEmail } from '@/lib/notificaciones/email';
import { getPaymentAdapter } from '@/lib/pagos/adapter';
import type {
  CarritoItemPayload,
  ChequeDeclaradoInput,
  ChequePedido,
  ClientePublicoDTO,
  EstadoPagoOnline,
  LineaPedido,
  MetodoPagoOnline,
  PagoOnlineRecord,
  PagoPedido,
  Pedido,
  ProductoTiendaDTO,
  ProveedorPagoOnline,
  StockInsuficienteItem
} from '@/lib/types';
import { AuthError } from './auth';
import { obtenerClientePorIdInternalDal } from './clientes';
import { fetchRelacionesPedidosExported, mapDbRowsToPedidos } from './pedidos';
import {
  listarCatalogoTiendaDal,
  obtenerTiendaConfigDal,
  revalidateCatalogoSafely
} from './tienda-catalogo';

export class CheckoutError extends Error {
  public readonly code: string;
  public readonly status: number;
  public readonly details?: unknown;

  constructor(code: string, message: string, status: number, details?: unknown) {
    super(message);
    this.name = 'CheckoutError';
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const toNumericStr = (n: number): string => round2(n).toFixed(2);

let localCheckoutQueue: Promise<void> = Promise.resolve();
const withLocalCheckoutLock = async <T>(fn: () => Promise<T>): Promise<T> => {
  const previous = localCheckoutQueue;
  let release!: () => void;
  localCheckoutQueue = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  try {
    return await fn();
  } finally {
    release();
  }
};

const canonicalizarItemsCarrito = (items: ReadonlyArray<CarritoItemPayload>): CarritoItemPayload[] => {
  const byCode = new Map<string, number>();
  for (const item of items) {
    const code = item.codigo.trim().toUpperCase();
    const qty = Math.trunc(item.cantidad);
    if (!code || !Number.isFinite(qty) || qty <= 0) continue;
    byCode.set(code, (byCode.get(code) ?? 0) + qty);
  }
  return Array.from(byCode.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([codigo, cantidad]) => ({ codigo, cantidad }));
};

const computeCheckoutPayloadHash = (params: {
  clienteId: string;
  metodo: MetodoPagoOnline;
  items: ReadonlyArray<CarritoItemPayload>;
  domicilioEntrega: string;
  transporte: string;
  observaciones: string;
  cheques?: ReadonlyArray<ChequeDeclaradoInput>;
}): string =>
  createHash('sha256')
    .update(
      JSON.stringify({
        c: params.clienteId,
        m: params.metodo,
        i: params.items,
        d: params.domicilioEntrega.trim(),
        t: params.transporte.trim(),
        o: params.observaciones.trim(),
        ch: params.cheques ?? []
      })
    )
    .digest('hex');

const construirLineasDesdeCatalogo = (
  itemsCanon: ReadonlyArray<CarritoItemPayload>,
  catalogo: ReadonlyArray<ProductoTiendaDTO>
): LineaPedido[] => {
  const prodByCodigo = new Map<string, { prod: ProductoTiendaDTO; etiqueta: string }>();
  for (const p of catalogo) {
    for (const v of p.variantes) {
      prodByCodigo.set(v.codigo.toUpperCase(), { prod: p, etiqueta: v.etiqueta });
    }
  }

  const byGrupo = new Map<
    string,
    { prod: ProductoTiendaDTO; desglose: Array<{ codigo: string; etiqueta: string; cantidad: number }> }
  >();

  for (const item of itemsCanon) {
    const match = prodByCodigo.get(item.codigo);
    if (!match) continue;
    const entry = byGrupo.get(match.prod.idGrupo) ?? { prod: match.prod, desglose: [] };
    entry.desglose.push({
      codigo: item.codigo,
      etiqueta: match.etiqueta,
      cantidad: item.cantidad
    });
    byGrupo.set(match.prod.idGrupo, entry);
  }

  return Array.from(byGrupo.values()).map(({ prod, desglose }, idx) => ({
    idLinea: `web-${prod.idGrupo}`,
    idGrupo: prod.idGrupo,
    orden: idx,
    nombreProducto: prod.nombre,
    rubro: prod.rubro,
    precioUnitarioNeto: prod.precioNeto,
    cantidadTotal: desglose.reduce((acc, d) => acc + d.cantidad, 0),
    notaCliente: '',
    estado: 'OK',
    requiereRevision: false,
    desglose
  }));
};

export interface AjusteStockCarrito {
  codigo: string;
  nombreProducto: string;
  etiqueta: string;
  solicitado: number;
  disponible: number;
  ajustadoA: number;
}

export interface ResultadoValidacionCarrito {
  itemsValidos: CarritoItemPayload[];
  ajustesStock: AjusteStockCarrito[];
  minimosNoAlcanzados: Array<{ idGrupo: string; nombre: string; minimo: number; actual: number }>;
  subtotalNeto: number;
  descuentoPorc: number;
  montoDescuento: number;
  baseImponible: number;
  iva21: number;
  totalFacturado: number;
  totalUnidades: number;
  compraMinimaMontoNeto: number;
  compraMinimaUnidades: number;
  cumpleCompraMinima: boolean;
}

export const validarCarritoTiendaDal = async (
  cliente: ClientePublicoDTO,
  rawItems: ReadonlyArray<CarritoItemPayload>
): Promise<ResultadoValidacionCarrito> => {
  const [catalogo, cfg] = await Promise.all([
    listarCatalogoTiendaDal({ incluirOcultos: false, bypassCache: true }),
    obtenerTiendaConfigDal({ bypassCache: true })
  ]);

  const itemsCanon = canonicalizarItemsCarrito(rawItems);
  const infoByCodigo = new Map<
    string,
    { prod: ProductoTiendaDTO; etiqueta: string; disponible: number; activo: boolean }
  >();
  for (const p of catalogo) {
    for (const v of p.variantes) {
      infoByCodigo.set(v.codigo.toUpperCase(), {
        prod: p,
        etiqueta: v.etiqueta,
        disponible: v.stockDisponible,
        activo: p.activo && p.publicadoTienda && v.activo
      });
    }
  }

  const ajustesStock: AjusteStockCarrito[] = [];
  const itemsValidos: CarritoItemPayload[] = [];

  for (const item of itemsCanon) {
    const info = infoByCodigo.get(item.codigo);
    if (!info || !info.activo || info.disponible <= 0) {
      ajustesStock.push({
        codigo: item.codigo,
        nombreProducto: info?.prod.nombre ?? `Artículo ${item.codigo}`,
        etiqueta: info?.etiqueta ?? '',
        solicitado: item.cantidad,
        disponible: 0,
        ajustadoA: 0
      });
      continue;
    }

    if (item.cantidad > info.disponible) {
      ajustesStock.push({
        codigo: item.codigo,
        nombreProducto: info.prod.nombre,
        etiqueta: info.etiqueta,
        solicitado: item.cantidad,
        disponible: info.disponible,
        ajustadoA: info.disponible
      });
      itemsValidos.push({ codigo: item.codigo, cantidad: info.disponible });
    } else {
      itemsValidos.push(item);
    }
  }

  const lineas = construirLineasDesdeCatalogo(itemsValidos, catalogo);
  const minimosNoAlcanzados: ResultadoValidacionCarrito['minimosNoAlcanzados'] = [];
  for (const l of lineas) {
    const prod = catalogo.find((p) => p.idGrupo === l.idGrupo);
    if (prod && l.cantidadTotal < prod.minimoPorArticulo) {
      minimosNoAlcanzados.push({
        idGrupo: prod.idGrupo,
        nombre: prod.nombre,
        minimo: prod.minimoPorArticulo,
        actual: l.cantidadTotal
      });
    }
  }

  const hoy = getTodayISO();
  const calc = recalcularPedido({
    id: 'preview',
    numeroPedido: '0000',
    cliente: cliente.nombreFantasia,
    vendedor: 'Administración',
    whatsapp: cliente.whatsapp,
    fechaPedido: hoy,
    despachoPrevisto: addDaysISO(hoy, 5),
    lineas,
    descuentoPorc: cliente.descuentoPorc,
    medioPago: 'Sin pagar',
    montoAbonado: 0,
    montoAbonadoDirecto: 0,
    montoCheque: 0,
    chequeAcreditado: false,
    fechaRecepcionCheque: '',
    fechaAcreditacionCheque: '',
    detalleCheque: '',
    estadoArmado: 'Por armar',
    estadoEnvio: 'Pendiente',
    transporte: cliente.transporteHabitual,
    nroSeguimiento: '',
    observaciones: '',
    version: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    historial: []
  });

  const totalUnidades = lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
  const cumpleMonto = toCents(calc.baseImponible) >= toCents(cfg.compraMinimaMontoNeto);
  const cumpleUnidades = totalUnidades >= cfg.compraMinimaUnidades;

  return {
    itemsValidos,
    ajustesStock,
    minimosNoAlcanzados,
    subtotalNeto: calc.subtotalNeto,
    descuentoPorc: calc.descuentoPorc,
    montoDescuento: calc.montoDescuento,
    baseImponible: calc.baseImponible,
    iva21: calc.iva21,
    totalFacturado: calc.totalFacturado,
    totalUnidades,
    compraMinimaMontoNeto: cfg.compraMinimaMontoNeto,
    compraMinimaUnidades: cfg.compraMinimaUnidades,
    cumpleCompraMinima: totalUnidades > 0 && cumpleMonto && cumpleUnidades && minimosNoAlcanzados.length === 0
  };
};

type DbTransaction = Parameters<Parameters<ReturnType<typeof getDb>['transaction']>[0]>[0];

export const liberarReservasExpiradasEnTx = async (
  tx: DbTransaction,
  nowDate: Date = new Date()
): Promise<{ reservasLiberadas: number; unidadesLiberadas: number }> => {
  const candidatas = await tx
    .select({
      reservaId: stockReservas.id,
      pedidoId: stockReservas.pedidoId
    })
    .from(stockReservas)
    .innerJoin(pedidos, eq(stockReservas.pedidoId, pedidos.id))
    .where(
      and(
        eq(stockReservas.estado, 'ACTIVA'),
        eq(stockReservas.tipoReserva, 'PAGO_ONLINE'),
        lt(stockReservas.expiraAt, nowDate),
        sql`${pedidos.montoAbonado} = 0`
      )
    );

  if (candidatas.length === 0) {
    return { reservasLiberadas: 0, unidadesLiberadas: 0 };
  }

  const candIds = candidatas.map((c) => c.reservaId);
  const transicionadas = await tx
    .update(stockReservas)
    .set({ estado: 'LIBERADA', updatedAt: nowDate })
    .where(and(inArray(stockReservas.id, candIds), eq(stockReservas.estado, 'ACTIVA')))
    .returning({
      codigo: stockReservas.codigo,
      cantidad: stockReservas.cantidad,
      pedidoId: stockReservas.pedidoId
    });

  if (transicionadas.length === 0) {
    return { reservasLiberadas: 0, unidadesLiberadas: 0 };
  }

  const qtyByCodigo = new Map<string, number>();
  const pedidosLiberados = new Set<string>();
  let unidadesLiberadas = 0;

  for (const r of transicionadas) {
    qtyByCodigo.set(r.codigo, (qtyByCodigo.get(r.codigo) ?? 0) + r.cantidad);
    pedidosLiberados.add(r.pedidoId);
    unidadesLiberadas += r.cantidad;
  }

  const entriesOrdenadas = Array.from(qtyByCodigo.entries()).sort(([a], [b]) =>
    a.localeCompare(b)
  );
  for (const [codigo, qty] of entriesOrdenadas) {
    await tx
      .update(catalogoVariantes)
      .set({
        stockReservado: sql`GREATEST(0, ${catalogoVariantes.stockReservado} - ${qty})`,
        updatedAt: nowDate
      })
      .where(eq(catalogoVariantes.codigo, codigo));
  }

  await tx
    .update(pagosOnline)
    .set({ estado: 'EXPIRADO', updatedAt: nowDate })
    .where(
      and(
        inArray(pagosOnline.pedidoId, [...pedidosLiberados]),
        eq(pagosOnline.estado, 'PENDIENTE')
      )
    );

  revalidateCatalogoSafely();
  return { reservasLiberadas: transicionadas.length, unidadesLiberadas };
};

const liberarReservasExpiradasEnLocalStoreDetallado = (
  store: LocalDevStore,
  nowMs: number = Date.now()
): { mutated: boolean; reservasLiberadas: number; unidadesLiberadas: number } => {
  const pedById = new Map(store.pedidos.map((p) => [p.id, p]));
  let reservasLiberadas = 0;
  let unidadesLiberadas = 0;
  const pedidosLiberados = new Set<string>();

  for (const res of store.stockReservas) {
    if (res.estado !== 'ACTIVA' || res.tipoReserva !== 'PAGO_ONLINE' || res.expiraAt >= nowMs) {
      continue;
    }
    const ped = pedById.get(res.pedidoId);
    if (ped && toCents(ped.montoAbonado) > 0) continue;

    res.estado = 'LIBERADA';
    res.updatedAt = nowMs;
    const vr = store.catalogoVariantes.find((v) => v.codigo === res.codigo);
    if (vr) {
      vr.stockReservado = Math.max(0, vr.stockReservado - res.cantidad);
      vr.updatedAt = nowMs;
    }
    pedidosLiberados.add(res.pedidoId);
    reservasLiberadas += 1;
    unidadesLiberadas += res.cantidad;
  }

  if (pedidosLiberados.size > 0) {
    for (const po of store.pagosOnline) {
      if (pedidosLiberados.has(po.pedidoId) && po.estado === 'PENDIENTE') {
        po.estado = 'EXPIRADO';
        po.updatedAt = nowMs;
      }
    }
  }

  return {
    mutated: pedidosLiberados.size > 0,
    reservasLiberadas,
    unidadesLiberadas
  };
};

const liberarReservasExpiradasEnLocalStore = (
  store: LocalDevStore,
  nowMs: number = Date.now()
): boolean => liberarReservasExpiradasEnLocalStoreDetallado(store, nowMs).mutated;

export const liberarReservasExpiradasDal = async (
  nowMs: number = Date.now()
): Promise<{ reservasLiberadas: number; unidadesLiberadas: number }> => {
  if (isLocalFallbackMode()) {
    return withLocalCheckoutLock(async () => {
      const store = readLocalStore();
      const res = liberarReservasExpiradasEnLocalStoreDetallado(store, nowMs);
      if (res.mutated) {
        writeLocalStore(store);
        revalidateCatalogoSafely();
      }
      return {
        reservasLiberadas: res.reservasLiberadas,
        unidadesLiberadas: res.unidadesLiberadas
      };
    });
  }

  const db = getDb();
  return db.transaction((tx) => liberarReservasExpiradasEnTx(tx, new Date(nowMs)));
};

const mapPagoDbRow = (r: typeof pagosOnline.$inferSelect): PagoOnlineRecord => ({
  id: r.id,
  pedidoId: r.pedidoId,
  proveedor: r.proveedor,
  metodo: r.metodo,
  tramoNumero: r.tramoNumero,
  tramosTotales: r.tramosTotales,
  externalPaymentId: r.externalPaymentId ?? null,
  qrData: r.qrData,
  deepLink: r.deepLink,
  checkoutUrl: r.checkoutUrl,
  monto: Number(r.monto) || 0,
  estado: r.estado,
  expiraAt: r.expiraAt ? r.expiraAt.getTime() : null,
  acreditadoAt: r.acreditadoAt ? r.acreditadoAt.getTime() : null,
  payloadJson: (r.payloadJson ?? {}) as Record<string, unknown>,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime()
});

export interface CrearCheckoutInput {
  cliente: ClientePublicoDTO;
  items: CarritoItemPayload[];
  metodo: MetodoPagoOnline;
  idempotencyKey: string;
  domicilioEntrega?: string;
  localidad?: string;
  provincia?: string;
  transporte?: string;
  observaciones?: string;
  cheques?: ChequeDeclaradoInput[];
  proveedorOverride?: ProveedorPagoOnline;
}

const construirChequesPorRecibir = (params: {
  cheques: ReadonlyArray<ChequeDeclaradoInput> | undefined;
  totalFacturado: number;
  plazoMaxDias: number;
  cantidadMax: number;
  hoy: string;
  nombreEmisorDefault: string;
  nowIso: string;
}): ChequePedido[] => {
  const valid = validarChequesDeclaradosTienda({
    cheques: params.cheques ?? [],
    totalFacturado: params.totalFacturado,
    plazoMaxDias: params.plazoMaxDias,
    cantidadMax: params.cantidadMax,
    hoyISO: params.hoy
  });
  if (!valid.ok || !valid.cheques) {
    throw new CheckoutError(
      'CHEQUES_INVALIDOS',
      valid.error ?? 'Revisá los datos de los cheques declarados.',
      422
    );
  }
  return valid.cheques.map((c) => ({
    id: randomUUID(),
    monto: c.monto,
    tipo: c.tipo,
    numeroCheque: c.numeroCheque,
    banco: c.banco,
    emisor: c.emisor || params.nombreEmisorDefault,
    fechaRecepcion: params.hoy,
    fechaAcreditacion: c.fechaAcreditacion,
    estado: 'POR_RECIBIR',
    motivoRechazo: '',
    observaciones: c.observaciones,
    origenCarga: 'TIENDA_CLIENTE',
    tieneComprobante: false,
    createdAt: params.nowIso
  }));
};

export interface ResultadoCheckout {
  idempotentReplay: boolean;
  pedido: Pedido;
  pagos: PagoOnlineRecord[];
  tramoActivo: PagoOnlineRecord | null;
}

export const crearPedidoDesdeTiendaDal = async (
  input: CrearCheckoutInput
): Promise<ResultadoCheckout> => {
  const key = input.idempotencyKey.trim();
  if (key.length < 8) {
    throw new CheckoutError('DATOS_INVALIDOS', 'Falta identificador único de checkout.', 400);
  }
  const itemsCanon = canonicalizarItemsCarrito(input.items);
  if (itemsCanon.length === 0) {
    throw new CheckoutError('CARRITO_VACIO', 'Tu carrito no contiene artículos válidos.', 400);
  }

  const domicilioFinal = (input.domicilioEntrega || input.cliente.domicilioEntrega).trim();
  const transporteFinal = (input.transporte ?? input.cliente.transporteHabitual).trim();
  const obsFinal = (input.observaciones ?? '').trim();

  const payloadHash = computeCheckoutPayloadHash({
    clienteId: input.cliente.id,
    metodo: input.metodo,
    items: itemsCanon,
    domicilioEntrega: domicilioFinal,
    transporte: transporteFinal,
    observaciones: obsFinal,
    cheques: input.cheques
  });

  if (input.metodo === 'CUENTA_CORRIENTE' && !input.cliente.permiteCuentaCorriente) {
    throw new CheckoutError(
      'CUENTA_CORRIENTE_NO_HABILITADA',
      'Tu cuenta todavía no tiene cuenta corriente habilitada por Administración.',
      403
    );
  }
  if (input.metodo === 'CHEQUE_ECHEQ' && !input.cliente.permiteCheques) {
    throw new CheckoutError(
      'CHEQUES_NO_HABILITADOS',
      'Tu cuenta no tiene habilitado el pago con Cheque / ECHEQ.',
      403
    );
  }

  const cfg = await obtenerTiendaConfigDal({ bypassCache: true });
  const hoy = getTodayISO();

  if (isLocalFallbackMode()) {
    return withLocalCheckoutLock(async () => {
      // Asegurar catálogo poblado antes de chequear stock
      await listarCatalogoTiendaDal({ incluirOcultos: true, bypassCache: true });
      const store = readLocalStore();
      if (liberarReservasExpiradasEnLocalStore(store, Date.now())) {
        writeLocalStore(store);
        revalidateCatalogoSafely();
      }
      const existente = store.pedidos.find(
      (p) => !p.deletedAt && p.checkoutIdempotencyKey === key
    );
    if (existente) {
      if (existente.clienteId !== input.cliente.id || existente.checkoutPayloadHash !== payloadHash) {
        throw new CheckoutError(
          'IDEMPOTENCY_CONFLICT',
          'Este intento de checkout ya fue procesado con otros datos.',
          409
        );
      }
      const pagos = store.pagosOnline
        .filter((po) => po.pedidoId === existente.id)
        .sort((a, b) => a.tramoNumero - b.tramoNumero);
      return {
        idempotentReplay: true,
        pedido: existente,
        pagos,
        tramoActivo: pagos.find((po) => po.estado === 'PENDIENTE') ?? pagos[pagos.length - 1] ?? null
      };
    }

    const clienteActual =
      store.clientes.find((c) => c.id === input.cliente.id) ?? null;
    if (!clienteActual || clienteActual.estadoCuenta !== 'APROBADO') {
      throw new CheckoutError(
        'CUENTA_NO_APROBADA',
        'Tu cuenta comercial no está habilitada para operar.',
        403
      );
    }
    if (input.metodo === 'CUENTA_CORRIENTE' && !clienteActual.permiteCuentaCorriente) {
      throw new CheckoutError(
        'CUENTA_CORRIENTE_NO_HABILITADA',
        'Tu cuenta no está habilitada para operar en cuenta corriente.',
        403
      );
    }
    if (input.metodo === 'CHEQUE_ECHEQ' && !clienteActual.permiteCheques) {
      throw new CheckoutError(
        'CHEQUES_NO_HABILITADOS',
        'Tu cuenta no tiene habilitado el pago con Cheque / ECHEQ.',
        403
      );
    }

    const varByCodigo = new Map(store.catalogoVariantes.map((v) => [v.codigo.toUpperCase(), v]));
    const prodByGrupo = new Map(store.catalogoProductos.map((p) => [p.idGrupo, p]));
    const faltantes: StockInsuficienteItem[] = [];

    for (const item of itemsCanon) {
      const vr = varByCodigo.get(item.codigo);
      const prod = vr ? prodByGrupo.get(vr.productoIdGrupo) : undefined;
      if (!vr || !prod || !vr.activo || !prod.activo || !prod.publicadoTienda) {
        faltantes.push({
          codigo: item.codigo,
          nombreProducto: prod?.nombre ?? `Código ${item.codigo}`,
          etiqueta: vr?.etiqueta ?? '',
          solicitado: item.cantidad,
          disponible: 0
        });
        continue;
      }
      const disp = Math.max(0, vr.stockActual - vr.stockReservado);
      if (item.cantidad > disp) {
        faltantes.push({
          codigo: item.codigo,
          nombreProducto: prod.nombre,
          etiqueta: vr.etiqueta,
          solicitado: item.cantidad,
          disponible: disp
        });
      }
    }

    if (faltantes.length > 0) {
      throw new CheckoutError(
        'STOCK_INSUFICIENTE',
        'No hay stock suficiente para completar algunos artículos.',
        409,
        { faltantes }
      );
    }

    const catalogoActual = await listarCatalogoTiendaDal({
      incluirOcultos: false,
      bypassCache: true
    });
    const lineas = construirLineasDesdeCatalogo(itemsCanon, catalogoActual);
    if (lineas.length === 0) {
      throw new CheckoutError('CARRITO_VACIO', 'No hay artículos publicados válidos.', 400);
    }

    for (const l of lineas) {
      const p = prodByGrupo.get(l.idGrupo);
      if (p && l.cantidadTotal < p.minimoPorArticulo) {
        throw new CheckoutError(
          'COMPRA_MINIMA_NO_ALCANZADA',
          `El artículo ${p.nombre} requiere un mínimo de ${p.minimoPorArticulo} unidades.`,
          422
        );
      }
    }

    const nextSeq =
      store.pedidos.reduce((acc, p) => {
        const n = parseInt(p.numeroPedido.replace(/\D/g, ''), 10);
        return Number.isFinite(n) && n > acc ? n : acc;
      }, store.nextNumeroSeq) + 1;
    store.nextNumeroSeq = nextSeq;
    const numeroPedido = String(nextSeq).padStart(4, '0');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const pedidoId = randomUUID();

    const baseDraft = recalcularPedido({
      id: pedidoId,
      numeroPedido,
      cliente: clienteActual.nombreFantasia,
      vendedor: clienteActual.vendedorAsignado || 'Administración',
      whatsapp: clienteActual.whatsapp,
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      lineas,
      descuentoPorc: clienteActual.descuentoPorc,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoAbonadoDirecto: 0,
      montoCheque: 0,
      chequeAcreditado: false,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      cheques: [],
      estadoArmado: 'Por armar',
      estadoEnvio: 'Pendiente',
      transporte: transporteFinal,
      nroSeguimiento: '',
      observaciones: [
        obsFinal,
        domicilioFinal ? `Entrega: ${domicilioFinal} (${input.localidad || clienteActual.localidad}, ${input.provincia || clienteActual.provincia})` : ''
      ]
        .filter(Boolean)
        .join(' · '),
      clienteId: clienteActual.id,
      origen: 'TIENDA_WEB',
      checkoutIdempotencyKey: key,
      checkoutPayloadHash: payloadHash,
      version: 1,
      deletedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      asignaciones: [],
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: clienteActual.nombreFantasia,
          rol: 'Ventas',
          accion: `Pedido #${numeroPedido} generado desde Tienda Mayorista (${input.metodo})`
        }
      ]
    });

    const chequesDeclarados =
      input.metodo === 'CHEQUE_ECHEQ'
        ? construirChequesPorRecibir({
            cheques: input.cheques,
            totalFacturado: baseDraft.totalFacturado,
            plazoMaxDias: clienteActual.plazoMaxChequesDias ?? cfg.chequesPlazoMaxDias,
            cantidadMax: cfg.chequesCantidadMax,
            hoy,
            nombreEmisorDefault: clienteActual.razonSocial || clienteActual.nombreFantasia,
            nowIso
          })
        : [];

    const nuevo =
      chequesDeclarados.length > 0
        ? recalcularPedido({
            ...baseDraft,
            cheques: chequesDeclarados,
            historial: [
              {
                fechaHora: formatNowDateTime(),
                usuario: clienteActual.nombreFantasia,
                rol: 'Ventas',
                accion: `Declaró ${chequesDeclarados.length} cheque(s) por recibir por ${formatARS(baseDraft.totalFacturado)}`
              },
              ...baseDraft.historial
            ]
          })
        : baseDraft;

    const totalUnidades = lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
    if (
      totalUnidades < cfg.compraMinimaUnidades ||
      toCents(nuevo.baseImponible) < toCents(cfg.compraMinimaMontoNeto)
    ) {
      throw new CheckoutError(
        'COMPRA_MINIMA_NO_ALCANZADA',
        `La compra mínima mayorista es de ${cfg.compraMinimaUnidades} unidades y ${formatARS(cfg.compraMinimaMontoNeto)} neto.`,
        422,
        {
          compraMinimaUnidades: cfg.compraMinimaUnidades,
          compraMinimaMontoNeto: cfg.compraMinimaMontoNeto,
          actualUnidades: totalUnidades,
          actualNeto: nuevo.baseImponible
        }
      );
    }

    const expiraAtMs =
      input.metodo === 'CHEQUE_ECHEQ'
        ? nowMs + 30 * 86400 * 1000
        : nowMs + cfg.minutosReservaStock * 60 * 1000;
    const tipoReserva =
      input.metodo === 'CUENTA_CORRIENTE'
        ? ('CONFIRMADA_DIRECTA' as const)
        : input.metodo === 'CHEQUE_ECHEQ'
          ? ('CHEQUE_POR_RECIBIR' as const)
          : ('PAGO_ONLINE' as const);

    for (const item of itemsCanon) {
      const vr = varByCodigo.get(item.codigo)!;
      if (input.metodo === 'CUENTA_CORRIENTE') {
        vr.stockActual = Math.max(0, vr.stockActual - item.cantidad);
      } else {
        vr.stockReservado += item.cantidad;
      }
      vr.updatedAt = nowMs;

      store.stockReservas.push({
        id: randomUUID(),
        pedidoId,
        codigo: item.codigo,
        cantidad: item.cantidad,
        estado: input.metodo === 'CUENTA_CORRIENTE' ? 'CONFIRMADA' : 'ACTIVA',
        tipoReserva,
        expiraAt: expiraAtMs,
        createdAt: nowMs,
        updatedAt: nowMs
      });
    }

    const pagos: PagoOnlineRecord[] = [];
    if (input.metodo === 'CUENTA_CORRIENTE') {
      pagos.push({
        id: randomUUID(),
        pedidoId,
        proveedor: 'CUENTA_CORRIENTE',
        metodo: 'CUENTA_CORRIENTE',
        tramoNumero: 1,
        tramosTotales: 1,
        externalPaymentId: `cc_${pedidoId}`,
        qrData: '',
        deepLink: '',
        checkoutUrl: '',
        monto: nuevo.totalFacturado,
        estado: 'PENDIENTE',
        expiraAt: null,
        acreditadoAt: null,
        payloadJson: { cuentaCorriente: true },
        createdAt: nowMs,
        updatedAt: nowMs
      });
    } else if (input.metodo === 'CHEQUE_ECHEQ') {
      pagos.push({
        id: randomUUID(),
        pedidoId,
        proveedor: 'CHEQUE_ECHEQ',
        metodo: 'CHEQUE_ECHEQ',
        tramoNumero: 1,
        tramosTotales: 1,
        externalPaymentId: `cheque_${pedidoId}`,
        qrData: '',
        deepLink: '',
        checkoutUrl: '',
        monto: nuevo.totalFacturado,
        estado: 'PENDIENTE',
        expiraAt: null,
        acreditadoAt: null,
        payloadJson: { cantidadCheques: chequesDeclarados.length },
        createdAt: nowMs,
        updatedAt: nowMs
      });
    } else {
      const adapter = getPaymentAdapter(input.proveedorOverride);
      const tramos =
        input.metodo === 'QR_MODO'
          ? calcularTramosPagoQr(nuevo.totalFacturado, cfg.topeQrTramo)
          : [nuevo.totalFacturado];
      const pagoId = randomUUID();
      const ordenRes =
        input.metodo === 'QR_MODO'
          ? await adapter.crearOrdenQr({
              pedidoId,
              numeroPedido,
              pagoId,
              tramoNumero: 1,
              tramosTotales: tramos.length,
              monto: tramos[0]!,
              expiraEnSegundos: cfg.minutosReservaStock * 60,
              clienteEmail: clienteActual.email,
              nombreFantasia: clienteActual.nombreFantasia
            })
          : await adapter.crearIntentoTarjeta({
              pedidoId,
              numeroPedido,
              pagoId,
              tramoNumero: 1,
              tramosTotales: 1,
              monto: tramos[0]!,
              expiraEnSegundos: cfg.minutosReservaStock * 60,
              clienteEmail: clienteActual.email,
              nombreFantasia: clienteActual.nombreFantasia
            });

      pagos.push({
        id: pagoId,
        pedidoId,
        proveedor: adapter.proveedor,
        metodo: input.metodo,
        tramoNumero: 1,
        tramosTotales: tramos.length,
        externalPaymentId: ordenRes.externalPaymentId,
        qrData: ordenRes.qrData,
        deepLink: ordenRes.deepLink,
        checkoutUrl: ordenRes.checkoutUrl,
        monto: tramos[0]!,
        estado: 'PENDIENTE',
        expiraAt: expiraAtMs,
        acreditadoAt: null,
        payloadJson: ordenRes.payload,
        createdAt: nowMs,
        updatedAt: nowMs
      });
    }

    store.pedidos.unshift(nuevo);
    store.pagosOnline.push(...pagos);
    writeLocalStore(store);
    revalidateCatalogoSafely();

    void notificarPedidoRecibidoEmail({
      email: clienteActual.email,
      nombreFantasia: clienteActual.nombreFantasia,
      numeroPedido: nuevo.numeroPedido,
      totalFacturado: nuevo.totalFacturado
    });

    return {
      idempotentReplay: false,
      pedido: nuevo,
      pagos,
      tramoActivo: pagos[0] ?? null
    };
    });
  }

  await listarCatalogoTiendaDal({ incluirOcultos: true, bypassCache: true });
  const db = getDb();

  const res = await db.transaction(async (tx) => {
    const existingRows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.checkoutIdempotencyKey, key), isNull(pedidos.deletedAt)))
      .limit(1);

    if (existingRows[0]) {
      const pr = existingRows[0];
      if (pr.clienteId !== input.cliente.id || pr.checkoutPayloadHash !== payloadHash) {
        throw new CheckoutError(
          'IDEMPOTENCY_CONFLICT',
          'Este intento de checkout ya fue procesado con otros datos.',
          409
        );
      }
      const [relaciones, pagosRows] = await Promise.all([
        fetchRelacionesPedidosExported(tx, [pr.id]),
        tx
          .select()
          .from(pagosOnline)
          .where(eq(pagosOnline.pedidoId, pr.id))
          .orderBy(asc(pagosOnline.tramoNumero))
      ]);
      const pedidoExistente = mapDbRowsToPedidos(
        [pr],
        relaciones.lineasRows,
        relaciones.historialRows,
        relaciones.asignacionesRows,
        relaciones.chequesRows,
        relaciones.pagosRows
      )[0]!;
      const pagos = pagosRows.map(mapPagoDbRow);
      return {
        idempotentReplay: true,
        pedido: pedidoExistente,
        pagos,
        tramoActivo: pagos.find((po) => po.estado === 'PENDIENTE') ?? pagos[pagos.length - 1] ?? null,
        clienteEmail: input.cliente.email,
        nombreFantasia: input.cliente.nombreFantasia
      };
    }

    const clienteRows = await tx
      .select()
      .from(clientes)
      .where(eq(clientes.id, input.cliente.id))
      .limit(1);
    const cliRow = clienteRows[0];
    if (!cliRow || cliRow.estadoCuenta !== 'APROBADO') {
      throw new CheckoutError(
        'CUENTA_NO_APROBADA',
        'Tu cuenta comercial no está habilitada para operar.',
        403
      );
    }
    if (input.metodo === 'CUENTA_CORRIENTE' && !cliRow.permiteCuentaCorriente) {
      throw new CheckoutError(
        'CUENTA_CORRIENTE_NO_HABILITADA',
        'Tu cuenta no está habilitada para operar en cuenta corriente.',
        403
      );
    }
    if (input.metodo === 'CHEQUE_ECHEQ' && !cliRow.permiteCheques) {
      throw new CheckoutError(
        'CHEQUES_NO_HABILITADOS',
        'Tu cuenta no tiene habilitado el pago con Cheque / ECHEQ.',
        403
      );
    }
    const clienteActual = {
      ...cliRow,
      descuentoPorc: Number(cliRow.descuentoPorc) || 0
    };

    const nowDate = new Date();
    await liberarReservasExpiradasEnTx(tx, nowDate);

    const codigosOrdenados = itemsCanon.map((i) => i.codigo);
    const lockedVars = await tx
      .select()
      .from(catalogoVariantes)
      .where(inArray(catalogoVariantes.codigo, codigosOrdenados))
      .orderBy(asc(catalogoVariantes.codigo))
      .for('update');

    const varByCodigo = new Map(lockedVars.map((v) => [v.codigo.toUpperCase(), v]));
    const prodIds = Array.from(new Set(lockedVars.map((v) => v.productoIdGrupo)));
    const prodRows =
      prodIds.length > 0
        ? await tx
            .select()
            .from(catalogoProductos)
            .where(inArray(catalogoProductos.idGrupo, prodIds))
        : [];
    const prodByGrupo = new Map(prodRows.map((p) => [p.idGrupo, p]));

    const faltantes: StockInsuficienteItem[] = [];
    for (const item of itemsCanon) {
      const vr = varByCodigo.get(item.codigo);
      const prod = vr ? prodByGrupo.get(vr.productoIdGrupo) : undefined;
      if (!vr || !prod || !vr.activo || !prod.activo || !prod.publicadoTienda) {
        faltantes.push({
          codigo: item.codigo,
          nombreProducto: prod?.nombre ?? `Código ${item.codigo}`,
          etiqueta: vr?.etiqueta ?? '',
          solicitado: item.cantidad,
          disponible: 0
        });
        continue;
      }
      const disp = Math.max(0, vr.stockActual - vr.stockReservado);
      if (item.cantidad > disp) {
        faltantes.push({
          codigo: item.codigo,
          nombreProducto: prod.nombre,
          etiqueta: vr.etiqueta,
          solicitado: item.cantidad,
          disponible: disp
        });
      }
    }

    if (faltantes.length > 0) {
      throw new CheckoutError(
        'STOCK_INSUFICIENTE',
        'No hay stock suficiente para completar algunos artículos.',
        409,
        { faltantes }
      );
    }

    const catalogoDtos: ProductoTiendaDTO[] = prodRows.map((pr) => ({
      idGrupo: pr.idGrupo,
      slug: pr.slug,
      nombre: pr.nombre,
      rubro: pr.rubro,
      descripcion: pr.descripcion,
      guiaTalles: pr.guiaTalles,
      precioNeto: Number(pr.precioNeto) || 0,
      precioListaAnterior:
        pr.precioListaAnterior !== null ? Number(pr.precioListaAnterior) || null : null,
      imagenes: Array.isArray(pr.imagenesJson) ? pr.imagenesJson : [],
      publicadoTienda: pr.publicadoTienda,
      destacado: pr.destacado,
      novedad: pr.novedad,
      ordenVisual: pr.ordenVisual,
      minimoPorArticulo: pr.minimoPorArticulo,
      activo: pr.activo,
      origenCatalogo: pr.origenCatalogo,
      variantes: lockedVars
        .filter((vr) => vr.productoIdGrupo === pr.idGrupo)
        .map((vr) => ({
          codigo: vr.codigo,
          etiqueta: vr.etiqueta,
          aliases: Array.isArray(vr.aliasesJson) ? vr.aliasesJson : [],
          stockActual: vr.stockActual,
          stockReservado: vr.stockReservado,
          stockDisponible: Math.max(0, vr.stockActual - vr.stockReservado),
          activo: vr.activo,
          orden: vr.orden
        }))
    }));

    const lineas = construirLineasDesdeCatalogo(itemsCanon, catalogoDtos);
    for (const l of lineas) {
      const p = prodByGrupo.get(l.idGrupo);
      if (p && l.cantidadTotal < p.minimoPorArticulo) {
        throw new CheckoutError(
          'COMPRA_MINIMA_NO_ALCANZADA',
          `El artículo ${p.nombre} requiere un mínimo de ${p.minimoPorArticulo} unidades.`,
          422
        );
      }
    }

    const seqRes = await tx.execute(sql`SELECT nextval('public.pedidos_numero_seq')::bigint AS num`);
    const rawNum = Number((seqRes[0] as { num?: string | number } | undefined)?.num ?? 1);
    const numeroPedido = String(rawNum).padStart(4, '0');
    const pedidoId = randomUUID();
    const nowMs = nowDate.getTime();
    const nowIso = nowDate.toISOString();

    const baseDraft = recalcularPedido({
      id: pedidoId,
      numeroPedido,
      cliente: clienteActual.nombreFantasia,
      vendedor: clienteActual.vendedorAsignado || 'Administración',
      whatsapp: clienteActual.whatsapp,
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      lineas,
      descuentoPorc: clienteActual.descuentoPorc,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoAbonadoDirecto: 0,
      montoCheque: 0,
      chequeAcreditado: false,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      cheques: [],
      estadoArmado: 'Por armar',
      estadoEnvio: 'Pendiente',
      transporte: transporteFinal,
      nroSeguimiento: '',
      observaciones: [
        obsFinal,
        domicilioFinal ? `Entrega: ${domicilioFinal} (${input.localidad || clienteActual.localidad}, ${input.provincia || clienteActual.provincia})` : ''
      ]
        .filter(Boolean)
        .join(' · '),
      clienteId: clienteActual.id,
      origen: 'TIENDA_WEB',
      checkoutIdempotencyKey: key,
      checkoutPayloadHash: payloadHash,
      version: 1,
      deletedAt: null,
      createdAt: nowMs,
      updatedAt: nowMs,
      asignaciones: [],
      historial: [
        {
          fechaHora: formatNowDateTime(),
          usuario: clienteActual.nombreFantasia,
          rol: 'Ventas',
          accion: `Pedido #${numeroPedido} generado desde Tienda Mayorista (${input.metodo})`
        }
      ]
    });

    const chequesDeclarados =
      input.metodo === 'CHEQUE_ECHEQ'
        ? construirChequesPorRecibir({
            cheques: input.cheques,
            totalFacturado: baseDraft.totalFacturado,
            plazoMaxDias: clienteActual.plazoMaxChequesDias ?? cfg.chequesPlazoMaxDias,
            cantidadMax: cfg.chequesCantidadMax,
            hoy,
            nombreEmisorDefault: clienteActual.razonSocial || clienteActual.nombreFantasia,
            nowIso
          })
        : [];

    const nuevo =
      chequesDeclarados.length > 0
        ? recalcularPedido({
            ...baseDraft,
            cheques: chequesDeclarados,
            historial: [
              {
                fechaHora: formatNowDateTime(),
                usuario: clienteActual.nombreFantasia,
                rol: 'Ventas',
                accion: `Declaró ${chequesDeclarados.length} cheque(s) por recibir por ${formatARS(baseDraft.totalFacturado)}`
              },
              ...baseDraft.historial
            ]
          })
        : baseDraft;

    const totalUnidades = lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
    if (
      totalUnidades < cfg.compraMinimaUnidades ||
      toCents(nuevo.baseImponible) < toCents(cfg.compraMinimaMontoNeto)
    ) {
      throw new CheckoutError(
        'COMPRA_MINIMA_NO_ALCANZADA',
        `La compra mínima mayorista es de ${cfg.compraMinimaUnidades} unidades y ${formatARS(cfg.compraMinimaMontoNeto)} neto.`,
        422
      );
    }

    await tx.insert(pedidos).values({
      id: nuevo.id,
      numeroPedido: nuevo.numeroPedido,
      cliente: nuevo.cliente,
      vendedor: nuevo.vendedor,
      whatsapp: nuevo.whatsapp,
      fechaPedido: nuevo.fechaPedido,
      despachoPrevisto: nuevo.despachoPrevisto || null,
      descuentoPorc: toNumericStr(nuevo.descuentoPorc),
      subtotalNeto: toNumericStr(nuevo.subtotalNeto),
      montoDescuento: toNumericStr(nuevo.montoDescuento),
      baseImponible: toNumericStr(nuevo.baseImponible),
      iva21: toNumericStr(nuevo.iva21),
      totalFacturado: toNumericStr(nuevo.totalFacturado),
      totalFacturadoOverride: null,
      medioPago: nuevo.medioPago,
      montoAbonado: '0.00',
      montoAbonadoDirecto: '0.00',
      montoCheque: '0.00',
      chequeAcreditado: false,
      fechaRecepcionCheque: nuevo.fechaRecepcionCheque || null,
      fechaAcreditacionCheque: nuevo.fechaAcreditacionCheque || null,
      detalleCheque: nuevo.detalleCheque,
      saldoPendiente: toNumericStr(nuevo.saldoPendiente),
      deudaSinRespaldo: toNumericStr(nuevo.deudaSinRespaldo),
      estadoPago: nuevo.estadoPago,
      estadoArmado: nuevo.estadoArmado,
      estadoEnvio: nuevo.estadoEnvio,
      transporte: nuevo.transporte,
      nroSeguimiento: '',
      observaciones: nuevo.observaciones,
      incidenciaDeposito: '',
      incidenciaPor: '',
      clienteId: clienteActual.id,
      origen: 'TIENDA_WEB',
      checkoutIdempotencyKey: key,
      checkoutPayloadHash: payloadHash,
      version: 1
    });

    await tx.insert(pedidoLineas).values(
      nuevo.lineas.map((l, idx) => ({
        pedidoId: nuevo.id,
        idLinea: l.idLinea,
        idGrupo: l.idGrupo,
        orden: typeof l.orden === 'number' && Number.isFinite(l.orden) ? l.orden : idx,
        nombreProducto: l.nombreProducto,
        rubro: l.rubro,
        precioUnitarioNeto: toNumericStr(l.precioUnitarioNeto),
        cantidadTotal: l.cantidadTotal,
        notaCliente: '',
        estado: l.estado,
        requiereRevision: false,
        motivoRevision: null,
        desgloseJson: l.desglose
      }))
    );

    if (chequesDeclarados.length > 0) {
      await tx.insert(pedidoCheques).values(
        chequesDeclarados.map((c) => ({
          id: c.id,
          pedidoId: nuevo.id,
          monto: toNumericStr(c.monto),
          tipo: c.tipo,
          numeroCheque: c.numeroCheque,
          banco: c.banco,
          emisor: c.emisor,
          fechaRecepcion: c.fechaRecepcion,
          fechaAcreditacion: c.fechaAcreditacion,
          estado: c.estado,
          motivoRechazo: '',
          observaciones: c.observaciones,
          origenCarga: 'TIENDA_CLIENTE' as const,
          tieneComprobante: false
        }))
      );
    }

    await tx.insert(pedidoHistorial).values(
      nuevo.historial.map((h) => ({
        pedidoId: nuevo.id,
        usuarioId: null,
        usuarioNombre: clienteActual.nombreFantasia,
        rol: h.rol,
        accion: h.accion
      }))
    );

    const expiraAtDate =
      input.metodo === 'CHEQUE_ECHEQ'
        ? new Date(nowMs + 30 * 86400 * 1000)
        : new Date(nowMs + cfg.minutosReservaStock * 60 * 1000);
    const tipoReserva =
      input.metodo === 'CUENTA_CORRIENTE'
        ? ('CONFIRMADA_DIRECTA' as const)
        : input.metodo === 'CHEQUE_ECHEQ'
          ? ('CHEQUE_POR_RECIBIR' as const)
          : ('PAGO_ONLINE' as const);

    for (const item of itemsCanon) {
      if (input.metodo === 'CUENTA_CORRIENTE') {
        await tx
          .update(catalogoVariantes)
          .set({
            stockActual: sql`${catalogoVariantes.stockActual} - ${item.cantidad}`,
            updatedAt: nowDate
          })
          .where(eq(catalogoVariantes.codigo, item.codigo));
      } else {
        await tx
          .update(catalogoVariantes)
          .set({
            stockReservado: sql`${catalogoVariantes.stockReservado} + ${item.cantidad}`,
            updatedAt: nowDate
          })
          .where(eq(catalogoVariantes.codigo, item.codigo));
      }

      await tx.insert(stockReservas).values({
        pedidoId: nuevo.id,
        codigo: item.codigo,
        cantidad: item.cantidad,
        estado: input.metodo === 'CUENTA_CORRIENTE' ? 'CONFIRMADA' : 'ACTIVA',
        tipoReserva,
        expiraAt: expiraAtDate
      });
    }

    const pagos: PagoOnlineRecord[] = [];
    if (input.metodo === 'CUENTA_CORRIENTE') {
      const [insertedPago] = await tx
        .insert(pagosOnline)
        .values({
          pedidoId: nuevo.id,
          proveedor: 'CUENTA_CORRIENTE',
          metodo: 'CUENTA_CORRIENTE',
          tramoNumero: 1,
          tramosTotales: 1,
          externalPaymentId: `cc_${nuevo.id}`,
          monto: toNumericStr(nuevo.totalFacturado),
          estado: 'PENDIENTE',
          payloadJson: { cuentaCorriente: true }
        })
        .returning();
      if (insertedPago) pagos.push(mapPagoDbRow(insertedPago));
    } else if (input.metodo === 'CHEQUE_ECHEQ') {
      const [insertedPago] = await tx
        .insert(pagosOnline)
        .values({
          pedidoId: nuevo.id,
          proveedor: 'CHEQUE_ECHEQ',
          metodo: 'CHEQUE_ECHEQ',
          tramoNumero: 1,
          tramosTotales: 1,
          externalPaymentId: `cheque_${nuevo.id}`,
          monto: toNumericStr(nuevo.totalFacturado),
          estado: 'PENDIENTE',
          payloadJson: { cantidadCheques: chequesDeclarados.length }
        })
        .returning();
      if (insertedPago) pagos.push(mapPagoDbRow(insertedPago));
    } else {
      const adapter = getPaymentAdapter(input.proveedorOverride);
      const tramos =
        input.metodo === 'QR_MODO'
          ? calcularTramosPagoQr(nuevo.totalFacturado, cfg.topeQrTramo)
          : [nuevo.totalFacturado];
      const pagoId = randomUUID();
      const ordenRes =
        input.metodo === 'QR_MODO'
          ? await adapter.crearOrdenQr({
              pedidoId: nuevo.id,
              numeroPedido: nuevo.numeroPedido,
              pagoId,
              tramoNumero: 1,
              tramosTotales: tramos.length,
              monto: tramos[0]!,
              expiraEnSegundos: cfg.minutosReservaStock * 60,
              clienteEmail: clienteActual.email,
              nombreFantasia: clienteActual.nombreFantasia
            })
          : await adapter.crearIntentoTarjeta({
              pedidoId: nuevo.id,
              numeroPedido: nuevo.numeroPedido,
              pagoId,
              tramoNumero: 1,
              tramosTotales: 1,
              monto: tramos[0]!,
              expiraEnSegundos: cfg.minutosReservaStock * 60,
              clienteEmail: clienteActual.email,
              nombreFantasia: clienteActual.nombreFantasia
            });

      const [insertedPago] = await tx
        .insert(pagosOnline)
        .values({
          id: pagoId,
          pedidoId: nuevo.id,
          proveedor: adapter.proveedor,
          metodo: input.metodo,
          tramoNumero: 1,
          tramosTotales: tramos.length,
          externalPaymentId: ordenRes.externalPaymentId,
          qrData: ordenRes.qrData,
          deepLink: ordenRes.deepLink,
          checkoutUrl: ordenRes.checkoutUrl,
          monto: toNumericStr(tramos[0]!),
          estado: 'PENDIENTE',
          expiraAt: expiraAtDate,
          payloadJson: ordenRes.payload
        })
        .returning();
      if (insertedPago) pagos.push(mapPagoDbRow(insertedPago));
    }

    return {
      idempotentReplay: false,
      pedido: nuevo,
      pagos,
      tramoActivo: pagos[0] ?? null,
      clienteEmail: clienteActual.email,
      nombreFantasia: clienteActual.nombreFantasia
    };
  });

  if (!res.idempotentReplay) {
    revalidateCatalogoSafely();
    void notificarPedidoRecibidoEmail({
      email: res.clienteEmail,
      nombreFantasia: res.nombreFantasia,
      numeroPedido: res.pedido.numeroPedido,
      totalFacturado: res.pedido.totalFacturado
    });
  }

  return {
    idempotentReplay: res.idempotentReplay,
    pedido: res.pedido,
    pagos: res.pagos,
    tramoActivo: res.tramoActivo
  };
};

export interface EstadoPagoClienteResult {
  pago: PagoOnlineRecord;
  pedido: {
    id: string;
    numeroPedido: string;
    totalFacturado: number;
    montoAbonado: number;
    saldoPendiente: number;
    estadoPago: Pedido['estadoPago'];
  };
  todosPagos: PagoOnlineRecord[];
  tramoSiguiente: PagoOnlineRecord | null;
  puedeRegenerar: boolean;
}

export const obtenerCheckoutPedidoClienteDal = async (
  pedidoId: string,
  clienteId: string
): Promise<{
  pedido: Pedido;
  pagos: PagoOnlineRecord[];
  tramoActivo: PagoOnlineRecord | null;
} | null> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const ped = store.pedidos.find((p) => !p.deletedAt && p.id === pedidoId);
    if (!ped || ped.clienteId !== clienteId) return null;
    const pagos = store.pagosOnline
      .filter((po) => po.pedidoId === ped.id)
      .sort((a, b) => a.tramoNumero - b.tramoNumero);
    return {
      pedido: ped,
      pagos,
      tramoActivo: pagos.find((po) => po.estado === 'PENDIENTE') ?? pagos[pagos.length - 1] ?? null
    };
  }

  const db = getDb();
  const rows = await db
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
    .limit(1);
  const pr = rows[0];
  if (!pr || pr.clienteId !== clienteId) return null;

  const [relaciones, pagosRows] = await Promise.all([
    fetchRelacionesPedidosExported(db, [pr.id]),
    db
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.pedidoId, pr.id))
      .orderBy(asc(pagosOnline.tramoNumero))
  ]);

  const ped = mapDbRowsToPedidos(
    [pr],
    relaciones.lineasRows,
    relaciones.historialRows,
    relaciones.asignacionesRows,
    relaciones.chequesRows,
    relaciones.pagosRows
  )[0]!;
  const pagos = pagosRows.map(mapPagoDbRow);
  return {
    pedido: ped,
    pagos,
    tramoActivo: pagos.find((po) => po.estado === 'PENDIENTE') ?? pagos[pagos.length - 1] ?? null
  };
};

export const obtenerEstadoPagoClienteDal = async (
  pagoId: string,
  clienteId: string
): Promise<EstadoPagoClienteResult> => {
  const cfg = await obtenerTiendaConfigDal({ bypassCache: true });

  if (isLocalFallbackMode()) {
    return withLocalCheckoutLock(async () => {
      const store = readLocalStore();
      if (liberarReservasExpiradasEnLocalStore(store, Date.now())) {
        writeLocalStore(store);
        revalidateCatalogoSafely();
      }
      const pago = store.pagosOnline.find((po) => po.id === pagoId);
      if (!pago) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);
      const ped = store.pedidos.find((p) => !p.deletedAt && p.id === pago.pedidoId);
      if (!ped || ped.clienteId !== clienteId) {
        throw new AuthError('No tenés acceso a este pago.', 403);
      }

      let todos = store.pagosOnline
        .filter((po) => po.pedidoId === ped.id)
        .sort((a, b) => a.tramoNumero - b.tramoNumero);
      let tramoSiguiente: PagoOnlineRecord | null = null;

      if (
        pago.metodo === 'QR_MODO' &&
        pago.estado === 'APROBADO' &&
        pago.tramoNumero < pago.tramosTotales &&
        ped.saldoPendiente > 0.01
      ) {
        const nextNum = pago.tramoNumero + 1;
        const existenteSig = todos.find((po) => po.tramoNumero === nextNum);
        if (existenteSig) {
          tramoSiguiente = existenteSig;
        } else {
          const tramos = calcularTramosPagoQr(ped.totalFacturado, cfg.topeQrTramo);
          const montoSig = tramos[nextNum - 1] ?? ped.saldoPendiente;
          const adapter = getPaymentAdapter(
            pago.proveedor === 'CUENTA_CORRIENTE' ? undefined : pago.proveedor
          );
          const newPagoId = randomUUID();
          const cli = store.clientes.find((c) => c.id === clienteId);
          const ordenRes = await adapter.crearOrdenQr({
            pedidoId: ped.id,
            numeroPedido: ped.numeroPedido,
            pagoId: newPagoId,
            tramoNumero: nextNum,
            tramosTotales: pago.tramosTotales,
            monto: montoSig,
            expiraEnSegundos: cfg.minutosReservaStock * 60,
            clienteEmail: cli?.email ?? '',
            nombreFantasia: cli?.nombreFantasia ?? ped.cliente
          });
          const nowMs = Date.now();
          tramoSiguiente = {
            id: newPagoId,
            pedidoId: ped.id,
            proveedor: adapter.proveedor,
            metodo: 'QR_MODO',
            tramoNumero: nextNum,
            tramosTotales: pago.tramosTotales,
            externalPaymentId: ordenRes.externalPaymentId,
            qrData: ordenRes.qrData,
            deepLink: ordenRes.deepLink,
            checkoutUrl: '',
            monto: montoSig,
            estado: 'PENDIENTE',
            expiraAt: nowMs + cfg.minutosReservaStock * 60 * 1000,
            acreditadoAt: null,
            payloadJson: ordenRes.payload,
            createdAt: nowMs,
            updatedAt: nowMs
          };
          store.pagosOnline.push(tramoSiguiente);
          writeLocalStore(store);
          todos = [...todos, tramoSiguiente].sort((a, b) => a.tramoNumero - b.tramoNumero);
        }
      }

      const ahoraMs = Date.now();
      const puedeRegenerar =
        pago.estado === 'EXPIRADO' ||
        (pago.estado === 'PENDIENTE' &&
          pago.expiraAt !== null &&
          pago.expiraAt < ahoraMs &&
          ped.montoAbonado > 0);

      return {
        pago,
        pedido: {
          id: ped.id,
          numeroPedido: ped.numeroPedido,
          totalFacturado: ped.totalFacturado,
          montoAbonado: ped.montoAbonado,
          saldoPendiente: ped.saldoPendiente,
          estadoPago: ped.estadoPago
        },
        todosPagos: todos,
        tramoSiguiente,
        puedeRegenerar
      };
    });
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    await liberarReservasExpiradasEnTx(tx);
    const pagoRows = await tx
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.id, pagoId))
      .limit(1);
    const pagoRow = pagoRows[0];
    if (!pagoRow) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);

    const pedRows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pagoRow.pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    let pr = pedRows[0];
    if (!pr || pr.clienteId !== clienteId) {
      throw new AuthError('No tenés acceso a este pago.', 403);
    }

    if (pagoRow.estado === 'APROBADO' && pagoRow.tramoNumero < pagoRow.tramosTotales) {
      const lockedPedidos = await tx
        .select()
        .from(pedidos)
        .where(eq(pedidos.id, pagoRow.pedidoId))
        .for('update')
        .limit(1);
      if (lockedPedidos[0]) {
        pr = lockedPedidos[0];
      }
    }

    let todosRows = await tx
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.pedidoId, pr.id))
      .orderBy(asc(pagosOnline.tramoNumero));

    const pago = mapPagoDbRow(pagoRow);
    const pedSaldo = Number(pr.saldoPendiente) || 0;
    const pedTotal = Number(pr.totalFacturado) || 0;
    const pedAbonado = Number(pr.montoAbonado) || 0;

    let tramoSiguiente: PagoOnlineRecord | null = null;
    if (
      pago.metodo === 'QR_MODO' &&
      pago.estado === 'APROBADO' &&
      pago.tramoNumero < pago.tramosTotales &&
      pedSaldo > 0.01
    ) {
      const nextNum = pago.tramoNumero + 1;
      const exRow = todosRows.find((r) => r.tramoNumero === nextNum);
      if (exRow) {
        tramoSiguiente = mapPagoDbRow(exRow);
      } else {
        const tramos = calcularTramosPagoQr(pedTotal, cfg.topeQrTramo);
        const montoSig = tramos[nextNum - 1] ?? pedSaldo;
        const adapter = getPaymentAdapter(
          pago.proveedor === 'CUENTA_CORRIENTE' ? undefined : pago.proveedor
        );
        const newPagoId = randomUUID();
        const cli = await obtenerClientePorIdInternalDal(clienteId);
        const ordenRes = await adapter.crearOrdenQr({
          pedidoId: pr.id,
          numeroPedido: pr.numeroPedido,
          pagoId: newPagoId,
          tramoNumero: nextNum,
          tramosTotales: pago.tramosTotales,
          monto: montoSig,
          expiraEnSegundos: cfg.minutosReservaStock * 60,
          clienteEmail: cli?.email ?? '',
          nombreFantasia: cli?.nombreFantasia ?? pr.cliente
        });
        const expiraDate = new Date(Date.now() + cfg.minutosReservaStock * 60 * 1000);
        const [ins] = await tx
          .insert(pagosOnline)
          .values({
            id: newPagoId,
            pedidoId: pr.id,
            proveedor: adapter.proveedor,
            metodo: 'QR_MODO',
            tramoNumero: nextNum,
            tramosTotales: pago.tramosTotales,
            externalPaymentId: ordenRes.externalPaymentId,
            qrData: ordenRes.qrData,
            deepLink: ordenRes.deepLink,
            checkoutUrl: '',
            monto: toNumericStr(montoSig),
            estado: 'PENDIENTE',
            expiraAt: expiraDate,
            payloadJson: ordenRes.payload
          })
          .returning();
        if (ins) {
          tramoSiguiente = mapPagoDbRow(ins);
          todosRows = [...todosRows, ins].sort((a, b) => a.tramoNumero - b.tramoNumero);
        }
      }
    }

    const ahoraMs = Date.now();
    const puedeRegenerar =
      pago.estado === 'EXPIRADO' ||
      (pago.estado === 'PENDIENTE' &&
        pago.expiraAt !== null &&
        pago.expiraAt < ahoraMs &&
        pedAbonado > 0);

    return {
      pago,
      pedido: {
        id: pr.id,
        numeroPedido: pr.numeroPedido,
        totalFacturado: pedTotal,
        montoAbonado: pedAbonado,
        saldoPendiente: pedSaldo,
        estadoPago: pr.estadoPago
      },
      todosPagos: todosRows.map(mapPagoDbRow),
      tramoSiguiente,
      puedeRegenerar
    };
  });
};

export const regenerarPagoExpiradoDal = async (
  pagoId: string,
  clienteId: string
): Promise<PagoOnlineRecord> => {
  const cfg = await obtenerTiendaConfigDal({ bypassCache: true });

  if (isLocalFallbackMode()) {
    return withLocalCheckoutLock(async () => {
      const store = readLocalStore();
      if (liberarReservasExpiradasEnLocalStore(store, Date.now())) {
        writeLocalStore(store);
        revalidateCatalogoSafely();
      }
      const pago = store.pagosOnline.find((po) => po.id === pagoId);
      if (!pago) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);
      const ped = store.pedidos.find((p) => !p.deletedAt && p.id === pago.pedidoId);
      if (!ped || ped.clienteId !== clienteId) {
        throw new AuthError('No tenés acceso a este pago.', 403);
      }
      if (pago.estado === 'APROBADO' || ped.saldoPendiente <= 0) {
        throw new CheckoutError('PAGO_YA_ACREDITADO', 'Este tramo ya fue acreditado.', 409);
      }

      const nowMs = Date.now();
      // Si la reserva estaba LIBERADA (sin cobros previos), intentar re-reservar atómicamente
      const reservasPed = store.stockReservas.filter((r) => r.pedidoId === ped.id);
      if (reservasPed.some((r) => r.estado === 'LIBERADA')) {
        for (const r of reservasPed) {
          if (r.estado !== 'LIBERADA') continue;
          const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo);
          const disp = vr ? Math.max(0, vr.stockActual - vr.stockReservado) : 0;
          if (!vr || disp < r.cantidad) {
            throw new CheckoutError(
              'STOCK_INSUFICIENTE',
              'El stock reservado venció y ya no alcanza para regenerar el QR.',
              409
            );
          }
        }
        for (const r of reservasPed) {
          if (r.estado !== 'LIBERADA') continue;
          const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo)!;
          vr.stockReservado += r.cantidad;
          vr.updatedAt = nowMs;
          r.estado = 'ACTIVA';
          r.expiraAt = nowMs + cfg.minutosReservaStock * 60 * 1000;
          r.updatedAt = nowMs;
        }
      } else {
        for (const r of reservasPed) {
          if (r.estado === 'ACTIVA') {
            r.expiraAt = nowMs + cfg.minutosReservaStock * 60 * 1000;
            r.updatedAt = nowMs;
          }
        }
      }

      const cli = store.clientes.find((c) => c.id === clienteId);
      const adapter = getPaymentAdapter(
        pago.proveedor === 'CUENTA_CORRIENTE' ? undefined : pago.proveedor
      );
      const ordenRes = await adapter.crearOrdenQr({
        pedidoId: ped.id,
        numeroPedido: ped.numeroPedido,
        pagoId: pago.id,
        tramoNumero: pago.tramoNumero,
        tramosTotales: pago.tramosTotales,
        monto: pago.monto,
        expiraEnSegundos: cfg.minutosReservaStock * 60,
        clienteEmail: cli?.email ?? '',
        nombreFantasia: cli?.nombreFantasia ?? ped.cliente
      });

      pago.externalPaymentId = ordenRes.externalPaymentId;
      pago.qrData = ordenRes.qrData;
      pago.deepLink = ordenRes.deepLink;
      pago.estado = 'PENDIENTE';
      pago.expiraAt = nowMs + cfg.minutosReservaStock * 60 * 1000;
      pago.updatedAt = nowMs;
      pago.payloadJson = ordenRes.payload;
      writeLocalStore(store);
      revalidateCatalogoSafely();
      return pago;
    });
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    await liberarReservasExpiradasEnTx(tx);
    const pagoRows = await tx
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.id, pagoId))
      .for('update');
    const pagoRow = pagoRows[0];
    if (!pagoRow) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);

    const pedRows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pagoRow.pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = pedRows[0];
    if (!pr || pr.clienteId !== clienteId) {
      throw new AuthError('No tenés acceso a este pago.', 403);
    }
    if (pagoRow.estado === 'APROBADO' || Number(pr.saldoPendiente) <= 0) {
      throw new CheckoutError('PAGO_YA_ACREDITADO', 'Este tramo ya fue acreditado.', 409);
    }

    const nowDate = new Date();
    const expiraDate = new Date(nowDate.getTime() + cfg.minutosReservaStock * 60 * 1000);
    const reservasPed = await tx
      .select()
      .from(stockReservas)
      .where(eq(stockReservas.pedidoId, pr.id));

    if (reservasPed.some((r) => r.estado === 'LIBERADA')) {
      const codigos = reservasPed.filter((r) => r.estado === 'LIBERADA').map((r) => r.codigo);
      const locked = await tx
        .select()
        .from(catalogoVariantes)
        .where(inArray(catalogoVariantes.codigo, codigos))
        .orderBy(asc(catalogoVariantes.codigo))
        .for('update');
      const vMap = new Map(locked.map((v) => [v.codigo, v]));

      for (const r of reservasPed) {
        if (r.estado !== 'LIBERADA') continue;
        const vr = vMap.get(r.codigo);
        if (!vr || vr.stockActual - vr.stockReservado < r.cantidad) {
          throw new CheckoutError(
            'STOCK_INSUFICIENTE',
            'El stock reservado venció y ya no alcanza para regenerar el QR.',
            409
          );
        }
      }
      for (const r of reservasPed) {
        if (r.estado !== 'LIBERADA') continue;
        await tx
          .update(catalogoVariantes)
          .set({
            stockReservado: sql`${catalogoVariantes.stockReservado} + ${r.cantidad}`,
            updatedAt: nowDate
          })
          .where(eq(catalogoVariantes.codigo, r.codigo));
        await tx
          .update(stockReservas)
          .set({ estado: 'ACTIVA', expiraAt: expiraDate, updatedAt: nowDate })
          .where(eq(stockReservas.id, r.id));
      }
    } else {
      await tx
        .update(stockReservas)
        .set({ expiraAt: expiraDate, updatedAt: nowDate })
        .where(and(eq(stockReservas.pedidoId, pr.id), eq(stockReservas.estado, 'ACTIVA')));
    }

    const cli = await obtenerClientePorIdInternalDal(clienteId);
    const adapter = getPaymentAdapter(
      pagoRow.proveedor === 'CUENTA_CORRIENTE' ? undefined : pagoRow.proveedor
    );
    const ordenRes = await adapter.crearOrdenQr({
      pedidoId: pr.id,
      numeroPedido: pr.numeroPedido,
      pagoId: pagoRow.id,
      tramoNumero: pagoRow.tramoNumero,
      tramosTotales: pagoRow.tramosTotales,
      monto: Number(pagoRow.monto) || 0,
      expiraEnSegundos: cfg.minutosReservaStock * 60,
      clienteEmail: cli?.email ?? '',
      nombreFantasia: cli?.nombreFantasia ?? pr.cliente
    });

    const [updatedPago] = await tx
      .update(pagosOnline)
      .set({
        externalPaymentId: ordenRes.externalPaymentId,
        qrData: ordenRes.qrData,
        deepLink: ordenRes.deepLink,
        estado: 'PENDIENTE',
        expiraAt: expiraDate,
        payloadJson: ordenRes.payload,
        updatedAt: nowDate
      })
      .where(eq(pagosOnline.id, pagoRow.id))
      .returning();

    revalidateCatalogoSafely();
    return mapPagoDbRow(updatedPago!);
  });
};

export interface ResultadoWebhookPago {
  ok: boolean;
  idempotentReplay: boolean;
  pedidoId: string;
  pagoId: string;
  estadoPago: Pedido['estadoPago'];
  montoAbonado: number;
  saldoPendiente: number;
  alertaStockTardio: boolean;
}

export const procesarWebhookPagoDal = async (params: {
  proveedor: ProveedorPagoOnline;
  externalPaymentId: string;
  rawBody: string;
  headers: Headers;
  estadoForzado?: EstadoPagoOnline;
}): Promise<ResultadoWebhookPago> => {
  const adapter = getPaymentAdapter(params.proveedor);
  const firmaValida = adapter.verificarFirmaWebhook({
    rawBody: params.rawBody,
    headers: params.headers
  });
  if (!firmaValida) {
    throw new AuthError('Firma criptográfica de webhook inválida.', 401);
  }

  const consulta = await adapter.consultarEstadoPago(params.externalPaymentId);
  const estadoEfectivo = params.estadoForzado ?? consulta.estado;
  if (estadoEfectivo !== 'APROBADO') {
    if (isLocalFallbackMode()) {
      return withLocalCheckoutLock(async () => {
        const store = readLocalStore();
        const pago = store.pagosOnline.find(
          (p) => p.externalPaymentId === params.externalPaymentId
        );
        if (!pago) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago externo no encontrado.', 404);
        if (pago.estado !== 'APROBADO') {
          pago.estado = estadoEfectivo;
          pago.updatedAt = Date.now();
          writeLocalStore(store);
        }
        const ped = store.pedidos.find((p) => p.id === pago.pedidoId)!;
        return {
          ok: true,
          idempotentReplay: false,
          pedidoId: ped.id,
          pagoId: pago.id,
          estadoPago: ped.estadoPago,
          montoAbonado: ped.montoAbonado,
          saldoPendiente: ped.saldoPendiente,
          alertaStockTardio: false
        };
      });
    }
    const db = getDb();
    const [row] = await db
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.externalPaymentId, params.externalPaymentId))
      .limit(1);
    if (!row) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago externo no encontrado.', 404);
    if (row.estado !== 'APROBADO') {
      await db
        .update(pagosOnline)
        .set({ estado: estadoEfectivo, updatedAt: new Date() })
        .where(eq(pagosOnline.id, row.id));
    }
    const [pr] = await db.select().from(pedidos).where(eq(pedidos.id, row.pedidoId)).limit(1);
    return {
      ok: true,
      idempotentReplay: false,
      pedidoId: row.pedidoId,
      pagoId: row.id,
      estadoPago: pr?.estadoPago ?? 'Falta pago',
      montoAbonado: Number(pr?.montoAbonado ?? 0),
      saldoPendiente: Number(pr?.saldoPendiente ?? 0),
      alertaStockTardio: false
    };
  }

  if (isLocalFallbackMode()) {
    return withLocalCheckoutLock(async () => {
      const store = readLocalStore();
      const pago = store.pagosOnline.find((p) => p.externalPaymentId === params.externalPaymentId);
      if (!pago) throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago externo no encontrado.', 404);
      const pedIdx = store.pedidos.findIndex((p) => p.id === pago.pedidoId && !p.deletedAt);
      if (pedIdx === -1) throw new CheckoutError('PEDIDO_NO_ENCONTRADO', 'Pedido no encontrado.', 404);
      const actual = store.pedidos[pedIdx]!;

      if (pago.estado === 'APROBADO') {
        return {
          ok: true,
          idempotentReplay: true,
          pedidoId: actual.id,
          pagoId: pago.id,
          estadoPago: actual.estadoPago,
          montoAbonado: actual.montoAbonado,
          saldoPendiente: actual.saldoPendiente,
          alertaStockTardio: false
        };
      }

      const nowMs = Date.now();
      pago.estado = 'APROBADO';
      pago.acreditadoAt = nowMs;
      pago.updatedAt = nowMs;

      const medioLedger: PagoPedido['medio'] = pago.metodo === 'TARJETA' ? 'TARJETA' : 'QR_MODO';
      const existeEspejo = (actual.pagos ?? []).some((pg) => pg.pagoOnlineId === pago.id);
      const espejoPago: PagoPedido = {
        id: randomUUID(),
        clientRequestId: `webhook:${pago.id}`,
        pagoOnlineId: pago.id,
        fechaPago: getTodayISO(),
        monto: pago.monto,
        medio: medioLedger,
        cuentaDestino: 'Santander',
        referencia: `${pago.proveedor} #${pago.externalPaymentId} (tramo ${pago.tramoNumero}/${pago.tramosTotales})`,
        observaciones: `Pago online acreditado automáticamente (${pago.metodo})`,
        estado: 'ACREDITADO',
        motivoAnulacion: '',
        origenCarga: 'TIENDA_WEB',
        creadoPorNombre: params.proveedor,
        tieneComprobante: false,
        createdAt: new Date(nowMs).toISOString()
      };
      const pagosActualizados = existeEspejo
        ? actual.pagos
        : ordenarPagosPedido([espejoPago, ...(actual.pagos ?? [])]);

      const nuevoDirectoCents =
        toCents(actual.montoAbonadoDirecto ?? actual.montoAbonado) +
        (existeEspejo ? 0 : toCents(pago.monto));
      const actualizadoBase = recalcularPedido({
        ...actual,
        medioPago: 'Transferencia / Efectivo',
        montoAbonadoDirecto: fromCents(nuevoDirectoCents),
        montoAbonado: fromCents(nuevoDirectoCents),
        ...(Array.isArray(pagosActualizados) ? { pagos: pagosActualizados } : {}),
        version: actual.version + 1,
        updatedAt: nowMs
      });

      // Conciliación idempotente de stock_reservas
      let alertaStockTardio = false;
      const faltantesTardios: string[] = [];
      for (const r of store.stockReservas) {
        if (r.pedidoId !== actual.id) continue;
        if (r.estado === 'ACTIVA') {
          const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo);
          if (vr) {
            vr.stockActual = Math.max(0, vr.stockActual - r.cantidad);
            vr.stockReservado = Math.max(0, vr.stockReservado - r.cantidad);
            vr.updatedAt = nowMs;
          }
          r.estado = 'CONFIRMADA';
          r.updatedAt = nowMs;
        } else if (r.estado === 'LIBERADA') {
          const vr = store.catalogoVariantes.find((v) => v.codigo === r.codigo);
          if (vr) {
            const dispLibre = Math.max(0, vr.stockActual - vr.stockReservado);
            if (dispLibre < r.cantidad) {
              alertaStockTardio = true;
              faltantesTardios.push(
                `${r.codigo} (solicitó ${r.cantidad}, disponible libre ${dispLibre})`
              );
            }
            vr.stockActual = Math.max(vr.stockReservado, vr.stockActual - r.cantidad);
            vr.updatedAt = nowMs;
          }
          r.estado = 'CONFIRMADA';
          r.updatedAt = nowMs;
        }
      }

      const notaHist = `Pago online acreditado (${pago.metodo} · tramo ${pago.tramoNumero}/${pago.tramosTotales} · ${formatARS(pago.monto)})`;
      const eventosExtra = [
        {
          fechaHora: formatNowDateTime(),
          usuario: params.proveedor,
          rol: 'Administración' as const,
          accion: notaHist
        },
        ...(alertaStockTardio
          ? [
              {
                fechaHora: formatNowDateTime(),
                usuario: params.proveedor,
                rol: 'Administración' as const,
                accion: `Pago tardío acreditado con faltante físico: ${faltantesTardios.join(', ')}`
              }
            ]
          : [])
      ];

      const pedidoFinal: Pedido = {
        ...actualizadoBase,
        ...(alertaStockTardio
          ? {
              incidenciaDeposito: `Pago tardío tras vencer reserva — verificar stock en: ${faltantesTardios.join(', ')}`,
              incidenciaAt: nowMs,
              incidenciaPor: params.proveedor
            }
          : {}),
        historial: [...eventosExtra, ...actual.historial]
      };

      store.pedidos[pedIdx] = pedidoFinal;
      writeLocalStore(store);
      revalidateCatalogoSafely();

      if (pedidoFinal.clienteId) {
        const cli = store.clientes.find((c) => c.id === pedidoFinal.clienteId);
        if (cli) {
          void notificarPagoAprobadoEmail({
            email: cli.email,
            nombreFantasia: cli.nombreFantasia,
            numeroPedido: pedidoFinal.numeroPedido,
            montoAcreditado: pago.monto,
            saldoPendiente: pedidoFinal.saldoPendiente
          });
        }
      }

      return {
        ok: true,
        idempotentReplay: false,
        pedidoId: pedidoFinal.id,
        pagoId: pago.id,
        estadoPago: pedidoFinal.estadoPago,
        montoAbonado: pedidoFinal.montoAbonado,
        saldoPendiente: pedidoFinal.saldoPendiente,
        alertaStockTardio
      };
    });
  }

  const db = getDb();
  const txRes = await db.transaction(async (tx) => {
    const pagoRows = await tx
      .select()
      .from(pagosOnline)
      .where(eq(pagosOnline.externalPaymentId, params.externalPaymentId))
      .for('update');
    const pagoRow = pagoRows[0];
    if (!pagoRow) {
      throw new CheckoutError('PAGO_NO_ENCONTRADO', 'Pago externo no encontrado.', 404);
    }

    const pedRows = await tx
      .select()
      .from(pedidos)
      .where(and(eq(pedidos.id, pagoRow.pedidoId), isNull(pedidos.deletedAt)))
      .limit(1);
    const pr = pedRows[0];
    if (!pr) throw new CheckoutError('PEDIDO_NO_ENCONTRADO', 'Pedido no encontrado.', 404);

    if (pagoRow.estado === 'APROBADO') {
      return {
        idempotentReplay: true,
        pedidoId: pr.id,
        numeroPedido: pr.numeroPedido,
        clienteId: pr.clienteId ?? null,
        pagoId: pagoRow.id,
        montoAcreditado: Number(pagoRow.monto) || 0,
        estadoPago: pr.estadoPago,
        montoAbonado: Number(pr.montoAbonado) || 0,
        saldoPendiente: Number(pr.saldoPendiente) || 0,
        alertaStockTardio: false
      };
    }

    const nowDate = new Date();
    await tx
      .update(pagosOnline)
      .set({ estado: 'APROBADO', acreditadoAt: nowDate, updatedAt: nowDate })
      .where(eq(pagosOnline.id, pagoRow.id));

    const relaciones = await fetchRelacionesPedidosExported(tx, [pr.id]);
    const actual = mapDbRowsToPedidos(
      [pr],
      relaciones.lineasRows,
      relaciones.historialRows,
      relaciones.asignacionesRows,
      relaciones.chequesRows,
      relaciones.pagosRows
    )[0]!;

    const montoPago = Number(pagoRow.monto) || 0;
    const medioLedger: PagoPedido['medio'] = pagoRow.metodo === 'TARJETA' ? 'TARJETA' : 'QR_MODO';
    const existeEspejo = (actual.pagos ?? []).some((pg) => pg.pagoOnlineId === pagoRow.id);
    const nowMs = nowDate.getTime();
    const espejoPago: PagoPedido = {
      id: randomUUID(),
      clientRequestId: `webhook:${pagoRow.id}`,
      pagoOnlineId: pagoRow.id,
      fechaPago: getTodayISO(),
      monto: montoPago,
      medio: medioLedger,
      cuentaDestino: 'Santander',
      referencia: `${pagoRow.proveedor} #${pagoRow.externalPaymentId} (tramo ${pagoRow.tramoNumero}/${pagoRow.tramosTotales})`,
      observaciones: `Pago online acreditado automáticamente (${pagoRow.metodo})`,
      estado: 'ACREDITADO',
      motivoAnulacion: '',
      origenCarga: 'TIENDA_WEB',
      creadoPorNombre: params.proveedor,
      tieneComprobante: false,
      createdAt: new Date(nowMs).toISOString()
    };

    if (!existeEspejo) {
      await tx
        .insert(pedidoPagos)
        .values({
          id: espejoPago.id,
          pedidoId: pr.id,
          clientRequestId: null,
          pagoOnlineId: pagoRow.id,
          fechaPago: espejoPago.fechaPago,
          monto: toNumericStr(espejoPago.monto),
          medio: espejoPago.medio,
          cuentaDestino: espejoPago.cuentaDestino,
          referencia: espejoPago.referencia,
          observaciones: espejoPago.observaciones,
          estado: espejoPago.estado,
          origenCarga: espejoPago.origenCarga,
          motivoAnulacion: '',
          anuladoAt: null,
          anuladoPor: '',
          creadoPorId: null,
          creadoPorNombre: espejoPago.creadoPorNombre,
          createdAt: nowDate,
          updatedAt: nowDate
        })
        .onConflictDoNothing({ target: pedidoPagos.pagoOnlineId });
    }

    const pagosActualizados = existeEspejo
      ? actual.pagos
      : ordenarPagosPedido([espejoPago, ...(actual.pagos ?? [])]);

    const nuevoDirectoCents =
      toCents(actual.montoAbonadoDirecto ?? actual.montoAbonado) +
      (existeEspejo ? 0 : toCents(montoPago));
    const actualizado = recalcularPedido({
      ...actual,
      medioPago: 'Transferencia / Efectivo',
      montoAbonadoDirecto: fromCents(nuevoDirectoCents),
      montoAbonado: fromCents(nuevoDirectoCents),
      ...(Array.isArray(pagosActualizados) ? { pagos: pagosActualizados } : {}),
      version: actual.version + 1,
      updatedAt: nowMs
    });

    const reservasRows = await tx
      .select()
      .from(stockReservas)
      .where(eq(stockReservas.pedidoId, pr.id));

    let alertaStockTardio = false;
    const faltantesTardios: string[] = [];

    if (reservasRows.length > 0) {
      const codigos = reservasRows.map((r) => r.codigo);
      const lockedVars = await tx
        .select()
        .from(catalogoVariantes)
        .where(inArray(catalogoVariantes.codigo, codigos))
        .orderBy(asc(catalogoVariantes.codigo))
        .for('update');
      const vMap = new Map(lockedVars.map((v) => [v.codigo, v]));

      for (const r of reservasRows) {
        if (r.estado === 'ACTIVA') {
          await tx
            .update(catalogoVariantes)
            .set({
              stockActual: sql`GREATEST(0, ${catalogoVariantes.stockActual} - ${r.cantidad})`,
              stockReservado: sql`GREATEST(0, ${catalogoVariantes.stockReservado} - ${r.cantidad})`,
              updatedAt: nowDate
            })
            .where(eq(catalogoVariantes.codigo, r.codigo));
          await tx
            .update(stockReservas)
            .set({ estado: 'CONFIRMADA', updatedAt: nowDate })
            .where(eq(stockReservas.id, r.id));
        } else if (r.estado === 'LIBERADA') {
          const vr = vMap.get(r.codigo);
          const dispLibre = vr ? Math.max(0, vr.stockActual - vr.stockReservado) : 0;
          if (!vr || dispLibre < r.cantidad) {
            alertaStockTardio = true;
            faltantesTardios.push(
              `${r.codigo} (solicitó ${r.cantidad}, disponible libre ${dispLibre})`
            );
          }
          await tx
            .update(catalogoVariantes)
            .set({
              stockActual: sql`GREATEST(${catalogoVariantes.stockReservado}, ${catalogoVariantes.stockActual} - ${r.cantidad})`,
              updatedAt: nowDate
            })
            .where(eq(catalogoVariantes.codigo, r.codigo));
          await tx
            .update(stockReservas)
            .set({ estado: 'CONFIRMADA', updatedAt: nowDate })
            .where(eq(stockReservas.id, r.id));
        }
      }
    }

    await tx
      .update(pedidos)
      .set({
        medioPago: actualizado.medioPago,
        montoAbonado: toNumericStr(actualizado.montoAbonado),
        montoAbonadoDirecto: toNumericStr(actualizado.montoAbonadoDirecto ?? 0),
        saldoPendiente: toNumericStr(actualizado.saldoPendiente),
        deudaSinRespaldo: toNumericStr(actualizado.deudaSinRespaldo),
        estadoPago: actualizado.estadoPago,
        ...(alertaStockTardio
          ? {
              incidenciaDeposito: `Pago tardío tras vencer reserva — verificar stock en: ${faltantesTardios.join(', ')}`,
              incidenciaAt: nowDate,
              incidenciaPor: params.proveedor
            }
          : {}),
        version: actualizado.version,
        updatedAt: nowDate
      })
      .where(eq(pedidos.id, pr.id));

    await tx.insert(pedidoHistorial).values({
      pedidoId: pr.id,
      usuarioId: null,
      usuarioNombre: params.proveedor,
      rol: 'Administración',
      accion: `Pago online acreditado (${pagoRow.metodo} · tramo ${pagoRow.tramoNumero}/${pagoRow.tramosTotales} · ${formatARS(montoPago)})`
    });

    if (alertaStockTardio) {
      await tx.insert(pedidoHistorial).values({
        pedidoId: pr.id,
        usuarioId: null,
        usuarioNombre: params.proveedor,
        rol: 'Administración',
        accion: `Pago tardío acreditado con faltante físico: ${faltantesTardios.join(', ')}`
      });
    }

    return {
      idempotentReplay: false,
      pedidoId: pr.id,
      numeroPedido: actualizado.numeroPedido,
      clienteId: pr.clienteId ?? null,
      pagoId: pagoRow.id,
      montoAcreditado: montoPago,
      estadoPago: actualizado.estadoPago,
      montoAbonado: actualizado.montoAbonado,
      saldoPendiente: actualizado.saldoPendiente,
      alertaStockTardio
    };
  });

  if (!txRes.idempotentReplay) {
    revalidateCatalogoSafely();
    if (txRes.clienteId) {
      const cli = await obtenerClientePorIdInternalDal(txRes.clienteId);
      if (cli) {
        void notificarPagoAprobadoEmail({
          email: cli.email,
          nombreFantasia: cli.nombreFantasia,
          numeroPedido: txRes.numeroPedido,
          montoAcreditado: txRes.montoAcreditado,
          saldoPendiente: txRes.saldoPendiente
        });
      }
    }
  }

  return {
    ok: true,
    idempotentReplay: txRes.idempotentReplay,
    pedidoId: txRes.pedidoId,
    pagoId: txRes.pagoId,
    estadoPago: txRes.estadoPago,
    montoAbonado: txRes.montoAbonado,
    saldoPendiente: txRes.saldoPendiente,
    alertaStockTardio: txRes.alertaStockTardio
  };
};
