#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { createNativeRuntimeBackendManifest } = require("../../mini-game-host/shared-sdk/runtime-backend.js");
const {
  assertNativeRuntimeArtifactFresh,
  createWindowsV8BuildDescriptor,
  windowsV8RuntimeBuildInputPaths,
} = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

const sourceProjectFingerprintExcludedDirectories = [
  ".godot",
  ".generated-checks",
  "build",
  "addons/godottsx_runtime/bin",
];

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const project = requireDirectory(options.project, "--project");
    const outputDir = requireString(options.outputDir, "--output-dir");
    const platform = requireChoice(options.platform, ["windows", "android", "ios", "macos"], "--platform");
    const engine = requireChoice(options.engine || "quickjs-ng", ["quickjs-ng", "v8", "javascriptcore"], "--engine");
    const configuration = requireChoice(options.configuration || "release", ["debug", "release"], "--configuration");
    const arch = options.arch || defaultArch(platform);
    const nativeTargetSmoke = options.nativeTargetSmoke === true;

    const resolvedOutputDir = path.resolve(outputDir);
    const runtimeBackend = createNativeRuntimeBackendManifest({ platform, engine });
    const contract = createArtifactContract({ project, outputDir: resolvedOutputDir, platform, engine, configuration, arch });
    if (!fs.existsSync(contract.sourceArtifact)) {
      throw new Error(`native_runtime_variant_artifact_missing:${relative(project, contract.sourceArtifact)}`);
    }
    const frameworkRoot = path.resolve(__dirname, "..", "..");
    const strictWindowsV8 = platform === "windows" && engine === "v8" && configuration === "release";
    const freshness = assertNativeRuntimeArtifactFresh({
      root: frameworkRoot,
      artifactPath: contract.sourceArtifact,
      artifactLabel: `${platform}-${engine}-${configuration}-${arch}`,
      requireProvenance: strictWindowsV8,
      ...(strictWindowsV8 ? {
        expectedBuild: createWindowsV8BuildDescriptor(),
        buildInputPaths: windowsV8RuntimeBuildInputPaths(frameworkRoot, { target: "template_release" }),
      } : {}),
    });
    const sourceProjectFingerprint = fingerprintSourceProject(project);

    fs.rmSync(resolvedOutputDir, { recursive: true, force: true });
    copySourceProject(project, resolvedOutputDir);
    copyArtifact(contract.sourceArtifact, contract.activeArtifact);
    fs.copyFileSync(contract.sourceGdextension, contract.stagedGdextension);
    ensureGdextensionRuntimeLibrary({
      gdextensionPath: contract.stagedGdextension,
      platform,
      configuration,
      arch,
      artifactPath: contract.activeArtifact,
      projectRoot: resolvedOutputDir,
    });
    if (platform === "android") {
      updateAndroidExportArchitectures(resolvedOutputDir, arch);
    }
    stageConfiguredProjectBundles({
      frameworkRoot: path.resolve(__dirname, "..", ".."),
      projectRoot: project,
      outputDir: resolvedOutputDir,
    });
    if (nativeTargetSmoke) {
      enableNativeTargetSmoke({ projectRoot: project, outputDir: resolvedOutputDir });
      includeNativeTargetSmokeInExportPresets(resolvedOutputDir);
    }

    const manifest = {
      schemaVersion: 2,
      generatedBy: "tools/native-runtime-variant/stage-native-runtime-variant.cjs",
      platform,
      engine,
      configuration,
      arch,
      selectionPolicy: "no-fallback",
      fallbackAllowed: false,
      fallbackApplied: false,
      commercialSelectable: runtimeBackend.commercialSelectable,
      dependencyStatus: runtimeBackend.dependencyStatus,
      targetEvidenceRequired: runtimeBackend.targetEvidenceRequired,
      targetEvidenceClosed: runtimeBackend.targetEvidenceClosed,
      targetEvidenceGate: runtimeBackend.targetEvidenceGate,
      targetEvidenceStatus: runtimeBackend.targetEvidenceStatus,
      runtimeBackend,
      nativeTargetSmoke,
      sourceProject: {
        path: normalize(path.resolve(project)),
        fingerprint: sourceProjectFingerprint,
      },
      sourceArtifact: normalize(relative(project, contract.sourceArtifact)),
      sourceArtifactSha256: sha256Path(contract.sourceArtifact),
      ...(freshness.provenance ? {
        sourceArtifactProvenance: createSourceArtifactProvenanceSummary(
          contract.sourceArtifact,
          freshness.provenance,
        ),
      } : {}),
      activeArtifact: normalize(relative(outputDir, contract.activeArtifact)),
      gdextension: normalize(relative(outputDir, contract.stagedGdextension)),
      sha256: sha256Path(contract.sourceArtifact),
    };
    fs.writeFileSync(contract.manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
    console.log(`原生运行时变体已装配：${manifest.platform}/${manifest.engine} -> ${manifest.activeArtifact}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function createSourceArtifactProvenanceSummary(sourceArtifact, validatedProvenance) {
  const raw = readJson(
    `${sourceArtifact}.provenance.json`,
    "native_runtime_variant_source_provenance_invalid",
  );
  const engineTypedHostAbiSha256 = findProvenanceInputSha256(
    raw,
    "native/godottsx_runtime/core/godottsx_engine_typed_host_abi.h",
  );
  if (
    raw.build?.platform === "windows" &&
    raw.build?.runtimeVariant === "v8" &&
    !engineTypedHostAbiSha256
  ) {
    throw new Error("native_runtime_variant_engine_typed_host_abi_provenance_missing");
  }
  return {
    schemaVersion: raw.schemaVersion,
    artifactLabel: raw.artifactLabel,
    artifactSha256: validatedProvenance.artifactSha256,
    sourceFingerprint: validatedProvenance.sourceFingerprint,
    buildInputFingerprint: validatedProvenance.buildInputFingerprint,
    inputFingerprint: validatedProvenance.inputFingerprint,
    build: validatedProvenance.build,
    ...(engineTypedHostAbiSha256 ? { engineTypedHostAbiSha256 } : {}),
  };
}

function findProvenanceInputSha256(provenance, expectedPath) {
  for (const collection of [provenance.sources, provenance.buildInputs]) {
    if (!Array.isArray(collection)) continue;
    const entry = collection.find((candidate) => normalize(candidate?.path) === expectedPath);
    if (entry && /^[a-f0-9]{64}$/u.test(String(entry.sha256 || ""))) {
      return String(entry.sha256);
    }
  }
  return "";
}

function copySourceProject(projectRoot, outputDir) {
  fs.cpSync(projectRoot, outputDir, {
    recursive: true,
    filter(sourcePath) {
      const relativePath = normalize(path.relative(projectRoot, sourcePath));
      if (!relativePath) return true;
      return !sourceProjectFingerprintExcludedDirectories.some(excludedPath =>
        relativePath === excludedPath || relativePath.startsWith(`${excludedPath}/`));
    },
  });
}

function fingerprintSourceProject(projectRoot) {
  const files = [];
  collectSourceProjectFingerprintFiles(projectRoot, "", files);
  files.sort(compareNormalizedPaths);
  const hash = crypto.createHash("sha256");
  for (const relativePath of files) {
    const contentHash = sha256Path(path.join(projectRoot, ...relativePath.split("/")));
    hash.update(relativePath, "utf8");
    hash.update("\0", "utf8");
    hash.update(contentHash, "utf8");
    hash.update("\n", "utf8");
  }
  return {
    algorithm: "sha256",
    value: hash.digest("hex"),
    fileCount: files.length,
    excludedDirectories: [...sourceProjectFingerprintExcludedDirectories],
  };
}

function collectSourceProjectFingerprintFiles(projectRoot, relativeDir, files) {
  const directory = relativeDir ? path.join(projectRoot, ...relativeDir.split("/")) : projectRoot;
  const entries = fs.readdirSync(directory, { withFileTypes: true });
  for (const entry of entries) {
    const relativePath = relativeDir ? `${relativeDir}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      if (!sourceProjectFingerprintExcludedDirectories.includes(relativePath)) {
        collectSourceProjectFingerprintFiles(projectRoot, relativePath, files);
      }
    } else if (entry.isFile()) {
      files.push(relativePath);
    }
  }
}

