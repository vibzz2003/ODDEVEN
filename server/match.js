// Pure game rules. No timers, no sockets: the Room drives this.
// Teams are 0 and 1. Players are identified by their seat number in the room.

export const BALLS_PER_OVER = 6;
export const MAX_TEAM = 4;
export const OVERS_EACH = [1, 2]; // overs = team size x 1 or x 2

export const isNumber = (n) => Number.isInteger(n) && n >= 1 && n <= 6;

// squads: [[seat, ...], [seat, ...]] in batting and bowling order.
export function createMatch(squads, oversEach, tossTeam) {
  return {
    squads: squads.map((s) => [...s]),
    active: squads.map((s) => [...s]), // players who have not left
    overs: squads[0].length * oversEach,
    tossTeam,
    parity: null,
    tossWinner: null,
    innings: [],
    result: null // { winner: 0 | 1 | null, reason }
  };
}

export const captain = (match, team) => match.active[team][0];

export function resolveToss(match, picks) {
  const sum = picks[0] + picks[1]; // indexed by team
  const parity = sum % 2 === 0 ? 'even' : 'odd';
  match.tossWinner = parity === match.parity ? match.tossTeam : 1 - match.tossTeam;
  return { picks, sum, parity, winner: match.tossWinner };
}

export function startInnings(match, team) {
  match.innings.push({
    team,
    runs: 0,
    balls: 0,
    wickets: 0,
    maxWickets: match.squads[team].length,
    batters: [...match.active[team]], // batters[0] is at the crease
    bowlers: [...match.active[1 - team]],
    bowlerAt: 0,
    scores: {}, // seat -> runs
    log: []
  });
}

export const currentInnings = (match) => match.innings[match.innings.length - 1];
export const batterOf = (inn) => inn.batters[0];
export const bowlerOf = (inn) => inn.bowlers[inn.bowlerAt % inn.bowlers.length];

// Runs needed to win, only in the second innings.
export const target = (match) => (match.innings.length === 2 ? match.innings[0].runs + 1 : null);

// bat / bowl are 1..6, or null if that player ran out of time.
//   batter times out      -> run out
//   only bowler times out -> the batter's runs count
export function playBall(match, bat, bowl) {
  const inn = currentInnings(match);
  const batter = batterOf(inn);
  const bowler = bowlerOf(inn);
  let runs = 0;
  let outcome;
  if (bat === null) outcome = 'runout';
  else if (bat === bowl) outcome = 'out';
  else {
    outcome = 'runs';
    runs = bat;
  }
  inn.balls += 1;
  inn.runs += runs;
  inn.scores[batter] = (inn.scores[batter] ?? 0) + runs;
  if (outcome === 'runs') inn.log.push(runs);
  else {
    inn.log.push('W');
    inn.wickets += 1;
    inn.batters.shift(); // next player walks in
  }
  if (inn.balls % BALLS_PER_OVER === 0) inn.bowlerAt += 1;
  return { bat, bowl, outcome, runs, batter, bowler };
}

export function inningsOver(match) {
  const inn = currentInnings(match);
  const chased = target(match) !== null && inn.runs >= target(match);
  return inn.batters.length === 0 || inn.balls >= match.overs * BALLS_PER_OVER || chased;
}

// A player left. Their team carries on without them; an empty team forfeits.
export function removePlayer(match, team, seat) {
  match.active[team] = match.active[team].filter((s) => s !== seat);
  if (match.active[team].length === 0) {
    match.result = { winner: 1 - team, reason: 'left' };
    return;
  }
  const inn = currentInnings(match);
  if (!inn) return;
  if (inn.team === team) {
    inn.batters = inn.batters.filter((s) => s !== seat);
  } else {
    const i = inn.bowlers.indexOf(seat);
    if (i === -1) return;
    const at = inn.bowlerAt % inn.bowlers.length;
    inn.bowlers.splice(i, 1);
    inn.bowlerAt = i < at ? at - 1 : at;
  }
}

export function finishMatch(match) {
  const [first, second] = match.innings;
  let winner = null;
  if (second.runs > first.runs) winner = second.team;
  else if (first.runs > second.runs) winner = first.team;
  match.result = { winner, reason: winner === null ? 'tie' : 'runs' };
  return match.result;
}
