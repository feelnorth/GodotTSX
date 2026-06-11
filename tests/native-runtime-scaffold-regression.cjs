const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const nativeDir = path.join(root, "native", "jsbradge_runtime");
const gdextensionPath = path.join(root, "godot-js-bridge-demo", "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension");

for (const relativePath of [
  "README.md",
  "SConstruct",
  "godot/register_types.cpp",
  "godot/register_types.h",
  "core/jsbradge_runtime.cpp",
  "core/jsbradge_runtime.h",
  "backends/quickjs/quickjs_runtime.cpp",
  "backends/quickjs/quickjs_runtime.h",
]) {
  assert.ok(fs.existsSync(path.join(nativeDir, relativePath)), `${relativePath} must exist`);
}

const runtimeHeader = fs.readFileSync(path.join(nativeDir, "core", "jsbradge_runtime.h"), "utf8");
assert.match(runtimeHeader, /class JsBradgeRuntime : public Node/);
assert.match(runtimeHeader, /load_bundle_manifest/);
assert.match(runtimeHeader, /dispatch_behaviour_event/);
assert.match(runtimeHeader, /get_runtime_snapshot/);

const sconstruct = fs.readFileSync(path.join(nativeDir, "SConstruct"), "utf8");
assert.match(sconstruct, /default_godot_cpp_dir/);
assert.match(sconstruct, /\.tools", "godot-cpp"/);
assert.match(sconstruct, /SConscript\(os\.path\.join\(godot_cpp_dir, "SConstruct"\)\)/);

const quickjsHeader = fs.readFileSync(path.join(nativeDir, "backends", "quickjs", "quickjs_runtime.h"), "utf8");
assert.match(quickjsHeader, /class QuickJsRuntime/);
assert.match(quickjsHeader, /initialize/);
assert.match(quickjsHeader, /evaluate/);

const gdextension = fs.readFileSync(gdextensionPath, "utf8");
assert.match(gdextension, /entry_symbol = "jsbradge_runtime_library_init"/);
assert.match(gdextension, /windows\.debug\.x86_64/);

console.log("Native runtime scaffold regression passed.");
