package com.realwar.ar.game

import com.realwar.ar.core.Geometry
import kotlin.math.roundToInt

/**
 * The four weapons of REAL WAR AR.
 *
 * The numbers mirror the authoritative server table one to one, the client
 * only uses them for prediction, the HUD and the procedural view models.
 */
enum class Weapon(
    val id: String,
    val displayName: String,
    val shortName: String,
    val damage: Int,
    val headDamage: Int,
    val pellets: Int,
    val rpm: Int,
    val magazine: Int,
    val reloadMs: Long,
    val effectiveRangeM: Float,
    val maxRangeM: Float,
    val spreadHipDeg: Float,
    val spreadAdsDeg: Float,
    val automatic: Boolean,
) {
    AR7(
        id = "AR7",
        displayName = "AR-7 Lancer",
        shortName = "AR-7",
        damage = 22,
        headDamage = 33,
        pellets = 1,
        rpm = 600,
        magazine = 30,
        reloadMs = 1800L,
        effectiveRangeM = 25f,
        maxRangeM = 80f,
        spreadHipDeg = 1.8f,
        spreadAdsDeg = 0.6f,
        automatic = true,
    ),
    SMG9(
        id = "SMG9",
        displayName = "SMG-9 Wasp",
        shortName = "SMG-9",
        damage = 14,
        headDamage = 21,
        pellets = 1,
        rpm = 900,
        magazine = 40,
        reloadMs = 1600L,
        effectiveRangeM = 8f,
        maxRangeM = 30f,
        spreadHipDeg = 2.5f,
        spreadAdsDeg = 1.0f,
        automatic = true,
    ),
    SG12(
        id = "SG12",
        displayName = "SG-12 Breacher",
        shortName = "SG-12",
        damage = 13,
        headDamage = 19,
        pellets = 8,
        rpm = 70,
        magazine = 6,
        reloadMs = 2800L,
        effectiveRangeM = 5f,
        maxRangeM = 20f,
        spreadHipDeg = 4.0f,
        spreadAdsDeg = 3.0f,
        automatic = false,
    ),
    LR50(
        id = "LR50",
        displayName = "LR-50 Longbow",
        shortName = "LR-50",
        damage = 85,
        headDamage = 150,
        pellets = 1,
        rpm = 45,
        magazine = 5,
        reloadMs = 2600L,
        effectiveRangeM = 120f,
        maxRangeM = 250f,
        spreadHipDeg = 5.0f,
        spreadAdsDeg = 0.15f,
        automatic = false,
    );

    /** Minimum milliseconds between two shots (10% tolerance). */
    val fireIntervalMs: Long get() = ((60_000.0 / rpm) * 0.9).toLong()

    /** Cone half angle for the current aim mode. */
    fun spreadDeg(ads: Boolean): Float = if (ads) spreadAdsDeg else spreadHipDeg

    /** Damage of a single projectile at the given distance. */
    fun damageAt(distanceM: Float, headshot: Boolean): Int {
        if (distanceM < 0f || distanceM > maxRangeM) return 0
        val base = if (headshot) headDamage else damage
        val span = maxOf(1e-3f, maxRangeM - effectiveRangeM)
        val t = Geometry.clamp((distanceM - effectiveRangeM) / span, 0f, 1f)
        val factor = 1f - t * 0.5f
        return (base * factor).roundToInt()
    }

    companion object {
        fun fromId(id: String?): Weapon = entries.firstOrNull { it.id == id } ?: AR7
    }
}
