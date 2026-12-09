"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 18.72：新算法直接读生产；继承门仅精确还原d4df八段，保留旧oracle。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),root=path.resolve(__dirname,"../.."),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-native-call-transport-source.json"));
assert.equal(sha(bytes),"7df7203d97ae227c366c6d00d218d895427683d01d9aec95d40f5ff17a7771c3","d4df八段与完整换行图冻结");
const baseline=JSON.parse(bytes),{take}=require("./v8-indexed-callback-source.cjs");
function endings(s,row){const lines=s.split("\n"),lf=new Set(row.lfOnlyLines);assert.equal(lines.length,row.lineCount,"d4df完整换行图："+row.name);return lines.map((l,i)=>i<lines.length-1&&!lf.has(i)?l+"\r":l).join("\n");}
function restore(source,name,raw=false){
 source=require("./v8-zero-argument-completion-source.cjs").restore(source,name,raw);
 const row=baseline.rows.find(r=>r.name===name);if(!row)return source;
 const marker=row.key==="b"?"GodotTSXNativeArgumentObjects validated;":row.key==="h"?"struct GodotTSXNativeArgumentObjects {":row.key==="c"?"typename ValidatedObjects":"plan, GodotTSXTypedBindingRegistry *registry,";
 if(!source.includes(marker))return source;
 const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const c of [...row.chunks].reverse()){assert.equal(s.split(c.after).length,2,"精确逆向不能吞掉其它差分："+name);s=s.replace(c.after,c.before);}
 return raw||hadCr?endings(s,row):s;
}
const load=()=>Object.fromEntries(baseline.rows.map(r=>[r.name,require("./v8-zero-argument-completion-source.cjs").restore(fs.readFileSync(path.join(root,r.path),"utf8"),r.name,true)]));
const loadNormalized=()=>Object.fromEntries(Object.entries(load()).map(([name,s])=>[baseline.rows.find(r=>r.name===name).key,s.replace(/\r/g,"")]));
const loadLegacyNormalized=()=>Object.fromEntries(Object.entries(load()).map(([name,s])=>[baseline.rows.find(r=>r.name===name).key,restore(s,name).replace(/\r/g,"")]));
module.exports={sha,take,baseline,restore,load,loadNormalized,loadLegacyNormalized};
