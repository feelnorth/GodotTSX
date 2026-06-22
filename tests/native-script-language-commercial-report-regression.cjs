#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const packageJson = readJson("package.json");
const generator = path.join(root, "tools", "native-script-language-commercial-report", "generate-report.cjs");
const reportPath = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.json";
const markdownPath = ".generated-checks/native-script-language-commercial/native-script-language-commercial-report.md";
const boundaryPath = "docs/project/commercial-acceptance-boundary.json";
const boundaryMarkdownPath = "docs/project/commercial-acceptance-boundary.md";

assert.equal(
  packageJson.scripts["generate:native-script-language-commercial-report"],
  "node tools/native-script-language-commercial-report/generate-report.cjs",
);
assert.equal(
  packageJson.scripts["test:native-script-language-commercial-report"],
  "node tools/native-script-language-commercial-report/generate-report.cjs && node tools/native-script-language-commercial-report/generate-report.cjs --check && node tests/native-script-language-commercial-report-regression.cjs",
);
assert.match(
  packageJson.scripts["test:godot-ts-commercial-dev-workflow"],
  /npm run test:native-script-language-commercial-report/,
  "Godot TS commercial workflow must include the ScriptLanguage commercial report gate.",
);
assert.match(
  packageJson.scripts["test:commercial"],
  /npm run test:native-script-language-commercial-report/,
  "Commercial gate must include the ScriptLanguage commercial report gate.",
);
assert.ok(fs.existsSync(generator), "ScriptLanguage commercial report generator must exist.");

const result = childProcess.spawnSync(process.execPath, [generator], {
  cwd: root,
  encoding: "utf8",
});
if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);
if (result.error) throw result.error;
assert.equal(result.status, 0, result.stderr || result.stdout);

const checkResult = childProcess.spawnSync(process.execPath, [generator, "--check"], {
  cwd: root,
  encoding: "utf8",
});
if (checkResult.stdout) process.stdout.write(checkResult.stdout);
if (checkResult.stderr) process.stderr.write(checkResult.stderr);
if (checkResult.error) throw checkResult.error;
assert.equal(checkResult.status, 0, checkResult.stderr || checkResult.stdout);

assert.ok(fs.existsSync(path.join(root, reportPath)), "ScriptLanguage commercial JSON report must exist.");
assert.ok(fs.existsSync(path.join(root, markdownPath)), "ScriptLanguage commercial Markdown report must exist.");

const report = readJson(reportPath);
const nativeV8TargetEvidence = readJson(".generated-checks/native-v8-target-evidence/native-v8-target-evidence-report.json");
const nativeV8TargetEvidenceClosed = nativeV8TargetEvidence.finalV8TargetEvidenceClosed === true;
const expectedRemainingGaps = [
  ...(nativeV8TargetEvidenceClosed ? [] : ["android-v8-target-evidence"]),
  "ios-macos-jsc-target-evidence",
];
assert.equal(report.schemaVersion, 1);
assert.equal(report.generatedBy, "tools/native-script-language-commercial-report/generate-report.cjs");
assert.equal(report.sourceAudit.sourceCommit, gitHead());
assert.equal(report.finalScriptLanguageCommercialBaselineClosed, true);
assert.equal(report.finalGodotJsFullParityClosed, false);
assert.equal(report.commercialBoundary, "scriptlanguage-baseline-not-final-godotjs-parity");
assert.equal(
  report.mainPath,
  "TS -> C++ ScriptLanguage/ScriptInstance -> Native JS Runtime -> native-typed-binding -> Godot",
);
assert.deepEqual(report.remainingGaps, expectedRemainingGaps);

assertCapability(report, "scriptLanguageRegistration", {
  closed: true,
  requiredEvidence: [
    "JsBradgeScriptLanguage",
    "Engine::register_script_language",
    "ClassDB::register_class<JsBradgeScriptLanguage>",
  ],
});
assertCapability(report, "scriptResourceSlot", {
  closed: true,
  componentFallbackAllowed: false,
  requiredEvidence: [
    "JsBradgeScript",
    "JsBradgeScriptResourceLoader",
    "scripted_node.get_script()",
    "native_script_slot_must_not_use_js_script_component",
  ],
});
assertCapability(report, "scriptInstanceLifecycle", {
  closed: true,
  requiredEvidence: [
    "JsBradgeScriptInstance",
    "JsBradgeLifecycleMethodId",
    "dispatch_typed_lifecycle",
    "call_typed_lifecycle",
    "dispatchTypedLifecycle",
  ],
});
assertCapability(report, "nativeTypedBindingMainPath", {
  closed: true,
  dispatcherBackend: "native-typed-binding",
  requiredEvidence: [
    "typed.object.call",
    "typed.object.set",
    "typed.input.call",
    "test:native-typed-binding-runtime",
  ],
});
assertCapability(report, "editorToolingBaseline", {
  closed: true,
  requiredEvidence: [
    "make_editor_template",
    "test:godot-jsbradge-script-template",
    "test:native-script-source-navigation",
    "test:native-script-language-commercial-depth",
  ],
});

