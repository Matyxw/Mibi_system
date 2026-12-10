import 'server-only';

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache';
import { asc, eq, inArray } from 'drizzle-orm';
import { CATALOGO_EXTENDIDO_MIBI } from '@/lib/catalogo-mibi';
import { buildDefaultTiendaConfig, getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import {
  catalogoProductos,
  catalogoVariantes,
  productosCustom,
  tiendaConfig
} from '@/lib/db/schema';
import { round2 } from '@/lib/finanzas';
import seedImagenesRaw from '@/lib/tienda-imagenes-seed.json';
import type {
  CatalogoProductoTiendaRecord,
  CatalogoVarianteTiendaRecord,
  ImagenProductoTienda,
  ModoAccesoTienda,
  ProductoCatalogo,
  ProductoCustomRecord,
  ProductoTiendaDTO,
  TiendaConfigRecord
} from '@/lib/types';
import { requireAdmin } from './auth';

const SEED_IMAGENES = seedImagenesRaw as Record<string, ImagenProductoTienda[]>;

export const revalidateCatalogoSafely = (): void => {
  try {
    revalidateTag('catalogo');
  } catch {
    // Ejecución fuera de contexto de request HTTP (ej. scripts CLI o Vitest)
  }
};

export const revalidateTiendaConfigSafely = (): void => {
  try {
    revalidateTag('tienda-config');
    revalidateTag('catalogo');
    revalidatePath('/tienda/invitacion/[token]', 'page');
    revalidatePath('/tienda', 'layout');
  } catch {
    // Ejecución fuera de contexto de request HTTP (ej. scripts CLI o Vitest)
  }
};

const canUseNextCache = (): boolean =>
  process.env.VITEST !== 'true' &&
  process.env.NODE_ENV !== 'test' &&
  !isLocalFallbackMode();

const withCatalogCache = async <T>(
  keyParts: string[],
  tags: string[],
  fn: () => Promise<T>
): Promise<T> => {
  if (!canUseNextCache()) {
    return fn();
  }
  try {
    const cachedFn = unstable_cache(fn, keyParts, { revalidate: 60, tags });
    return await cachedFn();
  } catch (err) {
    if (
      err instanceof Error &&
      /incrementalCache|static|requestAsyncStorage|prerender/i.test(err.message)
    ) {
      return fn();
    }
    throw err;
  }
};

export const slugifyProductoTienda = (nombre: string, idGrupo: string): string => {
  const base = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const suffix = idGrupo
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base ? `${base}-${suffix}` : suffix;
};

const buildCatalogoBaseDesdeConstantes = (
  customActivos: ReadonlyArray<ProductoCustomRecord>,
  stockInicialPorDefecto = 40
): Array<{
  producto: CatalogoProductoTiendaRecord;
  variantes: CatalogoVarianteTiendaRecord[];
}> => {
  const now = Date.now();
  const vistos = new Set<string>();
  const salida: Array<{
    producto: CatalogoProductoTiendaRecord;
    variantes: CatalogoVarianteTiendaRecord[];
  }> = [];

  const todos: Array<ProductoCatalogo & { esCustomOrigen: boolean }> = [
    ...CATALOGO_EXTENDIDO_MIBI.map((p) => ({ ...p, esCustomOrigen: false })),
    ...customActivos
      .filter((c) => c.activo)
      .map((c) => ({
        idGrupo: c.idGrupo,
        nombre: c.nombre,
        rubro: c.rubro,
        precioNeto: c.precioNeto,
        variantes: c.variantes,
        esCustom: true,
        activo: c.activo,
        customId: c.id,
        esCustomOrigen: true
      }))
  ];

  todos.forEach((p, idx) => {
    if (vistos.has(p.idGrupo)) return;
    vistos.add(p.idGrupo);
    const imagenes = SEED_IMAGENES[p.idGrupo] ?? [];
    const esDestacado = !p.esCustomOrigen && idx < 8;
    const esNovedad =
      !p.esCustomOrigen &&
      ['6540-6568', '6541-6569', '6537', '6536', '6528', '6530', '6606', '6607'].includes(
        p.idGrupo
      );

    const producto: CatalogoProductoTiendaRecord = {
      idGrupo: p.idGrupo,
      slug: slugifyProductoTienda(p.nombre, p.idGrupo),
      nombre: p.nombre,
      rubro: p.rubro,
      descripcion: p.descripcion ?? '',
      guiaTalles: p.guiaTalles ?? '',
      precioNeto: round2(p.precioNeto),
      precioListaAnterior: null,
      imagenes: imagenes.map((img, i) => ({
        url: img.url,
        alt: img.alt || p.nombre,
        orden: img.orden ?? i + 1
      })),
      publicadoTienda: p.rubro !== 'PACK',
      destacado: esDestacado,
      novedad: esNovedad,
      ordenVisual: idx + 1,
      minimoPorArticulo: 1,
      activo: p.activo ?? true,
      origenCatalogo: p.esCustomOrigen ? 'CUSTOM' : 'OFICIAL',
      createdAt: now,
      updatedAt: now
    };

    const variantes: CatalogoVarianteTiendaRecord[] = p.variantes.map((v, vIdx) => ({
      codigo: v.codigo,
      productoIdGrupo: p.idGrupo,
      etiqueta: v.etiqueta,
      aliases: [...v.aliases],
      stockActual: stockInicialPorDefecto,
      stockReservado: 0,
      activo: true,
      orden: vIdx + 1,
      updatedAt: now
    }));

    salida.push({ producto, variantes });
  });

  return salida;
};

const mapConfigRow = (r: typeof tiendaConfig.$inferSelect): TiendaConfigRecord => ({
  id: r.id,
  modoAcceso: r.modoAcceso,
  tokenInvitacionMayorista: r.tokenInvitacionMayorista,
  invitacionActiva: r.invitacionActiva,
  autoAprobarPorInvitacion: r.autoAprobarPorInvitacion,
  compraMinimaMontoNeto: Number(r.compraMinimaMontoNeto) || 0,
  compraMinimaUnidades: r.compraMinimaUnidades,
  topeQrTramo: Number(r.topeQrTramo) || 2500000,
  minutosReservaStock: r.minutosReservaStock,
  chequesPlazoMaxDias: r.chequesPlazoMaxDias ?? 90,
  chequesCantidadMax: r.chequesCantidadMax ?? 6,
  chequesCuitDestinatario: r.chequesCuitDestinatario ?? '27-31098659-9',
  chequesRazonDestinatario: r.chequesRazonDestinatario ?? 'MIBI',
  chequesHorasAlertaDemora: r.chequesHorasAlertaDemora ?? 48,
  barraAnuncios: Array.isArray(r.barraAnunciosJson) ? r.barraAnunciosJson : [],
  whatsappComercial: r.whatsappComercial,
  emailComercial: r.emailComercial,
  updatedAt: r.updatedAt.getTime()
});

const obtenerTiendaConfigUncached = async (): Promise<TiendaConfigRecord> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    return store.tiendaConfig;
  }
  const db = getDb();
  const rows = await db.select().from(tiendaConfig).where(eq(tiendaConfig.id, 1)).limit(1);
  if (rows[0]) return mapConfigRow(rows[0]);

  const def = buildDefaultTiendaConfig();
  const [inserted] = await db
    .insert(tiendaConfig)
    .values({
      id: 1,
      modoAcceso: def.modoAcceso,
      tokenInvitacionMayorista: def.tokenInvitacionMayorista,
      invitacionActiva: def.invitacionActiva,
      autoAprobarPorInvitacion: def.autoAprobarPorInvitacion,
      compraMinimaMontoNeto: def.compraMinimaMontoNeto.toFixed(2),
      compraMinimaUnidades: def.compraMinimaUnidades,
      topeQrTramo: def.topeQrTramo.toFixed(2),
      minutosReservaStock: def.minutosReservaStock,
      chequesPlazoMaxDias: def.chequesPlazoMaxDias,
      chequesCantidadMax: def.chequesCantidadMax,
      chequesCuitDestinatario: def.chequesCuitDestinatario,
      chequesRazonDestinatario: def.chequesRazonDestinatario,
      chequesHorasAlertaDemora: def.chequesHorasAlertaDemora,
      barraAnunciosJson: def.barraAnuncios,
      whatsappComercial: def.whatsappComercial,
      emailComercial: def.emailComercial
    })
    .onConflictDoNothing()
    .returning();

  if (inserted) return mapConfigRow(inserted);
  const retry = await db.select().from(tiendaConfig).where(eq(tiendaConfig.id, 1)).limit(1);
  return retry[0] ? mapConfigRow(retry[0]) : def;
};

