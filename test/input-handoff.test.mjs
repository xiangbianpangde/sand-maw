import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createUI } from '../src/ui.js';
import { toWorldInput } from '../src/input.js';
import { createGame, updateGame } from '../src/gameplay.js';

// Small event/DOM fixture exercises the real createUI listeners and readInput
// without a WebGL context. It intentionally does not claim browser coverage.
function harness(t) {
  class Node extends EventTarget {
    dataset = {}; style = {}; hidden = false;
    classList = { add(){}, remove(){}, toggle(){} };
    setAttribute() {}
    getAttribute() { return null; }
    focus() {}
    blur() {}
    contains() { return false; }
    getContext() { return null; }
    setPointerCapture() {}
    getBoundingClientRect() { return {left:0,top:0,width:800,height:600}; }
  }
  const window = new Node(), document = new Node(), canvas = new Node(), root = new Node();
  const elements = {};
  root.querySelectorAll = () => Array.from(root.innerHTML.matchAll(/data-sm="([^"]+)"/g), ([,name]) =>
    elements[name] ||= Object.assign(new Node(), {dataset:{sm:name}}));
  document.querySelector = selector => ({'#ui':root,'#canvas':canvas}[selector] || null);
  document.documentElement = root;
  const globals = {window,document,HTMLElement:Node,HTMLButtonElement:Node};
  const previous = Object.fromEntries(Object.keys(globals).map(key => [key,Object.getOwnPropertyDescriptor(globalThis,key)]));
  for (const [key,value] of Object.entries(globals)) Object.defineProperty(globalThis,key,{value,writable:true,configurable:true});
  const ui = createUI();
  ui.setMode('playing');
  t.after(() => {
    ui.dispose();
    for (const [key,descriptor] of Object.entries(previous)) {
      if (descriptor) Object.defineProperty(globalThis,key,descriptor); else delete globalThis[key];
    }
  });
  function emit(target,type,properties={}) {
    const event = new Event(type,{cancelable:true});
    Object.assign(event,properties);
    target.dispatchEvent(event);
  }
  const move = (x,y,dx=1,dy=0) => emit(window,'pointermove',{pointerType:'mouse',clientX:x,clientY:y,movementX:dx,movementY:dy});
  const key = (code,down=true) => emit(window,down?'keydown':'keyup',{code});
  const mouse = (button,down=true,x=700,y=300) => {
    const event = {pointerType:'mouse',button,clientX:x,clientY:y};
    emit(window,down?'pointerdown':'pointerup',event);
    if (down) emit(canvas,'pointerdown',event);
  };
  const raw = ui.readInput;
  return {window,document,elements,ui,emit,move,key,mouse,raw};
}
const close = (actual,expected) => assert.ok(Math.abs(Math.atan2(Math.sin(actual-expected),Math.cos(actual-expected))) < 1e-8, `${actual} != ${expected}`);
const angleDelta = (a,b) => Math.atan2(Math.sin(a-b),Math.cos(a-b));

test('mouse placement then one second of each keyboard turn does not resume cached pointer steering', t => {
  const h = harness(t);
  const g = createGame({seed:14261226,aiCount:0,foodCount:0,worldSize:2000});
  g.status='playing';
  // Deliberately aim and then hold/release A and D, as in Issue #4.
  const tick = (n, heading) => {
    for (let i=0;i<n;i++) updateGame(g,toWorldInput(h.raw(),heading),1/60);
  };
  for (const [code,sign] of [['KeyA',-1],['KeyD',1],['ArrowLeft',-1],['ArrowRight',1]]) {
    h.move(680,220); tick(4,0);
    const before = g.player.angle;
    h.key(code);
    assert.equal(h.raw().steer,sign);
    // Keyboard takes precedence over even new mouse movement while held.
    h.move(700,470); tick(60,0);
    assert.ok(angleDelta(g.player.angle,before)*sign > .25);
    const released = g.player.angle;
    h.key(code,false);
    h.move(700,470); // duplicate stationary pointer event must not reactivate
    assert.equal(h.raw().steer,0);
    // Varying camera heading must not change relative neutral steering.
    tick(60,1.1); close(g.player.angle,released);
    h.move(699,470); // deliberate new position after release
    const input = h.raw();
    assert.equal(input.steer,undefined);
    const world = toWorldInput(input,0);
    const target = Math.atan2(world.z,world.x);
    const error = Math.abs(angleDelta(target,g.player.angle));
    assert.ok(error > .05);
    tick(10,0);
    assert.ok(Math.abs(angleDelta(target,g.player.angle)) < error);
  }
});

