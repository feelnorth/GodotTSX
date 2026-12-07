"use strict";
// 完整entry与required正文的精确变换、57方法/7形状接线及原安全算法保持。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict"),s=require("./helpers/v8-static-required-object-source.cjs");
function verify(source=s.load()){
 assert.equal(s.sha(source.replace(/\r/g,"")),s.baseline.afterNormalizedSha256);
 const old=s.restore(source,"v8_typed_bindings.cpp",true);assert.equal(s.sha(old),"59445421b615c5d040222f2ce5ad32c02772eebfdbbcf776623b6e30929e1ede");
 const matches=[...fs.readFileSync(path.join(s.root,"native/godottsx_runtime/generated/godot_v8_native_method_entries.inc"),"utf8").matchAll(/&v8_required_object_native_method_call<([^>]+)>/gu)];assert.equal(matches.length,57);assert.equal(new Set(matches.map(m=>m[1])).size,7);
 assert.ok(source.includes("try_v8_direct_required_object_method<true, StaticRawEncoder>"));assert.ok(source.includes("native_dispatched = StaticRawEncoder(*method_data.native_plan,"));
 // 最新完成门继续针对原95ed的完整安全/多Object算法；新适配不能改它。
 require("./v8-unary-object-completion-regression.cjs").verify(old);return old;
}
function negatives(){const source=s.load(),items=[["direct_result = args.Length() == 1","direct_result = true"],["native_dispatched = StaticRawEncoder(*method_data.native_plan,","native_dispatched = raw_encoder(*method_data.native_plan,"],["dispatch_v8_direct_typed_method_entry_impl<>(args, raw_encoder)","dispatch_v8_direct_typed_method_entry_impl<>(args, nullptr)"],["try_v8_direct_required_object_method<true, StaticRawEncoder>","try_v8_direct_required_object_method<false, StaticRawEncoder>"]];for(const[a,b]of items){const x=source.replace(a,b);assert.notEqual(x,source);assert.throws(()=>verify(x),{name:"AssertionError"});}return items.length;}
module.exports={verify,negatives};
if(require.main===module){const before=verify(),source=s.load(),n=negatives();console.log(JSON.stringify({passed:true,sourceNegativeControls:n,wholeSourceReversesExactlyTo95ed:true,methods:57,shapes:7,publicContractChanged:false,runtimeLaunched:false,newFormalRuns:0}));if(process.argv.includes("--compile"))require("./helpers/v8-static-required-object-fixture.cjs")({before:before.replace(/\r/g,""),after:source.replace(/\r/g,""),out:fs.mkdtempSync(path.join(s.root,".generated-checks/v8-static-required-object-"))});}
