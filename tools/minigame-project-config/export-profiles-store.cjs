"use strict";

const fs = require("node:fs");
const path = require("node:path");
const {
  ALL_MINIGAME_PLATFORMS,
  getMiniGamePlatformSpec,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");

const EXPORT_PROFILES_SCHEMA = "godottsx-export-profiles-v1";
const EXPORT_PROFILES_REL_PATH = ".godottsx/export-profiles.json";

function resolveExportProfilesPath(projectDir) {
  return path.join(path.resolve(projectDir), ".godottsx", "export-profiles.json");
}

function readOptionalMiniGameSeed(projectDir) {
  const mgPath = path.join(path.resolve(projectDir), "godottsx.minigame.json");
  if (!fs.existsSync(mgPath)) return null;
  try {
    return JSON.parse(fs.readFileSync(mgPath, "utf8"));
  } catch {
    return null;
  }
}

function createDefaultExportProfiles(projectDir) {
  const seed = readOptionalMiniGameSeed(projectDir);
  const sanitizedSuffix = String((seed && seed.projectId) || path.basename(path.resolve(projectDir)) || "game")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "") || "game";
  const baseVersionName = String((seed && seed.versionName) || "1.0.0");
  const baseVersionCode = Number((seed && seed.versionCode) || 1) || 1;
  const baseOrientation =
    String((seed && seed.orientation) || "landscape").toLowerCase() === "portrait"
      ? "portrait"
      : "landscape";

  const minigames = {};
  for (const id of ALL_MINIGAME_PLATFORMS) {
    const spec = getMiniGamePlatformSpec(id);
    const seedPlat = (seed && seed.platforms && seed.platforms[id]) || {};
    const platOrient =
      String(seedPlat.orientation || baseOrientation).toLowerCase() === "portrait"
        ? "portrait"
        : "landscape";
    minigames[id] = {
      appId: String(seedPlat.appId !== undefined ? seedPlat.appId : spec.defaultAppId || ""),
      packageName: String(seedPlat.packageName || `com.godottsx.${sanitizedSuffix}`),
      orientation: platOrient,
      versionName: String(seedPlat.versionName || baseVersionName),
      versionCode: Number(seedPlat.versionCode || baseVersionCode) || 1,
      outDir: String(seedPlat.outputDir || ""),
      pckMode: seedPlat.remoteAssetBaseUrl || (seed && seed.remoteAssetBaseUrl) ? "remote" : "local",
      remoteUrl: String(seedPlat.remoteAssetBaseUrl || (seed && seed.remoteAssetBaseUrl) || ""),
      signingMode: String(seedPlat.signingMode || "debug") === "release" ? "release" : "debug",
      releaseCertPath: String(seedPlat.releaseCertPath || ""),
      releaseKeyPath: String(seedPlat.releaseKeyPath || ""),
      devtoolsPath: "",
    };
  }

  return {
    schema: EXPORT_PROFILES_SCHEMA,
    selectedTargetId: "windows",
    bindingProfile: "compact",
    batchScope: "all",
    windows: {
      outDir: "",
      protectRelease: true,
      gdclassAot: false,
      trimBindings: false,
    },
    macos: {
      outDir: "",
      arch: "universal",
      appName: "",
    },
    linux: {
      outDir: "",
      arch: "x86_64",
      appName: "",
    },
    android: {
      outDir: "",
      archs: "arm64",
      gdclassAot: false,
      trimBindings: false,
    },
    ios: {
      outDir: "",
    },
    ohos: {
      bundleName: `com.godottsx.${sanitizedSuffix.replace(/_/g, "") || "game"}`,
      archs: "arm64-v8a",
      outDir: "",
      appGalleryStrict: true,
      devtoolsPath: "",
    },
    webH5: {
      channel: "standard",
      compression: "br-gz",
      scaleMode: "responsive",
      orientation: "auto",
      maxDpr: 2.0,
      outDir: "",
      buildZip: false,
      title: "",
    },
    hotupdate: {
      version: "1.0.1",
      target: "minigame",
    },
    minigames,
  };
}

function deepMergeProfiles(defaults, loaded) {
  if (!loaded || typeof loaded !== "object" || Array.isArray(loaded)) {
    return defaults;
  }
  const merged = {
    ...defaults,
    selectedTargetId:
      typeof loaded.selectedTargetId === "string" && loaded.selectedTargetId.trim()
        ? loaded.selectedTargetId.trim()
        : defaults.selectedTargetId,
    bindingProfile: loaded.bindingProfile === "speed" ? "speed" : "compact",
    batchScope: loaded.batchScope === "domestic-extended" ? "domestic-extended" : "all",
    windows: { ...defaults.windows, ...(loaded.windows && typeof loaded.windows === "object" ? loaded.windows : {}) },
    macos: { ...defaults.macos, ...(loaded.macos && typeof loaded.macos === "object" ? loaded.macos : {}) },
    linux: { ...defaults.linux, ...(loaded.linux && typeof loaded.linux === "object" ? loaded.linux : {}) },
    android: { ...defaults.android, ...(loaded.android && typeof loaded.android === "object" ? loaded.android : {}) },
    ios: { ...defaults.ios, ...(loaded.ios && typeof loaded.ios === "object" ? loaded.ios : {}) },
    ohos: { ...defaults.ohos, ...(loaded.ohos && typeof loaded.ohos === "object" ? loaded.ohos : {}) },
    webH5: { ...defaults.webH5, ...(loaded.webH5 && typeof loaded.webH5 === "object" ? loaded.webH5 : {}) },
    hotupdate: {
      ...defaults.hotupdate,
      ...(loaded.hotupdate && typeof loaded.hotupdate === "object" ? loaded.hotupdate : {}),
    },
    minigames: { ...defaults.minigames },
  };
  if (loaded.minigames && typeof loaded.minigames === "object") {
    for (const id of ALL_MINIGAME_PLATFORMS) {
      if (loaded.minigames[id] && typeof loaded.minigames[id] === "object") {
        merged.minigames[id] = {
          ...defaults.minigames[id],
          ...loaded.minigames[id],
        };
      }
    }
  }
  merged.schema = EXPORT_PROFILES_SCHEMA;
  return merged;
}

function loadProjectExportProfiles(projectDir) {
  const defaults = createDefaultExportProfiles(projectDir);
  const filePath = resolveExportProfilesPath(projectDir);
  if (!fs.existsSync(filePath)) {
    return { exists: false, filePath, profiles: defaults };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, "utf8"));
    return {
      exists: true,
      filePath,
      profiles: deepMergeProfiles(defaults, parsed),
    };
  } catch {
    return { exists: false, filePath, profiles: defaults };
  }
}

function saveProjectExportProfiles(projectDir, partialOrFullProfiles) {
  const current = loadProjectExportProfiles(projectDir).profiles;
  const merged = deepMergeProfiles(current, partialOrFullProfiles);
  const filePath = resolveExportProfilesPath(projectDir);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(merged, null, 2) + "\n", "utf8");
  return { ok: true, filePath, profiles: merged };
}

module.exports = {
  EXPORT_PROFILES_SCHEMA,
  EXPORT_PROFILES_REL_PATH,
  resolveExportProfilesPath,
  createDefaultExportProfiles,
  loadProjectExportProfiles,
  saveProjectExportProfiles,
};
