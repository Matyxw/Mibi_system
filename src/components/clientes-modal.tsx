'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  Check,
  Copy,
  KeyRound,
  Link2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Store,
  X
} from 'lucide-react';
import {
  actualizarClienteAdminAction,
  listarClientesAdminAction,
  rotarTokenInvitacionAction,
  toggleInvitacionActivaAction
} from '@/app/actions/tienda-admin-actions';
import type { ClienteAdminDTO } from '@/lib/dal/clientes';
import { formatARS } from '@/lib/finanzas';
import type { EstadoCuentaCliente, TiendaConfigRecord, ToneStatus } from '@/lib/types';
import { StatusPill } from './status-pill';
import { SegmentedControl } from './ui/segmented-control';

interface ClientesModalProps {
  onClose: () => void;
  onNotify: (texto: string, tone?: ToneStatus) => void;
}

interface ClienteDraft {
  descuentoPorc: string;
  permiteCuentaCorriente: boolean;
  permiteCheques: boolean;
  plazoMaxChequesDias: string;
  estadoCuenta: EstadoCuentaCliente;
  notasInternas: string;
}

export function ClientesModal({ onClose, onNotify }: ClientesModalProps): React.JSX.Element {
  const router = useRouter();
  const [clientes, setClientes] = useState<ClienteAdminDTO[]>([]);
  const [config, setConfig] = useState<TiendaConfigRecord | null>(null);
  const [cargando, setCargando] = useState(true);
  const [busqueda, setBusqueda] = useState('');
  const [confirmRotar, setConfirmRotar] = useState(false);
  const [rotando, setRotando] = useState(false);
  const [cambiandoActiva, setCambiandoActiva] = useState(false);
  const [copiadoLink, setCopiadoLink] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [draft, setDraft] = useState<ClienteDraft | null>(null);
  const [guardandoId, setGuardandoId] = useState<string | null>(null);
  const [tiendaPublicBaseUrl, setTiendaPublicBaseUrl] = useState<{
    origin: string;
    usesTiendaHost: boolean;
  } | null>(null);
  const copiadoTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
      if (copiadoTimerRef.current !== null) {
        window.clearTimeout(copiadoTimerRef.current);
        copiadoTimerRef.current = null;
      }
    };
  }, []);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const res = await listarClientesAdminAction();
      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudieron cargar los clientes.', 'red');
        return;
      }
      setClientes(res.data.clientes);
      setConfig(res.data.config);
      setTiendaPublicBaseUrl(res.data.tiendaPublicBaseUrl ?? null);
    } catch {
      onNotify('Error de conexión al cargar clientes. Intentá nuevamente.', 'red');
    } finally {
      setCargando(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const linkInvitacion = useMemo(() => {
    if (!config) return '';
    if (tiendaPublicBaseUrl) {
      const path = tiendaPublicBaseUrl.usesTiendaHost
        ? `/invitacion/${config.tokenInvitacionMayorista}`
        : `/tienda/invitacion/${config.tokenInvitacionMayorista}`;
      return `${tiendaPublicBaseUrl.origin}${path}`;
    }
    const origin =
      typeof window !== 'undefined' ? window.location.origin : 'https://tienda.mibi.com.ar';
    return `${origin}/tienda/invitacion/${config.tokenInvitacionMayorista}`;
  }, [config, tiendaPublicBaseUrl]);

  const handleCopiarLink = async () => {
    if (cargando || !linkInvitacion) return;
    try {
      await navigator.clipboard.writeText(linkInvitacion);
      setCopiadoLink(true);
      onNotify('Link privado de invitación copiado al portapapeles.', 'green');
      if (copiadoTimerRef.current !== null) {
        window.clearTimeout(copiadoTimerRef.current);
      }
      copiadoTimerRef.current = window.setTimeout(() => {
        setCopiadoLink(false);
        copiadoTimerRef.current = null;
      }, 2000);
    } catch {
      onNotify('No se pudo copiar automáticamente. Copialo desde el recuadro.', 'amber');
    }
  };

  const handleToggleActiva = async () => {
    if (!config || cambiandoActiva) return;
    setCambiandoActiva(true);
    try {
      const res = await toggleInvitacionActivaAction(!config.invitacionActiva);
      if (!res.ok || res.data === undefined) {
        onNotify(res.error ?? 'No se pudo cambiar el estado del link.', 'red');
        return;
      }
      setConfig((prev) => (prev ? { ...prev, invitacionActiva: res.data! } : prev));
      router.refresh();
      onNotify(
        res.data ? 'Invitaciones mayoristas activadas.' : 'Invitaciones mayoristas pausadas.',
        res.data ? 'green' : 'amber'
      );
    } catch {
      onNotify('Error de conexión al actualizar el estado del link. Intentá nuevamente.', 'red');
    } finally {
      setCambiandoActiva(false);
    }
  };

  const handleRotarLink = async () => {
    if (rotando) return;
    setRotando(true);
    try {
      const res = await rotarTokenInvitacionAction();
      setConfirmRotar(false);
      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo rotar el link privado.', 'red');
        return;
      }
      setConfig((prev) => (prev ? { ...prev, tokenInvitacionMayorista: res.data! } : prev));
      router.refresh();
      onNotify('Link privado rotado. El enlace anterior dejó de ser válido.', 'green');
    } catch {
      onNotify('Error de conexión al rotar el link privado. Intentá nuevamente.', 'red');
    } finally {
      setRotando(false);
    }
  };

  const abrirEdicion = (c: ClienteAdminDTO) => {
    if (editId === c.id) {
      setEditId(null);
      setDraft(null);
      return;
    }
    setEditId(c.id);
    setDraft({
      descuentoPorc: String(c.descuentoPorc),
      permiteCuentaCorriente: c.permiteCuentaCorriente,
      permiteCheques: c.permiteCheques,
      plazoMaxChequesDias:
        c.plazoMaxChequesDias !== null && c.plazoMaxChequesDias !== undefined
          ? String(c.plazoMaxChequesDias)
          : '',
      estadoCuenta: c.estadoCuenta,
      notasInternas: c.notasInternas
    });
  };

  const handleGuardarCliente = async (c: ClienteAdminDTO) => {
    if (!draft || guardandoId) return;
    const descNum = Math.max(0, Math.min(100, Number(draft.descuentoPorc) || 0));
    const plazoTrim = draft.plazoMaxChequesDias.trim();
    const plazoNum = plazoTrim
      ? Math.max(1, Math.min(365, Math.trunc(Number(plazoTrim) || 0)))
      : null;
    setGuardandoId(c.id);
    try {
      const res = await actualizarClienteAdminAction(c.id, {
        descuentoPorc: descNum,
        permiteCuentaCorriente: draft.permiteCuentaCorriente,
        permiteCheques: draft.permiteCheques,
        plazoMaxChequesDias: plazoNum,
        estadoCuenta: draft.estadoCuenta,
        notasInternas: draft.notasInternas
      });

      if (!res.ok || !res.data) {
        onNotify(res.error ?? 'No se pudo guardar el cliente.', 'red');
        return;
      }

      setClientes((prev) => prev.map((x) => (x.id === c.id ? res.data! : x)));
      setEditId(null);
      setDraft(null);
      onNotify(`Cuenta comercial de ${c.nombreFantasia} actualizada.`, 'green');
    } catch {
      onNotify('Error de conexión al guardar el cliente. Intentá nuevamente.', 'red');
    } finally {
      setGuardandoId(null);
    }
  };

  const clientesFiltrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return clientes;
    return clientes.filter(
      (c) =>
        c.razonSocial.toLowerCase().includes(q) ||
        c.nombreFantasia.toLowerCase().includes(q) ||
        c.cuit.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q)
    );
  }, [clientes, busqueda]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 dark:bg-black/65 px-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Clientes mayoristas y link privado"
        onClick={(e) => e.stopPropagation()}
        className="erp-popover w-full max-w-4xl rounded-[18px] p-6 space-y-5 max-h-[90vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Store className="w-4 h-4 text-zinc-700 dark:text-zinc-300" strokeWidth={1.5} />
            <div>
              <h2 className="text-sm font-semibold text-[#111111] dark:text-[#F4F4F5]">
                Clientes Mayoristas y Acceso Tienda ({clientes.length})
              </h2>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Link privado por WhatsApp, descuentos comerciales por cuenta y Cuenta Corriente.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-[#F4F4F5]"
            aria-label="Cerrar clientes mayoristas"
          >
            <X className="w-4 h-4" strokeWidth={1.5} />
          </button>
        </div>

        {/* Tarjeta Apple Settings Link Privado */}
        {config && (
          <div className="erp-surface rounded-[14px] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
                <span className="text-[12.5px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                  Link Privado de Invitación Mayorista
                </span>
                <StatusPill tone={config.invitacionActiva ? 'green' : 'amber'}>
                  {config.invitacionActiva ? 'Activo' : 'Pausado'}
                </StatusPill>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={cargando || !linkInvitacion}
                  onClick={() => void handleCopiarLink()}
                  className="inline-flex items-center gap-1.5 px-3 h-8 rounded-[10px] text-[12px] font-semibold bg-[#1D1D1F] text-white hover:bg-[#333336] dark:bg-[#F5F5F7] dark:text-[#111114] dark:hover:bg-white disabled:opacity-50"
                >
                  {copiadoLink ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiadoLink ? 'Copiado' : 'Copiar link'}
                </button>

                <button
                  type="button"
                  disabled={cambiandoActiva}
                  onClick={() => void handleToggleActiva()}
                  className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium"
                >
                  {config.invitacionActiva ? (
                    <>
                      <Pause className="w-3.5 h-3.5" /> Pausar
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" /> Activar
                    </>
                  )}
                </button>

                {!confirmRotar ? (
                  <button
                    type="button"
                    onClick={() => setConfirmRotar(true)}
                    className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-8 text-[12px] font-medium"
                  >
                    <KeyRound className="w-3.5 h-3.5" /> Rotar link
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 bg-red-500/10 border border-red-500/25 rounded-[10px] px-2.5 h-8 text-[11px]">
                    <span className="text-red-700 dark:text-red-300 font-medium">
                      ¿Invalidar link anterior?
                    </span>
                    <button
                      type="button"
                      disabled={rotando}
                      onClick={() => void handleRotarLink()}
                      className="font-semibold text-red-700 dark:text-red-300 underline"
                    >
                      {rotando ? 'Rotando...' : 'Sí, rotar'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmRotar(false)}
                      className="text-[#6E6E73] dark:text-[#A1A1AA]"
                    >
                      Cancelar
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="erp-input px-3 py-2 text-[11.5px] font-mono text-[#6E6E73] dark:text-[#A1A1AA] break-all select-all">
              {linkInvitacion}
            </div>
          </div>
        )}

        {/* Buscador */}
        <div className="flex items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-3.5 h-3.5 text-[#8E8E93] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
              placeholder="Buscar por comercio, razón social, CUIT o email..."
              className="erp-input w-full pl-8 pr-3 h-9 text-[12px]"
            />
          </div>
          <button
            type="button"
            onClick={() => void cargar()}
            className="erp-btn-secondary inline-flex items-center gap-1.5 px-3 h-9 text-[12px] font-medium shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Actualizar
          </button>
        </div>

        {/* Listado de clientes sereno */}
        {cargando ? (
          <div className="py-10 text-center text-xs text-[#8E8E93]">Cargando clientes...</div>
        ) : clientesFiltrados.length === 0 ? (
          <div className="erp-surface py-10 text-center text-xs text-[#8E8E93] rounded-[14px]">
            {clientes.length === 0
              ? 'Todavía no se registró ningún cliente mayorista con el link privado.'
              : 'No hay clientes que coincidan con la búsqueda.'}
          </div>
        ) : (
          <div className="erp-surface rounded-[14px] divide-y divide-black/[0.05] dark:divide-white/[0.06] overflow-hidden">
            {clientesFiltrados.map((c) => {
              const editando = editId === c.id && draft !== null;
              const dotClass =
                c.estadoCuenta === 'APROBADO'
                  ? 'bg-emerald-500'
                  : c.estadoCuenta === 'PENDIENTE'
                    ? 'bg-amber-500'
                    : 'bg-red-500';
              const metaCondiciones = [
                c.descuentoPorc > 0 ? `-${c.descuentoPorc}%` : null,
                c.permiteCuentaCorriente ? 'Cta. Cte.' : null,
                c.permiteCheques
                  ? `Cheques${c.plazoMaxChequesDias ? ` (${c.plazoMaxChequesDias}d)` : ''}`
                  : null
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <div key={c.id} className="px-4 py-3.5 space-y-3 text-xs">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-[13px] text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {c.nombreFantasia}
                        </span>
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
                          <span className={`w-1.5 h-1.5 rounded-full ${dotClass}`} />
                          {c.estadoCuenta}
                        </span>
                        {metaCondiciones && (
                          <span className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] erp-num">
                            · {metaCondiciones}
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-[#8E8E93] dark:text-[#71717A] erp-num truncate">
                        {c.razonSocial} · CUIT {c.cuit} · {c.email} · {c.localidad}, {c.provincia}
                      </p>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right erp-num">
                        <p className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
                          {formatARS(c.totalComprado)}
                        </p>
                        <p className="text-[11px] text-[#8E8E93] dark:text-[#71717A]">
                          {c.cantidadPedidos} {c.cantidadPedidos === 1 ? 'pedido' : 'pedidos'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => abrirEdicion(c)}
                        className="erp-btn-secondary px-3 h-7 text-[11.5px] font-medium"
                      >
                        {editando ? 'Cerrar' : 'Configurar'}
                      </button>
                    </div>
                  </div>

                  {editando && draft && (
                    <div className="pt-3 border-t border-black/[0.06] dark:border-white/[0.08] bg-black/[0.02] dark:bg-white/[0.03] rounded-[12px] p-3.5 grid grid-cols-1 sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2">
                        <span className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                          Estado comercial
                        </span>
                        <SegmentedControl<EstadoCuentaCliente>
                          value={draft.estadoCuenta}
                          onChange={(val) => setDraft({ ...draft, estadoCuenta: val })}
                          ariaLabel="Estado comercial del cliente"
                          size="xs"
                          fullWidth
                          options={[
                            { value: 'APROBADO', label: 'Aprobado' },
                            { value: 'PENDIENTE', label: 'Pendiente' },
                            { value: 'SUSPENDIDO', label: 'Suspendido' }
                          ]}
                        />
                      </div>

                      <div>
                        <label className="block text-[11px] text-[#6E6E73] dark:text-[#A1A1AA] mb-1">
                          Descuento comercial (%)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={100}
                          step={0.5}
                          value={draft.descuentoPorc}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => setDraft({ ...draft, descuentoPorc: e.target.value })}
                          className="erp-input erp-num w-full px-2.5 h-8 text-[12px]"
                        />
                      </div>

                      <div className="flex flex-col justify-end gap-1.5 pb-0.5">
                        <label className="inline-flex items-center gap-2 cursor-pointer text-[#1D1D1F] dark:text-[#F5F5F7]">
                          <input
                            type="checkbox"
                            checked={draft.permiteCuentaCorriente}
                            onChange={(e) =>
                              setDraft({ ...draft, permiteCuentaCorriente: e.target.checked })
                            }
                            className="w-4 h-4 accent-[#1D1D1F] dark:accent-[#F4B6CE]"
                          />
                          <span>Cuenta Corriente</span>
                        </label>
                        <label className="inline-flex items-center gap-2 cursor-pointer text-[#1D1D1F] dark:text-[#F5F5F7]">
                          <input
                            type="checkbox"
                            checked={draft.permiteCheques}
                            onChange={(e) =>
                              setDraft({ ...draft, permiteCheques: e.target.checked })
                            }
                            className="w-4 h-4 accent-[#1D1D1F] dark:accent-[#F4B6CE]"
                          />
                          <span>Cheques / ECHEQs</span>
                        </label>
                      </div>

                      {draft.permiteCheques && (
                        <div>
                          <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                            Plazo máx. cheques (días, vacío = global)
                          </label>
                          <input
                            type="number"
                            min={1}
                            max={365}
                            value={draft.plazoMaxChequesDias}
                            onWheel={(e) => e.currentTarget.blur()}
                            onChange={(e) =>
                              setDraft({ ...draft, plazoMaxChequesDias: e.target.value })
                            }
                            placeholder={config ? `${config.chequesPlazoMaxDias} (global)` : '90'}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5] tabular-nums"
                          />
                        </div>
                      )}

                      <div className="flex items-end justify-end">
                        <button
                          type="button"
                          disabled={guardandoId === c.id}
                          onClick={() => void handleGuardarCliente(c)}
                          className="px-4 py-1.5 rounded-full bg-zinc-900 text-white font-medium hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-950 dark:hover:bg-white disabled:opacity-50"
                        >
                          {guardandoId === c.id ? 'Guardando...' : 'Guardar cambios'}
                        </button>
                      </div>

                      <div className="sm:col-span-4">
                        <label className="block text-[11px] text-zinc-500 dark:text-zinc-400 mb-1">
                          Notas internas (solo Administración)
                        </label>
                        <input
                          type="text"
                          value={draft.notasInternas}
                          onChange={(e) => setDraft({ ...draft, notasInternas: e.target.value })}
                          placeholder="Condiciones especiales, referencias comerciales..."
                          className="w-full px-2.5 py-1.5 rounded-lg border border-zinc-200 dark:border-[#2E2E35] bg-white dark:bg-[#141417] text-[#111111] dark:text-[#F4F4F5]"
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
