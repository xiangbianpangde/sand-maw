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
