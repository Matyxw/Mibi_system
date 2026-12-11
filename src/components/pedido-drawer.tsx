'use client';

import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  Download,
  MoreHorizontal,
  Printer,
  Send,
  Trash2,
  Truck,
  X
} from 'lucide-react';
import type { EnviarCuentasResult } from '@/lib/dal/pedidos';
import { formatARS, formatShortDate, round2, sortLineasDeterministico } from '@/lib/finanzas';
import { formatTimeAR } from '@/lib/tiempo-ar';
import {
  isDepositoRole,
  type ChequeInput,
  type DrawerFocusTarget,
  type EstadoArmado,
  type EstadoEnvio,
  type LineaPedido,
  type PagoPedidoInput,
  type Pedido,
  type PrioridadAsignacion,
  type ProductoCatalogo,
  type ResumenAjusteArticulos,
  type ToneStatus,
  type UsuarioEquipo
} from '@/lib/types';
import { buildWhatsAppUrl, generarMensajeDespachoWhatsApp } from '@/lib/whatsapp';
import { MibiLogo } from './mibi-logo';
import { PagosLedgerPanel } from './pagos-ledger-panel';
import { PedidoDrawerArticulos } from './pedido-drawer-articulos';
import { StatusPill } from './status-pill';
import { SegmentedControl } from './ui/segmented-control';

interface DrawerDraft {
  cliente: string;
  whatsapp: string;
  transporte: string;
  nroSeguimiento: string;
  observaciones: string;
}

type DrawerTab = 'resumen' | 'articulos' | 'historial';

interface PedidoDrawerProps {
  pedido: Pedido;
  esAdmin: boolean;
  esDeposito: boolean;
  catalogoCompleto: ReadonlyArray<ProductoCatalogo>;
  cuentasAsignables: ReadonlyArray<UsuarioEquipo>;
  transportesSugeridos: ReadonlyArray<string>;
  focusTarget: DrawerFocusTarget;
  pendingKeys: ReadonlySet<string>;
  copiadoId: string | null;
  onClose: () => void;
  onPatch: (
    pedidoId: string,
    patch: Record<string, unknown>,
    motivo: string,
    expectedVersion?: number
  ) => Promise<boolean>;
  onConfirmarAcreditacion: (pedido: Pedido) => Promise<void>;
  onAgregarCheques: (pedido: Pedido, cheques: ChequeInput[]) => Promise<boolean>;
  onActualizarEstadoCheque: (
    pedido: Pedido,
    chequeId: string,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
    motivoRechazo?: string
  ) => Promise<boolean>;
  onAcreditarChequesVencidos: (pedido: Pedido) => Promise<boolean>;
  onConfirmarChequesRecibidos: (pedido: Pedido) => Promise<boolean>;
  onEditarCheque: (pedido: Pedido, chequeId: string, campos: Partial<ChequeInput>) => Promise<boolean>;
  onEliminarCheque: (pedido: Pedido, chequeId: string) => Promise<boolean>;
  onRegistrarPago: (pedido: Pedido, pago: PagoPedidoInput, archivo?: File | null) => Promise<boolean>;
  onAnularPago: (pedido: Pedido, pagoId: string, motivo: string) => Promise<boolean>;
  onSubirComprobantePago: (pedidoId: string, pagoId: string, archivo: File) => Promise<boolean>;
  onResolverLinea: (pedido: Pedido, idLinea: string, cantidades: number[]) => Promise<boolean>;
  onActualizarArticulos: (params: {
    pedidoId: string;
    expectedVersion: number;
    lineas: LineaPedido[];
    resolverIncidencia?: boolean;
    confirmarSobreDespachado?: boolean;
  }) => Promise<ResumenAjusteArticulos | null>;
  onExportarHojaDeposito: (pedido: Pedido) => void;
  onAbrirGuiaExpreso: (pedido: Pedido) => void;
  guiaNumeroExistente?: string | null;
  onDuplicarComoNuevo: (pedido: Pedido) => void;
  onEliminarIndividual: (pedido: Pedido) => void;
  onEnviarACuentas: (params: {
    pedidoIds: string[];
    usuarioIds: string[];
    prioridad: PrioridadAsignacion;
    notaEnvio: string;
    forzarSinPago?: boolean;
  }) => Promise<EnviarCuentasResult>;
  onRetirarAsignacion: (pedidoId: string, usuarioId: string) => Promise<void>;
  onReportarIncidencia: (pedidoId: string, mensaje: string) => Promise<void>;
  onResolverIncidencia: (pedidoId: string) => Promise<void>;
  onCopyText: (key: string, text: string, mensajeOk: string) => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
}

const formatHoraCorta = (ts: number | null): string => (ts ? formatTimeAR(ts) : '');
const QUICK_INCIDENCIA_CHIPS = ['Falta stock', 'Artículo dañado', 'Falta dato de envío'] as const;
type SaveSection = 'cliente' | 'pagos' | 'logistica';
type SaveStatus = 'saving' | 'saved';

