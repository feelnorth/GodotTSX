const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");
const { checkWindowsRuntimeSmoke, cleanWindowsExportDirectory, installWindowsEmbeddedRuntime, listPckEntries, validatePackedRuntime } = require("./helpers/windows-embedded-runtime.cjs");
const { assertNoRunningGodotEditor } = require("./helpers/godot-process-preflight.cjs");
const { assertNativeRuntimeArtifactFresh } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const projectConfigPath = path.join(projectPath, "project.godot");
const output = path.join(projectPath, "build", "windows-embedded-js", "GodotTSX.exe");
const outputDir = path.dirname(output);
const outputPck = path.join(outputDir, "GodotTSX.pck");
const outputNativeDll = path.join(outputDir, "godottsx_runtime.dll");
const outputNestedNativeDll = path.join(
  outputDir,
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release",
  "godottsx_runtime.dll",
);
const windowsMainScene = "res://scenes/basketball/basketball_demo.tscn";
const exportedBasketballMaterialValidationScript = "res://tests/headless_exported_basketball_material_validation.gd";
const sourceReleaseDll = path.join(
  projectPath,
  "addons",
  "godottsx_runtime",
  "bin",
  "windows",
  "release",
  "godottsx_runtime.dll",
);

withGodotProjectLock(projectPath, () => {
  const godot = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost().commonHost.realPath;
  require("../tools/windows-v8-public-gdextension/verify-official-template.cjs").inspectOfficialWindowsTemplate();
  assertNoRunningGodotEditor({ projectPath, taskLabel: "Windows Embedded JS 导出验收" });
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: sourceReleaseDll,
    artifactLabel: "windows-release-v8",
  });

  cleanWindowsExportDirectory(projectPath, outputDir);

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
      /GDExtension dynamic library not found|Failed to open[\s\S]*godottsx_runtime\.dll|~godottsx_runtime\.dll/,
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
    const selected = installWindowsEmbeddedRuntime(projectPath, outputDir);
    assert.ok(fs.existsSync(outputNestedNativeDll), "必须在 .gdextension runtime 路径写入原生 runtime DLL。");
    assert.equal(fs.statSync(outputNestedNativeDll).size, fs.statSync(sourceReleaseDll).size);

    const pckEntries = listPckEntries(outputPck);
    validatePackedRuntime(pckEntries, selected);
    assert.ok(
      pckEntries.some(entry => entry.path === "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
      "Expected release native runtime DLL inside exported PCK.",
    );
    assert.ok(
      pckEntries.some(entry => entry.path === "scenes/basketball/basketball_demo.tscn.remap"),
      "Expected Windows export to include the basketball acceptance scene.",
    );
    for (const entry of pckEntries) {
      assert.doesNotMatch(entry.path, /^addons\/godottsx_runtime\/bin\/windows\/debug\//);
      assert.doesNotMatch(entry.path, /^addons\/godottsx_runtime\/bin\/.*\/~/);
      assert.doesNotMatch(entry.path, /\.lib$/);
      assert.doesNotMatch(entry.path, /\.exp$/);
      assert.notEqual(entry.path, "extension_api.json");
    }

    runExportedBasketballMaterialValidation(godot);
    runExportedExecutableSmoke(selected.nativeTargetSmoke);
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

function runExportedExecutableSmoke(nativeTargetSmoke) {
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
    /GDExtension dynamic library not found|Error loading extension|Cannot get class 'GodotTSXRuntime'/,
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
  checkWindowsRuntimeSmoke(combinedOutput, nativeTargetSmoke);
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
