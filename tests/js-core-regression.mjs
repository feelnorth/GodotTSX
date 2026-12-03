import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GODOT_TYPED_CLASS_IDS,
  GODOT_TYPED_METHOD_IDS,
  GodotTypedApi,
  RigidBody3D,
  Vector3,
  createMemoryTypedBindingBridge,
} from "../dist/js-core/index.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const sourceRoot = path.join(root, "js-core");
const distRoot = path.join(root, "dist", "js-core");
const demoRuntimePath = path.join(sourceRoot, "demo-runtime.ts");
const distDemoRuntimeJsPath = path.join(distRoot, "demo-runtime.js");
const distDemoRuntimeTypesPath = path.join(distRoot, "demo-runtime.d.ts");
const commercialRuntimePath = path.join(sourceRoot, "commercial-runtime.ts");
const distCommercialRuntimeJsPath = path.join(distRoot, "commercial-runtime.js");
const distCommercialRuntimeTypesPath = path.join(distRoot, "commercial-runtime.d.ts");
const indexSource = fs.readFileSync(path.join(sourceRoot, "index.ts"), "utf8");
const distIndexJs = fs.readFileSync(path.join(distRoot, "index.js"), "utf8");
const distIndexTypes = fs.readFileSync(path.join(distRoot, "index.d.ts"), "utf8");
const nativeContainersBytes = fs.readFileSync(path.join(sourceRoot, "godot-native-containers.ts"));
const nativeContainersSource = new TextDecoder("utf-8", { fatal: true }).decode(nativeContainersBytes);

assert.doesNotMatch(nativeContainersSource, /\uFFFD|(?:Ã.|Â.|â€|ðŸ|锟斤拷)/u);
for (const expectedChinese of [
  "的原生 prototype descriptor 无效。",
  "缺少可信的原生",
  "当前运行时未安装 Godot 原生容器 backend，无法构造",
  "原生初始化方法",
]) {
  assert.ok(nativeContainersSource.includes(expectedChinese), `Missing exact UTF-8 diagnostic: ${expectedChinese}`);
}

assert.equal(fs.existsSync(demoRuntimePath), false, "js-core must not expose a demo-runtime entry in the commercial SDK surface.");
assert.equal(fs.existsSync(distDemoRuntimeJsPath), false, "dist/js-core must not publish demo-runtime.js.");
assert.equal(fs.existsSync(distDemoRuntimeTypesPath), false, "dist/js-core must not publish demo-runtime.d.ts.");
assert.equal(fs.existsSync(commercialRuntimePath), false, "js-core must not keep the retired commercial-runtime placeholder.");
assert.equal(fs.existsSync(distCommercialRuntimeJsPath), false, "dist/js-core must not publish commercial-runtime.js.");
assert.equal(fs.existsSync(distCommercialRuntimeTypesPath), false, "dist/js-core must not publish commercial-runtime.d.ts.");

for (const text of [indexSource, distIndexJs, distIndexTypes]) {
  assert.doesNotMatch(text, /bridge-(protocol|host)\.js/);
  assert.doesNotMatch(text, /godot-api\.js/);
  assert.doesNotMatch(text, /platform\.js/);
  assert.doesNotMatch(text, /["']\.\/runtime\.js["']/);
  assert.match(text, /godot-typed-api\.js/);
  assert.match(text, /generated\/godot\.typed\.generated\.js/);
  assert.match(text, /behaviour-runtime\.js/);
}

function walkFiles(dir) {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else {
      files.push(fullPath);
    }
  }
  return files;
}

const bannedDefaultEntryPatterns = [
  /GodotBridgeHost/,
  /GodotApiClient/,
  /GodotCommercialApi/,
  /GeneratedGodotApi/,
];

for (const pattern of bannedDefaultEntryPatterns) {
  assert.ok(!pattern.test(indexSource), `Default SDK entry must not contain ${pattern}.`);
  assert.ok(!pattern.test(distIndexJs), `Built default SDK entry must not contain ${pattern}.`);
  assert.ok(!pattern.test(distIndexTypes), `Default SDK types must not contain ${pattern}.`);
}

const bannedRuntimeDependencyPatterns = [
  /from\s+["']node:/,
  /from\s+["']fs["']/,
  /from\s+["']path["']/,
  /\bwindow\b/,
  /\bdocument\b/,
  /\blocalStorage\b/,
  /\bprocess\b/,
  /from\s+["']godot["']/,
  /import\s+["']godot["']/,
  /\bGodotJS\b/,
  /\bDemoRuntime\b/,
  /createDemoRuntime/,
];
const generatedApiIdentifierPatterns = new Set([
  bannedRuntimeDependencyPatterns[3],
  bannedRuntimeDependencyPatterns[4],
  bannedRuntimeDependencyPatterns[5],
  bannedRuntimeDependencyPatterns[6],
]);
const bannedEngineDependencyPatterns = [
  /\bV8::/,
  /from\s+["'][^"']*v8[^"']*["']/i,
  /import\s+["'][^"']*v8[^"']*["']/i,
];

for (const file of walkFiles(sourceRoot)) {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  const text = fs.readFileSync(file, "utf8");
  const scanText = text.replace(/GodotJsBehaviour/gu, "GodotBehaviour");
  const isGeneratedApi = relative.startsWith("js-core/generated/");
  for (const pattern of bannedRuntimeDependencyPatterns) {
    if (isGeneratedApi && generatedApiIdentifierPatterns.has(pattern)) {
      continue;
    }
    assert.ok(!pattern.test(scanText), `Banned runtime dependency ${pattern} found in ${relative}`);
  }
  for (const pattern of bannedEngineDependencyPatterns) {
    assert.ok(!pattern.test(scanText), `Banned JS engine dependency ${pattern} found in ${relative}`);
  }
}

const bridge = createMemoryTypedBindingBridge();
const api = new GodotTypedApi(bridge);
const nativeBall = bridge.constructObject(GODOT_TYPED_CLASS_IDS.RigidBody3D, "RigidBody3D");
const ball = api.wrapObject(RigidBody3D, nativeBall);
const impulse = new Vector3(0, 9, -14);

ball.applyCentralImpulse(impulse);

assert.deepEqual(bridge.calls, [
  {
    classId: GODOT_TYPED_CLASS_IDS.RigidBody3D,
    methodId: GODOT_TYPED_METHOD_IDS["RigidBody3D.apply_central_impulse"],
    args: [impulse],
  },
]);

console.log("JS core regression passed.");
