package com.realwar.ar.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.State
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.realwar.ar.ar.TrackingQuality
import com.realwar.ar.core.Geometry
import com.realwar.ar.core.Vec3
import com.realwar.ar.game.GameStateHolder
import com.realwar.ar.game.Weapon
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin

/** Safe area padding used by every HUD element. */
val HUD_SAFE = 24.dp

/** Crosshair size in dp. */
const val CROSSHAIR_DP = 12f

/** Hit marker lifetime in milliseconds. */
const val HIT_MARKER_MS = 120L
const val HIT_MARKER_KILL_MS = 200L

/** A ticker that re-composes roughly 30 times per second. */
@Composable
fun rememberTicker(intervalMs: Long = 33L): State<Long> {
    val state = remember { mutableStateOf(System.currentTimeMillis()) }
    LaunchedEffect(Unit) {
        while (true) {
            state.value = System.currentTimeMillis()
            delay(intervalMs)
        }
    }
    return state
}

/**
 * The complete in game HUD.
 *
 * Every number follows the design review: 24dp safe area, 12dp crosshair,
 * 240x32dp compass, 180x12dp health bar, 32sp ammo, 80dp fire button and
 * 56dp reload / ADS buttons, 120dp movement stick.
 */
@Composable
fun HudScreen(
    state: GameStateHolder,
    headingDeg: Float,
    markerBearingDeg: Float,
    viewDirFrame: Vec3,
    onFire: () -> Unit,
    onReload: () -> Unit,
    onAds: () -> Unit,
    onSwitchWeapon: (Weapon) -> Unit,
    onMove: (Float, Float) -> Unit,
) {
    val now by rememberTicker()

    Box(Modifier.fillMaxSize()) {
        WeaponView(
            weapon = state.weapon,
            ads = state.ads,
            reloading = state.reloading,
            modifier = Modifier.align(Alignment.BottomEnd),
        )

        Compass(
            headingDeg = headingDeg,
            markerBearingDeg = markerBearingDeg,
            modifier = Modifier
                .align(Alignment.TopCenter)
                .padding(top = HUD_SAFE),
        )

        KillFeed(state, Modifier.align(Alignment.TopEnd).padding(HUD_SAFE))

        Box(Modifier.align(Alignment.Center)) {
            Crosshair(
                state = state,
                modifier = Modifier,
            )
            HitMarker(state, now, Modifier)
            DamageArcView(state, viewDirFrame, now, Modifier)
        }

        TrackingBanner(state, Modifier.align(Alignment.TopCenter).padding(top = 68.dp))

        HealthBar(state, Modifier.align(Alignment.BottomStart).padding(HUD_SAFE))

        MovementStick(
            onMove = onMove,
            modifier = Modifier
                .align(Alignment.BottomStart)
                .padding(start = HUD_SAFE, bottom = 72.dp),
        )

        AmmoCounter(state, Modifier.align(Alignment.BottomEnd).padding(HUD_SAFE))

        WeaponStrip(
            state = state,
            onSwitch = onSwitchWeapon,
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = HUD_SAFE, bottom = 92.dp),
        )

        ActionButtons(
            state = state,
            onFire = onFire,
            onReload = onReload,
            onAds = onAds,
            modifier = Modifier.align(Alignment.BottomCenter),
        )

        RespawnOverlay(state, now, Modifier.align(Alignment.Center))
    }
}

/* ------------------------------------------------------------------ crosshair */

@Composable
private fun Crosshair(state: GameStateHolder, modifier: Modifier = Modifier) {
    val color = when {
        state.firingDisabled -> WarColors.Danger
        state.tracking == TrackingQuality.DEGRADED -> WarColors.Warning
        else -> WarColors.Primary
    }
    Canvas(modifier.size(48.dp)) {
        val c = center
        val half = CROSSHAIR_DP.dp.toPx()
        val gap = 4.dp.toPx()
        val stroke = 2.dp.toPx()
        drawLine(color, Offset(c.x - gap - half, c.y), Offset(c.x - gap, c.y), strokeWidth = stroke)
        drawLine(color, Offset(c.x + gap, c.y), Offset(c.x + gap + half, c.y), strokeWidth = stroke)
        drawLine(color, Offset(c.x, c.y - gap - half), Offset(c.x, c.y - gap), strokeWidth = stroke)
        drawLine(color, Offset(c.x, c.y + gap), Offset(c.x, c.y + gap + half), strokeWidth = stroke)
        drawCircle(color, radius = 1.5.dp.toPx(), center = c)
    }
}

