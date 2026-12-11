import 'server-only';

import { randomUUID } from 'node:crypto';
import { and, desc, eq, isNull, ne, or, sql } from 'drizzle-orm';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import {
  clientes,
  guiasExpreso,
  pedidoAsignaciones,
  pedidoHistorial,
  pedidos
} from '@/lib/db/schema';
import { normalizarTexto } from '@/lib/excel-parser';
import { fromCents, getTodayISO, toCents } from '@/lib/finanzas';
import { formatDateTimeAR } from '@/lib/tiempo-ar';
import {
  calcularTotalesGuia,
  EXPRESOS_SUGERIDOS,
  formatNumeroGuia
} from '@/lib/guias-expreso';
import {
  isDepositoRole,
  rolUsuarioToLabel,
  type ClientePublicoDTO,
  type GuiaExpresoAutocompletadoDTO,
  type GuiaExpresoItem,
  type GuiaExpresoRecord,
  type Pedido,
  type RolUsuario,
  type SessionUser,
  type UltimaGuiaClienteRecall
} from '@/lib/types';
import { AuthError } from './auth';
import {
  ConflictError,
  fetchRelacionesPedidosExported,
  mapDbRowsToPedidos,
  sanitizePedidoForRole
} from './pedidos';

export interface ListarGuiasExpresoFiltro {
  pedidoId?: string;
  incluirAnuladas?: boolean;
}

export interface CrearGuiaExpresoInput {
  clientRequestId?: string;
  pedidoId?: string | null;
  clienteId?: string | null;
  fechaEmision: string;
  procedencia: string;
  destino: string;
  consignatario: string;
  expreso: string;
  documentacionAcompania: string;
  items: GuiaExpresoItem[];
  valorDeclarado?: number | null;
  importeSeguro?: number | null;
  fechaRecepcion?: string | null;
  observacionesGenerales?: string;
  sincronizarTransporte?: boolean;
  guardarEnSeguimiento?: boolean;
  sobrescribirSeguimiento?: boolean;
}

