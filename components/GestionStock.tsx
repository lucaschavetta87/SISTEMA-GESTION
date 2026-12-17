"use client";
import React, { useState, useRef, useEffect } from 'react';
import { supabase } from '../app/supabase';
import { puedeEditarStock, type Sesion } from '../app/lib/auth';

export default function Stock({ stock, setStock, darkMode = true, sucursalId = null, sucursales = [], sesion = null }: any) {
  const puedeEditar = puedeEditarStock((sesion ?? null) as Sesion | null);
  const [busquedaStock, setBusquedaStock] = useState('');
  const [stockGlobal, setStockGlobal] = useState<any[]>([]);
  const [pagina, setPagina] = useState(1);
  const POR_PAGINA = 10;

  const cargarTodoStock = async () => {
    const { data } = await supabase.from('stock').select('*').order('nombre', { ascending: true });
    if (data) setStockGlobal(data);
  };

  useEffect(() => {
    cargarTodoStock();
  }, []);

  useEffect(() => {
    setPagina(1);
  }, [busquedaStock]);

  const nombreSucursal = (id: any) => {
    const s = sucursales.find((x: any) => x.id === id);
    if (s?.nombre) return s.nombre;
    if (id === 1) return 'Sucursal 1 - Catamarca 42';
    if (id === 2) return 'sucursal 2 - LUJAN';
    return 'Sin sucursal';
  };
  // AGREGAMOS 'categoria' AL ESTADO INICIAL DEL FORMULARIO
  const [form, setForm] = useState({ id: '', codigo: '', nombre: '', cantidad: '', precio: '', imagen_url: '', categoria: 'celulares' });
  const [editando, setEditando] = useState(false);
  const [mostrarModal, setMostrarModal] = useState(false);
  const [imagenArchivo, setImagenArchivo] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // --- CONFIGURACIÓN DE COLORES DINÁMICOS ---
  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    input: darkMode ? '#0f172a' : '#ffffff',
    rowBorder: darkMode ? '#0f172a' : '#f1f5f9'
  };

  const inputStyle: React.CSSProperties = { 
    padding: '12px', 
    borderRadius: '10px', 
    border: `1px solid ${theme.border}`, 
    backgroundColor: theme.input, 
    color: theme.text,
    outline: 'none', 
    fontSize: '14px',
    transition: 'all 0.3s ease'
  };

  const btnBaseStyle: React.CSSProperties = { 
    padding: '10px 20px', 
    color: 'white', 
    border: 'none', 
    borderRadius: '10px', 
    fontWeight: 'bold', 
    cursor: 'pointer',
    transition: 'all 0.2s'
  };

  const actionBtnStyle = (color: string): React.CSSProperties => ({ 
    background: darkMode ? 'rgba(255,255,255,0.05)' : '#f1f5f9', 
    border: `1px solid ${color}`, 
    borderRadius: '8px', 
    color: color, 
    cursor: 'pointer', 
    padding: '6px 10px' 
  });

  // --- LOGICA AUXILIAR PARA SUBIR LA IMAGEN ---
  const subirImagen = async (archivo: File): Promise<string | null> => {
    try {
      const nombreArchivo = `${Date.now()}_${archivo.name.replace(/\s+/g, '_')}`;
      const { data, error } = await supabase.storage
        .from('imagenes_stock')
        .upload(nombreArchivo, archivo);

      if (error) throw error;

      // Obtenemos la URL pública del archivo subido
      const { data: publicUrlData } = supabase.storage
        .from('imagenes_stock')
        .getPublicUrl(nombreArchivo);

      return publicUrlData.publicUrl;
    } catch (err) {
      console.error("Error al subir imagen:", err);
      return null;
    }
  };

  // --- LOGICA DE GUARDADO ---
  const guardar = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!puedeEditar && editando) return alert('No tenés permiso para editar el stock.');
    
    let urlDeFoto = form.imagen_url;

    // Si el usuario seleccionó un archivo nuevo, lo subimos primero
    if (imagenArchivo) {
      const urlSubida = await subirImagen(imagenArchivo);
      if (urlSubida) urlDeFoto = urlSubida;
    }

    const datosProcesados = {
      codigo: form.codigo,
      nombre: form.nombre,
      cantidad: Number(form.cantidad),
      precio_venta: Number(form.precio),
      imagen_url: urlDeFoto, 
      categoria: form.categoria, // ENVIAMOS LA CATEGORÍA SELECCIONADA A SUPABASE
      updated_at: new Date().toISOString()
    };

    if (editando) {
      const { error } = await supabase
        .from('stock')
        .update(datosProcesados)
        .eq('id', form.id);

      if (!error) {
        const itemActualizado = { ...datosProcesados, precio: datosProcesados.precio_venta };
        setStockGlobal((prev: any[]) => prev.map((item: any) =>
          item.id === form.id ? { ...item, ...itemActualizado } : item
        ));
        const sucursalItem = stockGlobal.find((i: any) => i.id === form.id)?.sucursal_id;
        if (sucursalItem === sucursalId) {
          setStock((prev: any[]) => prev.map((item: any) =>
            item.id === form.id ? { ...item, ...itemActualizado } : item
          ));
        }
        setEditando(false);
        setMostrarModal(false);
        setForm({ id: '', codigo: '', nombre: '', cantidad: '', precio: '', imagen_url: '', categoria: 'celulares' });
        setImagenArchivo(null);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        console.error("Error al actualizar:", error.message);
      }
    } else {
      const { data, error } = await supabase
        .from('stock')
        .insert([{ ...datosProcesados, sucursal_id: sucursalId }])
        .select();

      if (!error && data) {
        const nuevoItem = { ...data[0], precio: data[0].precio_venta };
        setStockGlobal((prev: any[]) => [...prev, nuevoItem].sort((a: any, b: any) => String(a.nombre).localeCompare(String(b.nombre))));
        if (data[0].sucursal_id === sucursalId) {
          setStock((prev: any[]) => [...prev, nuevoItem]);
        }
        setForm({ id: '', codigo: '', nombre: '', cantidad: '', precio: '', imagen_url: '', categoria: 'celulares' });
        setImagenArchivo(null);
        setMostrarModal(false);
        if (fileInputRef.current) fileInputRef.current.value = '';
      } else {
        console.error("Error al guardar:", error?.message);
      }
    }
  };

  const borrarItem = async (id: string) => {
    if (!puedeEditar) return alert('No tenés permiso para editar el stock.');
    if (window.confirm("¿Seguro que querés eliminar este artículo?")) {
      const { error } = await supabase.from('stock').delete().eq('id', id);
      if (!error) {
        setStockGlobal((prev: any[]) => prev.filter((item: any) => item.id !== id));
        setStock((prev: any[]) => prev.filter((item: any) => item.id !== id));
      }
    }
  };

  const productosFiltrados = stockGlobal.filter((item: any) =>
    String(item.nombre || '').toLowerCase().includes(busquedaStock.toLowerCase()) ||
    String(item.codigo || '').toLowerCase().includes(busquedaStock.toLowerCase())
  );
  const totalPaginas = Math.max(1, Math.ceil(productosFiltrados.length / POR_PAGINA));
  const paginaActual = Math.min(pagina, totalPaginas);
  const productosPagina = productosFiltrados.slice((paginaActual - 1) * POR_PAGINA, paginaActual * POR_PAGINA);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {/* CARTEL TOTAL PRODUCTOS */}
      <div style={{
        backgroundColor: theme.card,
        padding: '16px 20px',
        borderRadius: '16px',
        border: `1px solid ${theme.border}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: '10px'
      }}>
        <span style={{ color: theme.text, fontWeight: '800', fontSize: '1rem' }}>
          📦 Productos cargados en total: {stockGlobal.length}
        </span>
        <span style={{ color: theme.subtext, fontWeight: '700', fontSize: '0.9rem' }}>
          Sucursal: {sucursalId ? nombreSucursal(sucursalId) : 'Todas'}
        </span>
      </div>

      {/* MODAL FORMULARIO DE CARGA */}
      {mostrarModal && (
      <div style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(0,0,0,0.6)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 1000, padding: '20px' }}>
        <div style={{ 
          border: editando ? '2px solid #ed8936' : `1px solid ${theme.border}`, 
          padding: '25px', 
          borderRadius: '24px', 
          backgroundColor: theme.card,
          boxShadow: darkMode ? '0 10px 15px -3px rgba(0, 0, 0, 0.2)' : '0 4px 6px -1px rgba(0, 0, 0, 0.1)',
          transition: 'all 0.3s ease',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '90vh',
          overflowY: 'auto'
        }}>
        <h3 style={{ color: editando ? '#ed8936' : '#3b82f6', marginBottom: '20px', fontWeight: '800' }}>
          {editando ? '✏️ EDITANDO PRODUCTO' : '➕ NUEVO REPUESTO / ARTÍCULO'}
        </h3>
        <form onSubmit={guardar} style={{ display: 'flex', gap: '12px', flexWrap: 'wrap', alignItems: 'center' }}>
          <input type="text" placeholder="Código" value={form.codigo ?? ''} onChange={e => setForm({...form, codigo: e.target.value})} style={inputStyle} />
          <input type="text" placeholder="Nombre del Producto" value={form.nombre ?? ''} onChange={e => setForm({...form, nombre: e.target.value})} required style={{...inputStyle, flex: 1, minWidth: '200px'}} />
          <input type="number" placeholder="Stock" value={form.cantidad ?? ''} onChange={e => setForm({...form, cantidad: e.target.value})} required style={{...inputStyle, width: '90px'}} />
          <input type="number" placeholder="Precio $" value={form.precio ?? ''} onChange={e => setForm({...form, precio: e.target.value})} required style={inputStyle} />
          
          {/* CAMPO SELECT DESPLEGABLE PARA ADICIONAR LA CATEGORÍA */}
          <select 
            value={form.categoria} 
            onChange={e => setForm({...form, categoria: e.target.value})} 
            style={{ ...inputStyle, cursor: 'pointer', paddingRight: '25px' }}
          >
            <option value="celulares">📱 Celulares</option>
            <option value="accesorios">🔌 Accesorios</option>
          </select>

          {/* CUADRO PARA SELECCIONAR IMAGEN */}
          <input 
            type="file" 
            accept="image/*" 
            ref={fileInputRef}
            onChange={e => setImagenArchivo(e.target.files ? e.target.files[0] : null)} 
            style={{ ...inputStyle, width: '220px', fontSize: '12px', padding: '8px' }} 
          />

          <button type="submit" style={{ ...btnBaseStyle, backgroundColor: editando ? '#ed8936' : '#3b82f6' }}>
            {editando ? 'ACTUALIZAR' : 'GUARDAR'}
          </button>
          {editando && (
            <button type="button" onClick={() => {setEditando(false); setForm({id:'', codigo:'', nombre:'', cantidad:'', precio:'', imagen_url:'', categoria: 'celulares'}); setImagenArchivo(null); if (fileInputRef.current) fileInputRef.current.value = ''; setMostrarModal(false);}} style={{ ...btnBaseStyle, backgroundColor: '#475569' }}>
              CANCELAR
            </button>
          )}
          <button type="button" onClick={() => { setMostrarModal(false); setEditando(false); }} style={{ ...btnBaseStyle, backgroundColor: '#64748b' }}>
            CERRAR
          </button>
        </form>
      </div>
      </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
        {!puedeEditar && (
          <span style={{ fontSize: '0.78rem', color: theme.subtext, fontWeight: 600 }}>
            👁️ Podés agregar productos. Para editar o borrar, pedile al admin permiso de edición.
          </span>
        )}
        <button
          type="button"
          onClick={() => { setForm({ id: '', codigo: '', nombre: '', cantidad: '', precio: '', imagen_url: '', categoria: 'celulares' }); setEditando(false); setImagenArchivo(null); if (fileInputRef.current) fileInputRef.current.value = ''; setMostrarModal(true); }}
          style={{ ...btnBaseStyle, backgroundColor: '#3b82f6', marginLeft: 'auto' }}
        >
          ➕ Nuevo producto
        </button>
      </div>

      {/* BUSCADOR DE STOCK */}
      <div style={{ marginBottom: '16px' }}>
        <input
          type="text"
          placeholder="🔍 Buscar producto por nombre o código..."
          value={busquedaStock}
          onChange={e => setBusquedaStock(e.target.value)}
          style={{ ...inputStyle, width: '100%' }}
        />
      </div>

      {/* TABLA DE STOCK */}
      <div style={{ 
        backgroundColor: theme.card, 
        padding: '25px', 
        borderRadius: '24px', 
        border: `1px solid ${theme.border}`,
        boxShadow: darkMode ? '0 4px 6px rgba(0,0,0,0.1)' : '0 2px 4px rgba(0,0,0,0.05)',
        transition: 'all 0.3s ease'
      }}>
        <div className="r-table">
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ borderBottom: `1px solid ${theme.border}`, textAlign: 'left', fontSize: '0.75rem', color: theme.subtext }}>
              <th style={{ padding: '15px' }}>CÓDIGO</th>
              <th>PRODUCTO</th>
              <th>CATEGORÍA</th>
              <th>SUCURSAL</th>
              <th>CANTIDAD</th>
              <th>PRECIO UNIT.</th>
              {puedeEditar && <th style={{ textAlign: 'right' }}>ACCIONES</th>}
            </tr>
          </thead>
          <tbody>
            {productosPagina.map((item: any) => (
              <tr key={item.id} style={{ borderBottom: `1px solid ${theme.rowBorder}` }}>
                <td style={{ padding: '15px', fontFamily: 'monospace', color: theme.subtext }}>{item.codigo || '---'}</td>
                <td style={{ color: theme.text, fontWeight: '600' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                    {item.imagen_url ? (
                      <img src={item.imagen_url} alt={item.nombre} style={{ width: '35px', height: '35px', borderRadius: '8px', objectFit: 'cover', border: `1px solid ${theme.border}` }} />
                    ) : (
                      <div style={{ width: '35px', height: '35px', borderRadius: '8px', backgroundColor: darkMode ? '#334155' : '#e2e8f0', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '14px' }}>📦</div>
                    )}
                    {item.nombre}
                  </div>
                </td>
                {/* COLUMNA DE MUESTRA PARA LA CATEGORÍA EN LA TABLA INTERNA */}
                <td style={{ color: theme.text, fontSize: '0.85rem', textTransform: 'uppercase', fontWeight: '700' }}>
                  {item.categoria === 'accesorios' ? '🔌 Accesorios' : '📱 Celulares'}
                </td>
                <td style={{ color: theme.text, fontSize: '0.85rem', fontWeight: '600' }}>
                  {nombreSucursal(item.sucursal_id)}
                </td>
                <td>
                  <span style={{ 
                    padding: '4px 10px', 
                    borderRadius: '8px', 
                    fontSize: '0.85rem',
                    fontWeight: '800',
                    backgroundColor: item.cantidad < 3 ? (darkMode ? 'rgba(239, 68, 68, 0.1)' : '#fee2e2') : (darkMode ? 'rgba(16, 185, 129, 0.1)' : '#dcfce7'),
                    color: item.cantidad < 3 ? '#f87171' : '#10b981'
                  }}>
                    {item.cantidad} u.
                  </span>
                </td>
                <td style={{ color: theme.text, fontWeight: '700' }}>${Number(item.precio_venta || item.precio).toLocaleString()}</td>
                {puedeEditar && (
                  <td style={{ textAlign: 'right' }}>
                    <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end' }}>
                      <button onClick={() => { setForm({ id: item.id ?? '', codigo: item.codigo ?? '', nombre: item.nombre ?? '', cantidad: item.cantidad ?? '', precio: item.precio_venta ?? item.precio ?? '', imagen_url: item.imagen_url ?? '', categoria: item.categoria || 'celulares' }); setEditando(true); setMostrarModal(true); }} style={actionBtnStyle('#3b82f6')}>✏️</button>
                      <button onClick={() => borrarItem(item.id)} style={actionBtnStyle('#ef4444')}>🗑️</button>
                    </div>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </div>

      {/* PAGINADOR */}
      <div className="r-wrap r-center" style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: '12px', marginTop: '8px' }}>
        <button
          type="button"
          onClick={() => setPagina(p => Math.max(1, p - 1))}
          disabled={paginaActual <= 1}
          style={{ ...btnBaseStyle, backgroundColor: paginaActual <= 1 ? '#94a3b8' : '#3b82f6', padding: '8px 16px', cursor: paginaActual <= 1 ? 'not-allowed' : 'pointer' }}
        >
          ◀ Anterior
        </button>
        <span style={{ color: theme.text, fontWeight: '700', fontSize: '0.9rem' }}>
          Página {paginaActual} de {totalPaginas} ({productosFiltrados.length} productos)
        </span>
        <button
          type="button"
          onClick={() => setPagina(p => Math.min(totalPaginas, p + 1))}
          disabled={paginaActual >= totalPaginas}
          style={{ ...btnBaseStyle, backgroundColor: paginaActual >= totalPaginas ? '#94a3b8' : '#3b82f6', padding: '8px 16px', cursor: paginaActual >= totalPaginas ? 'not-allowed' : 'pointer' }}
        >
          Siguiente ▶
        </button>
      </div>
    </div>
  );
}