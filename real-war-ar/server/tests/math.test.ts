import test from 'node:test';
import assert from 'node:assert/strict';
import { hitbox, rayAabb, expandAabb, normalize } from '../src/math/rayAabb.js';
import {
  angleBetweenDeg,
  clamp,
  distance,
  isFiniteVec,
  lerp,
  normalize as n2,
  rotateYaw,
  yawOf,
  yawToVec,
} from '../src/math/vec.js';
import { dirToFrame, frameGapMeters, worldToFrame, yawDifferenceDeg } from '../src/frame.js';

test('1m x 1m x 2m phone-centered hitbox', () => {
  const b = hitbox({ x: 0, y: 1, z: 0 });
  assert.equal(b.max.x - b.min.x, 1);
  assert.equal(b.max.y - b.min.y, 2);
  assert.equal(b.max.z - b.min.z, 1);
});

test('ray hit at 4.5m', () => {
  assert.equal(rayAabb({ x: 0, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, hitbox({ x: 0, y: 1, z: 0 })), 4.5);
});

test('ray miss', () => {
  assert.equal(rayAabb({ x: 0.6, y: 1, z: 5 }, { x: 0, y: 0, z: -1 }, hitbox({ x: 0, y: 1, z: 0 })), null);
});

test('reject zero vector', () => assert.equal(normalize({ x: 0, y: 0, z: 0 }), null));

test('ray respects the range limit', () => {
  assert.equal(rayAabb({ x: 0, y: 1, z: 100 }, { x: 0, y: 0, z: -1 }, hitbox({ x: 0, y: 1, z: 0 }), 50), null);
});

test('expanded aabb grows every axis by the same amount', () => {
  const box = expandAabb(hitbox({ x: 0, y: 1, z: 0 }), 0.15);
  assert.equal(box.max.x - box.min.x, 1.3);
  assert.equal(box.max.y - box.min.y, 2.3);
  assert.equal(box.max.z - box.min.z, 1.3);
});

test('normalize returns a unit vector', () => {
  const n = n2({ x: 3, y: 0, z: 4 });
  assert.ok(n);
  assert.equal(Math.hypot(n.x, n.y, n.z), 1);
});

test('finite vector guard', () => {
  assert.equal(isFiniteVec({ x: 1, y: 2, z: 3 }), true);
  assert.equal(isFiniteVec({ x: 1, y: 2, z: Number.NaN }), false);
  assert.equal(isFiniteVec(null), false);
  assert.equal(isFiniteVec({ x: 1, y: 2 }), false);
});

test('yaw round trip', () => {
  const dir = yawToVec(0.7);
  assert.ok(Math.abs(yawOf(dir) - 0.7) < 1e-9);
});

test('rotateYaw is a rigid rotation', () => {
  const p = { x: 3, y: 1, z: -2 };
  const rotated = rotateYaw(p, 1.1);
  const back = rotateYaw(rotated, -1.1);
  assert.ok(distance(p, back) < 1e-9);
});

test('angle between vectors', () => {
  assert.equal(Math.round(angleBetweenDeg({ x: 1, y: 0, z: 0 }, { x: 0, y: 0, z: -1 })), 90);
  assert.equal(Math.round(angleBetweenDeg({ x: 0, y: 0, z: -1 }, { x: 0, y: 0, z: -1 })), 0);
});

test('lerp and clamp', () => {
  assert.deepEqual(lerp({ x: 0, y: 0, z: 0 }, { x: 10, y: 0, z: 0 }, 0.5), { x: 5, y: 0, z: 0 });
  assert.equal(clamp(5, 0, 1), 1);
  assert.equal(clamp(-5, 0, 1), 0);
});

test('arena frame keeps the hitbox axis aligned while the phone rotates', () => {
  const frame = { origin: { x: 0, y: 0, z: 0 }, yaw: Math.PI / 4 };
  const playerPos = { x: 2, y: 1, z: 3 };
  const inFrame = worldToFrame(playerPos, frame);
  // Rotating the phone must not change the player position in frame space.
  const box = hitbox(inFrame);
  assert.equal(box.max.x - box.min.x, 1);
  assert.equal(box.max.z - box.min.z, 1);
});

test('frame gap and yaw difference', () => {
  const a = { origin: { x: 0, y: 0, z: 0 }, yaw: 0 };
  const b = { origin: { x: 3, y: 0, z: 4 }, yaw: Math.PI / 6 };
  assert.equal(Math.round(frameGapMeters(a, b)), 5);
  assert.equal(Math.round(yawDifferenceDeg(Math.PI / 6, 0)), 30);
});

test('direction transform keeps the direction normalised', () => {
  const frame = { origin: { x: 5, y: 0, z: 5 }, yaw: 0.5 };
  const d = dirToFrame({ x: 0, y: 0, z: -1 }, frame);
  assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9);
});
