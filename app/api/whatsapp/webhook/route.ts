import { NextResponse } from 'next/server';
import { supabase } from '../../../../app/supabase';
import { llamarGemini, geminiConfigurado, generarAudio, MAX_VUELTAS } from '../../../../app/lib/whatsapp/gemini';
import { TOOLS_WHATSAPP, ejecutarTool, NOMBRES_TOOLS } from '../../../../app/lib/whatsapp/tools';
import { TOOLS_JEFE, PROMPT_JEFE, cargarPendientes, esNumeroJefe, ejecutarToolJefe } from '../../../../app/lib/whatsapp/jefe';
import { armarPrompt } from '../../../../app/lib/whatsapp/prompt';
import { obtenerConfig } from '../../../../app/lib/whatsapp/config';
import {
  enviarWhatsApp,
  enviarWhatsAppAudio,
  descargarMedia,
  extraerTelefono,
  jidTelefono,
  textoDeMensaje,
  evolutionConfigurado,
  EVOLUTION_INSTANCIA,
} from '../../../../app/lib/whatsapp/evolution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ============================================================
// Rate limit por número (en memoria del proceso)
// ============================================================

const LIMITE_POR_MINUTO = 8;
const golpes = new Map<string, number[]>();

function excedido(telefono: string): boolean {
  const ahora = Date.now();
  const ventana = ahora - 60_000;
  const previos = (golpes.get(telefono) ?? []).filter((t) => t > ventana);
  previos.push(ahora);
  golpes.set(telefono, previos);
  return previos.length > LIMITE_POR_MINUTO;
}

// ============================================================
// Helpers de historial y log
// ============================================================

interface EntradaHistorial {
  rol: 'user' | 'assistant';
  texto: string;
}

async function cargarHistorial(telefono: string): Promise<EntradaHistorial[]> {
  try {
    const { data } = await supabase
      .from('conversaciones_wa')
      .select('historial')
      .eq('telefono', telefono)
      .maybeSingle();

    if (!Array.isArray(data?.historial)) return [];
    return (data.historial as EntradaHistorial[]).slice(-12);
  } catch {
    return [];
  }
}

async function guardarHistorial(telefono: string, historial: EntradaHistorial[]): Promise<void> {
  try {
    await supabase.from('conversaciones_wa').upsert(
      {
        telefono,
        historial: historial.slice(-20),
        ultima_interaccion: new Date().toISOString(),
      },
      { onConflict: 'telefono' },
    );
  } catch (e: any) {
    console.error('[whatsapp] no se pudo guardar el historial:', e?.message ?? e);
  }
}

async function yaProcesado(messageId: string): Promise<boolean> {
  if (!messageId) return false;
  try {
    const { data } = await supabase
      .from('whatsapp_mensajes_log')
      .select('id')
      .eq('message_id', messageId)
      .maybeSingle();
    return Boolean(data);
  } catch {
    return false;
  }
}

async function estaPausado(telefono: string): Promise<boolean> {
  try {
    const { data } = await supabase
      .from('conversaciones_wa')
      .select('bot_pausado')
      .eq('telefono', telefono)
      .maybeSingle();
    return data?.bot_pausado === true;
  } catch {
    return false;
  }
}

async function registrarLog(entrada: {
  message_id?: string | null;
  chat_id: string;
  telefono: string;
  direccion: 'entrante' | 'saliente';
  texto: string;
  es_bot: boolean;
}): Promise<void> {
  try {
    await supabase.from('whatsapp_mensajes_log').insert({
      message_id: entrada.message_id || null,
      chat_id: entrada.chat_id || entrada.telefono,
      telefono: entrada.telefono,
      direccion: entrada.direccion,
      texto: entrada.texto.slice(0, 4000),
      es_bot: entrada.es_bot,
    });
  } catch (e: any) {
    console.error('[whatsapp] no se pudo registrar el mensaje:', e?.message ?? e);
  }
}

// ============================================================
// Procesamiento del mensaje
// ============================================================

interface MediaEntrante {
  tipo: 'audio' | 'imagen';
  mimeType: string;
  messageId?: string;
}