test('opposed keys stay neutral; non-steering keys and mouse actions do not switch owner', t => {
  const h = harness(t);
  h.key('KeyA'); h.key('KeyA',false);
  h.move(700,300,0,0); // initial stationary event after keyboard-only start
  assert.equal(h.raw().steer,0);
  h.move(699,300);
  assert.equal(h.raw().steer,undefined);
  h.key('KeyA'); h.key('KeyD'); assert.equal(h.raw().steer,0);
  h.key('KeyA',false); assert.equal(h.raw().steer,1);
  h.key('KeyD',false); assert.equal(h.raw().steer,0);
  h.key('KeyW'); assert.equal(h.raw().steer,0); h.key('KeyW',false);
  h.mouse(0); assert.equal(h.raw().boost,true); assert.equal(h.raw().steer,0);
  h.mouse(0,false); assert.equal(h.raw().boost,false);
  h.mouse(2); h.mouse(2,false); // jump pending still works after quick click
  assert.equal(h.raw().jump,true); assert.equal(h.raw().jump,false);
  assert.equal(h.raw().steer,0);
  h.key('KeyS'); h.key('Space'); h.key('ShiftLeft'); h.key('KeyJ');
  const action = toWorldInput(h.raw(),1);
  assert.equal(action.steer,0); assert.equal(action.dive,true);
  assert.equal(action.jump,true); assert.equal(action.boost,false); assert.equal(action.drift,false);
  for (const code of ['KeyS','Space','ShiftLeft','KeyJ']) h.key(code,false);
  h.move(650,300); assert.equal(h.raw().steer,undefined);
  h.key('Space'); assert.equal(h.raw().boost,true); assert.equal(h.raw().steer,undefined);
  h.move(400,300); const centered = toWorldInput(h.raw(),1);
  assert.equal(Math.hypot(centered.x,centered.z),0);
});

test('touch steering and actions retain independent intent; reset/compat input remains neutral', t => {
  const h = harness(t);
  const pointer = (target,type,id,x=700,y=300) =>
    h.emit(target,type,{pointerType:'touch',pointerId:id,clientX:x,clientY:y});
  h.move(100,100);
  pointer(h.elements.joystick,'pointerdown',1);
  assert.equal(h.raw().steer,1);
  pointer(h.elements.dive,'pointerdown',2);
  assert.equal(h.raw().dive,true); assert.equal(h.raw().steer,1);
  pointer(h.elements.dive,'pointerup',2);
  assert.equal(h.raw().dive,false);
  h.move(699,300); // cannot reclaim while joystick captured
  pointer(h.window,'pointercancel',1);
  assert.equal(h.raw().steer,0);
  h.move(699,300); assert.equal(h.raw().steer,0);
  h.move(698,300); assert.equal(h.raw().steer,undefined);
  t.mock.method(performance,'now',()=>1000);
  pointer(h.elements.boost,'pointerdown',3); pointer(h.elements.boost,'pointerup',3);
  pointer(h.elements.boost,'pointerdown',4); pointer(h.elements.boost,'pointerup',4);
  assert.equal(h.raw().jump,true); assert.equal(h.raw().jump,false);
  h.emit(h.window,'blur');
  assert.equal(h.raw().steer,0);
  h.move(698,300); assert.equal(h.raw().steer,0);
  h.move(697,300); assert.equal(h.raw().steer,undefined);
  h.ui.setMode('paused'); h.ui.setMode('playing');
  assert.equal(h.raw().steer,0);
  // Both 3D and compat paths use this world-input conversion. Neutral is
  // independent of the renderer-specific camera heading.
  for (const heading of [0,1,Math.PI]) assert.deepEqual(toWorldInput(h.raw(),heading),
    {x:0,z:0,steer:0,boost:false,jump:false,dive:false,drift:false});
});
