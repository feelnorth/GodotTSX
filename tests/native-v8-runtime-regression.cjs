#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeDir = path.join(root, "native", "jsbradge_runtime");
const header = read("backends/v8/v8_runtime.h");
const source = read("backends/v8/v8_runtime.cpp");
const typedBindingsSource = read("backends/v8/v8_typed_bindings.cpp");
const runtimeHeader = read("core/jsbradge_runtime.h");
const runtimeSource = read("core/jsbradge_runtime.cpp");
const sconstruct = fs.readFileSync(path.join(runtimeDir, "SConstruct"), "utf8");
const v8Backend = fs.readFileSync(path.join(runtimeDir, "build", "scons", "v8_backend.py"), "utf8");
const outputPaths = fs.readFileSync(path.join(runtimeDir, "build", "scons", "output_paths.py"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(packageJson.scripts["test:native-v8-runtime"], "node tests/native-v8-runtime-regression.cjs");

assert.match(header, /class V8Runtime : public NativeJsRuntimeBackend/);
assert.match(header, /Dictionary get_backend_descriptor\(\) const override/);
assert.match(header, /String evaluate\(const String &source, const String &filename\) override/);
assert.match(header, /Dictionary call_function\(const String &function_name, const Dictionary &payload\) override/);
assert.match(header, /Dictionary set_global_json\(const String &name, const Dictionary &value\) override/);

assert.match(source, /#if defined\(JSBRADGE_WITH_V8\)/);
assert.match(source, /#include <v8\.h>/);
assert.match(source, /#include <libplatform\/libplatform\.h>/);
assert.match(source, /#include <v8-inspector\.h>/);
assert.match(source, /v8::platform::NewDefaultPlatform/);
assert.match(source, /v8::V8::InitializePlatform/);
assert.match(source, /v8::V8::Initialize\(\)/);
assert.match(source, /JSBRADGE_V8_MAX_OLD_SPACE_MB/);
assert.match(source, /default_v8_max_old_space_mb/);
assert.match(source, /--max_old_space_size=/);
assert.match(source, /ensure_v8_platform_initialized\(\)/);
assert.match(source, /ensure_v8_platform_initialized\(\)[\s\S]*v8::Isolate::New/);
assert.match(source, /v8::Isolate::New/);
assert.match(source, /v8::Script::Compile/);
assert.match(source, /As<v8::Function>\(\)->Call/);
assert.match(source, /v8_inspector::V8Inspector::create/);
assert.match(source, /#if V8_MAJOR_VERSION >= 10[\s\S]*v8_inspector::V8Inspector::kFullyTrusted[\s\S]*#else[\s\S]*->connect\(1,\s*static_cast<V8InspectorChannelBridge \*>\(inspector_channel\),\s*state\)[\s\S]*#endif/);
assert.match(source, /Debugger\.enable/);
assert.match(source, /Debugger\.setBreakpointByUrl/);
assert.match(source, /Debugger\.paused/);
assert.match(source, /Debugger\.stepOver/);
assert.doesNotMatch(source, /v8_debug_hook_unavailable/);
assert.doesNotMatch(source, /V8 inspector\/debug hook is not wired yet/);
assert.match(source, /V8Runtime::get_backend_descriptor\(\) const/);
assert.match(source, /commercialSelectable/);
assert.match(source, /#if defined\(JSBRADGE_WITH_V8\)[\s\S]*descriptor\["commercialSelectable"\] = true;[\s\S]*#else[\s\S]*descriptor\["commercialSelectable"\] = false;/);
assert.match(source, /descriptor\["dependencyStatus"\] = "present"/);
assert.match(source, /descriptor\["dependencyStatus"\] = "missing"/);
assert.match(source, /test:native-v8-runtime/);
assert.match(source, /v8_runtime_dependency_missing/);
assert.doesNotMatch(source, /QuickJsRuntime|quickjs-ng|UnsupportedNativeRuntimeBackend/);

assert.doesNotMatch(
  typedBindingsSource,
  /\.Holder\(\)/,
  "Puerts V8 13.6 headers no longer expose FunctionCallbackInfo::Holder(); typed callbacks must use args.This().",
);
assert.match(
  typedBindingsSource,
  /args\.This\(\)/,
  "V8 typed callbacks must read opaque internal fields from the receiver object through args.This().",
);

assert.match(runtimeHeader, /#include "v8_runtime.h"/);
assert.match(runtimeHeader, /V8Runtime v8_backend/);
assert.match(runtimeSource, /return &v8_backend/);
assert.match(runtimeSource, /backend_selection_error = "";\s*return &v8_backend/);
assert.doesNotMatch(runtimeSource, /v8_backend\.get_error_code\(\)/);
assert.match(runtimeSource, /test:native-v8-runtime/);

assert.match(sconstruct, /configure_v8\(env, ARGUMENTS, platform_name, arch_name\)/);
assert.match(v8Backend, /v8_include_dir/);
assert.match(v8Backend, /v8_lib_dir/);
assert.match(v8Backend, /v8_libs/);
assert.match(v8Backend, /v8_backend_root/);
assert.match(v8Backend, /JSBRADGE_V8_BACKEND_ROOT/);
assert.match(v8Backend, /Inc/);
assert.match(v8Backend, /Lib/);
assert.match(v8Backend, /Win64/);
assert.match(v8Backend, /arm64-v8a/);
assert.match(v8Backend, /wee8/);
assert.match(v8Backend, /V8_136_OR_NEWER/);
assert.match(v8Backend, /JSBRADGE_WITH_V8/);
assert.match(v8Backend, /CPPDEFINES/);
assert.match(v8Backend, /LIBPATH/);
assert.match(v8Backend, /LIBS/);
assert.match(sconstruct, /runtime_variant/);
assert.match(outputPaths, /configuration_dir/);
assert.match(outputPaths, /variant = str\(runtime_variant or ""\)\.strip\(\)/);
assert.match(
  outputPaths,
  /return configuration \+ \("-" \+ variant if variant else ""\)/,
  "output_paths.py must support isolated runtime variant output directories for V8 builds.",
);

console.log("Native V8 runtime regression passed.");

function read(relativePath) {
  const filePath = path.join(runtimeDir, relativePath);
  assert.ok(fs.existsSync(filePath), `missing V8 runtime file: ${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}
