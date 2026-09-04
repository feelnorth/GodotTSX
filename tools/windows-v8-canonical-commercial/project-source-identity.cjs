#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const MINIGAME_RESOURCES_MANIFEST_PATH =
  "sample-game/windows-v8-benchmark/jsbradge.minigame-resources.json";
const MINIGAME_RESOURCES_NORMALIZATION = "omit-generatedAt-and-sourceDir-v1";
const MINIGAME_RESOURCES_KEYS = Object.freeze([
  "commercial",
  "defaultResourceGenerated",
  "generatedAt",
  "generatedBy",
  "mode",
  "resources",
  "sourceDir",
]);

function createProjectSourceIdentity(generatedInputs, options = {}) {
  assertPlainObject(generatedInputs, "generatedInputs");
  assert.equal(typeof generatedInputs.rootRealPath, "string", "generatedInputs.rootRealPath");
  const rootRealPath = fs.realpathSync.native(generatedInputs.rootRealPath);
  const projectPathNormalization = resolveProjectPathNormalization(rootRealPath, options.projectRealPath);
  assert.ok(Array.isArray(generatedInputs.files) && generatedInputs.files.length > 0, "generatedInputs.files");
  const canonicalFiles = [];
  const volatileManifestEvidence = [];
  const sortedFiles = [...generatedInputs.files].sort((left, right) => left.path.localeCompare(right.path));
  assert.equal(new Set(sortedFiles.map(file => file.path)).size, sortedFiles.length, "generated input paths must be unique");
  for (const file of sortedFiles) {
    validateFileEvidence(file);
    const canonicalPath = normalizeProjectFilePath(file.path, projectPathNormalization);
    if (canonicalPath !== MINIGAME_RESOURCES_MANIFEST_PATH) {
      canonicalFiles.push({ path: canonicalPath, bytes: file.bytes, sha256: file.sha256 });
      continue;
    }
    const manifest = readAndValidateMinigameResourcesManifest(rootRealPath, file);
    canonicalFiles.push({
      path: MINIGAME_RESOURCES_MANIFEST_PATH,
      normalization: MINIGAME_RESOURCES_NORMALIZATION,
      semanticSha256: manifest.semanticSha256,
    });
    volatileManifestEvidence.push(manifest.evidence);
  }
  assert.ok(
    volatileManifestEvidence.length <= 1,
    `${MINIGAME_RESOURCES_MANIFEST_PATH} must appear at most once`,
  );
  const projectSourceSha256 = sha256Json(canonicalFiles);
  return {
    projectSourceSha256,
    evidence: {
      schema: "jsbradge-benchmark-project-source-identity-v1",
      algorithm: "all-files-byte-exact-with-one-frozen-volatile-manifest-v1",
      fileCount: canonicalFiles.length,
      projectSourceSha256,
      projectPathNormalization,
      volatileManifestEvidence,
    },
  };
}

function readAndValidateMinigameResourcesManifest(rootRealPath, file) {
  const absolutePath = path.resolve(rootRealPath, ...MINIGAME_RESOURCES_MANIFEST_PATH.split("/"));
  assertPathWithin(rootRealPath, absolutePath, "minigame resources manifest");
  const stat = fs.lstatSync(absolutePath);
  assert.equal(stat.isSymbolicLink(), false, "minigame resources manifest must not be a symlink");
  assert.equal(stat.isFile(), true, "minigame resources manifest must be a file");
  assert.equal(stat.size, file.bytes, "minigame resources manifest bytes changed");
  assert.equal(sha256File(absolutePath), file.sha256, "minigame resources manifest SHA changed");
  const value = JSON.parse(fs.readFileSync(absolutePath, "utf8").replace(/^\uFEFF/u, ""));
  assertPlainObject(value, "minigame resources manifest");
  assert.deepEqual(Object.keys(value).sort(), [...MINIGAME_RESOURCES_KEYS], "minigame resources manifest keys");
  assert.equal(value.generatedBy, "JsBradge build-minigame-js-resources");
  assert.equal(value.mode, "copy");
  assert.equal(value.commercial, true);
  assert.equal(value.defaultResourceGenerated, false);
  assert.equal(typeof value.generatedAt, "string");
  assert.equal(new Date(value.generatedAt).toISOString(), value.generatedAt, "generatedAt must be canonical ISO-8601");
  assert.equal(typeof value.sourceDir, "string");
  assert.equal(path.isAbsolute(value.sourceDir), true, "sourceDir must be absolute");
  assert.ok(Array.isArray(value.resources) && value.resources.length > 0, "resources must be non-empty");
  assert.equal(value.resources.every(resource => typeof resource === "string" && resource.length > 0), true);
  assert.equal(new Set(value.resources).size, value.resources.length, "resources must be unique");
  const semanticValue = {
    generatedBy: value.generatedBy,
    mode: value.mode,
    commercial: value.commercial,
    defaultResourceGenerated: value.defaultResourceGenerated,
    resources: [...value.resources],
  };
  const semanticSha256 = sha256Json(semanticValue);
  return {
    semanticSha256,
    evidence: {
      path: MINIGAME_RESOURCES_MANIFEST_PATH,
      bytes: file.bytes,
      sha256: file.sha256,
      normalization: MINIGAME_RESOURCES_NORMALIZATION,
      omittedFields: ["generatedAt", "sourceDir"],
      generatedAt: value.generatedAt,
      sourceDir: value.sourceDir,
      semanticSha256,
    },
  };
}

