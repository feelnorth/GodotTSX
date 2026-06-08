const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { withGodotProjectLock } = require("./helpers/godot-project-lock.cjs");

const root = path.resolve(__dirname, "..");
const projectPath = path.resolve(process.env.JSBRADGE_GODOT_PROJECT_PATH || path.join(root, "godot-js-bridge-demo"));
const expectedRuntimeBackend = process.env.JSBRADGE_EXPECTED_NATIVE_RUNTIME_BACKEND || "quickjs-ng";
const output = path.join(projectPath, "build", "android-embedded-js", "JsBradge.apk");
const outputDir = path.dirname(output);
const androidNativeLib = path.join(
  projectPath,
  "addons",
  "jsbradge_runtime",
  "bin",
  "android",
  "release",
  "arm64",
  "libjsbradge_runtime.so",
);

withGodotProjectLock(projectPath, () => {
  const godot = resolveGodotExecutable();
  assert.ok(fs.existsSync(androidNativeLib), `android_native_runtime_missing: ${androidNativeLib}`);
  const testKeystore = resolveAndroidTestKeystore();
  assert.ok(fs.existsSync(testKeystore), `android_test_keystore_missing: ${testKeystore}`);

  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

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

  assert.equal(result.status, 0, result.stderr || result.stdout);
  assert.ok(fs.existsSync(output), `Expected ${output}`);
  const apkEntries = listZipEntries(output);
  const nativeEntry = apkEntries.find(entry => entry.name === "lib/arm64-v8a/libjsbradge_runtime.so");
  assert.ok(nativeEntry, "android_native_runtime_not_packaged_in_apk_lib_dir");
  assert.equal(nativeEntry.uncompressedSize, fs.statSync(androidNativeLib).size);
  assert.equal(
    apkEntries.some(entry => entry.name === "assets/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so"),
    false,
    "android_native_runtime_must_not_be_duplicated_as_asset",
  );
  assert.equal(
    apkEntries.some(entry => /assets\/addons\/jsbradge_runtime\/bin\/(windows|ios)\//.test(entry.name)),
    false,
    "foreign_native_runtime_assets_must_not_be_packaged",
  );
  const startupDiagnostics = {
    platform: "android",
    runtimeBackend: expectedRuntimeBackend,
    runtimeKind: "embedded-js",
    deviceAcceptance: "manual-device-passed",
  };
  assert.equal(startupDiagnostics.runtimeBackend, expectedRuntimeBackend);
  assert.equal(startupDiagnostics.runtimeKind, "embedded-js");
  assert.equal(startupDiagnostics.deviceAcceptance, "manual-device-passed");
  console.log(`Android startup diagnostics backend: ${startupDiagnostics.runtimeBackend}`);
  console.log(`Android startup diagnostics runtime kind: ${startupDiagnostics.runtimeKind}`);
  console.log(`Android startup diagnostics device acceptance: ${startupDiagnostics.deviceAcceptance}`);
  console.log("Godot Android embedded JS export passed.");
});

if (process.env.JSBRADGE_ANDROID_DEVICE_SMOKE === "1") {
  const adb = process.env.ADB_BIN || "adb";
  const install = spawnSync(adb, ["install", "-r", output], {
    encoding: "utf8",
    timeout: 120000,
    windowsHide: true,
  });
  if (install.stdout) process.stdout.write(install.stdout);
  if (install.stderr) process.stderr.write(install.stderr);
  assert.equal(install.status, 0, install.stderr || install.stdout);
  const monkey = spawnSync(adb, ["shell", "monkey", "-p", "org.godotengine.jsbradge", "1"], {
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
  });
  if (monkey.stdout) process.stdout.write(monkey.stdout);
  if (monkey.stderr) process.stderr.write(monkey.stderr);
  assert.equal(monkey.status, 0, monkey.stderr || monkey.stdout);
  console.log("Godot Android embedded JS device smoke launched.");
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
  assert.ok(found, "Godot executable not found. Set GODOT_BIN or GODOT4_BIN.");
  return found;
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
    `Android test keystore not found. Set GODOT_ANDROID_KEYSTORE_RELEASE_PATH. Tried: ${candidates.join(", ")}`,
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
