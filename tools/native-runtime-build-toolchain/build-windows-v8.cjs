#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const {
  createBuildInputSnapshot,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
  writeNativeRuntimeArtifactProvenance,
} = require("./native-runtime-artifact-freshness.cjs");

const root = path.resolve(__dirname, "..", "..");
const HOT_ORDER_FILE_PATH = path.join(
  root,
  "native",
  "godottsx_runtime",
  "build",
  "scons",
  "windows_v8_speed_hot_order.txt",
);

function parseRecordedHotOrderCompilerVersion(orderFileContent) {
  for (const rawLine of String(orderFileContent || "").split(/\r?\n/u)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (!line.startsWith(";")) break;
    const match = /^;\s*Generated-By-MSVC-Compiler-Version:\s*([0-9]+(?:\.[0-9]+){2,3})\s*$/iu.exec(line);
    if (match) return match[1];
  }
  return null;
}

function parseCurrentCompilerVersionFromOutput(output) {
  const match = /^godottsx_current_msvc_version:([0-9]+(?:\.[0-9]+){2,3})\s*$/mu.exec(
    String(output || ""),
  );
  return match ? match[1] : null;
}

function findStaleHotOrderWarningLines(output) {
  return String(output || "")
    .split(/\r?\n/u)
    .map(line => line.trim())
    .filter(line => /\bLNK4037\s*:/iu.test(line));
}

function extractStaleHotOrderSymbols(warningLines) {
  const symbols = [];
  const seen = new Set();
  for (const line of warningLines) {
    const match = /\bLNK4037\b\s*:\s*[^?_A-Za-z0-9]*([?_A-Za-z0-9@$]+)/iu.exec(String(line || ""));
    if (match && match[1] && !seen.has(match[1])) {
      seen.add(match[1]);
      symbols.push(match[1]);
    }
  }
  return symbols;
}

function assertNoStaleHotOrderWarnings({
  bindingProfile,
  target,
  shipping = false,
  testProbes = false,
  output = "",
  artifactPath = null,
  recordedCompilerVersion = undefined,
  currentCompilerVersion = undefined,
  onWarning = null,
}) {
  if (bindingProfile !== "speed" || target !== "template_release") {
    return { status: "skipped", warningCount: 0, missingSymbols: [] };
  }
  const warningLines = findStaleHotOrderWarningLines(output);
  if (warningLines.length === 0) {
    return { status: "clean", warningCount: 0, missingSymbols: [] };
  }
  const recorded = recordedCompilerVersion !== undefined
    ? recordedCompilerVersion
    : (fs.existsSync(HOT_ORDER_FILE_PATH)
      ? parseRecordedHotOrderCompilerVersion(fs.readFileSync(HOT_ORDER_FILE_PATH, "utf8"))
      : null);
  const current = currentCompilerVersion !== undefined
    ? currentCompilerVersion
    : parseCurrentCompilerVersionFromOutput(output);
  const missingSymbols = extractStaleHotOrderSymbols(warningLines);
  const variantLabel = shipping
    ? "speed-shipping"
    : testProbes
      ? "speed-test-probes"
      : "speed-release";

  if (recorded && current && current !== recorded) {
    const symbolList = missingSymbols.length > 0
      ? missingSymbols.slice(0, 50).map(sym => `  - ${sym}`).join("\n")
      : warningLines.slice(0, 10).map(line => `  ${line}`).join("\n");
    const extraCount = missingSymbols.length > 50 ? `\n  ... (+${missingSymbols.length - 50} more)` : "";
    const warningMessage =
      `WARNING: Windows V8 ${variantLabel} link emitted ${warningLines.length} LNK4037 stale hot-order warning(s), ` +
      `but current MSVC cl.exe (${current}) differs from windows_v8_speed_hot_order.txt recorded compiler version (${recorded}). ` +
      `Continuing build with degraded hot-function ordering; regenerate native/godottsx_runtime/build/scons/windows_v8_speed_hot_order.txt ` +
      `with MSVC ${current} to restore full layout pinning.\nMissing symbol(s):\n${symbolList}${extraCount}`;
    if (typeof onWarning === "function") {
      onWarning(warningMessage);
    } else {
      console.warn(warningMessage);
    }
    return {
      status: "warned-compiler-mismatch",
      warningCount: warningLines.length,
      missingSymbols,
      recordedCompilerVersion: recorded,
      currentCompilerVersion: current,
      warningMessage,
    };
  }

  if (artifactPath) {
    if (fs.existsSync(artifactPath)) {
      fs.unlinkSync(artifactPath);
    }
    const provenancePath = `${artifactPath}.provenance.json`;
    if (fs.existsSync(provenancePath)) {
      fs.unlinkSync(provenancePath);
    }
  }
  const shippingHint = shipping
    ? " and verify shipping stealth renames in native/godottsx_runtime/SConstruct match include/godottsx/shipping_stealth_preinclude.h"
    : "";
  const versionDetail = recorded && current
    ? ` (MSVC cl.exe ${current} matches recorded ${recorded})`
    : recorded
      ? ` (recorded MSVC ${recorded}, current cl.exe version unavailable; failing closed)`
      : " (recorded MSVC compiler version missing from hot-order header; failing closed)";
  const preview = warningLines.slice(0, 10).join("\n  ");
  throw new Error(
    `Windows V8 ${variantLabel} link emitted ${warningLines.length} LNK4037 stale hot-order warning(s)${versionDetail}. ` +
    `Refresh native/godottsx_runtime/build/scons/windows_v8_speed_hot_order.txt${shippingHint}:\n  ${preview}`
  );
}

