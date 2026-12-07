const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const adapterFiles = [
  "native/godottsx_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/godottsx_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp",
];

const backendHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/include/godottsx/native_js_runtime_backend.h"), "utf8");
assert.match(backendHeader, /class\s+GodotTSXTypedBindingRegistry\s*;/, "NativeJsRuntimeBackend must forward declare the typed binding registry");
assert.match(
  backendHeader,
  /install_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "NativeJsRuntimeBackend must expose install_typed_godot_bindings",
);
assert.match(
  backendHeader,
  /dispose_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "NativeJsRuntimeBackend must expose dispose_typed_godot_bindings",
);

const runtimeHeader = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.h"), "utf8");
assert.match(
  runtimeHeader,
  /GodotTSXTypedBindingRegistry\s+typed_binding_registry\s*;/,
  "GodotTSXRuntime must own a typed binding registry",
);

const runtimeCpp = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_runtime.cpp"), "utf8");
assert.doesNotMatch(
  runtimeCpp,
  /GodotTSXRuntime::~GodotTSXRuntime\(\)\s*=\s*default\s*;/,
  "GodotTSXRuntime destructor must not be defaulted because typed cleanup must run on Godot node destruction",
);
assert.match(
  runtimeCpp,
  /GodotTSXRuntime::~GodotTSXRuntime\(\)\s*\{[\s\S]*?(dispose_runtime|dispose_typed_bindings_if_installed)\s*\(/,
  "GodotTSXRuntime destructor must dispose typed bindings when dispose_runtime was not called explicitly",
);
assert.match(
  runtimeCpp,
  /if\s*\(\s*!runtime_backend\(\)\.install_typed_godot_bindings\(\s*&typed_binding_registry\s*\)\s*\)[\s\S]*?JSB_TYPED_GODOT_BINDINGS_INSTALL_FAILED/,
  "GodotTSXRuntime must install typed bindings after backend initialize succeeds",
);
assert.match(
  runtimeCpp,
  /runtime_backend\(\)\.dispose_typed_godot_bindings\(&typed_binding_registry\)/,
  "GodotTSXRuntime must dispose typed bindings before backend dispose",
);

const runtimeFiles = [
  {
    label: "QuickJS runtime",
    path: "native/godottsx_runtime/backends/quickjs/quickjs_runtime.cpp",
    header: "native/godottsx_runtime/backends/quickjs/quickjs_runtime.h",
    className: "QuickJsRuntime",
    registerPattern: /register_typed_godot_bindings\s*\(\s*context\s*,\s*registry\s*\)/,
    disposePattern: /dispose_quickjs_typed_godot_bindings\s*\(\s*runtime\s*,\s*registry\s*\)/,
  },
  {
    label: "V8 runtime",
    path: "native/godottsx_runtime/backends/v8/v8_runtime.cpp",
    header: "native/godottsx_runtime/backends/v8/v8_runtime.h",
    className: "V8Runtime",
    registerPattern: /register_typed_godot_bindings\s*\(\s*isolate\s*,\s*&local_context\s*,\s*registry\s*,\s*native_variant_wrapper_state\s*,\s*typed_object_arena\s*,\s*&registration_diagnostic\s*\)/,
    disposePattern: /dispose_v8_typed_godot_bindings\s*\(\s*registry\s*,\s*typed_object_arena\s*\)/,
  },
  {
    label: "JavaScriptCore runtime",
    path: "native/godottsx_runtime/backends/javascriptcore/javascriptcore_runtime.cpp",
    header: "native/godottsx_runtime/backends/javascriptcore/javascriptcore_runtime.h",
    className: "JavaScriptCoreRuntime",
    registerPattern: /register_typed_godot_bindings\s*\(\s*static_cast<JSContextRef>\(context\)\s*,\s*registry\s*\)/,
    disposePattern: /dispose_javascriptcore_typed_godot_bindings\s*\(\s*registry\s*\)/,
  },
];

for (const runtimeFile of runtimeFiles) {
  const header = fs.readFileSync(path.join(root, runtimeFile.header), "utf8");
  const source = fs.readFileSync(path.join(root, runtimeFile.path), "utf8");
  assert.match(
    header,
    /install_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)\s+override/,
    `${runtimeFile.label} header must override install_typed_godot_bindings`,
  );
  assert.match(
    header,
    /dispose_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)\s+override/,
    `${runtimeFile.label} header must override dispose_typed_godot_bindings`,
  );
  assert.match(
    source,
    new RegExp(`bool\\s+${runtimeFile.className}::install_typed_godot_bindings\\s*\\(\\s*GodotTSXTypedBindingRegistry\\s*\\*\\s*registry\\s*\\)`),
    `${runtimeFile.label} must implement install_typed_godot_bindings`,
  );
  assert.match(source, runtimeFile.registerPattern, `${runtimeFile.label} install must register adapter typed bindings`);
  assert.match(
    source,
    new RegExp(`bool\\s+${runtimeFile.className}::dispose_typed_godot_bindings\\s*\\(\\s*GodotTSXTypedBindingRegistry\\s*\\*\\s*registry\\s*\\)`),
    `${runtimeFile.label} must implement dispose_typed_godot_bindings`,
  );
  assert.match(source, runtimeFile.disposePattern, `${runtimeFile.label} dispose must call adapter typed binding cleanup`);
}

