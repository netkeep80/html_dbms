'use strict';
// External N1/P0 witness only. No production imports. Bounded retained JS output,
// not a hard guarantee about the native stream's internal allocations.
async function bounded(input,kind,max,chunkSize=4096,stats={}){
 let at=0,n=0,parts=[];
 const stream=new ReadableStream({pull(c){
  if(at===input.length){c.close();return;}
  const end=Math.min(input.length,at+chunkSize);
  c.enqueue(input.subarray(at,end));at=end;stats.supplied=at;
 }});
 const codec=kind==='encode'?new CompressionStream('deflate-raw'):new DecompressionStream('deflate-raw');
 const reader=stream.pipeThrough(codec).getReader();
 try{
  while(true){
   const {done,value}=await reader.read();if(done)break;
   stats.maxChunk=Math.max(stats.maxChunk||0,value.length);
   if(n+value.length>max){stats.refused=true;throw Object.assign(Error('Output budget'),{code:'RESOURCE_LIMIT'});}
   n+=value.length;parts.push(value);stats.retained=n;
  }
  const out=new Uint8Array(n);let pos=0;for(const p of parts){out.set(p,pos);pos+=p.length;}
  stats.complete=true;return out;
 }catch(e){parts=[];try{await reader.cancel(e);stats.cancelled=true;}catch{}throw e;}
 finally{reader.releaseLock();}
}
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const unhex=s=>Uint8Array.from(s.match(/../g)||[],x=>parseInt(x,16));
const b64=b=>btoa(Array.from(b,x=>String.fromCharCode(x)).join('')).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');
const unb64=s=>Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),x=>x.charCodeAt(0));
const cat=(...parts)=>{const a=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let at=0;for(const p of parts){a.set(p,at);at+=p.length;}return a;};
const sha=async b=>new Uint8Array(await crypto.subtle.digest('SHA-256',b));
async function cryptoVector(C,previous){
 const h=await sha(C),id=(await sha(previous?unb64(previous):h)).slice(0,16);
 const key=await crypto.subtle.importKey('raw',h,'AES-GCM',false,['encrypt']);
 const ct=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,C));
 return {hash:hex(h),id:hex(id),head:b64(cat(id,h)),ciphertext:b64(ct)};
}
async function openVector(head,ciphertext,max,stats={}){
 const h=unb64(head),id=h.slice(0,16),digest=h.slice(16);
 const key=await crypto.subtle.importKey('raw',digest,'AES-GCM',false,['decrypt']);
 const C=new Uint8Array(await crypto.subtle.decrypt({name:'AES-GCM',iv:id.slice(0,12),tagLength:128},key,unb64(ciphertext)));
 if(hex(await sha(C))!==hex(digest))throw Object.assign(Error('Hash mismatch'),{code:'HASH_MISMATCH'});
 stats.inflateStarted=true;return bounded(C,'decode',max,4096,stats);
}
async function probe(corpus,golden){
 const check=(v,m)=>{if(!v)throw Error(m);};
 const outcomes=[],native=[];
 for(const item of corpus){
  const B=unhex(item.B),C=unhex(item.C);
  check(hex(await bounded(C,'decode',B.length))===item.B,'Python -> native '+item.name);
  const encoded=await bounded(B,'encode',B.length+65536);
  native.push({name:item.name,B:item.B,C:hex(encoded),bytes:encoded.length,pythonBytes:C.length,same:hex(encoded)===item.C});
  check(hex(await bounded(encoded,'decode',B.length))===item.B,'native roundtrip '+item.name);
 }
 const sample=unhex(golden[0].compressed),wrapper=unhex(corpus.find(x=>x.name==='short').zlib),gzip=unhex(corpus.find(x=>x.name==='short').gzip);
 check((await bounded(Uint8Array.of(3,252),'decode',0)).length===0,'RFC1951 final padding bits ignored');
 for(const [name,data] of [['malformed',Uint8Array.of(7)],['bad-stored-length',Uint8Array.of(1,1,0,0,0,97)],['truncated',sample.slice(0,-1)],['trailing',cat(sample,Uint8Array.of(0))],['concatenated',cat(sample,sample)],['zlib-wrapper',wrapper],['gzip-wrapper',gzip],['empty-input',new Uint8Array()]]){
  for(const chunk of [1,4096]){
   try{await bounded(data,'decode',1024,chunk);outcomes.push({name,chunk,rejected:false});}
   catch(e){outcomes.push({name,chunk,rejected:true,code:e.code||e.name});}
  }
 }
 // Fixed golden C identity, not encoder equality. Independent Python AESGCM expected bytes.
 let prev=null;
 for(const g of golden){
  const v=await cryptoVector(unhex(g.compressed),prev);
  for(const k of ['hash','id','head','ciphertext'])check(v[k]===g[k],'golden '+k);
  const s={};check(new TextDecoder('utf-8',{fatal:true}).decode(await openVector(g.head,g.ciphertext,g.B,s))===g.json,'golden decrypt');
  check(s.inflateStarted,'golden authenticated');prev=g.head;
 }
 const g=golden[0],tamper=unb64(g.ciphertext);tamper[0]^=1;let stats={},rejected=false;
 try{await openVector(g.head,b64(tamper),g.B,stats);}catch{rejected=true;}
 check(rejected&&!stats.inflateStarted,'GCM before inflate');
 const fake=unb64(g.head);fake[16]^=1;
 const key=await crypto.subtle.importKey('raw',fake.slice(16),'AES-GCM',false,['encrypt']);
 const badCt=new Uint8Array(await crypto.subtle.encrypt({name:'AES-GCM',iv:fake.slice(0,12),tagLength:128},key,sample));
 stats={};rejected=false;
 try{await openVector(b64(fake),b64(badCt),g.B,stats);}catch(e){rejected=e.code==='HASH_MISMATCH';}
 check(rejected&&!stats.inflateStarted,'SHA before inflate');
 // Authenticated invalid stream is not a GCM/hash failure.
 const malformed=await cryptoVector(Uint8Array.of(7),null);stats={};rejected=false;
 try{await openVector(malformed.head,malformed.ciphertext,1024,stats);}catch{rejected=true;}
 check(rejected&&stats.inflateStarted,'authenticated malformed C reaches inflate only after SHA');
 const bomb=new Uint8Array(1024*1024);const compressed=await bounded(bomb,'encode',bomb.length+65536);
 const bombVector=await cryptoVector(compressed,null);
 const lim={};rejected=false;try{await openVector(bombVector.head,bombVector.ciphertext,65536,lim);}catch(e){rejected=e.code==='RESOURCE_LIMIT';}
 check(rejected&&lim.inflateStarted&&lim.refused&&(lim.retained||0)<=65536&&!lim.complete,'authenticated bounded bomb');
 const exact={};check((await bounded(compressed,'decode',bomb.length,4096,exact)).length===bomb.length,'exact output cap');
 const below={};rejected=false;try{await bounded(compressed,'decode',bomb.length-1,4096,below);}catch(e){rejected=e.code==='RESOURCE_LIMIT';}
 check(rejected&&!below.complete&&(below.retained||0)<=bomb.length-1,'one below');
 const encodeBelow={};rejected=false;try{await bounded(bomb,'encode',compressed.length-1,4096,encodeBelow);}catch(e){rejected=e.code==='RESOURCE_LIMIT';}
 check(rejected&&!encodeBelow.complete&&(encodeBelow.retained||0)<compressed.length,'bounded compressed output');
 return {native,outcomes,encodeBelow,bomb:{C:compressed.length,U:bomb.length,limit:65536,observed:lim,exact,below},golden:golden.length,strict:outcomes.every(x=>x.rejected)};
}
module.exports={bounded,probe,cryptoVector,unhex,hex};
