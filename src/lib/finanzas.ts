import {
  diferenciaDiasCalendarioISO,
  formatDateTimeAR,
  formatShortDateAR,
  getTodayARISO,
  sumarDiasISO
} from './tiempo-ar';
import type {
  AlertaCheque,
  ChequeDeclaradoInput,
  ChequeInput,
  ChequePedido,
  CuentaDestinoPago,
  EstadoArmado,
  EstadoPago,
  LineaPedido,
  MedioPago,
  MedioPagoLedger,
  PagoPedido,
  Pedido,
  PedidoBase,
  ResumenChequesPedido,
  ResumenFinanciero,
  TipoCheque
} from './types';

/** Convierte un monto en pesos a centavos enteros exactos (cero aritmética float acumulativa). */
export const toCents = (pesos: number): number => {
  if (!Number.isFinite(pesos)) return 0;
  return Math.round((pesos + Math.sign(pesos) * 1e-8) * 100);
};

/** Convierte centavos enteros a pesos con 2 decimales exactos. */
export const fromCents = (cents: number): number => {
  if (!Number.isFinite(cents)) return 0;
  return Math.trunc(Math.round(cents)) / 100;
};

/** Redondeo financiero a 2 decimales pasando por centavos enteros. */
export const round2 = (val: number): number => fromCents(toCents(val));

/** Aplica un porcentaje entero/decimal en centésimas sobre centavos enteros con redondeo half-up. */
export const multiplyPercentCents = (cents: number, ratePercent: number): number => {
  if (!Number.isFinite(cents) || !Number.isFinite(ratePercent)) return 0;
  const scaled = Math.abs(cents) * Math.abs(ratePercent);
  const rounded = Math.floor((scaled + 50) / 100);
  return (cents < 0 ? -1 : 1) * rounded;
};

export const getTodayISO = (): string => getTodayARISO();

export const addDaysISO = (isoDate: string, days: number): string =>
  sumarDiasISO(isoDate, days);

export const formatShortDate = (isoDate: string): string =>
  formatShortDateAR(isoDate);

export const formatNowDateTime = (): string => formatDateTimeAR();

export const sortLineasDeterministico = <T extends LineaPedido>(
  lineas: ReadonlyArray<T>
): T[] => {
  if (lineas.length <= 1) return [...lineas];
  return lineas
    .map((linea, idx) => ({ linea, idx }))
    .sort((a, b) => {
      const aHas = typeof a.linea.orden === 'number' && Number.isFinite(a.linea.orden);
      const bHas = typeof b.linea.orden === 'number' && Number.isFinite(b.linea.orden);
      if (aHas && bHas) {
        const diff = (a.linea.orden as number) - (b.linea.orden as number);
        if (diff !== 0) return diff;
        const idCmp = a.linea.idLinea.localeCompare(b.linea.idLinea);
        if (idCmp !== 0) return idCmp;
        return a.idx - b.idx;
      }
      if (aHas && !bHas) return -1;
      if (!aHas && bHas) return 1;
      return a.idx - b.idx;
    })
    .map((entry) => entry.linea);
};

export const formatARS = (val: number): string =>
  new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  }).format(round2(val));

export const formatARSCompacto = (val: number): string => {
  const r = round2(val);
  const sinCentavos = Math.abs(r - Math.round(r)) < 0.005;
  return new Intl.NumberFormat('es-AR', {
    style: 'currency',
    currency: 'ARS',
    minimumFractionDigits: sinCentavos ? 0 : 2,
    maximumFractionDigits: sinCentavos ? 0 : 2
  }).format(r);
};

export const CUENTAS_DESTINO_PAGO: ReadonlyArray<CuentaDestinoPago> = [
  'Santander',
  'Supervielle',
  'Caja Belgrano',
  'Otra'
];

export const MEDIOS_PAGO_LEDGER_LABELS: Record<MedioPagoLedger, string> = {
  TRANSFERENCIA: 'Transferencia',
  EFECTIVO: 'Efectivo',
  QR_MODO: 'QR / MODO',
  TARJETA: 'Tarjeta',
  RETENCION_NC: 'Retención / NC'
};

export const ordenarPagosPedido = (pagos: ReadonlyArray<PagoPedido>): PagoPedido[] =>
  [...pagos].sort((a, b) => {
    const rankA = a.estado === 'ACREDITADO' ? 0 : 1;
    const rankB = b.estado === 'ACREDITADO' ? 0 : 1;
    if (rankA !== rankB) return rankA - rankB;
    const f = b.fechaPago.localeCompare(a.fechaPago);
    if (f !== 0) return f;
    return (b.createdAt ?? '').localeCompare(a.createdAt ?? '');
  });

