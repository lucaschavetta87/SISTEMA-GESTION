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

function normalizar(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/**
 * Texto normalizado que se guarda junto a cada precio para que la busqueda no
 * dependa de acentos ni mayusculas ("bateria" encuentra "Batería").
 */
export function normalizarBusqueda(...partes: unknown[]): string {
  return normalizar(partes.map(texto).filter(Boolean).join(' '))
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

// Palabras que no aportan al repuesto buscado ("cuanto sale cambiar la...").
const PALABRAS_VACIAS = new Set([
  'de', 'del', 'la', 'las', 'el', 'los', 'un', 'una', 'unos', 'unas', 'y', 'o', 'u',
  'para', 'por', 'con', 'sin', 'mi', 'mis', 'me', 'te', 'se', 'que', 'como', 'cual',
  'cuanto', 'cuanta', 'cuantos', 'cuantas', 'sale', 'salen', 'salir', 'sacar',
  'cambiar', 'cambia', 'cambio', 'cambian', 'precio', 'precios', 'costo', 'cuesta',
  'reparar', 'reparacion', 'arreglar', 'arreglo', 'necesito', 'quiero', 'quisiera',
  'hola', 'buenas', 'buen', 'dia', 'tardes', 'noches', 'favor', 'gracias', 'es', 'son',
]);

function palabras(valor: string): string[] {
  return normalizar(valor)
    .split(/[^a-z0-9]+/)
    .filter((p) => (p.length >= 2 || /\d/.test(p)) && !PALABRAS_VACIAS.has(p));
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

  const tokensTermino = palabras(termino);
  const tokens = Array.from(
    new Set([...tokensTermino, ...palabras(marca), ...palabras(modelo)]),
  );

  // Si todo lo que vino son palabras vacias, usamos el texto crudo.
  if (!tokens.length) {
    const crudo = normalizar(termino || modelo || marca)
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();
    tokens.push(...crudo.split(' ').filter(Boolean));
  }
  if (!tokens.length) {
    return { total: 0, repuestos: [], aviso: 'No hay coincidencias en la lista de precios. Consultar en el local.' };
  }

  let q = supabase
    .from('whatsapp_price_items')
    .select('repuesto, marca, modelo, categoria, precio_costo, precio_final')
    .eq('activo', true);

  // Busqueda amplia sobre el texto normalizado; luego filtramos en memoria
  // para exigir que esten todos los datos (repuesto + marca + modelo).
  q = q.or(tokens.map((t) => `busqueda.ilike.%${t}%`).join(','));

  const { data, error } = await q.order('repuesto', { ascending: true }).limit(300);

  if (error) {
    return {
      total: 0,
      repuestos: [],
      aviso: `No pude consultar la lista de precios: ${error.message}`,
    };
  }

  const candidatas = data ?? [];
  const textoDeFila = (f: any) =>
    normalizarBusqueda(f.repuesto, f.marca, f.modelo, f.categoria);

  let filas = candidatas.filter((f) => tokens.every((t) => textoDeFila(f).includes(t)));

  // Si no hay coincidencia exacta con todos los terminos, probamos con la
  // palabra mas larga del repuesto (suele ser la mas descriptiva).
  if (!filas.length) {
    const principal = (tokensTermino.length ? tokensTermino : tokens)
      .slice()
      .sort((a, b) => b.length - a.length)[0];
    if (principal) filas = candidatas.filter((f) => textoDeFila(f).includes(principal));
  }

  const config = await obtenerConfig();
  const repuestos = filas
    .map((f: any) => ({
      repuesto: texto(f.repuesto),
      marca: texto(f.marca) || null,
      modelo: texto(f.modelo) || null,
      categoria: texto(f.categoria) || null,
      precio_final: resolverPrecioFinal(f, config.margen_reparacion),
    }))
    .slice(0, 15);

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
