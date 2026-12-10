import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import path from 'node:path';
import sharp from 'sharp';
import { and, eq, isNull } from 'drizzle-orm';
import { getSessionFromCookies } from '@/lib/auth/session';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import { pedidoHistorial, pedidoPagos, pedidos } from '@/lib/db/schema';
import { formatARS, formatNowDateTime } from '@/lib/finanzas';
import { detectarFormatoPorFirma } from '@/lib/import/firma-archivo';
import {
  getComprobanteStorage,
  getComprobanteStorageForProvider
} from '@/lib/storage/comprobantes-storage';
import {
  rolUsuarioToLabel,
  type ComprobantePagoRecord,
  type StorageProviderComprobante
} from '@/lib/types';
import { AuthError, verifyActiveSessionUser } from './auth';
import {
  ComprobanteError,
  deleteComprobanteObjectBestEffort,
  type ComprobanteDescargaResult
} from './cheques-comprobantes';

export { ComprobanteError } from './cheques-comprobantes';

const MAX_INPUT_BYTES = 6 * 1024 * 1024;
const MAX_STORED_BYTES = 2 * 1024 * 1024;

export interface SubirComprobantePagoInput {
  pagoId: string;
  fileName: string;
  inputBuffer: Buffer;
}

export interface SubirComprobantePagoResult {
  pagoId: string;
  pedidoId: string;
  mimeType: ComprobantePagoRecord['mimeType'];
  tamanoBytes: number;
  sha256: string;
  storageKey: string;
  storageProvider: StorageProviderComprobante;
  nombreArchivo: string;
}

const sanitizeBaseName = (raw: string): string => {
  const base = path.basename(raw || 'comprobante').replace(/[^\w.-]+/g, '_');
  return base.slice(0, 80) || 'comprobante';
};

const procesarArchivoComprobantePago = async (
  fileName: string,
  inputBuffer: Buffer
): Promise<{
  storedBuffer: Buffer;
  storedMimeType: ComprobantePagoRecord['mimeType'];
  ext: 'pdf' | 'webp';
  nombreLimpio: string;
  sha256: string;
}> => {
  if (inputBuffer.length === 0) {
    throw new ComprobanteError('ARCHIVO_VACIO', 'Seleccioná una imagen o archivo PDF válido.', 400);
  }
  if (inputBuffer.length > MAX_INPUT_BYTES) {
    throw new ComprobanteError(
      'ARCHIVO_DEMASIADO_GRANDE',
      'El archivo supera el máximo permitido de 6 MB.',
      413
    );
  }

  const firma = await detectarFormatoPorFirma(new Uint8Array(inputBuffer), fileName);
  if (firma === 'DESCONOCIDO') {
    throw new ComprobanteError(
      'FORMATO_NO_PERMITIDO',
      'Solo se aceptan fotos (JPG, PNG, WEBP) o archivos PDF reales.',
      415
    );
  }

  let storedBuffer: Buffer;
  let storedMimeType: ComprobantePagoRecord['mimeType'];
  let ext: 'pdf' | 'webp';

  if (firma === 'PDF') {
    storedBuffer = inputBuffer;
    storedMimeType = 'application/pdf';
    ext = 'pdf';
  } else {
    if (firma !== 'JPEG' && firma !== 'PNG' && firma !== 'WEBP') {
      throw new ComprobanteError(
        'FORMATO_NO_PERMITIDO',
        'Solo se aceptan fotos (JPG, PNG, WEBP) o archivos PDF reales.',
        415
      );
    }
    try {
      storedBuffer = await sharp(inputBuffer, { limitInputPixels: 40_000_000 })
        .rotate()
        .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
        .webp({ quality: 78 })
        .toBuffer();
    } catch {
      throw new ComprobanteError(
        'IMAGEN_INVALIDA',
        'No se pudo procesar la imagen del comprobante. Probá con otra foto o PDF.',
        400
      );
    }
    storedMimeType = 'image/webp';
    ext = 'webp';
  }

  if (storedBuffer.length > MAX_STORED_BYTES) {
    throw new ComprobanteError(
      'ARCHIVO_PROCESADO_GRANDE',
      'El comprobante optimizado supera los 2 MB permitidos.',
      413
    );
  }

  const stem = sanitizeBaseName(fileName).replace(/\.[^.]+$/, '') || 'comprobante';
  const nombreLimpio = `${stem}.${ext}`;
  const sha256 = createHash('sha256').update(storedBuffer).digest('hex');
  return { storedBuffer, storedMimeType, ext, nombreLimpio, sha256 };
};