export const obtenerTiendaConfigDal = async (options?: {
  bypassCache?: boolean;
}): Promise<TiendaConfigRecord> => {
  if (options?.bypassCache) {
    return obtenerTiendaConfigUncached();
  }
  return withCatalogCache(['tienda-config-v1'], ['tienda-config'], obtenerTiendaConfigUncached);
};

export interface ActualizarTiendaConfigInput {
  modoAcceso?: ModoAccesoTienda;
  invitacionActiva?: boolean;
  autoAprobarPorInvitacion?: boolean;
  compraMinimaMontoNeto?: number;
  compraMinimaUnidades?: number;
  topeQrTramo?: number;
  minutosReservaStock?: number;
  chequesPlazoMaxDias?: number;
  chequesCantidadMax?: number;
  chequesCuitDestinatario?: string;
  chequesRazonDestinatario?: string;
  chequesHorasAlertaDemora?: number;
  barraAnuncios?: string[];
  whatsappComercial?: string;
  emailComercial?: string;
}

export const actualizarTiendaConfigDal = async (
  patch: ActualizarTiendaConfigInput
): Promise<TiendaConfigRecord> => {
  await requireAdmin();

  const clampPlazo = (v: number): number => Math.max(1, Math.min(180, Math.trunc(v)));
  const clampCant = (v: number): number => Math.max(1, Math.min(12, Math.trunc(v)));
  const clampHoras = (v: number): number => Math.max(12, Math.min(240, Math.trunc(v)));

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const cur = store.tiendaConfig;
    const next: TiendaConfigRecord = {
      ...cur,
      ...(patch.modoAcceso !== undefined ? { modoAcceso: patch.modoAcceso } : {}),
      ...(patch.invitacionActiva !== undefined ? { invitacionActiva: patch.invitacionActiva } : {}),
      ...(patch.autoAprobarPorInvitacion !== undefined
        ? { autoAprobarPorInvitacion: patch.autoAprobarPorInvitacion }
        : {}),
      ...(patch.compraMinimaMontoNeto !== undefined
        ? { compraMinimaMontoNeto: round2(Math.max(0, patch.compraMinimaMontoNeto)) }
        : {}),
      ...(patch.compraMinimaUnidades !== undefined
        ? { compraMinimaUnidades: Math.max(0, Math.trunc(patch.compraMinimaUnidades)) }
        : {}),
      ...(patch.topeQrTramo !== undefined
        ? { topeQrTramo: round2(Math.max(1000, patch.topeQrTramo)) }
        : {}),
      ...(patch.minutosReservaStock !== undefined
        ? {
            minutosReservaStock: Math.max(5, Math.min(120, Math.trunc(patch.minutosReservaStock)))
          }
        : {}),
      ...(patch.chequesPlazoMaxDias !== undefined
        ? { chequesPlazoMaxDias: clampPlazo(patch.chequesPlazoMaxDias) }
        : {}),
      ...(patch.chequesCantidadMax !== undefined
        ? { chequesCantidadMax: clampCant(patch.chequesCantidadMax) }
        : {}),
      ...(patch.chequesCuitDestinatario !== undefined
        ? {
            chequesCuitDestinatario:
              patch.chequesCuitDestinatario.trim() || '27-31098659-9'
          }
        : {}),
      ...(patch.chequesRazonDestinatario !== undefined
        ? {
            chequesRazonDestinatario:
              patch.chequesRazonDestinatario.trim() || 'MIBI'
          }
        : {}),
      ...(patch.chequesHorasAlertaDemora !== undefined
        ? { chequesHorasAlertaDemora: clampHoras(patch.chequesHorasAlertaDemora) }
        : {}),
      ...(patch.barraAnuncios !== undefined
        ? { barraAnuncios: patch.barraAnuncios.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(patch.whatsappComercial !== undefined
        ? { whatsappComercial: patch.whatsappComercial.trim() }
        : {}),
      ...(patch.emailComercial !== undefined ? { emailComercial: patch.emailComercial.trim() } : {}),
      updatedAt: Date.now()
    };
    store.tiendaConfig = next;
    writeLocalStore(store);
    revalidateTiendaConfigSafely();
    return next;
  }

  await obtenerTiendaConfigDal({ bypassCache: true });
  const db = getDb();
  const [updated] = await db
    .update(tiendaConfig)
    .set({
      ...(patch.modoAcceso !== undefined ? { modoAcceso: patch.modoAcceso } : {}),
      ...(patch.invitacionActiva !== undefined ? { invitacionActiva: patch.invitacionActiva } : {}),
      ...(patch.autoAprobarPorInvitacion !== undefined
        ? { autoAprobarPorInvitacion: patch.autoAprobarPorInvitacion }
        : {}),
      ...(patch.compraMinimaMontoNeto !== undefined
        ? { compraMinimaMontoNeto: round2(Math.max(0, patch.compraMinimaMontoNeto)).toFixed(2) }
        : {}),
      ...(patch.compraMinimaUnidades !== undefined
        ? { compraMinimaUnidades: Math.max(0, Math.trunc(patch.compraMinimaUnidades)) }
        : {}),
      ...(patch.topeQrTramo !== undefined
        ? { topeQrTramo: round2(Math.max(1000, patch.topeQrTramo)).toFixed(2) }
        : {}),
      ...(patch.minutosReservaStock !== undefined
        ? {
            minutosReservaStock: Math.max(5, Math.min(120, Math.trunc(patch.minutosReservaStock)))
          }
        : {}),
      ...(patch.chequesPlazoMaxDias !== undefined
        ? { chequesPlazoMaxDias: clampPlazo(patch.chequesPlazoMaxDias) }
        : {}),
      ...(patch.chequesCantidadMax !== undefined
        ? { chequesCantidadMax: clampCant(patch.chequesCantidadMax) }
        : {}),
      ...(patch.chequesCuitDestinatario !== undefined
        ? {
            chequesCuitDestinatario:
              patch.chequesCuitDestinatario.trim() || '27-31098659-9'
          }
        : {}),
      ...(patch.chequesRazonDestinatario !== undefined
        ? {
            chequesRazonDestinatario:
              patch.chequesRazonDestinatario.trim() || 'MIBI'
          }
        : {}),
      ...(patch.chequesHorasAlertaDemora !== undefined
        ? { chequesHorasAlertaDemora: clampHoras(patch.chequesHorasAlertaDemora) }
        : {}),
      ...(patch.barraAnuncios !== undefined
        ? { barraAnunciosJson: patch.barraAnuncios.map((s) => s.trim()).filter(Boolean) }
        : {}),
      ...(patch.whatsappComercial !== undefined
        ? { whatsappComercial: patch.whatsappComercial.trim() }
        : {}),
      ...(patch.emailComercial !== undefined ? { emailComercial: patch.emailComercial.trim() } : {}),
      updatedAt: new Date()
    })
    .where(eq(tiendaConfig.id, 1))
    .returning();

  revalidateTiendaConfigSafely();
  return updated ? mapConfigRow(updated) : await obtenerTiendaConfigDal({ bypassCache: true });
};

export const seedCatalogoTiendaInternal = async (
  stockInicialPorDefecto = 40
): Promise<{ creadosProductos: number; actualizadosProductos: number; creadasVariantes: number }> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const entradas = buildCatalogoBaseDesdeConstantes(store.productosCustom, stockInicialPorDefecto);
    const prodByGrupo = new Map(store.catalogoProductos.map((p) => [p.idGrupo, p]));
    const varByCodigo = new Map(store.catalogoVariantes.map((v) => [v.codigo, v]));
    let creadosProductos = 0;
    let actualizadosProductos = 0;
    let creadasVariantes = 0;

    for (const { producto, variantes } of entradas) {
      const exProd = prodByGrupo.get(producto.idGrupo);
      if (!exProd) {
        store.catalogoProductos.push(producto);
        prodByGrupo.set(producto.idGrupo, producto);
        creadosProductos += 1;
      } else {
        const mergedImgs =
          exProd.imagenes.length === 0 && producto.imagenes.length > 0
            ? producto.imagenes
            : exProd.imagenes.map((img, i) => ({
                ...img,
                alt: producto.imagenes[i]?.alt ?? img.alt
              }));
        Object.assign(exProd, {
          slug: producto.slug,
          nombre: producto.nombre,
          rubro: producto.rubro,
          precioNeto: producto.precioNeto,
          imagenes: mergedImgs,
          updatedAt: Date.now()
        });
        actualizadosProductos += 1;
      }

      for (const v of variantes) {
        const exVar = varByCodigo.get(v.codigo);
        if (!exVar) {
          store.catalogoVariantes.push(v);
          varByCodigo.set(v.codigo, v);
          creadasVariantes += 1;
        } else {
          Object.assign(exVar, {
            etiqueta: v.etiqueta,
            aliases: v.aliases,
            orden: v.orden,
            updatedAt: Date.now()
          });
        }
      }
    }

    writeLocalStore(store);
    revalidateCatalogoSafely();
    return { creadosProductos, actualizadosProductos, creadasVariantes };
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    const customRows = await tx
      .select()
      .from(productosCustom)
      .where(eq(productosCustom.activo, true));
    const customRecords: ProductoCustomRecord[] = customRows.map((r) => ({
      id: r.id,
      idGrupo: r.idGrupo,
      nombre: r.nombre,
      rubro: r.rubro,
      precioNeto: Number(r.precioNeto) || 0,
      variantes: Array.isArray(r.variantesJson) ? r.variantesJson : [],
      activo: r.activo,
      createdBy: r.createdBy ?? null,
      createdAt: r.createdAt.getTime(),
      updatedAt: r.updatedAt.getTime()
    }));

    const entradas = buildCatalogoBaseDesdeConstantes(customRecords, stockInicialPorDefecto);
    const existingProds = await tx.select().from(catalogoProductos);
    const existingVars = await tx.select().from(catalogoVariantes);
    const prodByGrupo = new Map(existingProds.map((p) => [p.idGrupo, p]));
    const varByCodigo = new Map(existingVars.map((v) => [v.codigo, v]));

    let creadosProductos = 0;
    let actualizadosProductos = 0;
    let creadasVariantes = 0;

    for (const { producto, variantes } of entradas) {
      const exProd = prodByGrupo.get(producto.idGrupo);
      if (!exProd) {
        await tx.insert(catalogoProductos).values({
          idGrupo: producto.idGrupo,
          slug: producto.slug,
          nombre: producto.nombre,
          rubro: producto.rubro,
          descripcion: producto.descripcion,
          guiaTalles: producto.guiaTalles,
          precioNeto: producto.precioNeto.toFixed(2),
          precioListaAnterior: null,
          imagenesJson: producto.imagenes,
          publicadoTienda: producto.publicadoTienda,
          destacado: producto.destacado,
          novedad: producto.novedad,
          ordenVisual: producto.ordenVisual,
          minimoPorArticulo: producto.minimoPorArticulo,
          activo: producto.activo,
          origenCatalogo: producto.origenCatalogo
        });
        creadosProductos += 1;
      } else {
        const currentImgs = Array.isArray(exProd.imagenesJson) ? exProd.imagenesJson : [];
        const syncImgs = currentImgs.map((img, i) => ({
          ...img,
          alt: producto.imagenes[i]?.alt ?? img.alt,
          orden: img.orden ?? i + 1
        }));
        const mergedImgs =
          currentImgs.length === 0 && producto.imagenes.length > 0
            ? producto.imagenes
            : syncImgs;
        await tx
          .update(catalogoProductos)
          .set({
            slug: producto.slug,
            nombre: producto.nombre,
            rubro: producto.rubro,
            precioNeto: producto.precioNeto.toFixed(2),
            imagenesJson: mergedImgs,
            updatedAt: new Date()
          })
          .where(eq(catalogoProductos.idGrupo, producto.idGrupo));
        actualizadosProductos += 1;
      }

      for (const v of variantes) {
        if (!varByCodigo.has(v.codigo)) {
          await tx.insert(catalogoVariantes).values({
            codigo: v.codigo,
            productoIdGrupo: v.productoIdGrupo,
            etiqueta: v.etiqueta,
            aliasesJson: v.aliases,
            stockActual: v.stockActual,
            stockReservado: 0,
            activo: true,
            orden: v.orden
          });
          creadasVariantes += 1;
        } else {
          await tx
            .update(catalogoVariantes)
            .set({
              etiqueta: v.etiqueta,
              aliasesJson: v.aliases,
              orden: v.orden,
              updatedAt: new Date()
            })
            .where(eq(catalogoVariantes.codigo, v.codigo));
        }
      }
    }

    await tx
      .insert(tiendaConfig)
      .values({ id: 1 })
      .onConflictDoNothing();

    revalidateCatalogoSafely();
    return { creadosProductos, actualizadosProductos, creadasVariantes };
  });
};

