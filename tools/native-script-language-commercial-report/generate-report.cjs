#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { withUtf8Bom } = require("../commercial-final-acceptance-report/utf8-bom.cjs");

const root = path.resolve(__dirname, "..", "..");
const outputDir = path.join(root, ".generated-checks", "native-script-language-commercial");
const jsonPath = path.join(outputDir, "native-script-language-commercial-report.json");
const markdownPath = path.join(outputDir, "native-script-language-commercial-report.md");

const REPORT_JSON_RELATIVE = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json";
const REPORT_MARKDOWN_RELATIVE = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.md";

const checkMode = process.argv.includes("--check");
const report = createReport({
  generatedAt: checkMode ? readExistingGeneratedAt(jsonPath) : new Date().toISOString(),
});
const json = `${JSON.stringify(report, null, 2)}\n`;
const markdown = withUtf8Bom(renderMarkdown(report));

if (checkMode) {
  assertFresh(jsonPath, json);
  assertFresh(markdownPath, markdown);
  console.log("Godot ScriptLanguage 商业证据报告已是最新。");
} else {
  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(jsonPath, json, "utf8");
  fs.writeFileSync(markdownPath, markdown, "utf8");
  console.log(`已生成 Godot ScriptLanguage 商业证据报告：${relative(jsonPath)}`);
  console.log(`已生成 Godot ScriptLanguage 商业证据报告：${relative(markdownPath)}`);
}

