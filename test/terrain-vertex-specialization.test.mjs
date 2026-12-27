import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createDesertV3} from '../src/desert-v3.js';
import {createGrooveLifetime} from '../src/groove-lifetime.js';
import {createTerrainVertexCoverage,createTerrainMenuWarmup,TERRAIN_VERTEX_STATIC,TERRAIN_VERTEX_TRACE,TERRAIN_VERTEX_FULL,TERRAIN_NORMAL_STEP} from '../src/terrain-vertex-coverage.js';

test('trace coverage includes bilinear/stencil reach, tile seams, distant static terrain and separate upload snapshots',()=>{
 const atlasSize=768,span=212,extent=422,tilesPerAxis=8,block=16;
 const c=createTerrainVertexCoverage({atlasSize,span,extent,tilesPerAxis,atlasBlock:block});
 const texel=span/atlasSize,tileSide=extent/tilesPerAxis,step=TERRAIN_NORMAL_STEP;
 let active=new Set([0,47,47*48,48*48-1,23*48+23,24*48+24,17*48+18,12*48+33]);
 c.refreshUploadedTrace(fn=>active.forEach(fn));
 const old=Array.from(c.updateModes([]));
 assert.ok(old.some(m=>m===TERRAIN_VERTEX_TRACE));assert.ok(old.some(m=>m===TERRAIN_VERTEX_STATIC));
 const center=t=>(t+.5)*texel-span/2;
 for(const a of active){
   const bx=a%48,bz=Math.floor(a/48);
   // All corners of the actual filter+normal support must be included, even
   // when they fall exactly over a duplicated terrain tile seam.
   const xs=[center(bx*block)-texel-step,center(bx*block+block-1)+texel+step];
   const zs=[center(bz*block)-texel-step,center(bz*block+block-1)+texel+step];
   for(let z=0;z<tilesPerAxis;z++)for(let x=0;x<tilesPerAxis;x++){
     const x0=-extent/2+x*tileSide,z0=-extent/2+z*tileSide;
     const overlap=xs[1]>=x0&&xs[0]<=x0+tileSide&&zs[1]>=z0&&zs[0]<=z0+tileSide;
     if(overlap)assert.equal(old[z*tilesPerAxis+x],TERRAIN_VERTEX_TRACE);
   }
 }
 // CPU age can clear active pixels before their GPU upload: keep the previous
 // occupancy until a new upload snapshot is explicitly committed.
 active.clear();assert.deepEqual(Array.from(c.updateModes([])),old);
 c.refreshUploadedTrace(fn=>active.forEach(fn));
 assert.ok(c.updateModes([]).every(v=>v===TERRAIN_VERTEX_STATIC));
});

test('active-block version changes on actual membership, not retracing or due-tile fairness rotation',()=>{
 const a=createGrooveLifetime(64);
 const initial=a.activeTileVersion();a.stampTrench(0,0);
 const added=a.activeTileVersion();assert.ok(added>initial);
 a.setTime(1);a.stampTrench(1,.4);a.stampWake(2,150);
 assert.equal(a.activeTileVersion(),added,'same block writes changed occupancy');
 a.setTime(42);a.retire(1);assert.equal(a.activeTileVersion(),added,'fade/rotation changed occupancy');
 a.setTime(50);a.retire();assert.ok(a.activeTileVersion()>added,'actual retirement must change occupancy');
 const blocks=[];a.visitActiveTiles(i=>blocks.push(i));assert.deepEqual(blocks,[]);
 const retired=a.activeTileVersion();a.reset();assert.ok(a.activeTileVersion()>retired,'reset must invalidate occupancy snapshot');
});
test('any active pressure front selects full terrain, tiny/remote/other fronts included, until the last front clears',()=>{
 const c=createTerrainVertexCoverage({atlasSize:768,span:212,extent:422,tilesPerAxis:8});
 c.refreshUploadedTrace(fn=>fn(23*48+23));
 const base=Array.from(c.updateModes([]));
 assert.equal(c.metrics().pressureFallback,false);
 assert.ok(base.some(v=>v===TERRAIN_VERTEX_STATIC)&&base.some(v=>v===TERRAIN_VERTEX_TRACE));
 for(const f of [{x:-52.75,y:52.75,z:1.28,w:.00199999999},{x:300,y:-300,z:2,w:.0000001},
                 {x:0,y:0,z:1,w:.6}]){
   assert.ok(c.updateModes([f]).every(v=>v===TERRAIN_VERTEX_FULL));
   assert.equal(c.metrics().full,64);assert.equal(c.metrics().pressureFallback,true);
 }
 // Even a zero/tiny amplitude transient front counted active by the
 // production update conservatively selects stock until its count clears.
 assert.ok(c.updateModes([{w:0}],true).every(v=>v===TERRAIN_VERTEX_FULL));
 c.refreshUploadedTrace(fn=>fn(47*48+47));
 assert.ok(c.updateModes([{w:0},{w:.01}]).every(v=>v===TERRAIN_VERTEX_FULL));
 const refreshed=Array.from(c.updateModes([{w:0},{w:0}]));
 assert.notDeepEqual(refreshed,base);
 assert.ok(refreshed.some(v=>v===TERRAIN_VERTEX_TRACE));
 assert.equal(c.metrics().pressureFallback,false);
 c.reset();assert.ok(c.updateModes([]).every(v=>v===TERRAIN_VERTEX_STATIC));
});

