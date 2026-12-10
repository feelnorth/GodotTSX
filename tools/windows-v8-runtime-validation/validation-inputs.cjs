"use strict";

const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const crypto = require("node:crypto");
const { assertNativeRuntimeArtifactFresh, windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths } = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {inspectCurrentValidationHost} = require("../../tests/helpers/v8-validation-host.cjs");
const sha = p => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function parseSelectionArgument(argument, options) {
  if (argument.startsWith("--binding-profile=")) {
    options.bindingProfile = argument.slice("--binding-profile=".length);
    assert.ok(["compact", "speed"].includes(options.bindingProfile), "仅允许compact或speed。");
    return true;
  }
  if (argument === "--common-host") { options.commonHost = true; return true; }
  if (argument === "--public-gdextension") { options.typedHostMode = "public-gdextension"; return true; }
  return false;
}

function resolveValidationInputs(root, options = {}, { includeProbes = false } = {}) {
  const bindingProfile = options.bindingProfile || "compact";
  assert.ok(["compact", "speed"].includes(bindingProfile));
  const releaseDefinition = windowsV8RuntimeArtifactDefinition(root, { bindingProfile });
  const releasePath = options.runtimeArtifactPath || releaseDefinition.artifactPath;
  let releaseProvenance, hostPath, hostProvenancePath, hostProvenance;
  if (options.commonHost) {
    const { inspectCanonicalAdmission } = require("../windows-v8-canonical-commercial/run-common-host-mechanisms.cjs");
    const admission = inspectCanonicalAdmission({
      bindingProfile,
      runtimeDll: releasePath,
      ...(options.typedHostMode ? { typedHostMode: options.typedHostMode } : {}),
    });
    assert.equal(admission.artifactsValid, true);
    assert.equal(admission.preSamplingVersionQualified, true);
    assert.equal(admission.commonHostProvenance.v8Dependency?.kind, "shared-godottsx-v8");
    releaseProvenance = admission.runtime.provenance;
    hostPath = admission.commonHost.realPath;
    hostProvenance = admission.commonHostProvenance;
    hostProvenancePath = path.join(root, ".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json");
  } else {
    releaseProvenance = assertNativeRuntimeArtifactFresh({ root, artifactPath: releasePath,
      artifactLabel: "windows-v8-validation-release", requireProvenance: true,
      expectedBuild: releaseDefinition.build, buildInputPaths: windowsV8RuntimeBuildInputPaths(root) }).provenance;
    const editor = inspectCurrentValidationHost();
    hostPath = editor.commonHost.realPath;
    hostProvenancePath = editor.provenancePath;
    hostProvenance = editor.commonHostProvenance;
  }
  assert.equal(sha(hostPath), hostProvenance.artifactSha256);
  assert.equal(releaseProvenance.build.bindingProfile, bindingProfile);
  assert.equal(releaseProvenance.build.testProbes, false);
  const probeDefinition = windowsV8RuntimeArtifactDefinition(root, { bindingProfile, testProbes: true });
  let probeProvenance = null;
  if (includeProbes) {
    probeProvenance = assertNativeRuntimeArtifactFresh({ root, artifactPath: probeDefinition.artifactPath,
      artifactLabel: "windows-v8-validation-probes", requireProvenance: true,
      expectedBuild: probeDefinition.build, buildInputPaths: windowsV8RuntimeBuildInputPaths(root) }).provenance;
    assert.equal(probeProvenance.sourceFingerprint, releaseProvenance.sourceFingerprint);
  }
  return { bindingProfile, commonHost: options.commonHost === true,
    releasePath, releaseProvenance, probePath: probeDefinition.artifactPath, probeProvenance,
    hostPath, hostProvenancePath, hostProvenance };
}

module.exports = { parseSelectionArgument, resolveValidationInputs };
