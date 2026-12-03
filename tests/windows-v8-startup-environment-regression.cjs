"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { buildGodotJsRunnerCommand } = require("../tools/windows-v8-benchmark-core/godotjs-runner.cjs");
const { buildJsBradgeRunnerCommand } = require("../tools/windows-v8-benchmark-core/jsbradge-runner.cjs");
const root = path.resolve(__dirname, "..");
const fixture = fs.mkdtempSync(path.join(root, ".generated-checks/startup-environment-test-"));
const originalEnv = { ...process.env };
const builders = { godotjs: buildGodotJsRunnerCommand, jsbradge: buildJsBradgeRunnerCommand };
const environments = [];
try {
  for (const [engine, build] of Object.entries(builders)) {
    const options = { godotBin: path.join(fixture, "not-launched.exe"),
      projectDir: path.join(fixture, engine, "project"), outputPath: path.join(fixture, engine, "sample.json"),
      inheritProcessEnv: false, env: { APPDATA: "forbidden-personal-profile", AppData: "alias-must-not-win",
        LOCALAPPDATA: "forbidden-local-profile", localappdata: "alias-must-not-win", TEST_SENTINEL: "preserve" } };
    const command = build(options);
    assert.ok(command.env.APPDATA.startsWith(path.join(root, ".generated-checks") + path.sep),
      engine + " must override personal APPDATA with a workspace-owned directory");
    assert.ok(command.env.LOCALAPPDATA.startsWith(path.join(root, ".generated-checks") + path.sep));
    assert.equal(command.env.TEST_SENTINEL, "preserve");
    assert.equal(Object.keys(command.env).filter(key => key.toUpperCase() === "APPDATA").length, 1);
    assert.equal(Object.keys(command.env).filter(key => key.toUpperCase() === "LOCALAPPDATA").length, 1);
    assert.equal(build(options).env.APPDATA, command.env.APPDATA, "Preflight and launch must derive identical paths");
    assert.notEqual(build({ ...options, outputPath: options.outputPath + ".next-slot" }).env.APPDATA, command.env.APPDATA);
    assert.notEqual(build({ ...options, outputPath: path.join(fixture, "next-run", engine, "sample.json") }).env.APPDATA,
      command.env.APPDATA);
    assert.equal(fs.existsSync(command.env.APPDATA), false, "Command construction must remain read-only");
    environments.push({ engine, command });
  }
  assert.notEqual(environments[0].command.env.APPDATA, environments[1].command.env.APPDATA);
  assert.deepEqual({ ...process.env }, originalEnv, "Parent process environment must not be mutated");

  const { prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
  for (const { engine, command } of environments) {
    const prepared = prepareStartupEnvironment(command.env, engine);
    assert.ok(fs.statSync(prepared.userDataDir).isDirectory());
    assert.ok(fs.statSync(path.join(prepared.userDataDir, "logs")).isDirectory());
    assert.equal(prepareStartupEnvironment(command.env, engine).userDataDir, prepared.userDataDir);
    assert.deepEqual(fs.readdirSync(path.join(prepared.userDataDir, "logs")), []);
  }
  const blocked = builders.godotjs({ godotBin: path.join(fixture, "not-launched.exe"),
    outputPath: path.join(fixture, "blocked", "sample.json") });
  const blockedRoot = path.dirname(blocked.env.APPDATA);
  fs.mkdirSync(blockedRoot, { recursive: true });
  fs.writeFileSync(blocked.env.APPDATA, "not a directory", { flag: "wx" });
  assert.throws(() => prepareStartupEnvironment(blocked.env, "godotjs"), /not a directory/);
  assert.equal(fs.readFileSync(blocked.env.APPDATA, "utf8"), "not a directory");
  fs.unlinkSync(blocked.env.APPDATA);
  fs.symlinkSync(fixture, blocked.env.APPDATA, process.platform === "win32" ? "junction" : "dir");
  try {
    assert.throws(() => prepareStartupEnvironment(blocked.env, "godotjs"), /symlink|junction|reparse/i);
  } finally {
    fs.unlinkSync(blocked.env.APPDATA);
  }
  fs.rmdirSync(blockedRoot);
  assert.throws(() => prepareStartupEnvironment({ APPDATA: fixture, LOCALAPPDATA: fixture }, "godotjs"),
    /isolated user-data root/);
  const victim = path.join(fixture, "must-not-change.txt");
  fs.writeFileSync(victim, "unchanged", { flag: "wx" });
  const prepared = prepareStartupEnvironment(environments[0].command.env, "godotjs");
  for (const relative of ["logs/godot.log", "logs/godot-old.log", "startup-write-check.txt"]) {
    const leaf = path.join(prepared.userDataDir, relative);
    fs.linkSync(victim, leaf);
    try { assert.throws(() => prepareStartupEnvironment(environments[0].command.env, "godotjs"), /hardlink|linked file/); }
    finally { fs.unlinkSync(leaf); }
    assert.equal(fs.readFileSync(victim, "utf8"), "unchanged");
    fs.symlinkSync(fixture, leaf, process.platform === "win32" ? "junction" : "dir");
    try { assert.throws(() => prepareStartupEnvironment(environments[0].command.env, "godotjs"), /symlink|junction/); }
    finally { fs.unlinkSync(leaf); }
  }
  console.log(JSON.stringify({ ok: true, realBenchmarkProcesses: 0, rawTimingSamples: 0,
    checked: ["both-command-environments", "case-alias-removal", "stable-per-slot-paths", "parent-env-preserved",
      "writable-directories", "regular-file-rejected", "junction-rejected", "outside-root-rejected",
      "linked-write-target-rejected", "linked-target-preserved"] }));
} finally {
  for (const { command } of environments) {
    const userRoot = path.dirname(command.env.APPDATA);
    assert.ok(userRoot.startsWith(path.join(root, ".generated-checks") + path.sep));
    if (fs.existsSync(userRoot)) fs.rmSync(userRoot, { recursive: true });
  }
  assert.ok(fixture.startsWith(path.join(root, ".generated-checks") + path.sep));
  fs.rmSync(fixture, { recursive: true });
}
