-- ============================================================================
-- MIBI® ERP MAYORISTA — ESQUEMA SUPABASE POSTGRESQL (MODO BÚNKER)
-- 100% Idempotente: ejecutar completo en Supabase SQL Editor
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. USUARIOS INTERNOS (SIN REGISTRO PÚBLICO)
CREATE TABLE IF NOT EXISTS public.usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  username TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('ADMIN', 'VENTAS', 'DEPOSITO', 'VENTAS_DEPOSITO')),
  password_hash TEXT NOT NULL,
  activo BOOLEAN NOT NULL DEFAULT true,
  token_version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Actualización idempotente de restricción de roles en bases ya existentes
DO $$
DECLARE
  cname TEXT;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'usuarios'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%rol%'
  LOOP
    EXECUTE format('ALTER TABLE public.usuarios DROP CONSTRAINT IF EXISTS %I', cname);
  END LOOP;
  ALTER TABLE public.usuarios
    ADD CONSTRAINT usuarios_rol_check CHECK (rol IN ('ADMIN', 'VENTAS', 'DEPOSITO', 'VENTAS_DEPOSITO'));
END $$;

-- 2. SECUENCIA ATÓMICA DE NÚMERO DE PEDIDO
CREATE SEQUENCE IF NOT EXISTS public.pedidos_numero_seq START 1;

-- 3. TABLA PRINCIPAL DE PEDIDOS
CREATE TABLE IF NOT EXISTS public.pedidos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_pedido TEXT UNIQUE NOT NULL,
  cliente TEXT NOT NULL,
  vendedor TEXT NOT NULL DEFAULT 'Administración',
  whatsapp TEXT NOT NULL DEFAULT '',
  fecha_pedido DATE NOT NULL,
  despacho_previsto DATE,
  fecha_despacho DATE,
  fecha_entrega DATE,
  descuento_porc NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (descuento_porc >= 0 AND descuento_porc <= 100),
  subtotal_neto NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (subtotal_neto >= 0),
  monto_descuento NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_descuento >= 0),
  base_imponible NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (base_imponible >= 0),
  iva_21 NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (iva_21 >= 0),
  total_facturado NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (total_facturado >= 0),
  total_facturado_override NUMERIC(14,2) NULL CHECK (total_facturado_override IS NULL OR total_facturado_override >= 0),
  medio_pago TEXT NOT NULL DEFAULT 'Sin pagar' CHECK (medio_pago IN ('Transferencia / Efectivo', 'Cheque', 'Sin pagar')),
  monto_abonado NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_abonado >= 0 AND monto_abonado <= total_facturado),
  monto_abonado_directo NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_abonado_directo >= 0),
  monto_cheque NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (monto_cheque >= 0 AND monto_abonado + monto_cheque <= total_facturado),
  cheque_acreditado BOOLEAN NOT NULL DEFAULT false,
  fecha_recepcion_cheque DATE,
  fecha_acreditacion_cheque DATE,
  detalle_cheque TEXT NOT NULL DEFAULT '',
  saldo_pendiente NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (saldo_pendiente >= 0),
  deuda_sin_respaldo NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (deuda_sin_respaldo >= 0),
  estado_pago TEXT NOT NULL DEFAULT 'Falta pago' CHECK (estado_pago IN ('Pagado', 'Pendiente', 'Falta pago')),
  estado_armado TEXT NOT NULL DEFAULT 'Por armar' CHECK (estado_armado IN ('Por armar', 'En armado', 'Listo', 'Falta talle o color')),
  estado_envio TEXT NOT NULL DEFAULT 'Pendiente' CHECK (estado_envio IN ('Pendiente', 'Despachado', 'Entregado')),
  transporte TEXT NOT NULL DEFAULT '',
  nro_seguimiento TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  detalle_manual_importado TEXT,
  created_by UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  incidencia_deposito TEXT NOT NULL DEFAULT '',
  incidencia_at TIMESTAMPTZ NULL,
  incidencia_por TEXT NOT NULL DEFAULT '',
  version INT NOT NULL DEFAULT 1,
  deleted_at TIMESTAMPTZ NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS created_by UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL;
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS incidencia_deposito TEXT NOT NULL DEFAULT '';
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS incidencia_at TIMESTAMPTZ NULL;
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS incidencia_por TEXT NOT NULL DEFAULT '';
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS monto_abonado_directo NUMERIC(14,2) NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_monto_abonado_directo_check'
  ) THEN
    ALTER TABLE public.pedidos
      ADD CONSTRAINT pedidos_monto_abonado_directo_check
      CHECK (monto_abonado_directo >= 0);
  END IF;
