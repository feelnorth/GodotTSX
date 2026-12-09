"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 独立门读取实际新源；历史门只能精确逆出已正式测试的95ed。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),sha=s=>crypto.createHash("sha256").update(s).digest("hex"),root=path.resolve(__dirname,"../..");
const fixture = readSealedJsonText(path.join(__dirname, "../fixtures/v8-static-required-object-source.json"));
assert.equal(sha(fixture),"3155350b5b28c125d08ed29bb6dc00ad70fcaff98c45bf14880b3d2fa6cbedf5");
const baseline=JSON.parse(fixture);
function restore(source,name,raw=false){
 source=require("./v8-callback-scope-completion-source.cjs").restore(source,name,raw);
 if(name!=="v8_typed_bindings.cpp"||!source.includes("// Static required-Object entry (definition)."))return source;
 const cr=source.includes("\r");let s=source.replace(/\r/g,"");assert.equal(sha(s),baseline.afterNormalizedSha256,"不接受计划外生产差分");
 for(const c of [...baseline.chunks].reverse()){assert.equal(s.split(c.after).length,2,"精确逆向不能吞掉变异");s=s.replace(c.after,c.before);}assert.equal(sha(s),baseline.beforeNormalizedSha256);
 if(!raw&&!cr)return s;const lines=s.split("\n"),bits=Buffer.from(baseline.crLfBits,"base64");assert.equal(lines.length,baseline.lineCount);return lines.map((l,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?l+"\r":l).join("\n");
}
module.exports={root,sha,baseline,restore,load:()=>require("./v8-callback-scope-completion-source.cjs").restore(fs.readFileSync(path.join(root,baseline.sourcePath),"utf8"),"v8_typed_bindings.cpp",true)};
