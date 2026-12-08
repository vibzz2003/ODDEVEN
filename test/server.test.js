// End to end: two real WebSocket clients against a real server, with short timers.
import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { Store } from '../server/store.js';

const FAST = { ball: 150, toss: 150, choose: 150, tossReveal: 20, ballReveal: 20, inningsBreak: 20, reconnectGrace: 80 };

async function setup(t) {
  const store = new Store();
  const app = createApp({ store, timings: FAST });
  await new Promise((r) => app.server.listen(0, r));
  const clients = [];
  t.after(async () => {
    clients.forEach((c) => c.ws.terminate());
    await app.close();
  });

  const client = async (hello = {}) => {
    const ws = new WebSocket(`ws://localhost:${app.server.address().port}/ws`);
    const inbox = [];
    const waiters = new Set();
    ws.on('message', (d) => {
      inbox.push(JSON.parse(d));
      waiters.forEach((w) => w());
    });
    await new Promise((r) => ws.on('open', r));
    const c = {
      ws,
      inbox,
      send: (m) => ws.send(JSON.stringify(m)),
      // Resolves with the next unseen message that matches.
      next: (match) =>
        new Promise((resolve, reject) => {
          const timeout = setTimeout(() => reject(new Error('timed out waiting for message')), 3000);
          const check = () => {
            const i = inbox.findIndex(match);
            if (i === -1) return;
            clearTimeout(timeout);
            waiters.delete(check);
            resolve(inbox.splice(0, i + 1).at(-1));
          };
          waiters.add(check);
          check();
        })
    };
    clients.push(c);
    c.send({ type: 'hello', ...hello });
    c.me = await c.next((m) => m.type === 'welcome');
    return c;
  };
  return { app, store, client };
}

const phase = (name) => (m) => m.type === 'state' && m.phase === name;

// size players a side; players[0] hosts.
async function room(client, size = 1) {
  const players = [];
  for (let i = 0; i < size * 2; i++) players.push(await client());
  players[0].send({ type: 'create', name: 'P0' });
  const { code } = await players[0].next(phase('lobby'));
  for (let i = 1; i < players.length; i++) {
    players[i].send({ type: 'join', code, name: `P${i}` });
    await players[i].next(phase('lobby'));
  }
  return { players, code };
}

const everyone = (players, name) => Promise.all(players.map((p) => p.next(phase(name))));

// Plays a whole match: each batter scores 6 once, then gets out.
async function playOut(players) {
  let scored = new Set();
  for (;;) {
    const s = await players[0].next(
      (m) => m.type === 'state' && (m.phase === 'result' || (m.phase === 'play' && !m.myPick))
    );
    if (s.phase === 'result') return s;
    const out = scored.has(s.batter);
    scored.add(s.batter);
    players[s.batter].send({ type: 'pick', number: 6 });
    players[s.bowler].send({ type: 'pick', number: out ? 6 : 1 });
    await players[0].next(phase('ballReveal'));
  }
}

test('1 v 1: a full match, then a rematch', async (t) => {
  const { store, client } = await setup(t);
  const { players } = await room(client);
  players[0].send({ type: 'start' });
  const end = await playOut(players);
  assert.equal(end.result.reason, 'tie');
  assert.equal(store.leaderboard().length, 2);
  players.forEach((p) => p.send({ type: 'rematch' }));
  await everyone(players, 'tossCall');
});

test('3 v 3: teams alternate, overs scale, spectators cannot pick', async (t) => {
  const { client } = await setup(t);
  const { players } = await room(client, 3);
  players[0].send({ type: 'overs', each: 2 });
  players[0].send({ type: 'start' });
  const s = await players[0].next(phase('play'));
  assert.equal(s.overs, 6);
  assert.deepEqual(s.players.map((p) => p.team), [0, 1, 0, 1, 0, 1]);
  const spectator = [0, 1, 2, 3, 4, 5].find((i) => !s.pickers.includes(i));
  players[spectator].send({ type: 'pick', number: 3 });
  players[s.batter].send({ type: 'pick', number: 2 });
  players[s.bowler].send({ type: 'pick', number: 5 });
  const ball = await players[0].next(phase('ballReveal'));
  assert.equal(ball.reveal.bat, 2);
  const end = await playOut(players);
  assert.deepEqual(end.innings.map((i) => i.wickets).length, 2);
});

test('only the host can start, and only with equal teams', async (t) => {
  const { client } = await setup(t);
  const { players, code } = await room(client, 1);
  const third = await client();
  third.send({ type: 'join', code });
  await third.next(phase('lobby'));
  players[0].send({ type: 'start' }); // 2 v 1
  third.send({ type: 'team', team: 1 });
  const s = await third.next((m) => m.type === 'state' && m.players[2].team === 1);
  assert.equal(s.phase, 'lobby');
  assert.equal(s.canStart, false);
});

test('chat reaches everyone, including late joiners', async (t) => {
  const { client } = await setup(t);
  const { players, code } = await room(client);
  players[0].send({ type: 'chat', text: '  hello <b>  ' });
  const got = await players[1].next((m) => m.type === 'chat');
  assert.equal(got.message.text, 'hello <b>');
  const late = await client();
  late.send({ type: 'join', code });
  const log = await late.next((m) => m.type === 'chatlog');
  assert.equal(log.messages.length, 1);
});

test('doing nothing still finishes the match (timeouts)', async (t) => {
  const { client } = await setup(t);
  const { players } = await room(client);
  players[0].send({ type: 'start' });
  const end = await players[0].next(phase('result'));
  assert.deepEqual(end.innings.map((i) => i.log), [['W'], ['W']]);
});

test('1 v 1: disconnecting hands the win to the other player', async (t) => {
  const { client } = await setup(t);
  const { players: [a, b] } = await room(client);
  a.send({ type: 'start' });
  await b.next(phase('tossCall'));
  b.ws.close();
  const end = await a.next(phase('result'));
  assert.equal(end.result.winner, end.players[end.you].team);
  assert.equal(end.result.reason, 'left');
});

test('2 v 2: one player leaving does not end the match', async (t) => {
  const { client } = await setup(t);
  const { players } = await room(client, 2);
  players[0].send({ type: 'start' });
  await players[0].next(phase('play'));
  players[3].send({ type: 'leave' });
  const s = await players[0].next((m) => m.type === 'state' && m.players[3].gone);
  assert.notEqual(s.phase, 'result');
  assert.ok(!s.pickers.includes(3));
});

test('a quick reconnect keeps the match going', async (t) => {
  const { client } = await setup(t);
  const { players: [a, b] } = await room(client);
  a.send({ type: 'start' });
  await b.next(phase('tossCall'));
  b.ws.close();
  const again = await client({ id: b.me.id, token: b.me.token, resume: true });
  const state = await again.next((m) => m.type === 'state');
  assert.notEqual(state.phase, 'result');
  assert.equal(again.me.id, b.me.id);
});

test('bad codes, full or started rooms and forged ids are rejected', async (t) => {
  const { client } = await setup(t);
  const { players, code } = await room(client, 4);
  const c = await client({ id: players[0].me.id, token: 'forged' });
  assert.notEqual(c.me.id, players[0].me.id);
  c.send({ type: 'join', code });
  assert.match((await c.next((m) => m.type === 'error')).message, /full/);
  players[0].send({ type: 'start' });
  await players[0].next(phase('tossCall'));
  c.send({ type: 'join', code });
  assert.match((await c.next((m) => m.type === 'error')).message, /started/);
  c.send({ type: 'join', code: 'NOPE00' });
  assert.match((await c.next((m) => m.type === 'error')).message, /No room/);
});
