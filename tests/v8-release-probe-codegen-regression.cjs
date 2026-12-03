#!/usr/bin/env node
"use strict";
// Regression: disabled diagnostics must not emit release code references.
// This consumes actual compiler output, not source spelling or mock counters.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const input = process.argv[2];
assert.ok(input, "usage: node tests/v8-release-probe-codegen-regression.cjs <COFF audit.json>");
const report = JSON.parse(fs.readFileSync(input, "utf8"));
assert.equal(report.timingCollected, false);
assert.equal(report.runtimeLaunched, false);
for (const profile of ["v8-speed", "v8-speed-test-probes"]) {
  const artifact = report.artifacts.find(a => a.profile === profile);
  assert.match(artifact?.sha256 ?? "", /^[a-f0-9]{64}$/u);
}
const failures = [];
for (const name of ["note_generated_method_dispatch", "note_generated_property_dispatch"]) {
  for (const profile of ["v8-speed", "v8-speed-test-probes"]) {
    const matches = symbol => symbol.startsWith("?" + name + "@");
    assert.ok(report.references.some(r => r.profile === profile && matches(r.target)), `${name}: production statistics must remain reachable in ${profile}`);
    const definitions = report.definitions.filter(d => d.profile === profile && matches(d.symbol));
    assert.ok(definitions.length > 0, `${name}: production statistics definition missing`);
    assert.ok(definitions.every(d => d.bytes > 3 && !["c3", "c20000"].includes(d.codeHex)), `${name}: production statistics must not be erased`);
  }
}
for (const name of ["note_v8_method_plan_build", "note_v8_method_plan_dispatch", "note_node_token_validation_after_callback"]) {
  const matches = symbol => symbol.startsWith("?" + name + "@");
  const release = report.references.filter(r => r.profile === "v8-speed" && matches(r.target));
  if (release.length) failures.push(`${name}: ${release.length} release code references to disabled diagnostics`);
  const probes = report.references.filter(r => r.profile === "v8-speed-test-probes" && matches(r.target));
  assert.ok(probes.length > 0, `${name}: probes must still call real instrumentation`);
  const definitions = report.definitions.filter(d => d.profile === "v8-speed-test-probes" && matches(d.symbol));
  assert.ok(definitions.length > 0, `${name}: probes definition missing`);
  for (const definition of definitions) {
    assert.ok(definition.bytes > 3, `${name}: probes implementation unexpectedly empty`);
    assert.ok(!["c3", "c20000"].includes(definition.codeHex), `${name}: probes must not be just RET`);
  }
}
assert.equal(failures.length, 0, failures.join("\n"));
console.log("v8-release-probe-codegen-regression: passed (release diagnostic references erased; probes retained; no timing)");
