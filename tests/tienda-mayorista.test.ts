import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';

const mockCookieJar = new Map<string, string>();

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: (name: string) => {
      const value = mockCookieJar.get(name);
      return value !== undefined ? { name, value } : undefined;
    },
    set: (name: string, value: string, opts?: { maxAge?: number }) => {
      if (!value || opts?.maxAge === 0) {
        mockCookieJar.delete(name);
      } else {
        mockCookieJar.set(name, value);
      }
    }
  }),
  headers: async () => new Headers()
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: () => {}
}));

import sharp from 'sharp';
import { POST as loginClientePost } from '@/app/api/tienda/auth/login/route';
import { POST as registerClientePost } from '@/app/api/tienda/auth/register/route';
import { PATCH as patchMiCuentaRoute } from '@/app/api/tienda/mi-cuenta/route';
import { POST as checkoutPost } from '@/app/api/tienda/checkout/route';
import { POST as postComprobanteRoute } from '@/app/api/tienda/cheques/[chequeId]/comprobante/route';
import { GET as getComprobanteRoute } from '@/app/api/cheques/[chequeId]/comprobante/route';
import { POST as webhookPost } from '@/app/api/webhooks/pagos/[proveedor]/route';
import {
  clearClienteSessionCookie,
  getClienteSessionFromCookies,
  requireClienteSession,
  setClienteSessionCookie
} from '@/lib/auth/cliente-session';
import {
  getClienteSessionCookieName,
  getSessionCookieName,
  signClienteSessionToken
} from '@/lib/auth/jwt';
import { clearSessionCookie, getSessionFromCookies, setSessionCookie } from '@/lib/auth/session';
import { AuthError, requireSession } from '@/lib/dal/auth';
import { crearProductoCatalogoDal, editarProductoCatalogoDal } from '@/lib/dal/catalogo';
import {
  obtenerComprobanteChequeParaDescargaDal,
  subirComprobanteChequeClienteDal
} from '@/lib/dal/cheques-comprobantes';
import {
  actualizarClienteAdminDal,
  autenticarClienteDal,
  listarClientesAdminDal,
  normalizeInviteToken,
  rotarTokenInvitacionDal,
  toggleInvitacionActivaDal,
  verificarInvitacionMayoristaDal
} from '@/lib/dal/clientes';
import {
  actualizarClienteAdminAction,
  actualizarTiendaConfigAction,
  guardarProductoTiendaAdminAction,
  listarClientesAdminAction
} from '@/app/actions/tienda-admin-actions';
import { pruneExpiredBuckets } from '@/lib/auth/rate-limit';
import {
  actualizarEstadoChequeDal,
  confirmarChequesRecibidosPedidoDal,
  eliminarChequePedidoDal,
  enviarPedidosACuentasDal,
  listarPedidosDal,
  patchPedidoDal,
  restorePedidosDal,
  softDeletePedidosDal
} from '@/lib/dal/pedidos';
import {
  actualizarTiendaConfigDal,
  guardarProductoTiendaAdminDal,
  listarCatalogoTiendaDal,
  obtenerTiendaConfigDal,
  seedCatalogoTiendaInternal
} from '@/lib/dal/tienda-catalogo';
import {
  CheckoutError,
  crearPedidoDesdeTiendaDal,
  liberarReservasExpiradasDal,
  obtenerCheckoutPedidoClienteDal,
  obtenerEstadoPagoClienteDal,
  procesarWebhookPagoDal,
  regenerarPagoExpiradoDal
} from '@/lib/dal/tienda-checkout';
import { buildDefaultTiendaConfig, readLocalStore, writeLocalStore } from '@/lib/db';
import { escapeHtml } from '@/lib/notificaciones/email';
import { generarBufferHojaDeposito } from '@/lib/excel-exporter';
import {
  addDaysISO,
  calcularTramosPagoQr,
  fromCents,
  getTodayISO,
  resumirChequesPedido,
  round2,
  toCents
} from '@/lib/finanzas';
import { validarCuit } from '@/lib/import/numeros';
import { getPaymentAdapter, getSimuladorWebhookSecret, signWebhookHmac } from '@/lib/pagos/adapter';
import { generarQrSvg } from '@/lib/pagos/qr-svg';
import {
  getComprobanteStorage,
  signAwsSigV4Headers,
  StorageNotConfiguredError
} from '@/lib/storage/comprobantes-storage';
import { middleware } from '@/middleware';

const DEFAULT_INVITE_TOKEN = '6978ce8e-8e86-422f-a2d3-840d290c2115';
const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const DEPOSITO_ID = '00000000-0000-4000-8000-000000000006';
const CHALECO_SHARK_GRUPO = '6504-6505';

let tempStoreFile = '';
let savedDbUrl: string | undefined;
let ipCounter = 1;

const makeValidCuit = (seed: number): string => {
  const weights = [5, 4, 3, 2, 7, 6, 5, 4, 3, 2];
  let n = 70000000 + seed * 10;
  while (true) {
    const base = `30${String(n).padStart(8, '0').slice(0, 8)}`;
    let sum = 0;
    for (let i = 0; i < 10; i++) {
      sum += Number(base[i]) * weights[i]!;
    }
    const rem = sum % 11;
    const dv = rem === 0 ? 0 : 11 - rem;
    if (dv !== 10) {
      const cuit = `${base.slice(0, 2)}-${base.slice(2)}-${dv}`;
      if (validarCuit(cuit)) return cuit;
    }
    n += 1;
  }
};

const setAdminErpSession = async () => {
  await setSessionCookie({
    userId: ADMIN_ID,
    username: 'admin',
    nombre: 'Administración',
    rol: 'ADMIN',
    tokenVersion: 1
  });
};

const setDepositoErpSession = async () => {
  await setSessionCookie({
    userId: DEPOSITO_ID,
    username: 'deposito',
    nombre: 'Depósito',
    rol: 'DEPOSITO',
    tokenVersion: 1
  });
};

const makeJsonPostRequest = (
  url: string,
  body: unknown,
  extraHeaders: Record<string, string> = {}
): NextRequest => {
  const parsed = new URL(url);
  return new NextRequest(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      host: parsed.host,
      origin: parsed.origin,
      'sec-fetch-site': 'same-origin',
      'x-forwarded-for': `10.20.${Math.floor(ipCounter / 200)}.${(ipCounter++ % 200) + 1}`,
      ...extraHeaders
    },
    body: JSON.stringify(body)
  });
};

const registrarMayoristaDePrueba = async (opts: {
  email: string;
  cuit: string;
  nombreFantasia?: string;
  inviteToken?: string;
}) => {
  const req = makeJsonPostRequest('http://localhost:3000/api/tienda/auth/register', {
    inviteToken: opts.inviteToken ?? DEFAULT_INVITE_TOKEN,
    razonSocial: `${opts.nombreFantasia ?? 'Comercio'} S.R.L.`,
    nombreFantasia: opts.nombreFantasia ?? 'Comercio Test',
    cuit: opts.cuit,
    condicionIva: 'RI',
    email: opts.email,
    password: 'ClaveSegura2026',
    whatsapp: '11-5555-8888',
    domicilioEntrega: 'Av. Libertador 1234',
    localidad: 'Vicente López',
    provincia: 'Buenos Aires',
    transporteHabitual: 'Andreani'
  });
  const res = await registerClientePost(req);
  const payload = (await res.json()) as {
    ok: boolean;
    data?: { autoLogin: boolean; redirectTo: string; cliente: { id: string } };
    code?: string;
    error?: string;
  };
  return { status: res.status, payload };
};

const activarSesionCliente = async (
  cliente: Awaited<ReturnType<typeof requireClienteSession>>['cliente']
) => {
  const full = readLocalStore().clientes.find((c) => c.id === cliente.id);
  await setClienteSessionCookie({
    scope: 'CLIENTE',
    clienteId: cliente.id,
    email: cliente.email,
    razonSocial: cliente.razonSocial,
    nombreFantasia: cliente.nombreFantasia,
    cuit: cliente.cuit,
    descuentoPorc: cliente.descuentoPorc,
    permiteCuentaCorriente: cliente.permiteCuentaCorriente,
    tokenVersion: full?.tokenVersion ?? 1
  });
};

const registrarYHabilitarChequesMayorista = async (opts: {
  email: string;
  cuit: string;
  nombreFantasia?: string;
  plazoMaxChequesDias?: number | null;
}) => {
  await registrarMayoristaDePrueba(opts);
  const { cliente } = await requireClienteSession();
  await setAdminErpSession();
  await actualizarClienteAdminDal(cliente.id, {
    permiteCheques: true,
    ...(opts.plazoMaxChequesDias !== undefined
      ? { plazoMaxChequesDias: opts.plazoMaxChequesDias }
      : {})
  });
  await clearSessionCookie();
  await activarSesionCliente(cliente);
  return cliente;
};

