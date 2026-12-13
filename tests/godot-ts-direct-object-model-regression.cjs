#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { readRepositoryGeneratedTypedBindings } = require("./helpers/generated-typed-bindings-source.cjs");

const { take } = require("./helpers/v8-indexed-callback-source.cjs");
const root = path.resolve(__dirname, "..");
const read = (relativePath) => fs.readFileSync(path.join(root, relativePath), "utf8");

const api = read("js-core/godot-typed-api.ts");
assert.match(api, /export type GodotInt64 = number \| bigint;/, "Godot int values must preserve the commercial number-or-bigint contract.");
assert.match(api, /getInstanceId\?\(\):\s*GodotInt64/, "Native typed object must expose direct Object.get_instance_id as GodotInt64.");
assert.doesNotMatch(api, /getInstanceId\?\(\):\s*number/, "Object.get_instance_id must not narrow GodotInt64 back to number.");
assert.match(
  api,
  /addChild\?\(node:\s*GodotTypedValue,\s*forceReadableName\?:\s*boolean,\s*internal\?:\s*GodotTypedValue\):\s*GodotVariant/,
  "Native typed object must expose direct Node.add_child with the real Godot optional parameters.",
);
assert.match(api, /removeChild\?\(node:\s*GodotTypedValue\):\s*GodotVariant/, "Native typed object must expose direct Node.remove_child.");
assert.match(api, /free\?\(\):\s*GodotVariant/, "Native typed object must expose direct Object.free for immediate JS-owned object disposal.");
assert.match(api, /queueFree\?\(\):\s*GodotVariant/, "Native typed object must expose direct Node.queue_free.");
assert.match(api, /free\(\):\s*void[\s\S]*this\.nativeObject\.free/, "TypedGodotObject must prefer direct native Object.free when available.");
assert.doesNotMatch(api, /this\.bridge\.freeObject|readonly\s+typedObjectHandle/, "TypedGodotObject must not expose a numeric handle fallback.");
assert.match(api, /callDirectTypedMethod/, "TypedGodotObject must prefer direct native methods when available.");
assert.match(api, /getDirectNativeObject/, "Generated facades need direct native object access without per-call argument array dispatch.");
assert.match(api, /isDirectNativeTypedGodotObject/, "Generated facades must be able to detect direct native V8 objects.");
assert.match(api, /directNativeObjectInstances\?:\s*boolean/, "Native typed bridge must expose a cheap direct-object capability flag.");
assert.match(api, /getDirectTypedProperty/, "TypedGodotObject must prefer direct native property accessors when available.");
assert.match(api, /setDirectTypedProperty/, "TypedGodotObject must prefer direct native property accessors when available.");
assert.match(
  api,
  /materializeTypedObject\(ctor as unknown as Function, nativeObject, classId \?\? ctor\.typedClassId\)/,
  "Engine-returned objects must use the module-private native-backing materializer.",
);
assert.match(
  api,
  /new directConstructor\(\)/,
  "Global native typed bridge must prefer generated native class constructors.",
);
assert.match(
  api.slice(api.indexOf("export function isDirectNativeTypedGodotObject(")).split("\n}")[0],
  /typeof \(value as \{ getInstanceId\?: unknown \}\)\.getInstanceId === "function"/,
  "Direct native typed object detection must distinguish GodotJS-style native objects from JS fallback wrappers.",
);
assert.match(
  api,
  /directNativeObjectInstances:\s*namespace\.directNativeObjectInstances === true/,
  "Global typed bridge must preserve the backend's direct-instance capability without probing constructed objects.",
);

