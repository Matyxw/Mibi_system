import 'server-only';

import { randomUUID } from 'node:crypto';
import { asc, desc, eq } from 'drizzle-orm';
import { CATALOGO_EXTENDIDO_BY_CODIGO, CATALOGO_EXTENDIDO_MIBI } from '@/lib/catalogo-mibi';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import { catalogoProductos, catalogoVariantes, productosCustom } from '@/lib/db/schema';
import { normalizarTexto } from '@/lib/excel-parser';
import { round2 } from '@/lib/finanzas';
import {
  isDepositoRole,
  type ProductoCatalogo,
  type ProductoCustomRecord,
  type VarianteCatalogo
} from '@/lib/types';
import { AuthError, requireAdmin, requireSession } from './auth';
import {
  mapToProductoTiendaDTO,
  revalidateCatalogoSafely,
  slugifyProductoTienda
} from './tienda-catalogo';

export interface VarianteInput {
  codigo?: string;
  etiqueta: string;
  aliases?: string[];
}

export interface CrearProductoCustomInput {
  nombre: string;
  rubro: string;
  precioNeto: number;
  variantes: VarianteInput[];
}

export interface EditarProductoCustomInput {
  nombre: string;
  rubro: string;
  precioNeto: number;
  variantes: VarianteInput[];
}

const buildAliasesForVariant = (codigo: string, etiqueta: string, extra: string[] = []): string[] => {
  const tokens = new Set<string>();
  const add = (val: string): void => {
    const norm = normalizarTexto(val);
    if (norm) tokens.add(norm);
  };
  add(codigo);
  add(etiqueta);
  for (const part of etiqueta.split(/[()\/,\-·]+/)) {
    add(part);
  }
  for (const ex of extra) {
    add(ex);
  }
  return Array.from(tokens);
};

const normalizeCode = (raw: string): string =>
  raw
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '-');

const collectUsedCodes = (
  customRecords: ReadonlyArray<ProductoCustomRecord>,
  excludeCustomId?: string
): Set<string> => {
  const used = new Set<string>();
  for (const code of CATALOGO_EXTENDIDO_BY_CODIGO.keys()) {
    used.add(code.toUpperCase());
  }
  for (const rec of customRecords) {
    if (!rec.activo) continue;
    if (excludeCustomId && rec.id === excludeCustomId) continue;
    for (const v of rec.variantes) {
      used.add(v.codigo.toUpperCase());
    }
  }
  return used;
};

