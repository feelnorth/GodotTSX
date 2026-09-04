#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const smokeScriptPath = path.join(
  root,
  "godot-js-bridge-demo",
  "scripts",
  "bridge",
  "native_target_smoke.gd",
);
const smokeScript = fs.readFileSync(smokeScriptPath, "utf8");

assert.doesNotMatch(
  smokeScript,
  /"basketball_manager"/,
  "原生目标证据脚本不得依赖历史业务实例 handle。",
);
assert.match(
  smokeScript,
  /func _resolve_manager_handle\(runtime: Object, manager: Object\) -> String:/,
  "原生目标证据脚本必须从当前运行时解析 manager 实例 handle。",
);
assert.match(
  smokeScript,
  /snapshot\.get\("scriptRecords", \{\}\)/,
  "manager handle 必须来自运行时真实 scriptRecords，而不是名称猜测。",
);
assert.match(
  smokeScript,
  /String\(record\.get\("nodePath", ""\)\) != manager_path_string/,
  "scriptRecords 必须按实际 Godot 节点路径匹配 manager。",
);
assert.match(
  smokeScript,
  /var manager_handle := _resolve_manager_handle\(runtime, manager\)/,
  "执行 smoke 前必须解析当前 manager handle。",
);
assert.match(
  smokeScript,
  /_dispatch_update\(runtime, manager_handle\)/,
  "证据 update 必须发送给解析出的真实实例。",
);

console.log("原生目标 smoke 动态实例解析回归门禁通过。");
