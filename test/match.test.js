import test from 'node:test';
import assert from 'node:assert/strict';
import * as rules from '../server/match.js';

const innings = (overs = 1) => {
  const m = rules.createMatch(overs, 0);
  rules.startInnings(m, 0);
  return m;
};

test('toss goes to whoever matched the parity of the sum', () => {
  const m = rules.createMatch(1, 0);
  m.parity = 'odd';
  assert.equal(rules.resolveToss(m, [2, 3]).winner, 0);
  assert.equal(rules.resolveToss(m, [2, 4]).winner, 1);
});

test('different numbers score the batter number, same number is out', () => {
  const m = innings();
  assert.equal(rules.playBall(m, 4, 2).runs, 4);
  assert.equal(rules.playBall(m, 3, 3).outcome, 'out');
  assert.equal(rules.currentInnings(m).runs, 4);
  assert.ok(rules.inningsOver(m));
});

test('timeouts: batter is run out, a late bowler concedes the runs', () => {
  assert.equal(rules.playBall(innings(), null, 2).outcome, 'runout');
  assert.equal(rules.playBall(innings(), 5, null).runs, 5);
  assert.equal(rules.playBall(innings(), null, null).outcome, 'runout');
});

test('innings ends when the overs are used up', () => {
  const m = innings();
  for (let i = 0; i < 5; i++) rules.playBall(m, 1, 2);
  assert.ok(!rules.inningsOver(m));
  rules.playBall(m, 1, 2);
  assert.ok(rules.inningsOver(m));
});

test('chase ends once the target is passed; equal scores tie', () => {
  const m = innings();
  rules.playBall(m, 4, 1);
  rules.startInnings(m, 1);
  rules.playBall(m, 4, 1);
  assert.ok(!rules.inningsOver(m));
  assert.equal(rules.finishMatch(m).winner, null);
  rules.playBall(m, 1, 2);
  assert.ok(rules.inningsOver(m));
  assert.equal(rules.finishMatch(m).winner, 1);
});
