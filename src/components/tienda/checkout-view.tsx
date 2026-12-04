'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { formatARS } from '@/lib/finanzas';
import { buildWhatsappCommercialUrl, requestTiendaData } from '@/lib/tienda-client';
import type {
  ClientePublicoDTO,
  PagoOnlineRecord,
  Pedido,
  TiendaConfigRecord
} from '@/lib/types';
import { generarMensajeChequesDeclaradosClienteWhatsApp } from '@/lib/whatsapp';
import { ChequesDeclaradosPanel } from './cheques-declarados-panel';

interface CheckoutViewProps {
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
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
  config,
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
  const [puedeRegenerar, setPuedeRegenerar] = useState<boolean>(
    tramoActivoInicial?.estado === 'EXPIRADO'
  );
  const [qrSvg, setQrSvg] = useState<string>(qrSvgInicial);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [actionBusy, setActionBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const mountedRef = useRef(true);
  const inFlightPollRef = useRef(false);
  const pollSeqRef = useRef(0);
  const expiryTriggeredPagoIdRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const consultarEstado = useCallback(async (pagoId: string, opts?: { force?: boolean }) => {
    if (!opts?.force && inFlightPollRef.current) return;
    inFlightPollRef.current = true;
    const seq = ++pollSeqRef.current;

    try {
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
        puedeRegenerar?: boolean;
        qrSvg: string;
      }>(`/api/tienda/pagos/${pagoId}/estado`, { method: 'GET' });

      if (!mountedRef.current || seq !== pollSeqRef.current) return;
      if (!res.ok || !res.data) return;

      setPedidoEstado({
        estadoPago: res.data.pedido.estadoPago,
        montoAbonado: res.data.pedido.montoAbonado,
        saldoPendiente: res.data.pedido.saldoPendiente,
        totalFacturado: res.data.pedido.totalFacturado
      });
      setTodosPagos(res.data.todosPagos);
      setPuedeRegenerar(Boolean(res.data.puedeRegenerar));

      if (res.data.pago.estado === 'APROBADO' && res.data.tramoSiguiente) {
        setPagoActivo(res.data.tramoSiguiente);
        const nextRes = await requestTiendaData<{
          pago: PagoOnlineRecord;
          puedeRegenerar?: boolean;
          qrSvg: string;
        }>(`/api/tienda/pagos/${res.data.tramoSiguiente.id}/estado`, { method: 'GET' });
        if (!mountedRef.current || seq !== pollSeqRef.current) return;
        if (nextRes.ok && nextRes.data) {
          setPagoActivo(nextRes.data.pago);
          setPuedeRegenerar(Boolean(nextRes.data.puedeRegenerar));
          setQrSvg(nextRes.data.qrSvg);
        }
      } else {
        setPagoActivo(res.data.pago);
        if (res.data.qrSvg) setQrSvg(res.data.qrSvg);
      }
    } finally {
      if (seq === pollSeqRef.current) {
        inFlightPollRef.current = false;
      }
    }
  }, []);

