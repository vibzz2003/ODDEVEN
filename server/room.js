import { randomInt } from 'node:crypto';
import * as rules from './match.js';

export const DEFAULT_TIMINGS = {
  ball: 5000, // from the spec: 5 seconds per ball
  toss: 10000,
  choose: 10000,
  tossReveal: 3500,
  ballReveal: 2200,
  inningsBreak: 4500,
  reconnectGrace: 5000
};

const CHAT_HISTORY = 50;
const CHAT_GAP_MS = 500;
const roll = () => randomInt(1, 7);

export class Room {
  constructor(code, { timings = DEFAULT_TIMINGS, onResult = () => {}, onEmpty = () => {} } = {}) {
    this.code = code;
    this.timings = timings;
    this.onResult = onResult;
    this.onEmpty = onEmpty;
    this.seats = []; // { guest, send, connected, gone, team, graceTimer, lastChat }
    this.oversEach = 1;
    this.phase = 'lobby';
    this.match = null;
    this.picks = new Map(); // seat -> number
    this.rematch = new Set(); // guest ids
    this.chatLog = [];
    this.reveal = null;
    this.deadline = null;
    this.timer = null;
  }

  seatOf(guestId) {
    return this.seats.findIndex((s) => !s.gone && s.guest.id === guestId);
  }

  // The longest-standing player controls the lobby.
  host() {
    return this.seats.findIndex((s) => !s.gone);
  }

  teamSize(team) {
    return this.seats.filter((s) => !s.gone && s.team === team).length;
  }

  // Why this guest cannot join, or null if they can.
  joinError() {
    if (this.phase !== 'lobby') return 'That match has already started.';
    if (this.seats.length >= rules.MAX_TEAM * 2) return 'That room is already full.';
    return null;
  }

  join(guest, send) {
    if (this.joinError()) return false;
    const team = this.teamSize(0) <= this.teamSize(1) ? 0 : 1;
    this.seats.push({ guest, send, connected: true, gone: false, team, graceTimer: null, lastChat: 0 });
    send({ type: 'chatlog', messages: this.chatLog });
    this.broadcast();
    return true;
  }

  reconnect(guestId, send) {
    const seat = this.seats[this.seatOf(guestId)];
    if (!seat) return false;
    clearTimeout(seat.graceTimer);
    seat.send = send;
    seat.connected = true;
    send({ type: 'chatlog', messages: this.chatLog });
    this.broadcast();
    return true;
  }

  disconnect(guestId) {
    const seat = this.seats[this.seatOf(guestId)];
    if (!seat) return;
    seat.connected = false;
    this.broadcast();
    seat.graceTimer = setTimeout(() => this.leave(guestId), this.timings.reconnectGrace);
  }

  leave(guestId) {
    const index = this.seatOf(guestId);
    if (index === -1) return;
    const seat = this.seats[index];
    clearTimeout(seat.graceTimer);
    seat.connected = false;
    this.rematch.delete(guestId);

    // Seat numbers only matter once a match exists, so the lobby can drop them.
    if (this.phase === 'lobby') this.seats.splice(index, 1);
    else seat.gone = true;

    if (this.seats.every((s) => s.gone)) {
      // Everyone walked out of a live match: it still counts as a result.
      if (this.match && !this.match.result) this.forfeit(index, seat.team);
      return this.close();
    }
    if (this.match && !this.match.result && this.phase !== 'lobby') this.forfeit(index, seat.team);
    else if (this.phase === 'result') this.maybeRematch();
    this.broadcast();
  }

  forfeit(index, team) {
    const inn = rules.currentInnings(this.match);
    const wasPlaying = this.phase === 'play' && (index === rules.batterOf(inn) || index === rules.bowlerOf(inn));
    rules.removePlayer(this.match, team, index);
    this.picks.delete(index);
    if (this.match.result) return this.end();
    if (!wasPlaying) return;
    // Restart the ball with whoever takes over.
    if (rules.inningsOver(this.match)) this.finishInnings();
    else this.nextBall();
  }

