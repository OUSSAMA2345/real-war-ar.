import {
  ANTI_CHEAT,
  AABB_EXPAND,
  HEAD_BAND_FROM_BASE_M,
  GRENADE,
  HUD,
  MATCH,
  MAX_HP,
  MAX_PLAYERS_PER_ROOM,
  MIN_PLAYERS_TO_START,
  NETWORK,
  PICKUPS,
  PROTOCOL_VERSION,
  RESPAWN_DELAY_MS,
  SPAWN_PROTECTION_MS,
  SPAWN_RING_RADIUS_M,
  TRACKING,
} from './config.js';
import { AimSnapDetector, StrikeBook, checkMovement, clampToMaxSpeed, SequenceGuard } from './antiCheat.js';
import { ClockEstimator } from './clock.js';
import { dirToFrame, frameGapMeters, worldToFrame, yawDifferenceDeg, type ArenaFrame } from './frame.js';
import { PoseHistory } from './history.js';
import { hitbox, expandAabb, rayAabb } from './math/rayAabb.js';
import { distance, isFiniteVec, normalize, type Vec3 } from './math/vec.js';
import {
  ERROR_REASONS,
  type ClientMessage,
  type MatchConfigInput,
  type MatchEndReason,
  type MatchMode,
  type MatchPhase,
  type MatchPublic,
  type PickupKind,
  type PickupPublic,
  type PlayerPublic,
  type ScoreboardEntry,
  type ServerMessage,
} from './protocol.js';
import { TrackingGate, type TrackingState } from './tracking.js';
import {
  WEAPONS,
  damageAtRange,
  fireIntervalMs,
  isWeaponId,
  pelletDirections,
  type WeaponId,
  type WeaponSpec,
} from './weapons.js';
import type { Rng } from './rng.js';

export interface Player {
  id: string;
  name: string;
  ip: string;
  hp: number;
  alive: boolean;
  respawnAt: number;
  protectedUntil: number;
  weapon: WeaponId;
  ammo: Record<WeaponId, number>;
  reloadWeapon: WeaponId | null;
  reloadEndsAt: number;
  calibration: ArenaFrame | null;
  /** Last accepted position in arena frame space. */
  position: Vec3;
  /** Last accepted aim direction in arena frame space. */
  forward: Vec3;
  /** Server time of the last accepted pose. */
  lastPoseServerT: number;
  lastPoseAt: number;
  poseGuard: SequenceGuard;
  shotGuard: SequenceGuard;
  clock: ClockEstimator;
  history: PoseHistory;
  aimDetector: AimSnapDetector;
  strikes: StrikeBook;
  tracking: TrackingGate;
  kills: number;
  deaths: number;
  damageDealt: number;
  grenadeCooldownEndsAt: number;
  grenadeGuard: SequenceGuard;
  lastShotServerT: number;
  lastShotAt: number;
  lastShotWeapon: WeaponId | null;
  spawnIndex: number;
  /** Set once the anti cheat collected enough strikes: firing stays blocked. */
  cheatLocked: boolean;
}

export interface Outbound {
  /** null = broadcast to the whole room. */
  to: string | null;
  message: ServerMessage;
}

export interface RoomOptions extends MatchConfigInput {
  now?: () => number;
  rng?: Rng;
}

interface PickupState extends PickupPublic {}
interface GrenadeState {
  id: string;
  playerId: string;
  position: Vec3;
  explodeAt: number;
}

interface ShotOutcome {
  result: 'HIT' | 'MISS' | 'KILL' | 'PROTECTED';
  damage: number;
  victimId?: string;
  headshot: boolean;
  distance: number;
  protectedVictim: boolean;
}

/**
 * Authoritative game room.
 *
 * The room is completely transport agnostic: it consumes client *intent*
 * (pose, fire, reload, ...) and produces server *state*. The WebSocket layer
 * only forwards messages in and out, which keeps the whole game logic unit
 * testable without a socket.
 */
export class GameRoom {
  readonly code: string;
  readonly players = new Map<string, Player>();
  frame: ArenaFrame | null = null;
  active = false;
  createdAt: number;
  mode: MatchMode;
  phase: MatchPhase = 'LOBBY';
  matchStartedAt = 0;
  matchEndsAt = 0;
  matchDurationMs: number;
  scoreLimit: number;
  winnerId: string | null = null;
  endReason: MatchEndReason | null = null;
  readonly pickups: PickupState[] = [];
  private readonly grenades: GrenadeState[] = [];
  private grenadeSeq = 0;

  onSend: (out: Outbound) => void = () => {};

  private readonly now: () => number;
  private readonly rng: Rng;
  private pingSeq = 0;
  private lastPingAt = 0;

  constructor(code: string, opts: RoomOptions = {}) {
    this.code = code;
    this.now = opts.now ?? (() => Date.now());
    this.rng = opts.rng ?? Math.random;
    this.createdAt = this.now();
    this.mode = opts.mode === 'ELIMINATION' ? 'ELIMINATION' : MATCH.DEFAULT_MODE;
    this.matchDurationMs = clampMatchDuration(opts.durationMs);
    this.scoreLimit = clampScoreLimit(opts.scoreLimit);
    this.resetPickups();
  }

  /* ------------------------------------------------------------- helpers */

  private emit(message: ServerMessage, to: string | null = null): void {
    this.onSend({ to, message });
  }

