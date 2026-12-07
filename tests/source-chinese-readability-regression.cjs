#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { createVisibleMojibakePattern } = require("./helpers/chinese-readability.cjs");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
assert.equal(
  packageJson.scripts["test:source-chinese-readability"],
  "node tests/source-chinese-readability-regression.cjs",
);

const checkedFiles = [
  ...walk("doc").filter(file => /\.(?:json|md)$/i.test(file)),
  ...walk("docs").filter(file => /\.(?:json|md)$/i.test(file)),
  "README.md",
  "SKILL.md",
  "tests/SKILL.md",
  "tests/project-doc-status-regression.cjs",
  "tests/source-chinese-readability-regression.cjs",
  "tests/windows-v8-active-route-regression.cjs",
];
const mojibakePattern = createVisibleMojibakePattern();
for (const relativePath of checkedFiles) {
  const content = read(relativePath);
  assert.doesNotMatch(content, mojibakePattern, `${relativePath} 不能包含可见乱码。`);
  assert.doesNotMatch(content, /\?{3,}/u, `${relativePath} 不能包含连续问号占位。`);
}

console.log("中文可读性门禁通过。");

function walk(relativeDirectory) {
  const absoluteDirectory = path.join(root, relativeDirectory);
  const files = [];
  for (const entry of fs.readdirSync(absoluteDirectory, { withFileTypes: true })) {
    const relativePath = path.join(relativeDirectory, entry.name).replace(/\\/g, "/");
    if (entry.isDirectory()) files.push(...walk(relativePath));
    else files.push(relativePath);
  }
  return files;
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readJson(relativePath) {
  return JSON.parse(read(relativePath));
}
