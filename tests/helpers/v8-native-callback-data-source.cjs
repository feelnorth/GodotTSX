"use strict";
const assert = require("node:assert/strict");
// 只选择SPEED条件；其它预处理指令逐字保留，支持嵌套和无else条件。
function profile(source, speed) {
  const stack = [], out = []; let enabled = true, speedRegions = 0, speedElseRegions = 0;
  for (const line of source.replace(/\r/g, "").split("\n")) {
    if (/^\s*#\s*(if|ifdef|ifndef)\b/u.test(line)) {
      const selected = /^#if JSBRADGE_NATIVE_CALL_SPEED$/u.test(line);
      stack.push({ selected, parent: enabled, branch: selected ? speed : true, hasElse: false });
      if (selected) { ++speedRegions; enabled = enabled && speed; } else if (enabled) out.push(line);
    } else if (/^\s*#\s*else\b/u.test(line)) {
      assert.ok(stack.length); const frame = stack.at(-1); assert.equal(frame.hasElse, false); frame.hasElse = true;
      if (frame.selected) { ++speedElseRegions; enabled = frame.parent && !frame.branch; } else if (enabled) out.push(line);
    } else if (/^\s*#\s*endif\b/u.test(line)) {
      assert.ok(stack.length); const frame = stack.pop(); if (!frame.selected && enabled) out.push(line); enabled = frame.parent;
    } else if (enabled) out.push(line);
  }
  assert.equal(stack.length, 0); return { source: out.join("\n"), speedRegions, speedElseRegions };
}
function take(source, name) {
  const m = source.match(new RegExp("^[^\\n]*\\b" + name + "\\([^]*?^\\}", "mu"));
  assert.ok(m, name); return m[0];
}
function prefix(source, name, oracle = false) {
  const f = take(source, name);
  const anchor = name === "v8_native_container_factory_callback" ? "  V8NativeVariantWrapperState *state =" :
    name === "v8_native_variant_dispose_callback" ? "  JsBradgeTypedBindingRegistry *registry =" : "  if (record == nullptr) return;";
  let end = f.indexOf(anchor);
  if (end < 0 && oracle) end = f.lastIndexOf("\n}") + 1;
  assert.ok(end > 0, name); return f.slice(0, end);
}
module.exports = { profile, take, prefix };
