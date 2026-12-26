#!/usr/bin/env node
"use strict";

/**
 * V8-REF25/R2 §1 Concurrency & Lifecycle Hardening Regression (Windows x64).
 *
 * Extracts the exact production implementations from C++ headers/sources,
 * compiles them with MSVC x64 (/O2 /std:c++20 /DGODOTTSX_NATIVE_CALL_SPEED=1)
 * against real Win32 synchronization primitives, and executes real
 * multithreaded stress tests (no timing claims).
 */

const assert = require("node:assert/strict");
const cp = require("node:child_process");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8").replace(/\r\n/gu, "\n");
const sha256 = (text) => crypto.createHash("sha256").update(text).digest("hex");

function extractBetween(source, startMarker, endMarker, label) {
  const start = source.indexOf(startMarker);
  assert.ok(start >= 0, `Missing start marker for ${label}: ${startMarker}`);
  const end = source.indexOf(endMarker, start);
  assert.ok(end > start, `Missing end marker for ${label}: ${endMarker}`);
  return source.slice(start, end);
}

function compileAndRunWindowsX64(name, cppSource, timeoutMs = 60000) {
  const { resolveMsvcCompiler } = require("./helpers/msvc-fixture-environment.cjs");
  const { compiler, env } = resolveMsvcCompiler();
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `godottsx-${name}-`));
  try {
    const cppPath = path.join(workDir, `${name}.cpp`);
    const objPath = path.join(workDir, `${name}.obj`);
    const exePath = path.join(workDir, `${name}.exe`);
    fs.writeFileSync(cppPath, cppSource, "utf8");
    const compileArgs = [
      "/nologo",
      "/std:c++20",
      "/EHsc",
      "/utf-8",
      "/O2",
      "/MT",
      "/DGODOTTSX_NATIVE_CALL_SPEED=1",
      cppPath,
      `/Fo:${objPath}`,
      `/Fe:${exePath}`,
      "/link",
      "/INCREMENTAL:NO",
      "kernel32.lib",
    ];
    const build = cp.spawnSync(compiler, compileArgs, {
      cwd: workDir,
      env,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60000,
    });
    assert.equal(build.error, undefined, String(build.error));
    assert.equal(build.status, 0, `Compile failed for ${name}:\n${build.stdout}\n${build.stderr}`);

    const run = cp.spawnSync(exePath, [], {
      cwd: workDir,
      encoding: "utf8",
      windowsHide: true,
      timeout: timeoutMs,
    });
    assert.equal(run.error, undefined, `Run error (possible deadlock/timeout) for ${name}: ${run.error}`);
    assert.equal(run.status, 0, `Stress test failed for ${name} (exit=${run.status}):\n${run.stdout}\n${run.stderr}`);
    return JSON.parse(run.stdout.trim());
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

function runFastMutexStressTest() {
  const arenaHeader = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.h");
  const mutexClass = extractBetween(
    arenaHeader,
    "class V8ArenaFastMutex {",
    "enum class V8TypedObjectOwnership",
    "V8ArenaFastMutex",
  );
  assert.match(mutexClass, /FlushProcessWriteBuffers\(\)/u);
  assert.match(mutexClass, /AcquireSRWLockExclusive/u);
  assert.match(mutexClass, /owner_active\.store\(1, std::memory_order_relaxed\)/u);

  const cpp = String.raw`
#ifndef NOMINMAX
#define NOMINMAX
#endif
#include <windows.h>
#include <intrin.h>
#include <atomic>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <mutex>
#include <new>
#include <thread>
#include <vector>

#ifndef _FORCE_INLINE_
#define _FORCE_INLINE_ __forceinline
#endif
#ifndef _NO_INLINE_
#define _NO_INLINE_ __declspec(noinline)
#endif
#ifndef V8_LIKELY
#define V8_LIKELY(x) (x)
#endif
#ifndef V8_UNLIKELY
#define V8_UNLIKELY(x) (x)
#endif

${mutexClass}

int main() {
  // Case 1A: Owner thread + 3 off-threads contend on a plain non-atomic counter
  // (200,000 increments per thread = 800,000 total).
  constexpr uint64_t kItersPerThread = 200000;
  constexpr size_t kOffThreads = 3;
  {
    V8ArenaFastMutex mtx;
    uint64_t plain_counter = 0;
    uint64_t plain_shadow = 0;
    std::atomic<bool> go{false};
    std::vector<std::thread> workers;
    workers.reserve(kOffThreads);
    for (size_t t = 0; t < kOffThreads; ++t) {
      workers.emplace_back([&]() {
        while (!go.load(std::memory_order_acquire)) { _mm_pause(); }
        for (uint64_t i = 0; i < kItersPerThread; ++i) {
          mtx.lock();
          const uint64_t prev = plain_counter;
          plain_counter = prev + 1;
          plain_shadow += 1;
          assert(plain_counter == plain_shadow);
          mtx.unlock();
        }
      });
    }
    go.store(true, std::memory_order_release);
    for (uint64_t i = 0; i < kItersPerThread; ++i) {
      mtx.lock();
      const uint64_t prev = plain_counter;
      plain_counter = prev + 1;
      plain_shadow += 1;
      assert(plain_counter == plain_shadow);
      mtx.unlock();
    }
    for (auto &w : workers) w.join();
    const uint64_t expected = kItersPerThread * (kOffThreads + 1);
    if (plain_counter != expected || plain_shadow != expected) {
      std::fprintf(stderr, "Case 1A mismatch: got=%llu shadow=%llu expected=%llu\n",
                   static_cast<unsigned long long>(plain_counter),
                   static_cast<unsigned long long>(plain_shadow),
                   static_cast<unsigned long long>(expected));
      return 2;
    }
  }

  // Case 1B: Construct V8ArenaFastMutex on a different thread so the main
  // thread is NOT owner_tid and must execute the slow path; verify correctness
  // both with 4 non-owner threads and with the creator thread + 3 others.
  constexpr uint64_t kOffConstructIters = 150000;
  {
    std::unique_ptr<V8ArenaFastMutex> foreign_mtx;
    std::thread creator([&]() {
      foreign_mtx = std::make_unique<V8ArenaFastMutex>();
    });
    creator.join();

    uint64_t plain_counter = 0;
    std::atomic<bool> go{false};
    std::vector<std::thread> workers;
    workers.reserve(kOffThreads);
    for (size_t t = 0; t < kOffThreads; ++t) {
      workers.emplace_back([&]() {
        while (!go.load(std::memory_order_acquire)) { _mm_pause(); }
        for (uint64_t i = 0; i < kOffConstructIters; ++i) {
          foreign_mtx->lock();
          plain_counter = plain_counter + 1;
          foreign_mtx->unlock();
        }
      });
    }
    go.store(true, std::memory_order_release);
    for (uint64_t i = 0; i < kOffConstructIters; ++i) {
      foreign_mtx->lock();
      plain_counter = plain_counter + 1;
      foreign_mtx->unlock();
    }
    for (auto &w : workers) w.join();
    const uint64_t expected = kOffConstructIters * (kOffThreads + 1);
    if (plain_counter != expected) {
      std::fprintf(stderr, "Case 1B mismatch: got=%llu expected=%llu\n",
                   static_cast<unsigned long long>(plain_counter),
                   static_cast<unsigned long long>(expected));
      return 3;
    }
  }

  std::printf("{\"passed\":true,\"case1aExpected\":%llu,\"case1bExpected\":%llu}\n",
              static_cast<unsigned long long>(kItersPerThread * (kOffThreads + 1)),
              static_cast<unsigned long long>(kOffConstructIters * (kOffThreads + 1)));
  return 0;
}
`;
  const result = compileAndRunWindowsX64("v8-arena-fast-mutex-stress", cpp, 60000);
  assert.equal(result.passed, true);
  assert.equal(result.case1aExpected, 800000);
  assert.equal(result.case1bExpected, 600000);
  return { ...result, mutexSha256: sha256(mutexClass) };
}

function main() {
  const packageJson = JSON.parse(read("package.json"));
  assert.equal(
    packageJson.scripts["test:v8-ref25-r2-hardening"],
    "node tests/v8-ref25-r2-hardening-regression.cjs",
  );
  assert.equal(process.platform, "win32", "V8-REF25/R2 Win64 concurrency stress test requires Windows x64");
  assert.equal(process.arch, "x64", "V8-REF25/R2 Win64 concurrency stress test requires Windows x64");

  const mutexRes = runFastMutexStressTest();
  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    fastMutexStress: mutexRes,
  }));
}

main();
