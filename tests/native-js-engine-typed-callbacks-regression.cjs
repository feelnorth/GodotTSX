const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const adapterFiles = [
  "native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp",
  "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp",
];

const backendHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/include/jsbradge/native_js_runtime_backend.h"), "utf8");
assert.match(backendHeader, /class\s+JsBradgeTypedBindingRegistry\s*;/, "NativeJsRuntimeBackend must forward declare the typed binding registry");
assert.match(
  backendHeader,
  /install_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "NativeJsRuntimeBackend must expose install_typed_godot_bindings",
);
assert.match(
  backendHeader,
  /dispose_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "NativeJsRuntimeBackend must expose dispose_typed_godot_bindings",
);

const runtimeHeader = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.h"), "utf8");
assert.match(
  runtimeHeader,
  /JsBradgeTypedBindingRegistry\s+typed_binding_registry\s*;/,
  "JsBradgeRuntime must own a typed binding registry",
);

const runtimeCpp = fs.readFileSync(path.join(root, "native/jsbradge_runtime/core/jsbradge_runtime.cpp"), "utf8");
assert.doesNotMatch(
  runtimeCpp,
  /JsBradgeRuntime::~JsBradgeRuntime\(\)\s*=\s*default\s*;/,
  "JsBradgeRuntime destructor must not be defaulted because typed cleanup must run on Godot node destruction",
);
assert.match(
  runtimeCpp,
  /JsBradgeRuntime::~JsBradgeRuntime\(\)\s*\{[\s\S]*?(dispose_runtime|dispose_typed_bindings_if_installed)\s*\(/,
  "JsBradgeRuntime destructor must dispose typed bindings when dispose_runtime was not called explicitly",
);
assert.match(
  runtimeCpp,
  /runtime_backend\(\)\.install_typed_godot_bindings\(&typed_binding_registry\)/,
  "JsBradgeRuntime must install typed bindings after backend initialize succeeds",
);
assert.match(
  runtimeCpp,
  /runtime_backend\(\)\.dispose_typed_godot_bindings\(&typed_binding_registry\)/,
  "JsBradgeRuntime must dispose typed bindings before backend dispose",
);

const runtimeFiles = [
  {
    label: "QuickJS runtime",
    path: "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.cpp",
    header: "native/jsbradge_runtime/backends/quickjs/quickjs_runtime.h",
    className: "QuickJsRuntime",
    registerPattern: /register_typed_godot_bindings\s*\(\s*context\s*,\s*registry\s*\)/,
    disposePattern: /dispose_quickjs_typed_godot_bindings\s*\(\s*runtime\s*,\s*registry\s*\)/,
  },
  {
    label: "V8 runtime",
    path: "native/jsbradge_runtime/backends/v8/v8_runtime.cpp",
    header: "native/jsbradge_runtime/backends/v8/v8_runtime.h",
    className: "V8Runtime",
    registerPattern: /register_typed_godot_bindings\s*\(\s*isolate\s*,\s*&local_context\s*,\s*registry\s*\)/,
    disposePattern: /dispose_v8_typed_godot_bindings\s*\(\s*registry\s*\)/,
  },
  {
    label: "JavaScriptCore runtime",
    path: "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_runtime.cpp",
    header: "native/jsbradge_runtime/backends/javascriptcore/javascriptcore_runtime.h",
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
    /install_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)\s+override/,
    `${runtimeFile.label} header must override install_typed_godot_bindings`,
  );
  assert.match(
    header,
    /dispose_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)\s+override/,
    `${runtimeFile.label} header must override dispose_typed_godot_bindings`,
  );
  assert.match(
    source,
    new RegExp(`void\\s+${runtimeFile.className}::install_typed_godot_bindings\\s*\\(\\s*JsBradgeTypedBindingRegistry\\s*\\*\\s*registry\\s*\\)`),
    `${runtimeFile.label} must implement install_typed_godot_bindings`,
  );
  assert.match(source, runtimeFile.registerPattern, `${runtimeFile.label} install must register adapter typed bindings`);
  assert.match(
    source,
    new RegExp(`void\\s+${runtimeFile.className}::dispose_typed_godot_bindings\\s*\\(\\s*JsBradgeTypedBindingRegistry\\s*\\*\\s*registry\\s*\\)`),
    `${runtimeFile.label} must implement dispose_typed_godot_bindings`,
  );
  assert.match(source, runtimeFile.disposePattern, `${runtimeFile.label} dispose must call adapter typed binding cleanup`);
}

