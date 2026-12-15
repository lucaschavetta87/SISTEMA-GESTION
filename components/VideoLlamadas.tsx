"use client";

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../app/supabase';
import type { Sesion } from '../app/lib/auth';

// ============================================================================
//  Videollamadas (administrador + hasta 2 usuarios)
//  - El admin invita a 1 o 2 usuarios que estén en línea.
//  - Los empleados se conectan solos (cámara y micrófono se abren al recibir).
//  - El admin puede finalizar la llamada para todos y silenciar participantes.
//  - Malla WebRTC: una conexión por par, con TURN de Cloudflare de respaldo.
// ============================================================================

type UsuarioOnline = { id: number; usuario: string; nombre: string; rol: string };

type Remoto = {
  id: number;
  usuario: string;
  nombre: string;
  stream: MediaStream | null;
  muteado: boolean;
};

type Llamada = {
  callId: string;
  rol: 'admin' | 'empleado';
  fase: 'esperando' | 'conectando' | 'en_curso';
  inicio: number | null;
};

const COLOR = {
  panel: '#0f172a',
  card: '#1e293b',
  borde: '#334155',
  texto: '#f8fafc',
  suave: '#94a3b8',
  acento: '#6366f1',
  ok: '#10b981',
  peligro: '#ef4444',
};

const botonBase: React.CSSProperties = {
  border: 'none',
  borderRadius: '10px',
  cursor: 'pointer',
  fontWeight: 700,
  padding: '10px 14px',
};

