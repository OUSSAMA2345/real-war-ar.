package com.realwar.ar.ui

import androidx.compose.foundation.Canvas
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.drawscope.translate
import androidx.compose.ui.unit.dp
import com.realwar.ar.game.Weapon
import kotlin.math.cos
import kotlin.math.sin

/**
 * Procedural weapon view models.
 *
 * Every weapon is drawn from code with simple polygons - the project ships no
 * models, textures or icons at all. The shapes are original and only use the
 * in game colour palette.
 */
@Composable
fun WeaponView(
    weapon: Weapon,
    ads: Boolean,
    reloading: Boolean,
    recoil: Float,
    muzzleFlash: Float,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier.size(width = 340.dp, height = 220.dp)) {
        val unit = size.width / 240f
        val baseY = size.height * 0.62f
        val kick = recoil * 14f * unit
        val targetX = if (ads) size.width * 0.5f - 120f * unit else size.width * 0.42f
        val targetY = if (ads) baseY - 46f * unit else baseY

        translate(targetX + kick, targetY + if (reloading) 34f * unit else 0f) {
            rotate(if (reloading) -22f else -recoil * 7f, pivot = Offset(0f, 0f)) {
                scale(unit, unit, pivot = Offset.Zero) {
                    drawWeaponBody(weapon)
                }
            }
        }

        if (muzzleFlash > 0.01f) {
            drawMuzzleFlash(muzzleFlash, targetX + kick, targetY, unit)
        }
    }
}

/** Metal and accent colours of the view models. */
private val GunBody = Color(0xFF24282E)
private val GunDark = Color(0xFF15181C)
private val GunLight = Color(0xFF39414A)
private val GunAccent = Color(0xFF3FE0C8)

private fun DrawScope.drawWeaponBody(weapon: Weapon) {
    when (weapon) {
        Weapon.AR7 -> drawRifle()
        Weapon.SMG9 -> drawSmg()
        Weapon.SG12 -> drawShotgun()
        Weapon.LR50 -> drawSniper()
    }
}

private fun DrawScope.drawRifle() {
    // Stock.
    val stock = Path().apply {
        moveTo(6f, 62f); lineTo(44f, 52f); lineTo(46f, 78f); lineTo(8f, 92f); close()
    }
    drawPath(stock, GunDark)
    // Receiver.
    drawRoundRect(GunBody, Offset(42f, 50f), Size(78f, 30f), CornerRadius(4f))
    // Rail with the optic.
    drawRect(GunDark, Offset(52f, 42f), Size(46f, 9f))
    drawRoundRect(GunLight, Offset(62f, 32f), Size(26f, 11f), CornerRadius(3f))
    drawCircle(Color(0xFF63F2FF), 3.2f, Offset(75f, 37.5f))
    // Handguard.
    drawRoundRect(GunLight, Offset(96f, 54f), Size(40f, 22f), CornerRadius(3f))
    for (i in 0 until 4) {
        drawLine(
            GunDark,
            Offset(104f + i * 9f, 58f),
            Offset(104f + i * 9f, 72f),
            strokeWidth = 2.4f,
        )
    }
    // Barrel and muzzle brake.
    drawRect(GunBody, Offset(136f, 58f), Size(74f, 12f))
    drawRoundRect(GunDark, Offset(206f, 55f), Size(20f, 18f), CornerRadius(3f))
    drawLine(GunAccent, Offset(214f, 57f), Offset(214f, 71f), strokeWidth = 2f)
    // Magazine.
    val magazine = Path().apply {
        moveTo(66f, 79f); lineTo(88f, 79f); lineTo(82f, 112f); lineTo(60f, 110f); close()
    }
    drawPath(magazine, GunDark)
    drawLine(GunAccent, Offset(64f, 86f), Offset(84f, 86f), strokeWidth = 2f)
    // Grip and trigger guard.
    val grip = Path().apply {
        moveTo(46f, 79f); lineTo(60f, 79f); lineTo(55f, 108f); lineTo(41f, 105f); close()
    }
    drawPath(grip, GunDark)
    drawArc(
        GunLight,
        startAngle = 0f,
        sweepAngle = 180f,
        useCenter = false,
        topLeft = Offset(58f, 74f),
        size = Size(18f, 16f),
        style = Stroke(width = 2.4f),
    )
}

private fun DrawScope.drawSmg() {
    // Stock.
    val stock = Path().apply {
        moveTo(8f, 58f); lineTo(40f, 52f); lineTo(42f, 76f); lineTo(10f, 84f); close()
    }
    drawPath(stock, GunDark)
    // Body.
    drawRoundRect(GunBody, Offset(38f, 48f), Size(92f, 32f), CornerRadius(5f))
    // Top rail.
    drawRect(GunDark, Offset(54f, 40f), Size(54f, 9f))
    drawRoundRect(GunLight, Offset(64f, 30f), Size(22f, 11f), CornerRadius(3f))
    drawCircle(Color(0xFF63F2FF), 3f, Offset(75f, 35.5f))
    // Barrel shroud.
    drawRoundRect(GunLight, Offset(112f, 52f), Size(30f, 24f), CornerRadius(3f))
    for (i in 0 until 3) {
        drawLine(GunDark, Offset(118f + i * 8f, 56f), Offset(118f + i * 8f, 72f), strokeWidth = 2.2f)
    }
    // Barrel.
    drawRect(GunBody, Offset(142f, 58f), Size(44f, 11f))
    drawRoundRect(GunDark, Offset(184f, 55f), Size(16f, 17f), CornerRadius(3f))
    // Magazine.
    val magazine = Path().apply {
        moveTo(58f, 79f); lineTo(82f, 79f); lineTo(76f, 116f); lineTo(52f, 114f); close()
    }
    drawPath(magazine, GunDark)
    drawLine(GunAccent, Offset(56f, 88f), Offset(78f, 88f), strokeWidth = 2f)
    // Grip.
    val grip = Path().apply {
        moveTo(42f, 79f); lineTo(56f, 79f); lineTo(50f, 110f); lineTo(36f, 106f); close()
    }
    drawPath(grip, GunDark)
}

