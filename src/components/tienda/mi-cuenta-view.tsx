'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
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
        msg: res.error ?? 'No pudimos guardar los cambios de tu comercio.'
      });
      return;
    }

    setCliente(res.data.cliente);
    setPerfilFeedback({ ok: true, msg: 'Datos comerciales actualizados.' });
  };

  return (
    <div className="max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-10 py-10 lg:py-14 space-y-8">
      {/* Cabecera cálida solar */}
      <div className="border-b border-[#EBE4DD] pb-6 space-y-2">
        <h1 className="mibi-serif text-[30px] sm:text-[38px] font-light leading-[1.06] tracking-[-0.015em] text-[#1B1718]">
          {cliente.nombreFantasia}
        </h1>
        <p className="text-[12px] font-normal text-[#787073] mibi-tabular">
          {cliente.razonSocial} · CUIT {cliente.cuit} · {cliente.condicionIva}
          {cliente.descuentoPorc > 0 ? ` · Bonificación -${cliente.descuentoPorc}%` : ''}
          {cliente.permiteCuentaCorriente ? ' · Cuenta corriente habilitada' : ''}
        </p>
      </div>

      {/* Tabs con indicador #F4B6CE */}
      <div className="mibi-no-print flex items-center gap-6 text-[12px] font-normal">
        <button
          type="button"
          onClick={() => setTab('pedidos')}
          className={
            tab === 'pedidos'
              ? 'text-[#1B1718] underline underline-offset-[6px] decoration-[#F4B6CE] decoration-2'
              : 'text-[#787073] hover:text-[#1B1718]'
          }
        >
          Mis pedidos ({pedidos.length})
        </button>
        <span aria-hidden="true" className="text-[#D9D0C9]">
          ·
        </span>
        <button
          type="button"
          onClick={() => setTab('datos')}
          className={
            tab === 'datos'
              ? 'text-[#1B1718] underline underline-offset-[6px] decoration-[#F4B6CE] decoration-2'
              : 'text-[#787073] hover:text-[#1B1718]'
          }
        >
          Datos comerciales
        </button>
      </div>

      {tab === 'pedidos' ? (
        <div className="space-y-4 mibi-view-fade">
          {repeatNotice && (
            <div className="p-4 rounded-[4px] border border-[#F0D6E1] bg-[#FDF3F7] text-[12px] text-[#1B1718]">
              {repeatNotice}
            </div>
          )}

          {pedidos.length === 0 ? (
            <div className="py-16 border-t border-b border-[#EBE4DD] text-center space-y-4">
              <p className="text-[13px] text-[#544D50]">
                Todavía no realizaste pedidos desde este portal.
              </p>
              <div className="flex justify-center gap-6 text-[12px]">
                <Link href="/tienda" className="text-[#1B1718] underline underline-offset-4">
                  Explorar colección
                </Link>
                <Link
                  href="/tienda/pedido-rapido"
                  className="text-[#544D50] underline underline-offset-4 hover:text-[#1B1718]"
                >
                  Ir a pedido rápido
                </Link>
              </div>
            </div>
          ) : (
            <div className="border-t border-[#EBE4DD]">
              {pedidos.map((ped) => {
                const expanded = expandedId === ped.id;
                const totalUnids = ped.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
                const estadoColor =
                  ped.estadoPago === 'Pagado' ? 'text-[#14532D]' : 'text-[#787073]';

                return (
                  <article key={ped.id} className="border-b border-[#EBE4DD]">
                    <div className="py-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                          <h2 className="text-[14px] font-normal text-[#1B1718] mibi-tabular">
                            Pedido #{ped.numeroPedido}
                          </h2>
                          <span className={`text-[12px] font-normal ${estadoColor}`}>
                            {ped.estadoPago === 'Pagado'
                              ? 'Pagado'
                              : ped.estadoPago === 'Pendiente'
                                ? 'Pendiente de acreditación'
                                : 'Saldo pendiente'}
                          </span>
                          <span className="text-[11px] text-[#787073]">
                            Armado: {ped.estadoArmado} · Envío: {ped.estadoEnvio}
                          </span>
                        </div>
                        <p className="text-[12px] text-[#787073] mibi-tabular">
                          {ped.fechaPedido} · {totalUnids} u. · Transporte:{' '}
                          {ped.transporte || 'A coordinar'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-5">
                        <div className="text-left md:text-right mibi-tabular">
                          <p className="text-[14px] font-normal text-[#1B1718]">
                            {formatARS(ped.totalFacturado)}
                          </p>
                          {ped.saldoPendiente > 0 && (
                            <p className="text-[11px] text-[#991B1B]">
                              Saldo pendiente: {formatARS(ped.saldoPendiente)}
                            </p>
                          )}
                        </div>

                        <div className="mibi-no-print flex flex-wrap items-center gap-4 text-[12px]">
                          {ped.saldoPendiente > 0 && (
                            <Link
                              href={`/tienda/checkout/${ped.id}`}
                              className="mibi-btn-sweep h-9 px-4 rounded-[4px] text-[11px] uppercase tracking-[0.1em] inline-flex items-center"
                            >
                              <span>Continuar pago</span>
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRepetirPedido(ped)}
                            className="h-9 px-4 rounded-[4px] border border-[#1B1718] bg-[#FFFEFC] text-[#1B1718] text-[11px] uppercase tracking-[0.1em] hover:bg-[#FAF6F0] transition-colors"
                          >
                            Repetir pedido
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : ped.id)}
                            aria-expanded={expanded}
                            className="text-[#544D50] underline underline-offset-4 hover:text-[#1B1718]"
                          >
                            {expanded ? 'Ocultar' : 'Detalle'}
                          </button>
                        </div>
                      </div>
                    </div>

                    {expanded && (
                      <div className="rounded-[4px] bg-[#FAF6F0] px-5 sm:px-6 py-5 mb-6 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                          <div>
                            {ped.nroSeguimiento ? (
                              <div className="flex items-center gap-3 mibi-tabular">
                                <span className="text-[#544D50]">
                                  Guía: {ped.nroSeguimiento}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => handleCopyTracking(ped.id, ped.nroSeguimiento)}
                                  className="text-[#1B1718] underline underline-offset-4"
                                >
                                  {copiedTrackingId === ped.id ? 'Copiado' : 'Copiar'}
                                </button>
                              </div>
                            ) : (
                              <span className="text-[#787073]">Sin guía asignada todavía.</span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => window.print()}
                            className="mibi-no-print text-[12px] text-[#1B1718] underline underline-offset-4"
                          >
                            Imprimir resumen
                          </button>
                        </div>

                        <div className="rounded-[4px] bg-[#FFFEFC] border border-[#EBE4DD] divide-y divide-[#EBE4DD]">
                          {ped.lineas.map((l) => (
                            <div
                              key={l.idLinea}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]"
                            >
                              <div>
                                <p className="text-[#1B1718]">
                                  {l.nombreProducto}{' '}
                                  <span className="text-[#787073] mibi-tabular">({l.idGrupo})</span>
                                </p>
                                <p className="text-[11px] text-[#787073] mibi-tabular">
                                  {l.desglose.map((d) => `${d.etiqueta}: ${d.cantidad}`).join(' · ')}
                                </p>
                              </div>
                              <span className="text-[#1B1718] mibi-tabular shrink-0">
                                {l.cantidadTotal} u. × {formatARS(l.precioUnitarioNeto)}
                              </span>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap justify-end gap-6 text-[12px] mibi-tabular text-[#544D50]">
                          <span>Neto gravado: {formatARS(ped.baseImponible)}</span>
                          <span>IVA 21%: {formatARS(ped.iva21)}</span>
                          <span className="font-medium text-[#1B1718]">
                            Total final: {formatARS(ped.totalFacturado)}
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
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 mibi-view-fade">
          <div className="lg:col-span-5 rounded-[4px] border border-[#EBE4DD] bg-[#FAF6F0] p-6 space-y-4">
            <p className="text-[11px] uppercase tracking-[0.08em] text-[#787073]">
              Datos fiscales registrados
            </p>
            <div className="space-y-3 text-[13px]">
              <div>
                <p className="text-[11px] text-[#787073]">Razón social</p>
                <p className="text-[#1B1718]">{cliente.razonSocial}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#787073]">CUIT</p>
                <p className="text-[#1B1718] mibi-tabular">{cliente.cuit}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#787073]">Condición frente al IVA</p>
                <p className="text-[#1B1718]">{cliente.condicionIva}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#787073]">Domicilio fiscal</p>
                <p className="text-[#1B1718]">{cliente.domicilioFiscal}</p>
              </div>
              <div>
                <p className="text-[11px] text-[#787073]">Email de acceso</p>
                <p className="text-[#1B1718]">{cliente.email}</p>
              </div>
            </div>
            <p className="pt-3 border-t border-[#EBE4DD] text-[11px] text-[#787073]">
              Para modificar razón social o CUIT, contactate con tu asesor comercial Mibi.
            </p>
          </div>

          <form
            onSubmit={handleGuardarPerfil}
            className="lg:col-span-7 rounded-[4px] border border-[#EBE4DD] bg-[#FFFEFC] p-6 space-y-5"
          >
            <p className="text-[11px] uppercase tracking-[0.08em] text-[#787073]">
              Contacto y entrega
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-1.5">
                  WhatsApp comercial
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] mibi-tabular focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-1.5">
                  Transporte habitual
                </label>
                <input
                  type="text"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-1.5">
                  Domicilio de entrega
                </label>
                <input
                  type="text"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-1.5">
                  Localidad
                </label>
                <input
                  type="text"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>

              <div>
                <label className="block text-[11px] uppercase tracking-[0.08em] text-[#787073] mb-1.5">
                  Provincia
                </label>
                <input
                  type="text"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className="w-full h-11 px-3.5 rounded-[4px] bg-[#FFFEFC] border border-[#D9D0C9] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>
            </div>

            {perfilFeedback && (
              <p
                className={`p-3 rounded-[4px] border border-[#EBE4DD] text-[12px] ${
                  perfilFeedback.ok ? 'bg-[#F3FAF6] text-[#14532D]' : 'bg-[#FDF5F5] text-[#991B1B]'
                }`}
              >
                {perfilFeedback.msg}
              </p>
            )}

            <button
              type="submit"
              disabled={savingPerfil}
              className="mibi-btn-sweep h-11 px-7 rounded-[4px] text-[12px] uppercase tracking-[0.12em] font-normal"
            >
              <span>{savingPerfil ? 'Guardando...' : 'Guardar datos de entrega'}</span>
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
