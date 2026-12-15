// Herramientas del bot de WhatsApp. Es el allowlist de lo que Gemini puede
// consultar. El modelo NUNCA escribe SQL ni recibe libremente la base.
//
// Reglas:
//   - `select` siempre con columnas explícitas (nunca `*`).
//   - Nunca se devuelve el costo de un repuesto ni el margen: solo el precio
//     final de reparación (ver prices.ts).
//   - No se devuelven PINs ni fotos de equipos.

import { supabase } from '../../supabase';
import { buscarPrecioRepuesto } from './prices';
import { escalarAlJefe } from './jefe';

export interface ContextoWhatsApp {
  telefono: string;
  nombre?: string;
}

// ============================================================
// Declaraciones para function calling
// ============================================================

const DECL_BUSCAR_PRECIO = {
  name: 'buscar_precio_repuesto',
  description:
    'Busca el precio final de reparación de un repuesto, pantalla, módulo o batería en la lista de precios del negocio. Devuelve SOLO el precio final al público. Usar cuando preguntan cuánto sale cambiar una pantalla, módulo, batería o repuesto.',
  parameters: {
    type: 'object',
    properties: {
      termino: {
        type: 'string',
        description: 'Repuesto o modelo a buscar. Ej: "pantalla Samsung A54", "batería iPhone 11", "módulo Moto G54".',
      },
      marca: {
        type: 'string',
        description: 'Opcional. Marca del equipo. Ej: "Samsung", "Xiaomi", "Motorola", "Apple".',
      },
      modelo: {
        type: 'string',
        description: 'Opcional. Modelo exacto del equipo. Ej: "A54", "Redmi Note 12", "iPhone 11".',
      },
    },
    required: ['termino'],
  },
};

const DECL_BUSCAR_STOCK = {
  name: 'buscar_stock',
  description:
    'Busca productos y accesorios en el stock del local por nombre o código. Usar para consultar disponibilidad o precio de venta de productos. NO usar para reparaciones.',
  parameters: {
    type: 'object',
    properties: {
      termino: {
        type: 'string',
        description: 'Producto, marca, modelo o código. Ej: "cable tipo C", "funda A54", "cargador".',
      },
    },
    required: ['termino'],
  },
};

const DECL_BUSCAR_ORDEN = {
  name: 'buscar_orden',
  description:
    'Busca órdenes de trabajo (reparaciones) por nombre del cliente, teléfono o equipo. Usar cuando el cliente pregunta por el estado de su reparación, presupuesto o saldo.',
  parameters: {
    type: 'object',
    properties: {
      termino: {
        type: 'string',
        description: 'Nombre del cliente, teléfono o modelo del equipo.',
      },
    },
    required: ['termino'],
  },
};

const DECL_ESCALAR_JEFE = {
  name: 'escalar_al_jefe',
  description:
    'Usar SOLO cuando no podés responder con certeza (precio que no está cargado, disponibilidad dudosa, datos del local que no tenés). Guarda la consulta del cliente y se la manda al dueño, que responderá. Nunca la uses para inventar una respuesta.',
  parameters: {
    type: 'object',
    properties: {
      pregunta: { type: 'string', description: 'La consulta del cliente, resumida tal como la hizo.' },
      contexto: { type: 'string', description: 'Opcional: contexto útil para el dueño (producto, modelo, etc.).' },
    },
    required: ['pregunta'],
  },
};

export const TOOLS_WHATSAPP = [
  { functionDeclarations: [DECL_BUSCAR_PRECIO, DECL_BUSCAR_STOCK, DECL_BUSCAR_ORDEN, DECL_ESCALAR_JEFE] },
];

// ============================================================
// Columnas permitidas
// ============================================================

const COLS_STOCK = 'nombre,codigo,cantidad,precio_venta,precio,categoria';
const COLS_ORDEN =
  'id,nombre,telefono,equipo,tipo_equipo,marca,marca_otra,falla,estado_orden,estado_general,fecha,fecha_entrega,presupuesto_total,saldo,es_cuenta_corriente';

