import 'server-only';

import { createHash, randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { and, eq, isNull } from 'drizzle-orm';
import { getClienteSessionFromCookies } from '@/lib/auth/cliente-session';
import { getSessionFromCookies } from '@/lib/auth/session';
import { getDb, isLocalFallbackMode, readLocalStore, writeLocalStore } from '@/lib/db';
import { pedidoChequeComprobantes, pedidoCheques, pedidoHistorial, pedidos } from '@/lib/db/schema';
import { formatNowDateTime } from '@/lib/finanzas';
import { detectarFormatoPorFirma } from '@/lib/import/firma-archivo';
import {
  getComprobanteStorage,
  getComprobanteStorageForProvider
} from '@/lib/storage/comprobantes-storage';
import type { ComprobanteChequeRecord, StorageProviderComprobante } from '@/lib/types';
import { AuthError, verifyActiveSessionUser } from './auth';
import { verifyActiveClienteSession } from './clientes';

const MAX_INPUT_BYTES = 6 * 1024 * 1024;
const MAX_STORED_BYTES = 2 * 1024 * 1024;

export class ComprobanteError extends Error {
  public readonly code: string;
  public readonly status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.name = 'ComprobanteError';
    this.code = code;
    this.status = status;
  }
}

export const deleteComprobanteObjectBestEffort = async (
  provider: StorageProviderComprobante,
  key: string
): Promise<void> => {
  try {
    await getComprobanteStorageForProvider(provider).deleteObject(key);
  } catch {
    // Limpieza best-effort no bloqueante tras commit
  }
};

export interface SubirComprobanteClienteInput {
  clienteId: string;
  chequeId: string;
  fileName: string;
  inputBuffer: Buffer;
  numeroCheque?: string;
  banco?: string;
}

export interface SubirComprobanteClienteResult {
  chequeId: string;
  pedidoId: string;
  mimeType: ComprobanteChequeRecord['mimeType'];
  tamanoBytes: number;
  sha256: string;
  storageKey: string;
  storageProvider: StorageProviderComprobante;
  numeroCheque?: string;
}