  useEffect(() => {
    if (pedidoEstado.estadoPago === 'Pagado') return;
    if (!pagoActivo || (pagoActivo.estado !== 'PENDIENTE' && pagoActivo.estado !== 'EXPIRADO')) {
      return;
    }

    if (pagoActivo.estado === 'EXPIRADO') {
      void consultarEstado(pagoActivo.id, { force: true });
      return;
    }

    const startOrStopPolling = () => {
      if (typeof document !== 'undefined' && document.visibilityState !== 'visible') {
        return null;
      }
      return window.setInterval(() => {
        if (typeof document !== 'undefined' && document.visibilityState !== 'visible') return;
        void consultarEstado(pagoActivo.id);
      }, 3000);
    };

    let timer = startOrStopPolling();
    const onVisibilityChange = () => {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        void consultarEstado(pagoActivo.id, { force: true });
        if (!timer) {
          timer = startOrStopPolling();
        }
      } else if (timer) {
        window.clearInterval(timer);
        timer = null;
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      if (timer) window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [pedidoEstado.estadoPago, pagoActivo?.id, pagoActivo?.estado, consultarEstado]);

  useEffect(() => {
    if (!pagoActivo || pagoActivo.estado !== 'PENDIENTE' || !pagoActivo.expiraAt) return;
    if (nowMs >= pagoActivo.expiraAt && expiryTriggeredPagoIdRef.current !== pagoActivo.id) {
      expiryTriggeredPagoIdRef.current = pagoActivo.id;
      void consultarEstado(pagoActivo.id, { force: true });
    }
  }, [pagoActivo, nowMs, consultarEstado]);

  const handleRegenerarQr = async () => {
    if (!pagoActivo || actionBusy) return;
    setActionBusy(true);
    setErrorMsg('');

    try {
      const res = await requestTiendaData<{
        pago: PagoOnlineRecord;
        qrSvg: string;
      }>(`/api/tienda/pagos/${pagoActivo.id}/regenerar`, {
        method: 'POST',
        body: {}
      });

      if (!mountedRef.current) return;
      if (!res.ok || !res.data) {
        setErrorMsg(res.error ?? 'No pudimos generar un nuevo QR en este momento.');
        return;
      }

      expiryTriggeredPagoIdRef.current = null;
      setPagoActivo(res.data.pago);
      setPuedeRegenerar(false);
      setQrSvg(res.data.qrSvg);
      await consultarEstado(res.data.pago.id, { force: true });
    } finally {
      if (mountedRef.current) setActionBusy(false);
    }
  };

  const handleSimularPago = async () => {
    if (!pagoActivo || actionBusy) return;
    setActionBusy(true);
    setErrorMsg('');

    try {
      const res = await requestTiendaData(`/api/tienda/pagos/${pagoActivo.id}/simular`, {
        method: 'POST',
        body: { estado: 'APROBADO' }
      });

      if (!mountedRef.current) return;
      if (!res.ok) {
        setErrorMsg(res.error ?? 'No se pudo completar la prueba de acreditación.');
        return;
      }

      await consultarEstado(pagoActivo.id, { force: true });
    } finally {
      if (mountedRef.current) setActionBusy(false);
    }
  };

  const qrImgSrc = useMemo(() => {
    if (!qrSvg) return '';
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qrSvg)}`;
  }, [qrSvg]);

  const msRestantes = pagoActivo?.expiraAt ? Math.max(0, pagoActivo.expiraAt - nowMs) : 0;
  const qrVencido = Boolean(
    pagoActivo &&
      (pagoActivo.estado === 'EXPIRADO' ||
        puedeRegenerar ||
        (pagoActivo.estado === 'PENDIENTE' && pagoActivo.expiraAt && nowMs >= pagoActivo.expiraAt))
  );
  const completado = pedidoEstado.estadoPago === 'Pagado';
  const chequesPedido = pedidoInicial.cheques ?? [];
  const esChequesDeclarados =
    !completado &&
    chequesPedido.length > 0 &&
    (pedidoInicial.medioPago === 'Cheque' ||
      todosPagos.some((p) => p.metodo === 'CHEQUE_ECHEQ'));
  const esCuentaCorriente =
    !completado &&
    !esChequesDeclarados &&
    pedidoInicial.medioPago === 'Sin pagar' &&
    (todosPagos.length === 0 || todosPagos.every((p) => p.metodo === 'CUENTA_CORRIENTE'));

  const whatsappChequesHref = useMemo(() => {
    if (!esChequesDeclarados) return '';
    const msg = generarMensajeChequesDeclaradosClienteWhatsApp({
      numeroPedido: pedidoInicial.numeroPedido,
      nombreFantasia: cliente.nombreFantasia,
      cheques: chequesPedido
    });
    return buildWhatsappCommercialUrl(config.whatsappComercial, msg);
  }, [esChequesDeclarados, pedidoInicial.numeroPedido, cliente.nombreFantasia, chequesPedido, config.whatsappComercial]);

  return (
    <div className="max-w-[960px] mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14">
      <div className="pb-6 border-b border-[#F2DCE6] flex flex-col sm:flex-row sm:items-baseline justify-between gap-2">
        <h1 className="mibi-display text-[32px] sm:text-[38px] font-medium leading-[1.06] tracking-[-0.015em] text-[#1B1718] mibi-tabular">
          Pedido #{pedidoInicial.numeroPedido}
        </h1>
        <span
          className={`text-[13px] font-semibold ${
            completado || esCuentaCorriente ? 'text-[#14532D]' : 'text-[#4E4348]'
          }`}
        >
          {completado
            ? 'Pago acreditado · En preparación'
            : esCuentaCorriente
              ? 'Registrado en Cuenta corriente'
              : esChequesDeclarados
                ? `Cheques declarados · Esperando recepción`
                : `Pendiente de pago · ${cliente.nombreFantasia}`}
        </span>
      </div>

      <div className="mt-10 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-start">
        {/* Columna principal */}
        <div className="lg:col-span-7 space-y-6">
          {esChequesDeclarados ? (
            <div className="space-y-6">
              <div className="p-6 rounded-[20px] bg-[#FFF4F8] border border-[#E9C1D3] space-y-2.5 text-[14px] text-[#1B1718]">
                <p className="font-semibold">
                  Registramos tu pedido #{pedidoInicial.numeroPedido} con {chequesPedido.length}{' '}
                  {chequesPedido.length === 1 ? 'cheque declarado' : 'cheques declarados'} y reservamos tu mercadería.
                </p>
                <p className="text-[13px] text-[#4E4348]">
                  Si emitiste ECHEQs a la orden de{' '}
                  <span className="font-semibold text-[#1B1718]">
                    {config.chequesRazonDestinatario || 'MIBI'}
                  </span>
                  {config.chequesCuitDestinatario
                    ? ` (CUIT ${config.chequesCuitDestinatario})`
                    : ''}
                  , o ya tenés foto de tus cheques físicos, adjuntalos abajo para acelerar el pase a armado.
                </p>
              </div>

              <div className="space-y-3">
                <h2 className="mibi-display text-[20px] font-medium text-[#1B1718]">
                  Comprobantes de tus cheques ({chequesPedido.length})
                </h2>
                <ChequesDeclaradosPanel cheques={chequesPedido} />
              </div>

              <div className="flex flex-wrap gap-3 items-center pt-1">
                {whatsappChequesHref && (
                  <a
                    href={whatsappChequesHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="h-11 px-6 rounded-full bg-[#F3FAF6] border border-[#D4EBD9] text-[13px] font-semibold text-[#14532D] inline-flex items-center hover:opacity-90"
                  >
                    Avisar por WhatsApp que envié los cheques
                  </a>
                )}
                <Link
                  href="/tienda/mi-cuenta"
                  className="mibi-btn-pink-sweep h-11 px-6 rounded-full text-[13px] inline-flex items-center"
                >
                  <span>Ir a Mis pedidos</span>
                </Link>
                <Link
                  href="/tienda"
                  className="text-[13px] font-semibold text-[#1B1718] underline underline-offset-4 hover:text-[#4E4348]"
                >
                  Volver a la colección
                </Link>
              </div>
            </div>
          ) : completado || esCuentaCorriente ? (
            <div className="space-y-6">
              <div className="p-6 rounded-[18px] bg-[#F3FAF6] border border-[#D4EBD9] space-y-2 text-[14px] text-[#1B1718]">
                <p className="font-semibold">
                  {completado
                    ? 'Acreditamos tu pago correctamente y derivamos el pedido a depósito para armado.'
                    : 'Tu pedido quedó confirmado bajo cuenta corriente habilitada y pasó a armado.'}
                </p>
                <p className="text-[13px] text-[#4E4348]">
                  Podés consultar el avance del armado y la guía de despacho desde Mis pedidos.
                </p>
              </div>

              <div className="flex flex-wrap gap-4 items-center">
                <Link
                  href="/tienda/mi-cuenta"
                  className="mibi-btn-pink-sweep h-12 px-7 rounded-full text-[13px] inline-flex items-center"
                >
                  <span>Ver en Mis pedidos</span>
                </Link>
                <Link
                  href="/tienda"
                  className="text-[13px] font-semibold text-[#1B1718] underline underline-offset-4 hover:text-[#4E4348]"
                >
                  Volver a la colección
                </Link>
              </div>
            </div>
          ) : pagoActivo ? (
            <div className="space-y-6">
              {todosPagos.length > 1 && (
                <div className="border-b border-[#F2DCE6] pb-4 space-y-2 text-[13px] mibi-tabular">
                  <p className="font-semibold text-[#1B1718]">
                    Tramo {pagoActivo.tramoNumero} de {pagoActivo.tramosTotales} ·{' '}
                    {formatARS(pagoActivo.monto)}
                  </p>
                  <div className="divide-y divide-[#F2DCE6]">
                    {todosPagos.map((tr) => {
                      const isDone = tr.estado === 'APROBADO';
                      const isActive = tr.id === pagoActivo.id;
                      return (
                        <div
                          key={tr.id}
                          className={`py-2 flex items-center justify-between ${
                            isDone
                              ? 'text-[#14532D] font-medium'
                              : isActive
                                ? 'text-[#1B1718] font-semibold'
                                : 'text-[#76686F]'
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
                  {/* Contenedor QR sobre blanco puro y corte recto (nunca alterar uqr) */}
                  <div className="bg-white border border-[#1B1718] p-5 shrink-0 rounded-none">
                    {qrVencido ? (
                      <div className="w-52 h-52 flex flex-col items-center justify-center text-center space-y-3 px-2">
                        <p className="text-[13px] text-[#991B1B] font-medium leading-snug">
                          {pedidoEstado.montoAbonado > 0 || todosPagos.some((t) => t.estado === 'APROBADO')
                            ? 'Este tramo QR venció. Tu reserva sigue protegida.'
                            : 'Este QR venció.'}
                        </p>
                        {(puedeRegenerar || pagoActivo.estado === 'EXPIRADO' || pagoActivo.estado === 'PENDIENTE') && (
                          <button
                            type="button"
                            disabled={actionBusy}
                            onClick={handleRegenerarQr}
                            className="mibi-btn-pink-sweep h-10 px-5 rounded-full text-[12px]"
                          >
                            <span>Generar nuevo QR</span>
                          </button>
                        )}
                      </div>
                    ) : qrImgSrc ? (
                      <img
                        src={qrImgSrc}
                        alt={`Código QR tramo ${pagoActivo.tramoNumero}`}
                        className="w-52 h-52 bg-white block rounded-none"
                      />
                    ) : (
                      <div className="w-52 h-52 flex items-center justify-center text-[12px] text-[#76686F]">
                        Preparando QR...
                      </div>
                    )}
                  </div>

                  <div className="space-y-4">
                    <div>
                      <p className="text-[12px] font-semibold text-[#76686F]">
                        Importe a abonar
                      </p>
                      <p className="text-[26px] font-semibold text-[#1B1718] mibi-tabular mt-1">
                        {formatARS(pagoActivo.monto)}
                      </p>
                    </div>

                    {!qrVencido && pagoActivo.expiraAt && pagoActivo.estado === 'PENDIENTE' && (
                      <p className="text-[13px] font-medium text-[#4E4348] mibi-tabular">
                        Vence en {formatCountdown(msRestantes)}
                      </p>
                    )}

                    <p className="text-[13px] text-[#4E4348] leading-[1.6]">
                      Escaneá el QR desde tu app bancaria o MODO. La acreditación se refleja
                      automáticamente en esta página.
                    </p>

                    {!qrVencido && pagoActivo.deepLink && pagoActivo.estado === 'PENDIENTE' && (
                      <a
                        href={pagoActivo.deepLink}
                        className="inline-flex items-center justify-center h-11 px-6 rounded-full border border-[#E9C1D3] bg-[#FCEBF2] text-[13px] font-semibold text-[#1B1718] hover:bg-[#F4B6CE] transition-colors"
                      >
                        Abrir app bancaria / MODO
                      </a>
                    )}
                  </div>
                </div>
              ) : (
                <div className="p-6 rounded-[18px] border border-[#E9C1D3] bg-[#FFF4F8] space-y-4">
                  <p className="text-[15px] font-semibold text-[#1B1718] mibi-tabular">
                    Pago con tarjeta en 1 cuota ({formatARS(pagoActivo.monto)})
                  </p>
                  <p className="text-[13px] text-[#4E4348]">
                    Tu mercadería está reservada. Continuá en la pasarela para finalizar el pago.
                  </p>
                  {pagoActivo.checkoutUrl && (
                    <a
                      href={pagoActivo.checkoutUrl}
                      className="mibi-btn-pink-sweep inline-flex items-center justify-center h-11 px-7 rounded-full text-[13px]"
                    >
                      <span>Ir a pagar con tarjeta</span>
                    </a>
                  )}
                </div>
              )}

              {errorMsg && (
                <p className="rounded-[10px] text-[13px] text-[#991B1B] bg-[#FDF5F5] border border-[#F2DCE6] px-3.5 py-2.5">
                  {errorMsg}
                </p>
              )}

              <div className="pt-4 border-t border-[#F2DCE6] flex flex-wrap items-center justify-between gap-4 text-[13px]">
                <button
                  type="button"
                  onClick={() => void consultarEstado(pagoActivo.id, { force: true })}
                  className="font-semibold text-[#1B1718] underline underline-offset-4 hover:text-[#4E4348]"
                >
                  Actualizar estado
                </button>

                {simuladorDisponible &&
                  pagoActivo.proveedor === 'SIMULADOR' &&
                  pagoActivo.estado === 'PENDIENTE' &&
                  !qrVencido && (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={handleSimularPago}
                      className="px-4 py-2 rounded-full border border-[#14532D] bg-[#F3FAF6] text-[#14532D] text-[12px] font-semibold"
                    >
                      {actionBusy ? 'Procesando...' : 'Simular acreditación (entorno local)'}
                    </button>
                  )}
              </div>
            </div>
          ) : (
            <p className="text-[14px] text-[#4E4348]">
              No hay tramos pendientes para este pedido. Verificá el estado en Mis pedidos.
            </p>
          )}
        </div>

        {/* Resumen */}
        <aside className="lg:col-span-5 rounded-[18px] border border-[#E9C1D3] bg-[#FFF4F8] p-6 space-y-5">
          <p className="text-[12px] font-semibold text-[#76686F]">
            Resumen del pedido
          </p>

          <div className="rounded-[12px] bg-[#FFFDFE] border border-[#F2DCE6] divide-y divide-[#F2DCE6] px-4">
            {pedidoInicial.lineas.map((l) => (
              <div key={l.idLinea} className="py-3 flex justify-between gap-3 text-[13px]">
                <div className="min-w-0">
                  <p className="font-semibold text-[#1B1718] truncate">{l.nombreProducto}</p>
                  <p className="text-[12px] text-[#76686F] mibi-tabular">{l.cantidadTotal} u.</p>
                </div>
                <span className="font-semibold text-[#1B1718] mibi-tabular shrink-0">
                  {formatARS(l.precioUnitarioNeto * l.cantidadTotal)}
                </span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-[13px] mibi-tabular text-[#4E4348]">
            <div className="flex justify-between">
              <span>Neto gravado</span>
              <span className="text-[#1B1718]">{formatARS(pedidoInicial.baseImponible)}</span>
            </div>
            <div className="flex justify-between">
              <span>IVA 21%</span>
              <span className="text-[#1B1718]">{formatARS(pedidoInicial.iva21)}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#1B1718] pt-2 border-t border-[#E9C1D3] text-[15px]">
              <span>Total facturado</span>
              <span>{formatARS(pedidoEstado.totalFacturado)}</span>
            </div>
            <div className="flex justify-between text-[#14532D] font-medium pt-1">
              <span>Abonado</span>
              <span>{formatARS(pedidoEstado.montoAbonado)}</span>
            </div>
            <div className="flex justify-between font-semibold text-[#1B1718]">
              <span>Saldo pendiente</span>
              <span>{formatARS(pedidoEstado.saldoPendiente)}</span>
            </div>
          </div>

          <p className="pt-3 border-t border-[#E9C1D3] text-[12px] text-[#76686F] leading-[1.5]">
            El stock de tus talles queda reservado para este pedido durante el plazo de
            acreditación.
          </p>
        </aside>
      </div>
    </div>
  );
}
