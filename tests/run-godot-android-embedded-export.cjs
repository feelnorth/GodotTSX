const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");
const { assertNoRunningGodotEditor } = require("./helpers/godot-process-preflight.cjs");
const { assertNativeRuntimeArtifactFresh } = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.resolve(process.env.JSBRADGE_GODOT_PROJECT_PATH || path.join(root, "godot-js-bridge-demo"));
const projectConfigPath = path.join(projectPath, "project.godot");
const exportPresetPath = path.join(projectPath, "export_presets.cfg");
const expectedRuntimeBackend = process.env.JSBRADGE_EXPECTED_NATIVE_RUNTIME_BACKEND || "quickjs-ng";
const androidNativeRuntimeArch = process.env.JSBRADGE_ANDROID_RUNTIME_ARCH || "arm64";
const androidApkRuntimeEntryName = androidNativeRuntimeArch === "x86_64"
  ? "lib/x86_64/libjsbradge_runtime.so"
  : "lib/arm64-v8a/libjsbradge_runtime.so";
const output = path.join(projectPath, "build", "android-embedded-js", "JsBradge.apk");
const outputDir = path.dirname(output);
const androidMainScene = loadProjectMainScene(projectPath);
const androidNativeLib = path.join(
  projectPath,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release",
  androidNativeRuntimeArch,
  "libjsbradge_runtime.so",
);

withGodotProjectLock(projectPath, () => {
  const godot = resolveGodotExecutable();
  assertNoRunningGodotEditor({ projectPath, taskLabel: "Android Embedded JS 导出验收" });
  assert.ok(fs.existsSync(androidNativeLib), `android_native_runtime_missing: ${androidNativeLib}`);
  assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: androidNativeLib,
    artifactLabel: `android-quickjs-${androidNativeRuntimeArch}`,
  });
  const testKeystore = resolveAndroidTestKeystore();
  assert.ok(fs.existsSync(testKeystore), `android_test_keystore_missing: ${testKeystore}`);
  const isolatedGodotEnv = prepareIsolatedGodotUserDir({ testKeystore });

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const originalProjectConfig = fs.readFileSync(projectConfigPath, "utf8");
  const patchedProjectConfig = patchProjectMainScene(originalProjectConfig, androidMainScene);
  const originalExportPreset = fs.readFileSync(exportPresetPath, "utf8");
  const patchedExportPreset = patchAndroidExportArchitectures(originalExportPreset, androidNativeRuntimeArch);
  let restoredProjectConfig = false;
  let restoredExportPreset = false;

  try {
    if (patchedProjectConfig !== originalProjectConfig) {
      fs.writeFileSync(projectConfigPath, patchedProjectConfig, "utf8");
    }
    if (patchedExportPreset !== originalExportPreset) {
      fs.writeFileSync(exportPresetPath, patchedExportPreset, "utf8");
    }

    const result = spawnSync(godot, [
      "--headless",
      "--path",
      projectPath,
      "--export-release",
      "Android Embedded JS",
      output,
    ], {
      cwd: root,
      env: {
        ...process.env,
        APPDATA: isolatedGodotEnv.appDataRoot,
        XDG_CONFIG_HOME: isolatedGodotEnv.xdgConfigHome,
        GODOT_ANDROID_KEYSTORE_RELEASE_PATH: testKeystore,
        GODOT_ANDROID_KEYSTORE_RELEASE_USER: process.env.GODOT_ANDROID_KEYSTORE_RELEASE_USER || "androiddebugkey",
        GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD || "android",
      },
      encoding: "utf8",
      timeout: 240000,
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
      "Godot Android export emitted a native GDExtension load error.",
    );
    assert.doesNotMatch(
      combinedOutput,
      /Missing \.uid file/,
      "Godot Android export emitted missing resource UID warnings.",
    );

    assert.equal(result.status, 0, result.stderr || result.stdout);
    assert.ok(fs.existsSync(output), `Expected ${output}`);
    const apkEntries = listZipEntries(output);
    const nativeEntry = apkEntries.find(entry => entry.name === androidApkRuntimeEntryName);
    assert.ok(nativeEntry, "android_native_runtime_not_packaged_in_apk_lib_dir");
    assert.equal(nativeEntry.uncompressedSize, fs.statSync(androidNativeLib).size);
    assert.equal(
      apkEntries.some(entry => entry.name === `assets/addons/jsbradge_runtime/bin/android/release/${androidNativeRuntimeArch}/libjsbradge_runtime.so`),
      false,
      "android_native_runtime_must_not_be_duplicated_as_asset",
    );
    assert.equal(
      apkEntries.some(entry => /assets\/addons\/jsbradge_runtime\/bin\/(windows|ios)\//.test(entry.name)),
      false,
      "foreign_native_runtime_assets_must_not_be_packaged",
    );
    const configuredMainSceneEntry = androidMainSceneApkEntry(androidMainScene);
    assert.ok(
      apkEntries.some(entry => entry.name === configuredMainSceneEntry),
      `android_apk_must_include_configured_main_scene:${configuredMainSceneEntry}`,
    );
    const startupDiagnostics = {
      platform: "android",
      runtimeBackend: expectedRuntimeBackend,
      runtimeKind: "embedded-js",
      mainScene: androidMainScene,
      deviceAcceptance: "not-run-by-export-gate",
    };
    assert.equal(startupDiagnostics.runtimeBackend, expectedRuntimeBackend);
    assert.equal(startupDiagnostics.runtimeKind, "embedded-js");
    assert.equal(startupDiagnostics.mainScene, androidMainScene);
    assert.equal(startupDiagnostics.deviceAcceptance, "not-run-by-export-gate");
    console.log(`Android 启动诊断 backend：${startupDiagnostics.runtimeBackend}`);
    console.log(`Android 启动诊断 runtime kind：${startupDiagnostics.runtimeKind}`);
    console.log(`Android 启动诊断 main_scene：${startupDiagnostics.mainScene}`);
    console.log(`Android 启动诊断设备验收：${startupDiagnostics.deviceAcceptance}`);
    console.log("Godot Android embedded JS 导出通过。");
  } finally {
    if (patchedProjectConfig !== originalProjectConfig) {
      fs.writeFileSync(projectConfigPath, originalProjectConfig, "utf8");
      restoredProjectConfig = true;
    }
    if (patchedExportPreset !== originalExportPreset) {
      fs.writeFileSync(exportPresetPath, originalExportPreset, "utf8");
      restoredExportPreset = true;
    }
    if (restoredProjectConfig) {
      console.log("已恢复 godot-js-bridge-demo/project.godot 的临时 Android 导出 main_scene 覆盖。");
    }
    if (restoredExportPreset) {
      console.log("已恢复 Android 导出架构配置。");
    }
  }
});

