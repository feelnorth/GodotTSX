#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const generatedRoots = [
  ".generated/godot-full-api-registry",
  ".generated/godot-typed-fast-path",
  ".generated/godot-typed-bindings",
  "native/jsbradge_runtime/generated",
  "js-core/generated",
];
const generatorScripts = [
  "generate:godot-full-api-registry",
  "generate:godot-typed-bindings:windows",
  "generate:godot-ptrcall-bindings",
  "generate:engine-typed-host-signature-analysis",
];
const frozenRoots = [
  "mini-game-host", "wechat-host", "douyin-host",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/android",
  "godot-js-bridge-demo/addons/jsbradge_runtime/bin/web",
];

// 签名分析报告位于临时目录，不随源码 checkout；先按当前 typed 输入物化，
// 再验证完整生成链的第二次运行是否逐字节稳定。
runNpmScript("generate:engine-typed-host-signature-analysis");
const before = snapshot();
const frozenBefore = snapshot(frozenRoots);
assert.ok(before.size > 0, "Windows V8 生成源码快照为空");
for (const script of generatorScripts) runNpmScript(script);
const after = snapshot();
assert.deepEqual(snapshot(frozenRoots), frozenBefore,
  "Windows native-only 生成不得修改、删除或新增冻结平台输入。");

const allPaths = [...new Set([...before.keys(), ...after.keys()])].sort();
const changed = allPaths.filter(filePath => before.get(filePath) !== after.get(filePath));
assert.deepEqual(
  changed,
  [],
  `全量 API/typed/ptrcall/Engine Host 生成链非幂等：${changed.join(", ")}`,
);

console.log(
  `Windows V8 生成源码幂等门禁通过：${allPaths.length} 个文件，重复生成后内容 SHA 全部不变。`,
);

function snapshot(roots = generatedRoots) {
  const entries = new Map();
  for (const filePath of roots.flatMap(filesUnder).sort()) {
    entries.set(
      normalize(path.relative(root, filePath)),
      crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex"),
    );
  }
  return entries;
}

function filesUnder(relativeRoot) {
  const absoluteRoot = path.join(root, relativeRoot);
  if (!fs.existsSync(absoluteRoot)) return [];
  const files = [];
  visit(absoluteRoot, files);
  return files;
}

function visit(directory, files) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const child = path.join(directory, entry.name);
    if (entry.isDirectory()) visit(child, files);
    else if (entry.isFile()) files.push(child);
  }
}

function runNpmScript(script) {
  const result = childProcess.spawnSync(
    process.env.ComSpec || "cmd.exe",
    ["/d", "/s", "/c", `npm.cmd run ${script}`],
    {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  if (result.error) throw result.error;
  assert.equal(
    result.status,
    0,
    `${script} 失败：\n${result.stdout || ""}\n${result.stderr || ""}`,
  );
}

function normalize(value) {
  return String(value).replaceAll("\\", "/");
}