for (const file of adapterFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /GodotTSXTypedBindingRegistry/, `${file} must use the typed binding registry`);
  assert.match(text, /register_typed_godot_bindings/, `${file} must expose a typed binding registration entry`);
  assert.match(text, /dispose_.*typed_godot_bindings/, `${file} must expose a typed binding cleanup entry`);
  assert.match(text, /register_generated_godot_typed_bindings/, `${file} must bootstrap generated typed bindings`);
  assert.match(text, /call_typed_method/, `${file} must route native callbacks through typed method thunks`);
  assert.match(text, /Variant::OBJECT/, `${file} must convert Godot object return values`);
  assert.match(text, /bind_object/, `${file} must bind returned Godot objects as typed handles`);
  assert.match(text, /typed_class_id_for_object/, `${file} must select typed class ids for returned Godot objects`);
  assert.match(
    text,
    /JSB_METHOD_NOT_BOUND|JSB_TYPED_BINDING_CALLBACK_FAILED|typed_call_error|throw_typed_error/,
    `${file} must fail closed with typed callback errors`,
  );
  assert.doesNotMatch(text, /Object::callv/, `${file} must not use Godot string dispatch`);
  assert.doesNotMatch(text, /JsbTypedCallContext/, `${file} must not bypass the registry with an alternate context`);
}

