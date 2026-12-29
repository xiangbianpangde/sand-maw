import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createTerrainBoxCull} from '../src/terrain-box-cull.js';

function setup(){
  const scene=new THREE.Scene(),group=new THREE.Group();scene.add(group);
  const mat=new THREE.MeshBasicMaterial();
  const make=(x,y,z)=>{
    const g=new THREE.BoxGeometry(1,1,1);g.translate(x,y,z);g.computeBoundingBox();g.computeBoundingSphere();
    const m=new THREE.Mesh(g,mat);group.add(m);return m;
  };
  const tiles=[make(0,0,-10),make(30,0,-10),make(-30,0,-10),make(30,0,-10)];
  tiles[3].visible=false;
  const camera=new THREE.PerspectiveCamera(60,1,.1,100);
  camera.updateMatrixWorld(true);
  const run=createTerrainBoxCull(tiles,group,[mat]);
  return {scene,group,mat,tiles,camera,run};
}

test('terrain box cull restores visibility on each draw and renderer exception',()=>{
 const {tiles,camera,run}=setup();
 assert.deepEqual(run(camera,()=>tiles.map(x=>x.visible)),[true,false,false,false]);
 assert.deepEqual(tiles.map(x=>x.visible),[true,true,true,false]);
 camera.lookAt(30,0,-10);
 assert.deepEqual(run(camera,()=>tiles.map(x=>x.visible)),[false,true,false,false]);
 assert.deepEqual(tiles.map(x=>x.visible),[true,true,true,false]);
 assert.throws(()=>run(camera,()=>{throw Error('render failed');}),/render failed/);
 assert.deepEqual(tiles.map(x=>x.visible),[true,true,true,false]);
});

test('terrain box cull leaves uncertain geometry, shadow and transform cases to renderer',()=>{
 const {tiles,camera,run,group}=setup();
 tiles[1].castShadow=true;
 tiles[2].geometry.attributes.position.needsUpdate=true;
 assert.deepEqual(run(camera,()=>tiles.map(x=>x.visible)),[true,true,true,false]);
 group.position.x=5;
 assert.deepEqual(run(camera,()=>tiles.map(x=>x.visible)),[true,true,true,false]);
 group.position.x=0;
 camera.projectionMatrix.elements[0]=NaN;
 assert.deepEqual(run(camera,()=>tiles.map(x=>x.visible)),[true,true,true,false]);
});

test('terrain box cull expanded bound preserves edge tiles and camera transitions',()=>{
 const {tiles,camera,group,mat}=setup();
 const geo=new THREE.BoxGeometry(.02,.02,.02).translate(Math.tan(Math.PI/6)*10+.05,0,-10);
 geo.computeBoundingBox();
 const edge=new THREE.Mesh(geo,mat);group.add(edge);
 const run=createTerrainBoxCull([edge],group,[mat]);
 assert.equal(run(camera,()=>edge.visible),true);
 camera.aspect=.2;camera.updateProjectionMatrix();
 assert.equal(run(camera,()=>edge.visible),false);
 assert.equal(edge.visible,true);
 camera.aspect=1;camera.updateProjectionMatrix();
 assert.equal(run(camera,()=>edge.visible),true);
});
