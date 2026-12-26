import test from 'node:test';
import assert from 'node:assert/strict';
import { Harness } from './helpers.js';
import { ERROR_REASONS } from '../src/protocol.js';
import { GRENADE, MAX_HP, PICKUPS, SPAWN_PROTECTION_MS } from '../src/config.js';

const A_POS = { x: 0, y: 1, z: 5 };
const B_POS = { x: 0, y: 1, z: 0 };

function match(h: Harness, config: Record<string, unknown> = {}) {
  const a = h.add('A', 'Alpha');
  const b = h.add('B', 'Bravo');
  h.calibrate(a);
  h.calibrate(b);
  h.syncClock(a);
  h.syncClock(b);
  h.room.handle(a.id, { type: 'START', ...config });
  h.hold([a, b], [A_POS, B_POS], SPAWN_PROTECTION_MS + 100);
  h.clear();
  return { a, b };
}

function killBravo(h: Harness, a: ReturnType<Harness['add']>) {
  const close = { x: 0, y: 1, z: 3 };
  h.pose(a, close);
  h.fire(a, close, { x: 0, y: 0, z: -1 }, 'SG12');
}

test('elimination mode ends on last player alive with winner and scoreboard', () => {
  const h = new Harness();
  const { a, b } = match(h, { mode: 'ELIMINATION' });
  assert.equal(h.room.mode, 'ELIMINATION');
  killBravo(h, a);
  assert.equal(b.alive, false);
  assert.equal(b.respawnAt, 0, 'no respawn in elimination');
  assert.equal(h.room.active, false);
  assert.equal(h.room.phase, 'FINISHED');
  assert.equal(h.room.winnerId, 'A');
  const end = h.lastBroadcast('MATCH_END');
  assert.equal(end.reason, 'ELIMINATION');
  assert.equal(end.winnerName, 'Alpha');
  assert.equal(end.scoreboard[0].playerId, 'A');
  assert.equal(end.scoreboard[0].kills, 1);
  assert.ok(end.scoreboard[0].score >= 100);
  h.advance(10_000);
  h.tick();
  assert.equal(b.alive, false, 'eliminated player stays dead');
});

test('respawn mode ends at the score limit', () => {
  const h = new Harness();
  const { a } = match(h, { mode: 'RESPAWN', scoreLimit: 1 });
  killBravo(h, a);
  assert.equal(h.room.active, false);
  assert.equal(h.lastBroadcast('MATCH_END')?.reason, 'SCORE_LIMIT');
  assert.equal(h.room.winnerId, 'A');
});

test('match timer ends the match and highest score wins', () => {
  const h = new Harness();
  const { a, b } = match(h, { mode: 'RESPAWN', durationMs: 10_000, scoreLimit: 99 });
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  assert.equal(b.hp, MAX_HP - 22);
  assert.ok(h.room.matchPublic().remainingMs > 0);
  h.advance(10_001);
  h.tick();
  assert.equal(h.room.active, false);
  assert.equal(h.lastBroadcast('MATCH_END')?.reason, 'TIME');
  assert.equal(h.room.winnerId, 'A');
  assert.equal(h.room.scoreboard()[0].damageDealt, 22);
});

test('scoreboard is broadcast and sorted by score', () => {
  const h = new Harness();
  const { a } = match(h);
  h.fire(a, A_POS, { x: 0, y: 0, z: -1 });
  const board = h.lastBroadcast('SCOREBOARD');
  assert.equal(board.scoreboard[0].playerId, 'A');
  assert.equal(board.scoreboard[0].score, 22);
  assert.equal(board.match.mode, 'RESPAWN');
});

test('health pickup heals, is consumed and respawns', () => {
  const h = new Harness();
  const { b } = match(h);
  b.hp = 50;
  const pickup = h.room.pickups.find((p) => p.id === 'health-1')!;
  assert.deepEqual(pickup.position, { x: 0, y: 1, z: 3 });
  b.position = { ...pickup.position };
  h.tick();
  assert.equal(b.hp, 50 + PICKUPS.HEALTH_AMOUNT);
  assert.equal(pickup.available, false);
  assert.equal(h.lastBroadcast('PICKUP_TAKEN')?.kind, 'HEALTH');
  b.position = { ...B_POS };
  h.advance(PICKUPS.RESPAWN_MS + 10);
  h.tick();
  assert.equal(pickup.available, true);
  assert.equal(h.lastBroadcast('PICKUP_SPAWNED')?.pickup.id, 'health-1');
});

