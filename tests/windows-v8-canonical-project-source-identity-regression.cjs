#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  MINIGAME_RESOURCES_MANIFEST_PATH,
  createProjectSourceIdentity,
  validateProjectSourceIdentityEvidence,
} = require("../tools/windows-v8-canonical-commercial/project-source-identity.cjs");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-project-source-identity-"));
try {
  const first = fixture(path.join(tempRoot, "first"), "2026-08-21T00:00:00.000Z", path.join(tempRoot, "source-a"));
  const second = fixture(path.join(tempRoot, "second"), "2026-08-21T00:01:00.000Z", path.join(tempRoot, "source-b"));
  assert.notEqual(first.manifestSha256, second.manifestSha256);
  assert.equal(first.identity.projectSourceSha256, second.identity.projectSourceSha256);
  validateProjectSourceIdentityEvidence(first.identity.evidence, first.identity.projectSourceSha256);
  assert.equal(first.identity.evidence.volatileManifestEvidence[0].sha256, first.manifestSha256);
  assert.deepEqual(first.identity.evidence.volatileManifestEvidence[0].omittedFields, ["generatedAt", "sourceDir"]);

  const changedResources = fixture(
    path.join(tempRoot, "changed-resources"),
    "2026-08-21T00:02:00.000Z",
    path.join(tempRoot, "source-c"),
    ["entry.js", "semantic-change.js"],
  );
  assert.notEqual(first.identity.projectSourceSha256, changedResources.identity.projectSourceSha256);

  const extraField = fixture(path.join(tempRoot, "extra-field"), "2026-08-21T00:03:00.000Z", path.join(tempRoot, "source-d"), null, {
    unexpected: true,
  });
  assert.throws(() => createProjectSourceIdentity(extraField.generatedInputs), /keys/u);

  const changedOrdinary = fixture(path.join(tempRoot, "changed-ordinary"), "2026-08-21T00:04:00.000Z", path.join(tempRoot, "source-e"));
  fs.writeFileSync(path.join(changedOrdinary.root, "entry.js"), "changed\n", "utf8");
  changedOrdinary.generatedInputs.files = manifest(changedOrdinary.root);
  const changedOrdinaryIdentity = createProjectSourceIdentity(changedOrdinary.generatedInputs);
  assert.notEqual(first.identity.projectSourceSha256, changedOrdinaryIdentity.projectSourceSha256);

  const armA = prefixedFixture(path.join(tempRoot, "arm-a"), "godotjs");
  const armB = prefixedFixture(path.join(tempRoot, "arm-b"), "jsbradge");
  assert.equal(armA.identity.projectSourceSha256, armB.identity.projectSourceSha256);
  assert.equal(armA.identity.evidence.projectPathNormalization.originalProjectPrefix, "godotjs");
  assert.equal(armB.identity.evidence.projectPathNormalization.originalProjectPrefix, "jsbradge");
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}

console.log("Windows V8 canonical 项目语义指纹回归通过。");

function fixture(root, generatedAt, sourceDir, resources = null, extra = null) {
  fs.mkdirSync(path.join(root, path.dirname(MINIGAME_RESOURCES_MANIFEST_PATH)), { recursive: true });
  fs.writeFileSync(path.join(root, "entry.js"), "stable\n", "utf8");
  const value = {
    generatedBy: "JsBradge build-minigame-js-resources",
    generatedAt,
    sourceDir,
    mode: "copy",
    commercial: true,
    defaultResourceGenerated: false,
    resources: resources || ["entry.js"],
    ...(extra || {}),
  };
  const manifestPath = path.join(root, ...MINIGAME_RESOURCES_MANIFEST_PATH.split("/"));
  fs.writeFileSync(manifestPath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  const generatedInputs = { rootRealPath: root, files: manifest(root) };
  let identity = null;
  if (!extra) identity = createProjectSourceIdentity(generatedInputs, { projectRealPath: root });
  return { root, generatedInputs, identity, manifestSha256: sha256File(manifestPath) };
}

function prefixedFixture(root, projectPrefix) {
  const projectRoot = path.join(root, projectPrefix);
  fs.mkdirSync(projectRoot, { recursive: true });
  fs.writeFileSync(path.join(projectRoot, "project.godot"), "[application]\n", "utf8");
  fs.mkdirSync(path.join(root, path.dirname(MINIGAME_RESOURCES_MANIFEST_PATH)), { recursive: true });
  const manifestPath = path.join(root, ...MINIGAME_RESOURCES_MANIFEST_PATH.split("/"));
  fs.writeFileSync(manifestPath, `${JSON.stringify({
    generatedBy: "JsBradge build-minigame-js-resources",
    generatedAt: "2026-08-21T00:00:00.000Z",
    sourceDir: path.join(root, "source"),
    mode: "copy",
    commercial: true,
    defaultResourceGenerated: false,
    resources: ["entry.js"],
  }, null, 2)}\n`, "utf8");
  const files = [
    { relativePath: `${projectPrefix}/project.godot`, filePath: path.join(projectRoot, "project.godot") },
    { relativePath: MINIGAME_RESOURCES_MANIFEST_PATH, filePath: manifestPath },
  ].map(item => ({
    path: item.relativePath,
    bytes: fs.statSync(item.filePath).size,
    sha256: sha256File(item.filePath),
  }));
  return {
    identity: createProjectSourceIdentity(
      { rootRealPath: root, files },
      { projectRealPath: projectRoot },
    ),
  };
}

function manifest(root) {
  return ["entry.js", MINIGAME_RESOURCES_MANIFEST_PATH].map(relativePath => {
    const filePath = path.join(root, ...relativePath.split("/"));
    return { path: relativePath, bytes: fs.statSync(filePath).size, sha256: sha256File(filePath) };
  });
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}
