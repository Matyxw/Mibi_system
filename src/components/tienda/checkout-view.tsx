'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Check, Clock, ExternalLink, RefreshCw, ShieldCheck } from 'lucide-react';
import { formatARS } from '@/lib/finanzas';
import { requestTiendaData } from '@/lib/tienda-client';
import type { ClientePublicoDTO, PagoOnlineRecord, Pedido } from '@/lib/types';

interface CheckoutViewProps {
  cliente: ClientePublicoDTO;
  pedidoInicial: Pedido;
  pagosIniciales: PagoOnlineRecord[];
  tramoActivoInicial: PagoOnlineRecord | null;
  qrSvgInicial: string;
  simuladorDisponible: boolean;
}

const formatCountdown = (msRemaining: number): string => {
  if (msRemaining <= 0) return '00:00';
  const totalSec = Math.floor(msRemaining / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
};

export function CheckoutView({
  cliente,
  pedidoInicial,
  pagosIniciales,
  tramoActivoInicial,
  qrSvgInicial,
  simuladorDisponible
}: CheckoutViewProps) {
  const [pedidoEstado, setPedidoEstado] = useState({
    estadoPago: pedidoInicial.estadoPago,
    montoAbonado: pedidoInicial.montoAbonado,
    saldoPendiente: pedidoInicial.saldoPendiente,
    totalFacturado: pedidoInicial.totalFacturado
  });
  const [todosPagos, setTodosPagos] = useState<PagoOnlineRecord[]>(pagosIniciales);
  const [pagoActivo, setPagoActivo] = useState<PagoOnlineRecord | null>(tramoActivoInicial);
  const [qrSvg, setQrSvg] = useState<string>(qrSvgInicial);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const consultarEstado = useCallback(async (pagoId: string) => {
    const res = await requestTiendaData<{
      pago: PagoOnlineRecord;
      pedido: {
        estadoPago: Pedido['estadoPago'];
        montoAbonado: number;
        saldoPendiente: number;
        totalFacturado: number;
      };
      todosPagos: PagoOnlineRecord[];
      tramoSiguiente: PagoOnlineRecord | null;
      qrSvg: string;
    }>(`/api/tienda/pagos/${pagoId}/estado`, { method: 'GET' });

    if (!res.ok || !res.data) return;

    setPedidoEstado({
      estadoPago: res.data.pedido.estadoPago,
      montoAbonado: res.data.pedido.montoAbonado,
      saldoPendiente: res.data.pedido.saldoPendiente,
      totalFacturado: res.data.pedido.totalFacturado
    });
    setTodosPagos(res.data.todosPagos);

    if (res.data.pago.estado === 'APROBADO' && res.data.tramoSiguiente) {
      setPagoActivo(res.data.tramoSiguiente);
      const nextRes = await requestTiendaData<{
        pago: PagoOnlineRecord;
        qrSvg: string;
      }>(`/api/tienda/pagos/${res.data.tramoSiguiente.id}/estado`, { method: 'GET' });
      if (nextRes.ok && nextRes.data) {
        setPagoActivo(nextRes.data.pago);
        setQrSvg(nextRes.data.qrSvg);
      }
    } else {
      setPagoActivo(res.data.pago);
      if (res.data.qrSvg) setQrSvg(res.data.qrSvg);
    }
  }, []);

  useEffect(() => {
    if (pedidoEstado.estadoPago === 'Pagado') return;
    if (!pagoActivo || pagoActivo.estado !== 'PENDIENTE') return;

    const timer = window.setInterval(() => {
      void consultarEstado(pagoActivo.id);
    }, 3000);

    return () => window.clearInterval(timer);
  }, [pedidoEstado.estadoPago, pagoActivo, consultarEstado]);

  const handleRegenerarQr = async () => {
    if (!pagoActivo || actionBusy) return;
    setActionBusy(true);
    setErrorMsg('');

    const res = await requestTiendaData<{
      pago: PagoOnlineRecord;
      qrSvg: string;
    }>(`/api/tienda/pagos/${pagoActivo.id}/regenerar`, {
      method: 'POST',
      body: {}
    });

    setActionBusy(false);
    if (!res.ok || !res.data) {
      setErrorMsg(res.error ?? 'No pudimos generar un nuevo QR en este momento.');
      return;
    }

    setPagoActivo(res.data.pago);
    setQrSvg(res.data.qrSvg);
    void consultarEstado(res.data.pago.id);
  };

  const handleSimularPago = async () => {
    if (!pagoActivo || actionBusy) return;
    setActionBusy(true);
    setErrorMsg('');

    const res = await requestTiendaData(`/api/tienda/pagos/${pagoActivo.id}/simular`, {
      method: 'POST',
      body: { estado: 'APROBADO' }
    });

    if (!res.ok) {
      setErrorMsg(res.error ?? 'No se pudo completar la prueba de acreditación.');
      setActionBusy(false);
      return;
    }

    await consultarEstado(pagoActivo.id);
    setActionBusy(false);
  };

  const qrImgSrc = useMemo(() => {
    if (!qrSvg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`;
  }, [qrSvg]);

  const msRestantes = pagoActivo?.expiraAt ? Math.max(0, pagoActivo.expiraAt - nowMs) : 0;
  const completado = pedidoEstado.estadoPago === 'Pagado';
  const esCuentaCorriente =
    !completado &&
    pedidoInicial.medioPago === 'Sin pagar' &&
    (todosPagos.length === 0 || todosPagos.every((p) => p.metodo === 'CUENTA_CORRIENTE'));

  return (
    <div className="max-w-[1100px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Columna principal */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-[4px] border border-[#EAE7E3] bg-white p-6 sm:p-8 space-y-6">
            <div className="space-y-1.5 border-b border-[#EAE7E3] pb-5">
              <p className="sr-eyebrow text-[#46464D]">
                Pedido #{pedidoInicial.numeroPedido} · {cliente.nombreFantasia}
              </p>
              <h1 className="text-[24px] font-medium sr-display-title text-[#111113]">
                {completado
                  ? 'Pago acreditado · Pedido confirmado'
                  : esCuentaCorriente
                    ? 'Pedido registrado en Cuenta Corriente'
                    : 'Completar pago del pedido mayorista'}
              </h1>
            </div>

            {completado || esCuentaCorriente ? (
              <div className="space-y-4">
                <div className="p-5 rounded-[4px] border border-[#14532D] bg-[#ECFDF5] flex items-start gap-3">
                  <div className="w-8 h-8 rounded-[3px] bg-[#14532D] text-white inline-flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4" />
                  </div>
                  <div className="space-y-1 text-[13px] text-[#111113]">
                    <p className="font-semibold">
                      {completado
                        ? 'Acreditamos tu pago correctamente y derivamos el pedido a depósito.'
                        : 'El pedido quedó confirmado bajo tu línea de Cuenta Corriente y ya pasó a preparación.'}
                    </p>
                    <p className="text-[#46464D]">
                      Podés seguir el avance del armado y consultar la guía de transporte desde
                      Mis Pedidos.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <Link href="/tienda/mi-cuenta" className="sr-btn-pink">
                    <span>Ver seguimiento en Mis Pedidos</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link href="/tienda" className="sr-btn-outline">
                    Volver al showroom
                  </Link>
                </div>
              </div>
            ) : pagoActivo ? (
              <div className="space-y-6">
                {todosPagos.length > 1 && (
                  <div className="rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-semibold text-[#111113]">
                        Pago en {todosPagos.length} tramos QR secuenciales
                      </span>
                      <span className="sr-mono font-semibold text-[#46464D]">
                        Tramo {pagoActivo.tramoNumero} / {pagoActivo.tramosTotales}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {todosPagos.map((tr) => {
                        const isDone = tr.estado === 'APROBADO';
                        const isActive = tr.id === pagoActivo.id;
                        return (
                          <div
                            key={tr.id}
                            className={`px-3 py-2 rounded-[3px] border sr-mono text-[11px] ${
                              isDone
                                ? 'bg-[#ECFDF5] border-[#14532D] text-[#14532D] font-semibold'
                                : isActive
                                  ? 'bg-[#F4B6CE] border-[#111113] text-[#111113] font-semibold'
                                  : 'bg-white border-[#EAE7E3] text-[#6E6E77]'
                            }`}
                          >
                            <div className="flex items-center justify-between">
                              <span>Tramo {tr.tramoNumero}</span>
                              {isDone && <Check className="w-3.5 h-3.5" />}
                            </div>
                            <p className="mt-0.5">{formatARS(tr.monto)}</p>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {pagoActivo.metodo === 'QR_MODO' ? (
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-6 items-center">
                    <div className="sm:col-span-6 flex flex-col items-center justify-center p-5 rounded-[4px] bg-[#FDF2F7] border border-[#F0D4E0]">
                      {pagoActivo.estado === 'EXPIRADO' ? (
                        <div className="py-10 text-center space-y-3">
                          <p className="text-[13px] font-semibold text-[#991B1B]">
                            Este código QR venció.
                          </p>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRegenerarQr}
                            className="sr-btn-pink text-[12px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Generar nuevo código QR</span>
                          </button>
                        </div>
                      ) : qrImgSrc ? (
                        <img
                          src={qrImgSrc}
                          alt={`Código QR tramo ${pagoActivo.tramoNumero}`}
                          className="w-56 h-56 bg-white p-2.5 border border-[#EAE7E3] rounded-none"
                        />
                      ) : (
                        <div className="w-56 h-56 bg-white border border-[#EAE7E3] flex items-center justify-center sr-mono text-[12px] text-[#6E6E77]">
                          Preparando QR...
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-6 space-y-4">
                      <div>
                        <p className="sr-eyebrow text-[#46464D]">Importe de este tramo</p>
                        <p className="sr-mono text-[26px] font-semibold text-[#111113]">
                          {formatARS(pagoActivo.monto)}
                        </p>
                      </div>

                      {pagoActivo.expiraAt && pagoActivo.estado === 'PENDIENTE' && (
                        <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7] sr-mono text-[11px] font-semibold text-[#111113]">
                          <Clock className="w-3.5 h-3.5 text-[#46464D]" />
                          <span>Reserva activa: {formatCountdown(msRestantes)}</span>
                        </div>
                      )}

                      <p className="text-[13px] text-[#46464D] leading-relaxed">
                        Escaneá el QR desde tu app bancaria o MODO. La acreditación se detecta
                        automáticamente en esta pantalla.
                      </p>

                      {pagoActivo.deepLink && pagoActivo.estado === 'PENDIENTE' && (
                        <a
                          href={pagoActivo.deepLink}
                          className="sr-btn-outline w-full text-[12px]"
                        >
                          <span>Abrir app bancaria / MODO</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 p-5 rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7]">
                    <p className="text-[14px] font-semibold text-[#111113]">
                      Pago en 1 cuota con tarjeta ({formatARS(pagoActivo.monto)})
                    </p>
                    <p className="text-[13px] text-[#46464D]">
                      Tu reserva de mercadería está activa. Continuá en la pasarela segura para
                      finalizar la autorización.
                    </p>
                    {pagoActivo.checkoutUrl && (
                      <a href={pagoActivo.checkoutUrl} className="sr-btn-pink inline-flex">
                        <span>Ir a pagar con tarjeta</span>
                        <ArrowRight className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}

                {errorMsg && (
                  <p className="text-[12px] text-[#991B1B] bg-[#FEE2E2] border border-[#FECACA] rounded-[3px] px-3.5 py-2.5">
                    {errorMsg}
                  </p>
                )}

                <div className="pt-4 border-t border-[#EAE7E3] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void consultarEstado(pagoActivo.id)}
                    className="text-[12px] font-semibold text-[#111113] underline decoration-[#F4B6CE] decoration-2 underline-offset-4 inline-flex items-center gap-1.5"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    <span>Actualizar estado ahora</span>
                  </button>

                  {simuladorDisponible &&
                    pagoActivo.proveedor === 'SIMULADOR' &&
                    pagoActivo.estado === 'PENDIENTE' && (
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={handleSimularPago}
                        className="px-4 py-2 rounded-[3px] border border-[#14532D] bg-[#ECFDF5] text-[#14532D] sr-mono text-[11px] font-semibold"
                      >
                        {actionBusy ? 'Procesando...' : 'Simular acreditación (entorno local)'}
                      </button>
                    )}
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-[#46464D]">
                No encontramos tramos pendientes para este pedido. Podés verificarlo desde Mis
                Pedidos.
              </p>
            )}
          </div>
        </div>

        {/* Resumen */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 space-y-4">
            <p className="sr-eyebrow text-[#46464D]">
              Resumen del Pedido #{pedidoInicial.numeroPedido}
            </p>

            <div className="divide-y divide-[#EAE7E3] rounded-[3px] border border-[#EAE7E3] bg-white px-4">
              {pedidoInicial.lineas.map((l) => (
                <div key={l.idLinea} className="py-3 flex justify-between gap-3 text-[12px]">
                  <div className="min-w-0">
                    <p className="font-medium text-[#111113] truncate">{l.nombreProducto}</p>
                    <p className="sr-mono text-[11px] text-[#6E6E77]">{l.cantidadTotal} u.</p>
                  </div>
                  <span className="font-semibold text-[#111113] sr-mono shrink-0">
                    {formatARS(l.precioUnitarioNeto * l.cantidadTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-[12px] sr-mono">
              <div className="flex justify-between text-[#46464D]">
                <span>Neto gravado</span>
                <span>{formatARS(pedidoInicial.baseImponible)}</span>
              </div>
              <div className="flex justify-between text-[#46464D]">
                <span>IVA (21%)</span>
                <span>{formatARS(pedidoInicial.iva21)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#111113] pt-2 border-t border-[#EAE7E3]">
                <span>Total facturado</span>
                <span>{formatARS(pedidoEstado.totalFacturado)}</span>
              </div>
              <div className="flex justify-between text-[#14532D] font-semibold">
                <span>Abonado acreditado</span>
                <span>{formatARS(pedidoEstado.montoAbonado)}</span>
              </div>
              <div className="flex justify-between font-semibold text-[#111113]">
                <span>Saldo pendiente</span>
                <span>{formatARS(pedidoEstado.saldoPendiente)}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-[#F0D4E0] flex items-start gap-2.5 text-[12px] text-[#46464D]">
              <ShieldCheck className="w-4 h-4 text-[#111113] shrink-0 mt-0.5" />
              <span>
                El stock de tus talles queda reservado exclusivamente para este pedido durante el
                plazo de acreditación.
              </span>
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