describe('MIBI Tienda Online Mayorista B2B — Inventario Atómico, Pagos, Seguridad y ERP', () => {
  beforeAll(() => {
    savedDbUrl = process.env.DATABASE_URL;
    delete process.env.DATABASE_URL;
    delete process.env.DIRECT_URL;
    process.env.MIBI_PAYMENT_PROVIDER = 'SIMULADOR';
    process.env.ALLOW_PAYMENT_SIMULATOR = 'true';

    tempStoreFile = path.join(
      os.tmpdir(),
      `mibi-tienda-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.json`
    );
    process.env.MIBI_LOCAL_STORE_FILE = tempStoreFile;
  });

  afterAll(() => {
    if (tempStoreFile && fs.existsSync(tempStoreFile)) {
      fs.unlinkSync(tempStoreFile);
    }
    delete process.env.MIBI_LOCAL_STORE_FILE;
    if (savedDbUrl !== undefined) process.env.DATABASE_URL = savedDbUrl;
  });

  beforeEach(async () => {
    mockCookieJar.clear();
    if (fs.existsSync(tempStoreFile)) {
      fs.unlinkSync(tempStoreFile);
    }
    readLocalStore();
    await seedCatalogoTiendaInternal(40);
  });

  it('1. Seed idempotente crea catálogo completo (81 grupos oficiales) y preserva stock existente al re-seedear', async () => {
    const catalogo1 = await listarCatalogoTiendaDal({ incluirOcultos: true });
    expect(catalogo1.length).toBeGreaterThanOrEqual(81);

    await setAdminErpSession();
    await guardarProductoTiendaAdminDal({
      idGrupo: CHALECO_SHARK_GRUPO,
      variantesStock: [{ codigo: '6504', stockActual: 17 }]
    });

    await seedCatalogoTiendaInternal(40);
    const catalogo2 = await listarCatalogoTiendaDal({ incluirOcultos: true });
    const chaleco = catalogo2.find((p) => p.idGrupo === CHALECO_SHARK_GRUPO);
    expect(chaleco?.variantes.find((v) => v.codigo === '6504')?.stockActual).toBe(17);
  });

  it('2. Redirección legacy /account/register/wholesale/[token] y aislamiento dual-zone TIENDA_HOST', async () => {
    const legacyReq = new NextRequest(
      `http://localhost:3000/account/register/wholesale/${DEFAULT_INVITE_TOKEN}`
    );
    const legacyRes = await middleware(legacyReq);
    expect(legacyRes.status).toBe(307);
    expect(legacyRes.headers.get('location')).toContain(`/tienda/invitacion/${DEFAULT_INVITE_TOKEN}`);

    await registrarMayoristaDePrueba({
      email: 'mw@mibi.ar',
      cuit: makeValidCuit(102)
    });
    const clienteCookieVal = mockCookieJar.get(getClienteSessionCookieName())!;

    process.env.TIENDA_HOST = 'tienda.mibi.com.ar';
    try {
      const blockedErpOnTienda = new NextRequest('https://tienda.mibi.com.ar/api/sync', {
        headers: { host: 'tienda.mibi.com.ar' }
      });
      const blockedRes = await middleware(blockedErpOnTienda);
      expect(blockedRes.status).toBe(404);

      // Visitante anónimo en / -> redirige a /ingresar
      const anonReq = new NextRequest('https://tienda.mibi.com.ar/', {
        headers: { host: 'tienda.mibi.com.ar' }
      });
      const anonRes = await middleware(anonReq);
      expect(anonRes.status).toBe(307);

      // Cliente autenticado en / -> rewrite interno a /tienda
      const authReq = new NextRequest('https://tienda.mibi.com.ar/', {
        headers: {
          host: 'tienda.mibi.com.ar',
          cookie: `${getClienteSessionCookieName()}=${clienteCookieVal}`
        }
      });
      const authRes = await middleware(authReq);
      expect(authRes.status).toBe(200);
      expect(authRes.headers.get('x-middleware-rewrite')).toContain('/tienda');
    } finally {
      delete process.env.TIENDA_HOST;
    }
  });

  it('3. Invitación mayorista timing-safe rechaza link pausado o rotado por ADMIN', async () => {
    const validInit = await verificarInvitacionMayoristaDal(DEFAULT_INVITE_TOKEN);
    expect(validInit.valida).toBe(true);

    const invalidTry = await verificarInvitacionMayoristaDal('token-incorrecto-123');
    expect(invalidTry.valida).toBe(false);

    await setAdminErpSession();
    await toggleInvitacionActivaDal(false);
    expect((await verificarInvitacionMayoristaDal(DEFAULT_INVITE_TOKEN)).valida).toBe(false);

    await toggleInvitacionActivaDal(true);
    const nuevoToken = await rotarTokenInvitacionDal();
    expect(nuevoToken).not.toBe(DEFAULT_INVITE_TOKEN);
    expect((await verificarInvitacionMayoristaDal(DEFAULT_INVITE_TOKEN)).valida).toBe(false);
    expect((await verificarInvitacionMayoristaDal(nuevoToken)).valida).toBe(true);
  });

  it('4. Alta por link privado: valida CUIT mod-11, detecta duplicados (409), neutraliza honeypot y auto-aprueba', async () => {
    const cuitValido = makeValidCuit(104);
    const badCuit = await registrarMayoristaDePrueba({
      email: 'cuitmal@comercio.ar',
      cuit: '30-71111111-0'
    });
    expect(badCuit.status).toBe(400);

    // Honeypot debe responder 200 silencioso sin persistir cliente ni setear cookie
    const honeyReq = makeJsonPostRequest('http://localhost:3000/api/tienda/auth/register', {
      inviteToken: DEFAULT_INVITE_TOKEN,
      razonSocial: 'Bot S.A.',
      nombreFantasia: 'Bot',
      cuit: makeValidCuit(105),
      condicionIva: 'RI',
      email: 'bot@spam.ar',
      password: 'Password123',
      whatsapp: '1122334455',
      domicilioEntrega: 'Calle Falsa 123',
      localidad: 'CABA',
      provincia: 'Buenos Aires',
      website_url: 'https://spam-link.example'
    });
    const honeyRes = await registerClientePost(honeyReq);
    expect(honeyRes.status).toBe(200);
    expect(mockCookieJar.has(getClienteSessionCookieName())).toBe(false);

    const ok1 = await registrarMayoristaDePrueba({
      email: 'comprador1@mibi.ar',
      cuit: cuitValido,
      nombreFantasia: 'Tienda Costanera'
    });
    expect(ok1.status).toBe(201);
    expect(ok1.payload.data?.autoLogin).toBe(true);
    expect(mockCookieJar.has(getClienteSessionCookieName())).toBe(true);

    // Duplicado CUIT -> 409
    mockCookieJar.clear();
    const dup = await registrarMayoristaDePrueba({
      email: 'otro@mibi.ar',
      cuit: cuitValido
    });
    expect(dup.status).toBe(409);
  });

  it('5. Login mayorista bloquea cuentas PENDIENTE/SUSPENDIDO y revoca sesión activa al suspender', async () => {
    const ok = await registrarMayoristaDePrueba({
      email: 'cliente.estado@mibi.ar',
      cuit: makeValidCuit(106),
      nombreFantasia: 'Local Norte'
    });
    expect(ok.status).toBe(201);
    const clienteId = ok.payload.data!.cliente.id;

    // Verificamos sesión activa antes de suspender
    const sesionValida = await requireClienteSession();
    expect(sesionValida.cliente.id).toBe(clienteId);

    // ADMIN suspende cliente -> incrementa tokenVersion y revoca cookie existente
    await setAdminErpSession();
    await actualizarClienteAdminDal(clienteId, { estadoCuenta: 'SUSPENDIDO' });

    await expect(requireClienteSession()).rejects.toThrow(AuthError);

    const loginRes = await loginClientePost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/auth/login', {
        identificador: 'cliente.estado@mibi.ar',
        password: 'ClaveSegura2026'
      })
    );
    expect(loginRes.status).toBe(403);
  });

  it('6. Aislamiento criptográfico JWT entre ERP y Tienda (cruce rechazado estrictamente)', async () => {
    const reg = await registrarMayoristaDePrueba({
      email: 'comprador.jwt@mibi.ar',
      cuit: makeValidCuit(107)
    });
    expect(reg.status).toBe(201);
    const clientToken = mockCookieJar.get(getClienteSessionCookieName())!;
    expect(clientToken).toBeTruthy();

    // Intentar inyectar JWT de CLIENTE dentro de la cookie del ERP -> getSessionFromCookies devuelve null
    mockCookieJar.set(getSessionCookieName(), clientToken);
    expect(await getSessionFromCookies()).toBeNull();
    await expect(requireSession()).rejects.toThrow(AuthError);

    // Y viceversa: inyectar JWT del ERP dentro de la cookie de Tienda -> getClienteSessionFromCookies devuelve null
    mockCookieJar.clear();
    await setAdminErpSession();
    const erpToken = mockCookieJar.get(getSessionCookieName())!;
    mockCookieJar.set(getClienteSessionCookieName(), erpToken);
    expect(await getClienteSessionFromCookies()).toBeNull();
    await expect(requireClienteSession()).rejects.toThrow(AuthError);
  });

  it('7. Anti-CSRF bloquea peticiones mutantes cross-site u origen externo con 403', async () => {
    const reg = await registrarMayoristaDePrueba({
      email: 'csrf@mibi.ar',
      cuit: makeValidCuit(108)
    });
    expect(reg.status).toBe(201);

    const crossSiteReq = new NextRequest('http://localhost:3000/api/tienda/checkout', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'localhost:3000',
        origin: 'https://sitio-externo.evil',
        'sec-fetch-site': 'cross-site'
      },
      body: JSON.stringify({
        items: [{ codigo: '6504', cantidad: 4 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'csrf-key-123456'
      })
    });
    const res = await checkoutPost(crossSiteReq);
    expect(res.status).toBe(403);
  });

  it('8. Anti-tampering precios y cálculo exacto en centavos con descuento comercial + IVA 21%', async () => {
    const reg = await registrarMayoristaDePrueba({
      email: 'precios@mibi.ar',
      cuit: makeValidCuit(109)
    });
    expect(reg.status).toBe(201);
    const clienteId = reg.payload.data!.cliente.id;

    await setAdminErpSession();
    await actualizarClienteAdminDal(clienteId, { descuentoPorc: 10 });
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 50000, compraMinimaUnidades: 1 });

    const checkoutRes = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 4 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'check-precios-exactos-001',
        descuentoPorc: 99,
        totalFacturado: 1
      })
    );
    expect(checkoutRes.status).toBe(201);
    const json = (await checkoutRes.json()) as {
      ok: boolean;
      data: {
        pedido: {
          subtotalNeto: number;
          descuentoPorc: number;
          montoDescuento: number;
          baseImponible: number;
          iva21: number;
          totalFacturado: number;
        };
      };
    };

    const ped = json.data.pedido;
    expect(ped.descuentoPorc).toBe(10);
    expect(ped.montoDescuento).toBe(round2(ped.subtotalNeto * 0.1));
    expect(ped.baseImponible).toBe(round2(ped.subtotalNeto - ped.montoDescuento));
    expect(ped.iva21).toBe(round2(ped.baseImponible * 0.21));
    expect(ped.totalFacturado).toBe(round2(ped.baseImponible + ped.iva21));
  });

  it('9. Enforzamiento estricto de compra mínima mayorista en checkout', async () => {
    const reg = await registrarMayoristaDePrueba({
      email: 'minimo@mibi.ar',
      cuit: makeValidCuit(110)
    });
    expect(reg.status).toBe(201);
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 500000 });

    const { cliente } = await requireClienteSession();
    await expect(
      crearPedidoDesdeTiendaDal({
        cliente,
        items: [{ codigo: '6614', cantidad: 1 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'minimo-rechazo-123456'
      })
    ).rejects.toThrow(CheckoutError);
  });

  it('10. Inventario atómico sin oversell bajo concurrencia sobre últimas unidades', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await guardarProductoTiendaAdminDal({
      idGrupo: CHALECO_SHARK_GRUPO,
      variantesStock: [{ codigo: '6504', stockActual: 3 }]
    });

    await registrarMayoristaDePrueba({
      email: 'conc1@mibi.ar',
      cuit: makeValidCuit(111),
      nombreFantasia: 'Comprador Uno'
    });
    const cli1 = (await requireClienteSession()).cliente;

    const reg2 = await registrarMayoristaDePrueba({
      email: 'conc2@mibi.ar',
      cuit: makeValidCuit(112),
      nombreFantasia: 'Comprador Dos'
    });
    expect(reg2.status).toBe(201);
    const auth2 = await autenticarClienteDal('conc2@mibi.ar', 'ClaveSegura2026');
    if (!auth2.ok) throw new Error('Login conc2 fallido');
    const cli2 = auth2.cliente;

    const results = await Promise.allSettled([
      crearPedidoDesdeTiendaDal({
        cliente: cli1,
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'conc-key-0001'
      }),
      crearPedidoDesdeTiendaDal({
        cliente: cli2,
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'conc-key-0002'
      })
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled.length).toBe(1);
    expect(rejected.length).toBe(1);

    const store = readLocalStore();
    const v6504 = store.catalogoVariantes.find((v) => v.codigo === '6504')!;
    expect(v6504.stockActual).toBe(3);
    expect(v6504.stockReservado).toBe(2);
  });

  it('11. Idempotencia de checkout devuelve pedido original sin duplicar reserva y bloquea distinto payload', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'idem@mibi.ar',
      cuit: makeValidCuit(113)
    });
    const { cliente } = await requireClienteSession();

    const first = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6504', cantidad: 2 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'idem-same-key-999'
    });
    expect(first.idempotentReplay).toBe(false);

    const replay = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6504', cantidad: 2 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'idem-same-key-999'
    });
    expect(replay.idempotentReplay).toBe(true);
    expect(replay.pedido.id).toBe(first.pedido.id);

    await expect(
      crearPedidoDesdeTiendaDal({
        cliente,
        items: [{ codigo: '6504', cantidad: 3 }],
        metodo: 'QR_MODO',
        idempotencyKey: 'idem-same-key-999'
      })
    ).rejects.toMatchObject({ status: 409 });
  });

  it('12. Cálculo exacto en centavos para tramos QR (> $2.500.000) suma 100% sin perder $0,01', () => {
    const tramos = calcularTramosPagoQr(3560673.05, 2500000);
    expect(tramos).toEqual([2500000, 1060673.05]);
    const tramosGrandes = calcularTramosPagoQr(5123456.78, 2500000);
    expect(tramosGrandes).toEqual([2500000, 2500000, 123456.78]);
    const suma = round2(tramosGrandes.reduce((a, b) => a + b, 0));
    expect(suma).toBe(5123456.78);
  });

  it('13. Pago multi-tramo QR + HMAC webhook: firma inválida (401), acreditación tramo 1, idempotencia y liquidación total', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({
      compraMinimaMontoNeto: 1000,
      compraMinimaUnidades: 1,
      topeQrTramo: 50000
    });

    await registrarMayoristaDePrueba({
      email: 'multitramo@mibi.ar',
      cuit: makeValidCuit(114)
    });
    const { cliente } = await requireClienteSession();

    const creado = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6502', cantidad: 3 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'multi-qr-key-001'
    });
    const tramo1 = creado.pagos[0]!;
    expect(tramo1.tramosTotales).toBeGreaterThan(1);
    expect(generarQrSvg(tramo1.qrData)).toContain('<svg');

    // Firma HMAC incorrecta -> 401
    const badHookReq = new NextRequest('http://localhost:3000/api/webhooks/pagos/SIMULADOR', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-mibi-signature': 'firma-falsa' },
      body: JSON.stringify({ externalPaymentId: tramo1.externalPaymentId })
    });
    expect(
      (await webhookPost(badHookReq, { params: Promise.resolve({ proveedor: 'SIMULADOR' }) })).status
    ).toBe(401);

    // Webhook firmado para tramo 1
    const secret = getSimuladorWebhookSecret();
    const body1 = JSON.stringify({ externalPaymentId: tramo1.externalPaymentId, estado: 'APROBADO' });
    const sig1 = signWebhookHmac(body1, secret);
    const res1 = await webhookPost(
      new NextRequest('http://localhost:3000/api/webhooks/pagos/SIMULADOR', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-mibi-signature': sig1 },
        body: body1
      }),
      { params: Promise.resolve({ proveedor: 'SIMULADOR' }) }
    );
    expect(res1.status).toBe(200);
    const json1 = (await res1.json()) as {
      data: { estadoPago: string; montoAbonado: number; idempotentReplay: boolean };
    };
    expect(json1.data.idempotentReplay).toBe(false);
    expect(json1.data.montoAbonado).toBe(tramo1.monto);
    expect(json1.data.estadoPago).toBe('Pendiente');

    // Replay del webhook tramo 1 -> idempotente, no duplica montoAbonado
    const res1Replay = await webhookPost(
      new NextRequest('http://localhost:3000/api/webhooks/pagos/SIMULADOR', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-mibi-signature': sig1 },
        body: body1
      }),
      { params: Promise.resolve({ proveedor: 'SIMULADOR' }) }
    );
    const json1Replay = (await res1Replay.json()) as {
      data: { montoAbonado: number; idempotentReplay: boolean };
    };
    expect(json1Replay.data.idempotentReplay).toBe(true);
    expect(json1Replay.data.montoAbonado).toBe(tramo1.monto);

    // Generar y liquidar todos los tramos secuenciales bajo demanda hasta completar el saldo
    let actualConsulta = await obtenerEstadoPagoClienteDal(tramo1.id, cliente.id);
    while (actualConsulta.tramoSiguiente) {
      const sigTramo = actualConsulta.tramoSiguiente;
      const b = JSON.stringify({ externalPaymentId: sigTramo.externalPaymentId, estado: 'APROBADO' });
      const s = signWebhookHmac(b, secret);
      await procesarWebhookPagoDal({
        proveedor: 'SIMULADOR',
        externalPaymentId: sigTramo.externalPaymentId!,
        rawBody: b,
        headers: new Headers({ 'x-mibi-signature': s })
      });
      actualConsulta = await obtenerEstadoPagoClienteDal(sigTramo.id, cliente.id);
    }

    const estadoFinal = await obtenerEstadoPagoClienteDal(tramo1.id, cliente.id);
    expect(estadoFinal.pedido.estadoPago).toBe('Pagado');
    expect(estadoFinal.pedido.saldoPendiente).toBe(0);

    // Confirmación descontó stockActual (40 - 3 = 37) y stockReservado = 0
    const store = readLocalStore();
    const v6502 = store.catalogoVariantes.find((v) => v.codigo === '6502')!;
    expect(v6502.stockActual).toBe(37);
    expect(v6502.stockReservado).toBe(0);
  });

  it('14. Expiración de reservas libera stock y webhook tardío detecta stock tomado sin dejar negativo', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await guardarProductoTiendaAdminDal({
      idGrupo: CHALECO_SHARK_GRUPO,
      variantesStock: [{ codigo: '6504', stockActual: 5 }]
    });

    await registrarMayoristaDePrueba({
      email: 'exp1@mibi.ar',
      cuit: makeValidCuit(115)
    });
    const cli1 = (await requireClienteSession()).cliente;
    const ped1 = await crearPedidoDesdeTiendaDal({
      cliente: cli1,
      items: [{ codigo: '6504', cantidad: 4 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'expire-test-001'
    });

    // Forzamos vencimiento en store local y ejecutamos liberación
    const store = readLocalStore();
    for (const r of store.stockReservas) {
      if (r.pedidoId === ped1.pedido.id) r.expiraAt = Date.now() - 10000;
    }
    writeLocalStore(store);

    const liberadas = await liberarReservasExpiradasDal(Date.now());
    expect(liberadas.reservasLiberadas).toBe(1);
    expect(liberadas.unidadesLiberadas).toBe(4);

    // Otro cliente toma las 5 unidades reales
    await registrarMayoristaDePrueba({
      email: 'exp2@mibi.ar',
      cuit: makeValidCuit(116)
    });
    const authExp2 = await autenticarClienteDal('exp2@mibi.ar', 'ClaveSegura2026');
    if (!authExp2.ok) throw new Error('Login exp2 fallido');
    const cli2 = authExp2.cliente;
    await crearPedidoDesdeTiendaDal({
      cliente: cli2,
      items: [{ codigo: '6504', cantidad: 5 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'expire-test-002'
    });

    // Webhook tardío del primer pago -> acredita pago con alertaStockTardio = true y nunca deja stock negativo
    const pago1 = ped1.tramoActivo!;
    const body = JSON.stringify({ externalPaymentId: pago1.externalPaymentId, estado: 'APROBADO' });
    const sig = signWebhookHmac(body, getSimuladorWebhookSecret());
    const hookRes = await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: pago1.externalPaymentId!,
      rawBody: body,
      headers: new Headers({ 'x-mibi-signature': sig })
    });

    expect(hookRes.alertaStockTardio).toBe(true);
    expect(hookRes.estadoPago).toBe('Pagado');

    const storeAfter = readLocalStore();
    const v6504After = storeAfter.catalogoVariantes.find((v) => v.codigo === '6504')!;
    expect(v6504After.stockActual).toBeGreaterThanOrEqual(0);
  });

  it('15. Regeneración de QR vencido genera nuevo pago externo y anula el anterior', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'regen@mibi.ar',
      cuit: makeValidCuit(117)
    });
    const { cliente } = await requireClienteSession();

    const ped = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6504', cantidad: 2 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'regen-key-001'
    });
    const viejo = ped.tramoActivo!;

    const viejoExtId = viejo.externalPaymentId;
    const nuevo = await regenerarPagoExpiradoDal(viejo.id, cliente.id);
    expect(nuevo.id).toBe(viejo.id);
    expect(nuevo.externalPaymentId).not.toBe(viejoExtId);
    expect(nuevo.estado).toBe('PENDIENTE');
  });

  it('16. Anti-IDOR en pedidos/pagos y bloqueo strict en PATCH mi-cuenta contra escalada de descuento/CC', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });

    await registrarMayoristaDePrueba({
      email: 'victima@mibi.ar',
      cuit: makeValidCuit(118)
    });
    const cliA = (await requireClienteSession()).cliente;
    const pedA = await crearPedidoDesdeTiendaDal({
      cliente: cliA,
      items: [{ codigo: '6504', cantidad: 2 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'idor-ped-a'
    });

    // Inicia sesión cliente B
    mockCookieJar.clear();
    await registrarMayoristaDePrueba({
      email: 'atacante@mibi.ar',
      cuit: makeValidCuit(119)
    });
    const cliB = (await requireClienteSession()).cliente;

    // Cliente B no puede leer checkout ni pago de Cliente A
    expect(await obtenerCheckoutPedidoClienteDal(pedA.pedido.id, cliB.id)).toBeNull();
    await expect(
      obtenerEstadoPagoClienteDal(pedA.tramoActivo!.id, cliB.id)
    ).rejects.toMatchObject({ status: 403 });

    // Cliente B intenta inyectar descuentoPorc / permiteCuentaCorriente en PATCH /api/tienda/mi-cuenta
    const patchRes = await patchMiCuentaRoute(
      new NextRequest('http://localhost:3000/api/tienda/mi-cuenta', {
        method: 'PATCH',
        headers: {
          'content-type': 'application/json',
          host: 'localhost:3000',
          origin: 'http://localhost:3000',
          'sec-fetch-site': 'same-origin'
        },
        body: JSON.stringify({
          whatsapp: '11-9999-0000',
          descuentoPorc: 90,
          permiteCuentaCorriente: true
        })
      })
    );
    expect(patchRes.status).toBe(400);
  });

  it('17. Simulador de pagos bloqueado (403 fail-closed) si NODE_ENV=production y ALLOW_PAYMENT_SIMULATOR!=true', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ALLOW_PAYMENT_SIMULATOR', 'false');
    vi.stubEnv('MIBI_PAYMENT_PROVIDER', 'SIMULADOR');
    try {
      expect(() => getPaymentAdapter('SIMULADOR')).toThrow(AuthError);
    } finally {
      vi.unstubAllEnvs();
      process.env.MIBI_PAYMENT_PROVIDER = 'SIMULADOR';
      process.env.ALLOW_PAYMENT_SIMULATOR = 'true';
    }
  });

  it('18. Cuenta Corriente permitida vs rechazada y confirmación inmediata en depósito', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });

    const reg = await registrarMayoristaDePrueba({
      email: 'cc@mibi.ar',
      cuit: makeValidCuit(120)
    });
    expect(reg.status).toBe(201);
    const clienteId = reg.payload.data!.cliente.id;
    const cliSinCC = (await requireClienteSession()).cliente;

    // Sin CC habilitada -> 403
    await expect(
      crearPedidoDesdeTiendaDal({
        cliente: cliSinCC,
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CUENTA_CORRIENTE',
        idempotencyKey: 'cc-forbidden-001'
      })
    ).rejects.toMatchObject({ status: 403 });

    // Habilita ADMIN -> crea pedido confirmado con saldo pendiente
    await setAdminErpSession();
    await actualizarClienteAdminDal(clienteId, { permiteCuentaCorriente: true });
    await setClienteSessionCookie({
      scope: 'CLIENTE',
      clienteId,
      email: 'cc@mibi.ar',
      nombreFantasia: 'Comercio Test',
      razonSocial: 'Comercio Test S.R.L.',
      cuit: makeValidCuit(120),
      descuentoPorc: 0,
      permiteCuentaCorriente: true,
      tokenVersion: 1
    });
    const { cliente: cliConCC } = await requireClienteSession();

    const res = await crearPedidoDesdeTiendaDal({
      cliente: cliConCC,
      items: [{ codigo: '6504', cantidad: 3 }],
      metodo: 'CUENTA_CORRIENTE',
      idempotencyKey: 'cc-ok-001'
    });
    expect(res.pagos.every((p) => p.metodo === 'CUENTA_CORRIENTE')).toBe(true);
    expect(res.pedido.origen).toBe('TIENDA_WEB');
    expect(res.pedido.saldoPendiente).toBe(res.pedido.totalFacturado);

    const store = readLocalStore();
    expect(store.catalogoVariantes.find((v) => v.codigo === '6504')?.stockActual).toBe(37);
  });

  it('19. Integración ERP <-> Tienda: producto custom aparece en tienda y pedido web figura con origen TIENDA_WEB en ERP', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });

    const custom = await crearProductoCatalogoDal({
      nombre: 'Piluso Reversible Sol',
      rubro: 'PILUSOS',
      precioNeto: 18500,
      variantes: [{ etiqueta: 'Talle Único' }]
    });
    const codigoCustom = custom.variantes[0]!.codigo;
    await guardarProductoTiendaAdminDal({
      idGrupo: custom.idGrupo,
      variantesStock: [{ codigo: codigoCustom, stockActual: 15 }]
    });

    const catTienda = await listarCatalogoTiendaDal({ incluirOcultos: false });
    expect(catTienda.some((p) => p.idGrupo === custom.idGrupo)).toBe(true);

    await registrarMayoristaDePrueba({
      email: 'integracion@mibi.ar',
      cuit: makeValidCuit(121)
    });
    const { cliente } = await requireClienteSession();
    await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: codigoCustom, cantidad: 2 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'erp-integ-001'
    });

    await setAdminErpSession();
    const pedidosErp = await listarPedidosDal();
    const webPed = pedidosErp.find((p) => p.clienteId === cliente.id);
    expect(webPed?.origen).toBe('TIENDA_WEB');
  });

  it('20. Zero-Leak DEPOSITO y Hoja Depósito .xlsx preservan privacidad financiera en pedidos web', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'deposito.check@mibi.ar',
      cuit: makeValidCuit(122),
      nombreFantasia: 'Tienda Costa Azul'
    });
    const { cliente } = await requireClienteSession();
    const { pedido } = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6504', cantidad: 3 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'zero-leak-web-001'
    });

    await setAdminErpSession();
    const clientesAdmin = await listarClientesAdminDal();
    expect(clientesAdmin.length).toBeGreaterThan(0);

    await setDepositoErpSession();
    const hojaRes = generarBufferHojaDeposito(pedido);
    expect(hojaRes.success).toBe(true);
    const wb = XLSX.read(hojaRes.buffer!, { type: 'buffer' });
    const firstSheet = wb.Sheets[wb.SheetNames[0]!]!;
    const sheetText = XLSX.utils.sheet_to_csv(firstSheet);
    expect(sheetText).not.toContain('$');
    expect(sheetText).toContain('Tienda Costa Azul');
  });

  it('21. Opción A estricta: cliente sin permiteCheques recibe 403 y solo queda habilitado tras switch de ADMIN', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'opciona.bloqueado@mibi.ar',
      cuit: makeValidCuit(130)
    });
    const { cliente } = await requireClienteSession();
    expect(cliente.permiteCheques).toBe(false);

    const hoy = getTodayISO();
    const res403 = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-opt-a-1',
        cheques: [
          {
            tipo: 'ECHEQ',
            monto: 1000,
            fechaAcreditacion: addDaysISO(hoy, 30),
            banco: 'Banco Galicia'
          }
        ]
      })
    );
    expect(res403.status).toBe(403);

    await setAdminErpSession();
    const updatedCli = await actualizarClienteAdminDal(cliente.id, {
      permiteCheques: true,
      plazoMaxChequesDias: 60
    });
    expect(updatedCli.permiteCheques).toBe(true);
    expect(updatedCli.plazoMaxChequesDias).toBe(60);
  });

  it('22. Reglas de cheques en checkout: rechaza 422 por descuadre de centavos, exceso de plazo por cliente o fecha pasada', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({
      compraMinimaMontoNeto: 1000,
      compraMinimaUnidades: 1,
      chequesPlazoMaxDias: 90,
      chequesCantidadMax: 3
    });
    await registrarYHabilitarChequesMayorista({
      email: 'reglas.cheques@mibi.ar',
      cuit: makeValidCuit(131),
      plazoMaxChequesDias: 45
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const subtotalCents = toCents(prod.precioNeto) * 2;
    const totalExacto = fromCents(subtotalCents + Math.round(subtotalCents * 0.21));
    const hoy = getTodayISO();

    // Descuadre de $0.01 -> 422
    const resDescuadre = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-rules-1',
        cheques: [
          {
            tipo: 'ECHEQ',
            monto: fromCents(toCents(totalExacto) - 1),
            fechaAcreditacion: addDaysISO(hoy, 30),
            banco: 'Banco Galicia'
          }
        ]
      })
    );
    expect(resDescuadre.status).toBe(422);

    // Supera override del cliente (45 días < 60 días) -> 422
    const resPlazo = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-rules-2',
        cheques: [
          {
            tipo: 'ECHEQ',
            monto: totalExacto,
            fechaAcreditacion: addDaysISO(hoy, 60),
            banco: 'Banco Galicia'
          }
        ]
      })
    );
    expect(resPlazo.status).toBe(422);

    // Fecha pasada -> 422
    const resPasado = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-rules-3',
        cheques: [
          {
            tipo: 'FISICO',
            monto: totalExacto,
            fechaAcreditacion: addDaysISO(hoy, -1),
            banco: 'Banco Santander'
          }
        ]
      })
    );
    expect(resPasado.status).toBe(422);
  });

  it('23. Checkout con 3 cheques POR_RECIBIR protege la reserva CHEQUE_POR_RECIBIR frente a expiración de 20 min', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'reserva.cheque@mibi.ar',
      cuit: makeValidCuit(132)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const v6504 = cat.flatMap((p) => p.variantes).find((v) => v.codigo === '6504')!;
    const stockResInicial = v6504.stockReservado;
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const baseCents = toCents(prod.precioNeto) * 3;
    const totalCents = baseCents + Math.round(baseCents * 0.21);
    const p1 = Math.floor(totalCents / 3);
    const p2 = p1;
    const p3 = totalCents - p1 - p2;
    const hoy = getTodayISO();

    const resOk = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 3 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-reserva-ok',
        cheques: [
          { tipo: 'ECHEQ', monto: fromCents(p1), fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' },
          { tipo: 'ECHEQ', monto: fromCents(p2), fechaAcreditacion: addDaysISO(hoy, 60), banco: 'Galicia' },
          { tipo: 'ECHEQ', monto: fromCents(p3), fechaAcreditacion: addDaysISO(hoy, 90), banco: 'Galicia' }
        ]
      })
    );
    expect(resOk.status).toBe(201);
    const body = (await resOk.json()) as { data: { pedido: { id: string } } };
    const pedidoId = body.data.pedido.id;

    // Forzamos expiraAt pasado sobre las reservas: CHEQUE_POR_RECIBIR NO debe liberarse
    const storeAntes = readLocalStore();
    const resPed = storeAntes.stockReservas.find((r) => r.pedidoId === pedidoId)!;
    expect(resPed.tipoReserva).toBe('CHEQUE_POR_RECIBIR');
    resPed.expiraAt = Date.now() - 60_000;
    writeLocalStore(storeAntes);

    await liberarReservasExpiradasDal();

    const storeDespues = readLocalStore();
    const resDespues = storeDespues.stockReservas.find((r) => r.pedidoId === pedidoId)!;
    expect(resDespues.estado).toBe('ACTIVA');
    const ped = storeDespues.pedidos.find((p) => p.id === pedidoId)!;
    expect(ped.estadoPago).toBe('Falta pago');
    expect(ped.montoAbonado).toBe(0);
    expect(ped.montoCheque).toBe(0);
    expect(ped.deudaSinRespaldo).toBe(fromCents(totalCents));
    expect(ped.cheques?.length).toBe(3);
    expect(ped.cheques?.every((c) => c.estado === 'POR_RECIBIR' && c.origenCarga === 'TIENDA_CLIENTE')).toBe(
      true
    );
    const vDespues = storeDespues.catalogoVariantes.find((v) => v.codigo === '6504')!;
    expect(vDespues.stockReservado).toBe(stockResInicial + 3);
  });

  it('24. confirmarChequesRecibidosPedidoDal consolida stock/deuda y rechaza con 403 a VENTAS y DEPOSITO', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'consolidar.cheque@mibi.ar',
      cuit: makeValidCuit(133)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const varAntes = prod.variantes.find((v) => v.codigo === '6504')!;
    const total = round2(prod.precioNeto * 2 * 1.21);
    const hoy = getTodayISO();

    const resOk = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-consolidar-1',
        cheques: [
          {
            tipo: 'FISICO',
            monto: total,
            fechaAcreditacion: addDaysISO(hoy, 30),
            banco: 'Banco BBVA',
            numeroCheque: '99887766'
          }
        ]
      })
    );
    const pedidoId = ((await resOk.json()) as { data: { pedido: { id: string } } }).data.pedido.id;

    // VENTAS y DEPOSITO bloqueados -> 403
    await setSessionCookie({
      userId: '00000000-0000-4000-8000-000000000002',
      username: 'ventas',
      nombre: 'Ventas',
      rol: 'VENTAS',
      tokenVersion: 1
    });
    await expect(
      confirmarChequesRecibidosPedidoDal({ pedidoId, expectedVersion: 1 })
    ).rejects.toThrowError(/Administración/i);

    await setDepositoErpSession();
    await expect(
      confirmarChequesRecibidosPedidoDal({ pedidoId, expectedVersion: 1 })
    ).rejects.toThrowError(/Administración/i);

    // ADMIN confirma recepción
    await setAdminErpSession();
    const confirmado = await confirmarChequesRecibidosPedidoDal({
      pedidoId,
      expectedVersion: 1
    });

    expect(confirmado.estadoPago).toBe('Pendiente');
    expect(confirmado.medioPago).toBe('Cheque');
    expect(confirmado.montoCheque).toBe(total);
    expect(confirmado.deudaSinRespaldo).toBe(0);
    expect(confirmado.cheques?.[0]?.estado).toBe('PENDIENTE');
    expect(confirmado.cheques?.[0]?.recibidoPor).toBe('Administración');

    const store = readLocalStore();
    const reserva = store.stockReservas.find((r) => r.pedidoId === pedidoId)!;
    expect(reserva.estado).toBe('CONFIRMADA');
    const varDespues = store.catalogoVariantes.find((v) => v.codigo === '6504')!;
    expect(varDespues.stockActual).toBe(varAntes.stockActual - 2);
    expect(varDespues.stockReservado).toBe(varAntes.stockReservado);
  });

  it('25. Auto-devolución de stock al eliminar (POR_RECIBIR y CONFIRMADA) + Undo restorePedidosDal, sin tocar Despachado', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'devolucion.stock@mibi.ar',
      cuit: makeValidCuit(134)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const stockBase = prod.variantes.find((v) => v.codigo === '6504')!;
    const total1 = round2(prod.precioNeto * 2 * 1.21);
    const hoy = getTodayISO();

    // Caso A: pedido POR_RECIBIR -> borrar libera reserva y restore vuelve a reservar
    const rA = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-del-a',
        cheques: [{ tipo: 'ECHEQ', monto: total1, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }]
      })
    );
    const pedAId = ((await rA.json()) as { data: { pedido: { id: string } } }).data.pedido.id;

    await setAdminErpSession();
    await softDeletePedidosDal([pedAId]);
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockReservado).toBe(
      stockBase.stockReservado
    );
    await restorePedidosDal([pedAId]);
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockReservado).toBe(
      stockBase.stockReservado + 2
    );
    // Confirmamos A para probar Caso B (CONFIRMADA)
    const pedAConf = await confirmarChequesRecibidosPedidoDal({ pedidoId: pedAId, expectedVersion: 1 });
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockActual).toBe(
      stockBase.stockActual - 2
    );

    // Caso B: pedido CONFIRMADA Pendiente envío -> borrar devuelve stockActual y restore vuelve a restar
    await softDeletePedidosDal([pedAId]);
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockActual).toBe(
      stockBase.stockActual
    );
    await restorePedidosDal([pedAId]);
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockActual).toBe(
      stockBase.stockActual - 2
    );

    // Caso C: si ya fue Despachado, softDelete NO devuelve stock físico
    await patchPedidoDal(
      pedAId,
      { estadoEnvio: 'Despachado' },
      'Despacho realizado',
      pedAConf.version
    );
    await softDeletePedidosDal([pedAId]);
    expect(readLocalStore().catalogoVariantes.find((v) => v.codigo === '6504')!.stockActual).toBe(
      stockBase.stockActual - 2
    );
  });

  it('26. Comprobantes PNG/PDF: sharp convierte imagen a WebP (<2MB), PDF se preserva intacto y GET sirve inline desde storage privado', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'comp.upload@mibi.ar',
      cuit: makeValidCuit(135)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const unit = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 2 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-comp-1',
        cheques: [
          { tipo: 'FISICO', monto: unit, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' },
          { tipo: 'ECHEQ', monto: unit, fechaAcreditacion: addDaysISO(hoy, 60), banco: 'Santander' }
        ]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const ped = readLocalStore().pedidos.find((p) => p.id === pedidoId)!;
    const chequeImgId = ped.cheques![0]!.id;
    const chequePdfId = ped.cheques![1]!.id;

    // 1) Upload PNG -> sharp convierte a WebP
    const pngBuffer = await sharp({
      create: { width: 120, height: 60, channels: 3, background: { r: 244, g: 182, b: 206 } }
    })
      .png()
      .toBuffer();
    const formImg = new FormData();
    formImg.append('archivo', new File([pngBuffer], 'frente-cheque.png', { type: 'image/png' }));
    formImg.append('numeroCheque', '44556677');

    const resImg = await postComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/tienda/cheques/${chequeImgId}/comprobante`, {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
        body: formImg
      }),
      { params: Promise.resolve({ chequeId: chequeImgId }) }
    );
    expect(resImg.status).toBe(200);
    const bodyImg = (await resImg.json()) as { ok: boolean; data: { mimeType: string } };
    expect(bodyImg.data.mimeType).toBe('image/webp');

    // Verificamos descarga WebP real (RIFF....WEBP)
    const dlImg = await getComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/cheques/${chequeImgId}/comprobante`),
      { params: Promise.resolve({ chequeId: chequeImgId }) }
    );
    expect(dlImg.status).toBe(200);
    expect(dlImg.headers.get('content-type')).toBe('image/webp');
    const webpBytes = Buffer.from(await dlImg.arrayBuffer());
    expect(webpBytes.subarray(0, 4).toString('ascii')).toBe('RIFF');
    expect(webpBytes.subarray(8, 12).toString('ascii')).toBe('WEBP');

    // 2) Upload PDF válido -> preservado exacto
    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
    const formPdf = new FormData();
    formPdf.append('archivo', new File([pdfBytes], 'echeq-comprobante.pdf', { type: 'application/pdf' }));
    const resPdf = await postComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/tienda/cheques/${chequePdfId}/comprobante`, {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
        body: formPdf
      }),
      { params: Promise.resolve({ chequeId: chequePdfId }) }
    );
    expect(resPdf.status).toBe(200);

    const storeMeta = readLocalStore().comprobantesCheques;
    expect(storeMeta.some((m) => m.chequeId === chequeImgId && m.mimeType === 'image/webp')).toBe(true);
    expect(storeMeta.some((m) => m.chequeId === chequePdfId && m.mimeType === 'application/pdf')).toBe(true);
    expect(JSON.stringify(storeMeta)).not.toContain('data:image/');
  });

  it('27. Seguridad comprobantes: rechaza SVG/EXE con 415, IDOR de otro cliente con 403 y DEPOSITO/VENTAS con 403', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'sec.clienteb@mibi.ar',
      cuit: makeValidCuit(137)
    });
    const { cliente: cliB } = await requireClienteSession();

    await registrarYHabilitarChequesMayorista({
      email: 'sec.clientea@mibi.ar',
      cuit: makeValidCuit(136)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-sec-1',
        cheques: [{ tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    // Binario malicioso EXE renombrado como .jpg -> 415
    const fakeJpg = new FormData();
    fakeJpg.append(
      'archivo',
      new File([Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'binary')], 'cheque.jpg', {
        type: 'image/jpeg'
      })
    );
    const resExe = await postComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/tienda/cheques/${chequeId}/comprobante`, {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
        body: fakeJpg
      }),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resExe.status).toBe(415);

    // Subimos uno válido como Cliente A
    const validPng = await sharp({
      create: { width: 40, height: 40, channels: 3, background: { r: 255, g: 255, b: 255 } }
    })
      .png()
      .toBuffer();
    const okForm = new FormData();
    okForm.append('archivo', new File([validPng], 'ok.png', { type: 'image/png' }));
    const resOk = await postComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/tienda/cheques/${chequeId}/comprobante`, {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
        body: okForm
      }),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resOk.status).toBe(200);

    // Cliente B intenta ver (GET) comprobante de Cliente A -> 403
    await activarSesionCliente(cliB);
    const resIdorGet = await getComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/cheques/${chequeId}/comprobante`),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resIdorGet.status).toBe(403);

    // DEPOSITO y VENTAS no pueden descargar comprobantes financieros -> 403
    await clearClienteSessionCookie();
    await setDepositoErpSession();
    const resDep = await getComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/cheques/${chequeId}/comprobante`),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resDep.status).toBe(403);

    await setSessionCookie({
      userId: '00000000-0000-4000-8000-000000000002',
      username: 'ventas',
      nombre: 'Ventas',
      rol: 'VENTAS',
      tokenVersion: 1
    });
    const resVen = await getComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/cheques/${chequeId}/comprobante`),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resVen.status).toBe(403);

    // ADMIN sí puede verlo -> 200
    await setAdminErpSession();
    const resAdm = await getComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/cheques/${chequeId}/comprobante`),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(resAdm.status).toBe(200);
    await clearSessionCookie();
  });

  it('28. Firma AWS SigV4 nativa determinista para R2 y fail-closed StorageNotConfiguredError en producción', () => {
    const payload = Buffer.from('hello-r2');
    const payloadHashHex = createHash('sha256').update(payload).digest('hex');
    const signed = signAwsSigV4Headers({
      method: 'PUT',
      url: 'https://acct123.r2.cloudflarestorage.com/mibi-priv/comprobantes/test.webp',
      payloadHashHex,
      contentType: 'image/webp',
      accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
      secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
      date: new Date('2026-03-01T12:00:00.000Z')
    });
    expect(signed['x-amz-date']).toBe('20260301T120000Z');
    expect(signed.Authorization).toContain(
      'AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20260301/auto/s3/aws4_request'
    );
    expect(signed['x-amz-content-sha256']).toBe(payloadHashHex);

    const prevR2 = process.env.R2_ACCOUNT_ID;
    const prevSb = process.env.SUPABASE_URL;
    try {
      vi.stubEnv('NODE_ENV', 'production');
      delete process.env.R2_ACCOUNT_ID;
      delete process.env.R2_ENDPOINT;
      delete process.env.SUPABASE_URL;
      expect(() => getComprobanteStorage()).toThrowError(StorageNotConfiguredError);
    } finally {
      vi.unstubAllEnvs();
      if (prevR2 !== undefined) process.env.R2_ACCOUNT_ID = prevR2;
      if (prevSb !== undefined) process.env.SUPABASE_URL = prevSb;
    }
  });

  it('29. Guard Depósito ante cheques POR_RECIBIR y Zero-Leak total en listarPedidosDal + Hoja Depósito .xlsx', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'guard.deposito@mibi.ar',
      cuit: makeValidCuit(138),
      nombreFantasia: 'Showroom Sur'
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-dep-guard',
        cheques: [{ tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Macro' }]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;

    await setAdminErpSession();
    const blocked = await enviarPedidosACuentasDal({
      pedidoIds: [pedidoId],
      usuarioIds: [DEPOSITO_ID],
      prioridad: 'NORMAL',
      notaEnvio: '',
      forzarSinPago: false
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.requiereConfirmacionSinPago).toBe(true);
    expect(blocked.error).toContain('sin recibir');

    // Si ADMIN fuerza explícitamente, Depósito igual ve Zero-Leak (cheques vacíos y $0)
    const forced = await enviarPedidosACuentasDal({
      pedidoIds: [pedidoId],
      usuarioIds: [DEPOSITO_ID],
      prioridad: 'NORMAL',
      notaEnvio: 'Liberado bajo supervisión',
      forzarSinPago: true
    });
    expect(forced.ok).toBe(true);

    await setDepositoErpSession();
    const pedidosDep = await listarPedidosDal();
    const pedDep = pedidosDep.find((p) => p.id === pedidoId)!;
    expect(pedDep.cheques).toEqual([]);
    expect(pedDep.totalFacturado).toBe(0);
    expect(pedDep.montoCheque).toBe(0);

    const hoja = generarBufferHojaDeposito(pedDep);
    expect(hoja.success).toBe(true);
    const wb = XLSX.read(hoja.buffer!, { type: 'buffer' });
    const csv = XLSX.utils.sheet_to_csv(wb.Sheets[wb.SheetNames[0]!]!);
    expect(csv).not.toContain('$');
    expect(csv).not.toContain('Macro');
    expect(csv).not.toContain('ECHEQ');
  });

  it('30. Al eliminar un cheque con comprobante se limpia metadata y se elimina el archivo del storage privado', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'cleanup.comp@mibi.ar',
      cuit: makeValidCuit(139)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-clean-1',
        cheques: [{ tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    const pngBuffer = await sharp({
      create: { width: 32, height: 32, channels: 3, background: { r: 244, g: 182, b: 206 } }
    })
      .png()
      .toBuffer();
    const form = new FormData();
    form.append('archivo', new File([pngBuffer], 'comp.png', { type: 'image/png' }));
    const rUp = await postComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/tienda/cheques/${chequeId}/comprobante`, {
        method: 'POST',
        headers: { host: 'localhost:3000', origin: 'http://localhost:3000', 'sec-fetch-site': 'same-origin' },
        body: form
      }),
      { params: Promise.resolve({ chequeId }) }
    );
    expect(rUp.status).toBe(200);
    const storageKey = readLocalStore().comprobantesCheques.find((c) => c.chequeId === chequeId)!.storageKey;
    expect(await getComprobanteStorage().getObject(storageKey)).not.toBeNull();

    await setAdminErpSession();
    await eliminarChequePedidoDal({ pedidoId, chequeId, expectedVersion: 1 });

    expect(readLocalStore().comprobantesCheques.some((c) => c.chequeId === chequeId)).toBe(false);
    expect(await getComprobanteStorage().getObject(storageKey)).toBeNull();
  });

  it('31. Alerta de demora >48h en cheques POR_RECIBIR y bloqueo de ACREDITAR antes de confirmar recepción', async () => {
    const hace72h = new Date(Date.now() - 72 * 3600 * 1000).toISOString();
    const hace12h = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
    const resumen = resumirChequesPedido(
      [
        {
          id: 'c1',
          monto: 100000,
          tipo: 'ECHEQ',
          numeroCheque: '',
          banco: 'Galicia',
          emisor: 'A',
          fechaRecepcion: '2026-12-01',
          fechaAcreditacion: '2027-01-01',
          estado: 'POR_RECIBIR',
          motivoRechazo: '',
          observaciones: '',
          createdAt: hace72h
        },
        {
          id: 'c2',
          monto: 50000,
          tipo: 'FISICO',
          numeroCheque: '',
          banco: 'Macro',
          emisor: 'A',
          fechaRecepcion: '2026-12-03',
          fechaAcreditacion: '2027-02-01',
          estado: 'POR_RECIBIR',
          motivoRechazo: '',
          observaciones: '',
          createdAt: hace12h
        }
      ],
      '2026-12-03',
      48
    );
    expect(resumen.cantidadPorRecibir).toBe(2);
    expect(resumen.montoPorRecibir).toBe(150000);
    expect(resumen.cantidadDemoradosPorRecibir).toBe(1);

    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarYHabilitarChequesMayorista({
      email: 'block.acreditar@mibi.ar',
      cuit: makeValidCuit(140)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-block-cred',
        cheques: [{ tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    await setAdminErpSession();
    await expect(
      actualizarEstadoChequeDal({
        pedidoId,
        chequeId,
        expectedVersion: 1,
        accion: 'ACREDITAR'
      })
    ).rejects.toThrowError(/recepción/i);
  });

  it('R1. Middleware exige sesión válida en /api/cheques/* y admite token cliente sin ERP', async () => {
    const reqAnon = new NextRequest('http://localhost:3000/api/cheques/ch-1/comprobante');
    const resAnon = await middleware(reqAnon);
    expect(resAnon.status).toBe(401);
    const bodyAnon = (await resAnon.json()) as { ok: boolean; code: string };
    expect(bodyAnon).toMatchObject({ ok: false, code: 'NO_AUTORIZADO' });

    const cuit = makeValidCuit(141);
    const reg = await registrarMayoristaDePrueba({
      email: 'r1.cliente@mibi.ar',
      cuit
    });
    const clienteId = reg.payload.data!.cliente.id;
    const clienteToken = await signClienteSessionToken({
      scope: 'CLIENTE',
      clienteId,
      email: 'r1.cliente@mibi.ar',
      razonSocial: 'Comercio Test S.R.L.',
      nombreFantasia: 'Comercio Test',
      cuit,
      descuentoPorc: 0,
      permiteCuentaCorriente: false,
      tokenVersion: 1
    });
    const reqValid = new NextRequest('http://localhost:3000/api/cheques/ch-1/comprobante', {
      headers: {
        cookie: `${getSessionCookieName()}=invalid.erp.jwt; ${getClienteSessionCookieName()}=${clienteToken}`
      }
    });
    const resValid = await middleware(reqValid);
    expect(resValid.status).not.toBe(401);
    expect(resValid.status).not.toBe(307);
    expect(resValid.status).not.toBe(403);
    expect(resValid.headers.get('Cache-Control')).toContain('no-store');
  });

  it('R2. Rotación e inactivación de invitación mayorista invalida tokens anteriores inmediatamente', async () => {
    await setAdminErpSession();
    const nuevoToken = await rotarTokenInvitacionDal();
    const resViejo = await verificarInvitacionMayoristaDal(DEFAULT_INVITE_TOKEN);
    expect(resViejo.valida).toBe(false);

    const resNuevo = await verificarInvitacionMayoristaDal(nuevoToken);
    expect(resNuevo.valida).toBe(true);

    await toggleInvitacionActivaDal(false);
    const resDesactivado = await verificarInvitacionMayoristaDal(nuevoToken);
    expect(resDesactivado.valida).toBe(false);
  });

  it('R3. Descarga dual-auth permite cliente dueño con cookie ERP revocada y bloquea DEPOSITO', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    const cliente = await registrarYHabilitarChequesMayorista({
      email: 'r3.dual@mibi.ar',
      cuit: makeValidCuit(142)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-r3-dual',
        cheques: [
          { tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }
        ]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    const pngBuffer = await sharp({
      create: { width: 80, height: 40, channels: 3, background: { r: 244, g: 182, b: 206 } }
    })
      .png()
      .toBuffer();
    await subirComprobanteChequeClienteDal({
      chequeId,
      clienteId: cliente.id,
      inputBuffer: pngBuffer,
      fileName: 'r3.png'
    });

    // Cliente válido + cookie ERP revocada (tokenVersion: 999) -> cliente sigue autorizado
    await setSessionCookie({
      userId: ADMIN_ID,
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 999
    });
    const resDual = await obtenerComprobanteChequeParaDescargaDal(chequeId);
    expect(resDual.body.byteLength).toBeGreaterThan(0);

    // DEPOSITO válido sin permisos -> bloqueado 403 incluso si intenta acceder
    mockCookieJar.delete(getClienteSessionCookieName());
    await setDepositoErpSession();
    await expect(obtenerComprobanteChequeParaDescargaDal(chequeId)).rejects.toThrowError(/Administración/i);
  });

  it('R4. /tienda/ingresar?revoked=1 expira cookie cliente obsoleta sin loop de redirección', async () => {
    const req = new NextRequest('http://localhost:3000/tienda/ingresar?revoked=1', {
      headers: {
        cookie: `${getClienteSessionCookieName()}=stale-revoked-cookie`
      }
    });
    const res = await middleware(req);
    expect(res.status).toBe(200);
    expect(res.headers.get('location')).toBeNull();
    const setCookie = res.headers.get('set-cookie') ?? '';
    expect(setCookie).toContain(getClienteSessionCookieName());
    expect(setCookie).toMatch(/Max-Age=0/i);
    expect(res.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');
  });

  it('R5. Subdominio TIENDA_HOST aplica Referrer-Policy correcto y habilita /api/cheques/*', async () => {
    const prevHost = process.env.TIENDA_HOST;
    process.env.TIENDA_HOST = 'mayorista.mibi.com.ar';
    try {
      const reqIngresar = new NextRequest('https://mayorista.mibi.com.ar/ingresar', {
        headers: { host: 'mayorista.mibi.com.ar' }
      });
      const resIngresar = await middleware(reqIngresar);
      expect(resIngresar.status).toBe(200);
      expect(resIngresar.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');

      const cuit = makeValidCuit(145);
      const reg = await registrarMayoristaDePrueba({
        email: 'r5.host@mibi.ar',
        cuit
      });
      const clienteToken = await signClienteSessionToken({
        scope: 'CLIENTE',
        clienteId: reg.payload.data!.cliente.id,
        email: 'r5.host@mibi.ar',
        razonSocial: 'Comercio Test S.R.L.',
        nombreFantasia: 'Comercio Test',
        cuit,
        descuentoPorc: 0,
        permiteCuentaCorriente: false,
        tokenVersion: 1
      });
      const reqRootAuth = new NextRequest('https://mayorista.mibi.com.ar/', {
        headers: {
          host: 'mayorista.mibi.com.ar',
          cookie: `${getClienteSessionCookieName()}=${clienteToken}`
        }
      });
      const resRootAuth = await middleware(reqRootAuth);
      expect(resRootAuth.status).toBe(200);
      expect(resRootAuth.headers.get('Referrer-Policy')).toBe('strict-origin-when-cross-origin');

      const reqApiCheque = new NextRequest('https://mayorista.mibi.com.ar/api/cheques/ch-1/comprobante', {
        headers: { host: 'mayorista.mibi.com.ar' }
      });
      const resApiCheque = await middleware(reqApiCheque);
      expect(resApiCheque.status).toBe(401);
    } finally {
      if (prevHost === undefined) {
        delete process.env.TIENDA_HOST;
      } else {
        process.env.TIENDA_HOST = prevHost;
      }
    }
  });

  it('R6. escapeHtml neutraliza vectores XSS en emails HTML', () => {
    const escaped = escapeHtml('<script>alert("xss")</script> & \'comillas\'');
    expect(escaped).not.toContain('<script>');
    expect(escaped).toBe('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;comillas&#39;');
  });

  it('R7. editarProductoCatalogoDal sincroniza variantes en catálogo preserving stock y desactivando eliminadas', async () => {
    await setAdminErpSession();
    const created = await crearProductoCatalogoDal({
      nombre: 'Producto Sync R7',
      rubro: 'chalecos',
      precioNeto: 25000,
      variantes: [
        { codigo: 'R7-A', etiqueta: 'Talle 1' },
        { codigo: 'R7-B', etiqueta: 'Talle 2' }
      ]
    });

    await editarProductoCatalogoDal(created.id, {
      nombre: 'Producto Sync R7 Editado',
      rubro: 'chalecos',
      precioNeto: 28000,
      variantes: [
        { codigo: 'R7-A', etiqueta: 'Talle 1 Renombrado' },
        { codigo: 'R7-C', etiqueta: 'Talle 3' }
      ]
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: true });
    const prod = cat.find((p) => p.idGrupo === created.idGrupo);
    expect(prod).toBeTruthy();
    const vA = prod!.variantes.find((v) => v.codigo === 'R7-A');
    const vB = prod!.variantes.find((v) => v.codigo === 'R7-B');
    const vC = prod!.variantes.find((v) => v.codigo === 'R7-C');
    expect(vA?.activo).toBe(true);
    expect(vA?.etiqueta).toBe('Talle 1 Renombrado');
    expect(vB?.activo).toBe(false);
    expect(vC?.activo).toBe(true);
    expect(vC?.stockActual).toBe(0);
  });

  it('R8. Split QR Tramo 2 EXPIRADO con Tramo 1 APROBADO expone puedeRegenerar=true y regenera sin perder Tramo 1', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({
      compraMinimaMontoNeto: 1000,
      compraMinimaUnidades: 1,
      topeQrTramo: 50000
    });
    await registrarMayoristaDePrueba({
      email: 'r8.splitqr@mibi.ar',
      cuit: makeValidCuit(143)
    });
    const { cliente } = await requireClienteSession();

    const creado = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6502', cantidad: 3 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'chk-r8-split'
    });
    const tramo1 = creado.pagos[0]!;
    expect(tramo1.tramosTotales).toBeGreaterThanOrEqual(2);

    const rawWebhook = JSON.stringify({
      externalPaymentId: tramo1.externalPaymentId,
      estado: 'APROBADO'
    });
    const webhookSig = signWebhookHmac(rawWebhook, getSimuladorWebhookSecret());
    await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: tramo1.externalPaymentId!,
      rawBody: rawWebhook,
      headers: new Headers({ 'x-mibi-signature': webhookSig }),
      estadoForzado: 'APROBADO'
    });

    const consulta1 = await obtenerEstadoPagoClienteDal(tramo1.id, cliente.id);
    const tramo2 = consulta1.tramoSiguiente!;
    expect(tramo2).toBeTruthy();
    expect(tramo2.tramoNumero).toBe(2);

    // Tramo 2 vencido por tiempo mientras Tramo 1 ya acreditó (montoAbonado > 0)
    const store = readLocalStore();
    const idx2 = store.pagosOnline.findIndex((p) => p.id === tramo2.id);
    store.pagosOnline[idx2]!.expiraAt = Date.now() - 60_000;
    writeLocalStore(store);

    const estadoVencidoTiempo = await obtenerEstadoPagoClienteDal(tramo2.id, cliente.id);
    expect(estadoVencidoTiempo.puedeRegenerar).toBe(true);
    expect(estadoVencidoTiempo.pedido.montoAbonado).toBeGreaterThan(0);

    // Con estado explícito EXPIRADO también habilita puedeRegenerar=true y conserva stock/Tramo 1
    const storeExp = readLocalStore();
    const idxExp = storeExp.pagosOnline.findIndex((p) => p.id === tramo2.id);
    storeExp.pagosOnline[idxExp]!.estado = 'EXPIRADO';
    writeLocalStore(storeExp);

    const estado2 = await obtenerEstadoPagoClienteDal(tramo2.id, cliente.id);
    expect(estado2.pago.estado).toBe('EXPIRADO');
    expect(estado2.puedeRegenerar).toBe(true);
    expect(estado2.pedido.montoAbonado).toBeGreaterThan(0);

    const regPago = await regenerarPagoExpiradoDal(tramo2.id, cliente.id);
    expect(regPago.estado).toBe('PENDIENTE');
    expect(regPago.tramoNumero).toBe(2);
    expect(
      readLocalStore().pagosOnline.find((p) => p.id === tramo1.id)?.estado
    ).toBe('APROBADO');
  });

  it('R9. subirComprobanteChequeClienteDal bloquea subida con 422 cuando el cheque ya pasó a PENDIENTE', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    const cliente = await registrarYHabilitarChequesMayorista({
      email: 'r9.cheque@mibi.ar',
      cuit: makeValidCuit(144)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-r9-recibido',
        cheques: [
          { tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }
        ]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    await setAdminErpSession();
    await confirmarChequesRecibidosPedidoDal({ pedidoId, expectedVersion: 1 });

    const pngBuffer = await sharp({
      create: { width: 80, height: 40, channels: 3, background: { r: 244, g: 182, b: 206 } }
    })
      .png()
      .toBuffer();

    await expect(
      subirComprobanteChequeClienteDal({
        chequeId,
        clienteId: cliente.id,
        inputBuffer: pngBuffer,
        fileName: 'tarde.png'
      })
    ).rejects.toMatchObject({ status: 422, code: 'CHEQUE_YA_RECIBIDO' });
  });

  it('R10. buildDefaultTiendaConfig mantiene coherencia canónica (mínimo $300.000, reserva 20 min)', () => {
    const def = buildDefaultTiendaConfig();
    expect(def.compraMinimaMontoNeto).toBe(300000);
    expect(def.minutosReservaStock).toBe(20);
    expect(def.modoAcceso).toBe('CERRADO_LINK_PRIVADO');
  });

  it('R11. Link privado P0-0: normaliza encoding/espacios/mayúsculas, preserva redirect legacy y registra 201 con cookie CLIENTE', async () => {
    const cfg = await obtenerTiendaConfigDal({ bypassCache: true });
    expect(cfg.invitacionActiva).toBe(true);

    // Token exacto
    expect((await verificarInvitacionMayoristaDal(cfg.tokenInvitacionMayorista)).valida).toBe(true);

    // Con espacios accidentales, encoding %20, punto final y mayúsculas UUID
    const encodedUppercase = encodeURIComponent(` ${cfg.tokenInvitacionMayorista.toUpperCase()}. `);
    expect(normalizeInviteToken(encodedUppercase)).toBe(cfg.tokenInvitacionMayorista.toLowerCase());
    expect((await verificarInvitacionMayoristaDal(encodedUppercase)).valida).toBe(true);

    // Redirección legacy /account/register/wholesale/[token]/ preserva el token exacto
    const reqLegacy = new NextRequest(
      `http://localhost:3000/account/register/wholesale/${cfg.tokenInvitacionMayorista}/`
    );
    const resLegacy = await middleware(reqLegacy);
    expect(resLegacy.status).toBe(307);
    expect(resLegacy.headers.get('location')).toBe(
      `http://localhost:3000/tienda/invitacion/${encodeURIComponent(cfg.tokenInvitacionMayorista)}`
    );

    // Contrato E2E formulario -> POST /api/tienda/auth/register -> 201 + cookie CLIENTE válida
    const cuit = makeValidCuit(146);
    const regReq = makeJsonPostRequest('http://localhost:3000/api/tienda/auth/register', {
      inviteToken: encodedUppercase,
      razonSocial: 'Patagonia R11 S.R.L.',
      nombreFantasia: 'Patagonia Kids R11',
      cuit,
      condicionIva: 'RI',
      email: 'r11.registro@mibi.ar',
      password: 'ClaveSegura2026',
      whatsapp: '11-5555-9999',
      domicilioFiscal: 'Ciudad de la Paz 2467',
      domicilioEntrega: 'Ciudad de la Paz 2467',
      localidad: 'Belgrano',
      provincia: 'CABA',
      transporteHabitual: 'Andreani',
      website_url: ''
    });
    const regRes = await registerClientePost(regReq);
    expect(regRes.status).toBe(201);
    const regJson = (await regRes.json()) as {
      ok: boolean;
      data: { autoLogin: boolean; cliente: { id: string; email: string } };
    };
    expect(regJson.ok).toBe(true);
    expect(regJson.data.autoLogin).toBe(true);
    expect(mockCookieJar.get(getClienteSessionCookieName())).toBeTruthy();
  });

  it('R12. Coherencia ERP clientes-modal <-> Tienda: rotar, pausar y reactivar reflejan en 0ms en ambos lados', async () => {
    await setAdminErpSession();
    const inicialAction = await listarClientesAdminAction();
    expect(inicialAction.ok).toBe(true);
    const oldToken = inicialAction.data!.config.tokenInvitacionMayorista;

    const newToken = await rotarTokenInvitacionDal();
    expect(newToken).not.toBe(oldToken);
    expect((await verificarInvitacionMayoristaDal(oldToken)).valida).toBe(false);
    expect((await verificarInvitacionMayoristaDal(newToken)).valida).toBe(true);

    const trasRotarAction = await listarClientesAdminAction();
    expect(trasRotarAction.ok).toBe(true);
    expect(trasRotarAction.data!.config.tokenInvitacionMayorista).toBe(newToken);

    await toggleInvitacionActivaDal(false);
    expect((await verificarInvitacionMayoristaDal(newToken)).valida).toBe(false);
    const trasPausarAction = await listarClientesAdminAction();
    expect(trasPausarAction.data!.config.invitacionActiva).toBe(false);

    await toggleInvitacionActivaDal(true);
    expect((await verificarInvitacionMayoristaDal(newToken)).valida).toBe(true);
    const trasReactivarAction = await listarClientesAdminAction();
    expect(trasReactivarAction.data!.config.invitacionActiva).toBe(true);
  });

  it('R13. Concurrencia idempotente al generar Tramo 2 en Split QR bajo Promise.all', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({
      compraMinimaMontoNeto: 1000,
      compraMinimaUnidades: 1,
      topeQrTramo: 2500000
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6502'))!;
    const qty = Math.max(2, Math.ceil(3_400_000 / (prod.precioNeto * 1.21)));
    await guardarProductoTiendaAdminDal({
      idGrupo: prod.idGrupo,
      variantesStock: [{ codigo: '6502', stockActual: qty + 10 }]
    });

    await registrarMayoristaDePrueba({
      email: 'r13.splitqr.conc@mibi.ar',
      cuit: makeValidCuit(147)
    });
    const { cliente } = await requireClienteSession();

    const creado = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6502', cantidad: qty }],
      metodo: 'QR_MODO',
      idempotencyKey: 'chk-r13-concurrente'
    });
    expect(creado.pedido.totalFacturado).toBeGreaterThan(2500000);
    const tramo1 = creado.pagos[0]!;
    expect(tramo1.tramosTotales).toBeGreaterThanOrEqual(2);

    const rawWebhook = JSON.stringify({
      externalPaymentId: tramo1.externalPaymentId,
      estado: 'APROBADO'
    });
    const webhookSig = signWebhookHmac(rawWebhook, getSimuladorWebhookSecret());
    await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: tramo1.externalPaymentId!,
      rawBody: rawWebhook,
      headers: new Headers({ 'x-mibi-signature': webhookSig }),
      estadoForzado: 'APROBADO'
    });

    const [resA, resB] = await Promise.all([
      obtenerEstadoPagoClienteDal(tramo1.id, cliente.id),
      obtenerEstadoPagoClienteDal(tramo1.id, cliente.id)
    ]);

    expect(resA.tramoSiguiente).toBeTruthy();
    expect(resB.tramoSiguiente).toBeTruthy();
    expect(resA.tramoSiguiente!.id).toBe(resB.tramoSiguiente!.id);
    expect(resA.todosPagos.filter((p) => p.tramoNumero === 2)).toHaveLength(1);
    expect(resB.todosPagos.filter((p) => p.tramoNumero === 2)).toHaveLength(1);

    const pagosPedido = readLocalStore().pagosOnline.filter((p) => p.pedidoId === creado.pedido.id);
    expect(pagosPedido).toHaveLength(2);
    expect(pagosPedido.map((p) => p.tramoNumero).sort((a, b) => a - b)).toEqual([1, 2]);
  });

  it('R14. Validación Zod en Server Actions de Tienda Admin rechaza antes de tocar persistencia', async () => {
    const reg = await registrarMayoristaDePrueba({
      email: 'r14.zod@mibi.ar',
      cuit: makeValidCuit(148)
    });
    const clienteId = reg.payload.data!.cliente.id;

    await setAdminErpSession();
    const resCli = await actualizarClienteAdminAction(clienteId, { descuentoPorc: 150 });
    expect(resCli.ok).toBe(false);
    expect(readLocalStore().clientes.find((c) => c.id === clienteId)?.descuentoPorc).toBe(0);

    const prodAntes = readLocalStore().catalogoProductos.find((p) => p.idGrupo === CHALECO_SHARK_GRUPO)!;
    const resProdNeg = await guardarProductoTiendaAdminAction({
      idGrupo: CHALECO_SHARK_GRUPO,
      precioNeto: -10
    });
    expect(resProdNeg.ok).toBe(false);

    const resProdLista = await guardarProductoTiendaAdminAction({
      idGrupo: CHALECO_SHARK_GRUPO,
      precioNeto: 10000,
      precioListaAnterior: 9000
    });
    expect(resProdLista.ok).toBe(false);
    const prodDespues = readLocalStore().catalogoProductos.find((p) => p.idGrupo === CHALECO_SHARK_GRUPO)!;
    expect(prodDespues.precioNeto).toBe(prodAntes.precioNeto);

    const cfgAntes = await obtenerTiendaConfigDal({ bypassCache: true });
    const resCfgMinutos = await actualizarTiendaConfigAction({ minutosReservaStock: 999 });
    expect(resCfgMinutos.ok).toBe(false);
    const resCfgTope = await actualizarTiendaConfigAction({ topeQrTramo: 100 });
    expect(resCfgTope.ok).toBe(false);
    const cfgDespues = await obtenerTiendaConfigDal({ bypassCache: true });
    expect(cfgDespues.minutosReservaStock).toBe(cfgAntes.minutosReservaStock);
    expect(cfgDespues.topeQrTramo).toBe(cfgAntes.topeQrTramo);
  });

  it('R15. Resolución multi-dominio tiendaPublicBaseUrl en listarClientesAdminAction', async () => {
    await setAdminErpSession();
    const prevTiendaHost = process.env.TIENDA_HOST;
    try {
      process.env.TIENDA_HOST = 'https://mayorista.mibi.com.ar/';
      const resConHost = await listarClientesAdminAction();
      expect(resConHost.ok).toBe(true);
      expect(resConHost.data?.tiendaPublicBaseUrl).toEqual({
        origin: 'https://mayorista.mibi.com.ar',
        usesTiendaHost: true
      });

      delete process.env.TIENDA_HOST;
      const resSinHost = await listarClientesAdminAction();
      expect(resSinHost.ok).toBe(true);
      expect(resSinHost.data?.tiendaPublicBaseUrl).toBeNull();
    } finally {
      if (prevTiendaHost === undefined) {
        delete process.env.TIENDA_HOST;
      } else {
        process.env.TIENDA_HOST = prevTiendaHost;
      }
    }
  });

  it('R16. Poda anti-memory-leak en Rate Limiter elimina expirados y respeta tope maxEntries', () => {
    const now = Date.now();
    const map = new Map<string, { count: number; resetAt: number }>();
    for (let i = 0; i < 600; i++) {
      map.set(`exp:${i}`, { count: 1, resetAt: now - 1000 - i });
    }
    for (let i = 0; i < 10; i++) {
      map.set(`live:${i}`, { count: 2, resetAt: now + 60_000 });
    }

    const removed = pruneExpiredBuckets(map, now, 2000);
    expect(removed).toBe(600);
    expect(map.size).toBe(10);

    const mapCap = new Map<string, { count: number; resetAt: number }>();
    for (let i = 0; i < 12; i++) {
      mapCap.set(`k:${i}`, { count: 1, resetAt: now + 60_000 });
    }
    const removedCap = pruneExpiredBuckets(mapCap, now, 5);
    expect(removedCap).toBe(7);
    expect(mapCap.size).toBe(5);
    expect(Array.from(mapCap.keys())).toEqual(['k:7', 'k:8', 'k:9', 'k:10', 'k:11']);
  });

  it('R17. Contrato numeroCheque en subirComprobanteChequeClienteDal devuelve número normalizado', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    const cliente = await registrarYHabilitarChequesMayorista({
      email: 'r17.cheque.num@mibi.ar',
      cuit: makeValidCuit(149)
    });

    const cat = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const prod = cat.find((p) => p.variantes.some((v) => v.codigo === '6504'))!;
    const total = round2(prod.precioNeto * 1.21);
    const hoy = getTodayISO();

    const rCheckout = await checkoutPost(
      makeJsonPostRequest('http://localhost:3000/api/tienda/checkout', {
        items: [{ codigo: '6504', cantidad: 1 }],
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey: 'chk-r17-num',
        cheques: [
          { tipo: 'ECHEQ', monto: total, fechaAcreditacion: addDaysISO(hoy, 30), banco: 'Galicia' }
        ]
      })
    );
    const pedidoId = ((await rCheckout.json()) as { data: { pedido: { id: string } } }).data.pedido.id;
    const chequeId = readLocalStore().pedidos.find((p) => p.id === pedidoId)!.cheques![0]!.id;

    const pdfBytes = Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n', 'utf8');
    const result = await subirComprobanteChequeClienteDal({
      chequeId,
      clienteId: cliente.id,
      fileName: 'cheque-00881122.pdf',
      inputBuffer: pdfBytes,
      numeroCheque: '   00881122   '
    });

    expect(result.numeroCheque).toBe('00881122');
  });

  it('M12. Webhook de Tienda Mayorista (QR_MODO/TARJETA) espeja cobro único idempotente en pedido_pagos', async () => {
    await setAdminErpSession();
    await actualizarTiendaConfigDal({ compraMinimaMontoNeto: 1000, compraMinimaUnidades: 1 });
    await registrarMayoristaDePrueba({
      email: 'm12.espejo@mibi.ar',
      cuit: makeValidCuit(155),
      nombreFantasia: 'Comercio Espejo Ledger'
    });
    const { cliente } = await requireClienteSession();

    const creado = await crearPedidoDesdeTiendaDal({
      cliente,
      items: [{ codigo: '6504', cantidad: 1 }],
      metodo: 'QR_MODO',
      idempotencyKey: 'm12-webhook-espejo'
    });
    const pagoInicial = creado.pagos[0]!;

    const rawWebhook = JSON.stringify({
      externalPaymentId: pagoInicial.externalPaymentId,
      estado: 'APROBADO'
    });
    const webhookSig = signWebhookHmac(rawWebhook, getSimuladorWebhookSecret());

    const w1 = await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: pagoInicial.externalPaymentId!,
      rawBody: rawWebhook,
      headers: new Headers({ 'x-mibi-signature': webhookSig }),
      estadoForzado: 'APROBADO'
    });
    expect(w1.ok).toBe(true);
    expect(w1.idempotentReplay).toBe(false);

    // Reintento duplicado del webhook (idempotencia estricta)
    const w2 = await procesarWebhookPagoDal({
      proveedor: 'SIMULADOR',
      externalPaymentId: pagoInicial.externalPaymentId!,
      rawBody: rawWebhook,
      headers: new Headers({ 'x-mibi-signature': webhookSig }),
      estadoForzado: 'APROBADO'
    });
    expect(w2.idempotentReplay).toBe(true);

    const storeAfter = readLocalStore();
    const pedAfter = storeAfter.pedidos.find((p) => p.id === creado.pedido.id)!;
    expect(pedAfter.pagos?.length).toBe(1);
    expect(pedAfter.pagos?.[0]?.origenCarga).toBe('TIENDA_WEB');
    expect(pedAfter.pagos?.[0]?.pagoOnlineId).toBe(pagoInicial.id);
    expect(pedAfter.pagos?.[0]?.medio).toBe('QR_MODO');
    expect(pedAfter.pagos?.[0]?.cuentaDestino).toBe('Santander');
    expect(pedAfter.pagos?.[0]?.monto).toBe(pagoInicial.monto);
    expect(pedAfter.montoAbonado).toBe(creado.pedido.totalFacturado);
    expect(pedAfter.estadoPago).toBe('Pagado');
  });
});
