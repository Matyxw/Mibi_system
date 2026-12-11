'use client';

import { useMemo, useState } from 'react';
import { Eye, Landmark, Search } from 'lucide-react';
import { CUENTAS_DESTINO_PAGO, formatARS, MEDIOS_PAGO_LEDGER_LABELS } from '@/lib/finanzas';
import { construirLibroCaja } from '@/lib/tesoreria';
import { formatDateAR } from '@/lib/tiempo-ar';
import type { CuentaDestinoPago, MedioPagoLedger, PagoPedido, Pedido } from '@/lib/types';

export interface VisorComprobanteTarget {
  tipo: 'pago' | 'cheque';
  id: string;
  titulo: string;
  subtitulo?: string;
  mimeType?: string | null;
  nombreArchivo?: string;
}

interface LibroCajaTabProps {
  pedidos: ReadonlyArray<Pedido>;
  onAbrirPedido: (pedidoId: string) => void;
  onVerComprobante: (target: VisorComprobanteTarget) => void;
}

const MEDIO_OPCIONES: ReadonlyArray<{ value: MedioPagoLedger | 'TODOS'; label: string }> = [
  { value: 'TODOS', label: 'Todos' },
  { value: 'TRANSFERENCIA', label: 'Transferencia' },
  { value: 'EFECTIVO', label: 'Efectivo' },
  { value: 'QR_MODO', label: 'QR / MODO' },
  { value: 'TARJETA', label: 'Tarjeta' },
  { value: 'RETENCION_NC', label: 'Retención / NC' }
];

