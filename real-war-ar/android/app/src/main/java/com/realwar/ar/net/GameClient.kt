package com.realwar.ar.net

import android.util.Log
import com.realwar.ar.core.ArenaFrame
import com.realwar.ar.core.Vec3
import com.realwar.ar.game.Weapon
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener
import org.json.JSONObject
import java.util.concurrent.TimeUnit

enum class ConnectionStatus { DISCONNECTED, CONNECTING, CONNECTED, FAILED }

/**
 * WebSocket transport for the authoritative server.
 *
 * The client never sends state, only intent: poses, shot requests, reloads
 * and calibration. Every timestamp is sent in the local clock domain, the
 * server corrects it with the clock offset it estimates from the ping/pong
 * exchange.
 */
class GameClient(private val scope: CoroutineScope) {

    private val http = OkHttpClient.Builder()
        .pingInterval(15, TimeUnit.SECONDS)
        .connectTimeout(10, TimeUnit.SECONDS)
        .readTimeout(0, TimeUnit.MILLISECONDS)
        .build()

    private var socket: WebSocket? = null
    private var pingJob: Job? = null

    private val _events = MutableSharedFlow<ServerEvent>(extraBufferCapacity = 256)
    val events: SharedFlow<ServerEvent> = _events.asSharedFlow()

    private val _status = MutableStateFlow(ConnectionStatus.DISCONNECTED)
    val status: StateFlow<ConnectionStatus> = _status.asStateFlow()

    /** serverTime - clientTime, estimated from the ping/pong exchange. */
    @Volatile
    var serverOffsetMs: Long = 0L
        private set

    @Volatile
    var lastError: String? = null
        private set

    /** Round trip time of the last ping, in milliseconds. */
    @Volatile
    var rttMs: Long = 0L
        private set

    val connected: Boolean get() = _status.value == ConnectionStatus.CONNECTED

    // ------------------------------------------------------------------ setup

    fun connect(url: String) {
        if (url.isBlank()) {
            _status.value = ConnectionStatus.FAILED
            lastError = "Server URL is empty"
            return
        }
        disconnect()
        _status.value = ConnectionStatus.CONNECTING
        lastError = null
        val request = Request.Builder().url(url).build()
        socket = http.newWebSocket(request, listener)
        startPingLoop()
    }

    fun disconnect() {
        pingJob?.cancel()
        pingJob = null
        socket?.close(1000, "bye")
        socket = null
        _status.value = ConnectionStatus.DISCONNECTED
    }

    private val listener = object : WebSocketListener() {
        override fun onOpen(webSocket: WebSocket, response: Response) {
            _status.value = ConnectionStatus.CONNECTED
            Log.i(TAG, "connected to ${webSocket.request.url}")
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            val event = Protocol.decode(text) ?: return
            if (event is ServerEvent.Pong) {
                val now = System.currentTimeMillis()
                rttMs = now - event.clientTime
                serverOffsetMs = event.serverTime - event.clientTime - rttMs / 2
                return
            }
            if (event is ServerEvent.ServerPing) {
                send(
                    JSONObject()
                        .put("type", "PONG")
                        .put("clientTime", System.currentTimeMillis())
                        .put("serverTime", event.serverTime),
                )
                return
            }
            scope.launch { _events.emit(event) }
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
            _status.value = ConnectionStatus.FAILED
            lastError = t.message ?: "connection failed"
            Log.w(TAG, "connection failed: ${t.message}")
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            _status.value = ConnectionStatus.DISCONNECTED
            webSocket.close(code, reason)
        }
    }

    private fun startPingLoop() {
        pingJob?.cancel()
        pingJob = scope.launch {
            while (isActive) {
                send(
                    JSONObject()
                        .put("type", "PING")
                        .put("clientTime", System.currentTimeMillis()),
                )
                delay(1000L)
            }
        }
    }

    // ---------------------------------------------------------------- sending

    fun send(message: JSONObject): Boolean {
        val ws = socket ?: return false
        if (ws.readyState != WebSocket.OPEN) return false
        return ws.send(message.toString())
    }

    fun createRoom(name: String) {
        send(JSONObject().put("type", "CREATE_ROOM").put("name", name))
    }

    fun joinRoom(roomCode: String, name: String) {
        send(JSONObject().put("type", "JOIN_ROOM").put("roomCode", roomCode).put("name", name))
    }

    fun startMatch() {
        send(JSONObject().put("type", "START"))
    }

    /** Calibration defines the arena frame: origin + marker yaw. */
    fun sendCalibration(frame: ArenaFrame) {
        send(
            JSONObject()
                .put("type", "CALIBRATE")
                .put("origin", Protocol.encodeVec(frame.origin))
                .put("yaw", frame.yawDeg.toDouble()),
        )
    }

    fun sendPose(
        seq: Long,
        position: Vec3,
        forward: Vec3,
        poseAgeMs: Long,
        tracking: String,
    ) {
        send(
            JSONObject()
                .put("type", "POSE")
                .put("seq", seq)
                .put("t", System.currentTimeMillis())
                .put("position", Protocol.encodeVec(position))
                .put("forward", Protocol.encodeVec(forward))
                .put("poseAgeMs", poseAgeMs)
                .put("tracking", tracking),
        )
    }

    fun sendFire(
        seq: Long,
        weapon: Weapon,
        origin: Vec3,
        direction: Vec3,
        ads: Boolean,
    ) {
        send(
            JSONObject()
                .put("type", "FIRE")
                .put("seq", seq)
                .put("weapon", weapon.id)
                .put("t", System.currentTimeMillis())
                .put("origin", Protocol.encodeVec(origin))
                .put("direction", Protocol.encodeVec(direction))
                .put("ads", ads),
        )
    }

    fun sendReload(weapon: Weapon) {
        send(JSONObject().put("type", "RELOAD").put("seq", nextSeq()).put("weapon", weapon.id))
    }

    fun sendSwitchWeapon(weapon: Weapon) {
        send(JSONObject().put("type", "SWITCH_WEAPON").put("weapon", weapon.id))
    }

    fun sendRespawn() {
        send(JSONObject().put("type", "RESPAWN"))
    }

    /** Monotonic sequence for the anti replay guard on the server. */
    private var seq = 0L

    @Synchronized
    fun nextSeq(): Long {
        seq += 1
        return seq
    }

    /** Estimated server time for the local clock reading. */
    fun serverNow(): Long = System.currentTimeMillis() + serverOffsetMs

    companion object {
        private const val TAG = "GameClient"
    }
}
