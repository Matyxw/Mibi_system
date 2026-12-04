'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { PedidoClientePortalDTO } from '@/lib/dal/clientes';
import { formatARS } from '@/lib/finanzas';
import { requestTiendaData, type CarritoItemEntrada } from '@/lib/tienda-client';
import type { ClientePublicoDTO, ProductoTiendaDTO } from '@/lib/types';
import { useCart } from './cart-context';
import { ChequesDeclaradosPanel } from './cheques-declarados-panel';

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
  const [tab, setTab] = useState<'pedidos' | 'datos'>('pedidos');
  const [expandedId, setExpandedId] = useState<string | null>(pedidos[0]?.id ?? null);
  const [copiedTrackingId, setCopiedTrackingId] = useState<string>('');
  const [repeatNotice, setRepeatNotice] = useState<string>('');

  const [whatsapp, setWhatsapp] = useState(clienteInicial.whatsapp);
  const [domicilioEntrega, setDomicilioEntrega] = useState(clienteInicial.domicilioEntrega);
  const [localidad, setLocalidad] = useState(clienteInicial.localidad);
  const [provincia, setProvincia] = useState(clienteInicial.provincia);
  const [transporteHabitual, setTransporteHabitual] = useState(clienteInicial.transporteHabitual);
  const [savingPerfil, setSavingPerfil] = useState(false);
  const [perfilFeedback, setPerfilFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const t = new URLSearchParams(window.location.search).get('tab');
    if (t === 'datos') {
      setTab('datos');
    }
  }, []);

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
      setRepeatNotice(
        `Los artículos del pedido #${ped.numeroPedido} no tienen stock disponible en este momento.`
      );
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

    try {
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

      if (!res.ok || !res.data?.cliente) {
        setPerfilFeedback({
          ok: false,
          msg: res.error ?? 'No pudimos guardar los cambios de tu comercio.'
        });
        return;
      }

      setCliente(res.data.cliente);
      setPerfilFeedback({ ok: true, msg: 'Datos comerciales actualizados.' });
    } finally {
      setSavingPerfil(false);
    }
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14 space-y-8">
      {/* Cabecera rubor MIBI */}
      <div className="rounded-[18px] bg-[#FCEBF2] border border-[#E9C1D3] p-6 sm:p-8 space-y-2">
        <h1 className="mibi-display text-[32px] sm:text-[40px] font-medium leading-[1.06] tracking-[-0.015em] text-[#1B1718]">
          {cliente.nombreFantasia}
        </h1>
        <p className="text-[13px] font-medium text-[#4E4348] mibi-tabular">
          {cliente.razonSocial} · CUIT {cliente.cuit} · {cliente.condicionIva}
          {cliente.descuentoPorc > 0 ? ` · Bonificación -${cliente.descuentoPorc}%` : ''}
          {cliente.permiteCuentaCorriente ? ' · Cuenta corriente habilitada' : ''}
        </p>
      </div>

      {/* Tabs en cápsulas rosadas */}
      <div className="mibi-no-print flex items-center gap-3 text-[13px]">
        <button
          type="button"
          onClick={() => setTab('pedidos')}
          className={`rounded-full px-5 py-2 font-semibold transition-colors ${
            tab === 'pedidos'
              ? 'bg-[#F4B6CE] text-[#1B1718]'
              : 'bg-[#FFF4F8] text-[#4E4348] hover:bg-[#FCEBF2]'
          }`}
        >
          Mis pedidos ({pedidos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('datos')}
          className={`rounded-full px-5 py-2 font-semibold transition-colors ${
            tab === 'datos'
              ? 'bg-[#F4B6CE] text-[#1B1718]'
              : 'bg-[#FFF4F8] text-[#4E4348] hover:bg-[#FCEBF2]'
          }`}
        >
          Datos comerciales
        </button>
      </div>

      {tab === 'pedidos' ? (
        <div className="space-y-4 mibi-view-fade">
          {repeatNotice && (
            <div className="p-4 rounded-[12px] border border-[#E9C1D3] bg-[#FCEBF2] text-[13px] font-medium text-[#1B1718]">
              {repeatNotice}
            </div>
          )}

          {pedidos.length === 0 ? (
            <div className="py-16 rounded-[18px] border border-[#F2DCE6] bg-[#FFF4F8] text-center space-y-4">
              <p className="text-[14px] text-[#4E4348]">
                Todavía no realizaste pedidos desde este portal.
              </p>
              <div className="flex flex-wrap justify-center gap-4 text-[13px]">
                <Link
                  href="/tienda"
                  className="mibi-btn-pink-sweep h-10 px-6 rounded-full inline-flex items-center"
                >
                  <span>Explorar colección</span>
                </Link>
                <Link
                  href="/tienda/pedido-rapido"
                  className="h-10 px-6 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] font-semibold inline-flex items-center hover:bg-[#FCEBF2]"
                >
                  Ir a pedido rápido
                </Link>
              </div>
            </div>
          ) : (
            <div className="border-t border-[#F2DCE6]">
              {pedidos.map((ped) => {
                const expanded = expandedId === ped.id;
                const totalUnids = ped.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
                const estadoColor =
                  ped.estadoPago === 'Pagado' ? 'text-[#14532D]' : 'text-[#76686F]';

                return (
                  <article key={ped.id} className="border-b border-[#F2DCE6]">
                    <div className="py-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <h2 className="text-[15px] font-semibold text-[#1B1718] mibi-tabular">
                            Pedido #{ped.numeroPedido}
                          </h2>
                          <span className={`text-[12px] font-semibold ${estadoColor}`}>
                            {ped.estadoPago === 'Pagado'
                              ? 'Pagado'
                              : ped.cheques.some((c) => c.estado === 'POR_RECIBIR')
                                ? 'Cheques por recibir'
                                : ped.estadoPago === 'Pendiente'
                                  ? 'Pendiente de acreditación'
                                  : 'Saldo pendiente'}
                          </span>
                          <span className="text-[12px] text-[#76686F]">
                            Armado: {ped.estadoArmado} · Envío: {ped.estadoEnvio}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#76686F] mibi-tabular">
                          {ped.fechaPedido} · {totalUnids} u. · Transporte:{' '}
                          {ped.transporte || 'A coordinar'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="text-left md:text-right mibi-tabular">
                          <p className="text-[15px] font-semibold text-[#1B1718]">
                            {formatARS(ped.totalFacturado)}
                          </p>
                          {ped.saldoPendiente > 0 && (
                            <p className="text-[12px] text-[#991B1B]">
                              Saldo pendiente: {formatARS(ped.saldoPendiente)}
                            </p>
                          )}
                        </div>

                        <div className="mibi-no-print flex flex-wrap items-center gap-3 text-[12px]">
                          {ped.saldoPendiente > 0 && (
                            <Link
                              href={`/tienda/checkout/${ped.id}`}
                              className="mibi-btn-pink-sweep h-9 px-4 rounded-full inline-flex items-center"
                            >
                              <span>Continuar pago</span>
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRepetirPedido(ped)}
                            className="h-9 px-4 rounded-full border border-[#E9C1D3] bg-[#FFFDFE] text-[#1B1718] font-semibold hover:bg-[#FCEBF2] transition-colors"
                          >
                            Repetir pedido
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : ped.id)}
                            aria-expanded={expanded}
                            className="font-semibold text-[#4E4348] underline underline-offset-4 hover:text-[#1B1718]"
                          >
                            {expanded ? 'Ocultar' : 'Detalle'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {expanded && (
                      <div className="rounded-[12px] bg-[#FFF4F8] border border-[#F2DCE6] px-5 sm:px-6 py-5 mb-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                          <div>
                            {ped.nroSeguimiento ? (
                              <div className="flex items-center gap-3 mibi-tabular">
                                <span className="text-[#4E4348]">
                                  Guía: {ped.nroSeguimiento}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyTracking(ped.id, ped.nroSeguimiento)}
                                  className="text-[#1B1718] font-semibold underline underline-offset-4"
                                >
                                  {copiedTrackingId === ped.id ? 'Copiado' : 'Copiar'}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[#76686F]">Sin guía asignada todavía.</span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="mibi-no-print text-[12px] font-semibold text-[#1B1718] underline underline-offset-4"
                          >
                            Imprimir resumen
                          </button>
                        </div>

                        <div className="rounded-[12px] bg-[#FFFDFE] border border-[#F2DCE6] divide-y divide-[#F2DCE6]">
                          {ped.lineas.map((l) => (
                            <div
                              key={l.idLinea}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[13px]"
                            >
                              <div>
                                <p className="font-semibold text-[#1B1718]">
                                  {l.nombreProducto}{' '}
                                  <span className="font-normal text-[#76686F] mibi-tabular">({l.idGrupo})</span>
                                </p>
                                <p className="text-[12px] text-[#76686F] mibi-tabular">
                                  {l.desglose.map((d) => `${d.etiqueta}: ${d.cantidad}`).join(' · ')}
                                </p>
                              </div>
                              <span className="font-semibold text-[#1B1718] mibi-tabular shrink-0">
                                {l.cantidadTotal} u. × {formatARS(l.precioUnitarioNeto)}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap justify-end gap-6 text-[13px] mibi-tabular text-[#4E4348]">
                          <span>Neto gravado: {formatARS(ped.baseImponible)}</span>
                          <span>IVA 21%: {formatARS(ped.iva21)}</span>
                          <span className="font-semibold text-[#1B1718]">
                            Total final: {formatARS(ped.totalFacturado)}
                          </span>
                        </div>

                        {ped.cheques.length > 0 && (
                          <div className="pt-2 border-t border-[#F2DCE6] space-y-2.5">
                            <p className="text-[12px] font-semibold text-[#1B1718]">
                              Cheques y ECHEQs declarados ({ped.cheques.length})
                            </p>
                            <ChequesDeclaradosPanel cheques={ped.cheques} compact />
                          </div>
                        )}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 mibi-view-fade">
          <div className="lg:col-span-5 rounded-[12px] border border-[#E9C1D3] bg-[#FFF4F8] p-6 space-y-4">
            <p className="text-[12px] font-semibold text-[#76686F]">
              Datos fiscales registrados
            </p>
            <div className="space-y-3 text-[13px]">
              <div>
                <p className="text-[11px] text-[#76686F]">Razón social</p>
                <p className="font-semibold text-[#1B1718]">{cliente.razonSocial}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#76686F]">CUIT</p>
                <p className="font-semibold text-[#1B1718] mibi-tabular">{cliente.cuit}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#76686F]">Condición frente al IVA</p>
                <p className="font-semibold text-[#1B1718]">{cliente.condicionIva}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#76686F]">Domicilio fiscal</p>
                <p className="font-semibold text-[#1B1718]">{cliente.domicilioFiscal}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#76686F]">Email de acceso</p>
                <p className="font-semibold text-[#1B1718]">{cliente.email}</p>
              </div>
            </div>
            <p className="pt-3 border-t border-[#F2DCE6] text-[12px] text-[#76686F]">
              Para modificar razón social o CUIT, contactate con tu asesor comercial Mibi.
            </p>
          </div>

          <form
            onSubmit={handleGuardarPerfil}
            className="lg:col-span-7 rounded-[12px] border border-[#E9C1D3] bg-[#FFFDFE] p-6 space-y-5"
          >
            <p className="text-[12px] font-semibold text-[#76686F]">
              Contacto y entrega
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="mibi-mc-whatsapp"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                >
                  WhatsApp comercial
                </label>
                <input
                  id="mibi-mc-whatsapp"
                  type="tel"
                  autoComplete="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] mibi-tabular focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-mc-transporte"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                >
                  Transporte habitual
                </label>
                <input
                  id="mibi-mc-transporte"
                  type="text"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="mibi-mc-domicilio"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                >
                  Domicilio de entrega
                </label>
                <input
                  id="mibi-mc-domicilio"
                  type="text"
                  autoComplete="street-address"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-mc-localidad"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                >
                  Localidad
                </label>
                <input
                  id="mibi-mc-localidad"
                  type="text"
                  autoComplete="address-level2"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div>
                <label
                  htmlFor="mibi-mc-provincia"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                >
                  Provincia
                </label>
                <input
                  id="mibi-mc-provincia"
                  type="text"
                  autoComplete="address-level1"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] focus:outline-none"
                />
              </div>
            </div>

            {perfilFeedback && (
              <p
                className={`p-3.5 rounded-[10px] border border-[#F2DCE6] text-[13px] ${
                  perfilFeedback.ok ? 'bg-[#F3FAF6] text-[#14532D]' : 'bg-[#FDF5F5] text-[#991B1B]'
                }`}
              >
                {perfilFeedback.msg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingPerfil}
              className="mibi-btn-pink-sweep h-11 px-7 rounded-full text-[13px]"
            >
              <span>{savingPerfil ? 'Guardando...' : 'Guardar datos de entrega'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
