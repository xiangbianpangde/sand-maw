import * as THREE from 'three';
import {cinematicPixelRatio} from './render-budget.js';
import {createFrameProfiler} from './frame-profiler.js';
import {createRiderV3} from './rider-v3.js';
import {installRiderReadability} from './rider-readability.js';
import {createWormV3} from './worm-v3.js';
import {createMawCollarGeometry,mawHideUV} from './worm-mouth.js';
import {createMawInnerThroatGeometry} from './worm-maw-throat.js';
import {createDesertV3} from './desert-v3.js';
import {CINEMA_SUN,CINEMA_FOG,createCinematicLighting,centerSunShadow} from './cinematic-lighting.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {billboardBounds,selectVisibleLabels} from './label-layout.js';
import {GAME_CONFIG} from './gameplay.js';
import {cinematicChaseProfile,chaseHeadClearance,chaseHeadVerticalDip} from './camera-framing.js';
import {createOuterErgGeometry,createOuterErgMaterial} from './outer-erg.js';

const TAU = Math.PI * 2;
const clamp = (v,a,b)=>Math.max(a,Math.min(b,v));
const lerp=(a,b,t)=>a+(b-a)*t;
const damp=(dt,k)=>1-Math.exp(-Math.max(0,dt)*k);
const angDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
import {terrainHeight as sandHeight} from './terrain.js';
export {sandHeight};
function randomSeed(seed=39122) {
  let a=seed>>>0;return ()=>{a=(1664525*a+1013904223)>>>0;return a/4294967296;};
}
const MOBILE = typeof window !== 'undefined' && (window.innerWidth < 760 || window.matchMedia?.('(pointer: coarse)').matches);
const Y=new THREE.Vector3(0,1,0), X=new THREE.Vector3(1,0,0);
const v3=(x,y,z)=>new THREE.Vector3(x,y,z);

function shellGeometry(lite=false) {
  // Lathed radial armor: tight amber seams separated by rounded chitin bands.
  const profile=[
    [0,-.63],[.52,-.62],[.75,-.53],[.92,-.38],[1,-.19],
    [.94,-.06],[.84,.00],[.98,.10],[1,.27],[.87,.40],[.59,.58],[0,.63],
  ];
  const source=lite?[[0,-.63],[.70,-.55],[.98,-.15],[.85,.10],[.96,.25],[.59,.58],[0,.63]]:profile;
  const g=new THREE.LatheGeometry(source.map(([x,y])=>new THREE.Vector2(x,y)),lite?6:12);
  g.rotateZ(-Math.PI/2); return g;
}
export function cinematicHeadGeometry(){
  const profile=[[0,-1.0],[.45,-.93],[.80,-.64],[.99,-.20],[1.03,.17],[.97,.48],[.91,.69],[.80,.79],[.66,.80]];
  const pts=[];
  for(let i=0;i<profile.length-1;i++){
    const [r0,y0]=profile[i],[r1,y1]=profile[i+1],n=Math.max(2,Math.ceil((y1-y0)*48));
    for(let j=0;j<n;j++){const t=j/n,y=lerp(y0,y1,t),r=lerp(r0,r1,t);const f=.018*Math.sin(y*82+.4*Math.sin(y*26))+.026*Math.sin(y*31.5);pts.push(new THREE.Vector2(Math.max(0,r*(1+f*Math.sin(Math.PI*clamp(r,0,1)))) ,y));}
  }
  pts.push(new THREE.Vector2(...profile[profile.length-1]));
  const g=new THREE.LatheGeometry(pts,64);g.rotateZ(-Math.PI/2);
  const p=g.attributes.position,uv=g.attributes.uv,c=new Float32Array(p.count*3);
  for(let i=0;i<p.count;i++){const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(z,y),f=1+.036*Math.sin(a*27+x*9)+.018*Math.sin(a*46-x*19);p.setY(i,y*f);p.setZ(i,z*f);uv.setXY(i,...mawHideUV(x,uv.getX(i)));const shade=.91+.06*Math.sin(x*20+a*6);c[i*3]=shade;c[i*3+1]=shade*.98;c[i*3+2]=shade*.94;}
  g.setAttribute('color',new THREE.BufferAttribute(c,3));g.computeVertexNormals();return g;
}
function headGeometry(lite=false){
  const g=new THREE.LatheGeometry([
    [0,-1.0],[.45,-.93],[.80,-.64],[.99,-.20],[1.03,.17],[.97,.48],
    [.91,.69],[.80,.79],[.66,.80]
  ].map(([x,y])=>new THREE.Vector2(x,y)),lite?10:20);g.rotateZ(-Math.PI/2);return g;
}

