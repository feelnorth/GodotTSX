#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");

function readRequired(relativePath) {
  const absolutePath = path.join(repoRoot, relativePath);
  assert.ok(fs.existsSync(absolutePath), `Expected file to exist: ${relativePath}`);
  return fs.readFileSync(absolutePath, "utf8");
}

function assertContains(content, needle, label) {
  assert.ok(content.includes(needle), `Expected ${label} to contain ${needle}`);
}

function assertNotContains(content, needle, label) {
  assert.ok(!content.includes(needle), `Expected ${label} not to contain ${needle}`);
}

const registryHeader = readRequired("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h");
const registryCpp = readRequired("native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp");
const generatedHeader = readRequired("native/jsbradge_runtime/generated/godot_typed_bindings.h");
const generatedCpp = readRequired("native/jsbradge_runtime/generated/godot_typed_bindings.cpp");
const quickjsTypedBindings = readRequired("native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
const v8TypedBindings = readRequired("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const jscTypedBindings = readRequired("native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp");
const runtimeSources = readRequired("native/jsbradge_runtime/build/scons/runtime_sources.py");
const generator = readRequired("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
const runtimeCpp = readRequired("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
const basketballBase = readRequired("sample-game/puerts-basketball/Base/godot.ts");
const nativeVariantStaging = readRequired("tools/native-runtime-variant/stage-native-runtime-variant.cjs");
const packageJson = JSON.parse(readRequired("package.json"));

assertContains(registryHeader, "register_typed_method", "typed binding registry header");
assertContains(registryCpp, "register_typed_method", "typed binding registry implementation");
assertContains(registryHeader, "call_typed_method", "typed binding registry header");
assertContains(registryCpp, "call_typed_method", "typed binding registry implementation");
assertContains(registryHeader, "JsBradgeTypedUtilityThunk", "typed binding registry header");
assertContains(registryHeader, "register_utility_function", "typed binding registry header");
assertContains(registryHeader, "call_utility_function", "typed binding registry header");
assertContains(registryCpp, "register_utility_function", "typed binding registry implementation");
assertContains(registryCpp, "call_utility_function", "typed binding registry implementation");
assertContains(registryCpp, "JSB_METHOD_NOT_BOUND", "typed binding registry implementation");
assertContains(registryHeader, "const JsBradgeTypedValue *args", "typed binding registry header");
assertContains(registryCpp, "const JsBradgeTypedValue *args", "typed binding registry implementation");
assertNotContains(registryHeader, "const Variant **args", "typed binding registry header");
assertNotContains(registryCpp, "const Variant **args", "typed binding registry implementation");

assertContains(generatedHeader, "register_generated_godot_typed_bindings", "generated typed binding header");
assertContains(generatedCpp, "register_generated_godot_typed_bindings", "generated typed binding implementation");
assertContains(generatedCpp, "jsb_typed_call_RigidBody3D_apply_central_impulse", "generated typed binding implementation");
assertContains(generatedCpp, "target->apply_central_impulse", "generated typed binding implementation");
assertContains(generatedCpp, "target->set_position", "generated typed binding implementation");
assertContains(generatedCpp, "target->load", "generated typed binding implementation");
assertNotContains(generatedCpp, "MethodBind", "generated typed binding implementation");
assertNotContains(generatedCpp, "ClassDB::get_method", "generated typed binding implementation");
assertNotContains(generatedCpp, "ptrcall", "generated typed binding implementation");
assertContains(generatedCpp, "callv", "generated typed binding implementation explicit slow path");
assertNotContains(generatedCpp, "papi.object", "generated typed binding implementation");

assertNotContains(generatedHeader, "JsbTypedCallContext", "generated typed binding header");
assertNotContains(generatedCpp, "JsbTypedCallContext", "generated typed binding implementation");
assertContains(generatedHeader, "JsBradgeTypedHandleStore", "generated typed binding header");
assertContains(generatedHeader, "JsBradgeTypedCallResult", "generated typed binding header");
assertContains(generatedCpp, "JsBradgeTypedHandleStore", "generated typed binding implementation");
assertContains(generatedCpp, "JsBradgeTypedCallResult", "generated typed binding implementation");
assertContains(generatedCpp, "decode_vector3", "generated typed binding implementation");
assertContains(generatedHeader, "const JsBradgeTypedValue *args", "generated typed binding header");
assertContains(generatedCpp, "const JsBradgeTypedValue *args", "generated typed binding implementation");
assertNotContains(generatedHeader, "const Variant **args", "generated typed binding header");
assertNotContains(generatedCpp, "const Variant **args", "generated typed binding implementation");
assertContains(generatedCpp, "JsBradgeTypedValueCodec::from_variant", "generated typed binding implementation explicit slow path");
assertContains(generatedCpp, "store.resolve(object_handle, 0)", "generated typed binding implementation");
assertContains(generatedCpp, "Object::cast_to<Node>", "generated typed binding implementation");
assertContains(generatedCpp, "Object::cast_to<RigidBody3D>", "generated typed binding implementation");
assertContains(generatedCpp, "Node *target", "generated typed binding implementation");
assertContains(generatedCpp, "RigidBody3D *target", "generated typed binding implementation");
assertNotContains(generatedCpp, "store.resolve(object_handle, JSB_CLASS_NODE)", "generated typed binding implementation");
assertNotContains(generatedCpp, "store.resolve(object_handle, JSB_CLASS_RIGIDBODY3D)", "generated typed binding implementation");
assertContains(generatedCpp, "arg_count != 1", "generated typed binding implementation");

assertNotContains(generator, "JsbTypedCallContext", "typed binding generator source");
assertContains(generator, "const JsBradgeTypedValue *args", "typed binding generator source");
assertNotContains(generator, "const Variant **args", "typed binding generator source");
assertContains(generator, "buildInheritanceIndex", "typed binding generator source");
assertContains(generator, "getMethodRegistrationClassNames", "typed binding generator source");

assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_OBJECT, 3000, jsb_typed_call_Object_get_instance_id)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_NODE, 3000, jsb_typed_call_Object_get_instance_id)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_NODE3D, 3000, jsb_typed_call_Object_get_instance_id)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3000, jsb_typed_call_Object_get_instance_id)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_NODE, 3002, jsb_typed_call_Node_get_node)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_NODE3D, 3002, jsb_typed_call_Node_get_node)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3002, jsb_typed_call_Node_get_node)",
  "generated typed binding implementation"
);
assertContains(
  generatedCpp,
  "registry.register_typed_method(JSB_CLASS_RIGIDBODY3D, 3001, jsb_typed_call_RigidBody3D_apply_central_impulse)",
  "generated typed binding implementation"
);

