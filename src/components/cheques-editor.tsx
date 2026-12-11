'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Edit3,
  Eye,
  Layers,
  MessageCircle,
  PackageCheck,
  Plus,
  RotateCcw,
  Trash2,
  X,
  XCircle
} from 'lucide-react';
import {
  addDaysISO,
  diffDaysISO,
  formatARS,
  formatARSCompacto,
  formatShortDate,
  fromCents,
  generarChequesDivididos,
  generarChequesMontoFijo,
  getTodayISO,
  ordenarChequesPedido,
  resumirChequesPedido,
  toCents
} from '@/lib/finanzas';
import type { ChequeInput, ChequePedido, TipoCheque } from '@/lib/types';
import { buildWhatsAppUrl, generarMensajeReclamoChequesWhatsApp } from '@/lib/whatsapp';
import { SegmentedControl } from './ui/segmented-control';

const BANCOS_ARGENTINA = [
  'Santander',
  'Galicia',
  'BBVA',
  'Macro',
  'Banco Nación',
  'Banco Provincia',
  'ICBC',
  'Credicoop',
  'Patagonia',
  'Supervielle',
  'HSBC',
  'Brubank',
  'Mercado Pago'
];

interface ChequesEditorBaseProps {
  totalFacturado: number;
  montoAbonadoDirecto: number;
  hoyISO?: string;
  hideSummaryHeader?: boolean;
  hideEmptyStateWhenZero?: boolean;
  externalOpenMode?: 'single' | 'batch' | null;
  embeddedMode?: boolean;
  onCancelEmbedded?: () => void;
}

export type ChequesEditorProps =
  | (ChequesEditorBaseProps & {
      mode: 'pedido';
      pedidoId: string;
      numeroPedido?: string;
      clienteNombre?: string;
      clienteWhatsapp?: string;
      cheques: ChequePedido[];
      busyActionKey?: string | null;
      onAgregarCheques: (cheques: ChequeInput[]) => Promise<boolean>;
      onActualizarEstadoCheque?: (
        chequeId: string,
        accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
        motivoRechazo?: string
      ) => Promise<boolean>;
      onAcreditarVencidos?: () => Promise<boolean>;
      onConfirmarTodosRecibidos?: () => Promise<boolean>;
      onEditarCheque?: (chequeId: string, campos: Partial<ChequeInput>) => Promise<boolean>;
      onEliminarCheque?: (chequeId: string) => Promise<boolean>;
    })
  | (ChequesEditorBaseProps & {
      mode: 'borrador';
      cheques: ChequeInput[];
      onChangeCheques: (next: ChequeInput[]) => void;
    });

const blurOnWheel = (e: React.WheelEvent<HTMLInputElement>): void => {
  e.currentTarget.blur();
};

const parseMontoPositivo = (raw: string): number => {
  const normalized = raw.replace(',', '.').trim();
  if (!normalized) return 0;
  const n = Number(normalized);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return fromCents(toCents(n));
};

