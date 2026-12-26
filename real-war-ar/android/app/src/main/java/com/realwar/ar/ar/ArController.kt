package com.realwar.ar.ar

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Config
import com.google.ar.core.Frame
import com.google.ar.core.Session
import com.google.ar.core.TrackingState
import com.realwar.ar.core.Vec3
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

/** Latest camera pose of the phone. */
data class ArPose(
    val position: Vec3 = Vec3.ZERO,
    val forward: Vec3 = Vec3.FORWARD,
    val quality: TrackingQuality = TrackingQuality.OK,
    val timestampNs: Long = 0L,
)

/**
 * Owns the ARCore session.
 *
 * The session is created once, resumed/paused with the activity lifecycle and
 * polled from the GL thread. The pose is published as state so the Compose HUD
 * can react to tracking changes.
 */
class ArController(private val context: Context) {

    private var session: Session? = null
    private var pendingResume = false
    private var sessionResumed = false
    private var textureAttached = false
    private val mainHandler = Handler(Looper.getMainLooper())

    private val _pose = MutableStateFlow(ArPose())
    val pose: StateFlow<ArPose> = _pose.asStateFlow()

    private val _tracking = MutableStateFlow(TrackingQuality.OK)
    val tracking: StateFlow<TrackingQuality> = _tracking.asStateFlow()

    private val _available = MutableStateFlow(false)
    val available: StateFlow<Boolean> = _available.asStateFlow()

    /** Nanosecond timestamp of the last rendered frame. */
    @Volatile
    var lastFrameNanos: Long = 0L
        private set

    /** True when ARCore is installed and the camera is usable. */
    fun isInstalled(): Boolean = try {
        ArCoreApk.getInstance().requestInstall(context, true) == ArCoreApk.InstallStatus.INSTALLED
    } catch (t: Throwable) {
        Log.w(TAG, "ARCore is not available: ${t.message}")
        false
    }

    /** Creates the session, returns false when the device cannot run AR. */
    fun createSession(): Boolean {
        return try {
            val created = Session(context)
            val config = Config(created)
            config.focusMode = Config.FocusMode.AUTO
            config.updateMode = Config.UpdateMode.LATEST_CAMERA_IMAGE
            config.planeFindingMode = Config.PlaneFindingMode.HORIZONTAL_AND_VERTICAL
            config.lightEstimationMode = Config.LightEstimationMode.AMBIENT_INTENSITY
            created.configure(config)
            session = created
            _available.value = true
            true
        } catch (t: Throwable) {
            Log.e(TAG, "could not create the AR session: ${t.message}")
            _available.value = false
            false
        }
    }

    fun resume() {
        pendingResume = true
        maybeResume()
    }

    /**
     * The session is resumed as soon as the camera texture of the renderer is
     * available. A short fallback makes sure the game still runs when the GL
     * surface never comes up.
     */
    private fun maybeResume() {
        if (!pendingResume || sessionResumed) return
        val active = session ?: return
        if (!textureAttached) {
            mainHandler.postDelayed({ maybeResume() }, 1500L)
            return
        }
        try {
            active.resume()
            sessionResumed = true
        } catch (t: Throwable) {
            Log.w(TAG, "resume failed: ${t.message}")
        }
    }

    fun pause() {
        pendingResume = false
        sessionResumed = false
        try {
            session?.pause()
        } catch (t: Throwable) {
            Log.w(TAG, "pause failed: ${t.message}")
        }
    }

    fun close() {
        try {
            session?.close()
        } catch (t: Throwable) {
            /* already closed */
        }
        session = null
        sessionResumed = false
    }

    /** The GL thread hands the camera texture of the renderer to the session. */
    fun attachCameraTexture(textureId: Int) {
        try {
            session?.setCameraTextureName(textureId)
            textureAttached = true
            maybeResume()
        } catch (t: Throwable) {
            Log.w(TAG, "could not attach the camera texture: ${t.message}")
        }
    }

    /**
     * Pulls the next AR frame. Called from the GL thread, publishes the pose
     * and returns the frame for rendering.
     */
    fun updateFrame(): Frame? {
        val active = session ?: return null
        return try {
            val frame = active.update()
            lastFrameNanos = System.nanoTime()
            val camera = frame.camera
            val quality = when (camera.trackingState) {
                TrackingState.TRACKING -> TrackingQuality.OK
                TrackingState.LIMITED -> TrackingQuality.DEGRADED
                else -> TrackingQuality.LOST
            }
            _tracking.value = quality
            if (quality == TrackingQuality.OK) {
                val pose = camera.pose
                val axis = FloatArray(3)
                pose.getZAxis(axis, 0)
                _pose.value = ArPose(
                    position = Vec3(pose.tx(), pose.ty(), pose.tz()),
                    forward = Vec3(-axis[0], -axis[1], -axis[2]).normalized(),
                    quality = quality,
                    timestampNs = frame.timestamp,
                )
            } else {
                _pose.value = _pose.value.copy(quality = quality)
            }
            frame
        } catch (t: Throwable) {
            // NotYetAvailableException and friends: no new frame right now.
            null
        }
    }

    /** Age of the last pose in milliseconds. */
    fun poseAgeMs(): Long {
        if (lastFrameNanos == 0L) return 1000L
        return (System.nanoTime() - lastFrameNanos) / 1_000_000L
    }

    companion object {
        private const val TAG = "ArController"
    }
}
