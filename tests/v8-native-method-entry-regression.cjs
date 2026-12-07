"use strict";

// Catch missing/wrong callback registration, signature swaps and ownership swaps
// using real generator outputs and independent, hand-written method shapes.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const root = path.resolve(__dirname, "..");
const work = fs.mkdtempSync(path.join(root, ".generated-checks/v8-native-entry-"));
const methods = [
  { name: "first", hash: 1, return_value: { type: "int" } },
  { name: "second", hash: 2, return_value: { type: "int" } },
  { name: "get_child_count", hash: 3, arguments: [{ name: "internal", type: "bool", default_value: "false" }], return_value: { type: "int" } },
  { name: "get_object", hash: 4, return_value: { type: "Object" } },
  { name: "get_ref", hash: 5, return_value: { type: "Resource" } },
  { name: "set_vector", hash: 6, arguments: [{ name: "value", type: "Vector2" }] },
  { name: "container", hash: 7, arguments: [{ name: "value", type: "Array" }] },
  { name: "variadic", hash: 8, is_vararg: true },
];
const api = { header: { version_major: 4, version_minor: 6, version_patch: 0 },
  classes: [{ name: "Object", methods: [] }, { name: "RefCounted", inherits: "Object", is_refcounted: true, methods: [] },
    { name: "Resource", inherits: "RefCounted", is_refcounted: true, methods: [] },
    { name: "Node", inherits: "Object", methods }], builtin_classes: [], singletons: [] };
const exposure = { schemaVersion: 1, failClosed: true,
  generatedFromFullApiRegistry: true,
  typedFastPathMembers: methods.filter(m => !m.is_vararg).map(m => `Node.${m.name}`),
  classIds: { Object: 1000, RefCounted: 1001, Resource: 1002, Node: 1003 },
  methodIds: Object.fromEntries(methods.map((m, i) => [`Node.${m.name}`, 3000 + i])), propertyIds: {}, signalIds: {},
  classes: { Object: {}, RefCounted: {}, Resource: {}, Node: { methods: methods.map(m => m.name) } } };
fs.writeFileSync(path.join(work, "api.json"), JSON.stringify(api));
fs.writeFileSync(path.join(work, "exposure.json"), JSON.stringify(exposure));
const run = cp.spawnSync(process.execPath, ["tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
  path.join(work, "api.json"), path.join(work, "out"), path.join(work, "exposure.json"), "--native-only"],
{ cwd: root, encoding: "utf8", windowsHide: true });
assert.equal(run.status, 0, run.stdout + run.stderr);
const manifest = JSON.parse(fs.readFileSync(path.join(work, "out/godot-native-method-routes.manifest.json"), "utf8"));
const expected = new Map([
  [3000, ["int", "VALUE"]], [3001, ["int", "VALUE"]], [3002, ["int", "VALUE", "bool"]],
  [3003, ["object", "BORROWED_OBJECT"]], [3004, ["object", "PTRCALL_REF_TRANSFER"]], [3005, ["void", "VALUE", "vector2"]],
]);
assert.equal(manifest.v8Callbacks?.methodCount, 6, "Missing complete V8 callback mapping");
const source = fs.readFileSync(path.join(work, "out/godot_v8_native_method_entries.inc"), "utf8");
function mappings(text) {
  return new Map([...text.matchAll(/\{\(uint64_t\(1003u\) << 32\) \| (\d+)u, &v8_signature_native_method_call<([^>]+)>/g)]
    .map(m => [Number(m[1]), m[2].split(", ").map(x => x.replace("GODOTTSX_ENGINE_TYPED_VALUE_", "").replace("GodotTSXNativeReturnOwnership::", "")).map((x, i) => i === 1 ? x : x.toLowerCase())]));
}
assert.deepEqual(mappings(source), expected);
assert.notDeepEqual(mappings(source.replace("3003u, &v8_signature_native_method_call<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, GodotTSXNativeReturnOwnership::BORROWED_OBJECT>",
  "3003u, &v8_signature_native_method_call<GODOTTSX_ENGINE_TYPED_VALUE_OBJECT, GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER>")), expected);
assert.notDeepEqual(mappings(source.replace("3000u, &v8_signature_native_method_call<GODOTTSX_ENGINE_TYPED_VALUE_INT", "3000u, &v8_signature_native_method_call<GODOTTSX_ENGINE_TYPED_VALUE_BOOL")), expected);
assert.equal(manifest.routes.find(m => m.methodId === 3002).requiredArgumentCount, 0);
assert.equal(manifest.defaults[0].raw, "false");
assert.equal(manifest.routes.find(m => m.methodId === 3006).route, "container-transaction");
assert.equal(manifest.routes.find(m => m.methodId === 3007).route, "vararg-dynamic");
assert.ok(source.startsWith("#if GODOTTSX_NATIVE_CALL_SPEED\n"));
assert.ok(source.trimEnd().endsWith("#endif"));
// Execute the generated numeric lookup with the production signature matcher.
// The callback bodies are inert here; actual V8/Host behavior is tested by the
// Windows safety/binding-plan fixtures. No replacement matcher is used.
const settings = JSON.parse(fs.readFileSync(path.join(root,
  ".generated-checks/godotjs-shared-v8-module/GodotJS/godottsx-v8-build-settings.json"), "utf8").replace(/^\uFEFF/, ""));
let installRoot = path.dirname(settings.compilerExecutable);
for (let i = 0; i < 7; ++i) installRoot = path.dirname(installRoot);
const vsDevCmd = path.join(installRoot, "Common7/Tools/VsDevCmd.bat");
const setup = cp.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/c", `call "${vsDevCmd}" -no_logo -arch=x64 -host_arch=x64 >nul && set`],
  { encoding: "utf8", windowsHide: true, windowsVerbatimArguments: true });