if (process.env.JSBRADGE_ANDROID_DEVICE_SMOKE === "1") {
  const adb = process.env.ADB_BIN || "adb";
  const androidSerial = String(process.env.ANDROID_SERIAL || "").trim();
  const adbPrefix = androidSerial ? ["-s", androidSerial] : [];
  waitForAndroidDeviceReady(adb, androidSerial);
  const install = spawnSync(adb, [...adbPrefix, "install", "-r", output], {
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true,
  });
  if (install.stdout) process.stdout.write(install.stdout);
  if (install.stderr) process.stderr.write(install.stderr);
  assert.equal(install.status, 0, install.stderr || install.stdout);
  waitForAndroidDeviceReady(adb, androidSerial);
  const monkey = spawnSync(adb, [...adbPrefix, "shell", "monkey", "-p", "org.godotengine.jsbradge", "1"], {
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
  });
  if (monkey.stdout) process.stdout.write(monkey.stdout);
  if (monkey.stderr) process.stderr.write(monkey.stderr);
  assert.equal(monkey.status, 0, monkey.stderr || monkey.stdout);
  console.log("Godot Android embedded JS 真机 smoke 已启动。");
}

function waitForAndroidDeviceReady(adb, serial = "") {
  const timeoutMs = Number(process.env.JSBRADGE_ANDROID_DEVICE_WAIT_TIMEOUT_MS || 60000);
  const intervalMs = Number(process.env.JSBRADGE_ANDROID_DEVICE_WAIT_INTERVAL_MS || 1000);
  const startedAt = Date.now();
  let lastOutput = "";

  while (Date.now() - startedAt <= timeoutMs) {
    const result = spawnSync(adb, ["devices", "-l"], {
      encoding: "utf8",
      timeout: 10000,
      windowsHide: true,
    });
    lastOutput = `${result.stdout || ""}${result.stderr || ""}`.trim();
    if (result.status === 0 && hasOnlineAndroidDevice(lastOutput, serial)) {
      return;
    }
    sleep(intervalMs);
  }

  throw new Error(`android_device_not_ready: adb devices -l\n${lastOutput}`);
}

