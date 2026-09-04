#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const toolPath = path.join(root, "tools", "publish-wechat-remote-assets", "publish-wechat-remote-assets.cjs");
const source = fs.readFileSync(toolPath, "utf8");

assertChineseErrorLiterals(source);

assert.doesNotMatch(
  source,
  /fs\.copyFileSync\(\s*sourcePath\s*,\s*targetPath\s*\)/,
  "微信远程资源发布不能直接覆盖最终文件，必须避免读取到半写入文件。",
);
assert.match(source, /function\s+publishFileAtomically\s*\(/);
assert.match(source, /fs\.renameSync\(\s*tempPath\s*,\s*targetPath\s*\)/);
assert.match(source, /fs\.rmSync\(\s*tempPath\s*,\s*\{\s*force:\s*true\s*\}\s*\)/);
assert.match(source, /loadMiniGameProjectConfig/, "微信远程发布器必须通过显式项目配置取得真实 Web 构建目录。");
assert.doesNotMatch(source, /godot-js-bridge-demo/, "微信远程发布器不得回退到示例项目路径。");

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jsbradge-wechat-publisher-external-"));
try {
  const projectRoot = path.join(fixtureRoot, "real-project-directory");
  const sourceRoot = path.join(projectRoot, "build", "web");
  const packageDir = path.join(projectRoot, "build", "wechat-output");
  const sourcePath = path.join(sourceRoot, "index.pck");
  const resourceDir = path.join(projectRoot, "game-ts");
  const configPath = path.join(projectRoot, "jsbradge.minigame.json");
  const manifestPath = path.join(packageDir, "jsbradge.package.json");
  const projectId = "external-publisher-fixture";
  const mainScene = "res://scenes/main.tscn";
  fs.mkdirSync(sourceRoot, { recursive: true });
  fs.mkdirSync(resourceDir, { recursive: true });
  fs.mkdirSync(packageDir, { recursive: true });
  fs.writeFileSync(sourcePath, "ABCD", "utf8");
  writeJson(configPath, {
    schemaVersion: 1,
    projectId,
    projectName: "human-readable-name-not-a-directory",
    profileName: "publisher-fixture",
    mainScene,
    resourceSourceDir: "game-ts",
    webBuildDir: "build/web",
    commercialProbe: {
      probeId: "publisher-primary-action",
      event: "publisher-action",
      handler: "PublisherController.onAction",
      targetType: "PublisherController",
      expectedResult: "publisher-ok",
    },
    platforms: {
      wechat: { appId: "touristappid", outputDir: "build/wechat-output" },
    },
  });
  const projectConfigSha256 = sha256File(configPath);
  const validManifest = {
    source: "human-readable-name-not-a-directory/build/web",
    project: { id: projectId, configSha256: projectConfigSha256, mainScene },
    wechat: { remoteAssetBaseUrl: "https://cdn.example.com/game" },
    assets: [{
      source: "index.pck",
      target: "godot/index.pck",
      packaging: "remote",
      size: 4,
      sha256: sha256File(sourcePath),
    }],
  };

  writeJson(manifestPath, validManifest);
  const validOutputDir = path.join(fixtureRoot, "published-valid");
  const validResult = runPublisher({ configPath, manifestPath, outputDir: validOutputDir });
  assert.equal(
    validResult.status,
    0,
    `框架外项目必须从显式配置的 webBuildDir 发布，不能解析诊断 source：\n${validResult.stdout}\n${validResult.stderr}`,
  );
  assert.equal(fs.readFileSync(path.join(validOutputDir, "godot", "index.pck"), "utf8"), "ABCD");

  writeJson(manifestPath, {
    ...validManifest,
    assets: [{ ...validManifest.assets[0], sha256: crypto.createHash("sha256").update("WXYZ").digest("hex") }],
  });
  const hashMismatchOutputDir = path.join(fixtureRoot, "published-hash-mismatch");
  const result = runPublisher({ configPath, manifestPath, outputDir: hashMismatchOutputDir });

  assert.notEqual(result.status, 0, "同大小但哈希不一致的远程资源必须拒绝发布。");
  assert.match(
    `${result.stdout || ""}\n${result.stderr || ""}`,
    /发布前.*SHA-256.*不匹配：godot\/index\.pck/,
  );

  for (const mismatch of [
    { name: "project-id", project: { id: "another-project" }, diagnostic: /项目 ID 不匹配/ },
    { name: "config-sha", project: { configSha256: "0".repeat(64) }, diagnostic: /配置 SHA-256 不匹配/ },
    { name: "main-scene", project: { mainScene: "res:\/\/scenes\/other.tscn" }, diagnostic: /主场景不匹配/ },
  ]) {
    writeJson(manifestPath, {
      ...validManifest,
      project: { ...validManifest.project, ...mismatch.project },
    });
    const mismatchOutputDir = path.join(fixtureRoot, `published-${mismatch.name}`);
    const sentinelPath = path.join(mismatchOutputDir, "不得删除.txt");
    fs.mkdirSync(mismatchOutputDir, { recursive: true });
    fs.writeFileSync(sentinelPath, mismatch.name, "utf8");
    const mismatchResult = runPublisher({ configPath, manifestPath, outputDir: mismatchOutputDir });
    assert.notEqual(mismatchResult.status, 0, `${mismatch.name} 不匹配时必须拒绝发布。`);
    assert.match(`${mismatchResult.stdout}\n${mismatchResult.stderr}`, mismatch.diagnostic);
    assert.equal(fs.readFileSync(sentinelPath, "utf8"), mismatch.name, `${mismatch.name} 拒绝时不得删除已有输出。`);
    assert.equal(fs.existsSync(path.join(mismatchOutputDir, "godot", "index.pck")), false, `${mismatch.name} 拒绝时不得发布资源。`);
    assert.equal(fs.existsSync(path.join(mismatchOutputDir, "jsbradge.remote-assets.json")), false, `${mismatch.name} 拒绝时不得写发布清单。`);
  }

  writeJson(manifestPath, validManifest);
  const missingConfigOutputDir = path.join(fixtureRoot, "published-missing-config");
  const missingConfigResult = runPublisher({ manifestPath, outputDir: missingConfigOutputDir });
  assert.notEqual(missingConfigResult.status, 0, "缺少显式项目配置时必须 fail-closed。");
  assert.match(
    `${missingConfigResult.stdout}\n${missingConfigResult.stderr}`,
    /JSBRADGE_GODOT_PROJECT_PATH|JSBRADGE_MINIGAME_CONFIG/,
  );
  assert.equal(fs.existsSync(missingConfigOutputDir), false, "缺少显式配置时不得创建发布目录。");
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

console.log("微信远程资源原子发布与哈希校验回归通过。");

function runPublisher({ configPath, manifestPath, outputDir }) {
  const env = { ...process.env };
  delete env.JSBRADGE_GODOT_PROJECT_PATH;
  delete env.JSBRADGE_MINIGAME_CONFIG;
  if (configPath) {
    env.JSBRADGE_MINIGAME_CONFIG = configPath;
  }
  env.WECHAT_MINIGAME_PACKAGE_MANIFEST = manifestPath;
  env.WECHAT_MINIGAME_REMOTE_ASSET_OUTPUT_DIR = outputDir;
  return childProcess.spawnSync(process.execPath, [toolPath], {
    cwd: root,
    encoding: "utf8",
    env,
  });
}

function writeJson(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertChineseErrorLiterals(sourceText) {
  for (const pattern of [
    /new Error\(\s*"([^"\r\n]*)"/g,
    /new Error\(\s*'([^'\r\n]*)'/g,
    /new Error\(\s*`([^`\r\n]*)`/g,
  ]) {
    for (const match of sourceText.matchAll(pattern)) {
      assert.match(match[1], /[\u3400-\u9fff]/, `publisher 用户可见错误必须包含中文：${match[1]}`);
    }
  }
}
