'use client';

import { Keyboard, X } from 'lucide-react';

interface ErpShortcutsModalProps {
  esAdmin: boolean;
  esDeposito: boolean;
  onClose: () => void;
}

interface ShortcutRow {
  keys: string[];
  label: string;
}

export function ErpShortcutsModal({ esAdmin, esDeposito, onClose }: ErpShortcutsModalProps) {
  const rows: ShortcutRow[] = [
    { keys: ['J', 'K'], label: 'Mover foco arriba / abajo en pedidos' },
    { keys: ['Enter'], label: 'Abrir inspector del pedido enfocado' },
    { keys: ['/'], label: 'Enfocar buscador global (o Ctrl/Cmd + K)' },
    ...(esAdmin ? [{ keys: ['C'], label: 'Cobro rápido sobre el pedido enfocado' }] : []),
    ...(esAdmin ? [{ keys: ['T'], label: 'Abrir Tesorería (Cuentas, Cheques y Caja)' }] : []),
    { keys: ['G'], label: 'Emitir / ver Guía para Expresos' },
    ...(!esDeposito ? [{ keys: ['N'], label: 'Crear nuevo pedido' }] : []),
    { keys: ['1', '4'], label: 'Cambiar vista operativa rápida' },
    { keys: ['?'], label: 'Mostrar u ocultar estos atajos' },
    { keys: ['Esc'], label: 'Cerrar ventana, drawer o limpiar selección' }
  ];

  return (
    <div
      className="fixed inset-0 z-50 bg-black/40 dark:bg-black/65 backdrop-blur-[2px] flex items-center justify-center p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Atajos de teclado"
    >
      <div className="erp-popover w-full max-w-md rounded-[18px] overflow-hidden">
        <div className="px-5 py-4 border-b border-black/[0.06] dark:border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Keyboard className="w-4 h-4 text-[#6E6E73] dark:text-[#A1A1AA]" strokeWidth={1.75} />
            <h2 className="text-[14px] font-semibold text-[#1D1D1F] dark:text-[#F5F5F7]">
              Atajos de teclado
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="erp-btn-ghost p-1.5 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE]"
            aria-label="Cerrar atajos de teclado"
          >
            <X className="w-4 h-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="p-4 divide-y divide-black/[0.05] dark:divide-white/[0.06]">
          {rows.map((row) => (
            <div
              key={row.label}
              className="py-2.5 first:pt-1 last:pb-1 flex items-center justify-between gap-3 text-[12.5px]"
            >
              <span className="text-[#1D1D1F] dark:text-[#F5F5F7]">{row.label}</span>
              <span className="inline-flex items-center gap-1 shrink-0">
                {row.keys.map((k, idx) => (
                  <span key={k} className="inline-flex items-center gap-1">
                    {idx > 0 && (
                      <span className="text-[10px] text-[#8E8E93] dark:text-[#71717A]">/</span>
                    )}
                    <kbd className="erp-num inline-flex items-center justify-center min-w-[24px] h-6 px-1.5 rounded-[6px] text-[11px] font-semibold bg-black/[0.05] dark:bg-white/[0.08] text-[#1D1D1F] dark:text-[#F5F5F7] border border-black/[0.08] dark:border-white/[0.1]">
                      {k}
                    </kbd>
                  </span>
                ))}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
