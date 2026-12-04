'use server';

import { z } from 'zod';
import { AuthError, requireAdmin } from '@/lib/dal/auth';
import {
  actualizarClienteAdminDal,
  listarClientesAdminDal,
  rotarTokenInvitacionDal,
  toggleInvitacionActivaDal,
  type ActualizarClienteAdminInput,
  type ClienteAdminDTO
} from '@/lib/dal/clientes';
import {
  actualizarTiendaConfigDal,
  guardarProductoTiendaAdminDal,
  listarCatalogoAdminDal,
  obtenerTiendaConfigDal,
  type ActualizarTiendaConfigInput,
  type EditarProductoTiendaAdminInput
} from '@/lib/dal/tienda-catalogo';
import type { ProductoTiendaDTO, TiendaConfigRecord } from '@/lib/types';

export interface TiendaActionResult<T = unknown> {
  ok: boolean;
  data?: T;
  error?: string;
}

export type TiendaPublicBaseUrl = { origin: string; usesTiendaHost: boolean } | null;

const ActualizarClienteAdminSchema = z.object({
  clienteId: z.string().trim().min(1, 'Falta identificar el cliente.').max(80),
  descuentoPorc: z
    .number()
    .finite()
    .min(0, 'El descuento no puede ser negativo.')
    .max(100, 'El descuento no puede superar 100%.')
    .optional(),
  permiteCuentaCorriente: z.boolean().optional(),
  permiteCheques: z.boolean().optional(),
  plazoMaxChequesDias: z
    .number()
    .int('El plazo debe ser un entero en días.')
    .min(1)
    .max(180)
    .nullable()
    .optional(),
  estadoCuenta: z.enum(['PENDIENTE', 'APROBADO', 'SUSPENDIDO']).optional(),
  vendedorAsignado: z.string().trim().min(1).max(80).optional(),
  notasInternas: z.string().max(1000, 'Las notas internas admiten hasta 1000 caracteres.').optional()
});

const ImagenProductoSchema = z.object({
  url: z.string().trim().min(1, 'URL de imagen inválida.').max(400),
  alt: z.string().trim().max(200),
  orden: z.number().int().min(0).max(100)
});

const VarianteStockSchema = z.object({
  codigo: z.string().trim().min(1).max(60),
  stockActual: z.number().int('El stock debe ser entero.').min(0, 'El stock no puede ser negativo.').max(100_000),
  activo: z.boolean().optional()
});

const GuardarProductoTiendaAdminSchema = z
  .object({
    idGrupo: z.string().trim().min(1, 'Falta el identificador del producto.').max(80),
    descripcion: z.string().max(2000).optional(),
    guiaTalles: z.string().max(1000).optional(),
    precioNeto: z
      .number()
      .finite()
      .min(0, 'El precio neto no puede ser negativo.')
      .max(100_000_000)
      .optional(),
    precioListaAnterior: z.number().finite().min(0).max(100_000_000).nullable().optional(),
    publicadoTienda: z.boolean().optional(),
    destacado: z.boolean().optional(),
    novedad: z.boolean().optional(),
    ordenVisual: z.number().int().min(0).max(100_000).optional(),
    minimoPorArticulo: z.number().int().min(1).max(1000).optional(),
    imagenes: z.array(ImagenProductoSchema).max(8, 'Máximo 8 imágenes por producto.').optional(),
    variantesStock: z.array(VarianteStockSchema).max(50).optional()
  })
  .refine(
    (d) =>
      d.precioListaAnterior === undefined ||
      d.precioListaAnterior === null ||
      d.precioNeto === undefined ||
      d.precioListaAnterior > d.precioNeto,
    { message: 'El precio lista anterior debe ser mayor al precio neto vigente.' }
  );

const ActualizarTiendaConfigSchema = z.object({
  modoAcceso: z.enum(['CERRADO_LINK_PRIVADO', 'CATALOGO_SIN_PRECIOS']).optional(),
  invitacionActiva: z.boolean().optional(),
  autoAprobarPorInvitacion: z.boolean().optional(),
  compraMinimaMontoNeto: z.number().finite().min(0).max(100_000_000).optional(),
  compraMinimaUnidades: z.number().int().min(0).max(100_000).optional(),
  topeQrTramo: z
    .number()
    .finite()
    .min(1000, 'El tope por tramo QR debe ser al menos $1.000.')
    .max(100_000_000)
    .optional(),
  minutosReservaStock: z
    .number()
    .int()
    .min(5, 'La reserva mínima es 5 minutos.')
    .max(120, 'La reserva máxima es 120 minutos.')
    .optional(),
  barraAnuncios: z.array(z.string().trim().min(1).max(160)).max(6).optional(),
  whatsappComercial: z.string().trim().max(40).optional(),
  emailComercial: z
    .string()
    .trim()
    .max(160)
    .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), 'Email comercial inválido.')
    .optional(),
  chequesPlazoMaxDias: z.number().int().min(1).max(180).optional(),
  chequesCantidadMax: z.number().int().min(1).max(12).optional(),
  chequesCuitDestinatario: z.string().trim().max(30).optional(),
  chequesRazonDestinatario: z.string().trim().max(120).optional(),
  chequesHorasAlertaDemora: z.number().int().min(12).max(240).optional()
});

