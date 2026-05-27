const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const scriptPath = "res://tests/headless_basketball_validation.gd";

const candidates = [
  process.env.GODOT_BIN,
  process.env.GODOT4_BIN,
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
if (!godot) {
  console.error("Godot executable not found. Set GODOT_BIN or install Godot under D:\\soft\\Godot_v4.6.2.");
  process.exit(1);
}

const result = spawnSync(
  godot,
  ["--headless", "--path", projectPath, "--script", scriptPath, "--quit-after", "1000"],
  {
    cwd: projectPath,
    encoding: "utf8",
    stdio: "pipe",
  },
);

if (result.stdout) {
  process.stdout.write(result.stdout);
}
if (result.stderr) {
  process.stderr.write(result.stderr);
}
if (result.error) {
  console.error(result.error.message);
  process.exit(1);
}
const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`;
if (/SCRIPT ERROR|SCRIPT ERROR:|Parse Error|ERROR: Failed to load script|\[FAIL\]/.test(output)) {
  console.error("Godot Basketball validation reported script errors or failed assertions.");
  process.exit(1);
}
if (!output.includes("Godot Puerts Basketball migration headless validation passed.")) {
  console.error("Godot Basketball validation did not print the success sentinel.");
  process.exit(1);
}
process.exit(result.status ?? 1);
