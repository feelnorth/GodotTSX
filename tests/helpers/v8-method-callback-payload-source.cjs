"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 本包独立完整源码门；给继承门仅精确逆向9处已审查差分，绝不放宽旧oracle。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-method-callback-payload-source.json"));
assert.equal(sha(bytes),"907dd6848cec3c75a4552d86d58d988c94a1af9cf41b4faea5336f09ff0d0545","冻结的ab51差分和换行图不能漂移");
const baseline=JSON.parse(bytes),root=path.resolve(__dirname,"../.."),{take}=require("./v8-indexed-callback-source.cjs");
function endings(s,row){const lines=s.split("\n"),lf=new Set(row.lfOnlyLines);assert.equal(lines.length,row.lineCount,"完整源码原换行图："+row.name);return lines.map((l,i)=>i<lines.length-1&&!lf.has(i)?l+"\r":l).join("\n");}
function restore(source,name,raw=false){
 source=require("./v8-native-call-transport-source.cjs").restore(source,name,raw);
 const row=baseline.rows.find(r=>r.name===name);if(!row||row.chunks.length===0)return source;
 const marker=row.key==="h"?"bool method_callback_active = false;":"make_v8_registered_binding_callback_data(";
 if(!source.includes(marker))return source;
 const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const c of [...row.chunks].reverse()){assert.equal(s.split(c.after).length,2,"精确逆向不能吞掉其它变异："+name);s=s.replace(c.after,c.before);}
 return raw||hadCr?endings(s,row):s;
}
const load=()=>Object.fromEntries(baseline.rows.map(r=>[r.name,require("./v8-native-call-transport-source.cjs").restore(fs.readFileSync(path.join(root,r.path),"utf8"),r.name,true)]));
const loadNormalized=()=>Object.fromEntries(Object.entries(load()).map(([n,s])=>[baseline.rows.find(r=>r.name===n).key,s.replace(/\r/g,"")]));
const loadLegacy=()=>Object.fromEntries(Object.entries(load()).map(([n,s])=>[n,restore(s,n,true)]));
module.exports={sha,take,baseline,restore,load,loadNormalized,loadLegacy};
