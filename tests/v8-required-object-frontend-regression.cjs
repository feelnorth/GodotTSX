"use strict";
// 当前源码共享 required-Object 前端工作区与布尔分区验证；不依赖整文件哈希或反向补丁。
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");

const root = path.resolve(__dirname, "..");
const read = (p) => fs.readFileSync(path.join(root, p), "utf8").replace(/\r/g, "");

function body(s, name) {
  const re = new RegExp(
    "^(?:_(?:NO|FORCE)_INLINE_ )?(?:void|V8DirectRequiredObjectDispatchResult) " +
      name +
      "\\(",
    "gm",
  );
  for (const m of s.matchAll(re)) {
    const start = m.index;
    const open = s.indexOf("{", start);
    const semi = s.indexOf(";", start);
    if (semi >= 0 && semi < open) continue;
    let depth = 0;
    for (let i = open; i < s.length; i++) {
      if (s[i] === "{") depth++;
      else if (s[i] === "}" && --depth === 0) return s.slice(start, i + 1);
    }
  }
  assert.fail("missing definition " + name);
}

function verify(s) {
  assert.match(
    s,
    /#if GODOTTSX_NATIVE_CALL_SPEED\ntemplate <bool NativeSingleObject = false, V8RawRequiredObjectInvoker StaticRawEncoder = nullptr>\n#endif\nV8DirectRequiredObjectDispatchResult try_v8_direct_required_object_method\(/u,
  );
  const speed = profile(s, true).source;
  const compact = profile(s, false).source;
  const requiredSpeed = body(speed, "try_v8_direct_required_object_method");
  const requiredCompact = body(compact, "try_v8_direct_required_object_method");
  const entrySpeed = body(speed, "dispatch_v8_direct_typed_method_entry_impl");

  assert.match(requiredSpeed, /const int argument_count = args\.Length\(\);/u);
  assert.match(
    requiredSpeed,
    /if constexpr \(NativeSingleObject\) \{[^]*?if \(method_data\.native_plan == nullptr \|\| argument_count != 1\) \{\s*return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\s*\}/u,
  );
  assert.match(
    requiredSpeed,
    /\} else \{\s*if \(method_data\.direct_required_object_thunk == nullptr \|\|\s*method_data\.required_argument_count <= 0 \|\|\s*argument_count != method_data\.required_argument_count\) \{\s*return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\s*\}\s*\}/u,
  );
  assert.match(
    requiredSpeed,
    /constexpr int direct_token_capacity =\s*NativeSingleObject \? 1 : GODOTTSX_TYPED_MAX_ARGS;\s*V8TypedReceiverTokenSnapshot direct_argument_tokens\[direct_token_capacity\];/u,
  );
  assert.match(
    requiredCompact,
    /V8TypedReceiverTokenSnapshot\s+direct_argument_tokens\[GODOTTSX_TYPED_MAX_ARGS\];/u,
  );
  assert.doesNotMatch(requiredCompact, /NativeSingleObject|direct_token_capacity/u);
  assert.match(requiredSpeed, /constexpr bool use_native_transport = NativeSingleObject;/u);
  assert.match(
    requiredSpeed,
    /std::conditional_t<NativeSingleObject, std::nullptr_t,\s*GodotTSXValidatedObjectCall> direct_validated_storage\{\};/u,
  );
  assert.equal(
    (requiredSpeed.match(/if constexpr \(!NativeSingleObject\)/gu) || []).length,
    2,
  );
  assert.match(
    requiredSpeed,
    /if \(!single_object_admitted\) \{\s*throw_typed_error\([^]*?return V8DirectRequiredObjectDispatchResult::TERMINAL;/u,
  );
  assert.match(
    requiredSpeed,
    /if \(!native_dispatched\) \{\s*return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;\s*\}/u,
  );

  assert.match(entrySpeed, /V8FunctionCallbackHandleScope handle_scope\(args\);/u);
  assert.match(
    entrySpeed,
    /args\.Length\(\) == 1\s*\? try_v8_direct_required_object_method<true, StaticRawEncoder>\(/u,
  );
  assert.match(
    entrySpeed,
    /raw_encoder != nullptr && args\.Length\(\) == 1\s*\? try_v8_direct_required_object_method<true>\(\s*args, receiver_token, dispatch_snapshot, raw_encoder\)\s*: try_v8_direct_required_object_method<false>\(\s*args, receiver_token, dispatch_snapshot, raw_encoder\)/u,
  );
  assert.equal((s.match(/try_v8_direct_required_object_method<true>\(/g) || []).length, 1);
  assert.equal((s.match(/try_v8_direct_required_object_method<false>\(/g) || []).length, 2);
  assert.equal((s.match(/\btry_v8_direct_required_object_method\(/g) || []).length, 2);
}

const source = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
verify(source);
const mutations = [
  ["NativeSingleObject ? 1 : GODOTTSX_TYPED_MAX_ARGS", "NativeSingleObject ? 2 : GODOTTSX_TYPED_MAX_ARGS"],
  ["NativeSingleObject ? 1 : GODOTTSX_TYPED_MAX_ARGS", "1"],
  [
    "method_data.native_plan == nullptr || argument_count != 1",
    "argument_count != 1",
  ],
  [
    "method_data.native_plan == nullptr || argument_count != 1",
    "method_data.native_plan == nullptr",
  ],
  ["const int argument_count = args.Length();", "const int argument_count = 1;"],
  [
    "constexpr bool use_native_transport = NativeSingleObject;",
    "constexpr bool use_native_transport = true;",
  ],
  [
    "std::conditional_t<NativeSingleObject, std::nullptr_t,\n      GodotTSXValidatedObjectCall>",
    "std::conditional_t<false, std::nullptr_t,\n      GodotTSXValidatedObjectCall>",
  ],
  ["if constexpr (!NativeSingleObject)", "if constexpr (true)"],
  ["raw_encoder != nullptr && args.Length() == 1", "raw_encoder != nullptr"],
  [
    "try_v8_direct_required_object_method<true>(",
    "try_v8_direct_required_object_method<false>(",
  ],
  [
    "try_v8_direct_required_object_method<false>(\n              args, receiver_token, dispatch_snapshot, raw_encoder)",
    "try_v8_direct_required_object_method<true>(\n              args, receiver_token, dispatch_snapshot, raw_encoder)",
  ],
  ["if (!single_object_admitted) {\n      throw_typed_error(", "if (false) {\n      throw_typed_error("],
  ["if (!native_dispatched) {", "if (false) {"],
  [
    "return V8DirectRequiredObjectDispatchResult::NOT_APPLICABLE;",
    "return V8DirectRequiredObjectDispatchResult::TERMINAL;",
  ],
];
for (const [from, to] of mutations) {
  const candidate = source.replace(from, to);
  assert.notEqual(candidate, source, from);
  assert.throws(() => verify(candidate), { code: "ERR_ASSERTION" }, from);
}
console.log(
  "共享required-Object前端工作区：当前源码两 profile 及 14 项破坏变异通过；非计时。",
);
module.exports = { verify, body, profile, read };
