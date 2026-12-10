import { filtrarImagenesValidas } from '@/lib/tienda-client';
import type { ProductoTiendaDTO } from '@/lib/types';

export interface MundoMibiInfo {
  id: string;
  nombre: string;
  tagline: string;
  tokens: ReadonlyArray<string>;
}

export interface MundoCatalogoResumen {
  id: string;
  nombre: string;
  mundo: MundoMibiInfo;
  cantidadTotal: number;
  cantidad: number;
  rubrosCount: number;
  rubrosPresentes: string[];
  heroFotoUrl: string;
  esHeroLifestyle: boolean;
  imagenUrl: string;
  piezasMuestra: ProductoTiendaDTO[];
  resumenCorto: string;
}

const RUBRO_NOMBRE_MAP: Record<string, string> = {
  CH: 'Chalecos',
  FLOTA: 'Flotadores',
  PAÑA: 'Pañales de Agua',
  ZAPA: 'Zapatillas',
  MOCHI: 'Mochilas',
  PONCHOS: 'Ponchos',
  TOALLAS: 'Toallas',
  ANTI: 'Antiparras',
  MASCA: 'Máscaras',
  INFLA: 'Inflables',
  PILUSOS: 'Pilusos',
  GORRAS: 'Gorras',
  PELELAS: 'Pelelas'
};

export const etiquetaRubroMibi = (rubroRaw: string): string => {
  const key = rubroRaw.trim().toUpperCase();
  return RUBRO_NOMBRE_MAP[key] ?? rubroRaw;
};

const MUNDO_HERO_FOTOS: Record<string, string> = {
  shark: '/tienda/productos/chaleco-shark-flotacion-retirable-6504-6505-3.webp',
  margarita: '/tienda/productos/chaleco-margarita-flotacion-retirable-6541-6569-3.webp',
  bug: '/tienda/productos/chaleco-bug-flotacion-retirable-6540-6568-4.webp',
  'crabby-cool': '/tienda/productos/chaleco-crabby-cool-flotacion-retirable-6545-4.webp',
  'lila-splash': '/tienda/productos/chaleco-lila-splash-flotacion-retirable-6543-4.webp',
  bubble: '/tienda/productos/poncho-bubble-60x60-6518-6519-2.webp',
  dino: '/tienda/productos/flotador-dino-hug-6607-2.webp',
  coco: '/tienda/productos/chaleco-coco-flotacion-retirable-6562-6563-1.webp',
  rabb: '/tienda/productos/chaleco-rabb-flotacion-retirable-6564-6565-1.webp',
  lovely: '/tienda/productos/chaleco-lovely-flotacion-retirable-6566-6567-1.webp',
  monster: '/tienda/productos/chaleco-monster-placa-completa-3-a-6-anos-6502-6503-1.webp'
};

export interface EspecificacionTecnicaItem {
  etiqueta: string;
  valor: string;
}

export interface FichaTecnicaMibi {
  resumenMaterial: string;
  especificaciones: EspecificacionTecnicaItem[];
  guiaTallesTexto: string;
  notaSeguridad: string | null;
}

