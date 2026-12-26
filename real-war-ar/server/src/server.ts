import http from 'node:http';
import crypto from 'node:crypto';
import { WebSocketServer, WebSocket } from 'ws';
import { ANTI_CHEAT, MAX_PLAYERS_PER_ROOM, PROTOCOL_VERSION } from './config.js';
import { TokenBucket } from './antiCheat.js';
import { GameRoom } from './room.js';
import type { ServerMessage } from './protocol.js';

export interface GameServerOptions {
  port?: number;
  /** Hook used by the tests to inspect rooms. */
  log?: (...args: unknown[]) => void;
}

export interface GameServerHandle {
  http: http.Server;
  wss: WebSocketServer;
  rooms: Map<string, GameRoom>;
  listen(port?: number): Promise<number>;
  close(): Promise<void>;
}

interface Session {
  id: string;
  room: GameRoom | null;
  playerId: string | null;
  ip: string;
  name: string;
}

function clientIp(req: http.IncomingMessage): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length) return forwarded.split(',')[0].trim();
  return req.socket.remoteAddress ?? 'unknown';
}

function newRoomCode(rooms: Map<string, GameRoom>): string {
  let code = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  while (rooms.has(code)) code = crypto.randomBytes(4).toString('hex').slice(0, 6).toUpperCase();
  return code;
}

/**
 * Creates the authoritative game server.
 *
 * The transport layer is intentionally thin: it tracks room membership,
 * enforces the per IP message budget and forwards everything else to the
 * transport agnostic `GameRoom`.
 */
export function createGameServer(opts: GameServerOptions = {}): GameServerHandle {
  const log = opts.log ?? ((...args: unknown[]) => console.log(...args));
  const rooms = new Map<string, GameRoom>();
  const sessions = new Map<WebSocket, Session>();
  const buckets = new Map<string, TokenBucket>();
  /** playerId -> socket and playerId -> room, so broadcasts stay O(players). */
  const playerSockets = new Map<string, WebSocket>();
  const playerRooms = new Map<string, GameRoom>();

  const httpServer = http.createServer((req, res) => {
    let players = 0;
    for (const room of rooms.values()) players += room.size;
    if (req.url && req.url.startsWith('/health')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          protocol: PROTOCOL_VERSION,
          rooms: rooms.size,
          players,
          maxPlayersPerRoom: MAX_PLAYERS_PER_ROOM,
        }),
      );
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: true, rooms: rooms.size, protocol: PROTOCOL_VERSION }));
  });

  const wss = new WebSocketServer({ server: httpServer });

  const send = (ws: WebSocket | undefined, message: ServerMessage): void => {
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message));
  };

  const wireRoom = (room: GameRoom): void => {
    room.onSend = (out) => {
      if (out.to === null) {
        for (const player of room.players.values()) {
          send(playerSockets.get(player.id), out.message);
        }
        return;
      }
      send(playerSockets.get(out.to), out.message);
    };
  };

  const leaveRoom = (ws: WebSocket): void => {
    const session = sessions.get(ws);
    if (!session || !session.room || !session.playerId) return;
    const room = session.room;
    room.removePlayer(session.playerId);
    playerSockets.delete(session.playerId);
    playerRooms.delete(session.playerId);
    session.room = null;
    session.playerId = null;
    if (room.size === 0) rooms.delete(room.code);
  };

  const join = (ws: WebSocket, room: GameRoom, name: string): void => {
    const session = sessions.get(ws);
    if (!session) return;
    const player = room.addPlayer(crypto.randomUUID(), name, session.ip);
    if (!player) {
      send(ws, { type: 'ERROR', reason: 'ROOM_FULL' });
      return;
    }
    session.room = room;
    session.playerId = player.id;
    session.name = player.name;
    playerSockets.set(player.id, ws);
    playerRooms.set(player.id, room);
    room.welcome(player);
    room.broadcastRoomState();
  };

  wss.on('connection', (ws: WebSocket, req: http.IncomingMessage) => {
    const ip = clientIp(req);
    const session: Session = { id: crypto.randomUUID(), room: null, playerId: null, ip, name: 'Player' };
    sessions.set(ws, session);
    buckets.set(
      ip,
      buckets.get(ip) ?? new TokenBucket(ANTI_CHEAT.MAX_MSG_BURST, ANTI_CHEAT.MAX_MSG_PER_SEC),
    );

    ws.on('message', (raw) => {
      const bucket = buckets.get(ip);
      if (bucket && !bucket.tryConsume(Date.now())) {
        send(ws, { type: 'ERROR', reason: 'RATE_LIMIT_IP' });
        ws.close(1008, 'rate limit');
        return;
      }

      let message: Record<string, unknown>;
      try {
        const parsed = JSON.parse(raw.toString());
        if (!parsed || typeof parsed !== 'object') throw new Error('not an object');
        message = parsed as Record<string, unknown>;
      } catch {
        send(ws, { type: 'ERROR', reason: 'INVALID_JSON' });
        return;
      }

      const type = message.type;
      if (typeof type !== 'string') {
        send(ws, { type: 'ERROR', reason: 'INVALID_JSON' });
        return;
      }

      if (type === 'CREATE_ROOM') {
        if (session.room) leaveRoom(ws);
        const code = newRoomCode(rooms);
        const room = new GameRoom(code, {
          mode: message.mode === 'ELIMINATION' || message.mode === 'RESPAWN' ? message.mode : undefined,
          durationMs: typeof message.durationMs === 'number' ? message.durationMs : undefined,
          scoreLimit: typeof message.scoreLimit === 'number' ? message.scoreLimit : undefined,
        });
        wireRoom(room);
        rooms.set(code, room);
        join(ws, room, String(message.name ?? 'Player'));
        log(`room ${code} created`);
        return;
      }

      if (type === 'JOIN_ROOM') {
        const code = String(message.roomCode ?? '').trim().toUpperCase();
        const room = rooms.get(code);
        if (!room) {
          send(ws, { type: 'ERROR', reason: 'ROOM_NOT_FOUND' });
          return;
        }
        if (room.size >= MAX_PLAYERS_PER_ROOM) {
          send(ws, { type: 'ERROR', reason: 'ROOM_FULL' });
          return;
        }
        if (session.room) leaveRoom(ws);
        join(ws, room, String(message.name ?? 'Player'));
        log(`player joined room ${code}`);
        return;
      }

      if (type === 'LEAVE_ROOM') {
        leaveRoom(ws);
        return;
      }

      if (!session.room || !session.playerId) {
        send(ws, { type: 'ERROR', reason: 'NOT_JOINED' });
        return;
      }

      session.room.handle(session.playerId, message);
    });

    ws.on('close', () => {
      leaveRoom(ws);
      sessions.delete(ws);
    });

    ws.on('error', () => {
      /* client disconnects are handled by the close handler */
    });
  });

  const ticker = setInterval(() => {
    for (const room of rooms.values()) room.tick();
  }, 1000 / 15);
  ticker.unref?.();

  return {
    http: httpServer,
    wss,
    rooms,
    listen(port = opts.port ?? Number(process.env.PORT ?? 8080)) {
      return new Promise<number>((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const address = httpServer.address();
          const actual = typeof address === 'object' && address ? address.port : port;
          log(`REAL WAR AR server listening on :${actual}`);
          resolve(actual);
        });
      });
    },
    async close() {
      clearInterval(ticker);
      for (const client of wss.clients) client.terminate();
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      await new Promise<void>((resolve) => httpServer.close(() => resolve()));
    },
  };
}
