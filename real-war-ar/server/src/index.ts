import http from 'node:http';
import crypto from 'node:crypto';
import {WebSocketServer,WebSocket} from 'ws';
import {hitbox,normalize,rayAabb,type Vec3} from './math/rayAabb.js';
type Player={id:string;ws:WebSocket;hp:number;position:Vec3;forward:Vec3;calibrated:boolean;lastPose:number;lastFire:number};
type Room={code:string;players:Map<string,Player>;active:boolean};
const rooms=new Map<string,Room>();const sessions=new Map<WebSocket,{room:Room;player:Player}>();
const server=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,rooms:rooms.size}));});
const wss=new WebSocketServer({server});
function send(ws:WebSocket,msg:unknown){if(ws.readyState===WebSocket.OPEN)ws.send(JSON.stringify(msg));}
function broadcast(r:Room,msg:unknown){for(const p of r.players.values())send(p.ws,msg)}
function state(r:Room){return {type:'ROOM_STATE',roomCode:r.code,active:r.active,players:[...r.players.values()].map(p=>({id:p.id,hp:p.hp,position:p.position,calibrated:p.calibrated}))}}
function vec(v:any):v is Vec3{return v&&['x','y','z'].every(k=>typeof v[k]==='number'&&Number.isFinite(v[k])&&Math.abs(v[k])<10000)}
wss.on('connection',ws=>{ws.on('message',raw=>{let m:any;try{m=JSON.parse(raw.toString())}catch{return send(ws,{type:'ERROR',reason:'INVALID_JSON'})}
 if(m.type==='CREATE_ROOM'){const code=crypto.randomBytes(4).toString('hex').slice(0,6).toUpperCase();const r:Room={code,players:new Map(),active:false};rooms.set(code,r);join(r);return;}
 if(m.type==='JOIN_ROOM'){const r=rooms.get(String(m.roomCode||'').toUpperCase());if(!r||r.players.size>=2)return send(ws,{type:'ERROR',reason:'ROOM_NOT_FOUND_OR_FULL'});join(r);return;}
 const s=sessions.get(ws);if(!s)return send(ws,{type:'ERROR',reason:'NOT_JOINED'});const {room:r,player:p}=s;const now=Date.now();
 if(m.type==='CALIBRATED'){p.calibrated=Boolean(m.value);broadcast(r,state(r));}
 if(m.type==='START'){if(r.players.size===2&&[...r.players.values()].every(x=>x.calibrated)){r.active=true;broadcast(r,state(r))}}
 if(m.type==='POSE'&&vec(m.position)&&vec(m.forward)){p.position=m.position;p.forward=normalize(m.forward)||p.forward;p.lastPose=now;}
 if(m.type==='FIRE'){if(!r.active||p.hp<=0||now-p.lastFire<350||now-p.lastPose>400||!p.calibrated)return send(ws,{type:'SHOT',result:'REJECTED'});p.lastFire=now;let result='MISS',victim='';const dir=normalize(p.forward);if(dir)for(const q of r.players.values()){if(q===p||q.hp<=0||!q.calibrated||now-q.lastPose>400)continue;const distance=rayAabb(p.position,dir,hitbox(q.position));if(distance!==null){q.hp=Math.max(0,q.hp-25);result='HIT';victim=q.id;if(q.hp===0)r.active=false;break;}}broadcast(r,{type:'SHOT',result,victim});broadcast(r,state(r));}
 });ws.on('close',()=>{const s=sessions.get(ws);if(s){s.room.players.delete(s.player.id);sessions.delete(ws);if(!s.room.players.size)rooms.delete(s.room.code);else broadcast(s.room,state(s.room));}});
 function join(r:Room){const p:Player={id:crypto.randomUUID(),ws,hp:100,position:{x:0,y:0,z:0},forward:{x:0,y:0,z:-1},calibrated:false,lastPose:0,lastFire:0};r.players.set(p.id,p);sessions.set(ws,{room:r,player:p});send(ws,{type:'JOINED',id:p.id,roomCode:r.code});broadcast(r,state(r));}
});
server.listen(Number(process.env.PORT||8080),()=>console.log('REAL WAR AR server ready'));
