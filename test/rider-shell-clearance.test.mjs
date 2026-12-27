import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,kneeReliefEnvelope,advanceKneeRelief,wormSurfaceAt} from '../src/rider-v3.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z),clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
function mountAt(w,bank,mount){
 const body=w.body,r=w.size||1,target=Math.max(1.25,r*1.6);let i=1,d=0,f=1;
 for(;i<body.length-1;i++){const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);if(d+seg>=target){f=clamp((target-d)/Math.max(.001,seg),0,1);break;}d+=seg;}
 const a=body[Math.max(0,i-1)],b=body[Math.min(i,body.length-1)],x=mix(a.x,b.x,f),z=mix(a.z,b.z,f),depth=mix(a.diveDepth||0,b.diveDepth||0,f),ground=terrainHeight(x,z);
 const lift=Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(bank)/.65)),y=ground+r*1.01+lift-depth+Math.max(0,w.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,body.length-1),1.55);
 bank=mix(bank,clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78),.28);
 mount.position.set(x,y,z);mount.rotation.set(0,-Math.atan2(a.z-b.z,a.x-b.x),0,'YXZ');mount.rotateX(bank);
 return {bank,x,y,z,ground,depth,hidden:y+1.85<=ground};
}
function topGrid(g,root){
 const R=1.8,N=18,S=2*R/N,L=root.x-R,F=root.z-R,grid=Array.from({length:N*N},()=>[]),p=g.attributes.position.array,ix=g.index.array;
 const end=Math.min(ix.length,(g.drawRange.start||0)+g.drawRange.count);
 for(let j=g.drawRange.start||0;j+2<end;j+=3){const a=ix[j]*3,b=ix[j+1]*3,c=ix[j+2]*3,x0=Math.min(p[a],p[b],p[c])-1e-6,x1=Math.max(p[a],p[b],p[c])+1e-6,z0=Math.min(p[a+2],p[b+2],p[c+2])-1e-6,z1=Math.max(p[a+2],p[b+2],p[c+2])+1e-6;
  if(x1<L||x0>L+2*R||z1<F||z0>F+2*R)continue;
  for(let z=Math.max(0,Math.floor((z0-F)/S));z<=Math.min(N-1,Math.floor((z1-F)/S));z++)for(let x=Math.max(0,Math.floor((x0-L)/S));x<=Math.min(N-1,Math.floor((x1-L)/S));x++)grid[x+z*N].push(j);
 }
 return (x,z)=>{const a=Math.floor((x-L)/S),b=Math.floor((z-F)/S);return a<0||a>=N||b<0||b>=N?null:wormSurfaceAt(g,x,z,grid[a+b*N]);};
}
function unique(mesh,range=null){const p=mesh.geometry.attributes.position,seen=new Set(),ids=[];for(let i=range?.[0]??0;i<(range?.[1]??p.count);i++){const k=[p.getX(i),p.getY(i),p.getZ(i)].map(a=>a.toFixed(6)).join(',');if(!seen.has(k)){seen.add(k);ids.push(i);}}return ids;}
function meshPairs(a,b){
 const result=[];
 for(const side of [-1,1]){
  for(const part of ['Anchored leg ','Boot articulation ']){
   const ma=a.group.getObjectByName(part+side),mb=b.group.getObjectByName(part+side);
   for(const x of ma.children.filter(o=>o.isMesh)){
    const y=mb.children.find(o=>o.isMesh&&o.name===x.name);assert.ok(y);
    const category=part.startsWith('Boot')?'boot':x.name.endsWith('leather')?'pad':'trouser';
    const ids=unique(x);result.push({side,category,x,y,ids});
    if(category==='trouser')result.push({side,category:'kneeTrouser',x,y,ids:unique(x,[Math.ceil(58*.22)*31,Math.floor(58*.67)*31])});
   }
  }
 }
 return result;
}
const counters=()=>({paired:0,unsupportedA:0,unsupportedB:0,belowA:0,belowB:0,deepA:0,deepB:0,newBelow:0,newDeep:0,resolved:0,minA:Infinity,minB:Infinity,worstB:null,maxMotion:0,maxAreaRatio:0,minAreaRatio:Infinity});
function sampleMesh(pair,top,s,frame,full){
 const {x,y,ids}=pair,pa=x.geometry.attributes.position,pb=y.geometry.attributes.position,old=V(),now=V(),stride=full?1:Math.max(1,Math.floor(ids.length/100));
 for(let k=0;k<ids.length;k+=stride){
  const i=ids[k];old.fromBufferAttribute(pa,i);now.fromBufferAttribute(pb,i);
  assert.ok(y.geometry.boundingBox.containsPoint(now)&&Number.isFinite(now.lengthSq()));assert.ok(Math.abs(V().fromBufferAttribute(y.geometry.attributes.normal,i).lengthSq()-1)<1e-4);
  y.localToWorld(now);x.localToWorld(old);s.maxMotion=Math.max(s.maxMotion,now.distanceTo(old));
  assert.ok(Math.abs(now.x-old.x)<2e-6&&Math.abs(now.z-old.z)<2e-6&&now.y>=old.y-2e-6,'correction is strictly nonnegative world-Y, never new X/Z displacement');
  const sa=top(old.x,old.z),sb=top(now.x,now.z);if(sa===null)s.unsupportedA++;if(sb===null)s.unsupportedB++;if(sa===null||sb===null)continue;
  const ga=old.y-sa,gb=now.y-sb;s.paired++;s.minA=Math.min(s.minA,ga);
  if(gb<s.minB){s.minB=gb;s.worstB={frame,mesh:y.name,i,old:ga,new:gb};}
  if(ga<-.02)s.belowA++;if(gb<-.02)s.belowB++;if(ga<-.06)s.deepA++;if(gb<-.06)s.deepB++;
  if(ga>=-.02&&gb<-.02)s.newBelow++;if(ga>=-.06&&gb<-.06)s.newDeep++;if(ga<-.02&&gb>=-.02)s.resolved++;
 }
 // Full topology and single-corner vertices remain identical; no collapsed
 // faces or wild axial scaling in a genuinely deformed piece.
 if(full&&pair.category!=='kneeTrouser'){
  assert.deepEqual(y.geometry.index.array,x.geometry.index.array);
  const ix=x.geometry.index.array,a=V(),b=V(),c=V(),d=V(),e=V(),f=V();
  for(let i=0;i<ix.length;i+=3){
   a.fromBufferAttribute(pa,ix[i]);b.fromBufferAttribute(pa,ix[i+1]);c.fromBufferAttribute(pa,ix[i+2]);
   d.fromBufferAttribute(pb,ix[i]);e.fromBufferAttribute(pb,ix[i+1]);f.fromBufferAttribute(pb,ix[i+2]);
   const sa=b.sub(a).cross(c.sub(a)).length(),sb=e.sub(d).cross(f.sub(d)).length();
   if(sa>1e-7){const ratio=sb/sa;s.maxAreaRatio=Math.max(s.maxAreaRatio,ratio);s.minAreaRatio=Math.min(s.minAreaRatio,ratio);}
  }
 }
}
function contacts(a,b,acc){
 const ma=a.getRiderMetrics(),mb=b.getRiderMetrics();
 assert.deepEqual(ma.hookContacts,mb.hookContacts);assert.deepEqual(ma.footContacts,mb.footContacts);
 assert.equal(ma.triangles,72848);assert.equal(mb.triangles,72848);assert.equal(ma.meshes,24);assert.equal(mb.meshes,24);
 acc.hooks+=ma.hookContacts.filter(c=>c.anchored).length;acc.feet+=ma.footContacts.filter(c=>c.anchored).length;acc.visible++;
 for(const side of [-1,1]){
  for(const name of ['Skin anchored riding hook ','Anchored leg ','Boot articulation '])assert.deepEqual(a.group.getObjectByName(name+side).matrixWorld.elements,b.group.getObjectByName(name+side).matrixWorld.elements);
  const ankle=b.group.getObjectByName('Boot articulation '+side),foot=mb.footContacts.find(c=>c.side===side);
  if(foot.anchored)assert.ok(ankle.localToWorld(V()).distanceTo(V(...foot.sole))<1e-8);
 }
 for(const m of b.getLegClearanceMetrics()){
  if(m.active){
   acc.active++;acc.maxKneeShift=Math.max(acc.maxKneeShift,m.kneeShift);
   assert.ok(m.kneeShift<=.1400001&&m.lift>=0&&m.jacobianMinimum>=.439999);
   assert.ok(m.upperLength/m.nominalUpper>=m.lo-1e-6&&m.upperLength/m.nominalUpper<=m.hi+1e-6);
   assert.ok(m.lowerLength/m.nominalLower>=m.lo-1e-6&&m.lowerLength/m.nominalLower<=m.hi+1e-6);
  }
  // Exact original hip and ankle cuff material rings, including the original
  // baseline cuff alignment (not claiming a newly solved skeletal joint).
  const A=a.group.getObjectByName('Anchored leg '+m.side).children.find(o=>o.isMesh&&o.name.endsWith('cloth')).geometry.attributes.position.array,
   B=b.group.getObjectByName('Anchored leg '+m.side).children.find(o=>o.isMesh&&o.name.endsWith('cloth')).geometry.attributes.position.array;
  assert.deepEqual(A.slice(0,31*3),B.slice(0,31*3));assert.deepEqual(A.slice(58*31*3,59*31*3),B.slice(58*31*3,59*31*3));
  assert.equal(m.bootChanged,false,'canonical boots unchanged');
 }
}
const routeInputs={
 straight:i=>({steer:0,drift:false,boost:false}),
 alternating:i=>({steer:i>=240&&i<390?-1:i>=480&&i<580?1:0,drift:i>=240&&i<390||i>=480&&i<580,boost:false}),
 'surge-turn':i=>({steer:i>=160&&i<272?-1:i>=294&&i<418?1:i>=480&&i<590?-1:0,drift:i>=160&&i<272||i>=294&&i<418||i>=480&&i<590,boost:i>=48&&i<152})
};
function runRoute(name,input,legacy=false){
 const g=createGame(legacy?{seed:14261226,aiCount:0,foodCount:0,worldSize:1000}:{seed:14261226});g.status='playing';
 const a=createRiderV3({shellClearance:false,bootClearance:false}),b=createRiderV3({bootClearance:false}),skin=createWormV3(g.player,{own:true,quality:'high'}),A=new THREE.Group(),B=new THREE.Group();A.add(a.group);B.add(b.group);
 const pairs=meshPairs(a,b),total={visible:0,hidden:0,hooks:0,feet:0,active:0,bootChanged:0,maxKneeShift:0,regions:{},frames:[]};let bank=0,sim=0;
 try{
  const steps=legacy?160:56,step=legacy?3:10;
  for(let i=0;i<steps;i++){
   const target=legacy?i*step+1:(i+1)*step;while(sim<target){updateGame(g,input(sim),1/60);sim++;}
   const w=g.player,m=mountAt(w,bank,A);bank=m.bank;B.position.copy(A.position);B.quaternion.copy(A.quaternion);
   if(!legacy&&![34,35,36,52,53,54].includes(i))continue;
   skin.update(w,terrainHeight,legacy?1/60:1/6);
   const p={time:legacy?(target-1)/60:target/60,bank,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving};
   a.update(p);b.update(p);if(m.hidden){total.hidden++;continue;}a.anchorToWorm(skin.mesh);b.anchorToWorm(skin.mesh);contacts(a,b,total);
   const top=topGrid(skin.mesh.geometry,A.position),full=!legacy||i%12===0,detail={time:target/60,side:{},fit:b.getLegClearanceMetrics()};
   for(const pair of pairs){const k=pair.side+'/'+pair.category,counts=detail.side[k]??=counters();sampleMesh(pair,top,counts,i,full);}
   for(const [k,q] of Object.entries(detail.side)){const r=total.regions[k]??=counters();for(const key of ['paired','unsupportedA','unsupportedB','belowA','belowB','deepA','deepB','newBelow','newDeep','resolved'])r[key]+=q[key];r.minA=Math.min(r.minA,q.minA);if(q.minB<r.minB){r.minB=q.minB;r.worstB=q.worstB;}r.maxMotion=Math.max(r.maxMotion,q.maxMotion);r.minAreaRatio=Math.min(r.minAreaRatio,q.minAreaRatio);r.maxAreaRatio=Math.max(r.maxAreaRatio,q.maxAreaRatio);}
   if(full)total.frames.push(detail);
   if(full&&detail.fit.some(x=>x.active||x.bootChanged)){
    const snap=pairs.filter(p=>p.category!=='kneeTrouser').map(p=>p.y.geometry.attributes.position.array.slice());const old=b.getLegClearanceMetrics();
    b.anchorToWorm(skin.mesh);assert.deepEqual(b.getLegClearanceMetrics(),old);
    let n=0;for(const pair of pairs)if(pair.category!=='kneeTrouser')assert.deepEqual(pair.y.geometry.attributes.position.array,snap[n++]);
   }
  }
  console.log('SM061 route',name,JSON.stringify(total));return total;
 }finally{a.dispose();b.dispose();skin.dispose();}
}
test('SM061 R3 smooth knee envelope pins actual ends, bounded time-domain rise/fall and repeat pose',()=>{
 for(const t of [0,.035,.965,1])assert.deepEqual(kneeReliefEnvelope(t),{w:0,dw:0});
 for(const t of [.43,.5,.58])assert.deepEqual(kneeReliefEnvelope(t),{w:1,dw:0});
 let previous=0;
 for(let i=0;i<=1000;i++){const {w,dw}=kneeReliefEnvelope(i/1000);assert.ok(w>=0&&w<=1&&Number.isFinite(dw));assert.ok(Math.abs(w-previous)<.005);previous=w;}
 assert.equal(advanceKneeRelief(.01,.14,0),.01);assert.ok(Math.abs(advanceKneeRelief(0,.14,.05)-.04)<1e-10);assert.ok(Math.abs(advanceKneeRelief(.14,0,.05)-.1075)<1e-10);assert.ok(Math.abs(advanceKneeRelief(.04,.14,Infinity)-.14)<1e-10);
});
test('SM061 representative actual V8.8 hard turns: full unique vertices of both trousers, pads and boots on true current shell',()=>{
 const results=Object.entries(routeInputs).map(([name,input])=>runRoute(name,input));
 assert.ok(results.some(r=>r.active>0),'actual representative clearance correction must engage');
 const alternating=results[1].regions;assert.ok(alternating['1/kneeTrouser'].belowB<=alternating['1/kneeTrouser'].belowA*.75,'representative right knee relief must materially work');
 for(const r of results)for(const [key,q] of Object.entries(r.regions)){
  assert.ok(q.paired>100,key+' actual sampled vertices');if(q.minAreaRatio<Infinity){assert.ok(q.minAreaRatio>.15&&q.maxAreaRatio<3.0,key+' actual material triangle area guard');}
  // Initial fail-fast acceptance envelope: no new deep intersections or
  // larger existing count; do not declare successful until quantified.
  assert.ok(q.deepB<=q.deepA,key+' severe penetration count did not improve or stay equal');
  assert.ok(q.belowB<=q.belowA,key+' actual clearance regression');
  assert.ok(q.newDeep===0,key+' new severe shell penetration');assert.equal(q.newBelow,0,key+' new material shell penetration >20mm');if(key.endsWith('/boot')){assert.equal(q.belowA,q.belowB);assert.equal(q.deepA,q.deepB);assert.equal(q.maxMotion,0);}
 }
});
test('SM061 historical 143 actual visible poses retain exact anchors and no lower limb clearance regression',()=>{
 const r=runRoute('historical',i=>i<90?{}:i<180?{steer:1,drift:true}:i<240?{dive:true}:i<300?{}:i<360?{steer:-1,drift:true}:i<440?{boost:true}:{},true);
 assert.equal(r.visible,143);assert.equal(r.hidden,17);assert.equal(r.hooks,286);assert.equal(r.feet,284);
 for(const [key,q] of Object.entries(r.regions)){if(q.minAreaRatio<Infinity)assert.ok(q.minAreaRatio>.15&&q.maxAreaRatio<3.0,key+' area bound');assert.ok(q.deepB<=q.deepA&&q.belowB<=q.belowA,key+' lower limb regression');assert.equal(q.newDeep,0,key+' new severe shell penetration');assert.equal(q.newBelow,0,key+' new material shell penetration >20mm');if(key.endsWith('/boot')){assert.equal(q.belowA,q.belowB);assert.equal(q.deepA,q.deepB);assert.equal(q.maxMotion,0);}}
});