  private broadcast(message: ServerMessage): void {
    this.emit(message, null);
  }

  private send(player: Player, message: ServerMessage): void {
    this.emit(message, player.id);
  }

  private error(player: Player, reason: string, detail?: string): void {
    this.send(player, { type: 'ERROR', reason, detail });
  }

  get size(): number {
    return this.players.size;
  }

  get calibratedCount(): number {
    let n = 0;
    for (const p of this.players.values()) if (p.calibration) n += 1;
    return n;
  }

  /* -------------------------------------------------------------- players */

  addPlayer(id: string, name: string, ip: string): Player | null {
    if (this.players.size >= MAX_PLAYERS_PER_ROOM) return null;
    const ammo = {} as Record<WeaponId, number>;
    for (const key of Object.keys(WEAPONS) as WeaponId[]) ammo[key] = WEAPONS[key].magazine;
    const player: Player = {
      id,
      name: name.slice(0, 16) || 'Player',
      ip,
      hp: MAX_HP,
      alive: true,
      respawnAt: 0,
      protectedUntil: 0,
      weapon: 'AR7',
      ammo,
      reloadWeapon: null,
      reloadEndsAt: 0,
      calibration: null,
      position: { x: 0, y: 1, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
      lastPoseServerT: 0,
      lastPoseAt: 0,
      poseGuard: new SequenceGuard(),
      shotGuard: new SequenceGuard(),
      clock: new ClockEstimator(),
      history: new PoseHistory(NETWORK.REWIND_MS, NETWORK.HISTORY_HZ),
      aimDetector: new AimSnapDetector(),
      strikes: new StrikeBook(),
      tracking: new TrackingGate(),
      kills: 0,
      deaths: 0,
      damageDealt: 0,
      grenadeCooldownEndsAt: 0,
      grenadeGuard: new SequenceGuard(),
      lastShotServerT: 0,
      lastShotAt: 0,
      lastShotWeapon: null,
      spawnIndex: this.players.size,
      cheatLocked: false,
    };
    this.players.set(id, player);
    this.broadcastRoomState();
    return player;
  }

  removePlayer(id: string): void {
    const player = this.players.get(id);
    if (!player) return;
    this.players.delete(id);
    if (this.active) {
      if (this.mode === 'ELIMINATION' && this.players.size === 1) {
        const winner = [...this.players.values()][0];
        this.finishMatch(winner.id, 'FORFEIT');
        return;
      }
      if (this.players.size === 0) {
        this.active = false;
        this.phase = 'LOBBY';
        return;
      }
    }
    if (this.players.size > 0) this.broadcastRoomState();
  }

  /* ------------------------------------------------------------ messages */

  handle(playerId: string, raw: unknown): void {
    const player = this.players.get(playerId);
    if (!player) return;
    const msg = raw as ClientMessage;
    if (!msg || typeof msg.type !== 'string') return;
    switch (msg.type) {
      case 'PING':
        this.handlePing(player, msg.clientTime);
        break;
      case 'PONG':
        this.handlePong(player, msg.clientTime, msg.serverTime);
        break;
      case 'CALIBRATE':
        this.handleCalibrate(player, msg.origin, msg.yaw);
        break;
      case 'START':
        this.handleStart(player, msg);
        break;
      case 'POSE':
        this.handlePose(player, msg);
        break;
      case 'FIRE':
        this.handleFire(player, msg);
        break;
      case 'RELOAD':
        this.handleReload(player, msg.weapon);
        break;
      case 'SWITCH_WEAPON':
        this.handleSwitch(player, msg.weapon);
        break;
      case 'RESPAWN':
        this.handleRespawn(player);
        break;
      case 'THROW_GRENADE':
        this.handleGrenade(player, msg);
        break;
      default:
        break;
    }
  }

  private handlePing(player: Player, clientTime: number): void {
    const now = this.now();
    this.send(player, { type: 'PONG', clientTime, serverTime: now });
  }

  private handlePong(player: Player, clientTime: number, serverTime: number): void {
    const now = this.now();
    player.clock.update(clientTime, serverTime, now);
  }

  private handleCalibrate(player: Player, origin: Vec3, yaw: number): void {
    if (!isFiniteVec(origin) || !Number.isFinite(yaw)) {
      this.error(player, 'INVALID_JSON', 'bad calibration');
      return;
    }
    const candidate: ArenaFrame = { origin: { ...origin }, yaw };
    if (!this.frame) {
      this.frame = candidate;
      this.broadcast({ type: 'ARENA_FRAME', origin: candidate.origin, yaw: candidate.yaw });
    } else {
      const gap = frameGapMeters(this.frame, candidate);
      const yawDiff = Math.abs(yawDifferenceDeg(candidate.yaw, this.frame.yaw));
      if (gap > ANTI_CHEAT.FRAME_MATCH_TOLERANCE_M || yawDiff > ANTI_CHEAT.FRAME_YAW_TOLERANCE_DEG) {
        player.strikes.add('spoof');
        this.error(player, ERROR_REASONS.FRAME_MISMATCH, `gap=${gap.toFixed(1)}m yaw=${yawDiff.toFixed(1)}deg`);
        return;
      }
    }
    player.calibration = candidate;
    this.broadcastRoomState();
  }

  private handleStart(player: Player, config: MatchConfigInput = {}): void {
    if (this.players.size < MIN_PLAYERS_TO_START) {
      this.error(player, ERROR_REASONS.NOT_ENOUGH_PLAYERS);
      return;
    }
    if (this.calibratedCount < MIN_PLAYERS_TO_START || !this.frame) {
      this.error(player, ERROR_REASONS.NOT_CALIBRATED);
      return;
    }
    if (config.mode === 'ELIMINATION' || config.mode === 'RESPAWN') this.mode = config.mode;
    if (config.durationMs !== undefined) this.matchDurationMs = clampMatchDuration(config.durationMs);
    if (config.scoreLimit !== undefined) this.scoreLimit = clampScoreLimit(config.scoreLimit);
    this.active = true;
    this.phase = 'ACTIVE';
    this.winnerId = null;
    this.endReason = null;
    const now = this.now();
    this.matchStartedAt = now;
    this.matchEndsAt = now + this.matchDurationMs;
    this.grenades.length = 0;
    this.resetPickups();
    let index = 0;
    for (const p of this.players.values()) {
      p.spawnIndex = index++;
      p.hp = MAX_HP;
      p.alive = true;
      p.protectedUntil = now + SPAWN_PROTECTION_MS;
      p.respawnAt = 0;
      p.reloadWeapon = null;
      p.kills = 0;
      p.deaths = 0;
      p.damageDealt = 0;
      p.grenadeCooldownEndsAt = 0;
      for (const key of Object.keys(WEAPONS) as WeaponId[]) p.ammo[key] = WEAPONS[key].magazine;
      p.tracking.reset();
      p.strikes.reset();
      p.cheatLocked = false;
      p.position = this.spawnPoint(p.spawnIndex);
    }
    this.broadcast({ type: 'MATCH_START', match: this.matchPublic(), scoreboard: this.scoreboard(), pickups: this.pickupsPublic() });
    this.broadcastRoomState();
    this.broadcastState();
  }

  matchPublic(): MatchPublic {
    const now = this.now();
    return {
      mode: this.mode,
      phase: this.phase,
      startedAt: this.matchStartedAt,
      endsAt: this.matchEndsAt,
      remainingMs: this.phase === 'ACTIVE' ? Math.max(0, this.matchEndsAt - now) : 0,
      durationMs: this.matchDurationMs,
      scoreLimit: this.scoreLimit,
      winnerId: this.winnerId,
      endReason: this.endReason,
    };
  }

  scoreOf(player: Player): number {
    return player.kills * MATCH.KILL_SCORE + player.damageDealt;
  }

  scoreboard(): ScoreboardEntry[] {
    return [...this.players.values()]
      .map((p) => ({
        playerId: p.id,
        name: p.name,
        score: this.scoreOf(p),
        kills: p.kills,
        deaths: p.deaths,
        damageDealt: p.damageDealt,
        hp: p.hp,
        alive: p.alive,
      }))
      .sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || b.hp - a.hp || a.name.localeCompare(b.name));
  }

