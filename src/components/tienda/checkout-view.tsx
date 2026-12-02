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
    <div className="max-w-[1060px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-12">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        {/* Columna principal */}
        <div className="lg:col-span-7 space-y-6">
          <div className="rounded-[28px] bg-white p-6 sm:p-8 space-y-6 shadow-[0_16px_40px_-16px_rgba(234,176,200,0.5)]">
            <div className="space-y-1.5 border-b border-[rgba(234,176,200,0.28)] pb-5">
              <p className="mibi-eyebrow text-[#52525B]">
                Pedido #{pedidoInicial.numeroPedido} · {cliente.nombreFantasia}
              </p>
              <h1 className="text-[24px] font-bold mibi-display-title text-[#18181B]">
                {completado
                  ? 'Pago acreditado · Pedido confirmado'
                  : esCuentaCorriente
                    ? 'Pedido registrado en Cuenta Corriente'
                    : 'Completar pago del pedido mayorista'}
              </h1>
            </div>

            {completado || esCuentaCorriente ? (
              <div className="space-y-4">
                <div className="p-5 rounded-[24px] bg-[#DCFCE7] flex items-start gap-3">
                  <div className="w-8 h-8 rounded-full bg-[#15803D] text-white inline-flex items-center justify-center shrink-0">
                    <Check className="w-4 h-4" />
                  </div>
                  <div className="space-y-1 text-[13px] text-[#18181B]">
                    <p className="font-bold">
                      {completado
                        ? 'Acreditamos tu pago correctamente y derivamos el pedido a depósito.'
                        : 'El pedido quedó confirmado bajo tu línea de Cuenta Corriente y ya pasó a preparación.'}
                    </p>
                    <p className="text-[#52525B]">
                      Podés seguir el avance del armado y consultar la guía de transporte desde tu
                      panel de pedidos.
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap gap-3 pt-2">
                  <Link href="/tienda/mi-cuenta" className="mibi-btn-primary">
                    <span>Ver seguimiento en Mis Pedidos</span>
                    <ArrowRight className="w-4 h-4" />
                  </Link>
                  <Link href="/tienda" className="mibi-btn-secondary">
                    Volver al catálogo
                  </Link>
                </div>
              </div>
            ) : pagoActivo ? (
              <div className="space-y-6">
                {todosPagos.length > 1 && (
                  <div className="rounded-2xl bg-[#FDF5F8] p-4 space-y-2.5">
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-bold text-[#18181B]">
                        Pago en {todosPagos.length} tramos QR secuenciales
                      </span>
                      <span className="mibi-tabular font-semibold text-[#52525B]">
                        Tramo activo {pagoActivo.tramoNumero} de {pagoActivo.tramosTotales}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      {todosPagos.map((tr) => {
                        const isDone = tr.estado === 'APROBADO';
                        const isActive = tr.id === pagoActivo.id;
                        return (
                          <div
                            key={tr.id}
                            className={`px-3 py-2 rounded-2xl text-[12px] mibi-tabular ${
                              isDone
                                ? 'bg-[#DCFCE7] text-[#15803D] font-semibold'
                                : isActive
                                  ? 'bg-[#EAB0C8] text-white font-bold'
                                  : 'bg-white text-[#71717A]'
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
                    <div className="sm:col-span-6 flex flex-col items-center justify-center p-5 rounded-[24px] bg-[#FDF5F8] border-2 border-[#EAB0C8]">
                      {pagoActivo.estado === 'EXPIRADO' ? (
                        <div className="py-10 text-center space-y-3">
                          <p className="text-[13px] font-semibold text-[#B91C1C]">
                            Este código QR venció.
                          </p>
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRegenerarQr}
                            className="mibi-btn-primary text-[12px]"
                          >
                            <RefreshCw className="w-3.5 h-3.5" />
                            <span>Generar nuevo código QR</span>
                          </button>
                        </div>
                      ) : qrImgSrc ? (
                        <img
                          src={qrImgSrc}
                          alt={`Código QR tramo ${pagoActivo.tramoNumero}`}
                          className="w-56 h-56 bg-white p-2.5 rounded-none"
                        />
                      ) : (
                        <div className="w-56 h-56 bg-white flex items-center justify-center text-[12px] text-[#71717A]">
                          Preparando QR...
                        </div>
                      )}
                    </div>

                    <div className="sm:col-span-6 space-y-4">
                      <div>
                        <p className="mibi-eyebrow text-[#52525B]">Importe de este tramo</p>
                        <p className="text-[28px] font-bold text-[#18181B] mibi-tabular">
                          {formatARS(pagoActivo.monto)}
                        </p>
                      </div>

                      {pagoActivo.expiraAt && pagoActivo.estado === 'PENDIENTE' && (
                        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#FDF5F8] text-[12px] font-semibold text-[#18181B] mibi-tabular">
                          <Clock className="w-3.5 h-3.5 text-[#52525B]" />
                          <span>Reserva activa por {formatCountdown(msRestantes)}</span>
                        </div>
                      )}

                      <p className="text-[13px] text-[#52525B] leading-relaxed">
                        Escaneá el QR desde tu app bancaria o MODO. La acreditación se detecta
                        automáticamente en esta pantalla.
                      </p>

                      {pagoActivo.deepLink && pagoActivo.estado === 'PENDIENTE' && (
                        <a
                          href={pagoActivo.deepLink}
                          className="mibi-btn-secondary w-full text-[12px]"
                        >
                          <span>Abrir app bancaria / MODO</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4 p-5 rounded-[24px] bg-[#FDF5F8]">
                    <p className="text-[14px] font-bold text-[#18181B]">
                      Pago en 1 cuota con tarjeta ({formatARS(pagoActivo.monto)})
                    </p>
                    <p className="text-[13px] text-[#52525B]">
                      Tu reserva de mercadería está activa. Continuá en la pasarela segura para
                      finalizar la autorización con tarjeta.
                    </p>
                    {pagoActivo.checkoutUrl && (
                      <a href={pagoActivo.checkoutUrl} className="mibi-btn-primary inline-flex">
                        <span>Ir a pagar con tarjeta</span>
                        <ArrowRight className="w-4 h-4" />
                      </a>
                    )}
                  </div>
                )}

                {errorMsg && (
                  <p className="text-[12px] text-[#B91C1C] bg-[#FEE2E2] rounded-2xl px-3.5 py-2.5">
                    {errorMsg}
                  </p>
                )}

                <div className="pt-4 border-t border-[rgba(234,176,200,0.28)] flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    onClick={() => void consultarEstado(pagoActivo.id)}
                    className="text-[12px] font-bold text-[#18181B] underline decoration-[#EAB0C8] decoration-2 underline-offset-4 inline-flex items-center gap-1.5"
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
                        className="px-4 py-2 bg-[#DCFCE7] text-[#15803D] text-[12px] font-bold rounded-full"
                      >
                        {actionBusy ? 'Procesando...' : 'Simular acreditación (entorno local)'}
                      </button>
                    )}
                </div>
              </div>
            ) : (
              <p className="text-[13px] text-[#52525B]">
                No encontramos tramos pendientes para este pedido. Podés verificarlo desde Mis
                Pedidos.
              </p>
            )}
          </div>
        </div>

        {/* Resumen */}
        <aside className="lg:col-span-5 space-y-4">
          <div className="rounded-[28px] bg-[#FDF5F8] p-6 space-y-4">
            <p className="mibi-eyebrow text-[#52525B]">
              Resumen del Pedido #{pedidoInicial.numeroPedido}
            </p>

            <div className="divide-y divide-[rgba(234,176,200,0.25)] rounded-2xl bg-white px-4">
              {pedidoInicial.lineas.map((l) => (
                <div key={l.idLinea} className="py-3 flex justify-between gap-3 text-[12px]">
                  <div className="min-w-0">
                    <p className="font-semibold text-[#18181B] truncate">{l.nombreProducto}</p>
                    <p className="text-[#71717A] mibi-tabular">{l.cantidadTotal} u.</p>
                  </div>
                  <span className="font-bold text-[#18181B] mibi-tabular shrink-0">
                    {formatARS(l.precioUnitarioNeto * l.cantidadTotal)}
                  </span>
                </div>
              ))}
            </div>

            <div className="space-y-1.5 text-[13px] mibi-tabular">
              <div className="flex justify-between text-[#52525B]">
                <span>Neto gravado</span>
                <span>{formatARS(pedidoInicial.baseImponible)}</span>
              </div>
              <div className="flex justify-between text-[#52525B]">
                <span>IVA (21%)</span>
                <span>{formatARS(pedidoInicial.iva21)}</span>
              </div>
              <div className="flex justify-between font-bold text-[#18181B] pt-2 border-t border-[rgba(234,176,200,0.35)]">
                <span>Total facturado</span>
                <span>{formatARS(pedidoEstado.totalFacturado)}</span>
              </div>
              <div className="flex justify-between text-[#15803D] font-semibold">
                <span>Abonado acreditado</span>
                <span>{formatARS(pedidoEstado.montoAbonado)}</span>
              </div>
              <div className="flex justify-between font-bold text-[#18181B]">
                <span>Saldo pendiente</span>
                <span>{formatARS(pedidoEstado.saldoPendiente)}</span>
              </div>
            </div>

            <div className="pt-3 border-t border-[rgba(234,176,200,0.35)] flex items-start gap-2.5 text-[12px] text-[#52525B]">
              <ShieldCheck className="w-4 h-4 text-[#18181B] shrink-0 mt-0.5" />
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
