"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  androidV8RuntimeArtifactDefinition, androidV8RuntimeBuildInputPaths,
  assertNativeRuntimeArtifactProvenance, windowsV8RuntimeArtifactDefinition, windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const {
  buildShuffledLinkerPlan,
} = require("./ts2cpp-v2-extensions.cjs");

function resolvePython(repoRoot) {
  const candidates = [
    process.env.PYTHON,
    path.join(
      repoRoot,
      ".tools",
      "py-scons",
      "Scripts",
      process.platform === "win32" ? "python.exe" : "python",
    ),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  for (const cand of candidates) {
    if (!path.isAbsolute(cand) || fs.existsSync(cand)) {
      return cand;
    }
  }
  throw new Error("未找到可用的 Python 解释器（用于执行 strip_pe_exports.py）。");
}

function resolveMsvcVcvars64() {
  if (process.env.GODOTTSX_MSVC_VCVARS64 && fs.existsSync(process.env.GODOTTSX_MSVC_VCVARS64)) {
    return process.env.GODOTTSX_MSVC_VCVARS64;
  }
  const pf86 = process.env["ProgramFiles(x86)"] || "C:\\Program Files (x86)";
  const vswhere = path.join(pf86, "Microsoft Visual Studio/Installer/vswhere.exe");
  if (fs.existsSync(vswhere)) {
    const res = childProcess.spawnSync(
      vswhere,
      [
        "-latest",
        "-products",
        "*",
        "-requires",
        "Microsoft.VisualStudio.Component.VC.Tools.x86.x64",
        "-property",
        "installationPath",
      ],
      { encoding: "utf8", windowsHide: true },
    );
    if (res.status === 0 && res.stdout) {
      const lines = res.stdout.trim().split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      for (const installDir of lines) {
        const vcvars = path.join(installDir, "VC/Auxiliary/Build/vcvars64.bat");
        if (fs.existsSync(vcvars)) return vcvars;
      }
    }
  }
  for (const root of [
    process.env.VSINSTALLDIR || "",
    "D:/VisualStudio2022",
    "D:/VisualStudio2026",
    "C:/Program Files/Microsoft Visual Studio/2022/Community",
    "C:/Program Files/Microsoft Visual Studio/2022/Professional",
    "C:/Program Files/Microsoft Visual Studio/2022/Enterprise",
    "C:/Program Files/Microsoft Visual Studio/2022/BuildTools",
    "C:/Program Files (x86)/Microsoft Visual Studio/2022/BuildTools",
  ]) {
    if (!root) continue;
    const cand = path.join(root, "VC/Auxiliary/Build/vcvars64.bat");
    if (fs.existsSync(cand)) return cand;
  }
  throw new Error("未找到 Visual Studio C++ 工具链 (vcvars64.bat)，无法执行项目专属单体 gd_native_core.dll 链接。");
}

function resolveAndroidNdkClang(repoRoot) {
  const sdkCandidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:/soft/androidSDK",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android/Sdk") : "",
    repoRoot ? path.join(repoRoot, ".tools/android-sdk") : "",
  ].filter(Boolean);
  const hostTriples = process.platform === "win32"
    ? ["windows-x86_64"]
    : process.platform === "darwin"
      ? ["darwin-x86_64", "darwin-aarch64"]
      : ["linux-x86_64"];
  const exeSuffix = process.platform === "win32" ? ".exe" : "";

  for (const sdkRoot of sdkCandidates) {
    const ndkParent = path.join(sdkRoot, "ndk");
    if (!fs.existsSync(ndkParent)) continue;
    const preferredVer = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
    const versions = [preferredVer, ...fs.readdirSync(ndkParent).sort().reverse()];
    for (const ver of versions) {
      for (const host of hostTriples) {
        const clangBin = path.join(ndkParent, ver, "toolchains/llvm/prebuilt", host, "bin", `clang++${exeSuffix}`);
        if (fs.existsSync(clangBin)) return clangBin;
      }
    }
  }
  throw new Error("未找到 Android NDK clang++ 工具链，无法执行项目专属单体 libgodottsx_runtime.so 链接。");
}

