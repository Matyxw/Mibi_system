/**
 * Seed idempotente para poblar catalogo_productos, catalogo_variantes y tienda_config
 * desde CATALOGO_EXTENDIDO_MIBI + productos_custom + src/lib/tienda-imagenes-seed.json.
 * Nunca sobrescribe stock_actual, stock_reservado ni publicado_tienda de registros existentes.
 *
 * Uso:
 *   npx.cmd tsx scripts/seed-tienda.ts
 *   npx.cmd tsx scripts/seed-tienda.ts --sync-prices   (sincroniza precio_neto desde PRECIOS_LISTA_006_DIC_2026)
 */
import fs from 'node:fs';
import path from 'node:path';
import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { eq } from 'drizzle-orm';
import { CATALOGO_EXTENDIDO_MIBI } from '../src/lib/catalogo-mibi';
import {
  buildDefaultTiendaConfig,
  readLocalStore,
  writeLocalStore
} from '../src/lib/db';
import {
  catalogoProductos,
  catalogoVariantes,
  productosCustom,
  tiendaConfig
} from '../src/lib/db/schema';
import { fromCents, round2, toCents } from '../src/lib/finanzas';
import { PRECIOS_LISTA_006_DIC_2026 } from '../src/lib/precios-lista';
import type { ImagenProductoTienda, ProductoCustomRecord } from '../src/lib/types';

const SEED_IMGS_PATH = path.resolve(process.cwd(), 'src/lib/tienda-imagenes-seed.json');

const slugify = (nombre: string, idGrupo: string): string => {
  const base = nombre
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  const suffix = idGrupo.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return base ? `${base}-${suffix}` : suffix;
};

