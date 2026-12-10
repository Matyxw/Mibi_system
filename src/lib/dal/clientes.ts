import 'server-only';

import { randomUUID, timingSafeEqual } from 'node:crypto';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import { clientes, pagosOnline, pedidos, tiendaConfig } from '@/lib/db/schema';
import { normalizarCuit, validarCuit } from '@/lib/import/numeros';
import { round2 } from '@/lib/finanzas';
import type {
  ChequePedido,
  ClienteMayorista,
  ClientePublicoDTO,
  CondicionIvaCliente,
  EstadoCuentaCliente,
  PagoOnlineRecord,
  Pedido,
  SessionCliente
} from '@/lib/types';
import { AuthError, requireAdmin } from './auth';
import { mapDbRowsToPedidos, fetchRelacionesPedidosExported } from './pedidos';
import { obtenerTiendaConfigDal, revalidateTiendaConfigSafely } from './tienda-catalogo';

const UUID_TOKEN_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const normalizeInviteToken = (raw: string): string => {
  let decoded = raw;
  try {
    decoded = decodeURIComponent(raw);
  } catch {
    decoded = raw;
  }
  const cleaned = decoded
    .trim()
    .replace(/^\/+|\/+$/g, '')
    .replace(/[.,;:!?)\]]+$/g, '')
    .trim();
  return UUID_TOKEN_RE.test(cleaned) ? cleaned.toLowerCase() : cleaned;
};

export const validarTokenInvitacionTimingSafe = (
  recibido: string,
  vigente: string,
  invitacionActiva: boolean
): boolean => {
  if (!invitacionActiva) return false;
  const a = normalizeInviteToken(recibido);
  const b = normalizeInviteToken(vigente);
  if (!a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return timingSafeEqual(bufA, bufB);
};

export const toClientePublicoDTO = (c: ClienteMayorista): ClientePublicoDTO => ({
  id: c.id,
  razonSocial: c.razonSocial,
  nombreFantasia: c.nombreFantasia,
  cuit: c.cuit,
  condicionIva: c.condicionIva,
  email: c.email,
  whatsapp: c.whatsapp,
  domicilioFiscal: c.domicilioFiscal,
  domicilioEntrega: c.domicilioEntrega,
  localidad: c.localidad,
  provincia: c.provincia,
  transporteHabitual: c.transporteHabitual,
  descuentoPorc: c.descuentoPorc,
  permiteCuentaCorriente: c.permiteCuentaCorriente,
  permiteCheques: c.permiteCheques ?? false,
  plazoMaxChequesDias: c.plazoMaxChequesDias ?? null,
  estadoCuenta: c.estadoCuenta
});

const mapClienteDbRow = (r: typeof clientes.$inferSelect): ClienteMayorista => ({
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
  vendedorAsignado: r.vendedorAsignado,
  descuentoPorc: Number(r.descuentoPorc) || 0,
  permiteCuentaCorriente: r.permiteCuentaCorriente,
  permiteCheques: r.permiteCheques ?? false,
  plazoMaxChequesDias: r.plazoMaxChequesDias ?? null,
  estadoCuenta: r.estadoCuenta,
  registradoConToken: r.registradoConToken,
  passwordHash: r.passwordHash,
  tokenVersion: r.tokenVersion,
  notasInternas: r.notasInternas,
  createdAt: r.createdAt.getTime(),
  updatedAt: r.updatedAt.getTime()
});

export class ClienteConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ClienteConflictError';
  }
}

export class InvitacionInvalidaError extends Error {
  constructor(message = 'Este enlace de invitación no está vigente.') {
    super(message);
    this.name = 'InvitacionInvalidaError';
  }
}

export const verificarInvitacionMayoristaDal = async (
  token: string
): Promise<{
  valida: boolean;
  whatsappComercial: string;
  emailComercial: string;
}> => {
  const cfg = await obtenerTiendaConfigDal({ bypassCache: true });
  const valida = validarTokenInvitacionTimingSafe(
    token,
    cfg.tokenInvitacionMayorista,
    cfg.invitacionActiva
  );
  return {
    valida,
    whatsappComercial: cfg.whatsappComercial,
    emailComercial: cfg.emailComercial
  };
};

