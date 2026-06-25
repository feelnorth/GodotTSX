#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { createNativeRuntimeBackendManifest } = require("../../mini-game-host/shared-sdk/runtime-backend.js");
const { assertNativeRuntimeArtifactFresh } = require("../native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");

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
    assertNativeRuntimeArtifactFresh({
      root: path.resolve(__dirname, "..", ".."),
      artifactPath: contract.sourceArtifact,
      artifactLabel: `${platform}-${engine}-${configuration}-${arch}`,
    });

    fs.rmSync(resolvedOutputDir, { recursive: true, force: true });
    fs.cpSync(project, resolvedOutputDir, { recursive: true });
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
    if (projectNeedsPuertsBasketballBundle(resolvedOutputDir)) {
      stagePuertsBasketballBundle({ root: path.resolve(__dirname, "..", ".."), outputDir: resolvedOutputDir });
    }
    if (nativeTargetSmoke) {
      enableNativeTargetSmoke(resolvedOutputDir);
    }

    const manifest = {
      schemaVersion: 1,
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
      sourceArtifact: normalize(relative(project, contract.sourceArtifact)),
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
  const addonRoot = path.join(project, "addons", "jsbradge_runtime");
  const sourceGdextension = path.join(addonRoot, "jsbradge_runtime.gdextension");
  if (!fs.existsSync(sourceGdextension) || !fs.statSync(sourceGdextension).isFile()) {
    throw new Error("native_runtime_gdextension_missing:addons/jsbradge_runtime/jsbradge_runtime.gdextension");
  }

  const variantConfiguration = engine === "quickjs-ng" ? configuration : `${configuration}-${engine}`;
  const activeRelative = runtimeArtifactRelativePath({ platform, configuration, arch });
  const sourceRelative = runtimeArtifactRelativePath({ platform, configuration: variantConfiguration, arch });

  return {
    sourceGdextension,
    stagedGdextension: path.join(outputDir, "addons", "jsbradge_runtime", "jsbradge_runtime.gdextension"),
    manifestPath: path.join(outputDir, "addons", "jsbradge_runtime", "native-runtime-selection.json"),
    sourceArtifact: path.join(project, sourceRelative),
    activeArtifact: path.join(outputDir, activeRelative),
  };
}

function runtimeArtifactRelativePath({ platform, configuration, arch }) {
  if (platform === "windows") {
    return path.join("addons", "jsbradge_runtime", "bin", "windows", configuration, "jsbradge_runtime.dll");
  }
  if (platform === "android") {
    return path.join("addons", "jsbradge_runtime", "bin", "android", configuration, arch, "libjsbradge_runtime.so");
  }
  if (platform === "ios") {
    return path.join("addons", "jsbradge_runtime", "bin", "ios", configuration, "libjsbradge_runtime.ios.template_release.xcframework");
  }
  if (platform === "macos") {
    return path.join("addons", "jsbradge_runtime", "bin", "macos", configuration, "libjsbradge_runtime.dylib");
  }
  throw new Error(`unsupported_native_runtime_variant_platform:${platform}`);
}

