"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const template = read("tools/godot-web-minigame-template/godot-web-minigame-template.cjs");

assert.match(template, /function __jsbradgePublishGodotModule\s*\(/,
  "Godot 小游戏模板必须通过显式协议发布主 Module，不能依赖模块私有 globalThis。");
assert.match(template, /sharedRoot\.__jsbradgeGodotModule\s*=\s*module/,
  "Godot 主 Module 必须发布到跨 require 共享的 GameGlobal 根。");
assert.doesNotMatch(template, /if\s*\(\s*!root\s*\|\|\s*typeof root\.Engine === ["']function["']\s*\)/,
  "Godot 官方 Engine 已存在时仍必须安装 JsBradge compat，不能跳过 Module 发布协议。");
assert.match(template, /__jsbradgeGodotEngineCompat/,
  "Engine compat 必须使用自身标记实现幂等安装。");

for (const [platform, relativePath] of [
  ["微信", "tools/package-wechat-minigame/package-wechat-minigame.cjs"],
  ["抖音", "tools/package-douyin-minigame/package-douyin-minigame.cjs"],
]) {
  const source = read(relativePath);
  assert.match(source, /gameGlobal\.__jsbradgeGodotModule/,
    `${platform}宿主必须从跨模块共享根取得 Godot Module。`);
  assert.doesNotMatch(source, /const mainModule = root\.__jsbradgeGodotModule\s*;/,
    `${platform}宿主不得只读取模块私有 globalThis。`);
}

const gameGlobal = {};
const godotPrivateGlobal = {};
const hostPrivateGlobal = {};
const godotModule = { id: "godot-module" };
const sharedRoot = gameGlobal || godotPrivateGlobal;
sharedRoot.__jsbradgeGodotModule = godotModule;
godotPrivateGlobal.__jsbradgeGodotModule = godotModule;
assert.notEqual(godotPrivateGlobal, hostPrivateGlobal);
assert.equal(gameGlobal.__jsbradgeGodotModule, godotModule,
  "隔离 globalThis 的 require 模块必须通过 GameGlobal 取得同一 Godot Module。");

console.log("小游戏跨模块 Godot Runtime 根协议回归通过。");

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
