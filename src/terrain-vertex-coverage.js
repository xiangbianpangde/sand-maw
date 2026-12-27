// Compile-time terrain modes. A cheaper mode is legal only if every omitted
// height term is zero throughout the tile, including normal stencil samples.
export const TERRAIN_VERTEX_STATIC=0, TERRAIN_VERTEX_TRACE=1, TERRAIN_VERTEX_FULL=2;
export const TERRAIN_NORMAL_STEP=.29;

// Atlas blocks contain texel centers, not world-space tile cells. A linearly
// filtered texel can contribute up to one texel spacing away from its center;
// additionally every vertex samples four ±.29 world-unit normal offsets.
// Mark the whole overlapping terrain tiles conservatively, including seams.
export function createTerrainVertexCoverage({
  atlasSize,span,extent,tilesPerAxis,atlasBlock=16,normalStep=TERRAIN_NORMAL_STEP
}){
  if(!Number.isInteger(atlasSize)||atlasSize<=0||!Number.isInteger(tilesPerAxis)||tilesPerAxis<=0||
     !Number.isInteger(atlasBlock)||atlasBlock<=0||!(span>0)||!(extent>0)||!(normalStep>=0))
    throw new Error('invalid terrain vertex coverage dimensions');
  const count=tilesPerAxis*tilesPerAxis,half=extent/2,cell=extent/tilesPerAxis;
  const texel=span/atlasSize,blocks=Math.ceil(atlasSize/atlasBlock);
  // Extra world-space tolerance covers Float32 vertex/GLSL uniforms, seam
  // rounding and border sampling for the supported terrain scales.
  const epsilon=Math.max(.01,extent*1e-5);
  const samplePad=normalStep+texel+epsilon;
  function visitBounds(x0,z0,x1,z1,visit){
    if(x1< -half||z1< -half||x0>half||z0>half)return;
    const low=v=>Math.max(0,Math.min(tilesPerAxis-1,Math.floor((v+half-epsilon)/cell)));
    const high=v=>Math.max(0,Math.min(tilesPerAxis-1,Math.floor((v+half+epsilon)/cell)));
    const ax0=low(x0),az0=low(z0),ax1=high(x1),az1=high(z1);
    for(let z=az0;z<=az1;z++)for(let x=ax0;x<=ax1;x++)visit(z*tilesPerAxis+x);
  }
  const blockTiles=Array.from({length:blocks*blocks},(_,i)=>{
    const bx=i%blocks,bz=Math.floor(i/blocks),ix=bx*atlasBlock,iz=bz*atlasBlock;
    const world=t=>(t+.5)*texel-span/2;
    const list=[];
    visitBounds(world(ix)-samplePad,world(iz)-samplePad,
      world(Math.min(atlasSize-1,ix+atlasBlock-1))+samplePad,
      world(Math.min(atlasSize-1,iz+atlasBlock-1))+samplePad,
      tile=>list.push(tile));
    return new Uint16Array(list);
  });
  const uploadedTrace=new Uint8Array(count), modes=new Uint8Array(count);
  let classifiedUploads=0, pressureFallback=false;
  function refreshUploadedTrace(visitActiveBlocks){
    uploadedTrace.fill(0);
    visitActiveBlocks(block=>{
      const tiles=blockTiles[block];
      if(!tiles)throw new Error('invalid active trace block');
      for(const tile of tiles)uploadedTrace[tile]=TERRAIN_VERTEX_TRACE;
    });
    classifiedUploads++;
  }
  function updateModes(swells,pressureActive=swells.some(front=>front.w>0)){
    // Real paired hardware QA found mixing the three shader/material variants
    // slower while pressure fronts were live, despite exact pixel output.
    // During any entry/deep/emerging pressure front, use the untouched full
    // stock vertex shader for EVERY terrain tile. Do not localize on bounds.
    // Tiny positive fronts also opt out, conservatively.
    pressureFallback=pressureActive;
    if(pressureFallback)modes.fill(TERRAIN_VERTEX_FULL);
    else modes.set(uploadedTrace);
    return modes;
  }
  function reset(){uploadedTrace.fill(0);modes.fill(0);classifiedUploads=0;pressureFallback=false;}
  function metrics(){
    const totals={static:0,traceOnly:0,full:0,classifiedUploads,pressureFallback};
    for(const mode of modes){if(mode===TERRAIN_VERTEX_STATIC)totals.static++;else if(mode===TERRAIN_VERTEX_TRACE)totals.traceOnly++;else totals.full++;}
    return totals;
  }
  return {refreshUploadedTrace,updateModes,reset,metrics};
}

// One bounded menu-only request for the existing programs. Three r184's
// renderer.compile returns the prepared material set; the parallel extension
// is informational, not a prerequisite for this supported synchronous API.
// Never poll, issue draws, reallocate materials or retry during a match.
export function createTerrainMenuWarmup(materials,onReady){
  const state={status:'waiting',parallel:false,materials:0,programsBefore:null,programsAfter:null,compileMs:0};
  function prepare({ready,assetsReady,disposed,renderer,camera,scene,makeGroup,attach}){
    if(!ready||!assetsReady||disposed||state.status!=='waiting')return false;
    if(typeof renderer?.compile!=='function'){state.status='unsupported';return false;}
    state.programsBefore=renderer.info?.programs?.length??null;
    state.status='attempted';
    const start=performance.now();
    try{
      state.parallel=!!renderer.extensions?.has?.('KHR_parallel_shader_compile');
      const group=makeGroup();attach?.(group);
      const compiled=renderer.compile(group,camera,scene);
      if(typeof compiled?.has!=='function'||!materials.every(material=>compiled.has(material)))throw new Error('terrain program set not prepared');
      state.materials=materials.length;
      onReady?.();state.status='ready';return true;
    }catch{state.status='failed';return false;}
    finally{state.programsAfter=renderer.info?.programs?.length??null;state.compileMs=performance.now()-start;}
  }
  return {prepare,metrics:()=>({...state})};
}
