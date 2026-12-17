import { NextResponse } from 'next/server';
import { enviarWhatsApp, extraerTelefono } from '../../../../app/lib/whatsapp/evolution';
import { supabase } from '../../../../app/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const telefono = extraerTelefono(body?.telefono || body?.chatId || '');
  const texto = String(body?.texto || '').trim().slice(0, 4000);

  if (!telefono || !texto) {
    return NextResponse.json({ error: 'Faltan telefono o texto.' }, { status: 400 });
  }

  const ok = await enviarWhatsApp(telefono, texto);
  if (!ok) {
    return NextResponse.json({ ok: false, error: 'No se pudo enviar por WhatsApp.' }, { status: 502 });
  }

  // Log best-effort para auditoría.
  try {
    await supabase.from('whatsapp_mensajes_log').insert({
      chat_id: String(body?.chatId || telefono),
      telefono,
      direccion: 'saliente',
      texto,
      es_bot: false,
    });
  } catch {
    /* la tabla puede no existir todavía */
  }

  // Intervención manual: pausar el bot SOLO en este chat hasta que se reactive.
  try {
    await supabase.from('conversaciones_wa').upsert(
      {
        telefono,
        bot_pausado: true,
        bot_pausado_at: new Date().toISOString(),
        ultima_interaccion: new Date().toISOString(),
      },
      { onConflict: 'telefono' },
    );
  } catch {
    /* si falla, el mensaje ya se envió; no bloqueamos la respuesta */
  }

  return NextResponse.json({ ok: true, bot_pausado: true });
}
