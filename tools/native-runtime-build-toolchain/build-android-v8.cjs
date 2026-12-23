#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  androidV8RuntimeArtifactDefinition,
  androidV8RuntimeBuildInputPaths,
  createAndroidV8BuildDescriptor,
  createBuildInputSnapshot,
  writeNativeRuntimeArtifactProvenance,
} = require("./native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const cliArguments = process.argv.slice(2);
const debug = cliArguments.includes("--debug");
const shipping = cliArguments.includes("--shipping");
const archArguments = cliArguments.filter(argument => argument.startsWith("--arch="));
if (archArguments.length > 1) {
  throw new Error("Android V8 arch may only be selected once.");
}
const arch = archArguments.length === 0 ? "arm64" : archArguments[0].slice("--arch=".length);
const profileArguments = cliArguments.filter(argument => argument.startsWith("--binding-profile="));
if (profileArguments.length > 1) {
  throw new Error("Android V8 binding profile may only be selected once.");
}
const bindingProfile = profileArguments.length === 0
  ? "compact"
  : profileArguments[0].slice("--binding-profile=".length);
const target = debug ? "template_debug" : "template_release";
createAndroidV8BuildDescriptor({ arch, target, bindingProfile, shipping });

const jobsArguments = cliArguments.filter(argument => argument.startsWith("--jobs="));
if (jobsArguments.length > 1) {
  throw new Error("Android V8 build jobs may only be selected once.");
}
const defaultJobs = Math.max(1, Math.min(os.cpus().length, 16));
const jobs = Number(
  jobsArguments.length === 0
    ? process.env.GODOTTSX_ANDROID_V8_BUILD_JOBS || String(defaultJobs)
    : jobsArguments[0].slice("--jobs=".length),
);
if (!Number.isSafeInteger(jobs) || jobs < 1) {
  throw new Error("Android V8 build jobs must be a positive integer.");
}

const unknownArguments = cliArguments.filter(
  argument =>
    argument !== "--debug" &&
    argument !== "--shipping" &&
    !argument.startsWith("--arch=") &&
    !argument.startsWith("--binding-profile=") &&
    !argument.startsWith("--jobs="),
);
if (unknownArguments.length > 0) {
  throw new Error(`Unsupported Android V8 build argument: ${unknownArguments.join(", ")}`);
}

const androidHome = resolveAndroidSdkRoot();
const ndkVersion = process.env.GODOTTSX_ANDROID_NDK_VERSION || "28.1.13356709";
const ndkRoot = path.join(androidHome, "ndk", ndkVersion);
if (!fs.existsSync(ndkRoot)) {
  throw new Error(`Android NDK ${ndkVersion} missing under ${androidHome}`);
}

const runtimeDir = path.join(root, "native", "godottsx_runtime");
const v8BackendRoot = path.join(root, ".third_party_cache", "puerts-backend-v8", "v8_13.6.233.17");
const kernelBootstrapScript = path.join(root, "tools", "v8-kernel-bootstrap", "generate-v8-kernel-bootstrap.cjs");
const kernelCheckResult = childProcess.spawnSync(process.execPath, [kernelBootstrapScript, "--check"], {
  cwd: root,
  env: process.env,
  encoding: "utf8",
  windowsHide: true,
});
if (kernelCheckResult.stdout) process.stdout.write(kernelCheckResult.stdout);
if (kernelCheckResult.stderr) process.stderr.write(kernelCheckResult.stderr);
if (kernelCheckResult.error) throw kernelCheckResult.error;
if (kernelCheckResult.status !== 0) process.exit(kernelCheckResult.status ?? 1);

const { artifactPath, artifactLabel, build } = androidV8RuntimeArtifactDefinition(root, {
  arch,
  target,
  bindingProfile,
  shipping,
});
const preBuildInputs = androidV8RuntimeBuildInputPaths(root, {
  arch,
  target,
  includeGodotCppArchive: false,
  includeGodotCppGenerated: false,
});
createBuildInputSnapshot(root, preBuildInputs);
if (fs.existsSync(artifactPath)) {
  fs.unlinkSync(artifactPath);
}

const sconsArguments = [
  "-m",
  "SCons",
  "-C",
  runtimeDir,
  `-j${jobs}`,
  "platform=android",
  `arch=${arch}`,
  `target=${target}`,
  `ANDROID_HOME=${androidHome}`,
  `ndk_version=${ndkVersion}`,
  "runtime_variant=v8",
  `v8_backend_root=${v8BackendRoot}`,
  `binding_profile=${bindingProfile}`,
  ...(shipping ? ["shipping=yes"] : []),
];

const result = childProcess.spawnSync(resolvePython(), sconsArguments, {
  cwd: root,
  env: {
    ...process.env,
    ANDROID_HOME: androidHome,
    ANDROID_SDK_ROOT: androidHome,
  },
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  windowsHide: true,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status ?? 1);
if (!fs.existsSync(artifactPath)) {
  throw new Error(`Android V8 native runtime artifact missing after build: ${artifactPath}`);
}

verifyAndroidElfNoUndefinedV8Symbols(ndkRoot, artifactPath);

const buildInputPaths = androidV8RuntimeBuildInputPaths(root, {
  arch,
  target,
  includeGodotCppArchive: true,
});
const written = writeNativeRuntimeArtifactProvenance({
  root,
  artifactPath,
  artifactLabel,
  build,
  buildInputPaths,
  engineTypedHostAbiPath: path.join(
    root,
    "native",
    "godottsx_runtime",
    "core",
    "godottsx_engine_typed_host_abi.h",
  ),
  engineObjectHostAbiPath: path.join(
    root,
    "native",
    "godottsx_runtime",
    "core",
    "godottsx_engine_object_host_abi.h",
  ),
});
console.log(`native_runtime_artifact:${normalizePath(path.relative(root, artifactPath))}`);
console.log(`native_runtime_artifact_sha256:${written.provenance.artifactSha256}`);
console.log(`native_runtime_input_sha256:${written.provenance.inputFingerprint}`);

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

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", process.platform === "win32" ? "python.exe" : "python"),
    process.platform === "win32" ? "python.exe" : "python3",
    "python",
  ].filter(Boolean);
  return candidates.find(candidate => !path.isAbsolute(candidate) || fs.existsSync(candidate));
}

