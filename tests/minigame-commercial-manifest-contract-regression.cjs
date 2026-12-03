#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const currentHead = require("node:child_process")
  .execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" })
  .trim();
const { loadMiniGameProjectConfig } = require("../tools/minigame-project-config/minigame-project-config.cjs");
const sampleMiniGameConfig = loadMiniGameProjectConfig({
  frameworkRoot: root,
  platform: "wechat",
  env: { JSBRADGE_GODOT_PROJECT_PATH: path.join(root, "godot-js-bridge-demo") },
});
const expectedWebExportMetadataSource = `${sampleMiniGameConfig.webBuildLabel}/jsbradge.web-export.json`;
const {
  createCommercialManifest,
  FINAL_COMMERCIAL_BLOCKERS,
  validateCommercialManifest,
} = require("../mini-game-host/shared-sdk/commercial-manifest.js");
const { createTsDispatchSmokeContract } = require("../tools/runtime-evidence-contract/ts-dispatch-smoke-contract.cjs");
const { createTypedBindingSmokeContract } = require("../tools/runtime-evidence-contract/typed-binding-smoke-contract.cjs");

assert.deepEqual(
  FINAL_COMMERCIAL_BLOCKERS,
  [],
  "包清单不携带最终闭合字段是职责边界，不得伪装成平台商业 blocker。",
);

function validatePackagedManifests() {
for (const [id, manifestPath, expectedEngine] of [
  ["wechat", "godot-js-bridge-demo/build/wechatgame/jsbradge.package.json", "wechat-jsvm"],
  ["douyin", "godot-js-bridge-demo/build/douyingame/jsbradge.package.json", "douyin-jsvm"],
]) {
  const manifest = readJson(manifestPath);
  assert.ok(manifest.commercialManifest, `${id} package must include commercialManifest.`);
  validateCommercialManifest(manifest.commercialManifest);
  assert.equal(manifest.commercialManifest.schemaVersion, 1);
  assert.equal(manifest.commercialManifest.platform, id);
  assert.equal(manifest.commercialManifest.runtimeBackend.kind, "minigame-host");
  assert.equal(manifest.commercialManifest.runtimeBackend.engine, expectedEngine);
  assert.equal(manifest.commercialManifest.runtimeBackend.embeddedJsEngineIncluded, false);
  assert.equal(manifest.commercialManifest.typescript.businessOwner, "typescript");
  assert.match(manifest.commercialManifest.typescript.tsBundleDigest, /^[a-f0-9]{64}$/);
  assert.equal(manifest.commercialManifest.typescript.scriptSlotsIncluded, true);
  assert.equal(manifest.commercialManifest.godot.dispatcher.backend, "web-wasm-typed-abi");
  assert.equal(manifest.commercialManifest.godot.dispatcher.contract, "jsbradge-typed-abi-v2");
  assert.equal(manifest.commercialManifest.godot.dispatcher.owner, "godot-web-wasm");
  const isStaticSingleWasm = manifest.wasmPackagingMode === "static-single-wasm";
  const pkgSubdir = id === "wechat" ? "wechatgame" : "douyingame";
  const expectedArtifactTarget = isStaticSingleWasm ? "godot/index.wasm" : "godot/jsbradge_runtime.wasm";
  const expectedArtifactRel = isStaticSingleWasm ? "index.wasm" : "jsbradge_runtime.wasm";
  const expectedCompressedTarget = `${expectedArtifactTarget}.br`;
  const expectedCompressedRel = `${expectedArtifactRel}.br`;
  assert.deepEqual(manifest.commercialManifest.godot.dispatcher.artifact, {
    target: expectedArtifactTarget,
    sha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedArtifactRel)),
    size: fs.statSync(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedArtifactRel)).size,
    compressedTarget: expectedCompressedTarget,
    compressedSha256: expectedCompressedRel
      ? fileSha256(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedCompressedRel))
      : null,
    compressedSize: expectedCompressedRel
      ? fs.statSync(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedCompressedRel)).size
      : null,
  });
  assert.deepEqual(manifest.commercialManifest.godot.dispatcher.sourceAudit, {
    schemaVersion: 1,
    generatedBy: `tools/package-${id}-minigame/package-${id}-minigame.cjs`,
    sourceCommit: currentHead,
    artifactTarget: expectedArtifactTarget,
    artifactSha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedArtifactRel)),
    artifactBytes: fs.statSync(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", expectedArtifactRel)).size,
    webExportMetadataSource: expectedWebExportMetadataSource,
    webExportMetadataTarget: "godot/jsbradge.web-export.json",
    webExportMetadataSha256: fileSha256(path.join(root, "godot-js-bridge-demo", "build", pkgSubdir, "godot", "jsbradge.web-export.json")),
    ...expectedMainPackAudit(manifest, id),
    tsBundleDigest: manifest.commercialManifest.typescript.tsBundleDigest,
    dispatcherBackend: "web-wasm-typed-abi",
    dispatcherContract: "jsbradge-typed-abi-v2",
  });
  assert.equal("requiredSmoke" in manifest.commercialManifest.godot.dispatcher, false);
  assert.equal(manifest.commercialManifest.renderStrategy.mode, "godot-webgl-direct");
  assert.equal(manifest.commercialManifest.renderStrategy.godotRendererExpected, true);
  assert.equal(manifest.commercialManifest.renderStrategy.hostVisualBusinessLogicForbidden, true);
  assert.equal(manifest.commercialManifest.packageBoundary.noGameBusinessLogicInHost, true);
  assert.equal(manifest.commercialManifest.packageBoundary.noFallbackAsCommercialResult, true);
  assert.equal("currentPlatformCommercialBaselineClosed" in manifest.commercialManifest, false);
  assert.equal("finalCommercialClosed" in manifest.commercialManifest, false);
  assert.equal("finalBlockers" in manifest.commercialManifest, false);
  assert.deepEqual(findPackageClosureClaims(manifest), [], `${id} 包清单不得包含包级商业闭合声明。`);
}
}

