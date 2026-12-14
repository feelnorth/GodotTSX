#!/usr/bin/env node
"use strict";

// 验证 GodotTSX 开源文档体系（README.md + doc/ + sample-game/high-performance-patterns）链接完整性、
// Auto-AOT 准入边界，以及配套范例在严格 tsc 类型检查、开发增量模式与商业加固 .exe 模式下的端到端可运行性。
const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const ts = require(path.join(root, "node_modules/typescript"));
const {
  canAutoCompileNormalTsModuleAsAot,
  compileProjectAotNativeDll,
} = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const {
  runBundleOnce,
  runExportWindows,
} = require("../tools/godottsx-cli/godottsx-cli.cjs");

function copyDirRecursive(srcDir, dstDir) {
  fs.mkdirSync(dstDir, { recursive: true });
  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, ent.name);
    const dstPath = path.join(dstDir, ent.name);
    if (ent.isDirectory()) {
      copyDirRecursive(srcPath, dstPath);
    } else {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function verifyMarkdownRelativeLinks(relDocPath) {
  const absDocPath = path.join(root, relDocPath);
  assert.ok(fs.existsSync(absDocPath), `缺少开源文档文件：${relDocPath}`);
  const content = fs.readFileSync(absDocPath, "utf8");
  const baseDir = path.dirname(absDocPath);

  // 移除代码块再扫描 Markdown 链接，避免匹配代码片段中的括号语法
  const proseOnly = content.replace(/```[\s\S]*?```/g, "");
  for (const match of proseOnly.matchAll(/\[[^\]]*\]\(([^)\s]+)\)/g)) {
    const rawHref = match[1].trim();
    if (
      !rawHref ||
      rawHref.startsWith("#") ||
      /^(?:https?:|mailto:|file:)/i.test(rawHref)
    ) {
      continue;
    }
    const cleanTarget = rawHref.split("#")[0];
    if (!cleanTarget) continue;
    const resolvedTarget = path.resolve(baseDir, cleanTarget);
    assert.ok(
      fs.existsSync(resolvedTarget),
      `${relDocPath} 存在失效相对链接：${rawHref} -> ${resolvedTarget}`,
    );
  }
  return content;
}

