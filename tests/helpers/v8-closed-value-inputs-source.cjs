"use strict";
// 唯一的新→7449读取边界；不能用投影结果冒充新算法证明。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),sha=value=>crypto.createHash("sha256").update(value).digest("hex");
const fixturePath=path.join(__dirname,"../fixtures/v8-closed-value-inputs-source.json"),bytes=fs.readFileSync(fixturePath);
assert.equal(sha(bytes),"2cee05ab703c824933561078d3bfeab46857e47f98278f6cc1ed8a29f0af66dd","完整候选逆投影与证据清单冻结");
const baseline=JSON.parse(bytes),{take}=require("./v8-indexed-callback-source.cjs");
function originalEndings(text){const lines=text.split("\n"),bits=Buffer.from(baseline.crLfBits,"base64");assert.equal(lines.length,baseline.lineCount);return lines.map((line,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?line+"\r":line).join("\n");}
function restore(source,name="v8_typed_bindings.cpp",raw=false){
 source=require("./v8-engine-return-materialization-source.cjs").restore(source,name,raw);
 if(name!==baseline.name)return source;
 const text=source.replace(/\r/g,""),hash=sha(text);
 // Older inherited views pass through. Any candidate-shaped view must match
 // the complete file before a single chunk can be reversed.
 if(hash!==baseline.afterNormalizedSha256&&!source.includes("ClosedValueInputs")&&!source.includes("v8_closed_value_input_signature")&&!source.includes("V8NativeSharedArgumentsFrame")&&!source.includes("V8NativeObjectSidecars"))return source;
 assert.equal(hash,baseline.afterNormalizedSha256,"不能吞掉固定值输入候选以外的生产修改");
 let old=text;assert.equal(baseline.chunks.length,9);
 for(const {before,after}of [...baseline.chunks].reverse()){assert.equal(old.split(after).length,2,"只能精确逆向九段");old=old.replace(after,before);}
 assert.equal(sha(old),baseline.beforeNormalizedSha256,"完整7449 normalized源");
 if(!raw&&!source.includes("\r"))return old;
 const restored=originalEndings(old);assert.equal(sha(restored),baseline.beforeSha256,"完整7449原CRLF字节");return restored;
}
function historicalBytes(file){const absolute=path.isAbsolute(file)?file:path.join(root,file),data=fs.readFileSync(absolute);return path.relative(root,absolute).replaceAll("\\","/")===baseline.path?Buffer.from(restore(data.toString("utf8"),baseline.name,true)):data;}
module.exports={root,sha,take,baseline,fixturePath,restore,historicalBytes,load:()=>require("./v8-engine-return-materialization-source.cjs").restore(fs.readFileSync(path.join(root,baseline.path),"utf8"),baseline.name,true)};
