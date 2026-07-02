const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const repoRoot = path.resolve(__dirname, "..");
const generatorPath = "tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs";
const apiFixturePath = "api-fixtures/godot-extension-api.sample.json";
const outputDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings");
const negativeDir = path.join(repoRoot, ".generated-checks/godot-typed-bindings-negative");
const exposurePath = "tools/generate-godot-typed-bindings/commercial-typed-api.exposure.json";
const generatedFileNames = [
  "godot.typed.ids.ts",
  "godot.typed.generated.ts",
  "godot_typed_binding_ids.h",
  "godot_typed_bindings.h",
  "godot_typed_bindings.cpp",
  "godot-typed-abi.manifest.json",
  "godot-typed-binding-report.json",
];

fs.rmSync(outputDir, { recursive: true, force: true });
fs.rmSync(negativeDir, { recursive: true, force: true });
fs.mkdirSync(negativeDir, { recursive: true });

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
assert.match(cppBindings, /target->apply_central_impulse\(impulse\)/);
assert.doesNotMatch(cppBindings, /Vector3\s+target;\s*[\s\S]*?target->look_at\(target\)/);
assert.match(cppBindings, /Node \*typed_ret = Object::cast_to<Node>\(ret\)/);
assert.match(cppBindings, /target->set_position\(arg0_value\)/);
assert.match(cppBindings, /target->add_child\(node\)/);
assert.match(cppBindings, /target->load\(path,\s*typeHint\)/);
assert.match(cppBindings, /target->instantiate\(\)/);
assert.doesNotMatch(cppBindings, /\bundefined\b/);
assert.doesNotMatch(cppBindings, /ClassDB::get_method/);
assert.doesNotMatch(cppBindings, /MethodBind/);
assert.match(cppBindings, /callv/);
assert.match(facade, /applyCentralImpulse\(impulse:\s*Vector3\):\s*void/);
assert.match(facade, /get position\(\):\s*Vector2/);
assert.match(facade, /get color\(\):\s*Color/);
assert.equal(manifest.schemaVersion, 1);
assert.ok(manifest.typedFastPathMembers.includes("RigidBody3D.apply_central_impulse"));
assert.ok(manifest.variantSlowPathMembers.includes("ProjectSettings.get_setting"));
assert.equal(
  manifest.classes.RigidBody3D.methods.apply_central_impulse.methodId,
  3001
);
assert.equal(manifest.classes.Button.signals.pressed.path, "typed-fast-path");
assert.equal(manifest.classes.ProjectSettings.methods.get_setting.path, "variant-slow-path");
assert.ok(report.generatedClasses >= 28);
assert.ok(report.generatedMethods >= 35);
assert.ok(report.generatedProperties >= 25);
assert.ok(report.generatedSignals >= 8);
assert.ok(report.typedFastPathMembers > report.variantSlowPathMembers);
assert.ok(report.variantSlowPathMembers >= 1);
assert.equal(report.failClosed, true);

const stableTimestamp = new Date("2026-01-01T00:00:00.000Z");
for (const fileName of generatedFileNames) {
  fs.utimesSync(path.join(outputDir, fileName), stableTimestamp, stableTimestamp);
}
const secondResult = spawnSync(
  process.execPath,
  [generatorPath, apiFixturePath, outputDir, exposurePath],
  {
    cwd: repoRoot,
    encoding: "utf8",
  }
);

assert.equal(
  secondResult.status,
  0,
  `Second generator run exited with ${secondResult.status}.
stdout:
${secondResult.stdout}
stderr:
${secondResult.stderr}`
);

for (const fileName of generatedFileNames) {
  const stat = fs.statSync(path.join(outputDir, fileName));
  assert.equal(
    Math.trunc(stat.mtimeMs),
    stableTimestamp.getTime(),
    `Generator must preserve mtime for unchanged generated output: ${fileName}`
  );
}

const sampleApi = JSON.parse(fs.readFileSync(path.join(repoRoot, apiFixturePath), "utf8"));
const sampleExposure = JSON.parse(fs.readFileSync(path.join(repoRoot, exposurePath), "utf8"));

function runGeneratorNegative(name, api, exposureContent) {
  const caseDir = path.join(negativeDir, name);
  const caseOutputDir = path.join(caseDir, "out");
  const caseApiPath = path.join(caseDir, "api.json");
  const caseExposurePath = path.join(caseDir, "exposure.json");
  fs.mkdirSync(caseDir, { recursive: true });
  fs.writeFileSync(caseApiPath, JSON.stringify(api, null, 2), "utf8");
  fs.writeFileSync(
    caseExposurePath,
    typeof exposureContent === "string" ? exposureContent : JSON.stringify(exposureContent, null, 2),
    "utf8"
  );

  const negativeResult = spawnSync(
    process.execPath,
    [generatorPath, caseApiPath, caseOutputDir, caseExposurePath],
    {
      cwd: repoRoot,
      encoding: "utf8",
    }
  );

  assert.notEqual(
    negativeResult.status,
    0,
    `Expected ${name} to fail.
stdout:
${negativeResult.stdout}
stderr:
${negativeResult.stderr}`
  );
  return {
    message: `${negativeResult.stdout}\n${negativeResult.stderr}`,
    exposurePath: caseExposurePath,
  };
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.classIds.RigidBody3D;
  const { message } = runGeneratorNegative("missing-class-id", sampleApi, exposure);
  assert.match(message, /classIds/);
  assert.match(message, /RigidBody3D/);
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.methodIds;
  const { message } = runGeneratorNegative("missing-method-ids", sampleApi, exposure);
  assert.match(message, /methodIds/);
}

{
  const exposure = JSON.parse(JSON.stringify(sampleExposure));
  delete exposure.propertyIds;
  const { message } = runGeneratorNegative("missing-property-ids", sampleApi, exposure);
  assert.match(message, /propertyIds/);
}

{
  const api = JSON.parse(JSON.stringify(sampleApi));
  const rigidBody = api.classes.find((cls) => cls.name === "RigidBody3D");
  rigidBody.methods.push({
    name: "apply_central_impulse",
    return_value: { type: "void" },
    arguments: [],
  });
  const { message } = runGeneratorNegative("overloaded-method", api, sampleExposure);
  assert.match(message, /overloaded method/);
}

{
  const { message, exposurePath: malformedExposurePath } = runGeneratorNegative(
    "malformed-exposure-json",
    sampleApi,
    "{"
  );
  assert.match(message, /exposure/);
  assert.match(message, new RegExp(malformedExposurePath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
}

console.log("Godot typed binding generator regression passed.");
