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

const roll = () => randomInt(1, 7);

export class Room {
  constructor(code, overs, { timings = DEFAULT_TIMINGS, onResult = () => {}, onEmpty = () => {} } = {}) {
    this.code = code;
    this.overs = overs;
    this.timings = timings;
    this.onResult = onResult;
    this.onEmpty = onEmpty;
    this.seats = []; // { guest, send, connected, graceTimer }
    this.phase = 'lobby';
    this.match = null;
    this.picks = [null, null];
    this.rematch = [false, false];
    this.reveal = null;
    this.deadline = null;
    this.timer = null;
  }

  seatOf(guestId) {
    return this.seats.findIndex((s) => s.guest.id === guestId);
  }

  join(guest, send) {
    if (this.seats.length >= 2) return false;
    this.seats.push({ guest, send, connected: true, graceTimer: null });
    if (this.seats.length === 2) this.startMatch();
    else this.broadcast();
    return true;
  }

  reconnect(guestId, send) {
    const seat = this.seats[this.seatOf(guestId)];
    if (!seat) return false;
    clearTimeout(seat.graceTimer);
    seat.send = send;
    seat.connected = true;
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

  // Leaving mid-match hands the win to the other player.
  leave(guestId) {
    const index = this.seatOf(guestId);
    if (index === -1) return;
    clearTimeout(this.seats[index].graceTimer);
    const live = this.match && !this.match.result;
    if (live) {
      this.match.result = { winner: 1 - index, reason: 'left' };
      this.end();
    }
    this.seats[index].gone = true;
    this.seats[index].connected = false;
    this.rematch = [false, false];
    if (this.phase === 'lobby' || this.seats.every((s) => s.gone)) this.close();
    else this.broadcast();
  }

  close() {
    this.clearTimer();
    for (const seat of this.seats) clearTimeout(seat.graceTimer);
    this.onEmpty(this);
  }

  startMatch() {
    this.match = rules.createMatch(this.overs, randomInt(2));
    this.rematch = [false, false];
    this.reveal = null;
    this.picks = [null, null];
    this.enter('tossCall', this.timings.toss, () => this.callToss(randomInt(2) ? 'odd' : 'even'));
  }

  callToss(parity) {
    this.match.parity = parity;
    this.picks = [null, null];
    this.enter('tossPick', this.timings.toss, () => this.finishToss());
  }

  finishToss() {
    const picks = this.picks.map((p) => p ?? roll());
    this.reveal = { type: 'toss', ...rules.resolveToss(this.match, picks) };
    this.enter('tossReveal', this.timings.tossReveal, () =>
      this.enter('choose', this.timings.choose, () => this.choose('bat'))
    );
  }

  choose(decision) {
    const winner = this.match.tossWinner;
    rules.startInnings(this.match, decision === 'bat' ? winner : 1 - winner);
    this.reveal = null;
    this.nextBall();
  }

  nextBall() {
    this.picks = [null, null];
    this.enter('play', this.timings.ball, () => this.resolveBall());
  }

  resolveBall() {
    const { batter } = rules.currentInnings(this.match);
    const ball = rules.playBall(this.match, this.picks[batter], this.picks[1 - batter]);
    this.reveal = { type: 'ball', ...ball };
    this.enter('ballReveal', this.timings.ballReveal, () => {
      if (!rules.inningsOver(this.match)) return this.nextBall();
      if (this.match.innings.length === 1) {
        this.reveal = null;
        return this.enter('break', this.timings.inningsBreak, () => {
          rules.startInnings(this.match, 1 - batter);
          this.nextBall();
        });
      }
      rules.finishMatch(this.match);
      this.end();
      this.broadcast();
    });
  }

  end() {
    this.clearTimer();
    this.phase = 'result';
    this.deadline = null;
    this.reveal = null;
    this.onResult(this);
  }

  // A message from a player. Anything invalid for the current phase is ignored.
  action(guestId, msg) {
    const me = this.seatOf(guestId);
    if (me === -1) return;

    if (msg.type === 'call' && this.phase === 'tossCall' && me === this.match.tossCaller) {
      if (msg.parity === 'odd' || msg.parity === 'even') this.callToss(msg.parity);
    } else if (msg.type === 'pick' && (this.phase === 'play' || this.phase === 'tossPick')) {
      if (!rules.isNumber(msg.number) || this.picks[me] !== null) return;
      this.picks[me] = msg.number;
      if (this.picks.every((p) => p !== null)) {
        if (this.phase === 'play') this.resolveBall();
        else this.finishToss();
      } else this.broadcast();
    } else if (msg.type === 'choose' && this.phase === 'choose' && me === this.match.tossWinner) {
      if (msg.decision === 'bat' || msg.decision === 'bowl') this.choose(msg.decision);
    } else if (msg.type === 'rematch' && this.phase === 'result') {
      if (this.seats.some((s) => s.gone)) return;
      this.rematch[me] = true;
      if (this.rematch.every(Boolean)) this.startMatch();
      else this.broadcast();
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

  // Each player gets their own view: the opponent's pick is never sent early.
  view(me) {
    const m = this.match;
    return {
      type: 'state',
      code: this.code,
      overs: this.overs,
      phase: this.phase,
      you: me,
      players: this.seats.map((s) => ({ name: s.guest.name, connected: s.connected, gone: !!s.gone })),
      timeLeft: this.deadline ? Math.max(0, this.deadline - Date.now()) : null,
      myPick: this.picks[me],
      opponentPicked: this.picks[1 - me] !== null,
      tossCaller: m?.tossCaller ?? null,
      parity: m?.parity ?? null,
      tossWinner: m?.tossWinner ?? null,
      innings: m?.innings ?? [],
      target: m ? rules.target(m) : null,
      reveal: this.reveal,
      result: m?.result ?? null,
      rematch: this.rematch
    };
  }

  broadcast() {
    this.seats.forEach((seat, i) => {
      if (seat.connected) seat.send(this.view(i));
    });
  }
}
