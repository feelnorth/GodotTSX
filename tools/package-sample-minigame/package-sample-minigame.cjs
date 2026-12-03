#!/usr/bin/env node
"use strict";

const path = require("node:path");

const root = path.resolve(__dirname, "..", "..");
const platform = String(process.argv[2] || "").trim().toLowerCase();

if (platform !== "wechat" && platform !== "douyin") {
  console.error("样例小游戏打包平台必须是 wechat 或 douyin。");
  process.exit(1);
}

process.env.JSBRADGE_GODOT_PROJECT_PATH = path.join(root, "godot-js-bridge-demo");
delete process.env.JSBRADGE_MINIGAME_CONFIG;

require(path.join(
  root,
  "tools",
  platform === "wechat" ? "package-wechat-minigame" : "package-douyin-minigame",
  platform === "wechat" ? "package-wechat-minigame.cjs" : "package-douyin-minigame.cjs",
));
