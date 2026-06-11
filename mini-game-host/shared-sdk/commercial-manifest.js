"use strict";

const FINAL_COMMERCIAL_BLOCKERS = Object.freeze([
  "ios-device-validation-required",
  "macos-runner-validation-required",
]);

function createCommercialManifest(options) {
  const runtimeBackend = options.runtimeBackend || {};
  const tsBundle = options.tsBundle || {};
  const godot = options.godot || {};
  const renderStrategy = normalizeRenderStrategy(options.renderStrategy);
  const dispatcher = normalizeGodotDispatcher(options.dispatcher || godot.dispatcher);
  return {
    schemaVersion: 1,
    platform: String(options.platform || ""),
    runtimeBackend: {
      kind: runtimeBackend.kind,
      engine: runtimeBackend.engine,
      embeddedJsEngineIncluded: runtimeBackend.embeddedJsEngineIncluded === true,
    },
    typescript: {
      businessOwner: options.scriptBusinessOwner || "",
      tsBundleDigest: tsBundle.digest || "",
      scriptSlotsIncluded: true,
    },
    godot: {
      mainScene: godot.mainScene || "",
      mainPack: godot.mainPack || "",
      dispatcher,
    },
    renderStrategy: {
      mode: renderStrategy.mode,
      godotRendererExpected: true,
      hostVisualBusinessLogicForbidden: true,
    },
    packageBoundary: {
      noGameBusinessLogicInHost: true,
      noFallbackAsCommercialResult: true,
      platformPrivateFieldsAllowed: true,
    },
    currentPlatformCommercialBaselineClosed: options.currentPlatformCommercialBaselineClosed !== false,
    finalCommercialClosed: false,
    finalBlockers: [...FINAL_COMMERCIAL_BLOCKERS],
  };
}

function validateCommercialManifest(manifest) {
  assert(manifest && typeof manifest === "object", "commercialManifest must be an object.");
  assert(manifest.schemaVersion === 1, "commercialManifest.schemaVersion must be 1.");
  assert(["wechat", "douyin"].includes(manifest.platform), "commercialManifest.platform is unsupported.");
  assert(manifest.runtimeBackend?.kind === "minigame-host", "commercialManifest runtime kind must be minigame-host.");
  assert(
    ["wechat-jsvm", "douyin-jsvm"].includes(manifest.runtimeBackend?.engine),
    "commercialManifest runtime engine is unsupported.",
  );
  assert(
    manifest.runtimeBackend.embeddedJsEngineIncluded === false,
    "commercialManifest must not include embedded JS engine for mini-game hosts.",
  );
  assert(manifest.typescript?.businessOwner === "typescript", "commercialManifest TypeScript owner is required.");
  assert(/^[a-f0-9]{64}$/.test(manifest.typescript?.tsBundleDigest || ""), "commercialManifest TS bundle digest is invalid.");
  assert(manifest.typescript.scriptSlotsIncluded === true, "commercialManifest script slots must be included.");
  assert(/^res:\/\/.+\.tscn$/.test(manifest.godot?.mainScene || ""), "commercialManifest Godot mainScene is invalid.");
  assert(/^godot\/.+/.test(manifest.godot?.mainPack || ""), "commercialManifest Godot mainPack is invalid.");
  assert(manifest.godot.dispatcher?.backend === "web-wasm-cpp", "commercialManifest Godot dispatcher must be web-wasm-cpp.");
  assert(
    manifest.godot.dispatcher.contract === "jsbradge-papi-dispatch-v1",
    "commercialManifest Godot dispatcher contract is invalid.",
  );
  assert(
    manifest.godot.dispatcher.owner === "godot-web-wasm",
    "commercialManifest Godot dispatcher owner must be godot-web-wasm.",
  );
  assert(
    manifest.godot.dispatcher.gdscriptSemanticFallbackAllowed === false,
    "commercialManifest Godot dispatcher must forbid GDScript semantic fallback.",
  );
  assert(manifest.renderStrategy?.mode === "godot-webgl-direct", "commercialManifest render strategy must be godot-webgl-direct.");
  assert(manifest.renderStrategy.godotRendererExpected === true, "commercialManifest must expect Godot renderer.");
  assert(
    manifest.renderStrategy.hostVisualBusinessLogicForbidden === true,
    "commercialManifest must forbid host visual business logic.",
  );
  assert(
    manifest.packageBoundary?.noGameBusinessLogicInHost === true,
    "commercialManifest must forbid host-owned game business logic.",
  );
  assert(
    manifest.packageBoundary.noFallbackAsCommercialResult === true,
    "commercialManifest must forbid fallback as commercial result.",
  );
  assert(
    manifest.currentPlatformCommercialBaselineClosed === true,
    "commercialManifest current platform baseline must be closed.",
  );
  assert(manifest.finalCommercialClosed === false, "commercialManifest finalCommercialClosed must remain false.");
  assert(
    Array.isArray(manifest.finalBlockers) &&
      manifest.finalBlockers.length === FINAL_COMMERCIAL_BLOCKERS.length &&
      FINAL_COMMERCIAL_BLOCKERS.every((blocker, index) => manifest.finalBlockers[index] === blocker),
    "commercialManifest must keep final blocker evidence.",
  );
  return true;
}

function normalizeRenderStrategy(renderStrategy) {
  if (typeof renderStrategy === "string") {
    return { mode: renderStrategy };
  }
  return renderStrategy || {};
}

function normalizeGodotDispatcher(dispatcher) {
  const source = dispatcher || {};
  return {
    backend: source.backend || "web-wasm-cpp",
    contract: source.contract || "jsbradge-papi-dispatch-v1",
    owner: source.owner || "godot-web-wasm",
    gdscriptSemanticFallbackAllowed: source.gdscriptSemanticFallbackAllowed === true,
  };
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

module.exports = {
  FINAL_COMMERCIAL_BLOCKERS,
  createCommercialManifest,
  validateCommercialManifest,
};