async function main(): Promise<void> {
  const syncPrices = process.argv.includes('--sync-prices');
  const imgsMap: Record<string, ImagenProductoTienda[]> = fs.existsSync(SEED_IMGS_PATH)
    ? (JSON.parse(fs.readFileSync(SEED_IMGS_PATH, 'utf8')) as Record<string, ImagenProductoTienda[]>)
    : {};

  const dbUrl = process.env.DIRECT_URL || process.env.DATABASE_URL;
  const stockInicial = Number(process.env.SEED_STOCK_INICIAL ?? '40') || 40;

  if (!dbUrl) {
    const store = readLocalStore();
    const customActivos = store.productosCustom.filter((c) => c.activo);
    const items = [
      ...CATALOGO_EXTENDIDO_MIBI.map((p) => ({ ...p, esCustomOrigen: false })),
      ...customActivos.map((c) => ({ ...c, esCustomOrigen: true }))
    ];
    let nuevosProds = 0;
    let preciosSincronizados = 0;
    let nuevasVars = 0;
    const now = Date.now();

    items.forEach((p, idx) => {
      const imgs = imgsMap[p.idGrupo] ?? [];
      const existing = store.catalogoProductos.find((x) => x.idGrupo === p.idGrupo);
      if (!existing) {
        store.catalogoProductos.push({
          idGrupo: p.idGrupo,
          slug: slugify(p.nombre, p.idGrupo),
          nombre: p.nombre,
          rubro: p.rubro,
          descripcion: '',
          guiaTalles: '',
          precioNeto: round2(p.precioNeto),
          precioListaAnterior: null,
          imagenes: imgs,
          publicadoTienda: p.rubro !== 'PACK',
          destacado: !p.esCustomOrigen && idx < 8,
          novedad: !p.esCustomOrigen && ['6540-6568', '6541-6569', '6537', '6536'].includes(p.idGrupo),
          ordenVisual: idx + 1,
          minimoPorArticulo: 1,
          activo: true,
          origenCatalogo: p.esCustomOrigen ? 'CUSTOM' : 'OFICIAL',
          createdAt: now,
          updatedAt: now
        });
        nuevosProds += 1;
      } else if (syncPrices && !p.esCustomOrigen) {
        const oficialPrecio = PRECIOS_LISTA_006_DIC_2026[p.idGrupo];
        if (oficialPrecio !== undefined) {
          const nuevoNeto = fromCents(toCents(oficialPrecio));
          existing.precioNeto = nuevoNeto;
          if (
            existing.precioListaAnterior !== null &&
            toCents(existing.precioListaAnterior) <= toCents(nuevoNeto)
          ) {
            existing.precioListaAnterior = null;
          }
          existing.updatedAt = now;
          preciosSincronizados += 1;
        }
      }
      p.variantes.forEach((v, vIdx) => {
        if (!store.catalogoVariantes.some((x) => x.codigo === v.codigo)) {
          store.catalogoVariantes.push({
            codigo: v.codigo,
            productoIdGrupo: p.idGrupo,
            etiqueta: v.etiqueta,
            aliases: [...v.aliases],
            stockActual: stockInicial,
            stockReservado: 0,
            activo: true,
            orden: vIdx + 1,
            updatedAt: now
          });
          nuevasVars += 1;
        }
      });
    });

    if (!store.tiendaConfig) {
      store.tiendaConfig = buildDefaultTiendaConfig();
    }
    writeLocalStore(store);
    console.log(
      `Seed local OK (.local-data/mibi-dev.json): ${nuevosProds} productos nuevos, ${nuevasVars} variantes nuevas${
        syncPrices ? `, ${preciosSincronizados} precios sincronizados` : ''
      }.`
    );
    return;
  }

  const client = postgres(dbUrl, { prepare: false, ssl: 'require', max: 1 });
  const db = drizzle(client);

  await db.transaction(async (tx) => {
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

    const existingProds = await tx.select().from(catalogoProductos);
    const existingVars = await tx.select().from(catalogoVariantes);
    const prodMap = new Map(existingProds.map((p) => [p.idGrupo, p]));
    const varSet = new Set(existingVars.map((v) => v.codigo));

    const items = [
      ...CATALOGO_EXTENDIDO_MIBI.map((p) => ({ ...p, esCustomOrigen: false })),
      ...customRecords.map((c) => ({ ...c, esCustomOrigen: true }))
    ];

    let nuevosProds = 0;
    let preciosSincronizados = 0;
    let nuevasVars = 0;

    for (let idx = 0; idx < items.length; idx++) {
      const p = items[idx]!;
      const imgs = imgsMap[p.idGrupo] ?? [];
      const ex = prodMap.get(p.idGrupo);
      if (!ex) {
        await tx.insert(catalogoProductos).values({
          idGrupo: p.idGrupo,
          slug: slugify(p.nombre, p.idGrupo),
          nombre: p.nombre,
          rubro: p.rubro,
          precioNeto: round2(p.precioNeto).toFixed(2),
          imagenesJson: imgs,
          publicadoTienda: p.rubro !== 'PACK',
          destacado: !p.esCustomOrigen && idx < 8,
          novedad: !p.esCustomOrigen && ['6540-6568', '6541-6569', '6537', '6536'].includes(p.idGrupo),
          ordenVisual: idx + 1,
          minimoPorArticulo: 1,
          activo: true,
          origenCatalogo: p.esCustomOrigen ? 'CUSTOM' : 'OFICIAL'
        });
        nuevosProds += 1;
      } else {
        const curImgs = Array.isArray(ex.imagenesJson) ? ex.imagenesJson : [];
        const imgsFallback = curImgs.length === 0 && imgs.length > 0 ? imgs : null;
        const oficialPrecio = !p.esCustomOrigen ? PRECIOS_LISTA_006_DIC_2026[p.idGrupo] : undefined;

        if (syncPrices && oficialPrecio !== undefined) {
          const nuevoNeto = fromCents(toCents(oficialPrecio));
          const prevListaAnt =
            ex.precioListaAnterior !== null ? Number(ex.precioListaAnterior) : null;
          const nextListaAnt =
            prevListaAnt !== null && toCents(prevListaAnt) <= toCents(nuevoNeto)
              ? null
              : ex.precioListaAnterior;

          await tx
            .update(catalogoProductos)
            .set({
              slug: slugify(p.nombre, p.idGrupo),
              nombre: p.nombre,
              precioNeto: nuevoNeto.toFixed(2),
              precioListaAnterior: nextListaAnt,
              ...(imgsFallback ? { imagenesJson: imgsFallback } : {}),
              updatedAt: new Date()
            })
            .where(eq(catalogoProductos.idGrupo, p.idGrupo));
          preciosSincronizados += 1;
        } else if (imgsFallback) {
          await tx
            .update(catalogoProductos)
            .set({
              imagenesJson: imgsFallback,
              updatedAt: new Date()
            })
            .where(eq(catalogoProductos.idGrupo, p.idGrupo));
        }
      }

      for (let vIdx = 0; vIdx < p.variantes.length; vIdx++) {
        const v = p.variantes[vIdx]!;
        if (!varSet.has(v.codigo)) {
          await tx.insert(catalogoVariantes).values({
            codigo: v.codigo,
            productoIdGrupo: p.idGrupo,
            etiqueta: v.etiqueta,
            aliasesJson: [...v.aliases],
            stockActual: stockInicial,
            stockReservado: 0,
            activo: true,
            orden: vIdx + 1
          });
          varSet.add(v.codigo);
          nuevasVars += 1;
        }
      }
    }

    await tx.insert(tiendaConfig).values({ id: 1 }).onConflictDoNothing();
    console.log(
      `Seed Supabase OK: ${nuevosProds} productos nuevos, ${nuevasVars} variantes nuevas (stock existente preservado${
        syncPrices ? `, ${preciosSincronizados} precios Lista N. 006 sincronizados` : ''
      }).`
    );
  });

  await client.end();
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
