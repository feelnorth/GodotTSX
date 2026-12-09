// Check the exact dependency set from the last verified shipping link.
"use strict";
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { verifyLinkInputs, writeStampedLinkProvenance } = require("../tools/godottsx-aot/link-monolithic-native-runtime.cjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "aot-link-inputs-"));
try {
  const runtime = path.join(tmp, "shipping.dll");
  const object = path.join(tmp, "core.obj");
  fs.writeFileSync(runtime, "runtime");
  fs.writeFileSync(object, "verified object");
  const digest = p => crypto.createHash("md5").update(fs.readFileSync(p)).digest("hex");
  const record = { artifactSignature: digest(runtime), objects: [{ path: object, signature: digest(object) }] };
  const found = verifyLinkInputs(runtime, [object], record);
  assert.equal(found.length, 1);
  assert.equal(found[0].sha256, crypto.createHash("sha256").update("verified object").digest("hex"));
  const linked = { binarySha256: "1".repeat(64), provenance: { objects: found, inputFingerprint: "2".repeat(64) } };
  const finalHash = "3".repeat(64);
  const report = JSON.parse(fs.readFileSync(writeStampedLinkProvenance(tmp, linked, finalHash), "utf8"));
  assert.equal(report.artifactSha256, finalHash);
  assert.equal(report.linkedArtifactSha256, linked.binarySha256);
  assert.deepEqual(report.objects, found);
  assert.equal(report.inputFingerprint, linked.provenance.inputFingerprint);
  assert.equal(writeStampedLinkProvenance(tmp, null, finalHash), null);
  assert.throws(() => verifyLinkInputs(runtime, [], record), /object/i);
  assert.throws(() => verifyLinkInputs(runtime, [object], { ...record, artifactSignature: "0".repeat(32) }), /signature/i);
  fs.writeFileSync(object, "changed object");
  assert.throws(() => verifyLinkInputs(runtime, [object], record), /signature/i);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log("Monolithic link rejects stale, extra and changed input objects.");