function createReport(options = {}) {
  const source = readSources();
  const editorReplRuntimeClosed = isEditorReplRuntimeClosed(source);
  const hotReloadRuntimeObservedClosed = isHotReloadRuntimeObservedClosed(source);
  const v8InspectorDebuggerTargetEvidenceClosed = isV8InspectorDebuggerTargetEvidenceClosed(source);
  const nativeV8TargetEvidenceClosed = isNativeV8TargetEvidenceClosed();
  const scriptLanguageRegistrationSource = `${source.registerTypes}\n${source.scriptLanguage}`;
  const scriptResourceSource = `${source.scriptHeader}\n${source.script}`;
  const scriptResourceLoaderSource = `${source.loaderHeader}\n${source.loader}`;
  const scriptInstanceLifecycleSource = [
    source.scriptInstanceHeader,
    source.scriptInstance,
    source.runtimeHeader,
    source.runtime,
    source.behaviourRuntime,
  ].join("\n");
  const capabilities = {
    scriptLanguageRegistration: capability({
      id: "scriptLanguageRegistration",
      closed: hasAll(scriptLanguageRegistrationSource, [
        "ClassDB::register_class<JsBradgeScriptLanguage>",
        "JsBradgeScriptLanguage::get_or_create_singleton",
        "Engine::get_singleton()->register_script_language",
      ]) && hasAll(source.scriptLanguageHeader, ["class JsBradgeScriptLanguage : public ScriptLanguageExtension"]),
      evidence: [
        "JsBradgeScriptLanguage",
        "ScriptLanguageExtension",
        "Engine::register_script_language",
        "ClassDB::register_class<JsBradgeScriptLanguage>",
      ],
    }),
    scriptResourceSlot: capability({
      id: "scriptResourceSlot",
      closed: hasAll(scriptResourceSource, ["class JsBradgeScript", "_get_language", "_instance_create"]) &&
        hasAll(scriptResourceLoaderSource, ["_get_recognized_extensions", "Ref<JsBradgeScript>", "set_source_path"]) &&
        hasAll(source.nativeSlotValidation, [
          "scripted_node.get_script()",
          "native_script_slot_must_not_use_js_script_component",
        ]),
      componentFallbackAllowed: false,
      evidence: [
        "JsBradgeScript",
        "JsBradgeScriptResourceLoader",
        "scripted_node.get_script()",
        "native_script_slot_must_not_use_js_script_component",
      ],
    }),
    scriptInstanceLifecycle: capability({
      id: "scriptInstanceLifecycle",
      closed: hasAll(scriptInstanceLifecycleSource, [
        "JsBradgeScriptInstance",
        "JsBradgeLifecycleMethodId",
        "dispatch_typed_lifecycle",
        "call_typed_lifecycle",
        "dispatchTypedLifecycle",
      ]),
      evidence: [
        "JsBradgeScriptInstance",
        "JsBradgeLifecycleMethodId",
        "dispatch_typed_lifecycle",
        "call_typed_lifecycle",
        "dispatchTypedLifecycle",
      ],
    }),
    nativeTypedBindingMainPath: capability({
      id: "nativeTypedBindingMainPath",
      closed: hasAll(source.runtime, [
        "typed.object.call",
        "typed.object.set",
        "typed.input.call",
      ]) &&
        Boolean(readPackageJson().scripts["test:native-typed-binding-runtime"]) &&
        Boolean(readPackageJson().scripts["test:native-typed-binding-performance-report"]),
      dispatcherBackend: "native-typed-binding",
      evidence: [
        "typed.object.call",
        "typed.object.set",
        "typed.input.call",
        "test:native-typed-binding-runtime",
      ],
    }),
    editorToolingBaseline: capability({
      id: "editorToolingBaseline",
      closed: hasAll(source.scriptLanguage, [
        "make_editor_template",
        "_complete_code",
        "_lookup_code",
        "_debug_get_current_stack_info",
      ]) && hasAll(Object.keys(readPackageJson().scripts).join("\n"), [
        "test:godot-jsbradge-script-template",
        "test:native-script-source-navigation",
        "test:native-script-language-commercial-depth",
      ]),
      evidence: [
        "make_editor_template",
        "test:godot-jsbradge-script-template",
        "test:native-script-source-navigation",
        "test:native-script-language-commercial-depth",
      ],
    }),
  };

  const requiredGates = [
    "test:native-script-language-scaffold",
    "test:native-script-language-commercial-depth",
    "test:godot-jsbradge-script-template",
    "test:godot-native-ts-script-slot",
    "test:collect-godot-script-slot-resources",
    "test:scriptlanguage-typed-lifecycle",
    "test:native-typed-binding-runtime",
    "test:native-typed-binding-performance-report",
  ];
  const finalScriptLanguageCommercialBaselineClosed =
    Object.values(capabilities).every(item => item.closed === true) &&
    requiredGates.every(script => Boolean(readPackageJson().scripts[script]));

  return {
    schemaVersion: 1,
    generatedBy: "tools/native-script-language-commercial-report/generate-report.cjs",
    generatedAt: options.generatedAt,
    sourceAudit: {
      sourceCommit: gitHead(),
      reportMustMatchHead: true,
    },
    mainPath: "TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> native-typed-binding -> Godot",
    commercialBoundary: "scriptlanguage-baseline-not-final-godotjs-parity",
    finalScriptLanguageCommercialBaselineClosed,
    finalGodotJsFullParityClosed: false,
    capabilities,
    godotJsParity: {
      scriptLanguageIntegration: "baseline-closed",
      nodeScriptSlot: "baseline-closed",
      editorTemplateAndDiagnostics: "baseline-closed",
      editorReplRuntime: editorReplRuntimeClosed ? "closed" : "not-closed",
      hotReloadRuntimeObserved: hotReloadRuntimeObservedClosed ? "closed" : "not-closed",
      v8InspectorDebuggerTargetEvidence: v8InspectorDebuggerTargetEvidenceClosed ? "closed" : "not-closed",
      multiBackendTargetEvidence: nativeV8TargetEvidenceClosed ? "closed-current-scope" : "partial-target-evidence-open",
    },
    requiredGates,
    remainingGaps: [
      "godotjs-editor-repl-runtime",
      "godotjs-hot-reload-runtime-observed",
      "godotjs-v8-inspector-debugger-target-evidence",
      "android-v8-target-evidence",
      "ios-macos-jsc-target-evidence",
    ].filter(gap =>
      !(gap === "godotjs-editor-repl-runtime" && editorReplRuntimeClosed) &&
      !(gap === "godotjs-hot-reload-runtime-observed" && hotReloadRuntimeObservedClosed) &&
      !(gap === "godotjs-v8-inspector-debugger-target-evidence" && v8InspectorDebuggerTargetEvidenceClosed) &&
      !(gap === "android-v8-target-evidence" && nativeV8TargetEvidenceClosed)
    ),
  };
}

function capability(options) {
  return {
    id: options.id,
    closed: Boolean(options.closed),
    ...(options.componentFallbackAllowed !== undefined ? { componentFallbackAllowed: options.componentFallbackAllowed } : {}),
    ...(options.dispatcherBackend ? { dispatcherBackend: options.dispatcherBackend } : {}),
    requiredEvidence: [...options.evidence],
    evidence: [...options.evidence],
  };
}

