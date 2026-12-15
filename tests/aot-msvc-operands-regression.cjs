"use strict";

const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { captureCompilerEvidence, verifyTextOperands } = require("./helpers/aot-msvc-operands.cjs");

const imageBase = 0x180000000n;
const symbol = (name, offset = 0) => " 0001:" + offset.toString(16).padStart(8, "0") + " " + name + " " +
  (imageBase + 0x1000n + BigInt(offset)).toString(16).padStart(16, "0") + " f   aot_unit.obj";
const proc = (...lines) => ["sample PROC", ...lines, "sample ENDP"].join("\n");
const ripLoad = proc("  00000\t48 8b 0d 00 00", "\t00 00\t mov rcx, QWORD PTR data_symbol");

function check(hex, listing, mapText = symbol("sample"), override = {}) {
  const code = Buffer.from(hex.replaceAll(" ", ""), "hex");
  const section = { raw: 32, va: 0x1000, rs: code.length, vs: code.length, ...override.section };
  const pe = Buffer.concat([Buffer.alloc(section.raw), code]);
  return verifyTextOperands(pe, section, imageBase, { listing, mapText, linkedPe: override.linkedPe || pe });
}

function rejectMapFromAnEarlierLink() {
  const scratch = fs.realpathSync(os.tmpdir());
  const parent = fs.mkdtempSync(path.join(scratch, "msvc-map-control-"));
  try {
    const unit = path.join(parent, "aot-cpp-control");
    fs.mkdirSync(unit);
    const dll = path.join(unit, "godottsx_aot.dll");
    const map = path.join(unit, "aot_unit.map");
    fs.writeFileSync(dll, Buffer.from([0xc3]));
    fs.writeFileSync(map, symbol("sample"));
    assert.throws(() => captureCompilerEvidence(() => {
      const listing = fs.readdirSync(parent).find(name => name.startsWith("msvc-listing-"));
      fs.writeFileSync(path.join(parent, listing, "aot_unit.cod"), proc("  00000\tc3\t ret 0"));
      fs.readFileSync(dll);
      fs.readFileSync(map, "utf8");
      fs.writeFileSync(dll, Buffer.from([0x90, 0xc3]));
      return fs.readFileSync(dll);
    }, { workParentDir: parent }), /MSVC linker evidence is missing/);
  } finally {
    assert.equal(path.dirname(fs.realpathSync(parent)), scratch);
    fs.rmSync(parent, { recursive: true, force: true });
  }
}

function unit() {
  const load = "48 8b 0d cc cc 00 00";
  assert.equal(check(load, ripLoad)[0].fileOffset, 35);
  assert.equal(check("b8 cc cc 00 00", proc("  00000\tb8 cc cc 00 00\t mov eax, 52428")).length, 1);
  const reject = (...args) => assert.throws(() => check(...args), /Unproven 0xCC run/);
  const ret = "  00000\tc3\t ret 0";
  reject("c3 cc cc c3", proc(ret) + "\nnext PROC\n" + ret + "\nnext ENDP", symbol("sample") + "\n" + symbol("next", 3));
  reject("c3 cc cc", proc(ret));
  reject("c3 cc cc", proc(ret), symbol("sample"), { section: { vs: 1 } });
  reject("cc cc", proc("  00000\tcc\t int 3", "  00001\tcc\t int 3"));
  reject("b0 cc cc", proc("  00000\tb0 cc\t mov al, 204", "  00002\tcc\t int 3"));
  reject(load, ripLoad, symbol("another"));
  reject(load, ripLoad, symbol("sample") + "\n" + symbol("folded_alias"));
  reject(load, ripLoad.replace("8b 0d", "8b 15"));
  reject(load, ripLoad, symbol("sample"), { linkedPe: Buffer.alloc(39) });
  // An unknown encoding or an adjacent ModR/M byte must never pass as an immediate.
  reject("f1 cc cc", proc("  00000\tf1 cc cc\t unknown 52428"));
  reject("83 cc cc", proc("  00000\t83 cc cc\t or esp, -52"));
  rejectMapFromAnEarlierLink();
  const before = process.env._CL_, read = fs.readFileSync;
  assert.throws(() => captureCompilerEvidence(() => { throw Error("compiler fixture error"); }, {workParentDir:os.tmpdir()}),
    /compiler fixture error/);
  assert.equal(process.env._CL_, before);
  assert.equal(fs.readFileSync, read);
  console.log("MSVC operand checks passed: displacement, immediate, gaps, opcode, ambiguity and environment restoration.");
}

