package com.realwar.ar.game

import android.content.Context
import android.util.Log
import com.realwar.ar.ar.ArController
import com.realwar.ar.ar.TrackingGate
import com.realwar.ar.ar.TrackingQuality
import com.realwar.ar.core.ArenaFrame
import com.realwar.ar.core.Geometry
import com.realwar.ar.core.Vec3
import com.realwar.ar.net.GameClient
import com.realwar.ar.net.RemotePlayer
import com.realwar.ar.net.ServerEvent
import com.realwar.ar.ui.Haptics
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Connects the AR session, the network client and the HUD state.
 *
 * The controller never decides anything about hits or health - it only sends
 * intent to the server and visualises what the server answers.
 */
class GameController(
    private val context: Context,
    private val scope: CoroutineScope,
    val ar: ArController,
    val client: GameClient,
    val state: GameStateHolder,
) {

    private val gate = TrackingGate()
    private var poseJob: Job? = null
    private var eventJob: Job? = null

    /** Recoil animation of the view model (0..1). */
    var recoil: Float = 0f
        private set

    /** Muzzle flash animation of the view model (0..1). */
    var muzzleFlash: Float = 0f
        private set

    /** Virtual movement offset inside the arena, in frame meters. */
    private var moveTarget = Vec3.ZERO
    private var moveCurrent = Vec3.ZERO

    /** Heading of the player relative to the arena frame, in degrees. */
    var headingDeg: Float = 0f
        private set

    /** Bearing towards the arena marker, in degrees. */
    var markerBearingDeg: Float = 0f
        private set

    /** Aim direction of the player in frame space. */
    var viewDirFrame: Vec3 = Vec3.FORWARD
        private set

    /** Called whenever the arena frame changes so the renderer can update. */
    var onArenaFrame: ((ArenaFrame) -> Unit)? = null

    fun start() {
        observeServer()
        observeAr()
    }

    fun stop() {
        poseJob?.cancel()
        eventJob?.cancel()
    }

    // ------------------------------------------------------------------- ar

    private fun observeAr() {
        poseJob?.cancel()
        poseJob = scope.launch {
            var last = 0L
            while (isActive) {
                val now = System.currentTimeMillis()
                val quality = ar.tracking.value
                val age = ar.poseAgeMs()
                val tracking = gate.update(now, quality, age)

                state.tracking = tracking
                state.firingDisabled = gate.firingDisabled
                if (tracking != TrackingQuality.OK && last != tracking.ordinal) {
                    last = tracking.ordinal
                    Haptics.warning(context)
                } else if (tracking == TrackingQuality.OK) {
                    last = 0
                }

                updateMoveOffset()
                updateViewAngles()

                if (state.connected && state.calibrated) {
                    val pose = ar.pose.value
                    client.sendPose(
                        seq = client.nextSeq(),
                        position = reportedPosition(pose.position),
                        forward = pose.forward,
                        poseAgeMs = age,
                        tracking = tracking.name,
                    )
                }

                // Recoil and muzzle flash decay.
                if (recoil > 0f) recoil = (recoil - 0.12f).coerceAtLeast(0f)
                if (muzzleFlash > 0f) muzzleFlash = (muzzleFlash - 0.18f).coerceAtLeast(0f)

                delay(50L)
            }
        }
    }

    private fun updateViewAngles() {
        val pose = ar.pose.value
        val frame = state.arenaFrame
        val playerFrame = frame.toFrame(pose.position)
        val toMarker = Vec3.ZERO - playerFrame
        markerBearingDeg = Geometry.yawOf(toMarker)
        headingDeg = Geometry.yawOf(pose.forward) - frame.yawDeg
        viewDirFrame = frame.dirToFrame(pose.forward).normalized()
    }

    /** Smoothly moves the virtual position towards the stick input. */
    private fun updateMoveOffset() {
        val step = 0.12f
        moveCurrent = Vec3(
            Geometry.lerp(moveCurrent.x, moveTarget.x, step),
            0f,
            Geometry.lerp(moveCurrent.z, moveTarget.z, step),
        )
    }

    /** The position that is reported to the server (AR pose + virtual offset). */
    private fun reportedPosition(arPosition: Vec3): Vec3 {
        val frame = state.arenaFrame
        val offsetWorld = frame.dirToWorld(moveCurrent)
        return arPosition + offsetWorld
    }

    fun onMove(x: Float, y: Float) {
        // The stick pushes the avatar up to three meters inside the arena.
        val limit = 3f
        moveTarget = Vec3(
            Geometry.clamp(x * limit, -limit, limit),
            0f,
            Geometry.clamp(y * limit, -limit, limit),
        )
    }

    // -------------------------------------------------------------- network

    private fun observeServer() {
        eventJob?.cancel()
        eventJob = scope.launch {
            client.events.collect { event -> onServerEvent(event) }
        }
    }

    private fun onServerEvent(event: ServerEvent) {
        when (event) {
            is ServerEvent.Welcome -> {
                state.playerId = event.playerId
                state.roomCode = event.roomCode
                state.statusText = "Connected as ${state.playerName} in room ${event.roomCode}"
            }

            is ServerEvent.RoomState -> {
                state.roomCode = event.roomCode
                state.matchActive = event.active
                state.players = event.players.associateBy { it.id }
                applyLocalPlayer(event.players)
            }

            is ServerEvent.ArenaFrameUpdate -> {
                val frame = ArenaFrame(event.origin, event.yawDeg)
                state.arenaFrame = frame
                state.calibrated = true
                onArenaFrame?.invoke(frame)
            }

            is ServerEvent.State -> {
                state.players = event.players.associateBy { it.id }
                applyLocalPlayer(event.players)
            }

            is ServerEvent.Shot -> {
                if (event.shooterId == state.playerId) {
                    when (event.result) {
                        "HIT" -> {
                            state.hits += 1
                            state.hitMarkerAt = System.currentTimeMillis()
                            state.hitMarkerKill = false
                            Haptics.hit(context)
                        }
                        "KILL" -> {
                            state.hits += 1
                            state.hitMarkerAt = System.currentTimeMillis()
                            state.hitMarkerKill = true
                            Haptics.kill(context)
                        }
                        else -> Unit
                    }
                }
            }

            is ServerEvent.Damage -> {
                if (event.attackerId != state.playerId) {
                    state.hp = event.hp
                    state.damageArc = DamageArc(
                        dirX = event.dirX,
                        dirZ = event.dirZ,
                        amount = event.damage,
                        headshot = event.headshot,
                        at = System.currentTimeMillis(),
                    )
                    Haptics.damage(context)
                }
            }

            is ServerEvent.Death -> {
                val killer = state.players[event.killerId]?.name ?: "ARENA"
                val victim = state.players[event.victimId]?.name ?: "PLAYER"
                state.pushKillFeed(
                    KillEntry(
                        killer = killer,
                        victim = victim,
                        weapon = event.weapon,
                        headshot = event.headshot,
                        at = System.currentTimeMillis(),
                    ),
                )
                if (event.victimId == state.playerId) {
                    state.alive = false
                }
            }

            is ServerEvent.Respawn -> {
                if (event.playerId == state.playerId) {
                    state.alive = true
                    state.hp = 100
                    state.protectionUntil = event.protectionUntil
                }
            }

            is ServerEvent.ReloadStart -> {
                if (event.playerId == state.playerId) {
                    state.reloading = true
                    state.reloadEndsAt = System.currentTimeMillis() + event.durationMs
                    Haptics.reload(context)
                }
            }

            is ServerEvent.ReloadEnd -> {
                if (event.playerId == state.playerId) {
                    state.reloading = false
                }
            }

            is ServerEvent.WeaponChanged -> {
                state.players[event.playerId]?.let {
                    state.players = state.players + (event.playerId to it.copy(weapon = event.weapon))
                }
            }

            is ServerEvent.Failure -> {
                state.lastError = event.detail ?: event.reason
                Log.w(TAG, "server error: ${event.reason} ${event.detail ?: ""}")
            }

            else -> Unit
        }
    }

    /** Copies the authoritative state of the local player into the HUD state. */
    private fun applyLocalPlayer(players: List<RemotePlayer>) {
        val me = players.firstOrNull { it.id == state.playerId } ?: return
        state.hp = me.hp
        state.alive = me.alive
        state.weapon = me.weapon
        state.ammo = me.ammo
        state.magazine = me.magazine
        state.reloading = me.reloading
        state.respawnAt = me.respawnAt
        state.protectionUntil = me.protectedUntil
        if (me.reloading) {
            state.reloadEndsAt = me.reloadEndsAt
        }
    }

    // --------------------------------------------------------------- actions

    /** Calibrates the arena frame at the current camera pose. */
    fun calibrate() {
        val pose = ar.pose.value
        if (pose.quality != TrackingQuality.OK) {
            state.lastError = "Tracking is not stable enough to calibrate"
            return
        }
        val frame = ArenaFrame(origin = pose.position, yawDeg = Geometry.yawOf(pose.forward))
        state.arenaFrame = frame
        client.sendCalibration(frame)
        state.calibrated = true
        state.statusText = "Arena frame calibrated"
        onArenaFrame?.invoke(frame)
    }

    fun fire() {
        if (state.firingDisabled) {
            state.lastError = "Firing disabled until the tracking is stable"
            return
        }
        if (!state.alive) {
            client.sendRespawn()
            return
        }
        if (state.reloading) return
        if (state.ammo <= 0) {
            reload()
            return
        }
        val pose = ar.pose.value
        client.sendFire(
            seq = client.nextSeq(),
            weapon = state.weapon,
            origin = reportedPosition(pose.position),
            direction = pose.forward,
            ads = state.ads,
        )
        state.shotsFired += 1
        recoil = 1f
        muzzleFlash = 1f
        Haptics.shot(context)
        predictLocalHit(pose)
    }

    /** Instant feedback while the authoritative answer is still in flight. */
    private fun predictLocalHit(pose: com.realwar.ar.ar.ArPose) {
        val weapon = state.weapon
        val origin = reportedPosition(pose.position)
        for (player in state.players.values) {
            if (player.id == state.playerId || !player.alive) continue
            val prediction = Combat.predict(origin, pose.forward, player.position, weapon, state.ads)
            if (prediction.hit) {
                state.hitMarkerAt = System.currentTimeMillis()
                state.hitMarkerKill = false
                Haptics.hit(context)
                return
            }
        }
    }

    fun reload() {
        if (state.reloading) return
        if (state.ammo >= state.magazine) return
        client.sendReload(state.weapon)
    }

    fun toggleAds() {
        state.ads = !state.ads
    }

    fun switchWeapon(weapon: Weapon) {
        if (weapon == state.weapon) return
        client.sendSwitchWeapon(weapon)
        state.weapon = weapon
        state.magazine = weapon.magazine
        state.ammo = weapon.magazine
    }

    fun startMatch() {
        client.startMatch()
    }

    fun createRoom() {
        client.createRoom(state.playerName)
    }

    fun joinRoom(code: String) {
        client.joinRoom(code, state.playerName)
    }

    companion object {
        private const val TAG = "GameController"
    }
}
