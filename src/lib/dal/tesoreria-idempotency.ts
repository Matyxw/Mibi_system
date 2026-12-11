import 'server-only';

import { createHash } from 'node:crypto';

/**
 * Deriva determinísticamente un UUID RFC-4122 (versión 4) único por pedido dentro de un
 * lote idempotente, garantizando compatibilidad estricta con columnas UUID y Zod .uuid().
 */
export const derivarClientRequestIdItem = (baseRequestId: string, pedidoId: string): string => {
  const hash = createHash('sha256')
    .update(`${baseRequestId.trim().toLowerCase()}:${pedidoId.trim().toLowerCase()}`, 'utf8')
    .digest();
  hash[6] = (hash[6]! & 0x0f) | 0x40;
  hash[8] = (hash[8]! & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
};
