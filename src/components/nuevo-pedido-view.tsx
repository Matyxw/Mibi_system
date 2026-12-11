'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Edit3,
  FileSpreadsheet,
  Info,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { crearProductoCatalogoAction } from '@/app/actions/catalogo-actions';
import { VENDEDORES_MIBI } from '@/lib/catalogo-mibi';
import {
  aplicarLineaAlBorrador,
  aplicarResolucionLinea,
  crearLineasEjemploLista006,
  normalizarTexto,
  resolverLinea,
  sugerirProductosCercanos
} from '@/lib/excel-parser';
import {
  CUENTAS_DESTINO_PAGO,
  MEDIOS_PAGO_LEDGER_LABELS,
  addDaysISO,
  formatARS,
  formatARSCompacto,
  formatShortDate,
  fromCents,
  getTodayISO,
  round2,
  toCents
} from '@/lib/finanzas';
import { detectarPedidoDuplicado } from '@/lib/import/anti-duplicado';
import { analizarPlanillaAsync } from '@/lib/import/analizar-planilla';
import { buildWhatsAppUrl, generarMensajeWhatsApp } from '@/lib/whatsapp';
import type {
  AdvertenciaExcel,
  AvisoPrecioExcel,
  CampoAutocompletadoImport,
  ChequeInput,
  ClienteConocido,
  ControlImportacionBorrador,
  CorreccionAutomatica,
  CuentaDestinoPago,
  DatosClienteDetectados,
  DesgloseVariante,
  LineaPedido,
  MedioPago,
  MedioPagoLedger,
  PagoPedidoInput,
  Pedido,
  ProductoCatalogo,
  ProductoCustomRecord,
  ResultadoAnalisisArchivo,
  ToneStatus
} from '@/lib/types';
import { ChequesEditor } from './cheques-editor';
import { SegmentedControl } from './ui/segmented-control';
import { PanelVerificacionImportacion } from './import/panel-verificacion-importacion';
import { VisorReferencia } from './import/visor-referencia';

export interface FormNuevoPedidoState {
  cliente: string;
  vendedor: string;
  whatsapp: string;
  fechaPedido: string;
  despachoPrevisto: string;
  observaciones: string;
  descuentoPorc: number;
  pagoTipo: MedioPago;
  montoAbonadoInput: string;
  montoChequeInput: string;
  fechaRecepcionCheque: string;
  fechaAcreditacionCheque: string;
  detalleCheque: string;
  cheques: ChequeInput[];
  pagosIniciales?: PagoPedidoInput[];
}

export const crearFormInicial = (): FormNuevoPedidoState => {
  const hoy = getTodayISO();
  return {
    cliente: '',
    vendedor: 'Juancho',
    whatsapp: '',
    fechaPedido: hoy,
    despachoPrevisto: addDaysISO(hoy, 5),
    observaciones: '',
    descuentoPorc: 0,
    pagoTipo: 'Sin pagar',
    montoAbonadoInput: '',
    montoChequeInput: '',
    fechaRecepcionCheque: hoy,
    fechaAcreditacionCheque: addDaysISO(hoy, 30),
    detalleCheque: '',
    cheques: [],
    pagosIniciales: []
  };
};

interface CustomVarianteDraft {
  codigo: string;
  etiqueta: string;
  cantidad: string;
}

interface NuevoPedidoViewProps {
  esAdmin: boolean;
  proximoNumeroPedido: string;
  catalogoCompleto: ReadonlyArray<ProductoCatalogo>;
  clientesConocidos: ReadonlyArray<ClienteConocido>;
  pedidosRecientes: ReadonlyArray<Pedido>;
  form: FormNuevoPedidoState;
  setForm: React.Dispatch<React.SetStateAction<FormNuevoPedidoState>>;
  lineasBorrador: LineaPedido[];
  setLineasBorrador: React.Dispatch<React.SetStateAction<LineaPedido[]>>;
  cantidadesManuales: Record<string, number>;
  setCantidadesManuales: React.Dispatch<React.SetStateAction<Record<string, number>>>;
  advertenciasExcel: AdvertenciaExcel[];
  setAdvertenciasExcel: React.Dispatch<React.SetStateAction<AdvertenciaExcel[]>>;
  nombreArchivoCargado: string;
  setNombreArchivoCargado: React.Dispatch<React.SetStateAction<string>>;
  controlImportacion: ControlImportacionBorrador | null;
  setControlImportacion: React.Dispatch<React.SetStateAction<ControlImportacionBorrador | null>>;
  copiadoId: string | null;
  guardandoPedido: boolean;
  onVolver: () => void;
  onCopyText: (key: string, text: string, msgOk: string) => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
  onProductoCustomCreado: (rec: ProductoCustomRecord) => void;
  onGuardar: (payload: {
    cliente: string;
    vendedor: string;
    whatsapp: string;
    fechaPedido: string;
    despachoPrevisto: string;
    observaciones: string;
    descuentoPorc: number;
    medioPago: MedioPago;
    montoAbonado: number;
    montoAbonadoDirecto?: number;
    montoCheque: number;
    fechaRecepcionCheque: string;
    fechaAcreditacionCheque: string;
    detalleCheque: string;
    cheques?: ChequeInput[];
    pagosIniciales?: PagoPedidoInput[];
    lineas: LineaPedido[];
  }) => Promise<void>;
}

