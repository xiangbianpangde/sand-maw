import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {cinematicChaseProfile} from '../src/camera-framing.js';
import {createGame,updateGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';
import {createRiderV3} from '../src/rider-v3.js';
import {terrainHeight as H} from '../src/terrain.js';

const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
const damp=(dt,k)=>1-Math.exp(-Math.max(0,dt)*k);
const ang=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const oldProfile=(_aspect,speed)=>({follow:Math.max(2.26,2.34+Math.min(.28,Math.max(0,speed-12)*.017)),lift:1.62});

test('wide chase has a bounded continuous follow/lift while portrait, square and fully submerged views retain the original profile',()=>{
 for(const aspect of [390/844,.95,1,1.1,1.25,1363/936,16/9])for(const speed of [0,12,18,100])for(const dive of [0,.25,.5,.75,1]){
  const old=oldProfile(aspect,speed),next=cinematicChaseProfile(aspect,speed,dive);
  assert.ok(next.follow>=old.follow&&next.follow<=old.follow+.380001);
  assert.ok(next.lift<=1.62&&next.lift>=1.26-1e-9);
  if(aspect<=1||dive===1)assert.deepEqual(next,old);
  if(aspect>=1.25&&dive===0){assert.ok(Math.abs(next.follow-old.follow-.38)<1e-9);assert.ok(Math.abs(next.lift-1.26)<1e-9);}
 }
 const small=cinematicChaseProfile(1.5,20,0,1),growing=cinematicChaseProfile(1.5,20,0,1.875),large=cinematicChaseProfile(1.5,20,0,2.25);
 assert.deepEqual(large,oldProfile(1.5,20));assert.ok(small.lift<growing.lift&&growing.lift<large.lift&&small.follow>growing.follow&&growing.follow>large.follow);
 for(const a of [1,1.25]){const before=cinematicChaseProfile(a-.0001,20,0),after=cinematicChaseProfile(a+.0001,20,0);assert.ok(Math.abs(after.follow-before.follow)<1e-6&&Math.abs(after.lift-before.lift)<1e-6);}
});

function fixedPose(shot){
 const state=createGame({seed:14261226});state.status='playing';
 let bank=0,heading=0,range=1,anchorX=0,anchorZ=0,elapsed=0,shake=0,initial=false,ride=null;
 function sample(dt,events){
  const p=state.player,body=p.body,target=Math.max(1.25,p.size*1.6);
  elapsed+=dt;let i=1,d=0,f=1;
  for(;i<body.length-1;i++){
   const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);
   if(d+seg>=target){f=clamp((target-d)/Math.max(.001,seg),0,1);break;}d+=seg;
  }
  const a=body[i-1],b=body[i],x=mix(a.x,b.x,f),z=mix(a.z,b.z,f),depth=mix(a.diveDepth||0,b.diveDepth||0,f),direction=Math.atan2(a.z-b.z,a.x-b.x),ground=H(x,z);
  const lift=Math.min(.18,p.size*.13)*(1-.4*Math.min(1,Math.abs(bank)/.65));
  const y=ground+p.size*1.01+lift-depth+Math.max(0,p.jumpHeight||0)*Math.pow(1-(i-1+f)/Math.max(1,body.length-1),1.55);
  bank=mix(bank,clamp((p.driftAngle||p.tailSlip||0)*(p.drifting?.66:.45),-.78,.78),.28);
  ride={x,y,z,depth,direction,ground,visible:y+1.85>ground};
  if(!initial){heading=p.angle;anchorX=p.x;anchorZ=p.z;range=clamp(p.size,1,4.5);initial=true;}
  heading+=ang(heading,p.angle+clamp(p.driftAngle||0,-.8,.8)*.28)*damp(dt,3.2);
  range=mix(range,clamp(p.size,1,4.8),damp(dt,2.1));anchorX=mix(anchorX,p.x,damp(dt,8.5));anchorZ=mix(anchorZ,p.z,damp(dt,8.5));
  for(const e of events||[])if(e.id===p.id||Math.hypot((e.x||0)-p.x,(e.z||0)-p.z)<3){
   if(['eat','jump','dive-enter','dive-surface'].includes(e.type))shake=Math.max(shake,e.type==='jump'?.20:.13);
  }
  shake*=Math.exp(-dt*7.2);
 }
 const steps={tracked:150,drift:150,surge:138,dive:192,emerge:270}[shot];
 sample(1/60,[]);let events=[];
 for(let i=0;i<steps;i++){
  updateGame(state,shot==='tracked'?{}:shot==='drift'?{drift:i>=30,steer:i>=30?.9:0}:shot==='surge'?{boost:i>=30}:{dive:i>=60&&i<192},1/60);
  events.push(...state.events);if(i%6===5){sample(.1,events);events=[];}
 }
 sample(1/60,events);
 const p=state.player,body=createWormV3(p,{own:true,quality:'high'}),rider=createRiderV3(),mount=new THREE.Group();
 body.update(p,H,1/60);mount.add(rider.group);mount.position.set(ride.x,ride.y,ride.z);mount.rotation.set(0,-ride.direction,0,'YXZ');mount.rotateX(bank);
 rider.update({bank,time:elapsed,drifting:p.drifting,airborne:p.airborne,boosting:p.boosting,diving:p.diving});if(ride.visible)rider.anchorToWorm(body.mesh);
 mount.updateMatrixWorld(true);body.mesh.updateMatrixWorld(true);
 function measure(w,h,profile){
  const portrait=w<h,fx=Math.cos(heading),fz=Math.sin(heading),dive=clamp(Math.max((p.diveProgress||0)*.85,ride.depth/Math.max(2.8,range*2+2.8)),0,1);
  const {follow,lift}=profile(w/h,p.speed,dive,Math.max(range,p.size)),back=Math.max(1.25,range*1.6)+follow*(portrait?1.17:1),fd=follow+4.2*dive,side=clamp(p.driftAngle||0,-1,1)*.62;
  const camera=new THREE.PerspectiveCamera(w/h<.95?64:58,w/h,.12,450);
  camera.position.set(ride.x-fx*fd*(portrait?1.17:1)-fz*side,mix(ride.y+lift,ride.ground+range*.85+4.1,dive),ride.z-fz*fd*(portrait?1.17:1)+fx*side);
  camera.position.y=Math.max(camera.position.y,H(camera.position.x,camera.position.z)+1.35);
  const look=new THREE.Vector3(mix(anchorX+fx*12,p.x+fx*1.7,dive),mix(camera.position.y-(back+12)*.22+clamp((p.terrainSlope||0)*1.4,-.6,.6),H(p.x+fx*1.7,p.z+fz*1.7)+.25,dive),mix(anchorZ+fz*12,p.z+fz*1.7,dive));
  camera.position.y=Math.max(camera.position.y,H(camera.position.x,camera.position.z)+1.22);
  if(shake>.003){camera.position.y+=Math.sin(elapsed*57)*shake;camera.position.x+=Math.cos(elapsed*41)*shake*.35;}
  camera.lookAt(look);camera.rotateZ(clamp(-p.driftAngle*.15,-.15,.15));camera.updateMatrixWorld(true);
  const head=mount.localToWorld(new THREE.Vector3(.09,1.18,0)).project(camera),feet=mount.localToWorld(new THREE.Vector3(-.22,.02,0)).project(camera);
  let min=Infinity,max=-Infinity;const v=new THREE.Vector3();
  if(ride.visible)rider.group.traverse(o=>{if(o.isMesh){const pos=o.geometry.attributes.position;for(let i=0;i<pos.count;i++){v.fromBufferAttribute(pos,i).applyMatrix4(o.matrixWorld).project(camera);if(v.z>=-1&&v.z<=1){min=Math.min(min,(1-v.y)*.5);max=Math.max(max,(1-v.y)*.5);}}}});
  // Ray/triangle visibility estimate, not a GPU pixel measurement. The actual
  // worm mesh and heightfield are used. The final visual gate is browser A/B.
  const ray=new THREE.Raycaster(),mouse=new THREE.Vector2(),rows=[.95,.99];
  const cover=rows.map(row=>{let count=0;for(let i=0;i<31;i++){mouse.set((i+.5)/31*2-1,1-2*row);ray.setFromCamera(mouse,camera);const hit=ray.intersectObject(body.mesh,false)[0];if(hit&&hit.point.y>=H(hit.point.x,hit.point.z))count++;}return count/31;});
  return {proxy:Math.abs(feet.y-head.y)*.5,top:min,bottom:max,cover,clear:camera.position.y-H(camera.position.x,camera.position.z),pose:[...camera.position.toArray(),...camera.quaternion.toArray()]};
 }
 return {measure,dispose:()=>{rider.dispose();body.dispose();}};
}

