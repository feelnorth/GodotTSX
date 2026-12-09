"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { analyzeAndCompileProjectMonolithicAot } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const repoRoot = path.resolve(__dirname, "..");
const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), "gdclass-aot-hot-"));
try {
  const relPath = "Mover.ts";
  const absPath = path.join(projectDir, relPath);
  const sourceText = `import { gdclass, GodotBehaviour, Node2D, Vector2 } from "godottsx/godot";
@gdclass({ name: "Mover", base: "Node2D" })
export class Mover extends GodotBehaviour {
  _process(delta: number): void {
    const n = this.getNativeNode<Node2D>();
    const p = n.position;
    n.position = p;
    n.translate(p);
  }
  series(n: number): number {
    let total = 0;
    for (let i = 0; i < n; i++) total += i * 0.25;
    return total;
  }
  cold(n: number): number { return n + 3; }
}`;
  fs.writeFileSync(absPath, sourceText);
  const result = analyzeAndCompileProjectMonolithicAot({ repoRoot, projectDir, disableGdClassAot: false,
    allTsFiles: [{ relPath, resPath: "res://" + relPath, absPath, sourceText }] });
  assert.equal(result.promotedGdClassCount, 1, JSON.stringify(result.auditReport));
  const cpp = result.monolithicCppSource.split(/struct GtxCls\w* final \{/u).at(-1);
  for (const name of ["get_position", "set_position", "translate"]) assert.ok(cpp.includes("->" + name + "("), name);
  const loop = cpp.match(/for \(;[^]*?\n\s*\}/u);
  assert.ok(loop);
  assert.doesNotMatch(loop[0], /gtx_unmask|volatile|switch \(/u);
  assert.equal((cpp.match(/volatile uint32_t _opq/gu) || []).length, 1, "cold method keeps its wrapper");
  console.log("Class AOT uses typed Godot accessors, loop-entry constants and cold method protection.");
} finally {
  fs.rmSync(projectDir, { recursive: true, force: true });
}
