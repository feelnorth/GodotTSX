"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const builder = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const prefix = ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/";
const inputs = [
  { path: prefix + "Inc/v8-version.h", sha256: "1".repeat(64) },
  { path: prefix + "Inc/v8.h", sha256: "2".repeat(64) },
  { path: prefix + "Lib/Win64/wee8.lib", sha256: "3".repeat(64) },
];
const runtimeProvenances = Array.from({ length: 4 }, () => ({ buildInputs: structuredClone(inputs) }));
const changedLibrary = structuredClone(inputs);
changedLibrary[2].sha256 = "f".repeat(64);
assert.throws(() => builder.assertSharedV8Dependencies(runtimeProvenances, changedLibrary), /Shared V8 dependency mismatch/);
assert.doesNotThrow(() => builder.assertSharedV8Dependencies(runtimeProvenances, inputs));
for (const mutate of [
  values => { values[1].sha256 = "e".repeat(64); },
  values => { values.pop(); },
  values => { values.push({ path: prefix + "Inc/unrecorded.h", sha256: "d".repeat(64) }); },
  values => { values.push({ ...values[0] }); },
]) {
  const current = structuredClone(inputs);
  mutate(current);
  assert.throws(() => builder.assertSharedV8Dependencies(runtimeProvenances, current));
}
const inconsistent = structuredClone(runtimeProvenances);
inconsistent[3].buildInputs[1].sha256 = "a".repeat(64);
assert.throws(() => builder.assertSharedV8Dependencies(inconsistent, inputs), /Shared V8 dependency mismatch/);
const fixture = fs.mkdtempSync(path.join(__dirname, "../.generated-checks/shared-v8-inventory-"));
try {
  fs.writeFileSync(path.join(fixture, "declared.cpp"), "// fixed input\n");
  fs.writeFileSync(path.join(fixture, "extra.cpp"), "// must not be blessed\n");
  assert.throws(() => builder.assertModuleInventory(fixture, ["declared.cpp"]), /Shared module inventory mismatch/);
  fs.unlinkSync(path.join(fixture, "extra.cpp"));
  assert.doesNotThrow(() => builder.assertModuleInventory(fixture, ["declared.cpp"]));
  fs.writeFileSync(path.join(fixture, "jsbradge-v8-build-settings.json"), "{}");
  assert.doesNotThrow(() => builder.assertModuleInventory(fixture, ["declared.cpp"]));
  assert.throws(() => builder.assertModuleInventory(fixture, ["declared.cpp", "missing.h"]), /Shared module inventory mismatch/);
  const dlls = Array.from({ length: 4 }, (_, index) => path.join(fixture, "runtime-" + index + ".dll"));
  for (const dll of dlls) {
    fs.writeFileSync(dll, "sealed-dll");
    fs.writeFileSync(dll + ".provenance.json", JSON.stringify({ artifactSha256: crypto.createHash("sha256").update("sealed-dll").digest("hex") }));
  }
  const seals = builder.captureRuntimeSeals(dlls);
  assert.equal(seals.length, 8);
  assert.doesNotThrow(() => builder.assertFileSeals(seals));
  fs.writeFileSync(dlls[3], "changed-dll");
  assert.throws(() => builder.assertFileSeals(seals), /Preserved artifact changed/);
  assert.throws(() => builder.captureRuntimeSeals(dlls), /Runtime DLL does not match provenance/);
  fs.writeFileSync(dlls[3], "sealed-dll");
  fs.appendFileSync(dlls[0] + ".provenance.json", " ");
  assert.throws(() => builder.assertFileSeals(seals), /Preserved artifact changed/);
} finally {
  assert.ok(path.resolve(fixture).startsWith(path.resolve(__dirname, "../.generated-checks") + path.sep));
  fs.rmSync(fixture, { recursive: true, force: true });
}
console.log("Shared V8 exact dependency seals regression passed (no build or timing).");
