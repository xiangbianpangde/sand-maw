import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createGrooveLifetime,GROOVE_HOLD,GROOVE_END} from '../src/groove-lifetime.js';
import {createDesertV3} from '../src/desert-v3.js';

const pixel=(a,i)=>Array.from(a.bytes.subarray(i*4,i*4+4));
test('absolute game-time hold, half fade, exact retirement, tiny values never get stuck',()=>{
 const a=createGrooveLifetime(64),i=47;
 a.setTime(10);a.stampTrench(i,0.52);a.stampWake(i,1);
 const original=pixel(a,i);
 a.setTime(10+GROOVE_HOLD);a.retire();assert.deepEqual(pixel(a,i),original);
 a.setTime(10+GROOVE_HOLD+7);a.retire();assert.deepEqual(pixel(a,i),original.map(x=>Math.round(x*.5)));
 // Repeat same timestamp: neither time nor visible profile changes.
 const prior=a.metrics();a.setTime(51);assert.equal(a.retire(),false);assert.deepEqual(a.metrics(),prior);
 a.setTime(10+GROOVE_END);a.retire();assert.deepEqual(pixel(a,i),[0,0,0,0]);
 assert.equal(a.field[i],Infinity);assert.equal(a.metrics().activeTiles,0);
 a.setTime(59);a.stampTrench(i,1.17);assert.ok(pixel(a,i)[0]>0);assert.equal(pixel(a,i)[1],0);
});
test('crossings preserve stronger groove, weaker aged crossing never revives old profile',()=>{
 const a=createGrooveLifetime(16),i=1;
 a.stampTrench(i,0);a.stampWake(i,220);
 a.setTime(20);a.stampTrench(i,.9);a.stampWake(i,100);
 assert.deepEqual(pixel(a,i),[0,255,0,220]);
 a.setTime(34);a.retire();assert.deepEqual(pixel(a,i),[0,255,0,220]);
 a.setTime(41);a.retire();assert.deepEqual(pixel(a,i),[0,128,0,110]);
 // Newly deposited strong visible cut replaces old *faded* profile, not old strength.
 a.stampTrench(i,.61);const now=pixel(a,i);assert.ok(now[1]>128&&now[1]<255);assert.equal(now[3],110);
 a.stampWake(i,140);assert.deepEqual(pixel(a,i),[...now.slice(0,3),140]);
 a.setTime(48);a.retire();assert.equal(pixel(a,i)[1],now[1]);assert.equal(pixel(a,i)[3],140);
 a.setTime(89);a.retire();assert.deepEqual(pixel(a,i),[0,0,0,0]);
});
test('equivalent re-stamp refreshes only its own channel; nearby stronger center wins',()=>{
 const a=createGrooveLifetime(32),i=80;
 a.setTime(2);a.stampTrench(i,.56);a.stampWake(i,200);
 const rgb=pixel(a,i).slice(0,3);
 a.setTime(30);a.stampTrench(i,.56);
 a.setTime(50);a.retire();assert.deepEqual(pixel(a,i),[...rgb,0]);
 a.stampWake(i,170);a.setTime(60);a.stampTrench(i,0);assert.equal(pixel(a,i)[1],255);
 a.setTime(94);a.retire();assert.deepEqual(pixel(a,i),[0,255,0,49]);a.setTime(98);a.retire();assert.equal(pixel(a,i)[3],0);
 a.setTime(108);a.retire();assert.deepEqual(pixel(a,i),[0,0,0,0]);
});
test('sparse aging only touches active due tile and reset/backwards seek removes all data',()=>{
 const a=createGrooveLifetime(768),i=15*768+15;
 a.setTime(1);a.stampTrench(i,0);a.stampWake(i,130);
 for(let t=1;t<=34;t+=.25){a.setTime(t);a.retire();}
 assert.equal(a.metrics().ageTexels,0);
 a.setTime(35);a.retire();assert.equal(a.metrics().ageTexels,1);
 a.setTime(36);a.retire();assert.equal(a.metrics().ageTexels,2);
 a.setTime(200);a.retire();assert.equal(a.metrics().ageTexels,3);
 assert.equal(a.metrics().activeTiles,0);assert.ok(a.bytes.every(x=>x===0));
 a.stampTrench(i,0);a.stampWake(i,150);assert.ok(a.setTime(0));assert.ok(a.bytes.every(x=>x===0));assert.equal(a.metrics().activeTiles,0);
});
function atlasOf(desert){
 const tile=desert.group.children.find(v=>v.name.startsWith('v3-physical-dune-tile'));
 const shader={uniforms:{},vertexShader:'#include <common>\n#include <beginnormal_vertex>\n#include <begin_vertex>',fragmentShader:'#include <common>\n#include <map_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n#include <lights_fragment_end>'};
 tile.material.onBeforeCompile(shader);
 return shader.uniforms.tSandTracks.value;
}
test('real stamping keeps surface RGB, submerged A and reset separate; seek and pause use elapsed only',()=>{
 const scene=new THREE.Scene(),desert=createDesertV3({scene,terrainHeight:()=>0,worldSize:192});
 const p={id:'player',size:1.4,x:0,z:0,angle:0,alive:true,diveState:'surface',diveProgress:0,diveDepth:0,body:[]};
 const g={player:p,worms:[p],status:'playing',elapsed:1,events:[]};
 const step=(t,x)=>{p.x=x;g.elapsed=t;desert.update(g,null,.06);};
 step(1,0);step(1.06,1);step(1.12,2);
 const track=atlasOf(desert),data=track.image.data;
 const rgb=()=>data.reduce((n,x,i)=>n+(i%4!==3?x:0),0);
 const wake=()=>data.reduce((n,x,i)=>n+(i%4===3?x:0),0);
 const cut=rgb();assert.ok(cut>0);assert.equal(wake(),0);
 p.diveState='submerged';p.diveProgress=1;p.diveDepth=4;
 step(2,3);step(2.06,4);assert.equal(rgb(),cut);assert.ok(wake()>0);
 const original=data.slice();
 for(let i=0;i<60;i++)desert.update(g,null,0);
 assert.deepEqual(data,original);
 // No legitimate deposition while airborne; jump elapsed and skip wall time.
 p.airborne=true;g.elapsed=40;desert.update(g,null,0);
 assert.ok(rgb()>0&&rgb()<cut);assert.ok(wake()>0);
 g.elapsed=51;desert.update(g,null,0);assert.equal(rgb(),0);assert.equal(wake(),0);
 assert.equal(desert.metrics().grooveLifetime.activeTiles,0);
 desert.reset();assert.equal(desert.metrics().grooveLifetime.trackUploads,0);assert.equal(desert.metrics().grooveLifetime.ageTiles,0);
 desert.dispose();
});
test('bounded sweeps rotate fairly and a large seek reconciles all remaining due tiles',()=>{
 const a=createGrooveLifetime(64),ids=[0,16,32,48,16*64,16*64+16];
 a.setTime(1);for(const i of ids)a.stampTrench(i,0);
 a.setTime(42);
 for(let n=0;n<ids.length;n++){a.retire(1);assert.ok(a.metrics().maxTilesPerSweep<=1);}
 assert.ok(ids.every(i=>pixel(a,i)[1]===128));assert.ok(a.metrics().deferredSweeps>=5);
 a.setTime(49);a.retire();
 assert.ok(ids.every(i=>pixel(a,i).every(v=>v===0)));assert.equal(a.metrics().activeTiles,0);
});
test('idle visual aging is batched without per-render upload or wall-time decay',()=>{
 const scene=new THREE.Scene(),desert=createDesertV3({scene,terrainHeight:()=>0});
 const p={id:'player',size:1.2,x:0,z:0,angle:0,alive:true,diveState:'surface',diveProgress:0,diveDepth:0,body:[]};
 const g={player:p,worms:[p],status:'playing',elapsed:0,events:[]};
 for(let i=1;i<=3;i++){g.elapsed=i*.06;p.x=i*.65;desert.update(g,null,.06);}
 const track=atlasOf(desert);assert.ok(track.image.data.some(v=>v>0));
 const ver=track.version;p.airborne=true;
 for(let i=1;i<=34*60;i++){g.elapsed=.18+i/60;desert.update(g,null,1/60);}
 // Almost all of hold interval must leave the texture untouched.
 assert.ok(track.version-ver<=1);
 const aged=track.version;for(let i=1;i<=15*60;i++){g.elapsed=34.18+i/60;desert.update(g,null,1/60);}
 assert.ok(track.version-aged<=61);assert.ok(track.image.data.every(v=>v===0));
 assert.equal(desert.metrics().grooveLifetime.activeTiles,0);
 desert.dispose();
});
