"use strict";
// 在原typed-return三session／GC／reload夹具内追加实际语义，不读时钟。
module.exports = function () { return String.raw`
let varargHostRouteProbe = null;
function prepareVarargHostRoute() {
  const { CallableVariant } = require("./godottsx/godot-variant-types.js");
  const state = { owner: new sdk.Node3D(), tree: new sdk.Tree(), emits: 0, recursive: 0 };
  state.root = state.tree.createItem();
  state.emitCallback = CallableVariant.create(() => { ++state.emits; });
  state.voidCallback = CallableVariant.create(() => { ++state.recursive; });
  state.owner.connect("tree_exited", state.emitCallback);
  state.root.connect("property_list_changed", state.voidCallback);
  ensure(state.owner.hasSignal("tree_exited") && state.root.hasMethod("notify_property_list_changed"),
    "warm both immutable names before isolated int/void counter windows");
  varargHostRouteProbe = state;
  return { ok: true };
}
function invokeVarargHostRoute(kind) {
  const state = varargHostRouteProbe;
  ensure(state, "prepared Host route probe");
  if (kind === "emit") {
    ensure(state.owner.emitSignal("tree_exited") === 0 && state.emits === 1, "isolated int route result");
  } else {
    ensure(kind === "void", "known isolated route");
    ensure(state.root.callRecursive("notify_property_list_changed") === undefined && state.recursive === 1, "isolated void route result");
  }
  return { ok: true, kind };
}
function cleanupVarargHostRoute() {
  const state = varargHostRouteProbe;
  ensure(state, "prepared Host route cleanup");
  state.owner.disconnect("tree_exited", state.emitCallback);
  state.root.disconnect("property_list_changed", state.voidCallback);
  state.tree.free(); state.owner.free();
  state.emitCallback.dispose(); state.voidCallback.dispose(); varargHostRouteProbe = null;
  return { ok: true };
}
function checkVarargHostInputs() {
  const { CallableVariant } = require("./godottsx/godot-variant-types.js");
  const { GodotGlobalError } = require("./godottsx/generated/godot.full.generated.js");
  const nodes = new Set(), values = new Set(), cases = [];
  const node = () => { const value = new sdk.Node3D(); nodes.add(value); return value; };
  const callable = fn => { const value = CallableVariant.create(fn); values.add(value); return value; };
  let failed = false;
  try {
    const owner = node();
    let calls = 0;
    const simple = callable(() => { ++calls; });
    owner.connect("tree_exited", simple);
    ensure(owner.emitSignal("tree_exited") === 0 && calls === 1, "fixed vararg int result and exactly one callback");
    owner.disconnect("tree_exited", simple); cases.push("primitive-int-once");
    {
      const child = node(); let observed = null, callbackCount = 0;
      const callback = callable(value => { observed = value; ++callbackCount; });
      owner.connect("child_entered_tree", callback);
      const returned = owner.emitSignal("child_entered_tree", child);
      ensure(returned === 0 && observed === child && callbackCount === 1,
        "extra vararg keeps old callv and identity: returnIsZero=" + (returned === 0) +
        ",returnType=" + typeof returned + ",callbacks=" + callbackCount +
        ",observedNull=" + (observed === null) + ",sameObject=" + (observed === child));
      owner.disconnect("child_entered_tree", callback); cases.push("extra-vararg-original-identity");
    }
    {
      const child = node();
      owner.setMeta("object_variant_identity", child);
      ensure(owner.getMeta("object_variant_identity") === child, "fixed Variant argument preserves a fresh Object identity");
      owner.setMeta("object_variant_identity", null);
      ensure(owner.hasMeta("object_variant_identity") === false, "explicit null retains the Engine metadata removal contract");
      cases.push("fixed-variant-object-and-null");
    }
    {
      let depth = 0, count = 0;
      const callback = callable(() => {
        ++count;
        if (depth === 0) {
          ++depth;
          for (let index = 0; index < 768; ++index) owner.hasMethod("vararg-host-eviction-" + index);
          ensure(owner.emitSignal("tree_exited") === 0, "nested vararg result");
          --depth;
        }
      });
      owner.connect("tree_exited", callback);
      ensure(owner.emitSignal("tree_exited") === 0 && count === 2 && depth === 0, "nested call and owned name after cache eviction");
      owner.disconnect("tree_exited", callback); cases.push("nested-call-owned-name");
    }
    {
      let count = 0; const victim = node();
      const callback = callable(() => { ++count; owner.disconnect("tree_exited", callback); victim.free(); nodes.delete(victim); });
      owner.connect("tree_exited", callback);
      ensure(owner.emitSignal("tree_exited") === 0 && count === 1, "callback disconnect and native destruction");
      ensure(owner.isConnected("tree_exited", callback) === false, "callback actually disconnected");
      const disconnectedResult = owner.emitSignal("tree_exited");
      ensure(disconnectedResult === GodotGlobalError.ERR_UNAVAILABLE && count === 1,
        "disconnected callback stays absent: engineResult=" + disconnectedResult + ",callbacks=" + count);
      let rejected = false; try { victim.emitSignal("tree_exited"); } catch (_) { rejected = true; }
      ensure(rejected, "old wrapper rejected after callback destruction"); cases.push("disconnect-destroy-stale-wrapper");
    }
    {
      let undefinedThisSeen = false;
      const callback = callable(function () { "use strict"; undefinedThisSeen = this === undefined; return 42; });
      owner.connect("tree_exited", callback);
      ensure(owner.emitSignal("tree_exited") === 0 && undefinedThisSeen, "ordinary callable undefined this and discarded engine signal result retained");
      owner.disconnect("tree_exited", callback); cases.push("callable-this-return-contract");
    }
    {
      const tree = new sdk.Tree(); nodes.add(tree);
      const root = tree.createItem(), child = tree.createItem(root); let count = 0;
      const callback = callable(() => { ++count; });
      root.connect("property_list_changed", callback); child.connect("property_list_changed", callback);
      ensure(root.callRecursive("notify_property_list_changed") === undefined && count === 2, "same signature family void recursion on two items");
      root.disconnect("property_list_changed", callback); child.disconnect("property_list_changed", callback);
      tree.free(); nodes.delete(tree); cases.push("non-signal-void-recursion");
    }
    {
      let rejected = false; try { owner.emitSignal.call({}, "tree_exited"); } catch (_) { rejected = true; }
      ensure(rejected, "vararg bad receiver rejected before Host"); cases.push("bad-receiver-rejected");
    }
    return cases;
  } catch (e) { failed = true; throw e; }
  finally {
    const errors = [];
    for (const value of Array.from(nodes).reverse()) { try { value.free(); } catch (e) { errors.push(e); } }
    for (const value of values) { try { value.dispose(); } catch (e) { errors.push(e); } }
    if (!failed && errors.length) throw errors[0];
  }
}
`; };
module.exports.CASES = ["primitive-int-once", "extra-vararg-original-identity", "fixed-variant-object-and-null", "nested-call-owned-name", "disconnect-destroy-stale-wrapper", "callable-this-return-contract", "non-signal-void-recursion", "bad-receiver-rejected"];
