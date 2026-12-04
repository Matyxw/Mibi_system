'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search } from 'lucide-react';
import {
  actualizarTiendaConfigAction,
  guardarProductoTiendaAdminAction,
  listarCatalogoTiendaAdminAction
} from '@/app/actions/tienda-admin-actions';
import { formatARS } from '@/lib/finanzas';
import type {
  ModoAccesoTienda,
  ProductoTiendaDTO,
  TiendaConfigRecord,
  ToneStatus
} from '@/lib/types';
import { StatusPill } from './status-pill';

interface CatalogoTiendaTabsProps {
  modo: 'stock' | 'config';
  onCatalogoActualizado: () => Promise<void>;
  onNotify: (texto: string, tone?: ToneStatus) => void;
}

interface ProductoEditDraft {
  precioNeto: string;
  precioListaAnterior: string;
  publicadoTienda: boolean;
  destacado: boolean;
  novedad: boolean;
  minimoPorArticulo: string;
  descripcion: string;
  guiaTalles: string;
  stocks: Record<string, string>;
}

export function CatalogoTiendaTabs({
  modo,
  onCatalogoActualizado,
  onNotify
}: CatalogoTiendaTabsProps): React.JSX.Element {
  const [productos, setProductos] = useState<ProductoTiendaDTO[]>([]);
  const [config, setConfig] = useState<TiendaConfigRecord | null>(null);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [editGrupo, setEditGrupo] = useState<string | null>(null);
  const [draftProd, setDraftProd] = useState<ProductoEditDraft | null>(null);
  const [guardandoProd, setGuardandoProd] = useState(false);

  // Estado edición config
  const [modoAcceso, setModoAcceso] = useState<ModoAccesoTienda>('CERRADO_LINK_PRIVADO');
  const [autoAprobar, setAutoAprobar] = useState(true);
  const [minMonto, setMinMonto] = useState('300000');
  const [minUnidades, setMinUnidades] = useState('0');
  const [topeQr, setTopeQr] = useState('2500000');
  const [minutosReserva, setMinutosReserva] = useState('20');
  const [whatsappCom, setWhatsappCom] = useState('');
  const [emailCom, setEmailCom] = useState('');
  const [anunciosText, setAnunciosText] = useState('');
  const [chequesPlazoMax, setChequesPlazoMax] = useState('90');
  const [chequesCantMax, setChequesCantMax] = useState('6');
  const [chequesCuitDest, setChequesCuitDest] = useState('');
  const [chequesRazonDest, setChequesRazonDest] = useState('');
  const [chequesHorasAlerta, setChequesHorasAlerta] = useState('48');
  const [guardandoCfg, setGuardandoCfg] = useState(false);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await listarCatalogoTiendaAdminAction();
      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo cargar el catálogo tienda.', 'red');
        return;
      }
      setProductos(res.data.productos);
      const cfg = res.data.config;
      setConfig(cfg);
      setModoAcceso(cfg.modoAcceso);
      setAutoAprobar(cfg.autoAprobarPorInvitacion);
      setMinMonto(String(cfg.compraMinimaMontoNeto));
      setMinUnidades(String(cfg.compraMinimaUnidades));
      setTopeQr(String(cfg.topeQrTramo));
      setMinutosReserva(String(cfg.minutosReservaStock));
      setWhatsappCom(cfg.whatsappComercial);
      setEmailCom(cfg.emailComercial);
      setAnunciosText(cfg.barraAnuncios.join('\n'));
      setChequesPlazoMax(String(cfg.chequesPlazoMaxDias));
      setChequesCantMax(String(cfg.chequesCantidadMax));
      setChequesCuitDest(cfg.chequesCuitDestinatario);
      setChequesRazonDest(cfg.chequesRazonDestinatario);
      setChequesHorasAlerta(String(cfg.chequesHorasAlertaDemora));
    } catch {
      onNotify('Error de conexión al cargar el catálogo tienda. Intentá nuevamente.', 'red');
    } finally {
      setCargando(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return productos;
    return productos.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.idGrupo.toLowerCase().includes(q) ||
        p.rubro.toLowerCase().includes(q) ||
        p.variantes.some((v) => v.codigo.toLowerCase().includes(q))
    );
  }, [productos, busqueda]);

  const abrirEdicionProd = (p: ProductoTiendaDTO) => {
    if (editGrupo === p.idGrupo) {
      setEditGrupo(null);
      setDraftProd(null);
      return;
    }
    const stocks: Record<string, string> = {};
    for (const v of p.variantes) {
      stocks[v.codigo] = String(v.stockActual);
    }
    setEditGrupo(p.idGrupo);
    setDraftProd({
      precioNeto: String(p.precioNeto),
      precioListaAnterior: p.precioListaAnterior !== null ? String(p.precioListaAnterior) : '',
      publicadoTienda: p.publicadoTienda,
      destacado: p.destacado,
      novedad: p.novedad,
      minimoPorArticulo: String(p.minimoPorArticulo),
      descripcion: p.descripcion,
      guiaTalles: p.guiaTalles,
      stocks
    });
  };

  const handleGuardarProd = async (p: ProductoTiendaDTO) => {
    if (!draftProd || guardandoProd) return;
    setGuardandoProd(true);
    try {
      const precioNetoNum = Number(draftProd.precioNeto);
      const listaAntStr = draftProd.precioListaAnterior.trim();
      const listaAntVal = listaAntStr === '' ? null : Number(listaAntStr);

      const res = await guardarProductoTiendaAdminAction({
        idGrupo: p.idGrupo,
        precioNeto: Number.isFinite(precioNetoNum) ? precioNetoNum : p.precioNeto,
        precioListaAnterior: listaAntVal,
        publicadoTienda: draftProd.publicadoTienda,
        destacado: draftProd.destacado,
        novedad: draftProd.novedad,
        minimoPorArticulo: Math.max(1, Math.trunc(Number(draftProd.minimoPorArticulo) || 1)),
        descripcion: draftProd.descripcion,
        guiaTalles: draftProd.guiaTalles,
        variantesStock: p.variantes.map((v) => ({
          codigo: v.codigo,
          stockActual: Math.max(0, Math.trunc(Number(draftProd.stocks[v.codigo] ?? v.stockActual) || 0))
        }))
      });

      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo actualizar el producto.', 'red');
        return;
      }

      setProductos((prev) => prev.map((x) => (x.idGrupo === p.idGrupo ? res.data! : x)));
      setEditGrupo(null);
      setDraftProd(null);
      onNotify(`Stock y ficha de ${p.nombre} actualizados.`, 'green');
      await onCatalogoActualizado();
    } catch {
      onNotify('Error de conexión al guardar el producto. Intentá nuevamente.', 'red');
    } finally {
      setGuardandoProd(false);
    }
  };

  const handleGuardarConfig = async (ev: React.FormEvent<HTMLFormElement>) => {
    ev.preventDefault();
    if (guardandoCfg) return;
    setGuardandoCfg(true);
    try {
      const res = await actualizarTiendaConfigAction({
        modoAcceso,
        autoAprobarPorInvitacion: autoAprobar,
        compraMinimaMontoNeto: Math.max(0, Number(minMonto) || 0),
        compraMinimaUnidades: Math.max(0, Math.trunc(Number(minUnidades) || 0)),
        topeQrTramo: Math.max(1000, Number(topeQr) || 2500000),
        minutosReservaStock: Math.max(5, Math.min(120, Math.trunc(Number(minutosReserva) || 30))),
        whatsappComercial: whatsappCom.trim(),
        emailComercial: emailCom.trim(),
        barraAnuncios: anunciosText
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean),
        chequesPlazoMaxDias: Math.max(1, Math.min(365, Math.trunc(Number(chequesPlazoMax) || 90))),
        chequesCantidadMax: Math.max(1, Math.min(12, Math.trunc(Number(chequesCantMax) || 6))),
        chequesCuitDestinatario: chequesCuitDest.trim(),
        chequesRazonDestinatario: chequesRazonDest.trim(),
        chequesHorasAlertaDemora: Math.max(1, Math.min(720, Math.trunc(Number(chequesHorasAlerta) || 48)))
      });

      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo guardar la configuración.', 'red');
        return;
      }

      setConfig(res.data);
      onNotify('Parámetros comerciales de la Tienda Mayorista guardados.', 'green');
    } catch {
      onNotify('Error de conexión al guardar la configuración. Intentá nuevamente.', 'red');
    } finally {
      setGuardandoCfg(false);
    }
  };

  if (cargando) {
    return <div className="py-10 text-center text-xs text-zinc-400">Cargando catálogo tienda...</div>;
  }

  if (modo === 'config' && config) {
    return (
      <form
        onSubmit={(e) => void handleGuardarConfig(e)}
        className="space-y-4 text-xs bg-[#FAFAFA] dark:bg-[#1B1B1F] rounded-2xl border border-zinc-200/80 dark:border-[#26262B] p-4"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Visibilidad de la tienda pública
            </label>
            <select
              value={modoAcceso}
              onChange={(e) => setModoAcceso(e.target.value as ModoAccesoTienda)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
            >
              <option value="CERRADO_LINK_PRIVADO">
                Cerrado exclusivo (solo clientes logueados o con invitación)
              </option>
              <option value="CATALOGO_SIN_PRECIOS">
                Catálogo visible sin precios para visitantes
              </option>
            </select>
          </div>

          <div className="flex items-end pb-2">
            <label className="inline-flex items-center gap-2 cursor-pointer text-[#111111] dark:text-[#F4F4F5]">
              <input
                type="checkbox"
                checked={autoAprobar}
                onChange={(e) => setAutoAprobar(e.target.checked)}
                className="w-4 h-4 accent-zinc-900 dark:accent-[#F4B6CE]"
              />
              <span>Auto-aprobar altas desde Link Privado de WhatsApp</span>
            </label>
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Compra mínima neta (ARS)
            </label>
            <input
              type="number"
              min={0}
              value={minMonto}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => setMinMonto(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Compra mínima en unidades (0 = sin tope)
            </label>
            <input
              type="number"
              min={0}
              value={minUnidades}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => setMinUnidades(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Tope por tramo QR (ARS)
            </label>
            <input
              type="number"
              min={1000}
              value={topeQr}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => setTopeQr(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Reserva de stock online (minutos)
            </label>
            <input
              type="number"
              min={5}
              max={120}
              value={minutosReserva}
              onWheel={(e) => e.currentTarget.blur()}
              onChange={(e) => setMinutosReserva(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              WhatsApp comercial (sin +)
            </label>
            <input
              type="text"
              value={whatsappCom}
              onChange={(e) => setWhatsappCom(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
            />
          </div>

          <div>
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Email comercial
            </label>
            <input
              type="email"
              value={emailCom}
              onChange={(e) => setEmailCom(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
            />
          </div>

          <div className="sm:col-span-2">
            <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
              Mensajes barra superior (1 anuncio por línea)
            </label>
            <textarea
              rows={3}
              value={anunciosText}
              onChange={(e) => setAnunciosText(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
            />
          </div>

          <div className="sm:col-span-2 pt-3 border-t border-zinc-200/80 dark:border-[#26262B] space-y-3">
            <h4 className="text-xs font-semibold text-[#111111] dark:text-[#F4F4F5]">
              Reglas de Cheques y ECHEQs en Tienda (clientes habilitados)
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Plazo máximo global (días)
                </label>
                <input
                  type="number"
                  min={1}
                  max={365}
                  value={chequesPlazoMax}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setChequesPlazoMax(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Máximo de cheques por pedido
                </label>
                <input
                  type="number"
                  min={1}
                  max={12}
                  value={chequesCantMax}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setChequesCantMax(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Alerta por demora (horas)
                </label>
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={chequesHorasAlerta}
                  onWheel={(e) => e.currentTarget.blur()}
                  onChange={(e) => setChequesHorasAlerta(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                />
              </div>
              <div>
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  CUIT destinatario ECHEQ
                </label>
                <input
                  type="text"
                  value={chequesCuitDest}
                  onChange={(e) => setChequesCuitDest(e.target.value)}
                  placeholder="30-..."
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                  Razón social / A la orden de
                </label>
                <input
                  type="text"
                  value={chequesRazonDest}
                  onChange={(e) => setChequesRazonDest(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={guardandoCfg}
            className="px-4 py-2 rounded-full bg-zinc-900 text-white font-medium hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white disabled:opacity-50"
          >
            {guardandoCfg ? 'Guardando...' : 'Guardar configuración tienda'}
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className="space-y-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="relative flex-1 max-w-sm">
          <Search className="w-3.5 h-3.5 text-zinc-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            placeholder="Buscar artículo, código o rubro..."
            className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[#111111] dark:text-[#F4F4F5]"
          />
        </div>
        <button
          type="button"
          onClick={() => void cargar()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-zinc-200 dark:border-[#2E2E35] text-zinc-600 dark:text-zinc-300"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          Refrescar ({productos.length})
        </button>
      </div>

      <div className="border border-zinc-200/80 dark:border-[#26262B] rounded-xl divide-y divide-zinc-200/60 dark:divide-[#26262B]">
        {filtrados.map((p) => {
          const dispTotal = p.variantes.reduce(
            (acc, v) => acc + Math.max(0, v.stockActual - v.stockReservado),
            0
          );
          const editando = editGrupo === p.idGrupo && draftProd !== null;

          return (
            <div key={p.idGrupo} className="p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-mono font-semibold text-zinc-600 dark:text-zinc-300">
                      {p.idGrupo}
                    </span>
                    <span className="font-semibold text-[#111111] dark:text-[#F4F4F5] truncate">
                      {p.nombre}
                    </span>
                    <StatusPill tone={p.publicadoTienda ? 'green' : 'neutral'}>
                      {p.publicadoTienda ? 'Publicado' : 'Oculto'}
                    </StatusPill>
                    {p.destacado && <StatusPill tone="ink">Destacado</StatusPill>}
                    {p.novedad && <StatusPill tone="amber">Nuevo</StatusPill>}
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400 tabular-nums mt-0.5">
                    {p.rubro} · {p.variantes.length} variantes · Stock libre: {dispTotal} u.
                  </p>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="font-semibold text-[#111111] dark:text-[#F4F4F5] tabular-nums">
                    {formatARS(p.precioNeto)}
                  </span>
                  <button
                    type="button"
                    onClick={() => abrirEdicionProd(p)}
                    className="px-3 py-1 rounded-full border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#1B1B1F] text-[11px] font-medium"
                  >
                    {editando ? 'Cerrar' : 'Stock / Ficha'}
                  </button>
                </div>
              </div>

              {editando && draftProd && (
                <div className="p-3.5 rounded-xl bg-[#FAFAFA] dark:bg-[#1B1B1F] border border-zinc-200/80 dark:border-[#26262B] space-y-3">
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                        Precio neto
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={draftProd.precioNeto}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) =>
                          setDraftProd({ ...draftProd, precioNeto: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                        Precio anterior (opcional)
                      </label>
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={draftProd.precioListaAnterior}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) =>
                          setDraftProd({ ...draftProd, precioListaAnterior: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                        Mínimo por artículo
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={draftProd.minimoPorArticulo}
                        onWheel={(e) => e.currentTarget.blur()}
                        onChange={(e) =>
                          setDraftProd({ ...draftProd, minimoPorArticulo: e.target.value })
                        }
                        className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] tabular-nums"
                      />
                    </div>

                    <div className="flex flex-col justify-center gap-1 pt-2">
                      <label className="inline-flex items-center gap-1.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={draftProd.publicadoTienda}
                          onChange={(e) =>
                            setDraftProd({ ...draftProd, publicadoTienda: e.target.checked })
                          }
                          className="accent-zinc-900 dark:accent-[#F4B6CE]"
                        />
                        <span>Publicado en tienda</span>
                      </label>
                      <div className="flex gap-3">
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftProd.destacado}
                            onChange={(e) =>
                              setDraftProd({ ...draftProd, destacado: e.target.checked })
                            }
                            className="accent-zinc-900 dark:accent-[#F4B6CE]"
                          />
                          <span>Destacado</span>
                        </label>
                        <label className="inline-flex items-center gap-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={draftProd.novedad}
                            onChange={(e) =>
                              setDraftProd({ ...draftProd, novedad: e.target.checked })
                            }
                            className="accent-zinc-900 dark:accent-[#F4B6CE]"
                          />
                          <span>Nuevo</span>
                        </label>
                      </div>
                    </div>
                  </div>

                  <div>
                    <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400 mb-1.5">
                      Stock por talle / variante
                    </p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                      {p.variantes.map((v) => (
                        <div
                          key={v.codigo}
                          className="p-2 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417]"
                        >
                          <div className="flex justify-between text-[11px] mb-1">
                            <span className="font-medium">{v.etiqueta}</span>
                            <span className="text-zinc-400 tabular-nums">
                              Res: {v.stockReservado}
                            </span>
                          </div>
                          <input
                            type="number"
                            min={v.stockReservado}
                            value={draftProd.stocks[v.codigo] ?? String(v.stockActual)}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setDraftProd({
                                ...draftProd,
                                stocks: { ...draftProd.stocks, [v.codigo]: e.target.value }
                              })
                            }
                            className="w-full px-2 py-1 rounded border border-zinc-200 dark:border-[#2E2E35] bg-[#FAFAFA] dark:bg-[#1B1B1F] tabular-nums"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="button"
                      disabled={guardandoProd}
                      onClick={() => void handleGuardarProd(p)}
                      className="px-4 py-1.5 rounded-full bg-zinc-900 text-white font-medium hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white disabled:opacity-50"
                    >
                      {guardandoProd ? 'Guardando...' : 'Guardar cambios'}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
