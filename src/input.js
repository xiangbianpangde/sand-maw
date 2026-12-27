// Convert HUD screen axes to world input for both renderers.
export function toWorldInput(raw, heading) {
  const x=Number.isFinite(raw.x)?raw.x:0,z=Number.isFinite(raw.z)?raw.z:0;
  const length=Math.hypot(x,z);
  const c=Math.cos(heading),s=Math.sin(heading),denom=Math.max(1,length);
  // Steering buttons and the touch stick are relative to the rider, not to
  // the delayed cinematic camera. Mouse aiming is optional world-direction input.
  const relative=Number.isFinite(raw.steer);
  return {x:relative?0:(-z*c-x*s)/denom,z:relative?0:(-z*s+x*c)/denom,
    steer:relative?Math.max(-1,Math.min(1,raw.steer)):undefined,
    boost:!!raw.boost&&!raw.dive,jump:!!raw.jump,dive:!!raw.dive,drift:!!raw.drift&&!raw.dive};
}
