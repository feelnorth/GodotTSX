"use strict";
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const zlib = require("node:zlib");
const root = path.resolve(__dirname, "..");
const builder = require("../tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs");
const original = path.join(root, ".generated-checks/godotjs-reference-module/GodotJS");
const source = fs.readFileSync(path.join(original, "SCsub"), "utf8").replace(/\r\n/g, "\n");
const rendered = builder.renderSCsub(source);
assert.equal(builder.VERSION, "13.6.233.17");
assert.equal(builder.parseArgs([]).jobs, 1);
for (const args of [["--jobs=2"], ["--platform=android"], ["--check", "--dry-run"], ["--jobs=1", "--jobs=1"]]) {
  assert.throws(() => builder.parseArgs(args));
}
assert.ok(rendered.includes("env_jsb['CPPDEFINES']"));
assert.ok(!rendered.includes('env_jsb.AppendUnique(CPPDEFINES=["V8_COMPRESS_POINTERS"])'));
assert.ok(rendered.includes("V8_ENABLE_SANDBOX"));
assert.ok(rendered.includes("/std:c++20"));
assert.ok(rendered.includes("BUILDING_V8_SHARED"));
assert.ok(rendered.includes("effectiveCppDefines"));
assert.ok(rendered.includes("env['PROGSUFFIX']"));
assert.ok(!rendered.includes("env['OBJSUFFIX'] ="));
assert.ok(rendered.includes("tests=no") || rendered.includes("env['tests']"));
assert.ok(builder.artifactPath.endsWith(".v8136shared.exe"));
assert.ok(!builder.artifactPath.endsWith(".godotjs462typeddual.exe"));
const renderedConfig = builder.renderConfig(fs.readFileSync(path.join(original, "config.py"), "utf8").replace(/\r\n/g, "\n"));
assert.ok(renderedConfig.includes("private_paths"));
assert.ok(renderedConfig.includes("env['CPPPATH']"));
const sha = value => crypto.createHash("sha256").update(value).digest("hex");
const manifestPath = path.join(root, ".generated-checks/godotjs-shared-v8-module/source-manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
let codeCount = 0;
for (const file of manifest.files) {
  if (!/\.(?:cpp|h|hpp)$/.test(file.path) || file.path.startsWith("v8/") || ["jsb_project_preset.gen.cpp", "jsb.gen.h"].includes(file.path)) continue;
  assert.equal(sha(fs.readFileSync(path.join(builder.moduleDir, file.path))), file.originalSha256, file.path);
  ++codeCount;
}
function decodedPresets(directory) {
  const text = fs.readFileSync(path.join(directory, "jsb_project_preset.gen.cpp"), "utf8");
  const result = {};
  for (const match of text.matchAll(/static const unsigned char data\[\] = \{([\s\S]*?)\};([\s\S]*?)return jsb::internal::PresetSource\(\);/g)) {
    const data = Buffer.from([...match[1].matchAll(/0x([a-f0-9]{2})/g)].map(item => parseInt(item[1], 16)));
    for (const item of match[2].matchAll(/p_filename == "([^"]+)".*?data\+(\d+), (\d+), (\d+), (true|false)/g)) {
      const encoded = data.subarray(Number(item[2]), Number(item[2]) + Number(item[3]));
      const bytes = Number(item[4]) ? zlib.inflateSync(encoded) : encoded;
      if (Number(item[4])) assert.equal(bytes.length, Number(item[4]));
      result[item[1]] = { sha256: sha(bytes), zeroTerminated: item[5] };
    }
  }
  return result;
}
const before = decodedPresets(original);
const after = decodedPresets(builder.moduleDir);
assert.ok(Object.keys(before).length > 0);
assert.deepEqual(after, before, "Recompression must not change embedded script content");
assert.ok(codeCount > 30);
console.log(JSON.stringify({ ok: true, unchangedCodeFiles: codeCount, unchangedEmbeddedSources: Object.keys(before).length,
  version: builder.VERSION, runtimeValidated: false, timingCollected: false, originalJunctionChanged: false }));
