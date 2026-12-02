import type { NextRequest } from 'next/server';
import { z } from 'zod';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import { actualizarPerfilClienteDal } from '@/lib/dal/clientes';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UpdatePerfilSchema = z
  .object({
    whatsapp: z.string().trim().min(6, 'Ingresá un WhatsApp válido.').max(60).optional(),
    domicilioEntrega: z.string().trim().min(4, 'Ingresá un domicilio válido.').max(240).optional(),
    localidad: z.string().trim().min(2).max(120).optional(),
    provincia: z.string().trim().min(2).max(120).optional(),
    transporteHabitual: z.string().trim().max(120).optional()
  })
  .strict();

export async function PATCH(req: NextRequest) {
  try {
    assertSameOriginCsrf(req);
    const { session } = await requireClienteSession();

    const raw = (await req.json().catch(() => null)) as unknown;
    const parsed = UpdatePerfilSchema.safeParse(raw);
    if (!parsed.success) {
      return jsonTiendaError(
        'DATOS_INVALIDOS',
        parsed.error.issues[0]?.message ?? 'Solo podés editar datos de contacto y entrega.',
        400
      );
    }

    const cliente = await actualizarPerfilClienteDal(session.clienteId, parsed.data);
    return jsonTiendaOk({ cliente });
  } catch (err) {
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    return jsonTiendaError('ERROR_PERFIL', 'No se pudo actualizar tu perfil.', 400);
  }
}
