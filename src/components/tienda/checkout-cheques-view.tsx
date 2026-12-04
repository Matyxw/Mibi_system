'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  addDaysISO,
  diffDaysISO,
  formatARS,
  fromCents,
  getTodayISO,
  toCents,
  validarChequesDeclaradosTienda
} from '@/lib/finanzas';
import {
  computeCartSummary,
  indexCatalogoByCodigo,
  requestTiendaData
} from '@/lib/tienda-client';
import type {
  ChequeDeclaradoInput,
  ClientePublicoDTO,
  ProductoTiendaDTO,
  TiendaConfigRecord,
  TipoCheque
} from '@/lib/types';
import { useCart } from './cart-context';
import { HoverDropdown } from './hover-dropdown';

interface CheckoutChequesViewProps {
  cliente: ClientePublicoDTO;
  config: TiendaConfigRecord;
  catalogo: ReadonlyArray<ProductoTiendaDTO>;
}

interface ChequeFormRow {
  uid: string;
  tipo: TipoCheque;
  montoStr: string;
  fechaAcreditacion: string;
  bancoSelect: string;
  bancoOtro: string;
  numeroCheque: string;
  emisor: string;
}

const BANCOS_ARGENTINOS = [
  'Banco Galicia',
  'Banco Santander',
  'Banco BBVA',
  'Banco Macro',
  'Banco Nación',
  'Banco Provincia',
  'Banco Ciudad',
  'Banco ICBC',
  'Banco Patagonia',
  'Banco Supervielle',
  'Banco Credicoop',
  'Banco HSBC / Galicia Más',
  'Brubank / Digital',
  'Otro banco'
] as const;

const createRowUid = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chq_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
};

const createIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `chk_${Date.now()}_${Math.random().toString(36).slice(2, 12)}`;
};

const splitCentsInAmounts = (totalCents: number, count: number): number[] => {
  if (count <= 0) return [];
  const base = Math.floor(totalCents / count);
  const remainder = totalCents - base * count;
  return Array.from({ length: count }, (_, idx) => (idx === count - 1 ? base + remainder : base));
};

