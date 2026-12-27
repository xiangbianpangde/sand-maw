// Locked camera framing is independent of body dimensions and quality tier.
// Lower eyeline brings the foreground shell back into the wide composition;
// keep portrait exactly as before and restore the original full-dive profile.
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x));
export function cinematicChaseProfile(aspect,speed,diveCam=0,bodyRadius=1){
  const landscape=clamp((aspect-1)/.25,0,1);
  // A larger shell already fills the foreground; retain the earlier, higher
  // clearance at large radii instead of lowering the camera into thick rings.
  const growth=clamp((bodyRadius-1.5)/.75,0,1);
  const wide=landscape*landscape*(3-2*landscape)*(1-clamp(diveCam,0,1))*(1-growth*growth*(3-2*growth));
  const speedLead=Math.min(.28,Math.max(0,speed-12)*.017);
  return {follow:Math.max(2.26,2.34+.38*wide+speedLead),lift:1.62-.36*wide};
}

// A nearby airborne attacking head can cross the near plane and obscure the
// rider. Only the visual chase camera moves: no changes to game collision,
// enemy visibility, materials, rider mounting, or submerged/high views.
export function chaseHeadClearance(position,target,heading,heads,prior,dt){
 const sideX=-Math.sin(heading),sideZ=Math.cos(heading);
 const margin=.13, limit=1.35;
 // Ignore distant heads before evaluating a handful of short sight segments.
 const near=[];
 for(const h of heads){
  // Sweep up to 180 ms in camera-relative space so a fast crossing does
  // not require a sudden reactive displacement at render-rate boundaries.
  for(const t of [0,.06,.12,.18]){
   const q={x:h.x+(h.vx||0)*t,y:h.y+(h.vy||0)*t,z:h.z+(h.vz||0)*t,r:h.r};
   if(Math.hypot(q.x-position.x,q.y-position.y,q.z-position.z)<q.r+5)near.push(q);
  }
 }
 function clearance(offset){
  const x=position.x+sideX*offset,y=position.y,z=position.z+sideZ*offset;
  const dx=target.x-x,dy=target.y-y,dz=target.z-z,dd=dx*dx+dy*dy+dz*dz;
  let clear=Infinity;
  for(const h of near){
   const hx=h.x-x,hy=h.y-y,hz=h.z-z;
   const t=clamp((hx*dx+hy*dy+hz*dz)/Math.max(.001,dd),0,1);
   clear=Math.min(clear,Math.hypot(hx-t*dx,hy-t*dy,hz-t*dz)-h.r);
  }
  return clear;
 }
 let desired=0;
 const original=clearance(0);
 if(original<margin){
  let best=original;
  // Keep an established side through a crossing whenever it is safe enough.
  const sign=prior<-.02?-1:1;
  for(const s of [sign,-sign]){
   for(let i=1;i<=9;i++){
    const candidate=s*i*.15,score=clearance(candidate);
    if(score>best+.015){best=score;desired=candidate;}
    if(score>=margin){break;}
   }
   if(best>=margin)break;
  }
  if(best<=original+.015)desired=0;
  // Smoothly grow influence near the conservative head envelope.
  const weight=clamp((margin-original)/margin,0,1);
  desired=clamp(desired*weight,-limit,limit);
 }
 const delta=desired-prior;
 // Bound displacement even in a long render frame, and retreat gradually.
 const rate=Math.abs(desired)>Math.abs(prior)&&desired*prior>=0?5:2.6;
 const step=rate*Math.max(0,Math.min(.25,dt));
 return prior+clamp(delta,-step,step);
}


// A small low sightline avoids following an airborne head into its swept
// lateral path. The caller still applies the original terrain clearance.
export function chaseHeadVerticalDip(offset){
 return Math.min(.5,Math.abs(offset)*.83);
}
