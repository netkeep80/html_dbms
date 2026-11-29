/* HTML_DBMS/5. Единая темпоральная JSON-БД. Никаких старых wire/API режимов. */
const VERSION='HTML_DBMS/5',MiB=1024*1024,MAX_RECORDS=200000,MAX_PATCH=10000,MAX_DEPTH=32;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}),subtle=globalThis.crypto.subtle;
const LIMITS=Object.freeze({stateBytes:32*MiB,stateNodes:500000,depth:MAX_DEPTH,recordBytes:40*MiB,recordNodes:600000,patchWork:128*MiB,replayWork:1024*MiB,reverseBytes:128*MiB,replayBytes:128*MiB,replayNodes:1000000,replayEvents:20000,encodeWork:512*MiB,proofBytes:32*MiB+16384,proofNodes:500000,containerBytes:64*MiB,temporaryBytes:256*MiB,debugBytes:16*MiB,debugNodes:250000,dictionaryBytes:16384});
const STATE={bytes:LIMITS.stateBytes,nodes:LIMITS.stateNodes,depth:MAX_DEPTH},RECORD={bytes:LIMITS.recordBytes,nodes:LIMITS.recordNodes,depth:MAX_DEPTH};
const units=m=>m.bytes+16*m.nodes;
// Локальная работа, независимо от нормативных счётчиков истории.
function spend(b,n){if(b){resource(Number.isSafeInteger(n)&&n>=0&&b.work+n<=b.limit,'Local work budget');if(b.parent)spend(b.parent,n);b.work+=n;}}
function temporary(...sizes){resource(sizes.every(n=>Number.isSafeInteger(n)&&n>=0)&&sizes.reduce((a,b)=>a+b,0)<=LIMITS.temporaryBytes,'Temporary byte reservation');}
let measurement=null;
function instrument(k){if(measurement)measurement[k]=(measurement[k]||0)+1;}
// Только внешний тестовый API Node; browser-core.js не экспортирует его.
function measureOperations(){measurement={sha:0,encrypt:0,decrypt:0,headDecode:0,storeScan:0};return ()=>{const m=measurement;measurement=null;return {...m};};}
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
function error(code, message, more={}) { return Object.assign(new Error(message), {code, ...more}); }
function ensure(ok, code, message) { if (!ok) throw error(code, message); }
function plain(x) { return x !== null && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null); }
function resource(ok,message){ensure(ok,'RESOURCE_LIMIT',message);}
// Скалярная оценка работы: сериализованные байты и 16 единиц на значение, плюс учёт отдельных операций.
function sizeCheck(m,limits=STATE){resource(m.bytes<=limits.bytes,'Materialized JSON byte limit exceeded');resource(m.nodes<=limits.nodes,'JSON node limit exceeded');resource(m.depth<=limits.depth,'JSON depth exceeded');}
// Точный размер JSON-строки в UTF-8 без выделения экранированной копии.
function quotedBytes(s,max,b){
 resource(s.length+2<=max,'JSON byte limit exceeded');spend(b,s.length+2);
 // Неэкранируемый ASCII измеряется быстрым проходом без посимвольной ветки.
 if(/^[\x20-\x21\x23-\x5b\x5d-\x7f]*$/.test(s))return s.length+2;
 let n=2;for(let i=0;i<s.length;i++){
  const c=s.charCodeAt(i);
  if(c===34||c===92||c===8||c===9||c===10||c===12||c===13)n+=2;
  else if(c<32)n+=6;
  else if(c<128)n++;
  else if(c<2048)n+=2;
  else if(c>=0xd800&&c<=0xdbff&&s.charCodeAt(i+1)>=0xdc00&&s.charCodeAt(i+1)<=0xdfff){n+=4;i++;}
  else if(c>=0xd800&&c<=0xdfff)throw error('INVALID_JSON','Isolated surrogate');
  else n+=3;
  resource(n<=max,'JSON byte limit exceeded');
 }
 spend(b,n-s.length-2);return n;
}
function measureJson(x,limits=STATE,b){
 const m={bytes:0,nodes:0,depth:0},seen=new Set();
 function bytes(n){m.bytes+=n;resource(m.bytes<=limits.bytes,'JSON byte limit exceeded');spend(b,n);}
 function string(s){m.bytes+=quotedBytes(s,limits.bytes-m.bytes,b);}
 function walk(v,depth){
  m.nodes++;m.depth=Math.max(m.depth,depth);resource(m.nodes<=limits.nodes,'JSON node limit exceeded');resource(depth<=limits.depth,'JSON depth exceeded');spend(b,16);
  if(v===null){bytes(4);return;}if(typeof v==='string'){string(v);return;}if(typeof v==='boolean'){bytes(v?4:5);return;}
  if(typeof v==='number'){ensure(validNumber(v),'INVALID_NUMBER','Number outside N0');bytes(String(v).length);return;}
  ensure(Array.isArray(v)||plain(v),'INVALID_JSON','Only JSON values allowed');ensure(!seen.has(v),'INVALID_JSON','Cyclic value');seen.add(v);
  const array=Array.isArray(v);if(array)resource(v.length<=limits.nodes-m.nodes,'JSON node limit exceeded');
  const keys=Reflect.ownKeys(v),count=array?v.length:keys.length;
  resource(count<=limits.nodes-m.nodes,'JSON node limit exceeded');bytes(2+Math.max(0,count-1));
  if(array)ensure(keys.length===v.length+1,'INVALID_JSON','Sparse or decorated array');
  for(let i=0;i<count;i++){const k=array?String(i):keys[i];ensure(typeof k==='string','INVALID_JSON','Symbol property');const d=Object.getOwnPropertyDescriptor(v,k);ensure(d&&own(d,'value')&&d.enumerable,'INVALID_JSON','Hidden property or accessor');if(!array){string(k);bytes(1);}walk(d.value,depth+1);}
  seen.delete(v);
 }
 walk(x,0);return m;
}
function assertJson(x){measureJson(x);}
function cloneMeasured(x,m,b){spend(b,units(m));temporary(3*m.bytes,16*m.nodes);return JSON.parse(JSON.stringify(x));}
function clone(x,b,limits=STATE){return cloneMeasured(x,measureJson(x,limits,b),b);}
function classify(t){
 const digit=c=>c>='0'&&c<='9';
 let i=0,negative=t[0]==='-',nonzero=false,trailing=0,f=0;
 if(negative)i++;
 function take(frac){const c=t[i++];if(frac)f++;if(c==='0')trailing++;else{nonzero=true;trailing=0;}}
 if(t[i]==='0'){take(false);if(digit(t[i]))return 'SYNTAX';}
 else if(t[i]>='1'&&t[i]<='9'){while(digit(t[i]))take(false);}
 else return 'SYNTAX';
 if(t[i]==='.'){i++;if(!digit(t[i]))return 'SYNTAX';while(digit(t[i]))take(true);}
 let exp=0,sign=1;
 if(t[i]==='e'||t[i]==='E'){
  i++;if(t[i]==='-'||t[i]==='+'){if(t[i]==='-')sign=-1;i++;}
  if(!digit(t[i]))return 'SYNTAX';
  const cap=t.length+400;
  while(digit(t[i]))exp=Math.min(cap,exp*10+t.charCodeAt(i++)-48);
 }
 if(i!==t.length)return 'SYNTAX';
 if(!nonzero)return negative?'NEGATIVE_ZERO':'OK';
 const n=Number(t);
 if(!Number.isFinite(n))return 'OVERFLOW';
 if(n===0)return 'UNDERFLOW';
 return sign*exp>=f-trailing?(Number.isSafeInteger(n)?'OK':'UNSAFE_INTEGER'):(Number.isInteger(n)?'FRACTION_TO_INTEGER':'OK');
}
function validNumber(n){return typeof n==='number'&&Number.isFinite(n)&&!Object.is(n,-0)&&(!Number.isInteger(n)||Number.isSafeInteger(n));}

