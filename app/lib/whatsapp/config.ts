import { supabase } from '../../supabase';

// Configuracion del bot de WhatsApp (una sola fila, id = 1).

export interface WhatsAppConfig {
  id: number;
  bot_activo: boolean;
  instrucciones: string;
  margen_reparacion: number;
  updated_at: string | null;
}

export const MARGEN_POR_DEFECTO = 150;

export const CONFIG_POR_DEFECTO: WhatsAppConfig = {
  id: 1,
  bot_activo: false,
  instrucciones: '',
  margen_reparacion: MARGEN_POR_DEFECTO,
  updated_at: null,
};

function normalizar(fila: any): WhatsAppConfig {
  const margen = Number(fila?.margen_reparacion);
  return {
    id: 1,
    bot_activo: Boolean(fila?.bot_activo),
    instrucciones: typeof fila?.instrucciones === 'string' ? fila.instrucciones : '',
    margen_reparacion: Number.isFinite(margen) && margen >= 0 ? margen : MARGEN_POR_DEFECTO,
    updated_at: fila?.updated_at ?? null,
  };
}

export async function obtenerConfig(): Promise<WhatsAppConfig> {
  const { data, error } = await supabase
    .from('whatsapp_config')
    .select('id, bot_activo, instrucciones, margen_reparacion, updated_at')
    .eq('id', 1)
    .maybeSingle();

  if (error) {
    throw new Error(
      `No se pudo leer whatsapp_config: ${error.message}. ` +
        'Verificá que hayas ejecutado supabase/whatsapp.sql en Supabase.',
    );
  }

  if (!data) return { ...CONFIG_POR_DEFECTO };
  return normalizar(data);
}

export async function guardarConfig(cambios: {
  bot_activo?: boolean;
  instrucciones?: string;
  margen_reparacion?: number;
}): Promise<WhatsAppConfig> {
  const actual = await obtenerConfig();

  const fila = {
    id: 1,
    bot_activo: typeof cambios.bot_activo === 'boolean' ? cambios.bot_activo : actual.bot_activo,
    instrucciones:
      typeof cambios.instrucciones === 'string' ? cambios.instrucciones.slice(0, 20_000) : actual.instrucciones,
    margen_reparacion:
      typeof cambios.margen_reparacion === 'number' && Number.isFinite(cambios.margen_reparacion)
        ? Math.min(Math.max(cambios.margen_reparacion, 0), 1000)
        : actual.margen_reparacion,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('whatsapp_config')
    .upsert(fila, { onConflict: 'id' })
    .select('id, bot_activo, instrucciones, margen_reparacion, updated_at')
    .maybeSingle();

  if (error) {
    throw new Error(
      `No se pudo guardar whatsapp_config: ${error.message}. ` +
        'Verificá que hayas ejecutado supabase/whatsapp.sql en Supabase.',
    );
  }

  return normalizar(data ?? fila);
}
