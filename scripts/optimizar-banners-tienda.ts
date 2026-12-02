import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';

const CLONE_BANNERS_DIR = path.resolve('C:/Users/Mc254/Downloads/mibi_tienda_clon/public/images/banners');
const OUT_BANNERS_DIR = path.resolve(process.cwd(), 'public/tienda/banners');

interface BannerJob {
  sourceName: string;
  outName: string;
  maxWidth: number;
  quality: number;
}

const JOBS: BannerJob[] = [
  { sourceName: 'slide-desktop-2-1920.webp', outName: 'hero-desktop-1.webp', maxWidth: 1600, quality: 84 },
  { sourceName: 'slide-desktop-3-1920.webp', outName: 'hero-desktop-2.webp', maxWidth: 1600, quality: 84 },
  { sourceName: 'slide-desktop-4-1920.webp', outName: 'hero-desktop-3.webp', maxWidth: 1600, quality: 84 },
  { sourceName: 'slide-mobile-2-1920.webp', outName: 'hero-mobile-1.webp', maxWidth: 820, quality: 84 },
  { sourceName: 'slide-mobile-3-1920.webp', outName: 'hero-mobile-2.webp', maxWidth: 820, quality: 84 },
  { sourceName: 'slide-mobile-4-1920.webp', outName: 'hero-mobile-3.webp', maxWidth: 820, quality: 84 },
  { sourceName: 'video-poster-mq.jpg', outName: 'video-mibi-poster.webp', maxWidth: 1200, quality: 84 }
];

async function main(): Promise<void> {
  if (!fs.existsSync(CLONE_BANNERS_DIR)) {
    throw new Error(`No existe la carpeta origen de banners: ${CLONE_BANNERS_DIR}`);
  }
  fs.mkdirSync(OUT_BANNERS_DIR, { recursive: true });

  const reporte: Array<{ file: string; width: number | undefined; height: number | undefined; bytes: number }> = [];

  for (const job of JOBS) {
    const srcPath = path.join(CLONE_BANNERS_DIR, job.sourceName);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Falta archivo origen: ${srcPath}`);
    }
    const outPath = path.join(OUT_BANNERS_DIR, job.outName);
    const info = await sharp(srcPath)
      .rotate()
      .resize({ width: job.maxWidth, withoutEnlargement: true })
      .webp({ quality: job.quality })
      .toFile(outPath);

    reporte.push({
      file: job.outName,
      width: info.width,
      height: info.height,
      bytes: info.size
    });
  }

  console.log(JSON.stringify({ ok: true, outDir: OUT_BANNERS_DIR, banners: reporte }, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
