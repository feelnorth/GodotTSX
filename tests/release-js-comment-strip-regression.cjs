#!/usr/bin/env node
"use strict";

// 正式导出业务 JS 与 res://bundle/ 去注释及第三方许可证注释保留回归测试：
// 1. 小游戏 / H5 业务 JS（tsc 编译模式、进程内 TS 编译模式、预编译 JS copy 模式）去掉普通注释，
//    保留第三方依赖中的 `/*!`、`@license`、`@preserve` 块注释，同时保证字符串中的
//    "https://..."、"/*! ... */"、模板字面量 `${p}://usr`、正则 /https?:\/\//g 行为完全不变。
// 2. 编辑器原生导出使用的 `godottsx-cli.cjs bundle --release` 产物（业务脚本、第三方依赖与 res://bundle/godottsx/ SDK）
//    去掉普通注释且不带 .map，保留第三方依赖的许可证块注释；esbuild 正式路径传入 `legalComments: "eof"`；
//    dev 模式 `bundle --sourcemap` 仍保留 sourcemap 与 `legalComments: "inline"`，供调试器使用。

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");

const { buildMiniGameJsResources } = require("../tools/build-minigame-js-resources/build-minigame-js-resources.cjs");

const root = path.resolve(__dirname, "..");

function collectJsFiles(baseDir, skipDirs = new Set(["node_modules", "godot-script-slots"])) {
  const out = [];
  function walk(dir, prefix = "") {
    if (!fs.existsSync(dir)) return;
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      if (ent.isDirectory()) {
        if (skipDirs.has(ent.name)) continue;
        walk(path.join(dir, ent.name), prefix ? `${prefix}/${ent.name}` : ent.name);
      } else if (ent.isFile() && /\.(?:js|mjs|cjs)$/i.test(ent.name)) {
        out.push({
          rel: prefix ? `${prefix}/${ent.name}` : ent.name,
          abs: path.join(dir, ent.name),
        });
      }
    }
  }
  walk(baseDir);
  return out;
}

function isExpectedLegalBlockComment(commentText) {
  return (
    commentText.startsWith("/*") &&
    commentText.endsWith("*/") &&
    (commentText.startsWith("/*!") || /@(?:license|preserve)\b/i.test(commentText))
  );
}

