#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(
  path.join(root, "tools/windows-v8-canonical-commercial/build-common-host.cjs"),
  "utf8",
);
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const compatibilityPatch = fs.readFileSync(
  path.join(
    root,
    "third_party/godot-engine-patches/0002-gdextension-methodbind-release-argument-types.patch",
  ),
  "utf8",
);

for (const marker of [
  "godotjs462typeddual",
  "COMMON_HOST_TARGET = \"template_release\"",
  "disable_path_overrides=no",
  "pathOverridesEnabled: true",
  "module_GodotJS_enabled=yes",
  "skip_js_runtime=yes",
  "use_typescript=no",
  "custom_modules=",
  "jsbradge_engine_typed_host",
  "engineTypedHostAbiSha256",
  "engineObjectHostAbiSha256",
  "jsbradge_engine_object_host_abi.h",
  "engine_object_host.cpp",
  "engine_object_host.h",
  "--check",
  "--jobs=",
  "JSBRADGE_WINDOWS_V8_COMMON_HOST_BUILD_JOBS",
  "GodotJS source checkout must remain clean",
  "GODOTJS_ORIGIN",
  "ensureToolDependencies",
  "--no-checkout",
  "core.autocrlf",
  "check 模式禁止联网或创建依赖",
  "pnpm@10.11.0 安装",
  "npm_execpath",
  "ensureIsolatedGodotJsModule",
  "ensureGodotJsModuleJunction",
  "GodotJS source checkout must remain clean before isolated copy",
  "jsbradge-generated-isolated-godotjs-module-v1",
  "pnpm-10.11.0",
  "install\", \"--frozen-lockfile",
  "GodotJS scripts/out 缺失；check 模式禁止生成",
  "__pycache__",
  ".pyc",
  "common-host-build-failures",
  "msvcC1002",
  "msvcC1060",
  "retained: true",
  "ensureGdextensionMethodBindReleaseArgumentTypesPatch",
  "gdextensionMethodBindReleaseArgumentTypes",
  "reverseCheckPassed: true",
  "core/extension/gdextension.cpp",
  "0002-gdextension-methodbind-release-argument-types.patch",
]) {
  assert.match(source, new RegExp(escapeRegExp(marker), "u"), marker);
}
assert.equal(
  packageJson.scripts["build:windows-v8-canonical-common-host"],
  "node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs",
);
assert.equal(
  packageJson.scripts["validate:windows-v8-canonical-common-host"],
  "node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs --check",
);
assert.doesNotMatch(source, /module_GodotJS_enabled=no/u);
assert.doesNotMatch(source, /target=editor/u);
assert.match(compatibilityPatch, /core\/extension\/gdextension\.cpp/u);
assert.match(compatibilityPatch, /_generate_argument_types\(p_method_info->argument_count\)/u);
assert.match(compatibilityPatch, /^-#ifdef DEBUG_ENABLED$/mu);
assert.match(compatibilityPatch, /^-#endif \/\/ DEBUG_ENABLED$/mu);
assert.match(compatibilityPatch, /GodotJS require the cached argument types in release templates too/u);

console.log("Windows V8 canonical GodotJS + Engine Typed Host 共同宿主构建契约通过。");

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}
