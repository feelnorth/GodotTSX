const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { loadMiniGameProjectConfig } = require("../tools/minigame-project-config/minigame-project-config.cjs");
const { rewriteMiniGameGodotTsxSpecifiers } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");
const ts = require("typescript");

// 回归验证：小游戏嵌套目录脚本中的裸模块导入必须改写为相对 godottsx/*.js 路径（兼容微信无 node_modules 向上回溯及抖音单模块身份），且不得误改非导入字面量。
{
  assert.equal(
    rewriteMiniGameGodotTsxSpecifiers(ts, "const g = require('godottsx/godot');\n", "entry.js"),
    "const g = require('godottsx/godot');\n",
    "根目录 entry.js 的 godottsx/godot 应保持原样不改写。",
  );
  assert.equal(
    rewriteMiniGameGodotTsxSpecifiers(ts, 'const g = require("godottsx");\n', "entry.js"),
    'const g = require("./godottsx/godot.js");\n',
    "根目录裸导入 godottsx 必须改写为 ./godottsx/godot.js。",
  );
  assert.equal(
    rewriteMiniGameGodotTsxSpecifiers(
      ts,
      'const g = require("godottsx/godot");\nconst s = require(\'godottsx/struct-view\');\nconst label = "godottsx/godot";\n',
      "scripts/Main.js",
    ),
    'const g = require("../godottsx/godot.js");\nconst s = require(\'../godottsx/struct-view.js\');\nconst label = "godottsx/godot";\n',
    "一级子目录脚本必须将 godottsx/* 改写为 ../godottsx/*.js 且不误改普通字符串字面量。",
  );
  assert.equal(
    rewriteMiniGameGodotTsxSpecifiers(
      ts,
      'import { Timer } from "godottsx/godot";\nexport * from "godottsx/godot";\n',
      "scripts/gameplay/Mob.js",
    ),
    'import { Timer } from "../../godottsx/godot.js";\nexport * from "../../godottsx/godot.js";\n',
    "多级子目录脚本的 ESM import/export 也必须正确计算相对路径层级。",
  );
}

const root = path.resolve(__dirname, "..");
const sources = [
  "tools/package-wechat-minigame/package-wechat-minigame.cjs",
  "tools/package-douyin-minigame/package-douyin-minigame.cjs",
].map(relativePath => ({
  relativePath,
  source: fs.readFileSync(path.join(root, relativePath), "utf8"),
}));