function findAstComments(sourceText, fileName) {
  if (!sourceText.includes("//") && !sourceText.includes("/*")) {
    return [];
  }
  const sf = ts.createSourceFile(fileName, sourceText, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const seen = new Set();
  const comments = [];
  const collect = (ranges) => {
    if (!ranges) return;
    for (const r of ranges) {
      const key = `${r.pos}:${r.end}`;
      if (seen.has(key)) continue;
      seen.add(key);
      comments.push(sourceText.slice(r.pos, r.end));
    }
  };
  const visit = (node) => {
    collect(ts.getLeadingCommentRanges(sourceText, node.pos));
    collect(ts.getTrailingCommentRanges(sourceText, node.end));
    const children = node.getChildren(sf);
    for (let i = 0; i < children.length; i += 1) {
      visit(children[i]);
    }
  };
  visit(sf);
  return comments;
}

function assertDirHasZeroJsComments(dir, label, forbiddenTokens = [], allowedLegalFiles = new Set()) {
  const files = collectJsFiles(dir);
  assert.ok(files.length > 0, `[${label}] 未找到任何 JS 文件：${dir}`);
  const issues = [];
  for (const f of files) {
    const code = fs.readFileSync(f.abs, "utf8");
    // 校验可解析
    new vm.Script(code, { filename: f.abs });
    const comments = findAstComments(code, f.rel);
    const unexpected = allowedLegalFiles.has(f.rel)
      ? comments.filter((c) => !isExpectedLegalBlockComment(c))
      : comments;
    if (unexpected.length > 0) {
      issues.push(`${label}:${f.rel} 残留 ${unexpected.length} 条非许可证注释（首条: ${JSON.stringify(unexpected[0].slice(0, 80))}）`);
    }
    for (const tok of forbiddenTokens) {
      if (code.includes(tok)) {
        issues.push(`${label}:${f.rel} 残留禁止注释文本 ${JSON.stringify(tok)}`);
      }
    }
  }
  return { fileCount: files.length, issues };
}

function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-js-comment-strip-"));
  const failures = [];
  try {
    // 1. 真实 sample-game/runtime-probe（tsc 编译模式 + 裁剪 SDK）
    const outProbeSlim = path.join(tmpRoot, "probe-slim");
    buildMiniGameJsResources({
      root,
      sourceDir: path.join(root, "sample-game", "runtime-probe"),
      outputDir: outProbeSlim,
      commercial: true,
      slimMiniGameGeneratedSdk: true,
      disableAotWasm: true,
    });
    const rProbeSlim = assertDirHasZeroJsComments(outProbeSlim, "minigame-tsc-slim", [
      "运行时验证工程使用的 TS 行为",
      "被 ProbeController 生成和发射的刚体",
    ]);
    failures.push(...rProbeSlim.issues);

    // 2. 真实 sample-game/runtime-probe（tsc 编译模式 + 非裁剪完整 SDK，对应 native-js/runtime-probe）
    const outProbeFull = path.join(tmpRoot, "probe-full");
    buildMiniGameJsResources({
      root,
      sourceDir: path.join(root, "sample-game", "runtime-probe"),
      outputDir: outProbeFull,
      commercial: true,
      slimMiniGameGeneratedSdk: false,
      disableAotWasm: true,
    });
    const rProbeFull = assertDirHasZeroJsComments(outProbeFull, "minigame-tsc-full", [
      "运行时验证工程使用的 TS 行为",
      "@generated-builtin-facade",
    ]);
    failures.push(...rProbeFull.issues);

    // 3. 自定义 TS 夹具（含第三方许可证头依赖 + 行注释、块注释、JSDoc、空块注释、URL 字符串、模板字符串、正则）
    const customTsSrc = path.join(tmpRoot, "custom-ts-src");
    fs.mkdirSync(path.join(customTsSrc, "vendor"), { recursive: true });
    fs.writeFileSync(
      path.join(customTsSrc, "tsconfig.json"),
      JSON.stringify({
        compilerOptions: {
          target: "ES2020",
          module: "CommonJS",
          strict: true,
          skipLibCheck: true,
          sourceMap: false,
        },
        include: ["**/*.ts"],
      }, null, 2),
      "utf8",
    );
    fs.writeFileSync(
      path.join(customTsSrc, "vendor", "third-party-lib.ts"),
      [
        "/*! ThirdPartyTscLib v1.2.3 | @license MIT | Copyright (c) Example Corp */",
        "/* @preserve ThirdPartyTscPreserveNotice */",
        "// VENDOR_TSC_LINE_COMMENT_SECRET",
        "/* VENDOR_TSC_BLOCK_COMMENT_SECRET */",
        "export function thirdPartyMul(x: number): number {",
        "  /* VENDOR_TSC_INNER_COMMENT_SECRET */",
        "  return x * 2;",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(customTsSrc, "entry.ts"),
      [
        'import { thirdPartyMul } from "./vendor/third-party-lib";',
        "/** JSDOC_SECRET_MARKER */",
        "// LINE_COMMENT_SECRET_MARKER",
        "export function noopWithEmptyBlockComment(): void {",
        "  /* EMPTY_BLOCK_SECRET_MARKER */",
        "}",
        "export function evaluateLiterals(prefix: string): { url: string; tmpl: string; regexHit: boolean; fakeLic: string; mul: number } {",
        '  const url = "https://example.com/a//b"; // INLINE_COMMENT_SECRET',
        '  const fakeLic = "/*! FAKE_TSC_LICENSE_IN_STRING @license MIT */";',
        "  const tmpl = `${prefix}://usr`;",
        "  const re = /https?:\\/\\//g;",
        "  return { url, tmpl, regexHit: re.test(url), fakeLic, mul: thirdPartyMul(21) };",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    const outCustomTs = path.join(tmpRoot, "custom-ts-out");
    buildMiniGameJsResources({
      root,
      sourceDir: customTsSrc,
      outputDir: outCustomTs,
      commercial: true,
      slimMiniGameGeneratedSdk: true,
      disableAotWasm: true,
    });
    const rCustomTs = assertDirHasZeroJsComments(
      outCustomTs,
      "custom-tsc",
      [
        "JSDOC_SECRET_MARKER",
        "LINE_COMMENT_SECRET_MARKER",
        "EMPTY_BLOCK_SECRET_MARKER",
        "INLINE_COMMENT_SECRET",
        "VENDOR_TSC_LINE_COMMENT_SECRET",
        "VENDOR_TSC_BLOCK_COMMENT_SECRET",
        "VENDOR_TSC_INNER_COMMENT_SECRET",
      ],
      new Set(["vendor/third-party-lib.js"]),
    );
    failures.push(...rCustomTs.issues);
    const vendorTscJs = fs.readFileSync(path.join(outCustomTs, "vendor", "third-party-lib.js"), "utf8");
    const vendorTscComments = findAstComments(vendorTscJs, "vendor/third-party-lib.js");
    assert.ok(
      vendorTscComments.some((c) => c.includes("ThirdPartyTscLib v1.2.3") && c.includes("@license MIT")),
      `tsc 模式应保留第三方 /*! ... @license MIT */ 注释，实际注释：${JSON.stringify(vendorTscComments)}`,
    );
    assert.ok(
      vendorTscComments.some((c) => c.includes("@preserve ThirdPartyTscPreserveNotice")),
      `tsc 模式应保留第三方 /* @preserve ... */ 注释，实际注释：${JSON.stringify(vendorTscComments)}`,
    );
    const compiledEntry = require(path.join(outCustomTs, "entry.js"));
    assert.deepEqual(compiledEntry.evaluateLiterals("wxfile"), {
      url: "https://example.com/a//b",
      tmpl: "wxfile://usr",
      regexHit: true,
      fakeLic: "/*! FAKE_TSC_LICENSE_IN_STRING @license MIT */",
      mul: 42,
    });

    // 4. 预编译 JS copy 模式（无 tsconfig.json，含第三方许可证块注释与普通注释）
    const copyJsSrc = path.join(tmpRoot, "copy-js-src");
    fs.mkdirSync(path.join(copyJsSrc, "vendor"), { recursive: true });
    fs.writeFileSync(
      path.join(copyJsSrc, "vendor", "third-party-copy.js"),
      [
        "/*! ThirdPartyCopyLib v2.0 | @license MIT | Copyright (c) CopyVendor */",
        "/** @preserve CopyVendorPreserveNotice */",
        "// COPY_VENDOR_LINE_SECRET",
        "/* COPY_VENDOR_BLOCK_SECRET */",
        'const notAComment = "/* @license COPY_FAKE_STRING */";',
        "module.exports = { notAComment, version: 2 };",
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(copyJsSrc, "entry.js"),
      [
        '"use strict";',
        "// COPY_MODE_LINE_COMMENT",
        'const vendorCopy = require("./vendor/third-party-copy.js");',
        "function keepEmpty() { /* COPY_MODE_EMPTY_BLOCK_COMMENT */ }",
        'const apiUrl = "https://cdn.example.com/v1//asset"; /* COPY_MODE_TRAILING */',
        "const proto = (p) => `${p}://usr`;",
        "const rx = /https?:\\/\\//;",
        "module.exports = { keepEmpty, apiUrl, proto, rxHit: rx.test(apiUrl), vendorCopy };",
        "",
      ].join("\n"),
      "utf8",
    );
    const outCopyJs = path.join(tmpRoot, "copy-js-out");
    buildMiniGameJsResources({
      root,
      sourceDir: copyJsSrc,
      outputDir: outCopyJs,
      commercial: true,
      slimMiniGameGeneratedSdk: true,
      disableAotWasm: true,
    });
    const rCopyJs = assertDirHasZeroJsComments(
      outCopyJs,
      "minigame-copy-js",
      [
        "COPY_MODE_LINE_COMMENT",
        "COPY_MODE_EMPTY_BLOCK_COMMENT",
        "COPY_MODE_TRAILING",
        "COPY_VENDOR_LINE_SECRET",
        "COPY_VENDOR_BLOCK_SECRET",
      ],
      new Set(["vendor/third-party-copy.js"]),
    );
    failures.push(...rCopyJs.issues);
    const vendorCopyJs = fs.readFileSync(path.join(outCopyJs, "vendor", "third-party-copy.js"), "utf8");
    const vendorCopyComments = findAstComments(vendorCopyJs, "vendor/third-party-copy.js");
    assert.ok(
      vendorCopyComments.some((c) => c.includes("ThirdPartyCopyLib v2.0") && c.includes("@license MIT")),
      `copy 模式应保留第三方 /*! ... @license MIT */ 注释，实际注释：${JSON.stringify(vendorCopyComments)}`,
    );
    assert.ok(
      vendorCopyComments.some((c) => c.includes("@preserve CopyVendorPreserveNotice")),
      `copy 模式应保留第三方 /** @preserve ... */ 注释，实际注释：${JSON.stringify(vendorCopyComments)}`,
    );
    assert.equal(
      vendorCopyComments.some((c) => c.includes("COPY_FAKE_STRING")),
      false,
      "字符串字面量内的伪许可证文本不应被误提取为注释",
    );
    const copiedMod = require(path.join(outCopyJs, "entry.js"));
    assert.equal(copiedMod.apiUrl, "https://cdn.example.com/v1//asset");
    assert.equal(copiedMod.proto("ttfile"), "ttfile://usr");
    assert.equal(copiedMod.rxHit, true);
    assert.equal(copiedMod.vendorCopy.notAComment, "/* @license COPY_FAKE_STRING */");

    // 5. CLI `bundle --release`（含第三方许可证头依赖）vs `bundle --sourcemap`（dev 模式）
    const cliProj = path.join(tmpRoot, "cli-proj");
    fs.mkdirSync(path.join(cliProj, "scripts", "ts"), { recursive: true });
    fs.mkdirSync(path.join(cliProj, "scripts", "vendor"), { recursive: true });
    fs.writeFileSync(path.join(cliProj, "project.godot"), 'config_version=5\n[application]\nconfig/name="BundleCommentTest"\n', "utf8");
    fs.writeFileSync(
      path.join(cliProj, "scripts", "vendor", "third-party-dep.ts"),
      [
        "/*! ThirdPartyBundleDep v3.0 | @license MIT | Copyright (c) BundleVendor */",
        "/* @preserve BundleVendorPreserve */",
        "// BUNDLE_VENDOR_LINE_SECRET",
        "/* BUNDLE_VENDOR_BLOCK_SECRET */",
        "export function depTag(): string {",
        '  return "dep-v3";',
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(cliProj, "scripts", "ts", "WorkerUnit.ts"),
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        'import { depTag } from "../vendor/third-party-dep";',
        "// BUNDLE_RELEASE_LINE_COMMENT_SECRET",
        '@gdclass({ name: "WorkerUnit", base: "Node" })',
        "export class WorkerUnit extends GodotBehaviour {",
        "  /* BUNDLE_RELEASE_BLOCK_COMMENT_SECRET */",
        "  _ready(): void {",
        "    /* BUNDLE_RELEASE_INNER_COMMENT_SECRET */",
        '    const ep = "https://api.example.com/a//b" + depTag();',
        "    void ep;",
        "  }",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );

    const cliScript = path.join(root, "tools", "godottsx-cli", "godottsx-cli.cjs");
    const relRes = childProcess.spawnSync(
      process.execPath,
      [cliScript, "bundle", "--release", "--project", cliProj, "--profile", "compact"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    assert.equal(relRes.status, 0, `bundle --release 失败:\n${relRes.stdout}\n${relRes.stderr}`);
    const bundleDir = path.join(cliProj, "bundle");
    const rBundleRel = assertDirHasZeroJsComments(
      bundleDir,
      "cli-bundle-release",
      [
        "BUNDLE_RELEASE_LINE_COMMENT_SECRET",
        "BUNDLE_RELEASE_BLOCK_COMMENT_SECRET",
        "BUNDLE_RELEASE_INNER_COMMENT_SECRET",
        "BUNDLE_VENDOR_LINE_SECRET",
        "BUNDLE_VENDOR_BLOCK_SECRET",
      ],
      new Set(["scripts/vendor/third-party-dep.js"]),
    );
    failures.push(...rBundleRel.issues);
    const workerRelJs = fs.readFileSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js"), "utf8");
    assert.match(workerRelJs, /https:\/\/api\.example\.com\/a\/\/b/, "URL 字符串字面量不应被误删");
    assert.equal(fs.existsSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js.map")), false, "release bundle 不应残留 .js.map");
    const bundleVendorJs = fs.readFileSync(path.join(bundleDir, "scripts", "vendor", "third-party-dep.js"), "utf8");
    const bundleVendorComments = findAstComments(bundleVendorJs, "scripts/vendor/third-party-dep.js");
    assert.ok(
      bundleVendorComments.some((c) => c.includes("ThirdPartyBundleDep v3.0") && c.includes("@license MIT")),
      `CLI bundle --release 应保留第三方 /*! ... @license MIT */ 注释，实际注释：${JSON.stringify(bundleVendorComments)}`,
    );
    assert.ok(
      bundleVendorComments.some((c) => c.includes("@preserve BundleVendorPreserve")),
      `CLI bundle --release 应保留第三方 /* @preserve ... */ 注释，实际注释：${JSON.stringify(bundleVendorComments)}`,
    );

    // 6. 验证 esbuild 正式构建路径传入 legalComments: "eof"、dev 模式传入 "inline"，且 transformSync 后的 TS printer 保留许可证头
    const esbuildSpyProj = path.join(tmpRoot, "cli-esbuild-spy-proj");
    fs.mkdirSync(path.join(esbuildSpyProj, "scripts", "ts"), { recursive: true });
    fs.mkdirSync(path.join(esbuildSpyProj, "node_modules", "esbuild"), { recursive: true });
    const spyLogPath = path.join(esbuildSpyProj, "esbuild-calls.json");
    fs.writeFileSync(path.join(esbuildSpyProj, "project.godot"), 'config_version=5\n[application]\nconfig/name="EsbuildLegalSpy"\n', "utf8");
    fs.writeFileSync(
      path.join(esbuildSpyProj, "scripts", "ts", "SpyUnit.ts"),
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        "/*! SpyVendorLib v1.0 | @license MIT */",
        "// SPY_USER_LINE_COMMENT",
        '@gdclass({ name: "SpyUnit", base: "Node" })',
        "export class SpyUnit extends GodotBehaviour {",
        "  _ready(): void {}",
        "}",
        "",
      ].join("\n"),
      "utf8",
    );
    fs.writeFileSync(
      path.join(esbuildSpyProj, "node_modules", "esbuild", "index.js"),
      [
        'const fs = require("node:fs");',
        `const logPath = ${JSON.stringify(spyLogPath)};`,
        "function record(entry) {",
        '  const list = fs.existsSync(logPath) ? JSON.parse(fs.readFileSync(logPath, "utf8")) : [];',
        "  list.push(entry);",
        '  fs.writeFileSync(logPath, JSON.stringify(list, null, 2), "utf8");',
        "}",
        "module.exports = {",
        "  async build(opts) {",
        '    record({ api: "build", legalComments: opts.legalComments, minify: opts.minify });',
        '    const body = \'"use strict";\\nmodule.exports = { factories: {} };\\n/*! SpyVendorLib v1.0 | @license MIT */\\n\';',
        '    fs.writeFileSync(opts.outfile, body, "utf8");',
        "    return {};",
        "  },",
        "  transformSync(_src, opts) {",
        '    record({ api: "transformSync", legalComments: opts.legalComments });',
        "    return {",
        '      code: \'"use strict";\\n// SPY_STRAY_TRANSFORM_COMMENT\\nexports.SpyUnit = class SpyUnit {};\\n/*! SpyVendorLib v1.0 | @license MIT */\\n\',',
        "      map: opts.sourcemap ? JSON.stringify({ version: 3, sources: [], mappings: \"\" }) : \"\",",
        "    };",
        "  },",
        "};",
        "",
      ].join("\n"),
      "utf8",
    );
    const spyRelBuild = childProcess.spawnSync(
      process.execPath,
      [cliScript, "bundle", "--release", "--project", esbuildSpyProj, "--profile", "compact"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    assert.equal(spyRelBuild.status, 0, `esbuild spy bundle --release 失败:\n${spyRelBuild.stdout}\n${spyRelBuild.stderr}`);
    const spyNoMapTransform = childProcess.spawnSync(
      process.execPath,
      [cliScript, "bundle", "--sourcemap=false", "--project", esbuildSpyProj, "--profile", "compact"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    assert.equal(spyNoMapTransform.status, 0, `esbuild spy bundle --sourcemap=false 失败:\n${spyNoMapTransform.stdout}\n${spyNoMapTransform.stderr}`);
    const spyUnitNoMapJs = fs.readFileSync(path.join(esbuildSpyProj, "bundle", "scripts", "ts", "SpyUnit.js"), "utf8");
    const spyUnitComments = findAstComments(spyUnitNoMapJs, "scripts/ts/SpyUnit.js");
    assert.ok(
      spyUnitComments.some((c) => c.includes("SpyVendorLib v1.0") && c.includes("@license MIT")),
      `esbuild transformSync + TS printer 必须保留 /*! ... @license MIT */，实际：${JSON.stringify(spyUnitComments)}`,
    );
    assert.equal(spyUnitNoMapJs.includes("SPY_STRAY_TRANSFORM_COMMENT"), false, "transformSync 输出中的普通注释必须被 TS printer 清除");
    const spyDevBuild = childProcess.spawnSync(
      process.execPath,
      [cliScript, "bundle", "--sourcemap", "--project", esbuildSpyProj, "--profile", "compact"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    assert.equal(spyDevBuild.status, 0, `esbuild spy bundle --sourcemap 失败:\n${spyDevBuild.stdout}\n${spyDevBuild.stderr}`);

    const spyCalls = JSON.parse(fs.readFileSync(spyLogPath, "utf8"));
    const buildRelCall = spyCalls.find((c) => c.api === "build" && c.minify === true);
    const transformRelCall = spyCalls.find((c) => c.api === "transformSync" && c.legalComments === "eof");
    const transformDevCall = spyCalls.find((c) => c.api === "transformSync" && c.legalComments === "inline");
    assert.equal(buildRelCall && buildRelCall.legalComments, "eof", `esbuild.build release 必须传 legalComments="eof"，实际：${JSON.stringify(spyCalls)}`);
    assert.ok(transformRelCall, `esbuild.transformSync removeComments 必须传 legalComments="eof"，实际：${JSON.stringify(spyCalls)}`);
    assert.ok(transformDevCall, `esbuild.transformSync dev 必须传 legalComments="inline"，实际：${JSON.stringify(spyCalls)}`);

    // 对照 dev 模式 `bundle --sourcemap`：保持 sourcemap 与调试源码注释不变
    const devRes = childProcess.spawnSync(
      process.execPath,
      [cliScript, "bundle", "--sourcemap", "--project", cliProj, "--profile", "compact"],
      { cwd: root, encoding: "utf8", windowsHide: true, timeout: 120000 },
    );
    assert.equal(devRes.status, 0, `bundle --sourcemap 失败:\n${devRes.stdout}\n${devRes.stderr}`);
    assert.equal(fs.existsSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js.map")), true, "dev bundle 必须继续生成 .js.map");
    const workerDevJs = fs.readFileSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js"), "utf8");
    assert.match(workerDevJs, /\/\/# sourceMappingURL=WorkerUnit\.js\.map/, "dev bundle 必须保留 sourceMappingURL");

    if (failures.length > 0) {
      console.error("[FAIL] JS 去注释回归发现以下问题：");
      for (const f of failures) {
        console.error(`  - ${f}`);
      }
      process.exitCode = 1;
      return;
    }

    console.log(JSON.stringify({
      ok: true,
      probeSlimFiles: rProbeSlim.fileCount,
      probeFullFiles: rProbeFull.fileCount,
      customTsFiles: rCustomTs.fileCount,
      copyJsFiles: rCopyJs.fileCount,
      cliBundleReleaseFiles: rBundleRel.fileCount,
      esbuildLegalCommentsVerified: true,
      devSourcemapPreserved: true,
    }, null, 2));
    console.log("[PASS] 小游戏 / H5 业务 JS 与编辑器原生 res://bundle/ 去注释及第三方许可证保留回归全部通过！");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
