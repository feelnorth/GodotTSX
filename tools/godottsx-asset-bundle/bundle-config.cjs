"use strict";

// GodotTSX 跨平台资源分包配置（godottsx.bundles.json）规范化与默认模板生成器。
// 未配置 godottsx.bundles.json 时，项目保持 100% 向后兼容的单 PCK 零配置导出。

const fs = require("node:fs");
const path = require("node:path");

const BUNDLE_CONFIG_SCHEMA = "godottsx-asset-bundles-v1";
const BUNDLE_CATALOG_SCHEMA = "godottsx-asset-bundle-catalog-v1";
const DEFAULT_BUNDLE_CONFIG_FILENAME = "godottsx.bundles.json";

const VALID_TARGET_PLATFORMS = Object.freeze([
  "minigame",
  "mobile",
  "web",
  "desktop",
  "windows",
  "all",
]);

const VALID_COMPRESSIONS = Object.freeze(["none", "gz", "br", "br-gz"]);
const VALID_SHARED_GROUPINGS = Object.freeze(["by-top-dir", "single"]);

function normalizeResPrefix(raw) {
  let clean = String(raw || "")
    .trim()
    .replace(/\\/g, "/");
  if (!clean) return "";
  if (clean.startsWith("res://")) {
    clean = clean.slice("res://".length);
  }
  clean = clean.replace(/^\/+/, "").replace(/\/+$/, "");
  if (!clean) return "";
  if (clean.split("/").includes("..")) {
    throw new Error(`分包路径规则不得包含目录穿越 (..)：${raw}`);
  }
  return `res://${clean}`;
}

function normalizeBundleName(raw) {
  const clean = String(raw || "")
    .trim()
    .replace(/\\/g, "/")
    .replace(/^\/+|\/+$/g, "");
  if (!clean) {
    throw new Error("分包名称不能为空。");
  }
  if (!/^[A-Za-z0-9_./-]+$/.test(clean) || clean.split("/").includes("..")) {
    throw new Error(`非法分包名称（仅允许字母、数字、_、-、.、/ 且不得含 ..）：${raw}`);
  }
  return clean;
}

function sanitizeBundleFileStem(bundleName) {
  return normalizeBundleName(bundleName)
    .replace(/[^A-Za-z0-9_.-]+/g, "__")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function createStarterBundleConfig(options = {}) {
  const targetPlatform = VALID_TARGET_PLATFORMS.includes(String(options.targetPlatform || "").toLowerCase())
    ? String(options.targetPlatform).toLowerCase()
    : "minigame";
  return {
    schema: BUNDLE_CONFIG_SCHEMA,
    version: String(options.version || "1.0.0"),
    targetPlatform,
    outDir: String(options.outDir || "build/asset-bundles"),
    compression: targetPlatform === "web" ? "br-gz" : "none",
    signCatalog: Boolean(options.signCatalog),
    autoExtractShared: true,
    sharedMinFanIn: 2,
    sharedBundlePrefix: "shared",
    sharedGrouping: "by-top-dir",
    stripUidCacheFromSubBundles: true,
    maxSingleBundleWarnMB: 8,
    baseExclude: [
      "res://addons/godottsx_editor",
      "res://tests",
      "res://libs",
    ],
    bundles: [
      {
        name: "ui_common",
        roots: ["res://assets/ui"],
        priority: 10,
        preload: true,
        splitBySubdir: false,
      },
      {
        name: "audio_sfx",
        roots: ["res://assets/audio"],
        priority: 10,
        preload: false,
        splitBySubdir: false,
      },
      {
        name: "chapters",
        roots: ["res://scenes/chapters"],
        priority: 20,
        preload: false,
        splitBySubdir: true,
      },
    ],
  };
}

function normalizeBundleRule(raw, idx) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error(`bundles[${idx}] 必须是对象。`);
  }
  const name = normalizeBundleName(raw.name);
  const rawRoots = Array.isArray(raw.roots)
    ? raw.roots
    : typeof raw.root === "string"
      ? [raw.root]
      : [];
  const roots = [...new Set(rawRoots.map(normalizeResPrefix).filter(Boolean))];
  if (roots.length === 0) {
    throw new Error(`分包 "${name}" 至少需要指定一个 roots 目录或文件路径。`);
  }
  const include = Array.isArray(raw.include)
    ? raw.include.map((s) => String(s || "").trim()).filter(Boolean)
    : [];
  const exclude = Array.isArray(raw.exclude)
    ? raw.exclude.map((s) => String(s || "").trim()).filter(Boolean)
    : [];
  const priority = Number.isFinite(Number(raw.priority)) ? Math.trunc(Number(raw.priority)) : 10;
  return {
    name,
    roots,
    include,
    exclude,
    priority,
    preload: Boolean(raw.preload),
    splitBySubdir: Boolean(raw.splitBySubdir),
  };
}

const PLATFORM_ALIASES = Object.freeze({
  "web-h5": "web",
  h5: "web",
  android: "mobile",
  ios: "mobile",
  ohos: "mobile",
  macos: "desktop",
  linux: "desktop",
});

function normalizeTargetPlatformName(raw) {
  const clean = String(raw || "minigame").trim().toLowerCase();
  return PLATFORM_ALIASES[clean] || clean;
}

