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

test('SM-038 variable annular morphology retains accepted W1 saddle, topology and per-segment dive',()=>{
 let exactFront=0,changedRear=0,maxDisplacement=0,deep=0,poses=0,mixedDeepRings=0,deepVertices=0;
 for(const growth of [0,80]){
  const game=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});game.status='playing';
  const w=game.player;
  // A controlled consumed-food fixture grows the worm through actual rules.
  if(growth){game.food.push({id:77,x:w.x,z:w.z,value:growth,kind:'spice'});updateGame(game,{},dt);assert.ok(w.size>1.5);}
  const older=createWormV3(w,{own:true,quality:'high',anatomyRevision:false}),newer=createWormV3(w,{own:true,quality:'high'});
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
    const cumulative=new Float32Array(w.body.length);for(let k=1;k<w.body.length;k++)cumulative[k]=cumulative[k-1]+Math.hypot(w.body[k].x-w.body[k-1].x,w.body[k].z-w.body[k-1].z);
    let segment=1;
    const point=new THREE.Vector3();
    for(let ring=0;ring<a.count;ring++){
     const at=len*ring/(a.count-1),s=Math.fround(at/r),beforeNormalOnset=s+len/(a.count-1)/r<4.6;
     while(segment<cumulative.length-1&&cumulative[segment]<at)segment++;
     const f=clamp((at-cumulative[segment-1])/Math.max(.001,cumulative[segment]-cumulative[segment-1]),0,1);
     const da=w.body[segment-1].diveDepth||0,db=w.body[segment].diveDepth||0;
     const depth=ring===0?w.diveDepth:mix(da,db,f),deepRing=depth>=2*r;
     if(!markDeep&&deepRing)mixedDeepRings++;
     const seam=ring*a.stride*3,other=seam+(a.stride-1)*3;
     for(let j=0;j<3;j++){
      assert.equal(q[seam+j],q[other+j],'no geometric UV seam');
      assert.equal(b.g.attributes.normal.array[seam+j],b.g.attributes.normal.array[other+j]);
     }
     for(let j=0;j<a.stride;j++){
      const idx=(ring*a.stride+j)*3,d=Math.hypot(q[idx]-p[idx],q[idx+1]-p[idx+1],q[idx+2]-p[idx+2])/r;
      assert.ok(Number.isFinite(d));maxDisplacement=Math.max(d,maxDisplacement);
      assert.ok(d<.26,'bounded original posterior deformation relative to W1 '+d);
      if(s<=4.4){
       assert.equal(d,0,'unchanged rider mount/crown and front saddle');
       const uvIdx=(ring*a.stride+j)*2;
       assert.equal(a.g.attributes.uv.array[uvIdx],b.g.attributes.uv.array[uvIdx],'protected saddle intrinsic UV exact');
       for(let z=0;z<3;z++)assert.equal(a.g.attributes.color.array[idx+z],b.g.attributes.color.array[idx+z]);
       exactFront++;
      }
      if(s<=4.4&&beforeNormalOnset)for(let z=0;z<3;z++)assert.equal(a.g.attributes.normal.array[idx+z],b.g.attributes.normal.array[idx+z],'contact normal retained');
      if(s>4.4&&d>1e-4)changedRear++;
      point.set(q[idx],q[idx+1],q[idx+2]);assert.ok(b.g.boundingSphere.containsPoint(point));
      if(markDeep||deepRing){deepVertices++;assert.ok(q[idx+1]<terrainHeight(q[idx],q[idx+2]),'deep historical body segment stays below actual terrain even during mixed dive/emerge');}
     }
    }
    poses++;
   }
  } finally{older.dispose();newer.dispose();}
 }
 console.log('SM-038 original anatomical shell geometry evidence',{poses,exactFront,changedRear,maxDisplacement,deep,mixedDeepRings,deepVertices});
 assert.ok(exactFront===81928&&changedRear>50000&&deep>=2&&mixedDeepRings>0&&poses===22,'sampled all life stages and two body sizes');
 assert.ok(maxDisplacement>.06,'candidate includes actual silhouette geometry, not texture alone');
});

test('SM-038 full motion contact surfaces and attire intrusion exactly retain W1',()=>{
 const game=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});game.status='playing';const w=game.player;
 const oldSkin=createWormV3(w,{quality:'high',own:true,anatomyRevision:false}),newSkin=createWormV3(w,{quality:'high',own:true});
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
  console.log('SM-038 same current rider against W1 and R3 shell',totals);
 } finally {oldSkin.dispose();newSkin.dispose();oldRider.dispose();newRider.dispose();}
});


