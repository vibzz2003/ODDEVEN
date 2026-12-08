import * as sound from './sound.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['home', 'stats', 'lobby', 'game', 'result'];

let ws;
let state = null;
let retry = 500;
let lastEvent = '';

function show(screen) {
  for (const id of SCREENS) $(id).hidden = id !== screen;
}

function banner(text) {
  $('banner').textContent = text;
  $('banner').hidden = !text;
}

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}

function el(tag, text, className) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
}

// ---------- connection ----------

function connect() {
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);

  ws.onopen = () => {
    retry = 500;
    banner('');
    // sessionStorage survives a refresh of this tab; localStorage survives a new visit.
    const own = sessionStorage.getItem('guest');
    const saved = JSON.parse(own ?? localStorage.getItem('guest') ?? '{}');
    send({ type: 'hello', id: saved.id, token: saved.token, name: $('name').value, resume: !!own });
  };

  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'welcome') {
      const guest = JSON.stringify({ id: msg.id, token: msg.token });
      sessionStorage.setItem('guest', guest);
      if (!localStorage.getItem('guest')) localStorage.setItem('guest', guest);
    } else if (msg.type === 'state') {
      state = msg;
      render();
    } else if (msg.type === 'left') {
      state = null;
      if ($('stats').hidden) show('home');
    } else if (msg.type === 'stats') {
      renderStats(msg);
    } else if (msg.type === 'error') {
      banner(msg.message);
      setTimeout(() => banner(''), 3000);
    }
  };

  ws.onclose = () => {
    banner('Connection lost. Reconnecting…');
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 5000);
  };
}

// ---------- rendering ----------

const scoreOf = (seat) => state.innings.find((i) => i.batter === seat);

function teamCard(node, seat, label) {
  const inn = scoreOf(seat);
  const current = state.innings.at(-1);
  const [name, score, role] = node.children;
  name.textContent = label;
  score.textContent = inn ? `${inn.runs}${inn.out ? '/1' : ''}` : '–';
  role.textContent = current ? (current.batter === seat ? '🏏 batting' : '🔴 bowling') : '';
  node.classList.toggle('batting', current?.batter === seat);
}

function buttons(list) {
  $('choices').hidden = list.length === 0;
  $('choices').replaceChildren(
    ...list.map(([label, msg]) => {
      const b = el('button', label, 'primary');
      b.onclick = () => {
        sound.play('tap');
        send(msg);
      };
      return b;
    })
  );
}

function tiles(visible) {
  $('tiles').hidden = !visible;
  for (const tile of $('tiles').children) {
    tile.disabled = state.myPick !== null;
    tile.classList.toggle('picked', Number(tile.dataset.n) === state.myPick);
  }
}

function startTimer(ms) {
  const bar = $('timerBar');
  bar.getAnimations().forEach((a) => a.cancel());
  if (ms) bar.animate([{ width: '100%' }, { width: '0%' }], { duration: ms, fill: 'forwards' });
}

function celebrate(text, kind) {
  const overlay = $('overlay');
  overlay.replaceChildren(el('div', text, `shout ${kind}`));
  if (kind !== 'out') {
    const colors = ['#ff9933', '#ffffff', '#138808', '#e91e63', '#ffd600'];
    for (let i = 0; i < 40; i++) {
      const bit = el('i', undefined, 'confetti');
      bit.style.left = `${Math.random() * 100}%`;
      bit.style.background = colors[i % colors.length];
      bit.style.animationDelay = `${Math.random() * 0.3}s`;
      overlay.append(bit);
    }
  }
  clearTimeout(celebrate.timer);
  celebrate.timer = setTimeout(() => overlay.replaceChildren(), 1800);
}

