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

  // guests is indexed by seat; match.squads says who played on which team.
  record(guests, match) {
    const { winner, reason } = match.result;
    const total = (team) => match.innings.find((i) => i.team === team)?.runs ?? 0;
    match.squads.forEach((squad, team) => {
      for (const seat of squad) {
        const left = !match.active[team].includes(seat);
        const outcome = left ? 'lost' : winner === null ? 'tied' : winner === team ? 'won' : 'lost';
        const runs = match.innings.find((i) => i.team === team)?.scores[seat] ?? 0;
        const p = this.player(guests[seat]);
        p.played += 1;
        p[outcome] += 1;
        p.runs += runs;
        p.best = Math.max(p.best, runs);
        p.history.unshift({
          opponent: match.squads[1 - team].map((s) => guests[s].name).join(', '),
          outcome,
          reason,
          runs: total(team),
          opponentRuns: total(1 - team),
          at: Date.now()
        });
        p.history.length = Math.min(p.history.length, HISTORY_LIMIT);
      }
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
