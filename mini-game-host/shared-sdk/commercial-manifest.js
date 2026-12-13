"use strict";

const FINAL_COMMERCIAL_BLOCKERS = Object.freeze([]);

function createCommercialManifest(options) {
  const runtimeBackend = options.runtimeBackend || {};
  const tsBundle = options.tsBundle || {};
  const godot = options.godot || {};
  const renderStrategy = normalizeRenderStrategy(options.renderStrategy);
  const dispatcher = normalizeGodotDispatcher(options.dispatcher || godot.dispatcher);
  return {
    schemaVersion: 1,
    platform: String(options.platform || ""),
    project: normalizeProject(options.project),
    commercialProbe: normalizeCommercialProbe(options.commercialProbe),
    webExportMetadataSha256: options.webExportMetadataSha256 || "",
    tsBundleSha256: options.tsBundleSha256 || tsBundle.digest || "",
    runtimeBackend: {
      kind: runtimeBackend.kind,
      engine: runtimeBackend.engine,
      embeddedJsEngineIncluded: runtimeBackend.embeddedJsEngineIncluded === true,
    },
    typescript: {
      businessOwner: options.scriptBusinessOwner || "",
      tsBundleDigest: tsBundle.digest || "",
      scriptSlotsIncluded: options.scriptSlotsIncluded === true,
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
  };
}

function validateCommercialManifest(manifest) {
  assert(manifest && typeof manifest === "object", "commercialManifest 必须是对象。");
  assert(manifest.schemaVersion === 1, "commercialManifest.schemaVersion 必须为 1。");
  const SUPPORTED_PLATFORMS = [
    "wechat",
    "douyin",
    "qq",
    "alipay",
    "taobao",
    "meituan",
    "bilibili",
    "kuaishou",
    "huawei",
    "oppo",
    "vivo",
    "xiaomi",
    "honor",
  ];
  assert(SUPPORTED_PLATFORMS.includes(manifest.platform), "commercialManifest.platform 不受支持。");
  assertValidProject(manifest.project);
  assertValidCommercialProbe(manifest.commercialProbe);
  assert(/^[a-f0-9]{64}$/.test(manifest.webExportMetadataSha256 || ""), "commercialManifest Web 导出 metadata SHA-256 无效。");
  assert(/^[a-f0-9]{64}$/.test(manifest.tsBundleSha256 || ""), "commercialManifest TS bundle SHA-256 无效。");
  assert(manifest.runtimeBackend?.kind === "minigame-host", "commercialManifest 运行时 kind 必须为 minigame-host。");
  assert(
    SUPPORTED_PLATFORMS.map(item => `${item}-jsvm`).includes(manifest.runtimeBackend?.engine) &&
      manifest.runtimeBackend?.engine === `${manifest.platform}-jsvm`,
    "commercialManifest 运行时引擎不受支持。",
  );
  assert(
    manifest.runtimeBackend.embeddedJsEngineIncluded === false,
    "commercialManifest 小游戏宿主不得包含内嵌 JS 引擎。",
  );
  assert(manifest.typescript?.businessOwner === "typescript", "commercialManifest 必须声明 TypeScript 业务所有权。");
  assert(/^[a-f0-9]{64}$/.test(manifest.typescript?.tsBundleDigest || ""), "commercialManifest TS bundle 摘要无效。");
  assert(manifest.tsBundleSha256 === manifest.typescript.tsBundleDigest, "commercialManifest TS bundle SHA-256 必须与 TypeScript 摘要一致。");
  assert(manifest.typescript.scriptSlotsIncluded === true, "commercialManifest 缺少已校验的脚本槽证据。");
  assert(/^res:\/\/.+\.tscn$/.test(manifest.godot?.mainScene || ""), "commercialManifest Godot 主场景无效。");
  assert(/^godot\/.+/.test(manifest.godot?.mainPack || ""), "commercialManifest Godot 主包路径无效。");
  assert(manifest.godot.dispatcher?.backend === "web-wasm-typed-abi", "commercialManifest Godot 调度器必须使用 web-wasm-typed-abi。");
  assert(
    manifest.godot.dispatcher.contract === "godottsx-typed-abi-v2",
    "commercialManifest Godot 调度器契约无效。",
  );
  assert(
    manifest.godot.dispatcher.owner === "godot-web-wasm",
    "commercialManifest Godot 调度器所有者必须为 godot-web-wasm。",
  );
  assertValidDispatcherArtifact(manifest.godot.dispatcher.artifact);
  assertValidDispatcherSourceAudit(manifest);
  assert(
    manifest.webExportMetadataSha256 === manifest.godot.dispatcher.sourceAudit.webExportMetadataSha256,
    "commercialManifest Web 导出 metadata SHA-256 必须与调度器 provenance 一致。",
  );
  assert(manifest.renderStrategy?.mode === "godot-webgl-direct", "commercialManifest 渲染策略必须为 godot-webgl-direct。");
  assert(manifest.renderStrategy.godotRendererExpected === true, "commercialManifest 必须要求 Godot 渲染器。");
  assert(
    manifest.renderStrategy.hostVisualBusinessLogicForbidden === true,
    "commercialManifest 必须禁止宿主视觉业务逻辑。",
  );
  assert(
    manifest.packageBoundary?.noGameBusinessLogicInHost === true,
    "commercialManifest 必须禁止宿主持有游戏业务逻辑。",
  );
  assert(
    manifest.packageBoundary.noFallbackAsCommercialResult === true,
    "commercialManifest 必须禁止将回退结果作为商业结果。",
  );
  assert(
    !hasOwn(manifest, "currentPlatformCommercialBaselineClosed") &&
      !hasOwn(manifest, "finalCommercialClosed") &&
      !hasOwn(manifest, "finalBlockers"),
    "commercialManifest 包清单不得声明当前平台或最终商业闭合；闭合结论只能由最终证据聚合门禁产生。",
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
    backend: source.backend || "web-wasm-typed-abi",
    contract: source.contract || "godottsx-typed-abi-v2",
    owner: source.owner || "godot-web-wasm",
    artifact: normalizeDispatcherArtifact(source.artifact),
    sourceAudit: normalizeDispatcherSourceAudit(source.sourceAudit),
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
    dispatcherContract: sourceAudit.dispatcherContract || "",
  };
}

function assertValidDispatcherArtifact(artifact) {
  assert(artifact && typeof artifact === "object", "commercialManifest Godot dispatcher artifact 是必需证据。");
  assert(
    artifact.target === "godot/godottsx_runtime.wasm" || artifact.target === "godot/index.wasm",
    "commercialManifest Godot dispatcher artifact target 必须是 godot/godottsx_runtime.wasm 或 godot/index.wasm。",
  );
  assert(/^[a-f0-9]{64}$/.test(artifact.sha256 || ""), "commercialManifest Godot dispatcher artifact sha256 无效。");
  assert(Number.isFinite(artifact.size) && artifact.size > 0, "commercialManifest Godot dispatcher artifact size 无效。");
  if (artifact.compressedTarget == null) {
    assert(artifact.compressedSha256 == null, "commercialManifest Godot dispatcher artifact compressedSha256 必须为 null。");
    assert(artifact.compressedSize == null, "commercialManifest Godot dispatcher artifact compressedSize 必须为 null。");
    return;
  }
  const expectedCompressedTarget = `${artifact.target}.br`;
  assert(
    artifact.compressedTarget === expectedCompressedTarget,
    `commercialManifest Godot dispatcher artifact compressedTarget 必须是 ${expectedCompressedTarget}。`,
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
  assert(audit && typeof audit === "object", "commercialManifest 必须提供 Godot 调度器 sourceAudit。");
  assert(audit.schemaVersion === 1, "commercialManifest Godot 调度器 sourceAudit.schemaVersion 必须为 1。");
  const expectedGeneratedBy = `tools/package-${manifest.platform}-minigame/package-${manifest.platform}-minigame.cjs`;
  assert(
    audit.generatedBy === expectedGeneratedBy,
    `commercialManifest Godot 调度器 sourceAudit.generatedBy 必须为 ${expectedGeneratedBy}。`,
  );
  assert(/^[a-f0-9]{40}$/.test(audit.sourceCommit || ""), "commercialManifest Godot 调度器 sourceAudit.sourceCommit 无效。");
  assert(
    audit.artifactTarget === dispatcher.artifact.target,
    "commercialManifest Godot 调度器 sourceAudit 的产物目标必须与调度器产物一致。",
  );
  assert(
    audit.artifactSha256 === dispatcher.artifact.sha256,
    "commercialManifest Godot 调度器 sourceAudit 的 artifactSha256 必须与调度器产物一致。",
  );
  assert(
    audit.artifactBytes === dispatcher.artifact.size,
    "commercialManifest Godot 调度器 sourceAudit 的 artifactBytes 必须与调度器产物一致。",
  );
  assert(
    isPortableWebExportMetadataSource(audit.webExportMetadataSource),
    "commercialManifest Godot 调度器 sourceAudit 的 Web 导出元数据来源无效。",
  );
  assert(
    audit.webExportMetadataTarget === "godot/godottsx.web-export.json",
    "commercialManifest Godot 调度器 sourceAudit 的 Web 导出元数据目标无效。",
  );
  assert(
    /^[a-f0-9]{64}$/.test(audit.webExportMetadataSha256 || ""),
    "commercialManifest Godot 调度器 sourceAudit 的 Web 导出元数据 sha256 无效。",
  );
  assert(/^godot\/.+/.test(audit.mainPackTarget || ""), "commercialManifest Godot 调度器 sourceAudit 的主包目标无效。");
  assert(/^[a-f0-9]{64}$/.test(audit.mainPackSha256 || ""), "commercialManifest Godot 调度器 sourceAudit 的主包 sha256 无效。");
  assert(
    Number.isFinite(audit.mainPackBytes) && audit.mainPackBytes > 0,
    "commercialManifest Godot 调度器 sourceAudit 的主包字节数无效。",
  );
  assert(
    ["local", "remote"].includes(audit.mainPackPackaging),
    "commercialManifest Godot 调度器 sourceAudit 的主包打包方式无效。",
  );
  assert(
    audit.tsBundleDigest === manifest.typescript.tsBundleDigest,
    "commercialManifest Godot 调度器 sourceAudit 的 TS bundle 摘要必须与清单一致。",
  );
  assert(
    audit.dispatcherBackend === "web-wasm-typed-abi",
    "commercialManifest Godot 调度器 sourceAudit 的 dispatcherBackend 必须为 web-wasm-typed-abi。",
  );
  assert(audit.dispatcherContract === "godottsx-typed-abi-v2", "commercialManifest Godot 调度器 sourceAudit 契约必须为 typed ABI v2。");
}

function normalizeProject(project) {
  const source = project || {};
  return {
    id: source.id || "",
    configSha256: source.configSha256 || "",
    mainScene: source.mainScene || "",
  };
}

function normalizeCommercialProbe(commercialProbe) {
  const source = commercialProbe || {};
  return {
    probeId: source.probeId || "",
    event: source.event || "",
    handler: source.handler || "",
    targetType: source.targetType || "",
    expectedResult: source.expectedResult || "",
  };
}

function assertValidProject(project) {
  assert(/^[A-Za-z0-9][A-Za-z0-9._-]{2,127}$/.test(project?.id || ""), "commercialManifest project.id 无效。");
  assert(/^[a-f0-9]{64}$/.test(project?.configSha256 || ""), "commercialManifest project.configSha256 无效。");
  assert(/^res:\/\/.+\.(?:tscn|scn)$/.test(project?.mainScene || ""), "commercialManifest project.mainScene 无效。");
}

function assertValidCommercialProbe(commercialProbe) {
  assert(commercialProbe && typeof commercialProbe === "object", "commercialManifest commercialProbe 必须是对象。");
  for (const field of ["probeId", "event", "handler", "targetType", "expectedResult"]) {
    const value = commercialProbe[field];
    assert(
      typeof value === "string" && value.length > 0 && value === value.trim() && !/[\s=]/.test(value),
      `commercialManifest commercialProbe.${field} 无效。`,
    );
  }
}

function isPortableWebExportMetadataSource(value) {
  if (typeof value !== "string" || !value || value.includes("\\") || value.startsWith("/")) {
    return false;
  }
  const segments = value.split("/");
  if (segments.length < 2 || segments.some(segment => !segment || segment === "." || segment === "..")) {
    return false;
  }
  return segments[segments.length - 1] === "godottsx.web-export.json";
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

function hasOwn(value, key) {
  return Object.prototype.hasOwnProperty.call(value, key);
}

module.exports = {
  FINAL_COMMERCIAL_BLOCKERS,
  createCommercialManifest,
  validateCommercialManifest,
};
