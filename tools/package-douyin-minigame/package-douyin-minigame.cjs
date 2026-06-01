#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");
const { installGodotScriptSlotResources } = require("../collect-godot-script-slot-resources/collect-godot-script-slot-resources.cjs");
const {
  createMiniGameRuntimeBackendManifest,
  assertNoEmbeddedJsEngineArtifacts,
} = require("../../mini-game-host/shared-sdk/runtime-backend.js");

const root = path.resolve(__dirname, "..", "..");
const demoRoot = path.join(root, "godot-js-bridge-demo");
const webBuildDir = path.join(demoRoot, "build", "web");
const outputDir = path.join(demoRoot, "build", "douyingame");
const douyinHostDir = path.join(root, "douyin-host");
const douyinSdkDir = path.join(douyinHostDir, "godot-sdk");
const sharedSdkDir = path.join(root, "mini-game-host", "shared-sdk");
const resourceSourceDir = path.join(root, "sample-game", "minigame");

main();

function main() {
  assertFile(path.join(webBuildDir, "index.js"));
  assertFile(path.join(webBuildDir, "index.wasm"));
  assertFile(path.join(webBuildDir, "index.pck"));
  assertDirectory(douyinSdkDir);
  assertDirectory(sharedSdkDir);
  assertFile(path.join(douyinHostDir, "douyin-godot-adapter.js"));

  fs.rmSync(outputDir, { recursive: true, force: true });
  copyDir(douyinSdkDir, path.join(outputDir, "godot-sdk"));
  copyDir(sharedSdkDir, path.join(outputDir, "mini-game-host", "shared-sdk"));
  fs.mkdirSync(path.join(outputDir, "adapter"), { recursive: true });
  fs.copyFileSync(
    path.join(douyinHostDir, "douyin-godot-adapter.js"),
    path.join(outputDir, "adapter", "douyin-godot-adapter.js"),
  );
  writeText(
    path.join(outputDir, "game.js"),
    'require("./godot-sdk/index.js");\nrequire("./adapter/douyin-godot-adapter.js");\nrequire("./godot/index.js");\n',
  );
  writeJson(path.join(outputDir, "game.json"), { deviceOrientation: "landscape" });
  writeJson(path.join(outputDir, "project.config.json"), {
    projectname: "jsbradge-bridge-demo",
    setting: { es6: true },
  });
  copyDir(webBuildDir, path.join(outputDir, "godot"), filePath => path.basename(filePath).toLowerCase() !== "index.html");
  const puertsResourceDir = path.join(outputDir, "puerts_minigame_js_resources");
  const minigameResources = buildMiniGameJsResources({
    root,
    sourceDir: resourceSourceDir,
    outputDir: puertsResourceDir,
  });
  const scriptSlotResources = installGodotScriptSlotResources({
    projectPath: demoRoot,
    outputDir: puertsResourceDir,
    commercial: true,
    commercialRequiredScripts: ["scripts/ts/CommercialAuthoringDemo.ts"],
  });
  const packageFiles = collectRelativeFiles(outputDir);
  assertNoEmbeddedJsEngineArtifacts(packageFiles);
  writeJson(path.join(outputDir, "jsbradge.package.json"), createManifest(minigameResources, scriptSlotResources));
  console.log(`Douyin mini-game package generated: ${outputDir}`);
}

function createManifest(minigameResources, scriptSlotResources) {
  const sdkModule = readSdkMetadata();
  const profile = {
    name: "default",
    godotMainScene: "res://scenes/main.tscn",
    resourceSourceDir: normalizePath(resourceSourceDir),
    resourceMode: minigameResources.mode,
    resources: minigameResources.resources.slice().sort(),
    scriptBusinessOwner: resolveScriptBusinessOwner(scriptSlotResources.manifest.packageResources),
    scriptSlotResources: {
      embeddedJsEngineIncluded: scriptSlotResources.manifest.embeddedJsEngineIncluded,
      scripts: scriptSlotResources.manifest.scripts,
      resources: scriptSlotResources.resources,
      packageResources: scriptSlotResources.manifest.packageResources,
    },
  };
  return {
    platform: "douyin",
    generatedAt: new Date().toISOString(),
    entry: "game.js",
    runtimeBackend: createMiniGameRuntimeBackendManifest({
      platform: "douyin",
      bundleName: profile.resourceSourceDir || "sample-game/puerts-basketball",
    }),
    douyin: { apiNamespace: "tt" },
    godotSdk: {
      version: sdkModule.VERSION,
      modules: Array.from(sdkModule.MODULES),
      stageDouyinA: sdkModule.STAGE_DOUYIN_A,
      stageDouyinB: sdkModule.STAGE_DOUYIN_B,
      stageDouyinC: sdkModule.STAGE_DOUYIN_C,
      stageDouyinD: sdkModule.STAGE_DOUYIN_D,
      stageDouyinE: sdkModule.STAGE_DOUYIN_E,
    },
    godot: {
      executable: "godot/index",
      mainPack: "godot/index.pck",
      mainScene: "res://scenes/main.tscn",
    },
    profile,
    commercialBoundary: {
      noGameBusinessLogic: true,
      noCanvasBusinessRedraw: true,
      noFallbackAsCommercialResult: true,
    },
  };
}

function resolveScriptBusinessOwner(packageResources) {
  return Array.isArray(packageResources) && packageResources.some(resource => resource.businessOwner === "typescript")
    ? "typescript"
    : "";
}

function readSdkMetadata() {
  const sdkPath = path.join(douyinSdkDir, "sdk.js");
  const sandbox = {
    module: { exports: {} },
    exports: {},
    require() {
      return {};
    },
  };
  sandbox.globalThis = sandbox;
  vm.runInNewContext(fs.readFileSync(sdkPath, "utf8"), sandbox, { filename: sdkPath });
  const sdk = sandbox.module.exports;
  return {
    VERSION: sdk.VERSION,
    MODULES: Array.from(sdk.MODULES),
    STAGE_DOUYIN_A: sdk.STAGE_DOUYIN_A,
    STAGE_DOUYIN_B: sdk.STAGE_DOUYIN_B,
    STAGE_DOUYIN_C: sdk.STAGE_DOUYIN_C,
    STAGE_DOUYIN_D: sdk.STAGE_DOUYIN_D,
    STAGE_DOUYIN_E: sdk.STAGE_DOUYIN_E,
  };
}

function copyDir(source, target, filter) {
  assertDirectory(source);
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to, filter);
    } else if (entry.isFile()) {
      if (filter && !filter(from)) {
        continue;
      }
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(from, to);
    }
  }
}

function collectRelativeFiles(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectRelativeFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(path.relative(outputDir, fullPath).replace(/\\/g, "/"));
    }
  }
  return files.sort();
}

function writeJson(filePath, value) {
  writeText(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

function writeText(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, value, "utf8");
}

function assertFile(filePath) {
  if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= 0) {
    throw new Error(`Missing file: ${filePath}`);
  }
}

function assertDirectory(dirPath) {
  if (!fs.existsSync(dirPath) || !fs.statSync(dirPath).isDirectory()) {
    throw new Error(`Missing directory: ${dirPath}`);
  }
}

function normalizePath(filePath) {
  return path.relative(root, filePath).replace(/\\/g, "/");
}
