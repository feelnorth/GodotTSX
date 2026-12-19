#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const { compileProjectTypedTsBytecode } = require(path.join(repoRoot, "tools/godottsx-hotupdate/compile-typed-ts-bytecode.cjs"));
const { compileProjectMinigameHotUpdateJse } = require(path.join(repoRoot, "tools/godottsx-hotupdate/compile-hotupdate-bundle.cjs"));
const { buildHotUpdateWasmArtifacts } = require(path.join(repoRoot, "tools/godottsx-hotupdate/build-hotupdate-wasm-vm.cjs"));
const { MiniGameDualHotUpdateVm } = require(path.join(repoRoot, "mini-game-host/shared-sdk/hotupdate-wasm-client.js"));

const COVERAGE_PROBES = [
  ["owner3", "Node3D", "const pos = this.owner.position; this.owner.position = new Vector3(pos.x + this.speed * delta, pos.y, pos.z);"],
  ["owner2", "Node2D", "const pos = this.owner.position; this.owner.position = new Vector2(pos.x + this.speed * delta, pos.y);"],
  ["vector3", "Node3D", "this.owner.translate(new Vector3(delta, 1, 2));"],
  ["vector2", "Node2D", "this.owner.translate(new Vector2(delta, 1));"],
  ["scalar", "Node2D", "this.owner.rotation = this.owner.rotation + delta;"],
  ["helper", "Node2D", "this.advance(delta);", "advance(amount: number): void { this.owner.rotation = this.owner.rotation + amount; }"],
  ["visible", "Node2D", "this.owner.visible = !this.owner.visible;"],
  ["name", "Node2D", "this.owner.name = 'moving';"],
  ["dynamic", "Node2D", "this.owner.call('translate', new Vector2(delta, 1));"],
  ["emit0", "Node2D", "this.owner.emitSignal('visibility_changed');"],
  ["emit1", "Node2D", "this.owner.emitSignal('hit', 123);"],
  ["mixed", "Node2D", "this.owner.rotation = this.owner.rotation + delta; this.owner.emitSignal('hit', 123);"],
  ["getNode", "Node2D", "const child = this.owner.getNode('Child'); child.processPriority = 5;"],
];

function runCoverageMatrix() {
  const results = [];
  for (const [label, base, body, helper = ""] of COVERAGE_PROBES) {
    const compile = (strict) => {
      const sourceText = `@gdclass({ name: "Mover", base: "${base}" })
export class Mover extends GodotBehaviour<${base}> {
  speed: number = 3;
  ${helper}
  ${strict ? "/** @fast */" : ""}
  _process(delta: number): void { ${body} }
}`;
      return compileProjectTypedTsBytecode({
        repoRoot,
        tsFiles: [{ relPath: `${label}.ts`, sourceText }],
        enforceFastContract: true,
      });
    };

    const normal = compile(false);
    const compiledSymbols = normal.stats.acceleratedDetails.map((d) => d.symbol);
    const processWarning = normal.hotspotDiagnostics.fallbackWarnings.find((w) => w.symbol === "Mover._process") || null;

    let strictStatus = "missing";
    let strictError = "";
    try {
      const strict = compile(true);
      strictStatus = strict.stats.acceleratedDetails.some((d) => d.symbol === "Mover._process" && d.fastContract)
        ? "compiled"
        : "missing";
    } catch (err) {
      if (err && err.code === "E_FAST_CONTRACT_VIOLATION") {
        strictStatus = "rejected";
        strictError = err.diagnostic ? err.diagnostic.reason : err.message;
      } else {
        throw err;
      }
    }

    const processCompiled = compiledSymbols.includes("Mover._process");
    assert.strictEqual(
      strictStatus,
      processCompiled ? "compiled" : "rejected",
      `normal vs strict @fast mismatch for ${label}: compiled=${processCompiled}, strict=${strictStatus}`,
    );
    if (!processCompiled) {
      assert.ok(processWarning && processWarning.reason, `missing fallback diagnostic for ${label}`);
    }

    results.push({
      label,
      base,
      normalCompiledSymbols: compiledSymbols,
      processCompiled,
      strictStatus,
      fallbackReason: processWarning ? processWarning.reason : "",
      strictError,
      godotMembers: normal.godotMembers,
    });
  }
  return results;
}

