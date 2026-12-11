'use client';

import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  CreditCard,
  Download,
  FileSpreadsheet,
  Layers,
  Send,
  Trash2,
  Truck,
  X
} from 'lucide-react';
import { VENDEDORES_MIBI } from '@/lib/catalogo-mibi';
import type { EnviarCuentasResult } from '@/lib/dal/pedidos';
import { formatARS } from '@/lib/finanzas';
import {
  isDepositoRole,
  type BatchPanelActivo,
  type Pedido,
  type PrioridadAsignacion,
  type UsuarioEquipo
} from '@/lib/types';

interface FloatingBatchBarProps {
  selectedCount: number;
  totalSeleccionado: number;
  totalUnidadesSeleccionadas: number;
  pedidosSeleccionados: ReadonlyArray<Pedido>;
  esAdmin: boolean;
  esDeposito: boolean;
  cuentasAsignables: ReadonlyArray<UsuarioEquipo>;
  transportesSugeridos: ReadonlyArray<string>;
  batchPanel: BatchPanelActivo;
  setBatchPanel: React.Dispatch<React.SetStateAction<BatchPanelActivo>>;
  onLimpiarSeleccion: () => void;
  onBatchArmado: (destino: 'En armado' | 'Listo') => void;
  onBatchEnvio: (destino: 'Despachado' | 'Entregado', transporte: string) => void;
  onBatchPago: (accion: 'Pagado' | 'Falta pago') => void;
  onBatchVendedor: (vendedor: string) => void;
  onEnviarLoteACuentas: (params: {
    pedidoIds: string[];
    usuarioIds: string[];
    prioridad: PrioridadAsignacion;
    notaEnvio: string;
    forzarSinPago?: boolean;
  }) => Promise<EnviarCuentasResult>;
  onExportTableroSeleccionados: () => void;
  onExportPickingConsolidado: () => void;
  onConfirmarEliminarLote: () => void;
}

