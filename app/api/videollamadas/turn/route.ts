import { NextResponse } from 'next/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Genera credenciales temporales de Cloudflare TURN (STUN + TURN).
// La TURN key vive solo en el servidor: nunca viaja al navegador.

let cache: { iceServers: unknown; expira: number } | null = null;
const CACHE_MS = 30 * 60 * 1000;

export async function GET() {
  const keyId = process.env.TURN_KEY_ID;
  const apiToken = process.env.TURN_KEY_API_TOKEN;

  if (!keyId || !apiToken) {
    return NextResponse.json(
      { error: 'TURN no configurado: faltan TURN_KEY_ID y/o TURN_KEY_API_TOKEN.' },
      { status: 500 }
    );
  }

  if (cache && cache.expira > Date.now()) {
    return NextResponse.json({ iceServers: cache.iceServers });
  }

  try {
    const res = await fetch(
      `https://rtc.live.cloudflare.com/v1/turn/keys/${keyId}/credentials/generate-ice-servers`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ttl: 3600 }),
        cache: 'no-store',
      }
    );

    if (!res.ok) {
      return NextResponse.json(
        { error: `Cloudflare TURN respondió ${res.status}.` },
        { status: 502 }
      );
    }

    const data = await res.json();
    cache = { iceServers: data.iceServers, expira: Date.now() + CACHE_MS };
    return NextResponse.json({ iceServers: data.iceServers });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || 'No se pudieron generar las credenciales TURN.' },
      { status: 502 }
    );
  }
}
