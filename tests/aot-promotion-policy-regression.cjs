"use strict";

// 用真实模块解析验证 SDK 别名、命名空间和同名业务函数。
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { analyzeAndCompileProjectMonolithicAot } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const repoRoot = path.resolve(__dirname, "..");
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-aot-policy-"));
try {
  const small = "export function score(x: number): number { return x * 2; }";
  const loop = "export function sum(x: number): number { let s = 0; for(let i=0;i<x;i++) s += i; return s; }";
  const sources = {
    "small.ts": small, "mixed.ts": small + "\n" + loop, "loop.ts": loop,
    "explicit.aot.ts": small, "marked.ts": "// @godottsx-aot\n" + small,
    "worker.ts": small, "workerOptions.ts": small, "parallel.ts": small, "unrelated.ts": small,
    "constAlias.ts": small,
    "use.ts": `import { runTaskAsync as dispatch } from "godottsx/godot";
      import * as sdk from "godottsx/godot";
      import { score as compute } from "./worker";
      import { score as withOptions } from "./workerOptions";
      import * as other from "./parallel";
      import { score as cold } from "./unrelated";
      import { score as aliased } from "./constAlias";
      const submit = sdk.runTaskAsync;
      const kernel = (aliased);
      function parallelFor(fn: Function) { return fn(2); }
      export function exercise() { dispatch(compute, 2); dispatch({}, withOptions, 3); sdk.parallelFor(other.score, 2); submit(kernel, 2); parallelFor(cold); }`,
  };
  const allTsFiles = Object.entries(sources).map(([relPath, sourceText]) => {
    const absPath = path.join(projectDir, relPath);
    fs.writeFileSync(absPath, sourceText);
    return { relPath, absPath, sourceText, resPath: "res://" + relPath };
  });
  const report = analyzeAndCompileProjectMonolithicAot({ repoRoot, projectDir, allTsFiles }).auditReport;
  const promoted = report.promotedScripts.map(s => s.file).sort();
  assert.deepEqual(promoted, ["constAlias.ts", "explicit.aot.ts", "loop.ts", "marked.ts", "parallel.ts", "worker.ts", "workerOptions.ts"]);
  console.log("[PASS] 循环、跨文件内核与显式 AOT 标记准入");
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true });
}
