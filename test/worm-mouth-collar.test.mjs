import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {createMawCollarGeometry,MAW_RADIAL_SEGMENTS,mawHideUV} from '../src/worm-mouth.js';
import {cinematicHeadGeometry} from '../src/visual.js';

const vec=(a,i)=>new THREE.Vector3().fromBufferAttribute(a,i);
const near=(a,b,t=.000001)=>Math.abs(a-b)<t;
test('SM-047 original dry hide cuff uses exact former rim lattice and continuous angular/texture seam',()=>{
 const g=createMawCollarGeometry(),old=new THREE.TorusGeometry(.79,.16,8,24);
 try{
  const p=g.attributes.position,n=g.attributes.normal,c=g.attributes.color,u=g.attributes.uv;
  const rows=p.count/(MAW_RADIAL_SEGMENTS+1);assert.equal(rows,9);
  assert.equal(g.index.count,old.index.count);
  assert.equal(p.count,old.attributes.position.count);
  assert.equal(g.index.count/3,384);
  let minArea=Infinity,range=[Infinity,-Infinity],minNormal=Infinity,maxNormal=0,minDot=Infinity;
  for(let j=0;j<g.index.count;j+=3){
   const a=vec(p,g.index.getX(j)),b=vec(p,g.index.getX(j+1)),d=vec(p,g.index.getX(j+2));
   const area=b.sub(a).cross(d.sub(a)).length()*.5;
   minArea=Math.min(minArea,area);
  }
  for(let k=0;k<p.count;k++){
   const normal=vec(n,k),pos=vec(p,k);assert.ok(Number.isFinite(pos.length()+normal.length()+u.getX(k)+u.getY(k)));
   const len=normal.length();minNormal=Math.min(minNormal,len);maxNormal=Math.max(maxNormal,len);
   assert.ok(len>.9999&&len<1.0001);
   assert.ok(c.getX(k)>=.35&&c.getX(k)<1);
   range=[Math.min(range[0],c.getX(k)),Math.max(range[1],c.getX(k))];
   if(k%rows<4)minDot=Math.min(minDot,normal.dot(new THREE.Vector3(0,pos.y,pos.z).normalize()));
  }
  assert.ok(minArea>1e-5,'no collapsed faces');
  assert.ok(range[1]-range[0]>.48,'interior only receives darker gradient, outer remains hide');
  assert.ok(minDot>.3,'outer collar normals point outward, not into throat');
  for(let i=0;i<rows;i++){
   const k=MAW_RADIAL_SEGMENTS*rows+i;
   assert.ok(vec(p,i).equals(vec(p,k)));
   assert.ok(vec(n,i).equals(vec(n,k)));
   assert.ok(vec(c,i).equals(vec(c,k)));
   assert.equal(u.getX(k),u.getX(i));
   assert.equal(u.getY(k)-u.getY(i),1);
  }
  console.log('SM047 static lattice',{vertices:p.count,tris:g.index.count/3,minArea,minNormal,maxNormal,minDot,range});
 }finally{g.dispose();old.dispose();}
});
test('SM-047 rolled root overlaps actual head shell at both original attack opening states; inner wall reaches throat disk',()=>{
 const g=createMawCollarGeometry(),head=cinematicHeadGeometry(),mat=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(head,mat),ray=new THREE.Raycaster();
 try{
  mesh.updateMatrixWorld(true);
  const p=g.attributes.position,rows=9;let buried=Infinity,throat=Infinity,shoulder=-Infinity;
  function radiusAt(x,y,z){
   const d=new THREE.Vector3(0,y,z).normalize();
   // Ray from central axis out to the genuine triangulated shell surface.
   ray.set(new THREE.Vector3(x,0,0),d);
   const h=ray.intersectObject(mesh,false);
   assert.ok(h.length>0,'shell covers this cuff sample');
   return h[0].distance;
  }
  for(const scale of [1,1.15])for(let j=0;j<MAW_RADIAL_SEGMENTS;j++){
   const root=j*rows,rr=vec(p,root),r=Math.hypot(rr.y,rr.z)*scale;
   const sr=radiusAt(rr.x+.77,rr.y,rr.z);buried=Math.min(buried,sr-r);
   const ext=vec(p,root+2),exR=Math.hypot(ext.y,ext.z)*scale;
   shoulder=Math.max(shoulder,exR-radiusAt(ext.x+.77,ext.y,ext.z));
   const inside=vec(p,root+8);throat=Math.min(throat,.657*scale-Math.hypot(inside.y,inside.z)*scale);
   assert.ok(near(inside.x+.77,.73));
   const uv=g.attributes.uv,outer=mawHideUV(rr.x+.77,j/MAW_RADIAL_SEGMENTS);
   assert.ok(near(uv.getX(root),outer[0])&&near(uv.getY(root),outer[1]),'same longitudinal hide projection at rear root');
  }
  assert.ok(buried>.008,'every rear root still hidden at maximum 1.15 attack');
  assert.ok(shoulder>.02,'visible cuff actually rolls beyond head shell');
  assert.ok(throat>.019,'inner opening overlaps recessed disk across both attack states');
  console.log('SM047 actual static shell overlap',{minBuriedRear:buried,maxShoulderRelief:shoulder,minThroatOverlap:throat});
 }finally{head.dispose();g.dispose();mat.dispose();}
});