  close() {
    this.clearTimer();
    for (const seat of this.seats) clearTimeout(seat.graceTimer);
    this.onEmpty(this);
  }

  canStart() {
    const size = this.teamSize(0);
    return size >= 1 && size === this.teamSize(1);
  }

  startMatch() {
    const squads = [0, 1].map((team) => this.seats.flatMap((s, i) => (s.team === team ? [i] : [])));
    this.match = rules.createMatch(squads, this.oversEach, randomInt(2));
    this.rematch.clear();
    this.reveal = null;
    this.picks.clear();
    this.enter('tossCall', this.timings.toss, () => this.callToss(randomInt(2) ? 'odd' : 'even'));
  }

  callToss(parity) {
    this.match.parity = parity;
    this.picks.clear();
    this.enter('tossPick', this.timings.toss, () => this.finishToss());
  }

  finishToss() {
    const picks = [0, 1].map((team) => this.picks.get(rules.captain(this.match, team)) ?? roll());
    this.reveal = { type: 'toss', ...rules.resolveToss(this.match, picks) };
    this.enter('tossReveal', this.timings.tossReveal, () =>
      this.enter('choose', this.timings.choose, () => this.choose('bat'))
    );
  }

  choose(decision) {
    const winner = this.match.tossWinner;
    rules.startInnings(this.match, decision === 'bat' ? winner : 1 - winner);
    this.nextBall();
  }

  nextBall() {
    this.picks.clear();
    this.reveal = null;
    this.enter('play', this.timings.ball, () => this.resolveBall());
  }

  resolveBall() {
    const inn = rules.currentInnings(this.match);
    const bat = this.picks.get(rules.batterOf(inn)) ?? null;
    const bowl = this.picks.get(rules.bowlerOf(inn)) ?? null;
    this.reveal = { type: 'ball', ...rules.playBall(this.match, bat, bowl) };
    this.enter('ballReveal', this.timings.ballReveal, () => {
      if (rules.inningsOver(this.match)) this.finishInnings();
      else this.nextBall();
    });
  }

  finishInnings() {
    this.reveal = null;
    if (this.match.innings.length === 1) {
      const next = 1 - rules.currentInnings(this.match).team;
      return this.enter('break', this.timings.inningsBreak, () => {
        rules.startInnings(this.match, next);
        this.nextBall();
      });
    }
    rules.finishMatch(this.match);
    this.end();
    this.broadcast();
  }

  end() {
    this.clearTimer();
    this.phase = 'result';
    this.deadline = null;
    this.reveal = null;
    this.onResult(this);
  }

  // Which seats are expected to pick a number right now.
  pickers() {
    if (this.phase === 'tossPick') return [0, 1].map((t) => rules.captain(this.match, t));
    if (this.phase === 'play') {
      const inn = rules.currentInnings(this.match);
      return [rules.batterOf(inn), rules.bowlerOf(inn)];
    }
    return [];
  }

  // A rematch needs every remaining player, and someone left on both teams.
  maybeRematch() {
    const here = this.seats.filter((s) => !s.gone);
    if (!this.teamSize(0) || !this.teamSize(1)) return false;
    if (!here.every((s) => this.rematch.has(s.guest.id))) return false;
    this.seats = here;
    // Uneven teams go back to the lobby to be sorted out.
    if (this.canStart()) this.startMatch();
    else this.toLobby();
    return true;
  }

  toLobby() {
    this.clearTimer();
    this.seats = this.seats.filter((s) => !s.gone);
    this.match = null;
    this.rematch.clear();
    this.picks.clear();
    this.reveal = null;
    this.deadline = null;
    this.phase = 'lobby';
  }

  chat(me, text) {
    const seat = this.seats[me];
    const clean = String(text ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 200);
    const now = Date.now();
    if (!clean || now - seat.lastChat < CHAT_GAP_MS) return;
    seat.lastChat = now;
    const message = { guestId: seat.guest.id, name: seat.guest.name, team: seat.team, text: clean };
    this.chatLog.push(message);
    if (this.chatLog.length > CHAT_HISTORY) this.chatLog.shift();
    for (const s of this.seats) if (s.connected) s.send({ type: 'chat', message });
  }