assert.equal(setup.status, 0, setup.stdout + setup.stderr);
const env = { ...process.env };
for (const line of setup.stdout.split(/\r?\n/)) {
  const at = line.indexOf("=");
  if (at > 0) env[line.slice(0, at)] = line.slice(at + 1);
}
require("./helpers/v8-native-supplied-frame-fixture.cjs")({ root, work, env, compiler: settings.compilerExecutable });
require("./helpers/v8-native-plan-admission-fixture.cjs")({ root, work, env, compiler: settings.compilerExecutable });
const unit = path.join(work, "lookup.cpp");
const specializationSource = fs.readFileSync(path.join(root,
  "native/godottsx_runtime/core/godottsx_native_method_specialization.h"), "utf8");
const matcherSource = specializationSource.slice(specializationSource.indexOf("template <uint32_t ReturnKind"),
  specializationSource.indexOf("  template <size_t Index")) + "};";
fs.writeFileSync(unit, `
#include "native/godottsx_runtime/core/godottsx_native_method_plan.h"
#include <array>
#include <cassert>
namespace v8 { using FunctionCallback = void (*)(); }
namespace godot {
constexpr size_t GODOTTSX_TYPED_MAX_ARGS = 16;
${matcherSource}
template <uint32_t R, GodotTSXNativeReturnOwnership O, uint32_t... A>
using V8NativeMethodSignature = GodotTSXNativeSpecializedSignature<R, O, A...>;
template <uint32_t R, GodotTSXNativeReturnOwnership O, uint32_t... A>
void v8_signature_native_method_call() {}
GodotTSXNativeTypeSpec bool_arg{GODOTTSX_ENGINE_TYPED_VALUE_BOOL, 0};
GodotTSXNativeTypeSpec vector_arg{GODOTTSX_ENGINE_TYPED_VALUE_VECTOR2, 0};
GodotTSXNativeSignaturePlan signatures[6];
GodotTSXNativeMethodSpec specs[6];
const GodotTSXNativeMethodSpec *find_generated_godot_native_method_spec(uint32_t cls, uint32_t method) {
  return cls == 1003 && method >= 3000 && method < 3006 ? &specs[method - 3000] : nullptr;
}
#include "out/godot_v8_native_method_entries.inc"
}
int main() {
  using namespace godot;
  for (int i = 0; i < 6; ++i) { specs[i].signature = &signatures[i];
    signatures[i].return_type.kind = GODOTTSX_ENGINE_TYPED_VALUE_INT; }
  signatures[2].argument_count = 1; signatures[2].arguments = &bool_arg;
  signatures[3].return_type.kind = signatures[4].return_type.kind = GODOTTSX_ENGINE_TYPED_VALUE_OBJECT;
  signatures[3].return_ownership = GodotTSXNativeReturnOwnership::BORROWED_OBJECT;
  signatures[4].return_ownership = GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER;
  signatures[5].return_type.kind = GODOTTSX_ENGINE_TYPED_VALUE_VOID;
  signatures[5].argument_count = 1; signatures[5].arguments = &vector_arg;
  for (uint32_t id = 3000; id < 3006; ++id) assert(generated_v8_native_method_callback(1003, id));
  assert(generated_v8_native_method_callback(1003, 3000) == generated_v8_native_method_callback(1003, 3001));
  assert(!generated_v8_native_method_callback(1003, 3006));
  assert(!generated_v8_native_method_callback(1004, 3000));
  signatures[3].return_ownership = GodotTSXNativeReturnOwnership::PTRCALL_REF_TRANSFER;
  assert(!generated_v8_native_method_callback(1003, 3003));
  signatures[2].arguments = &vector_arg;
  assert(!generated_v8_native_method_callback(1003, 3002));
  signatures[0].return_type.kind = GODOTTSX_ENGINE_TYPED_VALUE_BOOL;
  assert(!generated_v8_native_method_callback(1003, 3000));
}
`);
const exe = path.join(work, "lookup.exe");
const compiled = cp.spawnSync(settings.compilerExecutable, ["/nologo", "/std:c++20", "/Zc:__cplusplus", "/EHsc", "/utf-8",
  "/DGODOTTSX_NATIVE_CALL_SPEED=1", "/DGODOTTSX_ENABLE_TEST_PROBES=0", "/DGODOTTSX_WITH_V8", "/I" + root,
  "/I" + path.join(root, ".tools/godot-cpp/include"), "/I" + path.join(root, ".tools/godot-cpp/gen/include"),
  "/I" + path.join(root, ".tools/godot-cpp/gdextension"), unit, "/Fe:" + exe, "/Fo:" + path.join(work, "lookup.obj")],
{ cwd: work, encoding: "utf8", env, windowsHide: true });
assert.equal(compiled.status, 0, compiled.stdout + compiled.stderr);
const executed = cp.spawnSync(exe, [], { cwd: work, encoding: "utf8", windowsHide: true });
assert.equal(executed.status, 0, executed.stdout + executed.stderr);
// Verify every real native method maps to its complete shape; the separate
// native-slot generation regression independently derives routes from raw API.
const fullManifest = JSON.parse(fs.readFileSync(path.join(root, "native/godottsx_runtime/generated/godot-native-method-routes.manifest.json"), "utf8"));
const fullSource = fs.readFileSync(path.join(root, "native/godottsx_runtime/generated/godot_v8_native_method_entries.inc"), "utf8");
const fullRows = new Map([...fullSource.matchAll(/\{\(uint64_t\((\d+)u\) << 32\) \| (\d+)u, &(v8_signature_native_method_call|v8_required_object_native_method_call)<([^>]+)>/g)]
  .map(m => [`${m[1]}:${m[2]}`, { callback: m[3], tuple: m[4] }]));
assert.equal(fullRows.size, fullManifest.nativeMethodCount);
const signatures = new Map(fullManifest.signatures.map(s => [s.signatureId, s]));
for (const method of fullManifest.routes) {
  const key = `${method.classId}:${method.methodId}`;
  if (method.route !== "native-slots") { assert.ok(!fullRows.has(key)); continue; }
  const s = signatures.get(method.signatureId);
  assert.equal(fullRows.get(key).tuple, [`GODOTTSX_ENGINE_TYPED_VALUE_${s.returnType.kind.toUpperCase()}`,
    `GodotTSXNativeReturnOwnership::${s.returnOwnership}`, ...s.arguments.map(a => `GODOTTSX_ENGINE_TYPED_VALUE_${a.kind.toUpperCase()}`)].join(", "));
  if (fullRows.get(key).callback === "v8_required_object_native_method_call") {
    assert.equal(method.requiredArgumentCount, 1);
    assert.equal(s.returnType.kind, "void");
    assert.equal(s.returnOwnership, "VALUE");
    assert.equal(s.arguments[0].kind, "object");
    assert.ok(s.arguments.slice(1).every(a => ["bool", "int", "float", "vector2i", "rect2i"].includes(a.kind)));
  }
}
assert.equal(new Set([...fullRows.values()].map(r => `${r.callback}<${r.tuple}>`)).size, fullManifest.v8Callbacks.codeShapeCount);
console.log("V8 native callback fixture: 6 compiled lookups, shape/ownership mutation rejection; " + fullRows.size + " full mappings passed.");
