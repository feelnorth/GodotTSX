#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const canonicalProject = path.join(root, "godot-js-bridge-demo");
const canonicalDll = path.join(
  canonicalProject,
  "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll",
);
const sourceDll = path.join(
  canonicalProject,
  "addons", "godottsx_runtime", "bin", "windows", "debug-v8", "godottsx_runtime.dll",
);
const headlessSource = path.join(
  canonicalProject,
  "tests", "headless_v8_native_variant_lifetime_validation.gd",
);
const nativeRuntimeRoot = path.join(root, "native", "godottsx_runtime");
const requiredNativeBuildInputs = [
  "native/godottsx_runtime/SConstruct",
  "native/godottsx_runtime/build/scons/runtime_sources.py",
  "native/godottsx_runtime/build/scons/v8_backend.py",
  "native/godottsx_runtime/build/scons/output_paths.py",
].map((relativePath) => path.join(root, relativePath));
const nativeBuildInputPaths = collectNativeBuildInputs(nativeRuntimeRoot);
for (const requiredInput of requiredNativeBuildInputs) {
  assert.ok(
    nativeBuildInputPaths.includes(path.resolve(requiredInput)),
    `Required native build input is missing from freshness evidence: ${requiredInput}`,
  );
}

const godot = resolveGodotExecutable();
assert.ok(fs.existsSync(sourceDll), "Windows V8 debug runtime artifact is missing.");
assert.ok(fs.existsSync(canonicalDll), "Canonical QuickJS debug runtime artifact is missing.");
assert.ok(fs.existsSync(headlessSource), "V8 native Variant lifetime headless validation is missing.");

const nativeBuildInputs = nativeBuildInputPaths.map(fileEvidence);
const newestNativeSourceMtimeMs = Math.max(
  ...nativeBuildInputPaths.map((inputPath) => fs.statSync(inputPath).mtimeMs),
);
const sourceDllStat = fs.statSync(sourceDll);
assert.ok(
  sourceDllStat.mtimeMs >= newestNativeSourceMtimeMs,
  "Windows V8 debug DLL is stale; run npm.cmd run build:native-runtime-windows-debug-v8.",
);

const runId = `${process.pid}-${Date.now()}`;
const generatedRoot = path.join(
  root,
  ".generated-checks",
  "v8-native-variant-lifetime-projects",
  runId,
);
const generatedProject = path.join(generatedRoot, "project");
const generatedLoadedDll = path.join(
  generatedProject,
  "addons", "godottsx_runtime", "bin", "windows", "debug", "godottsx_runtime.dll",
);
const generatedExtension = path.join(
  generatedProject,
  "addons", "godottsx_runtime", "godottsx_runtime.gdextension",
);
const generatedHeadless = path.join(
  generatedProject,
  "tests", "headless_v8_native_variant_lifetime_validation.gd",
);
const generatedExtensionList = path.join(
  generatedProject,
  ".godot",
  "extension_list.cfg",
);
const userHome = path.join(generatedRoot, "user-home");
const provenanceDirectory = path.join(
  root,
  ".generated-checks",
  "v8-native-variant-lifetime-provenance",
);
const provenancePath = path.join(provenanceDirectory, `${runId}.json`);
const validationArgs = [
  "--headless",
  "--path", generatedProject,
  "--script", "res://tests/headless_v8_native_variant_lifetime_validation.gd",
  "--quit-after", "600",
  "--", "v8",
];
const validationCommand = {
  executable: normalizePath(godot),
  args: validationArgs.map(normalizePath),
  cwd: normalizePath(root),
};

const sourceDllEvidence = fileEvidence(sourceDll);
const headlessFixture = fileEvidence(headlessSource);
const runner = fileEvidence(__filename);
const godotExecutable = fileEvidence(godot);
const canonicalDllBeforeEvidence = fileEvidence(canonicalDll);
const sourceSha256 = sourceDllEvidence.sha256;
const canonicalSha256Before = canonicalDllBeforeEvidence.sha256;

