#!/usr/bin/env node
"use strict";

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { writeWechatCommercialReleaseReport } = require("../tools/wechat-commercial-release/report-commercial-release.cjs");

const root = path.resolve(__dirname, "..");
const packageDir = path.join(root, "godot-js-bridge-demo", "build", "wechatgame");
const manifestPath = path.join(packageDir, "jsbradge.package.json");

assert.ok(fs.existsSync(manifestPath), "Missing package manifest.");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
assert.equal(manifest.releaseProfile, process.env.WECHAT_MINIGAME_RELEASE_PROFILE || "development");
assert.ok(manifest.generatedAt);
assert.ok(manifest.renderStrategy);
assert.ok(manifest.assetSummary && manifest.assetSummary.total === manifest.assets.length);
assert.ok(Array.isArray(manifest.assets));
assert.ok(manifest.assets.every(asset => asset.sha256 && /^[a-f0-9]{64}$/.test(asset.sha256)));
assert.ok(manifest.assets.every(asset => asset.size >= 0));
assert.ok(manifest.assets.every(asset => asset.contentType && asset.cacheKey));
assert.ok(manifest.assets.some(asset => asset.packaging === "remote"));
assert.ok(manifest.godotSdk && manifest.godotSdk.entry === "godot-sdk/index.js");

const remoteOutputDir = path.resolve(process.env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR || "E:\\work\\hotupdate\\jsbradge\\godot-js-bridge-demo");
const remoteManifestPath = path.join(remoteOutputDir, "jsbradge.remote-assets.json");
assert.ok(fs.existsSync(remoteManifestPath), "Missing remote asset manifest.");
const remoteManifest = JSON.parse(fs.readFileSync(remoteManifestPath, "utf8"));
assert.equal(remoteManifest.releaseProfile, manifest.releaseProfile);
assert.ok(Array.isArray(remoteManifest.assets) && remoteManifest.assets.length > 0);
assert.ok(remoteManifest.assets.every(asset => asset.sha256 && asset.size >= 0 && asset.contentType && asset.cacheKey));

writeWechatCommercialReleaseReport({ root, packageManifest: manifest, remoteManifest });
const reportPath = path.join(root, ".generated-checks", "wechat-commercial-release", "wechat-commercial-release.md");
assert.ok(fs.existsSync(reportPath), "Missing commercial release report.");
const report = fs.readFileSync(reportPath, "utf8");
assert.match(report, /微信商业发布验收|寰俊鍟嗕笟鍙戝竷楠屾敹/);
assert.match(report, /远程资源|杩滅▼璧勬簮/);
assert.match(report, /## Godot 微信小游戏商业 SDK/);
assert.match(report, /SDK 版本：`0\.1\.0`/);
assert.match(report, /入口：`godot-sdk\/index\.js`/);
assert.match(report, /模块：.*network.*audio.*media/s);
assert.match(report, /能力矩阵/);
assert.match(report, /禁止微信侧业务重绘/);
assert.doesNotMatch(report, /canvas fallback|marker fallback/i);

console.log("WeChat commercial release regression passed.");
