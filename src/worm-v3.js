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
function noise(u,v,nx,ny,seed){
 const x=u*nx,y=v*ny,ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
 const a=fx*fx*(3-2*fx),b=fy*fy*(3-2*fy);
 const get=(i,j)=>hash((i%nx+nx)%nx,(j%ny+ny)%ny,seed);
 const q=get(ix,iy)*(1-a)+get(ix+1,iy)*a,r=get(ix,iy+1)*(1-a)+get(ix+1,iy+1)*a;
 return q*(1-b)+r*b;
}
// Warped elongated cellular creases. Nearest two jittered sites define
// interrupted irregular cell boundaries rather than a repetitive grid.
function creaseField(u,v,nx,ny,seed){
 const x=u*nx,y=v*ny,ix=Math.floor(x),iy=Math.floor(y);
 let first=10,second=10,site=0;
 for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
   const gx=ix+i,gy=iy+j,wx=(gx%nx+nx)%nx,wy=(gy%ny+ny)%ny;
   const dx=gx+.14+.72*hash(wx,wy,seed)-x,dy=gy+.14+.72*hash(wx,wy,seed+11)-y;
   const d=dx*dx+dy*dy;
   if(d<first){second=first;first=d;site=hash(wx,wy,seed+21);}else if(d<second)second=d;
 }
 const gap=Math.sqrt(second)-Math.sqrt(first);
 return {edge:Math.pow(Math.max(0,1-gap/.20),2),site};
}
// A shallow, compressed skin ridge with a steeper lip. Unlike a sine wave,
 // this leaves an extended broad, load-bearing plateau between folds.
