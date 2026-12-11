import { CUENTAS_DESTINO_PAGO, fromCents, resumirChequesPedido, toCents } from './finanzas';
import {
  diferenciaDiasCalendarioISO,
  getTodayARISO
} from './tiempo-ar';
import type {
  ChequePedido,
  CuentaDestinoPago,
  MedioPagoLedger,
  PagoPedido,
  Pedido
} from './types';

export type BucketAgingDeuda = '0_30' | '31_60' | '61_90' | 'MAS_90';

export interface AgingResumen {
  d0a30: number;
  d31a60: number;
  d61a90: number;
  mas90: number;
  totalSinCubrir: number;
}

export interface CuentaCorrienteCliente {
  clave: string;
  nombreVisible: string;
  clienteId: string | null;
  whatsapp: string;
  vendedores: string[];
  cantidadPedidos: number;
  cantidadPedidosAbiertos: number;
  totalFacturado: number;
  totalCobrado: number;
  totalEnChequesPendientes: number;
  totalEnChequesPorRecibir: number;
  totalSaldoPendiente: number;
  totalSinCubrir: number;
  cantidadChequesAlCobro: number;
  cantidadChequesRechazados: number;
  diasDeudaMasAntigua: number;
  aging: AgingResumen;
  ultimaFechaPedido: string;
  ultimaFechaPago: string | null;
  pedidos: Pedido[];
  pedidosImputables: Pedido[];
}

export interface ResumenGlobalCuentasCorrientes {
  cantidadClientesTotal: number;
  cantidadClientesConDeuda: number;
  cantidadClientesConCheques: number;
  totalFacturado: number;
  totalCobrado: number;
  totalEnChequesPendientes: number;
  totalSaldoPendiente: number;
  totalSinCubrir: number;
  agingGlobal: AgingResumen;
  cuentas: CuentaCorrienteCliente[];
}

export interface AsignacionFifoItem {
  pedidoId: string;
  numeroPedido: string;
  fechaPedido: string;
  expectedVersion: number;
  deudaAntes: number;
  monto: number;
  deudaDespues: number;
  quedaSaldado: boolean;
}

export interface ResultadoDistribucionFifo {
  montoSolicitado: number;
  asignaciones: AsignacionFifoItem[];
  totalAsignado: number;
  remanenteSinAsignar: number;
}

export type BucketChequeGlobal =
  | 'AL_COBRO'
  | 'PROX_7D'
  | 'PROX_30D'
  | 'MAS_30D'
  | 'POR_RECIBIR'
  | 'ACREDITADO'
  | 'RECHAZADO';

export interface ItemCarteraCheque {
  cheque: ChequePedido;
  pedidoId: string;
  numeroPedido: string;
  pedidoVersion: number;
  cliente: string;
  whatsapp: string;
  diasParaVencimiento: number;
  bucket: BucketChequeGlobal;
}

export interface ProyeccionMensualCheques {
  mesClave: string;
  mesLabel: string;
  cantidad: number;
  monto: number;
}

export interface CarteraGlobalCheques {
  items: ItemCarteraCheque[];
  totales: {
    alCobro: { cantidad: number; monto: number };
    prox7d: { cantidad: number; monto: number };
    prox30d: { cantidad: number; monto: number };
    mas30d: { cantidad: number; monto: number };
    porRecibir: { cantidad: number; monto: number };
    acreditados: { cantidad: number; monto: number };
    rechazados: { cantidad: number; monto: number };
    totalPendienteCartera: { cantidad: number; monto: number };
  };
  proyeccionMensual: ProyeccionMensualCheques[];
}

export interface MovimientoLibroCaja {
  pago: PagoPedido;
  pedidoId: string;
  numeroPedido: string;
  cliente: string;
  vendedor: string;
}

export interface FiltrosLibroCaja {
  cuentaDestino?: CuentaDestinoPago | 'TODAS';
  medio?: MedioPagoLedger | 'TODOS';
  desdeISO?: string;
  hastaISO?: string;
  incluirAnulados?: boolean;
  busqueda?: string;
}

export interface ResumenLibroCaja {
  movimientos: MovimientoLibroCaja[];
  totalAcreditadoFiltrado: number;
  cantidadAcreditadosFiltrados: number;
  cantidadAnuladosVisibles: number;
  totalesPorCuenta: Record<CuentaDestinoPago, { cantidad: number; monto: number }>;
  totalesPorMedio: Record<MedioPagoLedger, { cantidad: number; monto: number }>;
}

