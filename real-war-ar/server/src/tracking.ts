import { TRACKING } from './config.js';

export type TrackingState = 'OK' | 'DEGRADED' | 'LOST';

/**
 * Hysteresis gate for the AR tracking quality.
 *
 * - degraded  : ARCore reports LIMITED or the pose is older than 250ms
 * - lost      : ARCore reports LOST / the pose is older than 1000ms
 * - firing is disabled after 500ms of continuous degraded/lost and enabled
 *   again after 1s of stable tracking.
 */
export class TrackingGate {
  state: TrackingState = 'OK';
  firingDisabled = false;

  private badSince: number | null = null;
  private goodSince: number | null = null;
  private disabledSince = 0;

  /**
   * @param now          server time
   * @param clientState  tracking state reported by the phone
   * @param poseAgeMs    age of the AR pose on the phone
   */
  update(now: number, clientState: TrackingState, poseAgeMs: number): TrackingState {
    const degradedByAge = poseAgeMs > TRACKING.DEGRADED_POSE_AGE_MS;
    const lostByAge = poseAgeMs > 1000;
    const ok = clientState === 'OK' && !degradedByAge;

    if (clientState === 'LOST' || lostByAge) this.state = 'LOST';
    else if (clientState === 'DEGRADED' || degradedByAge) this.state = 'DEGRADED';
    else this.state = 'OK';

    if (ok) {
      if (this.goodSince === null) this.goodSince = now;
      this.badSince = null;
      if (this.firingDisabled && now - this.goodSince >= TRACKING.FIRING_ENABLED_AFTER_STABLE_MS) {
        this.firingDisabled = false;
        this.goodSince = now;
      }
    } else {
      if (this.badSince === null) this.badSince = now;
      this.goodSince = null;
      if (!this.firingDisabled && now - this.badSince >= TRACKING.FIRING_DISABLED_AFTER_MS) {
        this.firingDisabled = true;
        this.disabledSince = now;
      }
    }
    return this.state;
  }

  get disabledSinceMs(): number {
    return this.disabledSince;
  }

  reset(): void {
    this.state = 'OK';
    this.firingDisabled = false;
    this.badSince = null;
    this.goodSince = null;
    this.disabledSince = 0;
  }
}
