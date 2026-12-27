import test from 'node:test';
import assert from 'node:assert/strict';
import {createRiderV3} from '../src/rider-v3.js';

test('rider indexed meshes preserve every ordered triangle corner and bound while reducing redundant vertex work',()=>{
  const legacy=createRiderV3({indexedGeometry:false}),candidate=createRiderV3();
  const meshes=r=>{const out=[];r.group.traverse(m=>{if(m.isMesh)out.push(m)});return out;};
  try{
    const a=meshes(legacy),b=meshes(candidate);assert.equal(a.length,b.length);let oldVertices=0,newVertices=0,triangles=0;
    for(let k=0;k<a.length;k++){
      assert.equal(a[k].name,b[k].name);assert.equal(a[k].castShadow,b[k].castShadow);assert.equal(a[k].receiveShadow,b[k].receiveShadow);
      const x=a[k].geometry,y=b[k].geometry,idx=y.index.array,n=x.attributes.position.count;
      assert.equal(idx.length,n);oldVertices+=n;newVertices+=y.attributes.position.count;triangles+=n/3;
      assert.deepEqual(x.boundingBox.min.toArray(),y.boundingBox.min.toArray());assert.deepEqual(x.boundingBox.max.toArray(),y.boundingBox.max.toArray());
      assert.deepEqual(x.boundingSphere.center.toArray(),y.boundingSphere.center.toArray());assert.equal(x.boundingSphere.radius,y.boundingSphere.radius);
      for(const name of Object.keys(x.attributes)){
        const aa=x.attributes[name],bb=y.attributes[name];assert.equal(aa.itemSize,bb.itemSize);
        for(let j=0;j<n;j++)for(let t=0;t<aa.itemSize;t++)assert.equal(aa.array[j*aa.itemSize+t],bb.array[idx[j]*bb.itemSize+t],name);
      }
    }
    assert.equal(triangles,72848);assert.ok(newVertices<oldVertices*.30);assert.deepEqual(legacy.getRiderMetrics(),candidate.getRiderMetrics());
  }finally{legacy.dispose();candidate.dispose();}
});