for (const file of adapterFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.match(text, /JsBradgeTypedBindingRegistry/, `${file} must use the typed binding registry`);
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
  assert.doesNotMatch(text, /papi\.object\.call/, `${file} must not call the PAPI object fallback`);
  assert.doesNotMatch(text, /papi\.object/, `${file} must not use the PAPI object hot path`);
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
  /variant_to_quickjs_value\s*\(\s*JSContext\s*\*\s*ctx\s*,\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*\)/,
  "QuickJS adapter must pass registry into Variant conversion",
);
assert.match(
  quickjs,
  /dispose_quickjs_typed_godot_bindings\s*\(\s*JSRuntime\s*\*\s*runtime\s*,\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)/,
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
  /variant_to_v8_value\s*\(\s*v8::Isolate\s*\*\s*isolate\s*,\s*v8::Local<v8::Context>\s+context\s*,\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*\)/,
  "V8 adapter must pass registry into Variant conversion",
);
assert.match(
  v8,
  /dispose_v8_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "V8 adapter must expose cleanup",
);
assert.doesNotMatch(v8, /g_v8_owned_opaques\.erase/, "V8 cleanup must not free opaques still referenced by V8 JS objects");
assert.match(v8, /opaque->registry\s*=\s*nullptr/, "V8 cleanup must poison matching opaques by clearing registry");
assert.match(v8, /opaque->object_handle\s*=\s*0/, "V8 cleanup must poison matching opaques by clearing object handle");
assert.match(v8, /g_v8_bootstrapped_registries\.erase/, "V8 cleanup must remove bootstrapped registry cache entries");

const jsc = fs.readFileSync(path.join(root, adapterFiles[2]), "utf8");
assert.match(jsc, /Private/, "JavaScriptCore adapter must use private object data");
assert.match(jsc, /JSObjectSetPrivate/, "JavaScriptCore adapter must store typed object data with JSObjectSetPrivate");
assert.match(jsc, /JSObjectGetPrivate/, "JavaScriptCore adapter must read typed object data with JSObjectGetPrivate");
assert.match(jsc, /JSClassDefinition/, "JavaScriptCore adapter must define JS classes for typed objects");
assert.match(
  jsc,
  /variant_to_jsc_value\s*\(\s*JSContextRef\s+context\s*,\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*,\s*const\s+Variant\s*&\s*value\s*\)/,
  "JavaScriptCore adapter must pass registry into Variant conversion",
);
assert.match(
  jsc,
  /JSObjectSetProperty\s*\(\s*ctx\s*,\s*object\s*,\s*call_name/,
  "JavaScriptCore wrapped objects must install an instance call method",
);
assert.match(
  jsc,
  /dispose_javascriptcore_typed_godot_bindings\s*\(\s*JsBradgeTypedBindingRegistry\s*\*\s*registry\s*\)/,
  "JavaScriptCore adapter must expose cleanup",
);
assert.match(jsc, /g_jsc_bootstrapped_registries\.erase/, "JavaScriptCore cleanup must remove bootstrapped registry cache entries");

const runtimeSources = fs.readFileSync(path.join(root, "native/jsbradge_runtime/build/scons/runtime_sources.py"), "utf8");
for (const file of adapterFiles) {
  const source = file.replace("native/jsbradge_runtime/", "");
  assert.match(runtimeSources, new RegExp(source.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `runtime_sources.py must include ${source}`);
}

const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
assert.equal(
  packageJson.scripts["test:native-js-engine-typed-callbacks"],
  "node tests/native-js-engine-typed-callbacks-regression.cjs",
  "package.json must expose the exact native JS engine typed callback regression script",
);

console.log("Native JS engine typed callbacks regression passed.");
