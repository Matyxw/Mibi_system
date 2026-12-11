'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { AuthError, requireAdmin, requireSession } from '@/lib/dal/auth';
import {
  acreditarChequesVencidosPedidoDal,
  actualizarArticulosPedidoDal,
  actualizarEstadoChequeDal,
  agregarChequesPedidoDal,
  anularPagoPedidoDal,
  batchUpdatePedidosDal,
  confirmarChequesRecibidosPedidoDal,
  ConflictError,
  crearPedidoDal,
  editarChequePedidoDal,
  eliminarChequePedidoDal,
  enviarPedidosACuentasDal,
  importarPedidosHistoricosDal,
  imputarPagoMultiPedidoDal,
  listarPedidosDal,
  marcarPedidoVistoDal,
  patchPedidoDal,
  registrarPagoPedidoDal,
  reiniciarSistemaDal,
  reportarIncidenciaDepositoDal,
  resolverIncidenciaDepositoDal,
  restorePedidosDal,
  retirarAsignacionDal,
  softDeletePedidosDal,
  type ActualizarArticulosResult,
  type BatchActionInput,
  type EnviarCuentasResult,
  type ImputacionMultiPedidoResult,
  type PatchPedidoInput
} from '@/lib/dal/pedidos';
import { importarPlanillaGeneral } from '@/lib/excel-parser';
import type { Pedido } from '@/lib/types';

const DesgloseSchema = z.object({
  codigo: z.string().min(1),
  etiqueta: z.string(),
  cantidad: z.number().int().min(0)
});

const LineaSchema = z.object({
  idLinea: z.string().min(1),
  idGrupo: z.string().min(1),
  nombreProducto: z.string().min(1),
  rubro: z.string(),
  precioUnitarioNeto: z.number().min(0),
  cantidadTotal: z.number().int().min(1),
  notaCliente: z.string(),
  estado: z.enum(['OK', 'REQUIERE_REVISION']),
  requiereRevision: z.boolean(),
  motivoRevision: z.string().optional(),
  desglose: z.array(DesgloseSchema)
});

const LineaAjusteSchema = LineaSchema.superRefine((linea, ctx) => {
  if (linea.estado === 'OK' && !linea.requiereRevision) {
    const suma = linea.desglose.reduce((acc, d) => acc + d.cantidad, 0);
    if (suma !== linea.cantidadTotal) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `El desglose de ${linea.nombreProducto} (${suma}) debe coincidir con el total (${linea.cantidadTotal}).`
      });
    }
  }
});

const ActualizarArticulosSchema = z.object({
  pedidoId: z.string().min(1),
  expectedVersion: z.number().int().positive('Falta la versión del pedido para validar cambios concurrentes.'),
  lineas: z.array(LineaAjusteSchema).min(1, 'El pedido debe tener al menos un artículo.'),
  resolverIncidencia: z.boolean().optional(),
  confirmarSobreDespachado: z.boolean().optional()
});

const ChequeInputSchema = z.object({
  monto: z.number().positive('Cada cheque debe tener un monto mayor a $0.'),
  tipo: z.enum(['FISICO', 'ECHEQ']),
  numeroCheque: z.string().max(60),
  banco: z.string().max(80),
  emisor: z.string().max(120),
  fechaRecepcion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de recepción inválida.'),
  fechaAcreditacion: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de acreditación inválida.'),
  observaciones: z.string().max(300)
});

const PagoPedidoInputSchema = z.object({
  clientRequestId: z.string().trim().min(1).max(120).optional(),
  fechaPago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de cobro inválida.'),
  monto: z.number().positive('El monto del cobro debe ser mayor a $0.'),
  medio: z.enum(['TRANSFERENCIA', 'EFECTIVO', 'QR_MODO', 'TARJETA', 'RETENCION_NC']),
  cuentaDestino: z.enum(['Santander', 'Supervielle', 'Caja Belgrano', 'Otra']),
  referencia: z.string().max(120).optional(),
  observaciones: z.string().max(300).optional()
});

const RegistrarPagoPedidoSchema = z.object({
  pedidoId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  pago: PagoPedidoInputSchema
});

const AnularPagoPedidoSchema = z.object({
  pedidoId: z.string().min(1),
  pagoId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  motivo: z.string().trim().min(3, 'Indicá el motivo de anulación (mínimo 3 caracteres).').max(300)
});

