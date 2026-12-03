import { NextResponse } from 'next/server';
import {
  configurarWebhook,
  obtenerWebhook,
  evolutionConfigurado,
} from '../../../../app/lib/whatsapp/evolution';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function basePublica(req: Request): string {
  const configurada = (process.env.NEXT_PUBLIC_APP_URL || '').trim().replace(/\/+$/, '');
  if (configurada) return configurada;

  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host =
    req.headers.get('x-forwarded-host') ||
    req.headers.get('host') ||
    'confixgestion.sistemasmendoza.com.ar';

  return `${proto}://${host}`;
}

export async function POST(req: Request) {
  if (!evolutionConfigurado()) {
    return NextResponse.json({ error: 'Falta EVOLUTION_API_KEY en el servidor.' }, { status: 500 });
  }

  const url = `${basePublica(req)}/api/whatsapp/webhook`;
  const token = process.env.EVOLUTION_WEBHOOK_TOKEN || undefined;

  const ok = await configurarWebhook(url, token);
  if (!ok) {
    return NextResponse.json(
      { ok: false, error: 'Evolution rechazó la configuración del webhook.' },
      { status: 502 },
    );
  }

  let actual = null;
  try {
    actual = await obtenerWebhook();
  } catch {
    actual = null;
  }

  return NextResponse.json({ ok: true, url, token_configurado: Boolean(token), webhook: actual });
}

export async function GET(req: Request) {
  try {
    const actual = await obtenerWebhook();
    return NextResponse.json({
      url_esperada: `${basePublica(req)}/api/whatsapp/webhook`,
      webhook: actual,
    });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || 'No se pudo consultar el webhook.' }, { status: 502 });
  }
}
