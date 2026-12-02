import 'server-only';

import { formatARS } from '@/lib/finanzas';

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
  await enviarEmailResendNoBloqueante({
    to: params.email,
    subject: `MIBI Mayorista — Pedido #${params.numeroPedido} recibido`,
    html: `<div style="font-family:sans-serif;color:#111111;max-width:560px">
      <p>Hola ${params.nombreFantasia},</p>
      <p>Registramos tu pedido mayorista <strong>#${params.numeroPedido}</strong> por un total final de <strong>${formatARS(params.totalFacturado)}</strong>.</p>
      <p>Podés seguir el avance de armado, acreditación y envío desde tu panel Mi Cuenta.</p>
      <p style="color:#63636B;font-size:12px">Mibi® · Belgrano, CABA · WhatsApp 11-5606-9384</p>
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
  const detalleSaldo =
    params.saldoPendiente <= 0
      ? 'El pedido quedó acreditado al 100% y pasa a preparación.'
      : `Queda un saldo pendiente de ${formatARS(params.saldoPendiente)} en tramos restantes.`;
  await enviarEmailResendNoBloqueante({
    to: params.email,
    subject: `MIBI Mayorista — Pago acreditado en pedido #${params.numeroPedido}`,
    html: `<div style="font-family:sans-serif;color:#111111;max-width:560px">
      <p>Hola ${params.nombreFantasia},</p>
      <p>Confirmamos la acreditación de <strong>${formatARS(params.montoAcreditado)}</strong> en tu pedido <strong>#${params.numeroPedido}</strong>.</p>
      <p>${detalleSaldo}</p>
      <p style="color:#63636B;font-size:12px">Mibi® · Belgrano, CABA · WhatsApp 11-5606-9384</p>
    </div>`
  });
};
