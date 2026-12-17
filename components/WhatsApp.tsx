"use client";

import React, { useCallback, useEffect, useRef, useState } from 'react';

// ============================================================
// Tipos
// ============================================================

interface Chat {
  chatId: string;
  telefono: string;
  nombre: string;
  ultimoMensaje: string;
  fecha: string | null;
  foto: string | null;
  bot_pausado?: boolean;
}

interface Mensaje {
  id: string;
  chatId: string;
  telefono: string;
  texto: string;
  deMi: boolean;
  fecha: string | null;
}

interface Config {
  id: number;
  bot_activo: boolean;
  instrucciones: string;
  margen_reparacion: number;
  updated_at: string | null;
}

interface PrecioItem {
  id: number;
  repuesto: string;
  marca: string | null;
  modelo: string | null;
  categoria: string | null;
  precio_costo: number;
  precio_final: number | null;
  archivo_origen: string | null;
}

interface PreciosResumen {
  activos: number;
  archivo: string | null;
  items: PrecioItem[];
}

interface Status {
  ok: boolean;
  entorno: {
    evolution: boolean;
    gemini: boolean;
    instancia: string;
    modelo: string;
    token_webhook: boolean;
  };
  config: Config | null;
  configError: string | null;
  evolution: { instance: string; state: string } | null;
  evolutionError: string | null;
  webhook: { url?: string; enabled?: boolean; events?: string[] } | null;
  webhookError: string | null;
  precios: { activos: number; archivo: string | null } | null;
  preciosError: string | null;
  conversaciones: number | null;
  mensajes: number | null;
  ultimoMensaje: { telefono: string; direccion: string; texto: string; created_at: string } | null;
}

interface WhatsAppProps {
  darkMode?: boolean;
}

type Tab = 'chats' | 'bot';

// ============================================================
// Helpers
// ============================================================

