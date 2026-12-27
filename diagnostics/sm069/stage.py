from pathlib import Path
import subprocess,shutil,re,hashlib
base=Path('../sand-maw-v92-public')
assert subprocess.check_output(['git','-C',str(base),'rev-parse','HEAD'],text=True).strip()=='8f5df541ff8af730c1ed25035bce1305cb007d7f'
dst=Path('source')
shutil.copytree(base/'src',dst/'src',dirs_exist_ok=True)
subprocess.run(['git','apply','--include=source/src/desert-v3.js','--directory=source','SM057-static-fragment.patch'],check=True)
p=dst/'src'/'desert-v3.js'
s=p.read_text()
def replace(a,b):
 global s
 assert s.count(a)==1,a
 s=s.replace(a,b)
replace("  function installTerrainShader(material,mode){","  // Private benchmark-only toggle; no game entry point uses this source.\n  let perfStaticFragment=false;\n  function installTerrainShader(material,mode){")
replace("const traceTint=mode===TERRAIN_VERTEX_STATIC?'':","const traceTint=mode===TERRAIN_VERTEX_STATIC&&perfStaticFragment?'':")
replace("+(mode===TERRAIN_VERTEX_STATIC?'':trackGLSL)+'\\n'+noiseGLSL","+(mode===TERRAIN_VERTEX_STATIC&&perfStaticFragment?'':trackGLSL)+'\\n'+noiseGLSL")
# install after cinematic attachment/menu warm-up, retaining its cache id + separate explicit A/B keys
replace("  updateTerrainVertexModes();\n  const smooth=",'''  // Retain both static material identities so switching cannot evict the other program.
  // This hook is used only after a frozen scene is prepared and cinematic hooks attached.
  if(vertexSpecialization)group.userData.perfSetStaticFragment=(enabled)=>{
      const stock=terrainMaterials[TERRAIN_VERTEX_STATIC];
      let pair=group.userData.perfPair;
      if(!pair){
        const tiles=terrainTiles.filter(t=>t.material===stock);
        if(!tiles.length)return; // FULL64 negative control, identical render paths
        const variant=stock.clone(),compile=stock.onBeforeCompile,key=stock.customProgramCacheKey.call(stock);
        const hook=flag=>function(shader,renderer){
          const saved=perfStaticFragment;perfStaticFragment=flag;
          try{compile.call(this,shader,renderer);}finally{perfStaticFragment=saved;}
        };
        stock.onBeforeCompile=hook(false);variant.onBeforeCompile=hook(true);
        stock.customProgramCacheKey=()=>key+'|private-sm069-A';
        variant.customProgramCacheKey=()=>key+'|private-sm069-B';
        stock.needsUpdate=true;variant.needsUpdate=true;
        pair=group.userData.perfPair={tiles,stock,variant};
      }
      for(const tile of pair.tiles)tile.material=enabled?pair.variant:pair.stock;
    };
  updateTerrainVertexModes();
  const smooth=''')
replace("dispose(){disposed=true;for(const tx", "dispose(){disposed=true;group.userData.perfPair?.variant.dispose();for(const tx")
p.write_text(s)
print(hashlib.sha256(p.read_bytes()).hexdigest(),p)
