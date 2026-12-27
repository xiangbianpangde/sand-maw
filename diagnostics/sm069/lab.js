import * as THREE from 'three';
import {boundedRaf} from './bounded-raf.mjs';
import {createGame, updateGame} from './source/src/gameplay.js';
import {createVisual} from './source/src/visual.js';
const $=id=>document.getElementById(id);
const seed=14261226, N=8, TIMEOUT=240000, QUERY_TIMEOUT=10000;
let stopped=false,report=null, deadline=0, visual=null, lost=false, controller=null;
const raf=()=>boundedRaf({signal:controller.signal,deadline,guard});
const pause=ms=>new Promise(r=>setTimeout(r,ms));
const check=(ok,msg)=>{if(!ok)throw Error(msg)};
const status=s=>{$('status').textContent=s};
const guard=()=>{check(!controller?.signal.aborted,String(controller?.signal.reason||'cancelled'));check(!lost,'context lost');check(!stopped,'cancelled');check(!document.hidden,'tab hidden');check(performance.now()<deadline,'time budget exceeded');};
const median=a=>{const x=[...a].sort((a,b)=>a-b);return x.length?(x[(x.length-1)>>1]+x[x.length>>1])/2:null;};
function identity(gl){
 const ext=gl.getExtension('WEBGL_debug_renderer_info');
 const renderer=ext?gl.getParameter(ext.UNMASKED_RENDERER_WEBGL):null;
 const vendor=ext?gl.getParameter(ext.UNMASKED_VENDOR_WEBGL):null;
 const software=renderer!==null&&/swiftshader|llvmpipe|softpipe|software|lavapipe|swrast|basic render/i.test(renderer);
 // Unknown hardware status is not a hardware verdict.
 return {renderer,vendor,classification:software?'software':renderer&&/nvidia|radeon|amd|intel|apple|adreno|mali|powervr|geforce|arc/i.test(renderer)?'reported hardware (not independently attested)':'unknown'};
}
async function measure(gl,ext,draw){
 guard();check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'disjoint before sample');
 const until=Math.min(deadline,performance.now()+QUERY_TIMEOUT);
 const queryGuard=()=>{guard();check(!gl.isContextLost(),'context lost');check(performance.now()<until,'query not available before deadline');};
 const q=gl.createQuery();check(q,'query allocation failed');
 let started=false,submitMs;
 try{
  queryGuard();gl.beginQuery(ext.TIME_ELAPSED_EXT,q);started=true;
  const t=performance.now();draw();submitMs=performance.now()-t;
  gl.endQuery(ext.TIME_ELAPSED_EXT);started=false;
  queryGuard();gl.flush();
  for(;;){
    queryGuard();check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'disjoint pending');
    if(gl.getQueryParameter(q,gl.QUERY_RESULT_AVAILABLE))break;
    await pause(30);
  }
  queryGuard();
  check(!gl.getParameter(ext.GPU_DISJOINT_EXT),'disjoint after sample');
  const ns=gl.getQueryParameter(q,gl.QUERY_RESULT);
  check(Number.isFinite(ns)&&ns>0,'invalid elapsed query');check(gl.getError()===gl.NO_ERROR,'WebGL error');
  queryGuard();
  return {gpuMs:ns/1e6,submitMs};
 } finally {if(started)try{gl.endQuery(ext.TIME_ELAPSED_EXT)}catch{}gl.deleteQuery(q);}
}
async function balanced(gl,ext,select,draw, count=N,programs=()=>null,records=[]){
 for(const k of ['A','B','B','A']){guard();select(k);draw();await raf();}
 const warmed=programs();
 for(let i=0;i<count;i++){
  const order=i%2?['B','A']:['A','B'],pair={order:order.join('')};
  records.push(pair);
  for(const k of order){guard();select(k);await raf();pair[k]=await measure(gl,ext,draw);check(programs()===warmed,'program identity changed after warming');}
 }
 return records;
}
const programIdentity=r=>JSON.stringify(r.info.programs.map(p=>[p.id,p.cacheKey]).sort((a,b)=>a[0]-b[0]));
function summary(records){
 const gains=records.map(x=>100*(1-x.B.gpuMs/x.A.gpuMs));
 return {medianGainPct:median(gains),favorable:gains.filter(x=>x>0).length,pairs:records.length,medianGpuA:median(records.map(x=>x.A.gpuMs)),medianGpuB:median(records.map(x=>x.B.gpuMs))};
}
async function calibration(v,gl,ext){
 const scene=new THREE.Scene(),cam=new THREE.OrthographicCamera(-1,1,1,-1,0,2);cam.position.z=1;
 const make=n=>new THREE.ShaderMaterial({depthTest:false,depthWrite:false,toneMapped:false,vertexShader:'varying vec2 p;void main(){p=uv;gl_Position=vec4(position.xy,0.,1.);}',fragmentShader:`varying vec2 p; void main(){vec2 q=p+vec2(.23,.17);float s=0.;for(int i=0;i<${n};i++){q=fract(sin(q.yx*vec2(3.19,4.73)+float(i)*.013)*vec2(32.19,48.54));s+=q.x*q.y;}gl_FragColor=vec4(vec3(fract(s)),1.);}`});
 const materials={A:make(12),B:make(96)},geo=new THREE.PlaneGeometry(2,2),mesh=new THREE.Mesh(geo,materials.A);scene.add(mesh);
 try{return await balanced(gl,ext,k=>mesh.material=materials[k],()=>v.renderer.render(scene,cam),4,()=>programIdentity(v.renderer),report.calibration.samples);}
 finally{geo.dispose();Object.values(materials).forEach(m=>m.dispose());}
}
async function prepare(route){
 guard();visual?.dispose();visual=null;
 // A new canvas guarantees fresh WebGL state after the previous route.
 // Attach a loss guard to the active canvas only; stale events cannot cancel a new route.
 const previous=$('screen'),canvas=previous.cloneNode(false);previous.replaceWith(canvas);
 canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();if($('screen')===canvas){lost=true;controller?.abort('context lost');}});
 let rand=seed;const original=Math.random;Math.random=()=>{rand=(Math.imul(rand,1664525)+1013904223)>>>0;return rand/4294967296;};
 try{
 const g=createGame({seed}),v=createVisual(canvas,{adaptiveHigh:false});visual=v;v.setQuality('high');v.resize();v.render(g,1/60,false);
 for(let i=0;i<150;i++){guard();const m=v.getVisualMetrics();if(m.riderDetail?.assetMapsLoaded>=5&&m.wormDetail?.assetMapsApplied>=3&&m.desertV3?.assetMapsLoaded>=3)break;await pause(100);if(i===149)throw Error('asset warmup timeout');}
 v.render(g,1/60,false);check(v.getVisualMetrics().desertV3.terrainVertexWarmup?.status==='ready','terrain warmup incomplete');
 g.status='playing';let events=[];
 for(let i=0;i<(route==='deep'?192:150);i++){guard();updateGame(g,route==='tracked'?{}:route==='drift'?{drift:i>=30,steer:i>=30?.9:0}:{dive:i>=60},1/60);events.push(...(g.events||[]));if(i%6===5){g.events=events;v.render(g,.1,false);events=[];}}
 v.render(g,1/60,false);return v;
 }finally{Math.random=original;}
}
function modes(v){return v.getVisualMetrics().desertV3.terrainVertexModes;}
async function runRoute(route){
 const v=await prepare(route),r=v.renderer,gl=r.getContext(),ext=gl.getExtension('EXT_disjoint_timer_query_webgl2');
 const who=identity(gl);report.routes[route]={context:who,timerQueryAvailable:Boolean(ext)};
 check(who.classification!=='software','software renderer: no hardware verdict');
 check(who.classification==='reported hardware (not independently attested)','unidentified renderer: no hardware verdict');
 check(ext,'timer query unavailable');
 const select=k=>v.scene.getObjectByName('desert-v3').userData.perfSetStaticFragment(k==='B');
 const draw=()=>r.render(v.scene,v.getCamera());
 const m=modes(v);check(route==='deep'?m.full===64:m.static>0,'invalid static/full control');
 const context={...who,width:gl.drawingBufferWidth,height:gl.drawingBufferHeight,samples:gl.getParameter(gl.SAMPLES),sampleBuffers:gl.getParameter(gl.SAMPLE_BUFFERS),antialias:gl.getContextAttributes().antialias};
 report.routes[route]={context,modes:m,timerQueryAvailable:true};
 if(route==='tracked'){
  report.calibration={samples:[]};
  const samples=await calibration(v,gl,ext);
  report.calibration.summary=summary(samples);
  check(samples.filter(x=>x.B.gpuMs>x.A.gpuMs*1.5).length>=3,'calibration workload sensitivity failed');
 }
 // Read exact pixels outside timed samples only. readPixels is never a timing measure.
 function capture(k){select(k);draw();const {frame:ignoredFrame,...stats}=r.info.render;const bytes=new Uint8Array(gl.drawingBufferWidth*gl.drawingBufferHeight*4);gl.readPixels(0,0,gl.drawingBufferWidth,gl.drawingBufferHeight,gl.RGBA,gl.UNSIGNED_BYTE,bytes);check(gl.getError()===gl.NO_ERROR,'parity GL error');return {bytes,stats};}
 const a=capture('A'),b=capture('B');check(a.bytes.every((x,i)=>x===b.bytes[i]),'A/B pixel mismatch');check(JSON.stringify(a.stats)===JSON.stringify(b.stats),'A/B draw budget changed');
 report.routes[route].pixelExact=true;report.routes[route].draws=a.stats;
 report.routes[route].samples=[];
 const samples=await balanced(gl,ext,select,draw,N,()=>programIdentity(r),report.routes[route].samples);report.routes[route].summary=summary(samples);
}
$('start').onclick=async()=>{
 stopped=lost=false;controller=new AbortController();deadline=performance.now()+TIMEOUT;report={schema:2,base:'8f5df541ff8af730c1ed25035bce1305cb007d7f',variant:'SM057-R2 recovered patch, private static-only A/B',seed,status:'running',routes:{},noTelemetry:true};$('start').disabled=true;$('cancel').disabled=false;$('save').disabled=true;
 const visibility=()=>{if(document.hidden)controller.abort('tab hidden');};
 document.addEventListener('visibilitychange',visibility);
 try{
 visibility();guard();
 for(const route of ['tracked','drift','deep']){guard();status('Running '+route+' — safe to cancel');await runRoute(route);guard();}
 guard();
 const [a,b,c]=['tracked','drift','deep'].map(k=>report.routes[k]);
 check([b,c].every(x=>JSON.stringify(x.context)===JSON.stringify(a.context)),'context/resolution/MSAA mismatch across routes');
 const pass=[a,b].every(x=>x.summary.medianGainPct>=10&&x.summary.favorable>=7 && ['AB','BA'].every(order=>median(x.samples.filter(p=>p.order===order).map(p=>100*(1-p.B.gpuMs/p.A.gpuMs)))>0))&&Math.abs(c.summary.medianGainPct)<=8;
 guard();report.status=pass?'diagnostic positive (reported renderer only; not independent hardware attestation)':'inconclusive/no-go';
 }catch(e){report.status='inconclusive';report.reason=String(e.message||e);}finally{document.removeEventListener('visibilitychange',visibility);controller=null;visual?.dispose();visual=null;$('start').disabled=false;$('cancel').disabled=true;$('save').disabled=false;status(JSON.stringify(report,null,2));}
};
$('cancel').onclick=()=>{stopped=true;controller?.abort('cancelled');};
$('save').onclick=()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='sand-maw-private-gpu-diagnostic.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
