'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, ExternalLink, Landmark, X } from 'lucide-react';
import type { ImputacionMultiPedidoInput, ImputacionMultiPedidoResult } from '@/lib/dal/pedidos';
import {
  consolidarCuentasCorrientes,
  construirCarteraGlobalCheques,
  construirLibroCaja,
  type CuentaCorrienteCliente
} from '@/lib/tesoreria';
import { formatDateAR, getTodayARISO } from '@/lib/tiempo-ar';
import type { Pedido, ToneStatus } from '@/lib/types';
import {
  buildNombreArchivoEstadoCuentaPdf,
  EstadoCuentaSheet
} from '../estado-cuenta-sheet';
import { SegmentedControl } from '../ui/segmented-control';
import { CarteraChequesTab } from './cartera-cheques-tab';
import { CuentasCorrientesTab } from './cuentas-corrientes-tab';
import { LibroCajaTab, type VisorComprobanteTarget } from './libro-caja-tab';

type TesoreriaTab = 'cuentas' | 'cheques' | 'caja';

interface TesoreriaModalProps {
  pedidos: ReadonlyArray<Pedido>;
  pendingKeys: Set<string>;
  copiadoId: string | null;
  onClose: () => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
  onCopyText: (key: string, text: string, msgOk: string) => void;
  onAbrirPedido: (pedidoId: string) => void;
  onActualizarEstadoCheque: (
    pedido: Pedido,
    chequeId: string,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
    motivoRechazo?: string
  ) => Promise<boolean>;
  onImputarPagoMultiPedido: (
    input: ImputacionMultiPedidoInput
  ) => Promise<ImputacionMultiPedidoResult | null>;
}

