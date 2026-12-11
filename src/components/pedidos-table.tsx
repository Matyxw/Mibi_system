'use client';

import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Download } from 'lucide-react';
import {
  esDespachoAtrasado,
  formatARS,
  formatARSCompacto,
  formatShortDate,
  getDiasParaAcreditacionCheque,
  resumirChequesPedido
} from '@/lib/finanzas';
import { isDepositoRole, type DrawerFocusTarget, type Pedido } from '@/lib/types';
import { StatusPill } from './status-pill';

export type PedidoSortCol = 'numero' | 'cliente' | 'total' | 'pago' | 'estado';

interface PedidosTableProps {
  pedidosFiltrados: ReadonlyArray<Pedido>;
  selectedIds: ReadonlySet<string>;
  todosVisiblesSeleccionados: boolean;
  seleccionParcialVisible: boolean;
  esAdmin: boolean;
  esDeposito: boolean;
  hayFiltrosActivos: boolean;
  pendingKeys: ReadonlySet<string>;
  sortBy: PedidoSortCol | null;
  sortDir: 'asc' | 'desc';
  focusedRowId: string | null;
  onToggleSort: (col: PedidoSortCol) => void;
  onLimpiarFiltros: () => void;
  onToggleSelectAll: () => void;
  onToggleSelectRow: (id: string, shiftKey: boolean) => void;
  onOpenDrawer: (id: string, focusTarget?: DrawerFocusTarget) => void;
  onQuickArmado: (pedido: Pedido, nuevoEstado: 'En armado' | 'Listo') => Promise<void>;
  onConfirmarAcreditacion: (pedido: Pedido) => Promise<void>;
  onOpenCobroRapido?: (pedido: Pedido) => void;
  onExportarHojaDeposito: (pedido: Pedido) => void;
}

