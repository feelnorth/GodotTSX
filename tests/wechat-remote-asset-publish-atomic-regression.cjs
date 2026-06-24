#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools", "publish-wechat-remote-assets", "publish-wechat-remote-assets.cjs"),
  "utf8",
);

assert.doesNotMatch(
  source,
  /fs\.copyFileSync\(\s*sourcePath\s*,\s*targetPath\s*\)/,
  "微信远程资源发布不能直接覆盖最终文件；开发工具或静态服务器读取中会在 Windows 上触发 EPERM 或半写入风险。",
);
assert.match(
  source,
  /function\s+publishFileAtomically\s*\(/,
  "微信远程资源发布必须通过 publishFileAtomically 先写临时文件再替换最终文件。",
);
assert.match(
  source,
  /fs\.renameSync\(\s*tempPath\s*,\s*targetPath\s*\)/,
  "微信远程资源发布必须用 renameSync 将完整临时文件切换为最终文件。",
);
assert.match(
  source,
  /fs\.rmSync\(\s*tempPath\s*,\s*\{\s*force:\s*true\s*\}\s*\)/,
  "微信远程资源发布失败后必须清理临时文件，避免远程目录残留无效资源。",
);

console.log("微信远程资源原子发布回归通过。");
