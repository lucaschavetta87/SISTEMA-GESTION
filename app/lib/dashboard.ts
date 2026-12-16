// ============================================================================
//  CONFIX – Agregaciones del dashboard (funciones puras, fáciles de probar).
//  - Fechas: se usa fecha_iso cuando existe y si no el texto dd/mm/aaaa.
//  - Las ventas canceladas nunca cuentan.
// ============================================================================

export interface VentaDash {
  id: number;
  fecha: string | null;
  fecha_iso: string | null;
  total: number | string | null;
  metodo_pago: string | null;
  estado: string | null;
  items: any;
  sucursal_id?: number | null;
}

export interface OrdenDash {
  id: number;
  fecha: string | null;
  fecha_entrega: string | null;
  estado_orden: string | null;
  seña?: number | string | null;
  saldo?: number | string | null;
  presupuesto_total?: number | string | null;
  nombre?: string | null;
  equipo?: string | null;
  falla?: string | null;
  reparaciones?: any;
  sucursal_id?: number | null;
}

export function dinero(valor: unknown): number {
  const n = Number(valor);
  return Number.isFinite(n) ? n : 0;
}

export function normalizarTexto(valor: unknown): string {
  return String(valor ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();
}

/** Convierte ISO, dd/mm/aaaa[, hh:mm:ss], timestamps, etc. a Date local. */
export function aFecha(valor: unknown): Date | null {
  if (valor === null || valor === undefined || valor === '') return null;
  if (valor instanceof Date) return Number.isNaN(valor.getTime()) ? null : valor;
  const s = String(valor).trim();
  const dmy = /^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (dmy) {
    return new Date(
      Number(dmy[3]), Number(dmy[2]) - 1, Number(dmy[1]),
      Number(dmy[4] || 0), Number(dmy[5] || 0), Number(dmy[6] || 0)
    );
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Clave local YYYY-MM-DD (para comparar días sin líos de zona horaria). */
export function claveDia(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function fechaDeVenta(v: VentaDash): Date | null {
  return aFecha(v.fecha_iso) ?? aFecha(v.fecha);
}

export function esVentaCancelada(v: VentaDash): boolean {
  return normalizarTexto(v.estado) === 'cancelada';
}

export function itemsDeVenta(v: VentaDash): any[] {
  if (Array.isArray(v.items)) return v.items;
  if (typeof v.items === 'string') {
    try {
      const parsed = JSON.parse(v.items);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

// ============================================================
// Gráfico: últimos 7 días (productos vs servicios)
// ============================================================

export interface DiaIngresos {
  clave: string;
  etiqueta: string;
  productos: number;
  servicios: number;
  total: number;
}

export function ingresosUltimos7Dias(ventas: VentaDash[], ordenes: OrdenDash[], hoy = new Date()): DiaIngresos[] {
  const dias: Date[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
    d.setDate(d.getDate() - i);
    dias.push(d);
  }

  const ventasPorDia = new Map<string, number>();
  for (const v of ventas) {
    if (esVentaCancelada(v)) continue;
    const f = fechaDeVenta(v);
    if (!f) continue;
    const k = claveDia(f);
    ventasPorDia.set(k, (ventasPorDia.get(k) ?? 0) + dinero(v.total));
  }

  const serviciosPorDia = new Map<string, number>();
  const sumarServicio = (fecha: Date | null, monto: number) => {
    if (!fecha || !monto) return;
    const k = claveDia(fecha);
    serviciosPorDia.set(k, (serviciosPorDia.get(k) ?? 0) + monto);
  };
  for (const o of ordenes) {
    sumarServicio(aFecha(o.fecha), dinero(o.seña));
    if (normalizarTexto(o.estado_orden) === 'entregado') {
      sumarServicio(aFecha(o.fecha_entrega), dinero(o.saldo));
    }
  }

  return dias.map((d) => {
    const k = claveDia(d);
    const productos = ventasPorDia.get(k) ?? 0;
    const servicios = serviciosPorDia.get(k) ?? 0;
    return {
      clave: k,
      etiqueta: `${d.getDate()}/${d.getMonth() + 1}`,
      productos,
      servicios,
      total: productos + servicios,
    };
  });
}

// ============================================================
// KPIs del día (con comparación contra ayer)
// ============================================================

export interface KpisDia {
  cajaHoy: number;
  cajaAyer: number;
  variacionCaja: number | null;
  ventasHoy: number;
  ventasAyer: number;
  variacionVentas: number | null;
  ticketPromedio: number;
  equiposTaller: number;
  deudaCC: number;
}

export function variacion(actual: number, anterior: number): number | null {
  if (!anterior) return null;
  return Math.round(((actual - anterior) / anterior) * 100);
}

export function kpisDelDia(ventas: VentaDash[], ordenes: OrdenDash[], hoy = new Date()): KpisDia {
  const kHoy = claveDia(hoy);
  const ayer = new Date(hoy);
  ayer.setDate(ayer.getDate() - 1);
  const kAyer = claveDia(ayer);

  const ventasHoyLista = ventas.filter((v) => !esVentaCancelada(v) && fechaDeVenta(v) && claveDia(fechaDeVenta(v)!) === kHoy);
  const ventasAyerLista = ventas.filter((v) => !esVentaCancelada(v) && fechaDeVenta(v) && claveDia(fechaDeVenta(v)!) === kAyer);

  const serviciosDelDia = (clave: string): number => {
    let total = 0;
    for (const o of ordenes) {
      const f = aFecha(o.fecha);
      if (f && claveDia(f) === clave) total += dinero(o.seña);
      if (normalizarTexto(o.estado_orden) === 'entregado') {
        const fe = aFecha(o.fecha_entrega);
        if (fe && claveDia(fe) === clave) total += dinero(o.saldo);
      }
    }
    return total;
  };

  const productosHoy = ventasHoyLista.reduce((a, v) => a + dinero(v.total), 0);
  const productosAyer = ventasAyerLista.reduce((a, v) => a + dinero(v.total), 0);
  const cajaHoy = productosHoy + serviciosDelDia(kHoy);
  const cajaAyer = productosAyer + serviciosDelDia(kAyer);

  const abiertas = ordenes.filter((o) => normalizarTexto(o.estado_orden) !== 'entregado');

  return {
    cajaHoy,
    cajaAyer,
    variacionCaja: variacion(cajaHoy, cajaAyer),
    ventasHoy: ventasHoyLista.length,
    ventasAyer: ventasAyerLista.length,
    variacionVentas: variacion(ventasHoyLista.length, ventasAyerLista.length),
    ticketPromedio: ventasHoyLista.length ? Math.round(productosHoy / ventasHoyLista.length) : 0,
    equiposTaller: abiertas.length,
    deudaCC: abiertas.reduce((a, o) => a + dinero(o.saldo), 0),
  };
}

// ============================================================
// Vendido hoy (preview)
// ============================================================

export interface VentaDelDia {
  id: number;
  hora: string;
  metodo: string;
  total: number;
  items: { nombre: string; unidades: number; precio: number; subtotal: number }[];
}

export function ventasDelDia(ventas: VentaDash[], hoy = new Date()): VentaDelDia[] {
  const k = claveDia(hoy);
  return ventas
    .filter((v) => !esVentaCancelada(v) && fechaDeVenta(v) && claveDia(fechaDeVenta(v)!) === k)
    .map((v) => {
      const f = fechaDeVenta(v)!;
      return {
        id: v.id,
        hora: f.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit' }),
        metodo: v.metodo_pago || '—',
        total: dinero(v.total),
        items: itemsDeVenta(v).map((i) => {
          const unidades = Number(i?.unidades ?? i?.cantidad ?? 1) || 1;
          const precio = dinero(i?.precio ?? i?.precio_unitario);
          return { nombre: String(i?.nombre ?? 'Ítem'), unidades, precio, subtotal: precio * unidades };
        }),
      };
    })
    .sort((a, b) => b.id - a.id);
}

export function ordenesDelDia(ordenes: OrdenDash[], hoy = new Date()): OrdenDash[] {
  const k = claveDia(hoy);
  return ordenes
    .filter((o) => {
      const f = aFecha(o.fecha);
      return f && claveDia(f) === k;
    })
    .sort((a, b) => b.id - a.id);
}

// ============================================================
// Rankings: productos y servicios (30 días / histórico)
// ============================================================

export interface RankingProducto {
  nombre: string;
  unidades: number;
  total: number;
}

export function rankingProductos(ventas: VentaDash[], desde: Date | null): RankingProducto[] {
  const mapa = new Map<string, RankingProducto>();
  for (const v of ventas) {
    if (esVentaCancelada(v)) continue;
    if (desde) {
      const f = fechaDeVenta(v);
      if (!f || f < desde) continue;
    }
    for (const i of itemsDeVenta(v)) {
      const nombre = String(i?.nombre ?? '').trim();
      if (!nombre) continue;
      const clave = normalizarTexto(nombre);
      const unidades = Number(i?.unidades ?? i?.cantidad ?? 1) || 1;
      const precio = dinero(i?.precio ?? i?.precio_unitario);
      const prev = mapa.get(clave) ?? { nombre, unidades: 0, total: 0 };
      prev.unidades += unidades;
      prev.total += precio * unidades;
      mapa.set(clave, prev);
    }
  }
  return [...mapa.values()].sort((a, b) => b.unidades - a.unidades || b.total - a.total);
}

const ETIQUETAS_REPARACION: Record<string, string> = {
  pantalla: 'Cambio de pantalla',
  bateria: 'Cambio de batería',
  revision: 'Revisión general',
  modulo: 'Cambio de módulo',
  pin_carga: 'Pin de carga',
  camara: 'Cambio de cámara',
  vidrio: 'Vidrio templado',
  backup: 'Backup / software',
  cuenta_google: 'Cuenta Google',
};

function reparacionesDe(o: OrdenDash): Record<string, any> {
  if (!o.reparaciones) return {};
  if (typeof o.reparaciones === 'object') return o.reparaciones as Record<string, any>;
  try {
    const parsed = JSON.parse(String(o.reparaciones));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

/** Tipos de servicio de una orden, sin repetir dentro de la misma orden. */
export function serviciosDeOrden(o: OrdenDash): string[] {
  const set = new Set<string>();

  const falla = normalizarTexto(o.falla);
  const reglas: [RegExp, string][] = [
    [/modulo/, 'Cambio de módulo'],
    [/pantalla/, 'Cambio de pantalla'],
    [/bateria/, 'Cambio de batería'],
    [/pin de carga|cargador|conector/, 'Pin de carga'],
    [/camara/, 'Cambio de cámara'],
    [/cuenta (de )?google|sacar cuenta/, 'Cuenta Google'],
    [/backup|respaldo|software/, 'Backup / software'],
    [/vidrio/, 'Vidrio templado'],
    [/revision/, 'Revisión general'],
  ];
  for (const [re, etiqueta] of reglas) if (re.test(falla)) set.add(etiqueta);

  const rep = reparacionesDe(o);
  for (const [clave, valor] of Object.entries(rep)) {
    if (!valor) continue;
    const etiqueta = ETIQUETAS_REPARACION[clave] || clave.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
    set.add(etiqueta);
  }

  return [...set];
}

export interface RankingServicio {
  nombre: string;
  cantidad: number;
}

export function rankingServicios(ordenes: OrdenDash[], desde: Date | null): RankingServicio[] {
  const mapa = new Map<string, number>();
  for (const o of ordenes) {
    if (desde) {
      const f = aFecha(o.fecha);
      if (!f || f < desde) continue;
    }
    for (const servicio of serviciosDeOrden(o)) {
      mapa.set(servicio, (mapa.get(servicio) ?? 0) + 1);
    }
  }
  return [...mapa.entries()]
    .map(([nombre, cantidad]) => ({ nombre, cantidad }))
    .sort((a, b) => b.cantidad - a.cantidad);
}

export function haceDias(dias: number, hoy = new Date()): Date {
  const d = new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate());
  d.setDate(d.getDate() - dias);
  return d;
}

export function fmtMoneda(valor: unknown): string {
  const n = dinero(valor);
  if (!n) return '$0';
  return '$' + n.toLocaleString('es-AR', { maximumFractionDigits: 0 });
}

export function fmtMonedaCorta(valor: unknown): string {
  const n = dinero(valor);
  if (Math.abs(n) >= 1_000_000) return '$' + (n / 1_000_000).toFixed(1).replace('.0', '') + 'M';
  if (Math.abs(n) >= 1_000) return '$' + Math.round(n / 1_000) + 'k';
  return '$' + n;
}
