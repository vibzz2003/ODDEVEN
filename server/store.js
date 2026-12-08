// Scores, history and leaderboard. Kept in memory and saved to a JSON file.
// To move to a database later, replace this class and keep the same methods.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

const HISTORY_LIMIT = 20;

export class Store {
  constructor(file = null) {
    this.file = file;
    this.players = new Map();
    if (!file) return;
    try {
      this.players = new Map(Object.entries(JSON.parse(readFileSync(file, 'utf8'))));
    } catch (err) {
      if (err.code !== 'ENOENT') console.warn(`Could not read ${file}: ${err.message}`);
    }
  }

  player(guest) {
    let p = this.players.get(guest.id);
    if (!p) {
      p = { name: guest.name, played: 0, won: 0, lost: 0, tied: 0, runs: 0, best: 0, history: [] };
      this.players.set(guest.id, p);
    }
    p.name = guest.name;
    return p;
  }

  record(guests, match) {
    const scores = [0, 1].map((seat) => match.innings.find((i) => i.batter === seat)?.runs ?? 0);
    guests.forEach((guest, seat) => {
      const p = this.player(guest);
      const { winner, reason } = match.result;
      const outcome = winner === null ? 'tied' : winner === seat ? 'won' : 'lost';
      p.played += 1;
      p[outcome] += 1;
      p.runs += scores[seat];
      p.best = Math.max(p.best, scores[seat]);
      p.history.unshift({
        opponent: guests[1 - seat].name,
        outcome,
        reason,
        runs: scores[seat],
        opponentRuns: scores[1 - seat],
        at: Date.now()
      });
      p.history.length = Math.min(p.history.length, HISTORY_LIMIT);
    });
    this.save();
  }

  stats(guestId) {
    return this.players.get(guestId) ?? null;
  }

  leaderboard(limit = 10) {
    return [...this.players.values()]
      .sort((a, b) => b.won - a.won || b.runs - a.runs)
      .slice(0, limit)
      .map(({ name, played, won, best }) => ({ name, played, won, best }));
  }

  save() {
    if (!this.file) return;
    try {
      mkdirSync(dirname(this.file), { recursive: true });
      writeFileSync(`${this.file}.tmp`, JSON.stringify(Object.fromEntries(this.players)));
      renameSync(`${this.file}.tmp`, this.file);
    } catch (err) {
      console.warn(`Could not save stats: ${err.message}`);
    }
  }
}
