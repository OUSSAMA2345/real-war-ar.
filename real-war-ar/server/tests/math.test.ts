import test from 'node:test';import assert from 'node:assert/strict';import {hitbox,rayAabb,normalize} from '../src/math/rayAabb.js';
test('1m x 1m x 2m phone-centered hitbox',()=>{const b=hitbox({x:0,y:1,z:0});assert.equal(b.max.x-b.min.x,1);assert.equal(b.max.y-b.min.y,2)});
test('ray hit at 4.5m',()=>{assert.equal(rayAabb({x:0,y:1,z:5},{x:0,y:0,z:-1},hitbox({x:0,y:1,z:0})),4.5)});
test('ray miss',()=>{assert.equal(rayAabb({x:.6,y:1,z:5},{x:0,y:0,z:-1},hitbox({x:0,y:1,z:0})),null)});
test('reject zero vector',()=>assert.equal(normalize({x:0,y:0,z:0}),null));
