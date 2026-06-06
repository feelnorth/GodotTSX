const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const output = path.join(projectPath, "build", "windows-embedded-js", "JsBradge.exe");
const outputDir = path.dirname(output);
const outputPck = path.join(outputDir, "JsBradge.pck");
const outputNativeDll = path.join(outputDir, "jsbradge_runtime.dll");
const sourceReleaseDll = path.join(
  projectPath,
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release",
  "jsbradge_runtime.dll",
);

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

withGodotProjectLock(projectPath, () => {
  const godot = candidates.find(existsOrCommand);
  assert.ok(godot, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const result = spawnSync(godot, [
    "--headless",
    "--path",
    projectPath,
    "--export-release",
    "Windows Embedded JS",
    output,
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 180000,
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

  const combinedOutput = result.stdout + result.stderr;
  assert.doesNotMatch(
    combinedOutput,
    /GDExtension dynamic library not found|Failed to open[\s\S]*jsbradge_runtime\.dll|~jsbradge_runtime\.dll/,
    "Godot Windows export emitted a native GDExtension load error.",
  );

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(output), `Expected ${output}`);
  assert.ok(fs.existsSync(outputPck), `Expected ${outputPck}`);
  assert.ok(fs.existsSync(outputNativeDll), "Expected exported native runtime DLL.");
  assert.equal(fs.statSync(outputNativeDll).size, fs.statSync(sourceReleaseDll).size);

  const pckEntries = listPckEntries(outputPck);
  assert.ok(
    pckEntries.some(entry => entry.path === "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"),
    "Expected release native runtime DLL inside exported PCK.",
  );
  for (const entry of pckEntries) {
    assert.doesNotMatch(entry.path, /^addons\/jsbradge_runtime\/bin\/windows\/debug\//);
    assert.doesNotMatch(entry.path, /^addons\/jsbradge_runtime\/bin\/.*\/~/);
    assert.doesNotMatch(entry.path, /\.lib$/);
    assert.doesNotMatch(entry.path, /\.exp$/);
    assert.notEqual(entry.path, "extension_api.json");
  }

  console.log("Godot Windows embedded JS export passed.");
});

function listPckEntries(pckPath) {
  const buffer = fs.readFileSync(pckPath);
  assert.equal(buffer.subarray(0, 4).toString("latin1"), "GDPC", "Unsupported Godot PCK header.");
  const directoryOffset = Number(buffer.readBigUInt64LE(32));
  assert.ok(directoryOffset > 0 && directoryOffset < buffer.length, "Invalid Godot PCK directory offset.");

  let cursor = directoryOffset;
  const entryCount = buffer.readUInt32LE(cursor);
  cursor += 4;
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    const pathLength = buffer.readUInt32LE(cursor);
    cursor += 4;
    const rawPath = buffer.subarray(cursor, cursor + pathLength);
    cursor += pathLength;
    const nulIndex = rawPath.indexOf(0);
    const pathBytes = nulIndex >= 0 ? rawPath.subarray(0, nulIndex) : rawPath;
    const entryPath = pathBytes.toString("utf8");
    const offset = Number(buffer.readBigUInt64LE(cursor));
    cursor += 8;
    const size = Number(buffer.readBigUInt64LE(cursor));
    cursor += 8;
    cursor += 16;
    const flags = buffer.readUInt32LE(cursor);
    cursor += 4;
    entries.push({ path: entryPath, offset, size, flags });
  }
  assert.equal(cursor, buffer.length, "Godot PCK directory did not parse cleanly.");
  return entries;
}
