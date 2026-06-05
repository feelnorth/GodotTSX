#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const gapMatrix = read("docs/project/puerts-commercial-gap-matrix.md");
const platformMatrix = read("docs/project/mini-game-platform-commercial-matrix.md");
const wechatReleaseTool = read("tools/wechat-commercial-release/report-commercial-release.cjs");
const wechatPlan = read("docs/project/wechat-js-bridge-plan.md");
const puertsPlan = read("docs/project/puerts-style-implementation-plan.md");

assert.ok(
  packageJson.scripts["test:commercial-renderer-acceptance-calibration"],
  "package.json must expose the commercial renderer acceptance calibration gate.",
);

assert.match(gapMatrix, /微信平台 SDK\/API/);
assert.match(gapMatrix, /不代表整个跨平台最终商业闭合/);
assert.doesNotMatch(gapMatrix, /微信平台 Puerts 商业级矩阵门禁已闭合/);

for (const token of [
  "platform-sdk-closed",
  "authoring-closed",
  "renderer-investigating",
  "renderer-blocked",
  "renderer-closed",
  "final-commercial-closed",
]) {
  assert.match(platformMatrix, new RegExp(escapeRegExp(token)), `Missing status token: ${token}`);
}

assert.match(platformMatrix, /godot-webgl-direct/);
assert.match(platformMatrix, /renderer-closed/);
assert.match(platformMatrix, /不依赖业务重绘/);
assert.match(platformMatrix, /GDExtension 红错/);
assert.match(platformMatrix, /Puerts reference parity/);
assert.match(platformMatrix, /final acceptance/);
assert.match(platformMatrix, /godot-webgl-shader-trimmed/);
assert.match(platformMatrix, /minigame-renderer/);
assert.match(platformMatrix, /微信 \| Renderer/);
assert.match(platformMatrix, /抖音 \| Renderer/);
assert.match(platformMatrix, /抖音开发者工具人工验收 evidence/);
assert.match(platformMatrix, /iOS\/macOS 待目标设备或 macOS runner 验收/);
assert.match(platformMatrix, /最终商业闭合：未闭合/);
assert.doesNotMatch(platformMatrix, /微信 Puerts 商业矩阵闭合/);

assert.match(wechatReleaseTool, /renderer-blocked|renderer-investigating/);
assert.match(wechatReleaseTool, /平台 SDK\/API/);
assert.match(wechatReleaseTool, /Renderer 未闭合/);
assert.match(wechatReleaseTool, /validation\/fallback/);
assert.match(wechatReleaseTool, /marker fallback|direct visual overlay|DirectVisual/);

assert.match(wechatPlan, /renderer-closed/);
assert.match(wechatPlan, /微信当前商业基线已闭合/);
assert.match(wechatPlan, /SDK\/API/);
assert.doesNotMatch(wechatPlan, /最新 DevTools 仍有 Console 红错/);

assert.match(puertsPlan, /TODO-P4-4/);
assert.match(puertsPlan, /Renderer 决策矩阵/);
assert.match(puertsPlan, /最终商业闭合/);

for (const [label, source] of [
  ["gap matrix", gapMatrix],
  ["platform matrix", platformMatrix],
  ["wechat plan", wechatPlan],
  ["puerts plan", puertsPlan],
]) {
  assertNoForbiddenFinalClaim(label, source);
}

console.log("Commercial renderer acceptance calibration regression passed.");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function assertNoForbiddenFinalClaim(label, source) {
  const forbidden = [
    /整个 Puerts-like 跨平台商业方案(?:已经|已完成)/,
    /最终商业级(?:已经|已完成)/,
    /可以最终验收/,
  ];
  for (const pattern of forbidden) {
    assert.doesNotMatch(source, pattern, `${label} must not overclaim final commercial closure.`);
  }
}