export const mapToProductoTiendaDTO = (
  p: CatalogoProductoTiendaRecord,
  vars: ReadonlyArray<CatalogoVarianteTiendaRecord>
): ProductoTiendaDTO => ({
  idGrupo: p.idGrupo,
  slug: p.slug,
  nombre: p.nombre,
  rubro: p.rubro,
  descripcion: p.descripcion,
  guiaTalles: p.guiaTalles,
  precioNeto: round2(p.precioNeto),
  precioListaAnterior: p.precioListaAnterior !== null ? round2(p.precioListaAnterior) : null,
  imagenes: [...p.imagenes].sort((a, b) => a.orden - b.orden),
  publicadoTienda: p.publicadoTienda,
  destacado: p.destacado,
  novedad: p.novedad,
  ordenVisual: p.ordenVisual,
  minimoPorArticulo: p.minimoPorArticulo,
  activo: p.activo,
  origenCatalogo: p.origenCatalogo,
  variantes: [...vars]
    .sort((a, b) => a.orden - b.orden || a.codigo.localeCompare(b.codigo))
    .map((v) => ({
      codigo: v.codigo,
      etiqueta: v.etiqueta,
      aliases: v.aliases,
      stockActual: v.stockActual,
      stockReservado: v.stockReservado,
      stockDisponible: Math.max(0, v.stockActual - v.stockReservado),
      activo: v.activo,
      orden: v.orden
    }))
});

