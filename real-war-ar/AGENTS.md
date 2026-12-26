# Agent instructions
Keep phone = player, 1m x 1m x 2m world-aligned hitbox, no body identification. Validate hits on server. Do not claim builds or device tests passed without logs. Do not deploy paid services without approval. Prioritize shared spatial localization before gameplay polish.

# Architecture (as implemented)
- The arena frame (origin + marker yaw) is the shared spatial reference. It is defined once at
  calibration, sent to the server as `CALIBRATE` and used by the server to transform every pose and
  every shot ray. The hitbox never rotates with the phone.
- The server is the only authority: clients send intent (pose, fire, reload, weapon switch) and the
  server answers with state. Never trust client side damage, ammo or position values.
- All tunables live in `server/src/config.ts` and `server/src/weapons.ts`; the Android client mirrors
  them in `game/Weapon.kt`. Change both together.
- Backend changes need a green `cd server && npm test` (100 tests). Android code cannot be compiled in
  the sandbox - never claim an APK build or a device test without a log.

# Conventions
- TypeScript: strict mode, ESM (`NodeNext`), 2 space indent, no `any` in the game logic.
- Kotlin: 4 space indent, Compose for the UI, no external assets - every visual is drawn in code.
- Protocol changes must be applied to `server/src/protocol.ts` and
  `android/.../net/Protocol.kt` in the same commit.
