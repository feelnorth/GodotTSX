#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "native-runtime-build-toolchain");
const jsonPath = path.join(outputDir, "native-runtime-build-toolchain.json");
const markdownPath = path.join(outputDir, "native-runtime-build-toolchain.md");
const pySconsSitePackages = path.join(root, ".tools", "py-scons", "Lib", "site-packages");

const report = createReport();
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = renderMarkdown(report);

if (process.argv.includes("--check")) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  if (!report.reproducibleNativeBuildReady) {
    throw new Error(`Native runtime build toolchain is not ready: ${report.blockingReasons.join(",") || "unknown"}`);
  }
  console.log("Native runtime build toolchain report is up to date.");
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(markdownPath, markdown, "utf8");
  console.log(`已生成原生运行时构建工具链报告：${relative(jsonPath)}`);
  console.log(`已生成原生运行时构建工具链报告：${relative(markdownPath)}`);
}

function createReport() {
  const tools = {
    python: inspectPython(),
    scons: inspectSCons(),
  };
  const androidBuild = inspectAndroidBuild();
  const nativeRuntime = inspectNativeRuntimeSources();
  const sourceNewestMtimeMs = nativeRuntime.sources
    .map(source => statMtimeMs(path.join(root, source)))
    .reduce((max, value) => Math.max(max, value), 0);
  const artifacts = inspectArtifacts(sourceNewestMtimeMs);
  const toolchainReady = tools.python.available && tools.scons.available && inspectGodotCpp().exists && androidBuild.available;
  const artifactsFreshAgainstSources = Object.values(artifacts).every(artifact => artifact.exists && artifact.freshAgainstSources);
  const blockingReasons = [];

  if (!toolchainReady) {
    blockingReasons.push("native-build-toolchain-missing");
  }
  if (!artifactsFreshAgainstSources) {
    blockingReasons.push("native-artifacts-stale-or-missing");
  }

  return {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs",
    reproducibleNativeBuildReady: toolchainReady && artifactsFreshAgainstSources,
    toolchainReady,
    artifactsFreshAgainstSources,
    blockingReasons,
    tools,
    androidBuild,
    godotCpp: inspectGodotCpp(),
    nativeRuntime,
    artifacts,
  };
}

function inspectPython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", "python.exe"),
    ...discoverBundledPythonCandidates(),
    "python",
    "python3",
    "py",
  ].filter(Boolean);

  const attempted = [];
  for (const candidate of candidates) {
    attempted.push(candidate);
    const probe = validatePythonExecutable(candidate);
    if (probe.available) {
      return {
        kind: "python",
        available: true,
        command: candidate,
        version: probe.version,
        candidates: attempted,
        error: "",
      };
    }
  }

  return {
    kind: "python",
    available: false,
    command: "",
    version: "",
    candidates: attempted,
    error: "python_not_found_or_not_runnable",
  };
}

function validatePythonExecutable(candidate) {
  const versionArgs = candidate === "py" ? ["-3", "--version"] : ["--version"];
  const smokeArgs = candidate === "py"
    ? ["-3", "-c", "print('jsbradge_python_smoke_ok')"]
    : ["-c", "print('jsbradge_python_smoke_ok')"];
  const versionProbe = spawn(candidate, versionArgs);
  if (versionProbe.status !== 0) {
    return {
      available: false,
      version: "",
      error: firstLine(versionProbe.stderr || versionProbe.stdout || versionProbe.error || "python version probe failed"),
    };
  }
  const version = firstLine(versionProbe.stdout || versionProbe.stderr);
  if (!/^Python 3\./.test(version)) {
    return {
      available: false,
      version,
      error: "python_3_required",
    };
  }
  const smokeProbe = spawn(candidate, smokeArgs);
  if (smokeProbe.status !== 0 || !/jsbradge_python_smoke_ok/.test(smokeProbe.stdout || smokeProbe.stderr)) {
    return {
      available: false,
      version: "",
      error: firstLine(smokeProbe.stderr || smokeProbe.stdout || smokeProbe.error || "python smoke probe failed"),
    };
  }
  return {
    available: true,
    version,
    error: "",
  };
}

