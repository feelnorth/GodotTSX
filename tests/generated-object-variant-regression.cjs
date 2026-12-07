"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const proof = require("./helpers/generated-object-variant-source.cjs");
const generated = require("./helpers/generated-typed-bindings-source.cjs");
function run() {
  const root = path.resolve(__dirname, ".."), directory = path.join(root, "native/godottsx_runtime/generated");
  proof.restoreGenerator(fs.readFileSync(path.join(root, "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs"), "utf8"));
  const core = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"), "utf8");
  const existing = require("./helpers/engine-typed-host-vararg-source.cjs").take(core, "methodbind_call_arg_to_variant");
  const bodyOnly = value => value.slice(value.indexOf("{") + 1).replaceAll("out_variant", "out_value").replace(/\bnative\b/gu, "native_ptr").replace(/\s/gu, "");
  let helpers = 0, negatives = 0;
  for (const file of generated.listGeneratedTypedBindingCppFiles(directory).slice(1)) {
    const body = proof.take(fs.readFileSync(file, "utf8")); proof.oldHelper(body); ++helpers;
    const selected = proof.SPEED_BLOCK.slice(proof.SPEED_BLOCK.indexOf("\n") + 1, proof.SPEED_BLOCK.indexOf("\n#else"));
    assert.equal(bodyOnly(body.replace(proof.SPEED_BLOCK, selected)), bodyOnly(existing), "speed完整算法与core既有转换相同；只忽略局部变量名及空白");
    for (const [from, to] of [
      ["godottsx_require_validated_native_ptr(argument)", "argument.native_ptr"],
      ["godottsx_validated_engine_object(argument) != nullptr", "false"],
      ["!validated.arguments[argument_index].resolved", "false"],
      ["#if GODOTTSX_NATIVE_CALL_SPEED", "#if 1"],
    ]) {
      assert.ok(body.includes(from)); assert.throws(() => proof.oldHelper(body.replace(from, to))); ++negatives;
    }
  }
  assert.equal(helpers, 20, "全部20个生成TU统一接线，不按API名单选择");
  console.log(`Object→Variant：${helpers}个完整helper／compact原投影及完整旧生成器保持，${negatives}项破坏变异拒绝；非计时。`);
  return { helpers, negatives, existingCoreDecoderAgreement: true };
}
module.exports = { run };
if (require.main === module) {
  run();
  if (process.argv.includes("--compile")) require("./helpers/generated-object-variant-fixture.cjs")({ engineOnly: process.argv.includes("--engine-only") });
}
