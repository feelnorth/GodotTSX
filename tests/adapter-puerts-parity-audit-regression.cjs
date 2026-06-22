const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const auditPath = path.join(repoRoot, "docs/project/adapter-puerts-parity-audit.md");
const packageJson = JSON.parse(fs.readFileSync(path.join(repoRoot, "package.json"), "utf8"));
const audit = fs.readFileSync(auditPath, "utf8");

assert.match(
  packageJson.scripts["test:adapter-puerts-parity-audit"],
  /adapter-puerts-parity-source-guard-regression\.cjs/,
  "adapter Puerts parity gate must include source-level guards against host-side business input bypass.",
);

for (const text of [
  "微信、抖音、Windows、Android 范围内已经形成可验证的 Puerts-style 商业基线",
  "商业路径禁止 `context.input`",
  "Godot Input facade",
  "callGetMouseButtonDown",
  "callGetMouseButtonUp",
  "callGetMousePosition",
  "callGetTouchCount",
  "callGetTouchPosition",
  "callGetTouchPositions",
  "callGetKeyDown",
  "callGetKeyUp",
  "callIsKeyPressed",
  "callIsPhysicalKeyPressed",
  "微信、抖音、Windows、Android 当前商业基线",
  "iOS/macOS",
  "QuickJS-ng",
  "Windows V8 与 Android V8 目标证据已闭合",
  "可以声明 V8 为当前范围商业可选后端聚合闭合",
  "JavaScriptCore 仍需 iOS/macOS 目标证据",
  "NativeJsRuntimeBackend",
  "JsBradgeScriptLanguage",
  "native-typed-binding",
  "web-wasm-typed-abi",
]) {
  assert.ok(audit.includes(text), `adapter Puerts parity audit must include current commercial wording: ${text}`);
}

for (const text of [
  "当前 JsBradge 不是严格 Puerts 对齐的商业级闭环",
  "InputApi 只含",
  "未对齐，不可接受",
  "wx/tt.onTouch* -> GodotJsBehaviourHost -> context.input",
  "dispatchGodotJsBehaviourEvent(\"wechat.touch_*\")",
  "V8/JSC 是扩展设计",
  "不能宣称 V8/JSC 已完成",
  "未重新编译 Godot 编辑器源码实现完整 ScriptLanguage",
  "插件 + GDExtension/runtime scaffold + 资源挂载链路",
  "直接调用 `GodotJsBehaviourHost.dispatchEvent({ type: \"wechat.touch_start\" })`",
  "Android V8 当前缺少标准 `input/android.json`",
  "补齐前不能声明 V8 为当前范围商业可选后端聚合闭合",
  "web-wasm-cpp",
]) {
  assert.ok(!audit.includes(text), `adapter Puerts parity audit must not keep stale wording: ${text}`);
}

console.log("Adapter Puerts parity audit regression passed.");
