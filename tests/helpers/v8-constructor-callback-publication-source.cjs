"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 18.74独立新算法门；继承门仅恢复锁定的四块，不改旧oracle。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),root=path.resolve(__dirname,"../.."),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-constructor-callback-publication-source.json"));
assert.equal(sha(bytes),"8c08e8425ec4ffb73601040770eec69cc2bb8a2015cf50b130b4bed5226e3fc6","9a74精确四块和完整原换行图不能漂移");
const baseline=JSON.parse(bytes),{take}=require("./v8-indexed-callback-source.cjs");
function restore(source,name,raw=false){
 source=require("./v8-owned-value-completion-source.cjs").restore(source,name,raw);
 if(name!=="v8_typed_bindings.cpp"||!source.includes("make_v8_generated_constructor_callback_data("))return source;
 const hadCr=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const c of [...baseline.chunks].reverse()){assert.equal(s.split(c.after).length,2,"精确逆向不得吞掉其它Runtime差分");s=s.replace(c.after,c.before);}
 if(!raw&&!hadCr)return s;
 const lines=s.split("\n"),bits=Buffer.from(baseline.crLfBits,"base64");assert.equal(lines.length,baseline.lineCount,"9a74完整原换行图");
 return lines.map((l,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?l+"\r":l).join("\n");
}
const load=()=>require("./v8-owned-value-completion-source.cjs").restore(fs.readFileSync(path.join(root,baseline.sourcePath),"utf8"),"v8_typed_bindings.cpp",true);
module.exports={baseline,restore,load,sha,take};
