"use strict";
// 只逆向18.66的20个精确源码区间；原门继续使用原哈希和全部负例。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=fs.readFileSync(path.join(__dirname,"../fixtures/v8-required-object-projection-source.json")),baseline=JSON.parse(bytes);
assert.equal(sha(bytes),"a19bb40e3f68acd6e7409ed52c87ce5b0a889ec63a0ea61cd2caca008c25fca5","冻结的已审查逆向数据不可漂移");
function restore(source,name){
 source=require("./v8-object-token-index-source.cjs").restore(source,name);
 if(name==="v8_typed_object_arena.cpp")source=require("./v8-identity-delete-source.cjs").restoreArena(source);
 if(!source.includes("admit_record_pointer_pair("))return source;
 const row=baseline.rows.find(x=>x.name===name);assert.ok(row,name);
 const preserveEndings=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const chunk of [...row.chunks].reverse()){
  assert.equal(s.split(chunk.after).length,2,"18.66精确逆向，不能吞掉其它变异："+name);
  s=s.replace(chunk.after,chunk.before);
 }
 if(preserveEndings){const lines=s.split("\n"),lfOnly=new Set(row.lfOnlyLines);assert.equal(lines.length,row.lineCount,"原始换行图不接受行数变化");s=lines.map((line,i)=>i<lines.length-1&&!lfOnly.has(i)?line+"\r":line).join("\n");}
 return s;
}
module.exports={restore,sha,baseline,restoreArena:s=>restore(s,"v8_typed_object_arena.cpp"),restoreHeader:s=>restore(s,"v8_typed_object_arena.h"),restoreBindings:s=>restore(s,"v8_typed_bindings.cpp")};
