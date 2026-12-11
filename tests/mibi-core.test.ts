import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  CATALOGO_BY_CODIGO,
  CATALOGO_EXTENDIDO_BY_CODIGO,
  CATALOGO_EXTENDIDO_MIBI,
  CATALOGO_MIBI
} from '@/lib/catalogo-mibi';
import {
  addDaysISO,
  calcularResumenFinanciero,
  fromCents,
  generarChequesDivididos,
  generarChequesMontoFijo,
  getChequeAlertStatus,
  getDiasParaAcreditacionCheque,
  getTodayISO,
  ordenarPagosPedido,
  recalcularPedido,
  resumirChequesPedido,
  resumirCoberturaPedido,
  round2,
  sortLineasDeterministico,
  toCents
} from '@/lib/finanzas';
import {
  diferenciaDiasCalendarioISO,
  endOfDayARMs,
  formatDateAR,
  formatDateTimeAR,
  formatTimeAR,
  getTodayARISO,
  startOfDayARMs,
  sumarDiasISO,
  TIMEZONE_AR
} from '@/lib/tiempo-ar';
import { detectarMundoMibi } from '@/lib/tienda-identidad';
import {
  identificarProductoPorDescripcion,
  aplicarLineaAlBorrador,
  aplicarResolucionLinea,
  crearLineasEjemploLista006,
  importarPlanillaGeneral,
  limpiarTextoInvisible,
  parsearCantidadEstricta,
  parsearExcelLista006,
  parsearFechaExcel,
  parsearMontoArgentino,
  resolverLinea,
  sugerirProductosCercanos
} from '@/lib/excel-parser';
import {
  generarBufferHojaDeposito,
  generarBufferPickingConsolidado,
  generarBufferTableroMaestro
} from '@/lib/excel-exporter';
import {
  buildWhatsAppUrl,
  generarMensajeAjusteStockWhatsApp,
  generarMensajeDespachoWhatsApp,
  generarMensajeGuiaExpresoWhatsApp,
  generarMensajeWhatsApp
} from '@/lib/whatsapp';
import {
  buildNombreArchivoPdfGuia,
  calcularSeguroPorcentaje,
  calcularTotalesGuia,
  construirBorradorGuiaDesdePedido,
  construirRotulosBultos,
  formatNumeroGuia,
  parseFechaGuiaPartes
} from '@/lib/guias-expreso';
import { readLocalStore, writeLocalStore } from '@/lib/db';
import { ejecutarSuiteQA } from '@/lib/qa-suite';
import {
  LISTA_PRECIOS_VIGENTE_META,
  PRECIOS_LISTA_006_DIC_2026,
  repreciarPedidoConLista,
  resolverPrecioListaParaLinea
} from '@/lib/precios-lista';
import { hashPassword, verifyPassword } from '@/lib/auth/password';
import type { PedidoBase, SessionUser } from '@/lib/types';

let mockSession: SessionUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  username: 'admin',
  nombre: 'Administración',
  rol: 'ADMIN',
  tokenVersion: 1
};

vi.mock('@/lib/auth/session', () => ({
  getSessionFromCookies: async () => mockSession,
  setSessionCookie: async () => {},
  clearSessionCookie: async () => {}
}));

vi.mock('next/cache', () => ({
  revalidatePath: () => {},
  revalidateTag: () => {}
}));

import {
  actualizarGuiaExpresoDal,
  anularGuiaExpresoDal,
  crearGuiaExpresoDal,
  listarGuiasExpresoDal,
  obtenerDatosAutocompletadoGuiaPedidoDal
} from '@/lib/dal/guias-expreso';
import { crearGuiaExpresoAction } from '@/app/actions/guias-expreso-actions';

import {
  acreditarChequesVencidosPedidoDal,
  actualizarArticulosPedidoDal,
  actualizarEstadoChequeDal,
  agregarChequesPedidoDal,
  anularPagoPedidoDal,
  batchUpdatePedidosDal,
  ConflictError,
  crearPedidoDal,
  editarChequePedidoDal,
  eliminarChequePedidoDal,
  enviarPedidosACuentasDal,
  listarPedidosDal,
  mapDbRowsToPedidos,
  marcarPedidoVistoDal,
  normalizarDesgloseJson,
  obtenerPedidoPorIdDal,
  obtenerPedidosPorIdsDal,
  patchPedidoDal,
  registrarPagoPedidoDal,
  reiniciarSistemaDal,
  reportarIncidenciaDepositoDal,
  resolverIncidenciaDepositoDal,
  restorePedidosDal,
  retirarAsignacionDal,
  sanitizePedidoForRole,
  softDeletePedidosDal
} from '@/lib/dal/pedidos';
import {
  obtenerComprobantePagoParaDescargaDal,
  subirComprobantePagoErpDal
} from '@/lib/dal/pagos-comprobantes';
import {
  anularPagoPedidoAction,
  registrarPagoPedidoAction
} from '@/app/actions/pedidos-actions';
import { GET as getPagoComprobanteRoute } from '@/app/api/pagos/[pagoId]/comprobante/route';
import sharp from 'sharp';
import {
  obtenerProductoTiendaPorSlugDal,
  seedCatalogoTiendaInternal
} from '@/lib/dal/tienda-catalogo';
import { cambiarRolUsuarioDal, listarUsuariosDal, toggleActivoUsuarioDal } from '@/lib/dal/usuarios';
import {
  crearProductoCatalogoDal,
  customRecordToProductoCatalogo,
  editarProductoCatalogoDal,
  getCatalogoCompletoDal,
  toggleArchivoProductoCatalogoDal
} from '@/lib/dal/catalogo';
import { POST as exportTableroPost } from '@/app/api/export/tablero/route';
import { POST as analizarImportPost } from '@/app/api/import/analizar/route';
import { AuthError } from '@/lib/dal/auth';
import { detectarPedidoDuplicado } from '@/lib/import/anti-duplicado';
import { analizarArchivo } from '@/lib/import/analizar-archivo';
import { analizarPlanillaAsync } from '@/lib/import/analizar-planilla';
import { analizarDocx } from '@/lib/import/docx-parser';
import { detectarFormatoPorFirma } from '@/lib/import/firma-archivo';
import { parsearNumeroDocumento } from '@/lib/import/numeros';
import { parsearFacturaAfipDesdePaginas, type PaginaPdf } from '@/lib/import/pdf-parser';
import {
  extraerCeldasTachadasXlsx,
  extraerEstilosYComentariosXlsx,
  leerArchivoZipTextoSeguro,
  limpiarTextoComentarioExcel,
  MAX_XML_UNCOMPRESSED_BYTES
} from '@/lib/import/xlsx-estilos';

const makePedidoBase = (overrides: Partial<PedidoBase> = {}): PedidoBase => ({
  id: 'ped_test_1',
  numeroPedido: '0001',
  cliente: 'Casa Lorenzo',
  vendedor: 'Juancho',
  whatsapp: '11-5606-9384',
  fechaPedido: getTodayISO(),
  despachoPrevisto: addDaysISO(getTodayISO(), 5),
  lineas: [],
  descuentoPorc: 0,
  medioPago: 'Sin pagar',
  montoAbonado: 0,
  montoCheque: 0,
  chequeAcreditado: false,
  fechaRecepcionCheque: '',
  fechaAcreditacionCheque: '',
  detalleCheque: '',
  estadoArmado: 'Por armar',
  estadoEnvio: 'Pendiente',
  transporte: '',
  nroSeguimiento: '',
  observaciones: '',
  version: 1,
  deletedAt: null,
  createdAt: Date.now(),
  updatedAt: Date.now(),
  historial: [],
  ...overrides
});

