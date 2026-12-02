import 'server-only';

import { NextResponse } from 'next/server';

export const jsonTiendaOk = <T>(data: T, status = 200): NextResponse =>
  NextResponse.json(
    { ok: true, data },
    {
      status,
      headers: { 'Cache-Control': 'no-store' }
    }
  );

export const jsonTiendaError = (
  code: string,
  error: string,
  status: number,
  details?: unknown
): NextResponse =>
  NextResponse.json(
    details !== undefined ? { ok: false, code, error, details } : { ok: false, code, error },
    {
      status,
      headers: { 'Cache-Control': 'no-store' }
    }
  );