export const resumirCoberturaPedido = (
  pedido: Pick<Pedido, 'totalFacturado' | 'montoAbonado' | 'montoCheque' | 'saldoPendiente' | 'deudaSinRespaldo'>
): { pctCobrado: number; pctCheques: number; pctSinCubrir: number } => {
  const totalCents = Math.max(0, toCents(pedido.totalFacturado));
  if (totalCents <= 0) {
    return { pctCobrado: 0, pctCheques: 0, pctSinCubrir: 0 };
  }
  const cobradoCents = Math.min(totalCents, Math.max(0, toCents(pedido.montoAbonado)));
  const chequesCents = Math.min(
    Math.max(0, totalCents - cobradoCents),
    Math.max(0, toCents(pedido.montoCheque))
  );
  const pctCobrado = round2((cobradoCents / totalCents) * 100);
  const pctCheques = round2(Math.min(100 - pctCobrado, (chequesCents / totalCents) * 100));
  const pctSinCubrir = round2(Math.max(0, 100 - pctCobrado - pctCheques));
  return { pctCobrado, pctCheques, pctSinCubrir };
};

export const ordenarChequesPedido = (cheques: ReadonlyArray<ChequePedido>): ChequePedido[] => {
  const rankEstado = (e: ChequePedido['estado']): number => {
    if (e === 'POR_RECIBIR') return 0;
    if (e === 'PENDIENTE') return 1;
    if (e === 'ACREDITADO') return 2;
    return 3;
  };
  return [...cheques].sort((a, b) => {
    const r = rankEstado(a.estado) - rankEstado(b.estado);
    if (r !== 0) return r;
    const f = a.fechaAcreditacion.localeCompare(b.fechaAcreditacion);
    if (f !== 0) return f;
    return a.fechaRecepcion.localeCompare(b.fechaRecepcion);
  });
};

export const diffDaysISO = (targetISO: string, baseISO: string): number | null =>
  diferenciaDiasCalendarioISO(targetISO, baseISO);

export const resumirChequesPedido = (
  cheques: ReadonlyArray<ChequePedido>,
  hoyISO: string = getTodayISO(),
  horasAlertaDemora: number = 48,
  nowMs: number = Date.now()
): ResumenChequesPedido => {
  const ordenados = ordenarChequesPedido(cheques);
  const porRecibir = ordenados.filter((c) => c.estado === 'POR_RECIBIR');
  const pendientes = ordenados.filter((c) => c.estado === 'PENDIENTE');
  const acreditados = ordenados.filter((c) => c.estado === 'ACREDITADO');
  const rechazados = ordenados.filter((c) => c.estado === 'RECHAZADO');
  const alCobro = pendientes.filter((c) => c.fechaAcreditacion <= hoyISO);

  const umbralDemoraMs = Math.max(1, horasAlertaDemora) * 3600 * 1000;
  const demoradosPorRecibir = porRecibir.filter((c) => {
    const ts = c.createdAt ? new Date(c.createdAt).getTime() : Number.NaN;
    return Number.isFinite(ts) && nowMs - ts >= umbralDemoraMs;
  });

  const montoPorRecibirCents = porRecibir.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);
  const montoPendienteCents = pendientes.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);
  const montoAcreditadoCents = acreditados.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);
  const montoAlCobroCents = alCobro.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);

  let proximaFecha = pendientes[0]?.fechaAcreditacion ?? porRecibir[0]?.fechaAcreditacion ?? '';
  if (!proximaFecha && acreditados.length > 0) {
    proximaFecha = acreditados[acreditados.length - 1]?.fechaAcreditacion ?? '';
  }

  const nextPendingDate = pendientes[0]?.fechaAcreditacion ?? '';
  const diasHastaProximoCobro = nextPendingDate ? diffDaysISO(nextPendingDate, hoyISO) : null;

  return {
    totalCheques: cheques.length,
    cantidadPorRecibir: porRecibir.length,
    cantidadDemoradosPorRecibir: demoradosPorRecibir.length,
    tieneChequesPorRecibir: porRecibir.length > 0,
    cantidadPendientes: pendientes.length,
    cantidadAcreditados: acreditados.length,
    cantidadRechazados: rechazados.length,
    cantidadAlCobro: alCobro.length,
    montoPorRecibir: fromCents(montoPorRecibirCents),
    montoPendiente: fromCents(montoPendienteCents),
    montoAcreditado: fromCents(montoAcreditadoCents),
    montoAlCobro: fromCents(montoAlCobroCents),
    proximaFechaAcreditacion: proximaFecha,
    diasHastaProximoCobro
  };
};

