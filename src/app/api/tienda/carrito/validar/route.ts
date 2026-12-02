import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { validarCarritoTiendaDal } from '@/lib/dal/tienda-checkout';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const ValidarCarritoSchema = z.object({
  items: z
    .array(
      z.object({
        codigo: z.string().trim().min(1).max(60),
        cantidad: z.number().int().min(1).max(10000)
      })
    )
    .max(500)
});

export async function POST(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);
    const { cliente } = await requireClienteSession();

    const raw = (await req.json().catch(() => null)) as unknown;
    const parsed = ValidarCarritoSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonTiendaError('DATOS_INVALIDOS', 'El formato del carrito es inválido.', 400);
    }

    const resultado = await validarCarritoTiendaDal(cliente, parsed.data.items);
    return jsonTiendaOk(resultado);
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_VALIDACION', 'No se pudo validar tu carrito.', 500);
  }
}
