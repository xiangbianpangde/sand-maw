import test from 'node:test';
import assert from 'node:assert/strict';
import {createFrameProfiler} from '../src/frame-profiler.js';

function fakeGL(){
  let serial=0,available=false,disjoint=false,resultReads=0,finished=0,deleted=0;
  const gl={QUERY_RESULT_AVAILABLE:1,QUERY_RESULT:2,
    getExtension:()=>({TIME_ELAPSED_EXT:3,GPU_DISJOINT_EXT:4}),
    createQuery:()=>({id:++serial}),beginQuery(){},endQuery(){finished++;},
    getQueryParameter(q,p){if(p===1)return available;assert.ok(available,'must not read unavailable GPU result');resultReads++;return q.id*1e6;},
    getParameter:()=>disjoint,deleteQuery(){deleted++;},
    finish(){assert.fail('GPU synchronization prohibited');},readPixels(){assert.fail('GPU readback prohibited');}};
  return {gl,enable:()=>{available=true;},disjoint:()=>{disjoint=true;},stats:()=>({serial,finished,deleted,resultReads})};
}
test('QA profiler records CPU phases even without GPU query extension',()=>{
  let t=0;const p=createFrameProfiler({getExtension:()=>null},()=>t,2);
  for(let i=0;i<3;i++){p.begin();t+=3;p.mark('worms');p.draw(()=>{t+=5;});p.end();}
  const m=p.metrics();assert.equal(m.frames,2);assert.deepEqual(m.phaseMs.worms,{count:2,p50:3,p95:3});assert.deepEqual(m.phaseMs.submit,{count:2,p50:5,p95:5});assert.equal(m.gpu.supported,false);assert.equal(m.gpu.p50,null);assert.equal(m.recentCpu[0].start,8);
});
test('GPU timer never reads unavailable results, caps in-flight queries and processes only completed work',()=>{
  const f=fakeGL();let t=0;const p=createFrameProfiler(f.gl,()=>++t);
  for(let i=0;i<20;i++){p.begin();p.mark('worms');p.draw(()=>{});p.end();}
  assert.equal(f.stats().serial,8);assert.equal(f.stats().resultReads,0);assert.equal(p.metrics().gpu.pending,8);
  f.enable();p.begin();p.draw(()=>{});p.end();const {gpu,recentGpu}=p.metrics();assert.equal(gpu.samples,8);assert.equal(gpu.pending,1);assert.equal(gpu.p95,8);assert.ok(recentGpu.every(x=>Number.isFinite(x.at)&&x.ms>0));
  p.reset();assert.equal(p.metrics().gpu.pending,0);assert.equal(f.stats().deleted,9);
});
test('disjoint GPU samples are discarded, and drawing exceptions still end timer query',()=>{
  const f=fakeGL(),p=createFrameProfiler(f.gl);p.begin();assert.throws(()=>p.draw(()=>{throw Error('lost');}),/lost/);p.end();assert.equal(f.stats().finished,1);
  f.enable();f.disjoint();p.begin();p.end();const m=p.metrics();assert.equal(m.gpu.samples,0);assert.equal(m.gpu.discarded,1);assert.equal(m.gpu.pending,0);assert.equal(f.stats().deleted,1);
});
