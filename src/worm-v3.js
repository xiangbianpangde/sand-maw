import * as THREE from 'three';
// Original sculpted sandworm shell. Dynamic surface follows the real game body,
// independent of collision geometry; no external model or texture assets.
const TAU=Math.PI*2, clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
let atlas=null,refs=0,assetMapsLoaded=0,assetMapsApplied=0,assetGeneration=0;
const materials=new Set();
const realSources={
 map:new URL('./assets/pbr/worm-diffuse.jpg',import.meta.url).href,
 normalMap:new URL('./assets/pbr/worm-normal.png',import.meta.url).href,
 roughnessMap:new URL('./assets/pbr/worm-rough.jpg',import.meta.url).href
};
function hash(x,y,seed=0){
 let n=Math.imul(x+seed*97,374761393)+Math.imul(y-seed*17,668265263);
 n=Math.imul(n^(n>>>13),1274126177);return ((n^(n>>>16))>>>0)/4294967295;
}
// Atlas bake-only periodic hash lattices. Each entry is the exact value
// formerly calculated repeatedly for every texel. These samplers live only
// during the one-time atlas bake; neither geometry nor shader work changes.
function makeNoise(nx,ny,seed){
 const stride=nx+1,values=new Float64Array(stride*(ny+1));
 for(let y=0;y<=ny;y++)for(let x=0;x<=nx;x++)values[y*stride+x]=hash(x%nx,y%ny,seed);
 return (u,v)=>{
  const x=u*nx,y=v*ny,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
  const a=fx*fx*(3-2*fx),b=fy*fy*(3-2*fy);
  const k=((iy%ny+ny)%ny)*stride+(ix%nx+nx)%nx;
  const q=values[k]*(1-a)+values[k+1]*a,r=values[k+stride]*(1-a)+values[k+stride+1]*a;
  return q*(1-b)+r*b;
 };
}
// One-cell periodic padding means only a pair of modular reductions per
// texel; the nine original nearest sites then use adjacent exact hashes.
function makeCreaseField(nx,ny,seed,trackSite=true){
 const stride=nx+2,n=stride*(ny+2),hx=new Float64Array(n),hy=new Float64Array(n),tag=trackSite?new Float64Array(n):null;
 for(let y=-1;y<=ny;y++)for(let x=-1;x<=nx;x++){
  const wx=(x%nx+nx)%nx,wy=(y%ny+ny)%ny,k=(y+1)*stride+x+1;
  hx[k]=hash(wx,wy,seed);hy[k]=hash(wx,wy,seed+11);if(tag)tag[k]=hash(wx,wy,seed+21);
 }
 return (u,v)=>{
  const x=u*nx,y=v*ny,ix=Math.floor(x),iy=Math.floor(y),center=((iy%ny+ny)%ny+1)*stride+(ix%nx+nx)%nx+1;
  let first=10,second=10,site=0;
  for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
   const gx=ix+i,gy=iy+j,k=center+j*stride+i;
   const dx=gx+.14+.72*hx[k]-x,dy=gy+.14+.72*hy[k]-y;
   const d=dx*dx+dy*dy;
   if(d<first){second=first;first=d;if(tag)site=tag[k];}else if(d<second)second=d;
  }
  const gap=Math.sqrt(second)-Math.sqrt(first);
  return {edge:Math.pow(Math.max(0,1-gap/.20),2),site};
 };
}
// A shallow, compressed skin ridge with a steeper lip. Unlike a sine wave,
 // this leaves an extended broad, load-bearing plateau between folds.
