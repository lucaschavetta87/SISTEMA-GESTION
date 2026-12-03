import { supabase } from '../../supabase';
import { obtenerConfig } from './config';

// Lista de precios de repuestos.
//
// REGLA DE NEGOCIO: el precio de venta de una reparacion es el costo del
// repuesto + el margen configurado. Con el margen por defecto (150%) el
// precio final es costo x 2,5. Ej: costo $10.000 -> final $25.000.
//
// El costo y el margen NUNCA salen hacia Gemini: la tool devuelve solo el
// precio final.

export interface PrecioPublico {
  repuesto: string;
  marca: string | null;
  modelo: string | null;
  categoria: string | null;
  precio_final: number | null;
}

export interface PrecioAdmin extends PrecioPublico {
  id: number;
  precio_costo: number;
  archivo_origen: string | null;
}

/** Precio final a partir del costo, redondeado a $100 hacia arriba/abajo. */
export function calcularPrecioFinal(costo: number, margen: number): number | null {
  if (!Number.isFinite(costo) || costo <= 0) return null;
  const factor = 1 + (Number.isFinite(margen) ? margen : 150) / 100;
  const bruto = costo * factor;
  return Math.round(bruto / 100) * 100;
}

/**
 * Precio final de una fila: si el Excel trae `precio_final` se respeta;
 * si no, se calcula con el margen configurado.
 */
export function resolverPrecioFinal(fila: any, margen: number): number | null {
  const guardado = Number(fila?.precio_final);
  if (Number.isFinite(guardado) && guardado > 0) return guardado;
  return calcularPrecioFinal(Number(fila?.precio_costo), margen);
}

function texto(valor: unknown): string {
  return valor === null || valor === undefined ? '' : String(valor).trim();
}

/** Busca repuestos y devuelve SOLO el precio final (nunca el costo). */
export async function buscarPrecioRepuesto(args: {
  termino?: string;
  marca?: string;
  modelo?: string;
}): Promise<{ total: number; repuestos: PrecioPublico[]; aviso?: string }> {
  const termino = texto(args?.termino).slice(0, 80);
  const marca = texto(args?.marca).slice(0, 40);
  const modelo = texto(args?.modelo).slice(0, 40);

  if (!termino && !marca && !modelo) {
    return { total: 0, repuestos: [], aviso: 'Falta el repuesto o modelo a buscar.' };
  }

  const patron = `%${(termino || modelo || marca).replace(/[%_,()*\\]/g, ' ')}%`;

  let q = supabase
    .from('whatsapp_price_items')
    .select('repuesto, marca, modelo, categoria, precio_costo, precio_final')
    .eq('activo', true);

  // Se busca por cualquiera de los campos descriptivos.
  q = q.or(
    `repuesto.ilike.${patron},marca.ilike.${patron},modelo.ilike.${patron},categoria.ilike.${patron}`,
  );

  if (marca) q = q.ilike('marca', `%${marca.replace(/[%_,()*\\]/g, ' ')}%`);
  if (modelo) q = q.ilike('modelo', `%${modelo.replace(/[%_,()*\\]/g, ' ')}%`);

  const { data, error } = await q.order('repuesto', { ascending: true }).limit(15);

  if (error) {
    return {
      total: 0,
      repuestos: [],
      aviso: `No pude consultar la lista de precios: ${error.message}`,
    };
  }

  const config = await obtenerConfig();
  const filas = data ?? [];

  const repuestos = filas.map((f: any) => ({
    repuesto: texto(f.repuesto),
    marca: texto(f.marca) || null,
    modelo: texto(f.modelo) || null,
    categoria: texto(f.categoria) || null,
    precio_final: resolverPrecioFinal(f, config.margen_reparacion),
  }));

  return {
    total: repuestos.length,
    repuestos,
    ...(repuestos.length === 0
      ? { aviso: 'No hay coincidencias en la lista de precios. Consultar en el local.' }
      : {}),
  };
}

/** Resumen de la lista activa para la UI del BOT. */
export async function resumenPrecios(): Promise<{
  activos: number;
  archivo: string | null;
  items: PrecioAdmin[];
}> {
  const { data, error } = await supabase
    .from('whatsapp_price_items')
    .select('id, repuesto, marca, modelo, categoria, precio_costo, precio_final, archivo_origen')
    .eq('activo', true)
    .order('repuesto', { ascending: true })
    .limit(300);

  if (error) {
    throw new Error(
      `No se pudo leer whatsapp_price_items: ${error.message}. ` +
        'Verificá que hayas ejecutado supabase/whatsapp.sql en Supabase.',
    );
  }

  const config = await obtenerConfig();
  const filas = data ?? [];

  const { count } = await supabase
    .from('whatsapp_price_items')
    .select('id', { count: 'exact', head: true })
    .eq('activo', true);

  const items: PrecioAdmin[] = filas.map((f: any) => ({
    id: Number(f.id),
    repuesto: texto(f.repuesto),
    marca: texto(f.marca) || null,
    modelo: texto(f.modelo) || null,
    categoria: texto(f.categoria) || null,
    precio_costo: Number(f.precio_costo) || 0,
    precio_final: resolverPrecioFinal(f, config.margen_reparacion),
    archivo_origen: texto(f.archivo_origen) || null,
  }));

  const archivo = items.find((i) => i.archivo_origen)?.archivo_origen ?? null;

  return { activos: count ?? items.length, archivo, items };
}
