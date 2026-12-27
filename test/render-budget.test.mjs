import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cinematicPixelRatio,createCinematicBudget,cinematicQualityLabel,isAdaptiveHigh} from '../src/render-budget.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';

test('cinematic raster budget caps high-DPI work and leaves low-DPI small views alone',()=>{
  const ratio=cinematicPixelRatio(1920,1080,2,1,false,true);
  assert.ok(1920*1080*ratio**2<=2250000.00001);
  assert.equal(cinematicPixelRatio(800,600,1),1);
  assert.equal(cinematicPixelRatio(800,600,3,1,true),1.5);
  assert.ok(Math.abs((cinematicPixelRatio(1920,1080,2,.55,false,true)/ratio)**2-.3025)<1e-12);
});

test('cinematic budget survives an isolated hitch, reduces only under sustained load and recovers slowly',()=>{
  const b=createCinematicBudget({enabled:true});let now=0;
  const feed=(ms,n)=>{for(let i=0;i<n;i++){now+=ms;b.sample(ms,now);}};
  feed(16,12);feed(2000,1);feed(16,15);assert.equal(b.scale(),1);
  feed(500,6);assert.equal(b.scale(),.7);
  feed(500,6);assert.equal(b.scale(),.42);
  feed(500,50);assert.equal(b.scale(),.42);
  feed(16,60);assert.equal(b.scale(),.42);
  feed(16,400);assert.equal(b.scale(),.55);
  b.clearSamples();feed(500,3);assert.equal(b.scale(),.55);
  b.reset();assert.equal(b.scale(),1);
});

test('adaptive HIGH is exact URL opt-in; default retains V7.2 DPR and locked scale',()=>{
  for(const query of ['', '?quality=high', '?adaptiveHigh=0', '?adaptiveHigh=true'])assert.equal(isAdaptiveHigh(new URLSearchParams(query)),false);
  assert.equal(isAdaptiveHigh(new URLSearchParams('?quality=high&adaptiveHigh=1')),true);
  const b=createCinematicBudget();let now=0;
  for(let i=0;i<120;i++){now+=600;assert.equal(b.sample(600,now),false);}
  assert.equal(b.scale(),1);
  assert.equal(cinematicPixelRatio(3840,2160,3,.42,false,false),1.85);
  assert.equal(cinematicPixelRatio(1080,1920,3,.42,true,false),1.5);
  assert.equal(cinematicQualityLabel(false,.42),'电影3D·原画');
  assert.equal(cinematicQualityLabel(true,.42),'自适应·42%');
});

test('production worm geometry keeps near and hero detail; distant mesh reduces triangles and uploads only active rings',()=>{
  const state=createGame({seed:14261226});state.status='playing';
  for(let i=0;i<60;i++)updateGame(state,{},1/60);
  const enemy=state.worms.find(w=>w.ai),hero=state.player;
  assert.ok(enemy);
  const v=createWormV3(enemy,{quality:'high'}),h=createWormV3(hero,{quality:'high',own:true});
  try {
    const material=v.mesh.material;
    v.update(enemy,terrainHeight,1/60,0);
    const near=v.metrics().triangles;
    const g=v.mesh.geometry, nearSides=v.metrics().sides;
    const verifyRanges=()=>{
      const n=g.drawRange.count;let maxIndex=0;for(let i=0;i<n;i++)maxIndex=Math.max(maxIndex,g.index.array[i]);
      for(const a of Object.values(g.attributes)){
        assert.deepEqual(a.updateRanges,[{start:0,count:(maxIndex+1)*a.itemSize}]);
        assert.ok(a.updateRanges[0].count<=a.array.length);
      }
    };
    verifyRanges();
    // A large head distance alone does not justify lowering detail for a close tail.
    v.update(enemy,terrainHeight,1/60,31);
    assert.equal(v.metrics().triangles,near);
    v.update(enemy,terrainHeight,1/60,1000);
    assert.ok(v.metrics().triangles<near*.75);
    verifyRanges();
    assert.equal(v.metrics().sides,nearSides);
    assert.equal(v.mesh.material,material);
    assert.ok(material.map&&material.normalMap&&material.roughnessMap);
    assert.equal(v.mesh.castShadow,true);
    // The lower-detail geometry does not flip around the 30-unit boundary;
    // restore high detail only after the conservative bound falls to 24.
    const length=enemy.body.slice(1).reduce((sum,p,i)=>sum+Math.hypot(p.x-enemy.body[i].x,p.z-enemy.body[i].z),0);
    const bound=length+Math.max(.36,enemy.size||1);
    const far=v.metrics().triangles;
    v.update(enemy,terrainHeight,1/60,bound+29);assert.equal(v.metrics().triangles,far);
    v.update(enemy,terrainHeight,1/60,bound+25);assert.equal(v.metrics().triangles,far);
    v.update(enemy,terrainHeight,1/60,bound+23);assert.equal(v.metrics().triangles,near);
    v.update(enemy,terrainHeight,1/60,bound+29);assert.equal(v.metrics().triangles,near);
    v.update(enemy,terrainHeight,1/60,bound+31);assert.equal(v.metrics().triangles,far);
    v.update(enemy,terrainHeight,1/60,0);assert.equal(v.metrics().triangles,near);verifyRanges();
    h.update(hero,terrainHeight,1/60,0);const heroTriangles=h.metrics().triangles;
    h.update(hero,terrainHeight,1/60,1000);assert.equal(h.metrics().triangles,heroTriangles);
  } finally {v.dispose();h.dispose();}
});
