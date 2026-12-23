"use strict";

const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const {
  getMiniGamePlatformSpec,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");

const CONFIG_FILE_NAME = "godottsx.minigame.json";

function loadCommercialProjectIdentity(options = {}) {
  const frameworkRoot = path.resolve(options.frameworkRoot || path.resolve(__dirname, "..", ".."));
  const env = options.env || process.env;
  const { configPath, projectRoot } = resolveExplicitProjectConfig(env);
  const raw = readJson(configPath);
  assertProjectIdentityConfig(raw, configPath);
  return Object.freeze({
    frameworkRoot,
    projectRoot,
    configPath,
    projectId: raw.projectId,
    projectConfigSha256: sha256File(configPath),
    mainScene: raw.mainScene,
    commercialProbe: normalizeCommercialProbe(raw.commercialProbe),
  });
}

function createCommercialProjectProvenance(identity) {
  if (!identity || typeof identity !== "object") {
    throw new Error("缺少当前商业项目身份，无法生成证据 provenance。");
  }
  return Object.freeze({
    project: Object.freeze({
      id: identity.projectId,
      configSha256: identity.projectConfigSha256,
      mainScene: identity.mainScene,
    }),
    commercialProbe: normalizeCommercialProbe(identity.commercialProbe),
  });
}

function assertCommercialProjectProvenance(source, identity, label = "商业证据") {
  const expected = createCommercialProjectProvenance(identity);
  for (const field of ["id", "configSha256", "mainScene"]) {
    if (source?.project?.[field] !== expected.project[field]) {
      throw new Error(`${label} 的 project.${field} 与当前项目配置不一致。`);
    }
  }
  for (const field of ["probeId", "event", "handler", "targetType", "expectedResult"]) {
    if (source?.commercialProbe?.[field] !== expected.commercialProbe[field]) {
      throw new Error(`${label} 的 commercialProbe.${field} 与当前项目配置不一致。`);
    }
  }
  return expected;
}

function loadMiniGameProjectConfig(options = {}) {
  const frameworkRoot = path.resolve(options.frameworkRoot || path.resolve(__dirname, "..", ".."));
  const env = options.env || process.env;
  const platform = String(options.platform || "").trim().toLowerCase();
  const platformSpec = getMiniGamePlatformSpec(platform);
  if (!platformSpec) {
    throw new Error(`不支持的小游戏平台：${platform || "未提供"}。`);
  }

  const { configPath, projectRoot } = resolveExplicitProjectConfig(env);

  const raw = readJson(configPath);
  assertConfig(raw, configPath, platform);
  const projectConfigSha256 = sha256File(configPath);
  const fallbackOrientation =
    raw.orientation ||
    (raw.platforms && raw.platforms.wechat && raw.platforms.wechat.orientation) ||
    (raw.platforms && raw.platforms.douyin && raw.platforms.douyin.orientation) ||
    "landscape";
  const platformConfig = (raw.platforms && raw.platforms[platform]) || {};
  const upperPlatform = platform.toUpperCase();
  const mainScene = stringOverride(env.GODOTTSX_GODOT_MAIN_SCENE, raw.mainScene);
  const profileName = stringOverride(
    env[`GODOTTSX_${upperPlatform}_PROFILE`],
    stringOverride(env.GODOTTSX_MINIGAME_PROFILE, raw.profileName || "default"),
  );
  const resourceSourceDirValue = stringOverride(env.GODOTTSX_MINIGAME_RESOURCE_SOURCE_DIR, raw.resourceSourceDir);
  const appId = stringOverride(
    env[`${upperPlatform}_MINIGAME_APPID`],
    platformConfig.appId !== undefined ? platformConfig.appId : platformSpec.defaultAppId,
  );
  const sanitizedPkgSuffix = String(raw.projectId || "game")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "game";
  const packageName = stringOverride(
    env[`${upperPlatform}_MINIGAME_PACKAGE`],
    platformConfig.packageName || `com.godottsx.${sanitizedPkgSuffix}`,
  );
  const versionName = stringOverride(
    env[`${upperPlatform}_MINIGAME_VERSION_NAME`],
    stringOverride(
      env.GODOTTSX_MINIGAME_VERSION_NAME,
      platformConfig.versionName || raw.versionName || "1.0.0",
    ),
  );
  const versionCode = Number(
    env[`${upperPlatform}_MINIGAME_VERSION_CODE`] ||
      env.GODOTTSX_MINIGAME_VERSION_CODE ||
      platformConfig.versionCode ||
      raw.versionCode ||
      1,
  ) || 1;
  const rawOrientation = stringOverride(
    env[`${upperPlatform}_MINIGAME_ORIENTATION`],
    stringOverride(
      env.GODOTTSX_MINIGAME_ORIENTATION,
      platformConfig.orientation || fallbackOrientation,
    ),
  ).toLowerCase();
  const resolvedOrientation = rawOrientation === "portrait" ? "portrait" : "landscape";
  const rawSigningMode = stringOverride(
    env[`${upperPlatform}_MINIGAME_SIGNING_MODE`],
    stringOverride(
      env.GODOTTSX_MINIGAME_SIGNING_MODE,
      platformConfig.signingMode || "debug",
    ),
  ).toLowerCase();
  const signingMode = rawSigningMode === "release" ? "release" : "debug";
  const releaseCertValue = stringOverride(
    env[`${upperPlatform}_MINIGAME_RELEASE_CERT`],
    stringOverride(env.GODOTTSX_MINIGAME_RELEASE_CERT, platformConfig.releaseCertPath || ""),
  );
  const releaseKeyValue = stringOverride(
    env[`${upperPlatform}_MINIGAME_RELEASE_KEY`],
    stringOverride(env.GODOTTSX_MINIGAME_RELEASE_KEY, platformConfig.releaseKeyPath || ""),
  );
  const releaseCertPath = releaseCertValue ? path.resolve(projectRoot, releaseCertValue) : "";
  const releaseKeyPath = releaseKeyValue ? path.resolve(projectRoot, releaseKeyValue) : "";
  const minPlatformVersion = Number(
    platformConfig.minPlatformVersion || platformSpec.minPlatformVersion || 1078,
  ) || 1078;
  const remoteAssetBaseUrl = normalizeRemoteAssetBaseUrl(
    stringOverride(
      env[`${upperPlatform}_MINIGAME_REMOTE_ASSET_BASE_URL`],
      stringOverride(
        env.GODOTTSX_MINIGAME_REMOTE_ASSET_BASE_URL,
        platformConfig.remoteAssetBaseUrl || raw.remoteAssetBaseUrl || "",
      ),
    ),
  );

  const resolvedResourceSourceDir = resolveProjectPath(projectRoot, resourceSourceDirValue);
  const webBuildDir = resolveProjectPath(projectRoot, raw.webBuildDir || "build/web");
  const outputDir = resolveProjectBuildOutputDir(
    projectRoot,
    stringOverride(env.GODOTTSX_MINIGAME_OUTPUT_DIR, platformConfig.outputDir || platformSpec.defaultOutputDir || `build/${platform}game`),
  );
  assertOutputDirectoryIsIsolated(outputDir, [
    { label: "Godot Web 导出目录", directory: webBuildDir },
    { label: "小游戏业务资源目录", directory: resolvedResourceSourceDir },
    { label: "Godot 项目根目录", directory: projectRoot, allowDescendant: true },
    {
      label: "工具链根目录",
      directory: frameworkRoot,
      allowDescendant: !isAncestorDirectory(projectRoot, frameworkRoot),
    },
  ]);
  const config = {
    schemaVersion: 1,
    frameworkRoot,
    projectRoot,
    configPath,
    projectId: raw.projectId,
    projectConfigSha256,
    commercialProbe: normalizeCommercialProbe(raw.commercialProbe),
    projectName: raw.projectName,
    profileName,
    displayName: raw.displayName || raw.projectName,
    mainScene,
    resourceSourceDir: resolvedResourceSourceDir,
    resourceSourceLabel: createPortablePathLabel(frameworkRoot, resolvedResourceSourceDir, resourceSourceDirValue),
    webBuildDir,
    webBuildLabel: createPortablePathLabel(frameworkRoot, webBuildDir, raw.webBuildDir || "build/web"),
    outputDir,
    appId,
    packageName,
    versionName,
    versionCode,
    minPlatformVersion,
    remoteAssetBaseUrl,
    platformFamily: platformSpec.family,
    apiNamespace: platformSpec.apiNamespace,
    orientation: resolvedOrientation,
    signingMode,
    releaseCertPath,
    releaseKeyPath,
    scriptSlotScenes: normalizeSceneArray(raw.scriptSlotScenes, mainScene),
    commercialRequiredScripts: normalizeStringArray(raw.commercialRequiredScripts),
    commercialPolicy: Object.freeze({
      platformOwnsGameplay: false,
      godotOwnsSceneAndPhysics: true,
      typescriptOwnsBusinessLogic: true,
      canvasFallbackAllowed: false,
      directVisualOverlayAllowed: false,
      ...(raw.commercialPolicy || {}),
    }),
  };
  assertResolvedConfig(config, platform);
  return Object.freeze(config);
}

function readJson(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`小游戏项目配置无效：${filePath}：${error.message}`);
  }
}

