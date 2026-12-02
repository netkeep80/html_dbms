'use strict';
// R1 witness: только анализ в памяти; не пишет изменённый production.
const base='5c624bb45e9affacf70ccc9edc0163af0898776f';
function parse(source,path,acorn){
 const comments=[],tokens=[];
 const ast=acorn.parse(source,{ecmaVersion:'latest',sourceType:path.endsWith('.cjs')?'script':'module',allowHashBang:true,allowReturnOutsideFunction:path.endsWith('.cjs'),locations:true,onToken:tokens,onComment:comments});
 const canonical=JSON.stringify(ast,(k,v)=>['start','end','loc','range'].includes(k)?undefined:typeof v==='bigint'?{'$bigint':v.toString()}:v);
 const lexical=JSON.stringify(tokens.filter(x=>x.type.label!=='eof').map(x=>[x.type.label,source.slice(x.start,x.end)]));
 return {canonical,lexical,comments};
}
function witness(path,source,rows,acorn,byteLength){
 const before=parse(source,path,acorn);
 const removals=rows.filter(x=>x.category==='explanatory').sort((a,b)=>b.startUtf16-a.startUtf16);
 let after=source;
 for(const row of removals){
  const start=row.startUtf16,end=row.endUtf16,raw=source.slice(start,end);
  if(raw!==row.text||!before.comments.some(c=>c.start===start&&c.end===end))throw Error('Not an original comment '+path+':'+row.line);
  // Не удалять переносы (ASI); соседние токены не склеивать.
  const nl=(raw.match(/\r\n|\r|\n|\u2028|\u2029/g)||[]).join('');
  const gap=nl||((start>0&&end<source.length&&!/\s/.test(source[start-1])&&!/\s/.test(source[end]))?' ':'');
  after=after.slice(0,start)+gap+after.slice(end);
 }
 const next=parse(after,path,acorn);
 if(before.canonical!==next.canonical)throw Error('AST differs '+path);
 if(before.lexical!==next.lexical)throw Error('Token stream differs '+path);
 const gross=removals.reduce((n,c)=>n+c.bytes,0);
 const net=byteLength(source)-byteLength(after);
 if(next.comments.length!==before.comments.length-removals.length)throw Error('Unexpected comment count '+path);
 const originalProtected=rows.filter(x=>x.category!=='explanatory').map(x=>x.text);
 const nextProtected=next.comments.map(x=>after.slice(x.start,x.end));
 if(JSON.stringify(originalProtected)!==JSON.stringify(nextProtected))throw Error('Protected comments changed '+path);
 return {path,gross,net,removed:removals.length,protected:nextProtected.length,astEqual:true,tokensEqual:true,retainedLineTerminators:true,sourceBeforeBytes:byteLength(source),hypotheticalAfterBytes:byteLength(after)};
}
module.exports={base,witness};
if(typeof require==='function'&&require.main===module){
 const fs=require('node:fs'),cp=require('node:child_process');
 const {gitBlob,PARSER_BLOB}=require('./analyze-js.cjs'),{bytes}=require('./comment-inventory.cjs');
 const parser=process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
 if(gitBlob(parser)!==PARSER_BLOB)throw Error('Use exact Node 22.16.0');
 const m={exports:{}};new Function('exports','module',parser)(m.exports,m);
 const inv=JSON.parse(cp.execFileSync('git',['show','0b8c6feeec7ae56fc3897df6f31e7e64e4f47235:docs/review-66/r0-comments.json'],{encoding:'utf8'}));
 const results=inv.files.filter(f=>/\.(js|cjs)$/.test(f.path)).map(f=>{
   const s=cp.execFileSync('git',['show',base+':'+f.path],{encoding:'utf8'});if(gitBlob(s)!==f.sha)throw Error('blob mismatch');
   return witness(f.path,s,f.rows,m.exports,bytes);
 });
 process.stdout.write(JSON.stringify({base,results},null,2)+'\n');
}
