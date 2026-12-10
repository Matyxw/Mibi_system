import { NextResponse, type NextRequest } from 'next/server';
import { assertSameOriginCsrf } from '@/lib/auth/cliente-session';
import { AuthError } from '@/lib/dal/auth';
import {
  ComprobanteError,
  obtenerComprobantePagoParaDescargaDal,
  subirComprobantePagoErpDal
} from '@/lib/dal/pagos-comprobantes';

export const runtime = 'nodejs';

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ pagoId: string }> }
): Promise<NextResponse> {
  try {
    assertSameOriginCsrf(req);
    const { pagoId } = await context.params;
    const cleanId = pagoId?.trim() ?? '';
    if (!cleanId) {
      return NextResponse.json(
        { ok: false, code: 'PAGO_INVALIDO', error: 'Identificador de pago inválido.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const formData = await req.formData();
    const rawFile = formData.get('archivo');
    if (!(rawFile instanceof File)) {
      return NextResponse.json(
        { ok: false, code: 'ARCHIVO_REQUERIDO', error: 'Adjuntá un archivo válido.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const inputBuffer = Buffer.from(await rawFile.arrayBuffer());
    const result = await subirComprobantePagoErpDal({
      pagoId: cleanId,
      fileName: rawFile.name || 'comprobante',
      inputBuffer
    });

    return NextResponse.json(
      { ok: true, ...result },
      { status: 200, headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { ok: false, code: error.status === 401 ? 'NO_AUTORIZADO' : 'PROHIBIDO', error: error.message },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (error instanceof ComprobanteError) {
      return NextResponse.json(
        { ok: false, code: error.code, error: error.message },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    const msg = error instanceof Error ? error.message : 'No se pudo subir el comprobante del pago.';
    return NextResponse.json(
      { ok: false, code: 'ERROR_COMPROBANTE', error: msg },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ pagoId: string }> }
): Promise<NextResponse> {
  try {
    const { pagoId } = await context.params;
    const cleanId = pagoId?.trim() ?? '';
    if (!cleanId) {
      return NextResponse.json(
        { error: 'Pago inválido.' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const res = await obtenerComprobantePagoParaDescargaDal(cleanId);
    const safeName = res.nombreArchivo.replace(/["\r\n]/g, '_');
    return new NextResponse(new Uint8Array(res.body), {
      status: 200,
      headers: {
        'Content-Type': res.mimeType,
        'Content-Disposition': `inline; filename="${safeName}"`,
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store'
      }
    });
  } catch (error) {
    if (error instanceof AuthError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    if (error instanceof ComprobanteError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { error: 'No se pudo obtener el comprobante.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