function foldProfile(p){
 const cycles=p/TAU,f=cycles-Math.floor(cycles);
 // Exact same two compression ramps; on the broad plateau there is
 // no ramp work or clamp to evaluate. This is also the atlas profile.
 if(f<.23){const a=f/.23;return a*a*(3-2*a);}
 if(f<=.61)return 1;
 const b=(f-.61)/.39;
 return 1-b*b*(3-2*b);
}
// Six annuli per intrinsic tile instead of three. The unwrap spans roughly
// four body radii in U and much more skin around V: choose physically scaled
// cell densities, irregularly fractured local folds and restrained dry
// relief, not uniformly spaced thin stripes. Every layer is original and
// periodic across the texture edge; all maps still share one 1024x512 atlas.
const ANNULI_PER_TILE=6;
// Shared immutable samples of a raised cosine furrow. The revised anatomy
// uses an intrinsically warped arc phase; interpolated samples replace two
// per-vertex cosines and keep the existing tight CPU/mesh budget. Legacy
// diagnostic/contact geometry still uses its exact original expressions.
const LIP_SAMPLES=512;
const lipTable=Float64Array.from({length:LIP_SAMPLES},(_,i)=>Math.pow(.5+.5*Math.cos(i/LIP_SAMPLES*TAU),11));
function makeAtlas(){
 const coarseNoise=makeNoise(9,19,2);
 const medNoise=makeNoise(29,67,3);
 const fineNoise=makeNoise(101,181,4);
 const phaseNoise=makeNoise(8,13,11);
 const foldNoise=makeNoise(18,25,61);
 const warpUNoise=makeNoise(47,67,102);
 const warpVNoise=makeNoise(55,83,103);
 const erosionNoise=makeNoise(15,31,78);
 const ageNoise=makeNoise(5,12,89);
 const mottleNoise=makeNoise(7,13,126);
 const macroCreases=makeCreaseField(16,39,32,false),microCreases=makeCreaseField(36,89,53);
 const W=1024,H=512,N=W*H,height=new Float32Array(N),color=new Uint8Array(N*4),rough=new Uint8Array(N*4),normal=new Uint8Array(N*4);
 const sine=(n,f)=>Float64Array.from({length:n},(_,i)=>Math.sin(TAU*(i/n)*f));
 const sinV9=sine(H,9),sinV3=sine(H,3),sinV6=sine(H,6),sinV4=sine(H,4),sinU5=sine(W,5),sinU9=sine(W,9);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const u=x/W,v=y/H,k=y*W+x;
   const coarse=coarseNoise(u,v),med=medNoise(u,v),fine=fineNoise(u,v),grit=hash(x,y,5);
   const phase=TAU*(u*ANNULI_PER_TILE+.045*(phaseNoise(u,v)-.5)+.006*sinV9[y]);
   const broad=foldProfile(phase),lip=Math.pow(.5+.5*Math.cos(phase-.16),10);
   // Compression creases form broken local bands, not full rings of
   // identical corrugations printed on every elevated shoulder.
   const oldFold=foldNoise(u,v),strandGate=.16+.84*clamp((oldFold-.25)*1.8,0,1);
   // A short, irregular subsidiary compression lip gathers skin beside
   // the annular furrow. Variable local amplitude/phase lets it peter out
   // into flesh rather than print a secondary ring around the whole body.
   const lipGate=.06+.94*strandGate*strandGate,softLip=lip*lipGate;
   const gathered=Math.pow(.5+.5*Math.cos(phase-.63+(oldFold-.5)*1.58+.42*sinV3[y]),7)*strandGate*(.22+.78*med);
   // Irregular soft compression creases stretch tangentially through the
   // local flexible hide, feathering into the shoulder. Not polygonal plates.
   const supple=Math.pow(.5+.5*Math.sin(phase*2.0+oldFold*7.1+coarse*3.3),8)*strandGate*med;
   const foldMask=(.16+.84*Math.pow(.5+.5*Math.cos(phase+.74),3))*strandGate;
   const wrinkle=Math.pow(.5+.5*Math.sin(phase*4+med*6.9+coarse*3.8),7)*foldMask;
   const fineWrinkle=Math.pow(.5+.5*Math.sin(phase*10+med*9.3+fine*1.3),8)*foldMask*(.3+.7*med);
   const scar=Math.pow(.5+.5*Math.sin(TAU*(v*21+(coarse-.5)*.47+med*.085)),10)*Math.pow(med,1.5)*(.2+.8*strandGate);
   const pore=Math.pow(Math.max(0,(fine-.62)*2.62),2);
   // Weathered leather has continuous rounded flesh, not separately
   // colored polygonal stones. The macrocell edge only masks broken
   // fissure segments: eliminate discontinuous nearest-site pigment
   // and plate height. All broad pigment/swelling now comes from
   // continuous periodic fields. Finer cracks retain tactile detail.
   const wu=u+(coarse-.5)*.038+(warpUNoise(u,v)-.5)*.016+sinV6[y]*.003;
   const wv=v+(med-.5)*.016+(warpVNoise(u,v)-.5)*.007+sinU5[x]*.005;
   const cells=macroCreases(wu,wv),little=microCreases(wu+.013,wv+.007);
   const erosion=erosionNoise(u,v),age=ageNoise(u+.04,v);
   const crease=cells.edge*(.22+.78*oldFold)*(.38+.62*med)*(.38+.62*erosion);
   const micro=little.edge*(.28+.72*little.site)*(.24+.76*fine);
   const flesh=(.35+.65*oldFold)*(.45+.55*erosion);
   const mottled=mottleNoise(u+.018*sinV4[y],v+.009*sinU9[x]);
   // Silt accumulates in sheltered fissures and gets worn off the broad
   // shoulders. Slow age variation breaks the repetition of the annuli.
   const worn=clamp((age-.24)*1.4,0,1)*(.3+.7*broad);
   const deposit=clamp((erosion-.29)*1.40,0,1)*(.40+.60*age)*(1-.36*crease)*(1-.38*softLip);
   const pitDust=(.25+.75*erosion)*crease*med;
   // A shallower macro fissure and smooth flesh swell, with distributed
   // fine/grain relief rather than a hard raised plate edge. Shadows
   // within compressed folds are principally albedo/roughness, not
   // exaggerated normal spikes; geometry still supplies the big annuli.
   height[k]=.074*broad-.041*softLip-.061*gathered-.054*supple-.070*wrinkle-.031*fineWrinkle-.026*scar+.071*med+.109*fine+.026*grit-.067*pore-.061*crease-.041*micro+.030*flesh+.030*deposit+.016*pitDust;
   const shade=(coarse-.5)*43+(med-.5)*28+(mottled-.5)*44+(fine-.5)*18+(grit-.5)*7-23*softLip-22*gathered-21*supple-24*wrinkle-8*fineWrinkle-13*scar-12*pore+5*broad-19*crease-13*micro+4*flesh+19*deposit+16*worn+7*pitDust;
   const cool=(1-age)*(coarse-.5)*7;
   const warmth=(mottled-.5)*17+(age-.5)*12;
   const rgb=[115+shade+11*deposit+5*worn+warmth-cool,108+shade*.96+6*deposit+warmth*.24+cool*.30,96+shade*.88-3*deposit-warmth*.4+cool];
   const off=k*4;for(let a=0;a<3;a++)color[off+a]=clamp(Math.round(rgb[a]),39,216);color[off+3]=255;
   const rr=clamp(Math.round(226+14*fine+15*deposit+8*worn-19*softLip-19*gathered-15*supple-12*crease+8*age+5*flesh),192,255);rough[off]=rough[off+1]=rough[off+2]=rr;rough[off+3]=255;
 }
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const k=(y*W+x)*4,dx=(height[y*W+(x+1)%W]-height[y*W+(x+W-1)%W])*5.55,dy=(height[((y+1)%H)*W+x]-height[((y+H-1)%H)*W+x])*3.25;
   const inv=1/Math.hypot(dx,dy,1);
   normal[k]=Math.round((.5-.5*dx*inv)*255);normal[k+1]=Math.round((.5-.5*dy*inv)*255);normal[k+2]=Math.round((.5+.5*inv)*255);normal[k+3]=255;
 }
 const tex=(bytes,srgb=false)=>{
   const t=new THREE.DataTexture(bytes,W,H,THREE.RGBAFormat);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;
   if(srgb)t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;return t;
 };
 return {map:tex(color,true),normalMap:tex(normal),roughnessMap:tex(rough)};
}
// Verified local CC0 Poly Haven brown_leather images are desaturated into a
// weathered mud/chitin tile. Keep procedural folds and occlusion present:
// actual leather is too red/black and flat by itself. Merge decoded pixels into
// the PBR fallback maps, asynchronously replacing every active shared material.
function mergeReal(key,image,fallback){
 const W=fallback.image.width,H=fallback.image.height,canvas=document.createElement('canvas');
 canvas.width=W;canvas.height=H;const ctx=canvas.getContext('2d',{willReadFrequently:true});
 if(!ctx)throw Error('No Canvas2D for PBR texture combination');
 // Sample the source at comparable angular and longitudinal world scale.
 for(let ty=0;ty<3;ty++)for(let tx=0;tx<1;tx++)ctx.drawImage(image,tx*W,ty*H/3,W,H/3);
 const src=ctx.getImageData(0,0,W,H).data,base=fallback.image.data,out=new Uint8Array(base.length);
 for(let i=0;i<base.length;i+=4){
   if(key==='map'){
     const l=src[i]*.24+src[i+1]*.62+src[i+2]*.14;
     const leather=clamp(l*1.56+22,49,175);
     // Keep local fractured wrinkles and gently desaturate the reddish CC0 leather.
     out[i]=Math.round(base[i]*.74+leather*.26);
     out[i+1]=Math.round(base[i+1]*.74+leather*.24);
     out[i+2]=Math.round(base[i+2]*.74+leather*.22);
   }else if(key==='normalMap'){
     const x=((base[i]-127.5)/127.5)*.88+((src[i]-127.5)/127.5)*.65;
     const y=((base[i+1]-127.5)/127.5)*.88+((src[i+1]-127.5)/127.5)*.65;
     const inv=1/Math.hypot(x,y,1);
     out[i]=Math.round((.5+.5*x*inv)*255);out[i+1]=Math.round((.5+.5*y*inv)*255);out[i+2]=Math.round((.5+.5*inv)*255);
   }else{
     const rough=clamp(Math.round(base[i+1]*.83+src[i+1]*.17+8),196,255);
     out[i]=out[i+1]=out[i+2]=rough;
   }out[i+3]=255;
 }
 const t=new THREE.DataTexture(out,W,H,THREE.RGBAFormat);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.anisotropy=8;if(key==='map')t.colorSpace=THREE.SRGBColorSpace;t.needsUpdate=true;
 return t;
}
function loadReal(){
 if(typeof document==='undefined')return;
 const token=++assetGeneration,loader=new THREE.TextureLoader();
 for(const [key,path] of Object.entries(realSources))loader.load(path,(texture)=>{
   if(token!==assetGeneration||!atlas){texture.dispose();return;}
   assetMapsLoaded++;
   try{
     const old=atlas[key],merged=mergeReal(key,texture.image,old);
     atlas[key]=merged;assetMapsApplied++;
     for(const material of materials){material[key]=merged;material.needsUpdate=true;}
     old.dispose();
   }catch(e){console.warn('Worm PBR fallback retained:',key,e.message);}
   texture.dispose();
 },undefined,()=>{});
}
function acquire(){if(!atlas){atlas=makeAtlas();assetMapsLoaded=assetMapsApplied=0;loadReal();}refs++;return atlas;}
function release(){if(--refs===0&&atlas){assetGeneration++;Object.values(atlas).forEach(t=>t.dispose());atlas=null;}}

