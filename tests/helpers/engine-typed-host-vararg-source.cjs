"use strict";
// 仅逆向本包的精确差分，继承门继续核对原哈希／负例，不更新旧基线。
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const specs = {
  jsb_typed_direct_fixed_vararg_string_name_int_call_Object_emit_signal: ["f3c2f2c5d9b342f60a4e9e52625c176f867d581df7d4a8fb93e6bd030b7b535f", "0df3314445ebc5ded38a578e563bba4b8f48db0f1973f0cdf18b6ec601304160"],
  jsb_typed_direct_fixed_vararg_string_name_int_call_Node_rpc: ["7ee87277c0a3e3541e1db631cb795c6f24ecac771adda3b78e4d885cc07e6e7b", "393456b92e19771cdd9e1a81bf04fa12e1e35ce7f05d2fbe983c9e65bc0bb48e"],
  jsb_typed_direct_fixed_vararg_string_name_void_call_TreeItem_call_recursive: ["912bc74bd53a0d1dcc04d7ca71b3ef7996b63d730e46546f8016162452d86276", "19bdce2e488403af35a7693e8e14dcaa54e6e01954d7ae1eda853ad514f7f53c"],
};
function take(source, name) {
  const m = new RegExp("^[^\\n]*\\b" + name + "\\([^;{}]*\\)\\s*\\{[^]*?^\\}", "mu").exec(source);
  assert.ok(m, name); return m[0];
}
function restoreGenerated(source) {
  source = require("./generated-object-variant-source.cjs").restoreGenerated(source);
  for (const m of source.matchAll(/^bool (jsb_typed_direct_fixed_vararg_string_name_(?:void|int)_call_\w+)\([^;{}]*\) \{[^]*?^\}/gmu)) {
    const [body, name] = m, hashes = specs[name]; assert.ok(hashes, "未知签名族成员须重新审查");
    const a = body.indexOf("#if JSBRADGE_NATIVE_CALL_SPEED\n"), b = body.indexOf("#endif\n", a) + 7;
    assert.ok(a > 0 && b > a, name);
    const prefix = body.slice(a, b), old = body.replace(prefix, "");
    assert.equal(sha(prefix), hashes[1], name + "完整Host分路");
    assert.equal(sha(old), hashes[0], name + "原完整fallback保留");
    source = source.replace(body, old);
  }
  return source;
}
function restoreGenerator(source) {
  source = require("./generated-object-variant-source.cjs").restoreGenerator(source);
  const a = source.indexOf('        lines.push("#if JSBRADGE_NATIVE_CALL_SPEED");', source.indexOf("      if (fixedVarargStringNameReturnKind !== null) {", source.indexOf("  if (emitPerClass)")));
  const b = source.indexOf("\n", source.indexOf('        lines.push("#endif");', a)) + 1;
  assert.ok(a > 0 && b > a);
  assert.equal(sha(source.slice(a, b)), "4705adfd5915d1a95a183e41f81f709b8dc900d65f38c80c46d6172393a0cbef", "完整生成模板新增块");
  const old = source.slice(0, a) + source.slice(b);
  assert.equal(sha(old), "66fe741ca8f18cee464ee802821323c668ac8ca6c4d54378d73143dc6a591639", "原完整生成器保持");
  return old;
}
function restoreHost(source) {
  for (const name of ["resolve_vararg_method", "call_fixed_vararg_string_name"]) {
    const body = take(source, name); assert.equal(source.split(body).length, 2);
    source = source.replace(body + "\n\n", "");
  }
  source = source.replace("JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE |\n          JSBRADGE_ENGINE_TYPED_CAPABILITY_FIXED_VARARG_STRING_NAME,", "JSBRADGE_ENGINE_TYPED_CAPABILITY_RAW_PTRCALL_WITH_BINDING_STATE,");
  source = source.replace("      resolve_vararg_method,\n      call_fixed_vararg_string_name,\n", "");
  assert.equal(sha(source), "dba88a465bb4d8d337bccd4b908d3c07f77cf9fe5268e66a0fc3393c172a3f47", "原Host完整源码和全部ptrcall保持");
  return source;
}
function restoreAbi(source) {
  source = source.replace(/  \/\/ Optional fixed-prefix bridge[^]*?FIXED_VARARG_STRING_NAME = UINT64_C\(1\) << 16,\n/u, "");
  source = source.replace(/\nenum JsBradgeEngineTypedVarargSignatureV1 \{[^]*?\};\n/u, "");
  source = source.replace(/\/\/ argument is an owned native StringName[^]*?\(\*JsBradgeEngineCallFixedVarargStringNameV1\)\([^]*?\);\n\n/u, "");
  source = source.replace(/  \/\/ Keep all pre-existing offsets stable\.[^]*?  JsBradgeEngineCallFixedVarargStringNameV1 call_fixed_vararg_string_name;\n/u, "");
  assert.equal(sha(source), "77a62e8cc87cc34925c761be88cbc4b37aa1b60d3a6f635aa67daefe96e40994", "原ABI全部字段及顺序保持");
  return source;
}
function restoreClient(source) {
  source = source.replace("  bool fixed_vararg_string_name_available = false;\n", "");
  source = source.replace("host->struct_size < offsetof(JsBradgeEngineTypedHostV1, resolve_vararg_method)", "host->struct_size < sizeof(JsBradgeEngineTypedHostV1)");
  source = source.replace(/  result.fixed_vararg_string_name_available =[^]*?      host->call_fixed_vararg_string_name != nullptr;\n/u, "");
  for (const name of ["jsbradge_engine_typed_host_supports_fixed_vararg_string_name", "jsbradge_resolve_engine_typed_vararg_method", "jsbradge_call_engine_typed_fixed_vararg_string_name"]) {
    const body = take(source, name); source = source.replace(body + "\n\n", "");
  }
  assert.equal(sha(source), "43ffa04aaf55d613d475994975f478816b55a1e8fc41da9c9b374fe51f450ecc", "原客户端完整加载／ptrcall／fused协议保持");
  return source;
}
module.exports = { sha, take, specs, restoreGenerated, restoreGenerator, restoreHost, restoreAbi, restoreClient };
