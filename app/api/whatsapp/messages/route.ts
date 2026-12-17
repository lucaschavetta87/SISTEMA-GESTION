import { NextResponse } from 'next/server';
import { listarMensajes, evolutionConfigurado, extraerTelefono } from '../../../../app/lib/whatsapp/evolution';
import { supabase } from '../../../../app/supabase';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  if (!evolutionConfigurado()) {
    return NextResponse.json(
      { error: 'Falta EVOLUTION_API_KEY en el servidor.', mensajes: [] },
      { status: 500 },
    );
  }

  const { searchParams } = new URL(req.url);
  const chatId = (searchParams.get('chatId') || '').trim();
  const telefono = extraerTelefono(searchParams.get('telefono') || chatId);

  if (!chatId) {
    return NextResponse.json({ error: 'Falta chatId.', mensajes: [] }, { status: 400 });
  }

  try {
    const mensajes = await listarMensajes(chatId);
    let bot_pausado = false;
    try {
      const { data } = await supabase
        .from('conversaciones_wa')
        .select('bot_pausado')
        .eq('telefono', telefono)
        .maybeSingle();
      bot_pausado = data?.bot_pausado === true;
    } catch {
      bot_pausado = false;
    }
    return NextResponse.json({ mensajes, bot_pausado });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || 'No se pudieron cargar los mensajes.', mensajes: [] },
      { status: 502 },
    );
  }
}
