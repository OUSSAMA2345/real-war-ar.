package com.realwar.ar.game

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import com.realwar.ar.ar.TrackingQuality
import com.realwar.ar.core.ArenaFrame
import com.realwar.ar.net.RemotePlayer

/** One entry of the kill feed (top right, three entries maximum). */
data class KillEntry(
    val killer: String,
    val victim: String,
    val weapon: Weapon,
    val headshot: Boolean,
    val at: Long,
)

/** Directional damage indicator (arc around the crosshair). */
data class DamageArc(
    val dirX: Float,
    val dirZ: Float,
    val amount: Int,
    val headshot: Boolean,
    val at: Long,
)

/**
 * Client side game state.
 *
 * Everything the HUD needs, kept as Compose state so the UI reacts instantly.
 * Health, kills and ammo are always overwritten by the server, the client
 * only predicts for feedback.
 */
class GameStateHolder {

    var playerId: String by mutableStateOf("")
    var roomCode: String by mutableStateOf("")
    var playerName: String by mutableStateOf("Player")
    var connected: Boolean by mutableStateOf(false)
    var statusText: String by mutableStateOf("Not connected")
    var lastError: String by mutableStateOf("")

    var matchActive: Boolean by mutableStateOf(false)
    var calibrated: Boolean by mutableStateOf(false)

    var hp: Int by mutableStateOf(100)
    var alive: Boolean by mutableStateOf(true)
    var respawnAt: Long by mutableStateOf(0L)
    var protectionUntil: Long by mutableStateOf(0L)

    var weapon: Weapon by mutableStateOf(Weapon.AR7)
    var ammo: Int by mutableStateOf(Weapon.AR7.magazine)
    var magazine: Int by mutableStateOf(Weapon.AR7.magazine)
    var reloading: Boolean by mutableStateOf(false)
    var reloadEndsAt: Long by mutableStateOf(0L)

    var players: Map<String, RemotePlayer> by mutableStateOf(emptyMap())

    var killfeed: List<KillEntry> by mutableStateOf(emptyList())
    var tracking: TrackingQuality by mutableStateOf(TrackingQuality.OK)
    var firingDisabled: Boolean by mutableStateOf(false)

    /** Timestamp of the last hit marker and whether it was a kill. */
    var hitMarkerAt: Long by mutableStateOf(0L)
    var hitMarkerKill: Boolean by mutableStateOf(false)
    var damageArc: DamageArc? by mutableStateOf(null)

    var ads: Boolean by mutableStateOf(false)
    var arenaFrame: ArenaFrame by mutableStateOf(ArenaFrame.IDENTITY)

    var shotsFired: Int by mutableStateOf(0)
    var hits: Int by mutableStateOf(0)

    /** Set while the local player is looking at the last damage direction. */
    fun pushKillFeed(entry: KillEntry) {
        killfeed = (listOf(entry) + killfeed).take(3)
    }

    fun clearKillFeed() {
        killfeed = emptyList()
    }
}
