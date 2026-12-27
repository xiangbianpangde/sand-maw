import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createRiderV3,wormSurfaceAt} from '../src/rider-v3.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {terrainHeight} from '../src/terrain.js';
const meshList=r=>{const m=[];r.group.traverse(o=>{if(o.isMesh)m.push(o);});return m;};
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
test('SM-026 original tailored hood, garment folds and dye preserve indexed geometry and material budget',()=>{
  const a=createRiderV3({fineModel:false}),b=createRiderV3({tailoredApparel:false});
  try{
    const A=meshList(a),B=meshList(b),ma=a.getRiderMetrics(),mb=b.getRiderMetrics();
    assert.equal(mb.triangles,86300);assert.equal(mb.triangles,ma.triangles);
    assert.equal(mb.meshes,24);assert.equal(mb.meshes,ma.meshes);
    assert.equal(ma.assetMapsLoaded,mb.assetMapsLoaded);
    let changedPos=0,changedColor=0,vertices=0,oldVertices=0,commonVertices=0,rebuilt=0,maxMove=0,minColor=Infinity,maxColor=-Infinity;
    for(let i=0;i<A.length;i++){
      const ao=A[i],bo=B[i],ag=ao.geometry,bg=bo.geometry;
      assert.equal(ao.name,bo.name);assert.equal(ao.material.name,bo.material.name);
      assert.equal(ao.material.type,bo.material.type);
      assert.equal(ao.castShadow,bo.castShadow);assert.equal(ao.receiveShadow,bo.receiveShadow);
      assert.equal(bg.index.count,ag.index.count);
      const changedTopology=bg.attributes.position.count!==ag.attributes.position.count;
      oldVertices+=ag.attributes.position.count;
      if(changedTopology){
        // One original cloth batch contains the reconstructed open hood and
        // continuous scarf. No new material batch or triangle budget.
        assert.equal(bo.name,'body & boots cloth');rebuilt++;
        assert.equal(ag.attributes.position.count-bg.attributes.position.count,166);
        assert.ok(bg.index.array.every(x=>x<bg.attributes.position.count));
      }else{
        assert.deepEqual(bg.index.array,ag.index.array);
        assert.deepEqual(bg.attributes.uv.array,ag.attributes.uv.array);
      }
      assert.ok(ag.boundingBox&&bg.boundingBox&&bg.boundingSphere);
      for(let j=0;j<bg.attributes.position.count;j++){
        const p=new THREE.Vector3().fromBufferAttribute(bg.attributes.position,j);
        if(!changedTopology){
          const ap=new THREE.Vector3().fromBufferAttribute(ag.attributes.position,j),d=p.distanceTo(ap);
          if(d>1e-6)changedPos++;maxMove=Math.max(maxMove,d);commonVertices++;
        }
        vertices++;
        assert.ok(bg.boundingBox.containsPoint(p));
        const n=new THREE.Vector3().fromBufferAttribute(bg.attributes.normal,j);
        assert.ok(Number.isFinite(n.lengthSq()));
        // Rebuilt hood crown normals and the complete candidate surface
        // are finite, including duplicated textile seam vertices.
        assert.ok(Math.abs(n.lengthSq()-1)<1e-4);
        for(let k=0;k<3;k++){
          const v=bg.attributes.color.array[j*3+k],old=ag.attributes.color.array[j*3+k];
          if(!changedTopology&&Math.abs(v-old)>1e-6)changedColor++;
          minColor=Math.min(minColor,v);maxColor=Math.max(maxColor,v);
          assert.ok(Number.isFinite(v)&&v>=0&&v<=1);
        }
      }
      // The physical animated coat panel must not gain contact intrusions
      // from sculpt changes: only its UV edge dye is refined.
      if(ao.name.startsWith('Free coat tail')){
        assert.deepEqual(bg.attributes.position.array,ag.attributes.position.array);
        assert.deepEqual(bg.attributes.normal.array,ag.attributes.normal.array);
      }
    }
    assert.equal(rebuilt,1);assert.equal(oldVertices-vertices,166,'open hood and scarf reduce resident vertices');
    assert.ok(changedPos>5000,'actual limb/face geometry deformation in addition to reconstructed hood/scarf');
    assert.ok(changedColor>commonVertices*2,'dye/wear update changes the surface attributes');
    assert.ok(maxMove<.11,'bounded local limb/deformation sculpt (rider scale not replaced)');
    const hA=ma.max[1]-ma.min[1],hB=mb.max[1]-mb.min[1];
    assert.ok(Math.abs(hA-hB)<.03,'same human-scale silhouette');
    console.log('SM-026 local mesh evidence',{vertices,oldVertices,commonVertices,rebuilt,changedPos,changedColor,maxMove,minColor,maxColor,heightBefore:hA,heightAfter:hB});
  }finally{a.dispose();b.dispose();}
});
test('SM-026 matched actual game route preserves all animated contact anchors, garment clearance, and hidden dive state',()=>{
  const state=createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:1000});state.status='playing';
  const a=createRiderV3({fineModel:false}),b=createRiderV3({tailoredApparel:false}),skin=createWormV3(state.player,{quality:'high',own:true});
  const am=new THREE.Group(),bm=new THREE.Group();am.add(a.group);bm.add(b.group);
  let hooks=0,feet=0,frames=0,hidden=0,bank=0,cloth=0;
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
      if(y+1.85<=ground){hidden++;continue;}
      a.anchorToWorm(skin.mesh);b.anchorToWorm(skin.mesh);
      const ma=a.getRiderMetrics(),mb=b.getRiderMetrics();
      assert.deepEqual(mb.hookContacts,ma.hookContacts);
      assert.deepEqual(mb.footContacts,ma.footContacts);
      for(const c of [...mb.hookContacts,...mb.footContacts])if(c.anchored)assert.ok(c.error<1e-5);
      hooks+=mb.hookContacts.filter(x=>x.anchored).length;feet+=mb.footContacts.filter(x=>x.anchored).length;frames++;
      for(const side of [-1,1]){
        const aa=a.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
        const bb=b.group.getObjectByName('Free coat tail '+side).children.find(o=>o.isMesh);
        for(const i of [0,12,24,25*14,25*14+12,25*14+24,25*28,25*28+12,25*28+24]){
          const pa=aa.localToWorld(new THREE.Vector3().fromBufferAttribute(aa.geometry.attributes.position,i)),pb=bb.localToWorld(new THREE.Vector3().fromBufferAttribute(bb.geometry.attributes.position,i));
          assert.deepEqual(pa.toArray(),pb.toArray());
          if(wormSurfaceAt(skin.mesh.geometry,pb.x,pb.z)!==null)cloth++;
        }
      }
    }
    assert.equal(frames,143);assert.equal(hooks,286);assert.equal(feet,284);assert.equal(cloth,2574);assert.ok(hidden>0);
    console.log('SM-026 matched actual gameplay contacts',{frames,hooks,feet,cloth,hidden});
  }finally{a.dispose();b.dispose();skin.dispose();}
});