  private broadcastScoreboard(): void {
    this.broadcast({ type: 'SCOREBOARD', match: this.matchPublic(), scoreboard: this.scoreboard() });
  }

  private finishMatch(winnerId: string | null, reason: MatchEndReason): void {
    if (this.phase !== 'ACTIVE') return;
    this.active = false;
    this.phase = 'FINISHED';
    this.winnerId = winnerId;
    this.endReason = reason;
    this.grenades.length = 0;
    const winner = winnerId ? this.players.get(winnerId) : undefined;
    this.broadcast({
      type: 'MATCH_END',
      match: this.matchPublic(),
      winnerId,
      winnerName: winner?.name ?? null,
      reason,
      scoreboard: this.scoreboard(),
    });
    this.broadcastRoomState();
    this.broadcastState();
  }

  private checkMatchEnd(): void {
    if (!this.active || this.phase !== 'ACTIVE') return;
    if (this.mode === 'ELIMINATION') {
      const alive = [...this.players.values()].filter((p) => p.alive);
      if (this.players.size >= MIN_PLAYERS_TO_START && alive.length <= 1) {
        this.finishMatch(alive[0]?.id ?? this.scoreboard()[0]?.playerId ?? null, 'ELIMINATION');
      }
      return;
    }
    const leader = [...this.players.values()].find((p) => p.kills >= this.scoreLimit);
    if (leader) this.finishMatch(leader.id, 'SCORE_LIMIT');
  }

  private resetPickups(): void {
    const defs: { id: string; kind: PickupKind; angle: number }[] = [
      { id: 'health-1', kind: 'HEALTH', angle: 0 },
      { id: 'ammo-1', kind: 'AMMO', angle: Math.PI / 2 },
      { id: 'health-2', kind: 'HEALTH', angle: Math.PI },
      { id: 'ammo-2', kind: 'AMMO', angle: (3 * Math.PI) / 2 },
    ];
    this.pickups.length = 0;
    for (const d of defs) {
      this.pickups.push({
        id: d.id,
        kind: d.kind,
        position: { x: Math.sin(d.angle) * PICKUPS.RING_RADIUS_M, y: 1, z: Math.cos(d.angle) * PICKUPS.RING_RADIUS_M },
        available: true,
        respawnAt: 0,
      });
    }
  }

  pickupsPublic(): PickupPublic[] {
    return this.pickups.map((p) => ({ ...p, position: { ...p.position } }));
  }