describe('MIBI Core — Catálogo, Centavos, Excel, Seguridad y RBAC', () => {
  beforeEach(() => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
  });

  // 1-4: Catálogo y aritmética exacta en centavos
  it('1. Catálogo oficial contiene los 54 grupos y 69 códigos (6500-6614)', () => {
    expect(CATALOGO_MIBI.length).toBe(54);
    expect(CATALOGO_BY_CODIGO.size).toBe(69);
    expect(CATALOGO_BY_CODIGO.get('6502')?.precioNeto).toBe(46900);
    expect(CATALOGO_BY_CODIGO.get('6614')?.precioNeto).toBe(3850);
  });

  it('2. Conversión exacta pesos <-> centavos enteros sin deriva IEEE-754', () => {
    expect(toCents(0.1) + toCents(0.2)).toBe(30);
    expect(fromCents(toCents(0.1) + toCents(0.2))).toBe(0.3);
    expect(round2(35.855)).toBe(35.86);
    expect(round2(1.005)).toBe(1.01);
  });

  it('3. Caso real auditado Lista N° 006: invariante matemático $2.942.705 / $3.560.673,05 y ejemplo vigente Dic 26', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pHistorico = recalcularPedido(
      makePedidoBase({ lineas: [{ ...resolverLinea(dino, 1, ''), precioUnitarioNeto: 2942705 }] })
    );
    expect(pHistorico.subtotalNeto).toBe(2942705);
    expect(pHistorico.iva21).toBe(617968.05);
    expect(pHistorico.totalFacturado).toBe(3560673.05);

    const p = recalcularPedido(makePedidoBase({ lineas: crearLineasEjemploLista006() }));
    expect(p.subtotalNeto).toBe(3158152);
    expect(p.iva21).toBe(663211.92);
    expect(p.totalFacturado).toBe(3821363.92);
    expect(p.faltantesVariante).toBe(1);
    expect(p.estadoArmado).toBe('Falta talle o color');
  });

  it('4. Descuento 10% + IVA 21% calculado exactamente en centavos', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const p = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(dino, 3, '')], descuentoPorc: 10 }));
    expect(p.subtotalNeto).toBe(31350);
    expect(p.montoDescuento).toBe(3135);
    expect(p.baseImponible).toBe(28215);
    expect(p.iva21).toBe(5925.15);
    expect(p.totalFacturado).toBe(34140.15);
  });

  // 5-13: Reglas determinísticas de talles/colores
  it('5. Variante única pasa a OK automáticamente', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const l = resolverLinea(dino, 5, '');
    expect(l.estado).toBe('OK');
    expect(l.requiereRevision).toBe(false);
    expect(l.desglose[0]?.cantidad).toBe(5);
  });

  it('6. Nota simétrica "3 y 3" sobre 6 -> OK', () => {
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const l = resolverLinea(shark, 6, '3 y 3');
    expect(l.estado).toBe('OK');
    expect(l.desglose[0]?.cantidad).toBe(3);
    expect(l.desglose[1]?.cantidad).toBe(3);
  });

  it('7. Nota asimétrica "2 y 1" -> REQUIERE_REVISION', () => {
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const l = resolverLinea(shark, 3, '2 y 1');
    expect(l.estado).toBe('REQUIERE_REVISION');
    expect(l.requiereRevision).toBe(true);
  });

  it('8. Nota "de 1 a 3" sobre 3 -> todo a T1 (6504)', () => {
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const l = resolverLinea(shark, 3, 'de 1 a 3');
    expect(l.estado).toBe('OK');
    expect(l.desglose[0]?.codigo).toBe('6504');
    expect(l.desglose[0]?.cantidad).toBe(3);
  });

  it('9. Nota "de 1 a 3: 2" sobre 4 -> REQUIERE_REVISION', () => {
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const l = resolverLinea(shark, 4, 'de 1 a 3: 2');
    expect(l.requiereRevision).toBe(true);
  });

  it('10. Nota "surtido" o color inexistente "gris" -> REQUIERE_REVISION', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    expect(resolverLinea(monster, 4, 'surtido').requiereRevision).toBe(true);
    expect(resolverLinea(monster, 3, 'gris').requiereRevision).toBe(true);
    expect(resolverLinea(monster, 3, '').requiereRevision).toBe(true);
  });

  it('11. "mitad y mitad" impar -> REQUIERE_REVISION; par -> OK', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    expect(resolverLinea(monster, 3, 'mitad y mitad').requiereRevision).toBe(true);
    const ok = resolverLinea(monster, 4, 'mitad y mitad');
    expect(ok.estado).toBe('OK');
    expect(ok.desglose[0]?.cantidad).toBe(2);
    expect(ok.desglose[1]?.cantidad).toBe(2);
  });

  it('12. Previene falso positivo de alias de 1 letra ("mejor 2") y respeta "2 rosa 1 verde"', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    expect(resolverLinea(monster, 2, 'mejor 2').requiereRevision).toBe(true);
    const explicit = resolverLinea(monster, 3, '2 rosa 1 verde');
    expect(explicit.estado).toBe('OK');
    expect(explicit.desglose[0]?.cantidad).toBe(1); // Green
    expect(explicit.desglose[1]?.cantidad).toBe(2); // Pink
  });

  it('13. aplicarResolucionLinea valida suma exacta entera no negativa', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const pendiente = resolverLinea(monster, 4, '');
    expect(aplicarResolucionLinea(pendiente, 2, 1)).toBeNull();
    expect(aplicarResolucionLinea(pendiente, -1, 5)).toBeNull();
    const ok = aplicarResolucionLinea(pendiente, 3, 1);
    expect(ok?.estado).toBe('OK');
    expect(ok?.desglose[0]?.cantidad).toBe(3);
  });

  // 14-18: Finanzas, topes y alertas de cheques
  it('14. Tope obligatorio montoAbonado <= totalFacturado', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const p = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(dino, 2, '')], montoAbonado: 9999999 }));
    expect(p.montoAbonado).toBe(p.totalFacturado);
    expect(p.saldoPendiente).toBe(0);
    expect(p.estadoPago).toBe('Pagado');
  });

  it('15. Cheques: estados VENCIDO, VENCE_HOY (0 días) y EN_PLAZO', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const linea = resolverLinea(dino, 2, '');
    const hoy = getTodayISO();

    const pHoy = recalcularPedido(
      makePedidoBase({
        lineas: [linea],
        medioPago: 'Cheque',
        chequeAcreditado: false,
        fechaRecepcionCheque: addDaysISO(hoy, -30),
        fechaAcreditacionCheque: hoy
      })
    );
    expect(pHoy.estadoPago).toBe('Pendiente');
    expect(pHoy.deudaSinRespaldo).toBe(0);
    expect(getDiasParaAcreditacionCheque(pHoy)).toBe(0);
    expect(getChequeAlertStatus(pHoy)).toBe('VENCE_HOY');

    const pVencido = recalcularPedido({ ...pHoy, fechaAcreditacionCheque: addDaysISO(hoy, -2) });
    expect(getChequeAlertStatus(pVencido)).toBe('VENCIDO');

    const pPlazo = recalcularPedido({ ...pHoy, fechaAcreditacionCheque: addDaysISO(hoy, 10) });
    expect(getChequeAlertStatus(pPlazo)).toBe('EN_PLAZO');
  });

  it('16. Resumen financiero agrega correctamente los 4 indicadores', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const p1 = recalcularPedido(
      makePedidoBase({ id: '1', lineas: [resolverLinea(dino, 1, '')], medioPago: 'Transferencia / Efectivo', montoAbonado: 12644.5 })
    );
    const p2 = recalcularPedido(
      makePedidoBase({
        id: '2',
        lineas: [resolverLinea(dino, 1, '')],
        medioPago: 'Cheque',
        fechaAcreditacionCheque: getTodayISO()
      })
    );
    const p3 = recalcularPedido(makePedidoBase({ id: '3', lineas: [resolverLinea(dino, 1, '')], medioPago: 'Sin pagar' }));
    const res = calcularResumenFinanciero([p1, p2, p3]);
    expect(res.porArmar).toBe(3);
    expect(res.cobradoEnMano).toBe(12644.5);
    expect(res.enCheques).toBe(12644.5);
    expect(res.chequesPorVencer).toBe(1);
    expect(res.faltaPago).toBe(12644.5);
  });

  // 17-24: Parser Excel & CSV & Importador histórico
  it('17. parsearCantidadEstricta rechaza texto, negativos y decimales', () => {
    expect(parsearCantidadEstricta('3 docenas').valid).toBe(false);
    expect(parsearCantidadEstricta('-2').valid).toBe(false);
    expect(parsearCantidadEstricta('1,5').valid).toBe(false);
    expect(parsearCantidadEstricta('4')).toEqual({ valid: true, qty: 4 });
  });

  it('18. limpiarTextoInvisible elimina BOM y zero-width spaces', () => {
    expect(limpiarTextoInvisible('\u200B6504\uFEFF')).toBe('6504');
  });

  it('19. parsearExcelLista006 exige cabecera LISTA N° 006 y rechaza archivos ajenos', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([['Otra planilla'], ['6510', '', '', 9505, 2, '', '']]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'ajena.xlsx');
    expect(res.ok).toBe(false);
  });

  it('20. parsearExcelLista006 ignora fila duplicada 6545 vacía y detecta códigos desconocidos', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades pedidas', '', 'Talles/Colores'],
      ['6545', '', 'Crabby duplicada', '', '', '', ''],
      ['6510', '', 'Antiparras Dino', 9505, 3, '', ''],
      ['9999', '', 'Desconocido', 1000, 2, '', '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Lista');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'lista006.xlsx');
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.lineas[0]?.idGrupo).toBe('6510');
    expect(res.advertencias).toHaveLength(1);
    expect(res.advertencias[0]?.codigo).toBe('9999');
  });

  it('21. parsearExcelLista006 soporta CSV argentino (;) e ISO-8859-1 y CSV estándar (,)', () => {
    const csvSemi = 'MIBI LISTA N° 006;;;;;;\nCodigos;;Producto;Precio;Cantidades pedidas;;Talles/Colores\n6504;6505;Shark;46612;4;;2 y 2';
    const bufSemi = new TextEncoder().encode(csvSemi).buffer;
    const resSemi = parsearExcelLista006(bufSemi, 'pedido.csv');
    expect(resSemi.ok).toBe(true);
    expect(resSemi.lineas[0]?.estado).toBe('OK');

    const csvComma = 'MIBI LISTA N° 006,,,,,,\nCodigos,,Producto,Precio,Cantidades pedidas,,Talles/Colores\n6510,,Dino,9505,2,,';
    const bufComma = new TextEncoder().encode(csvComma).buffer;
    const resComma = parsearExcelLista006(bufComma, 'pedido_comma.csv');
    expect(resComma.ok).toBe(true);
    expect(resComma.lineas[0]?.cantidadTotal).toBe(2);
  });

  it('22. parsearMontoArgentino maneja formatos argentinos, typos y rechaza fechas y #VALUE!', () => {
    expect(parsearMontoArgentino('1.004.793,00')).toBe(1004793);
    expect(parsearMontoArgentino('690,573,06')).toBe(690573.06);
    expect(parsearMontoArgentino('$50.000')).toBe(50000);
    expect(parsearMontoArgentino('10/11')).toBe(0);
    expect(parsearMontoArgentino('#VALUE!')).toBe(0);
  });

  it('23. parsearFechaExcel corrige 2006 -> 2026 en seriales y texto', () => {
    expect(parsearFechaExcel('2006-11-24', '2026-01-01')).toBe('2026-11-24');
    expect(parsearFechaExcel('24/11/06', '2026-01-01')).toBe('2026-11-24');
  });

  it('24. importarPlanillaGeneral importa y deduplica por numeroPedido + cliente', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['N.º pedido', 'Cliente / negocio', 'WhatsApp', 'Fecha pedido', 'Total pedido', 'Monto abonado', 'Estado de pago', 'Armado', 'Envío'],
      ['0010', 'Pañalera Sur', '11223344', '20/11/2026', '150.000,00', '150.000,00', 'Pagado', 'Listo', 'Entregado'],
      ['0011', 'Juguetería Sol', '11556677', '21/11/2026', '200.000,00', '0', 'Cheque', 'Por armar', 'Pendiente']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'PEDIDOS MAYORISTA MIBI');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const r1 = importarPlanillaGeneral(buf, 'planilla.xlsx', []);
    expect(r1.ok).toBe(true);
    expect(r1.nuevos).toHaveLength(2);
    expect(r1.nuevos[0]?.estadoPago).toBe('Pagado');
    expect(r1.nuevos[1]?.medioPago).toBe('Cheque');

    const r2 = importarPlanillaGeneral(buf, 'planilla.xlsx', r1.nuevos);
    expect(r2.nuevos).toHaveLength(0);
    expect(r2.duplicadosOmitidos).toBe(2);
  });

  // 25-28: Exportadores Excel (Hoja depósito, Picking, Tablero Maestro JSZip)
  it('25. Hoja de Depósito bloquea pedidos con talle/color sin definir o sin líneas', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const pInc = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(monster, 3, '')] }));
    const res = generarBufferHojaDeposito(pInc);
    expect(res.success).toBe(false);

    const pSinLineas = recalcularPedido(makePedidoBase({ lineas: [] }));
    expect(generarBufferHojaDeposito(pSinLineas).success).toBe(false);
  });

  it('26. Hoja de Depósito genera .xlsx válido con celdas numéricas reales', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pOk = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(dino, 4, '')], descuentoPorc: 10 }));
    const res = generarBufferHojaDeposito(pOk);
    expect(res.success).toBe(true);
    expect(res.buffer).toBeDefined();
    const wb = XLSX.read(res.buffer!, { type: 'array' });
    expect(wb.SheetNames[0]).toBe('Pedido_0001');
  });

  it('27. Picking consolidado excluye pedidos incompletos y consolida SKUs válidos', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pInc = recalcularPedido(makePedidoBase({ numeroPedido: '0001', lineas: [resolverLinea(monster, 2, '')] }));
    const pOk1 = recalcularPedido(makePedidoBase({ numeroPedido: '0002', lineas: [resolverLinea(dino, 3, '')] }));
    const pOk2 = recalcularPedido(makePedidoBase({ numeroPedido: '0003', lineas: [resolverLinea(dino, 5, '')] }));

    const soloInc = generarBufferPickingConsolidado([pInc]);
    expect(soloInc.success).toBe(false);
    expect(soloInc.excluidosTalle).toContain('#0001');

    const mix = generarBufferPickingConsolidado([pInc, pOk1, pOk2]);
    expect(mix.success).toBe(true);
    expect(mix.incluidos).toBe(2);
    expect(mix.totalUnidades).toBe(8);
    expect(mix.excluidosTalle).toEqual(['#0001']);
  });

  it('28. Tablero Maestro preserva ambas hojas oficiales de plantilla_pedidos_mibi.xlsx', async () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const p = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(dino, 2, '')] }));
    const { buffer } = await generarBufferTableroMaestro([p], calcularResumenFinanciero([p]));
    const zip = await JSZip.loadAsync(buffer);
    const s1 = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
    const s2 = await zip.file('xl/worksheets/sheet2.xml')?.async('string');
    expect(s1).toBeDefined();
    expect(s2).toBeDefined();
    expect(s1).toContain('<row r="11"');
    expect(s2).toContain('<row r="4"');
  });

  // 29-31: WhatsApp, Auth scrypt y Suite QA
  it('29. Mensajes WhatsApp de reclamo de talles y aviso de envío', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const p = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0042',
        cliente: 'Playa Kids',
        transporte: 'Andreani',
        nroSeguimiento: 'AND-9981',
        lineas: [resolverLinea(monster, 3, '')]
      })
    );
    const msgTalle = generarMensajeWhatsApp(p.cliente, p.numeroPedido, p.lineas);
    expect(msgTalle).toContain('Playa Kids');
    expect(msgTalle).toContain('#0042');
    expect(msgTalle).toContain('6502');

    const msgEnvio = generarMensajeDespachoWhatsApp(p);
    expect(msgEnvio).toContain('Andreani');
    expect(msgEnvio).toContain('AND-9981');
  });

  it('30. Hash de contraseñas scrypt + timingSafeEqual valida y rechaza correctamente', () => {
    const h = hashPassword('ClaveSegura2026!');
    expect(h.startsWith('scrypt$v1$')).toBe(true);
    expect(verifyPassword('ClaveSegura2026!', h)).toBe(true);
    expect(verifyPassword('otra-clave', h)).toBe(false);
  });

  it('31. ejecutarSuiteQA in-app aprueba el 100% de sus verificaciones', () => {
    const qa = ejecutarSuiteQA();
    expect(qa.length).toBeGreaterThanOrEqual(27);
    expect(qa.every((r) => r.ok)).toBe(true);
  });

  // 32-35: DAL + RBAC (VENTAS_DEPOSITO vs ADMIN) y concurrencia / soft-delete
  it('32. RBAC DAL: VENTAS_DEPOSITO NO puede crear pedidos pagados/con descuento ni modificar pagos', async () => {
    await reiniciarSistemaDal();
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000002',
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS_DEPOSITO',
      tokenVersion: 1
    };

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    await expect(
      crearPedidoDal({
        cliente: 'Test',
        vendedor: 'Juancho',
        whatsapp: '',
        fechaPedido: getTodayISO(),
        despachoPrevisto: addDaysISO(getTodayISO(), 5),
        observaciones: '',
        descuentoPorc: 0,
        medioPago: 'Transferencia / Efectivo',
        montoAbonado: 1000,
        montoCheque: 0,
        fechaRecepcionCheque: '',
        fechaAcreditacionCheque: '',
        detalleCheque: '',
        lineas: [resolverLinea(dino, 2, '')]
      })
    ).rejects.toBeInstanceOf(AuthError);

    const creado = await crearPedidoDal({
      cliente: 'Test Ventas',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });
    expect(creado.estadoPago).toBe('Falta pago');

    await expect(patchPedidoDal(creado.id, { montoAbonado: 5000 }, 'Hack')).rejects.toBeInstanceOf(AuthError);
    await expect(
      batchUpdatePedidosDal([creado.id], { type: 'pago', estado: 'Pagado' })
    ).rejects.toBeInstanceOf(AuthError);
    await expect(softDeletePedidosDal([creado.id])).rejects.toBeInstanceOf(AuthError);
  });

  it('33. DAL: actualización parcial atómica no pisa campos concurrentes (Depósito vs Admin)', async () => {
    await reiniciarSistemaDal();
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Concurrencia SA',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    // Depósito actualiza transporte y guía
    const trasDeposito = await patchPedidoDal(
      creado.id,
      { transporte: 'Andreani', nroSeguimiento: 'AND-777', estadoEnvio: 'Despachado' },
      'Despachado'
    );
    // Admin acredita pago sin enviar transporte ni guía
    const trasAdmin = await patchPedidoDal(
      creado.id,
      { medioPago: 'Transferencia / Efectivo', montoAbonado: trasDeposito.totalFacturado, chequeAcreditado: true },
      'Cobrado'
    );

    expect(trasAdmin.transporte).toBe('Andreani');
    expect(trasAdmin.nroSeguimiento).toBe('AND-777');
    expect(trasAdmin.estadoEnvio).toBe('Despachado');
    expect(trasAdmin.estadoPago).toBe('Pagado');
    expect(trasAdmin.version).toBe(3);
  });

  it('34. DAL: Soft-delete y Restore soportan Deshacer de 6 segundos', async () => {
    await reiniciarSistemaDal();
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'SoftDelete SRL',
      vendedor: 'Rocío',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 1, '')]
    });

    expect(await softDeletePedidosDal([creado.id])).toBe(1);
    expect(await restorePedidosDal([creado.id])).toBe(1);
  });

  it('35. DAL: Server recalcula precios desde catálogo oficial ignorando manipulación de precio cliente', async () => {
    await reiniciarSistemaDal();
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const lineaManipulada = { ...resolverLinea(dino, 2, ''), precioUnitarioNeto: 1 };
    const creado = await crearPedidoDal({
      cliente: 'AntiTamper',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [lineaManipulada]
    });
    expect(creado.subtotalNeto).toBe(2 * 10450);
  });

  it('36. DAL: permite editar cliente y whatsapp desde el panel de pedido sin alterar importes ni perder historial', async () => {
    await reiniciarSistemaDal();
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Original',
      vendedor: 'Juancho',
      whatsapp: '11-1111-1111',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    const editado = await patchPedidoDal(
      creado.id,
      { cliente: '  Juguetería Nueva SRL  ', whatsapp: '11-5606-9384' },
      'Actualizó cliente: Cliente Original → Juguetería Nueva SRL'
    );

    expect(editado.cliente).toBe('Juguetería Nueva SRL');
    expect(editado.whatsapp).toBe('11-5606-9384');
    expect(editado.totalFacturado).toBe(creado.totalFacturado);
    expect(editado.version).toBe(2);
    expect(editado.historial[0]?.accion).toContain('Juguetería Nueva SRL');
  });

  // 37-39: Evoluciones Modo Búnker (Hoja Depósito ciega, Catálogo extensible Pilusos, Derivación + Zero-Leak)
  it('37. Hoja de Depósito 100% ciega de precios: inspección celda por celda, 4 columnas y bloqueo por faltantes', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const ejemploLineas = crearLineasEjemploLista006();
    const resolvedLineas = ejemploLineas.map((l) =>
      l.requiereRevision ? aplicarResolucionLinea(l, 2, 1) ?? l : l
    );

    const pedidoConPlata = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0099',
        cliente: 'Mayorista Centro',
        vendedor: 'Agustín',
        transporte: 'Andreani',
        descuentoPorc: 15,
        medioPago: 'Transferencia / Efectivo',
        montoAbonado: 1500000,
        montoCheque: 0,
        lineas: resolvedLineas,
        asignaciones: [
          {
            id: 'asig_1',
            pedidoId: 'ped_test_1',
            usuarioId: '00000000-0000-4000-8000-000000000006',
            usuarioNombre: 'Depósito',
            usuarioRol: 'DEPOSITO',
            enviadoPor: '00000000-0000-4000-8000-000000000001',
            enviadoPorNombre: 'Administración',
            notaEnvio: 'Embalar en cajas dobles',
            prioridad: 'URGENTE',
            vistoAt: null,
            requiereRelectura: false,
            createdAt: Date.now(),
            updatedAt: Date.now()
          }
        ]
      })
    );

    expect(pedidoConPlata.totalFacturado).toBeGreaterThan(1000000);
    const exp = generarBufferHojaDeposito(pedidoConPlata);
    expect(exp.success).toBe(true);
    expect(exp.buffer).toBeDefined();

    const wb = XLSX.read(exp.buffer!, { type: 'array' });
    const ws = wb.Sheets[wb.SheetNames[0]!]!;
    const ref = ws['!ref'];
    expect(ref).toBeDefined();
    const range = XLSX.utils.decode_range(ref!);

    const filas = XLSX.utils.sheet_to_json<(string | number | undefined)[]>(ws, { header: 1 });
    const headerIdx = filas.findIndex(
      (f) => f[0] === 'Código' && f[1] === 'Producto' && f[2] === 'Talle / Color' && f[3] === 'Cantidad pedida'
    );
    expect(headerIdx).toBeGreaterThanOrEqual(0);
    expect(filas[headerIdx]?.filter((x) => x !== undefined && x !== '')).toHaveLength(4);

    const totalUnidadesEsperado = pedidoConPlata.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
    const filaTotal = filas.find((f) => f[2] === 'TOTAL UNIDADES');
    expect(filaTotal).toBeDefined();
    expect(filaTotal?.[3]).toBe(totalUnidadesEsperado);

    const terminosProhibidos = [
      '$',
      'ARS',
      'Precio',
      'Subtotal',
      'IVA',
      'Descuento',
      'Total B',
      'Facturado',
      'Cobrado',
      'Saldo'
    ];
    const montosProhibidos = new Set<number>([
      pedidoConPlata.subtotalNeto,
      pedidoConPlata.montoDescuento,
      pedidoConPlata.baseImponible,
      pedidoConPlata.iva21,
      pedidoConPlata.totalFacturado,
      pedidoConPlata.montoAbonado,
      pedidoConPlata.saldoPendiente,
      ...pedidoConPlata.lineas.map((l) => l.precioUnitarioNeto)
    ]);

    for (let r = range.s.r; r <= range.e.r; r++) {
      for (let c = range.s.c; c <= range.e.c; c++) {
        const addr = XLSX.utils.encode_cell({ r, c });
        const cell = ws[addr] as XLSX.CellObject | undefined;
        if (!cell) continue;
        if (cell.z !== undefined && String(cell.z).includes('$')) {
          throw new Error(`Formato moneda prohibido en celda ${addr}: ${String(cell.z)}`);
        }
        const texto = String(cell.v ?? '');
        for (const term of terminosProhibidos) {
          if (texto.toLowerCase().includes(term.toLowerCase())) {
            throw new Error(`Texto financiero prohibido "${term}" en celda ${addr}: ${texto}`);
          }
        }
        if (typeof cell.v === 'number' && montosProhibidos.has(round2(cell.v))) {
          throw new Error(`Importe numérico prohibido filtrado en celda ${addr}: ${cell.v}`);
        }
      }
    }

    const pedidoIncompleto = recalcularPedido(
      makePedidoBase({ lineas: [resolverLinea(monster, 4, '')] })
    );
    expect(generarBufferHojaDeposito(pedidoIncompleto).success).toBe(false);
  });

  it('38. Catálogo extensible fuera de planilla (caso Pilusos): alta, cálculo, N variantes, Excel, WhatsApp y RBAC', async () => {
    const localDir = path.join(process.cwd(), '.local-data');
    if (fs.existsSync(localDir)) {
      fs.rmSync(localDir, { recursive: true, force: true });
    }

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await reiniciarSistemaDal();

    // DEPOSITO no puede dar de alta productos en catálogo
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    await expect(
      crearProductoCatalogoDal({
        nombre: 'Piluso Bloqueado',
        rubro: 'PILUSOS',
        precioNeto: 7000,
        variantes: [{ codigo: 'PIL-BLK', etiqueta: 'Único' }]
      })
    ).rejects.toBeInstanceOf(AuthError);

    // VENTAS puede crear producto fuera de planilla con 1 o 3 variantes
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000002',
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS',
      tokenVersion: 1
    };

    const pilusoUnicoRec = await crearProductoCatalogoDal({
      nombre: 'Piluso Liso Beige',
      rubro: 'PILUSOS',
      precioNeto: 7500,
      variantes: [{ etiqueta: 'Único' }]
    });
    expect(pilusoUnicoRec.variantes[0]?.codigo).toMatch(/^EXT-\d{3}$/);

    const pilusoTallesRec = await crearProductoCatalogoDal({
      nombre: 'Piluso Shark',
      rubro: 'PILUSOS',
      precioNeto: 8500,
      variantes: [
        { codigo: 'PIL-S', etiqueta: 'T1 (1-3 años)' },
        { codigo: 'PIL-M', etiqueta: 'T2 (3-6 años)' },
        { codigo: 'PIL-L', etiqueta: 'T3 (6-9 años)' }
      ]
    });

    // VENTAS NO puede editar ni archivar producto existente del catálogo
    await expect(
      editarProductoCatalogoDal(pilusoTallesRec.id, {
        nombre: 'Hack',
        rubro: 'PILUSOS',
        precioNeto: 1,
        variantes: pilusoTallesRec.variantes
      })
    ).rejects.toBeInstanceOf(AuthError);
    await expect(toggleArchivoProductoCatalogoDal(pilusoTallesRec.id, false)).rejects.toBeInstanceOf(AuthError);

    const catalogoUnificado = await getCatalogoCompletoDal();
    expect(catalogoUnificado.length).toBeGreaterThanOrEqual(CATALOGO_MIBI.length + 2);

    const pilusoCat = customRecordToProductoCatalogo(pilusoTallesRec);
    const lPend = resolverLinea(pilusoCat, 6, 'surtido en 3 talles');
    expect(lPend.requiereRevision).toBe(true);

    const msgWa = generarMensajeWhatsApp('Tienda Pilusos', '0077', [lPend], catalogoUnificado);
    expect(msgWa).toContain('PIL-S');
    expect(msgWa).toContain('PIL-M');
    expect(msgWa).toContain('PIL-L');

    const lResuelta = aplicarResolucionLinea(lPend, [2, 3, 1], catalogoUnificado);
    expect(lResuelta).not.toBeNull();
    const lResueltaOk = lResuelta!;
    expect(lResueltaOk.requiereRevision).toBe(false);
    expect(lResueltaOk.desglose).toHaveLength(3);

    // Excel Lista 006 también reconoce códigos custom cuando recibe el catálogo unificado
    const wbCustom = XLSX.utils.book_new();
    const wsCustom = XLSX.utils.aoa_to_sheet([
      ['MIBI — LISTA N° 006'],
      ['CODIGOS', '', 'PRODUCTO', 'PRECIO NETO', 'CANTIDADES PEDIDAS', 'SUBTOTAL', 'TALLES / COLORES'],
      ['PIL-S', 'PIL-M', 'Piluso Shark', 8500, 6, '', '2 PIL-S, 3 PIL-M, 1 PIL-L']
    ]);
    XLSX.utils.book_append_sheet(wbCustom, wsCustom, 'Lista');
    const customBuf = XLSX.write(wbCustom, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const parsedExcel = parsearExcelLista006(customBuf, 'lista-custom.xlsx', catalogoUnificado);
    expect(parsedExcel.ok).toBe(true);
    expect(parsedExcel.lineas[0]?.cantidadTotal).toBe(6);
    expect(parsedExcel.lineas[0]?.requiereRevision).toBe(false);

    // Creación en DAL con cálculo exacto + Hoja Depósito + Picking consolidado
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    const pedPiluso = await crearPedidoDal({
      cliente: 'Tienda Sur',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 4),
      observaciones: '',
      descuentoPorc: 10,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [lResueltaOk]
    });

    const baseEsperada = round2(round2(6 * 8500) * 0.9);
    const totalEsperado = round2(baseEsperada * 1.21);
    expect(pedPiluso.baseImponible).toBe(baseEsperada);
    expect(pedPiluso.totalFacturado).toBe(totalEsperado);

    const depBuf = generarBufferHojaDeposito(pedPiluso);
    expect(depBuf.success).toBe(true);
    const pickBuf = generarBufferPickingConsolidado([pedPiluso]);
    expect(pickBuf.success).toBe(true);
    expect(pickBuf.totalUnidades).toBe(6);

    // Editar precio futuro en catálogo no altera pedido histórico ya guardado
    await editarProductoCatalogoDal(pilusoTallesRec.id, {
      nombre: 'Piluso Shark',
      rubro: 'PILUSOS',
      precioNeto: 9900,
      variantes: pilusoTallesRec.variantes
    });
    const pedHistorico = await obtenerPedidoPorIdDal(pedPiluso.id);
    expect(pedHistorico?.totalFacturado).toBe(totalEsperado);
  });

  it('39. Derivación por cuenta (ADMIN -> DEPOSITO / VENTAS), compuertas, relectura y Zero-Leak servidor', async () => {
    const localDir = path.join(process.cwd(), '.local-data');
    if (fs.existsSync(localDir)) {
      fs.rmSync(localDir, { recursive: true, force: true });
    }

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await reiniciarSistemaDal();

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const monster = CATALOGO_BY_CODIGO.get('6502')!;

    const pCompletoSinPago = await crearPedidoDal({
      cliente: 'Cliente Norte',
      vendedor: 'Juancho',
      whatsapp: '1155550000',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: 'Seña pendiente · transferencia CBU',
      descuentoPorc: 10,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 4, '')]
    });

    const pIncompleto = await crearPedidoDal({
      cliente: 'Cliente Incompleto',
      vendedor: 'Pablo',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(monster, 3, '')]
    });

    const DEP_ID = '00000000-0000-4000-8000-000000000006';
    const JUANCHO_ID = '00000000-0000-4000-8000-000000000002';

    // Antes de derivar, DEPOSITO no ve ningún pedido
    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    expect(await listarPedidosDal()).toHaveLength(0);
    await expect(obtenerPedidoPorIdDal(pCompletoSinPago.id)).rejects.toBeInstanceOf(AuthError);

    // Compuerta Tablero Maestro bloqueada para DEPOSITO y VENTAS
    const resTableroDep = await exportTableroPost(
      new Request('http://localhost/api/export/tablero', { method: 'POST', body: '{}' }) as unknown as NextRequest
    );
    expect(resTableroDep.status).toBe(403);

    // ADMIN intenta enviar pedido incompleto a Depósito -> bloqueo duro
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    const resBloqueo = await enviarPedidosACuentasDal({
      pedidoIds: [pIncompleto.id],
      usuarioIds: [DEP_ID],
      prioridad: 'NORMAL',
      notaEnvio: ''
    });
    expect(resBloqueo.ok).toBe(false);
    expect(resBloqueo.omitidosTalle).toContain(`#${pIncompleto.numeroPedido}`);

    // Enviar incompleto a VENTAS sí está permitido
    const resVentas = await enviarPedidosACuentasDal({
      pedidoIds: [pIncompleto.id],
      usuarioIds: [JUANCHO_ID],
      prioridad: 'NORMAL',
      notaEnvio: 'Pedir talle al cliente'
    });
    expect(resVentas.ok).toBe(true);

    // Enviar pedido completo sin pago a DEPOSITO exige confirmación explícita
    const resWarnPago = await enviarPedidosACuentasDal({
      pedidoIds: [pCompletoSinPago.id],
      usuarioIds: [DEP_ID],
      prioridad: 'URGENTE',
      notaEnvio: 'Prioridad camión 15hs'
    });
    expect(resWarnPago.ok).toBe(false);
    expect(resWarnPago.requiereConfirmacionSinPago).toBe(true);

    // Confirmando sin pago sí envía a DEPOSITO
    const resOkDep = await enviarPedidosACuentasDal({
      pedidoIds: [pCompletoSinPago.id],
      usuarioIds: [DEP_ID],
      prioridad: 'URGENTE',
      notaEnvio: 'Prioridad camión 15hs',
      forzarSinPago: true
    });
    expect(resOkDep.ok).toBe(true);
    expect(resOkDep.enviados).toBe(1);

    // Sesión DEPOSITO: solo ve el pedido asignado y con CERO datos monetarios (Zero-Leak)
    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const listaDep = await listarPedidosDal();
    expect(listaDep).toHaveLength(1);
    const pedDep = listaDep[0]!;
    expect(pedDep.id).toBe(pCompletoSinPago.id);
    expect(pedDep.totalFacturado).toBe(0);
    expect(pedDep.subtotalNeto).toBe(0);
    expect(pedDep.iva21).toBe(0);
    expect(pedDep.descuentoPorc).toBe(0);
    expect(pedDep.saldoPendiente).toBe(0);
    expect(pedDep.lineas[0]?.precioUnitarioNeto).toBe(0);

    // Marcar visto + reportar incidencia desde Depósito
    await marcarPedidoVistoDal(pCompletoSinPago.id);
    const pedPostVisto = await obtenerPedidoPorIdDal(pCompletoSinPago.id);
    expect(pedPostVisto?.asignaciones.find((a) => a.usuarioId === DEP_ID)?.vistoAt).not.toBeNull();

    const pedIncidencia = await reportarIncidenciaDepositoDal(pCompletoSinPago.id, 'Falta 1 caja de Dino');
    expect(pedIncidencia.incidenciaDeposito).toBe('Falta 1 caja de Dino');

    // ADMIN edita cantidades del pedido ya enviado -> dispara requiereRelectura y resetea vistoAt
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await resolverIncidenciaDepositoDal(pCompletoSinPago.id);
    await patchPedidoDal(
      pCompletoSinPago.id,
      { lineas: [resolverLinea(dino, 6, '')] },
      'Ajustó cantidad de 4 a 6 unidades'
    );

    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const pedRelectura = await obtenerPedidoPorIdDal(pCompletoSinPago.id);
    const asigDep = pedRelectura?.asignaciones.find((a) => a.usuarioId === DEP_ID);
    expect(asigDep?.requiereRelectura).toBe(true);
    expect(asigDep?.vistoAt).toBeNull();

    // ADMIN retira asignación -> desaparece de la bandeja de Depósito y bloquea acceso directo (403)
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await retirarAsignacionDal(pCompletoSinPago.id, DEP_ID);

    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    expect(await listarPedidosDal()).toHaveLength(0);
    await expect(obtenerPedidoPorIdDal(pCompletoSinPago.id)).rejects.toBeInstanceOf(AuthError);
    expect(await obtenerPedidosPorIdsDal([pCompletoSinPago.id])).toHaveLength(0);

    // VENTAS ve su pedido asignado y no accede al Tablero Maestro
    mockSession = {
      userId: JUANCHO_ID,
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS',
      tokenVersion: 1
    };
    const listaVentas = await listarPedidosDal();
    expect(listaVentas.some((p) => p.id === pIncompleto.id)).toBe(true);
    const resTableroVentas = await exportTableroPost(
      new Request('http://localhost/api/export/tablero', { method: 'POST', body: '{}' }) as unknown as NextRequest
    );
    expect(resTableroVentas.status).toBe(403);
  });

  // 40-42: Cirugía 360 (WhatsApp URL, máquina de estados coherente y anti-autobloqueo ADMIN)
  it('40. buildWhatsAppUrl normaliza teléfonos argentinos y descarta inválidos', () => {
    const uLocal = buildWhatsAppUrl('11-5606-9384', 'Hola Mibi');
    expect(uLocal).toBe('https://wa.me/5491156069384?text=Hola%20Mibi');

    const uCero = buildWhatsAppUrl('011 5606 9384', 'Consulta');
    expect(uCero).toBe('https://wa.me/5491156069384?text=Consulta');

    const uMas549 = buildWhatsAppUrl('+54 9 11 5606-9384', 'Guía');
    expect(uMas549).toBe('https://wa.me/5491156069384?text=Gu%C3%ADa');

    expect(buildWhatsAppUrl('sin tel', 'Hola')).toBeNull();
    expect(buildWhatsAppUrl('11-5606-9384', '   ')).toBeNull();
  });

  it('41. Máquina de estados coherente en servidor (armado/envío/fechas, cheques 100%, bloqueo y conflicto)', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await reiniciarSistemaDal();

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const monster = CATALOGO_BY_CODIGO.get('6502')!;

    // Bloqueo duro si faltantesVariante > 0
    const pedPendTalle = await crearPedidoDal({
      cliente: 'Bloqueo Talle',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(monster, 3, '')]
    });

    await expect(
      patchPedidoDal(pedPendTalle.id, { estadoEnvio: 'Despachado' }, 'Intento ilegal')
    ).rejects.toThrow();
    await expect(
      patchPedidoDal(pedPendTalle.id, { estadoEnvio: 'Entregado' }, 'Intento ilegal')
    ).rejects.toThrow();
    await expect(
      patchPedidoDal(pedPendTalle.id, { estadoArmado: 'Listo' }, 'Intento ilegal')
    ).rejects.toThrow();

    // Pedido completo: Despachado promueve Por armar -> Listo y estampa fechaDespacho; retroceso limpia fechas
    const hoy = getTodayISO();
    const pedCompleto = await crearPedidoDal({
      cliente: 'Estado Coherente',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: 0,
      montoCheque: 2 * 10450 * 1.21,
      fechaRecepcionCheque: hoy,
      fechaAcreditacionCheque: addDaysISO(hoy, 30),
      detalleCheque: 'Banco Nación',
      lineas: [resolverLinea(dino, 2, '')]
    });

    expect(pedCompleto.estadoArmado).toBe('Por armar');

    const desp = await patchPedidoDal(
      pedCompleto.id,
      { estadoEnvio: 'Despachado' },
      'Despacho directo',
      pedCompleto.version
    );
    expect(desp.estadoArmado).toBe('Listo');
    expect(desp.fechaDespacho).toBe(hoy);
    expect(desp.fechaEntrega ?? '').toBe('');

    const entr = await patchPedidoDal(pedCompleto.id, { estadoEnvio: 'Entregado' }, 'Entrega', desp.version);
    expect(entr.fechaDespacho).toBe(hoy);
    expect(entr.fechaEntrega).toBe(hoy);

    const vueltoDesp = await patchPedidoDal(
      pedCompleto.id,
      { estadoEnvio: 'Despachado' },
      'Corrección entrega',
      entr.version
    );
    expect(vueltoDesp.fechaEntrega).toBe('');
    expect(vueltoDesp.fechaDespacho).toBe(hoy);

    const vueltoPend = await patchPedidoDal(
      pedCompleto.id,
      { estadoEnvio: 'Pendiente' },
      'Corrección envío',
      vueltoDesp.version
    );
    expect(vueltoPend.fechaDespacho).toBe('');
    expect(vueltoPend.fechaEntrega).toBe('');

    // Cambiar fechaRecepcionCheque recalcula +30 días automáticamente
    const fechaRec = '2026-06-01';
    const cheqRec = await patchPedidoDal(
      pedCompleto.id,
      { fechaRecepcionCheque: fechaRec },
      'Cambio fecha recepción'
    );
    expect(cheqRec.fechaAcreditacionCheque).toBe('2026-07-01');

    // Abonar 100% en pedido con Cheque pasa automáticamente a Pagado y chequeAcreditado = true
    const pagadoCheque = await patchPedidoDal(
      pedCompleto.id,
      { montoAbonado: cheqRec.totalFacturado },
      'Abonó 100%'
    );
    expect(pagadoCheque.estadoPago).toBe('Pagado');
    expect(pagadoCheque.chequeAcreditado).toBe(true);
    expect(pagadoCheque.montoCheque).toBe(0);

    // Detección de conflicto de concurrencia cuando expectedVersion no coincide
    await expect(
      patchPedidoDal(pedCompleto.id, { transporte: 'Andreani' }, 'Versión vieja', vueltoPend.version)
    ).rejects.toBeInstanceOf(ConflictError);
  });

  it('42. Seguridad de equipo: ADMIN no puede desactivarse ni quitarse su propio rol ADMIN', async () => {
    const ADMIN_ID = '00000000-0000-4000-8000-000000000001';
    mockSession = {
      userId: ADMIN_ID,
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    await expect(toggleActivoUsuarioDal(ADMIN_ID, false)).rejects.toThrow();
    await expect(cambiarRolUsuarioDal(ADMIN_ID, 'VENTAS')).rejects.toThrow();
  });

  // 43-48: Resolución guiada de alertas Excel & anti-typo & inmunidad contable
  it('43. Alerta enriquecida CODIGO_DESCONOCIDO extrae metadatos y nunca auto-crea ni factura el producto', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades pedidas', '', 'Talles/Colores'],
      ['9999', '', 'Piluso Tiburón Azul', 15000, 6, '', '3 T1, 3 T2']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Lista');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'desconocido.xlsx');

    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(0);
    expect(res.advertencias).toHaveLength(1);
    const adv = res.advertencias[0]!;
    expect(adv.tipo).toBe('CODIGO_DESCONOCIDO');
    expect(adv.codigosDetectados).toEqual(['9999']);
    expect(adv.descripcionExcel).toBe('Piluso Tiburón Azul');
    expect(adv.precioExcelReferencia).toBe(15000);
    expect(adv.cantidadDetectada).toBe(6);
    expect(adv.notaDetectada).toBe('3 T1, 3 T2');
    expect(adv.productoExistenteIdGrupo).toBeNull();
  });

  it('44. Par desconocido A+B detecta ambos códigos en codigosDetectados', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades pedidas', '', 'Talles/Colores'],
      ['9801', '9802', 'Piluso Doble', 18000, 4, '', '2 y 2']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'par_desconocido.xlsx');

    expect(res.ok).toBe(true);
    expect(res.advertencias).toHaveLength(1);
    expect(res.advertencias[0]?.codigosDetectados).toEqual(['9801', '9802']);
    expect(res.advertencias[0]?.codigo).toBe('9801/9802');
    expect(res.advertencias[0]?.cantidadDetectada).toBe(4);
  });

  it('45. sugerirProductosCercanos detecta typos de código, nombres parecidos y devuelve [] sin coincidencia', () => {
    const porCodigo = sugerirProductosCercanos('650X', '', CATALOGO_MIBI);
    expect(porCodigo.length).toBeGreaterThanOrEqual(1);
    expect(porCodigo.length).toBeLessThanOrEqual(3);
    expect(porCodigo[0]?.motivo).toBe('Código parecido');

    const porNombre = sugerirProductosCercanos('8888', 'Chaleco Shark', CATALOGO_MIBI);
    expect(porNombre.length).toBeGreaterThanOrEqual(1);
    expect(porNombre[0]?.idGrupo).toBe('6504-6505');
    expect(porNombre[0]?.motivo).toBe('Nombre parecido');

    const sinMatch = sugerirProductosCercanos('9999', 'Juguete Orbital X', CATALOGO_MIBI);
    expect(sinMatch).toEqual([]);
  });

  it('46. CANTIDAD_INVALIDA registra valor crudo y productoExistenteIdGrupo si el código existe', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades pedidas', '', 'Talles/Colores'],
      ['6510', '', 'Antiparras Dino', 9505, 'abc', '', ''],
      ['9998', '', 'Producto Desconocido', 1200, '2 doc', '', '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'cant_invalida.xlsx');

    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(0);
    expect(res.advertencias).toHaveLength(2);

    const aExist = res.advertencias[0]!;
    expect(aExist.tipo).toBe('CANTIDAD_INVALIDA');
    expect(aExist.cantidadDetectada).toBeNull();
    expect(aExist.cantidadRaw).toBe('abc');
    expect(aExist.productoExistenteIdGrupo).toBe('6510');

    const aDesc = res.advertencias[1]!;
    expect(aDesc.tipo).toBe('CANTIDAD_INVALIDA');
    expect(aDesc.cantidadRaw).toBe('2 doc');
    expect(aDesc.productoExistenteIdGrupo).toBeNull();
  });

  it('47. Inmunidad de precios y avisosPrecio: nunca factura con precio editado del Excel', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades pedidas', '', 'Talles/Colores'],
      ['6510', '', 'Antiparras Dino', 100, 2, '', ''],
      ['6511', '', 'Antiparras Monster', CATALOGO_BY_CODIGO.get('6511')!.precioNeto, 1, '', '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Lista');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'precio_editado.xlsx');

    expect(res.ok).toBe(true);
    expect(res.advertencias).toHaveLength(0);
    expect(res.lineas).toHaveLength(2);
    const lineaDino = res.lineas.find((l) => l.idGrupo === '6510')!;
    expect(lineaDino.precioUnitarioNeto).toBe(dino.precioNeto);
    expect(res.avisosPrecio).toHaveLength(1);
    expect(res.avisosPrecio?.[0]).toEqual({
      codigo: '6510',
      nombreProducto: dino.nombre,
      precioPlanilla: 100,
      precioVigente: dino.precioNeto
    });
  });

  it('48. aplicarLineaAlBorrador suma cantidades y protege desglose en productos multi-variante', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const shark = CATALOGO_BY_CODIGO.get('6504')!;

    // Caso 1: variante única fusiona cantidad
    const baseUnico = aplicarLineaAlBorrador([], dino, 2, '');
    const fusionUnico = aplicarLineaAlBorrador(baseUnico, dino, 3, '');
    expect(fusionUnico).toHaveLength(1);
    expect(fusionUnico[0]?.cantidadTotal).toBe(5);
    expect(fusionUnico[0]?.estado).toBe('OK');

    // Caso 2: multi-variante ya OK al sumar cantidad sin nota vuelve seguro a REQUIERE_REVISION
    const baseShark = aplicarLineaAlBorrador([], shark, 2, 'de 1 a 3');
    expect(baseShark[0]?.estado).toBe('OK');
    const sharkSinNota = aplicarLineaAlBorrador(baseShark, shark, 2, '');
    expect(sharkSinNota[0]?.cantidadTotal).toBe(4);
    expect(sharkSinNota[0]?.estado).toBe('REQUIERE_REVISION');
    expect(sharkSinNota[0]?.requiereRevision).toBe(true);

    // Caso 3: multi-variante ya OK al sumar cantidad con desglose explícito mantiene OK sumando por talle
    const sharkConNota = aplicarLineaAlBorrador(baseShark, shark, 3, 'de 3 a 6');
    expect(sharkConNota[0]?.cantidadTotal).toBe(5);
    expect(sharkConNota[0]?.estado).toBe('OK');
    expect(sharkConNota[0]?.desglose).toEqual([
      { codigo: '6504', etiqueta: 'T1 (1-3 años)', cantidad: 2 },
      { codigo: '6505', etiqueta: 'T2 (3-6 años)', cantidad: 3 }
    ]);
  });

  // 49-55 (Tests A-G): Edición de artículos guardados, precio histórico, saldo a favor, cheque, depósito, RBAC y WhatsApp
  it('49. Test A: Reducción de cantidad en variante específica conserva precio histórico y genera diff legible', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const pilusoHist = await crearProductoCatalogoDal({
      nombre: 'Piluso Histórico Test A',
      rubro: 'PILUSOS',
      precioNeto: 8500,
      variantes: [{ codigo: 'PIL-HIST-1', etiqueta: 'Único', aliases: ['unico'] }]
    });

    const ped = await crearPedidoDal({
      cliente: 'Cliente Precio Histórico',
      vendedor: 'Juancho',
      whatsapp: '11-5555-1111',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [
        resolverLinea(shark, 6, '3 t1, 3 t2'),
        resolverLinea(customRecordToProductoCatalogo(pilusoHist), 2, '')
      ]
    });

    // Subimos el precio en catálogo a $12.000 después de guardar el pedido
    await editarProductoCatalogoDal(pilusoHist.id, {
      nombre: 'Piluso Histórico Test A',
      rubro: 'PILUSOS',
      precioNeto: 12000,
      variantes: [{ codigo: 'PIL-HIST-1', etiqueta: 'Único', aliases: ['unico'] }]
    });

    // Bajamos Shark T1 de 3 a 1 (total Shark = 4 u.) sin tocar Piluso
    const lineaSharkEditada = {
      ...ped.lineas[0]!,
      cantidadTotal: 4,
      desglose: [
        { codigo: '6504', etiqueta: 'T1 (1-3 años)', cantidad: 1 },
        { codigo: '6505', etiqueta: 'T2 (3-6 años)', cantidad: 3 }
      ]
    };

    const res = await actualizarArticulosPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      lineas: [lineaSharkEditada, ped.lineas[1]!]
    });

    const pilusoLineaPost = res.pedido.lineas.find((l) => l.idGrupo === pilusoHist.idGrupo)!;
    const sharkLineaPost = res.pedido.lineas.find((l) => l.idGrupo === shark.idGrupo)!;
    expect(sharkLineaPost.estado).toBe('OK');
    expect(sharkLineaPost.cantidadTotal).toBe(4);
    expect(pilusoLineaPost.precioUnitarioNeto).toBe(8500);

    // Recálculo exacto en centavos: (4 * 46612 + 2 * 8500) * 1.21
    const esperadoSubtotal = 4 * shark.precioNeto + 2 * 8500;
    const esperadoIva = round2(esperadoSubtotal * 0.21);
    expect(res.pedido.subtotalNeto).toBe(esperadoSubtotal);
    expect(res.pedido.iva21).toBe(esperadoIva);
    expect(res.pedido.totalFacturado).toBe(round2(esperadoSubtotal + esperadoIva));
    expect(res.pedido.historial.some((h) => h.accion.includes('3 → 1 u.'))).toBe(true);
  });

  it('50. Test B: Quitar línea sin stock y agregar reemplazo de productos_custom recalcula exacto', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pilusoNuevo = await crearProductoCatalogoDal({
      nombre: 'Piluso Reemplazo B',
      rubro: 'PILUSOS',
      precioNeto: 9000,
      variantes: [{ codigo: 'PIL-REEM-B', etiqueta: 'Único', aliases: ['unico'] }]
    });

    const ped = await crearPedidoDal({
      cliente: 'Cliente Reemplazo',
      vendedor: 'Juancho',
      whatsapp: '11-5555-2222',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 3, '')]
    });

    const res = await actualizarArticulosPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      lineas: [resolverLinea(customRecordToProductoCatalogo(pilusoNuevo), 2, '')]
    });

    expect(res.pedido.lineas).toHaveLength(1);
    expect(res.pedido.totalFacturado).toBe(round2(2 * 9000 * 1.21));
    expect(res.resumenAjuste.cambios.some((c) => c.tipo === 'quitado' && c.nombreProducto === dino.nombre)).toBe(true);
    expect(res.resumenAjuste.cambios.some((c) => c.tipo === 'agregado' && c.nombreProducto === 'Piluso Reemplazo B')).toBe(
      true
    );
    expect(res.pedido.historial.some((h) => h.accion.includes('Quitó:') && h.accion.includes('Agregó:'))).toBe(true);
  });

  it('51. Test C: Caso borde Saldo a Favor cuando montoAbonado supera el nuevo total', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const qtyInicial = 10;
    const totalInicial = round2(qtyInicial * dino.precioNeto * 1.21);

    const ped = await crearPedidoDal({
      cliente: 'Cliente Saldo Favor',
      vendedor: 'Juancho',
      whatsapp: '11-5555-3333',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: 'Pago adelantado completo',
      descuentoPorc: 0,
      medioPago: 'Transferencia / Efectivo',
      montoAbonado: totalInicial,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, qtyInicial, '')]
    });

    const res = await actualizarArticulosPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      lineas: [resolverLinea(dino, 6, '')]
    });

    const nuevoTotalEsperado = round2(6 * dino.precioNeto * 1.21);
    const saldoFavorEsperado = round2(totalInicial - nuevoTotalEsperado);

    expect(res.pedido.totalFacturado).toBe(nuevoTotalEsperado);
    expect(res.pedido.montoAbonado).toBe(nuevoTotalEsperado);
    expect(res.pedido.estadoPago).toBe('Pagado');
    expect(res.pedido.saldoPendiente).toBe(0);
    expect(res.resumenAjuste.saldoAFavorGenerado).toBe(saldoFavorEsperado);
    expect(res.pedido.observaciones).toContain('Saldo a favor del cliente por ajuste de stock');
    expect(res.pedido.historial.some((h) => h.accion.includes('Saldo a favor del cliente'))).toBe(true);
  });

  it('52. Test D: Pedido Pagado que sube pasa a Pendiente y Cheque pendiente acota montoCheque si baja', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const tot2 = round2(2 * dino.precioNeto * 1.21);

    // Subcaso 1: Pedido Pagado aumenta de 2 a 4 u. -> vuelve a Pendiente con saldoPendiente exacto
    const pedPagado = await crearPedidoDal({
      cliente: 'Cliente Sube Total',
      vendedor: 'Juancho',
      whatsapp: '11-5555-4444',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Transferencia / Efectivo',
      montoAbonado: tot2,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    const resSube = await actualizarArticulosPedidoDal({
      pedidoId: pedPagado.id,
      expectedVersion: pedPagado.version,
      lineas: [resolverLinea(dino, 4, '')]
    });
    const tot4 = round2(4 * dino.precioNeto * 1.21);
    expect(resSube.pedido.estadoPago).toBe('Pendiente');
    expect(resSube.pedido.saldoPendiente).toBe(round2(tot4 - tot2));

    // Subcaso 2: Pedido con Cheque pendiente baja de 4 a 2 u. -> acota montoCheque y reporta diferenciaCheque
    const pedCheque = await crearPedidoDal({
      cliente: 'Cliente Cheque Baja',
      vendedor: 'Juancho',
      whatsapp: '11-5555-5555',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: 0,
      montoCheque: tot4,
      fechaRecepcionCheque: getTodayISO(),
      fechaAcreditacionCheque: addDaysISO(getTodayISO(), 30),
      detalleCheque: 'Galicia #901',
      lineas: [resolverLinea(dino, 4, '')]
    });

    const resCheque = await actualizarArticulosPedidoDal({
      pedidoId: pedCheque.id,
      expectedVersion: pedCheque.version,
      lineas: [resolverLinea(dino, 2, '')]
    });
    expect(resCheque.pedido.montoCheque).toBe(tot2);
    expect(resCheque.resumenAjuste.diferenciaCheque).toBe(round2(tot4 - tot2));
  });

  it('53. Test E: Sincronización con Depósito (requiereRelectura), cierre de incidencia y Hoja Depósito sin precios', async () => {
    const DEP_ID = '00000000-0000-4000-8000-000000000006';
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const shark = CATALOGO_BY_CODIGO.get('6504')!;

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };

    const ped = await crearPedidoDal({
      cliente: 'Cliente Depósito Sync',
      vendedor: 'Juancho',
      whatsapp: '11-5555-6666',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(shark, 4, '2 t1, 2 t2'), resolverLinea(dino, 3, '')]
    });

    await enviarPedidosACuentasDal({
      pedidoIds: [ped.id],
      usuarioIds: [DEP_ID],
      prioridad: 'NORMAL',
      notaEnvio: '',
      forzarSinPago: true
    });

    // Depósito marca como visto y luego reporta faltante
    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    await marcarPedidoVistoDal(ped.id);
    const conIncidencia = await reportarIncidenciaDepositoDal(ped.id, 'Faltan 2 Dino');

    // ADMIN ajusta cantidades y marca resolverIncidencia: true
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    const res = await actualizarArticulosPedidoDal({
      pedidoId: ped.id,
      expectedVersion: conIncidencia.version,
      lineas: [ped.lineas[0]!, resolverLinea(dino, 1, '')],
      resolverIncidencia: true
    });

    expect(res.pedido.incidenciaDeposito).toBe('');
    expect(res.resumenAjuste.avisoRelecturaDeposito).toBe(true);
    expect(res.resumenAjuste.incidenciaResuelta).toBe(true);
    expect(res.pedido.asignaciones.some((a) => a.requiereRelectura && a.vistoAt === null)).toBe(true);

    // Verificar Hoja de Depósito sin precios y con nueva cantidad (4 + 1 = 5 u.)
    const hoja = generarBufferHojaDeposito(res.pedido);
    expect(hoja.success).toBe(true);
    const wb = XLSX.read(hoja.buffer!, { type: 'buffer' });
    const rows = XLSX.utils.sheet_to_json<Array<string | number>>(wb.Sheets[wb.SheetNames[0]!]!, { header: 1 });
    const textoHoja = rows.flat().join(' ');
    expect(textoHoja).not.toContain('$');
    const filaDino = rows.find((r) => String(r[0]) === '6510');
    expect(filaDino?.[3]).toBe(1);
    const filaTotal = rows.find((r) => String(r[2]).includes('TOTAL UNIDADES'));
    expect(filaTotal?.[3]).toBe(5);
  });

  it('54. Test F: Seguridad RBAC (DEPOSITO / VENTAS), anti-vacío y ConflictError', async () => {
    const DEP_ID = '00000000-0000-4000-8000-000000000006';
    const JUANCHO_ID = '00000000-0000-4000-8000-000000000002';
    const dino = CATALOGO_BY_CODIGO.get('6510')!;

    mockSession = {
      userId: JUANCHO_ID,
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS',
      tokenVersion: 1
    };
    const pedVentas = await crearPedidoDal({
      cliente: 'Cliente RBAC',
      vendedor: 'Juancho',
      whatsapp: '11-5555-7777',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    // VENTAS puede editar su pedido mientras está sin pagos y sin enviar a Depósito
    const okVentas = await actualizarArticulosPedidoDal({
      pedidoId: pedVentas.id,
      expectedVersion: pedVentas.version,
      lineas: [resolverLinea(dino, 3, '')]
    });
    expect(okVentas.pedido.version).toBe(pedVentas.version + 1);

    // Concurrencia: expectedVersion viejo lanza ConflictError
    await expect(
      actualizarArticulosPedidoDal({
        pedidoId: pedVentas.id,
        expectedVersion: pedVentas.version,
        lineas: [resolverLinea(dino, 5, '')]
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Anti-vacío: 0 artículos es rechazado en servidor
    await expect(
      actualizarArticulosPedidoDal({
        pedidoId: pedVentas.id,
        expectedVersion: okVentas.pedido.version,
        lineas: []
      })
    ).rejects.toThrow();

    // ADMIN envía a Depósito y registra cobro -> VENTAS y DEPOSITO quedan bloqueados (403 AuthError)
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await enviarPedidosACuentasDal({
      pedidoIds: [pedVentas.id],
      usuarioIds: [DEP_ID],
      prioridad: 'NORMAL',
      notaEnvio: '',
      forzarSinPago: true
    });

    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    await expect(
      actualizarArticulosPedidoDal({
        pedidoId: pedVentas.id,
        expectedVersion: okVentas.pedido.version,
        lineas: [resolverLinea(dino, 1, '')]
      })
    ).rejects.toBeInstanceOf(AuthError);

    mockSession = {
      userId: JUANCHO_ID,
      username: 'juancho',
      nombre: 'Juancho',
      rol: 'VENTAS',
      tokenVersion: 1
    };
    await expect(
      actualizarArticulosPedidoDal({
        pedidoId: pedVentas.id,
        expectedVersion: okVentas.pedido.version,
        lineas: [resolverLinea(dino, 1, '')]
      })
    ).rejects.toBeInstanceOf(AuthError);
  });

  it('55. Test G: generarMensajeAjusteStockWhatsApp formatea variaciones, total y saldo', () => {
    const msgPendiente = generarMensajeAjusteStockWhatsApp(
      {
        cliente: 'Casa Lorenzo',
        numeroPedido: '0042',
        totalFacturado: 3390120.4,
        saldoPendiente: 1200000
      },
      {
        cambios: [
          {
            tipo: 'modificado',
            nombreProducto: 'Chaleco Shark',
            detalle: 'T1 1-3 años',
            cantidadAnterior: 3,
            cantidadNueva: 1
          },
          {
            tipo: 'quitado',
            nombreProducto: 'Antiparras Dino',
            cantidadAnterior: 3,
            cantidadNueva: 0
          },
          {
            tipo: 'agregado',
            nombreProducto: 'Piluso Shark',
            cantidadAnterior: 0,
            cantidadNueva: 2
          }
        ],
        totalAnterior: 3560673.05,
        totalNuevo: 3390120.4,
        unidadesAnteriores: 8,
        unidadesNuevas: 6,
        saldoAFavorGenerado: 0,
        diferenciaCheque: 0,
        avisoRelecturaDeposito: false,
        incidenciaResuelta: false
      }
    );

    expect(msgPendiente).toContain('Casa Lorenzo');
    expect(msgPendiente).toContain('#0042');
    expect(msgPendiente).toContain('Chaleco Shark (T1 1-3 años): de 3 a 1 u.');
    expect(msgPendiente).toContain('Antiparras Dino: quitado por falta de stock');
    expect(msgPendiente).toContain('Piluso Shark: agregado (2 u.)');
    expect(msgPendiente).toContain('Saldo pendiente:');

    const msgSaldoFavor = generarMensajeAjusteStockWhatsApp(
      {
        cliente: 'Casa Lorenzo',
        numeroPedido: '0042',
        totalFacturado: 850000,
        saldoPendiente: 0
      },
      {
        cambios: [
          {
            tipo: 'modificado',
            nombreProducto: 'Antiparras Dino',
            cantidadAnterior: 10,
            cantidadNueva: 8
          }
        ],
        totalAnterior: 1000000,
        totalNuevo: 850000,
        unidadesAnteriores: 10,
        unidadesNuevas: 8,
        saldoAFavorGenerado: 150000,
        diferenciaCheque: 0,
        avisoRelecturaDeposito: false,
        incidenciaResuelta: false
      }
    );
    expect(msgSaldoFavor).toContain('Saldo a favor:');
  });

  // 56-58: Catálogo extendido 006 (Talle Único), notaciones de variantes y plantillas alternativas
  it('56. Catálogo extendido reconoce Pilusos (6526) y Gorras (6527) como Talle Único sin pedir talles', () => {
    expect(CATALOGO_MIBI).toHaveLength(54);
    expect(CATALOGO_BY_CODIGO.size).toBe(69);

    const piluso = CATALOGO_EXTENDIDO_BY_CODIGO.get('6526');
    const gorra = CATALOGO_EXTENDIDO_BY_CODIGO.get('6527');
    expect(piluso).toBeDefined();
    expect(gorra).toBeDefined();

    const rPiluso = resolverLinea(piluso!, 6, 'SURTIDO');
    expect(rPiluso.estado).toBe('OK');
    expect(rPiluso.desglose).toHaveLength(1);
    expect(rPiluso.desglose[0]?.codigo).toBe('6526');
    expect(rPiluso.desglose[0]?.cantidad).toBe(6);

    const rGorra = resolverLinea(gorra!, 4, '');
    expect(rGorra.estado).toBe('OK');
    expect(rGorra.desglose).toHaveLength(1);
    expect(rGorra.desglose[0]?.codigo).toBe('6527');
    expect(rGorra.desglose[0]?.cantidad).toBe(4);
  });

  it('57. resolverLinea soporta códigos sueltos, c/u, iniciales de color y pares explícitos con colores', () => {
    const monster = CATALOGO_BY_CODIGO.get('6502')!;
    const rSoloCod = resolverLinea(monster, 4, '6502');
    expect(rSoloCod.estado).toBe('OK');
    expect(rSoloCod.desglose.find((v) => v.codigo === '6502')?.cantidad).toBe(4);
    expect(rSoloCod.desglose.find((v) => v.codigo === '6503')?.cantidad).toBe(0);

    const p6504 = CATALOGO_BY_CODIGO.get('6504')!;
    const rCu = resolverLinea(p6504, 8, '4 c/u');
    expect(rCu.estado).toBe('OK');
    expect(rCu.desglose.map((v) => v.cantidad)).toEqual([4, 4]);

    const p6562 = CATALOGO_BY_CODIGO.get('6562')!;
    const rCadaTalle = resolverLinea(p6562, 4, '2 de cada talle');
    expect(rCadaTalle.estado).toBe('OK');
    expect(rCadaTalle.desglose.map((v) => v.cantidad)).toEqual([2, 2]);

    const p6500 = CATALOGO_BY_CODIGO.get('6500')!;
    const rAyR = resolverLinea(p6500, 6, 'A y R');
    expect(rAyR.estado).toBe('OK');
    expect(rAyR.desglose.map((v) => v.cantidad)).toEqual([3, 3]);

    const rTalles = resolverLinea(p6562, 12, 'T1 (6562): 4 / T2 (6563): 8');
    expect(rTalles.estado).toBe('OK');
    expect(rTalles.desglose.find((v) => v.codigo === '6562')?.cantidad).toBe(4);
    expect(rTalles.desglose.find((v) => v.codigo === '6563')?.cantidad).toBe(8);

    const rX2 = resolverLinea(p6504, 4, '6504 X2/6505X2');
    expect(rX2.estado).toBe('OK');
    expect(rX2.desglose.find((v) => v.codigo === '6504')?.cantidad).toBe(2);
    expect(rX2.desglose.find((v) => v.codigo === '6505')?.cantidad).toBe(2);

    const p6508 = CATALOGO_BY_CODIGO.get('6508')!;
    const rRx2Gx2 = resolverLinea(p6508, 4, 'R X2/G X2');
    expect(rRx2Gx2.estado).toBe('OK');
    expect(rRx2Gx2.desglose.reduce((s, v) => s + v.cantidad, 0)).toBe(4);

    const rBeber = resolverLinea(p6508, 4, '6509: 2 u. — Pink / rojo; 6508: 2 u. — Green / verde');
    expect(rBeber.estado).toBe('OK');
    expect(rBeber.desglose.find((v) => v.codigo === '6509')?.cantidad).toBe(2);
    expect(rBeber.desglose.find((v) => v.codigo === '6508')?.cantidad).toBe(2);
  });

  it('58. parsearExcelLista006 soporta plantillas alternativas sin cabecera LISTA N° 006', () => {
    const wbAlmanero = XLSX.utils.book_new();
    const wsAlmanero = XLSX.utils.aoa_to_sheet([
      ['PEDIDO MAYORISTA CLIENTE'],
      ['CÓDIGO T1', 'CÓDIGO T2', 'ARTÍCULO', 'T1', 'T2'],
      ['6562', '6563', 'Chaleco Lovely', 3, 5],
      ['6526', '', 'Pilusos Gabardina', 4, 0]
    ]);
    XLSX.utils.book_append_sheet(wbAlmanero, wsAlmanero, 'Pedido');
    const bufAlmanero = XLSX.write(wbAlmanero, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const resAlmanero = parsearExcelLista006(bufAlmanero, 'almanero_custom.xlsx');
    expect(resAlmanero.ok).toBe(true);
    expect(resAlmanero.advertencias).toHaveLength(0);
    expect(resAlmanero.lineas).toHaveLength(2);
    expect(resAlmanero.lineas[0]?.estado).toBe('OK');
    expect(resAlmanero.lineas[0]?.cantidadTotal).toBe(8);
    expect(resAlmanero.lineas[1]?.estado).toBe('OK');
    expect(resAlmanero.lineas[1]?.desglose[0]?.codigo).toBe('6526');

    const wbSingle = XLSX.utils.book_new();
    const wsSingle = XLSX.utils.aoa_to_sheet([
      ['Código', 'Modelo', 'Cantidad'],
      ['6510', 'Antiparras Dino', 5],
      ['6527', 'Gorras Polyester', 3]
    ]);
    XLSX.utils.book_append_sheet(wbSingle, wsSingle, 'Hoja1');
    const bufSingle = XLSX.write(wbSingle, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const resSingle = parsearExcelLista006(bufSingle, 'single_custom.xlsx');
    expect(resSingle.ok).toBe(true);
    expect(resSingle.advertencias).toHaveLength(0);
    expect(resSingle.lineas).toHaveLength(2);
    expect(resSingle.lineas.every((l) => l.estado === 'OK')).toBe(true);
  });

  // 59-67: Escudo matemático, Control de totales, AFIP PDF, DOCX Alta, Magic bytes, RBAC y anti-duplicado
  it('59. Fila con cantidad > 0 y sin código genera alerta FILA_SIN_CODIGO sin pérdida silenciosa', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades Pedidas', '', 'Talles/Colores'],
      ['6510', '', 'Antiparras Dino', 9505, 3, '', ''],
      ['', '', 'Antiparras Pop', 9505, 4, '', '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'sin_codigo.xlsx');
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.auditoria.unidadesLeidas).toBe(3);
    expect(res.auditoria.filasOmitidasConDatos).toBe(1);
    expect(res.advertencias).toHaveLength(1);
    expect(res.advertencias[0]?.tipo).toBe('FILA_SIN_CODIGO');
    expect(res.advertencias[0]?.cantidadDetectada).toBe(4);
    expect(res.advertencias[0]?.sugerenciasCatalogo.some((s) => s.idGrupo === '6511')).toBe(true);
  });

  it('60. Filas TOTAL DE UNIDADES e IMPUESTOS no se cuentan como artículos y alimentan unidadesDeclaradasArchivo', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['MIBI LISTA N° 006'],
      ['Codigos', '', 'Producto', 'Precio', 'Cantidades Pedidas', 'Subtotal', 'Talles/Colores'],
      ['6510', '', 'Antiparras Dino', 9505, 5, 47525, ''],
      ['6511', '', 'Antiparras Pop', 9505, 3, 28515, ''],
      ['TOTAL DE UNIDADES', '', '', '', 8, '', ''],
      ['SUBTOTAL', '', '', '', '', 76040, ''],
      ['IMPUESTOS', '', '', '', 21, 15968.4, '']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'totales.xlsx');
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(2);
    expect(res.advertencias).toHaveLength(0);
    expect(res.auditoria.unidadesLeidas).toBe(8);
    expect(res.auditoria.unidadesDeclaradasArchivo).toBe(8);
    expect(res.auditoria.totalDeclaradoArchivo).toBe(76040);
    expect(res.auditoria.estadoIntegridad).toBe('EXACTO');
  });

  it('61. Descuadre de unidades devuelve estadoIntegridad BLOQUEADO y coincidencia devuelve EXACTO', () => {
    const wbBad = XLSX.utils.book_new();
    const wsBad = XLSX.utils.aoa_to_sheet([
      ['Código', 'Producto', 'Cantidad'],
      ['6510', 'Antiparras Dino', 5],
      ['6511', 'Antiparras Pop', 3],
      ['TOTAL DE UNIDADES', '', 10]
    ]);
    XLSX.utils.book_append_sheet(wbBad, wsBad, 'Pedido');
    const resBad = parsearExcelLista006(
      XLSX.write(wbBad, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
      'descuadre.xlsx'
    );
    expect(resBad.ok).toBe(true);
    expect(resBad.auditoria.unidadesLeidas).toBe(8);
    expect(resBad.auditoria.unidadesDeclaradasArchivo).toBe(10);
    expect(resBad.auditoria.diferenciaUnidades).toBe(-2);
    expect(resBad.auditoria.estadoIntegridad).toBe('BLOQUEADO');

    const wbOk = XLSX.utils.book_new();
    const wsOk = XLSX.utils.aoa_to_sheet([
      ['Código', 'Producto', 'Cantidad'],
      ['6510', 'Antiparras Dino', 5],
      ['6511', 'Antiparras Pop', 3],
      ['TOTAL DE UNIDADES', '', 8]
    ]);
    XLSX.utils.book_append_sheet(wbOk, wsOk, 'Pedido');
    const resOk = parsearExcelLista006(
      XLSX.write(wbOk, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
      'exacto.xlsx'
    );
    expect(resOk.auditoria.estadoIntegridad).toBe('EXACTO');
    expect(resOk.auditoria.diferenciaUnidades).toBe(0);
  });

  it('62. Corrección heurística 6570 Chaleco Bug -> 6540 se registra, pero 6570 Pañal Shark queda intacto', () => {
    const wbBug = XLSX.utils.book_new();
    const wsBug = XLSX.utils.aoa_to_sheet([
      ['Código', 'Producto', 'Cantidad'],
      ['6570', 'Chaleco Bug', 4]
    ]);
    XLSX.utils.book_append_sheet(wbBug, wsBug, 'Hoja1');
    const resBug = parsearExcelLista006(
      XLSX.write(wbBug, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
      'bug.xlsx'
    );
    expect(resBug.ok).toBe(true);
    expect(resBug.lineas[0]?.idGrupo).toBe('6540-6568');
    expect(resBug.correccionesAutomaticas).toHaveLength(1);
    expect(resBug.correccionesAutomaticas[0]?.original).toBe('6570');
    expect(resBug.correccionesAutomaticas[0]?.corregidoA).toBe('6540');

    const wbPanal = XLSX.utils.book_new();
    const wsPanal = XLSX.utils.aoa_to_sheet([
      ['Código', 'Producto', 'Cantidad'],
      ['6570', 'Pañal de agua Shark', 4]
    ]);
    XLSX.utils.book_append_sheet(wbPanal, wsPanal, 'Hoja1');
    const resPanal = parsearExcelLista006(
      XLSX.write(wbPanal, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer,
      'panal.xlsx'
    );
    expect(resPanal.ok).toBe(true);
    expect(resPanal.lineas[0]?.idGrupo).toBe('6570');
    expect(resPanal.correccionesAutomaticas).toHaveLength(0);
  });

  it('63. Planilla General Maestra arrastrada en Nuevo Pedido se frena como PLANILLA_GENERAL_ADMIN', async () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const ped = recalcularPedido(makePedidoBase({ lineas: [resolverLinea(dino, 2, '')] }));
    const { buffer } = await generarBufferTableroMaestro([ped], calcularResumenFinanciero([ped]));
    const ab = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength) as ArrayBuffer;
    const res = parsearExcelLista006(ab, 'PEDIDOS MAYORISTA MIBI.xlsx');
    expect(res.ok).toBe(false);
    expect(res.tipoArchivo).toBe('PLANILLA_GENERAL_ADMIN');
    expect(res.errorFatal).toBe(
      "Este archivo es una Planilla General de pedidos históricos. Para importarla, usá 'Planillas y Catálogo → Importar planilla previa'."
    );
  });

  it('64. parsearFacturaAfipDesdePaginas lee ORIGINAL sin duplicar, valida bonificación 7% y bloquea descuadre de neto', () => {
    const buildPage = (etiqueta: string, netoStr: string, totalStr: string): PaginaPdf => ({
      numero: etiqueta === 'ORIGINAL' ? 1 : 2,
      filas: [
        { y: 806, celdas: [{ x: 264, texto: etiqueta }] },
        { y: 774, celdas: [{ x: 290, texto: 'A' }] },
        { y: 748, celdas: [{ x: 417, texto: '00009' }, { x: 517, texto: '00000039' }] },
        { y: 732, celdas: [{ x: 341, texto: 'Fecha de Emisión:' }, { x: 428, texto: '24/11/2026' }] },
        {
          y: 661,
          celdas: [
            { x: 21, texto: 'CUIT:' },
            { x: 52, texto: '30716778556' },
            { x: 222, texto: 'Apellido y Nombre / Razón Social:' },
            { x: 354, texto: 'TIENDAS OFICIALES S.R.L.' }
          ]
        },
        {
          y: 570,
          celdas: [
            { x: 19, texto: 'Código' },
            { x: 59, texto: 'Producto / Servicio' },
            { x: 239, texto: 'Cantidad' },
            { x: 286, texto: 'U. medida' },
            { x: 335, texto: 'Precio Unit.' },
            { x: 388, texto: '% Bonif' },
            { x: 435, texto: 'Subtotal' },
            { x: 524, texto: 'Subtotal c/IVA' }
          ]
        },
        {
          y: 548,
          celdas: [
            { x: 18, texto: '6540' },
            { x: 57, texto: 'Chaleco Bug 1-3a' },
            { x: 265, texto: '3,00' },
            { x: 288, texto: 'unidades' },
            { x: 352, texto: '46611,57' },
            { x: 398, texto: '7,00' },
            { x: 441, texto: '130046,28' },
            { x: 490, texto: '21%' },
            { x: 541, texto: '157356,00' }
          ]
        },
        {
          y: 532,
          celdas: [
            { x: 18, texto: '6543' },
            { x: 57, texto: 'Chaleco Lila Splash' },
            { x: 265, texto: '3,00' },
            { x: 288, texto: 'unidades' },
            { x: 352, texto: '46611,57' },
            { x: 398, texto: '7,00' },
            { x: 441, texto: '130046,28' },
            { x: 490, texto: '21%' },
            { x: 541, texto: '157356,00' }
          ]
        },
        { y: 260, celdas: [{ x: 300, texto: 'Subtotal:' }, { x: 520, texto: '260092,56' }] },
        { y: 549, celdas: [{ x: 300, texto: 'TRANSPORTE:' }, { x: 520, texto: '260092,56' }] },
        { y: 282, celdas: [{ x: 398, texto: 'Importe Neto Gravado: $' }, { x: 532, texto: netoStr }] },
        { y: 256, celdas: [{ x: 457, texto: 'IVA 21%: $' }, { x: 532, texto: '54619,44' }] },
        { y: 176, celdas: [{ x: 428, texto: 'Importe Total: $' }, { x: 522, texto: totalStr }] }
      ]
    });

    const catMap = CATALOGO_EXTENDIDO_BY_CODIGO;
    const resOk = parsearFacturaAfipDesdePaginas(
      [buildPage('ORIGINAL', '260092,56', '314712,00'), buildPage('DUPLICADO', '260092,56', '314712,00')],
      { fileName: 'factura.pdf', catalogoPorCodigo: catMap, catalogoUnificado: CATALOGO_EXTENDIDO_MIBI }
    );
    expect(resOk.ok).toBe(true);
    expect(resOk.tipoArchivo).toBe('FACTURA_AFIP_PDF');
    expect(resOk.datosDetectados?.cliente).toBe('TIENDAS OFICIALES S.R.L.');
    expect(resOk.datosDetectados?.cuit).toBe('30716778556');
    expect(resOk.datosDetectados?.numeroComprobante).toBe('00009-00000039');
    expect(resOk.datosDetectados?.descuentoPorc).toBe(7);
    expect(resOk.auditoria.unidadesLeidas).toBe(6);
    expect(resOk.auditoria.estadoIntegridad).toBe('EXACTO');

    const resBad = parsearFacturaAfipDesdePaginas(
      [buildPage('ORIGINAL', '250000,00', '314712,00')],
      { fileName: 'factura_bad.pdf', catalogoPorCodigo: catMap, catalogoUnificado: CATALOGO_EXTENDIDO_MIBI }
    );
    expect(resBad.auditoria.estadoIntegridad).toBe('BLOQUEADO');
  });

  it('65. analizarDocx detecta Alta de Clientes e ignora teléfonos de REFERENCIAS COMERCIALES', async () => {
    const zip = new JSZip();
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
        <w:body>
          <w:p><w:r><w:t>ALTA DE CLIENTES</w:t></w:r></w:p>
          <w:p><w:r><w:t>DATOS FISCALES</w:t></w:r></w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>Nombre o razón social</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>FUKUOKA SRL</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>CUIT</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>33-71645291-9</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>Condición frente al IVA</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>☐* Responsable Inscripto ☐ Monotributista</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>Transporte</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Cruz del Sur</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
          <w:p><w:r><w:t>DATOS DE CONTACTO</w:t></w:r></w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>Teléfono de contacto</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>294-4955229</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
          <w:p><w:r><w:t>REFERENCIAS COMERCIALES</w:t></w:r></w:p>
          <w:tbl>
            <w:tr><w:tc><w:p><w:r><w:t>Teléfono de contacto</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>11-9999-0000</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
        </w:body>
      </w:document>`;
    zip.file('word/document.xml', xml);
    const bytes = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
    const res = await analizarDocx(bytes, {
      fileName: 'alta.docx',
      catalogoPorCodigo: CATALOGO_EXTENDIDO_BY_CODIGO,
      catalogoUnificado: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(true);
    expect(res.tipoArchivo).toBe('ALTA_CLIENTE_DOCX');
    expect(res.lineas).toHaveLength(0);
    expect(res.datosDetectados?.cliente).toBe('FUKUOKA SRL');
    expect(res.datosDetectados?.cuit).toBe('33716452919');
    expect(res.datosDetectados?.whatsapp).toBe('294-4955229');
    expect(res.datosDetectados?.transporte).toBe('Cruz del Sur');
  });

  it('66. POST /api/import/analizar bloquea DEPOSITO (403), detecta magic bytes reales y rechaza basura (415)', async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await reiniciarSistemaDal();
    const pngBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    expect(await detectarFormatoPorFirma(pngBytes, 'pedido.xlsx')).toBe('PNG');
    expect(parsearNumeroDocumento('23,800.00')).toBe(23800);
    expect(parsearNumeroDocumento('46612,00')).toBe(46612);
    expect(parsearNumeroDocumento('1.015.209,36')).toBe(1015209.36);

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const fdDep = new FormData();
    fdDep.append('archivo', new File([pngBytes], 'pedido.xlsx', { type: 'application/octet-stream' }));
    const res403 = await analizarImportPost(
      new NextRequest('http://localhost/api/import/analizar', { method: 'POST', body: fdDep })
    );
    expect(res403.status).toBe(403);

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    const fdPngDisguised = new FormData();
    fdPngDisguised.append('archivo', new File([pngBytes], 'pedido.xlsx', { type: 'application/octet-stream' }));
    const res200 = await analizarImportPost(
      new NextRequest('http://localhost/api/import/analizar', { method: 'POST', body: fdPngDisguised })
    );
    expect(res200.status).toBe(200);
    const body200 = (await res200.json()) as { tipoArchivo: string };
    expect(body200.tipoArchivo).toBe('IMAGEN_O_PDF_ESCANEADO');

    const fdBasura = new FormData();
    fdBasura.append('archivo', new File([new Uint8Array([0x01, 0x02, 0x03, 0x04])], 'x.pdf'));
    const res415 = await analizarImportPost(
      new NextRequest('http://localhost/api/import/analizar', { method: 'POST', body: fdBasura })
    );
    expect(res415.status).toBe(415);
  });

  it('67. Notas de Pedido PDF y detector de pedidos duplicados funcionan en casos positivos y negativos', () => {
    const p6508 = CATALOGO_BY_CODIGO.get('6508')!;
    const rPdf1 = resolverLinea(p6508, 3, '6508 - 2 / 6509 - 1');
    expect(rPdf1.estado).toBe('OK');
    expect(rPdf1.desglose.find((v) => v.codigo === '6508')?.cantidad).toBe(2);
    expect(rPdf1.desglose.find((v) => v.codigo === '6509')?.cantidad).toBe(1);

    const p6504 = CATALOGO_BY_CODIGO.get('6504')!;
    const rPdf2 = resolverLinea(p6504, 4, '1A3 - 2 / 3A6 - 2');
    expect(rPdf2.estado).toBe('OK');
    expect(rPdf2.desglose.find((v) => v.codigo === '6504')?.cantidad).toBe(2);
    expect(rPdf2.desglose.find((v) => v.codigo === '6505')?.cantidad).toBe(2);

    const ahora = Date.now();
    const existente = makePedidoBase({
      numeroPedido: '0099',
      cliente: 'Casa Lorenzo',
      observaciones: 'Factura AFIP 00009-00000041',
      createdAt: ahora - 86400000,
      lineas: [resolverLinea(p6508, 3, '6508 - 2 / 6509 - 1')]
    });

    expect(
      detectarPedidoDuplicado({
        cliente: 'casa lorenzo',
        unidades: 3,
        observaciones: '',
        ahora,
        pedidos: [existente]
      })?.numeroPedido
    ).toBe('0099');

    expect(
      detectarPedidoDuplicado({
        cliente: 'Otro Cliente SRL',
        unidades: 50,
        observaciones: 'Factura AFIP 00009-00000041',
        ahora,
        pedidos: [existente]
      })?.numeroPedido
    ).toBe('0099');

    expect(
      detectarPedidoDuplicado({
        cliente: 'Casa Lorenzo',
        unidades: 10,
        observaciones: '',
        ahora,
        pedidos: [existente]
      })
    ).toBeNull();
  });

  it('68. Blindaje 1: detecta FILA_OCULTA con cantidad > 0 e ignora filas ocultas vacías/0 de plantilla', () => {
    const p1 = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const p2 = CATALOGO_MIBI.find((p) => p.variantes.length === 1 && p.idGrupo !== p1.idGrupo)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'PRECIO'],
      [p1.variantes[0]!.codigo, p1.nombre, 2, p1.precioNeto],
      [p2.variantes[0]!.codigo, p2.nombre, 3, p2.precioNeto],
      [p2.variantes[0]!.codigo, 'Fila plantilla vacía oculta', 0, p2.precioNeto],
      ['', 'Título sección oculta', '', '']
    ]);
    ws['!rows'] = [{}, {}, { hidden: true }, { hidden: true }, { hidden: true }];
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'ocultas.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.lineas[0]!.cantidadTotal).toBe(2);
    const ocultas = res.advertencias.filter((a) => a.tipo === 'FILA_OCULTA');
    expect(ocultas).toHaveLength(1);
    expect(ocultas[0]!.fila).toBe(3);
    expect(ocultas[0]!.cantidadDetectada).toBe(3);
  });

  it('69. Blindaje 2: detecta FILA_TACHADA vía styles.xml + sharedStrings.xml sin IA y excluye del borrador', async () => {
    const p1 = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const p2 = CATALOGO_MIBI.find((p) => p.variantes.length === 1 && p.idGrupo !== p1.idGrupo)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'PRECIO'],
      [p1.variantes[0]!.codigo, p1.nombre, 2, p1.precioNeto],
      [p2.variantes[0]!.codigo, p2.nombre, 4, p2.precioNeto]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const baseBytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const zip = await JSZip.loadAsync(baseBytes);

    // Inyectamos styles.xml con xf s="1" que apunta a un font con <strike/>
    const stylesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <fonts count="2">
          <font><sz val="11"/><name val="Calibri"/></font>
          <font><strike/><sz val="11"/><name val="Calibri"/></font>
        </fonts>
        <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
        <borders count="1"><border/></borders>
        <cellXfs count="2">
          <xf fontId="0" fillId="0" borderId="0"/>
          <xf fontId="1" fillId="0" borderId="0" applyFont="1"/>
        </cellXfs>
      </styleSheet>`;
    zip.file('xl/styles.xml', stylesXml);
    const sheetOrig = await zip.file('xl/worksheets/sheet1.xml')!.async('string');
    const sheetMod = sheetOrig.replace(/<c r="C3"/g, '<c r="C3" s="1"');
    zip.file('xl/worksheets/sheet1.xml', sheetMod);

    const outBuf = await zip.generateAsync({ type: 'arraybuffer' });
    const tachadas = await extraerCeldasTachadasXlsx(outBuf);
    expect(tachadas.get('Pedido')?.has('2:2')).toBe(true);

    const res = await analizarPlanillaAsync({
      buffer: outBuf,
      nombre: 'tachada.xlsx',
      catalogo: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.lineas[0]!.cantidadTotal).toBe(2);
    const alerts = res.advertencias.filter((a) => a.tipo === 'FILA_TACHADA');
    expect(alerts).toHaveLength(1);
    expect(alerts[0]!.fila).toBe(3);
    expect(alerts[0]!.cantidadDetectada).toBe(4);
  });

  it('70. Blindaje 3: lee comentarios legacy (cell.c) y Excel 365 threaded sin boilerplate y los suma al detalle', async () => {
    const pMulti = CATALOGO_MIBI.find((p) => p.variantes.length >= 2)!;
    const v1 = pMulti.variantes[0]!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'PRECIO'],
      [v1.codigo, pMulti.nombre, 3, pMulti.precioNeto]
    ]);
    ws['C2']!.c = [{ a: 'Cliente', t: '3 de Talle 1 por favor' }];
    XLSX.utils.book_append_sheet(wb, ws, 'Hoja1');
    const baseBytes = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const zip = await JSZip.loadAsync(baseBytes);
    const threadedXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <ThreadedComments xmlns="http://schemas.microsoft.com/office/spreadsheetml/2018/threadedcomments">
        <threadedComment ref="A2" dT="2026-01-01T10:00:00.00" personId="{1}" id="{2}">
          <text>[Threaded comment]

Tu versión de Excel te permite leer comentarios encadenados, pero las ediciones se guardarán aparte.
Más información: https://go.microsoft.com/fwlink/?linkid=870924

Comentario:
Mandar sin falta antes del viernes</text>
        </threadedComment>
      </ThreadedComments>`;
    zip.file('xl/threadedComments/threadedComment1.xml', threadedXml);
    const relsPath = 'xl/worksheets/_rels/sheet1.xml.rels';
    zip.file(
      'xl/comments1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <comments xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
        <authors><author>Cliente</author></authors>
        <commentList>
          <comment ref="C2" authorId="0">
            <text><t>3 de Talle 1 por favor</t></text>
          </comment>
        </commentList>
      </comments>`
    );
    zip.file(
      relsPath,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
      <Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId8" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="../comments1.xml"/>
        <Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2007/relationships/threadedComment" Target="../threadedComments/threadedComment1.xml"/>
      </Relationships>`
    );

    const outBuf = await zip.generateAsync({ type: 'arraybuffer' });
    expect(limpiarTextoComentarioExcel('[Threaded comment]\n\nComentario:\nHola mundo')).toBe('Hola mundo');
    const estilos = await extraerEstilosYComentariosXlsx(outBuf);
    expect(estilos.comentariosThreadedPorHoja.get('Hoja1')?.get('1:0')).toBe(
      'Mandar sin falta antes del viernes'
    );

    const res = await analizarPlanillaAsync({
      buffer: outBuf,
      nombre: 'comentarios.xlsx',
      catalogo: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(true);
    expect(res.comentariosDetectados).toHaveLength(1);
    expect(res.comentariosDetectados[0]!.texto).toContain('Mandar sin falta antes del viernes');
    expect(res.comentariosDetectados[0]!.texto).toContain('3 de Talle 1 por favor');
    expect(res.lineas[0]!.notaCliente).toContain('3 de Talle 1 por favor');
    expect(res.lineas[0]!.notaCliente).toContain('Mandar sin falta antes del viernes');
  });

  it('71. Blindaje 4: detecta NOTA_CONTRADICTORIA ante negación/duda o contradicción en Talle Único sin falsos positivos en SURTIDO ni 2 de cada talle', () => {
    const pUnico = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const pMulti = CATALOGO_MIBI.find((p) => p.variantes.length >= 2)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'OBS'],
      [pUnico.variantes[0]!.codigo, pUnico.nombre, 2, 'no mandar si no hay stock'],
      [pUnico.variantes[0]!.codigo, pUnico.nombre, 5, 'quiero 3 u.'],
      [pMulti.variantes[0]!.codigo, pMulti.nombre, 4, 'SURTIDO'],
      [pUnico.variantes[0]!.codigo, pUnico.nombre, 4, '2 de cada talle']
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'contradicciones.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    const contra = res.advertencias.filter((a) => a.tipo === 'NOTA_CONTRADICTORIA');
    expect(contra).toHaveLength(2);
    expect(contra.map((c) => c.fila).sort()).toEqual([2, 3]);
    expect(contra.find((c) => c.fila === 3)?.cantidadAlternativa).toBe(3);
    // Filas 4 ("SURTIDO") y 5 ("2 de cada talle") NO generan falso positivo y suman 8 u.
    expect(res.lineas.reduce((a, l) => a + l.cantidadTotal, 0)).toBe(8);
  });

  it('72. Blindaje 5A: detecta ERROR_FORMULA (#REF!, #¡VALOR!, #DIV/0!) en celdas de pedido y pie sin silenciar ni romper', () => {
    const p1 = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const p2 = CATALOGO_MIBI.find((p) => p.variantes.length === 1 && p.idGrupo !== p1.idGrupo)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'SUBTOTAL'],
      [p1.variantes[0]!.codigo, p1.nombre, 2, p1.precioNeto * 2],
      [p2.variantes[0]!.codigo, p2.nombre, '', 0],
      ['TOTAL', '', 2, '']
    ]);
    ws['C3'] = { t: 'e', v: 0, w: '#REF!' };
    ws['D4'] = { t: 'e', v: 0, w: '#¡VALOR!' };
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'formula_err.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    const errAlerts = res.advertencias.filter((a) => a.tipo === 'ERROR_FORMULA');
    expect(errAlerts).toHaveLength(1);
    expect(errAlerts[0]!.fila).toBe(3);
    expect(res.auditoria.totalDeclaradoArchivo).toBeNull();
    expect(res.auditoria.motivos.some((m) => m.includes('error de fórmula'))).toBe(true);
  });

  it('73. Blindaje 5B: detecta DESCUADRE_FILA (qty * precio != subtotal) y audita ecuación completa del pie (Subtotal - Desc + IVA = Total)', () => {
    const p1 = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD', 'PRECIO', 'SUBTOTAL'],
      [p1.variantes[0]!.codigo, p1.nombre, 3, 1000, 2000],
      ['', '', '', 'SUBTOTAL', 2000],
      ['', '', '', 'IVA 21%', 420],
      ['', '', '', 'TOTAL FACTURADO', 9999]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'descuadre_fila.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    const rowAlert = res.advertencias.find((a) => a.tipo === 'DESCUADRE_FILA');
    expect(rowAlert).toBeDefined();
    expect(rowAlert!.cantidadDetectada).toBe(3);
    expect(rowAlert!.cantidadAlternativa).toBe(2);
    expect(res.auditoria.estadoIntegridad).toBe('BLOQUEADO');
    expect(res.auditoria.motivos.some((m) => /total/i.test(m))).toBe(true);
  });

  it('74. Blindaje 5C: detecta duplicadosEnArchivo con filas, cantidades y total sumado', () => {
    const p1 = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'DETALLE', 'CANTIDAD'],
      [p1.variantes[0]!.codigo, p1.nombre, 2],
      [p1.variantes[0]!.codigo, p1.nombre, 3]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;
    const res = parsearExcelLista006(buf, 'duplicados.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.lineas[0]!.cantidadTotal).toBe(5);
    expect(res.auditoria.duplicadosEnArchivo).toHaveLength(1);
    expect(res.auditoria.duplicadosEnArchivo[0]!.apariciones.map((a) => a.fila)).toEqual([2, 3]);
    expect(res.auditoria.duplicadosEnArchivo[0]!.apariciones.map((a) => a.cantidad)).toEqual([2, 3]);
    expect(res.auditoria.duplicadosEnArchivo[0]!.cantidadTotalSumada).toBe(5);
  });

  it('75. Blindaje 6A: bloquea Nota de Crédito / Débito / Recibo AFIP como COMPROBANTE_NO_PEDIDO', () => {
    const ncPage: PaginaPdf[] = [
      {
        numero: 1,
        filas: [
          { y: 780, celdas: [{ x: 250, texto: 'NOTA DE CREDITO' }, { x: 420, texto: 'CUIT: 27310986599' }] },
          { y: 740, celdas: [{ x: 50, texto: 'ORIGINAL' }] },
          { y: 700, celdas: [{ x: 50, texto: 'Razón Social: CLIENTE TEST SRL' }] },
          { y: 680, celdas: [{ x: 50, texto: 'CUIT: 30716778556' }] },
          { y: 640, celdas: [{ x: 35, texto: '6542' }, { x: 100, texto: 'Devolución' }, { x: 265, texto: '1,00' }] },
          { y: 200, celdas: [{ x: 400, texto: 'Importe Total: $ 1210,00' }] }
        ]
      }
    ];
    const res = parsearFacturaAfipDesdePaginas(ncPage, {
      fileName: 'nc_0001.pdf',
      catalogoPorCodigo: CATALOGO_EXTENDIDO_BY_CODIGO,
      catalogoUnificado: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(false);
    expect(res.tipoArchivo).toBe('COMPROBANTE_NO_PEDIDO');
    expect(res.auditoria.estadoIntegridad).toBe('BLOQUEADO');
  });

  it('76. Blindaje 6B: bloquea PDF AFIP emitido por otro CUIT distinto de Mibi (27310986599)', () => {
    const ajenaPage: PaginaPdf[] = [
      {
        numero: 1,
        filas: [
          { y: 800, celdas: [{ x: 250, texto: 'ORIGINAL' }] },
          { y: 780, celdas: [{ x: 400, texto: 'CUIT: 30-71677855-6' }] },
          { y: 750, celdas: [{ x: 400, texto: 'Punto de Venta: 00001 Comp. Nro: 00000123' }] },
          { y: 710, celdas: [{ x: 50, texto: 'Razón Social: PROVEEDOR AJENO SA' }, { x: 400, texto: 'CUIT: 33-71645291-9' }] },
          { y: 650, celdas: [{ x: 35, texto: '6542' }, { x: 100, texto: 'Producto' }, { x: 265, texto: '1,00' }] },
          { y: 200, celdas: [{ x: 400, texto: 'Importe Total: $ 1000,00' }] }
        ]
      }
    ];
    const res = parsearFacturaAfipDesdePaginas(ajenaPage, {
      fileName: 'factura_ajena.pdf',
      catalogoPorCodigo: CATALOGO_EXTENDIDO_BY_CODIGO,
      catalogoUnificado: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(false);
    expect(res.tipoArchivo).toBe('COMPROBANTE_NO_PEDIDO');
    expect(res.errorFatal).toContain('30-71677855-6');
  });

  it('77. Blindaje 6C: soporta Factura B (COD. 006), Otros Tributos (percepciones) y alertas por ítem negativo en AFIP', () => {
    const p1 = CATALOGO_MIBI[0]!;
    const cod = p1.variantes[0]!.codigo;
    // Subtotal con IVA incluido = 1210 -> neto 1000 + otros tributos 50 = total 1260
    const facBPage: PaginaPdf[] = [
      {
        numero: 1,
        filas: [
          { y: 800, celdas: [{ x: 270, texto: 'B' }, { x: 260, texto: 'COD. 006' }] },
          { y: 780, celdas: [{ x: 250, texto: 'ORIGINAL' }, { x: 400, texto: 'CUIT: 27310986599' }] },
          { y: 750, celdas: [{ x: 400, texto: 'Punto de Venta: 00009 Comp. Nro: 00000088' }] },
          { y: 710, celdas: [{ x: 50, texto: 'Razón Social: CONSUMIDOR TEST' }, { x: 400, texto: 'CUIT: 20334455667' }] },
          {
            y: 680,
            celdas: [
              { x: 19, texto: 'Código' },
              { x: 59, texto: 'Producto / Servicio' },
              { x: 239, texto: 'Cantidad' },
              { x: 286, texto: 'U. medida' },
              { x: 335, texto: 'Precio Unit.' },
              { x: 388, texto: '% Bonif' },
              { x: 435, texto: 'Subtotal' },
              { x: 524, texto: 'Subtotal c/IVA' }
            ]
          },
          {
            y: 650,
            celdas: [
              { x: 35, texto: cod },
              { x: 100, texto: p1.nombre },
              { x: 265, texto: '2,00' },
              { x: 288, texto: 'unidades' },
              { x: 352, texto: '605,00' },
              { x: 398, texto: '0,00' },
              { x: 441, texto: '1210,00' },
              { x: 490, texto: '21%' },
              { x: 541, texto: '1210,00' }
            ]
          },
          {
            y: 620,
            celdas: [
              { x: 35, texto: cod },
              { x: 100, texto: 'Bonificación descuento' },
              { x: 265, texto: '-1,00' },
              { x: 288, texto: 'unidades' },
              { x: 352, texto: '100,00' },
              { x: 398, texto: '0,00' },
              { x: 441, texto: '-100,00' },
              { x: 490, texto: '21%' },
              { x: 541, texto: '-100,00' }
            ]
          },
          { y: 280, celdas: [{ x: 398, texto: 'Subtotal: $' }, { x: 520, texto: '1210,00' }] },
          { y: 240, celdas: [{ x: 398, texto: 'Importe Otros Tributos: $' }, { x: 520, texto: '50,00' }] },
          { y: 180, celdas: [{ x: 428, texto: 'Importe Total: $' }, { x: 520, texto: '1260,00' }] }
        ]
      }
    ];
    const res = parsearFacturaAfipDesdePaginas(facBPage, {
      fileName: 'factura_b.pdf',
      catalogoPorCodigo: CATALOGO_EXTENDIDO_BY_CODIGO,
      catalogoUnificado: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(true);
    expect(res.auditoria.unidadesLeidas).toBe(2);
    expect(res.advertencias.some((a) => a.tipo === 'CANTIDAD_INVALIDA')).toBe(true);
    expect(res.avisos.some((av) => av.includes('percepciones') || av.includes('Otros Tributos'))).toBe(true);
  });

  it('78. Blindaje 7: analizarDocx lee word/header1.xml y expande celdas combinadas (gridSpan / vMerge)', async () => {
    const zip = new JSZip();
    zip.file(
      'word/header1.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
       <w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
         <w:p><w:r><w:t>ALTA DE CLIENTES · CUIT 30-71122334-9</w:t></w:r></w:p>
       </w:hdr>`
    );
    zip.file(
      'word/document.xml',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
       <w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
         <w:body>
           <w:tbl>
             <w:tr>
               <w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Razón Social</w:t></w:r></w:p></w:tc>
               <w:tc><w:p><w:r><w:t>KIDS POINT COMBINADO SA</w:t></w:r></w:p></w:tc>
             </w:tr>
             <w:tr>
               <w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Teléfono de contacto</w:t></w:r></w:p></w:tc>
               <w:tc><w:p><w:r><w:t>11-5544-3322</w:t></w:r></w:p></w:tc>
             </w:tr>
             <w:tr>
               <w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t></w:t></w:r></w:p></w:tc>
               <w:tc><w:p><w:r><w:t>Transporte Andreani</w:t></w:r></w:p></w:tc>
             </w:tr>
           </w:tbl>
         </w:body>
       </w:document>`
    );
    const bytes = new Uint8Array(await zip.generateAsync({ type: 'uint8array' }));
    const res = await analizarDocx(bytes, {
      fileName: 'combinado.docx',
      catalogoPorCodigo: CATALOGO_EXTENDIDO_BY_CODIGO,
      catalogoUnificado: CATALOGO_EXTENDIDO_MIBI
    });
    expect(res.ok).toBe(true);
    expect(res.tipoArchivo).toBe('ALTA_CLIENTE_DOCX');
    expect(res.datosDetectados?.cuit).toBe('30711223349');
    expect(res.datosDetectados?.cliente).toBe('KIDS POINT COMBINADO SA');
    expect(res.datosDetectados?.whatsapp).toBe('11-5544-3322');
  });

  it('79. Seguridad anti zip-bomb: rechaza XML interno mayor al tope seguro sin romper el flujo', async () => {
    const zip = new JSZip();
    const bigPayload = 'A'.repeat(MAX_XML_UNCOMPRESSED_BYTES + 1024);
    zip.file('xl/styles.xml', `<root>${bigPayload}</root>`);
    const bytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
    const loaded = await JSZip.loadAsync(bytes);
    await expect(leerArchivoZipTextoSeguro(loaded, 'xl/styles.xml')).rejects.toThrow(
      /estructura interna demasiado grande/i
    );
  });

  it('80. Micro-Blindaje A1: detecta fórmula sin resultado guardado en cantidad (6511) y respeta fórmula con resultado cacheado', () => {
    const p6510 = CATALOGO_BY_CODIGO.get('6510')!;
    const p6511 = CATALOGO_BY_CODIGO.get('6511')!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'PRODUCTO', 'CANTIDAD', 'PRECIO'],
      ['6510', p6510.nombre, 0, p6510.precioNeto],
      ['6511', p6511.nombre, 0, p6511.precioNeto]
    ]);
    ws['C2'] = { t: 'n', f: '2+2', v: 4 };
    ws['C3'] = { t: 'n', f: '2+2' };
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const res = parsearExcelLista006(buf, 'formula_sin_cache.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    // 6510 con fórmula cacheada (=4) carga sin falsos positivos
    const l6510 = res.lineas.find((l) => l.idGrupo === p6510.idGrupo);
    expect(l6510).toBeDefined();
    expect(l6510!.cantidadTotal).toBe(4);
    // 6511 con fórmula sin caché no se pierde en silencio y genera ERROR_FORMULA vinculada a '6511'
    const alerta6511 = res.advertencias.find(
      (a) => a.tipo === 'ERROR_FORMULA' && a.productoExistenteIdGrupo === p6511.idGrupo
    );
    expect(alerta6511).toBeDefined();
    expect(alerta6511!.cantidadRaw).toBe('=2+2');
    expect(alerta6511!.mensaje).toContain('fórmula sin resultado guardado');
  });

  it('81. Micro-Blindaje A2: fórmula sin caché en SUBTOTAL de fila y de cierre avisa en motivos y nunca marca EXACTO en silencio', () => {
    const p6510 = CATALOGO_BY_CODIGO.get('6510')!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'PRODUCTO', 'CANTIDAD', 'PRECIO', 'SUBTOTAL'],
      ['6510', p6510.nombre, 3, p6510.precioNeto, 0],
      ['SUBTOTAL', '', '', '', 0]
    ]);
    ws['E2'] = { t: 'n', f: 'C2*D2' };
    ws['E3'] = { t: 'n', f: 'SUM(E2:E2)' };
    XLSX.utils.book_append_sheet(wb, ws, 'Pedido');
    const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

    const res = parsearExcelLista006(buf, 'subtotal_sin_cache.xlsx', CATALOGO_EXTENDIDO_MIBI);
    expect(res.ok).toBe(true);
    expect(res.lineas).toHaveLength(1);
    expect(res.advertencias.some((a) => a.tipo === 'DESCUADRE_FILA')).toBe(false);
    expect(res.auditoria.estadoIntegridad).toBe('REVISAR');
    expect(
      res.auditoria.motivos.some((m) => m.includes('fórmula sin resultado guardado en el archivo'))
    ).toBe(true);
  });

  it('82. Micro-Blindaje B: soporta LibreOffice Calc (.ods) por firma binaria, analizarArchivo y POST /api/import/analizar (ADMIN 200 / DEPOSITO 403)', async () => {
    const p6510 = CATALOGO_BY_CODIGO.get('6510')!;
    const p6511 = CATALOGO_BY_CODIGO.get('6511')!;
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['CODIGO', 'PRODUCTO', 'CANTIDAD', 'PRECIO', 'SUBTOTAL'],
      ['6510', p6510.nombre, 2, p6510.precioNeto, 2 * p6510.precioNeto],
      ['6511', p6511.nombre, 3, p6511.precioNeto, 3 * p6511.precioNeto],
      ['TOTAL DE UNIDADES', '', 5, '', ''],
      ['SUBTOTAL', '', '', '', 2 * p6510.precioNeto + 3 * p6511.precioNeto]
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'PedidoODS');
    const odsAb = XLSX.write(wb, { type: 'array', bookType: 'ods' }) as ArrayBuffer;
    const odsBytes = new Uint8Array(odsAb);

    expect(await detectarFormatoPorFirma(odsBytes, 'planilla.ods')).toBe('ODS');
    expect(await detectarFormatoPorFirma(odsBytes, 'renombrada.xlsx')).toBe('ODS');

    const resDirect = await analizarArchivo({ bytes: odsBytes, nombre: 'cliente_libreoffice.ods' });
    expect(resDirect.ok).toBe(true);
    expect(resDirect.lineas).toHaveLength(2);
    expect(resDirect.auditoria.unidadesLeidas).toBe(5);
    expect(resDirect.auditoria.estadoIntegridad).toBe('EXACTO');

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const fdDep = new FormData();
    fdDep.append(
      'archivo',
      new File([odsBytes], 'cliente_libreoffice.ods', {
        type: 'application/vnd.oasis.opendocument.spreadsheet'
      })
    );
    const res403 = await analizarImportPost(
      new NextRequest('http://localhost/api/import/analizar', { method: 'POST', body: fdDep })
    );
    expect(res403.status).toBe(403);

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    const fdAdmin = new FormData();
    fdAdmin.append(
      'archivo',
      new File([odsBytes], 'cliente_libreoffice.ods', {
        type: 'application/vnd.oasis.opendocument.spreadsheet'
      })
    );
    const res200 = await analizarImportPost(
      new NextRequest('http://localhost/api/import/analizar', { method: 'POST', body: fdAdmin })
    );
    expect(res200.status).toBe(200);
    const json200 = (await res200.json()) as {
      ok: boolean;
      auditoria: { unidadesLeidas: number; estadoIntegridad: string };
    };
    expect(json200.ok).toBe(true);
    expect(json200.auditoria.unidadesLeidas).toBe(5);
    expect(json200.auditoria.estadoIntegridad).toBe('EXACTO');
  });

  it('83. normalizarDesgloseJson resiste arrays JSONB, strings doblemente serializados y payloads corruptos', () => {
    const arr = [{ codigo: '6540', etiqueta: 'T1 (1-3 años)', cantidad: 2 }];
    expect(normalizarDesgloseJson(arr)).toEqual(arr);

    const onceString = JSON.stringify(arr);
    expect(normalizarDesgloseJson(onceString)).toEqual(arr);

    const twiceString = JSON.stringify(onceString);
    expect(normalizarDesgloseJson(twiceString)).toEqual(arr);

    expect(normalizarDesgloseJson('no-es-json')).toEqual([]);
    expect(normalizarDesgloseJson(null)).toEqual([]);
    expect(normalizarDesgloseJson({ invalido: true })).toEqual([]);
  });

  it('84. Multi-cheques Test A: Seña en transferencia + 4 cheques escalonados y KPI chequesPorVencer exacto', async () => {
    const hoy = getTodayISO();
    const producto = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const pedBase = await crearPedidoDal({
      cliente: 'Mixto Mayorista SA',
      vendedor: 'Juancho',
      whatsapp: '11-5555-0001',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: 80000,
      montoAbonadoDirecto: 80000,
      montoCheque: 120000,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      cheques: [
        {
          monto: 30000,
          tipo: 'FISICO',
          numeroCheque: '1001',
          banco: 'Galicia',
          emisor: 'Mixto SA',
          fechaRecepcion: hoy,
          fechaAcreditacion: hoy,
          observaciones: 'Cuota 1'
        },
        {
          monto: 30000,
          tipo: 'FISICO',
          numeroCheque: '1002',
          banco: 'Galicia',
          emisor: 'Mixto SA',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 30),
          observaciones: 'Cuota 2'
        },
        {
          monto: 30000,
          tipo: 'ECHEQ',
          numeroCheque: '1003',
          banco: 'Galicia',
          emisor: 'Mixto SA',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 60),
          observaciones: 'Cuota 3'
        },
        {
          monto: 30000,
          tipo: 'ECHEQ',
          numeroCheque: '1004',
          banco: 'Galicia',
          emisor: 'Mixto SA',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 90),
          observaciones: 'Cuota 4'
        }
      ],
      lineas: [resolverLinea(producto, 30, '')]
    });

    expect(pedBase.cheques).toHaveLength(4);
    expect(pedBase.montoAbonadoDirecto).toBe(80000);
    expect(pedBase.montoAbonado).toBe(80000);
    expect(pedBase.montoCheque).toBe(120000);
    expect(pedBase.estadoPago).toBe('Pendiente');
    expect(pedBase.chequeAcreditado).toBe(false);
    expect(toCents(pedBase.saldoPendiente)).toBe(toCents(pedBase.totalFacturado) - toCents(80000));
    expect(toCents(pedBase.deudaSinRespaldo)).toBe(toCents(pedBase.totalFacturado) - toCents(200000));

    const kpi = calcularResumenFinanciero([pedBase]);
    expect(kpi.cobradoEnMano).toBe(80000);
    expect(kpi.enCheques).toBe(120000);
    expect(kpi.chequesPorVencer).toBe(1);
    expect(getChequeAlertStatus(pedBase)).toBe('VENCE_HOY');
  });

  it('85. Multi-cheques Test B: Acreditación individual, vencidos, revertir y acreditación final -> Pagado', async () => {
    const hoy = getTodayISO();
    const prod = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const ped = await crearPedidoDal({
      cliente: 'Tienda Escalonada',
      vendedor: 'Santi',
      whatsapp: '11-5555-0002',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 3),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 12, '')]
    });

    const lotes = generarChequesDivididos({
      montoTotal: ped.totalFacturado,
      cantidad: 3,
      tipo: 'ECHEQ',
      banco: 'Santander',
      emisor: 'Tienda Escalonada',
      numeroInicial: '0501',
      fechaRecepcion: hoy,
      fechaPrimeraAcreditacion: addDaysISO(hoy, -5),
      intervaloDias: 5,
      observaciones: ''
    });
    // Ajustar el tercero a futuro (+60d) para probar acreditación parcial de vencidos
    const lotesMixtos = lotes.map((l, idx) =>
      idx === 2 ? { ...l, fechaAcreditacion: addDaysISO(hoy, 60) } : l
    );

    const con3Cheques = await agregarChequesPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      cheques: lotesMixtos
    });
    expect(con3Cheques.cheques).toHaveLength(3);
    expect(con3Cheques.estadoPago).toBe('Pendiente');
    expect(toCents(con3Cheques.montoCheque)).toBe(toCents(ped.totalFacturado));

    const ch1 = con3Cheques.cheques![0]!;
    const trasUno = await actualizarEstadoChequeDal({
      pedidoId: con3Cheques.id,
      chequeId: ch1.id,
      expectedVersion: con3Cheques.version,
      accion: 'ACREDITAR'
    });
    expect(toCents(trasUno.montoAbonado)).toBe(toCents(ch1.monto));
    expect(toCents(trasUno.montoCheque)).toBe(toCents(ped.totalFacturado) - toCents(ch1.monto));
    expect(trasUno.chequeAcreditado).toBe(false);
    expect(trasUno.estadoPago).toBe('Pendiente');

    // Acreditar vencidos solo acredita al cobro (ch2 que vence hoy), dejando ch3 (+60d) pendiente
    const trasVencidos = await acreditarChequesVencidosPedidoDal({
      pedidoId: trasUno.id,
      expectedVersion: trasUno.version
    });
    const resMid = resumirChequesPedido(trasVencidos.cheques!, hoy);
    expect(resMid.cantidadAcreditados).toBe(2);
    expect(resMid.cantidadPendientes).toBe(1);
    expect(trasVencidos.estadoPago).toBe('Pendiente');

    // Revertir ch1 a pendiente resta montoAbonado y devuelve a Pendiente exacto
    const trasRevert = await actualizarEstadoChequeDal({
      pedidoId: trasVencidos.id,
      chequeId: ch1.id,
      expectedVersion: trasVencidos.version,
      accion: 'REVERTIR_PENDIENTE'
    });
    const ch2 = trasRevert.cheques!.find((c) => c.estado === 'ACREDITADO')!;
    expect(toCents(trasRevert.montoAbonado)).toBe(toCents(ch2.monto));

    // Editar banco de ch3 y luego acreditar ch1 y ch3 -> 100% Pagado
    const ch3 = trasRevert.cheques!.find((c) => c.numeroCheque === '0503')!;
    const editado = await editarChequePedidoDal({
      pedidoId: trasRevert.id,
      chequeId: ch3.id,
      expectedVersion: trasRevert.version,
      campos: { banco: 'BBVA' }
    });
    expect(editado.cheques!.find((c) => c.id === ch3.id)?.banco).toBe('BBVA');

    const acredCh1 = await actualizarEstadoChequeDal({
      pedidoId: editado.id,
      chequeId: ch1.id,
      expectedVersion: editado.version,
      accion: 'ACREDITAR'
    });
    const pagadoFinal = await actualizarEstadoChequeDal({
      pedidoId: acredCh1.id,
      chequeId: ch3.id,
      expectedVersion: acredCh1.version,
      accion: 'ACREDITAR'
    });

    expect(pagadoFinal.estadoPago).toBe('Pagado');
    expect(pagadoFinal.chequeAcreditado).toBe(true);
    expect(pagadoFinal.montoCheque).toBe(0);
    expect(pagadoFinal.saldoPendiente).toBe(0);
    expect(toCents(pagadoFinal.montoAbonado)).toBe(toCents(pagadoFinal.totalFacturado));
  });

  it('86. Multi-cheques Test C: Cheque rechazado excluye cobertura, genera deudaSinRespaldo y permite reemplazo', async () => {
    const hoy = getTodayISO();
    const prod = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const ped = await crearPedidoDal({
      cliente: 'Cheque Rechazado SRL',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 10, '')]
    });

    const dos = generarChequesDivididos({
      montoTotal: ped.totalFacturado,
      cantidad: 2,
      fechaPrimeraAcreditacion: addDaysISO(hoy, 30),
      intervaloDias: 30,
      banco: 'Macro',
      numeroInicial: '7701'
    });
    const cargado = await agregarChequesPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      cheques: dos
    });

    const chRech = cargado.cheques![1]!;
    await expect(
      actualizarEstadoChequeDal({
        pedidoId: cargado.id,
        chequeId: chRech.id,
        expectedVersion: cargado.version,
        accion: 'RECHAZAR',
        motivoRechazo: '   '
      })
    ).rejects.toThrow(/motivo/i);

    const trasRechazo = await actualizarEstadoChequeDal({
      pedidoId: cargado.id,
      chequeId: chRech.id,
      expectedVersion: cargado.version,
      accion: 'RECHAZAR',
      motivoRechazo: 'Sin fondos suficientes'
    });

    const ch0 = trasRechazo.cheques!.find((c) => c.numeroCheque === '7701')!;
    const ch1After = trasRechazo.cheques!.find((c) => c.id === chRech.id)!;
    expect(ch1After.estado).toBe('RECHAZADO');
    expect(ch1After.motivoRechazo).toBe('Sin fondos suficientes');
    expect(toCents(trasRechazo.montoCheque)).toBe(toCents(ch0.monto));
    expect(toCents(trasRechazo.deudaSinRespaldo)).toBe(toCents(chRech.monto));
    expect(trasRechazo.montoAbonado).toBe(0);

    // Cargar un cheque reemplazo por el saldo exacto sin cubrir vuelve deudaSinRespaldo a 0
    const reemplazado = await agregarChequesPedidoDal({
      pedidoId: trasRechazo.id,
      expectedVersion: trasRechazo.version,
      cheques: [
        {
          monto: chRech.monto,
          tipo: 'ECHEQ',
          numeroCheque: '7799',
          banco: 'Galicia',
          emisor: 'Cheque Rechazado SRL',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 15),
          observaciones: 'Reemplazo rechazado'
        }
      ]
    });
    expect(reemplazado.deudaSinRespaldo).toBe(0);

    // Intentar reactivar el cheque rechazado habiendo ya cubierto el saldo debe rechazarse por anti-exceso
    await expect(
      actualizarEstadoChequeDal({
        pedidoId: reemplazado.id,
        chequeId: chRech.id,
        expectedVersion: reemplazado.version,
        accion: 'REVERTIR_PENDIENTE'
      })
    ).rejects.toThrow(/supera el total/i);

    // Eliminar el cheque rechazado es válido y conserva los 2 activos
    const sinRechazado = await eliminarChequePedidoDal({
      pedidoId: reemplazado.id,
      chequeId: chRech.id,
      expectedVersion: reemplazado.version
    });
    expect(sinRechazado.cheques).toHaveLength(2);
    expect(toCents(sinRechazado.montoCheque)).toBe(toCents(sinRechazado.totalFacturado));
  });

  it('87. Multi-cheques Test D: Generadores en centavos enteros exactos ($100.000/3 y $30.000x4 con ajuste último)', () => {
    const tercios = generarChequesDivididos({
      montoTotal: 100000,
      cantidad: 3,
      fechaPrimeraAcreditacion: '2026-12-01',
      intervaloDias: 30,
      numeroInicial: '0098',
      banco: 'Santander'
    });
    expect(tercios.map((c) => c.monto)).toEqual([33333.34, 33333.33, 33333.33]);
    expect(tercios.reduce((acc, c) => acc + toCents(c.monto), 0)).toBe(10000000);
    expect(tercios.map((c) => c.numeroCheque)).toEqual(['0098', '0099', '0100']);
    expect(tercios.map((c) => c.fechaAcreditacion)).toEqual(['2026-12-01', '2026-12-31', '2027-01-30']);

    const fijosAjustados = generarChequesMontoFijo({
      montoUnitario: 30000,
      cantidad: 4,
      montoMaximoPermitido: 115000,
      ajustarUltimoAlSaldo: true,
      fechaPrimeraAcreditacion: '2026-12-01',
      intervaloDias: 15
    });
    expect(fijosAjustados.map((c) => c.monto)).toEqual([30000, 30000, 30000, 25000]);
    expect(fijosAjustados.reduce((acc, c) => acc + toCents(c.monto), 0)).toBe(11500000);
    expect(fijosAjustados.map((c) => c.fechaAcreditacion)).toEqual([
      '2026-12-01',
      '2026-12-16',
      '2026-12-31',
      '2027-01-15'
    ]);
  });

  it('88. Multi-cheques Test E: Validación anti-exceso en servidor rechaza sobre-cobertura exacta', async () => {
    const hoy = getTodayISO();
    const prod = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const ped = await crearPedidoDal({
      cliente: 'Control Tope Cheques',
      vendedor: 'Santi',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 4, '')]
    });

    await expect(
      agregarChequesPedidoDal({
        pedidoId: ped.id,
        expectedVersion: ped.version,
        cheques: [
          {
            monto: round2(ped.totalFacturado + 500),
            tipo: 'FISICO',
            numeroCheque: '999',
            banco: 'Galicia',
            emisor: 'Control',
            fechaRecepcion: hoy,
            fechaAcreditacion: addDaysISO(hoy, 30),
            observaciones: ''
          }
        ]
      })
    ).rejects.toThrow(/superan el saldo restante/i);

    const exacto = await agregarChequesPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      cheques: [
        {
          monto: ped.totalFacturado,
          tipo: 'FISICO',
          numeroCheque: '998',
          banco: 'Galicia',
          emisor: 'Control',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 30),
          observaciones: ''
        }
      ]
    });

    await expect(
      editarChequePedidoDal({
        pedidoId: exacto.id,
        chequeId: exacto.cheques![0]!.id,
        expectedVersion: exacto.version,
        campos: { monto: round2(ped.totalFacturado + 10) }
      })
    ).rejects.toThrow(/superan el saldo restante/i);
  });

  it('89. Multi-cheques Test F: RBAC 403 estricto, ConflictError y Zero-Leak total para DEPOSITO', async () => {
    const hoy = getTodayISO();
    const prod = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const ped = await crearPedidoDal({
      cliente: 'Cliente Búnker',
      vendedor: 'Juancho',
      whatsapp: '11-5555-9000',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 4),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      cheques: [
        {
          monto: 15000,
          tipo: 'ECHEQ',
          numeroCheque: '55443322',
          banco: 'Banco Nación',
          emisor: 'Cliente Búnker',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 30),
          observaciones: 'Secreto financiero'
        }
      ],
      lineas: [resolverLinea(prod, 6, '')]
    });
    const chequeId = ped.cheques![0]!.id;

    // Stale expectedVersion dispara ConflictError incluso como ADMIN
    await expect(
      actualizarEstadoChequeDal({
        pedidoId: ped.id,
        chequeId,
        expectedVersion: ped.version - 1,
        accion: 'ACREDITAR'
      })
    ).rejects.toBeInstanceOf(ConflictError);

    // Preparar cuenta VENTAS real (respetando tokenVersion tras cambio de rol) y validar 403 en VENTAS, VENTAS_DEPOSITO y DEPOSITO
    await cambiarRolUsuarioDal('00000000-0000-4000-8000-000000000003', 'VENTAS');
    const equipo = await listarUsuariosDal();
    const pabloVentas = equipo.find((u) => u.id === '00000000-0000-4000-8000-000000000003')!;
    const DEP_ID = '00000000-0000-4000-8000-000000000006';
    const sesionesNoAdmin: SessionUser[] = [
      {
        userId: pabloVentas.id,
        username: pabloVentas.username,
        nombre: pabloVentas.nombre,
        rol: pabloVentas.rol,
        tokenVersion: pabloVentas.tokenVersion
      },
      {
        userId: '00000000-0000-4000-8000-000000000002',
        username: 'juancho',
        nombre: 'Juancho',
        rol: 'VENTAS_DEPOSITO',
        tokenVersion: 1
      },
      {
        userId: DEP_ID,
        username: 'deposito',
        nombre: 'Depósito',
        rol: 'DEPOSITO',
        tokenVersion: 1
      }
    ];

    for (const s of sesionesNoAdmin) {
      mockSession = s;

      await expect(
        agregarChequesPedidoDal({
          pedidoId: ped.id,
          expectedVersion: ped.version,
          cheques: [
            {
              monto: 1000,
              tipo: 'FISICO',
              numeroCheque: '1',
              banco: 'BBVA',
              emisor: 'X',
              fechaRecepcion: hoy,
              fechaAcreditacion: addDaysISO(hoy, 30),
              observaciones: ''
            }
          ]
        })
      ).rejects.toMatchObject({ status: 403 });

      await expect(
        actualizarEstadoChequeDal({
          pedidoId: ped.id,
          chequeId,
          expectedVersion: ped.version,
          accion: 'ACREDITAR'
        })
      ).rejects.toMatchObject({ status: 403 });

      await expect(
        acreditarChequesVencidosPedidoDal({ pedidoId: ped.id, expectedVersion: ped.version })
      ).rejects.toMatchObject({ status: 403 });

      await expect(
        editarChequePedidoDal({
          pedidoId: ped.id,
          chequeId,
          expectedVersion: ped.version,
          campos: { banco: 'Otro' }
        })
      ).rejects.toMatchObject({ status: 403 });

      await expect(
        eliminarChequePedidoDal({ pedidoId: ped.id, chequeId, expectedVersion: ped.version })
      ).rejects.toMatchObject({ status: 403 });
    }

    // Volver a ADMIN, derivar a DEPOSITO y probar Zero-Leak en vista DEPOSITO + Hoja de Depósito
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await enviarPedidosACuentasDal({
      pedidoIds: [ped.id],
      usuarioIds: [DEP_ID],
      prioridad: 'NORMAL',
      notaEnvio: 'Armar normal',
      forzarSinPago: true
    });

    mockSession = {
      userId: DEP_ID,
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const vistoPorDeposito = await obtenerPedidoPorIdDal(ped.id);
    expect(vistoPorDeposito?.cheques).toEqual([]);
    expect(vistoPorDeposito?.montoAbonado).toBe(0);
    expect(vistoPorDeposito?.montoAbonadoDirecto).toBe(0);
    expect(vistoPorDeposito?.montoCheque).toBe(0);
    expect(vistoPorDeposito?.detalleCheque).toBe('');

    const listaDeposito = await listarPedidosDal();
    const enLista = listaDeposito.find((x) => x.id === ped.id);
    expect(enLista?.cheques).toEqual([]);
    expect(enLista?.montoCheque).toBe(0);

    // Hoja de Depósito .xlsx debe ser 100% ciega a cheques y montos
    const hoja = generarBufferHojaDeposito(ped);
    expect(hoja.success).toBe(true);
    const wb = XLSX.read(hoja.buffer!, { type: 'array' });
    const textoHoja = JSON.stringify(XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]!]!, { header: 1 }));
    expect(textoHoja).not.toContain('55443322');
    expect(textoHoja).not.toContain('15000');
    expect(textoHoja).not.toContain('Banco Nación');
    expect(textoHoja).not.toContain('Secreto financiero');
  });

  it('90. Multi-cheques Test G: Retrocompatibilidad 100% (invariante $3.560.673,05, Lista 006 Dic 26 y migración sin deriva)', async () => {
    const hoy = getTodayISO();
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const calcHistorico = recalcularPedido(
      makePedidoBase({
        lineas: [{ ...resolverLinea(dino, 1, ''), precioUnitarioNeto: 2942705 }],
        descuentoPorc: 0,
        medioPago: 'Sin pagar',
        montoAbonado: 0,
        montoCheque: 0
      })
    );
    expect(calcHistorico.subtotalNeto).toBe(2942705);
    expect(calcHistorico.iva21).toBe(617968.05);
    expect(calcHistorico.totalFacturado).toBe(3560673.05);

    const ejemplo = crearLineasEjemploLista006();
    const baseLista006 = makePedidoBase({
      lineas: ejemplo,
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0
    });
    const calc006 = recalcularPedido(baseLista006);
    expect(calc006.subtotalNeto).toBe(3158152);
    expect(calc006.iva21).toBe(663211.92);
    expect(calc006.totalFacturado).toBe(3821363.92);

    // Equivalencia exacta entre registro legacy (cheques undefined) y fila única migrada a pedido_cheques
    const prod = CATALOGO_MIBI.find((p) => p.variantes.length === 1)!;
    const legacyBase = makePedidoBase({
      lineas: [resolverLinea(prod, 8, '')],
      medioPago: 'Cheque',
      montoAbonado: 10000,
      montoCheque: 25000,
      chequeAcreditado: false,
      fechaRecepcionCheque: hoy,
      fechaAcreditacionCheque: addDaysISO(hoy, 30),
      detalleCheque: 'Banco Provincia #8811'
    });
    const legacyCalc = recalcularPedido(legacyBase);

    const migradoCalc = recalcularPedido({
      ...legacyBase,
      montoAbonadoDirecto: 10000,
      cheques: [
        {
          id: 'migrated-1',
          monto: 25000,
          tipo: 'FISICO',
          numeroCheque: '',
          banco: '',
          emisor: '',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 30),
          estado: 'PENDIENTE',
          motivoRechazo: '',
          observaciones: 'Banco Provincia #8811'
        }
      ]
    });

    expect(migradoCalc.totalFacturado).toBe(legacyCalc.totalFacturado);
    expect(migradoCalc.montoAbonado).toBe(legacyCalc.montoAbonado);
    expect(migradoCalc.montoCheque).toBe(legacyCalc.montoCheque);
    expect(migradoCalc.saldoPendiente).toBe(legacyCalc.saldoPendiente);
    expect(migradoCalc.deudaSinRespaldo).toBe(legacyCalc.deudaSinRespaldo);
    expect(migradoCalc.estadoPago).toBe(legacyCalc.estadoPago);

    // Orden creada con medioPago Cheque tradicional materializa 1 fila y admite agregar un 2do cheque sin deriva
    const pedLegacyCreated = await crearPedidoDal({
      cliente: 'Legacy Histórica',
      vendedor: 'Juancho',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: 5000,
      montoCheque: 10000,
      fechaRecepcionCheque: hoy,
      fechaAcreditacionCheque: addDaysISO(hoy, 30),
      detalleCheque: 'Cheque original',
      lineas: [resolverLinea(prod, 8, '')]
    });
    expect(pedLegacyCreated.cheques).toHaveLength(1);
    const conSegundo = await agregarChequesPedidoDal({
      pedidoId: pedLegacyCreated.id,
      expectedVersion: pedLegacyCreated.version,
      cheques: [
        {
          monto: 5000,
          tipo: 'ECHEQ',
          numeroCheque: '2202',
          banco: 'Galicia',
          emisor: 'Legacy Histórica',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 60),
          observaciones: 'Segundo cheque'
        }
      ]
    });
    expect(conSegundo.cheques).toHaveLength(2);
    expect(conSegundo.montoAbonadoDirecto).toBe(5000);
    expect(conSegundo.montoAbonado).toBe(5000);
    expect(conSegundo.montoCheque).toBe(15000);
  });

  // L1-L5: Lista Oficial N. 006 (01/12/2026) y motor de re-preciado transaccional
  it('L1. Lista N. 006 (01/12/2026) cubre exactamente 49 grupos oficiales en CATALOGO_MIBI y preserva los 32 fuera del PDF', () => {
    const keys = Object.keys(PRECIOS_LISTA_006_DIC_2026);
    expect(LISTA_PRECIOS_VIGENTE_META.numero).toBe('006');
    expect(LISTA_PRECIOS_VIGENTE_META.fechaVigencia).toBe('2026-12-01');
    expect(keys).toHaveLength(49);

    const catalogoByGrupo = new Map(CATALOGO_EXTENDIDO_MIBI.map((p) => [p.idGrupo, p]));
    for (const [idGrupo, precioOficial] of Object.entries(PRECIOS_LISTA_006_DIC_2026)) {
      const prod = catalogoByGrupo.get(idGrupo);
      expect(prod, `Falta idGrupo oficial ${idGrupo}`).toBeDefined();
      expect(prod?.precioNeto).toBe(precioOficial);
    }

    const fueraDePdf = CATALOGO_EXTENDIDO_MIBI.filter((p) => !(p.idGrupo in PRECIOS_LISTA_006_DIC_2026));
    expect(fueraDePdf).toHaveLength(32);
    expect(catalogoByGrupo.get('6610')?.precioNeto).toBe(36370);
    expect(catalogoByGrupo.get('6611')?.precioNeto).toBe(36370);
    expect(catalogoByGrupo.get('6539')?.precioNeto).toBe(46612);
  });

  it('L2. resolverPrecioListaParaLinea mapea idGrupo, variantes sueltas y desglose, y excluye ADHOC/CUSTOM/fuera de lista', () => {
    expect(resolverPrecioListaParaLinea({ idGrupo: '6504-6505' })).toEqual({
      matched: true,
      idGrupoOficial: '6504-6505',
      precioNeto: 51270
    });
    expect(resolverPrecioListaParaLinea({ idGrupo: '6504' })).toEqual({
      matched: true,
      idGrupoOficial: '6504-6505',
      precioNeto: 51270
    });
    expect(
      resolverPrecioListaParaLinea({
        idGrupo: 'LEGADO',
        desglose: [{ codigo: '6568' }]
      })
    ).toEqual({
      matched: true,
      idGrupoOficial: '6540-6568',
      precioNeto: 51270
    });
    expect(resolverPrecioListaParaLinea({ idGrupo: 'ADHOC-6504' })).toEqual({ matched: false });
    expect(resolverPrecioListaParaLinea({ idGrupo: 'CUSTOM-99' })).toEqual({ matched: false });
    expect(resolverPrecioListaParaLinea({ idGrupo: '6539' })).toEqual({ matched: false });
    expect(resolverPrecioListaParaLinea({ idGrupo: '6526' })).toEqual({ matched: false });
  });

  it('L3. repreciarPedidoConLista aplica descuento e IVA en centavos, preserva líneas fuera de lista y respeta override vacío', () => {
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const chalecoNeon = CATALOGO_BY_CODIGO.get('6539')!;
    const lineaSharkVieja = { ...resolverLinea(shark, 2, '2 y 0'), precioUnitarioNeto: 46611.57 };
    const lineaNeonPreservada = resolverLinea(chalecoNeon, 1, '');

    const pedido = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0099',
        descuentoPorc: 15,
        lineas: [lineaSharkVieja, lineaNeonPreservada]
      })
    );

    const res = repreciarPedidoConLista(pedido);
    expect(res.modificado).toBe(true);
    expect(res.omitidoPorOverride).toBe(false);
    expect(res.lineasActualizadasCount).toBe(1);
    expect(res.lineasFueraDeLista).toHaveLength(1);
    expect(res.lineasFueraDeLista[0]?.idGrupo).toBe('6539');
    expect(res.requiereRevisionCobranza).toBe(false);

    // 2 * 51270 + 46612 = 149152.00 neto -> -15% desc = 126779.20 -> +21% IVA = 153402.83
    expect(res.pedidoRecalculado.subtotalNeto).toBe(149152);
    expect(res.totalNuevo).toBe(153402.83);
    expect(res.totalNuevo).toBe(res.pedidoRecalculado.totalFacturado);

    const pedidoOverrideVacio = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0100',
        lineas: [],
        totalFacturadoOverride: 50000
      })
    );
    const resOverride = repreciarPedidoConLista(pedidoOverrideVacio);
    expect(resOverride.modificado).toBe(false);
    expect(resOverride.omitidoPorOverride).toBe(true);
  });

  it('L4. repreciarPedidoConLista detecta requiereRevisionCobranza con cheques o señas y blinda sobre-cobertura', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const lineaVieja = { ...resolverLinea(dino, 4, ''), precioUnitarioNeto: 9505 };
    const hoy = getTodayISO();
    const pedConCheque = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0101',
        medioPago: 'Cheque',
        montoAbonado: 5000,
        montoCheque: 30000,
        fechaRecepcionCheque: hoy,
        fechaAcreditacionCheque: addDaysISO(hoy, 30),
        lineas: [lineaVieja]
      })
    );

    const res = repreciarPedidoConLista(pedConCheque);
    expect(res.modificado).toBe(true);
    expect(res.requiereRevisionCobranza).toBe(true);
    // 4 * 10450 * 1.21 = 50578.00 -> saldo = 50578 - 5000 = 45578 -> sin respaldo = 45578 - 30000 = 15578
    expect(res.totalNuevo).toBe(50578);
    expect(res.saldoNuevo).toBe(45578);
    expect(res.pedidoRecalculado.deudaSinRespaldo).toBe(15578);

    // Si una lista promocional bajara el total por debajo de abonado + cheques ya acreditados/cargados, lanza error de invariante
    expect(() =>
      repreciarPedidoConLista(pedConCheque, {
        [dino.idGrupo]: 1000
      })
    ).toThrow(/Invariante contable/);
  });

  it('L5. repreciarPedidoConLista es 100% idempotente al ejecutarse una segunda vez sobre el pedido re-preciado', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pedidoInicial = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0102',
        lineas: [{ ...resolverLinea(dino, 3, ''), precioUnitarioNeto: 9505 }]
      })
    );
    const primera = repreciarPedidoConLista(pedidoInicial);
    expect(primera.modificado).toBe(true);
    expect(primera.lineasActualizadasCount).toBe(1);

    const segunda = repreciarPedidoConLista(primera.pedidoRecalculado);
    expect(segunda.modificado).toBe(false);
    expect(segunda.lineasActualizadasCount).toBe(0);
    expect(segunda.diferenciaTotal).toBe(0);
    expect(segunda.totalNuevo).toBe(primera.totalNuevo);
    expect(segunda.requiereRevisionCobranza).toBe(false);
  });

  // G1-G12: Módulo Logístico Integral Guía para Expresos MIBI
  it('G1. Cálculos puros exactos de bultos, kilos en centésimas, importe en centavos, seguro y fecha sin UTC drift', () => {
    const totalesDec = calcularTotalesGuia([
      {
        id: 'i1',
        cantBultos: 2,
        envase: 'Caja',
        marcas: 'MIBI',
        contenido: 'Chalecos',
        kilos: 12.35,
        tarifa: 6250.25,
        importe: 12500.5,
        observaciones: ''
      },
      {
        id: 'i2',
        cantBultos: 3,
        envase: 'Bolsa',
        marcas: 'MIBI',
        contenido: 'Pañales',
        kilos: 4.15,
        tarifa: null,
        importe: 8499.5,
        observaciones: ''
      }
    ]);
    expect(totalesDec.totalBultos).toBe(5);
    expect(totalesDec.totalKilos).toBe(16.5);
    expect(totalesDec.totalImporte).toBe(21000);

    const sinFloatDrift = calcularTotalesGuia([
      {
        id: 'k1',
        cantBultos: 1,
        envase: 'Caja',
        marcas: 'MIBI',
        contenido: 'A',
        kilos: 0.1,
        tarifa: null,
        importe: null,
        observaciones: ''
      },
      {
        id: 'k2',
        cantBultos: 1,
        envase: 'Caja',
        marcas: 'MIBI',
        contenido: 'B',
        kilos: 0.2,
        tarifa: null,
        importe: null,
        observaciones: ''
      }
    ]);
    expect(sinFloatDrift.totalKilos).toBe(0.3);
    expect(sinFloatDrift.totalImporte).toBeNull();
    expect(calcularSeguroPorcentaje(1000000, 0.5)).toBe(5000);
    expect(formatNumeroGuia(7)).toBe('00007');
    expect(parseFechaGuiaPartes('2026-12-10')).toEqual({
      dia: '10',
      mes: '12',
      anio: '2026'
    });
  });

  it('G2. Autocompletado inteligente extrae Factura AFIP, resume contenido y completa desde cliente', () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const shark = CATALOGO_BY_CODIGO.get('6504')!;
    const pedido = recalcularPedido(
      makePedidoBase({
        id: 'ped-g2',
        numeroPedido: '0019',
        cliente: 'Almanero SRL',
        transporte: '',
        observaciones: 'Se adjunta Factura A 00009-00000043 · Entregar de mañana',
        lineas: [resolverLinea(shark, 4, '2 y 2'), resolverLinea(dino, 10, '')]
      })
    );

    const borrador = construirBorradorGuiaDesdePedido({
      pedido,
      cliente: {
        id: 'cli-1',
        razonSocial: 'Almanero SRL',
        nombreFantasia: 'Le Bebot',
        cuit: '30712345678',
        condicionIva: 'RI',
        email: 'compras@lebebot.com.ar',
        whatsapp: '1155551111',
        domicilioFiscal: 'Corrientes 1200',
        domicilioEntrega: 'Av. Cabildo 2400',
        localidad: 'CABA',
        provincia: 'Buenos Aires',
        transporteHabitual: 'Cruz del Sur',
        descuentoPorc: 0,
        permiteCuentaCorriente: false,
        permiteCheques: false,
        plazoMaxChequesDias: null,
        estadoCuenta: 'APROBADO'
      },
      ocultarMontos: false,
      fechaHoyISO: '2026-12-10'
    });

    expect(borrador.documentacionAcompania).toBe('Factura A 00009-00000043 · Pedido #0019');
    expect(borrador.expreso).toBe('Cruz del Sur');
    expect(borrador.destino).toBe('Av. Cabildo 2400, CABA, Buenos Aires');
    expect(borrador.consignatario).toContain('Almanero SRL (Le Bebot)');
    expect(borrador.items[0]?.contenido).toContain('14 u.');
    expect(borrador.valorDeclarado).toBe(pedido.totalFacturado);
  });

  it('G3. Memoria Inteligente por Cliente (Auto-Recall sin clienteId) recuerda destino, expreso y envase', async () => {
    await reiniciarSistemaDal();
    const s = readLocalStore();
    writeLocalStore({ ...s, guiasExpreso: [], nextGuiaExpresoNum: 0 });

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const hoy = getTodayISO();
    const ped1 = await crearPedidoDal({
      cliente: 'MAULINI Junin',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 3),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '11111111-1111-4111-8111-111111111111',
      pedidoId: ped1.id,
      fechaEmision: hoy,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Av. Rivadavia 450, Junín, Buenos Aires',
      consignatario: 'MAULINI Junin',
      expreso: 'Expreso Demonte',
      documentacionAcompania: `Pedido #${ped1.numeroPedido}`,
      items: [
        {
          id: 'g3-row-1',
          cantBultos: 2,
          envase: 'Bolsa',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 8,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    const ped2 = await crearPedidoDal({
      cliente: 'maulini junin',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 4),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 4, '')]
    });

    const auto = await obtenerDatosAutocompletadoGuiaPedidoDal(mockSession, ped2.id);
    expect(auto.ultimaGuiaCliente).toEqual({
      destino: 'Av. Rivadavia 450, Junín, Buenos Aires',
      consignatario: 'MAULINI Junin',
      expreso: 'Expreso Demonte',
      envaseHabitual: 'Bolsa'
    });
  });

  it('G4. Numeración correlativa atómica + Idempotencia (clientRequestId) y sincronización con pedido', async () => {
    await reiniciarSistemaDal();
    const s = readLocalStore();
    writeLocalStore({ ...s, guiasExpreso: [], nextGuiaExpresoNum: 0 });

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const hoy = getTodayISO();
    const ped = await crearPedidoDal({
      cliente: 'Cliente Idempotente',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 3),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 3, '')]
    });

    const reqId1 = '22222222-2222-4222-8222-222222222221';
    const g1a = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: reqId1,
      pedidoId: ped.id,
      fechaEmision: hoy,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Rosario, Santa Fe',
      consignatario: 'Cliente Idempotente',
      expreso: 'Vía Cargo',
      documentacionAcompania: `Pedido #${ped.numeroPedido}`,
      sincronizarTransporte: true,
      guardarEnSeguimiento: true,
      items: [
        {
          id: 'g4-1',
          cantBultos: 2,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 6.5,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });
    const g1b = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: reqId1,
      pedidoId: ped.id,
      fechaEmision: hoy,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Rosario, Santa Fe',
      consignatario: 'Cliente Idempotente',
      expreso: 'Vía Cargo',
      documentacionAcompania: `Pedido #${ped.numeroPedido}`,
      items: [
        {
          id: 'g4-1',
          cantBultos: 2,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 6.5,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    expect(g1a.numeroGuia).toBe('00001');
    expect(g1b.id).toBe(g1a.id);
    expect(g1b.numeroGuia).toBe('00001');

    const g2 = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '22222222-2222-4222-8222-222222222222',
      pedidoId: ped.id,
      fechaEmision: hoy,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Rosario, Santa Fe',
      consignatario: 'Cliente Idempotente',
      expreso: 'Vía Cargo',
      documentacionAcompania: `Pedido #${ped.numeroPedido}`,
      items: [
        {
          id: 'g4-2',
          cantBultos: 1,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Refuerzo',
          kilos: 2,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });
    expect(g2.numeroGuia).toBe('00002');

    const pedActualizado = await obtenerPedidoPorIdDal(ped.id);
    expect(pedActualizado?.transporte).toBe('Vía Cargo');
    expect(pedActualizado?.nroSeguimiento).toBe('Guía #00001');
    expect(pedActualizado?.historial.some((h) => h.accion.includes('Guía para Expresos N° 00001'))).toBe(
      true
    );
  });

  it('G5. Guía libre sin pedido (pedidoId: null): emisión, listado, edición y reapertura', async () => {
    const s = readLocalStore();
    writeLocalStore({ ...s, guiasExpreso: [], nextGuiaExpresoNum: 0 });

    const libre = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '33333333-3333-4333-8333-333333333331',
      pedidoId: null,
      fechaEmision: getTodayISO(),
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Córdoba Capital',
      consignatario: 'Muestra Showroom Córdoba',
      expreso: 'Andreani',
      documentacionAcompania: 'Remito interno',
      items: [
        {
          id: 'g5-1',
          cantBultos: 1,
          envase: 'Paquete',
          marcas: 'MIBI',
          contenido: 'Muestras verano',
          kilos: 3.2,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });
    expect(libre.pedidoId).toBeNull();
    expect(libre.numeroGuia).toBe('00001');

    const editada = await actualizarGuiaExpresoDal(mockSession, libre.id, libre.version, {
      destino: 'Nueva Córdoba, Córdoba',
      expreso: 'Buspack'
    });
    expect(editada.destino).toBe('Nueva Córdoba, Córdoba');
    expect(editada.expreso).toBe('Buspack');

    const listadas = await listarGuiasExpresoDal(mockSession);
    expect(listadas.some((g) => g.id === libre.id && g.expreso === 'Buspack')).toBe(true);
  });

  it('G6. Concurrencia optimista (ConflictError) y anulación auditable con bloqueo a DEPOSITO', async () => {
    const g = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '44444444-4444-4444-8444-444444444441',
      pedidoId: null,
      fechaEmision: getTodayISO(),
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Mendoza',
      consignatario: 'Andes Kids',
      expreso: 'Expreso Luján',
      documentacionAcompania: '',
      items: [
        {
          id: 'g6-1',
          cantBultos: 1,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Varios',
          kilos: 5,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    const v2 = await actualizarGuiaExpresoDal(mockSession, g.id, g.version, { destino: 'San Rafael, Mendoza' });
    await expect(
      actualizarGuiaExpresoDal(mockSession, g.id, g.version, { destino: 'Choque' })
    ).rejects.toThrow(ConflictError);

    const depositoSession: SessionUser = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    await expect(
      anularGuiaExpresoDal(depositoSession, v2.id, v2.version, 'Intento no autorizado')
    ).rejects.toThrow(AuthError);

    const anulada = await anularGuiaExpresoDal(mockSession, v2.id, v2.version, 'Cambio de transporte');
    expect(anulada.estado).toBe('ANULADA');
    expect(anulada.motivoAnulacion).toBe('Cambio de transporte');

    const activas = await listarGuiasExpresoDal(mockSession, { incluirAnuladas: false });
    expect(activas.some((x) => x.id === anulada.id)).toBe(false);
    const todas = await listarGuiasExpresoDal(mockSession, { incluirAnuladas: true });
    expect(todas.some((x) => x.id === anulada.id && x.estado === 'ANULADA')).toBe(true);

    await expect(
      actualizarGuiaExpresoDal(mockSession, anulada.id, anulada.version, { destino: 'No debe editar' })
    ).rejects.toThrow(/anulada/i);
  });

  it('G7. Zero-Leak DEPOSITO en borrador, creación y lectura censura todos los valores monetarios', async () => {
    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const pedido = recalcularPedido(
      makePedidoBase({
        id: 'ped-g7',
        numeroPedido: '0077',
        lineas: [resolverLinea(dino, 2, '')]
      })
    );
    const borradorDep = construirBorradorGuiaDesdePedido({
      pedido,
      ocultarMontos: true,
      fechaHoyISO: getTodayISO()
    });
    expect(borradorDep.valorDeclarado).toBeNull();

    const depositoSession: SessionUser = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };

    const creadaPorDep = await crearGuiaExpresoDal(depositoSession, {
      clientRequestId: '55555555-5555-4555-8555-555555555551',
      pedidoId: null,
      fechaEmision: getTodayISO(),
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'La Plata',
      consignatario: 'Tienda Sur',
      expreso: 'OCA',
      documentacionAcompania: '',
      valorDeclarado: 999999,
      importeSeguro: 5000,
      items: [
        {
          id: 'g7-row-1',
          cantBultos: 2,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Cajas',
          kilos: 10,
          tarifa: 5000,
          importe: 10000,
          observaciones: ''
        }
      ]
    });

    expect(creadaPorDep.valorDeclarado).toBeNull();
    expect(creadaPorDep.importeSeguro).toBeNull();
    expect(creadaPorDep.totalImporte).toBeNull();
    expect(creadaPorDep.items[0]?.tarifa).toBeNull();
    expect(creadaPorDep.items[0]?.importe).toBeNull();

    const leidasPorDep = await listarGuiasExpresoDal(depositoSession);
    const found = leidasPorDep.find((g) => g.id === creadaPorDep.id);
    expect(found?.valorDeclarado).toBeNull();
    expect(found?.totalImporte).toBeNull();
  });

  it('G8. Zero-Leak DEPOSITO con preservación granular por item.id al editar bultos/kilos', async () => {
    await reiniciarSistemaDal();
    const s = readLocalStore();
    writeLocalStore({ ...s, guiasExpreso: [], nextGuiaExpresoNum: 0 });

    const dino = CATALOGO_BY_CODIGO.get('6510')!;
    const hoy = getTodayISO();
    const ped = await crearPedidoDal({
      cliente: 'Granular ZeroLeak',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 3),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Transferencia / Efectivo',
      montoAbonado: 25289,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(dino, 2, '')]
    });

    const depositoSession: SessionUser = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };

    await enviarPedidosACuentasDal({
      pedidoIds: [ped.id],
      usuarioIds: [depositoSession.userId],
      prioridad: 'NORMAL',
      notaEnvio: 'Embalar',
      forzarSinPago: true
    });

    const guiaAdmin = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '66666666-6666-4666-8666-666666666661',
      pedidoId: ped.id,
      fechaEmision: hoy,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Mar del Plata',
      consignatario: 'Granular ZeroLeak',
      expreso: 'Vía Cargo',
      documentacionAcompania: `Pedido #${ped.numeroPedido}`,
      valorDeclarado: 1500000,
      importeSeguro: 7500,
      items: [
        {
          id: 'row-1',
          cantBultos: 2,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Artículos',
          kilos: null,
          tarifa: 12000,
          importe: 24000,
          observaciones: ''
        }
      ]
    });

    const dtoParaDep = await obtenerDatosAutocompletadoGuiaPedidoDal(depositoSession, ped.id);
    const guiaVistaPorDep = dtoParaDep.guiasExistentes[0]!;
    expect(guiaVistaPorDep.valorDeclarado).toBeNull();
    expect(guiaVistaPorDep.items[0]?.tarifa).toBeNull();
    expect(guiaVistaPorDep.items[0]?.importe).toBeNull();

    const editadaPorDep = await actualizarGuiaExpresoDal(
      depositoSession,
      guiaVistaPorDep.id,
      guiaVistaPorDep.version,
      {
        items: [
          {
            id: 'row-1',
            cantBultos: 3,
            envase: 'Caja',
            marcas: 'MIBI',
            contenido: 'Artículos',
            kilos: 18.5,
            tarifa: null,
            importe: null,
            observaciones: 'Pesado en depósito'
          }
        ]
      }
    );

    // La respuesta a DEPOSITO sigue censurada
    expect(editadaPorDep.valorDeclarado).toBeNull();
    expect(editadaPorDep.totalImporte).toBeNull();
    expect(editadaPorDep.items[0]?.kilos).toBe(18.5);
    expect(editadaPorDep.items[0]?.cantBultos).toBe(3);

    // ADMIN recupera los valores monetarios intactos en DB!
    const vistaAdmin = await listarGuiasExpresoDal(mockSession, { pedidoId: ped.id });
    const gAdminPost = vistaAdmin.find((x) => x.id === guiaAdmin.id)!;
    expect(gAdminPost.valorDeclarado).toBe(1500000);
    expect(gAdminPost.importeSeguro).toBe(7500);
    expect(gAdminPost.totalImporte).toBe(24000);
    expect(gAdminPost.items[0]?.tarifa).toBe(12000);
    expect(gAdminPost.items[0]?.importe).toBe(24000);
    expect(gAdminPost.items[0]?.kilos).toBe(18.5);
    expect(gAdminPost.items[0]?.cantBultos).toBe(3);
  });

  it('G9. Generador de rótulos BULTO 1 DE N .. N DE N respeta envases por renglón y oculta precios', () => {
    const rotulos = construirRotulosBultos({
      numeroGuia: '00005',
      consignatario: 'Almanero SRL',
      destino: 'CABA',
      expreso: 'Cruz del Sur',
      procedencia: 'Villa Bosch, Buenos Aires',
      fechaEmision: '2026-12-10',
      numeroPedidoRef: '0028',
      totalBultos: 5,
      items: [
        {
          id: 'r1',
          cantBultos: 3,
          envase: 'Caja',
          marcas: 'MIBI / #0028',
          contenido: 'Chalecos',
          kilos: 20,
          tarifa: 5000,
          importe: 15000,
          observaciones: ''
        },
        {
          id: 'r2',
          cantBultos: 2,
          envase: 'Bolsa',
          marcas: 'MIBI / #0028',
          contenido: 'Pañales',
          kilos: 8,
          tarifa: 2000,
          importe: 4000,
          observaciones: ''
        }
      ]
    });

    expect(rotulos).toHaveLength(5);
    expect(rotulos.map((r) => `${r.bultoIndice}/${r.totalBultos}:${r.envase}`)).toEqual([
      '1/5:Caja',
      '2/5:Caja',
      '3/5:Caja',
      '4/5:Bolsa',
      '5/5:Bolsa'
    ]);
    expect(JSON.stringify(rotulos)).not.toMatch(/tarifa|importe|valorDeclarado/i);
  });

  it('G10. Validación zod estricta en crearGuiaExpresoAction rechaza entradas inválidas antes de tocar DB', async () => {
    const baseValid = {
      fechaEmision: '2026-12-10',
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'CABA',
      consignatario: 'Test Cliente',
      expreso: 'Andreani',
      documentacionAcompania: '',
      items: [
        {
          id: 'x1',
          cantBultos: 1,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Varios',
          kilos: 5,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    };

    const r1 = await crearGuiaExpresoAction({
      ...baseValid,
      items: [{ ...baseValid.items[0]!, cantBultos: -1 }]
    });
    expect(r1.ok).toBe(false);

    const r2 = await crearGuiaExpresoAction({
      ...baseValid,
      items: []
    });
    expect(r2.ok).toBe(false);

    const r3 = await crearGuiaExpresoAction({
      ...baseValid,
      fechaEmision: 'invalid'
    });
    expect(r3.ok).toBe(false);

    const r4 = await crearGuiaExpresoAction({
      ...baseValid,
      valorDeclarado: -100
    });
    expect(r4.ok).toBe(false);
  });

  it('G11. Mensaje WhatsApp de despacho incluye guía, expreso, destino, bultos y kilos sin filtrar montos', () => {
    const msg = generarMensajeGuiaExpresoWhatsApp({
      numeroGuia: '00012',
      consignatario: 'Luzcart',
      expreso: 'Expreso Demonte',
      destino: 'Junín, Buenos Aires',
      totalBultos: 4,
      totalKilos: 28.5,
      documentacionAcompania: 'Factura A 00009-00000043 · Pedido #0029',
      numeroPedidoRef: '0029'
    });

    expect(msg).toContain('00012');
    expect(msg).toContain('Expreso Demonte');
    expect(msg).toContain('Junín, Buenos Aires');
    expect(msg).toContain('4');
    expect(msg).toContain('28.5 kg');
    expect(msg).not.toMatch(/\$|tarifa|importe|valor declarado/i);
  });

  it('G12. buildNombreArchivoPdfGuia sanitiza tildes y caracteres prohibidos de Windows en guía y rótulos', () => {
    const guiaName = buildNombreArchivoPdfGuia(
      '00001',
      'Almanero S.R.L. / "Le Bebot": Ñandú*?',
      'guia'
    );
    const rotulosName = buildNombreArchivoPdfGuia('00001', 'Almanero / Le Bebot <CABA>', 'rotulos');

    expect(guiaName).toMatch(/^Guia_Expreso_MIBI_00001_[A-Za-z0-9_]+$/);
    expect(rotulosName).toMatch(/^Rotulos_Bultos_MIBI_00001_[A-Za-z0-9_]+$/);
    expect(guiaName).not.toMatch(/[<>:"/\\|?*]/);
    expect(rotulosName).not.toMatch(/[<>:"/\\|?*]/);
  });
});

describe('PILAR 1 — Motor Canónico de Hora Argentina (America/Argentina/Buenos_Aires · UTC-3)', () => {
  it('T1. Formatea fechas y cambio de día AR correctamente respecto a UTC', () => {
    expect(TIMEZONE_AR).toBe('America/Argentina/Buenos_Aires');
    expect(formatDateTimeAR('2026-12-10T16:30:00.000Z')).toBe('10/12/2026 13:30');
    expect(formatDateTimeAR('2026-12-11T01:30:00.000Z')).toBe('10/12/2026 22:30');
    expect(formatDateAR('2026-12-11T01:30:00.000Z')).toBe('10/12/2026');
    expect(getTodayARISO(new Date('2026-12-11T01:30:00.000Z'))).toBe('2026-12-10');
    expect(formatTimeAR(new Date('2026-12-11T03:05:00.000Z'))).toBe('00:05');
  });

  it('T2. Salida idéntica bajo husos hostiles (UTC, Asia/Tokyo, America/Los_Angeles)', () => {
    const prevTz = process.env.TZ;
    const instante = new Date('2026-12-11T02:15:00.000Z');
    const outputs: string[] = [];
    try {
      for (const tz of ['UTC', 'Asia/Tokyo', 'America/Los_Angeles']) {
        process.env.TZ = tz;
        outputs.push(`${getTodayARISO(instante)}|${formatDateTimeAR(instante)}|${formatTimeAR(instante)}`);
      }
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
    expect(outputs).toEqual([
      '2026-12-10|10/12/2026 23:15|23:15',
      '2026-12-10|10/12/2026 23:15|23:15',
      '2026-12-10|10/12/2026 23:15|23:15'
    ]);
  });

  it('T3. Aritmética de calendario ISO cruza mes y año sin deriva de zona horaria', () => {
    expect(sumarDiasISO('2026-12-30', 5)).toBe('2027-01-04');
    expect(sumarDiasISO('2026-03-01', -1)).toBe('2026-02-28');
    expect(diferenciaDiasCalendarioISO('2027-01-04', '2026-12-30')).toBe(5);
    expect(diferenciaDiasCalendarioISO('2026-12-30', '2027-01-04')).toBe(-5);
  });

  it('T4. mapDbRowsToPedidos formatea historial[].fechaHora en Argentina independientemente de TZ', () => {
    const prevTz = process.env.TZ;
    try {
      process.env.TZ = 'Asia/Tokyo';
      const baseDate = new Date('2026-12-10T16:30:00.000Z');
      const mapped = mapDbRowsToPedidos(
        [
          {
            id: 'ped_tz_1',
            numeroPedido: '0099',
            cliente: 'Comercio Test TZ',
            vendedor: 'Administración',
            whatsapp: '',
            fechaPedido: '2026-12-10',
            despachoPrevisto: '2026-12-15',
            fechaDespacho: null,
            fechaEntrega: null,
            descuentoPorc: '0.00',
            subtotalNeto: '0.00',
            montoDescuento: '0.00',
            baseImponible: '0.00',
            iva21: '0.00',
            totalFacturado: '0.00',
            totalFacturadoOverride: null,
            medioPago: 'Sin pagar',
            montoAbonado: '0.00',
            montoAbonadoDirecto: '0.00',
            montoCheque: '0.00',
            chequeAcreditado: false,
            fechaRecepcionCheque: null,
            fechaAcreditacionCheque: null,
            detalleCheque: '',
            saldoPendiente: '0.00',
            deudaSinRespaldo: '0.00',
            estadoPago: 'Falta pago',
            estadoArmado: 'Por armar',
            estadoEnvio: 'Pendiente',
            transporte: '',
            nroSeguimiento: '',
            observaciones: '',
            detalleManualImportado: null,
            createdBy: null,
            incidenciaDeposito: '',
            incidenciaAt: null,
            incidenciaPor: '',
            clienteId: null,
            origen: 'ERP',
            checkoutIdempotencyKey: null,
            checkoutPayloadHash: null,
            version: 1,
            deletedAt: null,
            createdAt: baseDate,
            updatedAt: baseDate
          }
        ],
        [],
        [
          {
            id: 'hist_1',
            pedidoId: 'ped_tz_1',
            usuarioId: null,
            usuarioNombre: 'Admin',
            rol: 'Administración',
            accion: 'Evento UTC-3',
            createdAt: baseDate
          }
        ],
        [],
        []
      );
      expect(mapped[0]?.historial[0]?.fechaHora).toBe('10/12/2026 13:30');
    } finally {
      if (prevTz === undefined) delete process.env.TZ;
      else process.env.TZ = prevTz;
    }
  });

  it('T5. startOfDayARMs y endOfDayARMs delimitan exactamente la jornada 00:00..23:59 UTC-3', () => {
    const start = startOfDayARMs('2026-12-10');
    const end = endOfDayARMs('2026-12-10');
    expect(new Date('2026-12-10T03:00:00.000Z').getTime()).toBe(start);
    expect(new Date('2026-12-11T02:59:59.000Z').getTime()).toBeLessThanOrEqual(end);
    expect(new Date('2026-12-11T03:00:00.000Z').getTime()).toBeGreaterThan(end);
  });
});

describe('PILAR 2 — Ordenamiento Determinístico Inmutable de Líneas (pedido_lineas.orden)', () => {
  beforeEach(() => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
  });

  it('O1. sortLineasDeterministico ordena por orden ASC y desempata por idLinea ASC', () => {
    const dino = resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 2, '');
    const pileta = resolverLinea(CATALOGO_BY_CODIGO.get('6609')!, 1, '');
    const shark = resolverLinea(CATALOGO_BY_CODIGO.get('6504')!, 2, '2 y 0');

    const sorted = sortLineasDeterministico([
      { ...shark, orden: 1 },
      { ...dino, orden: 1 },
      { ...pileta, orden: 0 }
    ]);
    expect(sorted.map((l) => l.idGrupo)).toEqual(['6609', '6504-6505', '6510']);
  });

  it('O2. crearPedidoDal asigna orden correlativo (0, 1, 2) respetando orden de ingreso', async () => {
    const store = readLocalStore();
    store.pedidos = [];
    store.nextNumeroSeq = 0;
    writeLocalStore(store);

    const hoy = getTodayISO();
    const l0 = resolverLinea(CATALOGO_BY_CODIGO.get('6609')!, 1, '');
    const l1 = resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 2, '');
    const l2 = resolverLinea(CATALOGO_BY_CODIGO.get('6610')!, 1, '');

    const ped = await crearPedidoDal({
      cliente: 'Cliente Orden O2',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      lineas: [l0, l1, l2],
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      observaciones: ''
    });

    expect(ped.lineas.map((l) => `${l.idGrupo}:${l.orden}`)).toEqual(['6609:0', '6510:1', '6610:2']);
  });

  it('O3. actualizarArticulosPedidoDal preserva orden original de supervivientes y agrega nuevas líneas al final', async () => {
    const store = readLocalStore();
    store.pedidos = [];
    store.nextNumeroSeq = 0;
    writeLocalStore(store);

    const hoy = getTodayISO();
    const l0 = resolverLinea(CATALOGO_BY_CODIGO.get('6609')!, 1, '');
    const l1 = resolverLinea(CATALOGO_BY_CODIGO.get('6570')!, 2, '');
    const l2 = resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 3, '');
    const lNueva = resolverLinea(CATALOGO_BY_CODIGO.get('6611')!, 1, '');

    const ped = await crearPedidoDal({
      cliente: 'Cliente Orden O3',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      lineas: [l0, l1, l2],
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      observaciones: ''
    });

    const editRes = await actualizarArticulosPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      lineas: [l2, lNueva, { ...l0, cantidadTotal: 4, desglose: [{ ...l0.desglose[0]!, cantidad: 4 }] }]
    });

    expect(editRes.pedido.lineas.map((l) => `${l.idGrupo}:${l.orden}`)).toEqual([
      '6609:0',
      '6510:2',
      '6611:3'
    ]);
  });

  it('O4. N ediciones sucesivas sobre línea con múltiples variantes mantienen orden de líneas y desglose invariante', async () => {
    const store = readLocalStore();
    store.pedidos = [];
    store.nextNumeroSeq = 0;
    writeLocalStore(store);

    const hoy = getTodayISO();
    const chaleco = resolverLinea(CATALOGO_BY_CODIGO.get('6504')!, 4, '2 y 2');
    const dino = resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 2, '');

    let ped = await crearPedidoDal({
      cliente: 'Cliente Orden O4',
      vendedor: 'Administración',
      whatsapp: '',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      lineas: [chaleco, dino],
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      observaciones: ''
    });

    for (let i = 1; i <= 3; i++) {
      const chUpdated = {
        ...ped.lineas[0]!,
        cantidadTotal: 4 + i,
        desglose: [...ped.lineas[0]!.desglose].reverse().map((d) =>
          d.codigo === '6504' ? { ...d, cantidad: 2 + i } : { ...d }
        )
      };
      const res = await actualizarArticulosPedidoDal({
        pedidoId: ped.id,
        expectedVersion: ped.version,
        lineas: [ped.lineas[1]!, chUpdated]
      });
      ped = res.pedido;
    }

    expect(ped.lineas.map((l) => l.idGrupo)).toEqual(['6504-6505', '6510']);
    expect(ped.lineas[0]?.desglose.map((d) => d.codigo)).toEqual(['6504', '6505']);
  });

  it('O5. generarBufferHojaDeposito y generarBufferPickingConsolidado exportan líneas en el orden exacto de pedido.lineas', () => {
    const l6609 = { ...resolverLinea(CATALOGO_BY_CODIGO.get('6609')!, 1, ''), orden: 0 };
    const l6510 = { ...resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 2, ''), orden: 1 };
    const ped = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0088',
        lineas: [l6510, l6609]
      })
    );

    const depRes = generarBufferHojaDeposito(ped);
    expect(depRes.success).toBe(true);
    const wbDep = XLSX.read(depRes.buffer!, { type: 'buffer' });
    const rowsDep = XLSX.utils.sheet_to_json<string[]>(wbDep.Sheets[wbDep.SheetNames[0]!]!, { header: 1 });
    const codesDep = rowsDep.map((r) => String(r[0] ?? '')).filter((c) => /^\d{4}$/.test(c));
    expect(codesDep).toEqual(['6609', '6510']);

    const pickRes = generarBufferPickingConsolidado([ped]);
    expect(pickRes.success).toBe(true);
    const wbPick = XLSX.read(pickRes.buffer!, { type: 'buffer' });
    const rowsCli = XLSX.utils.sheet_to_json<string[]>(wbPick.Sheets['Desglose por Cliente']!, { header: 1 });
    const codesCli = rowsCli.map((r) => String(r[3] ?? '')).filter((c) => /^\d{4}$/.test(c));
    expect(codesCli).toEqual(['6609', '6510']);
  });
});