function assertConfig(config, configPath, platform) {
  assertProjectIdentityConfig(config, configPath);
  for (const field of ["projectName", "resourceSourceDir"]) {
    if (typeof config[field] !== "string" || !config[field].trim()) {
      throw new Error(`小游戏项目配置缺少必填字段：${field}。`);
    }
  }
  if (!config.platforms || typeof config.platforms !== "object") {
    throw new Error(`小游戏项目配置缺少 platforms.${platform}。`);
  }
  if ((platform === "wechat" || platform === "douyin") && !config.platforms[platform]) {
    throw new Error(`小游戏项目配置缺少 platforms.${platform}。`);
  }
}

function assertProjectIdentityConfig(config, configPath) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error(`小游戏项目配置必须是对象：${configPath}。`);
  }
  if (config.schemaVersion !== 1) {
    throw new Error(`不支持的小游戏项目配置 schemaVersion：${config.schemaVersion}。`);
  }
  for (const field of ["projectId", "mainScene"]) {
    if (typeof config[field] !== "string" || !config[field].trim()) {
      throw new Error(`小游戏项目配置缺少必填字段：${field}。`);
    }
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(config.projectId)) {
    throw new Error(`小游戏项目配置中的 projectId 无效：${config.projectId}。`);
  }
  assertCommercialProbe(config.commercialProbe);
}

