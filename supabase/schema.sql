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
