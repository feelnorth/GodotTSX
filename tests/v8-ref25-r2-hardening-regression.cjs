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
  // with 4 non-owner threads (main + 3 workers) after the creator thread exits.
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

function runStringRingTlsReuseTest() {
  const arenaSource = read("native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp");
  const ringBlock = extractBetween(
    arenaSource,
    "std::mutex g_v8_string_input_fast_ring_mutex;",
    "} // namespace\n\nconst String *V8TypedObjectArena::find_string_input_pointer_fast",
    "string_input_fast_ring TLS block",
  );
  assert.match(ringBlock, /g_tl_last_str_ring_runtime_id/u);
  assert.match(ringBlock, /rid != 0/u);

  const cpp = String.raw`
#include <array>
#include <cassert>
#include <cstdint>
#include <cstdio>
#include <memory>
#include <mutex>
#include <new>
#include <thread>
#include <unordered_map>

struct FakeString { int tag = 0; };
struct FakeKey { int id = 0; };

struct V8StringInputFastRing {
  static constexpr size_t kSlots = 16;
  struct Slot {
    const FakeKey *key = nullptr;
    const FakeString *text = nullptr;
  };
  std::array<Slot, kSlots> slots{};
  size_t next_slot = 0;
  uint64_t generation_marker = 0;
  void clear() noexcept {
    slots.fill(Slot{});
    next_slot = 0;
  }
};

struct V8TypedObjectArena {
  uint32_t rid = 0;
  explicit V8TypedObjectArena(uint32_t id) : rid(id) {}
  uint32_t runtime_id() const noexcept { return rid; }
};

${ringBlock}

int main() {
  alignas(V8TypedObjectArena) unsigned char storage[sizeof(V8TypedObjectArena)]{};
  auto *arena1 = new (storage) V8TypedObjectArena(101);
  FakeKey k1{1};
  FakeString s1{11};

  // Populate Thread A TLS with (arena1, rid=101).
  V8StringInputFastRing *ring1 = get_or_create_string_input_fast_ring(arena1);
  assert(ring1 != nullptr);
  ring1->slots[0] = {&k1, &s1};
  ring1->generation_marker = 0xAA55AA55ULL;
  assert(g_tl_last_str_ring_arena == arena1);
  assert(g_tl_last_str_ring == ring1);
  assert(g_tl_last_str_ring_runtime_id == 101u);

  // Destroy arena1 from a DIFFERENT thread (Thread B): Thread B clears only its
  // own TLS and erases the map entry, leaving Thread A's TLS pointing at the
  // freed ring1 with stale runtime_id=101.
  std::thread destroyer([&]() {
    destroy_string_input_fast_ring_for_arena(arena1);
  });
  destroyer.join();
  arena1->~V8TypedObjectArena();

  // Reuse the EXACT same address for a new arena with runtime_id=102.
  auto *arena2 = new (storage) V8TypedObjectArena(102);
  assert(reinterpret_cast<uintptr_t>(arena2) == reinterpret_cast<uintptr_t>(arena1));
  // Thread A still holds the stale TLS pointer before lookup.
  assert(g_tl_last_str_ring_arena == arena2);
  assert(g_tl_last_str_ring_runtime_id == 101u);

  // Lookup on Thread A MUST reject stale runtime_id=101 != 102 and allocate a
  // brand-new, empty ring under the mutex without dereferencing freed ring1.
  V8StringInputFastRing *ring2 = get_or_create_string_input_fast_ring(arena2);
  assert(ring2 != nullptr);
  assert(ring2->generation_marker == 0);
  assert(ring2->slots[0].key == nullptr);
  assert(g_tl_last_str_ring == ring2);
  assert(g_tl_last_str_ring_runtime_id == 102u);

  // Verify clear_string_input_fast_ring_for_arena also rejects stale rid when
  // another thread destroys arena2 and a new arena3 (rid=0 exhausted) reuses
  // the same address.
  std::thread destroyer2([&]() {
    destroy_string_input_fast_ring_for_arena(arena2);
  });
  destroyer2.join();
  arena2->~V8TypedObjectArena();
  auto *arena3 = new (storage) V8TypedObjectArena(0);
  clear_string_input_fast_ring_for_arena(arena3);
  V8StringInputFastRing *ring3 = get_or_create_string_input_fast_ring(arena3);
  assert(ring3 != nullptr);
  assert(ring3->slots[0].key == nullptr);
  destroy_string_input_fast_ring_for_arena(arena3);
  assert(g_tl_last_str_ring_arena == nullptr);
  assert(g_tl_last_str_ring == nullptr);
  assert(g_tl_last_str_ring_runtime_id == 0u);
  arena3->~V8TypedObjectArena();

  std::printf("{\"passed\":true,\"crossThreadAddressReuseVerified\":true,\"zeroEpochGuarded\":true}\n");
  return 0;
}
`;
  const result = compileAndRunWindowsX64("v8-string-ring-tls-reuse", cpp, 30000);
  assert.equal(result.passed, true);
  assert.equal(result.crossThreadAddressReuseVerified, true);
  assert.equal(result.zeroEpochGuarded, true);
  return { ...result, ringSha256: sha256(ringBlock) };
}

