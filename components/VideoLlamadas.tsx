"use client";

import React, { useEffect, useRef, useState } from 'react';
import { supabase } from '../app/supabase';
import type { Sesion } from '../app/lib/auth';

// ============================================================================
//  Videollamadas 1 a 1 (admin -> usuario)
//  - Presencia vía servicio de señalización WebSocket.
//  - Audio/video por WebRTC (directo o relay de Cloudflare TURN).
//  - Overlay global: funciona desde cualquier pestaña del sistema.
// ============================================================================

type UsuarioOnline = { id: number; usuario: string; nombre: string; rol: string };

type Llamada = {
  callId: string;
  peer: UsuarioOnline;
  direccion: 'saliente' | 'entrante';
  fase: 'ringing' | 'conectando' | 'en_curso';
  inicio: number | null;
};

type Entrante = { callId: string; from: UsuarioOnline };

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
  const [entrante, setEntrante] = useState<Entrante | null>(null);
  const [llamada, setLlamada] = useState<Llamada | null>(null);
  const [panelAbierto, setPanelAbierto] = useState(false);
  const [micOn, setMicOn] = useState(true);
  const [camOn, setCamOn] = useState(true);
  const [segundos, setSegundos] = useState(0);
  const [aviso, setAviso] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remotoStreamRef = useRef<MediaStream | null>(null);
  const videoLocalRef = useRef<HTMLVideoElement | null>(null);
  const videoRemotoRef = useRef<HTMLVideoElement | null>(null);
  const llamadaRef = useRef<Llamada | null>(null);
  const entranteRef = useRef<Entrante | null>(null);
  const pendientesRef = useRef<any[]>([]);
  const handlerRef = useRef<(msg: any) => void>(() => {});
  const timerLlamadaRef = useRef<any>(null);
  const ringTimerRef = useRef<any>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const avisoTimerRef = useRef<any>(null);
  const timeoutRingRef = useRef<any>(null);

  llamadaRef.current = llamada;
  entranteRef.current = entrante;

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
          /* audio bloqueado por el navegador */
        }
      };
      beep();
      ringTimerRef.current = setInterval(beep, 1600);
    } catch {
      /* sin audio */
    }
  };

  // ------------------------------------------------------ registro en la base
  const registrarLlamada = async (call: Llamada) => {
    if (!sesion || sesion.rol !== 'admin') return;
    try {
      await supabase.from('confix_videollamadas').insert([
        {
          sala: call.callId,
          iniciador_id: sesion.id,
          iniciador_nombre: sesion.nombre || sesion.usuario,
          destinatario_id: call.peer.id,
          destinatario_nombre: call.peer.nombre || call.peer.usuario,
          estado: 'ringing',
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

  const motivoAEstado = (motivo?: string): string => {
    if (motivo === 'rechazada') return 'rechazada';
    if (motivo === 'no_contestada') return 'no_contestada';
    if (motivo === 'fallida' || motivo === 'sin_dispositivos') return 'fallida';
    return 'finalizada';
  };

  // ------------------------------------------------------------- limpieza
  const limpiarLlamada = () => {
    pararTimbrado();
    clearTimeout(timeoutRingRef.current);
    try {
      pcRef.current?.close();
    } catch {}
    pcRef.current = null;
    localStreamRef.current?.getTracks().forEach((t) => t.stop());
    localStreamRef.current = null;
    remotoStreamRef.current = null;
    pendientesRef.current = [];
    if (videoLocalRef.current) videoLocalRef.current.srcObject = null;
    if (videoRemotoRef.current) videoRemotoRef.current.srcObject = null;
    setLlamada(null);
    setSegundos(0);
    setMicOn(true);
    setCamOn(true);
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

  const crearPC = async (callId: string): Promise<RTCPeerConnection | null> => {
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
      pcRef.current = pc;

      pc.onicecandidate = (e) => {
        if (e.candidate) enviar({ type: 'ice', callId, candidate: e.candidate });
      };
      pc.ontrack = (e) => {
        remotoStreamRef.current = e.streams[0] ?? new MediaStream([e.track]);
        if (videoRemotoRef.current && videoRemotoRef.current.srcObject !== remotoStreamRef.current) {
          videoRemotoRef.current.srcObject = remotoStreamRef.current;
        }
      };
      pc.onconnectionstatechange = () => {
        if (!pcRef.current) return;
        if (pc.connectionState === 'connected') {
          pararTimbrado();
          const actual = llamadaRef.current;
          setLlamada((prev) =>
            prev ? { ...prev, fase: 'en_curso', inicio: prev.inicio ?? Date.now() } : prev
          );
          if (actual?.direccion === 'saliente') {
            actualizarLlamada(callId, {
              estado: 'en_curso',
              contestado_en: new Date().toISOString(),
            });
          }
        }
        if (pc.connectionState === 'failed') {
          mostrarAviso('Se perdió la conexión de la llamada.');
          finalizarRegistro(callId, 'fallida', llamadaRef.current?.inicio ?? null);
          enviar({ type: 'hangup', callId, motivo: 'fallida' });
          limpiarLlamada();
        }
      };
      return pc;
    } catch {
      mostrarAviso('No se pudo iniciar la conexión de la llamada.');
      return null;
    }
  };

  const agregarTracks = (pc: RTCPeerConnection, stream: MediaStream) => {
    stream.getTracks().forEach((t) => pc.addTrack(t, stream));
  };

  // ------------------------------------------------------------- WebRTC
  const iniciarComoLlamador = async (call: Llamada) => {
    const stream = await obtenerMedios();
    if (!stream) {
      mostrarAviso('No hay cámara ni micrófono disponibles.');
      enviar({ type: 'hangup', callId: call.callId, motivo: 'sin_dispositivos' });
      finalizarRegistro(call.callId, 'fallida', null);
      limpiarLlamada();
      return;
    }
    localStreamRef.current = stream;
    if (videoLocalRef.current) videoLocalRef.current.srcObject = stream;

    const pc = await crearPC(call.callId);
    if (!pc) {
      stream.getTracks().forEach((t) => t.stop());
      enviar({ type: 'hangup', callId: call.callId, motivo: 'fallida' });
      finalizarRegistro(call.callId, 'fallida', null);
      limpiarLlamada();
      return;
    }
    agregarTracks(pc, stream);
    const offer = await pc.createOffer();
    await pc.setLocalDescription(offer);
    enviar({ type: 'offer', callId: call.callId, sdp: pc.localDescription });
    setLlamada((prev) => (prev ? { ...prev, fase: 'conectando' } : prev));
  };

  const procesarPendientes = async () => {
    const pc = pcRef.current;
    if (!pc) return;
    const cola = [...pendientesRef.current];
    pendientesRef.current = [];
    for (const msg of cola) {
      try {
        if (msg.type === 'offer') await recibirOffer(msg);
        else if (msg.type === 'answer') await recibirAnswer(msg);
        else if (msg.type === 'ice') await recibirIce(msg);
      } catch {
        /* seguimos con el siguiente */
      }
    }
  };

  // Procesa candidatos ICE que llegaron antes de tener la descripción remota.
  const flushIce = async () => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) return;
    const resto: any[] = [];
    for (const msg of pendientesRef.current) {
      if (msg.type === 'ice') {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        } catch {
          /* candidato inválido */
        }
      } else {
        resto.push(msg);
      }
    }
    pendientesRef.current = resto;
  };

  const recibirOffer = async (msg: any) => {
    const pc = pcRef.current;
    if (!pc) {
      pendientesRef.current.push(msg);
      return;
    }
    await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
    const answer = await pc.createAnswer();
    await pc.setLocalDescription(answer);
    enviar({ type: 'answer', callId: msg.callId, sdp: pc.localDescription });
    await flushIce();
  };

  const recibirAnswer = async (msg: any) => {
    const pc = pcRef.current;
    if (!pc) {
      pendientesRef.current.push(msg);
      return;
    }
    if (pc.signalingState === 'have-local-offer') {
      await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
      await flushIce();
    }
  };

  const recibirIce = async (msg: any) => {
    const pc = pcRef.current;
    if (!pc || !pc.remoteDescription) {
      pendientesRef.current.push(msg);
      return;
    }
    try {
      await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
    } catch {
      /* candidato inválido */
    }
  };

  // ------------------------------------------------------------- acciones UI
  const llamar = (peer: UsuarioOnline) => {
    if (llamadaRef.current || entranteRef.current) return;
    const callId = (globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`);
    const call: Llamada = { callId, peer, direccion: 'saliente', fase: 'ringing', inicio: null };
    setLlamada(call);
    setPanelAbierto(false);
    enviar({ type: 'call', to: peer.id, callId });
    registrarLlamada(call);
    iniciarTimbrado();
    clearTimeout(timeoutRingRef.current);
    timeoutRingRef.current = setTimeout(() => {
      if (llamadaRef.current?.callId === callId && llamadaRef.current.fase === 'ringing') {
        enviar({ type: 'hangup', callId, motivo: 'no_contestada' });
        finalizarRegistro(callId, 'no_contestada', null);
        limpiarLlamada();
      }
    }, 45000);
  };

  const aceptarLlamada = async () => {
    const inc = entranteRef.current;
    if (!inc) return;
    pararTimbrado();
    const call: Llamada = {
      callId: inc.callId,
      peer: inc.from,
      direccion: 'entrante',
      fase: 'conectando',
      inicio: null,
    };
    setEntrante(null);
    setLlamada(call);
    enviar({ type: 'accept', callId: inc.callId });

    const stream = await obtenerMedios();
    if (!stream) {
      mostrarAviso('No hay cámara ni micrófono disponibles.');
      enviar({ type: 'hangup', callId: inc.callId, motivo: 'sin_dispositivos' });
      limpiarLlamada();
      return;
    }
    localStreamRef.current = stream;
    if (videoLocalRef.current) videoLocalRef.current.srcObject = stream;
    const pc = await crearPC(inc.callId);
    if (!pc) {
      enviar({ type: 'hangup', callId: inc.callId, motivo: 'fallida' });
      limpiarLlamada();
      return;
    }
    agregarTracks(pc, stream);
    procesarPendientes();
  };

  const rechazarLlamada = () => {
    const inc = entranteRef.current;
    if (!inc) return;
    enviar({ type: 'reject', callId: inc.callId });
    setEntrante(null);
    pararTimbrado();
  };

  const colgar = () => {
    const call = llamadaRef.current;
    if (call) {
      enviar({ type: 'hangup', callId: call.callId, motivo: 'colgada' });
      finalizarRegistro(call.callId, 'finalizada', call.inicio);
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

  // ------------------------------------------------------------- mensajes WS
  const manejarMensaje = (msg: any) => {
    switch (msg.type) {
      case 'presence':
        setUsuariosOnline(Array.isArray(msg.users) ? msg.users : []);
        break;

      case 'incoming':
        setEntrante({ callId: msg.callId, from: msg.from });
        iniciarTimbrado();
        break;

      case 'accepted': {
        const actual = llamadaRef.current;
        if (actual && actual.callId === msg.callId) {
          pararTimbrado();
          clearTimeout(timeoutRingRef.current);
          iniciarComoLlamador(actual);
        }
        break;
      }

      case 'rejected': {
        const actual = llamadaRef.current;
        if (actual && actual.callId === msg.callId) {
          mostrarAviso(`${actual.peer.nombre || actual.peer.usuario} rechazó la llamada.`);
          finalizarRegistro(actual.callId, 'rechazada', null);
          limpiarLlamada();
        }
        break;
      }

      case 'busy': {
        const actual = llamadaRef.current;
        if (actual && actual.callId === msg.callId) {
          mostrarAviso(`${actual.peer.nombre || actual.peer.usuario} está en otra llamada.`);
          limpiarLlamada();
        }
        break;
      }

      case 'offer':
        recibirOffer(msg);
        break;

      case 'answer':
        recibirAnswer(msg);
        break;

      case 'ice':
        recibirIce(msg);
        break;

      case 'hangup': {
        const actual = llamadaRef.current;
        if (actual && actual.callId === msg.callId) {
          const motivo = msg.motivo;
          const texto =
            motivo === 'no_contestada'
              ? 'La llamada no fue contestada.'
              : motivo === 'rechazada'
                ? 'La llamada fue rechazada.'
                : motivo === 'desconexion'
                  ? 'La otra persona se desconectó.'
                  : 'La llamada terminó.';
          mostrarAviso(texto);
          if (actual.direccion === 'saliente') {
            finalizarRegistro(actual.callId, motivoAEstado(motivo), actual.inicio);
          }
          limpiarLlamada();
        }
        setEntrante((prev) => (prev && prev.callId === msg.callId ? null : prev));
        break;
      }

      case 'error': {
        const actual = llamadaRef.current;
        if (msg.error === 'usuario_offline') {
          mostrarAviso('El usuario ya no está en línea.');
          if (actual && actual.callId === msg.callId) limpiarLlamada();
        } else if (msg.error === 'solo_admin_inicia') {
          mostrarAviso('Solo un administrador puede iniciar llamadas.');
        } else if (msg.error === 'token_invalido') {
          mostrarAviso('La sesión de llamadas expiró. Recargá la página.');
        }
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

  // ------------------------------------------------------------- videos
  useEffect(() => {
    if (videoLocalRef.current && localStreamRef.current && videoLocalRef.current.srcObject !== localStreamRef.current) {
      videoLocalRef.current.srcObject = localStreamRef.current;
    }
    if (videoRemotoRef.current && remotoStreamRef.current && videoRemotoRef.current.srcObject !== remotoStreamRef.current) {
      videoRemotoRef.current.srcObject = remotoStreamRef.current;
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
          }}
        >
          {aviso}
        </div>
      )}

      {/* Botón flotante (admin: abre panel; usuario: estado) */}
      {!enLlamada && !entrante && (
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

      {/* Panel de usuarios en línea */}
      {panelAbierto && !enLlamada && !entrante && (
        <div
          className="confix-video-panel"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 84,
            zIndex: 10040,
            width: 'min(320px, calc(100vw - 40px))',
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
                Usuarios en línea ({otrosOnline.length})
              </div>
              {otrosOnline.length === 0 && (
                <div style={{ color: COLOR.suave, fontSize: '0.85rem', padding: '8px 0' }}>
                  No hay otros usuarios conectados.
                </div>
              )}
              {otrosOnline.map((u) => (
                <div
                  key={u.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 0',
                    borderBottom: `1px solid ${COLOR.borde}`,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: '0.9rem' }}>{u.nombre || u.usuario}</div>
                    <div style={{ fontSize: '0.7rem', color: COLOR.suave }}>
                      @{u.usuario} · {u.rol}
                    </div>
                  </div>
                  <button onClick={() => llamar(u)} style={{ ...botonBase, backgroundColor: COLOR.acento, color: '#fff' }}>
                    📞 Llamar
                  </button>
                </div>
              ))}
            </>
          ) : (
            <div style={{ fontSize: '0.85rem', color: COLOR.suave, lineHeight: 1.5 }}>
              Podés recibir videollamadas del administrador mientras estés logueado. Te va a sonar la
              llamada en cualquier pantalla del sistema.
            </div>
          )}
        </div>
      )}

      {/* Llamada entrante */}
      {entrante && (
        <div
          className="confix-video-window"
          style={{
            position: 'fixed',
            right: 20,
            bottom: 20,
            zIndex: 10060,
            width: 'min(320px, calc(100vw - 40px))',
            backgroundColor: COLOR.panel,
            color: COLOR.texto,
            borderRadius: 18,
            border: `2px solid ${COLOR.acento}`,
            boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
            padding: 18,
          }}
        >
          <div style={{ fontSize: '0.75rem', color: COLOR.suave, fontWeight: 700, textTransform: 'uppercase' }}>
            Videollamada entrante
          </div>
          <div style={{ fontSize: '1.2rem', fontWeight: 800, margin: '6px 0 14px' }}>
            {entrante.from.nombre || entrante.from.usuario}
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <button
              onClick={aceptarLlamada}
              style={{ ...botonBase, flex: 1, backgroundColor: COLOR.ok, color: '#fff' }}
            >
              ✅ Aceptar
            </button>
            <button
              onClick={rechazarLlamada}
              style={{ ...botonBase, flex: 1, backgroundColor: COLOR.peligro, color: '#fff' }}
            >
              ❌ Rechazar
            </button>
          </div>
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
            width: 'min(400px, calc(100vw - 40px))',
            borderRadius: 18,
            overflow: 'hidden',
            backgroundColor: COLOR.panel,
            color: COLOR.texto,
            border: `1px solid ${COLOR.borde}`,
            boxShadow: '0 24px 60px rgba(0,0,0,0.55)',
          }}
        >
          <div style={{ padding: '10px 14px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <div style={{ fontWeight: 800, fontSize: '0.95rem' }}>
              {llamada.fase === 'ringing'
                ? `Llamando a ${llamada.peer.nombre || llamada.peer.usuario}…`
                : llamada.fase === 'conectando'
                  ? 'Conectando…'
                  : `${llamada.peer.nombre || llamada.peer.usuario}`}
            </div>
            <div style={{ fontSize: '0.8rem', color: COLOR.suave, fontVariantNumeric: 'tabular-nums' }}>
              {llamada.fase === 'en_curso' ? mmss : ''}
            </div>
          </div>

          <div style={{ position: 'relative', backgroundColor: '#000', aspectRatio: '4 / 3' }}>
            <video
              ref={videoRemotoRef}
              autoPlay
              playsInline
              style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            />
            <video
              ref={videoLocalRef}
              autoPlay
              playsInline
              muted
              style={{
                position: 'absolute',
                right: 10,
                bottom: 10,
                width: 100,
                height: 75,
                borderRadius: 10,
                border: '2px solid rgba(255,255,255,0.6)',
                objectFit: 'cover',
                transform: 'scaleX(-1)',
                backgroundColor: '#111',
              }}
            />
            {llamada.fase !== 'en_curso' && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#e2e8f0',
                  fontSize: '2rem',
                  background: 'rgba(15,23,42,0.55)',
                }}
              >
                {llamada.direccion === 'saliente' ? '📞' : '🎥'}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'center', gap: 12, padding: 14 }}>
            <button
              onClick={alternarMic}
              title={micOn ? 'Silenciar micrófono' : 'Activar micrófono'}
              style={{
                ...botonBase,
                backgroundColor: micOn ? '#334155' : COLOR.peligro,
                color: '#fff',
                width: 46,
                height: 46,
                borderRadius: '50%',
                padding: 0,
              }}
            >
              {micOn ? '🎤' : '🔇'}
            </button>
            <button
              onClick={alternarCam}
              title={camOn ? 'Apagar cámara' : 'Prender cámara'}
              style={{
                ...botonBase,
                backgroundColor: camOn ? '#334155' : COLOR.peligro,
                color: '#fff',
                width: 46,
                height: 46,
                borderRadius: '50%',
                padding: 0,
              }}
            >
              {camOn ? '📷' : '🚫'}
            </button>
            <button
              onClick={colgar}
              title="Colgar"
              style={{
                ...botonBase,
                backgroundColor: COLOR.peligro,
                color: '#fff',
                width: 64,
                height: 46,
                borderRadius: 23,
                padding: 0,
              }}
            >
              ❌
            </button>
          </div>
        </div>
      )}
    </>
  );
}