export interface ValidacionChequesTiendaResult {
  ok: boolean;
  error?: string;
  cheques?: Array<{
    monto: number;
    tipo: TipoCheque;
    numeroCheque: string;
    banco: string;
    emisor: string;
    fechaAcreditacion: string;
    observaciones: string;
  }>;
}

export const validarChequesDeclaradosTienda = (params: {
  cheques: ReadonlyArray<ChequeDeclaradoInput>;
  totalFacturado: number;
  plazoMaxDias: number;
  cantidadMax: number;
  hoyISO?: string;
}): ValidacionChequesTiendaResult => {
  const hoyISO = params.hoyISO ?? getTodayISO();
  const cantMax = Math.max(1, Math.min(12, Math.trunc(params.cantidadMax)));
  const plazoMax = Math.max(1, Math.min(180, Math.trunc(params.plazoMaxDias)));

  if (!Array.isArray(params.cheques) || params.cheques.length < 1 || params.cheques.length > cantMax) {
    return {
      ok: false,
      error: `Podés declarar entre 1 y ${cantMax} cheques para cubrir tu pedido.`
    };
  }

  const fechaMaxISO = addDaysISO(hoyISO, plazoMax);
  const totalEsperadoCents = toCents(params.totalFacturado);
  if (totalEsperadoCents <= 0) {
    return { ok: false, error: 'El total del pedido debe ser mayor a $0,00.' };
  }

  const normalizados: NonNullable<ValidacionChequesTiendaResult['cheques']> = [];
  let sumaCents = 0;

  for (let i = 0; i < params.cheques.length; i++) {
    const raw = params.cheques[i]!;
    const montoCents = toCents(raw.monto);
    if (!Number.isFinite(raw.monto) || montoCents <= 0) {
      return { ok: false, error: `El cheque ${i + 1} debe tener un importe mayor a $0,00.` };
    }
    if (raw.tipo !== 'FISICO' && raw.tipo !== 'ECHEQ') {
      return { ok: false, error: `El tipo del cheque ${i + 1} debe ser Físico o ECHEQ.` };
    }
    const fecha = (raw.fechaAcreditacion ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
      return { ok: false, error: `Indicá una fecha de vencimiento válida en el cheque ${i + 1}.` };
    }
    if (fecha < hoyISO) {
      return {
        ok: false,
        error: `La fecha del cheque ${i + 1} (${formatShortDate(fecha)}) no puede ser anterior a hoy.`
      };
    }
    if (fecha > fechaMaxISO) {
      return {
        ok: false,
        error: `El cheque ${i + 1} (${formatShortDate(fecha)}) excede el plazo máximo permitido de ${plazoMax} días (${formatShortDate(fechaMaxISO)}).`
      };
    }

    sumaCents += montoCents;
    normalizados.push({
      monto: fromCents(montoCents),
      tipo: raw.tipo,
      numeroCheque: (raw.numeroCheque ?? '').trim().slice(0, 60),
      banco: (raw.banco ?? '').trim().slice(0, 80),
      emisor: (raw.emisor ?? '').trim().slice(0, 120),
      fechaAcreditacion: fecha,
      observaciones: (raw.observaciones ?? '').trim().slice(0, 300)
    });
  }

  if (sumaCents !== totalEsperadoCents) {
    const diffCents = totalEsperadoCents - sumaCents;
    const msg =
      diffCents > 0
        ? `La suma de los cheques es menor al total del pedido: faltan ${formatARS(fromCents(diffCents))}.`
        : `La suma de los cheques excede el total del pedido por ${formatARS(fromCents(Math.abs(diffCents)))}.`;
    return { ok: false, error: msg };
  }

  return { ok: true, cheques: normalizados };
};

const formatSingleChequeSummary = (c: ChequePedido): string => {
  const partes = [
    c.banco.trim(),
    c.numeroCheque.trim() ? `#${c.numeroCheque.trim()}` : '',
    c.observaciones.trim()
  ].filter(Boolean);
  if (partes.length > 0) return partes.join(' · ');
  return c.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque';
};

export interface GenerarChequesDivididosParams {
  montoTotal: number;
  cantidad: number;
  fechaPrimeraAcreditacion: string;
  intervaloDias: number;
  fechaRecepcion?: string;
  tipo?: TipoCheque;
  banco?: string;
  emisor?: string;
  observaciones?: string;
  numeroInicial?: string;
}