test('health pickup is not consumed at full health and heals capped', () => {
  const h = new Harness();
  const { b } = match(h);
  const pickup = h.room.pickups.find((p) => p.id === 'health-1')!;
  b.position = { ...pickup.position };
  h.tick();
  assert.equal(pickup.available, true);
  b.hp = MAX_HP - 5;
  h.tick();
  assert.equal(b.hp, MAX_HP);
  assert.equal(pickup.available, false);
});

test('ammo pickup refills every magazine and clears reload', () => {
  const h = new Harness();
  const { a } = match(h);
  a.ammo.AR7 = 2;
  a.ammo.SG12 = 0;
  a.reloadWeapon = 'AR7';
  const pickup = h.room.pickups.find((p) => p.id === 'ammo-1')!;
  a.position = { ...pickup.position };
  h.tick();
  assert.equal(a.ammo.AR7, 30);
  assert.equal(a.ammo.SG12, 6);
  assert.equal(a.reloadWeapon, null);
  assert.equal(h.lastBroadcast('PICKUP_TAKEN')?.kind, 'AMMO');
});

test('grenade explodes server-side with falloff damage and cooldown', () => {
  const h = new Harness();
  const { a, b } = match(h);
  const throwGrenade = () =>
    h.room.handle(a.id, {
      type: 'THROW_GRENADE',
      seq: h.nextSeq(a.id),
      t: h.now,
      origin: A_POS,
      direction: { x: 0, y: 0, z: -1 },
    });
  throwGrenade();
  const thrown = h.lastBroadcast('GRENADE_THROWN');
  assert.deepEqual(thrown.position, { x: 0, y: 1, z: -1 });
  assert.equal(thrown.cooldownEndsAt, h.now + GRENADE.COOLDOWN_MS);
  h.clear();
  throwGrenade();
  assert.equal(h.lastTo('A', 'ERROR')?.reason, ERROR_REASONS.GRENADE_COOLDOWN);
  h.advance(GRENADE.FUSE_MS + 10);
  h.tick();
  const exploded = h.lastBroadcast('GRENADE_EXPLODED');
  assert.equal(exploded.hits.length, 1);
  assert.equal(exploded.hits[0].playerId, 'B');
  assert.equal(exploded.hits[0].damage, 43); // 60 * (1 - 1/3.5), rounded
  assert.equal(b.hp, MAX_HP - 43);
  assert.equal(a.damageDealt, 43);
});

test('grenade kill counts on the scoreboard and can end elimination', () => {
  const h = new Harness();
  const { a, b } = match(h, { mode: 'ELIMINATION' });
  b.hp = 30;
  h.room.handle(a.id, {
    type: 'THROW_GRENADE',
    seq: h.nextSeq(a.id),
    t: h.now,
    origin: A_POS,
    direction: { x: 0, y: 0, z: -1 },
  });
  h.advance(GRENADE.FUSE_MS + 10);
  h.tick();
  assert.equal(b.alive, false);
  assert.equal(a.kills, 1);
  assert.equal(h.lastBroadcast('DEATH')?.weapon, 'GRENADE');
  assert.equal(h.lastBroadcast('MATCH_END')?.winnerId, 'A');
});

test('restarting after match end resets score, health and timer', () => {
  const h = new Harness();
  const { a, b } = match(h, { mode: 'ELIMINATION', durationMs: 60_000 });
  killBravo(h, a);
  assert.equal(h.room.phase, 'FINISHED');
  h.room.handle(a.id, { type: 'START', mode: 'RESPAWN' });
  assert.equal(h.room.active, true);
  assert.equal(h.room.phase, 'ACTIVE');
  assert.equal(h.room.mode, 'RESPAWN');
  assert.equal(a.kills, 0);
  assert.equal(b.alive, true);
  assert.equal(b.hp, MAX_HP);
  assert.ok(h.room.matchPublic().remainingMs > 59_000);
  assert.ok(h.lastBroadcast('MATCH_START'));
});
