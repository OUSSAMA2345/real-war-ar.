import { mulberry32 } from '../src/rng.js';
import { GameRoom, type Outbound, type Player } from '../src/room.js';
import type { Vec3 } from '../src/math/vec.js';

/** Shared helpers for the room level tests. */
export class Harness {
  now = 1_700_000_000_000;
  readonly room: GameRoom;
  readonly sent: Outbound[] = [];
  private readonly seqs = new Map<string, number>();

  constructor(code = 'TEST01') {
    this.room = new GameRoom(code, { now: () => this.now, rng: mulberry32(20260226) });
    this.room.onSend = (out) => this.sent.push(out);
  }

  advance(ms: number): void {
    this.now += ms;
  }

  tick(times = 1): void {
    for (let i = 0; i < times; i++) this.room.tick();
  }

  add(id: string, name = id): Player {
    const player = this.room.addPlayer(id, name, '127.0.0.1');
    if (!player) throw new Error('player not added');
    this.seqs.set(id, 0);
    return player;
  }

  nextSeq(id: string): number {
    const next = (this.seqs.get(id) ?? 0) + 1;
    this.seqs.set(id, next);
    return next;
  }

  /** Player clock is identical to the server clock (delta = 0). */
  syncClock(player: Player): void {
    player.clock.update(this.now, this.now, this.now);
  }

  calibrate(player: Player, origin: Vec3 = { x: 0, y: 0, z: 0 }, yaw = 0): void {
    this.room.handle(player.id, { type: 'CALIBRATE', origin, yaw });
  }

  pose(
    player: Player,
    position: Vec3,
    forward: Vec3 = { x: 0, y: 0, z: -1 },
    extra: Record<string, unknown> = {},
    syncClock = true,
  ): void {
    if (syncClock) this.syncClock(player);
    this.room.handle(player.id, {
      type: 'POSE',
      seq: this.nextSeq(player.id),
      t: this.now,
      position,
      forward,
      poseAgeMs: 16,
      tracking: 'OK',
      ...extra,
    });
  }

  fire(
    player: Player,
    origin: Vec3,
    direction: Vec3,
    weapon = 'AR7',
    extra: Record<string, unknown> = {},
  ): void {
    this.room.handle(player.id, {
      type: 'FIRE',
      seq: this.nextSeq(player.id),
      weapon,
      t: this.now,
      origin,
      direction,
      ads: false,
      ...extra,
    });
  }

  /**
   * Advances the clock in small steps while the given players keep sending
   * poses, so the tracking gate stays healthy.
   */
  hold(players: Player[], positions: Vec3[], ms: number, stepMs = 50): void {
    const steps = Math.max(1, Math.ceil(ms / stepMs));
    for (let i = 0; i < steps; i++) {
      this.advance(stepMs);
      players.forEach((player, index) => {
        this.pose(player, positions[index] ?? positions[0]);
      });
    }
  }

  /** All messages of a type that were sent to a specific player. */
  messagesTo(playerId: string, type: string): any[] {
    return this.sent.filter((o) => o.to === playerId && o.message.type === type).map((o) => o.message);
  }

  /** All messages of a type that were broadcast. */
  broadcasts(type: string): any[] {
    return this.sent.filter((o) => o.to === null && o.message.type === type).map((o) => o.message);
  }

  lastTo(playerId: string, type: string): any | undefined {
    const list = this.messagesTo(playerId, type);
    return list.length ? list[list.length - 1] : undefined;
  }

  lastBroadcast(type: string): any | undefined {
    const list = this.broadcasts(type);
    return list.length ? list[list.length - 1] : undefined;
  }

  clear(): void {
    this.sent.length = 0;
  }
}

export function dirTo(from: Vec3, to: Vec3): Vec3 {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const dz = to.z - from.z;
  const n = Math.hypot(dx, dy, dz) || 1;
  return { x: dx / n, y: dy / n, z: dz / n };
}
