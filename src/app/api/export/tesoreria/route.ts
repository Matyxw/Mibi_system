import { NextResponse } from 'next/server';
import { AuthError, requireAdmin } from '@/lib/dal/auth';
import { listarPedidosDal } from '@/lib/dal/pedidos';
import { generarExcelTesoreria } from '@/lib/excel-exporter';
import { getTodayARISO } from '@/lib/tiempo-ar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(): Promise<NextResponse> {
  try {
    await requireAdmin();
    const pedidos = await listarPedidosDal();
    const hoyISO = getTodayARISO();
    const buffer = generarExcelTesoreria(pedidos, hoyISO);
    const bodyBuffer = buffer.buffer.slice(
      buffer.byteOffset,
      buffer.byteOffset + buffer.byteLength
    ) as ArrayBuffer;

    return new NextResponse(bodyBuffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="TESORERIA_MIBI_${hoyISO}.xlsx"`,
        'Cache-Control': 'private, no-store',
        'X-Content-Type-Options': 'nosniff'
      }
    });
  } catch (err) {
    if (err instanceof AuthError) {
      return NextResponse.json(
        { error: err.message },
        { status: err.status, headers: { 'Cache-Control': 'no-store' } }
      );
    }
    return NextResponse.json(
      { error: 'Error al exportar planilla de Tesorería.' },
      { status: 500, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
