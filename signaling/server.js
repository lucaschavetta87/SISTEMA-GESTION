'use strict';

// ============================================================================
//  CONFIX – Señalización de videollamadas (WebSocket)
//  - Mantiene la presencia de usuarios logueados.
//  - Avisa llamadas entrantes y retransmite SDP/ICE entre los dos pares.
//  - NO pasa audio ni video: eso va por WebRTC (directo o vía Cloudflare TURN).
//
//  Uso local:  SIGNALING_SECRET=... npm run signal
//  Variables:  SIGNALING_SECRET (obligatoria), SIGNALING_PORT (default 4001)
// ============================================================================

const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.SIGNALING_PORT || process.env.PORT || 4001);
const SECRET = process.env.SIGNALING_SECRET || '';
const LLAMADA_TIMEOUT_MS = 60 * 1000;

if (!SECRET) {
  console.error('[señalización] Falta SIGNALING_SECRET. No se inicia.');
  process.exit(1);
}

/** @type {Map<number, { ws: import('ws').WebSocket, user: any }>} */
const usuarios = new Map();
/** @type {Map<string, { callId: string, callerId: number, calleeId: number, estado: 'ringing'|'accepted', creado: number }>} */
const llamadas = new Map();

function verificarToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [cuerpo, firma] = token.split('.');
  if (!cuerpo || !firma) return null;
  const esperada = crypto.createHmac('sha256', SECRET).update(cuerpo).digest('base64url');
  const a = Buffer.from(firma);
  const b = Buffer.from(esperada);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  let payload;
  try {
    payload = JSON.parse(Buffer.from(cuerpo, 'base64url').toString('utf8'));
  } catch {
    return null;
  }
  if (!payload || typeof payload.id !== 'number' || typeof payload.usuario !== 'string') return null;
  if (!payload.exp || payload.exp * 1000 < Date.now()) return null;
  return payload;
}

