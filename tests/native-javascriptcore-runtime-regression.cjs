#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const runtimeDir = path.join(root, "native", "jsbradge_runtime");
const header = read("backends/javascriptcore/javascriptcore_runtime.h");
const source = read("backends/javascriptcore/javascriptcore_runtime.cpp");
const runtimeHeader = read("core/jsbradge_runtime.h");
const runtimeSource = read("core/jsbradge_runtime.cpp");
const sconstruct = fs.readFileSync(path.join(runtimeDir, "SConstruct"), "utf8");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

assert.equal(
  packageJson.scripts["test:native-javascriptcore-runtime"],
  "node tests/native-javascriptcore-runtime-regression.cjs",
);

assert.match(header, /class JavaScriptCoreRuntime : public NativeJsRuntimeBackend/);
assert.match(header, /Dictionary get_backend_descriptor\(\) const override/);
assert.match(header, /String evaluate\(const String &source, const String &filename\) override/);
assert.match(header, /Dictionary call_function\(const String &function_name, const Dictionary &payload\) override/);
assert.match(header, /Dictionary set_global_json\(const String &name, const Dictionary &value\) override/);

assert.match(source, /#if defined\(__APPLE__\)/);
assert.match(source, /#include <JavaScriptCore\/JavaScriptCore\.h>/);
assert.match(source, /JSGlobalContextCreate/);
assert.match(source, /JSGlobalContextSetInspectable/);
assert.match(source, /JSGlobalContextSetName/);
assert.match(source, /jsbradge-javascriptcore-inspector-debug-hook-v1/);
assert.match(source, /externalInspectorRequired/);
assert.match(source, /JSEvaluateScript/);
assert.match(source, /JSObjectCallAsFunction/);
assert.match(source, /JSGlobalContextRelease/);
assert.match(source, /JavaScriptCoreRuntime::get_backend_descriptor\(\) const/);
assert.match(source, /commercialSelectable/);
assert.match(source, /#if defined\(__APPLE__\)[\s\S]*descriptor\["commercialSelectable"\] = true;[\s\S]*#else[\s\S]*descriptor\["commercialSelectable"\] = false;/);
assert.match(source, /descriptor\["dependencyStatus"\] = "present"/);
assert.match(source, /descriptor\["dependencyStatus"\] = "missing"/);
assert.match(source, /test:native-javascriptcore-runtime/);
assert.doesNotMatch(source, /QuickJsRuntime|quickjs-ng|UnsupportedNativeRuntimeBackend/);
assert.doesNotMatch(source, /javascriptcore_debug_hook_unavailable/);
assert.doesNotMatch(source, /JavaScriptCore C API debug hook is not wired yet/);
assert.match(source, /javascriptcore_runtime_not_available_on_this_platform/);

assert.match(runtimeHeader, /#include "javascriptcore_runtime.h"/);
assert.match(runtimeHeader, /JavaScriptCoreRuntime javascriptcore_backend/);
assert.match(runtimeSource, /return &javascriptcore_backend/);
assert.match(runtimeSource, /backend_selection_error = "";\s*return &javascriptcore_backend/);
assert.doesNotMatch(runtimeSource, /javascriptcore_backend\.get_error_code\(\)/);
assert.match(runtimeSource, /test:native-javascriptcore-runtime/);
assert.match(sconstruct, /JavaScriptCore/);

console.log("Native JavaScriptCore runtime regression passed.");

function read(relativePath) {
  const filePath = path.join(runtimeDir, relativePath);
  assert.ok(fs.existsSync(filePath), `missing JavaScriptCore runtime file: ${relativePath}`);
  return fs.readFileSync(filePath, "utf8");
}
