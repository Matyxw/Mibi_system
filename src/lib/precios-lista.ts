import { CATALOGO_EXTENDIDO_MIBI } from './catalogo-mibi';
import { fromCents, recalcularPedido, toCents } from './finanzas';
import type { EstadoPago, LineaPedido, Pedido } from './types';

export const LISTA_PRECIOS_VIGENTE_META = {
  numero: '006',
  fechaVigencia: '2026-12-01',
  etiqueta: 'Lista N. 006 (01/12/2026)',
  condicionIva: 'PRECIOS_MAS_IVA' as const
} as const;

export const PRECIOS_LISTA_006_DIC_2026: Readonly<Record<string, number>> = {
  // 1.1 Chalecos y Flotadores (9 grupos)
  '6508-6509': 26180,
  '6500-6501': 44730,
  '6502-6503': 46900,
  '6504-6505': 51270,
  '6562-6563': 51270,
  '6564-6565': 51270,
  '6566-6567': 51270,
  '6540-6568': 51270,
  '6541-6569': 51270,

  // 1.2 Antiparras y Máscaras Snorkel (9 grupos)
  '6510': 10450,
  '6511': 10450,
  '6512': 11820,
  '6513': 11820,
  '6528': 15460,
  '6536': 19640,
  '6537': 19640,
  '6594': 30910,
  '6595': 30910,

  // 1.3 Accesorios de Agua: Pañales, Zapatillas y Mochilas (18 grupos)
  '6570': 20000,
  '6571': 20000,
  '6572': 20000,
  '6573': 20000,
  '6574': 20000,
  '6575': 20000,
  '6576-6577': 18190,
  '6578-6579': 18190,
  '6580-6581': 18190,
  '6582-6583': 18190,
  '6584-6585': 18190,
  '6586-6587': 18190,
  '6588': 22730,
  '6589': 22730,
  '6590': 22730,
  '6591': 22730,
  '6592': 22730,
  '6593': 22730,

  // 1.4 Accesorios Varios: Pelelas y Packaging (5 grupos)
  '6610': 36370,
  '6611': 36370,
  '6612': 3300,
  '6613': 7700,
  '6614': 3850,

  // 1.5 Inflables y Flotadores (8 grupos)
  '6602': 33640,
  '6603': 33640,
  '6604': 30000,
  '6605': 30000,
  '6606': 40910,
  '6607': 40910,
  '6608': 31820,
  '6609': 32730
} as const;

const CODIGO_VARIANTE_A_GRUPO_OFICIAL = new Map<string, string>();
for (const prod of CATALOGO_EXTENDIDO_MIBI) {
  for (const variante of prod.variantes) {
    const codeNorm = variante.codigo.trim().toUpperCase();
    if (codeNorm && !CODIGO_VARIANTE_A_GRUPO_OFICIAL.has(codeNorm)) {
      CODIGO_VARIANTE_A_GRUPO_OFICIAL.set(codeNorm, prod.idGrupo);
    }
  }
}

export type ResolucionPrecioLista =
  | { matched: true; idGrupoOficial: string; precioNeto: number }
  | { matched: false };

