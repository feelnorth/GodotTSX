"use strict";

const FINAL_COMMERCIAL_BLOCKERS = Object.freeze([
  "native-jsc-target-evidence",
  "native-target-platform-evidence",
  "ios-device-validation-required",
  "macos-runner-validation-required",
]);
const REQUIRED_WEB_PAPI_DISPATCH_SMOKE = Object.freeze({
  op: "papi.node.get",
  target: "BasketballController",
  dispatcherBackend: "web-wasm-cpp",
  result: "ok",
});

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
  assertValidDispatcherArtifact(manifest.godot.dispatcher.artifact);
  assertValidDispatcherSourceAudit(manifest);
  assert(
    manifest.godot.dispatcher.requiredSmoke &&
      manifest.godot.dispatcher.requiredSmoke.op === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.op &&
      manifest.godot.dispatcher.requiredSmoke.target === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.target &&
      manifest.godot.dispatcher.requiredSmoke.dispatcherBackend === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.dispatcherBackend &&
      manifest.godot.dispatcher.requiredSmoke.result === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.result,
    "commercialManifest Godot dispatcher smoke must prove papi.node.get through web-wasm-cpp.",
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
    artifact: normalizeDispatcherArtifact(source.artifact),
    sourceAudit: normalizeDispatcherSourceAudit(source.sourceAudit),
    requiredSmoke: normalizeRequiredSmoke(source.requiredSmoke),
  };
}

function normalizeDispatcherArtifact(artifact) {
  if (!artifact || typeof artifact !== "object") {
    return undefined;
  }
  return {
    target: artifact.target || "",
    sha256: artifact.sha256 || "",
    size: Number(artifact.size || 0),
    compressedTarget: artifact.compressedTarget || null,
    compressedSha256: artifact.compressedSha256 || null,
    compressedSize: artifact.compressedSize == null ? null : Number(artifact.compressedSize || 0),
  };
}

function normalizeRequiredSmoke(requiredSmoke) {
  const source = requiredSmoke || {};
  return {
    op: source.op || REQUIRED_WEB_PAPI_DISPATCH_SMOKE.op,
    target: source.target || REQUIRED_WEB_PAPI_DISPATCH_SMOKE.target,
    dispatcherBackend: source.dispatcherBackend || REQUIRED_WEB_PAPI_DISPATCH_SMOKE.dispatcherBackend,
    result: source.result || REQUIRED_WEB_PAPI_DISPATCH_SMOKE.result,
  };
}

function normalizeDispatcherSourceAudit(sourceAudit) {
  if (!sourceAudit || typeof sourceAudit !== "object") {
    return undefined;
  }
  return {
    schemaVersion: Number(sourceAudit.schemaVersion || 0),
    generatedBy: sourceAudit.generatedBy || "",
    sourceCommit: sourceAudit.sourceCommit || "",
    artifactTarget: sourceAudit.artifactTarget || "",
    artifactSha256: sourceAudit.artifactSha256 || "",
    artifactBytes: Number(sourceAudit.artifactBytes || 0),
    webExportMetadataSource: sourceAudit.webExportMetadataSource || "",
    webExportMetadataTarget: sourceAudit.webExportMetadataTarget || "",
    webExportMetadataSha256: sourceAudit.webExportMetadataSha256 || "",
    mainPackTarget: sourceAudit.mainPackTarget || "",
    mainPackSha256: sourceAudit.mainPackSha256 || "",
    mainPackBytes: Number(sourceAudit.mainPackBytes || 0),
    mainPackPackaging: sourceAudit.mainPackPackaging || "",
    tsBundleDigest: sourceAudit.tsBundleDigest || "",
    dispatcherBackend: sourceAudit.dispatcherBackend || "",
    requiredSmoke: normalizeRequiredSmoke(sourceAudit.requiredSmoke),
  };
}

function assertValidDispatcherArtifact(artifact) {
  assert(artifact && typeof artifact === "object", "commercialManifest Godot dispatcher artifact 是必需证据。");
  assert(
    artifact.target === "godot/jsbradge_runtime.wasm",
    "commercialManifest Godot dispatcher artifact target 必须是 godot/jsbradge_runtime.wasm。",
  );
  assert(/^[a-f0-9]{64}$/.test(artifact.sha256 || ""), "commercialManifest Godot dispatcher artifact sha256 无效。");
  assert(Number.isFinite(artifact.size) && artifact.size > 0, "commercialManifest Godot dispatcher artifact size 无效。");
  if (artifact.compressedTarget == null) {
    assert(artifact.compressedSha256 == null, "commercialManifest Godot dispatcher artifact compressedSha256 必须为 null。");
    assert(artifact.compressedSize == null, "commercialManifest Godot dispatcher artifact compressedSize 必须为 null。");
    return;
  }
  assert(
    artifact.compressedTarget === "godot/jsbradge_runtime.wasm.br",
    "commercialManifest Godot dispatcher artifact compressedTarget 必须是 godot/jsbradge_runtime.wasm.br。",
  );
  assert(
    /^[a-f0-9]{64}$/.test(artifact.compressedSha256 || ""),
    "commercialManifest Godot dispatcher artifact compressedSha256 无效。",
  );
  assert(
    Number.isFinite(artifact.compressedSize) && artifact.compressedSize > 0,
    "commercialManifest Godot dispatcher artifact compressedSize 无效。",
  );
}

