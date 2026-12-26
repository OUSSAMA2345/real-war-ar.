package com.realwar.ar.core

import kotlin.math.abs
import kotlin.math.acos
import kotlin.math.cos
import kotlin.math.atan2
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.math.sqrt
import kotlin.math.tan

/** Lightweight 3D vector used by the AR pose, the combat maths and the HUD. */
data class Vec3(val x: Float, val y: Float, val z: Float) {

    operator fun plus(o: Vec3) = Vec3(x + o.x, y + o.y, z + o.z)
    operator fun minus(o: Vec3) = Vec3(x - o.x, y - o.y, z - o.z)
    operator fun times(s: Float) = Vec3(x * s, y * s, z * s)

    fun dot(o: Vec3): Float = x * o.x + y * o.y + z * o.z

    fun length(): Float = sqrt(x * x + y * y + z * z)

    fun distanceTo(o: Vec3): Float { val dx = x - o.x; val dy = y - o.y; val dz = z - o.z; return sqrt(dx * dx + dy * dy + dz * dz) }

    fun normalized(): Vec3 {
        val n = length()
        return if (n < 1e-6f) Vec3(0f, 0f, -1f) else Vec3(x / n, y / n, z / n)
    }

    fun isFinite(): Boolean =
        !x.isNaN() && !y.isNaN() && !z.isNaN() &&
            !x.isInfinite() && !y.isInfinite() && !z.isInfinite()

    companion object {
        val ZERO = Vec3(0f, 0f, 0f)
        val FORWARD = Vec3(0f, 0f, -1f)
    }
}

/** Axis aligned bounding box in arena frame space. */
data class Aabb(val min: Vec3, val max: Vec3)

object Geometry {

    /** Player hitbox: 1m x 1m x 2m, phone centered. */
    fun hitbox(center: Vec3): Aabb = Aabb(
        Vec3(center.x - 0.5f, center.y - 1f, center.z - 0.5f),
        Vec3(center.x + 0.5f, center.y + 1f, center.z + 0.5f),
    )

    /** Grows the box on every axis, used for the forgiving hit test. */
    fun expand(box: Aabb, amount: Float): Aabb = Aabb(
        Vec3(box.min.x - amount, box.min.y - amount, box.min.z - amount),
        Vec3(box.max.x + amount, box.max.y + amount, box.max.z + amount),
    )

    /** Slab test, returns the hit distance or null. */
    fun rayAabb(origin: Vec3, dir: Vec3, box: Aabb, range: Float): Float? {
        var lo = 0f
        var hi = range
        for (axis in 0..2) {
            val o = axisValue(origin, axis)
            val d = axisValue(dir, axis)
            val bMin = axisValue(box.min, axis)
            val bMax = axisValue(box.max, axis)
            if (abs(d) < 1e-8f) {
                if (o < bMin || o > bMax) return null
            } else {
                var a = (bMin - o) / d
                var z = (bMax - o) / d
                if (a > z) {
                    val tmp = a; a = z; z = tmp
                }
                lo = max(lo, a)
                hi = min(hi, z)
                if (lo > hi) return null
            }
        }
        return lo
    }

    private fun axisValue(v: Vec3, axis: Int): Float = when (axis) {
        0 -> v.x
        1 -> v.y
        else -> v.z
    }

    /** Angle between two directions in degrees. */
    fun angleBetweenDeg(a: Vec3, b: Vec3): Float {
        val d = a.normalized().dot(b.normalized()).coerceIn(-1f, 1f)
        return Math.toDegrees(acos(d).toDouble()).toFloat()
    }

    /** Yaw of a direction (0 points at -Z). */
    fun yawOf(v: Vec3): Float = Math.toDegrees(atan2((-v.x).toDouble(), (-v.z).toDouble())).toFloat()

    /** Signed angle from `b` to `a` around the Y axis, in degrees. */
    fun signedAngleDeg(a: Vec3, b: Vec3): Float {
        val cross = a.x * b.z - a.z * b.x
        val dot = a.x * b.x + a.z * b.z
        return Math.toDegrees(atan2(cross.toDouble(), dot.toDouble())).toFloat()
    }

    /** Direction for a yaw in degrees. */
    fun dirFromYaw(deg: Float): Vec3 {
        val r = Math.toRadians(deg.toDouble())
        return Vec3((-sin(r)).toFloat(), 0f, (-cos(r)).toFloat())
    }

    /** Rotation around the +Y axis. */
    fun rotateYaw(v: Vec3, yawDeg: Float): Vec3 {
        val r = Math.toRadians(yawDeg.toDouble())
        val c = cos(r).toFloat()
        val s = sin(r).toFloat()
        return Vec3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c)
    }

    /** Tangent helper used by the cone spread. */
    fun coneRadius(coneDeg: Float): Float = tan(Math.toRadians(coneDeg.toDouble())).toFloat()

    fun clamp(v: Float, lo: Float, hi: Float): Float = max(lo, min(hi, v))

    fun lerp(a: Float, b: Float, t: Float): Float = a + (b - a) * t

    fun smoothStep(t: Float): Float {
        val x = clamp(t, 0f, 1f)
        return x * x * (3f - 2f * x)
    }

    fun length(v: Vec3): Float = sqrt(v.x * v.x + v.y * v.y + v.z * v.z)
}