const MESES_CORTOS_ES: ReadonlyArray<string> = [
  'Ene',
  'Feb',
  'Mar',
  'Abr',
  'May',
  'Jun',
  'Jul',
  'Ago',
  'Sep',
  'Oct',
  'Nov',
  'Dic'
];

const MEDIOS_LEDGER_TODOS: ReadonlyArray<MedioPagoLedger> = [
  'TRANSFERENCIA',
  'EFECTIVO',
  'QR_MODO',
  'TARJETA',
  'RETENCION_NC'
];

const parseNumeroPedidoNum = (numeroPedido: string): number => {
  const digits = numeroPedido.replace(/\D+/g, '');
  const n = digits ? parseInt(digits, 10) : Number.NaN;
  return Number.isFinite(n) ? n : 0;
};

const comparePedidosDesc = (a: Pedido, b: Pedido): number => {
  const f = b.fechaPedido.localeCompare(a.fechaPedido);
  if (f !== 0) return f;
  const nb = parseNumeroPedidoNum(b.numeroPedido);
  const na = parseNumeroPedidoNum(a.numeroPedido);
  if (nb !== na) return nb - na;
  const strCmp = b.numeroPedido.localeCompare(a.numeroPedido);
  if (strCmp !== 0) return strCmp;
  return b.id.localeCompare(a.id);
};

const comparePedidosFifoAsc = (a: Pedido, b: Pedido): number => {
  const f = a.fechaPedido.localeCompare(b.fechaPedido);
  if (f !== 0) return f;
  const na = parseNumeroPedidoNum(a.numeroPedido);
  const nb = parseNumeroPedidoNum(b.numeroPedido);
  if (na !== nb) return na - nb;
  const strCmp = a.numeroPedido.localeCompare(b.numeroPedido);
  if (strCmp !== 0) return strCmp;
  return a.id.localeCompare(b.id);
};

/**
 * Normaliza el nombre de un cliente para unificar variantes tipográficas
 * (mayúsculas, tildes, espacios múltiples y puntuación final).
 */
export const normalizarClaveCliente = (nombre: string): string =>
  nombre
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .replace(/[.,;:!?-]+$/g, '')
    .trim();

