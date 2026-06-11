const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeDir = path.join(root, "native", "jsbradge_runtime");
const sconstruct = fs.readFileSync(path.join(nativeDir, "SConstruct"), "utf8");
const runtimeSources = fs.readFileSync(path.join(nativeDir, "build", "scons", "runtime_sources.py"), "utf8");
const backendHeader = fs.readFileSync(path.join(nativeDir, "include", "jsbradge", "native_js_runtime_backend.h"), "utf8");
const quickjsHeader = fs.readFileSync(path.join(nativeDir, "backends", "quickjs", "quickjs_runtime.h"), "utf8");
const quickjsSource = fs.readFileSync(path.join(nativeDir, "backends", "quickjs", "quickjs_runtime.cpp"), "utf8");
const runtimeHeader = fs.readFileSync(path.join(nativeDir, "core", "jsbradge_runtime.h"), "utf8");
const runtimeSource = fs.readFileSync(path.join(nativeDir, "core", "jsbradge_runtime.cpp"), "utf8");

assert.match(sconstruct, /get_runtime_sources/);
assert.match(runtimeSources, /third_party\/quickjs-ng/);
assert.match(runtimeSources, /quickjs\.c/);
assert.match(runtimeSources, /backends\/quickjs\/quickjs_runtime\.cpp/);
assert.match(backendHeader, /class NativeJsRuntimeBackend/);
assert.match(backendHeader, /virtual bool initialize\(\) = 0/);
assert.match(backendHeader, /virtual Dictionary call_function/);
assert.match(backendHeader, /virtual Dictionary get_memory_usage\(\) const = 0/);
assert.match(quickjsHeader, /#include "jsbradge\/native_js_runtime_backend.h"/);
assert.match(quickjsHeader, /class QuickJsRuntime : public NativeJsRuntimeBackend/);
assert.match(quickjsHeader, /JSRuntime \*runtime/);
assert.match(quickjsHeader, /JSContext \*context/);
assert.match(quickjsSource, /JS_NewRuntime/);
assert.match(quickjsSource, /JS_NewContext/);
assert.match(quickjsSource, /JS_Eval/);
assert.match(quickjsSource, /JS_FreeRuntime/);
assert.match(runtimeHeader, /NativeJsRuntimeBackend \*active_runtime_backend/);
assert.match(runtimeHeader, /NativeJsRuntimeBackend &runtime_backend\(\)/);
assert.match(runtimeSource, /runtime_backend\(\)\.initialize/);
assert.match(runtimeSource, /runtime_backend\(\)\.evaluate/);
assert.doesNotMatch(runtimeSource, /quickjs\.initialize/);
assert.doesNotMatch(runtimeSource, /quickjs\.evaluate/);

console.log("Native QuickJS runtime regression passed.");
