#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const api = read("js-core/godot-typed-api.ts");
assert.match(api, /getInstanceId\?\(\):\s*number/, "Native typed object must expose direct Object.get_instance_id.");
assert.match(
  api,
  /addChild\?\(node:\s*GodotTypedValue,\s*forceReadableName\?:\s*boolean,\s*internal\?:\s*GodotTypedValue\):\s*GodotVariant/,
  "Native typed object must expose direct Node.add_child with the real Godot optional parameters.",
);
assert.match(api, /removeChild\?\(node:\s*GodotTypedValue\):\s*GodotVariant/, "Native typed object must expose direct Node.remove_child.");
assert.match(api, /free\?\(\):\s*GodotVariant/, "Native typed object must expose direct Object.free for immediate JS-owned object disposal.");
assert.match(api, /queueFree\?\(\):\s*GodotVariant/, "Native typed object must expose direct Node.queue_free.");
assert.match(api, /free\(\):\s*void[\s\S]*this\.nativeObject\.free/, "TypedGodotObject must prefer direct native Object.free when available.");
assert.match(api, /this\.bridge\.freeObject\(this\.typedObjectHandle\)/, "TypedGodotObject free fallback must release the typed object handle.");
assert.match(api, /callDirectTypedMethod/, "TypedGodotObject must prefer direct native methods when available.");
assert.match(api, /getDirectNativeObject/, "Generated facades need direct native object access without per-call argument array dispatch.");
assert.match(api, /isDirectNativeTypedGodotObject/, "Generated facades must be able to detect direct native V8 objects.");
assert.match(api, /directNativeObjectInstances\?:\s*boolean/, "Native typed bridge must expose a cheap direct-object capability flag.");
assert.match(api, /getDirectTypedProperty/, "TypedGodotObject must prefer direct native property accessors when available.");
assert.match(api, /setDirectTypedProperty/, "TypedGodotObject must prefer direct native property accessors when available.");
assert.match(
  api,
  /this\.nativeObject\s*=\s*bridge\.wrapTypedObject\(classId,\s*objectHandle\)/,
  "TypedGodotObject must wrap numeric handles into native typed objects so external scene nodes use direct callbacks.",
);
assert.match(
  api,
  /new directConstructor\(\)/,
  "Global native typed bridge must prefer generated native class constructors.",
);
assert.match(
  api,
  /typeof value\.getInstanceId === "function"/,
  "Direct native typed object detection must distinguish GodotJS-style native objects from JS fallback wrappers.",
);
assert.match(
  api,
  /directNativeObjectInstances:\s*true/,
  "Global native typed bridge must mark direct native instances without probing every constructed object.",
);

const generatedTs = read("js-core/generated/godot.typed.generated.ts");
assert.match(generatedTs, /bridge\.directNativeObjectInstances === true/);
assert.match(
  generatedTs,
  /return nativeObject as unknown as this/,
  "Generated constructors must return direct native objects to avoid a second JS wrapper in new Godot class hot paths.",
);
assert.match(
  generatedTs,
  /bridge\.wrapTypedObject\(classId,\s*objectHandle\)/,
  "Generated constructors must also unwrap numeric handles into direct native objects when the native backend supports it.",
);
assert.match(generatedTs, /const nativeObject = this\.getDirectNativeObject\(\);/);
assert.match(generatedTs, /\["getInstanceId"\][\s\S]*nativeMethod\.call\(nativeObject\) as number/);
assert.match(generatedTs, /\["getName"\][\s\S]*nativeMethod\.call\(nativeObject\) as string/);
assert.match(generatedTs, /\["setName"\][\s\S]*nativeMethod\.call\(nativeObject,\s*name\)/);
assert.match(generatedTs, /\["addChild"\][\s\S]*nativeMethod\.call\(nativeObject,\s*node\.toNativeTypedObject\(\),\s*forceReadableName,\s*internal\)/);
assert.match(generatedTs, /\["removeChild"\][\s\S]*nativeMethod\.call\(nativeObject,\s*node\.toNativeTypedObject\(\)\)/);
assert.match(generatedTs, /\["queueFree"\][\s\S]*nativeMethod\.call\(nativeObject\)/);
assert.match(generatedTs, /\["hasSignal"\][\s\S]*nativeMethod\.call\(nativeObject,\s*signal\) as boolean/);
assert.match(generatedTs, /return nativeObject\.name as string/);
assert.match(generatedTs, /nativeObject\.name = value/);
assert.match(generatedTs, /return nativeObject\.position as Vector3/);
assert.match(generatedTs, /nativeObject\.position = value/);

