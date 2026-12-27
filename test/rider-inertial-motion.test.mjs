import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,createRiderInertiaDriver,riderSpringStep,solveInertialRiderElbow,wormSurfaceAt} from '../src/rider-v3.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z),clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
const meshes=r=>{const a=[];r.group.traverse(o=>{if(o.isMesh)a.push(o);});return a;};
function shape(t){
 let speed=t<.3?20:t<1.02?20+14*(t-.3)/.72:t<1.72?34-14*(t-1.02)/.70:20;
 let bank=t<.85?0:t<1.3?-.78*(t-.85)/.45:t<1.8?-.78:t<2.3?-.78+1.56*(t-1.8)/.5:t<2.8?.78*(1-(t-2.3)/.5):0;
 const turn=t>=.85&&t<1.65?-1:t>=1.8&&t<2.55?1:0;
 const airborne=t>=2.9&&t<3.72,jumpProgress=airborne?(t-2.9)/.82:0;
 return {time:t,speed,bank,turnIntent:turn,boosting:t>=.30&&t<1.02,airborne,jumping:airborne,jumpProgress,jumpHeight:Math.sin(Math.PI*jumpProgress)*2.95,verticalSpeed:0,diving:t>=4.3,mountDepth:t>=4.3?clamp((t-4.3)/.3,0,1):0};
}
test('SM059 bounded analytic spring and real input response exhibit continuous forward brace, braking recoil, mirrored turnover and landing impact',()=>{
 const a=riderSpringStep(.02,.11,-.18,.12,10.5,.7,-.268,.125),b=riderSpringStep(.02,.11,-.18,.06,10.5,.7,-.268,.125),c=riderSpringStep(...b,-.18,.06,10.5,.7,-.268,.125);
 assert.ok(Math.abs(a[0]-c[0])<1e-12&&Math.abs(a[1]-c[1])<1e-12);
 const f=rate=>{const d=createRiderInertiaDriver(),samples=[];for(let i=0;i<=Math.round(rate*4.8);i++)samples.push(d.update(shape(i/rate)));return samples;};
 const a60=f(60),a30=f(30);let maxCadence=0;for(let i=0;i<a30.length;i++){const a=a60[i*2],b=a30[i];maxCadence=Math.max(maxCadence,Math.abs(a.pitch-b.pitch),Math.abs(a.roll-b.roll),Math.abs(a.yaw-b.yaw));}
 const interval=(t0,t1)=>a60.slice(Math.round(t0*60),Math.round(t1*60)+1);
 const loaded=Math.min(...interval(.45,1.1).map(p=>p.pitch)),recoil=Math.max(...interval(1.3,1.85).map(p=>p.pitch));
 const left=Math.max(...interval(1.1,1.8).map(p=>p.roll)),right=Math.min(...interval(2.1,2.7).map(p=>p.roll));
 const impact=Math.max(...interval(3.72,4.1).map(p=>p.impact)),compression=Math.max(...interval(3.72,4.1).map(p=>p.down));
 assert.ok(loaded<-.18&&recoil-loaded>.15,'actual acceleration then release creates a large coherent recoil');
 assert.ok(left>.11&&right<-.10&&left-right>.23,'counterbalance reverses through the hard turn');
 assert.ok(impact>.8&&compression>.018,'landing pulse and compression');
 assert.ok(maxCadence<.075,'bounded nearly cadence-independent analytic response for identical continuous signals');
 assert.equal(a60.at(-1).dry,0);for(const k of ['pitch','roll','yaw','forward','down','elbowPole'])assert.ok(Math.abs(a60.at(-1)[k])===0);
 const E=V(.118,-.157,.197),W=V(.458,-.032,.468),S=V(.075,-.022,-.012),p=solveInertialRiderElbow(S,E,W,.15);
 assert.ok(p);assert.ok(Math.abs(p.distanceTo(S)-E.length())<1e-10);assert.ok(Math.abs(p.distanceTo(W)-W.distanceTo(E))<1e-10);assert.equal(solveInertialRiderElbow(V(-2,0,0),E,W,.1),null);
 console.log('SM059 driver response',{loaded,recoil,left,right,impact,compression,maxCadence});
});
test('SM059 actual geometry returns repeatable pinned upper-arm motion, no added mesh and exact wrist/leg matrices',()=>{
 const a=createRiderV3({reactiveInertia:false}),b=createRiderV3();
 try{
  const A=meshes(a),B=meshes(b);assert.equal(A.length,24);assert.equal(B.length,24);assert.equal(a.getRiderMetrics().triangles,72848);assert.equal(b.getRiderMetrics().triangles,72848);
  assert.deepEqual(a.getRiderMetrics().min,b.getRiderMetrics().min);assert.deepEqual(a.getRiderMetrics().max,b.getRiderMetrics().max);
  const reports=[];let forwardMax=0,deltaMax=0,asymMax=0;
  for(let i=0;i<=Math.round(4.8*30);i++){
   const pose=shape(i/30);a.update(pose);b.update(pose);a.group.updateMatrixWorld(true);b.group.updateMatrixWorld(true);
   const m=b.getInertiaMetrics(),ha=a.group.getObjectByName('body & boots cloth').localToWorld(V(.073,1.214,-.008)),hb=b.group.getObjectByName('body & boots cloth').localToWorld(V(.073,1.214,-.008));
   forwardMax=Math.max(forwardMax,hb.x-ha.x);deltaMax=Math.max(deltaMax,hb.distanceTo(ha));asymMax=Math.max(asymMax,Math.abs(m.elbow[0]-m.elbow[1]));
   if(i%6!==0&&i!==144)continue;
   for(const side of [-1,1]){
    for(const n of ['Skin anchored riding hook ','Boot articulation ','Anchored leg '])assert.deepEqual(b.group.getObjectByName(n+side).matrixWorld.elements,a.group.getObjectByName(n+side).matrixWorld.elements);
    const old=a.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' leather')),now=b.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' leather'));
    assert.deepEqual(now.geometry.attributes.position.array.slice(33*25*3),old.geometry.attributes.position.array.slice(33*25*3),'wrist/glove precise geometry');
    const f=a.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh),g=b.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
    assert.deepEqual(g.geometry.attributes.position.array.slice(0,25*3),f.geometry.attributes.position.array.slice(0,25*3),'actual attached seam exact');
    let max=0;const ap=f.geometry.attributes.position.array,bp=g.geometry.attributes.position.array;for(let j=0;j<ap.length;j+=3)max=Math.max(max,Math.hypot(ap[j]-bp[j],ap[j+1]-bp[j+1],ap[j+2]-bp[j+2]));assert.ok(max<.12,'bounded free hem inertia');
   }
   for(const q of B){const g=q.geometry;for(let j=0;j<g.attributes.position.count;j++){const p=V().fromBufferAttribute(g.attributes.position,j),n=V().fromBufferAttribute(g.attributes.normal,j);assert.ok(g.boundingBox.containsPoint(p)&&Number.isFinite(n.lengthSq())&&n.lengthSq()>.5&&n.lengthSq()<1.5);}}
   const snap=B.map(o=>[o.geometry.attributes.position.array.slice(),o.geometry.attributes.normal.array.slice()]);b.update({...pose});b.group.updateMatrixWorld(true);
   for(let j=0;j<B.length;j++){assert.deepEqual(B[j].geometry.attributes.position.array,snap[j][0]);assert.deepEqual(B[j].geometry.attributes.normal.array,snap[j][1]);}
   reports.push({t:pose.time,pitch:m.pitch,roll:m.roll,down:m.down,weight:m.weight,headDelta:hb.distanceTo(ha)});
  }
  assert.ok(forwardMax>.09&&deltaMax>.14&&asymMax>.035,'larger genuine whole-body and asymmetric upper-arm silhouette');
  assert.equal(b.getInertiaMetrics().active,false);console.log('SM059 actual poses',{forwardMax,deltaMax,asymMax,reports});
 }finally{a.dispose();b.dispose();}
});
function mountAt(w,oldBank){
 const b=w.body,r=w.size||1,dTarget=Math.max(1.25,r*1.6);let i=1,d=0,f=1;
 for(;i<b.length-1;i++){const seg=Math.hypot(b[i].x-b[i-1].x,b[i].z-b[i-1].z);if(d+seg>=dTarget){f=clamp((dTarget-d)/Math.max(.001,seg),0,1);break;}d+=seg;}
 const a=b[Math.max(0,i-1)],c=b[Math.min(i,b.length-1)],x=mix(a.x,c.x,f),z=mix(a.z,c.z,f),depth=mix(a.diveDepth||0,c.diveDepth||0,f),ground=terrainHeight(x,z);
 const lift=Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(oldBank)/.65)),y=ground+r*1.01+lift-depth+Math.max(0,w.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,b.length-1),1.55);
 const bank=mix(oldBank,clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78),.28);
 return {x,y,z,ground,depth,bank,yaw:-Math.atan2(a.z-c.z,a.x-c.x)};
}
test('SM059 actual 660-tick acceleration, brake, turn reversal, jump/land and dive preserve every hook/grip/foot and no extra sampled shell penetration',()=>{
 const state=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});state.status='playing';
 const a=createRiderV3({reactiveInertia:false}),b=createRiderV3(),skin=createWormV3(state.player,{own:true,quality:'high',own:true});
 const am=new THREE.Group(),bm=new THREE.Group();am.add(a.group);bm.add(b.group);
 const stats={frames:0,hidden:0,hooks:0,feet:0,firstFrames:0,firstHidden:0,firstHooks:0,firstFeet:0,jumpSamples:0,landingMax:0,brakePitchMax:-Infinity,boostPitchMin:0,rollMin:0,rollMax:0,poseHeadMax:0,changed:0,coat:{},arm:{},body:{}};
 for(const k of ['coat','arm','body'])stats[k]={paired:0,belowA:0,belowB:0,newOnly:0,minA:Infinity,minB:Infinity,worst:null,newDetails:[]};
 let bank=0;
 function sample(kind,old,now,indices,frame){
  const s=stats[kind];for(const j of indices){
   const pa=old.localToWorld(V().fromBufferAttribute(old.geometry.attributes.position,j)),pb=now.localToWorld(V().fromBufferAttribute(now.geometry.attributes.position,j));
   const x=wormSurfaceAt(skin.mesh.geometry,pa.x,pa.z),y=wormSurfaceAt(skin.mesh.geometry,pb.x,pb.z);if(x===null||y===null)continue;
   const ga=pa.y-x,gb=pb.y-y;s.paired++;s.minA=Math.min(s.minA,ga);if(gb<s.minB){s.minB=gb;s.worst={frame,mesh:now.name,j,ga,gb};}
   if(ga<-.02)s.belowA++;if(gb<-.02)s.belowB++;if(ga>=-.02&&gb<-.02){s.newOnly++;if(s.newDetails.length<12)s.newDetails.push({frame,mesh:now.name,j,ga,gb});}
  }
 }
 try{
  for(let frame=0;frame<660;frame++){
   const time=frame/60,input=frame<90?{}:frame<180?{steer:1,drift:true}:frame<240?{dive:true}:frame<300?{}:frame<360?{steer:-1,drift:true}:frame<440?{boost:true}:frame===480?{jump:true}:frame>=540&&frame<600?{steer:-1,drift:true}:frame>=600?{steer:1,drift:true}:{};
   updateGame(state,input,1/60);if(frame%3!==0)continue;
   const w=state.player,m=mountAt(w,bank);bank=m.bank;for(const x of [am,bm]){x.position.set(m.x,m.y,m.z);x.rotation.set(0,m.yaw,0,'YXZ');x.rotateX(bank);}
   skin.update(w,terrainHeight,1/60);
   const turn=clamp(Math.atan2(Math.sin(w.angle-(w.prevAngle??w.angle)),Math.cos(w.angle-(w.prevAngle??w.angle)))*60/2.65,-1,1);
   const opts={time,bank,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving,speed:w.speed,turnIntent:turn,jumping:w.jumpTime>0,jumpProgress:w.jumpProgress||0,jumpHeight:w.jumpHeight||0,verticalSpeed:w.verticalSpeed||0,mountDepth:m.depth};
   for(const r of [a,b])r.update(opts);
   if(m.y+1.85<=m.ground){stats.hidden++;if(frame<480)stats.firstHidden++;assert.equal(b.getInertiaMetrics().active,false);continue;}
   a.anchorToWorm(skin.mesh);b.anchorToWorm(skin.mesh);const ma=a.getRiderMetrics(),mb=b.getRiderMetrics();
   assert.deepEqual(ma.hookContacts,mb.hookContacts);assert.deepEqual(ma.footContacts,mb.footContacts);
   const hooks=mb.hookContacts.filter(c=>c.anchored).length,feet=mb.footContacts.filter(c=>c.anchored).length;stats.frames++;stats.hooks+=hooks;stats.feet+=feet;
   if(frame<480){stats.firstFrames++;stats.firstHooks+=hooks;stats.firstFeet+=feet;}if(w.jumpTime>0)stats.jumpSamples++;
   const p=b.getInertiaMetrics();if(p.active)stats.changed++;stats.landingMax=Math.max(stats.landingMax,p.impact||0);stats.rollMin=Math.min(stats.rollMin,p.roll);stats.rollMax=Math.max(stats.rollMax,p.roll);
   if(frame>=360&&frame<440)stats.boostPitchMin=Math.min(stats.boostPitchMin,p.pitch);if(frame>=440&&frame<480)stats.brakePitchMax=Math.max(stats.brakePitchMax,p.pitch);
   const ha=a.group.getObjectByName('body & boots cloth').localToWorld(V(.073,1.214,-.008)),hb=b.group.getObjectByName('body & boots cloth').localToWorld(V(.073,1.214,-.008));stats.poseHeadMax=Math.max(stats.poseHeadMax,ha.distanceTo(hb));
   for(const side of [-1,1]){
    for(const name of ['Skin anchored riding hook ','Boot articulation ','Anchored leg '])assert.deepEqual(a.group.getObjectByName(name+side).matrixWorld.elements,b.group.getObjectByName(name+side).matrixWorld.elements);
    const old=a.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh),now=b.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
    assert.deepEqual(now.geometry.attributes.position.array.slice(0,25*3),old.geometry.attributes.position.array.slice(0,25*3));
    sample('coat',old,now,[0,12,24,25*14,25*14+12,25*14+24,25*28,25*28+12,25*28+24],frame);
    if(frame%24===0){
     const ar=a.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' cloth')),br=b.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' cloth'));
     sample('arm',ar,br,Array.from({length:Math.ceil(ar.geometry.attributes.position.count/45)},(_,i)=>i*45),frame);
    }
   }
   if(frame%24===0)for(const name of ['body & boots cloth','body & boots leather','body & boots metal']){
    const x=a.group.getObjectByName(name),y=b.group.getObjectByName(name),n=x.geometry.attributes.position.count;
    sample('body',x,y,Array.from({length:54},(_,i)=>Math.floor(i*n/54)),frame);
   }
  }
  assert.equal(stats.firstFrames,143);assert.equal(stats.firstHooks,286);assert.equal(stats.firstFeet,284);assert.equal(stats.firstHidden,17);
  console.log('SM059 actual route',JSON.stringify(stats));
  assert.ok(stats.jumpSamples>5&&stats.landingMax>.5&&stats.changed>120&&stats.boostPitchMin<-.13&&stats.brakePitchMax-stats.boostPitchMin>.10&&stats.rollMax-stats.rollMin>.20&&stats.poseHeadMax>.14);
  for(const k of ['coat','arm','body']){const q=stats[k];assert.ok(q.paired>400);assert.ok(q.belowB<=q.belowA&&q.newOnly===0,k+' no new sampled shell intrusion');}
 }finally{a.dispose();b.dispose();skin.dispose();}
});
