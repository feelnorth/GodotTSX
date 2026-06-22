#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const manifestPath = path.join(root, ".generated-checks", "commercial-release-package", "jsbradge-commercial-release-manifest.json");

if (!fs.existsSync(manifestPath)) {
  throw new Error(`商业发布包 manifest 不存在：${path.relative(root, manifestPath)}`);
}

const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
const missing = collectManifestPaths(manifest)
  .filter(relativePath => !fs.existsSync(path.join(root, relativePath)));

if (missing.length > 0) {
  throw new Error(`商业发布包存在缺失路径：${missing.join(", ")}`);
}

console.log("商业发布包 manifest 路径校验通过。");

function collectManifestPaths(model) {
  return [
    model.artifacts?.jsSdk?.entry,
    model.artifacts?.jsSdk?.types,
    ...(model.artifacts?.jsSdk?.sourceEntrypoints || []),
    model.artifacts?.godotPlugin,
    model.artifacts?.nativeRuntime,
    ...(model.artifacts?.minigameAdapters || []),
    ...(model.artifacts?.minigameAdapterEntrypoints || []),
    ...(model.artifacts?.samples || []),
    ...((model.artifacts?.sampleProjects || []).flatMap(project => [
      ...(project.includes || []),
      ...(project.excludes || []),
    ])),
    ...Object.values(model.legacyExcluded || {}).flat(),
    ...Object.values(model.docs || {}),
  ].filter(Boolean);
}
