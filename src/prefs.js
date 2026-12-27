// Store explicit user choices only. A URL override is useful for QA and
// renderer fallback must not change what the player selected.
const qualityKey='sandmaw.quality', sfxKey='sandmaw.sfx';
const qualities=new Set(['high','medium','low','ultra','compat']);

function getStored(key){
  try { return globalThis.localStorage?.getItem(key)??null; } catch { return null; }
}
function setStored(key,value){
  try { globalThis.localStorage?.setItem(key,value); } catch {}
}
export function resolveQualityPreference(search){
  if(search.get('compat')==='1')return 'compat';
  const requested=search.get('quality');
  if(qualities.has(requested))return requested;
  const saved=getStored(qualityKey);
  return qualities.has(saved)?saved:'high';
}
export function saveQualityPreference(value){
  if(qualities.has(value))setStored(qualityKey,value);
}
export function loadSfxPreference(){return getStored(sfxKey)!=='0';}
export function saveSfxPreference(enabled){setStored(sfxKey,enabled?'1':'0');}