function getActiveV8RuntimeSources(repoRoot) {
  const genDir = path.join(repoRoot, "native/godottsx_runtime/generated");
  let shards = [];
  if (fs.existsSync(genDir)) {
    shards = fs
      .readdirSync(genDir)
      .filter((name) => name.startsWith("godot_typed_bindings_shard_") && name.endsWith(".cpp"))
      .sort()
      .map((name) => `generated/${name}`);
  }
  if (shards.length === 0) {
    for (let i = 0; i < 20; i += 1) {
      shards.push(`generated/godot_typed_bindings_shard_${String(i).padStart(3, "0")}.cpp`);
    }
  }
  return [
    "core/godottsx_runtime.cpp",
    "core/godottsx_ed25519.cpp",
    "core/godottsx_native_class_registry.cpp",
    "core/godottsx_bundle_crypto.cpp",
    "core/godottsx_engine_object_host_client.cpp",
    "core/godottsx_engine_typed_host_client.cpp",
    "core/godottsx_native_method_kernel.cpp",
    "core/godottsx_native_variant_arena.cpp",
    "core/godottsx_typed_call_frame.cpp",
    "core/godottsx_variant_cell_store.cpp",
    "core/godottsx_typed_return.cpp",
    "core/godottsx_typed_class_id.cpp",
    "core/godottsx_typed_binding_registry.cpp",
    "core/godottsx_typed_handles.cpp",
    "core/godottsx_typed_value_codec.cpp",
    "core/godottsx_complex_variant_codec.cpp",
    "generated/godot_typed_bindings.cpp",
    ...shards,
    "generated/godot_v8_fast_bindings.cpp",
    "generated/godot_native_method_plans.cpp",
    "generated/godot_ptrcall_bindings.cpp",
    "generated/godot_builtin_method_bindings.cpp",
    "core/godottsx_runtime_payload_store.cpp",
    "core/native_godot_variant_codec.cpp",
    "godot/register_types.cpp",
    "godot/godottsx_script.cpp",
    "godot/godottsx_script_instance.cpp",
    "godot/godottsx_script_language.cpp",
    "godot/godottsx_script_metadata.cpp",
    "godot/godottsx_script_resource_loader.cpp",
    "godot/godottsx_script_resource_saver.cpp",
    "backends/v8/v8_runtime.cpp",
    "backends/v8/v8_fast_vector_bridge.cpp",
    "backends/v8/v8_protected_bytecode.cpp",
    "backends/v8/v8_worker_pool.cpp",
    "backends/v8/v8_lifecycle_dispatch.cpp",
    "backends/v8/v8_fast_console.cpp",
    "backends/v8/v8_inspector_debug.cpp",
    "backends/v8/v8_cdp_server.cpp",
    "backends/v8/v8_native_variant_container_methods.cpp",
    "backends/v8/v8_native_variant_wrapper.cpp",
    "backends/v8/v8_string_conversion.cpp",
    "backends/v8/v8_typed_object_arena.cpp",
    "backends/v8/v8_typed_bindings.cpp",
    "core/godottsx_public_object_api.cpp",
    "core/godottsx_public_typed_api.cpp",
  ];
}

function computeObjectPathForSource(configDir, relSourcePosix, platform, arch) {
  const norm = relSourcePosix.replace(/\\/g, "/");
  const segs = norm.split("/");
  segs.pop();
  const hash20 = crypto.createHash("sha256").update(norm, "utf8").digest("hex").slice(0, 20);
  const baseDir = path.join(configDir, ...segs);
  const suffixes =
    platform === "android"
      ? [`.${platform}.template_release.${arch}.os`, `.${platform}.template_release.${arch}.o`, ".os", ".o"]
      : [`.${platform}.template_release.${arch}.obj`, ".obj"];
  for (const sfx of suffixes) {
    const cand = path.join(baseDir, `o${hash20}${sfx}`);
    if (fs.existsSync(cand)) return cand;
  }
  return path.join(baseDir, `o${hash20}${suffixes[0]}`);
}

function checkSignature(file, signature) {
  const algorithms = { 32: "md5", 40: "sha1", 64: "sha256" };
  const algorithm = typeof signature === "string" && algorithms[signature.length];
  if (!algorithm) throw new Error("Missing SCons content signature for " + file);
  const bytes = fs.readFileSync(file);
  if (crypto.createHash(algorithm).update(bytes).digest("hex") !== signature) {
    throw new Error("SCons content signature mismatch for " + file);
  }
  return crypto.createHash("sha256").update(bytes).digest("hex");
}

