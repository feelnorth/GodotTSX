"use strict";

const fs = require("node:fs");
const path = require("node:path");
const { parseGodotTSXScriptMetadata } = require("../godottsx-script-metadata/parse-godottsx-script-metadata.cjs");

function collectGodotScriptSlotResources(options) {
  const projectPath = path.resolve(options.projectPath);
  const scenePaths = options.scenePaths && options.scenePaths.length > 0
    ? options.scenePaths
    : discoverScenePaths(projectPath);
  const scriptsByResource = new Map();
  const resources = new Set();
  const packageResourcesByResource = new Map();
  const commercialRequiredScripts = createRequiredScriptSet(options.commercialRequiredScripts);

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
      const projectRelativePath = toProjectRelativePath(projectPath, scriptFile);
      const metadata = parseGodotTSXScriptMetadata(fs.readFileSync(scriptFile, "utf8"), {
        commercial: shouldRequireCommercialMetadata(commercialRequiredScripts, resourcePath, projectRelativePath),
      });
      resources.add(projectRelativePath);
      addPackageResource(packageResourcesByResource, projectRelativePath, metadata);
      if (metadata.bundleManifestPath) {
        const manifestFile = resolveGodotResourcePath(projectPath, metadata.bundleManifestPath, path.dirname(scriptFile));
        const manifestRelativePath = toProjectRelativePath(projectPath, manifestFile);
        resources.add(manifestRelativePath);
        addPackageResource(packageResourcesByResource, manifestRelativePath, metadata);
        for (const manifestResource of collectBundleManifestResources(projectPath, manifestFile)) {
          resources.add(manifestResource);
          addPackageResource(packageResourcesByResource, manifestResource, metadata);
        }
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
    packageResources: Array.from(packageResourcesByResource.values()).sort((left, right) => left.resource.localeCompare(right.resource)),
  };
}

function installGodotScriptSlotResources(options) {
  const projectPath = path.resolve(options.projectPath);
  const outputDir = path.resolve(options.outputDir);
  const collected = collectGodotScriptSlotResources({
    projectPath,
    scenePaths: options.scenePaths,
    commercial: options.commercial,
    commercialRequiredScripts: options.commercialRequiredScripts,
  });
  const installedResources = [];
  const installedPackageResources = [];

  for (const packageResource of collected.packageResources) {
    const sourcePath = path.resolve(projectPath, packageResource.resource);
    if (!fs.existsSync(sourcePath)) {
      throw new Error(`godot_script_slot_resource_missing:${packageResource.resource}`);
    }
    const packagePath = packageResource.packagePath;
    const targetPath = path.join(outputDir, packagePath);
    assertInside(targetPath, outputDir);
    if (!(options.omitJavaScriptCopies === true && /\.(?:js|mjs|cjs|ts|tsx|map)$/i.test(packagePath))) {
      fs.mkdirSync(path.dirname(targetPath), { recursive: true });
      fs.copyFileSync(sourcePath, targetPath);
    }
    const installed = {
      resource: packageResource.resource,
      packagePath: packagePath.replace(/\\/g, "/"),
      sha256: sha256(sourcePath),
      size: fs.statSync(sourcePath).size,
    };
    installedResources.push(installed);
    installedPackageResources.push({
      ...packageResource,
      packagePath: packageResource.packagePath.replace(/\\/g, "/"),
      sha256: installed.sha256,
      size: installed.size,
    });
  }

  const manifest = {
    generatedBy: "GodotTSX collect-godot-script-slot-resources",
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
      businessOwner: script.metadata.owner || "",
    })),
    resources: installedResources.sort((left, right) => left.resource.localeCompare(right.resource)),
    packageResources: installedPackageResources.sort((left, right) => left.resource.localeCompare(right.resource)),
  };
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(path.join(outputDir, "godot-script-slots.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  return {
    ...collected,
    resources: installedResources.sort((left, right) => left.resource.localeCompare(right.resource)),
    packageResources: installedPackageResources.sort((left, right) => left.resource.localeCompare(right.resource)),
    manifest,
  };
}

function addPackageResource(packageResourcesByResource, resource, metadata) {
  packageResourcesByResource.set(resource, {
    resource,
    packagePath: `godot-script-slots/${toPackageResourcePath(resource)}`,
    businessOwner: metadata.owner || "",
    className: metadata.className,
  });
}

function collectBundleManifestResources(projectPath, manifestFile) {
  if (!fs.existsSync(manifestFile)) {
    return [];
  }
  const manifestDir = path.dirname(manifestFile);
  const manifest = JSON.parse(fs.readFileSync(manifestFile, "utf8"));
  const resourceValues = new Map();
  if (typeof manifest.entry === "string" && manifest.entry) {
    resourceValues.set(manifest.entry, false);
  }
  for (const value of Array.isArray(manifest.modules) ? manifest.modules : []) {
    if (typeof value === "string" && value) {
      resourceValues.set(value, false);
    }
  }
  for (const value of Array.isArray(manifest.resources) ? manifest.resources : []) {
    if (typeof value === "string" && value) {
      resourceValues.set(value, false);
    }
  }
  for (const value of Array.isArray(manifest.sourceMaps) ? manifest.sourceMaps : []) {
    if (typeof value === "string" && value) {
      resourceValues.set(value, true);
    }
  }

  const resources = [];
  for (const [value, required] of resourceValues) {
    const filePath = resolveGodotResourcePath(projectPath, value, manifestDir);
    if (!fs.existsSync(filePath)) {
      if (!required) {
        continue;
      }
      throw new Error(`godot_script_slot_manifest_resource_missing:${value}`);
    }
    resources.push(toProjectRelativePath(projectPath, filePath));
  }
  return resources.sort();
}

function createRequiredScriptSet(requiredScripts) {
  return new Set((Array.isArray(requiredScripts) ? requiredScripts : []).map(normalizeRequiredScriptPath));
}

function shouldRequireCommercialMetadata(requiredScripts, resourcePath, projectRelativePath) {
  if (requiredScripts.size <= 0) {
    return false;
  }
  return requiredScripts.has(normalizeRequiredScriptPath(resourcePath)) ||
    requiredScripts.has(normalizeRequiredScriptPath(projectRelativePath));
}

function normalizeRequiredScriptPath(value) {
  return String(value || "")
    .replace(/\\/g, "/")
    .replace(/^res:\/\//, "")
    .replace(/^\.\//, "");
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
      if (shouldSkipSceneDiscoveryDirectory(entry.name)) {
        continue;
      }
      result.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      result.push(fullPath);
    }
  }
  return result;
}

function shouldSkipSceneDiscoveryDirectory(name) {
  return name === ".godot" ||
    name === ".import" ||
    name === ".generated-checks" ||
    name === "build";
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