export interface ActualizarGuiaExpresoPatch {
  fechaEmision?: string;
  procedencia?: string;
  destino?: string;
  consignatario?: string;
  expreso?: string;
  documentacionAcompania?: string;
  items?: GuiaExpresoItem[];
  valorDeclarado?: number | null;
  importeSeguro?: number | null;
  fechaRecepcion?: string | null;
  observacionesGenerales?: string;
  sincronizarTransporte?: boolean;
  guardarEnSeguimiento?: boolean;
  sobrescribirSeguimiento?: boolean;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const clampMonetary = (val: number | null | undefined): number | null => {
  if (val === null || val === undefined || !Number.isFinite(val) || val < 0) return null;
  return fromCents(toCents(val));
};

const clampKilos = (val: number | null | undefined): number | null => {
  if (val === null || val === undefined || !Number.isFinite(val) || val < 0) return null;
  return Math.round(val * 100) / 100;
};

const sanitizeItemsInput = (
  items: ReadonlyArray<GuiaExpresoItem>,
  forceZeroMoney: boolean
): GuiaExpresoItem[] =>
  items.map((it) => ({
    id: (it.id ?? '').trim() || randomUUID(),
    cantBultos: Number.isFinite(it.cantBultos) ? Math.max(0, Math.min(10000, Math.trunc(it.cantBultos))) : 0,
    envase: (it.envase ?? '').trim().slice(0, 60) || 'Caja',
    marcas: (it.marcas ?? '').trim().slice(0, 80) || 'MIBI',
    contenido: (it.contenido ?? '').trim().slice(0, 300),
    kilos: clampKilos(it.kilos),
    tarifa: forceZeroMoney ? null : clampMonetary(it.tarifa),
    importe: forceZeroMoney ? null : clampMonetary(it.importe),
    observaciones: (it.observaciones ?? '').trim().slice(0, 240)
  }));

const fromNumericNullable = (raw: string | null | undefined): number | null => {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
};

const mapGuiaDbRow = (r: typeof guiasExpreso.$inferSelect): GuiaExpresoRecord => {
  const itemsRaw = Array.isArray(r.itemsJson) ? r.itemsJson : [];
  const items = itemsRaw.map((it) => ({
    id: String(it.id ?? '').trim() || randomUUID(),
    cantBultos: Number.isFinite(Number(it.cantBultos)) ? Math.max(0, Math.trunc(Number(it.cantBultos))) : 0,
    envase: String(it.envase ?? 'Caja'),
    marcas: String(it.marcas ?? 'MIBI'),
    contenido: String(it.contenido ?? ''),
    kilos: clampKilos(it.kilos === null || it.kilos === undefined ? null : Number(it.kilos)),
    tarifa: clampMonetary(it.tarifa === null || it.tarifa === undefined ? null : Number(it.tarifa)),
    importe: clampMonetary(it.importe === null || it.importe === undefined ? null : Number(it.importe)),
    observaciones: String(it.observaciones ?? '')
  }));
  return {
    id: r.id,
    numeroGuia: r.numeroGuia,
    clientRequestId: r.clientRequestId ?? null,
    pedidoId: r.pedidoId ?? null,
    numeroPedidoRef: r.numeroPedidoRef ?? '',
    clienteId: r.clienteId ?? null,
    clienteNombreNorm: r.clienteNombreNorm ?? '',
    fechaEmision: r.fechaEmision,
    procedencia: r.procedencia,
    destino: r.destino,
    consignatario: r.consignatario,
    expreso: r.expreso,
    documentacionAcompania: r.documentacionAcompania,
    items,
    totalBultos: r.totalBultos,
    totalKilos: Number(r.totalKilos) || 0,
    totalImporte: fromNumericNullable(r.totalImporte),
    valorDeclarado: fromNumericNullable(r.valorDeclarado),
    importeSeguro: fromNumericNullable(r.importeSeguro),
    fechaRecepcion: r.fechaRecepcion ?? null,
    observacionesGenerales: r.observacionesGenerales,
    estado: r.estado === 'ANULADA' ? 'ANULADA' : 'EMITIDA',
    motivoAnulacion: r.motivoAnulacion,
    creadoPorId: r.creadoPorId ?? null,
    creadoPorNombre: r.creadoPorNombre,
    version: r.version,
    createdAt: r.createdAt.getTime(),
    updatedAt: r.updatedAt.getTime()
  };
};

export const sanitizeGuiaForRole = (
  guia: GuiaExpresoRecord,
  rol: RolUsuario
): GuiaExpresoRecord => {
  if (!isDepositoRole(rol)) {
    return {
      ...guia,
      items: guia.items.map((it) => ({ ...it }))
    };
  }
  return {
    ...guia,
    totalImporte: null,
    valorDeclarado: null,
    importeSeguro: null,
    items: guia.items.map((it) => ({
      ...it,
      tarifa: null,
      importe: null
    }))
  };
};

const isPedidoVisibleForSession = (pedido: Pedido, session: SessionUser): boolean => {
  if (session.rol === 'ADMIN') return true;
  const asignado = pedido.asignaciones.some((a) => a.usuarioId === session.userId);
  if (isDepositoRole(session.rol)) {
    return asignado;
  }
  if (pedido.createdBy && pedido.createdBy === session.userId) return true;
  if (asignado) return true;
  if (!pedido.createdBy && normalizarTexto(pedido.vendedor) === normalizarTexto(session.nombre)) {
    return true;
  }
  return false;
};

const buildClientePublicoFromRow = (r: typeof clientes.$inferSelect): ClientePublicoDTO => ({
  id: r.id,
  razonSocial: r.razonSocial,
  nombreFantasia: r.nombreFantasia,
  cuit: r.cuit,
  condicionIva: r.condicionIva,
  email: r.email,
  whatsapp: r.whatsapp,
  domicilioFiscal: r.domicilioFiscal,
  domicilioEntrega: r.domicilioEntrega,
  localidad: r.localidad,
  provincia: r.provincia,
  transporteHabitual: r.transporteHabitual,
  descuentoPorc: Number(r.descuentoPorc) || 0,
  permiteCuentaCorriente: r.permiteCuentaCorriente,
  permiteCheques: r.permiteCheques ?? false,
  plazoMaxChequesDias: r.plazoMaxChequesDias ?? null,
  estadoCuenta: r.estadoCuenta
});

const isGuiaVisibleForSession = (
  guia: GuiaExpresoRecord,
  session: SessionUser,
  assignedPedidoIds: ReadonlySet<string>,
  visiblePedidosMap: ReadonlyMap<string, Pedido>
): boolean => {
  if (session.rol === 'ADMIN') return true;
  if (isDepositoRole(session.rol)) {
    if (guia.pedidoId) return assignedPedidoIds.has(guia.pedidoId);
    return guia.creadoPorId === session.userId;
  }
  if (guia.creadoPorId === session.userId) return true;
  if (guia.pedidoId) {
    const ped = visiblePedidosMap.get(guia.pedidoId);
    return ped ? isPedidoVisibleForSession(ped, session) : false;
  }
  return true;
};

export const listarGuiasExpresoDal = async (
  session: SessionUser,
  filtro?: ListarGuiasExpresoFiltro
): Promise<GuiaExpresoRecord[]> => {
  const incluirAnuladas = Boolean(filtro?.incluirAnuladas);
  const pedidoIdFilter = filtro?.pedidoId?.trim() || undefined;

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const asigPedIds = new Set(
      store.pedidoAsignaciones
        .filter((a) => a.usuarioId === session.userId)
        .map((a) => a.pedidoId)
    );
    const pedMap = new Map<string, Pedido>();
    for (const p of store.pedidos) {
      if (!p.deletedAt) {
        const asigs = store.pedidoAsignaciones.filter((a) => a.pedidoId === p.id);
        pedMap.set(p.id, { ...p, asignaciones: asigs });
      }
    }

    return store.guiasExpreso
      .filter((g) => {
        if (!incluirAnuladas && g.estado === 'ANULADA') return false;
        if (pedidoIdFilter && g.pedidoId !== pedidoIdFilter) return false;
        return isGuiaVisibleForSession(g, session, asigPedIds, pedMap);
      })
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((g) => sanitizeGuiaForRole(g, session.rol));
  }

  const db = getDb();
  const conditions = [];
  if (!incluirAnuladas) {
    conditions.push(eq(guiasExpreso.estado, 'EMITIDA'));
  }
  if (pedidoIdFilter) {
    conditions.push(eq(guiasExpreso.pedidoId, pedidoIdFilter));
  }

  const [rows, asigRows, pedRows] = await Promise.all([
    conditions.length > 0
      ? db
          .select()
          .from(guiasExpreso)
          .where(and(...conditions))
          .orderBy(desc(guiasExpreso.createdAt))
      : db.select().from(guiasExpreso).orderBy(desc(guiasExpreso.createdAt)),
    isDepositoRole(session.rol) || session.rol !== 'ADMIN'
      ? db
          .select({ pedidoId: pedidoAsignaciones.pedidoId, usuarioId: pedidoAsignaciones.usuarioId })
          .from(pedidoAsignaciones)
          .where(eq(pedidoAsignaciones.usuarioId, session.userId))
      : Promise.resolve([]),
    session.rol === 'VENTAS' || session.rol === 'VENTAS_DEPOSITO'
      ? db.select().from(pedidos).where(isNull(pedidos.deletedAt))
      : Promise.resolve([])
  ]);

  const asigPedIds = new Set(asigRows.map((a) => a.pedidoId));
  const pedMap = new Map<string, Pedido>();
  if (pedRows.length > 0) {
    const rel = await fetchRelacionesPedidosExported(
      db,
      pedRows.map((p) => p.id)
    );
    const mappedPeds = mapDbRowsToPedidos(
      pedRows,
      rel.lineasRows,
      rel.historialRows,
      rel.asignacionesRows,
      rel.chequesRows,
      rel.pagosRows
    );
    for (const p of mappedPeds) {
      pedMap.set(p.id, p);
    }
  }

