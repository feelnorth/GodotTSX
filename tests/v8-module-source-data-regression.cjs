"use strict";
// 当前源码模块数据通道与只读快照验证；保留全部结构契约与破坏反例。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const root = path.resolve(__dirname, "..");
const norm = (s) => s.replace(/\r/gu, "");
const trackedPaths = [
  "include/godottsx/native_js_runtime_backend.h",
  "core/godottsx_runtime.h",
  "core/godottsx_runtime.cpp",
  "backends/v8/v8_runtime.h",
  "backends/v8/v8_runtime.cpp",
];

function verify(sources) {
  if (!sources) {
    sources = Object.fromEntries(
      trackedPaths.map((p) => [
        p,
        norm(fs.readFileSync(path.join(root, "native/godottsx_runtime", p), "utf8")),
      ]),
    );
  }
  require("./v8-module-source-read-regression.cjs").verify(
    sources["core/godottsx_runtime.cpp"],
  );
  const b = "backends/v8/v8_runtime.cpp";
  const c = "core/godottsx_runtime.cpp";
  assert.equal(
    sources[c].split(
      "Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(",
    ).length,
    2,
    "唯一模块调用必须接入数据通道",
  );
  for (const [p, marker] of [
    ["core/godottsx_runtime.h", "  Dictionary set_runtime_module_sources_at_safepoint("],
    ["backends/v8/v8_runtime.h", "  Dictionary set_module_sources("],
    ["include/godottsx/native_js_runtime_backend.h", "  virtual Dictionary set_module_sources("],
  ]) {
    assert.equal(sources[p].split(marker).length, 2, p + "声明必须存在且唯一");
  }
  const body = definition(sources[b], "Dictionary V8Runtime::set_module_sources(");
  assert.equal(
    body.split("if (!drain_pending_jobs()) return last_error.duplicate(true);").length,
    3,
    "set_module_sources must drain pending jobs before and after installation",
  );
  assert.equal(
    body.split("if (try_catch.HasCaught()) { properties_ok = false; break; }").length,
    3,
    "set_module_sources must check TryCatch after key and string value materialization",
  );
  for (const part of [
    "#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED",
    "keys.sort();",
    '"globalThis[name] = sources; return ({ ok: true });"',
    "ScopedV8JsTurn turn_scope(typed_object_arena);\n    v8::Local<v8::Object> sources",
    'if (key == "__proto__") continue;',
    "const auto previous = texts.find(data);",
    "previous != texts.end() && previous->second.first == length",
    "static_cast<int>(length)).ToLocal(&text)",
    "sources->CreateDataProperty(",
    "evaluation_count += 1;\n  const String text",
  ]) {
    assert.ok(body.includes(part), "set_module_sources missing: " + part);
  }
  const immutable = definition(sources[c], "bool has_immutable_bundle_source_bytes(");
  const clone = definition(sources[c], "Dictionary duplicate_bundle_source_image(");
  for (const part of [
    "#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8",
    'String(image.get("moduleSourcesEncoding", "")) != "utf8"',
    "Variant::PACKED_BYTE_ARRAY",
  ]) {
    assert.ok(immutable.includes(part), "has_immutable_bundle_source_bytes missing: " + part);
  }
  for (const part of [
    "if (!has_immutable_bundle_source_bytes(image)) return image.duplicate(true);",
    "metadata = metadata.duplicate(true);",
    'Dictionary(image["moduleSources"]).duplicate(false)',
  ]) {
    assert.ok(clone.includes(part), "duplicate_bundle_source_image missing: " + part);
  }
  assert.equal(
    (sources[c].match(/duplicate_bundle_source_image\(/gu) || []).length,
    12,
    "定义与全部 11 处源码快照复制点必须存在",
  );
  assert.doesNotMatch(
    sources[c],
    /duplicate_bundle_source_image\([^)]*\)\.duplicate\(/u,
    "快照复制结果不得再调用深复制",
  );
  assert.equal(
    sources[c].split(".duplicate(!has_immutable_bundle_source_bytes(source_image))").length,
    2,
    "实际安装不能再deep duplicate字节正文",
  );
  const safe = definition(
    sources[c],
    "Dictionary GodotTSXRuntime::set_runtime_module_sources_at_safepoint(",
  );
  assert.equal(
    safe.split("runtime_backend().set_module_sources(name, value)").length,
    2,
    "safepoint必须调用新模块操作",
  );
  const oldSafe = definition(
    sources[c],
    "Dictionary GodotTSXRuntime::set_runtime_global_json_at_safepoint(",
  );
  const tailMarker = "  const GodotTSXVariantCellError release_error =";
  assert.ok(safe.includes(tailMarker) && oldSafe.includes(tailMarker));
  assert.equal(
    safe.slice(safe.indexOf(tailMarker)),
    oldSafe.slice(oldSafe.indexOf(tailMarker)),
    "保留原VariantCell safepoint及错误优先级",
  );
  return { sources, body, immutable, clone };
}

function main({ compile = process.argv.includes("--compile") } = {}) {
  const checked = verify();
  const b = "backends/v8/v8_runtime.cpp";
  const c = "core/godottsx_runtime.cpp";
  const mutations = [
    [b, "&& GODOTTSX_V8_PUBLIC_TARGET", ""],
    [b, "&& GODOTTSX_NATIVE_CALL_SPEED", ""],
    [b, "keys.sort();", ""],
    [b, 'if (key == "__proto__") continue;', ""],
    [b, "sources->CreateDataProperty(", "sources->Set("],
    [b, "globalThis[name] = sources;", "this[name] = sources;"],
    [
      b,
      "ScopedV8JsTurn turn_scope(typed_object_arena);\n    v8::Local<v8::Object> sources",
      "v8::Local<v8::Object> sources",
    ],
    [b, "if (!drain_pending_jobs()) return last_error.duplicate(true);", ""],
    [b, "evaluation_count += 1;\n  const String text", "const String text"],
    [c, "runtime_backend().set_module_sources(name, value)", "runtime_backend().set_global_json(name, value)"],
    [
      c,
      "Dictionary module_sources_result = set_runtime_module_sources_at_safepoint(",
      "Dictionary module_sources_result = set_runtime_global_json_at_safepoint(",
    ],
    [c, "metadata = metadata.duplicate(true);", "metadata = metadata.duplicate(false);"],
    [
      c,
      'Dictionary(image["moduleSources"]).duplicate(false)',
      'Dictionary(image["moduleSources"]).duplicate(true)',
    ],
    [c, "previous_source_image);", "previous_source_image).duplicate(true);"],
    [c, "get_as_text().to_utf8_buffer()", "get_buffer(module_file->get_length())"],
    [b, "previous->second.first == length", "true"],
    [b, "texts.find(data)", "texts.end()"],
    [b, "static_cast<int>(length)).ToLocal(&text)", "-1).ToLocal(&text)"],
    [
      b,
      "try_catch.HasCaught()) { properties_ok = false; break; }",
      "false) { properties_ok = false; break; }",
    ],
  ];
  for (const [p, from, to] of mutations) {
    const target = p === b ? checked.body : checked.sources[p];
    assert.ok(target.includes(from), from);
    const nextFile =
      p === b
        ? checked.sources[b].replace(checked.body, checked.body.replace(from, to))
        : checked.sources[c].replace(from, to);
    assert.throws(
      () => verify({ ...checked.sources, [p]: nextFile }),
      undefined,
      from,
    );
  }
  console.log(
    JSON.stringify({
      passed: true,
      files: 5,
      negativeControls: mutations.length,
      formalBenchmark: false,
    }),
  );
  if (compile) {
    require("./helpers/v8-module-source-data-fixture.cjs")(checked);
    require("./helpers/v8-module-source-snapshot-fixture.cjs")(checked);
  }
}

module.exports = { verify, take: definition, run: main };
if (require.main === module) main();
