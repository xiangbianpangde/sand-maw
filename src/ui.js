/**
 * SAND MAW — responsive HUD, menu, and unified desktop/touch input.
 * Input axes are relative to the screen: +x right, +z down.
 */
import { loadSfxPreference, saveSfxPreference } from './prefs.js';

const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt = value => Math.round(Number(value) || 0).toLocaleString('en-US');

const markup = `
  <div class="sm-hud">
    <header class="sm-top">
      <div class="sm-brand">
        <span class="sm-brand-line"><i></i> SAND MAW <em> / </em> 沙海巨噬</span>
        <div class="sm-meta"><span class="sm-live-dot"></span> 沙海骑乘 <span class="sm-meta-divider">/</span> <span data-sm="timer">00:00</span></div>
      </div>
      <div class="sm-top-actions">
        <button class="sm-icon-btn sm-quality" data-sm="quality" title="切换游戏画质" aria-label="切换画质，当前自动·3D" type="button"><span data-sm="qualityText">自动·3D</span></button>
        <button class="sm-icon-btn sm-sound" data-sm="sound" title="切换音效" aria-label="关闭音效" aria-pressed="true">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 9h4l5-4v14l-5-4H3zM16 8c2.5 2.5 2.5 5.5 0 8M19 5c4 4 4 10 0 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </button>
        <button class="sm-icon-btn sm-fullscreen" data-sm="fullscreen" title="全屏" aria-label="进入全屏" type="button"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 4H4v5M15 4h5v5M20 15v5h-5M9 20H4v-5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg></button>
        <button class="sm-icon-btn sm-pause" data-sm="pause" title="暂停 Esc" aria-label="暂停">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M9 5v14M15 5v14" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        </button>
      </div>
    </header>
    <section class="sm-vitals" aria-label="游戏状态">
      <div class="sm-length" title="沙虫长度，按游戏世界比例换算"><strong data-sm="length">65</strong><span> m</span></div>
      <div class="sm-vital-main">
        <div><span class="sm-eyebrow">质量 / MASS</span><strong data-sm="mass">20</strong></div>
        <div><span class="sm-eyebrow">分数 / SCORE</span><strong data-sm="score">0</strong></div>
      </div>
      <div class="sm-energy-line"><span>能量 / ENERGY</span><b data-sm="energy">100%</b></div>
      <div class="sm-energy-track" role="progressbar" aria-label="能量" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100" data-sm="energyTrack"><i data-sm="energyBar"></i></div>
      <div class="sm-stage"><span class="sm-stage-dot"></span><span data-sm="stage">潜伏于沙海</span><b class="sm-protection" data-sm="protection" hidden></b></div>
    </section>
    <section class="sm-rank-panel" aria-label="竞技场排名">
      <button type="button" class="sm-rank-head" data-sm="rankToggle" aria-expanded="false" aria-label="展开沙海排名"><span class="sm-eyebrow">排名</span><span data-sm="rankTotal">— / —</span></button>
      <ol class="sm-leaderboard" data-sm="leaders" hidden><li><span>01</span><b>你</b><span>20</span></li></ol>
    </section>
    <div class="sm-toast" data-sm="toast" aria-live="polite"></div>
    <div class="sm-desktop-bottom">
      <div class="sm-minimap-panel"><canvas data-sm="minimap" width="126" height="126" aria-label="沙海小地图"></canvas><div><i></i><span>沙海雷达</span><span class="sm-map-index">SECTOR 01</span></div></div>
      <div class="sm-objective"><span>行动准则</span><p>循香料而行 · 避开巨虫</p></div>
      <div class="sm-desktop-controls">
        <div><kbd>A / D</kbd><span>左右转向</span><kbd>SPACE</kbd><span>越丘冲刺</span></div>
        <div><kbd>S</kbd><span>潜沙</span><kbd>SHIFT</kbd><span>漂移</span><kbd>J</kbd><span>跃击</span></div>
      </div>
    </div>
    <div class="sm-view-strip"><button data-sm="view" class="sm-view-btn" type="button" aria-label="切换镜头，当前电影视角"><span data-sm="viewText">CINEMATIC VIEW</span><kbd>C</kbd></button><button data-sm="viewSfx" type="button" class="sm-view-btn sm-view-sfx" aria-pressed="true" aria-label="关闭音效">SFX ON</button></div>
    <div class="sm-touch-controls" aria-label="触屏游戏控制">
      <div class="sm-joystick" data-sm="joystick" role="group" aria-label="移动方向摇杆">
        <i class="sm-joy-cross sm-joy-cross-h"></i><i class="sm-joy-cross sm-joy-cross-v"></i>
        <div class="sm-joy-knob" data-sm="knob"><i></i></div>
        <span>移动</span>
      </div>
      <div class="sm-touch-actions">
        <button class="sm-action sm-boost" data-sm="boost" type="button" aria-label="按住冲刺，双击主动跃击">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="m17 3-9 15h8l-1 11 10-16h-9z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>
          <b>SURGE</b><small><span class="sm-key-hint">SPACE · </span>双击跃击</small>
        </button>
        <button class="sm-action sm-dive" data-sm="dive" type="button" aria-label="按住潜沙，耗能保护" title="按住潜入沙层 · 松开浮出 · 消耗能量">
          <svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M5 13h22M9 21c4-5 10-5 14 0M11 8l5 5 5-5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>
          <b>DIVE</b><small>S</small>
        </button>
        <button class="sm-action sm-drift" data-sm="drift" type="button" aria-label="按住漂移"><svg viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M5 25c0-11 10-16 22-16M13 25c0-6 6-10 14-10M22 4l5 5-5 5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><b>DRIFT</b><small>SHIFT</small></button>
      </div>
    </div>
  </div>
  <div class="sm-menu" data-sm="menu" role="dialog" aria-modal="true" aria-labelledby="sm-title">
    <div class="sm-menu-card">
      <span class="sm-menu-tag"><i></i> DESERT SURVIVAL <i></i></span>
      <div class="sm-menu-mark"><span></span><span></span><span></span><b></b></div>
      <p class="sm-menu-kicker" data-sm="menuKicker">荒沙之下 · 捕食者苏醒</p>
      <h1 id="sm-title" data-sm="title">SAND <span>MAW</span></h1>
      <div class="sm-menu-cn" data-sm="subtitle">沙 海 巨 噬</div>
      <p class="sm-menu-copy" data-sm="description">骑乘沙虫，穿越沙丘，吞噬成长。</p>
      <div class="sm-menu-result" data-sm="result" hidden>
        <div><span>最终分数</span><b data-sm="finalScore">0</b></div><div><span>最终质量</span><b data-sm="finalMass">20</b></div><div><span>生存时长</span><b data-sm="finalTime">00:00</b></div>
      </div>
      <div class="sm-menu-hints" data-sm="menuHints">
        <div><span>01</span><b>猎食</b><small>质量 ≥1.8 倍咬头</small></div>
        <div><span>02</span><b>SURGE</b><small><span class="sm-key-hint">SPACE · </span>双击跃击</small><small>蓄能加速追捕</small></div>
        <div><span>03</span><b>跃击</b><small>≥1.28 倍咬虫身</small></div>
      </div>
      <button class="sm-primary" data-sm="primary" type="button"><span data-sm="primaryText">进入沙海</span><span class="sm-primary-mark" aria-hidden="true"></span></button>
      <button class="sm-secondary" data-sm="secondary" type="button" hidden>重新开始</button>
      <div class="sm-quality-menu"><span>卡顿？可切换兼容 2D</span><button data-sm="menuQuality" class="sm-quality-menu-btn" type="button" aria-label="切换画质，当前自动·3D"><span>画质</span><b data-sm="menuQualityText">自动·3D</b></button></div>
      <div class="sm-menu-foot"><span class="sm-desktop-instruction"><span class="sm-seg">A/D 转向</span> <span class="sm-seg">SPACE 越丘冲刺</span> <span class="sm-seg">按住 S 潜沙，松开上浮</span> <span class="sm-seg">SHIFT 漂移</span> <span class="sm-seg">J 跃击</span></span><span class="sm-mobile-instruction"><span class="sm-seg">左摇杆转向</span> <span class="sm-seg">按住 SURGE 冲刺</span> <span class="sm-seg">双击跃击</span> <span class="sm-seg">按住 DIVE 潜沙，松开上浮</span> <span class="sm-seg">DRIFT 漂移</span></span><span class="sm-menu-index">SAND SYSTEM / 01</span></div>
    </div>
  </div>
`;