export interface RegistrarClientePorInvitacionInput {
  inviteToken: string;
  razonSocial: string;
  nombreFantasia: string;
  cuit: string;
  condicionIva: CondicionIvaCliente;
  email: string;
  password: string;
  whatsapp: string;
  domicilioFiscal?: string;
  domicilioEntrega: string;
  localidad: string;
  provincia: string;
  transporteHabitual?: string;
}

export const registrarClientePorInvitacionDal = async (
  input: RegistrarClientePorInvitacionInput
): Promise<{
  cliente: ClientePublicoDTO;
  session: SessionCliente | null;
  autoApproved: boolean;
}> => {
  const cfg = await obtenerTiendaConfigDal({ bypassCache: true });
  if (
    !validarTokenInvitacionTimingSafe(
      input.inviteToken,
      cfg.tokenInvitacionMayorista,
      cfg.invitacionActiva
    )
  ) {
    throw new InvitacionInvalidaError('Este enlace de invitación ya no está vigente o fue pausado.');
  }

  const cuitDigits = normalizarCuit(input.cuit);
  if (!validarCuit(cuitDigits)) {
    throw new Error('El CUIT ingresado no es válido (debe tener 11 dígitos con dígito verificador correcto).');
  }

  const emailNorm = input.email.trim().toLowerCase();
  if (!emailNorm.includes('@')) {
    throw new Error('Ingresá un email comercial válido.');
  }
  if (input.password.trim().length < 8) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }

  const passwordHash = hashPassword(input.password);
  const estadoInicial: EstadoCuentaCliente = cfg.autoAprobarPorInvitacion ? 'APROBADO' : 'PENDIENTE';
  const now = Date.now();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    if (store.clientes.some((c) => c.cuit === cuitDigits)) {
      throw new ClienteConflictError('Ya existe una cuenta registrada con ese CUIT.');
    }
    if (store.clientes.some((c) => c.email.toLowerCase() === emailNorm)) {
      throw new ClienteConflictError('Ya existe una cuenta registrada con ese email.');
    }

    const nuevo: ClienteMayorista = {
      id: randomUUID(),
      razonSocial: input.razonSocial.trim(),
      nombreFantasia: input.nombreFantasia.trim() || input.razonSocial.trim(),
      cuit: cuitDigits,
      condicionIva: input.condicionIva,
      email: emailNorm,
      whatsapp: input.whatsapp.trim(),
      domicilioFiscal: (input.domicilioFiscal ?? input.domicilioEntrega).trim(),
      domicilioEntrega: input.domicilioEntrega.trim(),
      localidad: input.localidad.trim(),
      provincia: input.provincia.trim(),
      transporteHabitual: (input.transporteHabitual ?? '').trim(),
      vendedorAsignado: 'Administración',
      descuentoPorc: 0,
      permiteCuentaCorriente: false,
      permiteCheques: false,
      plazoMaxChequesDias: null,
      estadoCuenta: estadoInicial,
      registradoConToken: normalizeInviteToken(input.inviteToken),
      passwordHash,
      tokenVersion: 1,
      notasInternas: '',
      createdAt: now,
      updatedAt: now
    };

    store.clientes.unshift(nuevo);
    writeLocalStore(store);

    const session: SessionCliente | null =
      estadoInicial === 'APROBADO'
        ? {
            scope: 'CLIENTE',
            clienteId: nuevo.id,
            email: nuevo.email,
            nombreFantasia: nuevo.nombreFantasia,
            razonSocial: nuevo.razonSocial,
            cuit: nuevo.cuit,
            descuentoPorc: nuevo.descuentoPorc,
            permiteCuentaCorriente: nuevo.permiteCuentaCorriente,
            tokenVersion: nuevo.tokenVersion
          }
        : null;

    return {
      cliente: toClientePublicoDTO(nuevo),
      session,
      autoApproved: estadoInicial === 'APROBADO'
    };
  }

  const db = getDb();
  const existentes = await db
    .select({ id: clientes.id, cuit: clientes.cuit, email: clientes.email })
    .from(clientes)
    .where(or(eq(clientes.cuit, cuitDigits), eq(clientes.email, emailNorm)));

  if (existentes.some((e) => e.cuit === cuitDigits)) {
    throw new ClienteConflictError('Ya existe una cuenta registrada con ese CUIT.');
  }
  if (existentes.some((e) => e.email.toLowerCase() === emailNorm)) {
    throw new ClienteConflictError('Ya existe una cuenta registrada con ese email.');
  }

  const [created] = await db
    .insert(clientes)
    .values({
      razonSocial: input.razonSocial.trim(),
      nombreFantasia: input.nombreFantasia.trim() || input.razonSocial.trim(),
      cuit: cuitDigits,
      condicionIva: input.condicionIva,
      email: emailNorm,
      whatsapp: input.whatsapp.trim(),
      domicilioFiscal: (input.domicilioFiscal ?? input.domicilioEntrega).trim(),
      domicilioEntrega: input.domicilioEntrega.trim(),
      localidad: input.localidad.trim(),
      provincia: input.provincia.trim(),
      transporteHabitual: (input.transporteHabitual ?? '').trim(),
      vendedorAsignado: 'Administración',
      descuentoPorc: '0.00',
      permiteCuentaCorriente: false,
      permiteCheques: false,
      plazoMaxChequesDias: null,
      estadoCuenta: estadoInicial,
      registradoConToken: normalizeInviteToken(input.inviteToken),
      passwordHash,
      tokenVersion: 1,
      notasInternas: ''
    })
    .returning();

  if (!created) {
    throw new Error('No se pudo crear la cuenta mayorista.');
  }

  const mapped = mapClienteDbRow(created);
  const session: SessionCliente | null =
    mapped.estadoCuenta === 'APROBADO'
      ? {
          scope: 'CLIENTE',
          clienteId: mapped.id,
          email: mapped.email,
          nombreFantasia: mapped.nombreFantasia,
          razonSocial: mapped.razonSocial,
          cuit: mapped.cuit,
          descuentoPorc: mapped.descuentoPorc,
          permiteCuentaCorriente: mapped.permiteCuentaCorriente,
          tokenVersion: mapped.tokenVersion
        }
      : null;

  return {
    cliente: toClientePublicoDTO(mapped),
    session,
    autoApproved: mapped.estadoCuenta === 'APROBADO'
  };
};

