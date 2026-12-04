'use server';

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

const mapError = (err: unknown, fallback: string): string => {
  if (err instanceof AuthError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export async function listarClientesAdminAction(): Promise<
  TiendaActionResult<{ clientes: ClienteAdminDTO[]; config: TiendaConfigRecord }>
> {
  try {
    await requireAdmin();
    const [clientes, config] = await Promise.all([
      listarClientesAdminDal(),
      obtenerTiendaConfigDal({ bypassCache: true })
    ]);
    return { ok: true, data: { clientes, config } };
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
    const updated = await actualizarClienteAdminDal(clienteId, patch);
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
    const estado = await toggleInvitacionActivaDal(activa);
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
    const updated = await guardarProductoTiendaAdminDal(input);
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
    const updated = await actualizarTiendaConfigDal(patch);
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: mapError(err, 'No se pudo actualizar la configuración de la tienda.') };
  }
}
