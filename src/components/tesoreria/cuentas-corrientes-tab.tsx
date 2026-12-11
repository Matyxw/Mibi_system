'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  FileText,
  Layers,
  MessageCircle,
  RotateCcw,
  Search,
  X
} from 'lucide-react';
import {
  CUENTAS_DESTINO_PAGO,
  formatARS,
  formatARSCompacto,
  fromCents,
  MEDIOS_PAGO_LEDGER_LABELS,
  round2,
  toCents
} from '@/lib/finanzas';
import type { ImputacionMultiPedidoInput, ImputacionMultiPedidoResult } from '@/lib/dal/pedidos';
import {
  calcularDistribucionFifo,
  consolidarCuentasCorrientes,
  normalizarClaveCliente,
  validarAsignacionesManuales,
  type CuentaCorrienteCliente
} from '@/lib/tesoreria';
import { formatDateAR, getTodayARISO } from '@/lib/tiempo-ar';
import type { CuentaDestinoPago, MedioPagoLedger, Pedido, ToneStatus } from '@/lib/types';
import { buildWhatsAppUrl, generarMensajeEstadoCuentaWhatsApp } from '@/lib/whatsapp';
import { SegmentedControl } from '../ui/segmented-control';

type AgingFilter = 'todos' | 'mas30' | 'mas60';
type MedioFifo = 'TRANSFERENCIA' | 'EFECTIVO' | 'RETENCION_NC';

interface CuentasCorrientesTabProps {
  pedidos: ReadonlyArray<Pedido>;
  fifoOpen: boolean;
  onChangeFifoOpen: (open: boolean) => void;
  copiadoId: string | null;
  onCopyText: (key: string, text: string, msgOk: string) => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
  onAbrirPedido: (pedidoId: string) => void;
  onImprimirEstadoCuenta: (cuenta: CuentaCorrienteCliente) => void;
  onImputarPagoMultiPedido: (
    input: ImputacionMultiPedidoInput
  ) => Promise<ImputacionMultiPedidoResult | null>;
}

const createClientUuid = (): string => {
  if (typeof window !== 'undefined' && window.crypto?.randomUUID) {
    return window.crypto.randomUUID();
  }
  return '00000000-0000-4000-8000-000000000000'.replace(/[0]/g, () =>
    Math.floor(Math.random() * 16).toString(16)
  );
};

