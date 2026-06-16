#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const { FINAL_COMMERCIAL_BLOCKERS } = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");
const {
  renderGodotSdkSection,
  writeWechatCommercialReleaseReport,
} = require("../tools/wechat-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const manifestPath = path.join(packageDir, "jsbradge.package.json");
const controlledRemoteOutputDir = path.join(root, ".generated-checks", "wechat-commercial-release", "remote-assets");
const controlledRemoteAssetBaseUrl = "http://127.0.0.1:8999/generated-checks/wechat-commercial-release/remote-assets";
const preservedPackageDir = path.join(root, ".generated-checks", "wechat-commercial-release", "preserved-wechatgame");
const hadManualPackage = fs.existsSync(packageDir);
const commercialEnv = {
  ...createControlledProcessEnv(process.env),
  JSBRADGE_WECHAT_PROFILE: "basketball",
  JSBRADGE_GODOT_MAIN_SCENE: "res://scenes/basketball/basketball_demo_web.tscn",
  WECHAT_MINIGAME_RELEASE_PROFILE: "commercial",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL: controlledRemoteAssetBaseUrl,
  WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR: controlledRemoteOutputDir,
};

preserveManualPackage();
process.on("exit", restoreManualPackage);

ensureCommercialPackage();

assert.ok(fs.existsSync(manifestPath), "Missing package manifest.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.releaseProfile, commercialEnv.WECHAT_MINIGAME_RELEASE_PROFILE);
assert.ok(manifest.generatedAt);
assert.ok(manifest.renderStrategy);
assert.strictEqual(manifest.renderStrategy, "godot-webgl-direct");
assert.notEqual(manifest.renderStrategy, "headless-canvas-validation");
assert.notEqual(manifest.renderStrategy, "validation-only");
assert.ok(manifest.assetSummary && manifest.assetSummary.total === manifest.assets.length);
assert.ok(Array.isArray(manifest.assets));
assert.ok(manifest.assets.every(asset => asset.sha256 && /^[a-f0-9]{64}$/.test(asset.sha256)));
assert.ok(manifest.assets.every(asset => asset.size >= 0));
assert.ok(manifest.assets.every(asset => asset.contentType && asset.cacheKey));
assert.ok(manifest.assets.some(asset => asset.packaging === "remote"));
assert.ok(manifest.godotSdk && manifest.godotSdk.entry === "godot-sdk/index.js");
assert.ok(manifest.godotSdk.stageB && manifest.godotSdk.stageB.coreApi === true);
assert.ok(manifest.godotSdk.stageB.groups.includes("keyboard"));
assert.ok(manifest.godotSdk.stageB.groups.includes("openData"));
assert.ok(manifest.godotSdk.stageC && manifest.godotSdk.stageC.mediaResource === true);
assert.ok(manifest.godotSdk.stageC.groups.includes("fileInfo"));
assert.ok(manifest.godotSdk.stageC.groups.includes("videoDecoder"));
assert.ok(manifest.godotSdk.stageD && manifest.godotSdk.stageD.platformExtensions === true);
assert.ok(manifest.godotSdk.stageD.groups.includes("bluetooth"));
assert.ok(manifest.godotSdk.stageD.groups.includes("socket"));
assert.ok(manifest.godotSdk.stageE && manifest.godotSdk.stageE.commercialAcceptance === true);
assert.strictEqual(manifest.godotSdk.stageE.wxApiMethods, 303);
assert.strictEqual(manifest.godotSdk.stageE.wxApiMethodTableCovered, true);
assert.strictEqual(manifest.godotSdk.stageE.matrixCommercialClosed, true);
assert.strictEqual(manifest.godotSdk.stageE.matrixClosed, true);
assertCommercialBoundaryManifest(manifest);

const remoteOutputDir = path.resolve(commercialEnv.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR);
const remoteManifestPath = path.join(remoteOutputDir, "jsbradge.remote-assets.json");
assert.ok(fs.existsSync(remoteManifestPath), "Missing remote asset manifest.");
const remoteManifest = JSON.parse(fs.readFileSync(remoteManifestPath, "utf8"));
assert.equal(remoteManifest.releaseProfile, manifest.releaseProfile);
assert.strictEqual(remoteManifest.renderStrategy, "godot-webgl-direct");
assert.strictEqual(remoteManifest.godot && remoteManifest.godot.renderStrategy && remoteManifest.godot.renderStrategy.mode, "godot-webgl-direct");
assert.ok(Array.isArray(remoteManifest.assets) && remoteManifest.assets.length > 0);
assert.ok(remoteManifest.assets.every(asset => asset.sha256 && asset.size >= 0 && asset.contentType && asset.cacheKey));
assert.strictEqual(remoteManifest.remoteAssetBaseUrl, controlledRemoteAssetBaseUrl);
assert.strictEqual(path.resolve(remoteManifest.outputDir), controlledRemoteOutputDir);
assert.deepStrictEqual(
  comparableRemoteAssets(remoteManifest.assets),
  manifest.assets
    .filter(asset => asset.packaging === "remote")
    .map(asset => ({
      target: asset.target,
      remoteUrl: asset.remoteUrl,
      sha256: asset.sha256,
      size: asset.size,
      contentType: asset.contentType,
      cacheKey: asset.cacheKey,
    }))
    .sort((left, right) => left.target.localeCompare(right.target)),
  "Remote manifest must match the current package manifest remote assets.",
);

assertRejectsFallbackCommercialReport();

const reportManifest = {
  ...manifest,
  commercialRendererStatus: "renderer-closed",
  godot: {
    ...(manifest.godot || {}),
    renderStrategy: {
      ...((manifest.godot && manifest.godot.renderStrategy) || {}),
      rendererStatus: "renderer-closed",
    },
  },
};
const reportRemoteManifest = {
  ...remoteManifest,
  commercialRendererStatus: "renderer-closed",
  godot: {
    ...((remoteManifest && remoteManifest.godot) || {}),
    renderStrategy: {
      ...((remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy) || {}),
      rendererStatus: "renderer-closed",
    },
  },
};
const reportResult = writeWechatCommercialReleaseReport({ root, packageManifest: reportManifest, remoteManifest: reportRemoteManifest });
assert.ok(reportResult && reportResult.summaryPath, "Commercial release report should return a machine-readable summary path.");
assert.ok(fs.existsSync(reportResult.summaryPath), "Missing machine-readable commercial release summary.");
assert.deepStrictEqual(reportResult.report, JSON.parse(fs.readFileSync(reportResult.summaryPath, "utf8")));
assertStrictCommercialReleaseSummary(reportResult.report, "wechat");
const reportPath = path.join(root, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md");
assert.ok(fs.existsSync(reportPath), "Missing commercial release report.");
const report = fs.readFileSync(reportPath, "utf8");
assertNoMojibake("wechat commercial release report source", fs.readFileSync(path.join(root, "tools", "wechat-commercial-release", "report-commercial-release.cjs"), "utf8"));
assertNoMojibake("wechat commercial release report", report);
assert.match(report, /微信商业发布验收/);
assert.match(report, /远程资源/);
assert.match(report, /## Godot 微信小游戏商业 SDK/);
assert.ok(manifest.godotSdk && manifest.godotSdk.version, "Missing manifest Godot SDK version.");
assert.ok(report.includes(`SDK 版本：\`${manifest.godotSdk.version}\``));
assert.match(report, /入口：`godot-sdk\/index\.js`/);
assertReportIncludesSdkModule(report, "network");
assertReportIncludesSdkModule(report, "audio");
assertReportIncludesSdkModule(report, "media");
assertReportIncludesSdkModule(report, "fileInfo");
assertReportIncludesSdkModule(report, "font");
assert.match(report, /阶段 C 媒体与资源工程化/);
assert.match(report, /resourceTypes、fileInfo、cacheVerification/);
assert.match(report, /gameRecorder 与 videoDecoder 对象生命周期/);
assert.match(report, /阶段 D 微信扩展平台能力/);
assert.match(report, /广告、云能力、蓝牙、TCP\/UDP、传感器、游戏圈与 VoIP/);
assert.doesNotMatch(report, /阶段 E 微信商业级最终验收/);
assert.match(report, /阶段 E 微信平台 SDK\/API 验收/);
assert.match(report, /Renderer 状态/);
assert.match(report, /最终商业闭合：已闭合/);
assert.match(report, /Puerts WX 方法面：303 个入口/);
assert.match(report, /方法表覆盖：是/);
assert.match(report, /SDK\/API 商业闭合：是/);
assert.doesNotMatch(report, /SDK\/API 矩阵可闭合/);
assert.match(report, /能力矩阵/);
assertGodotSdkCapabilityRows(report);
assert.match(report, /阶段 B 商业核心 API/);
assert.match(report, /生命周期：已纳入 SDK 模块与回归/);
assert.match(report, /任务对象：request\/download\/upload 已纳入 task wrapper 回归/);
assert.match(report, /LogManager、RealtimeLogManager、UpdateManager/);
assert.match(report, /开放数据：postMessage、sharedCanvas、show\/hide 已纳入回归/);
assert.match(report, /仍未达到完整 Puerts 商业级/);
assert.match(report, /禁止微信侧业务重绘/);
assert.doesNotMatch(report, /canvas fallback|marker fallback/i);
assert.doesNotMatch(report, /wechat-canvas-visual-ready|marker fallback|marker-fallback|direct visual overlay|directVisual\w*Overlay/i);

const missingGodotSdkSection = renderGodotSdkSection({ godotSdk: {} }).join("\n");
assertNoMojibake("missing Godot SDK section", missingGodotSdkSection);
assert.match(missingGodotSdkSection, /SDK 版本：`未声明`/);
assert.match(missingGodotSdkSection, /入口：`未声明`/);
assert.ok(missingGodotSdkSection.includes("未声明"));
assert.match(missingGodotSdkSection, /- 未声明/);

const nonBooleanCapabilitySection = renderGodotSdkSection({
  godotSdk: {
    capabilities: {
      strictTrue: true,
      strictFalse: false,
      stringFalse: "false",
    },
  },
}).join("\n");
assertNoMojibake("non-boolean Godot SDK section", nonBooleanCapabilitySection);
assert.match(nonBooleanCapabilitySection, /\| strictTrue \| 已接入 \|/);
assert.match(nonBooleanCapabilitySection, /\| strictFalse \| 未接入 \|/);
assert.match(nonBooleanCapabilitySection, /\| stringFalse \| 未接入 \|/);
assert.doesNotMatch(nonBooleanCapabilitySection, /\| stringFalse \| 已接入 \|/);

console.log("WeChat commercial release regression passed.");

function assertNoMojibake(label, text) {
  assert.doesNotMatch(text, createVisibleMojibakePattern(), `${label} 不能包含可见乱码字符。`);
}

function ensureCommercialPackage() {
  fs.rmSync(controlledRemoteOutputDir, { recursive: true, force: true });
  runNodeScript("tests/run-godot-web-export.cjs", commercialEnv);
  runNodeScript("tools/package-wechat-minigame/package-wechat-minigame.cjs", commercialEnv);
  runNodeScript("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", commercialEnv);
}

function preserveManualPackage() {
  fs.rmSync(preservedPackageDir, { recursive: true, force: true });
  if (hadManualPackage) {
    fs.cpSync(packageDir, preservedPackageDir, { recursive: true });
  }
}

function restoreManualPackage() {
  try {
    fs.rmSync(packageDir, { recursive: true, force: true });
    if (hadManualPackage) {
      fs.cpSync(preservedPackageDir, packageDir, { recursive: true });
    }
    fs.rmSync(preservedPackageDir, { recursive: true, force: true });
  } catch (error) {
    process.stderr.write(`Failed to restore manual WeChat package after commercial release regression: ${error && error.stack ? error.stack : error}\n`);
  }
}

function assertCommercialBoundaryManifest(manifest) {
  const renderStrategy = manifest.godot && manifest.godot.renderStrategy;
  assert.ok(renderStrategy && typeof renderStrategy === "object", "Missing manifest.godot.renderStrategy.");
  assert.strictEqual(manifest.renderStrategy, "godot-webgl-direct");
  assert.strictEqual(renderStrategy.mode, "godot-webgl-direct");
  assert.notEqual(renderStrategy.mode, "headless-canvas-validation");
  assert.notEqual(renderStrategy.mode, "validation-only");
  assert.notEqual(renderStrategy.commercialReadiness, "validation-only");
  assert.strictEqual(renderStrategy.screenCanvasVisualFallback, false);
  assert.ok(
    !Array.isArray(renderStrategy.expectedRuntimeLogs) ||
      !renderStrategy.expectedRuntimeLogs.some(source => fallbackMarkerPattern().test(String(source || ""))),
    "Commercial release must not expect WeChat canvas visual fallback logs.",
  );
  assertNoFallbackMarkerValues(manifest);
}

function assertRejectsFallbackCommercialReport() {
  const developmentProfileManifest = {
    ...manifest,
    releaseProfile: "development",
  };
  assertReportRejected(
    "development-profile",
    developmentProfileManifest,
    remoteManifest,
    /commercial releaseProfile|非 commercial releaseProfile/,
    "Development package manifest must not produce a commercial release report.",
  );

  const validationOnlyRemoteManifest = {
    ...remoteManifest,
    releaseProfile: "validation-only",
  };
  assertReportRejected(
    "remote-validation-profile",
    manifest,
    validationOnlyRemoteManifest,
    /commercial remote releaseProfile|validation-only/,
    "Validation-only remote manifest must not produce a commercial release report.",
  );

  const missingReleaseProfileRemoteManifest = { ...remoteManifest };
  delete missingReleaseProfileRemoteManifest.releaseProfile;
  assertReportRejected(
    "remote-missing-release-profile",
    manifest,
    missingReleaseProfileRemoteManifest,
    /commercial remote releaseProfile|非 commercial remote releaseProfile/,
    "Remote manifest missing releaseProfile must not produce a commercial release report.",
  );

  const rendererBlockedManifest = {
    ...manifest,
    releaseProfile: "commercial",
    renderStrategy: "godot-webgl-direct",
    commercialRendererStatus: "renderer-blocked",
    platformSdkStatus: "platform-sdk-closed",
    godot: {
      ...(manifest.godot || {}),
      renderStrategy: {
        ...((manifest.godot && manifest.godot.renderStrategy) || {}),
        mode: "godot-webgl-direct",
        commercialReadiness: "commercial",
        rendererStatus: "renderer-blocked",
        screenCanvasVisualFallback: false,
      },
    },
  };
  assertReportRejected(
    "renderer-blocked",
    rendererBlockedManifest,
    remoteManifest,
    /平台 SDK\/API.*Renderer 未闭合|Renderer 未闭合.*平台 SDK\/API/,
    "Renderer blocked commercial manifest must not produce a final commercial release report.",
  );

  const headlessRemoteManifest = {
    ...remoteManifest,
    renderStrategy: "headless-canvas-validation",
  };
  assertReportRejected(
    "remote-headless-render-strategy",
    manifest,
    headlessRemoteManifest,
    /validation\/fallback|headless-canvas-validation/,
    "Headless remote manifest must not produce a commercial release report.",
  );

  const customRendererPackageManifest = {
    ...manifest,
    renderStrategy: "custom-renderer",
    godot: {
      ...(manifest.godot || {}),
      renderStrategy: {
        ...((manifest.godot && manifest.godot.renderStrategy) || {}),
        mode: "custom-renderer",
        commercialReadiness: "commercial",
        screenCanvasVisualFallback: false,
      },
    },
  };
  assertReportRejected(
    "package-custom-renderer",
    customRendererPackageManifest,
    remoteManifest,
    /godot-webgl-direct|custom-renderer/,
    "Custom package renderer must not produce a commercial release report.",
  );

  const customRendererRemoteManifest = {
    ...remoteManifest,
    renderStrategy: "custom-renderer",
    godot: {
      ...((remoteManifest && remoteManifest.godot) || {}),
      renderStrategy: {
        ...((remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy) || {}),
        mode: "custom-renderer",
        commercialReadiness: "commercial",
        screenCanvasVisualFallback: false,
      },
    },
  };
  assertReportRejected(
    "remote-custom-renderer",
    manifest,
    customRendererRemoteManifest,
    /godot-webgl-direct|custom-renderer/,
    "Custom remote renderer must not produce a commercial release report.",
  );

  const missingGodotRenderStrategyPackageManifest = {
    ...manifest,
    godot: {
      ...(manifest.godot || {}),
    },
  };
  delete missingGodotRenderStrategyPackageManifest.godot.renderStrategy;
  assertReportRejected(
    "package-missing-godot-render-strategy",
    missingGodotRenderStrategyPackageManifest,
    remoteManifest,
    /package\.godot\.renderStrategy|godot-webgl-direct|未声明/,
    "Package manifest missing godot.renderStrategy must not produce a commercial release report.",
  );

  const missingRenderStrategyRemoteManifest = { ...remoteManifest };
  delete missingRenderStrategyRemoteManifest.renderStrategy;
  assertReportRejected(
    "remote-missing-render-strategy",
    manifest,
    missingRenderStrategyRemoteManifest,
    /remote\.renderStrategy|godot-webgl-direct|未声明/,
    "Remote manifest missing renderStrategy must not produce a commercial release report.",
  );

  const missingGodotRenderStrategyRemoteManifest = {
    ...remoteManifest,
    godot: {
      ...((remoteManifest && remoteManifest.godot) || {}),
    },
  };
  delete missingGodotRenderStrategyRemoteManifest.godot.renderStrategy;
  assertReportRejected(
    "remote-missing-godot-render-strategy",
    manifest,
    missingGodotRenderStrategyRemoteManifest,
    /remote\.godot\.renderStrategy|godot-webgl-direct|未声明/,
    "Remote manifest missing godot.renderStrategy must not produce a commercial release report.",
  );

  const validationReadinessRemoteManifest = {
    ...remoteManifest,
    releaseProfile: "commercial",
    renderStrategy: "godot-webgl-direct",
    commercialReadiness: "validation-only",
    godot: {
      ...((remoteManifest && remoteManifest.godot) || {}),
      renderStrategy: {
        ...((remoteManifest && remoteManifest.godot && remoteManifest.godot.renderStrategy) || {}),
        mode: "godot-webgl-direct",
        commercialReadiness: "commercial",
        screenCanvasVisualFallback: false,
      },
    },
  };
  assertReportRejected(
    "remote-validation-readiness",
    manifest,
    validationReadinessRemoteManifest,
    /validation\/fallback|validation-only/,
    "Validation-only remote commercialReadiness must not produce a commercial release report.",
  );

  const markerOnlyPackageManifest = {
    ...manifest,
    renderStrategy: "godot-webgl-direct",
    commercialReadiness: "commercial",
    expectedRuntimeLogs: ["wechat-canvas-visual-ready"],
    godot: {
      ...(manifest.godot || {}),
      renderStrategy: {
        ...((manifest.godot && manifest.godot.renderStrategy) || {}),
        mode: "godot-webgl-direct",
        commercialReadiness: "commercial",
        screenCanvasVisualFallback: false,
      },
    },
  };
  assertReportRejected(
    "marker-only-package",
    markerOnlyPackageManifest,
    remoteManifest,
    /fallback\/validation|wechat-canvas-visual-ready|fallback/,
    "Marker-only package manifest must not produce a commercial release report.",
  );

  const markerOnlyRemoteManifest = {
    ...remoteManifest,
    diagnostics: ["direct visual overlay"],
  };
  assertReportRejected(
    "marker-only-remote",
    manifest,
    markerOnlyRemoteManifest,
    /fallback\/validation|direct visual overlay|fallback/,
    "Marker-only remote manifest must not produce a commercial release report.",
  );

  const camelCaseMarkerOnlyRemoteManifest = {
    ...remoteManifest,
    diagnostics: ["DirectVisualOverlay"],
  };
  assertReportRejected(
    "marker-only-remote-camel-case",
    manifest,
    camelCaseMarkerOnlyRemoteManifest,
    /fallback\/validation|DirectVisualOverlay|fallback/,
    "CamelCase marker-only remote manifest must not produce a commercial release report.",
  );

  const namedOverlayMarkerOnlyRemoteManifest = {
    ...remoteManifest,
    diagnostics: ["DirectVisualCourtOverlay"],
  };
  assertReportRejected(
    "marker-only-remote-named-overlay",
    manifest,
    namedOverlayMarkerOnlyRemoteManifest,
    /fallback\/validation|DirectVisualCourtOverlay|fallback/,
    "Named DirectVisual overlay marker-only remote manifest must not produce a commercial release report.",
  );

  const fallbackManifest = {
    ...manifest,
    renderStrategy: "headless-canvas-validation",
    commercialReadiness: "validation-only",
    godot: {
      ...(manifest.godot || {}),
      renderStrategy: {
        ...((manifest.godot && manifest.godot.renderStrategy) || {}),
        mode: "headless-canvas-validation",
        commercialReadiness: "validation-only",
        screenCanvasVisualFallback: true,
        expectedRuntimeLogs: ["wechat-canvas-visual-ready", "marker fallback"],
      },
    },
  };
  const negativeRoot = fs.mkdtempSync(path.join(root, ".generated-checks", "wechat-commercial-release-negative-"));
  assert.throws(
    () => writeWechatCommercialReleaseReport({ root: negativeRoot, packageManifest: fallbackManifest, remoteManifest }),
    /商业发布报告拒绝 validation\/fallback 渲染策略/,
  );
  assert.ok(
    !fs.existsSync(path.join(negativeRoot, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md")),
    "Fallback manifest must not produce a commercial release report.",
  );

  const topLevelReadinessManifest = {
    ...manifest,
    renderStrategy: {
      mode: "godot-webgl-direct",
      commercialReadiness: "validation-only",
    },
  };
  const topLevelReadinessNegativeRoot = fs.mkdtempSync(
    path.join(root, ".generated-checks", "wechat-commercial-release-negative-top-level-readiness-"),
  );
  assert.throws(
    () =>
      writeWechatCommercialReleaseReport({
        root: topLevelReadinessNegativeRoot,
        packageManifest: topLevelReadinessManifest,
        remoteManifest,
      }),
    /validation\/fallback/,
  );
  assert.ok(
    !fs.existsSync(
      path.join(topLevelReadinessNegativeRoot, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md"),
    ),
    "Top-level renderStrategy commercialReadiness fallback manifest must not produce a commercial release report.",
  );

  const topLevelScreenCanvasManifest = {
    ...manifest,
    renderStrategy: {
      mode: "godot-webgl-direct",
      screenCanvasVisualFallback: true,
    },
  };
  const topLevelScreenCanvasNegativeRoot = fs.mkdtempSync(
    path.join(root, ".generated-checks", "wechat-commercial-release-negative-top-level-screen-canvas-"),
  );
  assert.throws(
    () =>
      writeWechatCommercialReleaseReport({
        root: topLevelScreenCanvasNegativeRoot,
        packageManifest: topLevelScreenCanvasManifest,
        remoteManifest,
      }),
    /validation\/fallback/,
  );
  assert.ok(
    !fs.existsSync(
      path.join(topLevelScreenCanvasNegativeRoot, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md"),
    ),
    "Top-level renderStrategy screenCanvasVisualFallback manifest must not produce a commercial release report.",
  );

  for (const rejectedGodotRenderStrategy of ["validation-only", "headless-canvas-validation"]) {
    const stringGodotRenderStrategyManifest = {
      ...manifest,
      godot: {
        ...(manifest.godot || {}),
        renderStrategy: rejectedGodotRenderStrategy,
      },
    };
    const stringStrategyNegativeRoot = fs.mkdtempSync(
      path.join(root, ".generated-checks", "wechat-commercial-release-negative-string-"),
    );
    assert.throws(
      () =>
        writeWechatCommercialReleaseReport({
          root: stringStrategyNegativeRoot,
          packageManifest: stringGodotRenderStrategyManifest,
          remoteManifest,
        }),
      /商业发布报告拒绝 validation\/fallback 渲染策略/,
    );
    assert.ok(
      !fs.existsSync(
        path.join(stringStrategyNegativeRoot, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md"),
      ),
      "String godot.renderStrategy fallback manifest must not produce a commercial release report.",
    );
  }
}

function assertReportRejected(name, packageManifestFixture, remoteManifestFixture, errorPattern, message) {
  const negativeRoot = fs.mkdtempSync(path.join(root, `.generated-checks/wechat-commercial-release-negative-${name}-`));
  assert.throws(
    () =>
      writeWechatCommercialReleaseReport({
        root: negativeRoot,
        packageManifest: packageManifestFixture,
        remoteManifest: remoteManifestFixture,
      }),
    errorPattern,
  );
  assert.ok(
    !fs.existsSync(path.join(negativeRoot, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md")),
    message,
  );
}

function assertReportIncludesSdkModule(report, moduleName) {
  assert.match(report, new RegExp(`模块：[^\\n]*${moduleName}`));
}

function assertGodotSdkCapabilityRows(report) {
  for (const capability of ["filesystem", "storage", "touch", "canvas", "webgl", "audio", "network"]) {
    assert.match(report, new RegExp(`\\| ${capability} \\| 已接入 \\|`));
  }
}

function assertStrictCommercialReleaseSummary(summary, targetPlatform) {
  assert.equal(summary.targetPlatform, targetPlatform);
  assert.equal(summary.finalCommercialClosed, FINAL_COMMERCIAL_BLOCKERS.length === 0);
  assert.deepStrictEqual(summary.closedStages, ["A", "B"]);
  assert.ok(Array.isArray(summary.blockers));
  assert.ok(!summary.blockers.includes("startup-diagnostics-manual-sampling-required"));
  assert.ok(!summary.blockers.includes("capability-matrix-method-table-only"));
  assert.ok(!summary.blockers.includes("manual-platform-validation-required"));
  assert.deepStrictEqual(summary.blockers, FINAL_COMMERCIAL_BLOCKERS);
  assert.deepStrictEqual(summary.renderer, {
    godotWebglDirect: true,
    fallbackRejected: true,
  });
  assert.deepStrictEqual(summary.input, {
    source: "godot-input-facade",
  });
  assert.deepStrictEqual(summary.business, {
    owner: "typescript",
    sameBundle: true,
  });
  assert.deepStrictEqual(summary.platform, {
    noBusinessLogic: true,
    noBusinessRedraw: true,
  });
  assert.deepStrictEqual(summary.sdk, {
    matrixCommercialClosed: FINAL_COMMERCIAL_BLOCKERS.length === 0,
  });
}

function fallbackMarkerPattern() {
  return /wechat-canvas-visual-ready|marker fallback|marker-fallback|direct visual overlay|directVisual\w*Overlay/i;
}

function assertNoFallbackMarkerValues(value) {
  if (typeof value === "string") {
    assert.doesNotMatch(value, fallbackMarkerPattern());
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertNoFallbackMarkerValues(item);
    }
    return;
  }
  if (value && typeof value === "object") {
    for (const item of Object.values(value)) {
      assertNoFallbackMarkerValues(item);
    }
  }
}

function comparableRemoteAssets(assets) {
  return assets
    .map(asset => ({
      target: asset.target,
      remoteUrl: asset.remoteUrl,
      sha256: asset.sha256,
      size: asset.size,
      contentType: asset.contentType,
      cacheKey: asset.cacheKey,
    }))
    .sort((left, right) => left.target.localeCompare(right.target));
}

function createControlledProcessEnv(sourceEnv) {
  const allowedNames = [
    "ALLUSERSPROFILE",
    "APPDATA",
    "COMSPEC",
    "GODOT4_BIN",
    "GODOT_BIN",
    "HOME",
    "HOMEDRIVE",
    "HOMEPATH",
    "LOCALAPPDATA",
    "NUMBER_OF_PROCESSORS",
    "OS",
    "PATH",
    "PATHEXT",
    "PROCESSOR_ARCHITECTURE",
    "PROGRAMDATA",
    "SystemDrive",
    "SystemRoot",
    "TEMP",
    "TMP",
    "USERPROFILE",
    "windir",
  ];
  const env = {};
  for (const name of allowedNames) {
    if (typeof sourceEnv[name] === "string" && sourceEnv[name].length > 0) {
      env[name] = sourceEnv[name];
    }
  }
  if (!env.PATH && typeof sourceEnv.Path === "string") {
    env.Path = sourceEnv.Path;
  }
  return env;
}

function runNodeScript(relativePath, env) {
  const result = childProcess.spawnSync(process.execPath, [path.join(root, relativePath)], {
    cwd: root,
    env,
    encoding: "utf8",
    stdio: "pipe",
    timeout: 300000,
    windowsHide: true,
  });
  if (result.stdout) {
    process.stdout.write(result.stdout);
  }
  if (result.stderr) {
    process.stderr.write(result.stderr);
  }
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`Node script failed (${result.status}): ${relativePath}`);
  }
}