function runOwnerBiasedSessionCounterStressTest() {
  const publicHost = read("native/godottsx_runtime/core/godottsx_public_object_api.cpp");
  const counterStart = publicHost.indexOf("class OwnerBiasedSessionCounter {");
  assert.ok(counterStart >= 0, "Missing OwnerBiasedSessionCounter");
  const commentWindow = publicHost.slice(Math.max(0, counterStart - 500), counterStart);
  assert.match(commentWindow, /begin_close\/finish_close/u);
  assert.match(commentWindow, /owner thread/iu);
  const counterClass = extractBetween(
    publicHost,
    "class OwnerBiasedSessionCounter {",
    "#endif\n\nstruct EngineObjectHostSession {",
    "OwnerBiasedSessionCounter",
  );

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
#include <thread>
#include <vector>

#ifndef _NO_INLINE_
#define _NO_INLINE_ __declspec(noinline)
#endif

static inline uint32_t current_os_thread_id() noexcept {
  return __readgsdword(0x48);
}

${counterClass}

int main() {
  constexpr size_t kOffThreads = 3;

  // Case 3A: Owner thread + 3 off-threads concurrently add & subtract with
  // non-zero net target (owner +50,000, each worker +30,000 -> 140,000).
  {
    OwnerBiasedSessionCounter counter(current_os_thread_id());
    std::atomic<bool> go{false};
    std::vector<std::thread> workers;
    workers.reserve(kOffThreads);
    for (size_t t = 0; t < kOffThreads; ++t) {
      workers.emplace_back([&]() {
        while (!go.load(std::memory_order_acquire)) { _mm_pause(); }
        for (uint64_t i = 0; i < 200000; ++i) {
          counter.fetch_add(1, std::memory_order_acq_rel);
          if (i < 170000) {
            counter.fetch_sub(1, std::memory_order_acq_rel);
          }
        }
      });
    }
    go.store(true, std::memory_order_release);
    for (uint64_t i = 0; i < 200000; ++i) {
      counter.fetch_add(1, std::memory_order_acq_rel);
      if (i < 150000) {
        counter.fetch_sub(1, std::memory_order_acq_rel);
      }
    }
    for (auto &w : workers) w.join();
    const uint64_t actual = counter.load(std::memory_order_acquire);
    constexpr uint64_t kExpected = 50000 + kOffThreads * 30000;
    if (actual != kExpected) {
      std::fprintf(stderr, "Case 3A mismatch: got=%llu expected=%llu\n",
                   static_cast<unsigned long long>(actual),
                   static_cast<unsigned long long>(kExpected));
      return 2;
    }
  }

  // Case 3B: Cross-thread attach/notify_free drain converging cleanly to 0
  // (owner adds 200,000 bindings, owner removes 50,000, 3 off-threads remove
  // 50,000 each while pulsing callbacks_in_flight 100,000 times each).
  {
    const uint32_t owner_tid = current_os_thread_id();
    OwnerBiasedSessionCounter live_bindings(owner_tid);
    OwnerBiasedSessionCounter callbacks_in_flight(owner_tid);
    // Pre-seed initial bindings so concurrent decrements mirror real session teardown.
    for (uint64_t i = 0; i < 150000; ++i) {
      live_bindings.fetch_add(1, std::memory_order_acq_rel);
    }
    std::atomic<bool> go{false};
    std::vector<std::thread> workers;
    workers.reserve(kOffThreads);
    for (size_t t = 0; t < kOffThreads; ++t) {
      workers.emplace_back([&]() {
        while (!go.load(std::memory_order_acquire)) { _mm_pause(); }
        for (uint64_t i = 0; i < 50000; ++i) {
          callbacks_in_flight.fetch_add(1, std::memory_order_acq_rel);
          live_bindings.fetch_sub(1, std::memory_order_acq_rel);
          callbacks_in_flight.fetch_sub(1, std::memory_order_acq_rel);
        }
      });
    }
    go.store(true, std::memory_order_release);
    for (uint64_t i = 0; i < 50000; ++i) {
      live_bindings.fetch_add(1, std::memory_order_acq_rel);
      live_bindings.fetch_sub(1, std::memory_order_acq_rel);
    }
    for (auto &w : workers) w.join();
    const uint64_t live_after = live_bindings.load(std::memory_order_acquire);
    const uint64_t in_flight_after = callbacks_in_flight.load(std::memory_order_acquire);
    if (live_after != 0 || in_flight_after != 0) {
      std::fprintf(stderr, "Case 3B mismatch: live=%llu in_flight=%llu\n",
                   static_cast<unsigned long long>(live_after),
                   static_cast<unsigned long long>(in_flight_after));
      return 3;
    }
  }

  std::printf("{\"passed\":true,\"case3aExpected\":140000,\"case3bConvergedZero\":true}\n");
  return 0;
}
`;
  const result = compileAndRunWindowsX64("v8-session-counter-stress", cpp, 60000);
  assert.equal(result.passed, true);
  assert.equal(result.case3aExpected, 140000);
  assert.equal(result.case3bConvergedZero, true);
  return { ...result, counterSha256: sha256(counterClass) };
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
  const ringRes = runStringRingTlsReuseTest();
  const counterRes = runOwnerBiasedSessionCounterStressTest();
  console.log(JSON.stringify({
    passed: true,
    timingCollected: false,
    fastMutexStress: mutexRes,
    stringRingTlsReuse: ringRes,
    sessionCounterStress: counterRes,
  }));
}

main();
