#!/usr/bin/env node
"use strict";

// 端到端验证：
// 1) godottsx-addon.zip（Godot Asset Library 纯净独立插件包）与 godottsx-toolchain.tar.gz 打包与防路径泄漏；
// 2) 空白 Godot 工程 godottsx doctor -> install-runtime（自动启用插件 + 生成示例脚本 + 首次编译）-> doctor 就绪闭环；
// 3) ~/.godottsx/cache 本机全局缓存 + SHA-256 校验 + 离线二级复用；
// 4) 官方 Godot 4.6.2 headless 实机加载 godottsx_installer_panel.gd / godottsx_trim_export_panel.gd / plugin.gd 零语法错误与按需模块横幅逻辑。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const http = require("node:http");
const os = require("node:os");
const path = require("node:path");

const { packageGodotAddon } = require("../tools/package-godot-addon/package-godot-addon.cjs");
const {
  downloadRuntimeBinaries,
  detectHostDesktopPlatform,
} = require("../tools/native-runtime-build-toolchain/download-runtime-binaries.cjs");

const repoRoot = path.resolve(__dirname, "..");
const cliPath = path.join(repoRoot, "tools", "godottsx-cli", "godottsx-cli.cjs");

function runCliJson(args, cwd = repoRoot) {
  const res = childProcess.spawnSync(process.execPath, [cliPath, ...args], {
    cwd,
    encoding: "utf8",
    timeout: 120000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (res.error) throw res.error;
  assert.equal(res.status, 0, `CLI 执行失败 (${res.status}): ${args.join(" ")}\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  return JSON.parse(res.stdout);
}

function findGodotBin() {
  const candidates = [
    process.env.GODOTTSX_OFFICIAL_GODOT_BIN,
    "D:/Godot_v4.6.2/Godot_v4.6.2-stable_win64.exe",
    path.join(repoRoot, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p)) || "";
}

async function testGlobalCacheAndMirrorDownload(tmpRoot) {
  const stageDir = path.join(tmpRoot, "mock-linux-stage");
  const fakeSoPath = path.join(
    stageDir,
    "godot-js-bridge-demo/addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so",
  );
  fs.mkdirSync(path.dirname(fakeSoPath), { recursive: true });
  fs.writeFileSync(fakeSoPath, "ELF_MOCK_GODOTTSX_LINUX_BINARY_V1", "utf8");

  const archivePath = path.join(tmpRoot, "godottsx-runtime-linux-x86_64.tar.gz");
  const tarRes = childProcess.spawnSync("tar", ["-czf", archivePath, "-C", stageDir, "."], { encoding: "utf8" });
  assert.equal(tarRes.status, 0, `创建模拟 tar.gz 失败：${tarRes.stderr}`);
  const archiveBytes = fs.readFileSync(archivePath);
  const sha256 = crypto.createHash("sha256").update(archiveBytes).digest("hex");
  const sumsText = `${sha256}  godottsx-runtime-linux-x86_64.tar.gz\n`;

  const server = http.createServer((req, res) => {
    if (req.url === "/SHA256SUMS.txt") {
      res.writeHead(200, { "content-type": "text/plain" });
      res.end(sumsText);
      return;
    }
    if (req.url === "/godottsx-runtime-linux-x86_64.tar.gz") {
      res.writeHead(200, { "content-type": "application/gzip", "content-length": archiveBytes.length });
      res.end(archiveBytes);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  });

  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = server.address().port;
  const cacheDir = path.join(tmpRoot, "global-cache");
  const projA = path.join(tmpRoot, "proj-cache-a");
  const projB = path.join(tmpRoot, "proj-cache-b");
  fs.mkdirSync(projA, { recursive: true });
  fs.mkdirSync(projB, { recursive: true });

  try {
    const first = await downloadRuntimeBinaries([
      "--platforms=linux",
      "--version=v0.9.9-test",
      `--base-url=http://127.0.0.1:${port}`,
      `--target-dir=${projA}`,
      `--cache-dir=${cacheDir}`,
      "--quiet",
    ]);
    assert.equal(first.ok, true);
    assert.deepEqual(first.downloaded, ["linux"]);
    assert.equal(
      fs.readFileSync(
        path.join(projA, "addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so"),
        "utf8",
      ),
      "ELF_MOCK_GODOTTSX_LINUX_BINARY_V1",
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }

  // 服务器已关闭：验证第二个空白项目离线命中本机全局缓存秒装！
  const second = await downloadRuntimeBinaries([
    "--platforms=linux",
    "--version=v0.9.9-test",
    `--base-url=http://127.0.0.1:${port}`,
    `--target-dir=${projB}`,
    `--cache-dir=${cacheDir}`,
    "--quiet",
  ]);
  assert.equal(second.ok, true);
  assert.deepEqual(second.installedFromCache, ["linux"]);
  assert.deepEqual(second.downloaded, []);
  assert.equal(
    fs.readFileSync(
      path.join(projB, "addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so"),
      "utf8",
    ),
    "ELF_MOCK_GODOTTSX_LINUX_BINARY_V1",
  );
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-installer-test-"));
  try {
    // 1. 验证 godottsx-addon.zip 与 godottsx-toolchain.tar.gz 打包及纯净度（含无参默认版本从根 package.json 推导）
    const rootPkgVersion = String(JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8")).version || "").trim();
    assert.equal(rootPkgVersion, "0.1.1", "根 package.json 产品基础版本应为 0.1.1");
    const defaultDistDir = path.join(tmpRoot, "addon-dist-default");
    const prevEnvTag = process.env.GODOTTSX_RELEASE_TAG;
    delete process.env.GODOTTSX_RELEASE_TAG;
    let defaultPkgReport;
    try {
      defaultPkgReport = packageGodotAddon(["--out", defaultDistDir]);
    } finally {
      if (prevEnvTag !== undefined) process.env.GODOTTSX_RELEASE_TAG = prevEnvTag;
    }
    assert.equal(defaultPkgReport.ok, true);
    assert.equal(defaultPkgReport.version, `v${rootPkgVersion}`, "无 --version 与环境变量时默认版本应由根 package.json 推导为 v0.1.1");
    assert.equal(defaultPkgReport.baseVersion, rootPkgVersion);
    assert.equal(defaultPkgReport.toolchainManifest.version, `v${rootPkgVersion}`);
    assert.equal(defaultPkgReport.toolchainManifest.baseVersion, rootPkgVersion);

    const distDir = path.join(tmpRoot, "addon-dist");
    const pkgReport = packageGodotAddon(["--out", distDir, "--version", "v0.1.0-test"]);
    assert.equal(pkgReport.ok, true);
    assert.equal(pkgReport.version, "v0.1.0-test");
    assert.equal(pkgReport.baseVersion, rootPkgVersion);
    assert.equal(pkgReport.toolchainManifest.version, "v0.1.0-test");
    assert.equal(pkgReport.toolchainManifest.baseVersion, rootPkgVersion);
    assert.ok(fs.existsSync(pkgReport.addonZipPath), "godottsx-addon.zip 必须生成");
    assert.ok(pkgReport.addonBytes > 5000 && pkgReport.addonBytes < 512 * 1024, `addon zip 必须轻量（当前 ${pkgReport.addonBytes} 字节）`);
    assert.ok(fs.existsSync(pkgReport.assetLibZipPath), "godottsx-assetlib.zip（Godot AssetLib 外壳包装版）必须生成");
    assert.equal(pkgReport.assetLibRootDir, "godottsx-v0.1.0-test/");
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/plugin.cfg"));
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/plugin.gd"));
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/godottsx_i18n.gd"));
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/godottsx_installer_panel.gd"));
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/installer_manifest.json"));
    assert.ok(pkgReport.entries.includes("addons/godottsx_editor/templates/godottsx_runtime.gdextension.template"));
    assert.ok(!pkgReport.entries.includes("addons/godottsx_runtime/godottsx_runtime.gdextension"), "在原生库未安装前不得提前放入激活态 .gdextension，避免触发启动报红或扫描重载崩溃");
    assert.ok(!pkgReport.entries.some((e) => e.endsWith("godottsx_cli_hint.json")), "严禁泄漏本机 CLI 路径提示文件");
    assert.ok(!pkgReport.entries.some((e) => /\.(dll|so|dylib|wasm)$/i.test(e)), "AssetLib 轻量插件包不得混入大体积原生二进制");
    assert.ok(fs.existsSync(pkgReport.toolchainTarPath) && pkgReport.toolchainBytes > 10000);

    // 2. 验证空白 Godot 工程 doctor -> install-runtime -> doctor 全自动闭环
    const blankProj = path.join(tmpRoot, "blank-godot-project");
    fs.mkdirSync(blankProj, { recursive: true });
    fs.writeFileSync(
      path.join(blankProj, "project.godot"),
      [
        "config_version=5",
        "",
        "[application]",
        'config/name="BlankInstallerSmoke"',
        "",
        "[editor_plugins]",
        'enabled=PackedStringArray("res://addons/other_plugin/plugin.cfg")',
        "",
      ].join("\n"),
      "utf8",
    );

    const beforeDoctor = runCliJson(["doctor", "--project", blankProj]);
    assert.equal(beforeDoctor.ok, true);
    assert.equal(beforeDoctor.ready, false);
    assert.equal(beforeDoctor.projectChecks.editorPluginEnabled, false);

    const installRes = runCliJson([
      "install-runtime",
      "--project",
      blankProj,
      "--platforms",
      "host",
      "--profile",
      "speed",
      "--with-starter",
    ]);
    assert.equal(installRes.ok, true);
    assert.equal(installRes.hostPlatform, detectHostDesktopPlatform(process.platform));
    assert.equal(installRes.needsEditorRestart, true);
    assert.equal(installRes.init.starterScript, "scripts/HelloGodotTSX.ts");
    assert.ok(fs.existsSync(path.join(blankProj, "scripts/HelloGodotTSX.ts")));
    assert.ok(fs.existsSync(path.join(blankProj, "bundle/godottsx.bundle.json")));
    assert.ok(fs.existsSync(path.join(blankProj, "tsconfig.json")));
    assert.ok(fs.existsSync(path.join(blankProj, "libs/godottsx/types/godot.d.ts")));
    assert.ok(fs.existsSync(path.join(blankProj, ".vscode/launch.json")));
    const generatedSdkPkg = JSON.parse(fs.readFileSync(path.join(blankProj, "libs/godottsx/package.json"), "utf8"));
    assert.equal(generatedSdkPkg.name, "godottsx");
    assert.equal(generatedSdkPkg.version, rootPkgVersion, "源码模式生成的 libs/godottsx/package.json 版本必须匹配根产品版本 0.1.1");
    assert.equal(generatedSdkPkg.main, "./sdk/godottsx/index.js");
    assert.equal(generatedSdkPkg.types, "./types/index.d.ts");

    // 确认保留原有第三方插件同时启用了 GodotTSX Studio
    const projectGodotText = fs.readFileSync(path.join(blankProj, "project.godot"), "utf8");
    assert.ok(projectGodotText.includes('"res://addons/other_plugin/plugin.cfg"'));
    assert.ok(projectGodotText.includes('"res://addons/godottsx_editor/plugin.cfg"'));

    const afterDoctor = runCliJson(["doctor", "--project", blankProj]);
    assert.equal(afterDoctor.ok, true);
    assert.equal(afterDoctor.ready, true, `安装后 doctor 应完全就绪，实际 issues: ${JSON.stringify(afterDoctor.issues)}`);
    assert.equal(afterDoctor.projectChecks.editorPluginEnabled, true);
    assert.equal(afterDoctor.projectChecks.hostRuntimeBinary, true);

    // 3. 验证全局缓存 + SHA-256 + 离线复用
    await testGlobalCacheAndMirrorDownload(tmpRoot);

    // 4. 若本机装有官方 Godot 4.6.2，实机 headless 加载校验 GDScript 插件与 Installer 面板
    const godotBin = findGodotBin();
    if (godotBin) {
      const smokeGdPath = path.join(blankProj, "_installer_ui_smoke.gd");
      fs.writeFileSync(
        smokeGdPath,
        [
          "extends SceneTree",
          "",
          "func _init() -> void:",
          '  var installer_script: Script = load("res://addons/godottsx_editor/godottsx_installer_panel.gd")',
          '  var export_script: Script = load("res://addons/godottsx_editor/godottsx_trim_export_panel.gd")',
          '  var plugin_script: Script = load("res://addons/godottsx_editor/plugin.gd")',
          "  if installer_script == null or export_script == null or plugin_script == null:",
          '    push_error("Failed to load GodotTSX editor plugin scripts")',
          "    quit(1)",
          "    return",
          "  var initialized: bool = bool(installer_script.call(\"is_project_initialized_for_host\"))",
          "  var dialog_specs: Array = installer_script.call(\"get_restart_confirmation_dialog_specs\")",
          "  var two_step_confirm_only: bool = dialog_specs.size() == 2 and (not bool(dialog_specs[0].get(\"has_cancel\", true))) and (not bool(dialog_specs[1].get(\"has_cancel\", true)))",
          "  var installer_ctrl: Control = installer_script.new()",
          "  installer_ctrl.call(\"refresh_status\")",
          "  var default_selected: Array = installer_ctrl.call(\"get_selected_platform_ids\")",
          "  var default_missing: Array = installer_ctrl.call(\"get_selected_missing_platform_ids\")",
          "  installer_ctrl.call(\"_on_select_all_modules_pressed\")",
          "  var all_selected: Array = installer_ctrl.call(\"get_selected_platform_ids\")",
          "  var all_missing: Array = installer_ctrl.call(\"get_selected_missing_platform_ids\")",
          "  var export_ctrl: Control = export_script.new()",
          "  export_ctrl.call(\"select_target\", \"macos\")",
          "  var macos_banner: PanelContainer = export_ctrl.find_child(\"RuntimeModuleMissingBanner\", true, false)",
          "  var macos_missing_visible: bool = macos_banner != null and macos_banner.visible",
          "  export_ctrl.call(\"select_target\", \"windows\")",
          "  var win_banner_hidden: bool = macos_banner != null and (not macos_banner.visible)",
          "  print(JSON.stringify({\"ok\": true, \"initialized\": initialized, \"twoStepConfirmOnly\": two_step_confirm_only, \"defaultSelected\": default_selected, \"defaultMissingCount\": default_missing.size(), \"allSelectedCount\": all_selected.size(), \"allMissingCount\": all_missing.size(), \"macosMissingVisible\": macos_missing_visible, \"winBannerHidden\": win_banner_hidden}))",
          "  installer_ctrl.free()",
          "  export_ctrl.free()",
          "  quit(0)",
          "",
        ].join("\n"),
        "utf8",
      );
      const godotRes = childProcess.spawnSync(
        godotBin,
        ["--headless", "--path", blankProj, "--script", "res://_installer_ui_smoke.gd"],
        { encoding: "utf8", timeout: 60000 },
      );
      assert.equal(godotRes.status, 0, `Godot headless 验证失败:\n${godotRes.stdout}\n${godotRes.stderr}`);
      const jsonLine = godotRes.stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .find((l) => l.startsWith("{") && l.includes("macosMissingVisible"));
      assert.ok(jsonLine, `未找到 Godot headless 烟测 JSON 输出：\n${godotRes.stdout}`);
      const smoke = JSON.parse(jsonLine);
      assert.equal(smoke.ok, true);
      assert.equal(smoke.initialized, true);
      assert.equal(smoke.twoStepConfirmOnly, true, "重启提示必须为 2 步纯确认框（无取消按钮）");
      assert.deepEqual(smoke.defaultSelected, [detectHostDesktopPlatform(process.platform)], "默认必须仅必选当前系统桌面平台");
      assert.equal(smoke.defaultMissingCount, 0, "当前系统已安装且未勾选其他平台时，缺失已选项应为 0（主按钮置灰为已安装）");
      assert.equal(smoke.allSelectedCount, 6, "点击全选后应选中全部 6 个平台（含 iOS）");
      assert.ok(smoke.allMissingCount >= 1, "全选后包含未安装平台时主按钮应重新激活");
      assert.equal(smoke.macosMissingVisible, true, "未安装的 macOS 平台应显示按需下载横幅");
      assert.equal(smoke.winBannerHidden, true, "已安装的 Windows 平台应自动隐藏按需下载横幅");
    }

    // 5. 同步执行独立发行包解压回归，确保既有测试入口持续覆盖已打包 CLI（严禁退回仓库源码环境）
    const standaloneTestPath = path.join(repoRoot, "tests", "standalone-addon-toolchain-regression.cjs");
    const standaloneRes = childProcess.spawnSync(
      process.execPath,
      [standaloneTestPath, "--archive-dir", distDir, "--version", "v0.1.0-test"],
      // 子套件内含真实 Godot Web 模板（900s）、热更新/TVM 索引与 Windows 运行库校验，父级超时须高于子套件总上限。
      { cwd: repoRoot, encoding: "utf8", timeout: 2400000, maxBuffer: 32 * 1024 * 1024 },
    );
    if (standaloneRes.error) throw standaloneRes.error;
    assert.equal(
      standaloneRes.status,
      0,
      `独立发行包回归失败 (exit=${standaloneRes.status}):\nSTDOUT:\n${standaloneRes.stdout}\nSTDERR:\n${standaloneRes.stderr}`,
    );

    console.log("Editor Installer & Godot AssetLib addon regression passed.");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
