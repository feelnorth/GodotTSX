"use strict";
// 18.61独立核对后精确逆向；继承门保留原哈希、完整算法和负控制。
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path"),crypto=require("node:crypto");
const {take}=require("./engine-typed-host-vararg-source.cjs");
const sha=s=>crypto.createHash("sha256").update(s).digest("hex"),norm=s=>s.replace(/\r/g,"");
const bytes=fs.readFileSync(path.join(__dirname,"../fixtures/v8-journal-strategy-baseline.json"));
assert.equal(sha(bytes),"1740d5098df50b70734ed4988859b723e0817b159e2d7c22ea791fa312bb104a");
const baseline=JSON.parse(bytes);
const hashes={
 direct_v8_typed_method_to_native:"83c2888b9bbf5d519f0508ec22b0026b8e4b25d0ab057c59dc35d13852bb1ef9",
 v8_typed_method_call:"4d46f97dc7721437d4a34df23a2acfa9f4a6adb41da26b46ca3852c4d387f796",
 dispatch_v8_native_method_plan:"6ed7f2a912df57b22a3de7aa9d81179b93e4fd956ef09bee13bdfcea4671bbf8",
 v8_signature_native_method_call_impl:"59a3e423650e799aff749de0d71c7feba9acfe6f321b412bf57c1f565685e4f8",
 try_v8_direct_required_object_method:"3ba7a98fd2d0216e62d2f3b3a224decb0f741ae33967c41f907c6552ebc4af64",
};
function strategy(source){const a=source.indexOf("// Journal strategy separation (BEGIN)."),b=source.indexOf("// Journal strategy separation (END).",a);assert.ok(a>=0&&b>a);return source.slice(a,b+"// Journal strategy separation (END).".length);}
function restore(source){
 source=require("./v8-method-post-call-capture-source.cjs").restore(source);
 if(!source.includes("// Journal strategy separation (BEGIN)."))return source;
 const block=strategy(source);assert.equal(sha(norm(block)),"2d31108119e8aca9baf256c1628019380a6bdf51b795eb0c149d59a3b8f7627d","完整共享策略而非弱正则");
 for(const [name,hash]of Object.entries(hashes)){
  const current=take(source,name);assert.equal(sha(norm(current)),hash,"完整事务正文："+name);assert.equal(source.split(current).length,2);
  source=source.replace(current,source.includes("\r")?baseline.bodies[name]:norm(baseline.bodies[name]));
 }
 const following=source.slice(source.indexOf(block)+block.length).match(/^(?:\r?\n){2}/u)?.[0];assert.ok(following);
 return source.replace(block+following,"");
}
module.exports={take,sha,norm,baseline,hashes,strategy,restore};
