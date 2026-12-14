#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function findVcvars64() {
  const candidates = [
    process.env.VSINSTALLDIR ? path.join(process.env.VSINSTALLDIR, "VC/Auxiliary/Build/vcvars64.bat") : "",
    "D:\\VisualStudio2022\\VC\\Auxiliary\\Build\\vcvars64.bat",
    "D:\\VisualStudio2026\\VC\\Auxiliary\\Build\\vcvars64.bat",
    "C:\\Program Files\\Microsoft Visual Studio\\2022\\BuildTools\\VC\\Auxiliary\\Build\\vcvars64.bat",
    "C:\\Program Files\\Microsoft Visual Studio\\2022\\Community\\VC\\Auxiliary\\Build\\vcvars64.bat",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("vcvars64.bat not found on host");
}

function parseClassLayout(output, qualifiedName) {
  const lines = output.split(/\r?\n/);
  const startIdx = lines.findIndex(
    (l) => l.startsWith(`class ${qualifiedName}\tsize(`) || l.startsWith(`struct ${qualifiedName}\tsize(`),
  );
  assert.ok(startIdx >= 0, `MSVC layout report missing ${qualifiedName}`);
  const sizeMatch = lines[startIdx].match(/size\((\d+)\)/);
  assert.ok(sizeMatch, `Cannot parse size of ${qualifiedName}: ${lines[startIdx]}`);
  const totalSize = Number(sizeMatch[1]);
  const fields = new Map();
  const blockLines = [lines[startIdx]];
  for (let i = startIdx + 1; i < lines.length; i += 1) {
    const line = lines[i];
    blockLines.push(line);
    if (line.trim() === "+---" && i > startIdx + 2) {
      break;
    }
    const m = line.match(/^\s*(\d+)\s+\|\s+.*?\b([A-Za-z_][A-Za-z0-9_]*)\s*$/);
    if (m) {
      const offset = Number(m[1]);
      const field = m[2];
      if (!fields.has(field)) {
        fields.set(field, offset);
      }
    }
  }
  return { totalSize, fields, rawBlock: blockLines.join("\n") };
}

function querySingleClassLayout(vcvars, tempDir, shortName) {
  const probeCpp = path.join(tempDir, `probe_${shortName}.cpp`);
  fs.writeFileSync(
    probeCpp,
    '#include "backends/v8/v8_typed_object_arena.h"\nint anchor = sizeof(godot::V8DirectTypedMethodDispatchData) + sizeof(godot::V8TypedObjectArena);\n',
    "utf8",
  );
  const batPath = path.join(tempDir, `run_${shortName}.bat`);
  const incGodotCpp = path.join(root, ".tools/godot-cpp/include");
  const incGodotGen = path.join(root, ".tools/godot-cpp/gen/include");
  const incGdext = path.join(root, ".tools/godot-cpp/gdextension");
  const incV8 = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/Inc");
  const incRuntime = path.join(root, "native/godottsx_runtime");
  const incRuntimeHdr = path.join(root, "native/godottsx_runtime/include");

  // MSVC cl.exe overwrites repeated /d1reportSingleClassLayout flags, so run once per class.
  fs.writeFileSync(
    batPath,
    [
      "@echo off",
      `call "${vcvars}" >nul`,
      `cl.exe /nologo /Zs /EHsc /std:c++20 /Zc:__cplusplus /utf-8 /MD /O2 ` +
        `/DNDEBUG /DTYPED_METHOD_BIND /DNOMINMAX ` +
        `/DGODOTTSX_WITH_V8=1 /DGODOTTSX_RUNTIME_VARIANT_V8=1 /DGODOTTSX_NATIVE_CALL_SPEED=1 ` +
        `/DGODOTTSX_ENABLE_TEST_PROBES=0 /DGODOTTSX_SHIPPING=0 ` +
        `/DGODOTTSX_DIRECT_GDEXTENSION_CALL=0 /DGODOTTSX_NATIVE_VARIANT_VALUE_FAST=0 ` +
        `/I"${incGodotCpp}" /I"${incGodotGen}" /I"${incGdext}" /I"${incV8}" /I"${incRuntime}" /I"${incRuntimeHdr}" ` +
        `/d1reportSingleClassLayout${shortName} ` +
        `"${probeCpp}"`,
      "exit /b %errorlevel%",
      "",
    ].join("\r\n"),
    "utf8",
  );

  const res = childProcess.spawnSync("cmd.exe", ["/d", "/s", "/c", batPath], {
    cwd: tempDir,
    encoding: "utf8",
    windowsHide: true,
    maxBuffer: 32 * 1024 * 1024,
    timeout: 120000,
  });
  const combined = `${res.stdout || ""}\n${res.stderr || ""}`;
  assert.equal(res.status, 0, `MSVC layout check for ${shortName} failed:\n${combined}`);
  return combined;
}