assertContains(runtimeSources, "core/jsbradge_typed_binding_registry.cpp", "runtime source list");
assertContains(runtimeSources, "generated/godot_typed_bindings.cpp", "runtime source list");

assertContains(runtimeCpp, "typed.object.call", "native runtime typed object dispatch");
assertContains(runtimeCpp, "typed.utility.call", "native runtime typed utility dispatch");
assertContains(runtimeCpp, "dispatch_typed_utility_call", "native runtime typed utility dispatch");
assertContains(runtimeCpp, "call_utility_function", "native runtime typed utility dispatch");
assertContains(runtimeCpp, "typed.object.set", "native runtime typed object dispatch");
assertContains(runtimeCpp, "typed.input.call", "native runtime typed input dispatch");
assertContains(runtimeCpp, "consume_input_edge", "native runtime typed input dispatch");
assertNotContains(runtimeCpp, "emit_input_probe_state", "native runtime typed input diagnostics must not print by default");
assertNotContains(runtimeCpp, "JsBradgeRuntime.input_event", "native runtime typed input diagnostics must not print by default");
assertNotContains(runtimeCpp, "JsBradgeRuntime.input_api", "native runtime typed input diagnostics must not print by default");
assertNotContains(runtimeCpp, "papi.object.call", "native runtime typed object dispatch");
assertNotContains(runtimeCpp, "papi.utility", "native runtime typed utility dispatch");

for (const [label, source] of [
  ["QuickJS typed binding backend", quickjsTypedBindings],
  ["V8 typed binding backend", v8TypedBindings],
  ["JavaScriptCore typed binding backend", jscTypedBindings],
]) {
  assertContains(source, "JsBradgeTypedValue", label);
  assertNotContains(source, "std::vector<Variant> typed_values", label);
  assertNotContains(source, "std::vector<const Variant *> typed_args", label);
}

assertContains(basketballBase, "typed.object.call", "Puerts basketball typed facade");
assertContains(basketballBase, "typed.object.set", "Puerts basketball typed facade");
assertContains(basketballBase, "typed.input.call", "Puerts basketball typed facade");
assertNotContains(basketballBase, "papi.object.", "Puerts basketball typed facade");

assertContains(nativeVariantStaging, "isTypedPuertsBasketballResourceDir", "native runtime variant staging");
assertContains(nativeVariantStaging, "papi.object.", "native runtime variant staging stale resource guard");

assert.equal(
  packageJson.scripts["test:native-typed-binding-runtime"],
  "node tests/native-typed-binding-runtime-regression.cjs"
);

console.log("Native typed binding runtime regression passed.");