// Строковые значения и ключи — только Unicode scalar values.
function scalar(s){for(let i=0;i<s.length;i++){const c=s.charCodeAt(i);if(c>=0xd800&&c<=0xdbff){const d=s.charCodeAt(++i);ensure(d>=0xdc00&&d<=0xdfff,'INVALID_JSON','Isolated surrogate');}else ensure(!(c>=0xdc00&&c<=0xdfff),'INVALID_JSON','Isolated surrogate');}return s;}
// Исходный UTF-8 размер проверяется без второй полной копии текста.
function textBytes(t,max){
 resource(typeof t==='string'&&t.length<=max,'Text size limit');let n=0;
 for(let i=0;i<t.length;i++){const c=t.charCodeAt(i);if(c<128)n++;else if(c<2048)n+=2;else if(c>=0xd800&&c<=0xdbff){const d=t.charCodeAt(++i);ensure(d>=0xdc00&&d<=0xdfff,'INVALID_JSON','Isolated surrogate');n+=4;}else{ensure(!(c>=0xdc00&&c<=0xdfff),'INVALID_JSON','Isolated surrogate');n+=3;}resource(n<=max,'Text size limit');}
 return n;
}
// Один лексический проход. Декодируем отдельные ключи/строки, не строим второй AST.
// native JSON.parse проверяет полную грамматику после лимитов и N0.
function strictText(text,limits=RECORD,beforeParse=null){
 const bytes=textBytes(text,limits.bytes),white=c=>c===' '||c==='\t'||c==='\r'||c==='\n';
 ensure(text.charCodeAt(0)!==0xfeff,'INVALID_JSON','BOM');let nodes=0,keys=0;const stack=[];
 const value=()=>resource(++nodes<=limits.nodes&&stack.length<=limits.depth,'JSON value/depth limit');
 for(let i=0;i<text.length;i++){
  const c=text[i];if(white(c)||c===','||c===':')continue;
  if(c==='"'){
   const start=i;while(++i<text.length&&text[i]!=='"'){if(text[i]==='\\')i++;}
   ensure(i<text.length,'INVALID_JSON','Unterminated string');
   let j=i+1;while(white(text[j]))j++;const isKey=text[j]===':';
   if(isKey){resource(++keys<=limits.nodes,'JSON key limit');ensure(stack.at(-1)?.kind==='{','INVALID_JSON','Misplaced key');}else value();
   let s;try{s=JSON.parse(text.slice(start,i+1));}catch{throw error('INVALID_JSON','Malformed string');}scalar(s);
   if(isKey){const set=stack.at(-1).keys;ensure(!set.has(s),'INVALID_JSON','Duplicate decoded key');set.add(s);}
  }else if(c==='{'||c==='['){value();stack.push({kind:c,keys:c==='{'?new Set():null});}
  else if(c==='}'||c===']'){ensure(stack.pop()?.kind===(c==='}'?'{':'['),'INVALID_JSON','Unbalanced JSON');}
  else{value();const start=i;while(i+1<text.length&&!white(text[i+1])&&!/[,}\]:]/.test(text[i+1]))i++;
   if(c==='-'||c>='0'&&c<='9'){const reason=classify(text.slice(start,i+1));if(reason!=='OK')throw error(reason==='SYNTAX'?'INVALID_JSON':'INVALID_NUMBER',reason,{reason});}
  }
 }
 ensure(stack.length===0,'INVALID_JSON','Unbalanced JSON');
 if(beforeParse)beforeParse({bytes,nodes,keys});
 let v;try{v=JSON.parse(text);}catch{throw error('INVALID_JSON','Malformed JSON');}
 return {value:v,bytes,nodes,keys};
}
function parseJson(text){return strictText(text).value;}
function strictBytes(B,limits=RECORD,beforeParse=null){resource(B.length<=limits.bytes,'JSON payload size');let t;try{t=decoder.decode(B);}catch{throw error('INVALID_JSON','Invalid UTF-8');}return strictText(t,limits,beforeParse);}
function encode64(b){let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function valid64(s){if(typeof s!=='string'||/[^A-Za-z0-9_-]/.test(s))return false;const rem=s.length%4;return rem===0||rem===2&&/[AQgw]/.test(s.at(-1))||rem===3&&/[AEIMQUYcgkosw048]/.test(s.at(-1));}
function decodeBytes(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function decode64(s){ensure(valid64(s),'INVALID_BASE64','Invalid or noncanonical Base64url');return decodeBytes(s);}
function validId(s){return typeof s==='string'&&s.length===22&&valid64(s);}
function componentBytes(value,size){const bytes=typeof value==='string'?decode64(value):value;ensure(bytes instanceof Uint8Array&&bytes.length===size,'INVALID_HEAD','Invalid HEAD component');return bytes;}
function packHead(id,hash){const b=new Uint8Array(48);b.set(componentBytes(id,16));b.set(componentBytes(hash,32),16);return encode64(b);}
function validHead(h){return typeof h==='string'&&h.length===64&&/^[A-Za-z0-9_-]{64}$/.test(h);}
function sameHead(a,b){return validHead(a)&&a===b;}
function decodeHead(h){instrument('headDecode');ensure(validHead(h),'INVALID_HEAD','Invalid HEAD');return decodeBytes(h);}
function splitHead(head){const bytes=decodeHead(head),idBytes=bytes.subarray(0,16),hashBytes=bytes.subarray(16);return {bytes,idBytes,hashBytes,id:encode64(idBytes)};}
function unpackHead(head){const {idBytes,hashBytes,id}=splitHead(head);return {idBytes,hashBytes,id,hash:encode64(hashBytes)};}
function physicalId(h){return splitHead(h).id;}
// Ключ H = SHA-256 plaintext; адрес = первые 16 байт SHA-256(H или predecessor HEAD).
async function sha(b){instrument('sha');return new Uint8Array(await subtle.digest('SHA-256',b));}
async function address(bytes){return (await sha(bytes)).subarray(0,16);}
async function rootId(hash){return encode64(await address(componentBytes(hash,32)));}
async function successorId(prev){return encode64(await address(decodeHead(prev)));}

// Собственный байтовый LZ, единственная grammar. Все операции целочисленные.
const W=16384,MAX=LIMITS.recordBytes,MAXC=MAX+Math.ceil(MAX/128)+4;
const fail=code=>{throw error(code,code);};
const need=(ok,code='INVALID_COMPRESSION')=>{if(!ok)fail(code);};
const empty=()=>new Uint8Array();
function cat(...a){const out=new Uint8Array(a.reduce((n,x)=>n+x.length,0));let i=0;for(const x of a){out.set(x,i);i+=x.length;}return out;}
function tail(D,A){need(D.length<=W,'RESOURCE_LIMIT');const n=Math.min(W,D.length+A.length),out=new Uint8Array(n),k=Math.min(n,A.length);out.set(D.subarray(D.length-(n-k)),0);out.set(A.subarray(A.length-k),n-k);return out;}
function tick(s,n=1){s.work=(s.work||0)+n;need(s.work<=(s.limit??512*1024*1024),'RESOURCE_LIMIT');}
// Одно добавление длиной 0..64; вытеснение старых байтов строго FIFO.
function contains(D,B,at,n,s){
 for(let i=0;i+n<=D.length;i++){
  let k=0;while(k<n){tick(s);if(D[i+k]!==B[at+k])break;k++;}if(k===n)return true;
 }
 return false;
}
function dictionaryDelta(D,B,s={}){
 need(D.length<=W&&B.length<=MAX,'RESOURCE_LIMIT');
 const n=Math.min(64,Math.floor(B.length/3));if(n<12)return empty();
 // Сначала короткий стабильный префикс, затем suffix и middle.
 // Якорь подавляет повторное обучение почти одинаковым фрагментам.
 const p=Math.min(24,n);
 if(!contains(D,B,0,p,s))return B.slice(0,p);
 if(n>=24&&!contains(D,B,B.length-n,12,s))return B.slice(B.length-n);
 const m=Math.min(32,n),at=Math.floor(B.length/3),anchor=Math.min(12,Math.floor(m/2));
 if(!contains(D,B,at,anchor,s))return B.slice(at,at+m);
 return empty();
}
function applyDelta(D,A){need(D.length<=W,'RESOURCE_LIMIT');need(A.length<=64,'INVALID_DICTIONARY_PATCH');return A.length?tail(D,A):D;}
function compress(B,D=empty(),s={}){
 need(B.length<=MAX&&D.length<=W,'RESOURCE_LIMIT');
 const cap=4+B.length+Math.ceil(B.length/128);
 // Для greedy short match possible literal fragmentation; length>=4, match 3 bytes
 // pays at most one extra literal header. Thus all-literal upper bound holds.
 const out=new Uint8Array(cap),view=new DataView(out.buffer);view.setUint32(0,B.length);
 const tab=new Int32Array(8192);tab.fill(-1);let w=4,i=D.length,lit=0,start=i;
 const end=D.length+B.length,at=p=>p<D.length?D[p]:B[p-D.length];
 const bucket=p=>2*(((at(p)*251+at(p+1))*251+at(p+2))&4095);
 function insert(p){if(p+2>=end)return;tick(s);const k=bucket(p);tab[k+1]=tab[k];tab[k]=p;}
 function flush(){if(!lit)return;out[w++]=lit-1;for(let j=0;j<lit;j++)out[w++]=at(start+j);lit=0;}
 // Не индексируем тройки, пересекающие D/B до начала B.
 for(let p=0;p+2<D.length;p++)insert(p);
 while(i<end){
  let best=0,distance=0;
  if(i+3<end){
   const k=bucket(i);for(let c=0;c<2;c++){
    const p=tab[k+c],dist=i-p;if(p<0||dist>65535||dist<1)continue;
    let n=0,m=Math.min(130,end-i);while(n<m){tick(s);if(at(p+n)!==at(i+n))break;n++;}
    if(n>best){best=n;distance=dist;}
   }
  }
  if(best>=4){flush();out[w++]=128+best-3;out[w++]=distance>>>8;out[w++]=distance&255;
   for(let j=0;j<best;j++)insert(i+j);i+=best;
  }else{if(!lit)start=i;lit++;insert(i++);if(lit===128)flush();}
 }
 flush();need(w<=cap,'INTERNAL_CODEC');s.output=w;return out.subarray(0,w);
}
// Сначала ограниченная длина выхода, затем единственный буфер. Перекрытие — побайтовое.
function decompress(C,D=empty(),max=MAX,s={}){
 need(D.length<=W&&C.length<=MAXC,'RESOURCE_LIMIT');need(C.length>=4);
 const n=new DataView(C.buffer,C.byteOffset,C.byteLength).getUint32(0);
 need(n<=max&&n<=MAX,'RESOURCE_LIMIT');tick(s,n+C.length);const B=new Uint8Array(n);let i=4,w=0;
 while(w<n){
  need(i<C.length);const t=C[i++];
  if(t<128){const k=t+1;need(i+k<=C.length&&w+k<=n);B.set(C.subarray(i,i+k),w);i+=k;w+=k;}
  else{const k=t-128+3;need(i+2<=C.length&&w+k<=n);const d=C[i++]*256+C[i++];need(d>0&&d<=D.length+w,'INVALID_DICTIONARY_INDEX');
   for(let j=0;j<k;j++){const p=D.length+w-d;B[w++]=p<D.length?D[p]:B[p-D.length];}
  }
 }
 need(i===C.length);return B;
}
const enc=encoder,dec=decoder;
function message(previous,stamp,A,C){
 need(A.length<=64,'INVALID_DICTIONARY_PATCH');need(C.length<=MAXC,'RESOURCE_LIMIT');
 let head;
 if(previous===null)head=Uint8Array.of(0);
 else{need(previous.length===48&&validTime(stamp),'INVALID_EVENT');head=cat(Uint8Array.of(1),previous,enc.encode(stamp));}
 return cat(head,Uint8Array.of(A.length),A,C);
}
function validTime(s){return typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString()===s;}
function header(M){
 need(M.length<=MAXC+138,'RESOURCE_LIMIT');need(M.length>=6,'INVALID_EVENT');
 const tag=M[0];need(tag===0||tag===1,'INVALID_EVENT');let i=1,previous=null,stamp=null;
 if(tag){need(M.length>=78,'INVALID_EVENT');previous=M.subarray(1,49);try{stamp=dec.decode(M.subarray(49,73));}catch{fail('INVALID_EVENT');}need(validTime(stamp),'INVALID_EVENT');i=73;}
 const n=M[i++];need(n<=64&&i+n+4<=M.length,'INVALID_DICTIONARY_PATCH');const A=M.subarray(i,i+n),C=M.subarray(i+n);need(C.length<=MAXC,'RESOURCE_LIMIT');return {previous,stamp,A,C};
}

const MAXM=MAXC+138,MAXCT=MAXM+16;
function sameBytes(a,b){return a.length===b.length&&a.every((x,i)=>x===b[i]);}
function validCipher(id,ct){
 ensure(validId(id)&&typeof ct==='string','INVALID_RECORD','Malformed physical slot');
 resource(ct.length<=Math.ceil(MAXCT*4/3),'Ciphertext size');
 ensure(ct.length>=22&&valid64(ct),'INVALID_RECORD','Noncanonical ciphertext');
}
async function seal(M,previous,check,admit){
 const h=await sha(M);check();const id=await address(previous||h);check();
 const slot=encode64(id),head=packHead(id,h);admit(slot,Math.ceil((M.length+16)*4/3),head);
 const key=await subtle.importKey('raw',h,'AES-GCM',false,['encrypt']);check();instrument('encrypt');
 const cipher=new Uint8Array(await subtle.encrypt({name:'AES-GCM',iv:id.subarray(0,12),tagLength:128},key,M));check();
 return {id:slot,head,ct:encode64(cipher)};
}
// Управляемый store и stage не являются изменяемыми публичными объектами.
const stores=new WeakMap(),stages=new WeakMap();
// Один тяжёлый async-job на экземпляр ядра. Только open может ждать; устаревшие
// открытия проверяют ticket до входа и после каждой асинхронной границы.
let heavy=null,stageLease=null,compactLease=null;
const compactions=new WeakMap();
function compactIdle(){ensure(!compactions.has(compactLease?.deref()),'STALE_TRANSACTION','Release compact candidate first');}
async function exclusive(fn,check=()=>{},wait=false){
 while(heavy){ensure(wait,'STALE_TRANSACTION','Heavy operation in progress');await heavy;check();}
 compactIdle();check();let release;heavy=new Promise(resolve=>{release=resolve;});
 try{return await fn();}finally{heavy=null;release();}
}
function proofReservation(p){return p?p.size.bytes+p.D.length+16*p.size.nodes:0;}
function invalidate(s,dropProof=false){closeEditorLeases(s);const m=meta(s);m.openSeq=(m.openSeq||0)+1;if(m.activeStage)cancel(m.activeStage);if(dropProof)m.proof=null;return m.openSeq;}
function ticketCheck(s,rev,ticket){unchanged(s,rev);ensure((meta(s).openSeq||0)===ticket,'STALE_TRANSACTION','Superseded context');}
// Единственный stage lease на ядро; слабая ссылка не удерживает забытый store.
function noStage(){const stage=stageLease?.deref();ensure(!stage||!stages.has(stage),'STALE_TRANSACTION','Cancel active stage before heavy operation');stageLease=null;}
const yieldReplay=()=>new Promise(resolve=>setTimeout(resolve,0));
function meta(s){const m=stores.get(s);ensure(m,'UNMANAGED_STORE','Expected managed store');return m;}
function revision(s){return meta(s).rev;}
function unchanged(s,rev){ensure(revision(s)===rev,'STALE_TRANSACTION','Store revision changed');}
function handle(map,m){const s=Object.freeze({});map.set(s,m);return s;}
function dataKeys(o){ensure(plain(o),'INVALID_RECORD','Expected object');const ks=Reflect.ownKeys(o);for(const k of ks){const d=Object.getOwnPropertyDescriptor(o,k);ensure(typeof k==='string'&&d.enumerable&&own(d,'value'),'INVALID_RECORD','Non-data property');}return ks;}
const envelopeBytes=head=>JSON.stringify({format:VERSION,head,records:{}}).length;
const slotBytes=ct=>27+(typeof ct==='number'?ct:ct.length);
function storeBytes(m){return envelopeBytes(m.head)+m.bytes+Math.max(0,m.count-1);}
function validateStore(s){
 ensure(plain(s)&&Object.getOwnPropertyDescriptor(s,'format')?.value===VERSION,'UNSUPPORTED_STORAGE','Expected HTML_DBMS/5');
 const ks=dataKeys(s);ensure(ks.length===3&&ks.every(k=>['format','head','records'].includes(k))&&plain(s.records)&&(s.head===null||validHead(s.head)),'INVALID_RECORD','Invalid storage envelope');
 const ids=dataKeys(s.records);resource(ids.length<=MAX_RECORDS,'Record count');let bytes=0;
 for(const id of ids){const ct=s.records[id];validCipher(id,ct);bytes+=slotBytes(ct);resource(envelopeBytes(s.head)+bytes+Math.max(0,ids.length-1)<=LIMITS.containerBytes,'Store size');}
 return {count:ids.length,bytes};
}
function adoptStore(s){compactIdle();instrument('storeScan');const {count,bytes}=validateStore(s);return handle(stores,{raw:Object.assign(Object.create(null),s.records),head:s.head,count,bytes,rev:0,proof:null});}
function newStore(){return handle(stores,{raw:Object.create(null),head:null,count:0,bytes:0,rev:0,proof:null});}
function parseStore(text){compactIdle();resource(typeof text==='string'&&text.length<=LIMITS.containerBytes,'Store text');temporary(3*text.length);return adoptStore(strictText(text,{bytes:LIMITS.containerBytes,nodes:MAX_RECORDS+4,depth:2},x=>temporary(3*text.length,16*x.nodes)).value);}
function snapshot(s){compactIdle();instrument('storeScan');const m=meta(s);return {format:VERSION,head:m.head,records:{...m.raw}};}
function storeInfo(s){const m=meta(s);return {count:m.count,head:m.head,bytes:storeBytes(m)};}
function readCipher(s,id){return meta(s).raw[id];}
function projected(m,id,ct,head){const prior=m.raw[id],count=m.count+(prior===undefined?1:0),bytes=m.bytes+slotBytes(ct)-(prior===undefined?0:slotBytes(prior));resource(count<=MAX_RECORDS&&envelopeBytes(head)+bytes+Math.max(0,count-1)<=LIMITS.containerBytes,'Store size/count');return {count,bytes};}
function writePhysical(s,id,ct){compactIdle();validCipher(id,ct);const m=meta(s),p=projected(m,id,ct,m.head);invalidate(s,true);put(m.raw,id,ct);Object.assign(m,p);m.rev++;}
function parts(pointer){ensure(typeof pointer==='string'&&(pointer===''||pointer[0]==='/'),'INVALID_POINTER','Not a JSON Pointer');if(pointer==='')return [];scalar(pointer);resource(pointer.length<=LIMITS.stateBytes,'Pointer too long');let depth=0;for(let i=0;i<pointer.length;i++)if(pointer[i]==='/')resource(++depth<=MAX_DEPTH,'Pointer depth exceeded');return pointer.slice(1).split('/').map(s=>{ensure(!/~(?![01])/.test(s),'INVALID_POINTER','Invalid tilde escape');return s.replace(/~1/g,'/').replace(/~0/g,'~');});}
function indexOfToken(t,len,insert=false){ensure(t==='-'&&insert||/^(0|[1-9]\d*)$/.test(t),'INVALID_POINTER','Invalid array index');if(t==='-')return len;const i=Number(t);ensure(Number.isSafeInteger(i)&&i<=(insert?len:len-1),'INVALID_POINTER','Array index out of bounds');return i;}
function jsonEqual(a,b){
 if(a===b)return true;
 if(a===null||b===null||typeof a!==typeof b||typeof a!=='object')return false;
 if(Array.isArray(a)||Array.isArray(b))return Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>jsonEqual(v,b[i]));
 if(!plain(a)||!plain(b))return false;
 const ak=Object.keys(a),bk=Object.keys(b);
 return ak.length===bk.length&&ak.every(k=>own(b,k)&&jsonEqual(a[k],b[k]));
}
function atPath(obj,tokens){let x=obj;for(const t of tokens){if(Array.isArray(x)){x=x[indexOfToken(t,x.length)];}else{ensure(plain(x)&&own(x,t),'INVALID_POINTER','Missing JSON Pointer target');x=x[t];}}return x;}
function put(target,k,v){Object.defineProperty(target,k,{value:v,writable:true,enumerable:true,configurable:true});}

function escapePtr(s){return scalar(s).replace(/~/g,'~0').replace(/\//g,'~1');}
// Нормативная стоимость Patch: детерминированно зависит от операции и логического
// размера затронутых поддеревьев и предков, а не от количества CPU-инструкций.
// S неизменяемо внутри ядра: копируются только предки, новые значения уже отделены
// от вызывающего кода; copy может безопасно разделять неизменяемое поддерево.
// Preview — локальная, ненормативная часть stage. Ссылки ведут только на
// неизменяемые значения COW; никакой второй копии S и повторного Patch.
// Консервативно резервируем даже разделяемые поддеревья и рабочую страницу.
const PREVIEW_PAGE=4096,PREVIEW_STRIDE=PREVIEW_PAGE-1,PREVIEW_VIEW_RESERVE=16*LIMITS.recordNodes+256*1024;
function reservePreview(local,n){
 resource(Number.isSafeInteger(n)&&n>=0,'Preview reservation');
 // Preview существует только после установки local.retained в prepareInternal.
 temporary(local.retained,n,PREVIEW_VIEW_RESERVE);
 local.retained+=n;local.preview.reserved+=n;
}
function previewEffect(local,kind,role,tokens,oldValue,newValue,oldSize,newSize,array=null){
 const tr=local.preview;if(!tr)return;
 reservePreview(local,224+(oldSize?units(oldSize):0)+(newSize&&newValue!==oldValue?units(newSize):0));
 spend(local,64);
 tr.ops.at(-1).effects.push({kind,role,oldValue,newValue,array});
 if(kind!=='test'&&kind!=='source'){
  if(!tokens.length)tr.rootReplacement=true;
  if(!tokens.length||tokens[0]==='entry')tr.entryTouched=true;
  if(kind==='remove'||kind==='replace'||kind==='root')tr.deletion=true;
 }
}
function patchModel(S,ops,initial,local={work:0,limit:LIMITS.patchWork},normLimit=LIMITS.patchWork){
 ensure(Array.isArray(ops)&&ops.length>=1&&ops.length<=MAX_PATCH,'INVALID_PATCH','Nonempty RFC6902 Patch required');
 let out=S,total={...initial},norm=0;
 const charge=n=>{norm+=n;resource(norm<=Math.min(LIMITS.patchWork,normLimit),'Normative Patch work');};
 function change(tokens,v,mm,kind,role='path'){
  const remove=kind==='remove',replace=kind==='replace';
  if(!tokens.length){ensure(!remove,'INVALID_PATCH','Root remove unsupported');sizeCheck(mm);charge(units(total)+units(mm));previewEffect(local,'root',role,tokens,out,v,total,mm);out=v;total={...mm};return;}
  let p=out;const ancestors=[];
  for(const t of tokens.slice(0,-1)){
   ensure(Array.isArray(p)||plain(p),'INVALID_POINTER','Noncontainer parent');
   const k=Array.isArray(p)?indexOfToken(t,p.length):t;ensure(own(p,k),'INVALID_POINTER','Missing parent');ancestors.push([p,k]);p=p[k];
  }
  ensure(Array.isArray(p)||plain(p),'INVALID_POINTER','Parent not container');
  const array=Array.isArray(p),key=tokens.at(-1),idx=array?indexOfToken(key,p.length,!remove&&!replace):key;
  const exists=own(p,idx);if(remove||replace)ensure(exists,'INVALID_POINTER','Missing target');
  const overwrite=exists&&(!array||replace||remove),count=array?p.length:Object.keys(p).length;
  let bytes=total.bytes,nodes=total.nodes;
  let priorSize=null;
  if(overwrite){priorSize=measureJson(p[idx],STATE,local);bytes-=priorSize.bytes;nodes-=priorSize.nodes;charge(units(priorSize));}
  const keyCost=!array&&(remove||!overwrite)?quotedBytes(key,STATE.bytes,local)+1:0;charge(keyCost);
  if(remove)bytes-=Number(count>1)+keyCost;
  else{bytes+=mm.bytes;nodes+=mm.nodes;charge(units(mm));if(!overwrite)bytes+=Number(count>0)+keyCost;resource(tokens.length+mm.depth<=MAX_DEPTH,'JSON depth');}
  sizeCheck({bytes,nodes,depth:0});
  if(local.preview){
   // Для массива old/new — значения по фактическому индексу до/после
   // данной фазы. Вставка сдвигает old, remove сдвигает следующего соседа.
   const old=exists?p[idx]:undefined,after=remove?(array?p[idx+1]:undefined):v;
   const oldSize=exists?(priorSize||measureJson(old,STATE,local)):null;
   const afterSize=remove?(after===undefined?null:measureJson(after,STATE,local)):mm;
   const effect=remove?'remove':array&&!replace?'insert':overwrite?'replace':'add';
   previewEffect(local,effect,role,tokens,old,after,oldSize,afterSize,array?{index:idx,before:count,after:count+(remove?-1:replace?0:1)}:null);
  }
  // Резервируем копии всех изменяемых предков до выделения. Размеры отражают
  // логические слоты, не скрытые аллокации движка. Ключи и неизменённые значения разделяются.
  const path=[...ancestors.map(x=>x[0]),p];let slots=0;
  for(const a of path){const len=Array.isArray(a)?a.length:Object.keys(a).length;slots+=len+1;charge(16*(len+1));spend(local,16*(len+1));}
  temporary(local.retained||0,total.bytes,bytes,16*slots);
  const shallow=x=>Array.isArray(x)?x.slice():{...x};
  let next=shallow(p);
  if(array){if(remove)next.splice(idx,1);else if(replace)next[idx]=v;else next.splice(idx,0,v);}
  else if(remove)delete next[idx];else put(next,idx,v);
  for(let i=ancestors.length-1;i>=0;i--){const [a,k]=ancestors[i],q=shallow(a);put(q,k,next);next=q;}
  out=next;total={bytes,nodes,depth:Math.max(total.depth,tokens.length+(mm?.depth||0))};
 }
 for(const op of ops){
  ensure(plain(op)&&typeof op.op==='string'&&typeof op.path==='string','INVALID_PATCH','Malformed operation');
  const dest=parts(op.path);charge(32*(dest.length+1)+textBytes(op.path,STATE.bytes));
  if(local.preview){reservePreview(local,256+2*op.path.length+(typeof op.from==='string'?2*op.from.length:0));local.preview.ops.push({op,document:dest[0],sourceDocument:undefined,effects:[]});}
  if(op.op==='test'){ensure(own(op,'value'),'INVALID_PATCH','Missing value');const value=atPath(out,dest),vm=measureJson(value,STATE,local);charge(units(vm)+units(measureJson(op.value,STATE,local)));ensure(jsonEqual(value,op.value),'INVALID_PATCH','Test failed');previewEffect(local,'test','path',dest,value,value,vm,vm);continue;}
  if(op.op==='remove'){change(dest,null,null,'remove');continue;}
  let v,m;
  if(op.op==='add'||op.op==='replace'){ensure(own(op,'value'),'INVALID_PATCH','Missing value');v=op.value;m=measureJson(v,STATE,local);}
  else if(op.op==='copy'||op.op==='move'){
   ensure(typeof op.from==='string','INVALID_PATCH','Missing from');const src=parts(op.from);charge(32*(src.length+1)+textBytes(op.from,STATE.bytes));
   ensure(op.op!=='move'||src.length&&!(dest.length>src.length&&src.every((x,i)=>x===dest[i])),'INVALID_PATCH','Move from root/into descendant');
   v=atPath(out,src);m=measureJson(v,STATE,local);
   if(local.preview)local.preview.ops.at(-1).sourceDocument=src[0];
   if(op.op==='move')change(src,null,null,'remove','from');else previewEffect(local,'source','from',src,v,v,m,m);
  }else throw error('INVALID_PATCH','Unknown operation');
  change(dest,v,m,op.op==='replace'?'replace':'add');
 }
 // depth верхняя оценка; для принятого proof точный depth не нужен для следующего
 // изменения: глубина нового поддерева проверяется по длине пути, старого уже проверена.
 return {S:out,size:total,norm};
}
function patch(json,ops){const S=clone(json),P=clone(ops,undefined,RECORD),p=patchModel(S,P,measureJson(S));return clone(p.S);}
function requireRoot(S){ensure(plain(S),'INVALID_ROOT','Database root must be object');}
// Нормативный счётчик истории: один event, exact M/U, values/keys, D apply,
// стоимость логических операций. Никакого encoder search или фактических копий.
function counts(prior,M,U,nodes,keys,A,C,norm){
 const old=prior||{events:0,reverseBytes:0,bytes:0,nodes:0,work:0};
 const c={events:old.events+1,reverseBytes:old.reverseBytes+M,bytes:old.bytes+U,nodes:old.nodes+nodes,work:old.work+baseWork(M,U,nodes,keys,A,C)+norm};
 resource(c.events<=LIMITS.replayEvents&&c.reverseBytes<=LIMITS.reverseBytes&&c.bytes<=LIMITS.replayBytes&&c.nodes<=LIMITS.replayNodes&&c.work<=LIMITS.replayWork,'Normative replay budget');return c;
}
function baseWork(M,U,nodes,keys,A,C){return M+6*U+16*(nodes+keys)+C+(A?W+A:0);}
function eventApply(prior,D,v,B,parsed,bytesM,local={work:0,limit:LIMITS.patchWork}){
 const {value:P,nodes,keys}=parsed;let result;
 if(!v.previous){ensure(!prior,'INVALID_EVENT','Repeated genesis');requireRoot(P);const size=measureJson(P);result={S:P,size,norm:units(size)};}
 else{ensure(prior,'INVALID_EVENT','Missing genesis');result=patchModel(prior.S,P,prior.size,local,LIMITS.replayWork-prior.counters.work-baseWork(bytesM,B.length,nodes,keys,v.A.length,v.C.length));}
 requireRoot(result.S);resource(result.size.bytes+D.length<=LIMITS.proofBytes&&result.size.nodes<=LIMITS.proofNodes,'Proof size');
 const counters=counts(prior?.counters,bytesM,B.length,nodes,keys,v.A.length,v.C.length,result.norm);
 return {S:result.S,D,size:result.size,counters};
}
async function authenticated(s,head,remaining,check,retained){
 check();
 const d=splitHead(head),ct=readCipher(s,d.id);ensure(ct!==undefined,'MISSING_RECORD','Missing physical slot '+d.id);validCipher(d.id,ct);
 const len=Math.floor(ct.length*3/4);resource(len-16<=remaining&&len<=MAXCT,'Reverse byte budget');temporary(retained,LIMITS.reverseBytes-remaining,len,2*ct.length,len-16);
 const cipher=decodeBytes(ct),key=await subtle.importKey('raw',d.hashBytes,'AES-GCM',false,['decrypt']);check();instrument('decrypt');let M;
 try{M=new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv:d.idBytes.subarray(0,12),tagLength:128},key,cipher));}catch{check();throw error('INVALID_GCM','Authentication failed');}
 check();const digest=await sha(M);check();ensure(sameBytes(digest,d.hashBytes),'HASH_MISMATCH','Wrong hash of M');
 const v=header(M),id=await address(v.previous||d.hashBytes);check();ensure(sameBytes(id,d.idBytes),'ADDRESS_MISMATCH','Wrong physical address');
 return {...v,M,head,id:d.id};
}
const BROKEN=new Set(['MISSING_RECORD','INVALID_RECORD','INVALID_GCM','HASH_MISMATCH','ADDRESS_MISMATCH','CYCLE']);
const CONTENT=new Set(['INVALID_EVENT','INVALID_DICTIONARY_PATCH','INVALID_DICTIONARY_INDEX','INVALID_COMPRESSION','INVALID_JSON','INVALID_NUMBER','INVALID_PATCH','INVALID_POINTER','INVALID_ROOT']);
function diagnose(e,head){let status;if(e.code==='RESOURCE_LIMIT')status='limited';else if(e.code==='UNSUPPORTED_STORAGE')status='incompatible';else if(BROKEN.has(e.code))status='broken';else if(CONTENT.has(e.code))status='invalid-content';else throw e;return {status,code:e.code,message:e.message,sourceHead:head};}
// Первый проход не обращается к словарю и JSON. Храним только аутентифицированные M.
async function detached(s,head,{anchor=null,debug=false,guard,extra=0,observer=null,allowedHistory=null,compaction=false}){
 // Every private caller supplies its captured cancellation guard.
 const rev=revision(s),ticket=meta(s).openSeq||0,check=()=>{ticketCheck(s,rev,ticket);guard();};
 check();noStage();editorIdle(allowedHistory);const retained=proofReservation(meta(s).proof)+extra;ensure(validHead(head),'INVALID_HEAD','Invalid IDH');let at=head,reverse=0;
 const seen=new Set(),events=[],local={work:0,limit:LIMITS.replayWork};let found=anchor===null,failed=null;
 try{
  while(true){
   resource(events.length<LIMITS.replayEvents,'History events');
   failed=at;const v=await authenticated(s,at,LIMITS.reverseBytes-reverse,check,retained);check();reverse+=v.M.length;spend(local,v.M.length);
   ensure(!seen.has(v.id),'CYCLE','Physical cycle');seen.add(v.id);events.push(v);if(at===anchor)found=true;
   if(!v.previous)break;at=encode64(v.previous);
  }
  check();ensure(found,'ANCHOR_MISSING','Anchor absent');await yieldReplay();check();
  // Второй проход восстанавливает строго исторические S,D, не текущий proof.
  let proof=null,D=empty(),debugBytes=0,debugNodes=0,steps=0;const details=[];
  for(const v of events.reverse()){
   if(steps&&steps%32===0){await yieldReplay();check();}steps++;
   failed=v.head;
   const remain=LIMITS.replayBytes-(proof?.counters.bytes||0),remainingNodes=LIMITS.replayNodes-(proof?.counters.nodes||0),remainingWork=LIMITS.replayWork-(proof?.counters.work||0);
   const U=new DataView(v.C.buffer,v.C.byteOffset,v.C.byteLength).getUint32(0);
   resource(U<=remain&&baseWork(v.M.length,U,0,0,v.A.length,v.C.length)<=remainingWork,'Forward byte/work budget');
   const scratch=compaction?2*U+32*RECORD.nodes:0;
   temporary(retained,reverse,proofReservation(proof),3*U,2*W,debugBytes,16*debugNodes,scratch);
   spend(local,6*U+v.C.length+(v.A.length?W+v.A.length:0));const nextD=applyDelta(D,v.A);
   const B=decompress(v.C,nextD,Math.min(MAX,remain),{limit:LIMITS.replayWork});
   const p=strictBytes(B,{...RECORD,nodes:Math.min(RECORD.nodes,remainingNodes)},x=>resource(baseWork(v.M.length,U,x.nodes,x.keys,v.A.length,v.C.length)<=remainingWork,'Forward work budget'));
   proof={...eventApply(proof,nextD,v,B,p,v.M.length,{work:0,limit:LIMITS.patchWork,parent:local,retained:retained+reverse+3*U+2*W+debugBytes+16*debugNodes+proofReservation(proof)+scratch}),head:v.head,revision:rev};D=nextD;
   if(observer){
    if(observer.metadata)observer.metadata.push({ordinal:steps-1,head:v.head,previous:v.previous?encode64(v.previous):null,timestamp:v.stamp,kind:v.previous?'patch':'genesis'});
    if(observer.ordinal===steps-1){
     const size={payloadBytes:B.length,messageBytes:v.M.length,nodes:p.nodes};
     const reserve=units({bytes:B.length,nodes:p.nodes})+2048+(observer.mode==='debug'?8*v.M.length:0);
     if(reserve>EDITOR_LIMITS.detailBytes)observer.limited=size;
     else{
      const value={ordinal:steps-1,head:v.head,previous:v.previous?encode64(v.previous):null,timestamp:v.stamp,kind:v.previous?'patch':'genesis',payload:p.value};
      if(observer.mode==='debug'){value.dictionaryPatch=Array.from(v.A);value.dictionaryLength=D.length;value.message=encode64(v.M);}
      observer.detail=value;
     }
    }
   }
   if(debug){debugBytes+=B.length+4*v.M.length+256;debugNodes+=p.nodes+v.A.length;resource(debugBytes<=LIMITS.debugBytes&&debugNodes<=LIMITS.debugNodes,'Debug output budget');temporary(retained,reverse,proofReservation(proof),3*U,2*W,debugBytes,16*debugNodes);details.push({head:v.head,previous:v.previous?encode64(v.previous):null,timestamp:v.stamp,dictionaryPatch:Array.from(v.A),dictionaryLength:D.length,message:encode64(v.M),payload:p.value});}
  }
  check();return {proof,details,ids:seen,report:{status:'complete',head,events:proof.counters.events,counters:{...proof.counters},dictionaryBytes:proof.D.length}};
 }catch(e){check();const report=diagnose(e,head);if(report.status==='broken'){report.failedHead=failed;report.authenticatedDescendants=events.length;return {report,suffix:events.map(v=>v.id)};}return {report};}
}
async function verifyDatabase(s,head,opts={}){return exclusive(async()=>{const owner=opts.owner,rev=revision(s),ticket=meta(s).openSeq||0,check=()=>{ticketCheck(s,rev,ticket);if(opts.guard)opts.guard();};const result=await detached(s,head,{anchor:opts.anchorHead??null,guard:check,extra:owner&&owner!==s?proofReservation(meta(owner).proof):0});check();return result.report;});}
async function openDatabase(s,head){const m=meta(s),rev=m.rev,ticket=invalidate(s),check=()=>ticketCheck(s,rev,ticket);return exclusive(async()=>{const result=await detached(s,head,{guard:check});check();if(result.report.status==='complete')m.proof=result.proof;return result.report;},check,true);}
function currentProof(s,head){const m=meta(s),p=m.proof;ensure(p&&p.head===head&&p.revision===m.rev,'UNVERIFIED_HEAD','Open and verify selected IDH first');return p;}
function readState(s,head,pointer=''){compactIdle();editorIdle();const p=currentProof(s,head);return clone(atPath(p.S,parts(pointer)));}
function proofInfo(s,head){const p=currentProof(s,head);return {head:p.head,dictionary:encode64(p.D),counters:{...p.counters},size:{...p.size},revision:p.revision};}
function readText(s,head,pointer='',full=false){compactIdle();editorIdle();const p=currentProof(s,head),v=atPath(p.S,parts(pointer)),m=measureJson(v,full?STATE:{bytes:LIMITS.debugBytes,nodes:LIMITS.debugNodes,depth:MAX_DEPTH});temporary(3*m.bytes,16*m.nodes);return JSON.stringify(v);}
async function debugDatabase(s,head,opts={}){return exclusive(async()=>{const rev=revision(s),ticket=meta(s).openSeq||0,check=()=>{ticketCheck(s,rev,ticket);if(opts.guard)opts.guard();};const v=await detached(s,head,{debug:true,guard:check});check();const out=v.report.status==='complete'?{...v.report,records:v.details}:v.report,m=measureJson(out,{bytes:LIMITS.debugBytes,nodes:LIMITS.debugNodes,depth:MAX_DEPTH+4});temporary(proofReservation(meta(s).proof),proofReservation(v.proof),3*m.bytes,16*m.nodes);return JSON.stringify(out);});}
async function prepareInternal(s,head,payload,{timestamp=new Date().toISOString(),publish=false,preview=false}={},extra=0,guard=()=>{}){
 const m=meta(s),rev=m.rev,ticket=invalidate(s),check=()=>{ticketCheck(s,rev,ticket);guard();},prior=head===null?null:currentProof(s,head),retained=proofReservation(prior)+extra;
 noStage();editorIdle();if(!prior)ensure(m.count===0,'INVALID_EVENT','Genesis requires empty store');
 const local={work:0,limit:LIMITS.patchWork},size=measureJson(payload,RECORD,local);if(!prior)requireRoot(payload);else ensure(Array.isArray(payload)&&payload.length>=1&&payload.length<=MAX_PATCH,'INVALID_PATCH','Nonempty Patch');
 resource((prior?.counters.events||0)+1<=LIMITS.replayEvents&&(prior?.counters.bytes||0)+size.bytes<=LIMITS.replayBytes&&(prior?.counters.nodes||0)+size.nodes<=LIMITS.replayNodes&&(prior?.counters.work||0)+6*size.bytes+16*size.nodes<=LIMITS.replayWork,'Projected history budget');
 // Одна точная сериализация; парсинг до криптографии отделяет staged данные от вызывающего.
 temporary(retained,3*size.bytes,W*2,16*size.nodes);
 const B=encoder.encode(JSON.stringify(payload)),p=strictBytes(B),oldD=prior?.D||empty();
 const work={limit:LIMITS.encodeWork},A=dictionaryDelta(oldD,B,work),D=applyDelta(oldD,A);
 temporary(retained,2*B.length,4+B.length+Math.ceil(B.length/128),2*W,32768,16*p.nodes);
 const C=compress(B,D,work),prev=prior?decodeHead(head):null;
 temporary(retained,2*B.length,4+B.length+Math.ceil(B.length/128),C.length+138,2*W,16*p.nodes);
 const M=message(prev,timestamp,A,C);
 local.retained=retained+3*B.length+C.buffer.byteLength+M.length+2*W+16*p.nodes;
 const trace=prior&&preview===true?{ops:[],reserved:0,rootReplacement:false,entryTouched:false,deletion:false,entryChanged:false}:null;
 // Учитываем также возможное удержание исходного Patch вызывающей оболочкой/RPC.
 if(trace){local.preview=trace;reservePreview(local,3*B.length+32*p.nodes+512);}
 const next=eventApply(prior,D,{previous:prev,A,C},B,p,M.length,local);
 if(trace&&trace.entryTouched){
  const a=own(prior.S,'entry')?prior.S.entry:undefined,b=own(next.S,'entry')?next.S.entry:undefined;
  if(a!==b){
   if(a!==undefined)measureJson(a,STATE,local);if(b!==undefined)measureJson(b,STATE,local);
   temporary(local.retained,proofReservation(next),PREVIEW_VIEW_RESERVE);
   trace.entryChanged=!jsonEqual(a,b);
  }
 }
 temporary(retained,proofReservation(next),2*B.length,C.buffer.byteLength,M.length,2*(M.length+16),2*Math.ceil((M.length+16)*4/3),2*W,16*p.nodes,trace?trace.reserved+PREVIEW_VIEW_RESERVE:0);
 let publication,sizeStore;const sealed=await seal(M,prev,check,(id,len,newHead)=>{publication=publish||m.head===head&&head!==null?newHead:m.head;sizeStore=projected(m,id,len,publication);});check();
 const occupied=own(m.raw,sealed.id);
 if(trace){trace.resident=retained+proofReservation(next)+2*sealed.ct.length+trace.reserved;temporary(trace.resident,PREVIEW_VIEW_RESERVE);}
 const stage=handle(stages,{s,rev,prior,proof:{...next,head:sealed.head,revision:rev+1},sealed,publication,sizeStore,occupied,closed:false,preview:trace});
 m.activeStage=stage;stageLease=new WeakRef(stage);
 return {stage,head:sealed.head,occupied,slot:sealed.id,storeBytes:envelopeBytes(publication)+sizeStore.bytes+Math.max(0,sizeStore.count-1)};
}
async function prepare(s,head,payload,opts){return exclusive(()=>prepareInternal(s,head,payload,opts));}
function genesis(s,S={},opts){return prepare(s,null,S,opts);}
function preparePatch(s,head,ops,opts){return prepare(s,head,ops,opts);}
// Доступ к preview только через действующий opaque stage. Наружу не выдаём
// ссылки на P, промежуточные S или candidate. Строковая страница ограничена.
function previewStage(stage){
 const t=stages.get(stage);
 ensure(t&&!t.closed&&t.preview&&meta(t.s).activeStage===stage&&t.rev===revision(t.s)&&t.prior===meta(t.s).proof,'STALE_TRANSACTION','Preview stage no longer current');
 return t;
}
function previewInfo(stage){
 const t=previewStage(stage),m=meta(t.s),p=t.preview,beforeBytes=storeBytes(m),afterBytes=envelopeBytes(t.publication)+t.sizeStore.bytes+Math.max(0,t.sizeStore.count-1);
 return {sourceHead:t.prior.head,head:t.sealed.head,revision:t.rev,slot:t.sealed.id,occupied:t.occupied,beforeBytes,afterBytes,deltaBytes:afterBytes-beforeBytes,publicationBefore:m.head,publicationAfter:t.publication,operations:p.ops.length,rootReplacement:p.rootReplacement,entryTouched:p.entryTouched,entryChanged:p.entryChanged,deletion:p.deletion};
}
function previewItem(t,index){ensure(Number.isSafeInteger(index)&&index>=0&&index<t.preview.ops.length,'INVALID_PREVIEW','Operation index');return t.preview.ops[index];}
function previewOperation(stage,index){
 const t=previewStage(stage),item=previewItem(t,index),op=item.op,hasFrom=op.op==='copy'||op.op==='move';
 return {op:op.op,root:op.path==='',hasFrom,sourceRoot:hasFrom&&op.from==='',effects:item.effects.map(e=>({kind:e.kind,role:e.role,array:e.array?{...e.array}:null,oldPresent:e.oldValue!==undefined,newPresent:e.newValue!==undefined}))};
}
// Двунаправленный JSON-курсор. Стек только открытых предков; ключи
// объектов в порядке JSON.stringify. Нет таблицы страниц или копии S.
// При смене поля курсор заменяется, при отмене stage освобождается.
const high=c=>(c&0xfc00)===0xd800,low=c=>(c&0xfc00)===0xdc00;
function previewFrame(v,dir){
 let keys=null,n=1;
 if(typeof v==='string')n=2+Math.ceil(v.length/1024);
 else if(Array.isArray(v))n=Math.max(2,2*v.length+1);
 else if(v!==null&&typeof v==='object'){keys=Object.keys(v);n=Math.max(2,4*keys.length+1);}
 return {v,keys,n,i:dir===1?0:n-1};
}
// Границы фиксированных фрагментов строки симметричны в обоих направлениях.
function previewBoundary(v,k){
 const end=Math.min(v.length,k*1024);
 return end<v.length&&high(v.charCodeAt(end-1))?end-1:end;
}
function previewPart(f,dir){
 const {v,keys,n,i}=f;
 if(typeof v==='string'){
  if(i===0||i===n-1)return '"';
  return JSON.stringify(v.slice(previewBoundary(v,i-1),previewBoundary(v,i))).slice(1,-1);
 }
 if(Array.isArray(v)){
  if(i===0)return '[';if(i===n-1)return ']';
  if(i%2===0)return ',';
  return previewFrame(v[(i-1)/2],dir);
 }
 if(keys){
  if(i===0)return '{';if(i===n-1)return '}';
  const k=keys[Math.floor((i-1)/4)],phase=(i-1)%4;
  if(phase===0)return previewFrame(k,dir);
  if(phase===1)return ':';
  if(phase===2)return previewFrame(v[k],dir);
  return ',';
 }
 return JSON.stringify(v);
}
function previewDescend(c,dir){
 for(;;){const p=previewPart(c.stack.at(-1),dir);if(typeof p==='string')return p;c.stack.push(p);}
}
function previewStep(c,dir){
 for(;;){
  const f=c.stack.at(-1),i=f.i+dir;
  if(i>=0&&i<f.n){f.i=i;return previewDescend(c,dir);}
  if(c.stack.length===1)return null; // Сохраняем крайний фрагмент для обратного хода.
  c.stack.pop();
 }
}
function previewForward(c){
 const p=previewStep(c,1);if(p===null)return false;
 c.pos+=c.piece.length;c.piece=p;return true;
}
function previewText(stage,index,field,offset=0,effect=0){
 const t=previewStage(stage),item=previewItem(t,index);let v;
 ensure(Number.isSafeInteger(offset)&&offset>=0&&offset<=LIMITS.recordBytes,'INVALID_PREVIEW','Text offset');
 if(field==='operation')v=item.op;
 else if(field==='path')v=item.op.path;
 else if(field==='from')v=item.op.op==='copy'||item.op.op==='move'?item.op.from:undefined;
 else if(field==='document')v=item.document;
 else if(field==='sourceDocument')v=item.sourceDocument;
 else if(field==='old'||field==='new'){
  ensure(Number.isSafeInteger(effect)&&effect>=0&&effect<item.effects.length,'INVALID_PREVIEW','Effect index');
  v=field==='old'?item.effects[effect].oldValue:item.effects[effect].newValue;
 }else throw error('INVALID_PREVIEW','Unknown field');
 if(v===undefined)return {present:false,text:'',offset:0,next:null,previous:0};
 temporary(t.preview.resident,PREVIEW_VIEW_RESERVE);
 return boundedTextPage(t.preview,v,offset);
}
function boundedTextPage(holder,v,offset){
 let c=holder.cursor;
 if(!c||c.value!==v){
  // Освободить старый стек до выделения ключей нового значения.
  holder.cursor=null;c=null;
  c={value:v,stack:[previewFrame(v,1)],pos:0};c.piece=previewDescend(c,1);holder.cursor=c;
 }
 // Для того же значения перемещаемся на расстояние между позициями, не от начала.
 while(offset<c.pos){c.piece=previewStep(c,-1);c.pos-=c.piece.length;}
 while(offset>=c.pos+c.piece.length){
  if(!previewForward(c))return {present:true,text:'',offset,next:null,previous:Math.max(0,offset-PREVIEW_STRIDE)};
 }
 let text='',start=offset,from=offset-c.pos;
 if(from>0&&low(c.piece.charCodeAt(from))){from--;start--;}
 // Каноническая сетка 4095 UTF-16: граница сдвигается максимум на одну
 // позицию влево, если попала между половинами surrogate. Поэтому любая
 // страница <=4096, а предыдущая граница вычисляется без истории страниц.
 const grid=Math.floor((start+Number(high(c.piece.charCodeAt(from))))/PREVIEW_STRIDE)*PREVIEW_STRIDE;
 const limit=grid+PREVIEW_STRIDE,previous=Math.max(0,grid-PREVIEW_STRIDE);
 for(;;){
  const piece=c.piece;let end=Math.min(piece.length,from+limit-start-text.length);
  if(end>from&&end<piece.length&&high(piece.charCodeAt(end-1)))end--;
  text+=piece.slice(from,end);
  if(end<piece.length)return {present:true,text,offset:start,next:c.pos+end,previous};
  if(!previewForward(c))return {present:true,text,offset:start,next:null,previous};
  from=0;
 }
}

