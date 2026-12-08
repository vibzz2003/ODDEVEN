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

async function pair(client) {
  const a = await client();
  const b = await client();
  a.send({ type: 'create', name: 'Asha', overs: 1 });
  const { code } = await a.next(phase('lobby'));
  b.send({ type: 'join', code: code.toLowerCase(), name: 'Ben' });
  const sa = await a.next(phase('tossCall'));
  await b.next(phase('tossCall'));
  return { a, b, code, caller: sa.tossCaller === sa.you ? a : b };
}

test('a full match, then a rematch', async (t) => {
  const { store, client } = await setup(t);
  const { a, b, caller } = await pair(client);
  const both = (name) => Promise.all([a.next(phase(name)), b.next(phase(name))]);

  caller.send({ type: 'call', parity: 'even' });
  await both('tossPick');
  a.send({ type: 'pick', number: 2 });
  b.send({ type: 'pick', number: 2 });
  const [toss] = await both('choose');
  const winner = toss.tossWinner === toss.you ? a : b;
  const loser = winner === a ? b : a;
  winner.send({ type: 'choose', decision: 'bat' });

  await both('play');
  winner.send({ type: 'pick', number: 6 });
  // The opponent learns that a pick was made, not what it was.
  const waiting = await loser.next((m) => m.phase === 'play' && m.opponentPicked);
  assert.equal(waiting.myPick, null);
  assert.equal(waiting.reveal, null);
  loser.send({ type: 'pick', number: 1 });

  await both('play');
  winner.send({ type: 'pick', number: 3 });
  loser.send({ type: 'pick', number: 3 });

  await both('play'); // second innings
  loser.send({ type: 'pick', number: 6 });
  winner.send({ type: 'pick', number: 1 });
  await both('play');
  loser.send({ type: 'pick', number: 1 });
  winner.send({ type: 'pick', number: 2 });

  const [end] = await both('result');
  assert.equal(end.result.reason, 'runs');
  assert.equal(store.leaderboard()[0].won, 1);

  a.send({ type: 'rematch' });
  b.send({ type: 'rematch' });
  await both('tossCall');
});

test('doing nothing still finishes the match (timeouts)', async (t) => {
  const { client } = await setup(t);
  const { a } = await pair(client);
  const end = await a.next(phase('result'));
  assert.deepEqual(end.innings.map((i) => i.log), [['W'], ['W']]);
});

test('disconnecting hands the win to the other player', async (t) => {
  const { client } = await setup(t);
  const { a, b } = await pair(client);
  b.ws.close();
  const end = await a.next(phase('result'));
  assert.equal(end.result.winner, end.you);
  assert.equal(end.result.reason, 'left');
});

test('a quick reconnect keeps the match going', async (t) => {
  const { client } = await setup(t);
  const { a, b } = await pair(client);
  b.ws.close();
  const again = await client({ id: b.me.id, token: b.me.token, resume: true });
  const state = await again.next((m) => m.type === 'state');
  assert.notEqual(state.phase, 'result');
  assert.equal(again.me.id, b.me.id);
  assert.ok(a.ws.readyState === WebSocket.OPEN);
});

test('bad codes, full rooms and forged ids are rejected', async (t) => {
  const { client } = await setup(t);
  const { a, code } = await pair(client);
  const c = await client({ id: a.me.id, token: 'forged' });
  assert.notEqual(c.me.id, a.me.id);
  c.send({ type: 'join', code });
  assert.match((await c.next((m) => m.type === 'error')).message, /full/);
  c.send({ type: 'join', code: 'NOPE00' });
  assert.match((await c.next((m) => m.type === 'error')).message, /No room/);
});