function resolveExplicitProjectConfig(env) {
  const explicitProjectRoot = String(env.GODOTTSX_GODOT_PROJECT_PATH || "").trim();
  const explicitConfigPath = String(env.GODOTTSX_MINIGAME_CONFIG || "").trim();
  if (!explicitProjectRoot && !explicitConfigPath) {
    throw new Error(
      "商业命令必须显式设置 GODOTTSX_GODOT_PROJECT_PATH 或 GODOTTSX_MINIGAME_CONFIG；" +
        "框架不会隐式选择示例项目。",
    );
  }
  const configPath = path.resolve(explicitConfigPath || path.join(path.resolve(explicitProjectRoot), CONFIG_FILE_NAME));
  const projectRoot = explicitProjectRoot ? path.resolve(explicitProjectRoot) : path.dirname(configPath);
  if (explicitProjectRoot && explicitConfigPath) {
    const projectConfigPath = path.join(projectRoot, CONFIG_FILE_NAME);
    if (!samePath(configPath, projectConfigPath)) {
      throw new Error(
        `GODOTTSX_GODOT_PROJECT_PATH 与 GODOTTSX_MINIGAME_CONFIG 必须指向同一项目：` +
          `项目配置应为 ${projectConfigPath}，实际为 ${configPath}。`,
      );
    }
  }
  if (!fs.existsSync(configPath)) {
    throw new Error(
      `缺少 ${CONFIG_FILE_NAME}：${configPath}。` +
        "请设置 GODOTTSX_MINIGAME_CONFIG，或在 Godot 项目根目录添加该文件。",
    );
  }
  return { configPath, projectRoot };
}

function assertCommercialProbe(commercialProbe) {
  if (!commercialProbe || typeof commercialProbe !== "object" || Array.isArray(commercialProbe)) {
    throw new Error("小游戏项目配置缺少必填对象：commercialProbe。");
  }
  for (const field of ["probeId", "event", "handler", "targetType", "expectedResult"]) {
    const value = commercialProbe[field];
    if (typeof value !== "string" || !value.trim()) {
      throw new Error(`小游戏项目配置缺少必填字段：commercialProbe.${field}。`);
    }
    if (value !== value.trim() || /[\s=]/.test(value)) {
      throw new Error(`小游戏项目配置中的 commercialProbe.${field} 无效：不得包含空白或等号。`);
    }
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(commercialProbe.probeId)) {
    throw new Error(`小游戏项目配置中的 commercialProbe.probeId 无效：${commercialProbe.probeId}。`);
  }
}

function normalizeCommercialProbe(value) {
  assertCommercialProbe(value);
  return Object.freeze({
    probeId: value.probeId,
    event: value.event,
    handler: value.handler,
    targetType: value.targetType,
    expectedResult: value.expectedResult,
  });
}

