"use strict";
// 核对当前源码 callback 作用域责任；不弱化对象／错误／GC合同，不采集性能。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");

const root = path.resolve(__dirname, "..");
const file = "native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp";
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r/g, "");
const baseline = JSON.parse(read("tests/fixtures/v8-callback-handle-scope-baseline.json"));
const begin = "// Registered FunctionCallback scope adapter (BEGIN).";
const end = "// Registered FunctionCallback scope adapter (END).";
const expected = String.raw`#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
class V8FunctionCallbackHandleScope final {
 public:
  explicit V8FunctionCallbackHandleScope(
      const v8::FunctionCallbackInfo<v8::Value> &args) { (void)args; }
  V8FunctionCallbackHandleScope(const V8FunctionCallbackHandleScope &) = delete;
  V8FunctionCallbackHandleScope &operator=(const V8FunctionCallbackHandleScope &) = delete;
};
#else
class V8FunctionCallbackHandleScope final : private v8::HandleScope {
 public:
  explicit V8FunctionCallbackHandleScope(
      const v8::FunctionCallbackInfo<v8::Value> &args)
      : v8::HandleScope(args.GetIsolate()) {}
  V8FunctionCallbackHandleScope(const V8FunctionCallbackHandleScope &) = delete;
  V8FunctionCallbackHandleScope &operator=(const V8FunctionCallbackHandleScope &) = delete;
};
#endif`;

function scopeDefinition(source) {
  const a = source.indexOf(begin);
  const b = source.indexOf(end, a + begin.length);
  assert.ok(a >= 0 && b > a, "single private scope adapter");
  assert.equal(source.split(begin).length, 2);
  assert.equal(source.split(end).length, 2);
  return source.slice(a + begin.length, b).trim();
}

function body(source, name) {
  let start = -1;
  let at;
  do {
    start = source.indexOf(name + "(", start + 1);
    assert.ok(start >= 0, name);
    at = source.indexOf("{", start);
  } while (source.indexOf(";", start) >= 0 && source.indexOf(";", start) < at);
  let depth = 0;
  let quote = "";
  let comment = "";
  for (let i = at; i < source.length; ++i) {
    const c = source[i];
    const n = source[i + 1];
    if (comment === "line") {
      if (c === "\n") comment = "";
      continue;
    }
    if (comment === "block") {
      if (c === "*" && n === "/") {
        comment = "";
        ++i;
      }
      continue;
    }
    if (quote) {
      if (c === "\\") ++i;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === "/" && n === "/") {
      comment = "line";
      ++i;
      continue;
    }
    if (c === "/" && n === "*") {
      comment = "block";
      ++i;
      continue;
    }
    if (c === '"' || c === "'") {
      quote = c;
      continue;
    }
    if (c === "{") ++depth;
    else if (c === "}" && --depth === 0) return source.slice(at, i + 1);
  }
  assert.fail(name + " body");
}

