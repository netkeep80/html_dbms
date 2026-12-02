'use strict';
// R0 evidence only. Exact BASE source; never loaded by product.
const BASE='5c624bb45e9affacf70ccc9edc0163af0898776f';
const PARSER_BLOB='aacf9749a69ebb65a04fff15307521a28385248a';
const CORE=[
 [1,'Shared/other'],[4,'Resource admission'],[10,'Shared/other'],[18,'Resource admission'],[57,'JSON/N0/Pointer/Patch'],[88,'Resource admission'],[93,'JSON/N0/Pointer/Patch'],[121,'Crypto/wire'],[140,'Codec/LZ/FIFO'],[210,'Crypto/wire'],[240,'Resource admission'],[258,'Physical store'],[281,'JSON/N0/Pointer/Patch'],[299,'Stage/commit/exact preview'],[320,'JSON/N0/Pointer/Patch'],[387,'Resource admission'],[395,'Replay/proof'],[403,'Crypto/wire'],[413,'Replay/proof'],[468,'JSON editor/draft/history/debug'],[469,'Stage/commit/exact preview'],[590,'Shared/other'],[619,'JSON editor/draft/history/debug'],[926,'Sandbox/RPC'],[938,'Stage/commit/exact preview'],[948,'Replay/proof'],[965,'Compaction'],[1027,'Shared/other']
];
const APP=[[1,'System shell'],[47,'JSON editor/draft/history/debug'],[70,'Stage/commit/exact preview'],[146,'Sandbox/RPC'],[181,'Build/export'],[230,'Compaction'],[285,'System shell'],[295,'JSON editor/draft/history/debug'],[316,'System shell']];
function utf8(s){const a=[];for(const ch of s){const c=ch.codePointAt(0);if(c<128)a.push(c);else if(c<2048)a.push(192|(c>>6),128|(c&63));else if(c<65536)a.push(224|(c>>12),128|((c>>6)&63),128|(c&63));else a.push(240|(c>>18),128|((c>>12)&63),128|((c>>6)&63),128|(c&63));}return a;}
function sha1(a){const b=a.slice(),bits=a.length*8;b.push(128);while(b.length%64!==56)b.push(0);for(let i=7;i>=0;i--)b.push(Math.floor(bits/2**(8*i))&255);let h=[0x67452301,0xefcdab89,0x98badcfe,0x10325476,0xc3d2e1f0];const rot=(x,n)=>(x<<n)|(x>>>(32-n));for(let p=0;p<b.length;p+=64){const w=[];for(let i=0;i<16;i++)w.push((b[p+4*i]<<24)|(b[p+4*i+1]<<16)|(b[p+4*i+2]<<8)|b[p+4*i+3]);for(let i=16;i<80;i++)w.push(rot(w[i-3]^w[i-8]^w[i-14]^w[i-16],1));let [v,z,c,d,e]=h;for(let i=0;i<80;i++){let f,k;if(i<20){f=(z&c)|(~z&d);k=0x5a827999;}else if(i<40){f=z^c^d;k=0x6ed9eba1;}else if(i<60){f=(z&c)|(z&d)|(c&d);k=0x8f1bbcdc;}else{f=z^c^d;k=0xca62c1d6;}const t=(rot(v,5)+f+e+k+w[i])|0;e=d;d=c;c=rot(z,30);z=v;v=t;}h=h.map((x,i)=>(x+[v,z,c,d,e][i])|0);}return h.map(x=>(x>>>0).toString(16).padStart(8,'0')).join('');}
function gitBlob(s){const a=utf8(s);return sha1(utf8('blob '+a.length+'\0').concat(a));}
function physical(s){const a=[];let at=0;for(const m of s.matchAll(/\r\n|\r|\n/g)){a.push({start:at,end:m.index,next:m.index+m[0].length});at=m.index+m[0].length;}if(at<s.length)a.push({start:at,end:s.length,next:s.length});return a;}
const isFn=n=>/^(FunctionDeclaration|FunctionExpression|ArrowFunctionExpression)$/.test(n.type);
const decisions=new Set(['IfStatement','ConditionalExpression','ForStatement','ForInStatement','ForOfStatement','WhileStatement','DoWhileStatement','LogicalExpression','CatchClause']);
const logic=n=>n.type.endsWith('Statement')||n.type.endsWith('Declaration')||['SwitchCase','CatchClause','ConditionalExpression','LogicalExpression','VariableDeclarator','AssignmentExpression','AwaitExpression','CallExpression','NewExpression','ChainExpression'].includes(n.type);
function classify(path){if(path==='src/core.js')return CORE;if(path==='src/app.js')return APP;if(path==='src/json-editor.js')return [[1,'JSON editor/draft/history/debug']];if(path==='src/sandbox.js')return [[1,'Sandbox/RPC']];if(path==='examples/cash/cash-entry.js')return [[1,'Cash example (shared/other)']];if(path.startsWith('tests/'))return [[1,'Tests/oracles']];if(path.startsWith('examples/cash/'))return [[1,'Build/export']];return [[1,'Shared/other']];}
function analyze(path,s,acorn,expectedSha){
 if(acorn.version!=='8.14.1')throw Error('Wrong parser version '+acorn.version);
 const blob=gitBlob(s);if(blob!==expectedSha)throw Error('Git blob mismatch '+path);
 if(/[\u2028\u2029]/.test(s))throw Error('Unsupported physical line separator '+path);
 const tokens=[],comments=[];const ast=acorn.parse(s,{ecmaVersion:'latest',sourceType:path.endsWith('.cjs')?'script':'module',locations:true,onToken:tokens,onComment:comments,allowHashBang:true,allowReturnOutsideFunction:path.endsWith('.cjs')});
 const lines=physical(s),len=s.length,byte=new Uint32Array(len+1);let pos=0,b=0;
 for(const ch of s){const n=ch.length,sz=utf8(ch).length;byte[pos]=b;if(n===2)byte[pos+1]=b;b+=sz;pos+=n;byte[pos]=b;}
 function lineAt(x){let lo=0,hi=lines.length;while(lo<hi){const mid=(lo+hi)>>1;if(lines[mid].next<=x)lo=mid+1;else hi=mid;}return Math.min(lo,Math.max(0,lines.length-1))+1;}
 function range(n){return [n.start,n.end,byte[n.start],byte[n.end],n.loc.start.line,n.loc.start.column,n.loc.end.line,n.loc.end.column];}
 const componentRanges=classify(path).map(([line,name],i,a)=>({name,start:lines[line-1]?.start??len,end:i+1<a.length?(lines[a[i+1][0]-1]?.start??len):len}));
 const compAt=p=>componentRanges.find(x=>x.start<=p&&p<x.end)?.name??componentRanges.at(-1).name;
 const fn=[],blocks=[],calls=[],entries=[],errors=[],imports=[],exports=[],branchArms=[],api=[];
 const rootScope={parent:null,kind:'function',bindings:new Map()},scopes=[];
 function scope(p,kind){const x={parent:p,kind,bindings:new Map()};scopes.push(x);return x;}
 function bind(sc,name,target,kind){if(!name)return;const a=sc.bindings.get(name)||[];a.push({target,kind});sc.bindings.set(name,a);}
 function names(n){if(!n)return [];if(n.type==='Identifier')return [n.name];if(n.type==='RestElement')return names(n.argument);if(n.type==='AssignmentPattern')return names(n.left);if(n.type==='ArrayPattern')return n.elements.flatMap(names);if(n.type==='ObjectPattern')return n.properties.flatMap(x=>names(x.type==='RestElement'?x.argument:x.value));return [];}
 const fnIds=new Map(),pending=[],mutations=[];
 function label(n,p){if(n.id?.name)return n.id.name;if(p?.type==='VariableDeclarator')return names(p.id).join(',')||'<pattern>';if(p?.type==='Property'||p?.type==='MethodDefinition')return p.key.name??p.key.value??'<computed>';if(p?.type==='AssignmentExpression')return s.slice(p.left.start,p.left.end).slice(0,120);if(p?.type==='CallExpression')return p.callee===n?'<iife>':'<callback:'+s.slice(p.callee.start,p.callee.end).slice(0,90)+'>';return '<anonymous>';}
 function visit(n,p,sc,fi,bi,depth){
  if(!n||typeof n.type!=='string')return;
  const originalScope=sc;let current=fi,currentBlock=bi;
  if(n.type==='FunctionDeclaration'&&n.id)bind(sc,n.id.name,n,'function-declaration');
  if(n.type==='VariableDeclaration'){let dest=sc;if(n.kind==='var')while(dest.parent&&dest.kind!=='function')dest=dest.parent;for(const d of n.declarations)for(const name of names(d.id))bind(dest,name,d.init&&isFn(d.init)?d.init:null,n.kind);}
  if(n.type==='ClassDeclaration'&&n.id)bind(sc,n.id.name,null,'class');
  if(n.type==='ImportDeclaration'){for(const sp of n.specifiers){bind(sc,sp.local.name,null,'import:'+n.source.value);imports.push([sp.local.name,sp.imported?.name??sp.type,n.source.value,...range(sp)]);}}
  if(isFn(n)){
   current=fn.length+1;fnIds.set(n,current);fn.push({id:current,parent:fi,name:String(label(n,p)),kind:n.type,range:range(n),component:compAt(n.start),async:!!n.async,generator:!!n.generator,decisions:0});
   sc=scope(sc,'function');if(n.type==='FunctionExpression'&&n.id)bind(sc,n.id.name,n,'named-function');for(const param of n.params)for(const name of names(param))bind(sc,name,null,'parameter');
   currentBlock=0;
  }else if(n.type==='BlockStatement'||n.type==='SwitchStatement'||n.type==='CatchClause'||['ForStatement','ForInStatement','ForOfStatement'].includes(n.type)){
   sc=scope(sc,'block');if(n.type==='CatchClause')for(const name of names(n.param))bind(sc,name,null,'catch');
  }
  if(logic(n)&&!isFn(n)){currentBlock=blocks.length+1;blocks.push({id:currentBlock,parent:currentBlock===bi?0:(current===fi?bi:0),function:current,kind:n.type,range:range(n),component:compAt(n.start),depth});}
  const isDecision=decisions.has(n.type)||(n.type==='SwitchCase'&&n.test!==null);
  if(isDecision&&current)fn[current-1].decisions++;
  const arm=(name,node)=>branchArms.push([current,currentBlock,n.type,name,node?range(node):null,range(n)]);
  if(n.type==='IfStatement'||n.type==='ConditionalExpression'){arm('condition',n.test);arm('then',n.consequent);arm('else',n.alternate);}
  if(n.type==='LogicalExpression'){arm('left',n.left);arm('right-if-evaluated',n.right);arm('short-circuit',null);}
  if(['ForStatement','ForInStatement','ForOfStatement','WhileStatement','DoWhileStatement'].includes(n.type)){arm('body',n.body);arm('exit',null);if(n.test)arm('condition',n.test);}
  if(n.type==='SwitchCase'){arm(n.test?'case':'default',n.test);for(const c of n.consequent)arm('case-statement',c);}
  if(n.type==='TryStatement'){arm('try',n.block);arm('catch',n.handler);arm('finally',n.finalizer);}
  if(n.type==='VariableDeclarator'&&n.id.type==='Identifier'&&n.id.name==='api'&&n.init?.type==='CallExpression'&&n.init.arguments[0]?.type==='ObjectExpression')for(const p of n.init.arguments[0].properties)api.push(['sandbox-api',p.key.name??p.key.value,range(p)]);
  if(n.type==='AssignmentExpression'&&s.slice(n.left.start,n.left.end)==='globalThis.HTML_DBMS'&&n.right?.type==='CallExpression'&&n.right.arguments[0]?.type==='ObjectExpression')for(const p of n.right.arguments[0].properties)api.push(['trusted-browser-api',p.key.name??p.key.value,range(p)]);
  if(n.type==='CallExpression'||n.type==='NewExpression'){
   let callee=s.slice(n.callee.start,n.callee.end).slice(0,160);pending.push({n,sc,caller:current,block:currentBlock,callee});
   if(n.callee.type==='Identifier'&&['error','ensure','fail','need'].includes(n.callee.name)){
    let arg=n.arguments[n.callee.name==='ensure'||n.callee.name==='need'?1:0];if(arg?.type==='Literal'&&typeof arg.value==='string'&&/^[A-Z][A-Z0-9_]+$/.test(arg.value))errors.push([arg.value,current,...range(arg)]);
   }
   if(n.callee.type==='Identifier'&&n.callee.name==='require'&&n.arguments[0]?.type==='Literal')imports.push(['require','commonjs',n.arguments[0].value,...range(n)]);
   if(n.callee.type==='MemberExpression'&&['addEventListener','postMessage','setTimeout','queueMicrotask','requestAnimationFrame'].includes(n.callee.property.name))entries.push(['registration-or-dispatch',callee,current,...range(n)]);
  }
  if(n.type==='AssignmentExpression'){
   if(n.left.type==='Identifier')mutations.push([sc,n.left.name]);
   if(n.left.type==='MemberExpression'&&/^on\w+$/.test(n.left.property.name??''))entries.push(['event-handler',s.slice(n.left.start,n.left.end),current,...range(n)]);
   if(s.slice(n.left.start,n.left.end)==='module.exports')entries.push(['commonjs-export','module.exports',current,...range(n)]);
  }
  if(n.type==='ExportNamedDeclaration'){for(const sp of n.specifiers)exports.push([sp.local.name,sp.exported.name,...range(sp)]);if(n.declaration?.id?.name)exports.push([n.declaration.id.name,n.declaration.id.name,...range(n.declaration)]);}
  if(n.type==='ExportDefaultDeclaration')exports.push(['default','default',...range(n)]);
  for(const [k,v] of Object.entries(n)){if(k==='loc')continue;if(Array.isArray(v))for(const x of v)visit(x,n,sc,current,currentBlock,depth+1);else if(v&&typeof v==='object'&&typeof v.type==='string')visit(v,n,sc,current,currentBlock,depth+1);}
 }
 visit(ast,null,rootScope,0,0,0);
 function lookup(sc,name){for(let c=sc;c;c=c.parent)if(c.bindings.has(name))return c.bindings.get(name);return null;}
 const mutated=new Set();for(const [sc,name] of mutations){const binding=lookup(sc,name);if(binding)mutated.add(binding);}
 for(const p of pending){let target=null,kind='dynamic/unresolved';const n=p.n;
  if(isFn(n.callee)){target=fnIds.get(n.callee)??null;kind='direct-function-expression';}
  else if(n.callee.type==='Identifier'){const a=lookup(p.sc,n.callee.name);if(a?.length===1&&a[0].target){target=fnIds.get(a[0].target)??null;kind=mutated.has(a)?'mutable-binding-candidate':'lexical-binding-candidate';}else if(a?.length===1&&a[0].kind.startsWith('import:'))kind=a[0].kind;else if(a)kind='bound-value-unresolved';else kind='external-or-global';}
  else if(n.callee.type==='MemberExpression')kind='member-dispatch-unresolved';
  calls.push([p.caller,p.block,p.callee,target,kind,...range(n)]);
 }
 const boundaries=new Set([0,len]);for(const u of [...fn,...blocks]){boundaries.add(u.range[0]);boundaries.add(u.range[1]);}for(const x of componentRanges){boundaries.add(x.start);boundaries.add(x.end);}
 const bb=[...boundaries].sort((a,b)=>a-b);
 const own=new Map(),seg=[];function narrow(xs,p){let best=null;for(const u of xs)if(u.range[0]<=p&&p<u.range[1]&&(!best||u.range[1]-u.range[0]<best.range[1]-best.range[0]||(u.range[1]-u.range[0]===best.range[1]-best.range[0]&&u.id>best.id)))best=u;return best;}
 function owner(p){const f=narrow(fn,p),bl=narrow(blocks.filter(x=>x.function===(f?.id??0)),p);return [compAt(p),f?.id??0,bl?.id??0];}
 function row(o){const key=JSON.stringify(o);let v=own.get(key);if(!v){v=[...o,0,0,0,0,0,0];own.set(key,v);}return v;}
 for(let i=0;i+1<bb.length;i++){const start=bb[i],end=bb[i+1],o=owner(start),v=row(o);v[3]+=byte[end]-byte[start];seg.push([start,end,byte[start],byte[end],...o]);}
 const ts=tokens.filter(t=>t.type.label!=='eof');
 function firstSpan(spans,l){for(const t of spans){if(t.end<=l.start)continue;if(t.start>=l.end)break;const a=Math.max(l.start,t.start),z=Math.min(l.end,t.end);const m=s.slice(a,z).search(/\S/);if(m>=0)return a+m;}return null;}
 for(const l of lines){const txt=s.slice(l.start,l.end),blank=!txt.trim(),t=blank?null:firstSpan(ts,l),c=blank?null:firstSpan(comments,l),anchor=t??c??(l.start+Math.max(0,txt.search(/\S/)));if(!blank&&t===null&&c===null)throw Error('Unclassified nonblank JS line '+path+':'+lineAt(l.start));const v=row(owner(anchor));v[4]++;if(blank)v[6]++;else if(t!==null)v[5]++;else v[7]++;if(c!==null)v[8]++;}
 const ownership=[...own.values()];const total=ownership.reduce((a,v)=>a.map((x,i)=>x+v[i+3]),[0,0,0,0,0,0]);if(total[0]!==b||total[1]!==lines.length||total[1]!==total[2]+total[3]+total[4])throw Error('Nonconserving ownership '+path);
 const byComponent={};for(const v of ownership){const a=byComponent[v[0]]??=[0,0,0,0,0,0];for(let i=0;i<6;i++)a[i]+=v[i+3];}
 const byFn={};for(const v of ownership){const a=byFn[v[1]]??=[0,0,0,0,0,0];for(let i=0;i<6;i++)a[i]+=v[i+3];}
 for(const f of fn){f.inclusiveBytes=f.range[3]-f.range[2];f.inclusivePhysicalLines=f.range[6]-f.range[4]+Number(f.range[7]>0);f.exclusive=byFn[f.id]??[0,0,0,0,0,0];f.cyclomaticDefined=1+f.decisions;}
 return {path,blob,parser:acorn.version,columns:{range:['startUtf16','endUtf16','startByte','endByte','startLine','startColumn','endLine','endColumn'],metrics:['bytes','loc','sloc','blank','commentOnly','commentAny'],ownership:['component','functionId','logicalBlockId','bytes','loc','sloc','blank','commentOnly','commentAny'],segment:['startUtf16','endUtf16','startByte','endByte','component','functionId','logicalBlockId'],call:['callerFunctionId','blockId','calleeText','targetFunctionId','resolution','startUtf16','endUtf16','startByte','endByte','startLine','startColumn','endLine','endColumn']},total,byComponent,componentRanges,functions:fn,blocks,calls,entries,errors,imports,exports,branchArms,api,ownership,segments:seg};
}
module.exports={BASE,PARSER_BLOB,gitBlob,analyze,physical};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),cp=require('node:child_process'),path=require('node:path');
 const out=process.argv[2];if(!out)throw Error('Usage: node docs/review-66/analyze-js.cjs OUTDIR (from Git checkout)');
 const parser=process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
 if(gitBlob(parser)!==PARSER_BLOB)throw Error('Use Node 22.16.0 with exact vendored Acorn blob');
 const e={},m={exports:e};new Function('exports','module',parser)(e,m);
 const list=cp.execFileSync('git',['ls-tree','-rz',BASE],{encoding:'utf8'}).split('\0').filter(Boolean).map(x=>{const [head,p]=x.split('\t');return {path:p,sha:head.split(' ')[2]};});
 fs.mkdirSync(out,{recursive:true});
 for(const f of list.filter(x=>/\.(?:js|cjs|mjs)$/.test(x.path)&&!x.path.startsWith('dist/'))){const s=cp.execFileSync('git',['show',BASE+':'+f.path],{encoding:'utf8',maxBuffer:8*1024*1024});const a=analyze(f.path,s,m.exports,f.sha);fs.writeFileSync(path.join(out,f.path.replaceAll('/','__')+'.json'),JSON.stringify(a)+'\n');}
}
