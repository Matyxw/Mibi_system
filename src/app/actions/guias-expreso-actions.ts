'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AuthError, requireSession } from '@/lib/dal/auth';
import {
  actualizarGuiaExpresoDal,
  anularGuiaExpresoDal,
  crearGuiaExpresoDal,
  listarGuiasExpresoDal,
  obtenerDatosAutocompletadoGuiaPedidoDal
} from '@/lib/dal/guias-expreso';
import { ConflictError } from '@/lib/dal/pedidos';
import type { GuiaExpresoAutocompletadoDTO, GuiaExpresoRecord } from '@/lib/types';
import type { ActionResponse } from './pedidos-actions';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const GuiaExpresoItemSchema = z.object({
  id: z.string().min(1).max(80),
  cantBultos: z.number().int('La cantidad de bultos debe ser entera.').min(0).max(10_000),
  envase: z.string().max(60),
  marcas: z.string().max(80),
  contenido: z.string().max(300),
  kilos: z.number().min(0).max(100_000).nullable(),
  tarifa: z.number().min(0).max(100_000_000).nullable(),
  importe: z.number().min(0).max(100_000_000).nullable(),
  observaciones: z.string().max(240)
});

const FechaRecepcionSchema = z
  .union([
    z.literal(''),
    z.null(),
    z.string().regex(ISO_DATE_RE, 'Fecha de recepción inválida (YYYY-MM-DD).')
  ])
  .optional()
  .transform((val) => (val === '' || val === undefined ? null : val));

const CrearGuiaExpresoSchema = z.object({
  clientRequestId: z.string().uuid('Identificador de solicitud inválido.').optional(),
  pedidoId: z.string().min(1).nullable().optional(),
  clienteId: z.string().min(1).nullable().optional(),
  fechaEmision: z.string().regex(ISO_DATE_RE, 'Fecha de emisión inválida (YYYY-MM-DD).'),
  procedencia: z.string().trim().min(1, 'Indicá la procedencia.').max(140),
  destino: z.string().trim().max(240),
  consignatario: z.string().trim().min(1, 'Indicá el consignatario.').max(200),
  expreso: z.string().trim().max(120),
  documentacionAcompania: z.string().trim().max(200),
  items: z.array(GuiaExpresoItemSchema).min(1, 'Agregá al menos un renglón de bultos.').max(30),
  valorDeclarado: z.number().min(0).max(500_000_000).nullable().optional(),
  importeSeguro: z.number().min(0).max(500_000_000).nullable().optional(),
  fechaRecepcion: FechaRecepcionSchema,
  observacionesGenerales: z.string().max(400).optional(),
  sincronizarTransporte: z.boolean().optional(),
  guardarEnSeguimiento: z.boolean().optional(),
  sobrescribirSeguimiento: z.boolean().optional()
});

const ActualizarGuiaExpresoSchema = z.object({
  guiaId: z.string().min(1),
  expectedVersion: z.number().int().positive('Falta la versión de la guía.'),
  patch: z.object({
    fechaEmision: z.string().regex(ISO_DATE_RE, 'Fecha de emisión inválida (YYYY-MM-DD).').optional(),
    procedencia: z.string().trim().min(1).max(140).optional(),
    destino: z.string().trim().max(240).optional(),
    consignatario: z.string().trim().min(1).max(200).optional(),
    expreso: z.string().trim().max(120).optional(),
    documentacionAcompania: z.string().trim().max(200).optional(),
    items: z
      .array(GuiaExpresoItemSchema)
      .min(1, 'Agregá al menos un renglón de bultos.')
      .max(30)
      .optional(),
    valorDeclarado: z.number().min(0).max(500_000_000).nullable().optional(),
    importeSeguro: z.number().min(0).max(500_000_000).nullable().optional(),
    fechaRecepcion: FechaRecepcionSchema,
    observacionesGenerales: z.string().max(400).optional(),
    sincronizarTransporte: z.boolean().optional(),
    guardarEnSeguimiento: z.boolean().optional(),
    sobrescribirSeguimiento: z.boolean().optional()
  })
});