function assertValidDispatcherSourceAudit(manifest) {
  const dispatcher = manifest.godot.dispatcher || {};
  const audit = dispatcher.sourceAudit;
  assert(audit && typeof audit === "object", "commercialManifest Godot dispatcher sourceAudit must be provided.");
  assert(audit.schemaVersion === 1, "commercialManifest Godot dispatcher sourceAudit.schemaVersion must be 1.");
  const expectedGeneratedBy = `tools/package-${manifest.platform}-minigame/package-${manifest.platform}-minigame.cjs`;
  assert(
    audit.generatedBy === expectedGeneratedBy,
    `commercialManifest Godot dispatcher sourceAudit.generatedBy must be ${expectedGeneratedBy}.`,
  );
  assert(/^[a-f0-9]{40}$/.test(audit.sourceCommit || ""), "commercialManifest Godot dispatcher sourceAudit.sourceCommit is invalid.");
  assert(
    audit.artifactTarget === dispatcher.artifact.target,
    "commercialManifest Godot dispatcher sourceAudit artifact target must match dispatcher artifact.",
  );
  assert(
    audit.artifactSha256 === dispatcher.artifact.sha256,
    "commercialManifest Godot dispatcher sourceAudit artifactSha256 must match dispatcher artifact.",
  );
  assert(
    audit.artifactBytes === dispatcher.artifact.size,
    "commercialManifest Godot dispatcher sourceAudit artifactBytes must match dispatcher artifact.",
  );
  assert(
    audit.webExportMetadataSource === "godot-js-bridge-demo/build/web/jsbradge.web-export.json",
    "commercialManifest Godot dispatcher sourceAudit web export metadata source is invalid.",
  );
  assert(
    audit.webExportMetadataTarget === "godot/jsbradge.web-export.json",
    "commercialManifest Godot dispatcher sourceAudit web export metadata target is invalid.",
  );
  assert(
    /^[a-f0-9]{64}$/.test(audit.webExportMetadataSha256 || ""),
    "commercialManifest Godot dispatcher sourceAudit web export metadata sha256 is invalid.",
  );
  assert(/^godot\/.+/.test(audit.mainPackTarget || ""), "commercialManifest Godot dispatcher sourceAudit main pack target is invalid.");
  assert(/^[a-f0-9]{64}$/.test(audit.mainPackSha256 || ""), "commercialManifest Godot dispatcher sourceAudit main pack sha256 is invalid.");
  assert(
    Number.isFinite(audit.mainPackBytes) && audit.mainPackBytes > 0,
    "commercialManifest Godot dispatcher sourceAudit main pack bytes is invalid.",
  );
  assert(
    ["local", "remote"].includes(audit.mainPackPackaging),
    "commercialManifest Godot dispatcher sourceAudit main pack packaging is invalid.",
  );
  assert(
    audit.tsBundleDigest === manifest.typescript.tsBundleDigest,
    "commercialManifest Godot dispatcher sourceAudit TS bundle digest must match manifest TypeScript digest.",
  );
  assert(
    audit.dispatcherBackend === "web-wasm-cpp",
    "commercialManifest Godot dispatcher sourceAudit dispatcherBackend must be web-wasm-cpp.",
  );
  assert(
    audit.requiredSmoke &&
      audit.requiredSmoke.op === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.op &&
      audit.requiredSmoke.target === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.target &&
      audit.requiredSmoke.dispatcherBackend === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.dispatcherBackend &&
      audit.requiredSmoke.result === REQUIRED_WEB_PAPI_DISPATCH_SMOKE.result,
    "commercialManifest Godot dispatcher sourceAudit requiredSmoke must prove papi.node.get through web-wasm-cpp.",
  );
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

module.exports = {
  FINAL_COMMERCIAL_BLOCKERS,
  REQUIRED_WEB_PAPI_DISPATCH_SMOKE,
  createCommercialManifest,
  validateCommercialManifest,
};
