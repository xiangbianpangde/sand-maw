import './base.css';
import './ui.css';
import { createGame, updateGame } from './gameplay.js';
import { createVisual } from './visual.js';
import { createCinematicBudget, isAdaptiveHigh, cinematicQualityLabel } from './render-budget.js';
import { createCompat } from './compat.js';
import { createUI } from './ui.js';
import { toWorldInput } from './input.js';
import { terrainHeight, terrainSlope } from './terrain.js';
import { resolveQualityPreference, saveQualityPreference } from './prefs.js';

const canvas = document.getElementById('canvas');
const compatCanvas = document.createElement('canvas');
compatCanvas.id='compat-canvas';
compatCanvas.setAttribute('aria-hidden','true');
canvas.after(compatCanvas);
const loading = document.getElementById('loading');
const loadingMessage = document.getElementById('loading-message');
const STEP = 1/60;
const search = new URLSearchParams(window.location.search);
const adaptiveHigh=isAdaptiveHigh(search);
const cinematicBudget=createCinematicBudget({enabled:adaptiveHigh});
const seedParam = search.get('seed');
const seed = seedParam != null && Number.isFinite(Number(seedParam)) ? Number(seedParam) >>> 0 : undefined;
let game = createGame(seed === undefined ? {} : { seed });
let webglVisual=null, compatVisual=null, visual=null, ui;
let paused = false, accumulator=0, lastTime=0, frameCount=0, shownMode=null, fatal=null, visualDirty=true;
let frames=[], overallFrames=[], cpuSamples=[];let nextReadyRender=0,readySettled=false,readyRenders=0;
const mobile = window.innerWidth < 760 || window.matchMedia?.('(pointer: coarse)').matches;
const qaRequested = search.get('qa') === '1';
const profileRequested=qaRequested&&search.get('profile')==='1';
// Explicit QA-only cache opt-out; no change to production graphics quality.
const wormIntrinsicCache=!(qaRequested&&search.get('wormIntrinsicCache')==='0');
// QA-only upload opt-out; disabling intrinsic cache also prevents upload skips.
const wormIntrinsicUploadSkip=!(qaRequested&&search.get('wormIntrinsicUploadSkip')==='0');
const terrainBoxCull=!(qaRequested&&search.get('terrainBoxCull')==='0');
let lastQA = -1000;
let qualityPreference=resolveQualityPreference(search), quality='high', qualityLastChange=0, rendererName='unknown', softwareWebGL=false;
const QUALITIES=['high','medium','ultra','compat'];
const QUALITY_TEXT={high:'电影3D',medium:'标准3D',low:'低画质3D',ultra:'流畅3D',compat:'兼容2D'};
function newTelemetry(){return {takeoffs:0,landings:0,maxJumpHeight:0,maxDriftDeg:0,maxDiveDepth:0,diveEntries:0,diveExits:0,minGround:null,maxGround:null,maxSlope:0,recentEvents:[]};}
let telemetry=newTelemetry();
let viewMode='cinematic';

