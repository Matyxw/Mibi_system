'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Package,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Undo2,
  Upload,
  X
} from 'lucide-react';
import { logoutAction } from '@/app/actions/auth-actions';
import { listarProductosCustomAction } from '@/app/actions/catalogo-actions';
import { listarGuiasExpresoAction } from '@/app/actions/guias-expreso-actions';
import {
  acreditarChequesVencidosPedidoAction,
  actualizarArticulosPedidoAction,
  actualizarEstadoChequeAction,
  agregarChequesPedidoAction,
  anularPagoPedidoAction,
  batchPedidosAction,
  confirmarChequesRecibidosPedidoAction,
  crearPedidoAction,
  editarChequePedidoAction,
  eliminarChequePedidoAction,
  enviarPedidosACuentasAction,
  importarPlanillaAction,
  imputarPagoMultiPedidoAction,
  listarPedidosAction,
  marcarPedidoVistoAction,
  patchPedidoAction,
  registrarPagoPedidoAction,
  reiniciarSistemaAction,
  reportarIncidenciaDepositoAction,
  resolverIncidenciaAction,
  restorePedidosAction,
  retirarAsignacionAction,
  softDeletePedidosAction
} from '@/app/actions/pedidos-actions';
import { listarCuentasAsignablesAction } from '@/app/actions/usuarios-actions';
import { CATALOGO_EXTENDIDO_MIBI, MIBI_BRAND } from '@/lib/catalogo-mibi';
import type {
  EnviarCuentasResult,
  ImputacionMultiPedidoInput,
  ImputacionMultiPedidoResult,
  SyncStatusResult
} from '@/lib/dal/pedidos';
import { aplicarResolucionLinea } from '@/lib/excel-parser';
import {
  addDaysISO,
  calcularResumenFinanciero,
  esDespachoAtrasado,
  formatARS,
  formatShortDate,
  getTodayISO,
  round2
} from '@/lib/finanzas';
import {
  isDepositoRole,
  type AdvertenciaExcel,
  type BatchPanelActivo,
  type ChequeInput,
  type ClienteConocido,
  type ControlImportacionBorrador,
  type DrawerFocusTarget,
  type FiltroPedidos,
  type LineaPedido,
  type MedioPago,
  type PagoPedidoInput,
  type Pedido,
  type PrioridadAsignacion,
  type ProductoCatalogo,
  type ProductoCustomRecord,
  type ResumenAjusteArticulos,
  type ResumenFinanciero,
  type SessionUser,
  type ToastState,
  type ToneStatus,
  type UsuarioEquipo,
  type VistaActiva
} from '@/lib/types';
import { CatalogoModal } from './catalogo-modal';
import { ClientesModal } from './clientes-modal';
import { CobroRapidoModal } from './cobro-rapido-modal';
import { EquipoModal } from './equipo-modal';
import { ErpKpiStrip } from './erp-kpi-strip';
import { ErpShortcutsModal } from './erp-shortcuts-modal';
import { ErpTopbar, type NavAreaActiva } from './erp-topbar';
import { FloatingBatchBar } from './floating-batch-bar';
import { GuiaExpresoModal } from './guia-expreso-modal';
import { crearFormInicial, NuevoPedidoView, type FormNuevoPedidoState } from './nuevo-pedido-view';
import { PedidoDrawer } from './pedido-drawer';
import { PedidosTable, type PedidoSortCol } from './pedidos-table';
import { TesoreriaModal } from './tesoreria/tesoreria-modal';
import { SegmentedControl } from './ui/segmented-control';

const LS_FILTERS_KEY = 'mibi_erp_filtros_v3';
const TRANSPORTES_BASE = ['Andreani', 'Cruz del Sur', 'Vía Cargo', 'OCA', 'Expreso'] as const;

type VistaOperativaAdmin = 'todos' | 'en_curso' | 'cobranzas' | 'entregados';
type VistaOperativaDeposito = 'todos' | 'por_armar' | 'en_armado' | 'listos';
type VistaOperativa = VistaOperativaAdmin | VistaOperativaDeposito;
type DerivacionFiltro = 'todos' | 'sin_enviar' | 'en_deposito' | 'con_aviso' | 'atrasados';

interface PendingUndoDelete {
  pedidos: Pedido[];
  timerId: number;
}

const copyTextSafe = (text: string): void => {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    void navigator.clipboard.writeText(text).catch(() => {});
    return;
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
    } catch {
      // Ignorar si está bloqueado
    }
    document.body.removeChild(ta);
  }
};

const descargarResponseBlob = async (res: Response, fallbackName: string): Promise<void> => {
  const blob = await res.blob();
  const disp = res.headers.get('Content-Disposition') ?? '';
  const match = disp.match(/filename="([^"]+)"/);
  const filename = match?.[1] ?? fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
};

interface ErpShellProps {
  session: SessionUser;
  initialPedidos: Pedido[];
  initialCatalogoCustom: ProductoCustomRecord[];
  initialCuentasAsignables: UsuarioEquipo[];
  isLocalDev: boolean;
}

