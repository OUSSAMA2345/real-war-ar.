import type { Vec3 } from './vec.js';

export interface Aabb {
  min: Vec3;
  max: Vec3;
}

/**
 * Player hitbox: 1m x 1m x 2m, centered on the phone position.
 * The box is expressed in arena-frame coordinates, so it never rotates with
 * the phone - only the arena frame (origin + marker yaw) defines its axes.
 */
export function hitbox(p: Vec3): Aabb {
  return {
    min: { x: p.x - 0.5, y: p.y - 1, z: p.z - 0.5 },
    max: { x: p.x + 0.5, y: p.y + 1, z: p.z + 0.5 },
  };
}

/** Grows every axis of a box by `amount` meters. */
export function expandAabb(box: Aabb, amount: number): Aabb {
  return {
    min: { x: box.min.x - amount, y: box.min.y - amount, z: box.min.z - amount },
    max: { x: box.max.x + amount, y: box.max.y + amount, z: box.max.z + amount },
  };
}

export function normalize(v: Vec3): Vec3 | null {
  const n = Math.hypot(v.x, v.y, v.z);
  return n > 1e-6 && Number.isFinite(n) ? { x: v.x / n, y: v.y / n, z: v.z / n } : null;
}

/** Slab test. Returns the distance along the ray or null on a miss. */
export function rayAabb(o: Vec3, d: Vec3, b: Aabb, range = 50): number | null {
  let lo = 0;
  let hi = range;
  for (const k of ['x', 'y', 'z'] as (keyof Vec3)[]) {
    if (Math.abs(d[k]) < 1e-8) {
      if (o[k] < b.min[k] || o[k] > b.max[k]) return null;
    } else {
      let a = (b.min[k] - o[k]) / d[k];
      let z = (b.max[k] - o[k]) / d[k];
      if (a > z) [a, z] = [z, a];
      lo = Math.max(lo, a);
      hi = Math.min(hi, z);
      if (lo > hi) return null;
    }
  }
  return lo;
}
