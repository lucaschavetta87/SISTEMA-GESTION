import { NextResponse } from 'next/server';
import { supabase } from '../../../../app/supabase';
import {
  evolutionConfigurado,
  obtenerEstado,
  obtenerWebhook,
  EVOLUTION_INSTANCIA,
} from '../../../../app/lib/whatsapp/evolution';
import { geminiConfigurado, MODELO, MODELO_TTS, VOZ_TTS } from '../../../../app/lib/whatsapp/gemini';
import { obtenerConfig } from '../../../../app/lib/whatsapp/config';
import { resumenPrecios } from '../../../../app/lib/whatsapp/prices';
import { esNumeroJefe, numeroJefeE164 } from '../../../../app/lib/whatsapp/jefe';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function contar(tabla: string): Promise<number | null> {
  try {
    const { count } = await supabase.from(tabla).select('*', { count: 'exact', head: true });
    return count ?? null;
  } catch {
    return null;
  }
}

export async function GET() {
  const entorno = {
    evolution: evolutionConfigurado(),
    gemini: geminiConfigurado(),
    instancia: EVOLUTION_INSTANCIA,
    modelo: MODELO,
    token_webhook: Boolean(process.env.EVOLUTION_WEBHOOK_TOKEN),
  };

  let config: any = null;
  let configError: string | null = null;
  try {
    config = await obtenerConfig();
  } catch (e: any) {
    configError = e?.message || 'No se pudo leer la configuración.';
  }

  let evolution: any = null;
  let evolutionError: string | null = null;
  if (entorno.evolution) {
    try {
      evolution = await obtenerEstado();
    } catch (e: any) {
      evolutionError = e?.message || 'No se pudo consultar Evolution.';
    }
  }

  let webhook: any = null;
  let webhookError: string | null = null;
  if (entorno.evolution) {
    try {
      webhook = await obtenerWebhook();
    } catch (e: any) {
      webhookError = e?.message || 'No se pudo consultar el webhook.';
    }
  }

  let precios: any = null;
  let preciosError: string | null = null;
  try {
    const r = await resumenPrecios();
    precios = { activos: r.activos, archivo: r.archivo };
  } catch (e: any) {
    preciosError = e?.message || 'No se pudo leer la lista de precios.';
  }

  let ultimoMensaje: any = null;
  try {
    const { data } = await supabase
      .from('whatsapp_mensajes_log')
      .select('telefono, direccion, texto, es_bot, created_at')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    ultimoMensaje = data ?? null;
  } catch {
    ultimoMensaje = null;
  }

  const [conversaciones, mensajes] = await Promise.all([
    contar('conversaciones_wa'),
    contar('whatsapp_mensajes_log'),
  ]);

  const numeroJefe = numeroJefeE164();
  const modoJefe = {
    configurado: esNumeroJefe('2613732989'),
    numero: numeroJefe ? `…${numeroJefe.slice(-4)}` : null,
    tts: {
      disponible: geminiConfigurado(),
      modelo: MODELO_TTS,
      voz: VOZ_TTS,
    },
    pendientes: await contar('whatsapp_preguntas_pendientes'),
  };

  return NextResponse.json({
    ok: Boolean(entorno.evolution && entorno.gemini),
    entorno,
    modoJefe,
    config,
    configError,
    evolution,
    evolutionError,
    webhook,
    webhookError,
    webhook_esperado: '/api/whatsapp/webhook',
    precios,
    preciosError,
    conversaciones,
    mensajes,
    ultimoMensaje,
  });
}