export const consolidarCuentasCorrientes = (
  pedidos: ReadonlyArray<Pedido>,
  hoyISO: string = getTodayARISO()
): ResumenGlobalCuentasCorrientes => {
  const activos = pedidos.filter((p) => !p.deletedAt);

  // Paso 1: mapear nombres normalizados vistos en pedidos vinculados a clienteId
  const nombreNormToIdKey = new Map<string, string>();
  for (const p of activos) {
    const cliId = typeof p.clienteId === 'string' ? p.clienteId.trim() : '';
    if (!cliId) continue;
    const norm = normalizarClaveCliente(p.cliente);
    if (norm && !nombreNormToIdKey.has(norm)) {
      nombreNormToIdKey.set(norm, `id:${cliId}`);
    }
  }

  interface AcumuladorCuenta {
    clave: string;
    clienteId: string | null;
    nombreVisible: string;
    nombreConClienteId: boolean;
    whatsapp: string;
    ultimaFechaWhatsapp: string;
    vendedores: Set<string>;
    pedidos: Pedido[];
    cantidadPedidosAbiertos: number;
    totalFacturadoCents: number;
    totalCobradoCents: number;
    totalEnChequesPendientesCents: number;
    totalEnChequesPorRecibirCents: number;
    totalSaldoPendienteCents: number;
    totalSinCubrirCents: number;
    d0a30Cents: number;
    d31a60Cents: number;
    d61a90Cents: number;
    mas90Cents: number;
    cantidadChequesAlCobro: number;
    cantidadChequesRechazados: number;
    diasDeudaMasAntigua: number;
    ultimaFechaPedido: string;
    ultimaFechaPago: string | null;
  }

  const porClave = new Map<string, AcumuladorCuenta>();

  // Paso 2: consolidar unificando Excel/ERP y Tienda Web sin duplicados ni huérfanos
  for (const p of activos) {
    const cliId = typeof p.clienteId === 'string' && p.clienteId.trim() ? p.clienteId.trim() : null;
    const norm = normalizarClaveCliente(p.cliente);
    const clave = cliId
      ? `id:${cliId}`
      : (norm ? nombreNormToIdKey.get(norm) : undefined) ?? `name:${norm || 'sin-cliente'}`;

    let acc = porClave.get(clave);
    if (!acc) {
      acc = {
        clave,
        clienteId: cliId,
        nombreVisible: p.cliente.trim() || 'Cliente sin nombre',
        nombreConClienteId: Boolean(cliId),
        whatsapp: '',
        ultimaFechaWhatsapp: '',
        vendedores: new Set<string>(),
        pedidos: [],
        cantidadPedidosAbiertos: 0,
        totalFacturadoCents: 0,
        totalCobradoCents: 0,
        totalEnChequesPendientesCents: 0,
        totalEnChequesPorRecibirCents: 0,
        totalSaldoPendienteCents: 0,
        totalSinCubrirCents: 0,
        d0a30Cents: 0,
        d31a60Cents: 0,
        d61a90Cents: 0,
        mas90Cents: 0,
        cantidadChequesAlCobro: 0,
        cantidadChequesRechazados: 0,
        diasDeudaMasAntigua: 0,
        ultimaFechaPedido: p.fechaPedido,
        ultimaFechaPago: null
      };
      porClave.set(clave, acc);
    }

    if (cliId && !acc.clienteId) {
      acc.clienteId = cliId;
    }
    const cleanName = p.cliente.trim();
    if (cleanName && (!acc.nombreConClienteId && cliId ? true : p.fechaPedido > acc.ultimaFechaPedido)) {
      acc.nombreVisible = cleanName;
      if (cliId) acc.nombreConClienteId = true;
    }

    const cleanWa = p.whatsapp.trim();
    if (cleanWa && (!acc.whatsapp || p.fechaPedido >= acc.ultimaFechaWhatsapp)) {
      acc.whatsapp = cleanWa;
      acc.ultimaFechaWhatsapp = p.fechaPedido;
    }

    const cleanVend = p.vendedor.trim();
    if (cleanVend) acc.vendedores.add(cleanVend);

    if (p.fechaPedido > acc.ultimaFechaPedido) {
      acc.ultimaFechaPedido = p.fechaPedido;
    }

    for (const pg of p.pagos ?? []) {
      if (pg.estado === 'ACREDITADO' && pg.fechaPago) {
        if (!acc.ultimaFechaPago || pg.fechaPago > acc.ultimaFechaPago) {
          acc.ultimaFechaPago = pg.fechaPago;
        }
      }
    }

    const facturadoCents = Math.max(0, toCents(p.totalFacturado));
    const cobradoCents = Math.max(0, toCents(p.montoAbonado));
    const chequesPendCents = Math.max(0, toCents(p.montoCheque));
    const saldoPendCents = Math.max(0, toCents(p.saldoPendiente));
    const sinCubrirCents = Math.max(0, toCents(p.deudaSinRespaldo));

    acc.totalFacturadoCents += facturadoCents;
    acc.totalCobradoCents += cobradoCents;
    acc.totalEnChequesPendientesCents += chequesPendCents;
    acc.totalSaldoPendienteCents += saldoPendCents;
    acc.totalSinCubrirCents += sinCubrirCents;

    if (saldoPendCents > 0 || sinCubrirCents > 0) {
      acc.cantidadPedidosAbiertos += 1;
    }

    if (Array.isArray(p.cheques) && p.cheques.length > 0) {
      const resCh = resumirChequesPedido(p.cheques, hoyISO);
      acc.totalEnChequesPorRecibirCents += Math.max(0, toCents(resCh.montoPorRecibir));
      acc.cantidadChequesAlCobro += resCh.cantidadAlCobro;
      acc.cantidadChequesRechazados += resCh.cantidadRechazados;
    } else if (p.medioPago === 'Cheque' && !p.chequeAcreditado && chequesPendCents > 0 && p.fechaAcreditacionCheque) {
      if (p.fechaAcreditacionCheque <= hoyISO) {
        acc.cantidadChequesAlCobro += 1;
      }
    }

    // AR Aging estricto sobre deuda sin cubrir en calendario Buenos Aires
    if (sinCubrirCents > 0) {
      const diff = diferenciaDiasCalendarioISO(hoyISO, p.fechaPedido);
      const dias = diff !== null ? Math.max(0, diff) : 0;
      if (dias <= 30) {
        acc.d0a30Cents += sinCubrirCents;
      } else if (dias <= 60) {
        acc.d31a60Cents += sinCubrirCents;
      } else if (dias <= 90) {
        acc.d61a90Cents += sinCubrirCents;
      } else {
        acc.mas90Cents += sinCubrirCents;
      }
      if (dias > acc.diasDeudaMasAntigua) {
        acc.diasDeudaMasAntigua = dias;
      }
    }

    acc.pedidos.push(p);
  }

  let globalFacturadoCents = 0;
  let globalCobradoCents = 0;
  let globalChequesPendCents = 0;
  let globalSaldoPendCents = 0;
  let globalSinCubrirCents = 0;
  let globalD0a30Cents = 0;
  let globalD31a60Cents = 0;
  let globalD61a90Cents = 0;
  let globalMas90Cents = 0;
  let cantidadClientesConDeuda = 0;
  let cantidadClientesConCheques = 0;

  const cuentas: CuentaCorrienteCliente[] = [];

  for (const acc of porClave.values()) {
    const pedidosDesc = [...acc.pedidos].sort(comparePedidosDesc);
    const pedidosImputables = acc.pedidos
      .filter((p) => toCents(p.deudaSinRespaldo) > 0)
      .sort(comparePedidosFifoAsc);

    if (acc.totalSinCubrirCents > 0) cantidadClientesConDeuda += 1;
    if (acc.totalEnChequesPendientesCents > 0 || acc.totalEnChequesPorRecibirCents > 0) {
      cantidadClientesConCheques += 1;
    }

    globalFacturadoCents += acc.totalFacturadoCents;
    globalCobradoCents += acc.totalCobradoCents;
    globalChequesPendCents += acc.totalEnChequesPendientesCents;
    globalSaldoPendCents += acc.totalSaldoPendienteCents;
    globalSinCubrirCents += acc.totalSinCubrirCents;
    globalD0a30Cents += acc.d0a30Cents;
    globalD31a60Cents += acc.d31a60Cents;
    globalD61a90Cents += acc.d61a90Cents;
    globalMas90Cents += acc.mas90Cents;

    cuentas.push({
      clave: acc.clave,
      nombreVisible: acc.nombreVisible,
      clienteId: acc.clienteId,
      whatsapp: acc.whatsapp,
      vendedores: Array.from(acc.vendedores),
      cantidadPedidos: pedidosDesc.length,
      cantidadPedidosAbiertos: acc.cantidadPedidosAbiertos,
      totalFacturado: fromCents(acc.totalFacturadoCents),
      totalCobrado: fromCents(acc.totalCobradoCents),
      totalEnChequesPendientes: fromCents(acc.totalEnChequesPendientesCents),
      totalEnChequesPorRecibir: fromCents(acc.totalEnChequesPorRecibirCents),
      totalSaldoPendiente: fromCents(acc.totalSaldoPendienteCents),
      totalSinCubrir: fromCents(acc.totalSinCubrirCents),
      cantidadChequesAlCobro: acc.cantidadChequesAlCobro,
      cantidadChequesRechazados: acc.cantidadChequesRechazados,
      diasDeudaMasAntigua: acc.diasDeudaMasAntigua,
      aging: {
        d0a30: fromCents(acc.d0a30Cents),
        d31a60: fromCents(acc.d31a60Cents),
        d61a90: fromCents(acc.d61a90Cents),
        mas90: fromCents(acc.mas90Cents),
        totalSinCubrir: fromCents(acc.totalSinCubrirCents)
      },
      ultimaFechaPedido: acc.ultimaFechaPedido,
      ultimaFechaPago: acc.ultimaFechaPago,
      pedidos: pedidosDesc,
      pedidosImputables
    });
  }

  cuentas.sort((a, b) => {
    const aDeuda = toCents(a.totalSinCubrir);
    const bDeuda = toCents(b.totalSinCubrir);
    const aTier = aDeuda > 0 ? 0 : toCents(a.totalEnChequesPendientes) > 0 ? 1 : 2;
    const bTier = bDeuda > 0 ? 0 : toCents(b.totalEnChequesPendientes) > 0 ? 1 : 2;
    if (aTier !== bTier) return aTier - bTier;
    if (aTier === 0 && bDeuda !== aDeuda) return bDeuda - aDeuda;
    if (aTier === 1) {
      const diffCh = toCents(b.totalEnChequesPendientes) - toCents(a.totalEnChequesPendientes);
      if (diffCh !== 0) return diffCh;
    }
    const diffFact = toCents(b.totalFacturado) - toCents(a.totalFacturado);
    if (diffFact !== 0) return diffFact;
    return a.nombreVisible.localeCompare(b.nombreVisible, 'es-AR');
  });

  return {
    cantidadClientesTotal: cuentas.length,
    cantidadClientesConDeuda,
    cantidadClientesConCheques,
    totalFacturado: fromCents(globalFacturadoCents),
    totalCobrado: fromCents(globalCobradoCents),
    totalEnChequesPendientes: fromCents(globalChequesPendCents),
    totalSaldoPendiente: fromCents(globalSaldoPendCents),
    totalSinCubrir: fromCents(globalSinCubrirCents),
    agingGlobal: {
      d0a30: fromCents(globalD0a30Cents),
      d31a60: fromCents(globalD31a60Cents),
      d61a90: fromCents(globalD61a90Cents),
      mas90: fromCents(globalMas90Cents),
      totalSinCubrir: fromCents(globalSinCubrirCents)
    },
    cuentas
  };
};

