'use client';

import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Ban,
  Check,
  Copy,
  Eye,
  FileText,
  History,
  MessageCircle,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  Tag,
  Trash2,
  X
} from 'lucide-react';
import {
  actualizarGuiaExpresoAction,
  anularGuiaExpresoAction,
  crearGuiaExpresoAction,
  listarGuiasExpresoAction,
  obtenerAutocompletadoGuiaAction
} from '@/app/actions/guias-expreso-actions';
import { formatARS, fromCents, getTodayISO, round2, toCents } from '@/lib/finanzas';
import {
  buildNombreArchivoPdfGuia,
  calcularSeguroPorcentaje,
  calcularTotalesGuia,
  construirBorradorGuiaDesdePedido,
  construirRotulosBultos,
  ENVASES_SUGERIDOS,
  EXPRESOS_SUGERIDOS,
  GUIA_MIBI_EMISOR
} from '@/lib/guias-expreso';
import type {
  GuiaExpresoItem,
  GuiaExpresoRecord,
  Pedido,
  ToneStatus
} from '@/lib/types';
import { buildWhatsAppUrl, generarMensajeGuiaExpresoWhatsApp } from '@/lib/whatsapp';
import { GuiaExpresoRotulosSheet } from './guia-expreso-rotulos-sheet';
import {
  GuiaExpresoSheet,
  type CopiaGuiaLabel,
  type ModoTintaGuia
} from './guia-expreso-sheet';

interface GuiaExpresoModalProps {
  pedidoInicial?: Pedido | null;
  esDeposito: boolean;
  onClose: () => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
  onCopyText: (key: string, text: string, msgOk: string) => void;
  onPedidoSincronizado?: () => Promise<void> | void;
}

interface EditorDraftState {
  guiaId: string | null;
  version: number;
  numeroGuia: string;
  estado: 'EMITIDA' | 'ANULADA';
  motivoAnulacion: string;
  clientRequestId: string;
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
  valorDeclarado: string;
  importeSeguro: string;
  fechaRecepcion: string;
  observacionesGenerales: string;
  whatsappDestino: string;
  sincronizarTransporte: boolean;
  guardarEnSeguimiento: boolean;
  recallAplicado: boolean;
}

type PrintModeState =
  | null
  | { tipo: 'guia'; copias: 1 | 2 | 3; snapshot: GuiaSnapshot }
  | { tipo: 'rotulos'; snapshot: GuiaSnapshot };

interface GuiaSnapshot {
  numeroGuia: string;
  numeroPedidoRef: string;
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
  estado: 'EMITIDA' | 'ANULADA';
  totalBultos: number;
  totalKilos: number;
}

const createUuidClient = (): string => {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000'.replace(/[0]/g, () =>
    Math.floor(Math.random() * 16).toString(16)
  );
};

const COPIA_LABELS: ReadonlyArray<CopiaGuiaLabel> = ['ORIGINAL', 'DUPLICADO', 'TRIPLICADO'];