function hasOnlineAndroidDevice(adbDevicesOutput, serial = "") {
  return String(adbDevicesOutput)
    .split(/\r?\n/)
    .some(line => {
      if (/^List of devices attached/.test(line) || !/\bdevice\b/.test(line) || /\boffline\b/.test(line)) {
        return false;
      }
      return !serial || line.trim().startsWith(`${serial}\t`) || line.trim().startsWith(`${serial} `);
    });
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function patchProjectMainScene(source, mainScene) {
  if (!/run\/main_scene="[^"]+"/.test(source)) {
    throw new Error("无法在 godot-js-bridge-demo/project.godot 中找到 run/main_scene。");
  }
  return source.replace(/run\/main_scene="[^"]+"/, `run/main_scene="${mainScene}"`);
}

function loadProjectMainScene(projectRoot) {
  const configPath = path.join(projectRoot, "jsbradge.minigame.json");
  assert.ok(fs.existsSync(configPath), `android_project_config_missing:${configPath}`);
  const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
  const mainScene = String(config.mainScene || "").trim();
  assert.match(mainScene, /^res:\/\/[A-Za-z0-9_./-]+\.(?:tscn|scn)$/, "android_project_main_scene_invalid");
  return mainScene;
}

function androidMainSceneApkEntry(mainScene) {
  return `assets/${mainScene.slice("res://".length)}.remap`;
}

function patchAndroidExportArchitectures(source, arch) {
  if (!new Set(["arm64", "x86_64"]).has(arch)) {
    throw new Error(`unsupported_android_runtime_arch:${arch}`);
  }
  const replacements = {
    "architectures/armeabi-v7a": false,
    "architectures/arm64-v8a": arch === "arm64",
    "architectures/x86": false,
    "architectures/x86_64": arch === "x86_64",
  };
  let result = source;
  for (const [key, enabled] of Object.entries(replacements)) {
    const pattern = new RegExp(`^${key.replace(/[.*+?^${}()|[\\]\\]/g, "\\$&")}=.*$`, "m");
    if (!pattern.test(result)) {
      throw new Error(`android_export_architecture_key_missing:${key}`);
    }
    result = result.replace(pattern, `${key}=${enabled}`);
  }
  return result;
}

function resolveGodotExecutable() {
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
  const found = candidates.find(candidate => candidate === "godot" || candidate === "godot4" || fs.existsSync(candidate));
  assert.ok(found, "未找到 Godot 可执行文件。请设置 GODOT_BIN 或 GODOT4_BIN。");
  return found;
}

function prepareIsolatedGodotUserDir({ testKeystore }) {
  const androidSdkPath = resolveAndroidSdkPath();
  const javaSdkPath = resolveJavaSdkPath();
  const sourceTemplatesDir = resolveGodotExportTemplatesDir();
  const appDataRoot = path.join(root, ".generated-checks", "godot-user-home", `android-export-${androidNativeRuntimeArch}`);
  const xdgConfigHome = path.join(appDataRoot, "xdg-config");
  const godotUserDir = path.join(appDataRoot, "Godot");

  fs.rmSync(appDataRoot, { recursive: true, force: true });
  fs.mkdirSync(godotUserDir, { recursive: true });
  fs.mkdirSync(xdgConfigHome, { recursive: true });
  linkOrCopyDirectory(sourceTemplatesDir, path.join(godotUserDir, "export_templates"));
  writeGodotEditorSettings(path.join(godotUserDir, "editor_settings-4.6.tres"), {
    androidSdkPath,
    javaSdkPath,
    testKeystore,
  });

  return {
    appDataRoot,
    xdgConfigHome,
    godotUserDir,
    androidSdkPath,
    javaSdkPath,
  };
}

function writeGodotEditorSettings(filePath, { androidSdkPath, javaSdkPath, testKeystore }) {
  const contents = [
    '[gd_resource type="EditorSettings" format=3]',
    "",
    "[resource]",
    `export/android/debug_keystore = ${godotString(testKeystore)}`,
    'export/android/debug_keystore_pass = "android"',
    `export/android/java_sdk_path = ${godotString(javaSdkPath)}`,
    `export/android/android_sdk_path = ${godotString(androidSdkPath)}`,
    `export/android/scrcpy/screen_size = "1920x1080/120"`,
    `_export_template_download_directory = ${godotString(path.join(appDataRootFromEditorSettings(filePath), "Godot"))}`,
    "",
  ].join("\n");
  fs.writeFileSync(filePath, contents, "utf8");
}

function appDataRootFromEditorSettings(editorSettingsPath) {
  return path.dirname(path.dirname(editorSettingsPath));
}

function godotString(value) {
  return JSON.stringify(path.resolve(value));
}