END $$;

-- 3B. CHEQUES INDIVIDUALES POR PEDIDO (SOPORTE MÚLTIPLES CHEQUES + ECHEQ)
CREATE TABLE IF NOT EXISTS public.pedido_cheques (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  tipo TEXT NOT NULL DEFAULT 'FISICO' CHECK (tipo IN ('FISICO', 'ECHEQ')),
  numero_cheque TEXT NOT NULL DEFAULT '',
  banco TEXT NOT NULL DEFAULT '',
  emisor TEXT NOT NULL DEFAULT '',
  fecha_recepcion DATE NOT NULL,
  fecha_acreditacion DATE NOT NULL,
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'ACREDITADO', 'RECHAZADO')),
  acreditado_at TIMESTAMPTZ NULL,
  motivo_rechazo TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Migración idempotente de datos históricos existentes (ej. #0008 y #0018)
UPDATE public.pedidos p
SET monto_abonado_directo = p.monto_abonado
WHERE p.monto_abonado_directo = 0
  AND p.monto_abonado > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.pedido_cheques pc WHERE pc.pedido_id = p.id
  );

INSERT INTO public.pedido_cheques (
  pedido_id,
  monto,
  tipo,
  numero_cheque,
  banco,
  emisor,
  fecha_recepcion,
  fecha_acreditacion,
  estado,
  acreditado_at,
  motivo_rechazo,
  observaciones
)
SELECT
  p.id,
  p.monto_cheque,
  'FISICO',
  '',
  '',
  '',
  COALESCE(p.fecha_recepcion_cheque, p.fecha_pedido),
  COALESCE(p.fecha_acreditacion_cheque, (p.fecha_pedido + INTERVAL '30 days')::date),
  CASE WHEN p.cheque_acreditado THEN 'ACREDITADO' ELSE 'PENDIENTE' END,
  CASE WHEN p.cheque_acreditado THEN p.updated_at ELSE NULL END,
  '',
  COALESCE(p.detalle_cheque, '')
FROM public.pedidos p
WHERE p.monto_cheque > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.pedido_cheques pc WHERE pc.pedido_id = p.id
  );

-- 4. LÍNEAS DESGLOSADAS DE PEDIDO
CREATE TABLE IF NOT EXISTS public.pedido_lineas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  id_linea TEXT NOT NULL,
  id_grupo TEXT NOT NULL,
  orden INTEGER NOT NULL DEFAULT 0,
  nombre_producto TEXT NOT NULL,
  rubro TEXT NOT NULL,
  precio_unitario_neto NUMERIC(14,2) NOT NULL CHECK (precio_unitario_neto >= 0),
  cantidad_total INT NOT NULL CHECK (cantidad_total > 0),
  nota_cliente TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL CHECK (estado IN ('OK', 'REQUIERE_REVISION')),
  requiere_revision BOOLEAN NOT NULL DEFAULT false,
  motivo_revision TEXT,
  desglose_json JSONB NOT NULL DEFAULT '[]'::jsonb
);

ALTER TABLE public.pedido_lineas
  ADD COLUMN IF NOT EXISTS orden INTEGER NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_pedido_lineas_pedido_orden
  ON public.pedido_lineas (pedido_id, orden);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pedido_lineas_desglose_json_is_array'
  ) THEN
    ALTER TABLE public.pedido_lineas
      ADD CONSTRAINT pedido_lineas_desglose_json_is_array
      CHECK (jsonb_typeof(desglose_json) = 'array');
  END IF;
END $$;

-- 5. HISTORIAL DE AUDITORÍA (APPEND-ONLY)
CREATE TABLE IF NOT EXISTS public.pedido_historial (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  usuario_id UUID,
  usuario_nombre TEXT NOT NULL,
  rol TEXT NOT NULL,
  accion TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5B. CATÁLOGO EXTENSIBLE (PRODUCTOS FUERA DE PLANILLA)
CREATE TABLE IF NOT EXISTS public.productos_custom (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  id_grupo TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  rubro TEXT NOT NULL,
  precio_neto NUMERIC(14,2) NOT NULL CHECK (precio_neto >= 0),
  variantes_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  activo BOOLEAN NOT NULL DEFAULT true,
  created_by UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5C. DERIVACIÓN Y LIBERACIÓN DE PEDIDOS POR CUENTA (N:M)
CREATE TABLE IF NOT EXISTS public.pedido_asignaciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  usuario_id UUID NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  enviado_por UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  enviado_por_nombre TEXT NOT NULL DEFAULT 'Administración',
  nota_envio TEXT NOT NULL DEFAULT '',
  prioridad TEXT NOT NULL DEFAULT 'NORMAL' CHECK (prioridad IN ('NORMAL', 'URGENTE')),
  visto_at TIMESTAMPTZ NULL,
  requiere_relectura BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pedido_id, usuario_id)
);