/**
 * Distribuye un cobro en lote estrictamente por antigüedad FIFO (fechaPedido ASC, #pedido ASC)
 * respetando centavos enteros y nunca excediendo deudaSinRespaldo de ningún pedido.
 */
export const calcularDistribucionFifo = (
  pedidosCandidatos: ReadonlyArray<Pedido>,
  montoTotal: number
): ResultadoDistribucionFifo => {
  const solicitadoCents = Math.max(0, toCents(montoTotal));
  const ordenados = pedidosCandidatos
    .filter((p) => !p.deletedAt && toCents(p.deudaSinRespaldo) > 0)
    .sort(comparePedidosFifoAsc);

  const asignaciones: AsignacionFifoItem[] = [];
  let restanteCents = solicitadoCents;
  let asignadoTotalCents = 0;

  for (const p of ordenados) {
    if (restanteCents <= 0) break;
    const deudaCents = toCents(p.deudaSinRespaldo);
    const aplicadoCents = Math.min(restanteCents, deudaCents);
    if (aplicadoCents <= 0) continue;
    const deudaDespuesCents = deudaCents - aplicadoCents;

    asignaciones.push({
      pedidoId: p.id,
      numeroPedido: p.numeroPedido,
      fechaPedido: p.fechaPedido,
      expectedVersion: p.version,
      deudaAntes: fromCents(deudaCents),
      monto: fromCents(aplicadoCents),
      deudaDespues: fromCents(deudaDespuesCents),
      quedaSaldado: deudaDespuesCents === 0 && toCents(p.montoCheque) === 0
    });

    restanteCents -= aplicadoCents;
    asignadoTotalCents += aplicadoCents;
  }

  return {
    montoSolicitado: fromCents(solicitadoCents),
    asignaciones,
    totalAsignado: fromCents(asignadoTotalCents),
    remanenteSinAsignar: fromCents(restanteCents)
  };
};