  private tryPickups(player: Player): void {
    if (!this.active || !player.alive) return;
    const now = this.now();
    for (const pickup of this.pickups) {
      if (!pickup.available || distance(player.position, pickup.position) > PICKUPS.RADIUS_M) continue;
      if (pickup.kind === 'HEALTH') {
        if (player.hp >= MAX_HP) continue;
        player.hp = Math.min(MAX_HP, player.hp + PICKUPS.HEALTH_AMOUNT);
      } else {
        const needsAmmo = (Object.keys(WEAPONS) as WeaponId[]).some((k) => player.ammo[k] < WEAPONS[k].magazine);
        if (!needsAmmo) continue;
        for (const key of Object.keys(WEAPONS) as WeaponId[]) player.ammo[key] = WEAPONS[key].magazine;
        player.reloadWeapon = null;
        player.reloadEndsAt = 0;
      }
      pickup.available = false;
      pickup.respawnAt = now + PICKUPS.RESPAWN_MS;
      this.broadcast({
        type: 'PICKUP_TAKEN',
        pickupId: pickup.id,
        kind: pickup.kind,
        playerId: player.id,
        hp: player.hp,
        respawnAt: pickup.respawnAt,
      });
    }
  }

  private spawnPoint(index: number): Vec3 {
    const count = Math.max(MIN_PLAYERS_TO_START, this.players.size);
    const angle = (index / count) * Math.PI * 2;
    return {
      x: Math.sin(angle) * SPAWN_RING_RADIUS_M,
      y: 1,
      z: Math.cos(angle) * SPAWN_RING_RADIUS_M,
    };
  }

  private handlePose(
    player: Player,
    msg: Extract<ClientMessage, { type: 'POSE' }>,
  ): void {
    if (!isFiniteVec(msg.position) || !isFiniteVec(msg.forward)) {
      this.error(player, 'INVALID_JSON', 'bad pose');
      return;
    }
    if (!player.poseGuard.accept(msg.seq)) {
      player.strikes.add('replay');
      this.error(player, ERROR_REASONS.REPLAY_DETECTED, 'pose seq');
      return;
    }
    if (!player.calibration || !this.frame) return;

    const now = this.now();
    const poseAge = typeof msg.poseAgeMs === 'number' && Number.isFinite(msg.poseAgeMs) ? msg.poseAgeMs : 0;
    const clientTracking: TrackingState = msg.tracking ?? 'OK';

    // Pose time in server time (lag compensation anchor).
    let poseServerT = now;
    if (player.clock.hasSample && Number.isFinite(msg.t)) {
      poseServerT = player.clock.toServerTime(msg.t);
      if (poseServerT > now + NETWORK.FUTURE_TOLERANCE_MS) poseServerT = now;
      if (poseServerT < now - NETWORK.REWIND_MS) poseServerT = now - NETWORK.REWIND_MS;
    }

    // AR world -> player frame -> arena frame.
    const inPlayerFrame = worldToFrame(msg.position, player.calibration);
    const framePos = worldToFrame(inPlayerFrame, this.frame);

    const prev = player.lastPoseAt > 0 ? { t: player.lastPoseServerT, position: player.position } : null;
    const verdict = checkMovement(prev, { t: poseServerT, position: framePos });
    let accepted = framePos;
    if (!verdict.ok) {
      player.strikes.add('movement');
      accepted = clampToMaxSpeed(prev, { t: poseServerT, position: framePos });
      if (player.strikes.flagged) {
        player.cheatLocked = true;
        player.tracking.firingDisabled = true;
      }
    }

    const dirPlayer = normalize(msg.forward) ?? { x: 0, y: 0, z: -1 };
    const dirFrame = dirToFrame(dirPlayer, player.calibration);
    const dirArena = dirToFrame(dirFrame, this.frame);
    const forward = normalize(dirArena) ?? player.forward;

    player.position = accepted;
    player.forward = forward;
    player.lastPoseServerT = poseServerT;
    player.lastPoseAt = now;
    player.history.push(poseServerT, accepted, forward);
    this.tryPickups(player);

    const serverPoseAge = now - poseServerT;
    const trackingOk = clientTracking === 'OK' && serverPoseAge <= TRACKING.DEGRADED_POSE_AGE_MS;
    player.tracking.update(now, clientTracking, Math.max(poseAge, serverPoseAge));

    if (player.aimDetector.record(forward, now) && player.aimDetector.isSuspicious(now)) {
      // Repeated aim snaps: the trigger is blocked immediately, repeated
      // detections lock the player out for good.
      player.strikes.add('aimbot');
      player.tracking.firingDisabled = true;
      if (player.strikes.get('aimbot') >= ANTI_CHEAT.MAX_STRIKES) {
        player.cheatLocked = true;
      }
    }
  }