export function createVisual(canvas,{riderBounce=1,adaptiveHigh=false,profile=false,terrainVertexSpecialization=true,outerErgBackdrop=true,enemyHeadCameraAvoidance=true,wormIntrinsicCache=true,wormIntrinsicUploadSkip=true,mawInnerThroat=true,terrainBoxCull=true}={}) {
  const renderer=new THREE.WebGLRenderer({canvas,antialias:!MOBILE,alpha:false,powerPreference:'high-performance'});
  let quality=MOBILE?'medium':'high',cinematicScale=1;
  const profiler=profile?createFrameProfiler(renderer.getContext()):null;
  renderer.outputColorSpace=THREE.SRGBColorSpace;
  renderer.toneMapping=THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure=.98;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  const scene=new THREE.Scene();
  scene.background=new THREE.Color(0xc4ac91);
  scene.fog=new THREE.FogExp2(0xb3a08c,.0085);
  const camera=new THREE.PerspectiveCamera(66,1,.12,450);
  const sky=new THREE.Mesh(new THREE.SphereGeometry(250,24,12),new THREE.ShaderMaterial({
    side:THREE.BackSide,depthWrite:false,uniforms:{uFilm:{value:quality==='high'?1:0},uFilmSun:{value:new THREE.Vector3(CINEMA_SUN.x,CINEMA_SUN.y,CINEMA_SUN.z).normalize()}},
    vertexShader:`varying vec3 vDir;void main(){vDir=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec3 vDir;uniform float uFilm;uniform vec3 uFilmSun;
      void main(){
        vec3 n=normalize(vDir);
        vec3 horizon=vec3(.78,.67,.54), upper=vec3(.39,.42,.43);
        float h=pow(clamp(n.y*1.1,0.,1.),.62);
        vec3 c=mix(horizon,upper,h);
        vec3 s=normalize(vec3(-.55,.24,.68));
        float d=max(0.,dot(n,s));
        float haze=exp(-max(0.,n.y)*11.5);
        float dustBand=.5+.5*sin(n.x*10.0+n.z*14.0+sin(n.x*21.0)*.8);
        c=mix(c,vec3(.68,.52,.37),haze*.14+dustBand*pow(haze,2.)*.05);
        c+=vec3(.44,.27,.12)*pow(d,14.)+vec3(.10,.06,.025)*pow(d,3.);
        c=mix(c,vec3(1.,.85,.57),smoothstep(.9970,.9991,d));
        // Display-space sky and fog share this dusty neutral horizon.
        float elev=max(0.,n.y);
        vec3 air=mix(vec3(.767,.702,.604),vec3(.46,.49,.51),pow(clamp(elev*1.5,0.,1.),.79));
        float align=max(0.,dot(n,uFilmSun));
        // Broad warm aerosol scattering remains tied to the real light.
        float forward=pow(align,2.8)*exp(-elev*1.7);
        air=mix(air,vec3(.89,.74,.52),.32*forward);
        air+=vec3(.16,.095,.045)*pow(align,28.);
        air=mix(air,vec3(.82,.70,.54),.12*exp(-elev*8.));
        air=mix(air,vec3(.99,.93,.75),smoothstep(.9986,.9998,align));
        c=mix(c,air,uFilm);
        gl_FragColor=vec4(c,1.);
      }`
  }));scene.add(sky);
  const skyFill=new THREE.HemisphereLight(0xd8dce3,0x694b36,.92);scene.add(skyFill);
  const sun=new THREE.DirectionalLight(0xffdfbc,3.43);
  sun.position.set(-35,16,34); sun.castShadow=true;
  sun.shadow.mapSize.set(MOBILE?1024:2048,MOBILE?1024:2048);
  const ss=42; Object.assign(sun.shadow.camera,{left:-ss,right:ss,top:ss,bottom:-ss,near:2,far:130});
  sun.shadow.normalBias=.12;sun.shadow.bias=-.00035; sun.shadow.radius=2;
  scene.add(sun,sun.target);
  const cinematicLighting=createCinematicLighting(sandHeight);
  function applyCinemaPreset(){
    const film=quality==='high';
    sky.material.uniforms.uFilm.value=film?1:0;
    scene.fog.color.set(film?CINEMA_FOG:0xb3a08c);
    scene.fog.density=film?.0082:.0085;
    scene.background.set(film?CINEMA_FOG:0xc4ac91);
    renderer.toneMappingExposure=film?1.045:.98;
    sun.color.set(film?0xffe7ce:0xffdfbc);
    sun.intensity=film?3.9:3.43;
    skyFill.color.set(film?0xd9e1ea:0xd8dce3);
    skyFill.groundColor.set(film?0x90745d:0x694b36);
    skyFill.intensity=film?1.06:.92;
    sun.shadow.normalBias=film?.045:.12;
    sun.shadow.bias=film?-.00018:-.00035;
    sun.shadow.camera.far=film?160:130;
    sun.shadow.camera.updateProjectionMatrix();
    if(!film)cinematicLighting.disable();
  }
  applyCinemaPreset();

  let terrain=null,terrainWorld=0,border=null,rocks=null;
  let outerErg=null;
  function clearOuterErg(){
    if(outerErg){scene.remove(outerErg);outerErg.geometry.dispose();outerErg.material.dispose();outerErg=null;}
    sky.renderOrder=0;
  }
  function setupOuterErg(size){
    clearOuterErg();
    if(quality!=='high'||!outerErgBackdrop)return;
    outerErg=new THREE.Mesh(createOuterErgGeometry(size),createOuterErgMaterial());
    outerErg.name='outer-erg-relief';outerErg.renderOrder=-1;
    // Keep the unmodified sky behind the depth-writing outer relief.
    sky.renderOrder=-2;
    scene.add(outerErg);
  }
  let desertV3=null,riderV3=null;const wormsV3=new Map();
  function clearV3Worms(){for(const v of wormsV3.values()){scene.remove(v.group);v.dispose?.();}wormsV3.clear();}
  function clearV3Desert(){if(desertV3){scene.remove(desertV3.group);desertV3.dispose?.();desertV3=null;}}
  const sandMaterial=new THREE.MeshStandardMaterial({color:0xb19a80,roughness:.98,metalness:0});
  // Low tier uses the same sculpted geometry and physical sun direction, but the cheaper
  // Lambert shader and a reduced ripple field avoid expensive per-fragment PBR/noise.
  const lowSandMaterial=new THREE.MeshLambertMaterial({color:0xb19a80});
  // Cheap repeated wind relief for ultra (one texture sample, baked vertex sunlight).
  const sandLiteBytes=new Uint8Array(128*128*4),sandRng=randomSeed(9120);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const u=x/128,v=y/128,phase=(u*2+v*10)*TAU+Math.sin(u*TAU*2)*2.4+Math.sin((u+v)*TAU*3)*.72;
    const ripple=Math.pow(.5+.5*Math.sin(phase),5);
    const n=Math.round((.75+.20*ripple+.05*sandRng())*255),k=(y*128+x)*4;
    sandLiteBytes[k]=sandLiteBytes[k+1]=sandLiteBytes[k+2]=n;sandLiteBytes[k+3]=255;
  }
  const sandLiteTex=new THREE.DataTexture(sandLiteBytes,128,128,THREE.RGBAFormat);sandLiteTex.wrapS=sandLiteTex.wrapT=THREE.RepeatWrapping;
  sandLiteTex.magFilter=THREE.LinearFilter;sandLiteTex.minFilter=THREE.LinearMipmapLinearFilter;sandLiteTex.generateMipmaps=true;sandLiteTex.repeat.set(30,30);sandLiteTex.needsUpdate=true;
  const ultraSandMaterial=new THREE.MeshBasicMaterial({color:0xffffff,vertexColors:true,map:sandLiteTex});
  function installSandShader(material,low){
    material.onBeforeCompile=(shader)=>{
      shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec3 vSandPosition;')
        .replace('#include <begin_vertex>','#include <begin_vertex>\nvSandPosition=position;');
      shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
        varying vec3 vSandPosition;
        // Fast arithmetic hash (no transcendental function inside the noise samples).
        float hash2(vec2 p){vec3 p3=fract(vec3(p.xyx)*.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}
        float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+vec2(1,1)),f.x),f.y);}
        `).replace('#include <color_fragment>',low?`#include <color_fragment>
        vec2 p=vSandPosition.xz;
        float broad=ns(p*.038)*.42+.08;
        float closeup=1.-smoothstep(18.,59.,length(cameraPosition-vSandPosition));
        float detail=0.;
        if(closeup>.015){
          float phase=dot(p,vec2(.35,.94))*4.2+ns(p*.061)*6.;
          float crest=.5+.5*sin(phase);crest*=crest;crest*=crest;
          detail=closeup*crest*.14;
        }
        diffuseColor.rgb*=.69+broad*.72+detail;
        `:`#include <color_fragment>
        vec2 p=vSandPosition.xz;
        float broad=ns(p*.031)*.40+ns(p*.14)*.17;
        float closeup=1.-smoothstep(20.,72.,length(cameraPosition-vSandPosition));
        float detail=0.;
        if(closeup>.012){
          vec2 wind=p+vec2(12.*ns(p*.031+vec2(4.,9.)),8.*ns(p*.046+vec2(7.,3.)));
          float phase=dot(wind,vec2(.35,.94))*5.8+ns(p*.21)*5.2+sin(p.x*.14+sin(p.y*.065))*2.8;
          float crest=pow(.5+.5*sin(phase),3.);
          float fine=ns(p*4.2);
          float rippleMask=smoothstep(.25,.85,ns(p*.105)+ns(p*.26)*.20);
          float valley=pow(.5+.5*sin(phase+3.14159),5.);
          detail=closeup*(crest*.16*rippleMask-valley*.27*(.35+.65*rippleMask)-fine*.10);
        }
        diffuseColor.rgb*=.66+broad*.76+detail;
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(1.04,.93,.82),ns(p*.017)*.38);
        `);
    };material.customProgramCacheKey=()=>low?'sand-ripple-low-v4':'sand-ripple-v4';
  }
  installSandShader(sandMaterial,false);installSandShader(lowSandMaterial,true);

  const rockGeo=new THREE.DodecahedronGeometry(1,0),rockMat=new THREE.MeshStandardMaterial({color:0x856345,roughness:1}),rockMatUltra=new THREE.MeshBasicMaterial({color:0x856345});
  const obj=new THREE.Object3D();
  function setupTerrain(size) {
    setupOuterErg(size);
    if(terrain){scene.remove(terrain,border,rocks);terrain.geometry.dispose();border.geometry.dispose();border.material.dispose();rocks.dispose();}
    terrainWorld=size; const extent=size+170, N=quality==='ultra'?64:quality==='low'?96:quality==='medium'?144:192;
    const g=new THREE.PlaneGeometry(extent,extent,N,N);g.rotateX(-Math.PI/2);
    const pp=g.attributes.position;
    for(let i=0;i<pp.count;i++)pp.setY(i,sandHeight(pp.getX(i),pp.getZ(i)));
    g.computeVertexNormals();
    if(quality==='ultra'){
      const norm=g.attributes.normal, c=new Float32Array(pp.count*3);
      const sunshine=v3(-35,16,34).normalize(), base=new THREE.Color(0xb09a7f), shade=new THREE.Color();
      for(let i=0;i<pp.count;i++){
        const dot=norm.getX(i)*sunshine.x+norm.getY(i)*sunshine.y+norm.getZ(i)*sunshine.z;
        const ripple=.045*Math.sin(pp.getX(i)*.29+pp.getZ(i)*.42+Math.sin(pp.getX(i)*.067));
        shade.copy(base).multiplyScalar(.53+.83*Math.max(0,dot)+ripple);
        c[i*3]=shade.r;c[i*3+1]=shade.g;c[i*3+2]=shade.b;
      }
      g.setAttribute('color',new THREE.BufferAttribute(c,3));
    }
    terrain=new THREE.Mesh(g,quality==='ultra'?ultraSandMaterial:quality==='low'?lowSandMaterial:sandMaterial);
    terrain.receiveShadow=quality!=='low'&&quality!=='ultra';scene.add(terrain);
    const half=size/2,p=[];
    for(let side=0;side<4;side++){
      for(let i=0;i<84;i++){
        const a=-half+size*i/84;
        let x,z;if(side===0){x=-half;z=a;}else if(side===1){x=a;z=half;}else if(side===2){x=half;z=-a;}else{x=-a;z=-half;}
        p.push(v3(x,sandHeight(x,z)+.12,z));
      }
    }
    border=new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(p),
      new THREE.LineBasicMaterial({color:0xa85f30,transparent:true,opacity:.6}));
    scene.add(border);
    // Sparse distant escarpments beyond the playable sand field; no fake collision geometry in arena.
    const rnd=randomSeed(125), count=quality==='ultra'?12:quality==='low'?28:quality==='medium'?40:64;
    rocks=new THREE.InstancedMesh(rockGeo,quality==='ultra'?rockMatUltra:rockMat,count);
    for(let i=0;i<count;i++){
      const theta=rnd()*TAU, rad=half+18+rnd()*80;
      const x=Math.cos(theta)*rad,z=Math.sin(theta)*rad;
      const sx=3+rnd()*11,sy=2+rnd()*10,sz=3+rnd()*10;
      obj.position.set(x,sandHeight(x,z)+sy*.30,z);
      obj.rotation.set(rnd()*.5,rnd()*TAU,rnd()*.4);obj.scale.set(sx,sy,sz);obj.updateMatrix();
      rocks.setMatrixAt(i,obj.matrix);
      rocks.setColorAt(i,new THREE.Color(0xffffff).multiplyScalar(.74+rnd()*.35));
    }rocks.instanceMatrix.needsUpdate=true;rocks.frustumCulled=false;rocks.visible=false;scene.add(rocks);
  }

  // Sand grooves persist in world space after the creature passes. The central strip
  // stays dark and its shoulders catch light, creating a legible continuous trough.
  const TRACE_CAP=1500, TRACE_VERTS=12, TRACE_IDX=30, TRACE_LIFE=38;
  const traceP=new Float32Array(TRACE_CAP*TRACE_VERTS*3), traceC=new Float32Array(traceP.length),traceB=new Float32Array(TRACE_CAP);
  traceB.fill(-10000);const traceIndices=[],traceLast=new Map();
  const lane=[-1.24,-.83,-.58,.58,.83,1.24],laneColors=[0xbb865a,0xc79a69,0x583923,0x583923,0xc79a69,0xbb865a].map(c=>new THREE.Color(c));
  for(let slot=0;slot<TRACE_CAP;slot++){
    const base=slot*TRACE_VERTS;
    for(let row=0;row<2;row++)for(let j=0;j<6;j++){
      const k=(base+row*6+j)*3;traceC[k]=laneColors[j].r;traceC[k+1]=laneColors[j].g;traceC[k+2]=laneColors[j].b;traceP[k+1]=-1000;
    }
    for(let j=0;j<5;j++){const a=base+j,b=a+1,c=a+6,d=c+1;traceIndices.push(a,c,b,b,c,d);}
  }
  const traceG=new THREE.BufferGeometry();
  traceG.setAttribute('position',new THREE.BufferAttribute(traceP,3).setUsage(THREE.DynamicDrawUsage));
  traceG.setAttribute('color',new THREE.BufferAttribute(traceC,3));traceG.setIndex(traceIndices);traceG.setDrawRange(0,0);
  const traceMat=new THREE.MeshBasicMaterial({vertexColors:true,transparent:true,opacity:.69,depthWrite:false,side:THREE.DoubleSide,polygonOffset:true,polygonOffsetFactor:-1});
  const traceUV=new Float32Array(TRACE_CAP*TRACE_VERTS*2);
  for(let slot=0;slot<TRACE_CAP;slot++)for(let row=0;row<2;row++)for(let j=0;j<6;j++){const k=(slot*TRACE_VERTS+row*6+j)*2;traceUV[k]=j/5;traceUV[k+1]=row;}
  traceG.setAttribute('uv',new THREE.BufferAttribute(traceUV,2));
  const traceMatFine=traceMat.clone();
  traceMatFine.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <common>','#include <common>\nvarying vec2 vTraceUV;varying vec3 vTraceP;')
      .replace('#include <begin_vertex>','#include <begin_vertex>\nvTraceUV=uv;vTraceP=position;');
    shader.fragmentShader=shader.fragmentShader.replace('#include <common>',`#include <common>
      varying vec2 vTraceUV;varying vec3 vTraceP;
      float th(vec2 p){vec3 a=fract(vec3(p.xyx)*.1031);a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);}
    `).replace('#include <color_fragment>',`#include <color_fragment>
      float edge=abs(vTraceUV.x-.5)*2.;
      float rough=th(floor(vTraceP.xz*8.));
      float fold=.5+.5*sin(vTraceP.x*4.3+vTraceP.z*5.1+sin(vTraceP.z*.9)*1.8);
      diffuseColor.a*=1.-smoothstep(.71+rough*.10,1.,edge);
      diffuseColor.rgb*=.77+rough*.14+fold*.15;
    `);
  };traceMatFine.customProgramCacheKey=()=> 'sand-trough-fine-2c';
  const traceMesh=new THREE.Mesh(traceG,quality==='high'||quality==='medium'?traceMatFine:traceMat);traceMesh.frustumCulled=false;traceMesh.renderOrder=1;scene.add(traceMesh);
  // Lower WebGL tiers retain a physical above-ground mound when the player is
  // entirely hidden, using one inexpensive dynamically sculpted sand strip.
  // High quality gets the dedicated cinematic desert wake instead.
  const wakeGeo=new THREE.BufferGeometry(),wakeRows=68,wakeLanes=7;
  const wakeP=new Float32Array(wakeRows*wakeLanes*3),wakeIndex=[];
  for(let i=0;i<wakeRows-1;i++)for(let j=0;j<wakeLanes-1;j++){
    const a=i*wakeLanes+j,b=a+1,c=a+wakeLanes,d=c+1;wakeIndex.push(a,c,b,b,c,d);
  }
  wakeGeo.setAttribute('position',new THREE.BufferAttribute(wakeP,3).setUsage(THREE.DynamicDrawUsage));
  wakeGeo.setIndex(wakeIndex);wakeGeo.setDrawRange(0,0);
  const wakeUltraMat=new THREE.MeshLambertMaterial({color:0xb19a80,side:THREE.DoubleSide});
  const wakeMesh=new THREE.Mesh(wakeGeo,wakeUltraMat);wakeMesh.frustumCulled=false;wakeMesh.visible=false;scene.add(wakeMesh);
  let diveWakeSamples=0;
  function updateDiveWake(w){
    diveWakeSamples=0;
    if(quality==='high'||!w?.alive||!w.body?.some(p=>p.diveDepth>.04)){wakeMesh.visible=false;return;}
    wakeMesh.material=quality==='ultra'?wakeUltraMat:quality==='low'?lowSandMaterial:sandMaterial;
    const n=Math.min(wakeRows,w.body.length),r=Math.max(.4,w.size||1);
    for(let i=0;i<n;i++){
      const p=w.body[i],a=w.body[Math.max(0,i-1)],b=w.body[Math.min(n-1,i+1)];
      const len=Math.hypot(a.x-b.x,a.z-b.z)||1,nx=-(a.z-b.z)/len,nz=(a.x-b.x)/len;
      const taper=1-.90*Math.pow(i/Math.max(1,n-1),6),depth=p.diveDepth||0;
      const strength=clamp(depth/(r*.85),0,1),width=r*1.5*taper*(.35+.65*strength);
      // Dipped shoulders merge into the underlying terrain, bright raised crest
      // and continuous taper read as displaced sand rather than an exposed worm.
      if(strength>.05)diveWakeSamples++;
      for(let j=0;j<wakeLanes;j++){
        const lane=j/(wakeLanes-1)*2-1,k=(i*wakeLanes+j)*3;
        const x=p.x+nx*lane*width,z=p.z+nz*lane*width;
        const profile=Math.pow(Math.max(0,1-lane*lane),2);
        const y=sandHeight(x,z)-.11+profile*(.13+r*.42*taper*strength)-(.16*(1-strength));
        wakeP[k]=x;wakeP[k+1]=y;wakeP[k+2]=z;
      }
    }
    // Collapse unused rows before computeVertexNormals so stale geometry cannot leak.
    for(let i=n*wakeLanes*3;i<wakeP.length;i+=3){wakeP[i]=w.x;wakeP[i+1]=-1000;wakeP[i+2]=w.z;}
    wakeGeo.attributes.position.needsUpdate=true;wakeGeo.setDrawRange(0,Math.max(0,(n-1)*(wakeLanes-1)*6));
    wakeGeo.computeVertexNormals();wakeMesh.visible=true;
  }
  let traceCursor=0,traceCount=0;
  function stampTrace(ax,az,bx,bz,width,time){
    const dx=bx-ax,dz=bz-az,len=Math.hypot(dx,dz);if(len<.001)return;
    const nx=-dz/len,nz=dx/len,slot=traceCursor++%TRACE_CAP,base=slot*TRACE_VERTS*3;
    for(let row=0;row<2;row++)for(let j=0;j<6;j++){
      const x=(row?bx:ax)+nx*lane[j]*width,z=(row?bz:az)+nz*lane[j]*width,k=base+(row*6+j)*3;
      traceP[k]=x;traceP[k+1]=sandHeight(x,z)+(quality==='ultra'?.17:.10);traceP[k+2]=z;
    }
    traceB[slot]=time;traceCount=Math.min(TRACE_CAP,traceCount+1);
  }
  function updateTraces(state,time){
    let changed=false;
    for(const w of state.worms||[]){
      const previous=traceLast.get(w.id);
      const inRange=w.id===state.player?.id||Math.hypot(w.x-state.player.x,w.z-state.player.z)<(quality==='ultra'?32:58);
      const grounded=w.alive!==false&&!w.airborne&&(w.jumpHeight||0)<.42&&(w.diveDepth||0)<.30*(w.size||1);
      if(!inRange||!grounded){traceLast.delete(w.id);continue;}
      if(!previous){traceLast.set(w.id,{x:w.x,z:w.z});continue;}
      const d=Math.hypot(w.x-previous.x,w.z-previous.z), own=w.id===state.player?.id;
      const step=own?(quality==='ultra'?1.2:.75):(quality==='ultra'?2.6:1.8);
      if(d<step)continue;
      if(d>14){traceLast.set(w.id,{x:w.x,z:w.z});continue;}
      const width=(w.size||1)*(w.drifting?1.50:1.10),steps=Math.min(12,Math.ceil(d/step));
      let ax=previous.x,az=previous.z;
      for(let j=1;j<=steps;j++){
        const bx=lerp(previous.x,w.x,j/steps),bz=lerp(previous.z,w.z,j/steps);
        stampTrace(ax,az,bx,bz,width,time);ax=bx;az=bz;changed=true;
      }
      traceLast.set(w.id,{x:w.x,z:w.z});
    }
    for(let z=0;z<traceCount;z++)if(traceB[z]>-1000&&time-traceB[z]>TRACE_LIFE){
      traceB[z]=-10000;for(let j=0;j<TRACE_VERTS;j++)traceP[(z*TRACE_VERTS+j)*3+1]=-1000;changed=true;
    }
    if(changed){traceG.attributes.position.needsUpdate=true;traceG.setDrawRange(0,traceCount*TRACE_IDX);}
  }
  function clearTraces(){
    traceLast.clear();traceCursor=traceCount=0;traceB.fill(-10000);traceG.setDrawRange(0,0);
  }
  const armorGeo=shellGeometry(), headGeo=headGeometry(), headGeoV3=cinematicHeadGeometry(), armorGeoLite=shellGeometry(true), headGeoLite=headGeometry(true);
  const rimGeo=new THREE.TorusGeometry(.79,.16,8,24);rimGeo.rotateY(Math.PI/2);
  const rimGeoV3=createMawCollarGeometry();
  const rimGeoLite=new THREE.TorusGeometry(.79,.16,5,12);rimGeoLite.rotateY(Math.PI/2);
  const innerGeo=new THREE.CircleGeometry(.657,24);innerGeo.rotateY(Math.PI/2);
  const innerGeoV3=createMawInnerThroatGeometry();
  const toothGeo=new THREE.ConeGeometry(.086,.31,4); // stylized ivory mouth plates
  const darkMouth=new THREE.MeshStandardMaterial({color:0x291b18,roughness:1,side:THREE.DoubleSide});
  const darkMouthUltra=new THREE.MeshBasicMaterial({color:0x291b18,side:THREE.DoubleSide});
  const throatMatV3=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.96,side:THREE.DoubleSide});
  const toothMat=new THREE.MeshStandardMaterial({color:0xe9cda0,roughness:.68});
  const markGeo=new THREE.RingGeometry(.92,1,36);markGeo.rotateX(-Math.PI/2);
  const segWhite=new THREE.Color();
  const maxSeg=180;
  const wormVisuals=new Map();
  const tint=(w,playerId)=>{
    let c;try{c=new THREE.Color(w.color||0x96724b);}catch{c=new THREE.Color(0x96724b);}
    return c.lerp(new THREE.Color(w.id===playerId?0xa39277:0x88745a),.88);
  };
  // A fully original procedural grayscale chitin/leather micro-relief tile.
  // Texture binds to body coordinates, so grooves travel with the creature.
  const skinW=192,skinH=128,skinBytes=new Uint8Array(skinW*skinH*4),skinRandom=randomSeed(620);
  for(let y=0;y<skinH;y++)for(let x=0;x<skinW;x++){
    const u=x/skinW,v=y/skinH;
    const grain=skinRandom()*.15;const dustMottle=.5+.5*Math.sin(u*TAU*7+Math.cos(v*TAU*11)*1.7+Math.sin((u+v)*TAU*17)*.8);
    const folds=.5+.5*Math.sin(u*TAU*3+Math.sin(v*TAU*4)*.55+Math.cos(v*TAU*9)*.19);
    const channels=Math.pow(Math.abs(Math.sin(v*TAU*8+Math.sin(u*TAU*3)*.9)),4);
    const pores=.5+.5*Math.sin(u*TAU*19+Math.sin(v*TAU*17)*2.1);
    const val=Math.round(clamp(.22+.34*folds+.13*channels+.09*pores+grain+.16*dustMottle,.15,1)*255);
    const k=(y*skinW+x)*4;skinBytes[k]=skinBytes[k+1]=skinBytes[k+2]=val;skinBytes[k+3]=255;
  }
  const skinTex=new THREE.DataTexture(skinBytes,skinW,skinH,THREE.RGBAFormat);
  skinTex.wrapS=skinTex.wrapT=THREE.RepeatWrapping;skinTex.magFilter=THREE.LinearFilter;
  skinTex.minFilter=THREE.LinearMipmapLinearFilter;skinTex.generateMipmaps=true;skinTex.needsUpdate=true;

  // Continuous organic skin instead of individual disconnected spherical links.
  function makeTube(base,cheap){
    const sides=cheap?8:16,stride=sides+1,n=maxSeg*stride*3;
    const vertices=new Float32Array(n),normals=new Float32Array(n),colors=new Float32Array(n),uvs=new Float32Array(maxSeg*stride*2),indices=[];
    for(let i=0;i<maxSeg-1;i++)for(let j=0;j<sides;j++){
      const a=i*stride+j,b=a+1,c=(i+1)*stride+j,d=c+1;
      indices.push(a,c,b,b,c,d);
    }
    const g=new THREE.BufferGeometry();
    for(const [key,array] of [['position',vertices],['normal',normals],['color',colors]])g.setAttribute(key,new THREE.BufferAttribute(array,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv',new THREE.BufferAttribute(uvs,2).setUsage(THREE.DynamicDrawUsage));g.setIndex(indices);g.setDrawRange(0,0);
    const material=cheap?new THREE.MeshLambertMaterial({vertexColors:true,color:0xffffff}):new THREE.MeshStandardMaterial({vertexColors:true,color:0xffffff,map:skinTex,bumpMap:skinTex,bumpScale:.185,roughness:.92,metalness:0});
    const mesh=new THREE.Mesh(g,material);mesh.frustumCulled=false; scene.add(mesh);
    return {mesh,g,material,vertices,normals,colors,uvs,sides,stride,base,cheap};
  }
  function fillTube(tube,body,w,time,stepFactor){
    if(!tube)return;
    const {sides,stride,vertices,normals,colors,uvs,g,base,cheap}=tube;
    const r=Math.max(.4,w.size||1),jump=Math.max(0,w.jumpHeight||0),n=body.length;
    let traveled=0;
    for(let i=0;i<n;i++){
      const p=body[i],a=body[Math.max(0,i-1)],b=body[Math.min(n-1,i+1)];
      if(i)traveled+=Math.hypot(p.x-a.x,p.z-a.z);
      let dx=a.x-b.x,dz=a.z-b.z,len=Math.hypot(dx,dz);
      if(len<1e-4){dx=Math.cos(w.angle||0);dz=Math.sin(w.angle||0);len=1;}
      dx/=len;dz/=len;
      const progress=i/Math.max(1,n-1),tail=1-.91*Math.pow(progress,5.8);
      const phase=traveled/r*TAU/(w.ai?.91:.71)+(cheap?0:.24*Math.sin(traveled*.73)+.13*Math.cos(traveled/r*2.3)),fold=.88+.105*Math.cos(phase)+.025*Math.cos(phase*2);
      const rr=r*Math.max(.06,tail)*fold;
      const centerY=sandHeight(p.x,p.z)+r*.12-(p.diveDepth||0)+jump*Math.pow(1-progress,1.55);
      for(let j=0;j<=sides;j++){
        const phi=j/sides*TAU,cr=Math.cos(phi),sr=Math.sin(phi);
        const skin=1+.025*Math.sin(phi*5+phase*.3)+.015*Math.cos(phi*9-phase)+(cheap?0:.021*Math.sin(phi*13+phase*.55)*Math.cos(phase*.42+phi*4));
        const idx=i*stride+j,k=idx*3;uvs[idx*2]=traveled/r*1.24;uvs[idx*2+1]=j/sides;
        const breadth=w.ai?1.02:1+.75*clamp((traveled/r-.6)/1.65,0,1);vertices[k]=p.x-dz*sr*rr*skin*breadth;
        vertices[k+1]=centerY+cr*rr*skin;
        vertices[k+2]=p.z+dx*sr*rr*skin*breadth;
        const slope=.45*Math.sin(phase)+.12*Math.sin(phase*2);const inv=1/Math.sqrt(1+slope*slope);normals[k]=(-dz*sr+dx*slope)*inv;normals[k+1]=cr*inv;normals[k+2]=(dx*sr+dz*slope)*inv;
        const seam=.67+.35*(.5+.5*Math.cos(phase))+.08*cr+.065*Math.sin(phi*5+phase*.9);
        colors[k]=base.r*seam;colors[k+1]=base.g*seam;colors[k+2]=base.b*seam;
      }
    }
    for(const attr of Object.values(g.attributes))attr.needsUpdate=true;
    g.setDrawRange(0,Math.max(0,(n-1)*sides*6));
  }

  // Original procedural traveler: hood, short cloak, two long hooked riding tools.
  // +X is forward. Fixed human scale makes worm growth physically legible.
  const rider=new THREE.Group();scene.add(rider);rider.visible=false;
  const cloth=new THREE.MeshLambertMaterial({color:0x74695c,side:THREE.DoubleSide}), hoodMat=new THREE.MeshLambertMaterial({color:0x544c44}),
    scarfMat=new THREE.MeshLambertMaterial({color:0x8e7c65,side:THREE.DoubleSide}), steel=new THREE.MeshLambertMaterial({color:0x58514b});
  const riderGeos=[];
  function riderMesh(g,mat,x,y,z,rx=0,ry=0,rz=0){
    riderGeos.push(g);const mesh=new THREE.Mesh(g,mat);mesh.position.set(x,y,z);mesh.rotation.set(rx,ry,rz);rider.add(mesh);return mesh;
  }
  function limb(p1,p2,r,material){
    const a=v3(...p1),b=v3(...p2),d=b.clone().sub(a);
    const mesh=riderMesh(new THREE.CylinderGeometry(r*.78,r,d.length(),8),material,0,0,0);
    mesh.position.copy(a.clone().add(b).multiplyScalar(.5));mesh.quaternion.setFromUnitVectors(Y,d.normalize());return mesh;
  }
  const torso=riderMesh(new THREE.CapsuleGeometry(.17,.29,5,10),cloth,.04,.71,0,0,0,-.13);
  torso.scale.set(.77,1,1.12);
  const hood=riderMesh(new THREE.SphereGeometry(.145,12,10),hoodMat,.10,1.06,0);hood.scale.set(.84,1.12,.93);
  riderMesh(new THREE.CapsuleGeometry(.13,.13,4,8),cloth,-.03,.51,0,0,0,-.05);
  // Multi-panel cloak follows the back and fans between the shoulders and hip.
  const capeG=new THREE.BufferGeometry(),capeMat=new THREE.MeshLambertMaterial({vertexColors:true,side:THREE.DoubleSide});
  capeG.setAttribute('position',new THREE.Float32BufferAttribute([
    -.13,.91,-.17,-.15,.93,0,-.13,.91,.17,
    -.25,.68,-.22,-.29,.71,0,-.25,.68,.22,
    -.42,.36,-.29,-.51,.45,0,-.39,.4,.27],3));
  const capeColors=[0x756b60,0x827768,0x6c6459,0x655e54,0x857766,0x645d53,0x49453c,0x695f54,0x514b42].map(c=>new THREE.Color(c));capeG.setAttribute('color',new THREE.Float32BufferAttribute(capeColors.flatMap(c=>[c.r,c.g,c.b]),3));
  capeG.setIndex([0,3,1,1,3,4,1,4,2,2,4,5,3,6,4,4,6,7,4,7,5,5,7,8]);capeG.computeVertexNormals();riderMesh(capeG,capeMat,0,0,0);
  riderMesh(new THREE.CylinderGeometry(.175,.175,.055,10),scarfMat,-.015,.54,0);
  for(const side of [-1,1]){
    limb([-.05,.53,side*.13],[.10,.24,side*.34],.079,cloth);
    limb([.10,.24,side*.34],[-.22,.02,side*.40],.063,cloth);
    const boot=riderMesh(new THREE.SphereGeometry(.09,8,6),hoodMat,-.15,.035,side*.40);boot.scale.set(1.7,.62,.80);
    limb([.02,.85,side*.17],[.18,.67,side*.51],.056,cloth);
    limb([.18,.67,side*.51],[.45,.80,side*.64],.048,hoodMat);
    const pts=[v3(.45,.80,side*.64),v3(1.20,.91,side*1.08),v3(1.46,.83,side*1.21),v3(1.41,.62,side*1.27)];
    const hook=new THREE.CatmullRomCurve3(pts);riderMesh(new THREE.TubeGeometry(hook,12,.018,6,false),steel,0,0,0);
  }
  const scarf=riderMesh(new THREE.BoxGeometry(.49,.034,.13),scarfMat,-.29,.99,0,0,0,.08);
  // Detailed rider is an original assembled mesh: anatomical silhouette, folded
  // sleeves/trousers, wrapped hood, two weathered straps, split coat tails and hand hooks.
  // The pieces are baked into TWO draw calls (cloth and hardware), not dozens.
  const legacyRiderParts=rider.children.slice();
  const clothTexBytes=new Uint8Array(128*128*4),clothRng=randomSeed(43907);
  for(let y=0;y<128;y++)for(let x=0;x<128;x++){
    const u=x/128,v=y/128;
    const weave=.5+.5*Math.sin(u*TAU*36)*Math.sin(v*TAU*36);
    const patch=.5+.5*Math.sin(u*TAU*5+Math.cos(v*TAU*8)*1.5);
    const value=Math.round((.72+.10*weave+.12*patch+.06*clothRng())*255),k=(y*128+x)*4;
    clothTexBytes[k]=clothTexBytes[k+1]=clothTexBytes[k+2]=value;clothTexBytes[k+3]=255;
  }
  const clothTex=new THREE.DataTexture(clothTexBytes,128,128,THREE.RGBAFormat);clothTex.wrapS=clothTex.wrapT=THREE.RepeatWrapping;
  clothTex.magFilter=THREE.LinearFilter;clothTex.minFilter=THREE.LinearMipmapLinearFilter;clothTex.generateMipmaps=true;clothTex.repeat.set(3,3);clothTex.needsUpdate=true;
  const detailedClothMat=new THREE.MeshStandardMaterial({vertexColors:true,color:0xffffff,map:clothTex,bumpMap:clothTex,bumpScale:.012,roughness:.94,metalness:0,side:THREE.DoubleSide});
  const detailedMetalMat=new THREE.MeshStandardMaterial({vertexColors:true,color:0xffffff,roughness:.64,metalness:.45});
  const clothParts=[],metalParts=[];
  function bakePiece(geometry,color,position=[0,0,0],scale=[1,1,1],quat=null,metal=false){
    if(geometry.index){const copy=geometry.toNonIndexed();geometry.dispose();geometry=copy;}
    if(!geometry.getAttribute('normal'))geometry.computeVertexNormals();
    const p=geometry.getAttribute('position'),uv=geometry.getAttribute('uv'),cv=geometry.getAttribute('color');
    if(!uv){const uvs=new Float32Array(p.count*2);for(let i=0;i<p.count;i++){uvs[2*i]=p.getZ(i)*2;uvs[2*i+1]=p.getY(i)*2;}geometry.setAttribute('uv',new THREE.BufferAttribute(uvs,2));}
    const c=new THREE.Color(color),colors=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const detail=.92+.075*Math.sin(p.getX(i)*27+p.getY(i)*44+p.getZ(i)*19)+.035*Math.cos(p.getY(i)*57-p.getZ(i)*31);
      colors[i*3]=c.r*detail*(cv?cv.getX(i):1);colors[i*3+1]=c.g*detail*(cv?cv.getY(i):1);colors[i*3+2]=c.b*detail*(cv?cv.getZ(i):1);
    }
    geometry.setAttribute('color',new THREE.BufferAttribute(colors,3));
    const transform=new THREE.Matrix4().compose(v3(...position),quat||new THREE.Quaternion(),v3(...scale));
    geometry.applyMatrix4(transform);(metal?metalParts:clothParts).push(geometry);
  }
  function tailoredSphere(p,scale,color,metal=false){
    bakePiece(new THREE.SphereGeometry(1,14,10),color,p,scale,null,metal);
  }
  function tailoredLimb(a,b,r1,r2,color,foldStrength=.12){
    const start=v3(...a),end=v3(...b),delta=end.clone().sub(start),len=delta.length(),profile=[];
    for(let j=0;j<=13;j++){
      const t=j/13,wrinkle=1+foldStrength*Math.sin(t*TAU*3+.3)+foldStrength*.4*Math.sin(t*TAU*6.7);
      const envelope=.89+.13*Math.sin(t*Math.PI);const r=lerp(r1,r2,t)*wrinkle*envelope;
      profile.push(new THREE.Vector2(j===0||j===13?r*.70:r,(t-.5)*len));
    }
    const geo=new THREE.LatheGeometry(profile,13),orientation=new THREE.Quaternion().setFromUnitVectors(Y,delta.normalize());
    bakePiece(geo,color,start.clone().add(end).multiplyScalar(.5).toArray(),[1,1,1],orientation);
  }
  const rotZ=(a)=>new THREE.Quaternion().setFromAxisAngle(v3(0,0,1),a);
  const rotX=(a)=>new THREE.Quaternion().setFromAxisAngle(X,a);
  // Sculpted quilted torso, shoulder volume and overlapping neck wraps.
  bakePiece(new THREE.LatheGeometry([[.13,-.19],[.18,-.13],[.182,-.06],[.168,0],[.188,.09],[.205,.16],[.153,.22],[.095,.25]].map(([x,y])=>new THREE.Vector2(x,y)),16),0x7e7566,[.025,.715,0],[.78,1,1.10],rotZ(-.12));
  tailoredSphere([-.025,.52,0],[.16,.14,.195],0x62584c);
  tailoredSphere([.08,1.055,0],[.123,.158,.132],0x6c6255);
  tailoredSphere([.139,1.045,0],[.075,.106,.107],0x4b453c);
  for(let i=0;i<3;i++){
    const neck=new THREE.TorusGeometry(.115+i*.017,.026-i*.003,7,18);neck.rotateX(Math.PI/2);
    bakePiece(neck,i===1?0x8a7b66:0x675e50,[.05,.945-i*.036,0],[.79,1,1.06]);
  }
  // Hood seam, weathered leather waist and two diagonal harness straps.
  const hoodSeam=new THREE.CatmullRomCurve3([v3(.04,1.194,0),v3(-.028,1.14,0),v3(-.035,1.03,0),v3(-.005,.96,0)]);
  bakePiece(new THREE.TubeGeometry(hoodSeam,12,.008,5,false),0x423b32);
  const belt=new THREE.TorusGeometry(.174,.024,7,18);belt.rotateX(Math.PI/2);
  bakePiece(belt,0x51483e,[-.024,.535,0],[.80,1,1.16]);
  bakePiece(new THREE.BoxGeometry(.046,.070,.085),0x827769,[-.191,.535,0],[1,1,1],null,true);
  for(const side of [-1,1]){
    tailoredSphere([-.015,.545,side*.194],[.078,.095,.055],0x6c5946);
    const strap=new THREE.CatmullRomCurve3([v3(-.10,.897,side*.15),v3(-.153,.78,side*.12),v3(-.164,.62,side*.034),v3(-.17,.548,side*.095)]);
    bakePiece(new THREE.TubeGeometry(strap,16,.018,6,false),0x504638);
    tailoredSphere([.015,.86,side*.166],[.093,.082,.107],0x706355);
    // Bent arms with fabric elbow folds, wrapped sleeves/gauntlet and glove.
    tailoredLimb([.02,.851,side*.18],[.16,.675,side*.47],.061,.053,0x817764,.16);
    tailoredSphere([.16,.675,side*.47],[.058,.063,.058],0x685d50);
    tailoredLimb([.16,.675,side*.47],[.45,.799,side*.635],.055,.037,0x766b5c,.15);
    tailoredLimb([.37,.766,side*.59],[.47,.811,side*.649],.044,.044,0x51483e,.14);
    tailoredSphere([.47,.814,side*.653],[.060,.044,.038],0x4b4236);
    // Crouched trousers, knee protection, calf wraps, substantial boot silhouette.
    tailoredLimb([-.05,.52,side*.14],[.14,.248,side*.34],.096,.077,0x746857,.18);
    tailoredSphere([.17,.25,side*.344],[.077,.069,.074],0x5e5548);
    tailoredLimb([.14,.248,side*.34],[-.22,.065,side*.406],.072,.052,0x776b5a,.19);
    tailoredLimb([-.14,.112,side*.392],[-.24,.044,side*.409],.063,.061,0x4c4235,.11);
    tailoredSphere([-.15,.038,side*.411],[.139,.052,.071],0x504438);
    // Long mostly straight metal hooks; dark padded handle sits inside the closed glove.
    const rod=[v3(.44,.80,side*.64),v3(.76,.86,side*.86),v3(1.28,.90,side*1.21),v3(1.49,.855,side*1.32),v3(1.51,.67,side*1.37),v3(1.39,.63,side*1.38)];
    bakePiece(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rod),24,.016,7,false),0x665b4d,[0,0,0],[1,1,1],null,true);
    tailoredSphere([.48,.814,side*.655],[.076,.027,.027],0x453d34);
  }
  // Two asymmetric cloth tails with curved pleats, irregular lower hems.
  for(const side of [-1,1]){
    const pts=[],ix=[],uv=[];const cols=7,rows=9;
    for(let y=0;y<rows;y++)for(let j=0;j<cols;j++){
      const t=y/(rows-1),u=j/(cols-1),z=side*(.015+u*(.19+.13*t));
      const pleat=Math.sin(u*TAU*2.2+t*1.1+side*.3)*(.022+.024*t);
      pts.push(-.13-.35*t+pleat,.914-.52*t+(Math.sin(u*7+side)*.045)*t*t,z);
      uv.push(u,t);
    }
    for(let y=0;y<rows-1;y++)for(let j=0;j<cols-1;j++){const a=y*cols+j,b=a+1,c=a+cols,d=c+1;ix.push(a,b,c,b,d,c);}
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));geo.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));geo.setIndex(ix);geo.computeVertexNormals();
    bakePiece(geo,side===-1?0x7d7365:0x71685b);
  }
  const heroClothGeometry=mergeGeometries(clothParts,false),heroMetalGeometry=mergeGeometries(metalParts,false);
  if(!heroClothGeometry||!heroMetalGeometry)throw new Error('骑手几何合批失败');
  for(const g of [...clothParts,...metalParts])g.dispose();
  const heroCloth=new THREE.Mesh(heroClothGeometry,detailedClothMat),heroMetal=new THREE.Mesh(heroMetalGeometry,detailedMetalMat);
  heroCloth.castShadow=true;rider.add(heroCloth,heroMetal);
  function updateRiderTier(){
    const fine=quality==='high'||quality==='medium';
    if(quality==='high'&&!riderV3){riderV3=createRiderV3();installRiderReadability(riderV3.group,riderBounce);rider.add(riderV3.group);}
    for(const m of legacyRiderParts)m.visible=!fine;
    heroCloth.visible=heroMetal.visible=quality==='medium';
    if(riderV3)riderV3.group.visible=quality==='high';
    traceMesh.material=fine?traceMatFine:traceMat;
  }
  updateRiderTier();
  let riderBank=0,riderDiveDepth=0,riderSurfaceY=0,riderLocated=false;
  function placeRider(w,body,time){
    let i=1,d=0,f=1;const target=Math.max(1.25,(w.size||1)*1.6);
    for(;i<body.length-1;i++){
      const seg=Math.hypot(body[i].x-body[i-1].x,body[i].z-body[i-1].z);
      if(d+seg>=target){f=clamp((target-d)/Math.max(.001,seg),0,1);break;}d+=seg;
    }
    const a=body[Math.max(0,i-1)],b=body[Math.min(i,body.length-1)];
    const point={x:lerp(a.x,b.x,f),z:lerp(a.z,b.z,f),diveDepth:lerp(a.diveDepth||0,b.diveDepth||0,f)};
    const direction=Math.atan2(a.z-b.z,a.x-b.x),r=w.size||1,jump=Math.max(0,w.jumpHeight||0);
    const progress=(Math.max(0,i-1)+f)/Math.max(1,body.length-1);
    const ground=sandHeight(point.x,point.z);
    riderDiveDepth=point.diveDepth;riderSurfaceY=ground;riderLocated=true;
    const mountLift=quality==='high'?Math.min(.18,r*.13)*(1-.4*Math.min(1,Math.abs(riderBank)/.65)):0;
    const y=ground+r*1.01+mountLift-riderDiveDepth+jump*Math.pow(1-progress,1.55);
    // The rider is physically carried below terrain with the body segment.
    // Once even the hood is safely below sand, stop rendering it and its shadow.
    rider.visible=y+1.85>ground;
    rider.position.set(point.x,y,point.z);rider.rotation.set(0,-direction,0,'YXZ');
    const bank=clamp((w.driftAngle||w.tailSlip||0)*(w.drifting?.66:.45),-.78,.78);riderBank=lerp(riderBank,bank,.28);rider.rotateX(riderBank);
    if(quality==='high'&&riderV3)riderV3.update({bank:riderBank,time,drifting:w.drifting,airborne:w.airborne,boosting:w.boosting,diving:w.diving,
      speed:w.speed,turnIntent:clamp(Math.atan2(Math.sin(w.angle-(w.prevAngle??w.angle)),Math.cos(w.angle-(w.prevAngle??w.angle)))*60/2.65,-1,1),
      jumping:w.jumpTime>0,jumpProgress:w.jumpProgress||0,jumpHeight:jump,verticalSpeed:w.verticalSpeed||0,mountDepth:point.diveDepth});
    scarf.rotation.z=.14+Math.sin(time*8.8)*.09;scarf.rotation.y=Math.sin(time*7.4)*.13;
  }

  // Same mouth mesh and transform, only replace the flat HIGH disk.
  function configureMouth(mouth){
    const film=quality==='high'&&mawInnerThroat;
    mouth.geometry=film?innerGeoV3:innerGeo;
    mouth.material=film?throatMatV3:quality==='ultra'?darkMouthUltra:darkMouth;
  }
  function newWormVisual(w,playerId){
    const base=tint(w,playerId), own=w.id===playerId;
    const ultra=quality==='ultra';
    const mat=ultra?new THREE.MeshLambertMaterial({color:base}):new THREE.MeshStandardMaterial({color:base,roughness:.77,metalness:.07});
    const rimOptions={color:own?0x94b3a2:base.clone().multiplyScalar(.57),emissive:own?0x304438:0x1b1009,emissiveIntensity:own?.42:.16};
    const rimMat=ultra?new THREE.MeshLambertMaterial(rimOptions):new THREE.MeshStandardMaterial({...rimOptions,roughness:.72,metalness:.13});
    const segs=new THREE.InstancedMesh(ultra?armorGeoLite:armorGeo,mat,maxSeg);
    segs.castShadow=true;segs.receiveShadow=true;segs.frustumCulled=false;scene.add(segs);
    const head=new THREE.Group(), shell=new THREE.Mesh(ultra?headGeoLite:headGeo,mat);
    shell.castShadow=true;shell.receiveShadow=true;head.add(shell);
    const rim=new THREE.Mesh(ultra?rimGeoLite:rimGeo,rimMat);rim.position.x=.77;head.add(rim);
    const mouth=new THREE.Mesh(innerGeo,ultra?darkMouthUltra:darkMouth);configureMouth(mouth);mouth.position.x=.73;head.add(mouth);
    const teeth=new THREE.InstancedMesh(toothGeo,toothMat,12);
    teeth.frustumCulled=false;head.add(teeth);
    const toothTransform=new THREE.Object3D();
    for(let i=0;i<12;i++){
      const a=i/12*TAU, s=Math.sin(a),c=Math.cos(a);
      toothTransform.position.set(.86,c*.66,s*.66);
      toothTransform.quaternion.setFromUnitVectors(Y,v3(.4,-c,-s).normalize());
      toothTransform.updateMatrix();teeth.setMatrixAt(i,toothTransform.matrix);
    }
    teeth.instanceMatrix.needsUpdate=true;
    scene.add(head);
    // Low-contrast, sand-colored depression under the segmented body.
    const a=new Float32Array(maxSeg*6), ix=[];
    for(let i=0;i<maxSeg-1;i++){const b=i*2;ix.push(b,b+1,b+2,b+1,b+3,b+2);}
    const trackG=new THREE.BufferGeometry();
    trackG.setAttribute('position',new THREE.BufferAttribute(a,3).setUsage(THREE.DynamicDrawUsage));
    trackG.setIndex(ix);
    const trackM=new THREE.MeshBasicMaterial({color:0x775538,transparent:true,opacity:.15,side:THREE.DoubleSide,depthWrite:false});
    const track=new THREE.Mesh(trackG,trackM);track.frustumCulled=false;scene.add(track);
    const markerMat=new THREE.MeshBasicMaterial({color:0xa7e5c6,transparent:true,opacity:.8,depthWrite:false,side:THREE.DoubleSide});
    const marker=new THREE.Mesh(markGeo,markerMat);marker.visible=false;scene.add(marker);
    const tube=ultra&&!own?null:makeTube(base,quality==='low'||ultra);
    const labelCanvas=document.createElement('canvas');labelCanvas.width=256;labelCanvas.height=64;
    const labelCtx=labelCanvas.getContext('2d');const labelTex=new THREE.CanvasTexture(labelCanvas);labelTex.colorSpace=THREE.SRGBColorSpace;
    const labelMat=new THREE.SpriteMaterial({map:labelTex,transparent:true,depthWrite:false,opacity:.8});
    const label=new THREE.Sprite(labelMat);label.scale.set(3.0,.75,1);label.visible=false;scene.add(label);
    const labelData={label,labelTex,labelMat,labelCtx,labelText:''};
    return {segs,head,shell,mat,rimMat,track,trackG,trackM,a,rim,mouth,teeth,base,own,marker,markerMat,tube,...labelData};
  }
  const q=new THREE.Quaternion(), along=new THREE.Vector3(), m=new THREE.Matrix4(),
    scale=new THREE.Vector3(), pos=new THREE.Vector3();
  function sampleBody(w,stepFactor=1){
    const src=w.body?.length?w.body:[{x:w.x,z:w.z,diveDepth:w.diveDepth||0}];
    const out=[{x:w.x,z:w.z,diveDepth:w.diveDepth||0}];
    const step=Math.max(.74,(w.size||1)*.86)*stepFactor;
    let ax=w.x,az=w.z,ad=w.diveDepth||0,travel=0,next=step;
    for(let i=0;i<src.length&&out.length<maxSeg;i++){
      const bx=src[i].x,bz=src[i].z,bd=src[i].diveDepth||0;if(!Number.isFinite(bx)||!Number.isFinite(bz))continue;
      const dx=bx-ax,dz=bz-az,dist=Math.hypot(dx,dz);
      if(dist>.001){
        while(travel+dist>=next&&out.length<maxSeg){
          const f=(next-travel)/dist;out.push({x:ax+dx*f,z:az+dz*f,diveDepth:lerp(ad,bd,f)});next+=step;
        }
        travel+=dist;
      }ax=bx;az=bz;ad=bd;
    }
    if(out.length===1){
      for(let i=1;i<=12;i++)out.push({x:w.x-Math.cos(w.angle||0)*step*i,z:w.z-Math.sin(w.angle||0)*step*i,diveDepth:w.diveDepth||0});
    }
    return out;
  }
  function drawWorm(w,vis,time,player,eatRatio) {
    const distance=player?Math.hypot(w.x-player.x,w.z-player.z):0;
    const alive=w.alive!==false;
    const extent=Math.min(100,w.length||13);
    const nearBody=Math.max(0,distance-extent);
    const camFacing=(w.x-camera.position.x)*Math.cos(heading)+(w.z-camera.position.z)*Math.sin(heading);
    const ultra=quality==='ultra', cheap=ultra||quality==='low';
    const safeBehindCull=!vis.own&&distance>25&&camFacing<-(extent+14);
    const visible=alive&&!safeBehindCull&&nearBody<(ultra?45:quality==='low'?72:100);
    const far=distance>(ultra?18:quality==='low'?30:55);
    const farBody=nearBody>(ultra?17:quality==='low'?27:56);
    vis.head.visible=visible;vis.segs.visible=visible&&!vis.tube;if(vis.tube){vis.tube.mesh.visible=visible;vis.tube.mesh.castShadow=visible&&!cheap&&!farBody;vis.tube.mesh.receiveShadow=true;}vis.track.visible=false;vis.marker.visible=false;vis.label.visible=false;
    vis.teeth.visible=visible&&!ultra&&!far;
    vis.segs.castShadow=visible&&!cheap&&!farBody;vis.shell.castShadow=visible&&!cheap&&!far;
    if(!visible){if(vis.own){rider.visible=false;riderLocated=false;}return;}
    const lod=ultra?(vis.own?.43:farBody?2.1:.88):farBody?(quality==='low'?.78:.62):(quality==='low'?.42:vis.own?.20:.28);
    const body=sampleBody(w,lod), n=body.length, r=Math.max(.36,w.size||1);
    const jump=Math.max(0,w.jumpHeight||0), attack=(w.attackTime||0)>0, boost=!!w.boosting;
    const angle=Number.isFinite(w.angle)?w.angle:0;
    const hx=w.x,hz=w.z;
    const h=sandHeight(hx,hz);
    const headY=h+r*(attack?.43:.12)-(w.diveDepth||0)+jump;
    vis.head.position.set(hx,headY,hz);
    along.set(Math.cos(angle),w.diveState==='entering'?-.34:w.diveState==='emerging'?.30:attack?.24:w.airborne?clamp((w.verticalSpeed||0)*.078,-.46,.62):clamp(w.terrainSlope||0,-.22,.22),Math.sin(angle)).normalize();
    vis.head.quaternion.setFromUnitVectors(X,along);vis.head.scale.setScalar(r);
    // Opening widens on actual attack, closing when back under sand.
    const mouthScale=attack?1.15:1;
    vis.rim.scale.set(1,mouthScale,mouthScale);
    vis.teeth.scale.set(1,mouthScale,mouthScale);
    // The rolled HIGH aperture and its recessed shadow stay joined when
    // the original attack animation widens the mouth. Legacy tiers unchanged.
    vis.mouth.scale.set(1,quality==='high'?mouthScale:1,quality==='high'?mouthScale:1);
    if(quality==='high'){
      vis.rimMat.color.set(vis.own?0x765448:0x61483a);
      vis.rimMat.emissive.set(0x1b1009);
      vis.rimMat.emissiveIntensity=attack?.24:.08;
    }else{
      vis.rimMat.color.set(vis.own?0x94b3a2:vis.base.clone().multiplyScalar(.57));
      vis.rimMat.emissive.set(vis.own?0x304438:0x1b1009);
      vis.rimMat.emissiveIntensity=attack?.85:vis.own?.32:.12;
    }
    const relativeDistance=player?Math.hypot(hx-player.x,hz-player.z):Infinity;
    const danger=player&&!vis.own&&w.mass>=player.mass*eatRatio;
    const edible=player&&!vis.own&&player.mass>=w.mass*eatRatio;
    const grace=vis.own&&w.invulnerable>0&&quality!=='high';
    if(quality==='high'&&!vis.own&&(w.diveDepth||0)<r&&distance>6&&distance<43&&camFacing>0){
      const line='MAW '+String(w.id).replace(/^ai-?/,'')+'  ·  '+Math.round((w.length||13)*5)+'m';
      if(vis.labelText!==line){vis.labelText=line;const lc=vis.labelCtx;lc.clearRect(0,0,256,64);lc.fillStyle='rgba(34,22,15,.78)';lc.fillRect(12,9,232,46);lc.strokeStyle='rgba(228,192,137,.55)';lc.strokeRect(12,9,232,46);lc.font='bold 23px Arial';lc.textAlign='center';lc.textBaseline='middle';lc.fillStyle='#fff0d4';lc.fillText(line,128,32);vis.labelTex.needsUpdate=true;}
      vis.label.position.set(hx,headY+r*1.35+.8,hz);vis.label.visible=true;
      vis.labelDistance=distance;vis.labelDanger=!!danger;
    }
    if(quality!=='high'&&(grace||((danger||edible)&&relativeDistance<30))){
      vis.marker.visible=true;
      vis.markerMat.color.set(grace?0x9bddc2:danger?0xd76e46:0xf5c774);
      vis.markerMat.opacity=(grace?.25:danger?.76:.62)*(attack?1:.8+.2*Math.sin(time*3));
      vis.marker.position.set(hx,h+r*.20+.14,hz);
      vis.marker.scale.setScalar(r*1.52);
    }
    if(vis.own){rider.visible=true;placeRider(w,body,time);}
    if(vis.tube&&quality!=='high')fillTube(vis.tube,body,w,time,lod);
    const walkWobble=boost?.045:.023;
    let count=0;
    for(let i=1;!vis.tube&&i<n;i++){
      const p=body[i], ahead=body[i-1], behind=body[Math.min(i+1,n-1)];
      let dx=ahead.x-behind.x,dz=ahead.z-behind.z;
      let nd=Math.hypot(dx,dz);if(nd<.001){dx=Math.cos(angle);dz=Math.sin(angle);nd=1;}
      dx/=nd;dz/=nd;
      const progress=i/Math.max(1,n-1);
      const taper=1-.70*Math.pow(progress,4.4);
      const rr=r*taper;
      const pulse=1+walkWobble*Math.sin(time*8-i*.65);
      const airborne=jump*Math.pow(1-progress,1.42);
      const yy=sandHeight(p.x,p.z)+rr*.12-(p.diveDepth||0)+airborne;
      pos.set(p.x,yy,p.z);along.set(dx,0,dz);
      q.setFromUnitVectors(X,along);
      scale.set(r*.98*lod,rr*pulse,rr*pulse);m.compose(pos,q,scale);
      vis.segs.setMatrixAt(count,m);
      vis.segs.setColorAt(count,segWhite.setScalar(.83+.17*(1-progress)));
      count++;
    }
    vis.segs.count=count;vis.segs.instanceMatrix.needsUpdate=true;
    if(vis.segs.instanceColor)vis.segs.instanceColor.needsUpdate=true;
    if(!vis.track.visible)return;
    for(let i=0;i<n;i++){
      const p=body[i], next=body[Math.min(n-1,i+1)],prev=body[Math.max(0,i-1)];
      let dx=next.x-prev.x,dz=next.z-prev.z,len=Math.hypot(dx,dz)||1;
      const width=r*(1.05-.72*Math.pow(i/(n-1),3));
      const nx=-dz/len*width,nz=dx/len*width;
      const k=i*6;
      vis.a[k]=p.x+nx;vis.a[k+1]=sandHeight(p.x+nx,p.z+nz)+.065;vis.a[k+2]=p.z+nz;
      vis.a[k+3]=p.x-nx;vis.a[k+4]=sandHeight(p.x-nx,p.z-nz)+.065;vis.a[k+5]=p.z-nz;
    }
    vis.trackG.attributes.position.needsUpdate=true;
    vis.trackG.setDrawRange(0,Math.max(0,(n-1)*6));
    vis.trackM.opacity=boost?.26:.15;
  }

  // Energy deposits: luminous mineral shards plus faint sand-surface halos.
  const foodGeo=new THREE.OctahedronGeometry(1,0);
  const foodMat=new THREE.MeshStandardMaterial({color:0xffffff,emissive:0xcb7429,emissiveIntensity:.45,roughness:.42,metalness:.22});
  const foodMatUltra=new THREE.MeshBasicMaterial({color:0xffffff});
  const FOOD_MAX=1250;
  const foodMesh=new THREE.InstancedMesh(foodGeo,foodMat,FOOD_MAX);
  foodMesh.frustumCulled=false;foodMesh.count=0;scene.add(foodMesh);
  const haloGeo=new THREE.RingGeometry(.67,1,16);haloGeo.rotateX(-Math.PI/2);
  const haloMat=new THREE.MeshBasicMaterial({color:0xf0a84e,transparent:true,opacity:.37,depthWrite:false,side:THREE.DoubleSide});
  const halos=new THREE.InstancedMesh(haloGeo,haloMat,FOOD_MAX);halos.frustumCulled=false;halos.count=0;scene.add(halos);
  const colorTemp=new THREE.Color();
  function drawFood(food,time,player) {
    let i=0;
    for(const f of food||[]){
      if(i>=FOOD_MAX)break;
      if(!Number.isFinite(f.x)||!Number.isFinite(f.z))continue;
      // Very far collectibles do not need their glow rendered.
      if(player&&Math.hypot(f.x-player.x,f.z-player.z)>(quality==='ultra'?42:quality==='low'?54:90))continue;
      const value=Number(f.value)||1,big=f.kind==='remains'||f.kind==='corpse'||value>1.4;
      const size=clamp(.042+Math.sqrt(value)*.051,.07,.19);
      const phase=f.x*.81+f.z*.4;
      pos.set(f.x,sandHeight(f.x,f.z)+size*.90+.08*Math.sin(time*2.6+phase),f.z);
      q.setFromAxisAngle(Y,time*.7+phase);scale.set(size*.83,size*.80,size*.83);
      m.compose(pos,q,scale);foodMesh.setMatrixAt(i,m);
      colorTemp.set(big?0xffca7a:0xf7b657);
      foodMesh.setColorAt(i,colorTemp);
      if(quality!=='low'&&quality!=='ultra'){
        pos.y=sandHeight(f.x,f.z)+.11;q.identity();scale.setScalar(size*1.75);
        m.compose(pos,q,scale);halos.setMatrixAt(i,m);
      }i++;
    }
    foodMesh.count=i;halos.count=(quality==='low'||quality==='ultra')?0:i;halos.visible=quality!=='low'&&quality!=='ultra';
    foodMesh.instanceMatrix.needsUpdate=true;
    if(halos.visible)halos.instanceMatrix.needsUpdate=true;
    if(foodMesh.instanceColor)foodMesh.instanceColor.needsUpdate=true;
  }

  // A small GPU particle system. Billowing head/tail dust and event bursts are emitted from gameplay state.
  const MAX_DUST=MOBILE?480:1000;
  const dp=new Float32Array(MAX_DUST*3), da=new Float32Array(MAX_DUST), ds=new Float32Array(MAX_DUST);
  const dustGeo=new THREE.BufferGeometry();
  dustGeo.setAttribute('position',new THREE.BufferAttribute(dp,3).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aOpacity',new THREE.BufferAttribute(da,1).setUsage(THREE.DynamicDrawUsage));
  dustGeo.setAttribute('aSize',new THREE.BufferAttribute(ds,1).setUsage(THREE.DynamicDrawUsage));
  const dustMat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,depthTest:true,blending:THREE.NormalBlending,
    uniforms:{uPixelHeight:{value:640},uMaxPoint:{value:64}},
    vertexShader:`attribute float aOpacity;attribute float aSize;varying float vAlpha;uniform float uPixelHeight,uMaxPoint;
      void main(){vec4 mv=modelViewMatrix*vec4(position,1.);vAlpha=aOpacity;gl_Position=projectionMatrix*mv;
      gl_PointSize=clamp(aSize*uPixelHeight/max(1.,-mv.z),1.,uMaxPoint);}`,
    fragmentShader:`varying float vAlpha;void main(){float r=length(gl_PointCoord-.5)*2.;
      float cloud=pow(max(0.,1.-r*r),2.3);
      float grain=.83+.17*sin(gl_PointCoord.x*26.+gl_PointCoord.y*31.);
      gl_FragColor=vec4(.89,.66,.43,vAlpha*cloud*grain);}`
  });
  const dust=new THREE.Points(dustGeo,dustMat);dust.frustumCulled=false;scene.add(dust);
  const particles=Array.from({length:MAX_DUST},()=>({life:0,max:1,x:0,y:0,z:0,vx:0,vy:0,vz:0,s:0,a:0}));
  let dustIndex=0,emissionRemainder=0;
  function puff(x,z,y,strength,rad,axis,amount){
    for(let i=0;i<amount;i++){
      let p=particles[dustIndex++%MAX_DUST],a=Math.random()*TAU,rr=Math.random()*rad;
      p.x=x+Math.cos(a)*rr;p.y=y+Math.random()*.14;p.z=z+Math.sin(a)*rr;
      const v=(.5+Math.random()*2)*strength;
      p.vx=Math.cos(a)*v+Math.cos(axis)*strength*.4;
      p.vz=Math.sin(a)*v+Math.sin(axis)*strength*.4;
      p.vy=(.2+Math.random()*.7)*strength;
      p.max=p.life=.45+Math.random()*.85+strength*.12;
      p.s=rad*(.50+Math.random()*.85)+.25;p.a=.35+Math.random()*.18;
    }
  }
  let lastEventsRef=null;
  function updateDust(state,dt){
    dust.visible=true;emissionRemainder+=dt;
    if(emissionRemainder>=.035){
      emissionRemainder%=.035;
      const nearby=state.worms||[];
      for(const w of nearby){
        if(w.alive===false||Math.hypot(w.x-(state.player?.x||0),w.z-(state.player?.z||0))>48)continue;
        const boosting=!!w.boosting,r=w.size||1;
        if(quality==='ultra'&&(w.id!==state.player?.id||(!boosting&&!w.drifting)))continue;
        if(quality==='low'&&w.id!==state.player?.id&&!boosting)continue;
        if((w.jumpHeight||0)<.25&&(w.diveDepth||0)<r*.9){
          const a=w.angle||0;
          for(let side of [-1,1]){
            const x=w.x-Math.cos(a)*r*.45+Math.cos(a+side*Math.PI/2)*r*.8;
            const z=w.z-Math.sin(a)*r*.45+Math.sin(a+side*Math.PI/2)*r*.8;
            puff(x,z,sandHeight(x,z)+.12,boosting?2.6:1.35,r*.55,a+side*Math.PI/1.8,quality==='ultra'?1:boosting?4:2);
          }
        }
      }
    }
    if(state.events!==lastEventsRef){
      lastEventsRef=state.events;
      for(const e of state.events||[]){
        if(!Number.isFinite(e.x)||!Number.isFinite(e.z))continue;
        if(['eat','death','jump','dive-enter','dive-surface'].includes(e.type)){
          const nibble=e.type==='eat'&&e.kind!=='worm';
          puff(e.x,e.z,sandHeight(e.x,e.z)+.15,
            nibble?.65:e.type==='death'?4:e.type==='jump'?3.5:2.1,nibble?.65:e.type==='death'?2.8:1.1,0,nibble?5:e.type==='death'?45:e.type==='jump'?30:15);
        }
      }
    }
    let k=0;
    for(const p of particles){
      if(p.life<=0)continue;
      p.life-=dt; if(p.life<=0)continue;
      p.x+=p.vx*dt;p.z+=p.vz*dt;p.y+=p.vy*dt;
      p.vx*=Math.exp(-1.8*dt);p.vz*=Math.exp(-1.8*dt);p.vy*=Math.exp(-2.2*dt);
      const fade=p.life/p.max;
      if((quality==='ultra'&&k>=35)||(quality==='low'&&k>=120))continue;
      dp[k*3]=p.x;dp[k*3+1]=p.y;dp[k*3+2]=p.z;
      da[k]=p.a*Math.sin(Math.PI*clamp(fade,0,1))*.85;
      ds[k]=p.s*(1+1.8*(1-fade));k++;
    }
    dustGeo.setDrawRange(0,k);
    for(const attr of Object.values(dustGeo.attributes))attr.needsUpdate=true;
  }

  let heading=0,cameraReady=false,cameraRange=1.0, elapsed=0, shake=0,viewMode='cinematic',headCameraOffset=0;
  const camAnchor=new THREE.Vector3(),camLook=new THREE.Vector3(),idealCam=new THREE.Vector3(),idealLook=new THREE.Vector3();
  let width=0,height=0,lastP={x:1e6,z:1e6},lastShakeEvents=null;
  function resize(){
    const w=Math.max(1,Math.floor(canvas.clientWidth||window.innerWidth||640));
    const h=Math.max(1,Math.floor(canvas.clientHeight||window.innerHeight||480));
    if(w===width&&h===height)return;
    width=w;height=h;
    renderer.setPixelRatio(quality==='high'?cinematicPixelRatio(w,h,window.devicePixelRatio,cinematicScale,MOBILE,adaptiveHigh):Math.min(window.devicePixelRatio||1,quality==='ultra'?.5:quality==='low'?.85:MOBILE?1.25:1.35));
    renderer.setSize(w,h,false);camera.aspect=w/h;
    camera.fov=viewMode==='high'?(w/h<.95?61:55):(w/h<.95?64:58); camera.updateProjectionMatrix();
    dustMat.uniforms.uPixelHeight.value=h*renderer.getPixelRatio()*.85;
  }
  function updateCamera(player,dt,events,worms){
    if(!player)return;
    if(!cameraReady){
      heading=player.angle||0;camAnchor.set(player.x,0,player.z);cameraRange=clamp(player.size||1,1,4.5);cameraReady=true;
    }
    heading+=angDelta(heading,(player.angle||0)+clamp(player.driftAngle||0,-.8,.8)*.28)*damp(dt,3.2);
    cameraRange=lerp(cameraRange,clamp(player.size||1,1,4.8),damp(dt,2.1));
    camAnchor.x=lerp(camAnchor.x,player.x,damp(dt,8.5));camAnchor.z=lerp(camAnchor.z,player.z,damp(dt,8.5));
    const fx=Math.cos(heading),fz=Math.sin(heading), portrait=width<height;
    const range=cameraRange,speed=Math.max(0,player.speed||0),drift=clamp(player.driftAngle||0,-1,1);
    // Match the close behind-rider composition: camera follows the rider's actual point
    // rather than orbiting the worm head from far away. Rider scale stays human.
    const rideBack=Math.max(1.25,range*1.6);
    const rx=riderLocated?rider.position.x:camAnchor.x-fx*rideBack,rz=riderLocated?rider.position.z:camAnchor.z-fz*rideBack;
    const surfaceY=sandHeight(rx,rz);
    const rideY=riderLocated?rider.position.y:surfaceY+range*1.01+(player.jumpHeight||0)*.88;
    // Chase the traveling sand disturbance from above. Blend by actual depth
    // to keep the action in frame as rider follows the head underground.
    const diveCam=clamp(Math.max((player.diveProgress||0)*.85,riderDiveDepth/Math.max(2.8,range*2+2.8)),0,1);
    const {follow,lift}=cinematicChaseProfile(width/height,speed,diveCam,Math.max(range,player.size||1));
    const back=rideBack+follow*(portrait?1.17:1);
    const followDive=follow+4.2*diveCam;
    const side=drift*.62;
    idealCam.set(rx-fx*followDive*(portrait?1.17:1)-fz*side,lerp(rideY+lift,surfaceY+range*.85+4.1,diveCam),rz-fz*followDive*(portrait?1.17:1)+fx*side);
    idealCam.y=Math.max(idealCam.y,sandHeight(idealCam.x,idealCam.z)+1.35);
    const ahead=12,lx=camAnchor.x+fx*ahead,lz=camAnchor.z+fz*ahead;
    idealLook.set(lerp(lx,player.x+fx*1.7,diveCam),lerp(idealCam.y-(back+ahead)*.22+clamp((player.terrainSlope||0)*1.4,-.6,.6),sandHeight(player.x+fx*1.7,player.z+fz*1.7)+.25,diveCam),lerp(lz,player.z+fz*1.7,diveCam));
    if(viewMode==='high'){
      const highBack=(9+range*2.5)*(portrait?1.15:1),highUp=(13+range*3.8)*(portrait?1.2:1);
      idealCam.set(camAnchor.x-fx*highBack,sandHeight(camAnchor.x,camAnchor.z)+highUp+(player.jumpHeight||0)*.35,camAnchor.z-fz*highBack);
      idealCam.y=Math.max(idealCam.y,sandHeight(idealCam.x,idealCam.z)+4);
      idealLook.set(camAnchor.x+fx*4,sandHeight(camAnchor.x+fx*4,camAnchor.z+fz*4)+.8,camAnchor.z+fz*4);
    }
    if(camera.position.lengthSq()<.001||!Number.isFinite(camera.position.x)){camera.position.copy(idealCam);camLook.copy(idealLook);}
    if(events!==lastShakeEvents){lastShakeEvents=events;for(const e of events||[])if(e.id===player.id||Math.hypot((e.x||0)-player.x,(e.z||0)-player.z)<3){
      if(e.type==='eat'||e.type==='jump'||e.type==='dive-enter'||e.type==='dive-surface')shake=Math.max(shake,e.type==='jump'?.20:.13);
    }}
    shake*=Math.exp(-dt*7.2);
    if(viewMode==='cinematic'){
      // Crucial: world translation follows the rider with zero lag even at 1 FPS.
      // Only yaw retains damped inertia; the image never drifts meters behind the worm.
      camera.position.copy(idealCam);camLook.copy(idealLook);
    }else{camera.position.lerp(idealCam,damp(dt,8.5));camLook.lerp(idealLook,damp(dt,8.5));}
    if(enemyHeadCameraAvoidance&&quality==='high'&&viewMode==='cinematic'&&!portrait&&diveCam<.55){
      const heads=[];
      const verticalVelocity=w=>w.jumpTime>0?(w.terrainSlope||0)*(w.speed||0)+Math.cos(Math.PI*(w.jumpProgress||0))*Math.PI*(2.2+.75*(w.size||1))/GAME_CONFIG.jumpDuration:w.coastHeight>.01?(w.verticalSpeed||0):(w.terrainSlope||0)*(w.speed||0);
      for(const worm of rider.visible&&diveCam<.22?(worms||[]):[]){
        if(worm.id===player.id||worm.alive===false||!worm.airborne||!(worm.attackTime>0))continue;
        const visibleHead=wormVisuals.get(worm.id)?.head;
        if(!visibleHead?.visible)continue;
        heads.push({x:visibleHead.position.x,y:visibleHead.position.y,z:visibleHead.position.z,r:1.30*Math.max(.36,worm.size||1),vx:(worm.vx||0)-(player.vx||0),vy:verticalVelocity(worm)-verticalVelocity(player),vz:(worm.vz||0)-(player.vz||0)});
      }
      headCameraOffset=chaseHeadClearance(camera.position,{x:rx,y:rideY+.95,z:rz},heading,heads,headCameraOffset,dt);
      const fade=1-clamp((diveCam-.22)/.33,0,1);
      camera.position.x-=fz*headCameraOffset*fade;camera.position.z+=fx*headCameraOffset*fade;
      camera.position.y-=chaseHeadVerticalDip(headCameraOffset*fade);
    }else headCameraOffset=0;
    camera.position.y=Math.max(camera.position.y,sandHeight(camera.position.x,camera.position.z)+1.22);
    if(shake>0.003){camera.position.y+=Math.sin(elapsed*57)*shake;camera.position.x+=Math.cos(elapsed*41)*shake*.35;}
    camera.lookAt(camLook);camera.rotateZ(viewMode==='high'?0:clamp(-(player.driftAngle||0)*.15,-.15,.15));sky.position.copy(camera.position);
    if(Math.hypot(player.x-lastP.x,player.z-lastP.z)>(quality==='high'?.08:1.5)){
      lastP={x:player.x,z:player.z};
      if(quality==='high')centerSunShadow(sun,player.x,0,player.z);
      else {sun.target.position.set(player.x,0,player.z);sun.position.set(player.x-35,16,player.z+34);sun.target.updateMatrixWorld();}
    }
  }
  // Resolve tag collisions in screen coordinates using this frame's actual
  // camera, including cinematic drift roll and portrait/high-view projection.
  let priorLabels=new Set(),labelLayout={candidates:0,visible:0,suppressed:0,width:0,height:0,labels:[]};
  const labelViewPosition=new THREE.Vector3();
  function layoutWormLabels(){
    const candidates=[];
    camera.updateMatrixWorld(true);
    for(const [id,vis] of wormVisuals){
      if(!vis.label.visible)continue;
      vis.label.visible=false;
      labelViewPosition.copy(vis.label.position).applyMatrix4(camera.matrixWorldInverse);
      const bounds=billboardBounds(labelViewPosition,vis.label.scale.x,vis.label.scale.y,camera.projectionMatrix.elements,width,height,camera.near,camera.far);
      candidates.push({id,bounds,distance:vis.labelDistance,danger:vis.labelDanger});
    }
    const accepted=selectVisibleLabels(candidates,width,height,{previous:priorLabels});
    priorLabels=new Set(accepted.map(c=>c.id));
    for(const c of accepted)wormVisuals.get(c.id).label.visible=true;
    labelLayout={candidates:candidates.length,visible:accepted.length,suppressed:candidates.length-accepted.length,width,height,
      labels:accepted.map(({id,bounds,distance,danger})=>({id,bounds,distance,danger}))};
  }
  function getVisualMetrics(){
    // Computed only when the debug/QA snapshot asks, never in the render loop.
    let riderScreen=null;
    if(rider.visible){
      rider.updateMatrixWorld(true);camera.updateMatrixWorld(true);
      const project=(x,y,z)=>{const point=rider.localToWorld(v3(x,y,z)).project(camera);return {x:(point.x+1)*.5,y:(1-point.y)*.5,z:point.z};};
      const head=project(.09,1.18,0),feet=project(-.22,.02,0);
      riderScreen={head,feet,height:Math.abs(feet.y-head.y),left:project(.18,.67,-.51),right:project(.18,.67,.51)};
    }
    let trailSamples=0;for(let i=0;i<traceCount;i++)if(traceB[i]>-1000)trailSamples++;
    return {viewMode,quality,...(profiler?{profile:profiler.metrics()}:{}),labelLayout,riderScreen,riderDiveDepth,riderVisible:rider.visible,riderY:rider.position.y,riderSurfaceY,cameraGroundClearance:camera.position.y-sandHeight(camera.position.x,camera.position.z),diveWakeSamples,trailSamples,desertV3:desertV3?.metrics?.()??null,cinematicLighting:quality==='high'?cinematicLighting.metrics():null,riderDetail:riderV3?.getRiderMetrics?.()??null,wormDetail:wormsV3.get('player')?.metrics?.()??null,wormCount:wormsV3.size,cameraPose:{position:camera.position.toArray(),fov:camera.fov,heading},tubeCount:[...wormVisuals.values()].filter(v=>v.tube?.mesh.visible).length};
  }
  function setViewMode(mode){const next=mode==='high'?'high':'cinematic';if(next===viewMode)return viewMode;viewMode=next;headCameraOffset=0;cameraReady=false;camera.position.set(0,0,0);camLook.set(0,0,0);width=height=0;resize();return viewMode;}
  function setQuality(q){
    const next=q==='ultra'?'ultra':q==='low'?'low':q==='high'?'high':'medium';if(next===quality)return;
    cinematicScale=1;
    profiler?.reset();
    const swapUltra=((quality==='ultra'||quality==='low')?quality:'fine')!==((next==='ultra'||next==='low')?next:'fine');quality=next;terrainWorld=0;updateRiderTier();
    if(swapUltra)clearWormVisuals();
    else for(const a of wormVisuals.values())configureMouth(a.mouth);
    if(quality!=='high'){clearV3Worms();clearV3Desert();clearOuterErg();}
    renderer.shadowMap.enabled=quality!=='low'&&quality!=='ultra';
    applyCinemaPreset();lastP={x:1e6,z:1e6};
    sky.visible=quality!=='ultra';foodMesh.material=quality==='ultra'?foodMatUltra:foodMat;
    if(quality==='ultra'){for(const p of particles)p.life=0;dust.visible=false;}
    dustMat.uniforms.uMaxPoint.value=quality==='ultra'?15:quality==='low'?26:64;
    width=0;height=0;resize();
  }
  function setCinematicScale(scale){
    if(!adaptiveHigh||quality!=='high'||scale===cinematicScale)return;
    cinematicScale=clamp(scale,.42,1);width=height=0;resize();
  }
  function render(state,dt=1/60,drawFrame=true){
    if(!state)return;
    const timing=drawFrame?profiler:null;timing?.begin();
    if(dt>1)dt/=1000;dt=clamp(dt,.001,.25);
    elapsed+=dt;
    if(!terrain||terrainWorld!==(state.worldSize||192))setupTerrain(state.worldSize||192);
    resize();
    const player=state.player;
    timing?.mark('setup');
    const aliveIds=new Set();
    for(const w of state.worms||[]){
      const id=w.id;aliveIds.add(id);
      let a=wormVisuals.get(id);
      if(!a){a=newWormVisual(w,player?.id);wormVisuals.set(id,a);}
      drawWorm(w,a,elapsed,player,state.config?.eatRatio||1.18);
      if(quality==='high' && a.head.visible){
        let fine=wormsV3.get(id);
        if(!fine){fine=createWormV3(w,{quality,own:w.id===player?.id,intrinsicCache:wormIntrinsicCache,intrinsicUploadSkip:wormIntrinsicUploadSkip});wormsV3.set(id,fine);scene.add(fine.group);}
        fine.group.visible=true;fine.update(w,sandHeight,dt,adaptiveHigh&&player?Math.hypot(w.x-player.x,w.z-player.z):0);
        if(a.own&&rider.visible&&riderV3)riderV3.anchorToWorm(fine.mesh);
        if(fine.mesh?.material){a.shell.material=fine.mesh.material;a.rim.material=fine.mesh.material;a.rim.receiveShadow=true;}a.shell.geometry=headGeoV3;a.rim.geometry=rimGeoV3;
        if(a.tube)a.tube.mesh.visible=false;a.segs.visible=false;
      }else if(wormsV3.has(id))wormsV3.get(id).group.visible=false;
      if(quality!=='high'){a.shell.material=a.mat;a.shell.geometry=quality==='ultra'?headGeoLite:headGeo;a.rim.material=a.rimMat;a.rim.receiveShadow=false;a.rim.geometry=quality==='ultra'?rimGeoLite:rimGeo;}

    }
    for(const [id,a] of wormVisuals){
      if(!aliveIds.has(id)){
        scene.remove(a.head,a.segs,a.track,a.marker,a.label);a.labelMat.dispose();a.labelTex.dispose();if(a.tube){scene.remove(a.tube.mesh);a.tube.g.dispose();a.tube.material.dispose();}a.segs.dispose();a.teeth.dispose();a.trackG.dispose();a.trackM.dispose();a.mat.dispose();a.rimMat.dispose();a.markerMat.dispose();wormVisuals.delete(id);
      }
    }
    for(const [id,v] of wormsV3){if(!aliveIds.has(id)){scene.remove(v.group);v.dispose?.();wormsV3.delete(id);}}
    timing?.mark('worms');
    updateDiveWake(player);
    drawFood(state.food,elapsed,player);
    updateTraces(state,elapsed);
    if(quality!=='high')updateDust(state,dt);
    updateCamera(player,dt,state.events,state.worms);
    layoutWormLabels();
    timing?.mark('world');
    if(quality==='high'){
      if(!desertV3){desertV3=createDesertV3({scene,worldSize:state.worldSize||192,terrainHeight:sandHeight,vertexSpecialization:terrainVertexSpecialization,requireMenuWarmup:terrainVertexSpecialization});if(!desertV3.group.parent)scene.add(desertV3.group);}
      terrain.visible=false;traceMesh.visible=false;dust.visible=false;
      desertV3.update(state,camera,dt);
      timing?.mark('desert');
      cinematicLighting.prepare(state.worldSize||192);
      // Standard PBR material hooks are attached once per material, including
      // future spawned worms. Sky, particles and UI remain unaffected.
      cinematicLighting.attach(scene);
      desertV3.prepareVertexVariants(renderer,camera,cinematicLighting,state.status==='ready');
    }else{terrain.visible=true;traceMesh.visible=true;}
    const drawScene=()=>renderer.render(scene,camera);
    const drawTerrain=()=>terrainBoxCull&&quality==='high'&&desertV3&&state.status!=='ready'
      ?desertV3.drawWithTerrainBoxCull(camera,drawScene):drawScene();
    if(timing){timing.mark('lighting');timing.draw(drawTerrain);timing.end();}
    else if(drawFrame)drawTerrain();
  }
  function clearWormVisuals(){
    for(const [id,a] of wormVisuals){scene.remove(a.head,a.segs,a.track,a.marker,a.label);a.labelMat.dispose();a.labelTex.dispose();if(a.tube){scene.remove(a.tube.mesh);a.tube.g.dispose();a.tube.material.dispose();}a.segs.dispose();a.teeth.dispose();a.mat.dispose();a.rimMat.dispose();a.trackG.dispose();a.trackM.dispose();a.markerMat.dispose();}
    wormVisuals.clear();priorLabels.clear();
  }
  function reset(){
    profiler?.reset();
    rider.visible=false;riderBank=0;riderDiveDepth=0;riderSurfaceY=0;riderLocated=false;clearV3Worms();clearV3Desert();clearTraces();cameraReady=false;heading=0;cameraRange=1;camera.position.set(0,0,0);camLook.set(0,0,0);camAnchor.set(0,0,0);shake=0;headCameraOffset=0;elapsed=0;lastEventsRef=null;lastShakeEvents=null;
    lastP={x:1e6,z:1e6};dustIndex=0;emissionRemainder=0;wakeMesh.visible=false;diveWakeSamples=0;
    for(const p of particles)p.life=0;
    dustGeo.setDrawRange(0,0);
    clearWormVisuals();
  }
  function dispose(){
    clearOuterErg();reset();riderV3?.dispose?.();wakeGeo.dispose();wakeUltraMat.dispose();traceG.dispose();traceMat.dispose();traceMatFine.dispose();skinTex.dispose();sandLiteTex.dispose();clothTex.dispose();heroClothGeometry.dispose();heroMetalGeometry.dispose();detailedClothMat.dispose();detailedMetalMat.dispose();
    for(const g of riderGeos)g.dispose();for(const m of [cloth,hoodMat,scarfMat,steel,capeMat])m.dispose();
    foodMesh.dispose();halos.dispose();rocks?.dispose();
    for(const x of[armorGeo,headGeo,headGeoV3,armorGeoLite,headGeoLite,rimGeo,rimGeoV3,rimGeoLite,innerGeo,innerGeoV3,toothGeo,markGeo,foodGeo,haloGeo,rockGeo,dustGeo,terrain?.geometry,border?.geometry,sky.geometry])x?.dispose();
    for(const x of[darkMouth,darkMouthUltra,throatMatV3,toothMat,foodMat,foodMatUltra,haloMat,rockMat,rockMatUltra,dustMat,sandMaterial,lowSandMaterial,ultraSandMaterial,border?.material,sky.material])x?.dispose();
    cinematicLighting.dispose();renderer.dispose();
  }
  // Private QA toggle operates on the already rendered state. Attach the
  // same cinematic hook if a variant has not yet been selected by gameplay.
  function setTerrainVertexSpecialization(enabled){
    if(!desertV3)return false;
    const selected=desertV3.setVertexSpecialization(enabled);
    cinematicLighting.attach(scene);
    return selected;
  }
  resize();
  return {resize,render,dispose,reset,setViewMode,getVisualMetrics,setTerrainVertexSpecialization,getViewMode:()=>viewMode,getCamera:()=>camera,cameraHeading:()=>heading,setQuality,setCinematicScale,renderer,scene};
}
