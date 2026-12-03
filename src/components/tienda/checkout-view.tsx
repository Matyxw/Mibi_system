'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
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
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
      <div className="pb-6 border-b border-[#E6E6E6] flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <h1 className="mibi-serif text-[30px] sm:text-[34px] font-normal leading-[1.06] tracking-[-0.015em] text-[#111111] mibi-tabular">
          Pedido #{pedidoInicial.numeroPedido}
        </h1>
        <span
          className={`text-[12px] font-normal ${
            completado || esCuentaCorriente ? 'text-[#14532D]' : 'text-[#525252]'
          }`}
        >
          {completado
            ? 'Pago acreditado · En preparación'
            : esCuentaCorriente
              ? 'Registrado en Cuenta corriente'
              : `Pendiente de pago · ${cliente.nombreFantasia}`}
        </span>
      </div>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Columna principal */}
        <div className="lg:col-span-7 space-y-6">
          {completado || esCuentaCorriente ? (
            <div className="space-y-6">
              <div className="p-6 bg-[#F4F9F6] border border-[#E6E6E6] space-y-2 text-[13px] text-[#111111]">
                <p>
                  {completado
                    ? 'Acreditamos tu pago correctamente y derivamos el pedido a depósito para armado.'
                    : 'Tu pedido quedó confirmado bajo cuenta corriente habilitada y pasó a armado.'}
                </p>
                <p className="text-[#525252]">
                  Podés consultar el avance del armado y la guía de despacho desde Mis pedidos.
                </p>
              </div>

              <div className="flex flex-wrap gap-4 items-center">
                <Link
                  href="/tienda/mi-cuenta"
                  className="h-12 px-7 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] font-normal inline-flex items-center hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
                >
                  Ver en Mis pedidos
                </Link>
                <Link
                  href="/tienda"
                  className="text-[12px] text-[#111111] underline underline-offset-4 hover:text-[#525252]"
                >
                  Volver a la colección
                </Link>
              </div>
            </div>
          ) : pagoActivo ? (
            <div className="space-y-6">
              {todosPagos.length > 1 && (
                <div className="border-b border-[#E6E6E6] pb-4 space-y-2 text-[12px] mibi-tabular">
                  <p className="text-[#111111]">
                    Tramo {pagoActivo.tramoNumero} de {pagoActivo.tramosTotales} ·{' '}
                    {formatARS(pagoActivo.monto)}
                  </p>
                  <div className="divide-y divide-[#F0F0F0]">
                    {todosPagos.map((tr) => {
                      const isDone = tr.estado === 'APROBADO';
                      const isActive = tr.id === pagoActivo.id;
                      return (
                        <div
                          key={tr.id}
                          className={`py-2 flex items-center justify-between ${
                            isDone
                              ? 'text-[#14532D]'
                              : isActive
                                ? 'text-[#111111]'
                                : 'text-[#767676]'
                          }`}
                        >
                          <span>
                            Tramo {tr.tramoNumero} · {formatARS(tr.monto)}
                          </span>
                          <span>
                            {isDone ? 'Acreditado' : isActive ? 'Activo' : 'Pendiente'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {pagoActivo.metodo === 'QR_MODO' ? (
                <div className="flex flex-col sm:flex-row gap-8 items-start">
                  <div className="bg-white border border-[#111111] p-5 shrink-0">
                    {pagoActivo.estado === 'EXPIRADO' ? (
                      <div className="w-52 h-52 flex flex-col items-center justify-center text-center space-y-3">
                        <p className="text-[12px] text-[#991B1B]">Este QR venció.</p>
                        <button
                          type="button"
                          disabled={actionBusy}
                          onClick={handleRegenerarQr}
                          className="h-10 px-5 bg-[#111111] text-white text-[11px] uppercase tracking-[0.1em] hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
                        >
                          Generar nuevo QR
                        </button>
                      </div>
                    ) : qrImgSrc ? (
                      <img
                        src={qrImgSrc}
                        alt={`Código QR tramo ${pagoActivo.tramoNumero}`}
                        className="w-52 h-52 bg-white block"
                      />
                    ) : (
                      <div className="w-52 h-52 flex items-center justify-center text-[12px] text-[#767676]">
                        Preparando QR...
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    <div>
                      <p className="text-[11px] uppercase tracking-[0.08em] text-[#767676]">
                        Importe a abonar
                      </p>
                      <p className="text-[24px] font-normal text-[#111111] mibi-tabular mt-1">
                        {formatARS(pagoActivo.monto)}
                      </p>
                    </div>

                    {pagoActivo.expiraAt && pagoActivo.estado === 'PENDIENTE' && (
                      <p className="text-[12px] text-[#525252] mibi-tabular">
                        Vence en {formatCountdown(msRestantes)}
                      </p>
                    )}

                    <p className="text-[13px] text-[#525252] leading-[1.6]">
                      Escaneá el QR desde tu app bancaria o MODO. La acreditación se refleja
                      automáticamente en esta página.
                    </p>

                    {pagoActivo.deepLink && pagoActivo.estado === 'PENDIENTE' && (
                      <a
                        href={pagoActivo.deepLink}
                        className="inline-flex items-center justify-center h-11 px-6 border border-[#111111] bg-white text-[11px] uppercase tracking-[0.1em] text-[#111111] hover:bg-[#F7F6F4] transition-colors"
                      >
                        Abrir app bancaria / MODO
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-6 border border-[#E6E6E6] bg-[#F7F6F4] space-y-4">
                  <p className="text-[14px] text-[#111111] mibi-tabular">
                    Pago con tarjeta en 1 cuota ({formatARS(pagoActivo.monto)})
                  </p>
                  <p className="text-[13px] text-[#525252]">
                    Tu mercadería está reservada. Continuá en la pasarela para finalizar el pago.
                  </p>
                  {pagoActivo.checkoutUrl && (
                    <a
                      href={pagoActivo.checkoutUrl}
                      className="inline-flex items-center justify-center h-11 px-7 bg-[#111111] text-white text-[12px] uppercase tracking-[0.12em] hover:bg-[#F4B6CE] hover:text-[#111111] transition-colors duration-200"
                    >
                      Ir a pagar con tarjeta
                    </a>
                  )}
                </div>
              )}

              {errorMsg && (
                <p className="text-[12px] text-[#991B1B] bg-[#FDF5F5] border border-[#E6E6E6] px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              <div className="pt-4 border-t border-[#E6E6E6] flex flex-wrap items-center justify-between gap-4 text-[12px]">
                <button
                  type="button"
                  onClick={() => void consultarEstado(pagoActivo.id)}
                  className="text-[#111111] underline underline-offset-4 hover:text-[#525252]"
                >
                  Actualizar estado
                </button>

                {simuladorDisponible &&
                  pagoActivo.proveedor === 'SIMULADOR' &&
                  pagoActivo.estado === 'PENDIENTE' && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleSimularPago}
                      className="px-4 py-2 border border-[#14532D] bg-[#F4F9F6] text-[#14532D] text-[11px]"
                    >
                      {actionBusy ? 'Procesando...' : 'Simular acreditación (entorno local)'}
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <p className="text-[13px] text-[#525252]">
              No hay tramos pendientes para este pedido. Verificá el estado en Mis pedidos.
            </p>
          )}
        </div>

        {/* Resumen */}
        <aside className="lg:col-span-5 border border-[#E6E6E6] bg-[#F7F6F4] p-6 space-y-5">
          <p className="text-[11px] uppercase tracking-[0.08em] text-[#767676]">
            Resumen del pedido
          </p>

          <div className="bg-white border border-[#E6E6E6] divide-y divide-[#F0F0F0] px-4">
            {pedidoInicial.lineas.map((l) => (
              <div key={l.idLinea} className="py-3 flex justify-between gap-3 text-[12px]">
                <div className="min-w-0">
                  <p className="text-[#111111] truncate">{l.nombreProducto}</p>
                  <p className="text-[11px] text-[#767676] mibi-tabular">{l.cantidadTotal} u.</p>
                </div>
                <span className="text-[#111111] mibi-tabular shrink-0">
                  {formatARS(l.precioUnitarioNeto * l.cantidadTotal)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-[12px] mibi-tabular text-[#525252]">
            <div className="flex justify-between">
              <span>Neto gravado</span>
              <span className="text-[#111111]">{formatARS(pedidoInicial.baseImponible)}</span>
            </div>
            <div className="flex justify-between">
              <span>IVA 21%</span>
              <span className="text-[#111111]">{formatARS(pedidoInicial.iva21)}</span>
            </div>
            <div className="flex justify-between font-medium text-[#111111] pt-2 border-t border-[#E6E6E6] text-[14px]">
              <span>Total facturado</span>
              <span>{formatARS(pedidoEstado.totalFacturado)}</span>
            </div>
            <div className="flex justify-between text-[#14532D] pt-1">
              <span>Abonado</span>
              <span>{formatARS(pedidoEstado.montoAbonado)}</span>
            </div>
            <div className="flex justify-between text-[#111111]">
              <span>Saldo pendiente</span>
              <span>{formatARS(pedidoEstado.saldoPendiente)}</span>
            </div>
          </div>

          <p className="pt-3 border-t border-[#E6E6E6] text-[11px] text-[#767676] leading-[1.5]">
            El stock de tus talles queda reservado para este pedido durante el plazo de
            acreditación.
          </p>
        </aside>
      </div>
    </div>
  );
}
