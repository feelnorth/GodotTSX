"use strict";

const assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os");
const path = require("node:path"), crypto = require("node:crypto");
const { scanRejectedTextFiles } = require("./helpers/repository-text-scan.cjs");
const root = path.resolve(__dirname, "..");
const source = fs.readFileSync(path.join(root, "tests/windows-v8-active-route-regression.cjs"), "utf8");
const addition = 'const { scanRejectedTextFiles } = require("./helpers/repository-text-scan.cjs");\n';
const before = `  const residues = repositoryFiles
    .filter(isAuditableTextFile)
    .filter(hasTextContent)
    .filter(relativePath => !allowedDecisionRecords.has(relativePath))
    .filter(relativePath => rejectedPattern.test(read(relativePath)));`;
const after = `  const residues = await scanRejectedTextFiles({
    root, files: repositoryFiles, isAuditableTextFile, allowedDecisionRecords, rejectedPattern,
  });`;
assert.equal(source.split(addition).length, 2);
assert.equal(source.split(after).length, 2);
const completion = `validateRepositoryRejectedRouteResidue().then(
  () => console.log("Windows V8 唯一活动主线门禁通过。"),
  error => { console.error(error); process.exitCode = 1; },
);`;
assert.equal(source.split(completion).length, 2);
assert.equal(source.split("async function validateRepositoryRejectedRouteResidue() {").length, 2);
const restored = source.replace(addition, "").replace(after, before)
  .replace(completion, 'validateRepositoryRejectedRouteResidue();\n\nconsole.log("Windows V8 唯一活动主线门禁通过。");')
  .replace("async function validateRepositoryRejectedRouteResidue() {", "function validateRepositoryRejectedRouteResidue() {");
assert.equal(crypto.createHash("sha256").update(restored).digest("hex"),
  "bbb0496e83d612d27e1c74b3a79acd4f61855da49d95e4a4cb6a66f4dff6e49b",
  "除单次读取接线外，原扫描集合、文本判别、否决正则、全部断言／负例必须逐字不变。");
async function main() {
const fixture = fs.mkdtempSync(path.join(os.tmpdir(), "jsb-text-scan-"));
const cases = new Map([
  ["plain.js", Buffer.from("allowed plain text")],
  ["bad.js", Buffer.from("blocked")],
  ["empty.js", Buffer.alloc(0)],
  ["prefix.js", Buffer.concat([Buffer.from("blocked"), Buffer.alloc(8192)])],
  ["late-zero.js", Buffer.concat([Buffer.from("x".repeat(8192)), Buffer.from("\0blocked")])],
  ["unicode.js", Buffer.from("中文😀 bLoCkEd")],
  ["invalid.js", Buffer.from([0xff, 0xfe, 0x62, 0x6c, 0x6f, 0x63, 0x6b, 0x65, 0x64])],
  ["decision.js", Buffer.from("blocked")],
  ["other.bin", Buffer.from("blocked")],
]);
for (const [file, bytes] of cases) fs.writeFileSync(path.join(fixture, file), bytes, { flag: "wx" });
const files = [...cases.keys()], allowedDecisionRecords = new Set(["decision.js"]);
const isAuditableTextFile = p => p.endsWith(".js"), rejectedPattern = /blocked/iu;
const expected = files.filter(isAuditableTextFile).filter(p => {
  const fd = fs.openSync(path.join(fixture, p), "r");
  try { const b = Buffer.allocUnsafe(8192), n = fs.readSync(fd, b, 0, b.length, 0); return b.subarray(0, n).indexOf(0) === -1; }
  finally { fs.closeSync(fd); }
}).filter(p => !allowedDecisionRecords.has(p)).filter(p => rejectedPattern.test(fs.readFileSync(path.join(fixture, p), "utf8")));
let opened = 0, closed = 0, bodies = 0, active = 0, peak = 0;
const fileSystem = { async open(p, flags) {
  const handle = await fs.promises.open(p, flags); opened++; active++; peak = Math.max(peak, active);
  return { read: (...a) => handle.read(...a), async readFile(encoding) { bodies++; return handle.readFile(encoding); },
    async close() { try { await handle.close(); } finally { active--; closed++; } } };
} };
assert.deepEqual(await scanRejectedTextFiles({ root: fixture, files, isAuditableTextFile, allowedDecisionRecords, rejectedPattern, fileSystem }), expected);
assert.deepEqual(expected, ["bad.js", "late-zero.js", "unicode.js", "invalid.js"]);
assert.equal(opened, 8); assert.equal(closed, opened); assert.equal(active, 0); assert.ok(peak <= 8); assert.equal(bodies, 6);
await assert.rejects(scanRejectedTextFiles({ root: fixture, files: ["missing.js"], isAuditableTextFile, allowedDecisionRecords, rejectedPattern }));
let released = 0;
const failingFs = { async open(p) { const handle = await fs.promises.open(p, "r");
  return { read: (...a) => handle.read(...a), async readFile() { throw new Error("read-failure"); },
    async close() { await handle.close(); released++; } };
} };
await assert.rejects(scanRejectedTextFiles({ root: fixture, files: ["bad.js", "plain.js"], isAuditableTextFile, allowedDecisionRecords, rejectedPattern, fileSystem: failingFs }), /read-failure/u);
assert.equal(released, 2);
// 小夹具保留为可复核证据，不递归删除用户目录。
console.log("repository text scan: full-source inverse, 9 exact file cases, <=8 in-flight reads and failure/close controls passed.");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
