import { CATALOGO_EXTENDIDO_BY_GRUPO } from './catalogo-mibi';
import { formatARS, formatShortDate, toCents } from './finanzas';
import type { CuentaCorrienteCliente } from './tesoreria';
import { formatDateAR, getTodayARISO } from './tiempo-ar';
import type {
  ChequePedido,
  GuiaExpresoRecord,
  LineaPedido,
  Pedido,
  ProductoCatalogo,
  ResumenAjusteArticulos
} from './types';

export const generarMensajeWhatsApp = (
  cliente: string,
  numeroPedido: string,
  lineas: ReadonlyArray<LineaPedido>,
  catalogoExtra: ReadonlyArray<ProductoCatalogo> = []
): string => {
  const pendientes = lineas.filter((l) => l.requiereRevision || l.estado !== 'OK');
  if (pendientes.length === 0) return '';

  const extraByGrupo = new Map<string, ProductoCatalogo>();
  for (const p of catalogoExtra) {
    extraByGrupo.set(p.idGrupo, p);
  }

  const lista = pendientes
    .map((l) => {
      const prod = extraByGrupo.get(l.idGrupo) ?? CATALOGO_EXTENDIDO_BY_GRUPO.get(l.idGrupo);
      const variantes = prod ? prod.variantes : l.desglose;
      const opciones = variantes.map((v) => `${v.etiqueta} (${v.codigo})`).join(' / ');
      return `• ${l.nombreProducto} — ${l.cantidadTotal} u. (elegir entre: ${opciones})`;
    })
    .join('\n');

  const saludo = cliente ? `¡Hola ${cliente}!` : '¡Hola!';
  const ref = numeroPedido ? ` por tu pedido #${numeroPedido}` : ' por tu pedido';
  return `${saludo} Te escribimos de Mibi®${ref}.\n\nPara pasarlo a depósito sin errores, nos falta confirmar talle o color en:\n\n${lista}\n\nApenas nos confirmes esas cantidades lo dejamos listo para armar. ¡Muchas gracias!`;
};

export const generarMensajeDespachoWhatsApp = (
  pedido: Pick<Pedido, 'cliente' | 'numeroPedido' | 'transporte' | 'nroSeguimiento'>
): string => {
  const transporte = pedido.transporte.trim();
  const guia = pedido.nroSeguimiento.trim();
  if (!transporte || !guia) return '';
  return `¡Hola ${pedido.cliente}! Tu pedido #${pedido.numeroPedido} de Mibi® ya fue despachado por ${transporte}. Guía de seguimiento: ${guia}`;
};

export const generarMensajeGuiaExpresoWhatsApp = (
  guia: Pick<
    GuiaExpresoRecord,
    | 'numeroGuia'
    | 'consignatario'
    | 'expreso'
    | 'destino'
    | 'totalBultos'
    | 'totalKilos'
    | 'documentacionAcompania'
    | 'numeroPedidoRef'
  >
): string => {
  const destinatario = guia.consignatario.trim();
  const saludo = destinatario ? `¡Hola ${destinatario}!` : '¡Hola!';
  const ref = guia.numeroPedidoRef.trim() ? ` (Pedido #${guia.numeroPedidoRef.trim()})` : '';
  const expreso = guia.expreso.trim() || 'Expreso a confirmar';
  const destino = guia.destino.trim();
  const kilosPart = guia.totalKilos > 0 ? ` · ${guia.totalKilos} kg` : '';
  const docPart = guia.documentacionAcompania.trim()
    ? `\n• Documentación: ${guia.documentacionAcompania.trim()}`
    : '';
  const destinoPart = destino ? `\n• Destino: ${destino}` : '';

  return `${saludo} Te confirmamos el despacho desde Mibi®${ref}.\n\n• Guía N°: ${guia.numeroGuia}\n• Expreso: ${expreso}\n• Bultos: ${guia.totalBultos}${kilosPart}${destinoPart}${docPart}\n\n¡Muchas gracias!`;
};

export const generarMensajeAjusteStockWhatsApp = (
  pedido: Pick<Pedido, 'cliente' | 'numeroPedido' | 'totalFacturado' | 'saldoPendiente'>,
  resumenAjuste: ResumenAjusteArticulos
): string => {
  const saludo = pedido.cliente.trim() ? `¡Hola ${pedido.cliente.trim()}!` : '¡Hola!';
  const bullets = resumenAjuste.cambios
    .map((c) => {
      const detalle = c.detalle ? ` (${c.detalle})` : '';
      if (c.tipo === 'quitado') {
        return `• ${c.nombreProducto}${detalle}: quitado por falta de stock`;
      }
      if (c.tipo === 'agregado') {
        return `• ${c.nombreProducto}${detalle}: agregado (${c.cantidadNueva} u.)`;
      }
      return `• ${c.nombreProducto}${detalle}: de ${c.cantidadAnterior} a ${c.cantidadNueva} u.`;
    })
    .join('\n');

  const partesSaldo: string[] = [];
  if (resumenAjuste.saldoAFavorGenerado > 0.005) {
    partesSaldo.push(`Saldo a favor: ${formatARS(resumenAjuste.saldoAFavorGenerado)}`);
  } else if (pedido.saldoPendiente > 0.005) {
    partesSaldo.push(`Saldo pendiente: ${formatARS(pedido.saldoPendiente)}`);
  }
  const suffixSaldo = partesSaldo.length > 0 ? ` (${partesSaldo.join(' · ')})` : '';
  const cuerpoLista = bullets ? `\n\n${bullets}` : '';

  return `${saludo} Te escribimos de Mibi® por tu pedido #${pedido.numeroPedido}. Te avisamos que ajustamos las cantidades según disponibilidad de stock:${cuerpoLista}\n\nEl nuevo total actualizado quedó en ${formatARS(resumenAjuste.totalNuevo)}${suffixSaldo}. ¿Te parece bien que avancemos así? ¡Muchas gracias!`;
};

