'use client';

import { useMemo, type RefObject } from 'react';
import {
  ChevronDown,
  Download,
  FileSpreadsheet,
  Keyboard,
  LogOut,
  Plus,
  Upload,
  Users
} from 'lucide-react';
import {
  rolUsuarioToLabel,
  type SessionUser,
  type VistaActiva
} from '@/lib/types';
import { MibiLogo } from './mibi-logo';
import { ThemeToggle } from './theme-toggle';
import { SegmentedControl, type SegmentedOption } from './ui/segmented-control';

export type NavAreaActiva = 'pedidos' | 'tesoreria' | 'guias' | 'catalogo' | 'clientes';

interface ErpTopbarProps {
  session: SessionUser;
  esAdmin: boolean;
  esDeposito: boolean;
  isLocalDev: boolean;
  vista: VistaActiva;
  activeArea: NavAreaActiva;
  hayBorradorSinGuardar: boolean;
  hayPedidosParaExportar: boolean;
  menuAbierto: 'planillas' | 'cuenta' | null;
  setMenuAbierto: (
    next:
      | 'planillas'
      | 'cuenta'
      | null
      | ((prev: 'planillas' | 'cuenta' | null) => 'planillas' | 'cuenta' | null)
  ) => void;
  headerMenusRef: RefObject<HTMLDivElement | null>;
  onSelectArea: (area: NavAreaActiva) => void;
  onNuevoPedido: () => void;
  onExportarTablero: () => void;
  onImportarPlanilla: () => void;
  onAbrirEquipo: () => void;
  onAbrirAtajos: () => void;
  onLogout: () => void;
}

const getInitials = (nombre: string): string => {
  const parts = nombre.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'M';
  if (parts.length === 1) return parts[0]!.slice(0, 2).toUpperCase();
  return `${parts[0]![0] ?? ''}${parts[1]![0] ?? ''}`.toUpperCase();
};

