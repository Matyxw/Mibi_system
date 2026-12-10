import 'server-only';

import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgSequence,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid
} from 'drizzle-orm/pg-core';
import type {
  CondicionIvaCliente,
  CuentaDestinoPago,
  DesgloseVariante,
  EstadoCheque,
  EstadoCuentaCliente,
  EstadoGuiaExpreso,
  EstadoPagoLedger,
  EstadoPagoOnline,
  EstadoReservaStock,
  GuiaExpresoItem,
  ImagenProductoTienda,
  MedioPagoLedger,
  MetodoPagoOnline,
  ModoAccesoTienda,
  OrigenCargaCheque,
  OrigenCargaPago,
  OrigenCatalogoProducto,
  OrigenPedido,
  PrioridadAsignacion,
  ProveedorPagoOnline,
  RolUsuario,
  StorageProviderComprobante,
  TipoCheque,
  TipoReservaStock,
  VarianteCatalogo
} from '@/lib/types';

export const pedidosNumeroSeq = pgSequence('pedidos_numero_seq', { startWith: 1 });

export const usuarios = pgTable('usuarios', {
  id: uuid('id').defaultRandom().primaryKey(),
  username: text('username').notNull().unique(),
  nombre: text('nombre').notNull(),
  rol: text('rol').$type<RolUsuario>().notNull(),
  passwordHash: text('password_hash').notNull(),
  activo: boolean('activo').notNull().default(true),
  tokenVersion: integer('token_version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const clientes = pgTable('clientes', {
  id: uuid('id').defaultRandom().primaryKey(),
  razonSocial: text('razon_social').notNull(),
  nombreFantasia: text('nombre_fantasia').notNull(),
  cuit: text('cuit').notNull().unique(),
  condicionIva: text('condicion_iva').$type<CondicionIvaCliente>().notNull().default('RI'),
  email: text('email').notNull().unique(),
  whatsapp: text('whatsapp').notNull(),
  domicilioFiscal: text('domicilio_fiscal').notNull().default(''),
  domicilioEntrega: text('domicilio_entrega').notNull().default(''),
  localidad: text('localidad').notNull().default(''),
  provincia: text('provincia').notNull().default(''),
  transporteHabitual: text('transporte_habitual').notNull().default(''),
  vendedorAsignado: text('vendedor_asignado').notNull().default('Administración'),
  descuentoPorc: numeric('descuento_porc', { precision: 5, scale: 2 }).notNull().default('0.00'),
  permiteCuentaCorriente: boolean('permite_cuenta_corriente').notNull().default(false),
  permiteCheques: boolean('permite_cheques').notNull().default(false),
  plazoMaxChequesDias: integer('plazo_max_cheques_dias'),
  estadoCuenta: text('estado_cuenta').$type<EstadoCuentaCliente>().notNull().default('APROBADO'),
  registradoConToken: text('registrado_con_token').notNull().default(''),
  passwordHash: text('password_hash').notNull(),
  tokenVersion: integer('token_version').notNull().default(1),
  notasInternas: text('notas_internas').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const tiendaConfig = pgTable('tienda_config', {
  id: integer('id').primaryKey().default(1),
  modoAcceso: text('modo_acceso').$type<ModoAccesoTienda>().notNull().default('CERRADO_LINK_PRIVADO'),
  tokenInvitacionMayorista: text('token_invitacion_mayorista')
    .notNull()
    .default('6978ce8e-8e86-422f-a2d3-840d290c2115'),
  invitacionActiva: boolean('invitacion_activa').notNull().default(true),
  autoAprobarPorInvitacion: boolean('auto_aprobar_por_invitacion').notNull().default(true),
  compraMinimaMontoNeto: numeric('compra_minima_monto_neto', { precision: 14, scale: 2 })
    .notNull()
    .default('300000.00'),
  compraMinimaUnidades: integer('compra_minima_unidades').notNull().default(12),
  topeQrTramo: numeric('tope_qr_tramo', { precision: 14, scale: 2 }).notNull().default('2500000.00'),
  minutosReservaStock: integer('minutos_reserva_stock').notNull().default(20),
  chequesPlazoMaxDias: integer('cheques_plazo_max_dias').notNull().default(90),
  chequesCantidadMax: integer('cheques_cantidad_max').notNull().default(6),
  chequesCuitDestinatario: text('cheques_cuit_destinatario').notNull().default('27-31098659-9'),
  chequesRazonDestinatario: text('cheques_razon_destinatario').notNull().default('MIBI'),
  chequesHorasAlertaDemora: integer('cheques_horas_alerta_demora').notNull().default(48),
  barraAnunciosJson: jsonb('barra_anuncios_json')
    .$type<string[]>()
    .notNull()
    .default([
      'Portal Mayorista Exclusivo MIBI',
      'Envíos a todo el país desde Belgrano, CABA',
      'Pago inmediato con QR / MODO y Tarjetas'
    ]),
  whatsappComercial: text('whatsapp_comercial').notNull().default('541156069384'),
  emailComercial: text('email_comercial').notNull().default('contacto@mibi.com.ar'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const pedidos = pgTable('pedidos', {
  id: uuid('id').defaultRandom().primaryKey(),
  numeroPedido: text('numero_pedido').notNull().unique(),
  cliente: text('cliente').notNull(),
  vendedor: text('vendedor').notNull().default('Administración'),
  whatsapp: text('whatsapp').notNull().default(''),
  fechaPedido: date('fecha_pedido', { mode: 'string' }).notNull(),
  despachoPrevisto: date('despacho_previsto', { mode: 'string' }),
  fechaDespacho: date('fecha_despacho', { mode: 'string' }),
  fechaEntrega: date('fecha_entrega', { mode: 'string' }),
  descuentoPorc: numeric('descuento_porc', { precision: 5, scale: 2 }).notNull().default('0.00'),
  subtotalNeto: numeric('subtotal_neto', { precision: 14, scale: 2 }).notNull().default('0.00'),
  montoDescuento: numeric('monto_descuento', { precision: 14, scale: 2 }).notNull().default('0.00'),
  baseImponible: numeric('base_imponible', { precision: 14, scale: 2 }).notNull().default('0.00'),
  iva21: numeric('iva_21', { precision: 14, scale: 2 }).notNull().default('0.00'),
  totalFacturado: numeric('total_facturado', { precision: 14, scale: 2 }).notNull().default('0.00'),
  totalFacturadoOverride: numeric('total_facturado_override', { precision: 14, scale: 2 }),
  medioPago: text('medio_pago').$type<'Transferencia / Efectivo' | 'Cheque' | 'Sin pagar'>().notNull().default('Sin pagar'),
  montoAbonado: numeric('monto_abonado', { precision: 14, scale: 2 }).notNull().default('0.00'),
  montoAbonadoDirecto: numeric('monto_abonado_directo', { precision: 14, scale: 2 }).notNull().default('0.00'),
  montoCheque: numeric('monto_cheque', { precision: 14, scale: 2 }).notNull().default('0.00'),
  chequeAcreditado: boolean('cheque_acreditado').notNull().default(false),
  fechaRecepcionCheque: date('fecha_recepcion_cheque', { mode: 'string' }),
  fechaAcreditacionCheque: date('fecha_acreditacion_cheque', { mode: 'string' }),
  detalleCheque: text('detalle_cheque').notNull().default(''),
  saldoPendiente: numeric('saldo_pendiente', { precision: 14, scale: 2 }).notNull().default('0.00'),
  deudaSinRespaldo: numeric('deuda_sin_respaldo', { precision: 14, scale: 2 }).notNull().default('0.00'),
  estadoPago: text('estado_pago').$type<'Pagado' | 'Pendiente' | 'Falta pago'>().notNull().default('Falta pago'),
  estadoArmado: text('estado_armado')
    .$type<'Por armar' | 'En armado' | 'Listo' | 'Falta talle o color'>()
    .notNull()
    .default('Por armar'),
  estadoEnvio: text('estado_envio').$type<'Pendiente' | 'Despachado' | 'Entregado'>().notNull().default('Pendiente'),
  transporte: text('transporte').notNull().default(''),
  nroSeguimiento: text('nro_seguimiento').notNull().default(''),
  observaciones: text('observaciones').notNull().default(''),
  detalleManualImportado: text('detalle_manual_importado'),
  createdBy: uuid('created_by').references(() => usuarios.id, { onDelete: 'set null' }),
  incidenciaDeposito: text('incidencia_deposito').notNull().default(''),
  incidenciaAt: timestamp('incidencia_at', { withTimezone: true }),
  incidenciaPor: text('incidencia_por').notNull().default(''),
  clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  origen: text('origen').$type<OrigenPedido>().notNull().default('ERP'),
  checkoutIdempotencyKey: text('checkout_idempotency_key').unique(),
  checkoutPayloadHash: text('checkout_payload_hash'),
  version: integer('version').notNull().default(1),
  deletedAt: timestamp('deleted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const pedidoLineas = pgTable(
  'pedido_lineas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pedidoId: uuid('pedido_id')
      .notNull()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    idLinea: text('id_linea').notNull(),
    idGrupo: text('id_grupo').notNull(),
    orden: integer('orden').notNull().default(0),
    nombreProducto: text('nombre_producto').notNull(),
    rubro: text('rubro').notNull(),
    precioUnitarioNeto: numeric('precio_unitario_neto', { precision: 14, scale: 2 }).notNull(),
    cantidadTotal: integer('cantidad_total').notNull(),
    notaCliente: text('nota_cliente').notNull().default(''),
    estado: text('estado').$type<'OK' | 'REQUIERE_REVISION'>().notNull(),
    requiereRevision: boolean('requiere_revision').notNull().default(false),
    motivoRevision: text('motivo_revision'),
    desgloseJson: jsonb('desglose_json').$type<DesgloseVariante[]>().notNull().default([])
  },
  (t) => [index('idx_pedido_lineas_pedido_orden').on(t.pedidoId, t.orden)]
);

export const pedidoHistorial = pgTable('pedido_historial', {
  id: uuid('id').defaultRandom().primaryKey(),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  usuarioId: uuid('usuario_id'),
  usuarioNombre: text('usuario_nombre').notNull(),
  rol: text('rol').notNull(),
  accion: text('accion').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow()
});

export const productosCustom = pgTable('productos_custom', {
  id: uuid('id').defaultRandom().primaryKey(),
  idGrupo: text('id_grupo').notNull().unique(),
  nombre: text('nombre').notNull(),
  rubro: text('rubro').notNull(),
  precioNeto: numeric('precio_neto', { precision: 14, scale: 2 }).notNull(),
  variantesJson: jsonb('variantes_json').$type<VarianteCatalogo[]>().notNull().default([]),
  activo: boolean('activo').notNull().default(true),
  createdBy: uuid('created_by').references(() => usuarios.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const pedidoAsignaciones = pgTable(
  'pedido_asignaciones',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pedidoId: uuid('pedido_id')
      .notNull()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    usuarioId: uuid('usuario_id')
      .notNull()
      .references(() => usuarios.id, { onDelete: 'cascade' }),
    enviadoPor: uuid('enviado_por').references(() => usuarios.id, { onDelete: 'set null' }),
    enviadoPorNombre: text('enviado_por_nombre').notNull().default('Administración'),
    notaEnvio: text('nota_envio').notNull().default(''),
    prioridad: text('prioridad').$type<PrioridadAsignacion>().notNull().default('NORMAL'),
    vistoAt: timestamp('visto_at', { withTimezone: true }),
    requiereRelectura: boolean('requiere_relectura').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex('pedido_asignaciones_pedido_id_usuario_id_key').on(t.pedidoId, t.usuarioId)]
);

export const pedidoCheques = pgTable('pedido_cheques', {
  id: uuid('id').defaultRandom().primaryKey(),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  monto: numeric('monto', { precision: 14, scale: 2 }).notNull(),
  tipo: text('tipo').$type<TipoCheque>().notNull().default('FISICO'),
  numeroCheque: text('numero_cheque').notNull().default(''),
  banco: text('banco').notNull().default(''),
  emisor: text('emisor').notNull().default(''),
  fechaRecepcion: date('fecha_recepcion', { mode: 'string' }).notNull(),
  fechaAcreditacion: date('fecha_acreditacion', { mode: 'string' }).notNull(),
  estado: text('estado').$type<EstadoCheque>().notNull().default('PENDIENTE'),
  acreditadoAt: timestamp('acreditado_at', { withTimezone: true }),
  motivoRechazo: text('motivo_rechazo').notNull().default(''),
  observaciones: text('observaciones').notNull().default(''),
  origenCarga: text('origen_carga').$type<OrigenCargaCheque>().notNull().default('ERP'),
  recibidoAt: timestamp('recibido_at', { withTimezone: true }),
  recibidoPor: text('recibido_por').notNull().default(''),
  tieneComprobante: boolean('tiene_comprobante').notNull().default(false),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const pedidoChequeComprobantes = pgTable('pedido_cheque_comprobantes', {
  id: uuid('id').defaultRandom().primaryKey(),
  chequeId: uuid('cheque_id')
    .notNull()
    .unique()
    .references(() => pedidoCheques.id, { onDelete: 'cascade' }),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  storageProvider: text('storage_provider').$type<StorageProviderComprobante>().notNull(),
  storageKey: text('storage_key').notNull().unique(),
  nombreArchivo: text('nombre_archivo').notNull(),
  mimeType: text('mime_type')
    .$type<'image/webp' | 'image/jpeg' | 'image/png' | 'application/pdf'>()
    .notNull(),
  tamanoBytes: integer('tamano_bytes').notNull(),
  sha256: text('sha256').notNull(),
  subidoPor: text('subido_por').notNull().default('CLIENTE'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const catalogoProductos = pgTable('catalogo_productos', {
  idGrupo: text('id_grupo').primaryKey(),
  slug: text('slug').notNull().unique(),
  nombre: text('nombre').notNull(),
  rubro: text('rubro').notNull(),
  descripcion: text('descripcion').notNull().default(''),
  guiaTalles: text('guia_talles').notNull().default(''),
  precioNeto: numeric('precio_neto', { precision: 14, scale: 2 }).notNull(),
  precioListaAnterior: numeric('precio_lista_anterior', { precision: 14, scale: 2 }),
  imagenesJson: jsonb('imagenes_json').$type<ImagenProductoTienda[]>().notNull().default([]),
  publicadoTienda: boolean('publicado_tienda').notNull().default(true),
  destacado: boolean('destacado').notNull().default(false),
  novedad: boolean('novedad').notNull().default(false),
  ordenVisual: integer('orden_visual').notNull().default(0),
  minimoPorArticulo: integer('minimo_por_articulo').notNull().default(1),
  activo: boolean('activo').notNull().default(true),
  origenCatalogo: text('origen_catalogo').$type<OrigenCatalogoProducto>().notNull().default('OFICIAL'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const catalogoVariantes = pgTable('catalogo_variantes', {
  codigo: text('codigo').primaryKey(),
  productoIdGrupo: text('producto_id_grupo')
    .notNull()
    .references(() => catalogoProductos.idGrupo, { onDelete: 'cascade' }),
  etiqueta: text('etiqueta').notNull(),
  aliasesJson: jsonb('aliases_json').$type<string[]>().notNull().default([]),
  stockActual: integer('stock_actual').notNull().default(0),
  stockReservado: integer('stock_reservado').notNull().default(0),
  activo: boolean('activo').notNull().default(true),
  orden: integer('orden').notNull().default(0),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const stockReservas = pgTable(
  'stock_reservas',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pedidoId: uuid('pedido_id')
      .notNull()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    codigo: text('codigo')
      .notNull()
      .references(() => catalogoVariantes.codigo, { onDelete: 'restrict' }),
    cantidad: integer('cantidad').notNull(),
    estado: text('estado').$type<EstadoReservaStock>().notNull().default('ACTIVA'),
    tipoReserva: text('tipo_reserva').$type<TipoReservaStock>().notNull().default('PAGO_ONLINE'),
    expiraAt: timestamp('expira_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [uniqueIndex('stock_reservas_pedido_id_codigo_key').on(t.pedidoId, t.codigo)]
);

export const pagosOnline = pgTable('pagos_online', {
  id: uuid('id').defaultRandom().primaryKey(),
  pedidoId: uuid('pedido_id')
    .notNull()
    .references(() => pedidos.id, { onDelete: 'cascade' }),
  proveedor: text('proveedor').$type<ProveedorPagoOnline>().notNull(),
  metodo: text('metodo').$type<MetodoPagoOnline>().notNull(),
  tramoNumero: integer('tramo_numero').notNull().default(1),
  tramosTotales: integer('tramos_totales').notNull().default(1),
  externalPaymentId: text('external_payment_id').unique(),
  qrData: text('qr_data').notNull().default(''),
  deepLink: text('deep_link').notNull().default(''),
  checkoutUrl: text('checkout_url').notNull().default(''),
  monto: numeric('monto', { precision: 14, scale: 2 }).notNull(),
  estado: text('estado').$type<EstadoPagoOnline>().notNull().default('PENDIENTE'),
  expiraAt: timestamp('expira_at', { withTimezone: true }),
  acreditadoAt: timestamp('acreditado_at', { withTimezone: true }),
  payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const guiasExpresoNumeroSeq = pgSequence('guias_expreso_numero_seq', { startWith: 1 });

export const guiasExpreso = pgTable('guias_expreso', {
  id: uuid('id').defaultRandom().primaryKey(),
  numeroGuia: text('numero_guia').notNull().unique(),
  clientRequestId: uuid('client_request_id').unique(),
  pedidoId: uuid('pedido_id').references(() => pedidos.id, { onDelete: 'set null' }),
  numeroPedidoRef: text('numero_pedido_ref').notNull().default(''),
  clienteId: uuid('cliente_id').references(() => clientes.id, { onDelete: 'set null' }),
  clienteNombreNorm: text('cliente_nombre_norm').notNull().default(''),
  fechaEmision: date('fecha_emision', { mode: 'string' }).notNull(),
  procedencia: text('procedencia').notNull().default('Villa Bosch, Buenos Aires'),
  destino: text('destino').notNull().default(''),
  consignatario: text('consignatario').notNull().default(''),
  expreso: text('expreso').notNull().default(''),
  documentacionAcompania: text('documentacion_acompania').notNull().default(''),
  itemsJson: jsonb('items_json').$type<GuiaExpresoItem[]>().notNull().default([]),
  totalBultos: integer('total_bultos').notNull().default(0),
  totalKilos: numeric('total_kilos', { precision: 10, scale: 2 }).notNull().default('0.00'),
  totalImporte: numeric('total_importe', { precision: 14, scale: 2 }),
  valorDeclarado: numeric('valor_declarado', { precision: 14, scale: 2 }),
  importeSeguro: numeric('importe_seguro', { precision: 14, scale: 2 }),
  fechaRecepcion: date('fecha_recepcion', { mode: 'string' }),
  observacionesGenerales: text('observaciones_generales').notNull().default(''),
  estado: text('estado').$type<EstadoGuiaExpreso>().notNull().default('EMITIDA'),
  motivoAnulacion: text('motivo_anulacion').notNull().default(''),
  creadoPorId: uuid('creado_por_id').references(() => usuarios.id, { onDelete: 'set null' }),
  creadoPorNombre: text('creado_por_nombre').notNull().default(''),
  version: integer('version').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
});

export const pedidoPagos = pgTable(
  'pedido_pagos',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    pedidoId: uuid('pedido_id')
      .notNull()
      .references(() => pedidos.id, { onDelete: 'cascade' }),
    clientRequestId: uuid('client_request_id').unique(),
    fechaPago: date('fecha_pago', { mode: 'string' }).notNull(),
    monto: numeric('monto', { precision: 14, scale: 2 }).notNull(),
    medio: text('medio').$type<MedioPagoLedger>().notNull().default('TRANSFERENCIA'),
    cuentaDestino: text('cuenta_destino').$type<CuentaDestinoPago>().notNull().default('Santander'),
    referencia: text('referencia').notNull().default(''),
    observaciones: text('observaciones').notNull().default(''),
    estado: text('estado').$type<EstadoPagoLedger>().notNull().default('ACREDITADO'),
    motivoAnulacion: text('motivo_anulacion').notNull().default(''),
    anuladoAt: timestamp('anulado_at', { withTimezone: true }),
    anuladoPor: text('anulado_por').notNull().default(''),
    origenCarga: text('origen_carga').$type<OrigenCargaPago>().notNull().default('ERP'),
    pagoOnlineId: uuid('pago_online_id')
      .unique()
      .references(() => pagosOnline.id, { onDelete: 'set null' }),
    comprobanteStorageProvider: text('comprobante_storage_provider').$type<StorageProviderComprobante | null>(),
    comprobanteStorageKey: text('comprobante_storage_key').unique(),
    comprobanteNombreArchivo: text('comprobante_nombre_archivo').notNull().default(''),
    comprobanteMimeType: text('comprobante_mime_type').$type<
      'image/webp' | 'image/jpeg' | 'image/png' | 'application/pdf' | null
    >(),
    comprobanteTamanoBytes: integer('comprobante_tamano_bytes'),
    comprobanteSha256: text('comprobante_sha256').notNull().default(''),
    creadoPorId: uuid('creado_por_id').references(() => usuarios.id, { onDelete: 'set null' }),
    creadoPorNombre: text('creado_por_nombre').notNull().default(''),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow()
  },
  (t) => [
    index('idx_pedido_pagos_pedido_id').on(t.pedidoId, t.fechaPago, t.createdAt),
    index('idx_pedido_pagos_estado_cuenta').on(t.estado, t.cuentaDestino, t.fechaPago)
  ]
);
