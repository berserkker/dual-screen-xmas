import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, 'public');

const PORT = Number(process.env.PORT || 5173);
const HOST = process.env.HOST || '127.0.0.1';
const INPUT_LEAD_MS = Number(process.env.INPUT_LEAD_MS || 80);
const ROOM_GRACE_MS = Number(process.env.ROOM_GRACE_MS || 60_000);
const YAW_GAIN = 2.1;
const ZOOM_MIN = 0.7;
const ZOOM_MAX = 2.2;
const MAX_CLIENTS_PER_ROOM = 8;
const MAX_TAPS_KEPT = 8;
const TAP_LIFETIME_MS = 4_000;

// All timestamps exchanged with browsers are epoch-like milliseconds from the
// same monotonic-ish clock. On the client that is performance.timeOrigin +
// performance.now() + a measured offset. On the server it is timeOrigin + now.
const BOOT_TIME = performance.timeOrigin;
const now = () => performance.timeOrigin + performance.now();

/** @type {Map<string, Room>} */
const rooms = new Map();

/**
 * @typedef {{
 *   id: string;
 *   ws: import('ws').WebSocket;
 *   room: Room | null;
 *   side: 'left' | 'right' | null;
 *   width: number;
 *   height: number;
 *   dpr: number;
 * }} Client
 *
 * @typedef {{
 *   id: string;
 *   clients: Set<Client>;
 *   yaw: number;
 *   zoom: number;
 *   seq: number;
 *   tapIndex: number;
 *   taps: Array<{ tapIndex: number; x: number; y: number; applyAt: number }>;
 *   cleanupTimer: NodeJS.Timeout | null;
 *   createdAt: number;
 * }} Room
 */

const MIME = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.ico', 'image/x-icon'],
  ['.woff2', 'font/woff2'],
  ['.ttf', 'font/ttf'],
  ['.mp3', 'audio/mpeg'],
  ['.ogg', 'audio/ogg'],
]);

function sendJson(ws, message) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(message));
  }
}

function presenceFor(room) {
  return {
    type: 'presence',
    room: room.id,
    clients: [...room.clients].map((client) => ({
      id: client.id,
      side: client.side,
      width: client.width,
      height: client.height,
      dpr: client.dpr,
    })),
  };
}

function broadcast(room, message) {
  const payload = JSON.stringify(message);
  for (const client of room.clients) {
    if (client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function getClientCounts(room) {
  let left = 0;
  let right = 0;
  for (const client of room.clients) {
    if (client.side === 'left') left += 1;
    if (client.side === 'right') right += 1;
  }
  return { left, right };
}

function scheduleRoomCleanup(room) {
  if (room.cleanupTimer) clearTimeout(room.cleanupTimer);
  if (room.clients.size > 0) return;
  room.cleanupTimer = setTimeout(() => {
    if (room.clients.size === 0) {
      rooms.delete(room.id);
      console.log(`[room ${room.id}] expired`);
    }
  }, ROOM_GRACE_MS);
}

function removeClient(client) {
  const room = client.room;
  client.room = null;
  if (!room) return;
  room.clients.delete(client);
  if (room.clients.size === 0) {
    scheduleRoomCleanup(room);
  } else {
    broadcast(room, presenceFor(room));
  }
}

function isValidNumber(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function parseJoin(message, client) {
  const roomId = typeof message.room === 'string' ? message.room.trim().toUpperCase() : '';
  const side = message.side === 'left' || message.side === 'right' ? message.side : null;
  if (!/^[A-Z0-9_-]{1,20}$/.test(roomId) || !side) {
    return { error: 'Invalid room or side' };
  }

  let room = rooms.get(roomId);
  if (!room) {
    room = {
      id: roomId,
      clients: new Set(),
      yaw: 0,
      zoom: 1,
      seq: 0,
      tapIndex: 0,
      taps: [],
      cleanupTimer: null,
      createdAt: now(),
    };
    rooms.set(roomId, room);
    console.log(`[room ${roomId}] created`);
  }
  if (room.cleanupTimer) {
    clearTimeout(room.cleanupTimer);
    room.cleanupTimer = null;
  }
  if (room.clients.size >= MAX_CLIENTS_PER_ROOM) {
    return { error: 'Room is full' };
  }

  const width = Number(message.width);
  const height = Number(message.height);
  const dpr = Number(message.dpr);
  client.room = room;
  client.side = side;
  client.width = Number.isFinite(width) && width > 0 ? width : 0;
  client.height = Number.isFinite(height) && height > 0 ? height : 0;
  client.dpr = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  room.clients.add(client);

  const activeTaps = room.taps.filter((tap) => now() - tap.applyAt < TAP_LIFETIME_MS);
  room.taps = activeTaps;

  sendJson(client.ws, {
    type: 'welcome',
    clientId: client.id,
    room: room.id,
    side,
    serverTime: now(),
    timelineEpoch: BOOT_TIME,
    inputLeadMs: INPUT_LEAD_MS,
    yaw: room.yaw,
    zoom: room.zoom,
    seq: room.seq,
    taps: activeTaps,
    clients: presenceFor(room).clients,
  });
  broadcast(room, presenceFor(room));
  const counts = getClientCounts(room);
  console.log(`[room ${room.id}] ${side} joined (${counts.left}L/${counts.right}R)`);
  return { room };
}

function handleInput(client, message) {
  const room = client.room;
  if (!room) return;

  const kind = message.kind;
  if (kind !== 'drag' && kind !== 'tap' && kind !== 'reset' && kind !== 'zoom') return;

  const applyAt = now() + INPUT_LEAD_MS;
  room.seq += 1;
  const seq = room.seq;

  if (kind === 'zoom') {
    const factor = Number(message.factor);
    if (!Number.isFinite(factor) || factor <= 0) return;
    const safeFactor = Math.max(0.5, Math.min(2, factor));
    room.zoom = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, room.zoom * safeFactor));
    broadcast(room, {
      type: 'input',
      seq,
      kind,
      zoom: room.zoom,
      applyAt,
      from: client.id,
    });
    return;
  }

  if (kind === 'drag' || kind === 'reset') {
    if (kind === 'reset') {
      room.yaw = 0;
    } else {
      const dx = Number(message.dx);
      if (!Number.isFinite(dx)) return;
      room.yaw += Math.max(-0.35, Math.min(0.35, dx)) * YAW_GAIN;
    }
    room.taps = room.taps.filter((tap) => applyAt - tap.applyAt < TAP_LIFETIME_MS);
    broadcast(room, {
      type: 'input',
      seq,
      kind,
      yaw: room.yaw,
      applyAt,
      from: client.id,
    });
    return;
  }

  const x = Number(message.x);
  const y = Number(message.y);
  if (!isValidNumber(x, -2.2, 2.2) || !isValidNumber(y, -0.75, 0.75)) return;
  room.tapIndex += 1;
  const tapIndex = room.tapIndex;
  const tap = { tapIndex, x, y, applyAt };
  room.taps.push(tap);
  if (room.taps.length > MAX_TAPS_KEPT) room.taps.shift();

  broadcast(room, {
    type: 'input',
    seq,
    kind: 'tap',
    tapIndex,
    x,
    y,
    applyAt,
    from: client.id,
  });
}

const server = createServer(async (req, res) => {
  try {
    if (!req.url) {
      res.writeHead(400).end('Bad request');
      return;
    }
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          ok: true,
          rooms: rooms.size,
          clients: [...rooms.values()].reduce((total, room) => total + room.clients.size, 0),
          inputLeadMs: INPUT_LEAD_MS,
        }),
      );
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { allow: 'GET, HEAD' }).end('Method not allowed');
      return;
    }

    let pathname = decodeURIComponent(url.pathname);
    if (pathname === '/') pathname = '/index.html';

    const filePath = path.resolve(publicDir, `.${pathname}`);
    if (!filePath.startsWith(`${publicDir}${path.sep}`) && filePath !== publicDir) {
      res.writeHead(403).end('Forbidden');
      return;
    }

    let data;
    try {
      const info = await stat(filePath);
      if (!info.isFile()) throw new Error('Not a file');
      data = await readFile(filePath);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' }).end('Not found');
      return;
    }

    const type = MIME.get(path.extname(filePath).toLowerCase()) || 'application/octet-stream';
    res.writeHead(200, {
      'content-type': type,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch (error) {
    console.error(error);
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('Server error');
  }
});

