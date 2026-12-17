import { NextResponse } from 'next/server';
import { supabase } from '../../../../app/supabase';
import { extraerTelefono } from '../../../../app/lib/whatsapp/evolution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reactiva (o pausa) el bot SOLO para un chat. */
export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const telefono = extraerTelefono(body?.telefono || body?.chatId || '');
  if (!telefono) {
    return NextResponse.json({ error: 'Falta telefono.' }, { status: 400 });
  }

  const pausado = body?.pausado === true;

  const { error } = await supabase.from('conversaciones_wa').upsert(
    {
      telefono,
      bot_pausado: pausado,
      bot_pausado_at: pausado ? new Date().toISOString() : null,
      ultima_interaccion: new Date().toISOString(),
    },
    { onConflict: 'telefono' },
  );

  if (error) {
    return NextResponse.json({ error: `No se pudo actualizar la pausa: ${error.message}` }, { status: 500 });
  }

  return NextResponse.json({ ok: true, telefono, bot_pausado: pausado });
}
