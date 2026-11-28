'use strict';
// N1 isolated lexical witness. Not production preflight; final grammar is native JSON.parse.
const {classify,validNumber}=require('./numeric47-prototype.cjs');
const fail=(code,reason)=>{throw Object.assign(Error(reason||code),{code,...(reason?{reason}:{})});};
const white=c=>c===' '||c==='\t'||c==='\r'||c==='\n';
function scalar(s){
 for(let i=0;i<s.length;i++){
  const c=s.charCodeAt(i);
  if(c>=0xd800&&c<=0xdbff){const d=s.charCodeAt(++i);if(!(d>=0xdc00&&d<=0xdfff))return false;}
  else if(c>=0xdc00&&c<=0xdfff)return false;
 }
 return true;
}
function parse(text,{maxBytes=12*1024*1024,maxNodes=200000,maxDepth=32,maxKeys=maxNodes}={}){
 if(typeof text!=='string'||text.length>maxBytes)fail('RESOURCE_LIMIT');
 if(!scalar(text))fail('INVALID_JSON');
 // External witness uses Buffer byteLength, not a second full encoded buffer.
 if(Buffer.byteLength(text)>maxBytes)fail('RESOURCE_LIMIT');
 let nodes=0,keys=0;const stack=[];
 function value(){if(++nodes>maxNodes||stack.length>maxDepth)fail('RESOURCE_LIMIT');}
 for(let i=0;i<text.length;i++){
  const c=text[i];if(white(c)||c===','||c===':')continue;
  if(c==='"'){
   const start=i;
   while(++i<text.length&&text[i]!=='"'){if(text[i]==='\\')i++;}
   if(i>=text.length)fail('INVALID_JSON');
   let j=i+1;while(white(text[j]))j++;
   const scope=stack.at(-1),key=text[j]===':';
   if(key){if(!scope||scope.kind!=='{')fail('INVALID_JSON');if(++keys>maxKeys)fail('RESOURCE_LIMIT');}
   else value();
   let s;try{s=JSON.parse(text.slice(start,i+1));}catch{fail('INVALID_JSON');}
   if(!scalar(s))fail('INVALID_JSON');
   if(key){if(scope.keys.has(s))fail('INVALID_JSON','DUPLICATE_KEY');scope.keys.add(s);}
  }else if(c==='{'||c==='['){value();stack.push({kind:c,keys:c==='{'?new Set():null});}
  else if(c==='}'||c===']'){if(stack.pop()?.kind!==(c==='}'?'{':'['))fail('INVALID_JSON');}
  else{
   value();const start=i;while(i+1<text.length&&!white(text[i+1])&&!/[, \]}:]/.test(text[i+1]))i++;
   if(c==='-'||(c>='0'&&c<='9')){const code=classify(text.slice(start,i+1));if(code!=='OK')fail(code==='SYNTAX'?'INVALID_JSON':'INVALID_NUMBER');}
  }
 }
 if(stack.length)fail('INVALID_JSON');
 try{return JSON.parse(text);}catch{fail('INVALID_JSON');}
}
function parseBytes(bytes,limits){
 if(bytes.length>(limits?.maxBytes??12*1024*1024))fail('RESOURCE_LIMIT');
 let t;try{t=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);}catch{fail('INVALID_JSON');}
 return parse(t,limits);
}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const plain=x=>x!==null&&typeof x==='object'&&!Array.isArray(x)&&(Object.getPrototypeOf(x)===Object.prototype||Object.getPrototypeOf(x)===null);
const name=s=>typeof s==='string'&&scalar(s)&&s.trim().length>0;
const alias=s=>name(s)&&!s.includes('/');
function root(x){
 if(!plain(x)||!own(x,'name')||!name(x.name)||!own(x,'entry')||!own(x,'$refs')||!plain(x.$refs))fail('INVALID_ROOT');
 for(const [k,v] of Object.entries(x.$refs))if(!alias(k)||typeof v!=='string'||!/^[A-Za-z0-9_-]{64}$/.test(v))fail('INVALID_ROOT');
 return x;
}
function ref(s){
 if(typeof s!=='string')fail('INVALID_REF');let a=null,p=s;
 if(!s.startsWith('/')){const i=s.indexOf('/');if(i<=0||!alias(s.slice(0,i)))fail('INVALID_REF');a=s.slice(0,i);p=s.slice(i);if(p==='/')p='';}
 if(/~(?![01])/.test(p))fail('INVALID_POINTER');
 return {alias:a,pointer:p};
}
module.exports={parse,parseBytes,root,ref,scalar,validNumber};
