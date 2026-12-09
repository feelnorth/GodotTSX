"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 18.69完整逆向仅供旧门保留6974／更早的全部断言；新协议独立编译。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-object-token-boundary-source.json"));
assert.equal(sha(bytes),"69d1f8a29ffa04447d805b63dfcac8614fbcadd937d30e24c0ce2a44f141e458","18.69完整差分与原oracle冻结");
const baseline=JSON.parse(bytes),root=path.resolve(__dirname,"../..");
function take(s,marker){let at=s.indexOf(marker),open;for(;at>=0;at=s.indexOf(marker,at+marker.length)){open=s.indexOf("{",at);const semi=s.indexOf(";",at);if(open>=0&&(semi<0||semi>open))break;}assert.ok(at>=0,marker);const start=s.lastIndexOf("\n",at)+1;let depth=1,end=open+1;for(;depth&&end<s.length;end++){if(s[end]==="{")depth++;if(s[end]==="}")depth--;}assert.equal(depth,0,marker);return s.slice(start,end);}
function restore(source,name){
 source=require("./v8-method-callback-payload-source.cjs").restore(source,name);
 const r=baseline.rows.find(r=>r.name===name);if(!r)return source;
 const marker=r.key==="h"?"struct V8TypedReceiverTokenSnapshot final {":r.key==="a"?"address_proof->receiver_page = first_range->page":"capture_record_locator(locator, serial, out)";
 if(!source.includes(marker))return source;
 const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 // encoder与pair使用相同的局部range初始化；先完整还原encoder，
 // 再逆向pair小块，保证每次仍唯一匹配而不是任取第一个。
 const ordered=r.key==="a"?[r.chunks[0],...r.chunks.slice(1).reverse()]:[...r.chunks].reverse();
 for(const c of ordered){assert.equal(s.split(c.after).length,2,"18.69精确逆向不能吞掉其它差分："+name);s=s.replace(c.after,c.before);}
 const lines=s.split("\n"),lf=new Set(r.lfOnlyLines);assert.equal(lines.length,r.lineCount,"保持原源码换行图");
 return hadCr?lines.map((l,i)=>i<lines.length-1&&!lf.has(i)?l+"\r":l).join("\n"):s;
}
const load=()=>require("./v8-method-callback-payload-source.cjs").loadLegacy();
const loadNormalized=()=>Object.fromEntries(Object.entries(load()).map(([n,s])=>[baseline.rows.find(r=>r.name===n).key,s.replace(/\r/g,"")]));
module.exports={sha,take,baseline,restore,load,loadNormalized};
