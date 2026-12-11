'use client';

import { useMemo, useState } from 'react';
import { Check, Eye, PackageCheck, Search } from 'lucide-react';
import { formatARS, formatARSCompacto } from '@/lib/finanzas';
import {
  construirCarteraGlobalCheques,
  normalizarClaveCliente,
  type ItemCarteraCheque
} from '@/lib/tesoreria';
import { formatDateAR, getTodayARISO } from '@/lib/tiempo-ar';
import type { Pedido } from '@/lib/types';
import type { VisorComprobanteTarget } from './libro-caja-tab';

type FiltroCartera =
  | 'PENDIENTES'
  | 'AL_COBRO'
  | 'PROX_7D'
  | 'PROX_30D'
  | 'POR_RECIBIR'
  | 'ACREDITADO'
  | 'RECHAZADO';

interface CarteraChequesTabProps {
  pedidos: ReadonlyArray<Pedido>;
  pendingKeys: Set<string>;
  onAbrirPedido: (pedidoId: string) => void;
  onActualizarEstadoCheque: (
    pedido: Pedido,
    chequeId: string,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
    motivoRechazo?: string
  ) => Promise<boolean>;
  onVerComprobante: (target: VisorComprobanteTarget) => void;
}

const FILTRO_CHIPS: ReadonlyArray<{ value: FiltroCartera; label: string }> = [
  { value: 'PENDIENTES', label: 'Pendientes' },
  { value: 'AL_COBRO', label: 'Al cobro' },
  { value: 'PROX_7D', label: 'Próx. 7d' },
  { value: 'PROX_30D', label: 'Próx. 30d' },
  { value: 'POR_RECIBIR', label: 'Por recibir' },
  { value: 'ACREDITADO', label: 'Acreditados' },
  { value: 'RECHAZADO', label: 'Rechazados' }
];