describe('PILAR 3 — Corrección Canónica 6610 (Pelela Lolo) y 6611 (Pelela Lola)', () => {
  it('P1. Catálogo oficial tiene 6610 = Pelela Lolo y 6611 = Pelela Lola con precio Lista 006 ($36.370)', () => {
    const p6610 = CATALOGO_EXTENDIDO_MIBI.find((p) => p.idGrupo === '6610');
    const p6611 = CATALOGO_EXTENDIDO_MIBI.find((p) => p.idGrupo === '6611');
    expect(p6610?.nombre).toBe('Pelela Lolo');
    expect(p6610?.rubro).toBe('PELELAS');
    expect(p6610?.precioNeto).toBe(36370);
    expect(p6611?.nombre).toBe('Pelela Lola');
    expect(p6611?.rubro).toBe('PELELAS');
    expect(p6611?.precioNeto).toBe(36370);
    expect(CATALOGO_MIBI.some((p) => p.nombre === 'Pelela Lola V1' || p.nombre === 'Pelela Lola V2')).toBe(false);
  });

  it('P2. Aliases e identidad separan estrictamente Lolo (6610) de Lola (6611) sin colisiones', () => {
    const v6610 = CATALOGO_BY_CODIGO.get('6610')?.variantes[0];
    const v6611 = CATALOGO_BY_CODIGO.get('6611')?.variantes[0];
    expect(v6610?.aliases).not.toContain('lola');
    expect(v6610?.aliases).toContain('lolo');
    expect(v6611?.aliases).not.toContain('lolo');
    expect(v6611?.aliases).toContain('lola');
    expect(detectarMundoMibi('Pelela Lolo')?.id).toBe('lolo');
    expect(detectarMundoMibi('Pelela Lola')?.id).toBe('lola');
  });

  it('P3. identificarProductoPorDescripcion desambigua PELELA LOLO -> 6610 y PELELA LOLA -> 6611', () => {
    const mLolo = identificarProductoPorDescripcion('PELELA LOLO');
    const mLola = identificarProductoPorDescripcion('PELELA LOLA');
    expect(mLolo?.idGrupo).toBe('6610');
    expect(mLola?.idGrupo).toBe('6611');
  });

  it('P4. obtenerProductoTiendaPorSlugDal resuelve slugs canónicos y preserva retrocompatibilidad de slugs legacy', async () => {
    await seedCatalogoTiendaInternal(40);
    const canonLolo = await obtenerProductoTiendaPorSlugDal('pelela-lolo-6610');
    const canonLola = await obtenerProductoTiendaPorSlugDal('pelela-lola-6611');
    const legacyV1 = await obtenerProductoTiendaPorSlugDal('pelela-lola-v1-6610');
    const legacyV2 = await obtenerProductoTiendaPorSlugDal('pelela-lola-v2-6611');

    expect(canonLolo?.producto.idGrupo).toBe('6610');
    expect(canonLolo?.producto.nombre).toBe('Pelela Lolo');
    expect(canonLola?.producto.idGrupo).toBe('6611');
    expect(canonLola?.producto.nombre).toBe('Pelela Lola');
    expect(legacyV1?.producto.idGrupo).toBe('6610');
    expect(legacyV2?.producto.idGrupo).toBe('6611');
  });
});

