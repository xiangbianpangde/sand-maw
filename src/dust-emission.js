const clamp=(x,min,max)=>Math.max(min,Math.min(max,x));
const finite=(x,d=0)=>Number.isFinite(x)?x:d;
// A deterministic fractional emission quota. Never exceeds ceil(rate) per tick,
// and spreads an unchanging fractional rate without additional random samples.
const quota=(rate,tick)=>Math.floor(rate*(tick+1)+1e-9)-Math.floor(rate*tick+1e-9);

/**
 * Surface-only dust distribution. In XZ coordinates (-sin(a),cos(a)) is the
 * signed left normal; actual velocity (not steering intent) determines the
 * outward displacement. The tail's forward tangent provides a delayed, smaller
 * contribution. All distances are in existing puff-radius units.
 *
 * This plan changes neither simulation nor the dive/spray path. Its absolute
 * per-tick count and per-puff radius/strength are bounded by the old budget.
 */
export function surfaceDustPlan(w,hero,tick=0){
  const a=finite(w?.angle),cx=Math.cos(a),sz=Math.sin(a);
  const knownSpeed=Math.max(0,finite(w?.speed));
  const vx=finite(w?.vx,cx*knownSpeed),vz=finite(w?.vz,sz*knownSpeed);
  const speed=Math.hypot(vx,vz),speed01=clamp(speed/20,0,1);
  const lateral=-sz*vx+cx*vz;
  const tailLateral=speed*Math.sin(finite(w?.tailSlip));
  const combined=.82*lateral+.18*tailLateral;
  const strong=!!(w?.boosting||w?.drifting);
  const sideSign=Math.abs(combined)>1e-6?Math.sign(combined):0;
  const bias=clamp(Math.abs(combined)/Math.max(1,speed),0,1)*speed01*(strong?1:.35);
  const energy=clamp(Math.max((w?.boosting?speed/28:0),Math.abs(combined)/20*1.16,speed01*.35),0,1);
  const force=strong?.72+1.68*energy:.72*speed01;
  const headMax=strong&&hero?4:2;
  const rate=headMax*(strong?clamp(speed01*(.45+.55*energy),0,1):speed01*.70);
  const phase=Math.max(0,Math.floor(finite(tick)));
  const count=clamp(quota(rate,phase),0,headMax);
  // Distribute the fraction by a separate deterministic phase; using the
  // quota's parity here would accidentally send all half-rate cruise puffs
  // to one side. At neutral slip alternate by actual cumulative puff index.
  const favoredRate=count*(.5+.38*bias),whole=Math.floor(favoredRate);
  const share=(phase*.6180339887498949)%1;
  const outsideCount=clamp(whole+(share<favoredRate-whole?1:0),0,count);
  const firstIndex=Math.floor(rate*phase+1e-9);
  const head=[];
  for(let i=0;i<count;i++){
    const side=bias<.025?((firstIndex+i)%2===0?-1:1):(i<outsideCount?sideSign:-sideSign);
    const outside=side===sideSign;
    // Rotate, don't amplify, rearward momentum. Offset the origin aft and
    // outwards; keep the individual maximum diameter and lifetime unchanged.
    const turn=(outside?.55:.16)*bias*side;
    head.push({side,rear:.8+(outside?.38:.12)*bias,lat:.86+(outside?.23:0)*bias,
      radius:strong?(hero&&i>=2?1.7:1.8):1.35,axis:a-turn});
  }
  const tailRate=speed01*(strong?clamp(.45+.55*energy,0,1):.65);
  const tail=hero&&quota(tailRate,phase)>0?{side:sideSign,lat:.30*bias,rear:.24*bias,axis:a-sideSign*.5*bias,radius:1.8,force:force*.77}:null;
  return {head,tail,force,sideSign,bias,speed,lateral};
}
