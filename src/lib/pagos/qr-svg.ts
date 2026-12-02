import { renderSVG } from 'uqr';

/**
 * Genera un SVG QR ISO/IEC 18004 nivel M con quiet zone de 4 módulos
 * y bordes nítidos (`shape-rendering="crispEdges"`).
 */
export const generarQrSvg = (data: string): string => {
  const contenido = data.trim() || 'MIBI';
  const raw = renderSVG(contenido, {
    ecc: 'M',
    border: 4,
    pixelSize: 8,
    blackColor: '#111111',
    whiteColor: '#FFFFFF'
  });
  if (raw.includes('shape-rendering=')) {
    return raw;
  }
  return raw.replace('<svg ', '<svg shape-rendering="crispEdges" ');
};
