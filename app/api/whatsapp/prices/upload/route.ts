import { NextResponse } from 'next/server';
import * as XLSX from 'xlsx';
import { supabase } from '../../../../../app/supabase';
import { obtenerConfig } from '../../../../../app/lib/whatsapp/config';
import { calcularPrecioFinal, normalizarBusqueda } from '../../../../../app/lib/whatsapp/prices';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

// ============================================================
// Normalizacion de encabezados y valores
// ============================================================

function normalizarClave(k: string): string {
  return String(k || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

function construirMapa(fila: Record<string, any>): Map<string, any> {
  const mapa = new Map<string, any>();
  for (const [k, v] of Object.entries(fila)) mapa.set(normalizarClave(k), v);
  return mapa;
}

function valor(mapa: Map<string, any>, ...nombres: string[]): string {
  for (const n of nombres) {
    const v = mapa.get(n);
    if (v !== undefined && v !== null && String(v).trim() !== '') return String(v).trim();
  }
  return '';
}

function aNumero(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  let s = String(v ?? '').trim();
  if (!s) return 0;

  const negativo = /^-/.test(s);
  s = s.replace(/[^\d.,]/g, '');
  if (!s) return 0;

  const tieneComa = s.includes(',');
  const tienePunto = s.includes('.');

  if (tieneComa && tienePunto) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(/,/g, '');
  } else if (tieneComa) {
    const partes = s.split(',');
    if (partes.length === 2 && partes[1].length === 3) s = partes.join('');
    else s = s.replace(',', '.');
  } else if (tienePunto) {
    const partes = s.split('.');
    if (partes.length > 2) s = partes.join('');
    else if (partes[1]?.length === 3 && partes[0].length <= 3) s = partes.join('');
  }

  const n = Number(s);
  if (!Number.isFinite(n)) return 0;
  return negativo ? -n : n;
}

// ============================================================
// Route
// ============================================================

export async function POST(req: Request) {
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return NextResponse.json({ error: 'No se pudo leer el archivo.' }, { status: 400 });
  }

  const archivo = form.get('archivo');
  if (!(archivo instanceof File)) {
    return NextResponse.json({ error: 'Falta el archivo (campo "archivo").' }, { status: 400 });
  }

  if (archivo.size === 0) {
    return NextResponse.json({ error: 'El archivo está vacío.' }, { status: 400 });
  }
  if (archivo.size > 15 * 1024 * 1024) {
    return NextResponse.json({ error: 'El archivo supera los 15 MB.' }, { status: 400 });
  }

  const nombre = archivo.name || 'lista.xlsx';

  let filas: Record<string, any>[];
  try {
    const buffer = Buffer.from(await archivo.arrayBuffer());
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const hoja = wb.Sheets[wb.SheetNames[0]];
    if (!hoja) throw new Error('El archivo no tiene hojas.');
    filas = XLSX.utils.sheet_to_json<Record<string, any>>(hoja, { defval: '' });
  } catch (e: any) {
    return NextResponse.json(
      { error: `No se pudo leer el Excel: ${e?.message || e}` },
      { status: 400 },
    );
  }

  if (!filas.length) {
    return NextResponse.json({ error: 'El Excel no tiene filas de datos.' }, { status: 400 });
  }

  let config;
  try {
    config = await obtenerConfig();
  } catch (e: any) {
    return NextResponse.json({ error: e?.message }, { status: 500 });
  }

  const preparadas: any[] = [];
  let omitidas = 0;

  for (const fila of filas) {
    const mapa = construirMapa(fila);

    const repuesto = valor(mapa, 'repuesto', 'producto', 'descripcion', 'detalle', 'item', 'nombre');
    if (!repuesto) {
      omitidas += 1;
      continue;
    }

    const marca = valor(mapa, 'marca');
    const modelo = valor(mapa, 'modelo');
    const categoria = valor(mapa, 'categoria', 'rubro', 'tipo');
    const precioCosto = aNumero(valor(mapa, 'precio_costo', 'costo', 'precio_compra', 'costo_repuesto'));

    const finalCrudo = valor(mapa, 'precio_final', 'precio_venta', 'precio_publico', 'precio');
    const precioFinalDado = finalCrudo ? aNumero(finalCrudo) : 0;

    const precioFinal =
      precioFinalDado > 0 ? precioFinalDado : calcularPrecioFinal(precioCosto, config.margen_reparacion);

    if (precioCosto <= 0 && !precioFinal) {
      // Sin costo ni precio final no se puede cotizar.
      omitidas += 1;
      continue;
    }

    preparadas.push({
      repuesto: repuesto.slice(0, 300),
      marca: marca ? marca.slice(0, 120) : null,
      modelo: modelo ? modelo.slice(0, 120) : null,
      categoria: categoria ? categoria.slice(0, 120) : null,
      precio_costo: precioCosto,
      precio_final: precioFinal,
      busqueda: normalizarBusqueda(repuesto, marca, modelo, categoria),
      archivo_origen: nombre.slice(0, 200),
      activo: true,
    });
  }

  if (!preparadas.length) {
    return NextResponse.json(
      { error: 'No se encontró ninguna fila válida. Revisá la plantilla: repuesto y precio_costo.' },
      { status: 400 },
    );
  }

  // Id máximo antes de insertar: después desactivamos todo lo anterior.
  const { data: ultimo } = await supabase
    .from('whatsapp_price_items')
    .select('id')
    .order('id', { ascending: false })
    .limit(1)
    .maybeSingle();
  const idMaxAntes = Number(ultimo?.id) || 0;

  // Insertar por lotes.
  let insertadas = 0;
  try {
    for (let i = 0; i < preparadas.length; i += 500) {
      const lote = preparadas.slice(i, i + 500);
      const { error } = await supabase.from('whatsapp_price_items').insert(lote);
      if (error) throw new Error(error.message);
      insertadas += lote.length;
    }
  } catch (e: any) {
    return NextResponse.json(
      {
        error:
          `No se pudo guardar la lista: ${e?.message || e}. ` +
          'Verificá que hayas ejecutado supabase/whatsapp.sql en Supabase.',
      },
      { status: 500 },
    );
  }

  // Desactivar las filas anteriores (se conservan como historial).
  try {
    if (idMaxAntes > 0) {
      await supabase
        .from('whatsapp_price_items')
        .update({ activo: false })
        .lte('id', idMaxAntes)
        .eq('activo', true);
    }
  } catch {
    /* si falla, las nuevas igual están activas */
  }

  return NextResponse.json({
    ok: true,
    archivo: nombre,
    leidas: filas.length,
    insertadas,
    omitidas,
    con_precio_final: preparadas.filter((p) => p.precio_final).length,
    calculadas: preparadas.filter((p) => !p.precio_final).length,
    margen: config.margen_reparacion,
  });
}
