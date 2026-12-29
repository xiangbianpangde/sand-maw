import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {aerialOpacity,aerialOpticalDepth,aerialPerspectiveGLSL} from '../src/air-perspective.js';
import {createOuterErgMaterial} from '../src/outer-erg.js';

test('dust optical depth preserves greater distant relief above the ground aerosol',()=>{
  assert.equal(aerialOpacity(6,6,0),0);
  for(const distance of [72,120,200,300,450,650]){
    const valley=aerialOpacity(8,0,distance),crest=aerialOpacity(8,28,distance);
    assert.ok(valley>crest && crest>0 && valley<1);
    assert.equal(aerialOpticalDepth(0,8,distance),aerialOpticalDepth(8,0,distance));
  }
  const mid=aerialOpacity(8,0,200);
  assert.ok(mid>.46&&mid<.73,'mid relief neither flat fog nor disconnected hard ridge');
  assert.ok(aerialOpacity(8,0,650)>.90,'far valley approaches sky');
  assert.ok(aerialOpacity(8,28,200)<mid-.1,'crest visibly less obscured');
});

test('both terrain paths use same ray extinction without new samples, draws or near fog changes',()=>{
  const outer=createOuterErgMaterial();
  assert.deepEqual(Object.keys(outer.uniforms),['uSun']);
  assert.ok(outer.fragmentShader.includes(aerialPerspectiveGLSL));
  assert.ok(outer.fragmentShader.includes('aerialTerrain(sand,vWorld,cameraPosition,dist,'));
  assert.ok(!aerialPerspectiveGLSL.includes('texture'));
  assert.ok(aerialPerspectiveGLSL.includes('if(dist<=72.)return aerialStock(surface,depth,oldDensity,oldAir);'));
  assert.ok(aerialPerspectiveGLSL.includes('smoothstep(72.,150.,dist)'));
  assert.ok(aerialPerspectiveGLSL.includes('if(dist>=150.)return distant;'));
  assert.ok(aerialPerspectiveGLSL.includes('if(elev>0.)'));
  const desert=readFileSync(new URL('../src/desert-v3.js',import.meta.url),'utf8');
  assert.ok(desert.includes("+aerialPerspectiveGLSL"));
  assert.ok(desert.includes('aerialTerrain(gl_FragColor.rgb,vDesertP,cameraPosition,'));
  assert.ok(desert.includes("aerial-path-v1-branch|groove-relief-r3|vertex-mode-'+mode"));
  outer.dispose();
});
