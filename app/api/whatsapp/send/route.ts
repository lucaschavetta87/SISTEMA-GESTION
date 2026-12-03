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

  return NextResponse.json({ ok: true });
}
