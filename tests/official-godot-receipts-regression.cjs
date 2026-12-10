"use strict";

const assert = require("node:assert/strict");
const {spawnSync} = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const generator = "tools/windows-v8-public-gdextension/official-godot-receipts.cjs";
const editorHelper = "tests/helpers/v8-validation-host.cjs";
const templateHelper = "tools/windows-v8-public-gdextension/verify-official-template.cjs";
const editorDir = ".tools/godot-standard-4.6.2";

function runReceiptRegression(regenerate) {
  const checks = path.join(root, ".generated-checks");
  fs.mkdirSync(checks, {recursive: true});
  const copy = fs.mkdtempSync(path.join(checks, "official-godot-test-"));
  try {
    for (const file of [generator, editorHelper, templateHelper]) {
      const dest = path.join(copy, file);
      fs.mkdirSync(path.dirname(dest), {recursive: true});
      fs.copyFileSync(path.join(root, file), dest);
    }
    const official = require(path.join(root, generator));
    const editorName = "Godot_v4.6.2-stable_win64.exe";
    let installed = path.resolve(root, official.defaultEditor());
    if (regenerate) {
      fs.mkdirSync(path.join(copy, editorDir), {recursive: true});
      installed = path.join(copy, editorDir, editorName);
      fs.linkSync(path.join(root, editorDir, editorName), installed);
    }
    const template = require(path.join(copy, generator)).defaultTemplate();
    const components = [
      {read: () => require(path.join(copy, editorHelper)).inspectCurrentValidationHost(installed), names: ["official-standard-godot.json", "official-godot.json"]},
      {read: () => require(path.join(copy, templateHelper)).inspectOfficialWindowsTemplate(template), names: ["official-export-template.json"]},
    ];
    const receiptDir = path.join(copy, ".generated-checks/official-godot-4.6.2");
    for (const {read, names} of components) {
      assert.throws(read, error => names.some(name => error.message.includes(path.join(receiptDir, name))) &&
        error.message.includes("node " + generator));
    }
    if (!regenerate) return;

    for (const name of [editorName + ".zip", "Godot_v4.6.2-stable_export_templates.tpz"]) {
      const archive = path.join(root, editorDir, name);
      if (fs.existsSync(archive)) fs.linkSync(archive, path.join(copy, editorDir, name));
    }
    const run = (...args) => spawnSync(process.execPath, [generator, ...args], {
      cwd: copy, env: {...process.env, GODOTTSX_OFFICIAL_GODOT_BIN: installed}, encoding: "utf8", windowsHide: true,
    });
    for (let pass = 0; pass < 2; pass++) {
      const result = run();
      assert.ifError(result.error);
      assert.equal(result.status, 0, result.stderr);
      for (const {read, names} of components) {
        const admitted = read();
        assert.equal(admitted.provenancePath, path.join(receiptDir, names[0]));
        assert.equal(admitted.commonHost.sha256, admitted.commonHostProvenance.officialEntrySha256);
        if (pass === 0) {
          const changed = {...admitted.commonHostProvenance, archiveEntryVerified: false};
          fs.writeFileSync(admitted.provenancePath, JSON.stringify(changed));
          assert.throws(read);
        }
      }
    }
    const bad = path.join(copy, "damaged.exe");
    fs.writeFileSync(bad, "damaged");
    for (const component of ["editor", "template"]) {
      const result = run("--" + component, bad);
      assert.ifError(result.error);
      assert.equal(result.status, 1);
      assert.ok(result.stderr.includes("SHA256"));
    }
    const archive = path.join(copy, editorDir, editorName + ".zip");
    // Unlink just the scratch hard link before creating a damaged full archive.
    fs.rmSync(archive, {force: true});
    fs.writeFileSync(archive, "damaged");
    const damaged = run("--editor", installed);
    assert.ifError(damaged.error);
    assert.equal(damaged.status, 1);
    assert.ok(damaged.stderr.includes("SHA512"));
    for (const {read} of components) read();
  } finally {
    fs.rmSync(copy, {recursive: true, force: true});
  }
}

module.exports = {runReceiptRegression};
if (require.main === module) {
  runReceiptRegression(process.argv.includes("--regenerate"));
  console.log("官方编辑器和 Windows 模板回执回归通过。");
}