function main() {
  const incGodotCpp = path.join(root, ".tools/godot-cpp/include");
  const incGodotGen = path.join(root, ".tools/godot-cpp/gen/include");
  const incV8 = path.join(root, ".third_party_cache/puerts-backend-v8/v8_13.6.233.17/Inc");
  if (
    process.platform !== "win32" ||
    !fs.existsSync(incGodotCpp) ||
    !fs.existsSync(incGodotGen) ||
    !fs.existsSync(incV8)
  ) {
    console.log(
      "[SKIP] v8-arena-struct-layout-regression: requires Windows MSVC + .tools/godot-cpp + puerts-backend-v8 headers.",
    );
    return;
  }
  const vcvars = findVcvars64();
  fs.mkdirSync(path.join(root, ".generated-checks"), { recursive: true });
  const tempDir = fs.mkdtempSync(path.join(root, ".generated-checks/msvc-layout-check-"));
  try {
    const outDispatch = querySingleClassLayout(vcvars, tempDir, "V8DirectTypedMethodDispatchData");
    const outArena = querySingleClassLayout(vcvars, tempDir, "V8TypedObjectArena");
    const dispatchLayout = parseClassLayout(outDispatch, "godot::V8DirectTypedMethodDispatchData");
    const arenaLayout = parseClassLayout(outArena, "godot::V8TypedObjectArena");

    const outSave = process.env.GODOTTSX_SAVE_LAYOUT_REPORT;
    if (outSave) {
      fs.mkdirSync(path.dirname(path.resolve(outSave)), { recursive: true });
      fs.writeFileSync(
        path.resolve(outSave),
        `=== /d1reportSingleClassLayoutV8DirectTypedMethodDispatchData ===\n${dispatchLayout.rawBlock}\n\n` +
        `=== /d1reportSingleClassLayoutV8TypedObjectArena ===\n${arenaLayout.rawBlock}\n`,
        "utf8",
      );
    }

    // 1. V8DirectTypedMethodDispatchData must return to ac00c3b7 layout (64 bytes, no P7 scalar_query):
    assert.equal(dispatchLayout.totalSize, 64, `V8DirectTypedMethodDispatchData size must be 64 (ac00c3b7), got ${dispatchLayout.totalSize}`);
    assert.equal(dispatchLayout.fields.get("class_id"), 0, "class_id offset");
    assert.equal(dispatchLayout.fields.get("js_name"), 8, "js_name offset");
    assert.equal(dispatchLayout.fields.get("method"), 40, "method offset");
    assert.equal(dispatchLayout.fields.get("callback_key"), 48, "callback_key offset must be 48 (ac00c3b7)");
    assert.equal(
      dispatchLayout.fields.get("method_callback_active"),
      56,
      `method_callback_active offset must be 56 (0x38, ac00c3b7), got ${dispatchLayout.fields.get("method_callback_active")}`,
    );
    assert.equal(
      dispatchLayout.fields.has("scalar_query"),
      false,
      "V8DirectTypedMethodDispatchData must not retain P7 scalar_query field",
    );

    // 2. V8TypedObjectArena pre-P8 field offsets must match ac00c3b7 (value_return_stage placed after detached_for_isolate_dispose):
    assert.equal(
      arenaLayout.fields.get("cached_names"),
      1776,
      `cached_names must return to ac00c3b7 offset 1776, got ${arenaLayout.fields.get("cached_names")}`,
    );
    assert.equal(
      arenaLayout.fields.get("generation_exhausted"),
      3393,
      `generation_exhausted must return to ac00c3b7 offset 3393 (0x0d41), got ${arenaLayout.fields.get("generation_exhausted")}`,
    );
    assert.equal(
      arenaLayout.fields.get("disposed"),
      3394,
      `disposed must return to ac00c3b7 offset 3394 (0x0d42), got ${arenaLayout.fields.get("disposed")}`,
    );
    assert.equal(
      arenaLayout.fields.get("detached_for_isolate_dispose"),
      3397,
      `detached_for_isolate_dispose must return to ac00c3b7 offset 3397, got ${arenaLayout.fields.get("detached_for_isolate_dispose")}`,
    );
    assert.equal(
      arenaLayout.fields.has("value_return_stage"),
      false,
      "V8TypedObjectArena must not retain P8 value_return_stage field after P8 withdrawal",
    );
    assert.equal(
      arenaLayout.totalSize,
      3400,
      `V8TypedObjectArena size must return to ac00c3b7 size 3400, got ${arenaLayout.totalSize}`,
    );

    console.log(
      `[PASS] MSVC layout verified: V8DirectTypedMethodDispatchData(size=${dispatchLayout.totalSize}, method_callback_active=${dispatchLayout.fields.get("method_callback_active")}), ` +
      `V8TypedObjectArena(size=${arenaLayout.totalSize}, cached_names=${arenaLayout.fields.get("cached_names")}, generation_exhausted=${arenaLayout.fields.get("generation_exhausted")}, disposed=${arenaLayout.fields.get("disposed")})`,
    );
  } finally {
    try { fs.rmSync(tempDir, { recursive: true, force: true }); } catch {}
  }
}

main();