const quickjs = fs.readFileSync(path.join(root, adapterFiles[0]), "utf8");
assert.match(quickjs, /JS_NewClassID/, "QuickJS adapter must allocate a JS class id");
assert.match(quickjs, /JS_SetOpaque/, "QuickJS adapter must store typed object data with JS_SetOpaque");
assert.match(quickjs, /JS_GetOpaque/, "QuickJS adapter must read typed object data with JS_GetOpaque");
assert.match(quickjs, /JS_NewCFunction/, "QuickJS adapter must register native C callbacks");
assert.match(
  quickjs,
  /variant_to_quickjs_value\s*\(\s*JSContext\s*\*\s*ctx\s*,\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*,\s*QuickJsVariantMaterializationScope\s*\*\s*materialization_scope\s*=\s*nullptr\s*\)/,
  "QuickJS adapter must pass registry and an optional live-wrapper materialization scope into Variant conversion",
);
assert.match(quickjs, /typed_method_packed_array_kind\s*\([\s\S]*?quickjs_value_to_typed_descriptor\s*\([^;]*expected_kind\)/, "QuickJS method conversion must be driven by generated PackedArray target signatures.");
assert.match(quickjs, /expected_kind != GodotTSXPackedArrayKind::NONE && JS_IsArray\(payload\)[\s\S]*?quickjs_array_to_packed_snapshot\(ctx, payload, expected_kind/, "QuickJS must only reinterpret ordinary arrays when the generated target kind is known.");
assert.match(quickjs, /typed_property_packed_array_kind\s*\([\s\S]*?quickjs_value_to_live_packed_property\([^;]*expected_kind/, "QuickJS PackedArray property setters must use the generated live-only converter.");
assert.match(
  quickjs,
  /dispose_quickjs_typed_godot_bindings\s*\(\s*JSRuntime\s*\*\s*runtime\s*,\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "QuickJS adapter must expose runtime-aware cleanup",
);
assert.match(quickjs, /g_quickjs_registered_runtimes\.erase/, "QuickJS cleanup must remove registered runtime cache entries");
assert.match(quickjs, /g_quickjs_bootstrapped_registries\.erase/, "QuickJS cleanup must remove bootstrapped registry cache entries");

const v8 = fs.readFileSync(path.join(root, adapterFiles[1]), "utf8");
assert.match(v8, /InternalField/, "V8 adapter must use internal fields for native object data");
assert.match(v8, /FunctionTemplate/, "V8 adapter must register native callbacks via FunctionTemplate");
assert.match(v8, /SetAlignedPointerInInternalField/, "V8 adapter must store typed object data in internal fields");
assert.match(
  v8,
  /variant_to_v8_value\s*\(\s*v8::Isolate\s*\*\s*isolate\s*,\s*v8::Local<v8::Context>\s+context\s*,\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*,\s*V8VariantMaterializationScope\s*\*\s*materialization_scope\s*=\s*nullptr\s*\)/,
  "V8 adapter must pass registry and an optional live-wrapper materialization scope into Variant conversion",
);
assert.match(
  v8,
  /godottsx_packed_array_kind_at\s*\(\s*method_data\.packed_array_signature\s*,[\s\S]*?snapshot_v8_typed_call_argument\s*\([\s\S]*?expected_kind/,
  "V8 method conversion must consume the generated PackedArray signature from stable callback metadata.",
);
assert.match(v8, /expected_kind != GodotTSXPackedArrayKind::NONE && payload->IsArray\(\)[\s\S]*?v8_array_to_packed_snapshot\([\s\S]*?expected_kind/, "V8 must only reinterpret ordinary arrays when the generated target kind is known.");
assert.match(
  v8,
  /dispatch_snapshot\.properties\[index\]\.packed_array_kind[\s\S]*?v8_value_to_live_packed_property\([^;]*expected_kind/,
  "V8 PackedArray property setters must use stable dispatch metadata and the generated live-only converter.",
);
assert.match(
  v8,
  /dispose_v8_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*,\s*V8TypedObjectArena\s*\*\s*typed_object_arena\s*\)/,
  "V8 adapter must expose arena-aware cleanup",
);
assert.doesNotMatch(v8, /g_v8_owned_opaques\.erase/, "V8 cleanup must not free opaques still referenced by V8 JS objects");
assert.match(v8, /teardown_v8_typed_object_arena\(typed_object_arena\)/, "V8 cleanup must teardown the Runtime-private arena");
assert.match(v8, /invalidate_v8_function_callables\(registry\)/, "V8 cleanup must invalidate registry-owned callbacks");

const jsc = fs.readFileSync(path.join(root, adapterFiles[2]), "utf8");
assert.match(jsc, /Private/, "JavaScriptCore adapter must use private object data");
assert.match(jsc, /JSObjectSetPrivate/, "JavaScriptCore adapter must store typed object data with JSObjectSetPrivate");
assert.match(jsc, /JSObjectGetPrivate/, "JavaScriptCore adapter must read typed object data with JSObjectGetPrivate");
assert.match(jsc, /JSClassDefinition/, "JavaScriptCore adapter must define JS classes for typed objects");
assert.match(
  jsc,
  /variant_to_jsc_value\s*\(\s*JSContextRef\s+context\s*,\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*\)/,
  "JavaScriptCore adapter must pass registry into Variant conversion",
);
assert.match(
  jsc,
  /JSObjectSetProperty\s*\(\s*ctx\s*,\s*object\s*,\s*call_name/,
  "JavaScriptCore wrapped objects must install an instance call method",
);
assert.match(
  jsc,
  /dispose_javascriptcore_typed_godot_bindings\s*\(\s*GodotTSXTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "JavaScriptCore adapter must expose cleanup",
);
assert.match(jsc, /g_jsc_bootstrapped_registries\.erase/, "JavaScriptCore cleanup must remove bootstrapped registry cache entries");

const runtimeSources = fs.readFileSync(path.join(root, "native/godottsx_runtime/build/scons/runtime_sources.py"), "utf8");
for (const file of adapterFiles) {
  const source = file.replace("native/godottsx_runtime/", "");
  assert.match(runtimeSources, new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `runtime_sources.py must include ${source}`);
}

console.log("Native JS engine typed callbacks regression passed.");
