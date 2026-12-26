package com.realwar.ar.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.realwar.ar.game.GameStateHolder

/**
 * Pre game screen: connection, room and calibration.
 *
 * The arena calibration is the most important step: the first player who
 * calibrates defines the origin and the yaw of the arena frame, every hitbox
 * in the match is aligned to it.
 */
@Composable
fun LobbyScreen(
    state: GameStateHolder,
    serverUrl: String,
    roomCodeInput: String,
    onServerUrlChange: (String) -> Unit,
    onRoomCodeChange: (String) -> Unit,
    onNameChange: (String) -> Unit,
    onCreateRoom: () -> Unit,
    onJoinRoom: () -> Unit,
    onCalibrate: () -> Unit,
    onStart: () -> Unit,
    onDisconnect: () -> Unit,
) {
    Box(
        Modifier
            .fillMaxSize()
            .background(WarColors.Background)
            .padding(HUD_SAFE),
    ) {
        Row(
            Modifier.fillMaxSize(),
            horizontalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            // ------------------------------------------------------- connection
            Column(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(WarColors.Panel)
                    .padding(16.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Text(
                    "REAL WAR AR",
                    style = WarText.small.copy(fontSize = 26.sp, color = WarColors.Primary),
                )
                Text(
                    "Authoritative server - the phone is the player.",
                    style = WarText.tiny.copy(color = WarColors.TextDim),
                )
                Spacer(Modifier.height(4.dp))

                Text("SERVER", style = WarText.label)
                OutlinedTextField(
                    value = serverUrl,
                    onValueChange = onServerUrlChange,
                    label = { Text("wss://host:port", style = WarText.tiny) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Text("CALLSIGN", style = WarText.label)
                OutlinedTextField(
                    value = state.playerName,
                    onValueChange = onNameChange,
                    label = { Text("Player", style = WarText.tiny) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Text("ROOM CODE", style = WarText.label)
                OutlinedTextField(
                    value = roomCodeInput,
                    onValueChange = onRoomCodeChange,
                    label = { Text("ABC123", style = WarText.tiny) },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onCreateRoom,
                        colors = ButtonDefaults.buttonColors(containerColor = WarColors.Primary),
                    ) {
                        Text("CREATE", color = WarColors.Background, style = WarText.label)
                    }
                    OutlinedButton(onClick = onJoinRoom) {
                        Text("JOIN", style = WarText.label)
                    }
                    if (state.connected) {
                        OutlinedButton(onClick = onDisconnect) {
                            Text("LEAVE", style = WarText.label)
                        }
                    }
                }

                Spacer(Modifier.height(4.dp))
                Text(
                    text = state.statusText,
                    style = WarText.tiny.copy(color = WarColors.TextDim),
                )
                if (state.lastError.isNotEmpty()) {
                    Text(
                        text = state.lastError,
                        style = WarText.tiny.copy(color = WarColors.Danger),
                    )
                }
            }

            // ------------------------------------------------------------ room
            Column(
                Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(10.dp))
                    .background(WarColors.Panel)
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("ROOM", style = WarText.label)
                    Spacer(Modifier.width(10.dp))
                    Text(
                        text = state.roomCode.ifEmpty { "----" },
                        style = WarText.small.copy(color = WarColors.Primary),
                    )
                    Spacer(Modifier.weight(1f))
                    Text(
                        text = if (state.matchActive) "LIVE" else "LOBBY",
                        style = WarText.label.copy(
                            color = if (state.matchActive) WarColors.Healthy else WarColors.Warning,
                        ),
                    )
                }

                Text(
                    text = "Calibrate the arena marker: the origin and the yaw of the frame are fixed here and every hitbox follows them.",
                    style = WarText.tiny.copy(color = WarColors.TextDim),
                )

                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Button(
                        onClick = onCalibrate,
                        enabled = state.connected,
                        colors = ButtonDefaults.buttonColors(containerColor = WarColors.Warning),
                    ) {
                        Text(
                            if (state.calibrated) "RECALIBRATE" else "CALIBRATE MARKER",
                            color = WarColors.Background,
                            style = WarText.label,
                        )
                    }
                    Button(
                        onClick = onStart,
                        enabled = state.connected && state.players.size >= 2,
                        colors = ButtonDefaults.buttonColors(containerColor = WarColors.Healthy),
                    ) {
                        Text("START MATCH", color = WarColors.Background, style = WarText.label)
                    }
                }

                Text("PLAYERS", style = WarText.label)
                state.players.values.forEach { player ->
                    Row(
                        Modifier
                            .fillMaxWidth()
                            .padding(vertical = 2.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(
                            Modifier
                                .size(10.dp)
                                .clip(RoundedCornerShape(5.dp))
                                .background(
                                    if (player.alive) WarColors.Healthy else WarColors.Danger,
                                ),
                        )
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = player.name + if (player.id == state.playerId) " (you)" else "",
                            style = WarText.tiny.copy(fontWeight = FontWeight.Bold),
                            modifier = Modifier.weight(1f),
                        )
                        Text(
                            text = "${player.hp} HP",
                            style = WarText.tiny.copy(color = WarColors.TextDim),
                        )
                        Spacer(Modifier.width(10.dp))
                        Text(
                            text = if (player.calibrated) "CAL" else "---",
                            style = WarText.tiny.copy(
                                color = if (player.calibrated) WarColors.Primary else WarColors.TextDim,
                            ),
                        )
                    }
                }

                Spacer(Modifier.weight(1f))
                Text(
                    text = "Never use this game while walking near traffic or other hazards. Virtual gameplay only.",
                    style = WarText.tiny.copy(color = WarColors.Warning, fontSize = 12.sp),
                )
            }
        }
    }
}
