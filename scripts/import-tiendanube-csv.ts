/**
 * Herramienta opcional para importar fotos nuevas desde un CSV exportado de Tiendanube
 * hacia public/tienda/productos/ y actualizar src/lib/tienda-imagenes-seed.json.
 * Uso: npx.cmd tsx scripts/import-tiendanube-csv.ts <ruta-al-csv>
 */
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { CATALOGO_EXTENDIDO_MIBI } from '../src/lib/catalogo-mibi';
import type { ImagenProductoTienda } from '../src/lib/types';

const SEED_PATH = path.resolve(process.cwd(), 'src/lib/tienda-imagenes-seed.json');
const OUT_DIR = path.resolve(process.cwd(), 'public/tienda/productos');

const slugify = (raw: string): string =>
  raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

const splitCsvRow = (line: string, sep: string): string[] => {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
};

async function main(): Promise<void> {
  const csvArg = process.argv[2];
  if (!csvArg) {
    console.error('Indicá la ruta del CSV exportado de Tiendanube.');
    process.exit(1);
  }
  const absCsv = path.resolve(process.cwd(), csvArg);
  if (!fs.existsSync(absCsv)) {
    console.error(`Archivo no encontrado: ${absCsv}`);
    process.exit(1);
  }

  const content = fs.readFileSync(absCsv, 'utf8').replace(/^\uFEFF/, '');
  const lines = content.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    console.error('El CSV no contiene filas de productos.');
    process.exit(1);
  }

  const sep = lines[0]!.includes(';') ? ';' : ',';
  const headers = splitCsvRow(lines[0]!, sep).map((h) => h.toLowerCase());
  const idxCodigo = headers.findIndex((h) => h.includes('sku') || h.includes('código') || h.includes('codigo'));
  const idxFoto = headers.findIndex((h) => h.includes('imagen') || h.includes('foto') || h.includes('image'));

  if (idxCodigo === -1 || idxFoto === -1) {
    console.error('El CSV debe incluir columnas de SKU/Código e Imagen.');
    process.exit(1);
  }

  const existingSeed: Record<string, ImagenProductoTienda[]> = fs.existsSync(SEED_PATH)
    ? (JSON.parse(fs.readFileSync(SEED_PATH, 'utf8')) as Record<string, ImagenProductoTienda[]>)
    : {};

  fs.mkdirSync(OUT_DIR, { recursive: true });
  let importadas = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i]!, sep);
    const codigo = (cols[idxCodigo] ?? '').trim().toUpperCase();
    const imgSrc = (cols[idxFoto] ?? '').trim();
    if (!codigo || !imgSrc || !fs.existsSync(imgSrc)) continue;

    const prod = CATALOGO_EXTENDIDO_MIBI.find((p) =>
      p.variantes.some((v) => v.codigo.toUpperCase() === codigo)
    );
    if (!prod) continue;

    const list = existingSeed[prod.idGrupo] ?? [];
    if (list.length >= 4) continue;

    const orden = list.length + 1;
    const fileName = `${slugify(prod.nombre)}-${prod.idGrupo.toLowerCase()}-${orden}.webp`;
    const dest = path.join(OUT_DIR, fileName);

    await sharp(imgSrc)
      .rotate()
      .resize({ width: 900, height: 1125, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82 })
      .toFile(dest);

    list.push({
      url: `/tienda/productos/${fileName}`,
      alt: orden === 1 ? prod.nombre : `${prod.nombre} — vista ${orden}`,
      orden
    });
    existingSeed[prod.idGrupo] = list;
    importadas += 1;
  }

  fs.writeFileSync(SEED_PATH, JSON.stringify(existingSeed, null, 2) + '\n', 'utf8');
  console.log(`Fotos locales importadas desde CSV: ${importadas}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