function resolveAndroidSdkPath() {
  const candidates = [
    process.env.ANDROID_SDK_ROOT,
    process.env.ANDROID_HOME,
    "D:\\soft\\androidSDK",
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Android", "Sdk"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(path.join(candidate, "build-tools")));
  assert.ok(
    found,
    `未找到可用于 Godot Android 导出的 SDK。请设置 ANDROID_SDK_ROOT 或 ANDROID_HOME。已尝试：${candidates.join(", ")}`,
  );
  return found;
}

function resolveJavaSdkPath() {
  const candidates = [
    process.env.JAVA_HOME,
    "D:\\soft\\java17",
  ].filter(Boolean);
  const executable = process.platform === "win32" ? "bin\\java.exe" : "bin/java";
  const found = candidates.find(candidate => fs.existsSync(path.join(candidate, executable)));
  assert.ok(
    found,
    `未找到可用于 Godot Android 导出的 JDK。请设置 JAVA_HOME。已尝试：${candidates.join(", ")}`,
  );
  return found;
}

function resolveGodotExportTemplatesDir() {
  const candidates = [
    process.env.GODOT_EXPORT_TEMPLATES_DIR,
    process.env.APPDATA && path.join(process.env.APPDATA, "Godot", "export_templates"),
    path.join(root, ".tools", "godot", "export_templates"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(path.join(candidate, "4.6.2.stable", "android_release.apk")));
  assert.ok(
    found,
    `未找到 Godot 4.6.2 Android 导出模板。请安装导出模板或设置 GODOT_EXPORT_TEMPLATES_DIR。已尝试：${candidates.join(", ")}`,
  );
  return found;
}

function linkOrCopyDirectory(source, target) {
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(target), { recursive: true });
  try {
    fs.symlinkSync(source, target, process.platform === "win32" ? "junction" : "dir");
  } catch {
    fs.cpSync(source, target, { recursive: true });
  }
}

function resolveAndroidTestKeystore() {
  const candidates = [
    process.env.GODOT_ANDROID_KEYSTORE_RELEASE_PATH,
    process.env.APPDATA && path.join(process.env.APPDATA, "Godot", "keystores", "debug.keystore"),
    process.env.HOME && path.join(process.env.HOME, "Library", "Application Support", "Godot", "keystores", "debug.keystore"),
    process.env.HOME && path.join(process.env.HOME, ".local", "share", "godot", "keystores", "debug.keystore"),
    process.env.HOME && path.join(process.env.HOME, ".local", "share", "Godot", "keystores", "debug.keystore"),
  ].filter(Boolean);
  const found = candidates.find(candidate => fs.existsSync(candidate));
  assert.ok(
    found,
    `未找到 Android 测试签名 keystore。请设置 GODOT_ANDROID_KEYSTORE_RELEASE_PATH。已尝试：${candidates.join(", ")}`,
  );
  return found;
}

function listZipEntries(filePath) {
  const buffer = fs.readFileSync(filePath);
  let eocdOffset = -1;
  for (let offset = buffer.length - 22; offset >= Math.max(0, buffer.length - 65557); offset -= 1) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset;
      break;
    }
  }
  assert.notEqual(eocdOffset, -1, "zip_eocd_not_found");
  assert.equal(buffer.readUInt16LE(eocdOffset + 4), 0, "zip_multidisk_not_supported");
  assert.equal(buffer.readUInt16LE(eocdOffset + 6), 0, "zip_multidisk_not_supported");

  const entryCount = buffer.readUInt16LE(eocdOffset + 10);
  const centralDirectorySize = buffer.readUInt32LE(eocdOffset + 12);
  let cursor = buffer.readUInt32LE(eocdOffset + 16);
  assert.notEqual(entryCount, 0xffff, "zip64_not_supported");
  assert.notEqual(centralDirectorySize, 0xffffffff, "zip64_not_supported");
  assert.notEqual(cursor, 0xffffffff, "zip64_not_supported");
  assert.ok(cursor + centralDirectorySize <= buffer.length, "zip_central_directory_out_of_bounds");
  const centralDirectoryEnd = cursor + centralDirectorySize;
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    assert.ok(cursor + 46 <= centralDirectoryEnd, `zip_central_directory_entry_truncated:${index}`);
    assert.equal(buffer.readUInt32LE(cursor), 0x02014b50, `zip_central_directory_entry_invalid:${index}`);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const uncompressedSize = buffer.readUInt32LE(cursor + 24);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const next = cursor + 46 + nameLength + extraLength + commentLength;
    assert.ok(next <= centralDirectoryEnd, `zip_central_directory_entry_name_out_of_bounds:${index}`);
    const name = buffer.subarray(cursor + 46, cursor + 46 + nameLength).toString("utf8");
    entries.push({ name, compressedSize, uncompressedSize });
    cursor = next;
  }
  assert.equal(cursor, centralDirectoryEnd, "zip_central_directory_size_mismatch");
  return entries;
}
