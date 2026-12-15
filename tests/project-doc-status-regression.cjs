#!/usr/bin/env node
"use strict";

// 公开文档检查：
// 1. 内部设计、成本模型、审计和研发状态记录不在公开仓库中；
// 2. 公开 Markdown 不引用这些内部文档、本地工单或 .generated-checks/ 下的文件；
// 3. 公开 Markdown 中的相对链接都能找到目标文件；
// 4. 公开 Markdown 没有可见乱码。

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");

for (const internalPath of ["docs", "SKILL.md", "SKILL.index.json", "tests/SKILL.md"]) {
  assert.equal(
    fs.existsSync(path.join(root, internalPath)),
    false,
    `${internalPath} 是内部研发文档，不得出现在公开仓库中。`,
  );
}

const markdownFiles = listTrackedMarkdown();
for (const required of ["README.md", "README.zh-CN.md", "doc/README.md", "doc/en/README.md"]) {
  assert.ok(markdownFiles.includes(required), `缺少公开文档：${required}`);
}

const forbiddenReferences = [
  /docs\/project\//u,
  /\bSKILL\.(?:md|index\.json)\b/u,
  /\.generated-checks\/work-orders/u,
  /fix-work-order|fix-batch-/u,
];
const mojibakePattern = createVisibleMojibakePattern();

for (const relativePath of markdownFiles) {
  const content = read(relativePath);
  for (const pattern of forbiddenReferences) {
    assert.doesNotMatch(content, pattern, `${relativePath} 不能引用内部文档、本地工单或本地检查目录：${pattern}`);
  }
  assert.doesNotMatch(content, mojibakePattern, `${relativePath} 不能包含可见乱码。`);
  for (const target of relativeLinks(content)) {
    const resolved = path.resolve(path.dirname(path.join(root, relativePath)), target);
    assert.ok(fs.existsSync(resolved), `${relativePath} 中的链接指向不存在的文件：${target}`);
  }
}

console.log(`公开文档检查通过：${markdownFiles.length} 个 Markdown 文件。`);

function listTrackedMarkdown() {
  const result = cp.spawnSync("git", ["ls-files", "-z", "--", "*.md"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
  });
  assert.equal(result.status, 0, result.stderr || "git ls-files 失败");
  return result.stdout
    .split("\0")
    .filter(Boolean)
    .map(item => item.replace(/\\/g, "/"))
    .filter(item => !item.includes("/third_party/"))
    .sort();
}

function relativeLinks(content) {
  const withoutCode = content.replace(/```[\s\S]*?```/gu, "").replace(/`[^`\n]*`/gu, "");
  const links = [];
  for (const match of withoutCode.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/gu)) {
    const raw = match[1].trim();
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/iu.test(raw)) continue;
    const target = decodeURI(raw.split("#")[0].split("?")[0]);
    if (target) links.push(target);
  }
  return links;
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}
