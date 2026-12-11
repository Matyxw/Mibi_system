'use client';

import { CUENTAS_DESTINO_PAGO, formatARSCompacto } from '@/lib/finanzas';
import type { FiltroPedidos, ResumenFinanciero } from '@/lib/types';

export interface ResumenDeposito {
  porArmar: number;
  urgentes: number;
  enArmado: number;
  listosDespachar: number;
}

interface ErpKpiStripProps {
  esDeposito: boolean;
  filtro: FiltroPedidos;
  resumenFinanciero: ResumenFinanciero;
  resumenDeposito: ResumenDeposito;
  onToggleFiltro: (targetFiltro: FiltroPedidos) => void;
}

export function ErpKpiStrip({
  esDeposito,
  filtro,
  resumenFinanciero,
  resumenDeposito,
  onToggleFiltro
}: ErpKpiStripProps) {
  if (esDeposito) {
    return (
      <section aria-label="Resumen operativo de depósito" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <button
          type="button"
          onClick={() => onToggleFiltro('por_armar')}
          className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
            filtro === 'por_armar'
              ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
              : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
          }`}
        >
          <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
            Por armar
          </div>
          <div className="erp-num mt-1 text-[20px] sm:text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
            {resumenDeposito.porArmar}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onToggleFiltro('urgentes')}
          className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
            filtro === 'urgentes'
              ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
              : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
          }`}
        >
          <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
            Urgentes
          </div>
          <div
            className={`erp-num mt-1 text-[20px] sm:text-[24px] font-semibold tracking-tight ${
              resumenDeposito.urgentes > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
            }`}
          >
            {resumenDeposito.urgentes}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onToggleFiltro('en_armado')}
          className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
            filtro === 'en_armado'
              ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
              : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
          }`}
        >
          <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
            En armado
          </div>
          <div className="erp-num mt-1 text-[20px] sm:text-[24px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
            {resumenDeposito.enArmado}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onToggleFiltro('listos')}
          className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
            filtro === 'listos'
              ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
              : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
          }`}
        >
          <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
            Listos para despachar
          </div>
          <div
            className={`erp-num mt-1 text-[20px] sm:text-[24px] font-semibold tracking-tight ${
              resumenDeposito.listosDespachar > 0
                ? 'text-emerald-600 dark:text-emerald-400'
                : 'text-[#1D1D1F] dark:text-[#F5F5F7]'
            }`}
          >
            {resumenDeposito.listosDespachar}
          </div>
        </button>
      </section>
    );
  }

  const cuentasConSaldo = resumenFinanciero.cobradoPorCuenta
    ? CUENTAS_DESTINO_PAGO.filter((cta) => (resumenFinanciero.cobradoPorCuenta?.[cta] ?? 0) > 0)
    : [];

  return (
    <section aria-label="Resumen financiero y operativo" className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
      <button
        type="button"
        onClick={() => onToggleFiltro('pendientes_armado')}
        className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 min-w-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
          filtro === 'pendientes_armado'
            ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
            : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
        }`}
      >
        <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
          Por armar
        </div>
        <div className="erp-num mt-1 text-[20px] sm:text-[23px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7]">
          {resumenFinanciero.porArmar}
        </div>
      </button>

      <button
        type="button"
        onClick={() => onToggleFiltro('pagados')}
        className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 min-w-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
          filtro === 'pagados'
            ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
            : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
        }`}
      >
        <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
          Cobrado en mano
        </div>
        <div className="erp-num mt-1 text-[15px] min-[400px]:text-[17px] sm:text-[23px] font-semibold tracking-tight text-emerald-700 dark:text-emerald-400 whitespace-nowrap leading-tight">
          {formatARSCompacto(resumenFinanciero.cobradoEnMano)}
        </div>
        {cuentasConSaldo.length > 0 && (
          <div className="mt-1.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] text-[#6E6E73] dark:text-[#A1A1AA] erp-num">
            {cuentasConSaldo.map((cta) => {
              const v = resumenFinanciero.cobradoPorCuenta?.[cta] ?? 0;
              return (
                <span key={cta} className="whitespace-nowrap">
                  {cta}: {formatARSCompacto(v)}
                </span>
              );
            })}
          </div>
        )}
      </button>

      <button
        type="button"
        onClick={() => onToggleFiltro('cheques')}
        className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 min-w-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
          filtro === 'cheques'
            ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
            : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
        }`}
      >
        <div className="flex items-center justify-between gap-1.5 min-w-0">
          <span className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA] truncate">
            En cheques
          </span>
          {resumenFinanciero.chequesPorVencer > 0 && (
            <span className="erp-num px-1.5 py-0.5 rounded-full text-[10px] font-semibold bg-red-500/10 text-red-600 dark:text-red-400 whitespace-nowrap shrink-0">
              {resumenFinanciero.chequesPorVencer} al cobro
            </span>
          )}
        </div>
        <div className="erp-num mt-1 text-[15px] min-[400px]:text-[17px] sm:text-[23px] font-semibold tracking-tight text-amber-700 dark:text-amber-400 whitespace-nowrap leading-tight">
          {formatARSCompacto(resumenFinanciero.enCheques)}
        </div>
      </button>

      <button
        type="button"
        onClick={() => onToggleFiltro('falta_pago')}
        className={`erp-surface text-left rounded-[14px] px-3.5 py-3 sm:px-5 sm:py-4 min-w-0 transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F4B6CE] ${
          filtro === 'falta_pago'
            ? 'ring-2 ring-[#F4B6CE] dark:ring-[#F4B6CE]/75'
            : 'hover:bg-black/[0.015] dark:hover:bg-[#16161B]'
        }`}
      >
        <div className="text-[11px] sm:text-[12px] font-medium text-[#6E6E73] dark:text-[#A1A1AA]">
          Por cobrar
        </div>
        <div className="erp-num mt-1 text-[15px] min-[400px]:text-[17px] sm:text-[23px] font-semibold tracking-tight text-[#1D1D1F] dark:text-[#F5F5F7] whitespace-nowrap leading-tight">
          {formatARSCompacto(resumenFinanciero.faltaPago)}
        </div>
      </button>
    </section>
  );
}
