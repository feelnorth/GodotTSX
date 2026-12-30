#!/usr/bin/env node
"use strict";

/**
 * Section 3 & Section 1 Review Fixes end-to-end V8 speed regression test:
 *   - 3.2: Frozen builtin prototypes (Array/Promise/Map/JSON/Function.prototype.call)
 *          & locked runtime globals reject tampering with TypeError while HMR reload_bundle() still works;
 *   - 3.5: V8 13.6 Fast API method & scalar property accessor execution
 *          + hot TurboFan-compiled Node.processMode setter synchronously re-entering JS _notification;
 *   - 3.6(4): Deduplicated zero-arg scalar & direct property checks preserve exact error semantics;
 *   - 1.1 (2026-12-16): > 2^53 uint64/int64 properties (RandomNumberGenerator.state, .seed) stay on slow path
 *          preserving exact BigInt across cold & hot TurboFan tiers while enum/int32 properties (processMode,
 *          processPriority) keep Fast API CFunction execution;
 *   - 1.2 (2026-12-16): Two-tier (interpreted cold vs TurboFan hot) strict equivalence across every CFunction
 *          binding family (zero-arg scalar methods, bool-arg void methods including visibility_changed mid-call
 *          free, required-object methods, scalar property getters/setters) for wrong arg types, unsafe integer
 *          Numbers, out-of-range BigInts, disposed receivers, forged receivers, and cross-class receivers.
 */

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const {
  assertNativeRuntimeArtifactFresh,
  windowsV8RuntimeArtifactDefinition,
  windowsV8RuntimeBuildInputPaths,
} = require("../tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs");
const { inspectCurrentValidationHost } = require("./helpers/v8-validation-host.cjs");
const { prepareValidationLaunch } = require("./helpers/v8-validation-launch.cjs");
const writeCurrentV8Sdk = require("./helpers/v8-current-sdk.cjs");

const root = path.resolve(__dirname, "..");
const args = process.argv.slice(2);
assert.ok(
  args.length <= 1 && args.every((item) => /^--runtime=(?:release|test-probes)$/u.test(item)),
  "Usage: node tests/run-v8-sec3-fast-api-and-dedup-regression.cjs [--runtime=release|test-probes]",
);
const modes = args.length === 1 ? [args[0].slice("--runtime=".length)] : ["release", "test-probes"];

