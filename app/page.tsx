"use client";


import React, { useState, useEffect, useMemo } from "react";

/* Recharts se usa dentro de components/Dashboard.tsx */


import { supabase } from "./supabase";

import Navbar from "../components/Navbar";

import Servicio from "../components/Servicio";

import Ordenes from "../components/Ordenes";

import Stock from "../components/GestionStock";

import Ventas from "../components/Ventas";

import Presupuestos from "../components/Presupuestos";

import Facturacion from "../components/Facturacion";

import ClientesCC from "../components/ClientesCC";

import Caja from "../components/Caja";

import GestionUsuarios from "../components/GestionUsuarios";

import WhatsApp from "../components/WhatsApp";

import RegistroEquipos from "../components/RegistroEquipos";

import VideoLlamadas from "../components/VideoLlamadas";
import Dashboard from "../components/Dashboard";

import {

  iniciarSesion,

  obtenerSesion,

  cerrarSesion as cerrarSesionLocal,

  tieneModulo,

  type Sesion,

} from "./lib/auth";

import { obtenerCierreAbierto, registrarMovimiento, type Cierre } from "./lib/caja";


// =======================

// Tipos e Interfaces

// =======================


interface Orden {

id: number;

nombre: string;

telefono?: string;

equipo?: string;

falla?: string;

reparaciones?: string;

seña?: number | string | null;

saldo?: number | string | null;

fecha?: string | null;

fecha_entrega?: string | null;

presupuesto_total?: number | null;

estado_orden: string | null;

cliente_id?: number | null;

es_cuenta_corriente?: boolean;

}


interface Venta {

id: number;

fecha?: string | null;

total?: number | string | null;

}


interface StockItem {

id: number;

nombre: string;

cantidad: number;

[key: string]: any;

}


type TabKey = "inicio" | "servicio" | "ordenes" | "registro_equipos" | "stock" | "ventas" | "caja" | "clientes" | "presupuestos" | "facturacion" | "usuarios" | "whatsapp";


// =======================

// Configuración y Temas

// =======================


const APP_TITLE = "CONFIX";


const buildTheme = (darkMode: boolean) => ({

bg: darkMode ? "#0f172a" : "#F9FAFB",

sidebar: darkMode ? "#1e293b" : "#6366F1",

card: darkMode ? "#1e293b" : "#FFFFFF",

text: darkMode ? "#f8fafc" : "#111827",

subtext: darkMode ? "#94a3b8" : "#6B7280",

accent: "#8B5CF6",

border: "transparent",

shadow: "0 10px 15px -3px rgba(0, 0, 0, 0.04), 0 4px 6px -2px rgba(0, 0, 0, 0.02)"

});