const incrementChequeNumber = (numeroInicial: string | undefined, idx: number): string => {
  const base = (numeroInicial ?? '').trim();
  if (!base) return '';
  if (/^\d+$/.test(base)) {
    const num = BigInt(base) + BigInt(idx);
    return String(num).padStart(base.length, '0');
  }
  return idx === 0 ? base : '';
};

export const generarChequesDivididos = (params: GenerarChequesDivididosParams): ChequeInput[] => {
  const cantidad = Math.trunc(params.cantidad);
  if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 60) {
    throw new Error('La cantidad de cheques debe estar entre 1 y 60.');
  }
  const totalCents = toCents(params.montoTotal);
  if (totalCents <= 0) {
    throw new Error('El monto total a dividir debe ser mayor a $0,00.');
  }
  if (totalCents < cantidad) {
    throw new Error('El monto es demasiado chico para dividirse en esa cantidad de cheques.');
  }

  const intervalo = Math.max(0, Math.trunc(params.intervaloDias));
  const fechaRecepcion = /^\d{4}-\d{2}-\d{2}$/.test(params.fechaRecepcion ?? '')
    ? (params.fechaRecepcion as string)
    : getTodayISO();
  const baseFecha = /^\d{4}-\d{2}-\d{2}$/.test(params.fechaPrimeraAcreditacion)
    ? params.fechaPrimeraAcreditacion
    : addDaysISO(fechaRecepcion, 30);

  const cuotaBaseCents = Math.floor(totalCents / cantidad);
  const restoCents = totalCents % cantidad;

  const tipo: TipoCheque = params.tipo === 'ECHEQ' ? 'ECHEQ' : 'FISICO';
  const banco = (params.banco ?? '').trim();
  const emisor = (params.emisor ?? '').trim();
  const observaciones = (params.observaciones ?? '').trim();

  const out: ChequeInput[] = [];
  for (let i = 0; i < cantidad; i++) {
    const cents = cuotaBaseCents + (i < restoCents ? 1 : 0);
    out.push({
      monto: fromCents(cents),
      tipo,
      numeroCheque: incrementChequeNumber(params.numeroInicial, i),
      banco,
      emisor,
      fechaRecepcion,
      fechaAcreditacion: addDaysISO(baseFecha, i * intervalo),
      observaciones
    });
  }
  return out;
};

export interface GenerarChequesMontoFijoParams {
  montoUnitario: number;
  cantidad: number;
  montoMaximoPermitido: number;
  ajustarUltimoAlSaldo?: boolean;
  fechaPrimeraAcreditacion: string;
  intervaloDias: number;
  fechaRecepcion?: string;
  tipo?: TipoCheque;
  banco?: string;
  emisor?: string;
  observaciones?: string;
  numeroInicial?: string;
}

export const generarChequesMontoFijo = (params: GenerarChequesMontoFijoParams): ChequeInput[] => {
  const cantidad = Math.trunc(params.cantidad);
  if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 60) {
    throw new Error('La cantidad de cheques debe estar entre 1 y 60.');
  }
  const unitCents = toCents(params.montoUnitario);
  if (unitCents <= 0) {
    throw new Error('El monto por cheque debe ser mayor a $0,00.');
  }
  const maxCents = Math.max(0, toCents(params.montoMaximoPermitido));
  if (maxCents <= 0) {
    throw new Error('El pedido no tiene saldo sin cubrir para cargar más cheques.');
  }

  const prevCents = unitCents * (cantidad - 1);
  if (!params.ajustarUltimoAlSaldo && unitCents * cantidad > maxCents) {
    throw new Error(
      `Los ${cantidad} cheques suman ${formatARS(fromCents(unitCents * cantidad))} y superan el saldo sin cubrir (${formatARS(fromCents(maxCents))}).`
    );
  }
  if (params.ajustarUltimoAlSaldo && prevCents >= maxCents) {
    throw new Error(
      `Incluso ajustando el último, ${cantidad - 1} cheques de ${formatARS(fromCents(unitCents))} ya cubren o superan el saldo (${formatARS(fromCents(maxCents))}).`
    );
  }

  const intervalo = Math.max(0, Math.trunc(params.intervaloDias));
  const fechaRecepcion = /^\d{4}-\d{2}-\d{2}$/.test(params.fechaRecepcion ?? '')
    ? (params.fechaRecepcion as string)
    : getTodayISO();
  const baseFecha = /^\d{4}-\d{2}-\d{2}$/.test(params.fechaPrimeraAcreditacion)
    ? params.fechaPrimeraAcreditacion
    : addDaysISO(fechaRecepcion, 30);

  const tipo: TipoCheque = params.tipo === 'ECHEQ' ? 'ECHEQ' : 'FISICO';
  const banco = (params.banco ?? '').trim();
  const emisor = (params.emisor ?? '').trim();
  const observaciones = (params.observaciones ?? '').trim();

  const out: ChequeInput[] = [];
  for (let i = 0; i < cantidad; i++) {
    const isLast = i === cantidad - 1;
    const cents = isLast && params.ajustarUltimoAlSaldo ? maxCents - prevCents : unitCents;
    out.push({
      monto: fromCents(cents),
      tipo,
      numeroCheque: incrementChequeNumber(params.numeroInicial, i),
      banco,
      emisor,
      fechaRecepcion,
      fechaAcreditacion: addDaysISO(baseFecha, i * intervalo),
      observaciones
    });
  }
  return out;
};