function compareNormalizedPaths(left, right) {
  return left < right ? -1 : left > right ? 1 : 0;
}

function includeNativeTargetSmokeInExportPresets(projectRoot) {
  const presetsPath = path.join(projectRoot, "export_presets.cfg");
  if (!fs.existsSync(presetsPath)) return;

  const source = fs.readFileSync(presetsPath, "utf8");
  const updated = source.replace(/^exclude_filter="([^"]*)"$/gm, (_line, value) => {
    const entries = value
      .split(",")
      .map(entry => entry.trim())
      .filter(Boolean)
      .filter(entry => entry !== "scripts/bridge/native_target_smoke.*");
    return `exclude_filter="${entries.join(",")}"`;
  });
  fs.writeFileSync(presetsPath, updated, "utf8");
}

function parseArgs(args) {
  const options = {};
  const positional = [];
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    const next = args[index + 1];
    switch (arg) {
      case "--project":
        options.project = next;
        index += 1;
        break;
      case "--output-dir":
        options.outputDir = next;
        index += 1;
        break;
      case "--platform":
        options.platform = next;
        index += 1;
        break;
      case "--engine":
        options.engine = next;
        index += 1;
        break;
      case "--configuration":
        options.configuration = next;
        index += 1;
        break;
      case "--arch":
        options.arch = next;
        index += 1;
        break;
      case "--native-target-smoke":
        options.nativeTargetSmoke = true;
        break;
      default:
        if (arg.startsWith("--")) {
          throw new Error(`unknown_argument:${arg}`);
        }
        positional.push(arg);
    }
  }
  if (positional.length > 0) {
    [
      options.project,
      options.outputDir,
      options.platform,
      options.engine,
      options.configuration,
      options.arch,
    ].forEach((value, index) => {
      if (value === undefined && positional[index] !== undefined) {
        const keys = ["project", "outputDir", "platform", "engine", "configuration", "arch"];
        options[keys[index]] = positional[index];
      }
    });
    if (positional.length > 6) {
      throw new Error(`too_many_positional_arguments:${positional.length}`);
    }
  }
  return options;
}

