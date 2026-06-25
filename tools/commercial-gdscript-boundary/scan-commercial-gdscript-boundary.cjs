#!/usr/bin/env node
"use strict";

const fs = require("node:fs");
const path = require("node:path");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function normalizeResourcePath(value) {
  return String(value || "").replace(/\\/g, "/");
}

function extractGdscriptResources(sceneText) {
  const result = [];
  const pattern = /\[ext_resource[^\]]*type="Script"[^\]]*path="([^"]+\.gd)"[^\]]*\]/g;
  let match = null;
  while ((match = pattern.exec(sceneText)) !== null) {
    result.push(normalizeResourcePath(match[1]));
  }
  return result;
}

function isAllowed(scriptPath, policy) {
  const normalized = normalizeResourcePath(scriptPath);
  if ((policy.allowedGdscriptFiles || []).includes(normalized)) {
    return true;
  }
  return (policy.allowedGdscriptPrefixes || []).some((prefix) => normalized.startsWith(prefix));
}

function scanCommercialGdscriptBoundary({ rootDir, policyPath }) {
  const root = path.resolve(rootDir || process.cwd());
  const policy = readJson(policyPath || path.join(root, "tools/commercial-gdscript-boundary/commercial-scenes.json"));
  const scenes = [];
  const violations = [];

  for (const relativeScenePath of policy.releaseScenes || []) {
    const scenePath = path.resolve(root, relativeScenePath);
    const sceneText = fs.readFileSync(scenePath, "utf8");
    const scripts = extractGdscriptResources(sceneText);
    const scene = {
      path: normalizeResourcePath(relativeScenePath),
      releaseScene: true,
      gdscriptResources: scripts,
    };
    scenes.push(scene);
    for (const scriptPath of scripts) {
      if (!isAllowed(scriptPath, policy)) {
        violations.push({
          scene: scene.path,
          script: scriptPath,
          reason: (policy.forbiddenGdscriptFiles || []).includes(scriptPath)
            ? "forbidden-release-script"
            : "not-in-release-gdscript-allowlist",
        });
      }
    }
  }

  return {
    schemaVersion: 1,
    generatedBy: "tools/commercial-gdscript-boundary/scan-commercial-gdscript-boundary.cjs",
    failed: violations.length > 0,
    scenes,
    violations,
  };
}

module.exports = { scanCommercialGdscriptBoundary, extractGdscriptResources };

if (require.main === module) {
  const report = scanCommercialGdscriptBoundary({ rootDir: path.resolve(__dirname, "..", "..") });
  console.log(JSON.stringify(report, null, 2));
  if (report.failed) {
    process.exit(1);
  }
}