-- 6. FUNCIÓN DE SINCRONIZACIÓN DE SECUENCIA TRAS IMPORTACIONES
CREATE OR REPLACE FUNCTION public.sync_pedidos_numero_seq()
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  max_num BIGINT;
BEGIN
  SELECT COALESCE(MAX(NULLIF(regexp_replace(numero_pedido, '\D', '', 'g'), '')::BIGINT), 0)
    INTO max_num
    FROM public.pedidos;
  IF max_num < 1 THEN
    PERFORM setval('public.pedidos_numero_seq', 1, false);
    RETURN 0;
  ELSE
    PERFORM setval('public.pedidos_numero_seq', max_num, true);
    RETURN max_num;
  END IF;
END;
$$;

-- 7. ÍNDICES DE RENDIMIENTO
CREATE INDEX IF NOT EXISTS idx_pedidos_deleted_created ON public.pedidos (deleted_at, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado_pago ON public.pedidos (estado_pago);
CREATE INDEX IF NOT EXISTS idx_pedidos_estado_armado ON public.pedidos (estado_armado);
CREATE INDEX IF NOT EXISTS idx_pedidos_fecha_cheque ON public.pedidos (fecha_acreditacion_cheque);
CREATE INDEX IF NOT EXISTS idx_pedidos_numero ON public.pedidos (numero_pedido);
CREATE INDEX IF NOT EXISTS idx_pedido_lineas_pedido_id ON public.pedido_lineas (pedido_id);
CREATE INDEX IF NOT EXISTS idx_pedido_historial_pedido_id ON public.pedido_historial (pedido_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_created_by ON public.pedidos (created_by);
CREATE INDEX IF NOT EXISTS idx_productos_custom_activo ON public.productos_custom (activo, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedido_asignaciones_usuario_id ON public.pedido_asignaciones (usuario_id);
CREATE INDEX IF NOT EXISTS idx_pedido_asignaciones_pedido_id ON public.pedido_asignaciones (pedido_id);
CREATE INDEX IF NOT EXISTS idx_pedido_cheques_pedido_id ON public.pedido_cheques (pedido_id);
CREATE INDEX IF NOT EXISTS idx_pedido_cheques_estado_fecha ON public.pedido_cheques (estado, fecha_acreditacion);

-- 8. LOCKDOWN TOTAL DE LA API PÚBLICA DE SUPABASE (MODO BÚNKER)
ALTER TABLE public.usuarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.usuarios FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_lineas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_historial FORCE ROW LEVEL SECURITY;
ALTER TABLE public.productos_custom ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos_custom FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_asignaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_asignaciones FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_cheques FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.pedido_cheques FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 9. TIENDA MAYORISTA B2B (CATÁLOGO NORMALIZADO, STOCK ATÓMICO, CLIENTES, PAGOS)
-- 100% Aditivo e idempotente — cero alteración sobre tablas ERP existentes
-- ============================================================================

-- 9A. CLIENTES MAYORISTAS (ALTA EXCLUSIVA POR LINK PRIVADO DE INVITACIÓN)
CREATE TABLE IF NOT EXISTS public.clientes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  razon_social TEXT NOT NULL,
  nombre_fantasia TEXT NOT NULL,
  cuit TEXT UNIQUE NOT NULL,
  condicion_iva TEXT NOT NULL DEFAULT 'RI' CHECK (condicion_iva IN ('RI', 'MONOTRIBUTO', 'EXENTO', 'CF')),
  email TEXT UNIQUE NOT NULL,
  whatsapp TEXT NOT NULL,
  domicilio_fiscal TEXT NOT NULL DEFAULT '',
  domicilio_entrega TEXT NOT NULL DEFAULT '',
  localidad TEXT NOT NULL DEFAULT '',
  provincia TEXT NOT NULL DEFAULT '',
  transporte_habitual TEXT NOT NULL DEFAULT '',
  vendedor_asignado TEXT NOT NULL DEFAULT 'Administración',
  descuento_porc NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (descuento_porc >= 0 AND descuento_porc <= 100),
  permite_cuenta_corriente BOOLEAN NOT NULL DEFAULT false,
  estado_cuenta TEXT NOT NULL DEFAULT 'APROBADO' CHECK (estado_cuenta IN ('PENDIENTE', 'APROBADO', 'SUSPENDIDO')),
  registrado_con_token TEXT NOT NULL DEFAULT '',
  password_hash TEXT NOT NULL,
  token_version INT NOT NULL DEFAULT 1,
  notas_internas TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9B. CONFIGURACIÓN SINGLETON DE LA TIENDA MAYORISTA
CREATE TABLE IF NOT EXISTS public.tienda_config (
  id INT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  modo_acceso TEXT NOT NULL DEFAULT 'CERRADO_LINK_PRIVADO' CHECK (modo_acceso IN ('CERRADO_LINK_PRIVADO', 'CATALOGO_SIN_PRECIOS')),
  token_invitacion_mayorista TEXT NOT NULL DEFAULT '6978ce8e-8e86-422f-a2d3-840d290c2115',
  invitacion_activa BOOLEAN NOT NULL DEFAULT true,
  auto_aprobar_por_invitacion BOOLEAN NOT NULL DEFAULT true,
  compra_minima_monto_neto NUMERIC(14,2) NOT NULL DEFAULT 300000 CHECK (compra_minima_monto_neto >= 0),
  compra_minima_unidades INT NOT NULL DEFAULT 12 CHECK (compra_minima_unidades >= 0),
  tope_qr_tramo NUMERIC(14,2) NOT NULL DEFAULT 2500000 CHECK (tope_qr_tramo >= 1000),
  minutos_reserva_stock INT NOT NULL DEFAULT 20 CHECK (minutos_reserva_stock BETWEEN 5 AND 120),
  barra_anuncios_json JSONB NOT NULL DEFAULT '["Portal Mayorista Exclusivo MIBI","Envíos a todo el país desde Belgrano, CABA","Pago inmediato con QR / MODO y Tarjetas"]'::jsonb CHECK (jsonb_typeof(barra_anuncios_json) = 'array'),
  whatsapp_comercial TEXT NOT NULL DEFAULT '541156069384',
  email_comercial TEXT NOT NULL DEFAULT 'contacto@mibi.com.ar',
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO public.tienda_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

-- 9C. CATÁLOGO UNIFICADO NORMALIZADO (FUENTE ÚNICA DE VERDAD ERP + TIENDA)
CREATE TABLE IF NOT EXISTS public.catalogo_productos (
  id_grupo TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  nombre TEXT NOT NULL,
  rubro TEXT NOT NULL,
  descripcion TEXT NOT NULL DEFAULT '',
  guia_talles TEXT NOT NULL DEFAULT '',
  precio_neto NUMERIC(14,2) NOT NULL CHECK (precio_neto >= 0),
  precio_lista_anterior NUMERIC(14,2) NULL CHECK (precio_lista_anterior IS NULL OR precio_lista_anterior > precio_neto),
  imagenes_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(imagenes_json) = 'array'),
  publicado_tienda BOOLEAN NOT NULL DEFAULT true,
  destacado BOOLEAN NOT NULL DEFAULT false,
  novedad BOOLEAN NOT NULL DEFAULT false,
  orden_visual INT NOT NULL DEFAULT 0,
  minimo_por_articulo INT NOT NULL DEFAULT 1 CHECK (minimo_por_articulo >= 1),
  activo BOOLEAN NOT NULL DEFAULT true,
  origen_catalogo TEXT NOT NULL DEFAULT 'OFICIAL' CHECK (origen_catalogo IN ('OFICIAL', 'CUSTOM')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.catalogo_variantes (
  codigo TEXT PRIMARY KEY,
  producto_id_grupo TEXT NOT NULL REFERENCES public.catalogo_productos(id_grupo) ON DELETE CASCADE,
  etiqueta TEXT NOT NULL,
  aliases_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(aliases_json) = 'array'),
  stock_actual INT NOT NULL DEFAULT 0 CHECK (stock_actual >= 0),
  stock_reservado INT NOT NULL DEFAULT 0 CHECK (stock_reservado >= 0),
  activo BOOLEAN NOT NULL DEFAULT true,
  orden INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT catalogo_variantes_stock_coherente CHECK (stock_reservado <= stock_actual)
);

-- 9D. EXTENSIONES ADITIVAS SOBRE PEDIDOS PARA TIENDA WEB E IDEMPOTENCIA
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS cliente_id UUID NULL REFERENCES public.clientes(id) ON DELETE SET NULL;
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS origen TEXT NOT NULL DEFAULT 'ERP';
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS checkout_idempotency_key TEXT NULL;
ALTER TABLE public.pedidos ADD COLUMN IF NOT EXISTS checkout_payload_hash TEXT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_origen_check'
  ) THEN
    ALTER TABLE public.pedidos
      ADD CONSTRAINT pedidos_origen_check
      CHECK (origen IN ('ERP', 'TIENDA_WEB', 'IMPORTACION'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pedidos_checkout_idempotency_key_key'
  ) THEN
    ALTER TABLE public.pedidos
      ADD CONSTRAINT pedidos_checkout_idempotency_key_key UNIQUE (checkout_idempotency_key);
  END IF;
END $$;

-- 9E. LEDGER IDEMPOTENTE DE RESERVAS DE STOCK Y PAGOS ONLINE MULTI-TRAMO
CREATE TABLE IF NOT EXISTS public.stock_reservas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  codigo TEXT NOT NULL REFERENCES public.catalogo_variantes(codigo) ON DELETE RESTRICT,
  cantidad INT NOT NULL CHECK (cantidad > 0),
  estado TEXT NOT NULL DEFAULT 'ACTIVA' CHECK (estado IN ('ACTIVA', 'CONFIRMADA', 'LIBERADA')),
  expira_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (pedido_id, codigo)
);

CREATE TABLE IF NOT EXISTS public.pagos_online (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  proveedor TEXT NOT NULL CHECK (proveedor IN ('NAVE', 'PAYWAY_MODO', 'MOBBEX', 'SIMULADOR', 'CUENTA_CORRIENTE')),
  metodo TEXT NOT NULL CHECK (metodo IN ('QR_MODO', 'TARJETA', 'CUENTA_CORRIENTE')),
  tramo_numero INT NOT NULL DEFAULT 1 CHECK (tramo_numero >= 1),
  tramos_totales INT NOT NULL DEFAULT 1 CHECK (tramos_totales >= tramo_numero),
  external_payment_id TEXT UNIQUE,
  qr_data TEXT NOT NULL DEFAULT '',
  deep_link TEXT NOT NULL DEFAULT '',
  checkout_url TEXT NOT NULL DEFAULT '',
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  estado TEXT NOT NULL DEFAULT 'PENDIENTE' CHECK (estado IN ('PENDIENTE', 'APROBADO', 'RECHAZADO', 'EXPIRADO')),
  expira_at TIMESTAMPTZ NULL,
  acreditado_at TIMESTAMPTZ NULL,
  payload_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 9F. ÍNDICES DE TIENDA MAYORISTA
CREATE INDEX IF NOT EXISTS idx_pedidos_cliente_id ON public.pedidos (cliente_id);
CREATE INDEX IF NOT EXISTS idx_pedidos_origen ON public.pedidos (origen);
CREATE INDEX IF NOT EXISTS idx_catalogo_variantes_grupo ON public.catalogo_variantes (producto_id_grupo);
CREATE INDEX IF NOT EXISTS idx_stock_reservas_estado_expira ON public.stock_reservas (estado, expira_at);
CREATE INDEX IF NOT EXISTS idx_pagos_online_pedido_tramo ON public.pagos_online (pedido_id, tramo_numero);
CREATE INDEX IF NOT EXISTS idx_pagos_online_estado_expira ON public.pagos_online (estado, expira_at);
CREATE INDEX IF NOT EXISTS idx_clientes_cuit ON public.clientes (cuit);
CREATE INDEX IF NOT EXISTS idx_clientes_email ON public.clientes (email);

-- 9G. LOCKDOWN RLS MODO BÚNKER EN TODAS LAS TABLAS NUEVAS
ALTER TABLE public.clientes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.clientes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.tienda_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tienda_config FORCE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_productos FORCE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_variantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.catalogo_variantes FORCE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reservas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.stock_reservas FORCE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_online ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_online FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.clientes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.tienda_config FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.catalogo_productos FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.catalogo_variantes FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.stock_reservas FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.pagos_online FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 10. AUTOMATIZACIÓN CHEQUES FÍSICOS / ECHEQS (OPCIÓN A + OBJECT STORAGE PRIVADO)
-- 100% Idempotente y aditivo — CERO Blobs/Base64 en PostgreSQL
-- ============================================================================

-- 10A. Habilitación Opción A en clientes y reglas globales en tienda_config
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS permite_cheques BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE public.clientes
  ADD COLUMN IF NOT EXISTS plazo_max_cheques_dias INT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'clientes_plazo_max_cheques_dias_check'
  ) THEN
    ALTER TABLE public.clientes
      ADD CONSTRAINT clientes_plazo_max_cheques_dias_check
      CHECK (plazo_max_cheques_dias IS NULL OR (plazo_max_cheques_dias >= 1 AND plazo_max_cheques_dias <= 180));
  END IF;
END $$;

ALTER TABLE public.tienda_config
  ADD COLUMN IF NOT EXISTS cheques_plazo_max_dias INT NOT NULL DEFAULT 90;
ALTER TABLE public.tienda_config
  ADD COLUMN IF NOT EXISTS cheques_cantidad_max INT NOT NULL DEFAULT 6;
ALTER TABLE public.tienda_config
  ADD COLUMN IF NOT EXISTS cheques_cuit_destinatario TEXT NOT NULL DEFAULT '27-31098659-9';
ALTER TABLE public.tienda_config
  ADD COLUMN IF NOT EXISTS cheques_razon_destinatario TEXT NOT NULL DEFAULT 'MIBI';
ALTER TABLE public.tienda_config
  ADD COLUMN IF NOT EXISTS cheques_horas_alerta_demora INT NOT NULL DEFAULT 48;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tienda_config_cheques_plazo_max_dias_check'
  ) THEN
    ALTER TABLE public.tienda_config
      ADD CONSTRAINT tienda_config_cheques_plazo_max_dias_check CHECK (cheques_plazo_max_dias BETWEEN 1 AND 180);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tienda_config_cheques_cantidad_max_check'
  ) THEN
    ALTER TABLE public.tienda_config
      ADD CONSTRAINT tienda_config_cheques_cantidad_max_check CHECK (cheques_cantidad_max BETWEEN 1 AND 12);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'tienda_config_cheques_horas_alerta_demora_check'
  ) THEN
    ALTER TABLE public.tienda_config
      ADD CONSTRAINT tienda_config_cheques_horas_alerta_demora_check CHECK (cheques_horas_alerta_demora BETWEEN 12 AND 240);
  END IF;
