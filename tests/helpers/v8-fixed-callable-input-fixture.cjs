"use strict";

// Shared fixed-signature input contracts, not API timings. The caller supplies
// sdk/api/ensure and uses its existing two-GC, three-session/reload lifecycle.
const CASES = Object.freeze([
  "slots-0-1-2", "mode-observation", "mode-original-exception-order",
  "wrong-native-type-later-getters", "inout-rejected-after-getters",
  "disposed-native-callable-not-revived", "mode-disposes-receiver-not-revived",
  "later-argument-retains-owned-callable", "direct-function-roundtrip",
  "native-wrapper-roundtrip", "numeric-id-roundtrip", "omitted-default-flags",
  "explicit-default-flags", "explicit-undefined-flags-rejected",
  "live-64-overflow-object-return", "live-64-overflow-fixed-connect",
  "live-64-overflow-receiver-revalidation", "source-disposed-engine-connection-held-for-gc",
]);

module.exports = function fixedCallableInputFixtureSource() {
  return String.raw`
function checkFixedCallableInputs() {
  const { CallableVariant } = require("./godottsx/godot-variant-types.js");
  const cases = [], nodes = new Set(), variants = new Set();
  let retained = null, ready = false, failed = false;
  const node = (C = sdk.Node3D) => { const value = new C(); nodes.add(value); return value; };
  const callable = fn => { const value = CallableVariant.create(fn); variants.add(value); return value; };
  const free = value => { value.free(); nodes.delete(value); };
  const dispose = value => { value.dispose(); variants.delete(value); };
  const reject = (action, code, label) => {
    let caught = null;
    try { action(); } catch (error) { caught = error; }
    ensure(caught && String(caught.message || caught).includes(code), label + " rejection: " + String(caught));
    return caught;
  };
  const mode = (value, getter) => Object.defineProperty(value, "mode", { configurable: true, get: getter });
  const cleanup = () => {
    // Children/controls are freed before their parents; no callback frees its
    // own emitting receiver. Attempt all cleanup even if one operation fails.
    const failures = [];
    for (const value of Array.from(nodes).reverse()) { try { free(value); } catch (error) { failures.push(error); } }
    for (const value of Array.from(variants).reverse()) { try { dispose(value); } catch (error) { failures.push(error); } }
    return failures;
  };
  try {
    {
      const control = node(sdk.Control);
      const values = [callable(() => null), callable(() => false), callable(() => {})];
      control.setDragForwarding(...values);
      cases.push("slots-0-1-2");
      const order = [], valueReads = [];
      for (let index = 0; index < values.length; index++) {
        mode(values[index], () => { order.push(index); return ["input", false, undefined][index]; });
        Object.defineProperty(values[index], "value", { configurable: true, get() { valueReads.push(index); return values[index]; } });
      }
      control.setDragForwarding(...values);
      ensure(order.join(",") === "0,1,2" && valueReads.length === 0, "fixed Callable mode/value observation order");
      cases.push("mode-observation");
    }
    {
      const control = node(sdk.Control), sentinel = new Error("fixed-callable-original-mode-error");
      const values = [callable(() => null), callable(() => false), callable(() => {})];
      let later = 0, caught = null;
      mode(values[0], () => { throw sentinel; });
      mode(values[1], () => { later++; return undefined; });
      mode(values[2], () => { later++; return undefined; });
      try { control.setDragForwarding(...values); } catch (error) { caught = error; }
      ensure(caught === sentinel && later === 0, "original mode exception stops later Callable getters: same=" +
        (caught === sentinel) + ", later=" + later + ", caught=" + String(caught && (caught.stack || caught)));
      cases.push("mode-original-exception-order");
    }
    {
      const control = node(sdk.Control), wrong = new sdk.GodotArray(); variants.add(wrong);
      const values = [wrong, callable(() => false), callable(() => {})], order = [];
      for (let index = 0; index < values.length; index++) mode(values[index], () => { order.push(index); return undefined; });
      reject(() => control.setDragForwarding(...values), "JSB_TYPE_MISMATCH", "wrong native Callable type");
      ensure(order.join(",") === "0,1,2", "wrong native type must retain later input snapshots");
      cases.push("wrong-native-type-later-getters");
    }
    {
      const control = node(sdk.Control), values = [callable(() => null), callable(() => false), callable(() => {})];
      const order = [];
      const envelope = { get mode() { order.push("mode"); return "inout"; }, get value() { order.push("value"); return values[0]; } };
      mode(values[1], () => { order.push("second"); return undefined; });
      mode(values[2], () => { order.push("third"); return undefined; });
      reject(() => control.setDragForwarding(envelope, values[1], values[2]), "JSB_TYPE_MISMATCH", "fixed Callable inout");
      ensure(order.join(",") === "mode,value,second,third", "inout rejection preserves envelope and later getter order");
      cases.push("inout-rejected-after-getters");
    }
    {
      const owner = node(), value = callable(() => {});
      let reads = 0, replacement = null;
      mode(value, () => { reads++; dispose(value); replacement = callable(() => {}); return undefined; });
      reject(() => owner.connect("tree_exited", value), "JSB_OBJECT_DISPOSED", "disposed Callable mode getter");
      ensure(reads === 1 && replacement !== null && !owner.isConnected("tree_exited", replacement), "disposed Callable cannot connect its replacement");
      delete value.mode;
      reject(() => owner.connect("tree_exited", value), "JSB_OBJECT_DISPOSED", "old Callable tombstone");
      cases.push("disposed-native-callable-not-revived");
    }
    {
      const victim = node(), value = callable(() => {});
      let reads = 0, replacement = null;
      mode(value, () => { reads++; free(victim); replacement = node(); return undefined; });
      reject(() => victim.connect("tree_exited", value), "JSB_OBJECT_DISPOSED", "receiver mode reentry");
      ensure(reads === 1 && replacement !== null && replacement.getParent() === null, "receiver replacement remains detached");
      delete value.mode;
      ensure(!replacement.isConnected("tree_exited", value), "receiver replacement was not connected");
      cases.push("mode-disposes-receiver-not-revived");
    }
    {
      const control = node(sdk.Control), first = callable(() => null), second = callable(() => false), third = callable(() => {});
      let reads = 0, replacement = null;
      mode(second, () => { reads++; dispose(first); replacement = callable(() => null); return undefined; });
      control.setDragForwarding(first, second, third);
      ensure(reads === 1 && replacement !== null, "later parameter disposes/reuses earlier native wrapper");
      // Successful native storage consumes the owned earlier snapshot even
      // though that JS wrapper is dead. Do not invoke a UI drag business path.
      delete second.mode;
      reject(() => control.setDragForwarding(first, second, third), "JSB_OBJECT_DISPOSED", "earlier Callable tombstone after owned snapshot");
      cases.push("later-argument-retains-owned-callable");
    }
    {
      const owner = node(); let calls = 0;
      const fn = () => { calls++; }, value = callable(fn);
      const roundtrip = (label, input, numeric, flags) => {
        const start = calls;
        const connected = numeric ? owner.__godottsxCallById(215627, "tree_exited", input, 0)
          : flags === "omitted" ? owner.connect("tree_exited", input) : owner.connect("tree_exited", input, 0);
        ensure(connected === 0, label + " connect: value=" + String(connected) + ", type=" + typeof connected);
        ensure(numeric ? owner.__godottsxCallById(215629, "tree_exited", input) : owner.isConnected("tree_exited", input), label + " connection query");
        owner.emitSignal("tree_exited"); ensure(calls === start + 1, label + " callback exactly once");
        if (numeric) owner.__godottsxCallById(215628, "tree_exited", input); else owner.disconnect("tree_exited", input);
        cases.push(label);
      };
      roundtrip("direct-function-roundtrip", fn, false, "explicit");
      roundtrip("native-wrapper-roundtrip", value, false, "explicit");
      roundtrip("numeric-id-roundtrip", value, true, "explicit");
      roundtrip("omitted-default-flags", value, false, "omitted");
      roundtrip("explicit-default-flags", value, false, "explicit");
      reject(() => owner.connect("tree_exited", value, undefined), "JSB_TYPE_MISMATCH", "explicit undefined flags");
      ensure(!owner.isConnected("tree_exited", value), "rejected flags did not connect");
      cases.push("explicit-undefined-flags-rejected");
    }
    {
      // Keep all admitted records live. This exercises the existing 64-pin
      // fallback; it does not change capacity or derive any performance claim.
      const livePins = [];
      for (let index = 0; index < 64; index++) { const value = node(); value.getChildCount(); livePins.push(value); }
      const parent = node(), child = node(); parent.addChild(child);
      ensure(child.getParent() === parent && parent.getParent() === null, "overflow fixed Object return identity");
      ensure(livePins.length === 64, "live capacity prefix remains retained");
      cases.push("live-64-overflow-object-return");
      let calls = 0; const value = callable(() => { calls++; });
      ensure(child.connect("tree_exited", value) === 0 && child.isConnected("tree_exited", value), "overflow fixed Callable connect");
      child.emitSignal("tree_exited"); ensure(calls === 1, "overflow connection callback"); child.disconnect("tree_exited", value);
      cases.push("live-64-overflow-fixed-connect");
      const victim = node(), reentrant = callable(() => {}); let reads = 0, replacement = null;
      mode(reentrant, () => { reads++; free(victim); replacement = node(); return undefined; });
      reject(() => victim.connect("tree_exited", reentrant), "JSB_OBJECT_DISPOSED", "overflow receiver conversion revalidation");
      delete reentrant.mode;
      ensure(reads === 1 && replacement !== null && replacement.getParent() === null && !replacement.isConnected("tree_exited", reentrant), "overflow replacement unchanged");
      cases.push("live-64-overflow-receiver-revalidation");
    }
    retained = { owner: node(), calls: 0, verified: false, retiredSource: null };
    const source = callable(() => { retained.calls++; });
    ensure(retained.owner.connect("tree_exited", source) === 0, "retained native connection");
    dispose(source); retained.retiredSource = source;
    cases.push("source-disposed-engine-connection-held-for-gc");
    ensure(cases.length === 18, "fixed Callable input case count");
    ready = true;
    return { cases, verifyAfterGc() {
      ensure(!retained.verified, "fixed Callable GC verification runs once");
      let cleaned = false;
      try {
        // The source native Variant is already disposed before the caller's
        // two real GC passes; the Engine's Callable copy retains the callback.
        reject(() => retained.owner.isConnected("tree_exited", retained.retiredSource), "JSB_OBJECT_DISPOSED", "disposed source after GC");
        retained.owner.emitSignal("tree_exited");
        ensure(retained.calls === 1, "Engine-owned callback survives disposed source and two GC passes");
        retained.verified = true;
      } finally {
        const owner = retained.owner; retained.owner = null;
        owner.free(); cleaned = true;
        retained.retiredSource = null;
      }
      return { ok: true, callbackCount: retained.calls, disposedSourceRejected: true, cleaned };
    } };
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (ready) nodes.delete(retained.owner);
    const failures = cleanup();
    if (!failed && failures.length) throw failures[0];
  }
}
`;
};
module.exports.CASES = CASES;
