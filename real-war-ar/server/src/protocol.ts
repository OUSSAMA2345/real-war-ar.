import type { Vec3 } from './math/vec.js';
import type { WeaponId, WeaponSpec } from './weapons.js';

/** Every message the client may send. The client never sends state, only intent. */
export type MatchMode = 'ELIMINATION' | 'RESPAWN';
export type MatchPhase = 'LOBBY' | 'ACTIVE' | 'FINISHED';
export type MatchEndReason = 'ELIMINATION' | 'SCORE_LIMIT' | 'TIME' | 'FORFEIT';
export type PickupKind = 'HEALTH' | 'AMMO';

export interface MatchConfigInput {
  mode?: MatchMode;
  durationMs?: number;
  scoreLimit?: number;
}

export interface MatchPublic {
  mode: MatchMode;
  phase: MatchPhase;
  startedAt: number;
  endsAt: number;
  remainingMs: number;
  durationMs: number;
  scoreLimit: number;
  winnerId: string | null;
  endReason: MatchEndReason | null;
}

export interface ScoreboardEntry {
  playerId: string;
  name: string;
  score: number;
  kills: number;
  deaths: number;
  damageDealt: number;
  hp: number;
  alive: boolean;
}

export interface PickupPublic {
  id: string;
  kind: PickupKind;
  position: Vec3;
  available: boolean;
  respawnAt: number;
}

export type ClientMessage =
  | ({ type: 'CREATE_ROOM'; name?: string } & MatchConfigInput)
  | { type: 'JOIN_ROOM'; roomCode: string; name?: string }
  | { type: 'LEAVE_ROOM' }
  | { type: 'CALIBRATE'; origin: Vec3; yaw: number; markerId?: string }
  | ({ type: 'START' } & MatchConfigInput)
  | {
      type: 'POSE';
      seq: number;
      t: number;
      position: Vec3;
      forward: Vec3;
      poseAgeMs?: number;
      tracking?: 'OK' | 'DEGRADED' | 'LOST';
    }
  | {
      type: 'FIRE';
      seq: number;
      weapon: WeaponId;
      t: number;
      origin: Vec3;
      direction: Vec3;
      ads?: boolean;
    }
  | { type: 'RELOAD'; seq: number; weapon?: WeaponId }
  | { type: 'SWITCH_WEAPON'; weapon: WeaponId }
  | { type: 'RESPAWN' }
  | { type: 'THROW_GRENADE'; seq: number; t: number; origin: Vec3; direction: Vec3 }
  | { type: 'PING'; clientTime: number }
  | { type: 'PONG'; clientTime: number; serverTime: number };

export interface PlayerPublic {
  id: string;
  name: string;
  hp: number;
  alive: boolean;
  calibrated: boolean;
  weapon: WeaponId;
  ammo: number;
  magazine: number;
  reloading: boolean;
  reloadEndsAt: number;
  protectedUntil: number;
  respawnAt: number;
  position: Vec3;
  forward: Vec3;
  kills: number;
  deaths: number;
  score: number;
  damageDealt: number;
  grenadeCooldownEndsAt: number;
}

export type ShotResult = 'HIT' | 'MISS' | 'KILL' | 'PROTECTED';

