"use strict";

// Explicit official-engine validation. The previous shared-Host admission is
// still used by historical tests unless the caller selects the official binary.
const fs = require("node:fs"), path = require("node:path");
const crypto = require("node:crypto"), assert = require("node:assert/strict");
const root = path.resolve(__dirname, "../..");
const officialSha256 = "9dece0030aca9d4bb0d47f50ae8529cfaec6520eb7b3a7056193fb44e9e2fc27";
const archiveSha512 = "4b99c9a34e585c64a3838f34b0e67e4e029c978ff1ac25d357be2449bd5fafafac068f2a37c0c16a00b771683259cf867bfd027cc1d9814dab631f4516382efd";
const officialReleases = new Map([
  [officialSha256, {archiveSha512, receipt: "official-godot.json"}],
  ["975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0", {
    archiveSha512: "01c3bc0ede0f8771e810832fb92ce52a3a4352af7b7ac32a81a8edf05bb30760f56a6ab7e17cebc80b81c4f609a95c24c2fdbbe6929ac4e0285cb8f654b56d78",
    receipt: "official-standard-godot.json",
  }],
  ["3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1", {
    templateEntry: true, receipt: "official-export-template.json",
  }],
]);
const sha = file => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

function inspectCurrentValidationHost(selected = process.env.GODOTTSX_OFFICIAL_GODOT_BIN) {
  if (!selected) {
    selected = [
      path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
      path.join(root, ".tools/godot-dotnet/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe"),
    ].find(candidate => fs.existsSync(candidate));
  }
  if (!selected) return require("./v8-current-shared-host.cjs").inspectCurrentSpeedSharedHost();
  const binary = fs.realpathSync(selected);
  const binarySha256 = sha(binary);
  const release = officialReleases.get(binarySha256);
  assert.ok(release, "必须使用核对过官方发布压缩包的原版 Godot。");
  const receipt = path.join(root, "artifacts/windows-v8-public-gdextension/20261030-01", release.receipt);
  let provenance = JSON.parse(fs.readFileSync(receipt, "utf8"));
  if (release.templateEntry) {
    assert.equal(provenance.kind, "official-godot-export-template-entry");
    assert.equal(provenance.passed, true);
    assert.equal(provenance.officialEntrySha256, binarySha256);
    assert.equal(provenance.installedSha256, binarySha256);
    assert.equal(provenance.entry.name, "templates/windows_release_x86_64.exe");
    provenance = {...provenance, artifactSha256: binarySha256, artifactPath: binary,
      distribution: "windows-release-x86_64", sharedHost: false};
  } else {
    assert.equal(provenance.kind, "official-godot-release");
    assert.equal(provenance.archiveSha512, release.archiveSha512);
    assert.equal(provenance.artifactSha256, binarySha256);
    assert.equal(provenance.archiveEntryVerified, true);
  }
  return {
    validationHostKind: "official-gdextension",
    // Keep the consumer data shape, without manufacturing shared-Host claims.
    commonHost: {path: binary, realPath: binary, sha256: binarySha256},
    commonHostProvenance: provenance,
    provenancePath: receipt,
  };
}

module.exports = {inspectCurrentValidationHost};
