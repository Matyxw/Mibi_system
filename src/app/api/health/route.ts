import { sql } from 'drizzle-orm';
import { NextResponse } from 'next/server';
import { getDb, isLocalFallbackMode, readLocalStore } from '@/lib/db';
import { formatDateTimeAR } from '@/lib/tiempo-ar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const HEALTH_TIMEOUT_MS = 3000;

export async function GET(): Promise<NextResponse> {
  const localMode = isLocalFallbackMode();

  try {
    if (localMode) {
      readLocalStore();
    } else {
      const db = getDb();
      let timerId: ReturnType<typeof setTimeout> | null = null;
      const timeoutPromise = new Promise<never>((_, reject) => {
        timerId = setTimeout(() => reject(new Error('health_timeout')), HEALTH_TIMEOUT_MS);
      });
      try {
        await Promise.race([db.execute(sql`SELECT 1`), timeoutPromise]);
      } finally {
        if (timerId !== null) clearTimeout(timerId);
      }
    }

    return NextResponse.json(
      {
        ok: true,
        status: 'healthy',
        mode: localMode ? 'local' : 'postgres',
        timestampAR: formatDateTimeAR(new Date())
      },
      {
        status: 200,
        headers: {
          'Cache-Control': 'no-store'
        }
      }
    );
  } catch {
    return NextResponse.json(
      {
        ok: false,
        status: 'degraded',
        timestampAR: formatDateTimeAR(new Date())
      },
      {
        status: 503,
        headers: {
          'Cache-Control': 'no-store'
        }
      }
    );
  }
}

export async function POST(): Promise<NextResponse> {
  return NextResponse.json(
    { ok: false, error: 'Método no permitido.' },
    { status: 405, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function PUT(): Promise<NextResponse> {
  return NextResponse.json(
    { ok: false, error: 'Método no permitido.' },
    { status: 405, headers: { 'Cache-Control': 'no-store' } }
  );
}

export async function DELETE(): Promise<NextResponse> {
  return NextResponse.json(
    { ok: false, error: 'Método no permitido.' },
    { status: 405, headers: { 'Cache-Control': 'no-store' } }
  );
}
