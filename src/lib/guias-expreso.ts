import { fromCents, getTodayISO, round2, toCents } from './finanzas';
import { formatearCuit } from './import/numeros';
import type {
  ClientePublicoDTO,
  GuiaExpresoItem,
  GuiaExpresoRecord,
  LineaPedido,
  UltimaGuiaClienteRecall
} from './types';

export const GUIA_MIBI_EMISOR = {
  marca: 'MIBI',
  domicilio: 'Jose Maria Bosch 1347 / Villa Bosch (B1682MP) BS.AS',
  webYTel: 'WWW.MIBI.COM.AR / TEL: 011 56069384',
  cuitEIngBrutos: 'CUIT: 27-31098659-9 / ING. BRUTOS: 902-2731098659-9',
  inicioActividades: 'INICIO DE ACTIVIDADES 11/2024',
  condicionIva: 'IVA RESPONSABLE INSCRIPTO',
  procedenciaDefault: 'Villa Bosch, Buenos Aires',
  remitenteRotulo: 'MIBI · Jose Maria Bosch 1347, Villa Bosch · Tel: 011-5606-9384',
  pieWeb: 'WWW.MIBI.COM.AR'
} as const;

export const EXPRESOS_SUGERIDOS = [
  'Vía Cargo',
  'Cruz del Sur',
  'Andreani',
  'OCA',
  'Expreso Demonte',
  'Expreso Luján',
  'Expreso Lancioni',
  'Transporte Snaider',
  'Buspack',
  'Integral Pack',
  'Expreso Brio',
  'Retiro en depósito'
] as const;

export const ENVASES_SUGERIDOS = ['Caja', 'Bolsa', 'Bulto', 'Paquete', 'Pallet'] as const;

const createLocalItemId = (): string => {
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.randomUUID) {
    return globalThis.crypto.randomUUID();
  }
  return `item-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

/** Formatea un número correlativo de guía en mínimo 5 dígitos ("00001"). */
export const formatNumeroGuia = (n: number): string => {
  const safe = Number.isFinite(n) ? Math.max(0, Math.trunc(n)) : 0;
  return String(safe).padStart(5, '0');
};

/** Descompone una fecha YYYY-MM-DD sin conversión Date/UTC para evitar drift de huso horario. */
export const parseFechaGuiaPartes = (
  fechaISO: string
): { dia: string; mes: string; anio: string } => {
  const trimmed = (fechaISO ?? '').trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) {
    return { dia: '', mes: '', anio: '' };
  }
  return {
    dia: match[3] ?? '',
    mes: match[2] ?? '',
    anio: match[1] ?? ''
  };
};

export const formatFechaRecepcionGuia = (fechaISO: string | null | undefined): string => {
  if (!fechaISO) return '';
  const { dia, mes, anio } = parseFechaGuiaPartes(fechaISO);
  if (!dia || !mes || !anio) return '';
  return `${dia}/${mes}/${anio}`;
};

export interface TotalesGuiaResult {
  totalBultos: number;
  totalKilos: number;
  totalImporte: number | null;
}

/** Calcula totales de bultos (entero), kilos (centésimas enteras) e importe (centavos enteros). */
export const calcularTotalesGuia = (
  items: ReadonlyArray<GuiaExpresoItem>
): TotalesGuiaResult => {
  let totalBultos = 0;
  let totalKilosCentesimas = 0;
  let totalImporteCents = 0;
  let tieneImporte = false;

  for (const item of items) {
    const bultos = Number.isFinite(item.cantBultos) ? Math.max(0, Math.trunc(item.cantBultos)) : 0;
    totalBultos += bultos;

    if (item.kilos !== null && Number.isFinite(item.kilos) && item.kilos > 0) {
      totalKilosCentesimas += Math.round(item.kilos * 100);
    }

    if (item.importe !== null && Number.isFinite(item.importe) && item.importe >= 0) {
      tieneImporte = true;
      totalImporteCents += toCents(item.importe);
    }
  }

  return {
    totalBultos,
    totalKilos: Math.trunc(totalKilosCentesimas) / 100,
    totalImporte: tieneImporte ? fromCents(totalImporteCents) : null
  };
};

/** Calcula el seguro sobre valor declarado operando exclusivamente en centavos enteros. */
export const calcularSeguroPorcentaje = (
  valorDeclarado: number | null,
  porcentaje: number
): number | null => {
  if (
    valorDeclarado === null ||
    !Number.isFinite(valorDeclarado) ||
    valorDeclarado <= 0 ||
    !Number.isFinite(porcentaje) ||
    porcentaje < 0
  ) {
    return null;
  }
  const baseCents = toCents(valorDeclarado);
  const bps = Math.round(porcentaje * 100);
  const seguroCents = Math.round((baseCents * bps) / 10000);
  return fromCents(seguroCents);
};

/** Detecta comprobantes AFIP en observaciones del pedido y arma documentación de despacho. */
export const extraerDocumentacionDesdePedido = (pedido: {
  numeroPedido: string;
  observaciones?: string;
}): string => {
  const refPedido = pedido.numeroPedido.trim() ? `Pedido #${pedido.numeroPedido.trim()}` : '';
  const obs = (pedido.observaciones ?? '').trim();

  const matchConPrefijo = obs.match(/Factura\s+([ABC])\s+(\d{4,5}-\d{6,8})/i);
  if (matchConPrefijo) {
    const letra = (matchConPrefijo[1] ?? '').toUpperCase();
    const nro = matchConPrefijo[2] ?? '';
    const factura = `Factura ${letra} ${nro}`;
    return refPedido ? `${factura} · ${refPedido}` : factura;
  }

  const matchNumeroSolo = obs.match(/\b(\d{4,5}-\d{8})\b/);
  if (matchNumeroSolo) {
    const factura = `Factura ${matchNumeroSolo[1]}`;
    return refPedido ? `${factura} · ${refPedido}` : factura;
  }

  return refPedido;
};