  return rows
    .map(mapGuiaDbRow)
    .filter((g) => isGuiaVisibleForSession(g, session, asigPedIds, pedMap))
    .map((g) => sanitizeGuiaForRole(g, session.rol));
};

export const obtenerDatosAutocompletadoGuiaPedidoDal = async (
  session: SessionUser,
  pedidoId: string
): Promise<GuiaExpresoAutocompletadoDTO> => {
  const esDeposito = isDepositoRole(session.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const rawPed = store.pedidos.find((p) => p.id === pedidoId && !p.deletedAt);
    if (!rawPed) {
      throw new Error('Pedido no encontrado.');
    }
    const asigs = store.pedidoAsignaciones.filter((a) => a.pedidoId === rawPed.id);
    const pedFull: Pedido = { ...rawPed, asignaciones: asigs };
    if (!isPedidoVisibleForSession(pedFull, session)) {
      throw new AuthError('No tenés acceso a este pedido.', 403);
    }
    const ped = sanitizePedidoForRole(pedFull, session.rol, session.userId);

    let cliente: ClientePublicoDTO | null = null;
    if (!esDeposito) {
      const normCliente = normalizarTexto(ped.cliente);
      const foundCli =
        (ped.clienteId ? store.clientes.find((c) => c.id === ped.clienteId) : undefined) ??
        store.clientes.find(
          (c) =>
            normalizarTexto(c.razonSocial) === normCliente ||
            normalizarTexto(c.nombreFantasia) === normCliente
        );
      if (foundCli) {
        const { passwordHash: _ph, notasInternas: _ni, tokenVersion: _tv, ...pub } = foundCli;
        void _ph;
        void _ni;
        void _tv;
        cliente = pub;
      }
    }

    const clienteNorm = normalizarTexto(ped.cliente);
    const recallGuia = [...store.guiasExpreso]
      .filter((g) => {
        if (g.estado !== 'EMITIDA') return false;
        if (ped.clienteId && g.clienteId === ped.clienteId) return true;
        return Boolean(clienteNorm && g.clienteNombreNorm === clienteNorm);
      })
      .sort((a, b) => b.createdAt - a.createdAt)[0];

    const ultimaGuiaCliente: UltimaGuiaClienteRecall | null = recallGuia
      ? {
          destino: recallGuia.destino,
          consignatario: recallGuia.consignatario,
          expreso: recallGuia.expreso,
          envaseHabitual: recallGuia.items[0]?.envase || 'Caja'
        }
      : null;

    const guiasExistentes = store.guiasExpreso
      .filter((g) => g.pedidoId === ped.id)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((g) => sanitizeGuiaForRole(g, session.rol));

    const expresosSet = new Set<string>();
    for (const g of store.guiasExpreso) {
      if (g.expreso.trim()) expresosSet.add(g.expreso.trim());
    }
    for (const p of store.pedidos) {
      if (!p.deletedAt && p.transporte.trim()) expresosSet.add(p.transporte.trim());
    }
    for (const e of EXPRESOS_SUGERIDOS) expresosSet.add(e);

    return {
      pedido: {
        id: ped.id,
        numeroPedido: ped.numeroPedido,
        cliente: ped.cliente,
        whatsapp: ped.whatsapp,
        transporte: ped.transporte,
        nroSeguimiento: ped.nroSeguimiento,
        observaciones: ped.observaciones,
        clienteId: ped.clienteId ?? null,
        subtotalNeto: ped.subtotalNeto,
        totalFacturado: ped.totalFacturado,
        lineas: ped.lineas
      },
      cliente,
      ultimaGuiaCliente,
      guiasExistentes,
      expresosRecientes: Array.from(expresosSet)
    };
  }

  const db = getDb();
  const pedRows = await db
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.id, pedidoId), isNull(pedidos.deletedAt)))
    .limit(1);

  if (pedRows.length === 0) {
    throw new Error('Pedido no encontrado.');
  }

  const rel = await fetchRelacionesPedidosExported(db, [pedidoId]);
  const pedRaw = mapDbRowsToPedidos(
    pedRows,
    rel.lineasRows,
    rel.historialRows,
    rel.asignacionesRows,
    rel.chequesRows,
    rel.pagosRows
  )[0];
  if (!pedRaw) {
    throw new Error('Pedido no encontrado.');
  }
  if (!isPedidoVisibleForSession(pedRaw, session)) {
    throw new AuthError('No tenés acceso a este pedido.', 403);
  }
  const ped = sanitizePedidoForRole(pedRaw, session.rol, session.userId);
  const clienteNorm = normalizarTexto(ped.cliente);

  const recallCondition =
    ped.clienteId && clienteNorm
      ? or(eq(guiasExpreso.clienteId, ped.clienteId), eq(guiasExpreso.clienteNombreNorm, clienteNorm))
      : ped.clienteId
        ? eq(guiasExpreso.clienteId, ped.clienteId)
        : clienteNorm
          ? eq(guiasExpreso.clienteNombreNorm, clienteNorm)
          : undefined;

  const [clienteRow, recallRows, existentesRows, expGuiasRows, expPedRows] = await Promise.all([
    !esDeposito && ped.clienteId
      ? db.select().from(clientes).where(eq(clientes.id, ped.clienteId)).limit(1)
      : Promise.resolve([]),
    recallCondition
      ? db
          .select()
          .from(guiasExpreso)
          .where(and(eq(guiasExpreso.estado, 'EMITIDA'), recallCondition))
          .orderBy(desc(guiasExpreso.createdAt))
          .limit(1)
      : Promise.resolve([]),
    db
      .select()
      .from(guiasExpreso)
      .where(eq(guiasExpreso.pedidoId, ped.id))
      .orderBy(desc(guiasExpreso.createdAt)),
    db
      .select({ expreso: guiasExpreso.expreso })
      .from(guiasExpreso)
      .orderBy(desc(guiasExpreso.createdAt))
      .limit(30),
    db
      .select({ transporte: pedidos.transporte })
      .from(pedidos)
      .where(isNull(pedidos.deletedAt))
      .orderBy(desc(pedidos.updatedAt))
      .limit(30)
  ]);

  let cliente: ClientePublicoDTO | null = clienteRow[0] ? buildClientePublicoFromRow(clienteRow[0]) : null;
  if (!esDeposito && !cliente && clienteNorm) {
    const allClientes = await db.select().from(clientes);
    const matchCli = allClientes.find(
      (c) =>
        normalizarTexto(c.razonSocial) === clienteNorm ||
        normalizarTexto(c.nombreFantasia) === clienteNorm
    );
    if (matchCli) cliente = buildClientePublicoFromRow(matchCli);
  }

  const recallGuia = recallRows[0] ? mapGuiaDbRow(recallRows[0]) : null;
  const ultimaGuiaCliente: UltimaGuiaClienteRecall | null = recallGuia
    ? {
        destino: recallGuia.destino,
        consignatario: recallGuia.consignatario,
        expreso: recallGuia.expreso,
        envaseHabitual: recallGuia.items[0]?.envase || 'Caja'
      }
    : null;

  const guiasExistentes = existentesRows
    .map(mapGuiaDbRow)
    .map((g) => sanitizeGuiaForRole(g, session.rol));

  const expresosSet = new Set<string>();
  for (const r of expGuiasRows) {
    if (r.expreso.trim()) expresosSet.add(r.expreso.trim());
  }
  for (const r of expPedRows) {
    if (r.transporte.trim()) expresosSet.add(r.transporte.trim());
  }
  for (const e of EXPRESOS_SUGERIDOS) expresosSet.add(e);

  return {
    pedido: {
      id: ped.id,
      numeroPedido: ped.numeroPedido,
      cliente: ped.cliente,
      whatsapp: ped.whatsapp,
      transporte: ped.transporte,
      nroSeguimiento: ped.nroSeguimiento,
      observaciones: ped.observaciones,
      clienteId: ped.clienteId ?? null,
      subtotalNeto: ped.subtotalNeto,
      totalFacturado: ped.totalFacturado,
      lineas: ped.lineas
    },
    cliente,
    ultimaGuiaCliente,
    guiasExistentes,
    expresosRecientes: Array.from(expresosSet)
  };
};

