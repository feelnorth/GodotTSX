#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const helperPath = path.join(root, "tests", "helpers", "godot-project-lock.cjs");
assert.ok(fs.existsSync(helperPath), "shared Godot project lock helper must exist.");
const { withGodotProjectLock } = require(helperPath);
process.env.JSBRADGE_GODOT_PROJECT_LOCK_TIMEOUT_MS = "1000";

for (const relativePath of [
  "tests/run-godot-windows-embedded-export.cjs",
  "tests/run-godot-android-embedded-export.cjs",
  "tests/run-godot-web-export.cjs",
  "tests/run-godot-ios-embedded-export.cjs",
  "tests/run-godot-macos-embedded-export.cjs",
]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(source, /withGodotProjectLock/, `${relativePath} must run through the shared Godot project lock.`);
  assert.match(source, /godot-js-bridge-demo/, `${relativePath} must lock the shared Godot project workspace.`);
}

for (const relativePath of [
  "tests/run-godot-jsbradge-script-template-validation.cjs",
]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(source, /--log-file/, `${relativePath} must use an explicit Godot log file instead of shared user://logs.`);
  assert.match(source, /\.generated-checks/, `${relativePath} must keep Godot logs inside repo-local generated checks.`);
  assert.match(source, /JSBRADGE_SCRIPT_TEMPLATE_OUTPUT_PATH/, `${relativePath} must pass a repo-local script template output path.`);
}

const scriptTemplateValidation = fs.readFileSync(
  path.join(root, "godot-js-bridge-demo", "tests", "headless_jsbradge_script_template_validation.gd"),
  "utf8",
);
assert.doesNotMatch(
  scriptTemplateValidation,
  /user:\/\/jsbradge_template_validation\.ts/,
  "script template validation must not write a fixed shared user:// file.",
);
assert.match(
  scriptTemplateValidation,
  /JSBRADGE_SCRIPT_TEMPLATE_OUTPUT_PATH/,
  "script template validation must read its output path from the runner environment.",
);

const helper = fs.readFileSync(helperPath, "utf8");
assert.match(helper, /fs\.mkdirSync\(lockPath/);
assert.match(helper, /fs\.rmSync\(lockPath/);
assert.match(helper, /Date\.now\(\) - startedAt/);
assert.match(helper, /JSBRADGE_GODOT_PROJECT_LOCK_TIMEOUT_MS/);
assert.match(helper, /removeStaleGodotProjectLock/);
assert.match(helper, /isInvalidGodotProjectLockStaleEnough/);
assert.match(helper, /processExists/);

const staleProjectPath = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-stale-godot-lock-"));
try {
  const lockPath = path.join(staleProjectPath, ".jsbradge-godot-export.lock");
  fs.mkdirSync(lockPath);
  fs.writeFileSync(path.join(lockPath, "owner.json"), JSON.stringify({
    pid: 99999999,
    startedAt: new Date(Date.now() - 3600000).toISOString(),
    projectPath: staleProjectPath,
  }, null, 2), "utf8");
  let called = false;
  const result = withGodotProjectLock(staleProjectPath, () => {
    called = true;
    return "stale-lock-cleared";
  });
  assert.equal(result, "stale-lock-cleared");
  assert.equal(called, true);
  assert.equal(fs.existsSync(lockPath), false);
} finally {
  fs.rmSync(staleProjectPath, { recursive: true, force: true });
}

for (const scenario of [
  {
    name: "empty-lock-dir",
    setup(lockPath) {
      fs.mkdirSync(lockPath);
    },
  },
  {
    name: "malformed-owner-json",
    setup(lockPath) {
      fs.mkdirSync(lockPath);
      fs.writeFileSync(path.join(lockPath, "owner.json"), "{not-json", "utf8");
    },
  },
  {
    name: "invalid-owner-pid",
    setup(lockPath) {
      fs.mkdirSync(lockPath);
      fs.writeFileSync(path.join(lockPath, "owner.json"), JSON.stringify({
        pid: "not-a-pid",
        startedAt: new Date(Date.now() - 3600000).toISOString(),
        projectPath: lockPath,
      }, null, 2), "utf8");
    },
  },
]) {
  const projectPath = fs.mkdtempSync(path.join(os.tmpdir(), `jsbradge-${scenario.name}-`));
  try {
    const lockPath = path.join(projectPath, ".jsbradge-godot-export.lock");
    scenario.setup(lockPath);
    markLockDirAsOld(lockPath);
    let called = false;
    const result = withGodotProjectLock(projectPath, () => {
      called = true;
      return `${scenario.name}-cleared`;
    });
    assert.equal(result, `${scenario.name}-cleared`);
    assert.equal(called, true);
    assert.equal(fs.existsSync(lockPath), false);
  } finally {
    fs.rmSync(projectPath, { recursive: true, force: true });
  }
}

console.log("Godot export lock regression passed.");

function markLockDirAsOld(lockPath) {
  const oldTime = new Date(Date.now() - 3600000);
  fs.utimesSync(lockPath, oldTime, oldTime);
}