const cat=(a,b,c,d,t)=>.5*((2*b)+(-a+c)*t+(2*a-5*b+4*c-d)*t*t+(-a+3*b-3*c+d)*t*t*t);
export function createWormV3(w,options={}){
 const high=options.quality!=='low',hero=options.own===true||!w.ai;
 // Reference-profile mode is a diagnostic for the exact SM-010 hot-loop
 // regression (geometry attributes, not the new material). It does not
 // select a lower-quality production profile.
 const sculpted=options.sculptedDetail!==false,uvPeriod=TAU*(sculpted?ANNULI_PER_TILE:3);
 // Keep the previously accepted W1 sculpture available for deterministic
 // regression tests. The new post-saddle shape uses the same draw topology.
 const revised=sculpted&&high&&options.anatomyRevision!==false;
 let identity=0;
 for(const c of String(w.id??'worm'))identity=(Math.imul(identity,31)+c.charCodeAt(0))|0;
 const dye=hash(identity,17,93),dyePhase=TAU*dye;
 // Extra topology only on the player, where the close camera can see it.
 // Enemy triangle budgets are unchanged; all creatures share the same atlas.
 const sides=high?(hero?48:32):20,stride=sides+1,max=high?(hero?300:224):136;
 const pos=new Float32Array(max*stride*3),nor=new Float32Array(pos.length),col=new Float32Array(pos.length),uv=new Float32Array(max*stride*2),ind=[];
 for(let i=0;i<max-1;i++)for(let j=0;j<sides;j++){
  const a=i*stride+j,b=a+1,c=a+stride,d=c+1;ind.push(a,c,b,b,c,d);
 }
 const geometry=new THREE.BufferGeometry();
 for(const [name,data,n] of [['position',pos,3],['normal',nor,3],['color',col,3],['uv',uv,2]])geometry.setAttribute(name,new THREE.BufferAttribute(data,n).setUsage(THREE.DynamicDrawUsage));
 geometry.setIndex(ind);geometry.setDrawRange(0,0);
 const textures=acquire();
 const material=new THREE.MeshPhysicalMaterial({...textures,color:0xffffff,roughness:1,metalness:0,vertexColors:true,normalScale:new THREE.Vector2(1.01,1.00),specularIntensity:.39,clearcoat:0});materials.add(material);
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=true;geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),0);mesh.castShadow=true;mesh.receiveShadow=true;
 const group=new THREE.Group();group.add(mesh);group.name='Original layered-muscle sandworm';
 const cos=Array.from({length:stride},(_,j)=>Math.cos(j/sides*TAU)),sin=Array.from({length:stride},(_,j)=>Math.sin(j/sides*TAU));
 const flankWeight=cos.map(c=>1-c*c),dorsalLight=cos.map(c=>.92+.10*c),
  dorsalDust=cos.map(c=>.40+.60*Math.max(0,c)),mineralWeight=cos.map(c=>.68+.32*c);
 // Angular harmonics are static. Hoist weathering's two directional terms
 // out of the hot per-vertex loop using sin(a+b), so all live enemies remain
 // at the same topology and no extra trigonometric calls occur per vertex.
 const harmonics=new Map([2,3,4,7,8,9,11,13].map(h=>[h,Array.from({length:sides},(_,j)=>[Math.sin((j/sides*TAU)*h),Math.cos((j/sides*TAU)*h)])]));
 const [angular2,angular3,angular4,angular7,angular8,angular9,angular11,angular13]=[2,3,4,7,8,9,11,13].map(h=>harmonics.get(h));
 // sin(phi*k+shift) / cos(phi*k+shift): exact angle-addition, retaining
 // every sculpted fold and the same full-resolution ring topology.
 const shift=(out,a)=>{out[0]=Math.sin(a);out[1]=Math.cos(a);};
 const shiftedSin=(a,b)=>a[0]*b[1]+a[1]*b[0];
 const shiftedCos=(a,b)=>a[1]*b[1]-a[0]*b[0];
 const pow7=a=>{const a2=a*a,a4=a2*a2;return a4*a2*a;};
 const pow11=a=>{const a2=a*a,a4=a2*a2,a8=a4*a4;return a8*a2*a;};
 const cx=new Float32Array(max),cy=new Float32Array(max),cz=new Float32Array(max),ss=new Float32Array(max),depths=new Float32Array(max);
 // Reuse ring-local harmonic slots and cumulative distances instead of
 // allocating thousands of temporary arrays every frame. The computed
 // values and legacy geometric profile stay unchanged.
 const sh3=[0,0],sh7=[0,0],sh11=[0,0],sh3inner=[0,0],sh9=[0,0],sh4=[0,0],sh8=[0,0],sh3mantle=[0,0],sh13=[0,0],sh2shade=[0,0];
 const prevAngle=Array.from({length:sides},(_,j)=>(j+sides-1)%sides),nextAngle=Array.from({length:sides},(_,j)=>(j+1)%sides);
 const toneR=w.ai?.96:1.04,toneG=w.ai?.96:1.01,toneB=w.ai?.98:.98;
 const tint=sculpted?(dye-.5)*.045:0;
 let cumulative=new Float32Array(70);
 // One exact intrinsic cross-section per active worm. Float64 keeps the
 // multiplication boundary identical to the original Number operations.
 const intrinsic=options.intrinsicCache===true?new Float64Array(max*stride*2):null;
 const skipIntrinsicUploads=options.intrinsicUploadSkip===true;
 let priorLength,priorRadius,priorCount,priorAI;
 let disposed=false, distant=false;
 function update(w,groundHeight,dt=0,headDistance=0){
  if(disposed)return;
  group.visible=w.alive!==false;if(!group.visible)return;
  const source=w.body?.length>1?w.body:[{x:w.x,z:w.z},{x:w.x-Math.cos(w.angle||0)*5,z:w.z-Math.sin(w.angle||0)*5}];
  const r=Math.max(.36,w.size||1),jump=Math.max(0,w.jumpHeight||0);
  if(cumulative.length<source.length)cumulative=new Float32Array(source.length);cumulative[0]=0;for(let i=1;i<source.length;i++)cumulative[i]=cumulative[i-1]+Math.hypot(source[i].x-source[i-1].x,source[i].z-source[i-1].z);
  const length=Math.max(.05,cumulative[source.length-1]);
  // Keep full close-up topology for the rider and enemy tails near the player.
  // Hysteresis keeps the ring count stable when a worm crosses the far boundary.
  const nearestBound=headDistance-length-r;
  distant=!hero&&(distant?nearestBound>24:nearestBound>30);
  const spacing=high?(hero?.053:distant?.14:.072):.14;
  const count=clamp(Math.ceil(length/Math.max(.065,r*spacing))+1,3,max);
  let k=1;
  for(let i=0;i<count;i++){
    const at=length*i/(count-1);while(k<source.length-1&&cumulative[k]<at)k++;
    const a=source[Math.max(0,k-2)],b=source[k-1],c=source[k],d=source[Math.min(source.length-1,k+1)],f=clamp((at-cumulative[k-1])/Math.max(.001,cumulative[k]-cumulative[k-1]),0,1);
    cx[i]=i===0?w.x:cat(a.x,b.x,c.x,d.x,f);cz[i]=i===0?w.z:cat(a.z,b.z,c.z,d.z,f);
    const t=i/(count-1);
    // The head follows its real submerged state. Historical segment depth
    // remains in the trail: a dive rolls gradually down the body, not a whole
    // worm teleport beneath the surface.
    const depthA=Number.isFinite(b.diveDepth)?b.diveDepth:0,depthB=Number.isFinite(c.diveDepth)?c.diveDepth:0;
    const depth=i===0?Math.max(0,w.diveDepth??depthA):Math.max(0,depthA+(depthB-depthA)*f);
    depths[i]=depth;
    cy[i]=groundHeight(cx[i],cz[i])+r*.12-depth+jump*Math.pow(1-t,1.55);ss[i]=at/r;
  }
  const reuse=intrinsic!==null&&priorLength===length&&priorRadius===r&&priorCount===count&&priorAI===!!w.ai;
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(let i=0;i<count;i++){
    const a=Math.max(0,i-1),b=Math.min(count-1,i+1);
    let dx=cx[a]-cx[b],dz=cz[a]-cz[b],dy=cy[a]-cy[b],len=Math.hypot(dx,dz);
    if(len<.001){dx=Math.cos(w.angle||0);dz=Math.sin(w.angle||0);len=1;}
    dx/=len;dz/=len;const tilt=clamp(dy/len,-.70,.70),upScale=1/Math.sqrt(1+tilt*tilt);
    if(reuse){
      for(let j=0;j<sides;j++){
        const jj=i*stride+j,o=jj*3,u=intrinsic[jj*2]*upScale,v=intrinsic[jj*2+1];
        pos[o]=cx[i]-dz*v-dx*tilt*u;pos[o+1]=cy[i]+u;pos[o+2]=cz[i]+dx*v-dz*tilt*u;
        const px=pos[o],py=pos[o+1],pz=pos[o+2];
        if(px<minX)minX=px;if(py<minY)minY=py;if(pz<minZ)minZ=pz;
        if(px>maxX)maxX=px;if(py>maxY)maxY=py;if(pz>maxZ)maxZ=pz;
      }
      const first=i*stride,last=first+sides;
      for(let c=0;c<3;c++)pos[last*3+c]=pos[first*3+c];
      continue;
    }
    const t=i/(count-1),s=ss[i],tail=1-.92*t**5.6,breadth=w.ai?1.02:1+.75*clamp((s-.6)/1.65,0,1);
    // Unequal annuli, arching longitudinal seams and low-frequency muscular
    // bands. Limit actual displacement frequencies to the mesh Nyquist rate;
    // fine scars belong to the normal map, not noisy polygonal silhouettes.
    // Maintain exact contact crown at the saddle and front mount. More
    // variable spacing and thickness further back breaks identical annuli.
    const bloom=clamp((s-3.25)/2,0,1);
    // Keep the entire rider's front saddle contact region bit-exact
    // (positions/normals up to the onset). Grow asymmetric posterior
    // musculature smoothly; no additional dynamic rings or UV seams.
    const gate=sculpted&&high&&hero?clamp((s-4.4)/2.1,0,1):0;
    const anatomy=gate*gate*(3-2*gate);
    const plateLoad=anatomy?(.5+.5*Math.sin(s*.92+.7*Math.sin(s*.33))):0;
    const sectionWarp=anatomy?anatomy*(.29*Math.sin(s*.64)+.16*Math.sin(s*1.89)):0;
    const mineralShade=sculpted?(.5+.5*Math.sin(s*.28+dyePhase+.7*Math.sin(s*.67))-.5)*.12:0;
    const irregularPhase=bloom*(.37*Math.sin(s*.43)+.29*Math.sin(s*3.17));
    const phase=s*TAU/.64+.70*Math.sin(s*.88)+.36*Math.sin(s*2.19)+.15*Math.sin(s*4.7)+irregularPhase;
    const muscle=.022*Math.sin(s*.77)+.015*Math.sin(s*1.51);
    const pigment=.5+.5*Math.sin(s*.48+1.5*Math.sin(s*.19)+(w.ai?2.1:0));
    const ribAge=.5+.5*Math.sin(s*2.29+.73*Math.sin(s*.77));
    // Intrinsic longitudinal load: some consecutive annuli telescope into
    // broad flesh, others expose a narrow folded lip. Arc length is stable
    // as the creature turns, so folds never swim across the body. Preserve
    // the entire former front saddle and a margin for difference normals;
    // enemies retain their mouth/neck collar. No new geometry or UV storage.
    const morphGate=revised?clamp((s-(hero?4.60:.82))/(hero?1.38:1.08),0,1):0;
    const morph=morphGate*morphGate*(3-2*morphGate)*(hero?.48:1);
    let offset=0,widthWarp=0,lipRoll=0,load=0,shoulderGain=1,grooveGain=1,innerGain=1;
    if(morph){
      const slow=Math.sin(s*1.57+.52*Math.sin(s*.43)),quick=Math.sin(s*3.31);
      offset=morph*(1.06*slow+.49*quick);
      load=.55*ribAge+.45*(.5+.5*slow);
      widthWarp=morph*(.96*slow+.26*quick);
      lipRoll=morph*(.30*quick+.14*(ribAge-.5));
      shoulderGain=1-morph*(.18-.13*load);
      grooveGain=1-morph*(.73-.67*load);
      innerGain=1-morph*(.82-.57*load);
    }
    const weatherA=s*.85+pigment*2.4,weatherB=-s*.47;
    const sa=Math.sin(weatherA),ca=Math.cos(weatherA),sb=Math.sin(weatherB),cb=Math.cos(weatherB);
    // These shifts depend on arc length only, not the angular vertex. Hoist
    // every separable trig term from O(rings*sides) to O(rings).
    shift(sh3,s*.88);shift(sh7,-s*.44);shift(sh11,s*1.8);shift(sh3inner,s*.93);
    shift(sh9,s*.91+.7*Math.sin(s*2.2));shift(sh4,s*.63);shift(sh8,-s*1.3);
    shift(sh3mantle,s*.29);shift(sh13,s*2.1);shift(sh2shade,s*.71);
    const neck=clamp(s/.55,0,1),baseRadius=r*Math.max(.055,tail),ribScale=(.13+.06*ribAge);
    for(let j=0;j<sides;j++){
      const j0=j,cr=cos[j0],sr=sin[j0],a2=angular2[j0],a3=angular3[j0];
      const shadeWave=shiftedSin(a2,sh2shade);
      const corr0=phase+.27*shiftedSin(a3,sh3)+.13*shiftedSin(angular7[j0],sh7)+.055*shiftedSin(angular11[j0],sh11);
      let corr=anatomy?corr0+sectionWarp+anatomy*.12*shadeWave:corr0;
      const mantle4=shiftedCos(angular4[j0],sh4),mantle3=shiftedSin(a3,sh3mantle);
      const innerShift=.25*shiftedSin(a3,sh3inner);
      let shoulder,groove,innerFold;
      if(morph){
        // Smoothly arch the annular seams over the flank. A monotonic cubic
        // remap keeps the lip and UV aligned while changing the ridge-to-
        // valley width and direction of the overhang. It meets exactly at
        // each full cycle; variable load fuses or opens the compressed lip.
        const cycles=(corr+offset+morph*(.46*mantle3+.29*shadeWave+.18*mantle4))/TAU;
        const whole=Math.floor(cycles),f=cycles-whole;
        const q=f+f*(1-f)*(lipRoll+widthWarp*(f-.5));
        const warped=whole+q;
        corr=warped*TAU;
        // Inline the exact shoulder and lips in the vertex kernel. Avoid
        // boxed numeric returns/GC pressure if the engine does not inline
        // small helpers inside this already-large dynamic update function.
        let profile;
        if(q<.23){const a=q/.23;profile=a*a*(3-2*a);}
        else if(q<=.61)profile=1;
        else{const b=(q-.61)/.39;profile=1-b*b*(3-2*b);}
        shoulder=profile*shoulderGain;
        const gx=(warped-.14/TAU)*LIP_SAMPLES,gi=Math.floor(gx),gf=gx-gi;
        const ga=lipTable[gi&(LIP_SAMPLES-1)],gb=lipTable[(gi+1)&(LIP_SAMPLES-1)];
        groove=(ga+(gb-ga)*gf)*grooveGain*(1+morph*.16*(flankWeight[j0]-.5));
        const ix=(warped*2+(-1.15+innerShift)/TAU)*LIP_SAMPLES,ii=Math.floor(ix),iff=ix-ii;
        const ia=lipTable[ii&(LIP_SAMPLES-1)],ib=lipTable[(ii+1)&(LIP_SAMPLES-1)];
        innerFold=(ia+(ib-ia)*iff)*innerGain;
      }else{
        // Bit-exact former saddle, mouth collar, legacy and low profile.
        shoulder=foldProfile(corr);
        groove=pow11(.5+.5*Math.cos(corr-.14));
        innerFold=pow11(.5+.5*Math.cos(corr*2-1.15+innerShift));
      }
      const flute=pow7(.5+.5*shiftedSin(angular9[j0],sh9));
      const mantle=.022*mantle4+.011*shiftedSin(angular8[j0],sh8)+.013*mantle3;
      const irregular=mantle+muscle+.007*shiftedSin(angular13[j0],sh13);
      const flankWear=bloom*flankWeight[j0]*(.012*(ribAge-.5)*shoulder-.014*(pigment-.5)*groove);
      // Thick broad annular shoulders and a tighter compliant lip,
      // with irregular lateral load. Bounded radial displacement, not
      // extra polygons or a silhouette-threatening high frequency grid.
      let muscular=0;
      if(anatomy){
        const loadedFlank=flankWeight[j0]*(.48+.52*plateLoad);
        muscular=anatomy*((.030+.012*plateLoad)*(shoulder-.45)-.023*groove-.010*innerFold+loadedFlank*(.021*mantle4+.010*mantle3));
      }
      const ring=.932+.058*shoulder-.067*groove-.021*innerFold-.014*flute+irregular+flankWear+muscular;
      const radius=baseRadius*(1+(ring-1)*neck);
      const u=cr*radius*upScale,v=sr*radius*breadth,jj=(i*stride+j),o=jj*3;
      if(intrinsic){intrinsic[jj*2]=cr*radius;intrinsic[jj*2+1]=v;}
      pos[o]=cx[i]-dz*v-dx*tilt*u;pos[o+1]=cy[i]+u;pos[o+2]=cz[i]+dx*v-dz*tilt*u;
      const px=pos[o],py=pos[o+1],pz=pos[o+2];
      if(px<minX)minX=px;if(py<minY)minY=py;if(pz<minZ)minZ=pz;
      if(px>maxX)maxX=px;if(py>maxY)maxY=py;if(pz>maxZ)maxZ=pz;
      uv[jj*2]=corr/uvPeriod;uv[jj*2+1]=j/sides;
      const deposit=(.5+.5*(a3[0]*ca+a3[1]*sa))*(.5+.5*(a2[0]*cb+a2[1]*sb));
      const weather=deposit*(.30+.70*shoulder)*dorsalDust[j0];
      const back=dorsalLight[j0];
      const shade=back*(.92+.06*shoulder-ribScale*groove-.066*innerFold-.036*flute)+ .034*shadeWave+(pigment-.5)*.18+(ribAge-.5)*.10+.11*weather;
      // Broken mineral staining, sun-worn ochre shoulders and cooler folds.
      // Large-scale color follows the worm's intrinsic arc length (no texture
      // swimming as it moves), so the repeating atlas never repeats the age.
      const stain=mineralShade*mineralWeight[j0];
      col[o]=shade*toneR+.055*weather+stain+tint;
      col[o+1]=shade*toneG+.018*weather+stain*.94;
      col[o+2]=shade*toneB-.028*weather+stain*.83-tint;
    }
    // The ring seam is the same world-space point and material sample.
    // Only wrapped V differs. Copy it rather than reevaluating the entire
    // intrinsic surface and including a duplicate point in the bounds.
    const first=i*stride,last=first+sides;
    for(let c=0;c<3;c++){pos[last*3+c]=pos[first*3+c];col[last*3+c]=col[first*3+c];}
    uv[last*2]=uv[first*2];uv[last*2+1]=1;
  }
  if(intrinsic&&!reuse){priorLength=length;priorRadius=r;priorCount=count;priorAI=!!w.ai;}
  // Finite-difference normals of the actual displaced surface, including folded
  // creases, curvature, taper, breadth and rising/falling body slope.
  for(let i=0;i<count;i++){
    const row=i*stride,prev=Math.max(0,i-1)*stride,next=Math.min(count-1,i+1)*stride;
    for(let j=0;j<sides;j++){
      const a=(prev+j)*3,b=(next+j)*3,c=(row+prevAngle[j])*3,d=(row+nextAngle[j])*3,o=(row+j)*3;
      const ax=pos[b]-pos[a],ay=pos[b+1]-pos[a+1],az=pos[b+2]-pos[a+2],bx=pos[d]-pos[c],by=pos[d+1]-pos[c+1],bz=pos[d+2]-pos[c+2];
      const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx,inv=1/Math.max(.000001,Math.sqrt(x*x+y*y+z*z));
      nor[o]=x*inv;nor[o+1]=y*inv;nor[o+2]=z*inv;
    }
    for(let c=0;c<3;c++)nor[(row+sides)*3+c]=nor[row*3+c];
  }
  // Conservative sphere around the full active dynamic geometry, including
  // tail, terrain altitude, the broad shoulder and ballistic jump. Padding
  // covers Float32 rounding. Ignore unused preallocated vertices.
  geometry.boundingSphere.center.set((minX+maxX)*.5,(minY+maxY)*.5,(minZ+maxZ)*.5);
  geometry.boundingSphere.radius=Math.hypot(maxX-minX,maxY-minY,maxZ-minZ)*.5+Math.max(.025,r*.035);
  geometry.setDrawRange(0,(count-1)*sides*6);
  // Upload only the active indexed rings, not unused maximum-capacity vertices.
  // Exact intrinsic hits do not write color/UV. Keep any pending dirty range
  // and version intact (including a miss that has not been rendered yet).
  // A fresh/context-restored WebGLAttributes buffer still uploads its full array.
  for(const a of Object.values(geometry.attributes)){
    if(skipIntrinsicUploads&&reuse&&(a.array===col||a.array===uv))continue;
    a.clearUpdateRanges();a.addUpdateRange(0,count*stride*a.itemSize);a.needsUpdate=true;
  }
 }
 function dispose(){if(disposed)return;disposed=true;group.remove(mesh);geometry.dispose();materials.delete(material);material.dispose();release();}
 return {group,update,dispose,mesh,metrics:()=>({assetMapsLoaded,assetMapsApplied,triangles:geometry.drawRange.count/3,resolution:[1024,512],sides,headDepth:depths[0]})};
}