assert.equal(report.godotJsParity.scriptLanguageIntegration, "baseline-closed");
assert.equal(report.godotJsParity.nodeScriptSlot, "baseline-closed");
assert.equal(report.godotJsParity.editorTemplateAndDiagnostics, "baseline-closed");
assert.equal(report.godotJsParity.editorReplRuntime, "closed");
assert.equal(report.godotJsParity.hotReloadRuntimeObserved, "closed");
assert.equal(report.godotJsParity.v8InspectorDebuggerTargetEvidence, "closed");
assert.equal(
  report.godotJsParity.multiBackendTargetEvidence,
  nativeV8TargetEvidenceClosed ? "closed-current-scope" : "partial-target-evidence-open",
);

for (const gate of [
  "test:native-script-language-scaffold",
  "test:native-script-language-commercial-depth",
  "test:godot-jsbradge-script-template",
  "test:godot-native-ts-script-slot",
  "test:collect-godot-script-slot-resources",
  "test:scriptlanguage-typed-lifecycle",
  "test:native-typed-binding-runtime",
  "test:native-typed-binding-performance-report",
]) {
  assert.ok(report.requiredGates.includes(gate), `report must require ${gate}`);
}

const markdown = fs.readFileSync(path.join(root, markdownPath), "utf8");
assert.match(markdown, /# Godot ScriptLanguage 商业证据报告/);
assert.match(markdown, /JsBradgeScriptLanguage/);
assert.match(markdown, /componentFallbackAllowed=false/);
assert.match(markdown, /dispatcherBackend=native-typed-binding/);
assert.match(markdown, /GodotJS 对标/);
assert.match(markdown, /finalGodotJsFullParityClosed=false/);
assert.doesNotMatch(markdown, /Native Godot PAPI Dispatcher/);
assert.doesNotMatch(markdown, /MVP|demo|placeholder|stub/i);

const boundary = readJson(boundaryPath);
assert.equal(boundary.sourceEvidence.nativeScriptLanguageCommercialReport.report, reportPath);
assert.equal(boundary.sourceEvidence.nativeScriptLanguageCommercialReport.markdown, markdownPath);
assert.equal(boundary.sourceEvidence.nativeScriptLanguageCommercialReport.gate, "test:native-script-language-commercial-report");
assert.ok(
  boundary.automaticGates.some(item =>
    item.script === "test:native-script-language-commercial-report" &&
    String(item.evidence || "").includes("ScriptLanguage 商业证据报告") &&
    String(item.evidence || "").includes("componentFallbackAllowed=false") &&
    String(item.evidence || "").includes("dispatcherBackend=native-typed-binding")
  ),
  "commercial boundary must disclose the ScriptLanguage commercial report gate.",
);
const boundaryMarkdown = fs.readFileSync(path.join(root, boundaryMarkdownPath), "utf8");
assert.match(boundaryMarkdown, /native-script-language-commercial-report\.json/);
assert.match(boundaryMarkdown, /npm run test:native-script-language-commercial-report/);
assert.match(boundaryMarkdown, /ScriptLanguage 商业证据报告/);

console.log("Native ScriptLanguage commercial report regression passed.");

function assertCapability(report, id, expected) {
  const item = report.capabilities[id];
  assert.ok(item, `report must include capability ${id}`);
  for (const [key, value] of Object.entries(expected)) {
    if (Array.isArray(value)) {
      for (const required of value) {
        assert.ok(
          item.requiredEvidence.includes(required) || item.evidence.includes(required),
          `${id} must include evidence ${required}`,
        );
      }
    } else {
      assert.equal(item[key], value, `${id}.${key}`);
    }
  }
}

function readJson(relativePath) {
  return JSON.parse(fs.readFileSync(path.join(root, relativePath), "utf8"));
}

function gitHead() {
  const result = childProcess.spawnSync("git", ["rev-parse", "HEAD"], {
    cwd: root,
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return result.stdout.trim();
}