function main() {
const cliArguments = process.argv.slice(2);
const debug = cliArguments.includes("--debug");
const testProbes = cliArguments.includes("--test-probes");
const shipping = cliArguments.includes("--shipping");
const directEngineCalls = cliArguments.includes("--direct-engine-calls");
const valueFast = cliArguments.includes("--value-fast");
const profileArguments = cliArguments.filter(argument => argument.startsWith("--binding-profile="));
if (profileArguments.length > 1) throw new Error("Windows V8 binding profile may only be selected once.");
const bindingProfile = profileArguments.length === 0 ? "compact" : profileArguments[0].slice("--binding-profile=".length);
createWindowsV8BuildDescriptor({ bindingProfile, directEngineCalls, valueFast, shipping });
const jobsArguments = cliArguments.filter(argument => argument.startsWith("--jobs="));
if (jobsArguments.length > 1) {
  throw new Error("Windows V8 build jobs may only be selected once.");
}
const jobs = Number(jobsArguments.length === 0
  ? process.env.GODOTTSX_WINDOWS_V8_BUILD_JOBS || "1"
  : jobsArguments[0].slice("--jobs=".length));
if (!Number.isSafeInteger(jobs) || jobs < 1) {
  throw new Error("Windows V8 build jobs must be a positive integer.");
}
const unknownArguments = cliArguments.filter(argument =>
  argument !== "--debug" &&
  argument !== "--test-probes" &&
  argument !== "--shipping" &&
  argument !== "--direct-engine-calls" &&
  argument !== "--value-fast" &&
  !argument.startsWith("--binding-profile=") &&
  !argument.startsWith("--jobs=")
);
if (unknownArguments.length > 0) {
  throw new Error(`Unsupported Windows V8 build argument: ${unknownArguments.join(", ")}`);
}
if (debug && testProbes) {
  throw new Error("Windows V8 --debug and --test-probes builds are separate artifact modes.");
}
if (shipping && (debug || testProbes)) {
  throw new Error("Windows V8 --shipping cannot be combined with --debug or --test-probes.");
}
if (process.platform !== "win32") {
  throw new Error("The Windows V8 native runtime build must run on Windows.");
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
const target = debug ? "template_debug" : "template_release";
const { artifactPath, artifactLabel, build } = windowsV8RuntimeArtifactDefinition(root, {
  target,
  testProbes,
  shipping,
  bindingProfile,
  directEngineCalls,
  valueFast,
});
const preBuildInputPaths = windowsV8RuntimeBuildInputPaths(root, {
  target,
  includeGodotCppArchive: false,
  includeGodotCppGenerated: false,
});
createBuildInputSnapshot(root, preBuildInputPaths);
const sconsArguments = [
  "-m",
  "SCons",
  "-C",
  runtimeDir,
  `-j${jobs}`,
  "platform=windows",
  "arch=x86_64",
  `target=${target}`,
  "runtime_variant=v8",
  `v8_backend_root=${v8BackendRoot}`,
  `enable_test_probes=${testProbes ? "yes" : "no"}`,
  `shipping=${shipping ? "yes" : "no"}`,
  `binding_profile=${bindingProfile}`,
  `direct_engine_calls=${directEngineCalls ? "yes" : "no"}`,
  `value_fast=${valueFast ? "yes" : "no"}`,
];

const result = childProcess.spawnSync(resolvePython(), sconsArguments, {
  cwd: root,
  env: process.env,
  encoding: "utf8",
  maxBuffer: 64 * 1024 * 1024,
  windowsHide: true,
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assertNoStaleHotOrderWarnings({
  bindingProfile,
  target,
  shipping,
  testProbes,
  output: `${result.stdout || ""}\n${result.stderr || ""}`,
  artifactPath,
});
if (result.status !== 0) process.exit(result.status ?? 1);
if (!fs.existsSync(artifactPath)) {
  throw new Error(`Windows V8 native runtime artifact missing after build: ${artifactPath}`);
}

const buildInputPaths = windowsV8RuntimeBuildInputPaths(root, { target });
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
}

function resolvePython() {
  const candidates = [
    process.env.PYTHON,
    path.join(root, ".tools", "py-scons", "Scripts", "python.exe"),
    "python.exe",
    "python",
  ].filter(Boolean);
  return candidates.find(candidate => !path.isAbsolute(candidate) || fs.existsSync(candidate));
}

function normalizePath(value) {
  return String(value).replace(/\\/g, "/");
}

module.exports = {
  HOT_ORDER_FILE_PATH,
  assertNoStaleHotOrderWarnings,
  extractStaleHotOrderSymbols,
  findStaleHotOrderWarningLines,
  parseCurrentCompilerVersionFromOutput,
  parseRecordedHotOrderCompilerVersion,
};

if (require.main === module) {
  main();
}
