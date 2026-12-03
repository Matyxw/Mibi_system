import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { CheckoutError, crearPedidoDesdeTiendaDal } from '@/lib/dal/tienda-checkout';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ChequeDeclaradoSchema = z.object({
  monto: z.number().positive(),
  tipo: z.enum(['FISICO', 'ECHEQ']),
  fechaAcreditacion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  numeroCheque: z.string().trim().max(60).optional(),
  banco: z.string().trim().max(80).optional(),
  emisor: z.string().trim().max(120).optional(),
  observaciones: z.string().trim().max(300).optional()
});

const CheckoutSchema = z.object({
  items: z
    .array(
      z.object({
        codigo: z.string().trim().min(1).max(60),
        cantidad: z.number().int().min(1).max(10000)
      })
    )
    .min(1, 'El carrito está vacío.')
    .max(500),
  metodo: z.enum(['QR_MODO', 'TARJETA', 'CUENTA_CORRIENTE', 'CHEQUE_ECHEQ']),
  idempotencyKey: z.string().trim().min(8).max(120),
  domicilioEntrega: z.string().trim().max(240).optional(),
  localidad: z.string().trim().max(120).optional(),
  provincia: z.string().trim().max(120).optional(),
  transporte: z.string().trim().max(120).optional(),
  observaciones: z.string().trim().max(1000).optional(),
  cheques: z.array(ChequeDeclaradoSchema).max(12).optional()
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);
    const { cliente } = await requireClienteSession();

    const raw = (await req.json().catch(() => null)) as unknown;
    const parsed = CheckoutSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonTiendaError(
        'DATOS_INVALIDOS',
        parsed.error.issues[0]?.message ?? 'Revisá los datos del pedido.',
        400
      );
    }

    const res = await crearPedidoDesdeTiendaDal({
      cliente,
      items: parsed.data.items,
      metodo: parsed.data.metodo,
      idempotencyKey: parsed.data.idempotencyKey,
      domicilioEntrega: parsed.data.domicilioEntrega,
      localidad: parsed.data.localidad,
      provincia: parsed.data.provincia,
      transporte: parsed.data.transporte,
      observaciones: parsed.data.observaciones,
      cheques: parsed.data.cheques
    });

    return jsonTiendaOk(res, res.idempotentReplay ? 200 : 201);
  } catch (err) {
    if (err instanceof CheckoutError) {
      return jsonTiendaError(err.code, err.message, err.status, err.details);
    }
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_CHECKOUT', 'No se pudo generar el pedido.', 500);
  }
}
