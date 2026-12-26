import test from 'node:test';
import assert from 'node:assert/strict';
import { ClockEstimator } from '../src/clock.js';

test('the clock estimator derives the offset from a round trip', () => {
  const clock = new ClockEstimator();
  // The server pinged at 1000, the client answered at 1030 (client clock) and
  // the answer arrived at 1060.
  const sample = clock.update(1030, 1000, 1060);
  assert.ok(sample);
  assert.equal(sample.rttMs, 60);
  assert.equal(sample.deltaMs, 0); // 1000 + 30 - 1030
  assert.equal(clock.hasSample, true);
});

test('a client clock ahead of the server is corrected', () => {
  const clock = new ClockEstimator();
  // The client clock runs 500ms ahead, the round trip was instantaneous.
  clock.update(1500, 1000, 1000);
  assert.equal(clock.deltaMs, -500);
  assert.equal(clock.toServerTime(1500), 1000);
});

test('half of the round trip is attributed to the network', () => {
  const clock = new ClockEstimator();
  // 10ms round trip: the client reading was taken 5ms after the ping.
  clock.update(1500, 1000, 1010);
  assert.equal(clock.deltaMs, -495);
});

test('samples without a round trip still correct the clock', () => {
  const clock = new ClockEstimator();
  clock.update(2000, 1000, 1000);
  assert.equal(clock.deltaMs, -1000);
  assert.equal(clock.toServerTime(2000), 1000);
});

test('broken samples are ignored', () => {
  const clock = new ClockEstimator();
  assert.equal(clock.update(Number.NaN, 1000, 1000), null);
  assert.equal(clock.hasSample, false);
});

test('the clock age is reported', () => {
  const clock = new ClockEstimator();
  assert.equal(clock.age(1000), Number.POSITIVE_INFINITY);
  clock.update(1000, 1000, 1000);
  assert.equal(clock.age(1500), 500);
});
