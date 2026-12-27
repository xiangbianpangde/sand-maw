import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createGame,updateGame} from '../src/gameplay.js';
import {terrainHeight} from '../src/terrain.js';
import {createWormV3} from '../src/worm-v3.js';
import {createRiderV3,wormSurfaceAt} from '../src/rider-v3.js';

const dt=1/60, clamp=(x,a,b)=>Math.max(a,Math.min(b,x)), mix=(a,b,t)=>a+(b-a)*t;
const route=[{},{steer:1,drift:true},{steer:-1,drift:true},{dive:true},{dive:true},{dive:true},{dive:true},{},{},{boost:true},{jump:true}];
const active=(view)=>({
 g:view.mesh.geometry,
 count:view.mesh.geometry.drawRange.count/(view.metrics().sides*6)+1,
 stride:view.metrics().sides+1
});
function lengthOf(body){let length=0;for(let i=1;i<body.length;i++)length=Math.fround(length+Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z));return length;}

test('SM-027 original W1 diagnostic retains front saddle geometry, legacy topology and fully buried outline',()=>{
 let exactFront=0,changedRear=0,maxDisplacement=0,deep=0,poses=0;
 for(const growth of [0,80]){
  const game=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});game.status='playing';
  const w=game.player;
  // A controlled consumed-food fixture grows the worm through actual rules.
  if(growth){game.food.push({id:77,x:w.x,z:w.z,value:growth,kind:'spice'});updateGame(game,{},dt);assert.ok(w.size>1.5);}
  const older=createWormV3(w,{own:true,quality:'high',sculptedDetail:false}),newer=createWormV3(w,{own:true,quality:'high',anatomyRevision:false});
  try {
   for(const input of route){
    for(let i=0;i<60;i++)updateGame(game,input,dt);
    older.update(w,terrainHeight,dt);newer.update(w,terrainHeight,dt);
    const a=active(older),b=active(newer),r=Math.max(.36,w.size||1),len=lengthOf(w.body),p=a.g.attributes.position.array,q=b.g.attributes.position.array;
    assert.equal(a.count,b.count);assert.equal(a.stride,b.stride);assert.equal(a.g.drawRange.count,b.g.drawRange.count);
    assert.deepEqual(a.g.index.array,b.g.index.array);
    for(const k of ['position','normal','color','uv'])assert.deepEqual(a.g.attributes[k].updateRanges,b.g.attributes[k].updateRanges);
    const markDeep=w.diveState==='submerged'&&w.body.every(v=>v.diveDepth>=2*r);
    if(markDeep)deep++;
    const point=new THREE.Vector3();
    for(let ring=0;ring<a.count;ring++){
     const s=Math.fround(len*ring/(a.count-1)/r),beforeNormalOnset=s+len/(a.count-1)/r<4.4;
     const seam=ring*a.stride*3,other=seam+(a.stride-1)*3;
     for(let j=0;j<3;j++){
      assert.equal(q[seam+j],q[other+j],'no geometric UV seam');
      assert.equal(b.g.attributes.normal.array[seam+j],b.g.attributes.normal.array[other+j]);
     }
     for(let j=0;j<a.stride;j++){
      const idx=(ring*a.stride+j)*3,d=Math.hypot(q[idx]-p[idx],q[idx+1]-p[idx+1],q[idx+2]-p[idx+2])/r;
      assert.ok(Number.isFinite(d));maxDisplacement=Math.max(d,maxDisplacement);
      assert.ok(d<.19,'posterior relief remains a bounded, connected muscular shell');
      if(s<=4.4){
       assert.equal(d,0,'unchanged rider mount/crown and front saddle');
       const uvIdx=(ring*a.stride+j)*2;
       assert.ok(Math.abs(a.g.attributes.uv.array[uvIdx]-2*b.g.attributes.uv.array[uvIdx])<1e-6,'six-annulus intrinsic tile preserves front phase');
       exactFront++;
      }
      if(beforeNormalOnset)for(let z=0;z<3;z++)assert.equal(a.g.attributes.normal.array[idx+z],b.g.attributes.normal.array[idx+z],'contact normal retained');
      if(s>4.4&&d>1e-4)changedRear++;
      point.set(q[idx],q[idx+1],q[idx+2]);assert.ok(b.g.boundingSphere.containsPoint(point));
      if(markDeep)assert.ok(q[idx+1]<terrainHeight(q[idx],q[idx+2]),'fully buried worm stays below actual terrain everywhere');
     }
    }
    poses++;
   }
  } finally{older.dispose();newer.dispose();}
 }
 console.log('SM-027 original anatomical shell geometry evidence',{poses,exactFront,changedRear,maxDisplacement,deep});
 assert.ok(exactFront>30000&&changedRear>50000&&deep>=2&&poses===22,'sampled all life stages and two body sizes');
 assert.ok(maxDisplacement>.06,'candidate includes actual silhouette geometry, not texture alone');
});