const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
assert.match(generator, /bridge\.directNativeObjectInstances === true/, "Generated TS facade template must emit bridge-level direct native constructor returns.");
assert.match(generator, /return nativeObject as unknown as this/, "Generated TS constructors must avoid TS wrapper allocation on native direct objects.");
assert.match(generator, /callDirectTypedMethod/, "Generated TS facade template must emit direct method calls.");
assert.match(generator, /getDirectNativeObject/, "Generated TS facade template must emit inline direct native object reads.");
assert.match(generator, /visit_generated_godot_typed_methods/, "Generator must expose generated method metadata to native backends.");
assert.match(generator, /visit_generated_godot_typed_properties/, "Generator must expose generated property metadata to native backends.");

const generatedHeader = read("native/jsbradge_runtime/generated/godot_typed_bindings.h");
const generatedCpp = read("native/jsbradge_runtime/generated/godot_typed_bindings.cpp");
assert.match(generatedHeader, /JsBradgeGeneratedTypedMethodInfo/);
assert.match(generatedHeader, /JsBradgeGeneratedTypedPropertyInfo/);
assert.match(generatedHeader, /JsBradgeGeneratedTypedSignalInfo/);
assert.match(generatedHeader, /int argument_count = 0/);
assert.match(generatedHeader, /visit_generated_godot_typed_methods/);
assert.match(generatedHeader, /visit_generated_godot_typed_properties/);
assert.match(generatedHeader, /visit_generated_godot_typed_signals/);
assert.match(generatedCpp, /connectTreeExited/);
assert.match(generatedCpp, /connectBodyEntered/);
assert.match(generatedCpp, /int signal_argument_count = -1/);
assert.match(generatedCpp, /store\.connect_signal\(target,\s*signal_name,\s*callback_id,\s*signal_argument_count\)/);

const typedHandlesHeader = read("native/jsbradge_runtime/core/jsbradge_typed_handles.h");
const runtimeCpp = read("native/jsbradge_runtime/core/jsbradge_runtime.cpp");
assert.match(typedHandlesHeader, /int64_t argument_count/);
assert.match(runtimeCpp, /argument_count\s*>=\s*0\s*\?\s*argument_count\s*:\s*get_typed_signal_argument_count/);
assert.match(runtimeCpp, /typed_signal_callable_cache/);
assert.match(runtimeCpp, /clear_typed_signal_callable_cache_for_runtime\(this\)/);