for (const { relativePath, source } of sources) {
  assert.match(
    source,
    /minigame-project-config/,
    `${relativePath} 必须通过统一项目配置解析器读取项目、场景、业务资源和平台配置。`,
  );
  assert.doesNotMatch(source, /profile\.name\s*!==\s*["']runtime-probe["']/);
  assert.doesNotMatch(source, /requires?\s+the\s+runtime-probe\s+profile/i);
  assert.doesNotMatch(source, /classId:\s*1026|methodId:\s*213012/);
  assert.doesNotMatch(source, /CommercialAuthoringDemo\.ts/);
  assert.doesNotMatch(source, /const\s+douyinAppId\s*=\s*["']tt/);
  assert.doesNotMatch(
    source,
    /sanitizeCommercialMiniGameResources/,
    `${relativePath} 不得在打包阶段改写业务 JavaScript。`,
  );
  assert.doesNotMatch(
    source,
    /godot-js-bridge-demo/,
    `${relativePath} 的通用打包产物和启动诊断不得写死验证工程。`,
  );
  assert.doesNotMatch(
    source,
    /validateCommercialManifestAgainstLegacyContract/,
    `${relativePath} 不得通过篡改待校验 manifest 来兼容旧示例契约。`,
  );
}

const commercialManifestSource = fs.readFileSync(
  path.join(root, "mini-game-host", "shared-sdk", "commercial-manifest.js"),
  "utf8",
);
assert.doesNotMatch(
  commercialManifestSource,
  /godot-js-bridge-demo/,
  "共享 commercial manifest 校验器不得要求固定示例项目路径。",
);

const resourceBuilderSource = fs.readFileSync(
  path.join(root, "tools", "build-minigame-js-resources", "build-minigame-js-resources.cjs"),
  "utf8",
);
const diagnosticSources = [
  ...sources,
  {
    relativePath: "tools/minigame-project-config/minigame-project-config.cjs",
    source: fs.readFileSync(path.join(root, "tools", "minigame-project-config", "minigame-project-config.cjs"), "utf8"),
  },
  {
    relativePath: "tools/build-minigame-js-resources/build-minigame-js-resources.cjs",
    source: resourceBuilderSource,
  },
  {
    relativePath: "mini-game-host/shared-sdk/commercial-manifest.js",
    source: commercialManifestSource,
  },
  {
    relativePath: "wechat-host/godottsx-minigame-compat.js",
    source: fs.readFileSync(path.join(root, "wechat-host", "godottsx-minigame-compat.js"), "utf8"),
  },
];

for (const { relativePath, source } of diagnosticSources) {
  assertChineseErrorLiterals(relativePath, source);
  assertChineseCommercialManifestDiagnostics(relativePath, source);
  for (const diagnostic of [
    "Invalid Godot Web export metadata",
    "Missing Godot Web export file",
    "Commercial WeChat package",
    "Godot Engine constructor was not exposed",
    "Godot start failed",
    "Timed out waiting for Godot",
    "unsupported typed ABI",
    "native Array wrapper is unavailable",
    "large response or single-execution invariant failed",
    "Invalid WECHAT_MINIGAME",
    "Douyin commercial package",
    "Missing file:",
    "Missing directory:",
  ]) {
    assert.doesNotMatch(source, new RegExp(diagnostic.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${relativePath} 的用户可见诊断必须使用中文：${diagnostic}`);
  }
}

assert.doesNotMatch(
  resourceBuilderSource,
  /rewriteGodotTSXGodotRequires|relativeRequirePath/,
  "小游戏资源构建器不得以正则或路径替换方式改写业务 require。",
);
assert.match(
  resourceBuilderSource,
  /node_modules["']?\s*,\s*["']godottsx|node_modules\/godottsx/,
  "小游戏资源构建器必须提供标准 godottsx 模块解析布局。",
);

const webExportGeneratorSource = fs.readFileSync(path.join(root, "tests", "run-godot-web-export.cjs"), "utf8");
assert.match(webExportGeneratorSource, /projectId:\s*miniGameConfig\.projectId/);
assert.match(webExportGeneratorSource, /projectConfigSha256:\s*crypto\.createHash\("sha256"\)/);

assert.throws(
  () => loadMiniGameProjectConfig({ frameworkRoot: root, platform: "wechat", env: {} }),
  /GODOTTSX_GODOT_PROJECT_PATH|GODOTTSX_MINIGAME_CONFIG/,
  "通用打包入口缺少显式项目上下文时必须 fail-closed，不能隐式选择 demo。",
);

const splitIdentityRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-split-project-identity-"));
try {
  const projectARoot = path.join(splitIdentityRoot, "project-a");
  const projectBRoot = path.join(splitIdentityRoot, "project-b");
  for (const projectRoot of [projectARoot, projectBRoot]) {
    fs.mkdirSync(path.join(projectRoot, "game-ts"), { recursive: true });
    fs.writeFileSync(path.join(projectRoot, "game-ts", "entry.js"), "module.exports = {};\n", "utf8");
  }
  const projectAConfigPath = path.join(projectARoot, "godottsx.minigame.json");
  fs.writeFileSync(projectAConfigPath, `${JSON.stringify({
    schemaVersion: 1,
    projectId: "split-project-a",
    projectName: "split-project-a",
    commercialProbe: createFixtureCommercialProbe("split-a"),
    mainScene: "res://main.tscn",
    resourceSourceDir: "game-ts",
    webBuildDir: "build/web",
    platforms: {
      wechat: { appId: "touristappid", outputDir: "build/wechatgame" },
      douyin: { appId: "tt-split-a", outputDir: "build/douyingame" },
    },
  }, null, 2)}\n`, "utf8");

  assert.throws(
    () => loadMiniGameProjectConfig({
      frameworkRoot: root,
      platform: "wechat",
      env: {
        GODOTTSX_GODOT_PROJECT_PATH: projectBRoot,
        GODOTTSX_MINIGAME_CONFIG: projectAConfigPath,
      },
    }),
    /必须指向同一项目|不能同时指向不同项目/,
    "A 配置与 B 项目根组合必须在解析项目文件前 fail-closed。",
  );

  const sameProject = loadMiniGameProjectConfig({
    frameworkRoot: root,
    platform: "wechat",
    env: {
      GODOTTSX_GODOT_PROJECT_PATH: projectARoot,
      GODOTTSX_MINIGAME_CONFIG: projectAConfigPath,
    },
  });
  assert.equal(sameProject.projectId, "split-project-a", "两个显式入口指向同一项目时必须允许加载。");
} finally {
  fs.rmSync(splitIdentityRoot, { recursive: true, force: true });
}

const fixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-generic-minigame-project-"));
try {
  const resourcesDir = path.join(fixtureRoot, "game-ts");
  const configuredOutput = path.join(fixtureRoot, "build", "custom-wechat-output");
  fs.mkdirSync(resourcesDir, { recursive: true });
  fs.writeFileSync(path.join(resourcesDir, "entry.js"), "globalThis.GenericGame = class GenericGame {};\n", "utf8");
  fs.writeFileSync(path.join(fixtureRoot, "project.godot"), "[application]\nconfig/name=\"GenericFixture\"\n", "utf8");
  fs.writeFileSync(path.join(fixtureRoot, "main.tscn"), "[gd_scene format=3]\n\n[node name=\"GenericMain\" type=\"Node\"]\n", "utf8");
  fs.writeFileSync(path.join(fixtureRoot, "godottsx.minigame.json"), `${JSON.stringify({
      schemaVersion: 1,
      projectId: "generic-fixture-project",
      projectName: "generic-fixture",
    commercialProbe: createFixtureCommercialProbe("generic"),
    profileName: "generic",
    mainScene: "res://main.tscn",
    resourceSourceDir: "game-ts",
    webBuildDir: "build/web",
    platforms: {
      wechat: { appId: "touristappid", outputDir: "build/wechatgame", orientation: "landscape" },
      douyin: { appId: "tt-fixture", outputDir: "build/douyingame", orientation: "landscape" },
    },
  }, null, 2)}\n`, "utf8");

  const loaded = loadMiniGameProjectConfig({
    frameworkRoot: root,
    platform: "wechat",
    env: {
      GODOTTSX_MINIGAME_CONFIG: path.join(fixtureRoot, "godottsx.minigame.json"),
      GODOTTSX_MINIGAME_OUTPUT_DIR: configuredOutput,
    },
  });
  assert.equal(loaded.projectRoot, fixtureRoot);
  assert.equal(loaded.projectName, "generic-fixture");
  assert.equal(loaded.mainScene, "res://main.tscn");
  assert.equal(loaded.resourceSourceDir, resourcesDir);
  assert.equal(loaded.webBuildLabel, "build/web", "框架外项目必须保留可移植 Web 构建诊断标签。");
  assert.equal(loaded.outputDir, configuredOutput);
  assert.throws(
    () => loadMiniGameProjectConfig({
      frameworkRoot: root,
      platform: "wechat",
      env: {
        GODOTTSX_MINIGAME_CONFIG: path.join(fixtureRoot, "godottsx.minigame.json"),
        GODOTTSX_MINIGAME_OUTPUT_DIR: path.join(fixtureRoot, "..", "outside-project"),
      },
    }),
    /build/,
    "小游戏输出目录必须限制在当前项目 build 目录内。",
  );

  const overlapConfigPath = path.join(fixtureRoot, "godottsx.overlap.minigame.json");
  const overlapCases = [
    {
      name: "输出目录等于 Web 导出目录",
      resourceSourceDir: "game-ts",
      webBuildDir: "build/web/export",
      outputDir: "build/web/export",
    },
    {
      name: "输出目录是 Web 导出目录的祖先",
      resourceSourceDir: "game-ts",
      webBuildDir: "build/web/export",
      outputDir: "build/web",
    },
    {
      name: "输出目录是 Web 导出目录的后代",
      resourceSourceDir: "game-ts",
      webBuildDir: "build/web/export",
      outputDir: "build/web/export/package",
    },
    {
      name: "输出目录等于业务资源目录",
      resourceSourceDir: "build/resources/source",
      webBuildDir: "build/web/export",
      outputDir: "build/resources/source",
    },
    {
      name: "输出目录是业务资源目录的祖先",
      resourceSourceDir: "build/resources/source",
      webBuildDir: "build/web/export",
      outputDir: "build/resources",
    },
    {
      name: "输出目录是业务资源目录的后代",
      resourceSourceDir: "build/resources/source",
      webBuildDir: "build/web/export",
      outputDir: "build/resources/source/package",
    },
  ];
  for (const overlapCase of overlapCases) {
    const sourceDir = path.join(fixtureRoot, overlapCase.resourceSourceDir);
    const candidateOutputDir = path.join(fixtureRoot, overlapCase.outputDir);
    const sentinelPath = path.join(candidateOutputDir, "不得删除.txt");
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.mkdirSync(candidateOutputDir, { recursive: true });
    fs.writeFileSync(sentinelPath, overlapCase.name, "utf8");
    fs.writeFileSync(overlapConfigPath, `${JSON.stringify({
      schemaVersion: 1,
      projectId: "overlap-fixture-project",
      projectName: "overlap-fixture",
      commercialProbe: createFixtureCommercialProbe("overlap"),
      profileName: "overlap",
      mainScene: "res://main.tscn",
      resourceSourceDir: overlapCase.resourceSourceDir,
      webBuildDir: overlapCase.webBuildDir,
      platforms: {
        wechat: { appId: "touristappid", outputDir: overlapCase.outputDir },
        douyin: { appId: "tt-overlap", outputDir: overlapCase.outputDir },
      },
    }, null, 2)}\n`, "utf8");
    assert.throws(
      () => loadMiniGameProjectConfig({
        frameworkRoot: root,
        platform: "wechat",
        env: { GODOTTSX_MINIGAME_CONFIG: overlapConfigPath },
      }),
      /重叠|祖先|后代|Web 导出|业务资源/,
      `${overlapCase.name}时必须 fail-closed。`,
    );
    assert.equal(fs.readFileSync(sentinelPath, "utf8"), overlapCase.name, `${overlapCase.name}被拒绝时不得删除已有文件。`);
    for (const [platform, packagerRelativePath] of [
      ["wechat", "tools/package-wechat-minigame/package-wechat-minigame.cjs"],
      ["douyin", "tools/package-douyin-minigame/package-douyin-minigame.cjs"],
    ]) {
      const result = runPackager(packagerRelativePath, overlapConfigPath, candidateOutputDir);
      assert.notEqual(result.status, 0, `${platform} ${overlapCase.name}时必须拒绝打包。`);
      assert.match(`${result.stdout}\n${result.stderr}`, /输出目录不得与.*目录重叠/, `${platform} 必须报告明确的目录重叠原因。`);
      assert.equal(fs.readFileSync(sentinelPath, "utf8"), overlapCase.name, `${platform} ${overlapCase.name}被拒绝时不得删除已有文件。`);
    }
  }
} finally {
  fs.rmSync(fixtureRoot, { recursive: true, force: true });
}

const packageFixtureRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-package-project-external-"));
try {
  const fixtureProjectId = "fixture-project-alpha";
  const fixtureProjectName = "independent-fixture";
  const fixtureProfileName = "fixture-profile";
  const fixtureMainScene = "res://scenes/fixture_main.tscn";
  const fixtureResourceDir = path.join(packageFixtureRoot, "game-ts");
  const fixtureWebBuildDir = path.join(packageFixtureRoot, "build", "web");
  const fixtureConfigPath = path.join(packageFixtureRoot, "godottsx.minigame.json");
  const fixtureBusinessJs = path.join(fixtureResourceDir, "entry.js");
  const expectedBusinessJs = [
    "const godot = require('godottsx/godot');",
    "module.exports = { project: 'fixture', godotExportCount: Object.keys(godot).length };",
    "",
  ].join("\n");

  fs.mkdirSync(path.join(packageFixtureRoot, "scenes"), { recursive: true });
  fs.mkdirSync(path.join(packageFixtureRoot, "scripts"), { recursive: true });
  fs.mkdirSync(fixtureResourceDir, { recursive: true });
  fs.writeFileSync(path.join(packageFixtureRoot, "project.godot"), "[application]\nconfig/name=\"IndependentFixture\"\n", "utf8");
  fs.writeFileSync(
    path.join(packageFixtureRoot, "scenes", "fixture_main.tscn"),
    "[gd_scene load_steps=2 format=3]\n\n[ext_resource type=\"Script\" path=\"res://scripts/fixture.ts\" id=\"1\"]\n\n[node name=\"FixtureMain\" type=\"Node\"]\nscript = ExtResource(\"1\")\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(packageFixtureRoot, "scripts", "fixture.ts"),
    '@gdclass("FixtureController")\nexport class FixtureController {}\n',
    "utf8",
  );
  fs.writeFileSync(fixtureBusinessJs, expectedBusinessJs, "utf8");
  fs.cpSync(path.join(root, "godot-js-bridge-demo", "build", "web"), fixtureWebBuildDir, { recursive: true });
  const fixtureRuntimeDir = path.join(packageFixtureRoot, "addons", "godottsx_runtime", "bin", "web", "release");
  fs.mkdirSync(fixtureRuntimeDir, { recursive: true });
  const fixtureRuntimeSourcePath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "web",
    "release",
    "godottsx_runtime.wasm",
  );
  for (const filename of ["godottsx_runtime.wasm", "godottsx_runtime.wasm.provenance.json"]) {
    fs.copyFileSync(
      path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web", "release", filename),
      path.join(fixtureRuntimeDir, filename),
    );
  }
  const webExportMetadataPath = path.join(fixtureWebBuildDir, "godottsx.web-export.json");
  const webExportMetadata = JSON.parse(fs.readFileSync(webExportMetadataPath, "utf8"));
  if (webExportMetadata.wasmMode !== "static-single-wasm") {
    fs.copyFileSync(fixtureRuntimeSourcePath, path.join(fixtureWebBuildDir, "godottsx_runtime.wasm"));
  }
  fs.writeFileSync(fixtureConfigPath, `${JSON.stringify({
    schemaVersion: 1,
    projectId: fixtureProjectId,
    projectName: fixtureProjectName,
    commercialProbe: createFixtureCommercialProbe("fixture"),
    profileName: fixtureProfileName,
    displayName: "独立项目夹具",
    mainScene: fixtureMainScene,
    resourceSourceDir: "game-ts",
    webBuildDir: "build/web",
    platforms: {
      wechat: { appId: "touristappid", outputDir: "build/default-wechat", orientation: "landscape" },
      douyin: { appId: "ttfixtureproject001", outputDir: "build/default-douyin", orientation: "landscape" },
    },
  }, null, 2)}\n`, "utf8");

  webExportMetadata.projectId = fixtureProjectId;
  webExportMetadata.projectConfigSha256 = sha256File(fixtureConfigPath);
  webExportMetadata.profile = fixtureProfileName;
  webExportMetadata.mainScene = fixtureMainScene;
  fs.writeFileSync(webExportMetadataPath, `${JSON.stringify(webExportMetadata, null, 2)}\n`, "utf8");

  for (const [platform, packagerRelativePath] of [
    ["wechat", "tools/package-wechat-minigame/package-wechat-minigame.cjs"],
    ["douyin", "tools/package-douyin-minigame/package-douyin-minigame.cjs"],
  ]) {
    for (const mismatch of [
      { name: "project-id", metadata: { projectId: "fixture-project-from-another-export" }, diagnostic: /Web 导出项目 ID 不匹配/ },
      { name: "config-sha", metadata: { projectConfigSha256: "0".repeat(64) }, diagnostic: /项目配置 SHA-256 不匹配/ },
      { name: "profile", metadata: { profile: "other-profile" }, diagnostic: /Web 导出 profile 不匹配/ },
      { name: "main-scene", metadata: { mainScene: "res:\/\/scenes\/other_main.tscn" }, diagnostic: /Web 导出主场景不匹配/ },
    ]) {
      const mixedOutputDir = path.join(packageFixtureRoot, "build", `mixed-${platform}-${mismatch.name}`);
      const sentinelPath = path.join(mixedOutputDir, "不得删除.txt");
      fs.mkdirSync(mixedOutputDir, { recursive: true });
      fs.writeFileSync(sentinelPath, platform, "utf8");
      fs.writeFileSync(webExportMetadataPath, `${JSON.stringify({
        ...webExportMetadata,
        ...mismatch.metadata,
      }, null, 2)}\n`, "utf8");
      const mixedResult = runPackager(packagerRelativePath, fixtureConfigPath, mixedOutputDir);
      assert.notEqual(
        mixedResult.status,
        0,
        `${platform} 必须拒绝 ${mismatch.name} 不匹配的混合项目 Web 导出。`,
      );
      assert.match(
        `${mixedResult.stdout}\n${mixedResult.stderr}`,
        mismatch.diagnostic,
        `${platform} 必须因 ${mismatch.name} 不匹配而拒绝，不能由无关错误碰巧挡住。`,
      );
      assert.equal(fs.readFileSync(sentinelPath, "utf8"), platform, `${platform} 拒绝 ${mismatch.name} 不匹配前不得删除输出目录。`);
    }
  }
  fs.writeFileSync(webExportMetadataPath, `${JSON.stringify(webExportMetadata, null, 2)}\n`, "utf8");

  const sourceBusinessSha256 = sha256File(fixtureBusinessJs);
  assert.notEqual(
    path.basename(packageFixtureRoot),
    fixtureProjectName,
    "fixture 的 projectName 必须与真实目录名不同，防止测试继续把项目名称误当路径。",
  );
  for (const [platform, packagerRelativePath, outputDirName] of [
    ["wechat", "tools/package-wechat-minigame/package-wechat-minigame.cjs", "custom-wechat"],
    ["douyin", "tools/package-douyin-minigame/package-douyin-minigame.cjs", "custom-douyin"],
  ]) {
    const outputDir = path.join(packageFixtureRoot, "build", outputDirName);
    const result = runPackager(packagerRelativePath, fixtureConfigPath, outputDir);
    assert.equal(result.status, 0, `${platform} 独立项目打包失败：\n${result.stdout}\n${result.stderr}`);
    const packageManifest = readJson(path.join(outputDir, "godottsx.package.json"));
    const projectConfig = readJson(path.join(outputDir, "project.config.json"));
    assert.equal(projectConfig.projectname, fixtureProjectName, `${platform} 产物必须保留当前项目身份。`);
    assert.equal(packageManifest.profile.projectName, fixtureProjectName, `${platform} 主清单必须保留当前项目身份。`);
    assert.equal(packageManifest.profile.projectId, fixtureProjectId, `${platform} 主清单必须保留稳定项目 ID。`);
    assert.equal(packageManifest.profile.projectConfigSha256, sha256File(fixtureConfigPath), `${platform} 主清单必须保留项目配置 SHA-256。`);
    assert.equal(packageManifest.profile.name, fixtureProfileName, `${platform} 清单必须保留当前项目 profile。`);
    assert.equal(packageManifest.profile.godotMainScene, fixtureMainScene, `${platform} 清单必须保留当前项目主场景。`);
    assert.match(packageManifest.profile.resourceSourceDir, /game-ts$/, `${platform} 清单必须保留当前项目资源路径。`);
    if (platform === "wechat") {
      assert.equal(packageManifest.source, "build/web", "微信 source 只能使用配置加载器提供的可移植标签。");
    }
    assert.equal(
      packageManifest.godot.dispatcher.sourceAudit.webExportMetadataSource,
      "build/web/godottsx.web-export.json",
      `${platform} Web metadataSource 不能由 projectName 拼接。`,
    );
    assert.equal(
      sha256File(path.join(outputDir, "godottsx_minigame_js_resources", "entry.js")),
      sourceBusinessSha256,
      `${platform} 打包不得改写业务 JavaScript。`,
    );
    const packagedBusinessJs = path.join(outputDir, "godottsx_minigame_js_resources", "entry.js");
    const moduleProbe = spawnSync(process.execPath, ["-e", "const entry = require(process.argv[1]); if (!entry.godotExportCount) process.exit(3);", packagedBusinessJs], {
      cwd: root,
      encoding: "utf8",
    });
    assert.equal(
      moduleProbe.status,
      0,
      `${platform} 包必须能从原始业务 require('godottsx/godot') 解析共享模块：\n${moduleProbe.stdout}\n${moduleProbe.stderr}`,
    );
    assert.match(fs.readFileSync(path.join(outputDir, "game.js"), "utf8"), new RegExp(fixtureProjectName), `${platform} 启动诊断必须使用当前项目身份。`);
  }

  runSecondFixtureNormalPath(packageFixtureRoot);
} finally {
  fs.rmSync(packageFixtureRoot, { recursive: true, force: true });
}
assert.equal(fs.existsSync(packageFixtureRoot), false, "项目无关性测试必须清理临时项目目录。");

assert.ok(
  fs.existsSync(path.join(root, "tools", "package-sample-minigame", "package-sample-minigame.cjs")),
  "验证工程样例必须通过显式 sample 命令选择，通用打包命令不能隐式回退到 demo。",
);

const configPath = path.join(root, "godot-js-bridge-demo", "godottsx.minigame.json");
assert.ok(fs.existsSync(configPath), "示例项目必须使用可复制的 godottsx.minigame.json，而不是打包器业务特调。");
const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
assert.equal(config.schemaVersion, 1);
assert.equal(typeof config.projectId, "string");
assert.equal(typeof config.projectName, "string");
assert.equal(typeof config.resourceSourceDir, "string");
assert.equal(typeof config.mainScene, "string");
assert.equal(typeof config.platforms?.wechat?.appId, "string");
assert.equal(typeof config.platforms?.douyin?.appId, "string");
const sampleLoadedConfig = loadMiniGameProjectConfig({
  frameworkRoot: root,
  platform: "wechat",
  env: { GODOTTSX_MINIGAME_CONFIG: configPath },
});
assert.equal(
  sampleLoadedConfig.webBuildLabel,
  "godot-js-bridge-demo/build/web",
  "示例项目的 Web 构建标签必须相对 framework root，且不得由 projectName 推导。",
);

console.log("小游戏打包器项目无关性回归通过。");

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function assertChineseErrorLiterals(relativePath, source) {
  const patterns = [
    /new Error\(\s*"([^"\r\n]*)"/g,
    /new Error\(\s*'([^'\r\n]*)'/g,
    /new Error\(\s*`([^`\r\n]*)`/g,
  ];
  for (const pattern of patterns) {
    for (const match of source.matchAll(pattern)) {
      assert.match(
        match[1],
        /[\u3400-\u9fff]/,
        `${relativePath} 的用户可见错误必须包含可读中文：${match[1]}`,
      );
    }
  }
}

function assertChineseCommercialManifestDiagnostics(relativePath, source) {
  for (const match of source.matchAll(/["'`](commercialManifest[^"'`\r\n]*)["'`]/g)) {
    assert.match(match[1], /[\u3400-\u9fff]/, `${relativePath} 的 commercialManifest 诊断必须包含可读中文：${match[1]}`);
  }
}

function runPackager(packagerRelativePath, configPath, outputDir) {
  return spawnSync(process.execPath, [path.join(root, packagerRelativePath)], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
    env: {
      ...process.env,
      GODOTTSX_MINIGAME_CONFIG: configPath,
      GODOTTSX_MINIGAME_OUTPUT_DIR: outputDir,
      WECHAT_MINIGAME_REMOTE_ASSET_BASE_URL: "https://example.invalid/godottsx-fixture-assets",
      WECHAT_MINIGAME_REMOTE_WASM: "1",
    },
  });
}

function createFixtureCommercialProbe(prefix) {
  return {
    probeId: `${prefix}-primary-action`,
    event: `${prefix}-action`,
    handler: `${prefix}Controller.onAction`,
    targetType: `${prefix}Controller`,
    expectedResult: `${prefix}-ok`,
  };
}

function runSecondFixtureNormalPath(parentRoot) {
  const projectRoot = path.join(parentRoot, "second-fixture-project");
  const configPath = path.join(projectRoot, "godottsx.minigame.json");
  const webBuildDir = path.join(projectRoot, "build", "web");
  const resourceDir = path.join(projectRoot, "game-js");
  const projectId = "fixture-project-beta";
  const projectName = "second-generic-fixture";
  const profileName = "second-profile";
  const mainScene = "res://scenes/second_main.tscn";
  fs.mkdirSync(path.join(projectRoot, "scenes"), { recursive: true });
  fs.mkdirSync(path.join(projectRoot, "scripts"), { recursive: true });
  fs.mkdirSync(resourceDir, { recursive: true });
  fs.writeFileSync(path.join(projectRoot, "project.godot"), "[application]\nconfig/name=\"SecondFixture\"\n", "utf8");
  fs.writeFileSync(
    path.join(projectRoot, "scenes", "second_main.tscn"),
    "[gd_scene load_steps=2 format=3]\n\n[ext_resource type=\"Script\" path=\"res://scripts/second.ts\" id=\"1\"]\n\n[node name=\"SecondMain\" type=\"Node\"]\nscript = ExtResource(\"1\")\n",
    "utf8",
  );
  fs.writeFileSync(
    path.join(projectRoot, "scripts", "second.ts"),
    '@gdclass("SecondFixtureController")\nexport class SecondFixtureController {}\n',
    "utf8",
  );
  fs.mkdirSync(path.join(resourceDir, "scripts", "gameplay"), { recursive: true });
  fs.writeFileSync(
    path.join(resourceDir, "scripts", "gameplay", "MobController.js"),
    [
      'const godot = require("godottsx/godot");',
      'const literal = "godottsx/godot";',
      "module.exports = { godot, literal, hasTimer: typeof godot.Timer === 'function' };",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.writeFileSync(
    path.join(resourceDir, "entry.js"),
    [
      "const godot = require('godottsx/godot');",
      "const mobCtrl = require('./scripts/gameplay/MobController.js');",
      "module.exports = { project: 'second', godotExportCount: Object.keys(godot).length, sameGodotModule: mobCtrl.godot === godot, literal: mobCtrl.literal };",
      "",
    ].join("\n"),
    "utf8",
  );
  fs.cpSync(path.join(root, "godot-js-bridge-demo", "build", "web"), webBuildDir, { recursive: true });
  const runtimeDir = path.join(projectRoot, "addons", "godottsx_runtime", "bin", "web", "release");
  fs.mkdirSync(runtimeDir, { recursive: true });
  const runtimeSourcePath = path.join(
    root,
    "godot-js-bridge-demo",
    "addons",
    "godottsx_runtime",
    "bin",
    "web",
    "release",
    "godottsx_runtime.wasm",
  );
  for (const filename of ["godottsx_runtime.wasm", "godottsx_runtime.wasm.provenance.json"]) {
    fs.copyFileSync(
      path.join(root, "godot-js-bridge-demo", "addons", "godottsx_runtime", "bin", "web", "release", filename),
      path.join(runtimeDir, filename),
    );
  }
  fs.copyFileSync(runtimeSourcePath, path.join(webBuildDir, "godottsx_runtime.wasm"));
  fs.writeFileSync(configPath, `${JSON.stringify({
    schemaVersion: 1,
    projectId,
    projectName,
    commercialProbe: createFixtureCommercialProbe("beta"),
    profileName,
    mainScene,
    resourceSourceDir: "game-js",
    webBuildDir: "build/web",
    platforms: {
      wechat: { appId: "touristappid", outputDir: "build/wechat" },
      douyin: { appId: "ttfixtureproject002", outputDir: "build/douyin" },
    },
  }, null, 2)}\n`, "utf8");
  const metadataPath = path.join(webBuildDir, "godottsx.web-export.json");
  const metadata = readJson(metadataPath);
  fs.writeFileSync(metadataPath, `${JSON.stringify({
    ...metadata,
    projectId,
    projectConfigSha256: sha256File(configPath),
    profile: profileName,
    mainScene,
  }, null, 2)}\n`, "utf8");

  for (const [platform, packagerRelativePath] of [
    ["wechat", "tools/package-wechat-minigame/package-wechat-minigame.cjs"],
    ["douyin", "tools/package-douyin-minigame/package-douyin-minigame.cjs"],
  ]) {
    const outputDir = path.join(projectRoot, "build", `normal-${platform}`);
    const result = runPackager(packagerRelativePath, configPath, outputDir);
    assert.equal(result.status, 0, `${platform} 第二个独立 fixture 打包失败：\n${result.stdout}\n${result.stderr}`);
    const manifest = readJson(path.join(outputDir, "godottsx.package.json"));
    assert.equal(manifest.profile.projectId, projectId, `${platform} 第二个 fixture 的 projectId 不得串包。`);
    assert.equal(manifest.profile.projectName, projectName, `${platform} 第二个 fixture 的项目名不得串包。`);
    assert.equal(manifest.profile.name, profileName, `${platform} 第二个 fixture 的 profile 不得串包。`);
    assert.equal(manifest.profile.godotMainScene, mainScene, `${platform} 第二个 fixture 的主场景不得串包。`);
    if (platform === "wechat") {
      assert.equal(manifest.source, "build/web", `${platform} 第二个 fixture 的 source 必须是可移植配置标签。`);
    }
    assert.equal(
      manifest.godot.dispatcher.sourceAudit.webExportMetadataSource,
      "build/web/godottsx.web-export.json",
      `${platform} 第二个 fixture 的 metadataSource 不得包含 projectName。`,
    );
    const packagedNestedJs = path.join(outputDir, "godottsx_minigame_js_resources", "scripts", "gameplay", "MobController.js");
    const packagedNestedSource = fs.readFileSync(packagedNestedJs, "utf8");
    assert.match(
      packagedNestedSource,
      /require\("\.\.\/\.\.\/godottsx\/godot\.js"\)/,
      `${platform} 嵌套目录脚本必须将 require("godottsx/godot") 改写为相对路径 ../../godottsx/godot.js。`,
    );
    assert.match(
      packagedNestedSource,
      /const literal = "godottsx\/godot";/,
      `${platform} 嵌套目录脚本的普通字符串字面量不得被误改写。`,
    );
    const nestedProbe = spawnSync(
      process.execPath,
      [
        "-e",
        [
          "const path = require('node:path');",
          "const resRoot = process.argv[1];",
          "const entry = require(path.join(resRoot, 'entry.js'));",
          "const directSdk = require(path.join(resRoot, 'godottsx', 'godot.js'));",
          "const nested = require(path.join(resRoot, 'scripts', 'gameplay', 'MobController.js'));",
          "if (!entry.sameGodotModule || nested.godot !== directSdk) process.exit(4);",
          "if (entry.literal !== 'godottsx/godot') process.exit(5);",
        ].join(" "),
        path.join(outputDir, "godottsx_minigame_js_resources"),
      ],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(
      nestedProbe.status,
      0,
      `${platform} 嵌套目录脚本与根目录入口必须解析到同一个 godottsx/godot 模块实例：\n${nestedProbe.stdout}\n${nestedProbe.stderr}`,
    );
  }
}
