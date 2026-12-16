#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  androidV8RuntimeArtifactDefinition,
  androidV8RuntimeBuildInputPaths,
  assertNativeRuntimeArtifactFresh,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");

function sha256Buffer(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function resolveAndroidSdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "ndk"))) return candidate;
  }
  throw new Error("未找到包含 ndk 的 Android SDK。");
}

function resolveJavaHome() {
  const candidates = [
    process.env.JAVA_HOME,
    process.env.JAVA17_HOME,
    "D:\\soft\\java17",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "bin", "java.exe"))) return candidate;
  }
  throw new Error("未找到 JDK 17。");
}

function resolveStandardGodot() {
  const candidates = [
    process.env.GODOT_BIN,
    path.join(root, ".tools", "godot-standard-4.6.2", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到官方标准版 Godot 4.6.2 编辑器。");
}

function resolveDebugKeystore() {
  const candidates = [
    path.join(process.env.APPDATA || "", "Godot", "keystores", "debug.keystore"),
    path.join(process.env.USERPROFILE || "", ".android", "debug.keystore"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  throw new Error("未找到 Android debug.keystore。");
}

function inspectElfBinary(llvmReadobj, llvmNm, soPath, expectedArch) {
  const res = childProcess.spawnSync(
    llvmReadobj,
    ["--file-header", "--program-headers", "--dynamic-table", "--dyn-syms", soPath],
    { encoding: "utf8", windowsHide: true, maxBuffer: 64 * 1024 * 1024 },
  );
  assert.ifError(res.error);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  const out = res.stdout;

  assert.match(out, /Class:\s*64-bit/u);
  assert.match(out, /DataEncoding:\s*LittleEndian/u);
  assert.match(out, /Type:\s*SharedObject/u);
  if (expectedArch === "arm64") {
    assert.match(out, /Machine:\s*EM_AARCH64/u);
  } else {
    assert.match(out, /Machine:\s*EM_X86_64/u);
  }

  // Verify every PT_LOAD segment has >= 16384 alignment (Android 15+ 16KB page requirement)
  const loadBlocks = [...out.matchAll(/ProgramHeader\s*\{[\s\S]*?\n\s*\}/gu)]
    .map(m => m[0])
    .filter(block => /Type:\s*PT_LOAD/u.test(block));
  assert.ok(loadBlocks.length >= 2, "ELF 必须包含至少 2 个 PT_LOAD 段");
  const alignments = loadBlocks.map(block => {
    const m = block.match(/Alignment:\s*(\d+)/u);
    assert.ok(m, `缺少 PT_LOAD Alignment:\n${block}`);
    return Number(m[1]);
  });
  for (const align of alignments) {
    assert.ok(align >= 16384, `Android 15+ 要求 PT_LOAD 对齐 >= 16384，实际为 ${align}`);
  }

  // Verify dynamic dependencies are strictly standard Android NDK system libs
  const needed = [...out.matchAll(/NEEDED\s+Shared library:\s*\[([^\]]+)\]/gu)].map(m => m[1]);
  const allowedNeeded = new Set(["liblog.so", "libc.so", "libm.so", "libdl.so", "libc++_shared.so"]);
  for (const lib of needed) {
    assert.equal(allowedNeeded.has(lib), true, `禁止依赖非系统外部动态库：${lib}`);
  }

  // Verify godottsx_runtime_library_init is exported and no private godottsx_host_* symbol is undefined
  assert.match(out, /Name:\s*godottsx_runtime_library_init\b[\s\S]{0,260}Section:\s*(?!Undefined)/u);
  assert.doesNotMatch(
    out,
    /Name:\s*godottsx_(?:engine_object_host|engine_typed_host)\w*[\s\S]{0,200}Section:\s*Undefined/u,
    "公开 GDExtension 动态库不得残留未解析的私有引擎符号",
  );

  // Verify llvm-nm -D -u has zero undefined V8 RTTI (_ZTI) or V8 C++ symbols
  const nmRes = childProcess.spawnSync(llvmNm, ["-D", "-u", soPath], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  assert.ifError(nmRes.error);
  assert.equal(nmRes.status, 0, nmRes.stderr || nmRes.stdout);
  const undefinedSymbols = String(nmRes.stdout || "")
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const m = line.match(/^(?:[0-9a-fA-F]+\s+)?U\s+(\S+)$/u);
      return m ? m[1] : line;
    })
    .map(sym => sym.replace(/@.*$/u, ""));
  const badUndefinedV8 = undefinedSymbols.filter(
    sym =>
      /^_Z(?:TI|TS|TV|N|NK)\d*v8/u.test(sym) ||
      /N2v8\d/u.test(sym) ||
      /12v8_inspector/u.test(sym) ||
      /^godottsx_/u.test(sym),
  );
  assert.deepEqual(
    badUndefinedV8,
    [],
    `Android .so (${soPath}) 残留未定义 V8 / RTTI / 私有符号: ${badUndefinedV8.join(", ")}`,
  );

  return {
    bytes: fs.statSync(soPath).size,
    mib: +(fs.statSync(soPath).size / 1048576).toFixed(2),
    loadAlignments: alignments,
    neededLibraries: needed,
    exportsInitSymbol: true,
    undefinedDynamicSymbolCount: undefinedSymbols.length,
    undefinedV8SymbolCount: 0,
  };
}

function readZipEntrySha256(zipPath, entryName) {
  const psScript = [
    "Add-Type -AssemblyName System.IO.Compression.FileSystem;",
    "$zip = [IO.Compression.ZipFile]::OpenRead($env:JSB_APK_PATH);",
    "try {",
    "  $all = @($zip.Entries | ForEach-Object { $_.FullName });",
    "  $target = $zip.Entries | Where-Object { $_.FullName -eq $env:JSB_ENTRY_NAME } | Select-Object -First 1;",
    "  if (-not $target) { throw ('Missing APK entry: ' + $env:JSB_ENTRY_NAME) }",
    "  $stream = $target.Open();",
    "  $sha = [Security.Cryptography.SHA256]::Create();",
    "  $hash = ([BitConverter]::ToString($sha.ComputeHash($stream))).Replace('-', '').ToLowerInvariant();",
    "  $stream.Close();",
    "  $metaInf = @($all | Where-Object { $_ -like 'META-INF/*' });",
    "  $leaked = @($all | Where-Object { $_ -match '^assets/.*\\.(dll|so|dylib)$' });",
    "  Write-Output (ConvertTo-Json @{ sha256 = $hash; size = $target.Length; totalEntries = $all.Count; metaInfCount = $metaInf.Count; leakedNativeAssets = $leaked } -Compress)",
    "} finally { $zip.Dispose() }",
  ].join(" ");
  const res = childProcess.spawnSync(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", psScript],
    {
      encoding: "utf8",
      windowsHide: true,
      env: { ...process.env, JSB_APK_PATH: zipPath, JSB_ENTRY_NAME: entryName },
    },
  );
  assert.ifError(res.error);
  assert.equal(res.status, 0, res.stderr || res.stdout);
  return JSON.parse(res.stdout.trim());
}

function exportAndVerifyDualArchApk({
  bindingProfile,
  arm64Artifact,
  x64Artifact,
  godotBin,
  androidSdk,
  javaHome,
  keystore,
  workRoot,
}) {
  const projDir = path.join(workRoot, `proj-${bindingProfile}`);
  const appDataRoot = path.join(workRoot, `appdata-${bindingProfile}`);
  const godotUserDir = path.join(appDataRoot, "Godot");
  fs.mkdirSync(projDir, { recursive: true });
  fs.mkdirSync(godotUserDir, { recursive: true });

  const srcTemplates = path.join(process.env.APPDATA || "", "Godot", "export_templates");
  assert.equal(fs.existsSync(path.join(srcTemplates, "4.6.2.stable", "android_release.apk")), true);
  fs.symlinkSync(srcTemplates, path.join(godotUserDir, "export_templates"), "junction");

  const esc = s => JSON.stringify(path.resolve(s));
  fs.writeFileSync(
    path.join(godotUserDir, "editor_settings-4.6.tres"),
    [
      '[gd_resource type="EditorSettings" format=3]',
      "",
      "[resource]",
      `export/android/debug_keystore = ${esc(keystore)}`,
      'export/android/debug_keystore_pass = "android"',
      `export/android/java_sdk_path = ${esc(javaHome)}`,
      `export/android/android_sdk_path = ${esc(androidSdk)}`,
      `_export_template_download_directory = ${esc(godotUserDir)}`,
      "",
    ].join("\n"),
    "utf8",
  );

  // Minimal TS + GDExtension project with Windows editor DLL + dual Android ABIs (arm64-v8a + x86_64)
  const winSrc = path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
  const winDst = path.join(projDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
  const arm64Dst = path.join(projDir, "addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so");
  const x64Dst = path.join(projDir, "addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so");
  fs.mkdirSync(path.dirname(winDst), { recursive: true });
  fs.mkdirSync(path.dirname(arm64Dst), { recursive: true });
  fs.mkdirSync(path.dirname(x64Dst), { recursive: true });
  fs.copyFileSync(winSrc, winDst);
  fs.copyFileSync(arm64Artifact.artifactPath, arm64Dst);
  fs.copyFileSync(x64Artifact.artifactPath, x64Dst);

  fs.writeFileSync(
    path.join(projDir, "addons/godottsx_runtime/runtime.gdextension"),
    [
      "[configuration]",
      'entry_symbol = "godottsx_runtime_library_init"',
      'compatibility_minimum = "4.6"',
      "reloadable = false",
      "",
      "[libraries]",
      'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
      'android.release.arm64 = "res://addons/godottsx_runtime/bin/android/release/arm64/libgodottsx_runtime.so"',
      'android.release.x86_64 = "res://addons/godottsx_runtime/bin/android/release/x86_64/libgodottsx_runtime.so"',
      "",
    ].join("\n"),
    "utf8",
  );

  const bundleDir = path.join(projDir, "bundle");
  writeCurrentV8Sdk(root, bundleDir, ["godottsx/index.js"], bindingProfile);
  fs.writeFileSync(path.join(bundleDir, "entry.js"), '"use strict";\nglobalThis.__androidReady = true;\n', "utf8");
  fs.writeFileSync(
    path.join(bundleDir, "godottsx.bundle.json"),
    JSON.stringify({
      name: `android-v8-${bindingProfile}`,
      entry: "entry.js",
      moduleFormat: "commonjs",
      modules: ["entry.js"],
      runtimeContract: "godottsx-jsenv-v1",
      supportedBackends: ["v8"],
      businessLogicOwner: "typescript",
      platforms: ["android", "windows"],
    }, null, 2) + "\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(projDir, "main.tscn"),
    '[gd_scene format=3]\n\n[node name="Main" type="Node"]\n\n[node name="GodotTSXRuntime" type="GodotTSXRuntime" parent="."]\n',
    "utf8",
  );
  fs.writeFileSync(
    path.join(projDir, "project.godot"),
    [
      "config_version=5",
      "",
      "[application]",
      `config/name="GodotTSXAndroid_${bindingProfile}"`,
      'run/main_scene="res://main.tscn"',
      'config/features=PackedStringArray("4.6")',
      "",
      "[rendering]",
      'renderer/rendering_method="gl_compatibility"',
      'renderer/rendering_method.mobile="gl_compatibility"',
      "textures/vram_compression/import_etc2_astc=true",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });
  fs.writeFileSync(path.join(projDir, ".godot/extension_list.cfg"), "res://addons/godottsx_runtime/runtime.gdextension\n", "utf8");

  fs.writeFileSync(
    path.join(projDir, "export_presets.cfg"),
    [
      "[preset.0]",
      'name="Android V8 Universal"',
      'platform="Android"',
      "runnable=true",
      "dedicated_server=false",
      'custom_features=""',
      'export_filter="all_resources"',
      'include_filter=""',
      'exclude_filter="addons/godottsx_runtime/bin/**"',
      'export_path="out.apk"',
      'encryption_include_filters=""',
      'encryption_exclude_filters=""',
      "encrypt_pck=false",
      "encrypt_directory=false",
      "",
      "[preset.0.options]",
      'custom_template/debug=""',
      'custom_template/release=""',
      "gradle_build/use_gradle_build=false",
      "gradle_build/export_format=0",
      "architectures/armeabi-v7a=false",
      "architectures/arm64-v8a=true",
      "architectures/x86=false",
      "architectures/x86_64=true",
      `keystore/debug=${esc(keystore)}`,
      'keystore/debug_user="androiddebugkey"',
      'keystore/debug_password="android"',
      `keystore/release=${esc(keystore)}`,
      'keystore/release_user="androiddebugkey"',
      'keystore/release_password="android"',
      "version/code=1",
      'version/name="1.0.0"',
      'package/unique_name="org.godotengine.godottsx"',
      'package/name="GodotTSX"',
      "package/signed=true",
      "",
    ].join("\n"),
    "utf8",
  );

  const apkPath = path.join(workRoot, `GodotTSX-Android-${bindingProfile}.apk`);
  const exportRes = childProcess.spawnSync(
    godotBin,
    ["--headless", "--path", projDir, "--export-release", "Android V8 Universal", apkPath],
    {
      cwd: projDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 240000,
      env: {
        ...process.env,
        APPDATA: appDataRoot,
        JAVA_HOME: javaHome,
        ANDROID_HOME: androidSdk,
        ANDROID_SDK_ROOT: androidSdk,
        GODOT_ANDROID_KEYSTORE_RELEASE_PATH: keystore,
        GODOT_ANDROID_KEYSTORE_RELEASE_USER: "androiddebugkey",
        GODOT_ANDROID_KEYSTORE_RELEASE_PASSWORD: "android",
      },
    },
  );
  const exportLog = `${exportRes.stdout || ""}\n${exportRes.stderr || ""}`;
  fs.writeFileSync(path.join(workRoot, `export-${bindingProfile}.log`), exportLog, "utf8");
  assert.ifError(exportRes.error);
  assert.equal(exportRes.status, 0, `Android ${bindingProfile} APK 导出失败:\n${exportLog}`);
  assert.equal(fs.existsSync(apkPath), true);

  const arm64Entry = readZipEntrySha256(apkPath, "lib/arm64-v8a/libgodottsx_runtime.so");
  const x64Entry = readZipEntrySha256(apkPath, "lib/x86_64/libgodottsx_runtime.so");
  assert.equal(arm64Entry.sha256, arm64Artifact.provenance.artifactSha256);
  assert.equal(x64Entry.sha256, x64Artifact.provenance.artifactSha256);
  assert.deepEqual(arm64Entry.leakedNativeAssets, []);
  assert.ok(arm64Entry.metaInfCount >= 1 || fs.statSync(apkPath).size > 20 * 1048576);

  const apkBytes = fs.statSync(apkPath).size;
  const apkSha256 = sha256Buffer(fs.readFileSync(apkPath));

  // Clean up temporary staging project & APK binary so disk stays lean while preserving logs & report
  fs.rmSync(projDir, { recursive: true, force: true });
  fs.rmSync(appDataRoot, { recursive: true, force: true });
  fs.unlinkSync(apkPath);

  return {
    bindingProfile,
    apkBytes,
    apkMiB: +(apkBytes / 1048576).toFixed(2),
    apkSha256,
    arm64EntryVerified: true,
    x64EntryVerified: true,
    leakedNativeAssetsCount: 0,
  };
}

function main() {
  const androidSdk = resolveAndroidSdkRoot();
  const javaHome = resolveJavaHome();
  const godotBin = resolveStandardGodot();
  const keystore = resolveDebugKeystore();
  const ndkBinDir = path.join(
    androidSdk,
    "ndk",
    process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709",
    "toolchains",
    "llvm",
    "prebuilt",
    "windows-x86_64",
    "bin",
  );
  const llvmReadobj = path.join(ndkBinDir, "llvm-readobj.exe");
  const llvmNm = path.join(ndkBinDir, "llvm-nm.exe");
  assert.equal(fs.existsSync(llvmReadobj), true, `缺少 llvm-readobj: ${llvmReadobj}`);
  assert.equal(fs.existsSync(llvmNm), true, `缺少 llvm-nm: ${llvmNm}`);

  // Enforce link-time -Wl,--no-undefined contract in SConstruct & v8_backend.py
  const sconstructText = fs.readFileSync(path.join(root, "native/godottsx_runtime/SConstruct"), "utf8");
  const v8BackendPyText = fs.readFileSync(path.join(root, "native/godottsx_runtime/build/scons/v8_backend.py"), "utf8");
  assert.match(sconstructText, /-Wl,--no-undefined/u, "SConstruct 必须为 Android 启用 -Wl,--no-undefined");
  assert.match(v8BackendPyText, /-Wl,--no-undefined/u, "v8_backend.py 必须为 Android V8 启用 -Wl,--no-undefined");

  const matrix = {};
  for (const bindingProfile of ["compact", "speed"]) {
    matrix[bindingProfile] = {};
    for (const arch of ["arm64", "x86_64"]) {
      const def = androidV8RuntimeArtifactDefinition(root, { arch, bindingProfile });
      const fresh = assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: def.artifactPath,
        artifactLabel: def.artifactLabel,
        requireProvenance: true,
        expectedBuild: def.build,
        buildInputPaths: androidV8RuntimeBuildInputPaths(root, { arch, target: "template_release" }),
      });
      const elf = inspectElfBinary(llvmReadobj, llvmNm, def.artifactPath, arch);
      matrix[bindingProfile][arch] = {
        artifactPath: path.relative(root, def.artifactPath).replace(/\\/g, "/"),
        artifactSha256: fresh.provenance.artifactSha256,
        inputFingerprint: fresh.provenance.inputFingerprint,
        sourceFingerprint: fresh.provenance.sourceFingerprint,
        ...elf,
      };
    }
  }
  const shippingArm64 = {};
  for (const bindingProfile of ["compact", "speed"]) {
    const shipDef = androidV8RuntimeArtifactDefinition(root, { arch: "arm64", bindingProfile, shipping: true });
    if (fs.existsSync(shipDef.artifactPath)) {
      const shipFresh = assertNativeRuntimeArtifactFresh({
        root,
        artifactPath: shipDef.artifactPath,
        artifactLabel: shipDef.artifactLabel,
        requireProvenance: true,
        expectedBuild: shipDef.build,
        buildInputPaths: androidV8RuntimeBuildInputPaths(root, { arch: "arm64", target: "template_release" }),
      });
      shippingArm64[bindingProfile] = {
        artifactPath: path.relative(root, shipDef.artifactPath).replace(/\\/g, "/"),
        artifactSha256: shipFresh.provenance.artifactSha256,
        ...inspectElfBinary(llvmReadobj, llvmNm, shipDef.artifactPath, "arm64"),
      };
    }
  }

  assert.ok(
    matrix.compact.arm64.bytes < matrix.speed.arm64.bytes,
    "Android arm64 compact 包体必须严格小于 speed 模式",
  );
  assert.ok(
    matrix.compact.x86_64.bytes < matrix.speed.x86_64.bytes,
    "Android x86_64 compact 包体必须严格小于 speed 模式",
  );

  const demoRuntime = path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime");
  const selection = JSON.parse(fs.readFileSync(path.join(demoRuntime, "native-runtime-selection.json"), "utf8"));
  assert.ok(Object.hasOwn(matrix, selection.bindingProfile), "演示工程 selection 中的 Android 构建配置无效");
  for (const arch of ["arm64", "x86_64"]) {
    const expected = matrix[selection.bindingProfile][arch];
    const installed = path.join(demoRuntime, "bin", "android", "release", arch, "libgodottsx_runtime.so");
    assert.equal(sha256Buffer(fs.readFileSync(installed)), expected.artifactSha256, installed);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(installed + ".provenance.json", "utf8")),
      JSON.parse(fs.readFileSync(path.join(root, expected.artifactPath + ".provenance.json"), "utf8")),
      installed + ".provenance.json",
    );
  }

  const runRoot = path.join(
    root,
    ".generated-checks",
    "android-v8-gdextension-validation",
    `${Date.now()}-${process.pid}`,
  );
  fs.mkdirSync(runRoot, { recursive: true });

  const compactApk = exportAndVerifyDualArchApk({
    bindingProfile: "compact",
    arm64Artifact: assertNativeRuntimeArtifactFresh({
      root,
      ...androidV8RuntimeArtifactDefinition(root, { arch: "arm64", bindingProfile: "compact" }),
      requireProvenance: true,
    }),
    x64Artifact: assertNativeRuntimeArtifactFresh({
      root,
      ...androidV8RuntimeArtifactDefinition(root, { arch: "x86_64", bindingProfile: "compact" }),
      requireProvenance: true,
    }),
    godotBin,
    androidSdk,
    javaHome,
    keystore,
    workRoot: runRoot,
  });

  const speedApk = exportAndVerifyDualArchApk({
    bindingProfile: "speed",
    arm64Artifact: assertNativeRuntimeArtifactFresh({
      root,
      ...androidV8RuntimeArtifactDefinition(root, { arch: "arm64", bindingProfile: "speed" }),
      requireProvenance: true,
    }),
    x64Artifact: assertNativeRuntimeArtifactFresh({
      root,
      ...androidV8RuntimeArtifactDefinition(root, { arch: "x86_64", bindingProfile: "speed" }),
      requireProvenance: true,
    }),
    godotBin,
    androidSdk,
    javaHome,
    keystore,
    workRoot: runRoot,
  });

  const report = {
    schema: "godottsx-android-v8-gdextension-validation-v1",
    generatedAt: new Date().toISOString(),
    passed: true,
    officialGodotEditor: path.relative(root, godotBin).replace(/\\/g, "/"),
    ndkVersion: process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709",
    pageAlignmentMinimumBytes: 16384,
    binaries: matrix,
    shippingBinaries: shippingArm64,
    apkExports: {
      compact: compactApk,
      speed: speedApk,
    },
    deviceSmokeStatus: "delegated-to-emulator-gate-when-online",
  };
  const reportPath = path.join(runRoot, "report.json");
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  console.log(JSON.stringify({ report: path.relative(root, reportPath).replace(/\\/g, "/"), ...report }, null, 2));
}

if (require.main === module) {
  main();
}