export const generarMensajeChequesDeclaradosClienteWhatsApp = (params: {
  nombreFantasia: string;
  numeroPedido: string;
  cheques: ReadonlyArray<Pick<ChequePedido, 'tipo' | 'monto' | 'fechaAcreditacion' | 'numeroCheque'>>;
}): string => {
  const detalle = params.cheques
    .map((c, idx) => {
      const mod = c.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque físico';
      const nro = c.numeroCheque ? ` N° ${c.numeroCheque}` : '';
      return `• ${idx + 1}) ${mod}${nro}: ${formatARS(c.monto)} (vto. ${formatShortDate(c.fechaAcreditacion)})`;
    })
    .join('\n');
  return `¡Hola Mibi! Soy ${params.nombreFantasia}. Ya confirmé el pedido #${params.numeroPedido} y declaré los siguientes cheques:\n\n${detalle}\n\nAvisanos por favor cuando los reciban. ¡Muchas gracias!`;
};

export const generarMensajeReclamoChequesWhatsApp = (
  pedido: Pick<Pedido, 'cliente' | 'numeroPedido' | 'cheques'>
): string => {
  const saludo = pedido.cliente.trim() ? `¡Hola ${pedido.cliente.trim()}!` : '¡Hola!';
  const pendientes = (pedido.cheques ?? []).filter((c) => c.estado === 'POR_RECIBIR');
  const lista = pendientes
    .map((c, idx) => {
      const mod = c.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque físico';
      return `• ${idx + 1}) ${mod} por ${formatARS(c.monto)} (vto. ${formatShortDate(c.fechaAcreditacion)})`;
    })
    .join('\n');
  const bloque = lista ? `\n\n${lista}` : '';
  return `${saludo} Te escribimos de Administración de Mibi® por tu pedido #${pedido.numeroPedido}.\n\nTodavía nos figura pendiente de recibir el envío/emisión de tus cheques para poder pasar el pedido a Depósito:${bloque}\n\nSi ya los emitiste o despachaste, por favor compartinos el comprobante o número desde tu cuenta. ¡Muchas gracias!`;
};

export const buildWhatsAppUrl = (telefonoRaw: string, mensaje: string): string | null => {
  const texto = mensaje.trim();
  if (!texto) return null;

  let digits = telefonoRaw.replace(/\D+/g, '');
  if (!digits) return null;

  if (digits.startsWith('00')) {
    digits = digits.slice(2);
  } else if (digits.startsWith('0')) {
    digits = digits.slice(1);
  }

  if (digits.length === 10) {
    digits = `549${digits}`;
  } else if (digits.length === 12 && digits.startsWith('54') && !digits.startsWith('549')) {
    digits = `549${digits.slice(2)}`;
  }

  if (digits.length < 10) return null;
  return `https://wa.me/${digits}?text=${encodeURIComponent(texto)}`;
};

export const generarMensajeEstadoCuentaWhatsApp = (
  cuenta: CuentaCorrienteCliente,
  fechaHoyAR: string = getTodayARISO()
): string => {
  const nombre = cuenta.nombreVisible.trim() || 'cliente';
  const saludo = `¡Hola ${nombre}! Te enviamos el resumen de tu cuenta corriente en Mibi® al ${formatDateAR(fechaHoyAR)}.`;

  const abiertos = cuenta.pedidos.filter(
    (p) => toCents(p.saldoPendiente) > 0 || toCents(p.deudaSinRespaldo) > 0
  );
  const ordenados = [...abiertos].sort((a, b) => a.fechaPedido.localeCompare(b.fechaPedido));
  const mostrados = ordenados.slice(0, 12);

  const lineas = mostrados.map((p) => {
    const fecha = formatShortDate(p.fechaPedido);
    const partes: string[] = [];
    if (toCents(p.deudaSinRespaldo) > 0) {
      partes.push(`Saldo sin cubrir: ${formatARS(p.deudaSinRespaldo)}`);
    }
    if (toCents(p.montoCheque) > 0) {
      partes.push(`En cheques: ${formatARS(p.montoCheque)}`);
    }
    const detalle = partes.length > 0 ? partes.join(' · ') : `Pendiente: ${formatARS(p.saldoPendiente)}`;
    return `• Pedido #${p.numeroPedido} (${fecha}) — ${detalle}`;
  });

  const extraCount = ordenados.length - mostrados.length;
  if (extraCount > 0) {
    lineas.push(`• ... y ${extraCount} pedido${extraCount === 1 ? '' : 's'} abierto${extraCount === 1 ? '' : 's'} más.`);
  }

  const cuerpoPedidos =
    lineas.length > 0
      ? `\n\nDetalle de pedidos abiertos:\n${lineas.join('\n')}`
      : '\n\nNo registrás pedidos con saldo abierto a la fecha.';

  const resumenTotales: string[] = [];
  if (toCents(cuenta.totalEnChequesPendientes) > 0) {
    resumenTotales.push(`• Total en cheques en cartera: ${formatARS(cuenta.totalEnChequesPendientes)}`);
  }
  resumenTotales.push(`• Saldo neto sin cubrir: ${formatARS(cuenta.totalSinCubrir)}`);

  return `${saludo}${cuerpoPedidos}\n\n${resumenTotales.join('\n')}\n\nMIBI · Ciudad de la Paz 2467, Belgrano, CABA · WhatsApp 11-5606-9384`;
};
