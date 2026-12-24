export interface Vec3 { x:number; y:number; z:number }
export interface Aabb { min:Vec3; max:Vec3 }
export function hitbox(p:Vec3):Aabb { return {min:{x:p.x-.5,y:p.y-1,z:p.z-.5},max:{x:p.x+.5,y:p.y+1,z:p.z+.5}} }
export function normalize(v:Vec3):Vec3|null { const n=Math.hypot(v.x,v.y,v.z); return n>1e-6&&Number.isFinite(n)?{x:v.x/n,y:v.y/n,z:v.z/n}:null }
export function rayAabb(o:Vec3,d:Vec3,b:Aabb,range=50):number|null {
 let lo=0,hi=range;for(const k of ['x','y','z'] as (keyof Vec3)[]){if(Math.abs(d[k])<1e-8){if(o[k]<b.min[k]||o[k]>b.max[k])return null;}else{let a=(b.min[k]-o[k])/d[k],z=(b.max[k]-o[k])/d[k];if(a>z)[a,z]=[z,a];lo=Math.max(lo,a);hi=Math.min(hi,z);if(lo>hi)return null;}}return lo;
}
