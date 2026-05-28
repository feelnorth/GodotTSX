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
  /\bV8\b/i,
];

for (const file of walkFiles(sourceRoot)) {
  const relative = path.relative(root, file).replace(/\\/g, "/");
  const text = fs.readFileSync(file, "utf8");
  const scanText = text.replace(/GodotJsBehaviour/gu, "GodotBehaviour");
  for (const pattern of bannedSourcePatterns) {
    assert.ok(!pattern.test(scanText), `Banned runtime dependency ${pattern} found in ${relative}`);
  }
}

console.log("JS core regression passed.");
