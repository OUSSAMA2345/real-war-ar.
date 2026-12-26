import test from 'node:test';
import assert from 'node:assert/strict';
import { TrackingGate } from '../src/tracking.js';

test('stable tracking keeps firing enabled', () => {
  const gate = new TrackingGate();
  for (let t = 0; t < 2000; t += 50) gate.update(t, 'OK', 16);
  assert.equal(gate.firingDisabled, false);
  assert.equal(gate.state, 'OK');
});

test('a limited session is degraded', () => {
  const gate = new TrackingGate();
  assert.equal(gate.update(0, 'DEGRADED', 16), 'DEGRADED');
});

test('a lost session is reported as lost', () => {
  const gate = new TrackingGate();
  assert.equal(gate.update(0, 'LOST', 16), 'LOST');
});

test('firing is disabled after 500ms of degraded tracking', () => {
  const gate = new TrackingGate();
  gate.update(0, 'OK', 16);
  gate.update(100, 'DEGRADED', 300);
  assert.equal(gate.firingDisabled, false);
  gate.update(600, 'DEGRADED', 300);
  assert.equal(gate.firingDisabled, true);
});

test('firing is re-enabled after 1s of stable tracking', () => {
  const gate = new TrackingGate();
  gate.update(0, 'DEGRADED', 300);
  gate.update(600, 'DEGRADED', 300);
  assert.equal(gate.firingDisabled, true);
  gate.update(700, 'OK', 16);
  assert.equal(gate.firingDisabled, true, 'still disabled right after recovery');
  gate.update(1700, 'OK', 16);
  assert.equal(gate.firingDisabled, false);
});

test('a short tracking dropout does not disable firing', () => {
  const gate = new TrackingGate();
  gate.update(0, 'OK', 16);
  gate.update(100, 'DEGRADED', 300);
  gate.update(400, 'OK', 16);
  assert.equal(gate.firingDisabled, false);
});

test('a stale pose degrades the tracking state', () => {
  const gate = new TrackingGate();
  assert.equal(gate.update(0, 'OK', 251), 'DEGRADED');
  assert.equal(gate.update(0, 'OK', 1200), 'LOST');
});