function render() {
  const { phase, you, players } = state;
  const them = 1 - you;
  const opponent = players[them]?.name ?? 'Friend';

  // Only restart animations and sounds when something new happens.
  const event = `${state.code}:${phase}:${state.innings.length}:${state.innings.at(-1)?.balls ?? 0}`;
  const fresh = event !== lastEvent;
  lastEvent = event;

  banner(players[them] && !players[them].connected && phase !== 'result' ? `${opponent} lost connection…` : '');

  if (phase === 'lobby') {
    $('roomCode').textContent = state.code;
    return show('lobby');
  }
  if (phase === 'result') return renderResult(fresh, opponent);
  show('game');

  teamCard($('meCard'), you, 'You');
  teamCard($('themCard'), them, opponent);
  const inn = state.innings.at(-1);
  $('overText').textContent = inn
    ? `Over ${Math.floor(inn.balls / 6)}.${inn.balls % 6} of ${state.overs}`
    : `${state.overs}-over match`;
  $('targetText').textContent = state.target && inn ? `Need ${Math.max(0, state.target - inn.runs)} to win` : '';
  $('timeline').replaceChildren(
    ...(inn?.log ?? []).slice(-6).map((b) => el('span', b, b === 'W' ? 'wicket' : ''))
  );

  const timed = ['tossCall', 'tossPick', 'choose', 'play'].includes(phase);
  if (fresh) startTimer(timed ? state.timeLeft : 0);

  let head = '';
  let sub = '';
  let choices = [];
  let showTiles = false;
  let hands = null;
  $('coin').hidden = phase !== 'tossCall' && phase !== 'tossPick';

  if (phase === 'tossCall') {
    const mine = state.tossCaller === you;
    head = mine ? 'Toss: call odd or even' : `${opponent} is calling the toss…`;
    if (mine) choices = [['Odd', { type: 'call', parity: 'odd' }], ['Even', { type: 'call', parity: 'even' }]];
  } else if (phase === 'tossPick') {
    const mine = state.tossCaller === you ? state.parity : state.parity === 'odd' ? 'even' : 'odd';
    head = `You are ${mine.toUpperCase()}. Pick a number`;
    sub = state.myPick ? `Waiting for ${opponent}…` : 'The sum of both numbers decides the toss';
    showTiles = true;
  } else if (phase === 'tossReveal') {
    const r = state.reveal;
    head = r.winner === you ? 'You won the toss! 🎉' : `${opponent} won the toss`;
    sub = `${r.picks[you]} + ${r.picks[them]} = ${r.sum} (${r.parity})`;
    hands = [r.picks[you], r.picks[them]];
    if (fresh) sound.play('toss');
  } else if (phase === 'choose') {
    const mine = state.tossWinner === you;
    head = mine ? 'Bat or bowl first?' : `${opponent} is choosing…`;
    if (mine) choices = [['🏏 Bat', { type: 'choose', decision: 'bat' }], ['🔴 Bowl', { type: 'choose', decision: 'bowl' }]];
  } else if (phase === 'play') {
    head = inn.batter === you ? 'You are batting' : 'You are bowling';
    sub = state.myPick
      ? `Waiting for ${opponent}…`
      : inn.batter === you ? 'Pick your shot!' : 'Match their number to get them out!';
    showTiles = true;
  } else if (phase === 'ballReveal') {
    const r = state.reveal;
    const batting = inn.batter === you;
    const mine = batting ? r.bat : r.bowl;
    const theirs = batting ? r.bowl : r.bat;
    hands = [mine ?? '⏱', theirs ?? '⏱'];
    head = r.outcome === 'runs'
      ? `${r.runs} run${r.runs > 1 ? 's' : ''}!`
      : r.outcome === 'runout' ? 'RUN OUT!' : 'OUT!';
    sub = r.bowl === null && r.bat !== null ? 'Bowler ran out of time, runs count' : '';
    if (fresh) {
      if (r.outcome !== 'runs') {
        celebrate(r.outcome === 'runout' ? 'RUN OUT!' : 'OUT! ☝️', 'out');
        sound.play('out');
      } else if (r.runs >= 4) {
        celebrate(r.runs === 6 ? 'SIX! 🚀' : r.runs === 4 ? 'FOUR!' : `+${r.runs}`, 'runs');
        sound.play('big');
      } else {
        celebrate(`+${r.runs}`, 'runs small');
        sound.play('runs');
      }
    }
  } else if (phase === 'break') {
    head = 'Innings break';
    sub = inn.batter === you
      ? `${opponent} needs ${inn.runs + 1} to win. You bowl next.`
      : `You need ${inn.runs + 1} to win. You bat next.`;
  }

  $('headline').textContent = head;
  $('subline').textContent = sub;
  buttons(choices);
  tiles(showTiles);
  $('hands').hidden = !hands;
  if (hands) {
    $('myHand').textContent = hands[0];
    $('theirHand').textContent = hands[1];
    $('theirName').textContent = opponent;
  }
}