const ensureCatalogoPoblado = async (): Promise<void> => {
  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    if (store.catalogoProductos.length === 0) {
      await seedCatalogoTiendaInternal(40);
    }
    return;
  }
  const db = getDb();
  const one = await db
    .select({ idGrupo: catalogoProductos.idGrupo })
    .from(catalogoProductos)
    .limit(1);
  if (one.length === 0) {
    await seedCatalogoTiendaInternal(40);
  }
};

const listarCatalogoTiendaUncached = async (
  incluirOcultos: boolean
): Promise<ProductoTiendaDTO[]> => {
  await ensureCatalogoPoblado();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const varsByGrupo = new Map<string, CatalogoVarianteTiendaRecord[]>();
    for (const v of store.catalogoVariantes) {
      if (!incluirOcultos && !v.activo) continue;
      const arr = varsByGrupo.get(v.productoIdGrupo) ?? [];
      arr.push(v);
      varsByGrupo.set(v.productoIdGrupo, arr);
    }
    return store.catalogoProductos
      .filter((p) => incluirOcultos || (p.activo && p.publicadoTienda))
      .map((p) => mapToProductoTiendaDTO(p, varsByGrupo.get(p.idGrupo) ?? []))
      .filter((dto) => incluirOcultos || dto.variantes.length > 0)
      .sort((a, b) => a.ordenVisual - b.ordenVisual || a.nombre.localeCompare(b.nombre));
  }

  const db = getDb();
  const [prodRows, varRows] = await Promise.all([
    db
      .select()
      .from(catalogoProductos)
      .orderBy(asc(catalogoProductos.ordenVisual), asc(catalogoProductos.nombre)),
    db
      .select()
      .from(catalogoVariantes)
      .orderBy(asc(catalogoVariantes.orden), asc(catalogoVariantes.codigo))
  ]);

  const varsByGrupo = new Map<string, CatalogoVarianteTiendaRecord[]>();
  for (const vr of varRows) {
    if (!incluirOcultos && !vr.activo) continue;
    const arr = varsByGrupo.get(vr.productoIdGrupo) ?? [];
    arr.push({
      codigo: vr.codigo,
      productoIdGrupo: vr.productoIdGrupo,
      etiqueta: vr.etiqueta,
      aliases: Array.isArray(vr.aliasesJson) ? vr.aliasesJson : [],
      stockActual: vr.stockActual,
      stockReservado: vr.stockReservado,
      activo: vr.activo,
      orden: vr.orden,
      updatedAt: vr.updatedAt.getTime()
    });
    varsByGrupo.set(vr.productoIdGrupo, arr);
  }

  return prodRows
    .filter((pr) => incluirOcultos || (pr.activo && pr.publicadoTienda))
    .map((pr) =>
      mapToProductoTiendaDTO(
        {
          idGrupo: pr.idGrupo,
          slug: pr.slug,
          nombre: pr.nombre,
          rubro: pr.rubro,
          descripcion: pr.descripcion,
          guiaTalles: pr.guiaTalles,
          precioNeto: Number(pr.precioNeto) || 0,
          precioListaAnterior:
            pr.precioListaAnterior !== null ? Number(pr.precioListaAnterior) || null : null,
          imagenes: Array.isArray(pr.imagenesJson) ? pr.imagenesJson : [],
          publicadoTienda: pr.publicadoTienda,
          destacado: pr.destacado,
          novedad: pr.novedad,
          ordenVisual: pr.ordenVisual,
          minimoPorArticulo: pr.minimoPorArticulo,
          activo: pr.activo,
          origenCatalogo: pr.origenCatalogo,
          createdAt: pr.createdAt.getTime(),
          updatedAt: pr.updatedAt.getTime()
        },
        varsByGrupo.get(pr.idGrupo) ?? []
      )
    )
    .filter((dto) => incluirOcultos || dto.variantes.length > 0);
};

