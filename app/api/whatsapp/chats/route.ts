import { NextResponse } from 'next/server';
import { listarChats, evolutionConfigurado } from '../../../../app/lib/whatsapp/evolution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  if (!evolutionConfigurado()) {
    return NextResponse.json(
      { error: 'Falta EVOLUTION_API_KEY en el servidor.', chats: [] },
      { status: 500 },
    );
  }

  try {
    const chats = await listarChats();
    return NextResponse.json({ chats });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudieron cargar los chats.', chats: [] }, { status: 502 });
  }
}
