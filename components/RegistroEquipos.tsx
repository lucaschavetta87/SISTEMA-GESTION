"use client";

import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '../app/supabase';

// ============================================================================
//  Registro de Equipos – módulo interno exclusivo del administrador.
//  Barrera simple de UI con clave fija (no es seguridad real: la app usa la
//  anon key). Permite alta, edición, borrado y marcar vendido / en stock.
// ============================================================================

interface Props {
  darkMode?: boolean;
}

interface Equipo {
  id: number;
  tipo_equipo: string | null;
  marca: string | null;
  modelo: string | null;
  foto_url: string | null;
  precio_costo: number | string | null;
  moneda: 'ARS' | 'USD' | null;
  proveedor: string | null;
  condicion: string | null;
  detalles: string | null;
  precio_final_estimado: number | string | null;
  estado: 'stock' | 'vendido';
  vendido_at: string | null;
  created_at: string;
}

const CLAVE = '0906';
const CLAVE_STORAGE = 'confix_registro_equipos_abierto';

const TIPOS = ['Celular', 'Notebook', 'Computadora', 'Tablet', 'Impresora', 'Monitor', 'Otro'];
const MARCAS = [
  'Samsung', 'Motorola', 'Xiaomi', 'Apple', 'Huawei', 'LG', 'Nokia', 'TCL', 'Sony',
  'HP', 'Lenovo', 'Dell', 'Asus', 'Acer', 'Otro',
];
const CONDICIONES = ['Nuevo', 'Usado', 'Reacondicionado', 'Para repuesto'];

const FORM_VACIO = {
  tipo_equipo: '',
  marca: '',
  modelo: '',
  foto_url: '',
  precio_costo: '',
  moneda: 'ARS' as 'ARS' | 'USD',
  proveedor: '',
  condicion: '',
  detalles: '',
  precio_final_estimado: '',
};

type EstadoFiltro = 'todos' | 'stock' | 'vendido';
type Orden = 'reciente' | 'nombre' | 'precio_asc' | 'precio_desc';

function fmtMoneda(valor: unknown, moneda: string = 'ARS'): string {
  const n = Number(valor);
  if (!Number.isFinite(n) || n <= 0) return '—';
  if (moneda === 'USD') {
    return 'US$ ' + n.toLocaleString('es-AR', { maximumFractionDigits: 2 });
  }
  return '$ ' + n.toLocaleString('es-AR', { maximumFractionDigits: 0 });
}