export type LoginClienteResult =
  | { ok: true; cliente: ClientePublicoDTO; session: SessionCliente }
  | { ok: false; code: 'INVALID_CREDENTIALS' | 'CUENTA_PENDIENTE' | 'CUENTA_SUSPENDIDA' };

export const autenticarClienteDal = async (
  identificadorRaw: string,
  passwordRaw: string
): Promise<LoginClienteResult> => {
  const ident = identificadorRaw.trim().toLowerCase();
  const digits = normalizarCuit(identificadorRaw);
  const password = passwordRaw.trim();
  if (!ident || !password) {
    return { ok: false, code: 'INVALID_CREDENTIALS' };
  }

  let encontrado: ClienteMayorista | null = null;
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    encontrado =
      store.clientes.find(
        (c) => c.email.toLowerCase() === ident || (digits.length === 11 && c.cuit === digits)
      ) ?? null;
  } else {
    const db = getDb();
    const rows = await db
      .select()
      .from(clientes)
      .where(
        digits.length === 11
          ? or(eq(clientes.email, ident), eq(clientes.cuit, digits))
          : eq(clientes.email, ident)
      )
      .limit(1);
    encontrado = rows[0] ? mapClienteDbRow(rows[0]) : null;
  }

  if (!encontrado || !verifyPassword(password, encontrado.passwordHash)) {
    return { ok: false, code: 'INVALID_CREDENTIALS' };
  }
  if (encontrado.estadoCuenta === 'PENDIENTE') {
    return { ok: false, code: 'CUENTA_PENDIENTE' };
  }
  if (encontrado.estadoCuenta === 'SUSPENDIDO') {
    return { ok: false, code: 'CUENTA_SUSPENDIDA' };
  }

  return {
    ok: true,
    cliente: toClientePublicoDTO(encontrado),
    session: {
      scope: 'CLIENTE',
      clienteId: encontrado.id,
      email: encontrado.email,
      nombreFantasia: encontrado.nombreFantasia,
      razonSocial: encontrado.razonSocial,
      cuit: encontrado.cuit,
      descuentoPorc: encontrado.descuentoPorc,
      permiteCuentaCorriente: encontrado.permiteCuentaCorriente,
      tokenVersion: encontrado.tokenVersion
    }
  };
};

