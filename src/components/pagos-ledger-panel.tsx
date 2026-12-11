'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  Check,
  Download,
  ExternalLink,
  FileText,
  Layers,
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
import { StatusPill } from './status-pill';
import { SegmentedControl } from './ui/segmented-control';

type MetodoEntradaUI = 'TRANSFERENCIA' | 'EFECTIVO' | 'CHEQUE' | 'RETENCION_NC';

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
  const [metodoUI, setMetodoUI] = useState<MetodoEntradaUI>('TRANSFERENCIA');
  const [chequeExternalMode, setChequeExternalMode] = useState<'single' | 'batch' | null>(null);
  const [montoStr, setMontoStr] = useState<string>('');
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayARISO());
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

  const [anulandoId, setAnulandoId] = useState<string | null>(null);
  const [motivoAnulacion, setMotivoAnulacion] = useState<string>('');
  const [errorAnulacion, setErrorAnulacion] = useState<string>('');

  const [subiendoPagoId, setSubiendoPagoId] = useState<string | null>(null);
  const rowFileInputRef = useRef<HTMLInputElement | null>(null);
  const targetUploadPagoIdRef = useRef<string | null>(null);

  const [visorPago, setVisorPago] = useState<PagoPedido | null>(null);
  const visorTitleId = useId();

  useEffect(() => {
    setMostrarForm(false);
    setChequeExternalMode(null);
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
    setMetodoUI('TRANSFERENCIA');
    setChequeExternalMode(null);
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

  const handleSeleccionarMetodo = (next: MetodoEntradaUI): void => {
    setMetodoUI(next);
    setErrorForm('');
    if (next === 'CHEQUE') {
      setChequeExternalMode('single');
    } else {
      setChequeExternalMode(null);
      setCuentaDestino(cuentaDefaultParaMedio(next));
    }
  };

  const handleGuardarPago = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (metodoUI === 'CHEQUE') return;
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
        medio: metodoUI,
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

  const movimientosActivosCount = pagosOrdenados.filter((p) => p.estado === 'ACREDITADO').length;

  return (
    <div className="space-y-4 text-[12px]">
      {/* Única tarjeta de resumen financiero + barra segmentada */}
      <div className="erp-surface rounded-[14px] p-4 space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
              Total Facturado
            </div>
            <div className="erp-num text-[20px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatARS(pedido.totalFacturado)}
            </div>
          </div>
          {pedido.estadoPago === 'Pagado' ? (
            <StatusPill tone="green">Pagado</StatusPill>
          ) : pedido.estadoPago === 'Pendiente' ? (
            <StatusPill tone="amber">Pendiente</StatusPill>
          ) : (
            <StatusPill tone="red">Falta pago</StatusPill>
          )}
        </div>

        {/* Línea fiscal condensada (oculta Base Imponible cuando Descuento = 0%) */}
        <div className="erp-num flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
          <span>Neto {formatARS(pedido.subtotalNeto)}</span>
          {pedido.descuentoPorc > 0 && (
            <>
              <span>· Desc. {pedido.descuentoPorc}% (-{formatARS(pedido.montoDescuento)})</span>
              <span>· Base imp. {formatARS(pedido.baseImponible)}</span>
            </>
          )}
          <span>· IVA 21% {formatARS(pedido.iva21)}</span>
        </div>

        {/* Barra segmentada */}
        <div
          className="h-2 w-full rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden flex"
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
              title={`En cheques: ${cobertura.pctCheques}%`}
            />
          )}
        </div>

        <div className="grid grid-cols-3 gap-2 erp-num pt-0.5">
          <div>
            <div className="text-[10.5px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
              Cobrado
            </div>
            <div className="text-[13px] font-semibold text-emerald-700 dark:text-emerald-400">
              {formatARS(pedido.montoAbonado)}
            </div>
          </div>
          <div>
            <div className="text-[10.5px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
              En cheques
            </div>
            <div className="text-[13px] font-semibold text-amber-700 dark:text-amber-400">
              {formatARS(pedido.montoCheque)}
            </div>
          </div>
          <div className="text-right">
            <div className="text-[10.5px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
              {saldoAFavor > 0.005 ? 'A favor' : 'Sin cubrir'}
            </div>
            <div
              className={`text-[13px] font-semibold ${
                saldoAFavor > 0.005
                  ? 'text-emerald-700 dark:text-emerald-400'
                  : pedido.deudaSinRespaldo > 0.005
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
              }`}
            >
              {saldoAFavor > 0.005
                ? formatARS(saldoAFavor)
                : formatARS(pedido.deudaSinRespaldo)}
            </div>
          </div>
        </div>
      </div>

      {/* Entrada única: + Registrar pago */}
      {esAdmin && (
        <div className="space-y-2.5">
          {!mostrarForm ? (
            <div className="flex items-center justify-between gap-2">
              {pedido.saldoPendiente > 0.005 ? (
                <button
                  type="button"
                  onClick={abrirFormularioPago}
                  className="inline-flex items-center gap-1.5 h-8 px-3.5 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#111114] transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" strokeWidth={2} />
                  Registrar pago
                </button>
              ) : (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                  <Check className="w-3.5 h-3.5" strokeWidth={2} />
                  Pedido saldado 100%
                </span>
              )}
              {movimientosActivosCount > 0 && (
                <span className="erp-num text-[11px] text-[#8E8E93] dark:text-[#71717A]">
                  {movimientosActivosCount} movimiento(s)
                </span>
              )}
            </div>
          ) : (
            <div className="erp-surface rounded-[14px] p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[12.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Registrar movimiento
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setMostrarForm(false);
                    setChequeExternalMode(null);
                  }}
                  aria-label="Cerrar formulario de cobro"
                  className="erp-btn-ghost p-1"
                >
                  <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                </button>
              </div>

              <div className="overflow-x-auto pb-0.5">
                <SegmentedControl<MetodoEntradaUI>
                  value={metodoUI}
                  onChange={handleSeleccionarMetodo}
                  ariaLabel="Medio de cobro"
                  size="xs"
                  options={[
                    { value: 'TRANSFERENCIA', label: 'Transferencia' },
                    { value: 'EFECTIVO', label: 'Efectivo' },
                    { value: 'CHEQUE', label: 'Cheque / ECHEQ' },
                    { value: 'RETENCION_NC', label: 'Retención / NC' }
                  ]}
                />
              </div>

              {metodoUI === 'CHEQUE' ? (
                <div className="space-y-2 pt-1">
                  <p className="text-[11.5px] text-[#6E6E73] dark:text-[#A1A1AA]">
                    Elegí cómo querés cargar cheques o ECHEQs en la cartera de este pedido:
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => setChequeExternalMode('single')}
                      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[12px] font-medium transition-colors ${
                        chequeExternalMode === 'single'
                          ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                          : 'erp-btn-secondary'
                      }`}
                    >
                      <Plus className="w-3.5 h-3.5" />
                      1 cheque
                    </button>
                    <button
                      type="button"
                      onClick={() => setChequeExternalMode('batch')}
                      className={`inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[12px] font-medium transition-colors ${
                        chequeExternalMode === 'batch'
                          ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                          : 'erp-btn-secondary'
                      }`}
                    >
                      <Layers className="w-3.5 h-3.5" />
                      Varios cheques
                    </button>
                  </div>
                </div>
              ) : (
                <form onSubmit={(e) => void handleGuardarPago(e)} className="space-y-3">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {pedido.deudaSinRespaldo > 0.005 && (
                      <button
                        type="button"
                        onClick={() => setMontoStr(String(pedido.deudaSinRespaldo))}
                        className="erp-num px-2.5 py-1 rounded-[8px] text-[11px] font-medium bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                      >
                        Sin cubrir ({formatARSCompacto(pedido.deudaSinRespaldo)})
                      </button>
                    )}
                    {pedido.saldoPendiente > 0.005 &&
                      Math.abs(pedido.saldoPendiente - pedido.deudaSinRespaldo) > 0.01 && (
                        <button
                          type="button"
                          onClick={() => setMontoStr(String(pedido.saldoPendiente))}
                          className="erp-btn-secondary erp-num px-2.5 py-1 text-[11px] font-medium"
                        >
                          Saldo total ({formatARSCompacto(pedido.saldoPendiente)})
                        </button>
                      )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                        Monto ($) *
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
                        className="erp-input erp-num w-full px-3 h-9 text-[12.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                        Fecha
                      </label>
                      <input
                        type="date"
                        value={fechaPago}
                        onChange={(e) => setFechaPago(e.target.value)}
                        className="erp-input erp-num w-full px-3 h-9 text-[12.5px]"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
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
                            className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium transition-colors ${
                              active
                                ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.12]'
                            }`}
                          >
                            {c}
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                        Referencia (opcional)
                      </label>
                      <input
                        type="text"
                        maxLength={120}
                        value={referencia}
                        onChange={(e) => setReferencia(e.target.value)}
                        placeholder="Op. / Banco"
                        className="erp-input w-full px-3 h-9 text-[12.5px]"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                        Comprobante (opcional)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => formFileInputRef.current?.click()}
                          className="erp-input flex-1 inline-flex items-center justify-center gap-1.5 px-3 h-9 text-[11.5px] text-[#6E6E73] dark:text-[#A1A1AA] truncate"
                        >
                          <Paperclip className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                          <span className="truncate">
                            {archivoNuevo ? archivoNuevo.name : 'Adjuntar archivo'}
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
                            className="erp-btn-secondary p-2 text-[#6E6E73]"
                          >
                            <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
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
                    <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                      Observaciones (opcional)
                    </label>
                    <input
                      type="text"
                      maxLength={300}
                      value={observaciones}
                      onChange={(e) => setObservaciones(e.target.value)}
                      placeholder="Nota interna del cobro..."
                      className="erp-input w-full px-3 h-9 text-[12.5px]"
                    />
                  </div>

                  {errorForm && (
                    <p className="text-[11.5px] font-medium text-red-600 dark:text-red-400">
                      {errorForm}
                    </p>
                  )}

                  <div className="flex justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setMostrarForm(false)}
                      className="erp-btn-ghost px-3.5 h-8 text-[12px] font-medium"
                    >
                      Cancelar
                    </button>
                    <button
                      type="submit"
                      disabled={busyPagoRegister}
                      className="px-4 h-8 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#111114] disabled:opacity-45"
                    >
                      {busyPagoRegister ? 'Guardando...' : 'Guardar cobro'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      )}

      {/* Timeline unificada de cobros */}
      {pagosOrdenados.length > 0 && (
        <div className="space-y-2">
          <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
            Movimientos de cobranza
          </div>
          <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
            {pagosOrdenados.map((pg) => {
              const anulado = pg.estado === 'ANULADO';
              const origenTag = labelOrigenPago(pg.origenCarga);
              const enConfirmAnular = anulandoId === pg.id;
              const subiendoEste = subiendoPagoId === pg.id;

              return (
                <div
                  key={pg.id}
                  className={`p-3 space-y-2 ${
                    anulado ? 'opacity-60 bg-black/[0.02] dark:bg-white/[0.02]' : ''
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`font-medium text-[#1D1D1F] dark:text-[#F5F5F7] ${
                            anulado ? 'line-through' : ''
                          }`}
                        >
                          {MEDIOS_PAGO_LEDGER_LABELS[pg.medio]} · {pg.cuentaDestino}
                        </span>
                        {origenTag && <StatusPill tone="neutral">{origenTag}</StatusPill>}
                        {anulado && <StatusPill tone="red">Anulado</StatusPill>}
                      </div>
                      <div className="erp-num text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                        {formatShortDate(pg.fechaPago)}
                        {pg.referencia ? ` · Ref: ${pg.referencia}` : ''}
                        {pg.creadoPorNombre ? ` · ${pg.creadoPorNombre}` : ''}
                      </div>
                      {pg.observaciones && (
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                          {pg.observaciones}
                        </div>
                      )}
                      {anulado && pg.motivoAnulacion && (
                        <div className="text-[11px] text-red-600 dark:text-red-400">
                          Motivo: {pg.motivoAnulacion}
                          {pg.anuladoPor ? ` (${pg.anuladoPor})` : ''}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0 space-y-1">
                      <div
                        className={`erp-num text-[12.5px] font-semibold ${
                          anulado
                            ? 'line-through text-[#8E8E93]'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatARS(pg.monto)}
                      </div>
                      {esAdmin && (
                        <div className="flex items-center justify-end gap-1 flex-wrap">
                          {pg.tieneComprobante ? (
                            <button
                              type="button"
                              onClick={() => setVisorPago(pg)}
                              className="erp-btn-secondary inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium"
                            >
                              <FileText className="w-3 h-3" strokeWidth={1.6} />
                              Comprobante
                            </button>
                          ) : !anulado ? (
                            <button
                              type="button"
                              disabled={subiendoEste}
                              onClick={() => handleTriggerAdjuntar(pg.id)}
                              className="erp-btn-ghost inline-flex items-center gap-1 px-2 py-0.5 text-[10.5px] font-medium disabled:opacity-45"
                            >
                              <Paperclip className="w-3 h-3" strokeWidth={1.6} />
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
                              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-[8px] text-[10.5px] font-medium text-[#6E6E73] hover:text-red-600 hover:bg-red-500/10"
                            >
                              <RotateCcw className="w-3 h-3" strokeWidth={1.6} />
                              Anular
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {enConfirmAnular && (
                    <div className="rounded-[10px] border border-red-500/25 bg-red-500/10 p-2.5 space-y-2">
                      <input
                        type="text"
                        maxLength={300}
                        value={motivoAnulacion}
                        onChange={(e) => setMotivoAnulacion(e.target.value)}
                        placeholder="Motivo de anulación (mín. 3 caracteres)..."
                        className="erp-input w-full px-2.5 h-8 text-[11.5px]"
                      />
                      {errorAnulacion && (
                        <p className="text-[10.5px] text-red-600 dark:text-red-400">
                          {errorAnulacion}
                        </p>
                      )}
                      <div className="flex justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setAnulandoId(null);
                            setMotivoAnulacion('');
                            setErrorAnulacion('');
                          }}
                          className="erp-btn-ghost px-2.5 h-7 text-[11px]"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={busyPagoAnular}
                          onClick={() => void handleConfirmarAnulacion(pg.id)}
                          className="px-3 h-7 rounded-[8px] text-[11px] font-semibold bg-red-600 hover:bg-red-700 text-white disabled:opacity-45"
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

      {esAdmin &&
        !Array.isArray(pedido.cheques) &&
        pedido.medioPago === 'Cheque' &&
        !pedido.chequeAcreditado && (
          <button
            type="button"
            disabled={busyLegacyAcred}
            onClick={() => void onConfirmarAcreditacionLegacy(pedido)}
            className="w-full py-2 rounded-[10px] text-[12px] font-semibold bg-emerald-600 hover:bg-emerald-700 text-white transition-colors disabled:opacity-40"
          >
            {busyLegacyAcred
              ? 'Acreditando...'
              : `Acreditar cheque (${formatARSCompacto(
                  pedido.montoCheque || pedido.saldoPendiente
                )})`}
          </button>
        )}

      {/* Cartera de cheques (oculta cuando está vacía y no se activó Cheque/ECHEQ arriba) */}
      {esAdmin && (
        <div ref={chequesContainerRef} className="space-y-2">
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
            hideSummaryHeader
            hideEmptyStateWhenZero
            externalOpenMode={chequeExternalMode}
            onAgregarCheques={onAgregarCheques}
            onActualizarEstadoCheque={onActualizarEstadoCheque}
            onAcreditarVencidos={onAcreditarVencidos}
            onConfirmarTodosRecibidos={onConfirmarTodosRecibidos}
            onEditarCheque={onEditarCheque}
            onEliminarCheque={onEliminarCheque}
          />
        </div>
      )}

      {!esAdmin && tieneChequesList && resCh && (resCh.cantidadPendientes > 0 || resCh.cantidadAcreditados > 0) && (
        <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] erp-num">
          {resCh.cantidadPendientes > 0
            ? `${resCh.cantidadPendientes} cheque(s) pendiente(s) · próx. cobro ${formatShortDate(
                resCh.proximaFechaAcreditacion
              )}`
            : `${resCh.cantidadAcreditados} cheque(s) acreditado(s)`}
        </p>
      )}

      {/* Visor modal interno de comprobante */}
      {visorPago && (
        <div
          className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-[2px] flex items-center justify-center p-4"
          onClick={() => setVisorPago(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby={visorTitleId}
            onClick={(e) => e.stopPropagation()}
            className="erp-popover w-full max-w-2xl rounded-[18px] overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h4
                  id={visorTitleId}
                  className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate erp-num"
                >
                  Comprobante · {formatARS(visorPago.monto)} ({visorPago.cuentaDestino})
                </h4>
                {visorPago.comprobanteNombreArchivo && (
                  <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate">
                    {visorPago.comprobanteNombreArchivo}
                  </div>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  download={visorPago.comprobanteNombreArchivo || 'comprobante'}
                  className="erp-btn-secondary inline-flex items-center gap-1 px-3 h-8 text-[12px] font-medium"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Descargar
                </a>
                <a
                  href={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir comprobante en pestaña nueva"
                  className="erp-btn-ghost p-1.5"
                >
                  <ExternalLink className="w-4 h-4" strokeWidth={1.6} />
                </a>
                <button
                  type="button"
                  onClick={() => setVisorPago(null)}
                  aria-label="Cerrar visor"
                  className="erp-btn-ghost p-1.5"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-auto bg-[#F5F5F7] dark:bg-[#09090B] p-3 flex items-center justify-center min-h-[320px]">
              {visorPago.comprobanteMimeType === 'application/pdf' ? (
                <iframe
                  src={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  title={`Comprobante de cobro ${visorPago.id}`}
                  className="w-full h-[70vh] rounded-[10px] bg-white"
                />
              ) : (
                <img
                  src={`/api/pagos/${encodeURIComponent(visorPago.id)}/comprobante`}
                  alt={`Comprobante de cobro ${visorPago.id}`}
                  className="max-w-full max-h-[72vh] object-contain rounded-[10px]"
                />
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