export function CheckoutChequesView({ cliente, config, catalogo }: CheckoutChequesViewProps) {
  const router = useRouter();
  const cart = useCart();
  const hoy = useMemo(() => getTodayISO(), []);

  const plazoMaxEfectivo = cliente.plazoMaxChequesDias ?? config.chequesPlazoMaxDias;
  const maxCheques = Math.max(1, config.chequesCantidadMax);
  const permiteEcheq = true;
  const permiteFisico = true;
  const ningunoHabilitado = false;

  const defaultTipo: TipoCheque = 'ECHEQ';
  const defaultEmisor = (cliente.razonSocial || cliente.nombreFantasia || '').trim();

  const catalogoIndex = useMemo(() => indexCatalogoByCodigo(catalogo), [catalogo]);
  const summary = useMemo(
    () => computeCartSummary(cart.items, catalogoIndex, cliente.descuentoPorc),
    [cart.items, catalogoIndex, cliente.descuentoPorc]
  );

  const totalCents = toCents(summary.totalFacturado);

  const cumpleMinimoMonto =
    config.compraMinimaMontoNeto <= 0 || summary.baseImponible >= config.compraMinimaMontoNeto;
  const cumpleMinimoUnidades =
    config.compraMinimaUnidades <= 0 || summary.totalUnidades >= config.compraMinimaUnidades;
  const cumpleCompraMinima = cumpleMinimoMonto && cumpleMinimoUnidades;

  const [modalidadPreferida, setModalidadPreferida] = useState<TipoCheque>(defaultTipo);
  const [copiadoCuit, setCopiadoCuit] = useState(false);

  const buildRowsFromDays = useCallback(
    (days: ReadonlyArray<number>, tipo: TipoCheque): ChequeFormRow[] => {
      const safeDays = days.slice(0, maxCheques);
      const montosCents = splitCentsInAmounts(totalCents, safeDays.length);
      return safeDays.map((d, idx) => ({
        uid: createRowUid(),
        tipo,
        montoStr: totalCents > 0 ? fromCents(montosCents[idx] ?? 0).toFixed(2) : '',
        fechaAcreditacion: addDaysISO(hoy, Math.min(d, plazoMaxEfectivo)),
        bancoSelect: 'Banco Galicia',
        bancoOtro: '',
        numeroCheque: '',
        emisor: defaultEmisor
      }));
    },
    [maxCheques, totalCents, hoy, plazoMaxEfectivo, defaultEmisor]
  );

  const presets = useMemo(() => {
    const candidatos = [
      { id: '1x30', label: '1 cheque a 30 días', days: [30] },
      { id: '2x30-60', label: '2 cheques (30 y 60 días)', days: [30, 60] },
      { id: '3x30-60-90', label: '3 cheques (30, 60 y 90 días)', days: [30, 60, 90] },
      { id: '0-30-60', label: 'Contado + 30 + 60 días', days: [0, 30, 60] }
    ];
    const filtrados = candidatos.filter(
      (p) => p.days.length <= maxCheques && Math.max(...p.days) <= plazoMaxEfectivo
    );
    if (filtrados.length > 0) return filtrados;
    return [
      {
        id: 'max-1',
        label: `1 cheque a ${plazoMaxEfectivo} días`,
        days: [plazoMaxEfectivo]
      }
    ];
  }, [maxCheques, plazoMaxEfectivo]);

  const [rows, setRows] = useState<ChequeFormRow[]>(() =>
    buildRowsFromDays([Math.min(30, plazoMaxEfectivo)], defaultTipo)
  );
  const [initializedTotal, setInitializedTotal] = useState(false);

  useEffect(() => {
    if (!initializedTotal && totalCents > 0) {
      setRows(buildRowsFromDays([Math.min(30, plazoMaxEfectivo)], defaultTipo));
      setInitializedTotal(true);
    }
  }, [totalCents, initializedTotal, buildRowsFromDays, plazoMaxEfectivo, defaultTipo]);

  const [domicilioEntrega, setDomicilioEntrega] = useState(cliente.domicilioEntrega);
  const [localidad, setLocalidad] = useState(cliente.localidad);
  const [provincia, setProvincia] = useState(cliente.provincia);
  const [transporte, setTransporte] = useState(cliente.transporteHabitual);
  const [submitting, setSubmitting] = useState(false);
  const [serverError, setServerError] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => createIdempotencyKey());

  useEffect(() => {
    setIdempotencyKey(createIdempotencyKey());
    setServerError('');
  }, [rows, cart.items, domicilioEntrega, localidad, provincia, transporte]);

  const applyPreset = (days: ReadonlyArray<number>) => {
    setRows(buildRowsFromDays(days, modalidadPreferida));
  };

  const handleSelectModalidad = (nextTipo: TipoCheque) => {
    setModalidadPreferida(nextTipo);
    setRows((prev) => prev.map((r) => ({ ...r, tipo: nextTipo })));
  };

  const updateRow = (uid: string, patch: Partial<ChequeFormRow>) => {
    setRows((prev) => prev.map((r) => (r.uid === uid ? { ...r, ...patch } : r)));
  };

  const addRow = () => {
    if (rows.length >= maxCheques) return;
    const faltanteCents = Math.max(0, totalCents - sumaChequesCents);
    const ultimoRow = rows[rows.length - 1];
    const nextDias = ultimoRow ? Math.min(plazoMaxEfectivo, (diffDaysISO(ultimoRow.fechaAcreditacion, hoy) ?? 0) + 30) : Math.min(30, plazoMaxEfectivo);
    setRows((prev) => [
      ...prev,
      {
        uid: createRowUid(),
        tipo: modalidadPreferida,
        montoStr: faltanteCents > 0 ? fromCents(faltanteCents).toFixed(2) : '',
        fechaAcreditacion: addDaysISO(hoy, Math.max(0, nextDias)),
        bancoSelect: 'Banco Galicia',
        bancoOtro: '',
        numeroCheque: '',
        emisor: defaultEmisor
      }
    ]);
  };

  const removeRow = (uid: string) => {
    if (rows.length <= 1) return;
    setRows((prev) => prev.filter((r) => r.uid !== uid));
  };

  const payloadCheques: ChequeDeclaradoInput[] = useMemo(
    () =>
      rows.map((r) => {
        const parsed = Number.parseFloat(r.montoStr.replace(',', '.'));
        const monto = Number.isFinite(parsed) && parsed > 0 ? fromCents(toCents(parsed)) : 0;
        const banco =
          r.bancoSelect === 'Otro banco' ? r.bancoOtro.trim() : r.bancoSelect.trim();
        return {
          tipo: r.tipo,
          monto,
          fechaAcreditacion: r.fechaAcreditacion,
          banco,
          numeroCheque: r.numeroCheque.trim(),
          emisor: r.emisor.trim()
        };
      }),
    [rows]
  );

  const sumaChequesCents = useMemo(
    () => payloadCheques.reduce((acc, c) => acc + toCents(c.monto), 0),
    [payloadCheques]
  );

  const diffCents = totalCents - sumaChequesCents;
  const lastRow = rows[rows.length - 1];
  const lastRowCents = lastRow ? toCents(Number.parseFloat(lastRow.montoStr.replace(',', '.')) || 0) : 0;
  const adjustedLastCents = lastRowCents + diffCents;
  const canAdjustLast = rows.length > 0 && diffCents !== 0 && adjustedLastCents > 0;

  const handleAjustarUltimoCheque = () => {
    if (!canAdjustLast || !lastRow) return;
    updateRow(lastRow.uid, { montoStr: fromCents(adjustedLastCents).toFixed(2) });
  };

  const validacionCheques = useMemo(
    () =>
      validarChequesDeclaradosTienda({
        cheques: payloadCheques,
        totalFacturado: summary.totalFacturado,
        hoyISO: hoy,
        plazoMaxDias: plazoMaxEfectivo,
        cantidadMax: maxCheques
      }),
    [payloadCheques, summary.totalFacturado, hoy, plazoMaxEfectivo, maxCheques]
  );

  const rowDateErrors = useMemo(() => {
    const map = new Map<string, string>();
    for (const r of rows) {
      if (!r.fechaAcreditacion) {
        map.set(r.uid, 'Ingresá la fecha de cobro.');
        continue;
      }
      const d = diffDaysISO(r.fechaAcreditacion, hoy);
      if (d === null) {
        map.set(r.uid, 'Fecha inválida.');
      } else if (d < 0) {
        map.set(r.uid, 'La fecha no puede ser anterior a hoy.');
      } else if (d > plazoMaxEfectivo) {
        map.set(
          r.uid,
          `Excede tu plazo máximo permitido de ${plazoMaxEfectivo} días (${d} días).`
        );
      }
    }
    return map;
  }, [rows, hoy, plazoMaxEfectivo]);

  const handleCopyCuit = async () => {
    const cuitText = config.chequesCuitDestinatario.trim();
    if (!cuitText) return;
    try {
      await navigator.clipboard.writeText(cuitText);
      setCopiadoCuit(true);
      window.setTimeout(() => setCopiadoCuit(false), 1800);
    } catch {
      setCopiadoCuit(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting || !validacionCheques.ok || !cumpleCompraMinima || ningunoHabilitado) return;
    setSubmitting(true);
    setServerError('');

    const res = await requestTiendaData<{ pedido: { id: string } }>('/api/tienda/checkout', {
      method: 'POST',
      body: {
        items: cart.items,
        metodo: 'CHEQUE_ECHEQ',
        idempotencyKey,
        domicilioEntrega: domicilioEntrega.trim(),
        localidad: localidad.trim(),
        provincia: provincia.trim(),
        transporte: transporte.trim(),
        observaciones: cart.observaciones,
        cheques: payloadCheques
      }
    });

    if (!res.ok || !res.data?.pedido?.id) {
      setServerError(res.error ?? 'No pudimos registrar el pedido con los cheques ingresados.');
      setSubmitting(false);
      return;
    }

    const pedidoId = res.data.pedido.id;
    cart.clearCart();
    setSubmitting(false);
    router.push(`/tienda/checkout/${pedidoId}`);
  };

  const bancoOptions = BANCOS_ARGENTINOS.map((b) => ({ value: b, label: b }));
  const tipoOptions = [
    ...(permiteEcheq ? [{ value: 'ECHEQ', label: 'ECHEQ (digital)' }] : []),
    ...(permiteFisico ? [{ value: 'FISICO', label: 'Cheque físico' }] : [])
  ];

  if (!cart.hydrated) {
    return (
      <div className="max-w-[1160px] mx-auto px-4 sm:px-6 lg:px-10 py-14 text-[14px] text-[#76686F]">
        Cargando tu bolsa mayorista...
      </div>
    );
  }

  if (cart.items.length === 0) {
    return (
      <div className="max-w-[760px] mx-auto px-4 sm:px-6 lg:px-10 py-16 text-center space-y-5">
        <div className="rounded-[24px] bg-[#FFF4F8] border border-[#E9C1D3] px-8 py-12 space-y-4">
          <h1 className="mibi-display text-[32px] font-medium text-[#1B1718]">
            Tu bolsa está vacía
          </h1>
          <p className="text-[14px] text-[#4E4348]">
            Sumá modelos y curvas desde la colección antes de declarar cheques para tu pedido.
          </p>
          <div className="pt-2">
            <Link
              href="/tienda"
              className="mibi-btn-pink-sweep h-11 px-7 rounded-full text-[13px] inline-flex items-center"
            >
              <span>Volver a la colección</span>
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-12">
      <div className="pb-6 border-b border-[#F2DCE6] flex flex-col sm:flex-row sm:items-baseline justify-between gap-3">
        <div>
          <Link
            href="/tienda"
            className="text-[12px] font-semibold text-[#76686F] hover:text-[#1B1718] underline underline-offset-4"
          >
            ← Seguir comprando
          </Link>
          <h1 className="mibi-display text-[32px] sm:text-[38px] font-medium leading-[1.06] tracking-[-0.015em] text-[#1B1718] mt-2">
            Declaración de Cheques y ECHEQs
          </h1>
          <p className="text-[14px] text-[#4E4348] mt-1">
            Cuenta habilitada: {cliente.nombreFantasia} · Hasta{' '}
            <span className="font-semibold text-[#1B1718] mibi-tabular">
              {plazoMaxEfectivo} días
            </span>{' '}
            · Máximo {maxCheques} valores · 0% recargo.
          </p>
        </div>

        <div className="rounded-full bg-[#FCEBF2] border border-[#E9C1D3] px-4 py-1.5 text-[12px] font-semibold text-[#1B1718] mibi-tabular self-start sm:self-center">
          Total Factura A: {formatARS(summary.totalFacturado)}
        </div>
      </div>

      <form
        onSubmit={handleSubmit}
        className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-start"
      >
        {/* Columna izquierda: modalidad, planes y cheques */}
        <div className="lg:col-span-7 space-y-6">
          {/* Selector de modalidad e instrucciones */}
          <section className="rounded-[22px] bg-[#FFF4F8] border border-[#E9C1D3] p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="mibi-display text-[20px] font-medium text-[#1B1718]">
                1. Elegí cómo vas a emitir los valores
              </h2>
              <div className="flex items-center gap-2">
                {permiteEcheq && (
                  <button
                    type="button"
                    onClick={() => handleSelectModalidad('ECHEQ')}
                    className={`h-9 px-4 rounded-full text-[12px] font-semibold border transition-colors ${
                      modalidadPreferida === 'ECHEQ'
                        ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                        : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                    }`}
                  >
                    ECHEQ (digital)
                  </button>
                )}
                {permiteFisico && (
                  <button
                    type="button"
                    onClick={() => handleSelectModalidad('FISICO')}
                    className={`h-9 px-4 rounded-full text-[12px] font-semibold border transition-colors ${
                      modalidadPreferida === 'FISICO'
                        ? 'bg-[#F4B6CE] text-[#1B1718] border-[#F4B6CE]'
                        : 'bg-[#FFFDFE] text-[#4E4348] border-[#E9C1D3] hover:bg-[#FCEBF2]'
                    }`}
                  >
                    Cheque físico
                  </button>
                )}
              </div>
            </div>

            {ningunoHabilitado ? (
              <p className="text-[13px] text-[#991B1B]">
                En este momento no hay modalidades de cheques habilitadas desde tienda.
              </p>
            ) : modalidadPreferida === 'ECHEQ' ? (
              <div className="rounded-[16px] bg-[#FFFDFE] border border-[#F2DCE6] p-4 space-y-2 text-[13px] text-[#4E4348]">
                <p className="font-semibold text-[#1B1718]">
                  Datos para emitir tu ECHEQ desde home banking
                </p>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 mibi-tabular">
                    <p>
                      A la orden de:{' '}
                      <span className="font-semibold text-[#1B1718]">
                        {config.chequesRazonDestinatario || 'MIBI'}
                      </span>
                    </p>
                    <p>
                      CUIT:{' '}
                      <span className="font-semibold text-[#1B1718]">
                        {config.chequesCuitDestinatario || 'Consultar por WhatsApp'}
                      </span>
                    </p>
                  </div>
                  {config.chequesCuitDestinatario && (
                    <button
                      type="button"
                      onClick={handleCopyCuit}
                      className="h-8 px-4 rounded-full bg-[#FCEBF2] border border-[#E9C1D3] text-[12px] font-semibold text-[#1B1718] hover:bg-[#F9D5E4] transition-colors"
                    >
                      {copiadoCuit ? 'CUIT copiado' : 'Copiar CUIT'}
                    </button>
                  )}
                </div>
                <p className="text-[12px] text-[#76686F]">
                  Podés confirmar primero el pedido con tus fechas y subir los comprobantes enseguida o desde Mis pedidos.
                </p>
              </div>
            ) : (
              <div className="rounded-[16px] bg-[#FFFDFE] border border-[#F2DCE6] p-4 space-y-1.5 text-[13px] text-[#4E4348]">
                <p className="font-semibold text-[#1B1718]">Entrega de cheques físicos</p>
                <p>
                  Extendelos a la orden de{' '}
                  <span className="font-semibold text-[#1B1718]">
                    {config.chequesRazonDestinatario || 'MIBI'}
                  </span>{' '}
                  y acercalos a{' '}
                  <span className="font-semibold text-[#1B1718]">
                    Ciudad de la Paz 2467, Belgrano, CABA (Lunes a viernes de 9 a 18 hs)
                  </span>{' '}
                  o envianos foto del frente/dorso al confirmar para acelerar la verificación.
                </p>
              </div>
            )}
          </section>

          {/* Planes rápidos */}
          <section className="space-y-3">
            <h2 className="mibi-display text-[20px] font-medium text-[#1B1718]">
              2. Planes sugeridos o carga manual
            </h2>
            <div className="flex flex-wrap gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => applyPreset(p.days)}
                  className="h-9 px-4 rounded-full bg-[#FFFDFE] border border-[#E9C1D3] text-[12px] font-semibold text-[#1B1718] hover:bg-[#FCEBF2] transition-colors"
                >
                  {p.label}
                </button>
              ))}
            </div>
          </section>

          {/* Lista editable de cheques */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h3 className="mibi-display text-[19px] font-medium text-[#1B1718]">
                Detalle de valores ({rows.length}/{maxCheques})
              </h3>
              {rows.length < maxCheques && (
                <button
                  type="button"
                  onClick={addRow}
                  className="h-8 px-4 rounded-full bg-[#FCEBF2] border border-[#E9C1D3] text-[12px] font-semibold text-[#1B1718] hover:bg-[#F9D5E4] transition-colors"
                >
                  + Agregar cheque
                </button>
              )}
            </div>

            <div className="space-y-4">
              {rows.map((row, idx) => {
                const dateError = rowDateErrors.get(row.uid);
                const diasDesdeHoy = diffDaysISO(row.fechaAcreditacion, hoy);
                const amountVal = Number.parseFloat(row.montoStr.replace(',', '.'));
                const amountError =
                  !Number.isFinite(amountVal) || amountVal <= 0 ? 'Ingresá un importe mayor a $0.' : '';

                return (
                  <div
                    key={row.uid}
                    className="rounded-[20px] bg-[#FFFDFE] border border-[#E9C1D3] p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[13px] font-semibold text-[#1B1718] mibi-tabular">
                        Cheque #{idx + 1}
                        {diasDesdeHoy !== null && diasDesdeHoy >= 0 ? (
                          <span className="ml-2 font-normal text-[#76686F]">
                            ({diasDesdeHoy === 0 ? 'al día' : `a ${diasDesdeHoy} días`})
                          </span>
                        ) : null}
                      </span>

                      {rows.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeRow(row.uid)}
                          className="text-[12px] font-semibold text-[#991B1B] underline underline-offset-4 hover:opacity-80"
                        >
                          Quitar
                        </button>
                      )}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      {/* Monto */}
                      <div>
                        <label
                          htmlFor={`chk-monto-${row.uid}`}
                          className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                        >
                          Importe (ARS)
                        </label>
                        <input
                          id={`chk-monto-${row.uid}`}
                          type="number"
                          step="0.01"
                          min="1"
                          value={row.montoStr}
                          onWheel={(e) => e.currentTarget.blur()}
                          onChange={(e) => updateRow(row.uid, { montoStr: e.target.value })}
                          placeholder="0.00"
                          className="w-full h-11 px-3.5 rounded-[12px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] mibi-tabular focus:outline-none"
                        />
                        {amountError && (
                          <p className="mt-1 text-[11px] text-[#991B1B]">{amountError}</p>
                        )}
                      </div>

                      {/* Fecha de cobro */}
                      <div>
                        <label
                          htmlFor={`chk-fecha-${row.uid}`}
                          className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                        >
                          Fecha de cobro / acreditación
                        </label>
                        <input
                          id={`chk-fecha-${row.uid}`}
                          type="date"
                          min={hoy}
                          max={addDaysISO(hoy, plazoMaxEfectivo)}
                          value={row.fechaAcreditacion}
                          onChange={(e) => updateRow(row.uid, { fechaAcreditacion: e.target.value })}
                          className="w-full h-11 px-3.5 rounded-[12px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[14px] text-[#1B1718] mibi-tabular focus:outline-none"
                        />
                        {dateError && (
                          <p className="mt-1 text-[11px] text-[#991B1B]">{dateError}</p>
                        )}
                      </div>

                      {/* Modalidad por valor */}
                      <div>
                        <span className="block text-[12px] font-semibold text-[#4E4348] mb-1.5">
                          Modalidad
                        </span>
                        <HoverDropdown
                          variant="field"
                          align="left"
                          ariaLabel={`Modalidad cheque ${idx + 1}`}
                          options={tipoOptions}
                          value={row.tipo}
                          onSelect={(val) => updateRow(row.uid, { tipo: val as TipoCheque })}
                        />
                      </div>

                      {/* Banco */}
                      <div>
                        <span className="block text-[12px] font-semibold text-[#4E4348] mb-1.5">
                          Banco emisor
                        </span>
                        <HoverDropdown
                          variant="field"
                          align="left"
                          ariaLabel={`Banco cheque ${idx + 1}`}
                          options={bancoOptions}
                          value={row.bancoSelect}
                          onSelect={(val) => updateRow(row.uid, { bancoSelect: val })}
                          panelWidthClass="min-w-[230px]"
                        />
                        {row.bancoSelect === 'Otro banco' && (
                          <input
                            type="text"
                            value={row.bancoOtro}
                            onChange={(e) => updateRow(row.uid, { bancoOtro: e.target.value })}
                            placeholder="Escribí el nombre del banco"
                            className="mt-2 w-full h-10 px-3 rounded-[10px] bg-[#FFF4F8]/60 border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                          />
                        )}
                      </div>

                      {/* Numero */}
                      <div>
                        <label
                          htmlFor={`chk-num-${row.uid}`}
                          className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                        >
                          N.º de cheque (opcional)
                        </label>
                        <input
                          id={`chk-num-${row.uid}`}
                          type="text"
                          value={row.numeroCheque}
                          onChange={(e) => updateRow(row.uid, { numeroCheque: e.target.value })}
                          placeholder="Podés completarlo al subir foto"
                          className="w-full h-10 px-3.5 rounded-[12px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] placeholder:text-[#9B8E94] mibi-tabular focus:outline-none"
                        />
                      </div>

                      {/* Emisor / Librador */}
                      <div>
                        <label
                          htmlFor={`chk-emi-${row.uid}`}
                          className="block text-[12px] font-semibold text-[#4E4348] mb-1.5"
                        >
                          Librador / Razón social
                        </label>
                        <input
                          id={`chk-emi-${row.uid}`}
                          type="text"
                          value={row.emisor}
                          onChange={(e) => updateRow(row.uid, { emisor: e.target.value })}
                          placeholder="Titular de la cuenta"
                          className="w-full h-10 px-3.5 rounded-[12px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Cierre matemático en tiempo real */}
            <div
              className={`rounded-[18px] border p-4 flex flex-wrap items-center justify-between gap-3 ${
                diffCents === 0
                  ? 'bg-[#F3FAF6] border-[#D4EBD9]'
                  : 'bg-[#FFF4F8] border-[#E9C1D3]'
              }`}
            >
              <div className="space-y-0.5 text-[13px] mibi-tabular">
                <p className="text-[#4E4348]">
                  Declarado en cheques:{' '}
                  <span className="font-semibold text-[#1B1718]">
                    {formatARS(fromCents(sumaChequesCents))}
                  </span>{' '}
                  / Total pedido:{' '}
                  <span className="font-semibold text-[#1B1718]">
                    {formatARS(summary.totalFacturado)}
                  </span>
                </p>
                {diffCents === 0 ? (
                  <p className="text-[12px] font-semibold text-[#14532D]">
                    Total cubierto al 100%. Podés confirmar tu pedido.
                  </p>
                ) : (
                  <p className="text-[12px] font-semibold text-[#991B1B]">
                    {diffCents > 0
                      ? `Faltan cubrir ${formatARS(fromCents(diffCents))}`
                      : `Excede el total en ${formatARS(fromCents(Math.abs(diffCents)))}`}
                  </p>
                )}
              </div>

              {canAdjustLast && (
                <button
                  type="button"
                  onClick={handleAjustarUltimoCheque}
                  className="h-9 px-4 rounded-full bg-[#F4B6CE] text-[#1B1718] text-[12px] font-semibold hover:bg-[#EE9EC0] transition-colors"
                >
                  Ajustar último cheque
                </button>
              )}
            </div>
          </section>
        </div>

        {/* Columna derecha sticky: entrega y resumen */}
        <aside className="lg:col-span-5 lg:sticky lg:top-24 rounded-[24px] border border-[#E9C1D3] bg-[#FFF4F8] p-6 space-y-5">
          <div className="flex items-baseline justify-between border-b border-[#E9C1D3] pb-3">
            <h2 className="mibi-display text-[20px] font-medium text-[#1B1718]">
              Resumen del pedido
            </h2>
            <span className="text-[12px] text-[#76686F] mibi-tabular">
              {summary.totalUnidades} u.
            </span>
          </div>

          <div className="space-y-3 text-[13px]">
            <div>
              <label
                htmlFor="chk-entrega-dom"
                className="block text-[12px] font-semibold text-[#4E4348] mb-1"
              >
                Domicilio de entrega
              </label>
              <input
                id="chk-entrega-dom"
                type="text"
                value={domicilioEntrega}
                onChange={(e) => setDomicilioEntrega(e.target.value)}
                className="w-full h-10 px-3 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="chk-entrega-loc"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                >
                  Localidad
                </label>
                <input
                  id="chk-entrega-loc"
                  type="text"
                  value={localidad}
                  onChange={(e) => setLocalidad(e.target.value)}
                  className="w-full h-10 px-3 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>
              <div>
                <label
                  htmlFor="chk-entrega-prov"
                  className="block text-[12px] font-semibold text-[#4E4348] mb-1"
                >
                  Provincia
                </label>
                <input
                  id="chk-entrega-prov"
                  type="text"
                  value={provincia}
                  onChange={(e) => setProvincia(e.target.value)}
                  className="w-full h-10 px-3 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="chk-entrega-trans"
                className="block text-[12px] font-semibold text-[#4E4348] mb-1"
              >
                Transporte / Expreso
              </label>
              <input
                id="chk-entrega-trans"
                type="text"
                value={transporte}
                onChange={(e) => setTransporte(e.target.value)}
                placeholder="Expreso o retiro en Belgrano"
                className="w-full h-10 px-3 rounded-[10px] bg-[#FFFDFE] border border-[#E5C8D6] focus:border-[#1B1718] text-[13px] text-[#1B1718] focus:outline-none"
              />
            </div>
          </div>

          <div className="space-y-1.5 pt-3 border-t border-[#E9C1D3] text-[13px] mibi-tabular text-[#4E4348]">
            <div className="flex justify-between">
              <span>Subtotal neto</span>
              <span className="text-[#1B1718]">{formatARS(summary.subtotalNeto)}</span>
            </div>
            {summary.descuentoPorc > 0 && (
              <div className="flex justify-between text-[#14532D] font-medium">
                <span>Bonificación (-{summary.descuentoPorc}%)</span>
                <span>-{formatARS(summary.montoDescuento)}</span>
              </div>
            )}
            <div className="flex justify-between">
              <span>Base imponible</span>
              <span className="text-[#1B1718]">{formatARS(summary.baseImponible)}</span>
            </div>
            <div className="flex justify-between">
              <span>IVA 21%</span>
              <span className="text-[#1B1718]">{formatARS(summary.iva21)}</span>
            </div>
            <div className="pt-2.5 mt-2 border-t border-[#E9C1D3] flex justify-between text-[16px] font-semibold text-[#1B1718]">
              <span>Total final (Factura A)</span>
              <span>{formatARS(summary.totalFacturado)}</span>
            </div>
          </div>

          {!cumpleCompraMinima && (
            <p className="rounded-[12px] bg-[#FDF5F5] border border-[#F2DCE6] px-3.5 py-2.5 text-[12px] text-[#991B1B]">
              Aún no alcanzás la compra mínima mayorista para confirmar el pedido.
            </p>
          )}

          {!validacionCheques.ok && validacionCheques.error && diffCents === 0 && (
            <p className="rounded-[12px] bg-[#FDF5F5] border border-[#F2DCE6] px-3.5 py-2.5 text-[12px] text-[#991B1B]">
              {validacionCheques.error}
            </p>
          )}

          {serverError && (
            <p className="rounded-[12px] bg-[#FDF5F5] border border-[#F2DCE6] px-3.5 py-2.5 text-[12px] text-[#991B1B]">
              {serverError}
            </p>
          )}

          <button
            type="submit"
            disabled={
              submitting || !validacionCheques.ok || !cumpleCompraMinima || ningunoHabilitado
            }
            className="mibi-btn-pink-sweep w-full h-12 rounded-full text-[14px] tracking-[0.02em]"
          >
            <span>
              {submitting
                ? 'Confirmando pedido...'
                : `Confirmar pedido con ${rows.length} ${rows.length === 1 ? 'cheque' : 'cheques'}`}
            </span>
          </button>

          <p className="text-[11px] text-[#76686F] leading-relaxed">
            Tu mercadería queda reservada mientras administración verifica la recepción de los cheques declarados.
          </p>
        </aside>
      </form>
    </div>
  );
}