// #60/U1 A/B: локальные opaque leases. Не proof, не stage, не RPC.
// Один draft и один view на экземпляр ядра; слабые ссылки не удерживают store.
const drafts=new WeakMap(),views=new WeakMap(),histories=new WeakMap();
let draftLease=null,viewLease=null,historyLease=null;
const EDITOR_LIMITS=Object.freeze({draftBytes:96*MiB,uiBytes:16*MiB,handles:1024,page:64,textBytes:8*MiB,summary:256,summaryBytes:512,historyBytes:8*MiB,detailBytes:64*MiB,searchBytes:32*MiB,searchResults:200});
const VIEW_RESERVE=PREVIEW_VIEW_RESERVE+EDITOR_LIMITS.uiBytes;
function activeDraft(){return draftLease?.deref();}
function activeView(){return viewLease?.deref();}
function activeHistory(){return historyLease?.deref();}
function endView(view){
 const t=views.get(view);if(t){clearSearch(t);t.nodes.clear();t.cursor=null;t.keys=null;t.parent=null;views.delete(view);}
 if(activeView()===view)viewLease=null;
}
function discardDraft(draft){
 const t=drafts.get(draft);if(t){const v=activeView();if(views.get(v)?.draft===draft)endView(v);drafts.delete(draft);}
 if(activeDraft()===draft)draftLease=null;
}
function closeEditorLeases(s){
 const v=activeView(),d=activeDraft(),h=activeHistory();
 if(views.get(v)?.s===s)endView(v);
 if(drafts.get(d)?.s===s)discardDraft(d);
 if(histories.get(h)?.s===s)endHistory(h);
}
function editorIdle(allowedHistory=null){
 const v=activeView(),d=activeDraft(),h=activeHistory();
 ensure(!views.has(v)&&!drafts.has(d)&&(!histories.has(h)||h===allowedHistory),'STALE_TRANSACTION','Release editor leases before heavy operation');
}
function editorCurrent(t){
 ensure(!heavy,'STALE_TRANSACTION','Heavy operation in progress');
 ensure(t,'STALE_TRANSACTION','Editor lease closed');
 ticketCheck(t.s,t.rev,t.ticket);
 ensure(meta(t.s).proof===t.proof,'STALE_TRANSACTION','Editor proof changed');
 return t;
}
function editorContext(s,head){
 // An installed proof always follows invalidate(), which establishes a ticket.
 return {s,head,rev:revision(s),ticket:meta(s).openSeq,proof:currentProof(s,head)};
}
function draftReserve(t,size=t.size,bytes=t.bytes,nodes=t.nodes,count=t.ops.length){
 const r=units(size)+3*bytes+32*nodes+256*count+t.clipboard+2*EDITOR_LIMITS.textBytes;
 resource(r<=EDITOR_LIMITS.draftBytes,'Draft retained budget');return r;
}
function beginDraft(s,head){compactIdle();
 ensure(!heavy,'STALE_TRANSACTION','Heavy operation in progress');noStage();
 ensure(!drafts.has(activeDraft())&&!histories.has(activeHistory()),'STALE_TRANSACTION','Release existing editor lease');
 const v=activeView();if(views.has(v))endView(v);
 const ctx=editorContext(s,head),t={...ctx,X:ctx.proof.S,size:{...ctx.proof.size},ops:[],bytes:2,nodes:1,norm:0,clipboard:0,work:{work:0,limit:LIMITS.patchWork}};
 temporary(proofReservation(t.proof),draftReserve(t),VIEW_RESERVE);
 const d=handle(drafts,t);draftLease=new WeakRef(d);return d;
}
function draftInfo(draft){
 const t=editorCurrent(drafts.get(draft));
 return {operations:t.ops.length,bytes:t.bytes,nodes:t.nodes,work:t.work.work,norm:t.norm,reserved:draftReserve(t)};
}
// Вход — исходный JSON текст, а не уже разобранные Number. Размер P
// аддитивен по G (за исключением скобок/разделителей внешнего массива).
// Учитываем неуспешные попытки в накопительной локальной работе, X/P не меняются.
function admitDraftInput(draft,units){const t=editorCurrent(drafts.get(draft));resource(Number.isSafeInteger(units)&&units>=0&&units<=RECORD.bytes,'Draft input size');spend(t.work,units);temporary(proofReservation(t.proof),draftReserve(t),VIEW_RESERVE,6*units,32*RECORD.nodes);}
function appendDraft(draft,raw){
 const t=editorCurrent(drafts.get(draft)),old=draftReserve(t);
 resource(typeof raw==='string'&&raw.length<=RECORD.bytes,'Draft input size');
 spend(t.work,8*raw.length+16);
 temporary(proofReservation(t.proof),old,VIEW_RESERVE,6*raw.length,32*RECORD.nodes);
 const p=strictText(raw,RECORD,({bytes,nodes})=>temporary(proofReservation(t.proof),old,VIEW_RESERVE,3*bytes,32*nodes));
 const G=p.value;
 ensure(Array.isArray(G)&&G.length>0&&G.length<=MAX_PATCH,'INVALID_PATCH','Nonempty RFC6902 Patch required');
 const count=t.ops.length+G.length;resource(count<=MAX_PATCH,'Draft operation count');
 for(const op of G){spend(t.work,128+(typeof op?.path==='string'?4*op.path.length:0)+(typeof op?.from==='string'?4*op.from.length:0));}
 const gm=measureJson(G,RECORD,t.work),bytes=t.bytes+gm.bytes-2+Number(t.ops.length>0),nodes=t.nodes+gm.nodes-1;
 resource(bytes<=RECORD.bytes&&nodes<=RECORD.nodes,'Draft Patch size');
 // Суммарный work включает измерение входа, обработку указателей и
 // операции COW; повторный обход всей накопленной P отсутствует.
 const local={work:0,limit:LIMITS.patchWork,parent:t.work,retained:proofReservation(t.proof)+old+VIEW_RESERVE+3*gm.bytes+32*gm.nodes};
 temporary(local.retained,16*STATE.nodes);
 const next=patchModel(t.X,G,t.size,local,LIMITS.patchWork-t.norm);
 requireRoot(next.S);
 const reserve=draftReserve(t,next.size,bytes,nodes,count);
 temporary(proofReservation(t.proof),old,reserve,VIEW_RESERVE);
 spend(t.work,16*G.length);
 const v=activeView();if(views.get(v)?.draft===draft)endView(v);
 // После всех проверок — одна локальная публикация X/P, без await/callback.
 t.ops.push(...G);t.X=next.S;t.size=next.size;t.bytes=bytes;t.nodes=nodes;t.norm+=next.norm;
 return draftInfo(draft);
}
function takeDraft(draft){
 const t=editorCurrent(drafts.get(draft));ensure(t.ops.length>0,'INVALID_PATCH','Empty draft');
 const P=t.ops;discardDraft(draft);return P;
}
function beginView(s,head,draft=null){compactIdle();
 ensure(!heavy,'STALE_TRANSACTION','Heavy operation in progress');noStage();
 const ctx=editorContext(s,head),d=draft===null?null:editorCurrent(drafts.get(draft));
 ensure(!histories.has(activeHistory())&&(d?d.s===s&&d.head===head:!drafts.has(activeDraft())),'STALE_TRANSACTION','Wrong draft context');
 const old=activeView();if(views.has(old))endView(old);
 temporary(proofReservation(ctx.proof),d?draftReserve(d):0,VIEW_RESERVE);
 return createEditorView(ctx,d?d.X:ctx.proof.S,draft,'data');
}
function createEditorView(ctx,value,draft,source,history=null){
 const {s,head,rev,ticket,proof}=ctx,t={s,head,rev,ticket,proof,draft,source,history,nodes:new Map(),cursor:null,keys:null,parent:null,root:null,search:null};
 const view=handle(views,t);viewLease=new WeakRef(view);
 t.root=editorNode(t,value,[]);return {view,root:t.root,source};
}
function editorNode(t,value,tokens){
 resource(t.nodes.size<EDITOR_LIMITS.handles,'Node handle limit');
 resource(tokens.length<=MAX_DEPTH+(t.source==='data'?0:4),'Editor view depth');
 const h=Object.freeze({});t.nodes.set(h,{value,tokens});return h;
}
function viewNode(view,node){
 const t=editorCurrent(views.get(view)),n=t.nodes.get(node);
 ensure(!t.search?.running,'STALE_TRANSACTION','Search in progress');
 ensure(n,'STALE_TRANSACTION','Node handle closed');return {t,n};
}
function releaseNode(view,node){
 const {t,n}=viewNode(view,node);ensure(node!==t.root,'INVALID_POINTER','Root handle');
 if(t.parent===n.value){t.parent=null;t.keys=null;}
 if(t.cursor?.value===n.value)t.cursor=null;
 t.nodes.delete(node);
}
function editorKeys(t,v){
 ensure(!t.search,'STALE_TRANSACTION','Cancel search before expanding');
 if(t.parent!==v){
  // Курсор и вектор дочерних ключей не удерживаются одновременно.
  t.cursor=null;t.parent=null;t.keys=null;
  t.keys=Object.keys(v);t.parent=v;
 }
 return t.keys;
}
function nodeType(v){return v===null?'null':Array.isArray(v)?'array':typeof v;}
function shortText(s){
 let end=Math.min(s.length,EDITOR_LIMITS.summary);
 if(end<s.length&&high(s.charCodeAt(end-1)))end--;
 // Fixed upper bound before encoding: 64 * (512+512) <= 64KiB;
 // 200 * (512+512) <= 256KiB. encodeInto never splits a scalar.
 const {read}=encoder.encodeInto(s.slice(0,end),new Uint8Array(EDITOR_LIMITS.summaryBytes));
 return {text:s.slice(0,read),truncated:read<s.length};
}
function nodeInfo(view,node,detail=true){
 const {t,n}=viewNode(view,node),v=n.value,type=nodeType(v);
 const count=type==='object'?(detail&&!t.search?editorKeys(t,v).length:null):type==='array'?v.length:0;
 const summary=shortText(type==='object'?'{}':type==='array'?'[]':type==='string'?v:JSON.stringify(v));
 const key=n.tokens.length?shortText(n.tokens.at(-1)):null;
 return {type,count,key,summary,depth:n.tokens.length};
}
function children(view,node,offset=0,limit=EDITOR_LIMITS.page){
 const {t,n}=viewNode(view,node),v=n.value;
 ensure(!t.search,'STALE_TRANSACTION','Cancel search before expanding');
 ensure(Array.isArray(v)||plain(v),'INVALID_POINTER','Not a container');
 ensure(Number.isSafeInteger(offset)&&offset>=0&&Number.isSafeInteger(limit)&&limit>=1&&limit<=EDITOR_LIMITS.page,'INVALID_POINTER','Children page');
 const array=Array.isArray(v),keys=array?null:editorKeys(t,v),count=array?v.length:keys.length;
 ensure(offset<=count,'INVALID_POINTER','Children offset');
 const end=Math.min(count,offset+limit);resource(t.nodes.size+end-offset<=EDITOR_LIMITS.handles,'Node handle limit');
 const items=[];
 for(let i=offset;i<end;i++){const k=array?String(i):keys[i];items.push(editorNode(t,v[k],[...n.tokens,k]));}
 return {items,count,offset,next:end<count?end:null,previous:Math.max(0,offset-limit)};
}
function resolvePointer(view,pointer){
 const t=editorCurrent(views.get(view));ensure(t.source==='data','INVALID_POINTER','Not a database pointer');ensure(!t.search?.running,'STALE_TRANSACTION','Search in progress');clearSearch(t);
 resource(typeof pointer==='string'&&pointer.length<=STATE.bytes,'Pointer size');
 temporary(proofReservation(t.proof),t.draft?draftReserve(editorCurrent(drafts.get(t.draft))):0,VIEW_RESERVE,4*pointer.length);
 const tokens=parts(pointer),canonical=[];let v=t.nodes.get(t.root).value;
 for(const token of tokens){
  if(Array.isArray(v)){const i=indexOfToken(token,v.length);canonical.push(String(i));v=v[i];}
  else{ensure(plain(v)&&own(v,token),'INVALID_POINTER','Missing JSON Pointer target');
   // Сохраняем ссылку на собственный ключ источника, не копию decoded pointer.
   const k=editorKeys(t,v).find(key=>key===token);canonical.push(k);v=v[k];}
 }
 return editorNode(t,v,canonical);
}
function editorRetained(t){return proofReservation(t.proof)+(t.draft?draftReserve(editorCurrent(drafts.get(t.draft))):0)+(t.history?EDITOR_LIMITS.historyBytes+EDITOR_LIMITS.detailBytes:0)+VIEW_RESERVE;}
function nodePointer(view,node,summary=false){
 const {t,n}=viewNode(view,node);
 if(summary){
  // Короткий путь не требует выделения полного RFC6901 pointer.
  let p='';
  for(const k of n.tokens){
   p+='/';const r=shortText(k);p+=escapePtr(r.text);
   if(r.truncated||p.length>EDITOR_LIMITS.summary){
    const s=shortText(p);return s.text+'…';
   }
  }
  return p;
 }
 let bound=0;
 for(const k of n.tokens)bound+=1+2*k.length;
 resource(bound<=STATE.bytes,'Pointer size');
 temporary(editorRetained(t),4*bound);
 return n.tokens.map(k=>'/'+escapePtr(k)).join('');
}
function viewTextPage(view,node,field,offset=0){
 const {t,n}=viewNode(view,node);
 ensure(Number.isSafeInteger(offset)&&offset>=0&&offset<=RECORD.bytes,'INVALID_POINTER','Text offset');
 ensure(field==='value'||field==='key','INVALID_POINTER','Text field');
 const v=field==='value'?n.value:n.tokens.at(-1);
 if(v===undefined)return {present:false,text:'',offset:0,next:null,previous:0};
 ensure(!t.search,'STALE_TRANSACTION','Cancel search before reading text');t.keys=null;t.parent=null;
 return boundedTextPage(t,v,offset);
}
function clearDraftClipboard(draft){editorCurrent(drafts.get(draft)).clipboard=0;}
function viewReadText(view,node,clipboard=false){
 const {t,n}=viewNode(view,node),retained=editorRetained(t);
 ensure(!t.search,'STALE_TRANSACTION','Cancel search before reading text');t.keys=null;t.parent=null;t.cursor=null;
 temporary(retained,3*EDITOR_LIMITS.textBytes,16*RECORD.nodes);
 const m=measureJson(n.value,{...STATE,bytes:EDITOR_LIMITS.textBytes,nodes:clipboard?100000:RECORD.nodes,depth:MAX_DEPTH+(t.source==='data'?0:4)});
 temporary(retained,3*m.bytes,16*m.nodes);
 if(clipboard){const d=editorCurrent(drafts.get(t.draft)),charge=3*m.bytes+16*m.nodes;resource(draftReserve(d)+charge<=EDITOR_LIMITS.draftBytes,'Clipboard reserve');const raw=JSON.stringify(n.value);d.clipboard=charge;return raw;}
 return JSON.stringify(n.value);
}


