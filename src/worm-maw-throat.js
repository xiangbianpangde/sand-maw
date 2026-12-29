import * as THREE from 'three';

// Replace the former pitch-black flat disk with a sealed, inward muscular
// cup. The existing cuff, shell and twelve teeth are not altered. Every
// new point is behind the former disk, whose exact 24-sided outer seal
// remains at x=0, radius .657 (the mouth's existing +.73 head transform).
// Two folded muscle shelves recede to a deep dark core; matte dry brown
// local albedo and real normals, no glow, extra draw, map or shader.
export const MAW_THROAT_SEGMENTS=24;
const TAU=Math.PI*2;
const edge=new THREE.Color(0x503d30), middleValley=new THREE.Color(0x46352b),middleCrest=new THREE.Color(0x917459);
const innerValley=new THREE.Color(0x2d2019),innerCrest=new THREE.Color(0x5c4534),core=new THREE.Color(0x23170f);
export function createMawInnerThroatGeometry(){
 const pos=[],colors=[],index=[];
 function add(x,y,z,c){pos.push(x,y,z);colors.push(c.r,c.g,c.b);}
 const N=MAW_THROAT_SEGMENTS;
 for(let ring=0;ring<3;ring++){
  for(let j=0;j<N;j++){
   // Exact same angular phase as CircleGeometry rotated about Y.
   const phi=j/N*TAU-Math.PI/2;
   const low=Math.sin(phi*3+.64),torsion=.38*low+.23*Math.sin(phi*5-1.3);
   const lobe=.5+.5*Math.cos(phi*6+torsion);
   const asym=.5+.5*Math.sin(phi*2+.25);
   const ridge=lobe*lobe;
   let x=0,r=.657,c=edge;
   if(ring===1){
    x=-.137+.064*(ridge-.5)+.014*low;
    r=.453+.054*(ridge-.5)+.018*low;
    c=middleValley.clone().lerp(middleCrest,.18+.73*ridge+.09*asym);
   }else if(ring===2){
    x=-.280+.046*(ridge-.5)+.012*low;
    r=.212+.050*(ridge-.5)+.012*low;
    c=innerValley.clone().lerp(innerCrest,.13+.72*ridge+.10*asym);
   }
   add(x,r*Math.cos(phi),r*Math.sin(phi),c);
  }
 }
 // Dark asymmetric compressed throat rather than a black plate. Keep
 // core well inside the inner shelf, with no aperture through the model.
 add(-.382,.014,-.019,core);
 for(let i=0;i<N;i++){
  const j=(i+1)%N;
  for(let row=0;row<2;row++){
   const a=row*N,b=(row+1)*N;
   index.push(a+i,a+j,b+i,a+j,b+j,b+i);
  }
  index.push(2*N+i,2*N+j,3*N);
 }
 const g=new THREE.BufferGeometry();
 g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
 g.setAttribute('color',new THREE.Float32BufferAttribute(colors,3));
 g.setIndex(index);g.computeVertexNormals();g.computeBoundingBox();g.computeBoundingSphere();
 return g;
}
