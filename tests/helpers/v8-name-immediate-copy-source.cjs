"use strict";
// 只逆向18.59的精确差分，旧门仍核对原完整正文及所有负例。
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const fs = require("node:fs"), path = require("node:path");
const {take} = require("./engine-typed-host-vararg-source.cjs");
const sha = s => crypto.createHash("sha256").update(s).digest("hex");
const norm = s => s.replace(/\r/g, "");
const root = path.resolve(__dirname,"../..");
const control = JSON.parse(fs.readFileSync(path.join(root,"tests/fixtures/v8-receiver-transport-control.json"),"utf8"));
const functions = {
  prepare_v8_generated_fixed_vararg_string_name_method: "0e5f5e440b46650939e6ce9d1adf80f794a1d83c20833fe612c6d7f8d84d330f",
  dispatch_v8_generated_fixed_vararg_string_name_void_method: "ffdc4478f0258f8c8a736a39b7c18b2479cf94b2937fdc1b57ce692d65d0e02a",
  dispatch_v8_generated_fixed_vararg_string_name_int_method: "e2602f6b6f44111e0df0224985aaf3b59ca4c9341d841165c1659aa8d5201bb4",
};
function once(source,from,to="") {
  assert.equal(source.split(from).length,2,"唯一限定差分："+from.slice(0,80));
  return source.replace(from,to);
}
function removeLines(source,block) {
  const crlf = block.replace(/\n/g,"\r\n");
  return once(source,source.includes(crlf)?crlf:block);
}
function restoreBindings(source) {
  source = require("./v8-journal-strategy-source.cjs").restore(source);
  for (const [name,hash] of Object.entries(functions)) {
    const body = take(source,name);
    assert.equal(sha(norm(body)),hash,"完整新消费闭包："+name);
    source = once(source,body,control.rawBodies[name].replaceAll("JsBradgeValidatedObjectCall","JsBradgeValidatedScalarCall"));
  }
  return source;
}
const headerDeclaration = `  // Only for the fixed-prefix dispatch closure: its synchronous consumer
  // copies the name before any reentry and never reads this pointer again.
  // No insertion on a miss. Never use across getters or arbitrary ptrcalls.
  const StringName *borrow_cached_string_name_for_immediate_copy(
      v8::Local<v8::String> value);
`;
function restoreArena(source) {
  source = require("./v8-pair-context-source.cjs").restoreArena(source);
  const body = take(source,"V8TypedObjectArena::borrow_cached_string_name_for_immediate_copy");
  assert.equal(sha(norm(body)),"3496fe91fdf13e89bf2545e41e46efe2027ebd6bd78ceeba7567dbd1d99a22fe");
  const gap = source.includes("\r\n\r\n"+body) ? "\r\n\r\n" : "\n\n";
  source = once(source,gap+body);
  source = removeLines(source,"#if JSBRADGE_NATIVE_CALL_SPEED\n  string_name_cache_borrow_hit_count = 0;\n#endif\n");
  return removeLines(source,'#if JSBRADGE_NATIVE_CALL_SPEED\n  result["stringNameCacheBorrowHitCount"] =\n      int64_t(string_name_cache_borrow_hit_count);\n#endif\n');
}
function restoreHeader(source) {
  source = require("./v8-pair-context-source.cjs").restoreHeader(source);
  source = removeLines(source,headerDeclaration);
  return removeLines(source,"#if JSBRADGE_NATIVE_CALL_SPEED\n  uint64_t string_name_cache_borrow_hit_count = 0;\n#endif\n");
}
function projectCompact(source) {
  const stack = [], lines = []; let enabled = true;
  for (const line of norm(source).split("\n")) {
    if (line === "#if JSBRADGE_NATIVE_CALL_SPEED") { stack.push(enabled); enabled = false; }
    else if (line === "#else" && stack.length) enabled = stack.at(-1);
    else if (line === "#endif" && stack.length) enabled = stack.pop();
    else if (enabled) lines.push(line);
  }
  assert.equal(stack.length,0);
  return lines.join("\n").replace(/\s+/g,"");
}
function validateBindings(source) {
  const restored = restoreBindings(source);
  assert.equal(sha(restored),"cb8f1fa90bbb18b5add29be50b3232139b872da07c540c72f2cdc546e9a70767","除此三函数外原完整bindings字节不变");
  for (const name of Object.keys(functions)) assert.equal(projectCompact(take(source,name)),projectCompact(take(restored,name)),name+" compact完整投影");
  return restored;
}
function validateArena(source,header) {
  assert.equal(sha(restoreArena(source)),"fddb2045632710fa5a435f00987e3952ace9db4f1dae20c26fb84fc74a5235a7","原完整arena字节不变");
  assert.equal(sha(restoreHeader(header)),"5fd236f01819b7144a86924af81c47644bf23080534f5b5d6f0c79d60fe9ac51","原完整arena头不变");
}
module.exports = {take,sha,norm,once,restoreBindings,restoreArena,restoreHeader,validateBindings,validateArena,functions};