export interface ResultadoValidacionManual {
  ok: boolean;
  totalAsignado: number;
  asignacionesValidas: Array<{ pedidoId: string; expectedVersion: number; monto: number }>;
  erroresPorPedidoId: Record<string, string>;
  errorGeneral?: string;
}

export const validarAsignacionesManuales = (
  pedidosPorId: ReadonlyMap<string, Pedido>,
  asignaciones: ReadonlyArray<{ pedidoId: string; monto: number }>
): ResultadoValidacionManual => {
  const erroresPorPedidoId: Record<string, string> = {};
  const vistas = new Set<string>();
  const validas: Array<{ pedidoId: string; expectedVersion: number; monto: number }> = [];
  let totalCents = 0;

  for (const item of asignaciones) {
    if (vistas.has(item.pedidoId)) {
      erroresPorPedidoId[item.pedidoId] = 'Pedido duplicado en el lote.';
      continue;
    }
    vistas.add(item.pedidoId);

    const ped = pedidosPorId.get(item.pedidoId);
    if (!ped) {
      erroresPorPedidoId[item.pedidoId] = 'Pedido no encontrado.';
      continue;
    }

    if (!Number.isFinite(item.monto) || item.monto < 0) {
      erroresPorPedidoId[item.pedidoId] = 'El importe no puede ser negativo.';
      continue;
    }

    const montoCents = toCents(item.monto);
    if (montoCents === 0) continue;

    const deudaCents = toCents(ped.deudaSinRespaldo);
    if (montoCents > deudaCents) {
      erroresPorPedidoId[item.pedidoId] = 'Supera el saldo sin cubrir del pedido.';
      continue;
    }

    totalCents += montoCents;
    validas.push({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      monto: fromCents(montoCents)
    });
  }

  const hayErroresPorFila = Object.keys(erroresPorPedidoId).length > 0;
  let errorGeneral: string | undefined;
  if (!hayErroresPorFila && validas.length === 0) {
    errorGeneral = 'Ingresá al menos un monto mayor a $0 para imputar.';
  } else if (validas.length > 30) {
    errorGeneral = 'Máximo 30 pedidos por lote de imputación.';
  }

  return {
    ok: !hayErroresPorFila && !errorGeneral && validas.length > 0,
    totalAsignado: fromCents(totalCents),
    asignacionesValidas: validas,
    erroresPorPedidoId,
    ...(errorGeneral ? { errorGeneral } : {})
  };
};

