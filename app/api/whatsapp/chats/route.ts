import { NextResponse } from 'next/server';
import { listarChats, evolutionConfigurado } from '../../../../app/lib/whatsapp/evolution';
import { supabase } from '../../../../app/supabase';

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
    let pausados = new Set<string>();
    try {
      const { data } = await supabase
        .from('conversaciones_wa')
        .select('telefono')
        .eq('bot_pausado', true);
      pausados = new Set(
        (data ?? []).map((c: any) => String(c.telefono ?? '').replace(/\D/g, '').slice(-10)),
      );
    } catch {
      /* sin pausas disponibles */
    }
    const conPausa = chats.map((c: any) => ({
      ...c,
      bot_pausado: pausados.has(String(c.telefono ?? '').replace(/\D/g, '').slice(-10)),
    }));
    return NextResponse.json({ chats: conPausa });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudieron cargar los chats.', chats: [] }, { status: 502 });
  }
}