export const listarCatalogoTiendaDal = async (options?: {
  incluirOcultos?: boolean;
  bypassCache?: boolean;
}): Promise<ProductoTiendaDTO[]> => {
  const incluirOcultos = options?.incluirOcultos === true;
  if (options?.bypassCache || incluirOcultos) {
    return listarCatalogoTiendaUncached(incluirOcultos);
  }
  return withCatalogCache(['tienda-catalogo-publico-v1'], ['catalogo'], () =>
    listarCatalogoTiendaUncached(false)
  );
};

const LEGACY_PRODUCTO_SLUGS: Readonly<Record<string, string>> = {
  'pelela-lola-v1-6610': '6610',
  'pelela-lola-v2-6611': '6611'
};

export const obtenerProductoTiendaPorSlugDal = async (
  slug: string
): Promise<{ producto: ProductoTiendaDTO; relacionados: ProductoTiendaDTO[] } | null> =>
  withCatalogCache(['tienda-producto-slug-v1', slug], ['catalogo'], async () => {
    const todos = await listarCatalogoTiendaDal({ incluirOcultos: false });
    const legacyGrupo = LEGACY_PRODUCTO_SLUGS[slug];
    const target =
      todos.find((p) => p.slug === slug) ??
      (legacyGrupo ? todos.find((p) => p.idGrupo === legacyGrupo) : undefined);
    if (!target) return null;
    const relacionados = todos
      .filter((p) => p.idGrupo !== target.idGrupo && p.rubro === target.rubro)
      .slice(0, 4);
    return { producto: target, relacionados };
  });

