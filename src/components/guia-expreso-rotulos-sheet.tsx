'use client';

import React from 'react';
import { GUIA_MIBI_EMISOR, parseFechaGuiaPartes, type RotuloBultoDTO } from '@/lib/guias-expreso';
import type { ModoTintaGuia } from './guia-expreso-sheet';

export interface GuiaExpresoRotulosSheetProps {
  rotulos: ReadonlyArray<RotuloBultoDTO>;
  modoTinta?: ModoTintaGuia;
  forPrint?: boolean;
}

const chunkRotulos = (list: ReadonlyArray<RotuloBultoDTO>): RotuloBultoDTO[][] => {
  const pages: RotuloBultoDTO[][] = [];
  for (let i = 0; i < list.length; i += 4) {
    pages.push(list.slice(i, i + 4));
  }
  return pages;
};

export function GuiaExpresoRotulosSheet({
  rotulos,
  modoTinta = 'color',
  forPrint = false
}: GuiaExpresoRotulosSheetProps): React.JSX.Element {
  const esColor = modoTinta === 'color';
  const pages = chunkRotulos(rotulos);

  if (pages.length === 0) {
    return (
      <div className="w-[794px] min-h-[320px] bg-[#FFFFFF] text-[#111111] flex items-center justify-center p-8 text-sm">
        Cargá al menos 1 bulto para previsualizar los rótulos.
      </div>
    );
  }

  return (
    <div
      className={forPrint ? 'space-y-0' : 'space-y-6'}
      style={{
        colorScheme: 'light',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact'
      }}
    >
      {pages.map((pageItems, pageIdx) => {
        const isLast = pageIdx === pages.length - 1;
        return (
          <div
            key={`rot-page-${pageIdx}`}
            className={`mibi-rotulos-page bg-[#FFFFFF] text-[#111111] ${
              forPrint ? 'w-full h-[274mm] p-0' : 'w-[794px] h-[1123px] p-[22px]'
            } box-border ${forPrint && !isLast ? 'mibi-guia-page-break' : ''}`}
          >
            <div className="grid grid-cols-2 grid-rows-2 gap-3.5 h-full">
              {pageItems.map((r) => {
                const f = parseFechaGuiaPartes(r.fechaEmision);
                const fechaStr = f.dia ? `${f.dia}/${f.mes}/${f.anio}` : r.fechaEmision;
                return (
                  <div
                    key={`rotulo-${r.numeroGuia}-${r.bultoIndice}`}
                    className="border-[1.5px] border-dashed border-[#444444] rounded-[12px] p-4 bg-[#FFFFFF] flex flex-col justify-between overflow-hidden"
                  >
                    {/* Cabecera del Rótulo */}
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#CCCCCC]">
                        <img
                          src={esColor ? '/mibi-logo-pink.png' : '/mibi-logo-ink.png'}
                          alt="Mibi"
                          className="h-[26px] w-auto object-contain"
                        />
                        <div className="text-right">
                          <div className="text-[13px] font-extrabold tracking-[0.04em] tabular-nums text-[#111111]">
                            GUÍA Nº {r.numeroGuia || 'BORRADOR'}
                          </div>
                          <div className="text-[9.5px] font-medium text-[#555555] tabular-nums">
                            {r.numeroPedidoRef ? `Ref. #${r.numeroPedidoRef} · ` : ''}
                            {fechaStr}
                          </div>
                        </div>
                      </div>

                      {/* Banda de Transporte */}
                      <div
                        className={`rounded-[8px] px-3 py-2 border ${
                          esColor
                            ? 'bg-[#FCEBF2] border-[#D9B8C7]'
                            : 'bg-[#F3F4F6] border-[#999999]'
                        }`}
                      >
                        <div className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#555555]">
                          EXPRESO / TRANSPORTE
                        </div>
                        <div className="text-[16px] font-extrabold text-[#111111] leading-tight break-words">
                          {r.expreso || 'A DEFINIR'}
                        </div>
                      </div>

                      {/* Destinatario y Destino de alta legibilidad */}
                      <div className="space-y-2 pt-0.5">
                        <div>
                          <div className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#555555]">
                            CONSIGNATARIO
                          </div>
                          <div className="text-[15px] font-extrabold text-[#111111] leading-snug break-words">
                            {r.consignatario || 'Consignatario'}
                          </div>
                        </div>

                        <div>
                          <div className="text-[9px] font-bold uppercase tracking-[0.08em] text-[#555555]">
                            DESTINO
                          </div>
                          <div className="text-[14px] font-bold text-[#111111] leading-snug break-words">
                            {r.destino || 'Destino a confirmar'}
                          </div>
                        </div>

                        <div className="text-[10.5px] text-[#333333] pt-1 border-t border-[#E5E5E5] space-y-0.5">
                          <div className="font-semibold">
                            Envase: <span className="font-normal">{r.envase}</span> · Marcas:{' '}
                            <span className="font-normal">{r.marcas}</span>
                          </div>
                          {r.contenido && (
                            <div className="text-[10px] text-[#444444] line-clamp-2 break-words">
                              {r.contenido}
                            </div>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Pie Gigante: BULTO i DE N + Remitente */}
                    <div className="pt-2 space-y-1.5">
                      <div
                        className={`rounded-[8px] border-[1.5px] border-[#111111] py-2 px-3 flex items-center justify-between ${
                          esColor ? 'bg-[#111111] text-white' : 'bg-[#111111] text-white'
                        }`}
                      >
                        <span className="text-[10px] font-bold uppercase tracking-[0.12em] text-zinc-300">
                          IDENTIFICACIÓN
                        </span>
                        <span className="text-[26px] font-black leading-none tracking-[0.04em] tabular-nums">
                          BULTO {r.bultoIndice} DE {r.totalBultos}
                        </span>
                      </div>
                      <div className="text-[8.5px] font-semibold text-center text-[#444444] tracking-[0.02em]">
                        REMITENTE: {GUIA_MIBI_EMISOR.remitenteRotulo}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
