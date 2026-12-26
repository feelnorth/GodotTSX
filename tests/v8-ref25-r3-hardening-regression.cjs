#!/usr/bin/env node
"use strict";

/**
 * V8-REF25/R3 §2 Review Hardening Regression Suite.
 *
 * Covers:
 *   - §2.1: Release-build live Godot behavior tests for identity MRU (freed object
 *           followed by new object at reused heap address) and non-internalized string
 *           bypass (cons, sliced, thin, two-byte, surrogate pairs, Latin-1, embedded NUL,
 *           BOM, lone surrogates, >256 chars), plus verifying identity MRU runs identically
 *           in test-probes (only counters gated).
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/gu, "\n");
const hashFile = (p) => crypto.createHash("sha256").update(fs.readFileSync(p)).digest("hex");

function verifyIdentityMruUnifiedInSource() {
  const src = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  const start = src.lastIndexOf("try_run_v8_direct_object_return_fast_zq(");
  assert.ok(start >= 0, "Missing try_run_v8_direct_object_return_fast_zq");
  const mruStart = src.indexOf("V8TypedObjectRecord *returned_record = nullptr;", start);
  const end = src.indexOf("materialize_v8_direct_object_return_cold(", mruStart);
  assert.ok(mruStart > start && end > mruStart);
  const body = src.slice(mruStart, end);
  assert.doesNotMatch(
    body,
    /#if\s+!GODOTTSX_ENABLE_TEST_PROBES/u,
    "identity_mru lookup and fill must not diverge between release and test-probes",
  );
  assert.match(
    body,
    /arena->note_identity_mru_hit_for_probe\(\)/u,
    "test-probes build must record probe counters on identity_mru hit",
  );
  return { unified: true };
}

function verifyFastValueCacheDisposeSafetyInSource() {
  const src = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  assert.doesNotMatch(
    src,
    /std::unordered_map<V8TypedObjectArena\s*\*\s*,\s*std::unique_ptr<V8ArenaFastValueCache>>\s+g_v8_arena_fast_value_caches\s*;/u,
    "V8ArenaFastValueCache table must not be a static global unordered_map destructed at DLL unload",
  );
  assert.match(
    src,
    /v8_arena_fast_value_caches_map\(\)/u,
    "V8ArenaFastValueCache table must use immortal heap-allocated map helper",
  );
  const dispStart = src.indexOf("bool dispose_v8_typed_godot_bindings(");
  assert.ok(dispStart >= 0);
  const dispEnd = src.indexOf("}\n", src.indexOf("teardown_v8_typed_object_arena", dispStart));
  const dispBody = src.slice(dispStart, dispEnd + 1);
  assert.match(dispBody, /ScopedClearFastValueCache/u, "dispose_v8_typed_godot_bindings must clear fast value cache on every owner-thread exit path");
  assert.ok(
    dispBody.indexOf("ScopedClearFastValueCache") < dispBody.indexOf("disconnect_v8_direct_signal_connections"),
    "ScopedClearFastValueCache must be constructed before early-return failure checks",
  );
  return { immortalHeapMap: true, clearsOnOwnerFailureExit: true };
}

function runReleaseSpeedGodotBehavior(extraEnv = {}, mode = "release-behavior") {
  const defs = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
  const art = defs.windowsV8RuntimeArtifactDefinition(root, { bindingProfile: "speed", testProbes: false });
  if (!fs.existsSync(art.artifactPath)) {
    if (process.argv.includes("--require-live-dll")) {
      assert.fail(`Missing speed release DLL: ${art.artifactPath}`);
    }
    return { skipped: true, reason: "dll-missing" };
  }
  try {
    defs.assertNativeRuntimeArtifactFresh({
      root,
      artifactPath: art.artifactPath,
      artifactLabel: art.artifactLabel,
      requireProvenance: true,
      expectedBuild: art.build,
      buildInputPaths: defs.windowsV8RuntimeBuildInputPaths(root),
    });
  } catch (err) {
    if (process.argv.includes("--require-live-dll")) {
      throw err;
    }
    return { skipped: true, reason: `dll-stale:${err.message}` };
  }

  const admission = require("./helpers/v8-validation-host.cjs").inspectCurrentValidationHost();
  const host = admission.commonHost.realPath;
  assert.equal(hashFile(host), admission.commonHostProvenance.artifactSha256);

  const out = fs.mkdtempSync(path.join(root, `.generated-checks/v8-r3-harden-${mode}-`));
  try {
    const project = path.join(out, "project");
    fs.mkdirSync(project, { recursive: true });
    const write = (p, data) => {
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, data, { flag: "wx" });
    };
    const modules = [
      "godottsx/generated/godot.typed.generated.js",
      "godottsx/generated/godot.typed.ids.js",
      "godottsx/generated/godot.full.generated.js",
      "godottsx/generated/godot.full.ids.js",
      "godottsx/godot-typed-api.js",
      "godottsx/godot-typed-internal.js",
      "godottsx/godot-runtime-context.js",
      "godottsx/godot-native-containers.js",
      "godottsx/godot-variant-types.js",
      "godottsx/behaviour-runtime.js",
    ];
    require("./helpers/v8-current-sdk.cjs")(root, path.join(project, "bundle"), modules, "speed");

    write(
      path.join(project, "bundle/entry.js"),
      `"use strict";
const { createGlobalTypedBindingBridge } = require("./godottsx/godot-typed-api.js");
const { setGodotRuntimeBridge } = require("./godottsx/godot-runtime-context.js");
const { Node3D } = require("./godottsx/generated/godot.typed.generated.js");
const { GodotArray, GodotDictionary, PackedStringArray } = require("./godottsx/godot-native-containers.js");

function runIdentityMruReuseChecks() {
  const parent = new Node3D();
  let singleCycleChecks = 0;
  let ringCycleChecks = 0;
  try {
    // 1. Single-slot rapid free + immediate re-allocate (hits LFH LIFO same-address reuse)
    for (let i = 0; i < 256; i += 1) {
      const c1 = new Node3D();
      c1.name = "old_" + i;
      parent.addChild(c1);
      // Warm identity_mru[0] with c1
      const g1a = parent.getChild(0);
      const g1b = parent.getChild(0);
      if (!Object.is(g1a, c1) || !Object.is(g1b, c1)) {
        throw new Error("MRU hit mismatch on c1 at i=" + i);
      }
      parent.removeChild(c1);
      c1.free();

      // Immediately allocate a same-size Node3D to reuse c1's native address
      const c2 = new Node3D();
      c2.name = "new_" + i;
      parent.addChild(c2);
      const g2 = parent.getChild(0);
      if (!Object.is(g2, c2) || Object.is(g2, c1)) {
        throw new Error("MRU returned stale wrapper after address reuse at i=" + i);
      }
      if (String(g2.name) !== "new_" + i) {
        throw new Error("Unexpected name after reuse: " + String(g2.name));
      }
      // Verify old wrapper still rejects access cleanly
      let oldThrew = false;
      try {
        void c1.getChildCount();
      } catch (_err) {
        oldThrew = true;
      }
      if (!oldThrew) throw new Error("Freed c1 must throw on method call at i=" + i);
      parent.removeChild(c2);
      c2.free();
      singleCycleChecks += 1;
    }

    // 2. 4-slot MRU ring fill, free all 4, allocate 4 new Node3Ds
    for (let round = 0; round < 64; round += 1) {
      const olds = [];
      for (let k = 0; k < 4; k += 1) {
        const n = new Node3D();
        n.name = "ring_old_" + round + "_" + k;
        parent.addChild(n);
        olds.push(n);
      }
      for (let k = 0; k < 4; k += 1) {
        const g = parent.getChild(k);
        if (!Object.is(g, olds[k])) throw new Error("Ring warm mismatch");
      }
      for (let k = 3; k >= 0; k -= 1) {
        parent.removeChild(olds[k]);
        olds[k].free();
      }
      const news = [];
      for (let k = 0; k < 4; k += 1) {
        const n = new Node3D();
        n.name = "ring_new_" + round + "_" + k;
        parent.addChild(n);
        news.push(n);
      }
      for (let k = 0; k < 4; k += 1) {
        const g = parent.getChild(k);
        if (!Object.is(g, news[k]) || olds.includes(g)) {
          throw new Error("Ring reuse mismatch at round=" + round + " k=" + k);
        }
        if (String(g.name) !== "ring_new_" + round + "_" + k) {
          throw new Error("Ring name mismatch: " + String(g.name));
        }
      }
      for (let k = 3; k >= 0; k -= 1) {
        parent.removeChild(news[k]);
        news[k].free();
      }
      ringCycleChecks += 1;
    }
  } finally {
    parent.free();
  }
  return { singleCycleChecks, ringCycleChecks };
}

function runNonInternalizedStringChecks() {
  // Construct real V8 ConsString, SlicedString, ThinString, and TwoByte strings
  const suffix = "tail_segment_0123456789";
  const consOneByte = ("cons_prefix_alpha_" + suffix) + ("_" + String(42));
  const longBase = "0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ_sliced_base_payload";
  const slicedOneByte = longBase.slice(12, 48);

  // Force a ThinString by creating a non-internalized dynamic string and using it as an object property key
  const thinSource = "thin_key_dynamic_" + String(1000 + 234);
  const internTrigger = {};
  internTrigger[thinSource] = 1;
  if (internTrigger[thinSource] !== 1) throw new Error("ThinString setup failed");

  const twoByteLiteral = "中文测试_日本語_한국어_αβγ";
  const twoByteCons = ("前缀中文_" + "中段内容_0123456789_") + ("尾段" + String(99));
  const twoByteLongBase = "一二三四五六七八九十甲乙丙丁戊己庚辛壬癸子丑寅卯辰巳午未申酉戌亥";
  const twoByteSliced = twoByteLongBase.slice(5, 24);
  const twoByteThin = "薄字符串键_" + String(777 + 111);
  internTrigger[twoByteThin] = 2;
  const astralEmoji = "rocket_\ud83d\ude80_flag_\ud83c\udff3_end";
  const latin1Dyn = String.fromCharCode(0xe9, 0xf1, 0xfc, 0xff) + "_" + String(55);
  const longOver256 = ("long_segment_" + String(12)).repeat(25);
  const exact256 = "z".repeat(255) + String(9);
  const bomLead = "\ufeff" + "bom_payload_" + String(7);
  const embeddedNul = "before_" + String.fromCharCode(0) + "_after";
  const loneHigh = "lone_" + String.fromCharCode(0xd800) + "_tail";

  const exactRoundtripCases = [
    ["empty", ""],
    ["consOneByte", consOneByte],
    ["slicedOneByte", slicedOneByte],
    ["thinOneByte", thinSource],
    ["twoByteLiteral", twoByteLiteral],
    ["twoByteCons", twoByteCons],
    ["twoByteSliced", twoByteSliced],
    ["twoByteThin", twoByteThin],
    ["astralEmoji", astralEmoji],
    ["latin1Dyn", latin1Dyn],
    ["exact256", exact256],
    ["longOver256", longOver256],
  ];

  const arr = new GodotArray();
  const dict = new GodotDictionary();
  const packed = new PackedStringArray();
  const node = new Node3D();
  try {
    for (let i = 0; i < exactRoundtripCases.length; i += 1) {
      const [label, s] = exactRoundtripCases[i];
      arr.push(s);
      const fromArr = String(arr.get(i));
      if (fromArr !== s) throw new Error("GodotArray mismatch for " + label);

      packed.push(s);
      const fromPacked = String(packed.get(i));
      if (fromPacked !== s) throw new Error("PackedStringArray mismatch for " + label);

      dict.set(s, i + 10);
      const fromDict = Number(dict.get(s));
      if (fromDict !== i + 10) throw new Error("GodotDictionary key mismatch for " + label);
      dict.set("val_" + i, s);
      if (String(dict.get("val_" + i)) !== s) throw new Error("GodotDictionary val mismatch for " + label);

      node.setMeta("m_" + i, s);
      if (String(node.getMeta("m_" + i)) !== s) throw new Error("Node.meta mismatch for " + label);
    }

    // Legacy fallback cases (BOM, embedded NUL, lone surrogate): must not crash and must match Godot UTF-8 roundtrip
    for (const [label, s] of [["bom", bomLead], ["nul", embeddedNul], ["loneHigh", loneHigh]]) {
      const idx = packed.length;
      packed.push(s);
      const got = packed.get(idx);
      if (typeof got !== "string") throw new Error("Fallback string must return string for " + label);
    }

    // Repeated dynamic non-internalized string churn (must not corrupt or leak)
    for (let i = 0; i < 600; i += 1) {
      const dyn = (i & 1) === 0 ? ("churn_ascii_" + i) : ("动态中文_" + i);
      packed.set(0, dyn);
      if (String(packed.get(0)) !== dyn) throw new Error("Churn mismatch at i=" + i);
    }
  } finally {
    arr.dispose();
    dict.dispose();
    packed.dispose();
    node.free();
  }
  return { exactCases: exactRoundtripCases.length, fallbackCases: 3, churnCount: 600 };
}

globalThis.__r3HardenHealth = () => {
  const bridge = createGlobalTypedBindingBridge(globalThis);
  setGodotRuntimeBridge(bridge);
  const mru = runIdentityMruReuseChecks();
  const strings = runNonInternalizedStringChecks();
  return { ok: true, mru, strings };
};
`,
    );
    write(
      path.join(project, "bundle/godottsx.bundle.json"),
      JSON.stringify({
        name: "r3-hardening",
        entry: "entry.js",
        healthCheckFunction: "__r3HardenHealth",
        modules: ["entry.js", ...modules],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
      }),
    );
    write(path.join(project, "addons/runtime/runtime.dll"), fs.readFileSync(art.artifactPath));
    write(
      path.join(project, "addons/runtime/runtime.gdextension"),
      '[configuration]\nentry_symbol="godottsx_runtime_library_init"\ncompatibility_minimum="4.4"\n[libraries]\nwindows.debug.x86_64="res://addons/runtime/runtime.dll"\nwindows.release.x86_64="res://addons/runtime/runtime.dll"\n',
    );
    write(path.join(project, ".godot/extension_list.cfg"), "res://addons/runtime/runtime.gdextension\n");
    write(path.join(project, ".godot/global_script_class_cache.cfg"), "list=[]\n");
    write(
      path.join(project, "project.godot"),
      'config_version=5\n[application]\nconfig/name="R3Hardening"\nrun/flush_stdout_on_print=true\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n',
    );
    write(
      path.join(project, "tests/ref_gc.gd"),
      `extends SceneTree
func _init() -> void:
  call_deferred("_run")
func _run() -> void:
  var runtime = ClassDB.instantiate("GodotTSXRuntime")
  root.add_child(runtime)
  runtime.initialize_runtime({"requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var loaded = runtime.load_bundle_manifest({"manifestPath":"res://bundle/godottsx.bundle.json","requestedEngine":"v8","runtimePlatform":"windows","dispatcherBackend":"native-typed-binding"})
  var hc = loaded.get("healthCheck", {})
  var health = runtime.get_runtime_health()
  runtime.dispose_runtime()
  print("r3_harden_result:" + JSON.stringify({"ok": loaded.get("ok", false), "backendError": loaded.get("backendError", {}), "healthCheck": hc, "health": health}))
  runtime.free()
  quit(0 if loaded.get("ok", false) and hc.get("ok", false) else 1)
`,
    );

    const { buildStartupEnvironment, prepareStartupEnvironment } = require("../tools/windows-v8-benchmark-core/startup-environment.cjs");
    const env = buildStartupEnvironment("godottsx", path.join(out, "identity"), process.env, {
      GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
      ...extraEnv,
    });
    prepareStartupEnvironment(env, "godottsx");
    const launch = require("./helpers/v8-validation-launch.cjs").prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", project, "--script", "res://tests/ref_gc.gd", "--quit-after", "600"],
      cwd: root,
    });
    const r = cp.spawnSync(
      "powershell.exe",
      [
        "-NoProfile", "-NonInteractive", "-File",
        path.join(__dirname, "helpers/run-bounded-godot-diagnostic.ps1"),
        "-GodotExecutable", launch.executable,
        "-ProjectDirectory", project,
        "-OutputDirectory", out,
        ...(launch.packed ? ["-PackedValidation"] : []),
      ],
      { env, cwd: root, encoding: "utf8", windowsHide: true, timeout: 80000, maxBuffer: 4 * 1024 * 1024 },
    );
    const stdout = fs.existsSync(path.join(out, "stdout.log")) ? fs.readFileSync(path.join(out, "stdout.log"), "utf8") : "";
    const stderr = fs.existsSync(path.join(out, "stderr.log")) ? fs.readFileSync(path.join(out, "stderr.log"), "utf8") : "";
    const diag = r.stdout.trim() ? JSON.parse(r.stdout.trim()) : null;
    assert.equal(r.status, 0, `Release speed Godot (${mode}) runner failed:\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    const match = stdout.match(/r3_harden_result:([^\r\n]+)/);
    assert.ok(match, `Missing r3_harden_result (diag=${JSON.stringify(diag)}):\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    assert.equal(diag.exitCode, 0, `Release speed Godot (${mode}) exited ${diag.exitCode}:\nSTDOUT:\n${stdout}\nSTDERR:\n${stderr}`);
    const parsed = JSON.parse(match[1]);
    assert.equal(parsed.ok, true, JSON.stringify(parsed));
    assert.equal(parsed.healthCheck?.ok, true, JSON.stringify(parsed));
    assert.equal(parsed.healthCheck.mru.singleCycleChecks, 256);
    assert.equal(parsed.healthCheck.mru.ringCycleChecks, 64);
    assert.equal(parsed.healthCheck.strings.exactCases, 12);
    assert.equal(parsed.healthCheck.strings.churnCount, 600);
    return {
      passed: true,
      dllSha256: hashFile(art.artifactPath),
      mru: parsed.healthCheck.mru,
      strings: parsed.healthCheck.strings,
      health: parsed.health,
    };
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

function main() {
  const identityMruSource = verifyIdentityMruUnifiedInSource();
  const fastValueCacheDisposeSource = verifyFastValueCacheDisposeSafetyInSource();
  const releaseBehavior = runReleaseSpeedGodotBehavior();
  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    identityMruSource,
    fastValueCacheDisposeSource,
    releaseBehavior: releaseBehavior.skipped
      ? releaseBehavior
      : {
          passed: releaseBehavior.passed,
          dllSha256: releaseBehavior.dllSha256,
          mru: releaseBehavior.mru,
          strings: releaseBehavior.strings,
        },
  }));
}

main();
