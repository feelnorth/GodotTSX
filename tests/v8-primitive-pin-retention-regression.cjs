"use strict";
const fs=require("node:fs"),path=require("node:path"),assert=require("node:assert/strict");
const root=path.resolve(__dirname,".."),read=p=>fs.readFileSync(path.join(root,p),"utf8").replace(/\r/g, "").replace(/\r/g,"");
const source=read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
function take(s){const m=s.match(/^V8NativePrimitiveFastCallResult try_v8_native_direct_primitive_method_call\([^]*?^\}/mu);assert.ok(m);return m[0];}
const guards = [
  "bool receiver_turn_pinned = false;", "receiver_token.arena != entry_arena", "receiver_token.runtime_epoch != captured_epoch",
  "resolve_pinned_receiver_after_callback_validation(", "receiver, &address_proof, 0, &receiver_turn_pinned)",
  "dispatch_class_id != receiver.class_id", "receiver_token.arena->receiver_turn_record_seen_before(receiver.record)",
  "receiver_turn_pinned = reused_receiver &&", "pin_receiver_for_js_turn(", "if (!receiver_turn_pinned)",
  "invocation_lease.emplace(", "receiver_token.generation,\n        true);", "if (!invocation_lease->held())",
  "prepare_v8_direct_primitive_signature_arguments<ArgumentKinds...>", "godottsx_invoke_prepared_native_method_unfused(",
  "refresh_v8_typed_node_tokens_after_native_call<true,", "receiver_turn_pinned, &address_proof))", "args.GetReturnValue()"
];
function verify(source) {
  const callback = take(source);
  require("./helpers/current-v8-files.cjs").ordered(callback, ["snapshot_v8_direct_primitive_arguments<ArgumentKinds...>", ...guards]);
  assert.equal(callback.split("pin_receiver_for_js_turn(").length, 2);
}
verify(source);
for (const guard of ["snapshot_v8_direct_primitive_arguments<ArgumentKinds...>", ...guards.slice(0, -1)]) {
  const callback = take(source);
  assert.throws(() => verify(source.replace(callback, callback.replace(guard, "/* missing contract */"))), assert.AssertionError, guard);
}
// Admission -> native entry cannot invoke a JS getter/default callback in this
// exact primitive family. Audit every generated primitive storage initializer,
// not a benchmark/API whitelist. Unexpected expressions require re-audit.
const plans=read("native/godottsx_runtime/generated/godot_native_method_plans.cpp");
const defaults=[...plans.matchAll(/void initialize_native_default_(\d+)\(GodotTSXNativeValue &value\) \{\s*value.set_native\(GODOTTSX_ENGINE_TYPED_VALUE_(BOOL|INT|FLOAT), ([^\n]+)\);\s*\}/gu)];assert.equal(defaults.length,68);
for(const m of defaults){const[id,kind,expression]=m.slice(1);assert.match(expression,/^(?:true|false|int64_t\(-?\d+\)|double\(-?\d+(?:\.\d+)?\))$/u,"primitive default must be a literal construction");
 const d=plans.match(new RegExp("void initialize_native_storage_default_"+id+"\\(void \\*storage\\) \\{([^]*?)\\n\\}","u"));assert.ok(d);assert.equal(d[1].trim(),`::new (storage) decltype(${expression})(${expression});`,kind+" default cannot add a hook");}
const core=read("native/godottsx_runtime/core/godottsx_native_method_kernel.cpp"),nativeCall=core.match(/^bool godottsx_invoke_prepared_native_method_unfused\([^]*?^\}/mu)[0];
assert.match(nativeCall,/godottsx_call_engine_typed_raw_ptrcall_unfused\(\s*plan.engine_method, engine_object,/u);
assert.match(nativeCall,/error = GodotTSXTypedError::JSB_TYPE_MISMATCH;\s*return false;\s*\}\s*return true;\s*\}$/u,"no receiver/slot access is allowed after the reentrant native boundary");
const runtime=read("native/godottsx_runtime/backends/v8/v8_runtime.cpp");assert.match(runtime,/void V8Runtime::dispose\(\) \{\s*if \(is_in_use\(\)\) \{[^]*?return;\s*\}/u,"entered isolate cannot release arena pages through dispose/reload");
console.log("Current primitive receiver admission, lease and post-call validation verified.");
console.log("68个primitive缺省初始化均为纯字面量构造；native返回后先核对captured token，再发布结果（非计时源码门）。");
module.exports={take,verify};
