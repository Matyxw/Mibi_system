'use client';

import React, { useEffect, useRef, useState } from 'react';
import { formatARS, formatShortDate } from '@/lib/finanzas';
import type { ChequePedido } from '@/lib/types';

interface ChequesDeclaradosPanelProps {
  cheques: ReadonlyArray<ChequePedido>;
  compact?: boolean;
}

interface ChequeOverrideState {
  tieneComprobante: boolean;
  numeroCheque: string;
}

const ESTADO_LABELS: Record<ChequePedido['estado'], { label: string; className: string }> = {
  POR_RECIBIR: {
    label: 'Por recibir',
    className: 'bg-[#FFF8E7] text-[#92400E] border-[#F5DFA6]'
  },
  PENDIENTE: {
    label: 'En cartera',
    className: 'bg-[#FCEBF2] text-[#1B1718] border-[#E9C1D3]'
  },
  ACREDITADO: {
    label: 'Acreditado',
    className: 'bg-[#F3FAF6] text-[#14532D] border-[#D4EBD9]'
  },
  RECHAZADO: {
    label: 'Rechazado',
    className: 'bg-[#FDF5F5] text-[#991B1B] border-[#F2DCE6]'
  }
};

export function ChequesDeclaradosPanel({
  cheques,
  compact = false
}: ChequesDeclaradosPanelProps) {
  const [overrides, setOverrides] = useState<Record<string, ChequeOverrideState>>({});
  const [numerosDraft, setNumerosDraft] = useState<Record<string, string>>({});
  const [uploadingId, setUploadingId] = useState<string | null>(null);
  const [errorById, setErrorById] = useState<Record<string, string>>({});
  const [okById, setOkById] = useState<Record<string, string>>({});
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  if (cheques.length === 0) return null;

  const handleUpload = async (cheque: ChequePedido, file: File | null) => {
    if (!file || uploadingId === cheque.id) return;
    setErrorById((prev) => ({ ...prev, [cheque.id]: '' }));
    setOkById((prev) => ({ ...prev, [cheque.id]: '' }));

    if (file.size === 0) {
      setErrorById((prev) => ({
        ...prev,
        [cheque.id]: 'El archivo seleccionado está vacío.'
      }));
      return;
    }
    if (file.size > 6 * 1024 * 1024) {
      setErrorById((prev) => ({
        ...prev,
        [cheque.id]: 'El comprobante supera el límite permitido de 6 MB.'
      }));
      return;
    }
    if (!/\.(jpe?g|png|webp|pdf)$/i.test(file.name)) {
      setErrorById((prev) => ({
        ...prev,
        [cheque.id]: 'Formato no compatible. Usá JPG, PNG, WEBP o PDF.'
      }));
      return;
    }

    setUploadingId(cheque.id);

    try {
      const formData = new FormData();
      formData.append('file', file);
      const numero = (numerosDraft[cheque.id] ?? overrides[cheque.id]?.numeroCheque ?? cheque.numeroCheque ?? '').trim();
      if (numero) {
        formData.append('numeroCheque', numero);
      }

      const res = await fetch(`/api/tienda/cheques/${encodeURIComponent(cheque.id)}/comprobante`, {
        method: 'POST',
        credentials: 'same-origin',
        body: formData
      });
      const json = (await res.json().catch(() => null)) as {
        ok?: boolean;
        error?: string;
        data?: { numeroCheque?: string };
      } | null;

      if (!mountedRef.current) return;
      if (!res.ok || !json?.ok) {
        setErrorById((prev) => ({
          ...prev,
          [cheque.id]: json?.error ?? 'No pudimos adjuntar el comprobante. Intentá nuevamente.'
        }));
      } else {
        const finalNum = json.data?.numeroCheque ?? numero;
        setOverrides((prev) => ({
          ...prev,
          [cheque.id]: {
            tieneComprobante: true,
            numeroCheque: finalNum
          }
        }));
        setOkById((prev) => ({
          ...prev,
          [cheque.id]: 'Comprobante adjuntado correctamente.'
        }));
      }
    } catch {
      if (!mountedRef.current) return;
      setErrorById((prev) => ({
        ...prev,
        [cheque.id]: 'Error de conexión al subir el archivo.'
      }));
    } finally {
      if (mountedRef.current) setUploadingId(null);
    }
  };

  return (
    <div className="space-y-3">
      {cheques.map((ch, idx) => {
        const estadoInfo = ESTADO_LABELS[ch.estado] ?? ESTADO_LABELS.POR_RECIBIR;
        const ov = overrides[ch.id];
        const tieneComp = ov?.tieneComprobante ?? Boolean(ch.tieneComprobante);
        const numeroActual = ov?.numeroCheque ?? ch.numeroCheque;
        const numeroInput = numerosDraft[ch.id] ?? numeroActual ?? '';
        const busy = uploadingId === ch.id;
        const puedeSubir = ch.estado === 'POR_RECIBIR';

        return (
          <div
            key={ch.id}
            className={`rounded-[16px] bg-[#FFFDFE] border border-[#E9C1D3] ${
              compact ? 'p-3.5 space-y-2.5' : 'p-4 space-y-3'
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 text-[13px] mibi-tabular">
                <span className="font-semibold text-[#1B1718]">
                  #{idx + 1} · {ch.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque físico'}
                </span>
                <span className="font-semibold text-[#1B1718]">{formatARS(ch.monto)}</span>
                <span className="text-[#76686F]">· Cobro {formatShortDate(ch.fechaAcreditacion)}</span>
                {ch.banco && <span className="text-[#4E4348]">· {ch.banco}</span>}
                {numeroActual && (
                  <span className="text-[#4E4348]">· N.º {numeroActual}</span>
                )}
              </div>

              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${estadoInfo.className}`}
              >
                {estadoInfo.label}
              </span>
            </div>

            {ch.estado === 'RECHAZADO' && ch.motivoRechazo && (
              <p className="text-[12px] text-[#991B1B]">Motivo: {ch.motivoRechazo}</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-2.5">
                {tieneComp && (
                  <a
                    href={`/api/cheques/${encodeURIComponent(ch.id)}/comprobante`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-8 px-3.5 rounded-full bg-[#F3FAF6] border border-[#D4EBD9] text-[12px] font-semibold text-[#14532D] inline-flex items-center hover:opacity-90"
                  >
                    Ver comprobante
                  </a>
                )}

                {puedeSubir && (
                  <div className="flex flex-wrap items-center gap-2">
                    {!numeroActual && (
                      <input
                        type="text"
                        value={numeroInput}
                        onChange={(e) =>
                          setNumerosDraft((prev) => ({ ...prev, [ch.id]: e.target.value }))
                        }
                        placeholder="N.º cheque (opc.)"
                        aria-label={`Número del cheque ${idx + 1}`}
                        className="h-8 w-[140px] px-2.5 rounded-[8px] bg-[#FFF4F8]/60 border border-[#E5C8D6] text-[12px] text-[#1B1718] placeholder:text-[#9B8E94] mibi-tabular focus:outline-none focus:border-[#1B1718]"
                      />
                    )}
                    <label className="h-8 px-3.5 rounded-full bg-[#FCEBF2] border border-[#E9C1D3] text-[12px] font-semibold text-[#1B1718] inline-flex items-center cursor-pointer hover:bg-[#F9D5E4] transition-colors">
                      <span>
                        {busy
                          ? 'Subiendo...'
                          : tieneComp
                            ? 'Reemplazar archivo'
                            : 'Adjuntar comprobante'}
                      </span>
                      <input
                        type="file"
                        accept=".jpg,.jpeg,.png,.webp,.pdf"
                        disabled={busy}
                        className="sr-only"
                        onChange={(e) => {
                          const f = e.target.files?.[0] ?? null;
                          e.currentTarget.value = '';
                          void handleUpload(ch, f);
                        }}
                      />
                    </label>
                  </div>
                )}
              </div>

              {!puedeSubir && !tieneComp && (
                <span className="text-[11px] text-[#76686F]">Sin archivo adjunto</span>
              )}
            </div>

            {errorById[ch.id] && (
              <p role="alert" className="text-[12px] text-[#991B1B]">
                {errorById[ch.id]}
              </p>
            )}
            {okById[ch.id] && (
              <p aria-live="polite" className="text-[12px] text-[#14532D]">
                {okById[ch.id]}
              </p>
            )}
          </div>
        );
      })}
    </div>
  );
}
