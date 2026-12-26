import test from 'node:test';
import assert from 'node:assert/strict';
import { Harness, dirTo } from './helpers.js';
import { ERROR_REASONS } from '../src/protocol.js';
import { MAX_HP, RESPAWN_DELAY_MS, SPAWN_PROTECTION_MS } from '../src/config.js';

const A_POS = { x: 0, y: 1, z: 5 };
const B_POS = { x: 0, y: 1, z: 0 };

/** Two players, calibrated, match running and spawn protection expired. */
function match(h: Harness) {
  const a = h.add('A', 'Alpha');
  const b = h.add('B', 'Bravo');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  h.hold([a, b], [A_POS, B_POS], SPAWN_PROTECTION_MS + 100);
  h.clear();
  return { a, b };
}

test('a shot before the match starts is rejected', () => {
  const h = new Harness();
  const a = h.add('A');
  h.calibrate(a);
  h.syncClock(a);
  h.pose(a, A_POS);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.MATCH_NOT_ACTIVE);
});

test('a shot without calibration is rejected', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  h.hold([a, b], [A_POS, B_POS], SPAWN_PROTECTION_MS + 100);
  // The player never finished the calibration flow.
  a.calibration = null;
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.NOT_CALIBRATED);
});

test('a body hit removes exactly the weapon damage', () => {
  const h = new Harness();
  const { a, b } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(b.hp, MAX_HP - 22);
  const shot = h.lastBroadcast('SHOT');
  assert.equal(shot.result, 'HIT');
  assert.equal(shot.damage, 22);
  assert.equal(shot.victimId, 'B');
  assert.equal(shot.headshot, false);
  const damage = h.lastTo('B', 'DAMAGE');
  assert.equal(damage.damage, 22);
  assert.equal(damage.hp, MAX_HP - 22);
});

test('a head hit removes the head damage', () => {
  const h = new Harness();
  const { a, b } = match(h);
  const headTarget = { x: 0, y: 1.8, z: 0 };
  h.fire(a, A_POS, dirTo(A_POS, headTarget));
  assert.equal(b.hp, MAX_HP - 33);
  const shot = h.lastBroadcast('SHOT');
  assert.equal(shot.headshot, true);
  assert.equal(shot.damage, 33);
});

test('damage falls off with distance', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  const far = { x: 0, y: 1, z: 55 };
  h.hold([a, b], [far, B_POS], SPAWN_PROTECTION_MS + 100);
  h.clear();
  h.fire(a, far, { x: 0, y: 0, z: -1 });
  assert.equal(b.hp, MAX_HP - 16); // 22 * 0.73 falloff
});

test('shots beyond the maximum range never connect', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  const far = { x: 0, y: 1, z: 120 };
  h.hold([a, b], [far, B_POS], SPAWN_PROTECTION_MS + 100);
  h.clear();
  h.fire(a, far, { x: 0, y: 0, z: -1 });
  assert.equal(b.hp, MAX_HP);
  assert.equal(h.lastBroadcast('SHOT')?.result, 'MISS');
});

test('the shotgun kills with a full magazine', () => {
  const h = new Harness();
  const { a, b } = match(h);
  const close = { x: 0, y: 1, z: 3 };
  h.pose(a, close);
  h.fire(a, close, { x: 0, y: 0, z: -1 }, 'SG12');
  assert.equal(b.hp, 0);
  assert.equal(b.alive, false);
  const shot = h.lastBroadcast('SHOT');
  assert.equal(shot.result, 'KILL');
  assert.equal(h.lastBroadcast('DEATH')?.victimId, 'B');
  assert.equal(a.kills, 1);
  assert.equal(b.deaths, 1);
});

test('ammo is consumed and the fire rate is enforced', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(a.ammo.AR7, 29);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.FIRE_RATE);
  assert.equal(a.ammo.AR7, 29);
});

test('firing while reloading is rejected', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 }); // consumes one round
  h.room.handle(a.id, { type: 'RELOAD' });
  assert.equal(a.reloadWeapon, 'AR7');
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.RELOADING);
});

