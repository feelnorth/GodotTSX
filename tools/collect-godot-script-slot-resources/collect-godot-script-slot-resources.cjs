"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseJsBradgeScriptMetadata } = require("../jsbradge-script-metadata/parse-jsbradge-script-metadata.cjs");

function collectGodotScriptSlotResources(options) {
  const projectPath = path.resolve(options.projectPath);
  const scenePaths = options.scenePaths && options.scenePaths.length > 0
    ? options.scenePaths
    : discoverScenePaths(projectPath);
  const scriptsByResource = new Map();
  const resources = new Set();

  for (const scenePath of scenePaths) {
    const sceneFile = resolveGodotResourcePath(projectPath, scenePath, projectPath);
    if (!fs.existsSync(sceneFile)) {
      continue;
    }
    const sceneSource = fs.readFileSync(sceneFile, "utf8");
    const sceneDir = path.dirname(sceneFile);
    for (const resourcePath of extractScriptResourcePaths(sceneSource)) {
      const scriptFile = resolveGodotResourcePath(projectPath, resourcePath, sceneDir);
      if (!fs.existsSync(scriptFile)) {
        throw new Error(`godot_script_slot_resource_missing:${resourcePath}`);
      }
      const metadata = parseJsBradgeScriptMetadata(fs.readFileSync(scriptFile, "utf8"));
      const projectRelativePath = toProjectRelativePath(projectPath, scriptFile);
      resources.add(projectRelativePath);
      if (metadata.bundleManifestPath) {
        const manifestFile = resolveGodotResourcePath(projectPath, metadata.bundleManifestPath, path.dirname(scriptFile));
        const manifestRelativePath = toProjectRelativePath(projectPath, manifestFile);
        resources.add(manifestRelativePath);
      }
      scriptsByResource.set(resourcePath, {
        resourcePath,
        filePath: scriptFile,
        projectRelativePath,
        metadata,
      });
    }
  }

  return {
    projectPath,
    scenePaths: scenePaths.slice().sort(),
    scripts: Array.from(scriptsByResource.values()).sort((left, right) => left.resourcePath.localeCompare(right.resourcePath)),
    resources: Array.from(resources).sort(),
  };
}

function installGodotScriptSlotResources(options) {
  const projectPath = path.resolve(options.projectPath);
  const outputDir = path.resolve(options.outputDir);
  const collected = collectGodotScriptSlotResources({
    projectPath,
    scenePaths: options.scenePaths,
  });
  const installedResources = [];

  for (const resource of collected.resources) {
    const sourcePath = path.resolve(projectPath, resource);
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`godot_script_slot_resource_missing:${resource}`);
    }
    const packagePath = `godot-script-slots/${toPackageResourcePath(resource)}`;
    const targetPath = path.join(outputDir, packagePath);
    assertInside(targetPath, outputDir);
    fs.mkdirSync(path.dirname(targetPath), { recursive: true });
    fs.copyFileSync(sourcePath, targetPath);
    installedResources.push({
      resource,
      packagePath: packagePath.replace(/\\/g, "/"),
      sha256: sha256(sourcePath),
      size: fs.statSync(sourcePath).size,
    });
  }

  const manifest = {
    generatedBy: "JsBradge collect-godot-script-slot-resources",
    generatedAt: new Date().toISOString(),
    embeddedJsEngineIncluded: false,
    scenePaths: collected.scenePaths,
    scripts: collected.scripts.map((script) => ({
      resourcePath: script.resourcePath,
      projectRelativePath: script.projectRelativePath,
      className: script.metadata.className,
      bundleManifestPath: script.metadata.bundleManifestPath,
      runtimePath: script.metadata.runtimePath,
      autoProcess: script.metadata.autoProcess,
    })),
    resources: installedResources.sort((left, right) => left.resource.localeCompare(right.resource)),
  };
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "godot-script-slots.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  return {
    ...collected,
    resources: installedResources.sort((left, right) => left.resource.localeCompare(right.resource)),
    manifest,
  };
}

function discoverScenePaths(projectPath) {
  return walkFiles(projectPath)
    .filter((filePath) => filePath.endsWith(".tscn") || filePath.endsWith(".scn"))
    .map((filePath) => `res://${path.relative(projectPath, filePath).replace(/\\/g, "/")}`)
    .sort();
}

function extractScriptResourcePaths(sceneSource) {
  const scripts = [];
  const extResourcePattern = /^\[ext_resource[^\]]*type="Script"[^\]]*path="([^"]+\.(?:ts|js))"[^\]]*\]$/gm;
  let match;
  while ((match = extResourcePattern.exec(sceneSource)) !== null) {
    scripts.push(match[1]);
  }
  return scripts;
}

function resolveGodotResourcePath(projectPath, resourcePath, relativeTo) {
  if (resourcePath.startsWith("res://")) {
    return path.resolve(projectPath, resourcePath.slice("res://".length));
  }
  if (resourcePath.startsWith("user://")) {
    throw new Error(`user_resource_paths_not_packagable:${resourcePath}`);
  }
  return path.resolve(relativeTo, resourcePath);
}

function toProjectRelativePath(projectPath, filePath) {
  return path.relative(projectPath, filePath).replace(/\\/g, "/");
}

function toPackageResourcePath(resource) {
  const normalized = resource.replace(/\\/g, "/");
  if (!normalized.startsWith("../")) {
    return normalized;
  }
  return `_external/${normalized.replace(/^(\.\.\/)+/, "")}`;
}

function walkFiles(dir) {
  const result = [];
  if (!fs.existsSync(dir)) {
    return result;
  }
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      result.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function sha256(filePath) {
  const crypto = require("node:crypto");
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertInside(target, container) {
  const relative = path.relative(container, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Refusing to write outside ${container}: ${target}`);
  }
}

module.exports = {
  collectGodotScriptSlotResources,
  installGodotScriptSlotResources,
};
