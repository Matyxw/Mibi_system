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
import { MibiShowroomStamp } from './mibi-art';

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
      setRepeatNotice(
        `Los artículos del pedido #${ped.numeroPedido} no tienen stock disponible en este momento.`
      );
      return;
    }

    cart.addMany(entries, `Pedido #${ped.numeroPedido}`);
    setRepeatNotice(
      faltantes > 0
        ? `Cargamos las unidades con stock vigente de #${ped.numeroPedido} (${faltantes} u. quedaron fuera por falta de stock).`
        : `Pedido #${ped.numeroPedido} cargado nuevamente en tu Order Sheet.`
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
      {/* Cabecera suiza del comercio */}
      <div className="rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 sm:p-8 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="sr-eyebrow text-[#46464D]">Cuenta Mayorista MIBI</p>
          <h1 className="text-[24px] sm:text-[28px] font-medium sr-display-title text-[#111113]">
            {cliente.nombreFantasia}
          </h1>
          <p className="sr-mono text-[12px] text-[#46464D]">
            {cliente.razonSocial} · CUIT {cliente.cuit} · {cliente.condicionIva}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {cliente.descuentoPorc > 0 && (
            <span className="sr-mono px-3 py-1.5 bg-[#F4B6CE] border border-[#111113] text-[#111113] font-semibold rounded-[3px]">
              Bonificación -{cliente.descuentoPorc}%
            </span>
          )}
          {cliente.permiteCuentaCorriente && (
            <MibiShowroomStamp label="Cuenta Corriente habilitada" />
          )}
        </div>
      </div>

      {/* Pestañas suizas */}
      <div className="mibi-no-print inline-flex items-center gap-1 p-1 rounded-[3px] border border-[#EAE7E3] bg-[#FBF9F7]">
        <button
          type="button"
          onClick={() => setTab('pedidos')}
          className={`px-4 py-2 rounded-[3px] text-[12px] font-semibold transition-colors ${
            tab === 'pedidos'
              ? 'bg-[#F4B6CE] text-[#111113]'
              : 'text-[#46464D] hover:text-[#111113]'
          }`}
        >
          Mis Pedidos ({pedidos.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('perfil')}
          className={`px-4 py-2 rounded-[3px] text-[12px] font-semibold transition-colors ${
            tab === 'perfil'
              ? 'bg-[#F4B6CE] text-[#111113]'
              : 'text-[#46464D] hover:text-[#111113]'
          }`}
        >
          Datos del Comercio y Entrega
        </button>
      </div>

      {tab === 'pedidos' ? (
        <div className="space-y-4">
          {repeatNotice && (
            <div className="p-3.5 rounded-[3px] border border-[#F0D4E0] bg-[#FDF2F7] text-[13px] font-medium text-[#111113]">
              {repeatNotice}
            </div>
          )}

          {pedidos.length === 0 ? (
            <div className="rounded-[4px] border border-[#EAE7E3] bg-[#FBF9F7] p-12 text-center space-y-3">
              <p className="text-[15px] font-semibold text-[#111113]">
                Todavía no realizaste pedidos desde este showroom.
              </p>
              <div className="flex justify-center gap-3 flex-wrap">
                <Link href="/tienda" className="sr-btn-pink">
                  Explorar Colección
                </Link>
                <Link href="/tienda/pedido-rapido" className="sr-btn-outline">
                  Ir a Line Sheet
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
                    ? 'bg-[#ECFDF5] border-[#14532D] text-[#14532D]'
                    : ped.estadoPago === 'Pendiente'
                      ? 'bg-[#FEFCE8] border-[#854D0E] text-[#854D0E]'
                      : 'bg-[#FDF2F7] border-[#F0D4E0] text-[#111113]';

                return (
                  <article
                    key={ped.id}
                    className="rounded-[4px] border border-[#EAE7E3] bg-white overflow-hidden"
                  >
                    <div className="p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="sr-mono text-[15px] font-semibold text-[#111113]">
                            Pedido #{ped.numeroPedido}
                          </h2>
                          <span
                            className={`sr-mono px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] border rounded-[3px] ${pagoColor}`}
                          >
                            {ped.estadoPago === 'Pagado'
                              ? 'Pagado'
                              : ped.estadoPago === 'Pendiente'
                                ? 'Pendiente'
                                : 'Saldo pendiente'}
                          </span>
                          <span className="sr-mono px-2.5 py-0.5 text-[10px] border border-[#EAE7E3] bg-[#FBF9F7] text-[#46464D] rounded-[3px]">
                            Armado: {ped.estadoArmado}
                          </span>
                          <span className="sr-mono px-2.5 py-0.5 text-[10px] border border-[#EAE7E3] bg-[#FBF9F7] text-[#46464D] rounded-[3px]">
                            Envío: {ped.estadoEnvio}
                          </span>
                        </div>
                        <p className="sr-mono text-[11px] text-[#6E6E77]">
                          Fecha {ped.fechaPedido} · {totalUnids} u. · Expreso:{' '}
                          {ped.transporte || 'A coordinar'}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-4">
                        <div className="text-left md:text-right sr-mono">
                          <p className="text-[16px] font-semibold text-[#111113]">
                            {formatARS(ped.totalFacturado)}
                          </p>
                          {ped.saldoPendiente > 0 && (
                            <p className="text-[11px] text-[#854D0E] font-semibold">
                              Saldo: {formatARS(ped.saldoPendiente)}
                            </p>
                          )}
                        </div>

                        <div className="mibi-no-print flex items-center gap-2">
                          {ped.saldoPendiente > 0 && (
                            <Link
                              href={`/tienda/checkout/${ped.id}`}
                              className="px-3.5 py-2 bg-[#F4B6CE] hover:bg-[#ECA2BF] border border-[#111113] text-[#111113] text-[12px] font-semibold rounded-[3px] inline-flex items-center gap-1.5 transition-colors"
                            >
                              <span>Continuar pago</span>
                              <ArrowRight className="w-3.5 h-3.5" />
                            </Link>
                          )}
                          <button
                            type="button"
                            onClick={() => handleRepetirPedido(ped)}
                            className="px-3.5 py-2 border border-[#EAE7E3] bg-[#FBF9F7] hover:border-[#111113] text-[12px] font-semibold text-[#111113] rounded-[3px] inline-flex items-center gap-1.5 transition-colors"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>Repetir</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : ped.id)}
                            aria-expanded={expanded}
                            aria-label="Ver detalle del pedido"
                            className="w-9 h-9 border border-[#EAE7E3] bg-[#FBF9F7] hover:border-[#111113] rounded-[3px] inline-flex items-center justify-center text-[#111113]"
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
                      <div className="sr-slide-down bg-[#FBF9F7] border-t border-[#EAE7E3] px-5 sm:px-6 py-4 space-y-4">
                        <div className="flex flex-wrap items-center justify-between gap-3 text-[12px]">
                          <div className="flex flex-wrap items-center gap-4">
                            {ped.nroSeguimiento && (
                              <div className="flex items-center gap-2 sr-mono">
                                <span className="text-[#6E6E77]">Guía:</span>
                                <strong className="text-[#111113]">{ped.nroSeguimiento}</strong>
                                <button
                                  type="button"
                                  onClick={() => handleCopyTracking(ped.id, ped.nroSeguimiento)}
                                  className="px-2.5 py-0.5 bg-white border border-[#EAE7E3] text-[11px] font-semibold rounded-[3px] inline-flex items-center gap-1"
                                >
                                  {copiedTrackingId === ped.id ? (
                                    <>
                                      <Check className="w-3 h-3 text-[#14532D]" />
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
                            className="mibi-no-print text-[12px] font-semibold text-[#111113] inline-flex items-center gap-1.5 underline decoration-[#F4B6CE] decoration-2 underline-offset-4"
                          >
                            <Printer className="w-3.5 h-3.5" />
                            <span>Imprimir comprobante</span>
                          </button>
                        </div>

                        <div className="bg-white border border-[#EAE7E3] rounded-[3px] divide-y divide-[#EAE7E3]">
                          {ped.lineas.map((l) => (
                            <div
                              key={l.idLinea}
                              className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[12px]"
                            >
                              <div>
                                <p className="font-medium text-[#111113]">
                                  {l.nombreProducto}{' '}
                                  <span className="sr-mono text-[#6E6E77]">({l.idGrupo})</span>
                                </p>
                                <p className="sr-mono text-[11px] text-[#46464D]">
                                  {l.desglose.map((d) => `${d.etiqueta}: ${d.cantidad}`).join(' · ')}
                                </p>
                              </div>
                              <div className="text-right sr-mono">
                                <span className="font-semibold text-[#111113]">
                                  {l.cantidadTotal} u. × {formatARS(l.precioUnitarioNeto)}
                                </span>
                              </div>
                            </div>
                          ))}
                        </div>

                        <div className="flex flex-wrap justify-end gap-6 sr-mono text-[12px] text-[#46464D]">
                          <span>Neto gravado: {formatARS(ped.baseImponible)}</span>
                          <span>IVA 21%: {formatARS(ped.iva21)}</span>
                          <span className="font-semibold text-[#111113]">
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
          <div className="lg:col-span-5 rounded-[4px] border border-[#F0D4E0] border-l-[4px] border-l-[#F4B6CE] bg-[#FDF2F7] p-6 space-y-4">
            <p className="sr-eyebrow text-[#46464D]">Datos fiscales registrados</p>
            <div className="space-y-3 text-[13px]">
              <div>
                <p className="sr-mono text-[10px] uppercase text-[#6E6E77]">Razón social</p>
                <p className="font-semibold text-[#111113]">{cliente.razonSocial}</p>
              </div>
              <div>
                <p className="sr-mono text-[10px] uppercase text-[#6E6E77]">CUIT</p>
                <p className="font-semibold text-[#111113] sr-mono">{cliente.cuit}</p>
              </div>
              <div>
                <p className="sr-mono text-[10px] uppercase text-[#6E6E77]">Condición frente al IVA</p>
                <p className="font-semibold text-[#111113]">{cliente.condicionIva}</p>
              </div>
              <div>
                <p className="sr-mono text-[10px] uppercase text-[#6E6E77]">Domicilio fiscal</p>
                <p className="font-semibold text-[#111113]">{cliente.domicilioFiscal}</p>
              </div>
              <div>
                <p className="sr-mono text-[10px] uppercase text-[#6E6E77]">Email de acceso</p>
                <p className="font-semibold text-[#111113] sr-mono">{cliente.email}</p>
              </div>
            </div>
            <p className="pt-3 border-t border-[#F0D4E0] text-[11px] text-[#46464D]">
              Para modificar razón social o CUIT, contactate con tu asesor comercial MIBI.
            </p>
          </div>

          <form
            onSubmit={handleGuardarPerfil}
            className="lg:col-span-7 rounded-[4px] border border-[#EAE7E3] bg-white p-6 space-y-4"
          >
            <p className="sr-eyebrow text-[#46464D]">Contacto y logística de despacho</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block sr-mono text-[11px] uppercase font-semibold text-[#111113] mb-1.5">
                  WhatsApp comercial
                </label>
                <input
                  type="tel"
                  required
                  value={whatsapp}
                  onChange={(e) => setWhatsapp(e.target.value)}
                  className="sr-input sr-mono"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase font-semibold text-[#111113] mb-1.5">
                  Transporte habitual
                </label>
                <input
                  type="text"
                  value={transporteHabitual}
                  onChange={(e) => setTransporteHabitual(e.target.value)}
                  className="sr-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="block sr-mono text-[11px] uppercase font-semibold text-[#111113] mb-1.5">
                  Domicilio de entrega
                </label>
                <input
                  type="text"
                  required
                  value={domicilioEntrega}
                  onChange={(e) => setDomicilioEntrega(e.target.value)}
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase font-semibold text-[#111113] mb-1.5">
                  Localidad
                </label>
                <input
                  type="text"
                  required
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="sr-input"
                />
              </div>

              <div>
                <label className="block sr-mono text-[11px] uppercase font-semibold text-[#111113] mb-1.5">
                  Provincia
                </label>
                <input
                  type="text"
                  required
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className="sr-input"
                />
              </div>
            </div>

            {perfilFeedback && (
              <div
                className={`p-3 rounded-[3px] border text-[12px] font-medium ${
                  perfilFeedback.ok
                    ? 'bg-[#ECFDF5] border-[#14532D] text-[#14532D]'
                    : 'bg-[#FEE2E2] border-[#FECACA] text-[#991B1B]'
                }`}
              >
                {perfilFeedback.msg}
              </div>
            )}

            <button type="submit" disabled={savingPerfil} className="sr-btn-pink">
              {savingPerfil ? 'Guardando...' : 'Guardar datos de entrega'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}