const CrearPedidoSchema = z.object({
  cliente: z.string().trim().min(1, 'Ingresá el nombre del cliente o negocio.').max(200),
  vendedor: z.string().trim().min(1).max(80),
  whatsapp: z.string().trim().max(80),
  fechaPedido: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  despachoPrevisto: z.string().max(20),
  observaciones: z.string().max(1000),
  descuentoPorc: z.number().min(0).max(100),
  medioPago: z.enum(['Transferencia / Efectivo', 'Cheque', 'Sin pagar']),
  montoAbonado: z.number().min(0),
  montoAbonadoDirecto: z.number().min(0).optional(),
  montoCheque: z.number().min(0),
  fechaRecepcionCheque: z.string().max(20),
  fechaAcreditacionCheque: z.string().max(20),
  detalleCheque: z.string().max(200),
  cheques: z.array(ChequeInputSchema).max(60).optional(),
  pagosIniciales: z.array(PagoPedidoInputSchema).max(40).optional(),
  lineas: z.array(LineaSchema).min(1, 'Cargá al menos un artículo.')
});

const PatchPedidoSchema = z.object({
  pedidoId: z.string().min(1),
  motivo: z.string().trim().min(1).max(300),
  expectedVersion: z.number().int().positive().optional(),
  patch: z.object({
    cliente: z.string().trim().min(1).max(200).optional(),
    vendedor: z.string().trim().min(1).max(80).optional(),
    whatsapp: z.string().trim().max(80).optional(),
    despachoPrevisto: z.string().max(20).optional(),
    descuentoPorc: z.number().min(0).max(100).optional(),
    medioPago: z.enum(['Transferencia / Efectivo', 'Cheque', 'Sin pagar']).optional(),
    montoAbonado: z.number().min(0).optional(),
    montoAbonadoDirecto: z.number().min(0).optional(),
    montoCheque: z.number().min(0).optional(),
    chequeAcreditado: z.boolean().optional(),
    fechaRecepcionCheque: z.string().max(20).optional(),
    fechaAcreditacionCheque: z.string().max(20).optional(),
    detalleCheque: z.string().max(200).optional(),
    estadoArmado: z.enum(['Por armar', 'En armado', 'Listo', 'Falta talle o color']).optional(),
    estadoEnvio: z.enum(['Pendiente', 'Despachado', 'Entregado']).optional(),
    fechaDespacho: z.string().max(20).optional(),
    fechaEntrega: z.string().max(20).optional(),
    transporte: z.string().max(120).optional(),
    nroSeguimiento: z.string().max(120).optional(),
    observaciones: z.string().max(1000).optional(),
    lineas: z.array(LineaSchema).optional()
  })
});

const AgregarChequesSchema = z.object({
  pedidoId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  cheques: z.array(ChequeInputSchema).min(1, 'Ingresá al menos un cheque.').max(60)
});

const ActualizarEstadoChequeSchema = z.object({
  pedidoId: z.string().min(1),
  chequeId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  accion: z.enum(['CONFIRMAR_RECIBIDO', 'ACREDITAR', 'REVERTIR_PENDIENTE', 'RECHAZAR']),
  motivoRechazo: z.string().max(300).optional()
});

const AcreditarChequesVencidosSchema = z.object({
  pedidoId: z.string().min(1),
  expectedVersion: z.number().int().positive()
});

const ConfirmarChequesRecibidosSchema = z.object({
  pedidoId: z.string().min(1),
  expectedVersion: z.number().int().positive()
});

const EditarChequeSchema = z.object({
  pedidoId: z.string().min(1),
  chequeId: z.string().min(1),
  expectedVersion: z.number().int().positive(),
  campos: ChequeInputSchema.partial()
});

const EliminarChequeSchema = z.object({
  pedidoId: z.string().min(1),
  chequeId: z.string().min(1),
  expectedVersion: z.number().int().positive()
});

const BatchActionSchema = z.object({
  ids: z.array(z.string().min(1)).min(1),
  action: z.discriminatedUnion('type', [
    z.object({ type: z.literal('armado'), estadoArmado: z.enum(['En armado', 'Listo']) }),
    z.object({
      type: z.literal('envio'),
      estadoEnvio: z.enum(['Despachado', 'Entregado']),
      transporte: z.string().max(120).optional()
    }),
    z.object({ type: z.literal('pago'), estado: z.enum(['Pagado', 'Falta pago']) }),
    z.object({ type: z.literal('vendedor'), vendedor: z.string().trim().min(1).max(80) })
  ])
});

