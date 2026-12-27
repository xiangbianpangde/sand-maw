import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createGrooveLifetime,GROOVE_HOLD,GROOVE_END} from '../src/groove-lifetime.js';

const smooth=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};
function baselinePixel(d){
  const cut=1-smooth(.36,1.06,d);
  const berm=.86*smooth(.82,1.17,d)*(1-smooth(1.17,1.77,d));
  return [Math.round(berm*255*(1-cut)),Math.round(cut*255)];
}
const pixel=(a,i)=>Array.from(a.bytes.subarray(i*4,i*4+4));
const shape=createGrooveLifetime(1);
function candidatePixel(d){shape.reset();shape.stampTrench(0,d);return pixel(shape,0);}
const oldHeight=d=>{const [r,g]=baselinePixel(d);return(-.62*g+.31*r)/255;};
const previousHeight=d=>{const [r,g]=candidatePixel(d);return(-.46*g+.31*r)/255;};
const newHeight=d=>{const [r,g]=candidatePixel(d);return(-.30*g+.18*r)/255;};

test('shallower continuous-looking groove keeps cut visibility and fixed normalized support',()=>{
  assert.deepEqual(candidatePixel(0),[0,255,0,0]);
  assert.equal(newHeight(0),-.30);
  assert.ok(candidatePixel(.60)[1]>128,'central trench remains legible, not a faded flat marking');
  assert.equal(candidatePixel(1.17)[1],0);
  assert.ok(candidatePixel(1.17)[0]>0);
  const samples=Array.from({length:178},(_,i)=>i/100);
  assert.ok(Math.max(...samples.map(newHeight))<=.18*.51);
  assert.ok(Math.max(...samples.map(newHeight))<Math.max(...samples.map(previousHeight))*.59);
  assert.ok(Math.max(...samples.map(newHeight))<Math.max(...samples.map(oldHeight))*.61);
  for(const d of [1.77,1.82,2])assert.deepEqual(candidatePixel(d),[0,0,0,0]);
  // Validate the shader consuming these stamped bytes, without changing the
  // independent pressure wake coefficient or adding any samples/branches.
  const source=readFileSync(new URL('../src/desert-v3.js',import.meta.url),'utf8');
  assert.match(source,/float traceH\(vec2 p\)\{vec4 t=traceAt\(p\);return -\.30\*t\.g\+\.18\*t\.r\+\.21\*t\.a\*\(1\.-t\.g\);\}/);
});

test('quantized atlas profile reduces maximum adjacent-texel height slope across radii and pixel phases',()=>{
  // Actual texture spacing for the default world (192+20)/768. Sample the
  // encoded profile at successive texel centres for 5 radii × 8 subtexel
  // phases: bilinear interpolation along this line has these segment slopes.
  // This is a CPU cross-section proxy, not a WebGL normal or visual claim.
  const spacing=212/768;
  for(const radius of [1,1.2,1.7,2.5,3])for(const phase of [0,.125,.25,.375,.5,.625,.75,.875]){
    const maxSlope=height=>{
      let max=0,prev;
      for(let k=-30;k<=30;k++){
        const h=height(Math.abs((k+phase)*spacing/radius));
        if(prev!==undefined)max=Math.max(max,Math.abs(h-prev)/spacing);
        prev=h;
      }
      return max;
    };
    assert.ok(maxSlope(newHeight)<maxSlope(previousHeight)*.68,`R3 radius=${radius} phase=${phase}`);
    assert.ok(maxSlope(newHeight)<maxSlope(oldHeight)*.68,`radius=${radius} phase=${phase}`);
  }
});

test('weak crossing, strong restamp, game-time fade and independent wake retain channel semantics',()=>{
  const a=createGrooveLifetime(32),i=11;
  a.setTime(0);a.stampTrench(i,0);a.stampWake(i,220);
  a.setTime(20);a.stampTrench(i,.9);a.stampWake(i,100);
  assert.deepEqual(pixel(a,i),[0,255,0,220]);
  a.setTime(GROOVE_HOLD);a.retire();assert.deepEqual(pixel(a,i),[0,255,0,220]);
  a.setTime((GROOVE_HOLD+GROOVE_END)/2);a.retire();assert.deepEqual(pixel(a,i),[0,128,0,110]);
  a.stampTrench(i,.61);const refreshed=pixel(a,i);
  assert.ok(refreshed[1]>128&&refreshed[1]<255);assert.equal(refreshed[3],110);
  a.setTime(GROOVE_END);a.retire();assert.deepEqual(pixel(a,i),[...refreshed.slice(0,3),0]);
  a.setTime(41+GROOVE_END);a.retire();assert.deepEqual(pixel(a,i),[0,0,0,0]);
  a.stampWake(i,150);assert.equal(pixel(a,i)[3],150);assert.deepEqual(pixel(a,i).slice(0,3),[0,0,0]);
  a.reset();assert.deepEqual(pixel(a,i),[0,0,0,0]);
});


// The actual R/G/B/A atlas values and time remain authoritative. Geometry
// relief only changes the two RGB coefficients; alpha/wake term is identical.
test('R3 relief reduces the surface height range but preserves independent wake and trace shader paths',()=>{
  const samples=Array.from({length:178},(_,i)=>i/100);
  const min=Math.min(...samples.map(newHeight)),max=Math.max(...samples.map(newHeight));
  const priorMin=Math.min(...samples.map(previousHeight)),priorMax=Math.max(...samples.map(previousHeight));
  assert.ok((max-min)/(priorMax-priorMin)<.65);
  const s=readFileSync(new URL('../src/desert-v3.js',import.meta.url),'utf8');
  assert.ok(s.includes('traceH(position.xz)'));
  assert.ok(s.includes('surfaceH(vec2 p){return traceH(p)+swellH(p);}'));
  assert.ok(s.includes('vDiveRelief=swellH(position.xz);transformed.y+=traceH(position.xz)+vDiveRelief;'));
  assert.ok(s.includes('return clamp(h,-1.2,3.5);'));
  assert.ok(s.includes("groove-relief-r3|vertex-mode-"));
  // On untouched ground or pure deposited wake, identical heights.
  const old=(r,g,a)=>-.46*g+.31*r+.21*a*(1-g);
  const cur=(r,g,a)=>-.30*g+.18*r+.21*a*(1-g);
  for(const a of [0,.2,.5,.8,1])assert.equal(cur(0,0,a),old(0,0,a));
  for(const d of samples){
    const [r,g]=candidatePixel(d).map(v=>v/255);
    // Same independent wake contribution even where a persistent RGB cut overlaps.
    assert.ok(Math.abs((cur(r,g,.8)-cur(r,g,0))-(old(r,g,.8)-old(r,g,0)))<1e-12);
  }
});