@Composable
private fun HitMarker(state: GameStateHolder, now: Long, modifier: Modifier = Modifier) {
    val age = now - state.hitMarkerAt
    val lifetime = if (state.hitMarkerKill) HIT_MARKER_KILL_MS else HIT_MARKER_MS
    if (state.hitMarkerAt == 0L || age > lifetime) return
    val alpha = (1f - age / lifetime).coerceIn(0f, 1f)
    val color = if (state.hitMarkerKill) WarColors.Danger else Color.White
    Canvas(modifier.size(48.dp)) {
        val c = center
        val r = 12.dp.toPx()
        val stroke = 3.dp.toPx() * alpha
        val k = r * 0.55f
        drawLine(color.copy(alpha = alpha), Offset(c.x - r, c.y - r), Offset(c.x - k, c.y - k), strokeWidth = stroke)
        drawLine(color.copy(alpha = alpha), Offset(c.x + r, c.y - r), Offset(c.x + k, c.y + k), strokeWidth = stroke)
        drawLine(color.copy(alpha = alpha), Offset(c.x - r, c.y + r), Offset(c.x - k, c.y + k), strokeWidth = stroke)
        drawLine(color.copy(alpha = alpha), Offset(c.x + r, c.y + r), Offset(c.x + k, c.y - k), strokeWidth = stroke)
    }
}

@Composable
private fun DamageArcView(
    state: GameStateHolder,
    viewDirFrame: Vec3,
    now: Long,
    modifier: Modifier = Modifier,
) {
    val arc = state.damageArc ?: return
    val age = now - arc.at
    if (age > 1200L) return
    val alpha = (1f - age / 1200f).coerceIn(0f, 1f)
    val dir = Vec3(arc.dirX, 0f, arc.dirZ).normalized()
    val relative = Geometry.signedAngleDeg(dir, viewDirFrame)
    Canvas(modifier.size(96.dp)) {
        val radius = size.minDimension * 0.42f
        val start = Math.toRadians((relative - 22f).toDouble())
        val sweep = Math.toRadians(44.0)
        drawArc(
            color = WarColors.Danger.copy(alpha = alpha),
            startAngle = (Math.toDegrees(start) + 90f).toFloat(),
            sweepAngle = Math.toDegrees(sweep).toFloat(),
            useCenter = false,
            topLeft = Offset(center.x - radius, center.y - radius),
            size = androidx.compose.ui.geometry.Size(radius * 2, radius * 2),
            style = Stroke(width = 4.dp.toPx()),
        )
    }
}

/* -------------------------------------------------------------------- compass */

@Composable
private fun Compass(
    headingDeg: Float,
    markerBearingDeg: Float,
    modifier: Modifier = Modifier,
) {
    Canvas(modifier.size(width = 240.dp, height = 32.dp).background(WarColors.Panel, RoundedCornerShape(6.dp))) {
        val halfWidth = size.width / 2f
        // The strip shows 120 degrees around the current heading.
        val span = 120f
        val pxPerDeg = size.width / span
        fun xFor(angle: Float): Float {
            val delta = angle - headingDeg
            var wrapped = delta
            while (wrapped > 180f) wrapped -= 360f
            while (wrapped < -180f) wrapped += 360f
            return halfWidth + wrapped * pxPerDeg
        }

        for (deg in -180..180 step 15) {
            val x = xFor(deg.toFloat())
            if (x < 0f || x > size.width) continue
            val major = deg % 45 == 0
            val tickHeight = if (major) size.height * 0.45f else size.height * 0.22f
            drawLine(
                color = if (major) WarColors.Text else WarColors.TextDim,
                start = Offset(x, size.height - tickHeight),
                end = Offset(x, size.height),
                strokeWidth = if (major) 2.dp.toPx() else 1.dp.toPx(),
            )
        }

        // Cardinal labels of the arena frame.
        listOf(0 to "N", 90 to "E", 180 to "S", 270 to "W").forEach { (deg, label) ->
            val x = xFor(deg.toFloat())
            if (x < 12f || x > size.width - 12f) return@forEach
            drawTextCentered(label, x, size.height * 0.55f, 12.sp.toPx(), android.graphics.Color.WHITE)
        }

        // Bearing to the arena marker.
        val markerX = xFor(markerBearingDeg)
        if (markerX in 0f..size.width) {
            val path = Path().apply {
                moveTo(markerX, 2f)
                lineTo(markerX + 6f, 10f)
                lineTo(markerX - 6f, 10f)
                close()
            }
            drawPath(path, WarColors.Warning)
        }

        // Centre marker = the current heading.
        drawLine(
            color = WarColors.Primary,
            start = Offset(halfWidth, 0f),
            end = Offset(halfWidth, size.height),
            strokeWidth = 2.dp.toPx(),
        )
    }
}

