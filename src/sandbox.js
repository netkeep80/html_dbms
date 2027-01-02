

(function(){'use strict';let sequence=0;const pending=new Map(),channel=new MessageChannel(),port=channel.port1,send=port.postMessage.bind(port),close=port.close.bind(port);
const request=(method,payload)=>new Promise((resolve,reject)=>{if(pending.size>=8){reject(Error('RESOURCE_LIMIT: RPC concurrency limit exceeded'));return;}const id=++sequence;pending.set(id,{resolve,reject});try{send({kind:'html-dbms-rpc',id,method,payload});}catch(e){pending.delete(id);reject(e);}});
const api=Object.freeze({read:(pointer='')=>request('read',{pointer}),patch:operations=>request('patch',{operations}),getHead:()=>request('getHead',{}),exportJson:(text,filename)=>request('exportJson',{text,filename})});
let started=false;
port.onmessage=async event=>{const data=event.data;if(!data||typeof data!=='object')return;if(data.kind==='html-dbms-reply'){const p=pending.get(data.id);if(!p)return;pending.delete(data.id);data.ok?p.resolve(data.value):p.reject(new Error(data.error));queueMicrotask(()=>send({kind:'html-dbms-ack',id:data.id}));}
if(data.kind==='html-dbms-changed')document.getElementById('app').dispatchEvent(new Event('dbchange'));
if(data.kind==='html-dbms-start'&&!started){started=true;try{const blob=new Blob([data.source],{type:'text/javascript'});const url=URL.createObjectURL(blob);try{const module=await import(url);const main=module[data.exportName||'main'];if(typeof main!=='function')throw Error('Не найден export '+data.exportName);const mount=document.getElementById('app');
if(data.collection){
 mount.dataset.editCollection=data.collection;
 mount.addEventListener('dbview',e=>send({kind:'html-dbms-view',cleanHead:e.detail}));
}
await main(api,mount);}finally{URL.revokeObjectURL(url);}}catch(e){document.getElementById('app').textContent='Ошибка запуска entry: '+(e?.message||e);send({kind:'html-dbms-error',error:String(e?.message||e)});}}};
window.addEventListener('pagehide',()=>{send({kind:'html-dbms-revoke'});close();},{once:true});
parent.postMessage({kind:'html-dbms-ready'},'*',[channel.port2]);})();