function fmtFecha(s: string | null): string {
  if (!s) return '';
  try {
    return new Date(s).toLocaleString('es-AR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return s;
  }
}

function fmtTelefono(t: string): string {
  const d = (t || '').replace(/\D/g, '');
  if (d.length === 13 && d.startsWith('549')) {
    return `+54 9 ${d.slice(3, 5)} ${d.slice(5, 9)}-${d.slice(9)}`;
  }
  if (d.length === 12 && d.startsWith('54')) {
    return `+54 ${d.slice(2, 4)} ${d.slice(4, 8)}-${d.slice(8)}`;
  }
  return t || '(sin número)';
}

function fmtMoneda(n: number | null): string {
  if (n === null || n === undefined || !Number.isFinite(Number(n))) return '—';
  return `$${Number(n).toLocaleString('es-AR')}`;
}

// ============================================================
// Componente
// ============================================================

export default function WhatsApp({ darkMode = false }: WhatsAppProps) {
  const theme = {
    card: darkMode ? '#1e293b' : '#ffffff',
    bg: darkMode ? '#0f172a' : '#f8fafc',
    text: darkMode ? '#f8fafc' : '#0f172a',
    subtext: darkMode ? '#94a3b8' : '#64748b',
    border: darkMode ? '#334155' : '#e2e8f0',
    input: darkMode ? '#0f172a' : '#ffffff',
    innerBox: darkMode ? '#0f172a' : '#f1f5f9',
    hover: darkMode ? '#161e2e' : '#f9fafb',
    accent: '#25D366',
    accentDark: '#128C7E',
    danger: '#ef4444',
    warning: '#f59e0b',
    ok: '#16a34a',
  };

  const [tab, setTab] = useState<Tab>('chats');
  const [toast, setToast] = useState<{ tipo: 'ok' | 'err'; texto: string } | null>(null);

  // Chats
  const [chats, setChats] = useState<Chat[]>([]);
  const [cargandoChats, setCargandoChats] = useState(true);
  const [errorChats, setErrorChats] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [seleccionado, setSeleccionado] = useState<Chat | null>(null);
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  const [cargandoMensajes, setCargandoMensajes] = useState(false);
  const [errorMensajes, setErrorMensajes] = useState('');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [botPausado, setBotPausado] = useState(false);
  const [reactivando, setReactivando] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  // BOT
  const [config, setConfig] = useState<Config | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const [precios, setPrecios] = useState<PreciosResumen | null>(null);
  const [cargandoBot, setCargandoBot] = useState(false);
  const [errorBot, setErrorBot] = useState('');
  const [instrucciones, setInstrucciones] = useState('');
  const [margen, setMargen] = useState(150);
  const [botActivo, setBotActivo] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [subiendo, setSubiendo] = useState(false);
  const [resultadoUpload, setResultadoUpload] = useState<any>(null);
  const [conectandoWebhook, setConectandoWebhook] = useState(false);
  const [botCargado, setBotCargado] = useState(false);

  // ============================================================
  // Toast
  // ============================================================

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  // ============================================================
  // Chats
  // ============================================================

  const cargarChats = useCallback(async () => {
    setCargandoChats(true);
    setErrorChats('');
    try {
      const res = await fetch('/api/whatsapp/chats', { cache: 'no-store' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar los chats.');
      setChats(Array.isArray(json.chats) ? json.chats : []);
    } catch (e: any) {
      setErrorChats(e?.message || 'Error de red al cargar los chats.');
      setChats([]);
    } finally {
      setCargandoChats(false);
    }
  }, []);

  const cargarMensajes = useCallback(async (chat: Chat) => {
    setCargandoMensajes(true);
    setErrorMensajes('');
    try {
      const res = await fetch(`/api/whatsapp/messages?chatId=${encodeURIComponent(chat.chatId)}&telefono=${encodeURIComponent(chat.telefono)}`, {
        cache: 'no-store',
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'No se pudieron cargar los mensajes.');
      setMensajes(Array.isArray(json.mensajes) ? json.mensajes : []);
      setBotPausado(json?.bot_pausado === true);
    } catch (e: any) {
      setErrorMensajes(e?.message || 'Error de red al cargar los mensajes.');
      setMensajes([]);
      setBotPausado(false);
    } finally {
      setCargandoMensajes(false);
    }
  }, []);

  useEffect(() => {
    cargarChats();
  }, [cargarChats]);

  useEffect(() => {
    if (seleccionado) cargarMensajes(seleccionado);
  }, [seleccionado, cargarMensajes]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [mensajes, seleccionado]);

  const enviar = async () => {
    if (!seleccionado || !texto.trim() || enviando) return;
    setEnviando(true);
    try {
      const res = await fetch('/api/whatsapp/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          telefono: seleccionado.telefono,
          chatId: seleccionado.chatId,
          texto: texto.trim(),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json?.error || 'No se pudo enviar.');

      setTexto('');
      setBotPausado(true);
      setToast({ tipo: 'ok', texto: 'Mensaje enviado. El bot quedó pausado en este chat.' });
      await cargarMensajes(seleccionado);
      await cargarChats();
    } catch (e: any) {
      setToast({ tipo: 'err', texto: e?.message || 'Error al enviar.' });
    } finally {
      setEnviando(false);
    }
  };

  const cambiarPausaBot = async (pausar: boolean) => {
    if (!seleccionado || reactivando) return;
    setReactivando(true);
    try {
      const res = await fetch('/api/whatsapp/pausa', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ telefono: seleccionado.telefono, pausado: pausar }),
      });
      const json = await res.json();
      if (!res.ok || !json.ok) throw new Error(json?.error || (pausar ? 'No se pudo pausar el bot.' : 'No se pudo reactivar el bot.'));
      setBotPausado(pausar);
      setToast({ tipo: 'ok', texto: pausar ? 'Bot pausado en este chat.' : 'Bot reactivado en este chat.' });
      await cargarMensajes(seleccionado);
      await cargarChats();
    } catch (e: any) {
      setToast({ tipo: 'err', texto: e?.message || (pausar ? 'Error al pausar el bot.' : 'Error al reactivar el bot.') });
    } finally {
      setReactivando(false);
    }
  };

  const chatsFiltrados = chats.filter((c) => {
    if (!busqueda.trim()) return true;
    const q = busqueda.toLowerCase();
    return (
      (c.nombre || '').toLowerCase().includes(q) ||
      (c.telefono || '').includes(q) ||
      (c.ultimoMensaje || '').toLowerCase().includes(q)
    );
  });

  // ============================================================
  // BOT
  // ============================================================

  const recargarBot = useCallback(async () => {
    setCargandoBot(true);
    setErrorBot('');
    try {
      const [resConfig, resStatus, resPrecios] = await Promise.all([
        fetch('/api/whatsapp/config', { cache: 'no-store' }),
        fetch('/api/whatsapp/status', { cache: 'no-store' }),
        fetch('/api/whatsapp/prices', { cache: 'no-store' }),
      ]);

      const jsonConfig = await resConfig.json();
      const jsonStatus = await resStatus.json();
      const jsonPrecios = await resPrecios.json();

      if (!resConfig.ok) throw new Error(jsonConfig?.error || 'No se pudo cargar la configuración.');

      const cfg: Config = jsonConfig.config;
      setConfig(cfg);
      setInstrucciones(cfg?.instrucciones || '');
      setMargen(Number(cfg?.margen_reparacion) || 150);
      setBotActivo(Boolean(cfg?.bot_activo));
      setStatus(jsonStatus);
      setPrecios(resPrecios.ok ? jsonPrecios : null);
      setBotCargado(true);
    } catch (e: any) {
      setErrorBot(e?.message || 'Error al cargar el bot.');
    } finally {
      setCargandoBot(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'bot' && !botCargado) recargarBot();
  }, [tab, botCargado, recargarBot]);

  const guardar = async (cambios?: Partial<{ bot_activo: boolean; instrucciones: string; margen_reparacion: number }>) => {
    if (guardando) return;
    setGuardando(true);
    try {
      const body = {
        bot_activo: cambios?.bot_activo ?? botActivo,
        instrucciones: cambios?.instrucciones ?? instrucciones,
        margen_reparacion: cambios?.margen_reparacion ?? margen,
      };
      const res = await fetch('/api/whatsapp/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'No se pudo guardar.');

      setConfig(json.config);
      setInstrucciones(json.config?.instrucciones || '');
      setMargen(Number(json.config?.margen_reparacion) || 150);
      setBotActivo(Boolean(json.config?.bot_activo));
      setToast({ tipo: 'ok', texto: 'Configuración guardada.' });
      await recargarBot();
    } catch (e: any) {
      setToast({ tipo: 'err', texto: e?.message || 'No se pudo guardar.' });
    } finally {
      setGuardando(false);
    }
  };

  const alternarBot = async () => {
    const nuevo = !botActivo;
    setBotActivo(nuevo);
    await guardar({ bot_activo: nuevo });
  };

  const subirExcel = async (file: File | null | undefined) => {
    if (!file || subiendo) return;
    setSubiendo(true);
    setResultadoUpload(null);
    try {
      const fd = new FormData();
      fd.append('archivo', file);
      const res = await fetch('/api/whatsapp/prices/upload', { method: 'POST', body: fd });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'No se pudo subir la lista.');

      setResultadoUpload(json);
      setToast({ tipo: 'ok', texto: `Lista cargada: ${json.insertadas} ítems.` });
      await recargarBot();
    } catch (e: any) {
      setToast({ tipo: 'err', texto: e?.message || 'Error al subir la lista.' });
    } finally {
      setSubiendo(false);
    }
  };

  const conectarWebhook = async () => {
    if (conectandoWebhook) return;
    const ok = window.confirm(
      'Vas a apuntar el webhook de Evolution a este deployment.\n\n' +
        'Asegurate de que la app ya esté desplegada en producción. ¿Continuar?',
    );
    if (!ok) return;

    setConectandoWebhook(true);
    try {
      const res = await fetch('/api/whatsapp/setup-webhook', { method: 'POST' });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error || 'No se pudo configurar el webhook.');
      setToast({ tipo: 'ok', texto: 'Webhook conectado a este deployment.' });
      await recargarBot();
    } catch (e: any) {
      setToast({ tipo: 'err', texto: e?.message || 'Error al configurar el webhook.' });
    } finally {
      setConectandoWebhook(false);
    }
  };

  // ============================================================
  // Estilos
  // ============================================================

  const card: React.CSSProperties = {
    backgroundColor: theme.card,
    border: `1px solid ${theme.border}`,
    borderRadius: '16px',
    padding: '18px',
    boxShadow: darkMode ? '0 6px 18px rgba(0,0,0,0.25)' : '0 6px 18px rgba(0,0,0,0.05)',
  };

  const boton = (variante: 'primario' | 'secundario' | 'peligro' = 'primario'): React.CSSProperties => ({
    padding: '10px 16px',
    borderRadius: '10px',
    border: variante === 'secundario' ? `1px solid ${theme.border}` : 'none',
    backgroundColor:
      variante === 'primario' ? theme.accent : variante === 'peligro' ? theme.danger : theme.innerBox,
    color: variante === 'secundario' ? theme.text : '#ffffff',
    fontWeight: 700,
    fontSize: '0.85rem',
    cursor: 'pointer',
    opacity: guardando || enviando || subiendo ? 0.65 : 1,
  });

  const input: React.CSSProperties = {
    width: '100%',
    padding: '10px 12px',
    borderRadius: '10px',
    border: `1px solid ${theme.border}`,
    backgroundColor: theme.input,
    color: theme.text,
    fontSize: '0.88rem',
    outline: 'none',
    boxSizing: 'border-box',
    fontFamily: 'inherit',
  };

  const precioEjemplo = Math.round((10000 * (1 + margen / 100)) / 100) * 100;

  // ============================================================
  // Render
  // ============================================================

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            top: '20px',
            right: '20px',
            zIndex: 9999,
            padding: '12px 18px',
            borderRadius: '12px',
            color: '#fff',
            backgroundColor: toast.tipo === 'ok' ? theme.ok : theme.danger,
            boxShadow: '0 8px 20px rgba(0,0,0,0.25)',
            fontWeight: 600,
            fontSize: '0.9rem',
            maxWidth: '380px',
          }}
        >
          {toast.texto}
        </div>
      )}

      {/* Encabezado + pestañas */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: '1.3rem', fontWeight: 800, color: theme.text }}>WhatsApp</h2>
          <p style={{ margin: '4px 0 0', fontSize: '0.8rem', color: theme.subtext }}>
            Conversaciones y bot automático de CONFIX
          </p>
        </div>

        <div style={{ display: 'flex', background: theme.innerBox, borderRadius: '12px', padding: '4px', gap: '4px' }}>
          <button
            onClick={() => setTab('chats')}
            style={{
              padding: '9px 18px',
              borderRadius: '9px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '0.85rem',
              backgroundColor: tab === 'chats' ? theme.card : 'transparent',
              color: tab === 'chats' ? theme.text : theme.subtext,
              boxShadow: tab === 'chats' ? '0 2px 6px rgba(0,0,0,0.12)' : 'none',
            }}
          >
            💬 Chats
          </button>
          <button
            onClick={() => setTab('bot')}
            style={{
              padding: '9px 18px',
              borderRadius: '9px',
              border: 'none',
              cursor: 'pointer',
              fontWeight: 700,
              fontSize: '0.85rem',
              backgroundColor: tab === 'bot' ? theme.card : 'transparent',
              color: tab === 'bot' ? theme.text : theme.subtext,
              boxShadow: tab === 'bot' ? '0 2px 6px rgba(0,0,0,0.12)' : 'none',
            }}
          >
            🤖 BOT
          </button>
        </div>
      </div>

      {/* ==================== CHATS ==================== */}
      {tab === 'chats' && (
        <div className="confix-wa-layout" style={{ display: 'flex', gap: '16px', flexWrap: 'wrap', minHeight: '560px' }}>
          {/* Lista */}
          <div className={`confix-wa-lista${seleccionado ? ' oculto-movil' : ''}`} style={{ ...card, flex: '0 0 320px', maxWidth: '100%', display: 'flex', flexDirection: 'column', gap: '10px', minWidth: 0 }}>
            <div style={{ display: 'flex', gap: '8px' }}>
              <input
                placeholder="Buscar por nombre, número o texto..."
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                style={input}
              />
              <button
                onClick={cargarChats}
                disabled={cargandoChats}
                title="Actualizar"
                style={{ ...boton('secundario'), padding: '10px 12px', flex: '0 0 auto' }}
              >
                {cargandoChats ? '…' : '🔄'}
              </button>
            </div>

            {errorChats && (
              <div style={{ fontSize: '0.78rem', color: theme.danger, background: darkMode ? '#3f1f24' : '#fef2f2', padding: '8px 10px', borderRadius: '8px' }}>
                {errorChats}
              </div>
            )}

            <div style={{ overflowY: 'auto', flex: 1, display: 'flex', flexDirection: 'column', gap: '6px', maxHeight: '520px' }}>
              {cargandoChats && chats.length === 0 && (
                <div style={{ color: theme.subtext, fontSize: '0.85rem', padding: '10px' }}>Cargando chats…</div>
              )}
              {!cargandoChats && chatsFiltrados.length === 0 && (
                <div style={{ color: theme.subtext, fontSize: '0.85rem', padding: '10px' }}>Sin conversaciones.</div>
              )}

              {chatsFiltrados.map((c) => {
                const activo = seleccionado?.chatId === c.chatId;
                return (
                  <button
                    key={c.chatId}
                    onClick={() => setSeleccionado(c)}
                    style={{
                      textAlign: 'left',
                      padding: '10px 12px',
                      borderRadius: '10px',
                      border: `1px solid ${activo ? theme.accent : theme.border}`,
                      backgroundColor: activo ? (darkMode ? '#1e3a2f' : '#ecfdf5') : theme.innerBox,
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: '3px',
                      width: '100%',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
                      <span style={{ fontWeight: 700, fontSize: '0.85rem', color: theme.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {c.nombre || fmtTelefono(c.telefono)}
                      </span>
                      <span style={{ fontSize: '0.65rem', color: theme.subtext, flex: '0 0 auto' }}>{fmtFecha(c.fecha)}</span>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '0.74rem', color: theme.subtext }}>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{fmtTelefono(c.telefono)}</span>
                      {c.bot_pausado && (
                        <span style={{ fontSize: '0.6rem', fontWeight: 700, padding: '1px 6px', borderRadius: 999, backgroundColor: '#fef3c7', color: '#92400e', flex: '0 0 auto' }}>
                          ⏸ manual
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: '0.76rem', color: theme.subtext, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.ultimoMensaje || '(sin texto)'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Conversación */}
          <div className={`confix-wa-chat${!seleccionado ? ' oculto-movil' : ''}`} style={{ ...card, flex: '1 1 420px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {!seleccionado ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: theme.subtext, fontSize: '0.9rem' }}>
                Seleccioná una conversación de la lista.
              </div>
            ) : (
              <>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', borderBottom: `1px solid ${theme.border}`, paddingBottom: '10px' }}>
                  <button className="confix-wa-volver" onClick={() => setSeleccionado(null)} title="Volver a la lista" style={{ ...boton('secundario'), padding: '8px 10px' }}>←</button>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '0.95rem', color: theme.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {seleccionado.nombre || fmtTelefono(seleccionado.telefono)}
                    </div>
                    <div style={{ fontSize: '0.72rem', color: theme.subtext }}>{fmtTelefono(seleccionado.telefono)}</div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                    {botPausado ? (
                      <button
                        onClick={() => cambiarPausaBot(false)}
                        disabled={reactivando}
                        title="Reanudar el bot automático en este chat"
                        style={{ ...boton('primario'), padding: '7px 11px', fontSize: '0.72rem', backgroundColor: '#f59e0b', color: '#ffffff' }}
                      >
                        {reactivando ? 'Reactivando…' : '▶ Reactivar bot'}
                      </button>
                    ) : (
                      <button
                        onClick={() => cambiarPausaBot(true)}
                        disabled={reactivando}
                        title="El bot no responderá en este chat hasta que lo reactives"
                        style={{ ...boton('secundario'), padding: '7px 11px', fontSize: '0.72rem', border: '1px solid #fde68a', backgroundColor: darkMode ? 'rgba(245,158,11,0.12)' : '#fffbeb', color: darkMode ? '#fbbf24' : '#92400e' }}
                      >
                        {reactivando ? 'Pausando…' : '⏸ Pausar bot'}
                      </button>
                    )}
                    <button onClick={() => cargarMensajes(seleccionado)} disabled={cargandoMensajes} style={{ ...boton('secundario'), padding: '8px 12px' }}>
                      {cargandoMensajes ? '…' : '🔄'}
                    </button>
                  </div>
                </div>

                {botPausado && (
                  <div style={{ fontSize: '0.78rem', fontWeight: 600, color: '#92400e', backgroundColor: darkMode ? 'rgba(245,158,11,0.12)' : '#fffbeb', border: '1px solid #fde68a', padding: '8px 10px', borderRadius: '8px' }}>
                    ⏸ Bot pausado en este chat por respuesta manual. No responde automáticamente hasta que toques “Reactivar bot”.
                  </div>
                )}

                {errorMensajes && (
                  <div style={{ fontSize: '0.78rem', color: theme.danger, background: darkMode ? '#3f1f24' : '#fef2f2', padding: '8px 10px', borderRadius: '8px' }}>
                    {errorMensajes}
                  </div>
                )}

                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: '8px', padding: '4px', maxHeight: '430px', minHeight: '240px' }}>
                  {cargandoMensajes && mensajes.length === 0 && (
                    <div style={{ color: theme.subtext, fontSize: '0.85rem' }}>Cargando mensajes…</div>
                  )}
                  {!cargandoMensajes && mensajes.length === 0 && (
                    <div style={{ color: theme.subtext, fontSize: '0.85rem' }}>Sin mensajes en esta conversación.</div>
                  )}

                  {mensajes.map((m, i) => (
                    <div
                      key={`${m.id || 'msg'}-${i}`}
                      style={{
                        alignSelf: m.deMi ? 'flex-end' : 'flex-start',
                        maxWidth: '82%',
                        padding: '8px 12px',
                        borderRadius: '12px',
                        backgroundColor: m.deMi ? theme.accent : theme.innerBox,
                        color: m.deMi ? '#ffffff' : theme.text,
                        fontSize: '0.85rem',
                        lineHeight: 1.4,
                        whiteSpace: 'pre-wrap',
                        wordBreak: 'break-word',
                      }}
                    >
                      <div>{m.texto}</div>
                      <div style={{ fontSize: '0.6rem', opacity: 0.75, textAlign: 'right', marginTop: '3px' }}>
                        {fmtFecha(m.fecha)}
                      </div>
                    </div>
                  ))}
                  <div ref={chatEndRef} />
                </div>

                <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-end' }}>
                  <textarea
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        enviar();
                      }
                    }}
                    placeholder="Escribí un mensaje… (Enter para enviar)"
                    rows={2}
                    style={{ ...input, resize: 'none', flex: 1 }}
                  />
                  <button onClick={enviar} disabled={enviando || !texto.trim()} style={boton('primario')}>
                    {enviando ? 'Enviando…' : 'Enviar'}
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ==================== BOT ==================== */}
      {tab === 'bot' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '16px' }}>
          {errorBot && (
            <div style={{ fontSize: '0.85rem', color: theme.danger, background: darkMode ? '#3f1f24' : '#fef2f2', padding: '12px 14px', borderRadius: '10px' }}>
              {errorBot}
            </div>
          )}

          {/* Estado */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Estado del bot</div>
                <div style={{ fontSize: '0.78rem', color: theme.subtext }}>
                  El bot responde automáticamente todos los chats entrantes cuando está activo.
                </div>
              </div>
              <button onClick={recargarBot} disabled={cargandoBot} style={boton('secundario')}>
                {cargandoBot ? 'Actualizando…' : '🔄 Actualizar'}
              </button>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: '10px' }}>
              {[
                {
                  label: 'Evolution',
                  ok: Boolean(status?.entorno?.evolution),
                  detalle: status?.evolution ? `Instancia ${status.evolution.state}` : status?.evolutionError || 'Sin configurar',
                },
                {
                  label: 'Gemini',
                  ok: Boolean(status?.entorno?.gemini),
                  detalle: status?.entorno?.modelo || 'Sin configurar',
                },
                {
                  label: 'Bot',
                  ok: botActivo,
                  detalle: botActivo ? 'Activo' : 'Desactivado',
                },
                {
                  label: 'Webhook',
                  ok: Boolean(status?.webhook?.enabled),
                  detalle: status?.webhook?.url ? status.webhook.url.replace(/^https?:\/\//, '') : status?.webhookError || 'No configurado',
                },
              ].map((s) => (
                <div key={s.label} style={{ background: theme.innerBox, borderRadius: '12px', padding: '12px', border: `1px solid ${theme.border}` }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{ width: '9px', height: '9px', borderRadius: '50%', backgroundColor: s.ok ? theme.ok : theme.danger, display: 'inline-block' }} />
                    <span style={{ fontWeight: 700, fontSize: '0.82rem', color: theme.text }}>{s.label}</span>
                  </div>
                  <div style={{ fontSize: '0.72rem', color: theme.subtext, marginTop: '6px', wordBreak: 'break-word' }}>{s.detalle}</div>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', background: theme.innerBox, borderRadius: '12px', padding: '14px', border: `1px solid ${theme.border}`, flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: '0.9rem', color: theme.text }}>
                  Bot automático {botActivo ? 'ACTIVADO' : 'DESACTIVADO'}
                </div>
                <div style={{ fontSize: '0.76rem', color: theme.subtext }}>
                  {botActivo
                    ? 'Responderá a todos los mensajes entrantes con Gemini.'
                    : 'Los mensajes entrantes no se responden automáticamente.'}
                </div>
              </div>
              <button
                onClick={alternarBot}
                disabled={guardando || !config}
                style={{
                  ...boton(botActivo ? 'peligro' : 'primario'),
                  minWidth: '140px',
                }}
              >
                {guardando ? 'Guardando…' : botActivo ? 'Desactivar bot' : 'Activar bot'}
              </button>
            </div>
          </div>

          {/* Configuración */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Instrucciones del negocio</div>
              <div style={{ fontSize: '0.78rem', color: theme.subtext }}>
                Se agregan al prompt base de CONFIX. Podés indicar horarios, dirección, promociones o cualquier detalle.
              </div>
            </div>

            <textarea
              value={instrucciones}
              onChange={(e) => setInstrucciones(e.target.value)}
              rows={7}
              placeholder="Ej: Estamos en Catamarca 42, Mendoza. Lunes a viernes de 9 a 18 hs. Los cambios de pantalla salen en el día…"
              style={{ ...input, resize: 'vertical', lineHeight: 1.5 }}
            />

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: '10px', alignItems: 'center', flexWrap: 'wrap' }}>
              <button onClick={() => setInstrucciones('')} style={boton('secundario')}>
                Limpiar instrucciones
              </button>
              <div style={{ fontSize: '0.72rem', color: theme.subtext }}>
                {instrucciones.length.toLocaleString('es-AR')} / 20.000 caracteres
              </div>
            </div>
          </div>

          {/* Margen */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Margen de reparación</div>
              <div style={{ fontSize: '0.78rem', color: theme.subtext }}>
                El precio final se calcula como costo + margen. El costo y el margen nunca se muestran al cliente.
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                <input
                  type="number"
                  min={0}
                  max={1000}
                  value={margen}
                  onChange={(e) => setMargen(Number(e.target.value))}
                  style={{ ...input, width: '110px' }}
                />
                <span style={{ fontWeight: 700, color: theme.text }}>%</span>
              </div>
              <div style={{ background: theme.innerBox, border: `1px solid ${theme.border}`, borderRadius: '10px', padding: '10px 14px', fontSize: '0.82rem', color: theme.text }}>
                Costo $10.000 → <strong>precio final {fmtMoneda(precioEjemplo)}</strong>
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
            <button onClick={() => guardar()} disabled={guardando || !config} style={{ ...boton('primario'), minWidth: '180px' }}>
              {guardando ? 'Guardando…' : '💾 Guardar configuración'}
            </button>
          </div>

          {/* Lista de precios */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '14px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px', flexWrap: 'wrap' }}>
              <div>
                <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Lista de precios (Excel)</div>
                <div style={{ fontSize: '0.78rem', color: theme.subtext }}>
                  Columnas: repuesto, marca, modelo, categoria, precio_costo y precio_final (opcional). Al subir una lista nueva, la anterior queda inactiva.
                </div>
              </div>
              <a
                href="/api/whatsapp/prices/template"
                style={{
                  padding: '10px 14px',
                  borderRadius: '10px',
                  border: `1px solid ${theme.border}`,
                  backgroundColor: theme.innerBox,
                  color: theme.text,
                  fontWeight: 700,
                  fontSize: '0.82rem',
                  textDecoration: 'none',
                }}
              >
                ⬇️ Descargar plantilla
              </a>
            </div>

            <div style={{ display: 'flex', gap: '12px', alignItems: 'center', flexWrap: 'wrap' }}>
              <label
                style={{
                  ...boton('primario'),
                  display: 'inline-block',
                  cursor: subiendo ? 'wait' : 'pointer',
                  opacity: subiendo ? 0.65 : 1,
                }}
              >
                {subiendo ? 'Subiendo…' : '📤 Subir lista Excel'}
                <input
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.currentTarget.value = '';
                    subirExcel(f);
                  }}
                  disabled={subiendo}
                  style={{ display: 'none' }}
                />
              </label>

              <div style={{ fontSize: '0.82rem', color: theme.text }}>
                <strong>{precios?.activos ?? 0}</strong> repuestos activos
                {precios?.archivo ? <span style={{ color: theme.subtext }}> · {precios.archivo}</span> : null}
              </div>
            </div>

            {resultadoUpload && (
              <div style={{ background: darkMode ? '#14342a' : '#ecfdf5', border: `1px solid ${theme.accent}`, borderRadius: '10px', padding: '12px', fontSize: '0.8rem', color: theme.text }}>
                Lista <strong>{resultadoUpload.archivo}</strong>: {resultadoUpload.insertadas} ítems cargados, {resultadoUpload.omitidas} omitidos.
                {resultadoUpload.calculadas ? ` ${resultadoUpload.calculadas} precios calculados con margen ${resultadoUpload.margen}%.` : ''}
              </div>
            )}

            <div style={{ overflowX: 'auto', border: `1px solid ${theme.border}`, borderRadius: '12px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.8rem' }}>
                <thead>
                  <tr style={{ textAlign: 'left', color: theme.subtext, borderBottom: `1px solid ${theme.border}` }}>
                    <th style={{ padding: '10px' }}>Repuesto</th>
                    <th style={{ padding: '10px' }}>Marca</th>
                    <th style={{ padding: '10px' }}>Modelo</th>
                    <th style={{ padding: '10px' }}>Categoría</th>
                    <th style={{ padding: '10px', textAlign: 'right' }}>Costo</th>
                    <th style={{ padding: '10px', textAlign: 'right' }}>Precio final</th>
                  </tr>
                </thead>
                <tbody>
                  {(!precios || precios.items.length === 0) && (
                    <tr>
                      <td colSpan={6} style={{ padding: '16px', color: theme.subtext }}>
                        No hay repuestos activos. Subí un Excel para empezar.
                      </td>
                    </tr>
                  )}
                  {precios?.items.map((p) => (
                    <tr key={p.id} style={{ borderBottom: `1px solid ${theme.border}` }}>
                      <td style={{ padding: '9px 10px', color: theme.text, fontWeight: 600 }}>{p.repuesto}</td>
                      <td style={{ padding: '9px 10px', color: theme.subtext }}>{p.marca || '—'}</td>
                      <td style={{ padding: '9px 10px', color: theme.subtext }}>{p.modelo || '—'}</td>
                      <td style={{ padding: '9px 10px', color: theme.subtext }}>{p.categoria || '—'}</td>
                      <td style={{ padding: '9px 10px', color: theme.subtext, textAlign: 'right' }}>{fmtMoneda(p.precio_costo)}</td>
                      <td style={{ padding: '9px 10px', color: theme.text, fontWeight: 700, textAlign: 'right' }}>{fmtMoneda(p.precio_final)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {precios && precios.items.length >= 300 && (
              <div style={{ fontSize: '0.72rem', color: theme.subtext }}>Mostrando los primeros 300 ítems.</div>
            )}
          </div>

          {/* Webhook */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div>
              <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Conexión con Evolution</div>
              <div style={{ fontSize: '0.78rem', color: theme.subtext }}>
                Apunta el webhook de la instancia {status?.entorno?.instancia || 'CONFIX'} a este deployment para que el bot reciba los mensajes.
              </div>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', fontSize: '0.8rem', color: theme.text }}>
              <div>
                <span style={{ color: theme.subtext }}>Webhook actual: </span>
                {status?.webhook?.url || status?.webhookError || 'No configurado'}
              </div>
              <div>
                <span style={{ color: theme.subtext }}>URL esperada: </span>
                /api/whatsapp/webhook
              </div>
              <div>
                <span style={{ color: theme.subtext }}>Token de seguridad: </span>
                {status?.entorno?.token_webhook ? 'configurado' : 'sin configurar'}
              </div>
            </div>

            <div style={{ display: 'flex', gap: '10px', flexWrap: 'wrap' }}>
              <button onClick={conectarWebhook} disabled={conectandoWebhook} style={boton('primario')}>
                {conectandoWebhook ? 'Conectando…' : '🔗 Conectar webhook a este deployment'}
              </button>
            </div>

            <div style={{ fontSize: '0.72rem', color: theme.warning }}>
              Hacelo recién después de desplegar la app en producción. Si lo conectás antes, los mensajes entrantes pueden perderse.
            </div>
          </div>

          {/* Diagnóstico */}
          <div style={{ ...card, display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ fontWeight: 800, fontSize: '1rem', color: theme.text }}>Diagnóstico</div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '8px', fontSize: '0.8rem', color: theme.text }}>
              <div>Conversaciones guardadas: <strong>{status?.conversaciones ?? '—'}</strong></div>
              <div>Mensajes registrados: <strong>{status?.mensajes ?? '—'}</strong></div>
              <div>Repuestos activos: <strong>{status?.precios?.activos ?? precios?.activos ?? '—'}</strong></div>
              <div>Instancia: <strong>{status?.entorno?.instancia || '—'}</strong></div>
            </div>
            {status?.ultimoMensaje && (
              <div style={{ fontSize: '0.76rem', color: theme.subtext, background: theme.innerBox, borderRadius: '8px', padding: '10px' }}>
                Último mensaje: {status.ultimoMensaje.direccion} · {fmtTelefono(status.ultimoMensaje.telefono)} ·{' '}
                {fmtFecha(status.ultimoMensaje.created_at)}
                <div style={{ color: theme.text, marginTop: '3px' }}>{status.ultimoMensaje.texto}</div>
              </div>
            )}
            {status?.configError && (
              <div style={{ fontSize: '0.76rem', color: theme.danger }}>{status.configError}</div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
