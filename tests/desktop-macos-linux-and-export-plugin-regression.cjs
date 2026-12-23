#!/usr/bin/env node
"use strict";

// 桌面多端（macOS Universal JSC / Linux x64）云端构建工具链 + 下载器 + 全平台 EditorExportPlugin 回归测试。

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { buildMacOsRuntime } = require("../tools/native-runtime-build-toolchain/build-macos-jsc.cjs");
const { buildIosRuntime } = require("../tools/native-runtime-build-toolchain/build-ios-jsc.cjs");
const { buildLinuxRuntime } = require("../tools/native-runtime-build-toolchain/build-linux-desktop.cjs");
const {
  ALL_DOWNLOADABLE_PLATFORMS,
  PLATFORM_ARCHIVES,
  PLATFORM_SENTINEL_FILES,
  detectHostDesktopPlatform,
  parseArgs: parseDownloaderArgs,
} = require("../tools/native-runtime-build-toolchain/download-runtime-binaries.cjs");
const {
  createDefaultExportProfiles,
  loadProjectExportProfiles,
  saveProjectExportProfiles,
} = require("../tools/minigame-project-config/export-profiles-store.cjs");
const { runExportDesktopPortable } = require("../tools/godottsx-cli/godottsx-cli.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");

const root = path.resolve(__dirname, "..");

