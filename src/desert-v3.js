import * as THREE from 'three';
import {createTerrainBoxCull} from './terrain-box-cull.js';
import {surfaceDustPlan} from './dust-emission.js';
import {aerialPerspectiveGLSL} from './air-perspective.js';
import {CINEMA_SUN} from './cinematic-lighting.js';
import {createGrooveLifetime} from './groove-lifetime.js';
import {createTerrainVertexCoverage,createTerrainMenuWarmup,TERRAIN_VERTEX_STATIC,TERRAIN_VERTEX_TRACE,TERRAIN_VERTEX_FULL} from './terrain-vertex-coverage.js';

const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const TAU=Math.PI*2;
function rng(seed){return ()=>{seed=(seed+0x6d2b79f5)|0;let t=Math.imul(seed^(seed>>>15),1|seed);t^=t+Math.imul(t^(t>>>7),61|t);return ((t^(t>>>14))>>>0)/4294967296;};}

/**
 * Original PBR desert. World-height mesh retains the game's exact terrain height
 * field. A runtime trench atlas gives sand tracks visual depth/berms without
 * changing physics; the original terrain remains authoritative for contact.
 */
export function createDesertV3({scene,worldSize=192,terrainHeight,vertexSpecialization=true,requireMenuWarmup=false}){
  if(typeof terrainHeight!=='function')throw new Error('V3 desert needs deterministic terrainHeight');
  const group=new THREE.Group();group.name='desert-v3';scene.add(group);
  const trackN=768, span=worldSize+20, half=span/2, inv=trackN/span, bytes=new Uint8Array(trackN*trackN*4);
  const tracks=new THREE.DataTexture(bytes,trackN,trackN,THREE.RGBAFormat,THREE.UnsignedByteType);
  tracks.colorSpace=THREE.NoColorSpace;tracks.minFilter=THREE.LinearFilter;tracks.magFilter=THREE.LinearFilter;
  tracks.wrapS=tracks.wrapT=THREE.ClampToEdgeWrapping;tracks.needsUpdate=true;
  const uniformTrack={value:tracks},uniformSpan={value:span};
  // Up to four shallow pressure fronts, centered on the head and delayed body
  // segments. These are genuine terrain vertex offsets, not a hovering mesh.
  const SWELL_N=4;
  const swellCenters=Array.from({length:SWELL_N},()=>new THREE.Vector4(0,0,1,0));
  const swellAxes=Array.from({length:SWELL_N},()=>new THREE.Vector4(1,0,0,0));
  const uniformSwell={value:swellCenters},uniformAxes={value:swellAxes};
  let activeSwells=0,wakeStamps=0,sandBursts=0;
  const progress=w=>clamp(Number.isFinite(w.diveProgress)?w.diveProgress:(w.diving?1:0),0,1);
  const transitioning=w=>w.diveState==='entering'||w.diveState==='emerging';
  const diving=w=>w.diveState? w.diveState!=='surface':!!w.diving;
  const trackGLSL=`
    uniform sampler2D tSandTracks;
    uniform float uTrackSpan;
    vec2 trackUV(vec2 p){return p/uTrackSpan+.5;}
    vec4 traceAt(vec2 p){vec2 uv=trackUV(p);vec2 edge=smoothstep(vec2(0.),vec2(.015),uv)*smoothstep(vec2(0.),vec2(.015),1.-uv);return texture2D(tSandTracks,clamp(uv,0.,1.))*edge.x*edge.y;}
    // Surface trench/berm profile stays deep enough to read, but lower
    // slopes avoid a wall-like lip. Independent deposited wake is unchanged.
    float traceH(vec2 p){vec4 t=traceAt(p);return -.30*t.g+.18*t.r+.21*t.a*(1.-t.g);}
    uniform vec4 uDiveSwells[4];
    uniform vec4 uDiveAxes[4];
    float swellH(vec2 p){
      float h=0.;
      for(int i=0;i<4;i++){
        vec4 front=uDiveSwells[i];
        if(front.w<.002)continue;
        vec2 d=(p-front.xy)/front.z;
        if(dot(d,d)>12.)continue;
        vec2 dir=uDiveAxes[i].xy;
        float f=dot(d,dir),side=dot(d,vec2(-dir.y,dir.x));
        float q=length(vec2((f+.44)*.52,side*.78));
        float core=1.-smoothstep(.08,1.4,q);
        // Angular, low lips and a hollow behind the moving sand wave,
        // not a perfect circle or artificial luminous targeting ring.
        float bow=1.-smoothstep(.00,.33,abs(length(vec2(f*.75,side*.88))-1.10));
        bow*=smoothstep(-.40,.85,f);
        float scour=(1.-smoothstep(.2,.98,abs(side)))*(1.-smoothstep(-1.78,-.65,f))*smoothstep(-3.,-1.85,f);
        h+=front.w*(core*core+.26*bow-.15*scour);
      }
      return clamp(h,-1.2,3.5);
    }
    float surfaceH(vec2 p){return traceH(p)+swellH(p);}
  `;
  const noiseGLSL=`
    float h2(vec2 p){vec3 t=fract(vec3(p.xyx)*.1031);t+=dot(t,t.yzx+33.33);return fract((t.x+t.y)*t.z);}
    float valNoise(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h2(i),h2(i+vec2(1.,0.)),f.x),mix(h2(i+vec2(0.,1.)),h2(i+vec2(1.,1.)),f.x),f.y);}
    float fb(vec2 p){return valNoise(p)*.52+valNoise(p*2.13+5.7)*.29+valNoise(p*4.37-3.1)*.13+valNoise(p*9.13+2.1)*.06;}
    float winds(vec2 p){
      vec2 q=p+vec2(fb(p*.034+vec2(7.1,-5.2)),fb(p*.039+vec2(-9.3,2.8)))*17.;
      vec2 a=vec2(.77,.638);vec2 b=vec2(-.638,.77);
      float u=dot(q,a),v=dot(q,b);
      float d=fb(vec2(u*.29,v*.032)+4.2);
      float phase=v*6.7+fb(vec2(u*.09,v*.18))*11.+d*4.9;
      float irregular=sin(phase)+.30*sin(phase*1.94+.9)+.13*sin(phase*3.05+u*.14);
      float crest=smoothstep(.10,.98,irregular);
      float smaller=sin(v*15.2+fb(q*.38)*5.8)*.5+.5;
      return (crest*.75+smaller*.13)*(.42+.58*d)+.10*valNoise(p*8.7);
    }
  `;
  const terrainMaterial=new THREE.MeshStandardMaterial({color:0xc9ad88,roughness:.95,metalness:0,vertexColors:false});
  // Three stable shader variants share exactly the same fragment shader,
  // physically based material properties and textures. No per-frame program
  // creation or material allocation; each tile chooses a proven-safe variant.
  const terrainMaterials=vertexSpecialization?[terrainMaterial.clone(),terrainMaterial.clone(),terrainMaterial]:[terrainMaterial];
  // Actual CC0 Poly Haven aerial_beach_01 PBR maps, local Vite URLs.
  const assetURLs={map:new URL('./assets/pbr/sand-diffuse.jpg',import.meta.url).href,normalMap:new URL('./assets/pbr/sand-normal.png',import.meta.url).href,roughnessMap:new URL('./assets/pbr/sand-rough.jpg',import.meta.url).href};
  const loadedTextures=[]; let assetMapsLoaded=0, disposed=false;
  if(typeof document!=='undefined'){
    const loader=new THREE.TextureLoader();
    for(const key of ['map','normalMap','roughnessMap']){
      try{
        const tx=loader.load(assetURLs[key],loaded=>{
          if(disposed){loaded.dispose();return;}
          loaded.wrapS=loaded.wrapT=THREE.RepeatWrapping;
          const repeat=(worldSize+230)/19;
          loaded.repeat.set(repeat,repeat);loaded.rotation=.22;loaded.center.set(.5,.5);
          loaded.colorSpace=key==='map'?THREE.SRGBColorSpace:THREE.NoColorSpace;
          loaded.minFilter=THREE.LinearMipmapLinearFilter;loaded.magFilter=THREE.LinearFilter;
          loaded.generateMipmaps=true;loaded.anisotropy=8;loaded.needsUpdate=true;
          for(const material of terrainMaterials){
            material[key]=loaded;
            if(key==='map')material.color.set(0xfff3df);
            if(key==='normalMap')material.normalScale.set(.30,.30);
            material.needsUpdate=true;
          }
          assetMapsLoaded++;
        },undefined,()=>{/* Procedural fallback on failed read */});
        loadedTextures.push(tx);
      }catch{}
    }
  }

  function installTerrainShader(material,mode){
    material.onBeforeCompile=shader=>{
    shader.uniforms.tSandTracks=uniformTrack;shader.uniforms.uTrackSpan=uniformSpan;shader.uniforms.uDiveSwells=uniformSwell;shader.uniforms.uDiveAxes=uniformAxes;
    // A static tile still normalizes its original normal, exactly as the old
    // zero-slope path. Trace-only tiles retain the original trace stencil and
    // addition order; full mode keeps the original pressure-front evaluation.
    const normalSuffix=mode===TERRAIN_VERTEX_STATIC?
      'objectNormal=normalize(objectNormal+vec3(-0.,0.,-0.));':
      `float slopeX=(${mode===TERRAIN_VERTEX_TRACE?'traceH':'surfaceH'}(position.xz+vec2(.29,0.))-${mode===TERRAIN_VERTEX_TRACE?'traceH':'surfaceH'}(position.xz-vec2(.29,0.)))/.58;
        float slopeZ=(${mode===TERRAIN_VERTEX_TRACE?'traceH':'surfaceH'}(position.xz+vec2(0.,.29))-${mode===TERRAIN_VERTEX_TRACE?'traceH':'surfaceH'}(position.xz-vec2(0.,.29)))/.58;
        objectNormal=normalize(objectNormal+vec3(-slopeX,0.,-slopeZ));`;
    const heightSuffix=mode===TERRAIN_VERTEX_STATIC?
      'vDiveRelief=0.;transformed.y+=0.;vDesertP=transformed;':
      mode===TERRAIN_VERTEX_TRACE?
      'vDiveRelief=0.;transformed.y+=traceH(position.xz);vDesertP=transformed;':
      'vDiveRelief=swellH(position.xz);transformed.y+=traceH(position.xz)+vDiveRelief;vDesertP=transformed;';
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vDesertP;varying float vDiveRelief;\n'+(mode===TERRAIN_VERTEX_STATIC?'':trackGLSL))
      .replace('#include <beginnormal_vertex>','#include <beginnormal_vertex>\n'+normalSuffix)
      .replace('#include <begin_vertex>','#include <begin_vertex>\n'+heightSuffix);
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>','#include <common>\nvarying vec3 vDesertP;varying float vDiveRelief;\n'+trackGLSL+'\n'+noiseGLSL+'\n'+aerialPerspectiveGLSL)
      .replace('#include <color_fragment>',`#include <color_fragment>
        vec2 p=vDesertP.xz;
        float broad=fb(p*.028),mottle=fb(p*.095+vec2(8.,-7.));
        float desertDistance=length(cameraPosition-vDesertP);
        float nearFade=1.-smoothstep(24.,88.,desertDistance);
        // Broad, irregular wind belts complement the filtered real normal map.
        // No high-frequency hash/screen derivatives: remove the R1 dot-grid.
        vec2 q=p+vec2(fb(p*.025+7.1),fb(p*.032-4.7))*19.;
        float phase=dot(q,vec2(-.638,.77))*1.64+fb(q*.093)*7.6;
        float wave=.5+.5*sin(phase);
        float footprint=fwidth(phase);
        float crest=(smoothstep(.32,.88,wave)-.48)*(1.-smoothstep(.42,1.65,footprint))*nearFade;
        float macro=1.10+.20*broad+.065*mottle;
        diffuseColor.rgb*=macro+crest*.062;
        diffuseColor.rgb*=mix(vec3(.98,.95,.91),vec3(1.13,1.06,.96),broad);
        vec4 tr=traceAt(p);float cut=tr.g;float edge=tr.r;
        float choppy=fb(p*.83),loose=fb(p*.19+3.7);
        float dark=cut*(.72+.28*choppy);
        diffuseColor.rgb*=mix(vec3(1.),vec3(.23,.19,.16),dark*.88);
        diffuseColor.rgb*=1.+edge*(.27+.22*loose);
        diffuseColor.rgb*=1.-tr.b*(.14+.13*loose);
        // Freshly churned grains are brighter along the ridge and darker at
        // its edges; physically shaded terrain normals supply the main relief.
        float turned=tr.a*(.12+.10*choppy);
        diffuseColor.rgb*=1.+turned*(1.-cut)-min(.13,abs(vDiveRelief)*.075)*(.4+.6*loose);
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor=mix(roughnessFactor,.94,.85);')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular*=.64;')
      .replace('#include <fog_fragment>', `
        #if defined(USE_FOG) && defined(FOG_EXP2)
          gl_FragColor.rgb=aerialTerrain(gl_FragColor.rgb,vDesertP,cameraPosition,
            desertDistance,vFogDepth,fogDensity,fogColor,
            normalize(vec3(${CINEMA_SUN.x.toFixed(1)},${CINEMA_SUN.y.toFixed(1)},${CINEMA_SUN.z.toFixed(1)})));
        #else
          #include <fog_fragment>
        #endif
      `);
    };
    material.customProgramCacheKey=()=>mode===TERRAIN_VERTEX_FULL?'sand-v6-physical-submerged-wake|aerial-path-v1-branch|groove-relief-r3':'sand-v6-physical-submerged-wake|aerial-path-v1-branch|groove-relief-r3|vertex-mode-'+mode;
  }
  if(vertexSpecialization)terrainMaterials.forEach(installTerrainShader);
  else installTerrainShader(terrainMaterial,TERRAIN_VERTEX_FULL);
  const extent=worldSize+230,N=512;
  const geometry=new THREE.PlaneGeometry(extent,extent,N,N);geometry.rotateX(-Math.PI/2);
  const pos=geometry.attributes.position;
  for(let i=0;i<pos.count;i++){
    const x=pos.getX(i),z=pos.getZ(i);
    const outside=Math.max(0,Math.hypot(x,z)-worldSize*.78);
    // Outside the playable region only, deepen the distant soft silhouette
    // without introducing collision mismatch anywhere in the arena.
    const distant=clamp(outside/58,0,1)*(2.5*Math.sin(x*.034+Math.sin(z*.021)*2.8)+1.7*Math.cos(z*.041-x*.019));
    pos.setY(i,terrainHeight(x,z)+distant);
  }
  geometry.computeVertexNormals();
  // Lossless spatial partition: copy the globally computed normals, positions and
  // UVs verbatim, then retain the exact PlaneGeometry triangle winding/diagonal.
  // Adjacent tiles share identical seam vertices, not independently rebuilt normals.
  const terrainTiles=[],tileCells=64,tileVertices=tileCells+1;
  const coverage=vertexSpecialization?createTerrainVertexCoverage({atlasSize:trackN,span,extent,tilesPerAxis:N/tileCells}):null;
  for(let tz=0;tz<N/tileCells;tz++)for(let tx=0;tx<N/tileCells;tx++){
    const tile=new THREE.BufferGeometry();
    for(const name of ['position','normal','uv']){
      const src=geometry.getAttribute(name),stride=src.itemSize,arr=new Float32Array(tileVertices*tileVertices*stride);
      for(let y=0;y<tileVertices;y++){
        const start=((tz*tileCells+y)*(N+1)+tx*tileCells)*stride;
        arr.set(src.array.subarray(start,start+tileVertices*stride),y*tileVertices*stride);
      }
      tile.setAttribute(name,new THREE.BufferAttribute(arr,stride));
    }
    const index=new Uint16Array(tileCells*tileCells*6);let k=0;
    for(let z=0;z<tileCells;z++)for(let x=0;x<tileCells;x++){
      const a=x+tileVertices*z,b=a+tileVertices,c=b+1,d=a+1;
      index[k++]=a;index[k++]=b;index[k++]=d;index[k++]=b;index[k++]=c;index[k++]=d;
    }
    tile.setIndex(new THREE.BufferAttribute(index,1));
    tile.computeBoundingBox();tile.computeBoundingSphere();
    // Vertex shader trenches displace only Y by -.62..+.31; pad conservatively.
    tile.boundingBox.min.y-=1.5;tile.boundingBox.max.y+=4.5;tile.boundingSphere.radius+=4.5;
    const mesh=new THREE.Mesh(tile,vertexSpecialization&&!requireMenuWarmup?terrainMaterials[TERRAIN_VERTEX_STATIC]:terrainMaterial);mesh.receiveShadow=true;
    mesh.frustumCulled=true;mesh.name='v3-physical-dune-tile-'+tx+'-'+tz;
    group.add(mesh);terrainTiles.push(mesh);
  }
  const drawWithTerrainBoxCull=createTerrainBoxCull(terrainTiles,group,terrainMaterials);
  geometry.dispose();
  const stampLast=new Map(),wakeLast=new Map();let updateClock=0,stampCount=0,trackDirty=false,lastAge=-Infinity,ageDirty=false,trackUploads=0,ageOnlyUploads=0;
  // A minimum normalized distance field defines the entire trench cross-section
  // once, irrespective of the route's sample count. It prevents per-stamp caps,
  // repeated shoulder embossing and tooth-like intersections.
  const lifetime=createGrooveLifetime(trackN,bytes),{field,rgbTime}=lifetime,tileWide=Math.ceil(trackN/16);
  // Keep GPU occupancy tied to the texture version. During unflushed idle
  // aging the previous texture may still contain retired bytes, so don't
  // disable vertex displacement early. At an upload boundary the lifetime's
  // conservative active blocks cover every actually nonzero channel.
  let trackModeVersion=-1,uploadedOccupancyVersion=-1,hadSwells=false;
  let specializationEnabled=!!coverage&&!requireMenuWarmup,classifiedModes=null,qaSpecializationOverride=false;
  function assignTerrainVertexModes(){
    for(let i=0;i<terrainTiles.length;i++){
      const next=terrainMaterials[specializationEnabled?classifiedModes[i]:TERRAIN_VERTEX_FULL];
      if(terrainTiles[i].material!==next)terrainTiles[i].material=next;
    }
  }
  // Private same-context A/B control for independent QA. No player setting,
  // geometry/texture mutation, camera reinitialization or program creation.
  function setVertexSpecialization(enabled){
    if(!coverage)return false;
    qaSpecializationOverride=true;specializationEnabled=!!enabled;
    assignTerrainVertexModes();
    return specializationEnabled;
  }
  function updateTerrainVertexModes(){
    if(!coverage)return;
    let changed=false;
    if(trackModeVersion!==tracks.version){
      const version=lifetime.activeTileVersion();
      // Bytes may change inside an already active block without changing
      // its conservative support. Re-classify only on membership changes.
      if(version!==uploadedOccupancyVersion){
        coverage.refreshUploadedTrace(lifetime.visitActiveTiles);
        uploadedOccupancyVersion=version;changed=true;
      }
      trackModeVersion=tracks.version;
    }
    const hasSwells=activeSwells>0;
    // While any pressure front is live, all tiles already share FULL stock
    // material. Keep refreshing the uploaded trace occupancy above, but
    // avoid classifying/switching materials again during the pressure phase.
    // Reclassify once on entry and once after the LAST active front clears.
    if(hasSwells===hadSwells&&(hasSwells||!changed))return;
    hadSwells=hasSwells;
    classifiedModes=coverage.updateModes(swellCenters,hasSwells);
    if(specializationEnabled)assignTerrainVertexModes();
  }
  // Prepare the existing three vertex programs in the ready/menu after all
  // PBR maps arrive. Until then production keeps the original FULL material,
  // including if Start is pressed early or compile is unsupported/fails.
  // Do not switch on new program variants halfway through gameplay.
  const vertexWarmup=coverage?createTerrainMenuWarmup(terrainMaterials,()=>{
    if(requireMenuWarmup&&!qaSpecializationOverride){specializationEnabled=true;assignTerrainVertexModes();}
  }):null;
  function prepareVertexVariants(renderer,camera,lighting,ready){
    if(!vertexWarmup)return false;
    return vertexWarmup.prepare({ready,assetsReady:assetMapsLoaded===3,disposed,renderer,camera,scene,
      makeGroup:()=>{const warmGroup=new THREE.Group();for(const material of terrainMaterials){
        const reference=new THREE.Mesh(terrainTiles[0].geometry,material);
        reference.receiveShadow=true;warmGroup.add(reference);
      }return warmGroup;},attach:group=>lighting?.attach?.(group)});
  }
  updateTerrainVertexModes();
  const smooth=(a,b,v)=>{const t=clamp((v-a)/(b-a),0,1);return t*t*(3-2*t);};
  function stamp(x0,z0,x1,z1,r0,r1){
    const dx=x1-x0,dz=z1-z0,L2=dx*dx+dz*dz;if(L2<.000025)return;
    const rad=Math.max(r0,r1)*1.82;
    const ix0=clamp(Math.floor((Math.min(x0,x1)-rad+half)*inv),0,trackN-1),ix1=clamp(Math.ceil((Math.max(x0,x1)+rad+half)*inv),0,trackN-1);
    const iz0=clamp(Math.floor((Math.min(z0,z1)-rad+half)*inv),0,trackN-1),iz1=clamp(Math.ceil((Math.max(z0,z1)+rad+half)*inv),0,trackN-1);
    for(let iz=iz0;iz<=iz1;iz++){
      const z=(iz+.5)/inv-half;
      for(let ix=ix0;ix<=ix1;ix++){
        const x=(ix+.5)/inv-half,t=clamp(((x-x0)*dx+(z-z0)*dz)/L2,0,1);
        const zx=x-x0-dx*t,zz=z-z0-dz*t,r=lerp(r0,r1,t),distance2=zx*zx+zz*zz,i=iz*trackN+ix;
        if(distance2>r*r*1.82*1.82)continue;
        const d=Math.sqrt(distance2)/r;
        if(Math.fround(d)>field[i]&&lastElapsed-rgbTime[i]<=34)continue;
        if(lifetime.stampTrench(i,d,(iz>>4)*tileWide+(ix>>4)))trackDirty=true;
      }
    }
    stampCount++;
  }
  // Deposited sand is a low, positive wake; unlike a surface worm it does
  // not excavate a deep trench, and an older trench is still retained in RGB.
  function stampWake(x0,z0,x1,z1,r0,r1){
    const dx=x1-x0,dz=z1-z0,L2=dx*dx+dz*dz;if(L2<.000025)return;
    const rad=Math.max(r0,r1)*1.65;
    const ix0=clamp(Math.floor((Math.min(x0,x1)-rad+half)*inv),0,trackN-1),ix1=clamp(Math.ceil((Math.max(x0,x1)+rad+half)*inv),0,trackN-1);
    const iz0=clamp(Math.floor((Math.min(z0,z1)-rad+half)*inv),0,trackN-1),iz1=clamp(Math.ceil((Math.max(z0,z1)+rad+half)*inv),0,trackN-1);
    let changed=false;
    for(let iz=iz0;iz<=iz1;iz++){
      const z=(iz+.5)/inv-half;
      for(let ix=ix0;ix<=ix1;ix++){
        const x=(ix+.5)/inv-half,t=clamp(((x-x0)*dx+(z-z0)*dz)/L2,0,1);
        const zx=x-x0-dx*t,zz=z-z0-dz*t,d=Math.sqrt(zx*zx+zz*zz)/lerp(r0,r1,t);
        if(d>1.65)continue;
        const ridge=(1-smooth(.06,.92,d))*.78+.29*smooth(.73,1.08,d)*(1-smooth(1.08,1.65,d));
        const i=iz*trackN+ix,v=Math.round(ridge*255);
        if(lifetime.stampWake(i,v,(iz>>4)*tileWide+(ix>>4)))changed=true;
      }
    }
    if(changed){wakeStamps++;trackDirty=true;}
  }
  function stroke(previous,current,stampFn=stamp){
    // Midpoint quadratic arc, with blended radius and subdivisions bounded by
    // texel scale. The final half-segment remains joined to the live worm head.
    const old=previous.prior||previous;
    const begin={x:(old.x+previous.x)*.5,z:(old.z+previous.z)*.5,r:(old.r+previous.r)*.5};
    const end={x:(previous.x+current.x)*.5,z:(previous.z+current.z)*.5,r:(previous.r+current.r)*.5};
    const length=Math.hypot(end.x-begin.x,end.z-begin.z);
    const count=Math.max(1,Math.ceil(length/(.5/inv)));
    let from=begin;
    for(let i=1;i<=count;i++){
      const t=i/count,u=1-t;
      const to={x:u*u*begin.x+2*u*t*previous.x+t*t*end.x,z:u*u*begin.z+2*u*t*previous.z+t*t*end.z,r:u*u*begin.r+2*u*t*previous.r+t*t*end.r};
      stampFn(from.x,from.z,to.x,to.z,from.r,to.r);from=to;
    }
    // Cover the tiny live gap only near the beginning; subsequent arcs meet at
    // exact shared midpoints, avoiding sharp forward links that cut corners.
    if(!previous.prior)stampFn(previous.x,previous.z,end.x,end.z,previous.r,end.r);
  }
  // Soft, irregular camera-facing billboards, larger than hardware point-sprite caps.
  // Genuine volume comes from sorted translucent layers and varying ground contact.
  const P=520,particles=Array.from({length:P},()=>({life:0,max:1,x:0,y:0,z:0,vx:0,vy:0,vz:0,r:0,k:0,seed:0}));
  let head=0,emitClock=0,lastElapsed=-1,surfaceTick=0;
  let lastBurstTime=-1;
  const random=rng(310473);
  const centers=new Float32Array(P*3), radii=new Float32Array(P), alphas=new Float32Array(P), seeds=new Float32Array(P);
  const quad=new THREE.PlaneGeometry(1,1),cloudGeo=new THREE.InstancedBufferGeometry();
  cloudGeo.index=quad.index;for(const attr of ['position','uv'])cloudGeo.setAttribute(attr,quad.attributes[attr]);
  cloudGeo.setAttribute('aCenter',new THREE.InstancedBufferAttribute(centers,3).setUsage(THREE.DynamicDrawUsage));
  cloudGeo.setAttribute('aRadius',new THREE.InstancedBufferAttribute(radii,1).setUsage(THREE.DynamicDrawUsage));
  cloudGeo.setAttribute('aAlpha',new THREE.InstancedBufferAttribute(alphas,1).setUsage(THREE.DynamicDrawUsage));
  cloudGeo.setAttribute('aSeed',new THREE.InstancedBufferAttribute(seeds,1).setUsage(THREE.DynamicDrawUsage));cloudGeo.instanceCount=0;
  const cloudMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,depthTest:true,side:THREE.DoubleSide,
    vertexShader:`attribute vec3 aCenter;attribute float aRadius,aAlpha,aSeed;varying vec2 vUV;varying float vAlpha,vSeed,vDepth;
       void main(){vec4 mv=modelViewMatrix*vec4(aCenter,1.);vDepth=-mv.z;mv.xy+=position.xy*aRadius;gl_Position=projectionMatrix*mv;vUV=uv;vAlpha=aAlpha;vSeed=aSeed;}`,
    fragmentShader:`
      varying vec2 vUV;varying float vAlpha,vSeed,vDepth;
      `+noiseGLSL+`
      void main(){
        vec2 q=(vUV-.5)*2.;vec2 warp=vec2(fb(q*3.4+vSeed),fb(q*3.4-vSeed))-.5;
        float d=length(q+warp*.37),rho=fb(q*5.1+vSeed*1.7)*.66+valNoise(q*11.4-vSeed)*.34;
        float density=pow(max(0.,1.-d*d),1.85)*smoothstep(.15,.67,rho);
        float light=clamp(.56-q.x*.22+q.y*.34+rho*.26,0.,1.);
        vec3 shadow=vec3(.115,.075,.044),sun=vec3(.54,.37,.20);
        vec3 color=mix(shadow,sun,light);
        float fog=1.-exp(-vDepth*vDepth*.000075);
        color=mix(color,vec3(.43,.34,.24),fog*.72);
        float nearCamera=smoothstep(3.2,8.2,vDepth);
        gl_FragColor=vec4(color,vAlpha*density*nearCamera);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const cloud=new THREE.Mesh(cloudGeo,cloudMat);cloud.frustumCulled=false;cloud.renderOrder=12;cloud.name='v3-sand-dust-volume';group.add(cloud);
  // Feather-light drifting grains interlock with each billowing volume.
  const SPRAY_N=420,grainN=P*2+SPRAY_N;
  const grainPos=new Float32Array(grainN*3),grainAlpha=new Float32Array(grainN);
  const sprayPool=Array.from({length:SPRAY_N},()=>({life:0,max:1,x:0,y:0,z:0,vx:0,vy:0,vz:0,brightness:0}));
  let sprayHead=0,activeSpray=0;
  const grainGeo=new THREE.BufferGeometry();grainGeo.setAttribute('position',new THREE.BufferAttribute(grainPos,3).setUsage(THREE.DynamicDrawUsage));grainGeo.setAttribute('aOpacity',new THREE.BufferAttribute(grainAlpha,1).setUsage(THREE.DynamicDrawUsage));grainGeo.setDrawRange(0,0);
  const grainMat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,
    vertexShader:`attribute float aOpacity;varying float vAlpha;void main(){vec4 mv=modelViewMatrix*vec4(position,1.);gl_Position=projectionMatrix*mv;gl_PointSize=clamp(44./max(1.,-mv.z),1.,3.5);vAlpha=aOpacity;}`,
    fragmentShader:`varying float vAlpha;void main(){float d=length(gl_PointCoord-.5)*2.;gl_FragColor=vec4(.52,.36,.20,vAlpha*(1.-smoothstep(.45,1.,d)));}`});
  const grains=new THREE.Points(grainGeo,grainMat);grains.frustumCulled=false;grains.renderOrder=13;group.add(grains);
  function puff(x,z,y,r,strength,angle,surface=false){
    const p=particles[head++%P], a=random()*TAU, s=(.9+random()*1.9)*strength;
    p.x=x+(random()-.5)*r*.48;p.y=y+.15+random()*.30;p.z=z+(random()-.5)*r*.48;
    p.vx=Math.cos(a)*s*.45-Math.cos(angle)*strength*.72+.32;p.vz=Math.sin(a)*s*.45-Math.sin(angle)*strength*.72+.15;p.vy=(.45+random()*1.18)*strength;
    // Fewer emitted puffs may otherwise survive ring-buffer overwrites longer
    // than legacy clouds. Bound the surface lifetime/expansion/opacity so
    // concentrated drift does not raise the translucent billboard budget.
    p.surface=surface;p.life=p.max=(1.05+random()*1.10+strength*.13)*(surface?.80:1);p.r=r*(1.25+random()*.85);p.k=(.31+random()*.29)*clamp(strength*.58,.18,1.)*(surface?.90:1);p.seed=random()*220;
  }
  // Physical granular ejecta share the existing grain draw call. Gravity and
  // terrain contact distinguish them from fine, slowly drifting dust volumes.
  function eject(x,z,r,angle,count,force){
    for(let i=0;i<count;i++){
      const p=sprayPool[sprayHead++%SPRAY_N];
      const side=i%2?1:-1,yaw=angle+side*(.65+random()*1.45);
      const along=(random()-.42)*r,lat=side*(.35+random()*.48)*r;
      p.x=x+Math.cos(angle)*along-Math.sin(angle)*lat;
      p.z=z+Math.sin(angle)*along+Math.cos(angle)*lat;
      p.y=terrainHeight(p.x,p.z)+.1+random()*.25;
      const speed=(1.4+random()*3.2)*force;
      p.vx=Math.cos(yaw)*speed;p.vz=Math.sin(yaw)*speed;
      p.vy=(2.7+random()*3.4)*force;
      p.life=p.max=.7+random()*.65;p.brightness=.42+random()*.43;
    }
  }
  function reset(){
    lifetime.reset();trackDirty=false;ageDirty=false;lastAge=-Infinity;trackUploads=ageOnlyUploads=0;tracks.needsUpdate=true;stampLast.clear();wakeLast.clear();stampCount=wakeStamps=sandBursts=activeSwells=0;
    for(const c of swellCenters)c.set(0,0,1,0);
    if(coverage){coverage.reset();trackModeVersion=-1;uploadedOccupancyVersion=-1;hadSwells=false;updateTerrainVertexModes();}
    lastBurstTime=-1;for(const p of particles)p.life=0;for(const p of sprayPool)p.life=0;sprayHead=activeSpray=0;cloudGeo.instanceCount=0;grainGeo.setDrawRange(0,0);lastElapsed=-1;emitClock=0;updateClock=0;surfaceTick=0;
  }
  function update(state,camera,dt=0){
    if(!state?.player)return;
    if(Number.isFinite(state.elapsed)&&state.elapsed<lastElapsed-.1)reset();
    const elapsedBefore=lastElapsed;
    lastElapsed=state.elapsed||0;
    if(lifetime.setTime(lastElapsed)){tracks.needsUpdate=true;stampLast.clear();wakeLast.clear();lastAge=-Infinity;trackDirty=false;ageDirty=false;}
    const timeJump=elapsedBefore>=0&&lastElapsed-elapsedBefore>.5;
    const worms=state.worms||[], hero=state.player;updateClock+=dt;emitClock+=dt;
    activeSwells=0;
    const sorted=worms.filter(w=>w.alive!==false&&diving(w)&&progress(w)>.015&&Math.hypot(hero.x-w.x,hero.z-w.z)<85).sort((a,b)=>(a.id===hero.id?-1:b.id===hero.id?1:Math.hypot(hero.x-a.x,hero.z-a.z)-Math.hypot(hero.x-b.x,hero.z-b.z)));
    function addSwell(w,x,z,r,v,scale=1){
      if(activeSwells>=SWELL_N)return;
      const angle=w.angle||0,amplitude=clamp(r*(.34+.31*v)*v*scale,.0,1.68);
      swellCenters[activeSwells].set(x,z,clamp(r,1.28,4.6),amplitude);
      swellAxes[activeSwells].set(Math.cos(angle),Math.sin(angle),0,0);activeSwells++;
    }
    for(const w of sorted){
      const r=w.size||1,v=progress(w);
      addSwell(w,w.x,w.z,r,v);
      // The pressure front extends onto the first buried body segment instead
      // of becoming a round bubble moving independently of the creature.
      if(w.id===hero.id&&w.body?.length>3){
        const b=w.body[Math.min(w.body.length-1,Math.max(2,Math.floor(w.body.length*.15)))];
        const bv=clamp(Number.isFinite(b.diveDepth)?b.diveDepth/Math.max(.001,w.diveDepth||r):v,0,1)*v;
        if(bv>.12&&Math.hypot(w.x-b.x,w.z-b.z)>r*.75)addSwell(w,b.x,b.z,r*.86,bv,.45);
      }
    }
    for(let i=activeSwells;i<SWELL_N;i++)swellCenters[i].w=0;
    // Gameplay events are valid for one fixed step, while render may repeat.
    // Deduplicate by elapsed so a held input never replays the same burst.
    if(lastBurstTime!==state.elapsed){
      lastBurstTime=state.elapsed;
      for(const e of state.events||[]){
        if(!['dive-enter','dive-surface','dive-exit'].includes(e.type))continue;
        if(Math.hypot(hero.x-e.x,hero.z-e.z)>72)continue;
        const w=worms.find(w=>w.id===e.id)||hero,r=w.size||1,angle=w.angle||0;
        const exit=e.type!=='dive-enter';
        const count=e.type==='dive-exit'?5:12;
        for(let i=0;i<count;i++){
          const side=i%2?1:-1,along=(random()-.45)*r*1.5;
          const lateral=side*r*(.45+random()*.65);
          const x=e.x+Math.cos(angle)*along-Math.sin(angle)*lateral,z=e.z+Math.sin(angle)*along+Math.cos(angle)*lateral;
          puff(x,z,terrainHeight(x,z)+.15,r*(.7+random()*.52),exit?2.35:1.8,angle);
        }
        eject(e.x,e.z,r,angle,e.type==='dive-exit'?18:52,exit?1.2:1);
        sandBursts++;
      }
    }
    const stampTick=updateClock>=.032;
    if(stampTick){
      updateClock%=.032;
      for(const w of worms){
        if(w.alive===false||Math.hypot(hero.x-w.x,hero.z-w.z)>105){stampLast.delete(w.id);wakeLast.delete(w.id);continue;}
        const airborne=(w.jumpHeight||0)>.3||w.airborne;
        if(airborne){stampLast.delete(w.id);wakeLast.delete(w.id);continue;}
        const submerged=progress(w)>.54,history=submerged?wakeLast:stampLast;
        (submerged?stampLast:wakeLast).delete(w.id);
        const prev=history.get(w.id),r=clamp((w.size||1)*(submerged?.81:1.02),.72,4.0)*(w.drifting?1.40:1.);
        const distance=prev?Math.hypot(prev.x-w.x,prev.z-w.z):Infinity;
        if(distance<.18)continue;
        const current={x:w.x,z:w.z,r:prev&&distance<12?lerp(prev.r,r,.42):r};
        if(prev&&distance<12){
          stroke(prev,current,submerged?stampWake:stamp);
          current.prior={x:prev.x,z:prev.z,r:prev.r};
        }
        history.set(w.id,current);
      }
    }
    // Every tile is sampled at most once per 0.4 seconds while fading.
    // Spread up to 48 due tiles (12,288 texels) across existing trace ticks.
    // While idle, age CPU work is still bounded but texture uploads are
    // coalesced to at most 4/sec; moving stamps flush both kinds together.
    // Explicit large game-time seeks reconcile all due cells immediately.
    const stamped=trackDirty;
    if(timeJump||stampTick){
      if(lifetime.retire(timeJump?Infinity:48))ageDirty=true;
    }
    if(trackDirty||(ageDirty&&(timeJump||(stampTick&&lastElapsed-lastAge>=.25-1e-7)))){
      tracks.needsUpdate=true;trackDirty=false;ageDirty=false;lastAge=lastElapsed;
      trackUploads++;if(!stamped)ageOnlyUploads++;
    }
    updateTerrainVertexModes();
    if(emitClock>=.038 && state.status!=='ready' && (state.elapsed||0)>.12){
      emitClock%=.038;
      const phase=surfaceTick++;
      for(const w of worms){
        if(w.alive===false||Math.hypot(hero.x-w.x,hero.z-w.z)>75||(w.jumpHeight||0)>.4||w.airborne)continue;
        const r=w.size||1,a=w.angle||0, strong=w.boosting||w.drifting,depth=progress(w),force=strong?2.4:transitioning(w)?1.5:depth>.54?.48:.72;
        const ca=Math.cos(a),sa=Math.sin(a);
        const x=w.x-ca*r*.8,z=w.z-sa*r*.8;
        // Real dive pressure fronts and granular entry/emergence stay on the
        // existing path. Directional surface dust is purely visual.
        if(!transitioning(w)&&depth===0){
          const plan=surfaceDustPlan(w,w.id===hero.id,phase);
          for(const d of plan.head){
            const sx=w.x-ca*r*d.rear-sa*d.side*r*d.lat,sz=w.z-sa*r*d.rear+ca*d.side*r*d.lat;
            puff(sx,sz,terrainHeight(sx,sz),r*d.radius,plan.force,d.axis,true);
          }
          const tailAvailable=w.id===hero.id&&w.body?.length>4;
          if(plan.tail&&tailAvailable){
            const b=w.body[Math.min(w.body.length-1,Math.floor(w.body.length*.27))],d=plan.tail;
            const sx=b.x-ca*r*d.rear-sa*d.side*r*d.lat,sz=b.z-sa*r*d.rear+ca*d.side*r*d.lat;
            puff(sx,sz,terrainHeight(sx,sz),r*d.radius,d.force,d.axis,true);
          }
          // Every legacy puff used ten random samples. Advance over omitted
          // surface puffs so later dive/event/ballistic spray randomness is
          // identical for the same fixed simulation and render steps.
          const legacyCount=2+(w.id===hero.id&&strong?2:0)+(tailAvailable?1:0);
          const emitted=plan.head.length+(plan.tail&&tailAvailable?1:0);
          for(let i=emitted*10;i<legacyCount*10;i++)random();
          continue;
        }
        if(transitioning(w)&&w.id===hero.id)eject(x,z,r,a,4,.72);
        for(let side of [-1,1]){
          const sx=x-Math.sin(a)*side*r*(.86+depth*.30),sz=z+Math.cos(a)*side*r*(.86+depth*.30);
          puff(sx,sz,terrainHeight(sx,sz)+depth*.17,r*(strong?1.8:depth>.54?.78:1.35),force,a);
          if(w.id===hero.id&&strong)puff(sx,sz,terrainHeight(sx,sz)+.2,r*1.7,force,a);
        }
        if(w.id===hero.id&&w.body?.length>4){
          const b=w.body[Math.min(w.body.length-1,Math.floor(w.body.length*.27))];
          if(depth<.54)puff(b.x,b.z,terrainHeight(b.x,b.z),r*1.8,force*.77,a);
        }
      }
    }
    const alive=[];let g=0;
    for(const p of particles){
      if(p.life<=0)continue;
      p.life-=dt;if(p.life<=0)continue;
      p.x+=p.vx*dt;p.y+=p.vy*dt;p.z+=p.vz*dt;p.vx*=Math.exp(-.78*dt);p.vz*=Math.exp(-.78*dt);p.vy*=Math.exp(-.84*dt);
      alive.push(p);
    }
    if(camera)alive.sort((a,b)=>(b.x-camera.position.x)**2+(b.y-camera.position.y)**2+(b.z-camera.position.z)**2-((a.x-camera.position.x)**2+(a.y-camera.position.y)**2+(a.z-camera.position.z)**2));
    for(let i=0;i<alive.length;i++){
      const p=alive[i],life=p.life/p.max,age=1-life,k=i*3;
      centers[k]=p.x;centers[k+1]=p.y;centers[k+2]=p.z;radii[i]=p.r*(1+age*(p.surface?1.20:2.4));alphas[i]=p.k*Math.sin(Math.PI*clamp(life,0,1))*.93;seeds[i]=p.seed;
      for(let j=0;j<2&&g<grainN;j++,g++){
        const a=p.seed+j*3.14159,rr=p.r*(.4+age*(p.surface?1.05:1.7));grainPos[g*3]=p.x+Math.cos(a+age)*rr;grainPos[g*3+1]=p.y+Math.sin(a*2.+age*3.)*rr*.55;grainPos[g*3+2]=p.z+Math.sin(a+age)*rr;grainAlpha[g]=alphas[i]*.51;
      }
    }
    activeSpray=0;
    for(const p of sprayPool){
      if(p.life<=0)continue;
      p.life-=dt;if(p.life<=0)continue;
      p.vy-=9.8*dt;p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;
      p.vx*=Math.exp(-.7*dt);p.vz*=Math.exp(-.7*dt);
      const ground=terrainHeight(p.x,p.z)+.07;
      if(p.y<ground){
        p.y=ground;
        if(p.vy<-.45){p.vy=-p.vy*.14;p.vx*=.32;p.vz*=.32;p.life=Math.min(p.life,.18);}
        else{p.life=0;continue;}
      }
      if(g>=grainN)break;
      const life=clamp(p.life/p.max,0,1);
      grainPos[g*3]=p.x;grainPos[g*3+1]=p.y;grainPos[g*3+2]=p.z;
      grainAlpha[g]=p.brightness*Math.min(1,life*3.2);g++;activeSpray++;
    }
    cloudGeo.instanceCount=alive.length;for(const k of ['aCenter','aRadius','aAlpha','aSeed'])cloudGeo.attributes[k].needsUpdate=true;
    grainGeo.setDrawRange(0,g);grainGeo.attributes.position.needsUpdate=true;grainGeo.attributes.aOpacity.needsUpdate=true;
  }
  return {group,update,reset,prepareVertexVariants,setVertexSpecialization,drawWithTerrainBoxCull,
    metrics:()=>({terrainVertexModes:specializationEnabled?coverage.metrics():{static:0,traceOnly:0,full:terrainTiles.length,classifiedUploads:coverage?.metrics().classifiedUploads||0,pressureFallback:false},terrainVertexWarmup:vertexWarmup?.metrics()??null,traceStamps:stampCount,wakeStamps,sandBursts,activeSwells,activeSpray,dustBillboards:cloudGeo.instanceCount,assetMapsLoaded,dynamicTrackAtlas:trackN,grooveLifetime:{...lifetime.metrics(),trackUploads,ageOnlyUploads},terrainTriangles:N*N*2,tileCount:terrainTiles.length}),
    dispose(){disposed=true;for(const tx of loadedTextures)tx.dispose();scene.remove(group);tracks.dispose();for(const material of terrainMaterials)material.dispose();for(const tile of terrainTiles)tile.geometry.dispose();cloudMat.dispose();cloudGeo.dispose();quad.dispose();grainMat.dispose();grainGeo.dispose();}};
}
