'use strict';

// ============================================================================
//  CONFIX – Señalización de videollamadas (WebSocket)
//  - Presencia de usuarios logueados.
//  - Salas de hasta 3 personas (administrador + 2 invitados).
//  - Los empleados se conectan automáticamente cuando el admin los invita.
//  - El admin puede finalizar la llamada para todos y silenciar participantes.
//  - NO pasa audio ni video: eso va por WebRTC (directo o vía Cloudflare TURN).
//
//  Uso local:  npm run signal
//  Variables:  SIGNALING_SECRET (obligatoria), SIGNALING_PORT (default 4001)
// ============================================================================

const http = require('http');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');

const PORT = Number(process.env.SIGNALING_PORT || process.env.PORT || 4001);
const SECRET = process.env.SIGNALING_SECRET || '';
const MAX_INVITADOS = 2; // admin + 2 = 3 participantes

if (!SECRET) {
  console.error('[señalización] Falta SIGNALING_SECRET. No se inicia.');
  process.exit(1);
}

/** @type {Map<number, { ws: import('ws').WebSocket, user: any }>} */
const usuarios = new Map();
/** @type {Map<string, { callId: string, adminId: number, conectados: Map<number, any>, participantes: Map<number, any>, creado: number }>} */
const salas = new Map();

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

function salaDe(userId) {
  for (const sala of salas.values()) {
    if (sala.participantes.has(userId) || sala.conectados.has(userId)) return sala;
  }
  return null;
}

function publico(user) {
  return { id: user.id, usuario: user.usuario, nombre: user.nombre, rol: user.rol };
}

function conectadosDe(sala, excluirId = null) {
  return [...sala.conectados.values()]
    .filter((u) => u.id !== excluirId)
    .map(publico);
}

function cerrarSala(sala, motivo, excluirId = null) {
  for (const id of sala.conectados.keys()) {
    if (id !== excluirId) enviar(id, { type: 'hangup', callId: sala.callId, motivo });
  }
  salas.delete(sala.callId);
}

function quitarDeSala(sala, userId) {
  sala.conectados.delete(userId);
  sala.participantes.delete(userId);
  for (const id of sala.conectados.keys()) {
    enviar(id, { type: 'peer-left', callId: sala.callId, userId });
  }
  if (sala.conectados.size === 0) salas.delete(sala.callId);
}

const server = http.createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, online: usuarios.size, salas: salas.size }));
    return;
  }
  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server });

wss.on('connection', (ws) => {
  let yo = null;
  const timerAuth = setTimeout(() => ws.close(4001, 'sin autenticación'), 10000);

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

    // ---------- iniciar llamada (solo admin, hasta 2 invitados) ----------
    if (msg.type === 'call') {
      if (yo.rol !== 'admin') {
        ws.send(JSON.stringify({ type: 'error', error: 'solo_admin_inicia' }));
        return;
      }
      const callId = String(msg.callId || '');
      const ids = Array.isArray(msg.to)
        ? [...new Set(msg.to.map(Number))].filter((n) => n && n !== yo.id).slice(0, MAX_INVITADOS)
        : [];
      if (!callId || !ids.length) {
        ws.send(JSON.stringify({ type: 'error', error: 'datos_invalidos', callId }));
        return;
      }
      if (salaDe(yo.id)) {
        ws.send(JSON.stringify({ type: 'busy', callId }));
        return;
      }
      const sala = {
        callId,
        adminId: yo.id,
        conectados: new Map([[yo.id, yo]]),
        participantes: new Map([[yo.id, yo]]),
        creado: Date.now(),
      };
      salas.set(callId, sala);

      const offline = [];
      const ocupados = [];
      for (const id of ids) {
        if (!usuarios.has(id)) { offline.push(id); continue; }
        if (salaDe(id)) { ocupados.push(id); continue; }
        const user = usuarios.get(id).user;
        sala.participantes.set(id, user);
        enviar(id, {
          type: 'incoming',
          callId,
          from: publico(yo),
          participantes: conectadosDe(sala),
        });
      }

      ws.send(JSON.stringify({
        type: 'call-status',
        callId,
        invitados: [...sala.participantes.keys()].filter((id) => id !== yo.id),
        offline,
        ocupados,
      }));
      return;
    }

    // ---------- unirse a la sala ----------
    if (msg.type === 'join') {
      const sala = salas.get(String(msg.callId || ''));
      if (!sala || !sala.participantes.has(yo.id)) {
        ws.send(JSON.stringify({ type: 'error', error: 'sala_invalida', callId: msg.callId }));
        return;
      }
      if (sala.conectados.has(yo.id)) return;
      sala.conectados.set(yo.id, yo);
      ws.send(JSON.stringify({
        type: 'room-state',
        callId: sala.callId,
        participantes: conectadosDe(sala, yo.id),
      }));
      for (const id of sala.conectados.keys()) {
        if (id !== yo.id) {
          enviar(id, { type: 'peer-joined', callId: sala.callId, user: publico(yo) });
        }
      }
      return;
    }

    // ---------- relay WebRTC / controles ----------
    if (msg.type === 'offer' || msg.type === 'answer' || msg.type === 'ice' || msg.type === 'control') {
      const sala = salas.get(String(msg.callId || ''));
      if (!sala || !sala.conectados.has(yo.id)) return;
      const to = Number(msg.to);
      if (!to || !sala.conectados.has(to)) return;

      if (msg.type === 'control') {
        if (yo.rol !== 'admin') return; // solo el admin puede silenciar a otros
        enviar(to, { type: 'control', callId: sala.callId, from: yo.id, accion: msg.accion });
        return;
      }

      const salida = { type: msg.type, callId: sala.callId, from: yo.id };
      if (msg.type === 'ice') salida.candidate = msg.candidate;
      else salida.sdp = msg.sdp;
      enviar(to, salida);
      return;
    }

    // ---------- colgar ----------
    if (msg.type === 'hangup') {
      const sala = salas.get(String(msg.callId || ''));
      if (!sala || !sala.conectados.has(yo.id)) return;
      if (yo.id === sala.adminId) cerrarSala(sala, msg.motivo || 'admin', yo.id);
      else quitarDeSala(sala, yo.id);
      return;
    }
  });

  ws.on('close', () => {
    clearTimeout(timerAuth);
    if (!yo) return;
    const actual = usuarios.get(yo.id);
    if (actual && actual.ws === ws) usuarios.delete(yo.id);

    for (const sala of [...salas.values()]) {
      if (sala.adminId === yo.id) {
        cerrarSala(sala, 'desconexion');
      } else if (sala.conectados.has(yo.id)) {
        quitarDeSala(sala, yo.id);
      } else if (sala.participantes.has(yo.id)) {
        sala.participantes.delete(yo.id);
      }
    }
    difundirPresencia();
  });
});

server.listen(PORT, () => {
  console.log(`[señalización] escuchando en :${PORT}`);
});