function duration(seconds) {
  seconds = Math.max(0, Math.floor(seconds || 0));
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}

function makeAudio() {
  let ctx = null, master = null, enabled = loadSfxPreference();
  let lastEat = 0;
  function unlock() {
    if (!enabled) return;
    try {
      if (!ctx) {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (Ctx) {
          ctx = new Ctx();
          master = ctx.createGain();
          master.gain.setValueAtTime(enabled?1:0,ctx.currentTime);
          master.connect(ctx.destination);
        }
      }
      if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
    } catch {}
  }
  function sound(type) {
    if (!enabled || !ctx || !master || ctx.state !== 'running') return;
    if (type === 'eat' && ctx.currentTime - lastEat < .12) return;
    if (type === 'eat') lastEat = ctx.currentTime;
    try {
      // Short, dry synthesized feedback only; no music or loops.
      const oscillator = ctx.createOscillator(), gain = ctx.createGain();
      oscillator.type = type === 'eat' ? 'triangle' : 'sine';
      const now = ctx.currentTime, end = now + (type === 'death' ? .38 : .16);
      const freq = type === 'eat' ? [130, 63] : type === 'jump' ? [90, 180] : [95, 30];
      oscillator.frequency.setValueAtTime(freq[0], now);
      oscillator.frequency.exponentialRampToValueAtTime(freq[1], end);
      gain.gain.setValueAtTime(.0001, now);
      gain.gain.exponentialRampToValueAtTime(type === 'death' ? .085 : .045, now + .02);
      gain.gain.exponentialRampToValueAtTime(.0001, end);
      oscillator.connect(gain).connect(master);
      oscillator.start(now); oscillator.stop(end + .01);
    } catch {}
  }
  return {
    unlock, sound,
    get enabled() { return enabled; },
    toggle() {
      enabled = !enabled; saveSfxPreference(enabled);
      if (enabled) unlock();
      try { master?.gain.setValueAtTime(enabled?1:0,ctx.currentTime); } catch {}
      return enabled;
    },
    dispose() { try { ctx?.close().catch(() => {}); } catch {} },
  };
}

