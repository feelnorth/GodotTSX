#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const DEFAULT_ROOT = path.resolve(__dirname, "..", "..");

// Minimal handwritten C++ runtime & scene-tree root classes (~28 of 944 classes)
const CORE_RUNTIME_CLASSES = Object.freeze([
  "Object",
  "RefCounted",
  "Resource",
  "Node",
  "Node2D",
  "Node3D",
  "CanvasItem",
  "Control",
  "Geometry2D",
  "SceneTree",
  "SceneTreeTimer",
  "MainLoop",
  "Window",
  "Viewport",
  "Engine",
  "OS",
  "Time",
  "ProjectSettings",
  "Input",
  "InputEvent",
  "ResourceLoader",
  "FileAccess",
  "DirAccess",
  "PackedScene",
  "Script",
  "ScriptExtension",
  "ScriptLanguage",
  "ScriptLanguageExtension",
  "WorkerThreadPool",
]);

function camelToSnakeCase(name) {
  return String(name || "")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .toLowerCase();
}

function extractUnderlyingClassName(rawType) {
  let t = String(rawType || "").trim();
  if (!t) return "";
  if (/^typedarray::/i.test(t)) {
    t = t.slice("typedarray::".length).trim();
  }
  const enumMatch = /^(?:enum|bitfield)::([^.]+)\./i.exec(t);
  if (enumMatch) {
    return enumMatch[1];
  }
  t = t.replace(/^(?:const\s+)/, "").replace(/[\s*&]+$/, "");
  if (t.includes(",")) {
    return t.split(",")[0].trim();
  }
  return t;
}

function walkProjectFiles(projectDir, predicate) {
  const results = [];
  if (!projectDir || !fs.existsSync(projectDir)) return results;
  const skipDirs = new Set([
    ".git",
    ".godot",
    ".godottsx",
    ".vscode",
    ".generated-checks",
    "node_modules",
    "libs",
    "addons",
    "bundle",
    "build",
    "dist",
    "export_templates",
  ]);
  const walk = (dir) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skipDirs.has(ent.name)) continue;
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) {
        walk(full);
      } else if (ent.isFile() && predicate(ent.name, full)) {
        results.push(full);
      }
    }
  };
  walk(projectDir);
  return results;
}