const RUBRO_TITULO_MAP: Readonly<Record<string, string>> = {
  CHALECOS: 'Chalecos',
  FLOTADORES: 'Flotadores',
  ANTIPARRAS: 'Antiparras',
  SNORKEL: 'Snorkel',
  PAÑALES: 'Pañales',
  PANALES: 'Pañales',
  ZAPATILLAS: 'Zapatillas',
  MOCHILAS: 'Mochilas',
  PONCHOS: 'Ponchos',
  TOALLAS: 'Toallas',
  PILUSOS: 'Pilusos',
  GORRAS: 'Gorras',
  INFLABLES: 'Inflables',
  PELELAS: 'Pelelas',
  PACKAGING: 'Packaging'
};

const formatRubroCorto = (raw: string): string => {
  const clean = raw.trim();
  if (!clean) return 'Varios';
  const upper = clean.toUpperCase();
  if (RUBRO_TITULO_MAP[upper]) return RUBRO_TITULO_MAP[upper];
  return clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
};

/** Resume rubros y unidades totales del pedido sin exponer montos. */
export const resumirContenidoDesdePedido = (pedido: {
  lineas: ReadonlyArray<Pick<LineaPedido, 'rubro' | 'cantidadTotal'>>;
}): string => {
  if (!pedido.lineas || pedido.lineas.length === 0) {
    return 'Artículos infantiles Mibi';
  }
  const rubros: string[] = [];
  const seen = new Set<string>();
  let unidades = 0;

  for (const linea of pedido.lineas) {
    unidades += Math.max(0, Math.trunc(linea.cantidadTotal || 0));
    const r = formatRubroCorto(linea.rubro);
    if (!seen.has(r)) {
      seen.add(r);
      rubros.push(r);
    }
  }

  const visibles = rubros.slice(0, 4).join(', ');
  const extra = rubros.length > 4 ? ` +${rubros.length - 4}` : '';
  return `Artículos infantiles Mibi (${visibles}${extra} · ${unidades} u.)`;
};

