"use client";

import React, { useState, useEffect } from 'react';
import { supabase } from '../app/supabase'; 
import type { Sesion } from '../app/lib/auth';
import { registrarMovimiento, type Cierre } from '../app/lib/caja';

interface VentasProps {
  stock: any[];
  setStock: React.Dispatch<React.SetStateAction<any[]>>;
  ventas: any[];
  setVentas: React.Dispatch<React.SetStateAction<any[]>>;
  darkMode?: boolean; // Nueva prop
  sesion?: Sesion | null;
  cierre?: Cierre | null;
  onCambioCaja?: () => void;
}

export default function Ventas({ stock, setStock, ventas, setVentas, darkMode = true, sesion = null, cierre = null, onCambioCaja }: VentasProps) {
  const [busqueda, setBusqueda] = useState('');
  const [sugerencias, setSugerencias] = useState<any[]>([]);
  const [carrito, setCarrito] = useState<any[]>([]);
  const [mostrarSugerencias, setMostrarSugerencias] = useState(false);
  const [productoSeleccionado, setProductoSeleccionado] = useState<any>(null);
  const [cantidadSeleccionada, setCantidadSeleccionada] = useState(1);
  const [ticketFinal, setTicketFinal] = useState<any>(null);
  const [verHistorial, setVerHistorial] = useState(false);
  
  const [descuento, setDescuento] = useState(0);
  const [metodoPago, setMetodoPago] = useState('Efectivo');
  const [montoPagado, setMontoPagado] = useState('');

  // Configuración de colores del tema
  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    input: darkMode ? '#0f172a' : '#ffffff'
  };

  const cardStyle: React.CSSProperties = { 
    backgroundColor: theme.card, 
    padding: '25px', 
    borderRadius: '20px', 
    boxShadow: darkMode ? '0 4px 15px rgba(0,0,0,0.3)' : '0 4px 12px rgba(0,0,0,0.05)', 
    border: `1px solid ${theme.border}`,
    transition: 'all 0.3s ease'
  };

  const inputStyle: React.CSSProperties = { 
    padding: '12px', 
    borderRadius: '10px', 
    border: `1px solid ${theme.border}`, 
    backgroundColor: theme.input, 
    color: theme.text, 
    width: '100%', 
    outline: 'none',
    transition: 'all 0.3s ease'
  };

  useEffect(() => {
    if (busqueda.length > 0) {
      const q = busqueda.toLowerCase();
      const filtrados = stock.filter((item) => {
        const nombre = String(item.nombre ?? '').toLowerCase();
        const codigo = String(item.codigo ?? '').toLowerCase();
        return nombre.includes(q) || codigo.includes(q);
      }).map((item) => ({
        ...item,
        // Defensa por si en GestionStock viene como precio_venta o precio_unitario
        precio: item.precio ?? item.precio_venta ?? item.precio_unitario ?? 0
      }));
      setSugerencias(filtrados);
      setMostrarSugerencias(true);
    } else {
      setSugerencias([]);
      setMostrarSugerencias(false);
    }
  }, [busqueda, stock]);

  const seleccionarSugerencia = (producto: any) => {
    // Aseguramos que el producto seleccionado lleve la propiedad 'precio' que espera tu lógica
    const productoNormalizado = {
      ...producto,
      precio: producto.precio ?? producto.precio_venta ?? producto.precio_unitario ?? 0
    };
    setProductoSeleccionado(productoNormalizado);
    setBusqueda(String(productoNormalizado.nombre ?? ''));
    setMostrarSugerencias(false);
  };

  const agregarAlCarrito = () => {
    if (!productoSeleccionado) return;
    if (productoSeleccionado.cantidad < cantidadSeleccionada) return alert("Stock insuficiente.");
    
    const existe = carrito.find(item => item.id === productoSeleccionado.id);
    if (existe) {
      setCarrito(carrito.map(item => item.id === productoSeleccionado.id ? { ...item, unidades: item.unidades + cantidadSeleccionada } : item));
    } else {
      setCarrito([...carrito, { ...productoSeleccionado, unidades: cantidadSeleccionada }]);
    }
    setBusqueda('');
    setProductoSeleccionado(null);
  };

  const subtotalCarrito = () => carrito.reduce((acc, item) => acc + (item.precio * item.unidades), 0);
  const totalConDescuento = () => subtotalCarrito() - descuento;
  const vuelto = () => {
    if (metodoPago !== 'Efectivo') return 0;
    const pagado = Number(montoPagado) || 0;
    const total = totalConDescuento();
    return pagado > total ? pagado - total : 0;
  };

  const imprimirTicketVenta = (datos: any) => {
    const ventanaImpresion = window.open('', '_blank');
    if (!ventanaImpresion) return;

    ventanaImpresion.document.write(`
      <html>
        <head>
          <style>
            @page { size: 80mm auto; margin: 0; }
            body { font-family: 'Courier New', monospace; width: 72mm; margin: 0 auto; padding: 5mm; font-size: 12px; color: #000; line-height: 1.3; font-weight: bold; }
            .text-center { text-align: center; }
            .extra-bold { font-weight: 900; }
            .divider { border-top: 2px solid #000; margin: 10px 0; }
            img { display: block; margin: 0 auto 5px; width: 60px; height: 60px; }
            table { width: 100%; border-collapse: collapse; margin: 10px 0; font-weight: bold; }
          </style>
        </head>
        <body>
          <div class="text-center">
          <img src="/logo.png" onerror="this.style.display='none'" />
            <div style="font-size: 18px;" class="extra-bold">CONFIX</div>
            <div>CIUDAD - Mendoza</div>
            <div>CATAMARCA 42</div>
            <div>WEB: www.confix.com.ar</div>
            <div>Fecha: ${datos.fecha}</div>
          </div>
          <div class="divider"></div>
          <div class="text-center extra-bold">${datos.estado === 'cancelada' ? '⚠️ VENTA CANCELADA ⚠️' : 'COMPROBANTE DE VENTA'}</div>
          <div class="divider"></div>
          <table>
            <tbody>
              ${datos.items.map((i: any) => `
                <tr>
                  <td>${i.unidades}x ${String(i.nombre ?? '').slice(0,18)}</td>
                  <td style="text-align: right;">$${(i.unidades * i.precio).toLocaleString()}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          <div class="divider"></div>
          <div style="display:flex; justify-content:space-between"><span>TOTAL:</span> <span>$${datos.total.toLocaleString()}</span></div>
          <div class="text-center extra-bold" style="margin-top:10px">PAGO: ${datos.metodo_pago.toUpperCase()}</div>
          <div>¡GRACIAS POR SU COMPRA!</div>
          <script>window.onload = function() { window.print(); window.close(); };</script>
        </body>
      </html>
    `);
    ventanaImpresion.document.close();
  };

  const finalizarVenta = async () => {
    if (carrito.length === 0) return;
    if (!cierre) return alert("⛔ Tenés que abrir la caja antes de facturar (menú Caja y Cierres).");
    if (metodoPago === 'Efectivo' && (Number(montoPagado) || 0) < totalConDescuento()) {
      return alert("El monto pagado es insuficiente para cubrir el total.");
    }
    try {
      for (const item of carrito) {
        const { data: itemDb } = await supabase.from('stock').select('cantidad').eq('id', item.id).single();
        const nuevoStock = (itemDb?.cantidad || 0) - item.unidades;
        await supabase.from('stock').update({ cantidad: nuevoStock }).eq('id', item.id);
      }

      const nuevaVenta = { 
        id: Date.now(), 
        fecha: new Date().toLocaleString('es-AR'), 
        fecha_iso: new Date().toISOString(),
        items: carrito, 
        subtotal: subtotalCarrito(),
        descuento: descuento,
        total: totalConDescuento(),
        metodo_pago: metodoPago,
        estado: 'completada',
        tipo: 'producto',
        sucursal_id: sesion?.sucursal.id ?? null,
        usuario_id: sesion?.id ?? null,
        cierre_id: cierre.id,
        vendedor: sesion?.usuario ?? null
      };

      const { error } = await supabase.from('ventas').insert([nuevaVenta]);
      if (error) throw error;

      const detalle = carrito.map((i: any) => `${i.unidades}x ${i.nombre}`).join(', ');
      const mov = await registrarMovimiento({
        cierre,
        tipo: 'producto',
        concepto: detalle.slice(0, 180),
        metodoPago,
        monto: totalConDescuento(),
        referenciaId: nuevaVenta.id
      });
      if (!mov.ok) alert('La venta se guardó pero no se pudo registrar en la caja: ' + mov.error);

      setVentas([nuevaVenta, ...ventas]);
      setTicketFinal(nuevaVenta);
      imprimirTicketVenta(nuevaVenta);
      setCarrito([]);
      setDescuento(0);
      setMontoPagado('');
      onCambioCaja?.();
    } catch (error: any) { alert("Error al procesar la venta: " + error.message); }
  };

  const cancelarVenta = async (venta: any) => {
    if (!window.confirm("¿Seguro que querés cancelar esta venta? El stock se devolverá automáticamente.")) return;
    
    try {
      for (const item of venta.items) {
        const { data: itemDb } = await supabase.from('stock').select('cantidad').eq('id', item.id).single();
        const stockDevuelto = (itemDb?.cantidad || 0) + item.unidades;
        await supabase.from('stock').update({ cantidad: stockDevuelto }).eq('id', item.id);
      }

      const { error } = await supabase.from('ventas').update({ estado: 'cancelada' }).eq('id', venta.id);
      if (error) throw error;

      // El movimiento de caja asociado también se anula
      await supabase
        .from('movimientos_caja')
        .update({ estado: 'cancelada' })
        .eq('referencia_id', venta.id)
        .eq('tipo', 'producto');

      setVentas(ventas.map(v => v.id === venta.id ? { ...v, estado: 'cancelada' } : v));
      onCambioCaja?.();
      alert("Venta cancelada y stock devuelto.");
    } catch (e: any) {
      alert("Error al cancelar: " + e.message);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
      
      {!cierre && (
        <div style={{ backgroundColor: 'rgba(239, 68, 68, 0.12)', border: '1px solid #ef4444', color: '#fca5a5', padding: '14px 18px', borderRadius: '14px', fontWeight: 700, fontSize: '0.9rem' }}>
          ⛔ No tenés la caja abierta: no se pueden facturar ventas. Andá al módulo <strong>Caja y Cierres</strong> y abrila.
        </div>
      )}

      {/* HEADER CON BOTÓN HISTORIAL */}
      <div className="r-wrap r-gap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ color: theme.text, fontWeight: '800', margin: 0 }}>💰 Módulo de Ventas</h2>
        <button 
          onClick={() => setVerHistorial(!verHistorial)}
          style={{ backgroundColor: verHistorial ? '#f87171' : (darkMode ? '#334155' : '#e2e8f0'), color: verHistorial ? '#fff' : (darkMode ? '#fff' : '#0f172a'), border: 'none', padding: '10px 20px', borderRadius: '12px', cursor: 'pointer', fontWeight: 'bold', transition: '0.3s' }}
        >
          {verHistorial ? '❌ CERRAR HISTORIAL' : '📜 HISTORIAL DE VENTAS'}
        </button>
      </div>

      {verHistorial ? (
        <div style={cardStyle}>
          <h3 style={{ color: '#3b82f6', marginBottom: '20px' }}>Historial Reciente</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {ventas.length === 0 ? <p style={{ color: theme.subtext }}>No hay ventas registradas.</p> : ventas.map(v => (
              <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '15px', backgroundColor: theme.bg, borderRadius: '15px', border: v.estado === 'cancelada' ? '1px solid #7f1d1d' : `1px solid ${theme.border}` }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 'bold', color: v.estado === 'cancelada' ? '#ef4444' : theme.text }}>
                    {v.estado === 'cancelada' ? '[CANCELADA] ' : ''}${v.total.toLocaleString()} - {v.metodo_pago}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: theme.subtext }}>{v.fecha}</div>
                </div>
                <div className="r-wrap" style={{ display: 'flex', gap: '10px' }}>
                  <button onClick={() => imprimirTicketVenta(v)} style={{ padding: '8px', borderRadius: '8px', border: 'none', cursor: 'pointer', backgroundColor: darkMode ? '#334155' : '#e2e8f0', color: theme.text }}>🖨️</button>
                  {v.estado !== 'cancelada' && (
                    <button onClick={() => cancelarVenta(v)} style={{ padding: '8px', borderRadius: '8px', border: 'none', cursor: 'pointer', backgroundColor: 'rgba(239, 68, 68, 0.1)', color: '#ef4444' }}>🚫 Cancelar</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="r-stack" style={{ display: 'grid', gridTemplateColumns: '1fr 400px', gap: '20px' }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '20px' }}>
            {/* BUSCADOR */}
            <div style={cardStyle}>
              <div className="r-wrap" style={{ display: 'flex', gap: '10px' }}>
                <div style={{ flex: 2, position: 'relative' }}>
                  <input type="text" placeholder="Buscar producto o código..." value={busqueda} onChange={e => setBusqueda(e.target.value)} style={inputStyle} />
                  {mostrarSugerencias && sugerencias.length > 0 && (
                    <div style={{ position: 'absolute', top: '105%', left: 0, right: 0, backgroundColor: theme.card, border: `1px solid ${theme.border}`, zIndex: 10, borderRadius: '12px', boxShadow: '0 10px 25px rgba(0,0,0,0.3)' }}>
                      {sugerencias.map(s => (
                        <div key={s.id} onClick={() => seleccionarSugerencia(s)} style={{ padding: '12px', cursor: 'pointer', borderBottom: `1px solid ${theme.border}`, display: 'flex', justifyContent: 'space-between', color: theme.text }}>
                          <span>{s.nombre}</span> <span style={{ color: '#3b82f6', fontWeight: 'bold' }}>${s.precio}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <input type="number" value={cantidadSeleccionada} onChange={e => setCantidadSeleccionada(Number(e.target.value))} style={{ ...inputStyle, flex: 0.5, textAlign: 'center' }} min="1" />
                <button onClick={agregarAlCarrito} style={{ backgroundColor: '#3b82f6', color: '#fff', border: 'none', borderRadius: '10px', padding: '0 20px', cursor: 'pointer', fontWeight: 'bold' }}>SUMAR</button>
              </div>
            </div>
          </div>

          {/* CARRITO Y TOTALES (DERECHA) */}
          <div className="r-static" style={{ display: 'flex', flexDirection: 'column', gap: '20px', position: 'sticky', top: '20px' }}>
            <div style={cardStyle}>
              <h3 style={{ marginBottom: '15px', color: theme.subtext, textTransform: 'uppercase', fontSize: '0.8rem', fontWeight: 'bold' }}>🛒 Carrito</h3>
              {carrito.length === 0 && <p style={{ color: theme.subtext, textAlign: 'center', padding: '20px' }}>Vacío.</p>}
              {carrito.map(item => (
                <div key={item.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 0', borderBottom: `1px solid ${theme.border}`, color: theme.text }}>
                  <span>{item.unidades}x {item.nombre}</span>
                  <div style={{ display: 'flex', gap: '15px', alignItems: 'center' }}>
                    <span style={{ fontWeight: 'bold' }}>${(item.precio * item.unidades).toLocaleString()}</span>
                    <button onClick={() => setCarrito(carrito.filter(c => c.id !== item.id))} style={{ background: 'none', border: 'none', color: '#ef4444', cursor: 'pointer' }}>❌</button>
                  </div>
                </div>
              ))}

              {carrito.length > 0 && (
                <div style={{ marginTop: '20px', display: 'flex', flexDirection: 'column', gap: '15px' }}>
                  <div className="r-stack-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '15px' }}>
                    <div>
                      <label style={{ fontSize: '0.7rem', color: theme.subtext, fontWeight: 'bold' }}>DESCUENTO $</label>
                      <input type="number" value={descuento} onChange={e => setDescuento(Number(e.target.value))} style={{...inputStyle, border: '1px solid #f87171'}} />
                    </div>
                    <div>
                      <label style={{ fontSize: '0.7rem', color: theme.subtext, fontWeight: 'bold' }}>MÉTODO DE PAGO</label>
                      <select value={metodoPago} onChange={e => setMetodoPago(e.target.value)} style={inputStyle}>
                        <option>Efectivo</option>
                        <option>Transferencia</option>
                        <option>Tarjeta</option>
                      </select>
                    </div>
                  </div>

                  {metodoPago === 'Efectivo' && (
                    <div>
                      <label style={{ fontSize: '0.7rem', color: theme.subtext, fontWeight: 'bold' }}>MONTO CON EL QUE PAGA</label>
                      <input type="number" value={montoPagado} onChange={e => setMontoPagado(e.target.value)} style={inputStyle} placeholder="0" />
                      <div style={{ marginTop: '8px', color: '#3b82f6', fontWeight: 'bold', fontSize: '0.9rem' }}>
                        Vuelto: ${vuelto().toLocaleString()}
                      </div>
                    </div>
                  )}

                  <div style={{ textAlign: 'right', backgroundColor: theme.bg, padding: '15px', borderRadius: '15px', border: `1px solid ${theme.border}` }}>
                    <div style={{ fontSize: '0.9rem', color: theme.subtext }}>Subtotal: ${subtotalCarrito().toLocaleString()}</div>
                    <div style={{ fontSize: '0.9rem', color: '#f87171' }}>Descuento: -${Number(descuento || 0).toLocaleString()}</div>
                    <div style={{ fontSize: '2.2rem', fontWeight: '900', color: '#10b981', marginTop: '6px' }}>TOTAL: ${totalConDescuento().toLocaleString()}</div>
                  </div>
                  <button onClick={finalizarVenta} style={{ width: '100%', backgroundColor: '#10b981', color: '#fff', border: 'none', padding: '18px', borderRadius: '15px', fontWeight: '900', fontSize: '1.2rem', cursor: 'pointer', transition: '0.3s' }}>✅ FINALIZAR</button>
                </div>
              )}
            </div>

            {/* ÚLTIMO TICKET */}
            {ticketFinal ? (
              <div style={cardStyle}>
                 <h4 style={{ color: theme.text, marginBottom: '10px', fontWeight: 'bold' }}>Última Venta</h4>
                 <div style={{ color: theme.subtext, fontSize: '0.9rem', marginBottom: '20px' }}>
                   Total: <strong style={{color: '#10b981'}}>${ticketFinal.total.toLocaleString()}</strong><br/>
                   Método: <strong>{ticketFinal.metodo_pago}</strong>
                 </div>
                 <button onClick={() => imprimirTicketVenta(ticketFinal)} style={{ width: '100%', padding: '12px', backgroundColor: darkMode ? '#334155' : '#e2e8f0', color: theme.text, borderRadius: '10px', border: 'none', cursor: 'pointer', fontWeight: 'bold' }}>🖨️ RE-IMPRIMIR</button>
              </div>
            ) : (
              <div style={{ ...cardStyle, textAlign: 'center', color: theme.subtext, border: `2px dashed ${theme.border}`, padding: '40px' }}>ESPERANDO VENTA</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}