function assertResolvedConfig(config, platform) {
  if (!/^res:\/\/[A-Za-z0-9_./-]+\.(?:tscn|scn)$/.test(config.mainScene)) {
    throw new Error(`小游戏项目配置中的 Godot 主场景无效：${config.mainScene}。`);
  }
  if (!fs.existsSync(config.projectRoot)) {
    throw new Error(`Godot 项目根目录不存在：${config.projectRoot}。`);
  }
  if (!fs.existsSync(config.resourceSourceDir)) {
    throw new Error(`小游戏 TypeScript 资源目录不存在：${config.resourceSourceDir}。`);
  }
  if (platform === "douyin" && !config.appId) {
    throw new Error("抖音小游戏 appId 必须由 godottsx.minigame.json 或 DOUYIN_MINIGAME_APPID 提供。");
  }
}

function resolveProjectPath(projectRoot, value) {
  const normalized = String(value || "").trim();
  if (!normalized) {
    throw new Error("小游戏项目路径不能为空。");
  }
  return path.resolve(projectRoot, normalized);
}

function resolveProjectBuildOutputDir(projectRoot, value) {
  const outputDir = resolveProjectPath(projectRoot, value);
  const buildDir = path.resolve(projectRoot, "build");
  const relative = path.relative(buildDir, outputDir);
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`小游戏输出目录必须位于当前项目 build 目录内：${outputDir}。`);
  }
  return outputDir;
}

function assertOutputDirectoryIsIsolated(outputDir, protectedDirectories) {
  const resolvedOut = path.resolve(outputDir);
  if (path.dirname(resolvedOut) === resolvedOut) {
    throw new Error(`小游戏输出目录不得为文件系统根目录：${resolvedOut}。`);
  }
  for (const { label, directory, allowDescendant = false } of protectedDirectories) {
    const relation = describeDirectoryRelation(resolvedOut, directory, allowDescendant);
    if (relation) {
      throw new Error(`小游戏输出目录不得与${label}重叠（${relation}）：输出目录 ${resolvedOut}；受保护目录 ${directory}。`);
    }
  }
}

function describeDirectoryRelation(outputDir, protectedDir, allowDescendant = false) {
  if (samePath(outputDir, protectedDir)) {
    return "两者相同";
  }
  if (isAncestorDirectory(outputDir, protectedDir)) {
    return "输出目录是受保护目录的祖先";
  }
  if (!allowDescendant && isAncestorDirectory(protectedDir, outputDir)) {
    return "输出目录是受保护目录的后代";
  }
  return "";
}

function isAncestorDirectory(ancestor, descendant) {
  const relative = path.relative(ancestor, descendant);
  return Boolean(relative) && !relative.startsWith("..") && !path.isAbsolute(relative);
}

function samePath(left, right) {
  const normalize = value => process.platform === "win32" ? path.resolve(value).toLowerCase() : path.resolve(value);
  return normalize(left) === normalize(right);
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function stringOverride(value, fallback) {
  const normalized = typeof value === "string" ? value.trim() : "";
  return normalized || String(fallback || "").trim();
}

function normalizeRemoteAssetBaseUrl(rawUrl) {
  const trimmed = String(rawUrl || "").trim();
  if (!trimmed) return "";
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    throw new Error(`小游戏远程资源 CDN 基址必须是合法的 HTTP(S) URL：${trimmed}。`);
  }
  return trimmed.replace(/\/+$/, "");
}

function normalizeStringArray(value) {
  return Array.from(new Set((Array.isArray(value) ? value : []).map(item => String(item || "").trim()).filter(Boolean)));
}

function normalizeSceneArray(value, mainScene) {
  const scenes = normalizeStringArray([mainScene, ...(Array.isArray(value) ? value : [])]);
  for (const scene of scenes) {
    if (!/^res:\/\/[A-Za-z0-9_./-]+\.(?:tscn|scn)$/.test(scene)) {
      throw new Error(`小游戏项目配置中的脚本槽场景无效：${scene}。`);
    }
  }
  return Object.freeze(scenes);
}

function createPortablePathLabel(frameworkRoot, absolutePath, configuredValue) {
  const relative = path.relative(frameworkRoot, absolutePath).replace(/\\/g, "/");
  if (relative && !relative.startsWith("../") && !path.isAbsolute(relative)) {
    return relative;
  }
  return String(configuredValue || "").replace(/\\/g, "/");
}

module.exports = {
  CONFIG_FILE_NAME,
  assertCommercialProjectProvenance,
  createCommercialProjectProvenance,
  loadCommercialProjectIdentity,
  loadMiniGameProjectConfig,
};