function scanProjectGodotClassClosure(options = {}) {
  const root = path.resolve(options.root || DEFAULT_ROOT);
  const projectDir = path.resolve(options.projectDir || process.cwd());
  const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
  if (!fs.existsSync(registryPath)) {
    throw new Error(`缺少 Godot 全量 API 注册表：${registryPath}`);
  }
  const registry = JSON.parse(fs.readFileSync(registryPath, "utf8"));
  const allClasses = Array.isArray(registry.classes) ? registry.classes : [];
  const classMetaMap = new Map(allClasses.map((cls) => [cls.name, cls]));
  const allExposedSet = new Set(classMetaMap.keys());
  const inheritsMap = new Map();
  for (const cls of allClasses) {
    if (cls.inherits) {
      inheritsMap.set(cls.name, cls.inherits);
    }
  }

  const keptClasses = new Set();
  for (const coreName of CORE_RUNTIME_CLASSES) {
    if (allExposedSet.has(coreName)) keptClasses.add(coreName);
  }
  if (Array.isArray(options.extraClasses)) {
    for (const extra of options.extraClasses) {
      if (allExposedSet.has(String(extra))) keptClasses.add(String(extra));
    }
  }

  const referencedMemberNames = new Set([
    "get_tree",
    "get_root",
    "get_viewport",
    "get_window",
    "get_parent",
    "get_node",
    "get_node_or_null",
    "get_child",
    "find_child",
    "instantiate",
    "duplicate",
    "load",
  ]);

  const ts = require(path.join(root, "node_modules", "typescript"));
  const codeFiles = walkProjectFiles(
    projectDir,
    (name) => (name.endsWith(".ts") || name.endsWith(".js")) && !name.endsWith(".d.ts"),
  );
  for (const filePath of codeFiles) {
    const src = fs.readFileSync(filePath, "utf8");
    const sf = ts.createSourceFile(
      filePath,
      src,
      ts.ScriptTarget.ES2022,
      true,
      filePath.endsWith(".js") ? ts.ScriptKind.JS : ts.ScriptKind.TS,
    );
    const visit = (node) => {
      if (ts.isIdentifier(node)) {
        const text = node.text;
        if (allExposedSet.has(text)) {
          keptClasses.add(text);
        }
      } else if (ts.isPropertyAccessExpression(node)) {
        const propName = node.name.text;
        referencedMemberNames.add(propName);
        referencedMemberNames.add(camelToSnakeCase(propName));
      } else if (ts.isStringLiteralLike(node)) {
        const text = node.text.trim();
        if (allExposedSet.has(text)) {
          keptClasses.add(text);
        }
      }
      ts.forEachChild(node, visit);
    };
    visit(sf);
  }

  const resourceFiles = walkProjectFiles(
    projectDir,
    (name) => name.endsWith(".tscn") || name.endsWith(".tres") || name === "project.godot",
  );
  const typeAttrRe = /\btype="([A-Za-z0-9_]+)"/g;
  const subResCtorRe = /\b([A-Za-z][A-Za-z0-9_]+)\s*\(/g;
  for (const resFile of resourceFiles) {
    const raw = fs.readFileSync(resFile, "utf8");
    let m;
    while ((m = typeAttrRe.exec(raw)) !== null) {
      if (allExposedSet.has(m[1])) keptClasses.add(m[1]);
    }
    while ((m = subResCtorRe.exec(raw)) !== null) {
      if (allExposedSet.has(m[1])) keptClasses.add(m[1]);
    }
  }

  // Fixed-point closure over inheritance hierarchy + return/property types of called member names
  let changed = true;
  while (changed) {
    changed = false;
    for (const clsName of Array.from(keptClasses)) {
      let parent = inheritsMap.get(clsName);
      while (parent) {
        if (allExposedSet.has(parent) && !keptClasses.has(parent)) {
          keptClasses.add(parent);
          changed = true;
        }
        parent = inheritsMap.get(parent);
      }
      const meta = classMetaMap.get(clsName);
      if (!meta) continue;
      for (const method of meta.methods || []) {
        if (!referencedMemberNames.has(method.name)) continue;
        const retType = extractUnderlyingClassName(method.return_value && method.return_value.type);
        if (retType && allExposedSet.has(retType) && !keptClasses.has(retType)) {
          keptClasses.add(retType);
          changed = true;
        }
      }
      for (const prop of meta.properties || []) {
        if (!referencedMemberNames.has(prop.name)) continue;
        for (const piece of String(prop.type || "").split(",")) {
          const propType = extractUnderlyingClassName(piece);
          if (propType && allExposedSet.has(propType) && !keptClasses.has(propType)) {
            keptClasses.add(propType);
            changed = true;
          }
        }
      }
    }
  }

  const sortedKept = Array.from(keptClasses).sort();
  return {
    totalAvailableClasses: allExposedSet.size,
    keptClassCount: sortedKept.length,
    prunedClassCount: allExposedSet.size - sortedKept.length,
    prunedRatio: Number(((allExposedSet.size - sortedKept.length) / Math.max(1, allExposedSet.size)).toFixed(4)),
    keptClasses: sortedKept,
  };
}

function writeFileIfChanged(dstPath, contentBufferOrString) {
  const nextBuf = Buffer.isBuffer(contentBufferOrString)
    ? contentBufferOrString
    : Buffer.from(String(contentBufferOrString), "utf8");
  if (fs.existsSync(dstPath)) {
    const curBuf = fs.readFileSync(dstPath);
    if (curBuf.equals(nextBuf)) {
      return false;
    }
  }
  fs.mkdirSync(path.dirname(dstPath), { recursive: true });
  fs.writeFileSync(dstPath, nextBuf);
  return true;
}

function syncHandwrittenFiles(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (!ent.isFile()) continue;
    const ext = path.extname(ent.name).toLowerCase();
    if (![".cpp", ".c", ".h", ".hpp", ".inc", ".py"].includes(ext) && ent.name !== "SConstruct") {
      continue;
    }
    const srcFile = path.join(srcDir, ent.name);
    const dstFile = path.join(dstDir, ent.name);
    writeFileIfChanged(dstFile, fs.readFileSync(srcFile));
  }
}