export const MUNDOS_MIBI: ReadonlyArray<MundoMibiInfo> = [
  {
    id: 'shark',
    nombre: 'Shark',
    tagline: 'Aventura marina en turquesa y azul agua',
    tokens: ['shark', 'sharky']
  },
  {
    id: 'lovely',
    nombre: 'Lovely',
    tagline: 'Corazones suaves y tonos rubor de verano',
    tokens: ['lovely']
  },
  {
    id: 'rabb',
    nombre: 'Rabb',
    tagline: 'Conejitos nórdicos en celeste y lino claro',
    tokens: ['rabb']
  },
  {
    id: 'coco',
    nombre: 'Coco',
    tagline: 'Rayas botánicas en verde bosque y marfil',
    tokens: ['coco']
  },
  {
    id: 'bug',
    nombre: 'Bug',
    tagline: 'Ilustración orgánica en arena y cielo cálido',
    tokens: ['bug']
  },
  {
    id: 'margarita',
    nombre: 'Margarita',
    tagline: 'Flores de estación sobre rosa pastel MIBI',
    tokens: ['margarita']
  },
  {
    id: 'monster',
    nombre: 'Monster',
    tagline: 'Colores vibrantes flúo de alto contraste en el agua',
    tokens: ['monster', 'monsters']
  },
  {
    id: 'ocean',
    nombre: 'Ocean',
    tagline: 'Fauna costera en tonos calma del Atlántico',
    tokens: ['ocean']
  },
  {
    id: 'petit',
    nombre: 'Petit',
    tagline: 'Estampa mínima para primera infancia',
    tokens: ['petit']
  },
  {
    id: 'lila-splash',
    nombre: 'Lila Splash',
    tagline: 'Trazos lila y salpicaduras de verano',
    tokens: ['lila splash']
  },
  {
    id: 'crabby-cool',
    nombre: 'Crabby Cool',
    tagline: 'Cangrejos lúdicos en paleta coral y arena',
    tokens: ['crabby cool', 'crab pop']
  },
  {
    id: 'bubble',
    nombre: 'Bubble',
    tagline: 'Burbujas evolutivas de iniciación acuática',
    tokens: ['bubble']
  },
  {
    id: 'dino',
    nombre: 'Dino',
    tagline: 'Dinosaurios amigables para pileta y playa',
    tokens: ['dino']
  },
  {
    id: 'unicorn',
    nombre: 'Unicorn',
    tagline: 'Tonos pastel perlados para el agua',
    tokens: ['unicorn']
  },
  {
    id: 'siren',
    nombre: 'Siren',
    tagline: 'Destellos nacarados de sirena',
    tokens: ['siren']
  },
  {
    id: 'candy',
    nombre: 'Candy',
    tagline: 'Paleta golosina en rosa y menta',
    tokens: ['candy']
  },
  {
    id: 'lolo',
    nombre: 'Lolo',
    tagline: 'Compañero dulce para primera infancia',
    tokens: ['lolo']
  },
  {
    id: 'lola',
    nombre: 'Lola',
    tagline: 'Compañera dulce para primera infancia',
    tokens: ['lola']
  }
];

const NOTA_SEGURIDAD_CHALECO =
  'Este es un chaleco de flotación de uso recreativo, pensado para acompañar el aprendizaje de los chicos y dar confianza en el agua. No es un chaleco salvavidas homologado ni un dispositivo de rescate; es un asistente a la flotabilidad y debe usarse siempre bajo supervisión de un adulto. Elegí el talle por el peso y el tamaño real del chico, no solo por la edad.';

const NOTA_SEGURIDAD_AGUA_RECREATIVA =
  'Usar siempre bajo la supervisión de un adulto. Este producto no es un elemento de seguridad ni un salvavidas.';

export const detectarMundoMibi = (nombreProducto: string): MundoMibiInfo | null => {
  const norm = nombreProducto.toLowerCase();
  for (const mundo of MUNDOS_MIBI) {
    for (const token of mundo.tokens) {
      const regex = new RegExp(`(^|[^a-záéíóúñ])${token}([^a-záéíóúñ]|$)`, 'i');
      if (regex.test(norm)) {
        return mundo;
      }
    }
  }
  return null;
};