  private handleFire(
    player: Player,
    msg: Extract<ClientMessage, { type: 'FIRE' }>,
  ): void {
    const now = this.now();
    if (!this.active) {
      this.error(player, ERROR_REASONS.MATCH_NOT_ACTIVE);
      return;
    }
    if (!player.alive) {
      this.error(player, ERROR_REASONS.DEAD);
      return;
    }
    if (!player.shotGuard.accept(msg.seq)) {
      player.strikes.add('replay');
      this.error(player, ERROR_REASONS.REPLAY_DETECTED, 'fire seq');
      return;
    }
    if (!isWeaponId(msg.weapon)) {
      this.error(player, 'INVALID_JSON', 'unknown weapon');
      return;
    }
    if (!player.calibration || !this.frame) {
      this.error(player, ERROR_REASONS.NOT_CALIBRATED);
      return;
    }
    if (player.tracking.firingDisabled) {
      this.error(player, ERROR_REASONS.FIRING_DISABLED_TRACKING, player.tracking.state);
      return;
    }
    if (player.cheatLocked) {
      this.error(player, ERROR_REASONS.CHEAT_DETECTED, 'firing locked');
      return;
    }
    if (player.reloadWeapon) {
      this.error(player, ERROR_REASONS.RELOADING);
      return;
    }
    if (player.ammo[msg.weapon] <= 0) {
      this.error(player, ERROR_REASONS.NO_AMMO);
      return;
    }
    if (!isFiniteVec(msg.origin) || !isFiniteVec(msg.direction)) {
      this.error(player, 'INVALID_JSON', 'bad shot');
      return;
    }

    // ---- clock correction -------------------------------------------------
    if (!player.clock.hasSample || player.clock.age(now) > 5000) {
      this.error(player, ERROR_REASONS.CLOCK_UNSYNCED);
      return;
    }
    const shotServerT = player.clock.toServerTime(msg.t);
    if (shotServerT > now + NETWORK.FUTURE_TOLERANCE_MS || shotServerT < now - NETWORK.REWIND_MS) {
      this.error(player, ERROR_REASONS.TIMESTAMP_OUT_OF_RANGE);
      return;
    }

    // ---- tracking gate ----------------------------------------------------
    const serverPoseAge = now - player.lastPoseServerT;
    if (serverPoseAge > TRACKING.DEGRADED_POSE_AGE_MS) {
      this.error(player, ERROR_REASONS.FIRING_DISABLED_TRACKING, 'stale pose');
      return;
    }

    // ---- origin plausibility ----------------------------------------------
    const originPlayerFrame = worldToFrame(msg.origin, player.calibration);
    const origin = worldToFrame(originPlayerFrame, this.frame);
    if (distance(origin, player.position) > ANTI_CHEAT.ORIGIN_PLAUSIBILITY_M) {
      player.strikes.add('origin');
      this.error(
        player,
        ERROR_REASONS.ORIGIN_IMPLAUSIBLE,
        distance(origin, player.position).toFixed(2),
      );
      return;
    }

    // ---- fire rate --------------------------------------------------------
    const spec = WEAPONS[msg.weapon];
    const minInterval = fireIntervalMs(spec, ANTI_CHEAT.FIRE_RATE_TOLERANCE);
    const sameWeapon = player.lastShotWeapon === msg.weapon;
    if (sameWeapon) {
      if (shotServerT - player.lastShotServerT < minInterval) {
        this.error(player, ERROR_REASONS.FIRE_RATE);
        return;
      }
      if (now - player.lastShotAt < minInterval * 0.5) {
        this.error(player, ERROR_REASONS.FIRE_RATE);
        return;
      }
    }

    // ---- consume ammo and resolve -----------------------------------------
    player.ammo[msg.weapon] -= 1;
    player.lastShotServerT = shotServerT;
    player.lastShotAt = now;
    player.lastShotWeapon = msg.weapon;

    const dir = normalize(msg.direction);
    if (!dir) {
      this.error(player, 'INVALID_JSON', 'bad direction');
      return;
    }
    const dirPlayerFrame = dirToFrame(dir, player.calibration);
    const dirArena = dirToFrame(dirPlayerFrame, this.frame);

    const outcome = this.resolveShot(player, msg.weapon, origin, dirArena, !!msg.ads, shotServerT);

    this.broadcast({
      type: 'SHOT',
      shooterId: player.id,
      weapon: msg.weapon,
      result: outcome.result,
      damage: outcome.damage,
      victimId: outcome.victimId,
      headshot: outcome.headshot,
      distance: outcome.distance,
      protectedVictim: outcome.protectedVictim,
    });
  }

