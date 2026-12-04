'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { formatARS, toCents } from '@/lib/finanzas';
import {
  type CarritoItemEntrada,
  computeCartSummary,
  requestTiendaData
} from '@/lib/tienda-client';
import type { ClientePublicoDTO, MetodoPagoOnline, TiendaConfigRecord } from '@/lib/types';
import { useCart } from './cart-context';

export interface CartGroupLine {
  codigo: string;
  etiqueta: string;
  cantidad: number;
  disponible: number;
}

export interface CartModelGroup {
  idGrupo: string;
  nombre: string;
  rubro: string;
  slug: string;
  img?: string;
  precioUnitarioNeto: number;
  totalUnidades: number;
  subtotalNeto: number;
  lineas: CartGroupLine[];
}

interface ValidacionServerState {
  ajustesStock: Array<{
    codigo: string;
    nombreProducto: string;
    etiqueta: string;
    solicitado: number;
    disponible: number;
    ajustadoA: number;
  }>;
  itemsValidos: CarritoItemEntrada[];
  minimosNoAlcanzados: Array<{
    idGrupo: string;
    nombre: string;
    minimo: number;
    actual: number;
  }>;
  cumpleCompraMinima: boolean;
}

interface CartDrawerProps {
  open: boolean;
  cliente: ClientePublicoDTO | null;
  config: TiendaConfigRecord;
  summary: ReturnType<typeof computeCartSummary>;
  groupedItems: ReadonlyArray<CartModelGroup>;
  drawerRef: React.RefObject<HTMLDivElement | null>;
  closeBtnRef: React.RefObject<HTMLButtonElement | null>;
}

const createClientIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `mibi_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

export function CartDrawer({
  open,
  cliente,
  config,
  summary,
  groupedItems,
  drawerRef,
  closeBtnRef
}: CartDrawerProps) {
  const router = useRouter();
  const cart = useCart();

  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [metodoPago, setMetodoPago] = useState<MetodoPagoOnline>('QR_MODO');
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [checkoutError, setCheckoutError] = useState('');
  const [validacion, setValidacion] = useState<ValidacionServerState | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createClientIdempotencyKey());
  const validationSeqRef = useRef(0);

  useEffect(() => {
    setIdempotencyKey(createClientIdempotencyKey());
    setCheckoutError('');
  }, [cart.items, metodoPago, cart.observaciones]);

  useEffect(() => {
    if (!open) {
      setConfirmClearOpen(false);
      return;
    }
    const focusTimer = window.setTimeout(() => closeBtnRef.current?.focus(), 30);

    if (!cliente || cart.items.length === 0) {
      setValidacion(null);
      return () => {
        window.clearTimeout(focusTimer);
      };
    }

    const controller = new AbortController();
    const seq = ++validationSeqRef.current;

    void requestTiendaData<ValidacionServerState>('/api/tienda/carrito/validar', {
      method: 'POST',
      body: { items: cart.items },
      signal: controller.signal
    }).then((res) => {
      if (controller.signal.aborted || seq !== validationSeqRef.current) return;
      if (res.ok && res.data) {
        setValidacion(res.data);
      }
    });

    return () => {
      window.clearTimeout(focusTimer);
      controller.abort();
    };
  }, [open, cart.items, cliente, closeBtnRef]);

  const plazoMaxChequesEfectivo = useMemo(
    () => cliente?.plazoMaxChequesDias ?? config.chequesPlazoMaxDias,
    [cliente?.plazoMaxChequesDias, config.chequesPlazoMaxDias]
  );

  const tramosQrEstimados = useMemo(() => {
    if (metodoPago !== 'QR_MODO' || config.topeQrTramo <= 0) return 1;
    const totalCents = toCents(summary.totalFacturado);
    const topeCents = toCents(config.topeQrTramo);
    if (topeCents <= 0 || totalCents <= topeCents) return 1;
    return Math.ceil(totalCents / topeCents);
  }, [metodoPago, config.topeQrTramo, summary.totalFacturado]);

  if (!open || !cliente) return null;

  const faltanteMinimo = Math.max(0, config.compraMinimaMontoNeto - summary.baseImponible);
  const faltanteUnidades = Math.max(0, config.compraMinimaUnidades - summary.totalUnidades);
  const cumpleMinimoMonto =
    config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto;
  const cumpleMinimoUnidades =
    config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades;
  const cumpleCompraMinima = cumpleMinimoMonto && cumpleMinimoUnidades;

  const handleDuplicateGroupCurve = (group: CartModelGroup) => {
    const entries: CarritoItemEntrada[] = [];
    for (const ln of group.lineas) {
      const targetQty =
        ln.disponible > 0 ? Math.min(ln.disponible, ln.cantidad * 2) : ln.cantidad * 2;
      const delta = targetQty - ln.cantidad;
      if (delta > 0) {
        entries.push({ codigo: ln.codigo, cantidad: delta });
      }
    }
    if (entries.length > 0) {
      cart.addMany(entries, `Curva ×2 ${group.nombre}`);
    }
  };

  const handleRemoveGroup = (group: CartModelGroup) => {
    for (const ln of group.lineas) {
      cart.removeItem(ln.codigo);
    }
  };

  const handleAjustarStock = () => {
    if (!validacion) return;
    cart.replaceItems(validacion.itemsValidos);
    setValidacion(null);
    setCheckoutError('');
  };

  const handleConfirmarPedido = async () => {
    if (submittingCheckout || cart.items.length === 0) return;

    if (metodoPago === 'CHEQUE_ECHEQ') {
      if (!cliente.permiteCheques) {
        setCheckoutError('Tu cuenta no tiene habilitado el pago con Cheques o ECHEQs.');
        return;
      }
      cart.closeDrawer();
      router.push('/tienda/checkout/cheques');
      return;
    }

    setSubmittingCheckout(true);
    setCheckoutError('');

    try {
      const res = await requestTiendaData<{
        pedido: { id: string };
      }>('/api/tienda/checkout', {
        method: 'POST',
        body: {
          items: cart.items,
          metodo: metodoPago,
          idempotencyKey,
          domicilioEntrega: cliente.domicilioEntrega,
          localidad: cliente.localidad,
          provincia: cliente.provincia,
          transporte: cliente.transporteHabitual,
          observaciones: cart.observaciones
        }
      });

      if (!res.ok || !res.data?.pedido?.id) {
        setCheckoutError(res.error ?? 'No pudimos generar el pedido. Verificá los artículos.');
        const checkRes = await requestTiendaData<ValidacionServerState>(
          '/api/tienda/carrito/validar',
          { method: 'POST', body: { items: cart.items } }
        );
        if (checkRes.ok && checkRes.data) {
          setValidacion(checkRes.data);
        }
        return;
      }

      const pedidoId = res.data.pedido.id;
      cart.clearCart();
      cart.closeDrawer();
      router.push(`/tienda/checkout/${pedidoId}`);
    } finally {
      setSubmittingCheckout(false);
    }
  };

  return (
    <div
      className="mibi-no-print mibi-backdrop-fade fixed inset-0 z-50 bg-[#1B1718]/25 flex justify-end"
      onClick={() => cart.closeDrawer()}
    >
      <div
        ref={drawerRef}
        role="dialog"
        aria-modal="true"
        aria-label="Bolsa mayorista"
        className="mibi-drawer-slide ml-auto w-full max-w-[460px] h-full bg-[#FFFDFE] border-l border-[#E9C1D3] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="px-6 py-4 border-b border-[#E9C1D3] flex items-center justify-between bg-[#FCEBF2]">
          <h2 className="mibi-display text-[20px] font-medium text-[#1B1718] mibi-tabular">
            Bolsa ({summary.totalUnidades} {summary.totalUnidades === 1 ? 'unidad' : 'unidades'})
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            onClick={() => cart.closeDrawer()}
            className="rounded-full px-3 py-1 text-[12px] font-semibold text-[#1B1718] hover:bg-[#F9D5E4] transition-colors"
          >
            Cerrar
          </button>
        </div>

        {/* Cuerpo scrolleable */}
        <div className="flex-1 overflow-y-auto px-6">
          {validacion && validacion.ajustesStock.length > 0 && (
            <div className="my-4 p-4 rounded-[12px] bg-[#FDF5F5] border border-[#F2DCE6] text-[12px] text-[#1B1718] space-y-2">
              <p className="font-semibold">Disponibilidad actualizada en depósito:</p>
              <ul className="space-y-0.5 text-[#4E4348] mibi-tabular">
                {validacion.ajustesStock.map((aj) => (
                  <li key={aj.codigo}>
                    {aj.nombreProducto} ({aj.etiqueta}): pedido {aj.solicitado}, disponible{' '}
                    {aj.disponible} u.
                  </li>
                ))}
              </ul>
              <button
                type="button"
                onClick={handleAjustarStock}
                className="text-[12px] font-semibold text-[#1B1718] underline underline-offset-4"
              >
                Ajustar al stock disponible
              </button>
            </div>
          )}

          {groupedItems.length === 0 ? (
            <div className="py-20 text-center space-y-3">
              <p className="text-[14px] font-normal text-[#4E4348]">Tu bolsa está vacía.</p>
              <button
                type="button"
                onClick={() => cart.closeDrawer()}
                className="rounded-full bg-[#FCEBF2] hover:bg-[#F4B6CE] px-5 py-2 text-[12px] font-semibold text-[#1B1718] transition-colors"
              >
                Explorar colección
              </button>
            </div>
          ) : (
            <>
              <div className="divide-y divide-[#F2DCE6]">
                {groupedItems.map((group) => (
                  <div key={group.idGrupo} className="py-5 flex gap-4">
                    <div className="w-[56px] h-[70px] rounded-[12px] bg-[#FFF4F8] shrink-0 overflow-hidden flex items-center justify-center">
                      {group.img ? (
                        <img
                          src={group.img}
                          alt={group.nombre}
                          className="w-full h-full object-cover"
                        />
                      ) : (
                        <span className="mibi-display text-[13px] text-[#76686F]">Mibi</span>
                      )}
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-3">
                        {group.slug ? (
                          <Link
                            href={`/tienda/producto/${group.slug}`}
                            onClick={() => cart.closeDrawer()}
                            className="text-[14px] font-semibold text-[#1B1718] truncate hover:underline underline-offset-4"
                          >
                            {group.nombre}
                          </Link>
                        ) : (
                          <span className="text-[14px] font-semibold text-[#1B1718] truncate">
                            {group.nombre}
                          </span>
                        )}
                        <span className="text-[14px] font-semibold text-[#1B1718] mibi-tabular shrink-0">
                          {formatARS(group.subtotalNeto)}
                        </span>
                      </div>

                      <p className="text-[12px] text-[#76686F] mibi-tabular mt-0.5">
                        {formatARS(group.precioUnitarioNeto)} c/u
                      </p>

                      <div className="mt-3 space-y-2">
                        {group.lineas.map((ln) => (
                          <div
                            key={ln.codigo}
                            className="flex items-center justify-between text-[12px]"
                          >
                            <span className="text-[#4E4348] mibi-tabular">
                              {ln.etiqueta} · {ln.codigo}
                            </span>

                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => cart.setQty(ln.codigo, ln.cantidad - 1)}
                                aria-label={`Restar ${ln.etiqueta}`}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2]"
                              >
                                −
                              </button>
                              <span className="w-7 text-center text-[12px] font-semibold text-[#1B1718] mibi-tabular">
                                {ln.cantidad}
                              </span>
                              <button
                                type="button"
                                disabled={ln.disponible > 0 && ln.cantidad >= ln.disponible}
                                onClick={() =>
                                  cart.setQty(
                                    ln.codigo,
                                    ln.disponible > 0
                                      ? Math.min(ln.disponible, ln.cantidad + 1)
                                      : ln.cantidad + 1
                                  )
                                }
                                aria-label={`Sumar ${ln.etiqueta}`}
                                className="w-7 h-7 rounded-full flex items-center justify-center text-[#1B1718] bg-[#FFF4F8] hover:bg-[#FCEBF2] disabled:text-[#9B8E94]"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>

                      <div className="mt-3 flex items-center gap-4 text-[12px] text-[#76686F]">
                        <button
                          type="button"
                          onClick={() => handleDuplicateGroupCurve(group)}
                          aria-label={`Duplicar curva ${group.nombre}`}
                          className="hover:text-[#1B1718] font-medium underline underline-offset-4"
                        >
                          ×2 curva
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveGroup(group)}
                          aria-label={`Quitar ${group.nombre}`}
                          className="hover:text-[#1B1718] font-medium underline underline-offset-4"
                        >
                          Quitar
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="py-5 border-t border-[#F2DCE6] space-y-4">
                <div>
                  <label
                    htmlFor="mibi-cart-obs"
                    className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                  >
                    Observaciones del pedido
                  </label>
                  <textarea
                    id="mibi-cart-obs"
                    rows={2}
                    value={cart.observaciones}
                    onChange={(e) => cart.setObservaciones(e.target.value)}
                    placeholder="Indicaciones para armado o transporte..."
                    className="w-full px-3 py-2 rounded-[10px] bg-[#FFF4F8]/60 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#76686F] focus:outline-none resize-none"
                  />
                </div>

                <div className="text-[12px]">
                  {!confirmClearOpen ? (
                    <button
                      type="button"
                      onClick={() => setConfirmClearOpen(true)}
                      className="text-[#76686F] hover:text-[#1B1718] underline underline-offset-4"
                    >
                      Vaciar bolsa
                    </button>
                  ) : (
                    <div className="flex items-center gap-2 text-[#1B1718]">
                      <span>¿Vaciar toda la bolsa?</span>
                      <button
                        type="button"
                        onClick={() => {
                          cart.clearCart();
                          setConfirmClearOpen(false);
                        }}
                        className="text-[#991B1B] font-semibold underline underline-offset-4"
                      >
                        Sí, vaciar
                      </button>
                      <span aria-hidden="true">·</span>
                      <button
                        type="button"
                        onClick={() => setConfirmClearOpen(false)}
                        className="text-[#4E4348] underline underline-offset-4"
                      >
                        Cancelar
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Pie fijo */}
        {cart.items.length > 0 && (
          <div className="px-6 py-5 border-t border-[#E9C1D3] bg-[#FFF4F8]">
            <p
              className={`text-[12px] font-medium mibi-tabular mb-3 ${
                cumpleCompraMinima ? 'text-[#14532D]' : 'text-[#4E4348]'
              }`}
            >
              {cumpleCompraMinima
                ? 'Compra mínima alcanzada'
                : !cumpleMinimoMonto
                  ? `Compra mínima: faltan ${formatARS(faltanteMinimo)} neto`
                  : `Compra mínima: faltan ${faltanteUnidades} unidades`}
            </p>

            <div className="space-y-1.5 text-[13px] font-normal mibi-tabular text-[#4E4348]">
              <div className="flex justify-between">
                <span>Subtotal neto</span>
                <span className="text-[#1B1718]">{formatARS(summary.subtotalNeto)}</span>
              </div>
              {summary.descuentoPorc > 0 && (
                <div className="flex justify-between text-[#14532D] font-medium">
                  <span>Bonificación (-{summary.descuentoPorc}%)</span>
                  <span>-{formatARS(summary.montoDescuento)}</span>
                </div>
              )}
              <div className="flex justify-between">
                <span>Base imponible</span>
                <span className="text-[#1B1718]">{formatARS(summary.baseImponible)}</span>
              </div>
              <div className="flex justify-between">
                <span>IVA 21%</span>
                <span className="text-[#1B1718]">{formatARS(summary.iva21)}</span>
              </div>
              <div className="pt-2.5 mt-2 border-t border-[#E9C1D3] flex justify-between text-[15px] font-semibold text-[#1B1718]">
                <span>Total final (Factura A)</span>
                <span>{formatARS(summary.totalFacturado)}</span>
              </div>
            </div>

            <div
              className={`mt-4 grid gap-2 ${
                2 + (cliente.permiteCheques ? 1 : 0) + (cliente.permiteCuentaCorriente ? 1 : 0) === 3
                  ? 'grid-cols-3'
                  : 'grid-cols-2'
              }`}
            >
              <button
                type="button"
                onClick={() => setMetodoPago('QR_MODO')}
                className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                  metodoPago === 'QR_MODO'
                    ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                    : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                }`}
              >
                QR / MODO
              </button>
              <button
                type="button"
                onClick={() => setMetodoPago('TARJETA')}
                className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                  metodoPago === 'TARJETA'
                    ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                    : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                }`}
              >
                Tarjeta
              </button>
              {cliente.permiteCheques && (
                <button
                  type="button"
                  onClick={() => setMetodoPago('CHEQUE_ECHEQ')}
                  className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                    metodoPago === 'CHEQUE_ECHEQ'
                      ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                      : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                  }`}
                >
                  Cheque / ECHEQ
                </button>
              )}
              {cliente.permiteCuentaCorriente && (
                <button
                  type="button"
                  onClick={() => setMetodoPago('CUENTA_CORRIENTE')}
                  className={`h-9 rounded-full text-[12px] font-semibold border transition-colors ${
                    metodoPago === 'CUENTA_CORRIENTE'
                      ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                      : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                  }`}
                >
                  Cta. cte.
                </button>
              )}
            </div>

            {metodoPago === 'CHEQUE_ECHEQ' && (
              <div className="mt-2.5 rounded-[12px] bg-[#FFFDFE] border border-[#E9C1D3] px-3 py-2 text-[11px] text-[#4E4348]">
                Cargá tus cheques físicos o ECHEQs en el siguiente paso (hasta{' '}
                <span className="font-semibold text-[#1B1718] mibi-tabular">
                  {plazoMaxChequesEfectivo} días
                </span>{' '}
                · 0% recargo).
              </div>
            )}

            {tramosQrEstimados > 1 && (
              <p className="mt-2 text-[11px] text-[#76686F] mibi-tabular">
                Se abonará en {tramosQrEstimados} tramos QR sucesivos en la pantalla de pago.
              </p>
            )}

            {checkoutError && (
              <p className="mt-2 rounded-[10px] text-[12px] text-[#991B1B] bg-[#FDF5F5] border border-[#F2DCE6] px-3 py-2">
                {checkoutError}
              </p>
            )}

            <button
              type="button"
              onClick={handleConfirmarPedido}
              disabled={submittingCheckout || !cumpleCompraMinima}
              className="mibi-btn-pink-sweep mt-4 w-full h-12 rounded-full text-[14px] tracking-[0.02em]"
            >
              <span>
                {submittingCheckout
                  ? 'Procesando...'
                  : metodoPago === 'CHEQUE_ECHEQ'
                    ? 'Cargar cheques y confirmar'
                    : 'Confirmar pedido'}
              </span>
            </button>

            <div className="mt-3 text-center">
              <Link
                href="/tienda/pedido-rapido?print=1"
                onClick={() => cart.closeDrawer()}
                className="text-[12px] font-medium text-[#4E4348] underline underline-offset-4 hover:text-[#1B1718]"
              >
                Imprimir presupuesto
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