export const resolverPrecioListaParaLinea = (
  linea: { idGrupo: string; desglose?: ReadonlyArray<{ codigo: string }> },
  listaPrecios: Readonly<Record<string, number>> = PRECIOS_LISTA_006_DIC_2026
): ResolucionPrecioLista => {
  const listaNorm = new Map<string, { idGrupoOficial: string; precioNeto: number }>();
  for (const [k, precio] of Object.entries(listaPrecios)) {
    const norm = k.trim().toUpperCase();
    if (norm && Number.isFinite(precio) && precio >= 0) {
      listaNorm.set(norm, { idGrupoOficial: k.trim(), precioNeto: fromCents(toCents(precio)) });
    }
  }

  const idGrupoNorm = linea.idGrupo.trim().toUpperCase();
  if (!idGrupoNorm) return { matched: false };

  const directo = listaNorm.get(idGrupoNorm);
  if (directo) {
    return {
      matched: true,
      idGrupoOficial: directo.idGrupoOficial,
      precioNeto: directo.precioNeto
    };
  }

  if (idGrupoNorm.startsWith('ADHOC-') || idGrupoNorm.startsWith('CUSTOM-')) {
    return { matched: false };
  }

  const grupoPorCodigoDirecto = CODIGO_VARIANTE_A_GRUPO_OFICIAL.get(idGrupoNorm);
  if (grupoPorCodigoDirecto) {
    const entry = listaNorm.get(grupoPorCodigoDirecto.trim().toUpperCase());
    if (entry) {
      return {
        matched: true,
        idGrupoOficial: entry.idGrupoOficial,
        precioNeto: entry.precioNeto
      };
    }
  }

  if (Array.isArray(linea.desglose)) {
    for (const item of linea.desglose) {
      const codNorm = item.codigo.trim().toUpperCase();
      if (!codNorm) continue;
      const grupoMapeado = CODIGO_VARIANTE_A_GRUPO_OFICIAL.get(codNorm);
      if (grupoMapeado) {
        const entry = listaNorm.get(grupoMapeado.trim().toUpperCase());
        if (entry) {
          return {
            matched: true,
            idGrupoOficial: entry.idGrupoOficial,
            precioNeto: entry.precioNeto
          };
        }
      }
    }
  }

  return { matched: false };
};

export interface RepreciarLineaDiff {
  idLinea: string;
  idGrupo: string;
  nombreProducto: string;
  cantidadTotal: number;
  precioAnterior: number;
  precioNuevo: number;
  subtotalAnterior: number;
  subtotalNuevo: number;
  motivo: 'ACTUALIZADA' | 'SIN_CAMBIO' | 'FUERA_DE_LISTA';
}

export interface RepreciarPedidoResult {
  pedidoId: string;
  numeroPedido: string;
  modificado: boolean;
  omitidoPorOverride: boolean;
  lineasActualizadasCount: number;
  lineasFueraDeLista: RepreciarLineaDiff[];
  lineasDiff: RepreciarLineaDiff[];
  totalAnterior: number;
  totalNuevo: number;
  diferenciaTotal: number;
  saldoAnterior: number;
  saldoNuevo: number;
  estadoPagoAnterior: EstadoPago;
  estadoPagoNuevo: EstadoPago;
  requiereRevisionCobranza: boolean;
  pedidoRecalculado: Pedido;
}