const sdkModules = [
  "godottsx/async-module-loader.js",
  "godottsx/behaviour-runtime.js",
  "godottsx/generated/godot.full.generated.js",
  "godottsx/generated/godot.full.ids.js",
  "godottsx/generated/godot.full.public.js",
  "godottsx/generated/godot.typed.generated.js",
  "godottsx/generated/godot.typed.ids.js",
  "godottsx/godot-native-containers.js",
  "godottsx/godot-runtime-context.js",
  "godottsx/godot-typed-api.js",
  "godottsx/godot-typed-internal.js",
  "godottsx/godot-variant-types.js",
  "godottsx/hot-update.js",
  "godottsx/asset-bundle.js",
  "godottsx/index.js",
  "godottsx/struct-view.js",
  "godottsx/worker-runtime.js",
];

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function buildBehavioursJsSource() {
  return `"use strict";
const { GodotBehaviour } = require("godottsx/godot");
const sdk = require("godottsx/generated/godot.full.generated.js");
const api = require("godottsx/godot-typed-api.js");

const shared = {
  pausedCount: 0,
  unpausedCount: 0,
  disabledCount: 0,
  enabledCount: 0,
  reentrantChildCountOk: 0,
  selfDestructTriggered: 0,
  armVisSelfDestruct: false,
  visSelfDestructTriggered: 0,
  staleWrapperFromTurn1: null,
  updaterTicks: 0,
  reentrantObjArmed: false,
  reentrantObjScenario: "",
  reentrantObjParent: null,
  reentrantObjNewParent: null,
  reentrantObjOtherNode: null,
  reentrantObjDeepRoot: null,
  reentrantObjHookFired: 0,
  reentrantObjFreeOutcome: null,
  reentrantObjParentBusyOutcome: null,
  asyncOrderArmed: false,
  asyncOrderLog: [],
  p4TamperPhase: 0,
  p4UntamperedPreTicks: 0,
  p4UntamperedPostTicks: 0,
  p4OtherProtoPostTicks: 0,
  p4DerivedProtoPostTicks: 0,
  p4InheritedDerivedPostTicks: 0,
  p4OwnMethodPostTicks: 0,
};

function coldGetChildCount(n) { return n.getChildCount(); }
function coldIsVisibleInTree(n) { return n.isVisibleInTree(); }
function coldGetProcessDeltaTime(n) { return n.getProcessDeltaTime(); }
function coldRngRandi(r) { return r.randi(); }
function coldSetVisible(n, v) { n.setVisible(v); }
function coldSetProcess(n, v) { n.setProcess(v); }
function coldAddChild(n, c) { n.addChild(c); }
function coldRemoveChild(n, c) { n.removeChild(c); }
function coldReparent(c, np) { c.reparent(np); }
function coldGetProcessMode(n) { return n.processMode; }
function coldSetProcessMode(n, mode) { n.processMode = mode; }
function coldGetProcessPriority(n) { return n.processPriority; }
function coldSetProcessPriority(n, p) { n.processPriority = p; }
function coldGetVisibleProp(n) { return n.visible; }
function coldSetVisibleProp(n, v) { n.visible = v; }
function coldGetCameraFov(c) { return c.fov; }
function coldSetCameraFov(c, v) { c.fov = v; }
function coldGetNode2dRot(n) { return n.rotation; }
function coldSetNode2dRot(n, v) { n.rotation = v; }
function coldGetRngState(r) { return r.state; }
function coldSetRngState(r, s) { r.state = s; }
function coldGetRngSeed(r) { return r.seed; }
function coldSetRngSeed(r, s) { r.seed = s; }
// P2-4 audited read-only getter categories (Object, RefCounted, Node, CanvasItem, Node2D, Node3D)
function coldObjIsBlockingSignals(o) { return o.isBlockingSignals(); }
function coldObjIsQueuedForDeletion(o) { return o.isQueuedForDeletion(); }
function coldRefGetReferenceCount(r) { return r.getReferenceCount(); }
function coldNodeIsInsideTree(n) { return n.isInsideTree(); }
function coldNodeIsNodeReady(n) { return n.isNodeReady(); }
function coldNodeGetIndex(n) { return n.getIndex(); }
function coldCanvasIsVisible(c) { return c.isVisible(); }
function coldCanvasGetZIndex2(c) { return c.getZIndex2(); }
function coldNode2dGetRotation2(n) { return n.getRotation2(); }
function coldNode2dGetSkew2(n) { return n.getSkew2(); }
function coldNode3dIsVisible(n) { return n.isVisible(); }

function warmedGetChildCount(n) { return n.getChildCount(); }
function warmedIsVisibleInTree(n) { return n.isVisibleInTree(); }
function warmedGetProcessDeltaTime(n) { return n.getProcessDeltaTime(); }
function warmedRngRandi(r) { return r.randi(); }
function warmedSetVisible(n, v) { n.setVisible(v); }
function warmedSetProcess(n, v) { n.setProcess(v); }
function warmedAddChild(n, c) { n.addChild(c); }
function warmedRemoveChild(n, c) { n.removeChild(c); }
function warmedReparent(c, np) { c.reparent(np); }
function warmedGetProcessMode(n) { return n.processMode; }
function warmedSetProcessMode(n, mode) { n.processMode = mode; }
function warmedGetProcessPriority(n) { return n.processPriority; }
function warmedSetProcessPriority(n, p) { n.processPriority = p; }
function warmedGetVisibleProp(n) { return n.visible; }
function warmedSetVisibleProp(n, v) { n.visible = v; }
function warmedGetCameraFov(c) { return c.fov; }
function warmedSetCameraFov(c, v) { c.fov = v; }
function warmedGetNode2dRot(n) { return n.rotation; }
function warmedSetNode2dRot(n, v) { n.rotation = v; }
function warmedGetRngState(r) { return r.state; }
function warmedSetRngState(r, s) { r.state = s; }
function warmedGetRngSeed(r) { return r.seed; }
function warmedSetRngSeed(r, s) { r.seed = s; }
// P2-4 audited read-only getter categories (Object, RefCounted, Node, CanvasItem, Node2D, Node3D)
function warmedObjIsBlockingSignals(o) { return o.isBlockingSignals(); }
function warmedObjIsQueuedForDeletion(o) { return o.isQueuedForDeletion(); }
function warmedRefGetReferenceCount(r) { return r.getReferenceCount(); }
function warmedNodeIsInsideTree(n) { return n.isInsideTree(); }
function warmedNodeIsNodeReady(n) { return n.isNodeReady(); }
function warmedNodeGetIndex(n) { return n.getIndex(); }
function warmedCanvasIsVisible(c) { return c.isVisible(); }
function warmedCanvasGetZIndex2(c) { return c.getZIndex2(); }
function warmedNode2dGetRotation2(n) { return n.getRotation2(); }
function warmedNode2dGetSkew2(n) { return n.getSkew2(); }
function warmedNode3dIsVisible(n) { return n.isVisible(); }

class ReentrantTarget extends GodotBehaviour {
  _process(_delta) {
    shared.updaterTicks += 1;
  }
  _notification(what) {
    if (what === 14) shared.pausedCount += 1;
    else if (what === 15) shared.unpausedCount += 1;
    else if (what === 28) shared.disabledCount += 1;
    else if (what === 29) shared.enabledCount += 1;
    if (what === 14 || what === 15 || what === 28 || what === 29) {
      const transient = { what, tag: "reentrant_alloc" };
      const nativeNode = this.getNativeNode();
      if (transient.what === what && nativeNode && Number(nativeNode.getChildCount()) === 0) {
        shared.reentrantChildCountOk += 1;
      }
    }
  }
}

class SelfDestructOnPause extends GodotBehaviour {
  _notification(what) {
    if (what === 14 && shared.selfDestructTriggered === 0) {
      shared.selfDestructTriggered += 1;
      const nativeNode = this.getNativeNode();
      if (nativeNode) {
        nativeNode.free();
      }
    } else if (what === 43 && shared.armVisSelfDestruct && shared.visSelfDestructTriggered === 0) {
      shared.visSelfDestructTriggered += 1;
      const nativeNode = this.getNativeNode();
      if (nativeNode) {
        nativeNode.free();
      }
    }
  }
}

class ReentrantChild extends GodotBehaviour {
  _ready() {
    if (!shared.reentrantObjArmed) return;
    if (shared.reentrantObjScenario === "ready_free_parent") {
      shared.reentrantObjHookFired += 1;
      shared.reentrantObjFreeOutcome = captureOutcome(() => shared.reentrantObjParent.free());
    } else if (shared.reentrantObjScenario === "ready_free_self") {
      shared.reentrantObjHookFired += 1;
      const selfNode = this.getNativeNode();
      shared.reentrantObjFreeOutcome = captureOutcome(() => selfNode.free());
    } else if (shared.reentrantObjScenario === "deep_chain_gt_256_busy") {
      shared.reentrantObjHookFired += 1;
      shared.reentrantObjFreeOutcome = captureOutcome(() => shared.reentrantObjDeepRoot.free());
    }
  }
  _notification(what) {
    if (!shared.reentrantObjArmed) return;
    if (what === 44 && shared.reentrantObjScenario === "gdscript_frees_participant_mid_call_free_other") {
      shared.reentrantObjHookFired += 1;
      // Participant 'child' was just freed by GDScript mid-call (native_destroyed = true).
      // Freeing an unrelated node must skip the destroyed participant without UAF and succeed.
      shared.reentrantObjFreeOutcome = captureOutcome(() => shared.reentrantObjOtherNode.free());
      // Meanwhile, 'parent' is still live & pinned in the same call, so freeing 'parent' must still fail.
      shared.reentrantObjParentBusyOutcome = captureOutcome(() => shared.reentrantObjParent.free());
    }
  }
  _exit_tree() {
    if (!shared.reentrantObjArmed) return;
    if (shared.reentrantObjScenario === "exit_tree_free_parent" ||
        shared.reentrantObjScenario === "reparent_free_old_parent") {
      shared.reentrantObjHookFired += 1;
      shared.reentrantObjFreeOutcome = captureOutcome(() => shared.reentrantObjParent.free());
    } else if (shared.reentrantObjScenario === "reparent_free_new_parent") {
      shared.reentrantObjHookFired += 1;
      shared.reentrantObjFreeOutcome = captureOutcome(() => shared.reentrantObjNewParent.free());
    }
  }
}

class AsyncOrderProbe extends GodotBehaviour {
  _ready() {
    const n = this.getNativeNode();
    this.slotId = n && n.hasMeta("slot_id") ? Number(n.getMeta("slot_id")) : -1;
    this.ranOnce = false;
  }
  async _process(_delta) {
    if (!shared.asyncOrderArmed || this.ranOnce) return;
    this.ranOnce = true;
    shared.asyncOrderLog.push("enter:" + this.slotId);
    const v = await Promise.resolve(this.slotId * 10);
    shared.asyncOrderLog.push("resume1:" + this.slotId + ":" + v);
    await Promise.resolve();
    shared.asyncOrderLog.push("resume2:" + this.slotId);
  }
}

class HotUpdTamperProbe extends GodotBehaviour {
  _ready() {
    const n = this.getNativeNode();
    this.role = n && n.hasMeta("tamper_role") ? String(n.getMeta("tamper_role")) : "untampered";
    this.localFrame = 0;
  }
  _process(_delta) {
    this.localFrame += 1;
    if (this.localFrame <= 2) {
      shared.p4UntamperedPreTicks += 1;
      if (this.localFrame === 2) {
        if (this.role === "other_proto") {
          Object.setPrototypeOf(this, {
            _process() {
              shared.p4OtherProtoPostTicks += 1;
            },
          });
        } else if (this.role === "derived_proto") {
          const derived = Object.create(HotUpdTamperProbe.prototype);
          derived._process = function () {
            shared.p4DerivedProtoPostTicks += 1;
          };
          Object.setPrototypeOf(this, derived);
        } else if (this.role === "inherited_derived_proto") {
          const derivedInherit = Object.create(HotUpdTamperProbe.prototype);
          derivedInherit._isInheritedDerived = true;
          Object.setPrototypeOf(this, derivedInherit);
        } else if (this.role === "own_method") {
          this._process = function () {
            shared.p4OwnMethodPostTicks += 1;
          };
        }
      }
      return;
    }
    if (this._isInheritedDerived === true && Object.getPrototypeOf(this) !== HotUpdTamperProbe.prototype) {
      shared.p4InheritedDerivedPostTicks += 1;
    } else if (this.role === "untampered") {
      shared.p4UntamperedPostTicks += 1;
    }
  }
}

class ProbeRunner extends GodotBehaviour {
  _ready() {
    let mode = "turn1";
    try {
      const nativeNode = this.getNativeNode();
      mode = String(nativeNode.getMeta("probe_phase") || "turn1");
      if (mode === "warm_fast_api") {
        const iterations = Number(nativeNode.getMeta("warm_iterations") || 2000);
        const result = runWarmFastApiChunk(nativeNode.getParent(), iterations);
        console.log("sec3_probe_warm:" + JSON.stringify(result));
      } else if (mode === "turn1") {
        const childScene = nativeNode.hasMeta("reentrant_child_scene")
          ? nativeNode.getMeta("reentrant_child_scene")
          : null;
        const gdFreeHelper = nativeNode.hasMeta("gd_free_helper")
          ? nativeNode.getMeta("gd_free_helper")
          : null;
        const result = runTurn1Checks(nativeNode.getParent(), childScene, gdFreeHelper);
        console.log("sec3_probe_turn1:" + JSON.stringify(result));
      } else if (mode === "turn2") {
        const result = runTurn2RecycleChecks();
        console.log("sec3_probe_turn2:" + JSON.stringify(result));
      } else if (mode === "turn3") {
        const result = runTurn3P4Checks();
        console.log("sec3_probe_turn3:" + JSON.stringify(result));
      }
    } catch (err) {
      const tag = mode === "turn3" ? "sec3_probe_turn3:" : (mode === "turn2" ? "sec3_probe_turn2:" : "sec3_probe_turn1:");
      console.log(tag + JSON.stringify({ ok: false, error: String(err && (err.stack || err.message) ? (err.stack || err.message) : err) }));
    }
  }
}

function extractErrorCode(msg) {
  const matches = String(msg).match(/JSB_[A-Z0-9_]+/g);
  return matches && matches.length > 0 ? matches[matches.length - 1] : String(msg);
}

function captureOutcome(fn) {
  try {
    const val = fn();
    return {
      threw: false,
      type: typeof val,
      value: typeof val === "bigint" ? val.toString() + "n" : val,
    };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    return {
      threw: true,
      code: extractErrorCode(msg),
      msg,
    };
  }
}

function expectThrowsCode(fn, substr) {
  try {
    fn();
    return { ok: false, reason: "did_not_throw" };
  } catch (err) {
    const msg = String(err && err.message ? err.message : err);
    return { ok: msg.includes(substr), msg };
  }
}

function expectTypeError(fn) {
  try {
    fn();
    return false;
  } catch (err) {
    return err instanceof TypeError;
  }
}

function outcomesEqual(a, b) {
  if (a.threw !== b.threw) return false;
  if (a.threw) return a.code === b.code;
  return a.type === b.type && a.value === b.value;
}

function runSingleReentrantObjectScenario(mainNode, childScene, gdFreeHelper, scenario, tier) {
  if (scenario === "gdscript_frees_participant_mid_call_free_other") {
    const parent = new sdk.Node3D();
    const child = new sdk.Node3D();
    const otherNode = new sdk.Node3D();
    const cbNode = childScene.instantiate();
    mainNode.addChild(parent);
    mainNode.addChild(cbNode);

    shared.reentrantObjArmed = false;
    shared.reentrantObjScenario = scenario;
    shared.reentrantObjParent = parent;
    shared.reentrantObjNewParent = null;
    shared.reentrantObjOtherNode = otherNode;
    shared.reentrantObjDeepRoot = null;
    shared.reentrantObjHookFired = 0;
    shared.reentrantObjFreeOutcome = null;
    shared.reentrantObjParentBusyOutcome = null;

    const beforeGdFreed = Number(gdFreeHelper.get("freed_by_gdscript"));
    gdFreeHelper.call("arm_on_parent", parent, child, cbNode);
    shared.reentrantObjArmed = true;
    const outerOutcome = captureOutcome(() =>
      tier === "hot" ? warmedAddChild(parent, child) : coldAddChild(parent, child)
    );
    shared.reentrantObjArmed = false;

    const afterGdFreed = Number(gdFreeHelper.get("freed_by_gdscript"));
    const hookFired = shared.reentrantObjHookFired;
    const hookFreeOutcome = shared.reentrantObjFreeOutcome;
    const parentBusyOutcome = shared.reentrantObjParentBusyOutcome;
    const parentChildrenAfter = Number(parent.getChildCount());
    const childDisposedAfter = expectThrowsCode(() => child.getChildCount(), "JSB_OBJECT_DISPOSED").ok;
    const otherDisposedAfter = expectThrowsCode(() => otherNode.getChildCount(), "JSB_OBJECT_DISPOSED").ok;

    shared.reentrantObjParent = null;
    shared.reentrantObjOtherNode = null;
    shared.reentrantObjScenario = "";

    cbNode.free();
    parent.free();
    const postFreeParentCheck = expectThrowsCode(() => parent.getChildCount(), "JSB_OBJECT_DISPOSED");
    const postFreeCbCheck = expectThrowsCode(() => cbNode.getChildCount(), "JSB_OBJECT_DISPOSED");

    return {
      hookFired,
      gdFreedDelta: afterGdFreed - beforeGdFreed,
      hookFreeOutcome,
      parentBusyOutcome,
      outerOutcome,
      parentChildrenAfter,
      newParentChildrenAfter: 0,
      childInsideTreeAfter: false,
      childDisposedAfter,
      otherDisposedAfter,
      postFreeDisposedOk: postFreeParentCheck.ok && postFreeCbCheck.ok && childDisposedAfter && otherDisposedAfter,
    };
  }

  if (scenario === "deep_chain_gt_256_busy") {
    const chain = [];
    for (let i = 0; i < 260; i += 1) {
      const node = new sdk.Node3D();
      if (i === 0) {
        mainNode.addChild(node);
      } else {
        chain[i - 1].addChild(node);
      }
      chain.push(node);
    }
    const deepRoot = chain[0];
    const deepLeaf = chain[chain.length - 1];
    const child = childScene.instantiate();

    shared.reentrantObjArmed = false;
    shared.reentrantObjScenario = scenario;
    shared.reentrantObjParent = deepLeaf;
    shared.reentrantObjNewParent = null;
    shared.reentrantObjOtherNode = null;
    shared.reentrantObjDeepRoot = deepRoot;
    shared.reentrantObjHookFired = 0;
    shared.reentrantObjFreeOutcome = null;
    shared.reentrantObjParentBusyOutcome = null;

    shared.reentrantObjArmed = true;
    const outerOutcome = captureOutcome(() =>
      tier === "hot" ? warmedAddChild(deepLeaf, child) : coldAddChild(deepLeaf, child)
    );
    shared.reentrantObjArmed = false;

    const hookFired = shared.reentrantObjHookFired;
    const hookFreeOutcome = shared.reentrantObjFreeOutcome;
    const parentChildrenAfter = Number(deepLeaf.getChildCount());
    const childInsideTreeAfter = Boolean(child.isInsideTree());

    shared.reentrantObjParent = null;
    shared.reentrantObjDeepRoot = null;
    shared.reentrantObjScenario = "";

    deepRoot.free();
    const postFreeRootCheck = expectThrowsCode(() => deepRoot.getChildCount(), "JSB_OBJECT_DISPOSED");
    const postFreeLeafCheck = expectThrowsCode(() => deepLeaf.getChildCount(), "JSB_OBJECT_DISPOSED");
    const postFreeChildCheck = expectThrowsCode(() => child.getChildCount(), "JSB_OBJECT_DISPOSED");

    return {
      hookFired,
      hookFreeOutcome,
      outerOutcome,
      parentChildrenAfter,
      newParentChildrenAfter: 0,
      childInsideTreeAfter,
      postFreeDisposedOk: postFreeRootCheck.ok && postFreeLeafCheck.ok && postFreeChildCheck.ok,
    };
  }

  const child = childScene.instantiate();
  const parent = new sdk.Node3D();
  const newParent = new sdk.Node3D();
  mainNode.addChild(parent);
  mainNode.addChild(newParent);

  shared.reentrantObjArmed = false;
  shared.reentrantObjScenario = scenario;
  shared.reentrantObjParent = parent;
  shared.reentrantObjNewParent = newParent;
  shared.reentrantObjOtherNode = null;
  shared.reentrantObjDeepRoot = null;
  shared.reentrantObjHookFired = 0;
  shared.reentrantObjFreeOutcome = null;
  shared.reentrantObjParentBusyOutcome = null;

  let outerOutcome = null;
  if (scenario === "ready_free_parent" || scenario === "ready_free_self") {
    shared.reentrantObjArmed = true;
    outerOutcome = captureOutcome(() =>
      tier === "hot" ? warmedAddChild(parent, child) : coldAddChild(parent, child)
    );
    shared.reentrantObjArmed = false;
  } else if (scenario === "exit_tree_free_parent") {
    parent.addChild(child);
    shared.reentrantObjArmed = true;
    outerOutcome = captureOutcome(() =>
      tier === "hot" ? warmedRemoveChild(parent, child) : coldRemoveChild(parent, child)
    );
    shared.reentrantObjArmed = false;
  } else if (scenario === "reparent_free_new_parent" || scenario === "reparent_free_old_parent") {
    parent.addChild(child);
    shared.reentrantObjArmed = true;
    outerOutcome = captureOutcome(() =>
      tier === "hot" ? warmedReparent(child, newParent) : coldReparent(child, newParent)
    );
    shared.reentrantObjArmed = false;
  }

  const hookFired = shared.reentrantObjHookFired;
  const hookFreeOutcome = shared.reentrantObjFreeOutcome;
  const parentChildrenAfter = Number(parent.getChildCount());
  const newParentChildrenAfter = Number(newParent.getChildCount());
  const childInsideTreeAfter = Boolean(child.isInsideTree());

  shared.reentrantObjParent = null;
  shared.reentrantObjNewParent = null;
  shared.reentrantObjScenario = "";

  // Post-call cleanup must now succeed cleanly since the active Object call has returned
  if (!childInsideTreeAfter) {
    child.free();
  }
  parent.free();
  newParent.free();

  const postFreeParentCheck = expectThrowsCode(() => parent.getChildCount(), "JSB_OBJECT_DISPOSED");
  const postFreeNewParentCheck = expectThrowsCode(() => newParent.getChildCount(), "JSB_OBJECT_DISPOSED");
  const postFreeChildCheck = expectThrowsCode(() => child.getChildCount(), "JSB_OBJECT_DISPOSED");

  return {
    hookFired,
    hookFreeOutcome,
    outerOutcome,
    parentChildrenAfter,
    newParentChildrenAfter,
    childInsideTreeAfter,
    postFreeDisposedOk:
      postFreeParentCheck.ok && postFreeNewParentCheck.ok && postFreeChildCheck.ok,
  };
}

function runTwoTierChecks(mainNode, childScene, gdFreeHelper) {
  const mismatches = [];
  function checkEq(label, coldOutcome, hotOutcome) {
    if (!outcomesEqual(coldOutcome, hotOutcome)) {
      mismatches.push({ label, cold: coldOutcome, hot: hotOutcome });
    }
  }

  // Prepare receivers BEFORE warming up hot functions so we can capture genuine cold interpreted outcomes first!
  const n3d = new sdk.Node3D();
  const n2d = new sdk.Node2D();
  const plainNode = new sdk.Node();
  const cam = new sdk.Camera3D();
  const rng = new sdk.RandomNumberGenerator();
  const resObj = new sdk.Resource();
  const childNode = new sdk.Node3D();
  const disposedN3d = new sdk.Node3D();
  disposedN3d.free();
  const disposedChild = new sdk.Node3D();
  disposedChild.free();
  const disposedN2d = new sdk.Node2D();
  disposedN2d.free();
  const forgedN3d = Object.create(n3d);
  const forgedCam = Object.create(cam);
  n2d.zIndex = 11;
  n2d.rotation = 0.25;
  n2d.skew = 0.125;

  const bigState = 9007199254740993n; // 2^53 + 1 (not exactly representable as IEEE-754 double!)
  const bigSeed = 9007199254740995n;  // 2^53 + 3

  // --- A. Capture COLD (interpreted, pre-TurboFan) outcomes using dedicated cold* helpers ---
  // Note: setSeed mutates state in Godot's RandomNumberGenerator, so setSeed first, then setState!
  coldSetRngSeed(rng, bigSeed);
  coldSetRngState(rng, bigState);
  const coldRngState = captureOutcome(() => coldGetRngState(rng));
  const coldRngSeed = captureOutcome(() => coldGetRngSeed(rng));
  const coldRngRoundtrip = captureOutcome(() => {
    const s = coldGetRngState(rng);
    coldSetRngState(rng, s);
    return coldGetRngState(rng);
  });

  const coldCases = {
    // 1. Bool-arg void method (setVisible / setProcess)
    boolArgValidTrue: captureOutcome(() => { coldSetVisible(n3d, true); return n3d.visible; }),
    boolArgValidFalse: captureOutcome(() => { coldSetVisible(n3d, false); return n3d.visible; }),
    boolArgWrongString: captureOutcome(() => coldSetVisible(n3d, "x")),
    boolArgWrongNumber: captureOutcome(() => coldSetVisible(n3d, 1)),
    boolArgWrongNull: captureOutcome(() => coldSetVisible(n3d, null)),
    boolArgWrongDisposedObj: captureOutcome(() => coldSetVisible(n3d, disposedChild)),
    boolArgDisposed: captureOutcome(() => coldSetVisible(disposedN3d, true)),
    boolArgDisposedWrongStr: captureOutcome(() => coldSetVisible(disposedN3d, "x")),
    setProcessWrongString: captureOutcome(() => coldSetProcess(plainNode, "x")),
    setProcessWrongNumber: captureOutcome(() => coldSetProcess(plainNode, 1)),
    setProcessWrongDisposedObj: captureOutcome(() => coldSetProcess(plainNode, disposedChild)),
    setProcessDisposed: captureOutcome(() => coldSetProcess(disposedN3d, true)),
    setProcessForged: captureOutcome(() => coldSetProcess(forgedN3d, true)),
    setProcessPlainObj: captureOutcome(() => coldSetProcess({}, true)),
    setProcessCrossClass: captureOutcome(() => coldSetProcess(resObj, true)),
    boolArgForged: captureOutcome(() => coldSetVisible(forgedN3d, true)),
    boolArgPlainObj: captureOutcome(() => coldSetVisible({}, true)),
    boolArgCrossClass: captureOutcome(() => coldSetVisible(plainNode, true)),

    // 2. Zero-arg scalar methods (bool / int32 / uint32 / float)
    zeroBoolDisposed: captureOutcome(() => coldIsVisibleInTree(disposedN3d)),
    zeroIntValid: captureOutcome(() => coldGetChildCount(n3d)),
    zeroIntDisposed: captureOutcome(() => coldGetChildCount(disposedN3d)),
    zeroFloatValid: captureOutcome(() => coldGetProcessDeltaTime(n3d)),
    zeroFloatDisposed: captureOutcome(() => coldGetProcessDeltaTime(disposedN3d)),
    zeroUintDisposed: captureOutcome(() => coldRngRandi(disposedN3d)),
    zeroBoolForged: captureOutcome(() => coldIsVisibleInTree(forgedN3d)),
    zeroBoolPlainObj: captureOutcome(() => coldIsVisibleInTree({})),
    zeroBoolCrossClass: captureOutcome(() => coldIsVisibleInTree(plainNode)),
    zeroIntForged: captureOutcome(() => coldGetChildCount(forgedN3d)),
    zeroIntCrossClass: captureOutcome(() => coldGetChildCount(resObj)),
    zeroFloatCrossClass: captureOutcome(() => coldGetProcessDeltaTime(resObj)),

    // 3. Required-object method (addChild)
    reqObjWrongString: captureOutcome(() => coldAddChild(n3d, "bad")),
    reqObjWrongClass: captureOutcome(() => coldAddChild(n3d, resObj)),
    reqObjDisposedArg: captureOutcome(() => coldAddChild(n3d, disposedChild)),
    reqObjDisposedRecv: captureOutcome(() => coldAddChild(disposedN3d, childNode)),
    reqObjCrossClassRecv: captureOutcome(() => coldAddChild(resObj, childNode)),

    // 4. Scalar property getters & setters (bool / enum / int32 / float / uint64)
    propBoolGetValid: captureOutcome(() => coldGetVisibleProp(n3d)),
    propBoolSetWrongString: captureOutcome(() => coldSetVisibleProp(n3d, "x")),
    propBoolGetDisposed: captureOutcome(() => coldGetVisibleProp(disposedN3d)),
    propBoolSetDisposed: captureOutcome(() => coldSetVisibleProp(disposedN3d, true)),
    propEnumGetValid: captureOutcome(() => coldGetProcessMode(n3d)),
    propEnumSetWrongString: captureOutcome(() => coldSetProcessMode(n3d, "x")),
    propEnumSetUnsafeNumber: captureOutcome(() => coldSetProcessMode(n3d, 9007199254740992)),
    propEnumSetHugeBigInt: captureOutcome(() => coldSetProcessMode(n3d, 1n << 70n)),
    propEnumSetNaN: captureOutcome(() => coldSetProcessMode(n3d, NaN)),
    propEnumGetDisposed: captureOutcome(() => coldGetProcessMode(disposedN3d)),
    propEnumSetDisposed: captureOutcome(() => coldSetProcessMode(disposedN3d, 1)),
    propInt32SetValid: captureOutcome(() => { coldSetProcessPriority(n3d, -7); return coldGetProcessPriority(n3d); }),
    propInt32SetNegZero: captureOutcome(() => { coldSetProcessPriority(n3d, -0); return coldGetProcessPriority(n3d); }),
    propInt32SetBigIntValid: captureOutcome(() => { coldSetProcessPriority(n3d, 19n); return coldGetProcessPriority(n3d); }),
    propInt32SetWrongString: captureOutcome(() => coldSetProcessPriority(n3d, "12")),
    propInt32SetWrongObject: captureOutcome(() => coldSetProcessPriority(n3d, { valueOf() { return 5; } })),
    propInt32SetFloat: captureOutcome(() => coldSetProcessPriority(n3d, 1.5)),
    propInt32SetNaN: captureOutcome(() => coldSetProcessPriority(n3d, NaN)),
    propInt32SetAboveInt32Safe: captureOutcome(() => { coldSetRngSeed(rng, 4294967311); return coldGetRngSeed(rng); }),
    propInt32SetUnsafeNum: captureOutcome(() => coldSetProcessPriority(n3d, 9007199254740992)),
    propInt32SetHugeBigInt: captureOutcome(() => coldSetProcessPriority(n3d, 1n << 70n)),
    propInt32GetDisposed: captureOutcome(() => coldGetProcessPriority(disposedN3d)),
    propFloatSetValid: captureOutcome(() => { coldSetCameraFov(cam, 75.5); return coldGetCameraFov(cam); }),
    propFloatSetNegZero: captureOutcome(() => { coldSetNode2dRot(n2d, -0); return coldGetNode2dRot(n2d); }),
    propFloatSetBigIntValid: captureOutcome(() => { coldSetCameraFov(cam, 60n); return coldGetCameraFov(cam); }),
    propFloatSetWrongString: captureOutcome(() => coldSetCameraFov(cam, "bad")),
    propFloatSetWrongNumericString: captureOutcome(() => coldSetCameraFov(cam, "75.5")),
    propFloatSetWrongObject: captureOutcome(() => coldSetCameraFov(cam, { valueOf() { return 75.5; } })),
    propFloatSetNaN: captureOutcome(() => coldSetCameraFov(cam, NaN)),
    propFloatSetHugeBigInt: captureOutcome(() => coldSetCameraFov(cam, 1n << 70n)),
    propFloatGetDisposed: captureOutcome(() => coldGetCameraFov(disposedN3d)),
    propUint64SetUnsafeNum: captureOutcome(() => coldSetRngState(rng, 9007199254740992)),
    propUint64SetHugeBigInt: captureOutcome(() => coldSetRngState(rng, 1n << 70n)),
    propBoolGetForged: captureOutcome(() => coldGetVisibleProp(forgedN3d)),
    propBoolSetForged: captureOutcome(() => coldSetVisibleProp(forgedN3d, true)),
    propBoolGetCrossClass: captureOutcome(() => Reflect.get(Object.getPrototypeOf(n3d), "visible", plainNode)),
    propBoolSetCrossClass: captureOutcome(() => Reflect.set(Object.getPrototypeOf(n3d), "visible", true, plainNode)),
    propEnumGetCrossClass: captureOutcome(() => Reflect.get(Object.getPrototypeOf(n3d), "processMode", resObj)),
    propFloatGetForged: captureOutcome(() => coldGetCameraFov(forgedCam)),

    // 5. P2-4 audited read-only getter whitelist (all 6 categories: Object, RefCounted, Node, CanvasItem, Node2D, Node3D)
    p2ObjBlockingValid: captureOutcome(() => coldObjIsBlockingSignals(n3d)),
    p2ObjBlockingDisposed: captureOutcome(() => coldObjIsBlockingSignals(disposedN3d)),
    p2ObjQueuedValid: captureOutcome(() => coldObjIsQueuedForDeletion(n3d)),
    p2ObjQueuedDisposed: captureOutcome(() => coldObjIsQueuedForDeletion(disposedN3d)),
    p2RefCountValid: captureOutcome(() => coldRefGetReferenceCount(resObj)),
    p2RefCountCrossClass: captureOutcome(() => coldRefGetReferenceCount(n3d)),
    p2NodeInsideTreeValid: captureOutcome(() => coldNodeIsInsideTree(n3d)),
    p2NodeInsideTreeDisposed: captureOutcome(() => coldNodeIsInsideTree(disposedN3d)),
    p2NodeReadyValid: captureOutcome(() => coldNodeIsNodeReady(n3d)),
    p2NodeReadyDisposed: captureOutcome(() => coldNodeIsNodeReady(disposedN3d)),
    p2NodeIndexValid: captureOutcome(() => coldNodeGetIndex(n3d)),
    p2NodeIndexCrossClass: captureOutcome(() => coldNodeGetIndex(resObj)),
    p2CanvasVisibleValid: captureOutcome(() => coldCanvasIsVisible(n2d)),
    p2CanvasVisibleDisposed: captureOutcome(() => coldCanvasIsVisible(disposedN2d)),
    p2CanvasVisibleCrossClass: captureOutcome(() => coldCanvasIsVisible(plainNode)),
    p2CanvasZIndexValid: captureOutcome(() => coldCanvasGetZIndex2(n2d)),
    p2CanvasZIndexDisposed: captureOutcome(() => coldCanvasGetZIndex2(disposedN2d)),
    p2CanvasZIndexCrossClass: captureOutcome(() => coldCanvasGetZIndex2(plainNode)),
    p2Node2dRotValid: captureOutcome(() => coldNode2dGetRotation2(n2d)),
    p2Node2dRotDisposed: captureOutcome(() => coldNode2dGetRotation2(disposedN2d)),
    p2Node2dRotCrossClass: captureOutcome(() => Reflect.apply(Object.getPrototypeOf(n2d).getRotation2, n3d, [])),
    p2Node2dSkewValid: captureOutcome(() => coldNode2dGetSkew2(n2d)),
    p2Node2dSkewDisposed: captureOutcome(() => coldNode2dGetSkew2(disposedN2d)),
    p2Node3dVisibleValid: captureOutcome(() => coldNode3dIsVisible(n3d)),
    p2Node3dVisibleDisposed: captureOutcome(() => coldNode3dIsVisible(disposedN3d)),
    p2Node3dVisibleCrossClass: captureOutcome(() => coldNode3dIsVisible(plainNode)),
  };

  // --- A2. Capture COLD required-Object re-entrancy outcomes BEFORE warming up hot Fast API wrappers ---
  const reentrantScenarios = [
    "ready_free_parent",
    "ready_free_self",
    "exit_tree_free_parent",
    "reparent_free_new_parent",
    "reparent_free_old_parent",
    "deep_chain_gt_256_busy",
    "gdscript_frees_participant_mid_call_free_other",
  ];
  const coldReentrantObjectCases = {};
  if (childScene) {
    for (const sc of reentrantScenarios) {
      coldReentrantObjectCases[sc] = runSingleReentrantObjectScenario(mainNode, childScene, gdFreeHelper, sc, "cold");
    }
  }

  // --- B. Drive ALL warmed* functions past TurboFan Fast API tier-up threshold with 100% monomorphic maps ---
  const reparentTargetA = new sdk.Node3D();
  const reparentTargetB = new sdk.Node3D();
  const reparentChild = new sdk.Node3D();
  mainNode.addChild(reparentTargetA);
  mainNode.addChild(reparentTargetB);
  reparentTargetA.addChild(reparentChild);
  let hotSink = 0;
  for (let i = 0; i < 15000; i += 1) {
    hotSink += Number(warmedGetChildCount(n3d));
    hotSink += warmedIsVisibleInTree(n3d) ? 1 : 0;
    hotSink += Number(warmedGetProcessDeltaTime(n3d));
    hotSink += Number(warmedRngRandi(rng)) & 1;
    warmedSetVisible(n3d, (i & 1) === 0);
    warmedSetProcess(plainNode, (i & 1) === 0);
    warmedAddChild(n3d, childNode);
    warmedRemoveChild(n3d, childNode);
    warmedReparent(reparentChild, (i & 1) === 0 ? reparentTargetB : reparentTargetA);
    warmedSetProcessMode(n3d, (i & 1) === 0 ? 1 : 0);
    hotSink += Number(warmedGetProcessMode(n3d));
    warmedSetProcessPriority(n3d, i & 3);
    hotSink += Number(warmedGetProcessPriority(n3d));
    warmedSetVisibleProp(n3d, (i & 1) === 1);
    hotSink += warmedGetVisibleProp(n3d) ? 1 : 0;
    warmedSetCameraFov(cam, 70.0 + (i & 3));
    hotSink += Number(warmedGetCameraFov(cam));
    warmedSetNode2dRot(n2d, (i & 1) === 0 ? 0.5 : -0.5);
    hotSink += Number(warmedGetNode2dRot(n2d));
    warmedSetRngSeed(rng, bigSeed);
    warmedSetRngState(rng, bigState);
    const st = warmedGetRngState(rng);
    const sd = warmedGetRngSeed(rng);
    if (st === bigState) hotSink += 1;
    if (sd === bigSeed) hotSink += 1;
    hotSink += warmedObjIsBlockingSignals(n3d) ? 1 : 0;
    hotSink += warmedObjIsQueuedForDeletion(n3d) ? 1 : 0;
    hotSink += Number(warmedRefGetReferenceCount(resObj));
    hotSink += warmedNodeIsInsideTree(n3d) ? 1 : 0;
    hotSink += warmedNodeIsNodeReady(n3d) ? 1 : 0;
    hotSink += Number(warmedNodeGetIndex(n3d));
    hotSink += warmedCanvasIsVisible(n2d) ? 1 : 0;
    hotSink += Number(warmedCanvasGetZIndex2(n2d));
    hotSink += Number(warmedNode2dGetRotation2(n2d));
    hotSink += Number(warmedNode2dGetSkew2(n2d));
    hotSink += warmedNode3dIsVisible(n3d) ? 1 : 0;
  }
  reparentTargetA.free();
  reparentTargetB.free();

  // --- B2. Capture HOT TurboFan Fast API required-Object re-entrancy outcomes BEFORE any polymorphic deopt ---
  const hotReentrantObjectCases = {};
  if (childScene) {
    for (const sc of reentrantScenarios) {
      hotReentrantObjectCases[sc] = runSingleReentrantObjectScenario(mainNode, childScene, gdFreeHelper, sc, "hot");
      const coldRes = coldReentrantObjectCases[sc];
      const hotRes = hotReentrantObjectCases[sc];
      checkEq("reentrant_outer:" + sc, coldRes.outerOutcome, hotRes.outerOutcome);
      checkEq("reentrant_hook_free:" + sc, coldRes.hookFreeOutcome, hotRes.hookFreeOutcome);
      if (coldRes.parentBusyOutcome || hotRes.parentBusyOutcome) {
        checkEq("reentrant_parent_busy:" + sc, coldRes.parentBusyOutcome, hotRes.parentBusyOutcome);
      }
      if (
        coldRes.hookFired !== 1 ||
        hotRes.hookFired !== 1 ||
        coldRes.parentChildrenAfter !== hotRes.parentChildrenAfter ||
        coldRes.newParentChildrenAfter !== hotRes.newParentChildrenAfter ||
        coldRes.childInsideTreeAfter !== hotRes.childInsideTreeAfter ||
        !coldRes.postFreeDisposedOk ||
        !hotRes.postFreeDisposedOk
      ) {
        mismatches.push({ label: "reentrant_state:" + sc, cold: coldRes, hot: hotRes });
      }
    }
  }

  // --- C. Mid-call destruction during hot bool-arg void method FIRST (while warmedSetVisible is pure Fast API!) ---
  const visVictim = mainNode.getNode("VisVictimNode");
  shared.visSelfDestructTriggered = 0;
  shared.armVisSelfDestruct = true;
  const midSetVisibleOutcome = captureOutcome(() => warmedSetVisible(visVictim, false));
  shared.armVisSelfDestruct = false;
  const visSignalFired = shared.visSelfDestructTriggered;
  const afterMidSetVisible = expectThrowsCode(() => warmedIsVisibleInTree(visVictim), "JSB_OBJECT_DISPOSED");

  // --- D. Capture HOT (TurboFan-optimized) outcomes (same-Map cases FIRST so CheckMaps never deopts before testing Fast API C++) ---
  warmedSetRngSeed(rng, bigSeed);
  warmedSetRngState(rng, bigState);
  const hotRngState = captureOutcome(() => warmedGetRngState(rng));
  const hotRngSeed = captureOutcome(() => warmedGetRngSeed(rng));
  const hotRngRoundtrip = captureOutcome(() => {
    const s = warmedGetRngState(rng);
    warmedSetRngState(rng, s);
    return warmedGetRngState(rng);
  });

  checkEq("rng.state > 2^53 getter", coldRngState, hotRngState);
  checkEq("rng.seed > 2^53 getter", coldRngSeed, hotRngSeed);
  checkEq("rng.state > 2^53 roundtrip", coldRngRoundtrip, hotRngRoundtrip);

  const hotCases = {
    // Run all same-Map checks FIRST (valid, wrong arg types, disposed receiver of same class)
    boolArgValidTrue: captureOutcome(() => { warmedSetVisible(n3d, true); return n3d.visible; }),
    boolArgValidFalse: captureOutcome(() => { warmedSetVisible(n3d, false); return n3d.visible; }),
    boolArgWrongString: captureOutcome(() => warmedSetVisible(n3d, "x")),
    boolArgWrongNumber: captureOutcome(() => warmedSetVisible(n3d, 1)),
    boolArgWrongNull: captureOutcome(() => warmedSetVisible(n3d, null)),
    boolArgWrongDisposedObj: captureOutcome(() => warmedSetVisible(n3d, disposedChild)),
    boolArgDisposed: captureOutcome(() => warmedSetVisible(disposedN3d, true)),
    boolArgDisposedWrongStr: captureOutcome(() => warmedSetVisible(disposedN3d, "x")),
    setProcessWrongString: captureOutcome(() => warmedSetProcess(plainNode, "x")),
    setProcessWrongNumber: captureOutcome(() => warmedSetProcess(plainNode, 1)),
    setProcessWrongDisposedObj: captureOutcome(() => warmedSetProcess(plainNode, disposedChild)),
    setProcessDisposed: captureOutcome(() => warmedSetProcess(disposedN3d, true)),

    zeroBoolDisposed: captureOutcome(() => warmedIsVisibleInTree(disposedN3d)),
    zeroIntValid: captureOutcome(() => warmedGetChildCount(n3d)),
    zeroIntDisposed: captureOutcome(() => warmedGetChildCount(disposedN3d)),
    zeroFloatValid: captureOutcome(() => warmedGetProcessDeltaTime(n3d)),
    zeroFloatDisposed: captureOutcome(() => warmedGetProcessDeltaTime(disposedN3d)),

    reqObjWrongString: captureOutcome(() => warmedAddChild(n3d, "bad")),
    reqObjWrongClass: captureOutcome(() => warmedAddChild(n3d, resObj)),
    reqObjDisposedArg: captureOutcome(() => warmedAddChild(n3d, disposedChild)),
    reqObjDisposedRecv: captureOutcome(() => warmedAddChild(disposedN3d, childNode)),

    propBoolGetValid: captureOutcome(() => warmedGetVisibleProp(n3d)),
    propBoolSetWrongString: captureOutcome(() => warmedSetVisibleProp(n3d, "x")),
    propBoolGetDisposed: captureOutcome(() => warmedGetVisibleProp(disposedN3d)),
    propBoolSetDisposed: captureOutcome(() => warmedSetVisibleProp(disposedN3d, true)),
    propEnumGetValid: captureOutcome(() => warmedGetProcessMode(n3d)),
    propEnumSetWrongString: captureOutcome(() => warmedSetProcessMode(n3d, "x")),
    propEnumSetUnsafeNumber: captureOutcome(() => warmedSetProcessMode(n3d, 9007199254740992)),
    propEnumSetHugeBigInt: captureOutcome(() => warmedSetProcessMode(n3d, 1n << 70n)),
    propEnumSetNaN: captureOutcome(() => warmedSetProcessMode(n3d, NaN)),
    propEnumGetDisposed: captureOutcome(() => warmedGetProcessMode(disposedN3d)),
    propEnumSetDisposed: captureOutcome(() => warmedSetProcessMode(disposedN3d, 1)),
    propInt32SetValid: captureOutcome(() => { warmedSetProcessPriority(n3d, -7); return warmedGetProcessPriority(n3d); }),
    propInt32SetNegZero: captureOutcome(() => { warmedSetProcessPriority(n3d, -0); return warmedGetProcessPriority(n3d); }),
    propInt32SetBigIntValid: captureOutcome(() => { warmedSetProcessPriority(n3d, 19n); return warmedGetProcessPriority(n3d); }),
    propInt32SetWrongString: captureOutcome(() => warmedSetProcessPriority(n3d, "12")),
    propInt32SetWrongObject: captureOutcome(() => warmedSetProcessPriority(n3d, { valueOf() { return 5; } })),
    propInt32SetFloat: captureOutcome(() => warmedSetProcessPriority(n3d, 1.5)),
    propInt32SetNaN: captureOutcome(() => warmedSetProcessPriority(n3d, NaN)),
    propInt32SetAboveInt32Safe: captureOutcome(() => { warmedSetRngSeed(rng, 4294967311); return warmedGetRngSeed(rng); }),
    propInt32SetUnsafeNum: captureOutcome(() => warmedSetProcessPriority(n3d, 9007199254740992)),
    propInt32SetHugeBigInt: captureOutcome(() => warmedSetProcessPriority(n3d, 1n << 70n)),
    propInt32GetDisposed: captureOutcome(() => warmedGetProcessPriority(disposedN3d)),
    propFloatSetValid: captureOutcome(() => { warmedSetCameraFov(cam, 75.5); return warmedGetCameraFov(cam); }),
    propFloatSetNegZero: captureOutcome(() => { warmedSetNode2dRot(n2d, -0); return warmedGetNode2dRot(n2d); }),
    propFloatSetBigIntValid: captureOutcome(() => { warmedSetCameraFov(cam, 60n); return warmedGetCameraFov(cam); }),
    propFloatSetWrongString: captureOutcome(() => warmedSetCameraFov(cam, "bad")),
    propFloatSetWrongNumericString: captureOutcome(() => warmedSetCameraFov(cam, "75.5")),
    propFloatSetWrongObject: captureOutcome(() => warmedSetCameraFov(cam, { valueOf() { return 75.5; } })),
    propFloatSetNaN: captureOutcome(() => warmedSetCameraFov(cam, NaN)),
    propFloatSetHugeBigInt: captureOutcome(() => warmedSetCameraFov(cam, 1n << 70n)),
    propUint64SetUnsafeNum: captureOutcome(() => warmedSetRngState(rng, 9007199254740992)),
    propUint64SetHugeBigInt: captureOutcome(() => warmedSetRngState(rng, 1n << 70n)),

    // Same-Map P2-4 audited read-only getter checks (before cross-Map checks!)
    p2ObjBlockingValid: captureOutcome(() => warmedObjIsBlockingSignals(n3d)),
    p2ObjBlockingDisposed: captureOutcome(() => warmedObjIsBlockingSignals(disposedN3d)),
    p2ObjQueuedValid: captureOutcome(() => warmedObjIsQueuedForDeletion(n3d)),
    p2ObjQueuedDisposed: captureOutcome(() => warmedObjIsQueuedForDeletion(disposedN3d)),
    p2RefCountValid: captureOutcome(() => warmedRefGetReferenceCount(resObj)),
    p2NodeInsideTreeValid: captureOutcome(() => warmedNodeIsInsideTree(n3d)),
    p2NodeInsideTreeDisposed: captureOutcome(() => warmedNodeIsInsideTree(disposedN3d)),
    p2NodeReadyValid: captureOutcome(() => warmedNodeIsNodeReady(n3d)),
    p2NodeReadyDisposed: captureOutcome(() => warmedNodeIsNodeReady(disposedN3d)),
    p2NodeIndexValid: captureOutcome(() => warmedNodeGetIndex(n3d)),
    p2CanvasVisibleValid: captureOutcome(() => warmedCanvasIsVisible(n2d)),
    p2CanvasVisibleDisposed: captureOutcome(() => warmedCanvasIsVisible(disposedN2d)),
    p2CanvasZIndexValid: captureOutcome(() => warmedCanvasGetZIndex2(n2d)),
    p2CanvasZIndexDisposed: captureOutcome(() => warmedCanvasGetZIndex2(disposedN2d)),
    p2Node2dRotValid: captureOutcome(() => warmedNode2dGetRotation2(n2d)),
    p2Node2dRotDisposed: captureOutcome(() => warmedNode2dGetRotation2(disposedN2d)),
    p2Node2dSkewValid: captureOutcome(() => warmedNode2dGetSkew2(n2d)),
    p2Node2dSkewDisposed: captureOutcome(() => warmedNode2dGetSkew2(disposedN2d)),
    p2Node3dVisibleValid: captureOutcome(() => warmedNode3dIsVisible(n3d)),
    p2Node3dVisibleDisposed: captureOutcome(() => warmedNode3dIsVisible(disposedN3d)),

    // Now run cross-Map / forged / plainObj receiver checks
    setProcessForged: captureOutcome(() => warmedSetProcess(forgedN3d, true)),
    setProcessPlainObj: captureOutcome(() => warmedSetProcess({}, true)),
    setProcessCrossClass: captureOutcome(() => warmedSetProcess(resObj, true)),
    boolArgForged: captureOutcome(() => warmedSetVisible(forgedN3d, true)),
    boolArgPlainObj: captureOutcome(() => warmedSetVisible({}, true)),
    boolArgCrossClass: captureOutcome(() => warmedSetVisible(plainNode, true)),
    zeroUintDisposed: captureOutcome(() => warmedRngRandi(disposedN3d)),
    zeroBoolForged: captureOutcome(() => warmedIsVisibleInTree(forgedN3d)),
    zeroBoolPlainObj: captureOutcome(() => warmedIsVisibleInTree({})),
    zeroBoolCrossClass: captureOutcome(() => warmedIsVisibleInTree(plainNode)),
    zeroIntForged: captureOutcome(() => warmedGetChildCount(forgedN3d)),
    zeroIntCrossClass: captureOutcome(() => warmedGetChildCount(resObj)),
    zeroFloatCrossClass: captureOutcome(() => warmedGetProcessDeltaTime(resObj)),
    reqObjCrossClassRecv: captureOutcome(() => warmedAddChild(resObj, childNode)),
    propFloatGetDisposed: captureOutcome(() => warmedGetCameraFov(disposedN3d)),
    propBoolGetForged: captureOutcome(() => warmedGetVisibleProp(forgedN3d)),
    propBoolSetForged: captureOutcome(() => warmedSetVisibleProp(forgedN3d, true)),
    propBoolGetCrossClass: captureOutcome(() => Reflect.get(Object.getPrototypeOf(n3d), "visible", plainNode)),
    propBoolSetCrossClass: captureOutcome(() => Reflect.set(Object.getPrototypeOf(n3d), "visible", true, plainNode)),
    propEnumGetCrossClass: captureOutcome(() => Reflect.get(Object.getPrototypeOf(n3d), "processMode", resObj)),
    propFloatGetForged: captureOutcome(() => warmedGetCameraFov(forgedCam)),
    p2RefCountCrossClass: captureOutcome(() => warmedRefGetReferenceCount(n3d)),
    p2NodeIndexCrossClass: captureOutcome(() => warmedNodeGetIndex(resObj)),
    p2CanvasVisibleCrossClass: captureOutcome(() => warmedCanvasIsVisible(plainNode)),
    p2CanvasZIndexCrossClass: captureOutcome(() => warmedCanvasGetZIndex2(plainNode)),
    p2Node2dRotCrossClass: captureOutcome(() => Reflect.apply(Object.getPrototypeOf(n2d).getRotation2, n3d, [])),
    p2Node3dVisibleCrossClass: captureOutcome(() => warmedNode3dIsVisible(plainNode)),
  };

  for (const key of Object.keys(coldCases)) {
    checkEq(key, coldCases[key], hotCases[key]);
  }

  childNode.free();
  cam.free();
  plainNode.free();
  n2d.free();
  n3d.free();

  return {
    hotSink,
    coldRngState,
    hotRngState,
    coldRngSeed,
    hotRngSeed,
    coldRngRoundtrip,
    hotRngRoundtrip,
    boolArgStringCold: coldCases.boolArgWrongString,
    boolArgStringHot: hotCases.boolArgWrongString,
    midSetVisible: {
      visSignalFired,
      midSetVisibleOutcome,
      afterMidSetVisibleOk: afterMidSetVisible.ok,
    },
    reentrantObjectCases: {
      cold: coldReentrantObjectCases,
      hot: hotReentrantObjectCases,
    },
    mismatchCount: mismatches.length,
    mismatches,
  };
}

function runWarmFastApiChunk(mainNode, iterations) {
  const n3d = new sdk.Node3D();
  const plainNode = new sdk.Node();
  const childNode = new sdk.Node3D();
  const cam = new sdk.Camera3D();
  const n2d = new sdk.Node2D();
  const rng = new sdk.RandomNumberGenerator();
  const resObj = new sdk.Resource();
  const reparentTargetA = new sdk.Node3D();
  const reparentTargetB = new sdk.Node3D();
  const reparentChild = new sdk.Node3D();
  mainNode.addChild(n3d);
  mainNode.addChild(plainNode);
  mainNode.addChild(cam);
  mainNode.addChild(n2d);
  mainNode.addChild(reparentTargetA);
  mainNode.addChild(reparentTargetB);
  reparentTargetA.addChild(reparentChild);
  const bigState = 9007199254740993n;
  const bigSeed = 9007199254740995n;
  let hotSink = 0;
  for (let i = 0; i < iterations; i += 1) {
    hotSink += Number(warmedGetChildCount(n3d));
    hotSink += warmedIsVisibleInTree(n3d) ? 1 : 0;
    hotSink += Number(warmedGetProcessDeltaTime(n3d));
    hotSink += Number(warmedRngRandi(rng)) & 1;
    warmedSetVisible(n3d, (i & 1) === 0);
    warmedSetProcess(plainNode, (i & 1) === 0);
    warmedAddChild(n3d, childNode);
    warmedRemoveChild(n3d, childNode);
    warmedReparent(reparentChild, (i & 1) === 0 ? reparentTargetB : reparentTargetA);
    warmedSetProcessMode(n3d, (i & 1) === 0 ? 1 : 0);
    hotSink += Number(warmedGetProcessMode(n3d));
    warmedSetProcessPriority(n3d, i & 3);
    hotSink += Number(warmedGetProcessPriority(n3d));
    warmedSetVisibleProp(n3d, (i & 1) === 1);
    hotSink += warmedGetVisibleProp(n3d) ? 1 : 0;
    warmedSetCameraFov(cam, 70.0 + (i & 3));
    hotSink += Number(warmedGetCameraFov(cam));
    warmedSetNode2dRot(n2d, (i & 1) === 0 ? 0.5 : -0.5);
    hotSink += Number(warmedGetNode2dRot(n2d));
    warmedSetRngSeed(rng, bigSeed);
    warmedSetRngState(rng, bigState);
    const st = warmedGetRngState(rng);
    const sd = warmedGetRngSeed(rng);
    if (st === bigState) hotSink += 1;
    if (sd === bigSeed) hotSink += 1;
    hotSink += warmedObjIsBlockingSignals(n3d) ? 1 : 0;
    hotSink += warmedObjIsQueuedForDeletion(n3d) ? 1 : 0;
    hotSink += Number(warmedRefGetReferenceCount(resObj));
    hotSink += warmedNodeIsInsideTree(n3d) ? 1 : 0;
    hotSink += warmedNodeIsNodeReady(n3d) ? 1 : 0;
    hotSink += Number(warmedNodeGetIndex(n3d));
    hotSink += warmedCanvasIsVisible(n2d) ? 1 : 0;
    hotSink += Number(warmedCanvasGetZIndex2(n2d));
    hotSink += Number(warmedNode2dGetRotation2(n2d));
    hotSink += Number(warmedNode2dGetSkew2(n2d));
    hotSink += warmedNode3dIsVisible(n3d) ? 1 : 0;
  }
  reparentTargetA.free();
  reparentTargetB.free();
  childNode.free();
  cam.free();
  plainNode.free();
  n2d.free();
  n3d.free();
  return { ok: true, iterations, hotSink };
}

function runTurn1Checks(mainNode, childScene, gdFreeHelper) {
  // 1. Section 3.2: Frozen builtins & locked runtime globals
  const frozenChecks = {
    arrayProtoFrozen: Object.isFrozen(Array.prototype),
    promiseProtoFrozen: Object.isFrozen(Promise.prototype),
    mapProtoFrozen: Object.isFrozen(Map.prototype),
    jsonFrozen: Object.isFrozen(JSON),
    rejectArrayTamper: expectTypeError(() => { Array.prototype.__godottsxBackendTypedObjectRef = true; }),
    rejectArrayToJson: expectTypeError(() => { Array.prototype.toJSON = () => "bad"; }),
    rejectPromiseThen: expectTypeError(() => { Promise.prototype.then = () => {}; }),
    rejectMapGet: expectTypeError(() => { Map.prototype.get = () => null; }),
    rejectFnCall: expectTypeError(() => { Function.prototype.call = () => null; }),
    rejectJsonStringify: expectTypeError(() => { JSON.stringify = () => "{}"; }),
    rejectDispatchWrite: expectTypeError(() => { globalThis.__godottsxNativeDispatchTypedLifecycle = () => null; }),
    rejectHostWrite: expectTypeError(() => { globalThis.__godottsxNativeBehaviourHost = null; }),
  };

  // 2. Section 1.1 & 1.2: Two-tier cold vs hot equivalence + > 2^53 uint64 property check
  const twoTier = runTwoTierChecks(mainNode, childScene, gdFreeHelper);

  // 3. Section 3.5: Hot Fast API processMode setter synchronously re-entering JS _notification
  const target = mainNode.getNode("ReentrantTargetNode");
  shared.pausedCount = 0;
  shared.unpausedCount = 0;
  shared.disabledCount = 0;
  shared.enabledCount = 0;
  shared.reentrantChildCountOk = 0;
  for (let i = 0; i < 6000; i += 1) {
    const nextMode = (i & 1) === 0 ? 4 : 0; // 4 = PROCESS_MODE_DISABLED, 0 = PROCESS_MODE_INHERIT
    warmedSetProcessMode(target, nextMode);
    if (Number(warmedGetProcessMode(target)) !== nextMode) {
      throw new Error("processMode mismatch at iteration " + i);
    }
  }

  // 4. Section 3.5 + 3.6(4): Mid-call destruction during Fast API processMode setter
  const victim = mainNode.getNode("VictimNode");
  let midSetterCaught = "";
  try {
    warmedSetProcessMode(victim, 4);
  } catch (err) {
    midSetterCaught = String(err && err.message ? err.message : err);
  }
  const afterMidSetterMethod = expectThrowsCode(() => warmedGetChildCount(victim), "JSB_OBJECT_DISPOSED");
  const afterMidSetterProp = expectThrowsCode(() => warmedGetProcessMode(victim), "JSB_OBJECT_DISPOSED");

  // 5. Section 3.6(4) error matrix: disposed object, wrong type, mid-conversion destruction
  const disposedNode = new sdk.Node3D();
  warmedGetChildCount(disposedNode);
  disposedNode.free();
  const errDisposedMethod = expectThrowsCode(() => warmedGetChildCount(disposedNode), "JSB_OBJECT_DISPOSED");
  const errDisposedProp = expectThrowsCode(() => warmedGetProcessMode(disposedNode), "JSB_OBJECT_DISPOSED");

  const liveNode = new sdk.Node3D();
  const resObj = new sdk.Resource();
  const errWrongClass = expectThrowsCode(() => liveNode.getChildCount.call(resObj), "JSB_METHOD_NOT_BOUND");
  const errPlainObject = expectThrowsCode(() => warmedGetChildCount(Object.create(liveNode)), "JSB_METHOD_NOT_BOUND");
  const errWrongSetterType = expectThrowsCode(() => warmedSetProcessMode(liveNode, "not_an_int"), "JSB_TYPE_MISMATCH");
  liveNode.free();

  const convVictim = new sdk.Node3D();
  let convReplacement = null;
  const poisonedVec = new api.Vector3(1, 2, 3);
  Object.defineProperty(poisonedVec, "x", {
    configurable: true,
    get() {
      convVictim.free();
      convReplacement = new sdk.Node3D();
      return 9;
    },
  });
  const errMidConv = expectThrowsCode(() => { convVictim.position = poisonedVec; }, "JSB_OBJECT_DISPOSED");
  const repPos = convReplacement.position;
  const convReplacementUntouched = Number(repPos.x) === 0 && Number(repPos.y) === 0 && Number(repPos.z) === 0;
  convReplacement.free();

  // Prepare stale wrapper for Turn 2 cross-turn arena slot reuse test
  const doomedForTurn2 = new sdk.Node3D();
  warmedGetChildCount(doomedForTurn2);
  doomedForTurn2.free();
  shared.staleWrapperFromTurn1 = doomedForTurn2;

  return {
    ok: true,
    frozenChecks,
    twoTier,
    reentry: {
      pausedCount: shared.pausedCount,
      unpausedCount: shared.unpausedCount,
      disabledCount: shared.disabledCount,
      enabledCount: shared.enabledCount,
      reentrantChildCountOk: shared.reentrantChildCountOk,
    },
    midSetter: {
      selfDestructTriggered: shared.selfDestructTriggered,
      midSetterCaught,
      afterMidSetterMethod: afterMidSetterMethod.ok,
      afterMidSetterProp: afterMidSetterProp.ok,
    },
    errors: {
      disposedMethod: errDisposedMethod.ok,
      disposedProp: errDisposedProp.ok,
      wrongClass: errWrongClass.ok,
      plainObject: errPlainObject.ok,
      wrongSetterType: errWrongSetterType.ok,
      midConversionDestroy: errMidConv.ok && convReplacementUntouched,
    },
  };
}

function runTurn2RecycleChecks() {
  const stale = shared.staleWrapperFromTurn1;
  shared.staleWrapperFromTurn1 = null;
  const freshNodes = [];
  for (let i = 0; i < 16; i += 1) {
    const n = new sdk.Node3D();
    const c = new sdk.Node3D();
    n.addChild(c);
    freshNodes.push(n);
  }
  const staleMethodRejected = expectThrowsCode(() => warmedGetChildCount(stale), "JSB_OBJECT_DISPOSED");
  const stalePropRejected = expectThrowsCode(() => warmedGetProcessMode(stale), "JSB_OBJECT_DISPOSED");
  let freshChildrenOk = true;
  for (const n of freshNodes) {
    if (Number(warmedGetChildCount(n)) !== 1) freshChildrenOk = false;
    n.free();
  }
  shared.asyncOrderArmed = true;
  return {
    ok: staleMethodRejected.ok && stalePropRejected.ok && freshChildrenOk,
    staleMethodRejected: staleMethodRejected.ok,
    stalePropRejected: stalePropRejected.ok,
    freshChildrenOk,
    updaterTicks: shared.updaterTicks,
  };
}

function runTurn3P4Checks() {
  shared.asyncOrderArmed = false;
  return {
    ok: true,
    asyncOrderLog: shared.asyncOrderLog.slice(),
    tamper: {
      untamperedPreTicks: shared.p4UntamperedPreTicks,
      untamperedPostTicks: shared.p4UntamperedPostTicks,
      otherProtoPostTicks: shared.p4OtherProtoPostTicks,
      derivedProtoPostTicks: shared.p4DerivedProtoPostTicks,
      inheritedDerivedPostTicks: shared.p4InheritedDerivedPostTicks,
      ownMethodPostTicks: shared.p4OwnMethodPostTicks,
    },
  };
}

module.exports = {
  ReentrantTarget,
  SelfDestructOnPause,
  ReentrantChild,
  AsyncOrderProbe,
  HotUpdTamperProbe,
  ProbeRunner,
};
`;
}