function stagePuertsBasketballBundle({ root, outputDir }) {
  const bundleDir = path.join(outputDir, "native-js", "puerts-basketball");
  const sourceManifestPath = path.join(root, "sample-game", "puerts-basketball", "jsbradge.bundle.json");
  const sourceManifest = JSON.parse(fs.readFileSync(sourceManifestPath, "utf8"));
  const reusableResourceDir = findReusablePuertsBasketballResources(root);
  if (reusableResourceDir) {
    fs.rmSync(bundleDir, { recursive: true, force: true });
    fs.cpSync(reusableResourceDir, bundleDir, { recursive: true });
  } else {
    buildMiniGameJsResources({
      root,
      sourceDir: "sample-game/puerts-basketball",
      outputDir: bundleDir,
      commercial: true,
    });
  }
  const manifest = {
    ...sourceManifest,
    runtimeContract: sourceManifest.runtimeContract || "jsbradge-jsenv-v1",
    supportedBackends: Array.from(new Set([...(sourceManifest.supportedBackends || []), "quickjs-ng", "v8", "javascriptcore"])),
    businessLogicOwner: "typescript",
  };
  fs.writeFileSync(path.join(bundleDir, "jsbradge.bundle.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
}

function findReusablePuertsBasketballResources(root) {
  const candidates = [
    path.join(root, "godot-js-bridge-demo", "build", "wechatgame", "puerts_minigame_js_resources"),
    path.join(root, "godot-js-bridge-demo", "build", "douyingame", "puerts_minigame_js_resources"),
    path.join(root, ".generated-checks", "basketball-local-ts-first"),
  ];
  return candidates.find(candidate => {
    if (!fs.existsSync(candidate) || !fs.statSync(candidate).isDirectory()) {
      return false;
    }
    return [
      "entry.js",
      "JSGameManager.js",
      "JSBallBehaviour.js",
      path.join("Base", "godot.js"),
    ].every(relativePath => fs.existsSync(path.join(candidate, relativePath))) && isTypedPuertsBasketballResourceDir(candidate);
  }) || "";
}

function isTypedPuertsBasketballResourceDir(candidate) {
  const baseGodotPath = path.join(candidate, "Base", "godot.js");
  if (!fs.existsSync(baseGodotPath) || !fs.statSync(baseGodotPath).isFile()) {
    return false;
  }
  const baseGodot = fs.readFileSync(baseGodotPath, "utf8");
  return baseGodot.includes("typed.object.call")
    && baseGodot.includes("typed.object.set")
    && baseGodot.includes("typed.input.call")
    && !baseGodot.includes("papi.object.");
}

function projectNeedsPuertsBasketballBundle(outputDir) {
  const scenePath = path.join(outputDir, "scenes", "basketball", "basketball_demo.tscn");
  if (!fs.existsSync(scenePath) || !fs.statSync(scenePath).isFile()) {
    return false;
  }
  const scene = fs.readFileSync(scenePath, "utf8");
  return /JsScriptComponent/.test(scene) || /native-js\/puerts-basketball\/jsbradge\.bundle\.json/.test(scene);
}

function enableNativeTargetSmoke(outputDir) {
  const projectFile = path.join(outputDir, "project.godot");
  let source = fs.readFileSync(projectFile, "utf8");
  if (!/\[jsbradge\]/.test(source)) {
    source += "\n[jsbradge]\n\nnative_target_smoke=true\n";
  } else if (!/^native_target_smoke=/m.test(source)) {
    source = source.replace(/\[jsbradge\]\r?\n/, "[jsbradge]\n\nnative_target_smoke=true\n");
  } else {
    source = source.replace(/^native_target_smoke=.*$/m, "native_target_smoke=true");
  }
  fs.writeFileSync(projectFile, source, "utf8");
  injectNativeTargetSmokeNode(outputDir);
}

function injectNativeTargetSmokeNode(outputDir) {
  const scenePath = path.join(outputDir, "scenes", "basketball", "basketball_demo.tscn");
  const smokeScriptPath = path.join(outputDir, "scripts", "bridge", "native_target_smoke.gd");
  if (!fs.existsSync(scenePath) || !fs.statSync(scenePath).isFile()) {
    throw new Error("native_target_smoke_scene_missing:scenes/basketball/basketball_demo.tscn");
  }
  if (!fs.existsSync(smokeScriptPath) || !fs.statSync(smokeScriptPath).isFile()) {
    throw new Error("native_target_smoke_script_missing:scripts/bridge/native_target_smoke.gd");
  }
  let scene = fs.readFileSync(scenePath, "utf8");
  if (scene.includes('name="NativeTargetSmoke"')) {
    return;
  }
  if (!scene.includes('name="BasketballRuntimeService"')) {
    throw new Error("native_target_smoke_manager_missing:BasketballRuntimeService");
  }
  const resourceLine = '[ext_resource type="Script" path="res://scripts/bridge/native_target_smoke.gd" id="jsbradge_native_target_smoke"]';
  scene = incrementGodotSceneLoadSteps(scene);
  scene = insertGodotSceneExtResource(scene, resourceLine);
  scene = `${scene.replace(/\s*$/, "")}

[node name="NativeTargetSmoke" type="Node" parent="BasketballRuntimeService"]
script = ExtResource("jsbradge_native_target_smoke")
runtime_path = NodePath("../../JsBradgeRuntime")
manager_path = NodePath("..")
`;
  fs.writeFileSync(scenePath, scene, "utf8");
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
  const libraryKey = gdextensionLibraryKey({ platform, configuration, arch });
  const relativeArtifact = normalize(path.relative(projectRoot, artifactPath));
  const libraryLine = `${libraryKey} = "res://${relativeArtifact}"`;
  let source = fs.readFileSync(gdextensionPath, "utf8");
  const keyPattern = new RegExp(`^${escapeRegExp(libraryKey)}\\s*=.*$`, "m");
  if (keyPattern.test(source)) {
    source = source.replace(keyPattern, libraryLine);
  } else if (/^\[libraries\]\s*$/m.test(source)) {
    source = source.replace(/^(\[libraries\]\s*)$/m, `$1\n${libraryLine}`);
  } else {
    source = `${source.replace(/\s*$/, "")}\n\n[libraries]\n${libraryLine}\n`;
  }
  fs.writeFileSync(gdextensionPath, source, "utf8");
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