export function LibroCajaTab({
  pedidos,
  onAbrirPedido,
  onVerComprobante
}: LibroCajaTabProps) {
  const [cuentaFiltro, setCuentaFiltro] = useState<CuentaDestinoPago | 'TODAS'>('TODAS');
  const [medioFiltro, setMedioFiltro] = useState<MedioPagoLedger | 'TODOS'>('TODOS');
  const [desdeISO, setDesdeISO] = useState<string>('');
  const [hastaISO, setHastaISO] = useState<string>('');
  const [incluirAnulados, setIncluirAnulados] = useState<boolean>(false);
  const [busqueda, setBusqueda] = useState<string>('');

  // Resumen por cuenta sobre rango/medio/búsqueda (mantiene visibles las 4 tarjetas al filtrar una cuenta)
  const resumenCuentasGlobal = useMemo(
    () =>
      construirLibroCaja(pedidos, {
        cuentaDestino: 'TODAS',
        medio: medioFiltro,
        desdeISO: desdeISO || undefined,
        hastaISO: hastaISO || undefined,
        incluirAnulados,
        busqueda
      }),
    [pedidos, medioFiltro, desdeISO, hastaISO, incluirAnulados, busqueda]
  );

  const libroFiltrado = useMemo(
    () =>
      construirLibroCaja(pedidos, {
        cuentaDestino: cuentaFiltro,
        medio: medioFiltro,
        desdeISO: desdeISO || undefined,
        hastaISO: hastaISO || undefined,
        incluirAnulados,
        busqueda
      }),
    [pedidos, cuentaFiltro, medioFiltro, desdeISO, hastaISO, incluirAnulados, busqueda]
  );

  const abrirVisorPago = (pago: PagoPedido, numeroPedido: string): void => {
    onVerComprobante({
      tipo: 'pago',
      id: pago.id,
      titulo: `Comprobante · ${formatARS(pago.monto)} (${pago.cuentaDestino})`,
      subtitulo: `Pedido #${numeroPedido}${pago.referencia ? ` · Ref: ${pago.referencia}` : ''}`,
      mimeType: pago.comprobanteMimeType ?? null,
      nombreArchivo: pago.comprobanteNombreArchivo
    });
  };

  return (
    <div className="p-4 sm:p-5 space-y-4">
      {/* Franja de totales por Cuenta Bancaria (4 tarjetas clickeables) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
        {CUENTAS_DESTINO_PAGO.map((cuenta) => {
          const stat = resumenCuentasGlobal.totalesPorCuenta[cuenta];
          const activa = cuentaFiltro === cuenta;
          return (
            <button
              key={cuenta}
              type="button"
              onClick={() => setCuentaFiltro((prev) => (prev === cuenta ? 'TODAS' : cuenta))}
              className={`text-left rounded-[12px] px-3.5 py-2.5 border transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
                activa
                  ? 'border-[#1D1D1F] bg-[#1D1D1F] text-white dark:border-[#F5F5F7] dark:bg-[#232329] dark:text-[#F5F5F7]'
                  : 'border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-[11px] font-medium flex items-center gap-1.5 ${
                    activa ? 'text-white/80 dark:text-[#D4D4D8]' : 'text-[#6E6E73] dark:text-[#A1A1AA]'
                  }`}
                >
                  <Landmark className="w-3 h-3" strokeWidth={1.75} />
                  {cuenta}
                </span>
                <span
                  className={`erp-num text-[10px] px-1.5 py-0.5 rounded-full ${
                    activa
                      ? 'bg-white/15 text-white'
                      : 'bg-black/[0.05] dark:bg-white/[0.07] text-[#6E6E73] dark:text-[#A1A1AA]'
                  }`}
                >
                  {stat.cantidad}
                </span>
              </div>
              <div className="mt-1 text-[16px] font-semibold tracking-[-0.01em] erp-num">
                {formatARS(stat.monto)}
              </div>
            </button>
          );
        })}
      </div>

      {/* Barra de Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {MEDIO_OPCIONES.map((opt) => {
            const active = medioFiltro === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => setMedioFiltro(opt.value)}
                className={`px-2.5 h-7 rounded-full text-[11.5px] font-medium border transition-colors ${
                  active
                    ? 'bg-[#1D1D1F] text-white border-[#1D1D1F] dark:bg-[#F5F5F7] dark:text-[#09090B] dark:border-[#F5F5F7]'
                    : 'bg-white dark:bg-[#141418] text-[#6E6E73] dark:text-[#A1A1AA] border-black/[0.08] dark:border-white/[0.08] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-[11.5px]">
            <input
              type="date"
              value={desdeISO}
              onChange={(e) => setDesdeISO(e.target.value)}
              aria-label="Fecha desde"
              className="erp-input h-8 px-2.5 text-[12px] erp-num"
            />
            <span className="text-[#8E8E93]">a</span>
            <input
              type="date"
              value={hastaISO}
              onChange={(e) => setHastaISO(e.target.value)}
              aria-label="Fecha hasta"
              className="erp-input h-8 px-2.5 text-[12px] erp-num"
            />
          </div>

          <button
            type="button"
            onClick={() => setIncluirAnulados((v) => !v)}
            className={`px-2.5 h-8 rounded-[10px] text-[11.5px] font-medium border transition-colors ${
              incluirAnulados
                ? 'bg-red-500/10 text-red-700 border-red-500/30 dark:text-red-300'
                : 'bg-white dark:bg-[#141418] text-[#6E6E73] dark:text-[#A1A1AA] border-black/[0.08] dark:border-white/[0.08]'
            }`}
          >
            Ver anulados
          </button>

          <div className="relative flex-1 min-w-[190px] sm:w-56">
            <Search
              className="w-3.5 h-3.5 text-[#8E8E93] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Cliente, #pedido o ref..."
              className="erp-input w-full h-8 pl-8 pr-2.5 text-[12px]"
            />
          </div>
        </div>
      </div>

      {/* Tabla Desktop */}
      {libroFiltrado.movimientos.length === 0 ? (
        <div className="erp-surface rounded-[14px] px-4 py-10 text-center text-[13px] text-[#6E6E73] dark:text-[#A1A1AA]">
          No hay movimientos registrados para los filtros seleccionados.
        </div>
      ) : (
        <>
          <div className="hidden md:block erp-surface rounded-[14px] overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-black/[0.06] dark:border-white/[0.08] h-9 text-[11px] font-medium text-[#8E8E93] dark:text-[#71717A]">
                    <th className="px-3.5">Fecha</th>
                    <th className="px-3.5">Cuenta</th>
                    <th className="px-3.5">Medio</th>
                    <th className="px-3.5">Cliente / Pedido</th>
                    <th className="px-3.5">Referencia</th>
                    <th className="px-3.5">Estado</th>
                    <th className="px-3.5 text-center">Comp.</th>
                    <th className="px-3.5 text-right">Monto</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[12.5px]">
                  {libroFiltrado.movimientos.map(({ pago, pedidoId, numeroPedido, cliente }) => {
                    const anulado = pago.estado === 'ANULADO';
                    return (
                      <tr
                        key={pago.id}
                        className="hover:bg-black/[0.015] dark:hover:bg-white/[0.02] transition-colors"
                      >
                        <td className="px-3.5 py-2.5 erp-num whitespace-nowrap text-[#6E6E73] dark:text-[#A1A1AA]">
                          {formatDateAR(pago.fechaPago)}
                        </td>
                        <td className="px-3.5 py-2.5 font-medium text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
                          {pago.cuentaDestino}
                        </td>
                        <td className="px-3.5 py-2.5 text-[#6E6E73] dark:text-[#A1A1AA] whitespace-nowrap">
                          {MEDIOS_PAGO_LEDGER_LABELS[pago.medio] ?? pago.medio}
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate max-w-[230px]">
                            {cliente}
                          </div>
                          <button
                            type="button"
                            onClick={() => onAbrirPedido(pedidoId)}
                            className="erp-num text-[11px] text-[#E05279] dark:text-[#F4B6CE] hover:underline"
                          >
                            Pedido #{numeroPedido}
                          </button>
                        </td>
                        <td className="px-3.5 py-2.5">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="text-[#1D1D1F] dark:text-[#E4E4E7] truncate max-w-[180px]">
                              {pago.referencia || '—'}
                            </span>
                            {pago.origenCarga !== 'ERP' && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-medium bg-black/[0.05] dark:bg-white/[0.08] text-[#6E6E73] dark:text-[#A1A1AA]">
                                {pago.origenCarga === 'TIENDA_WEB' ? 'Web' : 'Migración'}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="px-3.5 py-2.5 whitespace-nowrap">
                          {anulado ? (
                            <div>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-red-500/10 text-red-700 dark:text-red-300">
                                Anulado
                              </span>
                              {pago.motivoAnulacion && (
                                <div className="text-[10.5px] text-red-600/80 dark:text-red-400/80 truncate max-w-[150px]">
                                  {pago.motivoAnulacion}
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                              Acreditado
                            </span>
                          )}
                        </td>
                        <td className="px-3.5 py-2.5 text-center">
                          {pago.tieneComprobante ? (
                            <button
                              type="button"
                              onClick={() => abrirVisorPago(pago, numeroPedido)}
                              className="erp-btn-secondary inline-flex items-center gap-1 px-2 h-6 text-[11px] font-medium"
                            >
                              <Eye className="w-3 h-3" strokeWidth={1.6} />
                              Ver
                            </button>
                          ) : (
                            <span className="text-[#8E8E93]">—</span>
                          )}
                        </td>
                        <td
                          className={`px-3.5 py-2.5 text-right erp-num font-semibold whitespace-nowrap ${
                            anulado
                              ? 'line-through text-[#8E8E93] dark:text-[#71717A]'
                              : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                          }`}
                        >
                          {formatARS(pago.monto)}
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
            {libroFiltrado.movimientos.map(({ pago, pedidoId, numeroPedido, cliente }) => {
              const anulado = pago.estado === 'ANULADO';
              return (
                <div key={pago.id} className="erp-surface rounded-[12px] p-3 space-y-1.5 text-[12px]">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {cliente}
                    </span>
                    <span
                      className={`erp-num font-semibold shrink-0 ${
                        anulado ? 'line-through text-[#8E8E93]' : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {formatARS(pago.monto)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                    <span>
                      {formatDateAR(pago.fechaPago)} · {pago.cuentaDestino} ·{' '}
                      {MEDIOS_PAGO_LEDGER_LABELS[pago.medio] ?? pago.medio}
                    </span>
                    <button
                      type="button"
                      onClick={() => onAbrirPedido(pedidoId)}
                      className="erp-num text-[#E05279] dark:text-[#F4B6CE] font-medium"
                    >
                      #{numeroPedido}
                    </button>
                  </div>
                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-[#8E8E93] truncate">
                      {anulado
                        ? `Anulado${pago.motivoAnulacion ? `: ${pago.motivoAnulacion}` : ''}`
                        : pago.referencia || 'Sin referencia'}
                    </span>
                    {pago.tieneComprobante && (
                      <button
                        type="button"
                        onClick={() => abrirVisorPago(pago, numeroPedido)}
                        className="erp-btn-secondary inline-flex items-center gap-1 px-2 h-6 text-[11px] font-medium shrink-0"
                      >
                        <Eye className="w-3 h-3" strokeWidth={1.6} />
                        Ver
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Resumen total del rango filtrado */}
          <div className="rounded-[12px] border border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[12px]">
            <span className="text-[#6E6E73] dark:text-[#A1A1AA]">
              Total acreditado en el filtro ({libroFiltrado.cantidadAcreditadosFiltrados} movimientos
              {libroFiltrado.cantidadAnuladosVisibles > 0
                ? ` · ${libroFiltrado.cantidadAnuladosVisibles} anulados excluidos`
                : ''}
              )
            </span>
            <span className="erp-num text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatARS(libroFiltrado.totalAcreditadoFiltrado)}
            </span>
          </div>
        </>
      )}
    </div>
  );
}