const sampleOptions = {
  platform: "wechat",
  project: {
    id: "fixture-alpha",
    configSha256: "9".repeat(64),
    mainScene: "res://scenes/main.tscn",
  },
  commercialProbe: {
    probeId: "alpha-primary-action",
    event: "alpha-action",
    handler: "AlphaController.onAction",
    targetType: "AlphaController",
    expectedResult: "alpha-ok",
  },
  webExportMetadataSha256: "d".repeat(64),
  tsBundleSha256: "a".repeat(64),
  runtimeBackend: { kind: "minigame-host", engine: "wechat-jsvm", embeddedJsEngineIncluded: false },
  scriptBusinessOwner: "typescript",
  scriptSlotsIncluded: true,
  tsBundle: { digest: "a".repeat(64) },
  godot: {
    mainScene: "res://scenes/main.tscn",
    mainPack: "godot/index.pck",
    dispatcher: {
      backend: "web-wasm-typed-abi",
      contract: "jsbradge-typed-abi-v2",
      owner: "godot-web-wasm",
      artifact: {
        target: "godot/jsbradge_runtime.wasm",
        sha256: "b".repeat(64),
        size: 2557726,
        compressedTarget: "godot/jsbradge_runtime.wasm.br",
        compressedSha256: "c".repeat(64),
        compressedSize: 454261,
      },
      sourceAudit: {
        schemaVersion: 1,
        generatedBy: "tools/package-wechat-minigame/package-wechat-minigame.cjs",
        sourceCommit: "1".repeat(40),
        artifactTarget: "godot/jsbradge_runtime.wasm",
        artifactSha256: "b".repeat(64),
        artifactBytes: 2557726,
        webExportMetadataSource: "generic-project/build/web/jsbradge.web-export.json",
        webExportMetadataTarget: "godot/jsbradge.web-export.json",
        webExportMetadataSha256: "d".repeat(64),
        mainPackTarget: "godot/index.pck",
        mainPackSha256: "e".repeat(64),
        mainPackBytes: 12572500,
        mainPackPackaging: "remote",
        tsBundleDigest: "a".repeat(64),
        dispatcherBackend: "web-wasm-typed-abi",
        dispatcherContract: "jsbradge-typed-abi-v2",
      },
    },
  },
  renderStrategy: { mode: "godot-webgl-direct" },
};
for (const contractPath of [
  "tools/runtime-evidence-contract/ts-dispatch-smoke-contract.cjs",
  "tools/runtime-evidence-contract/typed-binding-smoke-contract.cjs",
]) {
  const source = fs.readFileSync(path.join(root, contractPath), "utf8");
  assert.doesNotMatch(
    source,
    /BasketballController|basketball-shoot|godot-js-bridge-demo/,
    `${contractPath} 不得固定示例项目 probe 或路径。`,
  );
}
validateProjectAgnosticFixtures();
const sample = createCommercialManifest(sampleOptions);
assert.doesNotThrow(() => validateCommercialManifest(sample));
assert.deepEqual(sample.project, sampleOptions.project);
assert.deepEqual(sample.commercialProbe, sampleOptions.commercialProbe);
assert.equal(sample.webExportMetadataSha256, sampleOptions.webExportMetadataSha256);
assert.equal(sample.tsBundleSha256, sampleOptions.tsBundleSha256);
assert.equal("currentPlatformCommercialBaselineClosed" in sample, false);
assert.equal("finalCommercialClosed" in sample, false);
assert.equal("finalBlockers" in sample, false);