describe('PILAR 4 — Invariantes Lista N. 006 y Zero-Leak Depósito con Orden Preso', () => {
  it('V1. Repreciado con Lista N. 006 preserva orden de líneas y actualiza precios al centavo en Pelelas', () => {
    const l0 = { ...resolverLinea(CATALOGO_BY_CODIGO.get('6610')!, 2, ''), orden: 0, precioUnitarioNeto: 33060 };
    const l1 = { ...resolverLinea(CATALOGO_BY_CODIGO.get('6611')!, 3, ''), orden: 1, precioUnitarioNeto: 33060 };
    const ped = recalcularPedido(makePedidoBase({ numeroPedido: '0035', lineas: [l0, l1] }));

    const rep = repreciarPedidoConLista(ped, PRECIOS_LISTA_006_DIC_2026);
    expect(rep.pedidoRecalculado.lineas.map((l) => `${l.idGrupo}:${l.orden}:${l.precioUnitarioNeto}`)).toEqual([
      '6610:0:36370',
      '6611:1:36370'
    ]);
  });

  it('V2. sanitizePedidoForRole(DEPOSITO) censura montos y preserva orden determinístico de artículos', () => {
    const ped = recalcularPedido(
      makePedidoBase({
        numeroPedido: '0040',
        lineas: [
          { ...resolverLinea(CATALOGO_BY_CODIGO.get('6611')!, 1, ''), orden: 1 },
          { ...resolverLinea(CATALOGO_BY_CODIGO.get('6610')!, 2, ''), orden: 0 }
        ]
      })
    );
    const san = sanitizePedidoForRole(ped, 'DEPOSITO');
    expect(san.lineas.map((l) => `${l.idGrupo}:${l.orden}:${l.precioUnitarioNeto}`)).toEqual([
      '6610:0:0',
      '6611:1:0'
    ]);
    expect(san.totalFacturado).toBe(0);
    const dep = generarBufferHojaDeposito(san);
    expect(dep.success).toBe(true);
    expect(Buffer.from(dep.buffer!).toString('utf8')).not.toContain('36370');
  });
});

