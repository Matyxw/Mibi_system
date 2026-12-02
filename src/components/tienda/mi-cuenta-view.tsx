'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Printer,
  RotateCcw
} from 'lucide-react';
import type { PedidoClientePortalDTO } from '@/lib/dal/clientes';
import { formatARS } from '@/lib/finanzas';
import { requestTiendaData, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';

interface MiCuentaViewProps {
  clienteInicial: ClientePublicoDTO;
  pedidos: PedidoClientePortalDTO[];
  catalogo: ProductoTiendaDTO[];
}

export function MiCuentaView({
  clienteInicial,
  pedidos,
  catalogo
}: MiCuentaViewProps) {
  const cart = useCart();
  const [cliente, setCliente] = useState<ClientePublicoDTO>(clienteInicial);
  const [tab, setTab] = useState<'pedidos' | 'perfil'>('pedidos');
  const [expandedId, setExpandedId] = useState<string | null>(pedidos[0]?.id ?? null);
  const [copiedTrackingId, setCopiedTrackingId] = useState<string>('');
  const [repeatNotice, setRepeatNotice] = useState<string>('');

  // Estado formulario perfil editable
  const [whatsapp, setWhatsapp] = useState(clienteInicial.whatsapp);
  const [domicilioEntrega, setDomicilioEntrega] = useState(clienteInicial.domicilioEntrega);
  const [localidad, setLocalidad] = useState(clienteInicial.localidad);
  const [provincia, setProvincia] = useState(clienteInicial.provincia);
  const [transporteHabitual, setTransporteHabitual] = useState(clienteInicial.transporteHabitual);
  const [savingPerfil, setSavingPerfil] = useState(false);
  const [perfilFeedback, setPerfilFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const stockPorCodigo = React.useMemo(() => {
    const map = new Map<string, number>();
    for (const prod of catalogo) {
      for (const v of prod.variantes) {
        if (!v.activo) continue;
        map.set(v.codigo.toUpperCase(), Math.max(0, v.stockActual - v.stockReservado));
      }
    }
    return map;
  }, [catalogo]);

  const handleCopyTracking = async (pedidoId: string, tracking: string) => {
    try {
      await navigator.clipboard.writeText(tracking);
      setCopiedTrackingId(pedidoId);
      window.setTimeout(() => setCopiedTrackingId(''), 1800);
    } catch {
      // Clipboard bloqueado por navegador
    }
  };

  const handleRepetirPedido = (ped: PedidoClientePortalDTO) => {
    const entries: CarritoItemEntrada[] = [];
    let faltantes = 0;

    for (const linea of ped.lineas) {
      for (const d of linea.desglose) {
        const code = d.codigo.toUpperCase();
        const disp = stockPorCodigo.get(code) ?? 0;
        if (disp <= 0) {
          faltantes += d.cantidad;
          continue;
        }
        const cantidadFinal = Math.min(disp, d.cantidad);
        if (cantidadFinal < d.cantidad) {
          faltantes += d.cantidad - cantidadFinal;
        }
        if (cantidadFinal > 0) {
          entries.push({ codigo: code, cantidad: cantidadFinal });
        }
      }
    }

    if (entries.length === 0) {
      setRepeatNotice(`Los artículos del pedido #${ped.numeroPedido} no tienen stock disponible en este momento.`);
      return;
    }

    cart.addMany(entries, `Pedido #${ped.numeroPedido}`);
    setRepeatNotice(
      faltantes > 0
        ? `Cargamos las unidades con stock vigente de #${ped.numeroPedido} (${faltantes} u. quedaron fuera por falta de stock).`
        : `Pedido #${ped.numeroPedido} cargado nuevamente en tu bolsa.`
    );
    cart.openDrawer();
  };

  const handleGuardarPerfil = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (savingPerfil) return;
    setSavingPerfil(true);
    setPerfilFeedback(null);

    const res = await requestTiendaData<{ cliente: ClientePublicoDTO }>('/api/tienda/mi-cuenta', {
      method: 'PATCH',
      body: {
        whatsapp: whatsapp.trim(),
        domicilioEntrega: domicilioEntrega.trim(),
        localidad: localidad.trim(),
        provincia: provincia.trim(),
        transporteHabitual: transporteHabitual.trim()
      }
    });

    setSavingPerfil(false);
    if (!res.ok || !res.data?.cliente) {
      setPerfilFeedback({
        ok: false,
        msg: res.error ?? 'No pudimos guardar los cambios de tu perfil.'
      });
      return;
    }

    setCliente(res.data.cliente);
    setPerfilFeedback({ ok: true, msg: 'Datos de contacto y entrega actualizados.' });
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-8 lg:py-10 space-y-8">
      {/* Cabecera comercial */}
      <div className="bg-[#FAF9F7] border border-[#E8E6E1] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="mibi-eyebrow text-[#63636B]">Cuenta Mayorista MIBI</p>
          <h1 className="text-[24px] font-semibold mibi-display-title text-[#111111]">
            {cliente.nombreFantasia}
          </h1>
          <p className="text-[13px] text-[#3F3F46] mibi-tabular">
            {cliente.razonSocial} · CUIT {cliente.cuit} · {cliente.condicionIva}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-[12px]">
          {cliente.descuentoPorc > 0 && (
            <span className="px-3 py-1.5 bg-[#F4B6CE] text-[#111111] font-semibold rounded-[2px] mibi-tabular">
              Bonificación comercial -{cliente.descuentoPorc}%
            </span>
          )}
          {cliente.permiteCuentaCorriente && (
            <span className="px-3 py-1.5 bg-white border border-[#E8E6E1] text-[#111111] font-medium rounded-[2px]">
              Cuenta Corriente habilitada
            </span>
          )}
        </div>
      </div>

      {/* Pestañas */}
      <div className="mibi-no-print border-b border-[#E8E6E1] flex items-center gap-6">
        <button
          type="button"
          onClick={() => setTab('pedidos')}
          className={`pb-3 text-[13px] border-b-2 transition-colors ${
            tab === 'pedidos'
              ? 'border-[#111111] text-[#111111] font-medium'
              : 'border-transparent text-[#63636B] hover:text-[#111111]'
          }`}
        >
          Mis Pedidos ({pedidos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('perfil')}
          className={`pb-3 text-[13px] border-b-2 transition-colors ${
            tab === 'perfil'
              ? 'border-[#111111] text-[#111111] font-medium'
              : 'border-transparent text-[#63636B] hover:text-[#111111]'
          }`}
        >
          Datos del Comercio y Entrega
        </button>
      </div>

      {tab === 'pedidos' ? (
        <div className="space-y-4">
          {repeatNotice && (
            <div className="p-3 bg-[#FAF9F7] border border-[#111111] text-[13px] text-[#111111]">
              {repeatNotice}
            </div>
          )}

          {pedidos.length === 0 ? (
            <div className="border border-[#E8E6E1] bg-[#FAF9F7] p-12 text-center space-y-3">
              <p className="text-[15px] font-medium text-[#111111]">
                Todavía no realizaste pedidos desde este portal.
              </p>
              <div className="flex justify-center gap-3">
                <Link href="/tienda" className="mibi-btn-primary">
                  Explorar catálogo
                </Link>
                <Link href="/tienda/pedido-rapido" className="mibi-btn-secondary">
                  Ir a Pedido Rápido
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {pedidos.map((ped) => {
                const expanded = expandedId === ped.id;
                const totalUnids = ped.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
                const pagoColor =
                  ped.estadoPago === 'Pagado'
                    ? 'bg-[#DCFCE7] text-[#15803D]'
                    : ped.estadoPago === 'Pendiente'
                      ? 'bg-[#FEF9C3] text-[#A16207]'
                      : 'bg-[#FAF9F7] text-[#3F3F46] border border-[#E8E6E1]';

                return (
                  <article key={ped.id} className="border border-[#E8E6E1] bg-white">
                    <div className="p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2.5">
                          <h2 className="text-[16px] font-semibold text-[#111111] mibi-tabular">
                            Pedido #{ped.numeroPedido}
                          </h2>
                          <span className={`px-2 py-0.5 text-[11px] font-medium rounded-[2px] ${pagoColor}`}>
                            {ped.estadoPago === 'Pagado'
                              ? 'Pagado'
                              : ped.estadoPago === 'Pendiente'
                                ? 'Pendiente de acreditación'
                                : 'Saldo pendiente'}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] bg-[#FAF9F7] border border-[#E8E6E1] text-[#3F3F46] rounded-[2px]">
                            Armado: {ped.estadoArmado}
                          </span>
                          <span className="px-2 py-0.5 text-[11px] bg-[#FAF9F7] border border-[#E8E6E1] text-[#3F3F46] rounded-[2px]">
                            Envío: {ped.estadoEnvio}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#63636B] mibi-tabular">
                          Fecha {ped.fechaPedido} · {totalUnids} u. · Transporte:{' '}
                          {ped.transporte || 'A coordinar'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="text-left md:text-right mibi-tabular">
                          <p className="text-[16px] font-semibold text-[#111111]">
                            {formatARS(ped.totalFacturado)}
                          </p>
                          {ped.saldoPendiente > 0 && (
                            <p className="text-[12px] text-[#A16207]">
                              Saldo pendiente: {formatARS(ped.saldoPendiente)}
                            </p>
                          )}
                        </div>

                        <div className="mibi-no-print flex items-center gap-2">
                          {ped.saldoPendiente > 0 && (
                            <Link
                              href={`/tienda/checkout/${ped.id}`}
                              className="px-3 py-2 bg-[#111111] text-white text-[12px] font-medium rounded-[2px] inline-flex items-center gap-1.5"
                            >
                              <span>Continuar pago</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRepetirPedido(ped)}
                            className="px-3 py-2 border border-[#E8E6E1] hover:border-[#111111] text-[12px] font-medium text-[#111111] rounded-[2px] inline-flex items-center gap-1.5"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Repetir pedido</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : ped.id)}
                            aria-expanded={expanded}
                            aria-label="Ver detalle del pedido"
                            className="w-9 h-9 border border-[#E8E6E1] hover:border-[#111111] rounded-[2px] inline-flex items-center justify-center"
                          >
                            {expanded ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {expanded && (
                      <div className="border-t border-[#E8E6E1] bg-[#FAF9F7] px-5 py-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                          <div className="flex flex-wrap items-center gap-4">
                            {ped.nroSeguimiento && (
                              <div className="flex items-center gap-2">
                                <span className="text-[#63636B]">Guía de seguimiento:</span>
                                <strong className="mibi-tabular text-[#111111]">
                                  {ped.nroSeguimiento}
                                </strong>
                                <button
                                  type="button"
                                  onClick={() => handleCopyTracking(ped.id, ped.nroSeguimiento)}
                                  className="px-2 py-0.5 border border-[#E8E6E1] bg-white text-[11px] rounded-[2px] inline-flex items-center gap-1"
                                >
                                  {copiedTrackingId === ped.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#15803D]" />
                                      <span>Copiado</span>
                                    </>
                                  ) : (
                                    <>
                                      <Copy className="w-3 h-3" />
                                      <span>Copiar</span>
                                    </>
                                  )}
                                </button>
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="mibi-no-print text-[12px] font-medium text-[#111111] inline-flex items-center gap-1.5 underline underline-offset-4"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Imprimir comprobante</span>
                          </button>
                        </div>

                        <div className="bg-white border border-[#E8E6E1] divide-y divide-[#E8E6E1]">
                          {ped.lineas.map((l) => (
                            <div
                              key={l.idLinea}
                              className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]"
                            >
                              <div>
                                <p className="font-medium text-[#111111]">
                                  {l.nombreProducto}{' '}
                                  <span className="text-[#63636B] mibi-tabular">({l.idGrupo})</span>
                                </p>
                                <p className="text-[#63636B] mibi-tabular">
                                  {l.desglose.map((d) => `${d.etiqueta}: ${d.cantidad}`).join(' · ')}
                                </p>
                              </div>
                              <div className="text-right mibi-tabular">
                                <span className="font-medium text-[#111111]">
                                  {l.cantidadTotal} u. × {formatARS(l.precioUnitarioNeto)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap justify-end gap-6 text-[12px] mibi-tabular text-[#3F3F46]">
                          <span>Neto gravado: {formatARS(ped.baseImponible)}</span>
                          <span>IVA 21%: {formatARS(ped.iva21)}</span>
                          <span className="font-semibold text-[#111111]">
                            Total facturado: {formatARS(ped.totalFacturado)}
                          </span>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-5 border border-[#E8E6E1] bg-[#FAF9F7] p-6 space-y-4">
            <p className="mibi-eyebrow text-[#63636B]">Datos fiscales registrados</p>
            <div className="space-y-3 text-[13px]">
              <div>
                <p className="text-[#63636B] text-[11px]">Razón social</p>
                <p className="font-medium text-[#111111]">{cliente.razonSocial}</p>
              </div>
              <div>
                <p className="text-[#63636B] text-[11px]">CUIT</p>
                <p className="font-medium text-[#111111] mibi-tabular">{cliente.cuit}</p>
              </div>
              <div>
                <p className="text-[#63636B] text-[11px]">Condición frente al IVA</p>
                <p className="font-medium text-[#111111]">{cliente.condicionIva}</p>
              </div>
              <div>
                <p className="text-[#63636B] text-[11px]">Domicilio fiscal</p>
                <p className="font-medium text-[#111111]">{cliente.domicilioFiscal}</p>
              </div>
              <div>
                <p className="text-[#63636B] text-[11px]">Email de acceso</p>
                <p className="font-medium text-[#111111]">{cliente.email}</p>
              </div>
            </div>
            <p className="pt-2 border-t border-[#E8E6E1] text-[11px] text-[#63636B]">
              Para modificar razón social o CUIT, contactate con tu asesor comercial MIBI.
            </p>
          </div>

          <form
            onSubmit={handleGuardarPerfil}
            className="lg:col-span-7 border border-[#E8E6E1] bg-white p-6 space-y-4"
          >
            <p className="mibi-eyebrow text-[#63636B]">Contacto y logística de despacho</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[12px] font-medium text-[#111111] mb-1.5">
                  WhatsApp comercial
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#111111] mb-1.5">
                  Transporte habitual
                </label>
                <input
                  type="text"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  className="mibi-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[12px] font-medium text-[#111111] mb-1.5">
                  Domicilio de entrega
                </label>
                <input
                  type="text"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#111111] mb-1.5">
                  Localidad
                </label>
                <input
                  type="text"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="mibi-input"
                />
              </div>

              <div>
                <label className="block text-[12px] font-medium text-[#111111] mb-1.5">
                  Provincia
                </label>
                <input
                  type="text"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className="mibi-input"
                />
              </div>
            </div>

            {perfilFeedback && (
              <div
                className={`p-3 text-[12px] border ${
                  perfilFeedback.ok
                    ? 'bg-[#DCFCE7] border-[#15803D]/30 text-[#15803D]'
                    : 'bg-[#FEE2E2] border-[#B91C1C]/30 text-[#B91C1C]'
                }`}
              >
                {perfilFeedback.msg}
              </div>
            )}

            <button type="submit" disabled={savingPerfil} className="mibi-btn-primary">
              {savingPerfil ? 'Guardando...' : 'Guardar datos de entrega'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