export const subirComprobantePagoErpDal = async (
  input: SubirComprobantePagoInput
): Promise<SubirComprobantePagoResult> => {
  const rawSession = await getSessionFromCookies();
  const activeSession = rawSession ? await verifyActiveSessionUser(rawSession) : null;
  if (!activeSession) {
    throw new AuthError('No autorizado.', 401);
  }
  if (activeSession.rol !== 'ADMIN') {
    throw new AuthError('Solo Administración puede adjuntar comprobantes de pagos.', 403);
  }

  const pagoId = input.pagoId.trim();
  if (!pagoId) {
    throw new ComprobanteError('PAGO_INVALIDO', 'Identificador de pago inválido.', 400);
  }

  const processed = await procesarArchivoComprobantePago(input.fileName, input.inputBuffer);
  const storage = getComprobanteStorage();
  const rolLabel = rolUsuarioToLabel(activeSession.rol);

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    let targetPedIdx = -1;
    let targetPagoIdx = -1;
    for (let i = 0; i < store.pedidos.length; i++) {
      const ped = store.pedidos[i]!;
      if (ped.deletedAt || !Array.isArray(ped.pagos)) continue;
      const pgIdx = ped.pagos.findIndex((pg) => pg.id === pagoId);
      if (pgIdx !== -1) {
        targetPedIdx = i;
        targetPagoIdx = pgIdx;
        break;
      }
    }
    if (targetPedIdx === -1 || targetPagoIdx === -1) {
      throw new ComprobanteError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);
    }

    const pedido = store.pedidos[targetPedIdx]!;
    const pago = pedido.pagos![targetPagoIdx]!;
    const storageKey = `pedidos/${pedido.id}/pagos/${pago.id}-${Date.now()}.${processed.ext}`;
    await storage.putObject({
      key: storageKey,
      body: processed.storedBuffer,
      contentType: processed.storedMimeType
    });

    const prevComp = store.comprobantesPagos.find((c) => c.pagoId === pago.id);
    const nowMs = Date.now();
    const record: ComprobantePagoRecord = {
      id: randomUUID(),
      pagoId: pago.id,
      pedidoId: pedido.id,
      storageProvider: storage.provider,
      storageKey,
      nombreArchivo: processed.nombreLimpio,
      mimeType: processed.storedMimeType,
      tamanoBytes: processed.storedBuffer.length,
      sha256: processed.sha256,
      createdAt: nowMs,
      updatedAt: nowMs
    };

    try {
      store.comprobantesPagos = [
        record,
        ...store.comprobantesPagos.filter((c) => c.pagoId !== pago.id)
      ];
      const nextPagos = pedido.pagos!.map((pg, idx) =>
        idx === targetPagoIdx
          ? {
              ...pg,
              tieneComprobante: true,
              comprobanteMimeType: processed.storedMimeType,
              comprobanteNombreArchivo: processed.nombreLimpio
            }
          : pg
      );
      store.pedidos[targetPedIdx] = {
        ...pedido,
        pagos: nextPagos,
        updatedAt: nowMs,
        version: pedido.version + 1,
        historial: [
          {
            fechaHora: formatNowDateTime(),
            usuario: activeSession.nombre,
            rol: rolLabel,
            accion: `Adjuntó comprobante a cobro (${formatARS(pago.monto)} · ${pago.cuentaDestino})`
          },
          ...pedido.historial
        ]
      };
      writeLocalStore(store);
    } catch (err) {
      await deleteComprobanteObjectBestEffort(storage.provider, storageKey);
      throw err;
    }

    if (prevComp && prevComp.storageKey !== storageKey) {
      await deleteComprobanteObjectBestEffort(prevComp.storageProvider, prevComp.storageKey);
    }

    return {
      pagoId: pago.id,
      pedidoId: pedido.id,
      mimeType: processed.storedMimeType,
      tamanoBytes: processed.storedBuffer.length,
      sha256: processed.sha256,
      storageKey,
      storageProvider: storage.provider,
      nombreArchivo: processed.nombreLimpio
    };
  }

  const db = getDb();
  const rows = await db
    .select({
      pago: pedidoPagos,
      pedidoDeletedAt: pedidos.deletedAt
    })
    .from(pedidoPagos)
    .innerJoin(pedidos, eq(pedidoPagos.pedidoId, pedidos.id))
    .where(and(eq(pedidoPagos.id, pagoId), isNull(pedidos.deletedAt)))
    .limit(1);

  const found = rows[0];
  if (!found) {
    throw new ComprobanteError('PAGO_NO_ENCONTRADO', 'Pago no encontrado.', 404);
  }

  const storageKey = `pedidos/${found.pago.pedidoId}/pagos/${found.pago.id}-${Date.now()}.${processed.ext}`;
  await storage.putObject({
    key: storageKey,
    body: processed.storedBuffer,
    contentType: processed.storedMimeType
  });

  const prevProvider = found.pago.comprobanteStorageProvider;
  const prevKey = found.pago.comprobanteStorageKey;

  try {
    const nowDate = new Date();
    const montoNum = Number(found.pago.monto) || 0;
    await db.transaction(async (tx) => {
      await tx
        .update(pedidoPagos)
        .set({
          comprobanteStorageProvider: storage.provider,
          comprobanteStorageKey: storageKey,
          comprobanteNombreArchivo: processed.nombreLimpio,
          comprobanteMimeType: processed.storedMimeType,
          comprobanteTamanoBytes: processed.storedBuffer.length,
          comprobanteSha256: processed.sha256,
          updatedAt: nowDate
        })
        .where(eq(pedidoPagos.id, pagoId));

      await tx
        .update(pedidos)
        .set({ updatedAt: nowDate })
        .where(eq(pedidos.id, found.pago.pedidoId));

      await tx.insert(pedidoHistorial).values({
        pedidoId: found.pago.pedidoId,
        usuarioId: activeSession.userId,
        usuarioNombre: activeSession.nombre,
        rol: rolLabel,
        accion: `Adjuntó comprobante a cobro (${formatARS(montoNum)} · ${found.pago.cuentaDestino})`
      });
    });
  } catch (err) {
    await deleteComprobanteObjectBestEffort(storage.provider, storageKey);
    throw err;
  }

  if (prevProvider && prevKey && prevKey !== storageKey) {
    await deleteComprobanteObjectBestEffort(prevProvider, prevKey);
  }

  return {
    pagoId: found.pago.id,
    pedidoId: found.pago.pedidoId,
    mimeType: processed.storedMimeType,
    tamanoBytes: processed.storedBuffer.length,
    sha256: processed.sha256,
    storageKey,
    storageProvider: storage.provider,
    nombreArchivo: processed.nombreLimpio
  };
};

