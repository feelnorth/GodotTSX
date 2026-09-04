#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const packageLock = readJson("package-lock.json");

assert.equal(
    packageJson.devDependencies?.typescript,
    "5.6.3",
    "TypeScript 编译器必须作为项目 devDependency 精确锁定，不能依赖全局 tsc。",
);
assert.equal(
    packageLock.packages?.[""]?.devDependencies?.typescript,
    packageJson.devDependencies.typescript,
    "package-lock 根依赖必须同步锁定 TypeScript。",
);

const lockedTypescript = packageLock.packages?.["node_modules/typescript"];
assert.ok(lockedTypescript, "package-lock 必须包含 node_modules/typescript。");
assert.equal(lockedTypescript.version, packageJson.devDependencies.typescript);
assert.equal(lockedTypescript.dev, true);
assert.deepEqual(lockedTypescript.bin, {
    tsc: "bin/tsc",
    tsserver: "bin/tsserver",
});

assert.match(packageJson.scripts.build, /\btsc\b/, "build 必须使用项目内 TypeScript 编译器。");
assert.match(packageJson.scripts.check, /\btsc\b/, "check 必须使用项目内 TypeScript 编译器。");
console.log("Node/TypeScript 工具链依赖门禁通过。");

function readJson(relativePath) {
    return JSON.parse(readText(relativePath));
}

function readText(relativePath) {
    return fs.readFileSync(path.join(root, relativePath), "utf8");
}
