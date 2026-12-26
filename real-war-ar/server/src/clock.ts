/**
 * Client clock estimation.
 *
 * The server pings every player, the client answers with its own clock, and
 * from the round trip we derive `delta` so that
 *
 *     serverTime ~= clientTime + delta
 *
 * Every timestamp sent by a client (pose, fire) is converted with that delta
 * before it is used for lag compensation or anti cheat checks.
 */
export interface ClockSample {
  rttMs: number;
  /** serverTime - clientTime */
  deltaMs: number;
  at: number;
}

export class ClockEstimator {
  deltaMs = 0;
  rttMs = Number.POSITIVE_INFINITY;
  hasSample = false;
  lastUpdate = 0;
  samples = 0;

  /**
   * @param clientTime  clock reading of the client (echoed back)
   * @param serverSent  server clock when the ping was sent
   * @param serverNow   server clock when the answer arrived
   */
  update(clientTime: number, serverSent: number, serverNow: number): ClockSample | null {
    if (!Number.isFinite(clientTime) || !Number.isFinite(serverSent) || !Number.isFinite(serverNow)) {
      return null;
    }
    const rtt = Math.max(0, serverNow - serverSent);
    // Assume a symmetric round trip: the client reading was taken rtt/2 after
    // the ping left the server.
    const delta = serverSent + rtt / 2 - clientTime;
    if (!Number.isFinite(delta)) return null;
    this.deltaMs = delta;
    this.rttMs = rtt;
    this.lastUpdate = serverNow;
    this.samples += 1;
    this.hasSample = true;
    return { rttMs: rtt, deltaMs: delta, at: serverNow };
  }

  /** Converts a client timestamp into server time. */
  toServerTime(clientTime: number): number {
    return clientTime + this.deltaMs;
  }

  /** Age of the last clock sample in ms (Infinity when never synced). */
  age(now: number): number {
    if (!this.hasSample) return Number.POSITIVE_INFINITY;
    return now - this.lastUpdate;
  }
}
