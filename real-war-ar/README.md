# REAL WAR AR

Real-world multiplayer AR shooter. **Native Kotlin + ARCore Android client**, **Node.js authoritative
WebSocket server**. The phone *is* the player: the rear camera feeds the AR view, the ARCore pose is
your position in the arena and every hit is validated by the server.

> **Safety first.** Never use this game while walking near traffic or other hazards.
> Virtual gameplay only.

---

## 1. What this release contains

This release turns the reconstructed starter into a playable, server-authoritative AR shooter:

| Area | Status |
| --- | --- |
| Authoritative server with 4 weapons, lag compensation and anti cheat | **implemented + unit tested** |
| HUD (crosshair, hit marker, damage arc, compass, kill feed, health, ammo, buttons, banners) | **implemented** |
| Procedural weapon view models with recoil, muzzle flash and reload animation | **implemented** (code drawn, no assets) |
| ARCore session, camera feed and procedural arena markers (OpenGL) | **implemented, not device tested** |
| 4 weapon system on client and server | **implemented** |
| Backend bug hunt, new test suites, green test run | **done – see section 7** |

Honest limitations: the Android APK was **not** compiled and **not** tested on a physical ARCore phone
in this environment (no Android SDK / JDK available in the sandbox). The server is fully compiled,
linted by the TypeScript compiler and covered by an automated test suite that runs green.

---

## 2. Repository layout

```
real-war-ar/
├── server/                      # Node.js 22 + TypeScript authoritative server
│   ├── src/
│   │   ├── index.ts             # entry point
│   │   ├── server.ts            # WebSocket transport, per IP budget, room registry
│   │   ├── room.ts              # authoritative game logic (transport agnostic)
│   │   ├── weapons.ts           # the four weapons + damage falloff + spread
│   │   ├── config.ts            # every tunable of the design review
│   │   ├── protocol.ts          # typed client/server messages
│   │   ├── clock.ts             # client clock estimation (serverTime = clientTime + delta)
│   │   ├── history.ts           # 2s / 15Hz pose history for lag compensation
│   │   ├── tracking.ts          # tracking hysteresis (degraded -> firing disabled)
│   │   ├── antiCheat.ts         # speed, teleport, aim snap, replay, rate limit
│   │   ├── frame.ts             # arena frame (origin + marker yaw) transforms
│   │   ├── rng.ts               # deterministic RNG for reproducible spread
│   │   └── math/                # vectors and ray/AABB
│   └── tests/                   # 90 automated tests (node:test)
└── android/                     # native Kotlin + ARCore + Jetpack Compose client
    └── app/src/main/java/com/realwar/ar/
        ├── MainActivity.kt      # activity, permissions, lobby / HUD switching
        ├── core/                # geometry, vectors, arena frame
        ├── ar/                  # ARCore session, GL renderer, tracking gate
        ├── net/                 # websocket client + typed protocol
        ├── game/                # weapon table, game state, controller
        └── ui/                  # HUD, menus, procedural weapon view models
```

---

## 3. Running the server

```bash
cd server
npm install          # npm ci works as well, the lock file points at registry.npmjs.org
npm test             # compiles the TypeScript and runs the whole test suite
npm start            # starts the authoritative server on :8080 (PORT overrides)
```

Useful environment variables:

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | HTTP + WebSocket port |

Health check: `GET /health` returns `{"ok":true,"rooms":n,"players":m,"protocol":3}`.

Docker:

```bash
cd server
docker build -t real-war-ar-server .
docker run --rm -p 8080:8080 real-war-ar-server
```

---

## 4. Running the Android client

Requirements: Android Studio (Ladybug or newer), JDK 17, Android SDK 35, and a **physical ARCore
phone** (the game needs a rear camera and ARCore – emulators do not provide it).

1. Open the `android/` folder in Android Studio and let it sync Gradle. (The repository does not
   contain a Gradle wrapper – Android Studio provides its own, CI installs Gradle 8.10.2.)
2. Build & install the debug APK on the phone (`app` module → *Run*).
3. Start the server on a machine reachable from the phone (`npm start`).
4. In the lobby enter the server address, for example `ws://192.168.1.20:8080`
   (`ws://10.0.2.2:8080` points at the host from the Android emulator).
5. **Calibrate the arena marker**: stand at the marker, look along the arena axis and press
   *CALIBRATE MARKER*. The first player who calibrates defines the arena frame (origin + yaw);
   every hitbox in the match is aligned to that frame.
6. A second player joins with the room code, the host presses *START MATCH*.

---

## 5. Implemented game rules