const BUCKET_PRIORITY: Record<BucketChequeGlobal, number> = {
  AL_COBRO: 0,
  PROX_7D: 1,
  PROX_30D: 2,
  MAS_30D: 3,
  POR_RECIBIR: 4,
  RECHAZADO: 5,
  ACREDITADO: 6
};

const formatMesLabelES = (mesClave: string): string => {
  const parts = mesClave.split('-');
  const anio = parts[0] ?? '';
  const mesNum = Number(parts[1] ?? '0');
  const mesNombre = MESES_CORTOS_ES[mesNum - 1] ?? mesClave;
  return anio ? `${mesNombre} ${anio}` : mesClave;
};

export const construirCarteraGlobalCheques = (
  pedidos: ReadonlyArray<Pedido>,
  hoyISO: string = getTodayARISO()
): CarteraGlobalCheques => {
  const items: ItemCarteraCheque[] = [];

  let alCobroCant = 0;
  let alCobroCents = 0;
  let prox7dCant = 0;
  let prox7dCents = 0;
  let prox30dCant = 0;
  let prox30dCents = 0;
  let mas30dCant = 0;
  let mas30dCents = 0;
  let porRecibirCant = 0;
  let porRecibirCents = 0;
  let acreditadosCant = 0;
  let acreditadosCents = 0;
  let rechazadosCant = 0;
  let rechazadosCents = 0;

  const proyeccionMap = new Map<string, { cantidad: number; montoCents: number }>();

  for (const p of pedidos) {
    if (p.deletedAt) continue;
    for (const cheque of p.cheques ?? []) {
      const montoCents = Math.max(0, toCents(cheque.monto));
      const diff = cheque.fechaAcreditacion
        ? diferenciaDiasCalendarioISO(cheque.fechaAcreditacion, hoyISO)
        : null;
      const diasParaVencimiento = diff ?? 0;

      let bucket: BucketChequeGlobal;
      if (cheque.estado === 'POR_RECIBIR') {
        bucket = 'POR_RECIBIR';
        porRecibirCant += 1;
        porRecibirCents += montoCents;
      } else if (cheque.estado === 'ACREDITADO') {
        bucket = 'ACREDITADO';
        acreditadosCant += 1;
        acreditadosCents += montoCents;
      } else if (cheque.estado === 'RECHAZADO') {
        bucket = 'RECHAZADO';
        rechazadosCant += 1;
        rechazadosCents += montoCents;
      } else {
        if (diasParaVencimiento <= 0) {
          bucket = 'AL_COBRO';
          alCobroCant += 1;
          alCobroCents += montoCents;
        } else if (diasParaVencimiento <= 7) {
          bucket = 'PROX_7D';
          prox7dCant += 1;
          prox7dCents += montoCents;
        } else if (diasParaVencimiento <= 30) {
          bucket = 'PROX_30D';
          prox30dCant += 1;
          prox30dCents += montoCents;
        } else {
          bucket = 'MAS_30D';
          mas30dCant += 1;
          mas30dCents += montoCents;
        }

        if (/^\d{4}-\d{2}/.test(cheque.fechaAcreditacion)) {
          const mesClave = cheque.fechaAcreditacion.slice(0, 7);
          const actual = proyeccionMap.get(mesClave) ?? { cantidad: 0, montoCents: 0 };
          actual.cantidad += 1;
          actual.montoCents += montoCents;
          proyeccionMap.set(mesClave, actual);
        }
      }

      items.push({
        cheque,
        pedidoId: p.id,
        numeroPedido: p.numeroPedido,
        pedidoVersion: p.version,
        cliente: p.cliente,
        whatsapp: p.whatsapp,
        diasParaVencimiento,
        bucket
      });
    }
  }

  items.sort((a, b) => {
    const pDiff = BUCKET_PRIORITY[a.bucket] - BUCKET_PRIORITY[b.bucket];
    if (pDiff !== 0) return pDiff;
    if (a.bucket === 'ACREDITADO') {
      const f = b.cheque.fechaAcreditacion.localeCompare(a.cheque.fechaAcreditacion);
      if (f !== 0) return f;
    } else {
      const f = a.cheque.fechaAcreditacion.localeCompare(b.cheque.fechaAcreditacion);
      if (f !== 0) return f;
    }
    const cDiff = toCents(b.cheque.monto) - toCents(a.cheque.monto);
    if (cDiff !== 0) return cDiff;
    return a.cheque.id.localeCompare(b.cheque.id);
  });

  const proyeccionMensual: ProyeccionMensualCheques[] = Array.from(proyeccionMap.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([mesClave, val]) => ({
      mesClave,
      mesLabel: formatMesLabelES(mesClave),
      cantidad: val.cantidad,
      monto: fromCents(val.montoCents)
    }));

  const totalPendCant = alCobroCant + prox7dCant + prox30dCant + mas30dCant;
  const totalPendCents = alCobroCents + prox7dCents + prox30dCents + mas30dCents;

  return {
    items,
    totales: {
      alCobro: { cantidad: alCobroCant, monto: fromCents(alCobroCents) },
      prox7d: { cantidad: prox7dCant, monto: fromCents(prox7dCents) },
      prox30d: { cantidad: prox30dCant, monto: fromCents(prox30dCents) },
      mas30d: { cantidad: mas30dCant, monto: fromCents(mas30dCents) },
      porRecibir: { cantidad: porRecibirCant, monto: fromCents(porRecibirCents) },
      acreditados: { cantidad: acreditadosCant, monto: fromCents(acreditadosCents) },
      rechazados: { cantidad: rechazadosCant, monto: fromCents(rechazadosCents) },
      totalPendienteCartera: { cantidad: totalPendCant, monto: fromCents(totalPendCents) }
    },
    proyeccionMensual
  };
};