test('SM-027 intrinsic mineral variation gives same-sized enemies different deterministic skin without changing their mesh budget',()=>{
 const game=createGame({seed:14261226}),a=game.worms.find(x=>x.ai),b={...a,id:'second-sandworm-same-shape'};
 const x=createWormV3(a,{quality:'high'}),y=createWormV3(b,{quality:'high'});
 try{
  x.update(a,terrainHeight,dt);y.update(b,terrainHeight,dt);
  const ga=active(x),gb=active(y),n=ga.count*ga.stride*3;
  assert.equal(ga.g.drawRange.count,gb.g.drawRange.count);
  assert.deepEqual(ga.g.attributes.position.array.slice(0,n),gb.g.attributes.position.array.slice(0,n));
  assert.equal(x.mesh.material.map,y.mesh.material.map,'still one shared atlas');
  for(const p of ['map','roughnessMap','normalMap']){
   assert.equal(x.mesh.material[p].image.width,1024);assert.equal(x.mesh.material[p].image.height,512);
   assert.equal(x.mesh.material[p],y.mesh.material[p]);
  }
  const before=ga.g.attributes.color.array.slice(0,n),other=gb.g.attributes.color.array.slice(0,n);
  let avg=0;for(let i=0;i<n;i++)avg+=Math.abs(before[i]-other[i])/n;
  assert.ok(avg>.005,'different identities show distinct stable mineral pigment');
  x.update(a,terrainHeight,dt);assert.deepEqual(before,ga.g.attributes.color.array.slice(0,n));
 }finally{x.dispose();y.dispose();}
});

test('SM-027 same real articulated rider retains previous hook and boot contacts with new posterior sculpture through motion',()=>{
 const game=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});game.status='playing';const w=game.player;
 const oldSkin=createWormV3(w,{quality:'high',own:true,sculptedDetail:false}),newSkin=createWormV3(w,{quality:'high',own:true});
 const oldRider=createRiderV3(),newRider=createRiderV3(),oldMount=new THREE.Group(),newMount=new THREE.Group();
 oldMount.add(oldRider.group);newMount.add(newRider.group);
 const totals={samples:0,hooks:[0,0],boots:[0,0],maxSurfaceDelta:0,clothIntrusion:[0,0],bootIntrusion:[0,0]};let bank=0;
 function sample(rider,skin,k){
  const m=rider.getRiderMetrics(),hooks=m.hookContacts,boots=m.footContacts;
  totals.hooks[k]+=hooks.filter(x=>x.anchored).length;
  totals.boots[k]+=boots.filter(x=>x.anchored).length;
  for(const c of [...hooks,...boots])if(c.anchored)assert.ok(c.error<1e-5);
  for(const side of [-1,1]){
   const tail=rider.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
   for(const i of [0,12,24,25*14,25*14+12,25*14+24,25*28,25*28+12,25*28+24]){
    const p=tail.localToWorld(new THREE.Vector3().fromBufferAttribute(tail.geometry.attributes.position,i)),surf=wormSurfaceAt(skin.mesh.geometry,p.x,p.z);
    if(surf!==null&&p.y-surf<-.02)totals.clothIntrusion[k]++;
   }
   const boot=rider.group.getObjectByName('Boot articulation '+side);
   for(const [x,z] of [[-.2,.025],[-.1,0],[0,-.025]]){
    const p=boot.localToWorld(new THREE.Vector3(x+.12,0,z)),surf=wormSurfaceAt(skin.mesh.geometry,p.x,p.z);
    if(surf!==null&&p.y-surf<-.06)totals.bootIntrusion[k]++;
   }
  }
  return [...hooks,...boots];
 }
 try{
  for(let frame=0;frame<480;frame++){
   const t=frame/60,input=frame<90?{}:frame<180?{steer:1,drift:true}:frame<240?{dive:true}:frame<300?{}:frame<360?{steer:-1,drift:true}:frame<440?{boost:true}:{};
   updateGame(game,input,dt);if(frame%3!==0)continue;
   const body=w.body,r=w.size||1,dTarget=Math.max(1.25,r*1.6);let i=1,d=0,f=1;
   for(;i<body.length-1;i++){const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);if(d+seg>=dTarget){f=clamp((dTarget-d)/Math.max(.001,seg),0,1);break;}d+=seg;}
   const aa=body[Math.max(0,i-1)],bb=body[Math.min(i,body.length-1)],x=mix(aa.x,bb.x,f),z=mix(aa.z,bb.z,f),depth=mix(aa.diveDepth||0,bb.diveDepth||0,f),ground=terrainHeight(x,z);
   const lift=Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(bank)/.65));
   const y=ground+r*1.01+lift-depth+Math.max(0,w.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,body.length-1),1.55);
   bank=mix(bank,clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78),.28);
   if(y+1.85<=ground)continue;
   for(const mount of [oldMount,newMount]){mount.position.set(x,y,z);mount.rotation.set(0,-Math.atan2(aa.z-bb.z,aa.x-bb.x),0,'YXZ');mount.rotateX(bank);}
   oldSkin.update(w,terrainHeight,dt);newSkin.update(w,terrainHeight,dt);
   for(const rr of [oldRider,newRider])rr.update({time:t,bank,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving});
   oldRider.anchorToWorm(oldSkin.mesh);newRider.anchorToWorm(newSkin.mesh);
   const a=sample(oldRider,oldSkin,0),b=sample(newRider,newSkin,1);
   for(let j=0;j<a.length;j++)if(a[j].anchored&&b[j].anchored)totals.maxSurfaceDelta=Math.max(totals.maxSurfaceDelta,Math.abs(a[j].surface-b[j].surface));
   totals.samples++;
  }
  assert.ok(totals.samples>130);
  assert.equal(totals.hooks[1],totals.hooks[0]);assert.equal(totals.boots[1],totals.boots[0]);
  assert.ok(totals.maxSurfaceDelta<1e-6,'the actual sampled anchor surfaces remain identical');
  assert.deepEqual(totals.clothIntrusion,[totals.clothIntrusion[0],totals.clothIntrusion[0]]);
  assert.deepEqual(totals.bootIntrusion,[totals.bootIntrusion[0],totals.bootIntrusion[0]]);
  console.log('SM-027 same current rider against legacy and sculpted shell',totals);
 } finally {oldSkin.dispose();newSkin.dispose();oldRider.dispose();newRider.dispose();}
});