function verifyLinkInputs(artifactPath, expectedObjects, record) {
  checkSignature(artifactPath, record.artifactSignature);
  const expected = new Set(expectedObjects.map(file => path.resolve(file)));
  if (record.objects.length !== expected.size) throw new Error("Unexpected shipping object count");
  return record.objects.map(({ path: file, signature }) => {
    const absolute = path.resolve(file);
    if (!expected.delete(absolute)) throw new Error("Unexpected shipping object: " + absolute);
    return { path: absolute, sha256: checkSignature(absolute, signature) };
  });
}

function resolvePrecompiledRuntimeObjects({ repoRoot, platform, arch, bindingProfile, quiet = false }) {
  const variant = bindingProfile === "speed" ? "v8-speed-shipping" : "v8-shipping";
  const variantDir = path.join(repoRoot, ".tools", "o", platform, "template_release", arch, variant);
  const sources = getActiveV8RuntimeSources(repoRoot);

  const android = platform === "android";
  const options = { bindingProfile, shipping: true, ...(android ? { arch } : {}) };
  const definition = (android ? androidV8RuntimeArtifactDefinition : windowsV8RuntimeArtifactDefinition)(repoRoot, options);
  const buildInputPaths = (android ? androidV8RuntimeBuildInputPaths : windowsV8RuntimeBuildInputPaths)(repoRoot, options);

  function readVerifiedObjects() {
    const base = assertNativeRuntimeArtifactProvenance({
      root: repoRoot, ...definition, expectedBuild: definition.build, buildInputPaths,
    });
    const result = childProcess.spawnSync(resolvePython(repoRoot), [
      path.join(__dirname, "read-scons-link-inputs.py"),
      path.join(repoRoot, "native/godottsx_runtime/.sconsign.dblite"), definition.artifactPath,
    ], { encoding: "utf8", windowsHide: true });
    if (result.error) throw result.error;
    if (result.status !== 0) throw new Error("Cannot read shipping link inputs: " + result.stderr);
    const record = JSON.parse(result.stdout);
    if (!record.objects.length) throw new Error("Shipping link contains no object files");
    const config = path.relative(variantDir, record.objects[0].path).split(path.sep)[0];
    if (!/^config-[a-f0-9]{16}$/.test(config)) throw new Error("Invalid shipping object configuration: " + config);
    const expected = sources.map(src => computeObjectPathForSource(path.join(variantDir, config), src, platform, arch));
    const objects = verifyLinkInputs(definition.artifactPath, expected, record);
    return { objects, base, config };
  }

  try {
    return readVerifiedObjects();
  } catch (firstFailure) {
    const buildScript =
      platform === "android"
        ? path.join(repoRoot, "tools/native-runtime-build-toolchain/build-android-v8.cjs")
        : path.join(repoRoot, "tools/native-runtime-build-toolchain/build-windows-v8.cjs");
    const buildArgs = [
      buildScript,
      `--binding-profile=${bindingProfile}`,
      "--shipping",
      ...(platform === "android" ? [`--arch=${arch}`] : [`--jobs=${Math.min(os.cpus().length, 8)}`]),
    ];
    const res = childProcess.spawnSync(process.execPath, buildArgs, {
      cwd: repoRoot,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
    });
    if (!quiet) {
      if (res.stdout) process.stdout.write(res.stdout);
      if (res.stderr) process.stderr.write(res.stderr);
    }
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`预构建 ${platform} (${arch}) shipping 运行时对象缓存失败 (status=${res.status})。`);
    }
    try {
      return readVerifiedObjects();
    } catch (failure) {
      throw new Error(`Shipping objects could not be verified after build: ${failure.message} (initial check: ${firstFailure.message})`);
    }
  }
}

