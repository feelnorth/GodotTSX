const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const generatorPath = "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs";
const apiFixturePath = "api-fixtures/godot-typed-binding.sample.json";
const outputDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings");
const exposurePath = "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json";

fs.rmSync(outputDir, { recursive: true, force: true });

const result = spawnSync(
  process.execPath,
  [generatorPath, apiFixturePath, outputDir, exposurePath],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
);

assert.equal(
  result.status,
  0,
  `Generator exited with ${result.status}.
stdout:
${result.stdout}
stderr:
${result.stderr}`
);

const readGenerated = (fileName) => fs.readFileSync(path.join(outputDir, fileName), "utf8");

const typedIds = readGenerated("godot.typed.ids.ts");
const headerIds = readGenerated("godot_typed_binding_ids.h");
const cppBindings = readGenerated("godot_typed_bindings.cpp");
const facade = readGenerated("godot.typed.generated.ts");
const manifest = JSON.parse(readGenerated("godot-typed-abi.manifest.json"));
const report = JSON.parse(readGenerated("godot-typed-binding-report.json"));

assert.match(typedIds, /export const GODOT_TYPED_CLASS_IDS/);
assert.match(typedIds, /RigidBody3D:\s*1003/);
assert.match(headerIds, /JSB_CLASS_RIGIDBODY3D\s*=\s*1003/);
assert.match(cppBindings, /jsb_typed_call_RigidBody3D_apply_central_impulse/);
assert.match(cppBindings, /ptrcall/);
assert.doesNotMatch(cppBindings, /callv/);
assert.match(facade, /applyCentralImpulse\(impulse:\s*Vector3\):\s*void/);
assert.equal(manifest.schemaVersion, 1);
assert.equal(
  manifest.classes.RigidBody3D.methods.apply_central_impulse.methodId,
  3001
);
assert.equal(report.generatedClasses, 4);
assert.equal(report.failClosed, true);

console.log("Godot typed binding generator regression passed.");
