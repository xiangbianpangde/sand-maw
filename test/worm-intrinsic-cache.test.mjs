import test from 'node:test';
import assert from 'node:assert/strict';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
function compare(a,b){
 const x=a.mesh.geometry,y=b.mesh.geometry;
 assert.deepEqual(x.drawRange,y.drawRange);
 assert.deepEqual(x.boundingSphere,y.boundingSphere);
 for(const k of Object.keys(x.attributes)){
  const aa=x.attributes[k],bb=y.attributes[k];
  assert.equal(Buffer.compare(Buffer.from(aa.array.buffer),Buffer.from(bb.array.buffer)),0,k);
  assert.deepEqual(aa.updateRanges,bb.updateRanges); assert.equal(aa.version,bb.version);
 }
 assert.deepEqual(a.metrics(),b.metrics());assert.equal(a.group.visible,b.group.visible);
}
test('intrinsic cache retains every geometry bit, bounds, visibility and uploads through simulation and invalidation',()=>{
 const g=createGame({seed:123,aiCount:4,foodCount:80});g.status='playing';
 const worms=g.worms.slice(0,3),pairs=worms.map(w=>[createWormV3(w,{quality:'high',own:!w.ai}),createWormV3(w,{quality:'high',own:!w.ai,intrinsicCache:true})]);
 try{
  for(let i=0;i<100;i++){
   updateGame(g,{x:Math.cos(i/35),z:Math.sin(i/35),boost:i%45<12,jump:i===40,dive:i<22||i>65},1/60);
   for(let j=0;j<worms.length;j++){
    const w=g.worms[j]; if(i===20&&j===0)w.size*=1.07;if(i===35&&j===1){w.body[2].x+=3;w.body[3].z-=2;}
    if(i===65&&j===2)w.alive=false;if(i===66&&j===2)w.alive=true;
    const dist=j===1&&i>40&&i<70?200:0;
    for(const v of pairs[j])v.update(w,terrainHeight,1/60,dist);compare(...pairs[j]);
   }
  }
 }finally{pairs.flat().forEach(v=>v.dispose());}
});