function inspectSCons() {
  const candidates = [
    process.env.SCONS,
    path.join(root, ".tools", "py-scons", "Scripts", "scons.exe"),
    "scons",
    "scons.bat",
  ].filter(Boolean);
  const direct = inspectCommand("scons", candidates, candidate => [candidate, ["--version"]]);
  if (direct.available) {
    const python = inspectPython();
    const moduleCandidate = python.available ? `${python.command} -m SCons` : "python -m SCons";
    const bundledModuleCandidate = `${moduleCandidate} (PYTHONPATH=${pySconsSitePackages})`;
    return {
      ...direct,
      candidates: Array.from(new Set([...direct.candidates, moduleCandidate, bundledModuleCandidate])),
      pythonPath: fs.existsSync(pySconsSitePackages) ? pySconsSitePackages : "",
    };
  }

  const python = inspectPython();
  if (!python.available) {
    return direct;
  }
  const moduleProbe = spawn(python.command, python.command === "py" ? ["-3", "-m", "SCons", "--version"] : ["-m", "SCons", "--version"]);
  const moduleCandidate = `${python.command} -m SCons`;
  if (moduleProbe.status === 0) {
    return {
      kind: "scons",
      available: true,
      command: moduleCandidate,
      version: firstLine(moduleProbe.stdout || moduleProbe.stderr),
      candidates: [...direct.candidates, moduleCandidate],
      error: "",
    };
  }
  const bundledModuleCandidate = `${python.command} -m SCons (PYTHONPATH=${pySconsSitePackages})`;
  const bundledModuleProbe = fs.existsSync(pySconsSitePackages)
    ? spawn(python.command, python.command === "py" ? ["-3", "-m", "SCons", "--version"] : ["-m", "SCons", "--version"], {
      PYTHONPATH: prependPathEnv(process.env.PYTHONPATH || "", pySconsSitePackages),
    })
    : { status: 1, stdout: "", stderr: "", error: "py_scons_site_packages_missing" };
  return {
    kind: "scons",
    available: bundledModuleProbe.status === 0,
    command: bundledModuleProbe.status === 0 ? moduleCandidate : "",
    version: bundledModuleProbe.status === 0 ? firstLine(bundledModuleProbe.stdout || bundledModuleProbe.stderr) : "",
    candidates: [...direct.candidates, moduleCandidate, bundledModuleCandidate],
    pythonPath: bundledModuleProbe.status === 0 ? pySconsSitePackages : "",
    error: bundledModuleProbe.status === 0 ? "" : firstLine(bundledModuleProbe.stderr || bundledModuleProbe.stdout || bundledModuleProbe.error || "SCons module not available"),
  };
}

function discoverBundledPythonCandidates() {
  const candidates = [];
  const roots = [
    "D:\\soft\\androidSDK\\ndk",
    "D:\\soft\\androidNDK",
  ];
  for (const searchRoot of roots) {
    if (!fs.existsSync(searchRoot) || !fs.statSync(searchRoot).isDirectory()) continue;
    for (const ndkRoot of findNdkRoots(searchRoot, 0, 3).sort((left, right) => compareVersions(readNdkRevision(right), readNdkRevision(left)))) {
      candidates.push(
        path.join(ndkRoot, "toolchains", "llvm", "prebuilt", "windows-x86_64", "python3", "python.exe"),
        path.join(ndkRoot, "prebuilt", "windows-x86_64", "bin", "python.exe"),
      );
    }
  }
  return candidates.filter(candidate => fs.existsSync(candidate));
}

function inspectCommand(kind, candidates, buildArgs) {
  const attempted = [];
  for (const candidate of candidates) {
    attempted.push(candidate);
    const [command, args] = buildArgs(candidate);
    const result = spawn(command, args);
    if (result.status === 0) {
      return {
        kind,
        available: true,
        command,
        version: firstLine(result.stdout || result.stderr),
        candidates: attempted,
        error: "",
      };
    }
  }
  return {
    kind,
    available: false,
    command: "",
    version: "",
    candidates: attempted,
    error: "command_not_found_or_not_runnable",
  };
}

function inspectGodotCpp() {
  const relativePath = ".tools/godot-cpp/SConstruct";
  const absolutePath = path.join(root, relativePath);
  return {
    path: relativePath,
    exists: fs.existsSync(absolutePath),
    mtimeMs: statMtimeMs(absolutePath),
  };
}

