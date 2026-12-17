#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const root = path.resolve(__dirname, "..");
const { compileProjectMinigameHotUpdateJse } = require(
  path.join(root, "tools", "godottsx-hotupdate", "compile-hotupdate-bundle.cjs"),
);
const { MiniGameDualHotUpdateVm } = require(
  path.join(root, "mini-game-host", "shared-sdk", "hotupdate-wasm-client.js"),
);

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-b3-sec1-reg-"));
  try {
    const projDir = path.join(tmpRoot, "real-sdk-proj");
    fs.mkdirSync(path.join(projDir, "scripts", "ts"), { recursive: true });
    fs.writeFileSync(
      path.join(projDir, "project.godot"),
      'config_version=5\n[application]\nconfig/name="sec1-reg"\n',
      "utf8",
    );

    const secretMarker = "SECRET_BUSINESS_FORMULA_991188";
    const probeTsPath = path.join(projDir, "scripts", "ts", "SdkProbe.ts");
    const makeProbeSource = (versionNum) => `import {
  AnimationPlayer,
  Area2D,
  Area3D,
  Color,
  ColorRect,
  GodotBehaviour,
  InputEventKey,
  Node2D,
  Node3D,
  ResourceLoader,
  Timer,
  Tween,
  Vector2,
  Vector3,
  assertFast,
  gdclass,
  gdexport,
} from "godottsx/godot";

@gdclass({ name: "SdkProbeActor", base: "Node3D" })
export class SdkProbeActor extends GodotBehaviour<Node3D> {
  @gdexport("int")
  versionTag = ${versionNum};

  inspectSdkSurface(): Record<string, unknown> {
    const v3 = new Vector3(3, 4, 0);
    const vn = v3.normalized();
    const v2 = new Vector2(6, 8);
    const c = new Color(0.25, 0.5, 0.75, 1.0);
    const protoDesc = Object.getOwnPropertyDescriptor(globalThis, "__godottsxNativeValuePrototypesV1");
    return {
      versionTag: this.versionTag,
      hasLegacySetPos3D: typeof (GodotBehaviour.prototype as any).setNodePosition3D,
      hasLegacyGetPos3D: typeof (GodotBehaviour.prototype as any).getNodePosition3D,
      hasAssertFast: typeof assertFast,
      node3dClassId: Node3D.typedClassId,
      node2dClassId: Node2D.typedClassId,
      colorRectClassId: ColorRect.typedClassId,
      tweenClassId: Tween.typedClassId,
      resourceLoaderClassId: ResourceLoader.typedClassId,
      inputEventKeyClassId: InputEventKey.typedClassId,
      timerClassId: Timer.typedClassId,
      area3dClassId: Area3D.typedClassId,
      area2dClassId: Area2D.typedClassId,
      animPlayerClassId: AnimationPlayer.typedClassId,
      v3Len: v3.length(),
      v3NormX: vn.x,
      v3NormIsVec3: vn instanceof Vector3,
      v2Len: v2.length(),
      colorR: c.r,
      protoFrozen: Boolean(protoDesc && protoDesc.writable === false && protoDesc.configurable === false),
      secretCheck: "${secretMarker}".length,
    };
  }
}
`;

    fs.writeFileSync(probeTsPath, makeProbeSource(1), "utf8");
    const masterKey = crypto.randomBytes(32);
    const v1 = compileProjectMinigameHotUpdateJse({
      repoRoot: root,
      projectDir: projDir,
      masterKey32: masterKey,
      version: "1.0.0",
      splitVendor: true,
    });

    // 1. Verify real multi-module SDK is compiled into vendor.jse (replacing legacy shim)
    assert.ok(v1.vendorSplit, "vendorSplit must be produced");
    const moduleIds = new Set(v1.symbolMap.modules.map((m) => m.moduleId));
    for (const requiredMod of [
      "node_modules/godottsx/index.js",
      "node_modules/godottsx/godot.js",
      "node_modules/godottsx/godot-typed-api.js",
      "node_modules/godottsx/behaviour-runtime.js",
      "node_modules/godottsx/generated/godot.typed.generated.js",
      "node_modules/godottsx/generated/godot.full.generated.js",
    ]) {
      assert.ok(moduleIds.has(requiredMod), `Missing real SDK module in .jse: ${requiredMod}`);
    }

    // 2. Verify vendorContentId stability across routine logic updates
    fs.writeFileSync(probeTsPath, makeProbeSource(2), "utf8");
    const v2 = compileProjectMinigameHotUpdateJse({
      repoRoot: root,
      projectDir: projDir,
      masterKey32: masterKey,
      version: "1.0.1",
      splitVendor: true,
    });
    assert.equal(
      v2.vendorSplit.vendorContentId,
      v1.vendorSplit.vendorContentId,
      "vendorContentId must remain identical when only gameplay logic changes",
    );

    // 3. Load split vendor.jse + logic.jse into standalone QuickJS VM & verify real SDK + shim removal
    const wasmBrPath = path.join(root, "tools", "godottsx-hotupdate", "bin", "godottsx_hotupdate_vm.wasm.br");
    const wasmBytes = zlib.brotliDecompressSync(fs.readFileSync(wasmBrPath));
    const vm = await MiniGameDualHotUpdateVm.instantiate({ wasmSource: wasmBytes, preferColocated: false });
    try {
      vm.setMasterKey(masterKey);
      vm.loadVendorJseBundle(v1.vendorSplit.vendorJseBuffer);
      vm.loadJseBundle(v1.vendorSplit.logicJseBuffer);

      const inst1 = vm.instantiateClass("SdkProbeActor", 10, { versionTag: 1 });
      const surface1 = vm.callInstanceMethod(inst1, "inspectSdkSurface", []);
      assert.equal(surface1.versionTag, 1);
      assert.equal(surface1.hasLegacySetPos3D, "undefined", "Legacy shim setNodePosition3D must be removed");
      assert.equal(surface1.hasLegacyGetPos3D, "undefined", "Legacy shim getNodePosition3D must be removed");
      assert.equal(surface1.hasAssertFast, "function");
      assert.ok(surface1.node3dClassId > 0);
      assert.ok(surface1.node2dClassId > 0);
      assert.ok(surface1.colorRectClassId > 0);
      assert.ok(surface1.tweenClassId > 0);
      assert.ok(surface1.resourceLoaderClassId > 0);
      assert.ok(surface1.inputEventKeyClassId > 32767, "InputEventKey tests > int16_t class ID range");
      assert.ok(surface1.timerClassId > 0);
      assert.ok(surface1.area3dClassId > 0);
      assert.ok(surface1.area2dClassId > 0);
      assert.ok(surface1.animPlayerClassId > 0);
      assert.ok(Math.abs(surface1.v3Len - 5.0) < 1e-6);
      assert.ok(Math.abs(surface1.v3NormX - 0.6) < 1e-6);
      assert.equal(surface1.v3NormIsVec3, true);
      assert.ok(Math.abs(surface1.v2Len - 10.0) < 1e-6);
      assert.equal(surface1.colorR, 0.25);
      assert.equal(surface1.protoFrozen, true);

      // 4. Verify monolithic v1 -> v2 hot-swap into same JSContext preserves frozen prototypes cleanly
      vm.loadJseBundle(v1.jseBuffer);
      vm.loadJseBundle(v2.jseBuffer);
      const inst2 = vm.instantiateClass("SdkProbeActor", 11, { versionTag: 2 });
      const surface2 = vm.callInstanceMethod(inst2, "inspectSdkSurface", []);
      assert.equal(surface2.versionTag, 2);
      assert.equal(surface2.protoFrozen, true);

      // 5. Verify commercial protection (§1.6): tamper, wrong key, plaintext JS, no source leak
      for (const buf of [v1.jseBuffer, v1.vendorSplit.vendorJseBuffer, v1.vendorSplit.logicJseBuffer]) {
        assert.equal(buf.indexOf(Buffer.from(secretMarker, "utf8")), -1, "Plaintext business marker must not leak into .jse");
        assert.equal(buf.indexOf(Buffer.from("inspectSdkSurface", "utf8")), -1, "Plaintext JS source must not leak into .jse");
      }

      // 5a. Plaintext JS must be rejected
      const plainJs = Buffer.from('module.exports = { hacked: true };\n', "utf8");
      assert.throws(() => vm.loadJseBundle(plainJs), "Plaintext JS must be rejected by loadJseBundle");
      assert.throws(() => vm.loadVendorJseBundle(plainJs), "Plaintext JS must be rejected by loadVendorJseBundle");

      // 5b. 1-bit tamper in header, ciphertext body, and auth tag must all be rejected
      for (const offset of [0, 20, 46, Math.floor(v1.jseBuffer.length / 2), v1.jseBuffer.length - 1]) {
        const tampered = Buffer.from(v1.jseBuffer);
        tampered[offset] ^= 0x01;
        assert.throws(() => vm.loadJseBundle(tampered), `Tampered byte at offset ${offset} must be rejected`);
      }

      // 5c. Wrong master key must be rejected
      const wrongKey = Buffer.from(masterKey);
      wrongKey[0] ^= 0x80;
      vm.setMasterKey(wrongKey);
      assert.throws(() => vm.loadJseBundle(v1.jseBuffer), "Wrong master key must be rejected");
      assert.throws(() => vm.loadVendorJseBundle(v1.vendorSplit.vendorJseBuffer), "Wrong master key must reject vendor.jse");
    } finally {
      vm.dispose();
    }

    // 6. Verify static build & colocated binding wiring contract (structural checks, no whole-file hashing)
    const scsub = fs.readFileSync(
      path.join(root, "tools", "godot-web-minigame-template", "custom_modules", "godottsx_web_static", "SCsub"),
      "utf8",
    );
    assert.ok(scsub.includes('"_jb_hu_run_gc"'), "Static SCsub must export _jb_hu_run_gc");

    const sconstruct = fs.readFileSync(
      path.join(root, "native", "godottsx_runtime", "web", "web_static_sconstruct.py"),
      "utf8",
    );
    assert.ok(
      sconstruct.includes("backends/quickjs/quickjs_typed_bindings.cpp"),
      "web_static_sconstruct.py must compile quickjs_typed_bindings.cpp into libgodottsx_web_static.a",
    );
    assert.ok(
      sconstruct.includes("GODOTTSX_COLOCATED_QJS_FAST_PATH"),
      "web_static_sconstruct.py must wire GODOTTSX_COLOCATED_QJS_FAST_PATH",
    );

    const qjsBindingsCpp = fs.readFileSync(
      path.join(root, "native", "godottsx_runtime", "backends", "quickjs", "quickjs_typed_bindings.cpp"),
      "utf8",
    );
    assert.ok(
      qjsBindingsCpp.includes("encode_quickjs_ctor_class_magic") &&
        qjsBindingsCpp.includes("decode_quickjs_ctor_class_magic"),
      "quickjs_typed_bindings.cpp must encode large (>32767) class IDs without int16_t truncation",
    );
    assert.ok(
      qjsBindingsCpp.includes("web_compact_call_property_get") &&
        qjsBindingsCpp.includes("web_compact_fast_get_prop") &&
        qjsBindingsCpp.includes("quickjs_create_callable_from_function"),
      "quickjs_typed_bindings.cpp must wire web_compact slow/fast paths and createCallableFromFunction",
    );

    console.log("[PASS] Batch 3 §1 real-SDK vendor.jse compilation, shim removal, hot-swap & .jse v2 security regression passed.");
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
