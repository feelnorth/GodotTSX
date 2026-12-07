"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const workspace = path.resolve(__dirname, "../..");
const USER_DATA_ROOT = path.join(workspace, ".generated-checks/windows-v8-userdata");
const APPLICATION_NAMES = Object.freeze({
  godotjs: "GodotTSX GodotJS Benchmark Core",
  godottsx: "GodotTSX Benchmark Core",
});

// Keep mutable logs outside staged-project input manifests and keep paths short
// enough for Godot's Windows file APIs. The complete output path identifies the
// run and slot; the engine is included even if callers share an output path.
function buildStartupEnvironment(engine, outputPath, inheritedEnv = process.env, overrides = {}) {
  assert.ok(Object.hasOwn(APPLICATION_NAMES, engine), "Unknown startup engine");
  const normalizedOutput = path.resolve(outputPath).replaceAll("\\", "/");
  const identity = engine + "\n" + (process.platform === "win32" ? normalizedOutput.toLowerCase() : normalizedOutput);
  const userRoot = path.join(USER_DATA_ROOT, crypto.createHash("sha256").update(identity).digest("hex"));
  const env = { ...inheritedEnv, ...overrides };
  for (const key of Object.keys(env)) {
    if (["APPDATA", "LOCALAPPDATA"].includes(key.toUpperCase())) delete env[key];
  }
  return { ...env, APPDATA: path.join(userRoot, "roaming"), LOCALAPPDATA: path.join(userRoot, "local") };
}

function ensureWorkspaceDirectory(directory) {
  const relative = path.relative(workspace, path.resolve(directory));
  assert.ok(relative && relative !== ".." && !relative.startsWith(".." + path.sep) && !path.isAbsolute(relative),
    "Directory must be inside the workspace");
  let current = workspace;
  for (const segment of relative.split(path.sep)) {
    current = path.join(current, segment);
    try { fs.mkdirSync(current); } catch (error) { if (error.code !== "EEXIST") throw error; }
    const info = fs.lstatSync(current);
    assert.equal(info.isSymbolicLink(), false, "Refusing symlink/junction in startup directory: " + current);
    assert.ok(info.isDirectory(), "Startup path is not a directory: " + current);
    assert.equal(path.resolve(fs.realpathSync.native(current)).toLowerCase(), current.toLowerCase(),
      "Refusing redirected/reparse startup directory: " + current);
  }
  return path.resolve(directory);
}

function assertWritableDirectory(directory) {
  ensureWorkspaceDirectory(directory);
  const probe = path.join(directory, ".startup-write-" + crypto.randomUUID());
  // Exclusive creation; only this call's probe is removed, never existing logs.
  fs.writeFileSync(probe, "startup-write-check\n", { flag: "wx" });
  try { assert.equal(fs.readFileSync(probe, "utf8"), "startup-write-check\n"); }
  finally { fs.unlinkSync(probe); }
}

function startupEnvironmentEvidence(env) {
  const evidence = {
    APPDATA: env.APPDATA,
    LOCALAPPDATA: env.LOCALAPPDATA,
  };
  for (const key of [
    "GODOTTSX_ENGINE_TYPED_HOST_MODE",
    "GODOTTSX_V8_STRONG_NON_REF_WRAPPERS",
  ]) {
    if (Object.hasOwn(env, key)) evidence[key] = env[key];
  }
  return evidence;
}

function assertSafeExistingWriteTarget(file) {
  let info;
  try { info = fs.lstatSync(file); } catch (error) { if (error.code === "ENOENT") return; throw error; }
  assert.equal(info.isSymbolicLink(), false, "Refusing symlink/junction write target: " + file);
  assert.ok(info.isFile(), "Startup write target is not a regular file: " + file);
  assert.equal(info.nlink, 1, "Refusing hardlink/linked file write target: " + file);
  assert.equal(path.resolve(fs.realpathSync.native(file)).toLowerCase(), path.resolve(file).toLowerCase(),
    "Refusing redirected/reparse write target: " + file);
}

function prepareStartupEnvironment(env, engine) {
  assert.ok(Object.hasOwn(APPLICATION_NAMES, engine), "Unknown startup engine");
  const userRoot = path.dirname(path.resolve(env.APPDATA || "."));
  assert.equal(path.dirname(userRoot), USER_DATA_ROOT, "Expected isolated user-data root");
  assert.match(path.basename(userRoot), /^[a-f0-9]{64}$/, "Expected isolated user-data identity");
  assert.equal(env.APPDATA, path.join(userRoot, "roaming"), "Expected isolated APPDATA");
  assert.equal(env.LOCALAPPDATA, path.join(userRoot, "local"), "Expected isolated LOCALAPPDATA");
  const userDataDir = path.join(env.APPDATA, "Godot/app_userdata", APPLICATION_NAMES[engine]);
  for (const directory of [env.APPDATA, env.LOCALAPPDATA, userDataDir, path.join(userDataDir, "logs")]) {
    assertWritableDirectory(directory);
  }
  // Check existing rotation targets as well as the active log. Directory-only
  // checks cannot prevent a logger from following a linked file on open(WRITE).
  for (const name of fs.readdirSync(path.join(userDataDir, "logs"))) {
    assertSafeExistingWriteTarget(path.join(userDataDir, "logs", name));
  }
  assertSafeExistingWriteTarget(path.join(userDataDir, "startup-write-check.txt"));
  return { ...startupEnvironmentEvidence(env), userDataDir };
}

module.exports = { APPLICATION_NAMES, USER_DATA_ROOT, buildStartupEnvironment, ensureWorkspaceDirectory,
  prepareStartupEnvironment, startupEnvironmentEvidence };