export const crearGuiaExpresoDal = async (
  session: SessionUser,
  input: CrearGuiaExpresoInput
): Promise<GuiaExpresoRecord> => {
  const esDeposito = isDepositoRole(session.rol);
  const fechaEmision = ISO_DATE_RE.test(input.fechaEmision) ? input.fechaEmision : getTodayISO();
  const fechaRecepcion =
    input.fechaRecepcion && ISO_DATE_RE.test(input.fechaRecepcion) ? input.fechaRecepcion : null;
  const items = sanitizeItemsInput(input.items, esDeposito);
  if (items.length === 0) {
    throw new Error('Agregá al menos un renglón de bultos.');
  }

  const totales = calcularTotalesGuia(items);
  const valorDeclarado = esDeposito ? null : clampMonetary(input.valorDeclarado);
  const importeSeguro = esDeposito ? null : clampMonetary(input.importeSeguro);
  const procedencia = input.procedencia.trim() || 'Villa Bosch, Buenos Aires';
  const destino = input.destino.trim();
  const consignatario = input.consignatario.trim();
  const expreso = input.expreso.trim();
  const documentacionAcompania = input.documentacionAcompania.trim();
  const observacionesGenerales = (input.observacionesGenerales ?? '').trim();
  const clientRequestId = input.clientRequestId?.trim() || null;

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    if (clientRequestId) {
      const existente = store.guiasExpreso.find((g) => g.clientRequestId === clientRequestId);
      if (existente) {
        return sanitizeGuiaForRole(existente, session.rol);
      }
    }

    let pedRef: Pedido | undefined;
    if (input.pedidoId) {
      const found = store.pedidos.find((p) => p.id === input.pedidoId && !p.deletedAt);
      if (!found) {
        throw new Error('Pedido vinculado no encontrado.');
      }
      const asigs = store.pedidoAsignaciones.filter((a) => a.pedidoId === found.id);
      const pedFull: Pedido = { ...found, asignaciones: asigs };
      if (!isPedidoVisibleForSession(pedFull, session)) {
        throw new AuthError('No tenés acceso a este pedido.', 403);
      }
      pedRef = found;
    }

    store.nextGuiaExpresoNum = (store.nextGuiaExpresoNum ?? 0) + 1;
    const numeroGuia = formatNumeroGuia(store.nextGuiaExpresoNum);
    const now = Date.now();
    const clienteNombreNorm = normalizarTexto(consignatario || pedRef?.cliente || '');

    const created: GuiaExpresoRecord = {
      id: randomUUID(),
      numeroGuia,
      clientRequestId,
      pedidoId: pedRef ? pedRef.id : null,
      numeroPedidoRef: pedRef ? pedRef.numeroPedido : '',
      clienteId: input.clienteId ?? pedRef?.clienteId ?? null,
      clienteNombreNorm,
      fechaEmision,
      procedencia,
      destino,
      consignatario,
      expreso,
      documentacionAcompania,
      items,
      totalBultos: totales.totalBultos,
      totalKilos: totales.totalKilos,
      totalImporte: totales.totalImporte,
      valorDeclarado,
      importeSeguro,
      fechaRecepcion,
      observacionesGenerales,
      estado: 'EMITIDA',
      motivoAnulacion: '',
      creadoPorId: session.userId,
      creadoPorNombre: session.nombre,
      version: 1,
      createdAt: now,
      updatedAt: now
    };

    store.guiasExpreso.unshift(created);

    if (pedRef) {
      const kgTxt = totales.totalKilos > 0 ? ` · ${totales.totalKilos} kg` : '';
      const fechaHora = formatDateTimeAR(now);
      pedRef.historial.unshift({
        fechaHora,
        usuario: session.nombre,
        rol: rolUsuarioToLabel(session.rol),
        accion: `Emitió Guía para Expresos N° ${numeroGuia} (${expreso || 'Sin expreso'} · ${totales.totalBultos} bultos${kgTxt})`
      });
      let tocoPedido = false;
      if (input.sincronizarTransporte && expreso) {
        pedRef.transporte = expreso;
        tocoPedido = true;
      }
      if (
        input.guardarEnSeguimiento &&
        (!pedRef.nroSeguimiento.trim() || input.sobrescribirSeguimiento)
      ) {
        pedRef.nroSeguimiento = `Guía #${numeroGuia}`;
        tocoPedido = true;
      }
      if (tocoPedido) {
        pedRef.version += 1;
      }
      pedRef.updatedAt = now;
    }

    writeLocalStore(store);
    return sanitizeGuiaForRole(created, session.rol);
  }

  const db = getDb();
  const createdRow = await db.transaction(async (tx) => {
    if (clientRequestId) {
      const existing = await tx
        .select()
        .from(guiasExpreso)
        .where(eq(guiasExpreso.clientRequestId, clientRequestId))
        .limit(1);
      if (existing[0]) {
        return mapGuiaDbRow(existing[0]);
      }
    }

    let pedRow: typeof pedidos.$inferSelect | undefined;
    if (input.pedidoId) {
      const foundRows = await tx
        .select()
        .from(pedidos)
        .where(and(eq(pedidos.id, input.pedidoId), isNull(pedidos.deletedAt)))
        .limit(1);
      pedRow = foundRows[0];
      if (!pedRow) {
        throw new Error('Pedido vinculado no encontrado.');
      }
      const rel = await fetchRelacionesPedidosExported(tx, [pedRow.id]);
      const mapped = mapDbRowsToPedidos(
        [pedRow],
        rel.lineasRows,
        rel.historialRows,
        rel.asignacionesRows,
        rel.chequesRows,
        rel.pagosRows
      )[0];
      if (!mapped || !isPedidoVisibleForSession(mapped, session)) {
        throw new AuthError('No tenés acceso a este pedido.', 403);
      }
    }

    const seqRes = await tx.execute(sql`SELECT nextval('public.guias_expreso_numero_seq')::bigint AS num`);
    const nextNum = Number((seqRes[0] as { num?: string | number } | undefined)?.num ?? 1);
    const numeroGuia = formatNumeroGuia(nextNum);
    const clienteNombreNorm = normalizarTexto(consignatario || pedRow?.cliente || '');

    const [inserted] = await tx
      .insert(guiasExpreso)
      .values({
        numeroGuia,
        clientRequestId,
        pedidoId: pedRow ? pedRow.id : null,
        numeroPedidoRef: pedRow ? pedRow.numeroPedido : '',
        clienteId: input.clienteId ?? pedRow?.clienteId ?? null,
        clienteNombreNorm,
        fechaEmision,
        procedencia,
        destino,
        consignatario,
        expreso,
        documentacionAcompania,
        itemsJson: items,
        totalBultos: totales.totalBultos,
        totalKilos: totales.totalKilos.toFixed(2),
        totalImporte: totales.totalImporte !== null ? totales.totalImporte.toFixed(2) : null,
        valorDeclarado: valorDeclarado !== null ? valorDeclarado.toFixed(2) : null,
        importeSeguro: importeSeguro !== null ? importeSeguro.toFixed(2) : null,
        fechaRecepcion,
        observacionesGenerales,
        estado: 'EMITIDA',
        motivoAnulacion: '',
        creadoPorId: session.userId,
        creadoPorNombre: session.nombre,
        version: 1
      })
      .returning();

    if (!inserted) {
      throw new Error('No se pudo emitir la guía para expresos.');
    }

    if (pedRow) {
      const kgTxt = totales.totalKilos > 0 ? ` · ${totales.totalKilos} kg` : '';
      await tx.insert(pedidoHistorial).values({
        pedidoId: pedRow.id,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolUsuarioToLabel(session.rol),
        accion: `Emitió Guía para Expresos N° ${numeroGuia} (${expreso || 'Sin expreso'} · ${totales.totalBultos} bultos${kgTxt})`
      });

      const updatePedSet: Partial<typeof pedidos.$inferInsert> & { updatedAt: Date } = {
        updatedAt: new Date()
      };
      let tocoPedido = false;
      if (input.sincronizarTransporte && expreso) {
        updatePedSet.transporte = expreso;
        tocoPedido = true;
      }
      if (
        input.guardarEnSeguimiento &&
        (!pedRow.nroSeguimiento.trim() || input.sobrescribirSeguimiento)
      ) {
        updatePedSet.nroSeguimiento = `Guía #${numeroGuia}`;
        tocoPedido = true;
      }
      if (tocoPedido) {
        await tx
          .update(pedidos)
          .set({
            ...updatePedSet,
            version: pedRow.version + 1
          })
          .where(eq(pedidos.id, pedRow.id));
      } else {
        await tx.update(pedidos).set({ updatedAt: new Date() }).where(eq(pedidos.id, pedRow.id));
      }
    }

    return mapGuiaDbRow(inserted);
  });

  return sanitizeGuiaForRole(createdRow, session.rol);
};

