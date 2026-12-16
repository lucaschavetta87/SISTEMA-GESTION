"use client";

import React, { useEffect, useMemo, useState } from 'react';
import {
  Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';
import { supabase } from '../app/supabase';
import type { Sesion } from '../app/lib/auth';
import {
  fmtMoneda, fmtMonedaCorta, haceDias, ingresosUltimos7Dias, kpisDelDia,
  ordenesDelDia, rankingProductos, rankingServicios, ventasDelDia,
  type OrdenDash, type RankingProducto, type RankingServicio, type VentaDash,
} from '../app/lib/dashboard';

interface Props {
  darkMode?: boolean;
  sesion?: Sesion | null;
}

function Variacion({ valor }: { valor: number | null }) {
  if (valor === null) {
    return <span style={{ fontSize: '0.7rem', color: '#94a3b8', fontWeight: 700 }}>sin comparación</span>;
  }
  const sube = valor >= 0;
  return (
    <span style={{ fontSize: '0.72rem', fontWeight: 800, color: sube ? '#10b981' : '#ef4444' }}>
      {sube ? '▲' : '▼'} {Math.abs(valor)}% vs ayer
    </span>
  );
}

function KpiCard({
  etiqueta, valor, icono, color, children, theme, darkMode,
}: {
  etiqueta: string;
  valor: string;
  icono: string;
  color: string;
  children?: React.ReactNode;
  theme: any;
  darkMode: boolean;
}) {
  return (
    <div style={{ backgroundColor: theme.card, padding: '18px', borderRadius: '18px', border: `1px solid ${theme.border}`, boxShadow: darkMode ? '0 4px 15px rgba(0,0,0,0.25)' : '0 4px 12px rgba(0,0,0,0.05)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
        <span style={{ color: theme.subtext, fontWeight: 700, fontSize: '0.78rem', textTransform: 'uppercase', letterSpacing: '0.4px' }}>{etiqueta}</span>
        <span style={{ backgroundColor: `${color}22`, padding: '6px 8px', borderRadius: '10px', color }}>{icono}</span>
      </div>
      <div style={{ fontSize: '1.6rem', fontWeight: 800, color: theme.text, lineHeight: 1.1 }}>{valor}</div>
      {children && <div style={{ marginTop: '6px' }}>{children}</div>}
    </div>
  );
}

function RankingLista({
  items, theme, sufijo,
}: {
  items: { nombre: string; etiqueta: string }[];
  theme: any;
  sufijo?: string;
}) {
  if (!items.length) {
    return <div style={{ color: theme.subtext, fontSize: '0.8rem', padding: '10px 0' }}>Sin datos todavía.</div>;
  }
  const max = Math.max(...items.map((i) => i.etiqueta ? Number(i.etiqueta.split(' ')[0]) || 1 : 1), 1);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      {items.map((i, idx) => {
        const n = Number(i.etiqueta.split(' ')[0]) || 1;
        return (
          <div key={i.nombre + idx}>
            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.8rem', marginBottom: '3px' }}>
              <span style={{ color: theme.text, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {idx + 1}. {i.nombre}
              </span>
              <span style={{ color: theme.subtext, fontWeight: 700, flex: '0 0 auto' }}>{i.etiqueta}{sufijo}</span>
            </div>
            <div style={{ height: 7, borderRadius: 999, backgroundColor: theme.row, overflow: 'hidden' }}>
              <div style={{ height: '100%', width: `${Math.max(6, (n / max) * 100)}%`, borderRadius: 999, background: idx === 0 ? '#6366f1' : idx === 1 ? '#8b5cf6' : '#a5b4fc' }} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Dashboard({ darkMode = true, sesion = null }: Props) {
  const [ventas, setVentas] = useState<VentaDash[]>([]);
  const [ordenes, setOrdenes] = useState<OrdenDash[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const esAdmin = sesion?.rol === 'admin';
  const sucursalId = sesion?.sucursal?.id ?? null;

  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    row: darkMode ? '#0f172a' : '#f1f5f9',
    shadow: darkMode ? '0 4px 15px rgba(0,0,0,0.3)' : '0 4px 12px rgba(0,0,0,0.05)',
  };

  const cardStyle: React.CSSProperties = {
    backgroundColor: theme.card,
    padding: '20px',
    borderRadius: '20px',
    border: `1px solid ${theme.border}`,
    boxShadow: theme.shadow,
  };

  useEffect(() => {
    let cancelado = false;
    (async () => {
      setCargando(true);
      setError(null);
      let qv = supabase
        .from('ventas')
        .select('id,fecha,fecha_iso,total,metodo_pago,estado,items,sucursal_id')
        .order('id', { ascending: false })
        .limit(3000);
      let qo = supabase
        .from('ordenes')
        .select('id,fecha,fecha_entrega,estado_orden,seña,saldo,presupuesto_total,nombre,equipo,falla,reparaciones,sucursal_id')
        .order('id', { ascending: false })
        .limit(3000);

      // El administrador ve todas las sucursales; el resto, solo la suya.
      if (!esAdmin && sucursalId) {
        qv = qv.eq('sucursal_id', sucursalId);
        qo = qo.eq('sucursal_id', sucursalId);
      }

      const [vRes, oRes] = await Promise.all([qv, qo]);
      if (cancelado) return;
      if (vRes.error || oRes.error) {
        setError('No se pudieron cargar los datos del dashboard.');
      } else {
        setVentas((vRes.data ?? []) as unknown as VentaDash[]);
        setOrdenes((oRes.data ?? []) as unknown as OrdenDash[]);
      }
      setCargando(false);
    })();
    return () => {
      cancelado = true;
    };
  }, [sesion?.id, esAdmin, sucursalId]);

  const kpis = useMemo(() => kpisDelDia(ventas, ordenes), [ventas, ordenes]);
  const serie7 = useMemo(() => ingresosUltimos7Dias(ventas, ordenes), [ventas, ordenes]);
  const ventasHoy = useMemo(() => ventasDelDia(ventas), [ventas]);
  const serviciosHoy = useMemo(() => ordenesDelDia(ordenes), [ordenes]);

  const desde30 = useMemo(() => haceDias(30), []);
  const prod30 = useMemo(() => rankingProductos(ventas, desde30), [ventas, desde30]);
  const prodHist = useMemo(() => rankingProductos(ventas, null), [ventas]);
  const serv30 = useMemo(() => rankingServicios(ordenes, desde30), [ordenes, desde30]);
  const servHist = useMemo(() => rankingServicios(ordenes, null), [ordenes]);

  const totalVendidoHoy = ventasHoy.reduce((a, v) => a + v.total, 0);

  const listaProd = (r: RankingProducto[]) =>
    r.slice(0, 6).map((p) => ({ nombre: p.nombre, etiqueta: `${p.unidades} u · ${fmtMoneda(p.total)}` }));
  const listaServ = (r: RankingServicio[]) =>
    r.slice(0, 6).map((s) => ({ nombre: s.nombre, etiqueta: `${s.cantidad}` }));

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '22px' }}>
      {/* HEADER */}
      <header>
        <h1 style={{ fontSize: 'clamp(1.5rem, 4vw, 2.2rem)', fontWeight: 800, margin: 0 }}>Overview</h1>
        <p style={{ color: theme.subtext, margin: '4px 0 0', fontSize: '0.85rem' }}>
          Bienvenido{sesion?.nombre ? `, ${sesion.nombre}` : ''}.{' '}
          {esAdmin ? 'Viendo todas las sucursales.' : 'Resumen de actividad de tu sucursal.'}
        </p>
      </header>

      {error && (
        <div style={{ ...cardStyle, color: '#ef4444', fontWeight: 700, border: '1px solid rgba(239,68,68,0.4)' }}>{error}</div>
      )}

      {/* KPIs */}
      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '14px' }}>
        <KpiCard etiqueta="Caja de hoy" valor={fmtMoneda(kpis.cajaHoy)} icono="💵" color="#8B5CF6" theme={theme} darkMode={darkMode}>
          <Variacion valor={kpis.variacionCaja} />
        </KpiCard>
        <KpiCard etiqueta="Ventas de hoy" valor={String(kpis.ventasHoy)} icono="🛒" color="#3B82F6" theme={theme} darkMode={darkMode}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '2px' }}>
            <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>Ticket promedio {fmtMoneda(kpis.ticketPromedio)}</span>
            <Variacion valor={kpis.variacionVentas} />
          </div>
        </KpiCard>
        <KpiCard etiqueta="Equipos en taller" valor={String(kpis.equiposTaller)} icono="📱" color="#10b981" theme={theme} darkMode={darkMode}>
          <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>órdenes sin entregar</span>
        </KpiCard>
        <KpiCard etiqueta="Deuda CC" valor={fmtMoneda(kpis.deudaCC)} icono="⏳" color="#EF4444" theme={theme} darkMode={darkMode}>
          <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>saldo pendiente de clientes</span>
        </KpiCard>
      </section>

      {/* GRÁFICO 7 DÍAS */}
      <section style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', flexWrap: 'wrap', marginBottom: '12px' }}>
          <h3 style={{ margin: 0, fontWeight: 700, color: theme.text }}>Ingresos últimos 7 días</h3>
          <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>productos + servicios</span>
        </div>
        <div style={{ width: '100%', height: 280 }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={serie7} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke={darkMode ? '#334155' : '#E5E7EB'} />
              <XAxis dataKey="etiqueta" axisLine={false} tickLine={false} tick={{ fill: theme.subtext, fontSize: 11 }} />
              <YAxis axisLine={false} tickLine={false} width={54} tick={{ fill: theme.subtext, fontSize: 11 }} tickFormatter={(v) => fmtMonedaCorta(v)} />
              <Tooltip
                cursor={{ fill: darkMode ? '#111827' : '#F3F4F6', opacity: 0.6 }}
                contentStyle={{ borderRadius: '12px', border: 'none', boxShadow: theme.shadow, backgroundColor: theme.card, color: theme.text }}
                formatter={(v: any, n: any) => [fmtMoneda(v), n]}
                labelFormatter={(l) => `Día ${l}`}
              />
              <Legend wrapperStyle={{ fontSize: '0.75rem', color: theme.subtext }} />
              <Bar dataKey="productos" name="Productos" stackId="ingresos" fill="#6366f1" radius={[0, 0, 0, 0]} />
              <Bar dataKey="servicios" name="Servicios" stackId="ingresos" fill="#10b981" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </section>

      {/* VENDIDO HOY */}
      <section style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '18px' }} className="r-stack">
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', marginBottom: '10px' }}>
            <h3 style={{ margin: 0, fontWeight: 700, color: theme.text }}>Vendido hoy</h3>
            <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>{fmtMoneda(totalVendidoHoy)}</span>
          </div>
          {cargando ? (
            <div style={{ color: theme.subtext, fontSize: '0.85rem' }}>Cargando…</div>
          ) : ventasHoy.length === 0 ? (
            <div style={{ color: theme.subtext, fontSize: '0.85rem', padding: '8px 0' }}>Todavía no hay ventas de productos hoy.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: 320, overflowY: 'auto' }}>
              {ventasHoy.map((v) => (
                <div key={v.id} style={{ backgroundColor: theme.row, borderRadius: '12px', padding: '10px 12px', border: `1px solid ${theme.border}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.78rem', fontWeight: 800, color: theme.text }}>
                    <span>🕒 {v.hora} · {v.metodo}</span>
                    <span>{fmtMoneda(v.total)}</span>
                  </div>
                  <div style={{ marginTop: '4px', display: 'flex', flexDirection: 'column', gap: '2px' }}>
                    {v.items.map((i, idx) => (
                      <div key={idx} style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.74rem', color: theme.subtext }}>
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{i.unidades}× {i.nombre}</span>
                        <span style={{ flex: '0 0 auto' }}>{fmtMoneda(i.subtotal)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: '8px', marginBottom: '10px' }}>
            <h3 style={{ margin: 0, fontWeight: 700, color: theme.text }}>Servicios de hoy</h3>
            <span style={{ fontSize: '0.72rem', color: theme.subtext, fontWeight: 700 }}>{serviciosHoy.length} órdenes</span>
          </div>
          {cargando ? (
            <div style={{ color: theme.subtext, fontSize: '0.85rem' }}>Cargando…</div>
          ) : serviciosHoy.length === 0 ? (
            <div style={{ color: theme.subtext, fontSize: '0.85rem', padding: '8px 0' }}>No ingresaron equipos hoy.</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '10px', maxHeight: 320, overflowY: 'auto' }}>
              {serviciosHoy.map((o) => (
                <div key={o.id} style={{ backgroundColor: theme.row, borderRadius: '12px', padding: '10px 12px', border: `1px solid ${theme.border}` }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: '8px', fontSize: '0.78rem', fontWeight: 800, color: theme.text }}>
                    <span>#{String(o.id).slice(-4)} · {o.nombre || 'Sin nombre'}</span>
                    <span style={{ color: '#f59e0b' }}>{o.estado_orden || 'Pendiente'}</span>
                  </div>
                  <div style={{ fontSize: '0.74rem', color: theme.subtext, marginTop: '2px' }}>
                    {[o.equipo, o.falla].filter(Boolean).join(' · ') || 'Sin detalle'}
                  </div>
                  <div style={{ fontSize: '0.72rem', color: theme.subtext, marginTop: '3px' }}>
                    Presup. {fmtMoneda(o.presupuesto_total)} · Seña {fmtMoneda(o.seña)} · Saldo {fmtMoneda(o.saldo)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* RANKING PRODUCTOS */}
      <section style={cardStyle}>
        <h3 style={{ margin: '0 0 14px', fontWeight: 700, color: theme.text }}>🏆 Lo que más se vende</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }} className="r-stack">
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: theme.subtext, marginBottom: '10px' }}>Últimos 30 días</div>
            <RankingLista items={listaProd(prod30)} theme={theme} />
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: theme.subtext, marginBottom: '10px' }}>Histórico</div>
            <RankingLista items={listaProd(prodHist)} theme={theme} />
          </div>
        </div>
      </section>

      {/* RANKING SERVICIOS */}
      <section style={cardStyle}>
        <h3 style={{ margin: '0 0 14px', fontWeight: 700, color: theme.text }}>🔧 Servicios que más salen</h3>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '20px' }} className="r-stack">
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: theme.subtext, marginBottom: '10px' }}>Últimos 30 días</div>
            <RankingLista items={listaServ(serv30)} theme={theme} sufijo=" órdenes" />
          </div>
          <div>
            <div style={{ fontSize: '0.7rem', fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.5px', color: theme.subtext, marginBottom: '10px' }}>Histórico</div>
            <RankingLista items={listaServ(servHist)} theme={theme} sufijo=" órdenes" />
          </div>
        </div>
      </section>
    </div>
  );
}