async function procesarMensaje(entrada: {
  chatId: string;
  telefono: string;
  texto: string;
  media?: MediaEntrante;
  esJefe?: boolean;
}): Promise<void> {
  const { chatId, telefono, texto, esJefe = false } = entrada;

  let config;
  try {
    config = await obtenerConfig();
  } catch (e: any) {
    console.error('[whatsapp] configuración no disponible:', e?.message ?? e);
    return;
  }

  if (!config.bot_activo && !esJefe) {
    console.log('[whatsapp] bot desactivado, no se responde a', telefono);
    return;
  }

  if (!geminiConfigurado()) {
    console.error('[whatsapp] Falta GEMINI_API_KEY, no se puede responder.');
    return;
  }

  if (!texto && !entrada.media) return;

  // Descargar media si vino audio o imagen.
  let mediaBase64: string | null = null;
  let mediaMime = entrada.media?.mimeType || '';
  if (entrada.media?.messageId) {
    const descargado = await descargarMedia(entrada.media.messageId);
    if (descargado) {
      mediaBase64 = descargado.base64;
      if (!mediaMime) mediaMime = descargado.mimeType;
    }
  }
  if (mediaMime) mediaMime = mediaMime.split(';')[0].trim();

  const textoHistorial = entrada.media
    ? `[${entrada.media.tipo === 'audio' ? 'nota de voz' : 'imagen'}]${texto ? ' ' + texto : ''}`
    : texto;

  const historial = await cargarHistorial(telefono);

  const contents: { role: string; parts: any[] }[] = historial.map((m) => ({
    role: m.rol === 'assistant' ? 'model' : 'user',
    parts: [{ text: m.texto }],
  }));

  const partesActuales: any[] = [];
  if (mediaBase64 && mediaMime) {
    partesActuales.push({ inlineData: { mimeType: mediaMime, data: mediaBase64 } });
  }
  if (texto) {
    partesActuales.push({ text: texto });
  }
  if (!partesActuales.length) {
    partesActuales.push({ text: textoHistorial });
  }
  contents.push({ role: 'user', parts: partesActuales });

  let respuesta = '';
  let prompt: string;
  let tools: any[];

  if (esJefe) {
    const pendientes = await cargarPendientes();
    const bloquePendientes = pendientes.length
      ? `\n\nPREGUNTAS PENDIENTES DE CLIENTES (respondelas con responder_pendiente cuando Lautaro dé la respuesta):\n` +
        pendientes.map((p) => `- [id ${p.id}] ${p.telefono_cliente}: "${p.pregunta}"`).join('\n')
      : '';
    prompt = PROMPT_JEFE + bloquePendientes;
    // El jefe no necesita la tool de escalar (es para clientes).
    const toolsBaseJefe = TOOLS_WHATSAPP.map((grupo: any) => ({
      ...grupo,
      functionDeclarations: grupo.functionDeclarations.filter((t: any) => t.name !== 'escalar_al_jefe'),
    }));
    tools = [...toolsBaseJefe, ...TOOLS_JEFE];
  } else {
    prompt = armarPrompt(config);
    tools = TOOLS_WHATSAPP;
  }

  try {
    for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
      const res = await llamarGemini(contents as any, tools, prompt);

      const textos = res.partes.filter((p: any) => typeof p.text === 'string' && p.text.trim());
      if (textos.length) respuesta = textos.map((p: any) => String(p.text)).join('').trim();

      const calls = res.partes.filter((p: any) => p.functionCall?.name);
      if (!calls.length) break;

      const functionResponses: any[] = [];
      for (const p of calls) {
        const fc = p.functionCall!;
        const jefe = esJefe ? await ejecutarToolJefe(fc.name, fc.args ?? {}, { telefono }) : { manejada: false };
        const resultado = jefe.manejada
          ? jefe.resultado
          : await ejecutarTool(fc.name, fc.args ?? {}, { telefono });
        const fr: any = {
          functionResponse: { name: fc.name, response: { resultado } },
        };
        if (p.thoughtSignature) fr.thoughtSignature = p.thoughtSignature;
        functionResponses.push(fr);
      }

      contents.push({
        role: 'model',
        parts: res.partes.map((p: any) =>
          p.text
            ? { text: String(p.text) }
            : {
                functionCall: p.functionCall!,
                ...(p.thoughtSignature ? { thoughtSignature: p.thoughtSignature } : {}),
              },
        ),
      });
      contents.push({ role: 'user', parts: functionResponses });
    }
  } catch (e: any) {
    console.error('[whatsapp] error Gemini:', e?.message ?? e);
    respuesta =
      'En este momento no puedo responder. Escribinos de nuevo en unos minutos y te ayudamos.';
  }

  if (!respuesta) {
    respuesta = 'No pude generar una respuesta. ¿Podés reformular tu consulta?';
  }

  // Si alguien respondió a mano desde el módulo, no responder en este chat.
  if (!esJefe && (await estaPausado(telefono))) {
    console.log('[whatsapp] chat pausado por intervención manual, no se responde a', telefono);
    return;
  }

  await guardarHistorial(telefono, [
    ...historial,
    { rol: 'user', texto: textoHistorial },
    { rol: 'assistant', texto: respuesta },
  ]);

  // Modo jefe: si Lautaro mandó un audio o pidió la respuesta en audio,
  // respondemos con nota de voz (voz femenina). Si falla, cae a texto.
  const pidioAudio = esJefe && /(audio|nota de voz|en voz)/i.test(texto || '');
  const responderConAudio =
    esJefe && (entrada.media?.tipo === 'audio' || pidioAudio) && respuesta.length <= 1200;

  let enviado = false;
  if (responderConAudio) {
    const tts = await generarAudio(respuesta);
    if (tts) enviado = await enviarWhatsAppAudio(telefono, tts.base64);
  }
  if (!enviado) enviado = await enviarWhatsApp(telefono, respuesta);
  if (!enviado) {
    console.error('[whatsapp] no se pudo enviar la respuesta a', telefono);
    return;
  }

  await registrarLog({
    chat_id: chatId,
    telefono,
    direccion: 'saliente',
    texto: respuesta,
    es_bot: true,
  });
}

