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
    "Base.ts": 'import { GodotBehaviour } from "godottsx"; export abstract class Base extends GodotBehaviour { _physics_process(delta: number): void {} }',
    "Player.ts": 'import { gdclass } from "godottsx/godot"; import { Base } from "./Base"; @gdclass({name:"Player",base:"Node"}) export class Player extends Base { _ready(): void {} }',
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
  const cleanRoot = path.join(projectDir, ".repo");
  const distTypes = path.join(cleanRoot, "dist/js-core");
  fs.cpSync(path.join(repoRoot, "dist/js-core"), distTypes, {
    recursive: true, filter: file => fs.statSync(file).isDirectory() || file.endsWith(".d.ts"),
  });
  function analyze() {
    const result = analyzeAndCompileProjectMonolithicAot({ repoRoot: cleanRoot, projectDir, allTsFiles, disableGdClassAot: true });
    const player = result.authoringByPath.get("res://Player.ts");
    return { promoted: result.auditReport.promotedScripts.map(s => s.file).sort(), lifecycle: player.lifecycle,
      physics: player.hasPhysicsProcessHook, process: player.hasProcessHook };
  }
  const fallback = analyze();
  const installedTypes = path.join(projectDir, "libs/godottsx/types");
  fs.cpSync(distTypes, installedTypes, { recursive: true });
  fs.writeFileSync(path.join(installedTypes, "godot.d.ts"), 'export * from "./index.js";\n');
  assert.deepEqual(fallback, analyze());
  assert.deepEqual(fallback.promoted, ["constAlias.ts", "explicit.aot.ts", "loop.ts", "marked.ts", "parallel.ts", "worker.ts", "workerOptions.ts"]);
  assert.equal(fallback.physics, true);
  assert.equal(fallback.process, false);
  console.log("[PASS] 循环、跨文件内核与显式 AOT 标记准入");
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true });
}
