'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileText,
  Paperclip,
  Plus,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import {
  CUENTAS_DESTINO_PAGO,
  MEDIOS_PAGO_LEDGER_LABELS,
  formatARS,
  formatARSCompacto,
  formatShortDate,
  fromCents,
  ordenarPagosPedido,
  resumirChequesPedido,
  resumirCoberturaPedido,
  toCents
} from '@/lib/finanzas';
import { getTodayARISO } from '@/lib/tiempo-ar';
import type {
  ChequeInput,
  CuentaDestinoPago,
  MedioPagoLedger,
  PagoPedido,
  PagoPedidoInput,
  Pedido
} from '@/lib/types';
import { ChequesEditor } from './cheques-editor';

const MEDIOS_OPCIONES: ReadonlyArray<MedioPagoLedger> = [
  'TRANSFERENCIA',
  'EFECTIVO',
  'QR_MODO',
  'TARJETA',
  'RETENCION_NC'
];

interface PagosLedgerPanelProps {
  pedido: Pedido;
  esAdmin: boolean;
  busyActionKey: string | null;
  onRegistrarPago: (pedido: Pedido, pago: PagoPedidoInput, archivo?: File | null) => Promise<boolean>;
  onAnularPago: (pedido: Pedido, pagoId: string, motivo: string) => Promise<boolean>;
  onSubirComprobantePago: (pedidoId: string, pagoId: string, archivo: File) => Promise<boolean>;
  onConfirmarAcreditacionLegacy: (pedido: Pedido) => Promise<void>;
  onAgregarCheques: (cheques: ChequeInput[]) => Promise<boolean>;
  onActualizarEstadoCheque: (
    chequeId: string,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
    motivoRechazo?: string
  ) => Promise<boolean>;
  onAcreditarVencidos: () => Promise<boolean>;
  onConfirmarTodosRecibidos: () => Promise<boolean>;
  onEditarCheque: (chequeId: string, campos: Partial<ChequeInput>) => Promise<boolean>;
  onEliminarCheque: (chequeId: string) => Promise<boolean>;
  chequesContainerRef?: React.RefObject<HTMLDivElement | null>;
}

const cuentaDefaultParaMedio = (medio: MedioPagoLedger): CuentaDestinoPago =>
  medio === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander';

const labelOrigenPago = (origen: PagoPedido['origenCarga']): string | null => {
  if (origen === 'TIENDA_WEB') return 'Tienda Web';
  if (origen === 'MIGRACION') return 'Saldo previo';
  return null;
};

