import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const fixture=JSON.parse(readFileSync(new URL('./worm-profile-reference.json',import.meta.url),'utf8'));
const close=(actual,expected,msg)=>assert.ok(Math.abs(actual-expected)<=5e-5,`${msg}: ${actual} != ${expected}`);

test('legacy diagnostic geometry profile remains V7.3-equivalent through drift/dive/emerge (SM-010 regression retained)',()=>{
 const game=createGame({seed:fixture.seed});game.status='playing';const ids=fixture.poses[0].map(w=>w.id);
 const views=ids.map(id=>createWormV3(game.worms.find(w=>w.id===id),{quality:'high',own:id===game.player.id,sculptedDetail:false}));
 try{
  for(let p=0;p<fixture.controls.length;p++){
   for(let j=0;j<fixture.stepsPerPose;j++)updateGame(game,fixture.controls[p],1/60);
   for(let i=0;i<views.length;i++){
    const v=views[i],w=game.worms.find(w=>w.id===ids[i]),e=fixture.poses[p][i];v.update(w,terrainHeight,.25,0);
    const g=v.mesh.geometry;assert.equal(g.drawRange.count,e.drawCount);
    g.boundingSphere.center.toArray().forEach((x,j)=>close(x,e.center[j],'center'));close(g.boundingSphere.radius,e.radius,'radius');
    for(const {index,...attrs} of e.vertices){for(const [name,expected] of Object.entries(attrs)){const a=g.attributes[name];expected.forEach((val,j)=>close(a.array[index*a.itemSize+j],val,name));}}
   }
  }
 }finally{views.forEach(v=>v.dispose());}
});