function normalizePath(value) {
  return String(value).replace(/\\/g, "/");
}

function verifyAndroidElfNoUndefinedV8Symbols(resolvedNdkRoot, soPath) {
  const hostTag = process.platform === "win32" ? "windows-x86_64" : process.platform === "darwin" ? "darwin-x86_64" : "linux-x86_64";
  const exeSuffix = process.platform === "win32" ? ".exe" : "";
  const llvmNm = path.join(resolvedNdkRoot, "toolchains", "llvm", "prebuilt", hostTag, "bin", `llvm-nm${exeSuffix}`);
  if (!fs.existsSync(llvmNm)) {
    throw new Error(`Android NDK llvm-nm missing: ${llvmNm}`);
  }
  const nmRes = childProcess.spawnSync(llvmNm, ["-D", "-u", soPath], {
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (nmRes.error) throw nmRes.error;
  if (nmRes.status !== 0) {
    throw new Error(`llvm-nm -D -u failed (${nmRes.status}): ${nmRes.stderr || nmRes.stdout}`);
  }
  const undefinedSymbols = String(nmRes.stdout || "")
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(Boolean)
    .map(line => {
      const m = line.match(/^(?:[0-9a-fA-F]+\s+)?U\s+(\S+)$/u);
      return m ? m[1] : line;
    })
    .map(sym => sym.replace(/@.*$/u, ""));

  const badSymbols = undefinedSymbols.filter(
    sym =>
      /^_Z(?:TI|TS|TV|N|NK)\d*v8/u.test(sym) ||
      /N2v8\d/u.test(sym) ||
      /12v8_inspector/u.test(sym) ||
      /^godottsx_/u.test(sym),
  );
  if (badSymbols.length > 0) {
    throw new Error(
      `Android .so contains forbidden undefined V8 / private runtime symbols (${soPath}):\n  ${badSymbols.join("\n  ")}`,
    );
  }
  console.log(`android_elf_undefined_symbol_check:ok (undefinedDynamicCount=${undefinedSymbols.length}, v8UndefinedCount=0)`);
}
