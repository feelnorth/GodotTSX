const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");
const { assertNoRunningGodotEditor } = require("./helpers/godot-process-preflight.cjs");
const { assertNativeRuntimeArtifactFresh } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const projectConfigPath = path.join(projectPath, "project.godot");
const output = path.join(projectPath, "build", "windows-embedded-js", "JsBradge.exe");
const outputDir = path.dirname(output);
const outputPck = path.join(outputDir, "JsBradge.pck");
const outputNativeDll = path.join(outputDir, "jsbradge_runtime.dll");
const outputNestedNativeDll = path.join(
  outputDir,
  "addons",
  "jsbradge_runtime",
  "bin",
  "windows",
  "release",
  "jsbradge_runtime.dll",
);
const windowsMainScene = "res://scenes/basketball/basketball_demo.tscn";
const exportedBasketballMaterialValidationScript = "res://tests/headless_exported_basketball_material_validation.gd";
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
  assert.ok(godot, "未找到 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");
  assertNoRunningGodotEditor({ projectPath, taskLabel: "Windows Embedded JS 导出验收" });
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: sourceReleaseDll,
    artifactLabel: "windows-quickjs-x86_64",
  });

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const originalProjectConfig = fs.readFileSync(projectConfigPath, "utf8");
  const patchedProjectConfig = patchProjectMainScene(originalProjectConfig, windowsMainScene);
  let restoredProjectConfig = false;

  try {
    if (patchedProjectConfig !== originalProjectConfig) {
      fs.writeFileSync(projectConfigPath, patchedProjectConfig, "utf8");
    }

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
    assert.doesNotMatch(
      combinedOutput,
      /_modify_template|ERR_CANT_OPEN/,
      "Godot Windows export emitted a non-fatal template resource modification error.",
    );
    assert.doesNotMatch(
      combinedOutput,
      /Missing \.uid file/,
      "Godot Windows export emitted missing resource UID warnings.",
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.ok(fs.existsSync(output), `Expected ${output}`);
    assert.ok(fs.existsSync(outputPck), `Expected ${outputPck}`);
    assert.ok(fs.existsSync(outputNativeDll), "必须导出原生 runtime DLL。");
    assert.equal(fs.statSync(outputNativeDll).size, fs.statSync(sourceReleaseDll).size);
    installWindowsGDExtensionRuntimePath();
    assert.ok(fs.existsSync(outputNestedNativeDll), "必须在 .gdextension runtime 路径写入原生 runtime DLL。");
    assert.equal(fs.statSync(outputNestedNativeDll).size, fs.statSync(sourceReleaseDll).size);

    const pckEntries = listPckEntries(outputPck);
    assert.ok(
      pckEntries.some(entry => entry.path === "addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll"),
      "Expected release native runtime DLL inside exported PCK.",
    );
    assert.ok(
      pckEntries.some(entry => entry.path === "scenes/basketball/basketball_demo.tscn.remap"),
      "Expected Windows export to include the basketball acceptance scene.",
    );
    for (const entry of pckEntries) {
      assert.doesNotMatch(entry.path, /^addons\/jsbradge_runtime\/bin\/windows\/debug\//);
      assert.doesNotMatch(entry.path, /^addons\/jsbradge_runtime\/bin\/.*\/~/);
      assert.doesNotMatch(entry.path, /\.lib$/);
      assert.doesNotMatch(entry.path, /\.exp$/);
      assert.notEqual(entry.path, "extension_api.json");
    }

    runExportedBasketballMaterialValidation(godot);
    runExportedExecutableSmoke();
  } finally {
    if (patchedProjectConfig !== originalProjectConfig) {
      fs.writeFileSync(projectConfigPath, originalProjectConfig, "utf8");
      restoredProjectConfig = true;
    }
    if (restoredProjectConfig) {
      console.log("已恢复 godot-js-bridge-demo/project.godot 的临时 Windows 导出 main_scene 覆盖。");
    }
  }

  console.log("Godot Windows embedded JS 导出通过。");
});

function patchProjectMainScene(source, mainScene) {
  if (!/run\/main_scene="[^"]+"/.test(source)) {
    throw new Error("无法在 godot-js-bridge-demo/project.godot 中找到 run/main_scene。");
  }
  return source.replace(/run\/main_scene="[^"]+"/, `run/main_scene="${mainScene}"`);
}

function runExportedExecutableSmoke() {
  const smokeLogPath = path.join(outputDir, "windows-embedded-js-smoke.log");
  fs.rmSync(smokeLogPath, { force: true });
  const result = spawnSync(output, ["--verbose", "--debug", "--log-file", smokeLogPath, "--quit-after", "5"], {
    cwd: outputDir,
    encoding: "utf8",
    timeout: 30000,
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
  const smokeLog = fs.existsSync(smokeLogPath) ? fs.readFileSync(smokeLogPath, "utf8") : "";
  const combinedOutput = result.stdout + result.stderr + smokeLog;
  assert.doesNotMatch(
    combinedOutput,
    /GDExtension dynamic library not found|Error loading extension|Cannot get class 'JsBradgeRuntime'/,
    "Exported Windows executable failed to load the native GDExtension runtime.",
  );
  assert.doesNotMatch(
    combinedOutput,
    /No loader found for resource[\s\S]*expected type: Script/,
    "Exported Windows executable failed to load a Script resource. The package likely launched a TS script scene before the ScriptLanguage loader was available.",
  );
  assert.doesNotMatch(
    combinedOutput,
    /Failed loading scene:/,
    "Exported Windows executable failed to load its startup scene.",
  );
  assert.equal(result.status, 0, combinedOutput);
  console.log("Godot Windows embedded JS 可执行文件 smoke 通过。");
}

function runExportedBasketballMaterialValidation(godot) {
  const result = spawnSync(godot, [
    "--headless",
    "--path",
    projectPath,
    "--script",
    exportedBasketballMaterialValidationScript,
    "--quit-after",
    "1000",
  ], {
    cwd: root,
    encoding: "utf8",
    timeout: 60000,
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
  assert.equal(result.status, 0, combinedOutput);
  assert.match(
    combinedOutput,
    /Godot exported basketball material validation passed\./,
    "Windows export must preserve or restore the Unity court texture in the exported basketball scene.",
  );
}

function installWindowsGDExtensionRuntimePath() {
  fs.mkdirSync(path.dirname(outputNestedNativeDll), { recursive: true });
  fs.copyFileSync(sourceReleaseDll, outputNestedNativeDll);
}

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
