package com.realwar.ar.net

import com.realwar.ar.core.Vec3
import com.realwar.ar.game.Weapon
import org.json.JSONObject

/** A player as the server describes it in the state snapshots. */
data class RemotePlayer(
    val id: String,
    val name: String,
    val hp: Int,
    val alive: Boolean,
    val calibrated: Boolean,
    val weapon: Weapon,
    val ammo: Int,
    val magazine: Int,
    val reloading: Boolean,
    val reloadEndsAt: Long,
    val protectedUntil: Long,
    val respawnAt: Long,
    val position: Vec3,
    val forward: Vec3,
    val kills: Int,
    val deaths: Int,
    val score: Int = 0,
    val damageDealt: Int = 0,
    val grenadeCooldownEndsAt: Long = 0L,
)

data class ScoreboardEntry(
    val playerId: String,
    val name: String,
    val score: Int,
    val kills: Int,
    val deaths: Int,
    val damageDealt: Int,
    val hp: Int,
    val alive: Boolean,
)

data class Pickup(
    val id: String,
    val kind: String,
    val position: Vec3,
    val available: Boolean,
    val respawnAt: Long,
)

/** Everything the server can tell the client. */
sealed class ServerEvent {
    data class Welcome(
        val playerId: String,
        val roomCode: String,
        val serverTime: Long,
        val config: Map<String, Double>,
    ) : ServerEvent()

    data class RoomState(
        val roomCode: String,
        val active: Boolean,
        val players: List<RemotePlayer>,
    ) : ServerEvent()

    data class ArenaFrameUpdate(val origin: Vec3, val yawDeg: Float) : ServerEvent()

    data class State(val serverTime: Long, val players: List<RemotePlayer>) : ServerEvent()

    data class Shot(
        val shooterId: String,
        val weapon: Weapon,
        val result: String,
        val damage: Int,
        val victimId: String?,
        val headshot: Boolean,
        val distance: Float,
        val protectedVictim: Boolean,
    ) : ServerEvent()

    data class Damage(
        val attackerId: String,
        val damage: Int,
        val hp: Int,
        val headshot: Boolean,
        val dirX: Float,
        val dirZ: Float,
    ) : ServerEvent()

    data class Death(
        val victimId: String,
        val killerId: String,
        val weapon: Weapon,
        val headshot: Boolean,
    ) : ServerEvent()

    data class Respawn(val playerId: String, val position: Vec3, val protectionUntil: Long) : ServerEvent()

    data class ReloadStart(val playerId: String, val weapon: Weapon, val durationMs: Long) : ServerEvent()

    data class ReloadEnd(val playerId: String, val weapon: Weapon) : ServerEvent()

    data class WeaponChanged(val playerId: String, val weapon: Weapon, val ammo: Int) : ServerEvent()

    data class ServerPing(val id: Int, val serverTime: Long) : ServerEvent()

    data class Pong(val clientTime: Long, val serverTime: Long) : ServerEvent()

    data class MatchStart(val mode: String, val endsAt: Long, val scoreboard: List<ScoreboardEntry>) : ServerEvent()

    data class MatchEnd(
        val winnerId: String?,
        val winnerName: String?,
        val reason: String,
        val scoreboard: List<ScoreboardEntry>,
    ) : ServerEvent()

    data class Scoreboard(val mode: String, val remainingMs: Long, val entries: List<ScoreboardEntry>) : ServerEvent()

    data class PickupSpawned(val pickup: Pickup) : ServerEvent()

    data class PickupTaken(val pickupId: String, val kind: String, val playerId: String, val hp: Int) : ServerEvent()

    data class GrenadeThrown(val grenadeId: String, val playerId: String, val position: Vec3, val explodeAt: Long, val cooldownEndsAt: Long) : ServerEvent()

    data class GrenadeExploded(val grenadeId: String, val playerId: String, val position: Vec3) : ServerEvent()

    data class Failure(val reason: String, val detail: String?) : ServerEvent()
}

/** JSON helpers shared by the encoder and the decoder. */
object Protocol {

    fun encodeVec(v: Vec3): JSONObject = JSONObject()
        .put("x", v.x.toDouble())
        .put("y", v.y.toDouble())
        .put("z", v.z.toDouble())

