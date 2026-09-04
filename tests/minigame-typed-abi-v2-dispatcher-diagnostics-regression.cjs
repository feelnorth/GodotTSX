"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

for (const [platform, relativePath] of [
  ["微信", "tools/package-wechat-minigame/package-wechat-minigame.cjs"],
  ["抖音", "tools/package-douyin-minigame/package-douyin-minigame.cjs"],
]) {
  const source = fs.readFileSync(path.join(root, relativePath), "utf8");
  assert.match(
    source,
    /function describeGodotTypedAbiBridgeState\s*\(/,
    `${platform}宿主必须提供 Typed ABI dispatcher 结构化状态快照。`,
  );
  assert.match(source, /moduleAvailable/);
  assert.match(source, /dynamicLibraryExportKeys/);
  assert.match(source, /sideModuleExportKeys/);
  assert.match(source, /runtimeId/);
  assert.match(
    source,
    /typed-abi-v2-dispatcher-unavailable/,
    `${platform}宿主必须在 dispatcher 超时时输出一次根因诊断，不能只报告轮询超时。`,
  );
}

console.log("小游戏 Typed ABI v2 dispatcher 诊断回归通过。");