export function CarteraChequesTab({
  pedidos,
  pendingKeys,
  onAbrirPedido,
  onActualizarEstadoCheque,
  onVerComprobante
}: CarteraChequesTabProps) {
  const hoyISO = getTodayARISO();
  const [filtro, setFiltro] = useState<FiltroCartera>('PENDIENTES');
  const [busqueda, setBusqueda] = useState<string>('');
  const [confirmEarlyId, setConfirmEarlyId] = useState<string | null>(null);

  const cartera = useMemo(
    () => construirCarteraGlobalCheques(pedidos, hoyISO),
    [pedidos, hoyISO]
  );

  const pedidosById = useMemo(() => {
    const m = new Map<string, Pedido>();
    for (const p of pedidos) {
      if (!p.deletedAt) m.set(p.id, p);
    }
    return m;
  }, [pedidos]);

  const itemsFiltrados = useMemo(() => {
    const q = normalizarClaveCliente(busqueda);
    return cartera.items.filter((item) => {
      if (filtro === 'PENDIENTES') {
        if (
          item.bucket !== 'AL_COBRO' &&
          item.bucket !== 'PROX_7D' &&
          item.bucket !== 'PROX_30D' &&
          item.bucket !== 'MAS_30D'
        ) {
          return false;
        }
      } else if (item.bucket !== filtro) {
        return false;
      }

      if (!q) return true;
      const hay = normalizarClaveCliente(
        `${item.cliente} #${item.numeroPedido} ${item.numeroPedido} ${item.cheque.banco} ${item.cheque.emisor} ${item.cheque.numeroCheque}`
      );
      return hay.includes(q);
    });
  }, [cartera.items, filtro, busqueda]);

  const formatUrgencia = (item: ItemCarteraCheque): { texto: string; toneClass: string } => {
    if (item.bucket === 'POR_RECIBIR') {
      return {
        texto: 'Por recibir',
        toneClass: 'text-amber-700 dark:text-amber-300'
      };
    }
    if (item.bucket === 'ACREDITADO') {
      return {
        texto: 'Acreditado',
        toneClass: 'text-emerald-700 dark:text-emerald-400'
      };
    }
    if (item.bucket === 'RECHAZADO') {
      return {
        texto: 'Rechazado',
        toneClass: 'text-red-700 dark:text-red-400'
      };
    }
    if (item.diasParaVencimiento < 0) {
      return {
        texto: `Vencido ${Math.abs(item.diasParaVencimiento)}d`,
        toneClass: 'text-red-600 dark:text-red-400 font-semibold'
      };
    }
    if (item.diasParaVencimiento === 0) {
      return {
        texto: 'Hoy',
        toneClass: 'text-amber-600 dark:text-amber-400 font-semibold'
      };
    }
    return {
      texto: `En ${item.diasParaVencimiento}d`,
      toneClass: 'text-[#6E6E73] dark:text-[#A1A1AA]'
    };
  };

  const abrirVisorCheque = (item: ItemCarteraCheque): void => {
    onVerComprobante({
      tipo: 'cheque',
      id: item.cheque.id,
      titulo: `Comprobante · ${item.cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Cheque'} ${
        item.cheque.numeroCheque ? `#${item.cheque.numeroCheque}` : ''
      } · ${formatARS(item.cheque.monto)}`,
      subtitulo: `${item.cliente} · Pedido #${item.numeroPedido} · ${item.cheque.banco || 'Sin banco'}`
    });
  };

  const ejecutarAccionCheque = async (
    item: ItemCarteraCheque,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR'
  ): Promise<void> => {
    const ped = pedidosById.get(item.pedidoId);
    if (!ped) return;
    await onActualizarEstadoCheque(ped, item.cheque.id, accion);
    setConfirmEarlyId(null);
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      {/* Franja Superior de Liquidez (4 KPIs sobrios) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        <button
          type="button"
          onClick={() => setFiltro((prev) => (prev === 'AL_COBRO' ? 'PENDIENTES' : 'AL_COBRO'))}
          className={`text-left rounded-[12px] px-3.5 py-2.5 border transition-colors ${
            filtro === 'AL_COBRO'
              ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white dark:border-[#F5F5F7] dark:bg-[#232329]'
              : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={filtro === 'AL_COBRO' ? 'text-white/80' : 'text-[#6E6E73] dark:text-[#A1A1AA]'}>
              Al cobro
            </span>
            {cartera.totales.alCobro.cantidad > 0 && (
              <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-red-500">
                <span className="w-1.5 h-1.5 rounded-full bg-red-500" />
                {cartera.totales.alCobro.cantidad}
              </span>
            )}
          </div>
          <div className="mt-1 text-[16px] font-semibold erp-num">
            {formatARS(cartera.totales.alCobro.monto)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFiltro((prev) => (prev === 'PROX_7D' ? 'PENDIENTES' : 'PROX_7D'))}
          className={`text-left rounded-[12px] px-3.5 py-2.5 border transition-colors ${
            filtro === 'PROX_7D'
              ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white dark:border-[#F5F5F7] dark:bg-[#232329]'
              : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={filtro === 'PROX_7D' ? 'text-white/80' : 'text-[#6E6E73] dark:text-[#A1A1AA]'}>
              Próx. 7 días
            </span>
            <span className="erp-num text-[10px] opacity-75">{cartera.totales.prox7d.cantidad}</span>
          </div>
          <div className="mt-1 text-[16px] font-semibold erp-num">
            {formatARS(cartera.totales.prox7d.monto)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFiltro((prev) => (prev === 'PROX_30D' ? 'PENDIENTES' : 'PROX_30D'))}
          className={`text-left rounded-[12px] px-3.5 py-2.5 border transition-colors ${
            filtro === 'PROX_30D'
              ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white dark:border-[#F5F5F7] dark:bg-[#232329]'
              : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={filtro === 'PROX_30D' ? 'text-white/80' : 'text-[#6E6E73] dark:text-[#A1A1AA]'}>
              Próx. 30 días
            </span>
            <span className="erp-num text-[10px] opacity-75">{cartera.totales.prox30d.cantidad}</span>
          </div>
          <div className="mt-1 text-[16px] font-semibold erp-num">
            {formatARS(cartera.totales.prox30d.monto)}
          </div>
        </button>

        <button
          type="button"
          onClick={() => setFiltro((prev) => (prev === 'POR_RECIBIR' ? 'PENDIENTES' : 'POR_RECIBIR'))}
          className={`text-left rounded-[12px] px-3.5 py-2.5 border transition-colors ${
            filtro === 'POR_RECIBIR'
              ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white dark:border-[#F5F5F7] dark:bg-[#232329]'
              : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-[11px]">
            <span className={filtro === 'POR_RECIBIR' ? 'text-white/80' : 'text-[#6E6E73] dark:text-[#A1A1AA]'}>
              Por recibir (Web)
            </span>
            <span className="erp-num text-[10px] opacity-75">{cartera.totales.porRecibir.cantidad}</span>
          </div>
          <div className="mt-1 text-[16px] font-semibold erp-num">
            {formatARS(cartera.totales.porRecibir.monto)}
          </div>
        </button>
      </div>

      {/* Proyección Mensual de Cashflow */}
      {cartera.proyeccionMensual.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-[11.5px]">
          <span className="text-[#6E6E73] dark:text-[#A1A1AA] font-medium mr-1">
            Cashflow proyectado:
          </span>
          {cartera.proyeccionMensual.map((mes) => (
            <span
              key={mes.mesClave}
              className="erp-num inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-black/[0.04] dark:bg-white/[0.06] text-[#1D1D1F] dark:text-[#E4E4E7]"
            >
              <span className="font-medium">{mes.mesLabel}:</span>
              <span className="font-semibold">{formatARSCompacto(mes.monto)}</span>
              <span className="text-[#8E8E93]">({mes.cantidad})</span>
            </span>
          ))}
        </div>
      )}

      {/* Barra de Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {FILTRO_CHIPS.map((chip) => {
            const active = filtro === chip.value;
            return (
              <button
                key={chip.value}
                type="button"
                onClick={() => setFiltro(chip.value)}
                className={`px-2.5 h-7 rounded-full text-[11.5px] font-medium border transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F] dark:bg-[#F5F5F7] dark:text-[#09090B] dark:border-[#F5F5F7]'
                    : 'bg-white dark:bg-[#141418] text-[#6E6E73] dark:text-[#A1A1AA] border-black/[0.08] dark:border-white/[0.08] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full lg:w-72">
          <Search
            className="w-3.5 h-3.5 text-[#8E8E93] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
            strokeWidth={1.75}
          />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Cliente, banco, emisor, N.º o #pedido..."
            className="erp-input w-full h-8 pl-8 pr-2.5 text-[12px]"
          />
        </div>
      </div>

      {/* Tabla Desktop + Cards Mobile */}
      {itemsFiltrados.length === 0 ? (
        <div className="erp-surface rounded-[14px] px-4 py-10 text-center text-[13px] text-[#6E6E73] dark:text-[#A1A1AA]">
          No hay cheques en esta categoría con los filtros actuales.
        </div>
      ) : (
        <>
          <div className="hidden md:block erp-surface rounded-[14px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/[0.06] dark:border-white/[0.08] h-9 text-[11px] font-medium text-[#8E8E93] dark:text-[#71717A]">
                    <th className="px-3.5">Cobro / Urgencia</th>
                    <th className="px-3.5">Cliente / Pedido</th>
                    <th className="px-3.5">Tipo / Banco / N.º</th>
                    <th className="px-3.5 text-right">Monto</th>
                    <th className="px-3.5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[12.5px]">
                  {itemsFiltrados.map((item) => {
                    const urg = formatUrgencia(item);
                    const busy =
                      pendingKeys.has(`cheques:estado:${item.pedidoId}`) ||
                      pendingKeys.has(`cheques:recibir:${item.pedidoId}`);
                    const confirmandoAnticipado = confirmEarlyId === item.cheque.id;
                    return (
                      <tr
                        key={item.cheque.id}
                        className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          <div className="erp-num font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {item.cheque.fechaAcreditacion
                              ? formatDateAR(item.cheque.fechaAcreditacion)
                              : '—'}
                          </div>
                          <div className={`text-[11px] ${urg.toneClass}`}>{urg.texto}</div>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate max-w-[240px]">
                            {item.cliente}
                          </div>
                          <button
                            type="button"
                            onClick={() => onAbrirPedido(item.pedidoId)}
                            className="erp-num text-[11px] text-[#E05279] dark:text-[#F4B6CE] hover:underline"
                          >
                            Pedido #{item.numeroPedido}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-black/[0.05] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#E4E4E7]">
                              {item.cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Físico'}
                            </span>
                            <span className="text-[#1D1D1F] dark:text-[#E4E4E7]">
                              {item.cheque.banco || 'Sin banco'}
                            </span>
                            {item.cheque.numeroCheque && (
                              <span className="erp-num text-[#6E6E73] dark:text-[#A1A1AA]">
                                #{item.cheque.numeroCheque}
                              </span>
                            )}
                          </div>
                          {item.cheque.emisor && (
                            <div className="text-[11px] text-[#8E8E93] truncate max-w-[230px]">
                              Emisor: {item.cheque.emisor}
                            </div>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-right erp-num font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
                          {formatARS(item.cheque.monto)}
                        </td>
                        <td className="px-3.5 py-2.5 text-right whitespace-nowrap">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            {item.cheque.tieneComprobante && (
                              <button
                                type="button"
                                onClick={() => abrirVisorCheque(item)}
                                className="erp-btn-secondary inline-flex items-center gap-1 px-2.5 h-7 text-[11.5px] font-medium"
                              >
                                <Eye className="w-3.5 h-3.5" strokeWidth={1.6} />
                                Ver comp.
                              </button>
                            )}

                            {item.cheque.estado === 'POR_RECIBIR' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void ejecutarAccionCheque(item, 'CONFIRMAR_RECIBIDO')}
                                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-[8px] text-[11.5px] font-medium bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#09090B] transition-colors disabled:opacity-40"
                              >
                                <PackageCheck className="w-3.5 h-3.5" strokeWidth={1.6} />
                                Confirmar recibido
                              </button>
                            )}

                            {item.cheque.estado === 'PENDIENTE' && !confirmandoAnticipado && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  if (item.diasParaVencimiento <= 0) {
                                    void ejecutarAccionCheque(item, 'ACREDITAR');
                                  } else {
                                    setConfirmEarlyId(item.cheque.id);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 transition-colors disabled:opacity-40"
                              >
                                <Check className="w-3.5 h-3.5" strokeWidth={1.8} />
                                Acreditar
                              </button>
                            )}

                            {item.cheque.estado === 'PENDIENTE' && confirmandoAnticipado && (
                              <div className="inline-flex items-center gap-1 bg-amber-500/10 border border-amber-500/25 rounded-[8px] px-2 h-7 text-[11px]">
                                <span className="text-amber-800 dark:text-amber-200">
                                  ¿Acreditar antes de fecha?
                                </span>
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => void ejecutarAccionCheque(item, 'ACREDITAR')}
                                  className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-semibold"
                                >
                                  Sí
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmEarlyId(null)}
                                  className="px-1.5 py-0.5 rounded text-[#6E6E73] dark:text-[#A1A1AA]"
                                >
                                  No
                                </button>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Vista Mobile (< md, cero overflow) */}
          <div className="md:hidden space-y-2">
            {itemsFiltrados.map((item) => {
              const urg = formatUrgencia(item);
              const busy =
                pendingKeys.has(`cheques:estado:${item.pedidoId}`) ||
                pendingKeys.has(`cheques:recibir:${item.pedidoId}`);
              const confirmandoAnticipado = confirmEarlyId === item.cheque.id;
              return (
                <div key={item.cheque.id} className="erp-surface rounded-[12px] p-3 space-y-2 text-[12px]">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {item.cliente}
                      </div>
                      <button
                        type="button"
                        onClick={() => onAbrirPedido(item.pedidoId)}
                        className="erp-num text-[11px] text-[#E05279] dark:text-[#F4B6CE]"
                      >
                        Pedido #{item.numeroPedido}
                      </button>
                    </div>
                    <div className="text-right shrink-0">
                      <div className="erp-num font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatARS(item.cheque.monto)}
                      </div>
                      <div className={`text-[10.5px] ${urg.toneClass}`}>
                        {item.cheque.fechaAcreditacion
                          ? `${formatDateAR(item.cheque.fechaAcreditacion)} · ${urg.texto}`
                          : urg.texto}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-black/[0.05] dark:border-white/[0.06]">
                    <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                      {item.cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Físico'} ·{' '}
                      {item.cheque.banco || 'Sin banco'}
                      {item.cheque.numeroCheque ? ` #${item.cheque.numeroCheque}` : ''}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {item.cheque.tieneComprobante && (
                        <button
                          type="button"
                          onClick={() => abrirVisorCheque(item)}
                          className="erp-btn-secondary inline-flex items-center gap-1 px-2 h-7 text-[11px] font-medium"
                        >
                          <Eye className="w-3 h-3" strokeWidth={1.6} />
                          Ver
                        </button>
                      )}
                      {item.cheque.estado === 'POR_RECIBIR' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void ejecutarAccionCheque(item, 'CONFIRMAR_RECIBIDO')}
                          className="px-2.5 h-7 rounded-[8px] text-[11px] font-medium bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#09090B]"
                        >
                          Confirmar
                        </button>
                      )}
                      {item.cheque.estado === 'PENDIENTE' && !confirmandoAnticipado && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            if (item.diasParaVencimiento <= 0) {
                              void ejecutarAccionCheque(item, 'ACREDITAR');
                            } else {
                              setConfirmEarlyId(item.cheque.id);
                            }
                          }}
                          className="px-2.5 h-7 rounded-[8px] text-[11px] font-semibold bg-emerald-500/10 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"
                        >
                          Acreditar
                        </button>
                      )}
                    </div>
                  </div>

                  {confirmandoAnticipado && (
                    <div className="flex items-center justify-between gap-2 rounded-[8px] bg-amber-500/10 border border-amber-500/25 px-2.5 py-1.5 text-[11px]">
                      <span className="text-amber-800 dark:text-amber-200">
                        ¿Acreditar antes de fecha?
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void ejecutarAccionCheque(item, 'ACREDITAR')}
                          className="px-2 py-0.5 rounded bg-emerald-600 text-white font-semibold"
                        >
                          Sí
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmEarlyId(null)}
                          className="px-2 py-0.5 rounded text-[#6E6E73]"
                        >
                          No
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