export function CuentasCorrientesTab({
  pedidos,
  fifoOpen,
  onChangeFifoOpen,
  copiadoId,
  onCopyText,
  onNotify,
  onAbrirPedido,
  onImprimirEstadoCuenta,
  onImputarPagoMultiPedido
}: CuentasCorrientesTabProps) {
  const hoyISO = getTodayARISO();
  const resumenGlobal = useMemo(
    () => consolidarCuentasCorrientes(pedidos, hoyISO),
    [pedidos, hoyISO]
  );

  const [busqueda, setBusqueda] = useState<string>('');
  const [soloConDeuda, setSoloConDeuda] = useState<boolean>(
    () => resumenGlobal.cantidadClientesConDeuda > 0
  );
  const [agingFilter, setAgingFilter] = useState<AgingFilter>('todos');
  const [selectedClave, setSelectedClave] = useState<string>(
    () => resumenGlobal.cuentas[0]?.clave ?? ''
  );
  const [mobileShowDetail, setMobileShowDetail] = useState<boolean>(false);

  // Estado del imputador FIFO multi-pedido
  const [montoLoteStr, setMontoLoteStr] = useState<string>('');
  const [medioFifo, setMedioFifo] = useState<MedioFifo>('TRANSFERENCIA');
  const [cuentaDestino, setCuentaDestino] = useState<CuentaDestinoPago>('Santander');
  const [fechaPago, setFechaPago] = useState<string>(() => getTodayARISO());
  const [referencia, setReferencia] = useState<string>('');
  const [montosPorPedido, setMontosPorPedido] = useState<Record<string, string>>({});
  const [manualOverride, setManualOverride] = useState<boolean>(false);
  const [enviandoFifo, setEnviandoFifo] = useState<boolean>(false);
  const attemptUuidRef = useRef<string>(createClientUuid());

  const cuentasFiltradas = useMemo(() => {
    const q = normalizarClaveCliente(busqueda);
    return resumenGlobal.cuentas.filter((c) => {
      if (soloConDeuda && toCents(c.totalSinCubrir) <= 0 && toCents(c.totalEnChequesPendientes) <= 0) {
        return false;
      }
      if (agingFilter === 'mas30' && toCents(c.aging.d31a60 + c.aging.d61a90 + c.aging.mas90) <= 0) {
        return false;
      }
      if (agingFilter === 'mas60' && toCents(c.aging.d61a90 + c.aging.mas90) <= 0) {
        return false;
      }
      if (!q) return true;
      const hay = normalizarClaveCliente(`${c.nombreVisible} ${c.vendedores.join(' ')}`);
      return hay.includes(q);
    });
  }, [resumenGlobal.cuentas, soloConDeuda, agingFilter, busqueda]);

  const cuentaSeleccionada = useMemo(() => {
    return (
      cuentasFiltradas.find((c) => c.clave === selectedClave) ??
      resumenGlobal.cuentas.find((c) => c.clave === selectedClave) ??
      cuentasFiltradas[0] ??
      resumenGlobal.cuentas[0] ??
      null
    );
  }, [cuentasFiltradas, resumenGlobal.cuentas, selectedClave]);

  const recalcularMontosDesdeFifo = (
    cuenta: CuentaCorrienteCliente | null,
    montoNum: number
  ): Record<string, string> => {
    if (!cuenta) return {};
    const dist = calcularDistribucionFifo(cuenta.pedidosImputables, montoNum);
    const map: Record<string, string> = {};
    for (const p of cuenta.pedidosImputables) {
      const item = dist.asignaciones.find((a) => a.pedidoId === p.id);
      map[p.id] = item ? String(item.monto) : '';
    }
    return map;
  };

  useEffect(() => {
    if (!fifoOpen) {
      attemptUuidRef.current = createClientUuid();
    }
  }, [fifoOpen]);

  const handleSeleccionarCuenta = (clave: string): void => {
    setSelectedClave(clave);
    setMobileShowDetail(true);
    onChangeFifoOpen(false);
    setMontoLoteStr('');
    setMontosPorPedido({});
    setManualOverride(false);
    attemptUuidRef.current = createClientUuid();
  };

  const handleAbrirFifo = (): void => {
    if (!cuentaSeleccionada || cuentaSeleccionada.pedidosImputables.length === 0) return;
    if (fifoOpen) {
      onChangeFifoOpen(false);
      return;
    }
    const sugerido = cuentaSeleccionada.totalSinCubrir;
    setMontoLoteStr(sugerido > 0 ? String(sugerido) : '');
    setMontosPorPedido(recalcularMontosDesdeFifo(cuentaSeleccionada, sugerido));
    setManualOverride(false);
    setFechaPago(getTodayARISO());
    setReferencia('');
    attemptUuidRef.current = createClientUuid();
    onChangeFifoOpen(true);
  };

  const handleMontoLoteChange = (raw: string): void => {
    setMontoLoteStr(raw);
    attemptUuidRef.current = createClientUuid();
    if (!cuentaSeleccionada) return;
    const parsed = parseFloat(raw.replace(',', '.'));
    const montoNum = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    setManualOverride(false);
    setMontosPorPedido(recalcularMontosDesdeFifo(cuentaSeleccionada, montoNum));
  };

  const handleMedioFifo = (m: MedioFifo): void => {
    setMedioFifo(m);
    setCuentaDestino(m === 'EFECTIVO' ? 'Caja Belgrano' : 'Santander');
    attemptUuidRef.current = createClientUuid();
  };

  const handleRestablecerFifo = (): void => {
    if (!cuentaSeleccionada) return;
    const parsed = parseFloat(montoLoteStr.replace(',', '.'));
    const montoNum = Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    setManualOverride(false);
    setMontosPorPedido(recalcularMontosDesdeFifo(cuentaSeleccionada, montoNum));
    attemptUuidRef.current = createClientUuid();
  };

  const pedidosImputablesMap = useMemo(() => {
    const m = new Map<string, Pedido>();
    for (const p of cuentaSeleccionada?.pedidosImputables ?? []) {
      m.set(p.id, p);
    }
    return m;
  }, [cuentaSeleccionada]);

  const montoSolicitadoNum = useMemo(() => {
    const parsed = parseFloat(montoLoteStr.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? fromCents(toCents(parsed)) : 0;
  }, [montoLoteStr]);

  const validacionFifo = useMemo(() => {
    const lista = (cuentaSeleccionada?.pedidosImputables ?? []).map((p) => {
      const rawStr = (montosPorPedido[p.id] ?? '').replace(',', '.').trim();
      const parsed = rawStr === '' ? 0 : Number(rawStr);
      return { pedidoId: p.id, monto: Number.isFinite(parsed) ? parsed : -1 };
    });
    return validarAsignacionesManuales(pedidosImputablesMap, lista);
  }, [cuentaSeleccionada, montosPorPedido, pedidosImputablesMap]);

  const remanenteCents = useMemo(() => {
    if (manualOverride) return 0;
    const solCents = toCents(montoSolicitadoNum);
    const asigCents = toCents(validacionFifo.totalAsignado);
    return Math.max(0, solCents - asigCents);
  }, [manualOverride, montoSolicitadoNum, validacionFifo.totalAsignado]);

  const handleConfirmarFifo = async (): Promise<void> => {
    if (!cuentaSeleccionada || enviandoFifo || !validacionFifo.ok) return;
    setEnviandoFifo(true);
    try {
      const res = await onImputarPagoMultiPedido({
        clientRequestId: attemptUuidRef.current,
        fechaPago: fechaPago || getTodayARISO(),
        medio: medioFifo as MedioPagoLedger,
        cuentaDestino,
        ...(referencia.trim() ? { referencia: referencia.trim() } : {}),
        asignaciones: validacionFifo.asignacionesValidas
      });
      if (res) {
        onChangeFifoOpen(false);
        setMontoLoteStr('');
        setMontosPorPedido({});
        setManualOverride(false);
        setReferencia('');
        attemptUuidRef.current = createClientUuid();
      }
    } catch {
      onNotify('Error de conexión al imputar el cobro en lote.', 'red');
    } finally {
      setEnviandoFifo(false);
    }
  };

  const handleWhatsappCuenta = (cuenta: CuentaCorrienteCliente): void => {
    const msg = generarMensajeEstadoCuentaWhatsApp(cuenta, hoyISO);
    const url = cuenta.whatsapp.trim() ? buildWhatsAppUrl(cuenta.whatsapp, msg) : null;
    if (url) {
      window.open(url, '_blank', 'noopener,noreferrer');
      return;
    }
    onCopyText('wa-estado-cuenta', msg, 'Estado de cuenta copiado al portapapeles.');
  };

  const coberturaCuenta = useMemo(() => {
    if (!cuentaSeleccionada) return { pctCobrado: 0, pctCheques: 0, pctSinCubrir: 0 };
    const totalCents = Math.max(0, toCents(cuentaSeleccionada.totalFacturado));
    if (totalCents <= 0) return { pctCobrado: 0, pctCheques: 0, pctSinCubrir: 0 };
    const cobradoCents = Math.min(totalCents, Math.max(0, toCents(cuentaSeleccionada.totalCobrado)));
    const chequesCents = Math.min(
      Math.max(0, totalCents - cobradoCents),
      Math.max(0, toCents(cuentaSeleccionada.totalEnChequesPendientes))
    );
    const pctCobrado = round2((cobradoCents / totalCents) * 100);
    const pctCheques = round2(Math.min(100 - pctCobrado, (chequesCents / totalCents) * 100));
    const pctSinCubrir = round2(Math.max(0, 100 - pctCobrado - pctCheques));
    return { pctCobrado, pctCheques, pctSinCubrir };
  }, [cuentaSeleccionada]);

  return (
    <div className="p-4 sm:p-5 space-y-4">
      {/* Franja Superior Compacta de AR Aging Global */}
      <div className="rounded-[12px] border border-black/[0.07] dark:border-white/[0.08] bg-black/[0.015] dark:bg-white/[0.02] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 flex-1 min-w-[260px] erp-num">
          <button
            type="button"
            onClick={() => setAgingFilter('todos')}
            className={`text-left rounded-[8px] px-2 py-1 transition-colors ${
              agingFilter === 'todos' ? 'bg-black/[0.05] dark:bg-white/[0.08]' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
            }`}
          >
            <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">Total sin cubrir</div>
            <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatARS(resumenGlobal.agingGlobal.totalSinCubrir)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setAgingFilter('todos')}
            className="text-left rounded-[8px] px-2 py-1 hover:bg-black/[0.03] dark:hover:bg-white/[0.04] transition-colors"
          >
            <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">0–30 días</div>
            <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatARS(resumenGlobal.agingGlobal.d0a30)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setAgingFilter((prev) => (prev === 'mas30' ? 'todos' : 'mas30'))}
            className={`text-left rounded-[8px] px-2 py-1 transition-colors ${
              agingFilter === 'mas30' ? 'bg-amber-500/15' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
            }`}
          >
            <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">31–60 días</div>
            <div className="text-[13.5px] font-semibold text-amber-700 dark:text-amber-400">
              {formatARS(resumenGlobal.agingGlobal.d31a60)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setAgingFilter((prev) => (prev === 'mas60' ? 'todos' : 'mas60'))}
            className={`text-left rounded-[8px] px-2 py-1 transition-colors ${
              agingFilter === 'mas60' ? 'bg-red-500/15' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
            }`}
          >
            <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">61–90 días</div>
            <div className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {formatARS(resumenGlobal.agingGlobal.d61a90)}
            </div>
          </button>

          <button
            type="button"
            onClick={() => setAgingFilter((prev) => (prev === 'mas60' ? 'todos' : 'mas60'))}
            className={`text-left rounded-[8px] px-2 py-1 transition-colors ${
              agingFilter === 'mas60' ? 'bg-red-500/15' : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
            }`}
          >
            <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">+90 días</div>
            <div
              className={`text-[13.5px] font-semibold ${
                toCents(resumenGlobal.agingGlobal.mas90) > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
              }`}
            >
              {formatARS(resumenGlobal.agingGlobal.mas90)}
            </div>
          </button>
        </div>

        <div className="flex items-center gap-1 text-[11px]">
          {([
            { v: 'todos', l: 'Todas' },
            { v: 'mas30', l: '> 30d' },
            { v: 'mas60', l: '> 60d' }
          ] as const).map((f) => (
            <button
              key={f.v}
              type="button"
              onClick={() => setAgingFilter(f.v)}
              className={`px-2 py-1 rounded-full font-medium transition-colors ${
                agingFilter === f.v
                  ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#09090B]'
                  : 'text-[#6E6E73] dark:text-[#A1A1AA] hover:bg-black/[0.05] dark:hover:bg-white/[0.07]'
              }`}
            >
              {f.l}
            </button>
          ))}
        </div>
      </div>

      {/* Split Maestro-Detalle Desktop / Navegación Mobile */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* Columna Izquierda: Lista de Comercios */}
        <div
          className={`lg:col-span-5 space-y-2.5 ${
            mobileShowDetail ? 'hidden lg:block' : 'block'
          }`}
        >
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search
                className="w-3.5 h-3.5 text-[#8E8E93] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder="Buscar cliente o vendedor..."
                className="erp-input w-full h-8 pl-8 pr-2.5 text-[12px]"
              />
            </div>

            <button
              type="button"
              onClick={() => setSoloConDeuda((v) => !v)}
              className={`px-2.5 h-8 rounded-[10px] text-[11.5px] font-medium border whitespace-nowrap transition-colors ${
                soloConDeuda
                  ? 'bg-[#1D1D1F] text-white border-[#1D1D1F] dark:bg-[#F5F5F7] dark:text-[#09090B] dark:border-[#F5F5F7]'
                  : 'bg-white dark:bg-[#141418] text-[#6E6E73] dark:text-[#A1A1AA] border-black/[0.08] dark:border-white/[0.08]'
              }`}
            >
              Solo con deuda
            </button>
          </div>

          <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] max-h-[60vh] overflow-y-auto">
            {cuentasFiltradas.length === 0 ? (
              <div className="px-4 py-8 text-center text-[12.5px] text-[#6E6E73] dark:text-[#A1A1AA]">
                No hay cuentas corrientes para los filtros actuales.
              </div>
            ) : (
              cuentasFiltradas.map((c) => {
                const selected = cuentaSeleccionada?.clave === c.clave;
                return (
                  <button
                    key={c.clave}
                    type="button"
                    onClick={() => handleSeleccionarCuenta(c.clave)}
                    className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-2.5 transition-colors ${
                      selected
                        ? 'bg-black/[0.05] dark:bg-white/[0.07]'
                        : 'hover:bg-black/[0.02] dark:hover:bg-white/[0.03]'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                        {c.nombreVisible}
                      </div>
                      <div className="flex items-center gap-1.5 text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                        <span>
                          {c.cantidadPedidosAbiertos} {c.cantidadPedidosAbiertos === 1 ? 'pedido abierto' : 'pedidos abiertos'}
                        </span>
                        {c.diasDeudaMasAntigua > 30 && (
                          <span
                            className={`erp-num px-1.5 py-0.5 rounded text-[10px] font-medium ${
                              c.diasDeudaMasAntigua > 90
                                ? 'bg-red-500/12 text-red-600 dark:text-red-400'
                                : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                            }`}
                          >
                            {c.diasDeudaMasAntigua}d
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0 erp-num">
                      <div
                        className={`text-[13px] font-semibold ${
                          toCents(c.totalSinCubrir) > 0
                            ? 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                            : 'text-emerald-700 dark:text-emerald-400'
                        }`}
                      >
                        {formatARS(c.totalSinCubrir)}
                      </div>
                      {toCents(c.totalEnChequesPendientes) > 0 && (
                        <div className="text-[10.5px] text-amber-700 dark:text-amber-400">
                          Cheques {formatARSCompacto(c.totalEnChequesPendientes)}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Columna Derecha: Inspector del Cliente Seleccionado */}
        <div
          className={`lg:col-span-7 space-y-3.5 ${
            mobileShowDetail ? 'block' : 'hidden lg:block'
          }`}
        >
          {!cuentaSeleccionada ? (
            <div className="erp-surface rounded-[14px] px-4 py-10 text-center text-[13px] text-[#6E6E73] dark:text-[#A1A1AA]">
              Seleccioná un cliente para ver su cuenta corriente consolidada.
            </div>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setMobileShowDetail(false)}
                className="lg:hidden inline-flex items-center gap-1.5 text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
              >
                <ArrowLeft className="w-3.5 h-3.5" strokeWidth={1.75} />
                Volver a cuentas
              </button>

              {/* Cabecera del Inspector */}
              <div className="erp-surface rounded-[14px] p-4 space-y-3.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="text-[15.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {cuentaSeleccionada.nombreVisible}
                    </h3>
                    <p className="text-[11.5px] text-[#6E6E73] dark:text-[#A1A1AA]">
                      {cuentaSeleccionada.vendedores.length > 0
                        ? `Vendedor: ${cuentaSeleccionada.vendedores.join(', ')}`
                        : 'Sin vendedor asignado'}{' '}
                      · {cuentaSeleccionada.cantidadPedidos} pedido(s) en total
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={cuentaSeleccionada.pedidosImputables.length === 0}
                      onClick={handleAbrirFifo}
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#09090B] dark:hover:bg-white transition-colors disabled:opacity-40"
                    >
                      <Layers className="w-3.5 h-3.5" strokeWidth={1.75} />
                      Imputar cobro en lote
                    </button>

                    <button
                      type="button"
                      onClick={() => onImprimirEstadoCuenta(cuentaSeleccionada)}
                      className="erp-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium"
                    >
                      <FileText className="w-3.5 h-3.5" strokeWidth={1.6} />
                      Estado de cuenta A4
                    </button>

                    <button
                      type="button"
                      onClick={() => handleWhatsappCuenta(cuentaSeleccionada)}
                      className="erp-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium"
                    >
                      {copiadoId === 'wa-estado-cuenta' ? (
                        <>
                          <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={1.8} />
                          Copiado ✓
                        </>
                      ) : (
                        <>
                          <MessageCircle className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" strokeWidth={1.6} />
                          WhatsApp
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {/* Tarjeta Financiera Única */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 border-t border-black/[0.06] dark:border-white/[0.08] erp-num">
                  <div>
                    <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">Facturado</div>
                    <div className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {formatARS(cuentaSeleccionada.totalFacturado)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">Cobrado</div>
                    <div className="text-[14px] font-semibold text-emerald-700 dark:text-emerald-400">
                      {formatARS(cuentaSeleccionada.totalCobrado)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">En cheques</div>
                    <div className="text-[14px] font-semibold text-amber-700 dark:text-amber-400">
                      {formatARS(cuentaSeleccionada.totalEnChequesPendientes)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10.5px] text-[#6E6E73] dark:text-[#A1A1AA]">Sin cubrir</div>
                    <div
                      className={`text-[14px] font-semibold ${
                        toCents(cuentaSeleccionada.totalSinCubrir) > 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
                      }`}
                    >
                      {formatARS(cuentaSeleccionada.totalSinCubrir)}
                    </div>
                  </div>
                </div>

                {/* Barra segmentada de cobertura + mini Aging del cliente */}
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-black/[0.06] dark:bg-white/[0.08] overflow-hidden flex">
                    {coberturaCuenta.pctCobrado > 0 && (
                      <div
                        style={{ width: `${coberturaCuenta.pctCobrado}%` }}
                        className="h-full bg-emerald-500"
                      />
                    )}
                    {coberturaCuenta.pctCheques > 0 && (
                      <div
                        style={{ width: `${coberturaCuenta.pctCheques}%` }}
                        className="h-full bg-amber-400"
                      />
                    )}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] erp-num">
                    <span>
                      0–30d: {formatARSCompacto(cuentaSeleccionada.aging.d0a30)} · 31–60d:{' '}
                      {formatARSCompacto(cuentaSeleccionada.aging.d31a60)} · 61–90d:{' '}
                      {formatARSCompacto(cuentaSeleccionada.aging.d61a90)} · +90d:{' '}
                      {formatARSCompacto(cuentaSeleccionada.aging.mas90)}
                    </span>
                    {cuentaSeleccionada.ultimaFechaPago && (
                      <span>Último pago: {formatDateAR(cuentaSeleccionada.ultimaFechaPago)}</span>
                    )}
                  </div>
                </div>
              </div>

              {/* Panel Desplegable: Imputar Cobro Multi-Pedido (FIFO ACID) */}
              {fifoOpen && cuentaSeleccionada.pedidosImputables.length > 0 && (
                <div className="erp-surface rounded-[14px] p-4 space-y-3.5 border border-[#F4B6CE]/40">
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <h4 className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Imputar Cobro Multi-Pedido (FIFO ACID)
                      </h4>
                      <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                        Distribuye automáticamente desde el pedido más antiguo al más nuevo.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onChangeFifoOpen(false)}
                      aria-label="Cerrar panel de imputación"
                      className="erp-btn-ghost p-1"
                    >
                      <X className="w-4 h-4" strokeWidth={1.75} />
                    </button>
                  </div>

                  {/* Monto + chips rápidos */}
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="text-[11.5px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                        Monto recibido ($)
                      </label>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleMontoLoteChange(String(cuentaSeleccionada.totalSinCubrir))}
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 erp-num"
                        >
                          Saldar todo ({formatARSCompacto(cuentaSeleccionada.totalSinCubrir)})
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            handleMontoLoteChange(
                              String(fromCents(Math.floor(toCents(cuentaSeleccionada.totalSinCubrir) / 2)))
                            )
                          }
                          className="px-2.5 py-0.5 rounded-full text-[11px] font-medium bg-black/[0.05] dark:bg-white/[0.07] text-[#1D1D1F] dark:text-[#E4E4E7]"
                        >
                          50%
                        </button>
                      </div>
                    </div>

                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={montoLoteStr}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => handleMontoLoteChange(e.target.value)}
                      placeholder="Ej. 1500000"
                      className="erp-input w-full h-9 px-3 text-[13.5px] font-semibold erp-num"
                    />
                  </div>

                  {/* Medio + Cuenta + Fecha + Referencia */}
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="sm:col-span-2">
                      <SegmentedControl<MedioFifo>
                        ariaLabel="Medio de cobro en lote"
                        value={medioFifo}
                        onChange={handleMedioFifo}
                        fullWidth
                        size="xs"
                        options={[
                          { value: 'TRANSFERENCIA', label: MEDIOS_PAGO_LEDGER_LABELS.TRANSFERENCIA },
                          { value: 'EFECTIVO', label: MEDIOS_PAGO_LEDGER_LABELS.EFECTIVO },
                          { value: 'RETENCION_NC', label: MEDIOS_PAGO_LEDGER_LABELS.RETENCION_NC }
                        ]}
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                        Cuenta destino
                      </label>
                      <div className="flex flex-wrap gap-1">
                        {CUENTAS_DESTINO_PAGO.map((cta) => (
                          <button
                            key={cta}
                            type="button"
                            onClick={() => setCuentaDestino(cta)}
                            className={`px-2 py-1 rounded-full text-[11px] font-medium border transition-colors ${
                              cuentaDestino === cta
                                ? 'bg-[#1D1D1F] text-white border-[#1D1D1F] dark:bg-[#F5F5F7] dark:text-[#09090B] dark:border-[#F5F5F7]'
                                : 'bg-white dark:bg-[#141418] text-[#6E6E73] dark:text-[#A1A1AA] border-black/[0.08] dark:border-white/[0.08]'
                            }`}
                          >
                            {cta}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                          Fecha
                        </label>
                        <input
                          type="date"
                          value={fechaPago}
                          onChange={(e) => setFechaPago(e.target.value)}
                          className="erp-input w-full h-8 px-2 text-[11.5px] erp-num"
                        />
                      </div>
                      <div>
                        <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                          Referencia
                        </label>
                        <input
                          type="text"
                          maxLength={120}
                          value={referencia}
                          onChange={(e) => setReferencia(e.target.value)}
                          placeholder="Opcional"
                          className="erp-input w-full h-8 px-2 text-[11.5px]"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Tabla Viva de Distribución FIFO */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-[11.5px]">
                      <span className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Distribución por pedido ({cuentaSeleccionada.pedidosImputables.length} imputables)
                      </span>
                      {manualOverride && (
                        <button
                          type="button"
                          onClick={handleRestablecerFifo}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-[#E05279] dark:text-[#F4B6CE] hover:underline"
                        >
                          <RotateCcw className="w-3 h-3" strokeWidth={1.75} />
                          Restablecer FIFO
                        </button>
                      )}
                    </div>

                    <div className="overflow-x-auto rounded-[10px] border border-black/[0.07] dark:border-white/[0.08]">
                      <table className="w-full text-left border-collapse text-[11.5px]">
                        <thead>
                          <tr className="border-b border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] text-[#8E8E93]">
                            <th className="py-1.5 px-2.5">#Pedido</th>
                            <th className="py-1.5 px-2.5">Fecha</th>
                            <th className="py-1.5 px-2.5 text-right">Sin cubrir</th>
                            <th className="py-1.5 px-2.5 text-right">A imputar ($)</th>
                            <th className="py-1.5 px-2.5 text-right">Queda</th>
                            <th className="py-1.5 px-2.5 text-right">Estado</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-black/[0.05] dark:divide-white/[0.06] erp-num">
                          {cuentaSeleccionada.pedidosImputables.map((p) => {
                            const rawVal = montosPorPedido[p.id] ?? '';
                            const numVal = rawVal.trim() === '' ? 0 : Number(rawVal.replace(',', '.'));
                            const impCents = Number.isFinite(numVal) && numVal > 0 ? toCents(numVal) : 0;
                            const deudaCents = toCents(p.deudaSinRespaldo);
                            const quedaCents = Math.max(0, deudaCents - impCents);
                            const saldado = impCents > 0 && quedaCents === 0 && toCents(p.montoCheque) === 0;
                            const rowErr = validacionFifo.erroresPorPedidoId[p.id];

                            return (
                              <tr key={p.id}>
                                <td className="py-1.5 px-2.5 font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  #{p.numeroPedido}
                                </td>
                                <td className="py-1.5 px-2.5 text-[#6E6E73] dark:text-[#A1A1AA]">
                                  {formatDateAR(p.fechaPedido)}
                                </td>
                                <td className="py-1.5 px-2.5 text-right text-[#6E6E73] dark:text-[#A1A1AA]">
                                  {formatARS(p.deudaSinRespaldo)}
                                </td>
                                <td className="py-1.5 px-2.5 text-right">
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={rawVal}
                                    onWheel={(e) => e.currentTarget.blur()}
                                    onChange={(e) => {
                                      setManualOverride(true);
                                      attemptUuidRef.current = createClientUuid();
                                      setMontosPorPedido((prev) => ({
                                        ...prev,
                                        [p.id]: e.target.value
                                      }));
                                    }}
                                    aria-label={`Monto a imputar al pedido ${p.numeroPedido}`}
                                    className={`erp-input w-28 h-7 px-2 text-right text-[11.5px] ${
                                      rowErr ? 'border-red-500 focus:border-red-500' : ''
                                    }`}
                                  />
                                  {rowErr && (
                                    <div className="text-[10px] text-red-600 dark:text-red-400 mt-0.5">
                                      {rowErr}
                                    </div>
                                  )}
                                </td>
                                <td className="py-1.5 px-2.5 text-right">
                                  {formatARS(fromCents(quedaCents))}
                                </td>
                                <td className="py-1.5 px-2.5 text-right">
                                  {impCents === 0 ? (
                                    <span className="text-[#8E8E93]">—</span>
                                  ) : saldado ? (
                                    <span className="text-emerald-700 dark:text-emerald-400 font-medium">
                                      Saldado
                                    </span>
                                  ) : (
                                    <span className="text-amber-700 dark:text-amber-300 font-medium">
                                      Parcial
                                    </span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {remanenteCents > 0 && (
                      <p className="text-[11px] text-amber-700 dark:text-amber-300 erp-num">
                        Remanente sin asignar: {formatARS(fromCents(remanenteCents))} (se imputará únicamente{' '}
                        {formatARS(validacionFifo.totalAsignado)} sobre pedidos abiertos).
                      </p>
                    )}

                    {validacionFifo.errorGeneral && montoSolicitadoNum > 0 && (
                      <p className="text-[11px] text-red-600 dark:text-red-400">
                        {validacionFifo.errorGeneral}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => onChangeFifoOpen(false)}
                      className="erp-btn-ghost px-3 h-8 text-[12px]"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={enviandoFifo || !validacionFifo.ok}
                      onClick={() => void handleConfirmarFifo()}
                      className="px-4 h-8 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#09090B] transition-colors disabled:opacity-40 erp-num"
                    >
                      {enviandoFifo
                        ? 'Imputando...'
                        : `Confirmar imputación en ${validacionFifo.asignacionesValidas.length} pedido(s) (${formatARS(validacionFifo.totalAsignado)})`}
                    </button>
                  </div>
                </div>
              )}

              {/* Lista de Pedidos del Cliente */}
              <div className="erp-surface rounded-[14px] overflow-hidden">
                <div className="px-4 py-2.5 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  <span>Pedidos de la cuenta</span>
                  <span className="text-[11px] font-normal text-[#6E6E73] dark:text-[#A1A1AA]">
                    Clic en #Pedido para inspeccionar
                  </span>
                </div>
                <div className="divide-y divide-black/[0.05] dark:divide-white/[0.06] max-h-[34vh] overflow-y-auto">
                  {cuentaSeleccionada.pedidos.map((p) => (
                    <div
                      key={p.id}
                      className="px-4 py-2.5 flex items-center justify-between gap-2 text-[12px] hover:bg-black/[0.015] dark:hover:bg-white/[0.02]"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onAbrirPedido(p.id)}
                            className="erp-num font-semibold text-[#E05279] dark:text-[#F4B6CE] hover:underline"
                          >
                            #{p.numeroPedido}
                          </button>
                          <span className="erp-num text-[#6E6E73] dark:text-[#A1A1AA]">
                            {formatDateAR(p.fechaPedido)}
                          </span>
                          <span className="text-[11px] text-[#8E8E93]">{p.estadoEnvio}</span>
                        </div>
                      </div>
                      <div className="text-right erp-num shrink-0">
                        <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {formatARS(p.totalFacturado)}
                        </div>
                        {toCents(p.deudaSinRespaldo) > 0 ? (
                          <div className="text-[10.5px] text-red-600 dark:text-red-400">
                            Sin cubrir: {formatARSCompacto(p.deudaSinRespaldo)}
                          </div>
                        ) : toCents(p.montoCheque) > 0 ? (
                          <div className="text-[10.5px] text-amber-700 dark:text-amber-400">
                            Cheques: {formatARSCompacto(p.montoCheque)}
                          </div>
                        ) : (
                          <div className="text-[10.5px] text-emerald-700 dark:text-emerald-400">
                            Saldado
                          </div>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