function syncHandwrittenTree(srcDir, dstDir) {
  if (!fs.existsSync(srcDir)) return;
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, ent.name);
    const dstPath = path.join(dstDir, ent.name);
    if (ent.isDirectory()) {
      if (ent.name === "kernel" || ent.name === "__pycache__") continue;
      syncHandwrittenTree(srcPath, dstPath);
    } else if (ent.isFile()) {
      const ext = path.extname(ent.name).toLowerCase();
      if ([".cpp", ".c", ".h", ".hpp", ".inc", ".py"].includes(ext) || ent.name === "SConstruct") {
        writeFileIfChanged(dstPath, fs.readFileSync(srcPath));
      }
    }
  }
}

function stageTrimmedRuntimeWorkspace(root, stageRoot, keptClasses) {
  const canonicalRuntime = path.join(root, "native", "godottsx_runtime");
  const stagedRuntime = path.join(stageRoot, "work", "godottsx_runtime");
  fs.mkdirSync(stagedRuntime, { recursive: true });

  writeFileIfChanged(
    path.join(stagedRuntime, "SConstruct"),
    fs.readFileSync(path.join(canonicalRuntime, "SConstruct")),
  );
  syncHandwrittenTree(path.join(canonicalRuntime, "build"), path.join(stagedRuntime, "build"));
  syncHandwrittenTree(path.join(canonicalRuntime, "include"), path.join(stagedRuntime, "include"));
  syncHandwrittenFiles(path.join(canonicalRuntime, "core"), path.join(stagedRuntime, "core"));
  syncHandwrittenFiles(path.join(canonicalRuntime, "godot"), path.join(stagedRuntime, "godot"));
  syncHandwrittenFiles(
    path.join(canonicalRuntime, "backends", "v8"),
    path.join(stagedRuntime, "backends", "v8"),
  );

  const stagedGenerated = path.join(stagedRuntime, "generated");
  fs.mkdirSync(stagedGenerated, { recursive: true });
  for (const builtinFile of ["godot_builtin_method_bindings.h", "godot_builtin_method_bindings.cpp"]) {
    writeFileIfChanged(
      path.join(stagedGenerated, builtinFile),
      fs.readFileSync(path.join(canonicalRuntime, "generated", builtinFile)),
    );
  }

  const keepJsonPath = path.join(stageRoot, "keep-classes.json");
  const generatorFingerprint = computeTrimmedGeneratorFingerprint(root);
  const nextKeepJson = JSON.stringify({ classes: keptClasses, generatorFingerprint }, null, 2) + "\n";
  const keepChanged = writeFileIfChanged(keepJsonPath, nextKeepJson);
  const shard0Path = path.join(stagedGenerated, "godot_typed_bindings_shard_000.cpp");
  const fastBindingsPath = path.join(stagedGenerated, "godot_v8_fast_bindings.cpp");

  if (keepChanged || !fs.existsSync(shard0Path) || !fs.existsSync(fastBindingsPath)) {
    const typedGenScript = path.join(
      root,
      "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs",
    );
    const registryPath = path.join(root, ".generated/godot-full-api-registry/godot-full-api-registry.json");
    const contractPath = path.join(root, "tools/godot-full-api-registry/full-api-generation-contract.json");
    const genTypedRes = childProcess.spawnSync(
      process.execPath,
      [
        "--max-old-space-size=4096",
        typedGenScript,
        registryPath,
        stagedGenerated,
        contractPath,
        "--native-only",
        `--keep-classes-file=${keepJsonPath}`,
      ],
      {
        cwd: root,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    if (genTypedRes.error) throw genTypedRes.error;
    if (genTypedRes.status !== 0) {
      throw new Error(
        `按需裁剪 C++ Typed 绑定生成失败（status=${genTypedRes.status}）：\n${genTypedRes.stdout || ""}\n${genTypedRes.stderr || ""}`,
      );
    }

    const ptrcallGenScript = path.join(
      root,
      "tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs",
    );
    const genPtrRes = childProcess.spawnSync(
      process.execPath,
      [
        ptrcallGenScript,
        `--out-dir=${stagedGenerated}`,
        `--keep-classes-file=${keepJsonPath}`,
      ],
      {
        cwd: root,
        encoding: "utf8",
        windowsHide: true,
        maxBuffer: 32 * 1024 * 1024,
      },
    );
    if (genPtrRes.error) throw genPtrRes.error;
    if (genPtrRes.status !== 0) {
      throw new Error(
        `按需裁剪 C++ Ptrcall 绑定生成失败（status=${genPtrRes.status}）：\n${genPtrRes.stdout || ""}\n${genPtrRes.stderr || ""}`,
      );
    }
  }

  return { stagedRuntime, stagedGenerated };
}

function computeTrimmedGeneratorFingerprint(root) {
  const hash = crypto.createHash("sha256");
  const addFile = (relPath) => {
    const absPath = path.join(root, relPath);
    if (!fs.existsSync(absPath)) return;
    hash.update(relPath.replace(/\\/g, "/") + "\0");
    hash.update(fs.readFileSync(absPath));
    hash.update("\0");
  };
  const addDir = (relDir) => {
    const absDir = path.join(root, relDir);
    if (!fs.existsSync(absDir)) return;
    const entries = fs.readdirSync(absDir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const ent of entries) {
      const childRel = `${relDir}/${ent.name}`;
      if (ent.isDirectory()) {
        if (ent.name !== "__pycache__" && ent.name !== "node_modules") addDir(childRel);
      } else if (ent.isFile()) {
        addFile(childRel);
      }
    }
  };
  addDir("tools/generate-godot-typed-bindings");
  addDir("tools/godot-ptrcall-bindings");
  addDir("tools/godot-structured-dictionary-schema");
  addFile("tools/godot-full-api-registry/full-api-generation-contract.json");
  addFile(".generated/godot-full-api-registry/godot-full-api-registry.json");
  addFile(".generated/godot-typed-fast-path/godot-typed-fast-path-report.json");
  addFile(".generated/godot-typed-bindings/godot-typed-abi.manifest.json");
  return hash.digest("hex");
}

function resolvePython(root) {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", process.platform === "win32" ? "python.exe" : "python"),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  const found = candidates.find((c) => !path.isAbsolute(c) || fs.existsSync(c));
  if (!found) {
    throw new Error("未找到可用的 Python / SCons 环境。");
  }
  return found;
}

function resolveAndroidSdkRoot() {
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    path.join(process.env.LOCALAPPDATA || "", "Android", "Sdk"),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, "ndk"))) {
      return candidate;
    }
  }
  throw new Error("未找到有效的 Android SDK（需包含 ndk 目录）。请设置 ANDROID_HOME。");
}

