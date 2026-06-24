"use strict";

const fs = require("node:fs");
const path = require("node:path");

const nativeRuntimeRelativeDir = path.join("native", "jsbradge_runtime");
const sourceExtensions = new Set([".c", ".cc", ".cpp", ".cxx", ".h", ".hpp", ".hh", ".py"]);
const sourceFileNames = new Set(["SConstruct", "SConscript"]);

function assertNativeRuntimeArtifactFresh({ root, artifactPath, artifactLabel }) {
  const repoRoot = path.resolve(root || path.join(__dirname, "..", ".."));
  const resolvedArtifactPath = path.resolve(repoRoot, artifactPath);
  const label = String(artifactLabel || path.basename(resolvedArtifactPath) || "native-runtime-artifact");
  if (!fs.existsSync(resolvedArtifactPath)) {
    throw new Error(`native_runtime_artifact_missing:${label}:artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`);
  }

  const sourceFiles = collectNativeRuntimeSourceFiles(repoRoot);
  if (sourceFiles.length === 0) {
    throw new Error(`native_runtime_sources_missing:${normalizePath(nativeRuntimeRelativeDir)}`);
  }

  const sourceNewest = newestMtime(sourceFiles);
  const artifactNewest = newestMtime([resolvedArtifactPath]);
  if (artifactNewest < sourceNewest) {
    throw new Error([
      `native_runtime_artifact_stale:${label}`,
      `artifact=${normalizePath(path.relative(repoRoot, resolvedArtifactPath))}`,
      `artifactMtime=${new Date(artifactNewest).toISOString()}`,
      `sourceNewestMtime=${new Date(sourceNewest).toISOString()}`,
      "rebuild=native/jsbradge_runtime",
    ].join(";"));
  }

  return {
    fresh: true,
    artifactPath: resolvedArtifactPath,
    artifactNewestMtimeMs: artifactNewest,
    sourceNewestMtimeMs: sourceNewest,
    sourceCount: sourceFiles.length,
  };
}

function collectNativeRuntimeSourceFiles(root) {
  const repoRoot = path.resolve(root);
  const nativeRuntimeDir = path.join(repoRoot, nativeRuntimeRelativeDir);
  if (!fs.existsSync(nativeRuntimeDir)) {
    return [];
  }
  const files = [];
  const stack = [nativeRuntimeDir];
  while (stack.length > 0) {
    const current = stack.pop();
    const stat = fs.statSync(current);
    if (stat.isDirectory()) {
      for (const entry of fs.readdirSync(current)) {
        stack.push(path.join(current, entry));
      }
      continue;
    }
    if (!stat.isFile()) {
      continue;
    }
    const name = path.basename(current);
    const extension = path.extname(current).toLowerCase();
    if (sourceFileNames.has(name) || sourceExtensions.has(extension)) {
      files.push(current);
    }
  }
  return files.sort();
}

function newestMtime(paths) {
  let newest = 0;
  for (const item of paths) {
    const stat = fs.statSync(item);
    if (stat.isDirectory()) {
      newest = Math.max(newest, newestMtime(fs.readdirSync(item).map(entry => path.join(item, entry))));
    } else {
      newest = Math.max(newest, stat.mtimeMs);
    }
  }
  return newest;
}

function normalizePath(value) {
  return String(value || "").replace(/\\/g, "/");
}

module.exports = {
  assertNativeRuntimeArtifactFresh,
  collectNativeRuntimeSourceFiles,
};
