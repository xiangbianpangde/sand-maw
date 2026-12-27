import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import * as THREE from 'three';
import {createOuterErgGeometry,createOuterErgMaterial,outerErgHeight,ERG_ROWS,ERG_SEGMENTS} from '../src/outer-erg.js';
import {terrainHeight} from '../src/terrain.js';

test('one deterministic shared-normal erg relief with bounded geometry and no duplicate faces',()=>{
  const a=createOuterErgGeometry(),b=createOuterErgGeometry();
  const pos=a.attributes.position,norm=a.attributes.normal,shade=a.attributes.ergVisual;
  assert.equal(pos.count,5040);assert.equal(a.index.count/3,9792);assert.equal(a.groups.length,0);
  assert.equal(ERG_ROWS*ERG_SEGMENTS,pos.count);
  assert.deepEqual(pos.array,b.attributes.position.array);
  assert.deepEqual(norm.array,b.attributes.normal.array);assert.deepEqual(shade.array,b.attributes.ergVisual.array);
  assert.deepEqual(a.index.array,b.index.array);
  assert.ok(pos.array.every(Number.isFinite));assert.ok(a.index.array.every(i=>i<pos.count));
  assert.ok(shade.array.every(v=>v>=0&&v<=1));
  let minLight=1,maxLight=0,minNormal=1,maxH=-Infinity;
  for(let i=0;i<pos.count;i++){
    const v=new THREE.Vector3().fromBufferAttribute(norm,i);
    assert.ok(Math.abs(v.length()-1)<1e-6);assert.ok(v.y>0);
    minNormal=Math.min(minNormal,v.y);minLight=Math.min(minLight,shade.getX(i));maxLight=Math.max(maxLight,shade.getX(i));maxH=Math.max(maxH,pos.getY(i));
  }
  assert.ok(minNormal>.5);assert.ok(maxH<45);assert.ok(maxLight-minLight>.65);
  const A=new THREE.Vector3(),B=new THREE.Vector3(),C=new THREE.Vector3();
  for(let i=0;i<a.index.count;i+=3){
    A.fromBufferAttribute(pos,a.index.array[i]);B.fromBufferAttribute(pos,a.index.array[i+1]);C.fromBufferAttribute(pos,a.index.array[i+2]);
    assert.ok(B.sub(A).cross(C.sub(A)).y>0); // real upward facing indexed relief, no inward-facing wall
  }
  a.dispose();b.dispose();
});

test('the continuous relief starts at the square edge and rolls down to zero at the far edge',()=>{
  for(const world of [100,192,330]){
    const g=createOuterErgGeometry(world),p=g.attributes.position,n=ERG_SEGMENTS;
    const half=(world+230)/2;
    for(let i=0;i<n;i++){
      const x=p.getX(i),z=p.getZ(i),edge=Math.max(Math.abs(x),Math.abs(z));
      assert.ok(edge>=half-8.01&&edge<=half);
      // Exact original distant height function at the buried inner overlap.
      const original=terrainHeight(x,z)+Math.min(1,Math.max(0,Math.hypot(x,z)-world*.78)/58)*
        (2.5*Math.sin(x*.034+Math.sin(z*.021)*2.8)+1.7*Math.cos(z*.041-x*.019));
      assert.ok(Math.abs(p.getY(i)-(original-1.5))<2e-5);
      assert.ok(Math.abs(p.getY((ERG_ROWS-1)*n+i))<1e-5);
    }
    g.dispose();
  }
});

test('tracked prior measured camera geometry has nonuniform restrained skyline (CPU proxy, not rendered pixels)',()=>{
  const elev=[];
  for(let i=-45;i<=45;i+=3){
    const a=i*Math.PI/180;let max=-Infinity;
    for(let r=100;r<650;r++){
      const x=47.4+r*Math.cos(a),z=r*Math.sin(a);
      if(Math.max(Math.abs(x),Math.abs(z))<211)continue;
      max=Math.max(max,Math.atan2(outerErgHeight(x,z)-.45,r)*180/Math.PI);
    }
    elev.push(max);
  }
  assert.ok(Math.max(...elev)<9);
  assert.ok(Math.max(...elev)-Math.min(...elev)>2);
  assert.ok(elev.filter(e=>e>4).length>20);
});

test('one depth-written low-cost material, quality switch ownership isolated from original sky, terrain and camera',()=>{
  const m=createOuterErgMaterial();
  assert.equal(m.side,THREE.FrontSide);assert.equal(m.depthWrite,true);assert.equal(m.depthTest,true);
  assert.equal(m.isShaderMaterial,true);assert.deepEqual(Object.keys(m.uniforms),['uSun']);
  assert.ok(m.vertexShader.includes('projectionMatrix*viewMatrix*vec4(position,1.)'));
  assert.ok(m.vertexShader.includes('dist/(dist+280.)'));
  // Depth transform is monotonic; float32 separation across plausible
  // distance occlusion scales retains the underlying actual near-camera depth.
  const d=r=>Math.fround(.99994+.000057*r/(r+280));
  assert.ok(d(100)<d(200)&&d(200)<d(350)&&d(350)<d(600)&&d(600)<1);
  m.dispose();
  const s=readFileSync(new URL('../src/visual.js',import.meta.url),'utf8');
  for(const code of ['terrainVertexSpecialization=true,outerErgBackdrop=true','if(quality!==\'high\'||!outerErgBackdrop)return','createOuterErgGeometry(size),createOuterErgMaterial()','outerErg.renderOrder=-1','sky.renderOrder=-2','sky.renderOrder=0','outerErg.geometry.dispose();outerErg.material.dispose();','clearOuterErg();reset();','new THREE.PerspectiveCamera(66,1,.12,450)','new THREE.SphereGeometry(250,24,12)','scene.fog.density=film?.0082:.0085;'])assert.ok(s.includes(code),code);
});