  /** Lag compensated hit resolution. */
  private resolveShot(
    shooter: Player,
    weapon: WeaponId,
    origin: Vec3,
    dir: Vec3,
    ads: boolean,
    shotServerT: number,
  ): ShotOutcome {
    const spec = WEAPONS[weapon];
    const directions = pelletDirections(dir, spec, ads, this.rng);

    interface Hit {
      player: Player;
      damage: number;
      headshot: boolean;
      distance: number;
    }
    const hits = new Map<string, Hit>();

    for (const pellet of directions) {
      if (!pellet) continue;
      let best: Hit | null = null;
      for (const target of this.players.values()) {
        if (target === shooter || !target.alive) continue;
        const sample = target.history.sampleAt(shotServerT);
        const position = sample ? sample.position : target.position;
        const baseBox = hitbox(position);
        const box = expandAabb(baseBox, AABB_EXPAND);
        const hitDistance = rayAabb(origin, pellet, box, spec.maxRangeM);
        if (hitDistance === null) continue;
        const hitPoint: Vec3 = {
          x: origin.x + pellet.x * hitDistance,
          y: origin.y + pellet.y * hitDistance,
          z: origin.z + pellet.z * hitDistance,
        };
        const headshot = hitPoint.y - baseBox.min.y > HEAD_BAND_FROM_BASE_M;
        const damage = damageFor(spec, hitDistance, headshot);
        if (damage <= 0) continue;
        if (!best || hitDistance < best.distance) {
          best = { player: target, damage, headshot, distance: hitDistance };
        }
      }
      if (best) {
        const existing = hits.get(best.player.id);
        if (existing) {
          existing.damage += best.damage;
          existing.headshot = existing.headshot || best.headshot;
          existing.distance = Math.min(existing.distance, best.distance);
        } else {
          hits.set(best.player.id, { ...best });
        }
      }
    }

    if (hits.size === 0) {
      return { result: 'MISS', damage: 0, headshot: false, distance: 0, protectedVictim: false };
    }

    let primary: Hit | null = null;
    for (const hit of hits.values()) {
      if (!primary || hit.distance < primary.distance) primary = hit;
    }
    if (!primary) {
      return { result: 'MISS', damage: 0, headshot: false, distance: 0, protectedVictim: false };
    }

    let totalDamage = 0;
    let killed = false;
    let protectedVictim = false;
    let anyHeadshot = false;
    const now = this.now();

    for (const hit of hits.values()) {
      const target = hit.player;
      anyHeadshot = anyHeadshot || hit.headshot;
      if (now < target.protectedUntil) {
        protectedVictim = true;
        continue;
      }
      const applied = this.applyDamage(shooter, target, hit.damage, weapon, hit.headshot, dir);
      totalDamage += applied.damage;
      if (applied.killed) killed = true;
    }
    if (totalDamage > 0) this.broadcastScoreboard();
    this.checkMatchEnd();

    if (protectedVictim && totalDamage === 0) {
      return {
        result: 'PROTECTED',
        damage: 0,
        victimId: primary.player.id,
        headshot: anyHeadshot,
        distance: primary.distance,
        protectedVictim: true,
      };
    }

    return {
      result: killed ? 'KILL' : 'HIT',
      damage: totalDamage,
      victimId: primary.player.id,
      headshot: anyHeadshot,
      distance: primary.distance,
      protectedVictim,
    };
  }

  /** Single authoritative damage path for bullets and grenades. */
  private applyDamage(
    attacker: Player,
    target: Player,
    rawDamage: number,
    weapon: WeaponId | 'GRENADE',
    headshot: boolean,
    dir: Vec3,
  ): { damage: number; killed: boolean } {
    if (!target.alive || rawDamage <= 0) return { damage: 0, killed: false };
    const applied = Math.min(Math.round(rawDamage), target.hp);
    target.hp = Math.max(0, target.hp - applied);
    if (attacker !== target) attacker.damageDealt += applied;
    this.send(target, {
      type: 'DAMAGE',
      attackerId: attacker.id,
      damage: applied,
      hp: target.hp,
      headshot,
      dirX: dir.x,
      dirZ: dir.z,
    });
    if (target.hp > 0) return { damage: applied, killed: false };
    target.alive = false;
    target.deaths += 1;
    if (attacker !== target) attacker.kills += 1;
    target.respawnAt = this.mode === 'RESPAWN' ? this.now() + RESPAWN_DELAY_MS : 0;
    this.broadcast({
      type: 'DEATH',
      victimId: target.id,
      killerId: attacker.id,
      weapon,
      headshot,
    });
    return { damage: applied, killed: true };
  }

  private handleGrenade(
    player: Player,
    msg: Extract<ClientMessage, { type: 'THROW_GRENADE' }>,
  ): void {
    const now = this.now();
    if (!this.active) {
      this.error(player, this.phase === 'FINISHED' ? ERROR_REASONS.MATCH_FINISHED : ERROR_REASONS.MATCH_NOT_ACTIVE);
      return;
    }
    if (!player.alive) { this.error(player, ERROR_REASONS.DEAD); return; }
    if (!player.grenadeGuard.accept(msg.seq)) {
      player.strikes.add('replay');
      this.error(player, ERROR_REASONS.REPLAY_DETECTED, 'grenade seq');
      return;
    }
    if (!player.calibration || !this.frame) { this.error(player, ERROR_REASONS.NOT_CALIBRATED); return; }
    if (player.tracking.firingDisabled) { this.error(player, ERROR_REASONS.FIRING_DISABLED_TRACKING, player.tracking.state); return; }
    if (player.cheatLocked) { this.error(player, ERROR_REASONS.CHEAT_DETECTED, 'firing locked'); return; }
    if (now < player.grenadeCooldownEndsAt) {
      this.error(player, ERROR_REASONS.GRENADE_COOLDOWN, String(player.grenadeCooldownEndsAt - now));
      return;
    }
    if (!isFiniteVec(msg.origin) || !isFiniteVec(msg.direction)) { this.error(player, 'INVALID_JSON', 'bad grenade'); return; }
    const originPlayerFrame = worldToFrame(msg.origin, player.calibration);
    const origin = worldToFrame(originPlayerFrame, this.frame);
    if (distance(origin, player.position) > ANTI_CHEAT.ORIGIN_PLAUSIBILITY_M) {
      player.strikes.add('origin');
      this.error(player, ERROR_REASONS.ORIGIN_IMPLAUSIBLE, distance(origin, player.position).toFixed(2));
      return;
    }
    const dirRaw = normalize(msg.direction);
    if (!dirRaw) { this.error(player, 'INVALID_JSON', 'bad grenade direction'); return; }
    const dirArena = dirToFrame(dirToFrame(dirRaw, player.calibration), this.frame);
    const horizontal = Math.hypot(dirArena.x, dirArena.z);
    const dir = horizontal > 0.01
      ? { x: dirArena.x / horizontal, y: 0, z: dirArena.z / horizontal }
      : { x: player.forward.x, y: 0, z: player.forward.z };
    const position: Vec3 = {
      x: player.position.x + dir.x * GRENADE.THROW_DISTANCE_M,
      y: 1,
      z: player.position.z + dir.z * GRENADE.THROW_DISTANCE_M,
    };
    player.grenadeCooldownEndsAt = now + GRENADE.COOLDOWN_MS;
    const grenade: GrenadeState = {
      id: `g${++this.grenadeSeq}`,
      playerId: player.id,
      position,
      explodeAt: now + GRENADE.FUSE_MS,
    };
    this.grenades.push(grenade);
    this.broadcast({
      type: 'GRENADE_THROWN',
      grenadeId: grenade.id,
      playerId: player.id,
      position,
      explodeAt: grenade.explodeAt,
      cooldownEndsAt: player.grenadeCooldownEndsAt,
    });
  }

