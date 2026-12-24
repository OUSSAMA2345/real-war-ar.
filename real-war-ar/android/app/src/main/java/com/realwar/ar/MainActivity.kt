package com.realwar.ar
import android.Manifest
import android.content.pm.PackageManager
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import com.google.ar.core.ArCoreApk
import com.google.ar.core.Session
import okhttp3.*

/** Connectivity/ARCore session starter. Shared anchors and camera renderer are NOT yet implemented. */
class MainActivity: ComponentActivity() {
 private var session: Session? = null
 private val permission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { if(it) startAr() }
 private fun startAr(){try { if(ArCoreApk.getInstance().requestInstall(this,true)==ArCoreApk.InstallStatus.INSTALLED && checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED){session=Session(this);session?.resume()} }catch(e:Exception){} }
 override fun onCreate(savedInstanceState:Bundle?){super.onCreate(savedInstanceState);setContent {
 var url by remember { mutableStateOf("wss://REPLACE-WITH-YOUR-SERVER") }
 var room by remember { mutableStateOf("") }
 var status by remember { mutableStateOf("Not connected") }
 var socket by remember { mutableStateOf<WebSocket?>(null) }
 val client=remember { OkHttpClient() }
 Column(Modifier.fillMaxSize().padding(24.dp),verticalArrangement=Arrangement.spacedBy(12.dp)){
 Text("REAL WAR AR - engineering starter",style=MaterialTheme.typography.headlineSmall)
 Text("ARCore tracking + shared multiplayer hitboxes are not yet integrated.")
 OutlinedTextField(value=url,onValueChange={url=it},label={Text("WebSocket URL")})
 Button(onClick={try{socket=client.newWebSocket(Request.Builder().url(url).build(),object:WebSocketListener(){override fun onOpen(webSocket:WebSocket,response:Response){runOnUiThread{status="Connected"}};override fun onMessage(webSocket:WebSocket,text:String){runOnUiThread{status=text.take(300)}};override fun onFailure(webSocket:WebSocket,t:Throwable,response:Response?){runOnUiThread{status=t.message?:"Connection failed"}}})}catch(e:Exception){status=e.message?:"Invalid URL"}}){Text("Connect")}
 Button(onClick={socket?.send("{\"type\":\"CREATE_ROOM\"}")}){Text("Create room")}
 OutlinedTextField(value=room,onValueChange={room=it},label={Text("Room code")})
 Button(onClick={socket?.send("{\"type\":\"JOIN_ROOM\",\"roomCode\":\"${room}\"}")}){Text("Join room")}
 Text(status)
 }
 }}
 if(checkSelfPermission(Manifest.permission.CAMERA)!=PackageManager.PERMISSION_GRANTED)permission.launch(Manifest.permission.CAMERA) else startAr()
 }
 override fun onPause(){super.onPause();session?.pause()}
 override fun onResume(){super.onResume();if(session!=null)try{session?.resume()}catch(_:Exception){}}
 override fun onDestroy(){session?.close();super.onDestroy()}
}