export const obtenerComprobantePagoParaDescargaDal = async (
  pagoId: string
): Promise<ComprobanteDescargaResult> => {
  const rawSession = await getSessionFromCookies();
  const activeSession = rawSession ? await verifyActiveSessionUser(rawSession) : null;
  if (!activeSession) {
    throw new AuthError('No autorizado.', 401);
  }
  if (activeSession.rol !== 'ADMIN') {
    throw new AuthError('Solo Administración puede acceder a comprobantes de pagos.', 403);
  }

  const cleanId = pagoId.trim();
  if (!cleanId) {
    throw new ComprobanteError('PAGO_INVALIDO', 'Identificador de pago inválido.', 400);
  }

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const comp = store.comprobantesPagos.find((c) => c.pagoId === cleanId) ?? null;
    if (!comp) {
      throw new ComprobanteError('COMPROBANTE_NO_ENCONTRADO', 'Este pago no tiene comprobante.', 404);
    }
    const ped = store.pedidos.find((p) => p.id === comp.pedidoId && !p.deletedAt);
    if (!ped) {
      throw new ComprobanteError('PEDIDO_NO_ENCONTRADO', 'Pedido no encontrado.', 404);
    }
    const loaded = await getComprobanteStorageForProvider(comp.storageProvider).getObject(
      comp.storageKey
    );
    if (!loaded) {
      throw new ComprobanteError(
        'OBJETO_NO_ENCONTRADO',
        'El archivo del comprobante ya no existe en el almacenamiento.',
        404
      );
    }
    return {
      body: loaded.body,
      mimeType: comp.mimeType || loaded.contentType,
      nombreArchivo: comp.nombreArchivo
    };
  }

  const db = getDb();
  const rows = await db
    .select({
      pago: pedidoPagos
    })
    .from(pedidoPagos)
    .innerJoin(pedidos, eq(pedidoPagos.pedidoId, pedidos.id))
    .where(and(eq(pedidoPagos.id, cleanId), isNull(pedidos.deletedAt)))
    .limit(1);

  const found = rows[0]?.pago;
  if (!found || !found.comprobanteStorageProvider || !found.comprobanteStorageKey) {
    throw new ComprobanteError('COMPROBANTE_NO_ENCONTRADO', 'Este pago no tiene comprobante.', 404);
  }

  const loaded = await getComprobanteStorageForProvider(found.comprobanteStorageProvider).getObject(
    found.comprobanteStorageKey
  );
  if (!loaded) {
    throw new ComprobanteError(
      'OBJETO_NO_ENCONTRADO',
      'El archivo del comprobante ya no existe en el almacenamiento.',
      404
    );
  }

  return {
    body: loaded.body,
    mimeType: found.comprobanteMimeType || loaded.contentType,
    nombreArchivo: found.comprobanteNombreArchivo || 'comprobante'
  };
};
