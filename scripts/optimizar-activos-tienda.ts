import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CATALOGO_EXTENDIDO_MIBI } from '../src/lib/catalogo-mibi';
import type { ImagenProductoTienda } from '../src/lib/types';

interface CloneProductEntry {
  slug: string;
  title: string;
  images?: string[];
  gallery?: string[];
}

const CLONE_ROOT = path.resolve('C:/Users/Mc254/Downloads/mibi_tienda_clon');
const CLONE_PRODUCTS_FILE = path.join(CLONE_ROOT, 'src/data/products.ts');
const CLONE_PUBLIC_DIR = path.join(CLONE_ROOT, 'public');

const OUT_IMAGES_DIR = path.resolve(process.cwd(), 'public/tienda/productos');
const OUT_HERO_FILE = path.resolve(process.cwd(), 'public/tienda/hero-editorial.webp');
const OUT_SEED_JSON = path.resolve(process.cwd(), 'src/lib/tienda-imagenes-seed.json');

const slugify = (raw: string): string =>
  raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const normalizeMatchText = (raw: string): string =>
  raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const parseCloneProducts = (): CloneProductEntry[] => {
  if (!fs.existsSync(CLONE_PRODUCTS_FILE)) {
    throw new Error(`No se encontró el archivo fuente de productos: ${CLONE_PRODUCTS_FILE}`);
  }
  const raw = fs.readFileSync(CLONE_PRODUCTS_FILE, 'utf8');
  const lines = raw.split(/\r?\n/);
  const endIdx = lines.findIndex((l) => l.trim() === '];');
  if (endIdx === -1) {
    throw new Error('No se pudo localizar el cierre del arreglo PRODUCTS.');
  }
  const startIdx = lines.findIndex((l) => l.includes('export const PRODUCTS'));
  if (startIdx === -1) {
    throw new Error('No se encontró export const PRODUCTS.');
  }
  const jsonText = lines
    .slice(startIdx, endIdx + 1)
    .join('\n')
    .replace(/^[\s\S]*?=\s*/, '')
    .replace(/\];\s*$/, ']');
  return JSON.parse(jsonText) as CloneProductEntry[];
};

