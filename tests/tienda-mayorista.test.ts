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

import { POST as loginClientePost } from '@/app/api/tienda/auth/login/route';
import { POST as registerClientePost } from '@/app/api/tienda/auth/register/route';
import { PATCH as patchMiCuentaRoute } from '@/app/api/tienda/mi-cuenta/route';
import { POST as checkoutPost } from '@/app/api/tienda/checkout/route';
import { POST as webhookPost } from '@/app/api/webhooks/pagos/[proveedor]/route';
import {
  getClienteSessionFromCookies,
  requireClienteSession,
  setClienteSessionCookie
} from '@/lib/auth/cliente-session';
import { getClienteSessionCookieName, getSessionCookieName } from '@/lib/auth/jwt';
import { getSessionFromCookies, setSessionCookie } from '@/lib/auth/session';
import { AuthError, requireSession } from '@/lib/dal/auth';
import { crearProductoCatalogoDal } from '@/lib/dal/catalogo';
import {
  actualizarClienteAdminDal,
  autenticarClienteDal,
  listarClientesAdminDal,
  rotarTokenInvitacionDal,
  toggleInvitacionActivaDal,
  verificarInvitacionMayoristaDal
} from '@/lib/dal/clientes';
import { listarPedidosDal } from '@/lib/dal/pedidos';
import {
  actualizarTiendaConfigDal,
  guardarProductoTiendaAdminDal,
  listarCatalogoTiendaDal,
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
import { readLocalStore, writeLocalStore } from '@/lib/db';
import { generarBufferHojaDeposito } from '@/lib/excel-exporter';
import { calcularTramosPagoQr, round2 } from '@/lib/finanzas';
import { validarCuit } from '@/lib/import/numeros';
import { getPaymentAdapter, getSimuladorWebhookSecret, signWebhookHmac } from '@/lib/pagos/adapter';
import { generarQrSvg } from '@/lib/pagos/qr-svg';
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
});
