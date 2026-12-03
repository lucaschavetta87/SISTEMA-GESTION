import { NextResponse } from 'next/server';
import { resumenPrecios } from '../../../../app/lib/whatsapp/prices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const resumen = await resumenPrecios();
    return NextResponse.json(resumen);
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || 'No se pudo leer la lista de precios.', activos: 0, items: [] },
      { status: 500 },
    );
  }
}
