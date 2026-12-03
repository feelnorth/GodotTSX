"use strict";
// 18.73：新生产路径独立验证；旧门仅精确恢复bb57，不更换旧oracle。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=fs.readFileSync(path.join(__dirname,"../fixtures/v8-zero-argument-completion-source.json"));
assert.equal(sha(bytes),"7149982fcd9a1ac62d7a7f43958d0cb8a76ea6405864b4bf783d794437a618d5","bb57完整正文和换行图不能漂移");
const baseline=JSON.parse(bytes),{take}=require("./v8-indexed-callback-source.cjs"),root=path.resolve(__dirname,"../..");
function restore(source,name,raw=false){
 source=require("./v8-constructor-callback-publication-source.cjs").restore(source,name,raw);
 if(name!=="v8_typed_bindings.cpp"||!source.includes("using InvocationRetention = std::conditional_t<FrameMayBeSupplied,"))return source;
 const hadCr=source.includes("\r"),s=source.replace(/\r/g,"");assert.equal(take(s,baseline.marker),baseline.after,"精确逆向不得吞掉额外Runtime差分");
 const restored=s.replace(baseline.after,baseline.before);if(!raw&&!hadCr)return restored;
 const lines=restored.split("\n"),bits=Buffer.from(baseline.crLfBits,"base64");assert.equal(lines.length,baseline.lineCount,"bb57完整换行图");
 return lines.map((l,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?l+"\r":l).join("\n");
}
const load=()=>require("./v8-constructor-callback-publication-source.cjs").restore(fs.readFileSync(path.join(root,baseline.sourcePath),"utf8"),"v8_typed_bindings.cpp",true);
module.exports={baseline,restore,load,sha,take};
