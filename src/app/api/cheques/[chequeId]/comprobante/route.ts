import { NextResponse, type NextRequest } from 'next/server';
import { AuthError } from '@/lib/dal/auth';
import {
  ComprobanteError,
  obtenerComprobanteChequeParaDescargaDal
} from '@/lib/dal/cheques-comprobantes';
import { StorageNotConfiguredError } from '@/lib/storage/comprobantes-storage';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const sanitizeFilenameHeader = (name: string): string =>
  name.replace(/["\r\n\\]/g, '_').slice(0, 120) || 'comprobante';

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ chequeId: string }> }
) {
  try {
    const { chequeId } = await context.params;
    const cleanChequeId = (chequeId ?? '').trim();
    if (!cleanChequeId) {
      return NextResponse.json({ error: 'Cheque inválido.' }, { status: 400 });
    }

    const res = await obtenerComprobanteChequeParaDescargaDal(cleanChequeId);

    return new NextResponse(new Uint8Array(res.body), {
      status: 200,
      headers: {
        'Content-Type': res.mimeType,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
        'Content-Disposition': `inline; filename="${sanitizeFilenameHeader(res.nombreArchivo)}"`
      }
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof ComprobanteError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    if (err instanceof StorageNotConfiguredError) {
      return NextResponse.json({ error: err.message }, { status: 503 });
    }
    return NextResponse.json({ error: 'No se pudo descargar el comprobante.' }, { status: 500 });
  }
}
