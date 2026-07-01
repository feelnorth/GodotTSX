#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

const commercialFiles = [
  "js-core/index.ts",
  "js-core/runtime.ts",
  "js-core/godot-typed-api.ts",
  "mini-game-host/shared-sdk/commercial-manifest.js",
  "mini-game-host/shared-sdk/godot-typed-abi.js",
  "wechat-host/godot-typed-abi-adapter.js",
  "douyin-host/godot-typed-abi-adapter.js",
  "native/jsbradge_runtime/build/scons/runtime_sources.py",
];

const commercialNativeRuntimeFiles = [
  "native/jsbradge_runtime/core/jsbradge_runtime.h",
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
];

const removedLegacyPapiPublicSurfaceFiles = [
  "js-core/godot-api.ts",
  "js-core/godot-papi-runtime.ts",
  "js-core/generated/godot.generated.ts",
  "js-core/generated/godot.generated.coverage.json",
  "dist/js-core/godot-api.js",
  "dist/js-core/godot-api.d.ts",
  "dist/js-core/godot-papi-runtime.js",
  "dist/js-core/godot-papi-runtime.d.ts",
  "dist/js-core/generated/godot.generated.js",
  "dist/js-core/generated/godot.generated.d.ts",
];

const commercialPublicSurfaceFiles = [
  "native/jsbradge_runtime/core/jsbradge_runtime.h",
  "native/jsbradge_runtime/core/jsbradge_runtime.cpp",
  "js-core/diagnostics.ts",
];

const commercialFinalEvidenceFiles = [
  "tools/commercial-final-acceptance-report/generate-final-evidence-package-checklist.cjs",
  "tools/commercial-final-acceptance-report/preflight-final-evidence-package.cjs",
  "tools/commercial-final-acceptance-report/bootstrap-final-evidence-env.cjs",
  "tools/commercial-final-acceptance-report/generate-final-evidence-handoff.cjs",
  "tools/commercial-final-acceptance-report/assert-final-evidence-package.cjs",
  "tools/commercial-final-acceptance-report/generate-commercial-final-acceptance-report.cjs",
  "tools/commercial-final-acceptance-report/generate-final-blocker-diagnostics.cjs",
  "tools/commercial-final-acceptance-report/generate-apple-target-evidence-runner.cjs",
  "tools/commercial-final-acceptance-report/generate-apple-target-evidence-transfer.cjs",
  "tools/native-jsc-target-evidence/collect-evidence.cjs",
  "tools/native-jsc-target-evidence/validate-evidence.cjs",
  "tools/native-target-platform-evidence/collect-evidence.cjs",
  "tools/native-target-platform-evidence/validate-evidence.cjs",
  "tools/douyin-runtime-report/douyin-runtime-report.cjs",
  "tools/douyin-runtime-report/import-runtime-evidence.cjs",
  "tools/douyin-runtime-report/collect-devtools-runtime-evidence.cjs",
  "tests/douyin-runtime-report-regression.cjs",
  "tests/douyin-runtime-evidence-import-regression.cjs",
  "tests/douyin-devtools-runtime-evidence-collector-regression.cjs",
  "tests/run-douyin-renderer-runtime-evidence.cjs",
  "tests/run-commercial-final-current-state.cjs",
  "docs/project/commercial-final-evidence-package-checklist.json",
  "docs/project/commercial-final-evidence-package-checklist.md",
  "docs/project/final-commercial-acceptance-index.md",
  "docs/project/current-commercial-acceptance-manual.md",
  "docs/project/tech-stack.md",
  "docs/project/native-runtime-backend-extension-contract.md",
  "docs/project/native-target-platform-evidence.md",
];

const commercialProductDocs = [
  "docs/product/godot-editor-workflow.md",
  "docs/product/minigame-export.md",
];

const commercialProjectNarrativeDocs = [
  "docs/project/api-overview.md",
  "docs/project/adapter-puerts-parity-audit.md",
  "docs/project/overview.md",
  "docs/project/puerts-basketball-godot-migration.md",
  "docs/project/wechat-js-bridge-plan.md",
  "docs/project/module-map.md",
  "docs/project/mini-game-platform-commercial-matrix.md",
  "docs/project/godot-editor-ts-host-api-matrix.md",
];

for (const file of commercialFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /papi\.object\.(call|get|set)/);
  assert.doesNotMatch(text, /native_godot_papi_dispatcher\.cpp/);
  assert.doesNotMatch(text, /jsbradge-papi-dispatch-v1/);
}

for (const file of commercialNativeRuntimeFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /native_godot_papi_dispatcher\.h/);
  assert.doesNotMatch(text, /NativeGodotPapiDispatcher/);
  assert.doesNotMatch(text, /native_papi_dispatcher/);
}

for (const file of removedLegacyPapiPublicSurfaceFiles) {
  assert.equal(fs.existsSync(path.join(root, file)), false, `${file} must not remain in the commercial public source or dist surface.`);
}

for (const file of commercialPublicSurfaceFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /papi\./i, `${file} must not expose legacy papi.* operations.`);
  assert.doesNotMatch(text, /prepare_papi_dispatcher|ensure_web_papi_dispatcher|web_papi_dispatcher/i);
  assert.doesNotMatch(text, /jsbradge-papi-dispatch-v1/i);
  assert.doesNotMatch(text, /GodotPapi|PAPI/i, `${file} must not expose legacy PAPI naming.`);
}

