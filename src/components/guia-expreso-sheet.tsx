'use client';

import React from 'react';
import { formatARS } from '@/lib/finanzas';
import {
  calcularTotalesGuia,
  formatFechaRecepcionGuia,
  GUIA_MIBI_EMISOR,
  parseFechaGuiaPartes
} from '@/lib/guias-expreso';
import type { EstadoGuiaExpreso, GuiaExpresoItem } from '@/lib/types';

export type ModoTintaGuia = 'color' | 'bn';
export type CopiaGuiaLabel = 'ORIGINAL' | 'DUPLICADO' | 'TRIPLICADO';

export interface GuiaExpresoSheetProps {
  numeroGuia: string;
  fechaEmision: string;
  procedencia: string;
  destino: string;
  consignatario: string;
  expreso: string;
  documentacionAcompania: string;
  items: ReadonlyArray<GuiaExpresoItem>;
  valorDeclarado: number | null;
  importeSeguro: number | null;
  fechaRecepcion: string | null;
  numeroPedidoRef?: string;
  estado?: EstadoGuiaExpreso;
  modoTinta?: ModoTintaGuia;
  copiaLabel?: CopiaGuiaLabel;
  ocultarMontos?: boolean;
}

const formatKilosSheet = (kilos: number | null): string => {
  if (kilos === null || !Number.isFinite(kilos) || kilos <= 0) return '';
  return kilos.toLocaleString('es-AR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
};

export function GuiaExpresoSheet({
  numeroGuia,
  fechaEmision,
  procedencia,
  destino,
  consignatario,
  expreso,
  documentacionAcompania,
  items,
  valorDeclarado,
  importeSeguro,
  fechaRecepcion,
  numeroPedidoRef = '',
  estado = 'EMITIDA',
  modoTinta = 'color',
  copiaLabel,
  ocultarMontos = false
}: GuiaExpresoSheetProps): React.JSX.Element {
  const esColor = modoTinta === 'color';
  const esBorrador = !numeroGuia.trim() || numeroGuia.trim().toUpperCase() === 'BORRADOR';
  const fechaPartes = parseFechaGuiaPartes(fechaEmision);
  const fechaRecStr = formatFechaRecepcionGuia(fechaRecepcion);
  const totales = calcularTotalesGuia(items);

  const minRows = 8;
  const emptyRowsCount = Math.max(0, minRows - items.length);
  const compactRows = items.length <= 10;

  const blushFill = esColor ? 'bg-[#FCEBF2]' : 'bg-[#F3F4F6]';
  const blushHeader = esColor ? 'bg-[#FCEBF2]' : 'bg-[#F3F4F6]';
  const blushRowTotal = esColor ? 'bg-[#FDF2F7]' : 'bg-[#F3F4F6]';
  const blushBorder = esColor ? 'border-[#D9B8C7]' : 'border-[#888888]';
  const footerBg = esColor ? 'bg-[#333333]' : 'bg-[#111111]';

  return (
    <div
      className={`mibi-guia-sheet relative w-[794px] ${
        compactRows ? 'min-h-[1123px]' : 'min-h-[1123px]'
      } bg-[#FFFFFF] text-[#111111] p-[26px] flex flex-col justify-between font-sans select-text box-border`}
      style={{
        colorScheme: 'light',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact'
      }}
    >
      {estado === 'ANULADA' && (
        <div
          aria-hidden="true"
          className="pointer-events-none select-none absolute inset-0 z-20 flex items-center justify-center"
        >
          <div className="border-[4px] border-red-600/80 text-red-600/80 bg-white/75 px-8 py-2.5 rounded-xl -rotate-12 text-[40px] font-black tracking-[0.2em] uppercase">
            ANULADA
          </div>
        </div>
      )}

      <div className="space-y-3.5 pt-2">
        {/* 1. CABECERA OFICIAL (Fidelidad 100% guia mibi.pdf) */}
        <div className="grid grid-cols-12 gap-4 items-start">
          {/* Columna izquierda (58% -> 7/12) */}
          <div className="col-span-7 pr-2">
            <img
              src={esColor ? '/mibi-logo-pink.png' : '/mibi-logo-ink.png'}
              alt="Mibi"
              className="h-[46px] w-auto object-contain mb-2"
            />
            <div className="text-[10px] leading-[1.45] text-[#111111] space-y-0.5">
              <p className="font-bold tracking-[0.01em]">{GUIA_MIBI_EMISOR.domicilio}</p>
              <p className="font-bold tracking-[0.01em]">{GUIA_MIBI_EMISOR.webYTel}</p>
              <p className="font-bold tracking-[0.01em]">{GUIA_MIBI_EMISOR.cuitEIngBrutos}</p>
              <p className="font-semibold tracking-[0.02em]">{GUIA_MIBI_EMISOR.inicioActividades}</p>
              <p className="font-semibold tracking-[0.02em]">{GUIA_MIBI_EMISOR.condicionIva}</p>
            </div>
          </div>

          {/* Columna derecha (42% -> 5/12) */}
          <div className="col-span-5 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold tracking-[0.02em] text-[#111111] whitespace-nowrap">
                GUÍA PARA EXPRESOS Nº:
              </span>
              <div
                className={`relative flex-1 min-w-[148px] h-[34px] rounded-[9px] border ${blushBorder} ${blushFill} px-3 flex items-center justify-center`}
              >
                <span
                  className={`font-bold tabular-nums tracking-[0.08em] ${
                    esBorrador ? 'text-[13px] text-[#777777]' : 'text-[16px] text-[#111111]'
                  }`}
                >
                  {esBorrador ? 'BORRADOR' : numeroGuia}
                </span>
                {copiaLabel && (
                  <span className="absolute -top-2.5 right-1.5 bg-[#FFFFFF] border border-[#111111] rounded px-1.5 py-[1px] text-[8px] font-bold tracking-[0.08em] text-[#111111]">
                    {copiaLabel}
                  </span>
                )}
              </div>
            </div>

            {/* Grilla Día | Mes | Año */}
            <div className="grid grid-cols-3 border border-[#111111] rounded-[6px] overflow-hidden">
              <div className={`border-r border-b border-[#111111] ${blushFill} text-center py-0.5 text-[9px] font-semibold text-[#222222]`}>
                Día
              </div>
              <div className={`border-r border-b border-[#111111] ${blushFill} text-center py-0.5 text-[9px] font-semibold text-[#222222]`}>
                Mes
              </div>
              <div className={`border-b border-[#111111] ${blushFill} text-center py-0.5 text-[9px] font-semibold text-[#222222]`}>
                Año
              </div>
              <div className="border-r border-[#111111] text-center py-1 text-[12px] font-semibold tabular-nums">
                {fechaPartes.dia}
              </div>
              <div className="border-r border-[#111111] text-center py-1 text-[12px] font-semibold tabular-nums">
                {fechaPartes.mes}
              </div>
              <div className="text-center py-1 text-[12px] font-semibold tabular-nums">
                {fechaPartes.anio}
              </div>
            </div>

            {/* Procedencia / Destino / Documentación */}
            <div className="space-y-1.5 pt-0.5 text-[10.5px]">
              <div className="flex items-baseline gap-1.5">
                <span className="font-semibold shrink-0">Procedencia:</span>
                <span className="flex-1 border-b border-[#111111] pb-[1px] font-medium text-[#111111] min-h-[16px]">
                  {procedencia}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="text-[9px] font-medium text-[#444444] shrink-0">
                  Documentación que acompaña:
                </span>
                <span className="flex-1 border-b border-[#CFCFCF] pb-[1px] text-[9.5px] font-medium text-[#111111] min-h-[15px] break-words">
                  {documentacionAcompania}
                </span>
              </div>
              <div className="flex items-baseline gap-1.5">
                <span className="font-semibold shrink-0">Destino:</span>
                <span className="flex-1 border-b border-[#111111] pb-[1px] font-semibold text-[#111111] min-h-[16px] break-words">
                  {destino}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* 2. BLOQUES CONSIGNATARIO & EXPRESO (Cajas rosadas redondeadas como guia mibi.pdf) */}
        <div className="grid grid-cols-2 gap-3.5">
          <div className={`rounded-[10px] border ${blushBorder} ${blushFill} px-3.5 py-2.5 min-h-[96px] flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold text-[#111111] mb-1">Consignatario:</div>
            <div className="flex-1 flex flex-col justify-end space-y-2.5 text-[11.5px] font-semibold leading-[1.35] text-[#111111]">
              <div className="border-b border-[#CFCFCF] pb-1 min-h-[20px] break-words">
                {consignatario || '\u00A0'}
              </div>
              <div className="border-b border-[#CFCFCF] pb-1 min-h-[18px] text-[10.5px] font-normal text-[#333333] break-words">
                {destino ? `Entrega: ${destino}` : '\u00A0'}
              </div>
            </div>
          </div>

          <div className={`rounded-[10px] border ${blushBorder} ${blushFill} px-3.5 py-2.5 min-h-[96px] flex flex-col justify-between`}>
            <div className="text-[10.5px] font-semibold text-[#111111] mb-1">Expreso:</div>
            <div className="flex-1 flex flex-col justify-end space-y-2.5 text-[12px] font-semibold leading-[1.35] text-[#111111]">
              <div className="border-b border-[#CFCFCF] pb-1 min-h-[20px] break-words">
                {expreso || '\u00A0'}
              </div>
              <div className="border-b border-[#CFCFCF] pb-1 min-h-[18px] text-[10.5px] font-normal text-[#333333] break-words">
                {documentacionAcompania ? `Doc.: ${documentacionAcompania}` : '\u00A0'}
              </div>
            </div>
          </div>
        </div>

        {/* 3. TABLA PRINCIPAL DE BULTOS (8 Columnas exactas, table-layout: fixed) */}
        <table
          className="w-full border-collapse border-[1.5px] border-[#111111] text-[10px]"
          style={{ tableLayout: 'fixed' }}
        >
          <thead>
            <tr className={`${blushHeader} text-[#111111] font-bold text-[9px] tracking-[0.02em]`}>
              <th className="border border-[#111111] py-1.5 px-1 text-center leading-tight" style={{ width: '7%' }}>
                CANT.
                <br />
                BULTOS
              </th>
              <th className="border border-[#111111] py-1.5 px-1 text-center" style={{ width: '10%' }}>
                ENVASE
              </th>
              <th className="border border-[#111111] py-1.5 px-1.5 text-left" style={{ width: '12%' }}>
                MARCAS
              </th>
              <th className="border border-[#111111] py-1.5 px-1.5 text-left" style={{ width: '27%' }}>
                CONTENIDO
              </th>
              <th className="border border-[#111111] py-1.5 px-1 text-right" style={{ width: '8%' }}>
                KILOS
              </th>
              <th className="border border-[#111111] py-1.5 px-1 text-right" style={{ width: '10%' }}>
                TARIFA
              </th>
              <th className="border border-[#111111] py-1.5 px-1 text-right" style={{ width: '11%' }}>
                IMPORTE
              </th>
              <th className="border border-[#111111] py-1.5 px-1.5 text-left" style={{ width: '15%' }}>
                OBSERVACIONES
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => (
              <tr key={item.id} className="h-[34px] align-middle">
                <td className="border border-[#111111] px-1 py-1 text-center font-semibold tabular-nums">
                  {item.cantBultos > 0 ? item.cantBultos : ''}
                </td>
                <td className="border border-[#111111] px-1 py-1 text-center break-words">
                  {item.envase}
                </td>
                <td className="border border-[#111111] px-1.5 py-1 text-left break-words">
                  {item.marcas}
                </td>
                <td className="border border-[#111111] px-1.5 py-1 text-left break-words leading-snug">
                  {item.contenido}
                </td>
                <td className="border border-[#111111] px-1 py-1 text-right tabular-nums">
                  {formatKilosSheet(item.kilos)}
                </td>
                <td className="border border-[#111111] px-1 py-1 text-right tabular-nums">
                  {!ocultarMontos && item.tarifa !== null ? formatARS(item.tarifa) : ''}
                </td>
                <td className="border border-[#111111] px-1 py-1 text-right font-medium tabular-nums">
                  {!ocultarMontos && item.importe !== null ? formatARS(item.importe) : ''}
                </td>
                <td className="border border-[#111111] px-1.5 py-1 text-left break-words leading-snug">
                  {item.observaciones}
                </td>
              </tr>
            ))}

            {Array.from({ length: emptyRowsCount }).map((_, idx) => (
              <tr key={`empty-${idx}`} className="h-[34px]">
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
                <td className="border border-[#111111] px-1">&nbsp;</td>
              </tr>
            ))}

            <tr className={`${blushRowTotal} border-t-[1.5px] border-[#111111] h-[30px] font-bold text-[10.5px]`}>
              <td className="border border-[#111111] px-1 text-center tabular-nums">
                {totales.totalBultos > 0 ? totales.totalBultos : ''}
              </td>
              <td colSpan={3} className="border border-[#111111] px-2 text-right tracking-[0.04em]">
                TOTAL:
              </td>
              <td className="border border-[#111111] px-1 text-right tabular-nums">
                {totales.totalKilos > 0 ? formatKilosSheet(totales.totalKilos) : ''}
              </td>
              <td className="border border-[#111111] px-1" />
              <td className="border border-[#111111] px-1 text-right tabular-nums">
                {!ocultarMontos && totales.totalImporte !== null
                  ? formatARS(totales.totalImporte)
                  : ''}
              </td>
              <td className="border border-[#111111] px-1.5 text-left text-[9px] font-medium text-[#444444]">
                {numeroPedidoRef ? `Ped. #${numeroPedidoRef}` : ''}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      {/* 4. BLOQUE INFERIOR: VALORES + 3 FIRMAS + PIE */}
      <div className="space-y-3.5 pt-3">
        {/* Valores Declarado y Seguro */}
        <div className="grid grid-cols-2 gap-3.5">
          <div className={`rounded-[10px] border ${blushBorder} ${blushFill} px-3.5 py-2.5 min-h-[68px] flex flex-col justify-between`}>
            <div className="text-[10.5px] font-bold tracking-[0.02em] text-[#111111]">
              VALOR DECLARADO:
            </div>
            <div className="border-b border-[#CFCFCF] pb-1 text-right text-[13px] font-bold tabular-nums min-h-[20px]">
              {!ocultarMontos && valorDeclarado !== null ? formatARS(valorDeclarado) : '\u00A0'}
            </div>
          </div>

          <div className={`rounded-[10px] border ${blushBorder} ${blushFill} px-3.5 py-2.5 min-h-[68px] flex flex-col justify-between`}>
            <div className="text-[10.5px] font-bold tracking-[0.02em] text-[#111111]">
              IMPORTE DEL SEGURO:
            </div>
            <div className="border-b border-[#CFCFCF] pb-1 text-right text-[13px] font-bold tabular-nums min-h-[20px]">
              {!ocultarMontos && importeSeguro !== null ? formatARS(importeSeguro) : '\u00A0'}
            </div>
          </div>
        </div>

        {/* 3 Casilleros de Firma (con Fecha de recepción dentro del central como guia mibi.pdf) */}
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-[10px] border-[1.2px] border-[#222222] min-h-[96px] px-3 py-2 flex flex-col justify-between bg-[#FFFFFF]">
            <div className="text-[9.5px] text-transparent select-none">.</div>
            <div className="pt-4">
              <div className="border-t border-[#444444] pt-1 text-center text-[9.5px] font-medium text-[#111111]">
                Sello y firma del remitente
              </div>
            </div>
          </div>

          <div className="rounded-[10px] border-[1.2px] border-[#222222] min-h-[96px] px-3 py-2 flex flex-col justify-between bg-[#FFFFFF]">
            <div className="text-[9.5px] font-medium text-[#111111]">
              Fecha de recepción:{' '}
              <span className="font-semibold tabular-nums">
                {fechaRecStr || '____ / ____ / ________'}
              </span>
            </div>
            <div className="pt-4">
              <div className="border-t border-[#444444] pt-1 text-center text-[9.5px] font-medium text-[#111111]">
                Sello y firma del expreso
              </div>
            </div>
          </div>

          <div className="rounded-[10px] border-[1.2px] border-[#222222] min-h-[96px] px-3 py-2 flex flex-col justify-between bg-[#FFFFFF]">
            <div className="text-[9.5px] text-transparent select-none">.</div>
            <div className="pt-4">
              <div className="border-t border-[#444444] pt-1 text-center text-[9.5px] font-medium text-[#111111]">
                Sello y firma del expreso
              </div>
            </div>
          </div>
        </div>

        {/* Pie Oficial */}
        <div className={`${footerBg} text-white rounded-[10px] py-2 px-4 flex items-center justify-between`}>
          <span className="w-24 text-[9px] text-transparent select-none">.</span>
          <span className="text-[10.5px] font-semibold tracking-[0.16em] text-center">
            {GUIA_MIBI_EMISOR.pieWeb}
          </span>
          <span className="w-24 text-right text-[9px] font-medium tracking-[0.04em] text-zinc-300 tabular-nums">
            {numeroPedidoRef ? `Ref. Pedido #${numeroPedidoRef}` : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