export function PedidosTable({
  pedidosFiltrados,
  selectedIds,
  todosVisiblesSeleccionados,
  seleccionParcialVisible,
  esAdmin,
  esDeposito,
  hayFiltrosActivos,
  pendingKeys,
  sortBy,
  sortDir,
  focusedRowId,
  onToggleSort,
  onLimpiarFiltros,
  onToggleSelectAll,
  onToggleSelectRow,
  onOpenDrawer,
  onQuickArmado,
  onConfirmarAcreditacion,
  onOpenCobroRapido,
  onExportarHojaDeposito
}: PedidosTableProps): React.JSX.Element {
  const headerCheckboxRef = useRef<HTMLInputElement | null>(null);
  const [confirmAcreditarId, setConfirmAcreditarId] = useState<string | null>(null);

  useEffect(() => {
    if (headerCheckboxRef.current) {
      headerCheckboxRef.current.indeterminate = seleccionParcialVisible;
    }
  }, [seleccionParcialVisible]);

  useEffect(() => {
    if (!confirmAcreditarId) return;
    const t = window.setTimeout(() => {
      setConfirmAcreditarId((curr) => (curr === confirmAcreditarId ? null : curr));
    }, 4000);
    return () => window.clearTimeout(t);
  }, [confirmAcreditarId]);

  const HojaIconButton = ({ pedido }: { pedido: Pedido }): React.JSX.Element => {
    const downloading = pendingKeys.has(`hoja:${pedido.id}`);
    return (
      <button
        type="button"
        disabled={downloading}
        onClick={() => onExportarHojaDeposito(pedido)}
        title="Descargar Hoja depósito (.xlsx)"
        aria-label={`Descargar Hoja depósito #${pedido.numeroPedido}`}
        className="erp-btn-secondary p-1.5 disabled:opacity-40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
      >
        <Download className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
      </button>
    );
  };

  const SortHeader = ({
    col,
    label,
    align = 'left'
  }: {
    col: PedidoSortCol;
    label: string;
    align?: 'left' | 'right';
  }) => {
    const activo = sortBy === col;
    return (
      <button
        type="button"
        onClick={() => onToggleSort(col)}
        className={`inline-flex items-center gap-1 text-[11px] font-medium transition-colors hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7] focus:outline-none focus-visible:underline ${
          align === 'right' ? 'ml-auto flex-row-reverse' : ''
        } ${
          activo ? 'text-[#1D1D1F] dark:text-[#F5F5F7]' : 'text-[#8E8E93] dark:text-[#71717A]'
        }`}
      >
        <span>{label}</span>
        {activo ? (
          sortDir === 'asc' ? (
            <ArrowUp className="w-3 h-3" strokeWidth={1.75} />
          ) : (
            <ArrowDown className="w-3 h-3" strokeWidth={1.75} />
          )
        ) : (
          <ArrowUpDown className="w-3 h-3 opacity-45" strokeWidth={1.5} />
        )}
      </button>
    );
  };

  const renderAccionPrincipal = (p: Pedido): React.JSX.Element => {
    const faltaDefinir = p.faltantesVariante > 0;
    const sinLineas = p.lineas.length === 0;
    const tieneMultiCheques = Array.isArray(p.cheques) && p.cheques.length > 0;
    const resumenCheques = tieneMultiCheques ? resumirChequesPedido(p.cheques!) : null;
    const esChequePendiente = tieneMultiCheques
      ? (resumenCheques?.cantidadPendientes ?? 0) > 0
      : p.medioPago === 'Cheque' && !p.chequeAcreditado;
    const diasCheque = getDiasParaAcreditacionCheque(p);
    const cantidadAlCobro = tieneMultiCheques
      ? (resumenCheques?.cantidadAlCobro ?? 0)
      : esChequePendiente && diasCheque !== null && diasCheque <= 0
        ? 1
        : 0;
    const chequeAlCobro = cantidadAlCobro > 0;
    const asigsDeposito = (p.asignaciones ?? []).filter((a) => isDepositoRole(a.usuarioRol));
    const busyArmado = pendingKeys.has(`armado:${p.id}`);
    const busyAcreditar = pendingKeys.has(`acreditar:${p.id}`);
    const busyHoja = pendingKeys.has(`hoja:${p.id}`);

    if (esDeposito) {
      if (p.estadoArmado === 'Por armar' && !faltaDefinir) {
        return (
          <>
            <button
              type="button"
              disabled={busyArmado}
              onClick={() => void onQuickArmado(p, 'En armado')}
              className="px-3 h-7 rounded-[8px] text-[12px] font-semibold bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#111114] dark:hover:bg-white transition-colors disabled:opacity-40"
            >
              {busyArmado ? 'Guardando...' : 'Empezar'}
            </button>
            {!sinLineas && <HojaIconButton pedido={p} />}
          </>
        );
      }
      if (p.estadoArmado === 'En armado' && !faltaDefinir) {
        return (
          <>
            <button
              type="button"
              disabled={busyArmado}
              onClick={() => void onQuickArmado(p, 'Listo')}
              className="px-3 h-7 rounded-[8px] text-[12px] font-semibold bg-emerald-600 text-white hover:bg-emerald-700 transition-colors disabled:opacity-40"
            >
              {busyArmado ? 'Guardando...' : 'Marcar listo'}
            </button>
            {!sinLineas && <HojaIconButton pedido={p} />}
          </>
        );
      }
      if (p.estadoArmado === 'Listo' && p.estadoEnvio === 'Pendiente') {
        return (
          <>
            <button
              type="button"
              onClick={() => onOpenDrawer(p.id, 'transporte')}
              className="erp-btn-secondary px-3 h-7 text-[12px] font-medium"
            >
              Despachar
            </button>
            {!sinLineas && <HojaIconButton pedido={p} />}
          </>
        );
      }
      if (!sinLineas && !faltaDefinir) {
        return (
          <button
            type="button"
            disabled={busyHoja}
            onClick={() => onExportarHojaDeposito(p)}
            className="erp-btn-secondary px-3 h-7 text-[12px] font-medium disabled:opacity-40"
          >
            Hoja depósito
          </button>
        );
      }
      return (
        <button
          type="button"
          onClick={() => onOpenDrawer(p.id)}
          className="erp-btn-ghost px-2.5 h-7 text-[12px] font-medium"
        >
          Ver detalle
        </button>
      );
    }

    return (
      <>
        {esAdmin && p.deudaSinRespaldo > 0.005 && onOpenCobroRapido && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onOpenCobroRapido(p);
            }}
            className="px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:hover:bg-emerald-500/25 transition-colors"
          >
            Cobrar
          </button>
        )}

        {faltaDefinir ? (
          <button
            type="button"
            onClick={() => onOpenDrawer(p.id, 'talles')}
            className="px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold bg-red-500/10 text-red-700 hover:bg-red-500/20 dark:bg-red-500/15 dark:text-red-300 transition-colors"
          >
            Definir talle
          </button>
        ) : esAdmin && chequeAlCobro ? (
          cantidadAlCobro >= 2 ? (
            <>
              <button
                type="button"
                onClick={() => onOpenDrawer(p.id, 'cheques')}
                className="px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 transition-colors"
              >
                Acreditar ({cantidadAlCobro})
              </button>
              {!sinLineas && <HojaIconButton pedido={p} />}
            </>
          ) : confirmAcreditarId === p.id ? (
            <div className="inline-flex items-center gap-1 rounded-[8px] bg-emerald-500/10 border border-emerald-500/25 px-2 h-7 text-[11px]">
              <span className="text-emerald-800 dark:text-emerald-200 font-medium">¿Acreditar?</span>
              <button
                type="button"
                disabled={busyAcreditar}
                onClick={() => {
                  setConfirmAcreditarId(null);
                  void onConfirmarAcreditacion(p);
                }}
                className="px-2 py-0.5 rounded-[6px] bg-emerald-600 text-white font-semibold hover:bg-emerald-700 disabled:opacity-40"
              >
                Sí
              </button>
              <button
                type="button"
                onClick={() => setConfirmAcreditarId(null)}
                className="px-1.5 py-0.5 text-[#6E6E73] hover:text-[#1D1D1F] dark:text-[#A1A1AA] dark:hover:text-white"
              >
                No
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={busyAcreditar}
                onClick={() => setConfirmAcreditarId(p.id)}
                className="px-2.5 h-7 rounded-[8px] text-[11.5px] font-semibold bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 transition-colors disabled:opacity-40"
              >
                {busyAcreditar ? 'Guardando...' : 'Acreditar'}
              </button>
              {!sinLineas && <HojaIconButton pedido={p} />}
            </>
          )
        ) : sinLineas ? (
          <button
            type="button"
            onClick={() => onOpenDrawer(p.id)}
            className="erp-btn-ghost px-2.5 h-7 text-[11.5px] font-medium"
          >
            Ver detalle
          </button>
        ) : esAdmin && asigsDeposito.length === 0 && p.estadoEnvio === 'Pendiente' ? (
          <>
            <button
              type="button"
              onClick={() => onOpenDrawer(p.id, 'derivacion')}
              className="px-2.5 h-7 rounded-[8px] text-[11.5px] font-medium border border-black/[0.12] dark:border-white/[0.12] bg-transparent text-[#1D1D1F] dark:text-[#D4D4D8] hover:bg-black/[0.05] dark:hover:bg-white/[0.08] transition-colors"
            >
              A depósito
            </button>
            <HojaIconButton pedido={p} />
          </>
        ) : !sinLineas && !faltaDefinir ? (
          <HojaIconButton pedido={p} />
        ) : null}
      </>
    );
  };

  return (
    <div className="erp-surface rounded-[14px] overflow-hidden">
      {/* Vista Escritorio */}
      <div className="hidden md:block overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b border-black/[0.06] dark:border-white/[0.08] h-10">
              <th className="pl-4 pr-2 w-10">
                <input
                  ref={headerCheckboxRef}
                  type="checkbox"
                  checked={todosVisiblesSeleccionados}
                  onChange={onToggleSelectAll}
                  disabled={pedidosFiltrados.length === 0}
                  aria-label="Seleccionar todos los pedidos visibles"
                  className="w-4 h-4 rounded border-black/20 dark:border-white/25 accent-[#1D1D1F] dark:accent-[#F4B6CE] cursor-pointer align-middle disabled:opacity-30"
                />
              </th>
              <th className="pl-2 pr-2 lg:pr-3">
                <SortHeader col="numero" label="Pedido" />
              </th>
              <th className="px-2 lg:px-3">
                <SortHeader col="cliente" label={esDeposito ? 'Cliente y Nota' : 'Cliente'} />
              </th>
              {esDeposito ? (
                <>
                  <th className="px-2 lg:px-3 text-[11px] font-medium text-[#8E8E93] dark:text-[#71717A]">
                    Unidades
                  </th>
                  <th className="px-2 lg:px-3 text-[11px] font-medium text-[#8E8E93] dark:text-[#71717A]">
                    Despacho
                  </th>
                  <th className="px-2 lg:px-3">
                    <SortHeader col="estado" label="Estado" />
                  </th>
                </>
              ) : (
                <>
                  <th className="px-2 lg:px-3 text-right">
                    <SortHeader col="total" label="Total" align="right" />
                  </th>
                  <th className="px-2 lg:px-3">
                    <SortHeader col="pago" label="Pago" />
                  </th>
                  <th className="px-2 lg:px-3">
                    <SortHeader col="estado" label="Estado" />
                  </th>
                </>
              )}
              <th className="pl-2 lg:pl-3 pr-3 lg:pr-5 text-right text-[11px] font-medium text-[#8E8E93] dark:text-[#71717A]">
                Acción
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[13px]">
            {pedidosFiltrados.length === 0 ? (
              <tr>
                <td colSpan={7} className="py-16 text-center space-y-3">
                  <div className="text-[13px] text-[#6E6E73] dark:text-[#A1A1AA]">
                    No hay pedidos con los filtros actuales.
                  </div>
                  {hayFiltrosActivos && (
                    <button
                      type="button"
                      onClick={onLimpiarFiltros}
                      className="erp-btn-secondary inline-flex items-center px-3.5 py-1.5 text-[12px] font-medium"
                    >
                      Limpiar filtros
                    </button>
                  )}
                </td>
              </tr>
            ) : (
              pedidosFiltrados.map((p) => {
                const faltaDefinir = p.faltantesVariante > 0;
                const tieneMultiCheques = Array.isArray(p.cheques) && p.cheques.length > 0;
                const resumenCheques = tieneMultiCheques ? resumirChequesPedido(p.cheques!) : null;
                const cantPorRecibir = resumenCheques?.cantidadPorRecibir ?? 0;
                const demoradosPorRecibir = resumenCheques?.cantidadDemoradosPorRecibir ?? 0;
                const esChequePendiente = tieneMultiCheques
                  ? (resumenCheques?.cantidadPendientes ?? 0) > 0
                  : p.medioPago === 'Cheque' && !p.chequeAcreditado;
                const diasCheque = getDiasParaAcreditacionCheque(p);
                const cantidadAlCobro = tieneMultiCheques
                  ? (resumenCheques?.cantidadAlCobro ?? 0)
                  : esChequePendiente && diasCheque !== null && diasCheque <= 0
                    ? 1
                    : 0;
                const chequeAlCobro = cantidadAlCobro > 0;
                const hayRechazadoConSaldo =
                  tieneMultiCheques &&
                  (resumenCheques?.cantidadRechazados ?? 0) > 0 &&
                  p.saldoPendiente > 0.01;
                const atrasado = esDespachoAtrasado(p);
                const seleccionado = selectedIds.has(p.id);
                const enfocado = focusedRowId === p.id;
                const totalUnidades = p.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);

                const asigsDeposito = (p.asignaciones ?? []).filter((a) => isDepositoRole(a.usuarioRol));
                const esUrgente = asigsDeposito.some((a) => a.prioridad === 'URGENTE');
                const requiereRelectura = asigsDeposito.some((a) => a.requiereRelectura);
                const notaDeposito = Array.from(
                  new Set(asigsDeposito.map((a) => a.notaEnvio.trim()).filter(Boolean))
                ).join(' · ');

                return (
                  <tr
                    key={p.id}
                    onClick={() => onOpenDrawer(p.id)}
                    className={`group h-[60px] cursor-pointer transition-colors ${
                      seleccionado
                        ? 'bg-[#F4B6CE]/[0.14] hover:bg-[#F4B6CE]/[0.20] dark:bg-[#F4B6CE]/[0.09] dark:hover:bg-[#F4B6CE]/[0.14]'
                        : enfocado
                          ? 'bg-black/[0.025] dark:bg-white/[0.04] ring-1 ring-inset ring-[#F4B6CE]/80'
                          : 'hover:bg-black/[0.02] dark:hover:bg-[#18181C]'
                    }`}
                  >
                    <td
                      className="pl-4 pr-2 w-10"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelectRow(p.id, e.shiftKey);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={seleccionado}
                        readOnly
                        aria-label={`Seleccionar pedido #${p.numeroPedido}`}
                        className="w-4 h-4 rounded border-black/20 dark:border-white/25 accent-[#1D1D1F] dark:accent-[#F4B6CE] cursor-pointer align-middle pointer-events-none"
                      />
                    </td>

                    <td className="pl-2 pr-2 lg:pr-3 whitespace-nowrap erp-num">
                      <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        #{p.numeroPedido}
                      </div>
                      <div className="text-[11px] text-[#8E8E93] dark:text-[#71717A] flex items-center gap-1.5">
                        <span>{formatShortDate(p.fechaPedido)}</span>
                        {atrasado && (
                          <span
                            className="w-1.5 h-1.5 rounded-full bg-amber-500"
                            title={`Despacho previsto: ${formatShortDate(p.despachoPrevisto)}`}
                          />
                        )}
                      </div>
                    </td>

                    <td className="px-2 lg:px-3 min-w-[130px] max-w-[165px] lg:min-w-[200px] lg:max-w-[300px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {p.cliente}
                        </span>
                        {!esDeposito && p.origen === 'TIENDA_WEB' && (
                          <StatusPill tone="ink">Web</StatusPill>
                        )}
                        {esDeposito && esUrgente && <StatusPill tone="red">Urgente</StatusPill>}
                        {esDeposito && requiereRelectura && (
                          <StatusPill tone="amber">Actualizado</StatusPill>
                        )}
                      </div>
                      <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate">
                        {esDeposito
                          ? notaDeposito || p.vendedor
                          : `${p.vendedor} · ${totalUnidades} u.${
                              p.incidenciaDeposito ? ' · Aviso depósito' : ''
                            }`}
                      </div>
                    </td>

                    {esDeposito ? (
                      <>
                        <td className="px-3 whitespace-nowrap erp-num">
                          <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {totalUnidades} u.
                          </div>
                          <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                            {p.lineas.length} artículos
                          </div>
                        </td>

                        <td className="px-3 whitespace-nowrap erp-num">
                          <div className="text-[12px] font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {p.despachoPrevisto ? formatShortDate(p.despachoPrevisto) : '—'}
                          </div>
                          {atrasado && (
                            <div className="text-[11px] text-amber-600 dark:text-amber-400">
                              Atrasado
                            </div>
                          )}
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="px-2 lg:px-3 text-right whitespace-nowrap erp-num">
                          <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {formatARS(p.totalFacturado)}
                          </div>
                          {esChequePendiente ? (
                            <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                              {chequeAlCobro
                                ? cantidadAlCobro > 1
                                  ? `${cantidadAlCobro} ch. al cobro`
                                  : diasCheque === 0
                                    ? 'Cheque vence hoy'
                                    : `Vencido ${Math.abs(diasCheque ?? 0)}d`
                                : `${resumenCheques?.cantidadPendientes ?? 1} ch. · próx. ${formatShortDate(
                                    resumenCheques?.proximaFechaAcreditacion ?? p.fechaAcreditacionCheque
                                  )}`}
                            </div>
                          ) : hayRechazadoConSaldo ? (
                            <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                              Cheque rechazado
                            </div>
                          ) : cantPorRecibir > 0 && resumenCheques ? (
                            <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                              {cantPorRecibir} ch. declarados
                            </div>
                          ) : p.montoAbonado > 0 && p.saldoPendiente > 0.01 ? (
                            <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                              Resta {formatARSCompacto(p.saldoPendiente)}
                            </div>
                          ) : null}
                        </td>

                        <td className="px-2 lg:px-3 whitespace-nowrap">
                          {p.estadoPago === 'Pagado' && <StatusPill tone="green">Pagado</StatusPill>}
                          {p.estadoPago === 'Pendiente' && (
                            <StatusPill tone={chequeAlCobro ? 'red' : 'amber'}>
                              {esChequePendiente
                                ? chequeAlCobro
                                  ? 'Cheque al cobro'
                                  : 'Cheque'
                                : 'Pendiente'}
                            </StatusPill>
                          )}
                          {p.estadoPago === 'Falta pago' && (
                            <StatusPill
                              tone={
                                cantPorRecibir > 0 && !hayRechazadoConSaldo && demoradosPorRecibir === 0
                                  ? 'amber'
                                  : 'red'
                              }
                            >
                              {hayRechazadoConSaldo
                                ? 'Rechazado'
                                : cantPorRecibir > 0
                                  ? demoradosPorRecibir > 0
                                    ? 'Ch. sin entregar'
                                    : `${cantPorRecibir} ch. por recibir`
                                  : 'Falta pago'}
                            </StatusPill>
                          )}
                        </td>
                      </>
                    )}

                    <td className="px-2 lg:px-3 whitespace-nowrap">
                      {p.estadoEnvio === 'Entregado' ? (
                        <StatusPill tone="green">Entregado</StatusPill>
                      ) : (
                        <div className="flex flex-col items-start gap-0.5">
                          {faltaDefinir ? (
                            <StatusPill tone="red">Falta talle</StatusPill>
                          ) : p.estadoArmado === 'Listo' ? (
                            <StatusPill tone="green">Listo</StatusPill>
                          ) : p.estadoArmado === 'En armado' ? (
                            <StatusPill tone="ink">En armado</StatusPill>
                          ) : (
                            <StatusPill tone="neutral">Por armar</StatusPill>
                          )}
                          {p.estadoEnvio !== 'Pendiente' ? (
                            <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] pl-0.5">
                              {p.estadoEnvio}
                              {p.transporte ? ` · ${p.transporte}` : ''}
                            </span>
                          ) : atrasado && !esDeposito ? (
                            <span className="text-[11px] text-amber-600 dark:text-amber-400 pl-0.5">
                              Despacho atrasado
                            </span>
                          ) : null}
                        </div>
                      )}
                    </td>

                    <td
                      className="pl-2 lg:pl-3 pr-3 lg:pr-5 text-right whitespace-nowrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {renderAccionPrincipal(p)}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Vista Móvil (< 768px): Tarjetas táctiles limpias + Zero-Leak DEPOSITO */}
      <div className="md:hidden divide-y divide-black/[0.06] dark:divide-white/[0.08]">
        {pedidosFiltrados.length === 0 ? (
          <div className="py-12 px-4 text-center space-y-3">
            <div className="text-[13px] text-[#6E6E73] dark:text-[#A1A1AA]">
              No hay pedidos con los filtros actuales.
            </div>
            {hayFiltrosActivos && (
              <button
                type="button"
                onClick={onLimpiarFiltros}
                className="erp-btn-secondary inline-flex items-center px-3.5 py-1.5 text-[12px] font-medium"
              >
                Limpiar filtros
              </button>
            )}
          </div>
        ) : (
          pedidosFiltrados.map((p) => {
            const seleccionado = selectedIds.has(p.id);
            const totalUnidades = p.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
            const asigsDeposito = (p.asignaciones ?? []).filter((a) => isDepositoRole(a.usuarioRol));
            const esUrgente = asigsDeposito.some((a) => a.prioridad === 'URGENTE');

            return (
              <div
                key={p.id}
                onClick={() => onOpenDrawer(p.id)}
                className={`p-3.5 space-y-2.5 cursor-pointer transition-colors ${
                  seleccionado ? 'bg-[#F4B6CE]/[0.14] dark:bg-[#F4B6CE]/[0.09]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <div
                      className="pt-0.5 shrink-0"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleSelectRow(p.id, e.shiftKey);
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={seleccionado}
                        readOnly
                        aria-label={`Seleccionar pedido #${p.numeroPedido}`}
                        className="w-4 h-4 rounded border-black/20 dark:border-white/25 accent-[#1D1D1F] dark:accent-[#F4B6CE] pointer-events-none"
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="erp-num text-[13px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          #{p.numeroPedido}
                        </span>
                        <span className="text-[11px] text-[#8E8E93] dark:text-[#71717A] erp-num">
                          {formatShortDate(p.fechaPedido)}
                        </span>
                        {!esDeposito && p.origen === 'TIENDA_WEB' && (
                          <StatusPill tone="ink">Web</StatusPill>
                        )}
                        {esDeposito && esUrgente && <StatusPill tone="red">Urgente</StatusPill>}
                      </div>
                      <div className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate mt-0.5">
                        {p.cliente}
                      </div>
                      <div className="text-[11.5px] text-[#6E6E73] dark:text-[#A1A1AA]">
                        {p.vendedor} · {totalUnidades} u.
                      </div>
                    </div>
                  </div>

                  {!esDeposito && (
                    <div className="text-right shrink-0 erp-num">
                      <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {formatARS(p.totalFacturado)}
                      </div>
                      {p.montoAbonado > 0 && p.saldoPendiente > 0.01 && (
                        <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                          Resta {formatARSCompacto(p.saldoPendiente)}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div
                  className="flex items-center justify-between gap-2 pl-6 pt-0.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {!esDeposito && (
                      <StatusPill
                        tone={
                          p.estadoPago === 'Pagado'
                            ? 'green'
                            : p.estadoPago === 'Pendiente'
                              ? 'amber'
                              : 'red'
                        }
                      >
                        {p.estadoPago}
                      </StatusPill>
                    )}
                    {p.estadoEnvio === 'Entregado' ? (
                      <StatusPill tone="green">Entregado</StatusPill>
                    ) : (
                      <StatusPill
                        tone={
                          p.faltantesVariante > 0
                            ? 'red'
                            : p.estadoArmado === 'Listo'
                              ? 'green'
                              : p.estadoArmado === 'En armado'
                                ? 'ink'
                                : 'neutral'
                        }
                      >
                        {p.faltantesVariante > 0 ? 'Falta talle' : p.estadoArmado}
                      </StatusPill>
                    )}
                  </div>

                  <div className="inline-flex items-center gap-1.5 shrink-0">
                    {renderAccionPrincipal(p)}
                  </div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