export const verifyActiveClienteSession = async (
  tokenSession: SessionCliente
): Promise<{ session: SessionCliente; cliente: ClientePublicoDTO } | null> => {
  let c: ClienteMayorista | null = null;
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    c = store.clientes.find((x) => x.id === tokenSession.clienteId) ?? null;
  } else {
    const db = getDb();
    const rows = await db
      .select()
      .from(clientes)
      .where(eq(clientes.id, tokenSession.clienteId))
      .limit(1);
    c = rows[0] ? mapClienteDbRow(rows[0]) : null;
  }

  if (!c || c.estadoCuenta !== 'APROBADO' || c.tokenVersion !== tokenSession.tokenVersion) {
    return null;
  }

  return {
    cliente: toClientePublicoDTO(c),
    session: {
      scope: 'CLIENTE',
      clienteId: c.id,
      email: c.email,
      nombreFantasia: c.nombreFantasia,
      razonSocial: c.razonSocial,
      cuit: c.cuit,
      descuentoPorc: c.descuentoPorc,
      permiteCuentaCorriente: c.permiteCuentaCorriente,
      tokenVersion: c.tokenVersion
    }
  };
};

export const obtenerClientePorIdInternalDal = async (
  clienteId: string
): Promise<ClienteMayorista | null> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    return store.clientes.find((c) => c.id === clienteId) ?? null;
  }
  const db = getDb();
  const rows = await db.select().from(clientes).where(eq(clientes.id, clienteId)).limit(1);
  return rows[0] ? mapClienteDbRow(rows[0]) : null;
};

export const actualizarPerfilClienteDal = async (
  clienteId: string,
  patch: {
    whatsapp?: string;
    domicilioEntrega?: string;
    localidad?: string;
    provincia?: string;
    transporteHabitual?: string;
  }
): Promise<ClientePublicoDTO> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const c = store.clientes.find((x) => x.id === clienteId);
    if (!c) throw new AuthError('Cliente no encontrado.', 404);
    Object.assign(c, {
      ...(patch.whatsapp !== undefined ? { whatsapp: patch.whatsapp.trim() } : {}),
      ...(patch.domicilioEntrega !== undefined
        ? { domicilioEntrega: patch.domicilioEntrega.trim() }
        : {}),
      ...(patch.localidad !== undefined ? { localidad: patch.localidad.trim() } : {}),
      ...(patch.provincia !== undefined ? { provincia: patch.provincia.trim() } : {}),
      ...(patch.transporteHabitual !== undefined
        ? { transporteHabitual: patch.transporteHabitual.trim() }
        : {}),
      updatedAt: Date.now()
    });
    writeLocalStore(store);
    return toClientePublicoDTO(c);
  }

  const db = getDb();
  const [updated] = await db
    .update(clientes)
    .set({
      ...(patch.whatsapp !== undefined ? { whatsapp: patch.whatsapp.trim() } : {}),
      ...(patch.domicilioEntrega !== undefined
        ? { domicilioEntrega: patch.domicilioEntrega.trim() }
        : {}),
      ...(patch.localidad !== undefined ? { localidad: patch.localidad.trim() } : {}),
      ...(patch.provincia !== undefined ? { provincia: patch.provincia.trim() } : {}),
      ...(patch.transporteHabitual !== undefined
        ? { transporteHabitual: patch.transporteHabitual.trim() }
        : {}),
      updatedAt: new Date()
    })
    .where(eq(clientes.id, clienteId))
    .returning();

  if (!updated) throw new AuthError('Cliente no encontrado.', 404);
  return toClientePublicoDTO(mapClienteDbRow(updated));
};

