import 'server-only';

import { formatARS } from '@/lib/finanzas';

const EMAIL_TIMEOUT_MS = 8_000;

export const escapeHtml = (raw: string): string =>
  raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

interface EmailPayload {
  to: string;
  subject: string;
  html: string;
}

const enviarEmailResendNoBloqueante = async (payload: EmailPayload): Promise<void> => {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  if (!apiKey || !from || !payload.to) return;

  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        from,
        to: [payload.to],
        subject: payload.subject,
        html: payload.html
      })
    });
  } catch {
    // Nunca interrumpe la confirmación operativa del pedido ni del webhook
  }
};

export const notificarPedidoRecibidoEmail = async (params: {
  email: string;
  nombreFantasia: string;
  numeroPedido: string;
  totalFacturado: number;
}): Promise<void> => {
  const nombreSafe = escapeHtml(params.nombreFantasia);
  const pedidoSafe = escapeHtml(params.numeroPedido);
  const totalSafe = escapeHtml(formatARS(params.totalFacturado));

  await enviarEmailResendNoBloqueante({
    to: params.email,
    subject: `MIBI Mayorista — Pedido #${params.numeroPedido} recibido`,
    html: `<div style="font-family:sans-serif;color:#111111;max-width:560px">
      <p>Hola ${nombreSafe},</p>
      <p>Registramos tu pedido mayorista <strong>#${pedidoSafe}</strong> por un total final de <strong>${totalSafe}</strong>.</p>
      <p>Podés seguir el avance de armado, acreditación y envío desde tu panel Mi Cuenta.</p>
      <p style="color:#63636B;font-size:12px">Mibi® · Ciudad de la Paz 2467, Belgrano, CABA · WhatsApp 11-5606-9384</p>
    </div>`
  });
};

export const notificarPagoAprobadoEmail = async (params: {
  email: string;
  nombreFantasia: string;
  numeroPedido: string;
  montoAcreditado: number;
  saldoPendiente: number;
}): Promise<void> => {
  const nombreSafe = escapeHtml(params.nombreFantasia);
  const pedidoSafe = escapeHtml(params.numeroPedido);
  const acreditadoSafe = escapeHtml(formatARS(params.montoAcreditado));
  const saldoSafe = escapeHtml(formatARS(params.saldoPendiente));
  const detalleSaldo =
    params.saldoPendiente <= 0
      ? 'El pedido quedó acreditado al 100% y pasa a preparación.'
      : `Queda un saldo pendiente de ${saldoSafe} en tramos restantes.`;
  await enviarEmailResendNoBloqueante({
    to: params.email,
    subject: `MIBI Mayorista — Pago acreditado en pedido #${params.numeroPedido}`,
    html: `<div style="font-family:sans-serif;color:#111111;max-width:560px">
      <p>Hola ${nombreSafe},</p>
      <p>Confirmamos la acreditación de <strong>${acreditadoSafe}</strong> en tu pedido <strong>#${pedidoSafe}</strong>.</p>
      <p>${detalleSaldo}</p>
      <p style="color:#63636B;font-size:12px">Mibi® · Ciudad de la Paz 2467, Belgrano, CABA · WhatsApp 11-5606-9384</p>
    </div>`
  });
};