const ControlCelApp: React.FC = () => {

const [sesion, setSesion] = useState<Sesion | null>(null);

const [sucursalActivaId, setSucursalActivaId] = useState<number | null>(null);

const [sucursales, setSucursales] = useState<{ id: number; nombre: string; direccion: string }[]>([]);

const [cierreAbierto, setCierreAbierto] = useState<Cierre | null>(null);

const [user, setUser] = useState("");

const [pass, setPass] = useState("");

const [errorLogin, setErrorLogin] = useState("");

const [cargandoLogin, setCargandoLogin] = useState(false);

const [darkMode, setDarkMode] = useState(false);

const [activeTab, setActiveTab] = useState<TabKey>("inicio");

const [menuAbierto, setMenuAbierto] = useState(false);

const [ordenes, setOrdenes] = useState<Orden[]>([]);

const [ventas, setVentas] = useState<Venta[]>([]);

const [stock, setStock] = useState<StockItem[]>([]);

const [loading, setLoading] = useState(false);


const theme = buildTheme(darkMode);

useEffect(() => {
  setMenuAbierto(false);
}, [activeTab]);


// =======================
// Carga de Datos
// =======================

useEffect(() => {
  const guardada = obtenerSesion();
  if (guardada) {
    setSesion(guardada);
    setSucursalActivaId(guardada.sucursal.id);
    setActiveTab(primerTab(guardada));
  }
}, []);

useEffect(() => {
  if (!sesion) return;
  if (sesion.rol === "admin") {
    supabase.from("sucursales").select("id, nombre, direccion").order("id", { ascending: true })
      .then(({ data }) => { if (data) setSucursales(data as any); });
  } else {
    setSucursales([{ id: sesion.sucursal.id, nombre: sesion.sucursal.nombre, direccion: "" }]);
  }
  const recargar = async () => setCierreAbierto(await obtenerCierreAbierto(sesion.id));
  recargar();
}, [sesion?.id]);

useEffect(() => {
  if (sesion && sucursalActivaId) cargarDatos(sucursalActivaId);
}, [sesion?.id, sucursalActivaId]);

const recargarCaja = async () => {
  if (!sesion) return;
  setCierreAbierto(await obtenerCierreAbierto(sesion.id));
};

const cargarDatos = async (sucursalId: number) => {
  try {
    setLoading(true);
    const [sRes, oRes, vRes] = await Promise.all([
      supabase.from("stock").select("*").eq("sucursal_id", sucursalId).order("nombre", { ascending: true }),
      supabase.from("ordenes").select("*").eq("sucursal_id", sucursalId).order("id", { ascending: false }),
      supabase.from("ventas").select("*").eq("sucursal_id", sucursalId).order("id", { ascending: false })
    ]);

    if (sRes.data) setStock(sRes.data as StockItem[]);
    if (oRes.data) setOrdenes(oRes.data as Orden[]);
    if (vRes.data) setVentas(vRes.data as Venta[]);
  } catch (error) {
    console.error("Error al cargar datos:", error);
  } finally {
    setLoading(false);
  }
};

const guardarOrden = async (nueva: any) => {

try {

setLoading(true); // Mostramos carga para asegurar sincronización

const ordenLimpia = {

id: nueva.id || Date.now(),

fecha: nueva.fecha,

nombre: nueva.nombre,

telefono: nueva.telefono,

equipo: nueva.equipo || `${nueva.producto} ${nueva.marca}`,

falla: nueva.falla || "",

reparaciones: nueva.reparaciones || "",

seña: Number(nueva.seña) || 0,

saldo: Number(nueva.saldo) || 0,

estado_general: nueva.estado_general || nueva.estadoGeneral || "",

presupuesto_total: Number(nueva.presupuesto_total) || Number(nueva.presupuestoTotal) || 0,

pinSeguridad: nueva.pinSeguridad || "",

patronSeguridad: nueva.patronSeguridad || "",

estado_orden: "Pendiente",

cliente_id: nueva.cliente_id || null,

es_cuenta_corriente: nueva.es_cuenta_corriente || false,

sucursal_id: nueva.sucursal_id || sucursalActivaId

};


// 1. Insertar la orden

const { error: errorOrden } = await supabase.from("ordenes").insert([ordenLimpia]);

if (errorOrden) throw errorOrden;


// 2. Si es CC, actualizar saldo del cliente con lógica de suma forzada

if (ordenLimpia.es_cuenta_corriente && ordenLimpia.cliente_id) {

// Traemos el saldo actual directo de la nube para evitar errores de caché

const { data: clienteActual } = await supabase

.from('clientes')

.select('saldo_cc')

.eq('id', ordenLimpia.cliente_id)

.single();


const saldoExistente = Number(clienteActual?.saldo_cc) || 0;

const nuevoSaldo = saldoExistente + ordenLimpia.saldo;


const { error: errorCC } = await supabase

.from('clientes')

.update({ saldo_cc: nuevoSaldo })

.eq('id', ordenLimpia.cliente_id);

if (errorCC) console.error("Error actualizando saldo CC:", errorCC.message);

}


// 3. Si se cobró una seña y hay caja abierta, la registramos en la caja

let avisoCaja = "";

if (Number(ordenLimpia.seña) > 0) {

if (cierreAbierto) {

const mov = await registrarMovimiento({

cierre: cierreAbierto,

tipo: "seña",

concepto: `Seña orden #${ordenLimpia.id} – ${ordenLimpia.nombre}`,

metodoPago: "Efectivo",

monto: Number(ordenLimpia.seña),

referenciaId: ordenLimpia.id

});

avisoCaja = mov.ok ? " Seña registrada en la caja." : ` (La seña no se pudo registrar en caja: ${mov.error})`;

} else {

avisoCaja = " ⚠️ No había caja abierta: la seña NO quedó registrada en caja.";

}

}


// 4. Recargar todos los datos globales antes de cambiar de pestaña

if (sucursalActivaId) await cargarDatos(sucursalActivaId);

alert("✅ Orden guardada y saldo de Cliente actualizado." + avisoCaja);

setActiveTab("ordenes"); // Te mando a órdenes para refrescar la vista

} catch (error: any) {

console.error("Error en proceso de guardado:", error);

alert("Error: " + error.message);

} finally {

setLoading(false);

}

};


const primerTab = (s: Sesion): TabKey => {

const orden: TabKey[] = ["inicio", "ventas", "caja", "stock", "servicio", "ordenes", "registro_equipos", "presupuestos", "clientes", "whatsapp", "facturacion", "usuarios"];

return orden.find((t) => tieneModulo(s, t)) ?? "inicio";

};


const handleLogin = async (e: React.FormEvent) => {

e.preventDefault();

setCargandoLogin(true);

setErrorLogin("");

const res = await iniciarSesion(user, pass);

setCargandoLogin(false);

if (!res.ok || !res.sesion) {

setErrorLogin(res.error || "No se pudo iniciar sesión.");

return;

}

setSesion(res.sesion);

setSucursalActivaId(res.sesion.sucursal.id);

setActiveTab(primerTab(res.sesion));

};


const manejarSalir = () => {

cerrarSesionLocal();

setSesion(null);

setCierreAbierto(null);

setSucursalActivaId(null);

setActiveTab("inicio");

setUser("");

setPass("");

setErrorLogin("");

};


// =======================

// Renderizado

// =======================


if (!sesion) {

return (

<div style={{ minHeight: "100vh", backgroundColor: "#6366F1", display: "flex", justifyContent: "center", alignItems: "center", padding: "16px", boxSizing: "border-box", fontFamily: "sans-serif" }}>

<form onSubmit={handleLogin} className="confix-login" style={{ backgroundColor: "#FFFFFF", padding: "40px", borderRadius: "24px", width: "100%", maxWidth: "380px", textAlign: "center", boxShadow: "0 20px 25px -5px rgba(0,0,0,0.1)" }}>

<h1 style={{ fontWeight: 900, color: "#111827", marginBottom: "8px", fontSize: "1.8rem" }}>CON<span style={{ color: "#6366F1" }}>-FIX</span></h1>

<p style={{ color: "#6B7280", fontSize: "0.8rem", margin: "0 0 24px" }}>Sistema de gestión · ingresá con tu usuario</p>

<input type="text" placeholder="Usuario" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="username" style={{ width: "100%", padding: "12px", marginBottom: "15px", borderRadius: "10px", border: "1px solid #E5E7EB", outline: "none" }} />

<input type="password" placeholder="Contraseña" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="current-password" style={{ width: "100%", padding: "12px", marginBottom: "12px", borderRadius: "10px", border: "1px solid #E5E7EB", outline: "none" }} />

{errorLogin && (

<div style={{ color: "#DC2626", backgroundColor: "#FEE2E2", padding: "9px", borderRadius: "8px", fontSize: "0.8rem", marginBottom: "12px", fontWeight: 600 }}>

{errorLogin}

</div>

)}

<button type="submit" disabled={cargandoLogin} style={{ width: "100%", padding: "12px", borderRadius: "10px", border: "none", backgroundColor: cargandoLogin ? "#A5B4FC" : "#6366F1", color: "#FFFFFF", fontWeight: 600, cursor: "pointer" }}>

{cargandoLogin ? "Ingresando…" : "Entrar"}

</button>

</form>

</div>

);

}


return (

<div style={{ display: "flex", minHeight: "100vh", backgroundColor: theme.bg, color: theme.text, fontFamily: "'Inter', sans-serif" }}>

{menuAbierto && <div className="confix-backdrop" onClick={() => setMenuAbierto(false)} />}

<aside className="confix-aside" style={{ width: "260px", backgroundColor: theme.sidebar, padding: "32px 18px", display: "flex", flexDirection: "column", gap: "24px", flexShrink: 0 }}>

<h2 style={{ color: "#FFFFFF", fontWeight: 800, margin: "0 0 16px 14px", fontSize: "1.3rem" }}>{APP_TITLE}</h2>

<Navbar

activeTab={activeTab}

setActiveTab={setActiveTab}

darkMode={darkMode}

setDarkMode={setDarkMode}

sesion={sesion}

onSalir={manejarSalir}

sucursales={sucursales}

sucursalActivaId={sucursalActivaId ?? undefined}

onCambiarSucursal={(id) => setSucursalActivaId(id)}

abierto={menuAbierto}

onToggleMenu={() => setMenuAbierto((v) => !v)}

/>

</aside>


<main className="confix-main" style={{ flexGrow: 1, padding: "40px 52px", overflowY: "auto" }}>

<div style={{ maxWidth: "1360px", margin: "0 auto" }}>

{activeTab === "inicio" && <Dashboard darkMode={darkMode} sesion={sesion} />}


{activeTab !== "inicio" && (

<section className="confix-section" style={{ backgroundColor: theme.card, borderRadius: "24px", padding: "28px", boxShadow: theme.shadow, minHeight: "70vh" }}>

{activeTab === "servicio" && <Servicio onSave={guardarOrden} darkMode={darkMode} sucursales={sucursales} sucursalId={sucursalActivaId} />}

{activeTab === "ordenes" && <Ordenes ordenes={ordenes} setOrdenes={setOrdenes} stock={stock} setStock={setStock} darkMode={darkMode} sucursales={sucursales} />}

{activeTab === "registro_equipos" && <RegistroEquipos darkMode={darkMode} />}

{activeTab === "stock" && <Stock stock={stock} setStock={setStock} darkMode={darkMode} sucursalId={sucursalActivaId} sucursales={sucursales} sesion={sesion} />}

{activeTab === "ventas" && <Ventas stock={stock} setStock={setStock} ventas={ventas} setVentas={setVentas} darkMode={darkMode} sesion={sesion} cierre={cierreAbierto} onCambioCaja={recargarCaja} />}

{activeTab === "caja" && <Caja sesion={sesion} cierre={cierreAbierto} onCambio={recargarCaja} onIrAVentas={() => setActiveTab("ventas")} darkMode={darkMode} />}

{activeTab === "usuarios" && <GestionUsuarios sesion={sesion} darkMode={darkMode} />}

{activeTab === "clientes" && <ClientesCC darkMode={darkMode} />}

{activeTab === "presupuestos" && <Presupuestos darkMode={darkMode} />}

{activeTab === "facturacion" && <Facturacion darkMode={darkMode} />}

{activeTab === "whatsapp" && <WhatsApp darkMode={darkMode} />}

</section>

)}

</div>

</main>

<VideoLlamadas sesion={sesion} />

</div>

);

};


export default ControlCelApp; 