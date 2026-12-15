// Cliente de Evolution API para el modulo WhatsApp de CONFIX.
//
// Todas las credenciales son SERVER-ONLY: se leen de process.env dentro de
// route handlers. Nunca usar NEXT_PUBLIC_* para la API key de Evolution.

const EVOLUTION_URL = (process.env.EVOLUTION_API_URL || 'https://evolution.sistemasmendoza.com.ar').replace(/\/+$/, '');
const EVOLUTION_KEY = process.env.EVOLUTION_API_KEY || '';
const INSTANCE = process.env.EVOLUTION_INSTANCE || 'CONFIX';

export const EVOLUTION_INSTANCIA = INSTANCE;

export function evolutionConfigurado(): boolean {
  return Boolean(EVOLUTION_KEY);
}

export class EvolutionError extends Error {
  status: number;
  constructor(message: string, status = 502) {
    super(message);
    this.name = 'EvolutionError';
    this.status = status;
  }
}

function cabeceras(conJson = true): Record<string, string> {
  const h: Record<string, string> = { apikey: EVOLUTION_KEY };
  if (conJson) h['Content-Type'] = 'application/json';
  return h;
}

async function evo(path: string, init: RequestInit = {}, timeoutMs = 20_000): Promise<Response> {
  if (!EVOLUTION_KEY) {
    throw new EvolutionError('Falta EVOLUTION_API_KEY en el servidor.', 500);
  }

  const res = await fetch(`${EVOLUTION_URL}${path}`, {
    ...init,
    headers: { ...cabeceras(init.body !== undefined), ...(init.headers || {}) },
    signal: AbortSignal.timeout(timeoutMs),
    cache: 'no-store',
  });

  return res;
}

async function leerError(res: Response): Promise<string> {
  const detalle = await res.text().catch(() => '');
  return detalle.slice(0, 400) || `HTTP ${res.status}`;
}

// ============================================================
// Tipos publicos
// ============================================================

export interface ChatWA {
  chatId: string;
  telefono: string;
  nombre: string;
  ultimoMensaje: string;
  fecha: string | null;
  foto: string | null;
}

export interface MensajeWA {
  id: string;
  chatId: string;
  telefono: string;
  texto: string;
  deMi: boolean;
  fecha: string | null;
}

export interface EstadoEvolution {
  instance: string;
  state: string;
}

export interface WebhookEvolution {
  id?: string;
  url?: string;
  enabled?: boolean;
  events?: string[];
  updatedAt?: string;
}

// ============================================================
// Helpers
// ============================================================

export function extraerTelefono(jid: string | null | undefined): string {
  if (!jid) return '';
  return String(jid).replace(/@.*$/, '').replace(/[^\d+]/g, '');
}

/**
 * Devuelve el JID que corresponde a un teléfono real. En chats `@lid`
 * Evolution manda `remoteJidAlt` con el número (`...@s.whatsapp.net`);
 * en otros casos el número viene en `remoteJid`.
 */
export function jidTelefono(jidPrincipal: string | null | undefined, jidAlt?: string | null): string {
  const candidatos = [jidAlt, jidPrincipal].filter(Boolean) as string[];
  const wa = candidatos.find((j) => j.endsWith('@s.whatsapp.net'));
  return wa || candidatos[0] || '';
}

