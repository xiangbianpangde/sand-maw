import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,bootCuffEnvelope,calfCuffEnvelope,advanceBootCuff,wormSurfaceAt} from '../src/rider-v3.js';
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
function intersectsCentral(a,b,c,rx=.028,rz=.022){
 for(const [nx,nz] of [[1,0],[0,1],[-(b.z-a.z),b.x-a.x],[-(c.z-b.z),c.x-b.x],[-(a.z-c.z),a.x-c.x]]){
  const qa=a.x*nx+a.z*nz,qb=b.x*nx+b.z*nz,qc=c.x*nx+c.z*nz,ram=Math.abs(nx)*rx+Math.abs(nz)*rz+1e-8;
  if(Math.min(qa,qb,qc)>ram||Math.max(qa,qb,qc)<-ram)return false;
 }return true;
}
function meshPairs(a,b){
 const result=[];
 for(const side of [-1,1])for(const group of ['Boot articulation ','Anchored leg ']){
  const ma=a.group.getObjectByName(group+side),mb=b.group.getObjectByName(group+side);
  for(const x of ma.children.filter(o=>o.isMesh)){
   const y=mb.children.find(o=>o.isMesh&&o.name===x.name);assert.ok(y);
   const ids=unique(x),material=x.name.split(' ').at(-1),p=x.geometry.attributes.position,category=group.startsWith('Boot')?'boot':'leg';
   let protectedVertices=null,protectedTriangles=0;
   if(category==='boot'&&material==='dark'){
    protectedVertices=new Set();const ix=x.geometry.index.array,A=V(),B=V(),C=V();
    for(let j=0;j<ix.length;j+=3){
     A.fromBufferAttribute(p,ix[j]);B.fromBufferAttribute(p,ix[j+1]);C.fromBufferAttribute(p,ix[j+2]);
     if(intersectsCentral(A,B,C)){protectedTriangles++;for(const i of [ix[j],ix[j+1],ix[j+2]]){protectedVertices.add(i);const w=bootCuffEnvelope(p.getX(i),p.getY(i));assert.equal(w.wh,0);assert.equal(w.wc,0);}}
    }
    assert.equal(protectedTriangles,2,'actual original central support patch cap triangles protected');
   }
   result.push({side,category,material,x,y,ids,protectedVertices,protectedTriangles});
  }
 }
 return result;
}
const counters=()=>({paired:0,unsupportedA:0,unsupportedB:0,belowA:0,belowB:0,deepA:0,deepB:0,newBelow:0,newDeep:0,resolved:0,minA:Infinity,minB:Infinity,worstB:null,maxMotion:0,maxAreaRatio:0,minAreaRatio:Infinity});
function sampleMesh(pair,top,s,frame,full,cuffLift){
 const {x,y,ids,material,category,protectedVertices}=pair,pa=x.geometry.attributes.position,pb=y.geometry.attributes.position,old=V(),now=V(),stride=full?1:Math.max(1,Math.floor(ids.length/100));
 for(let k=0;k<ids.length;k+=stride){
  const i=ids[k];old.fromBufferAttribute(pa,i);now.fromBufferAttribute(pb,i);
  assert.ok(y.geometry.boundingBox.containsPoint(now)&&Number.isFinite(now.lengthSq()));assert.ok(Math.abs(V().fromBufferAttribute(y.geometry.attributes.normal,i).lengthSq()-1)<1e-4);
  if(category==='boot'){
   const w=bootCuffEnvelope(old.x,old.y);
   if(w.wh===0&&w.wc===0&&w.hx===0&&w.hy===0&&w.cx===0&&w.cy===0)assert.ok(old.equals(now),'exact unchanged central/forefoot region');
  }
  y.localToWorld(now);x.localToWorld(old);s.maxMotion=Math.max(s.maxMotion,now.distanceTo(old));
  if(category==='boot'&&material==='leather'&&i>=36*29)assert.ok(Math.abs(now.y-old.y-cuffLift)<2e-6,'entire original cuff torus translates uniformly with real calf ring');
  if(category==='leg'&&material==='cloth'&&i>=58*31&&i<59*31)assert.ok(Math.abs(now.y-old.y-cuffLift)<2e-6,'actual calf ring moves exact same world Y as boot cuff');
  assert.ok(Math.abs(now.x-old.x)<2e-6&&Math.abs(now.z-old.z)<2e-6&&now.y>=old.y-2e-6,'correction is strictly nonnegative world-Y, never new X/Z displacement');
  const sa=top(old.x,old.z),sb=top(now.x,now.z);if(sa===null)s.unsupportedA++;if(sb===null)s.unsupportedB++;if(sa===null||sb===null)continue;
  const ga=old.y-sa,gb=now.y-sb;s.paired++;s.minA=Math.min(s.minA,ga);
  if(gb<s.minB){s.minB=gb;s.worstB={frame,mesh:y.name,i,old:ga,new:gb};}
  if(ga<-.02)s.belowA++;if(gb<-.02)s.belowB++;if(ga<-.06)s.deepA++;if(gb<-.06)s.deepB++;
  if(ga>=-.02&&gb<-.02)s.newBelow++;if(ga>=-.06&&gb<-.06)s.newDeep++;if(ga<-.02&&gb>=-.02)s.resolved++;
 }
 // Full topology and single-corner vertices remain identical; no collapsed
 // faces or wild axial scaling in a genuinely deformed piece.
 if(full){
  const normalsA=x.geometry.attributes.normal,normalsB=y.geometry.attributes.normal;
  if(protectedVertices)for(const i of protectedVertices){
   assert.ok(V().fromBufferAttribute(pa,i).equals(V().fromBufferAttribute(pb,i)),'actual central sole cap triangle corner unchanged');
   assert.ok(V().fromBufferAttribute(normalsA,i).equals(V().fromBufferAttribute(normalsB,i)),'protected cap normal unchanged');
  }
  if(category==='boot'&&material==='leather')for(let i=36*29;i<pa.count;i++){
   const a=x.localToWorld(V().fromBufferAttribute(pa,i)),b=y.localToWorld(V().fromBufferAttribute(pb,i));
   assert.ok(Math.abs(a.x-b.x)<2e-6&&Math.abs(a.z-b.z)<2e-6&&Math.abs(b.y-a.y-cuffLift)<2e-6,'actual cuff rigid positive Y translation only');
   assert.ok(V().fromBufferAttribute(normalsA,i).equals(V().fromBufferAttribute(normalsB,i)),'original cuff surface normals exact');
  }
  if(category==='leg'&&material==='cloth'){
   for(let i=58*31;i<59*31;i++){
    const a=x.localToWorld(V().fromBufferAttribute(pa,i)),b=y.localToWorld(V().fromBufferAttribute(pb,i));
    assert.ok(Math.abs(a.x-b.x)<2e-6&&Math.abs(a.z-b.z)<2e-6&&Math.abs(b.y-a.y-cuffLift)<2e-6,'actual cuff ring translation exact');
    assert.ok(V().fromBufferAttribute(normalsA,i).equals(V().fromBufferAttribute(normalsB,i)),'original cuff ring normals exact');
   }
  }
  if(category==='boot'&&material==='dark'){
   // At common original outsole X/Z, upper and lower face displace together:
   // no change to the actual extrusion thickness or the central support cap.
   const samples=new Map();
   for(let i=0;i<pa.count;i++){
    const key=pa.getX(i).toFixed(7)+','+pa.getZ(i).toFixed(7),
      delta=V().fromBufferAttribute(pb,i).sub(V().fromBufferAttribute(pa,i));
    if(samples.has(key))assert.ok(delta.distanceTo(samples.get(key))<2e-6,'heel outsole local thickness preserved');else samples.set(key,delta);
   }
  }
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
 assert.deepEqual(a.getLegClearanceMetrics(),b.getLegClearanceMetrics(),'previous V9.0 knee correction solver exact');
 for(const side of [-1,1]){
  const A=a.group.getObjectByName('Anchored leg '+side),B=b.group.getObjectByName('Anchored leg '+side),old=A.children.find(o=>o.isMesh&&o.name.endsWith('cloth')),now=B.children.find(o=>o.isMesh&&o.name===old.name),
    pa=old.geometry.attributes.position,pb=now.geometry.attributes.position,limit=(Math.floor(.68*58)+1)*31*3;
  // Prior actual knee and upper thigh/pad geometry byte-exact; only lower
  // calf station after .68 can join the translated ankle cuff.
  assert.deepEqual(pa.array.slice(0,limit),pb.array.slice(0,limit));assert.deepEqual(old.geometry.attributes.normal.array.slice(0,limit),now.geometry.attributes.normal.array.slice(0,limit));
  const O=A.children.find(o=>o.isMesh&&o.name.endsWith('leather')),N=B.children.find(o=>o.isMesh&&o.name===O.name);
  assert.deepEqual(O.geometry.attributes.position.array,N.geometry.attributes.position.array);assert.deepEqual(O.geometry.attributes.normal.array,N.geometry.attributes.normal.array);
  const bootA=a.group.getObjectByName('Boot articulation '+side),bootB=b.group.getObjectByName('Boot articulation '+side),m=b.getBootClearanceMetrics().find(x=>x.side===side),lift=m.cuffLift||0;
  const center=(mesh,p,start,count)=>{const c=V();for(let i=start;i<start+count;i++)c.add(V().fromBufferAttribute(p,i));return mesh.localToWorld(c.multiplyScalar(1/count));};
  const ca=center(old,pa,58*31,30),cb=center(now,pb,58*31,30),ra=bootA.children.find(o=>o.isMesh&&o.name.endsWith('leather')),rb=bootB.children.find(o=>o.isMesh&&o.name===ra.name),qa=ra.geometry.attributes.position,qb=rb.geometry.attributes.position,
   cuffA=center(ra,qa,36*29,qa.count-36*29),cuffB=center(rb,qb,36*29,qb.count-36*29);
  assert.ok(Math.abs(cb.y-ca.y-lift)<2e-6&&Math.abs(cuffB.y-cuffA.y-lift)<2e-6);
  assert.ok(cb.sub(cuffB).distanceTo(ca.sub(cuffA))<4e-6,'actual original calf/cuff relative seam geometry exactly retained');
 }
 for(const m of b.getBootClearanceMetrics()){
  if(m.active){
   acc.active++;acc.maxKneeShift=Math.max(acc.maxKneeShift,m.maxRelief);
   assert.ok(m.heelLift<=.0680001&&m.cuffLift<=.0620001&&m.heelLift>=0&&m.cuffLift>=0);
   assert.ok(m.gradient.ok&&m.soleFaces.ok&&m.upperFaces.ok);
   assert.ok(m.actualLower/m.nominalLower>=m.calfLo-1e-6&&m.actualLower/m.nominalLower<=m.calfHi+1e-6);
  }
 }
}
const routeInputs={
 straight:i=>({steer:0,drift:false,boost:false}),
 alternating:i=>({steer:i>=240&&i<390?-1:i>=480&&i<580?1:0,drift:i>=240&&i<390||i>=480&&i<580,boost:false}),
 'surge-turn':i=>({steer:i>=160&&i<272?-1:i>=294&&i<418?1:i>=480&&i<590?-1:0,drift:i>=160&&i<272||i>=294&&i<418||i>=480&&i<590,boost:i>=48&&i<152})
};
function runRoute(name,input,legacy=false){
 const g=createGame(legacy?{seed:14261226,aiCount:0,foodCount:0,worldSize:1000}:{seed:14261226});g.status='playing';
 const a=createRiderV3({bootClearance:false}),b=createRiderV3(),skin=createWormV3(g.player,{own:true,quality:'high'}),A=new THREE.Group(),B=new THREE.Group();A.add(a.group);B.add(b.group);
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
   const top=topGrid(skin.mesh.geometry,A.position),full=!legacy||i%12===0,detail={time:target/60,side:{},fit:b.getBootClearanceMetrics()};
   for(const pair of pairs){const k=pair.side+'/'+pair.category,counts=detail.side[k]??=counters();sampleMesh(pair,top,counts,i,full,detail.fit.find(m=>m.side===pair.side).cuffLift||0);}
   for(const [k,q] of Object.entries(detail.side)){const r=total.regions[k]??=counters();for(const key of ['paired','unsupportedA','unsupportedB','belowA','belowB','deepA','deepB','newBelow','newDeep','resolved'])r[key]+=q[key];r.minA=Math.min(r.minA,q.minA);if(q.minB<r.minB){r.minB=q.minB;r.worstB=q.worstB;}r.maxMotion=Math.max(r.maxMotion,q.maxMotion);r.minAreaRatio=Math.min(r.minAreaRatio,q.minAreaRatio);r.maxAreaRatio=Math.max(r.maxAreaRatio,q.maxAreaRatio);}
   if(full)total.frames.push(detail);
   if(full&&detail.fit.some(x=>x.active||x.bootChanged)){
    const snap=pairs.map(p=>p.y.geometry.attributes.position.array.slice());const old=b.getBootClearanceMetrics();
    b.anchorToWorm(skin.mesh);assert.deepEqual(b.getBootClearanceMetrics(),old);
    let n=0;for(const pair of pairs)assert.deepEqual(pair.y.geometry.attributes.position.array,snap[n++]);
   }
  }
  console.log('SM064 route',name,JSON.stringify(total));return total;
 }finally{a.dispose();b.dispose();skin.dispose();}
}
test('SM064 matched continuous cuff+calf envelope preserves actual central cap and common seam translation',()=>{
 const A=bootCuffEnvelope(-.071327,-.003);assert.equal(A.wh,0);assert.equal(A.wc,0);
 const C=bootCuffEnvelope(-.16444,.081);assert.equal(C.wh,0);assert.equal(C.wc,1);assert.equal(C.hx,0);assert.equal(C.hy,0);assert.equal(C.cx,0);assert.equal(C.cy,0);
 const toe=bootCuffEnvelope(.16,.003);assert.equal(toe.wh,0);assert.equal(toe.wc,0);
 assert.equal(calfCuffEnvelope(.68).w,0);assert.equal(calfCuffEnvelope(.94).w,1);assert.equal(calfCuffEnvelope(1).w,1);
 for(let i=0;i<101;i++)for(let j=0;j<101;j++){const {wh,wc,hx,hy,cx,cy}=bootCuffEnvelope(-.17+i*.0033,-.023+j*.0017);assert.ok(wh>=0&&wc>=0&&wh+wc<=1+1e-7&&[hx,hy,cx,cy].every(Number.isFinite));}
 assert.equal(advanceBootCuff(.01,.04,0,.48,.37),.01);assert.ok(Math.abs(advanceBootCuff(0,.04,.05,.48,.37)-.024)<1e-10);assert.ok(Math.abs(advanceBootCuff(.04,0,.05,.52,.40)-.02)<1e-10);
});
test('SM064 representative full actual boot and calf geometry: meaningful right hard-turn relief and exact support and seam',()=>{
 const results=Object.entries(routeInputs).map(([name,input])=>runRoute(name,input));
 assert.ok(results.some(r=>r.active>0),'representative actual boot/cuff correction must engage');
 const q=results[1].regions['1/boot'];
 assert.ok(q.deepB<=q.deepA*.70&&q.belowB<=q.belowA*.70,'actual right hard-turn severe AND material penetration require >=30% relief');
 for(const r of results)for(const [key,q] of Object.entries(r.regions)){
  assert.ok(q.paired>100,key+' actual sampled vertices');
  if(q.minAreaRatio<Infinity)assert.ok(q.minAreaRatio>.25&&q.maxAreaRatio<2.5,key+' actual material triangle area guard');
  assert.ok(q.deepB<=q.deepA&&q.belowB<=q.belowA,key+' original material clearance does not regress');
  assert.equal(q.newDeep,0,key+' new severe shell penetration');assert.equal(q.newBelow,0,key+' new material shell penetration >20mm');assert.ok(q.maxMotion<=.068001);
 }
});
test('SM064 historical 143 actual visible poses: exact contacts and shared cuff seam, no new boot/calf penetration',()=>{
 const r=runRoute('historical',i=>i<90?{}:i<180?{steer:1,drift:true}:i<240?{dive:true}:i<300?{}:i<360?{steer:-1,drift:true}:i<440?{boost:true}:{},true);
 assert.equal(r.visible,143);assert.equal(r.hidden,17);assert.equal(r.hooks,286);assert.equal(r.feet,284);
 for(const [key,q] of Object.entries(r.regions)){if(q.minAreaRatio<Infinity)assert.ok(q.minAreaRatio>.25&&q.maxAreaRatio<2.5,key+' area bound');assert.ok(q.deepB<=q.deepA&&q.belowB<=q.belowA,key+' no material regression');assert.equal(q.newDeep,0,key+' new severe shell penetration');assert.equal(q.newBelow,0,key+' new material penetration >20mm');assert.ok(q.maxMotion<=.068001);}
});
