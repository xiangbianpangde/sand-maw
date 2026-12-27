import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,wormSurfaceAt} from '../src/rider-v3.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
const meshes=r=>{const m=[];r.group.traverse(o=>{if(o.isMesh)m.push(o);});return m;};
const pose={time:.45,bank:-.78,drifting:true,boosting:true};
test('SM-017 pelvic brace, continuous elbow flex, and anchored cloth waves preserve indexed material batches and deterministic geometry',()=>{
 const old=createRiderV3({motionRefined:false}),r=createRiderV3(),expanded=createRiderV3({indexedGeometry:false});
 try{
  assert.equal(r.getRiderMetrics().meshes,old.getRiderMetrics().meshes);
  assert.equal(r.getRiderMetrics().triangles,72848);
  const m=meshes(r),legacy=meshes(expanded);
  assert.equal(m.length,24);assert.ok(m.every(o=>o.geometry.index&&o.castShadow&&o.receiveShadow));
  const pivot=r.group.getObjectByName('Pelvic balance hinge');assert.ok(pivot);
  const panel=r.group.getObjectByName('Free coat tail 1').children.find(o=>o.isMesh).geometry;
  const grip=r.group.getObjectByName('Skin anchored riding hook 1');
  const rest=panel.attributes.position.array.slice(),restGrip=grip.position.clone();
  r.update(pose);expanded.update(pose);
  assert.ok(pivot.rotation.z<-.25,'upper body braces forward under load');
  assert.ok(Math.abs(pivot.rotation.y)>.06,'upper body twists toward steering');
  assert.ok(grip.position.distanceTo(restGrip)>.015,'continuous sleeve flex moves attached hand and tool grip');
  const pos=panel.attributes.position.array.slice();let max=0;
  for(let k=0;k<panel.attributes.position.count;k++){
    const i=k*3,t=panel.attributes.uv.getY(k),d=Math.hypot(pos[i]-rest[i],pos[i+1]-rest[i+1],pos[i+2]-rest[i+2]);
    if(t===0)assert.equal(d,0,'shoulder seam never detaches');max=Math.max(max,d);
    assert.ok(panel.boundingBox.containsPoint(new THREE.Vector3(pos[i],pos[i+1],pos[i+2])));
  }
  assert.ok(max>.07&&max<.23,'hem moves with bounded fabric deformation');
  const normals=panel.attributes.normal.array.slice(),gripPos=grip.position.toArray();
  r.update({time:1.27,bank:.78,drifting:true});assert.notDeepEqual(panel.attributes.position.array,pos);
  r.update(pose);assert.deepEqual(panel.attributes.position.array,pos);assert.deepEqual(panel.attributes.normal.array,normals);assert.deepEqual(grip.position.toArray(),gripPos);
  // Same corner order and attributes in the indexed GPU path and diagnostic
  // expanded path, even while the sleeves and cloth are flexed.
  for(let j=0;j<m.length;j++){
    const g=m[j].geometry,ex=legacy[j].geometry,ix=g.index.array;assert.equal(ix.length,ex.attributes.position.count);
    for(const key of ['position','normal']){
      const pa=g.attributes[key].array,pb=ex.attributes[key].array;
      for(let k=0;k<ix.length;k++)for(let c=0;c<3;c++)assert.equal(pa[ix[k]*3+c],pb[k*3+c],key);
    }
  }
 }finally{old.dispose();r.dispose();expanded.dispose();}
});
test('SM-017 8-second dynamic ride preserves old hook/sole contacts and reduces sampled cloth intrusion and elbow flare',()=>{
 const state=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});state.status='playing';
 const a=createRiderV3({motionRefined:false}),b=createRiderV3(),skin=createWormV3(state.player,{quality:'high',own:true});
 const am=new THREE.Group(),bm=new THREE.Group();am.add(a.group);bm.add(b.group);
 const stats=()=>({hooks:0,feet:0,frames:0,cloth:0,clothBelow:0,bootBelow:0,elbowSpan:0});
 const old=stats(),next=stats();let bank=0;
 function sample(r,s,baseline){
  const m=r.getRiderMetrics();s.hooks+=m.hookContacts.filter(x=>x.anchored).length;s.feet+=m.footContacts.filter(x=>x.anchored).length;s.frames++;
  for(const c of [...m.hookContacts,...m.footContacts])if(c.anchored)assert.ok(c.error<1e-5);
  for(const side of [-1,1]){
   const arm=r.group.getObjectByName('Articulated hook arm '+side);
   const x=r.group.worldToLocal(arm.localToWorld(new THREE.Vector3(.118,-.157,side*(baseline?.277:.197))));
   s.elbowSpan+=Math.abs(x.z);
   const tail=r.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
   for(const i of [0,12,24,25*14,25*14+12,25*14+24,25*28,25*28+12,25*28+24]){
    const p=tail.localToWorld(new THREE.Vector3().fromBufferAttribute(tail.geometry.attributes.position,i)),surf=wormSurfaceAt(skin.mesh.geometry,p.x,p.z);
    if(surf===null)continue;s.cloth++;if(p.y-surf<-.02)s.clothBelow++;
   }
   const boot=r.group.getObjectByName('Boot articulation '+side);
   for(const [x,z] of [[-.2,.025],[-.1,0],[0,-.025]]){
    const p=boot.localToWorld(new THREE.Vector3(x+.12,0,z)),surf=wormSurfaceAt(skin.mesh.geometry,p.x,p.z);
    if(surf!==null&&p.y-surf<-.06)s.bootBelow++;
   }
  }
 }
 try{
  for(let frame=0;frame<480;frame++){
   const t=frame/60,input=frame<90?{}:frame<180?{steer:1,drift:true}:frame<240?{dive:true}:frame<300?{}:frame<360?{steer:-1,drift:true}:frame<440?{boost:true}:{};
   updateGame(state,input,1/60);if(frame%3!==0)continue;
   const w=state.player,body=w.body,r=w.size||1,dTarget=Math.max(1.25,r*1.6);let i=1,d=0,f=1;
   for(;i<body.length-1;i++){const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);if(d+seg>=dTarget){f=clamp((dTarget-d)/Math.max(.001,seg),0,1);break;}d+=seg;}
   const aa=body[Math.max(0,i-1)],bb=body[Math.min(i,body.length-1)],x=mix(aa.x,bb.x,f),z=mix(aa.z,bb.z,f),depth=mix(aa.diveDepth||0,bb.diveDepth||0,f),ground=terrainHeight(x,z);
   const lift=Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(bank)/.65)),y=ground+r*1.01+lift-depth+Math.max(0,w.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,body.length-1),1.55);
   bank=mix(bank,clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78),.28);
   for(const mount of [am,bm]){mount.position.set(x,y,z);mount.rotation.set(0,-Math.atan2(aa.z-bb.z,aa.x-bb.x),0,'YXZ');mount.rotateX(bank);}
   skin.update(w,terrainHeight,1/60);
   for(const rr of [a,b])rr.update({time:t,bank,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving});
   if(y+1.85<=ground)continue;
   a.anchorToWorm(skin.mesh);b.anchorToWorm(skin.mesh);sample(a,old,true);sample(b,next,false);
  }
  assert.ok(next.frames>130);assert.equal(next.frames,old.frames);assert.equal(next.hooks,old.hooks);assert.equal(next.feet,old.feet);
  assert.ok(next.hooks/2/next.frames>.99&&next.feet/2/next.frames>.98);
  assert.equal(next.cloth,old.cloth);assert.ok(next.clothBelow<old.clothBelow*.75,'sampled cloth protrusion below shell should decrease, not increase');
  assert.equal(next.bootBelow,old.bootBelow,'preserve baseline boot geometry clearance');
  assert.ok(next.elbowSpan<old.elbowSpan*.9,'less lateral elbow flare');
  console.log('SM-017 sampled rider motion regression',{old,next});
 }finally{a.dispose();b.dispose();skin.dispose();}
});