export interface PedidoClientePortalDTO {
  id: string;
  numeroPedido: string;
  fechaPedido: string;
  despachoPrevisto: string;
  subtotalNeto: number;
  descuentoPorc: number;
  montoDescuento: number;
  baseImponible: number;
  iva21: number;
  totalFacturado: number;
  montoAbonado: number;
  saldoPendiente: number;
  medioPago: Pedido['medioPago'];
  estadoPago: Pedido['estadoPago'];
  estadoArmado: Pedido['estadoArmado'];
  estadoEnvio: Pedido['estadoEnvio'];
  transporte: string;
  nroSeguimiento: string;
  lineas: Pedido['lineas'];
  cheques: ChequePedido[];
  pagosOnline: Array<{
    id: string;
    metodo: PagoOnlineRecord['metodo'];
    tramoNumero: number;
    tramosTotales: number;
    monto: number;
    estado: PagoOnlineRecord['estado'];
  }>;
}

export const listarPedidosClienteDal = async (
  clienteId: string
): Promise<PedidoClientePortalDTO[]> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const propios = store.pedidos
      .filter((p) => !p.deletedAt && p.clienteId === clienteId)
      .sort((a, b) => b.createdAt - a.createdAt);

    return propios.map((p) => {
      const pagos = store.pagosOnline
        .filter((po) => po.pedidoId === p.id)
        .sort((a, b) => a.tramoNumero - b.tramoNumero)
        .map((po) => ({
          id: po.id,
          metodo: po.metodo,
          tramoNumero: po.tramoNumero,
          tramosTotales: po.tramosTotales,
          monto: po.monto,
          estado: po.estado
        }));
      return {
        id: p.id,
        numeroPedido: p.numeroPedido,
        fechaPedido: p.fechaPedido,
        despachoPrevisto: p.despachoPrevisto,
        subtotalNeto: p.subtotalNeto,
        descuentoPorc: p.descuentoPorc,
        montoDescuento: p.montoDescuento,
        baseImponible: p.baseImponible,
        iva21: p.iva21,
        totalFacturado: p.totalFacturado,
        montoAbonado: p.montoAbonado,
        saldoPendiente: p.saldoPendiente,
        medioPago: p.medioPago,
        estadoPago: p.estadoPago,
        estadoArmado: p.estadoArmado,
        estadoEnvio: p.estadoEnvio,
        transporte: p.transporte,
        nroSeguimiento: p.nroSeguimiento,
        lineas: p.lineas,
        cheques: p.cheques ?? [],
        pagosOnline: pagos
      };
    });
  }

  const db = getDb();
  const pedidoRows = await db
    .select()
    .from(pedidos)
    .where(and(eq(pedidos.clienteId, clienteId), isNull(pedidos.deletedAt)))
    .orderBy(desc(pedidos.createdAt));

  if (pedidoRows.length === 0) return [];
  const ids = pedidoRows.map((p) => p.id);
  const [relaciones, pagosRows] = await Promise.all([
    fetchRelacionesPedidosExported(db, ids),
    db.select().from(pagosOnline).where(inArray(pagosOnline.pedidoId, ids))
  ]);

  const mapped = mapDbRowsToPedidos(
    pedidoRows,
    relaciones.lineasRows,
    relaciones.historialRows,
    relaciones.asignacionesRows,
    relaciones.chequesRows,
    relaciones.pagosRows
  );

  const pagosByPed = new Map<string, PedidoClientePortalDTO['pagosOnline']>();
  for (const pr of pagosRows) {
    const arr = pagosByPed.get(pr.pedidoId) ?? [];
    arr.push({
      id: pr.id,
      metodo: pr.metodo,
      tramoNumero: pr.tramoNumero,
      tramosTotales: pr.tramosTotales,
      monto: Number(pr.monto) || 0,
      estado: pr.estado
    });
    pagosByPed.set(pr.pedidoId, arr);
  }

  return mapped.map((p) => ({
    id: p.id,
    numeroPedido: p.numeroPedido,
    fechaPedido: p.fechaPedido,
    despachoPrevisto: p.despachoPrevisto,
    subtotalNeto: p.subtotalNeto,
    descuentoPorc: p.descuentoPorc,
    montoDescuento: p.montoDescuento,
    baseImponible: p.baseImponible,
    iva21: p.iva21,
    totalFacturado: p.totalFacturado,
    montoAbonado: p.montoAbonado,
    saldoPendiente: p.saldoPendiente,
    medioPago: p.medioPago,
    estadoPago: p.estadoPago,
    estadoArmado: p.estadoArmado,
    estadoEnvio: p.estadoEnvio,
    transporte: p.transporte,
    nroSeguimiento: p.nroSeguimiento,
    lineas: p.lineas,
    cheques: p.cheques ?? [],
    pagosOnline: (pagosByPed.get(p.id) ?? []).sort((a, b) => a.tramoNumero - b.tramoNumero)
  }));
};