/** Divide un monto total en centavos enteros en tramos iguales al tope QR máximo hasta saldar el total exacto. */
export const calcularTramosPagoQr = (
  totalFacturado: number,
  topeQrTramo: number = 2500000
): number[] => {
  const totalCents = toCents(totalFacturado);
  if (totalCents <= 0) return [];
  const topeCents = Math.max(100000, toCents(topeQrTramo));
  const tramos: number[] = [];
  let restante = totalCents;
  while (restante > 0) {
    const chunk = Math.min(restante, topeCents);
    tramos.push(fromCents(chunk));
    restante -= chunk;
  }
  return tramos;
};

export const getChequeAlertStatus = (pedido: Pedido): AlertaCheque => {
  if (Array.isArray(pedido.cheques)) {
    const resumen = resumirChequesPedido(pedido.cheques);
    if (resumen.cantidadPendientes === 0 || pedido.montoCheque <= 0) return null;
    if (!resumen.proximaFechaAcreditacion) return null;
    const hoy = getTodayISO();
    if (resumen.proximaFechaAcreditacion < hoy) return 'VENCIDO';
    if (resumen.proximaFechaAcreditacion === hoy) return 'VENCE_HOY';
    return 'EN_PLAZO';
  }
  if (pedido.medioPago !== 'Cheque' || pedido.chequeAcreditado || pedido.montoCheque <= 0) {
    return null;
  }
  const hoy = getTodayISO();
  const venc = pedido.fechaAcreditacionCheque;
  if (!venc) return null;
  if (venc < hoy) return 'VENCIDO';
  if (venc === hoy) return 'VENCE_HOY';
  return 'EN_PLAZO';
};

export const getDiasParaAcreditacionCheque = (pedido: Pedido): number | null => {
  if (Array.isArray(pedido.cheques)) {
    const resumen = resumirChequesPedido(pedido.cheques);
    if (resumen.cantidadPendientes === 0 || pedido.montoCheque <= 0) return null;
    return resumen.diasHastaProximoCobro;
  }
  if (pedido.medioPago !== 'Cheque' || pedido.chequeAcreditado || pedido.montoCheque <= 0) {
    return null;
  }
  return diffDaysISO(pedido.fechaAcreditacionCheque, getTodayISO());
};

export const esDespachoAtrasado = (pedido: Pedido): boolean => {
  if (pedido.estadoEnvio !== 'Pendiente') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(pedido.despachoPrevisto)) return false;
  return pedido.despachoPrevisto < getTodayISO();
};

export const construirDetalleResumen = (lineas: ReadonlyArray<LineaPedido>, fallback?: string): string => {
  if (lineas.length === 0) return fallback?.trim() || '—';
  const rubros = Array.from(new Set(lineas.map((l) => l.rubro)));
  const totalUnidades = lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
  return `${rubros.join(' · ')} (${totalUnidades} u.)`;
};