export const subirComprobanteChequeClienteDal = async (
  input: SubirComprobanteClienteInput
): Promise<SubirComprobanteClienteResult> => {
  if (input.inputBuffer.length === 0) {
    throw new ComprobanteError('ARCHIVO_VACIO', 'Seleccioná una foto o archivo PDF válido.', 400);
  }
  if (input.inputBuffer.length > MAX_INPUT_BYTES) {
    throw new ComprobanteError(
      'ARCHIVO_MUY_GRANDE',
      'El archivo supera el máximo permitido de 6 MB.',
      413
    );
  }

  const formato = await detectarFormatoPorFirma(
    new Uint8Array(input.inputBuffer),
    input.fileName
  );
  if (formato !== 'JPEG' && formato !== 'PNG' && formato !== 'WEBP' && formato !== 'PDF') {
    throw new ComprobanteError(
      'FORMATO_NO_SOPORTADO',
      'Solo se aceptan fotos (JPG, PNG, WEBP) o archivos PDF.',
      415
    );
  }

  let finalBody: Buffer;
  let finalMime: ComprobanteChequeRecord['mimeType'];
  let ext: string;

  if (formato === 'PDF') {
    finalBody = input.inputBuffer;
    finalMime = 'application/pdf';
    ext = 'pdf';
    if (finalBody.length > MAX_STORED_BYTES) {
      throw new ComprobanteError(
        'PDF_MUY_GRANDE',
        'El PDF excede el máximo de 2 MB permitidos.',
        413
      );
    }
  } else {
    finalBody = await sharp(input.inputBuffer)
      .rotate()
      .resize({ width: 1280, withoutEnlargement: true })
      .webp({ quality: 78 })
      .toBuffer();
    finalMime = 'image/webp';
    ext = 'webp';
    if (finalBody.length > MAX_STORED_BYTES) {
      throw new ComprobanteError(
        'IMAGEN_MUY_GRANDE',
        'Incluso optimizada, la imagen supera el límite de 2 MB.',
        413
      );
    }
  }

  const sha256 = createHash('sha256').update(finalBody).digest('hex');
  const numClean = input.numeroCheque !== undefined ? input.numeroCheque.trim().slice(0, 60) : undefined;
  const bancoClean = input.banco !== undefined ? input.banco.trim().slice(0, 80) : undefined;
  const storage = getComprobanteStorage();

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    let targetPedidoId = '';
    let targetClienteId: string | null = null;
    let targetChequeEstado: string = '';

    for (const p of store.pedidos) {
      if (p.deletedAt) continue;
      const ch = (p.cheques ?? []).find((c) => c.id === input.chequeId);
      if (ch) {
        targetPedidoId = p.id;
        targetClienteId = p.clienteId ?? null;
        targetChequeEstado = ch.estado;
        break;
      }
    }

    if (!targetPedidoId) {
      throw new ComprobanteError('CHEQUE_NO_ENCONTRADO', 'Cheque no encontrado.', 404);
    }
    if (targetClienteId !== input.clienteId) {
      throw new AuthError('No tenés acceso a este cheque.', 403);
    }
    if (targetChequeEstado !== 'POR_RECIBIR') {
      throw new ComprobanteError(
        'CHEQUE_YA_RECIBIDO',
        'Este cheque ya fue recibido o procesado por Administración.',
        422
      );
    }

    const storageKey = `pedidos/${targetPedidoId}/cheques/${input.chequeId}-${Date.now()}.${ext}`;
    await storage.putObject({
      key: storageKey,
      body: finalBody,
      contentType: finalMime
    });

    const prevRecord = store.comprobantesCheques.find((c) => c.chequeId === input.chequeId) ?? null;
    const nowMs = Date.now();
    const record: ComprobanteChequeRecord = {
      id: prevRecord?.id ?? randomUUID(),
      chequeId: input.chequeId,
      pedidoId: targetPedidoId,
      storageProvider: storage.provider,
      storageKey,
      nombreArchivo: input.fileName.trim().slice(0, 140) || `comprobante.${ext}`,
      mimeType: finalMime,
      tamanoBytes: finalBody.length,
      sha256,
      subidoPor: 'CLIENTE',
      createdAt: prevRecord?.createdAt ?? nowMs,
      updatedAt: nowMs
    };

    if (prevRecord) {
      store.comprobantesCheques = store.comprobantesCheques.map((x) =>
        x.chequeId === input.chequeId ? record : x
      );
    } else {
      store.comprobantesCheques.push(record);
    }

    const ped = store.pedidos.find((p) => p.id === targetPedidoId);
    if (ped && ped.cheques) {
      ped.cheques = ped.cheques.map((c) =>
        c.id === input.chequeId
          ? {
              ...c,
              tieneComprobante: true,
              ...(numClean !== undefined ? { numeroCheque: numClean } : {}),
              ...(bancoClean !== undefined ? { banco: bancoClean } : {})
            }
          : c
      );
      ped.updatedAt = nowMs;
      ped.historial.unshift({
        fechaHora: formatNowDateTime(),
        usuario: ped.cliente,
        rol: 'Ventas',
        accion: `Adjuntó comprobante de cheque${numClean ? ` #${numClean}` : ''} desde Tienda Mayorista`
      });
    }
    writeLocalStore(store);

    if (prevRecord && prevRecord.storageKey !== storageKey) {
      await deleteComprobanteObjectBestEffort(prevRecord.storageProvider, prevRecord.storageKey);
    }

    return {
      chequeId: input.chequeId,
      pedidoId: targetPedidoId,
      mimeType: finalMime,
      tamanoBytes: finalBody.length,
      sha256,
      storageKey,
      storageProvider: storage.provider,
      ...(numClean !== undefined ? { numeroCheque: numClean } : {})
    };
  }

  const db = getDb();
  const rows = await db
    .select({
      chequeId: pedidoCheques.id,
      chequeEstado: pedidoCheques.estado,
      pedidoId: pedidos.id,
      clienteId: pedidos.clienteId,
      clienteNombre: pedidos.cliente,
      deletedAt: pedidos.deletedAt
    })
    .from(pedidoCheques)
    .innerJoin(pedidos, eq(pedidoCheques.pedidoId, pedidos.id))
    .where(and(eq(pedidoCheques.id, input.chequeId), isNull(pedidos.deletedAt)))
    .limit(1);

  const info = rows[0];
  if (!info) {
    throw new ComprobanteError('CHEQUE_NO_ENCONTRADO', 'Cheque no encontrado.', 404);
  }
  if (info.clienteId !== input.clienteId) {
    throw new AuthError('No tenés acceso a este cheque.', 403);
  }
  if (info.chequeEstado !== 'POR_RECIBIR') {
    throw new ComprobanteError(
      'CHEQUE_YA_RECIBIDO',
      'Este cheque ya fue recibido o procesado por Administración.',
      422
    );
  }

  const prevRows = await db
    .select({
      id: pedidoChequeComprobantes.id,
      storageProvider: pedidoChequeComprobantes.storageProvider,
      storageKey: pedidoChequeComprobantes.storageKey
    })
    .from(pedidoChequeComprobantes)
    .where(eq(pedidoChequeComprobantes.chequeId, input.chequeId))
    .limit(1);
  const prevComp = prevRows[0] ?? null;

  const storageKey = `pedidos/${info.pedidoId}/cheques/${input.chequeId}-${Date.now()}.${ext}`;
  await storage.putObject({
    key: storageKey,
    body: finalBody,
    contentType: finalMime
  });

  const cleanFileName = input.fileName.trim().slice(0, 140) || `comprobante.${ext}`;
  try {
    await db.transaction(async (tx) => {
      const nowDate = new Date();
      await tx
        .insert(pedidoChequeComprobantes)
        .values({
          chequeId: input.chequeId,
          pedidoId: info.pedidoId,
          storageProvider: storage.provider,
          storageKey,
          nombreArchivo: cleanFileName,
          mimeType: finalMime,
          tamanoBytes: finalBody.length,
          sha256,
          subidoPor: 'CLIENTE',
          createdAt: nowDate,
          updatedAt: nowDate
        })
        .onConflictDoUpdate({
          target: pedidoChequeComprobantes.chequeId,
          set: {
            storageProvider: storage.provider,
            storageKey,
            nombreArchivo: cleanFileName,
            mimeType: finalMime,
            tamanoBytes: finalBody.length,
            sha256,
            subidoPor: 'CLIENTE',
            updatedAt: nowDate
          }
        });

      await tx
        .update(pedidoCheques)
        .set({
          tieneComprobante: true,
          ...(numClean !== undefined ? { numeroCheque: numClean } : {}),
          ...(bancoClean !== undefined ? { banco: bancoClean } : {}),
          updatedAt: nowDate
        })
        .where(eq(pedidoCheques.id, input.chequeId));

      await tx.insert(pedidoHistorial).values({
        pedidoId: info.pedidoId,
        usuarioId: null,
        usuarioNombre: info.clienteNombre,
        rol: 'Ventas',
        accion: `Adjuntó comprobante de cheque${numClean ? ` #${numClean}` : ''} desde Tienda Mayorista`
      });
    });
  } catch (err) {
    await deleteComprobanteObjectBestEffort(storage.provider, storageKey);
    throw err;
  }

  if (prevComp && prevComp.storageKey !== storageKey) {
    await deleteComprobanteObjectBestEffort(prevComp.storageProvider, prevComp.storageKey);
  }

  return {
    chequeId: input.chequeId,
    pedidoId: info.pedidoId,
    mimeType: finalMime,
    tamanoBytes: finalBody.length,
    sha256,
    storageKey,
    storageProvider: storage.provider,
    ...(numClean !== undefined ? { numeroCheque: numClean } : {})
  };
};

