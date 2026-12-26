import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WEAPONS,
  WEAPON_IDS,
  applySpread,
  damageAtRange,
  fireIntervalMs,
  isWeaponId,
  pelletDirections,
  spreadDeg,
} from '../src/weapons.js';
import { mulberry32 } from '../src/rng.js';

test('the four weapons match the design sheet', () => {
  assert.deepEqual(WEAPON_IDS, ['AR7', 'SMG9', 'SG12', 'LR50']);

  const ar = WEAPONS.AR7;
  assert.equal(ar.damage, 22);
  assert.equal(ar.headDamage, 33);
  assert.equal(ar.rpm, 600);
  assert.equal(ar.magazine, 30);
  assert.equal(ar.reloadMs, 1800);
  assert.equal(ar.effectiveRangeM, 25);
  assert.equal(ar.maxRangeM, 80);
  assert.equal(ar.spreadHipDeg, 1.8);
  assert.equal(ar.spreadAdsDeg, 0.6);

  const smg = WEAPONS.SMG9;
  assert.equal(smg.damage, 14);
  assert.equal(smg.headDamage, 21);
  assert.equal(smg.rpm, 900);
  assert.equal(smg.magazine, 40);
  assert.equal(smg.reloadMs, 1600);
  assert.equal(smg.effectiveRangeM, 8);
  assert.equal(smg.maxRangeM, 30);
  assert.equal(smg.spreadHipDeg, 2.5);
  assert.equal(smg.spreadAdsDeg, 1.0);

  const sg = WEAPONS.SG12;
  assert.equal(sg.damage, 13);
  assert.equal(sg.pellets, 8);
  assert.equal(sg.rpm, 70);
  assert.equal(smg.magazine, 40);
  assert.equal(sg.magazine, 6);
  assert.equal(sg.reloadMs, 2800);
  assert.equal(sg.effectiveRangeM, 5);
  assert.equal(sg.maxRangeM, 20);
  assert.equal(sg.spreadHipDeg, 4.0);
  assert.equal(sg.spreadAdsDeg, 3.0);

  const lr = WEAPONS.LR50;
  assert.equal(lr.damage, 85);
  assert.equal(lr.headDamage, 150);
  assert.equal(lr.rpm, 45);
  assert.equal(lr.magazine, 5);
  assert.equal(lr.reloadMs, 2600);
  assert.equal(lr.effectiveRangeM, 120);
  assert.equal(lr.maxRangeM, 250);
  assert.equal(lr.spreadHipDeg, 5.0);
  assert.equal(lr.spreadAdsDeg, 0.15);
});

test('weapon id guard', () => {
  assert.equal(isWeaponId('AR7'), true);
  assert.equal(isWeaponId('M4'), false);
  assert.equal(isWeaponId(7), false);
});

test('fire interval matches the rate of fire with 10% tolerance', () => {
  assert.equal(Math.round(fireIntervalMs(WEAPONS.AR7)), 90); // 100ms * 0.9
  assert.equal(Math.round(fireIntervalMs(WEAPONS.SMG9)), 60); // 66.6ms * 0.9
  assert.equal(Math.round(fireIntervalMs(WEAPONS.SG12)), 771); // 857ms * 0.9
  assert.equal(Math.round(fireIntervalMs(WEAPONS.LR50)), 1200); // 1333ms * 0.9
});

test('damage is full inside the effective range', () => {
  assert.equal(damageAtRange(WEAPONS.AR7, 5, false), 22);
  assert.equal(damageAtRange(WEAPONS.AR7, 25, false), 22);
  assert.equal(damageAtRange(WEAPONS.AR7, 25, true), 33);
});

test('damage falls off linearly to the floor at maximum range', () => {
  const half = damageAtRange(WEAPONS.AR7, (25 + 80) / 2, false);
  assert.equal(half, 17); // 22 * 0.75 -> 16.5 rounded up
  assert.equal(damageAtRange(WEAPONS.AR7, 80, false), 11); // 50% of 22
  assert.equal(damageAtRange(WEAPONS.AR7, 81, false), 0);
});

test('shotgun pellets scale the damage', () => {
  const perPellet = damageAtRange(WEAPONS.SG12, 2, false);
  assert.equal(perPellet, 13);
  assert.equal(perPellet * WEAPONS.SG12.pellets, 104);
});

test('sniper keeps its damage far outside other weapons range', () => {
  assert.equal(damageAtRange(WEAPONS.LR50, 100, false), 85);
  assert.equal(damageAtRange(WEAPONS.LR50, 200, false), 59);
  assert.equal(damageAtRange(WEAPONS.LR50, 260, false), 0);
  assert.equal(damageAtRange(WEAPONS.LR50, 100, true), 150);
});

test('spread angle depends on the aim mode', () => {
  assert.equal(spreadDeg(WEAPONS.AR7, false), 1.8);
  assert.equal(spreadDeg(WEAPONS.AR7, true), 0.6);
  assert.equal(spreadDeg(WEAPONS.LR50, true), 0.15);
});

test('spread stays inside the configured cone', () => {
  const rng = mulberry32(7);
  const dir = { x: 0, y: 0, z: -1 };
  for (let i = 0; i < 500; i++) {
    const spread = applySpread(dir, 5, rng);
    assert.ok(spread);
    const angle = (Math.acos(-spread.z) * 180) / Math.PI;
    assert.ok(angle <= 5.2, `angle ${angle} exceeded the cone`);
  }
});

test('no spread keeps the direction exact', () => {
  const rng = mulberry32(7);
  const dir = { x: 0, y: 0, z: -1 };
  assert.deepEqual(applySpread(dir, 0, rng), dir);
});

test('pellet count follows the weapon', () => {
  const rng = mulberry32(3);
  assert.equal(pelletDirections({ x: 0, y: 0, z: -1 }, WEAPONS.AR7, false, rng).length, 1);
  assert.equal(pelletDirections({ x: 0, y: 0, z: -1 }, WEAPONS.SG12, false, rng).length, 8);
});