export const actualizarGuiaExpresoDal = async (
  session: SessionUser,
  guiaId: string,
  expectedVersion: number,
  patch: ActualizarGuiaExpresoPatch
): Promise<GuiaExpresoRecord> => {
  const esDeposito = isDepositoRole(session.rol);

  const buildUpdatedFields = (prev: GuiaExpresoRecord) => {
    if (prev.estado === 'ANULADA') {
      throw new Error('No se puede editar una guía anulada.');
    }
    if (prev.version !== expectedVersion) {
      throw new ConflictError('Esta guía fue modificada por otro usuario. Actualizá antes de guardar.');
    }

    let nextItems: GuiaExpresoItem[];
    if (patch.items) {
      const cleaned = sanitizeItemsInput(patch.items, esDeposito);
      if (cleaned.length === 0) {
        throw new Error('La guía debe tener al menos un renglón de bultos.');
      }
      if (esDeposito) {
        const prevMonetaryById = new Map<string, { tarifa: number | null; importe: number | null }>();
        for (const oldItem of prev.items) {
          prevMonetaryById.set(oldItem.id, {
            tarifa: oldItem.tarifa,
            importe: oldItem.importe
          });
        }
        nextItems = cleaned.map((item) => {
          const prevMoney = prevMonetaryById.get(item.id);
          return {
            ...item,
            tarifa: prevMoney?.tarifa ?? null,
            importe: prevMoney?.importe ?? null
          };
        });
      } else {
        nextItems = cleaned;
      }
    } else {
      nextItems = prev.items;
    }

    const totales = calcularTotalesGuia(nextItems);
    const nextConsignatario =
      patch.consignatario !== undefined ? patch.consignatario.trim() : prev.consignatario;
    const nextExpreso = patch.expreso !== undefined ? patch.expreso.trim() : prev.expreso;
    const nextFechaEmision =
      patch.fechaEmision && ISO_DATE_RE.test(patch.fechaEmision)
        ? patch.fechaEmision
        : prev.fechaEmision;
    const nextFechaRecepcion =
      patch.fechaRecepcion === undefined
        ? prev.fechaRecepcion
        : patch.fechaRecepcion && ISO_DATE_RE.test(patch.fechaRecepcion)
          ? patch.fechaRecepcion
          : null;

    const nextValorDeclarado = esDeposito
      ? prev.valorDeclarado
      : patch.valorDeclarado !== undefined
        ? clampMonetary(patch.valorDeclarado)
        : prev.valorDeclarado;

    const nextImporteSeguro = esDeposito
      ? prev.importeSeguro
      : patch.importeSeguro !== undefined
        ? clampMonetary(patch.importeSeguro)
        : prev.importeSeguro;

    return {
      fechaEmision: nextFechaEmision,
      procedencia: patch.procedencia !== undefined ? patch.procedencia.trim() || prev.procedencia : prev.procedencia,
      destino: patch.destino !== undefined ? patch.destino.trim() : prev.destino,
      consignatario: nextConsignatario,
      expreso: nextExpreso,
      documentacionAcompania:
        patch.documentacionAcompania !== undefined
          ? patch.documentacionAcompania.trim()
          : prev.documentacionAcompania,
      observacionesGenerales:
        patch.observacionesGenerales !== undefined
          ? patch.observacionesGenerales.trim()
          : prev.observacionesGenerales,
      fechaRecepcion: nextFechaRecepcion,
      items: nextItems,
      totales,
      valorDeclarado: nextValorDeclarado,
      importeSeguro: nextImporteSeguro,
      clienteNombreNorm: normalizarTexto(nextConsignatario) || prev.clienteNombreNorm
    };
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.guiasExpreso.findIndex((g) => g.id === guiaId);
    const prev = idx >= 0 ? store.guiasExpreso[idx] : undefined;
    if (!prev) {
      throw new Error('Guía para expresos no encontrada.');
    }

    const asigPedIds = new Set(
      store.pedidoAsignaciones
        .filter((a) => a.usuarioId === session.userId)
        .map((a) => a.pedidoId)
    );
    const pedMap = new Map<string, Pedido>();
    if (prev.pedidoId) {
      const foundPed = store.pedidos.find((p) => p.id === prev.pedidoId && !p.deletedAt);
      if (foundPed) {
        pedMap.set(foundPed.id, {
          ...foundPed,
          asignaciones: store.pedidoAsignaciones.filter((a) => a.pedidoId === foundPed.id)
        });
      }
    }
    if (!isGuiaVisibleForSession(prev, session, asigPedIds, pedMap)) {
      throw new AuthError('No tenés acceso a esta guía.', 403);
    }

    const next = buildUpdatedFields(prev);
    const now = Date.now();
    const updated: GuiaExpresoRecord = {
      ...prev,
      fechaEmision: next.fechaEmision,
      procedencia: next.procedencia,
      destino: next.destino,
      consignatario: next.consignatario,
      expreso: next.expreso,
      documentacionAcompania: next.documentacionAcompania,
      observacionesGenerales: next.observacionesGenerales,
      fechaRecepcion: next.fechaRecepcion,
      items: next.items,
      totalBultos: next.totales.totalBultos,
      totalKilos: next.totales.totalKilos,
      totalImporte: next.totales.totalImporte,
      valorDeclarado: next.valorDeclarado,
      importeSeguro: next.importeSeguro,
      clienteNombreNorm: next.clienteNombreNorm,
      version: prev.version + 1,
      updatedAt: now
    };
    store.guiasExpreso[idx] = updated;

    if (prev.pedidoId) {
      const ped = store.pedidos.find((p) => p.id === prev.pedidoId && !p.deletedAt);
      if (ped) {
        const fechaHora = formatDateTimeAR(now);
        const kgTxt = next.totales.totalKilos > 0 ? ` · ${next.totales.totalKilos} kg` : '';
        ped.historial.unshift({
          fechaHora,
          usuario: session.nombre,
          rol: rolUsuarioToLabel(session.rol),
          accion: `Actualizó Guía para Expresos N° ${prev.numeroGuia} (${next.expreso || 'Sin expreso'} · ${next.totales.totalBultos} bultos${kgTxt})`
        });
        let toco = false;
        if (patch.sincronizarTransporte && next.expreso) {
          ped.transporte = next.expreso;
          toco = true;
        }
        if (
          patch.guardarEnSeguimiento &&
          (!ped.nroSeguimiento.trim() || patch.sobrescribirSeguimiento)
        ) {
          ped.nroSeguimiento = `Guía #${prev.numeroGuia}`;
          toco = true;
        }
        if (toco) ped.version += 1;
        ped.updatedAt = now;
      }
    }

    writeLocalStore(store);
    return sanitizeGuiaForRole(updated, session.rol);
  }

  const db = getDb();
  const updatedRow = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(guiasExpreso)
      .where(eq(guiasExpreso.id, guiaId))
      .for('update')
      .limit(1);
    const prevRaw = rows[0];
    if (!prevRaw) {
      throw new Error('Guía para expresos no encontrada.');
    }
    const prev = mapGuiaDbRow(prevRaw);

    if (session.rol !== 'ADMIN') {
      const asigRows = prev.pedidoId
        ? await tx
            .select()
            .from(pedidoAsignaciones)
            .where(
              and(
                eq(pedidoAsignaciones.pedidoId, prev.pedidoId),
                eq(pedidoAsignaciones.usuarioId, session.userId)
              )
            )
        : [];
      const asigPedIds = new Set(asigRows.map((a) => a.pedidoId));
      const pedMap = new Map<string, Pedido>();
      if (prev.pedidoId && !esDeposito) {
        const pedRows = await tx
          .select()
          .from(pedidos)
          .where(and(eq(pedidos.id, prev.pedidoId), isNull(pedidos.deletedAt)))
          .limit(1);
        if (pedRows[0]) {
          const rel = await fetchRelacionesPedidosExported(tx, [pedRows[0].id]);
          const mapped = mapDbRowsToPedidos(
            pedRows,
            rel.lineasRows,
            rel.historialRows,
            rel.asignacionesRows,
            rel.chequesRows,
            rel.pagosRows
          )[0];
          if (mapped) pedMap.set(mapped.id, mapped);
        }
      }
      if (!isGuiaVisibleForSession(prev, session, asigPedIds, pedMap)) {
        throw new AuthError('No tenés acceso a esta guía.', 403);
      }
    }

    const next = buildUpdatedFields(prev);
    const [saved] = await tx
      .update(guiasExpreso)
      .set({
        fechaEmision: next.fechaEmision,
        procedencia: next.procedencia,
        destino: next.destino,
        consignatario: next.consignatario,
        expreso: next.expreso,
        documentacionAcompania: next.documentacionAcompania,
        observacionesGenerales: next.observacionesGenerales,
        fechaRecepcion: next.fechaRecepcion,
        itemsJson: next.items,
        totalBultos: next.totales.totalBultos,
        totalKilos: next.totales.totalKilos.toFixed(2),
        totalImporte: next.totales.totalImporte !== null ? next.totales.totalImporte.toFixed(2) : null,
        valorDeclarado: next.valorDeclarado !== null ? next.valorDeclarado.toFixed(2) : null,
        importeSeguro: next.importeSeguro !== null ? next.importeSeguro.toFixed(2) : null,
        clienteNombreNorm: next.clienteNombreNorm,
        version: prev.version + 1,
        updatedAt: new Date()
      })
      .where(and(eq(guiasExpreso.id, guiaId), eq(guiasExpreso.version, expectedVersion)))
      .returning();

    if (!saved) {
      throw new ConflictError('Esta guía fue modificada por otro usuario. Actualizá antes de guardar.');
    }

    if (prev.pedidoId) {
      const pedRows = await tx
        .select()
        .from(pedidos)
        .where(and(eq(pedidos.id, prev.pedidoId), isNull(pedidos.deletedAt)))
        .limit(1);
      const pedRow = pedRows[0];
      if (pedRow) {
        const kgTxt = next.totales.totalKilos > 0 ? ` · ${next.totales.totalKilos} kg` : '';
        await tx.insert(pedidoHistorial).values({
          pedidoId: pedRow.id,
          usuarioId: session.userId,
          usuarioNombre: session.nombre,
          rol: rolUsuarioToLabel(session.rol),
          accion: `Actualizó Guía para Expresos N° ${prev.numeroGuia} (${next.expreso || 'Sin expreso'} · ${next.totales.totalBultos} bultos${kgTxt})`
        });
        let toco = false;
        const pedPatch: Partial<typeof pedidos.$inferInsert> = {};
        if (patch.sincronizarTransporte && next.expreso) {
          pedPatch.transporte = next.expreso;
          toco = true;
        }
        if (
          patch.guardarEnSeguimiento &&
          (!pedRow.nroSeguimiento.trim() || patch.sobrescribirSeguimiento)
        ) {
          pedPatch.nroSeguimiento = `Guía #${prev.numeroGuia}`;
          toco = true;
        }
        if (toco) {
          await tx
            .update(pedidos)
            .set({ ...pedPatch, version: pedRow.version + 1, updatedAt: new Date() })
            .where(eq(pedidos.id, pedRow.id));
        } else {
          await tx.update(pedidos).set({ updatedAt: new Date() }).where(eq(pedidos.id, pedRow.id));
        }
      }
    }

    return mapGuiaDbRow(saved);
  });

  return sanitizeGuiaForRole(updatedRow, session.rol);
};

