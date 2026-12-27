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
function sweep(points,profile,{segments=48,sides=28,fold=.08,frequency=8,phase=0,taperEnds=false,tailored=false,workwear=false}={}){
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
      const longitudinal=workwear?.043*Math.cos(a*3+.5*Math.sin(t*6+phase))+.014*Math.sin(a*5+t*8)
        :tailored?.025*Math.cos(a*4+Math.sin(t*8+phase)*.8)+.010*Math.sin(a*9+t*15):.022*Math.cos(a*5+Math.sin(t*8+phase)*.75)+.012*Math.sin(a*11+t*19);
      const cap=taperEnds?Math.max(.03,Math.min(1,t*16,(1-t)*16)):1;
      const s=(1+wrinkle+fold2+longitudinal)*cap;
      const p=c.clone().addScaledVector(n,Math.cos(a)*rA*s).addScaledVector(b,Math.sin(a)*rB*s);
      pts.push(p.x,p.y,p.z);uv.push(j/sides,t);
    }
  }
  for(let i=0;i<segments;i++)for(let j=0;j<sides;j++){const a=i*(sides+1)+j,b=a+1,c=a+sides+1,d=c+1;index.push(a,b,c,b,d,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(index);g.computeVertexNormals();return tailored?smoothRim(g,segments,sides):g;
}
function torsoLoft(fine=false,fit=false){
  const sections=fit?[
    [.43,-.022,.108,.154],[.46,-.021,.129,.169],[.51,-.015,.132,.172],[.57,-.004,.139,.166],
    [.61,.006,.149,.178],[.67,.017,.156,.192],[.73,.029,.162,.210],[.79,.040,.164,.220],
    [.84,.052,.149,.222],[.89,.074,.125,.186],[.935,.084,.081,.103]
  ]:[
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
      const blades=back*(fit?.019:.033)*Math.exp(-Math.pow((y-.77)/.11,2))*Math.pow(Math.abs(Math.sin(q)),1.25);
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
      // Fitted body cut: narrower scapular mass and long cloth
      // tension folds leading to the cinched waist, not a padded back.
      const fittedFold=fit?back*Math.exp(-Math.pow((y-.718)/.145,2))*(
        .013*Math.exp(-Math.pow((backAcross+.32-.26*vertical)/.16,2))
        -.010*Math.exp(-Math.pow((backAcross+.12-.26*vertical)/.12,2))
        +.011*Math.exp(-Math.pow((backAcross-.52+.28*vertical)/.18,2))):0;
      const x=cx+Math.cos(q)*(rx+folds+blades-spine+gather+tension+rearFold+fittedFold),z=Math.sin(q)*(rz+folds*.66+gather*.52);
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
// SM050: fitted skull-sized cloth cowl, not the previous wide squared
// bag. Reduced cross-section around temples and nape; the crown has a
// continuous cloth crest, and the fabric follows a human covered face.
const FIT_HOOD_SECTIONS=[
  [1.214,.073,0,0,-.008],
  [1.205,.083,.046,.055,-.007],
  [1.180,.093,.086,.091,-.005],
  [1.146,.105,.108,.109,-.003],
  [1.096,.113,.120,.117,0],
  [1.049,.109,.117,.116,.002],
  [1.003,.099,.108,.110,.003],
  [.963,.084,.100,.107,.003],
  [.928,.072,.103,.119,.004]
];
function fittedHoodPoint(t,a){
  const k=t*(FIT_HOOD_SECTIONS.length-1),i=Math.min(FIT_HOOD_SECTIONS.length-2,Math.floor(k)),f=k-i;
  const [y,cx,rx,rz,cz]=FIT_HOOD_SECTIONS[i].map((v,j)=>mix(v,FIT_HOOD_SECTIONS[i+1][j],f));
  const ca=Math.cos(a),sa=Math.sin(a),back=Math.max(0,-ca);
  const sx=Math.sign(ca)*Math.pow(Math.abs(ca),.94),sz=Math.sign(sa)*Math.pow(Math.abs(sa),.95);
  const env=Math.sin(Math.PI*t)*(.76+.24*t);
  const pleats=env*(.011*angleRidge(a,2.48+.59*t,.18)-.008*angleRidge(a,2.75+.53*t,.14)
    +.013*angleRidge(a,3.82-.43*t,.19)-.007*angleRidge(a,4.10-.34*t,.14)+.003*Math.sin(a*4+t*4)*back);
  return V(cx+sx*(rx+pleats)-.004*back*t*t,y-.005*back*env+.004*sa*env,cz+sz*(rz+pleats*.72));
}
function hoodOpening(t,fit=false){return fit?.19+.57*Math.pow(Math.sin(Math.PI*t),.85):.20+.70*Math.pow(Math.sin(Math.PI*t),.82);}
function tailoredHood(fit=false){
  // 31 x 48 x 2 = 2976 triangles, the previous 48x32 sphere's budget.
  // The front is a genuine open edge, surrounding the wrapped face below.
  const rows=31,sides=48,pts=[],uv=[],idx=[];
  for(let i=0;i<=rows;i++){
    const t=i/rows,opening=hoodOpening(t,fit);
    for(let j=0;j<=sides;j++){
      const u=j/sides,a=opening+u*(TAU-2*opening),p=fit?fittedHoodPoint(t,a):tailoredHoodPoint(t,a);
      if(fit){
        // Turned cloth lip at the actual face opening, not a hard ring.
        const edge=.0045*Math.exp(-Math.pow(Math.min(u,1-u)/.035,2))*Math.sin(Math.PI*t);
        p.x+=Math.cos(a)*edge;p.z+=Math.sin(a)*edge;
      }
      pts.push(p.x,p.y,p.z);uv.push(u,t);
    }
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
function hoodOverlapPoint(t,u,fit=false){
  const q=.13+.87*t,centre=fit?2.91+.35*t:2.80+.76*t,width=fit?.075+.038*Math.sin(Math.PI*t*.7):.17+.19*Math.sin(Math.PI*t*.7);
  const a=centre+(u-.5)*width,p=fit?fittedHoodPoint(q,a):tailoredHoodPoint(q,a);
  const relief=fit?.0016+.0031*Math.sin(Math.PI*u)*Math.sin(Math.PI*t*.8):.005+.009*Math.sin(Math.PI*u)*Math.sin(Math.PI*t*.8)+.003*Math.exp(-Math.pow((u-.14)/.14,2));
  p.x+=Math.cos(a)*relief;p.z+=Math.sin(a)*relief;
  return p;
}
function scarfCowl(fit=false){
  // One contiguous gathered collar/shoulder cloak replaces the 4 torus
  // rings. Same 3840 triangles and fewer resident vertices (2015 vs 2132).
  const rows=30,sides=64,pts=[],uv=[],idx=[];
  for(let i=0;i<=rows;i++){
    const t=i/rows;
    for(let j=0;j<=sides;j++){
      const u=j/sides,a=u*TAU,ca=Math.cos(a),sa=Math.sin(a),back=Math.max(0,-ca),edge=Math.abs(sa);
      const centre=fit?.084-.018*t:.083-.045*t,rx=fit?.103+.045*t:.138+.082*t,rz=fit?.114+.057*t:.149+.103*t;
      const envelope=.30+.70*Math.sin(Math.PI*t*.93);
      const fold=envelope*(fit?
        .010*angleRidge(a,2.30+.83*t,.24)-.006*angleRidge(a,2.68+.83*t,.16)
        +.009*angleRidge(a,4.25-.55*t,.24)-.005*angleRidge(a,4.61-.55*t,.18)+.003*Math.sin(a*4+t*6):
        .018*angleRidge(a,2.42+.91*t,.21)-.012*angleRidge(a,2.77+.91*t,.16)
        +.014*angleRidge(a,4.22-.58*t,.23)-.009*angleRidge(a,4.56-.58*t,.18)+.006*Math.sin(a*4+t*6)
      );
      const y=fit?.973-.090*t-.023*t*back-.012*t*edge+.009*t*Math.sin(a+.7)+.005*envelope*Math.sin(a*3+t*5):
        .967-.119*t-.052*t*back-.025*t*edge+.015*t*Math.sin(a+.7)+.007*envelope*Math.sin(a*3+t*5);
      pts.push(centre+ca*(rx+fold),y,sa*(rz+fold*.75)+.006*t*Math.sin(a+1.3));uv.push(u,t);
    }
  }
  for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){const a=i*(sides+1)+j,b=a+1,c=a+sides+1;idx.push(a,b,c,b,c+1,c);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();return smoothRim(g,rows,sides);
}
function hoodGeo(fine=false,fit=false){
  if(fine)return tailoredHood(fit);
  const g=new THREE.SphereGeometry(1,48,32),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),a=Math.atan2(z,x),rear=Math.max(0,-x);
    const pleat=(.0038*Math.sin(a*5+y*10+.55*Math.cos(a*2))+.0018*Math.cos(a*11-y*18)+.0028*Math.sin(a*2+y*5))*rear;
    const drape=(1-y*y)*rear;p.setXYZ(i,.105+x*(.131+pleat)-.007*drape*Math.sin(z*3.1),1.057+y*(.157+pleat),z*(.139+pleat)+.006*drape);
  }
  p.needsUpdate=true;g.computeVertexNormals();return g;
}
function wrappedFace(fit=false){
  const g=new THREE.SphereGeometry(1,32,24),p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),y=p.getY(i),z=p.getZ(i),front=Math.max(0,x);
    // Subtle fabric-covered brow/nose mass and diagonal lower wrap folds;
    // no exposed eyes/skin or face geometry copied from another asset.
    const bridge=.014*front*Math.exp(-Math.pow((y-.05)/.47,2)-Math.pow(z/.34,2));
    const folds=.0045*front*Math.sin(y*8+z*4)*Math.exp(-Math.pow((y+.40)/.65,2));
    if(fit){
      const brow=.005*front*Math.exp(-Math.pow((y-.36)/.16,2));
      const gathered=.0045*front*Math.sin(y*9+z*5+.3)*Math.exp(-Math.pow((y+.52)/.48,2));
      p.setXYZ(i,.162+x*.062+bridge*.82+brow+gathered,1.051+y*.097,z*.093*(1-.09*Math.max(0,-y)));
    }else p.setXYZ(i,.175+x*.064+bridge+folds,1.045+y*.103,z*.105*(1-.06*Math.max(0,-y)));
  }
  p.needsUpdate=true;g.computeVertexNormals();return smoothRim(g,24,32,true);
}
function panel(side,back=true,fit=false){
  const P=[],UV=[],I=[],rows=28,cols=24;
  for(let r=0;r<=rows;r++)for(let j=0;j<=cols;j++){
    const t=r/rows,u=j/cols,spread=.205+.145*t-.035*Math.sin(t*Math.PI);let z=side*(.015+u*spread+.020*t*t*Math.sin(u*5+side));
    const fold=(.008+.038*t)*Math.sin(u*TAU*2.1+t*4.0+side*.9)+(.005+.015*t)*Math.sin(u*TAU*4.2-t*5.5+side);
    const wind=back?(.012+.020*t)*Math.sin(t*6+u*3+side*.9):0;
    let x=-.097-.09*t-.20*t*t+fold*(.42+.58*t)+wind+.077*t*t*Math.cos(u*2.4+side)-.018*Math.sin(t*6.8+u*3.2);
    let y=.882-(side<0?.62:.53)*t+(Math.sin(u*8+side*.8)*.045+.020*Math.sin(u*16+side))*t*t*t-.035*t*Math.sin(u*Math.PI);
    if(fit&&t<.43){
      const v=1-t/.43,w=v*v*(3-2*v);
      // Pattern-cut shoulder attachment slants down at sleeve rather than
      // a horizontal pad. Open the centre slightly to reveal the fitted
      // tunic, while all lower panel vertices and motion remain original.
      z+=side*w*(.027*Math.pow(1-u,1.5)-.015*Math.pow(u,1.4));
      y-=w*(.012+.025*u);
      x+=w*(.006-.011*Math.exp(-Math.pow((u-.41)/.19,2)));
    }
    P.push(x,y,z);UV.push(u,t);
  }
  for(let y=0;y<rows;y++)for(let j=0;j<cols;j++){const a=y*(cols+1)+j;I.push(a,a+1,a+cols+1,a+1,a+cols+2,a+cols+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(P,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(UV,2));g.setIndex(I);g.computeVertexNormals();return g;
}

// SM050 original continuous shoulder/waist harness. A fitted narrow woven
// strap traverses the front, rounded shoulder and actual rear coat surface.
// Sparse control coefficients describe seated cloth/gear geometry, not an
// overlay plate. The tail ends tuck under the garment to the waist cinch.
const HARNESS_R=9,HARNESS_FRONT_R=13,HARNESS_C=3;
function basisCubic(t,n){
  const x=t*(n-1),i=Math.floor(x),f=x-i,g=1-f;
  return [[clamp(i-1,0,n-1),g*g*g/6],[clamp(i,0,n-1),(3*f*f*f-6*f*f+4)/6],
    [clamp(i+1,0,n-1),(-3*f*f*f+3*f*f+3*f+1)/6],[clamp(i+2,0,n-1),f*f*f/6]];
}
export function harnessWeights(t,u,part='back'){
  const m=new Map(),rows=part==='front'?HARNESS_FRONT_R:HARNESS_R;
  for(const [i,a] of basisCubic(t,rows))for(const [j,b] of basisCubic(u,HARNESS_C)){
    const q=i*HARNESS_C+j;m.set(q,(m.get(q)||0)+a*b);
  }
  return Array.from(m);
}
const HARNESS_FIT={"1":{"front":[0.0977902,0.0847362,0.0739188,0.1065275,0.0958441,0.0863043,0.1147261,0.111512,0.1058051,0.1122062,0.1019724,0.0955941,0.1470883,0.1413702,0.1283001,0.1471422,0.1401567,0.1306654,0.1463541,0.1346906,0.1234481,0.1681237,0.1545337,0.1367754,0.183126,0.1763519,0.1619447,0.1622765,0.1509542,0.1416713,0.1742199,0.1620748,0.147069,0.1819263,0.176672,0.163458,0.1525785,0.140746,0.1321085],"back":[-0.1135397,-0.108619,-0.089794,-0.1283945,-0.1367752,-0.1277335,-0.1248235,-0.1271872,-0.1348421,-0.1557855,-0.1450376,-0.1466732,-0.2015482,-0.1815237,-0.1651929,-0.1658774,-0.167999,-0.1617233,-0.1237948,-0.1260972,-0.1373807,-0.1385315,-0.1397455,-0.1443074,-0.1296436,-0.1321861,-0.1358339]},"-1":{"front":[0.0975022,0.1003659,0.0997543,0.0816294,0.0842854,0.090235,0.1102305,0.1194088,0.1223877,0.1042593,0.1203638,0.1322462,0.0996105,0.1122058,0.1267242,0.1296122,0.1430228,0.1541083,0.1400072,0.1611522,0.1740473,0.1233076,0.1355773,0.1510646,0.1503969,0.160619,0.1697193,0.1622187,0.1806486,0.1922969,0.1421093,0.153047,0.1669603,0.1593861,0.1666505,0.1735977,0.1413717,0.154476,0.1668007],"back":[-0.0782003,-0.0859039,-0.0958282,-0.0995885,-0.1018556,-0.1044594,-0.0921154,-0.1015559,-0.1178846,-0.1091106,-0.1215568,-0.1320027,-0.1352719,-0.1480504,-0.1536926,-0.1346731,-0.1420689,-0.1461467,-0.1528543,-0.152349,-0.1433083,-0.1354565,-0.133194,-0.128916,-0.1258235,-0.1232111,-0.1228387]}};
export function harnessPattern(side,part,t,u){
  const width=.028+.004*Math.sin(Math.PI*t),offset=(u-.5)*width;
  if(part==='front'){
    const y=.537+.334*t,z=side*(.093+.063*t+.008*Math.sin(Math.PI*t))+offset;
    // Lower end threads beneath the front tunic before emerging visibly.
    // Conceal the lower segment under the front tunic as in the
    // accepted preflight. The denser snug front fit avoids adding shell
    // intrusion during the partly emerged pose.
    const reveal=clamp((t-.20)/.24,0,1);
    // The right upper strap seats slightly more tightly against the
    // covered chest/shoulder. The measured 3.6mm prefit air gap at
    // this load crease becomes about 1.4mm, without moving the path.
    const seat=side>0?.0022*Math.exp(-Math.pow((t-.82)/.080,2)-Math.pow((u-.25)/.20,2)):0;
    const relief=mix(-.011,.0018,reveal*reveal*(3-2*reveal))+.0010*Math.sin(Math.PI*u)-seat;
    return {y,z,relief};
  }
  const diagonal=t*t*(3-2*t),y=.857-.320*t,z=side*(.156-.130*diagonal+.003*Math.sin(Math.PI*t))+offset;
  // The shoulder run is visible above the cloth; the lower load path is
  // constrained to the fitted tunic, beneath the freely waving tail,
  // instead of spanning air between a wind-extreme cape and the belt.
  const tuck=clamp((t-.46)/.21,0,1),tuckWeight=tuck*tuck*(3-2*tuck);
  return {y,z,relief:-.0052-.0020*Math.sin(Math.PI*u),tuck:tuckWeight};
}
// Actual cinch is an elliptical torus with a flattened rear cross-section.
// Solve its outer section at the strap endpoint's Y=0.537 and Z, then
// seat the end 1mm inside the leather. The transition is part of the
// continuous ribbon, so a visible cloth overlap cannot leave a loose end.
function cinchAttachmentX(z,front){
  const dz=z/1.12,minor=Math.sqrt(.022*.022-.004*.004);let r=.175+minor;
  for(let i=0;i<3;i++){
    const ca=Math.sqrt(Math.max(0,1-dz*dz/(r*r))),q=front?0:clamp(ca/.7,0,1),w=q*q*(3-2*q);
    r=.175+minor*(1-.60*w);
  }
  return -.02+(front?1:-1)*(.79*Math.sqrt(Math.max(0,r*r-dz*dz))-.001);
}
export function fittedHarness(side,lattice=HARNESS_FIT[side]){
  const cols=8,frontRows=28,bridgeRows=14,backRows=36,pts=[],uv=[],idx=[];
  const evalPoint=(part,t,u)=>{
    const q=harnessPattern(side,part,t,u),base=harnessWeights(t,u,part).reduce((sum,[k,v])=>sum+lattice[part][k]*v,0);
    const edge=part==='front'?clamp(1-t/.105,0,1):clamp((t-.88)/.12,0,1),join=edge*edge*(3-2*edge);
    const x=mix(base+q.relief,cinchAttachmentX(q.z,part==='front'),join);
    return V(x,q.y,q.z);
  };
  const push=(p,u,t)=>{pts.push(p.x,p.y,p.z);uv.push(u,t*5);};
  const total=frontRows+bridgeRows+backRows;
  for(let i=0;i<=total;i++)for(let j=0;j<=cols;j++){
    const u=j/cols;let p;
    if(i<=frontRows)p=evalPoint('front',i/frontRows,u);
    else if(i<=frontRows+bridgeRows){
      const t=(i-frontRows)/bridgeRows,a=evalPoint('front',1,u),b=evalPoint('back',0,u);
      p=V(mix(a.x,b.x,t),mix(a.y,b.y,t)+.042*Math.sin(Math.PI*t),mix(a.z,b.z,t)+side*.005*Math.sin(Math.PI*t));
    }else p=evalPoint('back',(i-frontRows-bridgeRows)/backRows,u);
    push(p,u,i/total);
  }
  for(let i=0;i<total;i++)for(let j=0;j<cols;j++){const a=i*(cols+1)+j,b=a+1,c=a+cols+1;idx.push(a,c,b,b,c,c+1);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
  g.setIndex(idx);g.computeVertexNormals();g.userData.loadedHarness=true;return g;
}
function flatCinch(){
  // Front original shape stays exact at partially submerged poses. The
  // rear arc is flattened into a broad leather cinch beneath the strap.
  const g=new THREE.TorusGeometry(.175,.022,12,40);g.rotateX(Math.PI/2);
  const p=g.attributes.position;
  for(let i=0;i<p.count;i++){
    const x=p.getX(i),z=p.getZ(i),r=Math.hypot(x,z),a=Math.atan2(z,x),q=clamp(-Math.cos(a)/.7,0,1),w=q*q*(3-2*q);
    const k=(.175+(r-.175)*(1-.60*w))/r;p.setXYZ(i,x*k,p.getY(i),z*k);
  }
  g.computeVertexNormals();return smoothRim(g,12,40);
}
function sewnUtility(side){
  // A sewn practical bag is flatter than the old cargo box. The body is
  // softly squared, with a folded upper lap and structured taper.
  const rows=22,sides=28,pts=[],uv=[],idx=[];
  const profile=[[.536,.0018,.0018],[.540,.019,.025],[.554,.029,.033],[.569,.032,.036],
    [.589,.034,.036],[.607,.030,.034],[.621,.025,.031],[.628,.013,.017],[.631,.0018,.0018]];
  for(let i=0;i<=rows;i++){
    const t=i/rows,k=t*(profile.length-1),j=Math.min(profile.length-2,Math.floor(k)),f=k-j;
    const [y,rx,rz]=profile[j].map((v,k)=>mix(v,profile[j+1][k],f));
    for(let j=0;j<=sides;j++){
      const u=j/sides,a=u*TAU,ca=Math.cos(a),sa=Math.sin(a),sx=Math.sign(ca)*Math.pow(Math.abs(ca),.72),sz=Math.sign(sa)*Math.pow(Math.abs(sa),.71);
      const crease=.003*Math.sin(Math.PI*t)*Math.sin(a*3+t*5+side);
      const lap=.0045*Math.exp(-Math.pow((t-.72)/.073,2))*Math.max(0,-ca);
      const x=-.125+(rx+crease)*sx-lap+.006*(t-.5),z=side*(.174+.004*Math.sin(Math.PI*t))+(rz+crease)*sz;
      pts.push(x,y+.002*Math.sin(Math.PI*t)*sa,z);uv.push(u,t);
    }
  }
  for(let i=0;i<rows;i++)for(let j=0;j<sides;j++){const a=i*(sides+1)+j,b=a+1,c=a+sides+1;idx.push(a,c,b,b,c,c+1);}
  const low=pts.length/3,high=low+1;pts.push(-.128,.536,side*.174,-.122,.631,side*.174);uv.push(.5,0,.5,1);
  for(let j=0;j<sides;j++){idx.push(low,j,j+1);const a=rows*(sides+1)+j;idx.push(high,a+1,a);}
  const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(pts,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(idx);g.computeVertexNormals();
  const n=g.attributes.normal,v=V(0,0,0),w=V(0,0,0);
  for(let i=0;i<=rows;i++){const a=i*(sides+1),b=a+sides;v.fromBufferAttribute(n,a).add(w.fromBufferAttribute(n,b)).normalize();n.setXYZ(a,v.x,v.y,v.z);n.setXYZ(b,v.x,v.y,v.z);}
  g.userData.utilityPouch=true;return g;
}
function openBuckle(){
  const shape=new THREE.Shape(),hole=new THREE.Path();
  // Thin functional rectangular frame with actual through opening, not
  // a solid cargo cube. The leather belt shows through the centre.
  shape.moveTo(-.031,-.019);shape.quadraticCurveTo(-.031,-.022,-.027,-.022);
  shape.lineTo(.027,-.022);shape.quadraticCurveTo(.031,-.022,.031,-.018);
  shape.lineTo(.031,.018);shape.quadraticCurveTo(.031,.022,.027,.022);
  shape.lineTo(-.027,.022);shape.quadraticCurveTo(-.031,.022,-.031,.018);shape.closePath();
  hole.moveTo(-.022,-.013);hole.lineTo(-.022,.013);hole.lineTo(.022,.013);hole.lineTo(.022,-.013);hole.closePath();
  shape.holes.push(hole);
  const g=new THREE.ExtrudeGeometry(shape,{depth:.006,bevelEnabled:true,bevelThickness:.0013,bevelSize:.0013,bevelSegments:1,curveSegments:5,steps:1});
  g.rotateY(Math.PI/2);return g;
}
// SM059 — visual-only acceleration and landing response. The independent
// art pivot never changes the canonical grip/foot transforms or solver.
const easing=(a,b,x)=>{const t=clamp((x-a)/(b-a),0,1);return t*t*(3-2*t);};
// Exact underdamped spring step for a constant target over a render
// interval; bounded analytic integration, no frame-count-dependent lerp.
export function riderSpringStep(x,v,target,dt,omega,zeta,lo,hi){
  const k=omega*zeta,w=omega*Math.sqrt(1-zeta*zeta),decay=Math.exp(-k*dt);
  const a=Math.cos(w*dt),b=Math.sin(w*dt),y=x-target;
  const next=target+decay*(y*a+(v+k*y)/w*b);
  const velocity=decay*(v*a-(k*v+omega*omega*y)/w*b);
  const safe=clamp(next,lo,hi);return [safe,safe===next?velocity:0];
}
const MOTION_CHANNELS=[
  // pitch, roll, yaw, forward hip shift, down (negative = lift), elbow pole
  [10.5,.70,-.268,.125],[12,.68,-.226,.226],[11,.72,-.205,.205],
  [11,.76,-.028,.043],[12,.73,-.040,.065],[11,.72,-.285,.285]
];
export function createRiderInertiaDriver(){
  let lastTime=null,lastSpeed=20,lastBank=0,accel=0,bankRate=0,wasAirborne=false,impact=0;
  const x=new Float64Array(6),v=new Float64Array(6);
  let out={pitch:0,roll:0,yaw:0,forward:0,down:0,elbowPole:0,dry:1,load:0,acceleration:0,turnRate:0,impact:0,arc:0};
  function reset(){lastTime=null;lastSpeed=20;lastBank=0;accel=0;bankRate=0;wasAirborne=false;impact=0;x.fill(0);v.fill(0);}
  function update({time=0,bank=0,speed=null,turnIntent=0,boosting=false,airborne=false,diving=false,jumping=false,jumpProgress=0,jumpHeight=0,verticalSpeed=0,mountDepth=0}={}){
    const now=Number.isFinite(time)?time:0,spd=Number.isFinite(speed)?Math.max(0,speed):boosting?34:20;
    const lean=clamp(bank,-.78,.78),turn=clamp(Number.isFinite(turnIntent)?turnIntent:0,-1,1);
    const dt=lastTime===null?0:now-lastTime,fresh=lastTime===null||dt<-.000001||dt>.42;
    if(fresh){accel=0;bankRate=0;impact=0;v.fill(0);}
    else if(dt>1e-6){
      const a=clamp((spd-lastSpeed)/dt,-36,36),r=clamp((lean-lastBank)/dt,-5.5,5.5),f=1-Math.exp(-dt*13);
      accel=mix(accel,a,f);bankRate=mix(bankRate,r,f);
      impact*=Math.exp(-dt*12);
      if(wasAirborne&&!airborne)impact=Math.max(impact,1);
    }
    const leanN=lean/.78,load=easing(20,33,spd),lead=boosting?1-load:0;
    const thrust=clamp(accel/21,0,1),brake=clamp(-accel/21,0,1),rate=clamp(bankRate/3, -1,1);
    const jp=clamp(jumpProgress,0,1);
    const arc=airborne?(jumping?Math.sin(Math.PI*jp):easing(0,.65,Math.max(0,jumpHeight))):0;
    const descent=airborne?arc*(jumping?easing(.46,.92,jp):clamp(-verticalSpeed/9,0,1)):0;
    const dry=(diving?.18:1)*(1-easing(.025,.57,Math.max(0,mountDepth)));
    // Inertial braking and direction reversal deliberately move through
    // neutral rather than merely increasing the old fixed crouch.
    const target=[
      clamp(-.045-.108*load-.105*thrust-.037*lead+.190*brake-.035*Math.abs(leanN)+.154*arc-.080*descent-.068*impact,-.268,.125),
      clamp(-.151*leanN-.065*turn-.046*rate,-.226,.226),
      clamp(.117*leanN+.064*turn+.028*rate,-.205,.205),
      clamp(.004+.019*load+.020*thrust-.027*brake+.006*Math.abs(leanN),-.028,.043),
      clamp(.008+.022*load+.019*thrust+.014*Math.abs(leanN)-.026*brake-.043*arc+.043*descent+.035*impact,-.040,.065),
      clamp(.170*leanN+.075*turn+.070*rate,-.285,.285)
    ];
    if(dry<1e-5){x.fill(0);v.fill(0);}
    else if(fresh){for(let i=0;i<6;i++)x[i]=target[i];}
    else if(dt>1e-6){
      for(let i=0;i<6;i++){
        const [omega,zeta,lo,hi]=MOTION_CHANNELS[i],q=riderSpringStep(x[i],v[i],target[i],dt,omega,zeta,lo,hi);x[i]=q[0];v[i]=q[1];
      }
    }
    lastTime=now;lastSpeed=spd;lastBank=lean;wasAirborne=airborne;
    out={pitch:x[0]*dry,roll:x[1]*dry,yaw:x[2]*dry,forward:x[3]*dry,down:x[4]*dry,elbowPole:x[5]*dry,
      dry,load,acceleration:accel,turnRate:bankRate,impact,arc,target:target.slice()};
    return out;
  }
  return {update,reset,metrics:()=>({...out})};
}
// The new visual shoulder can move, but the old wrist/grip is a hard pin.
// Two measured bone lengths from the actual frame determine an elbow
// on the intersection circle. The old bend pole plus dynamic turn bias
// chooses the continuous orientation on that circle.
function solveInertialElbow(S,E,W,angle,out,scratch){
  const {axis,pole,a,b}=scratch,L1=E.length(),L2=W.distanceTo(E);
  axis.copy(W).sub(S);const d=axis.length();
  if(d<.01||d>L1+L2-.002||d<Math.abs(L1-L2)+.002)return false;
  axis.multiplyScalar(1/d);
  const along=(L1*L1-L2*L2+d*d)/(2*d),h2=L1*L1-along*along;if(h2<1e-6)return false;
  pole.copy(E).sub(S);pole.addScaledVector(axis,-pole.dot(axis));if(pole.lengthSq()<1e-8)return false;
  pole.normalize().applyAxisAngle(axis,angle);out.copy(S).addScaledVector(axis,along).addScaledVector(pole,Math.sqrt(h2));
  return out.distanceTo(E)<.158&&a.copy(out).sub(S).dot(b.copy(W).sub(out))>-.95*L1*L2;
}
export function solveInertialRiderElbow(shoulder,elbow,grip,pole=0){
  const out=V(0,0,0),scratch={axis:V(0,0,0),pole:V(0,0,0),a:V(0,0,0),b:V(0,0,0)};
  return solveInertialElbow(shoulder,elbow,grip,pole,out,scratch)?out:null;
}
// SM061 R3: a physically bounded, continuous positive-Y clearance relief on
// the actual knee/trouser loft. No combinatorial pole choice, no boot tilt,
// no arbitrary contact movement. The canonical original hip and cuff rings
// are pinned; the signed top-triangle deficit is measured in the living shell.
const KNEE_RELIEF_MAX=.14, KNEE_RISE=.80, KNEE_RELEASE=.65, JACOBIAN_MIN=.44;
export function kneeReliefEnvelope(t){
  // Smooth long shoulders, broad knee plateau, exact endpoint pinning.
  if(t<=.035||t>=.965)return {w:0,dw:0};
  let x=0,sign=1,d=1;
  if(t<.43){d=.43-.035;x=(t-.035)/d;}
  else if(t>.58){d=.965-.58;x=(.965-t)/d;sign=-1;}
  else return {w:1,dw:0};
  return {w:x*x*(3-2*x),dw:sign*6*x*(1-x)/d};
}
export function advanceKneeRelief(previous,target,dt){
  if(!Number.isFinite(dt)||dt<0||dt>.36)return target;
  if(dt<=1e-7)return previous;
  return previous+clamp(target-previous,-KNEE_RELEASE*dt,KNEE_RISE*dt);
}
function setupKneeRelief(data,enableCuff=false){
  const {leg,hip,sole,legPts,kneeX,kneeY,side}=data;
  const knee=V(kneeX-hip.x,kneeY-hip.y,side*.351-hip.z),
    ankle=V(-.199-hip.x,.084-hip.y,side*.407-hip.z),cuff=ankle.clone().sub(sole.clone().sub(hip));
  const curve=new THREE.CatmullRomCurve3(legPts.map(p=>V(...p).sub(hip)),false,'centripetal'),
    length=curve.getLength(),rows=58,stations=Array.from({length:rows+1},(_,i)=>curve.getPointAt(i/rows)),
    tangents=Array.from({length:rows+1},(_,i)=>curve.getTangentAt(i/rows).normalize());
  const meshes=[],probeCells=new Map(),gradSteps=[],cuffGradSteps=[],q=V(0,0,0),a=V(0,0,0),b=V(0,0,0),axis=V(0,0,0),tan=V(0,0,0);
  // Project the small seam and leather pad to the same material station as
  // the loft rather than applying a discontinuous independently animated pad.
  function station(p){
    let best=Infinity,t=0;
    for(let k=0;k<rows;k++){
      a.copy(stations[k]);axis.copy(stations[k+1]).sub(a);
      const f=clamp(b.copy(p).sub(a).dot(axis)/Math.max(1e-9,axis.lengthSq()),0,1),dist=q.copy(a).addScaledVector(axis,f).distanceToSquared(p);
      if(dist<best){best=dist;t=(k+f)/rows;}
    }
    return t;
  }
  const kneeT=station(knee),kneeWeight=kneeReliefEnvelope(kneeT).w;
  for(const mesh of leg.children)if(mesh.isMesh){
    const g=mesh.geometry,pa=g.attributes.position,na=g.attributes.normal,uv=g.attributes.uv,
      P=pa.array.slice(),N=na.array.slice(),W=new Float32Array(pa.count),G=new Float32Array(pa.count*3),
      CW=enableCuff?new Float32Array(pa.count):null,CG=enableCuff?new Float32Array(pa.count*3):null,
      baseBox=g.boundingBox.clone(),baseSphere=g.boundingSphere.clone(),
      loftCount=mesh.name.endsWith(' cloth')?(g.index?(rows+1)*31:rows*30*6):0;
    for(let i=0;i<pa.count;i++){
      const j=i*3,p=q.fromArray(P,j);
      // station() uses q as scratch, so pass an independent stable point.
      const t=i<loftCount?uv.getY(i):station(V(...p.toArray())),profile=kneeReliefEnvelope(t),r=clamp(t*rows,0,rows),ri=Math.min(rows-1,Math.floor(r));
      tan.copy(tangents[ri]).lerp(tangents[ri+1],r-ri).normalize().multiplyScalar(profile.dw/length);
      W[i]=profile.w;tan.toArray(G,j);
      if(enableCuff){const c=calfCuffEnvelope(t);CW[i]=c.w;tan.copy(tangents[ri]).lerp(tangents[ri+1],r-ri).normalize().multiplyScalar(c.dw/length).toArray(CG,j);}
      if(profile.w>.16){
        p.fromArray(P,j);const key=Math.floor(p.x/.068)+','+Math.floor(p.y/.068)+','+Math.floor(p.z/.068),old=probeCells.get(key);
        if(!old||p.y<old.p.y)probeCells.set(key,{p:p.clone(),w:profile.w});
      }
    }
    pa.setUsage(THREE.DynamicDrawUsage);na.setUsage(THREE.DynamicDrawUsage);
    meshes.push({g,pa,na,P,N,W,G,CW,CG,baseBox,baseSphere});
  }
  // Sample the actual tangent envelope densely once; the per-pose Jacobian
  // safety cap requires only these 117 cheap dot products, not a vertex rescan.
  for(let i=0;i<=116;i++){
    const t=i/116,r=t*rows,ri=Math.min(rows-1,Math.floor(r));
    gradSteps.push(tangents[ri].clone().lerp(tangents[ri+1],r-ri).normalize().multiplyScalar(kneeReliefEnvelope(t).dw/length));
    if(enableCuff)cuffGradSteps.push(tangents[ri].clone().lerp(tangents[ri+1],r-ri).normalize().multiplyScalar(calfCuffEnvelope(t).dw/length));
  }
  const probes=[...probeCells.values()];
  data.relief={knee,ankle,cuff,kneeWeight,l1:knee.length(),l2:knee.distanceTo(ankle),meshes,probes,gradSteps,cuffGradSteps,
    gaps:new Float64Array(probes.length),world:V(0,0,0),up:V(0,0,0),disp:V(0,0,0),temp:V(0,0,0),inverse:new THREE.Matrix4(),
    time:0,lastTime:null,lift:0,active:false,lastDx:0,lastDy:0,lastDz:0,cuffActive:false,lastCx:0,lastCy:0,lastCz:0,cuffDisp:V(0,0,0),metrics:{active:false,bootChanged:false,kneeShift:0,ankleError:0}};
}
function reliefLengths(c,scale,dy){
  const k=c.temp.copy(c.knee).addScaledVector(c.up,dy*c.kneeWeight);
  return [k.length()*scale,k.distanceTo(c.ankle)*scale];
}
function reliefLegBounds(c,scale,cap){
  // The old uniformly scaled leg is retained as a baseline. Only a bounded
  // change in either link length is allowed around that actual pose. This is
  // an honest corrective deformation, not an exact-length two-bone IK solve.
  const lo=Math.max(.60,scale-.125),hi=Math.min(1.40,scale+.175);
  const ok=v=>{const [u,l]=reliefLengths(c,scale,v);return u/c.l1>=lo-1e-7&&u/c.l1<=hi+1e-7&&l/c.l2>=lo-1e-7&&l/c.l2<=hi+1e-7;};
  if(ok(cap))return {cap,lo,hi};
  let a=0,b=cap;for(let i=0;i<9;i++){const m=(a+b)*.5;if(ok(m))a=m;else b=m;}
  return {cap:a,lo,hi};
}
function commitKneeReliefOriginal(c,lift){
  const enabled=lift>1e-7;
  if(!enabled&&!c.active)return;
  const D=c.disp.copy(c.up).multiplyScalar(lift),dx=D.x,dy=D.y,dz=D.z;
  if(c.active===enabled&&dx===c.lastDx&&dy===c.lastDy&&dz===c.lastDz)return;
  c.lastDx=dx;c.lastDy=dy;c.lastDz=dz;
  for(const {g,pa,na,P,N,W,G,baseBox,baseSphere} of c.meshes){
    const out=pa.array,norm=na.array;
    if(enabled){
      for(let i=0;i<W.length;i++){
        const j=i*3,w=W[i];out[j]=P[j]+dx*w;out[j+1]=P[j+1]+dy*w;out[j+2]=P[j+2]+dz*w;
        // Rank-one deformation Jacobian I + displacement*gradient^T;
        // inverse-transpose rotates the existing cloth normals continually.
        const gx=G[j],gy=G[j+1],gz=G[j+2],nx=N[j],ny=N[j+1],nz=N[j+2];
        if(w===0&&gx===0&&gy===0&&gz===0){norm[j]=nx;norm[j+1]=ny;norm[j+2]=nz;continue;}
        const k=(dx*nx+dy*ny+dz*nz)/Math.max(.40,1+dx*gx+dy*gy+dz*gz),
          x=nx-k*gx,y=ny-k*gy,z=nz-k*gz,inv=1/Math.max(1e-8,Math.sqrt(x*x+y*y+z*z));
        norm[j]=x*inv;norm[j+1]=y*inv;norm[j+2]=z*inv;
      }
      // Convex displacement envelope: conservative bounds with no extra
      // full geometry scans. This does not add meshes or change indices.
      g.boundingBox.min.copy(baseBox.min).add(c.temp.set(Math.min(0,dx),Math.min(0,dy),Math.min(0,dz)));
      g.boundingBox.max.copy(baseBox.max).add(c.temp.set(Math.max(0,dx),Math.max(0,dy),Math.max(0,dz)));
      // Float32 vertex rounding can exceed the double-precision analytic
      // box at its exact extreme by tiny fractions of a millimetre. Keep a
      // conservative 2 micrometre culling margin, not a test tolerance.
      g.boundingBox.expandByScalar(.000002);
      g.boundingSphere.center.copy(baseSphere.center).addScaledVector(D,.5);
      g.boundingSphere.radius=baseSphere.radius+D.length()*.5+.000002;
    }else{out.set(P);norm.set(N);g.boundingBox.copy(baseBox);g.boundingSphere.copy(baseSphere);}
    pa.needsUpdate=na.needsUpdate=true;
  }
  c.active=enabled;
}
function commitKneeRelief(c,lift,cuffLift=0){
  if(cuffLift<=1e-7){
    if(c.cuffActive){c.active=true;c.lastDx=NaN;c.cuffActive=false;}
    commitKneeReliefOriginal(c,lift);return;
  }
  const enabled=lift>1e-7,D=c.disp.copy(c.up).multiplyScalar(lift),C=c.cuffDisp.copy(c.up).multiplyScalar(cuffLift),
    dx=D.x,dy=D.y,dz=D.z,cx=C.x,cy=C.y,cz=C.z;
  if(c.cuffActive&&c.active===enabled&&dx===c.lastDx&&dy===c.lastDy&&dz===c.lastDz&&cx===c.lastCx&&cy===c.lastCy&&cz===c.lastCz)return;
  c.lastDx=dx;c.lastDy=dy;c.lastDz=dz;c.lastCx=cx;c.lastCy=cy;c.lastCz=cz;
  for(const {g,pa,na,P,N,W,G,CW,CG,baseBox,baseSphere} of c.meshes){
    const out=pa.array,norm=na.array;
    for(let i=0;i<W.length;i++){
      const j=i*3,w=W[i],v=CW[i],gx=G[j],gy=G[j+1],gz=G[j+2],ax=CG[j],ay=CG[j+1],az=CG[j+2],nx=N[j],ny=N[j+1],nz=N[j+2];
      // Completely untouched knee/pad/hip region uses original SM061 math
      // byte-for-byte, including unchanged normals at zero weights.
      if(v===0&&ax===0&&ay===0&&az===0){
        if(!enabled){out[j]=P[j];out[j+1]=P[j+1];out[j+2]=P[j+2];norm[j]=nx;norm[j+1]=ny;norm[j+2]=nz;continue;}
        out[j]=P[j]+dx*w;out[j+1]=P[j+1]+dy*w;out[j+2]=P[j+2]+dz*w;
        if(w===0&&gx===0&&gy===0&&gz===0){norm[j]=nx;norm[j+1]=ny;norm[j+2]=nz;continue;}
        const k=(dx*nx+dy*ny+dz*nz)/Math.max(.40,1+dx*gx+dy*gy+dz*gz),x=nx-k*gx,y=ny-k*gy,z=nz-k*gz,
          inv=1/Math.max(1e-8,Math.sqrt(x*x+y*y+z*z));
        norm[j]=x*inv;norm[j+1]=y*inv;norm[j+2]=z*inv;continue;
      }
      out[j]=P[j]+dx*w+cx*v;out[j+1]=P[j+1]+dy*w+cy*v;out[j+2]=P[j+2]+dz*w+cz*v;
      const X=lift*gx+cuffLift*ax,Y=lift*gy+cuffLift*ay,Z=lift*gz+cuffLift*az;
      if(X===0&&Y===0&&Z===0){norm[j]=nx;norm[j+1]=ny;norm[j+2]=nz;continue;}
      const k=(c.up.x*nx+c.up.y*ny+c.up.z*nz)/Math.max(.40,1+c.up.x*X+c.up.y*Y+c.up.z*Z),
        x=nx-k*X,y=ny-k*Y,z=nz-k*Z,inv=1/Math.max(1e-8,Math.sqrt(x*x+y*y+z*z));
      norm[j]=x*inv;norm[j+1]=y*inv;norm[j+2]=z*inv;
    }
    g.boundingBox.min.copy(baseBox.min).add(c.temp.set(Math.min(0,dx)+Math.min(0,cx),Math.min(0,dy)+Math.min(0,cy),Math.min(0,dz)+Math.min(0,cz)));
    g.boundingBox.max.copy(baseBox.max).add(c.temp.set(Math.max(0,dx)+Math.max(0,cx),Math.max(0,dy)+Math.max(0,cy),Math.max(0,dz)+Math.max(0,cz)));
    g.boundingBox.expandByScalar(.000002);g.boundingSphere.center.copy(baseSphere.center).addScaledVector(D,.5).addScaledVector(C,.5);
    g.boundingSphere.radius=baseSphere.radius+(D.length()+C.length())*.5+.000002;pa.needsUpdate=na.needsUpdate=true;
  }
  c.active=enabled;c.cuffActive=true;
}
function refitKneeRelief(data,sample,contact,defer=false){
  const {leg,boot,rest}=data,c=data.relief,scale=leg.scale.x;
  if(!contact){
    c.lift=0;c.lastTime=null;if(!defer)commitKneeRelief(c,0);
    c.metrics={active:false,bootChanged:false,kneeShift:0,ankleError:0};return;
  }
  leg.updateWorldMatrix(true,false);
  // Inverse linear transform of world +Y converts a metre of vertical
  // relief into leg-local displacement with *zero* world X/Z motion.
  c.inverse.copy(leg.matrixWorld).invert();
  const e=c.inverse.elements;c.up.set(e[4],e[5],e[6]);
  let target=0,worst=Infinity,below=0,support=0,negativeGrad=0;
  for(const grad of c.gradSteps)negativeGrad=Math.min(negativeGrad,c.up.dot(grad));
  const jacCap=negativeGrad<0?(1-JACOBIAN_MIN)/-negativeGrad:KNEE_RELIEF_MAX,
    bounds=reliefLegBounds(c,scale,Math.min(KNEE_RELIEF_MAX,jacCap));
  // One true geometry sample per sparse original support vertex; because
  // the displacement is strictly world +Y, no pole search or repeated ray
  // sampling is needed. No new material penetration is deliberately created.
  for(let i=0;i<c.probes.length;i++){
    const probe=c.probes[i];c.world.copy(probe.p).applyMatrix4(leg.matrixWorld);const y=sample(c.world.x,c.world.z);
    const gap=y===null?Infinity:c.world.y-y;c.gaps[i]=gap;if(!Number.isFinite(gap))continue;
    support++;worst=Math.min(worst,gap);if(gap<-.02)below++;
    if(gap<-.012)target=Math.max(target,(-gap+.003)/probe.w);
  }
  target=Math.min(target,bounds.cap);
  const dt=c.lastTime===null?Infinity:c.time-c.lastTime;
  const lift=clamp(advanceKneeRelief(c.lift,target,dt),0,bounds.cap);
  c.lastTime=c.time;c.lift=lift;if(!defer)commitKneeRelief(c,lift);
  let afterWorst=Infinity,afterBelow=0;
  for(let i=0;i<c.probes.length;i++){const q=c.gaps[i]+c.probes[i].w*lift;afterWorst=Math.min(afterWorst,q);if(q<-.02)afterBelow++;}
  const [upperLength,lowerLength]=reliefLengths(c,scale,lift),
    ankleError=c.temp.copy(c.cuff).multiply(boot.scale).applyQuaternion(boot.quaternion).add(rest).distanceTo(c.ankle)*scale;
  c.metrics={active:lift>1e-7,bootChanged:false,kneeShift:c.kneeWeight*lift,ankleError,lift,target,cap:bounds.cap,
    upperLength,lowerLength,nominalUpper:c.l1,nominalLower:c.l2,lo:bounds.lo,hi:bounds.hi,jacobianMinimum:1+negativeGrad*lift,
    before:{leg:{worst,below,supported:support}},after:{leg:{worst:afterWorst,below:afterBelow,supported:support}}};
}

// SM064 R3: paired heel/ankle-cuff material motion around the REAL original
// sole cap support. Preserve both central cap faces and canonical foot pin,
// move the actual leather cuff torus and calf exit together in world +Y.
// No whole boot rotation, no changed physical contact or gameplay, no
// imagined claim that every old shell intersection can be eliminated.
const BOOT_HEEL_MAX=.068,BOOT_CUFF_MAX=.062,BOOT_JAC_MIN=.46,BOOT_JAC_MAX=2.15,BOOT_SLOPE_MAX=1.12;
const BOOT_HEEL_RISE=.48,BOOT_HEEL_RELEASE=.37,BOOT_CUFF_RISE=.52,BOOT_CUFF_RELEASE=.40;
function softLinearRamp(x){
  const t=clamp(x,0,1),e=.08,d=1-e;
  if(t<=0)return {w:0,d:0};if(t>=1)return {w:1,d:0};
  if(t<e)return {w:t*t/(2*e*d),d:t/(e*d)};
  if(t>1-e)return {w:1-(1-t)*(1-t)/(2*e*d),d:(1-t)/(e*d)};
  return {w:(t-e*.5)/d,d:1/d};
}
export function bootCuffEnvelope(x,y){
  // Existing actual central sole cap triangle min X=-.071327008; use the
  // previously tested affine rear hinge strictly aft of every real protected
  // cap vertex. Dark sole (Y<=.015) has identical top/bottom X displacement.
  const edge=.0713271,length=.167-edge,rear=clamp((-x-edge)/length,0,1),
    rx=rear<=0||rear>=1?0:-1/length;
  const h=softLinearRamp((y-.017)/(.081-.017)),hy=h.d/(.081-.017),
    a=softLinearRamp((x+.025)/(.118+.025)),ankle=1-a.w,ax=-a.d/(.118+.025);
  // All original torus cuff vertices y>=.081, x<=-.02556: cuff=1, heel=0,
  // every gradient zero. True rigid translation of the seam, not scaling.
  return {wh:rear*(1-h.w),wc:h.w*ankle,
    hx:rx*(1-h.w)||0,hy:-rear*hy||0,cx:h.w*ax||0,cy:hy*ankle||0};
}
export function advanceBootCuff(previous,target,dt,rise,release){
  if(!Number.isFinite(dt)||dt<0||dt>.36)return target;
  if(dt<=1e-7)return previous;
  return previous+clamp(target-previous,-release*dt,rise*dt);
}
export function calfCuffEnvelope(t){
  if(t<=.68)return {w:0,dw:0};if(t>=.94)return {w:1,dw:0};
  const q=(t-.68)/(.94-.68);return {w:q*q*(3-2*q),dw:6*q*(1-q)/(.94-.68)};
}
function setupBootCuffRelief(data){
  const {boot}=data,meshes=[],cells=new Map(),gradients=[],darkFaces=[],otherFaces=[],p=V(0,0,0),
    a=V(0,0,0),b=V(0,0,0),d=V(0,0,0),e1=V(0,0,0),e2=V(0,0,0),n=V(0,0,0),bh=V(0,0,0),bc=V(0,0,0);
  for(const mesh of boot.children)if(mesh.isMesh){
    const g=mesh.geometry,pa=g.attributes.position,na=g.attributes.normal,P=pa.array.slice(),N=na.array.slice(),
      WH=new Float32Array(pa.count),WC=new Float32Array(pa.count),HX=new Float32Array(pa.count),HY=new Float32Array(pa.count),
      CX=new Float32Array(pa.count),CY=new Float32Array(pa.count),baseBox=g.boundingBox.clone(),baseSphere=g.boundingSphere.clone();
    let affected=0;
    for(let i=0;i<pa.count;i++){
      p.fromArray(P,3*i);const q=bootCuffEnvelope(p.x,p.y);
      WH[i]=q.wh;WC[i]=q.wc;HX[i]=q.hx;HY[i]=q.hy;CX[i]=q.cx;CY[i]=q.cy;
      if(q.wh>0||q.wc>0)affected++;
      if(q.wh+q.wc>.14){
        const key=Math.floor(p.x/.027)+','+Math.floor(p.y/.023)+','+Math.floor(p.z/.023),old=cells.get(key);
        if(!old||p.y<old.p.y)cells.set(key,{p:p.clone(),wh:q.wh,wc:q.wc});
      }
    }
    if(affected===0)continue;
    pa.setUsage(THREE.DynamicDrawUsage);na.setUsage(THREE.DynamicDrawUsage);
    meshes.push({g,pa,na,P,N,WH,WC,HX,HY,CX,CY,baseBox,baseSphere});
    // Exact triangle response under a rank-one positive-Y displacement,
    // precomputed once. If old e1/e2 form normal n, new cross product is
    // n + up x (e2*d1 - e1*d2), where scalar d_j are vertex lift differences.
    // Avoid the earlier sliver sole triangles whose face normals jumped >70°.
    const ix=g.index?.array,count=ix?.length??pa.count,faces=mesh.name.endsWith(' dark')?darkFaces:otherFaces;
    for(let i=0;i+2<count;i+=3){
      const j=ix?ix[i]:i,k=ix?ix[i+1]:i+1,l=ix?ix[i+2]:i+2;
      a.fromArray(P,j*3);b.fromArray(P,k*3);d.fromArray(P,l*3);
      e1.copy(b).sub(a);e2.copy(d).sub(a);n.copy(e1).cross(e2);const area=n.length();if(area<=1e-7)continue;
      bh.copy(e2).multiplyScalar(WH[k]-WH[j]).addScaledVector(e1,-(WH[l]-WH[j])).multiplyScalar(1/area);
      bc.copy(e2).multiplyScalar(WC[k]-WC[j]).addScaledVector(e1,-(WC[l]-WC[j])).multiplyScalar(1/area);
      // Tiny bounded response faces cannot violate the strict guard; omit.
      if(bh.length()*BOOT_HEEL_MAX+bc.length()*BOOT_CUFF_MAX<.23)continue;
      n.multiplyScalar(1/area);faces.push(n.x,n.y,n.z,bh.x,bh.y,bh.z,bc.x,bc.y,bc.z);
    }
  }
  for(let i=0;i<=24;i++)for(let j=0;j<=24;j++){
    const q=bootCuffEnvelope(-.167+.322*i/24,-.023+.164*j/24);
    gradients.push(q.hx,q.hy,q.cx,q.cy);
  }
  data.bootCuff={meshes,probes:[...cells.values()],gradients:new Float32Array(gradients),darkFaces:new Float32Array(darkFaces),otherFaces:new Float32Array(otherFaces),
    world:V(0,0,0),up:V(0,0,0),temp:V(0,0,0),D:V(0,0,0),inverse:new THREE.Matrix4(),
    gaps:new Float64Array(cells.size),time:0,lastTime:null,H:0,C:0,active:false,lastHx:0,lastHy:0,lastHz:0,lastCx:0,lastCy:0,lastCz:0,
    metrics:{active:false,heelLift:0,cuffLift:0,maxRelief:0}};
}
function faceGuard(faces,up,H,C,dark){
  if(H===0&&C===0)return {ok:true,low:1,high:1,cos:1};
  let low=1,high=1,angle=1;
  const minRatio=.29,maxRatio=2.38,minCos=dark?.77:.65;
  for(let i=0;i<faces.length;i+=9){
    const nx=faces[i],ny=faces[i+1],nz=faces[i+2],
      x=H*faces[i+3]+C*faces[i+6],y=H*faces[i+4]+C*faces[i+7],z=H*faces[i+5]+C*faces[i+8],
      a=nx+up.y*z-up.z*y,b=ny+up.z*x-up.x*z,d=nz+up.x*y-up.y*x,
      ratio=Math.sqrt(a*a+b*b+d*d),cos=(a*nx+b*ny+d*nz)/Math.max(1e-8,ratio);
    low=Math.min(low,ratio);high=Math.max(high,ratio);angle=Math.min(angle,cos);
    if(ratio<minRatio||ratio>maxRatio||cos<minCos)return {ok:false,low,high,cos:angle};
  }
  return {ok:true,low,high,cos:angle};
}
function bootGradGuard(c,H,C){
  if(H===0&&C===0)return {ok:true,lo:1,hi:1,slope:0};
  let lo=1,hi=1,slope=0;const up=c.up,length=up.length();
  for(let i=0;i<c.gradients.length;i+=4){
    const gx=H*c.gradients[i]+C*c.gradients[i+2],gy=H*c.gradients[i+1]+C*c.gradients[i+3],
      dot=(up.x*gx+up.y*gy)*1.015,jac=1+dot;
    lo=Math.min(lo,jac);hi=Math.max(hi,jac);slope=Math.max(slope,length*Math.hypot(gx,gy)*1.015);
    if(lo<BOOT_JAC_MIN||hi>BOOT_JAC_MAX||slope>BOOT_SLOPE_MAX)return {ok:false,lo,hi,slope};
  }
  return {ok:true,lo,hi,slope};
}
function findSafeHeel(c,H){
  if(faceGuard(c.darkFaces,c.up,H,0,true).ok)return H;
  let a=0,b=H;for(let i=0;i<8;i++){const m=(a+b)*.5;if(faceGuard(c.darkFaces,c.up,m,0,true).ok)a=m;else b=m;}
  return a;
}
function guardCalfCuff(data,C){
  const c=data.relief,scale=data.leg.scale.x,limit=C,up=c.up;
  // Preserve the existing SM061 knee response and bound the adjacent calf
  // correction around its actual current solved knee, not a different pose.
  const k=c.knee.clone().addScaledVector(up,c.kneeWeight*c.lift),oldLower=k.distanceTo(c.ankle)*scale,oldRatio=oldLower/c.l2,
    lo=Math.max(.60,oldRatio-.14),hi=Math.min(1.4,oldRatio+.13);
  const ankle=c.temp;const ok=v=>{ankle.copy(c.ankle).addScaledVector(up,v);const ratio=ankle.distanceTo(k)*scale/c.l2;return ratio>=lo-1e-7&&ratio<=hi+1e-7;};
  // Joint radius envelope and rank-one gradient guard at the shared calf.
  for(let i=0;i<c.gradSteps.length;i++){
    const base=1+up.dot(c.gradSteps[i])*c.lift,slope=up.dot(c.cuffGradSteps[i]);
    if(slope<0)C=Math.min(C,Math.max(0,(base-.44)/-slope));
    else if(slope>0)C=Math.min(C,Math.max(0,(2.15-base)/slope));
  }
  C=clamp(C,0,limit);
  if(!ok(C)){let a=0,b=C;for(let i=0;i<8;i++){const m=(a+b)*.5;if(ok(m))a=m;else b=m;}C=a;}
  return {cap:C,oldLower,lo,hi};
}
function commitBootCuff(c,H,C){
  const enabled=H>1e-7||C>1e-7;if(!enabled&&!c.active)return;
  const hx=c.up.x*H,hy=c.up.y*H,hz=c.up.z*H,cx=c.up.x*C,cy=c.up.y*C,cz=c.up.z*C;
  if(c.active===enabled&&hx===c.lastHx&&hy===c.lastHy&&hz===c.lastHz&&cx===c.lastCx&&cy===c.lastCy&&cz===c.lastCz)return;
  c.lastHx=hx;c.lastHy=hy;c.lastHz=hz;c.lastCx=cx;c.lastCy=cy;c.lastCz=cz;
  const D=c.D.copy(c.up).multiplyScalar(Math.max(H,C));
  for(const {g,pa,na,P,N,WH,WC,HX,HY,CX,CY,baseBox,baseSphere} of c.meshes){
    const out=pa.array,norm=na.array;
    if(enabled){
      for(let i=0;i<WH.length;i++){
        const j=3*i,wh=WH[i],wc=WC[i],gx=H*HX[i]+C*CX[i],gy=H*HY[i]+C*CY[i],nx=N[j],ny=N[j+1],nz=N[j+2];
        out[j]=P[j]+hx*wh+cx*wc;out[j+1]=P[j+1]+hy*wh+cy*wc;out[j+2]=P[j+2]+hz*wh+cz*wc;
        if(gx===0&&gy===0){norm[j]=nx;norm[j+1]=ny;norm[j+2]=nz;continue;}
        const k=(c.up.x*nx+c.up.y*ny+c.up.z*nz)/Math.max(.40,1+c.up.x*gx+c.up.y*gy),a=nx-k*gx,b=ny-k*gy,d=nz,
          inv=1/Math.max(1e-8,Math.sqrt(a*a+b*b+d*d));norm[j]=a*inv;norm[j+1]=b*inv;norm[j+2]=d*inv;
      }
      g.boundingBox.min.copy(baseBox.min).add(c.temp.set(Math.min(0,D.x),Math.min(0,D.y),Math.min(0,D.z)));
      g.boundingBox.max.copy(baseBox.max).add(c.temp.set(Math.max(0,D.x),Math.max(0,D.y),Math.max(0,D.z)));
      g.boundingBox.expandByScalar(.000002);g.boundingSphere.center.copy(baseSphere.center).addScaledVector(D,.5);g.boundingSphere.radius=baseSphere.radius+D.length()*.5+.000002;
    }else{out.set(P);norm.set(N);g.boundingBox.copy(baseBox);g.boundingSphere.copy(baseSphere);}
    pa.needsUpdate=na.needsUpdate=true;
  }
  c.active=enabled;
}
function refitBootCuffRelief(data,sample,contact){
  const c=data.bootCuff,{boot}=data;
  if(!contact){c.H=c.C=0;c.lastTime=null;commitBootCuff(c,0,0);c.metrics={active:false,heelLift:0,cuffLift:0,maxRelief:0};return 0;}
  boot.updateWorldMatrix(true,false);c.inverse.copy(boot.matrixWorld).invert();const e=c.inverse.elements;c.up.set(e[4],e[5],e[6]);
  let targetH=0,targetC=0,worst=Infinity,below=0,deep=0,support=0;
  for(let i=0;i<c.probes.length;i++){
    const q=c.probes[i];c.world.copy(q.p).applyMatrix4(boot.matrixWorld);const y=sample(c.world.x,c.world.z),gap=y===null?Infinity:c.world.y-y;c.gaps[i]=gap;
    if(!Number.isFinite(gap))continue;
    support++;worst=Math.min(worst,gap);below+=gap<-.02;deep+=gap<-.06;
    if(gap<-.012){const need=(-gap+.003)/Math.max(.025,q.wh*q.wh+q.wc*q.wc);targetH=Math.max(targetH,need*q.wh);targetC=Math.max(targetC,need*q.wc);}
  }
  if(targetH===0&&targetC===0&&c.H===0&&c.C===0){
    // Already safe, no expensive pose/face search or vertex upload.
    c.lastTime=c.time;const leg=data.relief;
    c.metrics={active:false,heelLift:0,cuffLift:0,maxRelief:0,targetH:0,targetC:0,
      oldLower:leg.metrics.lowerLength,actualLower:leg.metrics.lowerLength,nominalLower:leg.l2,
      gradient:{ok:true,lo:1,hi:1,slope:0},soleFaces:{ok:true,low:1,high:1,cos:1},upperFaces:{ok:true,low:1,high:1,cos:1},
      before:{worst,below,deep,supported:support},after:{worst,below,deep,supported:support}};return 0;
  }
  const calf=guardCalfCuff(data,BOOT_CUFF_MAX),dt=c.lastTime===null?Infinity:c.time-c.lastTime;
  targetH=Math.min(targetH,BOOT_HEEL_MAX);targetC=Math.min(targetC,calf.cap);
  let H=clamp(advanceBootCuff(c.H,targetH,dt,BOOT_HEEL_RISE,BOOT_HEEL_RELEASE),0,BOOT_HEEL_MAX),
    C=clamp(advanceBootCuff(c.C,targetC,dt,BOOT_CUFF_RISE,BOOT_CUFF_RELEASE),0,calf.cap);
  H=findSafeHeel(c,H);
  // The raised ankle cannot stretch way above its lifted heel, and the
  // rear heel must not compress far into the fixed upper boot. Bound the
  // differential while the true center sole cap remains stationary.
  C=Math.min(C,H*.82+.036);H=Math.min(H,(C+.035)/.82);
  const good=(h,v)=>bootGradGuard(c,h,v).ok&&faceGuard(c.otherFaces,c.up,h,v,false).ok;
  if(!good(H,C)){let a=0,b=1;for(let i=0;i<8;i++){const m=(a+b)*.5;if(good(H*m,C*m))a=m;else b=m;}H*=a;C*=a;}
  c.H=H;c.C=C;c.lastTime=c.time;commitBootCuff(c,H,C);
  let afterWorst=Infinity,afterBelow=0,afterDeep=0;
  for(let i=0;i<c.probes.length;i++){const q=c.probes[i],gap=c.gaps[i]+q.wh*H+q.wc*C;afterWorst=Math.min(afterWorst,gap);afterBelow+=gap<-.02;afterDeep+=gap<-.06;}
  const leg=data.relief,K=leg.temp.copy(leg.knee).addScaledVector(leg.up,leg.kneeWeight*leg.lift),actualLower=leg.ankle.clone().addScaledVector(leg.up,C).distanceTo(K)*data.leg.scale.x;
  c.metrics={active:c.active,heelLift:H,cuffLift:C,maxRelief:Math.max(H,C),targetH,targetC,calfCap:calf.cap,oldLower:calf.oldLower,actualLower,nominalLower:leg.l2,
    calfLo:calf.lo,calfHi:calf.hi,gradient:bootGradGuard(c,H,C),soleFaces:faceGuard(c.darkFaces,c.up,H,0,true),upperFaces:faceGuard(c.otherFaces,c.up,H,C,false),
    before:{worst,below,deep,supported:support},after:{worst:afterWorst,below:afterBelow,deep:afterDeep,supported:support}};
  return C;
}

export function createRiderV3({indexedGeometry=true,motionRefined=true,fineModel=true,tailoredApparel=true,reactiveInertia=true,shellClearance=true,bootClearance=true}={}){
  const solveBootShell=bootClearance&&shellClearance&&fineModel&&tailoredApparel&&motionRefined;
  const solveKneeShell=shellClearance&&fineModel&&tailoredApparel&&motionRefined;
  const fit=fineModel&&tailoredApparel,inertial=fit&&motionRefined&&reactiveInertia;
  const group=new THREE.Group();group.name='Original desert rider v3';
  const texturesA=texturePack('cloth'),texturesB=texturePack('leather',384);
  const cloth=new THREE.MeshStandardMaterial({name:'Weathered woven cloth',color:0xffffff,vertexColors:true,...texturesA,normalScale:new THREE.Vector2(fit?.84:.72,fit?.84:.72),roughness:fit?.96:.94,metalness:0,side:THREE.DoubleSide,emissive:0x817261,emissiveIntensity:.070});
  const leather=new THREE.MeshStandardMaterial({name:'Dusty worn leather',color:0xffffff,vertexColors:true,...texturesB,normalScale:new THREE.Vector2(fit?.43:.47,fit?.43:.47),roughness:fit?.75:.83,metalness:0,side:THREE.DoubleSide,emissive:0x675844,emissiveIntensity:.035});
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
  let torsoPivot=null,torsoFrame=null,inertiaTorso=null,inertiaCoat=null;
  if(motionRefined){
    torsoPivot=newPart('Pelvic balance hinge',[-.025,.517,0],fixed);
    torsoFrame=newPart('Balanced upper body',[.025,-.517,0],torsoPivot);
  }
  function collect(target,g,material,color,position=[0,0,0],scale=[1,1,1],quaternion=null,worldY=0){
    const loadBearing=g.userData.loadedHarness===true,utility=g.userData.utilityPouch===true;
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
      if(loadBearing){
        const u=g.attributes.uv.getX(i);wear*=.96+.10*clamp((.095-Math.min(u,1-u))/.095,0,1);
      }
      if(utility){const t=g.attributes.uv.getY(i);wear*=1-.075*Math.exp(-Math.pow((t-.73)/.045,2));}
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
        const eye=Math.exp(-Math.pow((y-(1.073+.055*z))/(fit?.0068:.009),2));
        const fabric=fit?.90+.10*Math.sin((y-.94)*57+z*21):.88+.12*Math.sin((y-.94)*66+z*16);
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
  collect(fixed,torsoLoft(fineModel,fit),'cloth',fit?0x77736a:fineModel?0x817d71:0x968c79);
  sphere(fixed,[-.01,.49,0],fit?[.134,.122,.172]:[.143,.125,.182],'cloth',fineModel?0x615e55:0x645d50);
  collect(fixed,hoodGeo(fineModel,fit),'cloth',fit?0x938c7f:fineModel?0x928b7d:0x9c917e);
  // A second loosely wrapped cloth flap around the rear hood, thin and asymmetric.
  const hp=[],hu=[],hi=[],hn=36,hm=13;
  for(let i=0;i<=hn;i++)for(let j=0;j<=hm;j++){
    const a=.65+i/hn*(TAU-1.3),t=j/hm,rr=.130+.006*Math.sin(a*3+t*4)+.006*Math.sin(t*TAU+.6*a);
    if(fineModel){
      const v=hoodOverlapPoint(i/hn,t,fit);hp.push(v.x,v.y,v.z);
    }else hp.push(.104+Math.cos(a)*rr,1.078-t*.155+.009*Math.sin(a*3+t*5),Math.sin(a)*rr);
    hu.push(i/hn,t);
  }
  for(let i=0;i<hn;i++)for(let j=0;j<hm;j++){const a=i*(hm+1)+j,b=a+1,c=a+hm+1,d=c+1;if(fineModel)hi.push(a,b,c,b,d,c);else hi.push(a,c,b,b,c,d);}
  const wrapG=new THREE.BufferGeometry();wrapG.setAttribute('position',new THREE.Float32BufferAttribute(hp,3));wrapG.setAttribute('uv',new THREE.Float32BufferAttribute(hu,2));wrapG.setIndex(hi);wrapG.computeVertexNormals();collect(fixed,wrapG,'cloth',fit?0x827b6f:fineModel?0x777165:0x8e8270);
  if(fineModel)collect(fixed,wrappedFace(fit),'dark',fit?0x746b5b:0x665f52);
  else sphere(fixed,[.175,1.045,0],[.064,.103,.105],'dark',0x3c3a33); // shaded face, only front visible
  if(fineModel){
    collect(fixed,scarfCowl(fit),'cloth',fit?0x777165:0x837c70);
    const seam=Array.from({length:9},(_,i)=>{
      const t=i/8,v=hoodOverlapPoint(t,.12,fit);return v.toArray();
    });
    tube(fixed,seam,fit?.0019:.0035,'cloth',fit?0x898477:0x837e72);
  }else{
    for(let i=0;i<4;i++)ring(fixed,[.044,.932-i*.023,0],.108+i*.012,.016,'cloth',i%2?0x807666:0x615b50,[.82,1,1.05]);
    tube(fixed,[[.043,1.206,0],[-.024,1.174,0],[-.035,1.097,0],[-.029,1.012,0],[.006,.936,0]],.006,'cloth',0x4e493f);
  }
  // Preserve exact old clothing in the diagnostic mode.
  if(!fit)for(const side of [-1,1]){
    tube(fixed,[[-.055,.86,side*.191],[-.121,.795,side*.15],[-.151,.716,side*.11],[-.147,.636,side*.10],[-.132,.565,side*.12]],.007,'cloth',0x4e4b40);
    softStrap(fixed,[[-.095,.869,side*.157],[-.143,.792,side*.159],[-.151,.724,side*.131],[-.151,.647,side*.095],[-.132,.555,side*.123]],.034,fineModel?0x4d4940:0x51483b);
    // Strap disappears beneath gathered shoulder fabric rather than ending in a rigid plate.
    collect(fixed,sweep([[.022,.873,side*.140],[-.041,.856,side*.186],[-.094,.821,side*.18]],[[.054,.053],[.058,.047],[.028,.038]],{segments:24,sides:20,fold:.07,frequency:3.7,taperEnds:true,tailored:fineModel}),'cloth',fineModel?0x756f62:0x746b5b);
  }
  if(fit){
    for(const side of [-1,1])collect(fixed,fittedHarness(side),'leather',0x4e4437);
    collect(fixed,flatCinch(),'leather',0x554a3b,[-.02,.533,0],[.79,1,1.12]);
    collect(fixed,openBuckle(),'metal',0x817461,[-.169,.537,0]);
  }else{
    ring(fixed,[-.02,.533,0],.175,.022,'leather',0x493f32,[.79,1,1.12]);
    rounded(fixed,[-.174,.537,0],[.043,.064,.088],.009,'metal',0x807362);
  }
  // Worn satchels and small stitched closures, independently shaded.
  for(const side of [-1,1]){
    if(fit)collect(fixed,sewnUtility(side),'leather',side<0?0x655744:0x5b5040);
    else{
      rounded(fixed,[-.11,.508,side*.19],[.13,.115,.092],.024,'leather',0x5b5040);
      rounded(fixed,[-.171,.556,side*.19],[.028,.048,.094],.01,'cloth',0x6d614e);
      tube(fixed,[[-.195,.549,side*.243],[-.209,.517,side*.244],[-.198,.476,side*.239]],.004,'cloth',0x8e8068);
    }
    // Natural bent leg profile from hip through knee and calf to ankle, continuously lofted.
    const leg=newPart('Anchored leg '+side,[0,0,0],fixed);
    const hip=V(-.025,.517,side*.133),sole=V(-.12,.002,side*.407);
    const boot=newPart('Boot articulation '+side,[0,0,0],leg);
    const kneeX=motionRefined?.220:.189,kneeY=motionRefined?.276:.252;
    const legPts=[[-.025,.517,side*.133],[.061,.415,side*.237],[kneeX,kneeY,side*.351],[.067,.159,side*.379],[-.199,.084,side*.407]];
    legs.push({leg,boot,side,hip,sole,rest:sole.clone().sub(hip),legPts,kneeX,kneeY});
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
    const g=panel(side,true,fit);g.translate(0,-(motionRefined?.882:.57),0);const flap=newPart('Free coat tail '+side,[0,0,0],upper);tails.push({flap,side});collect(flap,g,'cloth',fineModel?(side<0?0x858176:0x78746a):(side<0?0x968a76:0x887c6a));
    if(!fit)tube(fixed,[[-.14,.575,side*.18],[-.23,.48,side*.225],[-.30,.415,side*.237]],.005,'cloth',0x514b40);
  }
  for(const side of [-1,1]){
    const shoulder=[.035,.843,side*.193],arm=newPart('Articulated hook arm '+side,shoulder);const armData={arm,side,tool:null,contact:null,shoulderRest:V(...shoulder)};arms.push(armData);
    const local=p=>[p[0]-shoulder[0],p[1]-shoulder[1],p[2]-shoulder[2]];
    const elbowZ=motionRefined?.39:.47;
    // Pull the elbow closer to the ribs; the wrist/grip are unchanged in the
    // rest pose, retaining the same reach to the worm.
    const armPts=[[.035,.843,side*.193],[.066,.797,side*(motionRefined?.275:.305)],[.155,.684,side*elbowZ],[.297,.742,side*(motionRefined?.53:.565)],[.462,.799,side*.647]].map(local);
    armData.elbow=V(...local([.153,.686,side*elbowZ]));
    const oldSleeveProfile=fineModel?[[.064,.061],[.059,.056],[.053,.048],[.046,.042],[.033,.036]]:[[.071,.068],[.064,.062],[.057,.055],[.051,.047],[.033,.036]];
    const oldSleeveOptions={segments:56,sides:28,fold:fineModel?.074:.10,frequency:fineModel?4.7:7.2,phase:side,tailored:fineModel};
    const sleeveG=sweep(armPts,oldSleeveProfile,oldSleeveOptions);
    if(fit){
      // Sculpt the shoulder/upper sleeve and retain the approved exact
      // lower forearm/cuff shape beside the living shell during emergence.
      const sculpt=sweep(armPts,[[.065,.058],[.055,.052],[.049,.047],[.044,.040],[.033,.036]],{...oldSleeveOptions,frequency:3.7,workwear:true});
      const p=sleeveG.attributes.position,q=sculpt.attributes.position,uv=sleeveG.attributes.uv;
      for(let i=0;i<p.count;i++){
        const t=uv.getY(i);if(t>=.48)continue;
        const v=1-t/.48,w=v*v*(3-2*v);
        p.setXYZ(i,mix(p.getX(i),q.getX(i),w),mix(p.getY(i),q.getY(i),w),mix(p.getZ(i),q.getZ(i),w));
      }
      sculpt.dispose();sleeveG.computeVertexNormals();smoothRim(sleeveG,56,28);
    }
    collect(arm,sleeveG,'cloth',fit?0x827a6e:fineModel?0x80796e:0x908675);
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
  for(const data of legs){
    const {leg,boot,hip,sole,rest}=data;
    for(const part of leg.children)if(part.isMesh){
      part.geometry.translate(-hip.x,-hip.y,-hip.z);
      part.geometry.computeBoundingBox();part.geometry.computeBoundingSphere();
    }
    leg.position.copy(hip);
    for(const part of boot.children)if(part.isMesh){
      part.geometry.translate(-sole.x,-sole.y,-sole.z);part.geometry.computeBoundingBox();part.geometry.computeBoundingSphere();
    }
    boot.position.copy(rest);
    if(solveKneeShell)setupKneeRelief(data,solveBootShell);
    if(solveBootShell)setupBootCuffRelief(data);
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
      let influence=null,affected=null;
      if(inertial){
        const active=[],hand=tool.position,e=elbow,seg=hand.clone().sub(e),le=e.lengthSq(),lf=seg.lengthSq(),length1=Math.sqrt(le),length2=Math.sqrt(lf),total=length1+length2,isCloth=mesh.material===materials.cloth;
        influence=new Float32Array(p.count*2);
        for(let k=0;k<p.count;k++){
          pos.fromArray(baseP,k*3);if(!isCloth&&pos.distanceToSquared(e)>.09*.09)continue;
          const u=clamp(pos.dot(e)/le,0,1),v=clamp(pos.clone().sub(e).dot(seg)/lf,0,1);
          const distU=pos.distanceToSquared(e.clone().multiplyScalar(u)),distF=pos.distanceToSquared(e.clone().addScaledVector(seg,v));
          const t=distU<=distF?u*length1/total:(length1+v*length2)/total,blend=easing(.32,.54,t),wrist=easing(.66,.88,t);
          influence[k*2]=1-blend;influence[k*2+1]=blend*(1-wrist);
          // Wrist, gloves and fingers, cuff and actual hook shaft remain
          // exact. Only the connected sleeve and small elbow pad bend.
          if(t>=.88){influence[k*2]=0;influence[k*2+1]=0;}
          if(influence[k*2]+influence[k*2+1]>1e-6)active.push(k);
        }affected=new Uint32Array(active);
        candidateBox.expandByScalar(.19);
      }
      g.boundingBox.copy(candidateBox);candidateBox.getBoundingSphere(g.boundingSphere);
      p.setUsage(THREE.DynamicDrawUsage);a.setUsage(THREE.DynamicDrawUsage);
      data.flexMeshes.push({p,a,baseP,baseN,deltaP,deltaN,influence,affected});
    }
    data.restGrip=tool.position.clone();
    data.flexGrip=data.restGrip.clone().sub(elbow).applyQuaternion(q).add(elbow);
    data.flex=-1;data.inertiaDirty=false;
    if(inertial)data.inertia={shoulder:V(0,0,0),elbow:V(0,0,0),qArm:new THREE.Quaternion(),upperQ:new THREE.Quaternion(),foreQ:new THREE.Quaternion(),ua:V(0,0,0),ub:V(0,0,0),fa:V(0,0,0),fb:V(0,0,0),offsetU:V(0,0,0),offsetF:V(0,0,0),mU:new THREE.Matrix4(),mF:new THREE.Matrix4(),scratch:{axis:V(0,0,0),pole:V(0,0,0),a:V(0,0,0),b:V(0,0,0)}};
  }
  function flexArm(data,amount){
    if(Math.abs(data.flex-amount)<1e-5&&!data.inertiaDirty)return;
    data.inertiaDirty=false;
    data.flex=amount;
    for(const {p,a,baseP,baseN,deltaP,deltaN} of data.flexMeshes){
      const pp=p.array,nn=a.array;
      for(let j=0;j<pp.length;j++){pp[j]=baseP[j]+deltaP[j]*amount;nn[j]=baseN[j]+deltaN[j]*amount;}
      p.needsUpdate=a.needsUpdate=true;
    }
    data.tool.position.copy(data.restGrip).lerp(data.flexGrip,amount);
  }
  const inertiaOrigin=V(-.025,.517,0),inertiaEuler=new THREE.Euler(0,0,0,'YXZ'),inertiaQ=new THREE.Quaternion(),inertiaOffset=V(0,0,0);
  const motionDriver=inertial?createRiderInertiaDriver():null;
  let inertiaMetrics={active:false,weight:0,pitch:0,roll:0,yaw:0,down:0,shoulder:[0,0],elbow:[0,0]};
  function chooseInertia(pose,weight){
    inertiaEuler.set(pose.roll*weight,pose.yaw*weight,pose.pitch*weight,'YXZ');inertiaQ.setFromEuler(inertiaEuler);
    inertiaOffset.set(pose.forward*weight,-pose.down*weight,0);
    for(const d of arms){
      const b=d.inertia;b.qArm.copy(d.arm.quaternion).invert();
      b.shoulder.copy(d.shoulderRest).sub(inertiaOrigin).applyQuaternion(inertiaQ).add(inertiaOrigin).add(inertiaOffset).sub(d.shoulderRest).applyQuaternion(b.qArm);
      if(!solveInertialElbow(b.shoulder,d.elbow,d.tool.position,pose.elbowPole*d.side*weight,b.elbow,b.scratch))return false;
    }return true;
  }
  function deformInertialSleeve(d){
    const b=d.inertia,oldE=d.elbow,grip=d.tool.position;
    b.ua.copy(oldE).normalize();b.ub.copy(b.elbow).sub(b.shoulder).normalize();b.fa.copy(grip).sub(oldE).normalize();b.fb.copy(grip).sub(b.elbow).normalize();
    b.upperQ.setFromUnitVectors(b.ua,b.ub);b.foreQ.setFromUnitVectors(b.fa,b.fb);
    b.offsetU.copy(b.shoulder);b.offsetF.copy(oldE).applyQuaternion(b.foreQ).negate().add(b.elbow);
    b.mU.makeRotationFromQuaternion(b.upperQ);b.mF.makeRotationFromQuaternion(b.foreQ);
    const U=b.mU.elements,F=b.mF.elements,ou=b.offsetU,of=b.offsetF;
    for(const {p,a,influence,affected} of d.flexMeshes){
      if(!affected||!affected.length)continue;const pp=p.array,nn=a.array;
      for(let k=0;k<affected.length;k++){
        const i=affected[k],wu=influence[i*2],wf=influence[i*2+1],j=i*3,x=pp[j],y=pp[j+1],z=pp[j+2],nx=nn[j],ny=nn[j+1],nz=nn[j+2];
        let px=x,py=y,pz=z,ox=nx,oy=ny,oz=nz;
        if(wu>1e-6){
          px+=wu*(U[0]*x+U[4]*y+U[8]*z+ou.x-x);py+=wu*(U[1]*x+U[5]*y+U[9]*z+ou.y-y);pz+=wu*(U[2]*x+U[6]*y+U[10]*z+ou.z-z);
          ox+=wu*(U[0]*nx+U[4]*ny+U[8]*nz-nx);oy+=wu*(U[1]*nx+U[5]*ny+U[9]*nz-ny);oz+=wu*(U[2]*nx+U[6]*ny+U[10]*nz-nz);
        }
        if(wf>1e-6){
          px+=wf*(F[0]*x+F[4]*y+F[8]*z+of.x-x);py+=wf*(F[1]*x+F[5]*y+F[9]*z+of.y-y);pz+=wf*(F[2]*x+F[6]*y+F[10]*z+of.z-z);
          ox+=wf*(F[0]*nx+F[4]*ny+F[8]*nz-nx);oy+=wf*(F[1]*nx+F[5]*ny+F[9]*nz-ny);oz+=wf*(F[2]*nx+F[6]*ny+F[10]*nz-nz);
        }
        pp[j]=px;pp[j+1]=py;pp[j+2]=pz;const inv=1/Math.sqrt(Math.max(1e-16,ox*ox+oy*oy+oz*oz));
        nn[j]=ox*inv;nn[j+1]=oy*inv;nn[j+2]=oz*inv;
      }p.needsUpdate=a.needsUpdate=true;
    }d.inertiaDirty=true;
  }
  function applyInertia(pose){
    let weight=1;
    if(!chooseInertia(pose,1)){
      let lo=0,hi=1;for(let i=0;i<8;i++){const m=(lo+hi)*.5;if(chooseInertia(pose,m))lo=m;else hi=m;}weight=lo;
      if(!chooseInertia(pose,weight)){weight=0;inertiaQ.identity();inertiaOffset.set(0,0,0);}
    }
    for(const o of [inertiaTorso,inertiaCoat]){o.position.copy(inertiaOrigin).add(inertiaOffset);o.quaternion.copy(inertiaQ);}
    const shoulder=[],elbow=[];
    for(const d of arms){
      if(weight>0&&pose.dry>1e-6){deformInertialSleeve(d);shoulder.push(d.inertia.shoulder.length());elbow.push(d.inertia.elbow.distanceTo(d.elbow));}
      else{shoulder.push(0);elbow.push(0);}
    }
    inertiaMetrics={active:weight>0&&pose.dry>1e-6,weight,pitch:pose.pitch*weight,roll:pose.roll*weight,yaw:pose.yaw*weight,down:pose.down*weight,forward:pose.forward*weight,shoulder,elbow,acceleration:pose.acceleration,turnRate:pose.turnRate,impact:pose.impact};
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
  function bendTail(data,time,wind,lean,inertialPose=null,poseWeight=1){
    const {g,p,base,w,waveA,waveB,indexed,map}=data.cloth,s=Math.sin(time*8.5+data.side*.9),c=Math.cos(time*8.5+data.side*.9);
    const arr=p.array;
    let trail=0,lagLift=0,lagSide=0;
    if(inertialPose){
      // A free hem trails a thrust and swings opposite a turning change.
      // Braking/landing raises the trailing hem rather than dragging it
      // through the saddle. Existing traveling wave and fixed seam persist.
      const act=inertialPose.dry*poseWeight,thrust=clamp(inertialPose.acceleration/21,0,1),brake=clamp(-inertialPose.acceleration/21,0,1),turnLag=clamp(inertialPose.turnRate/3,-1,1);
      trail=act*(.021*inertialPose.load+.034*thrust-.020*brake);
      lagLift=act*(.030*brake+.020*inertialPose.impact+.017*inertialPose.arc+.04*Math.max(0,inertialPose.pitch));
      lagSide=act*(-.035*turnLag-.018*inertialPose.roll/.226+data.side*.008*Math.abs(turnLag));
    }
    for(let k=0;k<p.count;k++){
      const j=k*3,flap=.052*(waveA[k]*c+waveB[k]*s);
      if(inertialPose){
        arr[j]=base[j]-.115*wind*w[k]+flap-trail*w[k];
        arr[j+1]=base[j+1]+.042*wind*w[k]+.23*flap+lagLift*w[k];
        arr[j+2]=base[j+2]+(.082*lean+data.side*.025*wind)*w[k]+.35*flap+lagSide*w[k];
      }else{
        arr[j]=base[j]-.115*wind*w[k]+flap;
        arr[j+1]=base[j+1]+.042*wind*w[k]+.23*flap;
        arr[j+2]=base[j+2]+(.082*lean+data.side*.025*wind)*w[k]+.35*flap;
      }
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
    if(inertial){
      inertiaTorso=new THREE.Group();inertiaTorso.name='Visual inertial load pelvis';inertiaTorso.position.copy(inertiaOrigin);
      const bodyFrame=new THREE.Group();bodyFrame.position.copy(inertiaOrigin).negate();inertiaTorso.add(bodyFrame);torsoFrame.add(inertiaTorso);
      for(const mesh of fixed.children.slice())if(mesh.isMesh)bodyFrame.add(mesh);
      // Canonical arm group, grip and tool parent matrices still use the
      // approved V8.8 pivot. Skin only the changed sleeve above the wrist.
      for(const arm of arms){torsoFrame.add(arm.arm);setupArmFlex(arm);}
      inertiaCoat=new THREE.Group();inertiaCoat.name='Visual inertial coat pelvis';inertiaCoat.position.copy(inertiaOrigin);
      const coatFrame=new THREE.Group();coatFrame.position.copy(inertiaOrigin).negate();inertiaCoat.add(coatFrame);torsoFrame.add(inertiaCoat);coatFrame.add(upper);
    }else{
      for(const mesh of fixed.children.slice())if(mesh.isMesh)torsoFrame.add(mesh);
      for(const arm of arms){torsoFrame.add(arm.arm);setupArmFlex(arm);}
      torsoFrame.add(upper);
    }
    for(const tail of tails)prepareTail(tail);
  }
  function update({bank=0,time=0,drifting=false,airborne=false,boosting=false,diving=false,speed=null,turnIntent=0,jumping=false,jumpProgress=0,jumpHeight=0,verticalSpeed=0,mountDepth=0}={}){
    if(solveKneeShell)for(const data of legs)data.relief.time=Number.isFinite(time)?time:0;
    if(solveBootShell)for(const data of legs)data.bootCuff.time=Number.isFinite(time)?time:0;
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
      let inertiaPose=null;if(inertial){inertiaPose=motionDriver.update({bank,time,boosting,airborne,diving,speed,turnIntent,jumping,jumpProgress,jumpHeight,verticalSpeed,mountDepth});applyInertia(inertiaPose);}
      for(const tail of tails){tail.flap.rotation.set(0,0,0);bendTail(tail,time,.22+.78*push,lean,inertiaPose?.dry>1e-6?inertiaPose:null,inertiaMetrics.weight);}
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
    for(const data of legs){
      const {leg,boot,side,hip,rest}=data;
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
      if(solveKneeShell)refitKneeRelief(data,sample,best,solveBootShell);
      if(solveBootShell){const C=refitBootCuffRelief(data,sample,best);commitKneeRelief(data.relief,data.relief.lift,C);}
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
  return {group,update,anchorToWorm,dispose,getRiderMetrics,getInertiaMetrics:()=>({...inertiaMetrics,shoulder:inertiaMetrics.shoulder.slice(),elbow:inertiaMetrics.elbow.slice()}),getLegClearanceMetrics:()=>legs.map(d=>({side:d.side,...(d.relief?.metrics??{active:false,bootChanged:false,kneeShift:0,ankleError:0})})),getBootClearanceMetrics:()=>legs.map(d=>({side:d.side,...(d.bootCuff?.metrics??{active:false,heelLift:0,cuffLift:0,maxRelief:0})}))};
}
