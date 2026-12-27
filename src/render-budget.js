// Cinematic resolution budget. Alter only raster size, never the camera,
// simulation, PBR materials, physical dune mesh or HUD's CSS resolution.
const STEPS = [1, .85, .70, .55, .42];
const MAX_PIXELS = 2_250_000;
// The public default stays at the V7.2 cinematic DPR ceiling. Performance
// reductions are an explicit opt-in, not an invisible graphics downgrade.
export function isAdaptiveHigh(search){return search.get('adaptiveHigh')==='1';}
export function cinematicPixelRatio(width,height,deviceRatio,scale=1,mobile=false,adaptive=false){
  const native=Math.min(deviceRatio||1,mobile?1.5:1.85);
  return adaptive ? Math.min(native,Math.sqrt(MAX_PIXELS/Math.max(1,width*height)))*scale : native;
}
export function cinematicQualityLabel(adaptive,scale=1){
  return adaptive ? '自适应·'+Math.round(scale*100)+'%' : '电影3D·原画';
}
export function createCinematicBudget({enabled=false}={}){
  let level=0, samples=[], changedAt=-Infinity, fastSince=null;
  const median=values=>values.slice().sort((a,b)=>a-b)[Math.floor(values.length/2)];
  function sample(ms,now){
    if(!enabled||!Number.isFinite(ms)||ms<=0)return false;
    if(ms<25){fastSince??=now;}else fastSince=null;
    samples.push(ms);
    if(samples.length>60)samples.shift();
    if(samples.length<6||now-changedAt<1500)return false;
    const recent=median(samples.slice(-12));
    let next=level;
    // A single texture compile or tab activation must not trigger reduction.
    if(samples.slice(-6).every(ms=>ms>140))next=Math.min(STEPS.length-1,level+2);
    else if(samples.length>=12&&recent>42)next=Math.min(STEPS.length-1,level+1);
    else if(samples.length===60&&median(samples)<21&&fastSince!==null&&now-fastSince>6000&&now-changedAt>6000)next=Math.max(0,level-1);
    if(next===level)return false;
    level=next;samples=[];fastSince=null;changedAt=now;return true;
  }
  return {sample,scale:()=>STEPS[level],clearSamples:()=>{samples=[];fastSince=null;},
    reset:()=>{level=0;samples=[];fastSince=null;changedAt=-Infinity;}};
}