export const anularGuiaExpresoDal = async (
  session: SessionUser,
  guiaId: string,
  expectedVersion: number,
  motivo: string
): Promise<GuiaExpresoRecord> => {
  if (isDepositoRole(session.rol)) {
    throw new AuthError('Depósito no tiene permisos para anular guías de expreso.', 403);
  }
  const motivoLimpio = motivo.trim();
  if (motivoLimpio.length < 3) {
    throw new Error('Indicá el motivo de anulación (mínimo 3 caracteres).');
  }

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.guiasExpreso.findIndex((g) => g.id === guiaId);
    const prev = idx >= 0 ? store.guiasExpreso[idx] : undefined;
    if (!prev) {
      throw new Error('Guía para expresos no encontrada.');
    }
    if (prev.estado === 'ANULADA') {
      throw new Error('Esta guía ya se encuentra anulada.');
    }
    if (prev.version !== expectedVersion) {
      throw new ConflictError('Esta guía fue modificada por otro usuario. Actualizá antes de anular.');
    }
    if (session.rol !== 'ADMIN' && prev.pedidoId) {
      const pedFound = store.pedidos.find((p) => p.id === prev.pedidoId && !p.deletedAt);
      if (pedFound) {
        const full: Pedido = {
          ...pedFound,
          asignaciones: store.pedidoAsignaciones.filter((a) => a.pedidoId === pedFound.id)
        };
        if (!isPedidoVisibleForSession(full, session)) {
          throw new AuthError('No tenés acceso a esta guía.', 403);
        }
      }
    }

    const now = Date.now();
    const updated: GuiaExpresoRecord = {
      ...prev,
      estado: 'ANULADA',
      motivoAnulacion: motivoLimpio,
      version: prev.version + 1,
      updatedAt: now
    };
    store.guiasExpreso[idx] = updated;

    if (prev.pedidoId) {
      const ped = store.pedidos.find((p) => p.id === prev.pedidoId && !p.deletedAt);
      if (ped) {
        const fechaHora = formatDateTimeAR(now);
        const prevTag = `Guía #${prev.numeroGuia}`;
        let sufijoSeguimiento = '';
        if ((ped.nroSeguimiento ?? '').trim() === prevTag) {
          const otraActiva = store.guiasExpreso
            .filter(
              (g) => g.id !== prev.id && g.pedidoId === prev.pedidoId && g.estado === 'EMITIDA'
            )
            .sort((a, b) => {
              const cmpFecha = b.createdAt - a.createdAt;
              return cmpFecha !== 0 ? cmpFecha : b.numeroGuia.localeCompare(a.numeroGuia);
            })[0];
          if (otraActiva) {
            ped.nroSeguimiento = `Guía #${otraActiva.numeroGuia}`;
            sufijoSeguimiento = ` (seguimiento restaurado a Guía #${otraActiva.numeroGuia})`;
          } else {
            ped.nroSeguimiento = '';
            sufijoSeguimiento = ' (seguimiento limpiado)';
          }
          ped.version = (ped.version ?? 1) + 1;
        }
        ped.historial.unshift({
          fechaHora,
          usuario: session.nombre,
          rol: rolUsuarioToLabel(session.rol),
          accion: `Anuló Guía para Expresos N° ${prev.numeroGuia}: ${motivoLimpio}${sufijoSeguimiento}`
        });
        ped.updatedAt = now;
      }
    }

    writeLocalStore(store);
    return sanitizeGuiaForRole(updated, session.rol);
  }

  const db = getDb();
  const updatedRow = await db.transaction(async (tx) => {
    const rows = await tx
      .select()
      .from(guiasExpreso)
      .where(eq(guiasExpreso.id, guiaId))
      .for('update')
      .limit(1);
    const prevRaw = rows[0];
    if (!prevRaw) {
      throw new Error('Guía para expresos no encontrada.');
    }
    const prev = mapGuiaDbRow(prevRaw);
    if (prev.estado === 'ANULADA') {
      throw new Error('Esta guía ya se encuentra anulada.');
    }
    if (prev.version !== expectedVersion) {
      throw new ConflictError('Esta guía fue modificada por otro usuario. Actualizá antes de anular.');
    }

    if (session.rol !== 'ADMIN' && prev.pedidoId) {
      const pedRows = await tx
        .select()
        .from(pedidos)
        .where(and(eq(pedidos.id, prev.pedidoId), isNull(pedidos.deletedAt)))
        .limit(1);
      if (pedRows[0]) {
        const rel = await fetchRelacionesPedidosExported(tx, [pedRows[0].id]);
        const mapped = mapDbRowsToPedidos(
          pedRows,
          rel.lineasRows,
          rel.historialRows,
          rel.asignacionesRows,
          rel.chequesRows,
          rel.pagosRows
        )[0];
        if (mapped && !isPedidoVisibleForSession(mapped, session)) {
          throw new AuthError('No tenés acceso a esta guía.', 403);
        }
      }
    }

    const [saved] = await tx
      .update(guiasExpreso)
      .set({
        estado: 'ANULADA',
        motivoAnulacion: motivoLimpio,
        version: prev.version + 1,
        updatedAt: new Date()
      })
      .where(and(eq(guiasExpreso.id, guiaId), eq(guiasExpreso.version, expectedVersion)))
      .returning();

    if (!saved) {
      throw new ConflictError('Esta guía fue modificada por otro usuario. Actualizá antes de anular.');
    }

    if (prev.pedidoId) {
      const [pedActual] = await tx
        .select({
          id: pedidos.id,
          nroSeguimiento: pedidos.nroSeguimiento,
          version: pedidos.version
        })
        .from(pedidos)
        .where(and(eq(pedidos.id, prev.pedidoId), isNull(pedidos.deletedAt)))
        .for('update')
        .limit(1);

      const prevTag = `Guía #${prev.numeroGuia}`;
      let sufijoSeguimiento = '';
      let nuevoSeguimiento: string | undefined;

      if (pedActual && (pedActual.nroSeguimiento ?? '').trim() === prevTag) {
        const otraActiva = await tx
          .select({ numeroGuia: guiasExpreso.numeroGuia })
          .from(guiasExpreso)
          .where(
            and(
              eq(guiasExpreso.pedidoId, prev.pedidoId),
              eq(guiasExpreso.estado, 'EMITIDA'),
              ne(guiasExpreso.id, prev.id)
            )
          )
          .orderBy(desc(guiasExpreso.createdAt), desc(guiasExpreso.numeroGuia))
          .limit(1);
        if (otraActiva[0]) {
          nuevoSeguimiento = `Guía #${otraActiva[0].numeroGuia}`;
          sufijoSeguimiento = ` (seguimiento restaurado a Guía #${otraActiva[0].numeroGuia})`;
        } else {
          nuevoSeguimiento = '';
          sufijoSeguimiento = ' (seguimiento limpiado)';
        }
      }

      await tx.insert(pedidoHistorial).values({
        pedidoId: prev.pedidoId,
        usuarioId: session.userId,
        usuarioNombre: session.nombre,
        rol: rolUsuarioToLabel(session.rol),
        accion: `Anuló Guía para Expresos N° ${prev.numeroGuia}: ${motivoLimpio}${sufijoSeguimiento}`
      });

      if (pedActual) {
        await tx
          .update(pedidos)
          .set(
            nuevoSeguimiento !== undefined
              ? {
                  nroSeguimiento: nuevoSeguimiento,
                  version: pedActual.version + 1,
                  updatedAt: new Date()
                }
              : { updatedAt: new Date() }
          )
          .where(eq(pedidos.id, prev.pedidoId));
      }
    }

    return mapGuiaDbRow(saved);
  });

  return sanitizeGuiaForRole(updatedRow, session.rol);
};
