#!/usr/bin/env node
"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { buildMiniGameJsResources } = require("../build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..", "..");
const defaultSourceDir = "sample-game/runtime-probe";
const defaultOutputDir = "godot-js-bridge-demo/native-js/runtime-probe";

main();

function main() {
  try {
    const options = parseArgs(process.argv.slice(2));
    const sourceDir = path.resolve(root, options.sourceDir || defaultSourceDir);
    const outputDir = path.resolve(root, options.outputDir || defaultOutputDir);
    const expected = createExpectedNativeBundle({ sourceDir, outputDir, bindingProfile: options.bindingProfile });

    if (options.check) {
      assertOutputFresh(outputDir, expected);
      console.log(`Godot native JS resources are up to date: ${relative(outputDir)}`);
      return;
    }

    writeOutput(outputDir, expected);
    console.log(`Godot native JS resources generated: ${relative(outputDir)}`);
  } catch (error) {
    console.error(error && error.message ? error.message : String(error));
    process.exit(1);
  }
}

function parseArgs(args) {
  const options = {};
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index];
    switch (arg) {
      case "--src":
        options.sourceDir = requireNext(args[++index], arg);
        break;
      case "--out":
        options.outputDir = requireNext(args[++index], arg);
        break;
      case "--binding-profile":
        options.bindingProfile = requireNext(args[++index], arg);
        if (!["compact", "speed"].includes(options.bindingProfile)) throw new Error("binding profile must be compact or speed");
        break;
      case "--check":
        options.check = true;
        break;
      case "--help":
        console.log("Usage: node tools/godot-native-js-resources/build-godot-native-js-resources.cjs [--src DIR] [--out DIR] [--binding-profile compact|speed] [--check]");
        process.exit(0);
        break;
      default:
        throw new Error(`unknown_argument:${arg}`);
    }
  }
  return options;
}

function requireNext(value, label) {
  if (!value || value.startsWith("--")) {
    throw new Error(`${label}_requires_value`);
  }
  return value;
}

function createExpectedNativeBundle({ sourceDir, outputDir, bindingProfile }) {
  if (!fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error(`native_js_source_dir_missing:${relative(sourceDir)}`);
  }
  const sourceManifestPath = path.join(sourceDir, "godottsx.bundle.json");
  if (!fs.existsSync(sourceManifestPath) || !fs.statSync(sourceManifestPath).isFile()) {
    throw new Error(`native_js_source_manifest_missing:${relative(sourceManifestPath)}`);
  }

  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-native-js-"));
  try {
    const buildResult = buildMiniGameJsResources({
      root,
      sourceDir,
      outputDir: tempDir,
      commercial: true,
      bindingProfile,
    });
    const files = collectFiles(tempDir)
      .filter(filePath => [".js", ".mjs", ".cjs"].includes(path.extname(filePath).toLowerCase()))
      .map(filePath => {
        const relativePath = normalize(path.relative(tempDir, filePath));
        return {
          relativePath,
          content: fs.readFileSync(filePath),
        };
      })
      .sort((left, right) => left.relativePath.localeCompare(right.relativePath));
    const sourceManifest = JSON.parse(fs.readFileSync(sourceManifestPath, "utf8"));
    const generatedModules = Array.from(new Set([...(sourceManifest.modules || []), ...buildResult.resources])).sort();
    const manifest = {
      ...sourceManifest,
      ...(bindingProfile ? { bindingProfile } : {}),
      modules: generatedModules,
      runtimeContract: sourceManifest.runtimeContract || "godottsx-jsenv-v1",
      supportedBackends: Array.from(new Set([...(sourceManifest.supportedBackends || []), "quickjs-ng", "v8"])),
      businessLogicOwner: "typescript",
    };
    const manifestText = `${JSON.stringify(manifest, null, 2)}\n`;
    const buildManifest = {
      schemaVersion: 1,
      generatedBy: "tools/godot-native-js-resources/build-godot-native-js-resources.cjs",
      sourceDir: normalize(path.relative(root, sourceDir)),
      outputDir: normalize(path.relative(root, outputDir)),
      mode: buildResult.mode,
      ...(bindingProfile ? { bindingProfile } : {}),
      commercial: true,
      resources: files.map(file => file.relativePath),
      sourceManifestSha256: sha256Buffer(fs.readFileSync(sourceManifestPath)),
      bundleManifestSha256: sha256Buffer(Buffer.from(manifestText, "utf8")),
    };
    return {
      files: [
        ...files,
        {
          relativePath: "godottsx.bundle.json",
          content: Buffer.from(manifestText, "utf8"),
        },
        {
          relativePath: "godottsx.native-js-resources.json",
          content: Buffer.from(`${JSON.stringify(buildManifest, null, 2)}\n`, "utf8"),
        },
      ].sort((left, right) => left.relativePath.localeCompare(right.relativePath)),
    };
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function writeOutput(outputDir, expected) {
  const expectedPaths = new Set(expected.files.map(file => file.relativePath));
  const preservedGodotUids = collectFiles(outputDir)
    .filter(filePath => filePath.endsWith(".uid"))
    .map(filePath => ({
      relativePath: normalize(path.relative(outputDir, filePath)),
      content: fs.readFileSync(filePath),
    }))
    .filter(file => expectedPaths.has(file.relativePath.slice(0, -".uid".length)));
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });
  for (const file of [...expected.files, ...preservedGodotUids]) {
    const target = path.join(outputDir, file.relativePath);
    assertInside(target, outputDir);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, file.content);
  }
}

function assertOutputFresh(outputDir, expected) {
  const expectedMap = new Map(expected.files.map(file => [file.relativePath, file.content]));
  for (const file of expected.files) {
    const target = path.join(outputDir, file.relativePath);
    if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
      throw new Error(`native_js_resource_missing:${normalize(path.relative(root, target))}`);
    }
    const actual = fs.readFileSync(target);
    if (!actual.equals(file.content)) {
      throw new Error(`native_js_resource_stale:${normalize(path.relative(root, target))}`);
    }
  }
  for (const filePath of collectFiles(outputDir)) {
    const relativePath = normalize(path.relative(outputDir, filePath));
    if (relativePath.endsWith(".uid")) {
      continue;
    }
    if (!expectedMap.has(relativePath)) {
      throw new Error(`native_js_resource_unexpected:${normalize(path.relative(root, filePath))}`);
    }
  }
}

function collectFiles(dir) {
  const files = [];
  if (!fs.existsSync(dir)) {
    return files;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
}

function assertInside(target, container) {
  const relativePath = path.relative(container, target);
  if (relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
    throw new Error(`refusing_to_write_outside:${target}`);
  }
}

function sha256Buffer(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function relative(filePath) {
  return normalize(path.relative(root, filePath));
}

function normalize(value) {
  return String(value).replace(/\\/g, "/");
}