export function ChequesEditor(props: ChequesEditorProps) {
  const { totalFacturado, montoAbonadoDirecto } = props;
  const hoy = props.hoyISO ?? getTodayISO();
  const datalistId = useId();

  // Estados de paneles desplegables (uno solo abierto a la vez para UI silenciosa)
  const [panelAbierto, setPanelAbierto] = useState<'ninguno' | 'uno' | 'varios'>(() =>
    props.embeddedMode ? 'uno' : 'ninguno'
  );
  const [confirmVencidosOpen, setConfirmVencidosOpen] = useState(false);
  const [confirmRecibidosOpen, setConfirmRecibidosOpen] = useState(false);
  const [visorCheque, setVisorCheque] = useState<ChequePedido | null>(null);
  const [mountNowMs] = useState(() => Date.now());

  useEffect(() => {
    if (!visorCheque) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        setVisorCheque(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visorCheque]);

  // Acciones por fila en modo 'pedido'
  const [rechazandoId, setRechazandoId] = useState<string | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [confirmandoEliminarIdx, setConfirmandoEliminarIdx] = useState<string | null>(null);

  // Edición inline de 1 cheque existente (pedido o borrador)
  const [editandoKey, setEditandoKey] = useState<string | null>(null);
  const [editMonto, setEditMonto] = useState('');
  const [editTipo, setEditTipo] = useState<TipoCheque>('FISICO');
  const [editNumero, setEditNumero] = useState('');
  const [editBanco, setEditBanco] = useState('');
  const [editEmisor, setEditEmisor] = useState('');
  const [editFechaRec, setEditFechaRec] = useState(hoy);
  const [editFechaAcred, setEditFechaAcred] = useState(addDaysISO(hoy, 30));
  const [editObs, setEditObs] = useState('');

  // Form "+ Agregar 1 cheque"
  const [oneMonto, setOneMonto] = useState('');
  const [oneTipo, setOneTipo] = useState<TipoCheque>('FISICO');
  const [oneNumero, setOneNumero] = useState('');
  const [oneBanco, setOneBanco] = useState('');
  const [oneEmisor, setOneEmisor] = useState('');
  const [oneFechaRec, setOneFechaRec] = useState(hoy);
  const [oneFechaAcred, setOneFechaAcred] = useState(addDaysISO(hoy, 30));
  const [oneObs, setOneObs] = useState('');
  const [oneError, setOneError] = useState('');

  // Form "+ Cargar varios cheques"
  const [genModo, setGenModo] = useState<'mismo_monto' | 'dividir_saldo'>('dividir_saldo');
  const [genCantidad, setGenCantidad] = useState('3');
  const [genMontoPorCheque, setGenMontoPorCheque] = useState('');
  const [genMontoTotal, setGenMontoTotal] = useState('');
  const [genAjustarUltimo, setGenAjustarUltimo] = useState(false);
  const [genTipo, setGenTipo] = useState<TipoCheque>('FISICO');
  const [genNumeroInicial, setGenNumeroInicial] = useState('');
  const [genBanco, setGenBanco] = useState('');
  const [genEmisor, setGenEmisor] = useState('');
  const [genFechaRecep, setGenFechaRecep] = useState(hoy);
  const [genPrimeraFecha, setGenPrimeraFecha] = useState(addDaysISO(hoy, 30));
  const [genIntervalo, setGenIntervalo] = useState('30');
  const [genObs, setGenObs] = useState('');
  const [previewCheques, setPreviewCheques] = useState<ChequeInput[] | null>(null);
  const [genError, setGenError] = useState('');

  // Cálculo unificado de cartera y cobertura en centavos enteros
  const chequesPedidoOrdenados: ChequePedido[] = useMemo(() => {
    if (props.mode !== 'pedido') return [];
    return ordenarChequesPedido(props.cheques);
  }, [props]);

  const resumenPedido = useMemo(() => {
    if (props.mode !== 'pedido') return null;
    return resumirChequesPedido(props.cheques, hoy);
  }, [props, hoy]);

  const totalCents = toCents(totalFacturado);
  const directoCents = toCents(montoAbonadoDirecto);

  const pendientesCents =
    props.mode === 'pedido'
      ? toCents(resumenPedido?.montoPendiente ?? 0)
      : props.cheques.reduce((acc, c) => acc + toCents(c.monto), 0);

  const acreditadosCents =
    props.mode === 'pedido' ? toCents(resumenPedido?.montoAcreditado ?? 0) : 0;

  const porRecibirCents =
    props.mode === 'pedido' ? toCents(resumenPedido?.montoPorRecibir ?? 0) : 0;

  const whatsappReclamoUrl = useMemo(() => {
    if (
      props.mode !== 'pedido' ||
      !props.clienteWhatsapp ||
      !resumenPedido ||
      resumenPedido.cantidadPorRecibir === 0
    ) {
      return null;
    }
    const msg = generarMensajeReclamoChequesWhatsApp({
      cliente: props.clienteNombre ?? '',
      numeroPedido: props.numeroPedido ?? '',
      cheques: props.cheques
    });
    return buildWhatsAppUrl(props.clienteWhatsapp, msg);
  }, [props, resumenPedido]);

  const cubiertoCents = directoCents + acreditadosCents + pendientesCents;
  const sinCubrirCents = Math.max(0, totalCents - cubiertoCents);
  const sinCubrir = fromCents(sinCubrirCents);
  const excesoActualCents = totalCents > 0 ? Math.max(0, cubiertoCents - totalCents) : 0;

  const isBusy = props.mode === 'pedido' && Boolean(props.busyActionKey);

  const resetOneForm = (defaultResto: number): void => {
    setOneMonto(defaultResto > 0 ? String(defaultResto) : '');
    setOneTipo('FISICO');
    setOneNumero('');
    setOneBanco('');
    setOneEmisor('');
    setOneFechaRec(hoy);
    setOneFechaAcred(addDaysISO(hoy, 30));
    setOneObs('');
    setOneError('');
  };

  const resetOneRef = useRef(resetOneForm);
  resetOneRef.current = resetOneForm;
  const sinCubrirRef = useRef(sinCubrir);
  sinCubrirRef.current = sinCubrir;
  const hoyRef = useRef(hoy);
  hoyRef.current = hoy;

  useEffect(() => {
    const rest = sinCubrirRef.current;
    const h = hoyRef.current;
    if (props.externalOpenMode === 'single') {
      resetOneRef.current(rest);
      setPreviewCheques(null);
      setPanelAbierto('uno');
    } else if (props.externalOpenMode === 'batch') {
      setGenModo(rest > 0 ? 'dividir_saldo' : 'mismo_monto');
      setGenCantidad('3');
      setGenMontoTotal(rest > 0 ? String(rest) : '');
      setGenMontoPorCheque('');
      setGenAjustarUltimo(false);
      setGenFechaRecep(h);
      setGenPrimeraFecha(addDaysISO(h, 30));
      setGenIntervalo('30');
      setGenError('');
      setPreviewCheques(null);
      setPanelAbierto('varios');
    } else if (props.externalOpenMode === null) {
      setPanelAbierto(props.embeddedMode ? 'uno' : 'ninguno');
    } else if (props.embeddedMode && props.externalOpenMode === undefined) {
      resetOneRef.current(rest);
      setPreviewCheques(null);
      setPanelAbierto('uno');
    }
  }, [props.externalOpenMode, props.embeddedMode]);

  const abrirPanelUno = (): void => {
    if (panelAbierto === 'uno') {
      setPanelAbierto('ninguno');
      return;
    }
    resetOneForm(sinCubrir);
    setPreviewCheques(null);
    setPanelAbierto('uno');
  };

  const abrirPanelVarios = (): void => {
    if (panelAbierto === 'varios') {
      setPanelAbierto('ninguno');
      return;
    }
    setGenModo(sinCubrir > 0 ? 'dividir_saldo' : 'mismo_monto');
    setGenCantidad('3');
    setGenMontoTotal(sinCubrir > 0 ? String(sinCubrir) : '');
    setGenMontoPorCheque('');
    setGenAjustarUltimo(false);
    setGenFechaRecep(hoy);
    setGenPrimeraFecha(addDaysISO(hoy, 30));
    setGenIntervalo('30');
    setGenError('');
    setPreviewCheques(null);
    setPanelAbierto('varios');
  };

  const handleConfirmarUno = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    const monto = parseMontoPositivo(oneMonto);
    if (monto <= 0) {
      setOneError('Ingresá un monto mayor a $0.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(oneFechaRec) || !/^\d{4}-\d{2}-\d{2}$/.test(oneFechaAcred)) {
      setOneError('Completá fechas válidas de recepción y acreditación.');
      return;
    }
    if (totalCents > 0 && toCents(monto) > sinCubrirCents) {
      setOneError(
        `El cheque supera el saldo sin cubrir por ${formatARS(fromCents(toCents(monto) - sinCubrirCents))}.`
      );
      return;
    }

    const nuevo: ChequeInput = {
      monto,
      tipo: oneTipo,
      numeroCheque: oneNumero.trim(),
      banco: oneBanco.trim(),
      emisor: oneEmisor.trim(),
      fechaRecepcion: oneFechaRec,
      fechaAcreditacion: oneFechaAcred,
      observaciones: oneObs.trim()
    };

    if (props.mode === 'borrador') {
      props.onChangeCheques([...props.cheques, nuevo]);
      setPanelAbierto(props.embeddedMode ? 'uno' : 'ninguno');
      return;
    }

    try {
      const ok = await props.onAgregarCheques([nuevo]);
      if (ok) {
        setPanelAbierto(props.embeddedMode ? 'uno' : 'ninguno');
      }
    } catch {
      setOneError('Error de conexión al guardar el cheque. Intentá nuevamente.');
    }
  };

  const construirPrevisualizacionLote = (): void => {
    setGenError('');
    const cantidad = parseInt(genCantidad, 10);
    if (!Number.isFinite(cantidad) || cantidad < 1 || cantidad > 60) {
      setGenError('Indicá una cantidad de cheques entre 1 y 60.');
      return;
    }
    const intervaloDias = parseInt(genIntervalo, 10);
    if (!Number.isFinite(intervaloDias) || intervaloDias < 0 || intervaloDias > 365) {
      setGenError('El intervalo entre vencimientos debe estar entre 0 y 365 días.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(genFechaRecep) || !/^\d{4}-\d{2}-\d{2}$/.test(genPrimeraFecha)) {
      setGenError('Seleccioná fechas válidas de recepción y primer cobro.');
      return;
    }

    try {
      let generados: ChequeInput[];
      if (genModo === 'dividir_saldo') {
        const montoTotal = parseMontoPositivo(genMontoTotal);
        if (montoTotal <= 0) {
          setGenError('Ingresá el monto total a repartir.');
          return;
        }
        if (totalCents > 0 && toCents(montoTotal) > sinCubrirCents) {
          setGenError(
            `El total a repartir supera el saldo sin cubrir por ${formatARS(fromCents(toCents(montoTotal) - sinCubrirCents))}.`
          );
          return;
        }
        generados = generarChequesDivididos({
          montoTotal,
          cantidad,
          tipo: genTipo,
          banco: genBanco,
          emisor: genEmisor,
          numeroInicial: genNumeroInicial,
          fechaRecepcion: genFechaRecep,
          fechaPrimeraAcreditacion: genPrimeraFecha,
          intervaloDias,
          observaciones: genObs
        });
      } else {
        const montoUnit = parseMontoPositivo(genMontoPorCheque);
        if (montoUnit <= 0) {
          setGenError('Ingresá el monto por cheque.');
          return;
        }
        generados = generarChequesMontoFijo({
          montoUnitario: montoUnit,
          cantidad,
          montoMaximoPermitido: totalCents > 0 ? sinCubrir : fromCents(toCents(montoUnit) * cantidad),
          ajustarUltimoAlSaldo: genAjustarUltimo,
          tipo: genTipo,
          banco: genBanco,
          emisor: genEmisor,
          numeroInicial: genNumeroInicial,
          fechaRecepcion: genFechaRecep,
          fechaPrimeraAcreditacion: genPrimeraFecha,
          intervaloDias,
          observaciones: genObs
        });
      }

      setPreviewCheques(generados);
    } catch (err) {
      setGenError(err instanceof Error ? err.message : 'No se pudieron generar los cheques.');
    }
  };

  const sumaPreviewCents = (previewCheques ?? []).reduce((acc, c) => acc + toCents(c.monto), 0);
  const excesoPreviewCents =
    totalCents > 0 ? Math.max(0, sumaPreviewCents - sinCubrirCents) : 0;

  const handleConfirmarLote = async (): Promise<void> => {
    if (!previewCheques || previewCheques.length === 0) return;
    if (previewCheques.some((c) => toCents(c.monto) <= 0)) {
      setGenError('Todos los cheques de la vista previa deben tener monto mayor a $0.');
      return;
    }
    if (excesoPreviewCents > 0) {
      setGenError(
        `Los cheques superan el saldo sin cubrir por ${formatARS(fromCents(excesoPreviewCents))}.`
      );
      return;
    }

    if (props.mode === 'borrador') {
      props.onChangeCheques([...props.cheques, ...previewCheques]);
      setPreviewCheques(null);
      setPanelAbierto(props.embeddedMode ? 'varios' : 'ninguno');
      return;
    }

    try {
      const ok = await props.onAgregarCheques(previewCheques);
      if (ok) {
        setPreviewCheques(null);
        setPanelAbierto(props.embeddedMode ? 'varios' : 'ninguno');
      }
    } catch {
      setGenError('Error de conexión al cargar los cheques. Intentá nuevamente.');
    }
  };

  const iniciarEdicionCheque = (key: string, c: ChequeInput): void => {
    setEditandoKey(key);
    setEditMonto(String(c.monto));
    setEditTipo(c.tipo);
    setEditNumero(c.numeroCheque);
    setEditBanco(c.banco);
    setEditEmisor(c.emisor);
    setEditFechaRec(c.fechaRecepcion);
    setEditFechaAcred(c.fechaAcreditacion);
    setEditObs(c.observaciones);
  };

  const guardarEdicionPedido = async (cheque: ChequePedido): Promise<void> => {
    if (props.mode !== 'pedido' || !props.onEditarCheque) return;
    const montoParsed = parseMontoPositivo(editMonto);
    if (cheque.estado !== 'ACREDITADO' && montoParsed <= 0) return;
    const campos: Partial<ChequeInput> = {
      ...(cheque.estado !== 'ACREDITADO' ? { monto: montoParsed } : {}),
      tipo: editTipo,
      numeroCheque: editNumero.trim(),
      banco: editBanco.trim(),
      emisor: editEmisor.trim(),
      fechaRecepcion: editFechaRec,
      fechaAcreditacion: editFechaAcred,
      observaciones: editObs.trim()
    };
    try {
      const ok = await props.onEditarCheque(cheque.id, campos);
      if (ok) {
        setEditandoKey(null);
      }
    } catch {
      setOneError('Error de conexión al guardar cambios del cheque.');
    }
  };

  const guardarEdicionBorrador = (idx: number): void => {
    if (props.mode !== 'borrador') return;
    const montoParsed = parseMontoPositivo(editMonto);
    if (montoParsed <= 0) return;
    const next = props.cheques.map((item, i) =>
      i === idx
        ? {
            monto: montoParsed,
            tipo: editTipo,
            numeroCheque: editNumero.trim(),
            banco: editBanco.trim(),
            emisor: editEmisor.trim(),
            fechaRecepcion: editFechaRec,
            fechaAcreditacion: editFechaAcred,
            observaciones: editObs.trim()
          }
        : item
    );
    props.onChangeCheques(next);
    setEditandoKey(null);
  };

  const totalLista =
    props.mode === 'pedido' ? chequesPedidoOrdenados.length : props.cheques.length;

  if (props.hideEmptyStateWhenZero && totalLista === 0 && panelAbierto === 'ninguno') {
    return null;
  }

  return (
    <div className="space-y-3">
      <datalist id={datalistId}>
        {BANCOS_ARGENTINA.map((b) => (
          <option key={b} value={b} />
        ))}
      </datalist>

      {/* Resumen compacto de cartera y cobertura (oculto si el panel padre ya muestra la barra financiera) */}
      {!props.hideSummaryHeader && (
      <div className="rounded-xl border border-zinc-200/80 dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#1B1B1F] px-3.5 py-2.5 text-xs tabular-nums space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-zinc-500 dark:text-zinc-400">
            Directo:{' '}
            <strong className="font-medium text-[#111111] dark:text-[#F4F4F5]">
              {formatARS(montoAbonadoDirecto)}
            </strong>
            {acreditadosCents > 0 && (
              <>
                {' · '}Cheques acreditados:{' '}
                <strong className="font-medium text-emerald-700 dark:text-emerald-400">
                  {formatARS(fromCents(acreditadosCents))}
                </strong>
              </>
            )}
          </span>
          <span className="text-zinc-500 dark:text-zinc-400">
            En cartera ({props.mode === 'pedido' ? resumenPedido?.cantidadPendientes ?? 0 : props.cheques.length}):{' '}
            <strong className="font-medium text-amber-700 dark:text-amber-400">
              {formatARS(fromCents(pendientesCents))}
            </strong>
            {porRecibirCents > 0 && resumenPedido && (
              <>
                {' · '}Por recibir ({resumenPedido.cantidadPorRecibir}):{' '}
                <strong className="font-medium text-amber-800 dark:text-amber-300">
                  {formatARS(fromCents(porRecibirCents))}
                </strong>
              </>
            )}
          </span>
        </div>
        {totalCents > 0 && (
          <div className="flex items-center justify-between gap-2 pt-1 border-t border-zinc-200/70 dark:border-[#26262B]">
            <span className="text-zinc-500 dark:text-zinc-400">
              Saldo sin cubrir{porRecibirCents > 0 ? ' (excluye por recibir)' : ''}
            </span>
            {excesoActualCents > 0 ? (
              <span className="font-medium text-red-600 dark:text-red-400">
                Excede el total por {formatARS(fromCents(excesoActualCents))}
              </span>
            ) : sinCubrirCents === 0 ? (
              <span className="font-medium text-emerald-700 dark:text-emerald-400">
                100% cubierto ({formatARS(0)})
              </span>
            ) : (
              <span className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                {formatARS(sinCubrir)}
              </span>
            )}
          </div>
        )}
      </div>
      )}

      {/* Alerta y confirmación masiva de cheques declarados por recibir */}
      {props.mode === 'pedido' && resumenPedido && resumenPedido.cantidadPorRecibir > 0 && (
        <div
          className={`rounded-xl border px-3.5 py-2.5 space-y-2 ${
            resumenPedido.cantidadDemoradosPorRecibir > 0
              ? 'border-red-200/80 dark:border-red-500/30 bg-red-50/70 dark:bg-red-500/10'
              : 'border-amber-200/80 dark:border-amber-500/30 bg-amber-50/70 dark:bg-amber-500/10'
          }`}
        >
          {confirmRecibidosOpen ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-amber-900 dark:text-amber-200">
                ¿Confirmás que recibiste los {resumenPedido.cantidadPorRecibir} cheques por{' '}
                <strong className="tabular-nums">{formatARS(resumenPedido.montoPorRecibir)}</strong>? Se pasará a En cartera y se descontará el stock reservado.
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={async () => {
                    if (!props.onConfirmarTodosRecibidos) return;
                    try {
                      const ok = await props.onConfirmarTodosRecibidos();
                      if (ok) setConfirmRecibidosOpen(false);
                    } catch {
                      setGenError('Error de conexión al confirmar cheques recibidos.');
                    }
                  }}
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 transition-colors disabled:opacity-40"
                >
                  Sí, confirmar recibidos
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmRecibidosOpen(false)}
                  className="px-3 py-1.5 rounded-full text-xs text-zinc-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-[#1B1B1F]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs space-y-0.5">
                <p
                  className={`font-medium ${
                    resumenPedido.cantidadDemoradosPorRecibir > 0
                      ? 'text-red-900 dark:text-red-200'
                      : 'text-amber-900 dark:text-amber-200'
                  }`}
                >
                  <AlertTriangle className="w-3.5 h-3.5 inline mr-1 -mt-0.5" />
                  <strong>{resumenPedido.cantidadPorRecibir}</strong>{' '}
                  {resumenPedido.cantidadPorRecibir === 1
                    ? 'cheque declarado por recibir'
                    : 'cheques declarados por recibir'}{' '}
                  (<span className="tabular-nums">{formatARSCompacto(resumenPedido.montoPorRecibir)}</span>)
                  {resumenPedido.cantidadDemoradosPorRecibir > 0 &&
                    ` · ${resumenPedido.cantidadDemoradosPorRecibir} con demora >48 hs`}
                </p>
                <p className="text-[11px] text-zinc-600 dark:text-zinc-300">
                  No cubren deuda ni bajan stock hasta confirmar la recepción física o ECHEQ.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {whatsappReclamoUrl && (
                  <a
                    href={whatsappReclamoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-white dark:bg-[#141417] text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-500/30 hover:bg-emerald-50 dark:hover:bg-emerald-500/10 transition-colors"
                  >
                    <MessageCircle className="w-3.5 h-3.5" />
                    Reclamar por WhatsApp
                  </a>
                )}
                {props.onConfirmarTodosRecibidos && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => {
                      if (resumenPedido.cantidadPorRecibir === 1) {
                        void props.onConfirmarTodosRecibidos?.();
                      } else {
                        setConfirmRecibidosOpen(true);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors disabled:opacity-40"
                  >
                    <PackageCheck className="w-3.5 h-3.5" />
                    Confirmar todos recibidos ({resumenPedido.cantidadPorRecibir})
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Botón rápido de acreditación masiva cuando hay cheques al cobro */}
      {props.mode === 'pedido' && props.onAcreditarVencidos && resumenPedido && resumenPedido.cantidadAlCobro > 0 && (
        <div className="rounded-xl border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50/70 dark:bg-emerald-500/10 px-3.5 py-2.5">
          {confirmVencidosOpen ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-medium text-emerald-900 dark:text-emerald-200">
                ¿Confirmás acreditar {resumenPedido.cantidadAlCobro}{' '}
                {resumenPedido.cantidadAlCobro === 1 ? 'cheque al cobro' : 'cheques al cobro'} por{' '}
                <strong className="tabular-nums">{formatARS(resumenPedido.montoAlCobro)}</strong>?
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={async () => {
                    if (!props.onAcreditarVencidos) return;
                    try {
                      const ok = await props.onAcreditarVencidos();
                      if (ok) setConfirmVencidosOpen(false);
                    } catch {
                      setGenError('Error de conexión al acreditar cheques.');
                    }
                  }}
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-40"
                >
                  Sí, acreditar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmVencidosOpen(false)}
                  className="px-3 py-1.5 rounded-full text-xs text-zinc-600 dark:text-zinc-300 hover:bg-white/70 dark:hover:bg-[#1B1B1F]"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-emerald-900 dark:text-emerald-200">
                Tenés <strong>{resumenPedido.cantidadAlCobro}</strong>{' '}
                {resumenPedido.cantidadAlCobro === 1 ? 'cheque al cobro' : 'cheques al cobro'} (
                <span className="tabular-nums font-medium">{formatARSCompacto(resumenPedido.montoAlCobro)}</span>)
              </span>
              <button
                type="button"
                disabled={isBusy}
                onClick={() => {
                  if (resumenPedido.cantidadAlCobro === 1) {
                    void props.onAcreditarVencidos?.();
                  } else {
                    setConfirmVencidosOpen(true);
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-40"
              >
                <Check className="w-3.5 h-3.5" />
                Acreditar vencidos ({resumenPedido.cantidadAlCobro} · {formatARSCompacto(resumenPedido.montoAlCobro)})
              </button>
            </div>
          )}
        </div>
      )}

      {/* Lista de cheques */}
      {totalLista > 0 && (
        <div className="space-y-2">
          {props.mode === 'pedido'
            ? chequesPedidoOrdenados.map((cheque) => {
                const dias = cheque.fechaAcreditacion ? diffDaysISO(cheque.fechaAcreditacion, hoy) : null;
                const estaEditando = editandoKey === cheque.id;
                const estaRechazando = rechazandoId === cheque.id;
                const estaConfirmandoDelete = confirmandoEliminarIdx === cheque.id;

                return (
                  <div
                    key={cheque.id}
                    className={`rounded-xl border px-3.5 py-2.5 text-xs transition-colors ${
                      cheque.estado === 'RECHAZADO'
                        ? 'border-red-200/80 dark:border-red-500/25 bg-red-50/40 dark:bg-red-500/5'
                        : cheque.estado === 'POR_RECIBIR'
                          ? 'border-amber-200/80 dark:border-amber-500/30 bg-amber-50/35 dark:bg-amber-500/5'
                          : cheque.estado === 'ACREDITADO'
                            ? 'border-emerald-200/70 dark:border-emerald-500/20 bg-white dark:bg-[#141417]'
                            : 'border-zinc-200/80 dark:border-[#26262B] bg-white dark:bg-[#141417]'
                    }`}
                  >
                    {estaEditando ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Monto
                            </label>
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              disabled={cheque.estado === 'ACREDITADO'}
                              onWheel={blurOnWheel}
                              value={editMonto}
                              onChange={(e) => setEditMonto(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums disabled:opacity-50"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Formato
                            </label>
                            <div className="grid grid-cols-2 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] p-0.5 border border-zinc-200 dark:border-[#26262B]">
                              {(['FISICO', 'ECHEQ'] as const).map((t) => (
                                <button
                                  key={t}
                                  type="button"
                                  onClick={() => setEditTipo(t)}
                                  className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                                    editTipo === t
                                      ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                      : 'text-zinc-500 dark:text-zinc-400'
                                  }`}
                                >
                                  {t === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                                </button>
                              ))}
                            </div>
                          </div>
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              N.º cheque
                            </label>
                            <input
                              type="text"
                              value={editNumero}
                              onChange={(e) => setEditNumero(e.target.value)}
                              placeholder="Ej: 45891234"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                            />
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Banco
                            </label>
                            <input
                              type="text"
                              list={datalistId}
                              value={editBanco}
                              onChange={(e) => setEditBanco(e.target.value)}
                              placeholder="Banco"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Emisor / tercero
                            </label>
                            <input
                              type="text"
                              value={editEmisor}
                              onChange={(e) => setEditEmisor(e.target.value)}
                              placeholder="Titular"
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Recepción
                            </label>
                            <input
                              type="date"
                              value={editFechaRec}
                              onChange={(e) => setEditFechaRec(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-0.5">
                              Acreditación
                            </label>
                            <input
                              type="date"
                              value={editFechaAcred}
                              onChange={(e) => setEditFechaAcred(e.target.value)}
                              className="w-full px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <input
                            type="text"
                            value={editObs}
                            onChange={(e) => setEditObs(e.target.value)}
                            placeholder="Notas (opcional)"
                            className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => void guardarEdicionPedido(cheque)}
                              className="px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 disabled:opacity-40"
                            >
                              Guardar
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditandoKey(null)}
                              className="px-2.5 py-1.5 rounded-full text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                            >
                              Cancelar
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 space-y-0.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`text-sm font-semibold tabular-nums ${
                                  cheque.estado === 'RECHAZADO'
                                    ? 'line-through text-zinc-400 dark:text-zinc-500'
                                    : 'text-[#111111] dark:text-[#F4F4F5]'
                                }`}
                              >
                                {formatARS(cheque.monto)}
                              </span>
                              <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 text-zinc-600 dark:bg-[#242429] dark:text-zinc-300">
                                {cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                              </span>
                              {cheque.origenCarga === 'TIENDA_CLIENTE' && (
                                <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-pink-50 text-pink-700 dark:bg-[#F4B6CE]/15 dark:text-[#F4B6CE]">
                                  Web
                                </span>
                              )}
                              {cheque.numeroCheque && (
                                <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                                  #{cheque.numeroCheque}
                                </span>
                              )}
                              {cheque.banco && (
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                  · {cheque.banco}
                                </span>
                              )}
                              {cheque.emisor && (
                                <span className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate max-w-[160px]">
                                  · {cheque.emisor}
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-zinc-500 dark:text-zinc-400">
                              <span>Vence {formatShortDate(cheque.fechaAcreditacion)}</span>
                              {cheque.estado === 'POR_RECIBIR' && (
                                <>
                                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                                    Por recibir
                                  </span>
                                  {cheque.createdAt &&
                                    mountNowMs - Date.parse(cheque.createdAt) >= 48 * 3600 * 1000 && (
                                      <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300">
                                        Demorado &gt;48h
                                      </span>
                                    )}
                                </>
                              )}
                              {cheque.estado === 'PENDIENTE' && dias !== null && (
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-medium ${
                                    dias < 0
                                      ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                                      : dias === 0
                                        ? 'bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300'
                                        : dias <= 5
                                          ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300'
                                          : 'bg-zinc-100 text-zinc-600 dark:bg-[#242429] dark:text-zinc-300'
                                  }`}
                                >
                                  {dias < 0
                                    ? `Al cobro hace ${Math.abs(dias)}d`
                                    : dias === 0
                                      ? 'Al cobro hoy'
                                      : `En ${dias} ${dias === 1 ? 'día' : 'días'}`}
                                </span>
                              )}
                              {cheque.estado === 'ACREDITADO' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300">
                                  Acreditado
                                  {cheque.acreditadoAt
                                    ? ` · ${formatShortDate(cheque.acreditadoAt.slice(0, 10))}`
                                    : ''}
                                </span>
                              )}
                              {cheque.estado === 'RECHAZADO' && (
                                <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-red-100 text-red-800 dark:bg-red-500/20 dark:text-red-300">
                                  Rechazado{cheque.motivoRechazo ? `: ${cheque.motivoRechazo}` : ''}
                                </span>
                              )}
                              {cheque.observaciones && (
                                <span className="text-zinc-400 dark:text-zinc-500 truncate max-w-[200px]">
                                  · {cheque.observaciones}
                                </span>
                              )}
                            </div>
                          </div>

                          <div className="flex flex-wrap items-center gap-1 shrink-0">
                            {cheque.tieneComprobante && (
                              <button
                                type="button"
                                onClick={() => setVisorCheque(cheque)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-800 dark:bg-[#242429] dark:hover:bg-[#2E2E35] dark:text-zinc-200 transition-colors"
                                title="Ver comprobante adjunto"
                              >
                                <Eye className="w-3 h-3" />
                                Ver comprobante
                              </button>
                            )}
                            {props.onActualizarEstadoCheque && cheque.estado === 'POR_RECIBIR' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void props.onActualizarEstadoCheque?.(cheque.id, 'CONFIRMAR_RECIBIDO')
                                  }
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors disabled:opacity-40"
                                >
                                  <PackageCheck className="w-3 h-3" />
                                  Confirmar recibido
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setRechazandoId(estaRechazando ? null : cheque.id);
                                    setMotivoRechazo('');
                                  }}
                                  className="px-2 py-1 rounded-full text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-500/15 dark:hover:text-red-300 transition-colors"
                                  title="Marcar como rechazado"
                                >
                                  Rechazar
                                </button>
                              </>
                            )}
                            {props.onActualizarEstadoCheque && cheque.estado === 'PENDIENTE' && (
                              <>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => void props.onActualizarEstadoCheque?.(cheque.id, 'ACREDITAR')}
                                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-40"
                                >
                                  Acreditar
                                </button>
                                <button
                                  type="button"
                                  disabled={isBusy}
                                  onClick={() => {
                                    setRechazandoId(estaRechazando ? null : cheque.id);
                                    setMotivoRechazo('');
                                  }}
                                  className="px-2 py-1 rounded-full text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-500/15 dark:hover:text-red-300 transition-colors"
                                  title="Marcar como rechazado"
                                >
                                  Rechazar
                                </button>
                              </>
                            )}
                            {props.onActualizarEstadoCheque &&
                              (cheque.estado === 'ACREDITADO' || cheque.estado === 'RECHAZADO') && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  void props.onActualizarEstadoCheque?.(cheque.id, 'REVERTIR_PENDIENTE')
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-medium text-zinc-600 dark:text-zinc-300 border border-zinc-200 dark:border-[#26262B] hover:bg-zinc-50 dark:hover:bg-[#1B1B1F] transition-colors disabled:opacity-40"
                              >
                                <RotateCcw className="w-3 h-3" />
                                {cheque.estado === 'RECHAZADO' ? 'Reactivar' : 'Revertir'}
                              </button>
                            )}
                            {props.onEditarCheque && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => iniciarEdicionCheque(cheque.id, cheque)}
                              className="p-1.5 rounded-full text-zinc-400 hover:text-[#111111] dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#1B1B1F]"
                              title="Editar datos del cheque"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            )}
                            {props.onEliminarCheque && cheque.estado !== 'ACREDITADO' && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() =>
                                  setConfirmandoEliminarIdx(estaConfirmandoDelete ? null : cheque.id)
                                }
                                className="p-1.5 rounded-full text-zinc-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-500/10"
                                title="Eliminar cheque"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>

                        {estaRechazando && (
                          <div className="pt-2 border-t border-zinc-200/70 dark:border-[#26262B] flex flex-wrap items-center gap-2">
                            <input
                              type="text"
                              value={motivoRechazo}
                              onChange={(e) => setMotivoRechazo(e.target.value)}
                              placeholder="Motivo del rechazo (ej: Sin fondos / Firma)"
                              className="flex-1 min-w-[180px] px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-red-200 dark:border-red-500/30 text-xs focus:outline-none"
                            />
                            <button
                              type="button"
                              disabled={isBusy || !motivoRechazo.trim()}
                              onClick={async () => {
                                try {
                                  if (!props.onActualizarEstadoCheque) return;
                                  const ok = await props.onActualizarEstadoCheque(
                                    cheque.id,
                                    'RECHAZAR',
                                    motivoRechazo.trim()
                                  );
                                  if (ok) {
                                    setRechazandoId(null);
                                    setMotivoRechazo('');
                                  }
                                } catch {
                                  setGenError('Error de conexión al rechazar el cheque.');
                                }
                              }}
                              className="px-3 py-1.5 rounded-full text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-40"
                            >
                              Confirmar rechazo
                            </button>
                            <button
                              type="button"
                              onClick={() => setRechazandoId(null)}
                              className="px-2 py-1.5 text-xs text-zinc-500"
                            >
                              Cancelar
                            </button>
                          </div>
                        )}

                        {estaConfirmandoDelete && (
                          <div className="pt-2 border-t border-zinc-200/70 dark:border-[#26262B] flex items-center justify-between gap-2 text-xs">
                            <span className="text-red-700 dark:text-red-300">
                              ¿Eliminar este cheque de {formatARS(cheque.monto)}?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={async () => {
                                  try {
                                    if (!props.onEliminarCheque) return;
                                    const ok = await props.onEliminarCheque(cheque.id);
                                    if (ok) setConfirmandoEliminarIdx(null);
                                  } catch {
                                    setGenError('Error de conexión al eliminar el cheque.');
                                  }
                                }}
                                className="px-3 py-1 rounded-full text-xs font-medium bg-red-600 text-white hover:bg-red-700 disabled:opacity-40"
                              >
                                Sí, eliminar
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmandoEliminarIdx(null)}
                                className="px-2 py-1 text-xs text-zinc-500"
                              >
                                Cancelar
                              </button>
                            </div>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            : props.cheques.map((cheque, idx) => {
                const key = `draft-${idx}`;
                const estaEditando = editandoKey === key;
                const dias = cheque.fechaAcreditacion ? diffDaysISO(cheque.fechaAcreditacion, hoy) : null;

                return (
                  <div
                    key={key}
                    className="rounded-xl border border-zinc-200/80 dark:border-[#26262B] bg-white dark:bg-[#141417] px-3.5 py-2.5 text-xs"
                  >
                    {estaEditando ? (
                      <div className="space-y-2.5">
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            onWheel={blurOnWheel}
                            value={editMonto}
                            onChange={(e) => setEditMonto(e.target.value)}
                            placeholder="Monto"
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums"
                          />
                          <div className="grid grid-cols-2 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] p-0.5 border border-zinc-200 dark:border-[#26262B]">
                            {(['FISICO', 'ECHEQ'] as const).map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => setEditTipo(t)}
                                className={`py-1 rounded-md text-[11px] font-medium ${
                                  editTipo === t
                                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                                    : 'text-zinc-500 dark:text-zinc-400'
                                }`}
                              >
                                {t === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                              </button>
                            ))}
                          </div>
                          <input
                            type="text"
                            value={editNumero}
                            onChange={(e) => setEditNumero(e.target.value)}
                            placeholder="N.º cheque"
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2">
                          <input
                            type="text"
                            list={datalistId}
                            value={editBanco}
                            onChange={(e) => setEditBanco(e.target.value)}
                            placeholder="Banco"
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                          <input
                            type="text"
                            value={editEmisor}
                            onChange={(e) => setEditEmisor(e.target.value)}
                            placeholder="Emisor"
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                          <input
                            type="date"
                            value={editFechaRec}
                            onChange={(e) => setEditFechaRec(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                          <input
                            type="date"
                            value={editFechaAcred}
                            onChange={(e) => setEditFechaAcred(e.target.value)}
                            className="px-2.5 py-1.5 rounded-lg bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] text-xs"
                          />
                        </div>
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => guardarEdicionBorrador(idx)}
                            className="px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950"
                          >
                            Aplicar
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditandoKey(null)}
                            className="px-2.5 py-1.5 text-xs text-zinc-500"
                          >
                            Cancelar
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="font-semibold text-sm tabular-nums text-[#111111] dark:text-[#F4F4F5]">
                              {formatARS(cheque.monto)}
                            </span>
                            <span className="px-1.5 py-0.5 rounded-md text-[10px] font-medium bg-zinc-100 text-zinc-600 dark:bg-[#242429] dark:text-zinc-300">
                              {cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                            </span>
                            {cheque.numeroCheque && (
                              <span className="text-[11px] font-medium text-zinc-700 dark:text-zinc-300 tabular-nums">
                                #{cheque.numeroCheque}
                              </span>
                            )}
                            {cheque.banco && (
                              <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                                · {cheque.banco}
                              </span>
                            )}
                          </div>
                          <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                            Acredita {formatShortDate(cheque.fechaAcreditacion)}
                            {dias !== null && dias >= 0 ? ` · en ${dias}d` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => iniciarEdicionCheque(key, cheque)}
                            className="p-1.5 rounded-full text-zinc-400 hover:text-[#111111] dark:hover:text-white"
                            title="Editar cheque"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              props.onChangeCheques(props.cheques.filter((_, i) => i !== idx))
                            }
                            className="p-1.5 rounded-full text-zinc-400 hover:text-red-600"
                            title="Quitar cheque"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
        </div>
      )}

      {/* Botonera de alta: 1 cheque o varios cheques */}
      {props.embeddedMode ? (
        <SegmentedControl<'uno' | 'varios'>
          ariaLabel="Modo de carga de cheques"
          value={panelAbierto === 'varios' ? 'varios' : 'uno'}
          onChange={(modo) => {
            if (modo === 'uno' && panelAbierto !== 'uno') {
              abrirPanelUno();
            } else if (modo === 'varios' && panelAbierto !== 'varios') {
              abrirPanelVarios();
            }
          }}
          fullWidth
          options={[
            { value: 'uno', label: '1 cheque' },
            { value: 'varios', label: 'Cargar varios cheques' }
          ]}
        />
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={abrirPanelUno}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              panelAbierto === 'uno'
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                : 'bg-white text-[#111111] border-zinc-200 hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:text-[#F4F4F5] dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
            }`}
          >
            {panelAbierto === 'uno' ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            Agregar 1 cheque
          </button>

          <button
            type="button"
            onClick={abrirPanelVarios}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium border transition-colors ${
              panelAbierto === 'varios'
                ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                : 'bg-white text-[#111111] border-zinc-200 hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:text-[#F4F4F5] dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
            }`}
          >
            {panelAbierto === 'varios' ? <X className="w-3.5 h-3.5" /> : <Layers className="w-3.5 h-3.5" />}
            Cargar varios cheques
          </button>
        </div>
      )}

      {/* Flujo A: "+ Agregar 1 cheque" */}
      {panelAbierto === 'uno' && (
        <form
          onSubmit={handleConfirmarUno}
          className="rounded-2xl border border-zinc-200/90 dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#1B1B1F] p-3.5 space-y-3 text-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-[#111111] dark:text-[#F4F4F5]">Nuevo cheque</span>
            {sinCubrir > 0 && (
              <button
                type="button"
                onClick={() => {
                  setOneMonto(String(sinCubrir));
                  setOneError('');
                }}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35] text-zinc-700 dark:text-zinc-300 hover:bg-zinc-50 tabular-nums"
              >
                Resto exacto ({formatARSCompacto(sinCubrir)})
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
                step="0.01"
                min="0"
                onWheel={blurOnWheel}
                value={oneMonto}
                onChange={(e) => {
                  setOneMonto(e.target.value);
                  setOneError('');
                }}
                placeholder="0.00"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums focus:outline-none focus:ring-2 focus:ring-zinc-900/10"
              />
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Formato
              </label>
              <div className="grid grid-cols-2 rounded-lg bg-white dark:bg-[#141417] p-0.5 border border-zinc-200 dark:border-[#26262B]">
                {(['FISICO', 'ECHEQ'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => setOneTipo(t)}
                    className={`py-1 rounded-md text-[11px] font-medium transition-colors ${
                      oneTipo === t
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {t === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                N.º cheque
              </label>
              <input
                type="text"
                value={oneNumero}
                onChange={(e) => setOneNumero(e.target.value)}
                placeholder="Ej: 45891234"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Banco
              </label>
              <input
                type="text"
                list={datalistId}
                value={oneBanco}
                onChange={(e) => setOneBanco(e.target.value)}
                placeholder="Santander, Galicia, Macro..."
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Emisor / Librador (propio o tercero)
              </label>
              <input
                type="text"
                value={oneEmisor}
                onChange={(e) => setOneEmisor(e.target.value)}
                placeholder="Nombre del firmante o razón social"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Fecha recepción
              </label>
              <input
                type="date"
                value={oneFechaRec}
                onChange={(e) => setOneFechaRec(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <div className="flex items-center justify-between gap-1 mb-1">
                <label className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Fecha acreditación
                </label>
                <div className="flex items-center gap-1">
                  {[30, 60, 90].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setOneFechaAcred(addDaysISO(oneFechaRec || hoy, d))}
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35] text-[10px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50"
                    >
                      +{d}d
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="date"
                value={oneFechaAcred}
                onChange={(e) => setOneFechaAcred(e.target.value)}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
          </div>

          <input
            type="text"
            value={oneObs}
            onChange={(e) => setOneObs(e.target.value)}
            placeholder="Observaciones (opcional)"
            className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
          />

          {oneError && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 font-medium">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {oneError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                if (props.embeddedMode && props.onCancelEmbedded) {
                  props.onCancelEmbedded();
                } else {
                  setPanelAbierto('ninguno');
                }
              }}
              className="px-3 py-1.5 rounded-full text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={isBusy}
              className="px-4 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 transition-colors disabled:opacity-40"
            >
              {props.mode === 'pedido' ? 'Guardar cheque' : 'Sumar cheque'}
            </button>
          </div>
        </form>
      )}

      {/* Flujo B: "+ Cargar varios cheques" (generador en 1 clic con previsualización editable) */}
      {panelAbierto === 'varios' && (
        <div className="rounded-2xl border border-zinc-200/90 dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#1B1B1F] p-3.5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-medium text-[#111111] dark:text-[#F4F4F5]">
              Generador rápido de cheques
            </span>
            <div className="inline-flex rounded-full bg-white dark:bg-[#141417] p-0.5 border border-zinc-200 dark:border-[#26262B]">
              <button
                type="button"
                onClick={() => {
                  setGenModo('dividir_saldo');
                  setPreviewCheques(null);
                  setGenError('');
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  genModo === 'dividir_saldo'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                Dividir saldo en N cheques
              </button>
              <button
                type="button"
                onClick={() => {
                  setGenModo('mismo_monto');
                  setPreviewCheques(null);
                  setGenError('');
                }}
                className={`px-3 py-1 rounded-full text-[11px] font-medium transition-colors ${
                  genModo === 'mismo_monto'
                    ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                    : 'text-zinc-500 dark:text-zinc-400'
                }`}
              >
                Mismo monto
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Cantidad
                </label>
                <div className="flex items-center gap-1">
                  {[2, 3, 4, 6].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setGenCantidad(String(n));
                        setPreviewCheques(null);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        genCantidad === String(n)
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-[#141417] border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min="1"
                max="60"
                step="1"
                onWheel={blurOnWheel}
                value={genCantidad}
                onChange={(e) => {
                  setGenCantidad(e.target.value);
                  setPreviewCheques(null);
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums focus:outline-none"
              />
            </div>

            {genModo === 'dividir_saldo' ? (
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Total a repartir ($)
                  </label>
                  {sinCubrir > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setGenMontoTotal(String(sinCubrir));
                        setPreviewCheques(null);
                      }}
                      className="text-[10px] text-zinc-600 dark:text-zinc-300 underline"
                    >
                      Resto
                    </button>
                  )}
                </div>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  onWheel={blurOnWheel}
                  value={genMontoTotal}
                  onChange={(e) => {
                    setGenMontoTotal(e.target.value);
                    setPreviewCheques(null);
                    setGenError('');
                  }}
                  placeholder="0.00"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums focus:outline-none"
                />
              </div>
            ) : (
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Monto por cheque ($)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  onWheel={blurOnWheel}
                  value={genMontoPorCheque}
                  onChange={(e) => {
                    setGenMontoPorCheque(e.target.value);
                    setPreviewCheques(null);
                    setGenError('');
                  }}
                  placeholder="Ej: 30000"
                  className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Formato
              </label>
              <div className="grid grid-cols-2 rounded-lg bg-white dark:bg-[#141417] p-0.5 border border-zinc-200 dark:border-[#26262B]">
                {(['FISICO', 'ECHEQ'] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    onClick={() => {
                      setGenTipo(t);
                      setPreviewCheques(null);
                    }}
                    className={`py-1 rounded-md text-[11px] font-medium ${
                      genTipo === t
                        ? 'bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950'
                        : 'text-zinc-500 dark:text-zinc-400'
                    }`}
                  >
                    {t === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {genModo === 'mismo_monto' && sinCubrir > 0 && (
            <label className="flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={genAjustarUltimo}
                onChange={(e) => {
                  setGenAjustarUltimo(e.target.checked);
                  setPreviewCheques(null);
                }}
                className="rounded border-zinc-300 text-zinc-900 focus:ring-0"
              />
              Ajustar último cheque al saldo restante ({formatARSCompacto(sinCubrir)})
            </label>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                N.º inicial (opcional)
              </label>
              <input
                type="text"
                value={genNumeroInicial}
                onChange={(e) => {
                  setGenNumeroInicial(e.target.value);
                  setPreviewCheques(null);
                }}
                placeholder="Ej: 1001"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Banco
              </label>
              <input
                type="text"
                list={datalistId}
                value={genBanco}
                onChange={(e) => {
                  setGenBanco(e.target.value);
                  setPreviewCheques(null);
                }}
                placeholder="Galicia, Santander..."
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Emisor
              </label>
              <input
                type="text"
                value={genEmisor}
                onChange={(e) => {
                  setGenEmisor(e.target.value);
                  setPreviewCheques(null);
                }}
                placeholder="Opcional"
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Recepción
              </label>
              <input
                type="date"
                value={genFechaRecep}
                onChange={(e) => {
                  setGenFechaRecep(e.target.value);
                  setPreviewCheques(null);
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  1er vencimiento
                </label>
                <div className="flex items-center gap-1">
                  {[0, 30, 60].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setGenPrimeraFecha(addDaysISO(genFechaRecep || hoy, d));
                        setPreviewCheques(null);
                      }}
                      className="px-1.5 py-0.5 rounded bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35] text-[10px] text-zinc-600 dark:text-zinc-300"
                    >
                      {d === 0 ? 'Hoy' : `+${d}d`}
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="date"
                value={genPrimeraFecha}
                onChange={(e) => {
                  setGenPrimeraFecha(e.target.value);
                  setPreviewCheques(null);
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
              />
            </div>
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Cada (días)
                </label>
                <div className="flex items-center gap-1">
                  {[7, 15, 30].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => {
                        setGenIntervalo(String(d));
                        setPreviewCheques(null);
                      }}
                      className={`px-1.5 py-0.5 rounded text-[10px] border ${
                        genIntervalo === String(d)
                          ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                          : 'bg-white dark:bg-[#141417] border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300'
                      }`}
                    >
                      {d}d
                    </button>
                  ))}
                </div>
              </div>
              <input
                type="number"
                min="0"
                max="365"
                step="1"
                onWheel={blurOnWheel}
                value={genIntervalo}
                onChange={(e) => {
                  setGenIntervalo(e.target.value);
                  setPreviewCheques(null);
                }}
                className="w-full px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs tabular-nums focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <input
              type="text"
              value={genObs}
              onChange={(e) => {
                setGenObs(e.target.value);
                setPreviewCheques(null);
              }}
              placeholder="Nota común para los cheques (opcional)"
              className="flex-1 px-3 py-1.5 rounded-lg bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#26262B] text-xs focus:outline-none"
            />
            <button
              type="button"
              onClick={construirPrevisualizacionLote}
              className="px-3.5 py-1.5 rounded-full text-xs font-medium bg-white text-[#111111] border border-zinc-300 hover:bg-zinc-50 dark:bg-[#141417] dark:text-[#F4F4F5] dark:border-[#3A3A44] shrink-0"
            >
              Previsualizar
            </button>
          </div>

          {genError && (
            <p className="flex items-center gap-1.5 text-xs text-red-600 dark:text-red-400 font-medium">
              <XCircle className="w-3.5 h-3.5 shrink-0" />
              {genError}
            </p>
          )}

          {previewCheques && previewCheques.length > 0 && (
            <div className="rounded-xl border border-zinc-200 dark:border-[#26262B] bg-white dark:bg-[#141417] p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-medium text-[11px] text-zinc-600 dark:text-zinc-300">
                  Vista previa editable ({previewCheques.length} cheques ·{' '}
                  <strong className="tabular-nums text-[#111111] dark:text-[#F4F4F5]">
                    {formatARS(fromCents(sumaPreviewCents))}
                  </strong>
                  )
                </span>
                {excesoPreviewCents > 0 && (
                  <span className="text-[11px] font-medium text-red-600 dark:text-red-400">
                    Supera saldo por {formatARS(fromCents(excesoPreviewCents))}
                  </span>
                )}
              </div>

              <div className="max-h-52 overflow-y-auto space-y-1.5 pr-1">
                {previewCheques.map((item, idx) => (
                  <div key={idx} className="grid grid-cols-12 gap-1.5 items-center text-[11px]">
                    <span className="col-span-1 text-zinc-400 tabular-nums">#{idx + 1}</span>
                    <input
                      type="text"
                      value={item.numeroCheque}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPreviewCheques((prev) =>
                          prev
                            ? prev.map((row, rIdx) =>
                                rIdx === idx ? { ...row, numeroCheque: val } : row
                              )
                            : null
                        );
                      }}
                      placeholder="N.º cheque"
                      className="col-span-3 px-2 py-1 rounded bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B]"
                    />
                    <input
                      type="date"
                      value={item.fechaAcreditacion}
                      onChange={(e) => {
                        const val = e.target.value;
                        setPreviewCheques((prev) =>
                          prev
                            ? prev.map((row, rIdx) =>
                                rIdx === idx ? { ...row, fechaAcreditacion: val } : row
                              )
                            : null
                        );
                      }}
                      className="col-span-4 px-2 py-1 rounded bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B]"
                    />
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      onWheel={blurOnWheel}
                      value={item.monto}
                      onChange={(e) => {
                        const nextMonto = parseMontoPositivo(e.target.value);
                        setPreviewCheques((prev) =>
                          prev
                            ? prev.map((row, rIdx) =>
                                rIdx === idx ? { ...row, monto: nextMonto } : row
                              )
                            : null
                        );
                      }}
                      className="col-span-4 px-2 py-1 rounded bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200 dark:border-[#26262B] tabular-nums text-right"
                    />
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-zinc-100 dark:border-[#26262B]">
                <button
                  type="button"
                  onClick={() => setPreviewCheques(null)}
                  className="px-3 py-1.5 rounded-full text-xs text-zinc-500"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={isBusy || excesoPreviewCents > 0}
                  onClick={() => void handleConfirmarLote()}
                  className="px-4 py-1.5 rounded-full text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 transition-colors disabled:opacity-40"
                >
                  Confirmar carga ({previewCheques.length} · {formatARSCompacto(fromCents(sumaPreviewCents))})
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {visorCheque && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[1px] flex items-center justify-center p-4"
          onClick={() => setVisorCheque(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Comprobante de cheque"
            className="w-full max-w-3xl rounded-2xl bg-white dark:bg-[#141417] border border-zinc-200 dark:border-[#2E2E35] shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3 border-b border-zinc-200 dark:border-[#26262B] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4 className="text-sm font-semibold text-[#111111] dark:text-[#F4F4F5] truncate">
                  Comprobante · {visorCheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque físico'}{' '}
                  {visorCheque.numeroCheque ? `#${visorCheque.numeroCheque}` : ''} ·{' '}
                  {formatARS(visorCheque.monto)}
                </h4>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  {visorCheque.banco || 'Sin banco especificado'} · Vence{' '}
                  {formatShortDate(visorCheque.fechaAcreditacion)}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <a
                  href={`/api/cheques/${encodeURIComponent(visorCheque.id)}/comprobante`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-100 hover:bg-zinc-200 text-zinc-800 dark:bg-[#242429] dark:hover:bg-[#2E2E35] dark:text-zinc-100 transition-colors"
                >
                  Abrir / Descargar
                </a>
                <button
                  type="button"
                  onClick={() => setVisorCheque(null)}
                  className="p-1.5 rounded-full text-zinc-500 hover:text-zinc-900 dark:hover:text-white hover:bg-zinc-100 dark:hover:bg-[#242429]"
                  aria-label="Cerrar visor"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <div className="p-3 bg-zinc-50 dark:bg-[#0B0B0D]">
              <iframe
                src={`/api/cheques/${encodeURIComponent(visorCheque.id)}/comprobante`}
                title={`Comprobante cheque ${visorCheque.numeroCheque || visorCheque.id}`}
                className="w-full h-[70vh] rounded-xl bg-white dark:bg-[#141417] border border-zinc-200/80 dark:border-[#26262B]"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
