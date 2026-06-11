import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  GodotBridgeHost,
  createBridgeCommand,
  createGodotApiClient,
  createGodotPapiRuntime,
  validateBridgeCommand,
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
const legacyPapiRuntimePath = path.join(sourceRoot, "puerts-style-runtime.ts");
const distLegacyPapiRuntimeJsPath = path.join(distRoot, "puerts-style-runtime.js");
const distLegacyPapiRuntimeTypesPath = path.join(distRoot, "puerts-style-runtime.d.ts");
const godotPapiRuntimePath = path.join(sourceRoot, "godot-papi-runtime.ts");
const distGodotPapiRuntimeJsPath = path.join(distRoot, "godot-papi-runtime.js");
const distGodotPapiRuntimeTypesPath = path.join(distRoot, "godot-papi-runtime.d.ts");

assert.equal(fs.existsSync(demoRuntimePath), false, "js-core must not expose a demo-runtime entry in the commercial SDK surface.");
assert.equal(fs.existsSync(distDemoRuntimeJsPath), false, "dist/js-core must not publish demo-runtime.js.");
assert.equal(fs.existsSync(distDemoRuntimeTypesPath), false, "dist/js-core must not publish demo-runtime.d.ts.");
assert.equal(fs.existsSync(commercialRuntimePath), false, "js-core must not keep the retired commercial-runtime placeholder.");
assert.equal(fs.existsSync(distCommercialRuntimeJsPath), false, "dist/js-core must not publish commercial-runtime.js.");
assert.equal(fs.existsSync(distCommercialRuntimeTypesPath), false, "dist/js-core must not publish commercial-runtime.d.ts.");
assert.equal(fs.existsSync(legacyPapiRuntimePath), false, "js-core must publish the PAPI runtime under a product-owned name.");
assert.equal(fs.existsSync(distLegacyPapiRuntimeJsPath), false, "dist/js-core must not publish puerts-style-runtime.js.");
assert.equal(fs.existsSync(distLegacyPapiRuntimeTypesPath), false, "dist/js-core must not publish puerts-style-runtime.d.ts.");
assert.equal(fs.existsSync(godotPapiRuntimePath), true, "js-core must publish godot-papi-runtime.ts.");
assert.equal(fs.existsSync(distGodotPapiRuntimeJsPath), true, "dist/js-core must publish godot-papi-runtime.js.");
assert.equal(fs.existsSync(distGodotPapiRuntimeTypesPath), true, "dist/js-core must publish godot-papi-runtime.d.ts.");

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

const sent = [];
const host = new GodotBridgeHost({
  send(command) {
    sent.push(command);
    const { op, params } = command.payload;
    if (op === "papi.node.get") {
      return { ok: true, commandId: command.id, value: { __godotType: "ObjectRef", handle: params.handle, className: "Node" } };
    }
    if (op === "papi.object.call") {
      return { ok: true, commandId: command.id, value: null };
    }
    return { ok: false, commandId: command.id, error: `unsupported op: ${op}` };
  },
});

const runtime = createGodotPapiRuntime(createGodotApiClient(host));
runtime.defineClass({
  className: "Node",
  kind: "node",
  methods: [{ name: "queueFree", godotName: "queue_free" }],
});
const rootNode = await runtime.getNode("/root/Main");
await rootNode.callMethod("queueFree");
assert.equal(host.pendingCount(), 0);
assert.deepEqual(
  sent.map(command => command.payload.op),
  ["papi.node.get", "papi.object.call"],
);

assert.deepEqual(validateBridgeCommand({ id: "", type: "api_call", payload: { op: "papi.object.call", params: {} } }), [
  "command.id is required",
]);
assert.deepEqual(validateBridgeCommand(createBridgeCommand("api_call", { op: "papi.object.call", params: {} })), []);

const bannedSourcePatterns = [
  /from\s+["']node:/,
  /from\s+["']fs["']/,
  /from\s+["']path["']/,
  /\bwindow\b/,
  /\bdocument\b/,
  /\blocalStorage\b/,
  /\bprocess\b/,
  /from\s+["']godot["']/,
  /import\s+["']godot["']/,
  /GodotJS/i,
  /puerts-style-runtime/,
  /\bDemoRuntime\b/,
  /createDemoRuntime/,
];
const bannedRuntimeDependencyPatterns = [
  /\bV8::/,
  /from\s+["'][^"']*v8[^"']*["']/i,
  /import\s+["'][^"']*v8[^"']*["']/i,
];

for (const file of walkFiles(sourceRoot)) {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  const text = fs.readFileSync(file, "utf8");
  const scanText = text.replace(/GodotJsBehaviour/gu, "GodotBehaviour");
  for (const pattern of bannedSourcePatterns) {
    assert.ok(!pattern.test(scanText), `Banned runtime dependency ${pattern} found in ${relative}`);
  }
  for (const pattern of bannedRuntimeDependencyPatterns) {
    assert.ok(!pattern.test(scanText), `Banned JS engine dependency ${pattern} found in ${relative}`);
  }
}

console.log("JS core regression passed.");
