#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = relativePath => fs.readFileSync(path.join(root, relativePath), "utf8");
const abi = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h");
const clientHeader = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.h");
const client = read("native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp");
const host = read("native/jsbradge_engine_typed_host/engine_typed_host.cpp");
const arenaHeader = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.h");
const arena = read("native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp");
const bindings = read("native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp");

assert.match(abi, /jsbradge_engine_object_host_abi\.h/u);
assert.match(abi, /JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE/u);
assert.match(abi, /JsBradgeEngineTypedPostCallTargetV1/u);
assert.match(abi, /JsBradgeEngineTypedPostCallTargetAliveV1/u);
assert.match(abi, /out_status/u);
assert.match(abi, /object_host/u);

assert.match(clientHeader, /JsBradgeEngineTypedPostCallContextV1/u);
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
assert.doesNotMatch(host, /method->call\(/u);

assert.match(arenaHeader, /apply_js_owned_node_state_after_fused_query/u);
assert.match(arena, /apply_js_owned_node_state_after_fused_query/u);
assert.match(bindings, /push_engine_typed_post_call_context/u);
assert.match(bindings, /pop_engine_typed_post_call_context/u);
assert.match(bindings, /fused_completed/u);
assert.match(bindings, /JSBRADGE_NATIVE_CALL_SPEED/u);

console.log("v8_fused_post_call_host_regression:ok");