test('the magazine is refilled when the reload completes', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(a.ammo.AR7, 29);
  h.room.handle(a.id, { type: 'RELOAD' });
  assert.equal(h.lastBroadcast('RELOAD_START')?.durationMs, 1800);
  h.advance(1700);
  h.tick();
  assert.equal(a.ammo.AR7, 29, 'magazine is still empty before the reload ends');
  h.advance(200);
  h.tick();
  assert.equal(a.ammo.AR7, 30);
  assert.equal(h.lastBroadcast('RELOAD_END')?.weapon, 'AR7');
});

test('an empty magazine cannot fire', () => {
  const h = new Harness();
  const { a } = match(h);
  for (let i = 0; i < 30; i++) {
    h.advance(100);
    h.pose(a, A_POS);
    h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  }
  assert.equal(a.ammo.AR7, 0);
  h.advance(100);
  h.pose(a, A_POS);
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.NO_AMMO);
});

test('a replayed fire sequence is rejected', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  const seq = a.shotGuard.lastSeq;
  h.room.handle(a.id, {
    type: 'FIRE',
    seq,
    weapon: 'AR7',
    t: h.now,
    origin: A_POS,
    direction: { x: 0, y: 0, z: -1 },
  });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.REPLAY_DETECTED);
  assert.equal(a.strikes.get('replay'), 1);
});

test('a shot origin far away from the last pose is rejected', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, { x: 3, y: 1, z: 5 }, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.ORIGIN_IMPLAUSIBLE);
  assert.equal(a.strikes.get('origin'), 1);
});

test('a shot origin inside the plausibility radius is accepted', () => {
  const h = new Harness();
  const { a } = match(h);
  h.clear();
  h.fire(a, { x: 0.3, y: 1.05, z: 5.2 }, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR'), undefined);
});

test('firing is disabled when the tracking degrades', () => {
  const h = new Harness();
  const { a } = match(h);
  // The phone stops sending poses: the server sees a stale pose.
  h.advance(400);
  h.tick(3);
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.FIRING_DISABLED_TRACKING);
});

test('a shot with an unsynced clock is rejected', () => {
  const h = new Harness();
  const { a } = match(h);
  a.clock.hasSample = false;
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.CLOCK_UNSYNCED);
});

test('a shot with a timestamp outside the rewind window is rejected', () => {
  const h = new Harness();
  const { a } = match(h);
  h.clear();
  h.room.handle(a.id, {
    type: 'FIRE',
    seq: 9999,
    weapon: 'AR7',
    t: h.now - 5000,
    origin: A_POS,
    direction: { x: 0, y: 0, z: -1 },
  });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.TIMESTAMP_OUT_OF_RANGE);
});

test('lag compensation rewinds the target to the moment of the shot', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  h.hold([a, b], [A_POS, B_POS], SPAWN_PROTECTION_MS + 100);
  // The target walks 3 m/s to the right for one second.
  for (let i = 1; i <= 10; i++) {
    h.advance(100);
    h.pose(a, A_POS);
    h.pose(b, { x: 0.3 * i, y: 1, z: 0 });
  }
  assert.ok(b.position.x > 2.5, 'the target moved away');
  h.clear();
  // The shot was taken one second ago, when the target still stood at x = 0.
  h.room.handle(a.id, {
    type: 'FIRE',
    seq: 5000,
    weapon: 'AR7',
    t: h.now - 1000,
    origin: A_POS,
    direction: { x: 0, y: 0, z: -1 },
  });
  const shot = h.lastBroadcast('SHOT');
  assert.equal(shot.result, 'HIT', 'the rewound position was hit');
  assert.equal(b.hp, MAX_HP - 22);
});

test('a dead player respawns after three seconds with spawn protection', () => {
  const h = new Harness();
  const { a, b } = match(h);
  const close = { x: 0, y: 1, z: 3 };
  h.pose(a, close);
  h.fire(a, close, { x: 0, y: 0, z: -1 }, 'SG12');
  assert.equal(b.alive, false);
  assert.equal(b.respawnAt, h.now + RESPAWN_DELAY_MS);
  h.advance(RESPAWN_DELAY_MS + 10);
  h.tick();
  assert.equal(b.alive, true);
  assert.equal(b.hp, MAX_HP);
  assert.ok(b.protectedUntil >= h.now + SPAWN_PROTECTION_MS - 20);
  assert.equal(h.lastBroadcast('RESPAWN')?.playerId, 'B');
});

