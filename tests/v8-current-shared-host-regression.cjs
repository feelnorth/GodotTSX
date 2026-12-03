"use strict";

// 隔离来源门测试，不构建、不执行 Runtime，也不启动 benchmark。
const assert = require("node:assert/strict");
const fs = require("node:fs"), path = require("node:path"), vm = require("node:vm");
const source = fs.readFileSync(path.join(__dirname, "helpers/v8-current-shared-host.cjs"), "utf8");
const qualified = () => ({ artifactsValid: true, preSamplingVersionQualified: true,
  commonHost: { sha256: "new-verified-host" }, commonHostProvenance: {
    artifactSha256: "new-verified-host", v8Dependency: { kind: "shared-jsbradge-v8" } },
  buildVersions: { jsbradge: { version: "13.6.233.17" }, godotjs: { version: "13.6.233.17" } } });
function invoke(admission, error) {
  let called = 0;
  const sandbox = { module: { exports: {} }, require(name) {
    if (name === "node:assert/strict") return assert;
    assert.equal(name, "../../tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");
    return { inspectCanonicalAdmission(options) {
      assert.deepEqual(JSON.parse(JSON.stringify(options)), { bindingProfile: "speed" });
      called += 1;
      if (error) throw error;
      return admission;
    } };
  } };
  vm.runInNewContext(source, sandbox, { filename: "v8-current-shared-host.cjs" });
  const result = sandbox.module.exports.inspectCurrentSpeedSharedHost();
  assert.equal(called, 1);
  return result;
}
const actual = qualified();
assert.equal(invoke(actual), actual);
for (const alter of [
  a => { a.artifactsValid = false; },
  a => { a.preSamplingVersionQualified = false; },
  a => { a.commonHostProvenance.v8Dependency.kind = "legacy"; },
  a => { a.buildVersions.jsbradge.version = "old"; },
  a => { a.buildVersions.godotjs.version = "old"; },
  a => { a.commonHost.sha256 = "changed-bytes"; },
]) {
  const invalid = qualified(); alter(invalid);
  assert.throws(() => invoke(invalid), assert.AssertionError);
}
const failure = new Error("freshness rejected");
assert.throws(() => invoke(qualified(), failure), error => error === failure);
const runner = fs.readFileSync(path.join(__dirname, "run-v8-typed-return-carrier-validation.cjs"), "utf8");
assert.match(runner, /const hostAdmission = inspectCurrentSpeedSharedHost\(\)/u);
assert.match(runner, /assert\.equal\(sha\(host\), hostAdmission\.commonHost\.sha256\)/u);
assert.doesNotMatch(runner, /fc365b61eb0cc4b8/u);
console.log("当前共同 Host 来源门回归通过：新合格身份可用；来源失败、版本/依赖/字节不符必拒绝（无计时）。");