export function PagosLedgerPanel({
  pedido,
  esAdmin,
  busyActionKey,
  onRegistrarPago,
  onAnularPago,
  onSubirComprobantePago,
  onConfirmarAcreditacionLegacy,
  onAgregarCheques,
  onActualizarEstadoCheque,
  onAcreditarVencidos,
  onConfirmarTodosRecibidos,
  onEditarCheque,
  onEliminarCheque,
  chequesContainerRef
}: PagosLedgerPanelProps): React.JSX.Element {
  const cobertura = useMemo(() => resumirCoberturaPedido(pedido), [pedido]);
  const pagosOrdenados = useMemo(
    () => ordenarPagosPedido(pedido.pagos ?? []),
    [pedido.pagos]
  );
  const cobradoLedgerCents = useMemo(
    () =>
      (pedido.pagos ?? []).reduce(
        (acc, pg) => (pg.estado === 'ACREDITADO' ? acc + Math.max(0, toCents(pg.monto)) : acc),
        0
      ),
    [pedido.pagos]
  );
  const saldoAFavor = useMemo(
    () => fromCents(Math.max(0, cobradoLedgerCents - toCents(pedido.totalFacturado))),
    [cobradoLedgerCents, pedido.totalFacturado]
  );
  const tieneChequesList = Array.isArray(pedido.cheques) && pedido.cheques.length > 0;
  const resCh = useMemo(
    () => (tieneChequesList ? resumirChequesPedido(pedido.cheques!) : null),
    [tieneChequesList, pedido.cheques]
  );
  const directoActual = pedido.montoAbonadoDirecto ?? pedido.montoAbonado;

  const [mostrarForm, setMostrarForm] = useState<boolean>(false);
  const [montoStr, setMontoStr] = useState<string>('');
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayARISO());
  const [medio, setMedio] = useState<MedioPagoLedger>('TRANSFERENCIA');
  const [cuentaDestino, setCuentaDestino] = useState<CuentaDestinoPago>('Santander');
  const [referencia, setReferencia] = useState<string>('');
  const [observaciones, setObservaciones] = useState<string>('');
  const [archivoNuevo, setArchivoNuevo] = useState<File | null>(null);
  const [errorForm, setErrorForm] = useState<string>('');
  const reqIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );
  const formFileInputRef = useRef<HTMLInputElement | null>(null);

  // Estado inline 2 pasos para anular movimiento (cero window.confirm/prompt)
  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState<string>('');
  const [errorAnulacion, setErrorAnulacion] = useState<string>('');

  // Adjuntar comprobante a un movimiento existente
  const [subiendoPagoId, setSubiendoPagoId] = useState<string | null>(null);
  const rowFileInputRef = useRef<HTMLInputElement | null>(null);
  const targetUploadPagoIdRef = useRef<string | null>(null);

  // Visor interno seguro de comprobante
  const [visorPago, setVisorPago] = useState<PagoPedido | null>(null);
  const visorTitleId = useId();

  useEffect(() => {
    setMostrarForm(false);
    setAnulandoId(null);
    setMotivoAnulacion('');
    setErrorAnulacion('');
    setErrorForm('');
    setArchivoNuevo(null);
    setVisorPago(null);
  }, [pedido.id]);

  useEffect(() => {
    if (!visorPago) return;
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setVisorPago(null);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visorPago]);

  const busyPagoRegister = busyActionKey === `pago:reg:${pedido.id}`;
  const busyPagoAnular = anulandoId ? busyActionKey === `pago:anul:${anulandoId}` : false;
  const busyLegacyAcred = busyActionKey === `acreditar:${pedido.id}`;

  const resetForm = (): void => {
    setMontoStr(
      pedido.deudaSinRespaldo > 0.005
        ? String(pedido.deudaSinRespaldo)
        : pedido.saldoPendiente > 0.005
          ? String(pedido.saldoPendiente)
          : ''
    );
    setFechaPago(getTodayARISO());
    setMedio('TRANSFERENCIA');
    setCuentaDestino('Santander');
    setReferencia('');
    setObservaciones('');
    setArchivoNuevo(null);
    setErrorForm('');
    reqIdRef.current =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;
    if (formFileInputRef.current) formFileInputRef.current.value = '';
  };

  const abrirFormularioPago = (): void => {
    resetForm();
    setMostrarForm(true);
  };

  const handleSeleccionarMedio = (nextMedio: MedioPagoLedger): void => {
    setMedio(nextMedio);
    setCuentaDestino(cuentaDefaultParaMedio(nextMedio));
  };

  const handleGuardarPago = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    setErrorForm('');
    const montoNum = fromCents(toCents(parseFloat(montoStr.replace(',', '.')) || 0));
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorForm('Ingresá un monto mayor a $0.');
      return;
    }
    if (toCents(montoNum) > toCents(pedido.saldoPendiente)) {
      setErrorForm(`El monto supera el saldo pendiente (${formatARS(pedido.saldoPendiente)}).`);
      return;
    }

    const ok = await onRegistrarPago(
      pedido,
      {
        clientRequestId: reqIdRef.current,
        fechaPago: fechaPago || getTodayARISO(),
        monto: montoNum,
        medio,
        cuentaDestino,
        referencia: referencia.trim(),
        observaciones: observaciones.trim()
      },
      archivoNuevo
    );
    if (ok) {
      setMostrarForm(false);
      resetForm();
    }
  };

  const handleConfirmarAnulacion = async (pagoId: string): Promise<void> => {
    const cleanMotivo = motivoAnulacion.trim();
    if (cleanMotivo.length < 3) {
      setErrorAnulacion('Ingresá el motivo de anulación (mínimo 3 caracteres).');
      return;
    }
    setErrorAnulacion('');
    const ok = await onAnularPago(pedido, pagoId, cleanMotivo);
    if (ok) {
      setAnulandoId(null);
      setMotivoAnulacion('');
    }
  };

  const handleTriggerAdjuntar = (pagoId: string): void => {
    targetUploadPagoIdRef.current = pagoId;
    if (rowFileInputRef.current) {
      rowFileInputRef.current.value = '';
      rowFileInputRef.current.click();
    }
  };

  const handleRowFileChange = async (e: React.ChangeEvent<HTMLInputElement>): Promise<void> => {
    const file = e.target.files?.[0];
    const targetPagoId = targetUploadPagoIdRef.current;
    e.target.value = '';
    if (!file || !targetPagoId) return;
    setSubiendoPagoId(targetPagoId);
    try {
      await onSubirComprobantePago(pedido.id, targetPagoId, file);
    } finally {
      setSubiendoPagoId(null);
      targetUploadPagoIdRef.current = null;
    }
  };

  return (
    <div className="space-y-4 text-xs">
      {/* Barra segmentada de cobertura + 3 métricas clave */}
      <div className="rounded-2xl border border-zinc-200/80 dark:border-[#26262B] bg-[#FAFAFA] dark:bg-[#1B1B1F] p-3.5 space-y-2.5">
        <div
          className="h-2 w-full rounded-full bg-zinc-200/90 dark:bg-[#2A2A32] overflow-hidden flex"
          aria-label="Cobertura financiera del pedido"
        >
          {cobertura.pctCobrado > 0 && (
            <div
              className="h-full bg-emerald-500 transition-all duration-300"
              style={{ width: `${cobertura.pctCobrado}%` }}
              title={`Cobrado: ${cobertura.pctCobrado}%`}
            />
          )}
          {cobertura.pctCheques > 0 && (
            <div
              className="h-full bg-amber-400 transition-all duration-300"
              style={{ width: `${cobertura.pctCheques}%` }}
              title={`En cheques pendientes: ${cobertura.pctCheques}%`}
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 tabular-nums">
          <div>
            <div className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
              Cobrado
            </div>
            <div className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
              {formatARS(pedido.montoAbonado)}
            </div>
          </div>
          <div>
            <div className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
              En cheques
            </div>
            <div className="text-xs font-semibold text-amber-700 dark:text-amber-400 mt-0.5">
              {formatARS(pedido.montoCheque)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10px] font-medium text-zinc-500 dark:text-zinc-400 uppercase tracking-wider">
              {saldoAFavor > 0.005 ? 'A favor' : 'Resta cubrir'}
            </div>
            <div
              className={`text-xs font-semibold mt-0.5 ${
                saldoAFavor > 0.005
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : pedido.deudaSinRespaldo > 0.005
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#111111] dark:text-[#F4F4F5]'
              }`}
            >
              {saldoAFavor > 0.005
                ? formatARS(saldoAFavor)
                : formatARS(pedido.deudaSinRespaldo)}
            </div>
          </div>
        </div>
      </div>

      {/* Acción principal de cobro */}
      {esAdmin && (
        <div className="space-y-2.5">
          {!mostrarForm ? (
            <div className="flex items-center justify-between gap-2">
              {pedido.saldoPendiente > 0.005 ? (
                <button
                  type="button"
                  onClick={abrirFormularioPago}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                  Registrar pago
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/80 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30">
                  <Check className="w-3.5 h-3.5" strokeWidth={2} />
                  Pedido saldado 100%
                </span>
              )}
              {pagosOrdenados.filter((p) => p.estado === 'ACREDITADO').length > 0 && (
                <span className="text-[11px] text-zinc-400 dark:text-zinc-500 tabular-nums">
                  {pagosOrdenados.filter((p) => p.estado === 'ACREDITADO').length} movimiento(s) activo(s)
                </span>
              )}
            </div>
          ) : (
            <form
              onSubmit={(e) => void handleGuardarPago(e)}
              className="rounded-2xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] p-4 space-y-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5]">
                  Nuevo cobro en libro mayor
                </span>
                <button
                  type="button"
                  onClick={() => setMostrarForm(false)}
                  aria-label="Cerrar formulario de cobro"
                  className="p-1 rounded-full text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {pedido.deudaSinRespaldo > 0.005 && (
                  <button
                    type="button"
                    onClick={() => setMontoStr(String(pedido.deudaSinRespaldo))}
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 tabular-nums"
                  >
                    Sin cubrir ({formatARSCompacto(pedido.deudaSinRespaldo)})
                  </button>
                )}
                {pedido.saldoPendiente > 0.005 &&
                  Math.abs(pedido.saldoPendiente - pedido.deudaSinRespaldo) > 0.01 && (
                    <button
                      type="button"
                      onClick={() => setMontoStr(String(pedido.saldoPendiente))}
                      className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/80 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] tabular-nums"
                    >
                      Saldo total ({formatARSCompacto(pedido.saldoPendiente)})
                    </button>
                  )}
                {directoActual === 0 && pedido.saldoPendiente > 0.005 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMontoStr(String(fromCents(Math.round(toCents(pedido.totalFacturado) / 2))))
                    }
                    className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/80 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35]"
                  >
                    50%
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    Monto cobrado ($) *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    max={pedido.saldoPendiente}
                    step="0.01"
                    required
                    value={montoStr}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setMontoStr(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    Fecha del cobro
                  </label>
                  <input
                    type="date"
                    value={fechaPago}
                    onChange={(e) => setFechaPago(e.target.value)}
                    className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">Medio</span>
                <div className="flex flex-wrap gap-1.5">
                  {MEDIOS_OPCIONES.map((m) => {
                    const active = medio === m;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => handleSeleccionarMedio(m)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
                        }`}
                      >
                        {MEDIOS_PAGO_LEDGER_LABELS[m]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                  Cuenta destino
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {CUENTAS_DESTINO_PAGO.map((c) => {
                    const active = cuentaDestino === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setCuentaDestino(c)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                            : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
                        }`}
                      >
                        {c}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    Referencia / Nro. operación (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    placeholder="Ej. Op. 94821 · Banco Galicia"
                    className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                    Comprobante (opcional)
                  </label>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => formFileInputRef.current?.click()}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-zinc-300 dark:border-[#34343D] text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-[#1B1B1F] truncate"
                    >
                      <Paperclip className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">
                        {archivoNuevo ? archivoNuevo.name : 'Adjuntar foto o PDF'}
                      </span>
                    </button>
                    {archivoNuevo && (
                      <button
                        type="button"
                        onClick={() => {
                          setArchivoNuevo(null);
                          if (formFileInputRef.current) formFileInputRef.current.value = '';
                        }}
                        aria-label="Quitar comprobante adjunto"
                        className="p-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    )}
                    <input
                      ref={formFileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => setArchivoNuevo(e.target.files?.[0] ?? null)}
                    />
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Observaciones (opcional)
                </label>
                <input
                  type="text"
                  maxLength={300}
                  value={observaciones}
                  onChange={(e) => setObservaciones(e.target.value)}
                  placeholder="Nota interna del cobro..."
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                />
              </div>

              {errorForm && (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{errorForm}</p>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setMostrarForm(false)}
                  className="px-3.5 py-2 rounded-full border border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-[#1B1B1F]"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busyPagoRegister}
                  className="px-4 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 font-medium disabled:opacity-45"
                >
                  {busyPagoRegister ? 'Guardando...' : 'Guardar cobro'}
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Timeline de movimientos */}
      {pagosOrdenados.length > 0 && (
        <div className="space-y-2">
          <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Movimientos de cobranza
          </span>
          <div className="divide-y divide-zinc-200/70 dark:divide-[#26262B] rounded-2xl border border-zinc-200/80 dark:border-[#26262B] bg-white dark:bg-[#141417]">
            {pagosOrdenados.map((pg) => {
              const anulado = pg.estado === 'ANULADO';
              const origenTag = labelOrigenPago(pg.origenCarga);
              const enConfirmAnular = anulandoId === pg.id;
              const subiendoEste = subiendoPagoId === pg.id;

              return (
                <div
                  key={pg.id}
                  className={`p-3 space-y-2 ${anulado ? 'opacity-60 bg-zinc-50/60 dark:bg-[#111114]/60' : ''}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-medium text-[#111111] dark:text-[#F4F4F5] ${
                            anulado ? 'line-through' : ''
                          }`}
                        >
                          {MEDIOS_PAGO_LEDGER_LABELS[pg.medio]} · {pg.cuentaDestino}
                        </span>
                        {origenTag && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 text-zinc-600 dark:bg-[#1B1B1F] dark:text-zinc-400 border border-zinc-200/70 dark:border-[#2E2E35]">
                            {origenTag}
                          </span>
                        )}
                        {anulado && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-red-50 text-red-700 dark:bg-red-500/15 dark:text-red-300 border border-red-200/70 dark:border-red-500/30">
                            Anulado
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {formatShortDate(pg.fechaPago)}
                        {pg.referencia ? ` · Ref: ${pg.referencia}` : ''}
                        {pg.creadoPorNombre ? ` · ${pg.creadoPorNombre}` : ''}
                      </div>
                      {pg.observaciones && (
                        <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                          {pg.observaciones}
                        </div>
                      )}
                      {anulado && pg.motivoAnulacion && (
                        <div className="text-[11px] text-red-700 dark:text-red-300">
                          Motivo: {pg.motivoAnulacion}
                          {pg.anuladoPor ? ` (${pg.anuladoPor})` : ''}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div
                        className={`text-xs font-semibold tabular-nums ${
                          anulado
                            ? 'line-through text-zinc-400 dark:text-zinc-500'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatARS(pg.monto)}
                      </div>
                      {esAdmin && (
                        <div className="flex items-center justify-end gap-1.5 flex-wrap">
                          {pg.tieneComprobante ? (
                            <button
                              type="button"
                              onClick={() => setVisorPago(pg)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:text-zinc-200 border border-zinc-200/80 dark:border-[#2E2E35]"
                            >
                              <FileText className="w-3 h-3" strokeWidth={1.5} />
                              Ver comprobante
                            </button>
                          ) : !anulado ? (
                            <button
                              type="button"
                              disabled={subiendoEste}
                              onClick={() => handleTriggerAdjuntar(pg.id)}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-zinc-500 hover:text-zinc-800 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:text-zinc-200 dark:hover:bg-[#1B1B1F] border border-zinc-200/70 dark:border-[#2E2E35] disabled:opacity-45"
                            >
                              <Paperclip className="w-3 h-3" strokeWidth={1.5} />
                              {subiendoEste ? 'Subiendo...' : 'Adjuntar'}
                            </button>
                          ) : null}

                          {!anulado && !enConfirmAnular && (
                            <button
                              type="button"
                              onClick={() => {
                                setAnulandoId(pg.id);
                                setMotivoAnulacion('');
                                setErrorAnulacion('');
                              }}
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium text-zinc-500 hover:text-red-700 hover:bg-red-50 dark:text-zinc-400 dark:hover:text-red-300 dark:hover:bg-red-500/10"
                            >
                              <RotateCcw className="w-3 h-3" strokeWidth={1.5} />
                              Anular
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {enConfirmAnular && (
                    <div className="rounded-xl border border-red-200/80 bg-red-50/70 dark:bg-red-500/10 dark:border-red-500/30 p-2.5 space-y-2">
                      <input
                        type="text"
                        maxLength={300}
                        value={motivoAnulacion}
                        onChange={(e) => setMotivoAnulacion(e.target.value)}
                        placeholder="Motivo de anulación (mín. 3 caracteres)..."
                        className="w-full px-2.5 py-1.5 text-[11px] bg-white dark:bg-[#141417] dark:text-[#F4F4F5] border border-red-200 dark:border-red-500/30 rounded-lg focus:outline-none"
                      />
                      {errorAnulacion && (
                        <p className="text-[10px] text-red-700 dark:text-red-300">{errorAnulacion}</p>
                      )}
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAnulandoId(null);
                            setMotivoAnulacion('');
                            setErrorAnulacion('');
                          }}
                          className="px-2.5 py-1 rounded-full text-[11px] bg-white border border-zinc-200 text-zinc-600 dark:bg-[#141417] dark:border-[#2E2E35] dark:text-zinc-300"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busyPagoAnular}
                          onClick={() => void handleConfirmarAnulacion(pg.id)}
                          className="px-3 py-1 rounded-full text-[11px] font-medium bg-red-600 hover:bg-red-700 text-white disabled:opacity-45"
                        >
                          {busyPagoAnular ? 'Anulando...' : 'Confirmar anulación'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      <input
        ref={rowFileInputRef}
        type="file"
        accept="image/jpeg,image/png,image/webp,application/pdf"
        className="hidden"
        onChange={(e) => void handleRowFileChange(e)}
      />

      {/* Acreditar cheque heredado (si el pedido viene de modelo previo sin filas en pedido_cheques) */}
      {esAdmin && !Array.isArray(pedido.cheques) && pedido.medioPago === 'Cheque' && !pedido.chequeAcreditado && (
        <button
          type="button"
          disabled={busyLegacyAcred}
          onClick={() => void onConfirmarAcreditacionLegacy(pedido)}
          className="w-full py-2.5 rounded-full text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-40"
        >
          {busyLegacyAcred
            ? 'Acreditando...'
            : `Acreditar cheque (${formatARSCompacto(pedido.montoCheque || pedido.saldoPendiente)}) → Pasar a Pagado`}
        </button>
      )}

      {/* Cartera de cheques */}
      {esAdmin && (
        <div ref={chequesContainerRef} className="pt-2 border-t border-zinc-200/70 dark:border-[#26262B] space-y-2">
          <span className="block text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
            Cartera de cheques del pedido
          </span>
          <ChequesEditor
            mode="pedido"
            pedidoId={pedido.id}
            numeroPedido={pedido.numeroPedido}
            clienteNombre={pedido.cliente}
            clienteWhatsapp={pedido.whatsapp}
            totalFacturado={pedido.totalFacturado}
            montoAbonadoDirecto={directoActual}
            cheques={pedido.cheques ?? []}
            busyActionKey={busyActionKey}
            onAgregarCheques={onAgregarCheques}
            onActualizarEstadoCheque={onActualizarEstadoCheque}
            onAcreditarVencidos={onAcreditarVencidos}
            onConfirmarTodosRecibidos={onConfirmarTodosRecibidos}
            onEditarCheque={onEditarCheque}
            onEliminarCheque={onEliminarCheque}
          />
        </div>
      )}

      {/* Visor lectura de cheques para roles VENTAS / no-ADMIN */}
      {!esAdmin && tieneChequesList && resCh && (resCh.cantidadPendientes > 0 || resCh.cantidadAcreditados > 0) && (
        <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
          {resCh.cantidadPendientes > 0
            ? `${resCh.cantidadPendientes} cheque(s) pendiente(s) · próx. cobro ${formatShortDate(resCh.proximaFechaAcreditacion)}`
            : `${resCh.cantidadAcreditados} cheque(s) acreditado(s)`}
        </p>
      )}

      {/* Visor modal interno de comprobante (capture Escape con stopPropagation) */}
      {visorPago && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setVisorPago(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={visorTitleId}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl bg-white dark:bg-[#141417] rounded-2xl border border-[#EAEAEA] dark:border-[#26262B] shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-4 py-3 border-b border-zinc-200/70 dark:border-[#26262B] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4
                  id={visorTitleId}
                  className="text-sm font-semibold text-[#111111] dark:text-[#F4F4F5] truncate"
                >
                  Comprobante · {formatARS(visorPago.monto)} ({visorPago.cuentaDestino})
                </h4>
                {visorPago.comprobanteNombreArchivo && (
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                    {visorPago.comprobanteNombreArchivo}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  download={visorPago.comprobanteNombreArchivo || 'comprobante'}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-full text-xs font-medium bg-zinc-100 hover:bg-zinc-200/80 text-zinc-700 dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:text-zinc-200"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.5} />
                  Descargar
                </a>
                <a
                  href={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir comprobante en pestaña nueva"
                  className="p-1.5 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#1B1B1F]"
                >
                  <ExternalLink className="w-4 h-4" strokeWidth={1.5} />
                </a>
                <button
                  type="button"
                  onClick={() => setVisorPago(null)}
                  aria-label="Cerrar visor"
                  className="p-1.5 rounded-full text-zinc-500 hover:bg-zinc-100 dark:hover:bg-[#1B1B1F]"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-zinc-100 dark:bg-[#0E0E11] p-3 flex items-center justify-center min-h-[320px]">
              {visorPago.comprobanteMimeType === 'application/pdf' ? (
                <iframe
                  src={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  title={`Comprobante de cobro ${visorPago.id}`}
                  className="w-full h-[70vh] rounded-lg bg-white"
                />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  alt={`Comprobante de cobro ${visorPago.id}`}
                  className="max-w-full max-h-[72vh] object-contain rounded-lg"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
