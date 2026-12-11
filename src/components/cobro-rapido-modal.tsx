'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Paperclip, Trash2, X } from 'lucide-react';
import { CUENTAS_DESTINO_PAGO, formatARS, formatARSCompacto, fromCents, toCents } from '@/lib/finanzas';
import { getTodayARISO } from '@/lib/tiempo-ar';
import type {
  ChequeInput,
  CuentaDestinoPago,
  MedioPagoLedger,
  PagoPedidoInput,
  Pedido
} from '@/lib/types';
import { ChequesEditor } from './cheques-editor';
import { SegmentedControl } from './ui/segmented-control';

type MedioCobroRapido = 'TRANSFERENCIA' | 'EFECTIVO' | 'CHEQUE' | 'RETENCION_NC';

interface CobroRapidoModalProps {
  pedido: Pedido;
  busy: boolean;
  busyCheques?: boolean;
  onClose: () => void;
  onConfirmar: (pedido: Pedido, pago: PagoPedidoInput, archivo?: File | null) => Promise<boolean>;
  onAgregarCheques: (pedido: Pedido, cheques: ChequeInput[]) => Promise<boolean>;
}

export function CobroRapidoModal({
  pedido,
  busy,
  busyCheques = false,
  onClose,
  onConfirmar,
  onAgregarCheques
}: CobroRapidoModalProps): React.JSX.Element {
  const titleId = useId();
  const sugerido =
    pedido.deudaSinRespaldo > 0.005 ? pedido.deudaSinRespaldo : pedido.saldoPendiente;

  const [montoStr, setMontoStr] = useState<string>(() =>
    sugerido > 0.005 ? String(sugerido) : ''
  );
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayARISO());
  const [medio, setMedio] = useState<MedioCobroRapido>('TRANSFERENCIA');
  const [cuentaDestino, setCuentaDestino] = useState<CuentaDestinoPago>('Santander');
  const [referencia, setReferencia] = useState<string>('');
  const [archivo, setArchivo] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string>('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const montoInputRef = useRef<HTMLInputElement | null>(null);
  const clientReqIdRef = useRef<string>(
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random()}`
  );

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const focusTimer = window.setTimeout(() => {
      montoInputRef.current?.focus();
      montoInputRef.current?.select();
    }, 30);

    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.clearTimeout(focusTimer);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const handleSeleccionarMedio = (nextMedio: MedioCobroRapido): void => {
    setMedio(nextMedio);
    setErrorMsg('');
    if (nextMedio !== 'CHEQUE') {
      setCuentaDestino(nextMedio === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander');
    }
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
    if (medio === 'CHEQUE') return;
    setErrorMsg('');
    const montoNum = fromCents(toCents(parseFloat(montoStr.replace(',', '.')) || 0));
    if (!Number.isFinite(montoNum) || montoNum <= 0) {
      setErrorMsg('Ingresá un monto mayor a $0.');
      return;
    }
    if (toCents(montoNum) > toCents(pedido.saldoPendiente)) {
      setErrorMsg(`El monto supera el saldo pendiente (${formatARS(pedido.saldoPendiente)}).`);
      return;
    }

    try {
      const ok = await onConfirmar(
        pedido,
        {
          clientRequestId: clientReqIdRef.current,
          fechaPago: fechaPago || getTodayARISO(),
          monto: montoNum,
          medio: medio as MedioPagoLedger,
          cuentaDestino,
          referencia: referencia.trim()
        },
        archivo
      );
      if (ok) {
        onClose();
      }
    } catch {
      setErrorMsg('Error de conexión al registrar el cobro. Intentá nuevamente.');
    }
  };

  const esCheque = medio === 'CHEQUE';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className={`erp-popover w-full ${
          esCheque ? 'max-w-xl' : 'max-w-md'
        } transition-[max-width] duration-200 rounded-[18px] overflow-hidden text-xs max-h-[90vh] flex flex-col`}
      >
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3
              id={titleId}
              className="text-sm font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate"
            >
              Cobro rápido · #{pedido.numeroPedido}
            </h3>
            <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate mt-0.5">
              {pedido.cliente} · Saldo pendiente:{' '}
              <strong className="text-[#1D1D1F] dark:text-[#F5F5F7] erp-num">
                {formatARS(pedido.saldoPendiente)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cobro rápido"
            className="erp-btn-ghost p-1.5 shrink-0"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="p-5 space-y-4 overflow-y-auto">
          <div className="space-y-1.5">
            <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">Medio de cobro</span>
            <div className="overflow-x-auto pb-0.5">
              <SegmentedControl<MedioCobroRapido>
                value={medio}
                onChange={handleSeleccionarMedio}
                ariaLabel="Medio de cobro rápido"
                size="xs"
                fullWidth
                options={[
                  { value: 'TRANSFERENCIA', label: 'Transferencia' },
                  { value: 'EFECTIVO', label: 'Efectivo' },
                  { value: 'CHEQUE', label: 'Cheque / ECHEQ' },
                  { value: 'RETENCION_NC', label: 'Retención / NC' }
                ]}
              />
            </div>
          </div>

          {esCheque ? (
            <ChequesEditor
              mode="pedido"
              pedidoId={pedido.id}
              numeroPedido={pedido.numeroPedido}
              clienteNombre={pedido.cliente}
              clienteWhatsapp={pedido.whatsapp}
              totalFacturado={pedido.totalFacturado}
              montoAbonadoDirecto={pedido.montoAbonadoDirecto ?? pedido.montoAbonado}
              cheques={pedido.cheques ?? []}
              busyActionKey={busyCheques ? `cheques:add:${pedido.id}` : null}
              hideSummaryHeader
              embeddedMode
              onCancelEmbedded={onClose}
              onAgregarCheques={async (chs) => {
                const ok = await onAgregarCheques(pedido, chs);
                if (ok) onClose();
                return ok;
              }}
            />
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {pedido.deudaSinRespaldo > 0.005 && (
                  <button
                    type="button"
                    onClick={() => setMontoStr(String(pedido.deudaSinRespaldo))}
                    className="erp-num px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-300"
                  >
                    {pedido.montoCheque > 0
                      ? `Sin cubrir (${formatARSCompacto(pedido.deudaSinRespaldo)})`
                      : `Total (${formatARSCompacto(pedido.deudaSinRespaldo)})`}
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
                {pedido.saldoPendiente > 0.005 && (
                  <button
                    type="button"
                    onClick={() =>
                      setMontoStr(String(fromCents(Math.round(toCents(pedido.saldoPendiente) / 2))))
                    }
                    className="erp-btn-secondary erp-num px-2.5 py-1 text-[11px] font-medium"
                  >
                    50%
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                    Monto cobrado ($) *
                  </label>
                  <input
                    ref={montoInputRef}
                    type="number"
                    min="0.01"
                    max={pedido.saldoPendiente}
                    step="0.01"
                    required
                    value={montoStr}
                    onWheel={(e) => e.currentTarget.blur()}
                    onChange={(e) => setMontoStr(e.target.value)}
                    className="erp-input erp-num w-full px-3 h-9 text-sm font-semibold"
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
                    className="erp-input erp-num w-full px-3 h-9 text-sm"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">Cuenta</span>
                <div className="flex flex-wrap gap-1.5">
                  {CUENTAS_DESTINO_PAGO.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() => setCuentaDestino(c)}
                      className={`px-2.5 py-1 rounded-[8px] text-[11px] font-medium transition-colors whitespace-nowrap ${
                        cuentaDestino === c
                          ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                          : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7]'
                      }`}
                    >
                      {c}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                    Referencia (opcional)
                  </label>
                  <input
                    type="text"
                    maxLength={120}
                    value={referencia}
                    onChange={(e) => setReferencia(e.target.value)}
                    placeholder="Op. / Comprobante"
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
                      onClick={() => fileInputRef.current?.click()}
                      className="erp-input flex-1 inline-flex items-center justify-center gap-1.5 px-3 h-9 text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate"
                    >
                      <Paperclip className="w-3.5 h-3.5 shrink-0" strokeWidth={1.5} />
                      <span className="truncate">{archivo ? archivo.name : 'Foto o PDF'}</span>
                    </button>
                    {archivo && (
                      <button
                        type="button"
                        onClick={() => {
                          setArchivo(null);
                          if (fileInputRef.current) fileInputRef.current.value = '';
                        }}
                        aria-label="Quitar comprobante"
                        className="erp-btn-secondary p-2 text-[#6E6E73]"
                      >
                        <Trash2 className="w-3.5 h-3.5" strokeWidth={1.5} />
                      </button>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp,application/pdf"
                      className="hidden"
                      onChange={(e) => setArchivo(e.target.files?.[0] ?? null)}
                    />
                  </div>
                </div>
              </div>

              {errorMsg && (
                <p className="text-[11px] font-medium text-red-600 dark:text-red-400">{errorMsg}</p>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-black/[0.06] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={onClose}
                  className="erp-btn-ghost px-3.5 h-8 text-[12px] font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={busy}
                  className="px-4 h-8 rounded-[10px] bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#111114] text-[12px] font-semibold disabled:opacity-45"
                >
                  {busy ? 'Registrando...' : 'Confirmar cobro'}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