  private explodeGrenade(grenade: GrenadeState): void {
    const attacker = this.players.get(grenade.playerId);
    if (!attacker || !this.active) return;
    const now = this.now();
    const hits: { playerId: string; damage: number; killed: boolean }[] = [];
    for (const target of this.players.values()) {
      if (!target.alive || now < target.protectedUntil) continue;
      const d = distance(target.position, grenade.position);
      if (d > GRENADE.BLAST_RADIUS_M) continue;
      let damage = GRENADE.MAX_DAMAGE * (1 - d / GRENADE.BLAST_RADIUS_M);
      if (target === attacker) damage *= GRENADE.SELF_DAMAGE_FACTOR;
      if (damage < 1) continue;
      const dir = normalize({
        x: target.position.x - grenade.position.x,
        y: 0,
        z: target.position.z - grenade.position.z,
      }) ?? { x: 0, y: 0, z: -1 };
      const applied = this.applyDamage(attacker, target, damage, 'GRENADE', false, dir);
      if (applied.damage > 0) hits.push({ playerId: target.id, damage: applied.damage, killed: applied.killed });
    }
    this.broadcast({
      type: 'GRENADE_EXPLODED',
      grenadeId: grenade.id,
      playerId: attacker.id,
      position: grenade.position,
      hits,
    });
    if (hits.length) this.broadcastScoreboard();
    this.checkMatchEnd();
  }

  private handleReload(player: Player, weapon?: WeaponId): void {
    const id = weapon && isWeaponId(weapon) ? weapon : player.weapon;
    if (!isWeaponId(id)) return;
    if (player.reloadWeapon) {
      this.error(player, ERROR_REASONS.RELOADING);
      return;
    }
    const spec = WEAPONS[id];
    if (player.ammo[id] >= spec.magazine) return;
    player.reloadWeapon = id;
    player.reloadEndsAt = this.now() + spec.reloadMs;
    this.broadcast({ type: 'RELOAD_START', playerId: player.id, weapon: id, durationMs: spec.reloadMs });
  }

  private handleSwitch(player: Player, weapon: WeaponId): void {
    if (!isWeaponId(weapon)) {
      this.error(player, 'INVALID_JSON', 'unknown weapon');
      return;
    }
    if (player.weapon === weapon) return;
    player.weapon = weapon;
    if (player.reloadWeapon === weapon) {
      player.reloadWeapon = null;
      player.reloadEndsAt = 0;
    }
    this.broadcast({
      type: 'WEAPON_CHANGED',
      playerId: player.id,
      weapon,
      ammo: player.ammo[weapon],
    });
  }

  private handleRespawn(player: Player): void {
    const now = this.now();
    if (!this.active || this.mode !== 'RESPAWN' || player.alive || player.respawnAt === 0 || now < player.respawnAt) return;
    this.respawn(player, now);
  }

  private respawn(player: Player, now: number): void {
    player.hp = MAX_HP;
    player.alive = true;
    player.protectedUntil = now + SPAWN_PROTECTION_MS;
    player.respawnAt = 0;
    player.reloadWeapon = null;
    player.reloadEndsAt = 0;
    for (const key of Object.keys(WEAPONS) as WeaponId[]) {
      player.ammo[key] = WEAPONS[key].magazine;
    }
    player.position = this.spawnPoint(player.spawnIndex);
    player.forward = { x: 0, y: 0, z: -1 };
    player.history.clear();
    this.broadcast({
      type: 'RESPAWN',
      playerId: player.id,
      position: player.position,
      protectionUntil: player.protectedUntil,
    });
  }

  /* ----------------------------------------------------------------- tick */

