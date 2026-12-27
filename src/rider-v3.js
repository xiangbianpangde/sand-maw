// Original procedural desert traveler. No external character mesh, texture, or recording.
// Local coordinates: +X forward, Y up, +Z rider right. Soles at Y=0, hood at ~1.22.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {RoundedBoxGeometry} from 'three/addons/geometries/RoundedBoxGeometry.js';
const TAU=Math.PI*2, Y=new THREE.Vector3(0,1,0);
const V=(x,y,z)=>new THREE.Vector3(x,y,z);
const clamp=(x,a,b)=>Math.max(a,Math.min(b,x)),mix=(a,b,t)=>a+(b-a)*t;
// Sample the actual triangulated living worm skin rather than its centerline.
// Its mesh positions are emitted in world coordinates; the mesh and parent are
// identity transforms. The topmost hit is the downward contact with the shell.
// No raycaster allocations or stale bounds while the dynamic geometry animates.
export function wormSurfaceAt(geometry,x,z,near=null){
  const p=geometry?.attributes?.position?.array,idx=geometry?.index?.array;
  if(!p||!idx)return null;
  let top=-Infinity;
  const start=geometry.drawRange.start||0,end=Math.min(idx.length,start+geometry.drawRange.count);
  for(let j=0;j<(near?near.length:Math.floor((end-start)/3));j++){
    const i=near?near[j]:start+j*3;
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const ax=p[a],az=p[a+2],bx=p[b],bz=p[b+2],cx=p[c],cz=p[c+2];
    if(x<Math.min(ax,bx,cx)-1e-6||x>Math.max(ax,bx,cx)+1e-6||z<Math.min(az,bz,cz)-1e-6||z>Math.max(az,bz,cz)+1e-6)continue;
    const den=(bz-cz)*(ax-cx)+(cx-bx)*(az-cz);
    if(Math.abs(den)<1e-8)continue;
    const u=((bz-cz)*(x-cx)+(cx-bx)*(z-cz))/den,v=((cz-az)*(x-cx)+(ax-cx)*(z-cz))/den,w=1-u-v;
    if(u>=-1e-5&&v>=-1e-5&&w>=-1e-5)top=Math.max(top,u*p[a+1]+v*p[b+1]+w*p[c+1]);
  }
  return Number.isFinite(top)?top:null;
}

