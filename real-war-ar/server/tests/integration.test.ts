import test from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createGameServer } from '../src/server.js';

/** Small websocket test client with a message inbox. */
class TestClient {
  readonly messages: any[] = [];
  readonly ws: WebSocket;
  private readonly waiters: { type: string; resolve: (m: any) => void; timer: NodeJS.Timeout }[] = [];

  constructor(readonly name: string, url: string) {
    this.ws = new WebSocket(url);
    this.ws.on('message', (raw: WebSocket.RawData) => {
      let parsed: any;
      try {
        parsed = JSON.parse(raw.toString());
      } catch {
        return;
      }
      this.messages.push(parsed);
      if (parsed.type === 'PING') {
        // Answer the server ping so the clock estimator can run.
        this.send({ type: 'PONG', clientTime: Date.now(), serverTime: parsed.serverTime });
      }
      for (let i = this.waiters.length - 1; i >= 0; i--) {
        const waiter = this.waiters[i];
        if (waiter.type === parsed.type) {
          clearTimeout(waiter.timer);
          this.waiters.splice(i, 1);
          waiter.resolve(parsed);
        }
      }
    });
  }

  send(message: unknown): void {
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(message));
  }

  ready(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.ws.once('open', () => resolve());
      this.ws.once('error', reject);
    });
  }

  waitFor(type: string, timeoutMs = 4000): Promise<any> {
    const existing = this.messages.find((m) => m.type === type);
    if (existing) return Promise.resolve(existing);
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        reject(new Error(`timeout while waiting for ${type}`));
      }, timeoutMs);
      this.waiters.push({ type, resolve, timer });
    });
  }

  close(): void {
    this.ws.close();
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('two clients can create a room, calibrate and exchange damage', async (t) => {
  const server = createGameServer({ port: 0, log: () => undefined });
  const port = await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const url = `ws://127.0.0.1:${port}`;
  const alpha = new TestClient('Alpha', url);
  const bravo = new TestClient('Bravo', url);
  await Promise.all([alpha.ready(), bravo.ready()]);

  alpha.send({ type: 'CREATE_ROOM', name: 'Alpha' });
  const welcome = await alpha.waitFor('WELCOME');
  assert.equal(welcome.roomCode.length, 6);
  assert.ok(welcome.weapons.length === 4, 'the weapon table is sent to the client');
  assert.equal(welcome.config.maxHp, 100);

  bravo.send({ type: 'JOIN_ROOM', roomCode: welcome.roomCode, name: 'Bravo' });
  const bravoWelcome = await bravo.waitFor('WELCOME');
  assert.equal(bravoWelcome.roomCode, welcome.roomCode);

  // Both players calibrate the same arena marker.
  for (const client of [alpha, bravo]) {
    client.send({ type: 'CALIBRATE', origin: { x: 0, y: 0, z: 0 }, yaw: 0 });
    client.send({ type: 'PONG', clientTime: Date.now(), serverTime: Date.now() });
  }
  await sleep(100);

  alpha.send({ type: 'START' });
  await sleep(200);
  assert.equal(server.rooms.get(welcome.roomCode)?.active, true);

  // Keep both phones alive for a bit so the tracking gate stays healthy and
  // the spawn protection expires.
  const start = Date.now();
  while (Date.now() - start < 2300) {
    alpha.send({
      type: 'POSE',
      seq: Date.now(),
      t: Date.now(),
      position: { x: 0, y: 1, z: 5 },
      forward: { x: 0, y: 0, z: -1 },
      poseAgeMs: 16,
      tracking: 'OK',
    });
    bravo.send({
      type: 'POSE',
      seq: Date.now(),
      t: Date.now(),
      position: { x: 0, y: 1, z: 0 },
      forward: { x: 0, y: 0, z: -1 },
      poseAgeMs: 16,
      tracking: 'OK',
    });
    await sleep(80);
  }

  alpha.send({
    type: 'FIRE',
    seq: 999999,
    weapon: 'AR7',
    t: Date.now(),
    origin: { x: 0, y: 1, z: 5 },
    direction: { x: 0, y: 0, z: -1 },
    ads: false,
  });

  const damage = await bravo.waitFor('DAMAGE');
  assert.equal(damage.damage, 22);
  assert.equal(damage.hp, 78);

  const shot = await alpha.waitFor('SHOT');
  assert.equal(shot.result, 'HIT');
  assert.equal(shot.weapon, 'AR7');

  const health = await fetch(`http://127.0.0.1:${port}/health`);
  const healthBody = (await health.json()) as any;
  assert.equal(healthBody.ok, true);
  assert.equal(healthBody.players, 2);

  alpha.close();
  bravo.close();
  await sleep(300);
  assert.equal(server.rooms.size, 0, 'the room is removed when it is empty');
});

test('the server rejects messages from a client that never joined a room', async (t) => {
  const server = createGameServer({ port: 0, log: () => undefined });
  const port = await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const client = new TestClient('Stranger', `ws://127.0.0.1:${port}`);
  await client.ready();
  client.send({ type: 'FIRE', seq: 1, weapon: 'AR7', t: Date.now(), origin: { x: 0, y: 0, z: 0 }, direction: { x: 0, y: 0, z: -1 } });
  const error = await client.waitFor('ERROR');
  assert.equal(error.reason, 'NOT_JOINED');
  client.close();
});

test('joining an unknown room fails with a clear error', async (t) => {
  const server = createGameServer({ port: 0, log: () => undefined });
  const port = await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const client = new TestClient('Stranger', `ws://127.0.0.1:${port}`);
  await client.ready();
  client.send({ type: 'JOIN_ROOM', roomCode: 'ZZZZZZ' });
  const error = await client.waitFor('ERROR');
  assert.equal(error.reason, 'ROOM_NOT_FOUND');
  client.close();
});

test('invalid json does not crash the server', async (t) => {
  const server = createGameServer({ port: 0, log: () => undefined });
  const port = await server.listen(0);
  t.after(async () => {
    await server.close();
  });

  const client = new TestClient('Broken', `ws://127.0.0.1:${port}`);
  await client.ready();
  client.ws.send('this is not json');
  const error = await client.waitFor('ERROR');
  assert.equal(error.reason, 'INVALID_JSON');

  // The connection still works afterwards.
  client.send({ type: 'CREATE_ROOM' });
  const welcome = await client.waitFor('WELCOME');
  assert.ok(welcome.roomCode);
  client.close();
});