export interface ConstruirBorradorGuiaInput {
  pedido: {
    id: string;
    numeroPedido: string;
    cliente: string;
    transporte: string;
    observaciones: string;
    clienteId?: string | null;
    totalFacturado: number;
    lineas: ReadonlyArray<Pick<LineaPedido, 'rubro' | 'cantidadTotal'>>;
  };
  cliente?: ClientePublicoDTO | null;
  ultimaGuiaCliente?: UltimaGuiaClienteRecall | null;
  ocultarMontos?: boolean;
  fechaHoyISO?: string;
}

export interface BorradorGuiaExpreso {
  pedidoId: string | null;
  numeroPedidoRef: string;
  clienteId: string | null;
  fechaEmision: string;
  procedencia: string;
  destino: string;
  consignatario: string;
  expreso: string;
  documentacionAcompania: string;
  items: GuiaExpresoItem[];
  valorDeclarado: number | null;
  importeSeguro: number | null;
  fechaRecepcion: string | null;
  observacionesGenerales: string;
  recallAplicado: boolean;
}

const buildDestinoDesdeCliente = (c: ClientePublicoDTO): string => {
  const calle = (c.domicilioEntrega || c.domicilioFiscal || '').trim();
  const partes = [calle, c.localidad.trim(), c.provincia.trim()].filter(Boolean);
  return partes.join(', ');
};

const buildConsignatarioDesdeCliente = (c: ClientePublicoDTO): string => {
  const razon = c.razonSocial.trim();
  const fantasia = c.nombreFantasia.trim();
  const cuitFmt = c.cuit.trim() ? `CUIT ${formatearCuit(c.cuit)}` : '';
  const nombre =
    razon && fantasia && razon.toLowerCase() !== fantasia.toLowerCase()
      ? `${razon} (${fantasia})`
      : razon || fantasia;
  return [nombre, cuitFmt].filter(Boolean).join(' · ');
};

/** Construye un borrador inicial inteligente con cascada Cliente -> Última Guía -> Pedido. */
export const construirBorradorGuiaDesdePedido = ({
  pedido,
  cliente = null,
  ultimaGuiaCliente = null,
  ocultarMontos = false,
  fechaHoyISO = getTodayISO()
}: ConstruirBorradorGuiaInput): BorradorGuiaExpreso => {
  const destinoCliente = cliente ? buildDestinoDesdeCliente(cliente) : '';
  const destinoRecall = ultimaGuiaCliente?.destino?.trim() ?? '';
  const destino = destinoCliente || destinoRecall;

  const consignatarioCliente = cliente ? buildConsignatarioDesdeCliente(cliente) : '';
  const consignatarioRecall = ultimaGuiaCliente?.consignatario?.trim() ?? '';
  const consignatario = consignatarioCliente || consignatarioRecall || pedido.cliente.trim();

  const expreso =
    pedido.transporte.trim() ||
    cliente?.transporteHabitual?.trim() ||
    ultimaGuiaCliente?.expreso?.trim() ||
    '';

  const envase = ultimaGuiaCliente?.envaseHabitual?.trim() || 'Caja';
  const documentacionAcompania = extraerDocumentacionDesdePedido(pedido);
  const marcas = pedido.numeroPedido.trim() ? `MIBI / #${pedido.numeroPedido.trim()}` : 'MIBI';

  const recallAplicado = Boolean(
    ultimaGuiaCliente &&
      ((!destinoCliente && destinoRecall) ||
        (!consignatarioCliente && consignatarioRecall) ||
        (!pedido.transporte.trim() && !cliente?.transporteHabitual?.trim() && ultimaGuiaCliente.expreso?.trim()) ||
        Boolean(ultimaGuiaCliente.envaseHabitual?.trim()))
  );

  return {
    pedidoId: pedido.id,
    numeroPedidoRef: pedido.numeroPedido,
    clienteId: pedido.clienteId ?? cliente?.id ?? null,
    fechaEmision: fechaHoyISO,
    procedencia: GUIA_MIBI_EMISOR.procedenciaDefault,
    destino,
    consignatario,
    expreso,
    documentacionAcompania,
    items: [
      {
        id: createLocalItemId(),
        cantBultos: 1,
        envase,
        marcas,
        contenido: resumirContenidoDesdePedido(pedido),
        kilos: null,
        tarifa: null,
        importe: null,
        observaciones: ''
      }
    ],
    valorDeclarado:
      ocultarMontos || pedido.totalFacturado <= 0 ? null : round2(pedido.totalFacturado),
    importeSeguro: null,
    fechaRecepcion: null,
    observacionesGenerales: '',
    recallAplicado
  };
};