private fun DrawScope.drawShotgun() {
    // Stock.
    val stock = Path().apply {
        moveTo(6f, 60f); lineTo(48f, 52f); lineTo(50f, 82f); lineTo(8f, 94f); close()
    }
    drawPath(stock, GunDark)
    // Receiver.
    drawRoundRect(GunBody, Offset(46f, 52f), Size(66f, 34f), CornerRadius(4f))
    drawLine(GunAccent, Offset(54f, 60f), Offset(100f, 60f), strokeWidth = 2f)
    // Barrel and magazine tube.
    drawRect(GunBody, Offset(112f, 54f), Size(96f, 14f))
    drawRect(GunDark, Offset(112f, 70f), Size(86f, 8f))
    // Pump handle.
    drawRoundRect(GunLight, Offset(126f, 66f), Size(44f, 22f), CornerRadius(5f))
    for (i in 0 until 5) {
        drawLine(GunDark, Offset(133f + i * 8f, 70f), Offset(133f + i * 8f, 84f), strokeWidth = 2.2f)
    }
    // Muzzle.
    drawRoundRect(GunDark, Offset(206f, 50f), Size(22f, 22f), CornerRadius(4f))
    drawCircle(GunLight, 6f, Offset(214f, 61f))
    // Grip.
    val grip = Path().apply {
        moveTo(50f, 84f); lineTo(64f, 84f); lineTo(58f, 112f); lineTo(44f, 108f); close()
    }
    drawPath(grip, GunDark)
}

private fun DrawScope.drawSniper() {
    // Stock.
    val stock = Path().apply {
        moveTo(4f, 60f); lineTo(46f, 50f); lineTo(48f, 80f); lineTo(6f, 94f); close()
    }
    drawPath(stock, GunDark)
    // Receiver.
    drawRoundRect(GunBody, Offset(42f, 52f), Size(74f, 28f), CornerRadius(4f))
    // Scope with lens and mount.
    drawRoundRect(GunLight, Offset(52f, 24f), Size(58f, 14f), CornerRadius(6f))
    drawRect(GunDark, Offset(62f, 38f), Size(10f, 14f))
    drawRect(GunDark, Offset(92f, 38f), Size(10f, 14f))
    drawCircle(Color(0xFF63F2FF), 4.5f, Offset(108f, 31f))
    drawCircle(GunAccent, 4f, Offset(55f, 31f))
    // Long barrel.
    drawRect(GunBody, Offset(116f, 58f), Size(96f, 10f))
    drawRoundRect(GunDark, Offset(208f, 54f), Size(20f, 18f), CornerRadius(3f))
    drawLine(GunAccent, Offset(216f, 56f), Offset(216f, 70f), strokeWidth = 2f)
    // Bipod.
    drawLine(GunLight, Offset(170f, 68f), Offset(158f, 98f), strokeWidth = 2.5f)
    drawLine(GunLight, Offset(170f, 68f), Offset(184f, 98f), strokeWidth = 2.5f)
    // Magazine and grip.
    val magazine = Path().apply {
        moveTo(62f, 79f); lineTo(84f, 79f); lineTo(78f, 106f); lineTo(58f, 104f); close()
    }
    drawPath(magazine, GunDark)
    val grip = Path().apply {
        moveTo(46f, 79f); lineTo(60f, 79f); lineTo(55f, 106f); lineTo(41f, 102f); close()
    }
    drawPath(grip, GunDark)
}

/** Muzzle flash: a procedural star burst, no textures involved. */
private fun DrawScope.drawMuzzleFlash(amount: Float, x: Float, y: Float, unit: Float) {
    val alpha = amount.coerceIn(0f, 1f)
    val muzzleX = x + (222f * unit)
    val muzzleY = y + (64f * unit)
    val radius = (26f + 18f * (1f - alpha)) * unit

    drawCircle(
        color = Color(0xFFFFE9A8).copy(alpha = alpha * 0.9f),
        radius = radius * 0.42f,
        center = Offset(muzzleX, muzzleY),
    )

    val spikes = 7
    for (i in 0 until spikes) {
        val angle = (i.toDouble() / spikes) * Math.PI * 2 + 0.35
        val inner = radius * 0.28f
        val outer = radius * (0.75f + 0.35f * ((i % 3) / 3f))
        val path = Path().apply {
            moveTo(muzzleX + (cos(angle) * inner).toFloat(), muzzleY + (sin(angle) * inner).toFloat())
            lineTo(muzzleX + (cos(angle) * outer).toFloat(), muzzleY + (sin(angle) * outer).toFloat())
            lineTo(muzzleX + (cos(angle + 0.32) * inner).toFloat(), muzzleY + (sin(angle + 0.32) * inner).toFloat())
            close()
        }
        drawPath(path, Color(0xFFFFC24D).copy(alpha = alpha))
    }
}