export const obtenerMundosDestacados = (
  catalogo: ReadonlyArray<ProductoTiendaDTO>,
  minArticulos = 3
): MundoCatalogoResumen[] => {
  const mapa = new Map<
    string,
    {
      mundo: MundoMibiInfo;
      productos: ProductoTiendaDTO[];
      rubros: Set<string>;
    }
  >();

  for (const prod of catalogo) {
    const mundo = detectarMundoMibi(prod.nombre);
    if (!mundo) continue;
    let entry = mapa.get(mundo.id);
    if (!entry) {
      entry = { mundo, productos: [], rubros: new Set() };
      mapa.set(mundo.id, entry);
    }
    entry.productos.push(prod);
    entry.rubros.add(prod.rubro.toUpperCase());
  }

  const prioridadRubros = [
    'CH',
    'PAÑA',
    'ZAPA',
    'PONCHOS',
    'TOALLAS',
    'MOCHI',
    'FLOTA',
    'ANTI',
    'MASCA',
    'INFLA',
    'PILUSOS',
    'GORRAS',
    'PELELAS'
  ];

  const orderRubro = (rubroRaw: string): number => {
    const idx = prioridadRubros.indexOf(rubroRaw.trim().toUpperCase());
    return idx === -1 ? 99 : idx;
  };

  return Array.from(mapa.values())
    .filter((entry) => entry.productos.length >= minArticulos && entry.rubros.size >= 2)
    .sort((a, b) => b.productos.length - a.productos.length || b.rubros.size - a.rubros.size)
    .map((entry) => {
      const ordenados = [...entry.productos].sort(
        (a, b) => orderRubro(a.rubro) - orderRubro(b.rubro) || a.ordenVisual - b.ordenVisual
      );
      const conImagenValida = ordenados.map((prod) => ({
        ...prod,
        imagenes: filtrarImagenesValidas(prod.imagenes)
      }));
      const piezasMuestra: ProductoTiendaDTO[] = [];
      const vistos = new Set<string>();
      for (const prod of conImagenValida) {
        if (prod.imagenes.length === 0) continue;
        const key = prod.rubro.trim().toUpperCase();
        if (vistos.has(key)) continue;
        vistos.add(key);
        piezasMuestra.push(prod);
        if (piezasMuestra.length >= 4) break;
      }
      if (piezasMuestra.length < 4) {
        for (const prod of conImagenValida) {
          if (piezasMuestra.some((p) => p.idGrupo === prod.idGrupo)) continue;
          piezasMuestra.push(prod);
          if (piezasMuestra.length >= 4) break;
        }
      }

      const rubrosOrdenados = Array.from(entry.rubros).sort((a, b) => orderRubro(a) - orderRubro(b));
      const rubrosPresentes = rubrosOrdenados.map((r) => etiquetaRubroMibi(r));

      const partesMaterial: string[] = [];
      if (entry.rubros.has('CH') || entry.rubros.has('PAÑA') || entry.rubros.has('ZAPA')) {
        partesMaterial.push('Neoprene con filtro UV UPF 50+');
      }
      if (entry.rubros.has('PONCHOS') || entry.rubros.has('TOALLAS')) {
        partesMaterial.push('microfibra extra absorbente de secado rápido');
      }
      if (entry.rubros.has('MOCHI')) {
        partesMaterial.push('red drenante para playa y colonia');
      }
      if (entry.rubros.has('ANTI') || entry.rubros.has('MASCA')) {
        partesMaterial.push('lentes con ajuste de silicona Kids');
      }
      const resumenCorto =
        partesMaterial.length > 0
          ? `${partesMaterial.join(', ')} con estampa ${entry.mundo.nombre} coordinada.`
          : entry.mundo.tagline;

      const ch = conImagenValida.find((p) => p.rubro.toUpperCase() === 'CH' && p.imagenes[0]?.url);
      const anyImg = conImagenValida.find((p) => Boolean(p.imagenes[0]?.url));
      const fallbackUrl = ch?.imagenes[0]?.url ?? anyImg?.imagenes[0]?.url ?? '';
      const heroFotoUrl = MUNDO_HERO_FOTOS[entry.mundo.id] ?? fallbackUrl;
      const esHeroLifestyle =
        entry.mundo.id === 'shark' ||
        entry.mundo.id === 'margarita' ||
        entry.mundo.id === 'bug' ||
        entry.mundo.id === 'crabby-cool' ||
        entry.mundo.id === 'lila-splash' ||
        entry.mundo.id === 'bubble' ||
        entry.mundo.id === 'dino';

      return {
        id: entry.mundo.id,
        nombre: entry.mundo.nombre,
        mundo: entry.mundo,
        cantidadTotal: entry.productos.length,
        cantidad: entry.productos.length,
        rubrosCount: entry.rubros.size,
        rubrosPresentes,
        heroFotoUrl,
        esHeroLifestyle,
        imagenUrl: heroFotoUrl,
        piezasMuestra,
        resumenCorto
      };
    });
};

