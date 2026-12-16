const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");

const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
  path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64.exe"),
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
  "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
  path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  "godot",
  "godot4",
].filter(Boolean);

function existsOrCommand(candidate) {
  return candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate);
}

const godot = candidates.find(existsOrCommand);
assert.ok(godot, "未找到 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");

const runtimeProbeNodeModuleShim = path.join(
  projectPath,
  "native-js",
  "runtime-probe",
  "node_modules",
  "godottsx",
  "godot.js",
);
if (!fs.existsSync(runtimeProbeNodeModuleShim)) {
  fs.mkdirSync(path.dirname(runtimeProbeNodeModuleShim), { recursive: true });
  fs.writeFileSync(
    runtimeProbeNodeModuleShim,
    '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n',
    "utf8",
  );
}

const godotUserHome = path.join(root, ".generated-checks", "godot-user-home", "embedded-js-runtime-validation");
fs.rmSync(godotUserHome, { recursive: true, force: true });
fs.mkdirSync(path.join(godotUserHome, "xdg-config"), { recursive: true });
const logFile = path.join(godotUserHome, "embedded-js-runtime-validation.log");

const result = spawnSync(godot, [
  "--headless",
  "--path",
  projectPath,
  "--log-file",
  logFile,
  "--script",
  "res://tests/headless_embedded_js_runtime_validation.gd",
], {
  cwd: root,
  env: {
    ...process.env,
    APPDATA: godotUserHome,
    XDG_CONFIG_HOME: path.join(godotUserHome, "xdg-config"),
  },
  encoding: "utf8",
  timeout: 120000,
  windowsHide: true,
});

if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
if (result.error) {
  throw result.error;
}

assert.equal(result.status, 0, result.stderr || result.stdout);
assert.match(result.stdout + result.stderr, /embedded_js_runtime_validation_passed/);
console.log("Godot embedded JS runtime validation passed.");