function inspectAndroidBuild() {
  const candidates = [];
  const preferredVersion = process.env.JSBRADGE_ANDROID_NDK_VERSION || process.env.ANDROID_NDK_VERSION || "";
  const explicitNdkRoots = [
    process.env.ANDROID_NDK_ROOT,
    process.env.ANDROID_NDK_HOME,
    process.env.ANDROID_NDK,
  ].filter(Boolean);
  for (const ndkRoot of explicitNdkRoots) {
    addNdkCandidate(candidates, ndkRoot, path.basename(ndkRoot), "env");
  }

  const sdkRoots = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    "D:\\soft\\androidSDK",
    process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, "Android", "Sdk") : "",
    "C:\\Users\\Administrator\\AppData\\Local\\Android\\Sdk",
  ].filter(Boolean);
  for (const sdkRoot of sdkRoots) {
    const ndkRoot = path.join(sdkRoot, "ndk");
    if (!fs.existsSync(ndkRoot)) continue;
    for (const entry of fs.readdirSync(ndkRoot, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        addNdkCandidate(candidates, path.join(ndkRoot, entry.name), entry.name, "sdk");
      }
    }
  }
  addStandaloneNdkCandidates(candidates, "D:\\soft\\androidNDK", "default-soft-android-ndk");

  const uniqueCandidates = dedupeNdkCandidates(candidates);
  uniqueCandidates.sort(compareNdkCandidates);
  const selected = selectNdkCandidate(uniqueCandidates, preferredVersion);
  return {
    kind: "android-ndk",
    available: Boolean(selected),
    selectedVersion: selected ? selected.version : "",
    selectedPath: selected ? relativeOrAbsolute(selected.path) : "",
    selectedSdkRoot: selected?.sdkRoot ? relativeOrAbsolute(selected.sdkRoot) : "",
    toolchainPrebuiltDir: selected ? relativeOrAbsolute(selected.toolchainPrebuiltDir) : "",
    androidHomeArgument: selected?.sdkRoot ? `ANDROID_HOME=${relativeOrAbsolute(selected.sdkRoot)}` : "",
    sconsArgument: selected ? `ndk_version=${selected.version}` : "",
    sconsArguments: selected ? [
      ...(selected.sdkRoot ? [`ANDROID_HOME=${relativeOrAbsolute(selected.sdkRoot)}`] : []),
      `ndk_version=${selected.version}`,
    ] : [],
    preferredVersion,
    candidates: uniqueCandidates.map(candidate => ({
      version: candidate.version,
      path: relativeOrAbsolute(candidate.path),
      sdkRoot: candidate.sdkRoot ? relativeOrAbsolute(candidate.sdkRoot) : "",
      toolchainPrebuiltDir: relativeOrAbsolute(candidate.toolchainPrebuiltDir),
      source: candidate.source,
    })),
    error: selected ? "" : "android_ndk_not_found",
  };
}

function addNdkCandidate(candidates, candidatePath, version, source) {
  if (!isDirectory(candidatePath)) return;
  const resolvedVersion = /^\d+\.\d+\.\d+$/.test(String(version || "")) ? version : readNdkRevision(candidatePath);
  if (!resolvedVersion || !/^\d+\.\d+\.\d+$/.test(resolvedVersion)) return;
  if (!isBuildableNdkRoot(candidatePath)) return;
  candidates.push({
    path: candidatePath,
    version: resolvedVersion,
    source,
    sdkRoot: inferAndroidSdkRoot(candidatePath),
    toolchainPrebuiltDir: getNdkToolchainPrebuiltDir(candidatePath),
  });
}

function addStandaloneNdkCandidates(candidates, searchRoot, source) {
  if (!isDirectory(searchRoot)) return;
  for (const candidate of findNdkRoots(searchRoot, 0, 3)) {
    addNdkCandidate(candidates, candidate, readNdkRevision(candidate), source);
  }
}

function findNdkRoots(current, depth, maxDepth) {
  if (isBuildableNdkRoot(current)) {
    return [current];
  }
  if (depth >= maxDepth) return [];
  const results = [];
  for (const entry of readDirectoryEntries(current)) {
    if (entry.isDirectory()) {
      results.push(...findNdkRoots(path.join(current, entry.name), depth + 1, maxDepth));
    }
  }
  return results;
}

function readNdkRevision(candidatePath) {
  const sourceProperties = path.join(candidatePath, "source.properties");
  if (!isFile(sourceProperties)) return "";
  const match = /Pkg\.Revision\s*=\s*(\d+\.\d+\.\d+)/.exec(fs.readFileSync(sourceProperties, "utf8"));
  return match ? match[1] : "";
}