let generatedSha256 = "";
let generatedSha256After = "";
let generatedDllBeforeEvidence = null;
let generatedDllAfterEvidence = null;
let generatedHeadlessEvidence = null;
let canonicalDllAfterEvidence = canonicalDllBeforeEvidence;
let canonicalSha256After = canonicalSha256Before;
let validationPassed = false;
let validationResult = {
  exitCode: null,
  signal: null,
  error: null,
};
let primaryError = null;
let finalizationError = null;
let cleanupError = null;

try {
  fs.mkdirSync(path.dirname(generatedLoadedDll), { recursive: true });
  fs.mkdirSync(path.dirname(generatedHeadless), { recursive: true });
  fs.mkdirSync(path.dirname(generatedExtensionList), { recursive: true });
  fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
  fs.mkdirSync(provenanceDirectory, { recursive: true });
  fs.writeFileSync(
    path.join(generatedProject, "project.godot"),
    minimalProjectFile(),
    "utf8",
  );
  fs.writeFileSync(generatedExtension, minimalGdextensionFile(), "utf8");
  fs.writeFileSync(
    generatedExtensionList,
    "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
    "utf8",
  );
  fs.copyFileSync(headlessSource, generatedHeadless);
  fs.copyFileSync(sourceDll, generatedLoadedDll);

  generatedDllBeforeEvidence = fileEvidence(generatedLoadedDll);
  generatedHeadlessEvidence = fileEvidence(generatedHeadless);
  generatedSha256 = generatedDllBeforeEvidence.sha256;
  assert.equal(
    generatedSha256,
    sourceSha256,
    "Generated validation DLL differs from debug-v8 output.",
  );
  assert.equal(
    generatedHeadlessEvidence.sha256,
    headlessFixture.sha256,
    "Generated headless fixture differs from its source.",
  );
  assert.equal(
    sha256(canonicalDll),
    canonicalSha256Before,
    "Canonical DLL changed during fixture setup.",
  );

  const result = spawnSync(godot, validationArgs, {
    cwd: root,
    env: {
      ...process.env,
      APPDATA: userHome,
      XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
    },
    encoding: "utf8",
    timeout: 600000,
    windowsHide: true,
  });
  validationResult = {
    exitCode: result.status,
    signal: result.signal || null,
    error: result.error ? String(result.error.stack || result.error.message || result.error) : null,
  };
  process.stdout.write(result.stdout || "");
  process.stderr.write(result.stderr || "");
  if (result.error) throw result.error;
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  assert.equal(result.status, 0, output);
  assert.doesNotMatch(output, /v8_runtime_dependency_missing|v8_backend_selected/);
  assert.doesNotMatch(output, /ObjectDB instances leaked|Leaked instance:/);
  assert.doesNotMatch(output, /Fatal error|Check failed:/);
  assert.match(
    output,
    /v8_native_variant_lifetime_validation_passed:v8:100000:active-gc-10000/,
  );
  generatedDllAfterEvidence = fileEvidence(generatedLoadedDll);
  generatedSha256After = generatedDllAfterEvidence.sha256;
  assert.equal(
    generatedSha256After,
    sourceSha256,
    "Godot loaded or mutated an unexpected generated DLL.",
  );
  validationPassed = true;
} catch (error) {
  primaryError = error;
} finally {
  try {
    canonicalDllAfterEvidence = fileEvidence(canonicalDll);
    canonicalSha256After = canonicalDllAfterEvidence.sha256;
    assert.equal(
      canonicalSha256After,
      canonicalSha256Before,
      "Canonical QuickJS DLL changed during V8 validation.",
    );
    const provenance = {
      kind: "godottsx-v8-native-variant-lifetime-validation-provenance-v2",
      runId,
      validationPassed,
      nativeBuildInputs,
      buildFreshness: {
        newestNativeSourceMtimeUtc: new Date(newestNativeSourceMtimeMs).toISOString(),
        sourceDllMtimeUtc: sourceDllStat.mtime.toISOString(),
        sourceDllNotOlderThanInputs:
          sourceDllStat.mtimeMs >= newestNativeSourceMtimeMs,
      },
      headlessFixture,
      generatedHeadlessFixture: generatedHeadlessEvidence,
      runner,
      godotExecutable,
      sourceDll: sourceDllEvidence,
      generatedDllBefore: generatedDllBeforeEvidence,
      generatedDllAfter: generatedDllAfterEvidence,
      canonicalDllBefore: canonicalDllBeforeEvidence,
      canonicalDllAfter: canonicalDllAfterEvidence,
      sourceSha256,
      generatedSha256,
      generatedSha256After,
      canonicalSha256Before,
      canonicalSha256After,
      validationCommand,
      validationResult,
      exitCode: validationResult.exitCode,
    };
    fs.writeFileSync(
      provenancePath,
      `${JSON.stringify(provenance, null, 2)}\n`,
      "utf8",
    );
    console.log(`v8_native_variant_lifetime_provenance_path:${normalizePath(path.relative(root, provenancePath))}`);
    console.log(`v8_native_variant_lifetime_dll_provenance:${JSON.stringify({
      sourceSha256,
      generatedSha256After,
      canonicalSha256Before,
      canonicalSha256After,
      exitCode: validationResult.exitCode,
    })}`);
  } catch (error) {
    finalizationError = error;
  }
  try {
    removeGeneratedProject(generatedRoot);
  } catch (error) {
    cleanupError = error;
  }
  const errors = [primaryError, finalizationError, cleanupError].filter(Boolean);
  if (errors.length === 1) throw errors[0];
  if (errors.length > 1) {
    throw new AggregateError(
      errors,
      "V8 native Variant validation and cleanup reported multiple failures.",
    );
  }
}

