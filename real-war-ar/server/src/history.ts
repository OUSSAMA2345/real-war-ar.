import { lerp, type Vec3 } from './math/vec.js';

export interface PoseSample {
  /** Server timestamp of the sample. */
  t: number;
  position: Vec3;
  forward: Vec3;
}

/**
 * Ring buffer of the last 2 seconds of poses sampled at 15Hz.
 * Used by the lag compensation rewind: when a shot arrives we interpolate the
 * victim position at the (rewound) time the shooter actually pulled the
 * trigger.
 */
export class PoseHistory {
  private samples: PoseSample[] = [];

  constructor(
    private readonly windowMs = 2000,
    private readonly hz = 15,
  ) {}

  get capacity(): number {
    return Math.ceil((this.windowMs / 1000) * this.hz) + 4;
  }

  get length(): number {
    return this.samples.length;
  }

  get latest(): PoseSample | null {
    return this.samples.length ? this.samples[this.samples.length - 1] : null;
  }

  push(t: number, position: Vec3, forward: Vec3): void {
    const last = this.latest;
    if (last && t <= last.t) {
      // Out of order or duplicate: keep the newest information only.
      if (t === last.t) {
        this.samples[this.samples.length - 1] = { t, position, forward };
        return;
      }
      return;
    }
    this.samples.push({ t, position, forward });
    const cutoff = t - this.windowMs;
    while (this.samples.length && this.samples[0].t < cutoff) this.samples.shift();
    while (this.samples.length > this.capacity) this.samples.shift();
  }

  /**
   * Position of the player at `t` (server time). Interpolates between the
   * two surrounding samples and clamps to the oldest/newest known sample.
   */
  sampleAt(t: number): PoseSample | null {
    const n = this.samples.length;
    if (n === 0) return null;
    if (n === 1) return this.samples[0];
    if (t <= this.samples[0].t) return this.samples[0];
    if (t >= this.samples[n - 1].t) return this.samples[n - 1];
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.samples[mid].t <= t) lo = mid;
      else hi = mid;
    }
    const a = this.samples[lo];
    const b = this.samples[hi];
    const span = b.t - a.t;
    const k = span > 0 ? (t - a.t) / span : 0;
    return { t, position: lerp(a.position, b.position, k), forward: lerp(a.forward, b.forward, k) };
  }

  clear(): void {
    this.samples = [];
  }
}
