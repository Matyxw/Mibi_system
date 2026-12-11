import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import * as XLSX from 'xlsx';
import { z } from 'zod';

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

import { imputarPagoMultiPedidoAction } from '@/app/actions/pedidos-actions';
import { GET as getExportTesoreria } from '@/app/api/export/tesoreria/route';
import { GET as getHealthRoute } from '@/app/api/health/route';
import { setSessionCookie } from '@/lib/auth/session';
import { AuthError } from '@/lib/dal/auth';
import {
  ConflictError,
  crearPedidoDal,
  derivarClientRequestIdItem,
  imputarPagoMultiPedidoDal,
  listarPedidosDal
} from '@/lib/dal/pedidos';
import { readLocalStore, writeLocalStore } from '@/lib/db';
import { generarExcelTesoreria } from '@/lib/excel-exporter';
import { fromCents, recalcularPedido, toCents } from '@/lib/finanzas';
import {
  calcularDistribucionFifo,
  consolidarCuentasCorrientes,
  construirCarteraGlobalCheques,
  construirLibroCaja
} from '@/lib/tesoreria';
import type { ChequePedido, LineaPedido, PagoPedido, Pedido, PedidoBase } from '@/lib/types';
import { generarMensajeEstadoCuentaWhatsApp } from '@/lib/whatsapp';
import { middleware } from '@/middleware';

const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
const VENTAS_ID = '00000000-0000-4000-8000-000000000002';
const DEPOSITO_ID = '00000000-0000-4000-8000-000000000006';

let tempStoreFile = '';
let savedDbUrl: string | undefined;
let savedAuthSecret: string | undefined;
let savedTiendaHost: string | undefined;

const makeLinea = (cantidadTotal: number): LineaPedido => ({
  idLinea: 'ln-1',
  idGrupo: '6504-6505',
  orden: 1,
  nombreProducto: 'Chaleco Shark Flotación Retirable',
  rubro: 'Chalecos',
  precioUnitarioNeto: 51_270,
  cantidadTotal,
  notaCliente: '',
  estado: 'OK',
  requiereRevision: false,
  desglose: [{ codigo: '6504', etiqueta: 'T1', cantidad: cantidadTotal }]
});

const makePedidoOverride = (params: {
  id: string;
  numeroPedido: string;
  cliente: string;
  clienteId?: string | null;
  fechaPedido: string;
  totalFacturado: number;
  pagos?: PagoPedido[];
  cheques?: ChequePedido[];
  whatsapp?: string;
  vendedor?: string;
  version?: number;
}): Pedido => {
  const base: PedidoBase = {
    id: params.id,
    numeroPedido: params.numeroPedido,
    cliente: params.cliente,
    clienteId: params.clienteId ?? null,
    vendedor: params.vendedor ?? 'Juancho',
    whatsapp: params.whatsapp ?? '1155551111',
    fechaPedido: params.fechaPedido,
    despachoPrevisto: '',
    lineas: [],
    totalFacturadoOverride: params.totalFacturado,
    descuentoPorc: 0,
    medioPago: 'Sin pagar',
    montoAbonado: 0,
    montoAbonadoDirecto: 0,
    montoCheque: 0,
    chequeAcreditado: false,
    fechaRecepcionCheque: '',
    fechaAcreditacionCheque: '',
    detalleCheque: '',
    cheques: params.cheques ?? [],
    pagos: params.pagos ?? [],
    estadoArmado: 'Por armar',
    estadoEnvio: 'Pendiente',
    transporte: '',
    nroSeguimiento: '',
    observaciones: '',
    version: params.version ?? 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    historial: []
  };
  return recalcularPedido(base);
};

const setSessionForRole = async (rol: 'ADMIN' | 'VENTAS' | 'VENTAS_DEPOSITO' | 'DEPOSITO') => {
  const userId = rol === 'ADMIN' ? ADMIN_ID : rol === 'DEPOSITO' ? DEPOSITO_ID : VENTAS_ID;
  await setSessionCookie({
    userId,
    username: rol.toLowerCase(),
    nombre: rol,
    rol,
    tokenVersion: 1
  });
};