const missingScriptSlotEvidence = createCommercialManifest({ ...sampleOptions, scriptSlotsIncluded: false });
assert.throws(
  () => validateCommercialManifest(missingScriptSlotEvidence),
  /脚本槽证据/,
  "商业清单不得把 scriptSlotsIncluded 硬编码为成功。",
);

const forbiddenFinalClosureClaim = JSON.parse(JSON.stringify(sample));
forbiddenFinalClosureClaim.currentPlatformCommercialBaselineClosed = true;
forbiddenFinalClosureClaim.finalCommercialClosed = true;
forbiddenFinalClosureClaim.finalBlockers = [];
assert.throws(
  () => validateCommercialManifest(forbiddenFinalClosureClaim),
  /不得声明.*商业闭合/,
  "结构测试中的假 SHA 不得通过空 blocker 打开最终商业门禁。",
);

const wrongDispatcherContract = JSON.parse(JSON.stringify(sample));
wrongDispatcherContract.godot.dispatcher.contract = "jsbradge-typed-abi-v1";
assert.throws(
  () => validateCommercialManifest(wrongDispatcherContract),
  /调度器契约/,
);

const missingDispatcherArtifact = JSON.parse(JSON.stringify(sample));
delete missingDispatcherArtifact.godot.dispatcher.artifact;
assert.throws(
  () => validateCommercialManifest(missingDispatcherArtifact),
  /dispatcher artifact/,
);

const wrongDispatcherArtifactHash = JSON.parse(JSON.stringify(sample));
wrongDispatcherArtifactHash.godot.dispatcher.artifact.sha256 = "not-a-sha";
assert.throws(
  () => validateCommercialManifest(wrongDispatcherArtifactHash),
  /dispatcher artifact/,
);

const missingDispatcherSourceAudit = JSON.parse(JSON.stringify(sample));
delete missingDispatcherSourceAudit.godot.dispatcher.sourceAudit;
assert.throws(
  () => validateCommercialManifest(missingDispatcherSourceAudit),
  /调度器 sourceAudit/,
);

const mismatchedDispatcherSourceAuditBackend = JSON.parse(JSON.stringify(sample));
mismatchedDispatcherSourceAuditBackend.godot.dispatcher.sourceAudit.dispatcherBackend = "unsupported-backend";
assert.throws(
  () => validateCommercialManifest(mismatchedDispatcherSourceAuditBackend),
  /web-wasm-typed-abi/,
);

const mismatchedDispatcherSourceAuditContract = JSON.parse(JSON.stringify(sample));
mismatchedDispatcherSourceAuditContract.godot.dispatcher.sourceAudit.dispatcherContract = "jsbradge-typed-abi-v1";
assert.throws(
  () => validateCommercialManifest(mismatchedDispatcherSourceAuditContract),
  /typed ABI v2/,
);

const mismatchedDispatcherSourceAuditTsDigest = JSON.parse(JSON.stringify(sample));
mismatchedDispatcherSourceAuditTsDigest.godot.dispatcher.sourceAudit.tsBundleDigest = "f".repeat(64);
assert.throws(
  () => validateCommercialManifest(mismatchedDispatcherSourceAuditTsDigest),
  /TS bundle 摘要/,
);

validatePackagedManifests();

