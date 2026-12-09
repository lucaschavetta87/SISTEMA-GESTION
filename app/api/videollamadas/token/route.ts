import { NextResponse } from 'next/server';
import { supabase } from '../../../../app/supabase';
import { firmarTokenLlamada } from '../../../../app/lib/videollamadas';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// Firma un token corto para que el usuario se conecte a la señalización.
// Verifica que el usuario exista y esté activo en la base.
export async function POST(req: Request) {
  const secret = process.env.SIGNALING_SECRET;
  if (!secret) {
    return NextResponse.json({ error: 'SIGNALING_SECRET no configurado.' }, { status: 500 });
  }

  let body: any;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const id = Number(body?.id);
  const usuario = typeof body?.usuario === 'string' ? body.usuario.trim() : '';
  if (!id || !usuario) {
    return NextResponse.json({ error: 'Faltan id de usuario o usuario.' }, { status: 400 });
  }

  const { data, error } = await supabase
    .from('usuarios')
    .select('id, usuario, nombre, rol, activo')
    .eq('id', id)
    .eq('usuario', usuario)
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: 'No se pudo verificar el usuario.' }, { status: 500 });
  }
  if (!data || !data.activo) {
    return NextResponse.json({ error: 'Usuario inválido o inactivo.' }, { status: 401 });
  }

  const token = firmarTokenLlamada(
    {
      id: Number(data.id),
      usuario: data.usuario,
      nombre: data.nombre || data.usuario,
      rol: data.rol === 'admin' ? 'admin' : 'usuario',
      exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    },
    secret
  );

  return NextResponse.json({ token, nombre: data.nombre || data.usuario, rol: data.rol });
}
