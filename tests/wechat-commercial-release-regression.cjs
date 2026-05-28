#!/usr/bin/env node
"use strict";

const assert = require("assert");
const childProcess = require("child_process");
const fs = require("fs");
const path = require("path");
const {
  renderGodotSdkSection,
  writeWechatCommercialReleaseReport,
} = require("../tools/wechat-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const manifestPath = path.join(packageDir, "jsbradge.package.json");
const commercialEnv = {
  ...process.env,
  WECHAT_MINIGAME_RELEASE_PROFILE: "commercial",
  WECHAT_MINIGAME_RENDER_STRATEGY: "godot-webgl-direct",
  WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL || "http://127.0.0.1:8999/hotupdate/jsbradge/godot-js-bridge-demo",
  WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR:
    process.env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "E:\\work\\hotupdate\\jsbradge\\godot-js-bridge-demo",
};

ensureCommercialPackage();

assert.ok(fs.existsSync(manifestPath), "Missing package manifest.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.releaseProfile, commercialEnv.WECHAT_MINIGAME_RELEASE_PROFILE);
assert.ok(manifest.generatedAt);
assert.ok(manifest.renderStrategy);
assert.notEqual(manifest.renderStrategy, "headless-canvas-validation");
assert.notEqual(manifest.renderStrategy, "validation-only");
assert.ok(manifest.assetSummary && manifest.assetSummary.total === manifest.assets.length);
assert.ok(Array.isArray(manifest.assets));
assert.ok(manifest.assets.every(asset => asset.sha256 && /^[a-f0-9]{64}$/.test(asset.sha256)));
assert.ok(manifest.assets.every(asset => asset.size >= 0));
assert.ok(manifest.assets.every(asset => asset.contentType && asset.cacheKey));
assert.ok(manifest.assets.some(asset => asset.packaging === "remote"));
assert.ok(manifest.godotSdk && manifest.godotSdk.entry === "godot-sdk/index.js");
assertCommercialBoundaryManifest(manifest);

const remoteOutputDir = path.resolve(commercialEnv.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR);
const remoteManifestPath = path.join(remoteOutputDir, "jsbradge.remote-assets.json");
assert.ok(fs.existsSync(remoteManifestPath), "Missing remote asset manifest.");
const remoteManifest = JSON.parse(fs.readFileSync(remoteManifestPath, "utf8"));
assert.equal(remoteManifest.releaseProfile, manifest.releaseProfile);
assert.ok(Array.isArray(remoteManifest.assets) && remoteManifest.assets.length > 0);
assert.ok(remoteManifest.assets.every(asset => asset.sha256 && asset.size >= 0 && asset.contentType && asset.cacheKey));

assertRejectsFallbackCommercialReport();

writeWechatCommercialReleaseReport({ root, packageManifest: manifest, remoteManifest });
const reportPath = path.join(root, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md");
assert.ok(fs.existsSync(reportPath), "Missing commercial release report.");
const report = fs.readFileSync(reportPath, "utf8");
assert.match(report, /微信商业发布验收/);
assert.match(report, /远程资源/);
assert.match(report, /## Godot 微信小游戏商业 SDK/);
assert.ok(manifest.godotSdk && manifest.godotSdk.version, "Missing manifest Godot SDK version.");
assert.ok(report.includes(`SDK 版本：\`${manifest.godotSdk.version}\``));
assert.match(report, /入口：`godot-sdk\/index\.js`/);
assertReportIncludesSdkModule(report, "network");
assertReportIncludesSdkModule(report, "audio");
assertReportIncludesSdkModule(report, "media");
assert.match(report, /能力矩阵/);
assertGodotSdkCapabilityRows(report);
assert.match(report, /禁止微信侧业务重绘/);
assert.doesNotMatch(report, /canvas fallback|marker fallback/i);
assert.doesNotMatch(report, /wechat-canvas-visual-ready|marker fallback|marker-fallback|direct visual overlay/i);

const missingGodotSdkSection = renderGodotSdkSection({ godotSdk: {} }).join("\n");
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
assert.match(nonBooleanCapabilitySection, /\| strictTrue \| 已接入 \|/);
assert.match(nonBooleanCapabilitySection, /\| strictFalse \| 未接入 \|/);
assert.match(nonBooleanCapabilitySection, /\| stringFalse \| 未接入 \|/);
assert.doesNotMatch(nonBooleanCapabilitySection, /\| stringFalse \| 已接入 \|/);

console.log("WeChat commercial release regression passed.");

function ensureCommercialPackage() {
  const currentManifest = fs.existsSync(manifestPath) ? JSON.parse(fs.readFileSync(manifestPath, "utf8")) : null;
  if (currentManifest && isCommercialBoundaryManifest(currentManifest)) {
    return;
  }
  runNodeScript("tools/package-wechat-minigame/package-wechat-minigame.cjs", commercialEnv);
  runNodeScript("tools/publish-wechat-remote-assets/publish-wechat-remote-assets.cjs", commercialEnv);
}

function isCommercialBoundaryManifest(manifest) {
  const renderStrategy = manifest && manifest.godot && manifest.godot.renderStrategy;
  return Boolean(
    manifest &&
      manifest.releaseProfile === commercialEnv.WECHAT_MINIGAME_RELEASE_PROFILE &&
      manifest.renderStrategy === commercialEnv.WECHAT_MINIGAME_RENDER_STRATEGY &&
      renderStrategy &&
      renderStrategy.mode === commercialEnv.WECHAT_MINIGAME_RENDER_STRATEGY &&
      renderStrategy.screenCanvasVisualFallback === false &&
      renderStrategy.commercialReadiness !== "validation-only" &&
      !fallbackMarkerPattern().test(JSON.stringify(manifest)),
  );
}

function assertCommercialBoundaryManifest(manifest) {
  const renderStrategy = manifest.godot && manifest.godot.renderStrategy;
  assert.ok(renderStrategy && typeof renderStrategy === "object", "Missing manifest.godot.renderStrategy.");
  assert.notEqual(renderStrategy.mode, "headless-canvas-validation");
  assert.notEqual(renderStrategy.mode, "validation-only");
  assert.notEqual(renderStrategy.commercialReadiness, "validation-only");
  assert.strictEqual(renderStrategy.screenCanvasVisualFallback, false);
  assert.ok(
    !Array.isArray(renderStrategy.expectedRuntimeLogs) ||
      !renderStrategy.expectedRuntimeLogs.some(source => fallbackMarkerPattern().test(String(source || ""))),
    "Commercial release must not expect WeChat canvas visual fallback logs.",
  );
  assert.doesNotMatch(JSON.stringify(manifest), fallbackMarkerPattern());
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

function fallbackMarkerPattern() {
  return /wechat-canvas-visual-ready|marker fallback|marker-fallback|direct visual overlay/i;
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