export function NuevoPedidoView({
  esAdmin,
  proximoNumeroPedido,
  catalogoCompleto,
  clientesConocidos,
  pedidosRecientes,
  form,
  setForm,
  lineasBorrador,
  setLineasBorrador,
  cantidadesManuales,
  setCantidadesManuales,
  advertenciasExcel,
  setAdvertenciasExcel,
  nombreArchivoCargado,
  setNombreArchivoCargado,
  controlImportacion,
  setControlImportacion,
  copiadoId,
  guardandoPedido,
  onVolver,
  onCopyText,
  onNotify,
  onProductoCustomCreado,
  onGuardar
}: NuevoPedidoViewProps): React.JSX.Element {
  const clientesListId = useId();
  const [modoCargaManual, setModoCargaManual] = useState<boolean>(false);
  const [busquedaCatalogo, setBusquedaCatalogo] = useState<string>('');
  const [soloCargados, setSoloCargados] = useState<boolean>(false);
  const [arrastrandoArchivo, setArrastrandoArchivo] = useState<boolean>(false);
  const [resolucionesManual, setResolucionesManual] = useState<Record<string, string[]>>({});
  const [editandoLineaId, setEditandoLineaId] = useState<string | null>(null);
  const [confirmDescartar, setConfirmDescartar] = useState<boolean>(false);
  const [confirmVaciarArticulos, setConfirmVaciarArticulos] = useState<boolean>(false);

  useEffect(() => {
    if (!confirmDescartar) return;
    const t = window.setTimeout(() => setConfirmDescartar(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmDescartar]);

  useEffect(() => {
    if (!confirmVaciarArticulos) return;
    const t = window.setTimeout(() => setConfirmVaciarArticulos(false), 4500);
    return () => window.clearTimeout(t);
  }, [confirmVaciarArticulos]);
  const fileInputListaRef = useRef<HTMLInputElement | null>(null);
  const fueraPlanillaRef = useRef<HTMLFormElement | null>(null);
  const alertasSectionRef = useRef<HTMLElement | null>(null);
  const analizandoRef = useRef<boolean>(false);
  const ultimoArchivoTabularRef = useRef<File | null>(null);
  const colaArchivosRef = useRef<File[]>([]);

  const [analizandoArchivo, setAnalizandoArchivo] = useState<boolean>(false);
  const [extrayendoVision, setExtrayendoVision] = useState<boolean>(false);
  const [archivoReferencia, setArchivoReferencia] = useState<File | null>(null);
  const [visionDisponibleActual, setVisionDisponibleActual] = useState<boolean>(false);
  const [importacionPendiente, setImportacionPendiente] = useState<{
    res: ResultadoAnalisisArchivo;
    file: File;
  } | null>(null);
  const [duplicadoPendiente, setDuplicadoPendiente] = useState<Pedido | null>(null);
  const [duplicadoConfirmado, setDuplicadoConfirmado] = useState<boolean>(false);

  // Estado formulario "+ Producto fuera de planilla"
  const [mostrarFueraPlanilla, setMostrarFueraPlanilla] = useState<boolean>(false);
  const [fpNombre, setFpNombre] = useState<string>('');
  const [fpRubroSel, setFpRubroSel] = useState<string>('PILUSOS');
  const [fpRubroCustom, setFpRubroCustom] = useState<string>('');
  const [fpPrecioNeto, setFpPrecioNeto] = useState<string>('');
  const [fpPrecioExcelHint, setFpPrecioExcelHint] = useState<number | null>(null);
  const [fpTipoVar, setFpTipoVar] = useState<'unico' | 'multiple'>('unico');
  const [fpCodigoUnico, setFpCodigoUnico] = useState<string>('');
  const [fpCantidadTotal, setFpCantidadTotal] = useState<string>('1');
  const [fpVariantes, setFpVariantes] = useState<CustomVarianteDraft[]>([
    { codigo: '', etiqueta: 'T1 (1-3 años)', cantidad: '' },
    { codigo: '', etiqueta: 'T2 (3-6 años)', cantidad: '' }
  ]);
  const [fpGuardarEnCatalogo, setFpGuardarEnCatalogo] = useState<boolean>(true);
  const [fpGuardando, setFpGuardando] = useState<boolean>(false);
  const [alertaCreandoId, setAlertaCreandoId] = useState<string | null>(null);
  const [alertaCreandoNota, setAlertaCreandoNota] = useState<string>('');

  // Centro de resolución de alertas del Excel
  const [avisosPrecio, setAvisosPrecio] = useState<AvisoPrecioExcel[]>([]);
  const [mostrarDetallePrecios, setMostrarDetallePrecios] = useState<boolean>(false);
  const [alertasIgnoradas, setAlertasIgnoradas] = useState<AdvertenciaExcel[]>([]);
  const [confirmIgnorarTodas, setConfirmIgnorarTodas] = useState<boolean>(false);
  const [corrigiendoAlertaId, setCorrigiendoAlertaId] = useState<string | null>(null);
  const [busquedaCorreccion, setBusquedaCorreccion] = useState<string>('');
  const [cantidadesCorreccion, setCantidadesCorreccion] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!confirmIgnorarTodas) return;
    const t = window.setTimeout(() => setConfirmIgnorarTodas(false), 4000);
    return () => window.clearTimeout(t);
  }, [confirmIgnorarTodas]);

  const rubrosDisponibles = useMemo(
    () => Array.from(new Set(['PILUSOS', ...catalogoCompleto.map((p) => p.rubro), 'ACCESORIOS'])),
    [catalogoCompleto]
  );

  const clienteCoincidente = useMemo<ClienteConocido | null>(() => {
    const q = form.cliente.trim().toLowerCase();
    if (!q) return null;
    return clientesConocidos.find((c) => c.cliente.toLowerCase() === q) ?? null;
  }, [clientesConocidos, form.cliente]);

  const totalesBorrador = useMemo(() => {
    let subtotalCents = 0;
    for (const l of lineasBorrador) {
      subtotalCents += toCents(l.precioUnitarioNeto) * l.cantidadTotal;
    }
    const desc = Math.max(0, Math.min(100, Number.isFinite(form.descuentoPorc) ? round2(form.descuentoPorc) : 0));
    const montoDescuentoCents = Math.floor((subtotalCents * desc + 50) / 100);
    const baseCents = subtotalCents - montoDescuentoCents;
    const ivaCents = Math.floor((baseCents * 21 + 50) / 100);
    const totalCents = baseCents + ivaCents;
    const faltantes = lineasBorrador.filter((l) => l.requiereRevision || l.estado !== 'OK').length;
    const totalUnidades = lineasBorrador.reduce((acc, l) => acc + l.cantidadTotal, 0);

    return {
      subtotalNeto: fromCents(subtotalCents),
      montoDescuento: fromCents(montoDescuentoCents),
      baseImponible: fromCents(baseCents),
      iva21: fromCents(ivaCents),
      totalFacturado: fromCents(totalCents),
      faltantes,
      totalUnidades
    };
  }, [lineasBorrador, form.descuentoPorc]);

  const cargadosManualCount = useMemo(
    () => Object.values(cantidadesManuales).filter((q) => q > 0).length,
    [cantidadesManuales]
  );

  const catalogoFiltradoManual = useMemo(
    () =>
      catalogoCompleto.filter((prod) => {
        if (soloCargados && (cantidadesManuales[prod.idGrupo] ?? 0) <= 0) return false;
        const q = normalizarTexto(busquedaCatalogo);
        if (!q) return true;
        return (
          normalizarTexto(prod.nombre).includes(q) ||
          normalizarTexto(prod.rubro).includes(q) ||
          prod.variantes.some((v) => normalizarTexto(v.codigo).includes(q))
        );
      }),
    [catalogoCompleto, busquedaCatalogo, soloCargados, cantidadesManuales]
  );

  const sincronizarManualConBorrador = (nextMap: Record<string, number>): void => {
    setLineasBorrador((prev) => {
      const prevByGrupo = new Map<string, LineaPedido>();
      for (const l of prev) prevByGrupo.set(l.idGrupo, l);
      const catIds = new Set(catalogoCompleto.map((c) => c.idGrupo));

      const resultado: LineaPedido[] = [];
      for (const prod of catalogoCompleto) {
        const qty = nextMap[prod.idGrupo] ?? 0;
        if (qty <= 0) continue;
        const existente = prevByGrupo.get(prod.idGrupo);
        if (existente && existente.cantidadTotal === qty) {
          resultado.push(existente);
        } else {
          resultado.push(resolverLinea(prod, qty, existente?.notaCliente ?? ''));
        }
      }
      for (const l of prev) {
        if (!catIds.has(l.idGrupo) && (nextMap[l.idGrupo] ?? l.cantidadTotal) > 0) {
          resultado.push(l);
        }
      }
      return resultado;
    });
  };

  const handleCambioCantidadManual = (prod: ProductoCatalogo, valorStr: string): void => {
    const parsed = valorStr === '' ? 0 : Math.max(0, Math.floor(Number(valorStr) || 0));
    setCantidadesManuales((prev) => {
      const next = { ...prev };
      if (parsed <= 0) delete next[prod.idGrupo];
      else next[prod.idGrupo] = parsed;
      sincronizarManualConBorrador(next);
      return next;
    });
  };

  const handleEliminarLineaBorrador = (idGrupo: string): void => {
    setLineasBorrador((prev) => prev.filter((l) => l.idGrupo !== idGrupo));
    setCantidadesManuales((prev) => {
      const next = { ...prev };
      delete next[idGrupo];
      return next;
    });
  };

  // Ajuste directo en Paso 3: actualiza lineasBorrador y cantidadesManuales sin invocar sincronizarManualConBorrador
  const handleAjusteRapidoLineaPaso3 = (idGrupo: string, nuevaCantidad: number): void => {
    const qty = Math.max(1, Math.trunc(nuevaCantidad));
    setLineasBorrador((prev) =>
      prev.map((l) => {
        if (l.idGrupo !== idGrupo) return l;
        const nuevoDesglose =
          l.desglose.length === 1 && l.desglose[0]
            ? [{ ...l.desglose[0], cantidad: qty }]
            : l.desglose;
        return {
          ...l,
          cantidadTotal: qty,
          desglose: nuevoDesglose
        };
      })
    );
    setCantidadesManuales((prev) => ({ ...prev, [idGrupo]: qty }));
  };

  const handleAjusteVariantePaso3 = (
    idGrupo: string,
    codigoVar: string,
    siguienteVarQty: number
  ): void => {
    const varQty = Math.max(0, Math.trunc(siguienteVarQty));
    const lineaActual = lineasBorrador.find((l) => l.idGrupo === idGrupo);
    if (!lineaActual) return;
    const prod = catalogoCompleto.find((p) => p.idGrupo === idGrupo);
    const variantesBase = prod && prod.variantes.length > 0 ? prod.variantes : lineaActual.desglose;

    const nuevoDesglose = variantesBase.map((v) => {
      const prevCant = lineaActual.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0;
      return {
        codigo: v.codigo,
        etiqueta: v.etiqueta,
        cantidad: v.codigo === codigoVar ? varQty : prevCant
      };
    });

    const nuevaSuma = nuevoDesglose.reduce((acc, d) => acc + d.cantidad, 0);
    if (nuevaSuma <= 0) return;

    setLineasBorrador((prev) =>
      prev.map((l) =>
        l.idGrupo === idGrupo
          ? {
              ...l,
              cantidadTotal: nuevaSuma,
              estado: 'OK',
              requiereRevision: false,
              motivoRevision: undefined,
              notaCliente: nuevoDesglose
                .filter((d) => d.cantidad > 0)
                .map((d) => `${d.cantidad} ${d.etiqueta}`)
                .join(' · '),
              desglose: nuevoDesglose
            }
          : l
      )
    );
    setCantidadesManuales((prev) => ({ ...prev, [idGrupo]: nuevaSuma }));
  };

  const limpiarEstadoAlertas = (): void => {
    setAdvertenciasExcel([]);
    setAvisosPrecio([]);
    setMostrarDetallePrecios(false);
    setAlertasIgnoradas([]);
    setConfirmIgnorarTodas(false);
    setCorrigiendoAlertaId(null);
    setBusquedaCorreccion('');
    setCantidadesCorreccion({});
    setAlertaCreandoId(null);
    setAlertaCreandoNota('');
    setFpPrecioExcelHint(null);
  };

  const handleDescartarBorrador = (): void => {
    setForm(crearFormInicial());
    setLineasBorrador([]);
    setCantidadesManuales({});
    limpiarEstadoAlertas();
    setNombreArchivoCargado('');
    setControlImportacion(null);
    colaArchivosRef.current = [];
    setImportacionPendiente(null);
    setArchivoReferencia(null);
    setVisionDisponibleActual(false);
    setDuplicadoPendiente(null);
    setDuplicadoConfirmado(false);
    ultimoArchivoTabularRef.current = null;
    setSoloCargados(false);
    setConfirmDescartar(false);
    setConfirmVaciarArticulos(false);
    onNotify('Borrador descartado.', 'neutral');
  };

  useEffect(() => {
    setDuplicadoPendiente(null);
    setDuplicadoConfirmado(false);
  }, [form.cliente, form.observaciones, lineasBorrador]);

  const analizarArchivoIndividual = async (
    file: File,
    hojaSeleccionada?: string
  ): Promise<ResultadoAnalisisArchivo | null> => {
    if (file.size === 0) {
      onNotify(`El archivo "${file.name}" está vacío.`, 'red');
      return null;
    }
    if (file.size > 10 * 1024 * 1024) {
      onNotify(`"${file.name}" supera el límite máximo permitido de 10 MB.`, 'red');
      return null;
    }

    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const esPlanillaPorExt = ext === 'xlsx' || ext === 'xls' || ext === 'ods' || ext === 'csv';
    if (esPlanillaPorExt && file.size > 4 * 1024 * 1024) {
      const buffer = await file.arrayBuffer();
      return analizarPlanillaAsync({
        buffer,
        nombre: file.name,
        catalogo: catalogoCompleto,
        hojaSeleccionada
      });
    }

    const fd = new FormData();
    fd.append('archivo', file);
    if (hojaSeleccionada) fd.append('hoja', hojaSeleccionada);

    const resp = await fetch('/api/import/analizar', { method: 'POST', body: fd });
    const data = (await resp.json().catch(() => null)) as
      | (ResultadoAnalisisArchivo & { error?: string })
      | null;

    if (!resp.ok || !data) {
      onNotify(data?.error ?? `No se pudo analizar "${file.name}".`, 'red');
      return null;
    }
    return data;
  };

  const aplicarDatosCabeceraImport = (
    datos: DatosClienteDetectados | null
  ): CampoAutocompletadoImport[] => {
    if (!datos) return [];
    const registrados: CampoAutocompletadoImport[] = [];

    const obsExtraPartes: string[] = [];
    if (datos.observacionesSugeridas) obsExtraPartes.push(datos.observacionesSugeridas);
    if (datos.transporte && !datos.observacionesSugeridas?.includes(datos.transporte)) {
      obsExtraPartes.push(`Transporte: ${datos.transporte}`);
    }
    if (datos.cuit && !datos.observacionesSugeridas?.includes(datos.cuit)) {
      obsExtraPartes.push(`CUIT: ${datos.cuit}`);
    }
    if (datos.domicilioEntrega && !datos.observacionesSugeridas?.includes(datos.domicilioEntrega)) {
      obsExtraPartes.push(`Entrega: ${datos.domicilioEntrega}`);
    }

    setForm((prev) => {
      const next = { ...prev };

      if (datos.cliente) {
        if (!prev.cliente.trim()) {
          next.cliente = datos.cliente;
          registrados.push({ campo: 'cliente', valorAnterior: '', valorNuevo: datos.cliente });
        } else if (normalizarTexto(prev.cliente) !== normalizarTexto(datos.cliente)) {
          registrados.push({
            campo: 'cliente',
            valorAnterior: prev.cliente,
            valorNuevo: datos.cliente
          });
        }
      }

      if (datos.whatsapp) {
        if (!prev.whatsapp.trim()) {
          next.whatsapp = datos.whatsapp;
          registrados.push({ campo: 'whatsapp', valorAnterior: '', valorNuevo: datos.whatsapp });
        } else if (prev.whatsapp.trim() !== datos.whatsapp.trim()) {
          registrados.push({
            campo: 'whatsapp',
            valorAnterior: prev.whatsapp,
            valorNuevo: datos.whatsapp
          });
        }
      }

      if (datos.fechaPedido) {
        if (!prev.fechaPedido.trim()) {
          next.fechaPedido = datos.fechaPedido;
          registrados.push({
            campo: 'fechaPedido',
            valorAnterior: '',
            valorNuevo: datos.fechaPedido
          });
        } else if (prev.fechaPedido !== datos.fechaPedido) {
          registrados.push({
            campo: 'fechaPedido',
            valorAnterior: prev.fechaPedido,
            valorNuevo: datos.fechaPedido
          });
        }
      }

      if (esAdmin && datos.descuentoPorc !== undefined && datos.descuentoPorc > 0) {
        if (prev.descuentoPorc === 0) {
          next.descuentoPorc = datos.descuentoPorc;
          registrados.push({
            campo: 'descuentoPorc',
            valorAnterior: '',
            valorNuevo: `${datos.descuentoPorc}%`
          });
        } else if (prev.descuentoPorc !== datos.descuentoPorc) {
          registrados.push({
            campo: 'descuentoPorc',
            valorAnterior: `${prev.descuentoPorc}%`,
            valorNuevo: `${datos.descuentoPorc}%`
          });
        }
      }

      if (obsExtraPartes.length > 0) {
        const obsNuevoTexto = obsExtraPartes.join(' · ');
        const normActual = normalizarTexto(prev.observaciones);
        const piezasNuevas = obsExtraPartes.filter((p) => !normActual.includes(normalizarTexto(p)));
        if (piezasNuevas.length > 0) {
          const combinado = prev.observaciones.trim()
            ? `${prev.observaciones.trim()} · ${piezasNuevas.join(' · ')}`
            : obsNuevoTexto;
          next.observaciones = combinado;
          registrados.push({
            campo: 'observaciones',
            valorAnterior: prev.observaciones,
            valorNuevo: piezasNuevas.join(' · ')
          });
        }
      }

      return next;
    });

    return registrados;
  };

  const aplicarResultadoAnalisis = (
    res: ResultadoAnalisisArchivo,
    file: File,
    modo?: 'reemplazar' | 'sumar'
  ): 'continuar' | 'pausar' => {
    if (!res.ok || res.tipoArchivo === 'PLANILLA_GENERAL_ADMIN' || res.tipoArchivo === 'NO_COMPATIBLE') {
      onNotify(res.errorFatal ?? 'Archivo incompatible.', 'red');
      return 'continuar';
    }

    const tieneArticulosOAlertas = res.lineas.length > 0 || res.advertencias.length > 0;
    if (tieneArticulosOAlertas && lineasBorrador.length > 0 && !modo) {
      setImportacionPendiente({ res, file });
      return 'pausar';
    }

    const camposAutocompletados = aplicarDatosCabeceraImport(res.datosDetectados);

    if (res.tipoArchivo === 'ALTA_CLIENTE_DOCX') {
      setControlImportacion((prev) => ({
        nombreArchivo: prev && lineasBorrador.length > 0 ? prev.nombreArchivo : res.nombreArchivo,
        tipoArchivo: prev && lineasBorrador.length > 0 ? prev.tipoArchivo : res.tipoArchivo,
        auditoria: prev && lineasBorrador.length > 0 ? prev.auditoria : res.auditoria,
        unidadesBaseBorrador: prev ? prev.unidadesBaseBorrador : 0,
        descuadreConfirmado: prev ? prev.descuadreConfirmado : false,
        correcciones: prev ? prev.correcciones : [],
        correccionesRevisadas: prev ? prev.correccionesRevisadas : true,
        hojasDisponibles: prev ? prev.hojasDisponibles : [],
        camposAutocompletados: [
          ...(prev?.camposAutocompletados ?? []).filter(
            (c) => !camposAutocompletados.some((n) => n.campo === c.campo)
          ),
          ...camposAutocompletados
        ],
        requiereConfirmacionHumana: prev ? prev.requiereConfirmacionHumana : false,
        confirmacionHumanaOk: prev ? prev.confirmacionHumanaOk : true,
        duplicados: prev ? prev.duplicados : [],
        duplicadosConfirmados: prev ? prev.duplicadosConfirmados : true,
        comentarios: prev ? prev.comentarios : [],
        avisos: res.avisos
      }));
      onNotify(
        res.avisos[0] ?? 'Ficha de cliente detectada y aplicada sin modificar artículos.',
        'green'
      );
      return 'continuar';
    }

    if (res.tipoArchivo === 'IMAGEN_O_PDF_ESCANEADO') {
      setArchivoReferencia(file);
      setVisionDisponibleActual(res.visionDisponible);
      if (!res.requiereConfirmacionHumana) {
        setControlImportacion((prev) => ({
          nombreArchivo: res.nombreArchivo,
          tipoArchivo: prev && lineasBorrador.length > 0 ? prev.tipoArchivo : res.tipoArchivo,
          auditoria: prev && lineasBorrador.length > 0 ? prev.auditoria : res.auditoria,
          unidadesBaseBorrador: prev ? prev.unidadesBaseBorrador : 0,
          descuadreConfirmado: prev ? prev.descuadreConfirmado : false,
          correcciones: prev ? prev.correcciones : [],
          correccionesRevisadas: prev ? prev.correccionesRevisadas : true,
          hojasDisponibles: prev ? prev.hojasDisponibles : [],
          camposAutocompletados: [
            ...(prev?.camposAutocompletados ?? []),
            ...camposAutocompletados
          ],
          requiereConfirmacionHumana: false,
          confirmacionHumanaOk: true,
          duplicados: prev ? prev.duplicados : [],
          duplicadosConfirmados: prev ? prev.duplicadosConfirmados : true,
          comentarios: prev ? prev.comentarios : [],
          avisos: res.avisos
        }));
        onNotify(
          res.avisos[0] ?? 'Imagen abierta a la derecha como referencia.',
          'neutral'
        );
        return 'continuar';
      }
    }

    // Planilla, Pedido PDF, Factura AFIP PDF, Pedido DOCX o extracción de visión con artículos
    if (
      res.tipoArchivo === 'LISTA_006' ||
      res.tipoArchivo === 'PLANILLA_PERSONALIZADA' ||
      res.tipoArchivo === 'CSV'
    ) {
      ultimoArchivoTabularRef.current = file;
    }

    const basePrev =
      modo === 'sumar' ? lineasBorrador.reduce((acc, l) => acc + l.cantidadTotal, 0) : 0;

    let siguientesLineas: LineaPedido[];
    if (modo === 'sumar') {
      siguientesLineas = [...lineasBorrador];
      for (const l of res.lineas) {
        const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo) ?? {
          idGrupo: l.idGrupo,
          nombre: l.nombreProducto,
          rubro: l.rubro,
          precioNeto: l.precioUnitarioNeto,
          variantes: l.desglose.map((d) => ({ codigo: d.codigo, etiqueta: d.etiqueta, aliases: [d.codigo] }))
        };
        siguientesLineas = aplicarLineaAlBorrador(siguientesLineas, prod, l.cantidadTotal, l.notaCliente);
      }
    } else {
      siguientesLineas = res.lineas;
    }

    const mapaManual: Record<string, number> = {};
    for (const l of siguientesLineas) mapaManual[l.idGrupo] = l.cantidadTotal;

    setLineasBorrador(siguientesLineas);
    setCantidadesManuales(mapaManual);

    if (modo === 'sumar') {
      setAdvertenciasExcel((prev) => [...prev, ...res.advertencias]);
      setAvisosPrecio((prev) => [...prev, ...(res.avisosPrecio ?? [])]);
    } else {
      setAdvertenciasExcel(res.advertencias);
      setAvisosPrecio(res.avisosPrecio ? [...res.avisosPrecio] : []);
      setMostrarDetallePrecios(false);
      setAlertasIgnoradas([]);
      setConfirmIgnorarTodas(false);
      setCorrigiendoAlertaId(null);
      setBusquedaCorreccion('');
      setCantidadesCorreccion({});
      setAlertaCreandoId(null);
      setAlertaCreandoNota('');
      setFpPrecioExcelHint(null);
    }

    setNombreArchivoCargado(file.name);
    setControlImportacion({
      nombreArchivo: res.nombreArchivo,
      tipoArchivo: res.tipoArchivo,
      auditoria: res.auditoria,
      unidadesBaseBorrador: basePrev,
      descuadreConfirmado: false,
      correcciones: res.correccionesAutomaticas,
      correccionesRevisadas: res.correccionesAutomaticas.length === 0,
      hojasDisponibles: res.hojasDisponibles,
      camposAutocompletados,
      requiereConfirmacionHumana: res.requiereConfirmacionHumana,
      confirmacionHumanaOk: !res.requiereConfirmacionHumana,
      duplicados: res.auditoria.duplicadosEnArchivo,
      duplicadosConfirmados: res.auditoria.duplicadosEnArchivo.length === 0,
      comentarios: res.comentariosDetectados,
      avisos: res.avisos
    });

    if (res.auditoria.estadoIntegridad === 'BLOQUEADO') {
      onNotify(
        res.auditoria.motivos[0] ?? 'Diferencia detectada en el control de totales. Revisala antes de guardar.',
        'red'
      );
    } else if (res.advertencias.length > 0) {
      onNotify(
        `Se detectaron ${res.advertencias.length} fila(s) para revisar en el centro de alertas antes de guardar.`,
        'amber'
      );
    } else {
      onNotify(`${res.lineas.length} artículos leídos de ${file.name}.`, 'green');
    }

    return 'continuar';
  };

  const drenarColaArchivos = async (pendientes: File[]): Promise<void> => {
    if (analizandoRef.current) return;
    analizandoRef.current = true;
    setAnalizandoArchivo(true);
    try {
      const rest = [...pendientes];
      while (rest.length > 0) {
        const nextFile = rest.shift()!;
        const res = await analizarArchivoIndividual(nextFile);
        if (!res) continue;
        const estado = aplicarResultadoAnalisis(res, nextFile);
        if (estado === 'pausar') {
          colaArchivosRef.current = rest;
          return;
        }
      }
      colaArchivosRef.current = [];
    } catch {
      onNotify('No se pudo leer uno de los archivos seleccionados.', 'red');
    } finally {
      analizandoRef.current = false;
      setAnalizandoArchivo(false);
    }
  };

  const procesarArchivos = async (files: FileList | ReadonlyArray<File>): Promise<void> => {
    const lista = Array.from(files);
    if (lista.length === 0) return;
    if (analizandoRef.current) return;
    await drenarColaArchivos(lista);
  };

  const handleResolverImportacionPendiente = async (decision: 'reemplazar' | 'sumar' | 'cancelar'): Promise<void> => {
    const actual = importacionPendiente;
    setImportacionPendiente(null);
    if (actual && decision !== 'cancelar') {
      aplicarResultadoAnalisis(actual.res, actual.file, decision);
    }
    if (colaArchivosRef.current.length > 0) {
      const rest = [...colaArchivosRef.current];
      colaArchivosRef.current = [];
      await drenarColaArchivos(rest);
    }
  };

  const handleCambiarHoja = async (nombreHoja: string): Promise<void> => {
    const file = ultimoArchivoTabularRef.current;
    if (!file || analizandoRef.current) return;
    analizandoRef.current = true;
    setAnalizandoArchivo(true);
    try {
      const res = await analizarArchivoIndividual(file, nombreHoja);
      if (res) {
        const modoSwap =
          controlImportacion && controlImportacion.unidadesBaseBorrador === 0
            ? 'reemplazar'
            : undefined;
        aplicarResultadoAnalisis(res, file, modoSwap);
      }
    } catch {
      onNotify('Error de conexión al analizar el archivo. Intentá nuevamente.', 'red');
    } finally {
      analizandoRef.current = false;
      setAnalizandoArchivo(false);
    }
  };

  const handleExtraerConVision = async (): Promise<void> => {
    if (!archivoReferencia || extrayendoVision) return;
    setExtrayendoVision(true);
    try {
      const fd = new FormData();
      fd.append('archivo', archivoReferencia);
      fd.append('modo', 'vision');
      const resp = await fetch('/api/import/analizar', { method: 'POST', body: fd });
      const data = (await resp.json().catch(() => null)) as
        | (ResultadoAnalisisArchivo & { error?: string })
        | null;
      if (!resp.ok || !data) {
        onNotify(data?.error ?? 'No se pudo extraer información de la imagen.', 'red');
        return;
      }
      aplicarResultadoAnalisis(
        data,
        archivoReferencia,
        lineasBorrador.length > 0 ? undefined : 'reemplazar'
      );
    } catch {
      onNotify('Error de conexión al analizar el archivo. Intentá nuevamente.', 'red');
    } finally {
      setExtrayendoVision(false);
    }
  };

  const handleDeshacerCampoImport = (campo: CampoAutocompletadoImport['campo']): void => {
    const entry = controlImportacion?.camposAutocompletados.find((c) => c.campo === campo);
    if (!entry) return;
    setForm((prev) => {
      const next = { ...prev };
      if (campo === 'cliente') next.cliente = entry.valorAnterior;
      else if (campo === 'whatsapp') next.whatsapp = entry.valorAnterior;
      else if (campo === 'observaciones') next.observaciones = entry.valorAnterior;
      else if (campo === 'fechaPedido') next.fechaPedido = entry.valorAnterior || getTodayISO();
      else if (campo === 'descuentoPorc' && esAdmin) {
        next.descuentoPorc = parseFloat(entry.valorAnterior) || 0;
      }
      return next;
    });
    setControlImportacion((prev) =>
      prev
        ? {
            ...prev,
            camposAutocompletados: prev.camposAutocompletados.filter((c) => c.campo !== campo)
          }
        : null
    );
  };

  const handleAplicarCampoImportIgual = (campo: CampoAutocompletadoImport['campo']): void => {
    const entry = controlImportacion?.camposAutocompletados.find((c) => c.campo === campo);
    if (!entry) return;
    setForm((prev) => {
      const next = { ...prev };
      if (campo === 'cliente') next.cliente = entry.valorNuevo;
      else if (campo === 'whatsapp') next.whatsapp = entry.valorNuevo;
      else if (campo === 'fechaPedido') next.fechaPedido = entry.valorNuevo;
      else if (campo === 'descuentoPorc' && esAdmin) {
        next.descuentoPorc = parseFloat(entry.valorNuevo) || 0;
      }
      return next;
    });
    setControlImportacion((prev) =>
      prev
        ? {
            ...prev,
            camposAutocompletados: prev.camposAutocompletados.map((c) =>
              c.campo === campo ? { ...c, valorAnterior: '' } : c
            )
          }
        : null
    );
  };

  const handleCambiarCorreccion = (corr: CorreccionAutomatica): void => {
    const lineaAfectada = lineasBorrador.find(
      (l) => l.idLinea === corr.lineaId || l.nombreProducto === corr.productoNombre
    );
    const qtyAfectada = lineaAfectada?.cantidadTotal ?? 1;
    if (lineaAfectada) {
      setLineasBorrador((prev) => prev.filter((l) => l.idLinea !== lineaAfectada.idLinea));
      setCantidadesManuales((prev) => {
        const next = { ...prev };
        delete next[lineaAfectada.idGrupo];
        return next;
      });
    }

    const nuevaAlerta: AdvertenciaExcel = {
      hoja: corr.hoja,
      fila: corr.fila,
      codigo: corr.original,
      mensaje: `Revisar código original (${corr.original}) con ${qtyAfectada} u.`,
      id: `${corr.hoja}#${corr.fila}#${corr.original}#CODIGO_DESCONOCIDO`,
      tipo: 'CODIGO_DESCONOCIDO',
      codigosDetectados: [corr.original],
      descripcionExcel: corr.productoNombre,
      precioExcelReferencia: lineaAfectada?.precioUnitarioNeto ?? null,
      cantidadDetectada: qtyAfectada,
      cantidadRaw: String(qtyAfectada),
      notaDetectada: lineaAfectada?.notaCliente ?? '',
      productoExistenteIdGrupo: null,
      sugerenciasCatalogo: sugerirProductosCercanos(
        corr.original,
        corr.productoNombre,
        catalogoCompleto
      )
    };
    setAdvertenciasExcel((prev) => [...prev, nuevaAlerta]);
    setCorrigiendoAlertaId(nuevaAlerta.id);
    setControlImportacion((prev) => {
      if (!prev) return null;
      const restantes = prev.correcciones.filter((c) => c.id !== corr.id);
      return {
        ...prev,
        correcciones: restantes,
        correccionesRevisadas: restantes.length === 0
      };
    });
    window.requestAnimationFrame(() => {
      alertasSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleCargarEjemploLista006 = (): void => {
    const ejemplo = crearLineasEjemploLista006();
    const mapa: Record<string, number> = {};
    for (const l of ejemplo) mapa[l.idGrupo] = l.cantidadTotal;
    setForm((prev) => ({
      ...prev,
      cliente: prev.cliente || 'Casa Lorenzo (Ejemplo Lista 006)',
      descuentoPorc: 0
    }));
    setLineasBorrador(ejemplo);
    setCantidadesManuales(mapa);
    limpiarEstadoAlertas();
    setNombreArchivoCargado('Ejemplo real LISTA N° 006');
    onNotify('Planilla de ejemplo Lista N° 006 cargada ($3.560.673,05 total).', 'green');
  };

  const handleResolverEnBorrador = (idLinea: string, cantidades: number[]): boolean => {
    const lineaObj = lineasBorrador.find((l) => l.idLinea === idLinea);
    if (!lineaObj) return false;
    const resuelta = aplicarResolucionLinea(lineaObj, cantidades, catalogoCompleto);
    if (!resuelta) {
      onNotify(`La suma debe ser exactamente ${lineaObj.cantidadTotal} u.`, 'red');
      return false;
    }
    setLineasBorrador((prev) => prev.map((l) => (l.idLinea === idLinea ? resuelta : l)));
    onNotify(`${lineaObj.nombreProducto} confirmado.`, 'green');
    return true;
  };

  const resetFueraPlanilla = (): void => {
    setFpNombre('');
    setFpRubroSel('PILUSOS');
    setFpRubroCustom('');
    setFpPrecioNeto('');
    setFpPrecioExcelHint(null);
    setFpTipoVar('unico');
    setFpCodigoUnico('');
    setFpCantidadTotal('1');
    setFpVariantes([
      { codigo: '', etiqueta: 'T1 (1-3 años)', cantidad: '' },
      { codigo: '', etiqueta: 'T2 (3-6 años)', cantidad: '' }
    ]);
    setFpGuardarEnCatalogo(true);
    setAlertaCreandoId(null);
    setAlertaCreandoNota('');
  };

  const handleIniciarCrearDesdeAlerta = (adv: AdvertenciaExcel): void => {
    setFpNombre(adv.descripcionExcel || '');
    setFpRubroSel('PILUSOS');
    setFpRubroCustom('');
    // Seguridad contable: el precio neto siempre nace vacío para confirmación humana explícita
    setFpPrecioNeto('');
    setFpPrecioExcelHint(adv.precioExcelReferencia);
    if (adv.codigosDetectados.length >= 2) {
      setFpTipoVar('multiple');
      setFpVariantes(
        adv.codigosDetectados.map((cod, idx) => ({
          codigo: cod,
          etiqueta: idx === 0 ? 'T1 / Opción 1' : idx === 1 ? 'T2 / Opción 2' : `Opción ${idx + 1}`,
          cantidad: ''
        }))
      );
      setFpCantidadTotal(String(adv.cantidadDetectada ?? 1));
    } else {
      setFpTipoVar('unico');
      setFpCodigoUnico(adv.codigosDetectados[0] ?? adv.codigo ?? '');
      setFpCantidadTotal(String(adv.cantidadDetectada ?? 1));
    }
    setFpGuardarEnCatalogo(true);
    setAlertaCreandoId(adv.id);
    setAlertaCreandoNota(adv.notaDetectada);
    setCorrigiendoAlertaId(null);
    setMostrarFueraPlanilla(true);
    window.requestAnimationFrame(() => {
      fueraPlanillaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    });
  };

  const handleVincularAlertaConProducto = (adv: AdvertenciaExcel, prod: ProductoCatalogo): void => {
    const qty = adv.cantidadDetectada ?? 0;
    if (qty <= 0) {
      onNotify('Primero corregí la cantidad de la fila.', 'amber');
      return;
    }
    const nextLineas = aplicarLineaAlBorrador(lineasBorrador, prod, qty, adv.notaDetectada);
    const lineaFinal = nextLineas.find((l) => l.idGrupo === prod.idGrupo);
    setLineasBorrador(nextLineas);
    if (lineaFinal) {
      setCantidadesManuales((prev) => ({ ...prev, [prod.idGrupo]: lineaFinal.cantidadTotal }));
    }
    const nextAlertas = advertenciasExcel.filter((a) => a.id !== adv.id);
    setAdvertenciasExcel(nextAlertas);
    setCorrigiendoAlertaId(null);
    setBusquedaCorreccion('');
    if (nextAlertas.length === 0) {
      onNotify(`Sumado ${qty} u. a ${prod.nombre}. Todas las alertas resueltas.`, 'green');
    } else {
      onNotify(`Sumado ${qty} u. a ${prod.nombre}.`, 'green');
    }
  };

  const handleIgnorarAlerta = (adv: AdvertenciaExcel): void => {
    const nextAlertas = advertenciasExcel.filter((a) => a.id !== adv.id);
    setAdvertenciasExcel(nextAlertas);
    setAlertasIgnoradas((prev) => [...prev, adv]);
    if (corrigiendoAlertaId === adv.id) setCorrigiendoAlertaId(null);
    if (alertaCreandoId === adv.id) resetFueraPlanilla();
    if (nextAlertas.length === 0) {
      onNotify(`Fila ${adv.fila} ignorada. No quedan alertas pendientes.`, 'neutral');
    } else {
      onNotify(`Fila ${adv.fila} ignorada (podés restaurarla desde la lista).`, 'neutral');
    }
  };

  const handleAplicarCantidadEspecificaAlerta = (adv: AdvertenciaExcel, cantidadElegida: number): void => {
    if (!Number.isInteger(cantidadElegida) || cantidadElegida <= 0) {
      onNotify('La cantidad elegida debe ser mayor a 0.', 'amber');
      return;
    }
    const prod = adv.productoExistenteIdGrupo
      ? catalogoCompleto.find((p) => p.idGrupo === adv.productoExistenteIdGrupo)
      : undefined;
    if (!prod) {
      onNotify('Asociá o creá primero el producto de esta fila.', 'amber');
      return;
    }
    const nextLineas = aplicarLineaAlBorrador(lineasBorrador, prod, cantidadElegida, adv.notaDetectada);
    const lineaFinal = nextLineas.find((l) => l.idGrupo === prod.idGrupo);
    setLineasBorrador(nextLineas);
    if (lineaFinal) {
      setCantidadesManuales((prev) => ({ ...prev, [prod.idGrupo]: lineaFinal.cantidadTotal }));
    }
    const nextAlertas = advertenciasExcel.filter((a) => a.id !== adv.id);
    setAdvertenciasExcel(nextAlertas);
    if (nextAlertas.length === 0) {
      onNotify(`${prod.nombre} (${cantidadElegida} u.) incluido. Todas las alertas resueltas.`, 'green');
    } else {
      onNotify(`${prod.nombre} (${cantidadElegida} u.) incluido en el pedido.`, 'green');
    }
  };

  const handleIgnorarTodasAlertas = (): void => {
    if (advertenciasExcel.length === 0) return;
    setAlertasIgnoradas((prev) => [...prev, ...advertenciasExcel]);
    setAdvertenciasExcel([]);
    setConfirmIgnorarTodas(false);
    setCorrigiendoAlertaId(null);
    onNotify('Alertas ignoradas para este pedido. Podés restaurarlas si necesitás revisar.', 'neutral');
  };

  const handleRestaurarAlertasIgnoradas = (): void => {
    if (alertasIgnoradas.length === 0) return;
    const count = alertasIgnoradas.length;
    setAdvertenciasExcel((prev) => [...prev, ...alertasIgnoradas]);
    setAlertasIgnoradas([]);
    onNotify(`Se restauraron ${count} ${count === 1 ? 'fila ignorada' : 'filas ignoradas'}.`, 'amber');
  };

  const handleCorregirCantidadAlerta = (adv: AdvertenciaExcel): void => {
    const raw = (cantidadesCorreccion[adv.id] ?? '').trim();
    if (!/^\d+$/.test(raw)) {
      onNotify('Ingresá una cantidad entera válida mayor a 0.', 'amber');
      return;
    }
    const nuevaQty = parseInt(raw, 10);
    if (!Number.isInteger(nuevaQty) || nuevaQty <= 0) {
      onNotify('La cantidad debe ser al menos 1 unidad.', 'amber');
      return;
    }

    const prodExistente = adv.productoExistenteIdGrupo
      ? catalogoCompleto.find((p) => p.idGrupo === adv.productoExistenteIdGrupo)
      : undefined;

    if (prodExistente) {
      const nextLineas = aplicarLineaAlBorrador(lineasBorrador, prodExistente, nuevaQty, adv.notaDetectada);
      const lineaFinal = nextLineas.find((l) => l.idGrupo === prodExistente.idGrupo);
      setLineasBorrador(nextLineas);
      if (lineaFinal) {
        setCantidadesManuales((prev) => ({ ...prev, [prodExistente.idGrupo]: lineaFinal.cantidadTotal }));
      }
      const nextAlertas = advertenciasExcel.filter((a) => a.id !== adv.id);
      setAdvertenciasExcel(nextAlertas);
      setCantidadesCorreccion((prev) => {
        const copy = { ...prev };
        delete copy[adv.id];
        return copy;
      });
      if (nextAlertas.length === 0) {
        onNotify(`${prodExistente.nombre} (${nuevaQty} u.) sumado. Todas las alertas resueltas.`, 'green');
      } else {
        onNotify(`${prodExistente.nombre} (${nuevaQty} u.) sumado al pedido.`, 'green');
      }
      return;
    }

    // Si el código tampoco existía en catálogo, actualizamos la alerta a CODIGO_DESCONOCIDO con la nueva cantidad
    setAdvertenciasExcel((prev) =>
      prev.map((a) =>
        a.id === adv.id
          ? {
              ...a,
              tipo: 'CODIGO_DESCONOCIDO',
              cantidadDetectada: nuevaQty,
              mensaje: `Código desconocido (${a.codigo}) con cantidad ${nuevaQty}`
            }
          : a
      )
    );
    setCantidadesCorreccion((prev) => {
      const copy = { ...prev };
      delete copy[adv.id];
      return copy;
    });
    onNotify('Cantidad corregida. Ahora podés crear o vincular este producto.', 'amber');
  };

  const handleAgregarFueraPlanilla = async (e: React.FormEvent<HTMLFormElement>): Promise<void> => {
    e.preventDefault();
    if (fpGuardando) return;
    const nombre = fpNombre.trim();
    const rubro = (fpRubroSel === '__OTRO__' ? fpRubroCustom : fpRubroSel).trim().toUpperCase();
    const precioNeto = round2(parseFloat(fpPrecioNeto.replace(',', '.')) || 0);

    if (!nombre) {
      onNotify('Ingresá el nombre del artículo.', 'amber');
      return;
    }
    if (!rubro) {
      onNotify('Ingresá el rubro del artículo.', 'amber');
      return;
    }

    const varsLimpias =
      fpTipoVar === 'unico'
        ? [{ codigo: fpCodigoUnico.trim(), etiqueta: 'Único', cantidad: fpCantidadTotal }]
        : fpVariantes.filter((v) => v.etiqueta.trim().length > 0);

    if (varsLimpias.length === 0) {
      onNotify('Cargá al menos una variante con nombre.', 'amber');
      return;
    }

    const cantidadesPorVar = varsLimpias.map((v) => Math.max(0, Math.floor(Number(v.cantidad) || 0)));
    const sumaVars = cantidadesPorVar.reduce((acc, q) => acc + q, 0);
    const totalInput = Math.max(0, Math.floor(Number(fpCantidadTotal) || 0));
    const cantidadTotal = fpTipoVar === 'unico' ? totalInput : sumaVars > 0 ? sumaVars : totalInput;

    if (cantidadTotal <= 0) {
      onNotify('Ingresá la cantidad pedida (mayor a 0).', 'amber');
      return;
    }

    let prodFinal: ProductoCatalogo;
    if (fpGuardarEnCatalogo) {
      setFpGuardando(true);
      try {
        const res = await crearProductoCatalogoAction({
          nombre,
          rubro,
          precioNeto,
          variantes: varsLimpias.map((v) => ({
            codigo: v.codigo.trim() || undefined,
            etiqueta: v.etiqueta.trim()
          }))
        });
        if (!res.ok || !res.data) {
          onNotify(res.error ?? 'No se pudo guardar en el catálogo.', 'red');
          return;
        }
        const created = res.data;
        onProductoCustomCreado(created);
        prodFinal = {
          idGrupo: created.idGrupo,
          nombre: created.nombre,
          rubro: created.rubro,
          precioNeto: created.precioNeto,
          variantes: created.variantes,
          esCustom: true,
          activo: created.activo,
          customId: created.id
        };
      } catch {
        onNotify('Error de conexión al guardar en el catálogo. Intentá nuevamente.', 'red');
        return;
      } finally {
        setFpGuardando(false);
      }
    } else {
      const adhocId = `ADHOC-${Date.now().toString(36).toUpperCase()}`;
      prodFinal = {
        idGrupo: adhocId,
        nombre,
        rubro,
        precioNeto,
        variantes: varsLimpias.map((v, idx) => ({
          codigo: v.codigo.trim().toUpperCase() || `${adhocId}-${idx + 1}`,
          etiqueta: v.etiqueta.trim(),
          aliases: [normalizarTexto(v.etiqueta)]
        }))
      };
    }

    const notaInicial = alertaCreandoId ? alertaCreandoNota : '';
    let nuevaLinea: LineaPedido;
    if (prodFinal.variantes.length === 1) {
      nuevaLinea = resolverLinea(prodFinal, cantidadTotal, notaInicial);
    } else if (sumaVars === cantidadTotal && sumaVars > 0) {
      const desglose: DesgloseVariante[] = prodFinal.variantes.map((v, idx) => ({
        codigo: v.codigo,
        etiqueta: v.etiqueta,
        cantidad: cantidadesPorVar[idx] ?? 0
      }));
      nuevaLinea = {
        idLinea: prodFinal.idGrupo,
        idGrupo: prodFinal.idGrupo,
        nombreProducto: prodFinal.nombre,
        rubro: prodFinal.rubro,
        precioUnitarioNeto: prodFinal.precioNeto,
        cantidadTotal,
        notaCliente: desglose
          .filter((d) => d.cantidad > 0)
          .map((d) => `${d.cantidad} ${d.etiqueta}`)
          .join(' · '),
        estado: 'OK',
        requiereRevision: false,
        desglose
      };
    } else {
      nuevaLinea = resolverLinea(prodFinal, cantidadTotal, notaInicial);
    }

    let nextLineas = [...lineasBorrador, nuevaLinea];
    let resueltasExtra = 0;
    let nextAlertas = advertenciasExcel;

    if (alertaCreandoId) {
      const codigosNuevos = new Set<string>(
        [...varsLimpias.map((v) => v.codigo.trim().toUpperCase()), ...prodFinal.variantes.map((v) => v.codigo.trim().toUpperCase())].filter(
          Boolean
        )
      );
      const pendientes: AdvertenciaExcel[] = [];
      for (const adv of advertenciasExcel) {
        if (adv.id === alertaCreandoId) continue;
        const coincideMismoCodigo =
          adv.tipo === 'CODIGO_DESCONOCIDO' &&
          (adv.cantidadDetectada ?? 0) > 0 &&
          adv.codigosDetectados.some((c) => codigosNuevos.has(c.toUpperCase()));
        if (coincideMismoCodigo) {
          nextLineas = aplicarLineaAlBorrador(
            nextLineas,
            prodFinal,
            adv.cantidadDetectada ?? 0,
            adv.notaDetectada
          );
          resueltasExtra++;
        } else {
          pendientes.push(adv);
        }
      }
      nextAlertas = pendientes;
      setAdvertenciasExcel(nextAlertas);
    }

    const lineaFinal = nextLineas.find((l) => l.idGrupo === prodFinal.idGrupo) ?? nuevaLinea;
    setLineasBorrador(nextLineas);
    setCantidadesManuales((prev) => ({ ...prev, [prodFinal.idGrupo]: lineaFinal.cantidadTotal }));
    const habiaAlerta = Boolean(alertaCreandoId);
    resetFueraPlanilla();
    setMostrarFueraPlanilla(false);

    if (habiaAlerta) {
      const sufijoAuto = resueltasExtra > 0 ? ` (+${resueltasExtra} fila(s) repetida(s))` : '';
      const sufijoFin = nextAlertas.length === 0 ? ' Todas las alertas resueltas.' : '';
      onNotify(`${prodFinal.nombre} creado y sumado${sufijoAuto}.${sufijoFin}`, 'green');
    } else {
      onNotify(
        fpGuardarEnCatalogo
          ? `${prodFinal.nombre} guardado en el catálogo y agregado al pedido.`
          : `${prodFinal.nombre} agregado solo a este pedido.`,
        'green'
      );
    }
  };

  const renderVariantResolverBorrador = (l: LineaPedido, mode: 'pendiente' | 'edicion'): React.JSX.Element | null => {
    const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo);
    const variantes = prod ? prod.variantes : l.desglose;
    if (variantes.length < 2) return null;

    const key = mode === 'pendiente' ? `borr_${l.idLinea}` : `borr_ed_${l.idLinea}`;
    const defaultArr =
      mode === 'edicion'
        ? variantes.map((v) => String(l.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0))
        : variantes.map(() => '0');
    const cur = resolucionesManual[key] ?? defaultArr;
    const nums = variantes.map((_, idx) => Math.max(0, parseInt(cur[idx] ?? '0', 10) || 0));
    const suma = nums.reduce((acc, q) => acc + q, 0);
    const diff = l.cantidadTotal - suma;
    const esDos = variantes.length === 2;

    const setArr = (nextArr: string[]): void => {
      setResolucionesManual((prev) => ({ ...prev, [key]: nextArr }));
    };

    const confirmar = (): void => {
      const ok = handleResolverEnBorrador(l.idLinea, nums);
      if (ok && mode === 'edicion') setEditandoLineaId(null);
    };

    const handleInput = (vIdx: number, raw: string): void => {
      if (esDos) {
        const cleaned = raw === '' ? 0 : Math.max(0, Math.min(l.cantidadTotal, parseInt(raw, 10) || 0));
        const other = Math.max(0, l.cantidadTotal - cleaned);
        if (vIdx === 0) {
          setArr([raw === '' ? '0' : String(cleaned), String(other)]);
        } else {
          setArr([String(other), raw === '' ? '0' : String(cleaned)]);
        }
        return;
      }
      setArr(variantes.map((_, idx) => (idx === vIdx ? raw : (cur[idx] ?? '0'))));
    };

    return (
      <div
        key={l.idLinea}
        className={`rounded-xl border p-3.5 space-y-2.5 ${
          mode === 'pendiente'
            ? 'bg-white dark:bg-[#1B1B1F] border-red-200/70 dark:border-red-500/25'
            : 'bg-[#FAFAFA] dark:bg-[#1B1B1F] border-zinc-200 dark:border-[#2E2E35]'
        }`}
      >
        <div className="flex items-center justify-between text-xs">
          <span className="font-semibold text-[#111111] dark:text-[#F4F4F5]">{l.nombreProducto}</span>
          <span
            className={`font-semibold tabular-nums ${
              mode === 'pendiente' ? 'text-red-700 dark:text-red-300' : 'text-zinc-600 dark:text-zinc-300'
            }`}
          >
            Total: {l.cantidadTotal} u.
          </span>
        </div>
        {mode === 'pendiente' && l.motivoRevision && (
          <p className="text-[11px] text-red-600 dark:text-red-400">{l.motivoRevision}</p>
        )}

        {esDos && (
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setArr([String(l.cantidadTotal), '0'])}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 dark:bg-[#141417] dark:hover:bg-[#24242B] dark:text-zinc-300 border border-zinc-200/70 dark:border-[#2E2E35]"
            >
              Todo {variantes[0]?.etiqueta}
            </button>
            {l.cantidadTotal % 2 === 0 && (
              <button
                type="button"
                onClick={() => setArr([String(l.cantidadTotal / 2), String(l.cantidadTotal / 2)])}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 dark:bg-[#141417] dark:hover:bg-[#24242B] dark:text-zinc-300 border border-zinc-200/70 dark:border-[#2E2E35]"
              >
                Mitad y mitad
              </button>
            )}
            <button
              type="button"
              onClick={() => setArr(['0', String(l.cantidadTotal)])}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 dark:bg-[#141417] dark:hover:bg-[#24242B] dark:text-zinc-300 border border-zinc-200/70 dark:border-[#2E2E35]"
            >
              Todo {variantes[1]?.etiqueta}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-2">
          {variantes.map((v, vIdx) => (
            <div key={v.codigo} className="flex-1 min-w-[110px]">
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                {v.etiqueta} ({v.codigo})
              </label>
              <input
                type="number"
                min={0}
                max={l.cantidadTotal}
                value={cur[vIdx] ?? '0'}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => handleInput(vIdx, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmar();
                  }
                }}
                className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg tabular-nums"
              />
            </div>
          ))}
          <div className="flex items-center gap-1.5">
            {mode === 'edicion' && (
              <button
                type="button"
                onClick={() => setEditandoLineaId(null)}
                className="px-3 py-1.5 rounded-full text-xs border border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              disabled={suma !== l.cantidadTotal}
              onClick={confirmar}
              className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 disabled:opacity-40"
            >
              Confirmar
            </button>
          </div>
        </div>

        {!esDos && (
          <div className="text-[11px] tabular-nums">
            <span
              className={
                diff === 0
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : diff > 0
                    ? 'text-amber-700 dark:text-amber-400 font-medium'
                    : 'text-red-600 dark:text-red-400 font-medium'
              }
            >
              Asignadas: {suma} / {l.cantidadTotal}
              {diff > 0 ? ` · Faltan ${diff}` : diff < 0 ? ` · Sobran ${Math.abs(diff)}` : ' ✓'}
            </span>
          </div>
        )}
      </div>
    );
  };

  const hayDescuadreVivo = useMemo(() => {
    if (!controlImportacion) return false;
    if (controlImportacion.tipoArchivo === 'ALTA_CLIENTE_DOCX') return false;
    const unidadesVivas = Math.max(
      0,
      totalesBorrador.totalUnidades - controlImportacion.unidadesBaseBorrador
    );
    const declaradas = controlImportacion.auditoria.unidadesDeclaradasArchivo;
    if (
      controlImportacion.tipoArchivo === 'IMAGEN_O_PDF_ESCANEADO' &&
      unidadesVivas === 0 &&
      declaradas === null
    ) {
      return false;
    }
    const difU = declaradas !== null && unidadesVivas !== declaradas;
    const difImp =
      controlImportacion.auditoria.diferenciaImporte !== null &&
      Math.abs(controlImportacion.auditoria.diferenciaImporte) > 1;
    return difU || difImp;
  }, [controlImportacion, totalesBorrador.totalUnidades]);

  const handleSubmit = async (bypassDup = false): Promise<void> => {
    if (guardandoPedido) return;
    if (!form.cliente.trim()) {
      onNotify('Ingresá el nombre del cliente o negocio.', 'amber');
      return;
    }
    if (lineasBorrador.length === 0) {
      onNotify('Cargá al menos un artículo desde un archivo o en carga manual.', 'amber');
      return;
    }
    if (advertenciasExcel.length > 0) {
      onNotify('Confirmá o descartá las alertas del archivo antes de guardar.', 'red');
      return;
    }
    if (hayDescuadreVivo && controlImportacion && !controlImportacion.descuadreConfirmado) {
      onNotify('Confirmá el control de totales antes de guardar.', 'red');
      return;
    }
    if (
      controlImportacion &&
      controlImportacion.duplicados.length > 0 &&
      !controlImportacion.duplicadosConfirmados
    ) {
      onNotify('Confirmá los códigos repetidos antes de guardar.', 'amber');
      return;
    }
    if (
      controlImportacion &&
      controlImportacion.correcciones.length > 0 &&
      !controlImportacion.correccionesRevisadas
    ) {
      onNotify('Revisá las correcciones automáticas antes de guardar.', 'amber');
      return;
    }
    if (
      controlImportacion &&
      controlImportacion.requiereConfirmacionHumana &&
      !controlImportacion.confirmacionHumanaOk
    ) {
      onNotify('Confirmá los datos extraídos de la imagen antes de guardar.', 'amber');
      return;
    }

    if (!bypassDup && !duplicadoConfirmado) {
      const dup = detectarPedidoDuplicado({
        cliente: form.cliente.trim(),
        unidades: totalesBorrador.totalUnidades,
        observaciones: form.observaciones.trim(),
        ahora: Date.now(),
        pedidos: pedidosRecientes
      });
      if (dup) {
        setDuplicadoPendiente(dup);
        return;
      }
    }

    const totalEst = totalesBorrador.totalFacturado;
    const pagosLista = esAdmin ? (form.pagosIniciales ?? []) : [];
    const chequesEnviar = esAdmin && form.cheques.length > 0 ? form.cheques : undefined;
    const sumPagosCents = pagosLista.reduce((acc, pg) => acc + toCents(pg.monto), 0);
    const sumChequesCents = chequesEnviar
      ? chequesEnviar.reduce((acc, c) => acc + toCents(c.monto), 0)
      : 0;

    if (sumPagosCents + sumChequesCents > toCents(totalEst)) {
      const exceso = fromCents(sumPagosCents + sumChequesCents - toCents(totalEst));
      onNotify(
        `Los cobros directos + cheques superan el total del pedido por ${formatARS(exceso)}. Ajustá los importes antes de guardar.`,
        'red'
      );
      return;
    }

    const montoAbonado = fromCents(sumPagosCents);
    const montoCheque = fromCents(sumChequesCents);
    const medioPagoEfectivo: MedioPago = !esAdmin
      ? 'Sin pagar'
      : chequesEnviar && chequesEnviar.length > 0
        ? 'Cheque'
        : montoAbonado > 0
          ? 'Transferencia / Efectivo'
          : 'Sin pagar';

    await onGuardar({
      cliente: form.cliente.trim(),
      vendedor: form.vendedor,
      whatsapp: form.whatsapp.trim(),
      fechaPedido: form.fechaPedido || getTodayISO(),
      despachoPrevisto: form.despachoPrevisto || addDaysISO(getTodayISO(), 5),
      observaciones: form.observaciones.trim(),
      descuentoPorc: esAdmin ? form.descuentoPorc : 0,
      medioPago: medioPagoEfectivo,
      montoAbonado,
      montoAbonadoDirecto: montoAbonado,
      montoCheque,
      fechaRecepcionCheque: '',
      fechaAcreditacionCheque: '',
      detalleCheque: '',
      ...(chequesEnviar ? { cheques: chequesEnviar } : {}),
      ...(pagosLista.length > 0 ? { pagosIniciales: pagosLista } : {}),
      lineas: lineasBorrador
    });
  };

  const fpPrecioNum = round2(parseFloat(fpPrecioNeto.replace(',', '.')) || 0);
  const fpPrecioConIva = round2(fpPrecioNum * 1.21);

  const hayDatosEnBorrador =
    lineasBorrador.length > 0 || form.cliente.trim().length > 0 || form.observaciones.trim().length > 0;

  const faltantesParaGuardar: string[] = [];
  if (!form.cliente.trim()) faltantesParaGuardar.push('Falta nombre del cliente');
  if (lineasBorrador.length === 0) faltantesParaGuardar.push('Cargá al menos 1 artículo');
  if (advertenciasExcel.length > 0) faltantesParaGuardar.push('Revisá las alertas pendientes');
  if (hayDescuadreVivo && controlImportacion && !controlImportacion.descuadreConfirmado) {
    faltantesParaGuardar.push('Confirmá la diferencia en el control de totales');
  }
  if (
    controlImportacion &&
    controlImportacion.duplicados.length > 0 &&
    !controlImportacion.duplicadosConfirmados
  ) {
    faltantesParaGuardar.push('Confirmá códigos repetidos en el archivo');
  }
  if (
    controlImportacion &&
    controlImportacion.correcciones.length > 0 &&
    !controlImportacion.correccionesRevisadas
  ) {
    faltantesParaGuardar.push('Revisá las correcciones sugeridas');
  }
  if (
    controlImportacion &&
    controlImportacion.requiereConfirmacionHumana &&
    !controlImportacion.confirmacionHumanaOk
  ) {
    faltantesParaGuardar.push('Confirmá los datos de la imagen');
  }

  const msgReclamoBorrador = generarMensajeWhatsApp(
    form.cliente.trim(),
    proximoNumeroPedido,
    lineasBorrador,
    catalogoCompleto
  );
  const waUrlBorrador = buildWhatsAppUrl(form.whatsapp, msgReclamoBorrador);

  return (
    <div className="max-w-[1280px] mx-auto space-y-5">
      <datalist id={clientesListId}>
        {clientesConocidos.map((c) => (
          <option key={c.cliente} value={c.cliente} />
        ))}
      </datalist>

      <input
        ref={fileInputListaRef}
        type="file"
        multiple
        accept=".xlsx,.xls,.ods,.csv,.pdf,.docx,.jpg,.jpeg,.png,.webp"
        className="hidden"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            void procesarArchivos(e.target.files);
          }
          e.target.value = '';
        }}
      />

      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onVolver}
            className="erp-btn-ghost p-1.5"
            aria-label="Volver a pedidos"
          >
            <ArrowLeft className="w-4 h-4" strokeWidth={1.6} />
          </button>
          <div>
            <h1 className="text-[18px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              Nuevo pedido{' '}
              <span className="erp-num text-[#8E8E93] dark:text-[#71717A] font-normal">
                #{proximoNumeroPedido}
              </span>
            </h1>
            <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1AA]">
              Cargá el Excel Lista N° 006 o ingresá cantidades a mano.
            </p>
          </div>
        </div>

        {hayDatosEnBorrador && (
          confirmDescartar ? (
            <div className="inline-flex items-center gap-1.5 text-xs bg-red-500/10 border border-red-500/25 rounded-full px-3 py-1">
              <span className="text-red-700 dark:text-red-300 font-medium">¿Descartar borrador?</span>
              <button
                type="button"
                onClick={handleDescartarBorrador}
                className="px-2 py-0.5 rounded-full bg-red-600 text-white font-semibold"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmDescartar(false)}
                className="px-1.5 py-0.5 text-[#6E6E73] dark:text-[#A1A1AA]"
              >
                No
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDescartar(true)}
              className="text-xs text-[#6E6E73] hover:text-red-600 dark:text-[#A1A1AA] dark:hover:text-red-400 transition-colors"
            >
              Descartar borrador
            </button>
          )
        )}
      </div>

      <div className="lg:grid lg:grid-cols-12 lg:gap-6 items-start space-y-6 lg:space-y-0">
        <div className="lg:col-span-7 xl:col-span-8 space-y-6">

      <section className="bg-white dark:bg-[#141417] rounded-2xl border border-[#EAEAEA] dark:border-[#26262B] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 space-y-4">
        <h2 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">1. Datos del pedido</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2 space-y-1.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300">Cliente o negocio *</label>
              {clienteCoincidente && !form.whatsapp.trim() && (clienteCoincidente.whatsapp || clienteCoincidente.vendedor) && (
                <button
                  type="button"
                  onClick={() => {
                    setForm((prev) => ({
                      ...prev,
                      vendedor: clienteCoincidente.vendedor || prev.vendedor,
                      whatsapp: clienteCoincidente.whatsapp || prev.whatsapp
                    }));
                    onNotify(`Completados vendedor y WhatsApp de ${clienteCoincidente.cliente}.`, 'green');
                  }}
                  className="text-[11px] font-medium px-2.5 py-0.5 rounded-full bg-[#FCE7F3] text-[#111111] border border-[#F4B8D1] dark:bg-[#F4B6CE]/15 dark:text-[#FCE7F3] dark:border-[#F4B6CE]/30"
                >
                  Usar datos anteriores (vendedor y WhatsApp)
                </button>
              )}
            </div>
            <input
              type="text"
              list={clientesListId}
              value={form.cliente}
              onChange={(e) => setForm((prev) => ({ ...prev, cliente: e.target.value }))}
              placeholder="Ej. Casa Lorenzo, Pañalera Nuevo Mundo..."
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Vendedor</label>
            <select
              value={form.vendedor}
              onChange={(e) => setForm((prev) => ({ ...prev, vendedor: e.target.value }))}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
            >
              {VENDEDORES_MIBI.map((v) => (
                <option key={v} value={v}>
                  {v}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">WhatsApp del cliente</label>
            <input
              type="text"
              value={form.whatsapp}
              onChange={(e) => setForm((prev) => ({ ...prev, whatsapp: e.target.value }))}
              placeholder="Ej. 11-5606-9384"
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Fecha pedido</label>
            <input
              type="date"
              value={form.fechaPedido}
              onChange={(e) => setForm((prev) => ({ ...prev, fechaPedido: e.target.value }))}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Despacho previsto</label>
            <input
              type="date"
              value={form.despachoPrevisto}
              onChange={(e) => setForm((prev) => ({ ...prev, despachoPrevisto: e.target.value }))}
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70 tabular-nums"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Descuento (%)</label>
            <input
              type="number"
              min={0}
              max={100}
              step="0.5"
              disabled={!esAdmin}
              value={esAdmin ? form.descuentoPorc : 0}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) =>
                setForm((prev) => ({
                  ...prev,
                  descuentoPorc: Math.max(0, Math.min(100, Number(e.target.value) || 0))
                }))
              }
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70 tabular-nums disabled:bg-zinc-50 dark:disabled:bg-[#141417] disabled:text-zinc-400 dark:disabled:text-zinc-500"
            />
          </div>

          <div>
            <label className="block text-xs font-medium text-zinc-600 dark:text-zinc-300 mb-1.5">Observaciones</label>
            <input
              type="text"
              value={form.observaciones}
              onChange={(e) => setForm((prev) => ({ ...prev, observaciones: e.target.value }))}
              placeholder="Notas internas o entrega..."
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
            />
          </div>
        </div>
      </section>

      <section className="bg-white dark:bg-[#141417] rounded-2xl border border-[#EAEAEA] dark:border-[#26262B] shadow-[0_1px_2px_rgba(0,0,0,0.03)] p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-semibold text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
            2. Artículos (LISTA N° 006 y adicionales)
          </h2>
          <div className="inline-flex items-center p-0.5 rounded-full bg-zinc-100 dark:bg-[#1B1B1F] border border-zinc-200/70 dark:border-[#26262B]">
            <button
              type="button"
              onClick={() => setModoCargaManual(false)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                !modoCargaManual
                  ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              Subir Excel
            </button>
            <button
              type="button"
              onClick={() => setModoCargaManual(true)}
              className={`px-3 py-1 rounded-full text-xs font-medium transition-colors ${
                modoCargaManual
                  ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              Cargar cantidades a mano
            </button>
          </div>
        </div>

        {!modoCargaManual ? (
          <div className="space-y-3">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setArrastrandoArchivo(true);
              }}
              onDragLeave={() => setArrastrandoArchivo(false)}
              onDrop={(e) => {
                e.preventDefault();
                setArrastrandoArchivo(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  void procesarArchivos(e.dataTransfer.files);
                }
              }}
              onClick={() => {
                if (!analizandoArchivo) fileInputListaRef.current?.click();
              }}
              className={`cursor-pointer rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-colors duration-150 ${
                analizandoArchivo ? 'opacity-65 pointer-events-none' : ''
              } ${
                arrastrandoArchivo
                  ? 'border-[#F4B6CE] bg-pink-50/40 dark:border-[#F4B6CE] dark:bg-[#F4B6CE]/10'
                  : 'border-zinc-200 hover:border-zinc-300 bg-[#FAFAFA] dark:bg-[#101014] dark:border-[#2E2E36] dark:hover:border-[#F4B6CE]/50'
              }`}
            >
              <FileSpreadsheet className="w-7 h-7 mx-auto text-zinc-400 dark:text-zinc-500" strokeWidth={1.5} />
              <p className="mt-2.5 text-sm font-medium text-[#111111] dark:text-[#F4F4F5]">
                {analizandoArchivo
                  ? 'Analizando archivo...'
                  : nombreArchivoCargado
                    ? `Cargado: ${nombreArchivoCargado}`
                    : 'Arrastrá el pedido del cliente o hacé clic para elegir'}
              </p>
              <p className="mt-1 text-xs text-zinc-400 dark:text-zinc-500">
                Soporta Excel, LibreOffice (.ods), CSV, Factura AFIP o Pedido PDF, Alta en Word (.docx) e imágenes
              </p>
            </div>

            {importacionPendiente && (
              <div className="rounded-xl border border-amber-200/80 bg-amber-50/70 dark:bg-amber-500/10 dark:border-amber-500/25 p-3.5 text-xs space-y-2">
                <div className="font-medium text-amber-900 dark:text-amber-200">
                  Ya tenés {lineasBorrador.length} ítems cargados. ¿Qué querés hacer con &ldquo;{importacionPendiente.file.name}&rdquo; ({importacionPendiente.res.lineas.length} ítems)?
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void handleResolverImportacionPendiente('reemplazar')}
                    className="px-3 py-1.5 rounded-full font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 transition-colors duration-150 active:scale-[0.98]"
                  >
                    Reemplazar artículos actuales
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolverImportacionPendiente('sumar')}
                    className="px-3 py-1.5 rounded-full font-medium bg-white border border-zinc-200 text-[#111111] hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-[#F4F4F5] transition-colors duration-150 active:scale-[0.98]"
                  >
                    Sumar a los actuales
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleResolverImportacionPendiente('cancelar')}
                    className="px-2.5 py-1.5 text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            )}

            {controlImportacion && (
              <PanelVerificacionImportacion
                control={controlImportacion}
                unidadesActualesBorrador={totalesBorrador.totalUnidades}
                alertasActivasCount={advertenciasExcel.length}
                visionDisponible={visionDisponibleActual}
                extrayendoVision={extrayendoVision}
                onCambiarHoja={(nombreHoja) => void handleCambiarHoja(nombreHoja)}
                onConfirmarDescuadre={() =>
                  setControlImportacion((prev) =>
                    prev ? { ...prev, descuadreConfirmado: true } : null
                  )
                }
                onIrAAlertas={() =>
                  alertasSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
                }
                onDeshacerCampo={handleDeshacerCampoImport}
                onAplicarCampoIgual={handleAplicarCampoImportIgual}
                onAprobarCorrecciones={() =>
                  setControlImportacion((prev) =>
                    prev ? { ...prev, correccionesRevisadas: true } : null
                  )
                }
                onCambiarCorreccion={handleCambiarCorreccion}
                onConfirmarDuplicados={() =>
                  setControlImportacion((prev) =>
                    prev ? { ...prev, duplicadosConfirmados: true } : null
                  )
                }
                onExtraerConVision={
                  visionDisponibleActual ? () => void handleExtraerConVision() : undefined
                }
                onConfirmarDatosVision={() =>
                  setControlImportacion((prev) =>
                    prev ? { ...prev, confirmacionHumanaOk: true } : null
                  )
                }
              />
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={busquedaCatalogo}
                onChange={(e) => setBusquedaCatalogo(e.target.value)}
                placeholder="Filtrar catálogo por nombre, código o rubro..."
                className="flex-1 min-w-[200px] px-3.5 py-2 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
              />
              {cargadosManualCount > 0 && (
                <button
                  type="button"
                  onClick={() => setSoloCargados((prev) => !prev)}
                  className={`px-3 py-2 rounded-xl text-xs font-medium border transition-colors shrink-0 tabular-nums ${
                    soloCargados
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:text-zinc-200 dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
                  }`}
                >
                  Solo cargados ({cargadosManualCount})
                </button>
              )}
            </div>
            <div className="max-h-72 overflow-y-auto divide-y divide-zinc-200/60 dark:divide-[#26262B]/80 border border-zinc-200/80 dark:border-[#26262B] rounded-xl">
              {catalogoFiltradoManual.map((prod) => {
                const val = cantidadesManuales[prod.idGrupo] ?? 0;
                return (
                  <div key={prod.idGrupo} className="px-3.5 py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-[#111111] dark:text-[#F4F4F5] truncate flex items-center gap-1.5">
                        <span className="truncate">{prod.nombre}</span>
                        {prod.esCustom && (
                          <span className="px-1.5 py-0.5 rounded bg-[#FCE7F3] text-[#111111] dark:bg-[#F4B6CE]/15 dark:text-[#FCE7F3] text-[10px] font-medium shrink-0">
                            Extra
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                        {prod.variantes.map((v) => v.codigo).join(' / ')} · {prod.rubro} ·{' '}
                        {formatARSCompacto(prod.precioNeto)} neto
                      </div>
                    </div>
                    <input
                      type="number"
                      min={0}
                      value={val === 0 ? '' : val}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => handleCambioCantidadManual(prod, e.target.value)}
                      placeholder="0"
                      className="w-20 px-2.5 py-1.5 text-sm text-right bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg tabular-nums placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (mostrarFueraPlanilla) {
                  resetFueraPlanilla();
                  setMostrarFueraPlanilla(false);
                } else {
                  resetFueraPlanilla();
                  setMostrarFueraPlanilla(true);
                }
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 text-[#111111] dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:border-[#2E2E35] dark:text-[#F4F4F5] transition-colors"
              title="Ej. Pilusos o artículos nuevos"
            >
              <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
              Producto fuera de planilla
            </button>
            {lineasBorrador.length === 0 && (
              <button
                type="button"
                onClick={handleCargarEjemploLista006}
                className="text-xs text-zinc-400 hover:text-[#111111] dark:text-zinc-500 dark:hover:text-[#F4F4F5] underline underline-offset-2 transition-colors"
              >
                Probar con planilla de ejemplo
              </button>
            )}
          </div>
          {lineasBorrador.length > 0 && (
            confirmVaciarArticulos ? (
              <div className="inline-flex items-center gap-1.5 text-xs bg-red-50 border border-red-200 dark:bg-red-500/10 dark:border-red-500/25 rounded-full px-3 py-1">
                <span className="text-red-800 dark:text-red-200">¿Vaciar {lineasBorrador.length} ítems?</span>
                <button
                  type="button"
                  onClick={() => {
                    setLineasBorrador([]);
                    setCantidadesManuales({});
                    limpiarEstadoAlertas();
                    setNombreArchivoCargado('');
                    setControlImportacion(null);
                    setSoloCargados(false);
                    setConfirmVaciarArticulos(false);
                  }}
                  className="px-2 py-0.5 rounded-full bg-red-600 text-white font-semibold"
                >
                  Sí
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmVaciarArticulos(false)}
                  className="px-1.5 py-0.5 text-zinc-600 dark:text-zinc-300"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmVaciarArticulos(true)}
                className="text-xs text-zinc-400 hover:text-red-600 dark:hover:text-red-400 transition-colors"
              >
                Vaciar artículos
              </button>
            )
          )}
        </div>

        {mostrarFueraPlanilla && (
          <form
            ref={fueraPlanillaRef}
            onSubmit={(e) => void handleAgregarFueraPlanilla(e)}
            className="bg-[#FAFAFA] dark:bg-[#1B1B1F] rounded-2xl border border-zinc-200/80 dark:border-[#26262B] p-4 space-y-3.5 text-xs"
          >
            <div className="flex items-center justify-between">
              <div>
                <div className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                  {alertaCreandoId ? 'Crear producto desde alerta del Excel' : 'Agregar producto fuera de planilla'}
                </div>
                <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {alertaCreandoId
                    ? 'Confirmá nombre y precio real del catálogo antes de sumar al pedido.'
                    : 'Ej. Pilusos o artículos nuevos'}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  resetFueraPlanilla();
                  setMostrarFueraPlanilla(false);
                }}
                className="p-1 text-zinc-400 hover:text-zinc-800 dark:hover:text-[#F4F4F5]"
              >
                <X className="w-4 h-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Nombre del producto *</label>
                <input
                  type="text"
                  value={fpNombre}
                  onChange={(e) => setFpNombre(e.target.value)}
                  placeholder="Ej. Piluso Shark"
                  className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                />
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Rubro *</label>
                <div className="flex gap-2">
                  <select
                    value={fpRubroSel}
                    onChange={(e) => setFpRubroSel(e.target.value)}
                    className="flex-1 px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl"
                  >
                    {rubrosDisponibles.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                    <option value="__OTRO__">Otro rubro...</option>
                  </select>
                  {fpRubroSel === '__OTRO__' && (
                    <input
                      type="text"
                      value={fpRubroCustom}
                      onChange={(e) => setFpRubroCustom(e.target.value)}
                      placeholder="Ej. PILUSOS"
                      className="w-28 px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl uppercase placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                    />
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Precio neto unitario ($)</label>
                <input
                  type="number"
                  min={0}
                  step="0.01"
                  value={fpPrecioNeto}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setFpPrecioNeto(e.target.value)}
                  placeholder="0.00"
                  className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                />
                <div className="text-[11px] text-zinc-400 dark:text-zinc-500 mt-1 tabular-nums flex flex-wrap items-center justify-between gap-1.5">
                  <span>Con IVA 21%: {formatARS(fpPrecioConIva)}</span>
                  {fpPrecioExcelHint !== null && fpPrecioExcelHint > 0 && (
                    <span className="inline-flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
                      <span>En el Excel figura {formatARS(fpPrecioExcelHint)}</span>
                      <button
                        type="button"
                        onClick={() => setFpPrecioNeto(String(fpPrecioExcelHint))}
                        className="px-2 py-0.5 rounded-full bg-zinc-200/80 hover:bg-zinc-300 text-[#111111] dark:bg-[#2A2A32] dark:hover:bg-[#35353F] dark:text-[#F4F4F5] font-medium transition-colors"
                      >
                        Usar {formatARSCompacto(fpPrecioExcelHint)}
                      </button>
                    </span>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Variantes</label>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setFpTipoVar('unico')}
                    className={`py-2 px-3 rounded-xl border font-medium ${
                      fpTipoVar === 'unico'
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                        : 'bg-white text-zinc-700 border-zinc-200 dark:bg-[#141417] dark:text-zinc-300 dark:border-[#2E2E35]'
                    }`}
                  >
                    Único
                  </button>
                  <button
                    type="button"
                    onClick={() => setFpTipoVar('multiple')}
                    className={`py-2 px-3 rounded-xl border font-medium ${
                      fpTipoVar === 'multiple'
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                        : 'bg-white text-zinc-700 border-zinc-200 dark:bg-[#141417] dark:text-zinc-300 dark:border-[#2E2E35]'
                    }`}
                  >
                    Con talles o colores
                  </button>
                </div>
              </div>
            </div>

            {fpTipoVar === 'unico' ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Código (opcional)</label>
                  <input
                    type="text"
                    value={fpCodigoUnico}
                    onChange={(e) => setFpCodigoUnico(e.target.value)}
                    placeholder="Vacío → automático"
                    className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums uppercase placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Cantidad pedida *</label>
                  <input
                    type="number"
                    min={1}
                    value={fpCantidadTotal}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setFpCantidadTotal(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums"
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Opciones (indicá cantidad en cada una o dejá vacío para definir después)
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      setFpVariantes((prev) => [...prev, { codigo: '', etiqueta: '', cantidad: '' }])
                    }
                    className="text-[11px] font-medium text-zinc-800 dark:text-zinc-200 hover:underline inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3" strokeWidth={1.75} /> Agregar variante
                  </button>
                </div>
                {fpVariantes.map((v, idx) => (
                  <div key={idx} className="flex items-center gap-2">
                    <input
                      type="text"
                      value={v.codigo}
                      onChange={(e) =>
                        setFpVariantes((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, codigo: e.target.value } : item))
                        )
                      }
                      placeholder="Cód. (opc.)"
                      className="w-24 px-2.5 py-1.5 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg tabular-nums uppercase placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                    />
                    <input
                      type="text"
                      value={v.etiqueta}
                      onChange={(e) =>
                        setFpVariantes((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, etiqueta: e.target.value } : item))
                        )
                      }
                      placeholder={`Talle o color #${idx + 1}`}
                      className="flex-1 px-2.5 py-1.5 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                    />
                    <input
                      type="number"
                      min={0}
                      value={v.cantidad}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) =>
                        setFpVariantes((prev) =>
                          prev.map((item, i) => (i === idx ? { ...item, cantidad: e.target.value } : item))
                        )
                      }
                      placeholder="Cant."
                      className="w-20 px-2.5 py-1.5 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg text-right tabular-nums placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                    />
                    {fpVariantes.length > 2 && (
                      <button
                        type="button"
                        onClick={() => setFpVariantes((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1.5 text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                        aria-label="Quitar variante"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    )}
                  </div>
                ))}

                {fpVariantes.every((v) => !(parseInt(v.cantidad, 10) > 0)) && (
                  <div>
                    <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                      Cantidad total pendiente de definir
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={fpCantidadTotal}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => setFpCantidadTotal(e.target.value)}
                      className="w-32 px-3 py-1.5 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg tabular-nums"
                    />
                  </div>
                )}
              </div>
            )}

            <label className="flex items-center gap-2 pt-1 cursor-pointer select-none text-zinc-700 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={fpGuardarEnCatalogo}
                onChange={(e) => setFpGuardarEnCatalogo(e.target.checked)}
                className="w-4 h-4 rounded border-zinc-300 dark:border-zinc-600 text-zinc-900 accent-zinc-900 dark:accent-[#F4B6CE]"
              />
              <span>Guardar en el catálogo para próximos pedidos</span>
            </label>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  resetFueraPlanilla();
                  setMostrarFueraPlanilla(false);
                }}
                className="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-zinc-600 dark:text-zinc-300"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={fpGuardando}
                className="px-4 py-2 rounded-full bg-zinc-900 text-white font-medium hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white disabled:opacity-50"
              >
                {fpGuardando
                  ? 'Guardando...'
                  : alertaCreandoId
                    ? 'Crear y sumar al pedido'
                    : 'Agregar al pedido'}
              </button>
            </div>
          </form>
        )}
      </section>

      {(advertenciasExcel.length > 0 || alertasIgnoradas.length > 0) && (
        <section
          ref={alertasSectionRef}
          className="bg-red-50/70 border border-red-200 dark:bg-red-500/10 dark:border-red-500/25 rounded-2xl p-5 space-y-3.5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-red-800 dark:text-red-300">
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" strokeWidth={1.75} />
              <span>
                {advertenciasExcel.length > 0
                  ? `Alertas del Excel para resolver (${advertenciasExcel.length})`
                  : `${alertasIgnoradas.length} ${alertasIgnoradas.length === 1 ? 'fila ignorada' : 'filas ignoradas'} del Excel`}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              {alertasIgnoradas.length > 0 && (
                <button
                  type="button"
                  onClick={handleRestaurarAlertasIgnoradas}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-white hover:bg-zinc-50 border border-red-200/80 text-red-700 dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:border-red-500/30 dark:text-red-300 font-medium transition-colors"
                >
                  <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                  Restaurar ({alertasIgnoradas.length})
                </button>
              )}

              {advertenciasExcel.length > 0 &&
                (confirmIgnorarTodas ? (
                  <div className="inline-flex items-center gap-1.5 bg-red-100/90 border border-red-300 dark:bg-red-950/60 dark:border-red-500/40 rounded-full px-2.5 py-1">
                    <span className="text-red-900 dark:text-red-200 font-medium">
                      ¿Ignorar las {advertenciasExcel.length}?
                    </span>
                    <button
                      type="button"
                      onClick={handleIgnorarTodasAlertas}
                      className="px-2 py-0.5 rounded-full bg-red-600 text-white font-semibold"
                    >
                      Sí
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmIgnorarTodas(false)}
                      className="px-1.5 py-0.5 text-zinc-700 dark:text-zinc-300"
                    >
                      No
                    </button>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmIgnorarTodas(true)}
                    className="font-medium text-red-700 dark:text-red-300 hover:underline"
                  >
                    Ignorar todas
                  </button>
                ))}
            </div>
          </div>

          {advertenciasExcel.length > 0 && (
            <div className="space-y-2.5">
              {advertenciasExcel.map((adv) => {
                const estaCorrigiendo = corrigiendoAlertaId === adv.id;
                const qCorr = normalizarTexto(busquedaCorreccion);
                const matchesCatalogo = estaCorrigiendo
                  ? catalogoCompleto
                      .filter((p) => {
                        if (!qCorr) return true;
                        return (
                          normalizarTexto(p.nombre).includes(qCorr) ||
                          normalizarTexto(p.rubro).includes(qCorr) ||
                          p.variantes.some((v) => normalizarTexto(v.codigo).includes(qCorr))
                        );
                      })
                      .slice(0, 6)
                  : [];

                return (
                  <div
                    key={adv.id}
                    className="rounded-xl bg-white dark:bg-[#1B1B1F] border border-red-200/80 dark:border-red-500/25 p-3.5 space-y-2.5 text-xs"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] tabular-nums">
                          <span className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                            Hoja {adv.hoja} · Fila {adv.fila}
                          </span>
                          <span className="px-2 py-0.5 rounded-md bg-zinc-100 text-zinc-700 dark:bg-[#2A2A32] dark:text-zinc-200 font-medium uppercase">
                            {adv.tipo === 'FILA_SIN_CODIGO'
                              ? 'Fila sin código'
                              : adv.tipo === 'FILA_OCULTA'
                                ? adv.codigo
                                  ? `Fila oculta · Cód. ${adv.codigo}`
                                  : 'Fila oculta'
                                : adv.tipo === 'FILA_TACHADA'
                                  ? adv.codigo
                                    ? `Fila tachada · Cód. ${adv.codigo}`
                                    : 'Fila tachada'
                                  : adv.tipo === 'ERROR_FORMULA'
                                    ? adv.codigo
                                      ? `Error de fórmula · Cód. ${adv.codigo}`
                                      : 'Error de fórmula'
                                    : adv.tipo === 'DESCUADRE_FILA'
                                      ? `Subtotal distinto · Cód. ${adv.codigo || '—'}`
                                      : adv.tipo === 'NOTA_CONTRADICTORIA'
                                        ? `Nota contradictoria · Cód. ${adv.codigo || '—'}`
                                        : `Cód. ${adv.codigo || '—'}`}
                          </span>
                          {adv.cantidadDetectada !== null && (
                            <span className="px-2 py-0.5 rounded-md bg-[#FCE7F3] text-[#111111] dark:bg-[#F4B6CE]/15 dark:text-[#FCE7F3] font-semibold">
                              {adv.cantidadDetectada} u.
                            </span>
                          )}
                          {adv.precioExcelReferencia !== null && (
                            <span className="px-2 py-0.5 rounded-md bg-zinc-50 text-zinc-500 border border-zinc-200/70 dark:bg-[#141417] dark:text-zinc-400 dark:border-[#2E2E35]">
                              En planilla: {formatARS(adv.precioExcelReferencia)}
                            </span>
                          )}
                        </div>

                        <div className="font-medium text-[#111111] dark:text-[#F4F4F5]">
                          {adv.descripcionExcel || adv.mensaje}
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px]">
                          <span className="text-red-600 dark:text-red-400">
                            {adv.tipo === 'CODIGO_DESCONOCIDO'
                              ? 'Código no reconocido en el catálogo vigente'
                              : adv.tipo === 'FILA_SIN_CODIGO'
                                ? 'Fila con cantidad detectada pero sin código de artículo'
                                : adv.mensaje}
                          </span>
                          {adv.notaDetectada && (
                            <span className="text-zinc-500 dark:text-zinc-400">
                              Detalle: {adv.notaDetectada}
                            </span>
                          )}
                        </div>
                      </div>

                      {(adv.tipo === 'CODIGO_DESCONOCIDO' ||
                        adv.tipo === 'FILA_SIN_CODIGO' ||
                        ((adv.tipo === 'FILA_OCULTA' || adv.tipo === 'FILA_TACHADA') &&
                          !adv.productoExistenteIdGrupo)) && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleIniciarCrearDesdeAlerta(adv)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                          >
                            <Plus className="w-3 h-3" strokeWidth={1.75} />
                            Crear y sumar
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setCorrigiendoAlertaId(estaCorrigiendo ? null : adv.id);
                              setBusquedaCorreccion('');
                            }}
                            className={`inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium border transition-colors ${
                              estaCorrigiendo
                                ? 'bg-zinc-100 border-zinc-300 text-[#111111] dark:bg-[#2A2A32] dark:border-[#3A3A44] dark:text-white'
                                : 'bg-white hover:bg-zinc-50 border-zinc-200 text-zinc-700 dark:bg-[#141417] dark:hover:bg-[#24242B] dark:border-[#2E2E35] dark:text-zinc-200'
                            }`}
                          >
                            <Search className="w-3 h-3" strokeWidth={1.75} />
                            Corregir código
                          </button>
                          <button
                            type="button"
                            onClick={() => handleIgnorarAlerta(adv)}
                            className="px-2.5 py-1.5 rounded-full text-[11px] text-zinc-500 hover:text-red-700 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-300 dark:hover:bg-red-500/10 transition-colors"
                          >
                            Ignorar fila
                          </button>
                        </div>
                      )}

                      {(adv.tipo === 'FILA_OCULTA' || adv.tipo === 'FILA_TACHADA') &&
                        Boolean(adv.productoExistenteIdGrupo) && (
                          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                            {(adv.cantidadDetectada ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAplicarCantidadEspecificaAlerta(adv, adv.cantidadDetectada!)
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                              >
                                <Check className="w-3 h-3" strokeWidth={1.75} />
                                Incluir igual ({adv.cantidadDetectada} u.)
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => handleIgnorarAlerta(adv)}
                              className="px-2.5 py-1.5 rounded-full text-[11px] text-zinc-500 hover:text-red-700 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-300 dark:hover:bg-red-500/10 transition-colors"
                            >
                              Ignorar fila
                            </button>
                          </div>
                        )}

                      {(adv.tipo === 'DESCUADRE_FILA' || adv.tipo === 'NOTA_CONTRADICTORIA') && (
                        <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                          {(adv.cantidadDetectada ?? 0) > 0 && adv.productoExistenteIdGrupo && (
                            <button
                              type="button"
                              onClick={() =>
                                handleAplicarCantidadEspecificaAlerta(adv, adv.cantidadDetectada!)
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                            >
                              <Check className="w-3 h-3" strokeWidth={1.75} />
                              Mantener {adv.cantidadDetectada} u.
                            </button>
                          )}
                          {adv.cantidadAlternativa != null &&
                            adv.cantidadAlternativa > 0 &&
                            adv.cantidadAlternativa !== adv.cantidadDetectada &&
                            adv.productoExistenteIdGrupo && (
                              <button
                                type="button"
                                onClick={() =>
                                  handleAplicarCantidadEspecificaAlerta(
                                    adv,
                                    adv.cantidadAlternativa!
                                  )
                                }
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium border border-zinc-200 bg-white hover:bg-zinc-50 text-zinc-800 dark:bg-[#141417] dark:hover:bg-[#24242B] dark:border-[#2E2E35] dark:text-zinc-100 transition-colors"
                              >
                                Usar {adv.cantidadAlternativa} u.
                              </button>
                            )}
                          <button
                            type="button"
                            onClick={() => handleIgnorarAlerta(adv)}
                            className="px-2.5 py-1.5 rounded-full text-[11px] text-zinc-500 hover:text-red-700 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-300 dark:hover:bg-red-500/10 transition-colors"
                          >
                            Ignorar fila
                          </button>
                        </div>
                      )}
                    </div>

                    {(adv.tipo === 'CANTIDAD_INVALIDA' || adv.tipo === 'ERROR_FORMULA') && (
                      <div className="flex flex-wrap items-center gap-2 pt-1 border-t border-zinc-100 dark:border-[#26262B]">
                        <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          Ingresá cantidad correcta{adv.cantidadRaw ? ` (leído: "${adv.cantidadRaw}")` : ''}:
                        </span>
                        <input
                          type="number"
                          min={1}
                          step={1}
                          value={cantidadesCorreccion[adv.id] ?? ''}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) =>
                            setCantidadesCorreccion((prev) => ({ ...prev, [adv.id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleCorregirCantidadAlerta(adv);
                            }
                          }}
                          placeholder="Ej. 4"
                          className="w-24 px-2.5 py-1.5 text-xs bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-lg tabular-nums placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                        />
                        <button
                          type="button"
                          onClick={() => handleCorregirCantidadAlerta(adv)}
                          className="px-3 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                        >
                          Aplicar
                        </button>
                        <button
                          type="button"
                          onClick={() => handleIgnorarAlerta(adv)}
                          className="px-2.5 py-1.5 rounded-full text-[11px] text-zinc-500 hover:text-red-700 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-300 dark:hover:bg-red-500/10 transition-colors ml-auto"
                        >
                          Ignorar fila
                        </button>
                      </div>
                    )}

                    {(adv.tipo === 'CODIGO_DESCONOCIDO' || adv.tipo === 'FILA_SIN_CODIGO') && estaCorrigiendo && (
                      <div className="pt-2.5 border-t border-zinc-200/70 dark:border-[#26262B] space-y-2.5">
                        {adv.sugerenciasCatalogo.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                              Coincidencias sugeridas del catálogo
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {adv.sugerenciasCatalogo.map((sug) => {
                                const prodSug = catalogoCompleto.find((p) => p.idGrupo === sug.idGrupo);
                                if (!prodSug) return null;
                                return (
                                  <button
                                    key={sug.idGrupo}
                                    type="button"
                                    onClick={() => handleVincularAlertaConProducto(adv, prodSug)}
                                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 text-left dark:bg-[#141417] dark:hover:bg-[#24242B] dark:border-[#2E2E35] transition-colors"
                                  >
                                    <span className="px-1.5 py-0.5 rounded bg-[#FCE7F3] text-[#111111] dark:bg-[#F4B6CE]/15 dark:text-[#FCE7F3] text-[10px] font-medium">
                                      {sug.motivo}
                                    </span>
                                    <span className="font-medium text-[#111111] dark:text-[#F4F4F5]">
                                      {sug.nombre}
                                    </span>
                                    <span className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                                      ({sug.codigos.join('/')})
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <input
                            type="text"
                            value={busquedaCorreccion}
                            onChange={(e) => setBusquedaCorreccion(e.target.value)}
                            placeholder="Buscar producto del catálogo por nombre, código o rubro..."
                            className="w-full px-3 py-1.5 text-xs bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                          />
                          <div className="max-h-40 overflow-y-auto divide-y divide-zinc-100 dark:divide-[#26262B] border border-zinc-200/80 dark:border-[#26262B] rounded-xl">
                            {matchesCatalogo.length === 0 ? (
                              <div className="px-3 py-2 text-[11px] text-zinc-400 dark:text-zinc-500">
                                No hay coincidencias para esa búsqueda.
                              </div>
                            ) : (
                              matchesCatalogo.map((prod) => (
                                <button
                                  key={prod.idGrupo}
                                  type="button"
                                  onClick={() => handleVincularAlertaConProducto(adv, prod)}
                                  className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-zinc-50 dark:hover:bg-[#24242B] transition-colors"
                                >
                                  <div className="min-w-0">
                                    <div className="font-medium text-[#111111] dark:text-[#F4F4F5] truncate">
                                      {prod.nombre}
                                    </div>
                                    <div className="text-[10px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                                      {prod.variantes.map((v) => v.codigo).join(' / ')} · {prod.rubro}
                                    </div>
                                  </div>
                                  <span className="text-[11px] font-medium text-zinc-600 dark:text-zinc-300 shrink-0 tabular-nums">
                                    {formatARSCompacto(prod.precioNeto)}
                                  </span>
                                </button>
                              ))
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {avisosPrecio.length > 0 && (
        <section className="bg-amber-50/60 border border-amber-200/80 dark:bg-amber-500/10 dark:border-amber-500/25 rounded-2xl p-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-medium text-amber-900 dark:text-amber-200">
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" strokeWidth={1.75} />
              <span>
                Se respetaron los precios netos vigentes del catálogo en {avisosPrecio.length}{' '}
                {avisosPrecio.length === 1 ? 'producto' : 'productos'} con importe distinto en el Excel.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setMostrarDetallePrecios((prev) => !prev)}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-800 dark:text-amber-300 hover:underline shrink-0"
            >
              {mostrarDetallePrecios ? (
                <>
                  Ocultar detalle <ChevronUp className="w-3.5 h-3.5" strokeWidth={1.75} />
                </>
              ) : (
                <>
                  Ver detalle <ChevronDown className="w-3.5 h-3.5" strokeWidth={1.75} />
                </>
              )}
            </button>
          </div>

          {mostrarDetallePrecios && (
            <div className="overflow-x-auto rounded-xl border border-amber-200/70 dark:border-amber-500/20 bg-white dark:bg-[#1B1B1F]">
              <table className="w-full text-[11px] tabular-nums">
                <thead>
                  <tr className="border-b border-zinc-100 dark:border-[#26262B] text-zinc-500 dark:text-zinc-400">
                    <th className="text-left font-medium px-3 py-2">Código</th>
                    <th className="text-left font-medium px-3 py-2">Producto</th>
                    <th className="text-right font-medium px-3 py-2">Excel</th>
                    <th className="text-right font-medium px-3 py-2">Vigente aplicado</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 dark:divide-[#26262B]">
                  {avisosPrecio.map((ap) => (
                    <tr key={ap.codigo}>
                      <td className="px-3 py-1.5 font-medium text-zinc-600 dark:text-zinc-300">{ap.codigo}</td>
                      <td className="px-3 py-1.5 text-[#111111] dark:text-[#F4F4F5]">{ap.nombreProducto}</td>
                      <td className="px-3 py-1.5 text-right text-zinc-400 dark:text-zinc-500 line-through">
                        {formatARS(ap.precioPlanilla)}
                      </td>
                      <td className="px-3 py-1.5 text-right font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatARS(ap.precioVigente)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {totalesBorrador.faltantes > 0 && (
        <section className="bg-red-50/60 border border-red-200/80 dark:bg-red-500/10 dark:border-red-500/25 rounded-2xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-xs font-semibold text-red-800 dark:text-red-300">
              Falta definir talle o color en {totalesBorrador.faltantes}{' '}
              {totalesBorrador.faltantes === 1 ? 'artículo' : 'artículos'}
            </div>

            <div className="inline-flex items-center gap-1.5">
              {waUrlBorrador ? (
                <>
                  <a
                    href={waUrlBorrador}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Enviar por WhatsApp
                  </a>
                  <button
                    type="button"
                    title="Copiar mensaje"
                    aria-label="Copiar mensaje para WhatsApp"
                    onClick={() =>
                      onCopyText('borrador-wsp', msgReclamoBorrador, 'Mensaje de consulta copiado.')
                    }
                    className="p-2 rounded-full bg-white border border-red-200 text-red-700 hover:bg-red-50 dark:bg-[#1B1B1F] dark:border-red-500/30 dark:text-red-300"
                  >
                    {copiadoId === 'borrador-wsp' ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
                    ) : (
                      <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                    )}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(
                      'borrador-wsp',
                      msgReclamoBorrador,
                      'Mensaje de consulta copiado para WhatsApp.'
                    )
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-red-200 text-red-700 hover:bg-red-50 dark:bg-[#1B1B1F] dark:border-red-500/30 dark:text-red-300 dark:hover:bg-red-500/15"
                >
                  {copiadoId === 'borrador-wsp' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
                  ) : (
                    <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.5} />
                  )}
                  {copiadoId === 'borrador-wsp' ? 'WhatsApp copiado' : 'Copiar para WhatsApp'}
                </button>
              )}
            </div>
          </div>

          <div className="space-y-2.5">
            {lineasBorrador
              .filter((l) => l.requiereRevision || l.estado !== 'OK')
              .map((l) => renderVariantResolverBorrador(l, 'pendiente'))}
          </div>
        </section>
      )}

        </div>

        {/* Columna derecha sticky: Visor de referencia + Resumen vivo + Cobro inicial + CTA */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-[72px] space-y-4">
          {archivoReferencia && (
            <VisorReferencia
              archivo={archivoReferencia}
              onCerrar={() => setArchivoReferencia(null)}
            />
          )}

          <section className="erp-surface rounded-[16px] p-5 space-y-4">
            {lineasBorrador.length === 0 ? (
              <div className="py-4 text-center space-y-1.5">
                <div className="text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Resumen del pedido
                </div>
                <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1AA]">
                  Agregá artículos desde Lista N° 006 o importá un archivo para ver totales y cobro inicial.
                </p>
              </div>
            ) : (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-semibold text-[#6E6E73] dark:text-[#A1A1AA] uppercase tracking-wider">
                    Resumen ({lineasBorrador.length}{' '}
                    {lineasBorrador.length === 1 ? 'ítem' : 'ítems'} · {totalesBorrador.totalUnidades} u.)
                  </h2>
                </div>

              <div className="max-h-96 overflow-y-auto divide-y divide-zinc-200/60 dark:divide-[#26262B]/80 border border-zinc-200/70 dark:border-[#26262B] rounded-xl">
                {lineasBorrador.map((l) => {
                  const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo);
                  const variantes = prod ? prod.variantes : l.desglose;
                  const esMultiResuelto = !l.requiereRevision && l.estado === 'OK' && variantes.length >= 2;
                  return (
                    <div key={l.idLinea} className="px-3.5 py-2.5 space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2.5">
                        <div className="min-w-0">
                          <div className="font-medium text-[#111111] dark:text-[#F4F4F5] truncate">
                            {l.nombreProducto}
                          </div>
                          <div className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                            {l.requiereRevision
                              ? `Pendiente definir (${l.cantidadTotal} u.)`
                              : `${formatARSCompacto(l.precioUnitarioNeto)} c/u neto · ${l.cantidadTotal} u.`}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          {!esMultiResuelto && (
                            <div className="inline-flex items-center rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-[#FAFAFA] dark:bg-[#1B1B1F]">
                              <button
                                type="button"
                                disabled={l.cantidadTotal <= 1}
                                onClick={() => handleAjusteRapidoLineaPaso3(l.idGrupo, l.cantidadTotal - 1)}
                                aria-label={`Restar ${l.nombreProducto}`}
                                className="p-1 text-zinc-600 hover:text-[#111111] dark:text-zinc-300 dark:hover:text-white disabled:opacity-35 disabled:cursor-not-allowed"
                              >
                                <Minus className="w-3 h-3" strokeWidth={1.75} />
                              </button>
                              <input
                                type="number"
                                min={1}
                                value={l.cantidadTotal}
                                onWheel={(e) => e.currentTarget.blur()}
                                onChange={(e) => {
                                  const n = parseInt(e.target.value, 10);
                                  if (Number.isFinite(n) && n >= 1) {
                                    handleAjusteRapidoLineaPaso3(l.idGrupo, n);
                                  }
                                }}
                                className="w-10 text-center text-xs font-medium bg-transparent text-[#111111] dark:text-[#F4F4F5] tabular-nums focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleAjusteRapidoLineaPaso3(l.idGrupo, l.cantidadTotal + 1)}
                                aria-label={`Sumar ${l.nombreProducto}`}
                                className="p-1 text-zinc-600 hover:text-[#111111] dark:text-zinc-300 dark:hover:text-white"
                              >
                                <Plus className="w-3 h-3" strokeWidth={1.75} />
                              </button>
                            </div>
                          )}
                          {esMultiResuelto && editandoLineaId !== l.idLinea && (
                            <button
                              type="button"
                              onClick={() => setEditandoLineaId(l.idLinea)}
                              className="text-[11px] text-zinc-400 hover:text-[#111111] dark:text-zinc-500 dark:hover:text-[#F4F4F5] inline-flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" strokeWidth={1.5} />
                              Repartir
                            </button>
                          )}
                          <span className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                            {formatARS(round2(l.precioUnitarioNeto * l.cantidadTotal))}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleEliminarLineaBorrador(l.idGrupo)}
                            className="p-1 text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                            aria-label="Quitar artículo"
                          >
                            <X className="w-3.5 h-3.5" strokeWidth={1.5} />
                          </button>
                        </div>
                      </div>

                      {esMultiResuelto && editandoLineaId !== l.idLinea && (
                        <div className="flex flex-wrap gap-1.5">
                          {variantes.map((v) => {
                            const qtyVar = l.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0;
                            const esUltimaUnidad = qtyVar <= 1 && l.cantidadTotal <= 1;
                            return (
                              <div
                                key={v.codigo}
                                className="inline-flex items-center gap-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200/80 dark:border-[#26262B] px-2 py-1 text-[11px]"
                              >
                                <span className="text-zinc-600 dark:text-zinc-300 truncate max-w-[140px]">
                                  {v.codigo} {v.etiqueta}
                                </span>
                                <div className="inline-flex items-center rounded border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]">
                                  <button
                                    type="button"
                                    disabled={qtyVar <= 0 || esUltimaUnidad}
                                    onClick={() => handleAjusteVariantePaso3(l.idGrupo, v.codigo, qtyVar - 1)}
                                    aria-label={`Restar ${v.etiqueta}`}
                                    className="p-0.5 text-zinc-600 hover:text-[#111111] dark:text-zinc-300 dark:hover:text-white disabled:opacity-30 disabled:cursor-not-allowed"
                                  >
                                    <Minus className="w-2.5 h-2.5" strokeWidth={1.75} />
                                  </button>
                                  <input
                                    type="number"
                                    min={0}
                                    value={qtyVar}
                                    onWheel={(e) => e.currentTarget.blur()}
                                    onChange={(e) => {
                                      const n = parseInt(e.target.value, 10);
                                      handleAjusteVariantePaso3(
                                        l.idGrupo,
                                        v.codigo,
                                        Number.isFinite(n) ? Math.max(0, n) : 0
                                      );
                                    }}
                                    className="w-7 text-center text-[11px] font-medium bg-transparent text-[#111111] dark:text-[#F4F4F5] tabular-nums focus:outline-none"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleAjusteVariantePaso3(l.idGrupo, v.codigo, qtyVar + 1)}
                                    aria-label={`Sumar ${v.etiqueta}`}
                                    className="p-0.5 text-zinc-600 hover:text-[#111111] dark:text-zinc-300 dark:hover:text-white"
                                  >
                                    <Plus className="w-2.5 h-2.5" strokeWidth={1.75} />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}

                      {editandoLineaId === l.idLinea && renderVariantResolverBorrador(l, 'edicion')}
                    </div>
                  );
                })}
              </div>

              <div className="pt-2 space-y-1.5 text-xs erp-num">
                <div className="flex justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
                  <span>Subtotal Neto</span>
                  <span>{formatARS(totalesBorrador.subtotalNeto)}</span>
                </div>
                {totalesBorrador.montoDescuento > 0 && (
                  <>
                    <div className="flex justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
                      <span>Descuento ({form.descuentoPorc}%)</span>
                      <span>-{formatARS(totalesBorrador.montoDescuento)}</span>
                    </div>
                    <div className="flex justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
                      <span>Base Imponible</span>
                      <span>{formatARS(totalesBorrador.baseImponible)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
                  <span>IVA 21%</span>
                  <span>{formatARS(totalesBorrador.iva21)}</span>
                </div>
                <div className="flex justify-between text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                  <span>Total Facturado</span>
                  <span>{formatARS(totalesBorrador.totalFacturado)}</span>
                </div>
              </div>

              {esAdmin && (
                <CobroInicialSection
                  totalFacturado={totalesBorrador.totalFacturado}
                  pagos={form.pagosIniciales ?? []}
                  onChangePagos={(next) => setForm((prev) => ({ ...prev, pagosIniciales: next }))}
                  cheques={form.cheques}
                  onChangeCheques={(next) => setForm((prev) => ({ ...prev, cheques: next }))}
                  onNotify={onNotify}
                />
              )}
            </>
          )}

          {faltantesParaGuardar.length > 0 && (
            <p className="text-xs text-amber-700 dark:text-amber-400 text-center">
              Para guardar: {faltantesParaGuardar.join(' · ')}.
            </p>
          )}

          {duplicadoPendiente && (
            <div className="rounded-[12px] border border-amber-500/30 bg-amber-500/10 p-3.5 text-xs space-y-2.5">
              <div className="font-medium text-amber-900 dark:text-amber-200">
                Ya hay un pedido muy parecido para este cliente (#{duplicadoPendiente.numeroPedido} ·{' '}
                {duplicadoPendiente.lineas.reduce((s, l) => s + l.cantidadTotal, 0)} u.). ¿Seguro que querés guardarlo como nuevo?
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setDuplicadoConfirmado(true);
                    setDuplicadoPendiente(null);
                    void handleSubmit(true);
                  }}
                  className="px-3.5 py-1.5 rounded-[10px] font-semibold bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]"
                >
                  Guardar igual
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicadoPendiente(null)}
                  className="erp-btn-ghost px-3 py-1.5"
                >
                  Cancelar
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            disabled={guardandoPedido || faltantesParaGuardar.length > 0}
            onClick={() => void handleSubmit()}
            className="w-full py-2.5 rounded-[10px] text-[13px] font-semibold bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#111114] transition-colors disabled:opacity-45 disabled:cursor-not-allowed"
          >
            {guardandoPedido ? 'Guardando...' : 'Guardar pedido'}
          </button>
          </section>
        </div>
      </div>
    </div>
  );
}

const MEDIOS_COBRO_INICIAL: ReadonlyArray<MedioPagoLedger> = [
  'TRANSFERENCIA',
  'EFECTIVO',
  'QR_MODO',
  'TARJETA',
  'RETENCION_NC'
];

function CobroInicialSection({
  totalFacturado,
  pagos,
  onChangePagos,
  cheques,
  onChangeCheques,
  onNotify
}: {
  totalFacturado: number;
  pagos: PagoPedidoInput[];
  onChangePagos: (next: PagoPedidoInput[]) => void;
  cheques: ChequeInput[];
  onChangeCheques: (next: ChequeInput[]) => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
}): React.JSX.Element {
  const [abierto, setAbierto] = useState<boolean>(false);
  const [tabCobro, setTabCobro] = useState<'directo' | 'cheques'>('directo');
  const [montoStr, setMontoStr] = useState<string>('');
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayISO());
  const [medio, setMedio] = useState<MedioPagoLedger>('TRANSFERENCIA');
  const [cuentaDestino, setCuentaDestino] = useState<CuentaDestinoPago>('Santander');
  const [referencia, setReferencia] = useState<string>('');

  const directoTotalCents = pagos.reduce((acc, pg) => acc + toCents(pg.monto), 0);
  const chequesTotalCents = cheques.reduce((acc, ch) => acc + toCents(ch.monto), 0);
  const totalCents = toCents(totalFacturado);
  const restanteCents = Math.max(0, totalCents - directoTotalCents - chequesTotalCents);
  const restante = fromCents(restanteCents);
  const directoTotal = fromCents(directoTotalCents);

  const handleMedio = (m: MedioPagoLedger): void => {
    setMedio(m);
    setCuentaDestino(m === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander');
  };

  const handleAgregarPago = (): void => {
    const montoVal = fromCents(toCents(parseFloat(montoStr.replace(',', '.')) || 0));
    if (!Number.isFinite(montoVal) || montoVal <= 0) {
      onNotify('Ingresá un monto mayor a $0 para agregar el cobro.', 'amber');
      return;
    }
    if (toCents(montoVal) > restanteCents) {
      onNotify(`El cobro supera el saldo libre restante (${formatARS(restante)}).`, 'red');
      return;
    }
    const clientRequestId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `init-${Date.now()}-${Math.random()}`;
    onChangePagos([
      ...pagos,
      {
        clientRequestId,
        fechaPago: fechaPago || getTodayISO(),
        monto: montoVal,
        medio,
        cuentaDestino,
        referencia: referencia.trim()
      }
    ]);
    setMontoStr('');
    setReferencia('');
  };

  return (
    <div className="pt-3 border-t border-zinc-200/70 dark:border-[#26262B] space-y-3 text-xs">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="w-full flex items-center justify-between gap-2 rounded-xl border border-zinc-200/80 dark:border-[#2E2E35] bg-[#FAFAFA] dark:bg-[#1B1B1F] px-3.5 py-2.5 text-left hover:bg-zinc-100/70 dark:hover:bg-[#222228] transition-colors"
      >
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-semibold text-[#111111] dark:text-[#F4F4F5] uppercase tracking-wider text-[11px]">
            3. Cobro inicial (Opcional)
          </span>
          {!abierto && pagos.length === 0 && cheques.length === 0 && (
            <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Transferencia, efectivo o cheques
            </span>
          )}
          {(pagos.length > 0 || cheques.length > 0) && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 tabular-nums">
              {pagos.length > 0 ? `${pagos.length} cobro(s) ` : ''}
              {cheques.length > 0 ? `${cheques.length} cheque(s)` : ''}
            </span>
          )}
        </div>
        {abierto ? (
          <ChevronUp className="w-4 h-4 text-zinc-400 shrink-0" strokeWidth={1.75} />
        ) : (
          <ChevronDown className="w-4 h-4 text-zinc-400 shrink-0" strokeWidth={1.75} />
        )}
      </button>

      {abierto && (
        <div className="rounded-2xl border border-zinc-200/80 dark:border-[#26262B] bg-[#FAFAFA]/70 dark:bg-[#18181D] p-4 space-y-4">
          <div className="grid grid-cols-3 gap-2 tabular-nums">
            <div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 uppercase">Total</div>
              <div className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                {formatARS(totalFacturado)}
              </div>
            </div>
            <div>
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 uppercase">Cobros + Ch.</div>
              <div className="font-semibold text-emerald-700 dark:text-emerald-400">
                {formatARS(fromCents(directoTotalCents + chequesTotalCents))}
              </div>
            </div>
            <div className="text-right">
              <div className="text-[10px] text-zinc-500 dark:text-zinc-400 uppercase">Resta</div>
              <div className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                {formatARS(restante)}
              </div>
            </div>
          </div>

          <SegmentedControl<'directo' | 'cheques'>
            ariaLabel="Medio de cobro inicial"
            value={tabCobro}
            onChange={setTabCobro}
            fullWidth
            options={[
              {
                value: 'directo',
                label: pagos.length > 0 ? `Transferencia / Efectivo (${pagos.length})` : 'Transferencia / Efectivo'
              },
              {
                value: 'cheques',
                label: cheques.length > 0 ? `Cheque / ECHEQ (${cheques.length})` : 'Cheque / ECHEQ'
              }
            ]}
          />

          {tabCobro === 'directo' ? (
          <div className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                Transferencias, efectivo u otros medios
              </span>
              {restante > 0.005 && (
                <button
                  type="button"
                  onClick={() => setMontoStr(String(restante))}
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 tabular-nums"
                >
                  Cubrir saldo ({formatARSCompacto(restante)})
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Monto ($)
                </label>
                <input
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={montoStr}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setMontoStr(e.target.value)}
                  placeholder={restante > 0 ? String(restante) : '0.00'}
                  className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Fecha
                </label>
                <input
                  type="date"
                  value={fechaPago}
                  onChange={(e) => setFechaPago(e.target.value)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Referencia (opc.)
                </label>
                <input
                  type="text"
                  maxLength={120}
                  value={referencia}
                  onChange={(e) => setReferencia(e.target.value)}
                  placeholder="Nro. op."
                  className="w-full px-3 py-2 bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5">
              {MEDIOS_COBRO_INICIAL.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleMedio(m)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                    medio === m
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                      : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50 dark:bg-[#141417] dark:text-zinc-300 dark:border-[#2E2E35]'
                  }`}
                >
                  {MEDIOS_PAGO_LEDGER_LABELS[m]}
                </button>
              ))}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {CUENTAS_DESTINO_PAGO.map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setCuentaDestino(c)}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                      cuentaDestino === c
                        ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                        : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-50 dark:bg-[#141417] dark:text-zinc-300 dark:border-[#2E2E35]'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleAgregarPago}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-[11px] font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
              >
                <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                Agregar cobro
              </button>
            </div>

            {pagos.length > 0 && (
              <div className="divide-y divide-zinc-200/70 dark:divide-[#26262B] rounded-xl border border-zinc-200/80 dark:border-[#2E2E35] bg-white dark:bg-[#141417]">
                {pagos.map((pg, idx) => (
                  <div
                    key={pg.clientRequestId ?? idx}
                    className="px-3 py-2 flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#111111] dark:text-[#F4F4F5]">
                        {MEDIOS_PAGO_LEDGER_LABELS[pg.medio]} · {pg.cuentaDestino}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {formatShortDate(pg.fechaPago)}
                        {pg.referencia ? ` · Ref: ${pg.referencia}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0 tabular-nums">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {formatARS(pg.monto)}
                      </span>
                      <button
                        type="button"
                        onClick={() => onChangePagos(pagos.filter((_, i) => i !== idx))}
                        aria-label="Quitar cobro inicial"
                        className="p-1 text-zinc-400 hover:text-red-600 dark:hover:text-red-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          ) : (
          <div className="pt-1 space-y-2">
            <ChequesEditor
              mode="borrador"
              totalFacturado={totalFacturado}
              montoAbonadoDirecto={directoTotal}
              cheques={cheques}
              hideSummaryHeader
              embeddedMode
              onChangeCheques={onChangeCheques}
            />
          </div>
          )}
        </div>
      )}
    </div>
  );
}