const pickBestSourcePath = (relPaths: ReadonlyArray<string>): string[] => {
  const filtered = relPaths.filter(
    (p) =>
      p.startsWith('/images/products/') &&
      !p.includes('-50-0-') &&
      !p.includes('-50--') &&
      !p.includes('empty-placeholder')
  );

  // Deduplicar agrupando por prefijo de asset antes del tamaño (-480-0 / -1024-1024 / -102-)
  const byAssetKey = new Map<string, string>();
  for (const rel of filtered) {
    const file = path.basename(rel);
    const key = file.replace(/-(?:1024-1024|1024-10|1024-1|102-?[a-z0-9]*|480-0|480-|48-)[a-z0-9-]*\.webp$/i, '');
    const actualRel = rel.replace(/^\//, '');
    const full = path.join(CLONE_PUBLIC_DIR, actualRel);
    if (!fs.existsSync(full)) continue;

    const existing = byAssetKey.get(key);
    const isHighRes = rel.includes('1024') || rel.includes('-102-');
    if (!existing || isHighRes) {
      byAssetKey.set(key, full);
    }
  }

  return Array.from(byAssetKey.values()).slice(0, 4);
};

// Reglas explícitas determinísticas para artículos cuyo nombre en planilla difiere del título minorista
const SLUGS_POR_GRUPO: Record<string, string[]> = {
  '6508-6509': ['flotador-monster', 'flotador-monster1'],
  '6500-6501': ['chaleco-bubble', 'chaleco-bubble1'],
  '6502-6503': ['chaleco-monster', 'chaleco-monster1'],
  '6504-6505': ['chaleco-shark'],
  '6562-6563': ['chaleco-coco'],
  '6564-6565': ['chaleco-rabb-e2fgx'],
  '6566-6567': ['chaleco-lovely'],
  '6540-6568': ['chaleco-bug'],
  '6541-6569': ['chaleco-margarita'],
  '6539': ['chaleco-petit'],
  '6542': ['chaleco-ocean'],
  '6543': ['chaleco-lila-splash'],
  '6545': ['chaleco-crabby-cool'],
  '6510': ['antiparras-dino'],
  '6511': ['antiparras-pop-it'],
  '6512': ['antiparras-unicorn'],
  '6513': ['antiparras-sweet'],
  '6528': ['antiparras-candy'],
  '6530': ['antiparras-gummy'],
  '6536': ['antiparras-siren'],
  '6537': ['antiparras-shark'],
  '6594': ['mascara-snorkel-hipo'],
  '6595': ['mascara-snorkel-shark'],
  '6570': ['panalshark'],
  '6571': ['panalrabb'],
  '6572': ['panalmargarita'],
  '6573': ['panalcoco'],
  '6574': ['panalbug'],
  '6575': ['panallovely'],
  '6576-6577': ['zapatillas-de-agua-shark'],
  '6578-6579': ['zapatillas-de-agua-rabb'],
  '6580-6581': ['zapatillas-de-agua-margarita'],
  '6582-6583': ['zapatillas-de-agua-coco'],
  '6584-6585': ['zapatillas-de-agua-bug'],
  '6586-6587': ['zapatillas-de-agua-lovely'],
  '6588': ['mochila-arena-shark'],
  '6589': ['mochila-arena-rabb'],
  '6590': ['mochila-arena-coco'],
  '6591': ['mochila-arena-margarita'],
  '6592': ['mochila-arena-bug'],
  '6593': ['mochila-arena-lovely'],
  '6602': ['inflable-sunny-pink'],
  '6603': ['sunny-aqua'],
  '6604': ['wave-pink'],
  '6605': ['wave-blue-1g2yw'],
  '6606': ['flotador-bunny-hug'],
  '6607': ['flotador-dino-hug'],
  '6608': ['pileta-inflable-love-pool-myqyo'],
  '6609': ['pileta-inflable-baby-dino'],
  '6610': ['pelela-lolo'],
  '6611': ['pelela-lola'],
  '6514': ['poncho-shark'],
  '6515': ['poncho-octopus'],
  '6516-6517': ['poncho-monster', 'poncho-monster1'],
  '6518-6519': ['poncho-bubble', 'poncho-bubble1'],
  '6546': ['poncho-monster-neon'],
  '6551': ['poncho-lila-splash'],
  '6599': ['poncho-rabb-3nfie'],
  '6600': ['poncho-coco'],
  '6601': ['poncho-lovely'],
  '6552': ['poncho-crab-pop'],
  '6520-6521': ['toalla-bubble', 'toalla-bubble1'],
  '6522': ['toalla-shark'],
  '6523': ['toalla-octopus'],
  '6524-6525': ['toalla-monster', 'toalla-monster1'],
  '6554': ['toalla-monster-neon'],
  '6555': ['toalla-petit'],
  '6556': ['toalla-bug'],
  '6557': ['toalla-margarita'],
  '6558': ['toalla-ocean'],
  '6559': ['toalla-lila-splash'],
  '6560': ['toalla-crab-pop'],
  '6561': ['toalla-crabby-cool'],
  '6596': ['toalla-rabb'],
  '6597': ['toalla-coco'],
  '6598': ['toalla-lovely'],
  '6526': ['pilusos'],
  '6527': ['gorras']
};

async function run(): Promise<void> {
  const cloneProducts = parseCloneProducts();
  const bySlug = new Map<string, CloneProductEntry>();
  for (const p of cloneProducts) {
    bySlug.set(p.slug, p);
  }

  fs.mkdirSync(OUT_IMAGES_DIR, { recursive: true });

  const seedMap: Record<string, ImagenProductoTienda[]> = {};
  let totalFotosOptimizadas = 0;
  let productosConFoto = 0;

  for (const prod of CATALOGO_EXTENDIDO_MIBI) {
    const prodSlug = `${slugify(prod.nombre)}-${prod.idGrupo.toLowerCase()}`;
    const candidateSlugs = SLUGS_POR_GRUPO[prod.idGrupo] ?? [];
    const rawRelPaths: string[] = [];

    for (const s of candidateSlugs) {
      const entry = bySlug.get(s);
      if (entry) {
        rawRelPaths.push(...(entry.images ?? []), ...(entry.gallery ?? []));
      }
    }

    // Fallback determinístico por coincidencia exacta de tokens si un grupo nuevo no estuviera en el mapa explícito
    if (rawRelPaths.length === 0) {
      const targetNorm = normalizeMatchText(
        prod.nombre.replace(/\([^)]*\)/g, '').replace(/de agua|microfibra|flotacion retirable/gi, '')
      );
      const exactMatch = cloneProducts.find((cp) => normalizeMatchText(cp.title) === targetNorm);
      if (exactMatch) {
        rawRelPaths.push(...(exactMatch.images ?? []), ...(exactMatch.gallery ?? []));
      }
    }

    const bestSources = pickBestSourcePath(rawRelPaths);
    const imagenesSalida: ImagenProductoTienda[] = [];

    for (let idx = 0; idx < bestSources.length; idx++) {
      const srcPath = bestSources[idx]!;
      const fileName = `${prodSlug}-${idx + 1}.webp`;
      const destPath = path.join(OUT_IMAGES_DIR, fileName);

      await sharp(srcPath)
        .rotate()
        .resize({ width: 900, height: 1125, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 82 })
        .toFile(destPath);

      imagenesSalida.push({
        url: `/tienda/productos/${fileName}`,
        alt: idx === 0 ? prod.nombre : `${prod.nombre} — vista ${idx + 1}`,
        orden: idx + 1
      });
      totalFotosOptimizadas += 1;
    }

    if (imagenesSalida.length > 0) {
      productosConFoto += 1;
    }
    seedMap[prod.idGrupo] = imagenesSalida;
  }

  // Optimizar fotografía editorial para la cabecera del Portal Mayorista (usando slide real local)
  const cloneImagesRoot = path.join(CLONE_PUBLIC_DIR, 'images');
  const heroCandidate = fs
    .readdirSync(cloneImagesRoot)
    .filter((f) => f.startsWith('2-slide-') && f.endsWith('.webp'))
    .sort()[0];
  if (heroCandidate) {
    await sharp(path.join(cloneImagesRoot, heroCandidate))
      .rotate()
      .resize({ width: 1200, withoutEnlargement: true })
      .webp({ quality: 84 })
      .toFile(OUT_HERO_FILE);
  }

  fs.writeFileSync(OUT_SEED_JSON, JSON.stringify(seedMap, null, 2) + '\n', 'utf8');

  console.log(
    JSON.stringify(
      {
        catalogoTotal: CATALOGO_EXTENDIDO_MIBI.length,
        productosConFoto,
        sinFotoPlaceholder: CATALOGO_EXTENDIDO_MIBI.length - productosConFoto,
        totalFotosOptimizadas,
        heroGenerado: fs.existsSync(OUT_HERO_FILE),
        seedJson: path.relative(process.cwd(), OUT_SEED_JSON)
      },
      null,
      2
    )
  );
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