    fun decodeVec(json: JSONObject?, key: String): Vec3 {
        if (json == null) return Vec3.ZERO
        val o = json.optJSONObject(key) ?: return Vec3.ZERO
        return Vec3(
            o.optDouble("x", 0.0).toFloat(),
            o.optDouble("y", 0.0).toFloat(),
            o.optDouble("z", 0.0).toFloat(),
        )
    }

    fun decodePlayers(json: JSONObject?): List<RemotePlayer> {
        val array = json?.optJSONArray("players") ?: return emptyList()
        val out = ArrayList<RemotePlayer>(array.length())
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            out += RemotePlayer(
                id = o.optString("id"),
                name = o.optString("name", "Player"),
                hp = o.optInt("hp", 100),
                alive = o.optBoolean("alive", true),
                calibrated = o.optBoolean("calibrated", false),
                weapon = Weapon.fromId(o.optString("weapon")),
                ammo = o.optInt("ammo", 0),
                magazine = o.optInt("magazine", 30),
                reloading = o.optBoolean("reloading", false),
                reloadEndsAt = o.optLong("reloadEndsAt", 0L),
                protectedUntil = o.optLong("protectedUntil", 0L),
                respawnAt = o.optLong("respawnAt", 0L),
                position = decodeVec(o, "position"),
                forward = decodeVec(o, "forward"),
                kills = o.optInt("kills", 0),
                deaths = o.optInt("deaths", 0),
                score = o.optInt("score", 0),
                damageDealt = o.optInt("damageDealt", 0),
                grenadeCooldownEndsAt = o.optLong("grenadeCooldownEndsAt", 0L),
            )
        }
        return out
    }

    fun decodeScoreboard(json: JSONObject?): List<ScoreboardEntry> {
        val array = json?.optJSONArray("scoreboard") ?: return emptyList()
        val out = ArrayList<ScoreboardEntry>(array.length())
        for (i in 0 until array.length()) {
            val o = array.optJSONObject(i) ?: continue
            out += ScoreboardEntry(
                playerId = o.optString("playerId"),
                name = o.optString("name", "Player"),
                score = o.optInt("score", 0),
                kills = o.optInt("kills", 0),
                deaths = o.optInt("deaths", 0),
                damageDealt = o.optInt("damageDealt", 0),
                hp = o.optInt("hp", 100),
                alive = o.optBoolean("alive", true),
            )
        }
        return out
    }

    fun decodePickup(o: JSONObject?): Pickup? {
        if (o == null) return null
        return Pickup(
            id = o.optString("id"),
            kind = o.optString("kind"),
            position = decodeVec(o, "position"),
            available = o.optBoolean("available", true),
            respawnAt = o.optLong("respawnAt", 0L),
        )
    }

    /** Decodes a raw server frame into a typed event, null when unknown. */
    fun decode(raw: String): ServerEvent? {
        val json = try {
            JSONObject(raw)
        } catch (t: Throwable) {
            return null
        }
        return when (json.optString("type")) {
            "WELCOME" -> {
                val config = HashMap<String, Double>()
                json.optJSONObject("config")?.let { obj ->
                    val keys = obj.keys()
                    while (keys.hasNext()) {
                        val key = keys.next()
                        config[key] = obj.optDouble(key, 0.0)
                    }
                }
                ServerEvent.Welcome(
                    playerId = json.optString("playerId"),
                    roomCode = json.optString("roomCode"),
                    serverTime = json.optLong("serverTime"),
                    config = config,
                )
            }
            "ROOM_STATE" -> ServerEvent.RoomState(
                roomCode = json.optString("roomCode"),
                active = json.optBoolean("active", false),
                players = decodePlayers(json),
            )
            "ARENA_FRAME" -> ServerEvent.ArenaFrameUpdate(
                origin = decodeVec(json, "origin"),
                yawDeg = json.optDouble("yaw", 0.0).toFloat(),
            )
            "STATE" -> ServerEvent.State(
                serverTime = json.optLong("serverTime"),
                players = decodePlayers(json),
            )
            "SHOT" -> ServerEvent.Shot(
                shooterId = json.optString("shooterId"),
                weapon = Weapon.fromId(json.optString("weapon")),
                result = json.optString("result", "MISS"),
                damage = json.optInt("damage", 0),
                victimId = json.optString("victimId").takeIf { it.isNotEmpty() },
                headshot = json.optBoolean("headshot", false),
                distance = json.optDouble("distance", 0.0).toFloat(),
                protectedVictim = json.optBoolean("protectedVictim", false),
            )
            "DAMAGE" -> ServerEvent.Damage(
                attackerId = json.optString("attackerId"),
                damage = json.optInt("damage", 0),
                hp = json.optInt("hp", 100),
                headshot = json.optBoolean("headshot", false),
                dirX = json.optDouble("dirX", 0.0).toFloat(),
                dirZ = json.optDouble("dirZ", 0.0).toFloat(),
            )
            "DEATH" -> ServerEvent.Death(
                victimId = json.optString("victimId"),
                killerId = json.optString("killerId"),
                weapon = Weapon.fromId(json.optString("weapon")),
                headshot = json.optBoolean("headshot", false),
            )
            "RESPAWN" -> ServerEvent.Respawn(
                playerId = json.optString("playerId"),
                position = decodeVec(json, "position"),
                protectionUntil = json.optLong("protectionUntil", 0L),
            )
            "RELOAD_START" -> ServerEvent.ReloadStart(
                playerId = json.optString("playerId"),
                weapon = Weapon.fromId(json.optString("weapon")),
                durationMs = json.optLong("durationMs", 0L),
            )
            "RELOAD_END" -> ServerEvent.ReloadEnd(
                playerId = json.optString("playerId"),
                weapon = Weapon.fromId(json.optString("weapon")),
            )
            "WEAPON_CHANGED" -> ServerEvent.WeaponChanged(
                playerId = json.optString("playerId"),
                weapon = Weapon.fromId(json.optString("weapon")),
                ammo = json.optInt("ammo", 0),
            )
            "MATCH_START" -> ServerEvent.MatchStart(
                mode = json.optJSONObject("match")?.optString("mode", "RESPAWN") ?: "RESPAWN",
                endsAt = json.optJSONObject("match")?.optLong("endsAt", 0L) ?: 0L,
                scoreboard = decodeScoreboard(json),
            )
            "MATCH_END" -> ServerEvent.MatchEnd(
                winnerId = json.optString("winnerId").takeIf { it.isNotEmpty() },
                winnerName = json.optString("winnerName").takeIf { it.isNotEmpty() },
                reason = json.optString("reason"),
                scoreboard = decodeScoreboard(json),
            )
            "SCOREBOARD" -> ServerEvent.Scoreboard(
                mode = json.optJSONObject("match")?.optString("mode", "RESPAWN") ?: "RESPAWN",
                remainingMs = json.optJSONObject("match")?.optLong("remainingMs", 0L) ?: 0L,
                entries = decodeScoreboard(json),
            )
            "PICKUP_SPAWNED" -> decodePickup(json.optJSONObject("pickup"))?.let { ServerEvent.PickupSpawned(it) }
            "PICKUP_TAKEN" -> ServerEvent.PickupTaken(
                pickupId = json.optString("pickupId"),
                kind = json.optString("kind"),
                playerId = json.optString("playerId"),
                hp = json.optInt("hp", 100),
            )
            "GRENADE_THROWN" -> ServerEvent.GrenadeThrown(
                grenadeId = json.optString("grenadeId"),
                playerId = json.optString("playerId"),
                position = decodeVec(json, "position"),
                explodeAt = json.optLong("explodeAt", 0L),
                cooldownEndsAt = json.optLong("cooldownEndsAt", 0L),
            )
            "GRENADE_EXPLODED" -> ServerEvent.GrenadeExploded(
                grenadeId = json.optString("grenadeId"),
                playerId = json.optString("playerId"),
                position = decodeVec(json, "position"),
            )
            "PING" -> ServerEvent.ServerPing(json.optInt("id"), json.optLong("serverTime"))
            "PONG" -> ServerEvent.Pong(json.optLong("clientTime"), json.optLong("serverTime"))
            "ERROR", "KICK" -> ServerEvent.Failure(
                reason = json.optString("reason", "UNKNOWN"),
                detail = json.optString("detail").takeIf { it.isNotEmpty() },
            )
            else -> null
        }
    }
}
