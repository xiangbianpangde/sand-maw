import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {createUI} from '../src/ui.js';
import {createGame} from '../src/gameplay.js';
import {createCinematicBudget,isAdaptiveHigh,cinematicQualityLabel} from '../src/render-budget.js';
const memory = () => {
  const map = new Map();
  return { getItem: key => map.has(key) ? map.get(key) : null, setItem: (key,value)=>map.set(key,String(value)) };
};
const prefs = await import('../src/prefs.js').catch(()=>({}));
const mainSource = readFileSync(new URL('../src/main.js', import.meta.url),'utf8');
const uiSource = readFileSync(new URL('../src/ui.js', import.meta.url),'utf8');
const cssSource = readFileSync(new URL('../src/ui.css', import.meta.url),'utf8');

function withStorage(t,storage){
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{value:storage,configurable:true});
  t.after(()=>previous ? Object.defineProperty(globalThis,'localStorage',previous):delete globalThis.localStorage);
}
// Exercise the actual main.js initialization and quality callback with a
// stub renderer; no RAF loop/WebGL/browser is claimed in this unit fixture.
function bootMain(query='',webgl=true){
  const current={label:null}, window={location:{search:query},innerWidth:800,matchMedia:()=>({matches:false}),addEventListener(){}};
  const node=()=>({style:{},classList:{add(){},remove(){}},setAttribute(){},addEventListener(){},after(){}});
  const document={getElementById:()=>node(),createElement:()=>node(),addEventListener(){},documentElement:{dataset:{}}};
  const visual = () => ({setQuality:q=>{current.renderQuality=q;},reset(){},resize(){},setViewMode(){},setCinematicScale(){},render(){}});
  runInNewContext(mainSource.replace(/^import .*;$/gm,''),{
    ...prefs,window,document,URLSearchParams,performance:{now:()=>1000},requestAnimationFrame(){},
    console:{warn(){},error(e){throw e;}},
    createGame,createVisual:()=>{if(!webgl)throw Error('test unavailable');return visual();},createCompat:visual,
    createUI:handlers=>{current.toggle=handlers.onQualityToggle;return {setQualityLabel:s=>{current.label=s;},setViewLabel(){},setMode(){},update(){}};},
    createCinematicBudget,isAdaptiveHigh,cinematicQualityLabel
  });
  return {...current,snapshot:window.__GAME_DEBUG__.snapshot};
}
test('manual quality selection survives a fresh bare-page boot; explicit QA URL and fallback do not overwrite saved preference',t=>{
  const storage=memory();withStorage(t,storage);
  const initial=bootMain();assert.equal(initial.snapshot().metrics.quality,'high');
  assert.equal(initial.label,'电影3D·原画');initial.toggle();
  assert.equal(initial.snapshot().metrics.quality,'medium');
  assert.equal(bootMain().snapshot().metrics.quality,'medium');
  assert.equal(bootMain('?quality=high').snapshot().metrics.quality,'high');
  assert.equal(bootMain('?compat=1').snapshot().metrics.quality,'compat');
  assert.equal(bootMain('',false).snapshot().metrics.quality,'compat');
  assert.equal(bootMain().snapshot().metrics.quality,'medium');
  assert.equal(bootMain('?quality=wrong').snapshot().metrics.quality,'medium');
});
test('denied storage does not break quality switching or activate adaptive HIGH',t=>{
  withStorage(t,{getItem(){throw Error('blocked');},setItem(){throw Error('blocked');}});
  const initial=bootMain();assert.equal(initial.snapshot().metrics.adaptiveHigh,false);
  initial.toggle();assert.equal(initial.snapshot().metrics.quality,'medium');
  assert.equal(bootMain().snapshot().metrics.quality,'high');
});
function harness(t,storage=memory()){
  withStorage(t,storage);
  class Node extends EventTarget {
    dataset={};style={};hidden=false;textContent='';attrs={};classes=new Set();
    classList={add:(...names)=>names.forEach(n=>this.classes.add(n)),remove:(...names)=>names.forEach(n=>this.classes.delete(n)),toggle:(n,force)=>{const on=force??!this.classes.has(n);on?this.classes.add(n):this.classes.delete(n);return on;},contains:n=>this.classes.has(n)};
    setAttribute(k,v){this.attrs[k]=String(v);}
    getAttribute(k){return this.attrs[k]??null;}
    focus(){} blur(){} contains(){return false;} getContext(){return null;} setPointerCapture(){}
    getBoundingClientRect(){return {left:0,top:0,width:360,height:780};}
  }
  const window=new Node(),document=new Node(),canvas=new Node(),root=new Node(),elements={},contexts=[];
  const param=()=>({value:1,setValueAtTime(v){this.value=v;},exponentialRampToValueAtTime(){}});
  class AudioContext {
    constructor(){this.state='running';this.currentTime=10;this.destination={};this.oscillators=[];this.gains=[];contexts.push(this);}
    createGain(){const gain={gain:param(),connect:node=>node};this.gains.push(gain);return gain;}
    createOscillator(){const osc={frequency:param(),connect:node=>node,start(){},stop(){}};this.oscillators.push(osc);return osc;}
    resume(){this.state='running';return Promise.resolve();} close(){return Promise.resolve();}
  }
  window.AudioContext=AudioContext;
  root.querySelectorAll=()=>Array.from(root.innerHTML.matchAll(/<[^>]*data-sm="([^"]+)"[^>]*>/g),([tag,name])=>{
    const node=elements[name]=Object.assign(new Node(),{dataset:{sm:name}});
    for(const [,key,value] of tag.matchAll(/(aria-[\w-]+)="([^"]*)"/g))node.setAttribute(key,value);
    if(name==='viewSfx')node.textContent='SFX ON';
    return node;
  });
  document.querySelector=selector=>({'#ui':root,'#canvas':canvas}[selector]||null);
  document.documentElement=root;
  const globals={window,document,HTMLElement:Node,HTMLButtonElement:Node};
  const previous=Object.fromEntries(Object.keys(globals).map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for(const [key,value] of Object.entries(globals))Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  let ui=createUI({onStart:()=>ui.setMode('playing')});
  const dispose=()=>ui.dispose();
  t.after(()=>{dispose();for(const [key,descriptor] of Object.entries(previous))descriptor?Object.defineProperty(globalThis,key,descriptor):delete globalThis[key];});
  const click=name=>elements[name].dispatchEvent(new Event('click'));
  const reload=()=>{dispose();ui=createUI({onStart:()=>ui.setMode('playing')});return ui;};
  return {elements,contexts,click,reload,get ui(){return ui;},root};
}
function state(){
  const g=createGame({seed:14261226,aiCount:0,foodCount:0});
  g.status='playing';return g;
}
function event(g,type){g.events=[{type,id:g.player.id,kind:'worm',value:25}];}
test('SFX preference and both controls agree after toggle/reload; mute prevents further oscillator playback',t=>{
  const st=memory(), h=harness(t,st), g=state();
  h.click('primary');assert.equal(h.elements.sound.getAttribute('aria-pressed'),'true');
  event(g,'jump');h.ui.update(g);assert.equal(h.contexts[0].oscillators.length,1);
  h.click('viewSfx');assert.equal(h.elements.sound.getAttribute('aria-pressed'),'false');
  assert.equal(h.elements.viewSfx.textContent,'SFX OFF');
  assert.equal(st.getItem('sandmaw.sfx'),'0');
  // Existing in-flight feedback is routed through a mute gate.
  assert.equal(h.contexts[0].gains[0].gain.value,0);
  event(g,'jump');h.ui.update(g);assert.equal(h.contexts[0].oscillators.length,1);
  h.reload();assert.equal(h.elements.viewSfx.textContent,'SFX OFF');
  assert.equal(h.elements.viewSfx.getAttribute('aria-pressed'),'false');
  h.click('primary');assert.equal(h.contexts.length,1);
  h.click('sound');assert.equal(h.elements.viewSfx.textContent,'SFX ON');
  assert.equal(h.elements.sound.getAttribute('aria-pressed'),'true');
  event(g,'jump');h.ui.update(g);assert.equal(h.contexts[1].oscillators.length,1);
});
test('surfacing notice expires, clears at dive-exit, and cannot return after pause/death/restart',t=>{
  const h=harness(t);let now=1000;t.mock.method(performance,'now',()=>now);
  const g=state();h.ui.setMode('playing');g.player.diveState='emerging';g.player.diveDepth=2;
  event(g,'dive-surface');h.ui.update(g);assert.equal(h.elements.toast.textContent,'正在浮出沙面');
  assert.ok(h.elements.toast.classList.contains('is-visible'));
  now+=100;g.player.diveState='surface';g.player.diveDepth=0;event(g,'dive-exit');h.ui.update(g);
  assert.equal(h.elements.toast.classList.contains('is-visible'),false);assert.equal(h.elements.toast.textContent,'');
  g.player.diveState='emerging';event(g,'dive-surface');h.ui.update(g);
  now+=901;g.events=[];h.ui.update(g);assert.equal(h.elements.toast.classList.contains('is-visible'),false);
  assert.equal(h.elements.toast.textContent,'');
  event(g,'dive-surface');h.ui.update(g);h.ui.setMode('paused');
  h.ui.setMode('playing');g.events=[];h.ui.update(g);assert.equal(h.elements.toast.textContent,'');
  event(g,'dive-surface');h.ui.update(g);const restarted=state();h.ui.update(restarted);assert.equal(h.elements.toast.textContent,'');
  g.player.alive=false;h.ui.setMode('dead');event(g,'death');h.ui.update(g);assert.equal(h.elements.toast.textContent,'');
});
test('death/win rank and stage override stale movement flags; result fields use the final state, not previous frame',t=>{
  const h=harness(t);const g=state();h.ui.setMode('playing');h.ui.update(g);
  g.player.alive=false;g.player.diving=true;g.player.diveState='submerged';g.player.diveDepth=3;g.player.boosting=true;g.status='dead';g.score=567;g.player.mass=78;g.elapsed=67;
  // main calls setMode before ui.update on transition; prior snapshot was alive.
  h.ui.setMode('dead');event(g,'death');h.ui.update(g);
  assert.equal(h.elements.stage.textContent,'已死亡 · 对局结束');
  assert.equal(h.elements.rankTotal.textContent,'对局结束');assert.equal(h.elements.finalScore.textContent,'567');
  assert.equal(h.elements.finalMass.textContent,'78');assert.equal(h.elements.finalTime.textContent,'01:07');assert.equal(h.elements.protection.hidden,true);
  const won=state();won.status='won';won.player.boosting=true;h.ui.setMode('won');h.ui.update(won);
  assert.equal(h.elements.stage.textContent,'沙海霸主 · 对局结束');assert.equal(h.elements.rankTotal.textContent,'对局结束');
});
test('portrait controls and text declare bounded wrapping and no incompatible desktop-only key hints',()=>{
  assert.match(uiSource,/<span class="sm-key-hint">SPACE · <\/span>双击跃击/);
  assert.ok((uiSource.match(/<span class="sm-seg">/g)||[]).length>=10);
  assert.match(cssSource,/\.sm-key-hint\s*\{\s*display:none/);
  assert.match(cssSource,/\.sm-stage\s*\{[^}]*flex-wrap:wrap/);
  assert.match(cssSource,/\.sm-toast\s*\{[^}]*max-width:[^}]*white-space:normal/);
  assert.match(cssSource,/\.sm-view-btn>kbd\s*\{\s*display:none/);
  assert.match(cssSource,/\.sm-brand\s*\{[^}]*min-width:0/);
});

test('terminal result and long HUD values wrap within bounded tracks at every viewport',()=>{
  assert.match(cssSource,/\.sm-menu-result\s*\{[^}]*grid-template-columns:repeat\(3,minmax\(0,1fr\)\)/);
  assert.match(cssSource,/\.sm-vital-main strong,\.sm-menu-result b\s*\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/);
  assert.match(cssSource,/\.sm-vital-main \.sm-eyebrow\s*\{[^}]*white-space:normal[^}]*overflow-wrap:anywhere/);
});
