"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 18.68严格逆向只供继承门保留原oracle；新路径由独立回归编译验证。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex");
const fixture = readSealedJsonText(path.join(__dirname, "../fixtures/v8-object-token-index-source.json"));
assert.equal(sha(fixture),"21fbd1a58380d0ab39af3a12a26424c42ef1c272fc14eeca8fb26b7974fbdd2d","冻结的页定位协议／接线差分不能漂移");
const baseline=JSON.parse(fixture),root=path.resolve(__dirname,"../..");
function take(s,marker){let at=s.indexOf(marker),open;for(;at>=0;at=s.indexOf(marker,at+marker.length)){open=s.indexOf("{",at);const semi=s.indexOf(";",at);if(open>=0&&(semi<0||semi>open))break;}assert.ok(at>=0,marker);const start=s.lastIndexOf("\n",at)+1;let depth=1,end=open+1;for(;depth&&end<s.length;end++){if(s[end]==="{")depth++;if(s[end]==="}")depth--;}assert.equal(depth,0,marker);return s.slice(start,end);}
function restore(source,name){
 source=require("./v8-object-token-boundary-source.cjs").restore(source,name);
 const marker=name.endsWith("arena.h")?"struct RecordPageStorage {":name.endsWith("arena.cpp")?"bool V8TypedObjectArena::encode_record_locator(":"capture_record_locator(locator, out)";
 if(!source.includes(marker))return source;
 const row=baseline.rows.find(r=>r.name===name);assert.ok(row,name);const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const c of [...row.chunks].reverse()){assert.equal(s.split(c.after).length,2,"18.68精确逆向不能吞掉其它差分："+name);s=s.replace(c.after,c.before);}
 const lines=s.split("\n"),lf=new Set(row.lfOnlyLines);assert.equal(lines.length,row.lineCount,"保持原完整源码换行图");
 return hadCr?lines.map((line,i)=>i<lines.length-1&&!lf.has(i)?line+"\r":line).join("\n"):s;
}
const load=()=>Object.fromEntries(baseline.rows.map(r=>[r.name,require("./v8-object-token-boundary-source.cjs").restore(fs.readFileSync(path.join(root,r.path),"utf8"),r.name)]));
const loadNormalized=()=>Object.fromEntries(baseline.rows.map(r=>[{"v8_typed_object_arena.h":"h","v8_typed_object_arena.cpp":"a","v8_typed_bindings.cpp":"b"}[r.name],require("./v8-object-token-boundary-source.cjs").restore(fs.readFileSync(path.join(root,r.path),"utf8"),r.name).replace(/\r/g,"")]));
module.exports={sha,take,baseline,restore,load,loadNormalized};
