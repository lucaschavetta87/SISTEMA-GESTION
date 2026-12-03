import { NextResponse } from 'next/server';
import { listarMensajes, evolutionConfigurado } from '../../../../app/lib/whatsapp/evolution';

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

  if (!chatId) {
    return NextResponse.json({ error: 'Falta chatId.', mensajes: [] }, { status: 400 });
  }

  try {
    const mensajes = await listarMensajes(chatId);
    return NextResponse.json({ mensajes });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || 'No se pudieron cargar los mensajes.', mensajes: [] },
      { status: 502 },
    );
  }
}
