-- ============================================================
-- CONFIX - Modulo WhatsApp + Bot Gemini
-- Ejecutar una sola vez en Supabase > SQL Editor.
-- Es idempotente: se puede volver a ejecutar sin romper nada.
-- ============================================================

-- Historial de conversaciones (memoria del bot y vista Chats)
create table if not exists public.conversaciones_wa (
  telefono text primary key,
  historial jsonb not null default '[]'::jsonb,
  ultima_interaccion timestamptz not null default now(),
  seguimiento_pendiente boolean not null default false,
  bot_pausado boolean not null default false,
  bot_pausado_at timestamptz,
  created_at timestamptz not null default now()
);

-- Pausa del bot por chat tras respuesta manual desde el módulo WhatsApp.
alter table public.conversaciones_wa add column if not exists bot_pausado boolean not null default false;
alter table public.conversaciones_wa add column if not exists bot_pausado_at timestamptz;

create index if not exists conversaciones_wa_ultima_idx
  on public.conversaciones_wa (ultima_interaccion desc);

-- Configuracion del bot (una sola fila, id = 1)
create table if not exists public.whatsapp_config (
  id integer primary key default 1,
  bot_activo boolean not null default false,
  instrucciones text,
  margen_reparacion numeric not null default 150,
  updated_at timestamptz not null default now()
);

insert into public.whatsapp_config (id, bot_activo, margen_reparacion)
values (1, false, 150)
on conflict (id) do nothing;

-- Lista de precios de repuestos / reparaciones
create table if not exists public.whatsapp_price_items (
  id bigserial primary key,
  repuesto text not null,
  marca text,
  modelo text,
  categoria text,
  precio_costo numeric not null default 0,
  precio_final numeric,
  busqueda text,
  archivo_origen text,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- Columna para busquedas sin acentos ni mayusculas (instalaciones previas).
alter table public.whatsapp_price_items add column if not exists busqueda text;

create index if not exists whatsapp_price_items_activo_idx
  on public.whatsapp_price_items (activo, repuesto);

create index if not exists whatsapp_price_items_repuesto_idx
  on public.whatsapp_price_items (repuesto);

-- Log de mensajes (deduplicacion y auditoria)
create table if not exists public.whatsapp_mensajes_log (
  id bigserial primary key,
  message_id text unique,
  chat_id text,
  telefono text,
  direccion text not null default 'entrante',
  texto text,
  es_bot boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists whatsapp_mensajes_log_chat_idx
  on public.whatsapp_mensajes_log (chat_id, created_at desc);

create index if not exists whatsapp_mensajes_log_telefono_idx
  on public.whatsapp_mensajes_log (telefono, created_at desc);

-- La app usa la anon key y autenticacion propia: sin RLS en estas tablas.
alter table public.conversaciones_wa         disable row level security;
alter table public.whatsapp_config           disable row level security;
alter table public.whatsapp_price_items      disable row level security;
alter table public.whatsapp_mensajes_log     disable row level security;

-- Verificacion rapida
select
  (select count(*) from public.conversaciones_wa) as conversaciones,
  (select count(*) from public.whatsapp_config) as configuraciones,
  (select count(*) from public.whatsapp_price_items where activo) as precios_activos,
  (select count(*) from public.whatsapp_mensajes_log) as mensajes_log;