export function createUI({
  onStart = () => {},
  onPause = () => {},
  onRestart = () => {},
  onResume = () => {},
  onQualityToggle = () => {},
  onViewToggle = () => {},
} = {}) {
  const root = document.querySelector('#ui');
  if (!root) throw new Error('SAND MAW UI requires #ui');
  root.classList.add('sm-ui');
  root.innerHTML = markup;
  const el = Object.fromEntries([...root.querySelectorAll('[data-sm]')].map(node => [node.dataset.sm, node]));
  const canvas = document.querySelector('#canvas');
  const audio = makeAudio();
  const events = [];
  const on = (target, type, fn, options) => {
    if (!target) return;
    target.addEventListener(type, fn, options); events.push(() => target.removeEventListener(type, fn, options));
  };
  let mode = 'ready', lastState = null;
  const keys = new Set();
  let aim = { x: 0, z: 0 }, steeringOwner = 'neutral';
  // Track physical screen coordinates even while a steering key is held, so
  // a stationary pointer event (e.g. after a layout change) cannot reclaim aim.
  let lastMouse = null;
  const steeringKeys = new Set(['KeyA','KeyD','ArrowLeft','ArrowRight','KeyW','ArrowUp']);
  const keyboardHeld = () => {
    for (const code of steeringKeys) if (keys.has(code)) return true;
    return false;
  };
  let joy = { x: 0, z: 0, pointer: null };
  let mouseBoost = false, mouseJump = false;
  let jumpPending = false, lastSurgePress = -Infinity;
  const boostPointers = new Set(), divePointers = new Set(), driftPointers = new Set();
  let lastHud = -1e6, lastMap = -1e6, toastUntil = 0, toastPhase = null;
  const seenEvents = new WeakSet();
  let leaderHTML = '';
  let mapCtx;
  try { mapCtx = el.minimap.getContext('2d'); } catch {}
  const normalize = (x,z) => {
    const hypot = Math.hypot(x,z);
    return hypot > .001 ? {x: x/hypot, z: z/hypot} : {x: 0, z: 0};
  };
  const setKnob = (dx = 0,dy = 0) => { el.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`; };
  function resetInput() {
    keys.clear(); aim = {x:0,z:0}; steeringOwner = 'neutral'; joy = {x:0,z:0,pointer:null}; mouseBoost = mouseJump = false; jumpPending = false; lastSurgePress = -Infinity;
    boostPointers.clear(); divePointers.clear(); driftPointers.clear(); setKnob();
    el.boost.classList.remove('is-held'); el.dive.classList.remove('is-held'); el.drift.classList.remove('is-held'); for(const button of [el.boost,el.dive,el.drift])button.classList.remove('is-active'); el.joystick.classList.remove('is-held');
  }
  function dispatchPrimary() {
    audio.unlock();
    if (mode === 'ready') onStart();
    else if (mode === 'paused') onResume();
    else if (mode === 'dead' || mode === 'won') onRestart();
  }
  function togglePause() {
    if (mode === 'playing') onPause();
    else if (mode === 'paused') onResume();
  }
  on(el.primary, 'click', dispatchPrimary);
  on(el.secondary, 'click', () => { audio.unlock(); onRestart(); });
  on(el.pause, 'click', togglePause);
  on(el.rankToggle,'click',()=>{const open=el.rankToggle.getAttribute('aria-expanded')==='true';el.rankToggle.setAttribute('aria-expanded',String(!open));el.rankToggle.setAttribute('aria-label',open?'展开沙海排名':'收起沙海排名');el.leaders.hidden=open ? true : false;});
  const fullTarget=document.querySelector('#game') || document.documentElement;
  const syncFullscreen=()=>{const enabled=!!(document.fullscreenElement||document.webkitFullscreenElement);el.fullscreen.setAttribute('aria-label',enabled?'退出全屏':'进入全屏');el.fullscreen.setAttribute('aria-pressed',String(enabled));};
  async function toggleFullscreen(){
    try {
      if(document.fullscreenElement||document.webkitFullscreenElement){const exit=document.exitFullscreen||document.webkitExitFullscreen;await exit?.call(document);}
      else {const request=fullTarget?.requestFullscreen||fullTarget?.webkitRequestFullscreen;if(request) await request.call(fullTarget);else showToast('浏览器已使用最大可用画面','neutral');}
    }catch{showToast('此设备暂不支持全屏','neutral');}
    syncFullscreen();
  }
  on(el.fullscreen,'click',toggleFullscreen);
  on(document,'fullscreenchange',syncFullscreen);
  on(document,'webkitfullscreenchange',syncFullscreen);

  on(el.view, 'click', () => { onViewToggle(); el.view.blur(); });
  function setViewLabel(label){
    const value=String(label||'CINEMATIC VIEW');
    el.viewText.textContent=value;
    el.view.setAttribute('aria-label','切换镜头，当前 '+value);
  }
  on(el.quality, 'click', () => { onQualityToggle(); });
  on(el.menuQuality, 'click', () => { onQualityToggle(); });
  function setQualityLabel(label) {
    const text=String(label || '自动·3D');
    el.qualityText.textContent=text; el.menuQualityText.textContent=text;
    const aria='切换画质，当前'+text;
    el.quality.setAttribute('aria-label',aria); el.menuQuality.setAttribute('aria-label',aria);
  }
  function syncSfx() {
    const enabled = audio.enabled;
    el.sound.setAttribute('aria-label', enabled ? '关闭音效' : '开启音效');
    el.sound.setAttribute('aria-pressed', String(enabled));
    el.sound.classList.toggle('is-muted', !enabled);
    el.viewSfx.textContent=enabled?'SFX ON':'SFX OFF';el.viewSfx.setAttribute('aria-pressed',String(enabled));el.viewSfx.setAttribute('aria-label',enabled?'关闭音效':'开启音效');
  }
  function toggleSfx() { audio.toggle(); syncSfx(); }
  syncSfx();
  on(el.sound,'click',toggleSfx);on(el.viewSfx,'click',toggleSfx);
  const controls = new Set(['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftLeft','ShiftRight','Space','KeyJ','Escape','KeyP','KeyF']);
  on(window, 'keydown', ev => {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.code === 'Enter') {
      // Focused buttons dispatch their native clicks.
      if (ev.target instanceof HTMLButtonElement) return;
      if (mode !== 'playing' && !ev.repeat) { ev.preventDefault(); dispatchPrimary(); }
      return;
    }
    if (ev.code === 'KeyC' && !ev.repeat) { ev.preventDefault(); onViewToggle(); return; }
    if (ev.code === 'KeyF' && !ev.repeat) { ev.preventDefault(); toggleFullscreen(); return; }
    if (ev.code === 'Escape' || ev.code === 'KeyP') {
      if (mode === 'playing' || mode === 'paused') {
        ev.preventDefault(); if (!ev.repeat) togglePause();
      }
      return;
    }
    if (ev.code === 'KeyR' && ['dead','won','paused'].includes(mode) && !ev.repeat) {
      ev.preventDefault(); audio.unlock(); onRestart(); return;
    }
    if (mode !== 'playing' || !controls.has(ev.code)) return;
    // All gameplay keys work even after a menu button was clicked.
    ev.preventDefault();
    if ((ev.code === 'KeyJ') && !keys.has(ev.code) && !ev.repeat) jumpPending = true;
    keys.add(ev.code);
    if (steeringKeys.has(ev.code)) steeringOwner = 'keyboard';
  }, {passive:false});
  on(window, 'keyup', ev => keys.delete(ev.code));
  on(window, 'blur', resetInput);
  on(document, 'visibilitychange', () => { if (document.hidden) resetInput(); });
  on(window, 'pointermove', ev => {
    if (ev.pointerType !== 'mouse') return;
    const moved = lastMouse
      ? ev.clientX !== lastMouse.x || ev.clientY !== lastMouse.y
      : Boolean(ev.movementX || ev.movementY);
    lastMouse = {x:ev.clientX,y:ev.clientY};
    if (mode !== 'playing' || !moved || keyboardHeld() || joy.pointer !== null) return;
    const rect = canvas?.getBoundingClientRect() || {left:0,top:0,width:innerWidth,height:innerHeight};
    const x = ev.clientX - rect.left - rect.width*.5, z = ev.clientY - rect.top - rect.height*.5;
    aim = Math.hypot(x,z) > 18 ? normalize(x,z) : {x:0,z:0};
    steeringOwner = 'mouse';
  });
  // A click may arrive without an earlier move (including menu clicks).
  // Remember its position, but never grant it steering ownership.
  on(window, 'pointerdown', ev => {
    if (ev.pointerType === 'mouse') lastMouse = {x:ev.clientX,y:ev.clientY};
  }, {capture:true});
  on(canvas, 'pointerdown', ev => {
    if (mode !== 'playing' || ev.pointerType !== 'mouse') return;
    if (ev.button === 0) mouseBoost = true;
    if (ev.button === 2) { mouseJump = true; jumpPending = true; }
    if (ev.button === 0 || ev.button === 2) ev.preventDefault();
  }, {passive:false});
  on(window, 'pointerup', ev => { if (ev.pointerType === 'mouse') { if (ev.button === 0) mouseBoost = false; if (ev.button === 2) mouseJump = false; } });
  on(window, 'pointercancel', ev => { if (ev.pointerType === 'mouse') mouseBoost = mouseJump = false; });
  on(canvas, 'contextmenu', ev => ev.preventDefault());
  function moveJoy(ev) {
    const r = el.joystick.getBoundingClientRect(), radius = r.width * .31;
    const dx = ev.clientX - (r.left+r.width/2), dy = ev.clientY - (r.top+r.height/2);
    const distance = Math.hypot(dx,dy), n = normalize(dx,dy);
    const travel = Math.min(distance, radius);
    setKnob(n.x*travel,n.z*travel);
    const gain = distance < 9 ? 0 : Math.min(1,(distance-9)/Math.max(1,radius-9));
    joy.x=n.x*gain; joy.z=n.z*gain;
  }
  on(el.joystick, 'pointerdown', ev => {
    if (mode !== 'playing' || joy.pointer !== null) return;
    ev.preventDefault(); joy.pointer = ev.pointerId; steeringOwner = 'touch'; el.joystick.classList.add('is-held');
    try { el.joystick.setPointerCapture(ev.pointerId); } catch {}
    moveJoy(ev);
  }, {passive:false});
  on(el.joystick, 'pointermove', ev => { if (ev.pointerId === joy.pointer) { ev.preventDefault(); moveJoy(ev); } }, {passive:false});
  const releaseJoy = ev => {
    if (ev.pointerId !== joy.pointer) return;
    joy = {x:0,z:0,pointer:null}; steeringOwner = keyboardHeld() ? 'keyboard' : 'neutral';
    setKnob(); el.joystick.classList.remove('is-held');
  };
  for (const event of ['pointerup','pointercancel','lostpointercapture']) on(el.joystick,event,releaseJoy);
  // Keep release handling at window scope as a fallback for failed pointer capture.
  on(window,'pointerup',releaseJoy); on(window,'pointercancel',releaseJoy);
  function bindAction(button, pointers, isSurge) {
    on(button,'pointerdown', ev => {
      if (mode !== 'playing') return;
      ev.preventDefault(); ev.stopPropagation();
      if (isSurge && pointers.size === 0 && ev.pointerType !== "mouse") { const now=performance.now(); if(now-lastSurgePress<=330){jumpPending=true;lastSurgePress=-Infinity;}else lastSurgePress=now; }
      pointers.add(ev.pointerId);
      button.classList.add('is-held');
      try { button.setPointerCapture(ev.pointerId); } catch {}
    }, {passive:false});
    const release = ev => {
      pointers.delete(ev.pointerId);
      button.classList.toggle('is-held',pointers.size > 0);
    };
    for (const event of ['pointerup','pointercancel','lostpointercapture']) on(button,event,release);
    on(window,'pointerup',release); on(window,'pointercancel',release);
  }
  bindAction(el.boost,boostPointers,true); bindAction(el.dive,divePointers,false); bindAction(el.drift,driftPointers,false);
  function showToast(message,type,now=performance.now(),phase=null) {
    el.toast.textContent = message; el.toast.dataset.kind = type || 'neutral'; el.toast.classList.add('is-visible');
    toastPhase=phase;toastUntil=now+(phase==='emerging'?900:1600);
  }
  function clearToast(){
    toastUntil=0;toastPhase=null;
    el.toast.classList.remove('is-visible');el.toast.textContent='';delete el.toast.dataset.kind;
  }
  function syncResults(state){
    el.finalScore.textContent=fmt(state?.score);
    el.finalMass.textContent=fmt(state?.player?.mass);
    el.finalTime.textContent=duration(state?.elapsed);
  }
  function readInput() {
    if (mode !== 'playing') return {x:0,z:0,boost:false,jump:false,dive:false,drift:false,steer:0};
    const x = Number(keys.has('KeyD')||keys.has('ArrowRight')) - Number(keys.has('KeyA')||keys.has('ArrowLeft'));
    const z = -Number(keys.has('KeyW')||keys.has('ArrowUp'));
    // An active relative control always outranks mouse aim, even when the
    // net turn is zero. Releasing it never restores the previous mouse aim.
    const keyboard = keyboardHeld();
    const touch = !keyboard && joy.pointer !== null;
    const direction = keyboard ? normalize(x,z) : touch ? normalize(joy.x,joy.z) :
      steeringOwner === 'mouse' ? aim : {x:0,z:0};
    const boost = keys.has('Space') || mouseBoost || boostPointers.size>0;
    const jump = jumpPending || keys.has('KeyJ') || mouseJump;
    const dive = keys.has('KeyS') || keys.has('ArrowDown') || divePointers.size>0;
    const drift = keys.has('ShiftLeft') || keys.has('ShiftRight') || driftPointers.size>0;
    const steer = keyboard ? x : touch ? joy.x : steeringOwner === 'mouse' ? undefined : 0;
    jumpPending=false;
    el.boost.classList.toggle('is-active',boost); el.dive.classList.toggle('is-active',dive); el.drift.classList.toggle('is-active',drift);
    return {x:direction.x,z:direction.z,boost,jump,dive,drift,steer};
  }
  function drawMap(state) {
    if (!mapCtx) return;
    const c=mapCtx,w=el.minimap.width,h=el.minimap.height,half=(state.worldSize||192)/2,scale=(w-16)/(2*half);
    c.clearRect(0,0,w,h); c.fillStyle='rgba(22,19,15,.78)'; c.fillRect(0,0,w,h);
    c.strokeStyle='rgba(220,177,110,.15)'; c.lineWidth=1;
    for(let i=1;i<4;i++){c.beginPath();c.moveTo(w*i/4,0);c.lineTo(w*i/4,h);c.stroke();c.beginPath();c.moveTo(0,h*i/4);c.lineTo(w,h*i/4);c.stroke();}
    c.strokeStyle='rgba(220,177,110,.38)';c.strokeRect(7.5,7.5,w-15,h-15);
    const player=state.player, worms=state.worms||[];
    for(const worm of worms){
      if(!worm.alive || worm.id===player.id) continue;
      c.fillStyle=worm.mass>player.mass*1.25?'rgba(236,113,67,.82)':'rgba(222,188,120,.62)';
      c.beginPath();c.arc(w/2+worm.x*scale,h/2+worm.z*scale,Math.max(1.6,Math.min(4,Number(worm.size)||2)),0,Math.PI*2);c.fill();
    }
    const x=w/2+player.x*scale,y=h/2+player.z*scale;
    c.strokeStyle=player.diving||player.diveDepth>.25?'#dcb17a':'#fff2d3';c.lineWidth=1.5;c.setLineDash(player.diving||player.diveDepth>.25?[2,2]:[]);c.beginPath();c.arc(x,y,5,0,Math.PI*2);c.stroke();c.setLineDash([]);
    c.fillStyle=player.diving||player.diveDepth>.25?'#c59560':'#ffcf80';c.beginPath();c.arc(x,y,2.5,0,Math.PI*2);c.fill();
  }
  function update(state) {
    if (!state?.player) return;
    const now=performance.now(), player=state.player;
    if(lastState?.player!==player){clearToast();lastHud=-1e6;}
    lastState=state;
    const terminal=mode==='dead'||mode==='won'||player.alive===false;
    if(terminal)clearToast();
    if(mode==='dead'||mode==='won')syncResults(state);
    for (const event of state.events || []) {
      if (!event || typeof event !== 'object' || event.id !== player.id || seenEvents.has(event)) continue;
      seenEvents.add(event);
      if(event.type==='death'){audio.sound('death');clearToast();continue;}
      if(terminal||mode!=='playing')continue;
      if (event.type === 'eat') {
        audio.sound('eat');
        if(event.kind==='worm') showToast(`+ ${fmt(event.value)} · 吞噬`,'eat',now);
      } else if(event.type==='jump') {audio.sound('jump'); showToast('破沙而出','jump',now);}
      else if(event.type==='dive-enter') showToast('潜入沙层 · 按住继续','jump',now);
      else if(event.type==='dive-deep') showToast('沙下潜行','jump',now);
      else if(event.type==='dive-surface'&&player.diveState==='emerging') showToast(player.diveLocked?'能量耗尽 · 正在浮出':'正在浮出沙面','jump',now,'emerging');
      else if(event.type==='dive-exit'&&toastPhase==='emerging')clearToast();
    }
    if(toastUntil&&(now>=toastUntil||(toastPhase==='emerging'&&player.diveState!=='emerging')))clearToast();
    // Text writes only need 10Hz; frame input and effects remain immediate.
    if(now-lastHud>=100 || mode!=='playing'){
      lastHud=now;
      el.timer.textContent=duration(state.elapsed);
      el.length.textContent=fmt((player.length||13)*5); el.mass.textContent=fmt(player.mass); el.score.textContent=fmt(state.score);
      const energy=Math.max(0,Math.min(100,Math.round(player.energy ?? 100)));
      el.energy.textContent=energy+'%'; el.energyTrack.setAttribute('aria-valuenow',String(energy)); el.energyBar.style.transform=`scaleX(${energy/100})`;
      el.energyTrack.classList.toggle('is-low',energy<25);
      el.protection.hidden=!(player.invulnerable>0 && mode==='playing');
      el.protection.textContent='保护 '+Math.ceil(player.invulnerable||0)+'s';
      const phase=player.diveState;
      const depthMeters=Math.round((player.diveDepth||0)*5);
      el.stage.textContent=mode==='dead'||player.alive===false?'已死亡 · 对局结束':mode==='won'?'沙海霸主 · 对局结束':phase==='submerged'?'沙下潜行 · 深 '+depthMeters+'m':phase==='entering'?'下潜中 · 深 '+depthMeters+'m':phase==='emerging'?'浮出沙面 · 深 '+depthMeters+'m':player.diveLocked?'能量恢复 · 松开潜沙键':(player.jumpHeight||0)>.1?'越丘 · 腾空':player.drifting?'漂移':player.boosting?'冲刺':'骑乘中';
      const worms=(state.worms||[]).filter(w=>w.alive).sort((a,b)=>b.mass-a.mass);
      const index=worms.findIndex(w=>w.id===player.id);
      el.rankTotal.textContent=terminal?'对局结束':index>=0?`#${index+1} / ${worms.length}`:`— / ${worms.length}`;
      let top=worms.slice(0,4);
      if(index>=4) top=[...worms.slice(0,3),player];
      const html=top.map((worm)=>{
        const rank=worms.findIndex(w=>w.id===worm.id)+1;
        const isPlayer=worm.id===player.id;
        const name=isPlayer?'你 / YOU':(worm.name||`沙虫 ${String(worm.id).replace(/^worm[_-]?/,'')}`);
        return `<li class="${isPlayer?'is-player':''}"><span>${String(rank).padStart(2,'0')}</span><b>${esc(name)}</b><span>${fmt(worm.mass)}</span></li>`;
      }).join('');
      if(leaderHTML!==html){el.leaders.innerHTML=html;leaderHTML=html;}
    }
    if(now-lastMap>160){lastMap=now;drawMap(state);}
  }
  function setMode(next) {
    if(!['ready','playing','paused','dead','won'].includes(next)) return;
    const changed=mode!==next;
    if(changed){resetInput();clearToast();lastHud=-1e6;}
    mode=next; root.dataset.mode=next; root.classList.toggle('is-playing',next==='playing');
    el.menu.hidden=next==='playing'; el.pause.hidden=next!=='playing'; el.secondary.hidden=next!=='paused';
    el.result.hidden=next!=='dead'&&next!=='won'; el.menuHints.hidden=next!=='ready';
    if(next==='playing') {
      if(changed && document.activeElement instanceof HTMLElement && root.contains(document.activeElement)) document.activeElement.blur();
      return;
    }
    if(next==='ready'){
      el.menuKicker.textContent='荒沙之下 · 捕食者苏醒'; el.title.innerHTML='SAND <span>MAW</span>';
      el.subtitle.textContent='沙 海 巨 噬'; el.description.innerHTML='骑乘沙虫，穿越沙丘，吞噬成长。';
      el.primaryText.textContent='进入沙海';
    } else if(next==='paused'){
      el.menuKicker.textContent='沙海暂时沉寂'; el.title.innerHTML='PAUSE<span>D</span>'; el.subtitle.textContent='游 戏 暂 停';
      el.description.textContent='捕食还未结束，沙海正在等待。'; el.primaryText.textContent='继续捕猎';
    } else {
      const won=next==='won';
      el.menuKicker.textContent=won?'荒漠已在你脚下':'一次狩猎的结束'; el.title.innerHTML=won?'APEX <span>MAW</span>':'FALLEN <span>MAW</span>';
      el.subtitle.textContent=won?'沙 海 霸 主':'猎 食 终 止'; el.description.textContent=won?'沙海已见证你的崛起。':'沙海中总有更大的沙虫。再次从沙下苏醒。';
      el.primaryText.textContent='重新进入沙海';
      syncResults(lastState);
    }
    if(changed && next!=='ready') { try{el.primary.focus({preventScroll:true});}catch{} }
  }
  setMode('ready');
  return {
    readInput, update, setMode, setQualityLabel, setViewLabel,
    dispose(){resetInput();events.splice(0).forEach(remove=>remove());audio.dispose();root.innerHTML='';root.classList.remove('sm-ui','is-playing');delete root.dataset.mode;},
  };
}