function resolveStageOutputBinary(stageRoot, platform, arch, bindingProfile, shipping) {
  if (platform === "windows") {
    if (shipping) {
      const sub = bindingProfile === "speed" ? "release-v8-speed-shipping" : "release-v8-shipping";
      return path.join(stageRoot, ".generated-checks/native-runtime-shipping/windows", sub, "godottsx_runtime.dll");
    }
    if (bindingProfile === "speed") {
      return path.join(stageRoot, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
    }
    return path.join(stageRoot, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
  }
  if (platform === "android") {
    if (shipping) {
      const sub = bindingProfile === "speed" ? "release-v8-speed-shipping" : "release-v8-shipping";
      return path.join(
        stageRoot,
        ".generated-checks/native-runtime-shipping/android",
        sub,
        arch,
        "libgodottsx_runtime.so",
      );
    }
    if (bindingProfile === "speed") {
      return path.join(
        stageRoot,
        ".generated-checks/native-runtime-speed/android/release-v8-speed",
        arch,
        "libgodottsx_runtime.so",
      );
    }
    return path.join(
      stageRoot,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8",
      arch,
      "libgodottsx_runtime.so",
    );
  }
  throw new Error(`不支持的原生裁剪目标平台：${platform}`);
}

function resolveBaselineBinaryPath(root, platform, arch, bindingProfile, shipping) {
  if (platform === "windows") {
    if (shipping) {
      const sub = bindingProfile === "speed" ? "release-v8-speed-shipping" : "release-v8-shipping";
      return path.join(root, ".generated-checks/native-runtime-shipping/windows", sub, "godottsx_runtime.dll");
    }
    if (bindingProfile === "speed") {
      return path.join(root, ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll");
    }
    return path.join(root, "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll");
  }
  if (platform === "android") {
    if (shipping) {
      const sub = bindingProfile === "speed" ? "release-v8-speed-shipping" : "release-v8-shipping";
      const shipCandidate = path.join(
        root,
        ".generated-checks/native-runtime-shipping/android",
        sub,
        arch,
        "libgodottsx_runtime.so",
      );
      if (fs.existsSync(shipCandidate)) return shipCandidate;
    }
    if (bindingProfile === "speed") {
      return path.join(
        root,
        ".generated-checks/native-runtime-speed/android/release-v8-speed",
        arch,
        "libgodottsx_runtime.so",
      );
    }
    return path.join(
      root,
      "godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8",
      arch,
      "libgodottsx_runtime.so",
    );
  }
  return "";
}

function buildTrimmedNativeRuntime(options = {}) {
  const startedAt = Date.now();
  const root = path.resolve(options.root || DEFAULT_ROOT);
  const projectDir = path.resolve(options.projectDir || process.cwd());
  const platform = options.platform === "android" ? "android" : "windows";
  const arch = platform === "android"
    ? (options.arch === "x86_64" ? "x86_64" : "arm64")
    : "x86_64";
  const bindingProfile = options.bindingProfile === "speed" ? "speed" : "compact";
  const shipping = (platform === "windows" || platform === "android") && Boolean(options.shipping);
  const jobs = Math.max(1, Math.min(Number(options.jobs) || os.cpus().length, 16));

  const closure = scanProjectGodotClassClosure({
    root,
    projectDir,
    extraClasses: options.extraClasses,
  });

  const shortTag =
    platform === "windows"
      ? `w${bindingProfile === "speed" ? "s" : "c"}${shipping ? "s" : ""}`
      : `a${arch === "x86_64" ? "x" : "6"}${bindingProfile === "speed" ? "s" : "c"}${shipping ? "s" : ""}`;
  const stageRoot = path.join(root, ".tools", "t", shortTag);
  const { stagedRuntime, stagedGenerated } = stageTrimmedRuntimeWorkspace(
    root,
    stageRoot,
    closure.keptClasses,
  );

  const stageArtifactPath = resolveStageOutputBinary(stageRoot, platform, arch, bindingProfile, shipping);
  if (fs.existsSync(stageArtifactPath)) {
    fs.rmSync(stageArtifactPath, { force: true });
  }

  const godotCppDir = path.join(root, ".tools", "godot-cpp");
  const prebuiltGodotCppLib =
    platform === "windows"
      ? path.join(godotCppDir, "bin", "libgodot-cpp.windows.template_release.x86_64.lib")
      : path.join(godotCppDir, "bin", `libgodot-cpp.android.template_release.${arch}.a`);
  const reusePrebuiltGodotCpp = fs.existsSync(prebuiltGodotCppLib);

  const v8BackendRoot = path.join(root, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17");
  const sconsArgs = [
    "-m",
    "SCons",
    "-C",
    stagedRuntime,
    `-j${jobs}`,
    `platform=${platform}`,
    `arch=${arch}`,
    "target=template_release",
    ...(reusePrebuiltGodotCpp ? ["build_library=no"] : []),
    "runtime_variant=v8",
    `v8_backend_root=${v8BackendRoot}`,
    `binding_profile=${bindingProfile}`,
    "strip_symbols=yes",
    ...(options.projectAotCppPath ? [`project_aot_cpp=${path.resolve(options.projectAotCppPath)}`] : []),
  ];

  const buildEnv = {
    ...process.env,
    GODOT_CPP_DIR: godotCppDir,
  };
  if (platform === "windows") {
    sconsArgs.push(
      "enable_test_probes=no",
      `shipping=${shipping ? "yes" : "no"}`,
      "direct_engine_calls=no",
      "value_fast=no",
    );
  } else {
    const androidHome = resolveAndroidSdkRoot();
    const ndkVersion = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
    sconsArgs.push(
      `shipping=${shipping ? "yes" : "no"}`,
      `ANDROID_HOME=${androidHome}`,
      `ndk_version=${ndkVersion}`,
    );
    buildEnv.ANDROID_HOME = androidHome;
    buildEnv.ANDROID_SDK_ROOT = androidHome;
  }

  const buildRes = childProcess.spawnSync(resolvePython(root), sconsArgs, {
    cwd: root,
    env: buildEnv,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    windowsHide: true,
  });
  if (options.quiet !== true) {
    if (buildRes.stdout) process.stdout.write(buildRes.stdout);
    if (buildRes.stderr) process.stderr.write(buildRes.stderr);
  }
  if (buildRes.error) throw buildRes.error;
  if (buildRes.status !== 0 || !fs.existsSync(stageArtifactPath)) {
    throw Object.assign(new Error(
      `按需裁剪原生库编译失败（platform=${platform}, arch=${arch}, status=${buildRes.status}）：\n${buildRes.stdout || ""}\n${buildRes.stderr || ""}`,
    ), { code: options.projectAotCppPath ? "AOT_BUILD_FAILED" : "NATIVE_BUILD_FAILED" });
  }

  const finalBinaryPath = options.outBinaryPath
    ? path.resolve(options.outBinaryPath)
    : stageArtifactPath;
  if (path.resolve(finalBinaryPath) !== path.resolve(stageArtifactPath)) {
    fs.mkdirSync(path.dirname(finalBinaryPath), { recursive: true });
    fs.copyFileSync(stageArtifactPath, finalBinaryPath);
  }

  const trimmedBytes = fs.statSync(finalBinaryPath).size;
  const trimmedSha256 = crypto.createHash("sha256").update(fs.readFileSync(finalBinaryPath)).digest("hex");
  const baselinePath = resolveBaselineBinaryPath(root, platform, arch, bindingProfile, shipping);
  const baselineBytes = baselinePath && fs.existsSync(baselinePath) ? fs.statSync(baselinePath).size : 0;
  const generatedShards = fs
    .readdirSync(stagedGenerated)
    .filter((f) => f.startsWith("godot_typed_bindings_shard_") && f.endsWith(".cpp")).length;

  return {
    ok: true,
    platform,
    arch,
    bindingProfile,
    shipping,
    projectDir,
    binaryPath: finalBinaryPath,
    trimmedBytes,
    trimmedMiB: Number((trimmedBytes / (1024 * 1024)).toFixed(2)),
    trimmedSha256,
    baselineBytes,
    baselineMiB: baselineBytes > 0 ? Number((baselineBytes / (1024 * 1024)).toFixed(2)) : null,
    savedBytes: baselineBytes > 0 ? baselineBytes - trimmedBytes : null,
    savedPercent:
      baselineBytes > 0
        ? Number((((baselineBytes - trimmedBytes) / baselineBytes) * 100).toFixed(2))
        : null,
    totalAvailableClasses: closure.totalAvailableClasses,
    keptClassCount: closure.keptClassCount,
    prunedClassCount: closure.prunedClassCount,
    keptClasses: closure.keptClasses,
    generatedShardCount: generatedShards,
    elapsedMs: Date.now() - startedAt,
  };
}

if (require.main === module) {
  const args = process.argv.slice(2);
  let projectDir = process.cwd();
  let platform = "windows";
  let arch = "x86_64";
  let bindingProfile = "compact";
  let shipping = false;
  let outBinaryPath = "";
  for (const arg of args) {
    if (arg.startsWith("--project=")) projectDir = arg.slice("--project=".length);
    else if (arg.startsWith("--platform=")) platform = arg.slice("--platform=".length);
    else if (arg.startsWith("--arch=")) arch = arg.slice("--arch=".length);
    else if (arg.startsWith("--binding-profile=")) bindingProfile = arg.slice("--binding-profile=".length);
    else if (arg === "--shipping") shipping = true;
    else if (arg.startsWith("--out=")) outBinaryPath = arg.slice("--out=".length);
  }
  const summary = buildTrimmedNativeRuntime({
    root: DEFAULT_ROOT,
    projectDir,
    platform,
    arch: platform === "android" && !args.some((a) => a.startsWith("--arch=")) ? "arm64" : arch,
    bindingProfile,
    shipping,
    outBinaryPath: outBinaryPath || undefined,
  });
  console.log(JSON.stringify(summary, null, 2));
}

module.exports = {
  CORE_RUNTIME_CLASSES,
  scanProjectGodotClassClosure,
  stageTrimmedRuntimeWorkspace,
  computeTrimmedGeneratorFingerprint,
  buildTrimmedNativeRuntime,
};