test('SM-047 anterior shell and cuff use the body-like longitudinal U axis and periodic circumferential V',()=>{
 const head=cinematicHeadGeometry(),g=createMawCollarGeometry();
 try{
  const hp=head.attributes.position,hu=head.attributes.uv;
  for(let i=0;i<hp.count;i++){
   const expected=mawHideUV(hp.getX(i),hu.getY(i)-.25);
   assert.ok(near(hu.getX(i),expected[0])&&near(hu.getY(i),expected[1]),'actual shell uses shared hide coordinate projection');
  }
  const a=mawHideUV(-.8,.31),b=mawHideUV(.4,.31),c=mawHideUV(-.8,1.31);
  assert.ok(a[0]-b[0]>.30,'axial hide follows length, not around circumference');
  assert.ok(near(a[0],c[0])&&near(c[1]-a[1],1),'periodic seam');
 }finally{head.dispose();g.dispose();}
});

test('SM-047 all twelve original ivory tooth bases are physically embedded in the rolled cuff in both opening states',()=>{
 const g=createMawCollarGeometry(),m=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(g,m),ray=new THREE.Raycaster();
 try{
  let minMargin=Infinity;
  // Original ConeGeometry height .31, tip points along (.4,-c,-s),
  // center x=.86,r=.66. Its base center is half height opposite the tip.
  const unit=1/Math.hypot(.4,1),x=.86-.155*.4*unit-.77,radius=.66+.155*unit;
  for(const scale of [1,1.15]){
   mesh.scale.set(1,scale,scale);mesh.updateMatrixWorld(true);
   for(let j=0;j<12;j++){
    const a=j/12*Math.PI*2;
    ray.set(new THREE.Vector3(x,0,0),new THREE.Vector3(0,Math.cos(a),Math.sin(a)));
    const hit=ray.intersectObject(mesh,false).map(h=>h.distance).sort((a,b)=>a-b);
    assert.ok(hit.length>=2,'both inner and outer surfaces support tooth root');
    const r=radius*scale,margin=Math.min(r-hit[0],hit.at(-1)-r);
    minMargin=Math.min(minMargin,margin);
    assert.ok(margin>.015,'base center is embedded between tissue walls');
   }
  }
  console.log('SM047 minimum root center tissue margin',minMargin);
 }finally{g.dispose();m.dispose();}
});

test('SM-047 R2 complete real tooth base caps and near-root cone faces cannot break through the exterior cuff',()=>{
 const g=createMawCollarGeometry(),m=new THREE.MeshBasicMaterial({side:THREE.DoubleSide}),mesh=new THREE.Mesh(g,m),ray=new THREE.Raycaster(),cone=new THREE.ConeGeometry(.086,.31,4),Y=new THREE.Vector3(0,1,0);
 try{
  let margin=Infinity,checks=0,tipCount=0;
  const cp=cone.attributes.position,idx=cone.index;
  // Sample the true indexed old cone triangles, including caps, corners,
  // midpoints, and near-root side faces. The actual inward tip may be
  // visible in the dark aperture, but no point can cross the outside wall.
  for(const scale of [1,1.15]){
   mesh.scale.set(1,scale,scale);mesh.updateMatrixWorld(true);
   for(let j=0;j<12;j++){
    const a=j/12*Math.PI*2,c=Math.cos(a),s=Math.sin(a);
    const q=new THREE.Quaternion().setFromUnitVectors(Y,new THREE.Vector3(.4,-c,-s).normalize());
    for(let k=0;k<idx.count;k+=3){
     const v0=vec(cp,idx.getX(k)),v1=vec(cp,idx.getX(k+1)),v2=vec(cp,idx.getX(k+2));
     for(let u=0;u<=8;u++)for(let v=0;v<=8-u;v++){
      const local=v0.clone().multiplyScalar(1-(u+v)/8).addScaledVector(v1,u/8).addScaledVector(v2,v/8);
      // Front-most tips intentionally project into the dark opening; their
      // radius is well inside the .62r aperture.
      const p=local.clone().applyQuaternion(q).add(new THREE.Vector3(.86-.77,c*.66,s*.66));p.y*=scale;p.z*=scale;
      const r=Math.hypot(p.y,p.z);
      ray.set(new THREE.Vector3(p.x,0,0),new THREE.Vector3(0,p.y,p.z).normalize());
      const hit=ray.intersectObject(mesh,false).map(h=>h.distance).sort((a,b)=>a-b);
      if(r<=.615*scale){tipCount++;continue;}
      assert.ok(hit.length>0,'outer lip covers every near-root location');
      const outside=hit.at(-1)-r;checks++;margin=Math.min(margin,outside);
      assert.ok(outside>.002,'actual cone surface outside lip, margin '+outside);
     }
    }
   }
  }
  assert.ok(checks>1000&&tipCount>0,'full tooth surface and inward tips both tested');
  console.log('SM047 R2 complete actual cone surface coverage',{checks,tipCount,minExteriorMargin:margin});
 }finally{g.dispose();m.dispose();cone.dispose();}
});
