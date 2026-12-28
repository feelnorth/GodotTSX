"use strict";
// 源码／受控编译门，不启动Godot或采集性能。
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { functionByName: take } = require("./helpers/current-cpp-definition.cjs");
const root = path.resolve(__dirname, ".."), read = file => fs.readFileSync(path.join(root, file), "utf8").replace(/\r/g, "");
function verifyHost(host) {
  const resolve = take(host, "resolve_vararg_method"), call = take(host, "call_fixed_vararg_string_name");
  for (const token of ["method->get_hash() != method_hash", "!method->is_vararg()", "method->is_static()", "method->get_argument_count() != 1", "method->get_argument_type(0) != Variant::STRING_NAME", "!method->has_return()", "method->has_return() && method->get_argument_type(-1) == Variant::INT"]) assert.ok(resolve.includes(token), token);
  for (const token of ["method_handle == nullptr || object == nullptr || argument == nullptr", "const Variant value(*static_cast<const StringName *>(argument));", "const Variant *arguments[] = {&value};", "method->call(object, arguments, 1, error)", "if (int_return != nullptr) *int_return = int64_t(result);", "return 1;"]) assert.ok(call.includes(token), token);
  assert.equal((call.match(/method->call\(/gu) || []).length, 1);
  assert.doesNotMatch(call.slice(call.indexOf("const Variant result")), /return 0|error\.error|ptrcall|object->|ClassDB/u);
  assert.doesNotMatch(call, /static const|thread_local|memnew|new |ObjectDB/u);
}
function verifyClient(client) {
  const load = take(client, "load_engine_typed_host");
  assert.ok(load.includes("host->struct_size < offsetof(GodotTSXEngineTypedHostV1, resolve_vararg_method)"));
  const a = load.indexOf("result.fixed_vararg_string_name_available ="), block = load.slice(a);
  assert.ok(a > 0);
  for (const token of ["GODOTTSX_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME", "host->struct_size >=", "offsetof(GodotTSXEngineTypedHostV1, call_fixed_vararg_string_name)", "sizeof(host->call_fixed_vararg_string_name)", "host->resolve_vararg_method != nullptr", "host->call_fixed_vararg_string_name != nullptr"]) assert.ok(block.includes(token), token);
  assert.ok(block.indexOf("host->struct_size >=") < block.indexOf("host->resolve_vararg_method != nullptr"));
  const call = take(client, "godottsx_call_engine_typed_fixed_vararg_string_name");
  assert.match(call, /fixed_vararg_string_name_available &&/u);
  assert.doesNotMatch(call, /g_post_call_context|push|pop|arguments\[/u);
}
function run() {
  require("./generated-object-variant-regression.cjs").run();
  const host = read("native/godottsx_runtime/core/godottsx_public_typed_api.cpp"), client = read("native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp");
  verifyHost(host); verifyClient(client);
  const abi = read("native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h");
  assert.match(abi, /HOST_ABI_VERSION 1u/u);
  assert.match(abi, /FIXED_VARARG_STRING_NAME = UINT64_C\(1\) << 16/u);
  assert.match(abi, /call_raw_ptrcall_with_binding_state;[^]*resolve_vararg_method;[^]*call_fixed_vararg_string_name;/u);
  const generated = require("./helpers/generated-typed-bindings-source.cjs").readRepositoryGeneratedTypedBindings(root);
  assert.equal((generated.match(/static const GodotTSXEngineMethodHandleV1 vararg_host_method =/gu) || []).length, 3);
  let negatives = 0;
  for (const [text, from, to, verify] of [
    [host, "!method->is_vararg()", "method->is_vararg()", verifyHost],
    [host, "method->get_hash() != method_hash", "false", verifyHost],
    [host, "method->get_argument_count() != 1", "false", verifyHost],
    [host, "method->is_static() ||", "", verifyHost],
    [host, "method->get_argument_type(0) != Variant::STRING_NAME", "false", verifyHost],
    [host, "if (int_return != nullptr) *int_return = int64_t(result);", "", verifyHost],
    [host, "  return 1;\n}\n\n} // namespace pub_typed_detail\n\nnamespace godottsx_public_typed", "  return error.error == 0;\n}\n\n} // namespace pub_typed_detail\n\nnamespace godottsx_public_typed", verifyHost],
    [client, "host->struct_size < offsetof(GodotTSXEngineTypedHostV1, resolve_vararg_method)", "host->struct_size < sizeof(GodotTSXEngineTypedHostV1)", verifyClient],
    [client, "host->struct_size >=\n          offsetof(GodotTSXEngineTypedHostV1, call_fixed_vararg_string_name) +\n              sizeof(host->call_fixed_vararg_string_name) &&", "true &&", verifyClient],
  ]) {
    assert.ok(text.includes(from), from); const bad = text.replaceAll(from, to); assert.notEqual(text, bad);
    assert.throws(() => verify(bad), assert.AssertionError, from); ++negatives;
  }
  for (const name of ["jsb_typed_direct_fixed_vararg_string_name_int_call_Object_emit_signal", "jsb_typed_direct_fixed_vararg_string_name_int_call_Node_rpc", "jsb_typed_direct_fixed_vararg_string_name_void_call_TreeItem_call_recursive"]) {
    const body = take(generated, name);
    const checkBody = body => require("./helpers/current-v8-files.cjs").ordered(body, ["#if GODOTTSX_NATIVE_CALL_SPEED", "vararg_host_method =", "engine_receiver != nullptr &&", "vararg_host_method, engine_receiver, arguments[0],", "#endif", "require_validated_receiver_native_ptr(validated)", "target->"]);
    checkBody(body);
    for (const from of ["GODOTTSX_NATIVE_CALL_SPEED", "engine_receiver != nullptr &&", "arguments[0],"]) {
      assert.ok(body.includes(from)); assert.throws(() => checkBody(body.replace(from, "/* removed */"))); ++negatives;
    }
  }
  console.log(`Typed Host变参签名桥：三完整生成函数、Host 准入和 wrapper 回退，${negatives}项破坏变异拒绝；非计时。`);
  return { negatives };
}
module.exports = { run, verifyHost, verifyClient };
if (require.main === module) {
  run();
  if (process.argv.includes("--compile")) require("./helpers/engine-typed-host-vararg-fixture.cjs")();
}