async function main() {
  // 1. 验证开源主页（中英双语）、模块化文档（doc/en + doc/zhcn）与配套示例 README 完备性及链接有效性
  const requiredZhDocFiles = [
    "README.zh-CN.md",
    "doc/README.md",
    "doc/zhcn/01_install.md",
    "doc/zhcn/02_quickstart.md",
    "doc/zhcn/03_component_and_lifecycle.md",
    "doc/zhcn/04_godot_interop.md",
    "doc/zhcn/05_debugging_and_hmr.md",
    "doc/zhcn/06_performance_and_aot.md",
    "doc/zhcn/07_multithreading.md",
    "doc/zhcn/08_build_and_hotupdate.md",
    "doc/zhcn/09_faq_and_cli.md",
    "doc/zhcn/10_ts2cpp_v2_gdclass_guide.md",
    "sample-game/high-performance-patterns/README.md",
  ];
  const requiredEnDocFiles = [
    "README.md",
    "doc/en/README.md",
    "doc/en/01_install.md",
    "doc/en/02_quickstart.md",
    "doc/en/03_component_and_lifecycle.md",
    "doc/en/04_godot_interop.md",
    "doc/en/05_debugging_and_hmr.md",
    "doc/en/06_performance_and_aot.md",
    "doc/en/07_multithreading.md",
    "doc/en/08_build_and_hotupdate.md",
    "doc/en/09_faq_and_cli.md",
    "doc/en/10_ts2cpp_v2_gdclass_guide.md",
    "sample-game/high-performance-patterns/README.en.md",
  ];

  const zhCorpus = requiredZhDocFiles.map(verifyMarkdownRelativeLinks).join("\n");
  const enCorpus = requiredEnDocFiles.map(verifyMarkdownRelativeLinks).join("\n");
  for (const requiredKeyword of [
    "Vector2",
    "defineStruct",
    "// @godottsx-aot",
    "import * as",
    "parallelFor",
    "runTaskAsync",
    "WorkerPool.run",
    "HotUpdate",
    "--trim-bindings",
    "GodotTSX Studio",
  ]) {
    assert.ok(
      zhCorpus.includes(requiredKeyword),
      `中文开源文档体系缺少关键能力说明：${requiredKeyword}`,
    );
    assert.ok(
      enCorpus.includes(requiredKeyword),
      `English documentation suite is missing required capability coverage: ${requiredKeyword}`,
    );
  }

  // 2. 验证文档所述的 Auto-AOT 准入边界：
  //    - 普通 .ts 套了 export class 时静默退回普通管线（不报错）；
  //    - 显式 *.aot.ts 套了 export class 时立即在编译期报错阻断，防止核心算法退化！
  const classWrappedTs = `
export class DamageFormula {
  static calc(a: number, b: number): number { return a + b; }
}
`;
  assert.equal(
    canAutoCompileNormalTsModuleAsAot(root, {
      relPath: "scripts/DamageFormula.ts",
      sourceText: classWrappedTs,
    }),
    false,
    "套有 export class 的普通 .ts 文件应返回 false（留在标准 V8 管线）",
  );
  assert.throws(
    () =>
      compileProjectAotNativeDll({
        repoRoot: root,
        aotFiles: [{ relPath: "scripts/DamageFormula.aot.ts", sourceText: classWrappedTs }],
        masterKey32: crypto.randomBytes(32),
      }),
    /顶层仅允许函数/,
    "显式 .aot.ts 若误写 export class 必须在编译期直接报错提醒开发者",
  );

  // 3. 组装完整临时 Godot 4.6.2 工程，拷贝 sample-game/high-performance-patterns 脚本做 tsc 严格检查与实机双模式运行
  const sampleRoot = path.join(root, "sample-game/high-performance-patterns");
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "jb-guide-patterns-"));

  try {
    const projDir = path.join(tempRoot, "project");
    fs.mkdirSync(path.join(projDir, "scenes"), { recursive: true });
    fs.mkdirSync(path.join(projDir, ".godot"), { recursive: true });
    copyDirRecursive(path.join(sampleRoot, "scripts"), path.join(projDir, "scripts"));

    fs.writeFileSync(
      path.join(projDir, "project.godot"),
      [
        "; Engine configuration file.",
        "config_version=5",
        "",
        "[application]",
        'config/name="HighPerfPatternsDemo"',
        'run/main_scene="res://scenes/main.tscn"',
        'config/features=PackedStringArray("4.6")',
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, ".godot/extension_list.cfg"),
      "res://addons/godottsx_runtime/godottsx_runtime.gdextension\n",
      "utf8",
    );
    fs.writeFileSync(
      path.join(projDir, "scenes/main.tscn"),
      [
        "[gd_scene load_steps=2 format=3]",
        '[ext_resource type="Script" path="res://scripts/HighPerformanceShowcase.ts" id="1_s"]',
        '[node name="Root" type="Node3D"]',
        'script = ExtResource("1_s")',
        "",
      ].join("\n"),
      "utf8",
    );

    // 使用真实 CLI `init` 命令初始化工程（自动部署 addons/、libs/godottsx/*.d.ts 与 tsconfig.json）
    const initRes = childProcess.spawnSync(
      process.execPath,
      [path.join(root, "tools/godottsx-cli/godottsx-cli.cjs"), "init", "--project", projDir, "--profile", "speed"],
      { cwd: root, encoding: "utf8", windowsHide: true },
    );
    assert.equal(initRes.status, 0, `godottsx init 失败:\n${initRes.stdout}\n${initRes.stderr}`);
    assert.ok(fs.existsSync(path.join(projDir, "export_presets.cfg")), "godottsx init 应自动生成默认防虚胖 export_presets.cfg");
    assert.match(fs.readFileSync(path.join(projDir, "export_presets.cfg"), "utf8"), /libs\/godottsx\/\*\*/);
    assert.ok(fs.existsSync(path.join(projDir, "godottsx.minigame.json")), "godottsx init 应自动生成开箱可用的 godottsx.minigame.json");
    assert.ok(fs.existsSync(path.join(projDir, ".gitignore")), "godottsx init 应自动配置 .gitignore 私钥防泄漏规则");
    copyDirRecursive(path.join(sampleRoot, "scripts"), path.join(projDir, "scripts"));

    const tsconfigPath = path.join(projDir, "tsconfig.json");

    // 3a. 执行 TypeScript strict: true 类型检查，确保范例代码在 VS Code 下零类型报错！
    const parsedCfg = ts.readConfigFile(tsconfigPath, ts.sys.readFile);
    const parsedCmd = ts.parseJsonConfigFileContent(parsedCfg.config, ts.sys, projDir);
    const prog = ts.createProgram({ rootNames: parsedCmd.fileNames, options: { ...parsedCmd.options, noEmit: true } });
    const diags = ts.getPreEmitDiagnostics(prog);
    assert.equal(
      diags.length,
      0,
      `范例脚本存在 TypeScript 严格类型错误：\n${diags.map((d) => ts.flattenDiagnosticMessageText(d.messageText, "\n")).join("\n")}`,
    );

    // 3b. 开发增量打包 + 官方原版 Godot 4.6.2 无头运行核验
    await runBundleOnce(projDir, { profile: "speed", release: true, minify: false, silent: true });
    const godotExe = path.join(root, ".tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe");
    const devRun = childProcess.spawnSync(godotExe, ["--headless", "--path", projDir], {
      cwd: projDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    assert.equal(devRun.status, 0, `开发模式运行失败:\n${devRun.stdout}\n${devRun.stderr}`);
    const devResultFile = path.join(projDir, "showcase_result.json");
    assert.ok(fs.existsSync(devResultFile), "开发模式未产出 showcase_result.json");
    const devReport = JSON.parse(fs.readFileSync(devResultFile, "utf8"));
    assert.equal(devReport.ok, true);
    assert.equal(devReport.aliveCount, 128);
    assert.equal(devReport.terrainPeak, 128);

    // 3c. 商业加固导出（AST 混淆 + 原生 C++ Auto-AOT W^X 内存映射 + 无魔数 .jse）并实机运行核验
    const shipDir = path.join(tempRoot, "shipping-win");
    const expSummary = await runExportWindows(projDir, {
      profile: "speed",
      out: shipDir,
      name: "ShowcaseApp",
      key: crypto.randomBytes(32).toString("hex"),
      silent: true,
    });
    assert.equal(expSummary.ok, true);
    assert.equal(
      expSummary.protection.aotNativeMachineCode.exportedFunctionCount,
      3,
      "physics_kernels.aot.ts 的 3 个导出函数必须全部编译为原生 C++ 机器码",
    );

    const shipExePath = path.join(shipDir, "ShowcaseApp.exe");
    const shipRun = childProcess.spawnSync(shipExePath, ["--headless"], {
      cwd: shipDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    assert.equal(shipRun.status, 0, `商业加固 .exe 运行失败:\n${shipRun.stdout}\n${shipRun.stderr}`);
    const shipResultFile = path.join(shipDir, "showcase_result.json");
    assert.ok(fs.existsSync(shipResultFile), "商业加固 .exe 未产出 showcase_result.json");
    const shipReport = JSON.parse(fs.readFileSync(shipResultFile, "utf8"));
    assert.equal(shipReport.ok, true);
    assert.ok(Math.abs(shipReport.damage - 277.78) < 1e-2);
    assert.equal(shipReport.aliveCount, 128);
    assert.equal(shipReport.terrainPeak, 128);
    assert.equal(shipReport.multiThreaded, true);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }

  console.log("[PASS] 开源文档链接、Auto-AOT 边界与高性能标准范例（严格类型检查 + 开发态 + 商业加固态）全部核验通过！");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
