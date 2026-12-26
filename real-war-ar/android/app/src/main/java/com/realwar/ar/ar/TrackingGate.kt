package com.realwar.ar.ar

/** Tracking quality reported by ARCore. */
enum class TrackingQuality { OK, DEGRADED, LOST }

/**
 * Hysteresis gate for the AR tracking quality.
 *
 * - degraded  : ARCore reports LIMITED or the pose is older than 250ms
 * - lost      : ARCore reports LOST or the pose is older than 1s
 * - firing is disabled after 500ms of continuous degraded/lost and enabled
 *   again after 1s of stable tracking.
 */
class TrackingGate(
    private val degradedPoseAgeMs: Long = 250L,
    private val firingDisabledAfterMs: Long = 500L,
    private val firingEnabledAfterMs: Long = 1000L,
) {
    var quality: TrackingQuality = TrackingQuality.OK
        private set
    var firingDisabled: Boolean = false
        private set

    private var badSince: Long? = null
    private var goodSince: Long? = null

    /** Feeds a new tracking sample, returns the resulting quality. */
    fun update(nowMs: Long, clientState: TrackingQuality, poseAgeMs: Long): TrackingQuality {
        val degradedByAge = poseAgeMs > degradedPoseAgeMs
        val lostByAge = poseAgeMs > 1000L
        val ok = clientState == TrackingQuality.OK && !degradedByAge

        quality = when {
            clientState == TrackingQuality.LOST || lostByAge -> TrackingQuality.LOST
            clientState == TrackingQuality.DEGRADED || degradedByAge -> TrackingQuality.DEGRADED
            else -> TrackingQuality.OK
        }

        if (ok) {
            if (goodSince == null) goodSince = nowMs
            badSince = null
            if (firingDisabled && nowMs - goodSince!! >= firingEnabledAfterMs) {
                firingDisabled = false
                goodSince = nowMs
            }
        } else {
            if (badSince == null) badSince = nowMs
            goodSince = null
            if (!firingDisabled && nowMs - badSince!! >= firingDisabledAfterMs) {
                firingDisabled = true
            }
        }
        return quality
    }

    fun reset() {
        quality = TrackingQuality.OK
        firingDisabled = false
        badSince = null
        goodSince = null
    }
}