const EnviarCuentasSchema = z.object({
  pedidoIds: z.array(z.string().min(1)).min(1),
  usuarioIds: z.array(z.string().min(1)).min(1),
  prioridad: z.enum(['NORMAL', 'URGENTE']),
  notaEnvio: z.string().max(300),
  forzarSinPago: z.boolean().optional()
});

const RetirarAsignacionSchema = z.object({
  pedidoId: z.string().min(1),
  usuarioId: z.string().min(1)
});

const IncidenciaSchema = z.object({
  pedidoId: z.string().min(1),
  mensaje: z.string().trim().min(2, 'Escribí el detalle del faltante o problema.').max(400)
});

const IdsSchema = z.object({
  ids: z.array(z.string().min(1)).min(1)
});

export interface ActionResponse<T> {
  ok: boolean;
  data?: T;
  error?: string;
  conflict?: boolean;
}

const toActionError = (err: unknown, fallback: string): string => {
  if (err instanceof AuthError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return fallback;
};

export async function listarPedidosAction(): Promise<ActionResponse<Pedido[]>> {
  try {
    await requireSession();
    const data = await listarPedidosDal();
    return { ok: true, data };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudieron obtener los pedidos.') };
  }
}

export async function crearPedidoAction(
  raw: z.infer<typeof CrearPedidoSchema>
): Promise<ActionResponse<Pedido>> {
  try {
    await requireSession();
    const parsed = CrearPedidoSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos del pedido inválidos.' };
    }
    const pedido = await crearPedidoDal(parsed.data);
    revalidatePath('/');
    return { ok: true, data: pedido };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo guardar el pedido.') };
  }
}

export async function patchPedidoAction(
  raw: z.infer<typeof PatchPedidoSchema>
): Promise<ActionResponse<Pedido>> {
  try {
    await requireSession();
    const parsed = PatchPedidoSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos al actualizar.' };
    }
    const patchInput: PatchPedidoInput = parsed.data.patch;
    const updated = await patchPedidoDal(
      parsed.data.pedidoId,
      patchInput,
      parsed.data.motivo,
      parsed.data.expectedVersion
    );
    revalidatePath('/');
    return { ok: true, data: updated };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toActionError(err, 'No se pudo actualizar el pedido.') };
  }
}

export async function actualizarArticulosPedidoAction(
  raw: z.infer<typeof ActualizarArticulosSchema>
): Promise<ActionResponse<ActualizarArticulosResult>> {
  try {
    await requireSession();
    const parsed = ActualizarArticulosSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos de artículos inválidos.' };
    }
    const result = await actualizarArticulosPedidoDal(parsed.data);
    revalidatePath('/');
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toActionError(err, 'No se pudieron actualizar los artículos del pedido.') };
  }
}

export async function enviarPedidosACuentasAction(
  raw: z.infer<typeof EnviarCuentasSchema>
): Promise<EnviarCuentasResult> {
  try {
    await requireAdmin();
    const parsed = EnviarCuentasSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        enviados: 0,
        omitidosTalle: [],
        omitidosSinLineas: [],
        error: 'Seleccioná pedidos y cuentas válidas.'
      };
    }
    const res = await enviarPedidosACuentasDal(parsed.data);
    if (res.ok) revalidatePath('/');
    return res;
  } catch (err) {
    return {
      ok: false,
      enviados: 0,
      omitidosTalle: [],
      omitidosSinLineas: [],
      error: toActionError(err, 'No se pudo enviar a las cuentas seleccionadas.')
    };
  }
}

export async function retirarAsignacionAction(
  raw: z.infer<typeof RetirarAsignacionSchema>
): Promise<ActionResponse<{ ok: true }>> {
  try {
    await requireAdmin();
    const parsed = RetirarAsignacionSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Datos inválidos.' };
    }
    await retirarAsignacionDal(parsed.data.pedidoId, parsed.data.usuarioId);
    revalidatePath('/');
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo retirar la asignación.') };
  }
}

export async function marcarPedidoVistoAction(
  pedidoId: string
): Promise<ActionResponse<{ ok: true }>> {
  try {
    await requireSession();
    if (!pedidoId) return { ok: false, error: 'Pedido inválido.' };
    await marcarPedidoVistoDal(pedidoId);
    revalidatePath('/');
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo marcar como visto.') };
  }
}