// Поиск в одном источнике, один DFS-курсор. Результаты — ограниченные opaque
// handles; прежняя страница удаляется перед продолжением. Не regex.
function clearSearch(t){
 if(t.search){const q=t.search;for(const h of q.results)t.nodes.delete(h);q.results.length=0;q.stack.length=0;t.search=null;}
}
function cancelRead(view,keep=null){
 const t=views.get(view);if(!t)return;
 const selected=keep===null?null:t.nodes.get(keep);
 if(keep!==null)ensure(selected,'STALE_TRANSACTION','Search selection closed');
 clearSearch(t);if(selected)t.nodes.set(keep,selected);
}
function searchFrame(v,tokens){return {v,tokens,entered:false,field:0,pos:0,keys:null,i:0};}
async function searchView(view,query,continuation=false){
 const t=editorCurrent(views.get(view));
 ensure(!t.search?.running,'STALE_TRANSACTION','Search in progress');
 if(!continuation){
  ensure(typeof query==='string'&&query.length>=1&&query.length<=256,'INVALID_POINTER','Search query length');scalar(query);
  clearSearch(t);t.cursor=null;t.keys=null;t.parent=null;
  t.search={query,stack:[searchFrame(t.nodes.get(t.root).value,[])],results:[],visits:0,bytes:0,running:false,limited:false};
 }else ensure(t.search&&t.search.query===query,'STALE_TRANSACTION','Search continuation closed');
 const q=t.search;
 for(const h of q.results)t.nodes.delete(h);q.results=[];q.running=true;
 const current=()=>{editorCurrent(views.get(view));ensure(t.search===q,'STALE_TRANSACTION','Search cancelled');};
 try{
  let chunkNodes=0,chunkUnits=0;
  while(q.stack.length&&!q.limited&&q.results.length<EDITOR_LIMITS.searchResults){
   current();const f=q.stack.at(-1),type=nodeType(f.v);
   if(!f.entered){
    if(q.visits===STATE.nodes){q.limited=true;break;}
    q.visits++;chunkNodes++;f.entered=true;
   }
   // Поля: имя узла и скаляр. Объект/массив не сериализуются.
   if(f.field<2){
    const value=f.field===0?f.tokens.at(-1):type==='object'||type==='array'?undefined:type==='string'?f.v:JSON.stringify(f.v);
    if(value===undefined){f.field++;f.pos=0;}
    else{
     const from=Math.max(0,f.pos-query.length+1),allow=Math.min(262144-chunkUnits,Math.floor((EDITOR_LIMITS.searchBytes-q.bytes)/2));
     // A partial value exhausted either the chunk (yield below resets it)
     // or the total budget. On resumption the overlap is at most 255 units.
     // With no room beyond it, only the total budget can prevent progress.
     if(allow<=f.pos-from){q.limited=true;break;}
     const end=Math.min(value.length,from+allow),piece=value.slice(from,end);q.bytes+=2*piece.length;chunkUnits+=piece.length;
     if(piece.includes(query)){q.results.push(editorNode(t,f.v,f.tokens));f.field=2;f.pos=0;}
     else if(end===value.length){f.field++;f.pos=0;}else f.pos=end;
    }
   }else if(type==='object'||type==='array'){
    if(type==='object'&&!f.keys)f.keys=Object.keys(f.v);
    const count=type==='array'?f.v.length:f.keys.length;
    if(f.i<count){const k=type==='array'?String(f.i):f.keys[f.i];f.i++;q.stack.push(searchFrame(f.v[k],[...f.tokens,k]));}
    else q.stack.pop();
   }else q.stack.pop();
   if(chunkNodes>=2048||chunkUnits>=262144){await yieldReplay();current();chunkNodes=0;chunkUnits=0;}
  }
  return {items:q.results.slice(),reachedEnd:q.stack.length===0,limited:q.limited,visits:q.visits,bytes:q.bytes};
 }catch(e){if(t.search===q)clearSearch(t);throw e;}
 finally{q.running=false;}
}
function endHistory(history){
 const h=histories.get(history);if(h){const v=activeView();if(views.get(v)?.history===history)endView(v);histories.delete(history);}
 if(activeHistory()===history)historyLease=null;
}
async function historyOpen(s,head,opts={}){
 ensure(!heavy&&!drafts.has(activeDraft()),'STALE_TRANSACTION','Release draft before history');
 const ctx=editorContext(s,head),v=activeView(),old=activeHistory();
 if(views.has(v))endView(v);if(histories.has(old))endHistory(old);
 const observer={metadata:[]},check=()=>{ticketCheck(s,ctx.rev,ctx.ticket);if(opts.guard)opts.guard();};
 const r=await exclusive(()=>detached(s,head,{guard:check,extra:EDITOR_LIMITS.historyBytes,observer}));
 check();if(r.report.status!=='complete')return {report:r.report};
 const h=handle(histories,{...ctx,items:observer.metadata});historyLease=new WeakRef(h);
 return {history:h,count:observer.metadata.length,report:r.report};
}
function historyPage(history,offset=0){
 const t=editorCurrent(histories.get(history));
 ensure(Number.isSafeInteger(offset)&&offset>=0&&offset<=t.items.length,'INVALID_POINTER','History offset');
 const end=Math.min(t.items.length,offset+EDITOR_LIMITS.page);
 return {items:t.items.slice(offset,end).map(x=>({...x})),offset,next:end<t.items.length?end:null,previous:Math.max(0,offset-EDITOR_LIMITS.page),count:t.items.length};
}
async function historyEvent(history,ordinal,mode,opts={}){
 const t=editorCurrent(histories.get(history));
 ensure(Number.isSafeInteger(ordinal)&&ordinal>=0&&ordinal<t.items.length&&(mode==='history'||mode==='debug'),'INVALID_POINTER','History event');
 const v=activeView();if(views.has(v))endView(v);
 const observer={ordinal,mode,detail:null,limited:null},check=()=>{ticketCheck(t.s,t.rev,t.ticket);ensure(histories.get(history)===t,'STALE_TRANSACTION','History closed');if(opts.guard)opts.guard();};
 const r=await exclusive(()=>detached(t.s,t.head,{guard:check,extra:EDITOR_LIMITS.historyBytes+EDITOR_LIMITS.detailBytes+VIEW_RESERVE,observer,allowedHistory:history}));
 check();
 // Локальный отказ детали не меняет установленный proof. Отдельный
 // статус replay и отдельный detail status, ни один из них не записывает store.
 if(r.report.status!=='complete')return {report:r.report,verifiedAnchor:true,detailStatus:r.report.status==='limited'?'limited':'unavailable'};
 if(observer.limited)return {report:r.report,verifiedAnchor:true,detailStatus:'limited',code:'RESOURCE_LIMIT',size:observer.limited};
 return {...createEditorView(t,observer.detail,null,mode,history),report:r.report,detailStatus:'complete'};
}
function beginDiagnostic(s,report){compactIdle();
 ensure(!heavy&&!drafts.has(activeDraft()),'STALE_TRANSACTION','Release draft before diagnosis');
 const v=activeView(),h=activeHistory();if(views.has(v))endView(v);if(histories.has(h))endHistory(h);
 noStage();
 const ctx={s,head:null,rev:revision(s),ticket:meta(s).openSeq||0,proof:meta(s).proof};
 temporary(proofReservation(ctx.proof),VIEW_RESERVE,3*65536,16*1024);
 const value=clone(report,undefined,{bytes:65536,nodes:1024,depth:MAX_DEPTH});
 return createEditorView(ctx,value,null,'diagnostic');
}
function entryInfo(s,head){
 editorIdle();const p=currentProof(s,head),v=own(p.S,'entry')?p.S.entry:null;
 return {available:plain(v)&&own(v,'type')&&v.type==='application/javascript'&&own(v,'source')&&typeof v.source==='string'};
}
function entryLaunch(s,head){compactIdle();
 editorIdle();const p=currentProof(s,head),v=own(p.S,'entry')?p.S.entry:null;
 ensure(plain(v)&&own(v,'type')&&v.type==='application/javascript'&&own(v,'source')&&typeof v.source==='string','INVALID_JSON','Entry unavailable');
 const name=own(v,'export')?v.export||'main':'main';ensure(typeof name==='string','INVALID_JSON','Entry export name');
 temporary(proofReservation(p),4*v.source.length+4*name.length);
 return {source:v.source,export:name};
}

