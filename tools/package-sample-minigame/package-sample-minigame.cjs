#!/usr/bin/env node
"use strict";

const { execFileSync } = require("node:child_process");
const path = require("node:path");
const {
  ALL_MINIGAME_PLATFORMS,
  DOMESTIC_EXTENDED_PLATFORMS,
  isSupportedMiniGamePlatform,
} = require("../../mini-game-host/shared-sdk/platform-registry.js");

const root = path.resolve(__dirname, "..", "..");
const requested = String(process.argv[2] || "").trim().toLowerCase();

if (!requested) {
  console.error(`样例小游戏打包平台必须是 ${ALL_MINIGAME_PLATFORMS.join(" | ")} | domestic-extended | all。`);
  process.exit(1);
}

const demoProjectPath = path.join(root, "godot-js-bridge-demo");

if (requested === "all" || requested === "domestic-extended") {
  const targets = requested === "all" ? ALL_MINIGAME_PLATFORMS : DOMESTIC_EXTENDED_PLATFORMS;
  const env = { ...process.env, GODOTTSX_GODOT_PROJECT_PATH: demoProjectPath };
  delete env.GODOTTSX_MINIGAME_CONFIG;
  for (const target of targets) {
    execFileSync(
      process.execPath,
      [path.join(root, "tools", `package-${target}-minigame`, `package-${target}-minigame.cjs`)],
      { cwd: root, env, stdio: "inherit" },
    );
  }
  process.exit(0);
}

if (!isSupportedMiniGamePlatform(requested)) {
  console.error(`不支持的样例小游戏打包平台：${requested}（支持：${ALL_MINIGAME_PLATFORMS.join(", ")}）。`);
  process.exit(1);
}

process.env.GODOTTSX_GODOT_PROJECT_PATH = demoProjectPath;
delete process.env.GODOTTSX_MINIGAME_CONFIG;

require(path.join(
  root,
  "tools",
  `package-${requested}-minigame`,
  `package-${requested}-minigame.cjs`,
));