function seeded(seed){return ()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};}
function sampleProfile(a,t){const k=t*(a.length-1),i=Math.min(a.length-2,Math.floor(k)),f=k-i;return [mix(a[i][0],a[i+1][0],f),mix(a[i][1],a[i+1][1],f)];}
function texturePack(kind,N=512){
  const rand=seeded(kind==='cloth'?82741:38193),height=new Float32Array(N*N);
  const rgba=new Uint8Array(N*N*4),normal=new Uint8Array(N*N*4),rough=new Uint8Array(N*N*4);
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const u=x/N,v=y/N;
    const cross=Math.sin(u*TAU*83+.18*Math.sin(v*TAU*7))*Math.sin(v*TAU*91+.23*Math.sin(u*TAU*9));
    const patch=Math.sin(u*TAU*4+1.3*Math.cos(v*TAU*3))*Math.sin(v*TAU*5+1.7*Math.sin(u*TAU*2));
    const grain=rand()-.5,stipple=Math.sin(u*TAU*71+v*TAU*39)*Math.sin(v*TAU*63-u*TAU*52);
    const h=kind==='cloth'?.14*cross+.10*patch+.025*grain:.12*patch+.085*stipple+.045*grain;
    const i=y*N+x,k=i*4; height[i]=h;
    const shade=clamp(kind==='cloth'?.84+.08*patch+.055*cross+.034*grain:.83+.10*patch+.05*stipple+.04*grain,.56,1);
    rgba[k]=Math.round(shade*255);rgba[k+1]=Math.round(shade*254);rgba[k+2]=Math.round(shade*249);rgba[k+3]=255;
    const r=Math.round(clamp((kind==='cloth'?.9:.77)+.04*patch+.02*grain,.6,1)*255);
    rough[k]=rough[k+1]=rough[k+2]=r;rough[k+3]=255;
  }
  for(let y=0;y<N;y++)for(let x=0;x<N;x++){
    const ix=(y*N+x)*4,dx=(height[y*N+(x+1)%N]-height[y*N+(x+N-1)%N]),dy=(height[((y+1)%N)*N+x]-height[((y+N-1)%N)*N+x]);
    const inv=1/Math.sqrt(1+dx*dx+dy*dy);normal[ix]=Math.round((-dx*inv*.5+.5)*255);normal[ix+1]=Math.round((-dy*inv*.5+.5)*255);normal[ix+2]=Math.round((inv*.5+.5)*255);normal[ix+3]=255;
  }
  function tex(bytes,space){const t=new THREE.DataTexture(bytes,N,N,THREE.RGBAFormat);t.colorSpace=space;t.wrapS=t.wrapT=THREE.RepeatWrapping;t.magFilter=THREE.LinearFilter;t.minFilter=THREE.LinearMipmapLinearFilter;t.generateMipmaps=true;t.repeat.set(kind==='cloth'?2:1.35,kind==='cloth'?2.5:1.45);t.needsUpdate=true;return t;}
  return {map:tex(rgba,THREE.SRGBColorSpace),normalMap:tex(normal,THREE.NoColorSpace),roughnessMap:tex(rough,THREE.NoColorSpace)};
}
// Continuous loft along a curved anatomical silhouette. Profile radii are elliptical;
// actual folds are displaced geometry, not disconnected spherical/cylindrical limbs.
// Merge the smooth normal across a duplicated UV seam without changing its
// vertices, UVs, or triangle order. The source rim remains split for texturing.
function smoothRim(g,rows,sides,poles=false){
  const p=g.attributes.position,n=g.attributes.normal,stride=sides+1;
  if(p.count!==(rows+1)*stride)return g;
  const a=V(0,0,0),b=V(0,0,0);
  for(let i=0;i<=rows;i++){
    const first=i*stride,last=first+sides;
    a.fromBufferAttribute(p,first);b.fromBufferAttribute(p,last);
    if(a.distanceToSquared(b)>1e-10)continue;
    a.fromBufferAttribute(n,first).add(b.fromBufferAttribute(n,last)).normalize();
    n.setXYZ(first,a.x,a.y,a.z);n.setXYZ(last,a.x,a.y,a.z);
    if(poles&&(i===0||i===rows)){
      a.set(0,0,0);
      for(let j=0;j<stride;j++)a.add(b.fromBufferAttribute(n,first+j));
      a.normalize();for(let j=0;j<stride;j++)n.setXYZ(first+j,a.x,a.y,a.z);
    }
  }
  n.needsUpdate=true;return g;
}
function sweep(points,profile,{segments=48,sides=28,fold=.08,frequency=8,phase=0,taperEnds=false,tailored=false}={}){
  const curve=new THREE.CatmullRomCurve3(points.map(p=>V(...p)),false,'centripetal');
  const frames=curve.computeFrenetFrames(segments,false),pts=[],uv=[],index=[];
  for(let i=0;i<=segments;i++){
    const t=i/segments,c=curve.getPointAt(t),[rA,rB]=sampleProfile(profile,t),n=frames.normals[i],b=frames.binormals[i];
    const wrinkleEnvelope=.40+.60*Math.sin(Math.PI*t);
    for(let j=0;j<=sides;j++){
      const a=j/sides*TAU;
      // A bent sleeve/trouser leg gathers near the joint: diagonal tension
      // folds vary around the circumference instead of regular inflated rings.
      const bend=tailored?.62+.40*Math.exp(-Math.pow((t-.54)/.17,2)):1;
      const wrinkle=Math.sin(t*TAU*frequency+.66*Math.sin(a*3+t*5)+phase+(tailored?.67*Math.sin(a+t*7):0))*fold*wrinkleEnvelope*bend;
      const fold2=Math.sin(t*TAU*(frequency*1.83)+Math.sin(a*6+phase))*fold*(tailored?.27:.44);
      const longitudinal=tailored?.025*Math.cos(a*4+Math.sin(t*8+phase)*.8)+.010*Math.sin(a*9+t*15):.022*Math.cos(a*5+Math.sin(t*8+phase)*.75)+.012*Math.sin(a*11+t*19);
      const cap=taperEnds?Math.max(.03,Math.min(1,t*16,(1-t)*16)):1;
      const s=(1+wrinkle+fold2+longitudinal)*cap;
      const p=c.clone().addScaledVector(n,Math.cos(a)*rA*s).addScaledVector(b,Math.sin(a)*rB*s);
      pts.push(p.x,p.y,p.z);uv.push(j/sides,t);
    }
  }
  for(let i=0;i<segments;i++)for(let j=0;j<sides;j++){const a=i*(sides+1)+j,b=a+1,c=a+sides+1,d=c+1;index.push(a,b,c,b,d,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();return tailored?smoothRim(g,segments,sides):g;
}
function torsoLoft(fine=false){
  const sections=[
    [.43,-.022,.115,.164],[.46,-.021,.138,.18],[.51,-.015,.145,.186],[.57,-.004,.151,.178],
    [.61,.006,.163,.192],[.67,.017,.170,.207],[.73,.029,.176,.226],[.79,.040,.179,.237],
    [.84,.052,.166,.247],[.89,.074,.144,.214],[.935,.084,.094,.105]];
  const pts=[],uv=[],idx=[],R=60,S=52;
  for(let i=0;i<=R;i++){
    const t=i/R,k=t*(sections.length-1),j=Math.min(sections.length-2,Math.floor(k)),f=k-j;
    const [y,cx,rx,rz]=sections[j].map((q,z)=>mix(q,sections[j+1][z],f));
    for(let a=0;a<=S;a++){
      const q=a/S*TAU,back=Math.max(0,-Math.cos(q));
      // Trapezius/shoulder blades and gathered fabric at waist, stitched back seam.
      const blades=back*.033*Math.exp(-Math.pow((y-.77)/.11,2))*Math.pow(Math.abs(Math.sin(q)),1.25);
      const folds=(Math.sin(t*TAU*6.4+Math.sin(q*3)*1.3)*.009+Math.sin(t*TAU*12+q*4)*.004)*(.4+.6*Math.sin(Math.PI*t));
      const spine=back*.009*Math.exp(-Math.pow(Math.sin(q)/.19,2));
      // Low-frequency drape is concentrated at the cinched waist and shoulders;
      // keep shoulder and pelvic endpoints anatomical and within the old shell.
      const gather=fine?.014*Math.exp(-Math.pow((y-.55)/.10,2))*(Math.sin(q*5+y*13)+.35*Math.sin(q*8-y*9)):0;
      // Long diagonal tension creases draw into the cinched waist. Broader,
      // non-periodic folds on the rear panel read at the gameplay distance.
      const backAcross=Math.sin(q),vertical=(y-.57)/.32;
      const rearFold=fine?back*Math.exp(-Math.pow((y-.735)/.15,2))*(
        .016*Math.exp(-Math.pow((backAcross-.45+.34*vertical)/.19,2))
        -.014*Math.exp(-Math.pow((backAcross-.20+.34*vertical)/.16,2))
        +.012*Math.exp(-Math.pow((backAcross+.50-.26*vertical)/.22,2))
      ):0;
      const tension=fine?.006*back*Math.sin(q*3+y*10)*Math.exp(-Math.pow((y-.73)/.16,2)):0;
      const x=cx+Math.cos(q)*(rx+folds+blades-spine+gather+tension+rearFold),z=Math.sin(q)*(rz+folds*.66+gather*.52);
      pts.push(x,y,z);uv.push(a/S,t);
    }
  }
  for(let i=0;i<R;i++)for(let a=0;a<S;a++){let b=i*(S+1)+a;idx.push(b,b+S+1,b+1,b+1,b+S+1,b+S+2);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return fine?smoothRim(g,R,S):g;
}
// Original open cloth hood. A shallow tailored crown and broadened nape
// are defined by measured human-scale cross sections, not a round shell.
// The profile is kept separate from the neck scarf surface below.
const HOOD_SECTIONS=[
  // y, centre X, radius X, radius Z, lateral centre
  [1.214,.058,0,0,-.026],
  [1.202,.069,.069,.090,-.023],
  [1.170,.085,.122,.132,-.016],
  [1.125,.102,.140,.145,-.008],
  [1.071,.106,.145,.151,.000],
  [1.012,.099,.148,.153,.005],
  [.960,.079,.148,.157,.007],
  [.916,.052,.143,.165,.008],
  [.889,.043,.145,.172,.009]
];
function angleRidge(a,centre,width){
  const d=Math.atan2(Math.sin(a-centre),Math.cos(a-centre));return Math.exp(-Math.pow(d/width,2));
}
function tailoredHoodPoint(t,a){
  const k=t*(HOOD_SECTIONS.length-1),i=Math.min(HOOD_SECTIONS.length-2,Math.floor(k)),f=k-i;
  const [y,cx,rx,rz,cz]=HOOD_SECTIONS[i].map((v,j)=>mix(v,HOOD_SECTIONS[i+1][j],f));
  const ca=Math.cos(a),sa=Math.sin(a),back=Math.max(0,-ca);
  // A softly squared cross section gives the hood a fabric crest rather
  // than an inflated egg. Broad unequal folds continue from crown to nape.
  const sx=Math.sign(ca)*Math.pow(Math.abs(ca),.76),sz=Math.sign(sa)*Math.pow(Math.abs(sa),.78);
  const envelope=Math.sin(Math.PI*t)*(.68+.32*t),lower=t*t;
  const folds=envelope*(
    .022*angleRidge(a,2.62+.48*t,.22)-.011*angleRidge(a,2.93+.48*t,.17)
    +.016*angleRidge(a,3.91-.32*t,.24)-.008*angleRidge(a,4.20-.32*t,.18)
    +.006*Math.sin(a*3+.6+3*t)*(.4+.6*back)
  );
  return V(cx+sx*(rx+folds)-.009*back*lower,
    y-.011*back*envelope+.006*Math.sin(a+.6)*envelope,
    cz+sz*(rz+folds));
}
function hoodOpening(t){return .20+.70*Math.pow(Math.sin(Math.PI*t),.82);}
function tailoredHood(){
  // 31 x 48 x 2 = 2976 triangles, the previous 48x32 sphere's budget.
  // The front is a genuine open edge, surrounding the wrapped face below.
  const rows=31,sides=48,pts=[],uv=[],idx=[];
  for(let i=0;i<=rows;i++){
    const t=i/rows,opening=hoodOpening(t);
    for(let j=0;j<=sides;j++){const u=j/sides,p=tailoredHoodPoint(t,opening+u*(TAU-2*opening));pts.push(p.x,p.y,p.z);uv.push(u,t);}
  }
  for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){let a=i*(sides+1)+j,b=a+1,c=a+sides+1;idx.push(a,b,c,b,c+1,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  // Crown is a single stitched point; average the duplicated UV top vertices.
  const n=g.attributes.normal,v=V(0,0,0),d=V(0,0,0);
  for(let j=0;j<=sides;j++)v.add(d.fromBufferAttribute(n,j));
  v.normalize();for(let j=0;j<=sides;j++)n.setXYZ(j,v.x,v.y,v.z);
  n.needsUpdate=true;return g;
}
// Broad, irregular wrap follows a bias seam across the rear hood, ending
// inside the neck scarf. This is actual draped surface with a raised edge.
function hoodOverlapPoint(t,u){
  const q=.13+.87*t,centre=2.80+.76*t,width=.17+.19*Math.sin(Math.PI*t*.7);
  const a=centre+(u-.5)*width,p=tailoredHoodPoint(q,a);
  const relief=.005+.009*Math.sin(Math.PI*u)*Math.sin(Math.PI*t*.8)+.003*Math.exp(-Math.pow((u-.14)/.14,2));
  p.x+=Math.cos(a)*relief;p.z+=Math.sin(a)*relief;
  return p;
}
function scarfCowl(){
  // One contiguous gathered collar/shoulder cloak replaces the 4 torus
  // rings. Same 3840 triangles and fewer resident vertices (2015 vs 2132).
  const rows=30,sides=64,pts=[],uv=[],idx=[];
  for(let i=0;i<=rows;i++){
    const t=i/rows;
    for(let j=0;j<=sides;j++){
      const u=j/sides,a=u*TAU,ca=Math.cos(a),sa=Math.sin(a),back=Math.max(0,-ca),edge=Math.abs(sa);
      const centre=.083-.045*t,rx=.138+.082*t,rz=.149+.103*t;
      const envelope=.30+.70*Math.sin(Math.PI*t*.93);
      const fold=envelope*(
        .018*angleRidge(a,2.42+.91*t,.21)-.012*angleRidge(a,2.77+.91*t,.16)
        +.014*angleRidge(a,4.22-.58*t,.23)-.009*angleRidge(a,4.56-.58*t,.18)
        +.006*Math.sin(a*4+t*6)
      );
      const y=.967-.119*t-.052*t*back-.025*t*edge+.015*t*Math.sin(a+.7)
        +.007*envelope*Math.sin(a*3+t*5);
      pts.push(centre+ca*(rx+fold),y,sa*(rz+fold*.75)+.006*t*Math.sin(a+1.3));uv.push(u,t);
    }
  }
  for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){const a=i*(sides+1)+j,b=a+1,c=a+sides+1;idx.push(a,b,c,b,c+1,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return smoothRim(g,rows,sides);
}
function hoodGeo(fine=false){
  if(fine)return tailoredHood();
  const g=new THREE.SphereGeometry(1,48,32),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(z,x),rear=Math.max(0,-x);
    const pleat=(.0038*Math.sin(a*5+y*10+.55*Math.cos(a*2))+.0018*Math.cos(a*11-y*18)+.0028*Math.sin(a*2+y*5))*rear;
    const drape=(1-y*y)*rear;p.setXYZ(i,.105+x*(.131+pleat)-.007*drape*Math.sin(z*3.1),1.057+y*(.157+pleat),z*(.139+pleat)+.006*drape);
  }
  p.needsUpdate=true;g.computeVertexNormals();return g;
}
function wrappedFace(){
  const g=new THREE.SphereGeometry(1,32,24),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),front=Math.max(0,x);
    // Subtle fabric-covered brow/nose mass and diagonal lower wrap folds;
    // no exposed eyes/skin or face geometry copied from another asset.
    const bridge=.014*front*Math.exp(-Math.pow((y-.05)/.47,2)-Math.pow(z/.34,2));
    const folds=.0045*front*Math.sin(y*8+z*4)*Math.exp(-Math.pow((y+.40)/.65,2));
    p.setXYZ(i,.175+x*.064+bridge+folds,1.045+y*.103,z*.105*(1-.06*Math.max(0,-y)));
  }
  p.needsUpdate=true;g.computeVertexNormals();return smoothRim(g,24,32,true);
}
function panel(side,back=true){
  const P=[],UV=[],I=[],rows=28,cols=24;
  for(let r=0;r<=rows;r++)for(let j=0;j<=cols;j++){
    const t=r/rows,u=j/cols,spread=.205+.145*t-.035*Math.sin(t*Math.PI),z=side*(.015+u*spread+.020*t*t*Math.sin(u*5+side));
    const fold=(.008+.038*t)*Math.sin(u*TAU*2.1+t*4.0+side*.9)+(.005+.015*t)*Math.sin(u*TAU*4.2-t*5.5+side);
    const wind=back?(.012+.020*t)*Math.sin(t*6+u*3+side*.9):0;
    const x=-.097-.09*t-.20*t*t+fold*(.42+.58*t)+wind+.077*t*t*Math.cos(u*2.4+side)-.018*Math.sin(t*6.8+u*3.2);
    const y=.882-(side<0?.62:.53)*t+(Math.sin(u*8+side*.8)*.045+.020*Math.sin(u*16+side))*t*t*t-.035*t*Math.sin(u*Math.PI);
    P.push(x,y,z);UV.push(u,t);
  }
  for(let y=0;y<rows;y++)for(let j=0;j<cols;j++){const a=y*(cols+1)+j;I.push(a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(UV,2));g.setIndex(I);g.computeVertexNormals();return g;
}

export function createRiderV3({indexedGeometry=true,motionRefined=true,fineModel=true}={}){
  const group=new THREE.Group();group.name='Original desert rider v3';
  const texturesA=texturePack('cloth'),texturesB=texturePack('leather',384);
  const cloth=new THREE.MeshStandardMaterial({name:'Weathered woven cloth',color:0xffffff,vertexColors:true,...texturesA,normalScale:new THREE.Vector2(.72,.72),roughness:.94,metalness:0,side:THREE.DoubleSide,emissive:0x817261,emissiveIntensity:.070});
  const leather=new THREE.MeshStandardMaterial({name:'Dusty worn leather',color:0xffffff,vertexColors:true,...texturesB,normalScale:new THREE.Vector2(.47,.47),roughness:.83,metalness:0,side:THREE.DoubleSide,emissive:0x675844,emissiveIntensity:.035});
  const metal=new THREE.MeshStandardMaterial({name:'Brushed dull tool iron',color:0xffffff,vertexColors:true,roughness:.59,metalness:.77});
  const dark=new THREE.MeshStandardMaterial({color:0xffffff,vertexColors:true,roughness:.86,metalness:0});
  const materials={cloth,leather,metal,dark}, geometries=[],builders=new Map();
  // Poly Haven CC0 1.0 rough_linen (1024x1026) and brown_leather (1024²).
  // Verified source URLs, official hashes and license in src/assets/pbr/SOURCES.json.
  // Static URL imports let Vite bundle the local files, not a network dependency.
  let disposed=false,assetMapsLoaded=0;
  const officialTextures=[];
  if(typeof document!=='undefined'){
    const loader=new THREE.TextureLoader();
    function official(url,space,repeat,mat,key){
      const t=loader.load(url.href,(loaded)=>{
        if(disposed){loaded.dispose();return;}
        loaded.colorSpace=space;loaded.wrapS=loaded.wrapT=THREE.RepeatWrapping;loaded.repeat.set(...repeat);
        loaded.anisotropy=8;loaded.needsUpdate=true;mat[key]=loaded;mat.needsUpdate=true;assetMapsLoaded++;
      },undefined,()=>{});officialTextures.push(t);
    }
    // De-saturate the original blue linen in shader; our original gray-brown garment
    // vertex colors remain the albedo dye, while the photograph supplies woven detail.
    cloth.onBeforeCompile=(shader)=>{
      shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`#ifdef USE_MAP
        vec4 sampledDiffuseColor=texture2D(map,vMapUv);
        float linen=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
        sampledDiffuseColor.rgb=vec3(clamp(.26+linen*1.15,.36,.98));
        diffuseColor*=sampledDiffuseColor;
      #endif`);
    };cloth.customProgramCacheKey=()=> 'rider-v7-cc0-dusty-linen-v2';
    official(new URL('./assets/pbr/cloth-diffuse.jpg',import.meta.url),THREE.SRGBColorSpace,[1.7,2.1],cloth,'map');
    official(new URL('./assets/pbr/cloth-normal.jpg',import.meta.url),THREE.NoColorSpace,[1.7,2.1],cloth,'normalMap');
    official(new URL('./assets/pbr/cloth-rough.jpg',import.meta.url),THREE.NoColorSpace,[1.7,2.1],cloth,'roughnessMap');
    official(new URL('./assets/pbr/worm-normal.png',import.meta.url),THREE.NoColorSpace,[1.6,1.7],leather,'normalMap');
    official(new URL('./assets/pbr/worm-rough.jpg',import.meta.url),THREE.NoColorSpace,[1.6,1.7],leather,'roughnessMap');
  }
  function newPart(name,position=[0,0,0],parent=group){
    const g=new THREE.Group();g.name=name;g.position.set(...position);parent.add(g);builders.set(g,new Map());return g;
  }
  const fixed=newPart('body & boots'),upper=newPart('coat tails',[0,motionRefined?.882:.57,0]),arms=[],legs=[],tails=[];
  // A pelvic hinge moves the upper body, independently of the anchored boots.
  // The translation pair is initially identity, preserving the artist's model.
  let torsoPivot=null,torsoFrame=null;
  if(motionRefined){
    torsoPivot=newPart('Pelvic balance hinge',[-.025,.517,0],fixed);
    torsoFrame=newPart('Balanced upper body',[.025,-.517,0],torsoPivot);
  }
  function collect(target,g,material,color,position=[0,0,0],scale=[1,1,1],quaternion=null,worldY=0){
    // Keep the original indexed topology for already-normalized geometry.
    // Expanding each triangle here disabled the GPU post-transform cache in
    // both the visible rider pass and the shadow pass. Preserve triangle
    // order, seams and all vertex attributes; only nonindexed primitives
    // need an identity index for mergeGeometries.
    if(g.index&&(!indexedGeometry||!g.attributes.normal)){const ng=g.toNonIndexed();g.dispose();g=ng;}
    if(!g.attributes.normal)g.computeVertexNormals();
    if(indexedGeometry&&!g.index){
      const count=g.attributes.position.count;
      const index=new (count<=65536?Uint16Array:Uint32Array)(count);
      for(let i=0;i<count;i++)index[i]=i;
      g.setIndex(new THREE.BufferAttribute(index,1));
    }
    if(!g.attributes.uv){const uv=new Float32Array(g.attributes.position.count*2);for(let i=0;i<g.attributes.position.count;i++){uv[i*2]=g.attributes.position.getZ(i)*3;uv[i*2+1]=g.attributes.position.getY(i)*3;}g.setAttribute('uv',new THREE.BufferAttribute(uv,2));}
    g.applyMatrix4(new THREE.Matrix4().compose(V(...position),quaternion||new THREE.Quaternion(),V(...scale)));
    const p=g.attributes.position,c=new THREE.Color(color),cs=new Float32Array(p.count*3);
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),y=p.getY(i)+worldY,z=p.getZ(i);
      let wear=fineModel?.94+.054*Math.sin(x*25+y*17+z*11)+.026*Math.cos(y*39-z*21)+.022*Math.sin(x*59+z*47):.92+.06*Math.sin(x*38+y*47+z*19)+.035*Math.cos(y*63-z*27);
      // Soft darker selvedge on the actual UV-map cloth tails, not an
      // added draw call. Muted dye / leather contrast is preserved under dust.
      if(fineModel&&target.name.startsWith('Free coat tail')){
        const u=g.attributes.uv.getX(i),t=g.attributes.uv.getY(i);
        const hem=clamp((t-.955)/.045,0,1),border=clamp((.055-Math.min(u,1-u))/.055,0,1);
        wear*=1-.20*Math.max(hem,border);
      }
      const dust=clamp((.34-y)*1.7,0,.38)*(material==='metal'?0:fineModel?material==='leather'?.42:.52:.7);
      if(fineModel&&material==='dark'&&y>.92){
        // A narrow shaded eye opening and broad overlapping cloth bands,
        // rather than an undifferentiated black oval. All surface is covered.
        const eye=Math.exp(-Math.pow((y-(1.073+.055*z))/.009,2));
        const fabric=.88+.12*Math.sin((y-.94)*66+z*16);
        wear*=fabric*(1-.63*eye);
      }
      const darken=material==='dark'?.9:1;
      cs[i*3]=mix(c.r*wear*darken,fineModel?.30:.44,dust);cs[i*3+1]=mix(c.g*wear*darken,fineModel?.235:.33,dust);cs[i*3+2]=mix(c.b*wear*darken,fineModel?.181:.22,dust);
    }g.setAttribute('color',new THREE.BufferAttribute(cs,3));
    const by=builders.get(target);if(!by.has(material))by.set(material,[]);by.get(material).push(g);
  }
  const sphere=(target,p,size,mat,col)=>collect(target,new THREE.SphereGeometry(1,32,24),mat,col,p,size);
  const tube=(target,pts,r,mat,col,seg=48,rad=12)=>collect(target,new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>V(...p)),false,'centripetal'),seg,r,rad,false),mat,col);
  const rounded=(target,p,size,rad,mat,col,rot=null)=>collect(target,new RoundedBoxGeometry(...size,5,rad),mat,col,p,[1,1,1],rot);
  const ring=(target,p,R,r,mat,col,scale=[1,1,1])=>{const g=new THREE.TorusGeometry(R,r,12,40);g.rotateX(Math.PI/2);collect(target,g,mat,col,p,scale);};
  const rod=(target,a,b,r,mat,col)=>{
    const av=V(...a),bv=V(...b),dv=bv.clone().sub(av),g=new THREE.CylinderGeometry(r,r,dv.length(),16,3,false);
    collect(target,g,mat,col,av.clone().add(bv).multiplyScalar(.5).toArray(),[1,1,1],new THREE.Quaternion().setFromUnitVectors(Y,dv.normalize()));
  };
  function softStrap(target,points,width,color){
    const curve=new THREE.CatmullRomCurve3(points.map(p=>V(...p)),false,'centripetal');
    const positions=[],uv=[],indices=[],left=[],right=[],steps=44,across=6;
    for(let i=0;i<=steps;i++){
      const t=i/steps,p=curve.getPointAt(t),dir=curve.getTangentAt(t);
      // The broad ribbon lies in the back tangent plane, its edges round into fabric.
      let zdir=V(0,dir.z,-dir.y).normalize();if(zdir.lengthSq()<.001)zdir=V(0,0,1);
      for(let j=0;j<=across;j++){
        const u=j/across,offset=(u-.5)*width*(.96+.06*Math.sin(t*8));
        const v=p.clone().addScaledVector(zdir,offset);v.x-=.005*Math.sin(Math.PI*u)*(.7+.3*Math.sin(t*Math.PI));
        positions.push(v.x,v.y,v.z);uv.push(u,t*4);
        if(j===0)left.push(v.toArray());if(j===across)right.push(v.toArray());
      }
    }
    for(let i=0;i<steps;i++)for(let j=0;j<across;j++){const a=i*(across+1)+j,b=a+1,c=a+across+1;indices.push(a,c,b,b,c,c+1);}
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(positions,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
    collect(target,g,'leather',color);
    // Fine worn seam thread (not raised pipe/hardware) on both strap borders.
    tube(target,left,.0018,'cloth',0x807260,40,5);tube(target,right,.0018,'cloth',0x746858,40,5);
  }
  // Broad shoulders, defined shoulder blades, waist gathering and natural garment volume.
  collect(fixed,torsoLoft(fineModel),'cloth',fineModel?0x817d71:0x968c79);
  sphere(fixed,[-.01,.49,0],[.143,.125,.182],'cloth',fineModel?0x615e55:0x645d50);
  collect(fixed,hoodGeo(fineModel),'cloth',fineModel?0x928b7d:0x9c917e);
  // A second loosely wrapped cloth flap around the rear hood, thin and asymmetric.
  const hp=[],hu=[],hi=[],hn=36,hm=13;
  for(let i=0;i<=hn;i++)for(let j=0;j<=hm;j++){
    const a=.65+i/hn*(TAU-1.3),t=j/hm,rr=.130+.006*Math.sin(a*3+t*4)+.006*Math.sin(t*TAU+.6*a);
    if(fineModel){
      const v=hoodOverlapPoint(i/hn,t);hp.push(v.x,v.y,v.z);
    }else hp.push(.104+Math.cos(a)*rr,1.078-t*.155+.009*Math.sin(a*3+t*5),Math.sin(a)*rr);
    hu.push(i/hn,t);
  }
  for(let i=0;i<hn;i++)for(let j=0;j<hm;j++){const a=i*(hm+1)+j,b=a+1,c=a+hm+1,d=c+1;if(fineModel)hi.push(a,b,c,b,d,c);else hi.push(a,c,b,b,c,d);}
  const wrapG=new THREE.BufferGeometry();wrapG.setAttribute('position',new THREE.Float32BufferAttribute(hp,3));wrapG.setAttribute('uv',new THREE.Float32BufferAttribute(hu,2));wrapG.setIndex(hi);wrapG.computeVertexNormals();collect(fixed,wrapG,'cloth',fineModel?0x777165:0x8e8270);
  if(fineModel)collect(fixed,wrappedFace(),'dark',0x665f52);
  else sphere(fixed,[.175,1.045,0],[.064,.103,.105],'dark',0x3c3a33); // shaded face, only front visible
  if(fineModel){
    collect(fixed,scarfCowl(),'cloth',0x837c70);
    const seam=Array.from({length:9},(_,i)=>{
      const t=i/8,v=hoodOverlapPoint(t,.12);return v.toArray();
    });
    tube(fixed,seam,.0035,'cloth',0x837e72);
  }else{
    for(let i=0;i<4;i++)ring(fixed,[.044,.932-i*.023,0],.108+i*.012,.016,'cloth',i%2?0x807666:0x615b50,[.82,1,1.05]);
    tube(fixed,[[.043,1.206,0],[-.024,1.174,0],[-.035,1.097,0],[-.029,1.012,0],[.006,.936,0]],.006,'cloth',0x4e493f);
  }
  // Back panel seams: narrow piping and shoulder stitching, not a geometric armor block.
  for(const side of [-1,1]){
    tube(fixed,[[-.055,.86,side*.191],[-.121,.795,side*.15],[-.151,.716,side*.11],[-.147,.636,side*.10],[-.132,.565,side*.12]],.007,'cloth',0x4e4b40);
    softStrap(fixed,[[-.095,.869,side*.157],[-.143,.792,side*.159],[-.151,.724,side*.131],[-.151,.647,side*.095],[-.132,.555,side*.123]],.034,fineModel?0x4d4940:0x51483b);
    // Strap disappears beneath gathered shoulder fabric rather than ending in a rigid plate.
    collect(fixed,sweep([[.022,.873,side*.140],[-.041,.856,side*.186],[-.094,.821,side*.18]],[[.054,.053],[.058,.047],[.028,.038]],{segments:24,sides:20,fold:.07,frequency:3.7,taperEnds:true,tailored:fineModel}),'cloth',fineModel?0x756f62:0x746b5b);
  }
  ring(fixed,[-.02,.533,0],.175,.022,'leather',0x493f32,[.79,1,1.12]);
  rounded(fixed,[-.174,.537,0],[.043,.064,.088],.009,'metal',0x807362);
  // Worn satchels and small stitched closures, independently shaded.
  for(const side of [-1,1]){
    rounded(fixed,[-.11,.508,side*.19],[.13,.115,.092],.024,'leather',0x5b5040);
    rounded(fixed,[-.171,.556,side*.19],[.028,.048,.094],.01,'cloth',0x6d614e);
    tube(fixed,[[-.195,.549,side*.243],[-.209,.517,side*.244],[-.198,.476,side*.239]],.004,'cloth',0x8e8068);
    // Natural bent leg profile from hip through knee and calf to ankle, continuously lofted.
    const leg=newPart('Anchored leg '+side,[0,0,0],fixed);
    const hip=V(-.025,.517,side*.133),sole=V(-.12,.002,side*.407);
    const boot=newPart('Boot articulation '+side,[0,0,0],leg);
    legs.push({leg,boot,side,hip,sole,rest:sole.clone().sub(hip)});
    const kneeX=motionRefined?.220:.189,kneeY=motionRefined?.276:.252;
    const legPts=[[-.025,.517,side*.133],[.061,.415,side*.237],[kneeX,kneeY,side*.351],[.067,.159,side*.379],[-.199,.084,side*.407]];
    collect(leg,sweep(legPts,fineModel?[[.085,.083],[.091,.086],[.077,.071],[.065,.065],[.052,.055]]:[[.091,.089],[.099,.092],[.083,.078],[.071,.074],[.052,.055]],{segments:58,sides:30,fold:fineModel?.074:.095,frequency:fineModel?4.8:7.3,phase:side*.9,tailored:fineModel}),'cloth',fineModel?0x716e63:0x847b6b);
    sphere(leg,[kneeX+.006,kneeY,side*.354],fineModel?[.063,.047,.065]:[.069,.059,.071],'leather',0x5e574a);
    tube(leg,[[kneeX-.006,kneeY+.024,side*.30],[kneeX+.029,kneeY,side*.355],[kneeX-.011,kneeY-.034,side*.405]],.006,'cloth',0x8b806b);
    // Rear boots: rounded heel, shaped toe, raised sole, wrapped ankle and seams.
    const bootPath=[[-.286,.074,side*.406],[-.194,.073,side*.406],[-.069,.049,side*.41],[.035,.045,side*.413]];
    collect(boot,sweep(bootPath,[[.043,.052],[.064,.068],[.046,.070],[.019,.042]],{segments:35,sides:28,fold:.015,frequency:4,taperEnds:true,tailored:fineModel}),'leather',fineModel?0x48463e:0x51483a);
    // Shaped dark outsole follows the actual heel/toe contour, not a floating platform.
    const outsoleShape=new THREE.Shape();
    outsoleShape.moveTo(-.248,-.029);outsoleShape.quadraticCurveTo(-.278,0,-.248,.032);
    outsoleShape.bezierCurveTo(-.197,.055,-.098,.061,-.032,.053);outsoleShape.quadraticCurveTo(.042,.046,.041,0);
    outsoleShape.quadraticCurveTo(.040,-.046,-.032,-.053);outsoleShape.bezierCurveTo(-.098,-.057,-.197,-.052,-.248,-.029);
    const soleG=new THREE.ExtrudeGeometry(outsoleShape,{depth:.012,bevelEnabled:true,bevelThickness:.003,bevelSize:.004,bevelSegments:2,curveSegments:20});
    soleG.rotateX(-Math.PI/2);collect(boot,soleG,'dark',0x373329,[0,.002,side*.407]);
    for(let j=0;j<3;j++){
      const x=-.176+j*.053;rod(boot,[x,.084,side*.369],[x+.019,.083,side*.448],.004,'cloth',0x978770);
    }
    ring(boot,[-.215,.092,side*.407],.053,fineModel?.009:.012,'leather',0x5f5343,[1.12,1,1]);
    // A coat tail is a continuous cloth surface, hanging over the hip without floating.
    const g=panel(side);g.translate(0,-(motionRefined?.882:.57),0);const flap=newPart('Free coat tail '+side,[0,0,0],upper);tails.push({flap,side});collect(flap,g,'cloth',fineModel?(side<0?0x858176:0x78746a):(side<0?0x968a76:0x887c6a));
    tube(fixed,[[-.14,.575,side*.18],[-.23,.48,side*.225],[-.30,.415,side*.237]],.005,'cloth',0x514b40);
  }
  for(const side of [-1,1]){
    const shoulder=[.035,.843,side*.193],arm=newPart('Articulated hook arm '+side,shoulder);const armData={arm,side,tool:null,contact:null};arms.push(armData);
    const local=p=>[p[0]-shoulder[0],p[1]-shoulder[1],p[2]-shoulder[2]];
    const elbowZ=motionRefined?.39:.47;
    // Pull the elbow closer to the ribs; the wrist/grip are unchanged in the
    // rest pose, retaining the same reach to the worm.
    const armPts=[[.035,.843,side*.193],[.066,.797,side*(motionRefined?.275:.305)],[.155,.684,side*elbowZ],[.297,.742,side*(motionRefined?.53:.565)],[.462,.799,side*.647]].map(local);
    armData.elbow=V(...local([.153,.686,side*elbowZ]));
    collect(arm,sweep(armPts,fineModel?[[.064,.061],[.059,.056],[.053,.048],[.046,.042],[.033,.036]]:[[.071,.068],[.064,.062],[.057,.055],[.051,.047],[.033,.036]],{segments:56,sides:28,fold:fineModel?.074:.10,frequency:fineModel?4.7:7.2,phase:side,tailored:fineModel}), 'cloth',fineModel?0x80796e:0x908675);
    const elbow=local([.153,.686,side*elbowZ]);sphere(arm,elbow,fineModel?[.051,.035,.049]:[.059,.047,.053],'leather',0x5e5648);
    const wrist=local([.455,.798,side*.643]);sphere(arm,wrist,[.049,.038,.039],'leather',0x524a3d);
    const hand=local([.493,.811,side*.661]);sphere(arm,hand,fineModel?[.056,.036,.039]:[.059,.042,.041],'leather',0x493f34);
    // Five curved glove digits wrap around the tool grip. A short thumb crosses it.
    for(let digit=0;digit<4;digit++){
      const dz=side*(.017+digit*.014);
      const pts=[[.486,.827,side*.648+dz],[.523,.830,side*.649+dz],[.539,.804,side*.652+dz],[.517,.785,side*.651+dz]].map(local);
      tube(arm,pts,fineModel?.009:.010,'leather',0x4d4439,18,10);
    }
    tube(arm,[[.47,.829,side*.645],[.490,.850,side*.655],[.51,.826,side*.677]].map(local),fineModel?.012:.014,'leather',0x514637,18,12);
    // The shaft is articulated at its real grip, not at a floating hook tip.
    // The mesh is built in tool coordinates: +Y points toward its seated end.
    // Hand and grip share a fixed local origin; axial reach is adjusted slightly
    // by the slide handle without moving the two grip cross sections.
    const grip=local([.493,.811,side*.661]);
    const tool=newPart('Skin anchored riding hook '+side,grip,arm);
    armData.tool=tool;
    const restDir=V(.42,-.86,side*.42).normalize();
    armData.restDir=restDir.clone();
    tool.quaternion.setFromUnitVectors(Y,restDir);
    rod(tool,[0,-.05,0],[0,.78,0],.018,'metal',0x756d60);
    const gripMat=newPart('Fixed padded grip '+side,[0,0,0],tool);
    armData.gripMat=gripMat;
    rod(gripMat,[0,-.10,0],[0,.14,0],.028,'leather',0x574b3d);
    // The blunt end curves inward to a rounded anchor, remaining visibly
    // hooked on the moving skin instead of hanging in air.
    tube(tool,[[0,.78,0],[.051,.84,0],[.067,.94,0],[.041,1.012,0],[0,1,0]],.019,'metal',0x817768,36,16);
    sphere(tool,[0,1,0],[.016,.017,.016],'metal',0x978571);

  }
  // Merge each articulated body region by material; expensive mesh detail remains only
  // in the film tier, but material batching avoids hundreds of component draw calls.
  for(const [part,by] of builders){
    for(const [mat,items] of by){
      const g=mergeGeometries(items,false);
      for(const item of items)item.dispose();
      if(!g)throw new Error('Rider V3 merge failed: '+part.name+'/'+mat);
      g.computeBoundingBox();g.computeBoundingSphere();geometries.push(g);
      const mesh=new THREE.Mesh(g,materials[mat]);mesh.name=part.name+' '+mat;mesh.castShadow=true;mesh.receiveShadow=true;part.add(mesh);
    }
  }
  for(const {leg,boot,hip,sole,rest} of legs){
    for(const part of leg.children)if(part.isMesh){
      part.geometry.translate(-hip.x,-hip.y,-hip.z);
      part.geometry.computeBoundingBox();part.geometry.computeBoundingSphere();
    }
    leg.position.copy(hip);
    for(const part of boot.children)if(part.isMesh){
      part.geometry.translate(-sole.x,-sole.y,-sole.z);part.geometry.computeBoundingBox();part.geometry.computeBoundingSphere();
    }
    boot.position.copy(rest);
  }
  // Bend the forearm as a continuous sleeve rather than splitting into rigid
  // cylinders. Precompute one flexed shape (including normals) once; per-frame
  // interpolation preserves the existing 24 material batches/indexed geometry.
    function setupArmFlex(data){
    const {arm,side,tool,elbow}=data;
    const q=new THREE.Quaternion().setFromEuler(new THREE.Euler(0,side*.20,.32,'YXZ'));
    const partial=new THREE.Quaternion(),identity=new THREE.Quaternion(),pos=V(0,0,0),n=V(0,0,0);
    const weight=x=>{const t=clamp((x-elbow.x+.048)/.205,0,1);return t*t*(3-2*t);};
    data.flexMeshes=[];
    for(const mesh of arm.children)if(mesh.isMesh){
      const g=mesh.geometry,p=g.attributes.position,a=g.attributes.normal;
      const baseP=p.array.slice(),baseN=a.array.slice(),deltaP=new Float32Array(baseP.length),deltaN=new Float32Array(baseN.length);
      const candidateBox=g.boundingBox.clone();
      for(let k=0;k<p.count;k++){
        const j=k*3;pos.fromArray(baseP,j);partial.copy(identity).slerp(q,weight(pos.x));
        pos.sub(elbow).applyQuaternion(partial).add(elbow);n.fromArray(baseN,j).applyQuaternion(partial);
        deltaP[j]=pos.x-baseP[j];deltaP[j+1]=pos.y-baseP[j+1];deltaP[j+2]=pos.z-baseP[j+2];
        deltaN[j]=n.x-baseN[j];deltaN[j+1]=n.y-baseN[j+1];deltaN[j+2]=n.z-baseN[j+2];candidateBox.expandByPoint(pos);
      }
      g.boundingBox.copy(candidateBox);candidateBox.getBoundingSphere(g.boundingSphere);
      p.setUsage(THREE.DynamicDrawUsage);a.setUsage(THREE.DynamicDrawUsage);
      data.flexMeshes.push({p,a,baseP,baseN,deltaP,deltaN});
    }
    data.restGrip=tool.position.clone();
    data.flexGrip=data.restGrip.clone().sub(elbow).applyQuaternion(q).add(elbow);
    data.flex=-1;
  }
  function flexArm(data,amount){
    if(Math.abs(data.flex-amount)<1e-5)return;
    data.flex=amount;
    for(const {p,a,baseP,baseN,deltaP,deltaN} of data.flexMeshes){
      const pp=p.array,nn=a.array;
      for(let j=0;j<pp.length;j++){pp[j]=baseP[j]+deltaP[j]*amount;nn[j]=baseN[j]+deltaN[j]*amount;}
      p.needsUpdate=a.needsUpdate=true;
    }
    data.tool.position.copy(data.restGrip).lerp(data.flexGrip,amount);
  }
  function prepareTail(data){
    const mesh=data.flap.children.find(m=>m.isMesh),g=mesh.geometry,p=g.attributes.position,uv=g.attributes.uv;
    const base=p.array.slice(),w=new Float32Array(p.count),waveA=new Float32Array(p.count),waveB=new Float32Array(p.count);
    for(let k=0;k<p.count;k++){
      const t=uv.getY(k),u=uv.getX(k),phase=t*5.2+u*3.3+data.side*.95;
      w[k]=t*t;waveA[k]=w[k]*Math.sin(phase);waveB[k]=w[k]*Math.cos(phase);
    }
    p.setUsage(THREE.DynamicDrawUsage);g.attributes.normal.setUsage(THREE.DynamicDrawUsage);
    g.boundingBox.expandByScalar(.23);g.boundingBox.getBoundingSphere(g.boundingSphere);
    const cloth={mesh,g,p,base,w,waveA,waveB};
    // The diagnostic nonindexed path must retain the same smooth cloth
    // normals across duplicate triangle corners. Production uses the original
    // index buffer and computes the same normals directly.
    if(!g.index){
      const rows=28,cols=24,n=(rows+1)*(cols+1),map=new Uint16Array(p.count),indexed=new THREE.BufferGeometry(),indices=[];
      indexed.setAttribute('position',new THREE.BufferAttribute(new Float32Array(n*3),3));
      for(let k=0;k<p.count;k++)map[k]=Math.round(uv.getY(k)*rows)*(cols+1)+Math.round(uv.getX(k)*cols);
      for(let r=0;r<rows;r++)for(let j=0;j<cols;j++){const a=r*(cols+1)+j;indices.push(a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1);}
      indexed.setIndex(indices);cloth.map=map;cloth.indexed=indexed;
    }
    data.cloth=cloth;
  }
  function bendTail(data,time,wind,lean){
    const {g,p,base,w,waveA,waveB,indexed,map}=data.cloth,s=Math.sin(time*8.5+data.side*.9),c=Math.cos(time*8.5+data.side*.9);
    const arr=p.array;
    for(let k=0;k<p.count;k++){
      const j=k*3,flap=.052*(waveA[k]*c+waveB[k]*s);
      arr[j]=base[j]-.115*wind*w[k]+flap;
      arr[j+1]=base[j+1]+.042*wind*w[k]+.23*flap;
      arr[j+2]=base[j+2]+(.082*lean+data.side*.025*wind)*w[k]+.35*flap;
    }
    p.needsUpdate=true;
    if(indexed){
      const dst=indexed.attributes.position.array;
      for(let k=0;k<p.count;k++){const j=k*3,d=map[k]*3;dst[d]=arr[j];dst[d+1]=arr[j+1];dst[d+2]=arr[j+2];}
      indexed.computeVertexNormals();const n=indexed.attributes.normal.array,out=g.attributes.normal.array;
      for(let k=0;k<p.count;k++){const j=k*3,d=map[k]*3;out[j]=n[d];out[j+1]=n[d+1];out[j+2]=n[d+2];}
      g.attributes.normal.needsUpdate=true;
    }else g.computeVertexNormals();
  }
  if(motionRefined){
    // Re-parent only the upper body meshes and arm groups. The hip/boot
    // solver keeps the lower-body root in unbanked rider coordinates.
    for(const mesh of fixed.children.slice())if(mesh.isMesh)torsoFrame.add(mesh);
    for(const arm of arms){torsoFrame.add(arm.arm);setupArmFlex(arm);}
    torsoFrame.add(upper);for(const tail of tails)prepareTail(tail);
  }
  function update({bank=0,time=0,drifting=false,airborne=false,boosting=false,diving=false}={}){
    // Shoulder pivot and hook movement follow balance: far arm stretches, inside arm
    // retracts. Hook and hand share the same pivot so the grasp cannot separate.
    const lean=clamp(bank,-.78,.78),wind=boosting?.16:airborne?.11:.035;
    if(motionRefined){
      const effort=Math.abs(lean),push=boosting?1:airborne?.65:drifting?.26:0;
      const crouch=.012+.011*effort+.008*push+(diving?.005:0);
      torsoPivot.position.set(-.025,.517-crouch,0);
      torsoPivot.rotation.set(-lean*.13,lean*.12,-(.19+.12*effort+.09*push+(diving?.04:0)+.014*Math.sin(time*4.2)),'YXZ');
      // Preserve solved anatomical hip endpoints and sole reach. The upper
      // garment compression is small relative to the overlapping hip cloth.
      for(const data of arms){
        const {arm,side}=data,pull=drifting?side*lean:0;
        arm.rotation.set(side*(.018*Math.sin(time*5.9+side)+.075*pull),-.10*pull+.018*Math.sin(time*4.8+side),-.125*pull+(airborne?.055:0)+.018*Math.sin(time*4.2+side));
        flexArm(data,clamp(.35+side*lean*.34+.14*push+.055*Math.sin(time*5.1+side),.08,.95));
      }
      // Top row stays attached to the shoulders; the wind and side force
      // grow smoothly toward the free cloth hem, with a traveling fold.
      upper.rotation.set(0,0,0);
      for(const tail of tails){tail.flap.rotation.set(0,0,0);bendTail(tail,time,.22+.78*push,lean);}
    }else{
      for(const {arm,side} of arms){
        const pull=drifting?side*lean:0;
        const lift=drifting?(side*lean>0?.135:-.035):0;
        arm.rotation.set(side*(.025*Math.sin(time*5.9+side)+.11*pull),-.13*pull+.018*Math.sin(time*4.8+side),-.18*pull+lift+(airborne?.075:boosting?-.035:0)+.025*Math.sin(time*4.2+side));
      }
      upper.rotation.z=wind+.060*Math.sin(time*8.2)+(diving?-.055:0)+Math.abs(lean)*.075;
      upper.rotation.x=clamp(-lean*.16+.030*Math.sin(time*7.3),-.20,.20);
      for(const {flap,side} of tails){
        flap.rotation.z=.07*Math.sin(time*6.4+side*.9)+(boosting?.04:0)+Math.abs(lean)*.04;
        flap.rotation.x=side*.033*Math.sin(time*5.2+side*.6)-lean*.07;
        flap.rotation.y=side*(.022+.031*Math.sin(time*8.1+side*1.7));
      }
    }
  }
  // Called after the current player skin has been rebuilt. Bank/steer can tilt
  // the foot platform; a separately articulated grip-to-skin hook tracks the
  // true triangle surface. Fixed-order candidates keep contact steady rather
  // than flickering between distant neighbouring ridges.
  const probes=[.91,.79,.66,.55,.43,1.04,1.17],forward=[.84,.62,.43,.18,-.08];
  const probe=new THREE.Vector3(),worldTip=new THREE.Vector3(),armTip=new THREE.Vector3(),rootPos=new THREE.Vector3();
  const gridR=1.70,gridN=16,gridStep=2*gridR/gridN,grid=Array.from({length:gridN*gridN},()=>[]);
  function anchorToWorm(mesh){
    const geometry=mesh?.geometry;
    group.updateWorldMatrix(true,true);
    group.getWorldPosition(rootPos);for(const cell of grid)cell.length=0;
    const left=rootPos.x-gridR,front=rootPos.z-gridR;
    const sample=(x,z)=>{const ix=Math.floor((x-left)/gridStep),iz=Math.floor((z-front)/gridStep);return ix<0||iz<0||ix>=gridN||iz>=gridN?null:wormSurfaceAt(geometry,x,z,grid[ix+iz*gridN]);};
    const p=geometry?.attributes?.position?.array,idx=geometry?.index?.array;
    if(p&&idx){
      const start=geometry.drawRange.start||0,end=Math.min(idx.length,start+geometry.drawRange.count);
      for(let i=start;i+2<end;i+=3){
        const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
        const x0=Math.min(p[a],p[b],p[c])-1e-6,x1=Math.max(p[a],p[b],p[c])+1e-6;
        const z0=Math.min(p[a+2],p[b+2],p[c+2])-1e-6,z1=Math.max(p[a+2],p[b+2],p[c+2])+1e-6;
        if(x1<left||x0>left+2*gridR||z1<front||z0>front+2*gridR)continue;
        const ix0=Math.max(0,Math.floor((x0-left)/gridStep)),ix1=Math.min(gridN-1,Math.floor((x1-left)/gridStep));
        const iz0=Math.max(0,Math.floor((z0-front)/gridStep)),iz1=Math.min(gridN-1,Math.floor((z1-front)/gridStep));
        for(let iz=iz0;iz<=iz1;iz++)for(let ix=ix0;ix<=ix1;ix++)grid[ix+iz*gridN].push(i);
      }
    }
    for(const {arm,side,tool,gripMat,restDir} of arms){
      let best=null,bestScore=Infinity;
      // These are local x/z positions on the exposed broad shoulder. The
      // first feasible point wins; inner fallbacks handle small or turning worms.
      search:for(const x of forward)for(const z of probes){
        probe.set(x,0,side*z);group.localToWorld(probe);
        const surface=sample(probe.x,probe.z);
        if(surface===null)continue;
        worldTip.set(probe.x,surface+.010,probe.z);
        armTip.copy(worldTip);arm.worldToLocal(armTip);armTip.sub(tool.position);
        const length=armTip.length();
        if(length<.51||length>1.48)continue;
        const score=Math.abs(length-1.02)+.16*Math.abs(x-.84)+.13*Math.abs(z-.91);
        if(score<bestScore){bestScore=score;best={length,direction:armTip.clone().normalize(),surface,target:worldTip.clone()};}
        if(length>=.82&&length<=1.22)break search;
      }
      const d=best?.direction||restDir,length=best?.length||1;
      tool.quaternion.setFromUnitVectors(Y,d);
      tool.scale.set(1,length,1);gripMat.scale.y=1/length;
      tool.userData.contact=best?{surface:best.surface,reach:length,target:best.target.toArray()}:null;
    }
    // Each boot remains part of its bent anatomical leg, pivoted at the hip.
    // A constrained adjustment compensates rider bank and the actual uneven
    // skin, while small variation in bend length avoids unnatural clean breaks.
    for(const {leg,boot,side,hip,rest} of legs){
      let best=null,bestScore=Infinity;
      const nominal=rest.length();
      footSearch:for(const x of [-.12,-.02,-.22])for(const z of [.407,.47,.34,.54,.28,.60,.20,.67,.15,.75]){
        probe.set(x,0,side*z);group.localToWorld(probe);
        const surface=sample(probe.x,probe.z);
        if(surface===null)continue;
        worldTip.set(probe.x,surface+.025,probe.z);
        const target=group.worldToLocal(worldTip.clone()).sub(hip),length=target.length();
        if(length<nominal*.65||length>nominal*1.32)continue;
        const rotation=new THREE.Quaternion().setFromUnitVectors(rest.clone().normalize(),target.clone().normalize());
        const angle=rotation.angleTo(new THREE.Quaternion());
        if(angle>1.05)continue;
        const score=angle*.45+Math.abs(length-nominal)+.2*Math.abs(z-.407)+.2*Math.abs(x+.12);
        if(score<bestScore){bestScore=score;best={rotation,scale:length/nominal,surface,target:worldTip.clone()};}
        if(angle<.33&&length>nominal*.88&&length<nominal*1.12)break footSearch;
      }
      leg.quaternion.copy(best?.rotation||new THREE.Quaternion());leg.scale.setScalar(best?.scale||1);
      // Calf bend adjusts the endpoint but never shrinks the boot. Orient the
      // outsole toward the averaged patch normal instead of following the
      // accumulated shoulder bank or the shortest leg rotation.
      boot.scale.setScalar(1/(best?.scale||1));
      boot.quaternion.identity();
      if(best){
        const {x,z}=best.target,D=.085;
        const sx0=sample(x-D,z),sx1=sample(x+D,z);
        const sz0=sample(x,z-D),sz1=sample(x,z+D);
        const normal=V(sx0===null||sx1===null?0:(sx0-sx1)/(2*D),1,sz0===null||sz1===null?0:(sz0-sz1)/(2*D)).normalize();
        const localUp=group.worldToLocal(normal.add(rootPos)).normalize();
        const orient=new THREE.Quaternion().setFromUnitVectors(Y,localUp);
        const angle=orient.angleTo(new THREE.Quaternion());
        if(angle>1.05)orient.slerp(new THREE.Quaternion(),1-1.05/angle);
        boot.quaternion.copy(leg.quaternion).invert().multiply(orient);
      }
      leg.userData.contact=best?{surface:best.surface,target:best.target.toArray(),scale:best.scale}:null;
    }
    group.updateWorldMatrix(true,true);
  }
  function getContactMetrics(){
    return arms.map(({side,tool})=>{
      const contact=tool.userData.contact;if(!contact)return {side,anchored:false};
      const tip=tool.localToWorld(V(0,1,0)),grip=tool.localToWorld(V(0,0,0));
      return {side,anchored:true,reach:contact.reach,tip:tip.toArray(),grip:grip.toArray(),surface:contact.surface,error:tip.distanceTo(V(...contact.target))};
    });
  }
  function getFootMetrics(){
    return legs.map(({side,leg,rest})=>{
      const contact=leg.userData.contact,point=leg.localToWorld(rest.clone());
      return contact?{side,anchored:true,sole:point.toArray(),surface:contact.surface,error:point.distanceTo(V(...contact.target)),scale:contact.scale}:{side,anchored:false,sole:point.toArray()};
    });
  }
  function dispose(){
    disposed=true;for(const {cloth} of tails)cloth?.indexed?.dispose();for(const t of officialTextures)t.dispose();
    for(const g of geometries)g.dispose();
    for(const m of Object.values(materials))m.dispose();
    for(const p of [texturesA,texturesB])for(const t of Object.values(p))t.dispose();
    group.clear();
  }
  function getRiderMetrics(){
    let triangles=0,meshes=0;group.traverse(o=>{if(o.isMesh){meshes++;triangles+=(o.geometry.index?o.geometry.index.count:o.geometry.attributes.position.count)/3;}});
    const box=new THREE.Box3().setFromObject(group);return {triangles,meshes,assetMapsLoaded,min:box.min.toArray(),max:box.max.toArray(),hookContacts:getContactMetrics(),footContacts:getFootMetrics()};
  }
  return {group,update,anchorToWorm,dispose,getRiderMetrics};
}