export function PedidoDrawer({
  pedido,
  esAdmin,
  esDeposito,
  catalogoCompleto,
  cuentasAsignables,
  transportesSugeridos,
  focusTarget,
  pendingKeys,
  copiadoId,
  onClose,
  onPatch,
  onConfirmarAcreditacion,
  onAgregarCheques,
  onActualizarEstadoCheque,
  onAcreditarChequesVencidos,
  onConfirmarChequesRecibidos,
  onEditarCheque,
  onEliminarCheque,
  onRegistrarPago,
  onAnularPago,
  onSubirComprobantePago,
  onResolverLinea,
  onActualizarArticulos,
  onExportarHojaDeposito,
  onAbrirGuiaExpreso,
  guiaNumeroExistente = null,
  onDuplicarComoNuevo,
  onEliminarIndividual,
  onEnviarACuentas,
  onRetirarAsignacion,
  onReportarIncidencia,
  onResolverIncidencia,
  onCopyText,
  onNotify
}: PedidoDrawerProps): React.JSX.Element {
  const datalistId = useId();
  const [activeTab, setActiveTab] = useState<DrawerTab>(() =>
    esDeposito ? 'articulos' : focusTarget === 'talles' ? 'articulos' : 'resumen'
  );
  const [mostrarHojaImprimible, setMostrarHojaImprimible] = useState<boolean>(false);
  const [menuMasAbierto, setMenuMasAbierto] = useState<boolean>(false);
  const [confirmEliminar, setConfirmEliminar] = useState<boolean>(false);
  const [confirmArmadoDestino, setConfirmArmadoDestino] = useState<EstadoArmado | null>(null);
  const [saveState, setSaveState] = useState<Partial<Record<SaveSection, SaveStatus>>>({});

  const [draft, setDraft] = useState<DrawerDraft>({
    cliente: pedido.cliente,
    whatsapp: pedido.whatsapp,
    transporte: pedido.transporte,
    nroSeguimiento: pedido.nroSeguimiento,
    observaciones: pedido.observaciones
  });

  // Derivación compacta (ADMIN)
  const [mostrarEnviar, setMostrarEnviar] = useState<boolean>(false);
  const [cuentaDestinoId, setCuentaDestinoId] = useState<string>('');
  const [prioridadEnvio, setPrioridadEnvio] = useState<PrioridadAsignacion>('NORMAL');
  const [notaEnvio, setNotaEnvio] = useState<string>('');
  const [requiereConfirmSinPago, setRequiereConfirmSinPago] = useState<boolean>(false);
  const [enviandoCuenta, setEnviandoCuenta] = useState<boolean>(false);

  // Reporte incidencia (DEPOSITO)
  const [mostrarIncidenciaForm, setMostrarIncidenciaForm] = useState<boolean>(false);
  const [incidenciaTexto, setIncidenciaTexto] = useState<string>('');
  const [enviandoIncidencia, setEnviandoIncidencia] = useState<boolean>(false);

  const transporteInputRef = useRef<HTMLInputElement | null>(null);
  const derivacionSectionRef = useRef<HTMLDivElement | null>(null);
  const pagosSectionRef = useRef<HTMLDivElement | null>(null);
  const chequesSectionRef = useRef<HTMLDivElement | null>(null);
  const moreMenuRef = useRef<HTMLDivElement | null>(null);
  const saveStateTimerRef = useRef<Partial<Record<SaveSection, number>>>({});
  const printTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const saveTimers = saveStateTimerRef.current;
    return () => {
      document.body.style.overflow = prevOverflow;
      for (const key of Object.keys(saveTimers) as SaveSection[]) {
        const id = saveTimers[key];
        if (id !== undefined) {
          window.clearTimeout(id);
          delete saveTimers[key];
        }
      }
      if (printTimerRef.current !== null) {
        window.clearTimeout(printTimerRef.current);
        printTimerRef.current = null;
      }
    };
  }, []);

  const cuentasDeposito = useMemo(
    () => cuentasAsignables.filter((c) => isDepositoRole(c.rol)),
    [cuentasAsignables]
  );
  const cuentasVentas = useMemo(
    () => cuentasAsignables.filter((c) => !isDepositoRole(c.rol)),
    [cuentasAsignables]
  );

  useEffect(() => {
    setConfirmEliminar(false);
    setMostrarHojaImprimible(false);
    setMenuMasAbierto(false);
    setConfirmArmadoDestino(null);
    setRequiereConfirmSinPago(false);
    setMostrarIncidenciaForm(false);
    setIncidenciaTexto('');
    setSaveState({});
    setMostrarEnviar(focusTarget === 'derivacion');
    setActiveTab(
      esDeposito ? 'articulos' : focusTarget === 'talles' ? 'articulos' : 'resumen'
    );
    if (cuentasDeposito.length === 1 && cuentasDeposito[0]) {
      setCuentaDestinoId(cuentasDeposito[0].id);
    } else {
      setCuentaDestinoId('');
    }
  }, [pedido.id, focusTarget, esDeposito, cuentasDeposito]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (mostrarHojaImprimible) {
      document.body.classList.add('mibi-printing-hoja');
    } else {
      document.body.classList.remove('mibi-printing-hoja');
    }
    return () => {
      document.body.classList.remove('mibi-printing-hoja');
    };
  }, [mostrarHojaImprimible]);

  useEffect(() => {
    if (!focusTarget || esDeposito) return;
    const t = window.setTimeout(() => {
      if (focusTarget === 'transporte') {
        transporteInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        transporteInputRef.current?.focus();
      } else if (focusTarget === 'derivacion') {
        derivacionSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (focusTarget === 'pagos') {
        pagosSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else if (focusTarget === 'cheques') {
        chequesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, 60);
    return () => window.clearTimeout(t);
  }, [focusTarget, pedido.id, esDeposito]);

  useEffect(() => {
    if (!confirmEliminar) return;
    const t = window.setTimeout(() => setConfirmEliminar(false), 5000);
    return () => window.clearTimeout(t);
  }, [confirmEliminar]);

  useEffect(() => {
    if (!menuMasAbierto) return;
    const onDown = (e: MouseEvent): void => {
      if (moreMenuRef.current && !moreMenuRef.current.contains(e.target as Node)) {
        setMenuMasAbierto(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [menuMasAbierto]);

  useEffect(() => {
    setDraft({
      cliente: pedido.cliente,
      whatsapp: pedido.whatsapp,
      transporte: pedido.transporte,
      nroSeguimiento: pedido.nroSeguimiento,
      observaciones: pedido.observaciones
    });
  }, [
    pedido.id,
    pedido.version,
    pedido.cliente,
    pedido.whatsapp,
    pedido.transporte,
    pedido.nroSeguimiento,
    pedido.observaciones
  ]);

  const patchConEstado = async (
    section: SaveSection,
    patch: Record<string, unknown>,
    motivo: string
  ): Promise<boolean> => {
    setSaveState((prev) => ({ ...prev, [section]: 'saving' }));
    try {
      const ok = await onPatch(pedido.id, patch, motivo, pedido.version);
      if (ok) {
        setSaveState((prev) => ({ ...prev, [section]: 'saved' }));
        const prevTimer = saveStateTimerRef.current[section];
        if (prevTimer !== undefined) window.clearTimeout(prevTimer);
        saveStateTimerRef.current[section] = window.setTimeout(() => {
          setSaveState((prev) => {
            if (prev[section] !== 'saved') return prev;
            const next = { ...prev };
            delete next[section];
            return next;
          });
          delete saveStateTimerRef.current[section];
        }, 2000);
      } else {
        setSaveState((prev) => {
          const next = { ...prev };
          delete next[section];
          return next;
        });
      }
      return ok;
    } catch {
      setSaveState((prev) => {
        const next = { ...prev };
        delete next[section];
        return next;
      });
      onNotify('Error de conexión al guardar cambios.', 'red');
      return false;
    }
  };

  const renderSaveBadge = (section: SaveSection): React.JSX.Element | null => {
    const st = saveState[section];
    if (!st) return null;
    if (st === 'saving') {
      return <span className="text-[11px] text-[#8E8E93]">Guardando...</span>;
    }
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
        <Check className="w-3 h-3" strokeWidth={2} /> Guardado
      </span>
    );
  };

  const commitCliente = (): void => {
    const val = draft.cliente.trim();
    if (!val) {
      setDraft((prev) => ({ ...prev, cliente: pedido.cliente }));
      onNotify('El nombre del cliente no puede quedar vacío.', 'amber');
      return;
    }
    if (val !== pedido.cliente) {
      void patchConEstado(
        'cliente',
        { cliente: val },
        `Actualizó cliente: ${pedido.cliente} → ${val}`.slice(0, 300)
      );
    }
  };

  const commitWhatsapp = (): void => {
    const val = draft.whatsapp.trim();
    if (val !== pedido.whatsapp) {
      void patchConEstado('cliente', { whatsapp: val }, `Actualizó WhatsApp: ${val || 'vacío'}`);
    }
  };

  const handleConfirmarEnvioCuenta = async (forzarSinPago = false): Promise<void> => {
    if (!cuentaDestinoId || enviandoCuenta) {
      if (!cuentaDestinoId) onNotify('Elegí una cuenta de destino.', 'amber');
      return;
    }
    setEnviandoCuenta(true);
    try {
      const res = await onEnviarACuentas({
        pedidoIds: [pedido.id],
        usuarioIds: [cuentaDestinoId],
        prioridad: prioridadEnvio,
        notaEnvio,
        forzarSinPago
      });
      if (res.requiereConfirmacionSinPago) {
        setRequiereConfirmSinPago(true);
        return;
      }
      if (!res.ok) {
        onNotify(res.error ?? 'No se pudo enviar a la cuenta.', 'red');
        return;
      }
      setRequiereConfirmSinPago(false);
      setMostrarEnviar(false);
      setNotaEnvio('');
      setPrioridadEnvio('NORMAL');
      onNotify(`Pedido #${pedido.numeroPedido} enviado a la cuenta.`, 'green');
    } catch {
      onNotify('Error de conexión al enviar a la cuenta.', 'red');
    } finally {
      setEnviandoCuenta(false);
    }
  };

  const handleEnviarIncidencia = async (): Promise<void> => {
    if (enviandoIncidencia) return;
    const msg = incidenciaTexto.trim();
    if (!msg) {
      onNotify('Describí el problema antes de enviar.', 'amber');
      return;
    }
    setEnviandoIncidencia(true);
    try {
      await onReportarIncidencia(pedido.id, msg);
      setMostrarIncidenciaForm(false);
      setIncidenciaTexto('');
    } catch {
      onNotify('Error de conexión al enviar aviso.', 'red');
    } finally {
      setEnviandoIncidencia(false);
    }
  };

  const handleCambioArmado = (destino: EstadoArmado): void => {
    if (destino === pedido.estadoArmado) return;
    if (pedido.faltantesVariante > 0 && destino === 'Listo') {
      onNotify('Definí talle o color antes de marcar como Listo.', 'red');
      return;
    }
    if (pedido.estadoEnvio !== 'Pendiente' && destino !== 'Listo' && confirmArmadoDestino !== destino) {
      setConfirmArmadoDestino(destino);
      return;
    }
    setConfirmArmadoDestino(null);
    void patchConEstado('logistica', { estadoArmado: destino }, `Cambió armado a ${destino}`);
  };

  const handleCambioEnvio = (destino: EstadoEnvio): void => {
    if (destino === pedido.estadoEnvio) return;
    if (pedido.faltantesVariante > 0 && destino !== 'Pendiente') {
      onNotify('Definí talle o color antes de despachar.', 'red');
      return;
    }
    void patchConEstado('logistica', { estadoEnvio: destino }, `Cambió envío a ${destino}`).then((ok) => {
      if (ok && pedido.estadoEnvio === 'Entregado' && destino !== 'Entregado') {
        onNotify('Estado de envío actualizado.', 'neutral');
      }
    });
  };

  const handleActualizarDescuento = async (val: number): Promise<void> => {
    const prevAbonado = pedido.montoAbonado;
    const ok = await patchConEstado('pagos', { descuentoPorc: val }, `Actualizó descuento a ${val}%`);
    if (ok && prevAbonado > 0) {
      const nuevoTot = round2(pedido.subtotalNeto * (1 - val / 100) * 1.21);
      if (nuevoTot < prevAbonado) {
        onNotify(`El cobro se ajustó al nuevo total (${formatARS(nuevoTot)}).`, 'amber');
      }
    }
  };

  const asignacionesDeposito = pedido.asignaciones.filter((a) => isDepositoRole(a.usuarioRol));
  const esUrgenteDeposito = asignacionesDeposito.some((a) => a.prioridad === 'URGENTE');
  const notasDeposito = Array.from(
    new Set(asignacionesDeposito.map((a) => a.notaEnvio.trim()).filter(Boolean))
  ).join(' · ');
  const requiereRelectura = asignacionesDeposito.some((a) => a.requiereRelectura);
  const totalUnidades = pedido.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0);
  const completoParaDeposito = pedido.faltantesVariante === 0 && pedido.lineas.length > 0;

  const msgDespacho = generarMensajeDespachoWhatsApp({
    cliente: pedido.cliente,
    numeroPedido: pedido.numeroPedido,
    transporte: draft.transporte.trim(),
    nroSeguimiento: draft.nroSeguimiento.trim()
  });
  const waUrlDespacho = buildWhatsAppUrl(pedido.whatsapp, msgDespacho);

  const busyHoja = pendingKeys.has(`hoja:${pedido.id}`);
  const busyAcreditar = pendingKeys.has(`acreditar:${pedido.id}`);
  const busyEliminar = pendingKeys.has(`eliminar:${pedido.id}`);

  const busyPaymentOrChequeKey =
    Array.from(pendingKeys).find(
      (k) =>
        k === `pago:reg:${pedido.id}` ||
        k.startsWith('pago:anul:') ||
        (k.startsWith('cheques:') && k.endsWith(`:${pedido.id}`))
    ) ?? (busyAcreditar ? `acreditar:${pedido.id}` : null);

  const renderHojaDeposito = (modoVistaPrevia: boolean): React.ReactNode => (
    <div
      className={
        modoVistaPrevia
          ? 'space-y-4 bg-white text-[#111111] border border-zinc-200 rounded-[14px] p-5'
          : 'space-y-4 bg-white text-[#111111]'
      }
    >
      <div className="flex items-start justify-between border-b border-zinc-200 pb-3">
        <div>
          <MibiLogo width={76} variant="pink" />
          <div className="text-xs font-semibold text-[#111111] mt-2 flex items-center gap-2">
            <span>HOJA PARA DEPÓSITO — PEDIDO #{pedido.numeroPedido}</span>
            {esUrgenteDeposito && (
              <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-700">
                URGENTE
              </span>
            )}
          </div>
          <div className="text-[11px] text-zinc-600">
            Cliente: {pedido.cliente} · Transporte: {pedido.transporte || 'A definir'}
            {pedido.despachoPrevisto ? ` · Despacho: ${formatShortDate(pedido.despachoPrevisto)}` : ''}
          </div>
          {notasDeposito && (
            <div className="text-[11px] text-zinc-700 mt-1">
              <strong>Nota operativa:</strong> {notasDeposito}
            </div>
          )}
        </div>
        {modoVistaPrevia && (
          <button
            type="button"
            onClick={() => window.print()}
            className="no-print px-3 py-1.5 rounded-[10px] text-xs font-medium bg-zinc-900 text-white hover:bg-zinc-800"
          >
            Imprimir ahora
          </button>
        )}
      </div>

      <table className="w-full text-xs border-collapse text-[#111111]">
        <thead>
          <tr className="border-b border-zinc-300 text-zinc-600">
            <th className="py-2 text-left">Código</th>
            <th className="py-2 text-left">Producto</th>
            <th className="py-2 text-left">Talle / Color</th>
            <th className="py-2 text-right">Cantidad pedida</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200/70 tabular-nums">
          {sortLineasDeterministico(pedido.lineas).flatMap((l) =>
            l.desglose
              .filter((d) => d.cantidad > 0)
              .map((d) => (
                <tr key={`${l.idLinea}-${d.codigo}`}>
                  <td className="py-2 font-semibold">{d.codigo}</td>
                  <td className="py-2">{l.nombreProducto}</td>
                  <td className="py-2">{d.etiqueta}</td>
                  <td className="py-2 text-right font-semibold">{d.cantidad}</td>
                </tr>
              ))
          )}
          <tr className="border-t-2 border-zinc-300 font-semibold">
            <td colSpan={3} className="py-2.5 text-right text-zinc-600">
              TOTAL UNIDADES
            </td>
            <td className="py-2.5 text-right tabular-nums">{totalUnidades}</td>
          </tr>
        </tbody>
      </table>
      <p className="mibi-print-end-block text-[10px] text-zinc-500 pt-2 border-t border-zinc-200">
        Mibi® · Ciudad de la Paz 2467, Belgrano, CABA · WhatsApp 11-5606-9384 · contacto@mibi.com.ar
      </p>
    </div>
  );

  const renderLogisticaSection = (): React.ReactNode => (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
          {esDeposito ? 'Armado y despacho' : 'Cliente y logística'}
        </span>
        <div className="flex items-center gap-2">
          {renderSaveBadge('cliente')}
          {renderSaveBadge('logistica')}
        </div>
      </div>

      <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] text-[12px]">
        {!esDeposito && (
          <div className="p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label
                htmlFor={`drawer-cliente-${pedido.id}`}
                className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1"
              >
                Cliente / Comercio
              </label>
              <input
                id={`drawer-cliente-${pedido.id}`}
                type="text"
                maxLength={200}
                value={draft.cliente}
                onChange={(e) => setDraft((prev) => ({ ...prev, cliente: e.target.value }))}
                onBlur={commitCliente}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="erp-input w-full px-3 h-9 text-[12.5px]"
              />
            </div>
            <div>
              <label
                htmlFor={`drawer-whatsapp-${pedido.id}`}
                className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1"
              >
                WhatsApp
              </label>
              <input
                id={`drawer-whatsapp-${pedido.id}`}
                type="text"
                maxLength={80}
                value={draft.whatsapp}
                onChange={(e) => setDraft((prev) => ({ ...prev, whatsapp: e.target.value }))}
                onBlur={commitWhatsapp}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                placeholder="11-5555-1234"
                className="erp-input erp-num w-full px-3 h-9 text-[12.5px]"
              />
            </div>
          </div>
        )}

        <div className="p-3.5 space-y-3">
          <div>
            <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1.5">
              Estado de armado
            </span>
            {pedido.faltantesVariante > 0 ? (
              <div className="px-3 py-2 rounded-[10px] bg-red-500/10 text-red-700 dark:text-red-300 font-medium text-[11.5px]">
                Falta talle o color — definilo en la pestaña Artículos para armar
              </div>
            ) : (
              <div className="space-y-2">
                <SegmentedControl<EstadoArmado>
                  value={pedido.estadoArmado === 'Falta talle o color' ? 'Por armar' : pedido.estadoArmado}
                  onChange={handleCambioArmado}
                  ariaLabel="Estado de armado"
                  size="sm"
                  fullWidth
                  options={[
                    { value: 'Por armar', label: 'Por armar' },
                    { value: 'En armado', label: 'En armado' },
                    { value: 'Listo', label: 'Listo' }
                  ]}
                />
                {confirmArmadoDestino && (
                  <div className="flex items-center justify-between gap-2 bg-amber-500/10 border border-amber-500/25 rounded-[10px] px-3 py-2 text-[11px]">
                    <span className="text-amber-800 dark:text-amber-200">
                      El pedido figura {pedido.estadoEnvio}. ¿Cambiar a {confirmArmadoDestino}?
                    </span>
                    <div className="flex gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => setConfirmArmadoDestino(null)}
                        className="erp-btn-secondary px-2.5 h-6 text-[11px]"
                      >
                        No
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          const d = confirmArmadoDestino;
                          setConfirmArmadoDestino(null);
                          void patchConEstado('logistica', { estadoArmado: d }, `Cambió armado a ${d}`);
                        }}
                        className="px-2.5 h-6 rounded-[8px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[11px] font-semibold"
                      >
                        Sí
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>

          <div>
            <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1.5">
              Estado de envío
            </span>
            <SegmentedControl<EstadoEnvio>
              value={pedido.estadoEnvio}
              onChange={handleCambioEnvio}
              ariaLabel="Estado de envío"
              size="sm"
              fullWidth
              options={[
                { value: 'Pendiente', label: 'Pendiente' },
                { value: 'Despachado', label: 'Despachado', disabled: pedido.faltantesVariante > 0 },
                { value: 'Entregado', label: 'Entregado', disabled: pedido.faltantesVariante > 0 }
              ]}
            />
          </div>
        </div>

        <div className="p-3.5 space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                Transporte
              </label>
              <input
                ref={transporteInputRef}
                type="text"
                list={datalistId}
                value={draft.transporte}
                onChange={(e) => setDraft((prev) => ({ ...prev, transporte: e.target.value }))}
                onBlur={() => {
                  const val = draft.transporte.trim();
                  if (val !== pedido.transporte) {
                    void patchConEstado('logistica', { transporte: val }, `Transporte: ${val || 'vacío'}`);
                  }
                }}
                placeholder="Andreani, Cruz del Sur..."
                className="erp-input w-full px-3 h-9 text-[12.5px]"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                  N.º seguimiento
                </label>
                {draft.nroSeguimiento.trim() && (
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(`guia-${pedido.id}`, draft.nroSeguimiento.trim(), 'Guía copiada.')
                    }
                    className="text-[10.5px] text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white inline-flex items-center gap-1"
                  >
                    {copiadoId === `guia-${pedido.id}` ? (
                      <Check className="w-3 h-3 text-emerald-600" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    {copiadoId === `guia-${pedido.id}` ? 'Copiada' : 'Copiar'}
                  </button>
                )}
              </div>
              <input
                type="text"
                value={draft.nroSeguimiento}
                onChange={(e) => setDraft((prev) => ({ ...prev, nroSeguimiento: e.target.value }))}
                onBlur={() => {
                  const val = draft.nroSeguimiento.trim();
                  if (val !== pedido.nroSeguimiento) {
                    void patchConEstado(
                      'logistica',
                      { nroSeguimiento: val },
                      `Guía de seguimiento: ${val || 'vacía'}`
                    );
                  }
                }}
                placeholder="Código / Guía"
                className="erp-input erp-num w-full px-3 h-9 text-[12.5px]"
              />
            </div>
          </div>

          {msgDespacho && (
            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
              {waUrlDespacho ? (
                <a
                  href={waUrlDespacho}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 h-7 rounded-[8px] text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  <Send className="w-3 h-3" />
                  Avisar despacho por WhatsApp
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onCopyText(`envio-${pedido.id}`, msgDespacho, 'Aviso de envío copiado.')}
                  className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-7 text-[11px] font-medium"
                >
                  <Send className="w-3 h-3" />
                  Copiar aviso despacho
                </button>
              )}
            </div>
          )}
        </div>

        <div className="p-3.5">
          <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
            Observaciones
          </label>
          <textarea
            rows={2}
            value={draft.observaciones}
            onChange={(e) => setDraft((prev) => ({ ...prev, observaciones: e.target.value }))}
            onBlur={() => {
              const val = draft.observaciones.trim();
              if (val !== pedido.observaciones) {
                void patchConEstado('logistica', { observaciones: val }, 'Actualizó observaciones');
              }
            }}
            placeholder="Notas internas de armado o entrega..."
            className="erp-input w-full px-3 py-2 text-[12.5px]"
          />
        </div>
      </div>
    </div>
  );

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex justify-end bg-black/30 dark:bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
      >
        <datalist id={datalistId}>
          {transportesSugeridos.map((t) => (
            <option key={t} value={t} />
          ))}
        </datalist>

        <aside
          role="dialog"
          aria-modal="true"
          aria-label={`Detalle del pedido #${pedido.numeroPedido}`}
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-[540px] bg-[#F5F5F7] dark:bg-[#09090B] h-full overflow-y-auto border-l border-black/[0.08] dark:border-white/[0.08] shadow-2xl flex flex-col"
        >
          {/* Cabecera fija Apple HIG + Barra uniforme + Tabs */}
          <div className="sticky top-0 z-20 bg-white/90 dark:bg-[#111114]/90 backdrop-blur-md border-b border-black/[0.06] dark:border-white/[0.08] px-5 pt-4 pb-3 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() =>
                      onCopyText(
                        `num-${pedido.id}`,
                        pedido.numeroPedido,
                        `Número #${pedido.numeroPedido} copiado.`
                      )
                    }
                    className="erp-num text-[16px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] hover:underline inline-flex items-center gap-1"
                  >
                    <span>Pedido #{pedido.numeroPedido}</span>
                    {copiadoId === `num-${pedido.id}` && (
                      <Check className="w-3.5 h-3.5 text-emerald-600" strokeWidth={2} />
                    )}
                  </button>
                  {pedido.faltantesVariante > 0 ? (
                    <StatusPill tone="red">Falta talle</StatusPill>
                  ) : (
                    <StatusPill tone={pedido.estadoArmado === 'Listo' ? 'green' : 'neutral'}>
                      {pedido.estadoArmado}
                    </StatusPill>
                  )}
                  {!esDeposito && pedido.origen === 'TIENDA_WEB' && (
                    <StatusPill tone="ink">Web</StatusPill>
                  )}
                  {esUrgenteDeposito && <StatusPill tone="red">Urgente</StatusPill>}
                </div>
                <p className="text-[12px] text-[#6E6E73] dark:text-[#A1A1AA] truncate mt-0.5">
                  {pedido.cliente} · {pedido.vendedor}
                </p>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="erp-btn-ghost p-1.5 shrink-0"
                aria-label="Cerrar panel"
              >
                <X className="w-4 h-4" strokeWidth={1.75} />
              </button>
            </div>

            {/* Toolbar uniforme */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                {completoParaDeposito && !mostrarHojaImprimible && (
                  <>
                    <button
                      type="button"
                      disabled={busyHoja}
                      onClick={() => onExportarHojaDeposito(pedido)}
                      className="erp-btn-secondary inline-flex items-center gap-1.5 px-2.5 h-7 text-[11.5px] font-medium disabled:opacity-40"
                    >
                      <Download className="w-3.5 h-3.5" strokeWidth={1.6} />
                      {busyHoja ? 'Descargando...' : 'Hoja (.xlsx)'}
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        document.body.classList.add('mibi-printing-hoja');
                        setMostrarHojaImprimible(true);
                        if (printTimerRef.current !== null) window.clearTimeout(printTimerRef.current);
                        printTimerRef.current = window.setTimeout(() => {
                          printTimerRef.current = null;
                          window.print();
                        }, 100);
                      }}
                      className="erp-btn-secondary inline-flex items-center gap-1.5 px-2.5 h-7 text-[11.5px] font-medium"
                    >
                      <Printer className="w-3.5 h-3.5" strokeWidth={1.6} />
                      Imprimir
                    </button>
                  </>
                )}

                {!mostrarHojaImprimible ? (
                  <button
                    type="button"
                    onClick={() => onAbrirGuiaExpreso(pedido)}
                    className="inline-flex items-center gap-1.5 px-2.5 h-7 rounded-[10px] text-[11.5px] font-medium bg-[#FCEBF2] text-[#1D1D1F] hover:bg-[#F7DCE8] dark:bg-[#F4B6CE]/15 dark:text-[#F4B6CE] dark:hover:bg-[#F4B6CE]/25 transition-colors"
                  >
                    <Truck className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Guía</span>
                    {guiaNumeroExistente && (
                      <span className="erp-num px-1.5 py-0.5 rounded bg-white/80 dark:bg-[#111114] text-[10px] font-semibold">
                        #{guiaNumeroExistente}
                      </span>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => setMostrarHojaImprimible(false)}
                    className="erp-btn-secondary px-3 h-7 text-[11.5px] font-medium"
                  >
                    Volver a gestión
                  </button>
                )}
              </div>

              {!esDeposito && !mostrarHojaImprimible && (
                <div ref={moreMenuRef} className="relative">
                  <button
                    type="button"
                    onClick={() => setMenuMasAbierto((prev) => !prev)}
                    aria-label="Más acciones"
                    className="erp-btn-secondary p-1.5"
                  >
                    <MoreHorizontal className="w-3.5 h-3.5" strokeWidth={1.6} />
                  </button>

                  {menuMasAbierto && (
                    <div className="erp-popover absolute right-0 mt-1.5 w-48 rounded-[14px] p-1.5 z-30 text-[12px]">
                      <button
                        type="button"
                        onClick={() => {
                          setMenuMasAbierto(false);
                          onDuplicarComoNuevo(pedido);
                        }}
                        className="erp-btn-ghost w-full text-left px-2.5 py-2 flex items-center gap-2 text-[#1D1D1F] dark:text-[#F5F5F7]"
                      >
                        <Copy className="w-3.5 h-3.5 text-[#6E6E73]" strokeWidth={1.6} />
                        <span>Duplicar pedido</span>
                      </button>

                      {esAdmin && (
                        <button
                          type="button"
                          onClick={() => {
                            setMenuMasAbierto(false);
                            setConfirmEliminar(true);
                          }}
                          className="w-full text-left px-2.5 py-2 rounded-[10px] flex items-center gap-2 text-red-600 dark:text-red-400 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                          <span>Eliminar pedido</span>
                        </button>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>

            {!mostrarHojaImprimible && (
              <SegmentedControl<DrawerTab>
                value={activeTab}
                onChange={setActiveTab}
                ariaLabel="Secciones del inspector"
                size="sm"
                fullWidth
                options={
                  esDeposito
                    ? [
                        { value: 'articulos', label: 'Artículos y Armado', count: totalUnidades },
                        { value: 'historial', label: 'Historial', count: pedido.historial.length }
                      ]
                    : [
                        { value: 'resumen', label: 'Resumen y Pagos' },
                        { value: 'articulos', label: 'Artículos', count: pedido.lineas.length },
                        { value: 'historial', label: 'Historial', count: pedido.historial.length }
                      ]
                }
              />
            )}
          </div>

          <div className="p-5 space-y-5 flex-1">
            {confirmEliminar && esAdmin && !mostrarHojaImprimible && (
              <div className="erp-surface rounded-[14px] border border-red-500/30 bg-red-500/[0.07] px-4 py-3 flex items-center justify-between gap-3 text-[12px]">
                <span className="text-red-700 dark:text-red-300 font-medium">
                  ¿Eliminar el pedido #{pedido.numeroPedido}?
                </span>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setConfirmEliminar(false)}
                    className="erp-btn-secondary px-3 h-7 text-[11.5px]"
                  >
                    Cancelar
                  </button>
                  <button
                    type="button"
                    disabled={busyEliminar}
                    onClick={() => onEliminarIndividual(pedido)}
                    className="px-3 h-7 rounded-[8px] bg-red-600 hover:bg-red-700 text-white text-[11.5px] font-semibold disabled:opacity-40"
                  >
                    {busyEliminar ? 'Eliminando...' : 'Confirmar'}
                  </button>
                </div>
              </div>
            )}

            {mostrarHojaImprimible ? (
              renderHojaDeposito(true)
            ) : activeTab === 'resumen' && !esDeposito ? (
              <div className="space-y-5">
                {pedido.incidenciaDeposito && (
                  <div className="rounded-[14px] border border-amber-500/25 bg-amber-500/[0.08] p-3.5 space-y-1.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
                        <AlertTriangle className="w-4 h-4 text-amber-600" strokeWidth={1.75} />
                        Aviso de Depósito {pedido.incidenciaPor ? `(${pedido.incidenciaPor})` : ''}
                      </span>
                      {esAdmin && (
                        <button
                          type="button"
                          disabled={pendingKeys.has(`resolverInc:${pedido.id}`)}
                          onClick={() => void onResolverIncidencia(pedido.id)}
                          className="erp-btn-secondary px-2.5 h-7 text-[11px] font-medium disabled:opacity-40"
                        >
                          Marcar resuelto
                        </button>
                      )}
                    </div>
                    <p className="text-amber-900/90 dark:text-amber-200/90">
                      {pedido.incidenciaDeposito}
                    </p>
                  </div>
                )}

                {pedido.faltantesVariante > 0 && (
                  <div className="rounded-[14px] border border-red-500/25 bg-red-500/[0.07] px-4 py-3 flex items-center justify-between gap-3 text-[12px]">
                    <span className="font-medium text-red-700 dark:text-red-300">
                      Falta definir talle o color ({pedido.faltantesVariante})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('articulos')}
                      className="px-3 h-7 rounded-[8px] bg-red-600 text-white text-[11.5px] font-semibold shrink-0"
                    >
                      Definir ahora
                    </button>
                  </div>
                )}

                {/* Línea compacta de derivación a Depósito */}
                {esAdmin && (
                  <div ref={derivacionSectionRef} className="erp-surface rounded-[14px] px-4 py-3 space-y-2.5 text-[12px]">
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0 flex items-center gap-2 flex-wrap">
                        <span className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                          Derivación:
                        </span>
                        {pedido.asignaciones.length === 0 ? (
                          <span className="text-[12px] text-[#6E6E73] dark:text-[#A1A1AA]">
                            Sin derivar a Depósito
                          </span>
                        ) : (
                          pedido.asignaciones.map((a) => (
                            <span
                              key={a.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] bg-black/[0.045] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7]"
                            >
                              <span className="font-medium">{a.usuarioNombre}</span>
                              {a.prioridad === 'URGENTE' && (
                                <span className="text-red-600 dark:text-red-400 font-semibold">
                                  · Urgente
                                </span>
                              )}
                              <span className="text-[#6E6E73] dark:text-[#A1A1AA]">
                                {a.requiereRelectura
                                  ? '· Actualizado'
                                  : a.vistoAt
                                    ? `· Visto ${formatHoraCorta(a.vistoAt)}`
                                    : '· Sin leer'}
                              </span>
                              <button
                                type="button"
                                disabled={pendingKeys.has(`retirar:${pedido.id}:${a.usuarioId}`)}
                                onClick={() => void onRetirarAsignacion(pedido.id, a.usuarioId)}
                                aria-label={`Retirar ${a.usuarioNombre}`}
                                className="text-[#8E8E93] hover:text-red-600"
                              >
                                <X className="w-3 h-3" strokeWidth={2} />
                              </button>
                            </span>
                          ))
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => {
                          setMostrarEnviar((prev) => !prev);
                          setRequiereConfirmSinPago(false);
                        }}
                        className="erp-btn-secondary px-2.5 h-7 text-[11.5px] font-medium shrink-0"
                      >
                        {mostrarEnviar ? 'Cerrar' : '+ Derivar'}
                      </button>
                    </div>

                    {mostrarEnviar && (
                      <div className="pt-2.5 border-t border-black/[0.06] dark:border-white/[0.08] space-y-2.5">
                        <div className="space-y-1">
                          <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                            Cuenta destino
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {[...cuentasDeposito, ...cuentasVentas].map((c) => {
                              const activo = cuentaDestinoId === c.id;
                              return (
                                <button
                                  key={c.id}
                                  type="button"
                                  onClick={() => {
                                    setCuentaDestinoId(c.id);
                                    setRequiereConfirmSinPago(false);
                                  }}
                                  className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                                    activo
                                      ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                      : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7]'
                                  }`}
                                >
                                  {c.nombre}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div>
                            <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                              Prioridad
                            </span>
                            <SegmentedControl<PrioridadAsignacion>
                              value={prioridadEnvio}
                              onChange={setPrioridadEnvio}
                              ariaLabel="Prioridad de derivación"
                              size="xs"
                              fullWidth
                              options={[
                                { value: 'NORMAL', label: 'Normal' },
                                { value: 'URGENTE', label: 'Urgente' }
                              ]}
                            />
                          </div>
                          <div>
                            <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                              Nota breve (opc.)
                            </label>
                            <input
                              type="text"
                              maxLength={300}
                              value={notaEnvio}
                              onChange={(e) => setNotaEnvio(e.target.value)}
                              placeholder="Sale hoy 15hs"
                              className="erp-input w-full px-2.5 h-8 text-[12px]"
                            />
                          </div>
                        </div>

                        {requiereConfirmSinPago ? (
                          <div className="rounded-[10px] border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                            <p className="text-[11px] text-amber-800 dark:text-amber-200 font-medium">
                              {(pedido.cheques ?? []).some((c) => c.estado === 'POR_RECIBIR')
                                ? 'Hay cheques declarados aún sin recibir. ¿Liberar igual a Depósito?'
                                : 'El pedido no tiene pago registrado. ¿Liberar igual a Depósito?'}
                            </p>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={() => setRequiereConfirmSinPago(false)}
                                className="erp-btn-secondary flex-1 h-7 text-[11.5px]"
                              >
                                Cancelar
                              </button>
                              <button
                                type="button"
                                disabled={enviandoCuenta}
                                onClick={() => void handleConfirmarEnvioCuenta(true)}
                                className="flex-1 h-7 rounded-[8px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[11.5px] font-semibold disabled:opacity-40"
                              >
                                Liberar igual
                              </button>
                            </div>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={enviandoCuenta || !cuentaDestinoId}
                            onClick={() => void handleConfirmarEnvioCuenta(false)}
                            className="w-full h-8 rounded-[10px] bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[12px] font-semibold disabled:opacity-40"
                          >
                            {enviandoCuenta ? 'Enviando...' : 'Confirmar envío'}
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Pagos y Libro Mayor */}
                <div ref={pagosSectionRef}>
                  <PagosLedgerPanel
                    pedido={pedido}
                    esAdmin={esAdmin}
                    busyActionKey={busyPaymentOrChequeKey}
                    onRegistrarPago={onRegistrarPago}
                    onAnularPago={onAnularPago}
                    onSubirComprobantePago={onSubirComprobantePago}
                    onConfirmarAcreditacionLegacy={onConfirmarAcreditacion}
                    onAgregarCheques={(cheques) => onAgregarCheques(pedido, cheques)}
                    onActualizarEstadoCheque={(chequeId, accion, motivo) =>
                      onActualizarEstadoCheque(pedido, chequeId, accion, motivo)
                    }
                    onAcreditarVencidos={() => onAcreditarChequesVencidos(pedido)}
                    onConfirmarTodosRecibidos={() => onConfirmarChequesRecibidos(pedido)}
                    onEditarCheque={(chequeId, campos) => onEditarCheque(pedido, chequeId, campos)}
                    onEliminarCheque={(chequeId) => onEliminarCheque(pedido, chequeId)}
                    chequesContainerRef={chequesSectionRef}
                  />
                </div>

                {renderLogisticaSection()}
              </div>
            ) : activeTab === 'articulos' ? (
              <div className="space-y-5">
                {esDeposito && (notasDeposito || esUrgenteDeposito || requiereRelectura) && (
                  <div
                    className={`rounded-[14px] border p-3.5 space-y-1 text-[12px] ${
                      esUrgenteDeposito
                        ? 'bg-red-500/[0.08] border-red-500/25 text-red-700 dark:text-red-300'
                        : 'bg-amber-500/[0.08] border-amber-500/25 text-amber-800 dark:text-amber-200'
                    }`}
                  >
                    <div className="font-semibold flex items-center justify-between gap-2">
                      <span>{esUrgenteDeposito ? 'Prioridad Urgente' : 'Instrucción de Administración'}</span>
                      {pedido.despachoPrevisto && (
                        <span className="erp-num text-[11px]">
                          Despacho: {formatShortDate(pedido.despachoPrevisto)}
                        </span>
                      )}
                    </div>
                    {notasDeposito && <p>{notasDeposito}</p>}
                    {requiereRelectura && (
                      <p className="text-[11px] font-medium">
                        Artículos actualizados por Administración. Verificá antes de embalar.
                      </p>
                    )}
                  </div>
                )}

                <PedidoDrawerArticulos
                  pedido={pedido}
                  esAdmin={esAdmin}
                  esDeposito={esDeposito}
                  catalogoCompleto={catalogoCompleto}
                  pendingKeys={pendingKeys}
                  copiadoId={copiadoId}
                  onResolverLinea={onResolverLinea}
                  onActualizarArticulos={onActualizarArticulos}
                  onActualizarDescuento={handleActualizarDescuento}
                  onCopyText={onCopyText}
                  onNotify={onNotify}
                />

                {esDeposito && renderLogisticaSection()}

                {esDeposito && (
                  <div>
                    {!mostrarIncidenciaForm ? (
                      <button
                        type="button"
                        onClick={() => setMostrarIncidenciaForm(true)}
                        className="inline-flex items-center gap-1.5 px-3 h-8 rounded-[10px] text-[12px] font-medium bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300"
                      >
                        <AlertTriangle className="w-3.5 h-3.5" strokeWidth={1.6} />
                        Reportar faltante / problema
                      </button>
                    ) : (
                      <div className="erp-surface rounded-[14px] p-3.5 space-y-2.5 text-[12px]">
                        <div className="flex flex-wrap gap-1.5">
                          {QUICK_INCIDENCIA_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              onClick={() =>
                                setIncidenciaTexto((prev) =>
                                  prev.trim() ? `${prev.trim()} · ${chip}` : chip
                                )
                              }
                              className="erp-btn-secondary px-2.5 h-7 text-[11px]"
                            >
                              + {chip}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={incidenciaTexto}
                          onChange={(e) => setIncidenciaTexto(e.target.value)}
                          placeholder="Detallá el problema para Administración..."
                          className="erp-input w-full px-3 py-2 text-[12px]"
                        />
                        <div className="flex justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => setMostrarIncidenciaForm(false)}
                            className="erp-btn-ghost px-3 h-7 text-[11.5px]"
                          >
                            Cancelar
                          </button>
                          <button
                            type="button"
                            disabled={enviandoIncidencia}
                            onClick={() => void handleEnviarIncidencia()}
                            className="px-3.5 h-7 rounded-[8px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[11.5px] font-semibold disabled:opacity-40"
                          >
                            {enviandoIncidencia ? 'Enviando...' : 'Enviar aviso'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
                {pedido.historial.length === 0 ? (
                  <div className="p-6 text-center text-[12px] text-[#8E8E93]">
                    Sin movimientos registrados aún.
                  </div>
                ) : (
                  pedido.historial.map((h, i) => (
                    <div key={i} className="px-4 py-3 flex items-start gap-2.5 text-[11.5px]">
                      <Clock className="w-3.5 h-3.5 text-[#8E8E93] mt-0.5 shrink-0" strokeWidth={1.6} />
                      <div className="min-w-0">
                        <div className="erp-num font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {h.fechaHora} · {h.usuario} ({h.rol})
                        </div>
                        <div className="text-[#6E6E73] dark:text-[#A1A1AA] mt-0.5">{h.accion}</div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}
          </div>
        </aside>
      </div>

      {mostrarHojaImprimible && typeof document !== 'undefined'
        ? createPortal(
            <div className="hidden print:block mibi-print-portal">{renderHojaDeposito(false)}</div>,
            document.body
          )
        : null}
    </>
  );
}