function createArtifactContract({ project, outputDir, platform, engine, configuration, arch }) {
  const addonRoot = path.join(project, "addons", "godottsx_runtime");
  const sourceGdextension = path.join(addonRoot, "godottsx_runtime.gdextension");
  if (!fs.existsSync(sourceGdextension) || !fs.statSync(sourceGdextension).isFile()) {
    throw new Error("native_runtime_gdextension_missing:addons/godottsx_runtime/godottsx_runtime.gdextension");
  }

  const variantConfiguration = engine === "quickjs-ng" ? configuration : `${configuration}-${engine}`;
  const activeRelative = runtimeArtifactRelativePath({ platform, configuration, arch });
  const sourceRelative = runtimeArtifactRelativePath({ platform, configuration: variantConfiguration, arch });

  return {
    sourceGdextension,
    stagedGdextension: path.join(outputDir, "addons", "godottsx_runtime", "godottsx_runtime.gdextension"),
    manifestPath: path.join(outputDir, "addons", "godottsx_runtime", "native-runtime-selection.json"),
    sourceArtifact: path.join(project, sourceRelative),
    activeArtifact: path.join(outputDir, activeRelative),
  };
}

function runtimeArtifactRelativePath({ platform, configuration, arch }) {
  if (platform === "windows") {
    return path.join("addons", "godottsx_runtime", "bin", "windows", configuration, "godottsx_runtime.dll");
  }
  if (platform === "android") {
    return path.join("addons", "godottsx_runtime", "bin", "android", configuration, arch, "libgodottsx_runtime.so");
  }
  if (platform === "ios") {
    return path.join("addons", "godottsx_runtime", "bin", "ios", configuration, "libgodottsx_runtime.ios.template_release.xcframework");
  }
  if (platform === "macos") {
    return path.join("addons", "godottsx_runtime", "bin", "macos", configuration, "libgodottsx_runtime.dylib");
  }
  throw new Error(`unsupported_native_runtime_variant_platform:${platform}`);
}