function buildEntryJsSource() {
  return `"use strict";
const { GodotBehaviourRegistry, GodotJsBehaviourHost } = require("godottsx/godot");
const b = require("./behaviours");

const registry = new GodotBehaviourRegistry()
  .register("ReentrantTarget", b.ReentrantTarget)
  .register("SelfDestructOnPause", b.SelfDestructOnPause)
  .register("ReentrantChild", b.ReentrantChild)
  .register("AsyncOrderProbe", b.AsyncOrderProbe)
  .register("HotUpdTamperProbe", b.HotUpdTamperProbe)
  .register("ProbeRunner", b.ProbeRunner);

const factories = registry.factories;
function createGodotJsBehaviourHost(context) {
  return new GodotJsBehaviourHost(factories, context);
}

module.exports = {
  factories,
  createGodotJsBehaviourHost,
  ReentrantTarget: factories.ReentrantTarget,
  SelfDestructOnPause: factories.SelfDestructOnPause,
  ReentrantChild: factories.ReentrantChild,
  AsyncOrderProbe: factories.AsyncOrderProbe,
  HotUpdTamperProbe: factories.HotUpdTamperProbe,
  ProbeRunner: factories.ProbeRunner,
};
`;
}

function buildGdScriptDriver() {
  return `extends SceneTree

func _init() -> void:
	call_deferred("_run")

func _frames(count: int) -> void:
	for _i in range(count):
		await process_frame

func _find_console_json(runtime: Node, prefix: String) -> Dictionary:
	var entries: Array = runtime.call("get_recent_console_entries")
	for idx in range(entries.size() - 1, -1, -1):
		var item = entries[idx]
		if typeof(item) == TYPE_DICTIONARY:
			var msg := String(item.get("message", ""))
			if msg.begins_with(prefix):
				return JSON.parse_string(msg.substr(prefix.length()))
	return {}

func _arena_snapshot(runtime: Node) -> Dictionary:
	var health: Dictionary = runtime.call("get_runtime_health")
	var qjs: Dictionary = health.get("quickjs", {})
	return qjs.get("typedObjectArena", {})

func _run() -> void:
	var main_node := Node.new()
	main_node.name = "Main"
	root.add_child(main_node)

	var runtime: Node = ClassDB.instantiate("GodotTSXRuntime")
	runtime.name = "GodotTSXRuntime"
	main_node.add_child(runtime)
	await _frames(2)

	var target_script: Script = ResourceLoader.load("res://scripts/ts/ReentrantTarget.ts")
	var victim_script: Script = ResourceLoader.load("res://scripts/ts/SelfDestructOnPause.ts")
	var probe_script: Script = ResourceLoader.load("res://scripts/ts/ProbeRunner.ts")
	var async_order_script: Script = ResourceLoader.load("res://scripts/ts/AsyncOrderProbe.ts")
	var hot_tamper_script: Script = ResourceLoader.load("res://scripts/ts/HotUpdTamperProbe.ts")
	var reentrant_child_scene: PackedScene = ResourceLoader.load("res://reentrant_child.tscn")
	var gd_free_helper_script: Script = ResourceLoader.load("res://gd_mid_call_free_helper.gd")
	if target_script == null or victim_script == null or probe_script == null or async_order_script == null or hot_tamper_script == null or reentrant_child_scene == null or gd_free_helper_script == null:
		push_error("missing_ts_scripts")
		quit(1)
		return

	var gd_free_helper := Node.new()
	gd_free_helper.name = "GdMidCallFreeHelper"
	gd_free_helper.set_script(gd_free_helper_script)
	main_node.add_child(gd_free_helper)

	var target_node := Node3D.new()
	target_node.name = "ReentrantTargetNode"
	target_node.set_script(target_script)
	main_node.add_child(target_node)

	var victim_node := Node3D.new()
	victim_node.name = "VictimNode"
	victim_node.set_script(victim_script)
	main_node.add_child(victim_node)

	var vis_victim_node := Node3D.new()
	vis_victim_node.name = "VisVictimNode"
	vis_victim_node.visible = true
	vis_victim_node.set_script(victim_script)
	main_node.add_child(vis_victim_node)
	await _frames(2)

	# Bounded warmup polling: confirm TurboFan Fast API is active for methods,
	# property getters, and property setters before capturing before_arena and
	# entering turn1 (cold* helpers remain uninvoked so cold vs hot equivalence
	# stays exact).
	var warm_fast_activated := false
	var warm_rounds_used := 0
	var has_fast_probe := _arena_snapshot(runtime).has("fastApiMethodCallCount")
	var max_warm_rounds := 40 if has_fast_probe else 2
	for _w in range(max_warm_rounds):
		var a_prev := _arena_snapshot(runtime)
		var wp := Node.new()
		wp.name = "ProbeWarm_%d" % _w
		wp.set_meta("probe_phase", "warm_fast_api")
		wp.set_meta("warm_iterations", 2000)
		wp.set_script(probe_script)
		main_node.add_child(wp)
		main_node.remove_child(wp)
		wp.free()
		await _frames(1)
		warm_rounds_used += 1
		if has_fast_probe:
			var a_cur := _arena_snapshot(runtime)
			var d_calls := int(a_cur.get("fastApiMethodCallCount", 0)) - int(a_prev.get("fastApiMethodCallCount", 0))
			var d_gets := int(a_cur.get("fastApiPropertyGetCount", 0)) - int(a_prev.get("fastApiPropertyGetCount", 0))
			var d_sets := int(a_cur.get("fastApiPropertySetCount", 0)) - int(a_prev.get("fastApiPropertySetCount", 0))
			if d_calls >= 5000 and d_gets >= 4000 and d_sets >= 4000:
				warm_fast_activated = true
				break

	var before_arena := _arena_snapshot(runtime)

	var probe1 := Node.new()
	probe1.name = "ProbeTurn1"
	probe1.set_meta("probe_phase", "turn1")
	probe1.set_meta("reentrant_child_scene", reentrant_child_scene)
	probe1.set_meta("gd_free_helper", gd_free_helper)
	probe1.set_script(probe_script)
	main_node.add_child(probe1)
	main_node.remove_child(probe1)
	probe1.free()
	var turn1 := _find_console_json(runtime, "sec3_probe_turn1:")

	await _frames(2)

	var probe2 := Node.new()
	probe2.name = "ProbeTurn2"
	probe2.set_meta("probe_phase", "turn2")
	probe2.set_script(probe_script)
	main_node.add_child(probe2)
	main_node.remove_child(probe2)
	probe2.free()
	var turn2 := _find_console_json(runtime, "sec3_probe_turn2:")

	var p4_nodes: Array = []
	for slot_idx in range(4):
		var an := Node.new()
		an.name = "AsyncOrder_%d" % slot_idx
		an.set_meta("slot_id", slot_idx)
		an.set_script(async_order_script)
		main_node.add_child(an)
		p4_nodes.append(an)

	var tamper_roles := ["untampered", "other_proto", "derived_proto", "inherited_derived_proto", "own_method"]
	for r_idx in range(tamper_roles.size()):
		var tn := Node.new()
		tn.name = "HotTamper_%d" % r_idx
		tn.set_meta("tamper_role", tamper_roles[r_idx])
		tn.set_script(hot_tamper_script)
		main_node.add_child(tn)
		p4_nodes.append(tn)

	await _frames(4)

	var probe3 := Node.new()
	probe3.name = "ProbeTurn3"
	probe3.set_meta("probe_phase", "turn3")
	probe3.set_script(probe_script)
	main_node.add_child(probe3)
	main_node.remove_child(probe3)
	probe3.free()
	var turn3 := _find_console_json(runtime, "sec3_probe_turn3:")

	for pn in p4_nodes:
		main_node.remove_child(pn)
		pn.free()
	p4_nodes.clear()

	var after_arena := _arena_snapshot(runtime)

	# Verify non-shipping reload_bundle() HMR still works cleanly with locked globals
	var reload_res: Dictionary = runtime.call("reload_bundle")
	await _frames(3)

	main_node.remove_child(target_node)
	target_node.free()
	await _frames(2)

	runtime.call("dispose_runtime")
	var report := {
		"ok": true,
		"turn1": turn1,
		"turn2": turn2,
		"turn3": turn3,
		"diags": runtime.call("get_recent_diagnostics"),
		"consoleCount": (runtime.call("get_recent_console_entries") as Array).size(),
		"beforeArena": before_arena,
		"afterArena": after_arena,
		"warmFastActivated": warm_fast_activated,
		"warmRoundsUsed": warm_rounds_used,
		"reload": {
			"ok": bool(reload_res.get("ok", false)),
			"restoredInstanceCount": int(reload_res.get("restoredInstanceCount", -1)),
		},
	}
	print("v8_sec3_fast_api_dedup_report:" + JSON.stringify(report))
	main_node.free()
	await _frames(2)
	quit(0)
`;
}

