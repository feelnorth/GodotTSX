"use strict";

const assert = require("node:assert/strict");
const api = require("../godot-js-bridge-demo/extension_api.json");
const evidence = require("../tools/generate-godot-typed-bindings/fast-api-evidence.json");
const { validEvidence, matchingSignature, verifiedQuery } = require("../tools/generate-godot-typed-bindings/verified-queries.cjs");
const classes = new Map(api.classes.map(c => [c.name, c]));
const parents = new Map(api.classes.map(c => [c.name, c.inherits]));
const singletons = new Set(api.singletons.flatMap(s => [s.name, s.type]));
assert.ok(evidence.queries.length && /^[a-f0-9]{40}$/.test(evidence.revision));
for (const row of evidence.queries) {
  const cls = classes.get(row.owner);
  assert.ok(cls && cls.api_type !== "editor" && !singletons.has(cls.name));
  const methods = cls.methods.filter(method => method.name === row.method);
  assert.equal(methods.length, 1, row.owner + "." + row.method);
  assert.equal(verifiedQuery(cls, methods[0], parents), row, row.owner + "." + row.method);
}
const row = evidence.queries[0];
const method = classes.get(row.owner).methods.find(m => m.name === row.method);
for (const mutation of [{ is_const: false }, { is_virtual: true }, { is_static: true }, { is_vararg: true },
  { hash: 0 }, { return_value: { type: "int", meta: "int64" } }, { arguments: [{ type: "int", default_value: 0 }] },
  { arguments: [{ type: "StringName" }] }]) {
  assert.equal(matchingSignature(row, { ...method, ...mutation }), false);
}
for (const type of ["T*", "T&", "T volatile", "operator bool"]) {
  const fields = [["part", type, ...row.declaration], ...row.fields];
  assert.equal(validEvidence({ ...row, returnExpression: "part." + row.returnExpression, fields }, evidence.blobs), false);
}
for (const expression of ["x()", "x->flag", "flag + 1", "x[0]"]) {
  assert.equal(validEvidence({ ...row, returnExpression: expression }, evidence.blobs), false);
}
console.log(evidence.queries.length + " verified queries match the public Godot API");