END $$;

-- 10B. Evolución de pedido_cheques (estado POR_RECIBIR + trazabilidad origen Web)
DO $$
DECLARE
  cname TEXT;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'pedido_cheques'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) LIKE '%estado%'
  LOOP
    EXECUTE format('ALTER TABLE public.pedido_cheques DROP CONSTRAINT IF EXISTS %I', cname);
  END LOOP;
  ALTER TABLE public.pedido_cheques
    ADD CONSTRAINT pedido_cheques_estado_check
    CHECK (estado IN ('POR_RECIBIR', 'PENDIENTE', 'ACREDITADO', 'RECHAZADO'));
END $$;

ALTER TABLE public.pedido_cheques
  ADD COLUMN IF NOT EXISTS origen_carga TEXT NOT NULL DEFAULT 'ERP';
ALTER TABLE public.pedido_cheques
  ADD COLUMN IF NOT EXISTS recibido_at TIMESTAMPTZ NULL;
ALTER TABLE public.pedido_cheques
  ADD COLUMN IF NOT EXISTS recibido_por TEXT NOT NULL DEFAULT '';
ALTER TABLE public.pedido_cheques
  ADD COLUMN IF NOT EXISTS tiene_comprobante BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'pedido_cheques_origen_carga_check'
  ) THEN
    ALTER TABLE public.pedido_cheques
      ADD CONSTRAINT pedido_cheques_origen_carga_check CHECK (origen_carga IN ('ERP', 'TIENDA_CLIENTE'));
  END IF;