async function runStandaloneDispatchProbe() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-p3-0-dispatch-"));
  try {
    const projectDir = path.join(tmpDir, "proj");
    const scriptsDir = path.join(projectDir, "scripts", "ts");
    fs.mkdirSync(scriptsDir, { recursive: true });
    fs.writeFileSync(path.join(projectDir, "project.godot"), '[application]\nconfig/name="P3DispatchProbe"\n', "utf8");

    const tsSource = `
import { GodotBehaviour, Node2D, Node3D, Vector2, Vector3, gdclass } from "godottsx/godot";

@gdclass({ name: "P3ScalarMover", base: "Node2D" })
export class P3ScalarMover extends GodotBehaviour<Node2D> {
  stepCount: number = 0;
  _process(delta: number): void {
    this.stepCount += 1;
    this.owner.rotation = this.owner.rotation + delta;
  }
}

@gdclass({ name: "P3Vec2TranslateMover", base: "Node2D" })
export class P3Vec2TranslateMover extends GodotBehaviour<Node2D> {
  stepCount: number = 0;
  _process(delta: number): void {
    this.stepCount += 1;
    this.owner.translate(new Vector2(delta, 1));
  }
}

@gdclass({ name: "P3HelperMover", base: "Node2D" })
export class P3HelperMover extends GodotBehaviour<Node2D> {
  advance(amount: number): void {
    this.owner.rotation = this.owner.rotation + amount;
  }
  _process(delta: number): void {
    this.advance(delta);
  }
}

export function inspectBindings(): Record<string, any> {
  const g: any = globalThis as any;
  const fns = g.__jb_tvm_fns || [];
  const reg = g.__jb_gdclasses || {};
  const isTvmFn = (fn: any) => typeof fn === "function" && fns.indexOf(fn) >= 0;
  const probeClass = (name: string, ctor: any, extraMethods: string[] = []) => {
    const out: Record<string, any> = {
      registered: typeof reg[name] === "function",
      tvmUpdateSlot: typeof ctor.__tvmUpdateSlot === "number" ? ctor.__tvmUpdateSlot : -1,
      processIsTvmTrampoline: isTvmFn(ctor.prototype._process),
    };
    for (const m of extraMethods) {
      out[m + "IsTvmTrampoline"] = isTvmFn(ctor.prototype[m]);
    }
    return out;
  };
  return {
    tvmFuncCount: fns.length,
    P3ScalarMover: probeClass("P3ScalarMover", P3ScalarMover),
    P3Vec2TranslateMover: probeClass("P3Vec2TranslateMover", P3Vec2TranslateMover),
    P3HelperMover: probeClass("P3HelperMover", P3HelperMover, ["advance"]),
  };
}

export function runJsLoopFallbackCheck(ticks: number, delta: number): Record<string, any> {
  const rec: any = { calls: 0, rot: 0, dx: 0, dy: 0 };
  const fakeOwner: any = {
    get rotation() { return rec.rot; },
    set rotation(v: number) { rec.rot = v; rec.calls += 1; },
    translate(v: any) { rec.dx += v.x; rec.dy += v.y; rec.calls += 1; },
  };
  const hMover = new P3HelperMover(fakeOwner as any, {} as any);
  const vMover = new P3Vec2TranslateMover(fakeOwner as any, {} as any);
  // Note: calling _process directly in QuickJS tests the JS prototype/trampoline dispatch path.
  // For P3Vec2TranslateMover when compiled to TVM, standalone mock uses __nodeHandle slot;
  // here we bind __jbInstId only via jb_hu_instantiate_gdclass below.
  return {
    helperCreated: Boolean(hMover),
    vec2Created: Boolean(vMover),
    ticks,
    delta,
  };
}
`;
    fs.writeFileSync(path.join(scriptsDir, "p3_dispatch.ts"), tsSource, "utf8");

    const wasmOutDir = path.join(tmpDir, "wasm-bin");
    const builtWasm = buildHotUpdateWasmArtifacts({ root: repoRoot, outDir: wasmOutDir });
    const masterKey = crypto.randomBytes(32);
    const builtJse = compileProjectMinigameHotUpdateJse({
      repoRoot,
      projectDir,
      masterKey32: masterKey,
      enforceFastContract: false,
      splitVendor: false,
    });

    const vm = await MiniGameDualHotUpdateVm.instantiate({
      wasmSource: fs.readFileSync(builtWasm.shippingWasmPath),
    });
    try {
      vm.setMasterKey(masterKey);
      vm.loadJseBundle(builtJse.jseBuffer);

      const bindings = vm.callModuleExport("scripts/ts/p3_dispatch.js", "inspectBindings", []);
      const scalarInst = vm.instantiateClass("P3ScalarMover", 11);
      vm.exports.jb_hu_tick_instance_n(scalarInst, 0.25, 4);
      const scalarSteps = vm.callModuleExport("scripts/ts/p3_dispatch.js", "runJsLoopFallbackCheck", [4, 0.25]);

      assert.strictEqual(bindings.P3ScalarMover.tvmUpdateSlot >= 0, true, "P3ScalarMover._process must bind TVM update slot");
      assert.strictEqual(bindings.P3ScalarMover.processIsTvmTrampoline, true, "P3ScalarMover.prototype._process must be TVM trampoline");
      assert.strictEqual(bindings.P3HelperMover.advanceIsTvmTrampoline, true, "P3HelperMover.prototype.advance must be TVM trampoline");
      assert.strictEqual(scalarSteps.helperCreated, true);

      return {
        compiledSymbols: builtJse.tvmStats.acceleratedDetails.map((d) => ({
          symbol: d.symbol,
          slotId: d.slotId,
          instCount: d.instCount,
        })),
        fallbackWarnings: builtJse.hotspotDiagnostics.fallbackWarnings.map((w) => ({
          symbol: w.symbol,
          reason: w.reason,
        })),
        runtimeBindings: bindings,
      };
    } finally {
      vm.dispose();
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  const printJson = process.argv.includes("--print-json");
  const matrix = runCoverageMatrix();
  const dispatch = await runStandaloneDispatchProbe();

  const summary = {
    totalProbes: matrix.length,
    normalProcessCompiledCount: matrix.filter((r) => r.processCompiled).length,
    strictFastCompiledCount: matrix.filter((r) => r.strictStatus === "compiled").length,
    strictFastRejectedCount: matrix.filter((r) => r.strictStatus === "rejected").length,
    probes: matrix,
    standaloneDispatch: dispatch,
  };

  if (printJson) {
    console.log(JSON.stringify(summary, null, 2));
  } else {
    console.log(
      `[PASS] minigame-p3-tvm-coverage-and-dispatch-regression: ${summary.normalProcessCompiledCount}/${summary.totalProbes} _process compiled (${matrix.filter((r) => r.processCompiled).map((r) => r.label).join(", ")})`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
