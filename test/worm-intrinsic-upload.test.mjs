import test from 'node:test';
import assert from 'node:assert/strict';
import {WebGLAttributes} from 'three/src/renderers/webgl/WebGLAttributes.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';

// Exercise the exact Three r184 WebGLAttributes implementation, not a custom
// update-range simulation. A byte-retaining mock GL records submission calls;
// this is a correctness/dispatch test, not a GPU or driver timing benchmark.
function fakeContext(){
 let bound=null;
 const gl={ARRAY_BUFFER:34962,FLOAT:5126,created:0,subCalls:0,subBytes:0,
  createBuffer(){this.created++;return {bytes:null};},
  bindBuffer(_target,b){bound=b;},
  bufferData(_target,array){bound.bytes=Uint8Array.from(new Uint8Array(array.buffer,array.byteOffset,array.byteLength));},
  bufferSubData(_target,offset,array,start=0,count=array.length){const n=count*array.BYTES_PER_ELEMENT;bound.bytes.set(new Uint8Array(array.buffer,array.byteOffset+start*array.BYTES_PER_ELEMENT,n),offset);this.subCalls++;this.subBytes+=n;},
  deleteBuffer(){}
 };
 return {gl,manager:WebGLAttributes(gl)};
}
const buf=a=>Buffer.from(a.buffer,a.byteOffset,a.byteLength);
function upload(ctx,geometry){for(const a of Object.values(geometry.attributes))ctx.manager.update(a,ctx.gl.ARRAY_BUFFER);}
function assertGPU(ctx,view){const g=view.mesh.geometry,sides=view.metrics().sides,count=g.drawRange.count/(6*sides)+1,verts=count*(sides+1);
 for(const a of Object.values(g.attributes)){const n=verts*a.itemSize*a.array.BYTES_PER_ELEMENT;assert.equal(Buffer.compare(buf(ctx.manager.get(a).buffer.bytes.subarray(0,n)),buf(new Uint8Array(a.array.buffer,a.array.byteOffset,n))),0,'active GPU bytes differ from CPU');}
}
function compare(a,b){const x=a.mesh.geometry,y=b.mesh.geometry;assert.deepEqual(x.drawRange,y.drawRange);assert.deepEqual(x.boundingSphere,y.boundingSphere);assert.equal(a.group.visible,b.group.visible);
 for(const k of Object.keys(x.attributes))assert.equal(Buffer.compare(buf(x.attributes[k].array),buf(y.attributes[k].array)),0,k);
}
const create=(w,on,cache=true)=>createWormV3(w,{quality:'high',own:!w.ai,intrinsicCache:cache,intrinsicUploadSkip:on});
const shape=(w,dist=0)=>({w,dist});
function update(view,pose){view.update(pose.w,terrainHeight,1/60,pose.dist);}

test('exact hit preserves pending UV/color upload through delayed draw, hidden state, LOD, growth and context recreation',()=>{
 const game=createGame({seed:123,aiCount:2,foodCount:40}),w=game.worms[1];game.status='playing';
 const a=create(w,false),b=create(w,true);let A=fakeContext(),B=fakeContext();
 const step=(pose,draw=true)=>{for(const v of [a,b])update(v,pose);compare(a,b);if(draw){upload(A,a.mesh.geometry);upload(B,b.mesh.geometry);assertGPU(A,a);assertGPU(B,b);}};
 const attrs=b.mesh.geometry.attributes;
 try{
  // First update, then cache hit before any GL buffer exists. Existing pending
  // marking cannot be cleared and first bufferData must populate every byte.
  step(shape(w),false);const initial=attrs.color.version,range=structuredClone(attrs.color.updateRanges);step(shape(w),false);
  assert.equal(attrs.color.version,initial);assert.deepEqual(attrs.color.updateRanges,range);
  step(shape(w));assert.equal(B.gl.created,4);assert.equal(B.gl.subCalls,0);
  // Repeat a cached hit with real r184 path, now only two buffers should submit.
  step(shape(w));assert.equal(A.gl.subCalls,4);assert.equal(B.gl.subCalls,2);
  // Exact hit following a size/LOD miss while render is skipped must preserve
  // that miss's version/ranges; then hidden and resumed state must upload them.
  w.size*=1.37;step(shape(w,200),false);const pending=attrs.uv.version,pendingRanges=structuredClone(attrs.uv.updateRanges);step(shape(w,200),false);
  assert.equal(attrs.uv.version,pending);assert.deepEqual(attrs.uv.updateRanges,pendingRanges);
  w.alive=false;step(shape(w,200),false);w.alive=true;step(shape(w,200));
  // Smaller/larger active draw counts, simulated depth and movement, skipped
  // render patterns, and a freshly created WebGLAttributes context mid-replay.
  for(let i=0;i<60;i++){
   updateGame(game,{x:Math.cos(i/20),z:Math.sin(i/20),dive:i<18,jump:i===30,boost:i%20<8},1/60);
   const pose=shape(game.worms[1],i>=20&&i<40?200:0);if(i===28){A=fakeContext();B=fakeContext();}
   step(pose,i%4!==0);
  }
  assert.ok(B.gl.subCalls<A.gl.subCalls);assert.ok(B.gl.subBytes<A.gl.subBytes);
 }finally{a.dispose();b.dispose();}
});

test('opt-in cannot suppress uploads when intrinsic cache is disabled',()=>{
 const w=createGame({seed:1,aiCount:0,foodCount:0}).player,a=create(w,false,false),b=create(w,true,false),A=fakeContext(),B=fakeContext();
 try{for(let i=0;i<3;i++){update(a,shape(w));update(b,shape(w));compare(a,b);upload(A,a.mesh.geometry);upload(B,b.mesh.geometry);assertGPU(A,a);assertGPU(B,b);}
 assert.equal(A.gl.subCalls,B.gl.subCalls);assert.equal(A.gl.subBytes,B.gl.subBytes);assert.equal(a.mesh.geometry.attributes.uv.version,b.mesh.geometry.attributes.uv.version);
 }finally{a.dispose();b.dispose();}
});
