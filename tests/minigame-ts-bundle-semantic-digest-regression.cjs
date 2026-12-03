#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const { createTsBundleDescriptor } = require("../tools/minigame-ts-bundle/minigame-ts-bundle.cjs");

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-ts-bundle-semantic-"));
try {
  const first = writePackageFixture(path.join(fixtureRoot, "first"), "2026-07-14T01:02:03.000Z");
  const second = writePackageFixture(path.join(fixtureRoot, "second"), "2026-07-14T04:05:06.000Z");
  const firstBundle = createTsBundleDescriptor(first);
  const secondBundle = createTsBundleDescriptor(second);

  assert.notEqual(firstBundle.manifestDigest, secondBundle.manifestDigest);
  assert.equal(firstBundle.digest, secondBundle.digest);
  assert.deepEqual(firstBundle.modules.map(module => module.path), ["entry.js", "runtime/module.js"]);

  fs.writeFileSync(path.join(second.packageRoot, "jsbradge_minigame_js_resources", "entry.js"), "module.exports = 'changed';\n", "utf8");
  const changedBundle = createTsBundleDescriptor(second);
  assert.notEqual(changedBundle.digest, firstBundle.digest);

  for (const [name, resources, diagnostic] of [
    ["非数组", "entry.js", /resources.*数组/],
    ["空数组", [], /resources.*不能为空/],
    ["空字符串", [""], /resources\[0\].*非空字符串/],
    ["非字符串", [42], /resources\[0\].*非空字符串/],
    ["重复模块", ["entry.js", "entry.js"], /重复.*entry\.js/],
    ["上级路径", ["../outside.js"], /路径遍历|不得包含/],
    ["绝对路径", [path.join(fixtureRoot, "outside.js")], /相对路径/],
    ["反斜杠", ["runtime\\module.js"], /反斜杠/],
  ]) {
    const invalid = writePackageFixture(path.join(fixtureRoot, `invalid-${name}`), "2026-07-14T05:06:07.000Z");
    writeResources(invalid, resources);
    assert.throws(
      () => createTsBundleDescriptor(invalid),
      diagnostic,
      `TS bundle 必须拒绝 resources ${name}。`,
    );
  }

  const outsideManifestPath = path.join(fixtureRoot, "outside-manifest.json");
  fs.writeFileSync(outsideManifestPath, `${JSON.stringify({ resources: ["outside.js"] })}\n`, "utf8");
  fs.writeFileSync(path.join(fixtureRoot, "outside.js"), "module.exports = 'outside';\n", "utf8");
  const manifestLink = writePackageFixture(path.join(fixtureRoot, "manifest-link"), "2026-07-14T06:07:08.000Z");
  const manifestLinkPath = path.join(manifestLink.packageRoot, manifestLink.manifest);
  fs.rmSync(manifestLinkPath);
  fs.symlinkSync(outsideManifestPath, manifestLinkPath, "file");
  assert.throws(
    () => createTsBundleDescriptor(manifestLink),
    /真实路径.*包根目录|符号链接.*越界/,
    "TS bundle 必须拒绝指向包外的 manifest 符号链接。",
  );

  const moduleLink = writePackageFixture(path.join(fixtureRoot, "module-link"), "2026-07-14T07:08:09.000Z");
  const moduleLinkPath = path.join(moduleLink.packageRoot, "jsbradge_minigame_js_resources", "link.js");
  fs.symlinkSync(path.join(fixtureRoot, "outside.js"), moduleLinkPath, "file");
  writeResources(moduleLink, ["entry.js", "link.js"]);
  assert.throws(
    () => createTsBundleDescriptor(moduleLink),
    /真实路径.*资源根目录|符号链接.*越界/,
    "TS bundle 必须拒绝指向资源根外的 module 符号链接。",
  );

  for (const packageTool of [
    "tools/package-wechat-minigame/package-wechat-minigame.cjs",
    "tools/package-douyin-minigame/package-douyin-minigame.cjs",
  ]) {
    assert.match(
      fs.readFileSync(path.join(root, packageTool), "utf8"),
      /createTsBundleDescriptor/,
      `${packageTool}必须使用共享的 TS 包语义摘要辅助函数。`,
    );
  }
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log("小游戏 TS 包语义摘要回归测试通过。");

function writePackageFixture(packageRoot, generatedAt) {
  const resourceRoot = path.join(packageRoot, "jsbradge_minigame_js_resources");
  fs.mkdirSync(path.join(resourceRoot, "runtime"), { recursive: true });
  fs.writeFileSync(path.join(resourceRoot, "entry.js"), "module.exports = 'stable';\n", "utf8");
  fs.writeFileSync(path.join(resourceRoot, "runtime", "module.js"), "module.exports = 'runtime';\n", "utf8");
  fs.writeFileSync(
    path.join(resourceRoot, "jsbradge.minigame-resources.json"),
    `${JSON.stringify({ generatedAt, resources: ["runtime/module.js", "entry.js"] }, null, 2)}\n`,
    "utf8",
  );
  return {
    packageRoot,
    source: "portable/sample-game",
    manifest: "jsbradge_minigame_js_resources/jsbradge.minigame-resources.json",
  };
}

function writeResources(fixture, resources) {
  fs.writeFileSync(
    path.join(fixture.packageRoot, fixture.manifest),
    `${JSON.stringify({ generatedAt: "2026-07-14T08:09:10.000Z", resources }, null, 2)}\n`,
    "utf8",
  );
}
