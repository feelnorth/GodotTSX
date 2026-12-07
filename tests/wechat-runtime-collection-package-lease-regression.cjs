#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const {
  acquireWechatPackageLease,
  assertWechatPackageLeaseAccess,
  inspectWechatCollectionPackage,
  releaseWechatPackageLease,
  resolveWechatPackageLeasePath,
} = require("../tools/package-wechat-minigame/wechat-package-lease.cjs");

const root = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-wechat-lease-"));
process.on("exit", () => fs.rmSync(root, { recursive: true, force: true }));

const packageDir = path.join(root, "wechatgame");
fs.mkdirSync(packageDir, { recursive: true });
const session = "runtime-test-session";
const endpoint = "http://127.0.0.1:32100/runtime-log";
const manifestPath = path.join(packageDir, "godottsx.package.json");
const gameJsPath = path.join(packageDir, "game.js");
const manifestBytes = Buffer.from(`${JSON.stringify({
  runtimeEvidence: {
    channel: "godottsx-runtime-evidence",
    schemaVersion: 1,
    session,
    endpointConfigured: true,
  },
  wechat: {
    runtimeLogEndpoint: endpoint,
    runtimeLogSession: session,
  },
}, null, 2)}\n`, "utf8");
fs.writeFileSync(manifestPath, manifestBytes);
fs.writeFileSync(
  gameJsPath,
  [
    `root.__godottsxRuntimeLogEndpoint = ${JSON.stringify(endpoint)};`,
    `root.__godottsxRuntimeLogSession = ${JSON.stringify(session)};`,
    "root.__godottsxRuntimeLogs = [];",
  ].join("\n"),
  "utf8",
);

const expectedManifestSha256 = crypto.createHash("sha256").update(manifestBytes).digest("hex");
const identity = inspectWechatCollectionPackage({
  packageDir,
  expectedManifestSha256,
  expectedSession: session,
  expectedEndpoint: endpoint,
  stage: "regression",
});
assert.equal(identity.manifestSha256, expectedManifestSha256);
assert.equal(identity.session, session);
assert.equal(identity.endpoint, endpoint);
assert.equal(identity.gameJsSessionInjected, true);
assert.equal(identity.gameJsEndpointInjected, true);

fs.writeFileSync(gameJsPath, "root.__godottsxRuntimeLogs = [];\n", "utf8");
assert.throws(
  () => inspectWechatCollectionPackage({
    packageDir,
    expectedManifestSha256,
    expectedSession: session,
    expectedEndpoint: endpoint,
    stage: "game-js-overwritten",
  }),
  /game\.js.*session|session.*game\.js/i,
);

const leasePath = resolveWechatPackageLeasePath(packageDir);
const token = "lease-owner-token";
const lease = acquireWechatPackageLease({
  packageDir,
  token,
  session,
  ownerPid: process.pid,
});
assert.equal(lease.leasePath, leasePath);
assertWechatPackageLeaseAccess({ packageDir, token });
assert.throws(
  () => assertWechatPackageLeaseAccess({ packageDir, token: "other-token" }),
  /lease|租约/i,
);
assert.equal(fs.existsSync(leasePath), true);
releaseWechatPackageLease({ packageDir, token });
assert.equal(fs.existsSync(leasePath), false);

console.log("WeChat runtime collection package lease regression passed.");
