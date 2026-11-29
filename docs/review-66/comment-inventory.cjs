'use strict';
// Аналитический инструмент R0. Не подключается к runtime.
const BASE='5c624bb45e9affacf70ccc9edc0163af0898776f';
const cats=['explanatory','functional-marker','semantic-directive','license-notice'];
const marker=/^(?:CORE_JS|APP_JS|JSON_EDITOR|SANDBOX_JS|SANDBOX_DOCUMENT|ARCHITECTURE_TEXT)$/;
function bytes(s){let n=0;for(const ch of s){const c=ch.codePointAt(0);n+=c<128?1:c<2048?2:c<65536?3:4;}return n;}
function cls(raw,path){
 const inner=raw.replace(/^(?:\/\/|\/\*|<!--|#)\s*/,'').replace(/(?:\*\/|-->)$/,'').trim();
 if(marker.test(inner))return 'functional-marker';
 if(/^(?:#!|#.*coding[:=]|\/\/[#!]|\/\*[#!])/.test(raw)||/^(?:istanbul\s+ignore\b|c8\s+ignore\b|v8\s+ignore\b|@(?:ts-|jsx|license\b|preserve\b)|type\s*:|noqa\b|pylint\b|ruff\b|fmt\s*:|pragma\b|shellcheck\b|sourceMappingURL\b|sourceURL\b|eslint\b|prettier\b|webpack\b|@__PURE__|#__PURE__)/i.test(inner)){
  if(/^(?:@license\b|@preserve\b)/i.test(inner))return 'license-notice';
  return 'semantic-directive';
 }
 if(/(?:SPDX-License-Identifier|copyright\s*(?:©|\(c\)|20\d\d)|licensed under|all rights reserved)/i.test(inner))return 'license-notice';
 return 'explanatory';
}
function scanPython(s){
 // Ограниченный лексический сканер исходного корпуса. Проверка CPython tokenize
 // отдельно; не объявлять полным токенизатором Python. f-string с '#' помечается.
 const ranges=[],warnings=[],strings=[];
 for(let i=0;i<s.length;){
  if(s[i]==='#'){const j=s.indexOf('\n',i),end=j<0?s.length:j;ranges.push([i,end]);i=end;continue;}
  if(s[i]==='"'||s[i]==="'"){
   const start=i,q=s[i],d=s.slice(i,i+3)===q.repeat(3)?q.repeat(3):q;
   const prefix=s.slice(Math.max(0,i-3),i).match(/(?:^|[^A-Za-z0-9_])([rRuUbBfF]{1,2})$/)?.[1]??'';
   i+=d.length;let closed=false;
   while(i<s.length){if(s[i]==='\\'){i+=2;continue;}if(s.startsWith(d,i)){i+=d.length;closed=true;break;}if(d.length===1&&s[i]==='\n')throw Error('unterminated short string at '+start);i++;}
   if(!closed)throw Error('unterminated string at '+start);
   const v=s.slice(start,i);strings.push({start,end:i,prefix});
   if(/f/i.test(prefix)&&v.includes('#'))warnings.push({type:'f-string-hash',start,end:i,text:v});
   continue;
  }
  i++;
 }
 return {ranges,warnings,strings};
}
function scanMarkup(s){
 const ranges=[],warnings=[];
 // На BASE оба шаблона содержат только обычную разметку, один CSS-блок и
 // JS insertion placeholders; полноценные embedded JS идут из src/*.js.
 for(const m of s.matchAll(/<!--[\s\S]*?-->/g))ranges.push([m.index,m.index+m[0].length]);
 for(const m of s.matchAll(/<(style|script)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi)){
  const start=m.index+m[0].indexOf('>')+1,body=m[2];
  if(m[1].toLowerCase()==='style'){
   // На BASE CSS не содержит строк, внутри которых встречается начало комментария.
   for(const c of body.matchAll(/\/\*[\s\S]*?\*\//g))ranges.push([start+c.index,start+c.index+c[0].length]);
  }else{
   for(const c of body.matchAll(/\/\*\s*(?:CORE_JS|APP_JS|SANDBOX_JS)\s*\*\//g))ranges.push([start+c.index,start+c.index+c[0].length]);
  }
 }
 return {ranges,warnings};
}
function scanConfig(s,path){
 // Ограниченный анализ двух shell-файлов и трёх workflow на BASE:
 // shell full-line comments, YAML full-line comments; heredoc/run body
 // с отдельным указанием языка. Inline hash candidates вынесены для ручного review.
 const ranges=[],warnings=[];let at=0,here=null;
 for(const l of s.split('\n')){
  if(here&&l===here){here=null;at+=l.length+1;continue;}
  const h=l.match(/^\s*#/);
  if(h){const start=at+h[0].length-1;ranges.push([start,at+l.length]);}
  else if(l.includes('#'))warnings.push({type:'inline-hash-review',start:at,text:l});
  if(path.endsWith('.sh')){const m=l.match(/<<-?\s*['"]?([A-Z][A-Z0-9_]*)['"]?/);if(m)here=m[1];}
  at+=l.length+1;
 }
 return {ranges,warnings};
}
function analyze(path,s,acorn,gitBlob,sha){
 if(gitBlob(s)!==sha)throw Error('blob SHA mismatch '+path);
 let parsed,method;
 if(/\.(js|cjs|mjs)$/.test(path)){
  const c=[];acorn.parse(s,{ecmaVersion:'latest',sourceType:path.endsWith('.cjs')?'script':'module',allowReturnOutsideFunction:path.endsWith('.cjs'),allowHashBang:true,onComment:c});
  parsed={ranges:c.map(x=>[x.start,x.end]),warnings:[]};method='acorn-8.14.1-onComment';
 }else if(path.endsWith('.py')){parsed=scanPython(s);method='restricted-python-lexical-scan; CPython-tokenize-crosscheck-pending';}
 else if(path.endsWith('.html')){parsed=scanMarkup(s);method='BASE-template-html-css-and-placeholder-scan';}
 else{parsed=scanConfig(s,path);method='BASE-shell-yaml-full-line-scan; inline-hash-review';}
 const scope=path.startsWith('src/')?(path.endsWith('core-node.cjs')?'node-adapter':'container-source'):path==='examples/cash/cash-entry.js'?'cash-entry':path==='build.py'||path.startsWith('examples/cash/')?'builder-tools':'test-ci-infrastructure';
 const rows=parsed.ranges.sort((a,b)=>a[0]-b[0]).map(([start,end])=>{
  const raw=s.slice(start,end),line=s.slice(0,start).split('\n').length,col=start-(s.lastIndexOf('\n',start-1)+1);
  return {startUtf16:start,endUtf16:end,startByte:bytes(s.slice(0,start)),endByte:bytes(s.slice(0,end)),line,columnUtf16:col,category:cls(raw,path),bytes:bytes(raw),text:raw};
 });
 const totals=Object.fromEntries(cats.map(k=>[k,{count:0,bytes:0}]));for(const x of rows){totals[x.category].count++;totals[x.category].bytes+=x.bytes;}
 const literalMarkers=[...s.matchAll(/(?:\/\*\s*(?:CORE_JS|APP_JS|JSON_EDITOR|SANDBOX_JS|SANDBOX_DOCUMENT)\s*\*\/|<!--\s*ARCHITECTURE_TEXT\s*-->)/g)].filter(m=>!rows.some(x=>x.startUtf16<=m.index&&m.index<x.endUtf16)).map(m=>({startUtf16:m.index,bytes:bytes(m[0]),text:m[0]}));
 return {path,sha,scope,method,sourceBytes:bytes(s),totals,rows,literalMarkers,warnings:parsed.warnings};
}
module.exports={BASE,cats,bytes,analyze,scanPython};
if(typeof require==='function'&&require.main===module){
 const cp=require('node:child_process'),fs=require('node:fs');
 const {gitBlob,PARSER_BLOB}=require('./analyze-js.cjs');
 const parser=process.binding('natives')['internal/deps/acorn/acorn/dist/acorn'];
 if(gitBlob(parser)!==PARSER_BLOB)throw Error('Use Node 22.16.0 exact vendored Acorn');
 const e={},m={exports:e};new Function('exports','module',parser)(e,m);
 const list=cp.execFileSync('git',['ls-tree','-rz',BASE],{encoding:'utf8'}).split('\0').filter(Boolean).map(x=>{const [head,path]=x.split('\t');return {path,sha:head.split(' ')[2]};});
 const rows=list.filter(f=>/\.(js|cjs|mjs|py|html|sh|yml)$/.test(f.path)&&!f.path.startsWith('dist/')).map(f=>analyze(f.path,cp.execFileSync('git',['show',BASE+':'+f.path],{encoding:'utf8'}),m.exports,gitBlob,f.sha));
 process.stdout.write(JSON.stringify({base:BASE,files:rows},null,2)+'\n');
}
