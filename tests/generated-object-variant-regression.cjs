"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const { functionByName: take } = require("./helpers/current-cpp-definition.cjs");
const { profile } = require("./helpers/v8-native-callback-data-source.cjs");
const generated = require("./helpers/generated-typed-bindings-source.cjs");
function run() {
  const root = path.resolve(__dirname, ".."), directory = path.join(root, "native/godottsx_runtime/generated");
  const core = fs.readFileSync(path.join(root, "native/godottsx_runtime/core/godottsx_typed_binding_registry.cpp"), "utf8");
  const existing = take(core, "methodbind_call_arg_to_variant");
  const bodyOnly = value => value.slice(value.indexOf("{") + 1).replaceAll("out_variant", "out_value").replace(/\bnative\b/gu, "native_ptr").replace(/\s/gu, "");
  let helpers = 0, negatives = 0;
  for (const file of generated.listGeneratedTypedBindingCppFiles(directory).slice(1)) {
    const body = take(fs.readFileSync(file, "utf8"), "decode_variant_value");
    const verify = body => {
      assert.ok(body.includes("#if GODOTTSX_NATIVE_CALL_SPEED"));
      assert.ok(body.includes("!validated.arguments[argument_index].resolved"));
      assert.equal(bodyOnly(profile(body, true).source), bodyOnly(existing));
      assert.match(profile(body,false).source, /out_value = Variant\(validated\.arguments\[argument_index\]\.native_ptr\);/);
    };
    verify(body); ++helpers;
    for (const [from, to] of [
      ["godottsx_require_validated_native_ptr(argument)", "argument.native_ptr"],
      ["godottsx_validated_engine_object(argument) != nullptr", "false"],
      ["!validated.arguments[argument_index].resolved", "false"],
      ["#if GODOTTSX_NATIVE_CALL_SPEED", "#if 1"],
    ]) {
      assert.ok(body.includes(from)); assert.throws(() => verify(body.replace(from, to))); ++negatives;
    }
  }
  assert.equal(helpers, 20, "全部20个生成TU统一接线，不按API名单选择");
  console.log(`Object→Variant：${helpers}个完整helper／compact分支与当前 core 转换检查，${negatives}项破坏变异拒绝；非计时。`);
  return { helpers, negatives, existingCoreDecoderAgreement: true };
}
module.exports = { run };
if (require.main === module) {
  run();
  if (process.argv.includes("--compile")) require("./helpers/generated-object-variant-fixture.cjs")({ engineOnly: process.argv.includes("--engine-only") });
}