const generatedTs = read("js-core/generated/godot.typed.generated.ts");
assert.match(generatedTs, /bridge\.directNativeObjectInstances === true/);
assert.match(
  generatedTs,
  /return resolvedNativeObject as unknown as this/,
  "Generated constructors must return direct native objects to avoid a second JS wrapper in new Godot class hot paths.",
);
assert.match(
  generatedTs,
  /peekTypedObjectMaterialization\(new\.target\)/,
  "Generated constructors must consume native backing only from the module-private materialization context.",
);
assert.match(generatedTs, /const nativeObject = this\.getDirectNativeObject\(\);/);
assert.match(generatedTs, /getInstanceId\(\): GodotInt64[\s\S]*?\["getInstanceId"\][\s\S]*?nativeMethod\.call\(nativeObject\) as GodotInt64/);
assert.match(generatedTs, /\["getName"\][\s\S]*nativeMethod\.call\(nativeObject\) as string/);
assert.match(generatedTs, /\["setName"\][\s\S]*nativeMethod\.call\(nativeObject,\s*name\)/);
assert.match(
  generatedTs,
  /\["addChild"\][\s\S]*?nativeMethod\.apply\(nativeObject,\s*\[node == null \? node : node\.toNativeTypedObject\(\),\s*forceReadableName,\s*internal\]\.slice\(0, arguments\.length\)\)/,
  "Generated direct calls must preserve default arity while unwrapping live typed objects.",
);
assert.match(generatedTs, /\["removeChild"\][\s\S]*?nativeMethod\.call\(nativeObject,\s*node == null \? node : node\.toNativeTypedObject\(\)\)/);
assert.match(generatedTs, /\["queueFree"\][\s\S]*nativeMethod\.call\(nativeObject\)/);
assert.match(generatedTs, /\["hasSignal"\][\s\S]*nativeMethod\.call\(nativeObject,\s*signal\) as boolean/);
assert.match(generatedTs, /return nativeObject\.name as string/);
assert.match(generatedTs, /nativeObject\.name = value/);
assert.match(generatedTs, /return nativeObject\.position as Vector3/);
assert.match(generatedTs, /nativeObject\.position = value/);