function cancel(stage){const t=stages.get(stage);if(t){const m=meta(t.s);if(m.activeStage===stage)m.activeStage=null;if(stageLease?.deref()===stage)stageLease=null;t.closed=true;stages.delete(stage);}}
function commit(s,stage,opts){compactIdle();return commitInternal(s,stage,opts);}
function commitInternal(s,stage,{overwrite=false}={}){
 const t=stages.get(stage),m=meta(s);const valid=t&&!t.closed&&t.s===s&&t.rev===m.rev&&t.prior===(m.proof||null);if(!valid&&t?.s===s)cancel(stage);ensure(valid,'STALE_TRANSACTION','Stage no longer current');
 ensure(!t.occupied||overwrite===true,'SUCCESSOR_OCCUPIED','Explicit historical overwrite required');
 // Все проверки выполнены до изменения единственного slot. Без await и callback.
 put(m.raw,t.sealed.id,t.sealed.ct);m.count=t.sizeStore.count;m.bytes=t.sizeStore.bytes;m.head=t.publication;m.rev++;m.proof=t.proof;cancel(stage);return t.sealed.head;
}
function publish(s,head){compactIdle();const m=meta(s),p=currentProof(s,head);resource(envelopeBytes(head)+m.bytes+Math.max(0,m.count-1)<=LIMITS.containerBytes,'Publication size');if(m.head!==head){invalidate(s);m.head=head;m.rev++;m.proof={...p,revision:m.rev};}}
function unpublish(s){compactIdle();const m=meta(s);if(m.head!==null){invalidate(s);m.head=null;m.rev++;if(m.proof)m.proof={...m.proof,revision:m.rev};}}
// Восстановление не угадывает genesis. Требуется полностью проверенный независимый
// IDH, чей канонический successor совпадает с доказанным повреждённым slot.
// Без этой доказуемой границы удаление запрещено; orphan records не сканируются.
async function recover(s,source,recovery,{confirm=false,guard=null}={}){return exclusive(async()=>{
 ensure(confirm===true,'RECOVERY_DENIED','Explicit confirmation required');const rev=revision(s),ticket=meta(s).openSeq||0,check=()=>{ticketCheck(s,rev,ticket);if(guard)guard();};
 const bad=await detached(s,source,{guard:check});check();ensure(bad.report.status==='broken'&&bad.report.failedHead&&bad.suffix?.length,'RECOVERY_DENIED','No authenticated descendant evidence of a physical break');
 const good=await detached(s,recovery,{guard:check,extra:32*bad.suffix.length});check();ensure(good.report.status==='complete','RECOVERY_DENIED','Recovery IDH not complete');
 const id=await successorId(recovery);check();const broken=physicalId(bad.report.failedHead);
 ensure(id===broken&&source!==recovery&&bad.suffix.every(x=>x!==broken&&!good.ids.has(x)),'RECOVERY_DENIED','Recovery not adjacent to physical boundary');
 check();const m=meta(s);let removed=0;
 for(const slot of bad.suffix){const ct=m.raw[slot];ensure(ct!==undefined,'STALE_TRANSACTION','Tail changed');removed+=slotBytes(ct);}
 // Сохраняем изменённый/отсутствующий граничный slot, не удаляем возможную новую
 // корректную историю. Только аутентифицированный хвост источника.
 invalidate(s);for(const slot of bad.suffix)delete m.raw[slot];m.count-=bad.suffix.length;m.bytes-=removed;
 if(m.head===source)m.head=recovery;m.rev++;m.proof={...good.proof,revision:m.rev};return {head:recovery,deleted:[...bad.suffix],keptInvalidSlot:broken};
});}