export function ErpShell({
  session,
  initialPedidos,
  initialCatalogoCustom,
  initialCuentasAsignables,
  isLocalDev
}: ErpShellProps): React.JSX.Element {
  const esAdmin = session.rol === 'ADMIN';
  const esDeposito = isDepositoRole(session.rol);

  const [pedidos, setPedidos] = useState<Pedido[]>(initialPedidos);
  const [productosCustom, setProductosCustom] = useState<ProductoCustomRecord[]>(initialCatalogoCustom);
  const [cuentasAsignables, setCuentasAsignables] = useState<UsuarioEquipo[]>(initialCuentasAsignables);
  const [vista, setVista] = useState<VistaActiva>('pedidos');
  const [busqueda, setBusqueda] = useState<string>('');
  const [filtro, setFiltro] = useState<FiltroPedidos>('todos');
  const [drawerPedidoId, setDrawerPedidoId] = useState<string | null>(null);
  const [drawerFocusTarget, setDrawerFocusTarget] = useState<DrawerFocusTarget>(null);
  const [modalEquipoAbierto, setModalEquipoAbierto] = useState<boolean>(false);
  const [modalCatalogoAbierto, setModalCatalogoAbierto] = useState<boolean>(false);
  const [modalClientesAbierto, setModalClientesAbierto] = useState<boolean>(false);
  const [modalTesoreriaAbierto, setModalTesoreriaAbierto] = useState<boolean>(false);
  const [modalGuiaState, setModalGuiaState] = useState<{ open: boolean; pedido: Pedido | null }>({
    open: false,
    pedido: null
  });
  const [cobroRapidoPedidoId, setCobroRapidoPedidoId] = useState<string | null>(null);
  const [guiasNumeroByPedidoId, setGuiasNumeroByPedidoId] = useState<Map<string, string>>(
    () => new Map()
  );
  const [menuAbierto, setMenuAbierto] = useState<'planillas' | 'cuenta' | null>(null);
  const [vistaOperativa, setVistaOperativa] = useState<VistaOperativa>('todos');
  const [filtrosPopoverOpen, setFiltrosPopoverOpen] = useState<boolean>(false);
  const [vendedorFiltro, setVendedorFiltro] = useState<string>('');
  const [derivacionFiltro, setDerivacionFiltro] = useState<DerivacionFiltro>('todos');
  const [sortBy, setSortBy] = useState<PedidoSortCol | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [focusedRowId, setFocusedRowId] = useState<string | null>(null);
  const [shortcutsModalOpen, setShortcutsModalOpen] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [conflictoVersion, setConflictoVersion] = useState<boolean>(false);
  const [copiadoId, setCopiadoId] = useState<string | null>(null);
  const [guardandoPedido, setGuardandoPedido] = useState<boolean>(false);
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(() => new Set<string>());

  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set<string>());
  const [lastSelectedId, setLastSelectedId] = useState<string | null>(null);
  const [batchPanel, setBatchPanel] = useState<BatchPanelActivo>(null);
  const [pendingUndoDelete, setPendingUndoDelete] = useState<PendingUndoDelete | null>(null);

  const [form, setForm] = useState<FormNuevoPedidoState>(() => crearFormInicial());
  const [lineasBorrador, setLineasBorrador] = useState<LineaPedido[]>([]);
  const [cantidadesManuales, setCantidadesManuales] = useState<Record<string, number>>({});
  const [advertenciasExcel, setAdvertenciasExcel] = useState<AdvertenciaExcel[]>([]);
  const [nombreArchivoCargado, setNombreArchivoCargado] = useState<string>('');
  const [controlImportacion, setControlImportacion] = useState<ControlImportacionBorrador | null>(null);

  const toastTimerRef = useRef<number | null>(null);
  const copiadoTimerRef = useRef<number | null>(null);
  const undoDeleteTimerRef = useRef<number | null>(null);
  const pendingKeysRef = useRef<Set<string>>(new Set());
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const fileInputGeneralRef = useRef<HTMLInputElement | null>(null);
  const headerMenusRef = useRef<HTMLDivElement | null>(null);
  const filtersPopoverRef = useRef<HTMLDivElement | null>(null);
  const lastSyncRef = useRef<{ fingerprint: string }>({
    fingerprint: `${initialPedidos.length}:init:${initialPedidos.reduce((acc, p) => Math.max(acc, p.updatedAt), 0)}`
  });

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
      if (copiadoTimerRef.current !== null) {
        window.clearTimeout(copiadoTimerRef.current);
        copiadoTimerRef.current = null;
      }
      if (undoDeleteTimerRef.current !== null) {
        window.clearTimeout(undoDeleteTimerRef.current);
        undoDeleteTimerRef.current = null;
      }
    };
  }, []);

  const withLock = useCallback(async <T,>(key: string, fn: () => Promise<T>): Promise<T | undefined> => {
    if (pendingKeysRef.current.has(key)) return undefined;
    pendingKeysRef.current.add(key);
    setPendingKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    try {
      return await fn();
    } finally {
      pendingKeysRef.current.delete(key);
      setPendingKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  }, []);

  const catalogoCompleto = useMemo<ProductoCatalogo[]>(() => {
    const customMapped: ProductoCatalogo[] = productosCustom
      .filter((c) => c.activo)
      .map((c) => ({
        idGrupo: c.idGrupo,
        nombre: c.nombre,
        rubro: c.rubro,
        precioNeto: c.precioNeto,
        variantes: c.variantes,
        esCustom: true,
        activo: c.activo,
        customId: c.id
      }));
    return [...CATALOGO_EXTENDIDO_MIBI, ...customMapped];
  }, [productosCustom]);

  const transportesConocidos = useMemo<string[]>(() => {
    const set = new Set<string>(TRANSPORTES_BASE);
    for (const p of pedidos) {
      const t = p.transporte.trim();
      if (t) set.add(t);
    }
    return Array.from(set);
  }, [pedidos]);

  const clientesConocidos = useMemo<ClienteConocido[]>(() => {
    const seen = new Map<string, ClienteConocido>();
    for (const p of pedidos) {
      const key = p.cliente.trim().toLowerCase();
      if (!key) continue;
      if (!seen.has(key)) {
        seen.set(key, {
          cliente: p.cliente.trim(),
          vendedor: p.vendedor,
          whatsapp: p.whatsapp.trim()
        });
      }
    }
    return Array.from(seen.values());
  }, [pedidos]);

  const notify = useCallback((texto: string, tone: ToneStatus = 'neutral'): void => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToast({ texto, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null);
      toastTimerRef.current = null;
    }, 3400);
  }, []);

  const handleCopyText = useCallback(
    (key: string, text: string, msgOk: string): void => {
      copyTextSafe(text);
      setCopiadoId(key);
      notify(msgOk, 'green');
      if (copiadoTimerRef.current !== null) {
        window.clearTimeout(copiadoTimerRef.current);
      }
      copiadoTimerRef.current = window.setTimeout(() => {
        setCopiadoId((curr) => (curr === key ? null : curr));
        copiadoTimerRef.current = null;
      }, 2200);
    },
    [notify]
  );

  // Cargar filtros persistidos en navegador
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(LS_FILTERS_KEY);
      if (!raw) return;
      const obj = JSON.parse(raw) as Record<string, unknown>;
      if (typeof obj['busqueda'] === 'string') setBusqueda(obj['busqueda']);
      const f = obj['filtro'];
      const validosDeposito = new Set([
        'todos',
        'urgentes',
        'por_armar',
        'en_armado',
        'listos',
        'despachados'
      ]);
      const validosAdminVentas = new Set([
        'todos',
        'pendientes_armado',
        'pagados',
        'falta_talle',
        'cheques',
        'falta_pago',
        'listos',
        'sin_enviar_deposito',
        'con_aviso_deposito'
      ]);
      if (typeof f === 'string' && (esDeposito ? validosDeposito.has(f) : validosAdminVentas.has(f))) {
        setFiltro(f as FiltroPedidos);
      }
    } catch {
      // Ignorar
    }
  }, [esDeposito]);

  useEffect(() => {
    try {
      window.localStorage.setItem(LS_FILTERS_KEY, JSON.stringify({ busqueda, filtro }));
    } catch {
      // Ignorar
    }
  }, [busqueda, filtro]);

  // Cerrar menús de cabecera y popover de filtros al hacer clic afuera
  useEffect(() => {
    if (!menuAbierto && !filtrosPopoverOpen) return;
    const onMouseDown = (e: MouseEvent): void => {
      const node = e.target as Node;
      if (menuAbierto && headerMenusRef.current && !headerMenusRef.current.contains(node)) {
        setMenuAbierto(null);
      }
      if (filtrosPopoverOpen && filtersPopoverRef.current && !filtersPopoverRef.current.contains(node)) {
        setFiltrosPopoverOpen(false);
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, [menuAbierto, filtrosPopoverOpen]);

  const refrescarCatalogoDesdeServidor = useCallback(async (): Promise<void> => {
    const res = await listarProductosCustomAction(false);
    if (res.ok && res.data) {
      setProductosCustom(res.data);
    }
  }, []);

  const refrescarCuentasDesdeServidor = useCallback(async (): Promise<void> => {
    if (!esAdmin) return;
    const res = await listarCuentasAsignablesAction();
    if (res.ok && res.data) {
      setCuentasAsignables(res.data);
    }
  }, [esAdmin]);

  const refrescarPedidosDesdeServidor = useCallback(async (): Promise<void> => {
    const res = await listarPedidosAction();
    if (res.ok && res.data) {
      setPedidos(res.data);
      setConflictoVersion(false);
    }
  }, []);

  const refrescarGuiasResumen = useCallback(async (): Promise<void> => {
    try {
      const res = await listarGuiasExpresoAction({ incluirAnuladas: false });
      if (res.ok && res.data) {
        const nextMap = new Map<string, string>();
        for (const g of res.data) {
          if (g.pedidoId && !nextMap.has(g.pedidoId)) {
            nextMap.set(g.pedidoId, g.numeroGuia);
          }
        }
        setGuiasNumeroByPedidoId(nextMap);
      }
    } catch {
      // No bloquear ERP si falla carga auxiliar de badges de guía
    }
  }, []);

  useEffect(() => {
    void refrescarGuiasResumen();
  }, [refrescarGuiasResumen]);

  useEffect(() => {
    let active = true;
    const pollSync = async (): Promise<void> => {
      if (!active || document.visibilityState !== 'visible') return;
      try {
        const res = await fetch('/api/sync', { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as SyncStatusResult;
        if (data.fingerprint !== lastSyncRef.current.fingerprint) {
          lastSyncRef.current.fingerprint = data.fingerprint;
          await Promise.all([
            refrescarPedidosDesdeServidor(),
            refrescarCatalogoDesdeServidor(),
            refrescarGuiasResumen()
          ]);
        }
      } catch {
        // Reintento en el siguiente ciclo
      }
    };

    const intervalId = window.setInterval(() => {
      void pollSync();
    }, 10000);

    const onVisibilityChange = (): void => {
      if (document.visibilityState === 'visible') {
        void pollSync();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [refrescarPedidosDesdeServidor, refrescarCatalogoDesdeServidor, refrescarGuiasResumen]);

  // Limpiar selección de IDs inexistentes
  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const existentes = new Set(pedidos.map((p) => p.id));
      let cambio = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (existentes.has(id)) next.add(id);
        else cambio = true;
      });
      return cambio ? next : prev;
    });
  }, [pedidos]);

  useEffect(() => {
    if (selectedIds.size === 0) {
      setBatchPanel(null);
    }
  }, [selectedIds.size]);

  const hayBorradorSinGuardar =
    lineasBorrador.length > 0 || form.cliente.trim().length > 0 || form.observaciones.trim().length > 0;

  // Protección anti-pérdida de borrador al cerrar/recargar pestaña
  useEffect(() => {
    if (!hayBorradorSinGuardar) return;
    const onBeforeUnload = (e: BeforeUnloadEvent): void => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [hayBorradorSinGuardar]);

  // Atajos de teclado globales (/, Cmd/Ctrl+K, J/K, Enter, C, G, N, 1-4, ?, Escape)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent): void => {
      const target = e.target as HTMLElement | null;
      const isEditing = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
      );

      if (e.key === 'Escape') {
        if (shortcutsModalOpen) {
          setShortcutsModalOpen(false);
          return;
        }
        if (cobroRapidoPedidoId) {
          setCobroRapidoPedidoId(null);
          return;
        }
        if (modalGuiaState.open) {
          setModalGuiaState({ open: false, pedido: null });
          return;
        }
        if (modalClientesAbierto) {
          setModalClientesAbierto(false);
          return;
        }
        if (modalTesoreriaAbierto) {
          setModalTesoreriaAbierto(false);
          return;
        }
        if (modalCatalogoAbierto) {
          setModalCatalogoAbierto(false);
          return;
        }
        if (modalEquipoAbierto) {
          setModalEquipoAbierto(false);
          return;
        }
        if (filtrosPopoverOpen) {
          setFiltrosPopoverOpen(false);
          return;
        }
        if (menuAbierto) {
          setMenuAbierto(null);
          return;
        }
        if (drawerPedidoId) {
          setDrawerPedidoId(null);
          return;
        }
        if (batchPanel) {
          setBatchPanel(null);
          return;
        }
        if (selectedIds.size > 0) {
          setSelectedIds(new Set<string>());
          setLastSelectedId(null);
          return;
        }
        if (focusedRowId !== null) {
          setFocusedRowId(null);
          return;
        }
        return;
      }

      const modalActivo =
        shortcutsModalOpen ||
        Boolean(cobroRapidoPedidoId) ||
        modalGuiaState.open ||
        modalEquipoAbierto ||
        modalCatalogoAbierto ||
        modalClientesAbierto ||
        modalTesoreriaAbierto;

      if (!isEditing && e.key === '?' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        setShortcutsModalOpen((prev) => !prev);
        return;
      }

      if ((e.key.toLowerCase() === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !isEditing)) {
        e.preventDefault();
        if (vista !== 'pedidos') setVista('pedidos');
        window.setTimeout(() => {
          searchInputRef.current?.focus();
          searchInputRef.current?.select();
        }, 20);
        return;
      }

      if (
        !esDeposito &&
        !isEditing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'n' &&
        !modalActivo &&
        !drawerPedidoId
      ) {
        e.preventDefault();
        setVista('nuevo');
      }

      if (
        esAdmin &&
        !isEditing &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.altKey &&
        e.key.toLowerCase() === 't' &&
        !modalActivo &&
        !drawerPedidoId
      ) {
        e.preventDefault();
        setModalTesoreriaAbierto(true);
        return;
      }

      if (
        isEditing ||
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        vista !== 'pedidos' ||
        modalActivo ||
        Boolean(drawerPedidoId)
      ) {
        return;
      }

      if (e.key === '1' || e.key === '2' || e.key === '3' || e.key === '4') {
        e.preventDefault();
        const mapViews: ReadonlyArray<VistaOperativa> = esDeposito
          ? ['todos', 'por_armar', 'en_armado', 'listos']
          : ['todos', 'en_curso', 'cobranzas', 'entregados'];
        const targetView = mapViews[Number(e.key) - 1];
        if (targetView) setVistaOperativa(targetView);
        return;
      }

      const listaActual = pedidosFiltradosRef.current;
      if (e.key.toLowerCase() === 'j' || e.key === 'ArrowDown') {
        if (listaActual.length === 0) return;
        e.preventDefault();
        setFocusedRowId((prev) => {
          const idx = prev ? listaActual.findIndex((p) => p.id === prev) : -1;
          const next = listaActual[Math.min(listaActual.length - 1, idx + 1)];
          return next?.id ?? prev;
        });
        return;
      }

      if (e.key.toLowerCase() === 'k' || e.key === 'ArrowUp') {
        if (listaActual.length === 0) return;
        e.preventDefault();
        setFocusedRowId((prev) => {
          const idx = prev ? listaActual.findIndex((p) => p.id === prev) : listaActual.length;
          const next = listaActual[Math.max(0, idx - 1)];
          return next?.id ?? prev;
        });
        return;
      }

      if (e.key === 'Enter' && focusedRowId && !target?.closest('button,a,input')) {
        e.preventDefault();
        handleOpenDrawer(focusedRowId);
        return;
      }

      if (e.key.toLowerCase() === 'c' && esAdmin && focusedRowId) {
        e.preventDefault();
        setCobroRapidoPedidoId(focusedRowId);
        return;
      }

      if (e.key.toLowerCase() === 'g') {
        e.preventDefault();
        const targetPed = focusedRowId
          ? listaActual.find((p) => p.id === focusedRowId) ?? null
          : null;
        setModalGuiaState({ open: true, pedido: targetPed });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    vista,
    esAdmin,
    esDeposito,
    shortcutsModalOpen,
    filtrosPopoverOpen,
    menuAbierto,
    cobroRapidoPedidoId,
    modalGuiaState.open,
    modalEquipoAbierto,
    modalCatalogoAbierto,
    modalClientesAbierto,
    modalTesoreriaAbierto,
    drawerPedidoId,
    batchPanel,
    selectedIds.size,
    focusedRowId
  ]);

  const resumenFinanciero = useMemo<ResumenFinanciero>(
    () => calcularResumenFinanciero(pedidos),
    [pedidos]
  );

  const resumenDeposito = useMemo(() => {
    let porArmar = 0;
    let urgentes = 0;
    let enArmado = 0;
    let listosDespachar = 0;
    for (const p of pedidos) {
      if (p.estadoArmado === 'Por armar') porArmar += 1;
      if (p.estadoArmado === 'En armado') enArmado += 1;
      if (p.estadoArmado === 'Listo' && p.estadoEnvio === 'Pendiente') listosDespachar += 1;
      const esUrg = p.asignaciones.some((a) => a.prioridad === 'URGENTE');
      if (esUrg && p.estadoEnvio === 'Pendiente') urgentes += 1;
    }
    return { porArmar, urgentes, enArmado, listosDespachar };
  }, [pedidos]);

  const tieneChequesEnCartera = (p: Pedido): boolean => {
    if (Array.isArray(p.cheques) && p.cheques.length > 0) {
      return p.cheques.some((c) => c.estado === 'PENDIENTE' || c.estado === 'RECHAZADO');
    }
    return p.medioPago === 'Cheque' && !p.chequeAcreditado;
  };

  const tieneChequesPorRecibir = (p: Pedido): boolean =>
    Array.isArray(p.cheques) && p.cheques.some((c) => c.estado === 'POR_RECIBIR');

  const conteosFiltro = useMemo(() => {
    const sinEnviarDeposito = pedidos.filter(
      (p) =>
        p.faltantesVariante === 0 &&
        p.lineas.length > 0 &&
        !p.asignaciones.some((a) => isDepositoRole(a.usuarioRol))
    ).length;
    const conAvisoDeposito = pedidos.filter((p) => Boolean(p.incidenciaDeposito)).length;

    return {
      todos: pedidos.length,
      pendientes_armado: pedidos.filter(
        (p) =>
          p.estadoArmado === 'Por armar' ||
          p.estadoArmado === 'En armado' ||
          p.estadoArmado === 'Falta talle o color'
      ).length,
      pagados: pedidos.filter((p) => p.estadoPago === 'Pagado').length,
      falta_talle: pedidos.filter((p) => p.faltantesVariante > 0).length,
      cheques: pedidos.filter(tieneChequesEnCartera).length,
      cheques_por_recibir: pedidos.filter(tieneChequesPorRecibir).length,
      falta_pago: pedidos.filter((p) => p.estadoPago === 'Falta pago').length,
      listos: pedidos.filter((p) => p.estadoArmado === 'Listo').length,
      sin_enviar_deposito: sinEnviarDeposito,
      con_aviso_deposito: conAvisoDeposito,
      urgentes: pedidos.filter((p) => p.asignaciones.some((a) => a.prioridad === 'URGENTE')).length,
      por_armar: pedidos.filter((p) => p.estadoArmado === 'Por armar').length,
      en_armado: pedidos.filter((p) => p.estadoArmado === 'En armado').length,
      despachados: pedidos.filter((p) => p.estadoEnvio === 'Despachado' || p.estadoEnvio === 'Entregado').length
    };
  }, [pedidos]);

  const vendedoresDisponibles = useMemo<string[]>(() => {
    const set = new Set<string>();
    for (const p of pedidos) {
      const v = p.vendedor.trim();
      if (v) set.add(v);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'es'));
  }, [pedidos]);

  const vistaOperativaCounts = useMemo(() => {
    if (esDeposito) {
      return {
        todos: pedidos.length,
        por_armar: pedidos.filter((p) => p.estadoArmado === 'Por armar').length,
        en_armado: pedidos.filter((p) => p.estadoArmado === 'En armado').length,
        listos: pedidos.filter((p) => p.estadoArmado === 'Listo').length
      };
    }
    return {
      todos: pedidos.length,
      en_curso: pedidos.filter((p) => p.estadoArmado !== 'Listo' || p.estadoEnvio === 'Pendiente').length,
      cobranzas: pedidos.filter(
        (p) => p.saldoPendiente > 0.01 || tieneChequesEnCartera(p) || tieneChequesPorRecibir(p)
      ).length,
      entregados: pedidos.filter((p) => p.estadoEnvio === 'Entregado' || p.estadoEnvio === 'Despachado').length
    };
  }, [pedidos, esDeposito]);

  const pedidosFiltrados = useMemo<Pedido[]>(() => {
    const q = busqueda.trim().toLowerCase();
    const filtrados = pedidos.filter((p) => {
      if (vistaOperativa !== 'todos') {
        if (esDeposito) {
          if (vistaOperativa === 'por_armar' && p.estadoArmado !== 'Por armar') return false;
          if (vistaOperativa === 'en_armado' && p.estadoArmado !== 'En armado') return false;
          if (vistaOperativa === 'listos' && p.estadoArmado !== 'Listo') return false;
        } else {
          if (vistaOperativa === 'en_curso' && p.estadoArmado === 'Listo' && p.estadoEnvio !== 'Pendiente') {
            return false;
          }
          if (
            vistaOperativa === 'cobranzas' &&
            p.saldoPendiente <= 0.01 &&
            !tieneChequesEnCartera(p) &&
            !tieneChequesPorRecibir(p)
          ) {
            return false;
          }
          if (vistaOperativa === 'entregados' && p.estadoEnvio !== 'Entregado' && p.estadoEnvio !== 'Despachado') {
            return false;
          }
        }
      }

      if (
        filtro === 'pendientes_armado' &&
        p.estadoArmado !== 'Por armar' &&
        p.estadoArmado !== 'En armado' &&
        p.estadoArmado !== 'Falta talle o color'
      ) {
        return false;
      }
      if (filtro === 'pagados' && p.estadoPago !== 'Pagado') return false;
      if (filtro === 'falta_talle' && p.faltantesVariante === 0) return false;
      if (filtro === 'cheques' && !tieneChequesEnCartera(p)) return false;
      if (filtro === 'cheques_por_recibir' && !tieneChequesPorRecibir(p)) return false;
      if (filtro === 'falta_pago' && p.estadoPago !== 'Falta pago') return false;
      if (filtro === 'listos' && p.estadoArmado !== 'Listo') return false;
      if (
        filtro === 'sin_enviar_deposito' &&
        (p.faltantesVariante > 0 ||
          p.lineas.length === 0 ||
          p.asignaciones.some((a) => isDepositoRole(a.usuarioRol)))
      ) {
        return false;
      }
      if (filtro === 'con_aviso_deposito' && !p.incidenciaDeposito) return false;
      if (filtro === 'urgentes' && !p.asignaciones.some((a) => a.prioridad === 'URGENTE')) return false;
      if (filtro === 'por_armar' && p.estadoArmado !== 'Por armar') return false;
      if (filtro === 'en_armado' && p.estadoArmado !== 'En armado') return false;
      if (filtro === 'despachados' && p.estadoEnvio !== 'Despachado' && p.estadoEnvio !== 'Entregado') {
        return false;
      }

      if (!esDeposito && vendedorFiltro && p.vendedor.trim() !== vendedorFiltro) return false;
      if (!esDeposito && derivacionFiltro !== 'todos') {
        const tieneDep = p.asignaciones.some((a) => isDepositoRole(a.usuarioRol));
        if (derivacionFiltro === 'sin_enviar' && (p.faltantesVariante > 0 || p.lineas.length === 0 || tieneDep)) {
          return false;
        }
        if (derivacionFiltro === 'en_deposito' && !tieneDep) return false;
        if (derivacionFiltro === 'con_aviso' && !p.incidenciaDeposito) return false;
        if (derivacionFiltro === 'atrasados' && !esDespachoAtrasado(p)) return false;
      }

      if (!q) return true;
      return (
        p.cliente.toLowerCase().includes(q) ||
        p.vendedor.toLowerCase().includes(q) ||
        p.numeroPedido.toLowerCase().includes(q) ||
        p.detalleResumen.toLowerCase().includes(q) ||
        p.transporte.toLowerCase().includes(q) ||
        p.nroSeguimiento.toLowerCase().includes(q)
      );
    });

    if (sortBy !== null) {
      const dir = sortDir === 'asc' ? 1 : -1;
      return [...filtrados].sort((a, b) => {
        if (sortBy === 'numero') {
          const na = parseInt(a.numeroPedido.replace(/\D/g, ''), 10) || 0;
          const nb = parseInt(b.numeroPedido.replace(/\D/g, ''), 10) || 0;
          return (na - nb) * dir || b.createdAt - a.createdAt;
        }
        if (sortBy === 'cliente') {
          return a.cliente.localeCompare(b.cliente, 'es') * dir || b.createdAt - a.createdAt;
        }
        if (sortBy === 'total') {
          return (a.totalFacturado - b.totalFacturado) * dir || b.createdAt - a.createdAt;
        }
        if (sortBy === 'pago') {
          return (a.saldoPendiente - b.saldoPendiente) * dir || a.estadoPago.localeCompare(b.estadoPago) * dir;
        }
        return (
          a.estadoArmado.localeCompare(b.estadoArmado, 'es') * dir ||
          a.estadoEnvio.localeCompare(b.estadoEnvio, 'es') * dir
        );
      });
    }

    if (esDeposito) {
      return [...filtrados].sort((a, b) => {
        const aUrg = a.asignaciones.some((x) => x.prioridad === 'URGENTE') ? 1 : 0;
        const bUrg = b.asignaciones.some((x) => x.prioridad === 'URGENTE') ? 1 : 0;
        if (aUrg !== bUrg) return bUrg - aUrg;
        const aRel = a.asignaciones.some((x) => x.requiereRelectura) ? 1 : 0;
        const bRel = b.asignaciones.some((x) => x.requiereRelectura) ? 1 : 0;
        if (aRel !== bRel) return bRel - aRel;
        const aDesp = a.despachoPrevisto || '9999-12-31';
        const bDesp = b.despachoPrevisto || '9999-12-31';
        if (aDesp !== bDesp) return aDesp.localeCompare(bDesp);
        return b.createdAt - a.createdAt;
      });
    }

    return filtrados;
  }, [
    pedidos,
    busqueda,
    vistaOperativa,
    filtro,
    vendedorFiltro,
    derivacionFiltro,
    sortBy,
    sortDir,
    esDeposito
  ]);

  const pedidosFiltradosRef = useRef<Pedido[]>(pedidosFiltrados);
  pedidosFiltradosRef.current = pedidosFiltrados;

  const pedidosSeleccionados = useMemo<Pedido[]>(
    () => pedidos.filter((p) => selectedIds.has(p.id)),
    [pedidos, selectedIds]
  );

  const totalSeleccionado = useMemo<number>(
    () => round2(pedidosSeleccionados.reduce((acc, p) => acc + p.totalFacturado, 0)),
    [pedidosSeleccionados]
  );

  const totalUnidadesSeleccionadas = useMemo<number>(
    () =>
      pedidosSeleccionados.reduce(
        (acc, p) => acc + p.lineas.reduce((s, l) => s + l.cantidadTotal, 0),
        0
      ),
    [pedidosSeleccionados]
  );

  const visiblesSeleccionadosCount = useMemo<number>(
    () => pedidosFiltrados.reduce((acc, p) => acc + (selectedIds.has(p.id) ? 1 : 0), 0),
    [pedidosFiltrados, selectedIds]
  );

  const todosVisiblesSeleccionados =
    pedidosFiltrados.length > 0 && visiblesSeleccionadosCount === pedidosFiltrados.length;
  const seleccionParcialVisible =
    visiblesSeleccionadosCount > 0 && visiblesSeleccionadosCount < pedidosFiltrados.length;

  const pedidoDrawer = useMemo<Pedido | null>(
    () => (drawerPedidoId ? (pedidos.find((p) => p.id === drawerPedidoId) ?? null) : null),
    [pedidos, drawerPedidoId]
  );

  const cobroRapidoPedido = useMemo<Pedido | null>(
    () => (cobroRapidoPedidoId ? (pedidos.find((p) => p.id === cobroRapidoPedidoId) ?? null) : null),
    [pedidos, cobroRapidoPedidoId]
  );

  const proximoNumeroPedido = useMemo<string>(() => {
    const maxNum = pedidos.reduce((acc, p) => {
      const n = parseInt(p.numeroPedido.replace(/\D/g, ''), 10);
      return Number.isFinite(n) && n > acc ? n : acc;
    }, 0);
    return String(maxNum + 1).padStart(4, '0');
  }, [pedidos]);

  const toggleKpiFiltro = (targetFiltro: FiltroPedidos): void => {
    setVistaOperativa('todos');
    setFiltro((prev) => (prev === targetFiltro ? 'todos' : targetFiltro));
  };

  const handleToggleSort = (col: PedidoSortCol): void => {
    if (sortBy === col) {
      if (sortDir === 'desc') setSortDir('asc');
      else setSortBy(null);
    } else {
      setSortBy(col);
      setSortDir(col === 'cliente' ? 'asc' : 'desc');
    }
  };

  const handleSelectNavArea = (area: NavAreaActiva): void => {
    if (area === 'pedidos') {
      setModalTesoreriaAbierto(false);
      setModalClientesAbierto(false);
      setModalCatalogoAbierto(false);
      setModalGuiaState({ open: false, pedido: null });
      setVista('pedidos');
      return;
    }
    if (area === 'tesoreria' && esAdmin) {
      setModalClientesAbierto(false);
      setModalCatalogoAbierto(false);
      setModalGuiaState({ open: false, pedido: null });
      setModalTesoreriaAbierto(true);
      return;
    }
    if (area === 'guias') {
      setModalTesoreriaAbierto(false);
      setModalClientesAbierto(false);
      setModalCatalogoAbierto(false);
      setModalGuiaState({ open: true, pedido: null });
      return;
    }
    if (area === 'catalogo' && !esDeposito) {
      setModalTesoreriaAbierto(false);
      setModalClientesAbierto(false);
      setModalGuiaState({ open: false, pedido: null });
      setModalCatalogoAbierto(true);
      return;
    }
    if (area === 'clientes' && esAdmin) {
      setModalTesoreriaAbierto(false);
      setModalCatalogoAbierto(false);
      setModalGuiaState({ open: false, pedido: null });
      setModalClientesAbierto(true);
    }
  };

  const activeNavArea: NavAreaActiva = modalTesoreriaAbierto
    ? 'tesoreria'
    : modalClientesAbierto
      ? 'clientes'
      : modalCatalogoAbierto
        ? 'catalogo'
        : modalGuiaState.open
          ? 'guias'
          : 'pedidos';

  const handleOpenDrawer = (id: string, focusTarget: DrawerFocusTarget = null): void => {
    setDrawerPedidoId(id);
    setDrawerFocusTarget(focusTarget);
    if (!esAdmin) {
      const target = pedidos.find((p) => p.id === id);
      const miAsig = target?.asignaciones.find((a) => a.usuarioId === session.userId);
      if (miAsig && (miAsig.vistoAt === null || miAsig.requiereRelectura)) {
        const now = Date.now();
        setPedidos((prev) =>
          prev.map((p) =>
            p.id === id
              ? {
                  ...p,
                  asignaciones: p.asignaciones.map((a) =>
                    a.usuarioId === session.userId
                      ? { ...a, vistoAt: now, requiereRelectura: false, updatedAt: now }
                      : a
                  )
                }
              : p
          )
        );
        void marcarPedidoVistoAction(id);
      }
    }
  };

  const handlePatchPedido = async (
    pedidoId: string,
    patch: Record<string, unknown>,
    motivo: string,
    expectedVersion?: number
  ): Promise<boolean> => {
    try {
      const res = await patchPedidoAction({ pedidoId, patch, motivo, expectedVersion });
      if (!res.ok || !res.data) {
        if (res.conflict) {
          setConflictoVersion(true);
        }
        notify(res.error ?? 'No se pudo actualizar el pedido.', 'red');
        return false;
      }
      const updated = res.data;
      setConflictoVersion(false);
      setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      return true;
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
      return false;
    }
  };

  const handleQuickArmado = async (pedido: Pedido, nuevoEstado: 'En armado' | 'Listo'): Promise<void> => {
    try {
      await withLock(`armado:${pedido.id}`, async () => {
        const ok = await handlePatchPedido(
          pedido.id,
          { estadoArmado: nuevoEstado },
          `Cambió armado a ${nuevoEstado}`,
          pedido.version
        );
        if (ok) {
          notify(`Pedido #${pedido.numeroPedido} → ${nuevoEstado}`, 'green');
        }
      });
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const ejecutarMutacionCheque = async (
    lockKey: string,
    fn: () => Promise<{ ok: boolean; data?: Pedido; error?: string; conflict?: boolean }>,
    msgExito: string,
    msgFallbackError: string
  ): Promise<boolean> => {
    try {
      const ok = await withLock(lockKey, async () => {
        const res = await fn();
        if (!res.ok || !res.data) {
          if (res.conflict) setConflictoVersion(true);
          notify(res.error ?? msgFallbackError, 'red');
          return false;
        }
        const updated = res.data;
        setConflictoVersion(false);
        setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        notify(msgExito, 'green');
        return true;
      });
      return ok === true;
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
      return false;
    }
  };

  const handleAgregarChequesPedido = async (
    pedido: Pedido,
    cheques: ChequeInput[]
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede cargar cheques.', 'amber');
      return false;
    }
    return ejecutarMutacionCheque(
      `cheques:add:${pedido.id}`,
      () =>
        agregarChequesPedidoAction({
          pedidoId: pedido.id,
          expectedVersion: pedido.version,
          cheques
        }),
      cheques.length === 1
        ? `Cheque agregado al pedido #${pedido.numeroPedido}.`
        : `${cheques.length} cheques agregados al pedido #${pedido.numeroPedido}.`,
      'No se pudieron cargar los cheques.'
    );
  };

  const handleImputarPagoMultiPedido = async (
    input: ImputacionMultiPedidoInput
  ): Promise<ImputacionMultiPedidoResult | null> => {
    if (!esAdmin) {
      notify('Solo Administración puede imputar cobros en lote.', 'amber');
      return null;
    }
    try {
      const outcome = await withLock('tesoreria:imputar', async () => {
        const res = await imputarPagoMultiPedidoAction(input);
        if (!res.ok || !res.data) {
          if (res.conflict) {
            setConflictoVersion(true);
            await refrescarPedidosDesdeServidor();
          }
          notify(res.error ?? 'No se pudo imputar el cobro en lote.', 'red');
          return null;
        }
        const resultData = res.data;
        const byId = new Map<string, Pedido>(
          resultData.pedidosActualizados.map((p) => [p.id, p])
        );
        setConflictoVersion(false);
        setPedidos((prev) => prev.map((p) => byId.get(p.id) ?? p));
        notify(
          `Imputación aplicada en ${resultData.cantidadPedidos} pedido(s): ${formatARS(resultData.totalImputado)}`,
          'green'
        );
        return resultData;
      });
      return outcome ?? null;
    } catch {
      notify('Error de conexión al imputar el cobro en lote.', 'red');
      return null;
    }
  };

  const handleActualizarEstadoCheque = async (
    pedido: Pedido,
    chequeId: string,
    accion: 'CONFIRMAR_RECIBIDO' | 'ACREDITAR' | 'REVERTIR_PENDIENTE' | 'RECHAZAR',
    motivoRechazo?: string
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede modificar el estado de un cheque.', 'amber');
      return false;
    }
    const label =
      accion === 'CONFIRMAR_RECIBIDO'
        ? `Cheque recibido y pasado a En cartera en #${pedido.numeroPedido}.`
        : accion === 'ACREDITAR'
          ? `Cheque acreditado en pedido #${pedido.numeroPedido}.`
          : accion === 'RECHAZAR'
            ? `Cheque marcado como rechazado en #${pedido.numeroPedido}.`
            : `Cheque vuelto a Pendiente en #${pedido.numeroPedido}.`;
    return ejecutarMutacionCheque(
      `cheques:estado:${pedido.id}`,
      () =>
        actualizarEstadoChequeAction({
          pedidoId: pedido.id,
          chequeId,
          expectedVersion: pedido.version,
          accion,
          ...(motivoRechazo ? { motivoRechazo } : {})
        }),
      label,
      'No se pudo actualizar el estado del cheque.'
    );
  };

  const handleConfirmarChequesRecibidosPedido = async (pedido: Pedido): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede confirmar recepción de cheques.', 'amber');
      return false;
    }
    return ejecutarMutacionCheque(
      `cheques:recibir:${pedido.id}`,
      () =>
        confirmarChequesRecibidosPedidoAction({
          pedidoId: pedido.id,
          expectedVersion: pedido.version
        }),
      `Cheques confirmados como recibidos y stock consolidado en #${pedido.numeroPedido}.`,
      'No se pudieron confirmar los cheques recibidos.'
    );
  };

  const handleAcreditarChequesVencidos = async (pedido: Pedido): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede acreditar cheques.', 'amber');
      return false;
    }
    return ejecutarMutacionCheque(
      `cheques:vencidos:${pedido.id}`,
      () =>
        acreditarChequesVencidosPedidoAction({
          pedidoId: pedido.id,
          expectedVersion: pedido.version
        }),
      `Cheque(s) al cobro acreditados en #${pedido.numeroPedido}.`,
      'No se pudieron acreditar los cheques al cobro.'
    );
  };

  const handleEditarCheque = async (
    pedido: Pedido,
    chequeId: string,
    campos: Partial<ChequeInput>
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede editar cheques.', 'amber');
      return false;
    }
    return ejecutarMutacionCheque(
      `cheques:edit:${pedido.id}`,
      () =>
        editarChequePedidoAction({
          pedidoId: pedido.id,
          chequeId,
          expectedVersion: pedido.version,
          campos
        }),
      `Cheque actualizado en #${pedido.numeroPedido}.`,
      'No se pudo editar el cheque.'
    );
  };

  const handleEliminarCheque = async (
    pedido: Pedido,
    chequeId: string
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede eliminar cheques.', 'amber');
      return false;
    }
    return ejecutarMutacionCheque(
      `cheques:del:${pedido.id}`,
      () =>
        eliminarChequePedidoAction({
          pedidoId: pedido.id,
          chequeId,
          expectedVersion: pedido.version
        }),
      `Cheque eliminado de #${pedido.numeroPedido}.`,
      'No se pudo eliminar el cheque.'
    );
  };

  const handleConfirmarAcreditacion = async (pedido: Pedido): Promise<void> => {
    if (!esAdmin) {
      notify('Solo Administración puede confirmar acreditación de cheques.', 'amber');
      return;
    }
    try {
      const hoy = getTodayISO();
      const tieneVencidoEnCartera =
        Array.isArray(pedido.cheques) &&
        pedido.cheques.some((c) => c.estado === 'PENDIENTE' && (!c.fechaAcreditacion || c.fechaAcreditacion <= hoy));
      if (tieneVencidoEnCartera) {
        await handleAcreditarChequesVencidos(pedido);
        return;
      }
      await withLock(`acreditar:${pedido.id}`, async () => {
        const nota = `Cheque acreditado el ${formatShortDate(hoy)}`;
        const ok = await handlePatchPedido(
          pedido.id,
          {
            medioPago: 'Transferencia / Efectivo',
            chequeAcreditado: true,
            montoAbonado: pedido.totalFacturado,
            montoCheque: 0,
            observaciones: [pedido.observaciones, nota].filter(Boolean).join(' · ')
          },
          `Confirmó plata acreditada (${formatARS(pedido.totalFacturado)}) → Pagado`,
          pedido.version
        );
        if (ok) {
          notify(`Pedido #${pedido.numeroPedido} pasado a Pagado.`, 'green');
        }
      });
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleSubirComprobantePago = async (
    pedidoId: string,
    pagoId: string,
    archivo: File
  ): Promise<boolean> => {
    try {
      const fd = new FormData();
      fd.append('archivo', archivo);
      const resp = await fetch(`/api/pagos/${encodeURIComponent(pagoId)}/comprobante`, {
        method: 'POST',
        body: fd
      });
      const body = (await resp.json().catch(() => null)) as
        | { ok?: boolean; error?: string; mimeType?: string; nombreArchivo?: string }
        | null;
      if (!resp.ok || !body?.ok) {
        notify(body?.error ?? 'No se pudo subir el comprobante del pago.', 'red');
        return false;
      }
      setPedidos((prev) =>
        prev.map((ped) => {
          if (ped.id !== pedidoId || !Array.isArray(ped.pagos)) return ped;
          return {
            ...ped,
            pagos: ped.pagos.map((pg) =>
              pg.id === pagoId
                ? {
                    ...pg,
                    tieneComprobante: true,
                    comprobanteMimeType: body.mimeType ?? pg.comprobanteMimeType,
                    comprobanteNombreArchivo: body.nombreArchivo ?? pg.comprobanteNombreArchivo
                  }
                : pg
            )
          };
        })
      );
      await refrescarPedidosDesdeServidor();
      notify('Comprobante adjuntado al cobro.', 'green');
      return true;
    } catch {
      notify('Error de conexión al subir comprobante.', 'red');
      return false;
    }
  };

  const handleRegistrarPagoPedido = async (
    pedido: Pedido,
    pago: PagoPedidoInput,
    archivo?: File | null
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede registrar cobros.', 'amber');
      return false;
    }
    const res = await withLock(`pago:reg:${pedido.id}`, async () => {
      try {
        const actionRes = await registrarPagoPedidoAction({
          pedidoId: pedido.id,
          expectedVersion: pedido.version,
          pago
        });
        if (!actionRes.ok || !actionRes.data) {
          if (actionRes.conflict) {
            setConflictoVersion(true);
            await refrescarPedidosDesdeServidor();
          }
          notify(actionRes.error ?? 'No se pudo registrar el cobro.', 'red');
          return false;
        }
        const updated = actionRes.data;
        setConflictoVersion(false);
        setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));

        if (archivo) {
          const nuevoPagoRow =
            (updated.pagos ?? []).find(
              (pg) => pago.clientRequestId && pg.clientRequestId === pago.clientRequestId
            ) ?? (updated.pagos ?? [])[0];
          if (nuevoPagoRow) {
            await handleSubirComprobantePago(updated.id, nuevoPagoRow.id, archivo);
          }
        }
        notify(`Cobro registrado en #${updated.numeroPedido} (${formatARS(pago.monto)}).`, 'green');
        return true;
      } catch {
        notify('Error de conexión al registrar el cobro.', 'red');
        return false;
      }
    });
    return Boolean(res);
  };

  const handleAnularPagoPedido = async (
    pedido: Pedido,
    pagoId: string,
    motivo: string
  ): Promise<boolean> => {
    if (!esAdmin) {
      notify('Solo Administración puede anular cobros.', 'amber');
      return false;
    }
    const res = await withLock(`pago:anul:${pagoId}`, async () => {
      try {
        const actionRes = await anularPagoPedidoAction({
          pedidoId: pedido.id,
          pagoId,
          expectedVersion: pedido.version,
          motivo
        });
        if (!actionRes.ok || !actionRes.data) {
          if (actionRes.conflict) {
            setConflictoVersion(true);
            await refrescarPedidosDesdeServidor();
          }
          notify(actionRes.error ?? 'No se pudo anular el cobro.', 'red');
          return false;
        }
        const updated = actionRes.data;
        setConflictoVersion(false);
        setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        notify(`Cobro anulado en #${updated.numeroPedido}.`, 'neutral');
        return true;
      } catch {
        notify('Error de conexión al anular el cobro.', 'red');
        return false;
      }
    });
    return Boolean(res);
  };

  const handleResolverEnDrawer = async (
    pedido: Pedido,
    idLinea: string,
    cantidades: number[]
  ): Promise<boolean> => {
    const lineaObj = pedido.lineas.find((l) => l.idLinea === idLinea);
    if (!lineaObj) return false;
    const resuelta = aplicarResolucionLinea(lineaObj, cantidades, catalogoCompleto);
    if (!resuelta) {
      notify(`La suma debe ser exactamente ${lineaObj.cantidadTotal} u.`, 'red');
      return false;
    }
    const nuevasLineas = pedido.lineas.map((l) => (l.idLinea === idLinea ? resuelta : l));
    const ok = await withLock(`talles:${pedido.id}:${idLinea}`, () =>
      handlePatchPedido(
        pedido.id,
        { lineas: nuevasLineas },
        `Definió talle/color en ${lineaObj.nombreProducto} (${cantidades.join(' / ')})`,
        pedido.version
      )
    );
    if (ok) {
      notify(`${lineaObj.nombreProducto} confirmado para depósito.`, 'green');
      return true;
    }
    return false;
  };

  const handleActualizarArticulos = async (params: {
    pedidoId: string;
    expectedVersion: number;
    lineas: LineaPedido[];
    resolverIncidencia?: boolean;
    confirmarSobreDespachado?: boolean;
  }): Promise<ResumenAjusteArticulos | null> => {
    const res = await withLock(`articulos:${params.pedidoId}`, async () => {
      const actionRes = await actualizarArticulosPedidoAction(params);
      if (!actionRes.ok || !actionRes.data) {
        if (actionRes.conflict) {
          setConflictoVersion(true);
        }
        notify(actionRes.error ?? 'No se pudieron actualizar los artículos del pedido.', 'red');
        return null;
      }
      const { pedido: updated, resumenAjuste } = actionRes.data;
      setConflictoVersion(false);
      setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      if (resumenAjuste.saldoAFavorGenerado > 0.005) {
        notify(
          `Pedido #${updated.numeroPedido} ajustado · Saldo a favor del cliente: ${formatARS(resumenAjuste.saldoAFavorGenerado)}.`,
          'amber'
        );
      } else {
        notify(`Artículos del pedido #${updated.numeroPedido} actualizados.`, 'green');
      }
      return resumenAjuste;
    });
    return res ?? null;
  };

  const handleEnviarACuentas = async (params: {
    pedidoIds: string[];
    usuarioIds: string[];
    prioridad: PrioridadAsignacion;
    notaEnvio: string;
    forzarSinPago?: boolean;
  }): Promise<EnviarCuentasResult> => {
    const res = await enviarPedidosACuentasAction(params);
    if (res.ok) {
      await refrescarPedidosDesdeServidor();
      if (params.pedidoIds.length > 1) {
        const omitidos = [...res.omitidosTalle, ...res.omitidosSinLineas];
        if (omitidos.length > 0) {
          notify(
            `Enviados ${res.enviados} pedido(s) · Omitidos por faltante: ${omitidos.join(', ')}`,
            'amber'
          );
        } else {
          notify(
            res.enviados === 1
              ? '1 pedido enviado a la cuenta seleccionada.'
              : `${res.enviados} pedidos enviados a la cuenta seleccionada.`,
            'green'
          );
        }
      }
    } else if (!res.requiereConfirmacionSinPago && params.pedidoIds.length > 1) {
      notify(res.error ?? 'No se pudieron enviar los pedidos.', 'red');
    }
    return res;
  };

  const handleRetirarAsignacion = async (pedidoId: string, usuarioId: string): Promise<void> => {
    try {
      await withLock(`retirar:${pedidoId}:${usuarioId}`, async () => {
        const res = await retirarAsignacionAction({ pedidoId, usuarioId });
        if (!res.ok) {
          notify(res.error ?? 'No se pudo retirar la asignación.', 'red');
          return;
        }
        await refrescarPedidosDesdeServidor();
        notify('Asignación retirada.', 'neutral');
      });
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleReportarIncidencia = async (pedidoId: string, mensaje: string): Promise<void> => {
    try {
      const res = await reportarIncidenciaDepositoAction({ pedidoId, mensaje });
      if (!res.ok || !res.data) {
        notify(res.error ?? 'No se pudo enviar el aviso.', 'red');
        return;
      }
      const updated = res.data;
      setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      notify('Aviso enviado a Administración.', 'amber');
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleResolverIncidencia = async (pedidoId: string): Promise<void> => {
    try {
      await withLock(`resolverInc:${pedidoId}`, async () => {
        const res = await resolverIncidenciaAction(pedidoId);
        if (!res.ok || !res.data) {
          notify(res.error ?? 'No se pudo marcar como resuelto.', 'red');
          return;
        }
        const updated = res.data;
        setPedidos((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
        notify('Aviso marcado como resuelto.', 'green');
      });
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleToggleSelectAllVisible = (): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (todosVisiblesSeleccionados) {
        for (const p of pedidosFiltrados) next.delete(p.id);
      } else {
        for (const p of pedidosFiltrados) next.add(p.id);
      }
      return next;
    });
  };

  const handleToggleSelectRow = (id: string, shiftKey: boolean): void => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (shiftKey && lastSelectedId) {
        const idxA = pedidosFiltrados.findIndex((p) => p.id === lastSelectedId);
        const idxB = pedidosFiltrados.findIndex((p) => p.id === id);
        if (idxA !== -1 && idxB !== -1) {
          const start = Math.min(idxA, idxB);
          const end = Math.max(idxA, idxB);
          const marcar = !prev.has(id);
          for (let i = start; i <= end; i++) {
            const row = pedidosFiltrados[i];
            if (row) {
              if (marcar) next.add(row.id);
              else next.delete(row.id);
            }
          }
          return next;
        }
      }
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setLastSelectedId(id);
  };

  const limpiarSeleccion = (): void => {
    setSelectedIds(new Set<string>());
    setLastSelectedId(null);
    setBatchPanel(null);
  };

  const handleBatchArmado = (destino: 'En armado' | 'Listo'): void => {
    const ids = pedidosSeleccionados.map((p) => p.id);
    setBatchPanel(null);
    void withLock('batch:armado', async () => {
      const res = await batchPedidosAction({ ids, action: { type: 'armado', estadoArmado: destino } });
      if (!res.ok || !res.data) {
        notify(res.error ?? 'Error al actualizar lote.', 'red');
        return;
      }
      await refrescarPedidosDesdeServidor();
      const { actualizados, omitidos } = res.data;
      if (omitidos.length > 0 && actualizados > 0) {
        notify(
          `${actualizados} pasados a Listo · ${omitidos.length} omitido(s) por falta de talle (${omitidos.join(', ')})`,
          'amber'
        );
      } else if (omitidos.length > 0 && actualizados === 0) {
        notify(`Ninguno pudo pasar a Listo: falta definir talle o color en ${omitidos.join(', ')}`, 'red');
      } else {
        notify(`${actualizados} ${actualizados === 1 ? 'pedido pasado' : 'pedidos pasados'} a ${destino}`, 'green');
      }
    });
  };

  const handleBatchEnvio = (destino: 'Despachado' | 'Entregado', transporte: string): void => {
    const ids = pedidosSeleccionados.map((p) => p.id);
    const transp = transporte.trim();
    setBatchPanel(null);
    void withLock('batch:envio', async () => {
      const res = await batchPedidosAction({
        ids,
        action: { type: 'envio', estadoEnvio: destino, ...(transp ? { transporte: transp } : {}) }
      });
      if (!res.ok || !res.data) {
        notify(res.error ?? 'Error al actualizar envíos.', 'red');
        return;
      }
      await refrescarPedidosDesdeServidor();
      const { actualizados, omitidos } = res.data;
      if (omitidos.length > 0) {
        notify(
          actualizados > 0
            ? `${actualizados} marcados como ${destino} · ${omitidos.length} omitido(s) por falta de talle`
            : `No se pudo despachar: falta talle en ${omitidos.join(', ')}`,
          actualizados > 0 ? 'amber' : 'red'
        );
      } else {
        notify(
          transp
            ? `${actualizados} ${actualizados === 1 ? 'pedido marcado' : 'pedidos marcados'} como ${destino} (${transp})`
            : `${actualizados} ${actualizados === 1 ? 'pedido marcado' : 'pedidos marcados'} como ${destino}`,
          'green'
        );
      }
    });
  };

  const handleBatchPago = (accion: 'Pagado' | 'Falta pago'): void => {
    if (!esAdmin) {
      notify('Solo Administración puede modificar pagos en lote.', 'amber');
      return;
    }
    const ids = pedidosSeleccionados.map((p) => p.id);
    setBatchPanel(null);
    void withLock('batch:pago', async () => {
      const res = await batchPedidosAction({ ids, action: { type: 'pago', estado: accion } });
      if (!res.ok || !res.data) {
        notify(res.error ?? 'Error al actualizar pagos.', 'red');
        return;
      }
      await refrescarPedidosDesdeServidor();
      notify(
        `${res.data.actualizados} ${res.data.actualizados === 1 ? 'pedido actualizado' : 'pedidos actualizados'} a ${accion}`,
        accion === 'Pagado' ? 'green' : 'neutral'
      );
    });
  };

  const handleBatchVendedor = (vendedor: string): void => {
    if (!esAdmin) {
      notify('Solo Administración puede reasignar vendedores en lote.', 'amber');
      return;
    }
    const ids = pedidosSeleccionados.map((p) => p.id);
    setBatchPanel(null);
    void withLock('batch:vendedor', async () => {
      const res = await batchPedidosAction({ ids, action: { type: 'vendedor', vendedor } });
      if (!res.ok || !res.data) {
        notify(res.error ?? 'Error al asignar vendedor.', 'red');
        return;
      }
      await refrescarPedidosDesdeServidor();
      notify(
        `${res.data.actualizados} ${res.data.actualizados === 1 ? 'pedido asignado' : 'pedidos asignados'} a ${vendedor}`,
        'green'
      );
    });
  };

  const handleEliminarIndividual = (pedido: Pedido): void => {
    if (!esAdmin) {
      notify('Solo Administración puede eliminar pedidos.', 'amber');
      return;
    }
    void withLock(`eliminar:${pedido.id}`, async () => {
      try {
        const res = await softDeletePedidosAction({ ids: [pedido.id] });
        if (!res.ok) {
          notify(res.error ?? 'No se pudo eliminar.', 'red');
          return;
        }
        if (drawerPedidoId === pedido.id) setDrawerPedidoId(null);
        await refrescarPedidosDesdeServidor();
        notify(`Pedido #${pedido.numeroPedido} eliminado.`, 'neutral');
      } catch {
        notify('Error de conexión. Intentá nuevamente.', 'red');
      }
    });
  };

  const handleConfirmarEliminarLote = (): void => {
    if (!esAdmin || pedidosSeleccionados.length === 0) return;
    if (pendingUndoDelete) {
      window.clearTimeout(pendingUndoDelete.timerId);
    }
    if (undoDeleteTimerRef.current !== null) {
      window.clearTimeout(undoDeleteTimerRef.current);
      undoDeleteTimerRef.current = null;
    }
    const aEliminar = [...pedidosSeleccionados];
    const ids = aEliminar.map((p) => p.id);
    limpiarSeleccion();

    void (async () => {
      try {
        const res = await softDeletePedidosAction({ ids });
        if (!res.ok) {
          notify(res.error ?? 'No se pudieron eliminar los pedidos.', 'red');
          return;
        }
        if (drawerPedidoId && ids.includes(drawerPedidoId)) setDrawerPedidoId(null);
        await refrescarPedidosDesdeServidor();

        const timerId = window.setTimeout(() => {
          setPendingUndoDelete((curr) => (curr && curr.timerId === timerId ? null : curr));
          if (undoDeleteTimerRef.current === timerId) {
            undoDeleteTimerRef.current = null;
          }
        }, 6000);
        undoDeleteTimerRef.current = timerId;
        setPendingUndoDelete({ pedidos: aEliminar, timerId });
      } catch {
        notify('Error de conexión. Intentá nuevamente.', 'red');
      }
    })();
  };

  const handleDeshacerEliminacion = (): void => {
    if (!pendingUndoDelete) return;
    window.clearTimeout(pendingUndoDelete.timerId);
    if (undoDeleteTimerRef.current === pendingUndoDelete.timerId) {
      undoDeleteTimerRef.current = null;
    }
    const ids = pendingUndoDelete.pedidos.map((p) => p.id);
    setPendingUndoDelete(null);

    void (async () => {
      try {
        const res = await restorePedidosAction({ ids });
        if (!res.ok) {
          notify(res.error ?? 'No se pudieron restaurar.', 'red');
          return;
        }
        await refrescarPedidosDesdeServidor();
        notify(
          `${ids.length} ${ids.length === 1 ? 'pedido restaurado' : 'pedidos restaurados'}.`,
          'green'
        );
      } catch {
        notify('Error de conexión. Intentá nuevamente.', 'red');
      }
    })();
  };

  const handleDuplicarComoNuevoPedido = (pedido: Pedido): void => {
    const hoy = getTodayISO();
    setForm({
      ...crearFormInicial(),
      cliente: pedido.cliente,
      vendedor: pedido.vendedor,
      whatsapp: pedido.whatsapp,
      fechaPedido: hoy,
      despachoPrevisto: addDaysISO(hoy, 5),
      pagoTipo: 'Sin pagar'
    });
    setLineasBorrador([]);
    setAdvertenciasExcel([]);
    setCantidadesManuales({});
    setNombreArchivoCargado('');
    setControlImportacion(null);
    setDrawerPedidoId(null);
    setVista('nuevo');
    notify(`Datos de ${pedido.cliente} copiados para un nuevo pedido.`, 'green');
  };

  const handleGuardarNuevoPedido = async (payload: {
    cliente: string;
    vendedor: string;
    whatsapp: string;
    fechaPedido: string;
    despachoPrevisto: string;
    observaciones: string;
    descuentoPorc: number;
    medioPago: MedioPago;
    montoAbonado: number;
    montoAbonadoDirecto?: number;
    montoCheque: number;
    fechaRecepcionCheque: string;
    fechaAcreditacionCheque: string;
    detalleCheque: string;
    cheques?: ChequeInput[];
    pagosIniciales?: PagoPedidoInput[];
    lineas: LineaPedido[];
  }): Promise<void> => {
    if (guardandoPedido) return;
    setGuardandoPedido(true);
    try {
      const res = await crearPedidoAction(payload);
      if (!res.ok || !res.data) {
        notify(res.error ?? 'No se pudo guardar el pedido.', 'red');
        return;
      }
      const nuevo = res.data;
      setPedidos((prev) => [nuevo, ...prev]);
      setForm(crearFormInicial());
      setLineasBorrador([]);
      setAdvertenciasExcel([]);
      setCantidadesManuales({});
      setNombreArchivoCargado('');
      setControlImportacion(null);
      setVista('pedidos');
      notify(`Pedido #${nuevo.numeroPedido} guardado (${formatARS(nuevo.totalFacturado)}).`, 'green');
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    } finally {
      setGuardandoPedido(false);
    }
  };

  const handleImportarPlanillaGeneral = async (file: File): Promise<void> => {
    if (!esAdmin) {
      notify('Solo Administración puede importar planillas previas.', 'amber');
      return;
    }
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await importarPlanillaAction(fd);
      if (!res.ok || !res.data) {
        notify(res.error ?? 'Error al importar planilla.', 'red');
        return;
      }
      if (res.data.importados === 0) {
        notify(
          res.data.duplicadosOmitidos > 0
            ? `Sin pedidos nuevos (${res.data.duplicadosOmitidos} duplicados omitidos).`
            : 'No se encontraron pedidos válidos en la planilla.',
          'amber'
        );
        return;
      }
      await refrescarPedidosDesdeServidor();
      notify(
        `Importados ${res.data.importados} pedidos (${res.data.duplicadosOmitidos} duplicados omitidos).`,
        'green'
      );
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    } finally {
      if (fileInputGeneralRef.current) {
        fileInputGeneralRef.current.value = '';
      }
    }
  };

  const handleExportarHojaDeposito = (pedido: Pedido): void => {
    void withLock(`hoja:${pedido.id}`, async () => {
      try {
        const res = await fetch(`/api/export/deposito/${encodeURIComponent(pedido.id)}`);
        if (!res.ok) {
          const body = (await res.json().catch(() => ({}))) as { error?: string };
          notify(body.error ?? 'No se pudo exportar este pedido.', 'red');
          return;
        }
        await descargarResponseBlob(res, `Mibi_Deposito_Pedido_${pedido.numeroPedido}.xlsx`);
        notify(`Descargada Hoja depósito #${pedido.numeroPedido}`, 'green');
      } catch {
        notify('Error de conexión. Intentá nuevamente.', 'red');
      }
    });
  };

  const handleExportarTablero = async (ids?: string[]): Promise<void> => {
    if (!esAdmin) {
      notify('Solo Administración puede exportar el tablero general.', 'amber');
      return;
    }
    try {
      const res = await fetch('/api/export/tablero', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(ids && ids.length > 0 ? { ids } : {})
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        notify(body.error ?? 'No se pudo exportar Excel.', 'red');
        return;
      }
      await descargarResponseBlob(res, `PEDIDOS_MAYORISTA_MIBI_${getTodayISO()}.xlsx`);
      const cant = ids && ids.length > 0 ? ids.length : pedidos.length;
      notify(`Exportado PEDIDOS_MAYORISTA_MIBI (${cant} pedidos).`, 'green');
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleExportarPicking = async (): Promise<void> => {
    const ids = pedidosSeleccionados.map((p) => p.id);
    setBatchPanel(null);
    try {
      const res = await fetch('/api/export/picking', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids })
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        notify(body.error ?? 'No se pudo generar el consolidado.', 'red');
        return;
      }

      const incluidos = Number(res.headers.get('X-Mibi-Incluidos') ?? '0');
      const unidades = Number(res.headers.get('X-Mibi-Unidades') ?? '0');
      const exclTalle = JSON.parse(
        decodeURIComponent(res.headers.get('X-Mibi-Excluidos-Talle') ?? '[]')
      ) as string[];
      const exclSin = JSON.parse(
        decodeURIComponent(res.headers.get('X-Mibi-Excluidos-Sin-Lineas') ?? '[]')
      ) as string[];

      await descargarResponseBlob(res, `Mibi_Picking_Consolidado_${incluidos}ped_${getTodayISO()}.xlsx`);

      const notas: string[] = [];
      if (exclTalle.length > 0) notas.push(`excluidos sin talle: ${exclTalle.join(', ')}`);
      if (exclSin.length > 0) notas.push(`sin códigos: ${exclSin.join(', ')}`);
      notify(
        notas.length > 0
          ? `Consolidado listo (${incluidos} pedidos · ${unidades} u. · ${notas.join(' · ')})`
          : `Consolidado para Depósito listo (${incluidos} pedidos · ${unidades} u.).`,
        notas.length > 0 ? 'amber' : 'green'
      );
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
    }
  };

  const handleReiniciarSistema = async (): Promise<boolean> => {
    if (!esAdmin) return false;
    try {
      const res = await reiniciarSistemaAction();
      if (!res.ok) {
        notify(res.error ?? 'No se pudo reiniciar el sistema.', 'red');
        return false;
      }
      limpiarSeleccion();
      setPedidos([]);
      setDrawerPedidoId(null);
      setLineasBorrador([]);
      setAdvertenciasExcel([]);
      setCantidadesManuales({});
      setNombreArchivoCargado('');
      setControlImportacion(null);
      setForm(crearFormInicial());
      setVista('pedidos');
      notify('Sistema reiniciado en cero.', 'neutral');
      return true;
    } catch {
      notify('Error de conexión. Intentá nuevamente.', 'red');
      return false;
    }
  };

  const filtrosPopoverActivosCount =
    (filtro !== 'todos' ? 1 : 0) +
    (vendedorFiltro !== '' ? 1 : 0) +
    (derivacionFiltro !== 'todos' ? 1 : 0);

  const hayFiltrosActivos =
    vistaOperativa !== 'todos' ||
    filtrosPopoverActivosCount > 0 ||
    busqueda.trim().length > 0;

  const limpiarTodosLosFiltros = (): void => {
    setVistaOperativa('todos');
    setFiltro('todos');
    setVendedorFiltro('');
    setDerivacionFiltro('todos');
    setBusqueda('');
  };

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1D1D1F] dark:bg-[#09090B] dark:text-[#F5F5F7] flex flex-col">
      <input
        ref={fileInputGeneralRef}
        type="file"
        accept=".xlsx,.xls,.csv"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImportarPlanillaGeneral(file);
          e.target.value = '';
        }}
      />

      {toast && (
        <div
          className={`fixed left-1/2 -translate-x-1/2 z-50 pointer-events-none transition-all ${
            (vista === 'pedidos' && selectedIds.size > 0) || pendingUndoDelete ? 'bottom-24' : 'bottom-6'
          }`}
        >
          <div className="flex items-center gap-2 px-4 py-2.5 rounded-full bg-[#111111] dark:bg-[#1C1C22] text-white dark:border dark:border-[#34343D] text-xs font-medium shadow-[0_4px_16px_rgba(0,0,0,0.12)] dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)]">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                toast.tone === 'green'
                  ? 'bg-emerald-400'
                  : toast.tone === 'amber'
                    ? 'bg-amber-400'
                    : toast.tone === 'red'
                      ? 'bg-red-400'
                      : 'bg-[#F4B6CE]'
              }`}
            />
            <span>{toast.texto}</span>
          </div>
        </div>
      )}

      {conflictoVersion && (
        <div className="bg-amber-50 border-b border-amber-200 dark:bg-amber-500/10 dark:border-amber-500/25 px-4 py-2 text-xs">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <span className="text-amber-900 dark:text-amber-200 font-medium">
              Hay cambios recientes guardados desde otro dispositivo. Actualizá antes de editar para no pisarlos.
            </span>
            <button
              type="button"
              onClick={() => void refrescarPedidosDesdeServidor()}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 dark:bg-[#1B1B1F] dark:border-amber-500/35 dark:text-amber-200 font-semibold"
            >
              <RefreshCw className="w-3 h-3" strokeWidth={1.75} />
              Actualizar ahora
            </button>
          </div>
        </div>
      )}

      {pendingUndoDelete && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50">
          <div className="flex items-center gap-3 pl-4 pr-2 py-2 rounded-full bg-zinc-900 dark:bg-[#1C1C22] text-white text-xs font-medium shadow-lg dark:shadow-[0_12px_36px_rgba(0,0,0,0.55)] border border-zinc-800 dark:border-[#34343D]">
            <span>
              {pendingUndoDelete.pedidos.length === 1
                ? `Pedido #${pendingUndoDelete.pedidos[0]?.numeroPedido} eliminado`
                : `${pendingUndoDelete.pedidos.length} pedidos eliminados`}
            </span>
            <button
              type="button"
              onClick={handleDeshacerEliminacion}
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white text-[#111111] hover:bg-[#FCE7F3] dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white font-semibold transition-colors"
            >
              <Undo2 className="w-3.5 h-3.5" strokeWidth={1.75} />
              Deshacer
            </button>
          </div>
        </div>
      )}

      <ErpTopbar
        session={session}
        esAdmin={esAdmin}
        esDeposito={esDeposito}
        isLocalDev={isLocalDev}
        vista={vista}
        activeArea={activeNavArea}
        hayBorradorSinGuardar={hayBorradorSinGuardar}
        hayPedidosParaExportar={pedidos.length > 0}
        menuAbierto={menuAbierto}
        setMenuAbierto={setMenuAbierto}
        headerMenusRef={headerMenusRef}
        onSelectArea={handleSelectNavArea}
        onNuevoPedido={() => setVista('nuevo')}
        onExportarTablero={() => void handleExportarTablero()}
        onImportarPlanilla={() => fileInputGeneralRef.current?.click()}
        onAbrirEquipo={() => setModalEquipoAbierto(true)}
        onAbrirAtajos={() => setShortcutsModalOpen(true)}
        onLogout={() => void logoutAction()}
      />

      <main className="flex-1 w-full max-w-7xl mx-auto px-3.5 sm:px-6 py-5 sm:py-7">
        {(vista === 'pedidos' || esDeposito) && (
          <div className="space-y-5">
            <ErpKpiStrip
              esDeposito={esDeposito}
              filtro={filtro}
              resumenFinanciero={resumenFinanciero}
              resumenDeposito={resumenDeposito}
              onToggleFiltro={toggleKpiFiltro}
            />

            {pedidos.length === 0 ? (
              <section className="erp-surface rounded-[16px] px-6 py-16 text-center space-y-4">
                <div className="mx-auto w-11 h-11 rounded-full bg-black/[0.045] dark:bg-white/[0.07] flex items-center justify-center text-[#6E6E73] dark:text-[#A1A1AA]">
                  <Package className="w-5 h-5" strokeWidth={1.5} />
                </div>
                {esDeposito ? (
                  <div className="space-y-1">
                    <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      No hay pedidos asignados a Depósito todavía
                    </h2>
                    <p className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1AA] max-w-md mx-auto">
                      Cuando Administración envíe un pedido listo a tu cuenta, aparecerá acá automáticamente.
                    </p>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <h2 className="text-[15px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                        Todavía no hay pedidos cargados
                      </h2>
                      <p className="text-[12.5px] text-[#6E6E73] dark:text-[#A1A1AA] max-w-md mx-auto">
                        Subí la planilla oficial{' '}
                        <strong className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          LISTA N° 006
                        </strong>{' '}
                        de un cliente o importá tu planilla general para empezar a operar.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                      <button
                        type="button"
                        onClick={() => setVista('nuevo')}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-[10px] text-[12.5px] font-semibold bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#111114] transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
                        Nuevo pedido
                      </button>
                      {esAdmin && (
                        <button
                          type="button"
                          onClick={() => fileInputGeneralRef.current?.click()}
                          className="erp-btn-secondary inline-flex items-center gap-1.5 px-4 py-2 text-[12.5px] font-medium"
                        >
                          <Upload className="w-3.5 h-3.5" strokeWidth={1.5} />
                          Importar planilla previa
                        </button>
                      )}
                    </div>
                  </>
                )}
              </section>
            ) : (
              <section className="space-y-3.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div className="overflow-x-auto pb-0.5 lg:pb-0">
                    <SegmentedControl<VistaOperativa>
                      value={vistaOperativa}
                      onChange={(next) => {
                        setVistaOperativa(next);
                        if (filtro !== 'todos') setFiltro('todos');
                      }}
                      ariaLabel="Vistas operativas de pedidos"
                      size="sm"
                      hideCountsOnMobile
                      className="w-full sm:w-auto"
                      options={
                        esDeposito
                          ? [
                              { value: 'todos', label: 'Todos', count: vistaOperativaCounts.todos },
                              {
                                value: 'por_armar',
                                label: 'Por armar',
                                count: vistaOperativaCounts.por_armar
                              },
                              {
                                value: 'en_armado',
                                label: 'En armado',
                                count: vistaOperativaCounts.en_armado
                              },
                              { value: 'listos', label: 'Listos', count: vistaOperativaCounts.listos }
                            ]
                          : [
                              { value: 'todos', label: 'Todos', count: vistaOperativaCounts.todos },
                              {
                                value: 'en_curso',
                                label: 'En curso',
                                count: vistaOperativaCounts.en_curso
                              },
                              {
                                value: 'cobranzas',
                                label: 'Cobranzas',
                                count: vistaOperativaCounts.cobranzas
                              },
                              {
                                value: 'entregados',
                                label: 'Entregados',
                                count: vistaOperativaCounts.entregados
                              }
                            ]
                      }
                    />
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="relative flex-1 sm:w-72 md:w-80">
                      <Search
                        className="w-3.5 h-3.5 text-[#8E8E93] dark:text-[#71717A] absolute left-3 top-1/2 -translate-y-1/2"
                        strokeWidth={1.75}
                      />
                      <input
                        ref={searchInputRef}
                        type="text"
                        value={busqueda}
                        onChange={(e) => setBusqueda(e.target.value)}
                        placeholder="Buscar pedido, cliente o guía..."
                        className="erp-input w-full h-9 pl-8 pr-9 text-[13px] placeholder:text-[#8E8E93] dark:placeholder:text-[#71717A]"
                      />
                      {busqueda ? (
                        <button
                          type="button"
                          onClick={() => setBusqueda('')}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#8E8E93] hover:text-[#1D1D1F] dark:hover:text-[#F5F5F7]"
                          aria-label="Limpiar búsqueda"
                        >
                          <X className="w-3.5 h-3.5" strokeWidth={1.75} />
                        </button>
                      ) : (
                        <kbd className="hidden sm:inline-block absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-medium text-[#8E8E93] dark:text-[#71717A] bg-black/[0.045] dark:bg-white/[0.07] rounded px-1.5 py-0.5 pointer-events-none">
                          /
                        </kbd>
                      )}
                    </div>

                    <div ref={filtersPopoverRef} className="relative shrink-0">
                      <button
                        type="button"
                        onClick={() => setFiltrosPopoverOpen((prev) => !prev)}
                        className={`erp-btn-secondary inline-flex items-center gap-1.5 h-9 px-3 text-[12.5px] font-medium whitespace-nowrap focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
                          filtrosPopoverActivosCount > 0
                            ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
                            : ''
                        }`}
                        aria-expanded={filtrosPopoverOpen}
                      >
                        <SlidersHorizontal className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.75} />
                        <span>Filtros</span>
                        {filtrosPopoverActivosCount > 0 && (
                          <span className="erp-num px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-[#E05279] text-white leading-none">
                            {filtrosPopoverActivosCount}
                          </span>
                        )}
                      </button>

                      {filtrosPopoverOpen && (
                        <div className="erp-popover absolute right-0 mt-2 w-72 sm:w-80 rounded-[16px] p-4 z-40 space-y-4 text-[12px]">
                          <div className="flex items-center justify-between">
                            <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                              Filtros avanzados
                            </span>
                            {filtrosPopoverActivosCount > 0 && (
                              <button
                                type="button"
                                onClick={() => {
                                  setFiltro('todos');
                                  setVendedorFiltro('');
                                  setDerivacionFiltro('todos');
                                }}
                                className="text-[11px] font-medium text-[#E05279] hover:underline"
                              >
                                Limpiar todo
                              </button>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                              Estado / Excepción
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {(esDeposito
                                ? ([
                                    { id: 'todos', label: 'Todos', count: conteosFiltro.todos },
                                    { id: 'urgentes', label: 'Urgentes', count: conteosFiltro.urgentes },
                                    {
                                      id: 'despachados',
                                      label: 'Despachados',
                                      count: conteosFiltro.despachados
                                    }
                                  ] as const)
                                : ([
                                    { id: 'todos', label: 'Todos', count: conteosFiltro.todos },
                                    {
                                      id: 'falta_talle',
                                      label: 'Falta talle',
                                      count: conteosFiltro.falta_talle
                                    },
                                    {
                                      id: 'cheques_por_recibir',
                                      label: 'Cheques p/ recibir',
                                      count: conteosFiltro.cheques_por_recibir
                                    },
                                    { id: 'cheques', label: 'En cheques', count: conteosFiltro.cheques },
                                    {
                                      id: 'falta_pago',
                                      label: 'Falta pago',
                                      count: conteosFiltro.falta_pago
                                    },
                                    { id: 'listos', label: 'Listos', count: conteosFiltro.listos }
                                  ] as const)
                              ).map((opt) => {
                                const activo = filtro === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    onClick={() => setFiltro(opt.id)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                                      activo
                                        ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                        : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.12]'
                                    }`}
                                  >
                                    <span>{opt.label}</span>
                                    {opt.id !== 'todos' && (
                                      <span className="erp-num opacity-70">{opt.count}</span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          </div>

                          {!esDeposito && (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                                Derivación y despacho
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {([
                                  { id: 'todos', label: 'Todos' },
                                  ...(esAdmin
                                    ? [
                                        { id: 'sin_enviar', label: 'Sin enviar a depósito' },
                                        { id: 'en_deposito', label: 'En Depósito' },
                                        { id: 'con_aviso', label: 'Aviso de depósito' }
                                      ]
                                    : [{ id: 'en_deposito', label: 'En Depósito' }]),
                                  { id: 'atrasados', label: 'Atrasados' }
                                ] as ReadonlyArray<{ id: DerivacionFiltro; label: string }>).map((opt) => {
                                  const activo = derivacionFiltro === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => setDerivacionFiltro(opt.id)}
                                      className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                                        activo
                                          ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                          : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.12]'
                                      }`}
                                    >
                                      {opt.label}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>
                          )}

                          {!esDeposito && vendedoresDisponibles.length > 1 && (
                            <div className="space-y-1.5">
                              <div className="text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                                Vendedor
                              </div>
                              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
                                <button
                                  type="button"
                                  onClick={() => setVendedorFiltro('')}
                                  className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                                    vendedorFiltro === ''
                                      ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                      : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.12]'
                                  }`}
                                >
                                  Todos
                                </button>
                                {vendedoresDisponibles.map((v) => (
                                  <button
                                    key={v}
                                    type="button"
                                    onClick={() => setVendedorFiltro(v)}
                                    className={`px-2.5 py-1 rounded-[8px] text-[11.5px] font-medium transition-colors ${
                                      vendedorFiltro === v
                                        ? 'bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114]'
                                        : 'bg-black/[0.045] text-[#1D1D1F] hover:bg-black/[0.08] dark:bg-white/[0.07] dark:text-[#F5F5F7] dark:hover:bg-white/[0.12]'
                                    }`}
                                  >
                                    {v}
                                  </button>
                                ))}
                              </div>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                <PedidosTable
                  pedidosFiltrados={pedidosFiltrados}
                  selectedIds={selectedIds}
                  todosVisiblesSeleccionados={todosVisiblesSeleccionados}
                  seleccionParcialVisible={seleccionParcialVisible}
                  esAdmin={esAdmin}
                  esDeposito={esDeposito}
                  hayFiltrosActivos={hayFiltrosActivos}
                  pendingKeys={pendingKeys}
                  sortBy={sortBy}
                  sortDir={sortDir}
                  focusedRowId={focusedRowId}
                  onToggleSort={handleToggleSort}
                  onLimpiarFiltros={limpiarTodosLosFiltros}
                  onToggleSelectAll={handleToggleSelectAllVisible}
                  onToggleSelectRow={handleToggleSelectRow}
                  onOpenDrawer={handleOpenDrawer}
                  onQuickArmado={handleQuickArmado}
                  onConfirmarAcreditacion={handleConfirmarAcreditacion}
                  onOpenCobroRapido={esAdmin ? (ped) => setCobroRapidoPedidoId(ped.id) : undefined}
                  onExportarHojaDeposito={handleExportarHojaDeposito}
                />
              </section>
            )}
          </div>
        )}

        {!esDeposito && vista === 'nuevo' && (
          <NuevoPedidoView
            esAdmin={esAdmin}
            proximoNumeroPedido={proximoNumeroPedido}
            catalogoCompleto={catalogoCompleto}
            clientesConocidos={clientesConocidos}
            pedidosRecientes={pedidos}
            form={form}
            setForm={setForm}
            lineasBorrador={lineasBorrador}
            setLineasBorrador={setLineasBorrador}
            cantidadesManuales={cantidadesManuales}
            setCantidadesManuales={setCantidadesManuales}
            advertenciasExcel={advertenciasExcel}
            setAdvertenciasExcel={setAdvertenciasExcel}
            nombreArchivoCargado={nombreArchivoCargado}
            setNombreArchivoCargado={setNombreArchivoCargado}
            controlImportacion={controlImportacion}
            setControlImportacion={setControlImportacion}
            copiadoId={copiadoId}
            guardandoPedido={guardandoPedido}
            onVolver={() => setVista('pedidos')}
            onCopyText={handleCopyText}
            onNotify={notify}
            onProductoCustomCreado={(rec) => setProductosCustom((prev) => [rec, ...prev])}
            onGuardar={handleGuardarNuevoPedido}
          />
        )}
      </main>

      <footer className="py-6 text-center text-[11px] text-zinc-400 dark:text-zinc-500 border-t border-zinc-200/50 dark:border-[#26262B]">
        {MIBI_BRAND.pieOficial}
      </footer>

      {vista === 'pedidos' && selectedIds.size > 0 && (
        <FloatingBatchBar
          selectedCount={selectedIds.size}
          totalSeleccionado={totalSeleccionado}
          totalUnidadesSeleccionadas={totalUnidadesSeleccionadas}
          pedidosSeleccionados={pedidosSeleccionados}
          esAdmin={esAdmin}
          esDeposito={esDeposito}
          cuentasAsignables={cuentasAsignables}
          transportesSugeridos={transportesConocidos}
          batchPanel={batchPanel}
          setBatchPanel={setBatchPanel}
          onLimpiarSeleccion={limpiarSeleccion}
          onBatchArmado={handleBatchArmado}
          onBatchEnvio={handleBatchEnvio}
          onBatchPago={handleBatchPago}
          onBatchVendedor={handleBatchVendedor}
          onEnviarLoteACuentas={handleEnviarACuentas}
          onExportTableroSeleccionados={() => {
            setBatchPanel(null);
            void handleExportarTablero(pedidosSeleccionados.map((p) => p.id));
          }}
          onExportPickingConsolidado={() => void handleExportarPicking()}
          onConfirmarEliminarLote={handleConfirmarEliminarLote}
        />
      )}

      {pedidoDrawer && (
        <PedidoDrawer
          pedido={pedidoDrawer}
          esAdmin={esAdmin}
          esDeposito={esDeposito}
          catalogoCompleto={catalogoCompleto}
          cuentasAsignables={cuentasAsignables}
          transportesSugeridos={transportesConocidos}
          focusTarget={drawerFocusTarget}
          pendingKeys={pendingKeys}
          copiadoId={copiadoId}
          onClose={() => {
            setDrawerPedidoId(null);
            setDrawerFocusTarget(null);
          }}
          onPatch={handlePatchPedido}
          onConfirmarAcreditacion={handleConfirmarAcreditacion}
          onAgregarCheques={handleAgregarChequesPedido}
          onActualizarEstadoCheque={handleActualizarEstadoCheque}
          onAcreditarChequesVencidos={handleAcreditarChequesVencidos}
          onConfirmarChequesRecibidos={handleConfirmarChequesRecibidosPedido}
          onEditarCheque={handleEditarCheque}
          onEliminarCheque={handleEliminarCheque}
          onRegistrarPago={handleRegistrarPagoPedido}
          onAnularPago={handleAnularPagoPedido}
          onSubirComprobantePago={handleSubirComprobantePago}
          onResolverLinea={handleResolverEnDrawer}
          onActualizarArticulos={handleActualizarArticulos}
          onExportarHojaDeposito={handleExportarHojaDeposito}
          onAbrirGuiaExpreso={(ped) => setModalGuiaState({ open: true, pedido: ped })}
          guiaNumeroExistente={guiasNumeroByPedidoId.get(pedidoDrawer.id) ?? null}
          onDuplicarComoNuevo={handleDuplicarComoNuevoPedido}
          onEliminarIndividual={handleEliminarIndividual}
          onEnviarACuentas={handleEnviarACuentas}
          onRetirarAsignacion={handleRetirarAsignacion}
          onReportarIncidencia={handleReportarIncidencia}
          onResolverIncidencia={handleResolverIncidencia}
          onCopyText={handleCopyText}
          onNotify={notify}
        />
      )}

      {modalEquipoAbierto && !esDeposito && (
        <EquipoModal
          session={session}
          onClose={() => setModalEquipoAbierto(false)}
          onNotify={notify}
          onEquipoActualizado={refrescarCuentasDesdeServidor}
          onReiniciarSistema={esAdmin ? handleReiniciarSistema : undefined}
        />
      )}

      {modalCatalogoAbierto && !esDeposito && (
        <CatalogoModal
          esAdmin={esAdmin}
          onClose={() => setModalCatalogoAbierto(false)}
          onCatalogoActualizado={refrescarCatalogoDesdeServidor}
          onNotify={notify}
        />
      )}

      {modalClientesAbierto && esAdmin && (
        <ClientesModal
          onClose={() => setModalClientesAbierto(false)}
          onNotify={notify}
        />
      )}

      {modalTesoreriaAbierto && esAdmin && (
        <TesoreriaModal
          pedidos={pedidos}
          pendingKeys={pendingKeys}
          copiadoId={copiadoId}
          onClose={() => setModalTesoreriaAbierto(false)}
          onNotify={notify}
          onCopyText={handleCopyText}
          onAbrirPedido={(pedidoId) => {
            setModalTesoreriaAbierto(false);
            handleOpenDrawer(pedidoId);
          }}
          onActualizarEstadoCheque={handleActualizarEstadoCheque}
          onImputarPagoMultiPedido={handleImputarPagoMultiPedido}
        />
      )}

      {cobroRapidoPedido && esAdmin && (
        <CobroRapidoModal
          pedido={cobroRapidoPedido}
          busy={pendingKeys.has(`pago:reg:${cobroRapidoPedido.id}`)}
          busyCheques={pendingKeys.has(`cheques:add:${cobroRapidoPedido.id}`)}
          onClose={() => setCobroRapidoPedidoId(null)}
          onConfirmar={handleRegistrarPagoPedido}
          onAgregarCheques={handleAgregarChequesPedido}
        />
      )}

      {modalGuiaState.open && (
        <GuiaExpresoModal
          pedidoInicial={modalGuiaState.pedido}
          esDeposito={esDeposito}
          onClose={() => setModalGuiaState({ open: false, pedido: null })}
          onNotify={notify}
          onCopyText={handleCopyText}
          onPedidoSincronizado={async () => {
            await Promise.all([refrescarPedidosDesdeServidor(), refrescarGuiasResumen()]);
          }}
        />
      )}

      {shortcutsModalOpen && (
        <ErpShortcutsModal
          esAdmin={esAdmin}
          esDeposito={esDeposito}
          onClose={() => setShortcutsModalOpen(false)}
        />
      )}
    </div>
  );
}
