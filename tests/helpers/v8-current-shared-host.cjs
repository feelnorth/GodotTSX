"use strict";

const assert = require("node:assert/strict");
const { inspectCanonicalAdmission } = require("../../tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");

// 只读构建来源门，不启动 Runtime、采样或构建；禁止凭旧 EXE 哈希跳过来源核验。
function inspectCurrentSpeedSharedHost() {
  const admission = inspectCanonicalAdmission({ bindingProfile: "speed" });
  assert.equal(admission.artifactsValid, true);
  assert.equal(admission.preSamplingVersionQualified, true);
  assert.equal(admission.commonHostProvenance.v8Dependency?.kind, "shared-godottsx-v8");
  assert.equal(admission.buildVersions.godottsx.version, "13.6.233.17");
  assert.equal(admission.buildVersions.godotjs.version, "13.6.233.17");
  assert.equal(admission.commonHost.sha256, admission.commonHostProvenance.artifactSha256);
  return admission;
}

module.exports = { inspectCurrentSpeedSharedHost };
