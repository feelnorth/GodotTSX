const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");
const {
  assertArtifactsIdentical,
  assertNativeRuntimeArtifactFresh,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  assertWasmColocatedReleaseContract,
  assertWasmTypedAbiExports,
  readZipEntries,
} = require("../tools/godot-web-minigame-template/build-web-minigame-engine-template.cjs");
const {
  resolveSingleWebExportPreset,
} = require("../tools/godottsx-cli/web-export-preset.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.join(root, "godot-js-bridge-demo");
const generatedBuildRoot = path.join(projectPath, "build");
const buildDir = path.join(projectPath, "build", "web");
const outputPath = path.join(buildDir, "index.html");
const templatesDir = path.join(process.env.APPDATA ?? "", "Godot", "export_templates", "4.6.2.stable");
const projectConfigPath = path.join(projectPath, "project.godot");
const miniGameConfigPath = path.join(projectPath, "godottsx.minigame.json");
const webExportMetadataPath = path.join(buildDir, "godottsx.web-export.json");
const sourceWebRuntimePath = path.join(projectPath, "addons", "godottsx_runtime", "bin", "web", "release", "godottsx_runtime.wasm");
const exportedWebRuntimePath = path.join(buildDir, "godottsx_runtime.wasm");
const exportProfiles = {
  default: {
    name: "default",
    mainScene: "res://scenes/main.tscn",
  },
  "runtime-probe": {
    name: "runtime-probe",
    mainScene: "res://scenes/runtime_probe/runtime_probe.tscn",
  },
};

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

function assertInside(child, parent) {
  const resolvedChild = path.resolve(child);
  const resolvedParent = path.resolve(parent);
  if (!resolvedChild.startsWith(resolvedParent)) {
    throw new Error(`拒绝写入项目目录外路径：${resolvedChild}`);
  }
}

function resolveWebExportPresetFromText(presetsText, presetName = "Web") {
  return resolveSingleWebExportPreset(presetsText, {
    presetName,
    platform: "Web",
    requireStaticTemplatePath: true,
  });
}

function resolveWebExportPresetFromFile(presetsPath = path.join(projectPath, "export_presets.cfg"), presetName = "Web") {
  return resolveWebExportPresetFromText(fs.readFileSync(presetsPath, "utf8"), presetName);
}

function main() {
  const presetsPath = path.join(projectPath, "export_presets.cfg");
  if (!fs.existsSync(presetsPath)) {
    console.error("缺少 godot-js-bridge-demo/export_presets.cfg。");
    process.exit(1);
  }

  if (!fs.existsSync(templatesDir)) {
    console.error(`缺少 Godot 4.6.2 导出模板：${templatesDir}`);
    process.exit(1);
  }

  const godot = candidates.find(existsOrCommand);
  if (!godot) {
    console.error("未找到 Godot 可执行文件。请设置 GODOT_BIN，或安装到 D:\\soft\\Godot_v4.6.2。");
    process.exit(1);
  }

  withGodotProjectLock(projectPath, () => {
    const webPreset = resolveWebExportPresetFromFile(presetsPath, "Web");
    const expectStaticSingleWasm = webPreset.expectStaticSingleWasm;
    const customReleaseTemplateRes = expectStaticSingleWasm ? webPreset.customTemplateRelease : "";
    if (!expectStaticSingleWasm) {
      assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: sourceWebRuntimePath,
        artifactLabel: "web-release-wasm",
        requireProvenance: true,
      });
    }
    assertInside(buildDir, projectPath);
    ensureGodotIgnoresGeneratedBuilds();
    assertNoRunningGodotEditor();
    removeGodotHotReloadCopies();
    fs.rmSync(buildDir, { recursive: true, force: true });
    fs.mkdirSync(buildDir, { recursive: true });

    const exportProfile = resolveExportProfile();
    const originalProjectConfig = fs.readFileSync(projectConfigPath, "utf8");
    const patchedProjectConfig = patchProjectMainScene(originalProjectConfig, exportProfile.mainScene);
    let restoredProjectConfig = false;

    try {
      if (patchedProjectConfig !== originalProjectConfig) {
        fs.writeFileSync(projectConfigPath, patchedProjectConfig, "utf8");
      }

      const result = spawnSync(godot, ["--headless", "--path", projectPath, "--export-release", "Web", outputPath], {
        cwd: projectPath,
        encoding: "utf8",
        stdio: "pipe",
      });

      if (result.stdout) {
        process.stdout.write(result.stdout);
      }
      if (result.stderr) {
        process.stderr.write(result.stderr);
      }
      if (result.error) {
        console.error(result.error.message);
        process.exitCode = 1;
        return;
      }
      if (result.status !== 0) {
        process.exitCode = result.status ?? 1;
        return;
      }
      const combinedOutput = result.stdout + result.stderr;
      if (/Missing \.uid file/.test(combinedOutput)) {
        throw new Error("Godot Web export emitted missing resource UID warnings.");
      }

      const requiredFiles = expectStaticSingleWasm
        ? ["index.html", "index.js", "index.wasm", "index.pck"]
        : ["index.html", "index.js", "index.wasm", "index.side.wasm", "index.pck", "godottsx_runtime.wasm"];
      for (const filename of requiredFiles) {
        const filePath = path.join(buildDir, filename);
        if (!fs.existsSync(filePath)) {
          console.error(`缺少导出文件：${filePath}`);
          process.exitCode = 1;
          return;
        }
        if (fs.statSync(filePath).size <= 0) {
          console.error(`导出文件为空：${filePath}`);
          process.exitCode = 1;
          return;
        }
      }

      if (expectStaticSingleWasm) {
        for (const forbidden of ["index.side.wasm", "godottsx_runtime.wasm"]) {
          const forbiddenPath = path.join(buildDir, forbidden);
          if (fs.existsSync(forbiddenPath)) {
            throw new Error(`静态单 .wasm 模式不应导出侧模块文件：${forbiddenPath}`);
          }
        }
        const exportedWasmPath = path.join(buildDir, "index.wasm");
        assertWasmTypedAbiExports(exportedWasmPath);
        if (!customReleaseTemplateRes.startsWith("res://")) {
          throw new Error(`静态单 .wasm 预设缺少有效的 res:// 模板路径：${customReleaseTemplateRes}`);
        }
        const templateZipPath = path.join(projectPath, customReleaseTemplateRes.slice("res://".length));
        assertInside(templateZipPath, projectPath);
        if (!fs.existsSync(templateZipPath)) {
          throw new Error(`找不到导出预设指定的静态模板：${templateZipPath}`);
        }
        const templateEntries = readZipEntries(templateZipPath);
        const templateWasm = templateEntries.dataByName.get("godot.wasm");
        const exportedWasm = fs.readFileSync(exportedWasmPath);
        if (!templateWasm || !templateWasm.equals(exportedWasm)) {
          throw new Error(
            `导出产物 index.wasm 与模板内 godot.wasm 字节不一致（template=${customReleaseTemplateRes}）。`,
          );
        }
        if (path.basename(templateZipPath).toLowerCase() === "web_nothreads_release.zip") {
          assertWasmColocatedReleaseContract(exportedWasm, {
            requireColocated: true,
            forbidDiagnostics: true,
            label: "Godot Web 正式导出 index.wasm",
          });
        }
      } else {
        assertArtifactsIdentical({
          root,
          sourcePath: sourceWebRuntimePath,
          artifactPath: exportedWebRuntimePath,
          artifactLabel: "godot-web-export-side-module",
        });
      }

      writeWebExportMetadata(
        exportProfile,
        godot,
        expectStaticSingleWasm ? "static-single-wasm" : "dlink-side-module",
        customReleaseTemplateRes,
      );
      console.log(`Godot Web/WASM 导出 smoke 验证通过，profile=${exportProfile.name}，wasmMode=${expectStaticSingleWasm ? "static-single-wasm" : "dlink-side-module"}。`);
    } finally {
      if (patchedProjectConfig !== originalProjectConfig) {
        fs.writeFileSync(projectConfigPath, originalProjectConfig, "utf8");
        restoredProjectConfig = true;
      }
      if (restoredProjectConfig) {
        console.log("已恢复 godot-js-bridge-demo/project.godot 的临时 main_scene 覆盖。");
      }
    }
  });
}

