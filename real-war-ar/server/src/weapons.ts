import { clamp, cross, degToRad, normalize, scale, type Vec3 } from './math/vec.js';
import { sampleDisc, type Rng } from './rng.js';

export type WeaponId = 'AR7' | 'SMG9' | 'SG12' | 'LR50';

export interface WeaponSpec {
  id: WeaponId;
  /** Display name, original design, no third party branding. */
  name: string;
  shortName: string;
  /** Damage per bullet (per pellet for the shotgun). */
  damage: number;
  /** Damage when the head band is hit. */
  headDamage: number;
  /** Projectiles per trigger pull. */
  pellets: number;
  /** Rounds per minute. */
  rpm: number;
  /** Magazine capacity. */
  magazine: number;
  /** Reload duration in ms. */
  reloadMs: number;
  /** Full damage up to this range (m). */
  effectiveRangeM: number;
  /** No damage beyond this range (m). */
  maxRangeM: number;
  /** Cone half angle in degrees while hip firing. */
  spreadHipDeg: number;
  /** Cone half angle in degrees while aiming down sights. */
  spreadAdsDeg: number;
  /** Damage multiplier kept at maximum range. */
  falloffFloor: number;
  /** Fully automatic weapons keep firing while the trigger is held. */
  automatic: boolean;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  AR7: {
    id: 'AR7',
    name: 'AR-7 Lancer',
    shortName: 'AR-7',
    damage: 22,
    headDamage: 33,
    pellets: 1,
    rpm: 600,
    magazine: 30,
    reloadMs: 1800,
    effectiveRangeM: 25,
    maxRangeM: 80,
    spreadHipDeg: 1.8,
    spreadAdsDeg: 0.6,
    falloffFloor: 0.5,
    automatic: true,
  },
  SMG9: {
    id: 'SMG9',
    name: 'SMG-9 Wasp',
    shortName: 'SMG-9',
    damage: 14,
    headDamage: 21,
    pellets: 1,
    rpm: 900,
    magazine: 40,
    reloadMs: 1600,
    effectiveRangeM: 8,
    maxRangeM: 30,
    spreadHipDeg: 2.5,
    spreadAdsDeg: 1.0,
    falloffFloor: 0.5,
    automatic: true,
  },
  SG12: {
    id: 'SG12',
    name: 'SG-12 Breacher',
    shortName: 'SG-12',
    damage: 13,
    headDamage: 19,
    pellets: 8,
    rpm: 70,
    magazine: 6,
    reloadMs: 2800,
    effectiveRangeM: 5,
    maxRangeM: 20,
    spreadHipDeg: 4.0,
    spreadAdsDeg: 3.0,
    falloffFloor: 0.5,
    automatic: false,
  },
  LR50: {
    id: 'LR50',
    name: 'LR-50 Longbow',
    shortName: 'LR-50',
    damage: 85,
    headDamage: 150,
    pellets: 1,
    rpm: 45,
    magazine: 5,
    reloadMs: 2600,
    effectiveRangeM: 120,
    maxRangeM: 250,
    spreadHipDeg: 5.0,
    spreadAdsDeg: 0.15,
    falloffFloor: 0.5,
    automatic: false,
  },
};

export const WEAPON_IDS: WeaponId[] = ['AR7', 'SMG9', 'SG12', 'LR50'];

export function isWeaponId(v: unknown): v is WeaponId {
  return typeof v === 'string' && (WEAPON_IDS as string[]).includes(v);
}

export function getWeapon(id: WeaponId): WeaponSpec {
  return WEAPONS[id];
}

/** Minimum milliseconds between two shots of the same weapon (10% tolerance). */
export function fireIntervalMs(spec: WeaponSpec, tolerance = 0.1): number {
  return (60_000 / spec.rpm) * (1 - tolerance);
}

/** Damage of a single projectile at the given distance. */
export function damageAtRange(spec: WeaponSpec, distanceM: number, headshot: boolean): number {
  if (distanceM < 0 || distanceM > spec.maxRangeM) return 0;
  const base = headshot ? spec.headDamage : spec.damage;
  const span = Math.max(1e-6, spec.maxRangeM - spec.effectiveRangeM);
  const t = clamp((distanceM - spec.effectiveRangeM) / span, 0, 1);
  const factor = 1 - t * (1 - spec.falloffFloor);
  return Math.round(base * factor);
}

/** Cone half angle for the current aim mode. */
export function spreadDeg(spec: WeaponSpec, ads: boolean): number {
  return ads ? spec.spreadAdsDeg : spec.spreadHipDeg;
}

/**
 * Rotates `dir` by a random offset inside a cone of `coneDeg` half angle.
 * Returns a normalized direction.
 */
export function applySpread(dir: Vec3, coneDeg: number, rng: Rng): Vec3 | null {
  const base = normalize(dir);
  if (!base) return null;
  if (coneDeg <= 0) return base;
  const worldUp: Vec3 = { x: 0, y: 1, z: 0 };
  const right = normalize(cross(worldUp, base)) ?? { x: 1, y: 0, z: 0 };
  const up = normalize(cross(base, right)) ?? worldUp;
  const disc = sampleDisc(rng);
  const radius = Math.tan(degToRad(coneDeg));
  const offset = scale(right, disc.x * radius);
  const lifted = scale(up, disc.y * radius);
  return normalize({
    x: base.x + offset.x + lifted.x,
    y: base.y + offset.y + lifted.y,
    z: base.z + offset.z + lifted.z,
  });
}

/** All projectile directions for one trigger pull. */
export function pelletDirections(
  dir: Vec3,
  spec: WeaponSpec,
  ads: boolean,
  rng: Rng,
): (Vec3 | null)[] {
  const out: (Vec3 | null)[] = [];
  for (let i = 0; i < spec.pellets; i++) {
    out.push(applySpread(dir, spreadDeg(spec, ads), rng));
  }
  return out;
}