export async function reportarIncidenciaDepositoAction(
  raw: z.infer<typeof IncidenciaSchema>
): Promise<ActionResponse<Pedido>> {
  try {
    await requireSession();
    const parsed = IncidenciaSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Ingresá el detalle del aviso.' };
    }
    const updated = await reportarIncidenciaDepositoDal(parsed.data.pedidoId, parsed.data.mensaje);
    revalidatePath('/');
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo registrar el aviso.') };
  }
}

export async function resolverIncidenciaAction(
  pedidoId: string
): Promise<ActionResponse<Pedido>> {
  try {
    await requireAdmin();
    const updated = await resolverIncidenciaDepositoDal(pedidoId);
    revalidatePath('/');
    return { ok: true, data: updated };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo resolver el aviso.') };
  }
}

export async function batchPedidosAction(
  raw: z.infer<typeof BatchActionSchema>
): Promise<ActionResponse<{ actualizados: number; omitidos: string[] }>> {
  try {
    await requireSession();
    const parsed = BatchActionSchema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: 'Selección o acción en lote inválida.' };
    }
    const action: BatchActionInput = parsed.data.action;
    const res = await batchUpdatePedidosDal(parsed.data.ids, action);
    revalidatePath('/');
    return { ok: true, data: res };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo ejecutar la acción en lote.') };
  }
}

export async function softDeletePedidosAction(
  raw: z.infer<typeof IdsSchema>
): Promise<ActionResponse<{ eliminados: number }>> {
  try {
    await requireAdmin();
    const parsed = IdsSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'IDs inválidos.' };
    const eliminados = await softDeletePedidosDal(parsed.data.ids);
    revalidatePath('/');
    return { ok: true, data: { eliminados } };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudieron eliminar los pedidos.') };
  }
}

export async function restorePedidosAction(
  raw: z.infer<typeof IdsSchema>
): Promise<ActionResponse<{ restaurados: number }>> {
  try {
    await requireAdmin();
    const parsed = IdsSchema.safeParse(raw);
    if (!parsed.success) return { ok: false, error: 'IDs inválidos.' };
    const restaurados = await restorePedidosDal(parsed.data.ids);
    revalidatePath('/');
    return { ok: true, data: { restaurados } };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudieron restaurar los pedidos.') };
  }
}

export async function importarPlanillaAction(
  formData: FormData
): Promise<ActionResponse<{ importados: number; duplicadosOmitidos: number }>> {
  try {
    await requireAdmin();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return { ok: false, error: 'No se recibió ningún archivo.' };
    }
    const buffer = await file.arrayBuffer();
    const existentes = await listarPedidosDal();
    const parsed = importarPlanillaGeneral(buffer, file.name, existentes);
    if (!parsed.ok) {
      return { ok: false, error: parsed.error ?? 'Error al leer la planilla.' };
    }
    if (parsed.nuevos.length === 0) {
      return {
        ok: true,
        data: { importados: 0, duplicadosOmitidos: parsed.duplicadosOmitidos }
      };
    }
    const res = await importarPedidosHistoricosDal(parsed.nuevos);
    revalidatePath('/');
    return {
      ok: true,
      data: {
        importados: res.importados,
        duplicadosOmitidos: parsed.duplicadosOmitidos + res.duplicadosOmitidos
      }
    };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'Error al importar la planilla general.') };
  }
}

export async function reiniciarSistemaAction(): Promise<ActionResponse<{ ok: true }>> {
  try {
    await requireAdmin();
    await reiniciarSistemaDal();
    revalidatePath('/');
    return { ok: true, data: { ok: true } };
  } catch (err) {
    return { ok: false, error: toActionError(err, 'No se pudo reiniciar el sistema.') };
  }
}

async function runAdminChequeMutation<TSchema extends z.ZodTypeAny>(
  schema: TSchema,
  raw: unknown,
  handler: (data: z.infer<TSchema>) => Promise<Pedido>,
  fallbackError: string
): Promise<ActionResponse<Pedido>> {
  try {
    await requireAdmin();
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      return { ok: false, error: parsed.error.issues[0]?.message ?? 'Datos inválidos de cheque.' };
    }
    const pedido = await handler(parsed.data);
    revalidatePath('/');
    return { ok: true, data: pedido };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toActionError(err, fallbackError) };
  }
}