export const repreciarPedidoConLista = (
  pedido: Pedido,
  listaPrecios: Readonly<Record<string, number>> = PRECIOS_LISTA_006_DIC_2026
): RepreciarPedidoResult => {
  const tieneOverride =
    pedido.totalFacturadoOverride !== undefined && pedido.totalFacturadoOverride !== null;

  if (tieneOverride && pedido.lineas.length === 0) {
    return {
      pedidoId: pedido.id,
      numeroPedido: pedido.numeroPedido,
      modificado: false,
      omitidoPorOverride: true,
      lineasActualizadasCount: 0,
      lineasFueraDeLista: [],
      lineasDiff: [],
      totalAnterior: pedido.totalFacturado,
      totalNuevo: pedido.totalFacturado,
      diferenciaTotal: 0,
      saldoAnterior: pedido.saldoPendiente,
      saldoNuevo: pedido.saldoPendiente,
      estadoPagoAnterior: pedido.estadoPago,
      estadoPagoNuevo: pedido.estadoPago,
      requiereRevisionCobranza: false,
      pedidoRecalculado: pedido
    };
  }

  const lineasDiff: RepreciarLineaDiff[] = [];
  const lineasFueraDeLista: RepreciarLineaDiff[] = [];
  let lineasActualizadasCount = 0;

  const lineasNuevas: LineaPedido[] = pedido.lineas.map((linea) => {
    const qty = Math.max(0, Math.trunc(linea.cantidadTotal));
    const precioAnterior = fromCents(toCents(linea.precioUnitarioNeto));
    const subtotalAnterior = fromCents(toCents(precioAnterior) * qty);
    const res = resolverPrecioListaParaLinea(linea, listaPrecios);

    if (!res.matched) {
      const diff: RepreciarLineaDiff = {
        idLinea: linea.idLinea,
        idGrupo: linea.idGrupo,
        nombreProducto: linea.nombreProducto,
        cantidadTotal: qty,
        precioAnterior,
        precioNuevo: precioAnterior,
        subtotalAnterior,
        subtotalNuevo: subtotalAnterior,
        motivo: 'FUERA_DE_LISTA'
      };
      lineasDiff.push(diff);
      lineasFueraDeLista.push(diff);
      return linea;
    }

    const precioNuevo = res.precioNeto;
    const subtotalNuevo = fromCents(toCents(precioNuevo) * qty);
    const cambio = toCents(precioNuevo) !== toCents(precioAnterior);

    if (cambio) {
      lineasActualizadasCount += 1;
    }

    lineasDiff.push({
      idLinea: linea.idLinea,
      idGrupo: linea.idGrupo,
      nombreProducto: linea.nombreProducto,
      cantidadTotal: qty,
      precioAnterior,
      precioNuevo,
      subtotalAnterior,
      subtotalNuevo,
      motivo: cambio ? 'ACTUALIZADA' : 'SIN_CAMBIO'
    });

    return cambio ? { ...linea, precioUnitarioNeto: precioNuevo } : linea;
  });

  if (lineasActualizadasCount === 0) {
    return {
      pedidoId: pedido.id,
      numeroPedido: pedido.numeroPedido,
      modificado: false,
      omitidoPorOverride: false,
      lineasActualizadasCount: 0,
      lineasFueraDeLista,
      lineasDiff,
      totalAnterior: pedido.totalFacturado,
      totalNuevo: pedido.totalFacturado,
      diferenciaTotal: 0,
      saldoAnterior: pedido.saldoPendiente,
      saldoNuevo: pedido.saldoPendiente,
      estadoPagoAnterior: pedido.estadoPago,
      estadoPagoNuevo: pedido.estadoPago,
      requiereRevisionCobranza: false,
      pedidoRecalculado: pedido
    };
  }

  const pedidoRecalculado = recalcularPedido({
    ...pedido,
    lineas: lineasNuevas
  });

  const totalAnteriorCents = toCents(pedido.totalFacturado);
  const totalNuevoCents = toCents(pedidoRecalculado.totalFacturado);
  const diferenciaTotal = fromCents(totalNuevoCents - totalAnteriorCents);

  const abonadoPrevioCents = toCents(pedido.montoAbonado);
  const chequePrevioCents = toCents(pedido.montoCheque);

  if (
    abonadoPrevioCents > totalNuevoCents ||
    abonadoPrevioCents + chequePrevioCents > totalNuevoCents ||
    toCents(pedidoRecalculado.montoAbonado) > totalNuevoCents ||
    toCents(pedidoRecalculado.montoAbonado) + toCents(pedidoRecalculado.montoCheque) > totalNuevoCents ||
    totalNuevoCents < 0 ||
    toCents(pedidoRecalculado.saldoPendiente) < 0
  ) {
    throw new Error(
      `Invariante contable violado al repreciar pedido #${pedido.numeroPedido}: abonado=${pedido.montoAbonado}, cheque=${pedido.montoCheque}, total=${pedidoRecalculado.totalFacturado}`
    );
  }

  const teniaCobrosOCheques =
    toCents(pedido.montoAbonado) > 0 ||
    toCents(pedido.montoAbonadoDirecto ?? 0) > 0 ||
    toCents(pedido.montoCheque) > 0 ||
    (Array.isArray(pedido.cheques) && pedido.cheques.some((c) => c.estado !== 'RECHAZADO'));

  const cambioTotal = totalNuevoCents !== totalAnteriorCents;
  const requiereRevisionCobranza = (cambioTotal && teniaCobrosOCheques) || tieneOverride;

  return {
    pedidoId: pedido.id,
    numeroPedido: pedido.numeroPedido,
    modificado: true,
    omitidoPorOverride: false,
    lineasActualizadasCount,
    lineasFueraDeLista,
    lineasDiff,
    totalAnterior: pedido.totalFacturado,
    totalNuevo: pedidoRecalculado.totalFacturado,
    diferenciaTotal,
    saldoAnterior: pedido.saldoPendiente,
    saldoNuevo: pedidoRecalculado.saldoPendiente,
    estadoPagoAnterior: pedido.estadoPago,
    estadoPagoNuevo: pedidoRecalculado.estadoPago,
    requiereRevisionCobranza,
    pedidoRecalculado
  };
};