function fechaDe(ts: unknown): string | null {
  if (ts === null || ts === undefined || ts === '') return null;
  const n = Number(ts);
  if (Number.isFinite(n) && n > 0) {
    // Evolution usa segundos; por las dudas soportamos milisegundos.
    return new Date(n > 1e12 ? n : n * 1000).toISOString();
  }
  const d = new Date(String(ts));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function textoDeMensaje(msg: any): string {
  if (!msg) return '';
  if (typeof msg.conversation === 'string') return msg.conversation.trim();
  if (typeof msg.extendedTextMessage?.text === 'string') return msg.extendedTextMessage.text.trim();
  if (typeof msg.imageMessage?.caption === 'string') return msg.imageMessage.caption.trim();
  if (typeof msg.videoMessage?.caption === 'string') return msg.videoMessage.caption.trim();
  if (typeof msg.buttonsResponseMessage?.selectedDisplayText === 'string')
    return msg.buttonsResponseMessage.selectedDisplayText.trim();
  if (typeof msg.listResponseMessage?.title === 'string') return msg.listResponseMessage.title.trim();
  if (typeof msg.templateButtonReplyMessage?.selectedDisplayText === 'string')
    return msg.templateButtonReplyMessage.selectedDisplayText.trim();
  if (msg.audioMessage) return '[nota de voz]';
  if (msg.imageMessage) return '[imagen]';
  if (msg.videoMessage) return '[video]';
  if (msg.stickerMessage) return '[sticker]';
  if (msg.documentMessage) return '[documento]';
  return '';
}

// ============================================================
// Chats
// ============================================================

export async function listarChats(): Promise<ChatWA[]> {
  const res = await evo(`/chat/findChats/${encodeURIComponent(INSTANCE)}`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

  if (!res.ok) throw new EvolutionError(`Evolution no devolvio los chats: ${await leerError(res)}`, res.status);

  const json: any = await res.json().catch(() => []);
  const filas: any[] = Array.isArray(json) ? json : Array.isArray(json?.records) ? json.records : [];

  return filas
    .map((c) => {
      const key = c?.lastMessage?.key || {};
      const rawJid = key?.remoteJid || c?.remoteJid || c?.id || '';
      const jidTel = jidTelefono(rawJid, key?.remoteJidAlt);
      const chatId = String(rawJid || jidTel);
      const telefono = extraerTelefono(jidTel);
      const nombre = String(c?.pushName || key?.pushName || c?.name || telefono || 'Sin nombre');
      const ultimoMensaje = textoDeMensaje(c?.lastMessage?.message);
      const fecha = fechaDe(c?.lastMessage?.messageTimestamp) || fechaDe(c?.updatedAt);

      return {
        chatId,
        telefono,
        nombre,
        ultimoMensaje,
        fecha,
        foto: c?.profilePicUrl || null,
      };
    })
    .filter((c) => c.chatId && !c.chatId.endsWith('@g.us'))
    .sort((a, b) => {
      const ta = a.fecha ? new Date(a.fecha).getTime() : 0;
      const tb = b.fecha ? new Date(b.fecha).getTime() : 0;
      return tb - ta;
    });
}

// ============================================================
// Mensajes de un chat
// ============================================================

export async function listarMensajes(chatId: string, limite = 100): Promise<MensajeWA[]> {
  const res = await evo(`/chat/findMessages/${encodeURIComponent(INSTANCE)}`, {
    method: 'POST',
    body: JSON.stringify({
      where: { key: { remoteJid: chatId } },
      page: 1,
      offset: Math.min(Math.max(limite, 1), 200),
    }),
  });

  if (!res.ok) throw new EvolutionError(`Evolution no devolvio los mensajes: ${await leerError(res)}`, res.status);

  const json: any = await res.json().catch(() => null);
  const registros: any[] = Array.isArray(json?.messages?.records)
    ? json.messages.records
    : Array.isArray(json?.records)
      ? json.records
      : Array.isArray(json)
        ? json
        : [];

  return registros
    .map((r) => {
      const key = r?.key || {};
      const jid = jidTelefono(key?.remoteJid || chatId, key?.remoteJidAlt);
      return {
        id: String(key?.id || r?.id || ''),
        chatId,
        telefono: extraerTelefono(jid),
        texto: textoDeMensaje(r?.message),
        deMi: Boolean(key?.fromMe),
        fecha: fechaDe(r?.messageTimestamp) || fechaDe(r?.createdAt),
      };
    })
    .filter((m) => m.texto)
    .sort((a, b) => {
      const ta = a.fecha ? new Date(a.fecha).getTime() : 0;
      const tb = b.fecha ? new Date(b.fecha).getTime() : 0;
      return ta - tb;
    });
}

// ============================================================
// Envio de texto
// ============================================================

export async function enviarWhatsApp(telefono: string, texto: string): Promise<boolean> {
  if (!EVOLUTION_KEY) {
    console.error('[whatsapp] Falta EVOLUTION_API_KEY en el servidor.');
    return false;
  }

  const numero = extraerTelefono(telefono);
  if (!numero) {
    console.error('[whatsapp] Numero invalido:', telefono);
    return false;
  }

  const url = `${EVOLUTION_URL}/message/sendText/${encodeURIComponent(INSTANCE)}`;
  const body = JSON.stringify({ number: numero, text: texto, delay: 1200 });

  for (let intento = 0; intento < 5; intento++) {
    if (intento > 0) {
      const espera = 1000 * 2 ** (intento - 1);
      await new Promise((r) => setTimeout(r, espera));
    }

    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: cabeceras(),
        body,
        signal: AbortSignal.timeout(15_000),
      });

      if (res.ok) return true;

      const detalle = await res.text().catch(() => '');
      console.error(`[whatsapp] sendText ${res.status}: ${detalle.slice(0, 200)}`);

      const transitorio =
        res.status >= 500 ||
        res.status === 400 ||
        detalle.toLowerCase().includes('connection closed') ||
        detalle.toLowerCase().includes('not connected');
      if (!transitorio) return false;
    } catch (e: any) {
      console.error('[whatsapp] error de red:', e?.message ?? e);
    }
  }

  return false;
}