for (const file of commercialFinalEvidenceFiles) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /web-wasm-papi-runtime-evidence/);
  assert.doesNotMatch(text, /papi-smoke-passed/);
  assert.doesNotMatch(text, /PAPI dispatch smoke/);
  assert.doesNotMatch(text, /papiDispatchSmoke/);
  assert.doesNotMatch(text, /dispatcherBackend=web-wasm-cpp/);
  assert.doesNotMatch(text, /test:web-wasm-papi-performance-report/);
  assert.doesNotMatch(text, /papi\.node\.get/);
}

for (const file of commercialProductDocs) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /Native Godot PAPI Dispatcher/);
  assert.doesNotMatch(text, /PAPI smoke/);
  assert.doesNotMatch(text, /web-wasm-papi-runtime-evidence/);
  assert.doesNotMatch(text, /papi-smoke-passed/);
  assert.doesNotMatch(text, /dispatcherBackend=web-wasm-cpp/);
  assert.match(text, /native-typed-binding|web-wasm-typed-abi/);
}

for (const file of commercialProjectNarrativeDocs) {
  const text = fs.readFileSync(path.join(root, file), "utf8");
  assert.doesNotMatch(text, /Godot PAPI 商业 JS API/);
  assert.doesNotMatch(text, /业务层只走 `papi\.\*` ABI/);
  assert.doesNotMatch(text, /业务 TS 通过 .*PAPI 操作引擎对象/);
  assert.doesNotMatch(text, /TS Behaviour\/PAPI|TS 玩法通过 PAPI|业务仍属于 Godot 场景与 TS Behaviour\/PAPI/);
  assert.doesNotMatch(text, /runtime-observed `papi-smoke-passed`/);
  assert.doesNotMatch(text, /最终证据.*papi-smoke-passed/);
  assert.doesNotMatch(text, /papi-smoke-passed.*最终/);
  assert.doesNotMatch(text, /商业化 PAPI transport/);
  assert.doesNotMatch(text, /商业协议只接受 `papi\.\*` 操作/);
}

const indexSource = fs.readFileSync(path.join(root, "js-core/index.ts"), "utf8");
assert.doesNotMatch(indexSource, /bridge-(protocol|host)\.js/);
assert.doesNotMatch(indexSource, /godot-api\.js/);
assert.doesNotMatch(indexSource, /from "\.\/runtime\.js"/);
assert.match(indexSource, /godot-typed-api\.js/);
assert.match(indexSource, /generated\/godot\.typed\.generated\.js/);
assert.match(indexSource, /behaviour-runtime\.js/);

const runtimeSource = fs.readFileSync(path.join(root, "js-core/runtime.ts"), "utf8");
assert.doesNotMatch(runtimeSource, /GodotBridgeHost|BridgeTransport|GodotApiClient|createGodotApiClient/);
assert.match(runtimeSource, /NativeTypedBindingBridge/);

const scripts = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8")).scripts;
assert.ok(scripts["test:commercial-no-papi-hotpath"]);
assert.match(scripts["test:high-performance-runtime-commercial"], /test:commercial-no-papi-hotpath/);

const exportPresets = fs.readFileSync(path.join(root, "godot-js-bridge-demo", "export_presets.cfg"), "utf8");
const commercialExportPresetNames = [
  "Web",
  "Windows Embedded JS",
  "Android Embedded JS",
];
const legacyPapiExportExcludePatterns = [
  "scripts/bridge/web_papi_dispatcher.*",
  "tests/headless_native_godot_papi_dispatcher_validation.*",
];

for (const presetName of commercialExportPresetNames) {
  const preset = parseExportPreset(exportPresets, presetName);
  for (const pattern of legacyPapiExportExcludePatterns) {
    assert.ok(
      preset.exclude_filter.includes(pattern),
      `${presetName} export must exclude legacy PAPI resource pattern: ${pattern}`,
    );
  }
}

const commercialEntryScripts = [
  "pretest",
  "test",
  "test:generator",
  "test:commercial",
  "test:high-performance-runtime-commercial",
];

for (const scriptName of commercialEntryScripts) {
  const command = scripts[scriptName] || "";
  assert.doesNotMatch(command, /generate:godot-api/);
  assert.doesNotMatch(command, /test:godot-papi-runtime/);
  assert.doesNotMatch(command, /test:native-godot-papi-dispatcher/);
  assert.doesNotMatch(command, /test:godot-native-papi-dispatcher/);
  assert.doesNotMatch(command, /test:native-godot-papi-conformance/);
  assert.doesNotMatch(command, /test:web-wasm-cpp-dispatcher/);
  assert.doesNotMatch(command, /test:native-papi-performance-report/);
  assert.doesNotMatch(command, /test:web-wasm-papi-performance-report/);
}

assert.match(scripts.pretest || "", /generate:godot-typed-bindings/);
assert.match(scripts.test || "", /test:godot-typed-api/);
assert.match(scripts["test:generator"] || "", /test:godot-typed-binding-generator/);
assert.match(scripts["test:commercial"] || "", /generate:godot-typed-bindings/);

console.log("Commercial no PAPI hotpath regression passed.");

function parseExportPreset(source, presetName) {
  const sections = source.split(/\n(?=\[preset\.\d+\]\n)/);
  const section = sections.find(item => new RegExp(`name="${escapeRegExp(presetName)}"`).test(item));
  assert.ok(section, `Missing export preset: ${presetName}`);
  const excludeFilter = section.match(/^exclude_filter="([^"]*)"/m);
  assert.ok(excludeFilter, `Missing exclude_filter for export preset: ${presetName}`);
  return {
    exclude_filter: excludeFilter[1].split(",").map(item => item.trim()).filter(Boolean),
  };
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
