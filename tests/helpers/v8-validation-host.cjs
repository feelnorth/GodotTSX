"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const receipts = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01");
const standardEditor = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
const releases = new Map([
  ["975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0", {
    receipt: "official-standard-godot.json",
    archiveSha512: "01c3bc0ede0f8771e810832fb92ce52a3a4352af7b7ac32a81a8edf05bb30760f56a6ab7e17cebc80b81c4f609a95c24c2fdbbe6929ac4e0285cb8f654b56d78",
  }],
  ["9dece0030aca9d4bb0d47f50ae8529cfaec6520eb7b3a7056193fb44e9e2fc27", {
    receipt: "official-godot.json",
    archiveSha512: "4b99c9a34e585c64a3838f34b0e67e4e029c978ff1ac25d357be2449bd5fafafac068f2a37c0c16a00b771683259cf867bfd027cc1d9814dab631f4516382efd",
  }],
]);

function inspectCurrentValidationHost(selected = process.env.GODOTTSX_OFFICIAL_GODOT_BIN || standardEditor) {
  const requested = path.resolve(root, selected);
  assert.ok(fs.statSync(requested, {throwIfNoEntry: false})?.isFile(), "缺少官方 Godot 4.6.2 编辑器：" + requested);
  const binary = fs.realpathSync(requested);
  const sha256 = crypto.createHash("sha256").update(fs.readFileSync(binary)).digest("hex");
  const release = releases.get(sha256);
  assert.ok(release, "官方 Godot 4.6.2 编辑器 SHA256 不匹配：" + binary);
  const provenancePath = path.join(receipts, release.receipt);
  const provenance = JSON.parse(fs.readFileSync(provenancePath, "utf8"));
  assert.equal(provenance.kind, "official-godot-release", provenancePath);
  assert.equal(provenance.releaseTag, "4.6.2-stable", provenancePath);
  assert.equal(provenance.archiveSha512, release.archiveSha512, provenancePath);
  assert.equal(provenance.archiveEntryVerified, true, provenancePath);
  assert.equal(provenance.artifactSha256, sha256, binary + " / " + provenancePath);
  return {validationHostKind: "official-gdextension", commonHost: {path: binary, realPath: binary, sha256},
    commonHostProvenance: provenance, provenancePath};
}

module.exports = {inspectCurrentValidationHost};
