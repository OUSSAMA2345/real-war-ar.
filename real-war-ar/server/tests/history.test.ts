import test from 'node:test';
import assert from 'node:assert/strict';
import { PoseHistory } from '../src/history.js';

test('history interpolates between two samples', () => {
  const history = new PoseHistory(2000, 15);
  history.push(1000, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
  history.push(1100, { x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: -1 });
  const sample = history.sampleAt(1050);
  assert.ok(sample);
  assert.equal(sample.position.z, 5);
});

test('history clamps outside of the known window', () => {
  const history = new PoseHistory(2000, 15);
  history.push(1000, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
  history.push(1100, { x: 0, y: 1, z: 10 }, { x: 0, y: 0, z: -1 });
  assert.equal(history.sampleAt(900)?.position.z, 0);
  assert.equal(history.sampleAt(5000)?.position.z, 10);
});

test('history drops samples older than the rewind window', () => {
  const history = new PoseHistory(2000, 15);
  history.push(1000, { x: 0, y: 1, z: 0 }, { x: 0, y: 0, z: -1 });
  history.push(4000, { x: 0, y: 1, z: 1 }, { x: 0, y: 0, z: -1 });
  assert.equal(history.length, 1);
  assert.equal(history.sampleAt(1500)?.position.z, 1);
});

test('history ignores out of order samples', () => {
  const history = new PoseHistory(2000, 15);
  history.push(2000, { x: 0, y: 1, z: 2 }, { x: 0, y: 0, z: -1 });
  history.push(1000, { x: 0, y: 1, z: 99 }, { x: 0, y: 0, z: -1 });
  assert.equal(history.length, 1);
  assert.equal(history.latest?.position.z, 2);
});

test('history keeps 15Hz of samples for two seconds', () => {
  const history = new PoseHistory(2000, 15);
  for (let i = 0; i < 60; i++) {
    history.push(1000 + i * (1000 / 15), { x: 0, y: 1, z: i / 10 }, { x: 0, y: 0, z: -1 });
  }
  assert.ok(history.length <= history.capacity);
  assert.ok(history.length >= 29);
});

test('empty history returns null', () => {
  assert.equal(new PoseHistory().sampleAt(1000), null);
});
