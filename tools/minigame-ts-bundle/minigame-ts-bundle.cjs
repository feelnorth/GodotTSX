"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

function createTsBundleDescriptor({ packageRoot, source, manifest }) {
  const portableSource = assertPortableRelativePath(source, "TS 包源文件");
  const portableManifest = assertPortableRelativePath(manifest, "TS 包清单文件");
  const manifestPath = resolveRealFileInside(packageRoot, portableManifest, "TS 包清单文件", "包根目录");
  const resourceManifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  const resourceRoot = path.dirname(manifestPath);
  const resourcePaths = normalizeResourcePaths(resourceManifest.resources);
  const modules = resourcePaths
    .map(modulePath => {
      return {
        path: modulePath,
        digest: sha256File(resolveRealFileInside(resourceRoot, modulePath, "TS 包模块", "资源根目录")),
      };
    })
    .sort(compareModules);
  const canonical = {
    source: portableSource,
    manifest: portableManifest,
    modules,
  };

  return {
    ...canonical,
    manifestDigest: sha256File(manifestPath),
    digest: sha256String(JSON.stringify(canonical)),
  };
}

function normalizeResourcePaths(resources) {
  if (!Array.isArray(resources)) {
    throw new Error("TS 包清单 resources 必须是非空字符串数组。");
  }
  if (resources.length === 0) {
    throw new Error("TS 包清单 resources 不能为空。");
  }
  const normalized = resources.map((resource, index) => {
    if (typeof resource !== "string" || !resource.trim()) {
      throw new Error(`TS 包清单 resources[${index}] 必须是非空字符串。`);
    }
    return assertPortableRelativePath(resource, `TS 包清单 resources[${index}]`);
  });
  const seen = new Set();
  for (const resource of normalized) {
    if (seen.has(resource)) {
      throw new Error(`TS 包清单 resources 包含重复模块：${resource}`);
    }
    seen.add(resource);
  }
  return normalized;
}

function compareModules(left, right) {
  if (left.path < right.path) return -1;
  if (left.path > right.path) return 1;
  if (left.digest < right.digest) return -1;
  if (left.digest > right.digest) return 1;
  return 0;
}

function assertPortableRelativePath(value, label) {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`${label}必须是非空字符串。`);
  }
  if (value.startsWith("/") || path.win32.isAbsolute(value)) {
    throw new Error(`${label}必须是可移植的相对路径：${value}`);
  }
  if (value.includes("\\")) {
    throw new Error(`${label}不得包含反斜杠：${value}`);
  }
  const portablePath = value;
  const segments = portablePath.split("/");
  if (segments.some(segment => !segment || segment === "." || segment === "..")) {
    throw new Error(`${label}不得包含空路径段或路径遍历段：${value}`);
  }
  return portablePath;
}

function resolveInside(root, relativePath) {
  const resolvedRoot = path.resolve(root);
  const resolvedPath = path.resolve(resolvedRoot, relativePath);
  if (resolvedPath !== resolvedRoot && !resolvedPath.startsWith(`${resolvedRoot}${path.sep}`)) {
    throw new Error(`TS 包路径越出了包根目录：${relativePath}`);
  }
  return resolvedPath;
}

function resolveRealFileInside(root, relativePath, label, rootLabel) {
  const resolvedPath = resolveInside(root, relativePath);
  let realRoot;
  let realPath;
  try {
    realRoot = fs.realpathSync(root);
    realPath = fs.realpathSync(resolvedPath);
  } catch (error) {
    throw new Error(`${label}无法解析真实路径：${relativePath}；${error.message}`);
  }
  if (realPath !== realRoot && !realPath.startsWith(`${realRoot}${path.sep}`)) {
    throw new Error(`${label}的真实路径越出${rootLabel}，可能存在符号链接越界：${relativePath}`);
  }
  return realPath;
}

function sha256File(filePath) {
  return sha256Buffer(fs.readFileSync(filePath));
}

function sha256String(value) {
  return sha256Buffer(Buffer.from(value, "utf8"));
}

function sha256Buffer(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

module.exports = {
  createTsBundleDescriptor,
};
