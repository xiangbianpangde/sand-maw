import * as THREE from 'three';

// Original HIGH mouth cuff: same 24×8 quad lattice as the former circular
// torus. The rear root sits inside the head shell; the forward lip rolls
// continuously into the shadowed aperture instead of reading as a painted ring.
// All dimensions are in head radius units and relative to the existing +.77
// local mouth transform. The same shared dry hide PBR is used on both meshes.
const PROFILE=[
 //  axial, radius, pliability, luminance multiplier
 [-.21,.775, .00,.94], // buried root, even while the opening widens
 [-.14,.889, .10,.94],
 [-.07,.934, .48,.93], // fleshy anterior shoulder
 [ .00,.903, .76,.91],
 [ .085,.895, 1.0,.87],
 [ .145,.862,.92,.75], // broad tissue coverage of complete original tooth base
 [ .145,.650,.52,.59], // inner rolled wall
 [ .085,.620,.20,.45],
 [-.04,.637, .00,.39], // under the existing dark throat disk
];
export const MAW_RADIAL_SEGMENTS=24;
// The body atlas is longitudinal in U and circumferential in V. Lathe's
// default UVs invert those roles, giving the former nose streaks that run
// across the neck instead of tracking it. Use the same nominal .64-radius
// annular spacing and six annuli per tile on the shell and its rolled cuff.
// The circumferential offset is the actual lathe axis after rotateZ(-π/2).
export function mawHideUV(axial,angular){
 const s=-axial,phi=angular*Math.PI*2;
 return [(s/.64+.11*Math.sin(s*1.8)+.025*Math.sin(phi*3+axial*.82))/6,angular+.25];
}
export function createMawCollarGeometry(){
 const g=new THREE.LatheGeometry(PROFILE.map(([x,r])=>new THREE.Vector2(r,x)),MAW_RADIAL_SEGMENTS);
 g.rotateZ(-Math.PI/2);
 const p=g.attributes.position,uv=g.attributes.uv,c=new Float32Array(p.count*3);
 const rows=PROFILE.length;
 for(let j=0;j<=MAW_RADIAL_SEGMENTS;j++){
  // Equal seam samples. Broad, asymmetric muscular quadrants and smaller
  // blended creases, not evenly spaced protruding teeth/armor.
  const phi=(j%MAW_RADIAL_SEGMENTS)/MAW_RADIAL_SEGMENTS*Math.PI*2;
  const low=.62*Math.sin(phi*3+.48)+.38*Math.sin(phi*5-1.2);
  const fold=.59*Math.sin(phi*7+.35*Math.sin(phi*3))+.41*Math.sin(phi*4-1.7);
  for(let i=0;i<rows;i++){
   const k=j*rows+i,[x,r,flex,shade]=PROFILE[i];
   const theta=Math.atan2(p.getZ(k),p.getY(k));
   const arch=flex*(.015*low+.012*fold);
   const swell=1+flex*(.016*low+.012*fold);
   p.setXYZ(k,x+arch,p.getY(k)*swell,p.getZ(k)*swell);
   // Continue the cylindrical head's shared hide coordinates at the
   // buried root and across the external shoulder. The rolled inner lip
   // travels through the periodic tile, not a separate shiny material.
   uv.setXY(k,...mawHideUV(x+.77+(i>=6?(i-5)*.04:0),j/MAW_RADIAL_SEGMENTS));
   const external=(.91+.06*Math.sin((x+.77)*20+theta*6));
   const inner=Math.min(1,(i>=5?(i-4)/4:0));
   const value=shade*(.87+.13*external)*(1+.026*flex*low);
   c[k*3]=value*(1+.035*inner);
   c[k*3+1]=value*(.98-.045*inner);
   c[k*3+2]=value*(.94-.075*inner);
  }
 }
 // Seam endpoints are exactly equivalent, while V differs by one tile.
 for(let i=0;i<rows;i++){
  const k=MAW_RADIAL_SEGMENTS*rows+i;
  p.setXYZ(k,p.getX(i),p.getY(i),p.getZ(i));
  c.set(c.subarray(i*3,i*3+3),k*3);
  uv.setX(k,uv.getX(i));
 }
 g.setAttribute('color',new THREE.BufferAttribute(c,3));
 g.computeVertexNormals();
 // The indexed lathe leaves the wrap split: average both seam normals
 // rather than producing a visible specular stripe at the join.
 const n=g.attributes.normal;
 for(let i=0;i<rows;i++){
  const k=MAW_RADIAL_SEGMENTS*rows+i;
  const x=n.getX(i)+n.getX(k),y=n.getY(i)+n.getY(k),z=n.getZ(i)+n.getZ(k);
  const s=1/Math.max(1e-8,Math.hypot(x,y,z));
  n.setXYZ(i,x*s,y*s,z*s);n.setXYZ(k,x*s,y*s,z*s);
 }
 g.computeBoundingSphere();g.computeBoundingBox();return g;
}
