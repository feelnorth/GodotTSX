#!/usr/bin/env node
"use strict";

const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const {
  createWindowsV8BuildDescriptor,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

if (require.main === module) {
  main();
}

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = requireDirectory(options.project, "--project");
    const godot = resolveGodotExecutable(options.godotBin);
    const preset = options.preset || "Windows Embedded JS";
    const output = path.resolve(options.output || path.join(project, "build", "windows-embedded-js", "GodotTSX.exe"));
    const result = exportWindowsRuntimeVariant({
      project,
      godot,
      preset,
      output,
      timeoutMs: Number(options.timeoutMs || 180000),
    });
    console.log(`Windows runtime 变体已原子导出：${normalize(result.output)}`);
    console.log(`Windows runtime SHA-256：${result.runtimeSha256}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function exportWindowsRuntimeVariant({ project, godot, preset, output, timeoutMs = 180000 }) {
  const contract = resolveWindowsRuntimeExportContract(project, output, preset);
  cleanWindowsExportDirectory(contract.outputDir);

  const exported = childProcess.spawnSync(godot, [
    "--headless",
    "--path",
    project,
    "--export-release",
    preset,
    contract.output,
  ], {
    cwd: path.dirname(project),
    encoding: "utf8",
    timeout: timeoutMs,
    windowsHide: true,
  });
  if (exported.stdout) process.stdout.write(exported.stdout);
  if (exported.stderr) process.stderr.write(exported.stderr);
  if (exported.error) throw exported.error;
  if (exported.status !== 0) {
    throw new Error(`windows_runtime_variant_export_failed:${exported.status}`);
  }
  const exportOutput = `${exported.stdout || ""}\n${exported.stderr || ""}`;
  if (/GDExtension dynamic library not found|No loader found for resource:[\s\S]*expected type: Script|Failed loading resource:[\s\S]*\.tscn|Parse Error: File unrecognized/.test(exportOutput)) {
    throw new Error("windows_runtime_variant_export_runtime_loader_failed");
  }

  materializeWindowsRuntimeArtifacts(contract);
  const startupSmoke = runWindowsRuntimeExportSmoke(contract);
  return {
    ...validateWindowsRuntimeExport(contract),
    exportOutput,
    startupSmoke,
  };
}

function resolveWindowsRuntimeExportContract(project, output, preset = "Windows Embedded JS") {
  const manifestPath = path.join(project, "addons", "godottsx_runtime", "native-runtime-selection.json");
  if (!isFile(manifestPath)) {
    throw new Error("windows_runtime_variant_selection_manifest_missing");
  }
  const manifest = readJson(manifestPath, "windows_runtime_variant_selection_manifest_invalid");
  if (manifest.platform !== "windows" || manifest.configuration !== "release") {
    throw new Error(`windows_runtime_variant_selection_invalid:${manifest.platform || "unknown"}/${manifest.configuration || "unknown"}`);
  }
  if (manifest.selectionPolicy !== "no-fallback" || manifest.fallbackAllowed !== false) {
    throw new Error("windows_runtime_variant_selection_must_be_no_fallback");
  }
  const activeArtifact = resolveProjectRelativeFile(project, manifest.activeArtifact, "windows_runtime_variant_active_artifact");
  const expectedSha256 = String(manifest.sourceArtifactSha256 || manifest.sha256 || "").toLowerCase();
  const provenance = manifest.sourceArtifactProvenance;
  const expectedBuild = createWindowsV8BuildDescriptor();
  if (!/^[a-f0-9]{64}$/.test(expectedSha256) ||
      sha256File(activeArtifact) !== expectedSha256 ||
      String(manifest.sha256 || "").toLowerCase() !== expectedSha256 ||
      !provenance ||
      provenance.artifactSha256 !== expectedSha256 ||
      provenance.build?.runtimeVariant !== expectedBuild.runtimeVariant ||
      provenance.build?.platform !== expectedBuild.platform ||
      provenance.build?.target !== expectedBuild.target ||
      provenance.build?.lifetimeBackend !== expectedBuild.lifetimeBackend ||
      provenance.build?.testProbes !== expectedBuild.testProbes) {
    throw new Error("windows_runtime_variant_staging_artifact_mismatch");
  }
  const engineTypedHostTemplate = resolveWindowsEngineTypedHostTemplateContract({
    project,
    preset,
    runtimeProvenance: provenance,
  });
  const outputDir = path.dirname(path.resolve(output));
  const activeRelativePath = normalize(path.relative(project, activeArtifact));
  return {
    project,
    output: path.resolve(output),
    outputDir,
    outputPck: path.join(outputDir, `${path.basename(output, path.extname(output))}.pck`),
    rootRuntime: path.join(outputDir, path.basename(activeArtifact)),
    loadedRuntime: path.join(outputDir, ...activeRelativePath.split("/")),
    sourceArtifact: activeArtifact,
    activeArtifact,
    activeRelativePath,
    expectedSha256,
    nativeTargetSmoke: manifest.nativeTargetSmoke === true,
    engineTypedHostTemplate,
  };
}

function resolveWindowsEngineTypedHostTemplateContract({ project, preset, runtimeProvenance }) {
  if (preset !== "Windows Embedded JS") {
    throw new Error(`windows_engine_typed_host_template_preset_invalid:${preset || "missing"}`);
  }
  const expectedResourcePath = "res://export_templates/windows_engine_typed_host_release.exe";
  const configuredResourcePath = readPresetReleaseTemplate(project, preset);
  if (configuredResourcePath !== expectedResourcePath) {
    throw new Error(
      `windows_engine_typed_host_template_preset_mismatch:expected=${expectedResourcePath};actual=${configuredResourcePath || "missing"}`,
    );
  }
  const templatePath = resolveProjectResourceFile(
    project,
    configuredResourcePath,
    "windows_engine_typed_host_template",
  );
  const provenancePath = `${templatePath}.provenance.json`;
  if (!isFile(provenancePath)) {
    throw new Error("windows_engine_typed_host_template_provenance_missing");
  }
  const provenance = readJson(provenancePath, "windows_engine_typed_host_template_provenance_invalid");
  const artifactSha256 = sha256File(templatePath);
  const runtimeAbiSha256 = String(runtimeProvenance?.engineTypedHostAbiSha256 || "").toLowerCase();
  const templateAbiSha256 = String(provenance.engineTypedHostAbiSha256 || "").toLowerCase();
  if (
    provenance.schemaVersion !== 1 ||
    provenance.platform !== "windows" ||
    provenance.target !== "template_release" ||
    provenance.arch !== "x86_64" ||
    provenance.d3d12 !== false ||
    provenance.godotJsModule !== false ||
    provenance.customModule !== "native/godottsx_engine_typed_host" ||
    provenance.projectArtifact !== "export_templates/windows_engine_typed_host_release.exe" ||
    String(provenance.artifactSha256 || "").toLowerCase() !== artifactSha256 ||
    String(provenance.stagedArtifactSha256 || "").toLowerCase() !== artifactSha256 ||
    !/^[a-f0-9]{64}$/u.test(String(provenance.inputFingerprint || "")) ||
    !/^[a-f0-9]{64}$/u.test(runtimeAbiSha256) ||
    !/^[a-f0-9]{64}$/u.test(templateAbiSha256) ||
    runtimeAbiSha256 !== templateAbiSha256
  ) {
    throw new Error("windows_engine_typed_host_template_provenance_mismatch");
  }
  return {
    resourcePath: configuredResourcePath,
    path: templatePath,
    provenancePath,
    sha256: artifactSha256,
    inputFingerprint: provenance.inputFingerprint,
    engineTypedHostAbiSha256: templateAbiSha256,
    godotSourceHead: provenance.godotSourceHead,
    target: "template_release",
  };
}

function readPresetReleaseTemplate(project, presetName) {
  const presetPath = path.join(project, "export_presets.cfg");
  if (!isFile(presetPath)) {
    throw new Error("windows_engine_typed_host_export_presets_missing");
  }
  const source = fs.readFileSync(presetPath, "utf8");
  const sections = source.split(/(?=^\[preset\.\d+(?:\.options)?\]\s*$)/mu);
  let presetIndex = "";
  for (const section of sections) {
    const index = section.match(/^\[preset\.(\d+)\]\s*$/mu)?.[1];
    if (index && section.match(/^name="([^"]+)"\s*$/mu)?.[1] === presetName) {
      presetIndex = index;
      break;
    }
  }
  if (!presetIndex) {
    throw new Error(`windows_engine_typed_host_export_preset_missing:${presetName}`);
  }
  const options = sections.find((section) =>
    new RegExp(`^\\[preset\\.${presetIndex}\\.options\\]\\s*$`, "mu").test(section),
  );
  return (options || "").match(/^custom_template\/release="([^"]*)"\s*$/mu)?.[1] || "";
}

function resolveProjectResourceFile(project, resourcePath, label) {
  const value = String(resourcePath || "").trim();
  if (!value.startsWith("res://")) {
    throw new Error(`${label}_resource_path_invalid:${value || "missing"}`);
  }
  return resolveProjectRelativeFile(project, value.slice("res://".length), label);
}

function cleanWindowsExportDirectory(outputDir) {
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });
}

function materializeWindowsRuntimeArtifacts(contract) {
  for (const target of [contract.rootRuntime, contract.loadedRuntime]) {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(contract.sourceArtifact, target);
  }
}

function validateWindowsRuntimeExport(contract) {
  for (const requiredPath of [contract.output, contract.outputPck, contract.rootRuntime, contract.loadedRuntime]) {
    if (!isFile(requiredPath)) {
      throw new Error(`windows_runtime_variant_export_artifact_missing:${normalize(requiredPath)}`);
    }
  }
  for (const runtimePath of [contract.activeArtifact, contract.rootRuntime, contract.loadedRuntime]) {
    if (sha256File(runtimePath) !== contract.expectedSha256) {
      throw new Error(`windows_runtime_variant_export_runtime_mismatch:${normalize(runtimePath)}`);
    }
  }

  const pckEntries = listPckEntries(contract.outputPck);
  const pckEntry = pckEntries.find(entry => entry.path === contract.activeRelativePath);
  if (!pckEntry) {
    throw new Error(`windows_runtime_variant_pck_runtime_missing:${contract.activeRelativePath}`);
  }
  const source = fs.readFileSync(contract.sourceArtifact);
  const expectedMd5 = crypto.createHash("md5").update(source).digest("hex");
  if (pckEntry.size !== source.length || pckEntry.md5 !== expectedMd5) {
    throw new Error(`windows_runtime_variant_pck_runtime_mismatch:${contract.activeRelativePath}`);
  }
  validateWindowsRuntimePackagePurity(pckEntries, contract.nativeTargetSmoke);

  const evidence = {
    schemaVersion: 1,
    generatedBy: "tools/native-runtime-variant/export-windows-runtime-variant.cjs",
    output: normalize(contract.output),
    pck: normalize(contract.outputPck),
    runtimeSha256: contract.expectedSha256,
    runtimePaths: [contract.rootRuntime, contract.loadedRuntime].map(normalize),
    engineTypedHostTemplate: {
      resourcePath: contract.engineTypedHostTemplate.resourcePath,
      path: normalize(contract.engineTypedHostTemplate.path),
      sha256: contract.engineTypedHostTemplate.sha256,
      inputFingerprint: contract.engineTypedHostTemplate.inputFingerprint,
      engineTypedHostAbiSha256: contract.engineTypedHostTemplate.engineTypedHostAbiSha256,
      godotSourceHead: contract.engineTypedHostTemplate.godotSourceHead,
      target: contract.engineTypedHostTemplate.target,
    },
    pckRuntimeEntry: {
      path: pckEntry.path,
      size: pckEntry.size,
      md5: pckEntry.md5,
    },
  };
  fs.writeFileSync(
    path.join(contract.outputDir, "godottsx-windows-runtime-export.json"),
    `${JSON.stringify(evidence, null, 2)}\n`,
    "utf8",
  );
  return { ...evidence, outputDir: contract.outputDir };
}

function validateWindowsRuntimePackagePurity(entries, nativeTargetSmoke) {
  const forbiddenPatterns = [
    /^tests\//,
    /^tools\//,
    /^scenes\/native_script_slot\//,
    /^addons\/godottsx_editor\//,
    /^export_templates\//,
    /^addons\/godottsx_runtime\/bin\/windows\/debug(?:-v8)?\//,
    /(?:^|\/)extension_api\.json$/,
    /\.(?:lib|exp)$/,
    /(?:^|\/)~[^/]*$/,
    /(?:^|\/)scripts\/bridge\/(?!native_target_smoke\.gd(?:c|\.remap)?$)[^/]+\.gd(?:c|\.remap)?$/,
    /(?:^|\/)addons\/godottsx_runtime\/[^/]+\.gd(?:c|\.remap)?$/,
  ];
  if (!nativeTargetSmoke) {
    forbiddenPatterns.push(/(?:^|\/)native_target_smoke\.gd(?:c|\.remap)?$/);
  }
  for (const entry of entries) {
    for (const pattern of forbiddenPatterns) {
      if (pattern.test(entry.path)) {
        throw new Error(`windows_runtime_variant_package_impure:${entry.path}`);
      }
    }
  }
}

function runWindowsRuntimeExportSmoke(contract) {
  const logPath = path.join(contract.outputDir, "godottsx-windows-runtime-smoke.log");
  fs.rmSync(logPath, { force: true });
  const result = childProcess.spawnSync(contract.output, [
    "--headless",
    "--quit-after",
    "60",
    "--log-file",
    logPath,
  ], {
    cwd: contract.outputDir,
    encoding: "utf8",
    timeout: 60000,
    windowsHide: true,
  });
  if (result.error) throw result.error;
  const logText = isFile(logPath) ? fs.readFileSync(logPath, "utf8") : "";
  const output = `${result.stdout || ""}\n${result.stderr || ""}\n${logText}`;
  if (result.status !== 0) {
    throw new Error(`windows_runtime_variant_startup_smoke_failed:${result.status}`);
  }
  if (/GDExtension dynamic library not found|Error loading extension|Cannot get class 'GodotTSXRuntime'|No loader found for resource|Failed loading (?:resource|scene)|v8_runtime_dependency_missing|SCRIPT ERROR|\bERROR:/.test(output)) {
    throw new Error("windows_runtime_variant_startup_smoke_runtime_error");
  }
  if (contract.nativeTargetSmoke) {
    for (const requiredLine of [
      "[godottsx-startup-summary] runtimeBackend=v8 runtimeKind=embedded-js dispatcherBackend=native-typed-binding v8=enabled",
      "[godottsx-ts-dispatch-smoke] ok=true event=basketball-shoot handler=BasketballController.onPointerPressed",
      "[godottsx-typed-binding-smoke] ok=true dispatcherContract=native-typed-binding objectStore=ok target=BasketballController result=ok",
    ]) {
      if (!output.includes(requiredLine)) {
        throw new Error(`windows_runtime_variant_startup_smoke_evidence_missing:${requiredLine}`);
      }
    }
  }
  return {
    ok: true,
    nativeTargetSmoke: contract.nativeTargetSmoke,
    logPath: normalize(logPath),
  };
}

function listPckEntries(pckPath) {
  const buffer = fs.readFileSync(pckPath);
  if (buffer.subarray(0, 4).toString("latin1") !== "GDPC") {
    throw new Error("windows_runtime_variant_pck_header_invalid");
  }
  const directoryOffset = Number(buffer.readBigUInt64LE(32));
  if (directoryOffset <= 0 || directoryOffset >= buffer.length) {
    throw new Error("windows_runtime_variant_pck_directory_invalid");
  }
  let cursor = directoryOffset;
  const entryCount = buffer.readUInt32LE(cursor);
  cursor += 4;
  const entries = [];
  for (let index = 0; index < entryCount; index += 1) {
    const pathLength = buffer.readUInt32LE(cursor);
    cursor += 4;
    const rawPath = buffer.subarray(cursor, cursor + pathLength);
    cursor += pathLength;
    const nulIndex = rawPath.indexOf(0);
    const pathBytes = nulIndex >= 0 ? rawPath.subarray(0, nulIndex) : rawPath;
    const entryPath = pathBytes.toString("utf8");
    cursor += 8;
    const size = Number(buffer.readBigUInt64LE(cursor));
    cursor += 8;
    const md5 = buffer.subarray(cursor, cursor + 16).toString("hex");
    cursor += 16;
    const flags = buffer.readUInt32LE(cursor);
    cursor += 4;
    entries.push({ path: entryPath, size, md5, flags });
  }
  if (cursor !== buffer.length) {
    throw new Error("windows_runtime_variant_pck_directory_trailing_data");
  }
  return entries;
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--project": options.project = next; index += 1; break;
      case "--output": options.output = next; index += 1; break;
      case "--preset": options.preset = next; index += 1; break;
      case "--godot-bin": options.godotBin = next; index += 1; break;
      case "--timeout-ms": options.timeoutMs = next; index += 1; break;
      default: throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function resolveGodotExecutable(explicitPath) {
  const candidates = [
    explicitPath,
    process.env.GODOT_BIN,
    process.env.GODOT4_BIN,
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64_console.exe",
    "D:\\soft\\Godot_v4.6.2\\Godot_v4.6.2-stable_win64.exe",
    "godot",
    "godot4",
  ].filter(Boolean);
  const candidate = candidates.find(value => isCommandName(value) || isFile(value));
  if (!candidate) throw new Error("windows_runtime_variant_godot_missing");
  return candidate;
}

function resolveProjectRelativeFile(project, relativePath, label) {
  const value = String(relativePath || "").trim();
  const resolved = path.resolve(project, value);
  const relative = path.relative(project, resolved);
  if (!value || relative.startsWith("..") || path.isAbsolute(relative) || !isFile(resolved)) {
    throw new Error(`${label}_missing:${value}`);
  }
  return resolved;
}

function requireDirectory(value, label) {
  const resolved = path.resolve(String(value || ""));
  if (!value || !fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label}_not_found:${value || ""}`);
  }
  return resolved;
}

function readJson(filePath, code) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${code}:${error.message}`);
  }
}

function isFile(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function isCommandName(command) {
  return !/[\\/]/.test(command) && !/^[a-zA-Z]:/.test(command);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function normalize(value) {
  return String(value).replace(/\\/g, "/");
}

module.exports = {
  cleanWindowsExportDirectory,
  exportWindowsRuntimeVariant,
  listPckEntries,
  materializeWindowsRuntimeArtifacts,
  runWindowsRuntimeExportSmoke,
  resolveWindowsRuntimeExportContract,
  resolveWindowsEngineTypedHostTemplateContract,
  validateWindowsRuntimeExport,
  validateWindowsRuntimePackagePurity,
};