export function TesoreriaModal({
  pedidos,
  pendingKeys,
  copiadoId,
  onClose,
  onNotify,
  onCopyText,
  onAbrirPedido,
  onActualizarEstadoCheque,
  onImputarPagoMultiPedido
}: TesoreriaModalProps) {
  const hoyISO = getTodayARISO();
  const [activeTab, setActiveTab] = useState<TesoreriaTab>('cuentas');
  const [fifoOpen, setFifoOpen] = useState<boolean>(false);
  const [visorComprobante, setVisorComprobante] = useState<VisorComprobanteTarget | null>(null);
  const [cuentaParaImprimir, setCuentaParaImprimir] = useState<CuentaCorrienteCliente | null>(null);
  const [exportandoExcel, setExportandoExcel] = useState<boolean>(false);

  const printTimerRef = useRef<number | null>(null);
  const prevTitleRef = useRef<string | null>(null);

  const resumenCuentas = useMemo(
    () => consolidarCuentasCorrientes(pedidos, hoyISO),
    [pedidos, hoyISO]
  );
  const cartera = useMemo(
    () => construirCarteraGlobalCheques(pedidos, hoyISO),
    [pedidos, hoyISO]
  );
  const libroCajaGlobal = useMemo(
    () => construirLibroCaja(pedidos),
    [pedidos]
  );

  // Body scroll lock mientras el modal está abierto
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  const cleanupPrintPortal = useCallback((): void => {
    if (typeof document !== 'undefined') {
      document.body.classList.remove('mibi-printing-estado-cuenta');
      if (prevTitleRef.current !== null) {
        document.title = prevTitleRef.current;
        prevTitleRef.current = null;
      }
    }
    if (printTimerRef.current !== null) {
      window.clearTimeout(printTimerRef.current);
      printTimerRef.current = null;
    }
    setCuentaParaImprimir(null);
  }, []);

  useEffect(() => {
    return () => {
      cleanupPrintPortal();
    };
  }, [cleanupPrintPortal]);

  const handleImprimirEstadoCuenta = useCallback(
    (cuenta: CuentaCorrienteCliente): void => {
      if (typeof document === 'undefined' || typeof window === 'undefined') return;
      if (prevTitleRef.current === null) {
        prevTitleRef.current = document.title;
      }
      document.title = buildNombreArchivoEstadoCuentaPdf(cuenta.nombreVisible, hoyISO);
      document.body.classList.add('mibi-printing-estado-cuenta');
      setCuentaParaImprimir(cuenta);

      const handleAfterPrint = (): void => {
        window.removeEventListener('afterprint', handleAfterPrint);
        cleanupPrintPortal();
      };
      window.addEventListener('afterprint', handleAfterPrint);

      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
      }
      printTimerRef.current = window.setTimeout(() => {
        printTimerRef.current = null;
        window.print();
      }, 90);
    },
    [cleanupPrintPortal, hoyISO]
  );

  // Atajos 1/2/3 y Escape jerárquico en fase de captura
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopImmediatePropagation();
        e.stopPropagation();
        if (visorComprobante) {
          setVisorComprobante(null);
          return;
        }
        if (fifoOpen) {
          setFifoOpen(false);
          return;
        }
        onClose();
        return;
      }

      const target = e.target as HTMLElement | null;
      const isEditing =
        Boolean(target) &&
        (target?.tagName === 'INPUT' ||
          target?.tagName === 'TEXTAREA' ||
          target?.tagName === 'SELECT' ||
          target?.isContentEditable);

      if (isEditing || visorComprobante || e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '1') {
        e.preventDefault();
        setActiveTab('cuentas');
      } else if (e.key === '2') {
        e.preventDefault();
        setActiveTab('cheques');
      } else if (e.key === '3') {
        e.preventDefault();
        setActiveTab('caja');
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [visorComprobante, fifoOpen, onClose]);

  const handleExportarExcel = async (): Promise<void> => {
    if (exportandoExcel) return;
    setExportandoExcel(true);
    try {
      const res = await fetch('/api/export/tesoreria', { method: 'GET' });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        onNotify(body.error ?? 'No se pudo exportar el Excel de Tesorería.', 'red');
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `TESORERIA_MIBI_${hoyISO}.xlsx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotify('Excel de Tesorería (3 hojas) descargado.', 'green');
    } catch {
      onNotify('Error de conexión al exportar Tesorería.', 'red');
    } finally {
      setExportandoExcel(false);
    }
  };

  const comprobanteUrl = visorComprobante
    ? visorComprobante.tipo === 'pago'
      ? `/api/pagos/${encodeURIComponent(visorComprobante.id)}/comprobante`
      : `/api/cheques/${encodeURIComponent(visorComprobante.id)}/comprobante`
    : '';

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tesorería, Cuentas Corrientes, Cartera de Cheques y Libro de Caja"
        className="fixed inset-0 z-50 bg-black/55 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget && !visorComprobante) {
            onClose();
          }
        }}
      >
        <div className="erp-popover rounded-[18px] w-full max-w-[1380px] h-[94vh] flex flex-col overflow-hidden">
          {/* Cabecera Sticky Limpia */}
          <header className="px-3 sm:px-6 py-3 sm:py-3.5 border-b border-black/[0.08] dark:border-white/[0.08] flex flex-wrap items-center justify-between gap-2.5 sm:gap-3 shrink-0">
            <div className="flex items-center gap-2.5 min-w-0 flex-1 lg:flex-initial">
              <div className="w-8 h-8 rounded-[10px] bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center text-[#1D1D1F] dark:text-[#F5F5F7] shrink-0">
                <Landmark className="w-4 h-4" strokeWidth={1.75} />
              </div>
              <div className="min-w-0">
                <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  Tesorería
                </h2>
                <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] erp-num truncate">
                  {resumenCuentas.cantidadClientesTotal} cuentas ·{' '}
                  {cartera.totales.totalPendienteCartera.cantidad} ch. en cartera · {formatDateAR(hoyISO)} (AR)
                </p>
              </div>
            </div>

            <div className="order-3 lg:order-2 w-full lg:w-auto flex justify-center">
              <div className="sm:hidden w-full">
                <SegmentedControl<TesoreriaTab>
                  ariaLabel="Módulos de Tesorería móvil"
                  value={activeTab}
                  onChange={(t) => {
                    setActiveTab(t);
                    if (t !== 'cuentas') setFifoOpen(false);
                  }}
                  fullWidth
                  size="xs"
                  options={[
                    { value: 'cuentas', label: 'Cuentas' },
                    {
                      value: 'cheques',
                      label: 'Cheques',
                      icon:
                        cartera.totales.totalPendienteCartera.cantidad > 0 ? (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              cartera.totales.alCobro.cantidad > 0 ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                          />
                        ) : undefined
                    },
                    { value: 'caja', label: 'Libro de Caja' }
                  ]}
                />
              </div>

              <div className="hidden sm:flex">
                <SegmentedControl<TesoreriaTab>
                  ariaLabel="Módulos de Tesorería"
                  value={activeTab}
                  onChange={(t) => {
                    setActiveTab(t);
                    if (t !== 'cuentas') setFifoOpen(false);
                  }}
                  size="sm"
                  options={[
                    {
                      value: 'cuentas',
                      label: 'Cuentas Corrientes',
                      count: resumenCuentas.cantidadClientesConDeuda
                    },
                    {
                      value: 'cheques',
                      label: 'Cartera de Cheques',
                      count: cartera.totales.totalPendienteCartera.cantidad,
                      icon:
                        cartera.totales.totalPendienteCartera.cantidad > 0 ? (
                          <span
                            className={`w-1.5 h-1.5 rounded-full ${
                              cartera.totales.alCobro.cantidad > 0 ? 'bg-rose-500' : 'bg-amber-500'
                            }`}
                          />
                        ) : undefined
                    },
                    {
                      value: 'caja',
                      label: 'Libro de Caja',
                      count: libroCajaGlobal.cantidadAcreditadosFiltrados
                    }
                  ]}
                />
              </div>
            </div>

            <div className="order-2 lg:order-3 flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={exportandoExcel}
                onClick={() => void handleExportarExcel()}
                className="erp-btn-secondary inline-flex items-center gap-1.5 h-8 px-3 text-[12px] font-medium disabled:opacity-40"
              >
                <Download className="w-3.5 h-3.5" strokeWidth={1.7} />
                <span className="hidden sm:inline">
                  {exportandoExcel ? 'Exportando...' : 'Exportar Excel'}
                </span>
              </button>

              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar Tesorería"
                className="erp-btn-ghost p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>
          </header>

          {/* Contenido Scrolleable */}
          <div className="flex-1 overflow-y-auto overflow-x-hidden">
            {activeTab === 'cuentas' && (
              <CuentasCorrientesTab
                pedidos={pedidos}
                fifoOpen={fifoOpen}
                onChangeFifoOpen={setFifoOpen}
                copiadoId={copiadoId}
                onCopyText={onCopyText}
                onNotify={onNotify}
                onAbrirPedido={onAbrirPedido}
                onImprimirEstadoCuenta={handleImprimirEstadoCuenta}
                onImputarPagoMultiPedido={onImputarPagoMultiPedido}
              />
            )}

            {activeTab === 'cheques' && (
              <CarteraChequesTab
                pedidos={pedidos}
                pendingKeys={pendingKeys}
                onAbrirPedido={onAbrirPedido}
                onActualizarEstadoCheque={onActualizarEstadoCheque}
                onVerComprobante={setVisorComprobante}
              />
            )}

            {activeTab === 'caja' && (
              <LibroCajaTab
                pedidos={pedidos}
                onAbrirPedido={onAbrirPedido}
                onVerComprobante={setVisorComprobante}
              />
            )}
          </div>
        </div>
      </div>

      {/* Sub-modal Visor Seguro de Comprobantes (z-[60]) */}
      {visorComprobante && (
        <div
          className="fixed inset-0 z-[60] bg-black/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
          onClick={() => setVisorComprobante(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={visorComprobante.titulo}
            onClick={(e) => e.stopPropagation()}
            className="erp-popover w-full max-w-3xl rounded-[18px] overflow-hidden flex flex-col max-h-[90vh]"
          >
            <div className="px-4 py-3 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-[13.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                  {visorComprobante.titulo}
                </h3>
                {visorComprobante.subtitulo && (
                  <p className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate">
                    {visorComprobante.subtitulo}
                  </p>
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <a
                  href={comprobanteUrl}
                  download={visorComprobante.nombreArchivo || 'comprobante'}
                  className="erp-btn-secondary inline-flex items-center gap-1 px-2.5 h-8 text-[12px] font-medium"
                >
                  <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                  Descargar
                </a>
                <a
                  href={comprobanteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="Abrir comprobante en nueva pestaña"
                  className="erp-btn-ghost p-1.5"
                >
                  <ExternalLink className="w-4 h-4" strokeWidth={1.6} />
                </a>
                <button
                  type="button"
                  onClick={() => setVisorComprobante(null)}
                  aria-label="Cerrar visor"
                  className="erp-btn-ghost p-1.5"
                >
                  <X className="w-4 h-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#F5F5F7] dark:bg-[#09090B] p-3 flex items-center justify-center min-h-[320px]">
              {visorComprobante.tipo === 'pago' &&
              visorComprobante.mimeType &&
              visorComprobante.mimeType !== 'application/pdf' ? (
                <img
                  src={comprobanteUrl}
                  alt={visorComprobante.titulo}
                  className="max-w-full max-h-[72vh] object-contain rounded-[10px]"
                />
              ) : (
                <iframe
                  src={comprobanteUrl}
                  title={visorComprobante.titulo}
                  className="w-full h-[70vh] rounded-[10px] bg-white"
                />
              )}
            </div>
          </div>
        </div>
      )}

      {/* Portal aislado A4 para Estado de Cuenta Corriente */}
      {cuentaParaImprimir && <EstadoCuentaSheet cuenta={cuentaParaImprimir} />}
    </>
  );
}
