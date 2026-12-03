"use strict";
// 只逆向本包五个完整map函数，不吞掉其它产品或测试变异。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=fs.readFileSync(path.join(__dirname,"../fixtures/v8-identity-delete-source.json"));
assert.equal(sha(bytes),"af0a8a9f181dc4591744f79e9be62f3d7b79690e28bf01d1131ac276b7d8642d","已审查的五函数差分不能漂移");
const baseline=JSON.parse(bytes);
function restoreArena(source){
 source=require("./v8-object-token-index-source.cjs").restore(source,"v8_typed_object_arena.cpp");
 if(!source.includes("Backward-shift erase leaves no dead occupancy"))return source;
 const cr=source.includes("\r");let s=source.replace(/\r/g,"");
 for(const c of [...baseline.chunks].reverse()){assert.equal(s.split(c.after).length,2,"精确逆向不能吞掉其它差分："+c.name);s=s.replace(c.after,c.before);}
 if(cr){const lines=s.split("\n"),lf=new Set(baseline.lfOnlyLines);assert.equal(lines.length,baseline.lineCount);s=lines.map((line,i)=>i<lines.length-1&&!lf.has(i)?line+"\r":line).join("\n");}
 return s;
}
module.exports={sha,baseline,restoreArena};