const terrainTiles=d=>d.group.children.filter(v=>v.name.startsWith('v3-physical-dune-tile'));
function shaderFor(tile){
 const shader={uniforms:{},vertexShader:'#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <lights_fragment_end>'};
 tile.material.onBeforeCompile(shader);return shader;
}
function mode(tile){
 const key=tile.material.customProgramCacheKey();
 return key.endsWith('-0')?0:key.endsWith('-1')?1:2;
}
function checkSupport(d,{stride=1}={}){
 const tiles=terrainTiles(d),shader=shaderFor(tiles[0]),atlas=shader.uniforms.tSandTracks.value.image;
 const fronts=shader.uniforms.uDiveSwells.value,span=shader.uniforms.uTrackSpan.value,size=atlas.width,data=atlas.data;
 // A nonzero bilinear source within the atlas support conservatively counts
 // as displaced even if different channels cancel in the shader formula.
 const anyTrace=(x,z)=>{
   const u=x/span+.5,v=z/span+.5;
   if(u<=0||u>=1||v<=0||v>=1)return false;
   const px=u*size-.5,py=v*size-.5,ix=Math.floor(px),iy=Math.floor(py);
   for(let j=0;j<2;j++)for(let i=0;i<2;i++){
     const tx=Math.max(0,Math.min(size-1,ix+i)),ty=Math.max(0,Math.min(size-1,iy+j)),k=(ty*size+tx)*4;
     if(data[k]||data[k+1]||data[k+2]||data[k+3])return true;
   }
   return false;
 };
 const anyFront=(x,z)=>fronts.some(f=>f.w>=.002&&((x-f.x)/f.z)**2+((z-f.y)/f.z)**2<=12);
 let checks=0;
 for(const tile of tiles){
   const m=mode(tile);if(m===TERRAIN_VERTEX_FULL)continue;
   const p=tile.geometry.attributes.position;
   for(let i=0;i<p.count;i++){
     // Every duplicate seam vertex remains a tested sample even in a
     // subsampled pose; the first moving pose uses stride1 on ALL vertices.
     const row=Math.floor(i/65),col=i%65;if(i%stride&&row!==0&&row!==64&&col!==0&&col!==64)continue;
     const x=p.getX(i),z=p.getZ(i);
     for(const [dx,dz] of [[0,0],[-.29,0],[.29,0],[0,-.29],[0,.29]]){
       if(m===TERRAIN_VERTEX_STATIC)assert.equal(anyTrace(x+dx,z+dz),false,'static tile missed trace at '+tile.name);
       assert.equal(anyFront(x+dx,z+dz),false,'cheap tile missed pressure front at '+tile.name);
       checks++;
     }
   }
 }
 return checks;
}
test('actual terrain tiles preserve full geometry and all supported trace/swell stencil samples across deposition, dive, aging and restart',()=>{
 const s=new THREE.Scene(),oldScene=new THREE.Scene();
 const d=createDesertV3({scene:s,terrainHeight:(x,z)=>Math.sin(x*.044)+Math.cos(z*.026)});
 const old=createDesertV3({scene:oldScene,terrainHeight:(x,z)=>Math.sin(x*.044)+Math.cos(z*.026),vertexSpecialization:false});
 const p={id:'player',size:2,x:-55,z:-53,angle:0,alive:true,diveState:'surface',diveProgress:0,diveDepth:0,body:[]};
 const other={id:'enemy',size:2,x:52,z:51,angle:.6,alive:true,diveState:'surface',diveProgress:0,diveDepth:0,body:[]};
 const g={player:p,worms:[p,other],status:'playing',elapsed:0,events:[]};
 const a=terrainTiles(d),b=terrainTiles(old);
 assert.equal(a.length,64);assert.equal(b.length,64);
 for(let i=0;i<64;i++){
   assert.deepEqual(a[i].geometry.index.array,b[i].geometry.index.array);
   for(const k of ['position','normal','uv'])assert.deepEqual(a[i].geometry.attributes[k].array,b[i].geometry.attributes[k].array);
   assert.equal(a[i].receiveShadow,b[i].receiveShadow);
   assert.deepEqual(a[i].geometry.boundingBox,b[i].geometry.boundingBox);
 }
 assert.equal(d.metrics().terrainVertexModes.static,64);assert.equal(old.metrics().terrainVertexModes.full,64);
 const staticMaterial=a[0].material,known=new Set([staticMaterial]);
 const step=()=>{g.elapsed+=.06;p.x+=.65;other.x+=.4;other.z+=.18;d.update(g,null,.06);old.update(g,null,.06);};
 for(let i=0;i<12;i++)step();
 assert.ok(d.metrics().terrainVertexModes.traceOnly>0);assert.ok(d.metrics().terrainVertexModes.static>0);
 assert.ok(checkSupport(d)>500000);
 a.forEach(t=>known.add(t.material));
 assert.deepEqual(shaderFor(a[0]).uniforms.tSandTracks.value.image.data,shaderFor(b[0]).uniforms.tSandTracks.value.image.data);
 Object.assign(p,{diveState:'entering',diveProgress:.22,diveDepth:.8});
 step();
 const fullMaterial=a[0].material;
 const assertFull=()=>{
   assert.equal(d.metrics().terrainVertexModes.full,64);
   assert.equal(d.metrics().terrainVertexModes.pressureFallback,true);
   assert.ok(a.every(t=>t.material===fullMaterial&&mode(t)===TERRAIN_VERTEX_FULL));
 };
 assertFull();
 Object.assign(p,{diveState:'submerged',diveProgress:1,diveDepth:4});
 Object.assign(other,{diveState:'entering',diveProgress:.45,diveDepth:.8});
 for(let i=0;i<8;i++){step();assertFull();}
 // Pause with live pressure keeps the exact same full material, no expiry
 // by wall time. Even the private test toggle cannot force a mixed mode.
 const deepTexture=shaderFor(a[0]).uniforms.tSandTracks.value,deepVersion=deepTexture.version;
 for(let i=0;i<7;i++){d.update(g,null,0);old.update(g,null,0);assertFull();}
 assert.equal(deepTexture.version,deepVersion);
 assert.equal(d.setVertexSpecialization(false),false);
 assert.ok(a.every(t=>t.material===fullMaterial));
 assert.equal(d.setVertexSpecialization(true),true);
 assertFull();
 Object.assign(p,{diveState:'emerging',diveProgress:.2,diveDepth:.3});
 step();assertFull();
 // Main player is now surface; a different live front must still force stock.
 Object.assign(p,{diveState:'surface',diveProgress:0,diveDepth:0});
 Object.assign(other,{x:p.x+25,z:p.z+20,diveState:'emerging',diveProgress:.04,diveDepth:.08});
 step();assertFull();
 assert.deepEqual(shaderFor(a[0]).uniforms.tSandTracks.value.image.data,shaderFor(b[0]).uniforms.tSandTracks.value.image.data);
 a.forEach(t=>known.add(t.material));assert.equal(known.size,3);
 // Shader programs share byte-for-byte original fragment code and all texture
 // uniform references; the cheaper vertex snippets omit only proven zeros.
 const beforeToggle=Array.from(a,t=>t.material),textureBeforeToggle=shaderFor(a[0]).uniforms.tSandTracks.value;
 const versionBeforeToggle=textureBeforeToggle.version;
 assert.equal(d.setVertexSpecialization(false),false);
 assert.ok(a.every(t=>mode(t)===TERRAIN_VERTEX_FULL));
 assert.equal(d.metrics().terrainVertexModes.full,64);
 assert.equal(d.setVertexSpecialization(true),true);
 assert.deepEqual(Array.from(a,t=>t.material),beforeToggle);
 assert.equal(shaderFor(a[0]).uniforms.tSandTracks.value,textureBeforeToggle);
 assert.equal(textureBeforeToggle.version,versionBeforeToggle);
 const full=shaderFor(b[0]);
 for(const material of known){
   const shader=shaderFor({material}),m=mode({material});
   assert.equal(shader.fragmentShader,full.fragmentShader);
   assert.match(shader.vertexShader,/objectNormal=normalize/);
   assert.match(shader.vertexShader,/vDesertP=transformed/);
   if(m===0)assert.doesNotMatch(shader.vertexShader,/traceH\(position|swellH\(position|surfaceH\(position|texture2D/);
   else if(m===1){assert.match(shader.vertexShader,/traceH\(position/);assert.doesNotMatch(shader.vertexShader,/surfaceH\(position|swellH\(position/);}
   else assert.equal(shader.vertexShader,full.vertexShader);
 }
 // Exit pressure support: only uploaded wake/track data remains.
 Object.assign(p,{diveState:'surface',diveProgress:0,diveDepth:0,airborne:true});
 Object.assign(other,{diveState:'surface',diveProgress:0,diveDepth:0,airborne:true});
 step();assert.equal(d.metrics().terrainVertexModes.full,0);assert.equal(d.metrics().terrainVertexModes.pressureFallback,false);assert.ok(d.metrics().terrainVertexModes.traceOnly>0);
 assert.ok(checkSupport(d,{stride:13})>100000);
 assert.deepEqual(shaderFor(a[0]).uniforms.tSandTracks.value.image.data,shaderFor(b[0]).uniforms.tSandTracks.value.image.data);
 const traceMode=Array.from(a,mode),version=shaderFor(a[0]).uniforms.tSandTracks.value.version;
 for(let i=0;i<15;i++){d.update(g,null,0);old.update(g,null,0);}
 assert.deepEqual(Array.from(a,mode),traceMode);assert.equal(shaderFor(a[0]).uniforms.tSandTracks.value.version,version);
 g.elapsed+=60;d.update(g,null,0);old.update(g,null,0);
 assert.equal(d.metrics().terrainVertexModes.static,64);
 assert.ok(shaderFor(a[0]).uniforms.tSandTracks.value.image.data.every(v=>v===0));
 d.reset();old.reset();assert.equal(d.metrics().terrainVertexModes.pressureFallback,false);assert.ok(a.every(t=>t.material===staticMaterial));
 d.dispose();old.dispose();assert.equal(s.children.length,0);assert.equal(oldScene.children.length,0);
});

test('menu warmup runs one supported compile only after assets/ready, even without parallel extension; fails closed',()=>{
 const mats=[{id:1},{id:2},{id:3}],group={},scene={},camera={};let calls=0,enabled=0,attached=0;
 const warm=createTerrainMenuWarmup(mats,()=>enabled++);
 const renderer={extensions:{has:name=>false},info:{programs:[1]},compile(g,c,s){calls++;assert.equal(g,group);assert.equal(c,camera);assert.equal(s,scene);this.info.programs.push(2,3);return new Set(mats);}};
 const args={ready:true,assetsReady:true,disposed:false,renderer,scene,camera,makeGroup:()=>group,attach:g=>{assert.equal(g,group);attached++}};
 assert.equal(warm.prepare({...args,ready:false}),false);assert.equal(warm.prepare({...args,assetsReady:false}),false);assert.equal(warm.prepare({...args,disposed:true}),false);assert.equal(calls,0);
 assert.equal(warm.prepare(args),true);assert.equal(calls,1);assert.equal(attached,1);assert.equal(enabled,1);assert.equal(warm.metrics().status,'ready');assert.equal(warm.metrics().parallel,false);assert.equal(warm.metrics().programsBefore,1);assert.equal(warm.metrics().programsAfter,3);
 assert.equal(warm.prepare(args),false);assert.equal(calls,1);
 const unsupported=createTerrainMenuWarmup(mats,()=>assert.fail('unsupported cannot enable'));
 assert.equal(unsupported.prepare({...args,renderer:{}}),false);assert.equal(unsupported.metrics().status,'unsupported');assert.equal(unsupported.prepare(args),false);assert.equal(calls,1);
 for(const compile of [()=>{throw Error('compile fail')},()=>new Set(mats.slice(0,2))]){
  const fail=createTerrainMenuWarmup(mats,()=>assert.fail('failed cannot enable'));
  assert.equal(fail.prepare({...args,renderer:{compile}}),false);assert.equal(fail.metrics().status,'failed');assert.equal(fail.prepare(args),false);
 }
});

test('production terrain stays exact stock while menu assets/compile unavailable, including start/dive',()=>{
 const scene=new THREE.Scene(),d=createDesertV3({scene,terrainHeight:()=>0,requireMenuWarmup:true});
 const tiles=terrainTiles(d);assert.equal(d.metrics().terrainVertexModes.full,64);const stock=tiles[0].material;assert.ok(tiles.every(x=>x.material===stock));
 let attempts=0;const renderer={compile(){attempts++;return new Set()}};
 assert.equal(d.prepareVertexVariants(renderer,{},null,true),false);assert.equal(d.metrics().terrainVertexWarmup.status,'waiting');assert.equal(attempts,0);
 const player={id:'player',size:2,x:0,z:0,angle:0,alive:true,diveState:'surface',diveProgress:0,diveDepth:0,body:[]};const g={player,worms:[player],status:'playing',elapsed:0,events:[]};
 for(let i=0;i<16;i++){g.elapsed+=.06;player.x+=.65;d.update(g,null,.06);assert.ok(tiles.every(x=>x.material===stock));}
 Object.assign(player,{diveState:'submerged',diveProgress:1,diveDepth:4});g.elapsed+=.06;d.update(g,null,.06);assert.ok(tiles.every(x=>x.material===stock));assert.equal(d.prepareVertexVariants(renderer,{},null,false),false);assert.equal(attempts,0);
 d.dispose();
});