console.log("Godot Windows V8 native Variant lifetime validation completed.");

function minimalProjectFile() {
  return `; Generated Task 3 validation project.\nconfig_version=5\n\n[application]\nconfig/name="GodotTSX V8 Native Variant Lifetime Validation"\n\n[rendering]\nrenderer/rendering_method="gl_compatibility"\nrenderer/rendering_method.mobile="gl_compatibility"\n`;
}

function minimalGdextensionFile() {
  return `[configuration]\nentry_symbol = "godottsx_runtime_library_init"\ncompatibility_minimum = "4.3"\nreloadable = false\n\n[libraries]\nwindows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/debug/godottsx_runtime.dll"\n`;
}

function resolveGodotExecutable() {
  const candidates = [
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64_console.exe"),
    path.join(root, ".tools", "godot", "Godot_v4.6.2-stable_win64.exe"),
  ].filter(Boolean);
  const found = candidates.find((candidate) => fs.existsSync(candidate));
  assert.ok(
    found,
    "Godot 4.6.2 executable is required for V8 native Variant lifetime validation.",
  );
  return path.resolve(found);
}

function collectNativeBuildInputs(directory) {
  const acceptedExtensions = new Set([".c", ".cc", ".cpp", ".h", ".hpp", ".py"]);
  const inputs = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__pycache__") continue;
      inputs.push(...collectNativeBuildInputs(absolutePath));
      continue;
    }
    if (!entry.isFile()) continue;
    if (entry.name === "SConstruct" || acceptedExtensions.has(path.extname(entry.name))) {
      inputs.push(path.resolve(absolutePath));
    }
  }
  return inputs.sort((left, right) => left.localeCompare(right));
}

function fileEvidence(filePath) {
  const absolutePath = path.resolve(filePath);
  const stat = fs.statSync(absolutePath);
  const relativePath = path.relative(root, absolutePath);
  const evidencePath = relativePath.startsWith(`..${path.sep}`)
    ? absolutePath
    : relativePath;
  return {
    path: normalizePath(evidencePath),
    bytes: stat.size,
    sha256: sha256(absolutePath),
    mtimeUtc: stat.mtime.toISOString(),
  };
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function normalizePath(filePath) {
  return String(filePath).replaceAll("\\", "/");
}

function removeGeneratedProject(target) {
  const generatedChecksRoot = path.resolve(root, ".generated-checks");
  const resolvedTarget = path.resolve(target);
  assert.ok(
    resolvedTarget.startsWith(`${generatedChecksRoot}${path.sep}`),
    "Generated validation cleanup escaped .generated-checks.",
  );
  fs.rmSync(resolvedTarget, {
    recursive: true,
    force: true,
    maxRetries: 10,
    retryDelay: 100,
  });
}