/* ------------------------------------------------------------------ kill feed */

@Composable
private fun KillFeed(state: GameStateHolder, modifier: Modifier = Modifier) {
    Column(modifier, horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        state.killfeed.forEach { entry ->
            Row(
                modifier = Modifier
                    .hudScrim(padding = 5, corner = 5)
                    .padding(horizontal = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = entry.killer,
                    style = WarText.tiny.copy(fontWeight = FontWeight.Bold),
                )
                Text(
                    text = " ▸ ${entry.weapon.shortName}${if (entry.headshot) " ✱" else ""} ▸ ",
                    style = WarText.tiny.copy(color = WarColors.Primary),
                )
                Text(text = entry.victim, style = WarText.tiny)
            }
        }
    }
}

/* --------------------------------------------------------------- health / ammo */

@Composable
private fun HealthBar(state: GameStateHolder, modifier: Modifier = Modifier) {
    Column(modifier, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Box(
            Modifier
                .size(width = 180.dp, height = 12.dp)
                .clip(RoundedCornerShape(6.dp))
                .background(Color(0x99000000)),
        ) {
            val ratio = (state.hp / 100f).coerceIn(0f, 1f)
            val color = when {
                ratio > 0.6f -> WarColors.Healthy
                ratio > 0.3f -> WarColors.Warning
                else -> WarColors.Danger
            }
            Box(
                Modifier
                    .fillMaxWidth(ratio)
                    .height(12.dp)
                    .background(color),
            )
        }
        Row(verticalAlignment = Alignment.CenterVertically) {
            Text("HP", style = WarText.label)
            Spacer(Modifier.width(8.dp))
            Text(
                text = state.hp.toString(),
                style = WarText.small.copy(
                    color = if (state.hp <= 30) WarColors.Danger else WarColors.Text,
                ),
            )
        }
    }
}

@Composable
private fun AmmoCounter(state: GameStateHolder, modifier: Modifier = Modifier) {
    Column(modifier, horizontalAlignment = Alignment.End) {
        Row(verticalAlignment = Alignment.Bottom) {
            Text(
                text = state.ammo.toString(),
                style = WarText.ammo.copy(
                    color = if (state.ammo == 0) WarColors.Danger else WarColors.Text,
                ),
            )
            Text(
                text = " / ${state.magazine}",
                style = WarText.small.copy(color = WarColors.TextDim),
                modifier = Modifier.padding(bottom = 6.dp),
            )
        }
        Text(
            text = if (state.reloading) "RELOADING" else state.weapon.displayName.uppercase(),
            style = WarText.label.copy(
                color = if (state.reloading) WarColors.Warning else WarColors.TextDim,
            ),
        )
    }
}

/* ------------------------------------------------------------------- buttons */

@Composable
private fun ActionButtons(
    state: GameStateHolder,
    onFire: () -> Unit,
    onReload: () -> Unit,
    onAds: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Row(
        modifier = modifier.padding(bottom = HUD_SAFE),
        horizontalArrangement = Arrangement.spacedBy(18.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        RoundButton(
            size = 56,
            label = "ADS",
            active = state.ads,
            accent = WarColors.Primary,
            onClick = onAds,
        )
        RoundButton(
            size = 56,
            label = "RLD",
            active = state.reloading,
            accent = WarColors.Warning,
            enabled = !state.reloading && state.ammo < state.magazine,
            onClick = onReload,
        )
        RoundButton(
            size = 80,
            label = "FIRE",
            active = false,
            accent = WarColors.Danger,
            enabled = !state.firingDisabled && state.alive,
            hold = state.weapon.automatic,
            holdIntervalMs = state.weapon.fireIntervalMs,
            onClick = onFire,
        )
    }
}

@Composable
private fun RoundButton(
    size: Int,
    label: String,
    active: Boolean,
    accent: Color,
    enabled: Boolean = true,
    hold: Boolean = false,
    holdIntervalMs: Long = 95L,
    onClick: () -> Unit,
) {
    val fill = if (active) accent.copy(alpha = 0.35f) else Color(0xB3000000)
    Box(
        modifier = Modifier
            .size(size.dp)
            .clip(CircleShape)
            .background(fill)
            .border(2.dp, if (enabled) accent else WarColors.TextDim, CircleShape)
            .pointerInput(enabled, hold, holdIntervalMs) {
                detectTapGestures(
                    onPress = {
                        if (!enabled) return@detectTapGestures
                        onClick()
                        if (hold) {
                            // Automatic weapons keep firing while the button is held.
                            while (true) {
                                if (tryAwaitRelease()) break
                                delay(holdIntervalMs)
                                onClick()
                            }
                        }
                    },
                )
            },
        contentAlignment = Alignment.Center,
    ) {
        Text(
            text = label,
            style = WarText.label.copy(
                color = if (enabled) accent else WarColors.TextDim,
                fontSize = if (size >= 80) 18.sp else 14.sp,
            ),
        )
    }
}

@Composable
private fun WeaponStrip(
    state: GameStateHolder,
    onSwitch: (Weapon) -> Unit,
    modifier: Modifier = Modifier,
) {
    Column(modifier, horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Weapon.entries.forEach { weapon ->
            val selected = weapon == state.weapon
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(if (selected) WarColors.PrimaryDim else WarColors.Panel)
                    .pointerInput(weapon) { detectTapGestures { onSwitch(weapon) } }
                    .padding(horizontal = 8.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = weapon.shortName,
                    style = WarText.tiny.copy(
                        color = if (selected) WarColors.Text else WarColors.TextDim,
                        fontWeight = FontWeight.Bold,
                    ),
                )
                Spacer(Modifier.width(8.dp))
                Text(
                    text = weapon.magazine.toString(),
                    style = WarText.tiny.copy(color = WarColors.TextDim),
                )
            }
        }
    }
}

