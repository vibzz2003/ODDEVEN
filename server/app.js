import { createServer } from 'node:http';
import { createHmac, randomBytes, randomInt, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { WebSocketServer } from 'ws';
import { Room, DEFAULT_TIMINGS } from './room.js';
import { OVER_OPTIONS } from './match.js';
import { Store } from './store.js';

const PUBLIC = new URL('../public/', import.meta.url);
const FILES = {
  '/': ['index.html', 'text/html'],
  '/style.css': ['style.css', 'text/css'],
  '/app.js': ['app.js', 'text/javascript'],
  '/sound.js': ['sound.js', 'text/javascript']
};
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no look-alikes
const CODE_LENGTH = 6;
const MAX_ROOMS = 5000;
const MESSAGES_PER_SECOND = 15;

const cleanName = (name) =>
  String(name ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 16) || 'Guest';

export function createApp({
  secret = randomBytes(32),
  store = new Store(),
  timings = DEFAULT_TIMINGS
} = {}) {
  const rooms = new Map();
  const online = new Map(); // guestId -> socket

  // The token proves a guest owns their id, so nobody can play as someone else.
  const sign = (id) => createHmac('sha256', secret).update(id).digest('base64url');
  const verify = (id, token) => {
    if (typeof id !== 'string' || typeof token !== 'string') return false;
    const a = Buffer.from(sign(id));
    const b = Buffer.from(token);
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const roomOf = (guestId) => {
    for (const room of rooms.values()) {
      const seat = room.seats[room.seatOf(guestId)];
      if (seat && !seat.gone) return room;
    }
    return null;
  };

  const newCode = () => {
    let code;
    do {
      code = Array.from({ length: CODE_LENGTH }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    } while (rooms.has(code));
    return code;
  };

  const roomOptions = {
    timings,
    onResult: (room) => store.record(room.seats.map((s) => s.guest), room.match),
    onEmpty: (room) => rooms.delete(room.code)
  };

  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0];
    if (path === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, rooms: rooms.size }));
    }
    const file = Object.hasOwn(FILES, path) ? FILES[path] : null;
    if (!file) {
      res.writeHead(404);
      return res.end('Not found');
    }
    try {
      const body = await readFile(new URL(file[0], PUBLIC));
      res.writeHead(200, {
        'content-type': `${file[1]}; charset=utf-8`,
        'cache-control': 'no-cache',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "default-src 'self'; connect-src 'self' ws: wss:"
      });
      res.end(body);
    } catch {
      res.writeHead(500);
      res.end('Server error');
    }
  });

  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 1024 });

  wss.on('connection', (ws) => {
    let guest = null;
    let windowStart = Date.now();
    let count = 0;
    ws.isAlive = true;
    ws.on('pong', () => (ws.isAlive = true));
    ws.on('error', () => {});

    const send = (msg) => {
      if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(msg));
    };
    const fail = (message) => send({ type: 'error', message });

    const hello = (msg) => {
      let id = verify(msg.id, msg.token) ? msg.id : null;
      // A second tab using the same saved identity becomes a new guest.
      // A reconnecting tab (resume) takes its old identity back.
      if (id && online.has(id)) {
        if (msg.resume) online.get(id).replaced = true;
        else id = null;
      }
      const old = id && msg.resume ? online.get(id) : null;
      id ??= randomUUID();
      guest = { id, name: cleanName(msg.name) };
      online.set(id, ws);
      old?.close();
      send({ type: 'welcome', id, token: sign(id), name: guest.name });
      if (!roomOf(id)?.reconnect(id, send)) send({ type: 'left' });
    };

    ws.on('message', (data) => {
      const now = Date.now();
      if (now - windowStart > 1000) [windowStart, count] = [now, 0];
      if (++count > MESSAGES_PER_SECOND) return;

      let msg;
      try {
        msg = JSON.parse(data);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;
      if (msg.type === 'hello') return guest ? undefined : hello(msg);
      if (!guest || ws.replaced) return;

      const room = roomOf(guest.id);
      switch (msg.type) {
        case 'create': {
          if (room) room.leave(guest.id);
          if (rooms.size >= MAX_ROOMS) return fail('Server is full, try again soon.');
          guest.name = cleanName(msg.name);
          const overs = OVER_OPTIONS.includes(msg.overs) ? msg.overs : OVER_OPTIONS[0];
          const created = new Room(newCode(), overs, roomOptions);
          rooms.set(created.code, created);
          created.join({ ...guest }, send);
          break;
        }
        case 'join': {
          const found = rooms.get(String(msg.code ?? '').toUpperCase().trim());
          if (!found) return fail('No room with that code.');
          if (found === room) return;
          if (found.seats.length >= 2) return fail('That room is already full.');
          if (room) room.leave(guest.id);
          guest.name = cleanName(msg.name);
          found.join({ ...guest }, send);
          break;
        }
        case 'leave':
          room?.leave(guest.id);
          send({ type: 'left' });
          break;
        case 'stats':
          send({ type: 'stats', me: store.stats(guest.id), leaderboard: store.leaderboard() });
          break;
        default:
          room?.action(guest.id, msg);
      }
    });

    ws.on('close', () => {
      if (!guest || online.get(guest.id) !== ws) return;
      online.delete(guest.id);
      roomOf(guest.id)?.disconnect(guest.id);
    });
  });

  // Detect dead connections (phone locked, Wi-Fi dropped).
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!ws.isAlive) {
        ws.terminate();
        continue;
      }
      ws.isAlive = false;
      ws.ping();
    }
  }, 5000);

  const close = () =>
    new Promise((resolve) => {
      clearInterval(heartbeat);
      for (const room of rooms.values()) room.close();
      for (const ws of wss.clients) ws.terminate();
      wss.close();
      server.close(resolve);
    });

  return { server, rooms, close };
}