function texto(valor: unknown): string {
  return valor === null || valor === undefined ? '' : String(valor).trim();
}

function precioDe(fila: any): number {
  const n = Number(fila?.precio_venta) || Number(fila?.precio) || 0;
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// ============================================================
// Herramientas
// ============================================================

async function buscarStock(args: any) {
  const termino = texto(args?.termino).slice(0, 80);
  if (!termino) return { productos: [], total: 0, aviso: 'Falta el término de búsqueda.' };

  const patron = `%${termino.replace(/[%_,()*\\]/g, ' ')}%`;

  const { data, error } = await supabase
    .from('stock')
    .select(COLS_STOCK)
    .or(`nombre.ilike.${patron},codigo.ilike.${patron}`)
    .order('nombre', { ascending: true })
    .limit(15);

  if (error) return { error: `No pude consultar el stock: ${error.message}` };

  const filas = data ?? [];
  return {
    total: filas.length,
    productos: filas.map((f: any) => ({
      nombre: texto(f.nombre),
      codigo: texto(f.codigo) || null,
      cantidad: Number(f.cantidad) || 0,
      precio_venta: precioDe(f),
      categoria: texto(f.categoria) || null,
    })),
  };
}

async function buscarOrden(args: any, ctx: ContextoWhatsApp) {
  const termino = texto(args?.termino).slice(0, 80);

  let q = supabase.from('ordenes').select(COLS_ORDEN);

  if (termino) {
    const patron = `%${termino.replace(/[%_,()*\\]/g, ' ')}%`;
    q = q.or(`nombre.ilike.${patron},telefono.ilike.${patron},equipo.ilike.${patron}`);
  } else if (ctx.telefono) {
    // Sin término: mostramos solo las órdenes del número que escribe.
    q = q.ilike('telefono', `%${ctx.telefono.replace(/[%_,()*\\]/g, ' ')}%`);
  } else {
    return { ordenes: [], total: 0, aviso: 'Falta nombre, teléfono o equipo.' };
  }

  const { data, error } = await q.order('id', { ascending: false }).limit(10);
  if (error) return { error: `No pude consultar las órdenes: ${error.message}` };

  const filas = data ?? [];
  return {
    total: filas.length,
    ordenes: filas.map((f: any) => ({
      numero: texto(f.id),
      cliente: texto(f.nombre),
      equipo: [texto(f.tipo_equipo), texto(f.marca_otra) || texto(f.marca), texto(f.equipo)]
        .filter(Boolean)
        .join(' '),
      falla: texto(f.falla) || null,
      estado: texto(f.estado_orden) || 'sin estado',
      diagnostico: texto(f.estado_general) || null,
      fecha_ingreso: texto(f.fecha) || null,
      fecha_entrega: texto(f.fecha_entrega) || null,
      presupuesto: Number(f.presupuesto_total) || 0,
      saldo: Number(f.saldo) || 0,
      cuenta_corriente: Boolean(f.es_cuenta_corriente),
    })),
  };
}

// ============================================================
// Dispatcher
// ============================================================

export async function ejecutarTool(nombre: string, args: any, ctx: ContextoWhatsApp): Promise<any> {
  try {
    switch (nombre) {
      case 'buscar_precio_repuesto':
        return await buscarPrecioRepuesto(args ?? {});
      case 'buscar_stock':
        return await buscarStock(args ?? {});
      case 'buscar_orden':
        return await buscarOrden(args ?? {}, ctx);
      case 'escalar_al_jefe':
        return await escalarAlJefe(args ?? {}, ctx);
      default:
        return { error: `Herramienta desconocida: ${nombre}` };
    }
  } catch (e: any) {
    return { error: `Fallo ejecutando ${nombre}: ${e?.message ?? e}` };
  }
}

export const NOMBRES_TOOLS = TOOLS_WHATSAPP[0].functionDeclarations.map((t) => t.name);
