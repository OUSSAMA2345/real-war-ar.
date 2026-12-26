import { add, rotateYaw, sub, type Vec3 } from './math/vec.js';

/**
 * The arena frame: origin + marker yaw, fixed at calibration time.
 *
 * All gameplay geometry (hitboxes, shot rays, spawn points) lives in frame
 * space. The frame never rotates with the phone - only the player's own pose
 * changes, the world aligned axes stay put.
 */
export interface ArenaFrame {
  origin: Vec3;
  yaw: number;
}

export function worldToFrame(point: Vec3, frame: ArenaFrame): Vec3 {
  return rotateYaw(sub(point, frame.origin), -frame.yaw);
}

export function frameToWorld(point: Vec3, frame: ArenaFrame): Vec3 {
  return add(rotateYaw(point, frame.yaw), frame.origin);
}

export function dirToFrame(dir: Vec3, frame: ArenaFrame): Vec3 {
  return rotateYaw(dir, -frame.yaw);
}

export function dirToWorld(dir: Vec3, frame: ArenaFrame): Vec3 {
  return rotateYaw(dir, frame.yaw);
}

/** Yaw of the frame expressed as a direction (for marker rendering). */
export function frameForward(frame: ArenaFrame): Vec3 {
  return rotateYaw({ x: 0, y: 0, z: -1 }, frame.yaw);
}

/** Signed difference between two frame yaws in degrees. */
export function yawDifferenceDeg(a: number, b: number): number {
  let d = (a - b) * (180 / Math.PI);
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

/** Distance between two calibration markers when expressed in one frame. */
export function frameGapMeters(a: ArenaFrame, b: ArenaFrame): number {
  const p = worldToFrame(b.origin, a);
  return Math.hypot(p.x, p.y, p.z);
}

export function frameFromOrigin(origin: Vec3, yaw: number): ArenaFrame {
  return { origin: { x: origin.x, y: origin.y, z: origin.z }, yaw };
}
