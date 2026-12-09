"use strict";
const readSealedJsonText = require("./sealed-json-text.cjs");
// 新门读实际生产；继承门仅精确逆回0610，完整文件哈希防止吞掉其它修改。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),crypto=require("node:crypto"),root=path.resolve(__dirname,"../.."),sha=s=>crypto.createHash("sha256").update(s).digest("hex"),bytes=readSealedJsonText(path.join(__dirname,"../fixtures/v8-callback-scope-completion-source.json"));
assert.equal(sha(bytes),"dff41291cc5793ac211bce7169622c63b8b5757a435b916edd105773892fb5eb");
const baseline=JSON.parse(bytes);
function restore(source,name,raw=false){
 source=require("./v8-closed-value-inputs-source.cjs").restore(source,name,raw);
 const row=baseline.rows.find(r=>r.name===name);if(!row)return source;
 const marker=name==="v8_typed_bindings.cpp"?"receiver_token.generation, &address_proof, &args)":"*callback_scope";
 if(!source.includes(marker))return source;
 const cr=source.includes("\r");let text=source.replace(/\r/g,"");assert.equal(sha(text),row.afterNormalizedSha256,"不得吞掉其它生产差分："+name);
 for(const c of [...row.chunks].reverse()){assert.equal(text.split(c.after).length,2,"只能精确逆向："+name);text=text.replace(c.after,c.before);}assert.equal(sha(text),row.beforeNormalizedSha256);
 if(!raw&&!cr)return text;const lines=text.split("\n"),bits=Buffer.from(row.crLfBits,"base64");assert.equal(lines.length,row.lineCount);return lines.map((l,i)=>i<lines.length-1&&(bits[i>>3]&(1<<(i&7)))?l+"\r":l).join("\n");
}
function historicalBytes(file){const p=path.isAbsolute(file)?file:path.join(root,file),bytes=require("./v8-engine-return-materialization-source.cjs").historicalBytes(p);return baseline.rows.some(r=>r.path===path.relative(root,p).replaceAll("\\","/"))?Buffer.from(restore(bytes.toString("utf8"),path.basename(p),true)):bytes;}
module.exports={root,baseline,sha,restore,historicalBytes,load:()=>Object.fromEntries(baseline.rows.map(r=>[r.name,require("./v8-closed-value-inputs-source.cjs").restore(fs.readFileSync(path.join(root,r.path),"utf8"),r.name,true)]))};
