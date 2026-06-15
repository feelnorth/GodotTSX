#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const {
  resolveDouyinDevTools,
  createDouyinDevToolsOpenCommand,
} = require("../tools/douyin-devtools/resolve-douyin-devtools.cjs");

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-douyin-devtools-"));
const ideRoot = path.join(tempRoot, "@bytedminiprogram-ide");
const exePath = path.join(ideRoot, "抖音开发者工具.exe");
fs.mkdirSync(ideRoot, { recursive: true });
fs.writeFileSync(exePath, "fake");

const resolvedByEnv = resolveDouyinDevTools({ DOUYIN_DEVTOOLS_ROOT: ideRoot });
assert.equal(resolvedByEnv.ideRoot, ideRoot);
assert.equal(resolvedByEnv.executablePath, exePath);
assert.equal(resolvedByEnv.source, "DOUYIN_DEVTOOLS_ROOT");

const resolvedByExe = resolveDouyinDevTools({ DOUYIN_DEVTOOLS_EXE: exePath });
assert.equal(resolvedByExe.executablePath, exePath);
assert.equal(resolvedByExe.source, "DOUYIN_DEVTOOLS_EXE");

const command = createDouyinDevToolsOpenCommand({
  executablePath: exePath,
  projectPath: "E:\\project\\demo\\build\\douyingame",
});
assert.equal(command.file, exePath);
assert.equal(command.args[0], "--open-url");
assert.equal(command.args[1], "--");
assert.match(command.args[2], /^bytedanceide:\?/);
assert.match(command.args[2], /project-type=microgame/);
assert.match(decodeURIComponent(command.args[2]), /E:\\project\\demo\\build\\douyingame/);

assert.throws(
  () => resolveDouyinDevTools({ DOUYIN_DEVTOOLS_ROOT: path.join(tempRoot, "missing") }),
  /Unable to resolve Douyin Developer Tools/,
);

console.log("Douyin DevTools resolver regression passed.");