function isBuildableNdkRoot(candidatePath) {
  return isFile(path.join(candidatePath, "source.properties")) &&
    (isFile(path.join(candidatePath, "ndk-build.cmd")) || isFile(path.join(candidatePath, "ndk-build"))) &&
    isDirectory(getNdkToolchainPrebuiltDir(candidatePath));
}

function getNdkToolchainPrebuiltDir(candidatePath) {
  const hostDir = process.platform === "win32"
    ? "windows-x86_64"
    : process.platform === "darwin"
      ? "darwin-x86_64"
      : "linux-x86_64";
  return path.join(candidatePath, "toolchains", "llvm", "prebuilt", hostDir);
}

function inferAndroidSdkRoot(candidatePath) {
  const ndkParent = path.dirname(candidatePath);
  if (path.basename(ndkParent).toLowerCase() !== "ndk") {
    return "";
  }
  return path.dirname(ndkParent);
}

function dedupeNdkCandidates(candidates) {
  const byPath = new Map();
  for (const candidate of candidates) {
    byPath.set(path.resolve(candidate.path).toLowerCase(), candidate);
  }
  return [...byPath.values()];
}

function selectNdkCandidate(candidates, preferredVersion) {
  if (preferredVersion) {
    return candidates.find(candidate => candidate.version === preferredVersion) || null;
  }
  return candidates[0] || null;
}

function compareNdkCandidates(left, right) {
  return Number(Boolean(right.sdkRoot)) - Number(Boolean(left.sdkRoot)) ||
    compareVersions(right.version, left.version) ||
    left.path.localeCompare(right.path);
}

function compareVersions(left, right) {
  const leftParts = left.split(".").map(Number);
  const rightParts = right.split(".").map(Number);
  for (let index = 0; index < Math.max(leftParts.length, rightParts.length); index += 1) {
    const delta = (leftParts[index] || 0) - (rightParts[index] || 0);
    if (delta !== 0) return delta;
  }
  return 0;
}

function inspectNativeRuntimeSources() {
  const nativeRoot = path.join(root, "native", "jsbradge_runtime");
  const sourceDirectories = [
    "build/scons",
    "include",
    "core",
    "generated",
    "gameplay",
    "godot",
    "backends",
    "third_party/quickjs-ng",
  ];
  const sources = [
    path.join(nativeRoot, "SConstruct"),
    ...sourceDirectories.flatMap(relativeDir => listFiles(path.join(nativeRoot, relativeDir))),
  ]
    .filter(file => /(?:SConstruct|\.(?:c|cc|cpp|h|hpp|py))$/i.test(file))
    .map(relative)
    .sort();
  return {
    sconstruct: "native/jsbradge_runtime/SConstruct",
    sconstructExists: fs.existsSync(path.join(root, "native/jsbradge_runtime/SConstruct")),
    sources,
  };
}

function inspectArtifacts(sourceNewestMtimeMs) {
  return {
    windowsReleaseDll: inspectArtifact(
      "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/release/jsbradge_runtime.dll",
      sourceNewestMtimeMs,
    ),
    windowsDebugDll: inspectArtifact(
      "godot-js-bridge-demo/addons/jsbradge_runtime/bin/windows/debug/jsbradge_runtime.dll",
      sourceNewestMtimeMs,
    ),
    androidReleaseSo: inspectArtifact(
      "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release/arm64/libjsbradge_runtime.so",
      sourceNewestMtimeMs,
    ),
    androidReleaseV8So: inspectArtifact(
      "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android/release-v8/arm64/libjsbradge_runtime.so",
      sourceNewestMtimeMs,
    ),
  };
}

function inspectArtifact(relativePath, sourceNewestMtimeMs) {
  const absolutePath = path.join(root, relativePath);
  const exists = fs.existsSync(absolutePath) && fs.statSync(absolutePath).isFile();
  const mtimeMs = statMtimeMs(absolutePath);
  return {
    path: relativePath,
    exists,
    sizeBytes: exists ? fs.statSync(absolutePath).size : 0,
    sha256: exists ? sha256File(absolutePath) : "",
    mtimeMs,
    freshAgainstSources: exists && mtimeMs >= sourceNewestMtimeMs,
    sourceNewestMtimeMs,
  };
}

