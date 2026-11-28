'use strict';
// Только эксперимент N0. Не импортируется production. Один bounded токен, без BigInt.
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
// Модель существующего preflightText: строки пропускаются с escape, число проверяется ДО JSON.parse.
// Синтаксис всего JSON проверяет native parser; #46 counts/limits остаются в production preflight.
function parse(text){
 for(let i=0;i<text.length;i++){
  const c=text[i];
  if(c==='"'){while(++i<text.length&&text[i]!=='"'){if(text[i]==='\\')i++;}continue;}
  if(c==='-'||(c>='0'&&c<='9')){
   const start=i;while(i+1<text.length&&!/[\s,\]}:]/.test(text[i+1]))i++;
   const code=classify(text.slice(start,i+1));if(code!=='OK')throw Object.assign(Error(code),{code:code==='SYNTAX'?'INVALID_JSON':'INVALID_NUMBER',reason:code});
  }
 }
 return JSON.parse(text);
}
module.exports={classify,validNumber,parse};