export const recalcularPedido = (base: PedidoBase): Pedido => {
  const lineasOrdenadas = sortLineasDeterministico(base.lineas);
  const descuentoPorc = Math.max(0, Math.min(100, Number.isFinite(base.descuentoPorc) ? round2(base.descuentoPorc) : 0));

  let subtotalCents = 0;
  for (const linea of lineasOrdenadas) {
    const unitCents = toCents(linea.precioUnitarioNeto);
    subtotalCents += unitCents * Math.max(0, Math.trunc(linea.cantidadTotal));
  }

  const descuentoCents = multiplyPercentCents(subtotalCents, descuentoPorc);
  const baseImponibleCents = subtotalCents - descuentoCents;
  const iva21Cents = multiplyPercentCents(baseImponibleCents, 21);
  const totalFacturadoCents = baseImponibleCents + iva21Cents;

  const usarOverride =
    lineasOrdenadas.length === 0 &&
    typeof base.totalFacturadoOverride === 'number' &&
    Number.isFinite(base.totalFacturadoOverride) &&
    base.totalFacturadoOverride >= 0;

  let finalSubtotalCents = subtotalCents;
  let finalDescuentoCents = descuentoCents;
  let finalBaseCents = baseImponibleCents;
  let finalIvaCents = iva21Cents;
  let finalTotalCents = totalFacturadoCents;

  if (usarOverride) {
    finalTotalCents = Math.max(0, toCents(base.totalFacturadoOverride ?? 0));
    finalBaseCents = Math.round((finalTotalCents * 100) / 121);
    finalIvaCents = finalTotalCents - finalBaseCents;
    finalSubtotalCents = finalBaseCents;
    finalDescuentoCents = 0;
  }

  const faltantesVariante = lineasOrdenadas.filter((l) => l.requiereRevision || l.estado !== 'OK').length;

  let estadoArmado: EstadoArmado = base.estadoArmado;
  if (faltantesVariante > 0) {
    estadoArmado = 'Falta talle o color';
  } else if (estadoArmado === 'Falta talle o color') {
    estadoArmado = 'Por armar';
  }

  // Modo Libro Mayor / Multi-Cheque cuando cheques o pagos está presente como array explícito
  const pagosExplicito = Array.isArray(base.pagos) ? ordenarPagosPedido(base.pagos) : undefined;
  const pagosAcreditadosCents = pagosExplicito
    ? pagosExplicito.reduce(
        (acc, p) => (p.estado === 'ACREDITADO' ? acc + Math.max(0, toCents(p.monto)) : acc),
        0
      )
    : undefined;

  if (Array.isArray(base.cheques) || pagosExplicito !== undefined) {
    const chequesBase = Array.isArray(base.cheques) ? base.cheques : [];
    const chequesOrdenados = ordenarChequesPedido(chequesBase);
    const porRecibir = chequesOrdenados.filter((c) => c.estado === 'POR_RECIBIR');
    const pendientes = chequesOrdenados.filter((c) => c.estado === 'PENDIENTE');
    const acreditados = chequesOrdenados.filter((c) => c.estado === 'ACREDITADO');
    const activos = chequesOrdenados.filter((c) => c.estado !== 'RECHAZADO');

    const chequesPorRecibirCents = porRecibir.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);
    const chequesPendientesCents = Array.isArray(base.cheques)
      ? pendientes.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0)
      : base.medioPago === 'Cheque' && !base.chequeAcreditado
        ? Math.max(0, toCents(base.montoCheque))
        : 0;
    const chequesAcreditadosCents = acreditados.reduce((acc, c) => acc + Math.max(0, toCents(c.monto)), 0);
    const directoRaw =
      base.montoAbonadoDirecto !== undefined
        ? base.montoAbonadoDirecto
        : Math.max(0, base.montoAbonado - fromCents(chequesAcreditadosCents));
    const directoCents =
      pagosAcreditadosCents !== undefined ? pagosAcreditadosCents : Math.max(0, toCents(directoRaw));

    const montoAbonadoCents = Math.min(finalTotalCents, directoCents + chequesAcreditadosCents);
    const montoAbonadoDirectoCents = Math.min(finalTotalCents, directoCents);
    const montoChequeCents = Math.min(
      Math.max(0, finalTotalCents - montoAbonadoCents),
      chequesPendientesCents
    );
    const saldoCents = Math.max(0, finalTotalCents - montoAbonadoCents);
    const deudaSinRespaldoCents = Math.max(0, finalTotalCents - montoAbonadoCents - montoChequeCents);

    let estadoPago: EstadoPago;
    if (saldoCents === 0 && finalTotalCents > 0) {
      estadoPago = 'Pagado';
    } else if (montoAbonadoCents > 0 || montoChequeCents > 0) {
      estadoPago = 'Pendiente';
    } else {
      estadoPago = 'Falta pago';
    }

    const chequeAcreditado = Array.isArray(base.cheques)
      ? chequesOrdenados.length > 0 &&
        porRecibir.length === 0 &&
        pendientes.length === 0 &&
        acreditados.length > 0
      : base.chequeAcreditado;

    const fechaRecepcionCheque = Array.isArray(base.cheques)
      ? activos.length > 0
        ? activos.reduce(
            (minF, c) => (c.fechaRecepcion && (!minF || c.fechaRecepcion < minF) ? c.fechaRecepcion : minF),
            ''
          )
        : ''
      : base.fechaRecepcionCheque;

    let fechaAcreditacionCheque = Array.isArray(base.cheques) ? '' : base.fechaAcreditacionCheque;
    if (Array.isArray(base.cheques)) {
      if (pendientes.length > 0) {
        fechaAcreditacionCheque = pendientes[0]?.fechaAcreditacion ?? '';
      } else if (porRecibir.length > 0) {
        fechaAcreditacionCheque = porRecibir[0]?.fechaAcreditacion ?? '';
      } else if (acreditados.length > 0) {
        fechaAcreditacionCheque = acreditados[acreditados.length - 1]?.fechaAcreditacion ?? '';
      }
    }

    let detalleCheque = Array.isArray(base.cheques) ? '' : base.detalleCheque;
    if (Array.isArray(base.cheques)) {
      if (porRecibir.length > 0 && pendientes.length === 0) {
        detalleCheque = `${porRecibir.length} cheque(s) por recibir · ${formatARS(fromCents(chequesPorRecibirCents))}`;
      } else if (pendientes.length >= 2) {
        detalleCheque = `${pendientes.length} cheques · ${formatARS(fromCents(chequesPendientesCents))}${
          fechaAcreditacionCheque ? ` (próx. ${formatShortDate(fechaAcreditacionCheque)})` : ''
        }`;
      } else if (pendientes.length === 1 && pendientes[0]) {
        detalleCheque = formatSingleChequeSummary(pendientes[0]);
      } else if (acreditados.length >= 2) {
        detalleCheque = `${acreditados.length} cheques acreditados · ${formatARS(fromCents(chequesAcreditadosCents))}`;
      } else if (acreditados.length === 1 && acreditados[0]) {
        detalleCheque = formatSingleChequeSummary(acreditados[0]);
      } else if (chequesOrdenados.length > 0) {
        detalleCheque = `${chequesOrdenados.length} cheque(s) rechazado(s)`;
      }
    }

    let medioPago: MedioPago = 'Sin pagar';
    if (chequesPendientesCents > 0 || (chequesAcreditadosCents > 0 && directoCents === 0)) {
      medioPago = 'Cheque';
    } else if (directoCents > 0 || (chequesAcreditadosCents > 0 && montoAbonadoCents > 0)) {
      medioPago = 'Transferencia / Efectivo';
    } else if (porRecibir.length > 0) {
      medioPago = 'Cheque';
    }

    return {
      ...base,
      lineas: lineasOrdenadas,
      descuentoPorc,
      medioPago,
      montoAbonado: fromCents(montoAbonadoCents),
      montoAbonadoDirecto: fromCents(montoAbonadoDirectoCents),
      montoCheque: fromCents(montoChequeCents),
      chequeAcreditado,
      fechaRecepcionCheque,
      fechaAcreditacionCheque,
      detalleCheque,
      ...(Array.isArray(base.cheques) ? { cheques: chequesOrdenados } : {}),
      ...(pagosExplicito !== undefined ? { pagos: pagosExplicito } : {}),
      estadoArmado,
      subtotalNeto: fromCents(finalSubtotalCents),
      montoDescuento: fromCents(finalDescuentoCents),
      baseImponible: fromCents(finalBaseCents),
      iva21: fromCents(finalIvaCents),
      totalFacturado: fromCents(finalTotalCents),
      saldoPendiente: fromCents(saldoCents),
      deudaSinRespaldo: fromCents(deudaSinRespaldoCents),
      estadoPago,
      faltantesVariante,
      detalleResumen: construirDetalleResumen(lineasOrdenadas, base.detalleManualImportado),
      incidenciaDeposito: base.incidenciaDeposito ?? '',
      incidenciaAt: base.incidenciaAt ?? null,
      incidenciaPor: base.incidenciaPor ?? '',
      asignaciones: Array.isArray(base.asignaciones) ? base.asignaciones : []
    };
  }

  let abonadoCents = Math.max(0, toCents(base.montoAbonado));
  if (abonadoCents > finalTotalCents) {
    abonadoCents = finalTotalCents;
  }

  let chequeCents = 0;
  let chequeAcreditado = base.chequeAcreditado;
  if (base.medioPago === 'Cheque' && !chequeAcreditado) {
    if (finalTotalCents > 0 && abonadoCents >= finalTotalCents - 1) {
      chequeAcreditado = true;
      chequeCents = 0;
    } else {
      const inputChequeCents = toCents(base.montoCheque);
      chequeCents = Math.max(0, inputChequeCents > 0 ? inputChequeCents : finalTotalCents - abonadoCents);
    }
  }
  if (abonadoCents + chequeCents > finalTotalCents) {
    chequeCents = Math.max(0, finalTotalCents - abonadoCents);
  }

  const saldoCents = Math.max(0, finalTotalCents - abonadoCents);
  const deudaSinRespaldoCents = Math.max(0, finalTotalCents - abonadoCents - chequeCents);

  let estadoPago: EstadoPago;
  if (base.medioPago === 'Cheque' && !chequeAcreditado) {
    estadoPago = saldoCents <= 1 ? 'Pagado' : 'Pendiente';
  } else if (saldoCents <= 1 && finalTotalCents > 0) {
    estadoPago = 'Pagado';
  } else if (abonadoCents > 0) {
    estadoPago = 'Pendiente';
  } else {
    estadoPago = 'Falta pago';
  }

  return {
    ...base,
    lineas: lineasOrdenadas,
    descuentoPorc,
    montoAbonado: fromCents(abonadoCents),
    montoCheque: fromCents(chequeCents),
    chequeAcreditado,
    estadoArmado,
    subtotalNeto: fromCents(finalSubtotalCents),
    montoDescuento: fromCents(finalDescuentoCents),
    baseImponible: fromCents(finalBaseCents),
    iva21: fromCents(finalIvaCents),
    totalFacturado: fromCents(finalTotalCents),
    saldoPendiente: fromCents(saldoCents),
    deudaSinRespaldo: fromCents(deudaSinRespaldoCents),
    estadoPago,
    faltantesVariante,
    detalleResumen: construirDetalleResumen(lineasOrdenadas, base.detalleManualImportado),
    incidenciaDeposito: base.incidenciaDeposito ?? '',
    incidenciaAt: base.incidenciaAt ?? null,
    incidenciaPor: base.incidenciaPor ?? '',
    asignaciones: Array.isArray(base.asignaciones) ? base.asignaciones : []
  };
};