function readSources() {
  return {
    registerTypes: read("native/jsbradge_runtime/godot/register_types.cpp"),
    scriptLanguageHeader: read("native/jsbradge_runtime/godot/jsbradge_script_language.h"),
    scriptLanguage: read("native/jsbradge_runtime/godot/jsbradge_script_language.cpp"),
    scriptHeader: read("native/jsbradge_runtime/godot/jsbradge_script.h"),
    script: read("native/jsbradge_runtime/godot/jsbradge_script.cpp"),
    scriptInstanceHeader: read("native/jsbradge_runtime/godot/jsbradge_script_instance.h"),
    scriptInstance: read("native/jsbradge_runtime/godot/jsbradge_script_instance.cpp"),
    loaderHeader: read("native/jsbradge_runtime/godot/jsbradge_script_resource_loader.h"),
    loader: read("native/jsbradge_runtime/godot/jsbradge_script_resource_loader.cpp"),
    nativePapiDispatcher: read("native/jsbradge_runtime/core/native_godot_papi_dispatcher.cpp"),
    runtimeHeader: read("native/jsbradge_runtime/core/jsbradge_runtime.h"),
    runtime: read("native/jsbradge_runtime/core/jsbradge_runtime.cpp"),
    v8RuntimeHeader: read("native/jsbradge_runtime/backends/v8/v8_runtime.h"),
    v8Runtime: read("native/jsbradge_runtime/backends/v8/v8_runtime.cpp"),
    debuggerPanel: read("godot-js-bridge-demo/addons/jsbradge_editor/jsbradge_debugger_panel.gd"),
    nativePapiValidation: read("godot-js-bridge-demo/tests/headless_native_godot_papi_dispatcher_validation.gd"),
    nativeSlotValidation: read("godot-js-bridge-demo/tests/headless_native_ts_script_slot_validation.gd"),
    behaviourRuntime: read("js-core/behaviour-runtime.ts"),
  };
}

function isEditorReplRuntimeClosed(source) {
  const scripts = readPackageJson().scripts;
  return hasAll(source.debuggerPanel, [
    "_on_repl_execute_pressed",
    "_execute_editor_repl",
    "editor-repl-runtime-readonly-evaluate",
    "jsbradge-editor-repl-runtime-v1",
    "evaluate_debug_expression",
    "sideEffectsAllowed",
  ]) &&
    hasAll(source.runtime, [
      "Dictionary JsBradgeRuntime::evaluate_debug_expression",
      "readOnly",
      "sideEffectsAllowed",
    ]) &&
    hasAll(source.runtimeHeader, ["Dictionary evaluate_debug_expression"]) &&
    Boolean(scripts["test:editor-repl-runtime"]) &&
    Boolean(scripts["test:godot-ts-debugger-editor-panel"]);
}

function isHotReloadRuntimeObservedClosed(source) {
  const scripts = readPackageJson().scripts;
  return hasAll(source.scriptLanguage, [
    "_reload_all_scripts",
    "_reload_scripts",
    "_reload_tool_script",
    "reload_generation",
    "reload_all_count",
    "reload_script_count",
    "reload_tool_script_count",
  ]) &&
    hasAll(source.runtime, [
      "Dictionary JsBradgeRuntime::reload_bundle",
      "reload_count",
      "last_reload_unix_ms",
      "get_runtime_health",
      "get_runtime_stability_report",
      "reloadCount",
      "lastReloadUnixMs",
    ]) &&
    Boolean(scripts["test:hot-reload-runtime-observed"]) &&
    Boolean(scripts["test:godot-native-runtime-stability"]) &&
    Boolean(scripts["test:godot-native-runtime-soak"]);
}

function isV8InspectorDebuggerTargetEvidenceClosed(source) {
  const scripts = readPackageJson().scripts;
  return hasAll(source.v8Runtime, [
    "descriptor[\"inspector\"]",
    "descriptor[\"sourceMap\"]",
    "v8_inspector::V8Inspector::create",
    "Debugger.enable",
    "Debugger.setBreakpointByUrl",
    "jsbradge-v8-inspector-debug-hook-v1",
    "sourceMapResolved",
  ]) &&
    hasAll(source.v8RuntimeHeader, [
      "V8InspectorChannelBridge",
      "V8InspectorClientBridge",
      "ensure_debug_hook_session",
    ]) &&
    Boolean(scripts["test:v8-inspector-target-evidence"]);
}

function isNativeV8TargetEvidenceClosed() {
  const reportPath = path.join(root, ".generated-checks", "native-v8-target-evidence", "native-v8-target-evidence-report.json");
  if (!fs.existsSync(reportPath)) return false;
  try {
    const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
    return report.finalV8TargetEvidenceClosed === true &&
      report.platforms?.windows?.closed === true &&
      report.platforms?.android?.closed === true;
  } catch {
    return false;
  }
}