function normalizeBundleConfig(rawConfig, overrides = {}) {
  if (!rawConfig || typeof rawConfig !== "object" || Array.isArray(rawConfig)) {
    throw new Error("分包配置根对象必须是合法的 JSON 对象。");
  }
  if (rawConfig.schema && rawConfig.schema !== BUNDLE_CONFIG_SCHEMA) {
    throw new Error(`不支持的分包配置 schema：${rawConfig.schema}（期望 ${BUNDLE_CONFIG_SCHEMA}）。`);
  }
  const targetPlatform = normalizeTargetPlatformName(overrides.targetPlatform || rawConfig.targetPlatform || "minigame");
  if (!VALID_TARGET_PLATFORMS.includes(targetPlatform)) {
    throw new Error(`无效的 targetPlatform：${targetPlatform}（可选：${VALID_TARGET_PLATFORMS.join(", ")}）。`);
  }

  const compression = String(overrides.compression || rawConfig.compression || "none")
    .trim()
    .toLowerCase();
  if (!VALID_COMPRESSIONS.includes(compression)) {
    throw new Error(`无效的 compression：${compression}（可选：${VALID_COMPRESSIONS.join(", ")}）。`);
  }

  const sharedGrouping = String(rawConfig.sharedGrouping || "by-top-dir")
    .trim()
    .toLowerCase();
  if (!VALID_SHARED_GROUPINGS.includes(sharedGrouping)) {
    throw new Error(`无效的 sharedGrouping：${sharedGrouping}（可选：${VALID_SHARED_GROUPINGS.join(", ")}）。`);
  }

  const sharedMinFanIn = Math.max(2, Math.trunc(Number(rawConfig.sharedMinFanIn || 2)));
  const sharedBundlePrefix = normalizeBundleName(rawConfig.sharedBundlePrefix || "shared");
  const rawBundles = Array.isArray(rawConfig.bundles) ? rawConfig.bundles : [];
  const bundles = rawBundles.map((b, i) => normalizeBundleRule(b, i));

  const seenNames = new Set();
  for (const b of bundles) {
    if (seenNames.has(b.name)) {
      throw new Error(`分包配置存在重复分包名：${b.name}`);
    }
    seenNames.add(b.name);
  }

  const baseExclude = Array.isArray(rawConfig.baseExclude)
    ? rawConfig.baseExclude.map(normalizeResPrefix).filter(Boolean)
    : [];

  return {
    schema: BUNDLE_CONFIG_SCHEMA,
    version: String(overrides.version || rawConfig.version || "1.0.0").trim() || "1.0.0",
    targetPlatform,
    outDir: String(overrides.outDir || rawConfig.outDir || "build/asset-bundles").trim() || "build/asset-bundles",
    compression,
    signCatalog:
      overrides.signCatalog !== undefined
        ? Boolean(overrides.signCatalog)
        : Boolean(rawConfig.signCatalog),
    autoExtractShared: rawConfig.autoExtractShared !== false,
    sharedMinFanIn,
    sharedBundlePrefix,
    sharedGrouping,
    stripUidCacheFromSubBundles: rawConfig.stripUidCacheFromSubBundles !== false,
    maxSingleBundleWarnMB:
      Number.isFinite(Number(rawConfig.maxSingleBundleWarnMB)) && Number(rawConfig.maxSingleBundleWarnMB) > 0
        ? Number(rawConfig.maxSingleBundleWarnMB)
        : 8,
    baseExclude,
    bundles,
  };
}

function loadProjectBundleConfig(projectDir, explicitConfigPath = "", overrides = {}) {
  const resolvedProject = path.resolve(projectDir);
  const configPath = explicitConfigPath
    ? path.resolve(resolvedProject, explicitConfigPath)
    : path.join(resolvedProject, DEFAULT_BUNDLE_CONFIG_FILENAME);
  if (!fs.existsSync(configPath)) {
    return { exists: false, configPath, config: null };
  }
  const raw = JSON.parse(fs.readFileSync(configPath, "utf8"));
  return {
    exists: true,
    configPath,
    config: normalizeBundleConfig(raw, overrides),
  };
}

/**
 * 解析目标平台在 .godot/imported/ 下应保留与应剔除的纹理压缩变体后缀。
 * Godot 4 会按平台生成 .s3tc.ctex / .bptc.ctex（桌面）与 .etc2.ctex / .astc.ctex（移动/小游戏/Web）。
 */
function resolvePlatformTextureVariantPolicy(targetPlatform) {
  const plat = String(targetPlatform || "all").toLowerCase();
  if (plat === "minigame" || plat === "mobile" || plat === "web") {
    return {
      platform: plat,
      preferredSuffixes: [".astc.ctex", ".etc2.ctex"],
      droppedSuffixes: [".s3tc.ctex", ".bptc.ctex"],
    };
  }
  if (plat === "desktop" || plat === "windows") {
    return {
      platform: plat,
      preferredSuffixes: [".s3tc.ctex", ".bptc.ctex"],
      droppedSuffixes: [".astc.ctex", ".etc2.ctex"],
    };
  }
  return {
    platform: "all",
    preferredSuffixes: [],
    droppedSuffixes: [],
  };
}

module.exports = {
  BUNDLE_CATALOG_SCHEMA,
  BUNDLE_CONFIG_SCHEMA,
  DEFAULT_BUNDLE_CONFIG_FILENAME,
  VALID_COMPRESSIONS,
  VALID_SHARED_GROUPINGS,
  VALID_TARGET_PLATFORMS,
  createStarterBundleConfig,
  loadProjectBundleConfig,
  normalizeBundleConfig,
  normalizeBundleName,
  normalizeResPrefix,
  resolvePlatformTextureVariantPolicy,
  sanitizeBundleFileStem,
};