// ============================================================
// Route
// ============================================================

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
  }

  // Token compartido (opcional). Se configura en el webhook de Evolution como
  // header x-webhook-token desde /api/whatsapp/setup-webhook.
  const tokenEsperado = process.env.EVOLUTION_WEBHOOK_TOKEN || '';
  if (tokenEsperado) {
    const url = new URL(req.url);
    const recibido =
      req.headers.get('x-webhook-token') ||
      req.headers.get('x-confix-token') ||
      req.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ||
      req.headers.get('apikey') ||
      url.searchParams.get('token') ||
      body?.token ||
      '';

    const apiKeyEvolution = process.env.EVOLUTION_API_KEY || '';
    const autorizado = recibido === tokenEsperado || (apiKeyEvolution !== '' && recibido === apiKeyEvolution);

    if (!autorizado) {
      return NextResponse.json({ ok: false, error: 'Token inválido.' }, { status: 401 });
    }
  }

  const evento = String(body?.event || '')
    .toLowerCase()
    .replace(/_/g, '.');

  if (evento !== 'messages.upsert') {
    return NextResponse.json({ ok: true, skipped: 'evento no soportado' });
  }

  const data = body?.data;
  if (!data) return NextResponse.json({ ok: true, skipped: 'sin data' });

  if (data?.key?.fromMe) {
    return NextResponse.json({ ok: true, skipped: 'mensaje propio' });
  }

  const remoteJid = String(data?.key?.remoteJid || '');
  const remoteJidAlt = String(data?.key?.remoteJidAlt || '');
  const jidTel = jidTelefono(remoteJid, remoteJidAlt);

  if (!jidTel || remoteJid.endsWith('@g.us') || jidTel.endsWith('@g.us')) {
    return NextResponse.json({ ok: true, skipped: 'grupo o sin jid' });
  }
  if (jidTel.endsWith('@broadcast') || jidTel.endsWith('@newsletter')) {
    return NextResponse.json({ ok: true, skipped: 'broadcast o newsletter' });
  }

  const telefono = extraerTelefono(jidTel);
  if (!telefono) return NextResponse.json({ ok: true, skipped: 'sin telefono' });

  // Modo jefe: sólo el número autorizado (el token del webhook ya se validó arriba).
  const esJefe = esNumeroJefe(telefono);

  const chatId = remoteJid || jidTel;
  const messageId = String(data?.key?.id || '');
  const texto = textoDeMensaje(data?.message);

  const audioMsg = data?.message?.audioMessage;
  const imageMsg = data?.message?.imageMessage;
  const media: MediaEntrante | undefined = audioMsg
    ? { tipo: 'audio', mimeType: audioMsg?.mimetype || '', messageId }
    : imageMsg
      ? { tipo: 'imagen', mimeType: imageMsg?.mimetype || '', messageId }
      : undefined;

  if (!texto && !media) {
    return NextResponse.json({ ok: true, skipped: 'sin texto ni media' });
  }

  // Deduplicación por id de mensaje.
  if (await yaProcesado(messageId)) {
    return NextResponse.json({ ok: true, skipped: 'duplicado' });
  }

  // Registrar el entrante (también sirve para deduplicar).
  await registrarLog({
    message_id: messageId || null,
    chat_id: chatId,
    telefono,
    direccion: 'entrante',
    texto: texto || `[${media?.tipo === 'audio' ? 'nota de voz' : 'imagen'}]`,
    es_bot: false,
  });

  if (!esJefe && (await estaPausado(telefono))) {
    return NextResponse.json({ ok: true, skipped: 'pausado por intervención manual' });
  }

  if (!esJefe && excedido(telefono)) {
    return NextResponse.json({ ok: true, skipped: 'rate limit' });
  }

  // Responder 200 rápido a Evolution y procesar en background.
  const etiqueta = texto || `[${media?.tipo === 'audio' ? 'nota de voz' : 'imagen'}]`;
  procesarMensaje({ chatId, telefono, texto, media, esJefe }).catch((e) => {
    console.error('[whatsapp] error procesando', etiqueta, ':', e?.message ?? e);
  });

  return NextResponse.json({ ok: true, queued: true });
}

export async function GET() {
  let config: any = null;
  try {
    config = await obtenerConfig();
  } catch {
    config = null;
  }

  return NextResponse.json({
    ok: Boolean(evolutionConfigurado() && geminiConfigurado()),
    instancia: EVOLUTION_INSTANCIA,
    evolution: evolutionConfigurado(),
    gemini: geminiConfigurado(),
    bot_activo: Boolean(config?.bot_activo),
    herramientas: NOMBRES_TOOLS,
  });
}