export interface ClienteAdminDTO extends ClientePublicoDTO {
  vendedorAsignado: string;
  notasInternas: string;
  registradoConToken: string;
  cantidadPedidos: number;
  totalComprado: number;
  createdAt: number;
  updatedAt: number;
}

export const listarClientesAdminDal = async (): Promise<ClienteAdminDTO[]> => {
  await requireAdmin();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    return store.clientes
      .map((c) => {
        const peds = store.pedidos.filter((p) => !p.deletedAt && p.clienteId === c.id);
        return {
          ...toClientePublicoDTO(c),
          vendedorAsignado: c.vendedorAsignado,
          notasInternas: c.notasInternas,
          registradoConToken: c.registradoConToken,
          cantidadPedidos: peds.length,
          totalComprado: round2(peds.reduce((acc, p) => acc + p.totalFacturado, 0)),
          createdAt: c.createdAt,
          updatedAt: c.updatedAt
        };
      })
      .sort((a, b) => b.createdAt - a.createdAt);
  }

  const db = getDb();
  const [cliRows, pedRows] = await Promise.all([
    db.select().from(clientes).orderBy(desc(clientes.createdAt)),
    db
      .select({
        clienteId: pedidos.clienteId,
        totalFacturado: pedidos.totalFacturado
      })
      .from(pedidos)
      .where(isNull(pedidos.deletedAt))
  ]);

  const stats = new Map<string, { count: number; total: number }>();
  for (const p of pedRows) {
    if (!p.clienteId) continue;
    const cur = stats.get(p.clienteId) ?? { count: 0, total: 0 };
    cur.count += 1;
    cur.total = round2(cur.total + (Number(p.totalFacturado) || 0));
    stats.set(p.clienteId, cur);
  }

  return cliRows.map((r) => {
    const c = mapClienteDbRow(r);
    const st = stats.get(c.id) ?? { count: 0, total: 0 };
    return {
      ...toClientePublicoDTO(c),
      vendedorAsignado: c.vendedorAsignado,
      notasInternas: c.notasInternas,
      registradoConToken: c.registradoConToken,
      cantidadPedidos: st.count,
      totalComprado: st.total,
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    };
  });
};

export interface ActualizarClienteAdminInput {
  descuentoPorc?: number;
  permiteCuentaCorriente?: boolean;
  permiteCheques?: boolean;
  plazoMaxChequesDias?: number | null;
  estadoCuenta?: EstadoCuentaCliente;
  vendedorAsignado?: string;
  notasInternas?: string;
}