function validateProjectSourceIdentityEvidence(value, expectedSha256, label = "project source identity") {
  assertPlainObject(value, label);
  assert.equal(value.schema, "jsbradge-benchmark-project-source-identity-v1", `${label}.schema`);
  assert.equal(value.algorithm, "all-files-byte-exact-with-one-frozen-volatile-manifest-v1", `${label}.algorithm`);
  assert.ok(Number.isSafeInteger(value.fileCount) && value.fileCount > 0, `${label}.fileCount`);
  assertSha(value.projectSourceSha256, `${label}.projectSourceSha256`);
  assert.equal(value.projectSourceSha256, expectedSha256, `${label}.projectSourceSha256 mismatch`);
  assertPlainObject(value.projectPathNormalization, `${label}.projectPathNormalization`);
  assert.equal(typeof value.projectPathNormalization.originalProjectPrefix, "string");
  assert.equal(value.projectPathNormalization.canonicalProjectPrefix, "benchmark-project");
  assert.ok(Array.isArray(value.volatileManifestEvidence), `${label}.volatileManifestEvidence`);
  assert.ok(value.volatileManifestEvidence.length <= 1, `${label}.volatileManifestEvidence length`);
  for (const manifest of value.volatileManifestEvidence) {
    assertPlainObject(manifest, `${label}.volatileManifestEvidence`);
    assert.equal(manifest.path, MINIGAME_RESOURCES_MANIFEST_PATH);
    assert.equal(manifest.normalization, MINIGAME_RESOURCES_NORMALIZATION);
    assert.deepEqual(manifest.omittedFields, ["generatedAt", "sourceDir"]);
    assert.ok(Number.isSafeInteger(manifest.bytes) && manifest.bytes > 0);
    assertSha(manifest.sha256, `${label}.volatile sha256`);
    assertSha(manifest.semanticSha256, `${label}.volatile semanticSha256`);
    assert.equal(new Date(manifest.generatedAt).toISOString(), manifest.generatedAt);
    assert.equal(path.isAbsolute(manifest.sourceDir), true);
  }
  return value;
}

function resolveProjectPathNormalization(rootRealPath, projectRealPathValue) {
  if (!projectRealPathValue) {
    return { originalProjectPrefix: "", canonicalProjectPrefix: "benchmark-project" };
  }
  const projectRealPath = fs.realpathSync.native(projectRealPathValue);
  assertPathWithin(rootRealPath, projectRealPath, "benchmark project path");
  return {
    originalProjectPrefix: normalizePath(path.relative(rootRealPath, projectRealPath)),
    canonicalProjectPrefix: "benchmark-project",
  };
}

function normalizeProjectFilePath(value, normalization) {
  const filePath = normalizePath(value);
  const prefix = normalization.originalProjectPrefix;
  if (!prefix) return filePath;
  if (filePath === prefix) return normalization.canonicalProjectPrefix;
  if (filePath.startsWith(`${prefix}/`)) {
    return `${normalization.canonicalProjectPrefix}/${filePath.slice(prefix.length + 1)}`;
  }
  return filePath;
}

function validateFileEvidence(file) {
  assertPlainObject(file, "generated input file");
  assert.equal(typeof file.path, "string", "generated input file path");
  assert.ok(file.path.length > 0, "generated input file path");
  assert.equal(normalizePath(file.path).startsWith("../"), false, "generated input file path traversal");
  assert.ok(Number.isSafeInteger(file.bytes) && file.bytes >= 0, "generated input file bytes");
  assertSha(file.sha256, "generated input file sha256");
}

function assertPathWithin(rootPath, targetPath, label) {
  const relative = path.relative(rootPath, targetPath);
  assert.equal(relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative)), true, `${label} escapes root`);
}

function assertPlainObject(value, label) {
  assert.ok(value && typeof value === "object" && !Array.isArray(value), `${label} must be an object`);
}

function assertSha(value, label) {
  assert.match(String(value || ""), /^[0-9a-f]{64}$/u, label);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function sha256Json(value) {
  return crypto.createHash("sha256").update(JSON.stringify(value), "utf8").digest("hex");
}

function normalizePath(value) {
  return String(value).replace(/\\/gu, "/");
}

module.exports = {
  MINIGAME_RESOURCES_MANIFEST_PATH,
  MINIGAME_RESOURCES_NORMALIZATION,
  createProjectSourceIdentity,
  validateProjectSourceIdentityEvidence,
};
