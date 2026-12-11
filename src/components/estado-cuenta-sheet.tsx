'use client';

import { createPortal } from 'react-dom';
import { formatARS, MEDIOS_PAGO_LEDGER_LABELS, ordenarChequesPedido, ordenarPagosPedido, toCents } from '@/lib/finanzas';
import type { CuentaCorrienteCliente } from '@/lib/tesoreria';
import { formatDateAR, formatDateTimeAR, formatShortDateAR, getTodayARISO } from '@/lib/tiempo-ar';
import type { ChequePedido, PagoPedido } from '@/lib/types';

export const buildNombreArchivoEstadoCuentaPdf = (
  nombreCliente: string,
  hoyISO: string = getTodayARISO()
): string => {
  const safe = nombreCliente
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 42);
  return `Estado_Cuenta_MIBI_${safe || 'Cliente'}_${hoyISO}`;
};

interface EstadoCuentaSheetProps {
  cuenta: CuentaCorrienteCliente;
  emitidoAt?: Date;
}

export function EstadoCuentaSheet({ cuenta, emitidoAt }: EstadoCuentaSheetProps) {
  if (typeof document === 'undefined') return null;

  const fechaEmisionDate = emitidoAt ?? new Date();
  const fechaCorteAR = formatDateAR(fechaEmisionDate);
  const fechaHoraEmisionAR = formatDateTimeAR(fechaEmisionDate);

  // Pedidos abiertos primero, luego los más recientes hasta completar detalle limpio A4
  const pedidosOrdenados = [...cuenta.pedidos].sort((a, b) => {
    const aAbierto = toCents(a.saldoPendiente) > 0 || toCents(a.deudaSinRespaldo) > 0 ? 0 : 1;
    const bAbierto = toCents(b.saldoPendiente) > 0 || toCents(b.deudaSinRespaldo) > 0 ? 0 : 1;
    if (aAbierto !== bAbierto) return aAbierto - bAbierto;
    return b.fechaPedido.localeCompare(a.fechaPedido);
  });

  const chequesCartera: Array<{ cheque: ChequePedido; numeroPedido: string }> = [];
  const cobrosAcreditados: Array<{ pago: PagoPedido; numeroPedido: string }> = [];

  for (const ped of cuenta.pedidos) {
    for (const ch of ped.cheques ?? []) {
      if (ch.estado === 'PENDIENTE' || ch.estado === 'POR_RECIBIR') {
        chequesCartera.push({ cheque: ch, numeroPedido: ped.numeroPedido });
      }
    }
    for (const pg of ped.pagos ?? []) {
      if (pg.estado === 'ACREDITADO') {
        cobrosAcreditados.push({ pago: pg, numeroPedido: ped.numeroPedido });
      }
    }
  }

  const chequesOrdenados = ordenarChequesPedido(chequesCartera.map((x) => x.cheque)).map((ch) => {
    const ref = chequesCartera.find((x) => x.cheque.id === ch.id);
    return { cheque: ch, numeroPedido: ref?.numeroPedido ?? '' };
  });

  const cobrosOrdenados = ordenarPagosPedido(cobrosAcreditados.map((x) => x.pago))
    .slice(0, 10)
    .map((pg) => {
      const ref = cobrosAcreditados.find((x) => x.pago.id === pg.id);
      return { pago: pg, numeroPedido: ref?.numeroPedido ?? '' };
    });

  return createPortal(
    <div
      className="hidden print:block mibi-estado-cuenta-print-root"
      style={{ backgroundColor: '#FFFFFF', color: '#111111' }}
    >
      <div
        className="w-full"
        style={{ backgroundColor: '#FFFFFF', color: '#111111', fontFamily: 'system-ui, -apple-system, sans-serif' }}
      >
        {/* Cabecera Oficial MIBI */}
        <header
          className="flex items-start justify-between gap-4 pb-4 mb-4"
          style={{ borderBottom: '1.5px solid #111111' }}
        >
          <div className="space-y-1.5">
            <img src="/mibi-logo-pink.png" alt="MIBI" className="h-[28px] w-auto object-contain" />
            <div className="text-[10px] leading-relaxed" style={{ color: '#4B5563' }}>
              <div>Ciudad de la Paz 2467, Belgrano, CABA · CUIT 27-31098659-9</div>
              <div>WhatsApp 11-5606-9384 · contacto@mibi.com.ar</div>
            </div>
          </div>

          <div className="text-right space-y-1">
            <div className="text-[14px] font-bold tracking-tight" style={{ color: '#111111' }}>
              RESUMEN DE CUENTA CORRIENTE
            </div>
            <div className="text-[10.5px] erp-num" style={{ color: '#374151' }}>
              Emisión: {fechaHoraEmisionAR} (AR)
            </div>
            <div className="text-[10px]" style={{ color: '#6B7280' }}>
              Moneda: Pesos Argentinos (ARS)
            </div>
          </div>
        </header>

        {/* Bloque Cliente + Franja de 4 cifras */}
        <section
          className="mibi-estado-cuenta-avoid-break rounded-lg p-3.5 mb-5"
          style={{ border: '1px solid #D1D5DB', backgroundColor: '#FAFAFA' }}
        >
          <div className="flex flex-wrap items-baseline justify-between gap-2 pb-2.5 mb-2.5" style={{ borderBottom: '1px solid #E5E7EB' }}>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider font-semibold" style={{ color: '#6B7280' }}>
                Cliente / Comercio Mayorista
              </div>
              <div className="text-[14px] font-bold" style={{ color: '#111111' }}>
                {cuenta.nombreVisible}
              </div>
              {cuenta.vendedores.length > 0 && (
                <div className="text-[10px]" style={{ color: '#4B5563' }}>
                  Vendedor asignado: {cuenta.vendedores.join(', ')}
                </div>
              )}
            </div>
            <div className="text-right text-[10.5px] erp-num" style={{ color: '#374151' }}>
              <div>Fecha de corte: {fechaCorteAR}</div>
              <div>
                {cuenta.cantidadPedidosAbiertos} pedido(s) abierto(s) · {cuenta.cantidadPedidos} en total
              </div>
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3 erp-num">
            <div>
              <div className="text-[9.5px] uppercase tracking-wider" style={{ color: '#6B7280' }}>
                Total Facturado
              </div>
              <div className="text-[13px] font-semibold" style={{ color: '#111111' }}>
                {formatARS(cuenta.totalFacturado)}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider" style={{ color: '#6B7280' }}>
                Cobrado en Mano
              </div>
              <div className="text-[13px] font-semibold" style={{ color: '#047857' }}>
                {formatARS(cuenta.totalCobrado)}
              </div>
            </div>
            <div>
              <div className="text-[9.5px] uppercase tracking-wider" style={{ color: '#6B7280' }}>
                En Cheques Cartera
              </div>
              <div className="text-[13px] font-semibold" style={{ color: '#B45309' }}>
                {formatARS(cuenta.totalEnChequesPendientes)}
              </div>
            </div>
            <div
              className="rounded px-2.5 py-1 text-right"
              style={{
                backgroundColor: toCents(cuenta.totalSinCubrir) > 0 ? '#FEF2F2' : '#ECFDF5',
                border: toCents(cuenta.totalSinCubrir) > 0 ? '1px solid #FECACA' : '1px solid #A7F3D0'
              }}
            >
              <div
                className="text-[9.5px] uppercase tracking-wider font-semibold"
                style={{ color: toCents(cuenta.totalSinCubrir) > 0 ? '#991B1B' : '#065F46' }}
              >
                Saldo Sin Cubrir
              </div>
              <div
                className="text-[14px] font-bold"
                style={{ color: toCents(cuenta.totalSinCubrir) > 0 ? '#991B1B' : '#065F46' }}
              >
                {formatARS(cuenta.totalSinCubrir)}
              </div>
            </div>
          </div>
        </section>

        {/* Tabla 1: Detalle de Pedidos */}
        <section className="mb-5">
          <h2 className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>
            Detalle de Pedidos
          </h2>
          <table className="w-full text-[10.5px] border-collapse">
            <thead>
              <tr style={{ borderBottom: '1.5px solid #111111', backgroundColor: '#F3F4F6' }}>
                <th className="py-1.5 px-2 text-left font-semibold">#Pedido</th>
                <th className="py-1.5 px-2 text-left font-semibold">Fecha</th>
                <th className="py-1.5 px-2 text-left font-semibold">Estado</th>
                <th className="py-1.5 px-2 text-right font-semibold">Facturado</th>
                <th className="py-1.5 px-2 text-right font-semibold">Cobrado</th>
                <th className="py-1.5 px-2 text-right font-semibold">En Cheques</th>
                <th className="py-1.5 px-2 text-right font-semibold">Sin Cubrir</th>
              </tr>
            </thead>
            <tbody>
              {pedidosOrdenados.map((p) => (
                <tr key={p.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                  <td className="py-1.5 px-2 font-semibold erp-num">#{p.numeroPedido}</td>
                  <td className="py-1.5 px-2 erp-num">{formatDateAR(p.fechaPedido)}</td>
                  <td className="py-1.5 px-2">
                    {p.estadoPago} · {p.estadoEnvio}
                  </td>
                  <td className="py-1.5 px-2 text-right erp-num">{formatARS(p.totalFacturado)}</td>
                  <td className="py-1.5 px-2 text-right erp-num">{formatARS(p.montoAbonado)}</td>
                  <td className="py-1.5 px-2 text-right erp-num">{formatARS(p.montoCheque)}</td>
                  <td className="py-1.5 px-2 text-right font-semibold erp-num">
                    {formatARS(p.deudaSinRespaldo)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {/* Tabla 2: Cartera de Cheques (solo si tiene pendientes o por recibir) */}
        {chequesOrdenados.length > 0 && (
          <section className="mb-5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>
              Cartera de Cheques Pendientes / Por Recibir
            </h2>
            <table className="w-full text-[10.5px] border-collapse">
              <thead>
                <tr style={{ borderBottom: '1.5px solid #111111', backgroundColor: '#F3F4F6' }}>
                  <th className="py-1.5 px-2 text-left font-semibold">Fecha Cobro</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Tipo</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Banco</th>
                  <th className="py-1.5 px-2 text-left font-semibold">N.º / Pedido</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Estado</th>
                  <th className="py-1.5 px-2 text-right font-semibold">Monto</th>
                </tr>
              </thead>
              <tbody>
                {chequesOrdenados.map(({ cheque, numeroPedido }) => (
                  <tr key={cheque.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <td className="py-1.5 px-2 erp-num">
                      {cheque.fechaAcreditacion ? formatDateAR(cheque.fechaAcreditacion) : '—'}
                    </td>
                    <td className="py-1.5 px-2">{cheque.tipo === 'ECHEQ' ? 'ECHEQ' : 'Físico'}</td>
                    <td className="py-1.5 px-2">{cheque.banco || '—'}</td>
                    <td className="py-1.5 px-2 erp-num">
                      {cheque.numeroCheque ? `#${cheque.numeroCheque}` : '—'}
                      {numeroPedido ? ` (Ped. #${numeroPedido})` : ''}
                    </td>
                    <td className="py-1.5 px-2">
                      {cheque.estado === 'POR_RECIBIR' ? 'Por recibir' : 'En cartera'}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold erp-num">
                      {formatARS(cheque.monto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Tabla 3: Últimos Cobros Acreditados (hasta 10 más recientes) */}
        {cobrosOrdenados.length > 0 && (
          <section className="mb-5">
            <h2 className="text-[11px] font-bold uppercase tracking-wider mb-1.5" style={{ color: '#111111' }}>
              Últimos Cobros Acreditados
            </h2>
            <table className="w-full text-[10.5px] border-collapse">
              <thead>
                <tr style={{ borderBottom: '1.5px solid #111111', backgroundColor: '#F3F4F6' }}>
                  <th className="py-1.5 px-2 text-left font-semibold">Fecha</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Medio</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Cuenta</th>
                  <th className="py-1.5 px-2 text-left font-semibold">Referencia / Pedido</th>
                  <th className="py-1.5 px-2 text-right font-semibold">Monto</th>
                </tr>
              </thead>
              <tbody>
                {cobrosOrdenados.map(({ pago, numeroPedido }) => (
                  <tr key={pago.id} style={{ borderBottom: '1px solid #E5E7EB' }}>
                    <td className="py-1.5 px-2 erp-num">{formatShortDateAR(pago.fechaPago)}</td>
                    <td className="py-1.5 px-2">{MEDIOS_PAGO_LEDGER_LABELS[pago.medio] ?? pago.medio}</td>
                    <td className="py-1.5 px-2">{pago.cuentaDestino}</td>
                    <td className="py-1.5 px-2 erp-num">
                      {pago.referencia ? `${pago.referencia} · ` : ''}
                      {numeroPedido ? `Pedido #${numeroPedido}` : '—'}
                    </td>
                    <td className="py-1.5 px-2 text-right font-semibold erp-num">
                      {formatARS(pago.monto)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {/* Pie limpio */}
        <footer
          className="mibi-estado-cuenta-avoid-break pt-3 mt-4 text-[9.5px] flex items-center justify-between gap-2"
          style={{ borderTop: '1px solid #D1D5DB', color: '#6B7280' }}
        >
          <span>Documento informativo de cuenta corriente · MIBI Mayorista</span>
          <span className="erp-num">Emitido el {fechaHoraEmisionAR} (hora Buenos Aires)</span>
        </footer>
      </div>
    </div>,
    document.body
  );
}