const v8 = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");
const v8Header = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.h");
assert.match(v8Header, /Object \*native_ptr/, "V8 typed objects must keep the native Godot pointer for direct callbacks.");
assert.match(v8, /direct_v8_typed_method_to_native/);
assert.match(v8, /direct_v8_typed_property_get_to_native/);
assert.match(v8, /direct_v8_typed_property_set_to_native/);
assert.match(v8, /direct_v8_construct_typed_godot_object/);
assert.match(v8, /memnew\(Node3D\)/);
assert.match(v8, /ensure_v8_typed_object_handle/, "V8 direct objects must lazily allocate typed handles only when fallback paths need them.");
assert.match(
  v8,
  /class_id,\s*0,\s*true,\s*object,\s*true\)/,
  "Direct constructors must pass the freshly allocated Godot object pointer into the V8 wrapper without eagerly binding a handle.",
);
assert.doesNotMatch(
  v8,
  /const uint64_t handle = registry->bind_object\(object,\s*class_id,\s*true\);/,
  "Direct constructors must not pay handle-store insertion cost on every new Godot class object.",
);
assert.match(v8, /target->get_instance_id\(\)/);
assert.match(v8, /case JSB_METHOD_NODE_GET_NAME/);
assert.match(v8, /target->get_name\(\)/);
assert.match(v8, /case JSB_METHOD_NODE_SET_NAME/);
assert.match(v8, /target->set_name\(godot_name\)/);
assert.match(v8, /target->set_position\(vector\)/);
assert.match(v8, /make_v8_string\(isolate,\s*"free"\)/, "V8 typed object template must expose direct Object.free.");
assert.match(v8, /v8_free_direct_typed_godot_object/, "V8 direct Object.free must use a dedicated immediate disposal callback.");
assert.match(v8Header, /void \*owner_record/, "V8 typed opaque must point back to its owned wrapper record.");
assert.match(v8, /opaque\.owner_record = record/, "V8 typed object creation must not scan wrapper records to find itself.");
assert.match(v8, /cached_v8_name_x/, "V8 Vector3 conversion must reuse cached field names.");
assert.match(v8, /v8_known_signal_to_string_name/, "Generated signal hot paths must avoid repeated string conversion for known signals.");
assert.match(v8, /class_has_known_generated_signal/, "Known generated signals must avoid Object::has_signal on hot paths.");
assert.match(v8, /cached_node_name/, "Node.name hot path must cache JS strings while checking native name consistency.");
assert.match(v8, /opaque->registry->release_object\(opaque->object_handle\)/, "queueFree must release the typed handle immediately.");
assert.match(v8, /SetAlignedPointerInInternalField\(0,\s*nullptr\)/, "queueFree must clear JS object native pointer after disposal.");
assert.match(v8, /dispose_v8_owned_typed_object_record/, "queueFree and weak GC must share owned wrapper cleanup.");
assert.match(v8, /v8_direct_typed_method_call/);
assert.match(v8, /v8_direct_typed_property_get/);
assert.match(v8, /v8_direct_typed_property_set/);
assert.match(v8, /SetNativeDataProperty/);
assert.match(
  v8,
  /V8DirectTypedMethodDispatchData/,
  "V8 direct methods must aggregate same-name generated methods instead of letting later classes overwrite earlier bindings.",
);
assert.match(
  v8,
  /V8DirectTypedPropertyDispatchData/,
  "V8 direct properties must aggregate same-name generated properties instead of using a single overwritten property id.",
);
assert.match(
  v8,
  /method_dispatch->methods/,
  "V8 direct method callbacks must select a candidate at runtime from all generated methods sharing the JS name.",
);
assert.match(
  v8,
  /property_dispatch->properties/,
  "V8 direct property callbacks must select a candidate at runtime from all generated properties sharing the JS name.",
);
assert.match(v8, /visit_generated_godot_typed_methods/);
assert.match(v8, /visit_generated_godot_typed_properties/);
assert.match(v8, /visit_generated_godot_typed_signals/);
assert.match(v8, /v8_direct_typed_signal_connect/);
assert.match(v8, /v8_direct_signal_connection_cache/);
assert.match(v8, /StrictEquals/);
assert.match(v8, /g_v8_typed_object_template_cache/);
assert.match(
  v8,
  /uint32_t class_id = 0;/,
  "V8 typed object template cache must be keyed by class id; a single all-API template makes every Godot object too heavy.",
);
assert.match(
  v8,
  /generated_typed_class_inherits/,
  "V8 direct templates must filter generated methods/properties/signals by the target class inheritance chain.",
);
assert.match(
  v8,
  /make_v8_typed_object_template\(isolate,\s*class_id\)/,
  "V8 typed object creation must instantiate a class-specific template, not a global all-API object template.",
);
assert.doesNotMatch(
  v8,
  /make_v8_typed_object_template\(isolate\)->NewInstance/,
  "V8 typed object creation must not use the old global all-API template.",
);
assert.match(v8, /object_template\.Reset\(\)/);
assert.match(
  v8,
  /create_v8_typed_namespace_template/,
  "V8 global typed namespace must use its own template so namespace APIs cannot be shadowed by generated Godot instance methods.",
);
assert.match(
  v8,
  /v8::Local<v8::ObjectTemplate> namespace_template = create_v8_typed_namespace_template\(v8_isolate\);/,
  "V8 register_typed_godot_bindings must not reuse the typed object instance template for the global namespace.",
);
assert.doesNotMatch(
  v8,
  /v8::Local<v8::ObjectTemplate> namespace_template = make_v8_typed_object_template\(v8_isolate\);/,
  "Reusing the instance template lets namespace.wrap dispatch through generated object methods and breaks direct wrapper creation.",
);

console.log("Godot TS direct object model regression passed.");
