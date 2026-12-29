// Original, continuous world-space dune relief beyond the playable terrain.
// The HIGH-only backdrop is one inexpensive, self-occluding terrain draw,
// with baked normals and direct lighting; never a gameplay collision surface.
import * as THREE from 'three';
import {terrainHeight} from './terrain.js';
import {CINEMA_SUN,CINEMA_FOG} from './cinematic-lighting.js';
import {aerialPerspectiveGLSL} from './air-perspective.js';
const TAU=Math.PI*2;
const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
const smooth=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
const OLD_AIR=new THREE.Color(CINEMA_FOG).getRGB(new THREE.Color(),THREE.SRGBColorSpace);
const SUN=new THREE.Vector3(CINEMA_SUN.x,CINEMA_SUN.y,CINEMA_SUN.z).normalize();
export const ERG_SEGMENTS=144, ERG_ROWS=35, ERG_WIDTH=360;
const OVERLAP=8;
export function outerErgHeight(x,z,world=192){
  const half=(world+230)*.5;
  const edge=Math.max(Math.abs(x),Math.abs(z))-half;
  // Same original outer playable mesh profile at the overlap; lower the
  // buried inner edge to keep real terrain visually authoritative.
  const outside=Math.max(0,Math.hypot(x,z)-world*.78);
  const original=terrainHeight(x,z)+clamp(outside/58,0,1)*
    (2.5*Math.sin(x*.034+Math.sin(z*.021)*2.8)+1.7*Math.cos(z*.041-x*.019));
  const blend=smooth(-OVERLAP,36,edge);
  const u=x*.83+z*.55,v=z*.83-x*.55;
  // Oblique wind-driven crescent trains; long cross-wind bends and pinched
  // crest tips make a field, rather than radial height bands or silhouettes.
  const phase=u*.050+1.7*Math.sin(v*.019)+.65*Math.cos(v*.041+u*.008);
  const skew=phase+.32*Math.sin(phase+.35);
  const crown=Math.pow(.5+.5*Math.cos(skew),1.4);
  const lobe=.60+.40*(.5+.5*Math.sin(v*.026+Math.sin(u*.014)*1.35));
  const secondary=.5+.5*Math.sin(u*.031-v*.043+1.25*Math.cos(v*.016));
  const amp=22+10*smooth(25,180,edge);
  // A softly rolling connected erg with subordinate gullies and broad
  // asymmetric slip faces. The far edge descends behind nearer real crests.
  const radialEdge=edge*Math.hypot(x,z)/Math.max(1,Math.abs(x),Math.abs(z));
  const lift=1-smooth(270,350,radialEdge);
  const dunes=(4+amp*crown*lobe+5*secondary)*lift;
  return original*(1-blend)+dunes*blend-1.5*(1-smooth(-OVERLAP,8,edge));
}

export function createOuterErgGeometry(world=192){
  const half=(world+230)*.5,positions=[],indices=[];
  const n=ERG_SEGMENTS,rows=ERG_ROWS;
  for(let j=0;j<rows;j++)for(let i=0;i<n;i++){
    const theta=TAU*i/n,cs=Math.cos(theta),sn=Math.sin(theta);
    const t=j/(rows-1);
    const axis=Math.max(Math.abs(cs),Math.abs(sn));
    const squareEdge=half/axis, inner=(half-OVERLAP)/axis;
    const r=inner+(squareEdge+ERG_WIDTH-inner)*t;
    const x=cs*r,z=sn*r;
    positions.push(x,outerErgHeight(x,z,world),z);
  }
  for(let j=0;j<rows-1;j++)for(let i=0;i<n;i++){
    const next=(i+1)%n,a=j*n+i,b=(j+1)*n+i,c=j*n+next,d=(j+1)*n+next;
    indices.push(a,c,b,b,c,d); // upward front side, actual triangle depth
  }
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));
  geo.setIndex(indices);geo.computeVertexNormals();geo.computeBoundingSphere();
  // x: physical slope illumination, y: distance-to-boundary join weight,
  // z: subtle local grain from a broad crosswind deposit field.
  const normal=geo.attributes.normal,visual=new Float32Array(positions.length);
  for(let i=0;i<normal.count;i++){
    const x=positions[i*3],z=positions[i*3+2],edge=Math.max(Math.abs(x),Math.abs(z))-half;
    const light=Math.max(0,normal.getX(i)*SUN.x+normal.getY(i)*SUN.y+normal.getZ(i)*SUN.z);
    visual[3*i]=.18+.82*Math.pow(light,.75);
    visual[3*i+1]=smooth(0,42,edge);
    visual[3*i+2]=.5+.5*Math.sin(x*.134+z*.083+Math.sin(x*.051-z*.029)*1.7);
  }
  geo.setAttribute('ergVisual',new THREE.BufferAttribute(visual,3));
  return geo;
}

// One draw in front of sky, behind the original playable mesh. Perspective
// and depth ordering among the outer triangles are preserved. Compression
// avoids far-plane slicing without changing gameplay camera.far or depth.
export function createOuterErgMaterial(){
  return new THREE.ShaderMaterial({
    side:THREE.FrontSide,depthTest:true,depthWrite:true,
    uniforms:{uSun:{value:SUN.clone()}},
    vertexShader:`attribute vec3 ergVisual;
      varying vec3 vWorld,vErg;varying float vViewDepth;
      void main(){
        vWorld=position;vErg=ergVisual;
        gl_Position=projectionMatrix*viewMatrix*vec4(position,1.);
        float dist=max(0.,gl_Position.w);vViewDepth=dist;
        gl_Position.z=gl_Position.w*(.99994+.000057*dist/(dist+280.));
      }`,
    fragmentShader:`uniform vec3 uSun;varying vec3 vWorld,vErg;varying float vViewDepth;
      ${aerialPerspectiveGLSL}
      void main(){
        vec3 ray=vWorld-cameraPosition;
        float dist=length(ray);
        // Display-space palette matches the actual neutral warm V8.4 sky.
        // Stronger light-to-shade separation comes from real geometry normals.
        vec3 shade=vec3(.46,.375,.285),lit=vec3(.79,.675,.53);
        vec3 sand=mix(shade,lit,vErg.x);
        sand+=vec3(.024,.020,.015)*(vErg.z-.5);
        // Broad wind streaks are world-anchored and very low contrast; attenuate
        // at distance. No texture or PBR lookup, no screen-space banding.
        vec2 p=vec2(dot(vWorld.xz,vec2(.83,.55)),dot(vWorld.xz,vec2(-.55,.83)));
        float grain=sin(p.x*.95+1.25*sin(p.y*.11))*.012;
        sand+=vec3(grain,grain*.8,grain*.55)*(1.-smoothstep(320.,650.,dist));
        vec3 edge=mix(vec3(.55,.46,.35),vec3(.76,.64,.49),vErg.x);
        sand=mix(edge,sand,vErg.y);
        // Share extinction/inscattering with actual playable terrain.
        // Unchanged original relief and physical slope illumination mean
        // distant highlights survive above the denser valley aerosol.
        gl_FragColor=vec4(aerialTerrain(sand,vWorld,cameraPosition,dist,
          vViewDepth,.0082,vec3(${OLD_AIR.r.toFixed(8)},${OLD_AIR.g.toFixed(8)},${OLD_AIR.b.toFixed(8)}),uSun),1.);
      }`
  });
}
