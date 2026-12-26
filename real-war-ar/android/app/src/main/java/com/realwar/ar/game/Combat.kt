package com.realwar.ar.game

import com.realwar.ar.core.Aabb
import com.realwar.ar.core.Geometry
import com.realwar.ar.core.Vec3

/** Result of the local (not authoritative) shot prediction. */
data class ShotPrediction(
    val hit: Boolean,
    val distance: Float,
    val headshot: Boolean,
    val damage: Int,
)

/**
 * Client side shot prediction.
 *
 * The server stays authoritative for health and kills, this is only used for
 * instant feedback (hit marker, crosshair flash) while the round trip is in
 * flight.
 */
object Combat {

    const val AABB_EXPAND = 0.15f
    const val HEAD_BAND_FROM_BASE_M = 1.6f

    /** Predicts a shot against a single target position. */
    fun predict(
        origin: Vec3,
        direction: Vec3,
        target: Vec3,
        weapon: Weapon,
        ads: Boolean,
    ): ShotPrediction {
        val base = Geometry.hitbox(target)
        val box: Aabb = Geometry.expand(base, AABB_EXPAND)
        val dir = direction.normalized()
        val distance = Geometry.rayAabb(origin, dir, box, weapon.maxRangeM)
        if (distance == null) {
            return ShotPrediction(false, 0f, false, 0)
        }
        val hitPoint = Vec3(
            origin.x + dir.x * distance,
            origin.y + dir.y * distance,
            origin.z + dir.z * distance,
        )
        val headshot = hitPoint.y - base.min.y > HEAD_BAND_FROM_BASE_M
        val damage = weapon.damageAt(distance, headshot)
        return ShotPrediction(true, distance, headshot, damage)
    }

    /** True when the hit lands in the head band of the given hitbox. */
    fun isHeadshot(hitY: Float, box: Aabb): Boolean = hitY - box.min.y > HEAD_BAND_FROM_BASE_M
}
