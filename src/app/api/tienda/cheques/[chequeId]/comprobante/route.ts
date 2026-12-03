import type { NextRequest } from 'next/server';
import { jsonTiendaError, jsonTiendaOk } from '@/lib/api-response';
import { assertSameOriginCsrf, requireClienteSession } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import {
  ComprobanteError,
  subirComprobanteChequeClienteDal
} from '@/lib/dal/cheques-comprobantes';
import { StorageNotConfiguredError } from '@/lib/storage/comprobantes-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ chequeId: string }> }
) {
  try {
    assertSameOriginCsrf(req);
    const { cliente } = await requireClienteSession();
    const { chequeId } = await context.params;
    const cleanChequeId = (chequeId ?? '').trim();
    if (!cleanChequeId) {
      return jsonTiendaError('CHEQUE_INVALIDO', 'Identificador de cheque inválido.', 400);
    }

    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return jsonTiendaError('FORM_INVALIDO', 'Enviá el comprobante mediante formulario.', 400);
    }

    const file = formData.get('file') ?? formData.get('archivo');
    if (!(file instanceof File)) {
      return jsonTiendaError('ARCHIVO_FALTANTE', 'Adjuntá una foto o archivo PDF.', 400);
    }

    const numeroRaw = formData.get('numeroCheque');
    const bancoRaw = formData.get('banco');
    const arrayBuffer = await file.arrayBuffer();

    const result = await subirComprobanteChequeClienteDal({
      clienteId: cliente.id,
      chequeId: cleanChequeId,
      fileName: file.name || 'comprobante',
      inputBuffer: Buffer.from(arrayBuffer),
      ...(typeof numeroRaw === 'string' && numeroRaw.trim() ? { numeroCheque: numeroRaw } : {}),
      ...(typeof bancoRaw === 'string' && bancoRaw.trim() ? { banco: bancoRaw } : {})
    });

    return jsonTiendaOk(result, 200);
  } catch (err) {
    if (err instanceof ComprobanteError) {
      return jsonTiendaError(err.code, err.message, err.status);
    }
    if (err instanceof AuthError) {
      return jsonTiendaError('NO_AUTORIZADO', err.message, err.status);
    }
    if (err instanceof StorageNotConfiguredError) {
      return jsonTiendaError('ALMACENAMIENTO_NO_CONFIGURADO', err.message, 503);
    }
    return jsonTiendaError('ERROR_COMPROBANTE', 'No se pudo procesar el comprobante.', 500);
  }
}
