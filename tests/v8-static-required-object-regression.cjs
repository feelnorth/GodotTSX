"use strict";
const fs = require("node:fs"), path = require("node:path"), assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const root = path.resolve(__dirname, "..");
const read = rel => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r/g, "");
const load = () => read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
function verify(source = load()) {
  const generated = read("native/godottsx_runtime/generated/godot_v8_native_method_entries.inc");
  const routes = [...generated.matchAll(/&v8_required_object_native_method_call<([^>]+)>/gu)];
  assert.equal(routes.length,57); assert.equal(new Set(routes.map(r=>r[1])).size,7);
  const speed = profile(source,true).source;
  const entry = definition(speed,"_FORCE_INLINE_ void dispatch_v8_direct_typed_method_entry_impl(");
  assert.match(entry,/direct_result = args.Length\(\) == 1\s*\? try_v8_direct_required_object_method<true, StaticRawEncoder>\(/);
  assert.match(entry,/raw_encoder != nullptr && args.Length\(\) == 1/);
  assert.match(entry,/if \(direct_result != V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE\)/);
  assert.ok(definition(speed,"void dispatch_v8_direct_typed_method_entry(").includes("dispatch_v8_direct_typed_method_entry_impl<>(args, raw_encoder)"));
  assert.ok(definition(speed,"V8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method(").includes("native_dispatched = StaticRawEncoder(*method_data.native_plan,"));
  const compact = profile(source,false).source;
  assert.doesNotMatch(compact,/void dispatch_v8_direct_typed_method_entry_impl\(/);
  return entry;
}
function negatives() {
  const source=load(),items=[
    ["direct_result = args.Length() == 1","direct_result = true"],
    ["native_dispatched = StaticRawEncoder(*method_data.native_plan,","native_dispatched = raw_encoder(*method_data.native_plan,"],
    ["dispatch_v8_direct_typed_method_entry_impl<>(args, raw_encoder)","dispatch_v8_direct_typed_method_entry_impl<>(args, nullptr)"],
    ["try_v8_direct_required_object_method<true, StaticRawEncoder>","try_v8_direct_required_object_method<false, StaticRawEncoder>"]
  ];
  for (const [a,b] of items) { const changed=source.replace(a,b); assert.notEqual(changed,source); assert.throws(()=>verify(changed),assert.AssertionError); }
  return items.length;
}
module.exports={verify,negatives};
if(require.main===module){
  const newEntry=verify(); console.log("57 required-Object routes, seven shapes,",negatives(),"negative controls");
  if(process.argv.includes("--compile")) require("./helpers/v8-static-required-object-fixture.cjs")({
    newEntry,out:fs.mkdtempSync(path.join(root,".generated-checks/v8-static-required-object-"))
  });
}
