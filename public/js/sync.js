import { DAY_MS, SCATTER_ACTIVE_MS, YAW_GAIN, ZOOM_MAX, ZOOM_MIN } from './constants.js';

const BC_PREFIX = 'dual-screen-xmas-v2:';
const ROOM_FALLBACK = 'NOEL';

function normalizeRoom(value) {
  return String(value || '')
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 20);
}

export function roomFromLocation() {
  const params = new URLSearchParams(window.location.search);
  return normalizeRoom(params.get('room')) || ROOM_FALLBACK;
}

function clampZoom(value) {
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, value));
}

function localEpochMs() {
  return performance.timeOrigin + performance.now();
}

function makeId() {
  if (window.crypto?.randomUUID) return window.crypto.randomUUID();
  return `x-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export class LocalSession {
  constructor() {
    this.kind = 'local';
    this.side = null;
    this.userYaw = 0;
    this.zoom = 1;
    this.scatterStart = null;
    this.partnerOnline = false;
  }

  async start() {
    return this;
  }

  nowMs() {
    return Date.now();
  }

  timeSec() {
    return (this.nowMs() % DAY_MS) / 1000;
  }

  isScatterActive() {
    return this.scatterStart != null && this.nowMs() - this.scatterStart < SCATTER_ACTIVE_MS;
  }

  sendDrag(dx) {
    this.userYaw += dx * YAW_GAIN;
  }

  sendTap() {
    if (this.isScatterActive()) return;
    this.scatterStart = this.nowMs();
  }

  sendZoomFactor(factor) {
    if (!Number.isFinite(factor)) return;
    this.zoom = clampZoom(this.zoom * factor);
  }

  tick() {}

  close() {}
}

class WsSession {
  constructor({ side, room }) {
    this.kind = 'ws';
    this.side = side;
    this.room = room;
    this.userYaw = 0;
    this.zoom = 1;
    this.scatterStart = null;
    this.partnerOnline = false;
    this.clients = [];
    this.connected = false;
    this.clockOffset = 0;
    this.clockRtt = Number.POSITIVE_INFINITY;
    this._clockReady = false;
    this._queue = [];
    this._pendingPings = new Map();
    this._pingSequence = 0;
    this._socket = null;
    this._startSettled = false;
    this._resolveStart = null;
    this._rejectStart = null;
    this._startTimer = null;
    this._closing = false;
    this._welcomeTaps = [];
  }

  start() {
    return new Promise((resolve, reject) => {
      this._resolveStart = resolve;
      this._rejectStart = reject;
      const protocol = window.location.protocol === 'https:' ? 'wss' : 'ws';
      const url = `${protocol}://${window.location.host}/ws`;
      this._startTimer = window.setTimeout(() => {
        this._failStart(new Error('Sync server did not respond'));
      }, 6500);

      let socket;
      try {
        socket = new WebSocket(url);
      } catch (error) {
        this._failStart(error);
        return;
      }
      this._socket = socket;

      socket.addEventListener('open', () => {
        if (this._socket !== socket) return;
        this._send({
          type: 'join',
          room: this.room,
          side: this.side,
          width: window.innerWidth,
          height: window.innerHeight,
          dpr: window.devicePixelRatio || 1,
        });
      });

      socket.addEventListener('message', (event) => {
        if (this._socket !== socket) return;
        let message;
        try {
          message = JSON.parse(event.data);
        } catch {
          return;
        }
        this._handleMessage(message);
      });

      socket.addEventListener('close', () => {
        if (this._socket !== socket) return;
        this._handleClose();
      });

      socket.addEventListener('error', () => {
        // The close event settles the start promise and marks the session offline.
      });
    });
  }

  nowMs() {
    return localEpochMs() + this.clockOffset;
  }

  timeSec() {
    return (this.nowMs() % DAY_MS) / 1000;
  }

  isScatterActive() {
    return this.scatterStart != null && this.nowMs() - this.scatterStart < SCATTER_ACTIVE_MS;
  }

  sendDrag(dx) {
    if (!this._clockReady) return;
    this._send({ type: 'input', kind: 'drag', dx });
  }

  sendTap() {
    if (this.isScatterActive()) return;
    this._send({ type: 'input', kind: 'tap', x: 0, y: 0 });
  }

  sendZoomFactor(factor) {
    if (!Number.isFinite(factor)) return;
    this._send({ type: 'input', kind: 'zoom', factor });
  }

  tick(nowMs) {
    while (this._queue.length && this._queue[0].applyAt <= nowMs) {
      const event = this._queue.shift();
      if (event.kind === 'yaw') {
        this.userYaw = event.yaw;
      } else if (event.kind === 'zoom') {
        this.zoom = clampZoom(event.zoom);
      } else if (event.kind === 'tap') {
        if (this.scatterStart == null || nowMs - this.scatterStart >= SCATTER_ACTIVE_MS) {
          this.scatterStart = event.applyAt;
        }
      }
    }
  }

  close() {
    this._closing = true;
    window.clearTimeout(this._startTimer);
    this._rejectPendingPings();
    if (this._socket && this._socket.readyState <= WebSocket.OPEN) {
      try {
        this._socket.close(1000, 'leaving scene');
      } catch {
        // ignore
      }
    }
    this._socket = null;
    this.connected = false;
    this.partnerOnline = false;
    if (!this._startSettled) {
      this._failStart(new Error('Session closed'));
    }
  }

  _send(message) {
    const socket = this._socket;
    if (!socket || socket.readyState !== WebSocket.OPEN) return false;
    try {
      socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  _resolveStartIfReady() {
    if (this._startSettled) return;
    if (!this._clockReady) return;
    this._startSettled = true;
    window.clearTimeout(this._startTimer);
    this.connected = true;
    this._resolveStart(this);
  }

  _failStart(error) {
    if (this._startSettled) return;
    this._startSettled = true;
    window.clearTimeout(this._startTimer);
    this._rejectPendingPings();
    if (this._socket) {
      try {
        this._socket.close();
      } catch {
        // ignore
      }
    }
    this._rejectStart(error);
  }

  _handleMessage(message) {
    switch (message.type) {
      case 'welcome': {
        this.userYaw = Number.isFinite(message.yaw) ? message.yaw : 0;
        this.zoom = Number.isFinite(message.zoom) ? clampZoom(message.zoom) : 1;
        this.clients = message.clients || [];
        this._updatePartner();
        this._welcomeTaps = Array.isArray(message.taps) ? message.taps : [];
        this._syncClock()
          .then(() => {
            const now = this.nowMs();
            for (const tap of this._welcomeTaps) {
              if (Number.isFinite(tap.applyAt) && now - tap.applyAt < SCATTER_ACTIVE_MS) {
                this.scatterStart = tap.applyAt;
                break;
              }
            }
            this._resolveStartIfReady();
          })
          .catch((error) => this._failStart(error));
        break;
      }
      case 'presence': {
        this.clients = message.clients || [];
        this._updatePartner();
        break;
      }
      case 'input': {
        if (message.kind === 'tap') {
          this._queue.push({
            applyAt: message.applyAt,
            kind: 'tap',
            tapIndex: message.tapIndex,
          });
        } else if (message.kind === 'zoom') {
          this._queue.push({
            applyAt: message.applyAt,
            kind: 'zoom',
            zoom: message.zoom,
          });
        } else if (message.kind === 'drag' || message.kind === 'reset') {
          this._queue.push({
            applyAt: message.applyAt,
            kind: 'yaw',
            yaw: message.yaw,
          });
        }
        break;
      }
      case 'pong': {
        this._handlePong(message);
        break;
      }
      case 'error': {
        if (!this._startSettled) this._failStart(new Error(message.message || 'Server error'));
        break;
      }
      default:
        break;
    }
  }

  _updatePartner() {
    this.partnerOnline = this.clients.some((client) => client.side !== this.side);
  }

  _handleClose() {
    const wasStarted = this._startSettled;
    this._socket = null;
    this.connected = false;
    this.partnerOnline = false;
    this._rejectPendingPings();
    if (!wasStarted) {
      this._failStart(new Error('Sync server closed the connection'));
    } else if (!this._closing) {
      this.connected = false;
      // Keep the scene usable locally if the server disappears. The on-screen
      // pair indicator goes dim; the host can restart the page for a fresh sync.
    }
  }

  _syncClock() {
    return new Promise(async (resolve, reject) => {
      const samples = [];
      try {
        for (let i = 0; i < 7; i += 1) {
          const sample = await this._pingOnce();
          samples.push(sample);
          if (i < 6) await new Promise((done) => window.setTimeout(done, 26));
        }
      } catch (error) {
        reject(error);
        return;
      }
      if (!samples.length) {
        reject(new Error('No clock samples'));
        return;
      }
      samples.sort((a, b) => a.rtt - b.rtt);
      const best = samples[0];
      this.clockOffset = best.offset;
      this.clockRtt = best.rtt;
      this._clockReady = true;
      resolve(best);
    });
  }

  _pingOnce() {
    return new Promise((resolve, reject) => {
      const id = ++this._pingSequence;
      const sentAt = localEpochMs();
      const timer = window.setTimeout(() => {
        this._pendingPings.delete(id);
        reject(new Error('Clock ping timed out'));
      }, 1600);
      this._pendingPings.set(id, { sentAt, resolve, reject, timer });
      if (!this._send({ type: 'ping', id, t0: sentAt })) {
        window.clearTimeout(timer);
        this._pendingPings.delete(id);
        reject(new Error('Sync socket is not open'));
      }
    });
  }

  _handlePong(message) {
    const pending = this._pendingPings.get(message.id);
    if (!pending) return;
    window.clearTimeout(pending.timer);
    this._pendingPings.delete(message.id);
    const receivedAt = localEpochMs();
    const rtt = receivedAt - pending.sentAt;
    const offset = message.t1 - (pending.sentAt + receivedAt) / 2;
    pending.resolve({ rtt, offset });
  }

  _rejectPendingPings() {
    for (const [id, pending] of this._pendingPings) {
      window.clearTimeout(pending.timer);
      pending.reject(new Error('Sync socket closed'));
      this._pendingPings.delete(id);
    }
  }
}

class BroadcastSession {
  constructor({ side, room }) {
    this.kind = 'broadcast';
    this.side = side;
    this.room = room;
    this.id = makeId();
    this.userYaw = 0;
    this.zoom = 1;
    this.scatterStart = null;
    this.partnerOnline = false;
    this._peers = new Map();
    this._channel = null;
    this._startedAt = Date.now();
    this._heartbeatTimer = null;
    this._closed = false;
  }

  async start() {
    if (typeof window.BroadcastChannel !== 'function') {
      throw new Error('This browser does not support BroadcastChannel');
    }
    this._channel = new BroadcastChannel(`${BC_PREFIX}${this.room}`);
    this._channel.addEventListener('message', (event) => {
      this._handleMessage(event.data);
    });
    this._post({ type: 'hello', side: this.side, id: this.id, startedAt: this._startedAt });
    this._heartbeatTimer = window.setInterval(() => {
      this._post({ type: 'beat', side: this.side, id: this.id });
      this._prunePeers();
    }, 900);
    return this;
  }

  nowMs() {
    return Date.now();
  }

  timeSec() {
    return (this.nowMs() % DAY_MS) / 1000;
  }

  isScatterActive() {
    return this.scatterStart != null && this.nowMs() - this.scatterStart < SCATTER_ACTIVE_MS;
  }

  sendDrag(dx) {
    this.userYaw += dx * YAW_GAIN;
    this._post({ type: 'drag', dx, id: this.id, side: this.side });
  }

  sendTap() {
    if (this.isScatterActive()) return;
    const startAt = Date.now() + 60;
    this.scatterStart = startAt;
    this._post({ type: 'tap', startAt, id: this.id, side: this.side });
  }

  sendZoomFactor(factor) {
    if (!Number.isFinite(factor)) return;
    this.zoom = clampZoom(this.zoom * factor);
    this._post({ type: 'zoom', factor, id: this.id, side: this.side });
  }

  tick() {
    this._prunePeers();
  }

  close() {
    this._closed = true;
    window.clearInterval(this._heartbeatTimer);
    if (this._channel) {
      this._post({ type: 'bye', id: this.id });
      this._channel.close();
      this._channel = null;
    }
  }

  _post(message) {
    if (!this._channel || this._closed) return;
    try {
      this._channel.postMessage(message);
    } catch {
      // A closed channel can throw during page teardown.
    }
  }

  _markSeen(id, side) {
    if (!id || id === this.id) return;
    this._peers.set(id, { side, lastSeen: Date.now() });
    this._prunePeers();
  }

  _prunePeers() {
    const cutoff = Date.now() - 3200;
    let hasPartner = false;
    for (const [id, peer] of this._peers) {
      if (peer.lastSeen < cutoff) {
        this._peers.delete(id);
      } else if (peer.side !== this.side) {
        hasPartner = true;
      }
    }
    this.partnerOnline = hasPartner;
  }

  _handleMessage(data) {
    if (!data || typeof data !== 'object' || this._closed) return;
    if (data.type === 'hello') {
      this._markSeen(data.id, data.side);
      const isOlder = this._startedAt < data.startedAt || (this._startedAt === data.startedAt && this.id < data.id);
      if (isOlder) {
        this._post({
          type: 'state',
          to: data.id,
          from: this.id,
          side: this.side,
          yaw: this.userYaw,
          zoom: this.zoom,
          scatterStart: this.isScatterActive() ? this.scatterStart : null,
        });
      }
    } else if (data.type === 'state') {
      this._markSeen(data.from, data.side);
      if (data.to === this.id) {
        if (Number.isFinite(data.yaw)) this.userYaw = data.yaw;
        if (Number.isFinite(data.zoom)) this.zoom = clampZoom(data.zoom);
        if (Number.isFinite(data.scatterStart) && data.scatterStart + SCATTER_ACTIVE_MS > Date.now()) {
          this.scatterStart = data.scatterStart;
        }
      }
    } else if (data.type === 'drag') {
      if (Number.isFinite(data.dx)) this.userYaw += data.dx * YAW_GAIN;
      this._markSeen(data.id, data.side);
    } else if (data.type === 'tap') {
      if (Number.isFinite(data.startAt) && data.startAt + SCATTER_ACTIVE_MS > Date.now()) {
        if (!this.isScatterActive()) this.scatterStart = data.startAt;
      }
      this._markSeen(data.id, data.side);
    } else if (data.type === 'zoom') {
      if (Number.isFinite(data.factor)) this.zoom = clampZoom(this.zoom * data.factor);
      this._markSeen(data.id, data.side);
    } else if (data.type === 'beat') {
      this._markSeen(data.id, data.side);
    } else if (data.type === 'bye') {
      this._peers.delete(data.id);
      this._prunePeers();
    }
  }
}

export async function detectServer() {
  const forced = new URLSearchParams(window.location.search).get('sync');
  if (forced === 'broadcast') return false;
  if (forced === 'ws') return true;
  if (window.__XMAS_STATIC_SYNC__ === true) return false;
  if (window.location.protocol === 'file:') return false;
  const host = window.location.hostname;
  // GitHub Pages is static-only. Every other local/self-hosted origin gets a
  // WebSocket attempt first, with the same-browser channel as a fallback.
  if (host.endsWith('github.io') || host.endsWith('githubusercontent.com')) return false;
  return true;
}

export async function createSyncedSession({ side, room, serverAvailable }) {
  if (serverAvailable) {
    try {
      const session = new WsSession({ side, room });
      await session.start();
      return session;
    } catch (error) {
      console.warn('WebSocket sync unavailable, using same-browser sync.', error);
    }
  }
  const session = new BroadcastSession({ side, room });
  await session.start();
  return session;
}