END $$;

-- 10C. Evolución de pagos_online para auditoría CHEQUE_ECHEQ
DO $$
DECLARE
  cname TEXT;
BEGIN
  FOR cname IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
    WHERE nsp.nspname = 'public'
      AND rel.relname = 'pagos_online'
      AND con.contype = 'c'
      AND (pg_get_constraintdef(con.oid) LIKE '%metodo%' OR pg_get_constraintdef(con.oid) LIKE '%proveedor%')
  LOOP
    EXECUTE format('ALTER TABLE public.pagos_online DROP CONSTRAINT IF EXISTS %I', cname);
  END LOOP;
  ALTER TABLE public.pagos_online
    ADD CONSTRAINT pagos_online_proveedor_check
    CHECK (proveedor IN ('NAVE', 'PAYWAY_MODO', 'MOBBEX', 'SIMULADOR', 'CUENTA_CORRIENTE', 'CHEQUE_ECHEQ'));
  ALTER TABLE public.pagos_online
    ADD CONSTRAINT pagos_online_metodo_check
    CHECK (metodo IN ('QR_MODO', 'TARJETA', 'CUENTA_CORRIENTE', 'CHEQUE_ECHEQ'));
END $$;

-- 10D. Diferenciación de tipo_reserva en stock_reservas (protección ante liberación 20 min)
ALTER TABLE public.stock_reservas
  ADD COLUMN IF NOT EXISTS tipo_reserva TEXT NOT NULL DEFAULT 'PAGO_ONLINE';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'stock_reservas_tipo_reserva_check'
  ) THEN
    ALTER TABLE public.stock_reservas
      ADD CONSTRAINT stock_reservas_tipo_reserva_check
      CHECK (tipo_reserva IN ('PAGO_ONLINE', 'CHEQUE_POR_RECIBIR', 'CONFIRMADA_DIRECTA'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS idx_stock_reservas_tipo_estado_expira
  ON public.stock_reservas (tipo_reserva, estado, expira_at);

-- 10E. Nueva tabla de metadatos para comprobantes en Object Storage privado (CERO Base64)
CREATE TABLE IF NOT EXISTS public.pedido_cheque_comprobantes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cheque_id UUID UNIQUE NOT NULL REFERENCES public.pedido_cheques(id) ON DELETE CASCADE,
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  storage_provider TEXT NOT NULL CHECK (storage_provider IN ('R2', 'SUPABASE_STORAGE', 'LOCAL')),
  storage_key TEXT UNIQUE NOT NULL,
  nombre_archivo TEXT NOT NULL,
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/webp', 'image/jpeg', 'image/png', 'application/pdf')),
  tamano_bytes INT NOT NULL CHECK (tamano_bytes > 0 AND tamano_bytes <= 2500000),
  sha256 TEXT NOT NULL,
  subido_por TEXT NOT NULL DEFAULT 'CLIENTE',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pedido_cheque_comprobantes_pedido
  ON public.pedido_cheque_comprobantes (pedido_id);

ALTER TABLE public.pedido_cheque_comprobantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_cheque_comprobantes FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pedido_cheque_comprobantes FROM PUBLIC, anon, authenticated;

-- 10F. Bucket privado en Supabase Storage (public = false)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'comprobantes-cheques',
  'comprobantes-cheques',
  false,
  2621440,
  ARRAY['image/webp', 'image/jpeg', 'image/png', 'application/pdf']
)
ON CONFLICT (id) DO NOTHING;

-- ============================================================================
-- 11. MÓDULO LOGÍSTICO INTEGRAL: GUÍA PARA EXPRESOS MIBI
-- 100% Idempotente y aditivo — CERO alteración sobre tablas existentes
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.guias_expreso_numero_seq START WITH 1 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS public.guias_expreso (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  numero_guia TEXT UNIQUE NOT NULL,
  client_request_id UUID UNIQUE NULL,
  pedido_id UUID NULL REFERENCES public.pedidos(id) ON DELETE SET NULL,
  numero_pedido_ref TEXT NOT NULL DEFAULT '',
  cliente_id UUID NULL REFERENCES public.clientes(id) ON DELETE SET NULL,
  cliente_nombre_norm TEXT NOT NULL DEFAULT '',
  fecha_emision DATE NOT NULL,
  procedencia TEXT NOT NULL DEFAULT 'Villa Bosch, Buenos Aires',
  destino TEXT NOT NULL DEFAULT '',
  consignatario TEXT NOT NULL DEFAULT '',
  expreso TEXT NOT NULL DEFAULT '',
  documentacion_acompania TEXT NOT NULL DEFAULT '',
  items_json JSONB NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(items_json) = 'array'),
  total_bultos INT NOT NULL DEFAULT 0 CHECK (total_bultos >= 0),
  total_kilos NUMERIC(10,2) NOT NULL DEFAULT 0 CHECK (total_kilos >= 0),
  total_importe NUMERIC(14,2) NULL CHECK (total_importe IS NULL OR total_importe >= 0),
  valor_declarado NUMERIC(14,2) NULL CHECK (valor_declarado IS NULL OR valor_declarado >= 0),
  importe_seguro NUMERIC(14,2) NULL CHECK (importe_seguro IS NULL OR importe_seguro >= 0),
  fecha_recepcion DATE NULL,
  observaciones_generales TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'EMITIDA' CHECK (estado IN ('EMITIDA', 'ANULADA')),
  motivo_anulacion TEXT NOT NULL DEFAULT '',
  creado_por_id UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_por_nombre TEXT NOT NULL DEFAULT '',
  version INT NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guias_expreso_pedido_id
  ON public.guias_expreso (pedido_id);
CREATE INDEX IF NOT EXISTS idx_guias_expreso_cliente_norm
  ON public.guias_expreso (cliente_nombre_norm, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guias_expreso_fecha_emision
  ON public.guias_expreso (fecha_emision DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_guias_expreso_estado
  ON public.guias_expreso (estado);

CREATE OR REPLACE FUNCTION public.sync_guias_expreso_numero_seq()
RETURNS BIGINT
LANGUAGE plpgsql
AS $$
DECLARE
  max_num BIGINT;
BEGIN
  SELECT COALESCE(MAX(NULLIF(regexp_replace(numero_guia, '\D', '', 'g'), '')::BIGINT), 0)
    INTO max_num
    FROM public.guias_expreso;
  IF max_num < 1 THEN
    PERFORM setval('public.guias_expreso_numero_seq', 1, false);
    RETURN 0;
  ELSE
    PERFORM setval('public.guias_expreso_numero_seq', max_num, true);
    RETURN max_num;
  END IF;
END;
$$;

ALTER TABLE public.guias_expreso ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.guias_expreso FORCE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.guias_expreso FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SEQUENCE public.guias_expreso_numero_seq FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.sync_guias_expreso_numero_seq() FROM PUBLIC, anon, authenticated;

-- ============================================================================
-- 10. LIBRO MAYOR UNIFICADO DE COBRANZAS (public.pedido_pagos)
-- 100% Aditivo e idempotente con backfill exacto al centavo desde pedidos previos
-- ============================================================================
CREATE TABLE IF NOT EXISTS public.pedido_pagos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id UUID NOT NULL REFERENCES public.pedidos(id) ON DELETE CASCADE,
  client_request_id UUID UNIQUE NULL,
  fecha_pago DATE NOT NULL,
  monto NUMERIC(14,2) NOT NULL CHECK (monto > 0),
  medio TEXT NOT NULL DEFAULT 'TRANSFERENCIA'
    CHECK (medio IN ('TRANSFERENCIA', 'EFECTIVO', 'QR_MODO', 'TARJETA', 'RETENCION_NC')),
  cuenta_destino TEXT NOT NULL DEFAULT 'Santander'
    CHECK (cuenta_destino IN ('Santander', 'Supervielle', 'Caja Belgrano', 'Otra')),
  referencia TEXT NOT NULL DEFAULT '',
  observaciones TEXT NOT NULL DEFAULT '',
  estado TEXT NOT NULL DEFAULT 'ACREDITADO'
    CHECK (estado IN ('ACREDITADO', 'ANULADO')),
  motivo_anulacion TEXT NOT NULL DEFAULT '',
  anulado_at TIMESTAMPTZ NULL,
  anulado_por TEXT NOT NULL DEFAULT '',
  origen_carga TEXT NOT NULL DEFAULT 'ERP'
    CHECK (origen_carga IN ('ERP', 'TIENDA_WEB', 'MIGRACION')),
  pago_online_id UUID UNIQUE NULL REFERENCES public.pagos_online(id) ON DELETE SET NULL,
  comprobante_storage_provider TEXT NULL
    CHECK (comprobante_storage_provider IS NULL OR comprobante_storage_provider IN ('R2', 'SUPABASE_STORAGE', 'LOCAL')),
  comprobante_storage_key TEXT UNIQUE NULL,
  comprobante_nombre_archivo TEXT NOT NULL DEFAULT '',
  comprobante_mime_type TEXT NULL
    CHECK (comprobante_mime_type IS NULL OR comprobante_mime_type IN ('image/webp', 'image/jpeg', 'image/png', 'application/pdf')),
  comprobante_tamano_bytes INT NULL
    CHECK (comprobante_tamano_bytes IS NULL OR (comprobante_tamano_bytes > 0 AND comprobante_tamano_bytes <= 2500000)),
  comprobante_sha256 TEXT NOT NULL DEFAULT '',
  creado_por_id UUID NULL REFERENCES public.usuarios(id) ON DELETE SET NULL,
  creado_por_nombre TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pedido_pagos_pedido_id
  ON public.pedido_pagos (pedido_id, fecha_pago DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedido_pagos_estado_cuenta
  ON public.pedido_pagos (estado, cuenta_destino, fecha_pago DESC);

ALTER TABLE public.pedido_pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_pagos FORCE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.pedido_pagos FROM PUBLIC, anon, authenticated;

INSERT INTO public.pedido_pagos (
  pedido_id,
  fecha_pago,
  monto,
  medio,
  cuenta_destino,
  referencia,
  observaciones,
  estado,
  origen_carga,
  creado_por_nombre
)
SELECT
  p.id,
  p.fecha_pedido,
  p.monto_abonado_directo,
  'TRANSFERENCIA',
  'Santander',
  'Saldo migrado',
  'Registro inicial migrado automáticamente desde cobro previo',
  'ACREDITADO',
  'MIGRACION',
  'Sistema (Migración Libro Mayor)'
FROM public.pedidos p
WHERE p.monto_abonado_directo > 0
  AND NOT EXISTS (
    SELECT 1 FROM public.pedido_pagos pp WHERE pp.pedido_id = p.id
  );
