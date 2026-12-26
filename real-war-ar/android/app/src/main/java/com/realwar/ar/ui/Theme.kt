package com.realwar.ar.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** Original colour palette of REAL WAR AR - no third party branding. */
object WarColors {
    val Background = Color(0xFF070A0E)
    val Panel = Color(0xCC000000)
    val Scrim = Color(0x66000000)
    val Primary = Color(0xFF3FE0C8)
    val PrimaryDim = Color(0x803FE0C8)
    val Danger = Color(0xFFFF4D5A)
    val Warning = Color(0xFFFFB020)
    val Healthy = Color(0xFF4ADE80)
    val Text = Color(0xFFF2F5F7)
    val TextDim = Color(0xFF9AA6B2)
    val Enemy = Color(0xFFFF7A5A)
    val Friendly = Color(0xFF6FD3FF)
}

/** Typography used by the HUD. */
object WarText {
    val tiny = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 14.sp,
        color = WarColors.Text,
    )
    val small = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Medium,
        fontSize = 16.sp,
        color = WarColors.Text,
    )
    val label = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        color = WarColors.TextDim,
        letterSpacing = 1.2.sp,
    )
    val ammo = TextStyle(
        fontFamily = FontFamily.Monospace,
        fontWeight = FontWeight.Bold,
        fontSize = 32.sp,
        color = WarColors.Text,
    )
}

/**
 * 40% black scrim behind the HUD texts, as specified in the design review.
 */
@Composable
fun Modifier.hudScrim(padding: Int = 6, corner: Int = 6): Modifier = this
    .clip(RoundedCornerShape(corner.dp))
    .background(WarColors.Panel)
    .padding(padding.dp)
