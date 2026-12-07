"use strict";

// Check the migration against the byte-preserved, qualified c88a algorithms.
// Runtime execution tests remain the oracle for the new binding integration.
const fs = require("node:fs"), path = require("node:path"), cp = require("node:child_process");
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const root = path.resolve(__dirname, "..");
const base = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01");
const hash = bytes => crypto.createHash("sha256").update(bytes).digest("hex");
const read = name => fs.readFileSync(path.join(root, name), "utf8").replace(/\r/g, "");
const python = path.join(root, ".tools/py-scons/Scripts/python.exe");
const extracted = cp.spawnSync(python, ["-c", "import zipfile,json,base64,sys; z=zipfile.ZipFile(sys.argv[1]); print(json.dumps({n:base64.b64encode(z.read(n)).decode() for n in z.namelist()}))", path.join(base, "before-source.zip")], {
  cwd: root, encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 16 * 1024 * 1024,
});
assert.equal(extracted.status, 0, extracted.stderr);
const files = JSON.parse(extracted.stdout), manifest = JSON.parse(fs.readFileSync(path.join(base, "before-source.json"), "utf8").replace(/^\uFEFF/, ""));
for (const item of manifest) assert.equal(hash(Buffer.from(files[item.path], "base64")), item.sha256, item.path);
const before = name => Buffer.from(files[name], "base64").toString("utf8").replace(/\r/g, "");
const replaceOne = (text, from, to) => {assert.equal(text.split(from).length, 2, from); return text.replace(from, to);};
const baselineRead = cp.spawnSync(python, ["-c",
  "import zipfile,sys; z=zipfile.ZipFile(sys.argv[1]); print(z.read('.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json').decode())",
  path.join(base, "c88a-baseline.zip")], {cwd: root, encoding: "utf8", windowsHide: true, timeout: 30000, maxBuffer: 2 * 1024 * 1024});
assert.equal(baselineRead.status, 0, baselineRead.stderr);
const qualified = JSON.parse(baselineRead.stdout);
assert.equal(qualified.artifactSha256, "c88a600606e208cdfd1516a94fd991151c632632309bacfc65ffa0fd50e0cc49");
const migrationFiles = new Set(manifest.map(item => item.path));
let unchangedNativeFiles = 0;
for (const item of qualified.sources) {
  if (migrationFiles.has(item.path)) {
    assert.equal(hash(Buffer.from(files[item.path], "base64")), item.sha256, "改造前源码必须来自合格 c88a：" + item.path);
  } else {
    assert.equal(hash(fs.readFileSync(path.join(root, item.path))), item.sha256, "迁移范围外的原 Runtime 文件必须保持：" + item.path);
    unchangedNativeFiles++;
  }
}

const arena = "native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp";
const bindings = "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp";
for (const file of [arena, bindings]) {
  let current = read(file);
  if (file === bindings) {
    current = replaceOne(current, '    v8::Global<v8::Function> factory_source_global;\n    int factory_invocation_count = 0;',
      '    v8::Global<v8::Function> factory_source_global;');
    current = replaceOne(current, '      if (callableFactoryInstalled) {\n        v8::Local<v8::Function> factory_source_function;',
      '      if (callableFactoryInstalled) {\n        int factory_invocation_count = 0;\n        v8::Local<v8::Function> factory_source_function;');
    const fixtureFix = '    // These Globals belong to the probe, not the Runtime. Release them while\n' +
      '    // their Isolate still exists; scope-exit after dispose() would use freed V8\n' +
      '    // handle storage, even though all production Callable state is closed.\n' +
      '    old_namespace_global.Reset();\n    old_factory_global.Reset();\n    factory_source_global.Reset();\n';
    assert.ok(current.includes(fixtureFix + '    runtime.dispose();'), '自检持久句柄必须早于 Isolate 销毁释放');
    current = replaceOne(current, fixtureFix, '');
  }
  assert.equal(replaceOne(current, "GODOTTSX_LIFETIME_BACKEND_NAME", '"engine-object-host-v1"'), before(file),
    "仅允许部署标签和已定位的自检生命周期修复，原生产算法必须保持：" + file);
}

