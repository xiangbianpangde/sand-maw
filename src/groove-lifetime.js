// CPU-only, finite lifetime for each deposited atlas channel. No shader or
// geometry budget change. RGB is one trench profile; A is a separate wake.
export const GROOVE_HOLD=34, GROOVE_END=48, GROOVE_STEP=.4;
const TILE=16;
// A softly rounded bank instead of a narrow raised wall. The original
// normalized support radius stays fixed, preserving the atlas stamp budget.
const CUT_INNER=.20,CUT_OUTER=1.16;
const BERM_START=.60,BERM_CREST=1.27,BERM_END=1.77,BERM_STRENGTH=.50;
const SCRAPE_START=.48,SCRAPE_CREST=.82,SCRAPE_END=1.13,SCRAPE_STRENGTH=.31;
const factor=(age)=>age<=GROOVE_HOLD?1:age>=GROOVE_END?0:(GROOVE_END-age)/(GROOVE_END-GROOVE_HOLD);
const smooth=(a,b,v)=>{const t=Math.max(0,Math.min(1,(v-a)/(b-a)));return t*t*(3-2*t);};

export function createGrooveLifetime(size, bytes=new Uint8Array(size*size*4)){
  if(!Number.isInteger(size)||size<=0||bytes.length!==size*size*4)throw new Error('invalid groove atlas');
  const n=size*size, tilesWide=Math.ceil(size/TILE), tilesN=tilesWide*tilesWide;
  const field=new Float32Array(n);field.fill(Infinity);
  const rgbTime=new Float32Array(n),wakeTime=new Float32Array(n);
  const base=new Uint8Array(n*4);
  const nextDue=new Float64Array(tilesN);nextDue.fill(Infinity);
  const active=new Set(),tilePixels=new Array(tilesN),tileCounts=new Uint16Array(tilesN);
  rgbTime.fill(-Infinity);wakeTime.fill(-Infinity);
  let occupancyVersion=0;
  let now=0,globalDue=Infinity,ageChecks=0,ageTiles=0,ageTexels=0,ageChanges=0,retiredRgb=0,retiredWake=0,maxTilesPerSweep=0,deferredSweeps=0,maxDueDelay=0;
  function touch(tile,i=-1){
    if(i>=0){
      const list=tilePixels[tile]||(tilePixels[tile]=new Uint32Array(TILE*TILE));
      list[tileCounts[tile]++]=i;
    }
    const due=now+GROOVE_HOLD;
    if(due<nextDue[tile]){
      nextDue[tile]=due;if(!active.has(tile)){active.add(tile);occupancyVersion++;}
      globalDue=Math.min(globalDue,due);
    }
  }
  function tileFor(i){return Math.floor(Math.floor(i/size)/TILE)*tilesWide+Math.floor(i%size/TILE);}
  function setByte(k,v){if(bytes[k]===v)return false;bytes[k]=v;return true;}
  function setRgb(i,d,r,g,b,tile){
    if((r|g|b)===0)return false;
    const k=i*4;
    const inactive=!Number.isFinite(rgbTime[i])&&!Number.isFinite(wakeTime[i]);
    field[i]=d;rgbTime[i]=now;touch(tile,inactive?i:-1);
    base[k]=r;base[k+1]=g;base[k+2]=b;
    let dirty=setByte(k,r);dirty=setByte(k+1,g)||dirty;dirty=setByte(k+2,b)||dirty;return dirty;
  }
  function stampTrench(i,d,tile=tileFor(i)){
    if(d>=BERM_END)return false;
    // Identical double computations must compare as the same float32 distance.
    const f=Math.fround(d),old=field[i],age=now-rgbTime[i],k=i*4;
    if(age<=GROOVE_HOLD){
      if(f>old)return false;
      if(f===old){rgbTime[i]=now;touch(tile);return false;}
    }
    // Weak crossings cannot restore a stronger old groove. Reject them before
    // calculating the two remaining profile channels whenever the old cut wins.
    const weaker=f>old&&age<GROOVE_END,oldFactor=weaker?factor(age):0;
    const oldCut=weaker?Math.round(base[k+1]*oldFactor):0;
    if(oldCut>0&&d>=CUT_OUTER)return false;
    const cut=1-smooth(CUT_INNER,CUT_OUTER,d),g=Math.round(cut*255);
    if(weaker&&oldCut>0&&g<=oldCut)return false;
    const berm=BERM_STRENGTH*smooth(BERM_START,BERM_CREST,d)*(1-smooth(BERM_CREST,BERM_END,d));
    const scrapes=SCRAPE_STRENGTH*smooth(SCRAPE_START,SCRAPE_CREST,d)*(1-smooth(SCRAPE_CREST,SCRAPE_END,d));
    const r=Math.round(berm*255*(1-cut)),b=Math.round(scrapes*255);
    if(weaker&&oldCut===0&&g===0&&Math.max(r,b)<=Math.max(Math.round(base[k]*oldFactor),Math.round(base[k+2]*oldFactor)))return false;
    return setRgb(i,f,r,g,b,tile);
  }
  function stampWake(i,v,tile=tileFor(i)){
    if(v<=0)return false;
    const k=i*4+3,age=now-wakeTime[i],old=age<=GROOVE_HOLD?base[k]:Math.round(base[k]*factor(age));
    // Equal or stronger visible deposition refreshes only wake. Never edits RGB.
    if(v<old)return false;
    const inactive=!Number.isFinite(rgbTime[i])&&!Number.isFinite(wakeTime[i]);
    wakeTime[i]=now;base[k]=v;touch(tile,inactive?i:-1);return setByte(k,v);
  }
  function setTime(t){
    if(!Number.isFinite(t))return false;
    if(t<now){reset();now=t;return true;}
    now=t;return false;
  }
  function retire(maxTiles=Infinity){
    if(now<globalDue)return false;
    let changed=false;globalDue=Infinity;const processed=[];let scanned=0,deferred=false;
    // Only the sparse set of tiles touched by an unexpired profile is visited;
    // a tile's pixels are skipped in the long unchanged hold phase. At most
    // one scan of each due tile per step. Absolute base bytes avoid rounding
    // stagnation from repeatedly multiplying already rounded values.
    for(const tile of active){
      ageChecks++;
      if(nextDue[tile]>now){globalDue=Math.min(globalDue,nextDue[tile]);continue;}
      if(scanned>=maxTiles){globalDue=Math.min(globalDue,nextDue[tile]);deferred=true;continue;}
      ageTiles++;scanned++;maxDueDelay=Math.max(maxDueDelay,now-nextDue[tile]);
      let due=Infinity;
      const list=tilePixels[tile];let count=tileCounts[tile],j=0;
      while(j<count){
          const i=list[j],k=i*4;ageTexels++;
          const rgb=rgbTime[i],wake=wakeTime[i];
          if(Number.isFinite(rgb)){
            const age=now-rgb;
            if(age>=GROOVE_END){
              rgbTime[i]=-Infinity;field[i]=Infinity;retiredRgb++;
              for(let q=0;q<3;q++){base[k+q]=0;if(setByte(k+q,0)){changed=true;ageChanges++;}}
            }else if(age>=GROOVE_HOLD){
              const f=factor(age);
              for(let q=0;q<3;q++)if(setByte(k+q,Math.round(base[k+q]*f))){changed=true;ageChanges++;}
              due=Math.min(due,now+GROOVE_STEP,rgb+GROOVE_END);
            }else due=Math.min(due,rgb+GROOVE_HOLD);
          }
          if(Number.isFinite(wake)){
            const age=now-wake;
            if(age>=GROOVE_END){
              wakeTime[i]=-Infinity;base[k+3]=0;retiredWake++;
              if(setByte(k+3,0)){changed=true;ageChanges++;}
            }else if(age>=GROOVE_HOLD){
              if(setByte(k+3,Math.round(base[k+3]*factor(age)))){changed=true;ageChanges++;}
              due=Math.min(due,now+GROOVE_STEP,wake+GROOVE_END);
            }else due=Math.min(due,wake+GROOVE_HOLD);
          }
          // Dense active indices within this tile; expired channels never
          // cause further scans of blank texels.
          if(!Number.isFinite(rgbTime[i])&&!Number.isFinite(wakeTime[i]))list[j]=list[--count];
          else j++;
      }
      tileCounts[tile]=count;if(!count)tilePixels[tile]=undefined;
      nextDue[tile]=due;globalDue=Math.min(globalDue,due);if(due===Infinity){if(active.delete(tile))occupancyVersion++;}else if(maxTiles!==Infinity)processed.push(tile);
    }
    // Processed tiles move to the back so late due tiles cannot starve.
    for(const tile of processed){active.delete(tile);active.add(tile);}
    maxTilesPerSweep=Math.max(maxTilesPerSweep,scanned);if(deferred)deferredSweeps++;
    return changed;
  }
  function reset(){
    bytes.fill(0);base.fill(0);field.fill(Infinity);rgbTime.fill(-Infinity);wakeTime.fill(-Infinity);
    nextDue.fill(Infinity);active.clear();occupancyVersion++;tileCounts.fill(0);tilePixels.fill(undefined);now=0;globalDue=Infinity;ageChecks=ageTiles=ageTexels=ageChanges=retiredRgb=retiredWake=maxTilesPerSweep=deferredSweeps=maxDueDelay=0;
  }
  return {bytes,field,rgbTime,setTime,stampTrench,stampWake,retire,reset,
    // Enumerate conservative unexpired blocks; never expose or mutate active storage.
    visitActiveTiles(visitor){for(const tile of active)visitor(tile);},
    activeTileVersion:()=>occupancyVersion,
    metrics:()=>({activeTiles:active.size,ageChecks,ageTiles,ageTexels,ageChanges,retiredRgb,retiredWake,maxTilesPerSweep,deferredSweeps,maxDueDelay})};
}