function stageConfiguredProjectBundles({ frameworkRoot, projectRoot, outputDir }) {
  const configPath = path.join(projectRoot, "godottsx.minigame.json");
  if (!isFile(configPath)) {
    return [];
  }
  const config = readJson(configPath, "native_runtime_project_config_invalid");
  const sourceDir = resolveConfiguredDirectory(projectRoot, config.resourceSourceDir, "native_runtime_resource_source");
  const sourceManifestPath = path.join(sourceDir, "godottsx.bundle.json");
  if (!isFile(sourceManifestPath)) {
    throw new Error(`native_runtime_bundle_manifest_missing:${normalize(relative(frameworkRoot, sourceManifestPath))}`);
  }
  const sourceManifest = readJson(sourceManifestPath, "native_runtime_bundle_manifest_invalid");
  const scenePaths = normalizeConfiguredScenes(config);
  const manifestPaths = collectConfiguredBundleManifestPaths(projectRoot, scenePaths);
  for (const manifestResourcePath of manifestPaths) {
    const bundleDir = resolveResourcePath(outputDir, path.posix.dirname(manifestResourcePath), "native_runtime_bundle_output");
    fs.rmSync(bundleDir, { recursive: true, force: true });
    const buildResult = buildMiniGameJsResources({
      root: frameworkRoot,
      sourceDir,
      outputDir: bundleDir,
      commercial: true,
    });
    const manifest = {
      ...sourceManifest,
      runtimeContract: sourceManifest.runtimeContract || "godottsx-jsenv-v1",
      modules: Array.from(new Set([
        ...(Array.isArray(sourceManifest.modules) ? sourceManifest.modules : []),
        ...buildResult.resources,
      ])).sort(),
      supportedBackends: Array.from(new Set([
        ...(Array.isArray(sourceManifest.supportedBackends) ? sourceManifest.supportedBackends : []),
        "quickjs-ng",
        "v8",
        "javascriptcore",
      ])),
      businessLogicOwner: "typescript",
    };
    fs.writeFileSync(path.join(bundleDir, "godottsx.bundle.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
  }
  return manifestPaths;
}

function collectConfiguredBundleManifestPaths(projectRoot, sceneResourcePaths) {
  const manifestPaths = new Set();
  for (const sceneResourcePath of sceneResourcePaths) {
    const scenePath = resolveResourcePath(projectRoot, sceneResourcePath, "native_runtime_script_slot_scene");
    if (!isFile(scenePath)) {
      throw new Error(`native_runtime_script_slot_scene_missing:${sceneResourcePath}`);
    }
    const scene = fs.readFileSync(scenePath, "utf8");
    const scriptPattern = /path="(res:\/\/[^"\r\n]+\.ts)"/g;
    for (const match of scene.matchAll(scriptPattern)) {
      const scriptResourcePath = match[1];
      const scriptPath = resolveResourcePath(projectRoot, scriptResourcePath, "native_runtime_typescript_script");
      if (!isFile(scriptPath)) {
        throw new Error(`native_runtime_typescript_script_missing:${scriptResourcePath}`);
      }
      const script = fs.readFileSync(scriptPath, "utf8");
      const manifestMatch = script.match(/\bmanifest\s*:\s*["'](res:\/\/[^"']+)["']/);
      const manifestResourcePath = manifestMatch ? manifestMatch[1] : "res://bundle/godottsx.bundle.json";
      if (!/@gdclass\b/.test(script) && !/^\s*export\s+(?:default\s+)?class\s+[A-Za-z_][A-Za-z0-9_]*/m.test(script)) {
        throw new Error(`native_runtime_typescript_class_missing:${scriptResourcePath}`);
      }
      if (path.posix.basename(manifestResourcePath) !== "godottsx.bundle.json") {
        throw new Error(`native_runtime_bundle_manifest_target_invalid:${manifestResourcePath}`);
      }
      manifestPaths.add(manifestResourcePath);
    }
  }
  return Array.from(manifestPaths).sort();
}