function linkMonolithicNativeRuntime({
  repoRoot,
  platform = "windows",
  arch = "x86_64",
  bindingProfile = "compact",
  monolithicCppSource,
  monolithicCppShards = null,
  shuffleFunctionOrder = true,
  symbolShuffleSeed = null,
  outBinaryPath,
  workParentDir,
  quiet = true,
}) {
  const startedAt = Date.now();
  const root = path.resolve(repoRoot);
  const shardSources =
    Array.isArray(monolithicCppShards) && monolithicCppShards.filter((s) => String(s || "").trim()).length > 0
      ? monolithicCppShards.map((s) => String(s))
      : monolithicCppSource && String(monolithicCppSource).trim()
        ? [String(monolithicCppSource)]
        : [];
  if (shardSources.length === 0) {
    throw new Error("linkMonolithicNativeRuntime 需要非空的 monolithicCppSource 或 monolithicCppShards。");
  }
  const combinedSourceForDigest = monolithicCppSource && String(monolithicCppSource).trim()
    ? String(monolithicCppSource)
    : shardSources.join("\n/* --- SHARD --- */\n");
  const effectiveSeedBuffer = Buffer.isBuffer(symbolShuffleSeed)
    ? symbolShuffleSeed
    : crypto.createHash("sha256").update(String(symbolShuffleSeed || combinedSourceForDigest)).digest();

  const inputs = resolvePrecompiledRuntimeObjects({
    repoRoot: root,
    platform,
    arch,
    bindingProfile,
    quiet,
  });

  const runtimeObjects = inputs.objects.map(object => object.path);
  let orderedFunctionSymbolCount = 0;
  function finishLink(outBuf) {
    for (const object of inputs.objects) checkSignature(object.path, object.sha256);
    const binarySha256 = crypto.createHash("sha256").update(outBuf).digest("hex");
    const provenance = {
      schemaVersion: 1, platform, arch, bindingProfile, artifactSha256: binarySha256,
      inputFingerprint: inputs.base.inputFingerprint, sourceFingerprint: inputs.base.sourceFingerprint,
      baseArtifactSha256: inputs.base.artifactSha256, objectConfiguration: inputs.config,
      objects: inputs.objects.map(o => ({ path: path.relative(root, o.path).split(path.sep).join("/"), sha256: o.sha256 })),
      projectSourceSha256: crypto.createHash("sha256").update(combinedSourceForDigest).digest("hex"),
      aotShardCount: shardSources.length,
      functionOrderShuffled: Boolean(shuffleFunctionOrder),
      orderedFunctionSymbolCount,
    };
    if (outBinaryPath) {
      fs.mkdirSync(path.dirname(path.resolve(outBinaryPath)), { recursive: true });
      fs.writeFileSync(outBinaryPath, outBuf);
      fs.writeFileSync(outBinaryPath + ".provenance.json", JSON.stringify(provenance, null, 2) + "\n");
    }
    return { ok: true, platform, arch, bindingProfile, binaryBuffer: outBuf,
      binaryBytes: outBuf.length, binarySha256, provenance, elapsedMs: Date.now() - startedAt };
  }

  const baseWork = path.resolve(workParentDir || os.tmpdir());
  fs.mkdirSync(baseWork, { recursive: true });
  const buildDir = fs.mkdtempSync(path.join(baseWork, `mono-link-${platform}-`));

  try {
    const runtimeRoot = path.join(root, "native/godottsx_runtime");
    const godotCppRoot = path.join(root, ".tools/godot-cpp");
    const v8Root = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
    const shippingPreinclude = path.join(runtimeRoot, "include/godottsx/shipping_stealth_preinclude.h");
    const includeDirs = [
      path.join(godotCppRoot, "gdextension"),
      path.join(godotCppRoot, "include"),
      path.join(godotCppRoot, "gen/include"),
      path.join(runtimeRoot, "include"),
      path.join(runtimeRoot, "include/godottsx"),
      path.join(runtimeRoot, "core"),
      path.join(runtimeRoot, "godot"),
      path.join(runtimeRoot, "backends/v8"),
      path.join(v8Root, "Inc"),
    ];

    const shardCppPaths = shardSources.map((src, idx) => {
      const p = path.join(buildDir, `project_aot_shard_${idx}.cpp`);
      fs.writeFileSync(p, src, "utf8");
      return p;
    });

    if (platform === "windows") {
      const vcvars64 = resolveMsvcVcvars64();
      const aotObjPaths = shardCppPaths.map((_, idx) => path.join(buildDir, `project_aot_shard_${idx}.obj`));
      const rawOutDll = path.join(buildDir, "godottsx_runtime.dll");
      const impLibPath = path.join(buildDir, "godottsx_runtime.lib");
      const clRspPath = path.join(buildDir, "compile.rsp");
      const linkRspPath = path.join(buildDir, "link.rsp");
      const compileBatPath = path.join(buildDir, "compile_shards.bat");
      const linkBatPath = path.join(buildDir, "link_monolithic.bat");

      const repoRootTrim = `${root.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
      const outObjDirPosix = `${buildDir.replace(/\\/g, "/").replace(/\/+$/, "")}/`;
      const clFlags = [
        "/nologo",
        "/utf-8",
        ...(shardCppPaths.length > 1 ? ["/MP"] : []),
        "/MT",
        "/O2",
        "/Ob2",
        "/Oi",
        "/Ot",
        "/Gy",
        "/Gw",
        "/EHsc",
        "/std:c++20",
        "/Zc:__cplusplus",
        "/bigobj",
        "/c",
        "/DNDEBUG",
        "/DGDEXTENSION",
        "/DTHREADS_ENABLED",
        "/DTYPED_METHOD_BIND",
        "/DNOMINMAX",
        "/D_HAS_EXCEPTIONS=0",
        "/DWIN32",
        "/DWINDOWS_ENABLED",
        "/DGODOTTSX_RUNTIME_VARIANT_V8=1",
        "/DGODOTTSX_ENABLE_TEST_PROBES=0",
        "/DGODOTTSX_SHIPPING=1",
        `/DGODOTTSX_NATIVE_CALL_SPEED=${bindingProfile === "speed" ? 1 : 0}`,
        "/DGODOTTSX_DIRECT_GDEXTENSION_CALL=0",
        "/DGODOTTSX_NATIVE_VARIANT_VALUE_FAST=0",
        "/DGODOTTSX_WITH_V8",
        "/DGODOTTSX_V8_BACKEND_PUERTS_WEE8",
        "/DV8_94_OR_NEWER",
        "/DV8_118_OR_NEWER",
        "/DV8_129_OR_NEWER",
        "/DV8_136_OR_NEWER",
        "/DBUILDING_V8_SHARED",
        "/DPLATFORM_WINDOWS",
        `/FI"${shippingPreinclude}"`,
        `/d1trimfile:"${repoRootTrim}"`,
        ...includeDirs.map((d) => `/I"${d}"`),
        `/Fo"${outObjDirPosix}"`,
        ...shardCppPaths.map((p) => `"${p}"`),
      ];
      fs.writeFileSync(clRspPath, clFlags.join("\r\n") + "\r\n", "utf8");
      fs.writeFileSync(
        compileBatPath,
        [
          "@echo off",
          `call "${vcvars64}" >nul`,
          "if errorlevel 1 exit /b %errorlevel%",
          `cl.exe @"${clRspPath}"`,
          "exit /b %errorlevel%",
          "",
        ].join("\r\n"),
        "utf8",
      );

      const compRes = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", compileBatPath], {
        cwd: buildDir,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      });
      if (compRes.error) throw compRes.error;
      if (compRes.status !== 0 || aotObjPaths.some((p) => !fs.existsSync(p))) {
        throw Object.assign(new Error(
          `项目专属 C++20 分片编译失败 (status=${compRes.status})：\n${compRes.stdout || ""}\n${compRes.stderr || ""}`,
        ), { code: "AOT_BUILD_FAILED" });
      }

      const allObjects = [...runtimeObjects, ...aotObjPaths];
      let linkObjects = allObjects;
      const orderFlags = [];
      if (shuffleFunctionOrder) {
        const plan = buildShuffledLinkerPlan({
          platform: "windows",
          objectPaths: allObjects,
          seedBuffer: effectiveSeedBuffer,
        });
        linkObjects = plan.shuffledObjects;
        orderedFunctionSymbolCount = plan.orderedFunctionSymbols.length;
        if (orderedFunctionSymbolCount > 0) {
          const orderFilePath = path.join(buildDir, "function_link.order");
          fs.writeFileSync(orderFilePath, plan.orderedFunctionSymbols.join("\r\n") + "\r\n", "utf8");
          orderFlags.push(`/ORDER:@"${orderFilePath}"`, "/IGNORE:4037");
        }
      }

      const godotCppLib = path.join(godotCppRoot, "bin/libgodot-cpp.windows.template_release.x86_64.lib");
      const wee8Lib = path.join(v8Root, "Lib/Win64/wee8.lib");
      const sysLibs = [
        "kernel32.lib",
        "user32.lib",
        "gdi32.lib",
        "winspool.lib",
        "comdlg32.lib",
        "advapi32.lib",
        "shell32.lib",
        "ole32.lib",
        "oleaut32.lib",
        "uuid.lib",
        "odbc32.lib",
        "odbccp32.lib",
        "winmm.lib",
        "dbghelp.lib",
        "shlwapi.lib",
        "wintrust.lib",
        "crypt32.lib",
        "ws2_32.lib",
        "bcrypt.lib",
      ];
      const linkFlags = [
        "/nologo",
        "/DLL",
        `/OUT:"${rawOutDll}"`,
        `/IMPLIB:"${impLibPath}"`,
        "/DEBUG:NONE",
        "/OPT:REF",
        "/OPT:ICF",
        "/NOCOFFGRPINFO",
        "/INCREMENTAL:NO",
        ...orderFlags,
        ...linkObjects.map((p) => `"${p}"`),
        `"${godotCppLib}"`,
        `"${wee8Lib}"`,
        ...sysLibs,
      ];
      fs.writeFileSync(linkRspPath, linkFlags.join("\r\n") + "\r\n", "utf8");

      fs.writeFileSync(
        linkBatPath,
        [
          "@echo off",
          `call "${vcvars64}" >nul`,
          "if errorlevel 1 exit /b %errorlevel%",
          `link.exe @"${linkRspPath}"`,
          "exit /b %errorlevel%",
          "",
        ].join("\r\n"),
        "utf8",
      );

      const res = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", linkBatPath], {
        cwd: buildDir,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      });
      if (res.error) throw res.error;
      if (res.status !== 0 || !fs.existsSync(rawOutDll)) {
        throw Object.assign(new Error(
          `项目专属 C++20 单体 gd_native_core.dll 链接失败 (status=${res.status})：\n${res.stdout || ""}\n${res.stderr || ""}`,
        ), { code: "AOT_BUILD_FAILED" });
      }

      const stripScript = path.join(runtimeRoot, "build/scons/strip_pe_exports.py");
      const stripRes = childProcess.spawnSync(
        resolvePython(root),
        [stripScript, rawOutDll, "godottsx_runtime_library_init"],
        {
          cwd: root,
          encoding: "utf8",
          windowsHide: true,
        },
      );
      if (stripRes.error) throw stripRes.error;
      if (stripRes.status !== 0) {
        throw new Error(
          `strip_pe_exports.py 后处理失败 (status=${stripRes.status})：\n${stripRes.stdout || ""}\n${stripRes.stderr || ""}`,
        );
      }

      return finishLink(fs.readFileSync(rawOutDll));
    }

    if (platform === "android") {
      const ndkClang = resolveAndroidNdkClang(root);
      const normArch = arch === "x86_64" ? "x86_64" : "arm64";
      const targetTriple = normArch === "x86_64" ? "x86_64-linux-android24" : "aarch64-linux-android24";
      const march = normArch === "x86_64" ? "x86-64" : "armv8-a";
      const androidAbi = normArch === "x86_64" ? "x64" : "arm64-v8a";
      const rawOutSo = path.join(buildDir, "libgodottsx_runtime.so");
      const aotObjPaths = [];

      for (let sIdx = 0; sIdx < shardCppPaths.length; sIdx += 1) {
        const sCpp = shardCppPaths[sIdx];
        const sObj = path.join(buildDir, `project_aot_shard_${sIdx}.o`);
        const compileArgs = [
          `--target=${targetTriple}`,
          `-march=${march}`,
          "-std=c++20",
          "-O3",
          "-fPIC",
          "-fexceptions",
          "-ffunction-sections",
          "-fdata-sections",
          "-fvisibility=hidden",
          "-c",
          "-DNDEBUG",
          "-DGDEXTENSION",
          "-DTHREADS_ENABLED",
          "-DTYPED_METHOD_BIND",
          "-DANDROID_ENABLED",
          "-DUNIX_ENABLED",
          "-DGODOTTSX_RUNTIME_VARIANT_V8=1",
          "-DGODOTTSX_ENABLE_TEST_PROBES=0",
          "-DGODOTTSX_SHIPPING=1",
          `-DGODOTTSX_NATIVE_CALL_SPEED=${bindingProfile === "speed" ? 1 : 0}`,
          "-DGODOTTSX_DIRECT_GDEXTENSION_CALL=0",
          "-DGODOTTSX_NATIVE_VARIANT_VALUE_FAST=0",
          "-DGODOTTSX_WITH_V8",
          "-DGODOTTSX_V8_BACKEND_PUERTS_WEE8",
          "-DV8_94_OR_NEWER",
          "-DV8_118_OR_NEWER",
          "-DV8_129_OR_NEWER",
          "-DV8_136_OR_NEWER",
          ...(normArch === "x86_64"
            ? ["-DPLATFORM_ANDROID_X64", "-DPLATFORM_ANDROID_x64"]
            : ["-DPLATFORM_ANDROID_ARM64"]),
          "-include",
          shippingPreinclude,
          `-ffile-prefix-map=${root}=.`,
          ...includeDirs.flatMap((d) => ["-I", d]),
          sCpp,
          "-o",
          sObj,
        ];

        const compRes = childProcess.spawnSync(ndkClang, compileArgs, {
          cwd: buildDir,
          encoding: "utf8",
          windowsHide: true,
          maxBuffer: 32 * 1024 * 1024,
        });
        if (compRes.error) throw compRes.error;
        if (compRes.status !== 0 || !fs.existsSync(sObj)) {
          throw Object.assign(new Error(
            `Android ${normArch} 分片 #${sIdx} C++20 编译失败 (status=${compRes.status})：\n${compRes.stdout || ""}\n${compRes.stderr || ""}`,
          ), { code: "AOT_BUILD_FAILED" });
        }
        aotObjPaths.push(sObj);
      }

      const allObjects = [...runtimeObjects, ...aotObjPaths];
      let linkObjects = allObjects;
      const orderFlags = [];
      if (shuffleFunctionOrder) {
        const plan = buildShuffledLinkerPlan({
          platform: "android",
          objectPaths: allObjects,
          seedBuffer: effectiveSeedBuffer,
        });
        linkObjects = plan.shuffledObjects;
        orderedFunctionSymbolCount = plan.orderedFunctionSymbols.length;
        if (orderedFunctionSymbolCount > 0) {
          const orderFilePath = path.join(buildDir, "symbol_order.txt");
          fs.writeFileSync(orderFilePath, plan.orderedFunctionSymbols.join("\n") + "\n", "utf8");
          orderFlags.push(
            `"-Wl,--symbol-ordering-file=${String(orderFilePath).replace(/\\/g, "/")}"`,
            '"-Wl,--no-warn-symbol-ordering"',
          );
        }
      }

      const godotCppArchive = path.join(
        godotCppRoot,
        "bin",
        `libgodot-cpp.android.template_release.${normArch}.a`,
      );
      const wee8Archive = path.join(v8Root, "Lib", "Android", androidAbi, "libwee8.a");
      const linkRspPath = path.join(buildDir, "android_link.rsp");
      const quotePosix = (p) => `"${String(p).replace(/\\/g, "/")}"`;
      const linkTokens = [
        `--target=${targetTriple}`,
        `-march=${march}`,
        "-shared",
        "-fvisibility=hidden",
        "-Wl,-z,max-page-size=16384",
        "-Wl,--gc-sections",
        "-Wl,--exclude-libs,ALL",
        "-Wl,-s",
        ...orderFlags,
        ...linkObjects.map(quotePosix),
        quotePosix(godotCppArchive),
        quotePosix(wee8Archive),
        "-llog",
        "-o",
        quotePosix(rawOutSo),
      ];
      fs.writeFileSync(linkRspPath, linkTokens.join("\n") + "\n", "utf8");

      const linkRes = childProcess.spawnSync(ndkClang, [`@${linkRspPath}`], {
        cwd: buildDir,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      });
      if (linkRes.error) throw linkRes.error;
      if (linkRes.status !== 0 || !fs.existsSync(rawOutSo)) {
        throw Object.assign(new Error(
          `Android ${normArch} 单体 .so 链接失败 (status=${linkRes.status})：\n${linkRes.stdout || ""}\n${linkRes.stderr || ""}`,
        ), { code: "AOT_BUILD_FAILED" });
      }

      return finishLink(fs.readFileSync(rawOutSo));
    }

    throw new Error(`linkMonolithicNativeRuntime 暂不支持平台：${platform}`);
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true });
  }
}

function writeStampedLinkProvenance(projectDir, link, artifactSha256) {
  if (!link?.provenance) return null;
  const dir = path.join(projectDir, ".godottsx", "aot-provenance");
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, artifactSha256 + ".json");
  const record = { ...link.provenance, linkedArtifactSha256: link.binarySha256, artifactSha256 };
  fs.writeFileSync(file, JSON.stringify(record, null, 2) + "\n");
  return file;
}

module.exports = {
  verifyLinkInputs,
  writeStampedLinkProvenance,
  linkMonolithicNativeRuntime,
};
