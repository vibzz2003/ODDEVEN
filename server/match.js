// Pure game rules. No timers, no sockets: the Room drives this.
// Players are seats 0 and 1.

export const BALLS_PER_OVER = 6;
export const OVER_OPTIONS = [1, 2, 5];

export const isNumber = (n) => Number.isInteger(n) && n >= 1 && n <= 6;

export function createMatch(overs, tossCaller) {
  return {
    overs,
    tossCaller,
    parity: null,
    tossWinner: null,
    innings: [], // { batter, runs, balls, out, log }
    result: null // { winner: 0 | 1 | null, reason }
  };
}

export function resolveToss(match, picks) {
  const sum = picks[0] + picks[1];
  const actual = sum % 2 === 0 ? 'even' : 'odd';
  match.tossWinner = actual === match.parity ? match.tossCaller : 1 - match.tossCaller;
  return { picks, sum, parity: actual, winner: match.tossWinner };
}

export function startInnings(match, batter) {
  match.innings.push({ batter, runs: 0, balls: 0, out: false, log: [] });
}

export const currentInnings = (match) => match.innings[match.innings.length - 1];

// Runs needed to win, only in the second innings.
export const target = (match) => (match.innings.length === 2 ? match.innings[0].runs + 1 : null);

// bat / bowl are 1..6, or null if that player ran out of time.
//   batter times out      -> run out
//   only bowler times out -> no-ball style: the batter's runs count
export function playBall(match, bat, bowl) {
  const inn = currentInnings(match);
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
  inn.out = outcome !== 'runs';
  inn.log.push(inn.out ? 'W' : runs);
  return { bat, bowl, outcome, runs };
}

export function inningsOver(match) {
  const inn = currentInnings(match);
  const chased = target(match) !== null && inn.runs >= target(match);
  return inn.out || inn.balls >= match.overs * BALLS_PER_OVER || chased;
}

export function finishMatch(match) {
  const [first, second] = match.innings;
  let winner = null;
  if (second.runs > first.runs) winner = second.batter;
  else if (first.runs > second.runs) winner = first.batter;
  match.result = { winner, reason: winner === null ? 'tie' : 'runs' };
  return match.result;
}