// ============================================================
// Media
// ============================================================

export async function descargarMedia(messageId: string): Promise<{ base64: string; mimeType: string } | null> {
  if (!EVOLUTION_KEY || !messageId) return null;

  try {
    const res = await evo(`/chat/getBase64FromMediaMessage/${encodeURIComponent(INSTANCE)}`, {
      method: 'POST',
      body: JSON.stringify({ message: { key: { id: messageId } }, convertToMp4: false }),
    }, 30_000);

    if (!res.ok) {
      console.error('[whatsapp] media ' + res.status + ': ' + (await leerError(res)));
      return null;
    }

    const json: any = await res.json();
    let base64 = typeof json === 'string' ? json : json?.base64 ?? '';
    let mimeType = json?.mimetype ?? json?.mimeType ?? '';

    const m = /^data:([^;]+);base64,([\s\S]*)$/.exec(base64);
    if (m) {
      mimeType = mimeType || m[1];
      base64 = m[2];
    }

    if (!base64) return null;
    return { base64, mimeType: mimeType || 'application/octet-stream' };
  } catch (e: any) {
    console.error('[whatsapp] error descargando media:', e?.message ?? e);
    return null;
  }
}

// ============================================================
// Estado y webhook
// ============================================================

export async function obtenerEstado(): Promise<EstadoEvolution> {
  const res = await evo(`/instance/connectionState/${encodeURIComponent(INSTANCE)}`, { method: 'GET' });
  if (!res.ok) throw new EvolutionError(await leerError(res), res.status);

  const json: any = await res.json().catch(() => ({}));
  return {
    instance: String(json?.instance?.instanceName || INSTANCE),
    state: String(json?.instance?.state || json?.state || 'desconocido'),
  };
}

export async function obtenerWebhook(): Promise<WebhookEvolution | null> {
  const res = await evo(`/webhook/find/${encodeURIComponent(INSTANCE)}`, { method: 'GET' });
  if (res.status === 404) return null;
  if (!res.ok) throw new EvolutionError(await leerError(res), res.status);

  const json: any = await res.json().catch(() => null);
  if (!json) return null;

  return {
    id: json?.id,
    url: json?.url,
    enabled: Boolean(json?.enabled),
    events: Array.isArray(json?.events) ? json.events : [],
    updatedAt: json?.updatedAt,
  };
}

export async function configurarWebhook(url: string, token?: string): Promise<boolean> {
  const webhook: Record<string, any> = {
    enabled: true,
    url,
    events: ['MESSAGES_UPSERT', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'],
    webhookByEvents: false,
    webhookBase64: false,
  };
  if (token) webhook.headers = { 'x-webhook-token': token };

  const res = await evo(`/webhook/set/${encodeURIComponent(INSTANCE)}`, {
    method: 'POST',
    body: JSON.stringify({ webhook }),
  });

  if (!res.ok) {
    console.error('[whatsapp] webhook set:', await leerError(res));
    return false;
  }
  return true;
}

// ============================================================
// Envío de nota de voz (modo jefe)
// ============================================================

/** Envía una nota de voz. Evolution convierte el audio a ogg/opus si encoding=true. */
export async function enviarWhatsAppAudio(telefono: string, audioBase64: string): Promise<boolean> {
  if (!EVOLUTION_KEY || !audioBase64) return false;

  const numero = extraerTelefono(telefono);
  if (!numero) return false;

  const url = `${EVOLUTION_URL}/message/sendWhatsAppAudio/${encodeURIComponent(INSTANCE)}`;
  const body = JSON.stringify({ number: numero, audio: audioBase64, encoding: true, delay: 1200 });

  for (let intento = 0; intento < 3; intento++) {
    if (intento > 0) await new Promise((r) => setTimeout(r, 1000 * 2 ** (intento - 1)));
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: cabeceras(),
        body,
        signal: AbortSignal.timeout(30_000),
      });

      if (res.ok) return true;

      const detalle = await res.text().catch(() => '');
      console.error(`[whatsapp] audio ${res.status}: ${detalle.slice(0, 200)}`);

      const transitorio =
        res.status >= 500 ||
        res.status === 400 ||
        detalle.toLowerCase().includes('connection closed') ||
        detalle.toLowerCase().includes('not connected');
      if (!transitorio) return false;
    } catch (e: any) {
      console.error('[whatsapp] error de red (audio):', e?.message ?? e);
    }
  }

  return false;
}