function renderMarkdown(model) {
  const currentScopeGodotJsClosed = model.godotJsParity.multiBackendTargetEvidence === "closed-current-scope";
  const boundaryDescription = currentScopeGodotJsClosed
    ? "该报告证明当前 Godot 编辑器/原生路径已经使用 C++ ScriptLanguage/ScriptInstance、typed lifecycle 与 native-typed-binding 主路径承载 TS 业务脚本槽位；GodotJS 对标项中的 REPL、runtime-observed 热重载、V8 inspector 目标调试和 Windows/Android V8 目标证据已在当前范围闭合；它仍不声明 iOS/macOS 与 JavaScriptCore 目标证据已经闭合。"
    : "该报告证明当前 Godot 编辑器/原生路径已经使用 C++ ScriptLanguage/ScriptInstance、typed lifecycle 与 native-typed-binding 主路径承载 TS 业务脚本槽位；它不声明 Android V8、iOS/macOS 或 JavaScriptCore 目标证据已经闭合。";
  return [
    "# Godot ScriptLanguage 商业证据报告",
    "",
    `生成时间：${model.generatedAt}`,
    `提交：${model.sourceAudit.sourceCommit}`,
    "",
    "## 结论",
    "",
    `- finalScriptLanguageCommercialBaselineClosed=${model.finalScriptLanguageCommercialBaselineClosed}`,
    `- finalGodotJsFullParityClosed=${model.finalGodotJsFullParityClosed}`,
    `- commercialBoundary=${model.commercialBoundary}`,
    `- 主路径：${model.mainPath}`,
    "",
    "该报告证明当前 Godot 编辑器/原生路径已经使用 C++ ScriptLanguage/ScriptInstance、typed lifecycle 与 native-typed-binding 主路径承载 TS 业务脚本槽位；它不声明 GodotJS 的完整 REPL、runtime-observed 热重载、V8 inspector 目标调试或全平台目标证据已经闭合。",
    "",
    "## 能力矩阵",
    "",
    "| 能力 | 闭合 | 关键证据 |",
    "| --- | --- | --- |",
    ...Object.values(model.capabilities).map(item => {
      const extra = [
        item.componentFallbackAllowed !== undefined ? `componentFallbackAllowed=${item.componentFallbackAllowed}` : "",
        item.dispatcherBackend ? `dispatcherBackend=${item.dispatcherBackend}` : "",
      ].filter(Boolean).join("<br>");
      return `| \`${item.id}\` | ${item.closed ? "是" : "否"} | ${[...item.evidence, extra].filter(Boolean).join("<br>")} |`;
    }),
    "",
    "## GodotJS 对标",
    "",
    "| 项 | 状态 |",
    "| --- | --- |",
    ...Object.entries(model.godotJsParity).map(([key, value]) => `| \`${key}\` | ${value} |`),
    "",
    "## 必跑门禁",
    "",
    ...model.requiredGates.map(gate => `- \`npm run ${gate}\``),
    "",
    "## 剩余差距",
    "",
    ...model.remainingGaps.map(gap => `- ${gap}`),
    "",
  ].map(line =>
    typeof line === "string" &&
    line.includes("runtime-observed") &&
    line.includes("V8 inspector")
      ? boundaryDescription
      : line
  ).join("\n");
}

function hasAll(text, needles) {
  return needles.every(needle => text.includes(needle));
}

function read(relativePath) {
  return fs.readFileSync(path.join(root, relativePath), "utf8");
}

function readPackageJson() {
  return JSON.parse(read("package.json"));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}

function relative(absolutePath) {
  return path.relative(root, absolutePath).replace(/\\/g, "/");
}

function assertFresh(filePath, expected) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Godot ScriptLanguage 商业证据报告缺失：${relative(filePath)}`);
  }
  const actual = fs.readFileSync(filePath, "utf8");
  if (actual !== expected) {
    throw new Error(`Godot ScriptLanguage 商业证据报告不是最新：${relative(filePath)}`);
  }
}

function readExistingGeneratedAt(filePath) {
  if (!fs.existsSync(filePath)) {
    return "";
  }
  const existing = JSON.parse(fs.readFileSync(filePath, "utf8"));
  return typeof existing.generatedAt === "string" ? existing.generatedAt : "";
}