function functionBody(text, name) {
  const at = text.indexOf(name + "("); assert.ok(at >= 0, name);
  const begin = text.indexOf("{", at); let depth = 1, end = begin + 1;
  // These selected C++ functions contain no braces inside strings/comments.
  for (; depth > 0 && end < text.length; end++) {
    if (text[end] === "{") depth++; else if (text[end] === "}") depth--;
  }
  assert.equal(depth, 0); return text.slice(begin, end);
}
const oldTyped = read("native/godottsx_engine_typed_host/engine_typed_host.cpp");
const typed = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const unchangedGuards = ["method_matches_signature", "type_constraint_is_empty",
  "typed_value_kind_matches_property", "typed_object_class_matches", "method_matches_descriptor"];
for (const name of unchangedGuards) assert.equal(functionBody(typed, name), functionBody(oldTyped, name), name);
assert.equal(functionBody(typed, "call_raw_ptrcall_with_binding_state"), functionBody(oldTyped, "call_raw_ptrcall_with_binding_state"));
assert.match(typed, /public_method_hash\(info\) != expected_hash\) return nullptr/);
assert.match(typed, /object_method_bind_ptrcall\(binding, object, arguments, result\)/);
assert.doesNotMatch(typed, /#include "core\//);
const object = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
assert.doesNotMatch(object, /#include "core\/|ObjectDB::|GDExtension::register_interface_function/);
assert.match(object, /object, binding_library, create \? &binding_callbacks : nullptr/);
assert.match(object, /binding->records\.erase\(it\);[\s\S]*?notify_free\(session, object, expected\)/);
assert.match(object, /session->callbacks_in_flight\.fetch_add\(1, std::memory_order_acq_rel\)/);
assert.match(object, /session->live_bindings\.load\(std::memory_order_acquire\) != 0/);
assert.match(object, /session->callbacks_in_flight\.load\(std::memory_order_acquire\) != 0/);
assert.match(object, /ClassDBSingleton::get_singleton\(\)->instantiate\(resolved->class_name\)/);
for (const field of ["major", "minor", "patch"])
  assert.ok(object.includes("gdextension_interface::godot_version." + field), "版本准入必须读取实际官方引擎版本");
assert.doesNotMatch(functionBody(object, "construct_attached"), /init_ref/);

for (const [file, local] of [["object", "godottsx_public_object_api"], ["typed", "godottsx_public_typed_api"]]) {
  const client = read(`native/godottsx_runtime/core/godottsx_engine_${file}_host_client.cpp`);
  const start = client.indexOf("#if GODOTTSX_PUBLIC_GDEXTENSION");
  assert.ok(start >= 0);
  const selected = client.slice(start, client.indexOf("#else", start));
  assert.ok(selected.includes(local + "()")); assert.ok(!selected.includes("get_proc_address"));
}
const source = read("native/godottsx_runtime/build/scons/runtime_sources.py");
assert.match(source, /if str\(platform_name\) == "windows" else \[\]/);
const receipt = {passed: true, baseline: "c88a", productionArenaAndCallBodiesUnchangedExceptDeploymentLabel: true,
  callableProbeGlobalsReleasedBeforeIsolate: true, callableProbeCallbackDataLifetimeFixed: true,
  unchangedNativeFiles, qualifiedBaselineSourcesVerified: qualified.sources.length,
  originalTypedAdmissionGuardsEqual: unchangedGuards.length, fusedSafetyBodyEqual: true,
  publicProviderSelectedWithoutEnginePrivateLookup: true, formalBenchmark: false,
  runtimeIntegrationVerifiedByThisSourceCheck: false};
fs.writeFileSync(path.join(base, "migration-source-regression.json"), JSON.stringify(receipt, null, 2) + "\n");
console.log(JSON.stringify(receipt));
