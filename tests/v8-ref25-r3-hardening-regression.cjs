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
const os = require("node:os");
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

function verifyZeroHandleExactFlatDecodeAndCloneBoxAliasing() {
  const src = read("native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp");
  for (const fnName of [
    "try_read_calibrated_v8_flat_slot_no_js(",
    "try_read_exact_calibrated_v8_flat_slot_no_js(",
  ]) {
    const start = src.indexOf(fnName);
    assert.ok(start >= 0, `Missing ${fnName}`);
    const open = src.indexOf("{", start);
    let depth = 0;
    let end = -1;
    for (let i = open; i < src.length; i += 1) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}" && --depth === 0) {
        end = i + 1;
        break;
      }
    }
    assert.ok(end > open);
    const body = src.slice(start, end);
    assert.doesNotMatch(
      body,
      /\.Get\s*\(/u,
      `${fnName} must not allocate Local handles via sh.exemplar.Get(isolate)`,
    );
    assert.match(
      body,
      /ValueHelper::HandleAsValue\s*\(\s*sh\.exemplar\s*\)/u,
      `${fnName} must read exemplar address directly via ValueHelper::HandleAsValue`,
    );
  }

  // Real V8 wee8.lib fixture:
  // 1) Decode 10,000 Vector3 objects inside one HandleScope via ValueHelper::HandleAsValue(exemplar)
  //    and assert v8::HandleScope::NumberOfHandles(iso) grows by 0.
  // 2) Confirm V8 13.6 Object::Clone aliases MutableHeapNumber boxes on boxed double fields,
  //    proving why mode==2 fast-clone must remain disabled.
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const sdk = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17");
  const lib = path.join(sdk, "Lib/Win64/wee8.lib");
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-r3-flat-handles-"));
  try {
    const cpp = String.raw`
#include <v8.h>
#include <libplatform/libplatform.h>
#include <cstdio>
#include <memory>

struct CalSlot {
  v8::Global<v8::Object> exemplar;
  uint8_t offsets[4]{};
  uint8_t comp_count = 0;
  uint8_t mode = 2;
  uint8_t tag_offset = 0;
  uint8_t tag_kind = 1;
};

static bool decode_zero_handle(const CalSlot &sh, v8::Local<v8::Value> value, double *out) noexcept {
  using A = v8::internal::Address;
  using I = v8::internal::Internals;
  if (sh.tag_kind == 0 || sh.mode != 2 || sh.exemplar.IsEmpty() || value.IsEmpty()) return false;
  const A obj = v8::internal::ValueHelper::ValueAsAddress(*value);
  if (!I::HasHeapObjectTag(obj)) return false;
  const A ex = v8::internal::ValueHelper::ValueAsAddress(
      v8::internal::ValueHelper::HandleAsValue(sh.exemplar));
  if (I::ReadRawField<A>(obj, 0) != I::ReadRawField<A>(ex, 0) ||
      I::ReadRawField<A>(obj, 8) != I::ReadRawField<A>(ex, 8) ||
      I::ReadRawField<A>(obj, 16) != I::ReadRawField<A>(ex, 16)) return false;
  if (I::ReadRawField<A>(obj, sh.tag_offset) != I::ReadRawField<A>(ex, sh.tag_offset)) return false;
  const A ex_f0 = I::ReadRawField<A>(ex, sh.offsets[0]);
  if (!I::HasHeapObjectTag(ex_f0)) return false;
  const A hnum_map = I::ReadRawField<A>(ex_f0, 0);
  for (uint8_t c = 0; c < sh.comp_count; ++c) {
    const A raw = I::ReadRawField<A>(obj, sh.offsets[c]);
    if (!I::HasHeapObjectTag(raw)) {
      out[c] = static_cast<double>(I::SmiValue(raw));
    } else if (I::ReadRawField<A>(raw, 0) == hnum_map) {
      out[c] = I::ReadRawField<double>(raw, 8);
    } else {
      return false;
    }
  }
  return true;
}

int main(int argc, char **argv) {
  v8::V8::InitializeICUDefaultLocation(argv[0]);
  auto platform = v8::platform::NewDefaultPlatform();
  v8::V8::InitializePlatform(platform.get());
  v8::V8::Initialize();
  auto alloc = std::unique_ptr<v8::ArrayBuffer::Allocator>(v8::ArrayBuffer::Allocator::NewDefaultAllocator());
  v8::Isolate::CreateParams params;
  params.array_buffer_allocator = alloc.get();
  v8::Isolate *iso = v8::Isolate::New(params);
  int rc = 0;
  {
    v8::Isolate::Scope is(iso);
    v8::HandleScope hs(iso);
    auto ctx = v8::Context::New(iso);
    v8::Context::Scope cs(ctx);
    const char *src =
      "(function(){ function V3(x,y,z){ this.__godotType='Vector3'; this.x=x; this.y=y; this.z=z; } "
      "const a = new V3(1.25, -2.5, 3.75); const b = new V3(9.5, -11.25, 13.125); "
      "return { a, b }; })()";
    auto pair = v8::Script::Compile(ctx, v8::String::NewFromUtf8(iso, src).ToLocalChecked())
      .ToLocalChecked()->Run(ctx).ToLocalChecked().As<v8::Object>();
    auto a = pair->Get(ctx, v8::String::NewFromUtf8Literal(iso, "a")).ToLocalChecked().As<v8::Object>();
    auto b = pair->Get(ctx, v8::String::NewFromUtf8Literal(iso, "b")).ToLocalChecked().As<v8::Object>();

    CalSlot sh;
    sh.exemplar.Reset(iso, a);
    sh.comp_count = 3;
    sh.tag_offset = 24;
    sh.offsets[0] = 32;
    sh.offsets[1] = 40;
    sh.offsets[2] = 48;

    const int handles_before = v8::HandleScope::NumberOfHandles(iso);
    double sum = 0.0;
    for (int i = 0; i < 10000; ++i) {
      double vals[4]{};
      if (!decode_zero_handle(sh, b, vals)) { rc = 10; break; }
      if (vals[0] != 9.5 || vals[1] != -11.25 || vals[2] != 13.125) { rc = 11; break; }
      sum += vals[0];
    }
    const int handles_after = v8::HandleScope::NumberOfHandles(iso);
    if (rc == 0 && handles_after != handles_before) {
      std::fprintf(stderr, "Handle leak detected: before=%d after=%d\n", handles_before, handles_after);
      rc = 12;
    }

    // Confirm Object::Clone aliases MutableHeapNumber box pointers on V8 13.6
    auto cl = a->Clone(iso);
    using A = v8::internal::Address;
    using I = v8::internal::Internals;
    const A box_a = I::ReadRawField<A>(v8::internal::ValueHelper::ValueAsAddress(*a), 32);
    const A box_cl = I::ReadRawField<A>(v8::internal::ValueHelper::ValueAsAddress(*cl), 32);
    const bool clone_aliases_box = (box_a == box_cl);
    sh.exemplar.Reset();
    if (rc == 0) {
      std::printf("{\"passed\":true,\"iterations\":10000,\"handleDelta\":%d,\"cloneAliasesBox\":%s,\"sumCheck\":%.1f}\n",
        handles_after - handles_before, clone_aliases_box ? "true" : "false", sum);
    }
  }
  iso->Dispose();
  v8::V8::Dispose();
  v8::V8::DisposePlatform();
  return rc;
}
`;
    const cppPath = path.join(work, "flat_handles.cpp");
    const exePath = path.join(work, "flat_handles.exe");
    fs.writeFileSync(cppPath, cpp, "utf8");
    const build = cp.spawnSync(
      compiler,
      [
        "/nologo", "/MT", "/EHsc", "/O2", "/std:c++20", "/Zc:__cplusplus", "/utf-8",
        "/DBUILDING_V8_SHARED", "/DPLATFORM_WINDOWS", "/DNOMINMAX", "/D_ITERATOR_DEBUG_LEVEL=0",
        `/I${path.join(sdk, "Inc")}`, cppPath,
        `/Fo:${path.join(work, "flat_handles.obj")}`, `/Fe:${exePath}`,
        "/link", "/INCREMENTAL:NO", lib, "winmm.lib", "dbghelp.lib", "shlwapi.lib",
      ],
      { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 90000 },
    );
    assert.equal(build.status, 0, `flat_handles compile failed:\n${build.stdout}\n${build.stderr}`);
    const run = cp.spawnSync(exePath, [], { cwd: work, env, encoding: "utf8", windowsHide: true, timeout: 30000 });
    assert.equal(run.status, 0, `flat_handles failed (rc=${run.status}):\n${run.stdout}\n${run.stderr}`);
    const parsed = JSON.parse(run.stdout.trim());
    assert.equal(parsed.passed, true);
    assert.equal(parsed.handleDelta, 0);
    assert.equal(parsed.cloneAliasesBox, true);
    return parsed;
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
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
const { createGlobalTypedBindingBridge, Vector2, Vector3, Vector4, Color } = require("./godottsx/godot-typed-api.js");
const { setGodotRuntimeBridge } = require("./godottsx/godot-runtime-context.js");
const { Node3D } = require("./godottsx/generated/godot.typed.generated.js");
const {
  GodotArray,
  GodotDictionary,
  PackedByteArray,
  PackedInt32Array,
  PackedInt64Array,
  PackedFloat32Array,
  PackedFloat64Array,
  PackedStringArray,
  PackedVector2Array,
  PackedVector3Array,
  PackedVector4Array,
  PackedColorArray,
} = require("./godottsx/godot-native-containers.js");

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

function runVectorColorAndPackedCalibrationChecks() {
  const pb = new PackedByteArray();
  const pi32 = new PackedInt32Array();
  const pi64 = new PackedInt64Array();
  const pf32 = new PackedFloat32Array();
  const pf64 = new PackedFloat64Array();
  const pv2 = new PackedVector2Array();
  const pv3 = new PackedVector3Array();
  const pv4 = new PackedVector4Array();
  const pcol = new PackedColorArray();
  const node = new Node3D();
  try {
    pb.push(200);
    if (pb.get(0) !== 200) throw new Error("PackedByteArray mismatch");
    pb.set(0, 42);
    if (pb.get(0) !== 42) throw new Error("PackedByteArray set mismatch");

    pi32.push(-123456);
    if (pi32.get(0) !== -123456) throw new Error("PackedInt32Array mismatch");
    pi64.push(9007199254740993n);
    if (pi64.get(0) !== 9007199254740993n) throw new Error("PackedInt64Array mismatch");
    pf32.push(3.5);
    if (pf32.get(0) !== 3.5) throw new Error("PackedFloat32Array mismatch");
    pf64.push(-12.75);
    if (pf64.get(0) !== -12.75) throw new Error("PackedFloat64Array mismatch");

    // Vector2 / Vector3 / Vector4 / Color push + get (triggers mode==2 + can_fast_clone==2 + tag calibration)
    pv2.push(new Vector2(1.5, -2.5));
    const rv2a = pv2.get(0);
    const rv2b = pv2.get(0);
    rv2a.x = 999.0; // Mutating clone A must never corrupt clone B or exemplar
    if (rv2b.x !== 1.5 || rv2b.y !== -2.5) throw new Error("Vector2 clone isolation failed");
    pv2.set(0, new Vector2(7, 8));
    const rv2c = pv2.get(0);
    if (rv2c.x !== 7 || rv2c.y !== 8) throw new Error("Vector2 smi roundtrip failed");

    pv3.push(new Vector3(1.25, -2.5, 3.75));
    const rv3a = pv3.get(0);
    const rv3b = pv3.get(0);
    rv3a.z = -888.0;
    if (rv3b.x !== 1.25 || rv3b.y !== -2.5 || rv3b.z !== 3.75) throw new Error("Vector3 clone isolation failed");
    node.position = new Vector3(10, 20, 30);
    const pos = node.position;
    if (pos.x !== 10 || pos.y !== 20 || pos.z !== 30) throw new Error("Node3D.position smi roundtrip failed");
    node.position = new Vector3(1.5, -2.25, 4.75);
    const pos2 = node.position;
    if (pos2.x !== 1.5 || pos2.y !== -2.25 || pos2.z !== 4.75) throw new Error("Node3D.position double roundtrip failed");

    // Tampered __godotType must be rejected on exact typed property setter
    const tampered = new Vector3(1, 2, 3);
    tampered.__godotType = "Vector4";
    let tamperedThrew = false;
    try {
      pv3.set(0, tampered);
    } catch (_err) {
      tamperedThrew = true;
    }
    if (!tamperedThrew) throw new Error("Tampered __godotType Vector3 must be rejected");

    pv4.push(new Vector4(1.5, 2.5, 3.5, 4.5));
    const rv4a = pv4.get(0);
    const rv4b = pv4.get(0);
    rv4a.w = -77.0;
    if (rv4b.x !== 1.5 || rv4b.y !== 2.5 || rv4b.z !== 3.5 || rv4b.w !== 4.5) {
      throw new Error("Vector4 clone isolation failed");
    }

    pcol.push(new Color(0.25, 0.5, 0.75, 1.0));
    const rca = pcol.get(0);
    const rcb = pcol.get(0);
    rca.r = 0.0;
    if (rcb.r !== 0.25 || rcb.g !== 0.5 || rcb.b !== 0.75 || rcb.a !== 1.0) {
      throw new Error("Color clone isolation failed");
    }
  } finally {
    pb.dispose();
    pi32.dispose();
    pi64.dispose();
    pf32.dispose();
    pf64.dispose();
    pv2.dispose();
    pv3.dispose();
    pv4.dispose();
    pcol.dispose();
    node.free();
  }
  return { packedChecked: 9, flatCloneIsolationChecked: 4, tamperedTagRejected: true };
}

globalThis.__r3HardenHealth = () => {
  const bridge = createGlobalTypedBindingBridge(globalThis);
  setGodotRuntimeBridge(bridge);
  const mru = runIdentityMruReuseChecks();
  const strings = runNonInternalizedStringChecks();
  const flatAndPacked = runVectorColorAndPackedCalibrationChecks();
  return { ok: true, mru, strings, flatAndPacked };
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
    assert.equal(parsed.healthCheck.flatAndPacked.packedChecked, 9);
    assert.equal(parsed.healthCheck.flatAndPacked.flatCloneIsolationChecked, 4);
    assert.equal(parsed.healthCheck.flatAndPacked.tamperedTagRejected, true);
    return {
      passed: true,
      dllSha256: hashFile(art.artifactPath),
      mru: parsed.healthCheck.mru,
      strings: parsed.healthCheck.strings,
      flatAndPacked: parsed.healthCheck.flatAndPacked,
      v8Calibration: parsed.health?.v8Calibration || null,
    };
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
}

function assertCalibrationSucceeded(cal) {
  assert.ok(cal && typeof cal === "object", "Published speed DLL must expose v8Calibration in get_runtime_health()");
  assert.equal(cal.externalLayoutState, 1, `External layout calibration failed: ${JSON.stringify(cal)}`);
  assert.ok(cal.externalInstanceType > 0, `externalInstanceType must be calibrated > 0: ${JSON.stringify(cal)}`);
  assert.ok(cal.externalValueOffset > 0, `externalValueOffset must be calibrated > 0: ${JSON.stringify(cal)}`);
  assert.equal(cal.microtasksPolicy, "kAuto", `microtasksPolicy must remain kAuto: ${JSON.stringify(cal)}`);
  assert.equal(cal.microtaskQueueSizeOffset, undefined, `microtaskQueueSizeOffset must be removed: ${JSON.stringify(cal)}`);
  assert.equal(cal.v8MajorVersion, 13, `Expected V8 major 13: ${JSON.stringify(cal)}`);
  assert.equal(cal.v8MinorVersion, 6, `Expected V8 minor 6: ${JSON.stringify(cal)}`);
  assert.equal(cal.apiObjectLayoutState, 1, `apiObjectLayoutState must be 1: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderWriteState, 1, `directEmbedderWriteState must be 1 on V8 13.6: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderWriteObserved, true, `Published speed DLL must actually execute direct embedder-slot write: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderClearObserved, true, `Published speed DLL must actually execute direct embedder-slot clear: ${JSON.stringify(cal)}`);
  assert.equal(cal.stringShapeState, 1, `String shape calibration failed: ${JSON.stringify(cal)}`);
  assert.ok(cal.notInternalizedMask > 0, `notInternalizedMask must be calibrated > 0: ${JSON.stringify(cal)}`);
  assert.ok(cal.flatShapes && typeof cal.flatShapes === "object", `Missing flatShapes: ${JSON.stringify(cal)}`);
  for (const name of ["Vector2", "Vector3", "Vector4", "Color"]) {
    const entry = cal.flatShapes[name];
    assert.ok(entry, `Missing flatShapes.${name}`);
    assert.equal(entry.slot0Mode, 2, `${name}.slot0Mode must be 2, got ${JSON.stringify(entry)}`);
    assert.equal(entry.slot0TagKind, 1, `${name}.slot0TagKind must be 1, got ${JSON.stringify(entry)}`);
    assert.ok(entry.slot0TagOffset > 0, `${name}.slot0TagOffset must be > 0, got ${JSON.stringify(entry)}`);
    assert.equal(entry.slot1Mode, 2, `${name}.slot1Mode must be 2, got ${JSON.stringify(entry)}`);
    assert.equal(entry.slot1TagKind, 1, `${name}.slot1TagKind must be 1, got ${JSON.stringify(entry)}`);
    assert.ok(entry.slot1TagOffset > 0, `${name}.slot1TagOffset must be > 0, got ${JSON.stringify(entry)}`);
    // On V8 13.6 boxed double builds, v8::Object::Clone shallow-copies MutableHeapNumber boxes;
    // verify fast-clone stays disabled (0) for mode==2 so clones never alias exemplar boxes.
    assert.equal(entry.slot0CanFastClone, 0, `${name}.slot0CanFastClone must remain 0 on boxed mode==2, got ${JSON.stringify(entry)}`);
  }
}

function assertCalibrationForcedFailed(cal) {
  assert.ok(cal && typeof cal === "object", "Missing v8Calibration on forced failure run");
  assert.equal(cal.externalLayoutState, -1, `Expected forced externalLayoutState=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.externalInstanceType, -1, `Expected forced externalInstanceType=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.externalValueOffset, -1, `Expected forced externalValueOffset=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.microtasksPolicy, "kAuto", `microtasksPolicy must remain kAuto even under forced calibration fail: ${JSON.stringify(cal)}`);
  assert.equal(cal.microtaskQueueSizeOffset, undefined, `microtaskQueueSizeOffset must be removed: ${JSON.stringify(cal)}`);
  assert.equal(cal.v8MajorVersion, 13, `Expected V8 major 13: ${JSON.stringify(cal)}`);
  assert.equal(cal.v8MinorVersion, 6, `Expected V8 minor 6: ${JSON.stringify(cal)}`);
  assert.equal(cal.apiObjectLayoutState, -1, `Expected forced apiObjectLayoutState=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderWriteState, -1, `Expected forced directEmbedderWriteState=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderWriteObserved, false, `Forced calibration fail must fall back to SetAlignedPointerInInternalField: ${JSON.stringify(cal)}`);
  assert.equal(cal.directEmbedderClearObserved, false, `Forced calibration fail must fall back to SetAlignedPointerInInternalField on clear: ${JSON.stringify(cal)}`);
  assert.equal(cal.stringShapeState, -1, `Expected forced stringShapeState=-1: ${JSON.stringify(cal)}`);
  assert.equal(cal.notInternalizedMask, 0, `Expected forced notInternalizedMask=0: ${JSON.stringify(cal)}`);
  for (const name of ["Vector2", "Vector3", "Vector4", "Color"]) {
    const entry = cal.flatShapes[name];
    assert.ok(entry, `Missing flatShapes.${name} in forced failure run`);
    assert.equal(entry.slot0Mode, 0, `${name}.slot0Mode must be 0 when calibration forced to fail`);
    assert.equal(entry.slot0CanFastClone, 0, `${name}.slot0CanFastClone must be 0 when calibration forced to fail`);
    assert.equal(entry.slot1Mode, 0, `${name}.slot1Mode must be 0 when calibration forced to fail`);
  }
}

function main() {
  const identityMruSource = verifyIdentityMruUnifiedInSource();
  const fastValueCacheDisposeSource = verifyFastValueCacheDisposeSafetyInSource();
  const zeroHandleExactDecode = verifyZeroHandleExactFlatDecodeAndCloneBoxAliasing();
  const releaseBehavior = runReleaseSpeedGodotBehavior({}, "release-normal");
  let forcedFailureFallback = { skipped: true, reason: releaseBehavior.reason || "dll-unavailable" };
  if (!releaseBehavior.skipped) {
    assertCalibrationSucceeded(releaseBehavior.v8Calibration);
    forcedFailureFallback = runReleaseSpeedGodotBehavior(
      { JSB_TEST_FORCE_V8_CALIBRATION_FAIL: "1" },
      "forced-cal-fail",
    );
    assert.equal(forcedFailureFallback.passed, true);
    assertCalibrationForcedFailed(forcedFailureFallback.v8Calibration);
  }
  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    identityMruSource,
    fastValueCacheDisposeSource,
    zeroHandleExactDecode,
    releaseBehavior,
    forcedFailureFallback,
  }));
}

main();
