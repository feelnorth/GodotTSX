#!/usr/bin/env node
"use strict";

// 正式导出业务 JS 与 res://bundle/ 去注释回归测试：
// 1. 小游戏 / H5 业务 JS（tsc 编译模式、进程内 TS 编译模式、预编译 JS copy 模式）全部去掉注释，
//    同时保证字符串中的 "https://..."、模板字面量 `${p}://usr`、正则 /https?:\/\//g 行为完全不变。
// 2. 编辑器原生导出使用的 `godottsx-cli.cjs bundle --release` 产物（业务脚本与 res://bundle/godottsx/ SDK）
//    全部去掉注释且不带 .map；dev 模式 `bundle --sourcemap` 仍保留 sourcemap 与源码注释，供调试器使用。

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

function findAstComments(sourceText, fileName) {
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
    ts.forEachChild(node, visit);
  };
  visit(sf);
  if (sf.endOfFileToken) {
    collect(ts.getLeadingCommentRanges(sourceText, sf.endOfFileToken.pos));
    collect(ts.getTrailingCommentRanges(sourceText, sf.endOfFileToken.end));
  }
  return comments;
}

function assertDirHasZeroJsComments(dir, label, forbiddenTokens = []) {
  const files = collectJsFiles(dir);
  assert.ok(files.length > 0, `[${label}] 未找到任何 JS 文件：${dir}`);
  const issues = [];
  for (const f of files) {
    const code = fs.readFileSync(f.abs, "utf8");
    // 校验可解析
    new vm.Script(code, { filename: f.abs });
    const comments = findAstComments(code, f.rel);
    if (comments.length > 0) {
      issues.push(`${label}:${f.rel} 残留 ${comments.length} 条注释（首条: ${JSON.stringify(comments[0].slice(0, 80))}）`);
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

    // 3. 自定义 TS 夹具（含行注释、块注释、JSDoc、空块注释、URL 字符串、模板字符串、正则）
    const customTsSrc = path.join(tmpRoot, "custom-ts-src");
    fs.mkdirSync(customTsSrc, { recursive: true });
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
      path.join(customTsSrc, "entry.ts"),
      [
        "/** JSDOC_SECRET_MARKER */",
        "// LINE_COMMENT_SECRET_MARKER",
        "export function noopWithEmptyBlockComment(): void {",
        "  /* EMPTY_BLOCK_SECRET_MARKER */",
        "}",
        "export function evaluateLiterals(prefix: string): { url: string; tmpl: string; regexHit: boolean } {",
        '  const url = "https://example.com/a//b"; // INLINE_COMMENT_SECRET',
        "  const tmpl = `${prefix}://usr`;",
        "  const re = /https?:\\/\\//g;",
        "  return { url, tmpl, regexHit: re.test(url) };",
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
    const rCustomTs = assertDirHasZeroJsComments(outCustomTs, "custom-tsc", [
      "JSDOC_SECRET_MARKER",
      "LINE_COMMENT_SECRET_MARKER",
      "EMPTY_BLOCK_SECRET_MARKER",
      "INLINE_COMMENT_SECRET",
    ]);
    failures.push(...rCustomTs.issues);
    const compiledEntry = require(path.join(outCustomTs, "entry.js"));
    assert.deepEqual(compiledEntry.evaluateLiterals("wxfile"), {
      url: "https://example.com/a//b",
      tmpl: "wxfile://usr",
      regexHit: true,
    });

    // 4. 预编译 JS copy 模式（无 tsconfig.json）
    const copyJsSrc = path.join(tmpRoot, "copy-js-src");
    fs.mkdirSync(copyJsSrc, { recursive: true });
    fs.writeFileSync(
      path.join(copyJsSrc, "entry.js"),
      [
        '"use strict";',
        "// COPY_MODE_LINE_COMMENT",
        "function keepEmpty() { /* COPY_MODE_EMPTY_BLOCK_COMMENT */ }",
        'const apiUrl = "https://cdn.example.com/v1//asset"; /* COPY_MODE_TRAILING */',
        "const proto = (p) => `${p}://usr`;",
        "const rx = /https?:\\/\\//;",
        "module.exports = { keepEmpty, apiUrl, proto, rxHit: rx.test(apiUrl) };",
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
    const rCopyJs = assertDirHasZeroJsComments(outCopyJs, "minigame-copy-js", [
      "COPY_MODE_LINE_COMMENT",
      "COPY_MODE_EMPTY_BLOCK_COMMENT",
      "COPY_MODE_TRAILING",
    ]);
    failures.push(...rCopyJs.issues);
    const copiedMod = require(path.join(outCopyJs, "entry.js"));
    assert.equal(copiedMod.apiUrl, "https://cdn.example.com/v1//asset");
    assert.equal(copiedMod.proto("ttfile"), "ttfile://usr");
    assert.equal(copiedMod.rxHit, true);

    // 5. CLI `bundle --release`（编辑器原生导出 res://bundle/）vs `bundle --sourcemap`（dev 模式）
    const cliProj = path.join(tmpRoot, "cli-proj");
    fs.mkdirSync(path.join(cliProj, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(path.join(cliProj, "project.godot"), 'config_version=5\n[application]\nconfig/name="BundleCommentTest"\n', "utf8");
    fs.writeFileSync(
      path.join(cliProj, "scripts", "ts", "WorkerUnit.ts"),
      [
        'import { GodotBehaviour, gdclass } from "godottsx/godot";',
        "// BUNDLE_RELEASE_LINE_COMMENT_SECRET",
        '@gdclass({ name: "WorkerUnit", base: "Node" })',
        "export class WorkerUnit extends GodotBehaviour {",
        "  /* BUNDLE_RELEASE_BLOCK_COMMENT_SECRET */",
        "  _ready(): void {",
        "    /* BUNDLE_RELEASE_INNER_COMMENT_SECRET */",
        '    const ep = "https://api.example.com/a//b";',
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
    const rBundleRel = assertDirHasZeroJsComments(bundleDir, "cli-bundle-release", [
      "BUNDLE_RELEASE_LINE_COMMENT_SECRET",
      "BUNDLE_RELEASE_BLOCK_COMMENT_SECRET",
      "BUNDLE_RELEASE_INNER_COMMENT_SECRET",
    ]);
    failures.push(...rBundleRel.issues);
    const workerRelJs = fs.readFileSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js"), "utf8");
    assert.match(workerRelJs, /https:\/\/api\.example\.com\/a\/\/b/, "URL 字符串字面量不应被误删");
    assert.equal(fs.existsSync(path.join(bundleDir, "scripts", "ts", "WorkerUnit.js.map")), false, "release bundle 不应残留 .js.map");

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
      devSourcemapPreserved: true,
    }, null, 2));
    console.log("[PASS] 小游戏 / H5 业务 JS 与编辑器原生 res://bundle/ 去注释回归全部通过！");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main();