const wss = new WebSocketServer({
  server,
  path: '/ws',
  maxPayload: 64 * 1024,
});

wss.on('connection', (ws) => {
  /** @type {Client} */
  const client = {
    id: randomUUID(),
    ws,
    room: null,
    side: null,
    width: 0,
    height: 0,
    dpr: 1,
  };

  ws.on('message', (raw) => {
    let message;
    try {
      message = JSON.parse(raw.toString());
    } catch {
      sendJson(ws, { type: 'error', message: 'Invalid JSON' });
      return;
    }
    if (!message || typeof message.type !== 'string') return;

    switch (message.type) {
      case 'join': {
        if (client.room) {
          sendJson(ws, { type: 'error', message: 'Already joined' });
          return;
        }
        const result = parseJoin(message, client);
        if (result.error) {
          sendJson(ws, { type: 'error', message: result.error });
          return;
        }
        break;
      }
      case 'ping': {
        sendJson(ws, {
          type: 'pong',
          id: message.id,
          t0: message.t0,
          t1: now(),
        });
        break;
      }
      case 'metrics': {
        const room = client.room;
        if (!room) return;
        const width = Number(message.width);
        const height = Number(message.height);
        const dpr = Number(message.dpr);
        if (Number.isFinite(width) && width > 0) client.width = width;
        if (Number.isFinite(height) && height > 0) client.height = height;
        if (Number.isFinite(dpr) && dpr > 0) client.dpr = dpr;
        broadcast(room, presenceFor(room));
        break;
      }
      case 'input': {
        if (!client.room) return;
        handleInput(client, message);
        break;
      }
      default:
        break;
    }
  });

  ws.on('close', () => {
    removeClient(client);
  });

  ws.on('error', () => {
    // The close event handles cleanup.
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.isAlive === false) {
      ws.terminate();
      continue;
    }
    ws.isAlive = false;
    ws.ping();
  }
}, 30_000);
wss.on('close', () => clearInterval(heartbeat));
wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => {
    ws.isAlive = true;
  });
});

server.listen(PORT, HOST, () => {
  console.log(`\n  DUAL-SCREEN XMAS / local prototype`);
  console.log(`  → http://${HOST === '0.0.0.0' ? '127.0.0.1' : HOST}:${PORT}`);
  console.log(`  → input lead ${INPUT_LEAD_MS} ms, stage 2 × 16:9\n`);
});

process.on('SIGINT', () => {
  console.log('\nStopping…');
  wss.close();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 500).unref();
});