function verify(source) {
  assert.equal(
    scopeDefinition(source),
    expected,
    "fixed Windows speed empty / other configurations original scope",
  );
  const speedSource = profile(source, true).source;
  const compactSource = profile(source, false).source;
  assert.equal(baseline.callbacks.length, 22);
  for (const row of baseline.callbacks) {
    for (const speed of [false, true]) {
      const expectedHash = speed ? row.speedBodySha256 : row.compactBodySha256;
      if (expectedHash === null) continue;
      const fnName = speed
        ? row.name === "dispatch_v8_direct_typed_method_entry"
          ? "dispatch_v8_direct_typed_method_entry_impl"
          : row.name
        : row.compactName;
      const f = body(speed ? speedSource : compactSource, fnName);
      assert.equal(
        (f.match(/V8FunctionCallbackHandleScope handle_scope\(args\);/gu) || []).length,
        1,
        row.name,
      );
      assert.doesNotMatch(
        f,
        /V8FunctionCallbackHandleScope\s+\w+\(args\.GetIsolate\(\)\)/u,
        row.name,
      );
      assert.doesNotMatch(f, /\bv8::HandleScope\s+handle_scope\(/u, row.name);
    }
  }
  const scopes = source
    .split("\n")
    .filter((l) => /\bv8::HandleScope \w+\(/u.test(l))
    .map((l) => l.trim());
  const scalarScopes = [
    ["v8_counted_query_callback", /v8::HandleScope scope\(isolate\);\s*const auto \*query = published_v8_query/u],
    ["v8_cold_scalar_query", /v8::HandleScope scope\(isolate\);\s*const auto context = isolate->GetCurrentContext/u],
    ["v8_fast_scalar_query", /if \(!godottsx_call_engine_typed_raw_ptrcall_unfused\([^;]+?\)\) \{\s*v8::HandleScope scope\(options\.isolate\);\s*throw_typed_error/u],
  ];
  for (const [name, atEntryOrError] of scalarScopes) {
    assert.match(body(source, name), atEntryOrError, name + " opens a scope before using local handles");
  }
  assert.equal(scopes.length, 45 + scalarScopes.length,
    "existing bridge, PropertyCallback, Callable, cold/probe and scalar query scopes retained");
  for (const required of [
    "v8::HandleScope handle_scope(isolate);",
    "v8::HandleScope handle_scope(probe_isolate);",
    "v8::HandleScope handle_scope(v8_isolate);",
  ]) {
    assert.ok(scopes.includes(required), "missing explicit HandleScope: " + required);
  }
  assert.ok(
    source.includes("Typed Godot object has already been disposed."),
    "disposal message retained",
  );
  assert.doesNotMatch(
    body(speedSource, "v8_direct_typed_property_get_accessor"),
    /for\s*\(\s*;\s*;\s*\)/u,
  );
  // 私有 callback 不得在未经审查的额外入口直接按函数名重调。
  assert.equal(
    (source.match(/\bv8_free_direct_typed_godot_object\s*\(\s*args\s*\)/gu) || []).length,
    0,
    "v8_free_direct_typed_godot_object must not be called directly from unreviewed C++ entries",
  );
}

function verifyReferenceFiles(files) {
  assert.deepEqual(
    files.map((p) => p.replaceAll("\\", "/")).sort(),
    [file],
    "private callback references outside the reviewed TU require re-audit",
  );
}

module.exports = { body, scopeDefinition, expected, verify, baseline };
const source = read(file);
verify(source);
const mutations = [
  ["GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED", "GODOTTSX_NATIVE_CALL_SPEED"],
  ["&args) { (void)args; }", "&args) { v8::HandleScope extra(args.GetIsolate()); }"],
  ["&args) { (void)args; }", "&args) { (void)args.GetIsolate(); }"],
  ["final : private v8::HandleScope", "final"],
  [
    "V8FunctionCallbackHandleScope handle_scope(args);",
    "V8FunctionCallbackHandleScope handle_scope(args.GetIsolate());",
  ],
  [
    "V8FunctionCallbackHandleScope handle_scope(args);",
    "v8::HandleScope handle_scope(isolate);",
  ],
  [
    "  v8::HandleScope handle_scope(probe_isolate);",
    "  V8FunctionCallbackHandleScope handle_scope(args);",
  ],
  ["Typed Godot object has already been disposed.", "changed disposal error"],
];
for (const [from, to] of mutations) {
  const changed = source.replace(from, to);
  assert.notEqual(changed, source, from);
  assert.throws(() => verify(changed), { code: "ERR_ASSERTION" }, from);
}
const wrapper = body(source, "v8_direct_typed_property_get_accessor");
for (const changed of [
  source +
    "\nvoid unreviewed_cpp_entry(const v8::FunctionCallbackInfo<v8::Value>& args) { v8_free_direct_typed_godot_object(args); }\n",
  source.replace(wrapper, wrapper.replace("{", "{ for (;;) {}")),
]) {
  assert.throws(() => verify(changed), { code: "ERR_ASSERTION" });
}
function findNativeWordMatches(identifiers) {
  const escaped = identifiers.map((item) => item.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&"));
  const pattern = new RegExp(`\\b(?:${escaped.join("|")})\\b`, "u");
  const matched = [];
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full);
      } else if (entry.isFile() && /\.(?:cpp|h|inc)$/u.test(entry.name)) {
        if (pattern.test(fs.readFileSync(full, "utf8"))) {
          matched.push(path.relative(root, full).replace(/\\/gu, "/"));
        }
      }
    }
  }
  walk(path.join(root, "native"));
  return matched.sort();
}
const references = findNativeWordMatches(Object.keys(baseline.nativeReferenceCounts));
verifyReferenceFiles(references);
assert.throws(
  () => verifyReferenceFiles([...references, "native/unreviewed.cpp"]),
  { code: "ERR_ASSERTION" },
);
console.log(
  "V8 callback句柄作用域门通过：22私有入口／compact函数scope、显式scope及单TU引用隔离保留，10项破坏变异拒绝（非计时）。",
);
if (require.main === module && process.argv.includes("--compile")) {
  require("./helpers/v8-callback-handle-scope-fixture.cjs")();
}