function enviar(userId, msg) {
  const cliente = usuarios.get(Number(userId));
  if (cliente && cliente.ws.readyState === 1) {
    cliente.ws.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

function listaPresencia() {
  return [...usuarios.values()].map((c) => ({
    id: c.user.id,
    usuario: c.user.usuario,
    nombre: c.user.nombre,
    rol: c.user.rol,
  }));
}

function difundirPresencia() {
  const msg = JSON.stringify({ type: 'presence', users: listaPresencia() });
  for (const c of usuarios.values()) {
    if (c.ws.readyState === 1) c.ws.send(msg);
  }
}

function llamadaActivaDe(userId) {
  for (const llamada of llamadas.values()) {
    if (llamada.callerId === userId || llamada.calleeId === userId) return llamada;
  }
  return null;
}

function terminarLlamada(callId, msgParaOtro, motivo) {
  const llamada = llamadas.get(callId);
  if (!llamada) return;
  llamadas.delete(callId);
  if (msgParaOtro) {
    const otro =
      msgParaOtro.para === 'caller' ? llamada.callerId : llamada.calleeId;
    enviar(otro, { type: msgParaOtro.type, callId, motivo });
  }
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: usuarios.size, llamadas: llamadas.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let yo = null; // { id, usuario, nombre, rol }
  let timerAuth = setTimeout(() => ws.close(4001, 'sin autenticación'), 10000);

  ws.on('message', (raw) => {
    let msg;
    try {
      msg = JSON.parse(String(raw));
    } catch {
      return;
    }
    if (!msg || typeof msg.type !== 'string') return;

    // ---------- autenticación ----------
    if (msg.type === 'hello') {
      const payload = verificarToken(msg.token);
      if (!payload) {
        ws.send(JSON.stringify({ type: 'error', error: 'token_invalido' }));
        ws.close(4001, 'token inválido');
        return;
      }
      clearTimeout(timerAuth);
      const anterior = usuarios.get(payload.id);
      if (anterior && anterior.ws !== ws) {
        try { anterior.ws.close(4000, 'reemplazado por otra pestaña'); } catch {}
      }
      yo = { id: payload.id, usuario: payload.usuario, nombre: payload.nombre || payload.usuario, rol: payload.rol };
      usuarios.set(yo.id, { ws, user: yo });
      ws.send(JSON.stringify({ type: 'hello-ok', user: yo }));
      difundirPresencia();
      return;
    }

    if (!yo) {
      ws.send(JSON.stringify({ type: 'error', error: 'no_autenticado' }));
      return;
    }

    // ---------- iniciar llamada (solo admin) ----------
    if (msg.type === 'call') {
      if (yo.rol !== 'admin') {
        ws.send(JSON.stringify({ type: 'error', error: 'solo_admin_inicia' }));
        return;
      }
      const to = Number(msg.to);
      const callId = String(msg.callId || '');
      if (!to || !callId || to === yo.id) {
        ws.send(JSON.stringify({ type: 'error', error: 'datos_invalidos', callId }));
        return;
      }
      if (!usuarios.has(to)) {
        ws.send(JSON.stringify({ type: 'error', error: 'usuario_offline', callId }));
        return;
      }
      if (llamadaActivaDe(yo.id) || llamadaActivaDe(to)) {
        ws.send(JSON.stringify({ type: 'busy', callId }));
        return;
      }
      llamadas.set(callId, { callId, callerId: yo.id, calleeId: to, estado: 'ringing', creado: Date.now() });
      enviar(to, {
        type: 'incoming',
        callId,
        from: { id: yo.id, usuario: yo.usuario, nombre: yo.nombre, rol: yo.rol },
      });
      ws.send(JSON.stringify({ type: 'ringing', callId }));
      return;
    }

    // ---------- aceptar / rechazar ----------
    if (msg.type === 'accept' || msg.type === 'reject') {
      const llamada = llamadas.get(String(msg.callId));
      if (!llamada || llamada.calleeId !== yo.id) return;
      if (msg.type === 'accept') {
        llamada.estado = 'accepted';
        enviar(llamada.callerId, { type: 'accepted', callId: llamada.callId });
      } else {
        llamadas.delete(llamada.callId);
        enviar(llamada.callerId, { type: 'rejected', callId: llamada.callId });
      }
      return;
    }

    // ---------- WebRTC: offer / answer / ice ----------
    if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice') {
      const llamada = llamadas.get(String(msg.callId));
      if (!llamada) return;
      const otro =
        llamada.callerId === yo.id ? llamada.calleeId : llamada.calleeId === yo.id ? llamada.callerId : null;
      if (!otro) return;
      const salida = { type: msg.type, callId: llamada.callId, from: yo.id };
      if (msg.type === 'ice') salida.candidate = msg.candidate;
      else salida.sdp = msg.sdp;
      enviar(otro, salida);
      return;
    }

    // ---------- colgar ----------
    if (msg.type === 'hangup') {
      const llamada = llamadas.get(String(msg.callId));
      if (!llamada) return;
      if (llamada.callerId !== yo.id && llamada.calleeId !== yo.id) return;
      const otro = llamada.callerId === yo.id ? llamada.calleeId : llamada.callerId;
      llamadas.delete(llamada.callId);
      enviar(otro, { type: 'hangup', callId: llamada.callId, motivo: msg.motivo || 'colgada' });
      return;
    }
  });

  ws.on('close', () => {
    clearTimeout(timerAuth);
    if (!yo) return;
    const actual = usuarios.get(yo.id);
    if (actual && actual.ws === ws) usuarios.delete(yo.id);
    for (const llamada of [...llamadas.values()]) {
      if (llamada.callerId === yo.id || llamada.calleeId === yo.id) {
        const otro = llamada.callerId === yo.id ? llamada.calleeId : llamada.callerId;
        llamadas.delete(llamada.callId);
        enviar(otro, { type: 'hangup', callId: llamada.callId, motivo: 'desconexion' });
      }
    }
    difundirPresencia();
  });
});

// Limpieza de llamadas que quedaron sonando.
setInterval(() => {
  for (const llamada of [...llamadas.values()]) {
    if (llamada.estado === 'ringing' && Date.now() - llamada.creado > LLAMADA_TIMEOUT_MS) {
      llamadas.delete(llamada.callId);
      enviar(llamada.callerId, { type: 'hangup', callId: llamada.callId, motivo: 'no_contestada' });
      enviar(llamada.calleeId, { type: 'hangup', callId: llamada.callId, motivo: 'no_contestada' });
    }
  }
}, 15000);

server.listen(PORT, () => {
  console.log(`[señalización] escuchando en :${PORT}`);
});