  // A message from a player. Anything invalid for the current phase is ignored.
  action(guestId, msg) {
    const me = this.seatOf(guestId);
    if (me === -1) return;
    const seat = this.seats[me];
    const lobby = this.phase === 'lobby';

    if (msg.type === 'chat') {
      this.chat(me, msg.text);
    } else if (msg.type === 'team' && lobby) {
      if ((msg.team !== 0 && msg.team !== 1) || msg.team === seat.team) return;
      if (this.teamSize(msg.team) >= rules.MAX_TEAM) return;
      seat.team = msg.team;
      this.broadcast();
    } else if (msg.type === 'overs' && lobby && me === this.host()) {
      if (!rules.OVERS_EACH.includes(msg.each)) return;
      this.oversEach = msg.each;
      this.broadcast();
    } else if (msg.type === 'start' && lobby && me === this.host()) {
      if (this.canStart()) this.startMatch();
    } else if (msg.type === 'call' && this.phase === 'tossCall' && me === rules.captain(this.match, this.match.tossTeam)) {
      if (msg.parity === 'odd' || msg.parity === 'even') this.callToss(msg.parity);
    } else if (msg.type === 'pick' && this.pickers().includes(me)) {
      if (!rules.isNumber(msg.number) || this.picks.has(me)) return;
      this.picks.set(me, msg.number);
      if (this.pickers().every((p) => this.picks.has(p))) {
        if (this.phase === 'play') this.resolveBall();
        else this.finishToss();
      } else this.broadcast();
    } else if (msg.type === 'choose' && this.phase === 'choose' && me === rules.captain(this.match, this.match.tossWinner)) {
      if (msg.decision === 'bat' || msg.decision === 'bowl') this.choose(msg.decision);
    } else if (msg.type === 'rematch' && this.phase === 'result') {
      this.rematch.add(guestId);
      this.maybeRematch();
      this.broadcast();
    }
  }

  enter(phase, duration, onTimeout) {
    this.clearTimer();
    this.phase = phase;
    this.deadline = Date.now() + duration;
    this.timer = setTimeout(onTimeout, duration);
    this.broadcast();
  }

  clearTimer() {
    clearTimeout(this.timer);
    this.timer = null;
  }

  // Each player gets their own view: nobody's pick is sent before the ball is resolved.
  view(me) {
    const m = this.match;
    const pickers = m ? this.pickers() : [];
    const inn = m ? rules.currentInnings(m) : null;
    return {
      type: 'state',
      code: this.code,
      phase: this.phase,
      you: me,
      host: this.host(),
      players: this.seats.map((s) => ({
        name: s.guest.name,
        team: s.team,
        connected: s.connected,
        gone: s.gone,
        wantsRematch: this.rematch.has(s.guest.id)
      })),
      oversEach: this.oversEach,
      overs: m?.overs ?? null,
      canStart: this.canStart(),
      timeLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      pickers,
      myPick: this.picks.get(me) ?? null,
      caller: m && this.phase === 'tossCall' ? rules.captain(m, m.tossTeam) : null,
      chooser: m && this.phase === 'choose' ? rules.captain(m, m.tossWinner) : null,
      tossTeam: m?.tossTeam ?? null,
      parity: m?.parity ?? null,
      innings: (m?.innings ?? []).map((i) => ({
        team: i.team,
        runs: i.runs,
        balls: i.balls,
        wickets: i.wickets,
        maxWickets: i.maxWickets,
        scores: i.scores,
        log: i.log
      })),
      batter: inn ? rules.batterOf(inn) ?? null : null,
      bowler: inn ? rules.bowlerOf(inn) ?? null : null,
      target: m ? rules.target(m) : null,
      reveal: this.reveal,
      result: m?.result ?? null
    };
  }

  broadcast() {
    this.seats.forEach((seat, i) => {
      if (seat.connected) seat.send(this.view(i));
    });
  }
}
