// Await a real frame, or fail closed. Never simulate a frame or keep a hidden tab active.
export function boundedRaf({signal,deadline,guard,now=()=>performance.now(),
 requestFrame=cb=>requestAnimationFrame(cb),cancelFrame=id=>cancelAnimationFrame(id),
 setTimer=(cb,ms)=>setTimeout(cb,ms),clearTimer=id=>clearTimeout(id)}){
 return new Promise((resolve,reject)=>{
  let frame=null,timer=null,settled=false;
  const cleanup=()=>{if(frame!==null)cancelFrame(frame);if(timer!==null)clearTimer(timer);signal.removeEventListener('abort',abort);};
  const finish=error=>{if(settled)return;settled=true;cleanup();error?reject(error):resolve();};
  const abort=()=>finish(Error(String(signal.reason||'cancelled')));
  const verify=()=>{
   if(signal.aborted)throw Error(String(signal.reason||'cancelled'));
   guard();
   if(now()>=deadline)throw Error('time budget exceeded');
  };
  try{
   verify();signal.addEventListener('abort',abort,{once:true});
   timer=setTimer(()=>finish(Error('time budget exceeded waiting for frame')),Math.max(0,deadline-now()));
   frame=requestFrame(()=>{try{verify();finish();}catch(error){finish(error);}});
  }catch(error){finish(error);}
 });
}