console.log("小游戏商业 manifest 合同回归通过。");

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function fileSha256(filePath) {
  return require("node:crypto").createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function expectedMainPackAudit(manifest, id) {
  const target = id === "wechat" ? manifest.commercialManifest.godot.mainPack : "godot/index.bin";
  const asset = manifest.assets.find(item => item.target === target);
  assert.ok(asset, `${id} package must include main pack asset manifest: ${target}`);
  return {
    mainPackTarget: target,
    mainPackSha256: asset.sha256,
    mainPackBytes: asset.size,
    mainPackPackaging: asset.packaging,
  };
}

function findPackageClosureClaims(value, currentPath = "") {
  const found = [];
  if (!value || typeof value !== "object") {
    return found;
  }
  for (const [key, child] of Object.entries(value)) {
    const childPath = currentPath ? `${currentPath}.${key}` : key;
    if (isPackageClosureClaimKey(key)) {
      found.push(childPath);
    }
    found.push(...findPackageClosureClaims(child, childPath));
  }
  return found;
}

function isPackageClosureClaimKey(key) {
  const normalized = String(key).replace(/[^a-z0-9]/gi, "").toLowerCase();
  return /commercial.*(?:closed|closure|acceptance|baseline)|(?:closed|closure|acceptance|baseline).*commercial/.test(normalized)
    || /matrix.*closed|finalblockers/.test(normalized);
}

function validateProjectAgnosticFixtures() {
  const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-task-2-"));
  try {
    const fixtures = [
      {
        projectId: "fixture-alpha",
        projectName: "fixture-alpha",
        mainScene: "res://scenes/alpha.tscn",
        commercialProbe: {
          probeId: "alpha-primary-action",
          event: "alpha-action",
          handler: "AlphaController.onAction",
          targetType: "AlphaController",
          expectedResult: "alpha-ok",
        },
      },
      {
        projectId: "fixture-beta",
        projectName: "fixture-beta",
        mainScene: "res://scenes/beta.tscn",
        commercialProbe: {
          probeId: "beta-confirm",
          event: "beta-confirmed",
          handler: "BetaFlow.confirm",
          targetType: "BetaFlow",
          expectedResult: "beta-complete",
        },
      },
    ];

    for (const [index, fixture] of fixtures.entries()) {
      const projectRoot = path.join(fixtureRoot, `project-${index}`);
      const resourceDir = path.join(projectRoot, "scripts");
      fs.mkdirSync(resourceDir, { recursive: true });
      const configPath = path.join(projectRoot, "jsbradge.minigame.json");
      fs.writeFileSync(configPath, JSON.stringify({
        schemaVersion: 1,
        ...fixture,
        resourceSourceDir: "scripts",
        platforms: {
          wechat: { outputDir: "build/wechatgame" },
          douyin: { appId: "fixture-app-id", outputDir: "build/douyingame" },
        },
      }, null, 2));

      const config = loadMiniGameProjectConfig({
        frameworkRoot: root,
        platform: "wechat",
        env: { JSBRADGE_MINIGAME_CONFIG: configPath },
      });
      assert.deepEqual(config.commercialProbe, fixture.commercialProbe);

      const tsContract = createTsDispatchSmokeContract(config.commercialProbe);
      const typedContract = createTypedBindingSmokeContract(config.commercialProbe);
      assert.equal(tsContract.event, fixture.commercialProbe.event);
      assert.equal(tsContract.handler, fixture.commercialProbe.handler);
      assert.equal(typedContract.target, fixture.commercialProbe.targetType);
      assert.equal(typedContract.result, fixture.commercialProbe.expectedResult);
      assert.equal(tsContract.findExpectedLine(`noise\n${tsContract.logLine}\n`), tsContract.logLine);
      assert.equal(typedContract.findExpectedLine(`noise\n${typedContract.logLine}\n`), typedContract.logLine);

      const manifest = createCommercialManifest({
        ...sampleOptions,
        project: {
          id: config.projectId,
          configSha256: config.projectConfigSha256,
          mainScene: config.mainScene,
        },
        commercialProbe: config.commercialProbe,
      });
      assert.doesNotThrow(() => validateCommercialManifest(manifest));
      assert.deepEqual(manifest.project, {
        id: fixture.projectId,
        configSha256: config.projectConfigSha256,
        mainScene: fixture.mainScene,
      });
      assert.deepEqual(manifest.commercialProbe, fixture.commercialProbe);
      assert.deepEqual(findPackageClosureClaims(manifest), []);

      const serialized = JSON.stringify({ manifest, tsContract, typedContract });
      for (const forbidden of ["BasketballController", "basketball-shoot", "godot-js-bridge-demo", "godot-js-bridge-demo/build"]) {
        assert.equal(serialized.includes(forbidden), false, `fixture ${fixture.projectId} 不得包含固定值：${forbidden}`);
      }
    }

    const invalidConfigPath = path.join(fixtureRoot, "invalid", "jsbradge.minigame.json");
    fs.mkdirSync(path.dirname(invalidConfigPath), { recursive: true });
    fs.writeFileSync(invalidConfigPath, JSON.stringify({
      schemaVersion: 1,
      projectId: "fixture-invalid",
      projectName: "fixture-invalid",
      mainScene: "res://scenes/main.tscn",
      resourceSourceDir: ".",
      commercialProbe: { probeId: "incomplete" },
      platforms: { wechat: { outputDir: "build/wechatgame" } },
    }));
    assert.throws(
      () => loadMiniGameProjectConfig({
        frameworkRoot: root,
        platform: "wechat",
        env: { JSBRADGE_MINIGAME_CONFIG: invalidConfigPath },
      }),
      /commercialProbe\.(?:event|handler|targetType|expectedResult)/,
    );
  } finally {
    fs.rmSync(fixtureRoot, { recursive: true, force: true });
  }
}
