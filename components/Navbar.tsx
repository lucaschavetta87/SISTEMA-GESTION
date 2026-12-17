"use client";

import React, { useState } from 'react';
import Image from 'next/image';
import logoControlCel from '../assets/logo.png';
import { tieneModulo, MODULOS, type Sesion } from '../app/lib/auth';

interface NavbarProps {
  activeTab: string;
  setActiveTab: (tab: any) => void;
  darkMode: boolean;
  setDarkMode: (val: any) => void;
  sesion: Sesion | null;
  onSalir: () => void;
  sucursales?: { id: number; nombre: string; direccion?: string }[];
  sucursalActivaId?: number;
  onCambiarSucursal?: (id: number) => void;
  abierto?: boolean;
  onToggleMenu?: () => void;
}

export default function Navbar({
  activeTab,
  setActiveTab,
  darkMode,
  setDarkMode,
  sesion,
  onSalir,
  sucursales = [],
  sucursalActivaId,
  onCambiarSucursal,
  abierto = false,
  onToggleMenu,
}: NavbarProps) {
  const [hoveredTab, setHoveredTab] = useState<string | null>(null);
  const ve = (modulo: string) => tieneModulo(sesion, modulo);

  const ORDEN_BARRA = ['inicio', 'ventas', 'ordenes', 'stock', 'whatsapp', 'caja', 'presupuestos', 'clientes', 'servicio', 'registro_equipos', 'facturacion', 'usuarios'];
  const ETIQUETA_CORTA: Record<string, string> = {
    inicio: 'Inicio',
    ventas: 'Ventas',
    ordenes: 'Órdenes',
    stock: 'Stock',
    whatsapp: 'WhatsApp',
    caja: 'Caja',
    presupuestos: 'Presup.',
    clientes: 'Cta. Cte.',
    servicio: 'Ingreso',
    registro_equipos: 'Equipos',
    facturacion: 'ARCA',
    usuarios: 'Usuarios',
  };

  const C = {
    bg: darkMode ? '#0f172a' : '#ffffff',
    border: darkMode ? '#1e293b' : '#e2e8f0',
    text: darkMode ? '#e2e8f0' : '#334155',
    muted: darkMode ? '#64748b' : '#94a3b8',
    section: darkMode ? '#64748b' : '#94a3b8',
    hover: darkMode ? 'rgba(148,163,184,0.12)' : '#f1f5f9',
    activeBg: darkMode ? 'rgba(99,102,241,0.22)' : '#eef2ff',
    activeText: darkMode ? '#c7d2fe' : '#4f46e5',
    activeIcon: darkMode ? '#c7d2fe' : '#4f46e5',
    card: darkMode ? '#1e293b' : '#f8fafc',
    input: darkMode ? '#0f172a' : '#ffffff',
    inputText: darkMode ? '#f8fafc' : '#334155',
  };

  const navButtonStyle = (tabName: string): React.CSSProperties => {
    const isActive = activeTab === tabName;
    const isHovered = hoveredTab === tabName;

    return {
      width: '100%',
      padding: '9px 12px',
      borderRadius: '10px',
      border: 'none',
      cursor: 'pointer',
      fontWeight: isActive ? '700' : '500',
      fontSize: '0.86rem',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'flex-start',
      gap: '10px',
      transition: 'background-color 0.15s ease, color 0.15s ease, transform 0.15s ease',
      boxSizing: 'border-box',
      backgroundColor: isActive ? C.activeBg : (isHovered ? C.hover : 'transparent'),
      color: isActive ? C.activeText : C.text,
      marginBottom: '2px',
      boxShadow: 'none',
      transform: isHovered && !isActive ? 'translateX(2px)' : 'none',
      textAlign: 'left',
    };
  };

  const iconWrapStyle = (tabName: string): React.CSSProperties => ({
    width: '26px',
    height: '26px',
    borderRadius: '8px',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    fontSize: '0.82rem',
    backgroundColor: activeTab === tabName
      ? (darkMode ? 'rgba(99,102,241,0.35)' : '#ffffff')
      : 'transparent',
    boxShadow: activeTab === tabName ? '0 1px 2px rgba(15,23,42,0.08)' : 'none',
    flexShrink: 0,
  });

  const dynamicSidebarStyle: React.CSSProperties = {
    ...sidebarStyle,
    backgroundColor: C.bg,
    borderRight: `1px solid ${C.border}`,
    boxShadow: darkMode ? '4px 0 24px rgba(0,0,0,0.35)' : '2px 0 18px rgba(15,23,42,0.04)',
  };

  return (
    <>
    <nav className={`confix-nav${abierto ? ' abierta' : ''}`} style={dynamicSidebarStyle}>
      {/* HEADER / MARCA */}
      <div
        onClick={() => setActiveTab('inicio')}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '11px',
          cursor: 'pointer',
          padding: '20px 8px 18px',
          marginBottom: '6px',
        }}
      >
        <div style={{
          backgroundColor: '#4f46e5',
          padding: '7px',
          borderRadius: '11px',
          display: 'flex',
          boxShadow: '0 6px 14px rgba(79,70,229,0.28)',
        }}>
          <Image src={logoControlCel} alt="Logo" width={26} height={26} style={{ objectFit: 'contain', filter: 'brightness(0) invert(1)' }} />
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', lineHeight: 1 }}>
          <h1 style={{ fontSize: '1.08rem', fontWeight: 800, margin: 0, color: darkMode ? '#f8fafc' : '#0f172a', letterSpacing: '-0.3px' }}>
            CON<span style={{ color: '#6366f1' }}>FIX</span>
          </h1>
          <span style={{ fontSize: '0.62rem', fontWeight: 600, color: C.muted, letterSpacing: '0.06em', textTransform: 'uppercase', marginTop: '4px' }}>
            Sistema de gestión
          </span>
        </div>
      </div>

      {/* CONTENEDOR DE SCROLL */}
      <div style={scrollContainerStyle}>
        <p style={{ ...sectionTitleStyle, color: C.section }}>Gestión</p>
        {ve('inicio') && (
          <button onMouseEnter={() => setHoveredTab('inicio')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('inicio')} style={navButtonStyle('inicio')}>
            <span style={iconWrapStyle('inicio')}>🏠</span> Inicio
          </button>
        )}
        {ve('servicio') && (
          <button onMouseEnter={() => setHoveredTab('servicio')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('servicio')} style={navButtonStyle('servicio')}>
            <span style={iconWrapStyle('servicio')}>🛠️</span> Ingreso Equipo
          </button>
        )}
        {ve('ordenes') && (
          <button onMouseEnter={() => setHoveredTab('ordenes')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('ordenes')} style={navButtonStyle('ordenes')}>
            <span style={iconWrapStyle('ordenes')}>📋</span> Órdenes Taller
          </button>
        )}
        {ve('registro_equipos') && (
          <button onMouseEnter={() => setHoveredTab('registro_equipos')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('registro_equipos')} style={navButtonStyle('registro_equipos')}>
            <span style={iconWrapStyle('registro_equipos')}>🗂️</span> Registro Equipos
          </button>
        )}

        <p style={{ ...sectionTitleStyle, color: C.section, marginTop: '18px' }}>Comercial</p>
        {ve('ventas') && (
          <button onMouseEnter={() => setHoveredTab('ventas')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('ventas')} style={navButtonStyle('ventas')}>
            <span style={iconWrapStyle('ventas')}>💰</span> Punto de Venta
          </button>
        )}
        {ve('caja') && (
          <button onMouseEnter={() => setHoveredTab('caja')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('caja')} style={navButtonStyle('caja')}>
            <span style={iconWrapStyle('caja')}>💵</span> Caja y Cierres
          </button>
        )}
        {ve('stock') && (
          <button onMouseEnter={() => setHoveredTab('stock')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('stock')} style={navButtonStyle('stock')}>
            <span style={iconWrapStyle('stock')}>📦</span> Inventario
          </button>
        )}
        {ve('presupuestos') && (
          <button onMouseEnter={() => setHoveredTab('presupuestos')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('presupuestos')} style={navButtonStyle('presupuestos')}>
            <span style={iconWrapStyle('presupuestos')}>📄</span> Presupuestos
          </button>
        )}
        {ve('clientes') && (
          <button onMouseEnter={() => setHoveredTab('clientes')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('clientes')} style={navButtonStyle('clientes')}>
            <span style={iconWrapStyle('clientes')}>💳</span> Cuenta Corriente
          </button>
        )}
        {ve('whatsapp') && (
          <button onMouseEnter={() => setHoveredTab('whatsapp')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('whatsapp')} style={navButtonStyle('whatsapp')}>
            <span style={iconWrapStyle('whatsapp')}>💬</span> WhatsApp
          </button>
        )}

        <p style={{ ...sectionTitleStyle, color: C.section, marginTop: '18px' }}>Configuración</p>
        {ve('facturacion') && (
          <button onMouseEnter={() => setHoveredTab('facturacion')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('facturacion')} style={navButtonStyle('facturacion')}>
            <span style={iconWrapStyle('facturacion')}>🚀</span> Facturación ARCA
          </button>
        )}
        {ve('usuarios') && (
          <button onMouseEnter={() => setHoveredTab('usuarios')} onMouseLeave={() => setHoveredTab(null)} onClick={() => setActiveTab('usuarios')} style={navButtonStyle('usuarios')}>
            <span style={iconWrapStyle('usuarios')}>👥</span> Gestión de Usuarios
          </button>
        )}
      </div>

      {/* FOOTER ACCIONES */}
      <div style={{ padding: '12px 0 4px', display: 'flex', flexDirection: 'column', gap: '10px', borderTop: `1px solid ${C.border}` }}>
        {sesion?.rol === 'admin' && sucursales.length > 1 && (
          <div>
            <div style={{ fontSize: '0.6rem', color: C.section, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: '5px', marginLeft: '2px' }}>
              Sucursal activa
            </div>
            <select
              value={sucursalActivaId ?? sesion.sucursal.id}
              onChange={(e) => onCambiarSucursal?.(Number(e.target.value))}
              style={{
                width: '100%',
                padding: '9px 10px',
                borderRadius: '9px',
                border: `1px solid ${C.border}`,
                backgroundColor: C.input,
                color: C.inputText,
                fontWeight: 600,
                fontSize: '0.8rem',
                cursor: 'pointer',
              }}
            >
              {sucursales.map((s) => (
                <option key={s.id} value={s.id}>{s.nombre}</option>
              ))}
            </select>
          </div>
        )}

        <div
          onClick={() => setActiveTab('inicio')}
          style={{
            fontSize: '0.78rem',
            color: C.text,
            backgroundColor: C.card,
            borderRadius: '11px',
            padding: '10px 12px',
            cursor: 'pointer',
            border: `1px solid ${C.border}`,
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
          }}
        >
          <div style={{ width: 34, height: 34, borderRadius: '50%', backgroundColor: '#eef2ff', color: '#4f46e5', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 800, fontSize: '0.8rem', flexShrink: 0 }}>
            {(sesion?.nombre || sesion?.usuario || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{sesion?.nombre || '—'}</div>
            <div style={{ fontSize: '0.62rem', color: C.muted, fontWeight: 600, textTransform: 'uppercase', marginTop: '2px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {sesion?.rol === 'admin' ? 'Administrador · ' : ''}
              {(sucursales.find((s) => s.id === (sucursalActivaId ?? sesion?.sucursal.id))?.nombre) || sesion?.sucursal.nombre}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => setDarkMode(!darkMode)}
            title={darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'}
            style={{
              flex: 1,
              padding: '9px',
              borderRadius: '9px',
              border: `1px solid ${C.border}`,
              backgroundColor: C.input,
              color: C.text,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontWeight: 600,
              fontSize: '0.72rem',
            }}
          >
            {darkMode ? '☀️ Claro' : '🌙 Oscuro'}
          </button>
          <button
            onClick={onSalir}
            title="Cerrar sesión"
            style={{
              flex: 1,
              padding: '9px',
              borderRadius: '9px',
              border: '1px solid #fecaca',
              backgroundColor: '#fef2f2',
              color: '#dc2626',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: '6px',
              fontWeight: 700,
              fontSize: '0.72rem',
            }}
          >
            ⏻ Salir
          </button>
        </div>
      </div>
    </nav>

    {/* Barra de navegación inferior (solo se muestra en móvil) */}
    <nav className={`confix-bottomnav${abierto ? ' oculta' : ''}`}>
      {ORDEN_BARRA.filter((id) => ve(id)).slice(0, 4).map((id) => {
        const modulo = MODULOS.find((m) => m.id === id);
        return (
          <button
            key={id}
            className={activeTab === id ? 'activo' : ''}
            onClick={() => setActiveTab(id)}
          >
            <span className="icono">{modulo?.icono || '•'}</span>
            {ETIQUETA_CORTA[id] || modulo?.etiqueta || id}
          </button>
        );
      })}
      <button className={abierto ? 'activo' : ''} onClick={() => onToggleMenu?.()}>
        <span className="icono">☰</span>
        Menú
      </button>
    </nav>
    </>
  );
}

const sectionTitleStyle: React.CSSProperties = {
  fontSize: '0.63rem',
  fontWeight: '700',
  letterSpacing: '0.08em',
  margin: '0 0 8px 12px',
  textTransform: 'uppercase',
};

const sidebarStyle: React.CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  width: '260px',
  height: '100vh',
  padding: '0 14px 12px 14px',
  position: 'fixed',
  left: 0,
  top: 0,
  zIndex: 1000,
  transition: 'all 0.3s ease',
  overflowX: 'hidden',
};

const scrollContainerStyle: React.CSSProperties = {
  flexGrow: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  paddingRight: '4px',
  display: 'flex',
  flexDirection: 'column',
};