const stats=a=>{const mean=a.reduce((s,v)=>s+v,0)/a.length;return {n:a.length,mean,cv:Math.sqrt(a.reduce((s,v)=>s+(v-mean)**2,0)/a.length)/mean,max:Math.max(...a)};};
function measureAnnuli(view,hero,r){
 const g=view.mesh.geometry,{count,stride}=active(view),sides=stride-1,ds=20/(count-1),P=g.attributes.position.array,UV=g.attributes.uv.array;
 const spacing=[],widths=[],depths=[],crests=[];
 for(const j of [0,Math.round(sides/8),Math.round(sides/4)]){
  const rows=[];
  for(let i=0;i<count;i++){
   const s=i*ds,t=i/(count-1),tail=1-.92*t**5.6,breadth=hero?1+.75*clamp((s-.6)/1.65,0,1):1.02,p=(i*stride+j)*3,q=(i*stride+j+sides/2)*3;
   rows.push({s,phase:UV[(i*stride+j)*2]*6,r:Math.hypot(P[p+1]-P[q+1],(P[p+2]-P[q+2])/breadth)/(2*r*tail)});
   if(i)assert.ok(rows.at(-1).phase>rows.at(-2).phase,'intrinsic longitudinal UV remains monotonic');
  }
  function crossing(target){for(let i=1;i<rows.length;i++){const a=rows[i-1],b=rows[i];if(a.phase<=target&&b.phase>=target)return a.s+(b.s-a.s)*(target-a.phase)/(b.phase-a.phase);}return NaN;}
  for(let k=0;k<40;k++){
   const a=crossing(k),b=crossing(k+1),lo=crossing(k+.23),hi=crossing(k+.61);
   if(a<6.3||b>15.5||!Number.isFinite(a+b+lo+hi))continue;
   const radius=rows.filter(v=>v.s>=a&&v.s<=b).map(v=>v.r),crest=Math.max(...radius);
   spacing.push(b-a);widths.push((hi-lo)/(b-a));depths.push(crest-Math.min(...radius));crests.push(crest);
  }
 }
 return {spacing:stats(spacing),widths:stats(widths),depths:stats(depths),crests:stats(crests)};
}
test('SM-038 sculpted actual vertex profile varies annular spacing, lip widths and fold load without inflating the crest or topology',()=>{
 const state=createGame({seed:14261226}),r=1.4,body=Array.from({length:41},(_,i)=>({x:-r*.5*i,z:0,diveDepth:0}));
 for(const hero of [true,false]){
  const source=hero?state.player:state.worms.find(x=>x.ai),w={...source,size:r,x:0,z:0,angle:0,body,jumpHeight:0,diveDepth:0};
  const a=createWormV3(w,{quality:'high',own:hero,anatomyRevision:false}),b=createWormV3(w,{quality:'high',own:hero});
  try{
   a.update(w,()=>0,1/60);b.update(w,()=>0,1/60);
   const old=measureAnnuli(a,hero,r),candidate=measureAnnuli(b,hero,r);
   assert.equal(a.mesh.geometry.drawRange.count,b.mesh.geometry.drawRange.count);assert.deepEqual(a.mesh.geometry.index.array,b.mesh.geometry.index.array);
   assert.ok(candidate.spacing.cv>old.spacing.cv*(hero?1.15:1.65),'nonuniform native silhouette spacing');
   assert.ok(candidate.widths.cv>old.widths.cv*3,'variable ridge-to-valley widths');
   assert.ok(candidate.depths.mean<old.depths.mean*.94,'less uniform hard tire-like relief');
   assert.ok(candidate.crests.max<=old.crests.max+.005,'no expanded crest silhouette');
   assert.ok(candidate.crests.mean>=old.crests.mean-.022,'no overall thinning of the giant outline');
   console.log('SM-038 geometry-derived annular morphology',{hero,old,candidate});
   if(!hero){
    // Exercise a real LOD transition without changing the prior draw rules.
    a.update(w,()=>0,1/60,100);b.update(w,()=>0,1/60,100);
    assert.equal(a.mesh.geometry.drawRange.count,b.mesh.geometry.drawRange.count);
    assert.deepEqual(a.mesh.geometry.attributes.position.updateRanges,b.mesh.geometry.attributes.position.updateRanges);
   }
  }finally{a.dispose();b.dispose();}
 }
 // Low quality keeps its exact accepted geometry, not a hidden budget change.
 const w=state.player,a=createWormV3(w,{quality:'low',own:true,anatomyRevision:false}),b=createWormV3(w,{quality:'low',own:true});
 try{a.update(w,terrainHeight,1/60);b.update(w,terrainHeight,1/60);
 for(const k of ['position','normal','color','uv'])assert.deepEqual(a.mesh.geometry.attributes[k].array,b.mesh.geometry.attributes[k].array);
 }finally{a.dispose();b.dispose();}
});