function numeroONull(valor: string): number | null {
  const limpio = String(valor ?? '').trim();
  if (!limpio) return null;
  const n = Number(limpio.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function nombreDe(e: Equipo): string {
  const partes = [e.marca, e.modelo].filter(Boolean).join(' ').trim();
  return partes || e.tipo_equipo || 'Equipo sin nombre';
}

export default function RegistroEquipos({ darkMode = true }: Props) {
  const [abierto, setAbierto] = useState(false);
  const [clave, setClave] = useState('');
  const [errorClave, setErrorClave] = useState('');

  const [equipos, setEquipos] = useState<Equipo[]>([]);
  const [cargando, setCargando] = useState(false);
  const [form, setForm] = useState({ ...FORM_VACIO });
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);

  const [busqueda, setBusqueda] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<EstadoFiltro>('todos');
  const [orden, setOrden] = useState<Orden>('reciente');
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    input: darkMode ? '#0f172a' : '#ffffff',
    row: darkMode ? '#0f172a' : '#f1f5f9',
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: theme.card,
    borderRadius: '20px',
    border: `1px solid ${theme.border}`,
    padding: '20px',
    boxShadow: darkMode ? '0 4px 15px rgba(0,0,0,0.25)' : '0 4px 12px rgba(0,0,0,0.05)',
  };

  const inputStyle: React.CSSProperties = {
    width: '100%',
    padding: '11px 12px',
    borderRadius: '10px',
    border: `1px solid ${theme.border}`,
    backgroundColor: theme.input,
    color: theme.text,
    outline: 'none',
    boxSizing: 'border-box',
  };

  const labelStyle: React.CSSProperties = {
    display: 'block',
    fontSize: '0.7rem',
    fontWeight: 700,
    textTransform: 'uppercase',
    letterSpacing: '0.4px',
    color: theme.subtext,
    marginBottom: '5px',
  };

  const boton = (variante: 'primario' | 'secundario' | 'peligro' | 'ok'): React.CSSProperties => {
    const colores = {
      primario: { backgroundColor: '#6366f1', color: '#fff' },
      secundario: { backgroundColor: darkMode ? '#334155' : '#e2e8f0', color: theme.text },
      peligro: { backgroundColor: 'rgba(239,68,68,0.12)', color: '#ef4444', border: '1px solid rgba(239,68,68,0.4)' },
      ok: { backgroundColor: 'rgba(16,185,129,0.12)', color: '#10b981', border: '1px solid rgba(16,185,129,0.4)' },
    }[variante];
    return {
      padding: '10px 14px',
      borderRadius: '10px',
      border: 'none',
      fontWeight: 700,
      cursor: 'pointer',
      ...colores,
      ...(variante !== 'primario' ? { border: colores.border } : {}),
    };
  };

  // ------------------------------------------------------------ acceso
  useEffect(() => {
    try {
      if (sessionStorage.getItem(CLAVE_STORAGE) === '1') setAbierto(true);
    } catch {
      /* almacenamiento no disponible */
    }
  }, []);

  const desbloquear = (e: React.FormEvent) => {
    e.preventDefault();
    if (clave.trim() !== CLAVE) {
      setErrorClave('Clave incorrecta.');
      return;
    }
    try {
      sessionStorage.setItem(CLAVE_STORAGE, '1');
    } catch {}
    setClave('');
    setErrorClave('');
    setAbierto(true);
  };

  const bloquear = () => {
    try {
      sessionStorage.removeItem(CLAVE_STORAGE);
    } catch {}
    setAbierto(false);
    setForm({ ...FORM_VACIO });
    setEditandoId(null);
  };

  // ------------------------------------------------------------ datos
  const cargar = async () => {
    setCargando(true);
    const { data, error } = await supabase
      .from('registro_equipos')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) setMensaje({ tipo: 'err', texto: 'No se pudo cargar el registro: ' + error.message });
    else setEquipos((data ?? []) as Equipo[]);
    setCargando(false);
  };

  useEffect(() => {
    if (abierto) cargar();
  }, [abierto]);

  useEffect(() => {
    if (!mensaje) return;
    const t = setTimeout(() => setMensaje(null), 4000);
    return () => clearTimeout(t);
  }, [mensaje]);

  // ------------------------------------------------------------ foto
  const subirFoto = async (archivo: File) => {
    setSubiendo(true);
    try {
      const nombre = `equipos/${Date.now()}_${archivo.name.replace(/\s+/g, '_')}`;
      const { error } = await supabase.storage.from('imagenes_stock').upload(nombre, archivo);
      if (error) throw error;
      const { data } = supabase.storage.from('imagenes_stock').getPublicUrl(nombre);
      setForm((prev) => ({ ...prev, foto_url: data.publicUrl }));
    } catch (e: any) {
      setMensaje({ tipo: 'err', texto: 'No se pudo subir la foto: ' + (e?.message ?? e) });
    } finally {
      setSubiendo(false);
    }
  };

  // ------------------------------------------------------------ guardar
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.tipo_equipo && !form.marca && !form.modelo) {
      setMensaje({ tipo: 'err', texto: 'Cargá al menos tipo, marca o modelo del equipo.' });
      return;
    }
    setGuardando(true);

    const datos = {
      tipo_equipo: form.tipo_equipo.trim() || null,
      marca: form.marca.trim() || null,
      modelo: form.modelo.trim() || null,
      foto_url: form.foto_url || null,
      precio_costo: numeroONull(form.precio_costo),
      moneda: form.moneda || 'ARS',
      proveedor: form.proveedor.trim() || null,
      condicion: form.condicion.trim() || null,
      detalles: form.detalles.trim() || null,
      precio_final_estimado: numeroONull(form.precio_final_estimado),
      updated_at: new Date().toISOString(),
    };

    const { error } = editandoId
      ? await supabase.from('registro_equipos').update(datos).eq('id', editandoId)
      : await supabase.from('registro_equipos').insert([datos]);

    if (error) {
      setMensaje({ tipo: 'err', texto: 'No se pudo guardar: ' + error.message });
    } else {
      setMensaje({ tipo: 'ok', texto: editandoId ? 'Equipo actualizado.' : 'Equipo registrado.' });
      setForm({ ...FORM_VACIO });
      setEditandoId(null);
      await cargar();
    }
    setGuardando(false);
  };

  const editar = (eq: Equipo) => {
    setEditandoId(eq.id);
    setForm({
      tipo_equipo: eq.tipo_equipo ?? '',
      marca: eq.marca ?? '',
      modelo: eq.modelo ?? '',
      foto_url: eq.foto_url ?? '',
      precio_costo: eq.precio_costo === null ? '' : String(eq.precio_costo),
      moneda: eq.moneda === 'USD' ? 'USD' : 'ARS',
      proveedor: eq.proveedor ?? '',
      condicion: eq.condicion ?? '',
      detalles: eq.detalles ?? '',
      precio_final_estimado: eq.precio_final_estimado === null ? '' : String(eq.precio_final_estimado),
    });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const borrar = async (eq: Equipo) => {
    if (!window.confirm(`¿Borrar "${nombreDe(eq)}"? Esta acción no se puede deshacer.`)) return;
    const { error } = await supabase.from('registro_equipos').delete().eq('id', eq.id);
    if (error) setMensaje({ tipo: 'err', texto: 'No se pudo borrar: ' + error.message });
    else {
      setMensaje({ tipo: 'ok', texto: 'Equipo borrado.' });
      if (editandoId === eq.id) {
        setEditandoId(null);
        setForm({ ...FORM_VACIO });
      }
      await cargar();
    }
  };

  const cambiarEstado = async (eq: Equipo) => {
    const vendido = eq.estado !== 'vendido';
    const { error } = await supabase
      .from('registro_equipos')
      .update({
        estado: vendido ? 'vendido' : 'stock',
        vendido_at: vendido ? new Date().toISOString() : null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', eq.id);
    if (error) setMensaje({ tipo: 'err', texto: 'No se pudo actualizar: ' + error.message });
    else await cargar();
  };

  // ------------------------------------------------------------ lista
  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    let lista = equipos.filter((e) => {
      if (filtroEstado !== 'todos' && e.estado !== filtroEstado) return false;
      if (!q) return true;
      return [nombreDe(e), e.tipo_equipo, e.marca, e.modelo, e.proveedor, e.condicion, e.detalles]
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q));
    });
    const precio = (e: Equipo) => Number(e.precio_final_estimado ?? e.precio_costo ?? 0) || 0;
    if (orden === 'nombre') lista = [...lista].sort((a, b) => nombreDe(a).localeCompare(nombreDe(b), 'es'));
    if (orden === 'precio_asc') lista = [...lista].sort((a, b) => precio(a) - precio(b));
    if (orden === 'precio_desc') lista = [...lista].sort((a, b) => precio(b) - precio(a));
    return lista;
  }, [equipos, busqueda, filtroEstado, orden]);

  const totales = useMemo(() => {
    const stock = equipos.filter((e) => e.estado === 'stock');
    const vendidos = equipos.filter((e) => e.estado === 'vendido');
    const sumar = (lista: Equipo[], campo: 'precio_costo' | 'precio_final_estimado') => {
      const r = { ARS: 0, USD: 0 };
      for (const e of lista) {
        const m = e.moneda === 'USD' ? 'USD' : 'ARS';
        r[m] += Number(e[campo]) || 0;
      }
      return r;
    };
    return {
      stock: stock.length,
      vendidos: vendidos.length,
      costoStock: sumar(stock, 'precio_costo'),
      estimadoStock: sumar(stock, 'precio_final_estimado'),
    };
  }, [equipos]);

  const montoMixto = (m: { ARS: number; USD: number }): string => {
    const partes: string[] = [];
    if (m.ARS > 0) partes.push(fmtMoneda(m.ARS, 'ARS'));
    if (m.USD > 0) partes.push(fmtMoneda(m.USD, 'USD'));
    return partes.join(' · ') || '—';
  };

  const costo = numeroONull(form.precio_costo) ?? 0;
  const estimado = numeroONull(form.precio_final_estimado) ?? 0;
  const margen = costo > 0 && estimado > 0 ? Math.round(((estimado - costo) / costo) * 100) : null;

  // ------------------------------------------------------------ bloqueado
  if (!abierto) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', padding: '30px 10px' }}>
        <form
          onSubmit={desbloquear}
          style={{ ...cardStyle, width: '100%', maxWidth: '360px', textAlign: 'center', padding: '30px 24px' }}
        >
          <div style={{ fontSize: '2.2rem', marginBottom: '8px' }}>🔒</div>
          <h2 style={{ margin: '0 0 6px', color: theme.text, fontWeight: 800 }}>Registro Equipos</h2>
          <p style={{ margin: '0 0 18px', color: theme.subtext, fontSize: '0.85rem' }}>
            Sección interna del administrador.
          </p>
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            placeholder="Clave de acceso"
            value={clave}
            onChange={(e) => setClave(e.target.value)}
            style={{ ...inputStyle, textAlign: 'center', letterSpacing: '6px', fontWeight: 700, marginBottom: '10px' }}
          />
          {errorClave && (
            <div style={{ color: '#ef4444', fontSize: '0.8rem', fontWeight: 700, marginBottom: '10px' }}>
              {errorClave}
            </div>
          )}
          <button type="submit" style={{ ...boton('primario'), width: '100%' }}>
            Entrar
          </button>
        </form>
      </div>
    );
  }

  // ------------------------------------------------------------ contenido
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>
      {/* HEADER */}
      <div className="r-wrap r-gap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
          <h2 style={{ margin: 0, color: theme.text, fontWeight: 800 }}>🗂️ Registro Equipos</h2>
          <div style={{ color: theme.subtext, fontSize: '0.8rem' }}>Uso interno del administrador</div>
        </div>
        <button onClick={bloquear} style={boton('secundario')}>🔒 Bloquear</button>
      </div>

      {mensaje && (
        <div
          style={{
            padding: '10px 14px',
            borderRadius: '10px',
            fontWeight: 600,
            fontSize: '0.85rem',
            backgroundColor: mensaje.tipo === 'ok' ? 'rgba(16,185,129,0.12)' : 'rgba(239,68,68,0.12)',
            color: mensaje.tipo === 'ok' ? '#10b981' : '#ef4444',
            border: `1px solid ${mensaje.tipo === 'ok' ? 'rgba(16,185,129,0.4)' : 'rgba(239,68,68,0.4)'}`,
          }}
        >
          {mensaje.texto}
        </div>
      )}

      {/* TOTALES */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '12px' }}>
        {[
          { etiqueta: 'En stock', valor: String(totales.stock), color: '#10b981' },
          { etiqueta: 'Vendidos', valor: String(totales.vendidos), color: '#f59e0b' },
          { etiqueta: 'Costo en stock', valor: montoMixto(totales.costoStock), color: theme.text },
          { etiqueta: 'Valor estimado', valor: montoMixto(totales.estimadoStock), color: '#6366f1' },
        ].map((t) => (
          <div key={t.etiqueta} style={{ ...cardStyle, padding: '14px 16px' }}>
            <div style={{ fontSize: '0.68rem', textTransform: 'uppercase', letterSpacing: '0.5px', color: theme.subtext, fontWeight: 700 }}>
              {t.etiqueta}
            </div>
            <div style={{ fontSize: '1.25rem', fontWeight: 900, color: t.color, marginTop: '2px' }}>{t.valor}</div>
          </div>
        ))}
      </div>

      {/* FORMULARIO */}
      <form onSubmit={guardar} style={cardStyle}>
        <h3 style={{ margin: '0 0 14px', color: theme.text, fontSize: '1rem', fontWeight: 800 }}>
          {editandoId ? '✏️ Editar equipo' : '➕ Nuevo equipo'}
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
          <div>
            <label style={labelStyle}>Tipo de equipo</label>
            <input list="reg-tipos" placeholder="Celular, Notebook…" value={form.tipo_equipo} onChange={(e) => setForm({ ...form, tipo_equipo: e.target.value })} style={inputStyle} />
            <datalist id="reg-tipos">{TIPOS.map((t) => <option key={t} value={t} />)}</datalist>
          </div>

          <div>
            <label style={labelStyle}>Marca</label>
            <input list="reg-marcas" placeholder="Samsung, Lenovo…" value={form.marca} onChange={(e) => setForm({ ...form, marca: e.target.value })} style={inputStyle} />
            <datalist id="reg-marcas">{MARCAS.map((m) => <option key={m} value={m} />)}</datalist>
          </div>

          <div>
            <label style={labelStyle}>Modelo</label>
            <input placeholder="A54, ThinkPad E14…" value={form.modelo} onChange={(e) => setForm({ ...form, modelo: e.target.value })} style={inputStyle} />
          </div>

          <div>
            <label style={labelStyle}>Condición</label>
            <input list="reg-condiciones" placeholder="Nuevo, Usado…" value={form.condicion} onChange={(e) => setForm({ ...form, condicion: e.target.value })} style={inputStyle} />
            <datalist id="reg-condiciones">{CONDICIONES.map((c) => <option key={c} value={c} />)}</datalist>
          </div>

          <div>
            <label style={labelStyle}>Proveedor</label>
            <input placeholder="Nombre del proveedor" value={form.proveedor} onChange={(e) => setForm({ ...form, proveedor: e.target.value })} style={inputStyle} />
          </div>

          <div>
            <label style={labelStyle}>Precio de costo</label>
            <input type="number" min="0" step="0.01" placeholder="0" value={form.precio_costo} onChange={(e) => setForm({ ...form, precio_costo: e.target.value })} style={inputStyle} />
          </div>

          <div>
            <label style={labelStyle}>Moneda</label>
            <select value={form.moneda} onChange={(e) => setForm({ ...form, moneda: e.target.value as 'ARS' | 'USD' })} style={inputStyle}>
              <option value="ARS">Pesos (ARS)</option>
              <option value="USD">Dólares (USD)</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Precio final estimado</label>
            <input type="number" min="0" step="0.01" placeholder="0" value={form.precio_final_estimado} onChange={(e) => setForm({ ...form, precio_final_estimado: e.target.value })} style={inputStyle} />
            {margen !== null && (
              <div style={{ fontSize: '0.72rem', color: margen >= 0 ? '#10b981' : '#ef4444', fontWeight: 700, marginTop: '4px' }}>
                Margen estimado: {margen}%
              </div>
            )}
          </div>

          <div>
            <label style={labelStyle}>Foto</label>
            <input
              type="file"
              accept="image/*"
              onChange={(e) => {
                const archivo = e.target.files?.[0];
                if (archivo) subirFoto(archivo);
                e.target.value = '';
              }}
              style={{ ...inputStyle, padding: '8px', fontSize: '0.75rem' }}
            />
            {subiendo && <div style={{ fontSize: '0.72rem', color: theme.subtext, marginTop: '4px' }}>Subiendo foto…</div>}
            {form.foto_url && (
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '6px' }}>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={form.foto_url} alt="Foto del equipo" style={{ width: 46, height: 46, borderRadius: 8, objectFit: 'cover', border: `1px solid ${theme.border}` }} />
                <button type="button" onClick={() => setForm({ ...form, foto_url: '' })} style={{ ...boton('peligro'), padding: '5px 8px', fontSize: '0.7rem' }}>Quitar</button>
              </div>
            )}
          </div>

          <div style={{ gridColumn: '1 / -1' }}>
            <label style={labelStyle}>Detalles</label>
            <textarea
              rows={2}
              placeholder="Observaciones, estado, accesorios, etc."
              value={form.detalles}
              onChange={(e) => setForm({ ...form, detalles: e.target.value })}
              style={{ ...inputStyle, resize: 'vertical' }}
            />
          </div>
        </div>

        <div className="r-wrap r-gap" style={{ display: 'flex', gap: '10px', marginTop: '14px' }}>
          <button type="submit" disabled={guardando || subiendo} style={{ ...boton('primario'), opacity: guardando ? 0.6 : 1 }}>
            {guardando ? 'Guardando…' : editandoId ? '💾 Guardar cambios' : '➕ Registrar equipo'}
          </button>
          {editandoId && (
            <button type="button" onClick={() => { setEditandoId(null); setForm({ ...FORM_VACIO }); }} style={boton('secundario')}>
              Cancelar
            </button>
          )}
        </div>
      </form>

      {/* LISTA */}
      <div style={cardStyle}>
        <div className="r-wrap r-gap" style={{ display: 'flex', gap: '10px', alignItems: 'center', marginBottom: '14px' }}>
          <input
            placeholder="🔍 Buscar por nombre, marca, proveedor, detalle…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            style={{ ...inputStyle, flex: '1 1 240px', width: 'auto' }}
          />
          <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value as EstadoFiltro)} style={{ ...inputStyle, width: 'auto', flex: '0 0 auto' }}>
            <option value="todos">Todos</option>
            <option value="stock">En stock</option>
            <option value="vendido">Vendidos</option>
          </select>
          <select value={orden} onChange={(e) => setOrden(e.target.value as Orden)} style={{ ...inputStyle, width: 'auto', flex: '0 0 auto' }}>
            <option value="reciente">Más recientes</option>
            <option value="nombre">Por nombre</option>
            <option value="precio_asc">Precio ↑</option>
            <option value="precio_desc">Precio ↓</option>
          </select>
        </div>

        {cargando ? (
          <div style={{ color: theme.subtext, padding: '20px', textAlign: 'center' }}>Cargando…</div>
        ) : filtrados.length === 0 ? (
          <div style={{ color: theme.subtext, padding: '20px', textAlign: 'center' }}>
            {equipos.length === 0 ? 'Todavía no hay equipos registrados.' : 'No hay resultados para esa búsqueda.'}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {filtrados.map((eq) => {
              const esVendido = eq.estado === 'vendido';
              return (
                <div
                  key={eq.id}
                  className="r-wrap r-gap"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: '14px',
                    padding: '12px',
                    borderRadius: '14px',
                    backgroundColor: theme.row,
                    border: `1px solid ${theme.border}`,
                  }}
                >
                  {eq.foto_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={eq.foto_url} alt={nombreDe(eq)} style={{ width: 56, height: 56, borderRadius: 10, objectFit: 'cover', flex: '0 0 auto' }} />
                  ) : (
                    <div style={{ width: 56, height: 56, borderRadius: 10, backgroundColor: darkMode ? '#1e293b' : '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1.4rem', flex: '0 0 auto' }}>
                      🖥️
                    </div>
                  )}

                  <div style={{ flex: '1 1 200px', minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <strong style={{ color: theme.text, fontSize: '0.95rem' }}>{nombreDe(eq)}</strong>
                      <span
                        style={{
                          fontSize: '0.62rem',
                          fontWeight: 800,
                          padding: '2px 8px',
                          borderRadius: 999,
                          backgroundColor: esVendido ? 'rgba(245,158,11,0.15)' : 'rgba(16,185,129,0.15)',
                          color: esVendido ? '#f59e0b' : '#10b981',
                        }}
                      >
                        {esVendido ? 'VENDIDO' : 'EN STOCK'}
                      </span>
                    </div>
                    <div style={{ fontSize: '0.75rem', color: theme.subtext, marginTop: '2px' }}>
                      {[eq.tipo_equipo, eq.condicion, eq.proveedor].filter(Boolean).join(' · ') || 'Sin datos'}
                    </div>
                    <div style={{ fontSize: '0.78rem', color: theme.text, marginTop: '3px', fontWeight: 700, display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      <span>Costo {fmtMoneda(eq.precio_costo, eq.moneda ?? 'ARS')} → Est. {fmtMoneda(eq.precio_final_estimado, eq.moneda ?? 'ARS')}</span>
                      {eq.moneda === 'USD' && (
                        <span style={{ fontSize: '0.6rem', fontWeight: 800, padding: '1px 7px', borderRadius: 999, backgroundColor: 'rgba(59,130,246,0.15)', color: '#3b82f6' }}>
                          USD
                        </span>
                      )}
                    </div>
                    {eq.detalles && (
                      <div style={{ fontSize: '0.72rem', color: theme.subtext, marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '100%' }}>
                        {eq.detalles}
                      </div>
                    )}
                  </div>

                  <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
                    <button onClick={() => editar(eq)} title="Editar" style={{ ...boton('secundario'), padding: '7px 10px' }}>✏️</button>
                    <button onClick={() => cambiarEstado(eq)} title={esVendido ? 'Volver a stock' : 'Marcar vendido'} style={{ ...boton(esVendido ? 'secundario' : 'ok'), padding: '7px 10px' }}>
                      {esVendido ? '↩️' : '✅'}
                    </button>
                    <button onClick={() => borrar(eq)} title="Borrar" style={{ ...boton('peligro'), padding: '7px 10px' }}>🗑️</button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