### 5.1 Hitbox and arena frame

* Player hitbox: **1m x 1m x 2m**, centered on the phone, **axis aligned to the arena frame**.
* The arena frame is defined **once at calibration** (origin + marker yaw) and never rotates with
  the phone. The server transforms every pose and every shot ray into that frame.
* The server expands the hitbox by **0.15m** for the ray test (forgiving near misses).
* **Head band**: the top 0.4m of the 2m hitbox, i.e. more than **1.6m above the base** of the box.

### 5.2 Tracking thresholds (identical on client and server)

| Signal | Value |
| --- | --- |
| Degraded | ARCore reports `LIMITED` **or** the pose is older than **250ms** |
| Lost | ARCore reports `LOST` or the pose is older than 1s |
| Firing disabled | after **500ms** of continuous degraded/lost tracking |
| Firing re-enabled | after **1s** of stable tracking |

The HUD shows an amber *TRACKING DEGRADED* banner and a red
*TRACKING LOST - FIRING DISABLED* banner (both with haptics).

### 5.3 Weapons

| Weapon | Body | Head | RPM | Mag | Reload | Eff. range | Max range | Spread hip / ADS |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| AR-7 Lancer | 22 | 33 | 600 | 30 | 1.8s | 25m | 80m | 1.8° / 0.6° |
| SMG-9 Wasp | 14 | 21 | 900 | 40 | 1.6s | 8m | 30m | 2.5° / 1.0° |
| SG-12 Breacher | 8 × 13 | 8 × 19 | 70 | 6 | 2.8s | 5m | 20m | 4.0° / 3.0° |
| LR-50 Longbow | 85 | 150 | 45 | 5 | 2.6s | 120m | 250m | 5.0° / 0.15° |

* Damage falls off linearly from the effective range to **50% at the maximum range**, nothing beyond.
* The SG-12 fires 8 independent pellets, each with its own spread inside the cone.
* The server owns ammo, reload timers, fire rate and the equipped weapon.

### 5.4 Server authority and anti cheat

The client only sends **intent** (`POSE`, `FIRE`, `RELOAD`, `SWITCH_WEAPON`, `RESPAWN`,
`CALIBRATE`). The server decides everything:

| Check | Rule |
| --- | --- |
| Clock correction | `serverTime = clientTime + delta`, delta from the ping/pong round trip |
| Shot timestamp | must be inside `[now - 2s, now + 60ms]` |
| Tracking gate | the server refuses shots when the pose is older than 250ms |
| Origin plausibility | the shot origin must be within **0.5m** of the last known pose |
| Fire rate | `60000 / rpm` with **10% tolerance**, plus a hard server side limit |
| Ammo / reload | shots during a reload or with an empty magazine are rejected |
| Anti replay | monotonic `seq` per pose and per shot, duplicates are rejected |
| Speed | poses faster than **3.5m/s** are clamped and counted |
| Teleport | more than **2m within 100ms** is clamped and counted |
| Aim bot | more than **30° within 50ms**, repeated 3 times inside a second, locks the trigger |
| Message budget | more than **200 messages/second** per IP closes the socket |
| Lag compensation | targets are rewound to the shot time (2s history sampled at 15Hz) |
| Damage order | simultaneous hits are resolved in the server receive order |
| Spawn | 3s respawn delay, 2s spawn protection (damage is absorbed) |

Three anti cheat strikes of the same kind flag the player and block firing permanently.

### 5.5 HUD specification (landscape)

| Element | Spec |
| --- | --- |
| Safe area | 24dp |
| Minimum text | 14sp on a 40% black scrim |
| Crosshair | 12dp |
| Hit marker | 120ms, red and 200ms on a kill |
| Damage arc | direction aware arc around the crosshair |
| Compass | 240 x 32dp, top center, **no minimap** |
| Kill feed | top right, 3 entries maximum |
| Health | 180 x 12dp, bottom left |
| Ammo | 32sp, bottom right |
| FIRE button | 80dp (hold to fire with automatic weapons) |
| Reload button | 56dp |
| ADS button | 56dp, FOV 65° → 40° (digital zoom of the camera feed) |
| Movement stick | 120dp |
| Respawn | 3s countdown, 2s protection indicator |

All weapon view models are **drawn procedurally in code** (polygons, gradients, particles) - the
project contains no models, textures, icons or third party assets.

---

## 6. Protocol

Client → server:

```
CREATE_ROOM {name?}            JOIN_ROOM {roomCode, name?}      LEAVE_ROOM
CALIBRATE {origin{x,y,z}, yaw} START
POSE  {seq, t, position, forward, poseAgeMs, tracking}
FIRE  {seq, weapon, t, origin, direction, ads}
RELOAD{seq, weapon?}           SWITCH_WEAPON {weapon}            RESPAWN
PING  {clientTime}             PONG {clientTime, serverTime}
```

Server → client:

```
WELCOME {playerId, roomCode, serverTime, protocol, weapons, config}
ROOM_STATE {roomCode, active, players[]}        STATE {serverTime, players[]}
ARENA_FRAME {origin, yaw}
SHOT {shooterId, weapon, result, damage, victimId, headshot, distance, protectedVictim}
DAMAGE {attackerId, damage, hp, headshot, dirX, dirZ}
DEATH {victimId, killerId, weapon, headshot}   RESPAWN {playerId, position, protectionUntil}
RELOAD_START {playerId, weapon, durationMs}     RELOAD_END {playerId, weapon}
WEAPON_CHANGED {playerId, weapon, ammo}         PING {id, serverTime}   PONG {...}
ERROR {reason, detail?}                         KICK {reason}
```

All timestamps are milliseconds in the sender's clock domain, the server converts them with the
estimated clock offset.

---

## 7. Tests

```bash
cd server && npm test
```

The test run compiles the whole server with `tsc` and then executes the `node:test` suites:

| Suite | Tests | Covers |
| --- | --- | --- |
| `tests/math.test.ts` | 15 | vectors, hitbox, ray/AABB, arena frame maths |
| `tests/weapons.test.ts` | 11 | weapon table, fire rate, damage falloff, spread cone |
| `tests/antiCheat.test.ts` | 12 | token bucket, sequence guard, speed, teleport, aim snaps |
| `tests/history.test.ts` | 6 | 2s / 15Hz pose history and rewind interpolation |
| `tests/tracking.test.ts` | 7 | tracking hysteresis (500ms off / 1s on) |
| `tests/clock.test.ts` | 6 | client clock estimation |
| `tests/room.test.ts` | 29 | damage, head shots, falloff, ammo, reload, respawn, protection, lag compensation, replay, origin plausibility, frame mismatch, aim bot |
| `tests/integration.test.ts` | 4 | two real WebSocket clients: room, calibration, hit, health endpoint, invalid JSON |

**Result of the last run: 90 tests, 90 passed, 0 failed.**

---

## 8. What changed in this release

**Server (new)**
* `config.ts`, `protocol.ts`, `weapons.ts`, `clock.ts`, `history.ts`, `tracking.ts`,
  `antiCheat.ts`, `frame.ts`, `rng.ts`, `room.ts`, `server.ts` – complete authoritative game logic.
* Room capacity raised from 2 to **10** players, respawn loop, spawn protection, kill feed.
* Lag compensation with a 2s pose history at 15Hz and clock correction.
* Anti cheat: speed, teleport, aim snap, replay, origin plausibility, IP message budget.
* `package-lock.json` now resolves against `registry.npmjs.org` (the old private feed URLs were
  unreachable and broke `npm install`).

**Server (fixed)**
* The old server applied a flat 25 damage per hit, ignored the weapon table, had no reload or ammo
  state, no respawn, no lag compensation, no anti cheat and stopped the match on the first kill.
* `hitbox()` was rotated with the phone; it is now axis aligned to the arena frame.

**Android (new)**
* Full ARCore session handling, camera feed and procedural arena markers in OpenGL.
* Landscape HUD with crosshair, hit marker, damage arc, compass, kill feed, health bar, ammo
  counter, fire / reload / ADS buttons, movement stick, tracking banners and respawn overlay.
* Procedural weapon view models for all four weapons with recoil, muzzle flash and reload motion.
* Weapon switcher, movement stick, haptics for shot / hit / kill / damage / reload / warning.
* Typed network protocol, ping/pong clock sync, pose streaming at 20Hz.

**Docs and CI**
* This README replaces the "reconstructed starter" documentation.
* Two GitHub Actions workflows are included in `real-war-ar/.github/workflows/`
  (`server-tests.yml` runs the 90 backend tests, `android-debug.yml` builds the debug APK). The
  project lives in the `real-war-ar/` subdirectory of the repository, but GitHub only reads
  workflow definitions from `.github/workflows/` **at the repository root** - copy them there once
  to activate the automation:

  ```bash
  cp real-war-ar/.github/workflows/*.yml .github/workflows/
  ```

---

## 9. Safety

This is a virtual shooter. Do not play while walking near traffic, on stairs or in any place where
losing the phone would be dangerous. The in game lobby repeats this warning.
