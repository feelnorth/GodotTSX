#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const abi = read("native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h");
const clientHeader = read("native/godottsx_runtime/core/godottsx_engine_typed_host_client.h");
const client = read("native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp");
const host = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp");
const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
require("./v8-journal-strategy-regression.cjs").run();
const bindings = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp").replace(/\r/g, "");

assert.match(abi, /godottsx_engine_object_host_abi\.h/u);
assert.match(abi, /GODOTTSX_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE/u);
assert.match(abi, /GodotTSXEngineTypedPostCallTargetV1/u);
assert.match(abi, /GodotTSXEngineTypedPostCallTargetAliveV1/u);
assert.match(abi, /out_status/u);
assert.match(abi, /object_host/u);

assert.match(clientHeader, /GodotTSXEngineTypedPostCallContextV1/u);
assert.match(clientHeader, /push_engine_typed_post_call_context/u);
assert.match(clientHeader, /pop_engine_typed_post_call_context/u);
assert.match(client, /call_raw_ptrcall_with_binding_state/u);
assert.match(client, /context->consumed/u);
assert.match(client, /context->fused_completed/u);

assert.match(host, /uint8_t call_raw_ptrcall_with_binding_state\(/u);
assert.match(host, /target\.is_alive/u);
assert.match(host, /target\.object_host/u);
assert.match(host, /target\.object_host_session/u);
assert.match(host, /target\.out_state/u);
assert.match(host, /target\.out_status/u);
const varargBody = require("./helpers/current-cpp-definition.cjs").functionByName(host, "call_fixed_vararg_string_name");
const ptrcallHost = host.replace(varargBody, "");
assert.doesNotMatch(ptrcallHost, /method->call\(/u);

assert.match(arenaHeader, /apply_js_owned_node_state_after_fused_query/u);
assert.match(arena, /apply_js_owned_node_state_after_fused_query/u);
assert.match(bindings, /push_engine_typed_post_call_context/u);
assert.match(bindings, /pop_engine_typed_post_call_context/u);
assert.match(bindings, /fused_completed/u);
assert.match(bindings, /GODOTTSX_NATIVE_CALL_SPEED/u);

function assertLazyFusedPayload(source) {
  const prepare = /^bool prepare_v8_fused_post_call_context\([^]*?^\}/mu.exec(source)?.[0];
  const scope = /^class ScopedV8FusedPostCallContext final \{[^]*?^\};/mu.exec(source)?.[0];
  assert.ok(prepare && scope);
  assert.match(prepare, /std::optional<V8FusedPostCallContext> &storage/u);
  const emplace = prepare.indexOf("V8FusedPostCallContext &out = storage.emplace();");
  assert.ok(emplace > prepare.indexOf("if (receiver_arena->js_turn_journal_active())"));
  assert.ok(emplace > prepare.indexOf("object_host->query_binding_state == nullptr"));
  assert.ok(emplace > prepare.indexOf("token_count <= 0"));
  assert.equal((prepare.match(/storage\.emplace\(/gu) || []).length, 1);
  assert.match(scope, /std::optional<V8FusedPostCallContext> context_;/u);
  assert.doesNotMatch(scope, /V8FusedPostCallContext (?:context_|payload);/u);
  assert.match(scope, /prepare_v8_fused_post_call_context\(\s*receiver_arena, tokens, token_count, context_\);/u);
  assert.match(scope, /if \(context_\.has_value\(\) && context_->prepared\)/u);
  assert.match(scope, /return pushed_ && context_->host_context\.fused_completed;/u);
  assert.match(scope, /return fused_completed\(\) \? &\*context_ : nullptr;/u);
  assert.equal((source.match(/ScopedV8FusedPostCallContext fused_scope\(/gu) || []).length, 1);
  assert.equal(source.split("return dispatch_v8_method_post_call_strategy(").length - 1, 5);
  assert.doesNotMatch(source, /V8FusedPostCallContext fused_context;/u);
}
assertLazyFusedPayload(bindings);
const emplace = "  V8FusedPostCallContext &out = storage.emplace();\n";
const mutations = [
  bindings.replace(emplace, "").replace("  if (receiver_arena == nullptr", emplace + "  if (receiver_arena == nullptr"),
  bindings.replace("std::optional<V8FusedPostCallContext> context_;", "V8FusedPostCallContext context_;"),
  bindings.replace("  ScopedV8FusedPostCallContext fused_scope(", "  V8FusedPostCallContext fused_context;\n  ScopedV8FusedPostCallContext fused_scope("),
  bindings.replace("return fused_completed() ? &*context_ : nullptr;", "return &*context_;"),
];
for (const changed of mutations) {
  assert.notEqual(changed, bindings);
  assert.throws(() => assertLazyFusedPayload(changed));
}
if (process.argv.includes("--compile")) require("./helpers/v8-fused-context-fixture.cjs")();

console.log("v8_fused_post_call_host_regression:ok; lazy payload at all 5 callers, 4 negative controls");
