import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AimSnapDetector,
  SequenceGuard,
  StrikeBook,
  TokenBucket,
  checkMovement,
  clampToMaxSpeed,
} from '../src/antiCheat.js';

test('token bucket allows the burst then throttles', () => {
  const bucket = new TokenBucket(5, 5);
  const t = 1000;
  for (let i = 0; i < 5; i++) assert.equal(bucket.tryConsume(t), true);
  assert.equal(bucket.tryConsume(t), false);
  // One second later the bucket is full again.
  assert.equal(bucket.tryConsume(t + 1000), true);
});

test('token bucket refills continuously', () => {
  const bucket = new TokenBucket(10, 10);
  assert.equal(bucket.tryConsume(0), true);
  assert.equal(bucket.tryConsume(0), true);
  assert.equal(bucket.tryConsume(500), true);
});

test('sequence guard rejects replays and out of order intents', () => {
  const guard = new SequenceGuard();
  assert.equal(guard.accept(1), true);
  assert.equal(guard.accept(2), true);
  assert.equal(guard.accept(2), false);
  assert.equal(guard.accept(1), false);
  assert.equal(guard.accept(3), true);
  assert.equal(guard.accept('x'), false);
  assert.equal(guard.accept(Number.NaN), false);
});

test('speed above 3.5 m/s is rejected', () => {
  const prev = { t: 0, position: { x: 0, y: 1, z: 0 } };
  const next = { t: 100, position: { x: 0, y: 1, z: 1 } }; // 10 m/s
  const verdict = checkMovement(prev, next);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'SPEED');
  assert.ok(verdict.speed && verdict.speed > 3.5);
});

test('walking speed is accepted', () => {
  const prev = { t: 0, position: { x: 0, y: 1, z: 0 } };
  const next = { t: 100, position: { x: 0, y: 1, z: 0.3 } }; // 3 m/s
  assert.equal(checkMovement(prev, next).ok, true);
});

test('teleport of more than 2m inside 100ms is rejected', () => {
  const prev = { t: 0, position: { x: 0, y: 1, z: 0 } };
  const next = { t: 50, position: { x: 3, y: 1, z: 0 } };
  const verdict = checkMovement(prev, next);
  assert.equal(verdict.ok, false);
  assert.equal(verdict.reason, 'TELEPORT');
});

test('positions are clamped to the maximum speed', () => {
  const prev = { t: 0, position: { x: 0, y: 1, z: 0 } };
  const next = { t: 100, position: { x: 0, y: 1, z: 10 } };
  const clamped = clampToMaxSpeed(prev, next, 3.5);
  assert.ok(Math.abs(clamped.z - 0.35) < 1e-9);
});

test('clamping keeps legitimate movement untouched', () => {
  const prev = { t: 0, position: { x: 0, y: 1, z: 0 } };
  const next = { t: 100, position: { x: 0, y: 1, z: 0.2 } };
  assert.deepEqual(clampToMaxSpeed(prev, next, 3.5), next.position);
});

test('a single aim snap is not suspicious', () => {
  const detector = new AimSnapDetector();
  detector.record({ x: 0, y: 0, z: -1 }, 1000);
  assert.equal(detector.record({ x: 1, y: 0, z: 0 }, 1020), true);
  assert.equal(detector.isSuspicious(1020), false);
});

test('repeated aim snaps are flagged', () => {
  const detector = new AimSnapDetector();
  detector.record({ x: 0, y: 0, z: -1 }, 1000);
  detector.record({ x: 1, y: 0, z: 0 }, 1010);
  detector.record({ x: 0, y: 0, z: 1 }, 1020);
  detector.record({ x: 1, y: 0, z: 0 }, 1030);
  assert.equal(detector.isSuspicious(1030), true);
});

test('slow aim changes never count as a snap', () => {
  const detector = new AimSnapDetector();
  detector.record({ x: 0, y: 0, z: -1 }, 1000);
  assert.equal(detector.record({ x: 1, y: 0, z: 0 }, 1200), false);
  assert.equal(detector.isSuspicious(1200), false);
});

test('strike book flags a player after three violations', () => {
  const book = new StrikeBook();
  book.add('movement');
  book.add('movement');
  assert.equal(book.flagged, false);
  book.add('movement');
  assert.equal(book.flagged, true);
  assert.equal(book.get('movement'), 3);
  assert.equal(book.total, 3);
});