const generateNextExtCode = (usedCodes: Set<string>): string => {
  let maxNum = 0;
  for (const code of usedCodes) {
    const m = code.match(/^EXT-(\d+)$/i);
    if (m && m[1]) {
      const n = parseInt(m[1], 10);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  let candidateNum = maxNum + 1;
  while (usedCodes.has(`EXT-${String(candidateNum).padStart(3, '0')}`)) {
    candidateNum += 1;
  }
  const nextCode = `EXT-${String(candidateNum).padStart(3, '0')}`;
  usedCodes.add(nextCode);
  return nextCode;
};

const prepareVariantes = (
  rawVariantes: ReadonlyArray<VarianteInput>,
  usedCodes: Set<string>
): VarianteCatalogo[] => {
  if (rawVariantes.length === 0) {
    throw new Error('Definí al menos una variante para el producto.');
  }
  const localCodes = new Set<string>();
  return rawVariantes.map((v, idx) => {
    const etiqueta = v.etiqueta.trim() || (rawVariantes.length === 1 ? 'Único' : `Opción ${idx + 1}`);
    const manualCode = v.codigo ? normalizeCode(v.codigo) : '';
    const codigo = manualCode || generateNextExtCode(usedCodes);

    if (localCodes.has(codigo) || usedCodes.has(codigo)) {
      if (manualCode) {
        throw new Error(`El código "${codigo}" ya existe en el catálogo.`);
      }
    }
    localCodes.add(codigo);
    usedCodes.add(codigo);

    return {
      codigo,
      etiqueta,
      aliases: buildAliasesForVariant(codigo, etiqueta, v.aliases ?? [])
    };
  });
};

const mapRowToCustomRecord = (r: typeof productosCustom.$inferSelect): ProductoCustomRecord => ({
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
});

export const customRecordToProductoCatalogo = (rec: ProductoCustomRecord): ProductoCatalogo => ({
  idGrupo: rec.idGrupo,
  nombre: rec.nombre,
  rubro: rec.rubro,
  precioNeto: rec.precioNeto,
  variantes: rec.variantes,
  esCustom: true,
  activo: rec.activo,
  customId: rec.id
});

export const listarProductosCustomDal = async (includeArchived = false): Promise<ProductoCustomRecord[]> => {
  await requireSession();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const list = includeArchived
      ? store.productosCustom
      : store.productosCustom.filter((p) => p.activo);
    return [...list].sort((a, b) => b.createdAt - a.createdAt);
  }

  const db = getDb();
  const rows = includeArchived
    ? await db.select().from(productosCustom).orderBy(desc(productosCustom.createdAt))
    : await db
        .select()
        .from(productosCustom)
        .where(eq(productosCustom.activo, true))
        .orderBy(desc(productosCustom.createdAt));

  return rows.map(mapRowToCustomRecord);
};

export const getCatalogoCompletoDal = async (): Promise<ProductoCatalogo[]> => {
  await requireSession();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    if (store.catalogoProductos.length > 0) {
      const varsByGrupo = new Map<string, typeof store.catalogoVariantes>();
      for (const v of store.catalogoVariantes) {
        if (!v.activo) continue;
        const arr = varsByGrupo.get(v.productoIdGrupo) ?? [];
        arr.push(v);
        varsByGrupo.set(v.productoIdGrupo, arr);
      }
      const customIdByGrupo = new Map(store.productosCustom.map((c) => [c.idGrupo, c.id]));
      return store.catalogoProductos
        .filter((p) => p.activo)
        .sort((a, b) => a.ordenVisual - b.ordenVisual || a.nombre.localeCompare(b.nombre))
        .map((p) => {
          const dto = mapToProductoTiendaDTO(p, varsByGrupo.get(p.idGrupo) ?? []);
          return {
            idGrupo: dto.idGrupo,
            nombre: dto.nombre,
            rubro: dto.rubro,
            precioNeto: dto.precioNeto,
            variantes: dto.variantes.map((v) => ({
              codigo: v.codigo,
              etiqueta: v.etiqueta,
              aliases: v.aliases
            })),
            ...(dto.origenCatalogo === 'CUSTOM'
              ? { esCustom: true, customId: customIdByGrupo.get(dto.idGrupo) }
              : {}),
            activo: dto.activo,
            slug: dto.slug,
            descripcion: dto.descripcion,
            guiaTalles: dto.guiaTalles,
            precioListaAnterior: dto.precioListaAnterior,
            imagenes: dto.imagenes,
            publicadoTienda: dto.publicadoTienda,
            destacado: dto.destacado,
            novedad: dto.novedad,
            ordenVisual: dto.ordenVisual,
            minimoPorArticulo: dto.minimoPorArticulo,
            variantesStock: dto.variantes
          };
        });
    }
    const customActivos = store.productosCustom
      .filter((p) => p.activo)
      .sort((a, b) => b.createdAt - a.createdAt);
    return [...CATALOGO_EXTENDIDO_MIBI, ...customActivos.map(customRecordToProductoCatalogo)];
  }

  const db = getDb();
  const [normProds, normVars, customActivos] = await Promise.all([
    db
      .select()
      .from(catalogoProductos)
      .where(eq(catalogoProductos.activo, true))
      .orderBy(asc(catalogoProductos.ordenVisual), asc(catalogoProductos.nombre)),
    db
      .select()
      .from(catalogoVariantes)
      .where(eq(catalogoVariantes.activo, true))
      .orderBy(asc(catalogoVariantes.orden), asc(catalogoVariantes.codigo)),
    listarProductosCustomDal(false)
  ]);

  if (normProds.length > 0) {
    const varsByGrupo = new Map<string, typeof normVars>();
    for (const v of normVars) {
      const arr = varsByGrupo.get(v.productoIdGrupo) ?? [];
      arr.push(v);
      varsByGrupo.set(v.productoIdGrupo, arr);
    }
    const customIdByGrupo = new Map(customActivos.map((c) => [c.idGrupo, c.id]));

    return normProds.map((pr) => {
      const dto = mapToProductoTiendaDTO(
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
        (varsByGrupo.get(pr.idGrupo) ?? []).map((vr) => ({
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
      return {
        idGrupo: dto.idGrupo,
        nombre: dto.nombre,
        rubro: dto.rubro,
        precioNeto: dto.precioNeto,
        variantes: dto.variantes.map((v) => ({
          codigo: v.codigo,
          etiqueta: v.etiqueta,
          aliases: v.aliases
        })),
        ...(dto.origenCatalogo === 'CUSTOM'
          ? { esCustom: true, customId: customIdByGrupo.get(dto.idGrupo) }
          : {}),
        activo: dto.activo,
        slug: dto.slug,
        descripcion: dto.descripcion,
        guiaTalles: dto.guiaTalles,
        precioListaAnterior: dto.precioListaAnterior,
        imagenes: dto.imagenes,
        publicadoTienda: dto.publicadoTienda,
        destacado: dto.destacado,
        novedad: dto.novedad,
        ordenVisual: dto.ordenVisual,
        minimoPorArticulo: dto.minimoPorArticulo,
        variantesStock: dto.variantes
      };
    });
  }

  return [...CATALOGO_EXTENDIDO_MIBI, ...customActivos.map(customRecordToProductoCatalogo)];
};

export const crearProductoCatalogoDal = async (
  input: CrearProductoCustomInput
): Promise<ProductoCustomRecord> => {
  const session = await requireSession();
  if (isDepositoRole(session.rol)) {
    throw new AuthError('Las cuentas de Depósito no pueden crear productos en el catálogo.', 403);
  }

  const nombre = input.nombre.trim();
  const rubro = input.rubro.trim().toUpperCase();
  const precioNeto = round2(Math.max(0, input.precioNeto));
  if (!nombre) throw new Error('Ingresá el nombre del producto.');
  if (!rubro) throw new Error('Ingresá el rubro del producto.');

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const usedCodes = collectUsedCodes(store.productosCustom);
    const variantes = prepareVariantes(input.variantes, usedCodes);
    const idGrupo =
      variantes.length === 1
        ? `CUSTOM-${variantes[0]!.codigo}`
        : `CUSTOM-${variantes[0]!.codigo}-${variantes[variantes.length - 1]!.codigo}`;
    const finalGrupo = store.productosCustom.some((p) => p.idGrupo === idGrupo)
      ? `${idGrupo}-${Date.now().toString(36).toUpperCase()}`
      : idGrupo;

    const now = Date.now();
    const nuevo: ProductoCustomRecord = {
      id: randomUUID(),
      idGrupo: finalGrupo,
      nombre,
      rubro,
      precioNeto,
      variantes,
      activo: true,
      createdBy: session.userId,
      createdAt: now,
      updatedAt: now
    };
    store.productosCustom.unshift(nuevo);
    if (store.catalogoProductos.length > 0) {
      store.catalogoProductos.push({
        idGrupo: nuevo.idGrupo,
        slug: slugifyProductoTienda(nuevo.nombre, nuevo.idGrupo),
        nombre: nuevo.nombre,
        rubro: nuevo.rubro,
        descripcion: '',
        guiaTalles: '',
        precioNeto: nuevo.precioNeto,
        precioListaAnterior: null,
        imagenes: [],
        publicadoTienda: true,
        destacado: false,
        novedad: true,
        ordenVisual: store.catalogoProductos.length + 1,
        minimoPorArticulo: 1,
        activo: true,
        origenCatalogo: 'CUSTOM',
        createdAt: now,
        updatedAt: now
      });
      nuevo.variantes.forEach((v, vIdx) => {
        store.catalogoVariantes.push({
          codigo: v.codigo,
          productoIdGrupo: nuevo.idGrupo,
          etiqueta: v.etiqueta,
          aliases: v.aliases,
          stockActual: 40,
          stockReservado: 0,
          activo: true,
          orden: vIdx + 1,
          updatedAt: now
        });
      });
    }
    writeLocalStore(store);
    revalidateCatalogoSafely();
    return nuevo;
  }

  const db = getDb();
  const existingRows = await db.select().from(productosCustom);
  const existingRecords = existingRows.map(mapRowToCustomRecord);
  const usedCodes = collectUsedCodes(existingRecords);
  const variantes = prepareVariantes(input.variantes, usedCodes);

  const baseGrupo =
    variantes.length === 1
      ? `CUSTOM-${variantes[0]!.codigo}`
      : `CUSTOM-${variantes[0]!.codigo}-${variantes[variantes.length - 1]!.codigo}`;
  const finalGrupo = existingRecords.some((p) => p.idGrupo === baseGrupo)
    ? `${baseGrupo}-${Date.now().toString(36).toUpperCase()}`
    : baseGrupo;

  const [created] = await db
    .insert(productosCustom)
    .values({
      idGrupo: finalGrupo,
      nombre,
      rubro,
      precioNeto: precioNeto.toFixed(2),
      variantesJson: variantes,
      activo: true,
      createdBy: session.userId
    })
    .returning();

  if (!created) {
    throw new Error('No se pudo guardar el producto en el catálogo.');
  }

  const normCount = await db
    .select({ idGrupo: catalogoProductos.idGrupo })
    .from(catalogoProductos)
    .limit(1);
  if (normCount.length > 0) {
    await db
      .insert(catalogoProductos)
      .values({
        idGrupo: finalGrupo,
        slug: slugifyProductoTienda(nombre, finalGrupo),
        nombre,
        rubro,
        precioNeto: precioNeto.toFixed(2),
        publicadoTienda: true,
        novedad: true,
        activo: true,
        origenCatalogo: 'CUSTOM'
      })
      .onConflictDoNothing();
    for (let i = 0; i < variantes.length; i++) {
      const v = variantes[i]!;
      await db
        .insert(catalogoVariantes)
        .values({
          codigo: v.codigo,
          productoIdGrupo: finalGrupo,
          etiqueta: v.etiqueta,
          aliasesJson: v.aliases,
          stockActual: 40,
          stockReservado: 0,
          activo: true,
          orden: i + 1
        })
        .onConflictDoNothing();
    }
  }
  revalidateCatalogoSafely();
  return mapRowToCustomRecord(created);
};

export const editarProductoCatalogoDal = async (
  id: string,
  input: EditarProductoCustomInput
): Promise<ProductoCustomRecord> => {
  await requireAdmin();

  const nombre = input.nombre.trim();
  const rubro = input.rubro.trim().toUpperCase();
  const precioNeto = round2(Math.max(0, input.precioNeto));
  if (!nombre) throw new Error('Ingresá el nombre del producto.');
  if (!rubro) throw new Error('Ingresá el rubro del producto.');

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.productosCustom.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Producto no encontrado.');
    const usedCodes = collectUsedCodes(store.productosCustom, id);
    const variantes = prepareVariantes(input.variantes, usedCodes);
    const updated: ProductoCustomRecord = {
      ...store.productosCustom[idx]!,
      nombre,
      rubro,
      precioNeto,
      variantes,
      updatedAt: Date.now()
    };
    store.productosCustom[idx] = updated;
    const normProd = store.catalogoProductos.find((p) => p.idGrupo === updated.idGrupo);
    if (normProd) {
      Object.assign(normProd, {
        nombre: updated.nombre,
        rubro: updated.rubro,
        precioNeto: updated.precioNeto,
        updatedAt: updated.updatedAt
      });
      const nextCodes = new Set(updated.variantes.map((v) => v.codigo.toUpperCase()));
      updated.variantes.forEach((v, vIdx) => {
        const exV = store.catalogoVariantes.find(
          (cv) => cv.codigo.toUpperCase() === v.codigo.toUpperCase()
        );
        if (exV) {
          exV.etiqueta = v.etiqueta;
          exV.aliases = v.aliases;
          exV.activo = true;
          exV.orden = vIdx + 1;
          exV.updatedAt = updated.updatedAt;
        } else {
          store.catalogoVariantes.push({
            codigo: v.codigo,
            productoIdGrupo: updated.idGrupo,
            etiqueta: v.etiqueta,
            aliases: v.aliases,
            stockActual: 0,
            stockReservado: 0,
            activo: true,
            orden: vIdx + 1,
            updatedAt: updated.updatedAt
          });
        }
      });
      for (const cv of store.catalogoVariantes) {
        if (cv.productoIdGrupo === updated.idGrupo && !nextCodes.has(cv.codigo.toUpperCase())) {
          cv.activo = false;
          cv.updatedAt = updated.updatedAt;
        }
      }
    }
    writeLocalStore(store);
    revalidateCatalogoSafely();
    return updated;
  }

  const db = getDb();
  const existingRows = await db.select().from(productosCustom);
  const existingRecords = existingRows.map(mapRowToCustomRecord);
  const target = existingRecords.find((p) => p.id === id);
  if (!target) throw new Error('Producto no encontrado.');

  const usedCodes = collectUsedCodes(existingRecords, id);
  const variantes = prepareVariantes(input.variantes, usedCodes);

  const updated = await db.transaction(async (tx) => {
    const nowDate = new Date();
    const [updRow] = await tx
      .update(productosCustom)
      .set({
        nombre,
        rubro,
        precioNeto: precioNeto.toFixed(2),
        variantesJson: variantes,
        updatedAt: nowDate
      })
      .where(eq(productosCustom.id, id))
      .returning();

    if (!updRow) throw new Error('No se pudo actualizar el producto.');

    await tx
      .update(catalogoProductos)
      .set({
        nombre,
        rubro,
        precioNeto: precioNeto.toFixed(2),
        updatedAt: nowDate
      })
      .where(eq(catalogoProductos.idGrupo, target.idGrupo));

    const prevVars = await tx
      .select()
      .from(catalogoVariantes)
      .where(eq(catalogoVariantes.productoIdGrupo, target.idGrupo));
    const prevByCode = new Map(prevVars.map((cv) => [cv.codigo.toUpperCase(), cv]));
    const nextCodes = new Set(variantes.map((v) => v.codigo.toUpperCase()));

    for (let idx = 0; idx < variantes.length; idx++) {
      const v = variantes[idx]!;
      const existingVar = prevByCode.get(v.codigo.toUpperCase());
      if (existingVar) {
        await tx
          .update(catalogoVariantes)
          .set({
            etiqueta: v.etiqueta,
            aliasesJson: v.aliases,
            activo: true,
            orden: idx + 1,
            updatedAt: nowDate
          })
          .where(eq(catalogoVariantes.codigo, existingVar.codigo));
      } else {
        await tx.insert(catalogoVariantes).values({
          codigo: v.codigo,
          productoIdGrupo: target.idGrupo,
          etiqueta: v.etiqueta,
          aliasesJson: v.aliases,
          stockActual: 0,
          stockReservado: 0,
          activo: true,
          orden: idx + 1,
          updatedAt: nowDate
        });
      }
    }

    for (const prev of prevVars) {
      if (!nextCodes.has(prev.codigo.toUpperCase())) {
        await tx
          .update(catalogoVariantes)
          .set({
            activo: false,
            updatedAt: nowDate
          })
          .where(eq(catalogoVariantes.codigo, prev.codigo));
      }
    }

    return updRow;
  });

  revalidateCatalogoSafely();
  return mapRowToCustomRecord(updated);
};

export const toggleArchivoProductoCatalogoDal = async (
  id: string,
  activo: boolean
): Promise<ProductoCustomRecord> => {
  await requireAdmin();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const idx = store.productosCustom.findIndex((p) => p.id === id);
    if (idx === -1) throw new Error('Producto no encontrado.');
    const current = store.productosCustom[idx]!;
    if (activo) {
      const usedCodes = collectUsedCodes(store.productosCustom, id);
      for (const v of current.variantes) {
        if (usedCodes.has(v.codigo.toUpperCase())) {
          throw new Error(`No se puede reactivar porque el código "${v.codigo}" está en uso.`);
        }
      }
    }
    const updated: ProductoCustomRecord = {
      ...current,
      activo,
      updatedAt: Date.now()
    };
    store.productosCustom[idx] = updated;
    const normProd = store.catalogoProductos.find((p) => p.idGrupo === current.idGrupo);
    if (normProd) {
      normProd.activo = activo;
      normProd.updatedAt = updated.updatedAt;
    }
    writeLocalStore(store);
    revalidateCatalogoSafely();
    return updated;
  }

  const db = getDb();
  const existingRows = await db.select().from(productosCustom);
  const existingRecords = existingRows.map(mapRowToCustomRecord);
  const current = existingRecords.find((p) => p.id === id);
  if (!current) throw new Error('Producto no encontrado.');

  if (activo) {
    const usedCodes = collectUsedCodes(existingRecords, id);
    for (const v of current.variantes) {
      if (usedCodes.has(v.codigo.toUpperCase())) {
        throw new Error(`No se puede reactivar porque el código "${v.codigo}" está en uso.`);
      }
    }
  }

  const [updated] = await db
    .update(productosCustom)
    .set({ activo, updatedAt: new Date() })
    .where(eq(productosCustom.id, id))
    .returning();

  if (!updated) throw new Error('No se pudo actualizar el estado del producto.');
  await db
    .update(catalogoProductos)
    .set({ activo, updatedAt: new Date() })
    .where(eq(catalogoProductos.idGrupo, current.idGrupo));
  revalidateCatalogoSafely();
  return mapRowToCustomRecord(updated);
};
