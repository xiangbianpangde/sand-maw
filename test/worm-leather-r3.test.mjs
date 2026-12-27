import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createGame} from '../src/gameplay.js';
import {createWormV3} from '../src/worm-v3.js';

const hash=data=>createHash('sha256').update(data).digest('hex');
function channel(data,c){
 const out=new Float64Array(data.length/4);
 for(let i=0;i<out.length;i++)out[i]=data[i*4+c];
 return out;
}
function stats(a){
 let s=0,sq=0;
 for(const x of a){s+=x;sq+=x*x;}
 return {mean:s/a.length,std:Math.sqrt(Math.max(0,sq/a.length-(s/a.length)**2))};
}
// Torus box filter with linear work, a diagnostic for broad patch edges,
// not a new runtime pass. U/V kernel accounts for the existing atlas aspect.
function smooth(a,W,H,nx,ny){
 const h=new Float64Array(a.length),v=new Float64Array(a.length);
 for(let y=0;y<H;y++){
  let s=0;
  for(let j=-nx;j<=nx;j++)s+=a[y*W+(j+W)%W];
  for(let x=0;x<W;x++){
   h[y*W+x]=s/(2*nx+1);
   s+=a[y*W+(x+nx+1)%W]-a[y*W+(x-nx+W)%W];
  }
 }
 for(let x=0;x<W;x++){
  let s=0;
  for(let j=-ny;j<=ny;j++)s+=h[((j+H)%H)*W+x];
  for(let y=0;y<H;y++){
   v[y*W+x]=s/(2*ny+1);
   s+=h[((y+ny+1)%H)*W+x]-h[((y-ny+H)%H)*W+x];
  }
 }
 return v;
}

test('SM-038 original continuous leather lowers repeated annular pigment and macro normal/edge proxies without losing fine dry relief',()=>{
 const w=createGame({seed:14261226}).player,v=createWormV3(w,{own:true,quality:'high'});
 try{
  const m=v.mesh.material,{width:W,height:H,data}=m.map.image;
  assert.equal(W,1024);assert.equal(H,512);
  const red=channel(data,0),lum=stats(red),cols=new Float64Array(W);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)cols[x]+=red[y*W+x]/H;
  let re=0,im=0,cv=0;
  for(let x=0;x<W;x++){
   const b=cols[x]-lum.mean,a=x/W*2*Math.PI*6;
   re+=b*Math.cos(a)/W;im+=b*Math.sin(a)/W;cv+=b*b/W;
  }
  const amplitude=2*Math.hypot(re,im),columnFraction=Math.sqrt(cv)/lum.std;
  // Exact public V8.0 fallback reference: annular sine amplitude 15.865,
  // column fraction .6424, smooth directional macro-edge P95 7.209/255.
  assert.ok(amplitude<15.3&&columnFraction<.615,'less full-width periodic annular pigment, not a frozen uniform texture');
  assert.ok(lum.std>20,'weathering variation retained');
  const b=smooth(red,W,H,6,3);let above=0;
  for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const q=b[y*W+x];
   if(Math.abs(b[y*W+(x+4)%W]-q)>6.8)above++;
   if(Math.abs(b[((y+2)%H)*W+x]-q)>6.8)above++;
  }
  assert.ok(above/(2*W*H)<.05,'macro albedo edge P95 softer than V8.0 baseline');
  const norm=m.normalMap.image.data,rx=channel(norm,0),ry=channel(norm,1);
  for(let i=0;i<rx.length;i++){rx[i]-=127.5;ry[i]-=127.5;}
  const mx=smooth(rx,W,H,6,3),my=smooth(ry,W,H,6,3);
  let macro=0,effective=0;
  for(let i=0;i<rx.length;i++){
   macro+=mx[i]*mx[i]+my[i]*my[i];
   effective+=(rx[i]*m.normalScale.x)**2+(ry[i]*m.normalScale.y)**2;
  }
  const macroRms=Math.sqrt(macro/rx.length),effectiveRms=Math.sqrt(effective/rx.length);
  // V8.0 macro slope RMS6.267, effective normal XY RMS18.609.
  assert.ok(macroRms<5.9&&effectiveRms<16.2,'softer large-scale relief and material normal strength');
  assert.ok(stats(rx).std>10,'fine red tangent relief still meets prior SM003 gate');
  const rough=stats(channel(m.roughnessMap.image.data,0));
  assert.ok(rough.mean>235&&rough.std>6,'dry locally varied roughness retained');assert.ok(m.specularIntensity<.42&&m.clearcoat===0&&m.metalness===0);
  console.log('SM-038 fallback texture evidence (not rendered art)',{amplitude,columnFraction,aboveMacroEdge:above/(2*W*H),macroRms,effectiveRms,rough});
 }finally{v.dispose();}
});

test('SM-038 R3 map synthesis is deterministic, same shared resource count and no additional raster allocation per creature',()=>{
 const g=createGame({seed:14261226}),w=g.player,other=g.worms.find(x=>x.ai);
 const a=createWormV3(w,{own:true,quality:'high'}),b=createWormV3(other,{quality:'high'});
 const maps=['map','normalMap','roughnessMap'],fingerprints=[];
 try {
  for(const k of maps){
   const t=a.mesh.material[k];assert.equal(t,b.mesh.material[k]);assert.equal(t.image.data.length,1024*512*4);
   assert.ok(t.generateMipmaps);assert.equal(t.anisotropy,8);
   fingerprints.push(hash(t.image.data));
  }
 } finally{a.dispose();b.dispose();}
 const c=createWormV3(w,{own:true,quality:'high'});
 try{assert.deepEqual(maps.map(k=>hash(c.mesh.material[k].image.data)),fingerprints,'same generator deterministically re-creates bytes');}
 finally{c.dispose();}
});
