import { NextResponse } from 'next/server';
import { obtenerConfig, guardarConfig, MARGEN_POR_DEFECTO } from '../../../../app/lib/whatsapp/config';
import { evolutionConfigurado } from '../../../../app/lib/whatsapp/evolution';
import { geminiConfigurado } from '../../../../app/lib/whatsapp/gemini';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const config = await obtenerConfig();
    return NextResponse.json({
      config,
      entorno: {
        evolution: evolutionConfigurado(),
        gemini: geminiConfigurado(),
      },
      margen_por_defecto: MARGEN_POR_DEFECTO,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo leer la configuración.' }, { status: 500 });
  }
}

export async function POST(req: Request) {
  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
  }

  try {
    const config = await guardarConfig({
      bot_activo: typeof body?.bot_activo === 'boolean' ? body.bot_activo : undefined,
      instrucciones: typeof body?.instrucciones === 'string' ? body.instrucciones : undefined,
      margen_reparacion:
        body?.margen_reparacion === undefined || body?.margen_reparacion === null
          ? undefined
          : Number(body.margen_reparacion),
    });

    return NextResponse.json({ ok: true, config });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo guardar la configuración.' }, { status: 500 });
  }
}