export const obtenerPiezasCoordinadas = (
  producto: ProductoTiendaDTO,
  catalogo: ReadonlyArray<ProductoTiendaDTO>,
  maxItems = 4
): ProductoTiendaDTO[] => {
  const mundo = detectarMundoMibi(producto.nombre);
  if (!mundo) return [];

  const rubroActual = producto.rubro.toUpperCase();
  const candidatos = catalogo.filter((p) => {
    if (p.idGrupo === producto.idGrupo) return false;
    if (p.rubro.toUpperCase() === rubroActual) return false;
    const m = detectarMundoMibi(p.nombre);
    return m?.id === mundo.id;
  });

  const prioridadRubros = ['PAÑA', 'ZAPA', 'MOCHI', 'PONCHOS', 'TOALLAS', 'ANTI', 'MASCA', 'CH', 'FLOTA'];
  candidatos.sort((a, b) => {
    const ia = prioridadRubros.indexOf(a.rubro.toUpperCase());
    const ib = prioridadRubros.indexOf(b.rubro.toUpperCase());
    const ra = ia === -1 ? 99 : ia;
    const rb = ib === -1 ? 99 : ib;
    return ra - rb || a.ordenVisual - b.ordenVisual;
  });

  const elegidos: ProductoTiendaDTO[] = [];
  const rubrosVistos = new Set<string>();
  for (const cand of candidatos) {
    const rb = cand.rubro.toUpperCase();
    if (rubrosVistos.has(rb)) continue;
    rubrosVistos.add(rb);
    elegidos.push(cand);
    if (elegidos.length >= maxItems) break;
  }

  if (elegidos.length < maxItems) {
    for (const cand of candidatos) {
      if (elegidos.some((e) => e.idGrupo === cand.idGrupo)) continue;
      elegidos.push(cand);
      if (elegidos.length >= maxItems) break;
    }
  }

  return elegidos;
};

export const obtenerContextoTalleTarjeta = (prod: ProductoTiendaDTO): string => {
  const rubro = prod.rubro.toUpperCase();
  const nombreLow = prod.nombre.toLowerCase();
  const etiquetas = prod.variantes.filter((v) => v.activo).map((v) => v.etiqueta.toLowerCase());
  const tieneT1 = etiquetas.some((e) => e.includes('1-3') || e.includes('t1'));
  const tieneT2 = etiquetas.some((e) => e.includes('3-6') || e.includes('t2'));

  if (rubro === 'CH') {
    if (tieneT1 && tieneT2) return '1 a 3 años · 3 a 6 años';
    if (nombreLow.includes('15 a 20')) return '15 a 20 kg';
    if (nombreLow.includes('3 a 6')) return '3 a 6 años';
    return '1 a 3 años';
  }
  if (rubro === 'FLOTA') {
    if (nombreLow.includes('bracitos')) return '11 a 19 kg';
    return 'Bebés · Acolchado';
  }
  if (rubro === 'ZAPA') return '1 a 3 años · 3 a 6 años';
  if (rubro === 'PAÑA') return '12 a 24 meses';
  if (rubro === 'ANTI') return '3 a 10 años · Regulable';
  if (rubro === 'MASCA') return 'XS Kids · Regulable';
  if (rubro === 'MOCHI') return '32 × 25 × 10 cm · Con red';
  if (rubro === 'PONCHOS') return '60 × 60 cm · Microfibra';
  if (rubro === 'TOALLAS') {
    return nombreLow.includes('0,70') || nombreLow.includes('0.70')
      ? '150 × 70 cm · Microfibra'
      : '150 × 90 cm · Microfibra';
  }
  if (rubro === 'PILUSOS') return 'Gabardina bordada · Kids';
  if (rubro === 'GORRAS') return 'Polyester con red · Kids';
  if (rubro === 'INFLA') {
    if (nombreLow.includes('love pool')) return '115 × 115 × 130 cm';
    if (nombreLow.includes('baby dino')) return '85 × 35 cm · Bebés';
    return 'Uso en pileta · Verano';
  }
  if (rubro === 'PELELAS') return 'Primera infancia · Respaldo';
  return 'Talle único';
};

