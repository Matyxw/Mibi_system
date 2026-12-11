'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Edit3,
  Lock,
  MessageCircle,
  Minus,
  Plus,
  Search,
  Trash2,
  X
} from 'lucide-react';
import { normalizarTexto, resolverLinea } from '@/lib/excel-parser';
import {
  formatARS,
  formatARSCompacto,
  fromCents,
  recalcularPedido,
  round2,
  sortLineasDeterministico,
  toCents
} from '@/lib/finanzas';
import {
  isDepositoRole,
  type LineaPedido,
  type Pedido,
  type ProductoCatalogo,
  type ResumenAjusteArticulos,
  type ToneStatus
} from '@/lib/types';
import {
  buildWhatsAppUrl,
  generarMensajeAjusteStockWhatsApp,
  generarMensajeWhatsApp
} from '@/lib/whatsapp';

interface PedidoDrawerArticulosProps {
  pedido: Pedido;
  esAdmin: boolean;
  esDeposito: boolean;
  catalogoCompleto: ReadonlyArray<ProductoCatalogo>;
  pendingKeys: ReadonlySet<string>;
  copiadoId: string | null;
  onResolverLinea: (pedido: Pedido, idLinea: string, cantidades: number[]) => Promise<boolean>;
  onActualizarArticulos: (params: {
    pedidoId: string;
    expectedVersion: number;
    lineas: LineaPedido[];
    resolverIncidencia?: boolean;
    confirmarSobreDespachado?: boolean;
  }) => Promise<ResumenAjusteArticulos | null>;
  onActualizarDescuento: (nuevoDescuento: number) => Promise<void>;
  onCopyText: (key: string, text: string, msgOk: string) => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
}

