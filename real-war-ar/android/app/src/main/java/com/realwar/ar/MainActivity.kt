package com.realwar.ar

import android.Manifest
import android.content.Context
import android.content.pm.PackageManager
import android.opengl.GLSurfaceView
import android.os.Bundle
import android.view.WindowManager
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.content.ContextCompat
import androidx.lifecycle.lifecycleScope
import com.realwar.ar.ar.ArController
import com.realwar.ar.ar.ArRenderer
import com.realwar.ar.game.GameController
import com.realwar.ar.game.GameStateHolder
import com.realwar.ar.net.GameClient
import com.realwar.ar.net.ServerEvent
import com.realwar.ar.ui.HudScreen
import com.realwar.ar.ui.LobbyScreen
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch

/** GLSurfaceView that renders the AR camera feed and the arena markers. */
class ArSurfaceView(context: Context, ar: ArController) : GLSurfaceView(context) {
    val renderer: ArRenderer = ArRenderer(ar)

    init {
        setEGLContextClientVersion(2)
        setEGLConfigChooser(8, 8, 8, 8, 16, 0)
        preserveEGLContextOnPause = true
        setRenderer(renderer)
        renderMode = RENDERMODE_CONTINUOUSLY
    }
}

/**
 * REAL WAR AR - native Kotlin + ARCore client.
 *
 * The phone is the player: the rear camera feeds the AR view, the ARCore pose
 * is the position of the player and every shot is validated by the server.
 */
class MainActivity : ComponentActivity() {

    private lateinit var arController: ArController
    private lateinit var client: GameClient
    private lateinit var state: GameStateHolder
    private lateinit var controller: GameController
    private lateinit var surfaceView: ArSurfaceView

    private var serverUrl by mutableStateOf(DEFAULT_SERVER_URL)

    /** Action that waits for the socket to be open (create / join room). */
    private var pendingAction: (() -> Unit)? = null

    private val permissionLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) startArSession()
        }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)

        arController = ArController(this)
        client = GameClient(lifecycleScope)
        state = GameStateHolder()
        controller = GameController(this, lifecycleScope, arController, client, state)

        serverUrl = getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_URL, DEFAULT_SERVER_URL) ?: DEFAULT_SERVER_URL

        surfaceView = ArSurfaceView(this, arController)
        controller.onArenaFrame = { frame ->
            surfaceView.renderer.arenaFrame = frame
            surfaceView.renderer.rebuildMarkers()
        }

        controller.start()
        observeConnection()

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED
        ) {
            startArSession()
        } else {
            permissionLauncher.launch(Manifest.permission.CAMERA)
        }

        setContent {
            GameRoot()
        }
    }

    private fun startArSession() {
        if (!arController.isInstalled()) {
            state.statusText = "This device does not support ARCore"
            return
        }
        if (!arController.createSession()) {
            state.statusText = "The AR session could not be started"
            return
        }
        arController.resume()
    }

    private fun observeConnection() {
        lifecycleScope.launch {
            client.status.collect { status ->
                state.connected = status == com.realwar.ar.net.ConnectionStatus.CONNECTED
                state.statusText = when (status) {
                    com.realwar.ar.net.ConnectionStatus.CONNECTED -> "Connected"
                    com.realwar.ar.net.ConnectionStatus.CONNECTING -> "Connecting..."
                    com.realwar.ar.net.ConnectionStatus.FAILED ->
                        client.lastError ?: "Connection failed"
                    else -> "Not connected"
                }
                if (status == com.realwar.ar.net.ConnectionStatus.FAILED) {
                    state.lastError = client.lastError ?: "Connection failed"
                }
                if (status == com.realwar.ar.net.ConnectionStatus.CONNECTED) {
                    pendingAction?.invoke()
                    pendingAction = null
                }
            }
        }
        lifecycleScope.launch {
            client.events.collect { event ->
                if (event is ServerEvent.Welcome) {
                    getSharedPreferences(PREFS, Context.MODE_PRIVATE)
                        .edit()
                        .putString(KEY_SERVER_URL, serverUrl)
                        .apply()
                }
            }
        }
    }

    @Composable
    private fun GameRoot() {
        var roomCode by remember { mutableStateOf("") }
        val showHud = state.connected && state.calibrated

        Box(Modifier.fillMaxSize()) {
            AndroidView(
                factory = { surfaceView },
                modifier = Modifier.fillMaxSize(),
            )

            if (showHud) {
                HudScreen(
                    state = state,
                    headingDeg = controller.headingDeg,
                    markerBearingDeg = controller.markerBearingDeg,
                    viewDirFrame = controller.viewDirFrame,
                    onFire = { controller.fire() },
                    onReload = { controller.reload() },
                    onAds = {
                        controller.toggleAds()
                        surfaceView.renderer.zoom = if (state.ads) ADS_ZOOM else 1f
                    },
                    onSwitchWeapon = { controller.switchWeapon(it) },
                    onMove = { x, y -> controller.onMove(x, y) },
                )
            } else {
                LobbyScreen(
                    state = state,
                    serverUrl = serverUrl,
                    roomCodeInput = roomCode,
                    onServerUrlChange = { serverUrl = it },
                    onRoomCodeChange = { roomCode = it.uppercase() },
                    onNameChange = { state.playerName = it },
                    onCreateRoom = {
                        pendingAction = { controller.createRoom() }
                        client.connect(serverUrl)
                    },
                    onJoinRoom = {
                        pendingAction = { controller.joinRoom(roomCode) }
                        client.connect(serverUrl)
                    },
                    onCalibrate = { controller.calibrate() },
                    onStart = { controller.startMatch() },
                    onDisconnect = { client.disconnect() },
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        if (::surfaceView.isInitialized) surfaceView.onResume()
        arController.resume()
    }

    override fun onPause() {
        arController.pause()
        if (::surfaceView.isInitialized) surfaceView.onPause()
        super.onPause()
    }

    override fun onDestroy() {
        controller.stop()
        client.disconnect()
        arController.close()
        super.onDestroy()
    }

    companion object {
        private const val PREFS = "real_war_ar"
        private const val KEY_SERVER_URL = "server_url"
        private const val DEFAULT_SERVER_URL = "ws://10.0.2.2:8080"

        /** 65 degrees hip fire to 40 degrees aimed down sights. */
        private const val ADS_ZOOM = 1.75f
    }
}