export const obtenerFichaTecnicaPorRubro = (
  rubroRaw: string,
  nombreProducto: string,
  descripcionDb: string,
  guiaTallesDb: string
): FichaTecnicaMibi => {
  const rubro = rubroRaw.trim().toUpperCase();
  const nombreLow = nombreProducto.toLowerCase();
  const descLimpia = descripcionDb.trim();
  const guiaLimpia = guiaTallesDb.trim();

  if (rubro === 'CH') {
    const esPlacaCompleta = nombreLow.includes('placa completa');
    const esBubble = nombreLow.includes('bubble');
    return {
      resumenMaterial:
        descLimpia ||
        (esPlacaCompleta
          ? 'Chaleco de flotación en neoprene con doble capa de poliéster y placa completa de espuma EPE para acompañar las primeras experiencias en el agua con sujeción segura.'
          : 'Chaleco evolutivo de flotación en neoprene con doble capa de poliéster e inserciones de espuma EPE retirable: permite ir quitando módulos gradualmente a medida que el chico gana confianza en el agua.'),
      especificaciones: [
        {
          etiqueta: 'Material exterior e interior',
          valor: 'Neoprene con doble capa de poliéster'
        },
        {
          etiqueta: 'Sistema de flotación',
          valor: esPlacaCompleta ? 'Placa completa de espuma EPE' : 'Espuma EPE retirable en módulos'
        },
        {
          etiqueta: 'Protección solar',
          valor: 'Filtro UV UPF 50+'
        },
        {
          etiqueta: 'Cierre y sujeción',
          valor: 'Cremallera frontal con velcro + agarre central con straps y cinturón ajustable'
        }
      ],
      guiaTallesTexto:
        guiaLimpia ||
        (esBubble
          ? 'Talle recomendado: 15 a 20 kg aprox.\nColores disponibles: Azul / Aqua (6500) y Pink (6501).'
          : esPlacaCompleta
            ? 'Talle recomendado: 3 a 6 años (19 a 30 kg aprox.).\nColores disponibles: Green (6502) y Pink (6503).'
            : 'Talle 1 (1 a 3 años): 10 a 19 kg aprox.\nTalle 2 (3 a 6 años): 19 a 30 kg aprox.\nEn modelos únicos (Petit, Ocean, Lila Splash, Crabby Cool): 1 a 3 años · 10 a 19 kg aprox.'),
      notaSeguridad: NOTA_SEGURIDAD_CHALECO
    };
  }

  if (rubro === 'FLOTA') {
    const esBracitos = nombreLow.includes('bracitos');
    return {
      resumenMaterial:
        descLimpia ||
        (esBracitos
          ? 'Flotador de bracitos con pectoral integrado en neoprene y espuma EPE, pensado para acompañar el aprendizaje acuático entre los 11 y 19 kg.'
          : 'Flotador infantil acolchado de una sola pieza listo para usar sin armado, diseñado para los primeros juegos de bebés en la pileta.'),
      especificaciones: [
        {
          etiqueta: 'Uso recomendado',
          valor: esBracitos ? '11 a 19 kg aprox.' : 'Bebés en pileta bajo supervisión'
        },
        {
          etiqueta: 'Construcción',
          valor: esBracitos
            ? 'Neoprene con espuma EPE integrada y hebilla posterior'
            : 'Acolchado de una sola pieza listo para usar'
        },
        {
          etiqueta: 'Medidas / Variantes',
          valor: esBracitos ? 'Green (6508) y Pink (6509)' : '48 × 46 × 8 cm aprox.'
        }
      ],
      guiaTallesTexto:
        guiaLimpia ||
        (esBracitos
          ? 'Peso orientativo: 11 a 19 kg aprox.'
          : 'Medidas aproximadas: 48 cm × 46 cm × 8 cm.'),
      notaSeguridad: esBracitos ? NOTA_SEGURIDAD_CHALECO : NOTA_SEGURIDAD_AGUA_RECREATIVA
    };
  }

  if (rubro === 'ANTI') {
    return {
      resumenMaterial:
        descLimpia ||
        'Antiparras infantiles de plástico y silicona con lentes transparentes, protección UV y ajuste posterior 100% silicona resistente al agua.',
      especificaciones: [
        { etiqueta: 'Materiales', valor: 'Plástico y silicona suave resistente al agua' },
        { etiqueta: 'Óptica y ajuste', valor: 'Lentes transparentes con filtro UV y strap regulable' },
        { etiqueta: 'Edad orientativa', valor: 'Tamaño Kids regulable (3 a 10 años aprox.)' }
      ],
      guiaTallesTexto:
        guiaLimpia || 'Talle único Kids regulable mediante strap lateral de silicona (3 a 10 años aprox.).',
      notaSeguridad: null
    };
  }

  if (rubro === 'MASCA') {
    return {
      resumenMaterial:
        descLimpia ||
        'Máscara de snorkel infantil de plástico y silicona con amplio campo visual y elástico regulable para adaptarse con comodidad a cada rostro.',
      especificaciones: [
        { etiqueta: 'Materiales', valor: 'Plástico y silicona flexible' },
        { etiqueta: 'Sujeción', valor: 'Elástico regulable anatómico' },
        { etiqueta: 'Talle', valor: 'XS (Niños)' }
      ],
      guiaTallesTexto: guiaLimpia || 'Talle XS infantil con ajuste posterior regulable.',
      notaSeguridad: NOTA_SEGURIDAD_AGUA_RECREATIVA
    };
  }

  if (rubro === 'ZAPA') {
    return {
      resumenMaterial:
        descLimpia ||
        'Zapatillas de agua en neoprene flexible de secado rápido con base antideslizante, ideales para bordes de pileta, arena caliente y superficies húmedas.',
      especificaciones: [
        { etiqueta: 'Material', valor: 'Neoprene flexible de secado rápido' },
        { etiqueta: 'Suela', valor: 'Base antideslizante para pileta y playa' },
        { etiqueta: 'Estampa coordinada', valor: 'Combina con chaleco, pañal y mochila MIBI' }
      ],
      guiaTallesTexto:
        guiaLimpia || 'Talle 1 (1 a 3 años): plantilla hasta 17 cm.\nTalle 2 (3 a 6 años): plantilla hasta 18,5 cm.',
      notaSeguridad: null
    };
  }

  if (rubro === 'PAÑA') {
    return {
      resumenMaterial:
        descLimpia ||
        'Pañal de agua reutilizable confeccionado en neoprene con cintura y puños elastizados para contener con suavidad durante los juegos en pileta y mar.',
      especificaciones: [
        { etiqueta: 'Material', valor: 'Neoprene reutilizable suave al contacto' },
        { etiqueta: 'Calce', valor: 'Cintura y puños elastizados' },
        { etiqueta: 'Edad sugerida', valor: 'Bebés de 12 a 24 meses' }
      ],
      guiaTallesTexto:
        guiaLimpia || 'Talle único 12 a 24 meses.\nMedidas orientativas: cintura 16,5 cm · tiro 22,5 cm aprox.',
      notaSeguridad: null
    };
  }

  if (rubro === 'MOCHI') {
    return {
      resumenMaterial:
        descLimpia ||
        'Mochila de playa y colonia en neoprene con cuerpo de red drenante para escurrir la arena y secar rápido después del agua.',
      especificaciones: [
        { etiqueta: 'Material', valor: 'Neoprene y red de drenaje rápido' },
        { etiqueta: 'Medidas', valor: '32 cm alto × 25 cm ancho × 10 cm profundidad' },
        { etiqueta: 'Uso sugerido', valor: 'Juguetes de arena, toalla, antiparras y muda de playa' }
      ],
      guiaTallesTexto: guiaLimpia || 'Tamaño Kids: 32 cm alto × 25 cm ancho × 10 cm profundidad.',
      notaSeguridad: null
    };
  }

  if (rubro === 'PONCHOS') {
    return {
      resumenMaterial:
        descLimpia ||
        'Poncho infantil con capucha confeccionado en tela de microfibra liviana, extra absorbente y de secado rápido para la salida del agua.',
      especificaciones: [
        { etiqueta: 'Material', valor: 'Microfibra liviana extra absorbente y de secado rápido' },
        { etiqueta: 'Medidas', valor: '60 × 60 cm aprox.' },
        { etiqueta: 'Estampa', valor: 'Diseño exclusivo MIBI coordinado con la colección de verano' }
      ],
      guiaTallesTexto: guiaLimpia || 'Talle único infantil · 60 × 60 cm aprox.',
      notaSeguridad: null
    };
  }

  if (rubro === 'TOALLAS') {
    const medida =
      nombreLow.includes('0,70') || nombreLow.includes('0.70') ? '150 × 70 cm aprox.' : '150 × 90 cm aprox.';
    return {
      resumenMaterial:
        descLimpia ||
        'Toalla amplia en tela de microfibra liviana, extra absorbente y de secado rápido. Pensada tanto para secarse al salir de la pileta como para usar de lona en la playa.',
      especificaciones: [
        { etiqueta: 'Material', valor: 'Microfibra liviana extra absorbente y de secado rápido' },
        { etiqueta: 'Dimensiones', valor: medida },
        { etiqueta: 'Estampa', valor: 'Coordinada con los chalecos y ponchos de temporada' }
      ],
      guiaTallesTexto: guiaLimpia || `Formato amplio: ${medida}.`,
      notaSeguridad: null
    };
  }

  if (rubro === 'PILUSOS' || rubro === 'GORRAS') {
    const esPiluso = rubro === 'PILUSOS';
    return {
      resumenMaterial:
        descLimpia ||
        (esPiluso
          ? 'Piluso infantil confeccionado en gabardina con logo MIBI bordado, liviano y cómodo para días de sol y playa.'
          : 'Gorra infantil en polyester liviano con panel de red respirable y logo MIBI bordado al frente.'),
      especificaciones: [
        { etiqueta: 'Material', valor: esPiluso ? 'Gabardina de algodón bordada' : 'Polyester con panel de red respirable' },
        { etiqueta: 'Detalle', valor: 'Logo Mibi bordado' },
        { etiqueta: 'Talle', valor: 'Kids regulable' }
      ],
      guiaTallesTexto: guiaLimpia || 'Talle único Kids.',
      notaSeguridad: null
    };
  }

  if (rubro === 'INFLA') {
    const medidas = nombreLow.includes('love pool')
      ? '115 cm × 115 cm × 130 cm'
      : nombreLow.includes('baby dino')
        ? 'Exterior 85 × 35 cm · Interior 55 × 30 cm'
        : 'Armado rápido para pileta y vacaciones';
    return {
      resumenMaterial:
        descLimpia ||
        'Artículo inflable de verano en diseños propios MIBI. Fácil de inflar, vaciar, secar y guardar para patio, jardín, balcón o pileta.',
      especificaciones: [
        { etiqueta: 'Armado', valor: 'Listo en minutos · Fácil de vaciar y guardar' },
        { etiqueta: 'Medidas', valor: medidas }
      ],
      guiaTallesTexto: guiaLimpia || medidas,
      notaSeguridad: NOTA_SEGURIDAD_AGUA_RECREATIVA
    };
  }

  if (rubro === 'PELELAS') {
    return {
      resumenMaterial:
        descLimpia ||
        'Pelela pensada para acompañar el paso del pañal al baño con comodidad y juego: tapa ilustrada que funciona como respaldo, manijas laterales de agarre, asiento acolchado y base con patitas firmes.',
      especificaciones: [
        { etiqueta: 'Ergonomía', valor: 'Tapa respaldo, manijas laterales de agarre y asiento blanco acolchado' },
        { etiqueta: 'Estabilidad', valor: 'Base firme con patitas redondeadas de apoyo' }
      ],
      guiaTallesTexto: guiaLimpia || 'Tamaño anatómico de transición primera infancia.',
      notaSeguridad: null
    };
  }

  return {
    resumenMaterial:
      descLimpia || 'Artículo oficial de colección Mibi Argentina diseñado para exhibición y regalo mayorista.',
    especificaciones: [{ etiqueta: 'Línea', valor: 'Colección oficial Mibi · Belgrano, Buenos Aires' }],
    guiaTallesTexto: guiaLimpia || 'Consultar especificaciones de partida con tu asesor comercial.',
    notaSeguridad: null
  };
};