test('deterministic actual geometry: lower wide chase improves foreground shell and straight rider scale without cropping the hard drift',()=>{
 for(const shot of ['tracked','drift','surge','emerge']){
  const scene=fixedPose(shot);try{
   const a=scene.measure(1363,936,oldProfile),b=scene.measure(1363,936,cinematicChaseProfile);
   assert.ok(b.clear>1.2&&b.top>0&&b.bottom<1);
   assert.ok(b.cover[1]>=a.cover[1]);
   if(shot==='tracked'){assert.ok(b.proxy>=.35&&b.proxy<=.4);assert.ok(b.cover[0]>=.85&&b.cover[1]>=.90);}
   if(shot==='drift'){assert.ok(a.bottom>1&&b.bottom<.9);}
   console.log('SM-021 CPU geometry projection',shot,{old:{proxy:a.proxy,bottom:a.bottom,cover:a.cover},candidate:{proxy:b.proxy,bottom:b.bottom,cover:b.cover,clear:b.clear}});
  }finally{scene.dispose();}
 }
 const dive=fixedPose('dive');try{
  const a=dive.measure(1363,936,oldProfile),b=dive.measure(1363,936,cinematicChaseProfile);
  assert.deepEqual(a.pose,b.pose);assert.ok(b.clear>1.3&&b.cover.every(v=>v===0));
 }finally{dive.dispose();}
});