const generator = read("tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs");
assert.match(generator, /bridge\.directNativeObjectInstances === true/, "Generated TS facade template must emit bridge-level direct native constructor returns.");
assert.match(generator, /return resolvedNativeObject as unknown as this/, "Generated TS constructors must avoid TS wrapper allocation on native direct objects.");
assert.match(generator, /callDirectTypedMethod/, "Generated TS facade template must emit direct method calls.");
assert.match(generator, /getDirectNativeObject/, "Generated TS facade template must emit inline direct native object reads.");
assert.match(generator, /visit_generated_godot_typed_methods/, "Generator must expose generated method metadata to native backends.");
assert.match(generator, /visit_generated_godot_typed_properties/, "Generator must expose generated property metadata to native backends.");
assert.match(generator, /function allocateClassTsMemberNames\(/, "Generator must allocate one public member-name model for every output surface.");
assert.match(
  generator,
  /const memberNamePlan = buildClassTsMemberNamePlan\(fullClasses, inheritsByClassName\)/,
  "TS, declarations, and native generation must share one deterministic public-name plan.",
);
for (const emitter of ["emitTsFacade", "emitTsDeclarations", "emitCpp"]) {
  assert.match(
    generator,
    new RegExp(`${emitter}\\([\\s\\S]*?memberNamePlan`, "u"),
    `${emitter} must consume the shared deterministic public-name plan.`,
  );
}
assert.match(
  generator,
  /function emitCpp\([^)]*memberNamePlan[^)]*\)[\s\S]*?const memberNames = memberNamePlan\.get\(cls\.name\)[\s\S]*?GodotTSXGeneratedTypedMethodInfo\{\$\{JSON\.stringify\(memberNames\.methodNames\.get\(method\)\)\}[\s\S]*?requiredArgumentCount\(method/,
  "Native visitor metadata must reuse generated public method names and real default-argument arity.",
);

const generatedHeader = read("native/godottsx_runtime/generated/godot_typed_bindings.h");
const generatedCpp = readRepositoryGeneratedTypedBindings(root);
assert.match(generatedHeader, /GodotTSXGeneratedTypedMethodInfo/);
assert.match(generatedHeader, /GodotTSXGeneratedTypedPropertyInfo/);
assert.match(generatedHeader, /GodotTSXGeneratedTypedSignalInfo/);
assert.match(generatedHeader, /int required_argument_count = 0/);
assert.match(generatedHeader, /int argument_count = 0/);
assert.match(generatedHeader, /visit_generated_godot_typed_methods/);
assert.match(generatedHeader, /visit_generated_godot_typed_properties/);
assert.match(generatedHeader, /visit_generated_godot_typed_signals/);
assert.match(generatedCpp, /connectTreeExited/);
assert.match(generatedCpp, /connectBodyEntered/);
assert.match(generatedCpp, /int signal_argument_count = -1/);
assert.match(generatedCpp, /store\.connect_signal\(target,\s*signal_name,\s*callback_id,\s*signal_argument_count\)/);

const typedHandlesHeader = read("native/godottsx_runtime/core/godottsx_typed_handles.h");
const runtimeCpp = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
assert.match(typedHandlesHeader, /int64_t argument_count/);
assert.match(runtimeCpp, /argument_count\s*>=\s*0\s*\?\s*argument_count\s*:\s*get_typed_signal_argument_count/);
assert.match(runtimeCpp, /typed_signal_callable_cache/);
assert.match(runtimeCpp, /clear_typed_signal_callable_cache_for_runtime\(this\)/);

const v8 = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
const v8ArenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const v8Arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
const quickjs = read("native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp");
assert.match(v8, /"directNativeObjectInstances"[\s\S]*?v8::Boolean::New\(v8_isolate, true\)/, "V8 must publish direct native object instances.");
assert.match(quickjs, /"directNativeObjectInstances", JS_NewBool\(ctx, false\)/, "QuickJS must publish its wrapper-based object materialization mode.");
assert.match(v8ArenaHeader, /Object \*native_ptr/, "V8 typed objects must keep the native Godot pointer for direct callbacks.");
assert.match(v8, /direct_v8_typed_method_to_native/);
assert.match(v8, /direct_v8_typed_property_get_to_native/);
assert.match(v8, /direct_v8_typed_property_set_to_native/);
assert.match(v8, /v8_construct_typed_godot_object_for_class/);
assert.match(v8Arena, /data->direct_constructor\(\)[\s\S]*?allocate_in_valid_context\(\s*data->class_id,\s*0,\s*false,\s*object,/);
assert.match(v8, /ensure_v8_typed_object_handle/, "V8 direct objects must lazily allocate typed handles only when fallback paths need them.");
assert.match(
  v8,
  /constructor_data->arena->construct_typed_object\([\s\S]*?return bind_v8_typed_object_receiver\(\s*isolate,\s*receiver,\s*record/,
  "Direct constructors must bind the freshly allocated Godot object to the V8 receiver without eagerly allocating a handle.",
);
assert.doesNotMatch(
  v8,
  /const uint64_t handle = registry->bind_object\(object,\s*class_id,\s*true\);/,
  "Direct constructors must not pay handle-store insertion cost on every new Godot class object.",
);
assert.match(
  generatedCpp,
  /jsb_typed_direct_zero_arg_int_call_Object_get_instance_id[\s\S]*?target->get_instance_id\(\)/,
  "Object.getInstanceId must use its generated direct native binding.",
);
assert.match(
  generatedCpp,
  /jsb_typed_call_Node_get_name[\s\S]*?target->get_name\(\)/,
  "Node.getName must be emitted by the full generated binding set and call Godot C++ directly.",
);
assert.match(
  generatedCpp,
  /jsb_typed_call_Node_set_name[\s\S]*?target->set_name\(name\)/,
  "Node.setName must be emitted by the full generated binding set and call Godot C++ directly.",
);
assert.match(
  generatedCpp,
  /jsb_typed_call_Node3D_set_position[\s\S]*?target->set_position\(position\)/,
  "Node3D.setPosition must be emitted by the full generated binding set and call Godot C++ directly.",
);
assert.match(v8, /make_v8_string\(isolate,\s*"free"\)/, "V8 typed object template must expose direct Object.free.");
assert.match(v8, /v8_free_direct_typed_godot_object/, "V8 direct Object.free must use a dedicated immediate disposal callback.");
assert.match(
  v8,
  /v8_callback_for_generated_method[\s\S]*?info\.disposal_mode == GodotTSXTypedDisposalMode::DEFERRED_QUEUE_FREE[\s\S]*?v8_direct_typed_destructive_method_call/,
  "Every generated destructive method must select the dedicated transactional callback from disposal metadata.",
);
assert.match(
  v8,
  /v8_fast_c_function_for_generated_method[\s\S]*?info\.disposal_mode != GodotTSXTypedDisposalMode::NONE\) return nullptr/,
  "Destructive methods must not attach an incompatible V8 Fast API entry point.",
);
for (const name of ["configure_v8_typed_constructor_prototype", "configure_v8_typed_prototype_template", "configure_v8_typed_object_template"]) {
  const definition = v8.match(new RegExp("^bool " + name + "\\([^;]*?\\{[^]*?^\\}", "mu"));
  assert.ok(definition, name);
  assert.match(definition[0], /v8_callback_for_generated_method\(info\)/);
}
assert.match(
  v8,
  /v8_direct_typed_destructive_method_call[\s\S]*?!snapshot_v8_direct_method_dispatch\([\s\S]*?const V8DirectTypedMethodData &method_data = \*dispatch_snapshot\.method[\s\S]*?method_data\.required_argument_count != 0[\s\S]*?method_data\.argument_count != 0[\s\S]*?method_data\.is_vararg/,
  "The dedicated destructive callback must fail closed unless metadata identifies one zero-argument generated method.",
);
assert.match(
  v8,
  /v8_direct_typed_destructive_method_call[\s\S]*?dispatch_v8_generated_destructive_method/,
  "The dedicated destructive callback must retain the existing validated disposal transaction.",
);
assert.match(
  v8,
  /v8_direct_typed_destructive_method_call[\s\S]*?method_data\.direct_destructive_thunk[\s\S]*?method_data\.disposal_mode/,
  "The dedicated destructive callback must dispatch through its generated direct thunk without a per-call method lookup.",
);
assert.doesNotMatch(
  take(v8, "void v8_direct_typed_destructive_method_call("),
  /resolve_typed_method_thunk|call_cached_typed_method|call_typed_destructive_method_validated|GodotTSXTypedCallFrame/,
  "The dedicated destructive callback must not re-enter the generic registry/call-frame path.",
);
assert.match(v8ArenaHeader, /V8TypedObjectRecord \*owner_record/, "V8 typed opaque must point back to its Runtime-private wrapper record.");
assert.match(v8Arena, /record->opaque\.owner_record = record/, "V8 typed object creation must not scan wrapper records to find itself.");
assert.match(v8, /cached_v8_name_x/, "V8 Vector3 conversion must reuse cached field names.");
assert.match(v8, /v8_value_to_string_name/, "StringName inputs must share the arena-level conversion cache.");
assert.match(v8Arena, /V8TypedObjectArena::string_name_from_v8/, "V8 StringName conversion must use the bounded arena cache.");
assert.doesNotMatch(v8, /KnownGeneratedSignalId|cached_signal_name_|class_has_known_generated_signal/, "StringName conversion must not contain benchmark-name allowlists.");
assert.match(
  generatedCpp,
  /jsb_typed_get_Node_name[\s\S]*?target->get_name\(\)/,
  "Node.name getter must be part of the generated direct property surface.",
);
assert.match(
  generatedCpp,
  /jsb_typed_set_Node_name[\s\S]*?target->set_name\(arg0_value\)/,
  "Node.name setter must be part of the generated direct property surface.",
);
assert.match(v8, /direct_v8_typed_property_get_to_native/, "Generated property getters must share the direct V8-to-native dispatch path.");
assert.match(v8, /direct_v8_typed_property_set_to_native/, "Generated property setters must share the direct V8-to-native dispatch path.");
assert.match(
  v8Arena,
  /commit_validated_deferred_disposal[\s\S]*?destructive_action\(\)[\s\S]*?retire_validated_deferred_record_on_owner_thread/,
  "queueFree must retire the arena record only after the generated native destructive action succeeds.",
);
assert.match(
  v8Arena,
  /retire_validated_deferred_record_on_owner_thread[\s\S]*?record->ownership = V8TypedObjectOwnership::ENGINE_OWNED_OBJECT;[\s\S]*?record->opaque\.owns_native_object = false/,
  "queueFree retirement must transfer native lifetime ownership away from JavaScript.",
);
assert.match(
  v8,
  /dispatch_v8_generated_destructive_method[\s\S]*?commit_validated_deferred_disposal[\s\S]*?clear_v8_typed_object_token\(isolate, receiver\)/,
  "queueFree must clear the V8 receiver token after the arena transaction commits.",
);
assert.match(v8, /SetAlignedPointerInInternalField\(0,\s*nullptr\)/, "Disposed direct objects must clear their native record token.");
assert.match(v8Arena, /release_record_on_owner_thread/, "Explicit disposal and weak GC must converge on owner-thread arena cleanup.");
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
  take(v8Arena, "bool V8TypedObjectArena::add_direct_method_candidate("),
  /dispatch->method == nullptr[\s\S]*?dispatch->method = method;[\s\S]*?candidate->declaring_class_id == method->declaring_class_id &&[\s\S]*?candidate->method_id == method->method_id/,
  "Generated public names are disambiguated before publication. Conflicting plans must not overwrite the first binding.",
);
assert.match(
  v8,
  /for \(int index = 0; index < dispatch_snapshot\.property_count; index \+= 1\)[\s\S]*?dispatch_snapshot\.properties\[index\]/,
  "V8 direct property callbacks must select a candidate at runtime from all generated properties sharing the JS name.",
);
assert.match(v8, /visit_generated_godot_typed_methods/);
assert.match(v8, /visit_generated_godot_typed_properties/);
assert.match(v8, /visit_generated_godot_typed_signals/);
assert.match(v8, /v8_direct_typed_signal_connect/);
assert.match(v8, /v8_direct_signal_connection_cache/);
assert.match(v8, /StrictEquals/);
assert.doesNotMatch(v8, /g_v8_typed_object_template_cache/);
assert.match(v8ArenaHeader, /ObjectTemplateCacheEntry/);
assert.match(v8ArenaHeader, /object_templates/);
assert.match(
  v8ArenaHeader,
  /uint32_t class_id = 0;/,
  "Runtime-private V8 object template cache must be keyed by class id; a single all-API template makes every Godot object too heavy.",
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
assert.match(v8Arena, /object_template\.Reset\(\)/);
assert.match(
  v8,
  /create_v8_typed_namespace_template/,
  "V8 global typed namespace must use its own template so namespace APIs cannot be shadowed by generated Godot instance methods.",
);
assert.match(
  v8,
  /v8::Local<v8::ObjectTemplate> namespace_template;[\s\S]*?create_v8_typed_namespace_template\(v8_isolate\)\.ToLocal\(&namespace_template\)[\s\S]*?namespace_template->NewInstance\(local_context\)/,
  "V8 register_typed_godot_bindings must not reuse the typed object instance template for the global namespace.",
);
assert.doesNotMatch(
  v8,
  /v8::Local<v8::ObjectTemplate> namespace_template = make_v8_typed_object_template\(v8_isolate\);/,
  "Reusing the instance template lets namespace.wrap dispatch through generated object methods and breaks direct wrapper creation.",
);

console.log("Godot TS direct object model regression passed.");