export const listarCatalogoAdminDal = async (): Promise<ProductoTiendaDTO[]> => {
  await requireAdmin();
  return listarCatalogoTiendaDal({ incluirOcultos: true });
};

export interface EditarProductoTiendaAdminInput {
  idGrupo: string;
  descripcion?: string;
  guiaTalles?: string;
  precioNeto?: number;
  precioListaAnterior?: number | null;
  publicadoTienda?: boolean;
  destacado?: boolean;
  novedad?: boolean;
  minimoPorArticulo?: number;
  imagenes?: ImagenProductoTienda[];
  variantesStock?: Array<{ codigo: string; stockActual: number; activo?: boolean }>;
}

export const guardarProductoTiendaAdminDal = async (
  input: EditarProductoTiendaAdminInput
): Promise<ProductoTiendaDTO> => {
  await requireAdmin();
  await ensureCatalogoPoblado();

  const stockActualizaciones = input.variantesStock ?? [];
  for (const s of stockActualizaciones) {
    if (!Number.isInteger(s.stockActual) || s.stockActual < 0) {
      throw new Error(`El stock para el código ${s.codigo} debe ser un entero mayor o igual a 0.`);
    }
  }

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const prod = store.catalogoProductos.find((p) => p.idGrupo === input.idGrupo);
    if (!prod) throw new Error('Producto no encontrado en el catálogo.');

    const nextPrecioNeto =
      input.precioNeto !== undefined ? round2(Math.max(0, input.precioNeto)) : prod.precioNeto;
    const nextListaAnt =
      input.precioListaAnterior === undefined
        ? prod.precioListaAnterior
        : input.precioListaAnterior === null
          ? null
          : round2(input.precioListaAnterior);

    if (nextListaAnt !== null && nextListaAnt <= nextPrecioNeto) {
      throw new Error('El precio anterior debe ser estrictamente mayor al precio neto vigente.');
    }

    Object.assign(prod, {
      ...(input.descripcion !== undefined ? { descripcion: input.descripcion.trim() } : {}),
      ...(input.guiaTalles !== undefined ? { guiaTalles: input.guiaTalles.trim() } : {}),
      precioNeto: nextPrecioNeto,
      precioListaAnterior: nextListaAnt,
      ...(input.publicadoTienda !== undefined ? { publicadoTienda: input.publicadoTienda } : {}),
      ...(input.destacado !== undefined ? { destacado: input.destacado } : {}),
      ...(input.novedad !== undefined ? { novedad: input.novedad } : {}),
      ...(input.minimoPorArticulo !== undefined
        ? { minimoPorArticulo: Math.max(1, Math.trunc(input.minimoPorArticulo)) }
        : {}),
      ...(input.imagenes !== undefined ? { imagenes: input.imagenes } : {}),
      updatedAt: Date.now()
    });

    for (const s of stockActualizaciones) {
      const vr = store.catalogoVariantes.find(
        (v) => v.codigo === s.codigo && v.productoIdGrupo === input.idGrupo
      );
      if (!vr) throw new Error(`Variante ${s.codigo} no encontrada.`);
      if (s.stockActual < vr.stockReservado) {
        throw new Error(
          `El código ${s.codigo} tiene ${vr.stockReservado} unidades reservadas activas; no podés bajar el stock por debajo.`
        );
      }
      vr.stockActual = s.stockActual;
      if (s.activo !== undefined) vr.activo = s.activo;
      vr.updatedAt = Date.now();
    }

    if (prod.origenCatalogo === 'CUSTOM' && input.precioNeto !== undefined) {
      const cust = store.productosCustom.find((c) => c.idGrupo === prod.idGrupo);
      if (cust) {
        cust.precioNeto = nextPrecioNeto;
        cust.updatedAt = Date.now();
      }
    }

    writeLocalStore(store);
    revalidateCatalogoSafely();
    const vars = store.catalogoVariantes.filter((v) => v.productoIdGrupo === input.idGrupo);
    return mapToProductoTiendaDTO(prod, vars);
  }

  const db = getDb();
  const updatedDto = await db.transaction(async (tx) => {
    const prodRows = await tx
      .select()
      .from(catalogoProductos)
      .where(eq(catalogoProductos.idGrupo, input.idGrupo))
      .limit(1);
    const prod = prodRows[0];
    if (!prod) throw new Error('Producto no encontrado en el catálogo.');

    const curPrecioNeto = Number(prod.precioNeto) || 0;
    const nextPrecioNeto =
      input.precioNeto !== undefined ? round2(Math.max(0, input.precioNeto)) : curPrecioNeto;
    const curListaAnt =
      prod.precioListaAnterior !== null ? Number(prod.precioListaAnterior) || null : null;
    const nextListaAnt =
      input.precioListaAnterior === undefined
        ? curListaAnt
        : input.precioListaAnterior === null
          ? null
          : round2(input.precioListaAnterior);

    if (nextListaAnt !== null && nextListaAnt <= nextPrecioNeto) {
      throw new Error('El precio anterior debe ser estrictamente mayor al precio neto vigente.');
    }

    await tx
      .update(catalogoProductos)
      .set({
        ...(input.descripcion !== undefined ? { descripcion: input.descripcion.trim() } : {}),
        ...(input.guiaTalles !== undefined ? { guiaTalles: input.guiaTalles.trim() } : {}),
        precioNeto: nextPrecioNeto.toFixed(2),
        precioListaAnterior: nextListaAnt !== null ? nextListaAnt.toFixed(2) : null,
        ...(input.publicadoTienda !== undefined ? { publicadoTienda: input.publicadoTienda } : {}),
        ...(input.destacado !== undefined ? { destacado: input.destacado } : {}),
        ...(input.novedad !== undefined ? { novedad: input.novedad } : {}),
        ...(input.minimoPorArticulo !== undefined
          ? { minimoPorArticulo: Math.max(1, Math.trunc(input.minimoPorArticulo)) }
          : {}),
        ...(input.imagenes !== undefined ? { imagenesJson: input.imagenes } : {}),
        updatedAt: new Date()
      })
      .where(eq(catalogoProductos.idGrupo, input.idGrupo));

    if (stockActualizaciones.length > 0) {
      const codigos = stockActualizaciones.map((s) => s.codigo);
      const varRows = await tx
        .select()
        .from(catalogoVariantes)
        .where(inArray(catalogoVariantes.codigo, codigos));
      const varMap = new Map(varRows.map((v) => [v.codigo, v]));

      for (const s of stockActualizaciones) {
        const vr = varMap.get(s.codigo);
        if (!vr || vr.productoIdGrupo !== input.idGrupo) {
          throw new Error(`Variante ${s.codigo} no encontrada.`);
        }
        if (s.stockActual < vr.stockReservado) {
          throw new Error(
            `El código ${s.codigo} tiene ${vr.stockReservado} unidades reservadas activas; no podés bajar el stock por debajo.`
          );
        }
        await tx
          .update(catalogoVariantes)
          .set({
            stockActual: s.stockActual,
            ...(s.activo !== undefined ? { activo: s.activo } : {}),
            updatedAt: new Date()
          })
          .where(eq(catalogoVariantes.codigo, s.codigo));
      }
    }

    if (prod.origenCatalogo === 'CUSTOM' && input.precioNeto !== undefined) {
      await tx
        .update(productosCustom)
        .set({ precioNeto: nextPrecioNeto.toFixed(2), updatedAt: new Date() })
        .where(eq(productosCustom.idGrupo, input.idGrupo));
    }

    const [freshProdRows, freshVarsRows] = await Promise.all([
      tx.select().from(catalogoProductos).where(eq(catalogoProductos.idGrupo, input.idGrupo)).limit(1),
      tx.select().from(catalogoVariantes).where(eq(catalogoVariantes.productoIdGrupo, input.idGrupo))
    ]);

    const fp = freshProdRows[0]!;
    return mapToProductoTiendaDTO(
      {
        idGrupo: fp.idGrupo,
        slug: fp.slug,
        nombre: fp.nombre,
        rubro: fp.rubro,
        descripcion: fp.descripcion,
        guiaTalles: fp.guiaTalles,
        precioNeto: Number(fp.precioNeto) || 0,
        precioListaAnterior:
          fp.precioListaAnterior !== null ? Number(fp.precioListaAnterior) || null : null,
        imagenes: Array.isArray(fp.imagenesJson) ? fp.imagenesJson : [],
        publicadoTienda: fp.publicadoTienda,
        destacado: fp.destacado,
        novedad: fp.novedad,
        ordenVisual: fp.ordenVisual,
        minimoPorArticulo: fp.minimoPorArticulo,
        activo: fp.activo,
        origenCatalogo: fp.origenCatalogo,
        createdAt: fp.createdAt.getTime(),
        updatedAt: fp.updatedAt.getTime()
      },
      freshVarsRows.map((vr) => ({
        codigo: vr.codigo,
        productoIdGrupo: vr.productoIdGrupo,
        etiqueta: vr.etiqueta,
        aliases: Array.isArray(vr.aliasesJson) ? vr.aliasesJson : [],
        stockActual: vr.stockActual,
        stockReservado: vr.stockReservado,
        activo: vr.activo,
        orden: vr.orden,
        updatedAt: vr.updatedAt.getTime()
      }))
    );
  });

  revalidateCatalogoSafely();
  return updatedDto;
};
