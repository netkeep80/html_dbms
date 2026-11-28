/* HTML_DBMS/4: автономное хранилище версий JSON. Только действующий протокол. */
const VERSION = 'HTML_DBMS/4';
const encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', {fatal:true});
const subtle = globalThis.crypto.subtle;
const MAX_RECORDS = 200000, MAX_BYTES = 12 * 1024 * 1024, MAX_PATCH = 10000, MAX_DEPTH = 32;
// Лимиты — политика выполнения /4, не изменение байтового протокола и не квота heap.
const MiB=1024*1024;
const LIMITS=Object.freeze({stateBytes:8*MiB,stateNodes:100000,depth:MAX_DEPTH,recordBytes:MAX_BYTES,recordNodes:200000,patchWork:128*MiB,replayWork:1024*MiB,replayBytes:64*MiB,replayNodes:500000,replayEvents:20000,replayRefs:250000,replayRefBytes:32*MiB,proofBytes:32*MiB,proofNodes:250000,aliases:4096,publicHeads:20000,containerBytes:256*MiB,debugBytes:16*MiB,debugNodes:250000});
const STATE={bytes:LIMITS.stateBytes,nodes:LIMITS.stateNodes,depth:LIMITS.depth},RECORD={bytes:LIMITS.recordBytes,nodes:LIMITS.recordNodes,depth:LIMITS.depth};
const own = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
function error(code, message, more={}) { return Object.assign(new Error(message), {code, ...more}); }
function ensure(ok, code, message) { if (!ok) throw error(code, message); }
function plain(x) { return x !== null && typeof x === 'object' && !Array.isArray(x) && (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null); }
function resource(ok,message){ensure(ok,'RESOURCE_LIMIT',message);}
// Скалярная оценка работы: сериализованные байты и 16 единиц на значение, плюс учёт отдельных операций.
const units=m=>m.bytes+16*m.nodes;
function budget(prior){return {work:0,bytes:0,nodes:0,events:0,refs:0,refBytes:0,...prior};}
function spend(b,n){if(!b)return;resource(b.work+n<=(b.limit??LIMITS.replayWork),'JSON work budget exceeded');if(b.parent)spend(b.parent,n);b.work+=n;}
function deltaStats(a,b){return {work:a.work-b.work,bytes:a.bytes-b.bytes,nodes:a.nodes-b.nodes,events:a.events-b.events,refs:a.refs-b.refs,refBytes:a.refBytes-b.refBytes};}
function mergeStats(b,a,sign=1){
 const work=b.work+sign*a.work,bytes=b.bytes+sign*a.bytes,nodes=b.nodes+sign*a.nodes,events=b.events+sign*a.events,refs=b.refs+sign*(a.refs||0),refBytes=b.refBytes+sign*(a.refBytes||0);
 resource(work<=LIMITS.replayWork&&bytes<=LIMITS.replayBytes&&nodes<=LIMITS.replayNodes&&events<=LIMITS.replayEvents&&refs<=LIMITS.replayRefs&&refBytes<=LIMITS.replayRefBytes,'Replay budget exceeded');
 Object.assign(b,{work,bytes,nodes,events,refs,refBytes});return b;
}
function recordCharge(b,bytes,nodes,events=0){if(b)mergeStats(b,{work:bytes+16*nodes,bytes,nodes,events});}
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
  else if(c>=0xd800&&c<=0xdfff)n+=6;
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
  if(typeof v==='number'){ensure(Number.isFinite(v),'INVALID_JSON','Non-finite number');bytes(String(v).length);return;}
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
function cloneMeasured(x,m,b){spend(b,units(m));return JSON.parse(JSON.stringify(x));}
function clone(x,b,limits=STATE){return cloneMeasured(x,measureJson(x,limits,b),b);}
function cloneOps(ops){if(Array.isArray(ops))ensure(ops.length<=MAX_PATCH,'INVALID_PATCH','Too many patch operations');return clone(ops,undefined,RECORD);}
// Лексический проход ограничивает число значений и вложенность до JSON.parse; синтаксис проверяет штатный парсер.
function preflightText(text,b,maxNodes=LIMITS.recordNodes,maxDepth=MAX_DEPTH){
 let nodes=0,depth=0;const white=c=>c===' '||c==='\n'||c==='\r'||c==='\t';
 const node=()=>{resource(++nodes<=maxNodes&&(!b||b.nodes+nodes<=LIMITS.replayNodes),'Record/replay node limit exceeded');};
 for(let i=0;i<text.length;i++){
  const c=text[i];if(white(c)||c===','||c===':')continue;
  if(c==='"'){while(++i<text.length&&text[i]!=='"'){if(text[i]==='\\')i++;}let j=i+1;while(white(text[j]))j++;if(text[j]!==':')node();}
  else if(c==='{'||c==='['){node();resource(depth++<=maxDepth,'JSON parse depth exceeded');}
  else if(c==='}'||c===']')depth--;
  else{node();while(i+1<text.length&&!white(text[i+1])&&!/[,\]}:]/.test(text[i+1]))i++;}
 }
 recordCharge(b,0,nodes);
}
function encode64(b){let s='';for(let i=0;i<b.length;i+=16384)s+=String.fromCharCode(...b.subarray(i,i+16384));return btoa(s).replace(/\+/g,'-').replace(/\//g,'_').replace(/=+$/,'');}
function valid64(s){if(typeof s!=='string'||/[^A-Za-z0-9_-]/.test(s))return false;const rem=s.length%4;return rem===0||rem===2&&/[AQgw]/.test(s.at(-1))||rem===3&&/[AEIMQUYcgkosw048]/.test(s.at(-1));}
function decodeBytes(s){return Uint8Array.from(atob(s.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-s.length%4)%4)),c=>c.charCodeAt(0));}
function decode64(s){ensure(valid64(s),'INVALID_BASE64','Invalid or noncanonical Base64url');return decodeBytes(s);}
function validId(s){return typeof s==='string'&&s.length===22&&valid64(s);}
function componentBytes(value,size){const bytes=typeof value==='string'?decode64(value):value;ensure(bytes instanceof Uint8Array&&bytes.length===size,'INVALID_HEAD','Invalid HEAD component');return bytes;}
function packHead(id,hash){const b=new Uint8Array(48);b.set(componentBytes(id,16));b.set(componentBytes(hash,32),16);return encode64(b);}
function validHead(h){return typeof h==='string'&&h.length===64&&/^[A-Za-z0-9_-]{64}$/.test(h);}
function sameHead(a,b){return validHead(a)&&a===b;}
function decodeHead(h){ensure(validHead(h),'INVALID_HEAD','Invalid HEAD');return decodeBytes(h);}
function splitHead(head){const bytes=decodeHead(head),idBytes=bytes.subarray(0,16),hashBytes=bytes.subarray(16);return {bytes,idBytes,hashBytes,id:encode64(idBytes)};}
function unpackHead(head){const {idBytes,hashBytes,id}=splitHead(head);return {idBytes,hashBytes,id,hash:encode64(hashBytes)};}
function physicalId(h){return splitHead(h).id;}
// Ключ H = SHA-256 plaintext; адрес = первые 16 байт SHA-256(H или predecessor HEAD).
async function sha(b){return new Uint8Array(await subtle.digest('SHA-256',b));}
async function address(bytes){return (await sha(bytes)).subarray(0,16);}
async function rootId(hash){return encode64(await address(componentBytes(hash,32)));}
async function successorId(prev){return encode64(await address(decodeHead(prev)));}
async function encodeRecord(record,b){const m=measureJson(record,RECORD);recordCharge(b,m.bytes,m.nodes,1);const bytes=encoder.encode(JSON.stringify(record));return {bytes,h:await sha(bytes)};}
async function encrypt(bytes,h,idBytes){const aes=await subtle.importKey('raw',h,'AES-GCM',false,['encrypt']);const data=new Uint8Array(await subtle.encrypt({name:'AES-GCM',iv:idBytes.subarray(0,12),tagLength:128},aes,bytes));return encode64(data);}
async function decrypt(ct,{idBytes,hashBytes:h},b){const length=Math.floor(ct.length*3/4);resource(length>=16&&length<=MAX_BYTES+16,'Bad ciphertext length');recordCharge(b,length-16,0,1);let data=decode64(ct);const aes=await subtle.importKey('raw',h,'AES-GCM',false,['decrypt']);let plaintext;try{plaintext=new Uint8Array(await subtle.decrypt({name:'AES-GCM',iv:idBytes.subarray(0,12),tagLength:128},aes,data));}catch{throw error('INVALID_GCM','Authentication failed');}
const digest=await sha(plaintext);ensure(digest.every((b,i)=>b===h[i]),'HASH_MISMATCH','Hash mismatch');let text;try{text=decoder.decode(plaintext);}catch{throw error('INVALID_JSON','Invalid record UTF-8');}preflightText(text,b);let r;try{r=JSON.parse(text);}catch{throw error('INVALID_JSON','Invalid record JSON');}return r;}
function validCipher(id,ct){
 ensure(validId(id)&&typeof ct==='string'&&ct.length>=22&&ct.length<=Math.ceil((MAX_BYTES+16)*4/3)&&valid64(ct),'INVALID_RECORD','Invalid or noncanonical physical record');
}
function validPublication(name,head){ensure(typeof name==='string'&&name.length>0&&validHead(head),'INVALID_PUBLIC_HEADS','Invalid public head: '+String(name));}
function dataKeys(o){
 ensure(plain(o),'INVALID_JSON','Expected object');
 const keys=Reflect.ownKeys(o);for(const k of keys){const d=Object.getOwnPropertyDescriptor(o,k);ensure(typeof k==='string'&&d.enumerable&&own(d,'value'),'INVALID_JSON','Non-data property');}return keys;
}
// Измеряем исходный физический текст без выделения второго UTF-8 буфера.
function boundedUtf8(text,max){
 resource(typeof text==='string'&&text.length<=max,'Physical JSON input too large');
 if(/^[\x00-\x7f]*$/.test(text))return text.length;
 let bytes=0;
 for(let i=0;i<text.length;i++){
  const c=text.charCodeAt(i);
  if(c<128)bytes++;else if(c<2048)bytes+=2;
  else if(c>=0xd800&&c<=0xdbff&&text.charCodeAt(i+1)>=0xdc00&&text.charCodeAt(i+1)<=0xdfff){bytes+=4;i++;}
  else bytes+=3;
  resource(bytes<=max,'Physical JSON input too large');
 }
 return bytes;
}
function parseStore(text){
 boundedUtf8(text,LIMITS.containerBytes);
 preflightText(text,undefined,MAX_RECORDS+LIMITS.publicHeads+4,2);
 return adoptStore(JSON.parse(text));
}
function validateStore(s){
 ensure(plain(s)&&own(s,'format')&&own(s,'records'),'UNSUPPORTED_STORAGE','Expected HTML_DBMS/4');
 ensure(dataKeys(s).every(k=>['format','publicHeads','records'].includes(k))&&s.format===VERSION&&plain(s.records),'UNSUPPORTED_STORAGE','Expected HTML_DBMS/4');
 if(own(s,'publicHeads')){const names=dataKeys(s.publicHeads);resource(names.length<=LIMITS.publicHeads,'Too many published heads');for(const n of names)validPublication(n,s.publicHeads[n]);}
 const ids=dataKeys(s.records);ensure(ids.length<=MAX_RECORDS,'RESOURCE_LIMIT','Too many records');for(const id of ids)validCipher(id,s.records[id]);return s;
}
// Только управляемые ядром хранилища допускают мутацию. Внешний снимок принимается один раз.
// Overlay привязан к ревизии: устаревшая транзакция не читает смешанный снимок.
const stores=new WeakMap(),REMOVED=Symbol('removed');
function meta(s){const m=stores.get(s);ensure(m,'UNMANAGED_STORE','Adopt external storage before mutation');ensure(!m.closed&&(!m.base||m.base.rev===m.baseRev),'STALE_TRANSACTION','Store revision changed');return m;}
function revision(s){return meta(s).rev;}
function unchanged(s,rev){if(rev!==undefined)ensure(revision(s)===rev,'STALE_TRANSACTION','Store revision changed');}
function beginRead(s){if(stores.has(s))return revision(s);validateStore(s);}
function makeStore(m){const handle=Object.freeze({});stores.set(handle,m);return handle;}
function catalog(s){return {...meta(s).catalog};}
function readCipher(s,id){
 if(!stores.has(s))return own(s.records,id)?s.records[id]:undefined;
 const m=meta(s);if(m.delta?.has(id)){const ct=m.delta.get(id);return ct===REMOVED?undefined:ct;}return (m.base?.raw||m.raw)[id];
}
function writePhysical(s,id,ct){
 const m=meta(s),prior=readCipher(s,id);validCipher(id,ct);
 if(prior===undefined){ensure(m.count<MAX_RECORDS,'RESOURCE_LIMIT','Too many records');m.count++;m.bytes+=27+ct.length;}else m.bytes+=ct.length-prior.length;
 if(m.delta)m.delta.set(id,ct);else put(m.raw,id,ct);m.proof=null;m.rev++;
}
function removePhysical(s,id){
 const m=meta(s),prior=readCipher(s,id);if(prior===undefined)return;
 m.count--;m.bytes-=27+prior.length;if(m.delta)m.delta.set(id,REMOVED);else delete m.raw[id];m.proof=null;m.rev++;
}
function catalogFrom(value){return Object.assign(Object.create(null),value);}
function adoptStore(s){
 validateStore(s);const raw=Object.assign(Object.create(null),s.records),values=Object.values(raw);
 return makeStore({raw,count:values.length,bytes:values.reduce((n,ct)=>n+27+ct.length,0),catalog:own(s,'publicHeads')?catalogFrom(s.publicHeads):null,rev:0});
}
function newStore(){return makeStore({raw:Object.create(null),count:0,bytes:0,catalog:Object.create(null),rev:0});}
function snapshot(s){
 const m=meta(s),out={format:VERSION};if(m.catalog)out.publicHeads={...m.catalog};
 const records=Object.assign({},m.base?.raw||m.raw);
 if(m.delta)for(const [id,ct] of m.delta)ct===REMOVED?delete records[id]:put(records,id,ct);
 out.records=records;return out;
}
function storeInfo(s){const m=meta(s),header={format:VERSION};if(m.catalog)header.publicHeads=m.catalog;header.records={};return {count:m.count,published:m.catalog?Object.keys(m.catalog).length:0,bytes:measureJson(header,{bytes:LIMITS.containerBytes,nodes:LIMITS.publicHeads+4,depth:2}).bytes+m.bytes+Math.max(0,m.count-1)};}
function iso(s){return typeof s==='string'&&/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString()===s;}
// Формат /4: genesis = [null,{name,parent,state}], patch = [ISO-время,previousHEAD,операции RFC 6902].
// Номер события выводится из проверенной ancestry и не сериализуется.
function isGenesis(r){return Array.isArray(r)&&r.length===2&&r[0]===null;}
function validateRecord(r){
 measureJson(r,RECORD);ensure(Array.isArray(r),'INVALID_EVENT','Record must be array');
 if(isGenesis(r)){
  const v=r[1];ensure(plain(v)&&typeof v.name==='string'&&v.name.trim()&&(v.parent===null||validHead(v.parent))&&own(v,'state'),'INVALID_GENESIS','Invalid genesis');
  ensure(Object.keys(v).length===3&&['name','parent','state'].every(k=>own(v,k)),'INVALID_GENESIS','Genesis fields');
 }else{
  ensure(r.length===3&&iso(r[0])&&validHead(r[1])&&Array.isArray(r[2])&&r[2].length>=1&&r[2].length<=MAX_PATCH,'INVALID_EVENT','Invalid patch header');
 }
 return r;
}
async function readDecoded(s,decoded,b){
 const ct=readCipher(s,decoded.id);ensure(ct!==undefined,'MISSING_RECORD','Missing record '+decoded.id);
 const record=validateRecord(await decrypt(ct,decoded,b)),previous=isGenesis(record)?null:splitHead(record[1]);
 const expected=await address(previous?previous.bytes:decoded.hashBytes);
 ensure(expected.every((b,i)=>b===decoded.idBytes[i]),'ADDRESS_MISMATCH','Wrong physical address');
 return {record,previous};
}
async function readRecord(s,head){const rev=stores.has(s)?revision(s):undefined;const {record}=await readDecoded(s,splitHead(head),budget());unchanged(s,rev);return record;}
function parts(pointer){ensure(typeof pointer==='string'&&(pointer===''||pointer[0]==='/'),'INVALID_POINTER','Not a JSON Pointer');if(pointer==='')return [];resource(pointer.length<=LIMITS.stateBytes,'Pointer too long');let depth=0;for(let i=0;i<pointer.length;i++)if(pointer[i]==='/')resource(++depth<=MAX_DEPTH,'Pointer depth exceeded');return pointer.slice(1).split('/').map(s=>{ensure(!/~(?![01])/.test(s),'INVALID_POINTER','Invalid tilde escape');return s.replace(/~1/g,'/').replace(/~0/g,'~');});}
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
function parentAndKey(obj,tokens){ensure(tokens.length>0,'INVALID_POINTER','Root target needs special handling');return [atPath(obj,tokens.slice(0,-1)),tokens.at(-1)];}
function patch(json,ops,parent){
 ensure(Array.isArray(ops)&&ops.length>=1&&ops.length<=MAX_PATCH,'INVALID_PATCH','Patch must contain an operation');
 const b={work:0,limit:LIMITS.patchWork,parent},total=measureJson(json,STATE,b);measureJson(ops,RECORD,b);
 let out=cloneMeasured(json,total,b);
 // Прогнозируем размер каждого промежуточного результата до копирования или изменения массива.
 function change(tokens,value,m,kind,copy){
  const removing=kind==='remove',replace=kind==='replace';
  if(tokens.length===0){if(removing){out=null;Object.assign(total,{bytes:4,nodes:1});return;}sizeCheck(m);out=copy?cloneMeasured(value,m,b):value;Object.assign(total,m);return;}
  const [p,k]=parentAndKey(out,tokens),array=Array.isArray(p);
  ensure(array||plain(p),'INVALID_POINTER','Parent is not object');
  const idx=array?indexOfToken(k,p.length,!removing&&!replace):k,exists=array?idx<p.length:own(p,k);
  if(removing||replace)ensure(exists,'INVALID_POINTER','Missing JSON Pointer target');
  const overwrites=exists&&(!array||replace||removing);
  let bytes=total.bytes,nodes=total.nodes;
  if(overwrites){const prior=measureJson(p[idx],STATE,b);bytes-=prior.bytes;nodes-=prior.nodes;}
  const count=array?p.length:Object.keys(p).length;
  if(!array)spend(b,16*count);
  if(removing)bytes-=Number(count>1)+(array?0:quotedBytes(k,STATE.bytes,b)+1);
  else{bytes+=m.bytes;nodes+=m.nodes;if(!overwrites)bytes+=Number(count>0)+(array?0:quotedBytes(k,STATE.bytes,b)+1);resource(tokens.length+m.depth<=MAX_DEPTH,'JSON depth exceeded');}
  sizeCheck({bytes,nodes,depth:0});
  if(array&&!replace)spend(b,16*(p.length-idx));
  if(removing){if(array)p.splice(idx,1);else delete p[idx];}
  else{const v=copy?cloneMeasured(value,m,b):value;if(array){if(replace)p[idx]=v;else p.splice(idx,0,v);}else put(p,k,v);}
  Object.assign(total,{bytes,nodes});
 }
 for(const op of ops){
  ensure(plain(op)&&typeof op.op==='string'&&typeof op.path==='string','INVALID_PATCH','Malformed JSON Patch operation');
  const dest=parts(op.path);spend(b,32*(dest.length+1));
  if(op.op==='test'){ensure(own(op,'value'),'INVALID_PATCH','Missing value');const value=atPath(out,dest);measureJson(value,STATE,b);measureJson(op.value,STATE,b);ensure(jsonEqual(value,op.value),'INVALID_PATCH','Test failed');continue;}
  if(op.op==='remove'){change(dest,null,null,'remove',false);continue;}
  let value,m,copy=true;
  if(op.op==='add'||op.op==='replace'){ensure(own(op,'value'),'INVALID_PATCH','Missing value');value=op.value;m=measureJson(value,STATE,b);}
  else if(op.op==='copy'||op.op==='move'){ensure(typeof op.from==='string','INVALID_PATCH','Missing from');const src=parts(op.from);spend(b,32*(src.length+1));ensure(op.op!=='move'||!(dest.length>src.length&&src.every((t,i)=>t===dest[i])),'INVALID_PATCH','Move into descendant');value=atPath(out,src);m=measureJson(value,STATE,b);if(op.op==='move'){change(src,null,null,'remove',false);copy=false;}}
  else throw error('INVALID_PATCH','Unknown operation');
  change(dest,value,m,op.op==='replace'?'replace':'add',copy);
 }
 return out;
}
function diagnose(e,head,events=[]){if(e?.code==='RESOURCE_LIMIT')return {status:'limited',code:e.code,message:e.message,sourceHead:validHead(head)?head:null};return {status:'broken',code:e.code||'INVALID_CHAIN',message:e.message||String(e),sourceHead:validHead(head)?head:null,tailIds:events.map(x=>physicalId(x.head))};}
async function inspect(s,head,limit=MAX_RECORDS){return inspectChain(s,head,limit);}
// Обратный аутентифицированный обход, затем прямой replay; один накопительный бюджет.
async function inspectChain(s,head,limit=MAX_RECORDS,visit,b=budget()){const start=budget(b);try{if(!stores.has(s))s=adoptStore(s);const revisionAtStart=beginRead(s);ensure(validHead(head),'INVALID_HEAD','Head required');const rev=[],seen=new Set();let h=head,decoded=splitHead(h);while(true){ensure(!seen.has(decoded.id),'CYCLE','Cycle in physical chain');seen.add(decoded.id);ensure(rev.length<limit,'RESOURCE_LIMIT','Chain too long');let r,previous;try{({record:r,previous}=await readDecoded(s,decoded,b));unchanged(s,revisionAtStart);}catch(e){const d=diagnose(e,head,rev);if(d.status==='limited')return d;d.invalid=h;d.tailIds=[decoded.id,...d.tailIds];d.recoveryHead=null;return d;}
 rev.push({head:h,r});if(!previous)break;h=r[1];decoded=previous;}
const events=rev.reverse();let state=clone(events[0].r[1].state,b);if(visit)visit(state,events[0].head,false);for(let i=1;i<events.length;i++){try{state=patch(state,events[i].r[2],b);}catch(e){if(e?.code==='RESOURCE_LIMIT')return diagnose(e,head);const d=diagnose(e,head,events.slice(i));d.invalid=events[i].head;return d;}if(visit)visit(state,events[i-1].head,true);}
unchanged(s,revisionAtStart);return {status:'complete',chain:{head,genesis:clone(events[0].r[1],undefined,RECORD),state,events,stats:deltaStats(b,start),size:measureJson(state)}};
}catch(e){return diagnose(e,head);}}
function diagnosticCost(value,offset=0){
 const m=measureJson(value,{bytes:LIMITS.debugBytes,nodes:LIMITS.debugNodes,depth:MAX_DEPTH+8});
 // Верхняя оценка отступов pretty JSON, включая закрывающие строки.
 const bytes=m.bytes+(4*(m.depth+offset)+8)*m.nodes;
 resource(bytes<=LIMITS.debugBytes,'Diagnostic output budget exceeded');return {bytes,nodes:m.nodes};
}
function diagnosticText(value){diagnosticCost(value);return JSON.stringify(value,null,2);}
async function debugDatabase(s,head){
 const b=budget(),root=await inspectChain(s,head,MAX_RECORDS,undefined,b),children=Object.create(null);
 let bytes=128,nodes=4;
 function account(name,value,offset){
  const m=diagnosticCost(value,offset);bytes+=m.bytes+quotedBytes(name,LIMITS.debugBytes)+16;nodes+=m.nodes;
  resource(bytes<=LIMITS.debugBytes&&nodes<=LIMITS.debugNodes,'Debug output budget exceeded');
 }
 account('root',root,1);
 if(root.status==='complete'){
  for(const [name,h] of Object.entries(getRootRefs(root.chain.state))){
   const child=await inspectChain(s,h,MAX_RECORDS,undefined,b);
   if(child.status==='limited')return diagnosticText({rootHead:head,status:'limited',diagnosis:child});
   account(name,child,2);children[name]=child;
  }
 }
 return diagnosticText({rootHead:head,root,children});
}
async function load(s,head){return loadChain(s,head);}
async function loadChain(s,head,visit,b){const x=await inspectChain(s,head,MAX_RECORDS,visit,b);if(x.status!=='complete')throw error(x.code,x.message,{diagnosis:x});return x.chain;}
async function genesis(s,name,state,parent=null,options={}){const rev=revision(s),overwrite=!!options.overwrite,b=budget();ensure(typeof name==='string'&&name.trim(),'INVALID_NAME','Document name required');ensure(parent===null||validHead(parent),'INVALID_HEAD','Invalid genesis parent');const r=validateRecord([null,{name,parent:parent===null?null:clone(parent),state:clone(state,b)}]);const size=measureJson(r[1].state);const {bytes,h}=await encodeRecord(r,b),idBytes=await address(h),id=encode64(idBytes),head=packHead(idBytes,h);const occupied=readCipher(s,id)!==undefined;if(occupied&&!overwrite){const old=await readRecord(s,head).catch(()=>null);unchanged(s,rev);if(old&&JSON.stringify(old)===JSON.stringify(r))return {head,existing:true,overwritten:false,stats:b,size};throw error('ROOT_OCCUPIED','Genesis slot occupied');}
const ciphertext=await encrypt(bytes,h,idBytes);unchanged(s,rev);writePhysical(s,id,ciphertext);return {head,existing:false,overwritten:occupied,stats:b,size};}
async function append(s,head,operations,options={}){const rev=revision(s),ops=cloneOps(operations),opts={overwrite:!!options.overwrite,timestamp:options.timestamp},chain=await load(s,head);return appendKnown(s,head,chain.state,ops,opts,rev,chain.stats);}
async function appendKnown(s,head,previous,operations,{overwrite=false,timestamp}={},rev=revision(s),prior){unchanged(s,rev);const b=budget(prior),state=patch(previous,operations,b),size=measureJson(state);const idBytes=await address(decodeHead(head)),id=encode64(idBytes);const occupied=readCipher(s,id)!==undefined;if(occupied&&!overwrite)throw error('SUCCESSOR_OCCUPIED','Canonical successor occupied',{id,predecessor:head});const stamp=timestamp||new Date().toISOString();ensure(iso(stamp),'INVALID_TIME','Invalid timestamp');const r=validateRecord([stamp,head,operations]);const {bytes,h}=await encodeRecord(r,b);const ciphertext=await encrypt(bytes,h,idBytes);unchanged(s,rev);writePhysical(s,id,ciphertext);return {head:packHead(idBytes,h),state,overwritten:occupied,stats:b,size};}
async function patchRoot(s,head,operations,options={}){
 const ops=cloneOps(operations),opts={overwrite:!!options.overwrite,timestamp:options.timestamp},tx=staging(s),proof=await checkedProof(s,head);
 const r=await appendKnown(tx,head,proof.state,ops,opts,revision(tx),proof.rootStats);
 await checkChange(tx,proof,r,null,r.overwritten);
 return {store:tx,rootHead:r.head};
}
function pointer(value,path,b){return clone(atPath(value,parts(path)),b);}
function escapePtr(k){return k.replace(/~/g,'~0').replace(/\//g,'~1');}
function getRootRefs(root){if(!plain(root))return {};if(!own(root,'$refs'))return {};ensure(plain(root.$refs),'INVALID_ROOT','$refs must be an object');const keys=Object.keys(root.$refs);resource(keys.length<=LIMITS.aliases,'Too many references');for(const k of keys)ensure(k.length>0&&!k.includes('/')&&validHead(root.$refs[k]),'INVALID_ROOT','Invalid $refs: '+k);return root.$refs;}
// Ссылка имеет ровно одно поле: {$ref:"/local/pointer"} или {$ref:"alias/path"}.
async function resolve(s,rootHead,currentHead,reference,{maxDepth=16}={}){ensure(validHead(rootHead)&&validHead(currentHead),'INVALID_HEAD','Need root and current heads');if(!stores.has(s))s=adoptStore(s);const b=budget();let ref=clone(reference,b);const rev=beginRead(s),proof=stores.get(s)?.proof;resource(Number.isSafeInteger(maxDepth)&&maxDepth>=0&&maxDepth<=MAX_DEPTH,'Reference depth budget exceeded');const root=await stateFor(s,rootHead,proof,b);const refs=getRootRefs(root);const visited=new Set();let here=currentHead;
 for(let depth=0;depth<maxDepth;depth++){ensure(plain(ref)&&Object.keys(ref).length===1&&typeof ref.$ref==='string','INVALID_REF','Expected {$ref: string}');const source=ref.$ref;mergeStats(b,{work:2*source.length,bytes:0,nodes:0,events:0,refs:1,refBytes:quotedBytes(source,LIMITS.replayRefBytes-b.refBytes,b)+64});let h,p;if(source.startsWith('/')){h=here;p=source;}else{const i=source.indexOf('/');ensure(i>0,'INVALID_REF','External ref must contain /');const name=source.slice(0,i);ensure(own(refs,name),'UNKNOWN_DOCUMENT','Unknown document '+name);h=refs[name];p=source.slice(i);if(p==='/')p='';}
 const signature=h+' '+p;ensure(!visited.has(signature),'REF_CYCLE','Reference cycle');visited.add(signature);const value=pointer(await stateFor(s,h,proof,b),p,b);if(plain(value)&&Object.keys(value).length===1&&own(value,'$ref')){ref=value;here=h;continue;}unchanged(s,rev);return {head:h,pointer:p,value};}
 throw error('REF_DEPTH','Reference resolution depth exceeded');}
// Proof не покидает ядро. Физическая мутация отзывает proof; проверенный commit устанавливает новый.
// Независимый verifier не доверяет кэшу.
function stateFor(s,head,proof,b){
 if(proof?.head===head)return proof.state;
 if(proof){spend(b,16*proof.children.size);for(const child of proof.children.values())if(child.head===head)return child.state;}
 return loadChain(s,head,undefined,b).then(c=>c.state);
}
async function readState(s,head){if(!stores.has(s))s=adoptStore(s);const rev=beginRead(s),b=budget(),state=await stateFor(s,head,stores.get(s)?.proof,b);unchanged(s,rev);return clone(state,b);}
async function checkedProof(s,head){
 const m=meta(s);if(m.proof?.head===head)return m.proof;
 return (await verifySnapshot(s,head,{install:false})).proof;
}
function refCost(refs,b){
 const m=measureJson(refs,STATE,b);resource(m.nodes-1<=LIMITS.aliases,'Too many references');mergeStats(b,{work:64*(m.nodes-1),bytes:0,nodes:0,events:0,refs:m.nodes-1,refBytes:m.bytes});
}
// Считаем даже удалённые из корня исторические alias; общие HEAD учитываются консервативно по alias.
function retain(p,alias,size){
 const bytes=p.bytes+size.bytes+quotedBytes(alias,LIMITS.proofBytes)+64,nodes=p.nodes+size.nodes+1;
 resource(p.count<LIMITS.aliases,'Too many historical aliases');resource(bytes<=LIMITS.proofBytes&&nodes<=LIMITS.proofNodes,'Retained proof budget exceeded');
 Object.assign(p,{bytes,nodes,count:p.count+1});
}
function proofSize(rootSize,children){const p={bytes:rootSize.bytes,nodes:rootSize.nodes,count:0};for(const [alias,child] of children)retain(p,alias,child.size);return p;}
async function checkChange(tx,proof,root,known,overwritten){
 if(overwritten){await openDatabase(tx,root.head);return;}
 const rev=revision(tx),children=new Map(proof.children),rootStats=root.stats,refs=getRootRefs(root.state);
 refCost(refs,rootStats);const total=budget(rootStats),changed=[];
 for(const [alias,head] of Object.entries(refs)){const last=children.get(alias);if(last?.head!==head){changed.push([alias,head,last]);children.delete(alias);}}
 for(const child of children.values())mergeStats(total,child.stats);
 const retained=proofSize(root.size,children);
 for(const [alias,head,last] of changed){
  resource(children.size<LIMITS.aliases,'Too many historical aliases');
  if(known?.alias===alias&&known.head===head&&(!last||last.head===known.previous)){
   mergeStats(total,known.stats);retain(retained,alias,known.size);children.set(alias,{head,state:known.state,stats:known.stats,size:known.size});
  }else{
   const next=await loadChain(tx,head,undefined,total);
   ensure(!last||next.events.some(e=>e.head===last.head),'REFERENCE_ROLLBACK','Document "'+alias+'" was replaced, rolled back or diverged across historical $refs');
   retain(retained,alias,next.size);children.set(alias,{head,state:next.state,stats:next.stats,size:next.size});
  }
 }
 unchanged(tx,rev);meta(tx).proof={head:root.head,state:root.state,rootStats,children};
}
function staging(s){const base=meta(s);ensure(!base.base,'INVALID_TRANSACTION','Nested staging is not supported');return makeStore({base,baseRev:base.rev,delta:new Map(),count:base.count,bytes:base.bytes,catalog:base.catalog?catalogFrom(base.catalog):null,rev:0,proof:base.proof});}
function publish(s,alias,newHead,oldHead=null){
 const m=meta(s);validPublication(alias,newHead);
 if(oldHead!==null)ensure(sameHead(m.catalog?.[alias],oldHead),'STALE_PUBLIC_HEAD','Published version changed');
 if(!m.catalog)m.catalog=Object.create(null);if(!own(m.catalog,alias))resource(Object.keys(m.catalog).length<LIMITS.publicHeads,'Too many published heads');put(m.catalog,alias,newHead);m.rev++;
}
function unpublish(s,alias){const m=meta(s);if(!m.catalog||!own(m.catalog,alias))return;delete m.catalog[alias];if(!Object.keys(m.catalog).length)m.catalog=null;m.rev++;}

async function createDatabase(s,name,{visible=true,entry=null}={}){const tx=staging(s);ensure(!visible||!own(meta(tx).catalog||{},name),'DUPLICATE_DB','DB alias already exists');const root={name,entry:clone(entry),$refs:{}};const g=await genesis(tx,name,root,null);if(visible)publish(tx,name,g.head);refCost(getRootRefs(root),g.stats);meta(tx).proof={head:g.head,state:root,rootStats:budget(g.stats),children:new Map()};return {store:tx,rootHead:g.head,genesis:g};}
async function createDocument(s,rootHead,name,initial,alias=null,options={}){
 const state=clone(initial),overwriteRoot=!!options.overwriteRoot,tx=staging(s),proof=await checkedProof(s,rootHead),refs=getRootRefs(proof.state),n=alias||name;
 ensure(typeof n==='string'&&n.length>0&&!n.includes('/')&&!own(refs,n),'DUPLICATE_DOCUMENT','Name already exists');
 const g=await genesis(tx,name,state,rootHead);
 const ops=own(proof.state,'$refs')?[{op:'add',path:'/$refs/'+escapePtr(n),value:g.head}]:[{op:'add',path:'/$refs',value:{[n]:g.head}}];
 const r=await appendKnown(tx,rootHead,proof.state,ops,{overwrite:overwriteRoot},revision(tx),proof.rootStats);
 await checkChange(tx,proof,r,{alias:n,head:g.head,state,stats:g.stats,size:g.size},r.overwritten||g.overwritten);
 return {store:tx,rootHead:r.head,documentHead:g.head};
}
async function patchDocument(s,rootHead,alias,operations,options={}){
 const ops=cloneOps(operations),overwriteChild=!!options.overwriteChild,overwriteRoot=!!options.overwriteRoot,tx=staging(s),proof=await checkedProof(s,rootHead),refs=getRootRefs(proof.state);
 ensure(own(refs,alias),'UNKNOWN_DOCUMENT','Unknown document');let p,r;
 try{p=await appendKnown(tx,refs[alias],proof.children.get(alias).state,ops,{overwrite:overwriteChild},revision(tx),proof.children.get(alias).stats);}catch(e){if(e.code==='SUCCESSOR_OCCUPIED')e.phase='child';throw e;}
 try{r=await appendKnown(tx,rootHead,proof.state,[{op:'replace',path:'/$refs/'+escapePtr(alias),value:p.head}],{overwrite:overwriteRoot},revision(tx),proof.rootStats);}catch(e){if(e.code==='SUCCESSOR_OCCUPIED')e.phase='root';throw e;}
 await checkChange(tx,proof,r,{alias,head:p.head,state:p.state,previous:refs[alias],stats:p.stats,size:p.size},p.overwritten||r.overwritten);
 return {store:tx,rootHead:r.head,documentHead:p.head};
}
// Независимый verifier проверяет всю историю корня и все исторически зарегистрированные ссылки.
async function verifyCatalog(s){
 if(!stores.has(s))s=adoptStore(s);const rev=revision(s),b=budget(),all=Object.create(null);let bytes=2,nodes=1;
 for(const [alias,head] of Object.entries(catalog(s))){
  let report;try{report=(await verifySnapshot(s,head,{install:false},b)).report;}catch(e){if(e.code==='RESOURCE_LIMIT')throw e;report={status:'failed',code:e.code||'ERROR',message:e.message};}
  unchanged(s,rev);const m=measureJson(report,{bytes:LIMITS.debugBytes,nodes:LIMITS.debugNodes,depth:MAX_DEPTH+8});bytes+=m.bytes+quotedBytes(alias,LIMITS.debugBytes)+2;nodes+=m.nodes;
  resource(bytes<=LIMITS.debugBytes&&nodes<=LIMITS.debugNodes,'Catalog verification output budget exceeded');put(all,alias,report);
 }
 return all;
}
async function verifyDatabase(s, rootHead, options={}) {
  return (await openDatabase(s,rootHead,options)).report;
}
async function openDatabase(s,rootHead,options={}) {const {chain,report}=await verifySnapshot(s,rootHead,options);return {chain,report};}
async function verifySnapshot(s,rootHead,{anchorHead,install=true}={},b=budget()) {
  if(!stores.has(s))s=adoptStore(s);const rev=beginRead(s);
  // Удаление alias из текущего корня не стирает прежние ссылки и запрет rollback.
  const history=new Map(), warnings=[];
  const checks={rootEvents:0,documents:0,activeDocuments:0,historicalReferences:0,causalOrigins:0};
  function scan(references, beforeHead, introduced) {
    refCost(references,b);
    for(const [name,head] of Object.entries(references)) {
      let entry=history.get(name);
      if(!entry){resource(history.size<LIMITS.aliases,'Too many historical aliases');entry={firstBefore:clone(beforeHead),firstEvent:introduced,heads:[]};history.set(name,entry);}
      const previous=entry.heads.at(-1);
      if(previous!==head) {
        entry.heads.push(clone(head));
        checks.historicalReferences++;
      }
    }
  }
  const root=await loadChain(s,rootHead,(state,before,introduced)=>scan(getRootRefs(state),before,introduced),b);
  checks.rootEvents=root.events.length;
  const activeRefs=getRootRefs(root.state),documents={},children=new Map(),loaded=new Map(),rootHeads=new Set(root.events.map(e=>e.head)),retained=proofSize(root.size,children);
  for(const [name,meta] of history){
    // Последний HEAD alias наследует все ранее зарегистрированные HEAD, даже после удаления и возврата alias.
    // Загрузка проверяет всю аутентифицированную историю документа.
    const lastHead=meta.heads.at(-1);let child=loaded.get(lastHead);if(!child){child=await loadChain(s,lastHead,undefined,b);loaded.set(lastHead,child);}else mergeStats(b,child.stats);retain(retained,name,child.size);children.set(name,{head:lastHead,state:child.state,stats:child.stats,size:child.size});
    const indices=new Map(child.events.map((e,i)=>[e.head,i]));
    let previousIndex=-1;
    for(const referencedHead of meta.heads){
      const index=indices.get(referencedHead);
      ensure(index!==undefined&&index>=previousIndex,'REFERENCE_ROLLBACK',
        'Document "'+name+'" was replaced, rolled back or diverged across historical $refs');
      previousIndex=index;
    }
    checks.documents++;
    const active=own(activeRefs,name);
    if(active)checks.activeDocuments++;
    const parent=child.genesis.parent;
    if(meta.firstEvent&&parent===meta.firstBefore)checks.causalOrigins++;
    else if(parent!==null&&!rootHeads.has(parent))
      warnings.push('Документ '+name+': genesis.parent не входит в ancestry выбранного корня');
    else if(meta.firstEvent&&parent!==null&&!sameHead(parent,meta.firstBefore))
      warnings.push('Документ '+name+': origin не совпадает с версией корня перед первой регистрацией (возможно, импортирован)');
    put(documents,name,{head:lastHead,active,events:child.events.length,referencedVersions:meta.heads.length,origin:parent});
  }
  if(anchorHead!==undefined){
    ensure(validHead(anchorHead),'INVALID_HEAD','Invalid trusted historical HEAD');
    const index=root.events.findIndex(e=>e.head===anchorHead);
    ensure(index>=0,'ANCHOR_MISMATCH','Trusted HEAD is not in the root ancestry');
    checks.anchorIndex=index;
  }
  // Возвращаемая chain доступна вызывающему коду: счётчики proof должны быть отдельным объектом.
  unchanged(s,rev);const proof={head:rootHead,state:clone(root.state),rootStats:budget(root.stats),children};if(install&&stores.has(s))meta(s).proof=proof;return {chain:root,proof,report:{status:'complete',rootHead,checks,documents,warnings}};
}
// Восстановление явно разрушительно. Перезаписанный слот может принадлежать другой истории;
// его содержимое не удаляется.
async function truncateInvalidTail(s,diagnosis,recoveryHead) {
  const rev=revision(s);
  ensure(diagnosis&&diagnosis.code!=='RESOURCE_LIMIT'&&diagnosis.status==='broken'&&validHead(diagnosis.sourceHead)&&Array.isArray(diagnosis.tailIds),'INVALID_TRUNCATION','Broken diagnosis required');
  ensure(validHead(recoveryHead),'INVALID_HEAD','Explicit recovery head required');
  const fresh=await inspect(s,diagnosis.sourceHead);
  ensure(fresh.status==='broken'&&fresh.code===diagnosis.code&&JSON.stringify(fresh.tailIds)===JSON.stringify(diagnosis.tailIds),'STALE_DIAGNOSIS','Diagnosis is stale');
  // Если повреждённый слот не successor выбранного recovery HEAD, граница не доказана.
  const invalid=validHead(fresh.invalid)?physicalId(fresh.invalid):null;
  ensure(validId(invalid),'INVALID_TRUNCATION','No identifiable corrupt physical slot');
  ensure(await successorId(recoveryHead)===invalid,'INVALID_RECOVERY_HEAD','Recovery head must precede the corrupt slot');
  const recovered=await load(s,recoveryHead);
  ensure(recovered.events.length>0,'INVALID_RECOVERY_HEAD','Recovery chain is invalid');
  const descendants=fresh.tailIds.filter(id=>id!==invalid);
  // Удаляются только доказанные потомки повреждённого слота; occupant остаётся.
  const deletions=[];
  for(const id of descendants){
    if(readCipher(s,id)===undefined)continue;
    // Эти записи аутентифицированы при обратном обходе повреждённой цепочки.
    deletions.push(id);
  }
  unchanged(s,rev);const out=staging(s);
  for(const id of deletions)removePhysical(out,id);
  return {store:out,recoveryHead,deletedIds:deletions,keptInvalidSlot:invalid};
}
function commit(s,tx){
 const base=meta(s),stage=meta(tx);ensure(stage.base===base,'INVALID_TRANSACTION','Wrong transaction base');
 // Stage владеет каталогом; commit передаёт его без повторной копии.
 for(const [id,ct] of stage.delta)ct===REMOVED?delete base.raw[id]:put(base.raw,id,ct);
 base.count=stage.count;base.bytes=stage.bytes;base.catalog=stage.catalog;
 base.proof=stage.proof;base.rev++;stage.closed=true;return s;
}
// Разрушительная перезапись требует явного подтверждения вызывающей оболочки.
async function overwrite(s,head,ops){return append(s,head,ops,{overwrite:true});}
export {VERSION,LIMITS,measureJson,newStore,validateStore,parseStore,adoptStore,revision,storeInfo,snapshot,catalog,readCipher,writePhysical,removePhysical,unpublish,packHead,unpackHead,validHead,sameHead,assertJson,patch,pointer,resolve,readState,getRootRefs,genesis,append,inspect,debugDatabase,diagnosticText,load,successorId,rootId,readRecord,createDatabase,createDocument,patchDocument,patchRoot,verifyDatabase,verifyCatalog,openDatabase,truncateInvalidTail,staging,publish,commit,overwrite,escapePtr,encode64,decode64};
