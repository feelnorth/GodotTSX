"use strict";
// 仅源码完整性和原生成族核验，不启动Runtime或采集耗时。
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8");
const names = ["prepare_v8_generated_fixed_vararg_string_name_method","dispatch_v8_generated_fixed_vararg_string_name_void_method","dispatch_v8_generated_fixed_vararg_string_name_int_method","dispatch_v8_generated_raw_args_void_method","dispatch_v8_generated_raw_args_scalar_method"];
require("./engine-typed-host-vararg-regression.cjs").run();
require("./v8-name-immediate-copy-regression.cjs").run();
const destroyOnce=require("./v8-raw-destroy-once-regression.cjs");
destroyOnce.run();
// Check callable completion on the same current bindings.
require("./v8-callable-nil-completion-regression.cjs").run();
const family="jsb_typed_direct_(?:two_scalar_arg|multi_scalar_arg|fixed_vararg_string_name)_(?:void|scalar|int)_call_\\w+";
function take(s,name){const match=new RegExp("\\b"+name+"\\s*\\([^;{}]*\\)\\s*\\{","u").exec(s);assert.ok(match,name);const begin=s.lastIndexOf("\n",match.index)+1,open=s.indexOf("{",match.index);let depth=1,end=open+1;for(;end<s.length&&depth;end++){if(s[end]==="{")depth++;if(s[end]==="}")depth--;}assert.equal(depth,0);return s.slice(begin,end);}
function verifyBodies(source) {
  const required = [["snapshot_v8_typed_object_receiver(", "is_typed_class_compatible(", "out_validated.receiver = make_validated_v8_object(out_receiver);"],
    ["!direct_thunk(validated, arguments)", "v8_direct_typed_method_call(args);"], ["!direct_thunk(validated, arguments, &result)", "v8_direct_typed_method_call(args);"],
    ["!decode_v8_typed_object_receiver(", "is_typed_class_compatible(", "direct_thunk(call, arguments);"],
    ["!decode_v8_typed_object_receiver(", "is_typed_class_compatible(", "direct_thunk(call, arguments, &result);"]];
  names.forEach((name,i) => { const body=take(source,name); assert.match(body,/GodotTSXValidatedScalarCall/); for(const guard of required[i]) assert.ok(body.includes(guard), name+" "+guard); });
}
function verifyCore(source) {for(const kind of ["Void","Scalar"]) assert.ok(new RegExp("typedef bool \\(\\*GodotTSXTypedDirectRawArgs"+kind+"MethodThunk\\)\\(\\s*const GodotTSXValidatedScalarCall &validated").test(source));}
const generatorNames=["emitDirectTwoScalarArgVoidMethodThunkSignature","emitDirectTwoScalarArgScalarReturnMethodThunkSignature","emitDirectMultiScalarArgVoidMethodThunkSignature","emitDirectMultiScalarArgScalarReturnMethodThunkSignature","emitDirectFixedVarargStringNameMethodThunkSignature"];
function verifyGenerator(source) { for(const name of generatorNames) assert.match(take(source,name),/GodotTSXValidatedScalarCall/); }
const bindings=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp"),core=read("native/godottsx_runtime/core/godottsx_typed_binding_registry.h"),generator=read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
verifyBodies(bindings);verifyCore(core);verifyGenerator(generator);
let mutations=0;
for(const name of names){
 const body=take(bindings,name),bad=bindings.replace(body,body.replaceAll("GodotTSXValidatedScalarCall","GodotTSXValidatedObjectCall"));
 assert.throws(()=>verifyBodies(bad));mutations++;
}
for(const fragment of ["!decode_v8_typed_object_receiver(","!direct_thunk(validated, arguments, &result)","v8_direct_typed_method_call(args);","is_typed_class_compatible("]){
 assert.ok(bindings.includes(fragment));const bodyName=names.find(name=>take(bindings,name).includes(fragment));assert.ok(bodyName);
 const body=take(bindings,bodyName);assert.throws(()=>verifyBodies(bindings.replace(body,body.replaceAll(fragment,"/* removed */ "))));mutations++;
}
for(const name of generatorNames){const body=take(generator,name);assert.throws(()=>verifyGenerator(generator.replace(body,body.replaceAll("GodotTSXValidatedScalarCall","GodotTSXValidatedObjectCall"))));mutations++;}
assert.throws(()=>verifyCore(core.replace(/(typedef bool \(\*GodotTSXTypedDirectRawArgsVoidMethodThunk\)\(\s*)const GodotTSXValidatedScalarCall/u,"$1const GodotTSXValidatedObjectCall")));mutations++;
const directory=path.join(root,"native/godottsx_runtime/generated");
const files=[path.join(directory,"godot_typed_bindings.h"), ...require("./helpers/generated-typed-bindings-source.cjs").listGeneratedTypedBindingCppFiles(directory)];
const declarations=[],definitions=[];
for(const file of files){const s=fs.readFileSync(file,"utf8");
 const matches=[...s.matchAll(new RegExp("bool ("+family+")\\(const GodotTSXValidatedScalarCall &validated, const void \\*\\*arguments(?:, void \\*return_value)?\\)","gu"))];
 for(const m of matches){if(file.endsWith(".h")){declarations.push(m[1]);continue;}definitions.push(m[1]);const body=take(s,m[1]);assert.doesNotMatch(body,/validated\.(?:arguments|method_call_kind)|reinterpret_cast/u);}
}
assert.equal(declarations.length,466);assert.equal(new Set(definitions).size,466);assert.deepEqual(definitions.sort(),declarations.sort());
assert.ok(definitions.some(x=>x.includes("CanvasItem"))&&definitions.some(x=>x.includes("GraphEdit")),"must cover ordinary APIs outside benchmark; singleton/static entries are not this receiver family");
console.log(`RawArgs共享传输：${definitions.length}个声明／定义、生成器与共享前端准入检查通过，${mutations}项破坏变异拒绝；非计时。`);
