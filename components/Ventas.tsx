"use client";

import React, { useMemo, useState } from 'react';
import { supabase } from '../app/supabase';
import type { Sesion } from '../app/lib/auth';
import { registrarMovimiento, type Cierre } from '../app/lib/caja';

interface VentasProps {
  stock: any[];
  setStock: React.Dispatch<React.SetStateAction<any[]>>;
  ventas: any[];
  setVentas: React.Dispatch<React.SetStateAction<any[]>>;
  darkMode?: boolean;
  sesion?: Sesion | null;
  cierre?: Cierre | null;
  onCambioCaja?: () => void;
}

export default function Ventas({ stock, setStock, ventas, setVentas, darkMode = true, sesion = null, cierre = null, onCambioCaja }: VentasProps) {
  const [busqueda, setBusqueda] = useState('');
  const [carrito, setCarrito] = useState<any[]>([]);
  const [ticketFinal, setTicketFinal] = useState<any>(null);
  const [verHistorial, setVerHistorial] = useState(false);

  const [descuento, setDescuento] = useState(0);
  const [metodoPago, setMetodoPago] = useState('Efectivo');
  const [montoPagado, setMontoPagado] = useState('');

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
    padding: '22px',
    borderRadius: '18px',
    boxShadow: darkMode ? '0 4px 15px rgba(0,0,0,0.3)' : '0 8px 24px rgba(15,23,42,0.06)',
    border: `1px solid ${theme.border}`,
  };

  const inputStyle: React.CSSProperties = {
    padding: '12px 14px',
    borderRadius: '10px',
    border: `1px solid ${theme.border}`,
    backgroundColor: theme.input,
    color: theme.text,
    width: '100%',
    outline: 'none',
    boxSizing: 'border-box',
  };

  const normalizarProducto = (item: any) => ({
    ...item,
    precio: item.precio ?? item.precio_venta ?? item.precio_unitario ?? 0
  });

  const productos = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    const lista = stock.map(normalizarProducto);
    if (!q) return lista;
    return lista.filter((item) => {
      const nombre = String(item.nombre ?? '').toLowerCase();
      const codigo = String(item.codigo ?? '').toLowerCase();
      const categoria = String(item.categoria ?? '').toLowerCase();
      return nombre.includes(q) || codigo.includes(q) || categoria.includes(q);
    });
  }, [stock, busqueda]);

  const unidadesEnCarrito = (id: any) => carrito.find((i) => i.id === id)?.unidades ?? 0;

  const agregarProducto = (producto: any, unidades = 1) => {
    const prod = normalizarProducto(producto);
    const yaEnCarrito = unidadesEnCarrito(prod.id);
    if ((Number(prod.cantidad) || 0) < yaEnCarrito + unidades) {
      return alert('Stock insuficiente.');
    }
    const existe = carrito.find((item) => item.id === prod.id);
    if (existe) {
      setCarrito(carrito.map((item) => item.id === prod.id ? { ...item, unidades: item.unidades + unidades } : item));
    } else {
      setCarrito([...carrito, { ...prod, unidades }]);
    }
  };

  const cambiarCantidad = (id: any, delta: number) => {
    setCarrito((prev) => prev.map((item) => {
      if (item.id !== id) return item;
      const max = Number(item.cantidad) || 0;
      const nueva = Math.min(max, Math.max(1, item.unidades + delta));
      return { ...item, unidades: nueva };
    }));
  };

  const quitarDelCarrito = (id: any) => setCarrito((prev) => prev.filter((c) => c.id !== id));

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

  const totalUnidades = carrito.reduce((acc, i) => acc + i.unidades, 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '18px' }}>

      {!cierre && (
        <div style={{ backgroundColor: darkMode ? 'rgba(239,68,68,0.12)' : '#fef2f2', border: '1px solid #fecaca', color: darkMode ? '#fca5a5' : '#b91c1c', padding: '13px 16px', borderRadius: '12px', fontWeight: 600, fontSize: '0.86rem' }}>
          ⛔ No tenés la caja abierta: no se pueden facturar ventas. Andá al módulo <strong>Caja y Cierres</strong> y abrila.
        </div>
      )}

      {/* HEADER */}
      <div className="r-wrap r-gap" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
        <div>
          <h2 style={{ color: theme.text, fontWeight: 800, margin: 0, fontSize: '1.35rem' }}>💰 Punto de Venta</h2>
          <p style={{ color: theme.subtext, margin: '4px 0 0', fontSize: '0.82rem' }}>Buscá un producto, agregalo al carrito y cobrá.</p>
        </div>
        <button
          onClick={() => setVerHistorial(!verHistorial)}
          style={{ backgroundColor: verHistorial ? '#ef4444' : (darkMode ? '#334155' : '#ffffff'), color: verHistorial ? '#fff' : theme.text, border: `1px solid ${verHistorial ? '#ef4444' : theme.border}`, padding: '10px 16px', borderRadius: '10px', cursor: 'pointer', fontWeight: 700, fontSize: '0.82rem' }}
        >
          {verHistorial ? '← Volver a vender' : '📜 Historial de ventas'}
        </button>
      </div>

      {verHistorial ? (
        <div style={cardStyle}>
          <h3 style={{ color: theme.text, margin: '0 0 16px', fontSize: '1rem' }}>Historial reciente</h3>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {ventas.length === 0 ? <p style={{ color: theme.subtext }}>No hay ventas registradas.</p> : ventas.map(v => (
              <div key={v.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap', padding: '13px 15px', backgroundColor: theme.bg, borderRadius: '12px', border: v.estado === 'cancelada' ? '1px solid #fecaca' : `1px solid ${theme.border}` }}>
                <div>
                  <div style={{ fontSize: '0.9rem', fontWeight: 700, color: v.estado === 'cancelada' ? '#ef4444' : theme.text }}>
                    {v.estado === 'cancelada' ? '[CANCELADA] ' : ''}${v.total.toLocaleString()} · {v.metodo_pago}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: theme.subtext, marginTop: '2px' }}>{v.fecha}</div>
                </div>
                <div style={{ display: 'flex', gap: '8px' }}>
                  <button onClick={() => imprimirTicketVenta(v)} style={{ padding: '8px 10px', borderRadius: '8px', border: `1px solid ${theme.border}`, cursor: 'pointer', backgroundColor: theme.card, color: theme.text }}>🖨️</button>
                  {v.estado !== 'cancelada' && (
                    <button onClick={() => cancelarVenta(v)} style={{ padding: '8px 12px', borderRadius: '8px', border: '1px solid #fecaca', cursor: 'pointer', backgroundColor: darkMode ? 'rgba(239,68,68,0.12)' : '#fef2f2', color: '#ef4444', fontWeight: 600, fontSize: '0.78rem' }}>Cancelar</button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <div className="r-stack" style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) 390px', gap: '18px', alignItems: 'start' }}>

          {/* BUSCADOR + CATALOGO */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', minWidth: 0 }}>
            <div style={cardStyle}>
              <label style={{ display: 'block', fontSize: '0.72rem', fontWeight: 700, color: theme.subtext, textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
                Buscar producto
              </label>
              <div style={{ position: 'relative' }}>
                <span style={{ position: 'absolute', left: '13px', top: '50%', transform: 'translateY(-50%)', color: '#94a3b8', fontSize: '0.95rem' }}>🔍</span>
                <input
                  type="text"
                  placeholder="Nombre, código o categoría…"
                  value={busqueda}
                  onChange={e => setBusqueda(e.target.value)}
                  style={{ ...inputStyle, paddingLeft: '38px', paddingRight: busqueda ? '38px' : '14px' }}
                />
                {busqueda && (
                  <button onClick={() => setBusqueda('')} style={{ position: 'absolute', right: '8px', top: '50%', transform: 'translateY(-50%)', background: 'transparent', border: 'none', color: theme.subtext, cursor: 'pointer', fontSize: '1rem', padding: '4px' }} title="Limpiar búsqueda">✕</button>
                )}
              </div>
              <div style={{ marginTop: '10px', fontSize: '0.78rem', color: theme.subtext }}>
                {busqueda.trim()
                  ? `${productos.length} resultado${productos.length === 1 ? '' : 's'} para “${busqueda.trim()}”`
                  : `${productos.length} productos disponibles · tocá “Agregar” para sumarlos al carrito`}
              </div>
            </div>

            <div style={cardStyle}>
              {productos.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '36px 16px', color: theme.subtext }}>
                  <div style={{ fontSize: '2rem', marginBottom: '8px' }}>🔎</div>
                  <div style={{ fontWeight: 700, color: theme.text, marginBottom: '4px' }}>Sin resultados</div>
                  <div style={{ fontSize: '0.82rem' }}>Probá con otro nombre o código de producto.</div>
                </div>
              ) : (
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(190px, 1fr))', gap: '10px', maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' }}>
                  {productos.map((p) => {
                    const enCarrito = unidadesEnCarrito(p.id);
                    const stockNum = Number(p.cantidad) || 0;
                    const sinStock = stockNum <= 0;
                    const alMaximo = enCarrito >= stockNum;
                    const stockBajo = stockNum > 0 && stockNum < 3;
                    return (
                      <div key={p.id} style={{ border: `1px solid ${enCarrito > 0 ? '#c7d2fe' : theme.border}`, backgroundColor: enCarrito > 0 ? (darkMode ? 'rgba(99,102,241,0.14)' : '#eef2ff') : theme.bg, borderRadius: '13px', padding: '12px', display: 'flex', flexDirection: 'column', gap: '8px', minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start' }}>
                          <div style={{ width: 38, height: 38, borderRadius: '9px', backgroundColor: darkMode ? '#1e293b' : '#ffffff', border: `1px solid ${theme.border}`, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '1rem', flexShrink: 0, overflow: 'hidden' }}>
                            {p.imagen_url
                              ? <img src={p.imagen_url} alt={p.nombre} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                              : '📦'}
                          </div>
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div style={{ fontSize: '0.82rem', fontWeight: 700, color: theme.text, lineHeight: 1.25, display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }} title={p.nombre}>
                              {p.nombre}
                            </div>
                            <div style={{ fontSize: '0.68rem', color: theme.subtext, marginTop: '2px' }}>
                              {p.codigo ? `#${p.codigo}` : (p.categoria || 'producto')}
                            </div>
                          </div>
                        </div>

                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '6px' }}>
                          <span style={{ fontSize: '0.95rem', fontWeight: 800, color: theme.text }}>${Number(p.precio).toLocaleString()}</span>
                          <span style={{ fontSize: '0.65rem', fontWeight: 700, padding: '2px 7px', borderRadius: 999, backgroundColor: sinStock ? '#fee2e2' : stockBajo ? '#fef3c7' : '#dcfce7', color: sinStock ? '#b91c1c' : stockBajo ? '#92400e' : '#047857' }}>
                            {sinStock ? 'Sin stock' : `${stockNum} u.`}
                          </span>
                        </div>

                        <button
                          onClick={() => agregarProducto(p)}
                          disabled={sinStock || alMaximo}
                          style={{
                            width: '100%',
                            padding: '8px',
                            borderRadius: '8px',
                            border: 'none',
                            fontWeight: 700,
                            fontSize: '0.78rem',
                            color: '#fff',
                            backgroundColor: sinStock || alMaximo ? '#cbd5e1' : '#4f46e5',
                            cursor: sinStock || alMaximo ? 'not-allowed' : 'pointer',
                          }}
                        >
                          {sinStock ? 'Sin stock' : alMaximo ? 'Máximo en carrito' : enCarrito > 0 ? `+ Agregar otro (${enCarrito})` : '+ Agregar'}
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          {/* CARRITO Y TOTALES */}
          <div className="r-static" style={{ display: 'flex', flexDirection: 'column', gap: '16px', position: 'sticky', top: '20px' }}>
            <div style={cardStyle}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '12px' }}>
                <h3 style={{ margin: 0, color: theme.text, fontSize: '0.95rem', fontWeight: 800 }}>🛒 Carrito</h3>
                <span style={{ fontSize: '0.72rem', fontWeight: 700, padding: '3px 9px', borderRadius: 999, backgroundColor: totalUnidades > 0 ? '#eef2ff' : theme.bg, color: totalUnidades > 0 ? '#4f46e5' : theme.subtext }}>
                  {totalUnidades} {totalUnidades === 1 ? 'unidad' : 'unidades'}
                </span>
              </div>

              {carrito.length === 0 ? (
                <div style={{ textAlign: 'center', padding: '26px 10px', color: theme.subtext, border: `1.5px dashed ${theme.border}`, borderRadius: '12px' }}>
                  <div style={{ fontSize: '1.7rem', marginBottom: '6px' }}>🛒</div>
                  <div style={{ fontSize: '0.82rem' }}>Tocá “Agregar” en un producto para empezar.</div>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column' }}>
                  {carrito.map(item => (
                    <div key={item.id} style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '11px 0', borderBottom: `1px solid ${theme.border}` }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                        <span style={{ fontSize: '0.82rem', fontWeight: 700, color: theme.text, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={item.nombre}>{item.nombre}</span>
                        <button onClick={() => quitarDelCarrito(item.id)} style={{ background: 'transparent', border: 'none', color: '#ef4444', cursor: 'pointer', fontSize: '0.85rem', flexShrink: 0 }} title="Quitar">✕</button>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '2px', border: `1px solid ${theme.border}`, borderRadius: '8px', overflow: 'hidden' }}>
                          <button onClick={() => cambiarCantidad(item.id, -1)} disabled={item.unidades <= 1} style={{ padding: '4px 9px', border: 'none', background: theme.bg, color: theme.text, cursor: item.unidades <= 1 ? 'not-allowed' : 'pointer', fontWeight: 800 }}>−</button>
                          <span style={{ padding: '0 8px', fontSize: '0.8rem', fontWeight: 800, color: theme.text, minWidth: '22px', textAlign: 'center' }}>{item.unidades}</span>
                          <button onClick={() => cambiarCantidad(item.id, 1)} disabled={item.unidades >= (Number(item.cantidad) || 0)} style={{ padding: '4px 9px', border: 'none', background: theme.bg, color: theme.text, cursor: item.unidades >= (Number(item.cantidad) || 0) ? 'not-allowed' : 'pointer', fontWeight: 800 }}>+</button>
                        </div>
                        <span style={{ fontSize: '0.85rem', fontWeight: 800, color: theme.text }}>${(item.precio * item.unidades).toLocaleString()}</span>
                      </div>
                    </div>
                  ))}

                  <div style={{ marginTop: '16px', display: 'flex', flexDirection: 'column', gap: '12px' }}>
                    <div className="r-stack-2" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
                      <div>
                        <label style={{ fontSize: '0.68rem', color: theme.subtext, fontWeight: 700, textTransform: 'uppercase' }}>Descuento $</label>
                        <input type="number" value={descuento} onChange={e => setDescuento(Number(e.target.value))} style={{ ...inputStyle, marginTop: '4px', padding: '9px 11px' }} />
                      </div>
                      <div>
                        <label style={{ fontSize: '0.68rem', color: theme.subtext, fontWeight: 700, textTransform: 'uppercase' }}>Método de pago</label>
                        <select value={metodoPago} onChange={e => setMetodoPago(e.target.value)} style={{ ...inputStyle, marginTop: '4px', padding: '9px 11px' }}>
                          <option>Efectivo</option>
                          <option>Transferencia</option>
                          <option>Tarjeta</option>
                        </select>
                      </div>
                    </div>

                    {metodoPago === 'Efectivo' && (
                      <div>
                        <label style={{ fontSize: '0.68rem', color: theme.subtext, fontWeight: 700, textTransform: 'uppercase' }}>Paga con</label>
                        <input type="number" value={montoPagado} onChange={e => setMontoPagado(e.target.value)} style={{ ...inputStyle, marginTop: '4px', padding: '9px 11px' }} placeholder="0" />
                        <div style={{ marginTop: '6px', color: '#4f46e5', fontWeight: 700, fontSize: '0.82rem' }}>
                          Vuelto: ${vuelto().toLocaleString()}
                        </div>
                      </div>
                    )}

                    <div style={{ textAlign: 'right', backgroundColor: theme.bg, padding: '13px 15px', borderRadius: '12px', border: `1px solid ${theme.border}` }}>
                      <div style={{ fontSize: '0.8rem', color: theme.subtext }}>Subtotal: ${subtotalCarrito().toLocaleString()}</div>
                      <div style={{ fontSize: '0.8rem', color: '#ef4444' }}>Descuento: -${Number(descuento || 0).toLocaleString()}</div>
                      <div style={{ fontSize: '1.7rem', fontWeight: 900, color: '#059669', marginTop: '4px' }}>TOTAL: ${totalConDescuento().toLocaleString()}</div>
                    </div>
                    <button onClick={finalizarVenta} disabled={!cierre} style={{ width: '100%', backgroundColor: cierre ? '#10b981' : '#cbd5e1', color: '#fff', border: 'none', padding: '15px', borderRadius: '12px', fontWeight: 800, fontSize: '1rem', cursor: cierre ? 'pointer' : 'not-allowed' }}>
                      ✅ Finalizar venta
                    </button>
                  </div>
                </div>
              )}
            </div>

            {ticketFinal && (
              <div style={cardStyle}>
                <h4 style={{ color: theme.text, margin: '0 0 8px', fontSize: '0.9rem' }}>Última venta</h4>
                <div style={{ color: theme.subtext, fontSize: '0.82rem', marginBottom: '14px' }}>
                  Total: <strong style={{ color: '#059669' }}>${ticketFinal.total.toLocaleString()}</strong> · {ticketFinal.metodo_pago}
                </div>
                <button onClick={() => imprimirTicketVenta(ticketFinal)} style={{ width: '100%', padding: '10px', backgroundColor: theme.bg, color: theme.text, borderRadius: '9px', border: `1px solid ${theme.border}`, cursor: 'pointer', fontWeight: 700, fontSize: '0.8rem' }}>🖨️ Re-imprimir ticket</button>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