function normalizeConfiguredScenes(config) {
  const scenes = Array.from(new Set([
    String(config.mainScene || "").trim(),
    ...(Array.isArray(config.scriptSlotScenes) ? config.scriptSlotScenes : []).map(value => String(value || "").trim()),
  ].filter(Boolean)));
  for (const scene of scenes) {
    if (!/^res:\/\/[A-Za-z0-9_./-]+\.(?:tscn|scn)$/.test(scene)) {
      throw new Error(`native_runtime_script_slot_scene_invalid:${scene}`);
    }
  }
  return scenes;
}

function resolveConfiguredDirectory(projectRoot, configuredPath, label) {
  const value = String(configuredPath || "").trim();
  if (!value) {
    throw new Error(`${label}_missing`);
  }
  const resolved = path.resolve(projectRoot, value);
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label}_missing:${normalize(relative(projectRoot, resolved))}`);
  }
  return resolved;
}

function resolveResourcePath(projectRoot, resourcePath, label) {
  const value = String(resourcePath || "").trim();
  if (!value.startsWith("res://")) {
    throw new Error(`${label}_invalid:${value}`);
  }
  const resolved = path.resolve(projectRoot, value.slice("res://".length));
  const relativePath = path.relative(projectRoot, resolved);
  if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`${label}_outside_project:${value}`);
  }
  return resolved;
}

function readJson(filePath, errorCode) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`${errorCode}:${normalize(filePath)}:${error.message}`);
  }
}

function isFile(filePath) {
  return fs.existsSync(filePath) && fs.statSync(filePath).isFile();
}

function enableNativeTargetSmoke({ projectRoot, outputDir }) {
  const projectFile = path.join(outputDir, "project.godot");
  let source = fs.readFileSync(projectFile, "utf8");
  if (!/\[godottsx\]/.test(source)) {
    source += "\n[godottsx]\n\nnative_target_smoke=true\n";
  } else if (!/^native_target_smoke=/m.test(source)) {
    source = source.replace(/\[godottsx\]\r?\n/, "[godottsx]\n\nnative_target_smoke=true\n");
  } else {
    source = source.replace(/^native_target_smoke=.*$/m, "native_target_smoke=true");
  }
  fs.writeFileSync(projectFile, source, "utf8");
  injectNativeTargetSmokeNode({ projectRoot, outputDir });
}

function injectNativeTargetSmokeNode({ projectRoot, outputDir }) {
  const configPath = path.join(projectRoot, "godottsx.minigame.json");
  if (!isFile(configPath)) {
    throw new Error("native_target_smoke_project_config_missing:godottsx.minigame.json");
  }
  const config = readJson(configPath, "native_target_smoke_project_config_invalid");
  const smoke = config.nativeTargetSmoke;
  if (!smoke || typeof smoke !== "object" || Array.isArray(smoke)) {
    throw new Error("native_target_smoke_config_missing:nativeTargetSmoke");
  }
  const sceneResourcePath = requireConfigString(smoke.scene, "native_target_smoke_scene");
  const scriptResourcePath = requireConfigString(smoke.script, "native_target_smoke_script");
  const nodeName = requireConfigString(smoke.nodeName, "native_target_smoke_node_name");
  const parent = requireConfigString(smoke.parent, "native_target_smoke_parent");
  const runtimePath = requireConfigString(smoke.runtimePath, "native_target_smoke_runtime_path");
  const managerPath = requireConfigString(smoke.managerPath, "native_target_smoke_manager_path");
  const scenePath = resolveResourcePath(outputDir, sceneResourcePath, "native_target_smoke_scene");
  const smokeScriptPath = resolveResourcePath(outputDir, scriptResourcePath, "native_target_smoke_script");
  if (!isFile(scenePath)) {
    throw new Error(`native_target_smoke_scene_missing:${sceneResourcePath}`);
  }
  if (!isFile(smokeScriptPath)) {
    throw new Error(`native_target_smoke_script_missing:${scriptResourcePath}`);
  }
  let scene = fs.readFileSync(scenePath, "utf8");
  if (scene.includes(`name=${JSON.stringify(nodeName)}`)) {
    return;
  }
  const parentName = parent.split("/").filter(Boolean).pop();
  if (!parentName || !scene.includes(`name=${JSON.stringify(parentName)}`)) {
    throw new Error(`native_target_smoke_parent_missing:${parent}`);
  }
  const resourceLine = `[ext_resource type="Script" path=${JSON.stringify(scriptResourcePath)} id="godottsx_native_target_smoke"]`;
  scene = incrementGodotSceneLoadSteps(scene);
  scene = insertGodotSceneExtResource(scene, resourceLine);
  scene = `${scene.replace(/\s*$/, "")}