const AnularGuiaExpresoSchema = z.object({
  guiaId: z.string().min(1),
  expectedVersion: z.number().int().positive('Falta la versión de la guía.'),
  motivo: z.string().trim().min(3, 'Indicá el motivo de anulación (mínimo 3 caracteres).').max(300)
});

const ListarGuiasFiltroSchema = z
  .object({
    pedidoId: z.string().min(1).optional(),
    incluirAnuladas: z.boolean().optional()
  })
  .optional();

const toGuiaActionError = (err: unknown, fallback: string): string => {
  if (err instanceof AuthError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export async function listarGuiasExpresoAction(
  filtro?: z.infer<typeof ListarGuiasFiltroSchema>
): Promise<ActionResponse<GuiaExpresoRecord[]>> {
  try {
    const session = await requireSession();
    const parsed = ListarGuiasFiltroSchema.safeParse(filtro);
    if (!parsed.success) {
      return { ok: false, error: 'Filtro de guías inválido.' };
    }
    const data = await listarGuiasExpresoDal(session, parsed.data);
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toGuiaActionError(err, 'No se pudieron obtener las guías.') };
  }
}

export async function obtenerAutocompletadoGuiaAction(
  pedidoId: string
): Promise<ActionResponse<GuiaExpresoAutocompletadoDTO>> {
  try {
    const session = await requireSession();
    if (!pedidoId || !pedidoId.trim()) {
      return { ok: false, error: 'Pedido inválido.' };
    }
    const data = await obtenerDatosAutocompletadoGuiaPedidoDal(session, pedidoId.trim());
    return { ok: true, data };
  } catch (err) {
    return {
      ok: false,
      error: toGuiaActionError(err, 'No se pudieron cargar los datos de despacho del pedido.')
    };
  }
}

export async function crearGuiaExpresoAction(
  raw: z.input<typeof CrearGuiaExpresoSchema>
): Promise<ActionResponse<GuiaExpresoRecord>> {
  try {
    const session = await requireSession();
    const parsed = CrearGuiaExpresoSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Datos inválidos para la guía de expreso.'
      };
    }
    const created = await crearGuiaExpresoDal(session, parsed.data);
    revalidatePath('/');
    return { ok: true, data: created };
  } catch (err) {
    return { ok: false, error: toGuiaActionError(err, 'No se pudo emitir la guía de expreso.') };
  }
}

export async function actualizarGuiaExpresoAction(
  raw: z.input<typeof ActualizarGuiaExpresoSchema>
): Promise<ActionResponse<GuiaExpresoRecord>> {
  try {
    const session = await requireSession();
    const parsed = ActualizarGuiaExpresoSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Datos inválidos al actualizar la guía.'
      };
    }
    const updated = await actualizarGuiaExpresoDal(
      session,
      parsed.data.guiaId,
      parsed.data.expectedVersion,
      parsed.data.patch
    );
    revalidatePath('/');
    return { ok: true, data: updated };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toGuiaActionError(err, 'No se pudo actualizar la guía de expreso.') };
  }
}

export async function anularGuiaExpresoAction(
  raw: z.infer<typeof AnularGuiaExpresoSchema>
): Promise<ActionResponse<GuiaExpresoRecord>> {
  try {
    const session = await requireSession();
    const parsed = AnularGuiaExpresoSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Datos inválidos para anular la guía.'
      };
    }
    const updated = await anularGuiaExpresoDal(
      session,
      parsed.data.guiaId,
      parsed.data.expectedVersion,
      parsed.data.motivo
    );
    revalidatePath('/');
    return { ok: true, data: updated };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toGuiaActionError(err, 'No se pudo anular la guía de expreso.') };
  }
}