export const calcularResumenFinanciero = (pedidos: ReadonlyArray<Pedido>): ResumenFinanciero => {
  let porArmar = 0;
  let cobradoEnManoCents = 0;
  let enChequesCents = 0;
  let chequesPorVencer = 0;
  let faltaPagoCents = 0;
  const cuentaCents: Record<CuentaDestinoPago, number> = {
    Santander: 0,
    Supervielle: 0,
    'Caja Belgrano': 0,
    Otra: 0
  };
  const hoy = getTodayISO();

  for (const p of pedidos) {
    if (
      p.estadoArmado === 'Por armar' ||
      p.estadoArmado === 'En armado' ||
      p.estadoArmado === 'Falta talle o color'
    ) {
      porArmar += 1;
    }
    cobradoEnManoCents += toCents(p.montoAbonado);
    if (Array.isArray(p.pagos)) {
      for (const pg of p.pagos) {
        if (pg.estado === 'ACREDITADO') {
          const dest: CuentaDestinoPago = CUENTAS_DESTINO_PAGO.includes(pg.cuentaDestino)
            ? pg.cuentaDestino
            : 'Otra';
          cuentaCents[dest] += Math.max(0, toCents(pg.monto));
        }
      }
    } else if (p.montoAbonadoDirecto !== undefined && toCents(p.montoAbonadoDirecto) > 0) {
      cuentaCents.Santander += toCents(p.montoAbonadoDirecto);
    } else if (!Array.isArray(p.cheques) && toCents(p.montoAbonado) > 0) {
      cuentaCents.Santander += toCents(p.montoAbonado);
    }
    if (Array.isArray(p.cheques)) {
      if (p.montoCheque > 0) {
        enChequesCents += toCents(p.montoCheque);
      }
      for (const ch of p.cheques) {
        if (ch.estado === 'PENDIENTE' && ch.fechaAcreditacion <= hoy) {
          chequesPorVencer += 1;
        }
      }
    } else if (p.medioPago === 'Cheque' && !p.chequeAcreditado && p.montoCheque > 0) {
      enChequesCents += toCents(p.montoCheque);
      const alerta = getChequeAlertStatus(p);
      if (alerta === 'VENCIDO' || alerta === 'VENCE_HOY') {
        chequesPorVencer += 1;
      }
    }
    faltaPagoCents += toCents(p.deudaSinRespaldo);
  }

  return {
    porArmar,
    cobradoEnMano: fromCents(cobradoEnManoCents),
    enCheques: fromCents(enChequesCents),
    chequesPorVencer,
    faltaPago: fromCents(faltaPagoCents),
    cobradoPorCuenta: {
      Santander: fromCents(cuentaCents.Santander),
      Supervielle: fromCents(cuentaCents.Supervielle),
      'Caja Belgrano': fromCents(cuentaCents['Caja Belgrano']),
      Otra: fromCents(cuentaCents.Otra)
    }
  };
};
