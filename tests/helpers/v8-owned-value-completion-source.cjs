"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 新合同直接读实际生产；继承门只精确恢复341c，旧合同不改绿。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),{take}=require("./v8-indexed-callback-source.cjs");
const root=path.resolve(__dirname,"../.."),sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-owned-value-completion-source.json"));
assert.equal(sha(bytes),"47fa4ff7ed6bc747e46582e3419efd3c396822dabe988f1bcf480eadcfe9198a");const baseline=JSON.parse(bytes);
function restore(source,name,raw=false){source=require("./v8-independent-call-retention-source.cjs").restore(source,name,raw);const row=baseline.rows.find(r=>r.name===name);if(!row)return source;const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 if(name==="v8_typed_bindings.cpp"&&!s.includes("constexpr bool v8_owned_native_value_completion("))return source;
 if(name==="v8_typed_object_arena.h"&&!s.includes(row.chunks[0].after))return source;
 assert.equal(sha(s),row.afterNormalizedSha256,"精确逆向不得吞掉其它生产变化："+name);
 for(const c of [...row.chunks].reverse()){assert.equal(s.split(c.after).length,2);s=s.replace(c.after,c.before);}assert.equal(sha(s),row.beforeNormalizedSha256);
 if(!raw&&!hadCr)return s;const lines=s.split("\n"),bits=Buffer.from(row.crLfBits,"base64");assert.equal(lines.length,row.lineCount);
 return lines.map((l,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?l+"\r":l).join("\n");
}
function historicalBytes(file){const data=require("./v8-callback-scope-completion-source.cjs").historicalBytes(file),name=path.basename(file);return baseline.rows.some(r=>r.name===name)?Buffer.from(restore(data.toString("utf8"),name,true)):data;}
module.exports={baseline,restore,historicalBytes,sha,take,root,load:()=>require("./v8-independent-call-retention-source.cjs").restore(fs.readFileSync(path.join(root,baseline.rows[0].path),"utf8"),"v8_typed_bindings.cpp",true)};
