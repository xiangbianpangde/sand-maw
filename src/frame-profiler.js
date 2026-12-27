// Optional QA-only timing. GPU queries never wait for the result and never
// call finish/readPixels, so the profiler cannot turn asynchronous submission
// into a GPU synchronization stall. The browser owns all queries.
export function createFrameProfiler(gl,clock=()=>performance.now(),limit=180){
  let ext=null;
  try{ext=gl?.getExtension('EXT_disjoint_timer_query_webgl2')||null;}catch{}
  const supported=!!(ext&&gl?.createQuery&&gl?.beginQuery&&gl?.endQuery&&gl?.getQueryParameter);
  let pending=[],active=null,last=0,frame=null,frameStart=0;
  const cpu=[],gpu=[];let discarded=0;
  const boundedPush=(arr,value)=>{arr.push(value);if(arr.length>limit)arr.shift();};
  function release(q){try{gl.deleteQuery(q);}catch{}}
  function poll(){
    if(!supported||!pending.length)return;
    try{
      // Check for invalid timing only when results are available; never
      // request QUERY_RESULT until QUERY_RESULT_AVAILABLE is true.
      while(pending.length&&gl.getQueryParameter(pending[0].q,gl.QUERY_RESULT_AVAILABLE)){
        if(gl.getParameter(ext.GPU_DISJOINT_EXT)){
          discarded+=pending.length;for(const {q} of pending)release(q);pending=[];break;
        }
        const {q,at}=pending.shift(),ns=gl.getQueryParameter(q,gl.QUERY_RESULT);release(q);
        if(Number.isFinite(ns)&&ns>=0)boundedPush(gpu,{at,ms:ns/1e6});
      }
    }catch{discarded+=pending.length;for(const {q} of pending)release(q);pending=[];}
  }
  function begin(){poll();frame={};frameStart=last=clock();}
  function mark(phase){if(!frame)return;const now=clock();frame[phase]=now-last;last=now;}
  function draw(fn){
    if(supported&&pending.length<8){
      let q;try{q=gl.createQuery();if(q){gl.beginQuery(ext.TIME_ELAPSED_EXT,q);active={q,at:clock()};}}catch{if(q)release(q);}
    }
    try{return fn();}finally{
      if(active){const entry=active;active=null;try{gl.endQuery(ext.TIME_ELAPSED_EXT);pending.push(entry);}catch{release(entry.q);}}
      mark('submit');
    }
  }
  function end(){if(frame){boundedPush(cpu,{start:frameStart,end:clock(),phases:frame});frame=null;}}
  const percentile=(values,p)=>{
    if(!values.length)return null;
    const sorted=values.slice().sort((a,b)=>a-b);return sorted[Math.max(0,Math.ceil(sorted.length*p)-1)];
  };
  function metrics(){
    const names=new Set(cpu.flatMap(x=>Object.keys(x.phases))),phase={};
    for(const name of names){const v=cpu.map(x=>x.phases[name]).filter(Number.isFinite);phase[name]={count:v.length,p50:percentile(v,.5),p95:percentile(v,.95)};}
    return {frames:cpu.length,phaseMs:phase,gpu:{supported,samples:gpu.length,p50:percentile(gpu.map(x=>x.ms),.5),p95:percentile(gpu.map(x=>x.ms),.95),pending:pending.length,discarded},recentCpu:cpu.slice(),recentGpu:gpu.slice()};
  }
  function reset(){for(const {q} of pending)release(q);pending=[];cpu.length=gpu.length=0;discarded=0;frame=null;}
  return {begin,mark,draw,end,metrics,reset};
}