  tick(): void {
    const now = this.now();

    if (this.active && this.phase === 'ACTIVE' && now >= this.matchEndsAt) {
      this.finishMatch(this.scoreboard()[0]?.playerId ?? null, 'TIME');
      return;
    }
    if (this.active) {
      for (let i = this.grenades.length - 1; i >= 0; i--) {
        if (now >= this.grenades[i].explodeAt) {
          const [grenade] = this.grenades.splice(i, 1);
          this.explodeGrenade(grenade);
          if (!this.active) return;
        }
      }
      for (const pickup of this.pickups) {
        if (!pickup.available && pickup.respawnAt > 0 && now >= pickup.respawnAt) {
          pickup.available = true;
          pickup.respawnAt = 0;
          this.broadcast({ type: 'PICKUP_SPAWNED', pickup: { ...pickup, position: { ...pickup.position } } });
        }
      }
      for (const player of this.players.values()) this.tryPickups(player);
    }

    for (const player of this.players.values()) {
      if (player.reloadWeapon && now >= player.reloadEndsAt) {
        const weapon = player.reloadWeapon;
        player.ammo[weapon] = WEAPONS[weapon].magazine;
        player.reloadWeapon = null;
        player.reloadEndsAt = 0;
        this.broadcast({ type: 'RELOAD_END', playerId: player.id, weapon });
      }
      if (this.active && this.mode === 'RESPAWN' && !player.alive && player.respawnAt > 0 && now >= player.respawnAt) {
        this.respawn(player, now);
      }
      // Tracking gate is refreshed from the server side pose age as well.
      const age = now - player.lastPoseServerT;
      if (age > TRACKING.DEGRADED_POSE_AGE_MS) {
        player.tracking.update(now, 'DEGRADED', age);
      }
    }

    this.broadcastState();

    if (now - this.lastPingAt >= NETWORK.PING_INTERVAL_MS) {
      this.lastPingAt = now;
      this.pingSeq += 1;
      const id = this.pingSeq;
      this.broadcast({ type: 'PING', id, serverTime: now });
    }
  }

  /* ---------------------------------------------------------------- state */

  publicState(player: Player): PlayerPublic {
    const spec = WEAPONS[player.weapon];
    return {
      id: player.id,
      name: player.name,
      hp: player.hp,
      alive: player.alive,
      calibrated: !!player.calibration,
      weapon: player.weapon,
      ammo: player.ammo[player.weapon],
      magazine: spec.magazine,
      reloading: !!player.reloadWeapon,
      reloadEndsAt: player.reloadEndsAt,
      protectedUntil: player.protectedUntil,
      respawnAt: player.respawnAt,
      position: player.position,
      forward: player.forward,
      kills: player.kills,
      deaths: player.deaths,
      score: this.scoreOf(player),
      damageDealt: player.damageDealt,
      grenadeCooldownEndsAt: player.grenadeCooldownEndsAt,
    };
  }

  broadcastState(): void {
    const players: PlayerPublic[] = [];
    for (const p of this.players.values()) players.push(this.publicState(p));
    this.broadcast({ type: 'STATE', serverTime: this.now(), players, match: this.matchPublic(), scoreboard: this.scoreboard(), pickups: this.pickupsPublic() });
  }

  broadcastRoomState(): void {
    const players: PlayerPublic[] = [];
    for (const p of this.players.values()) players.push(this.publicState(p));
    this.broadcast({ type: 'ROOM_STATE', roomCode: this.code, active: this.active, players, match: this.matchPublic(), scoreboard: this.scoreboard(), pickups: this.pickupsPublic() });
  }

  welcome(player: Player): void {
    this.send(player, {
      type: 'WELCOME',
      playerId: player.id,
      roomCode: this.code,
      serverTime: this.now(),
      protocol: PROTOCOL_VERSION,
      weapons: Object.values(WEAPONS),
      config: {
        maxHp: MAX_HP,
        respawnDelayMs: RESPAWN_DELAY_MS,
        spawnProtectionMs: SPAWN_PROTECTION_MS,
        degradedPoseAgeMs: TRACKING.DEGRADED_POSE_AGE_MS,
        firingDisabledAfterMs: TRACKING.FIRING_DISABLED_AFTER_MS,
        firingEnabledAfterMs: TRACKING.FIRING_ENABLED_AFTER_STABLE_MS,
        rewindMs: NETWORK.REWIND_MS,
        historyHz: NETWORK.HISTORY_HZ,
        tickHz: NETWORK.TICK_HZ,
        maxPlayers: MAX_PLAYERS_PER_ROOM,
        aabbExpand: AABB_EXPAND,
        headBandFromBaseM: HEAD_BAND_FROM_BASE_M,
        fovHipDeg: HUD.FOV_HIP_DEG,
        fovAdsDeg: HUD.FOV_ADS_DEG,
        matchDurationMs: this.matchDurationMs,
        scoreLimit: this.scoreLimit,
        pickupHealthAmount: PICKUPS.HEALTH_AMOUNT,
        pickupRespawnMs: PICKUPS.RESPAWN_MS,
        grenadeCooldownMs: GRENADE.COOLDOWN_MS,
        grenadeFuseMs: GRENADE.FUSE_MS,
        grenadeBlastRadiusM: GRENADE.BLAST_RADIUS_M,
        grenadeMaxDamage: GRENADE.MAX_DAMAGE,
      },
    });
  }
}

/** Damage helper kept separate so tests can exercise the falloff table. */
function damageFor(spec: WeaponSpec, distance: number, headshot: boolean): number {
  return damageAtRange(spec, distance, headshot);
}


function clampMatchDuration(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return MATCH.DEFAULT_DURATION_MS;
  return Math.min(MATCH.MAX_DURATION_MS, Math.max(MATCH.MIN_DURATION_MS, Math.round(value)));
}

function clampScoreLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return MATCH.DEFAULT_SCORE_LIMIT;
  return Math.min(MATCH.MAX_SCORE_LIMIT, Math.max(MATCH.MIN_SCORE_LIMIT, Math.round(value)));
}