function foldProfile(p){
 const f=p/TAU-Math.floor(p/TAU);
 const a=Math.min(1,f/.23),b=Math.max(0,Math.min(1,(f-.61)/.39));
 return a*a*(3-2*a)*(1-b*b*(3-2*b));
}
function makeAtlas(){
 const W=1024,H=512,N=W*H,height=new Float32Array(N),color=new Uint8Array(N*4),rough=new Uint8Array(N*4),normal=new Uint8Array(N*4);
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const u=x/W,v=y/H,k=y*W+x;
   const coarse=noise(u,v,8,6,2),med=noise(u,v,33,25,3),fine=noise(u,v,135,78,4),grit=hash(x,y,5);
   // The atlas is mapped in intrinsic ring coordinates. Broad soft tissue,
   // compressed layered wrinkles, and eroded irregular scales are separate
   // spatial frequencies. Keep a continuous plateau instead of dark tire bands.
   const warp=(noise(u,v,7,10,11)-.5)*.10;
   const phase=TAU*(u*3+warp+.018*Math.sin(TAU*v*7)+.012*Math.sin(TAU*v*19));
   const broad=foldProfile(phase);
   const lip=Math.pow(.5+.5*Math.cos(phase-.16),12);
   const wrinkleMask=.30+.70*Math.pow(.5+.5*Math.cos(phase+.65),2);
   // Layered circumferential compression lines are broken up by local scars.
   const wrinkle=Math.pow(.5+.5*Math.sin(phase*5+med*5.9+coarse*2.9),7)*wrinkleMask;
   const fineWrinkle=Math.pow(.5+.5*Math.sin(phase*13+med*7.1+fine*.9),8)*(.25+.75*wrinkleMask);
   const scar=Math.pow(.5+.5*Math.sin(TAU*(v*27+(coarse-.5)*.39+med*.04)),12)*(.16+.84*med)*(.30+.70*wrinkleMask);
   const pore=Math.pow(Math.max(0,(fine-.57)*2.32),2);
   // Compensate the fact that the unwrap is physically narrower along the
   // body than around it. Cells and scars now retain their organic shape.
   const wu=u+(coarse-.5)*.037+Math.sin(TAU*v*7)*.004;
   const wv=v+(med-.5)*.020+Math.sin(TAU*u*5)*.007;
   const cells=creaseField(wu,wv,21,61,32),little=creaseField(wu+.013,wv+.007,43,119,53);
   const crease=cells.edge*(.32+.68*cells.site)*(.4+.6*med);
   const micro=little.edge*(.28+.72*little.site)*(.35+.65*fine);
   const erosion=noise(u,v,15,32,78),age=noise(u+.04,v,5,9,89);
   // Abrasion preferentially removes protruding hide. Fine silt packs into
   // sheltered pits and exposed rough crests; weathering settles in irregular
   // islands, not identical rings. Keep the fine-grain PBR response separate
   // from broad pigment so diffuse highlights do not turn into varnish.
   const worn=Math.max(0,(age-.26)*1.35)*(.40+.60*broad);
   const deposit=Math.max(0,(erosion-.32)*1.5)*(.45+.55*age)*(1-.50*crease)*(1-.40*lip);
   const pitDust=(.25+.75*erosion)*crease*med;
   height[k]=.19*broad-.08*lip-.105*wrinkle-.046*fineWrinkle-.048*scar+.11*med+.105*fine+.047*grit-.086*pore-.205*crease-.065*micro+.048*deposit+.022*pitDust;

   const shade=(coarse-.5)*41+(med-.5)*23+(fine-.5)*20+(grit-.5)*13-27*lip-29*wrinkle-14*fineWrinkle-14*scar-17*pore+9*broad-40*crease-15*micro+(cells.site-.5)*17+18*deposit+18*worn+8*pitDust;
   // Dry gray-brown hide, cool fractures and pale warm abrasion. Midtone
   // variation is intentionally mixed with large-scale per-creature pigment.
   const rgb=[118+shade+9*deposit+5*worn,112+shade*.94+4*deposit,100+shade*.85-5*deposit];
   const off=k*4;for(let a=0;a<3;a++)color[off+a]=clamp(Math.round(rgb[a]),39,216);color[off+3]=255;
   const rr=clamp(Math.round(228+15*fine+14*deposit+8*worn-18*lip-11*crease+8*age),192,255);rough[off]=rough[off+1]=rough[off+2]=rr;rough[off+3]=255;
 }
 for(let y=0;y<H;y++)for(let x=0;x<W;x++){
   const k=(y*W+x)*4,dx=(height[y*W+(x+1)%W]-height[y*W+(x+W-1)%W])*2.6,dy=(height[((y+1)%H)*W+x]-height[((y+H-1)%H)*W+x])*3.4;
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
     // Preserve original fractured wrinkles, desaturate the reddish asset.
     out[i]=Math.round(base[i]*.77+leather*.23);
     out[i+1]=Math.round(base[i+1]*.77+leather*.21);
     out[i+2]=Math.round(base[i+2]*.77+leather*.19);
   }else if(key==='normalMap'){
     const x=((base[i]-127.5)/127.5)*1.12+((src[i]-127.5)/127.5)*.67;
     const y=((base[i+1]-127.5)/127.5)*1.12+((src[i+1]-127.5)/127.5)*.67;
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
 const material=new THREE.MeshPhysicalMaterial({...textures,color:0xffffff,roughness:1,metalness:0,vertexColors:true,normalScale:new THREE.Vector2(1.23,1.19),specularIntensity:.42,clearcoat:0});materials.add(material);
 const mesh=new THREE.Mesh(geometry,material);mesh.frustumCulled=true;geometry.boundingSphere=new THREE.Sphere(new THREE.Vector3(),0);mesh.castShadow=true;mesh.receiveShadow=true;
 const group=new THREE.Group();group.add(mesh);group.name='Original layered-muscle sandworm';
 const cos=Array.from({length:stride},(_,j)=>Math.cos(j/sides*TAU)),sin=Array.from({length:stride},(_,j)=>Math.sin(j/sides*TAU));
 // Angular harmonics are static. Hoist weathering's two directional terms
 // out of the hot per-vertex loop using sin(a+b), so all live enemies remain
 // at the same topology and no extra trigonometric calls occur per vertex.
 const harmonics=new Map([2,3,4,7,8,9,11,13].map(h=>[h,Array.from({length:sides},(_,j)=>[Math.sin((j/sides*TAU)*h),Math.cos((j/sides*TAU)*h)])]));
 const [angular2,angular3,angular4,angular7,angular8,angular9,angular11,angular13]=[2,3,4,7,8,9,11,13].map(h=>harmonics.get(h));
 // sin(phi*k+shift) / cos(phi*k+shift): exact angle-addition, retaining
 // every sculpted fold and the same full-resolution ring topology.
 const shift=a=>[Math.sin(a),Math.cos(a)];
 const shiftedSin=(a,b)=>a[0]*b[1]+a[1]*b[0];
 const shiftedCos=(a,b)=>a[1]*b[1]-a[0]*b[0];
 const pow7=a=>{const a2=a*a,a4=a2*a2;return a4*a2*a;};
 const pow11=a=>{const a2=a*a,a4=a2*a2,a8=a4*a4;return a8*a2*a;};
 const cx=new Float32Array(max),cy=new Float32Array(max),cz=new Float32Array(max),ss=new Float32Array(max),depths=new Float32Array(max);
 let disposed=false, distant=false;
 function update(w,groundHeight,dt=0,headDistance=0){
  if(disposed)return;
  group.visible=w.alive!==false;if(!group.visible)return;
  const source=w.body?.length>1?w.body:[{x:w.x,z:w.z},{x:w.x-Math.cos(w.angle||0)*5,z:w.z-Math.sin(w.angle||0)*5}];
  const r=Math.max(.36,w.size||1),jump=Math.max(0,w.jumpHeight||0);
  const cumulative=new Float32Array(source.length);for(let i=1;i<source.length;i++)cumulative[i]=cumulative[i-1]+Math.hypot(source[i].x-source[i-1].x,source[i].z-source[i-1].z);
  const length=Math.max(.05,cumulative[cumulative.length-1]);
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
  let minX=Infinity,minY=Infinity,minZ=Infinity,maxX=-Infinity,maxY=-Infinity,maxZ=-Infinity;
  for(let i=0;i<count;i++){
    const a=Math.max(0,i-1),b=Math.min(count-1,i+1);
    let dx=cx[a]-cx[b],dz=cz[a]-cz[b],dy=cy[a]-cy[b],len=Math.hypot(dx,dz);
    if(len<.001){dx=Math.cos(w.angle||0);dz=Math.sin(w.angle||0);len=1;}
    dx/=len;dz/=len;const tilt=clamp(dy/len,-.70,.70),upScale=1/Math.sqrt(1+tilt*tilt);
    const t=i/(count-1),s=ss[i],tail=1-.92*t**5.6,breadth=w.ai?1.02:1+.75*clamp((s-.6)/1.65,0,1);
    // Unequal annuli, arching longitudinal seams and low-frequency muscular
    // bands. Limit actual displacement frequencies to the mesh Nyquist rate;
    // fine scars belong to the normal map, not noisy polygonal silhouettes.
    // Maintain exact contact crown at the saddle and front mount. More
    // variable spacing and thickness further back breaks identical annuli.
    const bloom=clamp((s-3.25)/2,0,1);
    const irregularPhase=bloom*(.37*Math.sin(s*.43)+.29*Math.sin(s*3.17));
    const phase=s*TAU/.64+.70*Math.sin(s*.88)+.36*Math.sin(s*2.19)+.15*Math.sin(s*4.7)+irregularPhase;
    const muscle=.022*Math.sin(s*.77)+.015*Math.sin(s*1.51);
    const pigment=.5+.5*Math.sin(s*.48+1.5*Math.sin(s*.19)+(w.ai?2.1:0));
    const ribAge=.5+.5*Math.sin(s*2.29+.73*Math.sin(s*.77));
    const weatherA=s*.85+pigment*2.4,weatherB=-s*.47;
    const sa=Math.sin(weatherA),ca=Math.cos(weatherA),sb=Math.sin(weatherB),cb=Math.cos(weatherB);
    // These shifts depend on arc length only, not the angular vertex. Hoist
    // every separable trig term from O(rings*sides) to O(rings).
    const sh3=shift(s*.88),sh7=shift(-s*.44),sh11=shift(s*1.8),sh3inner=shift(s*.93),
      sh9=shift(s*.91+.7*Math.sin(s*2.2)),sh4=shift(s*.63),sh8=shift(-s*1.3),
      sh3mantle=shift(s*.29),sh13=shift(s*2.1),sh2shade=shift(s*.71);
    const neck=clamp(s/.55,0,1),baseRadius=r*Math.max(.055,tail),ribScale=(.13+.06*ribAge);
    for(let j=0;j<=sides;j++){
      const j0=j===sides?0:j,cr=cos[j0],sr=sin[j0],a2=angular2[j0],a3=angular3[j0];
      const corr=phase+.27*shiftedSin(a3,sh3)+.13*shiftedSin(angular7[j0],sh7)+.055*shiftedSin(angular11[j0],sh11);
      // Broad raised shoulder, asymmetric lips, compressed double folds.
      // Lower amplitudes yield more believable flesh and consistent rider contact.
      const shoulder=foldProfile(corr);
      const groove=pow11(.5+.5*Math.cos(corr-.14));
      const innerFold=pow11(.5+.5*Math.cos(corr*2-1.15+.25*shiftedSin(a3,sh3inner)));
      const flute=pow7(.5+.5*shiftedSin(angular9[j0],sh9));
      const mantle=.022*shiftedCos(angular4[j0],sh4)+.011*shiftedSin(angular8[j0],sh8)+.013*shiftedSin(a3,sh3mantle);
      const irregular=mantle+muscle+.007*shiftedSin(angular13[j0],sh13);
      const flankWear=bloom*(1-cr*cr)*(.012*(ribAge-.5)*shoulder-.014*(pigment-.5)*groove);
      const ring=.932+.058*shoulder-.067*groove-.021*innerFold-.014*flute+irregular+flankWear;
      const radius=baseRadius*(1+(ring-1)*neck);
      const u=cr*radius*upScale,v=sr*radius*breadth,jj=(i*stride+j),o=jj*3;
      pos[o]=cx[i]-dz*v-dx*tilt*u;pos[o+1]=cy[i]+u;pos[o+2]=cz[i]+dx*v-dz*tilt*u;
      minX=Math.min(minX,pos[o]);minY=Math.min(minY,pos[o+1]);minZ=Math.min(minZ,pos[o+2]);maxX=Math.max(maxX,pos[o]);maxY=Math.max(maxY,pos[o+1]);maxZ=Math.max(maxZ,pos[o+2]);
      uv[jj*2]=corr/(TAU*3);uv[jj*2+1]=j/sides;
      const deposit=(.5+.5*(a3[0]*ca+a3[1]*sa))*(.5+.5*(a2[0]*cb+a2[1]*sb));
      const weather=deposit*(.30+.70*shoulder)*(.40+.60*Math.max(0,cr));
      const back=.92+.10*cr;
      const shade=back*(.92+.06*shoulder-ribScale*groove-.066*innerFold-.036*flute)+.034*shiftedSin(a2,sh2shade)+(pigment-.5)*.18+(ribAge-.5)*.10+.11*weather;
      // Broken mineral staining, sun-worn ochre shoulders and cooler folds.
      // Large-scale color follows the worm's intrinsic arc length (no texture
      // swimming as it moves), so the repeating atlas never repeats the age.
      col[o]=shade*(w.ai?.96:1.04)+.055*weather;col[o+1]=shade*(w.ai?.96:1.01)+.018*weather;col[o+2]=shade*(w.ai?.98:.98)-.028*weather;
    }
  }
  // Finite-difference normals of the actual displaced surface, including folded
  // creases, curvature, taper, breadth and rising/falling body slope.
  for(let i=0;i<count;i++)for(let j=0;j<=sides;j++){
    const j0=j%sides,ja=(j0+sides-1)%sides,jb=(j0+1)%sides;
    const a=(Math.max(0,i-1)*stride+j0)*3,b=(Math.min(count-1,i+1)*stride+j0)*3;
    const c=(i*stride+ja)*3,d=(i*stride+jb)*3,o=(i*stride+j)*3;
    const ax=pos[b]-pos[a],ay=pos[b+1]-pos[a+1],az=pos[b+2]-pos[a+2],bx=pos[d]-pos[c],by=pos[d+1]-pos[c+1],bz=pos[d+2]-pos[c+2];
    const x=ay*bz-az*by,y=az*bx-ax*bz,z=ax*by-ay*bx,inv=1/Math.max(.000001,Math.hypot(x,y,z));
    nor[o]=x*inv;nor[o+1]=y*inv;nor[o+2]=z*inv;
  }
  // Conservative sphere around the full active dynamic geometry, including
  // tail, terrain altitude, the broad shoulder and ballistic jump. Padding
  // covers Float32 rounding. Ignore unused preallocated vertices.
  geometry.boundingSphere.center.set((minX+maxX)*.5,(minY+maxY)*.5,(minZ+maxZ)*.5);
  geometry.boundingSphere.radius=Math.hypot(maxX-minX,maxY-minY,maxZ-minZ)*.5+Math.max(.025,r*.035);
  geometry.setDrawRange(0,(count-1)*sides*6);
  // Upload only the active indexed rings, not unused maximum-capacity vertices.
  for(const a of Object.values(geometry.attributes)){
    a.clearUpdateRanges();a.addUpdateRange(0,count*stride*a.itemSize);a.needsUpdate=true;
  }
 }
 function dispose(){if(disposed)return;disposed=true;group.remove(mesh);geometry.dispose();materials.delete(material);material.dispose();release();}
 return {group,update,dispose,mesh,metrics:()=>({assetMapsLoaded,assetMapsApplied,triangles:geometry.drawRange.count/3,resolution:[1024,512],sides,headDepth:depths[0]})};
}