export interface RotuloBultoDTO {
  numeroGuia: string;
  numeroPedidoRef: string;
  bultoIndice: number;
  totalBultos: number;
  expreso: string;
  consignatario: string;
  destino: string;
  procedencia: string;
  fechaEmision: string;
  envase: string;
  marcas: string;
  contenido: string;
}

const MAX_ROTULOS_POR_GUIA = 200;

/** Genera 1..N rótulos físicos individuales de bultos (BULTO i DE N) sin ningún dato monetario. */
export const construirRotulosBultos = (
  guia: Pick<
    GuiaExpresoRecord,
    | 'numeroGuia'
    | 'consignatario'
    | 'destino'
    | 'expreso'
    | 'procedencia'
    | 'fechaEmision'
    | 'numeroPedidoRef'
    | 'items'
    | 'totalBultos'
  >
): RotuloBultoDTO[] => {
  const totalReal = Math.max(
    0,
    Math.min(MAX_ROTULOS_POR_GUIA, Math.trunc(guia.totalBultos || 0))
  );
  if (totalReal === 0) return [];

  const rotulos: RotuloBultoDTO[] = [];
  for (const item of guia.items) {
    const qty = Math.max(0, Math.trunc(item.cantBultos || 0));
    for (let i = 0; i < qty && rotulos.length < totalReal; i += 1) {
      rotulos.push({
        numeroGuia: guia.numeroGuia,
        numeroPedidoRef: guia.numeroPedidoRef,
        bultoIndice: rotulos.length + 1,
        totalBultos: totalReal,
        expreso: guia.expreso,
        consignatario: guia.consignatario,
        destino: guia.destino,
        procedencia: guia.procedencia,
        fechaEmision: guia.fechaEmision,
        envase: item.envase || 'Bulto',
        marcas: item.marcas || 'MIBI',
        contenido: item.contenido || ''
      });
    }
  }

  while (rotulos.length < totalReal) {
    const fallbackItem = guia.items[0];
    rotulos.push({
      numeroGuia: guia.numeroGuia,
      numeroPedidoRef: guia.numeroPedidoRef,
      bultoIndice: rotulos.length + 1,
      totalBultos: totalReal,
      expreso: guia.expreso,
      consignatario: guia.consignatario,
      destino: guia.destino,
      procedencia: guia.procedencia,
      fechaEmision: guia.fechaEmision,
      envase: fallbackItem?.envase || 'Bulto',
      marcas: fallbackItem?.marcas || 'MIBI',
      contenido: fallbackItem?.contenido || ''
    });
  }

  return rotulos;
};

/** Genera un nombre de archivo seguro para impresión/descarga PDF en Windows/macOS. */
export const buildNombreArchivoPdfGuia = (
  numeroGuia: string,
  consignatario: string,
  tipo: 'guia' | 'rotulos' = 'guia'
): string => {
  const prefix = tipo === 'rotulos' ? 'Rotulos_Bultos_MIBI' : 'Guia_Expreso_MIBI';
  const numClean =
    numeroGuia
      .trim()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-zA-Z0-9_-]+/g, '') || 'BORRADOR';

  const destClean = consignatario
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);

  return destClean ? `${prefix}_${numClean}_${destClean}` : `${prefix}_${numClean}`;
};
