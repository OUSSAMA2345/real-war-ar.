import { ANTI_CHEAT } from './config.js';
import { angleBetweenDeg, distance, type Vec3 } from './math/vec.js';

/* --------------------------------------------------------------- rate limit */

/** Token bucket used for the per IP message budget (200 msg/s). */
export class TokenBucket {
  private tokens: number;
  private lastRefill: number;

  constructor(
    private readonly capacity: number,
    private readonly refillPerSec: number,
  ) {
    this.tokens = capacity;
    this.lastRefill = 0;
  }

  tryConsume(now: number, amount = 1): boolean {
    if (this.lastRefill === 0) this.lastRefill = now;
    const elapsed = Math.max(0, now - this.lastRefill);
    this.lastRefill = now;
    this.tokens = Math.min(this.capacity, this.tokens + (elapsed / 1000) * this.refillPerSec);
    if (this.tokens < amount) return false;
    this.tokens -= amount;
    return true;
  }

  get available(): number {
    return this.tokens;
  }
}

/* --------------------------------------------------------------- sequencing */

/** Monotonic sequence guard - rejects replayed or reordered intents. */
export class SequenceGuard {
  private last = -1;

  get lastSeq(): number {
    return this.last;
  }

  accept(seq: unknown): boolean {
    if (typeof seq !== 'number' || !Number.isFinite(seq)) return false;
    const n = Math.floor(seq);
    if (n <= this.last) return false;
    this.last = n;
    return true;
  }

  reset(): void {
    this.last = -1;
  }
}

/* ---------------------------------------------------------------- movement */

export interface MovementVerdict {
  ok: boolean;
  reason?: 'SPEED' | 'TELEPORT';
  speed?: number;
  travelled?: number;
  dt?: number;
}

/**
 * Speed / teleport validation of a new pose.
 * A pose that is impossible is clamped by the caller instead of trusted.
 */
export function checkMovement(
  prev: { t: number; position: Vec3 } | null,
  next: { t: number; position: Vec3 },
  opts: {
    maxSpeed?: number;
    teleportDistance?: number;
    teleportWindowMs?: number;
  } = {},
): MovementVerdict {
  const maxSpeed = opts.maxSpeed ?? ANTI_CHEAT.MAX_SPEED_MPS;
  const teleportDistance = opts.teleportDistance ?? ANTI_CHEAT.TELEPORT_DISTANCE_M;
  const teleportWindow = opts.teleportWindowMs ?? ANTI_CHEAT.TELEPORT_WINDOW_MS;

  if (!prev) return { ok: true };
  const dt = next.t - prev.t;
  if (!Number.isFinite(dt) || dt <= 0) return { ok: true };
  const travelled = distance(prev.position, next.position);
  if (travelled > teleportDistance && dt <= teleportWindow) {
    return { ok: false, reason: 'TELEPORT', speed: (travelled / dt) * 1000, travelled, dt };
  }
  const speed = (travelled / dt) * 1000;
  if (speed > maxSpeed) {
    return { ok: false, reason: 'SPEED', speed, travelled, dt };
  }
  return { ok: true, speed, travelled, dt };
}

/**
 * Clamps a position so it never travels faster than `maxSpeed` allows.
 * Returns the clamped position.
 */
export function clampToMaxSpeed(
  prev: { t: number; position: Vec3 } | null,
  next: { t: number; position: Vec3 },
  maxSpeed = ANTI_CHEAT.MAX_SPEED_MPS,
): Vec3 {
  if (!prev) return next.position;
  const dt = next.t - prev.t;
  if (!Number.isFinite(dt) || dt <= 0) return next.position;
  const maxDistance = (maxSpeed * dt) / 1000;
  const travelled = distance(prev.position, next.position);
  if (travelled <= maxDistance || travelled === 0) return next.position;
  const k = maxDistance / travelled;
  return {
    x: prev.position.x + (next.position.x - prev.position.x) * k,
    y: prev.position.y + (next.position.y - prev.position.y) * k,
    z: prev.position.z + (next.position.z - prev.position.z) * k,
  };
}

/* ----------------------------------------------------------------- aimbot */

/**
 * Detects repeated instantaneous aim snaps (>30 degrees within 50ms).
 * A single snap is normal, three of them inside a second are not.
 */
export class AimSnapDetector {
  private lastDir: Vec3 | null = null;
  private lastT = 0;
  private events: number[] = [];

  constructor(
    private readonly snapDeg = ANTI_CHEAT.AIMBOT_SNAP_DEG,
    private readonly snapWindowMs = ANTI_CHEAT.AIMBOT_SNAP_WINDOW_MS,
    private readonly repeatCount = ANTI_CHEAT.AIMBOT_REPEAT_COUNT,
    private readonly eventWindowMs = ANTI_CHEAT.AIMBOT_WINDOW_MS,
  ) {}

  /** Feeds a new aim direction, returns true when the snap itself fired. */
  record(dir: Vec3, t: number): boolean {
    let snapped = false;
    if (this.lastDir) {
      const dt = t - this.lastT;
      if (dt >= 0 && dt <= this.snapWindowMs) {
        const angle = angleBetweenDeg(this.lastDir, dir);
        if (angle > this.snapDeg) {
          snapped = true;
          this.events.push(t);
        }
      }
    }
    this.lastDir = { x: dir.x, y: dir.y, z: dir.z };
    this.lastT = t;
    this.prune(t);
    return snapped;
  }

  private prune(now: number): void {
    const cutoff = now - this.eventWindowMs;
    while (this.events.length && this.events[0] < cutoff) this.events.shift();
  }

  /** True when the snap pattern was repeated inside the event window. */
  isSuspicious(now: number): boolean {
    this.prune(now);
    return this.events.length >= this.repeatCount;
  }

  get eventCount(): number {
    return this.events.length;
  }

  reset(): void {
    this.lastDir = null;
    this.events = [];
  }
}

/* ----------------------------------------------------------------- strikes */

export type StrikeKind = 'movement' | 'aimbot' | 'replay' | 'spoof' | 'origin';

/** Counts violations per category and reports when a player is flagged. */
export class StrikeBook {
  private counts = new Map<StrikeKind, number>();

  add(kind: StrikeKind): number {
    const n = (this.counts.get(kind) ?? 0) + 1;
    this.counts.set(kind, n);
    return n;
  }

  get(kind: StrikeKind): number {
    return this.counts.get(kind) ?? 0;
  }

  get total(): number {
    let sum = 0;
    for (const v of this.counts.values()) sum += v;
    return sum;
  }

  get flagged(): boolean {
    for (const v of this.counts.values()) if (v >= ANTI_CHEAT.MAX_STRIKES) return true;
    return false;
  }

  reset(): void {
    this.counts.clear();
  }
}
