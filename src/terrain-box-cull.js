import * as THREE from 'three';

// The shader's bounded Y displacement is already accounted for in the
// terrain's padded geometry bounding box. Expand it once, conservatively.
const unit = new THREE.Matrix4();
const finiteMatrix = m => m.elements.every(Number.isFinite);
const identityLocal = o => o.matrixAutoUpdate
  ? o.position.x===0 && o.position.y===0 && o.position.z===0 &&
    o.quaternion.x===0 && o.quaternion.y===0 && o.quaternion.z===0 && Math.abs(o.quaternion.w)===1 &&
    o.scale.x===1 && o.scale.y===1 && o.scale.z===1
  : o.matrix.equals(unit);
const identityChain = o => {
  for(let p=o;p;p=p.parent)if(!p.matrixWorldAutoUpdate||!identityLocal(p))return false;
  return true;
};

export function createTerrainBoxCull(tiles,group,materials) {
  const records=tiles.map(mesh=>{
    const g=mesh.geometry, position=g.attributes.position, box=g.boundingBox;
    return {mesh,g,position,version:position.version,box,original:box.clone(),expanded:box.clone().expandByScalar(.1)};
  });
  const frustum=new THREE.Frustum(), matrix=new THREE.Matrix4(), hidden=[];
  return function drawWithTerrainBoxCull(camera,draw){
    // Fall back rather than make assumptions about custom transforms, changed
    // geometry or materials, alternate cameras or numerical failure.
    if(!camera?.isPerspectiveCamera || !identityChain(group))return draw();
    camera.updateMatrixWorld(true);
    if(!finiteMatrix(camera.projectionMatrix)||!finiteMatrix(camera.matrixWorldInverse))return draw();
    matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if(!finiteMatrix(matrix))return draw();
    frustum.setFromProjectionMatrix(matrix,THREE.WebGLCoordinateSystem,camera.reversedDepth);
    if(frustum.planes.some(p=>!Number.isFinite(p.constant)||!Number.isFinite(p.normal.lengthSq())||p.normal.lengthSq()<.99))return draw();
    try {
      for(const r of records){
        const m=r.mesh;
        if(!m.visible||m.castShadow||!m.frustumCulled||m.parent!==group||
           !m.matrixWorldAutoUpdate||!identityLocal(m)||m.geometry!==r.g||
           r.g.attributes.position!==r.position||r.position.version!==r.version||
           r.g.boundingBox!==r.box||!r.box.equals(r.original)||!materials.includes(m.material))continue;
        if(!frustum.intersectsBox(r.expanded)){m.visible=false;hidden.push(m);}
      }
      return draw();
    } finally {
      for(const m of hidden)m.visible=true;
      hidden.length=0;
    }
  };
}
