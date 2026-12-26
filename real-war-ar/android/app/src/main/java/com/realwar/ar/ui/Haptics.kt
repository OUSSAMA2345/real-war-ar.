package com.realwar.ar.ui

import android.content.Context
import android.os.Build
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager

/**
 * Haptic feedback for the combat loop.
 *
 * Every effect is short and distinct so the player can read the game state
 * without looking at the screen.
 */
object Haptics {

    private fun vibrator(context: Context): Vibrator? = try {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            val manager = context.getSystemService(Context.VIBRATOR_MANAGER_SERVICE) as? VibratorManager
            manager?.defaultVibrator
        } else {
            @Suppress("DEPRECATION")
            context.getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        }
    } catch (t: Throwable) {
        null
    }

    private fun pulse(context: Context, timings: LongArray, amplitudes: IntArray) {
        val vibrator = vibrator(context) ?: return
        if (!vibrator.hasVibrator()) return
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(timings, amplitudes, -1))
            } else {
                @Suppress("DEPRECATION")
                vibrator.vibrate(timings, -1)
            }
        } catch (t: Throwable) {
            /* haptics are optional */
        }
    }

    /** Short click for every shot. */
    fun shot(context: Context) = pulse(context, longArrayOf(0, 12), intArrayOf(0, 120))

    /** Double click for a confirmed hit. */
    fun hit(context: Context) = pulse(context, longArrayOf(0, 18, 40, 18), intArrayOf(0, 150, 0, 150))

    /** Long pulse for a kill. */
    fun kill(context: Context) = pulse(context, longArrayOf(0, 60, 40, 90), intArrayOf(0, 220, 0, 255))

    /** Heavy double pulse when the player takes damage. */
    fun damage(context: Context) = pulse(context, longArrayOf(0, 40, 60, 40), intArrayOf(0, 220, 0, 180))

    /** Click for the reload mechanism. */
    fun reload(context: Context) = pulse(context, longArrayOf(0, 30), intArrayOf(0, 90))

    /** Warning buzz when the tracking is lost. */
    fun warning(context: Context) = pulse(context, longArrayOf(0, 120), intArrayOf(0, 200))
}