export const construirLibroCaja = (
  pedidos: ReadonlyArray<Pedido>,
  filtros: FiltrosLibroCaja = {}
): ResumenLibroCaja => {
  const cuentaFiltro = filtros.cuentaDestino && filtros.cuentaDestino !== 'TODAS' ? filtros.cuentaDestino : null;
  const medioFiltro = filtros.medio && filtros.medio !== 'TODOS' ? filtros.medio : null;
  const desdeISO = filtros.desdeISO?.trim() || '';
  const hastaISO = filtros.hastaISO?.trim() || '';
  const incluirAnulados = Boolean(filtros.incluirAnulados);
  const qNorm = filtros.busqueda ? normalizarClaveCliente(filtros.busqueda) : '';

  const movimientos: MovimientoLibroCaja[] = [];
  const cuentaStats: Record<CuentaDestinoPago, { cantidad: number; cents: number }> = {
    Santander: { cantidad: 0, cents: 0 },
    Supervielle: { cantidad: 0, cents: 0 },
    'Caja Belgrano': { cantidad: 0, cents: 0 },
    Otra: { cantidad: 0, cents: 0 }
  };
  const medioStats: Record<MedioPagoLedger, { cantidad: number; cents: number }> = {
    TRANSFERENCIA: { cantidad: 0, cents: 0 },
    EFECTIVO: { cantidad: 0, cents: 0 },
    QR_MODO: { cantidad: 0, cents: 0 },
    TARJETA: { cantidad: 0, cents: 0 },
    RETENCION_NC: { cantidad: 0, cents: 0 }
  };

  let totalAcreditadoCents = 0;
  let cantidadAcreditadosFiltrados = 0;
  let cantidadAnuladosVisibles = 0;

  for (const p of pedidos) {
    if (p.deletedAt) continue;
    for (const pago of p.pagos ?? []) {
      if (!incluirAnulados && pago.estado === 'ANULADO') continue;
      if (cuentaFiltro && pago.cuentaDestino !== cuentaFiltro) continue;
      if (medioFiltro && pago.medio !== medioFiltro) continue;
      if (desdeISO && pago.fechaPago < desdeISO) continue;
      if (hastaISO && pago.fechaPago > hastaISO) continue;

      if (qNorm) {
        const haystack = normalizarClaveCliente(
          `${p.cliente} #${p.numeroPedido} ${p.numeroPedido} ${pago.referencia} ${pago.observaciones} ${pago.cuentaDestino}`
        );
        if (!haystack.includes(qNorm)) continue;
      }

      movimientos.push({
        pago,
        pedidoId: p.id,
        numeroPedido: p.numeroPedido,
        cliente: p.cliente,
        vendedor: p.vendedor
      });

      if (pago.estado === 'ACREDITADO') {
        const montoCents = Math.max(0, toCents(pago.monto));
        totalAcreditadoCents += montoCents;
        cantidadAcreditadosFiltrados += 1;

        const cuentaKey: CuentaDestinoPago = CUENTAS_DESTINO_PAGO.includes(pago.cuentaDestino)
          ? pago.cuentaDestino
          : 'Otra';
        cuentaStats[cuentaKey].cantidad += 1;
        cuentaStats[cuentaKey].cents += montoCents;

        const medioKey: MedioPagoLedger = MEDIOS_LEDGER_TODOS.includes(pago.medio)
          ? pago.medio
          : 'TRANSFERENCIA';
        medioStats[medioKey].cantidad += 1;
        medioStats[medioKey].cents += montoCents;
      } else {
        cantidadAnuladosVisibles += 1;
      }
    }
  }

  movimientos.sort((a, b) => {
    const f = b.pago.fechaPago.localeCompare(a.pago.fechaPago);
    if (f !== 0) return f;
    const c = (b.pago.createdAt ?? '').localeCompare(a.pago.createdAt ?? '');
    if (c !== 0) return c;
    return b.pago.id.localeCompare(a.pago.id);
  });

  return {
    movimientos,
    totalAcreditadoFiltrado: fromCents(totalAcreditadoCents),
    cantidadAcreditadosFiltrados,
    cantidadAnuladosVisibles,
    totalesPorCuenta: {
      Santander: { cantidad: cuentaStats.Santander.cantidad, monto: fromCents(cuentaStats.Santander.cents) },
      Supervielle: {
        cantidad: cuentaStats.Supervielle.cantidad,
        monto: fromCents(cuentaStats.Supervielle.cents)
      },
      'Caja Belgrano': {
        cantidad: cuentaStats['Caja Belgrano'].cantidad,
        monto: fromCents(cuentaStats['Caja Belgrano'].cents)
      },
      Otra: { cantidad: cuentaStats.Otra.cantidad, monto: fromCents(cuentaStats.Otra.cents) }
    },
    totalesPorMedio: {
      TRANSFERENCIA: {
        cantidad: medioStats.TRANSFERENCIA.cantidad,
        monto: fromCents(medioStats.TRANSFERENCIA.cents)
      },
      EFECTIVO: { cantidad: medioStats.EFECTIVO.cantidad, monto: fromCents(medioStats.EFECTIVO.cents) },
      QR_MODO: { cantidad: medioStats.QR_MODO.cantidad, monto: fromCents(medioStats.QR_MODO.cents) },
      TARJETA: { cantidad: medioStats.TARJETA.cantidad, monto: fromCents(medioStats.TARJETA.cents) },
      RETENCION_NC: {
        cantidad: medioStats.RETENCION_NC.cantidad,
        monto: fromCents(medioStats.RETENCION_NC.cents)
      }
    }
  };
};