function runForMode(runtimeMode) {
  const artifact = windowsV8RuntimeArtifactDefinition(root, {
    bindingProfile: "speed",
    testProbes: runtimeMode === "test-probes",
  });
  const fresh = assertNativeRuntimeArtifactFresh({
    root,
    artifactPath: artifact.artifactPath,
    artifactLabel: artifact.artifactLabel,
    requireProvenance: true,
    expectedBuild: artifact.build,
    buildInputPaths: windowsV8RuntimeBuildInputPaths(root),
  });
  assert.equal(fresh.fresh, true);
  assert.equal(fresh.provenanceValid, true);

  const hostAdmission = inspectCurrentValidationHost();
  const host = hostAdmission.commonHost.realPath;
  assert.equal(sha256(host), hostAdmission.commonHost.sha256);

  const runBase = path.join(root, ".generated-checks", "v8-sec3-fast-api-dedup");
  fs.mkdirSync(runBase, { recursive: true });
  const projectDir = fs.mkdtempSync(path.join(runBase, `${runtimeMode}-`));
  const writeProjectFile = (relative, content) => {
    const fullPath = path.join(projectDir, relative);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, content, "utf8");
  };

  try {
    writeProjectFile("project.godot", 'config_version=5\n\n[application]\nconfig/name="v8-sec3-fast-api-dedup"\n');
    writeProjectFile(
      "addons/godottsx_runtime/runtime.gdextension",
      [
        "[configuration]",
        'entry_symbol = "godottsx_runtime_library_init"',
        'compatibility_minimum = "4.4"',
        "reloadable = false",
        "",
        "[libraries]",
        'windows.debug.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.release.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        'windows.x86_64 = "res://addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll"',
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "addons/godottsx_runtime/native-runtime-selection.json",
      `${JSON.stringify({
        engine: "v8",
        platform: "windows",
        typedHostMode: "public-gdextension",
        runtimeBackend: {
          engine: "v8",
          runtimeKind: "embedded-js",
          dispatcherBackend: "native-typed-binding",
        },
      }, null, 2)}\n`,
    );
    writeProjectFile(".godot/extension_list.cfg", "res://addons/godottsx_runtime/runtime.gdextension\n");
    writeProjectFile(".godot/global_script_class_cache.cfg", "list=[]\n");

    const stagedDll = path.join(projectDir, "addons/godottsx_runtime/bin/windows/release/godottsx_runtime.dll");
    fs.mkdirSync(path.dirname(stagedDll), { recursive: true });
    fs.copyFileSync(artifact.artifactPath, stagedDll);

    const bundleDir = path.join(projectDir, "bundle");
    writeCurrentV8Sdk(root, bundleDir, sdkModules, "speed");
    writeProjectFile("bundle/godottsx/godot.js", '"use strict";\nmodule.exports = require("./index.js");\n');
    writeProjectFile("bundle/node_modules/godottsx/godot.js", '"use strict";\nmodule.exports = require("../../godottsx/index.js");\n');
    writeProjectFile("bundle/behaviours.js", buildBehavioursJsSource());
    writeProjectFile("bundle/entry.js", buildEntryJsSource());
    writeProjectFile(
      "bundle/godottsx.bundle.json",
      `${JSON.stringify({
        name: "v8-sec3-fast-api-dedup",
        entry: "entry.js",
        modules: [
          "behaviours.js",
          "entry.js",
          ...sdkModules,
          "godottsx/godot.js",
          "node_modules/godottsx/godot.js",
        ],
        runtimeContract: "godottsx-jsenv-v1",
        supportedBackends: ["v8"],
        businessLogicOwner: "typescript",
        moduleFormat: "commonjs",
      }, null, 2)}\n`,
    );

    writeProjectFile(
      "scripts/ts/ReentrantTarget.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ReentrantTarget as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "ReentrantTarget", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class ReentrantTarget extends Base {",
        "  _notification(what: number) { super._notification(what); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/SelfDestructOnPause.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { SelfDestructOnPause as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "SelfDestructOnPause", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class SelfDestructOnPause extends Base {",
        "  _notification(what: number) { super._notification(what); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/ProbeRunner.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ProbeRunner as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "ProbeRunner", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class ProbeRunner extends Base {",
        "  _ready() { super._ready(); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/ReentrantChild.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { ReentrantChild as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "ReentrantChild", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: false, lifecycle: ["start", "dispose"] })',
        "export class ReentrantChild extends Base {",
        "  _ready() { super._ready(); }",
        "  _exit_tree() { super._exit_tree(); }",
        "  _notification(what: number) { super._notification(what); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/AsyncOrderProbe.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { AsyncOrderProbe as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "AsyncOrderProbe", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class AsyncOrderProbe extends Base {",
        "  _ready() { super._ready(); }",
        "  async _process(delta: number) { return super._process(delta); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "scripts/ts/HotUpdTamperProbe.ts",
      [
        'import { gdclass } from "godottsx/godot";',
        'import { HotUpdTamperProbe as Base } from "../../bundle/behaviours";',
        '@gdclass({ name: "HotUpdTamperProbe", manifest: "res://bundle/godottsx.bundle.json", runtime: "../GodotTSXRuntime", autoProcess: true, lifecycle: ["start", "update", "dispose"] })',
        "export class HotUpdTamperProbe extends Base {",
        "  _ready() { super._ready(); }",
        "  _process(delta: number) { super._process(delta); }",
        "}",
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "reentrant_child.tscn",
      [
        "[gd_scene load_steps=2 format=3]",
        '[ext_resource type="Script" path="res://scripts/ts/ReentrantChild.ts" id="1"]',
        '[node name="PreparedChild" type="Node3D"]',
        'script = ExtResource("1")',
        "",
      ].join("\n"),
    );
    writeProjectFile(
      "gd_mid_call_free_helper.gd",
      [
        "extends Node",
        "",
        "var armed := false",
        "var target_parent: Node = null",
        "var target_child: Node = null",
        "var callback_node: Node = null",
        "var freed_by_gdscript := 0",
        "",
        "func arm_on_parent(parent_node: Node, child_node: Node, cb_node: Node) -> void:",
        "\ttarget_parent = parent_node",
        "\ttarget_child = child_node",
        "\tcallback_node = cb_node",
        "\tarmed = true",
        '\tvar cb := Callable(self, "_on_parent_child_order_changed")',
        '\tif not parent_node.is_connected("child_order_changed", cb):',
        '\t\tparent_node.connect("child_order_changed", cb)',
        "",
        "func _on_parent_child_order_changed() -> void:",
        "\tif not armed:",
        "\t\treturn",
        "\tarmed = false",
        "\tvar p := target_parent",
        "\tvar c := target_child",
        "\tvar cb_node := callback_node",
        "\ttarget_parent = null",
        "\ttarget_child = null",
        "\tcallback_node = null",
        "\tif p != null and is_instance_valid(p) and c != null and is_instance_valid(c):",
        "\t\tif c.get_parent() == p:",
        "\t\t\tp.remove_child(c)",
        "\t\tc.free()",
        "\t\tfreed_by_gdscript += 1",
        "\t\tvar churn: Array = []",
        "\t\tfor _i in range(16):",
        "\t\t\tchurn.append(Node3D.new())",
        "\t\tfor n in churn:",
        "\t\t\tn.free()",
        "\tif cb_node != null and is_instance_valid(cb_node):",
        "\t\tcb_node.notification(44)",
        "",
      ].join("\n"),
    );
    writeProjectFile("run.gd", buildGdScriptDriver());

    const userHome = path.join(projectDir, "user-home");
    fs.mkdirSync(path.join(userHome, "xdg-config"), { recursive: true });
    const command = prepareValidationLaunch({
      executable: host,
      args: ["--headless", "--path", projectDir, "--script", "res://run.gd", "--quit-after", "600"],
      cwd: root,
    });
    const run = spawnSync(command.executable, command.args, {
      cwd: command.cwd,
      windowsHide: true,
      encoding: "utf8",
      timeout: 90000,
      maxBuffer: 16 * 1024 * 1024,
      env: {
        ...process.env,
        APPDATA: userHome,
        XDG_CONFIG_HOME: path.join(userHome, "xdg-config"),
        GODOTTSX_ENGINE_TYPED_HOST_MODE: "public-gdextension",
        GODOTTSX_EXPECTED_RUNTIME_ENGINE: "v8",
      },
    });
    const output = `${run.stdout || ""}${run.stderr || ""}`;
    assert.equal(run.status, 0, output.slice(-3000));
    assert.doesNotMatch(
      output,
      /(?:^|\n)(?:ERROR:|SCRIPT ERROR:)|ObjectDB instances leaked|Leaked instance:|Resources still in use|Fatal error|Check failed:/u,
      `Engine error or leak detected (${runtimeMode}):\n${output.slice(-2500)}`,
    );
    const markerLine = output.split(/\r?\n/u).find((line) => line.startsWith("v8_sec3_fast_api_dedup_report:"));
    assert.ok(markerLine, `Missing report line (${runtimeMode}):\n${output.slice(-2000)}`);
    const report = JSON.parse(markerLine.slice("v8_sec3_fast_api_dedup_report:".length));

    assert.equal(report.ok, true);
    assert.equal(report.turn1?.ok, true, JSON.stringify(report.turn1));
    for (const [k, v] of Object.entries(report.turn1.frozenChecks || {})) {
      assert.equal(v, true, `[${runtimeMode}] frozenChecks.${k} failed`);
    }

    // Section 1.1 & 1.2 two-tier assertions
    const tt = report.turn1.twoTier;
    assert.ok(tt, `[${runtimeMode}] missing twoTier report`);
    assert.deepEqual(
      tt.mismatches,
      [],
      `[${runtimeMode}] Cold vs Hot TurboFan two-tier mismatches:\n${JSON.stringify(tt.mismatches, null, 2)}`,
    );
    assert.deepEqual(tt.hotRngState, { threw: false, type: "bigint", value: "9007199254740993n" });
    assert.deepEqual(tt.hotRngSeed, { threw: false, type: "bigint", value: "9007199254740995n" });
    assert.deepEqual(tt.hotRngRoundtrip, { threw: false, type: "bigint", value: "9007199254740993n" });
    assert.equal(tt.boolArgStringHot.threw, true, `[${runtimeMode}] hot setVisible("x") must throw`);
    assert.equal(tt.boolArgStringHot.code, "JSB_TYPE_MISMATCH");
    assert.equal(tt.midSetVisible.visSignalFired, 1, `[${runtimeMode}] NOTIFICATION_VISIBILITY_CHANGED must fire during hot setVisible`);
    assert.equal(tt.midSetVisible.midSetVisibleOutcome.threw, false, `[${runtimeMode}] mid-call free in setVisible must unwind cleanly without crash`);
    assert.equal(tt.midSetVisible.afterMidSetVisibleOk, true);
    assert.ok(tt.reentrantObjectCases, `[${runtimeMode}] missing reentrantObjectCases`);
    for (const sc of [
      "ready_free_parent",
      "ready_free_self",
      "exit_tree_free_parent",
      "reparent_free_new_parent",
      "reparent_free_old_parent",
      "deep_chain_gt_256_busy",
    ]) {
      for (const tierName of ["cold", "hot"]) {
        const item = tt.reentrantObjectCases?.[tierName]?.[sc];
        assert.ok(item, `[${runtimeMode}] missing reentrantObjectCases.${tierName}.${sc}`);
        assert.equal(item.hookFired, 1, `[${runtimeMode}] ${tierName}.${sc} hook must fire once`);
        assert.equal(item.hookFreeOutcome?.threw, true, `[${runtimeMode}] ${tierName}.${sc} re-entrant free() must be rejected`);
        assert.equal(item.hookFreeOutcome?.code, "JSB_TYPE_MISMATCH", `[${runtimeMode}] ${tierName}.${sc} re-entrant free() error code`);
        assert.equal(item.outerOutcome?.threw, false, `[${runtimeMode}] ${tierName}.${sc} outer call must complete cleanly`);
        assert.equal(item.outerOutcome?.type, "undefined", `[${runtimeMode}] ${tierName}.${sc} outer call return value`);
        assert.equal(item.postFreeDisposedOk, true, `[${runtimeMode}] ${tierName}.${sc} post-call free() cleanup must succeed`);
      }
    }
    for (const tierName of ["cold", "hot"]) {
      const item = tt.reentrantObjectCases?.[tierName]?.gdscript_frees_participant_mid_call_free_other;
      assert.ok(item, `[${runtimeMode}] missing reentrantObjectCases.${tierName}.gdscript_frees_participant_mid_call_free_other`);
      assert.equal(item.gdFreedDelta, 1, `[${runtimeMode}] ${tierName} GDScript must free participant mid-call`);
      assert.equal(item.hookFired, 1, `[${runtimeMode}] ${tierName} JS callback must fire during active call`);
      assert.equal(item.hookFreeOutcome?.threw, false, `[${runtimeMode}] ${tierName} freeing unrelated node after GDScript freed participant must succeed without UAF`);
      assert.equal(item.parentBusyOutcome?.threw, true, `[${runtimeMode}] ${tierName} still-live pinned parent must still reject mid-call free()`);
      assert.equal(item.parentBusyOutcome?.code, "JSB_TYPE_MISMATCH", `[${runtimeMode}] ${tierName} still-live pinned parent error code`);
      assert.equal(item.childDisposedAfter, true, `[${runtimeMode}] ${tierName} GDScript-freed participant must be disposed`);
      assert.equal(item.otherDisposedAfter, true, `[${runtimeMode}] ${tierName} JS-freed unrelated node must be disposed`);
      assert.equal(item.postFreeDisposedOk, true, `[${runtimeMode}] ${tierName} post-call cleanup must succeed`);
    }

    assert.equal(report.turn1.reentry.pausedCount, 3000, `[${runtimeMode}] NOTIFICATION_PAUSED count`);
    assert.equal(report.turn1.reentry.unpausedCount, 3000, `[${runtimeMode}] NOTIFICATION_UNPAUSED count`);
    assert.equal(report.turn1.reentry.disabledCount, 3000, `[${runtimeMode}] NOTIFICATION_DISABLED count`);
    assert.equal(report.turn1.reentry.enabledCount, 3000, `[${runtimeMode}] NOTIFICATION_ENABLED count`);
    assert.equal(report.turn1.reentry.reentrantChildCountOk, 12000, `[${runtimeMode}] reentrant JS call count`);
    assert.equal(report.turn1.midSetter.selfDestructTriggered, 1, `[${runtimeMode}] mid-setter self-destruct triggered`);
    assert.equal(report.turn1.midSetter.afterMidSetterMethod, true, `[${runtimeMode}] mid-setter method disposed rejection`);
    assert.equal(report.turn1.midSetter.afterMidSetterProp, true, `[${runtimeMode}] mid-setter prop disposed rejection`);
    for (const [k, v] of Object.entries(report.turn1.errors || {})) {
      assert.equal(v, true, `[${runtimeMode}] errors.${k} failed`);
    }
    assert.equal(report.turn2?.ok, true, JSON.stringify(report.turn2));
    assert.equal(report.turn2.staleMethodRejected, true);
    assert.equal(report.turn2.stalePropRejected, true);
    assert.equal(report.turn2.freshChildrenOk, true);
    assert.equal(report.turn3?.ok, true, JSON.stringify(report.turn3));
    assert.deepEqual(
      report.turn3.asyncOrderLog,
      [
        "enter:0", "resume1:0:0", "resume2:0",
        "enter:1", "resume1:1:10", "resume2:1",
        "enter:2", "resume1:2:20", "resume2:2",
        "enter:3", "resume1:3:30", "resume2:3",
      ],
      `[${runtimeMode}] P4-3 multi-node _process await microtask execution order mismatch`,
    );
    assert.equal(report.turn3.tamper?.untamperedPreTicks, 10, `[${runtimeMode}] P4-1 warm pre-tamper ticks (5 nodes x 2 frames)`);
    assert.ok(report.turn3.tamper?.untamperedPostTicks >= 2, `[${runtimeMode}] P4-1 untampered post ticks`);
    assert.ok(report.turn3.tamper?.otherProtoPostTicks >= 2, `[${runtimeMode}] P4-1 Object.setPrototypeOf(inst, otherProto) detection`);
    assert.ok(report.turn3.tamper?.derivedProtoPostTicks >= 2, `[${runtimeMode}] P4-1 Object.setPrototypeOf(inst, derivedProto) detection`);
    assert.ok(report.turn3.tamper?.inheritedDerivedPostTicks >= 2, `[${runtimeMode}] P4-1 derived prototype inheriting cUpdFn detection`);
    assert.ok(report.turn3.tamper?.ownMethodPostTicks >= 2, `[${runtimeMode}] P4-1 inst._process = newFn detection`);
    assert.equal(report.turn3.tamper?.untamperedPostTicks, report.turn3.tamper?.otherProtoPostTicks);
    assert.equal(report.turn3.tamper?.untamperedPostTicks, report.turn3.tamper?.ownMethodPostTicks);
    assert.equal(report.reload.ok, true, `[${runtimeMode}] non-shipping reload_bundle() HMR must succeed`);
    assert.equal(report.reload.restoredInstanceCount, 1);

    if (runtimeMode === "test-probes") {
      assert.equal(
        report.warmFastActivated,
        true,
        `[test-probes] bounded warmup polling did not observe Fast API activation within ceiling (rounds=${report.warmRoundsUsed})`,
      );
      const fastCalls =
        Number(report.afterArena?.fastApiMethodCallCount || 0) -
        Number(report.beforeArena?.fastApiMethodCallCount || 0);
      const fastPropGets =
        Number(report.afterArena?.fastApiPropertyGetCount || 0) -
        Number(report.beforeArena?.fastApiPropertyGetCount || 0);
      const fastPropSets =
        Number(report.afterArena?.fastApiPropertySetCount || 0) -
        Number(report.beforeArena?.fastApiPropertySetCount || 0);
      assert.ok(fastCalls > 50000, `[test-probes] expected fastApiMethodCallCount > 50000, got ${fastCalls}`);
      assert.ok(fastPropGets > 40000, `[test-probes] expected fastApiPropertyGetCount > 40000 (enum/int32/bool/float getters on Fast API), got ${fastPropGets}`);
      assert.ok(fastPropSets > 50000, `[test-probes] expected fastApiPropertySetCount > 50000, got ${fastPropSets}`);
      console.log(
        `Windows V8 speed (${runtimeMode}) Sec 3 Fast API + 两档等价 + 重入 setter + 去重边界回归通过` +
        `（fastMethods=${fastCalls}, fastPropGets=${fastPropGets}, fastPropSets=${fastPropSets}）。`,
      );
    } else {
      console.log(`Windows V8 speed (${runtimeMode}) Sec 3 Fast API + 两档等价 + 重入 setter + 去重边界回归通过。`);
    }
  } finally {
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
}

for (const mode of modes) {
  runForMode(mode);
}
