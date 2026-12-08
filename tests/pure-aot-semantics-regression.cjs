"use strict";

const assert = require("node:assert/strict");
const path = require("node:path");
const { pathToFileURL } = require("node:url");
const { compileProjectAotWasm, compileProjectAotStaticCpp } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
const repoRoot = path.resolve(__dirname, "..");
const options = sourceText => ({ repoRoot, aotFiles: [{ relPath: "probe.aot.ts", sourceText }] });

async function main() {
  const built = compileProjectAotWasm(options(`
    export function truth(x: number): number { return x ? 1 : 0; }
    export function rounded(x: number): number { return Math.round(x); }
    export function inLoop(x: number): number {
      let y = x;
      for (let i = 0; i < 1; i++) { y = Math.round(y); }
      return y;
    }
    export function code(i: number): number { const t = "az"; return t.charCodeAt(i); }
  `));
  const runtime = await import(pathToFileURL(path.join(repoRoot, "dist/js-core/worker-runtime.js")).href);
  await runtime.loadWasmAotModule(built.wasmBuffer);
  const functions = Object.fromEntries(built.exportedManifestEntries.map(entry => [
    entry.exportName, x => globalThis.__jsb_wasm_aot.callSync(entry.slotId, x),
  ]));
  const mismatches = [];
  for (const x of [NaN, -0, 0, Infinity, -Infinity, 2 ** 32 + 3, -2.5, -0.5, -0.25, 0.49999999999999994, 0.5, 1.9]) {
    for (const [name, expected] of Object.entries({
      truth: x ? 1 : 0, rounded: Math.round(x), inLoop: Math.round(x), code: "az".charCodeAt(x),
    })) {
      const actual = functions[name](x);
      if (!Object.is(actual, expected)) mismatches.push({ name, x, actual, expected });
    }
  }
  assert.deepEqual(mismatches, []);
  for (const op of ["<", "<=", ">", ">="]) {
    assert.throws(() => compileProjectAotStaticCpp(options(
      `export function compare(a: string, b: string) { return a ${op} b ? 1 : 0; }`)), /UTF-16/);
  }
  for (const expression of ["s.length", "s.charCodeAt(1)", "s[1]"]) {
    assert.throws(() => compileProjectAotStaticCpp(options(
      `export function read(s: string) { return ${expression}; }`)), /UTF-16/);
  }
  assert.throws(() => compileProjectAotStaticCpp(options(
    'export function loneSurrogate() { return "\\ud800"; }')), /UTF-16/);
  assert.throws(() => compileProjectAotStaticCpp(options(
    'export function equal(a: string, b: string) { return a === b; }')), /UTF-16/);
  console.log("[PASS] V8/Wasm AOT 数值边界和 UTF-16 回退");
}

main().catch(error => { console.error(error); process.exitCode = 1; });