const parseNullableNumber = (raw: string): number | null => {
  const clean = raw.trim().replace(',', '.');
  if (!clean) return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

const createEmptyItem = (marcas = 'MIBI', envase = 'Caja'): GuiaExpresoItem => ({
  id: createUuidClient(),
  cantBultos: 1,
  envase,
  marcas,
  contenido: '',
  kilos: null,
  tarifa: null,
  importe: null,
  observaciones: ''
});

const createBlankDraft = (): EditorDraftState => ({
  guiaId: null,
  version: 1,
  numeroGuia: '',
  estado: 'EMITIDA',
  motivoAnulacion: '',
  clientRequestId: createUuidClient(),
  pedidoId: null,
  numeroPedidoRef: '',
  clienteId: null,
  fechaEmision: getTodayISO(),
  procedencia: GUIA_MIBI_EMISOR.procedenciaDefault,
  destino: '',
  consignatario: '',
  expreso: '',
  documentacionAcompania: '',
  items: [createEmptyItem()],
  valorDeclarado: '',
  importeSeguro: '',
  fechaRecepcion: '',
  observacionesGenerales: '',
  whatsappDestino: '',
  sincronizarTransporte: true,
  guardarEnSeguimiento: true,
  recallAplicado: false
});

const draftFromRecord = (g: GuiaExpresoRecord, whatsappDestino = ''): EditorDraftState => ({
  guiaId: g.id,
  version: g.version,
  numeroGuia: g.numeroGuia,
  estado: g.estado,
  motivoAnulacion: g.motivoAnulacion,
  clientRequestId: g.clientRequestId ?? createUuidClient(),
  pedidoId: g.pedidoId,
  numeroPedidoRef: g.numeroPedidoRef,
  clienteId: g.clienteId,
  fechaEmision: g.fechaEmision,
  procedencia: g.procedencia,
  destino: g.destino,
  consignatario: g.consignatario,
  expreso: g.expreso,
  documentacionAcompania: g.documentacionAcompania,
  items: g.items.length > 0 ? g.items.map((it) => ({ ...it })) : [createEmptyItem()],
  valorDeclarado: g.valorDeclarado !== null ? String(g.valorDeclarado) : '',
  importeSeguro: g.importeSeguro !== null ? String(g.importeSeguro) : '',
  fechaRecepcion: g.fechaRecepcion ?? '',
  observacionesGenerales: g.observacionesGenerales,
  whatsappDestino,
  sincronizarTransporte: true,
  guardarEnSeguimiento: true,
  recallAplicado: false
});

const serializeDraftComparable = (d: EditorDraftState): string =>
  JSON.stringify({
    fechaEmision: d.fechaEmision,
    procedencia: d.procedencia.trim(),
    destino: d.destino.trim(),
    consignatario: d.consignatario.trim(),
    expreso: d.expreso.trim(),
    documentacionAcompania: d.documentacionAcompania.trim(),
    items: d.items,
    valorDeclarado: parseNullableNumber(d.valorDeclarado),
    importeSeguro: parseNullableNumber(d.importeSeguro),
    fechaRecepcion: d.fechaRecepcion.trim() || null,
    observacionesGenerales: d.observacionesGenerales.trim()
  });

export function GuiaExpresoModal({
  pedidoInicial = null,
  esDeposito,
  onClose,
  onNotify,
  onCopyText,
  onPedidoSincronizado
}: GuiaExpresoModalProps): React.JSX.Element {
  const expresosDatalistId = useId();
  const envasesDatalistId = useId();

  const [tab, setTab] = useState<'editor' | 'historial'>(pedidoInicial ? 'editor' : 'historial');
  const [mobilePane, setMobilePane] = useState<'edit' | 'preview'>('edit');
  const [previewKind, setPreviewKind] = useState<'guia' | 'rotulos'>('guia');
  const [copias, setCopias] = useState<1 | 2 | 3>(2);
  const [modoTinta, setModoTinta] = useState<ModoTintaGuia>('color');

  const [cargando, setCargando] = useState<boolean>(true);
  const [guardando, setGuardando] = useState<boolean>(false);
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [confirmAnularId, setConfirmAnularId] = useState<string | null>(null);
  const [motivoAnular, setMotivoAnular] = useState<string>('');

  const [draft, setDraft] = useState<EditorDraftState>(() => createBlankDraft());
  const [savedSignature, setSavedSignature] = useState<string>('');
  const [guiasPedido, setGuiasPedido] = useState<GuiaExpresoRecord[]>([]);
  const [historial, setHistorial] = useState<GuiaExpresoRecord[]>([]);
  const [expresosRecientes, setExpresosRecientes] = useState<string[]>([...EXPRESOS_SUGERIDOS]);
  const [pedidoValoresQuick, setPedidoValoresQuick] = useState<{
    totalFacturado: number;
    subtotalNeto: number;
    whatsapp: string;
  } | null>(
    pedidoInicial
      ? {
          totalFacturado: pedidoInicial.totalFacturado,
          subtotalNeto: pedidoInicial.subtotalNeto,
          whatsapp: pedidoInicial.whatsapp
        }
      : null
  );

  const [busquedaHistorial, setBusquedaHistorial] = useState<string>('');
  const [incluirAnuladas, setIncluirAnuladas] = useState<boolean>(false);
  const [printMode, setPrintMode] = useState<PrintModeState>(null);

  const previewContainerRef = useRef<HTMLDivElement | null>(null);
  const [previewScale, setPreviewScale] = useState<number>(0.72);
  const printTimerRef = useRef<number | null>(null);
  const prevTitleRef = useRef<string | null>(null);

  // Scroll lock + unmount cleanup
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      document.body.classList.remove('mibi-printing-guia');
      if (prevTitleRef.current !== null) {
        document.title = prevTitleRef.current;
        prevTitleRef.current = null;
      }
      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
        printTimerRef.current = null;
      }
    };
  }, []);

  // Escape en fase de captura: cierra únicamente este modal sin propagar al PedidoDrawer subyacente
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent): void => {
      if (ev.key !== 'Escape') return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      if (confirmAnularId) {
        setConfirmAnularId(null);
        setMotivoAnular('');
        return;
      }
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose, confirmAnularId]);

  // Escalado matemático WYSIWYG con ResizeObserver (ancho físico 794px -> columna disponible)
  useEffect(() => {
    const el = previewContainerRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;

    const recalc = (): void => {
      const w = el.clientWidth;
      if (w > 0) {
        const nextScale = Math.min(1, Math.max(0.25, (w - 32) / 794));
        setPreviewScale(nextScale);
      }
    };

    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [tab, mobilePane, previewKind]);

  const cargarHistorial = useCallback(async (showAnuladas: boolean): Promise<GuiaExpresoRecord[]> => {
    const res = await listarGuiasExpresoAction({ incluirAnuladas: showAnuladas });
    if (res.ok && res.data) {
      setHistorial(res.data);
      return res.data;
    }
    if (!res.ok) {
      onNotify(res.error ?? 'No se pudo cargar el historial de guías.', 'red');
    }
    return [];
  }, [onNotify]);

  const aplicarNuevoBorradorPedido = useCallback(
    async (pedId: string): Promise<void> => {
      const res = await obtenerAutocompletadoGuiaAction(pedId);
      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudieron cargar los datos de autocompletado.', 'red');
        return;
      }
      const dto = res.data;
      setExpresosRecientes(dto.expresosRecientes);
      setGuiasPedido(dto.guiasExistentes);
      setPedidoValoresQuick({
        totalFacturado: dto.pedido.totalFacturado,
        subtotalNeto: dto.pedido.subtotalNeto,
        whatsapp: dto.pedido.whatsapp
      });

      const b = construirBorradorGuiaDesdePedido({
        pedido: dto.pedido,
        cliente: dto.cliente,
        ultimaGuiaCliente: dto.ultimaGuiaCliente ?? null,
        ocultarMontos: esDeposito,
        fechaHoyISO: getTodayISO()
      });

      const nextDraft: EditorDraftState = {
        guiaId: null,
        version: 1,
        numeroGuia: '',
        estado: 'EMITIDA',
        motivoAnulacion: '',
        clientRequestId: createUuidClient(),
        pedidoId: b.pedidoId,
        numeroPedidoRef: b.numeroPedidoRef,
        clienteId: b.clienteId,
        fechaEmision: b.fechaEmision,
        procedencia: b.procedencia,
        destino: b.destino,
        consignatario: b.consignatario,
        expreso: b.expreso,
        documentacionAcompania: b.documentacionAcompania,
        items: b.items,
        valorDeclarado: b.valorDeclarado !== null ? String(b.valorDeclarado) : '',
        importeSeguro: b.importeSeguro !== null ? String(b.importeSeguro) : '',
        fechaRecepcion: '',
        observacionesGenerales: '',
        whatsappDestino: dto.pedido.whatsapp || dto.cliente?.whatsapp || '',
        sincronizarTransporte: true,
        guardarEnSeguimiento: true,
        recallAplicado: b.recallAplicado
      };

      setDraft(nextDraft);
      setSavedSignature('');
      setTab('editor');
    },
    [esDeposito, onNotify]
  );

  // Carga inicial
  useEffect(() => {
    let cancelled = false;
    const init = async (): Promise<void> => {
      setCargando(true);
      try {
        if (pedidoInicial) {
          const [autoRes] = await Promise.all([
            obtenerAutocompletadoGuiaAction(pedidoInicial.id),
            cargarHistorial(incluirAnuladas)
          ]);
          if (cancelled) return;
          if (!autoRes.ok || !autoRes.data) {
            onNotify(autoRes.error ?? 'No se pudieron cargar los datos de guía.', 'red');
            return;
          }
          const dto = autoRes.data;
          setExpresosRecientes(dto.expresosRecientes);
          setGuiasPedido(dto.guiasExistentes);
          setPedidoValoresQuick({
            totalFacturado: dto.pedido.totalFacturado,
            subtotalNeto: dto.pedido.subtotalNeto,
            whatsapp: dto.pedido.whatsapp
          });

          const guiaExistente =
            dto.guiasExistentes.find((g) => g.estado === 'EMITIDA') ?? dto.guiasExistentes[0];
          if (guiaExistente) {
            const loaded = draftFromRecord(
              guiaExistente,
              dto.pedido.whatsapp || dto.cliente?.whatsapp || ''
            );
            setDraft(loaded);
            setSavedSignature(serializeDraftComparable(loaded));
          } else {
            const b = construirBorradorGuiaDesdePedido({
              pedido: dto.pedido,
              cliente: dto.cliente,
              ultimaGuiaCliente: dto.ultimaGuiaCliente ?? null,
              ocultarMontos: esDeposito,
              fechaHoyISO: getTodayISO()
            });
            const nextDraft: EditorDraftState = {
              guiaId: null,
              version: 1,
              numeroGuia: '',
              estado: 'EMITIDA',
              motivoAnulacion: '',
              clientRequestId: createUuidClient(),
              pedidoId: b.pedidoId,
              numeroPedidoRef: b.numeroPedidoRef,
              clienteId: b.clienteId,
              fechaEmision: b.fechaEmision,
              procedencia: b.procedencia,
              destino: b.destino,
              consignatario: b.consignatario,
              expreso: b.expreso,
              documentacionAcompania: b.documentacionAcompania,
              items: b.items,
              valorDeclarado: b.valorDeclarado !== null ? String(b.valorDeclarado) : '',
              importeSeguro: b.importeSeguro !== null ? String(b.importeSeguro) : '',
              fechaRecepcion: '',
              observacionesGenerales: '',
              whatsappDestino: dto.pedido.whatsapp || dto.cliente?.whatsapp || '',
              sincronizarTransporte: true,
              guardarEnSeguimiento: true,
              recallAplicado: b.recallAplicado
            };
            setDraft(nextDraft);
            setSavedSignature('');
          }
        } else {
          await cargarHistorial(incluirAnuladas);
        }
      } catch {
        if (!cancelled) {
          onNotify('Error de conexión al inicializar el módulo de guías.', 'red');
        }
      } finally {
        if (!cancelled) {
          setCargando(false);
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
    };
  }, [pedidoInicial, esDeposito, incluirAnuladas, cargarHistorial, onNotify]);

  const totales = useMemo(() => calcularTotalesGuia(draft.items), [draft.items]);

  const isDirty = useMemo(() => {
    if (!draft.guiaId) return true;
    return serializeDraftComparable(draft) !== savedSignature;
  }, [draft, savedSignature]);

  const valorDeclaradoNum = useMemo(
    () => (esDeposito ? null : parseNullableNumber(draft.valorDeclarado)),
    [esDeposito, draft.valorDeclarado]
  );
  const importeSeguroNum = useMemo(
    () => (esDeposito ? null : parseNullableNumber(draft.importeSeguro)),
    [esDeposito, draft.importeSeguro]
  );

  const rotulosPreview = useMemo(
    () =>
      construirRotulosBultos({
        numeroGuia: draft.numeroGuia || 'BORRADOR',
        consignatario: draft.consignatario,
        destino: draft.destino,
        expreso: draft.expreso,
        procedencia: draft.procedencia,
        fechaEmision: draft.fechaEmision,
        numeroPedidoRef: draft.numeroPedidoRef,
        items: draft.items,
        totalBultos: totales.totalBultos
      }),
    [draft, totales.totalBultos]
  );

  const buildSnapshotFromDraftOrRecord = (source?: GuiaExpresoRecord): GuiaSnapshot => {
    if (source) {
      return {
        numeroGuia: source.numeroGuia,
        numeroPedidoRef: source.numeroPedidoRef,
        fechaEmision: source.fechaEmision,
        procedencia: source.procedencia,
        destino: source.destino,
        consignatario: source.consignatario,
        expreso: source.expreso,
        documentacionAcompania: source.documentacionAcompania,
        items: source.items,
        valorDeclarado: source.valorDeclarado,
        importeSeguro: source.importeSeguro,
        fechaRecepcion: source.fechaRecepcion,
        estado: source.estado,
        totalBultos: source.totalBultos,
        totalKilos: source.totalKilos
      };
    }
    return {
      numeroGuia: draft.numeroGuia || 'BORRADOR',
      numeroPedidoRef: draft.numeroPedidoRef,
      fechaEmision: draft.fechaEmision,
      procedencia: draft.procedencia,
      destino: draft.destino,
      consignatario: draft.consignatario,
      expreso: draft.expreso,
      documentacionAcompania: draft.documentacionAcompania,
      items: draft.items,
      valorDeclarado: valorDeclaradoNum,
      importeSeguro: importeSeguroNum,
      fechaRecepcion: draft.fechaRecepcion.trim() || null,
      estado: draft.estado,
      totalBultos: totales.totalBultos,
      totalKilos: totales.totalKilos
    };
  };

  const cleanupPrintPortal = useCallback((): void => {
    document.body.classList.remove('mibi-printing-guia');
    if (prevTitleRef.current !== null) {
      document.title = prevTitleRef.current;
      prevTitleRef.current = null;
    }
    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
    setPrintMode(null);
  }, []);

  const triggerPrintPortal = useCallback(
    (tipo: 'guia' | 'rotulos', snapshot: GuiaSnapshot, copiasElegidas: 1 | 2 | 3): void => {
      if (typeof document === 'undefined' || typeof window === 'undefined') return;
      if (prevTitleRef.current === null) {
        prevTitleRef.current = document.title;
      }
      document.title = buildNombreArchivoPdfGuia(
        snapshot.numeroGuia,
        snapshot.consignatario,
        tipo
      );
      document.body.classList.add('mibi-printing-guia');
      setPrintMode(
        tipo === 'guia'
          ? { tipo: 'guia', copias: copiasElegidas, snapshot }
          : { tipo: 'rotulos', snapshot }
      );

      const handleAfterPrint = (): void => {
        window.removeEventListener('afterprint', handleAfterPrint);
        cleanupPrintPortal();
      };
      window.addEventListener('afterprint', handleAfterPrint);

      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
      }
      printTimerRef.current = window.setTimeout(() => {
        printTimerRef.current = null;
        window.print();
      }, 90);
    },
    [cleanupPrintPortal]
  );

  const guardarGuiaActual = async (): Promise<GuiaExpresoRecord | null> => {
    if (guardando) return null;
    if (draft.estado === 'ANULADA') {
      onNotify('Esta guía está anulada y no puede modificarse.', 'amber');
      return null;
    }
    if (!draft.consignatario.trim()) {
      onNotify('Completá el Consignatario antes de guardar la guía.', 'amber');
      return null;
    }
    if (draft.items.length === 0) {
      onNotify('Agregá al menos un renglón de bultos.', 'amber');
      return null;
    }

    setGuardando(true);
    try {
      let saved: GuiaExpresoRecord | undefined;
      if (!draft.guiaId) {
        const res = await crearGuiaExpresoAction({
          clientRequestId: draft.clientRequestId,
          pedidoId: draft.pedidoId,
          clienteId: draft.clienteId,
          fechaEmision: draft.fechaEmision,
          procedencia: draft.procedencia,
          destino: draft.destino,
          consignatario: draft.consignatario,
          expreso: draft.expreso,
          documentacionAcompania: draft.documentacionAcompania,
          items: draft.items,
          valorDeclarado: esDeposito ? null : parseNullableNumber(draft.valorDeclarado),
          importeSeguro: esDeposito ? null : parseNullableNumber(draft.importeSeguro),
          fechaRecepcion: draft.fechaRecepcion.trim() || null,
          observacionesGenerales: draft.observacionesGenerales,
          sincronizarTransporte: draft.sincronizarTransporte,
          guardarEnSeguimiento: draft.guardarEnSeguimiento,
          sobrescribirSeguimiento: false
        });
        if (!res.ok || !res.data) {
          onNotify(res.error ?? 'No se pudo emitir la guía.', 'red');
          return null;
        }
        saved = res.data;
        onNotify(`Guía N° ${saved.numeroGuia} emitida y guardada.`, 'green');
      } else {
        const res = await actualizarGuiaExpresoAction({
          guiaId: draft.guiaId,
          expectedVersion: draft.version,
          patch: {
            fechaEmision: draft.fechaEmision,
            procedencia: draft.procedencia,
            destino: draft.destino,
            consignatario: draft.consignatario,
            expreso: draft.expreso,
            documentacionAcompania: draft.documentacionAcompania,
            items: draft.items,
            valorDeclarado: esDeposito ? undefined : parseNullableNumber(draft.valorDeclarado),
            importeSeguro: esDeposito ? undefined : parseNullableNumber(draft.importeSeguro),
            fechaRecepcion: draft.fechaRecepcion.trim() || null,
            observacionesGenerales: draft.observacionesGenerales,
            sincronizarTransporte: draft.sincronizarTransporte,
            guardarEnSeguimiento: draft.guardarEnSeguimiento
          }
        });
        if (!res.ok || !res.data) {
          onNotify(res.error ?? 'No se pudo actualizar la guía.', 'red');
          return null;
        }
        saved = res.data;
        onNotify(`Guía N° ${saved.numeroGuia} actualizada.`, 'green');
      }

      const loaded = draftFromRecord(saved, draft.whatsappDestino);
      setDraft(loaded);
      setSavedSignature(serializeDraftComparable(loaded));

      setHistorial((prev) => {
        const rest = prev.filter((x) => x.id !== saved.id);
        return [saved, ...rest];
      });
      if (saved.pedidoId) {
        setGuiasPedido((prev) => {
          const rest = prev.filter((x) => x.id !== saved.id);
          return [saved, ...rest];
        });
      }
      await onPedidoSincronizado?.();
      return saved;
    } catch {
      onNotify('Error de conexión al guardar la guía. Intentá nuevamente.', 'red');
      return null;
    } finally {
      setGuardando(false);
    }
  };

  const handleGuardarEImprimir = async (): Promise<void> => {
    if (draft.estado === 'ANULADA') {
      triggerPrintPortal('guia', buildSnapshotFromDraftOrRecord(), copias);
      return;
    }
    const debeGuardar = !draft.guiaId || isDirty;
    if (debeGuardar) {
      const saved = await guardarGuiaActual();
      if (!saved) return;
      triggerPrintPortal('guia', buildSnapshotFromDraftOrRecord(saved), copias);
      return;
    }
    triggerPrintPortal('guia', buildSnapshotFromDraftOrRecord(), copias);
  };

  const handleImprimirRotulos = async (): Promise<void> => {
    if (totales.totalBultos <= 0) {
      onNotify('Cargá al menos 1 bulto para imprimir rótulos.', 'amber');
      return;
    }
    if (draft.estado !== 'ANULADA' && (!draft.guiaId || isDirty)) {
      const saved = await guardarGuiaActual();
      if (!saved) return;
      triggerPrintPortal('rotulos', buildSnapshotFromDraftOrRecord(saved), copias);
      return;
    }
    triggerPrintPortal('rotulos', buildSnapshotFromDraftOrRecord(), copias);
  };

  const handleWhatsAppDespacho = (): void => {
    if (!draft.numeroGuia) return;
    const msg = generarMensajeGuiaExpresoWhatsApp({
      numeroGuia: draft.numeroGuia,
      consignatario: draft.consignatario,
      expreso: draft.expreso,
      destino: draft.destino,
      totalBultos: totales.totalBultos,
      totalKilos: totales.totalKilos,
      documentacionAcompania: draft.documentacionAcompania,
      numeroPedidoRef: draft.numeroPedidoRef
    });
    onCopyText(`wa-guia-${draft.numeroGuia}`, msg, 'Aviso de despacho copiado al portapapeles.');
    const waUrl = buildWhatsAppUrl(draft.whatsappDestino, msg);
    if (waUrl && typeof window !== 'undefined') {
      window.open(waUrl, '_blank', 'noopener,noreferrer');
    }
  };

  const handleConfirmarAnular = async (g: GuiaExpresoRecord): Promise<void> => {
    if (anulandoId || esDeposito) return;
    const motivo = motivoAnular.trim();
    if (motivo.length < 3) {
      onNotify('Escribí el motivo de anulación (mínimo 3 caracteres).', 'amber');
      return;
    }
    setAnulandoId(g.id);
    try {
      const res = await anularGuiaExpresoAction({
        guiaId: g.id,
        expectedVersion: g.version,
        motivo
      });
      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo anular la guía.', 'red');
        return;
      }
      const anulada = res.data;
      setConfirmAnularId(null);
      setMotivoAnular('');
      setHistorial((prev) =>
        incluirAnuladas
          ? prev.map((x) => (x.id === anulada.id ? anulada : x))
          : prev.filter((x) => x.id !== anulada.id)
      );
      setGuiasPedido((prev) => prev.map((x) => (x.id === anulada.id ? anulada : x)));
      if (draft.guiaId === anulada.id) {
        const updated = draftFromRecord(anulada, draft.whatsappDestino);
        setDraft(updated);
        setSavedSignature(serializeDraftComparable(updated));
      }
      await onPedidoSincronizado?.();
      onNotify(`Guía N° ${anulada.numeroGuia} anulada.`, 'neutral');
    } catch {
      onNotify('Error de conexión al anular la guía.', 'red');
    } finally {
      setAnulandoId(null);
    }
  };

  const updateItemField = <K extends keyof GuiaExpresoItem>(
    itemId: string,
    field: K,
    value: GuiaExpresoItem[K]
  ): void => {
    setDraft((prev) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === itemId ? { ...it, [field]: value } : it))
    }));
  };

  const duplicarComoNueva = (g: GuiaExpresoRecord): void => {
    const dup: EditorDraftState = {
      ...draftFromRecord(g, draft.whatsappDestino),
      guiaId: null,
      version: 1,
      numeroGuia: '',
      estado: 'EMITIDA',
      motivoAnulacion: '',
      clientRequestId: createUuidClient(),
      fechaEmision: getTodayISO(),
      fechaRecepcion: '',
      items: g.items.map((it) => ({ ...it, id: createUuidClient() }))
    };
    setDraft(dup);
    setSavedSignature('');
    setTab('editor');
    onNotify(`Duplicando datos de Guía N° ${g.numeroGuia} en borrador nuevo.`, 'neutral');
  };

  const historialFiltrado = useMemo(() => {
    const q = busquedaHistorial.trim().toLowerCase();
    return historial.filter((g) => {
      if (!incluirAnuladas && g.estado === 'ANULADA') return false;
      if (!q) return true;
      return (
        g.numeroGuia.toLowerCase().includes(q) ||
        g.consignatario.toLowerCase().includes(q) ||
        g.expreso.toLowerCase().includes(q) ||
        g.destino.toLowerCase().includes(q) ||
        g.numeroPedidoRef.toLowerCase().includes(q)
      );
    });
  }, [historial, incluirAnuladas, busquedaHistorial]);

  const previewRotulosPagesCount = Math.max(1, Math.ceil(rotulosPreview.length / 4));
  const previewSheetHeight =
    previewKind === 'guia' ? 1123 : 1123 * previewRotulosPagesCount + (previewRotulosPagesCount - 1) * 24;

  const estadoIndicador = useMemo(() => {
    if (!draft.guiaId) {
      return {
        label: 'Borrador nuevo',
        cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      };
    }
    if (draft.estado === 'ANULADA') {
      return {
        label: `Guía N° ${draft.numeroGuia} · Anulada`,
        cls: 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
      };
    }
    if (isDirty) {
      return {
        label: `Guía N° ${draft.numeroGuia} · Sin guardar`,
        cls: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
      };
    }
    return {
      label: `Guía N° ${draft.numeroGuia} · Guardada`,
      cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
    };
  }, [draft.guiaId, draft.numeroGuia, draft.estado, isDirty]);

  const renderPrintPortalContent = (): React.JSX.Element | null => {
    if (!printMode || typeof document === 'undefined') return null;

    if (printMode.tipo === 'rotulos') {
      const rotulosPrint = construirRotulosBultos({
        numeroGuia: printMode.snapshot.numeroGuia,
        consignatario: printMode.snapshot.consignatario,
        destino: printMode.snapshot.destino,
        expreso: printMode.snapshot.expreso,
        procedencia: printMode.snapshot.procedencia,
        fechaEmision: printMode.snapshot.fechaEmision,
        numeroPedidoRef: printMode.snapshot.numeroPedidoRef,
        items: printMode.snapshot.items,
        totalBultos: printMode.snapshot.totalBultos
      });
      return createPortal(
        <div className="hidden print:block mibi-guia-print-root">
          <GuiaExpresoRotulosSheet rotulos={rotulosPrint} modoTinta={modoTinta} forPrint />
        </div>,
        document.body
      );
    }

    const copiasArr = COPIA_LABELS.slice(0, printMode.copias);
    return createPortal(
      <div className="hidden print:block mibi-guia-print-root">
        {copiasArr.map((copiaLabel, idx) => {
          const isLast = idx === copiasArr.length - 1;
          return (
            <div
              key={copiaLabel}
              className={isLast ? undefined : 'mibi-guia-page-break'}
            >
              <GuiaExpresoSheet
                numeroGuia={printMode.snapshot.numeroGuia}
                fechaEmision={printMode.snapshot.fechaEmision}
                procedencia={printMode.snapshot.procedencia}
                destino={printMode.snapshot.destino}
                consignatario={printMode.snapshot.consignatario}
                expreso={printMode.snapshot.expreso}
                documentacionAcompania={printMode.snapshot.documentacionAcompania}
                items={printMode.snapshot.items}
                valorDeclarado={esDeposito ? null : printMode.snapshot.valorDeclarado}
                importeSeguro={esDeposito ? null : printMode.snapshot.importeSeguro}
                fechaRecepcion={printMode.snapshot.fechaRecepcion}
                numeroPedidoRef={printMode.snapshot.numeroPedidoRef}
                estado={printMode.snapshot.estado}
                modoTinta={modoTinta}
                copiaLabel={copiaLabel}
                ocultarMontos={esDeposito}
              />
            </div>
          );
        })}
      </div>,
      document.body
    );
  };

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Guía para Expresos MIBI"
        className="fixed inset-0 z-50 bg-black/45 dark:bg-black/70 backdrop-blur-[2px] flex items-center justify-center p-2 sm:p-4"
        onMouseDown={(ev) => {
          if (ev.target === ev.currentTarget && !guardando) onClose();
        }}
      >
        <div className="w-full max-w-[1440px] h-[94vh] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-[#EAEAEA] dark:border-[#26262B] shadow-2xl flex flex-col overflow-hidden">
          <datalist id={expresosDatalistId}>
            {expresosRecientes.map((e) => (
              <option key={e} value={e} />
            ))}
          </datalist>
          <datalist id={envasesDatalistId}>
            {ENVASES_SUGERIDOS.map((env) => (
              <option key={env} value={env} />
            ))}
          </datalist>

          {/* Cabecera del Estudio */}
          <header className="px-4 sm:px-6 py-3.5 border-b border-zinc-200/80 dark:border-[#26262B] bg-white dark:bg-[#141417] flex flex-wrap items-center justify-between gap-3 shrink-0">
            <div className="flex flex-wrap items-center gap-3">
              <div className="w-8 h-8 rounded-xl bg-[#FCEBF2] dark:bg-[#F4B6CE]/15 border border-[#EBC6D7] dark:border-[#F4B6CE]/30 flex items-center justify-center text-[#111111] dark:text-[#F4B6CE]">
                <FileText className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="text-sm sm:text-base font-semibold tracking-tight">
                    Guía para Expresos MIBI
                  </h2>
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium border tabular-nums ${estadoIndicador.cls}`}
                  >
                    {estadoIndicador.label}
                  </span>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {draft.numeroPedidoRef
                    ? `Vinculada a Pedido #${draft.numeroPedidoRef}`
                    : 'Estudio A4 vectorial · Emisión vinculada o libre'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <div className="inline-flex items-center p-0.5 rounded-full bg-zinc-100 dark:bg-[#1B1B1F] border border-zinc-200/80 dark:border-[#26262B] text-xs">
                <button
                  type="button"
                  onClick={() => setTab('editor')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors ${
                    tab === 'editor'
                      ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                      : 'text-zinc-500 hover:text-[#111111] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <Pencil className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Emitir / Editar Guía</span>
                </button>
                <button
                  type="button"
                  onClick={() => setTab('historial')}
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors ${
                    tab === 'historial'
                      ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                      : 'text-zinc-500 hover:text-[#111111] dark:text-zinc-400 dark:hover:text-[#F4F4F5]'
                  }`}
                >
                  <History className="w-3.5 h-3.5" strokeWidth={1.5} />
                  <span>Historial de Guías ({historial.length})</span>
                </button>
              </div>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar estudio de guía"
                className="p-2 rounded-full border border-zinc-200 dark:border-[#2E2E35] text-zinc-500 hover:text-[#111111] hover:bg-zinc-50 dark:text-zinc-400 dark:hover:text-[#F4F4F5] dark:hover:bg-[#1B1B1F] transition-colors"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </header>

          {/* Barra multi-guía cuando el pedido ya tiene guías emitidas */}
          {tab === 'editor' && draft.pedidoId && (guiasPedido.length > 0 || !draft.guiaId) && (
            <div className="px-4 sm:px-6 py-2 bg-zinc-50 dark:bg-[#18181D] border-b border-zinc-200/70 dark:border-[#26262B] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-1.5">
                {guiasPedido.length > 0 && (
                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 mr-1">
                    Guías de este pedido:
                  </span>
                )}
                {guiasPedido.map((gp) => {
                  const selected = draft.guiaId === gp.id;
                  return (
                    <button
                      key={gp.id}
                      type="button"
                      onClick={() => {
                        const loaded = draftFromRecord(gp, draft.whatsappDestino);
                        setDraft(loaded);
                        setSavedSignature(serializeDraftComparable(loaded));
                      }}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border tabular-nums transition-colors ${
                        selected
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                          : 'bg-white text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35]'
                      }`}
                    >
                      <span>N° {gp.numeroGuia}</span>
                      {gp.estado === 'ANULADA' && (
                        <span className="text-red-500 font-semibold">(Anulada)</span>
                      )}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => void aplicarNuevoBorradorPedido(draft.pedidoId!)}
                className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-[11px] font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-zinc-200 dark:hover:bg-[#24242B]"
              >
                <Plus className="w-3 h-3" strokeWidth={1.75} />
                Emitir otra guía para este pedido
              </button>
            </div>
          )}

          {/* Switch móvil Editar | Vista Previa */}
          {tab === 'editor' && (
            <div className="lg:hidden px-4 py-2 border-b border-zinc-200/70 dark:border-[#26262B] bg-white dark:bg-[#141417] flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setMobilePane('edit')}
                className={`flex-1 py-1.5 rounded-full text-xs font-medium border ${
                  mobilePane === 'edit'
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950'
                    : 'bg-zinc-50 text-zinc-600 border-zinc-200 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35]'
                }`}
              >
                Editar datos
              </button>
              <button
                type="button"
                onClick={() => setMobilePane('preview')}
                className={`flex-1 py-1.5 rounded-full text-xs font-medium border ${
                  mobilePane === 'preview'
                    ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950'
                    : 'bg-zinc-50 text-zinc-600 border-zinc-200 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35]'
                }`}
              >
                Vista previa A4
              </button>
            </div>
          )}

          {cargando ? (
            <div className="flex-1 flex items-center justify-center text-xs text-zinc-500 dark:text-zinc-400">
              <RefreshCw className="w-4 h-4 animate-spin mr-2" />
              Cargando módulo logístico...
            </div>
          ) : tab === 'editor' ? (
            <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
              {/* COLUMNA IZQUIERDA: EDITOR RÁPIDO */}
              <div
                className={`${
                  mobilePane === 'edit' ? 'flex' : 'hidden lg:flex'
                } lg:col-span-6 flex-col min-h-0 border-r border-zinc-200/80 dark:border-[#26262B] bg-white dark:bg-[#141417]`}
              >
                <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-6">
                  {draft.estado === 'ANULADA' && (
                    <div className="rounded-xl border border-red-200 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/10 p-3.5 text-xs text-red-800 dark:text-red-200 flex items-center justify-between gap-3">
                      <div>
                        <strong>Guía Anulada:</strong> {draft.motivoAnulacion || 'Sin motivo'}. Solo lectura (podés reimprimir con sello ANULADA o duplicar).
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const dup: EditorDraftState = {
                            ...draft,
                            guiaId: null,
                            version: 1,
                            numeroGuia: '',
                            estado: 'EMITIDA',
                            motivoAnulacion: '',
                            clientRequestId: createUuidClient(),
                            fechaEmision: getTodayISO(),
                            items: draft.items.map((it) => ({ ...it, id: createUuidClient() }))
                          };
                          setDraft(dup);
                          setSavedSignature('');
                        }}
                        className="shrink-0 px-3 py-1 rounded-full bg-white border border-red-200 text-red-700 font-medium dark:bg-[#1B1B1F] dark:border-red-500/30 dark:text-red-300"
                      >
                        Duplicar como nueva
                      </button>
                    </div>
                  )}

                  {/* SECCIÓN 1: Fecha, Transporte y Destinatario */}
                  <section className="space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        1 · Fecha, Transporte y Destinatario
                      </h3>
                      {draft.recallAplicado && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-[#FCEBF2] text-[#1B1718] border border-[#EBC6D7] dark:bg-[#F4B6CE]/15 dark:text-[#F4B6CE] dark:border-[#F4B6CE]/30">
                          <Sparkles className="w-3 h-3" strokeWidth={1.75} />
                          Destino y expreso recordados de su guía anterior
                        </span>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Fecha de emisión
                        </label>
                        <input
                          type="date"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.fechaEmision}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, fechaEmision: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Procedencia
                        </label>
                        <input
                          type="text"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.procedencia}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, procedencia: e.target.value }))
                          }
                          placeholder="Villa Bosch, Buenos Aires"
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Expreso / Transporte
                        </label>
                        <input
                          type="text"
                          list={expresosDatalistId}
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.expreso}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, expreso: e.target.value }))
                          }
                          placeholder="Ej. Expreso Demonte, Vía Cargo..."
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Documentación que acompaña
                        </label>
                        <input
                          type="text"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.documentacionAcompania}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              documentacionAcompania: e.target.value
                            }))
                          }
                          placeholder="Ej. Factura A 00009-00000043 · Pedido #0019"
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Consignatario (Razón social / Fantasía / CUIT)
                        </label>
                        <input
                          type="text"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.consignatario}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, consignatario: e.target.value }))
                          }
                          placeholder="Nombre del comercio o destinatario"
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Destino (Domicilio, Localidad y Provincia)
                        </label>
                        <input
                          type="text"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.destino}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, destino: e.target.value }))
                          }
                          placeholder="Ej. Av. Rivadavia 450, Junín, Buenos Aires"
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>
                    </div>
                  </section>

                  {/* SECCIÓN 2: Bultos y Contenido */}
                  <section className="space-y-3 pt-2 border-t border-zinc-200/70 dark:border-[#26262B]">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                        2 · Bultos y Contenido
                      </h3>
                      <div className="flex items-center gap-3 text-[11px] text-zinc-600 dark:text-zinc-300 tabular-nums font-medium">
                        <span>Total bultos: {totales.totalBultos}</span>
                        <span>·</span>
                        <span>Total kilos: {totales.totalKilos} kg</span>
                        {!esDeposito && totales.totalImporte !== null && (
                          <>
                            <span>·</span>
                            <span>Total importe: {formatARS(totales.totalImporte)}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="space-y-2.5">
                      {draft.items.map((item, idx) => (
                        <div
                          key={item.id}
                          className="rounded-xl border border-zinc-200/90 dark:border-[#2E2E35] bg-zinc-50/70 dark:bg-[#1B1B1F] p-3 space-y-2.5 text-xs"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400">
                              Renglón {idx + 1}
                            </span>
                            {draft.items.length > 1 && draft.estado !== 'ANULADA' && (
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => ({
                                    ...prev,
                                    items: prev.items.filter((x) => x.id !== item.id)
                                  }))
                                }
                                aria-label={`Quitar renglón ${idx + 1}`}
                                className="p-1 rounded-full text-zinc-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10"
                              >
                                <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                            <div>
                              <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                Cant. bultos
                              </label>
                              <input
                                type="number"
                                min={0}
                                max={10000}
                                disabled={draft.estado === 'ANULADA'}
                                value={item.cantBultos}
                                onWheel={(e) => e.currentTarget.blur()}
                                onChange={(e) => {
                                  const q = Math.max(0, Math.trunc(Number(e.target.value) || 0));
                                  updateItemField(item.id, 'cantBultos', q);
                                }}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                Envase
                              </label>
                              <input
                                type="text"
                                list={envasesDatalistId}
                                disabled={draft.estado === 'ANULADA'}
                                value={item.envase}
                                onChange={(e) => updateItemField(item.id, 'envase', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                Marcas
                              </label>
                              <input
                                type="text"
                                disabled={draft.estado === 'ANULADA'}
                                value={item.marcas}
                                onChange={(e) => updateItemField(item.id, 'marcas', e.target.value)}
                                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]"
                              />
                            </div>

                            <div>
                              <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                Kilos
                              </label>
                              <input
                                type="number"
                                min={0}
                                step="0.1"
                                disabled={draft.estado === 'ANULADA'}
                                value={item.kilos === null ? '' : item.kilos}
                                onWheel={(e) => e.currentTarget.blur()}
                                onChange={(e) => {
                                  const raw = e.target.value;
                                  if (!raw.trim()) {
                                    updateItemField(item.id, 'kilos', null);
                                  } else {
                                    const num = Math.max(0, Math.round(Number(raw) * 100) / 100);
                                    updateItemField(
                                      item.id,
                                      'kilos',
                                      Number.isFinite(num) ? num : null
                                    );
                                  }
                                }}
                                placeholder="0.00"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Contenido
                            </label>
                            <input
                              type="text"
                              disabled={draft.estado === 'ANULADA'}
                              value={item.contenido}
                              onChange={(e) => updateItemField(item.id, 'contenido', e.target.value)}
                              placeholder="Descripción de mercadería..."
                              className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]"
                            />
                          </div>

                          <div
                            className={`grid gap-2 ${
                              esDeposito ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-3'
                            }`}
                          >
                            {!esDeposito && (
                              <>
                                <div>
                                  <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                    Tarifa ($)
                                  </label>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={draft.estado === 'ANULADA'}
                                    value={item.tarifa === null ? '' : item.tarifa}
                                    onWheel={(e) => e.currentTarget.blur()}
                                    onChange={(e) =>
                                      updateItemField(
                                        item.id,
                                        'tarifa',
                                        parseNullableNumber(e.target.value)
                                      )
                                    }
                                    placeholder="Opcional"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                                  />
                                </div>

                                <div>
                                  <div className="flex items-center justify-between mb-0.5">
                                    <label className="text-[10px] text-zinc-500 dark:text-zinc-400">
                                      Importe ($)
                                    </label>
                                    {item.tarifa !== null &&
                                      item.tarifa > 0 &&
                                      item.cantBultos > 0 &&
                                      draft.estado !== 'ANULADA' && (
                                        <button
                                          type="button"
                                          onClick={() =>
                                            updateItemField(
                                              item.id,
                                              'importe',
                                              fromCents(toCents(item.tarifa!) * item.cantBultos)
                                            )
                                          }
                                          className="text-[10px] font-medium text-zinc-600 dark:text-[#F4B6CE] hover:underline"
                                        >
                                          × bultos
                                        </button>
                                      )}
                                  </div>
                                  <input
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    disabled={draft.estado === 'ANULADA'}
                                    value={item.importe === null ? '' : item.importe}
                                    onWheel={(e) => e.currentTarget.blur()}
                                    onChange={(e) =>
                                      updateItemField(
                                        item.id,
                                        'importe',
                                        parseNullableNumber(e.target.value)
                                      )
                                    }
                                    placeholder="Opcional"
                                    className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                                  />
                                </div>
                              </>
                            )}

                            <div>
                              <label className="block text-[10px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                                Observaciones
                              </label>
                              <input
                                type="text"
                                disabled={draft.estado === 'ANULADA'}
                                value={item.observaciones}
                                onChange={(e) =>
                                  updateItemField(item.id, 'observaciones', e.target.value)
                                }
                                placeholder="Notas de bulto / entrega"
                                className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>

                    {draft.estado !== 'ANULADA' && draft.items.length < 30 && (
                      <button
                        type="button"
                        onClick={() =>
                          setDraft((prev) => ({
                            ...prev,
                            items: [
                              ...prev.items,
                              createEmptyItem(
                                prev.numeroPedidoRef ? `MIBI / #${prev.numeroPedidoRef}` : 'MIBI',
                                prev.items[0]?.envase || 'Caja'
                              )
                            ]
                          }))
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-zinc-200 dark:hover:bg-[#24242B]"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Agregar renglón
                      </button>
                    )}
                  </section>

                  {/* SECCIÓN 3: Valores, Recepción y Sincronización */}
                  <section className="space-y-3 pt-2 border-t border-zinc-200/70 dark:border-[#26262B] text-xs">
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
                      3 · Valores, Recepción y Sincronización
                    </h3>

                    {!esDeposito && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div>
                          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                            Valor Declarado ($)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            disabled={draft.estado === 'ANULADA'}
                            value={draft.valorDeclarado}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, valorDeclarado: e.target.value }))
                            }
                            placeholder="Opcional"
                            className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] tabular-nums"
                          />
                          {pedidoValoresQuick && draft.estado !== 'ANULADA' && (
                            <div className="flex flex-wrap gap-1 mt-1.5">
                              {pedidoValoresQuick.totalFacturado > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      valorDeclarado: String(
                                        round2(pedidoValoresQuick.totalFacturado)
                                      )
                                    }))
                                  }
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  Total pedido ({formatARS(pedidoValoresQuick.totalFacturado)})
                                </button>
                              )}
                              {pedidoValoresQuick.subtotalNeto > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({
                                      ...prev,
                                      valorDeclarado: String(round2(pedidoValoresQuick.subtotalNeto))
                                    }))
                                  }
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  Neto ({formatARS(pedidoValoresQuick.subtotalNeto)})
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setDraft((prev) => ({ ...prev, valorDeclarado: '' }))
                                }
                                className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-600 dark:bg-[#1B1B1F] dark:text-zinc-400 border border-zinc-200 dark:border-[#2E2E35]"
                              >
                                Sin valor
                              </button>
                            </div>
                          )}
                        </div>

                        <div>
                          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                            Importe del Seguro ($)
                          </label>
                          <input
                            type="number"
                            min={0}
                            step="0.01"
                            disabled={draft.estado === 'ANULADA'}
                            value={draft.importeSeguro}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setDraft((prev) => ({ ...prev, importeSeguro: e.target.value }))
                            }
                            placeholder="Opcional"
                            className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] tabular-nums"
                          />
                          {valorDeclaradoNum !== null &&
                            valorDeclaradoNum > 0 &&
                            draft.estado !== 'ANULADA' && (
                              <div className="flex flex-wrap gap-1 mt-1.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    const s = calcularSeguroPorcentaje(valorDeclaradoNum, 0.5);
                                    setDraft((prev) => ({
                                      ...prev,
                                      importeSeguro: s !== null ? String(s) : ''
                                    }));
                                  }}
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  0,5%
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    const s = calcularSeguroPorcentaje(valorDeclaradoNum, 1);
                                    setDraft((prev) => ({
                                      ...prev,
                                      importeSeguro: s !== null ? String(s) : ''
                                    }));
                                  }}
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:text-zinc-300 border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  1%
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setDraft((prev) => ({ ...prev, importeSeguro: '' }))
                                  }
                                  className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-600 dark:bg-[#1B1B1F] dark:text-zinc-400 border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  Sin seguro
                                </button>
                              </div>
                            )}
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Fecha de recepción (vacía = firmar en papel)
                        </label>
                        <input
                          type="date"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.fechaRecepcion}
                          onChange={(e) =>
                            setDraft((prev) => ({ ...prev, fechaRecepcion: e.target.value }))
                          }
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] tabular-nums"
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Observación interna (no sale impresa)
                        </label>
                        <input
                          type="text"
                          disabled={draft.estado === 'ANULADA'}
                          value={draft.observacionesGenerales}
                          onChange={(e) =>
                            setDraft((prev) => ({
                              ...prev,
                              observacionesGenerales: e.target.value
                            }))
                          }
                          placeholder="Nota logística opcional"
                          className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F]"
                        />
                      </div>
                    </div>

                    {draft.pedidoId && draft.estado !== 'ANULADA' && (
                      <div className="space-y-1.5 pt-1">
                        <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.sincronizarTransporte}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                sincronizarTransporte: e.target.checked
                              }))
                            }
                            className="w-4 h-4 rounded accent-zinc-900 dark:accent-[#F4B6CE]"
                          />
                          <span>Actualizar transporte del pedido con este expreso</span>
                        </label>
                        <label className="flex items-center gap-2 text-xs text-zinc-700 dark:text-zinc-300 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draft.guardarEnSeguimiento}
                            onChange={(e) =>
                              setDraft((prev) => ({
                                ...prev,
                                guardarEnSeguimiento: e.target.checked
                              }))
                            }
                            className="w-4 h-4 rounded accent-zinc-900 dark:accent-[#F4B6CE]"
                          />
                          <span>Guardar N° de guía en seguimiento del pedido</span>
                        </label>
                      </div>
                    )}
                  </section>
                </div>

                {/* BARRA FIJA AL PIE DEL EDITOR */}
                <div className="px-4 sm:px-6 py-3 border-t border-zinc-200/80 dark:border-[#26262B] bg-zinc-50 dark:bg-[#18181D] space-y-2.5 shrink-0">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Copias:
                      </span>
                      <div className="inline-flex rounded-full p-0.5 bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35]">
                        {([1, 2, 3] as const).map((c) => (
                          <button
                            key={c}
                            type="button"
                            onClick={() => setCopias(c)}
                            className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                              copias === c
                                ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                : 'text-zinc-600 dark:text-zinc-300'
                            }`}
                          >
                            {c === 1
                              ? '1 (Orig.)'
                              : c === 2
                                ? '2 (Orig. + Dup.)'
                                : '3 (Orig. + Dup. + Trip.)'}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                        Tinta:
                      </span>
                      <div className="inline-flex rounded-full p-0.5 bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35]">
                        <button
                          type="button"
                          onClick={() => setModoTinta('color')}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                            modoTinta === 'color'
                              ? 'bg-[#FCEBF2] text-[#111111] border border-[#EBC6D7]'
                              : 'text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          Color MIBI
                        </button>
                        <button
                          type="button"
                          onClick={() => setModoTinta('bn')}
                          className={`px-2.5 py-0.5 rounded-full text-[11px] font-medium transition-colors ${
                            modoTinta === 'bn'
                              ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                              : 'text-zinc-600 dark:text-zinc-300'
                          }`}
                        >
                          Láser B/N
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {draft.estado !== 'ANULADA' && (
                      <button
                        type="button"
                        disabled={guardando}
                        onClick={() => void guardarGuiaActual()}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-white border border-zinc-300 text-[#111111] hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:border-[#34343D] dark:text-[#F4F4F5] dark:hover:bg-[#24242B] disabled:opacity-40"
                      >
                        <Check className="w-3.5 h-3.5" strokeWidth={1.75} />
                        {guardando ? 'Guardando...' : 'Guardar'}
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={guardando}
                      onClick={() => void handleGuardarEImprimir()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-semibold bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white disabled:opacity-40"
                    >
                      <Printer className="w-3.5 h-3.5" strokeWidth={1.75} />
                      {draft.estado === 'ANULADA'
                        ? 'Reimprimir A4'
                        : 'Guardar e Imprimir A4'}
                    </button>

                    <button
                      type="button"
                      disabled={guardando || totales.totalBultos <= 0}
                      onClick={() => void handleImprimirRotulos()}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-[#FCEBF2] text-[#111111] border border-[#EBC6D7] hover:bg-[#F7DCE8] dark:bg-[#F4B6CE]/15 dark:text-[#F4B6CE] dark:border-[#F4B6CE]/35 disabled:opacity-40"
                    >
                      <Tag className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Imprimir rótulos ({totales.totalBultos})
                    </button>

                    {draft.guiaId && (
                      <button
                        type="button"
                        onClick={handleWhatsAppDespacho}
                        className="ml-auto inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                      >
                        <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
                        WhatsApp
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {/* COLUMNA DERECHA: VISTA PREVIA WYSIWYG A4 ESCALADA CON RESIZEOBSERVER */}
              <div
                className={`${
                  mobilePane === 'preview' ? 'flex' : 'hidden lg:flex'
                } lg:col-span-6 flex-col min-h-0 bg-zinc-100 dark:bg-[#0D0D10]`}
              >
                <div className="px-4 py-2.5 border-b border-zinc-200/80 dark:border-[#26262B] bg-zinc-50 dark:bg-[#141417] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <div className="inline-flex items-center p-0.5 rounded-full bg-zinc-200/70 dark:bg-[#1B1B1F] text-xs">
                    <button
                      type="button"
                      onClick={() => setPreviewKind('guia')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors ${
                        previewKind === 'guia'
                          ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <Eye className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Guía A4
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewKind('rotulos')}
                      className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full font-medium transition-colors ${
                        previewKind === 'rotulos'
                          ? 'bg-white text-[#111111] dark:bg-[#2A2A32] dark:text-white shadow-sm'
                          : 'text-zinc-600 dark:text-zinc-400'
                      }`}
                    >
                      <Tag className="w-3.5 h-3.5" strokeWidth={1.5} />
                      Rótulos ({totales.totalBultos})
                    </button>
                  </div>

                  <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                    A4 exacto ·{' '}
                    {previewKind === 'guia'
                      ? `${copias} ${copias === 1 ? 'hoja' : 'hojas'}`
                      : `${previewRotulosPagesCount} ${previewRotulosPagesCount === 1 ? 'hoja' : 'hojas'}`}{' '}
                    · {modoTinta === 'color' ? 'Color' : 'Láser B/N'}
                  </span>
                </div>

                <div ref={previewContainerRef} className="flex-1 overflow-y-auto p-4 flex justify-center">
                  <div
                    className="relative shrink-0 shadow-[0_8px_30px_rgba(0,0,0,0.12)] rounded-sm overflow-hidden bg-white"
                    style={{
                      width: `${Math.round(794 * previewScale)}px`,
                      height: `${Math.round(previewSheetHeight * previewScale)}px`
                    }}
                  >
                    <div
                      style={{
                        width: '794px',
                        transform: `scale(${previewScale})`,
                        transformOrigin: 'top left'
                      }}
                    >
                      {previewKind === 'guia' ? (
                        <GuiaExpresoSheet
                          numeroGuia={draft.numeroGuia || 'BORRADOR'}
                          fechaEmision={draft.fechaEmision}
                          procedencia={draft.procedencia}
                          destino={draft.destino}
                          consignatario={draft.consignatario}
                          expreso={draft.expreso}
                          documentacionAcompania={draft.documentacionAcompania}
                          items={draft.items}
                          valorDeclarado={valorDeclaradoNum}
                          importeSeguro={importeSeguroNum}
                          fechaRecepcion={draft.fechaRecepcion.trim() || null}
                          numeroPedidoRef={draft.numeroPedidoRef}
                          estado={draft.estado}
                          modoTinta={modoTinta}
                          copiaLabel={copias > 1 ? 'ORIGINAL' : undefined}
                          ocultarMontos={esDeposito}
                        />
                      ) : (
                        <GuiaExpresoRotulosSheet
                          rotulos={rotulosPreview}
                          modoTinta={modoTinta}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          ) : (
            /* PESTAÑA HISTORIAL DE GUÍAS */
            <div className="flex-1 min-h-0 flex flex-col bg-white dark:bg-[#141417]">
              <div className="px-4 sm:px-6 py-4 border-b border-zinc-200/70 dark:border-[#26262B] flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="relative w-full sm:w-96">
                  <Search
                    className="w-4 h-4 text-zinc-400 dark:text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2"
                    strokeWidth={1.5}
                  />
                  <input
                    type="text"
                    value={busquedaHistorial}
                    onChange={(e) => setBusquedaHistorial(e.target.value)}
                    placeholder="Buscar por N° guía, consignatario, expreso, destino o #Pedido..."
                    className="w-full pl-9 pr-3 py-2 rounded-full text-xs bg-zinc-50 dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#2E2E35]"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="inline-flex items-center gap-2 text-zinc-600 dark:text-zinc-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={incluirAnuladas}
                      onChange={(e) => setIncluirAnuladas(e.target.checked)}
                      className="w-4 h-4 rounded accent-zinc-900 dark:accent-[#F4B6CE]"
                    />
                    <span>Incluir anuladas</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => {
                      setDraft(createBlankDraft());
                      setSavedSignature('');
                      setGuiasPedido([]);
                      setPedidoValoresQuick(null);
                      setTab('editor');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                  >
                    <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                    Nueva guía libre
                  </button>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 sm:p-6">
                {historialFiltrado.length === 0 ? (
                  <div className="py-16 text-center text-xs text-zinc-500 dark:text-zinc-400 space-y-2">
                    <p>No hay guías para mostrar con este filtro.</p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {historialFiltrado.map((g) => {
                      const confirmandoEsta = confirmAnularId === g.id;
                      const anulandoEsta = anulandoId === g.id;
                      return (
                        <div
                          key={g.id}
                          className="rounded-2xl border border-zinc-200/90 dark:border-[#26262B] bg-white dark:bg-[#1B1B1F] p-4 space-y-3"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm tabular-nums text-[#111111] dark:text-[#F4F4F5]">
                                  Guía N° {g.numeroGuia}
                                </span>
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                                    g.estado === 'ANULADA'
                                      ? 'bg-red-50 text-red-700 border-red-200 dark:bg-red-500/15 dark:text-red-300 dark:border-red-500/30'
                                      : 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                                  }`}
                                >
                                  {g.estado === 'ANULADA' ? 'Anulada' : 'Emitida'}
                                </span>
                                {g.numeroPedidoRef && (
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 dark:bg-[#141417] text-zinc-700 dark:text-zinc-300 border border-zinc-200/70 dark:border-[#2E2E35] tabular-nums">
                                    Pedido #{g.numeroPedidoRef}
                                  </span>
                                )}
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                                  {g.fechaEmision}
                                </span>
                              </div>
                              <div className="text-xs text-zinc-700 dark:text-zinc-200 font-medium">
                                {g.consignatario || 'Sin consignatario'} ·{' '}
                                <span className="text-zinc-500 dark:text-zinc-400 font-normal">
                                  {g.expreso || 'Sin expreso'}
                                </span>
                              </div>
                              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                Destino: {g.destino || 'A definir'} ·{' '}
                                <span className="tabular-nums font-medium">
                                  {g.totalBultos} bultos
                                  {g.totalKilos > 0 ? ` · ${g.totalKilos} kg` : ''}
                                </span>
                                {!esDeposito && g.valorDeclarado !== null && (
                                  <span> · VD: {formatARS(g.valorDeclarado)}</span>
                                )}
                              </div>
                              {g.estado === 'ANULADA' && g.motivoAnulacion && (
                                <div className="text-[11px] text-red-600 dark:text-red-400">
                                  Motivo anulación: {g.motivoAnulacion}
                                </div>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-1.5 text-xs">
                              <button
                                type="button"
                                onClick={() => {
                                  const loaded = draftFromRecord(g, '');
                                  setDraft(loaded);
                                  setSavedSignature(serializeDraftComparable(loaded));
                                  setGuiasPedido(g.pedidoId ? [g] : []);
                                  setTab('editor');
                                }}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white"
                              >
                                <Printer className="w-3.5 h-3.5" strokeWidth={1.5} />
                                Abrir / Reimprimir
                              </button>

                              {g.totalBultos > 0 && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    triggerPrintPortal(
                                      'rotulos',
                                      buildSnapshotFromDraftOrRecord(g),
                                      copias
                                    )
                                  }
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-medium bg-[#FCEBF2] text-[#111111] border border-[#EBC6D7] hover:bg-[#F7DCE8] dark:bg-[#F4B6CE]/15 dark:text-[#F4B6CE] dark:border-[#F4B6CE]/35"
                                >
                                  <Tag className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  Rótulos
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => duplicarComoNueva(g)}
                                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:bg-[#141417] dark:border-[#2E2E35] dark:text-zinc-200"
                              >
                                <Copy className="w-3.5 h-3.5" strokeWidth={1.5} />
                                Duplicar como nueva
                              </button>

                              {!esDeposito && g.estado === 'EMITIDA' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmAnularId(g.id);
                                    setMotivoAnular('');
                                  }}
                                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full font-medium bg-white border border-red-200 text-red-600 hover:bg-red-50 dark:bg-[#141417] dark:border-red-500/30 dark:text-red-400 dark:hover:bg-red-500/10"
                                >
                                  <Ban className="w-3.5 h-3.5" strokeWidth={1.5} />
                                  Anular
                                </button>
                              )}
                            </div>
                          </div>

                          {confirmandoEsta && (
                            <div className="pt-2 border-t border-red-200/70 dark:border-red-500/20 flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
                              <input
                                type="text"
                                value={motivoAnular}
                                onChange={(e) => setMotivoAnular(e.target.value)}
                                placeholder="Motivo obligatorio de anulación (ej. Cambio de expreso / Error de carga)"
                                className="flex-1 px-3 py-1.5 rounded-full border border-red-200 dark:border-red-500/30 bg-red-50/40 dark:bg-red-500/10"
                              />
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setConfirmAnularId(null);
                                    setMotivoAnular('');
                                  }}
                                  className="px-3 py-1.5 rounded-full border border-zinc-200 dark:border-[#2E2E35]"
                                >
                                  Cancelar
                                </button>
                                <button
                                  type="button"
                                  disabled={anulandoEsta}
                                  onClick={() => void handleConfirmarAnular(g)}
                                  className="px-3.5 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-medium disabled:opacity-40"
                                >
                                  {anulandoEsta ? 'Anulando...' : 'Confirmar anulación'}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {renderPrintPortalContent()}
    </>
  );
}
