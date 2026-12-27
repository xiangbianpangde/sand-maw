import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {surfaceDustPlan} from '../src/dust-emission.js';
import {createDesertV3} from '../src/desert-v3.js';
const w=(vz=0,extra={})=>({angle:0,vx:10,vz,speed:Math.hypot(10,vz),tailSlip:Math.atan2(vz,10),drifting:true,...extra});

test('actual velocity and tail tangent give exactly mirrored directional plans',()=>{
  let bias=0,outside=0,inside=0;
  for(let i=0;i<80;i++){
    const a=surfaceDustPlan(w(18),true,i),b=surfaceDustPlan(w(-18),true,i);
    assert.equal(a.sideSign,1);assert.equal(b.sideSign,-1);assert.equal(a.bias,b.bias);
    assert.equal(a.force,b.force);assert.equal(a.head.length,b.head.length);
    for(let j=0;j<a.head.length;j++){
      const l=a.head[j],r=b.head[j];assert.equal(l.side,-r.side);assert.equal(l.rear,r.rear);assert.equal(l.lat,r.lat);
      assert.equal(l.radius,r.radius);assert.ok(Math.abs(l.axis+r.axis)<1e-12);
      if(l.side===1)outside++;else inside++;
    }
    if(a.tail){assert.equal(a.tail.side,-b.tail.side);assert.ok(Math.abs(a.tail.axis+b.tail.axis)<1e-12);}
    bias+=a.bias;
  }
  assert.ok(outside>inside*1.7);assert.ok(bias/80>.65);
  // Rotation of the entire pose cannot change the selected side or force.
  const a=surfaceDustPlan(w(18),true,11),theta=1.3;
  const b=surfaceDustPlan(w(18,{angle:theta,vx:10*Math.cos(theta)-18*Math.sin(theta),vz:10*Math.sin(theta)+18*Math.cos(theta)}),true,11);
  assert.equal(a.sideSign,b.sideSign);assert.ok(Math.abs(a.bias-b.bias)<1e-12);assert.ok(Math.abs(a.force-b.force)<1e-12);
});

test('count/individual lifetime strength and summed billboard area never exceed legacy surface budget',()=>{
  for(const hero of [false,true])for(const drifting of [false,true])for(const boosting of [false,true])for(const speed of [0,1,8,15,20,40,80])for(const phi of [-1.4,-.5,0,.5,1.4])for(let tick=0;tick<12;tick++){
    const strong=drifting||boosting,oldHead=strong&&hero?4:2,oldForce=strong?2.4:.72;
    const p=surfaceDustPlan({angle:0,vx:speed*Math.cos(phi),vz:speed*Math.sin(phi),tailSlip:phi,drifting,boosting},hero,tick);
    assert.ok(p.head.length<=oldHead);assert.ok(p.force<=oldForce+1e-10&&p.force>=0);
    const maxArea=2*(strong?1.8:1.35)**2+(strong&&hero?2*1.7**2:0)+(hero?1.8**2:0);
    const area=p.head.reduce((sum,d)=>sum+d.radius*d.radius,0)+(p.tail?p.tail.radius**2:0);
    assert.ok(area<=maxArea+1e-10);
    if(p.tail)assert.ok(hero&&p.tail.force<=oldForce*.77+1e-10);
    if(speed===0)assert.equal(p.head.length,0);
  }
  const cruise=Array.from({length:100},(_,i)=>surfaceDustPlan({vx:20,vz:0,angle:0,tailSlip:0},true,i));
  const count=cruise.reduce((s,p)=>s+p.head.length+(p.tail?1:0),0);
  assert.ok(count<.75*300); // old hero: exactly 3 each tick
  for(const speed of [20,10,50/7,2]){
    const sides=Array.from({length:120},(_,i)=>surfaceDustPlan({vx:speed,vz:0,angle:0,tailSlip:0},true,i)).flatMap(p=>p.head.map(d=>d.side));
    assert.ok(Math.abs(sides.reduce((a,b)=>a+b,0))<=1,`neutral bias at ${speed}`);
  }
});

function cloudFixture(vz,strong=true){
  const scene=new THREE.Scene(),d=createDesertV3({scene,worldSize:192,terrainHeight:()=>0});
  const hero={id:'p',alive:true,x:0,z:0,size:1,angle:0,vx:strong?10:20,vz,tailSlip:Math.atan2(vz,10),drifting:strong,diveProgress:0,diveState:'surface',body:Array.from({length:6},(_,i)=>({x:-i,z:0}))};
  const state={player:hero,worms:[hero],elapsed:.2,status:'playing',events:[]};
  for(let i=0;i<45;i++){state.elapsed+=.04;d.update(state,null,.04);}
  const cloud=d.group.children.find(x=>x.name==='v3-sand-dust-volume');
  const centers=cloud.geometry.attributes.aCenter.array,n=cloud.geometry.instanceCount;
  let z=0;for(let i=0;i<n;i++)z+=centers[i*3+2];
  const result={mean:z/Math.max(1,n),n,max:centers.length/3,grainCapacity:d.group.children.find(x=>x.isPoints).geometry.attributes.position.count,grains:d.metrics().activeSpray,children:d.group.children.length};d.dispose();return result;
}

test('real locked HIGH desert puff buffers visibly bias opposite directions, with cruise reduction and unchanged pool',()=>{
  const left=cloudFixture(18),right=cloudFixture(-18),cruise=cloudFixture(0,false);
  assert.ok(left.mean>.35,`left mean ${left.mean}`);assert.ok(right.mean<-.35,`right mean ${right.mean}`);
  assert.ok(left.mean-right.mean>1);
  assert.ok(cruise.n<Math.min(left.n,right.n));
  for(const p of [left,right,cruise]){assert.equal(p.max,520);assert.equal(p.grainCapacity,520*2+420);assert.ok(p.n<=520);assert.equal(p.grains,0);assert.equal(p.children,left.children);}
});

test('different surface emission quotas preserve later physical dive-spray random stream exactly',()=>{
  function fixture(vx,vz){
    const desert=createDesertV3({scene:new THREE.Scene(),terrainHeight:()=>0,worldSize:192});
    const hero={id:'p',alive:true,x:0,z:0,size:2,angle:0,vx,vz,tailSlip:Math.atan2(vz,vx),drifting:true,diveState:'surface',diveProgress:0,body:Array.from({length:6},(_,i)=>({x:-i,z:0}))};
    const s={player:hero,worms:[hero],elapsed:.2,status:'playing',events:[]};
    const step=()=>{s.elapsed+=.04;desert.update(s,null,.04);};
    for(let i=0;i<30;i++)step();
    const before=desert.metrics().dustBillboards;
    Object.assign(hero,{vx:20,vz:0,tailSlip:0,drifting:false,diveState:'entering',diveProgress:.22,diveDepth:.8});
    s.events=[{type:'dive-enter',id:'p',x:0,z:0}];step();s.events=[];
    const n=desert.metrics().activeSpray,g=desert.group.children.find(x=>x.isPoints).geometry,end=g.drawRange.count,start=end-n;
    const result={n,before,pos:g.attributes.position.array.slice(start*3,end*3),alpha:g.attributes.aOpacity.array.slice(start,end)};
    desert.dispose();return result;
  }
  const a=fixture(10,18),b=fixture(1,0);
  assert.ok(a.before>b.before&&a.n>0,'different surface emit rates and real dive spray');
  assert.equal(a.n,b.n);assert.deepEqual(a.pos,b.pos);assert.deepEqual(a.alpha,b.alpha);
});