const ToggleInvitacionSchema = z.boolean({ message: 'Estado de invitación inválido.' });

const resolveTiendaPublicBaseUrl = (): TiendaPublicBaseUrl => {
  const raw = (process.env.TIENDA_HOST ?? '').trim();
  if (!raw) return null;
  const cleaned = raw
    .replace(/^https?:\/\//i, '')
    .replace(/\/+$/, '')
    .split('/')[0]
    ?.trim()
    .toLowerCase();
  if (!cleaned) return null;
  const isLocal = cleaned.startsWith('localhost') || cleaned.startsWith('127.0.0.1');
  const protocol = isLocal ? 'http' : 'https';
  return { origin: `${protocol}://${cleaned}`, usesTiendaHost: true };
};

const mapError = (err: unknown, fallback: string): string => {
  if (err instanceof AuthError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export async function listarClientesAdminAction(): Promise<
  TiendaActionResult<{
    clientes: ClienteAdminDTO[];
    config: TiendaConfigRecord;
    tiendaPublicBaseUrl: TiendaPublicBaseUrl;
  }>
> {
  try {
    await requireAdmin();
    const [clientes, config] = await Promise.all([
      listarClientesAdminDal(),
      obtenerTiendaConfigDal({ bypassCache: true })
    ]);
    return {
      ok: true,
      data: {
        clientes,
        config,
        tiendaPublicBaseUrl: resolveTiendaPublicBaseUrl()
      }
    };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudieron cargar los clientes mayoristas.') };
  }
}

export async function actualizarClienteAdminAction(
  clienteId: string,
  patch: ActualizarClienteAdminInput
): Promise<TiendaActionResult<ClienteAdminDTO>> {
  try {
    await requireAdmin();
    const parsed = ActualizarClienteAdminSchema.safeParse({ clienteId, ...patch });
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
    }
    const { clienteId: validId, ...validPatch } = parsed.data;
    const updated = await actualizarClienteAdminDal(validId, validPatch);
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo actualizar el cliente mayorista.') };
  }
}

export async function rotarTokenInvitacionAction(): Promise<TiendaActionResult<string>> {
  try {
    await requireAdmin();
    const token = await rotarTokenInvitacionDal();
    return { ok: true, data: token };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo rotar el link privado.') };
  }
}

export async function toggleInvitacionActivaAction(
  activa: boolean
): Promise<TiendaActionResult<boolean>> {
  try {
    await requireAdmin();
    const parsed = ToggleInvitacionSchema.safeParse(activa);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
    }
    const estado = await toggleInvitacionActivaDal(parsed.data);
    return { ok: true, data: estado };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo actualizar el estado del enlace.') };
  }
}

export async function listarCatalogoTiendaAdminAction(): Promise<
  TiendaActionResult<{ productos: ProductoTiendaDTO[]; config: TiendaConfigRecord }>
> {
  try {
    await requireAdmin();
    const [productos, config] = await Promise.all([
      listarCatalogoAdminDal(),
      obtenerTiendaConfigDal({ bypassCache: true })
    ]);
    return { ok: true, data: { productos, config } };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo cargar el catálogo de la tienda.') };
  }
}

export async function guardarProductoTiendaAdminAction(
  input: EditarProductoTiendaAdminInput
): Promise<TiendaActionResult<ProductoTiendaDTO>> {
  try {
    await requireAdmin();
    const parsed = GuardarProductoTiendaAdminSchema.safeParse(input);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
    }
    const updated = await guardarProductoTiendaAdminDal(parsed.data);
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo guardar la configuración del producto.') };
  }
}

export async function actualizarTiendaConfigAction(
  patch: ActualizarTiendaConfigInput
): Promise<TiendaActionResult<TiendaConfigRecord>> {
  try {
    await requireAdmin();
    const parsed = ActualizarTiendaConfigSchema.safeParse(patch);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos.' };
    }
    const updated = await actualizarTiendaConfigDal(parsed.data);
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo actualizar la configuración de la tienda.') };
  }
}
