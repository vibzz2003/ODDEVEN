import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../server/match.js';

// size players a side: team 0 has seats 0..size-1, team 1 the rest.
const game = (size = 1, each = 1) => {
  const seats = (from) => Array.from({ length: size }, (_, i) => from + i);
  const m = rules.createMatch([seats(0), seats(size)], each, 0);
  rules.startInnings(m, 0);
  return m;
};
const inn = rules.currentInnings;

test('toss goes to whichever side matched the parity of the sum', () => {
  const m = game();
  m.parity = 'odd';
  assert.equal(rules.resolveToss(m, [2, 3]).winner, 0);
  assert.equal(rules.resolveToss(m, [2, 4]).winner, 1);
});

test('overs are team size x 1 or x 2', () => {
  assert.equal(game(3, 1).overs, 3);
  assert.equal(game(3, 2).overs, 6);
  assert.equal(game(4, 2).overs, 8);
});

test('the next batter walks in on a wicket; all out ends the innings', () => {
  const m = game(2);
  rules.playBall(m, 4, 1);
  assert.equal(rules.playBall(m, 3, 3).outcome, 'out');
  assert.equal(rules.batterOf(inn(m)), 1);
  assert.ok(!rules.inningsOver(m));
  assert.equal(rules.playBall(m, null, 2).outcome, 'runout');
  assert.ok(rules.inningsOver(m));
  assert.equal(inn(m).wickets, 2);
  assert.deepEqual(inn(m).scores, { 0: 4, 1: 0 });
});

test('bowlers rotate every over', () => {
  const m = game(3);
  const bowlers = [];
  while (!rules.inningsOver(m)) bowlers.push(rules.playBall(m, 1, 2).bowler);
  assert.equal(bowlers.length, 18);
  assert.deepEqual([bowlers[0], bowlers[5], bowlers[6], bowlers[12]], [3, 3, 4, 5]);
});

test('a late bowler concedes the runs', () => {
  assert.equal(rules.playBall(game(), 5, null).runs, 5);
});

test('leaving: the team carries on, and an empty team forfeits', () => {
  const m = game(3);
  for (let i = 0; i < 6; i++) rules.playBall(m, 1, 2); // seat 4 bowls next
  rules.removePlayer(m, 1, 3);
  assert.equal(rules.bowlerOf(inn(m)), 4);
  rules.removePlayer(m, 0, 0);
  assert.equal(rules.batterOf(inn(m)), 1);
  assert.equal(m.result, null);
  rules.removePlayer(m, 0, 1);
  rules.removePlayer(m, 0, 2);
  assert.deepEqual(m.result, { winner: 1, reason: 'left' });
});

test('chase ends once the target is passed; equal scores tie', () => {
  const m = game();
  rules.playBall(m, 4, 1);
  rules.startInnings(m, 1);
  rules.playBall(m, 4, 1);
  assert.ok(!rules.inningsOver(m));
  assert.equal(rules.finishMatch(m).winner, null);
  rules.playBall(m, 1, 2);
  assert.ok(rules.inningsOver(m));
  assert.equal(rules.finishMatch(m).winner, 1);
});