export function ErpTopbar({
  session,
  esAdmin,
  esDeposito,
  isLocalDev,
  vista,
  activeArea,
  hayBorradorSinGuardar,
  hayPedidosParaExportar,
  menuAbierto,
  setMenuAbierto,
  headerMenusRef,
  onSelectArea,
  onNuevoPedido,
  onExportarTablero,
  onImportarPlanilla,
  onAbrirEquipo,
  onAbrirAtajos,
  onLogout
}: ErpTopbarProps) {
  const navOptions = useMemo<ReadonlyArray<SegmentedOption<NavAreaActiva>>>(() => {
    if (esDeposito) {
      return [
        { value: 'pedidos', label: 'Pedidos' },
        { value: 'guias', label: 'Guías' }
      ];
    }
    const items: SegmentedOption<NavAreaActiva>[] = [{ value: 'pedidos', label: 'Pedidos' }];
    if (esAdmin) {
      items.push({ value: 'tesoreria', label: 'Tesorería' });
    }
    items.push({ value: 'guias', label: 'Guías' });
    items.push({ value: 'catalogo', label: 'Catálogo' });
    if (esAdmin) {
      items.push({ value: 'clientes', label: 'Clientes' });
    }
    return items;
  }, [esAdmin, esDeposito]);

  const currentAreaValue: NavAreaActiva = vista === 'nuevo' ? 'pedidos' : activeArea;

  return (
    <>
      <div className="h-[2px] w-full bg-[#F4B6CE] dark:bg-[#F4B6CE]/85" />
      <header className="sticky top-0 z-30 bg-[#F5F5F7]/90 dark:bg-[#09090B]/90 backdrop-blur-xl border-b border-black/[0.08] dark:border-white/[0.08]">
        <div className="max-w-7xl mx-auto h-[56px] px-3.5 sm:px-6 flex items-center justify-between gap-2.5">
          {/* Izquierda: Logo + punto discreto de sincronización */}
          <div className="flex items-center gap-2 min-w-0 shrink-0">
            <button
              type="button"
              onClick={() => onSelectArea('pedidos')}
              className="inline-flex items-center rounded-[8px] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
              aria-label="Ir al tablero de pedidos"
            >
              <MibiLogo width={58} variant="pink" />
            </button>
            {esDeposito ? (
              <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium bg-black/[0.05] text-[#6E6E73] dark:bg-white/[0.08] dark:text-[#A1A1AA] whitespace-nowrap">
                Depósito
              </span>
            ) : (
              <span
                className={`hidden sm:inline-block w-[7px] h-[7px] rounded-full shrink-0 ${
                  isLocalDev ? 'bg-amber-400' : 'bg-emerald-500'
                }`}
                title={
                  isLocalDev ? 'Entorno local · Sincronizado' : 'Nube privada · Sincronizado'
                }
                aria-label={isLocalDev ? 'Entorno local' : 'Nube privada'}
              />
            )}
          </div>

          {/* Centro desktop: Navegación plana 1-clic */}
          <div className="hidden md:flex items-center justify-center">
            <SegmentedControl<NavAreaActiva>
              value={currentAreaValue}
              onChange={onSelectArea}
              options={navOptions}
              ariaLabel="Áreas del sistema"
              size="sm"
            />
          </div>

          {/* Derecha: + Nuevo pedido, Planillas (Excel), ThemeToggle y Cuenta */}
          <div ref={headerMenusRef} className="flex items-center gap-1.5 sm:gap-2 relative shrink-0">
            {!esDeposito && (
              <button
                type="button"
                onClick={onNuevoPedido}
                className={`inline-flex items-center gap-1.5 h-8 px-2.5 sm:px-3.5 rounded-[10px] text-[12px] font-semibold whitespace-nowrap shrink-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
                  vista === 'nuevo'
                    ? 'bg-[#E05279] text-white shadow-[0_1px_2px_rgba(224,82,121,0.3)]'
                    : 'bg-[#1D1D1F] hover:bg-[#333336] text-white dark:bg-[#F5F5F7] dark:hover:bg-white dark:text-[#09090B]'
                }`}
              >
                <Plus className="w-3.5 h-3.5 shrink-0" strokeWidth={2} />
                <span className="hidden min-[420px]:inline">Nuevo pedido</span>
                <span className="min-[420px]:hidden">Nuevo</span>
                {hayBorradorSinGuardar && (
                  <span
                    className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0"
                    title="Borrador pendiente"
                  />
                )}
              </button>
            )}

            {esAdmin && (
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    setMenuAbierto((prev) => (prev === 'planillas' ? null : 'planillas'))
                  }
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-[10px] text-[12px] font-medium whitespace-nowrap shrink-0 bg-white border border-black/[0.08] text-[#1D1D1F] hover:bg-black/[0.04] dark:bg-[#16161A] dark:border-white/[0.10] dark:text-[#F5F5F7] dark:hover:bg-[#1F1F25] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
                  aria-label="Planillas Excel"
                  aria-expanded={menuAbierto === 'planillas'}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.75} />
                  <span className="hidden sm:inline">Planillas</span>
                  <ChevronDown className="w-3 h-3 text-[#8E8E93]" strokeWidth={1.75} />
                </button>

                {menuAbierto === 'planillas' && (
                  <div className="erp-popover absolute right-0 mt-2 w-60 rounded-[14px] p-1.5 z-40 text-[12px]">
                    {hayPedidosParaExportar && (
                      <button
                        type="button"
                        onClick={() => {
                          setMenuAbierto(null);
                          onExportarTablero();
                        }}
                        className="erp-btn-ghost w-full text-left px-2.5 py-2 flex items-center gap-2.5 text-[#1D1D1F] dark:text-[#F5F5F7]"
                      >
                        <Download className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
                        <span>Exportar Tablero (.xlsx)</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => {
                        setMenuAbierto(null);
                        onImportarPlanilla();
                      }}
                      className="erp-btn-ghost w-full text-left px-2.5 py-2 flex items-center gap-2.5 text-[#1D1D1F] dark:text-[#F5F5F7]"
                    >
                      <Upload className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
                      <span>Importar planilla previa (.xlsx)</span>
                    </button>
                  </div>
                )}
              </div>
            )}

            <ThemeToggle />

            <div className="relative">
              <button
                type="button"
                onClick={() => setMenuAbierto((prev) => (prev === 'cuenta' ? null : 'cuenta'))}
                className="inline-flex items-center gap-1.5 h-8 pl-1.5 pr-2 rounded-[10px] text-[12px] font-medium whitespace-nowrap shrink-0 bg-white border border-black/[0.08] text-[#1D1D1F] hover:bg-black/[0.04] dark:bg-[#16161A] dark:border-white/[0.10] dark:text-[#F5F5F7] dark:hover:bg-[#1F1F25] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
                aria-label="Menú de cuenta"
                aria-expanded={menuAbierto === 'cuenta'}
              >
                <span className="w-5 h-5 rounded-[6px] bg-[#1D1D1F] text-white dark:bg-[#F5F5F7] dark:text-[#09090B] text-[10px] font-semibold inline-flex items-center justify-center shrink-0">
                  {getInitials(session.nombre)}
                </span>
                <span className="hidden lg:inline max-w-[110px] truncate">{session.nombre}</span>
                <ChevronDown className="w-3 h-3 text-[#8E8E93]" strokeWidth={1.75} />
              </button>

              {menuAbierto === 'cuenta' && (
                <div className="erp-popover absolute right-0 mt-2 w-56 rounded-[14px] p-1.5 z-40 text-[12px]">
                  <div className="px-2.5 py-2 border-b border-black/[0.06] dark:border-white/[0.08] mb-1">
                    <div className="font-semibold text-[#1D1D1F] dark:text-[#F5F5F7] truncate">
                      {session.nombre}
                    </div>
                    <div className="text-[11px] text-[#6E6E73] dark:text-[#A1A1AA]">
                      @{session.username} · {rolUsuarioToLabel(session.rol)}
                    </div>
                  </div>

                  {!esDeposito && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuAbierto(null);
                        onAbrirEquipo();
                      }}
                      className="erp-btn-ghost w-full text-left px-2.5 py-2 flex items-center gap-2.5 text-[#1D1D1F] dark:text-[#F5F5F7]"
                    >
                      <Users className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
                      <span>{esAdmin ? 'Equipo, claves y sistema' : 'Mi cuenta y equipo'}</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuAbierto(null);
                      onAbrirAtajos();
                    }}
                    className="erp-btn-ghost w-full text-left px-2.5 py-2 flex items-center justify-between text-[#1D1D1F] dark:text-[#F5F5F7]"
                  >
                    <span className="inline-flex items-center gap-2.5">
                      <Keyboard className="w-3.5 h-3.5 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.6} />
                      <span>Atajos de teclado</span>
                    </span>
                    <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-black/[0.05] dark:bg-white/[0.08] text-[#6E6E73] dark:text-[#A1A1AA]">
                      ?
                    </kbd>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuAbierto(null);
                      onLogout();
                    }}
                    className="w-full text-left px-2.5 py-2 rounded-[10px] flex items-center gap-2.5 text-red-600 dark:text-red-400 hover:bg-red-500/10 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5" strokeWidth={1.6} />
                    <span>Cerrar sesión</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Sub-franja mobile (< md): navegación plana sin desbordar la fila principal */}
        <div className="md:hidden border-t border-black/[0.06] dark:border-white/[0.08] bg-[#F5F5F7]/90 dark:bg-[#09090B]/90 px-3 py-1.5 flex items-center justify-center">
          <SegmentedControl<NavAreaActiva>
            value={currentAreaValue}
            onChange={onSelectArea}
            options={navOptions}
            ariaLabel="Áreas del sistema móvil"
            size="xs"
            fullWidth
          />
        </div>
      </header>
    </>
  );
}