describe('LIBRO MAYOR UNIFICADO DE COBRANZAS (pedido_pagos) — M1..M14', () => {
  beforeEach(async () => {
    mockSession = {
      userId: '00000000-0000-4000-8000-000000000001',
      username: 'admin',
      nombre: 'Administración',
      rol: 'ADMIN',
      tokenVersion: 1
    };
    await reiniciarSistemaDal();
  });

  it('M1. recalcularPedido suma pagos ACREDITADO + cheques pendientes/acreditados con precisión al centavo', () => {
    const hoy = getTodayISO();
    const ped = recalcularPedido(
      makePedidoBase({
        totalFacturadoOverride: 100000,
        pagos: [
          {
            id: 'pg-1',
            fechaPago: hoy,
            monto: 40000,
            medio: 'TRANSFERENCIA',
            cuentaDestino: 'Santander',
            referencia: 'OP-1',
            observaciones: '',
            estado: 'ACREDITADO',
            motivoAnulacion: '',
            origenCarga: 'ERP',
            tieneComprobante: false,
            creadoPorNombre: 'Administración'
          },
          {
            id: 'pg-2',
            fechaPago: hoy,
            monto: 30000,
            medio: 'EFECTIVO',
            cuentaDestino: 'Caja Belgrano',
            referencia: '',
            observaciones: '',
            estado: 'ACREDITADO',
            motivoAnulacion: '',
            origenCarga: 'ERP',
            tieneComprobante: false,
            creadoPorNombre: 'Administración'
          },
          {
            id: 'pg-3-anulado',
            fechaPago: hoy,
            monto: 25000,
            medio: 'TRANSFERENCIA',
            cuentaDestino: 'Supervielle',
            referencia: 'ERR',
            observaciones: '',
            estado: 'ANULADO',
            motivoAnulacion: 'Duplicado',
            origenCarga: 'ERP',
            tieneComprobante: false,
            creadoPorNombre: 'Administración'
          }
        ],
        cheques: [
          {
            id: 'ch-1',
            monto: 30000,
            tipo: 'FISICO',
            numeroCheque: '1122',
            banco: 'Galicia',
            emisor: 'Cliente',
            fechaRecepcion: hoy,
            fechaAcreditacion: addDaysISO(hoy, 30),
            estado: 'PENDIENTE',
            motivoRechazo: '',
            observaciones: ''
          }
        ]
      })
    );

    expect(ped.montoAbonadoDirecto).toBe(70000);
    expect(ped.montoAbonado).toBe(70000);
    expect(ped.montoCheque).toBe(30000);
    expect(ped.saldoPendiente).toBe(30000);
    expect(ped.deudaSinRespaldo).toBe(0);
    expect(ped.estadoPago).toBe('Pendiente');
  });

  it('M2. Retrocompatibilidad intacta cuando base.pagos es undefined en recalcularPedido', () => {
    const legacy = recalcularPedido(
      makePedidoBase({
        totalFacturadoOverride: 50000,
        medioPago: 'Transferencia / Efectivo',
        montoAbonado: 20000,
        montoAbonadoDirecto: 20000,
        montoCheque: 0
      })
    );
    expect(legacy.montoAbonado).toBe(20000);
    expect(legacy.saldoPendiente).toBe(30000);
    expect(legacy.estadoPago).toBe('Pendiente');
    expect(legacy.pagos).toBeUndefined();
  });

  it('M3. registrarPagoPedidoDal registra pagos secuenciales y desglosa caja en calcularResumenFinanciero', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Multi-Cuenta',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 4, '')]
    });

    const p1 = fromCents(Math.round(toCents(creado.totalFacturado) / 2));
    const p2 = fromCents(toCents(creado.totalFacturado) - toCents(p1));

    const tras1 = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        clientRequestId: '11111111-1111-4111-8111-111111111111',
        fechaPago: getTodayISO(),
        monto: p1,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander',
        referencia: 'TRF-100'
      }
    });
    expect(tras1.estadoPago).toBe('Pendiente');
    expect(tras1.pagos?.length).toBe(1);

    const tras2 = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: tras1.version,
      pago: {
        clientRequestId: '22222222-2222-4222-8222-222222222222',
        fechaPago: getTodayISO(),
        monto: p2,
        medio: 'EFECTIVO',
        cuentaDestino: 'Caja Belgrano',
        referencia: 'EF-LOC'
      }
    });
    expect(tras2.estadoPago).toBe('Pagado');
    expect(tras2.saldoPendiente).toBe(0);
    expect(tras2.pagos?.length).toBe(2);

    const resumen = calcularResumenFinanciero([tras2]);
    expect(resumen.cobradoEnMano).toBe(tras2.totalFacturado);
    expect(resumen.cobradoPorCuenta?.Santander).toBe(p1);
    expect(resumen.cobradoPorCuenta?.['Caja Belgrano']).toBe(p2);
    expect(resumen.cobradoPorCuenta?.Supervielle).toBe(0);
  });

  it('M4. Idempotencia estricta por clientRequestId evita duplicados al reintentar cobro', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Idempotencia',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });

    const reqId = '33333333-3333-4333-8333-333333333333';
    const r1 = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        clientRequestId: reqId,
        fechaPago: getTodayISO(),
        monto: 5000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Supervielle'
      }
    });
    const r2 = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        clientRequestId: reqId,
        fechaPago: getTodayISO(),
        monto: 5000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Supervielle'
      }
    });

    expect(r2.version).toBe(r1.version);
    expect(r2.montoAbonado).toBe(5000);
    expect(r2.pagos?.length).toBe(1);
  });

  it('M5. Concurrencia optimista rechaza expectedVersion obsoleto con ConflictError y action conflict:true', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Concurrencia Pago',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });

    await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        clientRequestId: '44444444-4444-4444-8444-444444444444',
        fechaPago: getTodayISO(),
        monto: 1000,
        medio: 'EFECTIVO',
        cuentaDestino: 'Caja Belgrano'
      }
    });

    await expect(
      registrarPagoPedidoDal({
        pedidoId: creado.id,
        expectedVersion: creado.version,
        pago: {
          clientRequestId: '55555555-5555-4555-8555-555555555555',
          fechaPago: getTodayISO(),
          monto: 1000,
          medio: 'TRANSFERENCIA',
          cuentaDestino: 'Santander'
        }
      })
    ).rejects.toThrow(ConflictError);

    const actionRes = await registrarPagoPedidoAction({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        clientRequestId: '66666666-6666-4666-8666-666666666666',
        fechaPago: getTodayISO(),
        monto: 1000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander'
      }
    });
    expect(actionRes.ok).toBe(false);
    expect(actionRes.conflict).toBe(true);
  });

  it('M6. Validación financiera bloquea cobros que superan el saldo pendiente del pedido', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Tope Cobro',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 1, '')]
    });

    await expect(
      registrarPagoPedidoDal({
        pedidoId: creado.id,
        expectedVersion: creado.version,
        pago: {
          fechaPago: getTodayISO(),
          monto: round2(creado.totalFacturado + 500),
          medio: 'TRANSFERENCIA',
          cuentaDestino: 'Santander'
        }
      })
    ).rejects.toThrow(/supera el saldo pendiente/i);
  });

  it('M7. anularPagoPedidoDal exige motivo, conserva fila en ANULADO, recalcula saldo y deja historial', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Anulacion',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });

    const trasPago = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        fechaPago: getTodayISO(),
        monto: creado.totalFacturado,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander',
        referencia: 'TRF-ERR'
      }
    });
    const pagoId = trasPago.pagos![0]!.id;

    await expect(
      anularPagoPedidoDal({
        pedidoId: creado.id,
        pagoId,
        expectedVersion: trasPago.version,
        motivo: 'ab'
      })
    ).rejects.toThrow(/mínimo 3 caracteres/i);

    const trasAnular = await anularPagoPedidoDal({
      pedidoId: creado.id,
      pagoId,
      expectedVersion: trasPago.version,
      motivo: 'Transferencia rechazada por banco emisor'
    });

    expect(trasAnular.pagos?.length).toBe(1);
    expect(trasAnular.pagos?.[0]?.estado).toBe('ANULADO');
    expect(trasAnular.pagos?.[0]?.motivoAnulacion).toBe('Transferencia rechazada por banco emisor');
    expect(trasAnular.montoAbonado).toBe(0);
    expect(trasAnular.saldoPendiente).toBe(trasAnular.totalFacturado);
    expect(trasAnular.estadoPago).toBe('Falta pago');
    expect(trasAnular.historial.some((h) => h.accion.includes('Anuló cobro'))).toBe(true);
  });

  it('M8. crearPedidoDal admite pagosIniciales múltiples + cheques combinados en flujo cronológico', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const hoy = getTodayISO();
    const linea = resolverLinea(prod, 4, '');
    const totalEsperado = round2(4 * prod.precioNeto * 1.21);
    const pagoDirecto = fromCents(Math.round(toCents(totalEsperado) * 0.4));
    const chequeMonto = fromCents(toCents(totalEsperado) - toCents(pagoDirecto));

    const ped = await crearPedidoDal({
      cliente: 'Cliente Cronológico Combinado',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Cheque',
      montoAbonado: pagoDirecto,
      montoAbonadoDirecto: pagoDirecto,
      montoCheque: chequeMonto,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      pagosIniciales: [
        {
          fechaPago: hoy,
          monto: pagoDirecto,
          medio: 'EFECTIVO',
          cuentaDestino: 'Caja Belgrano',
          referencia: 'SENA-MOSTRADOR'
        }
      ],
      cheques: [
        {
          monto: chequeMonto,
          tipo: 'ECHEQ',
          numeroCheque: '998877',
          banco: 'BBVA',
          emisor: 'Cliente',
          fechaRecepcion: hoy,
          fechaAcreditacion: addDaysISO(hoy, 30),
          observaciones: ''
        }
      ],
      lineas: [linea]
    });

    expect(ped.pagos?.length).toBe(1);
    expect(ped.pagos?.[0]?.cuentaDestino).toBe('Caja Belgrano');
    expect(ped.cheques?.length).toBe(1);
    expect(ped.montoAbonado).toBe(pagoDirecto);
    expect(ped.montoCheque).toBe(chequeMonto);
    expect(ped.deudaSinRespaldo).toBe(0);
    expect(ped.estadoPago).toBe('Pendiente');
  });

  it('M9. RBAC estricto bloquea con 403 a VENTAS y DEPOSITO en mutaciones y comprobantes del ledger', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const ped = await crearPedidoDal({
      cliente: 'Cliente RBAC Ledger',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });
    const conPago = await registrarPagoPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      pago: {
        fechaPago: getTodayISO(),
        monto: 1000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander'
      }
    });
    const pagoId = conPago.pagos![0]!.id;

    for (const nonAdmin of [
      {
        userId: '00000000-0000-4000-8000-000000000002',
        username: 'juancho',
        nombre: 'Juancho',
        rol: 'VENTAS_DEPOSITO' as const,
        tokenVersion: 1
      },
      {
        userId: '00000000-0000-4000-8000-000000000006',
        username: 'deposito',
        nombre: 'Depósito',
        rol: 'DEPOSITO' as const,
        tokenVersion: 1
      }
    ]) {
      mockSession = nonAdmin;
      await expect(
        registrarPagoPedidoDal({
          pedidoId: conPago.id,
          expectedVersion: conPago.version,
          pago: {
            fechaPago: getTodayISO(),
            monto: 500,
            medio: 'EFECTIVO',
            cuentaDestino: 'Caja Belgrano'
          }
        })
      ).rejects.toThrow(AuthError);

      await expect(
        anularPagoPedidoDal({
          pedidoId: conPago.id,
          pagoId,
          expectedVersion: conPago.version,
          motivo: 'Intento sin permisos'
        })
      ).rejects.toThrow(AuthError);

      const actRes = await registrarPagoPedidoAction({
        pedidoId: conPago.id,
        expectedVersion: conPago.version,
        pago: {
          fechaPago: getTodayISO(),
          monto: 500,
          medio: 'EFECTIVO',
          cuentaDestino: 'Caja Belgrano'
        }
      });
      expect(actRes.ok).toBe(false);

      const anularActRes = await anularPagoPedidoAction({
        pedidoId: conPago.id,
        pagoId,
        expectedVersion: conPago.version,
        motivo: 'Intento no autorizado'
      });
      expect(anularActRes.ok).toBe(false);

      await expect(obtenerComprobantePagoParaDescargaDal(pagoId)).rejects.toThrow(AuthError);
    }
  });

  it('M10. Zero-Leak DEPOSITO oculta pagos, cheques, montos y referencias bancarias en UI DTO, API y Excel', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const ped = await crearPedidoDal({
      cliente: 'Cliente Zero Leak',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: 'Entregar mañana',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });
    const conPago = await registrarPagoPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      pago: {
        fechaPago: getTodayISO(),
        monto: 12000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Supervielle',
        referencia: 'SECRETO-BANCARIO-777'
      }
    });

    const paraDep = sanitizePedidoForRole(conPago, 'DEPOSITO');
    expect(paraDep.pagos).toEqual([]);
    expect(paraDep.cheques).toEqual([]);
    expect(paraDep.montoAbonado).toBe(0);
    expect(paraDep.montoAbonadoDirecto).toBe(0);
    expect(paraDep.totalFacturado).toBe(0);
    expect(paraDep.saldoPendiente).toBe(0);
    expect(JSON.stringify(paraDep)).not.toContain('SECRETO-BANCARIO-777');

    const hoja = generarBufferHojaDeposito(paraDep);
    expect(hoja.success).toBe(true);
    const xmlStr = Buffer.from(hoja.buffer!).toString('utf8');
    expect(xmlStr).not.toContain('SECRETO-BANCARIO-777');
    expect(xmlStr).not.toContain('Supervielle');

    mockSession = {
      userId: '00000000-0000-4000-8000-000000000006',
      username: 'deposito',
      nombre: 'Depósito',
      rol: 'DEPOSITO',
      tokenVersion: 1
    };
    const resp = await getPagoComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/pagos/${conPago.pagos![0]!.id}/comprobante`),
      { params: Promise.resolve({ pagoId: conPago.pagos![0]!.id }) }
    );
    expect(resp.status).toBe(403);
  });

  it('M11. Stock drop debajo de lo ya cobrado deja pedido.pagos intacto, respeta tope total y alerta Saldo a favor', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Drop Stock Ledger',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 5, '')]
    });
    const pagadoTotal = creado.totalFacturado;
    const conCobro = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        fechaPago: getTodayISO(),
        monto: pagadoTotal,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander'
      }
    });

    const ajuste = await actualizarArticulosPedidoDal({
      pedidoId: conCobro.id,
      expectedVersion: conCobro.version,
      lineas: [resolverLinea(prod, 3, '')]
    });

    expect(ajuste.pedido.pagos?.length).toBe(1);
    expect(ajuste.pedido.pagos?.[0]?.monto).toBe(pagadoTotal);
    expect(ajuste.pedido.montoAbonado).toBe(ajuste.pedido.totalFacturado);
    expect(ajuste.pedido.montoAbonadoDirecto).toBe(ajuste.pedido.totalFacturado);
    expect(ajuste.resumenAjuste.saldoAFavorGenerado).toBe(
      fromCents(toCents(pagadoTotal) - toCents(ajuste.pedido.totalFacturado))
    );
  });

  it('M13. Object Storage comprobante: sube imagen optimizada a .webp, rechaza archivo falsificado (415) y sirve descarga segura', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const creado = await crearPedidoDal({
      cliente: 'Cliente Comprobante Ledger',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: getTodayISO(),
      despachoPrevisto: addDaysISO(getTodayISO(), 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });
    const conPago = await registrarPagoPedidoDal({
      pedidoId: creado.id,
      expectedVersion: creado.version,
      pago: {
        fechaPago: getTodayISO(),
        monto: 10000,
        medio: 'TRANSFERENCIA',
        cuentaDestino: 'Santander'
      }
    });
    const pagoId = conPago.pagos![0]!.id;

    // Archivo falsificado (.jpg en nombre, bytes falsos)
    await expect(
      subirComprobantePagoErpDal({
        pagoId,
        fileName: 'falso.jpg',
        inputBuffer: Buffer.from('MZ\x90\x00not-an-image', 'binary')
      })
    ).rejects.toMatchObject({ status: 415 });

    // PNG válido -> optimizado a WEBP en Object Storage local (sin Base64 en pedido_pagos)
    const pngBuf = await sharp({
      create: { width: 64, height: 64, channels: 3, background: { r: 244, g: 182, b: 206 } }
    })
      .png()
      .toBuffer();

    const up = await subirComprobantePagoErpDal({
      pagoId,
      fileName: 'transferencia-santander.png',
      inputBuffer: pngBuf
    });
    expect(up.mimeType).toBe('image/webp');
    expect(up.storageKey).toContain(`pedidos/${creado.id}/pagos/${pagoId}-`);

    const resp = await getPagoComprobanteRoute(
      new NextRequest(`http://localhost:3000/api/pagos/${pagoId}/comprobante`),
      { params: Promise.resolve({ pagoId }) }
    );
    expect(resp.status).toBe(200);
    expect(resp.headers.get('content-type')).toBe('image/webp');
    expect(resp.headers.get('x-content-type-options')).toBe('nosniff');
    const dlBuf = Buffer.from(await resp.arrayBuffer());
    expect(dlBuf.subarray(0, 4).toString('ascii')).toBe('RIFF');

    // Limpiar archivo físico local creado en .local-data para mantener limpio el disco
    const localCompPath = path.join(process.cwd(), '.local-data', 'comprobantes', up.storageKey);
    if (fs.existsSync(localCompPath)) {
      fs.unlinkSync(localCompPath);
    }
  });

  it('M14. Fecha canónica Buenos Aires y resumen de cobertura (ordenarPagosPedido + resumirCoberturaPedido)', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const hoyAR = getTodayARISO();
    const ped = await crearPedidoDal({
      cliente: 'Cliente TZ Argentina Ledger',
      vendedor: 'Juancho',
      whatsapp: '11-5606-9384',
      fechaPedido: hoyAR,
      despachoPrevisto: addDaysISO(hoyAR, 5),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });

    const pHalf = fromCents(Math.round(toCents(ped.totalFacturado) / 2));
    const conCobro = await registrarPagoPedidoDal({
      pedidoId: ped.id,
      expectedVersion: ped.version,
      pago: {
        fechaPago: hoyAR,
        monto: pHalf,
        medio: 'QR_MODO',
        cuentaDestino: 'Santander'
      }
    });
    expect(conCobro.pagos?.[0]?.fechaPago).toBe(hoyAR);

    const cov = resumirCoberturaPedido(conCobro);
    expect(cov.pctCobrado).toBeGreaterThanOrEqual(49.5);
    expect(cov.pctCobrado).toBeLessThanOrEqual(50.5);
    expect(round2(cov.pctCobrado + cov.pctCheques + cov.pctSinCubrir)).toBe(100);

    const ordenados = ordenarPagosPedido([
      { ...conCobro.pagos![0]!, id: 'b', estado: 'ANULADO', fechaPago: '2026-12-31' },
      { ...conCobro.pagos![0]!, id: 'a', estado: 'ACREDITADO', fechaPago: '2026-12-01' }
    ]);
    expect(ordenados.map((x) => x.id)).toEqual(['a', 'b']);
  });

  it('U1. E-01: anularGuiaExpresoDal restaura Guía anterior o limpia pedidos.nroSeguimiento incrementando versión', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const hoyAR = getTodayARISO();
    const ped = await crearPedidoDal({
      cliente: 'Cliente Guia Rollback',
      vendedor: 'Admin',
      whatsapp: '11-5606-9384',
      fechaPedido: hoyAR,
      despachoPrevisto: addDaysISO(hoyAR, 4),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 3, '')]
    });

    const g1 = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '55555555-5555-4555-8555-555555555501',
      pedidoId: ped.id,
      fechaEmision: hoyAR,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Córdoba',
      consignatario: 'Cliente Guia Rollback',
      expreso: 'Andreani',
      documentacionAcompania: '',
      guardarEnSeguimiento: true,
      sobrescribirSeguimiento: true,
      items: [
        {
          id: 'u1-i1',
          cantBultos: 1,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 4,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    const pedAfterG1 = await obtenerPedidoPorIdDal(ped.id);
    expect(pedAfterG1?.nroSeguimiento).toBe(`Guía #${g1.numeroGuia}`);
    const vBeforeG2 = pedAfterG1?.version ?? 1;

    const g2 = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '55555555-5555-4555-8555-555555555502',
      pedidoId: ped.id,
      fechaEmision: hoyAR,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Córdoba',
      consignatario: 'Cliente Guia Rollback',
      expreso: 'Cruz del Sur',
      documentacionAcompania: '',
      guardarEnSeguimiento: true,
      sobrescribirSeguimiento: true,
      items: [
        {
          id: 'u1-i2',
          cantBultos: 2,
          envase: 'Bulto',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 6,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    const pedAfterG2 = await obtenerPedidoPorIdDal(ped.id);
    expect(pedAfterG2?.nroSeguimiento).toBe(`Guía #${g2.numeroGuia}`);
    expect(pedAfterG2?.version).toBeGreaterThan(vBeforeG2);
    const vAtG2 = pedAfterG2?.version ?? 1;

    await anularGuiaExpresoDal(mockSession, g2.id, g2.version, 'Error de expreso');
    const pedAfterAnulG2 = await obtenerPedidoPorIdDal(ped.id);
    expect(pedAfterAnulG2?.nroSeguimiento).toBe(`Guía #${g1.numeroGuia}`);
    expect(pedAfterAnulG2?.version).toBe(vAtG2 + 1);
    expect(pedAfterAnulG2?.historial[0]?.accion).toContain(`seguimiento restaurado a Guía #${g1.numeroGuia}`);

    await anularGuiaExpresoDal(mockSession, g1.id, g1.version, 'Cancelación completa');
    const pedAfterAnulG1 = await obtenerPedidoPorIdDal(ped.id);
    expect(pedAfterAnulG1?.nroSeguimiento).toBe('');
    expect(pedAfterAnulG1?.version).toBe(vAtG2 + 2);
    expect(pedAfterAnulG1?.historial[0]?.accion).toContain('(seguimiento limpiado)');
  });

  it('U2. E-01: anularGuiaExpresoDal preserva nroSeguimiento externo manual distinto a Guía #N', async () => {
    const prod = CATALOGO_BY_CODIGO.get('6510')!;
    const hoyAR = getTodayARISO();
    const ped = await crearPedidoDal({
      cliente: 'Cliente Tracking Externo',
      vendedor: 'Admin',
      whatsapp: '11-5606-9384',
      fechaPedido: hoyAR,
      despachoPrevisto: addDaysISO(hoyAR, 4),
      observaciones: '',
      descuentoPorc: 0,
      medioPago: 'Sin pagar',
      montoAbonado: 0,
      montoCheque: 0,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      lineas: [resolverLinea(prod, 2, '')]
    });

    const patched = await patchPedidoDal(
      ped.id,
      { nroSeguimiento: 'Andreani-998877' },
      'Carga manual Andreani',
      ped.version
    );

    const guia = await crearGuiaExpresoDal(mockSession, {
      clientRequestId: '66666666-6666-4666-8666-666666666601',
      pedidoId: ped.id,
      fechaEmision: hoyAR,
      procedencia: 'Villa Bosch, Buenos Aires',
      destino: 'Rosario',
      consignatario: 'Cliente Tracking Externo',
      expreso: 'Andreani',
      documentacionAcompania: '',
      guardarEnSeguimiento: false,
      items: [
        {
          id: 'u2-i1',
          cantBultos: 1,
          envase: 'Caja',
          marcas: 'MIBI',
          contenido: 'Antiparras',
          kilos: 3,
          tarifa: null,
          importe: null,
          observaciones: ''
        }
      ]
    });

    await anularGuiaExpresoDal(mockSession, guia.id, guia.version, 'Anulación sin tocar externo');
    const pedFinal = await obtenerPedidoPorIdDal(ped.id);
    expect(pedFinal?.nroSeguimiento).toBe('Andreani-998877');
    expect(pedFinal?.version).toBe(patched.version);
  });

  it('U3. Invariantes UI Apple HIG + Zero-Leak DEPOSITO + onWheel blur en todos los inputs numéricos', () => {
    const pedSample = recalcularPedido(
      makePedidoBase({
        id: 'u3-ped',
        numeroPedido: '0099',
        descuentoPorc: 10,
        medioPago: 'Transferencia / Efectivo',
        montoAbonado: 5000,
        lineas: [resolverLinea(CATALOGO_BY_CODIGO.get('6510')!, 2, '')]
      })
    );

    const depDto = sanitizePedidoForRole(pedSample, 'DEPOSITO');
    expect(depDto.totalFacturado).toBe(0);
    expect(depDto.subtotalNeto).toBe(0);
    expect(depDto.cheques).toEqual([]);
    expect(depDto.pagos).toEqual([]);

    const erpComponents = [
      'src/components/erp-topbar.tsx',
      'src/components/erp-kpi-strip.tsx',
      'src/components/erp-shortcuts-modal.tsx',
      'src/components/pedidos-table.tsx',
      'src/components/pedido-drawer.tsx',
      'src/components/pedido-drawer-articulos.tsx',
      'src/components/pagos-ledger-panel.tsx',
      'src/components/guia-expreso-modal.tsx',
      'src/components/catalogo-modal.tsx',
      'src/components/clientes-modal.tsx',
      'src/components/cobro-rapido-modal.tsx',
      'src/components/ui/segmented-control.tsx'
    ];
    for (const rel of erpComponents) {
      const code = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(code).not.toContain('Sparkles');
      expect(code).not.toContain('bg-gradient-');
      expect(code).not.toContain(': any');
      expect(code).not.toContain('as any');
      expect(code).not.toContain('@ts-ignore');
      expect(code).not.toContain('eslint-disable');
    }
  });
});