/* ------------------------------------------------------------- movement stick */

@Composable
private fun MovementStick(onMove: (Float, Float) -> Unit, modifier: Modifier = Modifier) {
    var knob by remember { mutableStateOf(Offset.Zero) }
    val radius = 60.dp
    Box(
        modifier = modifier
            .size(120.dp)
            .clip(CircleShape)
            .background(Color(0x66000000))
            .border(2.dp, WarColors.PrimaryDim, CircleShape)
            .pointerInput(Unit) {
                detectDragGestures(
                    onDragEnd = {
                        knob = Offset.Zero
                        onMove(0f, 0f)
                    },
                    onDragCancel = {
                        knob = Offset.Zero
                        onMove(0f, 0f)
                    },
                ) { change, dragAmount ->
                    change.consume()
                    val next = knob + dragAmount
                    val max = 44.dp.toPx()
                    knob = if (next.getDistance() > max) {
                        Offset(next.x / next.getDistance() * max, next.y / next.getDistance() * max)
                    } else {
                        next
                    }
                    onMove(knob.x / max, knob.y / max)
                }
            },
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(radius)) {
            drawCircle(
                color = WarColors.Primary.copy(alpha = 0.35f),
                radius = 18.dp.toPx(),
                center = center,
            )
            drawCircle(color = WarColors.PrimaryDim, radius = size.minDimension / 2f)
        }
    }
}

/* -------------------------------------------------------------------- banners */

@Composable
private fun TrackingBanner(state: GameStateHolder, modifier: Modifier = Modifier) {
    when (state.tracking) {
        TrackingQuality.LOST -> Banner(
            text = "TRACKING LOST - FIRING DISABLED",
            color = WarColors.Danger,
            modifier = modifier,
        )
        TrackingQuality.DEGRADED -> Banner(
            text = "TRACKING DEGRADED",
            color = WarColors.Warning,
            modifier = modifier,
        )
        TrackingQuality.OK -> Unit
    }
}

@Composable
private fun Banner(text: String, color: Color, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .clip(RoundedCornerShape(4.dp))
            .background(color.copy(alpha = 0.85f))
            .padding(horizontal = 14.dp, vertical = 6.dp),
    ) {
        Text(
            text = text,
            style = WarText.label.copy(color = Color.Black, fontSize = 16.sp),
            textAlign = TextAlign.Center,
        )
    }
}

@Composable
private fun RespawnOverlay(state: GameStateHolder, now: Long, modifier: Modifier = Modifier) {
    if (state.alive) return
    val remaining = ((state.respawnAt - now) / 1000f).coerceAtLeast(0f)
    Column(modifier, horizontalAlignment = Alignment.CenterHorizontally) {
        Text(
            text = "RESPAWNING IN ${remaining.roundToInt()}",
            style = WarText.small.copy(fontSize = 22.sp, color = WarColors.Danger),
            modifier = Modifier.hudScrim(padding = 10, corner = 8),
        )
    }
}

/* ------------------------------------------------------------------- helpers */

private fun DrawScope.drawTextCentered(text: String, x: Float, y: Float, sizePx: Float, color: Int) {
    val paint = android.graphics.Paint().apply {
        this.color = color
        textSize = sizePx
        textAlign = android.graphics.Paint.Align.CENTER
        isFakeBoldText = true
    }
    drawContext.canvas.nativeCanvas.drawText(text, x, y, paint)
}
