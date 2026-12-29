// Original altitude-stratified aerosol model for HIGH terrain only.
// The physical path integrates extinction between camera and terrain point,
// using Simpson quadrature over a low dust layer + homogeneous background.
export const DUST_SCALE_HEIGHT=18;
export const DUST_EXTINCTION=.0051;
export const BACKGROUND_EXTINCTION=.00115;
// JS reference for deterministic numerical validation of the GLSL model.
export function aerialOpticalDepth(a,b,distance){
  const density=y=>Math.exp(-Math.max(0,y+6)/DUST_SCALE_HEIGHT);
  const mean=(density(a)+4*density((a+b)/2)+density(b))/6;
  return Math.max(0,distance)*(BACKGROUND_EXTINCTION+DUST_EXTINCTION*mean);
}
export function aerialOpacity(a,b,distance){
  return 1-Math.exp(-aerialOpticalDepth(a,b,distance));
}
export const aerialPerspectiveGLSL=`
  float dustDensity(float y){return exp(-max(0.,y+6.)/${DUST_SCALE_HEIGHT.toFixed(1)});}
  float aerialOpacity(float a,float b,float distance){
    float mean=(dustDensity(a)+4.*dustDensity((a+b)*.5)+dustDensity(b))/6.;
    return 1.-exp(-distance*(${BACKGROUND_EXTINCTION}+${DUST_EXTINCTION}*mean));
  }
  // Same display-space atmospheric palette as the original HIGH sky;
  // use the diffuse solar scattering, not a painted sun disk on sand.
  vec3 aerialRadiance(vec3 ray,vec3 sun){
    vec3 n=normalize(ray);
    float elev=max(0.,n.y);
    vec3 air=vec3(.767,.702,.604);
    float align=max(0.,dot(n,sun));
    float forward=pow(align,2.8),veil=.12;
    // For a level or descending sightline, the positive-elevation
    // terms are exactly constant (pow(0,.79)=0, exp(0)=1).
    if(elev>0.){
      air=mix(air,vec3(.46,.49,.51),pow(clamp(elev*1.5,0.,1.),.79));
      forward*=exp(-elev*1.7);
      veil*=exp(-elev*8.);
    }
    air=mix(air,vec3(.89,.74,.52),.32*forward);
    air+=vec3(.16,.095,.045)*pow(align,28.);
    return mix(air,vec3(.82,.70,.54),veil);
  }
  // Preserve the established near fog; transition to actual world ray
  // extinction and altitude-dependent visibility outside combat range.
  vec3 aerialStock(vec3 surface,float depth,float oldDensity,vec3 oldAir){
    float oldFog=1.-exp(-oldDensity*oldDensity*depth*depth);
    return mix(surface,oldAir,oldFog);
  }
  vec3 aerialTerrain(vec3 surface,vec3 world,vec3 viewOrigin,float dist,
      float depth,float oldDensity,vec3 oldAir,vec3 sun){
    if(dist<=72.)return aerialStock(surface,depth,oldDensity,oldAir);
    float fog=aerialOpacity(viewOrigin.y,world.y,dist);
    vec3 air=aerialRadiance(world-viewOrigin,sun);
    vec3 distant=mix(surface,air,fog);
    // The original smoothstep weight is exactly one at and beyond
    // 150: avoid the stock attenuation entirely outside the blend.
    if(dist>=150.)return distant;
    return mix(aerialStock(surface,depth,oldDensity,oldAir),distant,smoothstep(72.,150.,dist));
  }
`;