describe('Módulo Tesorería Enterprise MIBI (F1–F18)', () => {
  beforeAll(() => {
    savedDbUrl = process.env.DATABASE_URL;
    savedAuthSecret = process.env.AUTH_SECRET;
    savedTiendaHost = process.env.TIENDA_HOST;
    delete process.env.DATABASE_URL;
    process.env.AUTH_SECRET = 'mibi-test-secret-super-largo-para-vitest-32bytes!';
    tempStoreFile = path.join(os.tmpdir(), `mibi-tesoreria-test-${Date.now()}.json`);
    process.env.MIBI_LOCAL_STORE_FILE = tempStoreFile;
  });

  afterAll(() => {
    delete process.env.MIBI_LOCAL_STORE_FILE;
    if (savedDbUrl !== undefined) process.env.DATABASE_URL = savedDbUrl;
    if (savedAuthSecret !== undefined) process.env.AUTH_SECRET = savedAuthSecret;
    else delete process.env.AUTH_SECRET;
    if (savedTiendaHost !== undefined) process.env.TIENDA_HOST = savedTiendaHost;
    else delete process.env.TIENDA_HOST;
    if (tempStoreFile && fs.existsSync(tempStoreFile)) {
      fs.rmSync(tempStoreFile, { force: true });
    }
  });

  beforeEach(() => {
    mockCookieJar.clear();
    if (fs.existsSync(tempStoreFile)) {
      fs.rmSync(tempStoreFile, { force: true });
    }
    const store = readLocalStore();
    store.pedidos = [];
    store.pedidoAsignaciones = [];
    writeLocalStore(store);
  });

  it('F1 — Consolidación híbrida de Cuentas Corrientes unifica clienteId + Excel/tildes y ordena por mayor deuda', () => {
    const hoy = '2026-12-11';
    const pedidos: Pedido[] = [
      makePedidoOverride({
        id: 'p1',
        numeroPedido: '0001',
        cliente: 'Almanero SRL',
        clienteId: 'cli-almanero',
        fechaPedido: '2026-11-20',
        totalFacturado: 1_000_000.25,
        pagos: [
          {
            id: 'pg-1',
            fechaPago: '2026-11-25',
            monto: 250_000.05,
            medio: 'TRANSFERENCIA',
            cuentaDestino: 'Santander',
            referencia: '',
            observaciones: '',
            estado: 'ACREDITADO',
            motivoAnulacion: '',
            origenCarga: 'ERP',
            tieneComprobante: false,
            creadoPorNombre: 'Admin'
          }
        ]
      }),
      makePedidoOverride({
        id: 'p2',
        numeroPedido: '0002',
        cliente: '  almánero   SRL. ',
        clienteId: null,
        fechaPedido: '2026-12-01',
        totalFacturado: 500_000.8,
        cheques: [
          {
            id: 'ch-1',
            monto: 100_000,
            tipo: 'FISICO',
            numeroCheque: '111',
            banco: 'Galicia',
            emisor: 'Almanero',
            fechaRecepcion: '2026-12-01',
            fechaAcreditacion: '2026-12-20',
            estado: 'PENDIENTE',
            motivoRechazo: '',
            observaciones: ''
          }
        ]
      }),
      makePedidoOverride({
        id: 'p3',
        numeroPedido: '0003',
        cliente: 'CHARCO',
        clienteId: null,
        fechaPedido: '2026-12-05',
        totalFacturado: 3_000_000
      })
    ];

    const res = consolidarCuentasCorrientes(pedidos, hoy);
    expect(res.cantidadClientesTotal).toBe(2);
    expect(res.cuentas[0]?.nombreVisible).toBe('CHARCO');
    expect(res.cuentas[1]?.clienteId).toBe('cli-almanero');
    expect(res.cuentas[1]?.cantidadPedidos).toBe(2);
    expect(res.cuentas[1]?.totalFacturado).toBe(1_500_001.05);
    expect(res.cuentas[1]?.totalCobrado).toBe(250_000.05);
    expect(res.cuentas[1]?.totalEnChequesPendientes).toBe(100_000);
    expect(res.cuentas[1]?.totalSinCubrir).toBe(1_150_001);
  });

  it('F2 — AR Aging (0-30 / 31-60 / 61-90 / +90d) asigna buckets exactos en calendario Buenos Aires', () => {
    const hoy = '2026-12-11';
    const pedidos: Pedido[] = [
      makePedidoOverride({
        id: 'a1',
        numeroPedido: '0010',
        cliente: 'Cliente Aging',
        fechaPedido: '2026-12-01', // 10d -> 0-30
        totalFacturado: 100_000.1
      }),
      makePedidoOverride({
        id: 'a2',
        numeroPedido: '0009',
        cliente: 'Cliente Aging',
        fechaPedido: '2026-10-27', // 45d -> 31-60
        totalFacturado: 200_000.2
      }),
      makePedidoOverride({
        id: 'a3',
        numeroPedido: '0008',
        cliente: 'Cliente Aging',
        fechaPedido: '2026-09-27', // 75d -> 61-90
        totalFacturado: 300_000.3
      }),
      makePedidoOverride({
        id: 'a4',
        numeroPedido: '0007',
        cliente: 'Cliente Aging',
        fechaPedido: '2026-08-13', // 120d -> +90
        totalFacturado: 400_000.4
      })
    ];

    const res = consolidarCuentasCorrientes(pedidos, hoy);
    const cta = res.cuentas[0]!;
    expect(cta.diasDeudaMasAntigua).toBe(120);
    expect(cta.aging).toEqual({
      d0a30: 100_000.1,
      d31a60: 200_000.2,
      d61a90: 300_000.3,
      mas90: 400_000.4,
      totalSinCubrir: 1_000_001
    });
    const sumBucketsCents =
      toCents(cta.aging.d0a30) +
      toCents(cta.aging.d31a60) +
      toCents(cta.aging.d61a90) +
      toCents(cta.aging.mas90);
    expect(sumBucketsCents).toBe(toCents(cta.totalSinCubrir));
  });

  it('F3 — Motor FIFO Multi-Pedido distribuye $1.000.000,55 del más antiguo al más nuevo y respeta cheques pendientes', () => {
    const p1 = makePedidoOverride({
      id: 'p1',
      numeroPedido: '0001',
      cliente: 'Casa Test',
      fechaPedido: '2026-10-01',
      totalFacturado: 500_000
    });
    const p2 = makePedidoOverride({
      id: 'p2',
      numeroPedido: '0002',
      cliente: 'Casa Test',
      fechaPedido: '2026-10-15',
      totalFacturado: 800_000
    });
    const p3 = makePedidoOverride({
      id: 'p3',
      numeroPedido: '0003',
      cliente: 'Casa Test',
      fechaPedido: '2026-11-01',
      totalFacturado: 400_000
    });

    const fifo = calcularDistribucionFifo([p3, p1, p2], 1_000_000.55);
    expect(fifo.totalAsignado).toBe(1_000_000.55);
    expect(fifo.remanenteSinAsignar).toBe(0);
    expect(fifo.asignaciones).toHaveLength(2);
    expect(fifo.asignaciones[0]?.pedidoId).toBe('p1');
    expect(fifo.asignaciones[0]?.monto).toBe(500_000);
    expect(fifo.asignaciones[0]?.quedaSaldado).toBe(true);
    expect(fifo.asignaciones[1]?.pedidoId).toBe('p2');
    expect(fifo.asignaciones[1]?.monto).toBe(500_000.55);
    expect(fifo.asignaciones[1]?.deudaDespues).toBe(299_999.45);
    expect(fifo.asignaciones[1]?.quedaSaldado).toBe(false);

    // Con cheque pendiente de $200.000 sobre p1 ($500k total -> deudaSinRespaldo $300k)
    const p1ConCheque = makePedidoOverride({
      id: 'p1c',
      numeroPedido: '0001',
      cliente: 'Casa Test',
      fechaPedido: '2026-10-01',
      totalFacturado: 500_000,
      cheques: [
        {
          id: 'ch-p1',
          monto: 200_000,
          tipo: 'ECHEQ',
          numeroCheque: '999',
          banco: 'Santander',
          emisor: 'Casa Test',
          fechaRecepcion: '2026-10-01',
          fechaAcreditacion: '2026-12-30',
          estado: 'PENDIENTE',
          motivoRechazo: '',
          observaciones: ''
        }
      ]
    });
    const fifoConCheque = calcularDistribucionFifo([p1ConCheque, p2], 400_000);
    expect(fifoConCheque.asignaciones[0]?.monto).toBe(300_000);
    expect(fifoConCheque.asignaciones[0]?.quedaSaldado).toBe(false);
    expect(fifoConCheque.asignaciones[1]?.monto).toBe(100_000);
  });

  it('F4 — Excedente FIFO nunca sobre-imputa y devuelve remanenteSinAsignar exacto al centavo', () => {
    const p1 = makePedidoOverride({
      id: 'e1',
      numeroPedido: '0001',
      cliente: 'Cliente Excedente',
      fechaPedido: '2026-11-01',
      totalFacturado: 120_000.3
    });
    const res = calcularDistribucionFifo([p1], 200_000.75);
    expect(res.totalAsignado).toBe(120_000.3);
    expect(res.remanenteSinAsignar).toBe(80_000.45);
    expect(toCents(res.totalAsignado) + toCents(res.remanenteSinAsignar)).toBe(20_000_075);
  });

  it('F5 — derivarClientRequestIdItem genera UUID RFC-4122 determinístico y distinto por pedido/lote', () => {
    const u1 = derivarClientRequestIdItem('11111111-1111-4111-8111-111111111111', 'ped-A');
    const u1Again = derivarClientRequestIdItem('11111111-1111-4111-8111-111111111111', 'ped-A');
    const u2 = derivarClientRequestIdItem('11111111-1111-4111-8111-111111111111', 'ped-B');
    const u3 = derivarClientRequestIdItem('22222222-2222-4222-8222-222222222222', 'ped-A');

    expect(z.string().uuid().safeParse(u1).success).toBe(true);
    expect(u1).toBe(u1Again);
    expect(u1).not.toBe(u2);
    expect(u1).not.toBe(u3);
  });

  it('F6 — Imputación Atómica Multi-Pedido ACID actualiza pagos, saldos, versiones e historial en ambos pedidos', async () => {
    await setSessionForRole('ADMIN');
    const ped1 = await crearPedidoDal({
      cliente: 'Almanero SRL',
      vendedor: 'Juancho',
      whatsapp: '1155551234',
      fechaPedido: '2026-11-10',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(18)] // ~$1.116.660,60 c/u
    });
    const ped2 = await crearPedidoDal({
      cliente: 'Almanero SRL',
      vendedor: 'Juancho',
      whatsapp: '1155551234',
      fechaPedido: '2026-11-20',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(18)]
    });

    const fifo = calcularDistribucionFifo([ped1, ped2], 1_500_000);
    const reqUuid = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

    const res = await imputarPagoMultiPedidoDal({
      clientRequestId: reqUuid,
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'Santander',
      referencia: 'TRF-8801',
      asignaciones: fifo.asignaciones.map((a) => ({
        pedidoId: a.pedidoId,
        expectedVersion: a.expectedVersion,
        monto: a.monto
      }))
    });

    expect(res.idempotente).toBe(false);
    expect(res.cantidadPedidos).toBe(2);
    expect(res.totalImputado).toBe(1_500_000);

    const lista = await listarPedidosDal();
    const u1 = lista.find((p) => p.id === ped1.id)!;
    const u2 = lista.find((p) => p.id === ped2.id)!;

    expect(u1.estadoPago).toBe('Pagado');
    expect(u1.saldoPendiente).toBe(0);
    expect(u1.version).toBe(ped1.version + 1);
    expect(u1.pagos?.length).toBe(1);
    expect(u1.historial[0]?.accion).toContain('Imputó cobro en lote');

    expect(u2.estadoPago).toBe('Pendiente');
    expect(u2.montoAbonado).toBe(fromCents(toCents(1_500_000) - toCents(ped1.totalFacturado)));
    expect(u2.saldoPendiente).toBe(
      fromCents(toCents(ped2.totalFacturado) - (toCents(1_500_000) - toCents(ped1.totalFacturado)))
    );
    expect(u2.version).toBe(ped2.version + 1);
    expect(u2.pagos?.length).toBe(1);
  });

  it('F7 — Idempotencia de Lote (clientRequestId) devuelve idempotente=true con 0 pagos o versiones extra', async () => {
    await setSessionForRole('ADMIN');
    const ped1 = await crearPedidoDal({
      cliente: 'Tokema Toys',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: '2026-11-15',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(10)]
    });

    const payload = {
      clientRequestId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      fechaPago: '2026-12-11',
      medio: 'EFECTIVO' as const,
      cuentaDestino: 'Caja Belgrano' as const,
      asignaciones: [{ pedidoId: ped1.id, expectedVersion: ped1.version, monto: 200_000 }]
    };

    const r1 = await imputarPagoMultiPedidoDal(payload);
    const r2 = await imputarPagoMultiPedidoDal(payload);

    expect(r1.idempotente).toBe(false);
    expect(r2.idempotente).toBe(true);
    expect(r2.totalImputado).toBe(200_000);

    const actual = (await listarPedidosDal()).find((p) => p.id === ped1.id)!;
    expect(actual.version).toBe(ped1.version + 1);
    expect(actual.pagos?.length).toBe(1);
    expect(actual.montoAbonado).toBe(200_000);
  });

  it('F8 — Atomicidad Todo-o-Nada ante ConflictError preserva el 1.er pedido 100% intacto', async () => {
    await setSessionForRole('ADMIN');
    const ped1 = await crearPedidoDal({
      cliente: 'Atomico Uno',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: '2026-11-01',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(10)]
    });
    const ped2 = await crearPedidoDal({
      cliente: 'Atomico Uno',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: '2026-11-02',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(10)]
    });

    await expect(
      imputarPagoMultiPedidoDal({
        clientRequestId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
        fechaPago: '2026-12-11',
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander',
        asignaciones: [
          { pedidoId: ped1.id, expectedVersion: ped1.version, monto: 200_000 },
          { pedidoId: ped2.id, expectedVersion: ped2.version + 99, monto: 200_000 }
        ]
      })
    ).rejects.toThrow(ConflictError);

    const lista = await listarPedidosDal();
    const p1After = lista.find((p) => p.id === ped1.id)!;
    expect(p1After.version).toBe(ped1.version);
    expect(p1After.pagos?.length ?? 0).toBe(0);
    expect(p1After.montoAbonado).toBe(0);
  });

  it('F9 — Atomicidad Todo-o-Nada ante sobrecobro en 2.º pedido deja al 1.er pedido intacto', async () => {
    await setSessionForRole('ADMIN');
    const ped1 = await crearPedidoDal({
      cliente: 'Atomico Dos',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: '2026-11-01',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(10)]
    });
    const ped2 = await crearPedidoDal({
      cliente: 'Atomico Dos',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: '2026-11-02',
      despachoPrevisto: '',
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [makeLinea(2)]
    });

    await expect(
      imputarPagoMultiPedidoDal({
        clientRequestId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
        fechaPago: '2026-12-11',
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander',
        asignaciones: [
          { pedidoId: ped1.id, expectedVersion: ped1.version, monto: 200_000 },
          { pedidoId: ped2.id, expectedVersion: ped2.version, monto: ped2.totalFacturado + 5_000 }
        ]
      })
    ).rejects.toThrow(/supera su saldo sin cubrir/i);

    const p1After = (await listarPedidosDal()).find((p) => p.id === ped1.id)!;
    expect(p1After.version).toBe(ped1.version);
    expect(p1After.pagos?.length ?? 0).toBe(0);
    expect(p1After.montoAbonado).toBe(0);
  });

  it('F10 — Seguridad RBAC bloquea con 403 AuthError a VENTAS, VENTAS_DEPOSITO y DEPOSITO', async () => {
    const sample = {
      clientRequestId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA' as const,
      cuentaDestino: 'Santander' as const,
      asignaciones: [{ pedidoId: 'x', expectedVersion: 1, monto: 100 }]
    };

    for (const rol of ['VENTAS', 'VENTAS_DEPOSITO', 'DEPOSITO'] as const) {
      await setSessionForRole(rol);
      await expect(imputarPagoMultiPedidoDal(sample)).rejects.toThrow(AuthError);
      const actRes = await imputarPagoMultiPedidoAction(sample);
      expect(actRes.ok).toBe(false);
    }
  });

  it('F11 — Validación zod estricta en imputarPagoMultiPedidoAction rechaza payloads inválidos', async () => {
    await setSessionForRole('ADMIN');

    const vacio = await imputarPagoMultiPedidoAction({
      clientRequestId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'Santander',
      asignaciones: []
    });
    expect(vacio.ok).toBe(false);

    const dup = await imputarPagoMultiPedidoAction({
      clientRequestId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'Santander',
      asignaciones: [
        { pedidoId: 'p1', expectedVersion: 1, monto: 100 },
        { pedidoId: 'p1', expectedVersion: 1, monto: 200 }
      ]
    });
    expect(dup.ok).toBe(false);

    const montoNeg = await imputarPagoMultiPedidoAction({
      clientRequestId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'Santander',
      asignaciones: [{ pedidoId: 'p1', expectedVersion: 1, monto: 0 }]
    });
    expect(montoNeg.ok).toBe(false);

    const badCuenta = await imputarPagoMultiPedidoAction({
      clientRequestId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'BancoInventado' as unknown as 'Santander',
      asignaciones: [{ pedidoId: 'p1', expectedVersion: 1, monto: 100 }]
    });
    expect(badCuenta.ok).toBe(false);

    const badUuid = await imputarPagoMultiPedidoAction({
      clientRequestId: 'no-es-uuid',
      fechaPago: '2026-12-11',
      medio: 'TRANSFERENCIA',
      cuentaDestino: 'Santander',
      asignaciones: [{ pedidoId: 'p1', expectedVersion: 1, monto: 100 }]
    });
    expect(badUuid.ok).toBe(false);
  });

  it('F12 — Cartera Global de Cheques y Cashflow Mensual clasifica todos los buckets en centavos exactos', () => {
    const hoy = '2026-12-11';
    const ped = makePedidoOverride({
      id: 'cped',
      numeroPedido: '0030',
      cliente: 'CHARCO',
      fechaPedido: '2026-12-09',
      totalFacturado: 2_000_000,
      cheques: [
        { id: 'c1', monto: 100_000.1, tipo: 'FISICO', numeroCheque: '1', banco: 'Galicia', emisor: 'A', fechaRecepcion: '2026-12-09', fechaAcreditacion: '2026-12-10', estado: 'PENDIENTE', motivoRechazo: '', observaciones: '' }, // AL_COBRO (-1d)
        { id: 'c2', monto: 200_000.2, tipo: 'ECHEQ', numeroCheque: '2', banco: 'Santander', emisor: 'A', fechaRecepcion: '2026-12-09', fechaAcreditacion: '2026-12-16', estado: 'PENDIENTE', motivoRechazo: '', observaciones: '' }, // PROX_7D (+5d)
        { id: 'c3', monto: 300_000.3, tipo: 'FISICO', numeroCheque: '3', banco: 'BBVA', emisor: 'A', fechaRecepcion: '2026-12-09', fechaAcreditacion: '2027-01-05', estado: 'PENDIENTE', motivoRechazo: '', observaciones: '' }, // PROX_30D (+25d)
        { id: 'c4', monto: 400_000.4, tipo: 'ECHEQ', numeroCheque: '4', banco: 'Macro', emisor: 'A', fechaRecepcion: '2026-12-09', fechaAcreditacion: '2027-02-15', estado: 'PENDIENTE', motivoRechazo: '', observaciones: '' }, // MAS_30D (+66d)
        { id: 'c5', monto: 50_000, tipo: 'ECHEQ', numeroCheque: '5', banco: 'ICBC', emisor: 'A', fechaRecepcion: '2026-12-09', fechaAcreditacion: '2026-12-28', estado: 'POR_RECIBIR', motivoRechazo: '', observaciones: '' },
        { id: 'c6', monto: 60_000, tipo: 'FISICO', numeroCheque: '6', banco: 'Nacion', emisor: 'A', fechaRecepcion: '2026-11-01', fechaAcreditacion: '2026-12-01', estado: 'ACREDITADO', motivoRechazo: '', observaciones: '' },
        { id: 'c7', monto: 70_000, tipo: 'FISICO', numeroCheque: '7', banco: 'Patagonia', emisor: 'A', fechaRecepcion: '2026-11-01', fechaAcreditacion: '2026-12-05', estado: 'RECHAZADO', motivoRechazo: 'Sin fondos', observaciones: '' }
      ]
    });

    const cartera = construirCarteraGlobalCheques([ped], hoy);
    expect(cartera.totales.alCobro).toEqual({ cantidad: 1, monto: 100_000.1 });
    expect(cartera.totales.prox7d).toEqual({ cantidad: 1, monto: 200_000.2 });
    expect(cartera.totales.prox30d).toEqual({ cantidad: 1, monto: 300_000.3 });
    expect(cartera.totales.mas30d).toEqual({ cantidad: 1, monto: 400_000.4 });
    expect(cartera.totales.porRecibir).toEqual({ cantidad: 1, monto: 50_000 });
    expect(cartera.totales.acreditados).toEqual({ cantidad: 1, monto: 60_000 });
    expect(cartera.totales.rechazados).toEqual({ cantidad: 1, monto: 70_000 });
    expect(cartera.totales.totalPendienteCartera).toEqual({ cantidad: 4, monto: 1_000_001 });

    expect(cartera.proyeccionMensual).toEqual([
      { mesClave: '2026-12', mesLabel: 'Dic 2026', cantidad: 2, monto: 300_000.3 },
      { mesClave: '2027-01', mesLabel: 'Ene 2027', cantidad: 1, monto: 300_000.3 },
      { mesClave: '2027-02', mesLabel: 'Feb 2027', cantidad: 1, monto: 400_000.4 }
    ]);
  });

  it('F13 — Libro de Caja Multi-Cuenta filtra y excluye siempre movimientos ANULADO de totales reales', () => {
    const ped = makePedidoOverride({
      id: 'lc-1',
      numeroPedido: '0031',
      cliente: 'SCHONFELD',
      fechaPedido: '2026-12-07',
      totalFacturado: 1_500_000,
      pagos: [
        { id: 'pg1', fechaPago: '2026-12-08', monto: 300_000, medio: 'TRANSFERENCIA', cuentaDestino: 'Santander', referencia: 'R1', observaciones: '', estado: 'ACREDITADO', motivoAnulacion: '', origenCarga: 'ERP', tieneComprobante: false, creadoPorNombre: 'Admin' },
        { id: 'pg2', fechaPago: '2026-12-09', monto: 200_000, medio: 'EFECTIVO', cuentaDestino: 'Caja Belgrano', referencia: 'R2', observaciones: '', estado: 'ACREDITADO', motivoAnulacion: '', origenCarga: 'ERP', tieneComprobante: false, creadoPorNombre: 'Admin' },
        { id: 'pg3', fechaPago: '2026-12-10', monto: 999_999, medio: 'TRANSFERENCIA', cuentaDestino: 'Santander', referencia: 'ANUL', observaciones: '', estado: 'ANULADO', motivoAnulacion: 'Duplicado', origenCarga: 'ERP', tieneComprobante: false, creadoPorNombre: 'Admin' }
      ]
    });

    const santanderConAnulados = construirLibroCaja([ped], {
      cuentaDestino: 'Santander',
      incluirAnulados: true,
      desdeISO: '2026-12-01',
      hastaISO: '2026-12-31'
    });

    expect(santanderConAnulados.movimientos).toHaveLength(2);
    expect(santanderConAnulados.cantidadAnuladosVisibles).toBe(1);
    expect(santanderConAnulados.totalAcreditadoFiltrado).toBe(300_000);
    expect(santanderConAnulados.totalesPorCuenta.Santander).toEqual({ cantidad: 1, monto: 300_000 });
    expect(santanderConAnulados.totalesPorCuenta['Caja Belgrano']).toEqual({ cantidad: 0, monto: 0 });
  });

  it('F14 — Exportador Excel de Tesorería genera 3 hojas válidas con celdas numéricas reales', () => {
    const ped = makePedidoOverride({
      id: 'ex-1',
      numeroPedido: '0029',
      cliente: 'SCHONFELD',
      fechaPedido: '2026-12-07',
      totalFacturado: 1_400_962.2,
      pagos: [
        { id: 'ep1', fechaPago: '2026-12-08', monto: 400_000.2, medio: 'TRANSFERENCIA', cuentaDestino: 'Santander', referencia: 'OP-1', observaciones: '', estado: 'ACREDITADO', motivoAnulacion: '', origenCarga: 'ERP', tieneComprobante: false, creadoPorNombre: 'Admin' }
      ],
      cheques: [
        { id: 'ec1', monto: 500_000, tipo: 'ECHEQ', numeroCheque: '5511', banco: 'Galicia', emisor: 'Schonfeld', fechaRecepcion: '2026-12-08', fechaAcreditacion: '2027-01-06', estado: 'PENDIENTE', motivoRechazo: '', observaciones: '' }
      ]
    });

    const buf = generarExcelTesoreria([ped], '2026-12-11');
    const wb = XLSX.read(buf, { type: 'buffer' });

    expect(wb.SheetNames).toEqual(['Cuentas Corrientes', 'Cartera de Cheques', 'Libro de Caja']);

    const ws1 = wb.Sheets['Cuentas Corrientes']!;
    expect(typeof ws1['D2']?.v).toBe('number');
    expect(ws1['D2']?.v).toBe(1_400_962.2);
    expect(typeof ws1['H2']?.v).toBe('number');

    const ws2 = wb.Sheets['Cartera de Cheques']!;
    expect(typeof ws2['D2']?.v).toBe('number');
    expect(ws2['D2']?.v).toBe(500_000);

    const ws3 = wb.Sheets['Libro de Caja']!;
    expect(typeof ws3['D2']?.v).toBe('number');
    expect(ws3['D2']?.v).toBe(400_000.2);
  });

  it('F15 — WhatsApp de Estado de Cuenta incluye comercio, fecha AR, pedidos abiertos y saldo sin cubrir', () => {
    const ped = makePedidoOverride({
      id: 'wa-1',
      numeroPedido: '0031',
      cliente: 'Tokema Toys / Kids Point alcorta',
      fechaPedido: '2026-12-10',
      totalFacturado: 1_980_334.4
    });
    const resumen = consolidarCuentasCorrientes([ped], '2026-12-11');
    const msg = generarMensajeEstadoCuentaWhatsApp(resumen.cuentas[0]!, '2026-12-11');

    expect(msg).toContain('Tokema Toys / Kids Point alcorta');
    expect(msg).toContain('11/12/2026');
    expect(msg).toContain('Pedido #0031');
    expect(msg).toContain('1.980.334,40');
    expect(msg).toContain('Saldo neto sin cubrir');
    expect(msg).not.toContain('undefined');
  });

  it('F16 — GET /api/health responde 200 healthy, Cache-Control: no-store y cero secretos en body', async () => {
    const res = await getHealthRoute();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const json = (await res.json()) as Record<string, unknown>;
    expect(json.ok).toBe(true);
    expect(json.status).toBe('healthy');
    expect(json.mode).toBe('local');
    expect(typeof json.timestampAR).toBe('string');
    const rawText = JSON.stringify(json);
    expect(rawText).not.toMatch(/DATABASE_URL|postgres:\/\/|localhost|password|secret/i);
  });

  it('F17 — Middleware permite GET /api/health sin cookie, bloquea /api/export/tesoreria sin sesión (401) y en TIENDA_HOST (404)', async () => {
    const healthReq = new NextRequest('http://localhost:3000/api/health', { method: 'GET' });
    const healthRes = await middleware(healthReq);
    expect(healthRes.status).toBe(200);
    expect(healthRes.headers.get('cache-control')).toBe('no-store');

    const unauthExportReq = new NextRequest('http://localhost:3000/api/export/tesoreria', {
      method: 'GET'
    });
    const unauthExportRes = await middleware(unauthExportReq);
    expect(unauthExportRes.status).toBe(401);

    process.env.TIENDA_HOST = 'tienda.mibi.com.ar';
    const tiendaReq = new NextRequest('https://tienda.mibi.com.ar/api/export/tesoreria', {
      method: 'GET',
      headers: { host: 'tienda.mibi.com.ar' }
    });
    const tiendaRes = await middleware(tiendaReq);
    expect(tiendaRes.status).toBe(404);
  });

  it('F18 — Zero-Leak DEPOSITO: GET /api/export/tesoreria rechaza DEPOSITO y VENTAS con 403', async () => {
    for (const rol of ['DEPOSITO', 'VENTAS', 'VENTAS_DEPOSITO'] as const) {
      await setSessionForRole(rol);
      const res = await getExportTesoreria();
      expect(res.status).toBe(403);
    }

    await setSessionForRole('ADMIN');
    const adminRes = await getExportTesoreria();
    expect(adminRes.status).toBe(200);
    expect(adminRes.headers.get('content-type')).toContain('spreadsheetml.sheet');
  });
});
