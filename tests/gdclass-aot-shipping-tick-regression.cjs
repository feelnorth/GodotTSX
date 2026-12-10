#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { definition } = require("./helpers/current-cpp-definition.cjs");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r/g, "");

function verify(
  scriptInstance = read("native/godottsx_runtime/godot/godottsx_script_instance.cpp"),
  scriptLanguage = read("native/godottsx_runtime/godot/godottsx_script_language.cpp"),
  runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp"),
) {
  const callFunc = definition(
    scriptInstance,
    "void call_func(GodotTSXScriptInstance *instance,",
  );
  const callAotBranch = definition(
    callFunc,
    "if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr)",
  );
  assert.doesNotMatch(
    callAotBranch,
    /godottsx_periodic_shipping_security_tick\s*\(/u,
    "call_func C++20 branch must not invoke godottsx_periodic_shipping_security_tick",
  );
  const callTripped = callAotBranch.indexOf("godottsx_is_shipping_security_tripped()");
  const callDispatch = callAotBranch.indexOf("instance->native_aot_vtable->on_");
  assert.ok(callTripped >= 0, "call_func C++20 branch must check godottsx_is_shipping_security_tripped");
  assert.ok(
    callDispatch > callTripped,
    "call_func C++20 branch must check godottsx_is_shipping_security_tripped before dispatch",
  );
  assert.match(
    callAotBranch.slice(callTripped, callDispatch),
    /GDEXTENSION_CALL_ERROR_INVALID_METHOD/u,
    "call_func tripped branch must still set GDEXTENSION_CALL_ERROR_INVALID_METHOD",
  );

  const notificationFunc = definition(
    scriptInstance,
    "void notification_func(GodotTSXScriptInstance *instance,",
  );
  const notificationAotBranch = definition(
    notificationFunc,
    "if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr)",
  );
  assert.doesNotMatch(
    notificationAotBranch,
    /godottsx_periodic_shipping_security_tick\s*\(/u,
    "notification_func C++20 branch must not invoke godottsx_periodic_shipping_security_tick",
  );
  const notifTripped = notificationAotBranch.indexOf(
    "godottsx_is_shipping_security_tripped()",
  );
  const notifDispatch = notificationAotBranch.indexOf("switch (what)");
  assert.ok(
    notifTripped >= 0,
    "notification_func C++20 branch must check godottsx_is_shipping_security_tripped",
  );
  assert.ok(
    notifDispatch > notifTripped,
    "notification_func C++20 branch must check godottsx_is_shipping_security_tripped before dispatch",
  );

  const languageFrame = definition(
    scriptLanguage,
    "void GodotTSXScriptLanguage::_frame()",
  );
  assert.match(
    languageFrame,
    /#if GODOTTSX_SHIPPING\s+if \(godottsx_periodic_shipping_security_tick\(\)\) \{[\s\S]*?#endif/u,
    "GodotTSXScriptLanguage::_frame must still invoke godottsx_periodic_shipping_security_tick under GODOTTSX_SHIPPING",
  );

  for (const signature of [
    "void GodotTSXRuntime::_process(double delta)",
    "void GodotTSXRuntime::tick_language_frame()",
    "void GodotTSXRuntime::_notification(int what)",
  ]) {
    const fn = definition(runtimeSource, signature);
    assert.match(
      fn,
      /godottsx_periodic_shipping_security_tick\(\)/u,
      `${signature} must retain godottsx_periodic_shipping_security_tick`,
    );
  }
}

const scriptInstance = read("native/godottsx_runtime/godot/godottsx_script_instance.cpp");
const scriptLanguage = read("native/godottsx_runtime/godot/godottsx_script_language.cpp");
const runtimeSource = read("native/godottsx_runtime/core/godottsx_runtime.cpp");
verify(scriptInstance, scriptLanguage, runtimeSource);

const callAot = definition(
  definition(scriptInstance, "void call_func(GodotTSXScriptInstance *instance,"),
  "if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr)",
);
const notifAot = definition(
  definition(
    scriptInstance,
    "void notification_func(GodotTSXScriptInstance *instance,",
  ),
  "if (instance->native_aot_vtable != nullptr && instance->native_aot_state != nullptr)",
);
for (const [label, si, sl] of [
  [
    "call_func re-adds periodic tick",
    scriptInstance.replace(
      callAot,
      callAot.replace(
        "godottsx_is_shipping_security_tripped()",
        "godottsx_periodic_shipping_security_tick() || godottsx_is_shipping_security_tripped()",
      ),
    ),
    scriptLanguage,
  ],
  [
    "notification_func re-adds periodic tick",
    scriptInstance.replace(
      notifAot,
      notifAot.replace(
        "godottsx_is_shipping_security_tripped()",
        "godottsx_periodic_shipping_security_tick() || godottsx_is_shipping_security_tripped()",
      ),
    ),
    scriptLanguage,
  ],
  [
    "call_func drops tripped check",
    scriptInstance.replace(
      callAot,
      callAot.replace("godottsx_is_shipping_security_tripped()", "false"),
    ),
    scriptLanguage,
  ],
  [
    "notification_func drops tripped check",
    scriptInstance.replace(
      notifAot,
      notifAot.replace("godottsx_is_shipping_security_tripped()", "false"),
    ),
    scriptLanguage,
  ],
  [
    "_frame drops periodic tick",
    scriptInstance,
    scriptLanguage.replace("godottsx_periodic_shipping_security_tick()", "false"),
  ],
]) {
  assert.throws(() => verify(si, sl, runtimeSource), { code: "ERR_ASSERTION" }, label);
}

console.log(
  "C16 shipping security tick frequency gate passed: C++20 instance dispatch checks tripped flag only; frame-level periodic ticks retained.",
);