async function main() {
  // 1. 验证 macOS Universal (JSC) 与 Linux x86_64/arm64 构建计划（--dry-run，跨平台可执行）
  const macRes = buildMacOsRuntime(["--arch=universal", "--jobs=4", "--dry-run"], root);
  assert.equal(macRes.ok, true);
  assert.equal(macRes.plan.backend, "javascriptcore");
  assert.equal(macRes.plan.usesLipoUniversal, true);
  assert.deepEqual(macRes.plan.slices, ["arm64", "x86_64"]);
  assert.match(macRes.plan.outputPath.replace(/\\/g, "/"), /bin\/macos\/release\/libgodottsx_runtime\.dylib$/);
  assert.ok(macRes.plan.sconsCommands[0].args.includes("platform=macos"));
  assert.ok(macRes.plan.sconsCommands[0].args.includes("cxxflags=-std=c++20"));

  const linuxRes = buildLinuxRuntime(["--arch=x86_64", "--jobs=4", "--dry-run"], root);
  assert.equal(linuxRes.ok, true);
  assert.equal(linuxRes.plan.backend, "quickjs-ng");
  assert.match(linuxRes.plan.outputPath.replace(/\\/g, "/"), /bin\/linux\/release\/libgodottsx_runtime\.so$/);
  assert.ok(linuxRes.plan.sconsCommands === undefined && linuxRes.plan.sconsCommand.args.includes("platform=linux"));

  const iosRes = buildIosRuntime(["--jobs=4", "--dry-run"], root);
  assert.equal(iosRes.ok, true);
  assert.equal(iosRes.plan.backend, "javascriptcore");
  assert.equal(iosRes.plan.includeSimulator, true);
  assert.deepEqual(
    iosRes.plan.slices.map((s) => s.id),
    ["device-arm64", "simulator-arm64", "simulator-x86_64"],
  );
  assert.match(
    iosRes.plan.runtimeXcframeworkPath.replace(/\\/g, "/"),
    /bin\/ios\/release\/libgodottsx_runtime\.ios\.template_release\.xcframework$/,
  );
  assert.match(
    iosRes.plan.godotCppXcframeworkPath.replace(/\\/g, "/"),
    /bin\/ios\/release\/libgodot-cpp\.ios\.template_release\.xcframework$/,
  );

  // 2. 验证下载器支持全部 6 平台与按宿主 OS 自动默认值
  assert.deepEqual(ALL_DOWNLOADABLE_PLATFORMS, ["windows", "macos", "linux", "android", "ios", "web"]);
  assert.equal(PLATFORM_ARCHIVES.macos, "godottsx-runtime-macos-universal.tar.gz");
  assert.equal(PLATFORM_ARCHIVES.ios, "godottsx-runtime-ios.tar.gz");
  assert.equal(PLATFORM_ARCHIVES.linux, "godottsx-runtime-linux-x86_64.tar.gz");
  assert.match(PLATFORM_SENTINEL_FILES.macos, /libgodottsx_runtime\.dylib$/);
  assert.match(PLATFORM_SENTINEL_FILES.ios, /libgodottsx_runtime\.ios\.template_release\.xcframework\/Info\.plist$/);
  assert.match(PLATFORM_SENTINEL_FILES.linux, /libgodottsx_runtime\.so$/);
  assert.equal(detectHostDesktopPlatform("darwin"), "macos");
  assert.equal(detectHostDesktopPlatform("linux"), "linux");
  assert.equal(detectHostDesktopPlatform("win32"), "windows");
  assert.deepEqual(parseDownloaderArgs([], "darwin").platforms, ["macos", "android", "web"]);
  assert.deepEqual(parseDownloaderArgs([], "linux").platforms, ["linux", "android", "web"]);
  assert.deepEqual(parseDownloaderArgs([], "win32").platforms, ["windows", "android", "web"]);
  assert.deepEqual(parseDownloaderArgs(["--platforms=all"], "win32").platforms, ALL_DOWNLOADABLE_PLATFORMS);

  // 3. 验证 GitHub Actions 云端发布流水线已纳入 macos-latest（含 iOS xcframework）与 linux x86_64
  const wfText = fs.readFileSync(path.join(root, ".github/workflows/release-binaries.yml"), "utf8");
  assert.match(wfText, /build-macos-jsc:[\s\S]*runs-on:\s*macos-latest/);
  assert.match(wfText, /build-ios-jsc\.cjs[\s\S]*godottsx-runtime-ios\.tar\.gz/);
  assert.match(wfText, /build-linux-x86_64:[\s\S]*runs-on:\s*ubuntu-latest/);
  assert.match(wfText, /needs:[\s\S]*build-macos-jsc[\s\S]*build-linux-x86_64/);

  // 4. 验证 export-profiles-store 与 CLI export-macos / export-linux 持久化及无泄漏导出
  const tmpProj = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-desktop-export-"));
  try {
    const def = createDefaultExportProfiles(tmpProj);
    assert.equal(def.macos.arch, "universal");
    assert.equal(def.linux.arch, "x86_64");
    saveProjectExportProfiles(tmpProj, {
      selectedTargetId: "macos",
      macos: { arch: "arm64", appName: "StarDemo", outDir: "build/mac-arm64" },
      linux: { arch: "x86_64", appName: "StarDemoLinux", outDir: "build/linux-x64" },
    });
    const loaded = loadProjectExportProfiles(tmpProj).profiles;
    assert.equal(loaded.macos.arch, "arm64");
    assert.equal(loaded.macos.appName, "StarDemo");
    assert.equal(loaded.linux.outDir, "build/linux-x64");

    const macDry = await runExportDesktopPortable("macos", tmpProj, { "use-saved-profile": true, "dry-run": true });
    assert.equal(macDry.ok, true);
    assert.equal(macDry.command, "export-macos");
    assert.equal(macDry.arch, "arm64");
    assert.equal(macDry.appName, "StarDemo");
    assert.equal(macDry.backend, "javascriptcore");

    const linDry = await runExportDesktopPortable("linux", tmpProj, { "use-saved-profile": true, "dry-run": true });
    assert.equal(linDry.ok, true);
    assert.equal(linDry.command, "export-linux");
    assert.equal(linDry.arch, "x86_64");
    assert.equal(linDry.appName, "StarDemoLinux");
    assert.equal(linDry.backend, "quickjs-ng");
  } finally {
    fs.rmSync(tmpProj, { recursive: true, force: true });
  }

  // 5. 在官方 Godot 4.6.2 headless 中真机验收全平台 EditorExportPlugin 防泄漏与导出前自动 TS 构建联动
  let host = null;
  try {
    host = inspectCurrentValidationHost().commonHost.realPath;
  } catch {
    host = null;
  }
  if (host && fs.existsSync(host)) {
    const demoProject = path.join(root, "godot-js-bridge-demo");
    const tmpGdDir = path.join(root, `.generated-checks/export-plugin-headless-${process.pid}-${Date.now()}`);
    fs.mkdirSync(tmpGdDir, { recursive: true });
    try {
      const probeGd = path.join(tmpGdDir, "check_export_plugin.gd");
      fs.writeFileSync(
        probeGd,
        [
          "extends SceneTree",
          "func _init() -> void:",
          '\tvar s: Script = load("res://addons/godottsx_editor/godottsx_export_plugin.gd")',
          "\tassert(s != null)",
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["windows"]), false, "build/win/game.exe")) == "windows-hardened")',
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["windows"]), true, "build/win/game.exe")) == "native-clean")',
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["web"]), false, "build/web/index.html")) == "web-clean")',
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["macos"]), false, "build/macos/game.app")) == "native-clean")',
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["linuxbsd"]), false, "build/linux/game.x86_64")) == "native-clean")',
          '\tassert(String(s.call("classify_export_mode", PackedStringArray(["windows"]), false, "build/windows-embedded-js/game.exe")) == "idle")',
          // Web 导出：剔除 libs/、addons/godottsx_editor/、.godottsx/私钥、bundle/、bin/，保留 .tscn/.ts/.png
          '\tvar f_web := PackedStringArray(["web"])',
          '\tassert(bool(s.call("should_skip_export_file", "res://libs/godottsx/types/index.d.ts", f_web, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_editor/plugin.gd", f_web, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://.godottsx/quickgame-sign/release/private.pem", f_web, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://bundle/entry.js", f_web, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll", f_web, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://scenes/runtime_probe/runtime_probe.tscn", f_web, false)) == false)',
          '\tassert(bool(s.call("should_skip_export_file", "res://scripts/ts/Player.ts", f_web, false)) == false)',
          // macOS 正式导出：剔除 Windows/Linux/debug 二进制与敏感文件，保留 macos/release/.dylib 与 bundle/
          '\tvar f_mac := PackedStringArray(["macos"])',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll", f_mac, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so", f_mac, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/macos/debug/libgodottsx_runtime.dylib", f_mac, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib", f_mac, false)) == false)',
          '\tassert(bool(s.call("should_skip_export_file", "res://bundle/entry.js", f_mac, false)) == false)',
          '\tassert(bool(s.call("should_skip_export_file", "res://certs/release.keystore", f_mac, false)) == true)',
          // Linux 正式导出：保留 linux/release/.so，剔除 macOS/Windows 二进制
          '\tvar f_lin := PackedStringArray(["linuxbsd"])',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/linux/release/libgodottsx_runtime.so", f_lin, false)) == false)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib", f_lin, false)) == true)',
          // iOS 正式导出：保留 ios/release/*.xcframework，剔除 ios/debug 与其他平台二进制
          '\tvar f_ios := PackedStringArray(["ios"])',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/ios/release/libgodottsx_runtime.ios.template_release.xcframework/Info.plist", f_ios, false)) == false)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/ios/debug/libgodottsx_runtime.ios.template_debug.xcframework/Info.plist", f_ios, false)) == true)',
          '\tassert(bool(s.call("should_skip_export_file", "res://addons/godottsx_runtime/bin/macos/release/libgodottsx_runtime.dylib", f_ios, false)) == true)',
          '\tprint("EXPORT_PLUGIN_UNIVERSAL_OK")',
          "\tquit(0)",
          "",
        ].join("\n"),
        "utf8",
      );
      const launch = prepareValidationLaunch({
        executable: host,
        args: ["--headless", "--path", demoProject, "--script", probeGd, "--quit-after", "60"],
        cwd: root,
      });
      const res = spawnSync(launch.executable, launch.args, { cwd: launch.cwd, windowsHide: true, encoding: "utf8", timeout: 45000 });
      const out = `${res.stdout || ""}${res.stderr || ""}`;
      assert.equal(res.status, 0, out);
      assert.match(out, /EXPORT_PLUGIN_UNIVERSAL_OK/, out);
      assert.doesNotMatch(out, /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|Leaked instance:/u, out);
    } finally {
      fs.rmSync(tmpGdDir, { recursive: true, force: true });
    }
  } else {
    console.log("[SKIP] Godot 4.6.2 headless EditorExportPlugin probe (binary not installed on this runner).");
  }

  console.log("[PASS] macOS/Linux 桌面多端云端构建、下载器与全平台 EditorExportPlugin 回归全部通过！");
}

main().catch((err) => {
  console.error(err && err.stack ? err.stack : err);
  process.exit(1);
});
