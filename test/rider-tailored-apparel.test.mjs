import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,fittedHarness,wormSurfaceAt} from '../src/rider-v3.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const meshList=r=>{const a=[];r.group.traverse(o=>{if(o.isMesh)a.push(o)});return a;};
const V=(x=0,y=0,z=0)=>new THREE.Vector3(x,y,z);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
function bounds(p,start,count){const box=new THREE.Box3();for(let i=start;i<start+count;i++)box.expandByPoint(V().fromBufferAttribute(p,i));return {min:box.min.toArray(),max:box.max.toArray(),size:box.getSize(V()).toArray()};}
test('SM050 actual fitted head, collar, upper torso and continuous harness replace original bulky silhouette within same mesh budget',()=>{
 const a=createRiderV3({tailoredApparel:false}),b=createRiderV3({reactiveInertia:false});
 try{
  const ma=a.getRiderMetrics(),mb=b.getRiderMetrics();assert.equal(ma.triangles,86300);assert.equal(mb.triangles,72848);assert.equal(mb.meshes,24);assert.equal(ma.meshes,mb.meshes);
  assert.deepEqual(mb.min,ma.min);assert.deepEqual(mb.max,ma.max);
  const A=meshList(a),B=meshList(b);let vA=0,vB=0;
  for(let i=0;i<A.length;i++){
   const g=A[i].geometry,h=B[i].geometry;vA+=g.attributes.position.count;vB+=h.attributes.position.count;assert.equal(A[i].name,B[i].name);
   assert.equal(A[i].material.type,B[i].material.type);assert.equal(A[i].castShadow,B[i].castShadow);assert.equal(A[i].receiveShadow,B[i].receiveShadow);
   for(let j=0;j<h.attributes.position.count;j++){
    assert.ok(h.boundingBox.containsPoint(V().fromBufferAttribute(h.attributes.position,j)));
    assert.ok(Math.abs(V().fromBufferAttribute(h.attributes.normal,j).lengthSq()-1)<1e-4);
   }
  }
  assert.ok(vB<vA*.70);
  const pa=a.group.getObjectByName('body & boots cloth').geometry.attributes.position,pb=b.group.getObjectByName('body & boots cloth').geometry.attributes.position;
  const torsoA=bounds(pa,0,61*53),torsoB=bounds(pb,0,61*53),headOffset=61*53+33*25;
  const hoodA=bounds(pa,headOffset,32*49),hoodB=bounds(pb,headOffset,32*49);
  const collarOffset=headOffset+32*49+37*14,collarA=bounds(pa,collarOffset,31*65),collarB=bounds(pb,collarOffset,31*65);
  assert.ok(hoodB.size[2]<hoodA.size[2]*.78&&hoodB.size[0]<hoodA.size[0]*.91&&hoodB.max[1]===hoodA.max[1]);
  assert.ok(collarB.size[2]<collarA.size[2]*.77&&collarB.size[0]<collarA.size[0]*.79);
  assert.ok(torsoB.size[2]<torsoA.size[2]*.95&&torsoB.size[0]<torsoA.size[0]*.96);
  const leather=b.group.getObjectByName('body & boots leather').geometry.attributes.position;
  for(const [idx,side] of [-1,1].entries()){
   const g=fittedHarness(side),p=g.attributes.position;assert.equal(p.count,79*9);assert.equal(g.index.count,78*8*6);
   assert.deepEqual(leather.array.slice(idx*p.count*3,(idx+1)*p.count*3),p.array);
   let minArea=Infinity;for(let j=0;j<g.index.count;j+=3){const a=V().fromBufferAttribute(p,g.index.getX(j)),b=V().fromBufferAttribute(p,g.index.getX(j+1)),c=V().fromBufferAttribute(p,g.index.getX(j+2));minArea=Math.min(minArea,b.sub(a).cross(c.sub(a)).length()*.5);}
   assert.ok(minArea>1e-8);g.dispose();
  }
  // Actual endpoint distance against actual moving merged cinch
  // triangles. Both belts and harness are on the same torso frame.
  const beltMesh=b.group.getObjectByName('body & boots leather').geometry,tri=new THREE.Triangle(),closest=V(),attach=[];
  for(const side of [0,1])for(const row of [0,78])for(let j=0;j<9;j++){
   const pt=V().fromBufferAttribute(leather,side*79*9+row*9+j);let min=Infinity;
   for(let k=2*78*8*6;k<2*78*8*6+12*40*6;k+=3){
    tri.a.fromBufferAttribute(leather,beltMesh.index.getX(k));tri.b.fromBufferAttribute(leather,beltMesh.index.getX(k+1));tri.c.fromBufferAttribute(leather,beltMesh.index.getX(k+2));
    tri.closestPointToPoint(pt,closest);min=Math.min(min,pt.distanceTo(closest));
   }
   attach.push(min);
  }
  assert.ok(Math.max(...attach)<.0045,'all physical front and rear strap endpoint vertices meet the actual cinch');
  console.log('SM050 actual cinch endpoint distance',{points:attach.length,min:Math.min(...attach),max:Math.max(...attach)});
  const clothMat=b.group.getObjectByName('body & boots cloth').material,leatherMat=b.group.getObjectByName('body & boots leather').material;assert.ok(clothMat.roughness>.90&&leatherMat.roughness<.8);
  console.log('SM050 shape geometry',{vA,vB,triA:ma.triangles,triB:mb.triangles,torsoA,torsoB,hoodA,hoodB,collarA,collarB,clothRough:clothMat.roughness,leatherRough:leatherMat.roughness});
 }finally{a.dispose();b.dispose();}
});
// Actual route: all previously solved anchors/coat/hidden states equal.
// Also sample changed upper garment vertices on the actual rebuilt worm
// shell rather than a rest ellipse or planar approximation.
test('SM-050 actual ride keeps contact solver and dynamic coat exact; tailored upper garment maintains exact anchors and lower coat',()=>{
 const state=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});state.status='playing';
 const a=createRiderV3({tailoredApparel:false}),b=createRiderV3({reactiveInertia:false}),skin=createWormV3(state.player,{quality:'high',own:true});
 const am=new THREE.Group(),bm=new THREE.Group();am.add(a.group);bm.add(b.group);
 const gear=[
  {mesh:b.group.getObjectByName('body & boots leather'),idx:Array.from({length:2*79*9},(_,i)=>i).filter(i=>Math.floor((i%(79*9))/9)>=43).filter((_,i)=>i%8===0)},
  ...['leather','metal'].map(key=>{
   const mesh=b.group.getObjectByName('body & boots '+key),p=mesh.geometry.attributes.position;
   return {mesh,idx:Array.from({length:p.count},(_,i)=>i).filter(i=>key==='metal'||i>=2*79*9&&p.getX(i)<-.02001).filter((_,i)=>i%Math.max(1,Math.floor(p.count/84))===0)};
  })
 ];
 // Front harness is seated onto the tunic. In partly submerged poses
 // compare its actual clearance against the underlying forward body
 // triangle at the same Y,Z, not against an unrelated rear vertex.
 const frontParts=[],cMesh=b.group.getObjectByName('body & boots cloth'),g=cMesh.geometry,p=g.attributes.position.array,ix=g.index.array;
 const lMesh=b.group.getObjectByName('body & boots leather');
 function frontAt(y,z){
  let best=-Infinity;const pre=60*52*6+1472*3+2976*3+36*13*6;
  for(const [start,end] of [[0,60*52*6],[pre,pre+3840*3]])for(let i=start;i<end;i+=3){
   const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3,ax=p[a],ay=p[a+1],az=p[a+2],bx=p[b],by=p[b+1],bz=p[b+2],cx=p[c],cy=p[c+1],cz=p[c+2];
   if(y<Math.min(ay,by,cy)||y>Math.max(ay,by,cy)||z<Math.min(az,bz,cz)||z>Math.max(az,bz,cz))continue;
   const d=(by-cy)*(az-cz)+(cz-bz)*(ay-cy);if(Math.abs(d)<1e-9)continue;
   const u=((by-cy)*(z-cz)+(cz-bz)*(y-cy))/d,v=((cy-ay)*(z-cz)+(az-cz)*(y-cy))/d,w=1-u-v;
   if(u>=-1e-6&&v>=-1e-6&&w>=-1e-6)best=Math.max(best,u*ax+v*bx+w*cx);
  }return best;
 }
 // At the verified belt attachment the physically underlying support
 // is the actual original front cinch, not the torso 2cm behind it.
 function beltFrontAt(y,z){
  const g=lMesh.geometry,p=g.attributes.position.array,ix=g.index.array,start=2*78*8*6;
  let best=-Infinity;
  for(let i=start;i<start+12*40*6;i+=3){
   const a=ix[i]*3,b=ix[i+1]*3,c=ix[i+2]*3,ax=p[a],ay=p[a+1],az=p[a+2],bx=p[b],by=p[b+1],bz=p[b+2],cx=p[c],cy=p[c+1],cz=p[c+2];
   if(y<Math.min(ay,by,cy)||y>Math.max(ay,by,cy)||z<Math.min(az,bz,cz)||z>Math.max(az,bz,cz))continue;
   const d=(by-cy)*(az-cz)+(cz-bz)*(ay-cy);if(Math.abs(d)<1e-9)continue;
   const u=((by-cy)*(z-cz)+(cz-bz)*(y-cy))/d,v=((cy-ay)*(z-cz)+(az-cz)*(y-cy))/d,w=1-u-v;
   if(u>=-1e-6&&v>=-1e-6&&w>=-1e-6)best=Math.max(best,u*ax+v*bx+w*cx);
  }return best;
 }
 for(let side=0;side<2;side++)for(let i=0;i<29*9;i+=11){
  const j=side*79*9+i,q=V().fromBufferAttribute(lMesh.geometry.attributes.position,j);
  const x=Math.max(frontAt(q.y,q.z),beltFrontAt(q.y,q.z));
  if(Number.isFinite(x))frontParts.push({j,body:V(x,q.y,q.z)});
 }
 let frontSeen=0,frontBelow=0,frontBodyBelow=0,frontNewBelow=0,frontWorstDelta=0,frontWorstDetail=null,frontNewDetails=[];
 let lowerPoints=0,upperClear=0,upperBelowA=0,upperBelowB=0,upperMinA=Infinity,upperMinB=Infinity,upperNewBelow=0,armBelowA=0,armBelowB=0,armMinA=Infinity,armMinB=Infinity;
 let frames=0,hidden=0,hooks=0,feet=0,cloth=0,checkedGear=0,minGap=Infinity,below=0,closest=null,bank=0,byMesh={};
 try{
  for(let frame=0;frame<480;frame++){
   const time=frame/60,input=frame<90?{}:frame<180?{steer:1,drift:true}:frame<240?{dive:true}:frame<300?{}:frame<360?{steer:-1,drift:true}:frame<440?{boost:true}:{};
   updateGame(state,input,1/60);if(frame%3!==0)continue;
   const w=state.player,body=w.body,r=w.size||1,dTarget=Math.max(1.25,r*1.6);let i=1,d=0,f=1;
   for(;i<body.length-1;i++){const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);if(d+seg>=dTarget){f=clamp((dTarget-d)/Math.max(.001,seg),0,1);break;}d+=seg;}
   const aa=body[Math.max(0,i-1)],bb=body[Math.min(i,body.length-1)],x=mix(aa.x,bb.x,f),z=mix(aa.z,bb.z,f),depth=mix(aa.diveDepth||0,bb.diveDepth||0,f),ground=terrainHeight(x,z);
   const lift=Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(bank)/.65)),y=ground+r*1.01+lift-depth+Math.max(0,w.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,body.length-1),1.55);
   bank=mix(bank,clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78),.28);
   for(const m of [am,bm]){m.position.set(x,y,z);m.rotation.set(0,-Math.atan2(aa.z-bb.z,aa.x-bb.x),0,'YXZ');m.rotateX(bank);}
   skin.update(w,terrainHeight,1/60);
   for(const rr of [a,b])rr.update({time,bank,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving});
   if(y+1.85<=ground){hidden++;continue;}
   a.anchorToWorm(skin.mesh);b.anchorToWorm(skin.mesh);
   const ma=a.getRiderMetrics(),mb=b.getRiderMetrics();
   assert.deepEqual(mb.hookContacts,ma.hookContacts);assert.deepEqual(mb.footContacts,ma.footContacts);
   for(const c of [...mb.hookContacts,...mb.footContacts])if(c.anchored)assert.ok(c.error<1e-5);
   hooks+=mb.hookContacts.filter(c=>c.anchored).length;feet+=mb.footContacts.filter(c=>c.anchored).length;frames++;
   if(frame%24===0){
    for(const {j,body:pt} of frontParts){
     const qa=lMesh.localToWorld(V().fromBufferAttribute(lMesh.geometry.attributes.position,j)),qb=cMesh.localToWorld(pt.clone());
     const sa=wormSurfaceAt(skin.mesh.geometry,qa.x,qa.z),sb=wormSurfaceAt(skin.mesh.geometry,qb.x,qb.z);
     if(sa!==null&&sb!==null){const ga=qa.y-sa,gb=qb.y-sb;frontSeen++;if(ga<-.02)frontBelow++;if(gb<-.02)frontBodyBelow++;if(ga<-.02&&gb>=-.02){frontNewBelow++;frontNewDetails.push({frame,j,ga,gb,local:V().fromBufferAttribute(lMesh.geometry.attributes.position,j).toArray(),body:pt.toArray()});}
      if(ga-gb<frontWorstDelta){frontWorstDelta=ga-gb;frontWorstDetail={frame,j,ga,gb,local:V().fromBufferAttribute(lMesh.geometry.attributes.position,j).toArray(),body:pt.toArray()};}}
    }
    for(const {mesh,idx} of gear)for(const j of idx){
     const local=V().fromBufferAttribute(mesh.geometry.attributes.position,j),wp=mesh.localToWorld(local.clone()),s=wormSurfaceAt(skin.mesh.geometry,wp.x,wp.z);
     if(s===null)continue;const gap=wp.y-s;checkedGear++;if(gap<minGap){minGap=gap;closest={frame,mesh:mesh.name,j,local:local.toArray()};}if(gap<0)below++;
     const s0=byMesh[mesh.name]??={n:0,below:0,min:Infinity,j:null,local:null};
     s0.n++;if(gap<0)s0.below++;if(gap<s0.min){s0.min=gap;s0.j=j;s0.local=local.toArray();}
    }
   }
   for(const side of [-1,1]){
    const old=a.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh),now=b.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
    const first=14*25*3;
    for(const k of ['position','normal','color'])assert.deepEqual(now.geometry.attributes[k].array.slice(first),old.geometry.attributes[k].array.slice(first));
    if(frame%24===0){
     for(let row=0;row<=12;row+=2)for(const col of [0,6,12,18,24]){
      const i=row*25+col,pa=old.localToWorld(V().fromBufferAttribute(old.geometry.attributes.position,i)),pb=now.localToWorld(V().fromBufferAttribute(now.geometry.attributes.position,i));
      const xa=wormSurfaceAt(skin.mesh.geometry,pa.x,pa.z),xb=wormSurfaceAt(skin.mesh.geometry,pb.x,pb.z);
      if(xa!==null&&xb!==null){const ga=pa.y-xa,gb=pb.y-xb;upperClear++;upperMinA=Math.min(upperMinA,ga);upperMinB=Math.min(upperMinB,gb);if(ga<-.02)upperBelowA++;if(gb<-.02)upperBelowB++;if(ga>=-.02&&gb<-.02)upperNewBelow++;}
     }
     const ar=a.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' cloth')),br=b.group.getObjectByName('Articulated hook arm '+side).children.find(o=>o.isMesh&&o.name.endsWith(' cloth'));
     for(let i=0;i<ar.geometry.attributes.position.count;i+=45){
      const pa=ar.localToWorld(V().fromBufferAttribute(ar.geometry.attributes.position,i)),pb=br.localToWorld(V().fromBufferAttribute(br.geometry.attributes.position,i));
      const xa=wormSurfaceAt(skin.mesh.geometry,pa.x,pa.z),xb=wormSurfaceAt(skin.mesh.geometry,pb.x,pb.z);
      if(xa!==null&&xb!==null){const ga=pa.y-xa,gb=pb.y-xb;armMinA=Math.min(armMinA,ga);armMinB=Math.min(armMinB,gb);if(ga<-.02)armBelowA++;if(gb<-.02)armBelowB++;}
     }
    }
    for(const j of [25*14,25*14+12,25*14+24,25*21,25*21+12,25*21+24,25*28,25*28+12,25*28+24]){
     const pa=old.localToWorld(V().fromBufferAttribute(old.geometry.attributes.position,j)),pb=now.localToWorld(V().fromBufferAttribute(now.geometry.attributes.position,j));
     assert.deepEqual(pa.toArray(),pb.toArray());if(wormSurfaceAt(skin.mesh.geometry,pb.x,pb.z)!==null)cloth++;lowerPoints++;
    }
   }
  }
  assert.equal(frames,143);assert.equal(hooks,286);assert.equal(feet,284);assert.equal(cloth,2574);assert.equal(hidden,17);
  console.log('SM-050 route clearance',{frames,hooks,feet,cloth,hidden,checkedGear,minGap,below,closest,byMesh,lowerPoints,upperClear,upperBelowA,upperBelowB,upperMinA,upperMinB,upperNewBelow,armBelowA,armBelowB,armMinA,armMinB,frontSeen,frontBelow,frontBodyBelow,frontNewBelow,frontWorstDelta,frontWorstDetail,frontNewDetails});
  assert.ok(checkedGear>1500&&below===0&&minGap>0,'new visible rear load-bearing gear remains above sampled worm skin');
  assert.ok(upperClear>900&&upperBelowB<=upperBelowA&&upperNewBelow===0,'reshaped upper cloth does not add sampled penetration');
  assert.ok(armBelowB<=armBelowA,'tailored sleeves retain sampled shell clearance');
  assert.ok(frontSeen>400&&frontNewBelow===0&&frontWorstDelta>-.025,'front strap adds no sampled shell intrusion and remains close to underlying torso clearance');
 }finally{a.dispose();b.dispose();skin.dispose();}
});
