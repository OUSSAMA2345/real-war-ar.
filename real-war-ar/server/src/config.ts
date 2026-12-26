/**
 * REAL WAR AR - authoritative server configuration.
 *
 * Every tunable that the design review pinned down lives here so the client,
 * the server and the tests all speak the same numbers.
 */

export const PROTOCOL_VERSION = 4;

/* ------------------------------------------------------------------ room */
export const MAX_PLAYERS_PER_ROOM = 10;
export const MIN_PLAYERS_TO_START = 2;
export const MAX_HP = 100;
export const RESPAWN_DELAY_MS = 3000;
export const SPAWN_PROTECTION_MS = 2000;
export const SPAWN_RING_RADIUS_M = 6;

/* ---------------------------------------------------------------- match */
export const MATCH = {
  DEFAULT_MODE: 'RESPAWN',
  DEFAULT_DURATION_MS: 5 * 60_000,
  MIN_DURATION_MS: 10_000,
  MAX_DURATION_MS: 30 * 60_000,
  DEFAULT_SCORE_LIMIT: 10,
  MIN_SCORE_LIMIT: 1,
  MAX_SCORE_LIMIT: 100,
  KILL_SCORE: 100,
} as const;

/* --------------------------------------------------------------- pickups */
export const PICKUPS = {
  HEALTH_AMOUNT: 40,
  RESPAWN_MS: 15_000,
  RADIUS_M: 1.5,
  RING_RADIUS_M: 3,
} as const;

/* --------------------------------------------------------------- grenade */
export const GRENADE = {
  COOLDOWN_MS: 12_000,
  FUSE_MS: 1_000,
  THROW_DISTANCE_M: 6,
  BLAST_RADIUS_M: 3.5,
  MAX_DAMAGE: 60,
  SELF_DAMAGE_FACTOR: 0.5,
} as const;

/* --------------------------------------------------------------- hitbox */
/** Player hitbox: 1m x 1m x 2m, phone centered, axis aligned to the arena frame. */
export const HITBOX = { width: 1, height: 2, depth: 1 } as const;
/** Ray/AABB test uses a slightly forgiving box so near-misses still connect. */
export const AABB_EXPAND = 0.15;
/** Head band starts 1.6m above the bottom of the 2m hitbox. */
export const HEAD_BAND_FROM_BASE_M = 1.6;

/* ------------------------------------------------------------- tracking */
export const TRACKING = {
  /** Pose older than this is considered degraded. */
  DEGRADED_POSE_AGE_MS: 250,
  /** Continuous degraded/lost time after which firing is disabled. */
  FIRING_DISABLED_AFTER_MS: 500,
  /** Stable tracking time required to re-enable firing. */
  FIRING_ENABLED_AFTER_STABLE_MS: 1000,
} as const;

/* ----------------------------------------------------------- anti-cheat */
export const ANTI_CHEAT = {
  /** Maximum plausible speed of the phone/player in m/s. */
  MAX_SPEED_MPS: 3.5,
  /** Maximum movement in a 100ms window (teleport check). */
  TELEPORT_DISTANCE_M: 2,
  TELEPORT_WINDOW_MS: 100,
  /** Aim snap detection. */
  AIMBOT_SNAP_DEG: 30,
  AIMBOT_SNAP_WINDOW_MS: 50,
  AIMBOT_REPEAT_COUNT: 3,
  AIMBOT_WINDOW_MS: 1000,
  /** A shot origin may not be farther than this from the last known pose. */
  ORIGIN_PLAUSIBILITY_M: 0.5,
  /** Message budget per IP. */
  MAX_MSG_PER_SEC: 200,
  MAX_MSG_BURST: 240,
  /** Fire rate tolerance (fraction). */
  FIRE_RATE_TOLERANCE: 0.1,
  /** Maximum accepted clock error between client and server (ms). */
  CLOCK_MAX_ERROR_MS: 250,
  /** How many strikes before the player is flagged. */
  MAX_STRIKES: 3,
  /** Maximum distance between two calibration frames of the same arena (m). */
  FRAME_MATCH_TOLERANCE_M: 25,
  FRAME_YAW_TOLERANCE_DEG: 20,
} as const;

/* -------------------------------------------------------------- network */
export const NETWORK = {
  TICK_HZ: 15,
  TICK_INTERVAL_MS: 1000 / 15,
  /** Rewind window: 2 seconds of history sampled at 15Hz. */
  REWIND_MS: 2000,
  HISTORY_HZ: 15,
  PING_INTERVAL_MS: 1000,
  /** Tolerance for a client timestamp that is slightly in the future. */
  FUTURE_TOLERANCE_MS: 60,
} as const;

/* ------------------------------------------------------------------ hud */
export const HUD = {
  FOV_HIP_DEG: 65,
  FOV_ADS_DEG: 40,
} as const;
