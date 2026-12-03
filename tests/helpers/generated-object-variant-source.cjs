"use strict";
// 精确移除本修复，继承门仍验证原完整文件，而不是更新它们的旧哈希。
const assert = require("node:assert/strict"), crypto = require("node:crypto");
const sha = text => crypto.createHash("sha256").update(text).digest("hex");
const OLD_LINE = "    out_value = Variant(validated.arguments[argument_index].native_ptr);";
const SPEED_BLOCK = [
  "#if JSBRADGE_NATIVE_CALL_SPEED",
  "    const JsBradgeValidatedObject &argument = validated.arguments[argument_index];",
  "    Object *native_ptr = jsbradge_require_validated_native_ptr(argument);",
  "    if (native_ptr == nullptr && jsbradge_validated_engine_object(argument) != nullptr) {",
  "      return false;",
  "    }",
  "    out_value = Variant(native_ptr);",
  "#else", OLD_LINE, "#endif",
].join("\n");
const OLD_HELPER_SHA = "64988d1350cf95fb7a11d4e04dea334ff66e1b52e6ef043bab73baef9cae1216";
const OLD_GENERATOR_SHA = "ff4ef95c023aa3654a068b9b0b1f065deb4615e89956d5dc4c7b52d33cdaa14a";
function take(source) {
  const match = /^static bool decode_variant_value\([^]*?^\}/mu.exec(source);
  assert.ok(match, "完整Object→Variant helper"); return match[0];
}
function oldHelper(body) {
  assert.equal(body.split(SPEED_BLOCK).length, 2, "完整新增分路必须唯一且未改写");
  const old = body.replace(SPEED_BLOCK, OLD_LINE);
  assert.equal(sha(old), OLD_HELPER_SHA, "原完整helper及compact投影保持"); return old;
}
function restoreGenerated(source) {
  return source.replace(/^static bool decode_variant_value\([^]*?^\}/gmu, body => {
    if (sha(body) === OLD_HELPER_SHA) return body;
    return oldHelper(body);
  });
}
function restoreGenerator(source) {
  const lines = SPEED_BLOCK.split("\n").map(line => "    " + JSON.stringify(line) + ",");
  const matches = ["\n", "\r\n"].map(eol => lines.join(eol)).filter(block => source.includes(block));
  assert.equal(matches.length, 1, "新增块只按其实际LF或CRLF整块匹配，不归一化其它行");
  const addition = matches[0];
  assert.equal(source.split(addition).length, 2, "完整生成模板新增块必须唯一");
  const original = "    " + JSON.stringify(OLD_LINE) + ",";
  const at = source.indexOf(addition), end = at + addition.length;
  const eol = source.startsWith("\r\n", end) ? "\r\n" : "\n";
  // 备份证明原被替换行以LF结尾；只还原该行，绝不归一化整文件。
  const old = source.replace(addition + eol, original + "\n");
  assert.equal(sha(old), OLD_GENERATOR_SHA, "18.57完整生成器除本块外保持原字节");
  return old;
}
module.exports = { sha, OLD_LINE, SPEED_BLOCK, OLD_HELPER_SHA, OLD_GENERATOR_SHA, take, oldHelper, restoreGenerated, restoreGenerator };
