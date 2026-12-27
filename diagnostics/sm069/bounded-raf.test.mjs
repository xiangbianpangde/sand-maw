// MOCK ONLY: no browser/GPU/timing claims. Deterministic event scheduling.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {boundedRaf} from './bounded-raf.mjs';
function fixture(){
 const control=new AbortController(),frames=new Map(),timers=new Map();
 let id=0,t=10,hidden=false;
 const options={signal:control.signal,deadline:20,guard:()=>{if(hidden)throw Error('tab hidden');},now:()=>t,
 requestFrame:cb=>{frames.set(++id,cb);return id;},cancelFrame:i=>frames.delete(i),
 setTimer:cb=>{timers.set(++id,cb);return id;},clearTimer:i=>timers.delete(i)};
 return {control,frames,timers,options,advance:n=>{t=n;},hide:()=>{hidden=true;},frame:()=>frames.values().next().value?.(),timer:()=>timers.values().next().value?.(),clean:()=>{assert.equal(frames.size,0);assert.equal(timers.size,0);}};
}
test('real frame resolves and clears pending work',async()=>{const f=fixture(),p=boundedRaf(f.options);f.frame();await p;f.clean();});
test('hidden before frame, visibility abort rejects immediately',async()=>{const f=fixture(),p=boundedRaf(f.options);f.hide();f.control.abort('tab hidden');await assert.rejects(p,/tab hidden/);f.clean();});
test('hidden then frame arrives before visibility event, guard rejects',async()=>{const f=fixture(),p=boundedRaf(f.options);f.hide();f.frame();await assert.rejects(p,/tab hidden/);f.clean();});
test('no frame until deadline, timeout rejects and clears',async()=>{const f=fixture(),p=boundedRaf(f.options);f.advance(20);f.timer();await assert.rejects(p,/time budget exceeded/);f.clean();});
test('late frame before delayed timer cannot resolve',async()=>{const f=fixture(),p=boundedRaf(f.options);f.advance(21);f.frame();await assert.rejects(p,/time budget exceeded/);f.clean();});
test('cancel and context loss reject pending frame',async()=>{for(const reason of ['cancelled','context lost']){const f=fixture(),p=boundedRaf(f.options);f.control.abort(reason);await assert.rejects(p,new RegExp(reason));f.clean();}});
test('already aborted does not schedule work',async()=>{const f=fixture();f.control.abort('cancelled');await assert.rejects(boundedRaf(f.options),/cancelled/);f.clean();});