export type ServerMessage =
  | {
      type: 'WELCOME';
      playerId: string;
      roomCode: string;
      serverTime: number;
      protocol: number;
      weapons: WeaponSpec[];
      config: Record<string, number>;
    }
  | { type: 'ROOM_STATE'; roomCode: string; active: boolean; players: PlayerPublic[]; match: MatchPublic; scoreboard: ScoreboardEntry[]; pickups: PickupPublic[] }
  | { type: 'ARENA_FRAME'; origin: Vec3; yaw: number }
  | { type: 'STATE'; serverTime: number; players: PlayerPublic[]; match: MatchPublic; scoreboard: ScoreboardEntry[]; pickups: PickupPublic[] }
  | {
      type: 'SHOT';
      shooterId: string;
      weapon: WeaponId;
      result: ShotResult;
      damage: number;
      victimId?: string;
      headshot: boolean;
      distance: number;
      protectedVictim: boolean;
    }
  | {
      type: 'DAMAGE';
      attackerId: string;
      damage: number;
      hp: number;
      headshot: boolean;
      dirX: number;
      dirZ: number;
    }
  | {
      type: 'DEATH';
      victimId: string;
      killerId: string;
      weapon: WeaponId | 'GRENADE';
      headshot: boolean;
    }
  | { type: 'MATCH_START'; match: MatchPublic; scoreboard: ScoreboardEntry[]; pickups: PickupPublic[] }
  | { type: 'MATCH_END'; match: MatchPublic; winnerId: string | null; winnerName: string | null; reason: MatchEndReason; scoreboard: ScoreboardEntry[] }
  | { type: 'SCOREBOARD'; match: MatchPublic; scoreboard: ScoreboardEntry[] }
  | { type: 'PICKUP_SPAWNED'; pickup: PickupPublic }
  | { type: 'PICKUP_TAKEN'; pickupId: string; kind: PickupKind; playerId: string; hp: number; respawnAt: number }
  | { type: 'GRENADE_THROWN'; grenadeId: string; playerId: string; position: Vec3; explodeAt: number; cooldownEndsAt: number }
  | { type: 'GRENADE_EXPLODED'; grenadeId: string; playerId: string; position: Vec3; hits: { playerId: string; damage: number; killed: boolean }[] }
  | { type: 'RESPAWN'; playerId: string; position: Vec3; protectionUntil: number }
  | { type: 'RELOAD_START'; playerId: string; weapon: WeaponId; durationMs: number }
  | { type: 'RELOAD_END'; playerId: string; weapon: WeaponId }
  | { type: 'WEAPON_CHANGED'; playerId: string; weapon: WeaponId; ammo: number }
  | { type: 'PING'; id: number; serverTime: number }
  | { type: 'PONG'; clientTime: number; serverTime: number }
  | { type: 'ERROR'; reason: string; detail?: string }
  | { type: 'KICK'; reason: string };

export const ERROR_REASONS = {
  INVALID_JSON: 'INVALID_JSON',
  NOT_JOINED: 'NOT_JOINED',
  ROOM_NOT_FOUND: 'ROOM_NOT_FOUND',
  ROOM_FULL: 'ROOM_FULL',
  ROOM_EXISTS: 'ROOM_EXISTS',
  NOT_ENOUGH_PLAYERS: 'NOT_ENOUGH_PLAYERS',
  NOT_CALIBRATED: 'NOT_CALIBRATED',
  MATCH_NOT_ACTIVE: 'MATCH_NOT_ACTIVE',
  FIRING_DISABLED_TRACKING: 'FIRING_DISABLED_TRACKING',
  RATE_LIMIT: 'RATE_LIMIT',
  FIRE_RATE: 'FIRE_RATE',
  NO_AMMO: 'NO_AMMO',
  RELOADING: 'RELOADING',
  RELOADING_FORBIDDEN: 'FIRING_DURING_RELOAD',
  ORIGIN_IMPLAUSIBLE: 'ORIGIN_IMPLAUSIBLE',
  CLOCK_UNSYNCED: 'CLOCK_UNSYNCED',
  TIMESTAMP_OUT_OF_RANGE: 'TIMESTAMP_OUT_OF_RANGE',
  REPLAY_DETECTED: 'REPLAY_DETECTED',
  CHEAT_DETECTED: 'CHEAT_DETECTED',
  FRAME_MISMATCH: 'FRAME_MISMATCH',
  DEAD: 'DEAD',
  SPAWN_PROTECTED: 'SPAWN_PROTECTED',
  RATE_LIMIT_IP: 'RATE_LIMIT_IP',
  GRENADE_COOLDOWN: 'GRENADE_COOLDOWN',
  MATCH_FINISHED: 'MATCH_FINISHED',
} as const;