function renderMarkdown(model) {
  return [
    "# 原生 runtime 可复现构建工具链报告",
    "",
    "> 该报告由 `tools/native-runtime-build-toolchain/scan-native-runtime-build-toolchain.cjs` 生成，用于判断 native runtime 源码变更后是否具备本机可复现重编译和 artifact 新鲜度证据。",
    "",
    `- reproducibleNativeBuildReady：${model.reproducibleNativeBuildReady ? "是" : "否"}`,
    `- toolchainReady：${model.toolchainReady ? "是" : "否"}`,
    `- artifactsFreshAgainstSources：${model.artifactsFreshAgainstSources ? "是" : "否"}`,
    `- blockingReasons：${model.blockingReasons.join("、") || "无"}`,
    "",
    "## 工具链",
    "",
    "| 工具 | 可用 | 命令 | 版本/错误 |",
    "| --- | --- | --- | --- |",
    `| Python | ${model.tools.python.available ? "是" : "否"} | \`${model.tools.python.command || "-"}\` | ${model.tools.python.version || model.tools.python.error || "-"} |`,
    `| SCons | ${model.tools.scons.available ? "是" : "否"} | \`${model.tools.scons.command || "-"}\` | ${model.tools.scons.version || model.tools.scons.error || "-"} |`,
    `| Android NDK | ${model.androidBuild.available ? "是" : "否"} | \`${model.androidBuild.sconsArguments?.join(" ") || model.androidBuild.sconsArgument || "-"}\` | ${model.androidBuild.selectedVersion || model.androidBuild.error || "-"} |`,
    `| godot-cpp | ${model.godotCpp.exists ? "是" : "否"} | \`${model.godotCpp.path}\` | mtimeMs=${model.godotCpp.mtimeMs} |`,
    "",
    "## 源码清单",
    "",
    ...model.nativeRuntime.sources.map(source => `- \`${source}\``),
    "",
    "## Artifact 新鲜度",
    "",
    "| Artifact | 存在 | freshAgainstSources | SHA256 |",
    "| --- | --- | --- | --- |",
    ...Object.entries(model.artifacts).map(([id, artifact]) => `| ${id} | ${artifact.exists ? "是" : "否"} | ${artifact.freshAgainstSources ? "是" : "否"} | \`${artifact.sha256 || "-"}\` |`),
    "",
    "## 声明边界",
    "",
    "- 该报告只证明当前工作区是否具备 native runtime 可复现重编译条件和 artifact 新鲜度。",
    "- Python/SCons 缺失或源码晚于二进制 artifact 时，不得声明 native runtime 源码变更已经通过真实二进制重编译。",
    "- V8/JSC 真实后端仍需要独立依赖、实现、构建产物和目标平台运行证据。",
    "",
  ].join("\n");
}

function spawn(command, args, env = {}) {
  const result = childProcess.spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: {
      ...process.env,
      ...env,
    },
    timeout: 10000,
    windowsHide: true,
  });
  return {
    status: result.status,
    stdout: result.stdout || "",
    stderr: result.stderr || "",
    error: result.error ? String(result.error.message || result.error) : "",
  };
}

function listFiles(dir) {
  if (!isDirectory(dir)) return [];
  const results = [];
  for (const entry of readDirectoryEntries(dir)) {
    const absolute = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listFiles(absolute));
    } else if (entry.isFile()) {
      results.push(absolute);
    }
  }
  return results;
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function statMtimeMs(filePath) {
  return fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
}

function isFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function isDirectory(filePath) {
  try {
    return fs.statSync(filePath).isDirectory();
  } catch {
    return false;
  }
}

function readDirectoryEntries(dir) {
  try {
    return fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
}

function firstLine(value) {
  return String(value || "").split(/\r?\n/).find(line => line.trim())?.trim() || "";
}

function prependPathEnv(existing, entry) {
  return existing ? `${entry}${path.delimiter}${existing}` : entry;
}

function relative(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}

function relativeOrAbsolute(filePath) {
  const relativePath = path.relative(root, filePath);
  return relativePath.startsWith("..") || path.isAbsolute(relativePath) ? filePath : relativePath.replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Native runtime build toolchain report is missing: ${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Native runtime build toolchain report is stale: ${relative(filePath)}`);
  }
}