export function FloatingBatchBar({
  selectedCount,
  totalSeleccionado,
  totalUnidadesSeleccionadas,
  pedidosSeleccionados,
  esAdmin,
  esDeposito,
  cuentasAsignables,
  transportesSugeridos,
  batchPanel,
  setBatchPanel,
  onLimpiarSeleccion,
  onBatchArmado,
  onBatchEnvio,
  onBatchPago,
  onBatchVendedor,
  onEnviarLoteACuentas,
  onExportTableroSeleccionados,
  onExportPickingConsolidado,
  onConfirmarEliminarLote
}: FloatingBatchBarProps): React.JSX.Element {
  const datalistId = useId();
  const [batchTransporte, setBatchTransporte] = useState<string>('');
  const [batchVendedor, setBatchVendedor] = useState<string>('Juancho');
  const [cuentaId, setCuentaId] = useState<string>('');
  const [prioridad, setPrioridad] = useState<PrioridadAsignacion>('NORMAL');
  const [notaEnvio, setNotaEnvio] = useState<string>('');
  const [confirmSinPago, setConfirmSinPago] = useState<string[] | null>(null);
  const [enviando, setEnviando] = useState<boolean>(false);

  const cuentasDeposito = useMemo(
    () => cuentasAsignables.filter((c) => isDepositoRole(c.rol)),
    [cuentasAsignables]
  );
  const cuentasVentas = useMemo(
    () => cuentasAsignables.filter((c) => !isDepositoRole(c.rol)),
    [cuentasAsignables]
  );

  useEffect(() => {
    if (cuentasDeposito.length === 1 && cuentasDeposito[0] && !cuentaId) {
      setCuentaId(cuentasDeposito[0].id);
    }
  }, [cuentasDeposito, cuentaId]);

  const cuentaSeleccionada = useMemo(
    () => cuentasAsignables.find((c) => c.id === cuentaId) ?? null,
    [cuentasAsignables, cuentaId]
  );

  const faltantesArmadoCount = useMemo(
    () => pedidosSeleccionados.filter((p) => p.faltantesVariante > 0).length,
    [pedidosSeleccionados]
  );
  const validosListoCount = selectedCount - faltantesArmadoCount;

  const listosPickingCount = useMemo(
    () =>
      pedidosSeleccionados.filter(
        (p) => p.faltantesVariante === 0 && p.lineas.length > 0 && p.lineas.every((l) => l.estado === 'OK')
      ).length,
    [pedidosSeleccionados]
  );

  const validosParaDepositoCount = useMemo(
    () =>
      pedidosSeleccionados.filter((p) => p.faltantesVariante === 0 && p.lineas.length > 0).length,
    [pedidosSeleccionados]
  );
  const bloqueadosDepositoCount = selectedCount - validosParaDepositoCount;

  const todosPagados = useMemo(
    () => pedidosSeleccionados.length > 0 && pedidosSeleccionados.every((p) => p.estadoPago === 'Pagado'),
    [pedidosSeleccionados]
  );

  const ejecutarEnvioLote = async (forzarSinPago = false): Promise<void> => {
    if (!cuentaId || enviando) return;
    setEnviando(true);
    const res = await onEnviarLoteACuentas({
      pedidoIds: pedidosSeleccionados.map((p) => p.id),
      usuarioIds: [cuentaId],
      prioridad,
      notaEnvio,
      forzarSinPago
    });
    setEnviando(false);
    if (res.requiereConfirmacionSinPago) {
      setConfirmSinPago(res.pedidosSinPago ?? []);
      return;
    }
    if (res.ok) {
      setConfirmSinPago(null);
      setNotaEnvio('');
      setPrioridad('NORMAL');
      setBatchPanel(null);
    }
  };

  return (
    <div className="fixed bottom-4 sm:bottom-6 left-1/2 -translate-x-1/2 z-40 max-w-[calc(100vw-24px)]">
      <datalist id={datalistId}>
        {transportesSugeridos.map((t) => (
          <option key={t} value={t} />
        ))}
      </datalist>

      <div className="relative">
        {batchPanel === 'estado' && (
          <div className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(20rem,calc(100vw-24px))] bg-white dark:bg-[#18181D] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-[#EAEAEA] dark:border-[#2E2E36] shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5]">Armado y envío en lote</span>
              <button
                type="button"
                onClick={() => setBatchPanel(null)}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-800 dark:hover:text-[#F4F4F5]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-medium">Cambiar armado</span>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onBatchArmado('En armado')}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-zinc-50 hover:bg-zinc-100 border border-zinc-200 text-zinc-800 dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:border-[#2E2E35] dark:text-zinc-200 transition-colors"
                >
                  En armado
                </button>
                <button
                  type="button"
                  disabled={validosListoCount === 0}
                  onClick={() => onBatchArmado('Listo')}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-200/70 text-emerald-800 dark:bg-emerald-500/[0.12] dark:hover:bg-emerald-500/20 dark:border-emerald-500/25 dark:text-emerald-300 transition-colors disabled:opacity-40"
                >
                  Marcar Listo
                </button>
              </div>
              {faltantesArmadoCount > 0 && (
                <p className="text-[11px] text-amber-700 dark:text-amber-400 tabular-nums">
                  {validosListoCount} pasarán a Listo · {faltantesArmadoCount} omitido(s) por falta de talle.
                </p>
              )}
            </div>

            <div className="pt-3 border-t border-zinc-200/70 dark:border-[#26262B] space-y-2">
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-medium">Despacho y transporte</span>
              <input
                type="text"
                list={datalistId}
                value={batchTransporte}
                onChange={(e) => setBatchTransporte(e.target.value)}
                placeholder="Transporte opcional (ej. Andreani, Cruz del Sur)"
                className="w-full px-3 py-2 text-xs bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500 focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
              />
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  disabled={validosListoCount === 0}
                  onClick={() => {
                    onBatchEnvio('Despachado', batchTransporte);
                    setBatchTransporte('');
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 transition-colors disabled:opacity-40"
                >
                  Marcar Despachado
                </button>
                <button
                  type="button"
                  disabled={validosListoCount === 0}
                  onClick={() => {
                    onBatchEnvio('Entregado', batchTransporte);
                    setBatchTransporte('');
                  }}
                  className="px-3 py-2 rounded-xl text-xs font-medium bg-white hover:bg-zinc-50 border border-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:hover:bg-[#24242B] dark:border-[#2E2E35] dark:text-zinc-200 transition-colors disabled:opacity-40"
                >
                  Marcar Entregado
                </button>
              </div>
            </div>
          </div>
        )}

        {batchPanel === 'enviar' && esAdmin && (
          <div className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(20rem,calc(100vw-24px))] bg-white dark:bg-[#18181D] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-[#EAEAEA] dark:border-[#2E2E36] shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-semibold text-[#111111] dark:text-[#F4F4F5]">
                Enviar {selectedCount} {selectedCount === 1 ? 'pedido' : 'pedidos'} a cuenta
              </span>
              <button
                type="button"
                onClick={() => {
                  setConfirmSinPago(null);
                  setBatchPanel(null);
                }}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-800 dark:hover:text-[#F4F4F5]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            <div>
              <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Cuenta destino</label>
              <select
                value={cuentaId}
                onChange={(e) => {
                  setCuentaId(e.target.value);
                  setConfirmSinPago(null);
                }}
                className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl"
              >
                <option value="">Elegir cuenta...</option>
                {cuentasDeposito.length > 0 && (
                  <optgroup label="Depósito / Producción">
                    {cuentasDeposito.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} (@{c.username})
                      </option>
                    ))}
                  </optgroup>
                )}
                {cuentasVentas.length > 0 && (
                  <optgroup label="Ventas">
                    {cuentasVentas.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nombre} (@{c.username})
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>

            {cuentaSeleccionada && isDepositoRole(cuentaSeleccionada.rol) && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
                {validosParaDepositoCount} listos para enviar
                {bloqueadosDepositoCount > 0 ? ` · ${bloqueadosDepositoCount} bloqueados (falta talle o detalle)` : ''}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Prioridad</label>
                <select
                  value={prioridad}
                  onChange={(e) => setPrioridad(e.target.value as PrioridadAsignacion)}
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl"
                >
                  <option value="NORMAL">Normal</option>
                  <option value="URGENTE">Urgente</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">Nota (opc.)</label>
                <input
                  type="text"
                  maxLength={300}
                  value={notaEnvio}
                  onChange={(e) => setNotaEnvio(e.target.value)}
                  placeholder="Ej. Sale hoy"
                  className="w-full px-3 py-2 bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl placeholder:text-zinc-400 dark:placeholder:text-zinc-500"
                />
              </div>
            </div>

            {confirmSinPago ? (
              <div className="bg-amber-50 border border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/25 rounded-xl p-3 space-y-2">
                <p className="text-[11px] text-amber-900 dark:text-amber-200">
                  Hay pedido(s) sin pago registrado ({confirmSinPago.join(', ')}). Confirmá si querés liberarlos igual a Depósito.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmSinPago(null)}
                    className="flex-1 py-1.5 rounded-full bg-white border border-zinc-200 text-zinc-700 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-zinc-200"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={enviando}
                    onClick={() => void ejecutarEnvioLote(true)}
                    className="flex-1 py-1.5 rounded-full bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-950 font-medium disabled:opacity-40"
                  >
                    Liberar igual
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                disabled={enviando || !cuentaId}
                onClick={() => void ejecutarEnvioLote(false)}
                className="w-full py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950 font-medium disabled:opacity-40"
              >
                {enviando
                  ? 'Enviando...'
                  : selectedCount === 1
                    ? 'Enviar seleccionado'
                    : 'Enviar seleccionados'}
              </button>
            )}
          </div>
        )}

        {batchPanel === 'pago' && esAdmin && (
          <div className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(20rem,calc(100vw-24px))] bg-white dark:bg-[#18181D] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-[#EAEAEA] dark:border-[#2E2E36] shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5]">Pago y vendedor en lote</span>
              <button
                type="button"
                onClick={() => setBatchPanel(null)}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-800 dark:hover:text-[#F4F4F5]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-medium">Estado financiero</span>
              {todosPagados ? (
                <div className="px-3 py-2 rounded-xl text-xs font-medium bg-emerald-50 text-emerald-800 border border-emerald-200/70 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/25">
                  Todos los seleccionados ya figuran pagados.
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onBatchPago('Pagado')}
                  className="w-full px-3 py-2 rounded-xl text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white transition-colors"
                >
                  Marcar Pagado (Cobrado en mano)
                </button>
              )}
              <button
                type="button"
                onClick={() => onBatchPago('Falta pago')}
                className="w-full px-3 py-2 rounded-xl text-xs font-medium bg-white hover:bg-red-50 border border-zinc-200 text-zinc-700 hover:text-red-700 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-zinc-200 dark:hover:bg-red-500/15 dark:hover:text-red-300 transition-colors"
              >
                Pasar a Falta pago
              </button>
            </div>

            <div className="pt-3 border-t border-zinc-200/70 dark:border-[#26262B] space-y-2">
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500 font-medium">Asignar vendedor al lote</span>
              <div className="flex items-center gap-1.5">
                <select
                  value={batchVendedor}
                  onChange={(e) => setBatchVendedor(e.target.value)}
                  className="flex-1 px-3 py-2 text-xs bg-white dark:bg-[#1B1B1F] dark:text-[#F4F4F5] border border-zinc-200 dark:border-[#2E2E35] rounded-xl focus:outline-none focus:border-zinc-900 dark:focus:border-[#F4B6CE]/70"
                >
                  {VENDEDORES_MIBI.map((v) => (
                    <option key={v} value={v}>
                      {v}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => onBatchVendedor(batchVendedor)}
                  className="px-3.5 py-2 rounded-xl text-xs font-medium bg-zinc-900 hover:bg-zinc-800 text-white dark:bg-zinc-100 dark:hover:bg-white dark:text-zinc-950"
                >
                  Aplicar
                </button>
              </div>
            </div>
          </div>
        )}

        {batchPanel === 'exportar' && !esDeposito && (
          <div className="absolute bottom-full mb-2.5 left-1/2 -translate-x-1/2 w-[min(20rem,calc(100vw-24px))] bg-white dark:bg-[#18181D] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-[#EAEAEA] dark:border-[#2E2E36] shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-4 space-y-2.5">
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5]">
                Exportar {pedidosSeleccionados.length}{' '}
                {pedidosSeleccionados.length === 1 ? 'seleccionado' : 'seleccionados'}
              </span>
              <button
                type="button"
                onClick={() => setBatchPanel(null)}
                className="p-1 rounded-full text-zinc-400 hover:text-zinc-800 dark:hover:text-[#F4F4F5]"
              >
                <X className="w-3.5 h-3.5" strokeWidth={1.5} />
              </button>
            </div>

            {esAdmin && (
              <button
                type="button"
                onClick={onExportTableroSeleccionados}
                className="w-full text-left px-3.5 py-2.5 rounded-xl border border-zinc-200 dark:border-[#2E2E35] dark:bg-[#1B1B1F] hover:bg-zinc-50 dark:hover:bg-[#24242B] transition-colors"
              >
                <div className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5] flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5 text-zinc-500 dark:text-zinc-400" strokeWidth={1.5} />
                  Excel General ({pedidosSeleccionados.length === 1 ? 'Seleccionado' : 'Seleccionados'})
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400 mt-0.5">
                  Planilla oficial de 17 columnas solo con los tildados.
                </p>
              </button>
            )}

            <button
              type="button"
              disabled={listosPickingCount === 0}
              onClick={onExportPickingConsolidado}
              className="w-full text-left px-3.5 py-2.5 rounded-xl border border-zinc-900 bg-zinc-900 text-white hover:bg-zinc-800 dark:border-[#34343D] dark:bg-[#22222A] dark:hover:bg-[#2A2A34] transition-colors disabled:opacity-40"
            >
              <div className="text-xs font-semibold flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5 text-[#F4B6CE]" strokeWidth={1.5} />
                Consolidado para Depósito (Picking)
              </div>
              <p className="text-[11px] text-zinc-300 dark:text-zinc-400 mt-0.5 tabular-nums">
                Incluirá {listosPickingCount} de {selectedCount} {selectedCount === 1 ? 'seleccionado' : 'seleccionados'} ·
                suma por código.
              </p>
            </button>
          </div>
        )}

        {batchPanel === 'eliminar' && esAdmin && (
          <div className="absolute bottom-full mb-2.5 right-0 w-[min(18rem,calc(100vw-24px))] bg-white dark:bg-[#18181D] text-[#111111] dark:text-[#F4F4F5] rounded-2xl border border-red-200/80 dark:border-red-500/30 shadow-[0_12px_36px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] p-4 space-y-3">
            <div className="text-xs font-semibold text-red-700 dark:text-red-400">
              ¿Eliminar {pedidosSeleccionados.length}{' '}
              {pedidosSeleccionados.length === 1 ? 'pedido' : 'pedidos'}?
            </div>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums">
              Total involucrado: <strong className="text-[#111111] dark:text-[#F4F4F5]">{formatARS(totalSeleccionado)}</strong>.
              Tendrás 6 segundos para deshacer si fue por error.
            </p>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setBatchPanel(null)}
                className="flex-1 py-2 rounded-full text-xs font-medium bg-white border border-zinc-200 text-zinc-700 hover:bg-zinc-50 dark:bg-[#1B1B1F] dark:border-[#2E2E35] dark:text-zinc-200 dark:hover:bg-[#24242B]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={onConfirmarEliminarLote}
                className="flex-1 py-2 rounded-full text-xs font-medium bg-red-600 hover:bg-red-700 text-white"
              >
                Confirmar
              </button>
            </div>
          </div>
        )}

        <div className="bg-[#18181C]/95 dark:bg-[#1C1C22]/95 backdrop-blur-md text-white rounded-[16px] sm:rounded-full shadow-[0_12px_32px_rgba(0,0,0,0.28)] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_12px_36px_rgba(0,0,0,0.55)] px-3 py-1.5 flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 sm:gap-1.5 border border-white/10">
          <div className="flex items-center gap-2 pl-1 whitespace-nowrap shrink-0">
            <span className="erp-num inline-flex items-center justify-center min-w-[20px] h-5 px-1.5 rounded-full bg-[#F4B6CE] text-[#111114] text-[11px] font-bold">
              {selectedCount}
            </span>
            <span className="text-[12px] font-medium hidden lg:inline">
              {selectedCount === 1 ? 'seleccionado' : 'seleccionados'}
            </span>
            <span className="erp-num text-[12px] text-zinc-300 border-l border-white/15 pl-2">
              {esDeposito ? `${totalUnidadesSeleccionadas} u.` : formatARS(totalSeleccionado)}
            </span>
          </div>

          <div className="hidden sm:block h-4 w-px bg-white/15 shrink-0" />

          <div className="flex flex-wrap sm:flex-nowrap items-center justify-center gap-1 whitespace-nowrap">
            <button
              type="button"
              onClick={() => setBatchPanel((prev) => (prev === 'estado' ? null : 'estado'))}
              className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors ${
                batchPanel === 'estado'
                  ? 'bg-white text-[#111114]'
                  : 'text-zinc-200 hover:bg-white/10'
              }`}
            >
              <Truck className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
              <span>Estado</span>
            </button>

            {esDeposito ? (
              <button
                type="button"
                disabled={listosPickingCount === 0}
                onClick={onExportPickingConsolidado}
                className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full text-[12px] font-medium text-zinc-200 hover:bg-white/10 transition-colors disabled:opacity-40 whitespace-nowrap"
              >
                <Layers className="w-3.5 h-3.5 text-[#F4B6CE] shrink-0" strokeWidth={1.6} />
                <span>Picking Consolidado</span>
              </button>
            ) : (
              <>
                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmSinPago(null);
                      setBatchPanel((prev) => (prev === 'enviar' ? null : 'enviar'));
                    }}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors ${
                      batchPanel === 'enviar'
                        ? 'bg-white text-[#111114]'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                    <span>Enviar</span>
                  </button>
                )}

                {esAdmin && (
                  <button
                    type="button"
                    onClick={() => setBatchPanel((prev) => (prev === 'pago' ? null : 'pago'))}
                    className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors ${
                      batchPanel === 'pago'
                        ? 'bg-white text-[#111114]'
                        : 'text-zinc-200 hover:bg-white/10'
                    }`}
                  >
                    <CreditCard className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                    <span>Pago</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setBatchPanel((prev) => (prev === 'exportar' ? null : 'exportar'))}
                  className={`inline-flex items-center gap-1.5 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors ${
                    batchPanel === 'exportar'
                      ? 'bg-white text-[#111114]'
                      : 'text-zinc-200 hover:bg-white/10'
                  }`}
                >
                  <Download className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                  <span>Exportar</span>
                </button>

                {esAdmin && (
                  <>
                    <div className="hidden sm:block h-4 w-px bg-white/15 mx-0.5 shrink-0" />
                    <button
                      type="button"
                      onClick={() => setBatchPanel((prev) => (prev === 'eliminar' ? null : 'eliminar'))}
                      className={`inline-flex items-center gap-1 h-8 px-2.5 rounded-full text-[12px] font-medium whitespace-nowrap transition-colors ${
                        batchPanel === 'eliminar'
                          ? 'bg-red-600 text-white'
                          : 'text-red-300 hover:bg-red-500/20 hover:text-red-200'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5 shrink-0" strokeWidth={1.6} />
                      <span className="erp-num hidden sm:inline">Eliminar ({selectedCount})</span>
                    </button>
                  </>
                )}
              </>
            )}
          </div>

          <button
            type="button"
            onClick={onLimpiarSeleccion}
            className="p-1.5 rounded-full text-zinc-400 hover:text-white hover:bg-white/10 transition-colors shrink-0"
            aria-label="Limpiar selección (Escape)"
            title="Deseleccionar (Esc)"
          >
            <X className="w-3.5 h-3.5" strokeWidth={1.75} />
          </button>
        </div>
      </div>
    </div>
  );
}