export default function VideoLlamadas({ sesion }: { sesion: Sesion | null }) {
  const [conectado, setConectado] = useState(false);
  const [usuariosOnline, setUsuariosOnline] = useState<UsuarioOnline[]>([]);
  const [llamada, setLlamada] = useState<Llamada | null>(null);
  const [remotos, setRemotos] = useState<Remoto[]>([]);
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [seleccionados, setSeleccionados] = useState<number[]>([]);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [segundos, setSegundos] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);
  const [mediosEstado, setMediosEstado] = useState<'inactivo' | 'pendiente' | 'activo' | 'error'>('inactivo');
  const [mediosError, setMediosError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcsRef = useRef<Map<number, RTCPeerConnection>>(new Map());
  const pendientesRef = useRef<Map<number, any[]>>(new Map());
  const localStreamRef = useRef<MediaStream | null>(null);
  const videoLocalRef = useRef<HTMLVideoElement | null>(null);
  const llamadaRef = useRef<Llamada | null>(null);
  const invitadosRef = useRef<UsuarioOnline[]>([]);
  const handlerRef = useRef<(msg: any) => void>(() => {});
  const ringTimerRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const avisoTimerRef = useRef<any>(null);
  const unidoRef = useRef(false);

  llamadaRef.current = llamada;

  // ------------------------------------------------------------------ helpers
  const mostrarAviso = (texto: string) => {
    setAviso(texto);
    clearTimeout(avisoTimerRef.current);
    avisoTimerRef.current = setTimeout(() => setAviso(null), 5000);
  };

  const enviar = (msg: any) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };

  const pararTimbrado = () => {
    if (ringTimerRef.current) clearInterval(ringTimerRef.current);
    ringTimerRef.current = null;
  };

  const iniciarTimbrado = () => {
    pararTimbrado();
    try {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new Ctx();
      const ctx = audioCtxRef.current;
      const beep = () => {
        try {
          if (ctx.state === 'suspended') ctx.resume().catch(() => {});
          const osc = ctx.createOscillator();
          const gain = ctx.createGain();
          osc.frequency.value = 880;
          gain.gain.setValueAtTime(0.0001, ctx.currentTime);
          gain.gain.exponentialRampToValueAtTime(0.12, ctx.currentTime + 0.02);
          gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.55);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start();
          osc.stop(ctx.currentTime + 0.6);
        } catch {
          /* audio bloqueado */
        }
      };
      beep();
      ringTimerRef.current = setInterval(beep, 1600);
    } catch {
      /* sin audio */
    }
  };

  // ------------------------------------------------------ registro en la base
  const registrarLlamada = async (callId: string, invitados: UsuarioOnline[]) => {
    if (!sesion || sesion.rol !== 'admin') return;
    try {
      await supabase.from('confix_videollamadas').insert([
        {
          sala: callId,
          iniciador_id: sesion.id,
          iniciador_nombre: sesion.nombre || sesion.usuario,
          destinatario_id: invitados[0]?.id ?? 0,
          destinatario_nombre: invitados.map((u) => u.nombre || u.usuario).join(', '),
          estado: 'ringing',
          detalle: JSON.stringify(invitados.map((u) => ({ id: u.id, nombre: u.nombre || u.usuario }))),
        },
      ]);
    } catch {
      /* el historial no debe romper la llamada */
    }
  };

  const actualizarLlamada = async (callId: string, cambios: Record<string, any>) => {
    if (!sesion || sesion.rol !== 'admin') return;
    try {
      await supabase.from('confix_videollamadas').update(cambios).eq('sala', callId);
    } catch {
      /* idem */
    }
  };

  const finalizarRegistro = (callId: string, estado: string, inicio: number | null) => {
    const duracion = inicio ? Math.max(0, Math.round((Date.now() - inicio) / 1000)) : null;
    actualizarLlamada(callId, {
      estado,
      finalizado_en: new Date().toISOString(),
      finalizado_por: sesion?.usuario ?? null,
      duracion_seg: duracion,
    });
  };

  // ------------------------------------------------------------- limpieza
  const limpiarLlamada = () => {
    pararTimbrado();
    for (const pc of pcsRef.current.values()) {
      try {
        pc.close();
      } catch {}
    }
    pcsRef.current.clear();
    pendientesRef.current.clear();
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    if (videoLocalRef.current) videoLocalRef.current.srcObject = null;
    setRemotos([]);
    setLlamada(null);
    setSegundos(0);
    setMicOn(true);
    setCamOn(true);
    setMediosEstado('inactivo');
    setMediosError(null);
    unidoRef.current = false;
  };

  // ------------------------------------------------------------- medios
  const obtenerMedios = async (): Promise<MediaStream | null> => {
    try {
      return await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch {
        return null;
      }
    }
  };

  const buscarUsuario = (id: number): UsuarioOnline => {
    const enRemotos = remotos.find((r) => r.id === id);
    if (enRemotos) return { id, usuario: enRemotos.usuario, nombre: enRemotos.nombre, rol: 'usuario' };
    const enOnline = usuariosOnline.find((u) => u.id === id);
    if (enOnline) return enOnline;
    return { id, usuario: `usuario-${id}`, nombre: `Usuario ${id}`, rol: 'usuario' };
  };

  // ------------------------------------------------------------- WebRTC
  const agregarTracks = (pc: RTCPeerConnection) => {
    const stream = localStreamRef.current;
    if (!stream) return;
    if (pc.getSenders().length > 0) return;
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  };

  const flushIce = async (peerId: number) => {
    const pc = pcsRef.current.get(peerId);
    if (!pc || !pc.remoteDescription) return;
    const cola = pendientesRef.current.get(peerId) ?? [];
    pendientesRef.current.delete(peerId);
    for (const msg of cola) {
      if (msg.type !== 'ice') continue;
      try {
        await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
      } catch {
        /* candidato inválido */
      }
    }
  };

  const crearPC = async (callId: string, peer: UsuarioOnline): Promise<RTCPeerConnection | null> => {
    const existente = pcsRef.current.get(peer.id);
    if (existente) return existente;
    try {
      let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];
      try {
        const res = await fetch('/api/videollamadas/turn');
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.iceServers)) iceServers = data.iceServers;
        }
      } catch {
        /* seguimos con STUN */
      }

      const pc = new RTCPeerConnection({ iceServers });
      pcsRef.current.set(peer.id, pc);

      pc.onicecandidate = (e) => {
        if (e.candidate) enviar({ type: 'ice', callId, to: peer.id, candidate: e.candidate });
      };
      pc.ontrack = (e) => {
        const stream = e.streams[0] ?? new MediaStream([e.track]);
        setRemotos((prev) => prev.map((r) => (r.id === peer.id ? { ...r, stream } : r)));
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          pararTimbrado();
          setLlamada((prev) => (prev ? { ...prev, fase: 'en_curso', inicio: prev.inicio ?? Date.now() } : prev));
          const actual = llamadaRef.current;
          if (actual?.rol === 'admin') {
            actualizarLlamada(actual.callId, { estado: 'en_curso', contestado_en: new Date().toISOString() });
          }
        }
      };
      return pc;
    } catch {
      mostrarAviso('No se pudo iniciar la conexión de la llamada.');
      return null;
    }
  };

  const ofrecerA = async (callId: string, peer: UsuarioOnline) => {
    const pc = await crearPC(callId, peer);
    if (!pc) return;
    agregarTracks(pc);
    if (pc.signalingState !== 'stable') return;
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    enviar({ type: 'offer', callId, to: peer.id, sdp: pc.localDescription });
  };

  const manejarOffer = async (msg: any) => {
    const peer = buscarUsuario(Number(msg.from));
    const pc = await crearPC(msg.callId, peer);
    if (!pc) return;
    agregarTracks(pc);
    await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    enviar({ type: 'answer', callId: msg.callId, to: peer.id, sdp: pc.localDescription });
    await flushIce(peer.id);
  };

  const manejarAnswer = async (msg: any) => {
    const peerId = Number(msg.from);
    const pc = pcsRef.current.get(peerId);
    if (!pc || pc.signalingState !== 'have-local-offer') return;
    await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
    await flushIce(peerId);
  };

  const manejarIce = async (msg: any) => {
    const peerId = Number(msg.from);
    const pc = pcsRef.current.get(peerId);
    if (!pc || !pc.remoteDescription) {
      const cola = pendientesRef.current.get(peerId) ?? [];
      cola.push(msg);
      pendientesRef.current.set(peerId, cola);
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
    } catch {
      /* candidato inválido */
    }
  };

  const agregarRemoto = (user: UsuarioOnline) => {
    setRemotos((prev) =>
      prev.some((r) => r.id === user.id)
        ? prev
        : [...prev, { id: user.id, usuario: user.usuario, nombre: user.nombre || user.usuario, stream: null, muteado: false }]
    );
  };

  const quitarRemoto = (id: number) => {
    const pc = pcsRef.current.get(id);
    try {
      pc?.close();
    } catch {}
    pcsRef.current.delete(id);
    pendientesRef.current.delete(id);
    setRemotos((prev) => prev.filter((r) => r.id !== id));
  };

  // ------------------------------------------------------------- acciones UI
  const iniciarLlamada = async () => {
    if (!sesion || llamadaRef.current) return;
    const invitados = usuariosOnline.filter((u) => seleccionados.includes(u.id)).slice(0, 2);
    if (!invitados.length) return;

    const callId = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
    const call: Llamada = { callId, rol: 'admin', fase: 'esperando', inicio: null };
    setLlamada(call);
    llamadaRef.current = call;
    invitadosRef.current = invitados;
    setPanelAbierto(false);
    setSeleccionados([]);

    const stream = await obtenerMedios();
    if (!stream) {
      mostrarAviso('No hay cámara ni micrófono disponibles.');
      limpiarLlamada();
      return;
    }
    localStreamRef.current = stream;
    enviar({ type: 'call', callId, to: invitados.map((u) => u.id) });
    registrarLlamada(callId, invitados);
    iniciarTimbrado();
  };

  const activarMediosYUnirse = async (callId: string) => {
    if (unidoRef.current) return;
    setMediosEstado('pendiente');
    setMediosError(null);

    let stream: MediaStream | null = null;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
        video: { width: { ideal: 1280 }, height: { ideal: 720 } },
      });
    } catch {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      } catch (e: any) {
        const nombre = e?.name || '';
        const mensaje =
          nombre === 'NotAllowedError' || nombre === 'SecurityError'
            ? 'El navegador bloqueó la cámara y el micrófono. Habilitalos en los permisos del sitio y volvé a intentar.'
            : nombre === 'NotFoundError' || nombre === 'OverconstrainedError'
              ? 'No se encontró cámara ni micrófono en este dispositivo.'
              : `No se pudo abrir la cámara/micrófono${e?.message ? ': ' + e.message : '.'}`;
        setMediosEstado('error');
        setMediosError(mensaje);
        mostrarAviso(mensaje);
        return;
      }
    }

    if (!stream) return;
    localStreamRef.current = stream;
    setMediosEstado('activo');
    unidoRef.current = true;
    enviar({ type: 'join', callId });
  };

  const ingresarComoEmpleado = (msg: any) => {
    if (llamadaRef.current) {
      enviar({ type: 'hangup', callId: msg.callId, motivo: 'ocupado' });
      return;
    }
    const call: Llamada = { callId: msg.callId, rol: 'empleado', fase: 'conectando', inicio: null };
    setLlamada(call);
    llamadaRef.current = call;
    setPanelAbierto(false);
    unidoRef.current = false;
    activarMediosYUnirse(msg.callId);
  };

  const colgar = () => {
    const call = llamadaRef.current;
    if (call) {
      enviar({ type: 'hangup', callId: call.callId, motivo: 'colgada' });
      if (call.rol === 'admin') finalizarRegistro(call.callId, 'finalizada', call.inicio);
    }
    limpiarLlamada();
  };

  const alternarMic = () => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setMicOn(track.enabled);
  };

  const alternarCam = () => {
    const track = localStreamRef.current?.getVideoTracks()[0];
    if (!track) return;
    track.enabled = !track.enabled;
    setCamOn(track.enabled);
  };

  const silenciarRemoto = (remoto: Remoto) => {
    const callId = llamadaRef.current?.callId;
    if (!callId) return;
    const accion = remoto.muteado ? 'unmute' : 'mute';
    enviar({ type: 'control', callId, to: remoto.id, accion });
    setRemotos((prev) => prev.map((r) => (r.id === remoto.id ? { ...r, muteado: !remoto.muteado } : r)));
  };

  // ------------------------------------------------------------- mensajes WS
  const manejarMensaje = (msg: any) => {
    switch (msg.type) {
      case 'presence':
        setUsuariosOnline(Array.isArray(msg.users) ? msg.users : []);
        break;

      case 'incoming':
        ingresarComoEmpleado(msg);
        break;

      case 'call-status': {
        const faltantes = [...(msg.offline || []), ...(msg.ocupados || [])]
          .map((id: number) => invitadosRef.current.find((u) => u.id === id)?.nombre || `Usuario ${id}`)
          .filter(Boolean);
        if (faltantes.length) {
          mostrarAviso(`No se pudo invitar a: ${faltantes.join(', ')} (no disponible).`);
        }
        break;
      }

      case 'room-state': {
        for (const p of msg.participantes || []) {
          agregarRemoto(p);
          if ((sesion?.id ?? 0) < p.id) ofrecerA(msg.callId, p);
        }
        break;
      }

      case 'peer-joined':
        agregarRemoto(msg.user);
        if ((sesion?.id ?? 0) < msg.user.id) ofrecerA(msg.callId, msg.user);
        pararTimbrado();
        break;

      case 'peer-left':
        quitarRemoto(Number(msg.userId));
        break;

      case 'offer':
        manejarOffer(msg);
        break;

      case 'answer':
        manejarAnswer(msg);
        break;

      case 'ice':
        manejarIce(msg);
        break;

      case 'control': {
        const track = localStreamRef.current?.getAudioTracks()[0];
        if (track) {
          track.enabled = msg.accion === 'unmute';
          setMicOn(track.enabled);
        }
        mostrarAviso(msg.accion === 'mute' ? 'El administrador silenció tu micrófono.' : 'El administrador habilitó tu micrófono.');
        break;
      }

      case 'hangup': {
        const actual = llamadaRef.current;
        if (actual && actual.callId === msg.callId) {
          const texto =
            msg.motivo === 'desconexion'
              ? 'Se perdió la conexión con la llamada.'
              : msg.motivo === 'admin'
                ? 'El administrador finalizó la llamada.'
                : 'La llamada terminó.';
          mostrarAviso(texto);
          if (actual.rol === 'admin') finalizarRegistro(actual.callId, 'finalizada', actual.inicio);
          limpiarLlamada();
        }
        break;
      }

      case 'error': {
        if (msg.error === 'sala_invalida') {
          mostrarAviso('La llamada ya no está disponible.');
          limpiarLlamada();
        } else if (msg.error === 'solo_admin_inicia') {
          mostrarAviso('Solo un administrador puede iniciar llamadas.');
        } else if (msg.error === 'token_invalido') {
          mostrarAviso('La sesión de llamadas expiró. Recargá la página.');
        }
        break;
      }

      case 'busy': {
        mostrarAviso('Ya estás en otra llamada.');
        limpiarLlamada();
        break;
      }
    }
  };
  handlerRef.current = manejarMensaje;

  // ------------------------------------------------------------- conexión WS
  useEffect(() => {
    if (!sesion) return;
    let cancelado = false;
    let reintento: any = null;
    let ws: WebSocket | null = null;

    const conectar = async () => {
      try {
        const res = await fetch('/api/videollamadas/token', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: sesion.id, usuario: sesion.usuario }),
        });
        if (!res.ok) throw new Error('token');
        const { token } = await res.json();
        if (cancelado) return;

        const url = process.env.NEXT_PUBLIC_SIGNALING_URL || 'ws://localhost:4001';
        ws = new WebSocket(url);
        wsRef.current = ws;

        ws.onopen = () => {
          setConectado(true);
          ws?.send(JSON.stringify({ type: 'hello', token }));
        };
        ws.onmessage = (ev) => {
          try {
            handlerRef.current(JSON.parse(ev.data));
          } catch {
            /* mensaje inválido */
          }
        };
        ws.onclose = (ev) => {
          setConectado(false);
          wsRef.current = null;
          // 4000 = reemplazado por otra pestaña; 4001 = token inválido: no reintentar.
          if (!cancelado && ev.code !== 4000 && ev.code !== 4001) {
            reintento = setTimeout(conectar, 4000);
          }
        };
        ws.onerror = () => {};
      } catch {
        if (!cancelado) reintento = setTimeout(conectar, 5000);
      }
    };

    conectar();

    return () => {
      cancelado = true;
      clearTimeout(reintento);
      try {
        ws?.close();
      } catch {}
      wsRef.current = null;
      setConectado(false);
    };
  }, [sesion?.id]);

  // ------------------------------------------------------------- reloj
  useEffect(() => {
    if (!llamada?.inicio) return;
    const t = setInterval(() => {
      setSegundos(Math.max(0, Math.round((Date.now() - (llamada.inicio as number)) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [llamada?.inicio]);

  // ------------------------------------------------------------- video local
  useEffect(() => {
    if (videoLocalRef.current && localStreamRef.current && videoLocalRef.current.srcObject !== localStreamRef.current) {
      videoLocalRef.current.srcObject = localStreamRef.current;
    }
  });

  // ------------------------------------------------------------- cierre
  useEffect(() => {
    const alSalir = () => {
      const call = llamadaRef.current;
      if (call) enviar({ type: 'hangup', callId: call.callId, motivo: 'desconexion' });
    };
    window.addEventListener('beforeunload', alSalir);
    return () => window.removeEventListener('beforeunload', alSalir);
  }, []);

  if (!sesion) return null;

  const esAdmin = sesion.rol === 'admin';
  const otrosOnline = usuariosOnline.filter((u) => u.id !== sesion.id);
  const enLlamada = Boolean(llamada);
  const mmss = `${String(Math.floor(segundos / 60)).padStart(2, '0')}:${String(segundos % 60).padStart(2, '0')}`;

  return (
    <>
      {/* Aviso flotante */}
      {aviso && (
        <div
          style={{
            position: 'fixed',
            top: 20,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 10050,
            backgroundColor: '#1e293b',
            color: '#f8fafc',
            border: '1px solid #334155',
            padding: '12px 18px',
            borderRadius: 12,
            fontWeight: 600,
            boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
            maxWidth: 'calc(100vw - 32px)',
            textAlign: 'center',
          }}
        >
          {aviso}
        </div>
      )}

      {/* Botón flotante */}
      {!enLlamada && (
        <button
          onClick={() => setPanelAbierto((v) => !v)}
          title={esAdmin ? 'Videollamadas' : 'Estado de videollamadas'}
          className="confix-video-btn"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 10040,
            width: 52,
            height: 52,
            borderRadius: '50%',
            border: `2px solid ${conectado ? COLOR.ok : COLOR.peligro}`,
            backgroundColor: COLOR.panel,
            color: '#fff',
            fontSize: 20,
            cursor: 'pointer',
            boxShadow: '0 8px 24px rgba(0,0,0,0.35)',
          }}
        >
          🎥
        </button>
      )}

      {/* Panel */}
      {panelAbierto && !enLlamada && (
        <div
          className="confix-video-panel"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 84,
            zIndex: 10040,
            width: 'min(340px, calc(100vw - 40px))',
            backgroundColor: COLOR.panel,
            color: COLOR.texto,
            borderRadius: 16,
            border: `1px solid ${COLOR.borde}`,
            boxShadow: '0 20px 50px rgba(0,0,0,0.45)',
            padding: 16,
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ fontSize: '0.95rem' }}>🎥 Videollamadas</strong>
            <span style={{ fontSize: '0.7rem', color: conectado ? COLOR.ok : COLOR.peligro, fontWeight: 700 }}>
              {conectado ? '● en línea' : '● desconectado'}
            </span>
          </div>

          {esAdmin ? (
            <>
              <div style={{ fontSize: '0.72rem', color: COLOR.suave, fontWeight: 700, textTransform: 'uppercase', margin: '10px 0 8px' }}>
                Usuarios en línea ({otrosOnline.length}) · elegí hasta 2
              </div>
              {otrosOnline.length === 0 && (
                <div style={{ color: COLOR.suave, fontSize: '0.85rem', padding: '8px 0' }}>
                  No hay otros usuarios conectados.
                </div>
              )}
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                {otrosOnline.map((u) => {
                  const marcado = seleccionados.includes(u.id);
                  const lleno = seleccionados.length >= 2 && !marcado;
                  return (
                    <label
                      key={u.id}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        padding: '8px 0',
                        borderBottom: `1px solid ${COLOR.borde}`,
                        cursor: lleno ? 'not-allowed' : 'pointer',
                        opacity: lleno ? 0.45 : 1,
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={marcado}
                        disabled={lleno}
                        onChange={() =>
                          setSeleccionados((prev) =>
                            marcado ? prev.filter((x) => x !== u.id) : [...prev, u.id].slice(0, 2)
                          )
                        }
                      />
                      <div>
                        <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{u.nombre || u.usuario}</div>
                        <div style={{ fontSize: '0.7rem', color: COLOR.suave }}>
                          @{u.usuario} · {u.rol}
                        </div>
                      </div>
                    </label>
                  );
                })}
              </div>
              <button
                onClick={iniciarLlamada}
                disabled={seleccionados.length === 0}
                style={{
                  ...botonBase,
                  marginTop: 12,
                  width: '100%',
                  backgroundColor: seleccionados.length ? COLOR.acento : '#475569',
                  color: '#fff',
                  cursor: seleccionados.length ? 'pointer' : 'not-allowed',
                }}
              >
                📞 Llamar ({seleccionados.length})
              </button>
            </>
          ) : (
            <div style={{ fontSize: '0.85rem', color: COLOR.suave, lineHeight: 1.5 }}>
              Podés recibir videollamadas del administrador mientras estés logueado. La cámara y el
              micrófono se abren automáticamente al recibir la llamada.
            </div>
          )}
        </div>
      )}

      {/* Ventana de llamada */}
      {llamada && (
        <div
          className="confix-video-window"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 10060,
            width: 'min(440px, calc(100vw - 40px))',
            borderRadius: 18,
            overflow: 'hidden',
            backgroundColor: COLOR.panel,
            color: COLOR.texto,
            border: `1px solid ${COLOR.borde}`,
            boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          }}
        >
          <div style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <div style={{ fontWeight: 800, fontSize: '0.95rem', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {llamada.rol === 'admin' ? 'Llamada iniciada' : 'Llamada del administrador'}
              {remotos.length > 0 ? ` · ${remotos.map((r) => r.nombre).join(', ')}` : ''}
            </div>
            <div style={{ fontSize: '0.8rem', color: COLOR.suave, fontVariantNumeric: 'tabular-nums', flex: '0 0 auto' }}>
              {llamada.fase === 'en_curso'
                ? mmss
                : llamada.rol === 'empleado' && mediosEstado !== 'activo'
                  ? mediosEstado === 'error'
                    ? 'Sin permisos'
                    : 'Pidiendo permiso…'
                  : llamada.fase === 'esperando'
                    ? 'Esperando…'
                    : 'Conectando…'}
            </div>
          </div>

          <div style={{ position: 'relative', backgroundColor: '#000', padding: 6 }}>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: remotos.length > 1 ? '1fr 1fr' : '1fr',
                gap: 6,
              }}
            >
              {remotos.length === 0 && (
                <div
                  style={{
                    aspectRatio: '4 / 3',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#94a3b8',
                    fontSize: '0.85rem',
                    textAlign: 'center',
                    padding: 20,
                  }}
                >
                  {llamada.rol === 'empleado' && mediosEstado !== 'activo' ? (
                    <>
                      <div>
                        {mediosEstado === 'error'
                          ? mediosError
                          : 'Para conectarte, permití el acceso a la cámara y el micrófono.'}
                      </div>
                      <button
                        onClick={() => activarMediosYUnirse(llamada.callId)}
                        style={{ ...botonBase, backgroundColor: COLOR.acento, color: '#fff' }}
                      >
                        🎥 Activar cámara y micrófono
                      </button>
                    </>
                  ) : llamada.fase === 'esperando' ? (
                    'Esperando que se conecten…'
                  ) : (
                    'Conectando…'
                  )}
                </div>
              )}
              {remotos.map((r) => (
                <div key={r.id} style={{ position: 'relative', backgroundColor: '#0b1220', borderRadius: 10, overflow: 'hidden' }}>
                  <video
                    autoPlay
                    playsInline
                    ref={(el) => {
                      if (el && r.stream && el.srcObject !== r.stream) el.srcObject = r.stream;
                    }}
                    style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', display: 'block' }}
                  />
                  <span style={{ position: 'absolute', left: 8, bottom: 6, fontSize: '0.65rem', background: 'rgba(0,0,0,0.55)', padding: '2px 6px', borderRadius: 6 }}>
                    {r.nombre}
                    {r.muteado ? ' 🔇' : ''}
                  </span>
                  {esAdmin && (
                    <button
                      onClick={() => silenciarRemoto(r)}
                      title={r.muteado ? 'Habilitar micrófono' : 'Silenciar micrófono'}
                      style={{ position: 'absolute', top: 6, right: 6, ...botonBase, padding: '4px 7px', fontSize: '0.75rem', backgroundColor: r.muteado ? COLOR.peligro : 'rgba(0,0,0,0.55)', color: '#fff' }}
                    >
                      {r.muteado ? '🔊' : '🔇'}
                    </button>
                  )}
                </div>
              ))}
            </div>

            <video
              ref={videoLocalRef}
              autoPlay
              playsInline
              muted
              style={{
                position: 'absolute',
                right: 12,
                bottom: 12,
                width: 96,
                height: 72,
                borderRadius: 10,
                border: '2px solid rgba(255,255,255,0.6)',
                objectFit: 'cover',
                transform: 'scaleX(-1)',
                backgroundColor: '#111',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, padding: 14 }}>
            <button
              onClick={alternarMic}
              title={micOn ? 'Silenciar micrófono' : 'Activar micrófono'}
              style={{ ...botonBase, backgroundColor: micOn ? '#334155' : COLOR.peligro, color: '#fff', width: 46, height: 46, borderRadius: '50%', padding: 0 }}
            >
              {micOn ? '🎤' : '🔇'}
            </button>
            <button
              onClick={alternarCam}
              title={camOn ? 'Apagar cámara' : 'Prender cámara'}
              style={{ ...botonBase, backgroundColor: camOn ? '#334155' : COLOR.peligro, color: '#fff', width: 46, height: 46, borderRadius: '50%', padding: 0 }}
            >
              {camOn ? '📷' : '🚫'}
            </button>
            <button
              onClick={colgar}
              title={llamada.rol === 'admin' ? 'Finalizar llamada' : 'Salir de la llamada'}
              style={{ ...botonBase, backgroundColor: COLOR.peligro, color: '#fff', width: 64, height: 46, borderRadius: 23, padding: 0 }}
            >
              ❌
            </button>
          </div>
        </div>
      )}
    </>
  );
}
