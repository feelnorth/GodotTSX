import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const root = path.resolve(__dirname, "..");
const fixture = path.join(root, ".generated-checks", "bad-extension-api.json");
const output = path.join(root, ".generated-checks", "bad.generated.ts");
const exposure = path.join(root, ".generated-checks", "bad.exposure.json");

fs.mkdirSync(path.dirname(fixture), { recursive: true });
fs.writeFileSync(fixture, JSON.stringify({ classes: [{ name: "Bad Node", methods: "wrong" }] }), "utf8");
fs.writeFileSync(exposure, JSON.stringify({ classes: ["Bad Node"] }), "utf8");

const result = spawnSync(process.execPath, [
  path.join(root, "tools/generate-godot-api/generate-godot-api.cjs"),
  fixture,
  output,
  exposure,
], { encoding: "utf8" });

assert.notEqual(result.status, 0);
assert.match(result.stderr, /godot_api_generator_error/);
assert.match(result.stderr, /Bad Node/);
assert.match(result.stderr, /methods/);

console.log("Godot API generator error regression passed.");