test('spawn protection absorbs damage', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  h.hold([a, b], [A_POS, B_POS], 100);
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(b.hp, MAX_HP);
  assert.equal(h.lastBroadcast('SHOT')?.result, 'PROTECTED');
});

test('the room refuses to start with a single player', () => {
  const h = new Harness();
  const a = h.add('A');
  h.calibrate(a);
  h.room.handle(a.id, { type: 'START' });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.NOT_ENOUGH_PLAYERS);
  assert.equal(h.room.active, false);
});

test('the room refuses to start without two calibrations', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.room.handle(a.id, { type: 'START' });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.NOT_CALIBRATED);
});

test('a calibration from a different marker is rejected', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.clear();
  h.calibrate(b, { x: 500, y: 0, z: 500 });
  assert.equal(h.lastTo('B', 'ERROR')?.reason, ERROR_REASONS.FRAME_MISMATCH);
  assert.equal(b.calibration, null);
});

test('the arena frame is broadcast to the room', () => {
  const h = new Harness();
  const a = h.add('A');
  h.calibrate(a, { x: 3, y: 0, z: -2 }, 0.5);
  const frame = h.lastBroadcast('ARENA_FRAME');
  assert.equal(frame.origin.x, 3);
  assert.equal(frame.origin.z, -2);
  assert.equal(frame.yaw, 0.5);
});

test('impossible movement is clamped and flagged', () => {
  const h = new Harness();
  const a = h.add('A');
  h.calibrate(a);
  h.syncClock(a);
  h.pose(a, { x: 0, y: 1, z: 0 });
  h.advance(100);
  h.pose(a, { x: 0, y: 1, z: 25 });
  assert.ok(a.position.z <= 3.6, `position was not clamped: ${a.position.z}`);
  assert.equal(a.strikes.get('movement'), 1);
});

test('repeated aim snaps lock the trigger', () => {
  const h = new Harness();
  const a = h.add('A');
  const b = h.add('B');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START' });
  h.hold([a, b], [A_POS, B_POS], SPAWN_PROTECTION_MS + 100);
  const dirs = [
    { x: 0, y: 0, z: -1 },
    { x: 1, y: 0, z: 0 },
    { x: 0, y: 0, z: 1 },
    { x: 1, y: 0, z: 0 },
  ];
  for (const dir of dirs) {
    h.advance(40);
    h.pose(a, A_POS, dir);
  }
  assert.ok(a.strikes.get('aimbot') >= 1, 'the aim snap was not recorded');
  assert.equal(a.tracking.firingDisabled, true);
  h.clear();
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.FIRING_DISABLED_TRACKING);
});

test('weapon switching is broadcast and keeps per weapon ammo', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(a.ammo.AR7, 29);
  h.room.handle(a.id, { type: 'SWITCH_WEAPON', weapon: 'LR50' });
  assert.equal(a.weapon, 'LR50');
  assert.equal(a.ammo.LR50, 5);
  assert.equal(h.lastBroadcast('WEAPON_CHANGED')?.weapon, 'LR50');
});

test('the state snapshot exposes the public player list', () => {
  const h = new Harness();
  match(h);
  h.tick();
  const state = h.lastBroadcast('STATE');
  assert.equal(state.players.length, 2);
  const alpha = state.players.find((p: any) => p.id === 'A');
  assert.equal(alpha.hp, MAX_HP);
  assert.equal(alpha.calibrated, true);
  assert.equal(alpha.weapon, 'AR7');
  assert.equal(alpha.magazine, 30);
});

test('leaving the room removes the player', () => {
  const h = new Harness();
  const { a } = match(h);
  h.room.removePlayer(a.id);
  assert.equal(h.room.players.size, 1);
});