export const actualizarClienteAdminDal = async (
  clienteId: string,
  patch: ActualizarClienteAdminInput
): Promise<ClienteAdminDTO> => {
  await requireAdmin();

  const normalizePlazo = (val: number | null | undefined): number | null => {
    if (val === null || val === undefined || !Number.isFinite(val)) return null;
    return Math.max(1, Math.min(180, Math.trunc(val)));
  };

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const c = store.clientes.find((x) => x.id === clienteId);
    if (!c) throw new Error('Cliente mayorista no encontrado.');

    const nextEstado = patch.estadoCuenta ?? c.estadoCuenta;
    const debeRevocarSesion = nextEstado !== 'APROBADO' && nextEstado !== c.estadoCuenta;

    Object.assign(c, {
      ...(patch.descuentoPorc !== undefined
        ? { descuentoPorc: round2(Math.max(0, Math.min(100, patch.descuentoPorc))) }
        : {}),
      ...(patch.permiteCuentaCorriente !== undefined
        ? { permiteCuentaCorriente: patch.permiteCuentaCorriente }
        : {}),
      ...(patch.permiteCheques !== undefined
        ? { permiteCheques: patch.permiteCheques }
        : {}),
      ...(patch.plazoMaxChequesDias !== undefined
        ? { plazoMaxChequesDias: normalizePlazo(patch.plazoMaxChequesDias) }
        : {}),
      estadoCuenta: nextEstado,
      ...(patch.vendedorAsignado !== undefined
        ? { vendedorAsignado: patch.vendedorAsignado.trim() }
        : {}),
      ...(patch.notasInternas !== undefined ? { notasInternas: patch.notasInternas.trim() } : {}),
      tokenVersion: debeRevocarSesion ? c.tokenVersion + 1 : c.tokenVersion,
      updatedAt: Date.now()
    });
    writeLocalStore(store);

    const peds = store.pedidos.filter((p) => !p.deletedAt && p.clienteId === c.id);
    return {
      ...toClientePublicoDTO(c),
      vendedorAsignado: c.vendedorAsignado,
      notasInternas: c.notasInternas,
      registradoConToken: c.registradoConToken,
      cantidadPedidos: peds.length,
      totalComprado: round2(peds.reduce((acc, p) => acc + p.totalFacturado, 0)),
      createdAt: c.createdAt,
      updatedAt: c.updatedAt
    };
  }

  const db = getDb();
  const rows = await db.select().from(clientes).where(eq(clientes.id, clienteId)).limit(1);
  const actual = rows[0] ? mapClienteDbRow(rows[0]) : null;
  if (!actual) throw new Error('Cliente mayorista no encontrado.');

  const nextEstado = patch.estadoCuenta ?? actual.estadoCuenta;
  const debeRevocarSesion = nextEstado !== 'APROBADO' && nextEstado !== actual.estadoCuenta;

  const [updated] = await db
    .update(clientes)
    .set({
      ...(patch.descuentoPorc !== undefined
        ? { descuentoPorc: round2(Math.max(0, Math.min(100, patch.descuentoPorc))).toFixed(2) }
        : {}),
      ...(patch.permiteCuentaCorriente !== undefined
        ? { permiteCuentaCorriente: patch.permiteCuentaCorriente }
        : {}),
      ...(patch.permiteCheques !== undefined
        ? { permiteCheques: patch.permiteCheques }
        : {}),
      ...(patch.plazoMaxChequesDias !== undefined
        ? { plazoMaxChequesDias: normalizePlazo(patch.plazoMaxChequesDias) }
        : {}),
      estadoCuenta: nextEstado,
      ...(patch.vendedorAsignado !== undefined
        ? { vendedorAsignado: patch.vendedorAsignado.trim() }
        : {}),
      ...(patch.notasInternas !== undefined ? { notasInternas: patch.notasInternas.trim() } : {}),
      tokenVersion: debeRevocarSesion ? actual.tokenVersion + 1 : actual.tokenVersion,
      updatedAt: new Date()
    })
    .where(eq(clientes.id, clienteId))
    .returning();

  const fresh = mapClienteDbRow(updated!);
  const lista = await listarClientesAdminDal();
  return lista.find((x) => x.id === fresh.id)!;
};

export const rotarTokenInvitacionDal = async (): Promise<string> => {
  await requireAdmin();
  const nuevoToken = randomUUID();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    store.tiendaConfig.tokenInvitacionMayorista = nuevoToken;
    store.tiendaConfig.updatedAt = Date.now();
    writeLocalStore(store);
    revalidateTiendaConfigSafely();
    return nuevoToken;
  }

  await obtenerTiendaConfigDal({ bypassCache: true });
  const db = getDb();
  await db
    .update(tiendaConfig)
    .set({ tokenInvitacionMayorista: nuevoToken, updatedAt: new Date() })
    .where(eq(tiendaConfig.id, 1));
  revalidateTiendaConfigSafely();
  return nuevoToken;
};

export const toggleInvitacionActivaDal = async (activa: boolean): Promise<boolean> => {
  await requireAdmin();
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    store.tiendaConfig.invitacionActiva = activa;
    store.tiendaConfig.updatedAt = Date.now();
    writeLocalStore(store);
    revalidateTiendaConfigSafely();
    return activa;
  }

  await obtenerTiendaConfigDal({ bypassCache: true });
  const db = getDb();
  await db
    .update(tiendaConfig)
    .set({ invitacionActiva: activa, updatedAt: new Date() })
    .where(eq(tiendaConfig.id, 1));
  revalidateTiendaConfigSafely();
  return activa;
};
