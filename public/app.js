import * as sound from './sound.js';

const $ = (id) => document.getElementById(id);
const SCREENS = ['home', 'stats', 'lobby', 'game', 'result'];

let ws;
let state = null;
let retry = 500;
let lastEvent = '';

const TEAMS = ['Saffron', 'Green'];

function show(screen) {
  for (const id of SCREENS) $(id).hidden = id !== screen;
  $('chat').hidden = !state || screen === 'home' || screen === 'stats';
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
      $('chat').hidden = true;
      if ($('stats').hidden) show('home');
    } else if (msg.type === 'chatlog') {
      $('messages').replaceChildren();
      msg.messages.forEach(addMessage);
    } else if (msg.type === 'chat') {
      addMessage(msg.message);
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

const inningsOf = (team) => state.innings.find((i) => i.team === team);
const nameOf = (seat) => (seat === state.you ? 'You' : state.players[seat]?.name ?? '');

function addMessage({ name, team, text }) {
  const li = el('li');
  li.append(el('b', `${name}: `, `t${team}`), text);
  $('messages').append(li);
  while ($('messages').children.length > 50) $('messages').firstChild.remove();
  $('messages').scrollTop = $('messages').scrollHeight;
}

function teamCard(node, team, label) {
  const inn = inningsOf(team);
  const current = state.innings.at(-1);
  const [name, score, role] = node.children;
  name.textContent = label;
  score.textContent = inn ? `${inn.runs}/${inn.wickets}` : '–';
  role.textContent = current ? (current.team === team ? '🏏 batting' : '🔴 bowling') : '';
  node.classList.toggle('batting', current?.team === team);
}

function renderLobby() {
  const { players, you, host, oversEach, canStart } = state;
  const isHost = you === host;
  $('roomCode').textContent = state.code;
  const sizes = [0, 1].map((t) => players.filter((p) => p.team === t).length);
  for (const team of [0, 1]) {
    $(`team${team}`).replaceChildren(
      ...players.flatMap((p, i) =>
        p.team === team
          ? [el('li', `${p.name}${i === you ? ' (you)' : ''}${i === host ? ' ⭐' : ''}${p.connected ? '' : ' …'}`)]
          : []
      )
    );
  }
  for (const b of document.querySelectorAll('.join')) {
    const team = Number(b.dataset.team);
    b.hidden = players[you].team === team;
    b.disabled = sizes[team] >= 4;
  }
  const size = canStart ? sizes[0] : null;
  $('overs').replaceChildren(
    ...[1, 2].map((each) => {
      const overs = size ? size * each : null;
      const label = overs ? `${overs} over${overs > 1 ? 's' : ''}` : `${each} per player`;
      const b = el('button', label, each === oversEach ? 'option on' : 'option');
      b.disabled = !isHost;
      b.onclick = () => send({ type: 'overs', each });
      return b;
    })
  );
  $('startBtn').hidden = !isHost;
  $('startBtn').disabled = !canStart;
  $('lobbyHint').textContent = !canStart
    ? 'Both teams need the same number of players (1 to 4).'
    : isHost ? 'Ready when you are.' : `Waiting for ${players[host].name} to start…`;
  show('lobby');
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
  const { phase, you, players, pickers, reveal } = state;
  const myTeam = players[you].team;
  const theirTeam = 1 - myTeam;

  // Only restart animations and sounds when something new happens.
  const inn = state.innings.at(-1);
  const event = `${state.code}:${phase}:${state.innings.length}:${inn?.balls ?? 0}:${inn?.wickets ?? 0}`;
  const fresh = event !== lastEvent;
  lastEvent = event;

  const dropped = players.filter((p) => !p.connected && !p.gone).map((p) => p.name);
  banner(dropped.length && phase !== 'result' ? `${dropped.join(', ')} lost connection…` : '');

  if (phase === 'lobby') return renderLobby();
  if (phase === 'result') return renderResult(fresh);
  show('game');

  const solo = players.length === 2;
  teamCard($('meCard'), myTeam, solo ? 'You' : `${TEAMS[myTeam]} (you)`);
  teamCard($('themCard'), theirTeam, solo ? players[1 - you].name : TEAMS[theirTeam]);
  $('overText').textContent = inn
    ? `Over ${Math.floor(inn.balls / 6)}.${inn.balls % 6} of ${state.overs}`
    : `${state.overs}-over match`;
  $('targetText').textContent = state.target && inn ? `Need ${Math.max(0, state.target - inn.runs)} to win` : '';
  $('timeline').replaceChildren(
    ...(inn?.log ?? []).slice(-6).map((b) => el('span', b, b === 'W' ? 'wicket' : ''))
  );

  // During the reveal show who just played, not who is up next.
  const batter = phase === 'ballReveal' ? reveal.batter : state.batter;
  const bowler = phase === 'ballReveal' ? reveal.bowler : state.bowler;
  const onField = (phase === 'play' || phase === 'ballReveal') && inn;
  $('crease').hidden = !onField;
  if (onField) {
    $('crease').textContent = `🏏 ${nameOf(batter)} ${inn.scores[batter] ?? 0}  ·  🔴 ${nameOf(bowler)}`;
  }

  const timed = ['tossCall', 'tossPick', 'choose', 'play'].includes(phase);
  if (fresh) startTimer(timed ? state.timeLeft : 0);

  let head = '';
  let sub = '';
  let choices = [];
  let hands = null;
  const canPick = pickers.includes(you);
  $('coin').hidden = phase !== 'tossCall' && phase !== 'tossPick';

  if (phase === 'tossCall') {
    const mine = state.caller === you;
    head = mine ? 'Toss: call odd or even' : `${nameOf(state.caller)} is calling the toss…`;
    if (mine) choices = [['Odd', { type: 'call', parity: 'odd' }], ['Even', { type: 'call', parity: 'even' }]];
  } else if (phase === 'tossPick') {
    const side = state.tossTeam === myTeam ? state.parity : state.parity === 'odd' ? 'even' : 'odd';
    head = canPick ? `You are ${side.toUpperCase()}. Pick a number` : `Your team is ${side.toUpperCase()}`;
    sub = !canPick ? 'The captains are tossing' : state.myPick ? 'Waiting for the other captain…' : 'The sum of both numbers decides the toss';
  } else if (phase === 'tossReveal') {
    head = reveal.winner === myTeam ? 'Your team won the toss! 🎉' : `Team ${TEAMS[reveal.winner]} won the toss`;
    sub = `${reveal.picks[myTeam]} + ${reveal.picks[theirTeam]} = ${reveal.sum} (${reveal.parity})`;
    hands = [[reveal.picks[myTeam], 'Your team'], [reveal.picks[theirTeam], 'Them']];
    if (fresh) sound.play('toss');
  } else if (phase === 'choose') {
    const mine = state.chooser === you;
    head = mine ? 'Bat or bowl first?' : `${nameOf(state.chooser)} is choosing…`;
    if (mine) choices = [['🏏 Bat', { type: 'choose', decision: 'bat' }], ['🔴 Bowl', { type: 'choose', decision: 'bowl' }]];
  } else if (phase === 'play') {
    if (!canPick) {
      head = '👀 You are spectating';
      sub = inn.team === myTeam ? 'Your turn to bat is coming' : 'Wait for your over';
    } else {
      head = batter === you ? 'You are batting' : 'You are bowling';
      sub = state.myPick
        ? 'Waiting for the other player…'
        : batter === you ? 'Pick your shot!' : 'Match their number to get them out!';
    }
  } else if (phase === 'ballReveal') {
    const r = reveal;
    hands = [[r.bat ?? '⏱', `🏏 ${nameOf(r.batter)}`], [r.bowl ?? '⏱', `🔴 ${nameOf(r.bowler)}`]];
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
    sub = inn.team === myTeam
      ? `They need ${inn.runs + 1} to win. Your team bowls next.`
      : `You need ${inn.runs + 1} to win. Your team bats next.`;
  }

  $('headline').textContent = head;
  $('subline').textContent = sub;
  buttons(choices);
  // Spectators get no number tiles.
  tiles(canPick);
  $('hands').hidden = !hands;
  if (hands) {
    [['leftHand', 'leftName'], ['rightHand', 'rightName']].forEach(([hand, name], i) => {
      $(hand).textContent = hands[i][0];
      $(name).textContent = hands[i][1];
    });
  }
}

function renderResult(fresh) {
  const { result, you, players } = state;
  const myTeam = players[you].team;
  show('result');
  const won = result.winner === myTeam;
  const tie = result.winner === null;
  const solo = players.length === 2;
  $('trophy').textContent = tie ? '🤝' : won ? '🏆' : '🏏';
  $('resultTitle').textContent = tie
    ? "It's a tie!"
    : solo
      ? won ? 'You win!' : `${players[1 - you].name} wins`
      : won ? 'Your team wins!' : `Team ${TEAMS[result.winner]} wins`;
  const total = (team) => inningsOf(team)?.runs ?? 0;
  $('resultDetail').textContent = result.reason === 'left'
    ? (won ? 'The other side left the match.' : 'Your side left the match.')
    : `${TEAMS[0]} ${total(0)} · ${TEAMS[1]} ${total(1)}`;
  $('scorecard').replaceChildren(
    ...players.map((p, i) => el('li', `${TEAMS[p.team]} · ${p.name}: ${inningsOf(p.team)?.scores[i] ?? 0}${p.gone ? ' (left)' : ''}`))
  );

  const here = players.filter((p) => !p.gone);
  const ready = here.filter((p) => p.wantsRematch).length;
  const button = $('rematchBtn');
  button.hidden = ![0, 1].every((t) => here.some((p) => p.team === t));
  button.disabled = players[you].wantsRematch;
  button.textContent = players[you].wantsRematch
    ? `Waiting for others (${ready}/${here.length})`
    : ready ? `Rematch (${ready}/${here.length} ready)` : 'Rematch';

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
$('createBtn').onclick = () => send({ type: 'create', name: myName() });
$('startBtn').onclick = () => send({ type: 'start' });
for (const b of document.querySelectorAll('.join')) {
  b.onclick = () => send({ type: 'team', team: Number(b.dataset.team) });
}
$('chatForm').onsubmit = (e) => {
  e.preventDefault();
  const text = $('chatInput').value.trim();
  if (!text) return;
  send({ type: 'chat', text });
  $('chatInput').value = '';
};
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