function inspectText(pe, evidence) {
  const header = pe.readUInt32LE(60), optional = header + 24;
  assert.equal(pe.readUInt32LE(header), 0x4550);
  assert.equal(pe.readUInt16LE(optional), 0x20b);
  const base = pe.readBigUInt64LE(optional + 24);
  const table = optional + pe.readUInt16LE(header + 20);
  for (let index = 0; index < pe.readUInt16LE(header + 6); ++index) {
    const offset = table + 40 * index;
    if (pe.toString("latin1", offset, offset + 8) !== ".text\0\0\0") continue;
    const section = { vs: pe.readUInt32LE(offset + 8), va: pe.readUInt32LE(offset + 12),
      rs: pe.readUInt32LE(offset + 16), raw: pe.readUInt32LE(offset + 20) };
    return verifyTextOperands(pe, section, base, evidence);
  }
  assert.fail("Missing PE .text section");
}

function probeBallistics() {
  const root = path.resolve(__dirname, "..");
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "probe-ballistics-listing-"));
  try {
    const { compileProjectAotNativeDll } = require("../tools/godottsx-aot/compile-ts-aot.cjs");
    const relPath = "scripts/ts/probe_ballistics.ts";
    const before = process.env._CL_;
    const evidence = captureCompilerEvidence(compileProjectAotNativeDll, {
      repoRoot: root, workParentDir: dir, masterKey32: crypto.randomBytes(32),
      aotFiles: [{relPath, sourceText: fs.readFileSync(path.join(root, "godot-js-bridge-demo", relPath), "utf8")}],
    });
    assert.equal(process.env._CL_, before);
    const proved = inspectText(evidence.audit.rawAotPeBuffer, evidence);
    console.log(JSON.stringify({ probeBallisticsPeSha256: evidence.audit.dllSha256, proved }));
  } finally {
    fs.rmSync(dir, {recursive:true, force:true});
  }
}

// Reproducible compilation and linking isolate the effect of requesting a listing.
function identicalPeWithListing() {
  const { spawnSync } = require("node:child_process");
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "listing-byte-equality-"));
  try {
    const build = path.join(parent, "aot-cpp-control");
    fs.mkdirSync(build);
    fs.writeFileSync(path.join(build, "aot_unit.cpp"),
      'extern "C" __declspec(dllexport) unsigned int sample() { return 0x1234ccccu; }\n');
    function compile() {
      const flags = ["/nologo", "/Brepro", "/O2", "/GS-", "/GR-", "/Zl", "/LD", "aot_unit.cpp", "/Foaot_unit.obj",
        "/Fegodottsx_aot.dll", "/link", "/NODEFAULTLIB", "/NOENTRY", "/INCREMENTAL:NO", "/DEBUG:NONE", "/Brepro", "/MAP:aot_unit.map"];
      const run = spawnSync(compiler, flags, {
        cwd: build, env: { ...env, _CL_: process.env._CL_ || "" }, windowsHide: true, encoding: "utf8", timeout: 60000,
      });
      assert.ifError(run.error);
      assert.equal(run.status, 0, (run.stdout || "") + (run.stderr || ""));
      assert.doesNotMatch((run.stdout || "") + (run.stderr || ""), /\b(?:LNK4044|D9002)\b/i,
        "MSVC ignored a compiler or linker option in the byte-equality control");
      const pe = fs.readFileSync(path.join(build, "godottsx_aot.dll"));
      fs.readFileSync(path.join(build, "aot_unit.map"), "utf8");
      return pe;
    }
    const baseline = compile();
    // Crossing a clock second also detects ignored options and timestamp-dependent controls.
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1100);
    assert.ok(compile().equals(baseline), "Two uninstrumented links produced different PE bytes");
    const evidence = captureCompilerEvidence(compile, {workParentDir:parent});
    assert.ok(baseline.equals(evidence.linkedPe), "Compiler listing changed the linked PE");
    const proved = inspectText(evidence.audit, evidence);
    assert.equal(proved.length, 1);
    assert.equal(proved[0].symbol, "sample");
    console.log(JSON.stringify({ unchangedPeSha256: crypto.createHash("sha256").update(baseline).digest("hex"), proved }));
  } finally {
    fs.rmSync(parent, {recursive:true, force:true});
  }
}

if (require.main === module) {
  unit();
  if (process.argv.includes("--msvc")) identicalPeWithListing();
  if (process.argv.includes("--probe-ballistics")) probeBallistics();
}
module.exports = { checkMsvcOperandControls: unit };