export interface ComprobanteDescargaResult {
  body: Buffer;
  mimeType: string;
  nombreArchivo: string;
}

export const obtenerComprobanteChequeParaDescargaDal = async (
  chequeId: string
): Promise<ComprobanteDescargaResult> => {
  const rawErpSession = await getSessionFromCookies();
  const activeErpSession = rawErpSession ? await verifyActiveSessionUser(rawErpSession) : null;

  let verifiedClienteId: string | null = null;
  if (activeErpSession) {
    if (activeErpSession.rol !== 'ADMIN') {
      throw new AuthError('Solo Administración puede acceder a comprobantes de cheques.', 403);
    }
  } else {
    const rawClienteSession = await getClienteSessionFromCookies();
    if (!rawClienteSession) {
      throw new AuthError('No autorizado.', 401);
    }
    const verifiedCliente = await verifyActiveClienteSession(rawClienteSession);
    if (!verifiedCliente) {
      throw new AuthError('Tu sesión comercial expiró o fue suspendida.', 401);
    }
    verifiedClienteId = verifiedCliente.cliente.id;
  }

  if (isLocalFallbackMode()) {
    const store = readLocalStore();
    const comp = store.comprobantesCheques.find((c) => c.chequeId === chequeId) ?? null;
    if (!comp) {
      throw new ComprobanteError('COMPROBANTE_NO_ENCONTRADO', 'Este cheque no tiene comprobante.', 404);
    }

    const ped = store.pedidos.find((p) => p.id === comp.pedidoId && !p.deletedAt);
    if (!ped) {
      throw new ComprobanteError('PEDIDO_NO_ENCONTRADO', 'Pedido no encontrado.', 404);
    }

    if (verifiedClienteId !== null && ped.clienteId !== verifiedClienteId) {
      throw new AuthError('No tenés permiso para ver este comprobante.', 403);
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
      comp: pedidoChequeComprobantes,
      clienteId: pedidos.clienteId
    })
    .from(pedidoChequeComprobantes)
    .innerJoin(pedidos, eq(pedidoChequeComprobantes.pedidoId, pedidos.id))
    .where(and(eq(pedidoChequeComprobantes.chequeId, chequeId), isNull(pedidos.deletedAt)))
    .limit(1);

  const found = rows[0];
  if (!found) {
    throw new ComprobanteError('COMPROBANTE_NO_ENCONTRADO', 'Este cheque no tiene comprobante.', 404);
  }

  if (verifiedClienteId !== null && found.clienteId !== verifiedClienteId) {
    throw new AuthError('No tenés permiso para ver este comprobante.', 403);
  }

  const loaded = await getComprobanteStorageForProvider(found.comp.storageProvider).getObject(
    found.comp.storageKey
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
    mimeType: found.comp.mimeType || loaded.contentType,
    nombreArchivo: found.comp.nombreArchivo
  };
};
