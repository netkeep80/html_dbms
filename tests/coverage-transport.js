/* Test-copy transport only. Install after the original browser-core/bootstrap code. */
(()=>{
 if(typeof window==='undefined')return;
 if(globalThis.__hdbmsCoverageControl)throw Error('Duplicate coverage transport');
 let paused=false,inSink=false,sent=0,terminal=false;
 const snapshot=()=>{const result={};for(const [name,c] of Object.entries(globalThis.__coverage__||{}))result[name]={hash:c.hash,s:c.s,f:c.f,b:c.b};return result;};
 const emit=console.debug.bind(console),realm=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-'),child=window!==top;
 function flush(force=false,reason='sample'){
  if(terminal||paused&&!force)return null;const data=snapshot();if(!Object.keys(data).length)return null;
  inSink=true;
  try{const seq=++sent;emit('HDBMS-COVERAGE/2 '+JSON.stringify({realm,seq,reason,child,data}));if(reason==='terminal')terminal=true;return {realm,seq};}
  finally{inSink=false;}
 }
 const status=()=>({paused,pending:false,inSink,sent,realm});
 // In the instrumented bootstrap this is registered AFTER its native revoke
 // handler. Synthetic pagehide is a sample, not the end of a real document.
 addEventListener('pagehide',e=>{
  flush(true,e.isTrusted?'terminal':'sample');
  if(e.isTrusted)console.info('HDBMS-COVERAGE-LIFECYCLE '+JSON.stringify({event:'hide-exit',realm,sent}));
 });
 Object.defineProperty(globalThis,'__hdbmsCoverageControl',{value:Object.freeze({
  status,checkpoint(){return flush(true);},
  pause(){if(paused)throw Error('Coverage transport already paused');paused=true;return status();},
  resume(){if(!paused)throw Error('Coverage transport not paused');paused=false;flush();return status();}
 })});
 flush(true,'start');setInterval(()=>flush(),100);
})();
