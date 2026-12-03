"use strict";
// 仅为冻结旧source fixture恢复精确63b2输入。新门直接读取实际生产源。
const fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,"../.."),fixturePath=path.join(__dirname,"../fixtures/v8-object-return-boundary-source.json");
const sha=x=>crypto.createHash("sha256").update(x).digest("hex"),baseline=JSON.parse(fs.readFileSync(fixturePath,"utf8"));
function restore(source,name,raw=false){
 if(name!=="v8_typed_bindings.cpp")return source;
 const normalized=source.replace(/\r/g,"");
 if(sha(normalized)===baseline.beforeNormalizedSha256)return source;
 if(!normalized.includes("materialize_v8_engine_object_identity_miss"))return source;
 assert.equal(sha(normalized),baseline.afterNormalizedSha256,"不掩盖本包以外的生产修改");
 const before=fs.readFileSync(path.join(root,baseline.beforePath),"utf8");
 assert.equal(sha(before),baseline.beforeSha256);
 return raw||source.includes("\r")?before:before.replace(/\r/g,"");
}
function historicalBytes(file){const p=path.resolve(file),bytes=fs.readFileSync(p);return path.relative(root,p).replaceAll("\\","/")===baseline.sourcePath?Buffer.from(restore(bytes.toString("utf8"),"v8_typed_bindings.cpp",true)):bytes;}
module.exports={root,fixturePath,sha,baseline,restore,historicalBytes};