function renderResult(fresh, opponent) {
  const { result, you, players, rematch } = state;
  const them = 1 - you;
  show('result');
  const won = result.winner === you;
  const tie = result.winner === null;
  $('trophy').textContent = tie ? '🤝' : won ? '🏆' : '🏏';
  $('resultTitle').textContent = tie ? "It's a tie!" : won ? 'You win!' : `${opponent} wins`;
  $('resultDetail').textContent = result.reason === 'left'
    ? (won ? `${opponent} left the match.` : 'You left the match.')
    : `You ${scoreOf(you)?.runs ?? 0} · ${opponent} ${scoreOf(them)?.runs ?? 0}`;

  const button = $('rematchBtn');
  button.hidden = players[them].gone;
  button.disabled = rematch[you];
  button.textContent = rematch[you]
    ? `Waiting for ${opponent}…`
    : rematch[them] ? `${opponent} wants a rematch. Accept` : 'Rematch';

  if (fresh) {
    if (won) celebrate('Winner! 🎉', 'runs');
    sound.play(won ? 'win' : 'lose');
  }
}

function renderStats({ me, leaderboard }) {
  $('myStats').textContent = me
    ? `Played ${me.played} · Won ${me.won} · Lost ${me.lost} · Tied ${me.tied} · Best ${me.best}`
    : 'No matches yet.';
  $('history').replaceChildren(
    ...(me?.history ?? []).map((h) =>
      el('li', `${h.outcome.toUpperCase()} vs ${h.opponent}: ${h.runs}–${h.opponentRuns}${h.reason === 'left' ? ' (left)' : ''}`)
    )
  );
  $('leaderboard').replaceChildren(
    ...leaderboard.map((p) => el('li', `${p.name}: ${p.won} won of ${p.played}, best ${p.best}`))
  );
}

// ---------- input ----------

function pick(n) {
  if (!state || state.myPick !== null || $('tiles').hidden) return;
  sound.play('tap');
  send({ type: 'pick', number: n });
}

for (let n = 1; n <= 6; n++) {
  const tile = el('button', n, 'tile');
  tile.dataset.n = n;
  tile.onclick = () => pick(n);
  $('tiles').append(tile);
}

document.addEventListener('keydown', (e) => {
  if (e.target.tagName !== 'INPUT' && /^[1-6]$/.test(e.key)) pick(Number(e.key));
});
document.addEventListener('pointerdown', sound.unlock);

const myName = () => {
  const name = $('name').value.trim() || 'Guest';
  localStorage.setItem('name', name);
  return name;
};

$('name').value = localStorage.getItem('name') ?? '';
$('createBtn').onclick = () =>
  send({ type: 'create', name: myName(), overs: Number(document.querySelector('[name=overs]:checked').value) });
$('joinForm').onsubmit = (e) => {
  e.preventDefault();
  const code = $('code').value.trim();
  if (code) send({ type: 'join', code, name: myName() });
};
$('statsBtn').onclick = () => {
  send({ type: 'stats' });
  show('stats');
};
$('backBtn').onclick = () => show('home');
$('rematchBtn').onclick = () => send({ type: 'rematch' });
$('copyBtn').onclick = async () => {
  try {
    await navigator.clipboard.writeText(state.code);
    $('copyBtn').textContent = 'Copied!';
  } catch {
    $('copyBtn').textContent = 'Select the code to copy';
  }
  setTimeout(() => ($('copyBtn').textContent = 'Copy code'), 1500);
};
for (const b of document.querySelectorAll('.leave')) b.onclick = () => send({ type: 'leave' });

$('soundBtn').textContent = sound.isMuted() ? '🔇' : '🔊';
$('soundBtn').onclick = () => ($('soundBtn').textContent = sound.toggleMute() ? '🔇' : '🔊');

const savedTheme = localStorage.getItem('theme');
if (savedTheme) document.documentElement.dataset.theme = savedTheme;
$('themeBtn').onclick = () => {
  const root = document.documentElement;
  const dark = root.dataset.theme
    ? root.dataset.theme === 'dark'
    : matchMedia('(prefers-color-scheme: dark)').matches;
  root.dataset.theme = dark ? 'light' : 'dark';
  localStorage.setItem('theme', root.dataset.theme);
};

connect();
