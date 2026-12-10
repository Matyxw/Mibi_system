'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import { Paperclip, Trash2, X } from 'lucide-react';
import {
  CUENTAS_DESTINO_PAGO,
  MEDIOS_PAGO_LEDGER_LABELS,
  formatARS,
  formatARSCompacto,
  fromCents,
  toCents
} from '@/lib/finanzas';
import { getTodayARISO } from '@/lib/tiempo-ar';
import type {
  CuentaDestinoPago,
  MedioPagoLedger,
  PagoPedidoInput,
  Pedido
} from '@/lib/types';

const MEDIOS_OPCIONES: ReadonlyArray<MedioPagoLedger> = [
  'TRANSFERENCIA',
  'EFECTIVO',
  'QR_MODO',
  'TARJETA',
  'RETENCION_NC'
];

interface CobroRapidoModalProps {
  pedido: Pedido;
  busy: boolean;
  onClose: () => void;
  onConfirmar: (pedido: Pedido, pago: PagoPedidoInput, archivo?: File | null) => Promise<boolean>;
}

export function CobroRapidoModal({
  pedido,
  busy,
  onClose,
  onConfirmar
}: CobroRapidoModalProps): React.JSX.Element {
  const titleId = useId();
  const sugerido =
    pedido.deudaSinRespaldo > 0.005 ? pedido.deudaSinRespaldo : pedido.saldoPendiente;

  const [montoStr, setMontoStr] = useState<string>(() =>
    sugerido > 0.005 ? String(sugerido) : ''
  );
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayARISO());
  const [medio, setMedio] = useState<MedioPagoLedger>('TRANSFERENCIA');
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

  const handleSeleccionarMedio = (nextMedio: MedioPagoLedger): void => {
    setMedio(nextMedio);
    setCuentaDestino(nextMedio === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander');
  };

  const handleSubmit = async (e: React.FormEvent): Promise<void> => {
    e.preventDefault();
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

    const ok = await onConfirmar(
      pedido,
      {
        clientRequestId: clientReqIdRef.current,
        fechaPago: fechaPago || getTodayARISO(),
        monto: montoNum,
        medio,
        cuentaDestino,
        referencia: referencia.trim()
      },
      archivo
    );
    if (ok) {
      onClose();
    }
  };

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
        className="w-full max-w-md bg-white dark:bg-[#141417] rounded-2xl border border-[#EAEAEA] dark:border-[#26262B] shadow-2xl overflow-hidden text-xs"
      >
        <div className="px-5 py-4 border-b border-zinc-200/70 dark:border-[#26262B] flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h3
              id={titleId}
              className="text-sm font-semibold text-[#111111] dark:text-[#F4F4F5] truncate"
            >
              Cobro rápido · #{pedido.numeroPedido}
            </h3>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
              {pedido.cliente} · Saldo pendiente:{' '}
              <strong className="text-[#111111] dark:text-[#F4F4F5] tabular-nums">
                {formatARS(pedido.saldoPendiente)}
              </strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar cobro rápido"
            className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-700 hover:bg-zinc-100 dark:hover:text-zinc-200 dark:hover:bg-[#1B1B1F]"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="p-5 space-y-4">
          <div className="flex flex-wrap items-center gap-1.5">
            {pedido.deudaSinRespaldo > 0.005 && (
              <button
                type="button"
                onClick={() => setMontoStr(String(pedido.deudaSinRespaldo))}
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-emerald-50 text-emerald-700 border border-emerald-200/70 hover:bg-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30 tabular-nums"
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
                  className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/80 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] tabular-nums"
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
                className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-zinc-100 text-zinc-700 border border-zinc-200/80 hover:bg-zinc-200/80 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35]"
              >
                50%
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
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
                className="w-full px-3 py-2 text-sm font-semibold bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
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
                className="w-full px-3 py-2 text-sm bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl tabular-nums focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">Medio</span>
            <div className="flex flex-wrap gap-1.5">
              {MEDIOS_OPCIONES.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => handleSeleccionarMedio(m)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    medio === m
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
                  }`}
                >
                  {MEDIOS_PAGO_LEDGER_LABELS[m]}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">Cuenta</span>
            <div className="flex flex-wrap gap-1.5">
              {CUENTAS_DESTINO_PAGO.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCuentaDestino(c)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-medium border transition-colors whitespace-nowrap ${
                    cuentaDestino === c
                      ? 'bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-950 dark:border-zinc-100'
                      : 'bg-zinc-50 text-zinc-700 border-zinc-200 hover:bg-zinc-100 dark:bg-[#1B1B1F] dark:text-zinc-300 dark:border-[#2E2E35] dark:hover:bg-[#24242B]'
                  }`}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Referencia (opcional)
              </label>
              <input
                type="text"
                maxLength={120}
                value={referencia}
                onChange={(e) => setReferencia(e.target.value)}
                placeholder="Op. / Comprobante"
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
              />
            </div>
            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                Comprobante (opcional)
              </label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-dashed border-zinc-300 dark:border-[#34343D] text-[11px] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-[#1B1B1F] truncate"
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
                    className="p-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200"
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

          <div className="flex justify-end gap-2 pt-2 border-t border-zinc-200/70 dark:border-[#26262B]">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-full border border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300 hover:bg-zinc-50 dark:hover:bg-[#1B1B1F]"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={busy}
              className="px-4 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 font-medium disabled:opacity-45"
            >
              {busy ? 'Registrando...' : 'Confirmar cobro'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