function resolveExportProfile(env = process.env) {
  const requested = (readCliOption("profile") || env.GODOTTSX_MINIGAME_PROFILE || env.GODOTTSX_WECHAT_PROFILE || "runtime-probe").trim().toLowerCase();
  const baseProfile = exportProfiles[requested];
  if (!baseProfile) {
    console.error(`无效的 GODOTTSX_WECHAT_PROFILE：${requested}。可选值：${Object.keys(exportProfiles).join(", ")}`);
    process.exit(1);
  }
  const explicitMainScene = (env.GODOTTSX_GODOT_MAIN_SCENE || "").trim();
  const mainScene = explicitMainScene || baseProfile.mainScene;
  assertValidResourceScene(mainScene);
  return {
    name: baseProfile.name,
    mainScene,
  };
}

function readCliOption(name) {
  const prefix = `--${name}=`;
  for (let i = 2; i < process.argv.length; i += 1) {
    const arg = process.argv[i];
    if (arg === `--${name}`) {
      return process.argv[i + 1] || "";
    }
    if (arg.startsWith(prefix)) {
      return arg.slice(prefix.length);
    }
  }
  return "";
}

function assertValidResourceScene(mainScene) {
  if (!/^res:\/\/[A-Za-z0-9_./-]+\.tscn$/.test(mainScene)) {
    throw new Error(`无效的 Godot 主场景资源路径：${mainScene}`);
  }
  const projectRelativePath = mainScene.replace(/^res:\/\//, "");
  const filePath = path.join(projectPath, projectRelativePath);
  assertInside(filePath, projectPath);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Godot 主场景不存在：${filePath}`);
  }
}

function patchProjectMainScene(source, mainScene) {
  if (!/run\/main_scene="[^"]+"/.test(source)) {
    throw new Error("无法在 godot-js-bridge-demo/project.godot 中找到 run/main_scene。");
  }
  return source.replace(/run\/main_scene="[^"]+"/, `run/main_scene="${mainScene}"`);
}

function writeWebExportMetadata(exportProfile, godotExecutable, wasmMode = "static-single-wasm", customReleaseTemplateRes = "") {
  const miniGameConfig = JSON.parse(fs.readFileSync(miniGameConfigPath, "utf8"));
  const indexWasmPath = path.join(buildDir, "index.wasm");
  const indexJsPath = path.join(buildDir, "index.js");
  const metadata = {
    generatedBy: "tests/run-godot-web-export.cjs",
    exportedAt: new Date().toISOString(),
    projectId: miniGameConfig.projectId,
    projectConfigSha256: crypto.createHash("sha256").update(fs.readFileSync(miniGameConfigPath)).digest("hex"),
    profile: exportProfile.name,
    mainScene: exportProfile.mainScene,
    godot: String(godotExecutable),
    wasmMode,
    customTemplateRelease: customReleaseTemplateRes,
    indexWasmSha256: fs.existsSync(indexWasmPath)
      ? crypto.createHash("sha256").update(fs.readFileSync(indexWasmPath)).digest("hex")
      : "",
    indexJsSha256: fs.existsSync(indexJsPath)
      ? crypto.createHash("sha256").update(fs.readFileSync(indexJsPath)).digest("hex")
      : "",
    template: {
      kind: "web_minigame",
      godotVersion: "4.6.2",
      rendererProfile: "gl_compatibility_minigame",
    },
  };
  fs.writeFileSync(webExportMetadataPath, `${JSON.stringify(metadata, null, 2)}\n`, "utf8");
}

function ensureGodotIgnoresGeneratedBuilds() {
  fs.mkdirSync(generatedBuildRoot, { recursive: true });
  fs.writeFileSync(path.join(generatedBuildRoot, ".gdignore"), "\n", "utf8");
}

function assertNoRunningGodotEditor() {
  if (process.platform !== "win32") {
    return;
  }
  const dllCandidates = [
    path.join(projectPath, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"),
    path.join(projectPath, "addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"),
  ];
  let dllLocked = false;
  for (const dllPath of dllCandidates) {
    if (!fs.existsSync(dllPath)) continue;
    try {
      const fd = fs.openSync(dllPath, "r+");
      fs.closeSync(fd);
    } catch {
      dllLocked = true;
      break;
    }
  }
  if (!dllLocked) {
    return;
  }
  console.error(
    "检测到 Godot 编辑器仍在运行。请先关闭 Godot 编辑器，再重新执行微信/抖音小游戏包验收命令。Windows 会锁住 GDExtension DLL，编辑器打开时导出会触发 godottsx_runtime.dll 热加载失败。",
  );
  process.exit(1);
}

function removeGodotHotReloadCopies() {
  for (const relativeDir of [
    "addons/godottsx_runtime/bin/windows/debug",
    "addons/godottsx_runtime/bin/windows/release",
  ]) {
    const dir = path.join(projectPath, relativeDir);
    if (!fs.existsSync(dir)) {
      continue;
    }
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith("~godottsx_runtime.dll")) {
        fs.rmSync(path.join(dir, entry.name), { force: true });
      }
    }
  }
}

if (require.main === module) {
  main();
}

module.exports = {
  main,
  resolveWebExportPresetFromFile,
  resolveWebExportPresetFromText,
};
