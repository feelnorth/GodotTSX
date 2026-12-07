#!/usr/bin/env node
"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const root = path.resolve(__dirname, "../..");
const VERSION = "13.6.233.17";
const MARKER = "v8136shared";
const OLD_SUFFIX = "godotjs462typeddual";
const godot = path.join(root, ".tools/godot-4.6.2-src");
const oldModule = path.join(root, ".generated-checks/godotjs-reference-module/GodotJS");
const moduleDir = path.join(root, ".generated-checks/godotjs-shared-v8-module/GodotJS");
const stageRoot = path.dirname(moduleDir);
const backend = path.join(root, ".third_party_cache/puerts-backend-v8/v8_" + VERSION);
const oldProvenancePath = path.join(root, ".generated-checks/windows-v8-canonical-commercial/common-host.provenance.json");
const provenancePath = path.join(root, ".generated-checks/windows-v8-canonical-commercial/common-host-shared-v8.provenance.json");
const manifestPath = path.join(stageRoot, "source-manifest.json");
const settingsPath = path.join(moduleDir, "godottsx-v8-build-settings.json");
const artifactPath = path.join(godot, "bin/godot.windows.template_release.x86_64." + OLD_SUFFIX + "." + MARKER + ".exe");
const consolePath = path.join(godot, "bin/godot.windows.template_release.x86_64." + OLD_SUFFIX + "." + MARKER + ".console.exe");
const runtimeArtifacts = [
  "godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll",
  ".generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll",
  ".generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll",
  ".generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll",
].map(file => path.join(root, file));
// Dependency libraries and host executables are large. Keep the wrapper's own
// committed memory bounded while the compiler/linker runs in another process.
const sha = file => {
  const hash = crypto.createHash("sha256");
  const buffer = Buffer.allocUnsafe(256 * 1024);
  const fd = fs.openSync(file, "r");
  try {
    for (;;) {
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (bytes === 0) break;
      hash.update(buffer.subarray(0, bytes));
    }
  } finally { fs.closeSync(fd); }
  return hash.digest("hex");
};
const digest = text => crypto.createHash("sha256").update(text).digest("hex");
const norm = value => String(value).replaceAll("\\", "/");
const relative = value => norm(path.relative(root, value));
const readJson = file => JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
function parseArgs(argv) {
  const options = { check: false, prepareOnly: false, dryRun: false, jobs: 1 };
  const seen = new Set();
  for (const arg of argv) {
    const key = arg.split("=")[0];
    assert.ok(!seen.has(key), "Duplicate aligned-host argument: " + key);
    seen.add(key);
    if (arg === "--check") options.check = true;
    else if (arg === "--prepare-only") options.prepareOnly = true;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg.startsWith("--jobs=")) options.jobs = Number(arg.slice(7));
    else throw new Error("Unknown aligned-host argument: " + arg);
  }
  assert.ok(Number.isSafeInteger(options.jobs) && options.jobs === 1, "Aligned host uses one compiler process.");
  assert.ok([options.check, options.prepareOnly, options.dryRun].filter(Boolean).length <= 1);
  return options;
}
function replaceExactly(source, from, to) {
  assert.equal(source.split(from).length, 2, "Pinned build-script fragment missing or repeated: " + from);
  return source.replace(from, to);
}
function renderConfig(source) {
  const excluded = [norm(moduleDir).toLowerCase(), norm(stageRoot).toLowerCase()];
  return replaceExactly(source, "def configure(env):\n    pass", [
    "def configure(env):",
    "    # Keep private custom-module search paths out of unrelated engine compile commands.",
    "    private_paths = " + JSON.stringify(excluded),
    "    env['CPPPATH'] = [p for p in env.get('CPPPATH', []) if str(p).replace('\\\\', '/').lower() not in private_paths]",
  ].join("\n"));
}
function renderSCsub(source) {
  source = replaceExactly(source, 'import io\n', 'import io\nimport json\n');
  source = replaceExactly(source, 'deps_v8_version = "12.4.254.21"', 'deps_v8_version = "' + VERSION + '"');
  source = replaceExactly(source, 'jsb_arch = env["arch"]', [
    'jsb_arch = env["arch"]',
    "if jsb_platform != 'windows' or jsb_arch != 'x86_64' or env['target'] != 'template_release' or env['tests']:",
    "    raise RuntimeError('Shared V8 comparison module only supports Windows x86_64 template_release with tests=no')",
    "# Change final program names, not object/library suffixes or the old executable.",
    "env['PROGSUFFIX'] = env['PROGSUFFIX'].replace('.exe', '." + MARKER + ".exe')",
    "env['PROGSUFFIX_WRAP'] = env['PROGSUFFIX_WRAP'].replace('.console.exe', '." + MARKER + ".console.exe')",
  ].join("\n"));
  source = replaceExactly(source, 'env_jsb = env_modules.Clone()', [
    'env_jsb = env_modules.Clone()',
    "env_jsb.Prepend(CPPPATH=[" + JSON.stringify(norm(moduleDir)) + "])",
    "env_jsb['CPPDEFINES'] = [d for d in env_jsb.get('CPPDEFINES', []) if (d[0] if isinstance(d, tuple) else str(d)) not in ('V8_COMPRESS_POINTERS', 'V8_ENABLE_SANDBOX', 'USING_V8_SHARED')]",
    "for flag_key in ('CCFLAGS', 'CXXFLAGS'):",
    "    env_jsb[flag_key] = [f for f in env_jsb.get(flag_key, []) if str(f) not in ('/std:c++17', '/std:c++20')]",
    "# Declare v8::TypedArray before Godot's global TypedArray<T> reaches V8's friend declaration.",
    "env_jsb.Append(CXXFLAGS=['/std:c++20', '/Zc:__cplusplus', '/FIv8-forward.h'])",
    "env_jsb.AppendUnique(CPPDEFINES=['BUILDING_V8_SHARED', 'PLATFORM_WINDOWS'])",
    "env.AppendUnique(LINKFLAGS=['shlwapi.lib'])",
  ].join("\n"));
  source = replaceExactly(source, '        env_jsb.AppendUnique(CPPDEFINES=["V8_COMPRESS_POINTERS"])',
    "        # V8 consumer scope uses the shared library's uncompressed ABI.");
  source = replaceExactly(source, '    env_jsb.Append(CPPPATH=[f"#modules/{module_name}/v8/include"])',
    "    env_jsb.Append(CPPPATH=[" + JSON.stringify(norm(path.join(moduleDir, "v8/include"))) + "])");
  source = replaceExactly(source, 'env.modules_sources += module_obj', [
    "# Persist the actual V8 consumer environment; parent non-V8 defines are not ABI evidence.",
    "shared_settings = { 'version': '" + VERSION + "', 'cppDefines': [str(d) for d in env_jsb.get('CPPDEFINES', [])],",
    "    'cppPaths': [str(p) for p in env_jsb.get('CPPPATH', [])], 'cxxFlags': [str(f) for f in env_jsb.get('CXXFLAGS', [])],",
    "    'ccFlags': [str(f) for f in env_jsb.get('CCFLAGS', [])], 'modulePath': " + JSON.stringify(norm(moduleDir)) + ",",
    "    'effectiveCxxFlags': env_jsb.subst('$CXXFLAGS'), 'effectiveCcFlags': env_jsb.subst('$CCFLAGS'), 'effectiveCppDefines': env_jsb.subst('$_CPPDEFFLAGS'),",
    "    'consumerArguments': [str(v) for v in env_jsb.subst_list('$CCFLAGS $CXXFLAGS $_CPPDEFFLAGS $_CPPINCFLAGS')[0]],",
    "    'compilerExecutable': env_jsb.WhereIs(env_jsb.subst('$CXX')), 'compilerInclude': env_jsb['ENV'].get('INCLUDE', '') }",
    "with open(" + JSON.stringify(norm(settingsPath)) + ", 'w', encoding='utf-8') as shared_settings_file:",
    "    json.dump(shared_settings, shared_settings_file, sort_keys=True, indent=2)",
    'env.modules_sources += module_obj',
  ].join("\n"));
  return source;
}
function run(executable, args, label, cwd = root) {
  const result = cp.spawnSync(executable, args, { cwd, env: process.env, encoding: "utf8", windowsHide: true, maxBuffer: 128 * 1024 * 1024 });
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  if (result.error || result.status !== 0) {
    const dir = path.join(root, ".generated-checks/windows-v8-canonical-commercial/aligned-build-failures", Date.now() + "-" + process.pid);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "stdout.log"), result.stdout || "");
    fs.writeFileSync(path.join(dir, "stderr.log"), result.stderr || "");
    fs.writeFileSync(path.join(dir, "failure.json"), JSON.stringify({ label, executable, args, status: result.status, signal: result.signal, error: result.error ? String(result.error) : null }, null, 2));
    throw new Error(label + " failed; retained at " + relative(dir));
  }
}
function listFiles(directory) {
  const result = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const item = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      if (![".git", ".cache", "__pycache__", "node_modules", "bin", "obj"].includes(entry.name)) result.push(...listFiles(item));
    } else if (entry.isFile() && !/\.(?:obj|pdb|ilk|exp|pyc)$/i.test(item)) result.push(item);
  }
  return result.sort();
}
function writeGenerated(file, contents) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (!fs.existsSync(file) || !fs.readFileSync(file).equals(Buffer.from(contents))) fs.writeFileSync(file, contents);
}
function assertSharedV8Dependencies(provenances, currentInputs) {
  assert.equal(provenances.length, 4, "Shared V8 requires all four current Runtime build records");
  const prefix = relative(backend) + "/";
  const normalize = inputs => {
    const entries = inputs.filter(item => item.path.startsWith(prefix));
    assert.equal(new Set(entries.map(item => item.path)).size, entries.length, "Duplicate shared V8 input");
    assert.ok(entries.some(item => item.path === prefix + "Inc/v8-version.h"), "Missing shared V8 version header");
    assert.ok(entries.some(item => item.path === prefix + "Lib/Win64/wee8.lib"), "Missing shared V8 library");
    return entries.map(item => ({ path: item.path, sha256: item.sha256 })).sort((a, b) => a.path.localeCompare(b.path));
  };
  const actual = normalize(currentInputs);
  for (const provenance of provenances) {
    assert.deepEqual(actual, normalize(provenance.buildInputs || []), "Shared V8 dependency mismatch against current Runtime provenance");
  }
}
function assertModuleInventory(directory, expectedPaths) {
  const actual = listFiles(directory).map(file => norm(path.relative(directory, file)))
    .filter(file => file !== "godottsx-v8-build-settings.json").sort();
  assert.deepEqual(actual, [...expectedPaths].sort(), "Shared module inventory mismatch (extra or missing sealed source)");
}
function prepare(oldEvidence, checkOnly) {
  const records = oldEvidence.inputs.filter(item => item.path.startsWith("godotjs-module/") && !item.path.startsWith("godotjs-module/v8/"));
  const previous = fs.existsSync(manifestPath) ? readJson(manifestPath) : null;
  if (checkOnly) assert.ok(previous, "Shared V8 module has not been prepared");
  if (!previous) assert.equal(fs.existsSync(moduleDir), false, "Refuse to overwrite an untracked module tree");
  const inputs = listFiles(path.join(backend, "Inc")).map(from => ({ from, local: "v8/include/" + norm(path.relative(path.join(backend, "Inc"), from)) }));
  inputs.push({ from: path.join(backend, "Lib/Win64/wee8.lib"), local: "v8/windows_x86_64_release/v8_monolith.lib" });
  assertSharedV8Dependencies(runtimeArtifacts.map(file => readJson(file + ".provenance.json")),
    inputs.map(item => ({ path: relative(item.from), sha256: sha(item.from) })));
  const expectedPaths = [...records.map(item => item.path.slice("godotjs-module/".length)), ...inputs.map(item => item.local)];
  if (previous) assertModuleInventory(moduleDir, expectedPaths);
  const sourceFiles = [];
  for (const entry of records) {
    const local = entry.path.slice("godotjs-module/".length);
    assert.ok(local && !local.startsWith("../") && !path.isAbsolute(local));
    const from = path.join(oldModule, local);
    assert.equal(sha(from), entry.sha256, "Pinned module changed: " + local);
    let content = fs.readFileSync(from);
    if (local === "config.py") content = Buffer.from(renderConfig(content.toString("utf8").replace(/\r\n/g, "\n")));
    if (local === "SCsub") content = Buffer.from(renderSCsub(content.toString("utf8").replace(/\r\n/g, "\n")));
    const output = path.join(moduleDir, local);
    let outputSha = crypto.createHash("sha256").update(content).digest("hex");
    if (previous?.generatedOutputs?.[local]) {
      assert.equal(sha(output), previous.generatedOutputs[local], "Changed SCons-generated input: " + local);
      outputSha = previous.generatedOutputs[local];
      content = fs.readFileSync(output);
    }
    if (checkOnly) assert.equal(sha(output), outputSha, "Shared module input changed: " + local);
    else if (previous && fs.existsSync(output)) {
      const old = previous.files.find(item => item.path === local);
      assert.ok(old, "Unrecorded aligned input: " + local);
      assert.ok(sha(output) === old.generatedSha256 || sha(output) === outputSha, "User change in derived input: " + local);
      writeGenerated(output, content);
    } else writeGenerated(output, content);
    sourceFiles.push({ path: local, originalSha256: entry.sha256, generatedSha256: outputSha });
  }
  for (const item of inputs) {
    const target = path.join(moduleDir, item.local);
    const hash = sha(item.from);
    if (checkOnly || fs.existsSync(target)) assert.equal(sha(target), hash, "Shared V8 dependency bytes differ: " + item.local);
    else { fs.mkdirSync(path.dirname(target), { recursive: true }); fs.copyFileSync(item.from, target); }
    sourceFiles.push({ path: item.local, originalSha256: hash, generatedSha256: hash });
  }
  const value = { schemaVersion: 1, kind: "fixed-godotjs-shared-v8-build-input", sourceCommit: oldEvidence.godotJsSourceCommit,
    oldModule: relative(oldModule), module: relative(moduleDir), version: VERSION,
    originalCheckoutUntouched: true, originalJunctionUntouched: true, files: sourceFiles,
    generatedOutputs: previous?.generatedOutputs || {} };
  assertModuleInventory(moduleDir, expectedPaths);
  if (checkOnly) assert.deepEqual(previous, value);
  else writeGenerated(manifestPath, JSON.stringify(value, null, 2) + "\n");
  return value;
}
function recordGeneratedOutputs() {
  const manifest = readJson(manifestPath);
  assertModuleInventory(moduleDir, manifest.files.map(item => item.path));
  manifest.generatedOutputs = {};
  for (const name of ["jsb_project_preset.gen.cpp", "jsb.gen.h"]) {
    const value = sha(path.join(moduleDir, name));
    manifest.generatedOutputs[name] = value;
    const entry = manifest.files.find(item => item.path === name);
    assert.ok(entry, "SCons output is not part of the sealed module inputs: " + name);
    entry.generatedSha256 = value;
  }
  writeGenerated(manifestPath, JSON.stringify(manifest, null, 2) + "\n");
}
function validateSettings() {
  const settings = readJson(settingsPath);
  assert.equal(settings.version, VERSION);
  for (const value of settings.cppDefines) {
    assert.ok(!/V8_COMPRESS_POINTERS|V8_ENABLE_SANDBOX|USING_V8_SHARED/.test(value), "Wrong shared V8 ABI define: " + value);
  }
  assert.ok(settings.cppDefines.includes("BUILDING_V8_SHARED"));
  assert.ok(settings.cxxFlags.includes("/std:c++20"));
  assert.ok(settings.cxxFlags.includes("/FIv8-forward.h"), "V8 declarations must precede Godot's global TypedArray template");
  assert.ok(!settings.cxxFlags.includes("/std:c++17") && !settings.ccFlags.includes("/std:c++17"));
  assert.ok(settings.ccFlags.includes("/MT") || settings.cxxFlags.includes("/MT"), "Shared V8 requires MT static CRT");
  assert.equal(settings.modulePath, norm(moduleDir));
  assert.ok(settings.cppPaths.includes(norm(path.join(moduleDir, "v8/include"))));
  assert.ok(!settings.cppPaths.some(item => item.includes("#modules/GodotJS/v8/include")), "V8 consumer still searches legacy headers");
  assert.ok(Array.isArray(settings.consumerArguments) && settings.consumerArguments.includes("/FIv8-forward.h"));
  assert.ok(!settings.consumerArguments.some(value => /V8_COMPRESS_POINTERS|V8_ENABLE_SANDBOX|USING_V8_SHARED/.test(value)));
  assert.ok(path.isAbsolute(settings.compilerExecutable) && settings.compilerInclude.length > 0);
  return settings;
}
function createEvidence(oldEvidence, buildArguments, python) {
  const settings = validateSettings();
  const manifest = readJson(manifestPath);
  const inputs = [
    { path: relative(__filename), sha256: sha(__filename), bytes: fs.statSync(__filename).size },
    ...oldEvidence.inputs.filter(item => !item.path.startsWith("godotjs-module/") && item.path !== "tools/windows-v8-canonical-commercial/build-common-host.cjs"),
    ...listFiles(moduleDir).map(file => ({ path: "godotjs-module/" + norm(path.relative(moduleDir, file)), sha256: sha(file), bytes: fs.statSync(file).size })),
    { path: relative(manifestPath), sha256: sha(manifestPath), bytes: fs.statSync(manifestPath).size },
  ].sort((a,b) => a.path.localeCompare(b.path));
  const lib = path.join(backend, "Lib/Win64/wee8.lib");
  return { ...oldEvidence,
    godotJsModule: { junctionPath: oldEvidence.godotJsModule.junctionPath, realPath: relative(moduleDir),
      sourceCommit: oldEvidence.godotJsSourceCommit, selection: "custom-module-override" },
    godotJsRuntimeBuild: { ...oldEvidence.godotJsRuntimeBuild,
      requiredOutputs: oldEvidence.godotJsRuntimeBuild.requiredOutputs.map(item => relative(path.join(moduleDir, path.relative(oldModule, path.join(root, item))))) },
    artifact: relative(artifactPath), artifactBytes: fs.statSync(artifactPath).size, artifactSha256: sha(artifactPath),
    consoleArtifact: relative(consolePath), consoleArtifactBytes: fs.statSync(consolePath).size, consoleArtifactSha256: sha(consolePath),
    inputFingerprint: digest(inputs.map(item => item.path + "\0" + item.sha256 + "\n").join("")), inputs,
    command: [relative(python), ...buildArguments.map(norm)], jobs: 1,
    v8Dependency: { kind: "shared-godottsx-v8", version: VERSION, backendRoot: relative(backend),
      librarySha256: sha(lib), headerSha256: sha(path.join(backend, "Inc/v8-version.h")),
      pointerCompression: false, sandbox: false, privateCompilerSettings: settings, sourceManifestSha256: sha(manifestPath) },
  };
}
function captureRuntimeSeals(files) {
  assert.equal(files.length, 4, "All four Runtime artifacts must be preserved");
  return files.flatMap(file => {
    const hash = sha(file), provenance = file + ".provenance.json";
    assert.equal(readJson(provenance).artifactSha256, hash, "Runtime DLL does not match provenance: " + file);
    return [[file, hash], [provenance, sha(provenance)]];
  });
}
function assertFileSeals(seals) {
  for (const [file, hash] of seals) assert.equal(sha(file), hash, "Preserved artifact changed: " + file);
}
function main(options) {
  assert.equal(process.platform, "win32");
  const oldHost = readJson(oldProvenancePath);
  const oldSeals = [oldProvenancePath, path.join(root, oldHost.artifact), path.join(root, oldHost.consoleArtifact)]
    .map(file => [file, sha(file)]).concat(captureRuntimeSeals(runtimeArtifacts));
  try {
    run(process.execPath, [path.join(__dirname, "build-common-host.cjs"), "--check"], "legacy-common-host-read-only-check");
    prepare(oldHost, options.check);
    if (options.prepareOnly) { console.log("shared_v8_module_prepared:" + relative(moduleDir)); return; }
    const python = process.env.PYTHON || path.join(root, ".tools/py-scons/Scripts/python.exe");
    const args = ["-m", "SCons", "-C", godot, "platform=windows", "target=template_release", "arch=x86_64",
      "d3d12=no", "disable_path_overrides=no", "extra_suffix=" + OLD_SUFFIX, "module_GodotJS_enabled=yes",
      "skip_js_runtime=yes", "use_typescript=no", "tests=no",
      "custom_modules=" + norm(path.join(root, "native/godottsx_engine_typed_host")) + "," + norm(moduleDir), "-j1"];
    if (!options.check) {
      run(python, options.dryRun ? [...args, "-n"] : args, options.dryRun ? "aligned-host-dry-run" : "aligned-host-build");
      recordGeneratedOutputs();
      prepare(oldHost, true);
      validateSettings();
      if (options.dryRun) { console.log("shared_v8_dry_run_validated"); return; }
    }
    const evidence = createEvidence(oldHost, args, python);
    if (options.check) assert.deepEqual(readJson(provenancePath), evidence, "Aligned host inputs/outputs changed");
    else writeGenerated(provenancePath, JSON.stringify(evidence, null, 2) + "\n");
    console.log("shared_v8_common_host:" + relative(artifactPath));
    console.log("shared_v8_common_host_sha256:" + evidence.artifactSha256);
    console.log("shared_v8_common_host_provenance:" + relative(provenancePath));
  } finally {
    assertFileSeals(oldSeals);
    assert.equal(norm(fs.realpathSync(path.join(godot, "modules/GodotJS"))).toLowerCase(), norm(fs.realpathSync(oldModule)).toLowerCase());
  }
}
if (require.main === module) {
  try { main(parseArgs(process.argv.slice(2))); }
  catch (error) { console.error(error.stack || String(error)); process.exitCode = 1; }
}
module.exports = { parseArgs, renderConfig, renderSCsub, VERSION, artifactPath, provenancePath, moduleDir,
  assertSharedV8Dependencies, assertModuleInventory, captureRuntimeSeals, assertFileSeals };