function mode() { return paused && game.status === 'playing' ? 'paused' : game.status; }
function syncMode(force = false) {
  const current=mode();
  if(force || shownMode!==current) {
    shownMode=current;
    ui?.setMode?.(current);
    ui?.update?.(game);
  }
}
function labelQuality(){
  const label=quality==='high'?cinematicQualityLabel(adaptiveHigh,cinematicBudget.scale()):(QUALITY_TEXT[quality]||quality);
  ui?.setQualityLabel?.(label);
}
function syncView(){
  visual?.setViewMode?.(viewMode);
  ui?.setViewLabel?.(quality==='compat'?'兼容视图':viewMode==='cinematic'?'Cinematic View':'High View');
}
function cycleView(){
  viewMode=viewMode==='cinematic'?'high':'cinematic';
  syncView();
  visualDirty=true;
}
function inspectRenderer(renderer){
  try{
    const gl=renderer?.getContext?.();
    if(!gl)return;
    const ext=gl.getExtension('WEBGL_debug_renderer_info');
    rendererName=String(gl.getParameter(ext?ext.UNMASKED_RENDERER_WEBGL:gl.RENDERER)||'unknown');
    softwareWebGL=/swiftshader|llvmpipe|softpipe|software raster|microsoft basic render/i.test(rendererName);
  }catch{}
}
function setQuality(next){
  if(next===quality && visual) {labelQuality();return;}
  if(next==='compat'){
    compatVisual ||= createCompat(compatCanvas);
    canvas.style.opacity='0';
    compatCanvas.style.display='block';
    visual=compatVisual;
    visual.setQuality?.('low');
    visual.reset?.();
  }else{
    if(!webglVisual){
      try{ webglVisual=createVisual(canvas,{adaptiveHigh,profile:profileRequested,wormIntrinsicCache,wormIntrinsicUploadSkip,terrainBoxCull}); inspectRenderer(webglVisual.renderer); }
      catch(error){
        console.warn('WebGL unavailable, using compatibility renderer.');
        return setQuality('compat');
      }
    }
    canvas.style.opacity='';
    compatCanvas.style.display='none';
    const switchRenderer=visual!==webglVisual;
    visual=webglVisual;
    if(switchRenderer)visual.reset?.();
    visual.setQuality?.(next);
  }
  quality=next;cinematicBudget.reset();visual.setCinematicScale?.(1);readySettled=false;readyRenders=0;qualityLastChange=performance.now();frames=[];cpuSamples=[];visualDirty=true;
  visual.resize?.();
  labelQuality();syncView();
}
function cycleQuality(){
  const idx=QUALITIES.indexOf(qualityPreference);
  qualityPreference=QUALITIES[(idx+1)%QUALITIES.length];
  const next=qualityPreference==='auto'?('high'):qualityPreference;
  saveQualityPreference(qualityPreference);
  setQuality(next);
}
function begin(){
  cinematicBudget.clearSamples();
  if(game.status==='ready')game.status='playing';
  else if(game.status==='dead'||game.status==='won'){ restart();return; }
  paused=false; accumulator=0; lastTime=0; frames=[]; overallFrames=[];cpuSamples=[];syncMode(true);
}
function restart(){
  cinematicBudget.clearSamples();
  game=createGame(seed===undefined?{}:{seed});telemetry=newTelemetry();
  game.status='playing';paused=false;accumulator=0;lastTime=0;frames=[];overallFrames=[];cpuSamples=[];
  visual?.reset?.();syncView();visualDirty=true;
  syncMode(true);
}
function pause(){
  cinematicBudget.clearSamples();
  if(game.status!=='playing')return;
  paused=true;accumulator=0;lastTime=0;syncMode(true);
}
function resume(){
  if(game.status!=='playing')return;
  paused=false;accumulator=0;lastTime=0;syncMode(true);
}
function readWorldInput(){
  return toWorldInput(ui?.readInput?.()||{}, (visual?.cameraHeading?.()??game.player.angle)||0);
}
function fail(error){
  fatal=String(error?.message??error);
  loading.classList.remove('hidden');
  loadingMessage.textContent='未能启动游戏。请刷新页面，或使用其他浏览器。\n'+fatal;
  console.error(error);
}
function average(a){return a.length?a.reduce((sum,x)=>sum+x,0)/a.length:0;}
function adapt(now){
  if(qualityPreference!=='auto'||quality==='compat'||frames.length<6||now-qualityLastChange<1600)return;
  const recent=frames.slice(-18),avg=average(recent);
  const p50=recent.slice().sort((a,b)=>a-b)[Math.floor(recent.length/2)];
  // A software driver can take several hundred milliseconds per frame. Switch
  // rapidly without waiting through every expensive tier, but tolerate one compile stall.
  if(recent.length>=6&&p50>140&&avg>150){
    if(quality!=='ultra'){setQuality('ultra');return;}
    if(recent.length>=12&&p50>180&&avg>200){setQuality('compat');return;}
  }
  if(recent.length<12 || now-qualityLastChange<2200)return;
  if(quality==='high'&&avg>36)setQuality('medium');
  else if(quality==='medium'&&avg>45)setQuality('low');
  else if(quality==='low'&&avg>65)setQuality('ultra');
  else if(quality==='ultra'&&avg>120)setQuality('compat');
}
function performanceMetrics(){
  const sorted=frames.slice().sort((a,b)=>a-b),avg=average(sorted);
  const p95=(key)=>{
    const arr=cpuSamples.map(x=>x[key]).sort((a,b)=>a-b);
    return arr[Math.max(0,Math.floor((arr.length-1)*.95))]||0;
  };
  return {
    sample:sorted.length,fps:avg?1000/avg:0,p95ms:sorted[Math.max(0,Math.floor((sorted.length-1)*.95))]||0,
    renderedFrames:frameCount,hitches250ms:sorted.filter(x=>x>=250).length,
    overallFps:overallFrames.length?1000/average(overallFrames):0,
    cpuPhaseP95ms:{sample:cpuSamples.length,simulation:p95('sim'),renderSubmission:p95('render'),ui:p95('ui')},
    quality,qualityPreference,viewMode,adaptiveHigh,cinematicScale:quality==='high'?cinematicBudget.scale():null,renderMode:quality==='compat'?'canvas2d':'webgl3d',
    renderer:rendererName,softwareWebGL,
    drawCalls:visual?.renderer?.info?.render?.calls??null,triangles:visual?.renderer?.info?.render?.triangles??null,
    pixelRatio:visual?.renderer?.getPixelRatio?.()??(compatCanvas.clientWidth?compatCanvas.width/compatCanvas.clientWidth:null)
  };
}
function cameraPose(){
  const camera=visual?.getCamera?.();
  if(!camera)return null;
  const m=camera.matrixWorld?.elements;
  return {position:camera.position.toArray(),quaternion:camera.quaternion.toArray(),forward:m?[-m[8],-m[9],-m[10]]:null,fov:camera.fov,aspect:camera.aspect};
}
function recordMotion(){
  const p=game.player;
  telemetry.maxDiveDepth=Math.max(telemetry.maxDiveDepth,p.diveDepth||0);
  telemetry.maxJumpHeight=Math.max(telemetry.maxJumpHeight,p.jumpHeight||0);
  telemetry.maxDriftDeg=Math.max(telemetry.maxDriftDeg,Math.abs(p.driftAngle||0)*180/Math.PI);
  const ground=p.groundY??terrainHeight(p.x,p.z);
  telemetry.minGround=telemetry.minGround===null?ground:Math.min(telemetry.minGround,ground);
  telemetry.maxGround=telemetry.maxGround===null?ground:Math.max(telemetry.maxGround,ground);
  telemetry.maxSlope=Math.max(telemetry.maxSlope,Math.abs(p.terrainSlope||0));
  for(const e of game.events||[])if(e.id===p.id){
    if(e.type==='dive-enter')telemetry.diveEntries++;
    if(e.type==='dive-exit')telemetry.diveExits++;
    if(e.type==='takeoff')telemetry.takeoffs++;
    if(e.type==='land')telemetry.landings++;
    telemetry.recentEvents.push({type:e.type,elapsed:game.elapsed,value:e.value,kind:e.kind});
    if(telemetry.recentEvents.length>20)telemetry.recentEvents.shift();
  }
}
function qaData(now){
  if(!qaRequested||now-lastQA<180)return;
  lastQA=now;const p=game.player;
  document.documentElement.dataset.qaSnapshot=JSON.stringify({
    mode:mode(),status:game.status,elapsed:game.elapsed,score:game.score,
    x:p.x,z:p.z,angle:p.angle,speed:p.speed,mass:p.mass,energy:p.energy,jumpHeight:p.jumpHeight,boosting:p.boosting,invulnerable:p.invulnerable,
    vx:p.vx,vz:p.vz,velocityHeading:Math.atan2(p.vz,p.vx),driftAngle:p.driftAngle,driftAngleDeg:(p.driftAngle||0)*180/Math.PI,tailSlip:p.tailSlip,
    groundY:p.groundY,terrainSlope:p.terrainSlope,terrainGradient:terrainSlope(p.x,p.z),
    airborne:p.airborne,diving:p.diving,diveDepth:p.diveDepth,diveProgress:p.diveProgress,diveState:p.diveState,diveLocked:p.diveLocked,drifting:p.drifting,coastHeight:p.coastHeight,verticalSpeed:p.verticalSpeed,
    bodyGroundSamples:[0,Math.floor(p.body.length/2),p.body.length-1].map(i=>({x:p.body[i].x,z:p.body[i].z,groundY:terrainHeight(p.body[i].x,p.body[i].z),diveDepth:p.body[i].diveDepth||0,centerY:terrainHeight(p.body[i].x,p.body[i].z)+p.size*.12-(p.body[i].diveDepth||0)})),
    viewMode,cameraPose:cameraPose(),visualMetrics:visual?.getVisualMetrics?.()??null,telemetry,
    aiCount:game.worms.filter(w=>w.ai&&w.alive).length,foodCount:game.food.length,cameraHeading:visual.cameraHeading(),metrics:performanceMetrics(),fatal
  });
}
function animate(now){
  if(fatal)return;
  const hadPreviousFrame=!!lastTime;
  const wallDt=lastTime?(now-lastTime)/1000:STEP;
  lastTime=now;
  if(wallDt>0&&!document.hidden&&(mode()==='playing'||mode()==='ready')){
    frames.push(wallDt*1000);if(frames.length>360)frames.shift();
    overallFrames.push(wallDt*1000);if(overallFrames.length>360)overallFrames.shift();
  }
  const dt=Math.min(.5,Math.max(0,wallDt));
  try{
    if(hadPreviousFrame&&!document.hidden&&mode()==='playing'&&quality==='high'&&cinematicBudget.sample(wallDt*1000,now)){
      visual.setCinematicScale?.(cinematicBudget.scale());
      labelQuality();frames=[];cpuSamples=[];
    }
    const cpuStart=performance.now();
    const events=[];
    if(!paused&&game.status==='playing'){
      accumulator+=dt;let count=0;
      const input=accumulator>=STEP?readWorldInput():null;
      while(accumulator>=STEP&&count++<30&&game.status==='playing'){
        updateGame(game,input,STEP);
        recordMotion();
        if(game.events?.length)events.push(...game.events);
        accumulator-=STEP;
      }
      if(count>=30)accumulator=Math.min(accumulator,STEP);
      if(game.status!=='playing')accumulator=0;
    }else accumulator=0;
    game.events=events;
    const simCpu=performance.now()-cpuStart, tierBefore=quality;
    let renderCpu=0, rendered=false;
    if(visualDirty||mode()==='playing'||(mode()==='ready'&&!readySettled&&now>=nextReadyRender)||events.length){
      const renderStart=performance.now();
      visual.render(game,paused?0:Math.min(dt,.25));
      renderCpu=performance.now()-renderStart;rendered=true;
      frameCount++;visualDirty=false;if(mode()==='ready'){
      readyRenders++;nextReadyRender=performance.now()+350;
      const v=visual.getVisualMetrics?.();
      if(quality!=='high'||(v?.desertV3?.assetMapsLoaded>=3&&v?.riderDetail?.assetMapsLoaded>=5&&v?.wormDetail?.assetMapsApplied>=3)||readyRenders>=18)readySettled=true;
    }adapt(now);
    }
    const uiStart=performance.now();
    syncMode();ui?.update?.(game);
    if(rendered&&tierBefore===quality&&(mode()==='playing'||mode()==='ready')){
      cpuSamples.push({sim:simCpu,render:renderCpu,ui:performance.now()-uiStart});
      if(cpuSamples.length>180)cpuSamples.shift();
    }
    qaData(now);
    requestAnimationFrame(animate);
  }catch(error){
    if(quality!=='compat'){
      try{console.warn('3D rendering failed; using compatibility view.');setQuality('compat');requestAnimationFrame(animate);}
      catch(fallbackError){fail(fallbackError);}
    }else fail(error);
  }
}
const snapshot=()=>({...JSON.parse(JSON.stringify(game)),mode:mode(),metrics:performanceMetrics(),cameraHeading:visual?.cameraHeading?.()??null,viewMode,cameraPose:cameraPose(),telemetry:JSON.parse(JSON.stringify(telemetry)),fatal});
Object.defineProperty(window,'__GAME_DEBUG__',{value:Object.freeze({snapshot}),writable:false,configurable:false});

try{
  // A true 3D scene is the default. Software drivers start with the
  // lightest 3D mode; sustained slow frames yield to the fast Canvas renderer.
  try{webglVisual=createVisual(canvas,{adaptiveHigh,profile:profileRequested,wormIntrinsicCache,wormIntrinsicUploadSkip,terrainBoxCull});inspectRenderer(webglVisual.renderer);}
  catch(error){console.warn('WebGL initialization unavailable; using compatibility mode.');}
  ui=createUI({onStart:begin,onPause:pause,onRestart:restart,onResume:resume,onQualityToggle:cycleQuality,onViewToggle:cycleView});
  setQuality(qualityPreference==='compat'?'compat':webglVisual?(qualityPreference==='auto'?('high'):qualityPreference):'compat');
  window.addEventListener('resize',()=>{visual?.resize?.();visualDirty=true;});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)pause();lastTime=0;});
  canvas.addEventListener('webglcontextlost',e=>{
    e.preventDefault();
    try{webglVisual=null;setQuality('compat');}catch(error){fail(error);}
  });
  syncMode(true);visual.render(game,STEP);
  loading.classList.add('hidden');
  requestAnimationFrame(animate);
}catch(error){fail(error);}
