import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createMawInnerThroatGeometry,MAW_THROAT_SEGMENTS} from '../src/worm-maw-throat.js';
import {createMawCollarGeometry} from '../src/worm-mouth.js';
const v=(a,i)=>new THREE.Vector3().fromBufferAttribute(a,i);

test('SM086 matte folded cup retains the old 24-sided aperture seal and is entirely inside the head',()=>{
 const g=createMawInnerThroatGeometry(),old=new THREE.CircleGeometry(.657,24);old.rotateY(Math.PI/2);
 try{
  const N=MAW_THROAT_SEGMENTS,p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color,op=old.attributes.position;
  assert.equal(N,24);assert.equal(p.count,73);assert.equal(g.index.count/3,120);assert.equal((g.index.count-old.index.count)/3,96);
  let minArea=Infinity,minFacing=Infinity,maxEdgeError=0;
  for(let i=0;i<N;i++){
   const a=v(p,i),b=v(op,i+1);
   maxEdgeError=Math.max(maxEdgeError,a.distanceTo(b));
   assert.ok(a.distanceTo(b)<1e-6,'exact old rim perimeter');
   assert.equal(a.x,0);
   const middle=v(p,i+N),inner=v(p,i+N*2);
   assert.ok(middle.x<-.087&&inner.x<middle.x-.055,'true recessed depth');
   assert.ok(Math.hypot(middle.y,middle.z)<.51&&Math.hypot(inner.y,inner.z)<.255);
  }
  assert.ok(p.getX(3*N)<-.38);
  const edges=new Map();
  for(let k=0;k<g.index.count;k+=3){
   const ids=[g.index.getX(k),g.index.getX(k+1),g.index.getX(k+2)];
   const a=v(p,ids[0]),b=v(p,ids[1]),d=v(p,ids[2]);
   const cross=b.sub(a).cross(d.sub(a));minArea=Math.min(minArea,cross.length()*.5);
   const facing=cross.normalize().x;minFacing=Math.min(minFacing,facing);
   assert.ok(facing>.20,'all true triangle normals face the aperture, no fold-over');
   for(let i=0;i<3;i++){
    const x=ids[i],y=ids[(i+1)%3],key=Math.min(x,y)+','+Math.max(x,y);
    edges.set(key,(edges.get(key)||0)+1);
   }
  }
  let boundary=0;
  for(const [k,count] of edges){
   assert.ok(count===1||count===2,'manifold surface');
   if(count===1){boundary++;const [a,b]=k.split(',').map(Number);assert.ok(a<N&&b<N&&(b-a===1||b-a===N-1),'only old perimeter is a boundary');}
  }
  assert.equal(boundary,N);
  let minFold=Infinity,maxFold=0,minX=Infinity;
  for(let j=N;j<2*N;j++){minFold=Math.min(minFold,c.getX(j));maxFold=Math.max(maxFold,c.getX(j));minX=Math.min(minX,p.getX(j));}
  assert.ok(maxFold/minFold>2,'subtle but legible crest-to-valley local albedo');
  assert.ok(c.getX(3*N)<minFold*.5,'deep dark core, not a bright disk');
  for(let i=0;i<p.count;i++){assert.ok(p.getX(i)<=0&&Math.abs(v(n,i).length()-1)<1e-5);}
  console.log('SM086 original folded cup budget',{vertices:p.count,triangles:120,extraTrisPerMouth:96,minArea,minFacing,maxEdgeError,foldRedRatio:maxFold/minFold,middleDepth:minX,coreDepth:p.getX(3*N)});
 }finally{g.dispose();old.dispose();}
});

test('SM086 real cup rays are sealed at both attack apertures, with unchanged tooth/cuff overlap',()=>{
 const g=createMawInnerThroatGeometry(),old=new THREE.CircleGeometry(.657,24),cuff=createMawCollarGeometry(),cone=new THREE.ConeGeometry(.086,.31,4),mat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(g,mat),disc=new THREE.Mesh(old,mat),ray=new THREE.Raycaster();
 try{
  old.rotateY(Math.PI/2);
  let compared=0,minSeal=Infinity,minCrownGap=Infinity,crownChecks=0,foldDepthDiff=0;
  for(const scale of [1,1.15]){
   mesh.scale.set(1,scale,scale);disc.scale.set(1,scale,scale);mesh.updateMatrixWorld(true);disc.updateMatrixWorld(true);
   // Forward rays across the entire old disc and slightly outside it:
   // candidate should replace exact angular silhouette with no unsealed holes.
   for(let ix=-44;ix<=44;ix++)for(let iz=-44;iz<=44;iz++){
    const y=ix/44*.68*scale,z=iz/44*.68*scale;
    ray.set(new THREE.Vector3(1,y,z),new THREE.Vector3(-1,0,0));
    const a=ray.intersectObject(disc,false),b=ray.intersectObject(mesh,false);
    assert.equal(Boolean(a.length),Boolean(b.length),'old seal coverage at '+[scale,y,z]);
    if(b.length){compared++;assert.ok(b[0].point.x<=1e-7,'no point forward of former disc');foldDepthDiff=Math.max(foldDepthDiff,-b[0].point.x);}
   }
   // Existing rim endpoint is entirely supported by old/new identical
   // outer ring. This is a real shared pair at x=.73 in head coordinates.
   const cp=cuff.attributes.position,rows=9;
   for(let j=0;j<24;j++){
    const rr=v(cp,j*rows+8);
    minSeal=Math.min(minSeal,(.657-Math.hypot(rr.y,rr.z))*scale);
    assert.ok(Math.abs(rr.x+.77-.73)<1e-6);
   }
   // Existing actual cone crown inside the aperture must be in front of
   // the old disk and new cup. This checks all true triangles and attack
   // scales without changing original cone geometry or transform.
   const P=cone.attributes.position,I=cone.index,Y=new THREE.Vector3(0,1,0);
   for(let j=0;j<12;j++){
    const a=j/12*Math.PI*2,c=Math.cos(a),s=Math.sin(a),q=new THREE.Quaternion().setFromUnitVectors(Y,new THREE.Vector3(.4,-c,-s).normalize());
    for(let k=0;k<I.count;k+=3){
     const a=v(P,I.getX(k)),b=v(P,I.getX(k+1)),d=v(P,I.getX(k+2));
     for(let u=0;u<=10;u++)for(let t=0;t<=10-u;t++){
      const p=a.clone().multiplyScalar(1-(u+t)/10).addScaledVector(b,u/10).addScaledVector(d,t/10).applyQuaternion(q).add(new THREE.Vector3(.86,c*.66,s*.66));
      p.x-=.73;p.y*=scale;p.z*=scale;
      if(Math.hypot(p.y,p.z)>.637*scale)continue;
      ray.set(new THREE.Vector3(1,p.y,p.z),new THREE.Vector3(-1,0,0));
      const hit=ray.intersectObject(mesh,false);
      assert.ok(hit.length,'cup covers aperture behind existing crown');
      const gap=p.x-hit[0].point.x;crownChecks++;minCrownGap=Math.min(minCrownGap,gap);
      assert.ok(gap>.02,'no new crown/cup overlap or z-fighting');
     }
    }
   }
  }
  assert.ok(compared>10000&&minSeal>.019&&crownChecks>1000&&foldDepthDiff>.37);
  console.log('SM086 actual cup rays and old tooth samples',{compared,minSeal,crownChecks,minCrownGap,maxActualDepth:foldDepthDiff});
 }finally{g.dispose();old.dispose();cuff.dispose();cone.dispose();mat.dispose();}
});