export async function agregarChequesPedidoAction(
  raw: z.infer<typeof AgregarChequesSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    AgregarChequesSchema,
    raw,
    agregarChequesPedidoDal,
    'No se pudieron agregar los cheques.'
  );
}

export async function actualizarEstadoChequeAction(
  raw: z.infer<typeof ActualizarEstadoChequeSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    ActualizarEstadoChequeSchema,
    raw,
    actualizarEstadoChequeDal,
    'No se pudo actualizar el estado del cheque.'
  );
}

export async function acreditarChequesVencidosPedidoAction(
  raw: z.infer<typeof AcreditarChequesVencidosSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    AcreditarChequesVencidosSchema,
    raw,
    acreditarChequesVencidosPedidoDal,
    'No se pudieron acreditar los cheques vencidos.'
  );
}

export async function confirmarChequesRecibidosPedidoAction(
  raw: z.infer<typeof ConfirmarChequesRecibidosSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    ConfirmarChequesRecibidosSchema,
    raw,
    confirmarChequesRecibidosPedidoDal,
    'No se pudieron confirmar los cheques recibidos.'
  );
}

export async function editarChequePedidoAction(
  raw: z.infer<typeof EditarChequeSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    EditarChequeSchema,
    raw,
    editarChequePedidoDal,
    'No se pudo editar el cheque.'
  );
}

export async function eliminarChequePedidoAction(
  raw: z.infer<typeof EliminarChequeSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    EliminarChequeSchema,
    raw,
    eliminarChequePedidoDal,
    'No se pudo eliminar el cheque.'
  );
}

export async function registrarPagoPedidoAction(
  raw: z.infer<typeof RegistrarPagoPedidoSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    RegistrarPagoPedidoSchema,
    raw,
    registrarPagoPedidoDal,
    'No se pudo registrar el cobro.'
  );
}

export async function anularPagoPedidoAction(
  raw: z.infer<typeof AnularPagoPedidoSchema>
): Promise<ActionResponse<Pedido>> {
  return runAdminChequeMutation(
    AnularPagoPedidoSchema,
    raw,
    anularPagoPedidoDal,
    'No se pudo anular el cobro.'
  );
}

const ImputarPagoMultiPedidoAsignacionSchema = z.object({
  pedidoId: z.string().trim().min(1, 'Pedido inválido.').max(80),
  expectedVersion: z.number().int().min(1, 'Versión esperada inválida.'),
  monto: z.number().finite().positive('Cada monto a imputar debe ser mayor a $0.').max(500_000_000)
});

const ImputarPagoMultiPedidoSchema = z
  .object({
    clientRequestId: z.string().uuid('Identificador de operación inválido.'),
    fechaPago: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha de pago inválida.'),
    medio: z.enum(['TRANSFERENCIA', 'EFECTIVO', 'QR_MODO', 'TARJETA', 'RETENCION_NC']),
    cuentaDestino: z.enum(['Santander', 'Supervielle', 'Caja Belgrano', 'Otra']),
    referencia: z.string().trim().max(120).optional(),
    observaciones: z.string().trim().max(400).optional(),
    asignaciones: z
      .array(ImputarPagoMultiPedidoAsignacionSchema)
      .min(1, 'Seleccioná al menos un pedido para imputar.')
      .max(30, 'Máximo 30 pedidos por imputación.')
  })
  .refine(
    (data) => {
      const ids = data.asignaciones.map((a) => a.pedidoId);
      return new Set(ids).size === ids.length;
    },
    { message: 'No se permiten pedidos duplicados dentro del lote de imputación.' }
  );

export async function imputarPagoMultiPedidoAction(
  raw: z.infer<typeof ImputarPagoMultiPedidoSchema>
): Promise<ActionResponse<ImputacionMultiPedidoResult>> {
  try {
    const session = await requireAdmin();
    const parsed = ImputarPagoMultiPedidoSchema.safeParse(raw);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Datos de imputación multi-pedido inválidos.'
      };
    }
    const result = await imputarPagoMultiPedidoDal(parsed.data, session);
    revalidatePath('/');
    return { ok: true, data: result };
  } catch (err) {
    if (err instanceof ConflictError) {
      return { ok: false, conflict: true, error: err.message };
    }
    return { ok: false, error: toActionError(err, 'No se pudo imputar el cobro multi-pedido.') };
  }
}
