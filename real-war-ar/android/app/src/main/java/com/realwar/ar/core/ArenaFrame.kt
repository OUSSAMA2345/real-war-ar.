package com.realwar.ar.core

/**
 * The arena frame: origin + marker yaw, fixed at calibration time.
 *
 * The frame defines the axes of every hitbox in the game, it never rotates
 * with the phone - only the player moves inside of it.
 */
data class ArenaFrame(val origin: Vec3, val yawDeg: Float) {

    /** World position to frame space. */
    fun toFrame(point: Vec3): Vec3 = Geometry.rotateYaw(point - origin, -yawDeg)

    /** Frame space back to world. */
    fun toWorld(point: Vec3): Vec3 = Geometry.rotateYaw(point, yawDeg) + origin

    /** Direction (no translation) into frame space. */
    fun dirToFrame(dir: Vec3): Vec3 = Geometry.rotateYaw(dir, -yawDeg)

    /** Direction (no translation) back to world. */
    fun dirToWorld(dir: Vec3): Vec3 = Geometry.rotateYaw(dir, yawDeg)

    /** Forward direction of the frame in world space. */
    fun forwardWorld(): Vec3 = Geometry.rotateYaw(Vec3.FORWARD, yawDeg)

    companion object {
        val IDENTITY = ArenaFrame(Vec3.ZERO, 0f)
    }
}