export function PedidoDrawerArticulos({
  pedido,
  esAdmin,
  esDeposito,
  catalogoCompleto,
  pendingKeys,
  copiadoId,
  onResolverLinea,
  onActualizarArticulos,
  onActualizarDescuento,
  onCopyText,
  onNotify
}: PedidoDrawerArticulosProps): React.JSX.Element {
  const [resolucionesManual, setResolucionesManual] = useState<Record<string, string[]>>({});
  const [editandoLineaId, setEditandoLineaId] = useState<string | null>(null);
  const [editandoArticulos, setEditandoArticulos] = useState<boolean>(false);
  const [lineasEdicion, setLineasEdicion] = useState<LineaPedido[]>([]);
  const [mostrarBuscadorReemplazo, setMostrarBuscadorReemplazo] = useState<boolean>(false);
  const [busquedaReemplazo, setBusquedaReemplazo] = useState<string>('');
  const [reemplazoPendienteProd, setReemplazoPendienteProd] = useState<ProductoCatalogo | null>(null);
  const [reemplazoVarsQty, setReemplazoVarsQty] = useState<Record<string, string>>({});
  const [mostrarAdhocDrawer, setMostrarAdhocDrawer] = useState<boolean>(false);
  const [adhocNombre, setAdhocNombre] = useState<string>('');
  const [adhocRubro, setAdhocRubro] = useState<string>('PILUSOS');
  const [adhocPrecio, setAdhocPrecio] = useState<string>('');
  const [adhocCantidad, setAdhocCantidad] = useState<string>('1');
  const [confirmQuitarIdGrupo, setConfirmQuitarIdGrupo] = useState<string | null>(null);
  const [resolverIncidenciaCheck, setResolverIncidenciaCheck] = useState<boolean>(false);
  const [confirmSobreDespachadoCheck, setConfirmSobreDespachadoCheck] = useState<boolean>(false);
  const [ultimoAjusteGuardado, setUltimoAjusteGuardado] = useState<ResumenAjusteArticulos | null>(null);
  const [descuentoDraft, setDescuentoDraft] = useState<string>(() => String(pedido.descuentoPorc));

  const firstTalleInputRef = useRef<HTMLInputElement | null>(null);
  const prevPedidoIdRef = useRef<string>(pedido.id);
  if (prevPedidoIdRef.current !== pedido.id) {
    prevPedidoIdRef.current = pedido.id;
    setDescuentoDraft(String(pedido.descuentoPorc));
    setEditandoArticulos(false);
    setEditandoLineaId(null);
    setUltimoAjusteGuardado(null);
  }

  const asignacionesDeposito = useMemo(
    () => pedido.asignaciones.filter((a) => isDepositoRole(a.usuarioRol)),
    [pedido.asignaciones]
  );
  const totalUnidades = useMemo(
    () => pedido.lineas.reduce((acc, l) => acc + l.cantidadTotal, 0),
    [pedido.lineas]
  );
  const lineasPendientes = useMemo(
    () => pedido.lineas.filter((l) => l.requiereRevision || l.estado !== 'OK'),
    [pedido.lineas]
  );
  const busyAjusteArticulos = pendingKeys.has(`articulos:${pedido.id}`);

  const ventasBloqueadoAjuste =
    !esAdmin &&
    (pedido.montoAbonado > 0 ||
      pedido.chequeAcreditado ||
      pedido.estadoEnvio !== 'Pendiente' ||
      pedido.estadoArmado === 'Listo' ||
      asignacionesDeposito.length > 0);
  const puedeAjustarArticulos = !esDeposito && (esAdmin || !ventasBloqueadoAjuste);

  const resultadosBusquedaReemplazo = useMemo<ProductoCatalogo[]>(() => {
    const q = normalizarTexto(busquedaReemplazo);
    const activos = catalogoCompleto.filter((p) => p.activo !== false);
    if (!q) return activos.slice(0, 12);
    return activos
      .filter(
        (p) =>
          normalizarTexto(p.nombre).includes(q) ||
          normalizarTexto(p.rubro).includes(q) ||
          p.idGrupo.includes(q) ||
          p.variantes.some(
            (v) => v.codigo.includes(q) || normalizarTexto(v.etiqueta).includes(q)
          )
      )
      .slice(0, 15);
  }, [catalogoCompleto, busquedaReemplazo]);

  const hayCambiosArticulos = useMemo<boolean>(() => {
    if (!editandoArticulos) return false;
    const norm = (arr: ReadonlyArray<LineaPedido>): string =>
      JSON.stringify(
        arr.map((l) => ({
          idGrupo: l.idGrupo,
          qty: l.cantidadTotal,
          desglose: l.desglose.map((d) => `${d.codigo}:${d.cantidad}`)
        }))
      );
    return norm(pedido.lineas) !== norm(lineasEdicion);
  }, [editandoArticulos, pedido.lineas, lineasEdicion]);

  const previewAjuste = useMemo(() => {
    if (!editandoArticulos) return null;
    const previewPedido = recalcularPedido({
      ...pedido,
      lineas: lineasEdicion,
      totalFacturadoOverride: undefined
    });
    const prevTotalCents = toCents(pedido.totalFacturado);
    const nuevoTotalCents = toCents(previewPedido.totalFacturado);
    const prevAbonadoCents = toCents(pedido.montoAbonado);
    const prevChequeCents = toCents(pedido.montoCheque);
    const saldoAFavor =
      prevAbonadoCents > nuevoTotalCents ? fromCents(prevAbonadoCents - nuevoTotalCents) : 0;

    const tieneMultiCheques = Array.isArray(pedido.cheques) && pedido.cheques.length > 0;
    const pendientesCents = tieneMultiCheques
      ? (pedido.cheques ?? []).reduce(
          (acc, c) => (c.estado === 'PENDIENTE' ? acc + toCents(c.monto) : acc),
          0
        )
      : pedido.medioPago === 'Cheque' && !pedido.chequeAcreditado
        ? prevChequeCents
        : 0;
    const saldoDisponibleParaPendientesCents = Math.max(
      0,
      nuevoTotalCents - Math.min(prevAbonadoCents, nuevoTotalCents)
    );
    const diffCheque =
      pendientesCents > saldoDisponibleParaPendientesCents
        ? fromCents(pendientesCents - saldoDisponibleParaPendientesCents)
        : 0;

    const unidadesNuevas = lineasEdicion.reduce((acc, l) => acc + l.cantidadTotal, 0);
    const pasoAPendiente =
      pedido.estadoPago === 'Pagado' &&
      nuevoTotalCents > prevAbonadoCents &&
      previewPedido.saldoPendiente > 0.005;

    return {
      previewPedido,
      unidadesNuevas,
      deltaUnidades: unidadesNuevas - totalUnidades,
      deltaTotalCents: nuevoTotalCents - prevTotalCents,
      saldoAFavor,
      diffCheque,
      pendientesTotal: fromCents(pendientesCents),
      saldoDisponiblePendientes: fromCents(saldoDisponibleParaPendientesCents),
      pasoAPendiente
    };
  }, [editandoArticulos, pedido, lineasEdicion, totalUnidades]);

  const msgReclamoTalles = generarMensajeWhatsApp(
    pedido.cliente,
    pedido.numeroPedido,
    pedido.lineas,
    catalogoCompleto
  );
  const waUrlReclamo = buildWhatsAppUrl(pedido.whatsapp, msgReclamoTalles);

  const msgAjusteWhatsapp = ultimoAjusteGuardado
    ? generarMensajeAjusteStockWhatsApp(pedido, ultimoAjusteGuardado)
    : '';
  const waUrlAjusteWhatsapp = msgAjusteWhatsapp
    ? buildWhatsAppUrl(pedido.whatsapp, msgAjusteWhatsapp)
    : null;

  const getDraftCantidades = (l: LineaPedido, numVars: number): string[] => {
    const existing = resolucionesManual[l.idLinea];
    if (existing && existing.length === numVars) return existing;
    return Array.from({ length: numVars }, (_, idx) => {
      const c = l.desglose[idx]?.cantidad;
      return typeof c === 'number' && !l.requiereRevision ? String(c) : '0';
    });
  };

  const renderVariantEditor = (
    l: LineaPedido,
    mode: 'pendiente' | 'edicion',
    isFirstCard: boolean
  ): React.JSX.Element => {
    const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo);
    const variantes = prod ? prod.variantes : l.desglose;
    const cur = getDraftCantidades(l, variantes.length);
    const nums = cur.map((x) => {
      const n = parseInt(x || '0', 10);
      return Number.isFinite(n) && n >= 0 ? n : 0;
    });
    const suma = nums.reduce((a, b) => a + b, 0);
    const diff = l.cantidadTotal - suma;
    const busy = pendingKeys.has(`talles:${pedido.id}:${l.idLinea}`);
    const esDos = variantes.length === 2;

    const setArr = (nextArr: string[]): void => {
      setResolucionesManual((prev) => ({ ...prev, [l.idLinea]: nextArr }));
    };

    const handleVariantInput = (idx: number, raw: string): void => {
      const n = Math.max(0, Math.min(l.cantidadTotal, parseInt(raw || '0', 10) || 0));
      const next = [...cur];
      next[idx] = String(n);
      if (esDos) {
        next[idx === 0 ? 1 : 0] = String(Math.max(0, l.cantidadTotal - n));
      }
      setArr(next);
    };

    const confirmar = (): void => {
      if (suma !== l.cantidadTotal || busy) return;
      void onResolverLinea(pedido, l.idLinea, nums).then((ok) => {
        if (ok) {
          setResolucionesManual((prev) => {
            const copy = { ...prev };
            delete copy[l.idLinea];
            return copy;
          });
          setEditandoLineaId(null);
        }
      });
    };

    return (
      <div
        key={`${mode}-${l.idLinea}`}
        className={`rounded-[12px] p-3 space-y-2.5 text-[12px] ${
          mode === 'pendiente'
            ? 'bg-white dark:bg-[#18181C] border border-red-500/20'
            : 'bg-black/[0.03] dark:bg-white/[0.04]'
        }`}
      >
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              {l.nombreProducto}
            </div>
            {l.notaCliente && (
              <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                Pedido original: {l.notaCliente}
              </div>
            )}
          </div>
          <span className="erp-num text-[12px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] shrink-0">
            {l.cantidadTotal} u.
          </span>
        </div>

        {esDos && (
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setArr([String(l.cantidadTotal), '0'])}
              className="erp-btn-secondary px-2.5 py-1 text-[11px] font-medium"
            >
              Todo {variantes[0]?.etiqueta}
            </button>
            {l.cantidadTotal % 2 === 0 && (
              <button
                type="button"
                onClick={() =>
                  setArr([String(l.cantidadTotal / 2), String(l.cantidadTotal / 2)])
                }
                className="erp-btn-secondary px-2.5 py-1 text-[11px] font-medium"
              >
                Mitad y mitad
              </button>
            )}
            <button
              type="button"
              onClick={() => setArr(['0', String(l.cantidadTotal)])}
              className="erp-btn-secondary px-2.5 py-1 text-[11px] font-medium"
            >
              Todo {variantes[1]?.etiqueta}
            </button>
          </div>
        )}

        <div className="flex flex-wrap items-end gap-2">
          {variantes.map((v, vIdx) => (
            <div key={v.codigo} className="flex-1 min-w-[96px]">
              <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                {v.etiqueta} ({v.codigo})
              </label>
              <input
                ref={mode === 'pendiente' && isFirstCard && vIdx === 0 ? firstTalleInputRef : undefined}
                type="number"
                min={0}
                max={l.cantidadTotal}
                value={cur[vIdx] ?? '0'}
                onWheel={(e) => e.currentTarget.blur()}
                onChange={(e) => handleVariantInput(vIdx, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    confirmar();
                  }
                }}
                className="erp-input erp-num w-full px-2.5 h-8 text-[12px]"
              />
            </div>
          ))}

          <div className="flex items-center gap-1.5">
            {mode === 'edicion' && (
              <button
                type="button"
                onClick={() => setEditandoLineaId(null)}
                className="erp-btn-ghost px-3 h-8 text-[12px]"
              >
                Cancelar
              </button>
            )}
            <button
              type="button"
              disabled={busy || suma !== l.cantidadTotal}
              onClick={confirmar}
              className="px-3.5 h-8 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#111114] dark:hover:bg-white disabled:opacity-40"
            >
              {busy ? 'Guardando...' : 'Confirmar'}
            </button>
          </div>
        </div>

        {!esDos && (
          <div className="erp-num text-[11px]">
            <span
              className={
                diff === 0
                  ? 'text-emerald-700 dark:text-emerald-400 font-medium'
                  : diff > 0
                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                    : 'text-red-600 dark:text-red-400 font-medium'
              }
            >
              Asignadas: {suma} / {l.cantidadTotal}
              {diff > 0 ? ` · Faltan ${diff}` : diff < 0 ? ` · Sobran ${Math.abs(diff)}` : ' · Completo'}
            </span>
          </div>
        )}
      </div>
    );
  };

  const handleEntrarAjusteArticulos = (): void => {
    setLineasEdicion(
      sortLineasDeterministico(pedido.lineas).map((l) => ({
        ...l,
        desglose: l.desglose.map((d) => ({ ...d }))
      }))
    );
    setEditandoLineaId(null);
    setMostrarBuscadorReemplazo(false);
    setBusquedaReemplazo('');
    setReemplazoPendienteProd(null);
    setReemplazoVarsQty({});
    setMostrarAdhocDrawer(false);
    setConfirmQuitarIdGrupo(null);
    setResolverIncidenciaCheck(Boolean(pedido.incidenciaDeposito && esAdmin));
    setConfirmSobreDespachadoCheck(false);
    setEditandoArticulos(true);
  };

  const handleQuitarLineaEdicion = (idGrupo: string): void => {
    setLineasEdicion((prev) => prev.filter((l) => l.idGrupo !== idGrupo));
    if (confirmQuitarIdGrupo === idGrupo) setConfirmQuitarIdGrupo(null);
  };

  const handleAjustarCantidadSimpleEdicion = (idGrupo: string, siguienteQty: number): void => {
    if (siguienteQty <= 0) {
      setConfirmQuitarIdGrupo(idGrupo);
      return;
    }
    setConfirmQuitarIdGrupo(null);
    const qty = Math.max(1, Math.trunc(siguienteQty));
    setLineasEdicion((prev) =>
      prev.map((l) => {
        if (l.idGrupo !== idGrupo) return l;
        const nuevoDesglose =
          l.desglose.length === 1 && l.desglose[0]
            ? [{ ...l.desglose[0], cantidad: qty }]
            : l.desglose;
        return { ...l, cantidadTotal: qty, desglose: nuevoDesglose };
      })
    );
  };

  const handleAjustarVarianteEdicion = (
    idGrupo: string,
    codigoVar: string,
    siguienteVarQty: number
  ): void => {
    const varQty = Math.max(0, Math.trunc(siguienteVarQty));
    const lineaActual = lineasEdicion.find((l) => l.idGrupo === idGrupo);
    if (!lineaActual) return;
    const prod = catalogoCompleto.find((p) => p.idGrupo === idGrupo);
    const variantesBase = prod ? prod.variantes : lineaActual.desglose;

    const nuevoDesglose = variantesBase.map((v) => {
      const actualVar = lineaActual.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0;
      return {
        codigo: v.codigo,
        etiqueta: v.etiqueta,
        cantidad: v.codigo === codigoVar ? varQty : actualVar
      };
    });

    const nuevaSuma = nuevoDesglose.reduce((acc, d) => acc + d.cantidad, 0);
    if (nuevaSuma <= 0) {
      setConfirmQuitarIdGrupo(idGrupo);
      return;
    }
    setConfirmQuitarIdGrupo(null);
    setLineasEdicion((prev) =>
      prev.map((l) =>
        l.idGrupo === idGrupo
          ? {
              ...l,
              cantidadTotal: nuevaSuma,
              estado: 'OK',
              requiereRevision: false,
              motivoRevision: undefined,
              notaCliente: nuevoDesglose
                .filter((d) => d.cantidad > 0)
                .map((d) => `${d.cantidad} ${d.etiqueta}`)
                .join(' · '),
              desglose: nuevoDesglose
            }
          : l
      )
    );
  };

  const handleSeleccionarReemplazoCatalogo = (prod: ProductoCatalogo): void => {
    if (prod.variantes.length <= 1) {
      const existente = lineasEdicion.find((l) => l.idGrupo === prod.idGrupo);
      if (existente) {
        handleAjustarCantidadSimpleEdicion(prod.idGrupo, existente.cantidadTotal + 1);
      } else {
        const v0 = prod.variantes[0] ?? { codigo: prod.idGrupo, etiqueta: 'Único', aliases: [] };
        setLineasEdicion((prev) => [
          ...prev,
          {
            idLinea: prod.idGrupo,
            idGrupo: prod.idGrupo,
            nombreProducto: prod.nombre,
            rubro: prod.rubro,
            precioUnitarioNeto: prod.precioNeto,
            cantidadTotal: 1,
            notaCliente: '',
            estado: 'OK',
            requiereRevision: false,
            desglose: [{ codigo: v0.codigo, etiqueta: v0.etiqueta, cantidad: 1 }]
          }
        ]);
      }
      onNotify(`${prod.nombre} (+1 u.) sumado al ajuste.`, 'green');
      return;
    }
    const init: Record<string, string> = {};
    for (const v of prod.variantes) init[v.codigo] = '0';
    setReemplazoVarsQty(init);
    setReemplazoPendienteProd(prod);
  };

  const handleConfirmarReemplazoVariantes = (comoPendiente: boolean): void => {
    const prod = reemplazoPendienteProd;
    if (!prod) return;
    const cantidades = prod.variantes.map((v) => {
      const n = parseInt(reemplazoVarsQty[v.codigo] ?? '0', 10);
      return Number.isFinite(n) && n > 0 ? Math.trunc(n) : 0;
    });
    const sumaNueva = cantidades.reduce((a, b) => a + b, 0);
    if (sumaNueva <= 0) {
      onNotify('Ingresá al menos 1 unidad antes de sumar el producto.', 'amber');
      return;
    }
    if (comoPendiente) {
      const resolved = resolverLinea(prod, sumaNueva, 'Pendiente definir talle/color', String(Date.now()));
      setLineasEdicion((prev) => [
        ...prev,
        {
          idLinea: resolved.idLinea,
          idGrupo: prod.idGrupo,
          nombreProducto: prod.nombre,
          rubro: prod.rubro,
          precioUnitarioNeto: prod.precioNeto,
          cantidadTotal: sumaNueva,
          notaCliente: 'Pendiente de talle/color',
          estado: resolved.estado,
          requiereRevision: true,
          motivoRevision: resolved.motivoRevision,
          desglose: resolved.desglose
        }
      ]);
      setReemplazoPendienteProd(null);
      setReemplazoVarsQty({});
      onNotify(`${prod.nombre} agregado como pendiente de talle.`, 'amber');
      return;
    }

    const existente = lineasEdicion.find((l) => l.idGrupo === prod.idGrupo && !l.requiereRevision);
    if (existente) {
      setLineasEdicion((prev) =>
        prev.map((l) => {
          if (l.idLinea !== existente.idLinea) return l;
          const merged = prod.variantes.map((v, idx) => {
            const actual = l.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0;
            return { codigo: v.codigo, etiqueta: v.etiqueta, cantidad: actual + (cantidades[idx] ?? 0) };
          });
          const totalMerged = merged.reduce((acc, d) => acc + d.cantidad, 0);
          return {
            ...l,
            cantidadTotal: totalMerged,
            notaCliente: merged
              .filter((d) => d.cantidad > 0)
              .map((d) => `${d.cantidad} ${d.etiqueta}`)
              .join(' · '),
            desglose: merged
          };
        })
      );
    } else {
      const desglose = prod.variantes.map((v, idx) => ({
        codigo: v.codigo,
        etiqueta: v.etiqueta,
        cantidad: cantidades[idx] ?? 0
      }));
      setLineasEdicion((prev) => [
        ...prev,
        {
          idLinea: prod.idGrupo,
          idGrupo: prod.idGrupo,
          nombreProducto: prod.nombre,
          rubro: prod.rubro,
          precioUnitarioNeto: prod.precioNeto,
          cantidadTotal: sumaNueva,
          notaCliente: desglose
            .filter((d) => d.cantidad > 0)
            .map((d) => `${d.cantidad} ${d.etiqueta}`)
            .join(' · '),
          estado: 'OK',
          requiereRevision: false,
          desglose
        }
      ]);
    }
    setReemplazoPendienteProd(null);
    setReemplazoVarsQty({});
    onNotify(`${prod.nombre} (${sumaNueva} u.) agregado al ajuste.`, 'green');
  };

  const handleAgregarAdhocEnDrawer = (): void => {
    const nombre = adhocNombre.trim();
    const rubro = adhocRubro.trim().toUpperCase() || 'PILUSOS';
    const precio = round2(parseFloat(adhocPrecio.replace(',', '.')) || 0);
    const qty = Math.max(0, Math.trunc(Number(adhocCantidad) || 0));
    if (!nombre || qty <= 0) {
      onNotify('Ingresá nombre y cantidad mayor a 0.', 'amber');
      return;
    }
    const idAdhoc = `ADHOC-${Date.now().toString(36).toUpperCase()}`;
    setLineasEdicion((prev) => [
      ...prev,
      {
        idLinea: idAdhoc,
        idGrupo: idAdhoc,
        nombreProducto: nombre,
        rubro,
        precioUnitarioNeto: Math.max(0, precio),
        cantidadTotal: qty,
        notaCliente: '',
        estado: 'OK',
        requiereRevision: false,
        desglose: [{ codigo: idAdhoc, etiqueta: 'Único', cantidad: qty }]
      }
    ]);
    setAdhocNombre('');
    setAdhocPrecio('');
    setAdhocCantidad('1');
    setMostrarAdhocDrawer(false);
    onNotify(`${nombre} (${qty} u.) agregado al ajuste.`, 'green');
  };

  const handleGuardarAjusteArticulos = async (): Promise<void> => {
    if (busyAjusteArticulos || lineasEdicion.length === 0 || !hayCambiosArticulos) return;
    if (pedido.estadoEnvio !== 'Pendiente' && !confirmSobreDespachadoCheck) {
      onNotify('Confirmá el ajuste sobre el pedido ya despachado antes de guardar.', 'amber');
      return;
    }
    const resumen = await onActualizarArticulos({
      pedidoId: pedido.id,
      expectedVersion: pedido.version,
      lineas: lineasEdicion,
      resolverIncidencia: resolverIncidenciaCheck,
      confirmarSobreDespachado:
        pedido.estadoEnvio !== 'Pendiente' ? confirmSobreDespachadoCheck : undefined
    });
    if (resumen) {
      setEditandoArticulos(false);
      setLineasEdicion([]);
      setMostrarBuscadorReemplazo(false);
      setReemplazoPendienteProd(null);
      setConfirmQuitarIdGrupo(null);
      setUltimoAjusteGuardado(resumen);
    }
  };

  return (
    <div className="space-y-4">
      {/* Bloque urgente de talles sin definir */}
      {!esDeposito && pedido.faltantesVariante > 0 && (
        <div className="rounded-[14px] border border-red-500/25 bg-red-500/[0.06] p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[12.5px] font-semibold text-red-700 dark:text-red-300">
              Falta definir talle o color ({pedido.faltantesVariante})
            </span>

            <div className="inline-flex items-center gap-1.5">
              {waUrlReclamo ? (
                <>
                  <a
                    href={waUrlReclamo}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 h-7 rounded-[8px] text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
                  >
                    <MessageCircle className="w-3 h-3" strokeWidth={1.75} />
                    WhatsApp
                  </a>
                  <button
                    type="button"
                    title="Copiar mensaje"
                    aria-label="Copiar mensaje de reclamo"
                    onClick={() =>
                      onCopyText(`wsp-${pedido.id}`, msgReclamoTalles, 'Mensaje copiado.')
                    }
                    className="erp-btn-secondary p-1.5"
                  >
                    {copiadoId === `wsp-${pedido.id}` ? (
                      <Check className="w-3 h-3 text-emerald-600" strokeWidth={2} />
                    ) : (
                      <Copy className="w-3 h-3" strokeWidth={1.6} />
                    )}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() =>
                    onCopyText(`wsp-${pedido.id}`, msgReclamoTalles, 'Reclamo copiado.')
                  }
                  className="erp-btn-secondary inline-flex items-center gap-1.5 px-2.5 h-7 text-[11px] font-medium"
                >
                  <MessageCircle className="w-3 h-3" strokeWidth={1.6} />
                  {copiadoId === `wsp-${pedido.id}` ? 'Copiado' : 'Copiar reclamo'}
                </button>
              )}
            </div>
          </div>

          {lineasPendientes.map((l, idx) => renderVariantEditor(l, 'pendiente', idx === 0))}
        </div>
      )}

      {/* Encabezado artículos + botón Ajustar */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="erp-num text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
          {editandoArticulos ? lineasEdicion.length : pedido.lineas.length} artículos ·{' '}
          {editandoArticulos ? previewAjuste?.unidadesNuevas ?? 0 : totalUnidades} u.
        </span>

        {!esDeposito &&
          !editandoArticulos &&
          (puedeAjustarArticulos ? (
            <button
              type="button"
              onClick={handleEntrarAjusteArticulos}
              className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-7 text-[11.5px] font-medium"
            >
              <Edit3 className="w-3 h-3" strokeWidth={1.6} />
              {pedido.lineas.length === 0 ? 'Cargar artículos' : 'Ajustar cantidades'}
            </button>
          ) : (
            <span className="text-[11px] text-[#8E8E93] dark:text-[#71717A] flex items-center gap-1">
              <Lock className="w-3 h-3 shrink-0" strokeWidth={1.5} />
              Bloqueado para edición de Ventas
            </span>
          ))}
      </div>

      {/* Confirmación post-ajuste */}
      {ultimoAjusteGuardado && !esDeposito && !editandoArticulos && (
        <div className="rounded-[12px] border border-emerald-500/25 bg-emerald-500/[0.07] p-3.5 space-y-2 text-[12px]">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="font-semibold text-emerald-800 dark:text-emerald-200 flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5" strokeWidth={2} />
                Ajuste guardado ({ultimoAjusteGuardado.unidadesAnteriores} →{' '}
                {ultimoAjusteGuardado.unidadesNuevas} u.)
              </div>
              <div className="erp-num text-[11px] text-emerald-700 dark:text-emerald-300">
                Total: {formatARS(ultimoAjusteGuardado.totalAnterior)} →{' '}
                <strong>{formatARS(ultimoAjusteGuardado.totalNuevo)}</strong>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setUltimoAjusteGuardado(null)}
              aria-label="Cerrar aviso"
              className="p-1 text-emerald-700/70 hover:text-emerald-900"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          {waUrlAjusteWhatsapp && (
            <a
              href={waUrlAjusteWhatsapp}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 h-7 rounded-[8px] text-[11px] font-medium bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              <MessageCircle className="w-3.5 h-3.5" strokeWidth={1.75} />
              Avisar por WhatsApp
            </a>
          )}
        </div>
      )}

      {/* Lista ordenada determinística (orden ASC) o Edición */}
      {!editandoArticulos ? (
        pedido.lineas.length > 0 ? (
          <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
            {sortLineasDeterministico(pedido.lineas).map((l) => {
              const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo);
              const variantes = prod ? prod.variantes : l.desglose;
              const puedeEditarTalles = !esDeposito && !l.requiereRevision && variantes.length >= 2;
              return (
                <div key={l.idLinea} className="px-3.5 py-2.5 text-[12px] space-y-2">
                  <div className="flex justify-between gap-2 items-start">
                    <div className="min-w-0">
                      <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7]">
                        {l.nombreProducto}
                      </div>
                      <div className="erp-num text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                        {l.requiereRevision
                          ? `Sin definir (${l.cantidadTotal} u.)`
                          : l.desglose
                              .filter((d) => d.cantidad > 0)
                              .map((d) => `${d.codigo} · ${d.etiqueta}: ${d.cantidad}`)
                              .join(' | ')}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {puedeEditarTalles && editandoLineaId !== l.idLinea && (
                        <button
                          type="button"
                          onClick={() => setEditandoLineaId(l.idLinea)}
                          className="erp-btn-ghost px-2 py-0.5 text-[11px] inline-flex items-center gap-1"
                        >
                          <Edit3 className="w-3 h-3" strokeWidth={1.5} />
                          Talles
                        </button>
                      )}
                      <div className="erp-num font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap">
                        {esDeposito
                          ? `${l.cantidadTotal} u.`
                          : formatARS(round2(l.precioUnitarioNeto * l.cantidadTotal))}
                      </div>
                    </div>
                  </div>
                  {editandoLineaId === l.idLinea && renderVariantEditor(l, 'edicion', false)}
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-[12px] text-[#8E8E93] dark:text-[#71717A]">
            Pedido histórico importado sin desglose ({pedido.detalleManualImportado || '—'}).
          </p>
        )
      ) : (
        <div className="space-y-3">
          <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {lineasEdicion.length === 0 ? (
              <div className="p-4 text-center text-[12px] text-red-600 dark:text-red-400">
                Un pedido debe tener al menos 1 artículo.
              </div>
            ) : (
              lineasEdicion.map((l) => {
                const prod = catalogoCompleto.find((p) => p.idGrupo === l.idGrupo);
                const variantesBase = prod && prod.variantes.length > 0 ? prod.variantes : l.desglose;
                const esMultiResuelto =
                  !l.requiereRevision && l.estado === 'OK' && variantesBase.length >= 2;
                const esConfirmQuitar = confirmQuitarIdGrupo === l.idGrupo;

                return (
                  <div key={l.idLinea} className="p-3.5 space-y-2.5 text-[12px]">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                          {l.nombreProducto}
                        </div>
                        <div className="erp-num text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                          {formatARSCompacto(l.precioUnitarioNeto)} neto · Subtotal:{' '}
                          <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                            {formatARS(round2(l.precioUnitarioNeto * l.cantidadTotal))}
                          </strong>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!esMultiResuelto && (
                          <div className="erp-input inline-flex items-center h-7 px-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                handleAjustarCantidadSimpleEdicion(l.idGrupo, l.cantidadTotal - 1)
                              }
                              aria-label="Restar unidad"
                              className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white"
                            >
                              <Minus className="w-3 h-3" strokeWidth={1.75} />
                            </button>
                            <input
                              type="number"
                              min={0}
                              value={l.cantidadTotal}
                              onWheel={(e) => e.currentTarget.blur()}
                              onChange={(e) => {
                                const n = parseInt(e.target.value, 10);
                                if (Number.isFinite(n)) {
                                  handleAjustarCantidadSimpleEdicion(l.idGrupo, n);
                                }
                              }}
                              className="erp-num w-9 text-center text-[12px] font-semibold bg-transparent focus:outline-none"
                            />
                            <button
                              type="button"
                              onClick={() =>
                                handleAjustarCantidadSimpleEdicion(l.idGrupo, l.cantidadTotal + 1)
                              }
                              aria-label="Sumar unidad"
                              className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white"
                            >
                              <Plus className="w-3 h-3" strokeWidth={1.75} />
                            </button>
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => setConfirmQuitarIdGrupo(l.idGrupo)}
                          aria-label={`Quitar ${l.nombreProducto}`}
                          className="p-1.5 rounded-[8px] text-[#8E8E93] hover:text-red-600 hover:bg-red-500/10"
                        >
                          <Trash2 className="w-3.5 h-3.5" strokeWidth={1.6} />
                        </button>
                      </div>
                    </div>

                    {esMultiResuelto && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {variantesBase.map((v) => {
                          const qtyVar = l.desglose.find((d) => d.codigo === v.codigo)?.cantidad ?? 0;
                          return (
                            <div
                              key={v.codigo}
                              className="flex items-center justify-between gap-2 rounded-[10px] bg-black/[0.03] dark:bg-white/[0.04] px-2.5 py-1.5"
                            >
                              <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] truncate">
                                <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                                  {v.codigo}
                                </strong>{' '}
                                · {v.etiqueta}
                              </span>
                              <div className="erp-input inline-flex items-center h-7 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleAjustarVarianteEdicion(l.idGrupo, v.codigo, qtyVar - 1)
                                  }
                                  aria-label={`Restar ${v.etiqueta}`}
                                  className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white"
                                >
                                  <Minus className="w-3 h-3" strokeWidth={1.75} />
                                </button>
                                <input
                                  type="number"
                                  min={0}
                                  value={qtyVar}
                                  onWheel={(e) => e.currentTarget.blur()}
                                  onChange={(e) => {
                                    const n = parseInt(e.target.value, 10);
                                    handleAjustarVarianteEdicion(
                                      l.idGrupo,
                                      v.codigo,
                                      Number.isFinite(n) ? Math.max(0, n) : 0
                                    );
                                  }}
                                  className="erp-num w-8 text-center text-[11.5px] font-semibold bg-transparent focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleAjustarVarianteEdicion(l.idGrupo, v.codigo, qtyVar + 1)
                                  }
                                  aria-label={`Sumar ${v.etiqueta}`}
                                  className="p-1 text-[#6E6E73] hover:text-[#1D1D1F] dark:hover:text-white"
                                >
                                  <Plus className="w-3 h-3" strokeWidth={1.75} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {esConfirmQuitar && (
                      <div className="flex items-center justify-between gap-2 rounded-[10px] bg-red-500/10 border border-red-500/25 px-3 py-2 text-[11px]">
                        <span className="text-red-700 dark:text-red-300 font-medium">
                          ¿Quitar artículo del pedido?
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            onClick={() => setConfirmQuitarIdGrupo(null)}
                            className="erp-btn-secondary px-2.5 h-6 text-[11px]"
                          >
                            No
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuitarLineaEdicion(l.idGrupo)}
                            className="px-2.5 h-6 rounded-[8px] bg-red-600 text-white text-[11px] font-semibold"
                          >
                            Quitar
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setMostrarBuscadorReemplazo((prev) => !prev);
              setReemplazoPendienteProd(null);
              setMostrarAdhocDrawer(false);
            }}
            className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium"
          >
            <Plus className="w-3.5 h-3.5" strokeWidth={1.75} />
            {mostrarBuscadorReemplazo ? 'Cerrar reemplazos' : 'Agregar reemplazo'}
          </button>

          {mostrarBuscadorReemplazo && (
            <div className="erp-surface rounded-[14px] p-3.5 space-y-2.5 text-[12px]">
              <div className="flex items-center gap-2">
                <div className="relative flex-1">
                  <Search
                    className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2"
                    strokeWidth={1.6}
                  />
                  <input
                    type="text"
                    value={busquedaReemplazo}
                    onChange={(e) => {
                      setBusquedaReemplazo(e.target.value);
                      setReemplazoPendienteProd(null);
                    }}
                    placeholder="Buscar producto o código..."
                    className="erp-input w-full pl-8 pr-3 h-8 text-[12px]"
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMostrarAdhocDrawer((prev) => !prev);
                    setReemplazoPendienteProd(null);
                  }}
                  className="erp-btn-secondary px-2.5 h-8 text-[11px] font-medium shrink-0"
                >
                  Fuera de planilla
                </button>
              </div>

              {mostrarAdhocDrawer ? (
                <div className="rounded-[10px] bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <input
                      type="text"
                      value={adhocNombre}
                      onChange={(e) => setAdhocNombre(e.target.value)}
                      placeholder="Nombre del producto"
                      className="erp-input col-span-2 px-2.5 h-8 text-[12px]"
                    />
                    <input
                      type="text"
                      value={adhocRubro}
                      onChange={(e) => setAdhocRubro(e.target.value)}
                      placeholder="Rubro"
                      className="erp-input px-2.5 h-8 text-[12px] uppercase"
                    />
                    <input
                      type="number"
                      min={0}
                      step="0.01"
                      value={adhocPrecio}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => setAdhocPrecio(e.target.value)}
                      placeholder="Precio neto ($)"
                      className="erp-input erp-num px-2.5 h-8 text-[12px]"
                    />
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <input
                      type="number"
                      min={1}
                      value={adhocCantidad}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => setAdhocCantidad(e.target.value)}
                      className="erp-input erp-num w-20 px-2.5 h-8 text-[12px]"
                    />
                    <button
                      type="button"
                      onClick={handleAgregarAdhocEnDrawer}
                      className="px-3 h-8 rounded-[10px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[12px] font-semibold"
                    >
                      Sumar artículo
                    </button>
                  </div>
                </div>
              ) : reemplazoPendienteProd ? (
                <div className="rounded-[10px] bg-black/[0.03] dark:bg-white/[0.04] p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                      {reemplazoPendienteProd.nombre}
                    </span>
                    <button
                      type="button"
                      onClick={() => setReemplazoPendienteProd(null)}
                      className="text-[11px] text-[#6E6E73] hover:underline"
                    >
                      Cambiar
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    {reemplazoPendienteProd.variantes.map((v) => (
                      <div key={v.codigo}>
                        <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                          {v.codigo} · {v.etiqueta}
                        </label>
                        <input
                          type="number"
                          min={0}
                          value={reemplazoVarsQty[v.codigo] ?? '0'}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) =>
                            setReemplazoVarsQty((prev) => ({
                              ...prev,
                              [v.codigo]: e.target.value
                            }))
                          }
                          className="erp-input erp-num w-full px-2.5 h-8 text-[12px]"
                        />
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-end gap-2">
                    {pedido.estadoEnvio === 'Pendiente' && (
                      <button
                        type="button"
                        onClick={() => handleConfirmarReemplazoVariantes(true)}
                        className="erp-btn-secondary px-3 h-8 text-[11.5px] font-medium"
                      >
                        Pendiente de talle
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleConfirmarReemplazoVariantes(false)}
                      className="px-3.5 h-8 rounded-[10px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] text-[12px] font-semibold"
                    >
                      Sumar al pedido
                    </button>
                  </div>
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto divide-y divide-black/[0.05] dark:divide-white/[0.06] rounded-[10px] border border-black/[0.06] dark:border-white/[0.08]">
                  {resultadosBusquedaReemplazo.length === 0 ? (
                    <div className="px-3 py-2.5 text-[11.5px] text-[#8E8E93]">
                      No hay productos con ese criterio.
                    </div>
                  ) : (
                    resultadosBusquedaReemplazo.map((prod) => (
                      <button
                        key={prod.idGrupo}
                        type="button"
                        onClick={() => handleSeleccionarReemplazoCatalogo(prod)}
                        className="w-full px-3 py-2 flex items-center justify-between gap-2 text-left hover:bg-black/[0.03] dark:hover:bg-white/[0.04]"
                      >
                        <div className="min-w-0">
                          <div className="font-medium text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                            {prod.nombre}
                          </div>
                          <div className="erp-num text-[10.5px] text-[#8E8E93] truncate">
                            {prod.variantes.map((v) => v.codigo).join(' / ')} · {prod.rubro}
                          </div>
                        </div>
                        <span className="erp-num text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA] shrink-0">
                          {formatARSCompacto(prod.precioNeto)} neto
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}

          {previewAjuste && (
            <div className="erp-surface rounded-[14px] p-4 space-y-3 text-[12px]">
              <div className="flex flex-wrap items-center justify-between gap-2 erp-num">
                <span className="text-[#6E6E73] dark:text-[#A1A1AA]">
                  Unidades: <strong>{totalUnidades} u.</strong> →{' '}
                  <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {previewAjuste.unidadesNuevas} u.
                  </strong>
                </span>
                <span>
                  Total: <span className="text-[#8E8E93]">{formatARS(pedido.totalFacturado)}</span>{' '}
                  →{' '}
                  <strong className="text-[#1D1D1F] dark:text-[#F5F5F7]">
                    {formatARS(previewAjuste.previewPedido.totalFacturado)}
                  </strong>
                </span>
              </div>

              {previewAjuste.saldoAFavor > 0.005 && (
                <div className="rounded-[10px] bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                  Saldo a favor del cliente: <strong>{formatARS(previewAjuste.saldoAFavor)}</strong>
                </div>
              )}

              {previewAjuste.diffCheque > 0.005 && (
                <div className="rounded-[10px] bg-amber-500/10 border border-amber-500/25 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                  Los cheques pendientes superan el saldo por{' '}
                  <strong>{formatARS(previewAjuste.diffCheque)}</strong>.
                </div>
              )}

              {pedido.incidenciaDeposito && esAdmin && (
                <label className="flex items-center gap-2 text-[11.5px] cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={resolverIncidenciaCheck}
                    onChange={(e) => setResolverIncidenciaCheck(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#1D1D1F] dark:accent-[#F4B6CE]"
                  />
                  <span>Marcar aviso de Depósito como resuelto</span>
                </label>
              )}

              {pedido.estadoEnvio !== 'Pendiente' && (
                <label className="flex items-center gap-2 text-[11.5px] text-amber-700 dark:text-amber-300 font-medium cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={confirmSobreDespachadoCheck}
                    onChange={(e) => setConfirmSobreDespachadoCheck(e.target.checked)}
                    className="w-4 h-4 rounded accent-amber-600"
                  />
                  <span>Confirmar ajuste sobre pedido {pedido.estadoEnvio}</span>
                </label>
              )}

              <div className="flex justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setEditandoArticulos(false);
                    setLineasEdicion([]);
                  }}
                  className="erp-btn-ghost px-3.5 h-8 text-[12px]"
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  disabled={
                    busyAjusteArticulos ||
                    !hayCambiosArticulos ||
                    lineasEdicion.length === 0 ||
                    (pedido.estadoEnvio !== 'Pendiente' && !confirmSobreDespachadoCheck)
                  }
                  onClick={() => void handleGuardarAjusteArticulos()}
                  className="px-4 h-8 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#111114] disabled:opacity-40"
                >
                  {busyAjusteArticulos ? 'Guardando...' : 'Guardar cambios'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Fiscal Footer (100% oculto para DEPOSITO — Zero-Leak) */}
      {!esDeposito && (
        <div className="erp-surface rounded-[14px] p-4 space-y-2 text-[12px] erp-num">
          <div className="flex items-center justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
            <span>Subtotal Neto</span>
            <span>{formatARS(pedido.subtotalNeto)}</span>
          </div>

          {(esAdmin && pedido.lineas.length > 0) || pedido.descuentoPorc > 0 ? (
            <div className="flex items-center justify-between gap-2 text-[#6E6E73] dark:text-[#A1A1AA]">
              <div className="flex items-center gap-2">
                <span>Descuento</span>
                {esAdmin && pedido.lineas.length > 0 ? (
                  <div className="erp-input inline-flex items-center gap-1 px-2 h-7">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      step="0.5"
                      aria-label="Descuento porcentual del pedido"
                      value={descuentoDraft}
                      onWheel={(e) => e.currentTarget.blur()}
                      onChange={(e) => setDescuentoDraft(e.target.value)}
                      onBlur={() => {
                        const val = Math.max(0, Math.min(100, parseFloat(descuentoDraft) || 0));
                        setDescuentoDraft(String(val));
                        if (val !== pedido.descuentoPorc) {
                          void onActualizarDescuento(val);
                        }
                      }}
                      className="erp-num w-11 text-right text-[11.5px] font-semibold bg-transparent focus:outline-none text-[#1D1D1F] dark:text-[#F5F5F7]"
                    />
                    <span className="text-[11px]">%</span>
                  </div>
                ) : (
                  <span>({pedido.descuentoPorc}%)</span>
                )}
              </div>
              <span>
                {pedido.montoDescuento > 0 ? `-${formatARS(pedido.montoDescuento)}` : formatARS(0)}
              </span>
            </div>
          ) : null}

          {pedido.descuentoPorc > 0 && (
            <div className="flex items-center justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
              <span>Base Imponible</span>
              <span>{formatARS(pedido.baseImponible)}</span>
            </div>
          )}

          <div className="flex items-center justify-between text-[#6E6E73] dark:text-[#A1A1AA]">
            <span>IVA 21%</span>
            <span>{formatARS(pedido.iva21)}</span>
          </div>

          <div className="flex items-center justify-between pt-2 border-t border-black/[0.06] dark:border-white/[0.08] font-semibold text-[14px] text-[#1D1D1F] dark:text-[#F5F5F7]">
            <span>Total Facturado</span>
            <span>{formatARS(pedido.totalFacturado)}</span>
          </div>
        </div>
      )}
    </div>
  );
}