/* #58: one source-bound candidate, no public materialized state or target handle. */
function compactCurrent(candidate){
 const t=compactions.get(candidate);ensure(t&&compactLease?.deref()===candidate,'STALE_TRANSACTION','Compact candidate closed');
 t.check();return t;
}
async function prepareCompact(s,h,{publish=false,guard=()=>{}}={}){
 return exclusive(async()=>{
  noStage();editorIdle();ensure(validHead(h),'INVALID_HEAD','Invalid IDH');
  ensure(typeof publish==='boolean','INVALID_RECORD','Publication choice');
  const p=currentProof(s,h),rev=revision(s),ticket=meta(s).openSeq||0,source=storeInfo(s);
  const check=()=>{guard();ticketCheck(s,rev,ticket);ensure(meta(s).proof===p,'STALE_TRANSACTION','Compact source proof changed');};
  check();
  const b=p.size.bytes,n=p.size.nodes,base=proofReservation(p)+2*source.bytes+16*source.count;
  const scratch=2*b+32*RECORD.nodes+32*n+16*MAX_DEPTH;
  temporary(base,scratch);
  const t={check,base,phase:'preparing'},candidate=handle(compactions,t);compactLease=new WeakRef(candidate);
  let target,stage;
  try{
   const documents=Object.keys(p.S).length;
   target=newStore();
   const res=await prepareInternal(target,null,p.S,{publish},base+scratch,check);stage=res.stage;check();
   ensure(!res.occupied,'COMPACTION_MISMATCH','Fresh store occupied');
   temporary(base,proofReservation(stages.get(stage).proof),2*res.storeBytes,16);
   commitInternal(target,stage);stage=null;
   const m=meta(target),dest=storeInfo(target),rt=2*dest.bytes+16;
   m.proof=null; // Release prepared state before independent replay.
   t.phase='verifying';
   const verified=await detached(target,res.head,{guard:check,extra:base+rt,compaction:true});check();
   ensure(verified.report.status==='complete',verified.report.code||'COMPACTION_MISMATCH','Candidate verification: '+verified.report.status);
   ensure(verified.report.head===res.head&&verified.report.events===1&&verified.ids.size===1&&verified.ids.has(res.slot)&&dest.count===1&&dest.head===(publish?res.head:null),'COMPACTION_MISMATCH','Candidate ancestry/publication');
   const q=verified.proof,nn=q.size.nodes;
   temporary(base,rt,proofReservation(q),32*(n+nn),16*MAX_DEPTH);
   resource(b+q.size.bytes+32*(n+nn)<=LIMITS.patchWork,'Compact equality work');
   ensure(jsonEqual(p.S,q.S),'COMPACTION_MISMATCH','Candidate state differs');
   t.data=Object.freeze({format:VERSION,head:dest.head,records:Object.freeze({[res.slot]:m.raw[res.slot]})});
   t.rt=rt;
   t.info=Object.freeze({sourceHead:h,head:res.head,sourcePublication:source.head,publication:dest.head,events:p.counters.events,count:source.count,documents,beforeBytes:source.bytes,afterBytes:dest.bytes,deltaBytes:dest.bytes-source.bytes});
   t.phase='verified';return {candidate,info:t.info};
  }catch(e){cancelCompact(candidate);throw e;}
  finally{if(stage)cancel(stage);}
 });
}
function compactInfo(candidate){return compactCurrent(candidate).info;}
function compactExport(candidate,{format,templateBytes,templateNodes}){
 const t=compactCurrent(candidate);ensure(t.phase==='verified','STALE_TRANSACTION','Compact export already taken');
 ensure(format==='html'||format==='xml','INVALID_RECORD','Compact format');
 resource(Number.isSafeInteger(templateBytes)&&templateBytes>=0&&Number.isSafeInteger(templateNodes)&&templateNodes>=0,'Compact template size');
 const expectedBytes=templateBytes+t.info.afterBytes;
 resource(expectedBytes<=LIMITS.containerBytes,'Compact container size');
 temporary(t.base,t.rt,12*expectedBytes,4*templateBytes,32*templateNodes,EDITOR_LIMITS.uiBytes);
 t.phase='exported';t.expectedBytes=expectedBytes;
 return Object.freeze({data:t.data,info:t.info,expectedBytes});
}
function finishCompact(candidate,bytes){
 const t=compactCurrent(candidate);ensure(t.phase==='exported','STALE_TRANSACTION','Compact export not ready');
 ensure(bytes===t.expectedBytes,'COMPACTION_MISMATCH','Compact Blob size');t.phase='delivering';
}
function cancelCompact(candidate){
 const t=compactions.get(candidate);if(!t)return;
 compactions.delete(candidate);if(compactLease?.deref()===candidate)compactLease=null;
}

export {prepareCompact,compactInfo,compactExport,finishCompact,cancelCompact,admitDraftInput,clearDraftClipboard,searchView,cancelRead,historyOpen,historyPage,historyEvent,endHistory,beginDiagnostic,entryInfo,entryLaunch,EDITOR_LIMITS,beginDraft,draftInfo,appendDraft,discardDraft,takeDraft,beginView,endView,nodeInfo,children,releaseNode,resolvePointer,nodePointer,viewTextPage,viewReadText,VERSION,LIMITS,W,assertJson,parseJson,validNumber,classify,measureJson,patch,escapePtr,packHead,unpackHead,validHead,physicalId,rootId,successorId,newStore,adoptStore,parseStore,validateStore,snapshot,storeInfo,revision,readCipher,writePhysical,genesis,preparePatch,previewInfo,previewOperation,previewText,commit,cancel,invalidate,openDatabase,verifyDatabase,readState,readText,proofInfo,debugDatabase,publish,unpublish,recover,measureOperations,dictionaryDelta,applyDelta,compress,decompress,message,header};
