'use strict';
// N2: изолированный эксперимент; не включать в build.py или production.
// Байтовый LZ: словарь — префикс виртуальной истории, окно 65535, 2 позиции на bucket.
const W=4096,MAX=40*1024*1024,MAXC=MAX+Math.ceil(MAX/128)+4;
const fail=code=>{throw Object.assign(Error(code),{code});};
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
function delta(D,B,s={}){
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
function encode(B,D=empty(),s={}){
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
function decode(C,D=empty(),max=MAX,s={}){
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
const enc=new TextEncoder(),dec=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true});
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
module.exports={W,MAX,MAXC,empty,cat,tail,delta,applyDelta,encode,decode,message,header};