[node name=${JSON.stringify(nodeName)} type="Node" parent=${JSON.stringify(parent)}]
script = ExtResource("godottsx_native_target_smoke")
runtime_path = NodePath(${JSON.stringify(runtimePath)})
manager_path = NodePath(${JSON.stringify(managerPath)})
`;
  fs.writeFileSync(scenePath, scene, "utf8");
}

function requireConfigString(value, label) {
  const text = String(value || "").trim();
  if (!text) {
    throw new Error(`${label}_missing`);
  }
  return text;
}

function incrementGodotSceneLoadSteps(scene) {
  return scene.replace(/\[gd_scene([^\]]*?)load_steps=(\d+)([^\]]*?)\]/, (_match, before, count, after) => {
    return `[gd_scene${before}load_steps=${Number(count) + 1}${after}]`;
  });
}

function insertGodotSceneExtResource(scene, resourceLine) {
  const lines = scene.split(/\r?\n/);
  let insertAt = lines.findIndex(line => line.startsWith("[sub_resource ") || line.startsWith("[node "));
  if (insertAt < 0) {
    insertAt = lines.length;
  }
  while (insertAt > 0 && lines[insertAt - 1] === "") {
    insertAt -= 1;
  }
  lines.splice(insertAt, 0, resourceLine, "");
  return lines.join("\n");
}

function updateAndroidExportArchitectures(outputDir, arch) {
  const exportPresetsPath = path.join(outputDir, "export_presets.cfg");
  if (!fs.existsSync(exportPresetsPath) || !fs.statSync(exportPresetsPath).isFile()) {
    return;
  }
  const enabled = {
    "armeabi-v7a": false,
    "arm64-v8a": arch === "arm64" || arch === "arm64-v8a",
    x86: false,
    x86_64: arch === "x86_64" || arch === "x64",
  };
  let source = fs.readFileSync(exportPresetsPath, "utf8");
  for (const [name, value] of Object.entries(enabled)) {
    const line = `architectures/${name}=${value ? "true" : "false"}`;
    const pattern = new RegExp(`^architectures/${escapeRegExp(name)}=.*$`, "m");
    source = pattern.test(source)
      ? source.replace(pattern, line)
      : `${source.replace(/\s*$/, "")}\n${line}\n`;
  }
  fs.writeFileSync(exportPresetsPath, source, "utf8");
}

function ensureGdextensionRuntimeLibrary({ gdextensionPath, platform, configuration, arch, artifactPath, projectRoot }) {
  if (!fs.existsSync(gdextensionPath) || !fs.statSync(gdextensionPath).isFile()) {
    return;
  }
  const relativeArtifact = normalize(path.relative(projectRoot, artifactPath));
  let source = fs.readFileSync(gdextensionPath, "utf8");
  const libraryKeys = gdextensionLibraryKeys({ platform, configuration, arch });
  for (const libraryKey of libraryKeys) {
    const libraryLine = `${libraryKey} = "res://${relativeArtifact}"`;
    const keyPattern = new RegExp(`^${escapeRegExp(libraryKey)}\\s*=.*$`, "m");
    if (keyPattern.test(source)) {
      source = source.replace(keyPattern, libraryLine);
    } else if (/^\[libraries\]\s*$/m.test(source)) {
      source = source.replace(/^(\[libraries\]\s*)$/m, `$1\n${libraryLine}`);
    } else {
      source = `${source.replace(/\s*$/, "")}\n\n[libraries]\n${libraryLine}\n`;
    }
  }
  fs.writeFileSync(gdextensionPath, source, "utf8");
}

function gdextensionLibraryKeys({ platform, configuration, arch }) {
  const targetKey = gdextensionLibraryKey({ platform, configuration, arch });
  if (platform === "windows" && configuration === "release") {
    return ["windows.debug.x86_64", targetKey];
  }
  return [targetKey];
}

function gdextensionLibraryKey({ platform, configuration, arch }) {
  if (platform === "android") {
    return `android.${configuration}.${androidGdextensionArch(arch)}`;
  }
  if (platform === "windows") {
    return `windows.${configuration}.x86_64`;
  }
  if (platform === "ios" || platform === "macos") {
    return `${platform}.${configuration}`;
  }
  return `${platform}.${configuration}.${arch}`;
}

function androidGdextensionArch(arch) {
  if (arch === "arm64-v8a" || arch === "arm64" || arch === "aarch64") {
    return "arm64";
  }
  if (arch === "x86_64" || arch === "x64") {
    return "x86_64";
  }
  return arch;
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function defaultArch(platform) {
  if (platform === "android" || platform === "ios") return "arm64";
  if (platform === "macos") return "universal";
  return "x64";
}

function requireString(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new Error(`${label}_required`);
  }
  return value;
}

function requireDirectory(value, label) {
  const resolved = path.resolve(requireString(value, label));
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isDirectory()) {
    throw new Error(`${label}_not_found:${value}`);
  }
  return resolved;
}

function requireChoice(value, choices, label) {
  const text = requireString(value, label);
  if (!choices.includes(text)) {
    throw new Error(`${label}_invalid:${text}`);
  }
  return text;
}

function copyArtifact(sourcePath, targetPath) {
  fs.rmSync(targetPath, { recursive: true, force: true });
  fs.mkdirSync(path.dirname(targetPath), { recursive: true });
  if (fs.statSync(sourcePath).isDirectory()) {
    fs.cpSync(sourcePath, targetPath, { recursive: true });
    return;
  }
  fs.copyFileSync(sourcePath, targetPath);
}

function sha256Path(filePath) {
  const stat = fs.statSync(filePath);
  if (stat.isFile()) {
    return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
  }
  const hash = crypto.createHash("sha256");
  for (const child of listFiles(filePath)) {
    hash.update(path.relative(filePath, child).replace(/\\/g, "/"));
    hash.update("\0");
    hash.update(fs.readFileSync(child));
    hash.update("\0");
  }
  return hash.digest("hex");
}

function listFiles(startDir) {
  const result = [];
  const stack = [startDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (stat.isFile()) {
      result.push(current);
      continue;
    }
    for (const entry of fs.readdirSync(current)) {
      stack.push(path.join(current, entry));
    }
  }
  return result.sort();
}

function relative(from, to) {
  return path.relative(from, to);
}

function normalize(value) {
  return value.replace(/\\/g, "/");
}
