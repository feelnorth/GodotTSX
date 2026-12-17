#!/usr/bin/env node
"use strict";

const assert = require("node:assert/strict");
const childProcess = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

function captureWindowsEmsdkEnv(envScript) {
  const cmdInput = `@call "${envScript}" >nul\r\n@set\r\n@exit /b\r\n`;
  const res = childProcess.spawnSync(process.env.ComSpec || "cmd.exe", ["/d", "/q"], {
    cwd: root,
    encoding: "utf8",
    windowsHide: true,
    env: { ...process.env, EMSDK_QUIET: "1" },
    input: cmdInput,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`加载 Emscripten 环境失败: ${res.stderr || res.stdout}`);
  }
  const env = { ...process.env };
  for (const line of String(res.stdout || "").split(/\r?\n/)) {
    const eq = line.indexOf("=");
    if (eq > 0) env[line.slice(0, eq)] = line.slice(eq + 1);
  }
  return env;
}

function resolveEmpp() {
  const emsdkRoot = path.join(root, ".tools", "emsdk");
  const emscriptenDir = path.join(emsdkRoot, "upstream", "emscripten");
  if (process.platform === "win32") {
    const envScript = path.join(emsdkRoot, "emsdk_env.bat");
    assert.ok(fs.existsSync(envScript), `缺少 Emscripten 环境脚本: ${envScript}`);
    const env = captureWindowsEmsdkEnv(envScript);
    const pyExe =
      env.EMSDK_PYTHON ||
      path.join(emsdkRoot, "python", "3.13.3_64bit", "python.exe");
    return { env, bin: pyExe, prefix: ["-E", path.join(emscriptenDir, "em++.py")] };
  }
  return {
    env: { ...process.env, EMSDK_QUIET: "1" },
    bin: path.join(emscriptenDir, "em++"),
    prefix: [],
  };
}

function writeStubHeaders(stubRoot) {
  const files = {
    "godot_cpp/core/object_id.hpp": `#pragma once
#include <cstdint>
namespace godot {
class ObjectID {
  uint64_t id = 0;
public:
  ObjectID() = default;
  explicit ObjectID(uint64_t v) : id(v) {}
  explicit operator uint64_t() const { return id; }
  bool operator==(const ObjectID &o) const { return id == o.id; }
  bool operator!=(const ObjectID &o) const { return id != o.id; }
};
}
`,
    "godot_cpp/core/memory.hpp": `#pragma once
namespace godot {
template <typename T>
inline void memdelete(T *ptr) {
  delete ptr;
}
}
`,
    "godot_cpp/variant/string.hpp": `#pragma once
#include <string>
namespace godot {
class String {
  std::string data;
public:
  String() = default;
  String(const char *s) : data(s ? s : "") {}
  bool is_empty() const { return data.empty(); }
  const char *c_str() const { return data.c_str(); }
};
}
`,
    "godot_cpp/variant/string_name.hpp": `#pragma once
#include "string.hpp"
namespace godot {
class StringName {
  String s;
public:
  StringName() = default;
  StringName(const char *v) : s(v) {}
};
}
`,
    "godot_cpp/classes/object.hpp": `#pragma once
#include <cstdint>
#include <unordered_map>
#include <godot_cpp/core/object_id.hpp>
namespace godot {
class Object {
  uint64_t instance_id = 0;
  static inline uint64_t s_next_id = 1;
  static inline std::unordered_map<uint64_t, Object *> s_registry;
public:
  Object() : instance_id(s_next_id++) { s_registry[instance_id] = this; }
  virtual ~Object() { s_registry.erase(instance_id); }
  uint64_t get_instance_id() const { return instance_id; }
  virtual bool is_ref_counted_stub() const { return false; }
  static Object *lookup_instance(uint64_t id) {
    auto it = s_registry.find(id);
    return it == s_registry.end() ? nullptr : it->second;
  }
};
struct ObjectDB {
  static Object *get_instance(uint64_t id) { return Object::lookup_instance(id); }
};
}
`,
    "godot_cpp/core/object.hpp": `#pragma once
#include <godot_cpp/classes/object.hpp>
`,
    "godot_cpp/classes/ref_counted.hpp": `#pragma once
#include <cstdint>
#include <godot_cpp/classes/object.hpp>
namespace godot {
class RefCounted : public Object {
  int64_t ref_count = 1;
public:
  bool is_ref_counted_stub() const override { return true; }
  bool reference() { ++ref_count; return true; }
  bool unreference() { --ref_count; return ref_count <= 0; }
  int64_t get_reference_count() const { return ref_count; }
};
}
`,
    "godot_cpp/classes/ref.hpp": `#pragma once
namespace godot {
template <typename T>
class Ref {
  T *p = nullptr;
public:
  Ref() = default;
  explicit Ref(T *ptr) : p(ptr) {}
  T *ptr() const { return p; }
};
}
`,
    "godot_cpp/variant/variant.hpp": `#pragma once
#include <utility>
#include <godot_cpp/classes/object.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/core/memory.hpp>
namespace godot {
class Variant {
  Object *obj = nullptr;
  RefCounted *rc = nullptr;
public:
  Variant() = default;
  Variant(Object *o) : obj(o) {
    if (o != nullptr && o->is_ref_counted_stub()) {
      rc = static_cast<RefCounted *>(o);
      rc->reference();
    }
  }
  Variant(const Variant &other) : obj(other.obj), rc(other.rc) {
    if (rc != nullptr) rc->reference();
  }
  Variant(Variant &&other) noexcept : obj(other.obj), rc(other.rc) {
    other.obj = nullptr;
    other.rc = nullptr;
  }
  Variant &operator=(const Variant &other) {
    if (this == &other) return *this;
    clear();
    obj = other.obj;
    rc = other.rc;
    if (rc != nullptr) rc->reference();
    return *this;
  }
  Variant &operator=(Variant &&other) noexcept {
    if (this == &other) return *this;
    std::swap(obj, other.obj);
    std::swap(rc, other.rc);
    return *this;
  }
  ~Variant() { clear(); }
  void clear() {
    RefCounted *old_rc = rc;
    obj = nullptr;
    rc = nullptr;
    if (old_rc != nullptr && old_rc->unreference()) {
      memdelete(old_rc);
    }
  }
};
}
`,
    "godot_cpp/templates/hash_map.hpp": `#pragma once
#include <cstdint>
#include <unordered_map>
namespace godot {
template <typename K, typename V>
struct KeyValue {
  K key;
  V value;
};
template <typename K, typename V>
class HashMap {
  std::unordered_map<K, KeyValue<K, V>> map;
public:
  struct Iterator {
    typename std::unordered_map<K, KeyValue<K, V>>::iterator it;
    KeyValue<K, V> &operator*() { return it->second; }
    Iterator &operator++() { ++it; return *this; }
    bool operator!=(const Iterator &o) const { return it != o.it; }
  };
  struct ConstIterator {
    typename std::unordered_map<K, KeyValue<K, V>>::const_iterator it;
    const KeyValue<K, V> &operator*() const { return it->second; }
    ConstIterator &operator++() { ++it; return *this; }
    bool operator!=(const ConstIterator &o) const { return it != o.it; }
  };
  Iterator begin() { return {map.begin()}; }
  Iterator end() { return {map.end()}; }
  ConstIterator begin() const { return {map.begin()}; }
  ConstIterator end() const { return {map.end()}; }
  V *getptr(const K &k) {
    auto it = map.find(k);
    return it == map.end() ? nullptr : &it->second.value;
  }
  void insert(const K &k, const V &v) { map.insert_or_assign(k, KeyValue<K, V>{k, v}); }
  void erase(const K &k) { map.erase(k); }
  void clear() { map.clear(); }
  size_t size() const { return map.size(); }
  bool is_empty() const { return map.empty(); }
};
}
`,
    "godot_cpp/templates/vector.hpp": `#pragma once
#include <vector>
namespace godot {
template <typename T>
class Vector : public std::vector<T> {};
}
`,
    "godottsx_build_config.h": `#pragma once
#ifndef GODOTTSX_ENABLE_TEST_PROBES
#define GODOTTSX_ENABLE_TEST_PROBES 1
#endif
`,
    "godottsx_typed_return.h": `#pragma once
#include <godot_cpp/variant/variant.hpp>
namespace godot {
enum class GodotTSXTypedReturnKind { VOID = 0, BOOL = 1 };
struct GodotTSXTypedValue { bool bool_value = false; };
struct GodotTSXTypedValueCodec {
  static GodotTSXTypedValue encode_bool(bool b) { return GodotTSXTypedValue{b}; }
};
struct GodotTSXTypedReturnValue {
  GodotTSXTypedReturnKind kind = GodotTSXTypedReturnKind::VOID;
  GodotTSXTypedValue typed;
};
}
`,
    "godottsx_typed_binding_registry.h": `#pragma once
#include <cstdint>
#include <godot_cpp/classes/object.hpp>
namespace godot {
class GodotTSXTypedBindingRegistry {
public:
  bool is_typed_object_ref_counted(Object *obj, uint32_t) const {
    return obj != nullptr && obj->is_ref_counted_stub();
  }
};
}
`,
  };

  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(stubRoot, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
}

function writeHarnessCpp(filePath) {
  const cpp = `#include "godottsx_typed_handles.h"
#include "godottsx_typed_binding_registry.h"

#include <climits>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <memory>
#include <vector>

using namespace godot;

static void check(bool cond, const char *msg) {
  if (!cond) {
    std::fprintf(stderr, "FAIL: %s\\n", msg);
    std::exit(1);
  }
}

struct ReallocatingRefCounted : public RefCounted {
  GodotTSXTypedHandleStore *store = nullptr;
  std::vector<std::unique_ptr<Object>> *sink_objs = nullptr;
  std::vector<uint64_t> *allocated_handles = nullptr;
  int alloc_count = 0;
  int *dtor_fired = nullptr;

  ~ReallocatingRefCounted() override {
    if (dtor_fired) (*dtor_fired) += 1;
    if (store && sink_objs && allocated_handles) {
      for (int i = 0; i < alloc_count; ++i) {
        auto obj = std::make_unique<Object>();
        const uint64_t h = store->bind_object(obj.get(), 42u, false);
        check(h != 0, "re-entrant bind_object in destructor must succeed");
        allocated_handles->push_back(h);
        sink_objs->push_back(std::move(obj));
      }
    }
  }
};

struct HookCtx {
  GodotTSXTypedHandleStore *store = nullptr;
  std::vector<std::unique_ptr<Object>> *sink_objs = nullptr;
  std::vector<uint64_t> *allocated_handles = nullptr;
  int fired = 0;
};

static void hook_allocate_handles(void *user_data, const GodotTSXTypedObjectHandle &) {
  auto *ctx = static_cast<HookCtx *>(user_data);
  ctx->fired += 1;
  for (int i = 0; i < 200; ++i) {
    auto obj = std::make_unique<Object>();
    const uint64_t h = ctx->store->bind_object(obj.get(), 77u, false);
    check(h != 0, "re-entrant bind_object in before_ref_release_hook must succeed");
    ctx->allocated_handles->push_back(h);
    ctx->sink_objs->push_back(std::move(obj));
  }
}

int main() {
  GodotTSXTypedBindingRegistry registry;

  // 1. >100,000 alloc/release cycles: fast slot reuse keeps fast_slots bounded,
  //    overflow HashMap empty, and rejects 100% of stale handle tokens.
  {
    GodotTSXTypedHandleStore store(&registry);
    std::vector<std::unique_ptr<Object>> pool;
    for (int i = 0; i < 32; ++i) {
      pool.push_back(std::make_unique<Object>());
    }
    std::vector<uint64_t> stale_samples;
    stale_samples.reserve(4096);
    uint32_t last_gen = 0;
    constexpr int kTotalCycles = 120000;
    for (int wave = 0; wave < kTotalCycles / 16; ++wave) {
      uint64_t wave_handles[16];
      for (int i = 0; i < 16; ++i) {
        const uint64_t h = store.bind_object(pool[i].get(), 10u, false);
        check(h != 0, "bind_object in 120k wave failed");
        const uint64_t slot = GodotTSXTypedHandleStore::handle_slot(h);
        const uint32_t gen = GodotTSXTypedHandleStore::handle_generation(h);
        check(slot >= 1 && slot < 65536ULL, "allocated slot must stay in fast slot range");
        check(gen > last_gen, "generation must strictly increase globally");
        last_gen = gen;
        GodotTSXTypedObjectHandle *resolved = store.resolve(h, 10u);
        check(resolved != nullptr && resolved->native_ptr == pool[i].get(), "resolve failed");
        wave_handles[i] = h;
      }
      for (int i = 0; i < 16; ++i) {
        check(store.release(wave_handles[i]), "release in 120k wave failed");
        check(store.resolve(wave_handles[i], 10u) == nullptr, "released handle must not resolve");
        if (stale_samples.size() < 4096 && (wave % 2 == 0) && i == 0) {
          stale_samples.push_back(wave_handles[i]);
        }
      }
    }
    check(store.active_handle_count() == 0, "active count must be 0 after 120k cycles");
    check(store.total_lease_count() == 0, "lease count must be 0 after 120k cycles");
    check(store.overflow_handle_count() == 0, "overflow HashMap must stay empty");
    check(store.fast_slot_table_size() <= 128, "fast_slots must stay bounded by live concurrency");

    // Re-bind active handles into reused slots and verify every old stale handle is still rejected!
    std::vector<uint64_t> active_now;
    for (int i = 0; i < 16; ++i) {
      active_now.push_back(store.bind_object(pool[i].get(), 10u, false));
    }
    for (uint64_t stale : stale_samples) {
      check(store.resolve(stale, 10u) == nullptr, "stale handle must be rejected even after slot reuse");
      check(!store.retain(stale), "retain on stale handle must fail");
      check(!store.release(stale), "release on stale handle must fail");
      check(!store.dispose(stale), "dispose on stale handle must fail");
    }
    for (uint64_t h : active_now) {
      check(store.release(h), "cleanup release failed");
    }
    std::printf(
        "PASS_CASE_1: cycles=%d fast_slot_table_size=%zu overflow=%llu last_gen=%u\\n",
        kTotalCycles,
        store.fast_slot_table_size(),
        static_cast<unsigned long long>(store.overflow_handle_count()),
        last_gen);
  }

  // 2. Re-entrant handle allocation inside RefCounted destructor AND before_ref_release_hook
  //    causing multiple fast_slots vector reallocations while erase_handle is running (ASan checked).
  {
    GodotTSXTypedHandleStore store(&registry);
    std::vector<std::unique_ptr<Object>> sink_objs;
    std::vector<uint64_t> dtor_handles;
    std::vector<uint64_t> hook_handles;
    int dtor_fired = 0;

    HookCtx hook_ctx{&store, &sink_objs, &hook_handles, 0};
    store.set_before_ref_release_hook_for_test(&hook_allocate_handles, &hook_ctx);

    auto *rc = new ReallocatingRefCounted();
    rc->store = &store;
    rc->sink_objs = &sink_objs;
    rc->allocated_handles = &dtor_handles;
    rc->alloc_count = 300;
    rc->dtor_fired = &dtor_fired;

    const uint64_t rc_handle = store.bind_object(rc, 99u, true);
    check(rc_handle != 0, "bind ReallocatingRefCounted failed");
    // Drop initial creator reference so store owns the last references (retained_ref_counted + retained_value)
    check(!rc->unreference(), "rc must stay alive while retained by store");

    const size_t size_before = store.fast_slot_table_size();
    check(store.release(rc_handle), "release(rc_handle) must succeed");
    const size_t size_after = store.fast_slot_table_size();

    check(hook_ctx.fired == 1, "before_ref_release_hook must fire once");
    check(dtor_fired == 1, "ReallocatingRefCounted destructor must fire once");
    check(size_after > size_before, "fast_slots must have reallocated during erase_handle");
    check(store.resolve(rc_handle, 99u) == nullptr, "erased rc_handle must be rejected");
    check(hook_handles.size() == 200 && dtor_handles.size() == 300, "all 500 re-entrant handles recorded");
    check(store.active_handle_count() == 500, "all 500 re-entrant handles must be active");

    for (size_t i = 0; i < hook_handles.size(); ++i) {
      auto *h = store.resolve(hook_handles[i], 77u);
      check(h != nullptr && h->native_ptr == sink_objs[i].get(), "hook-allocated handle corrupted");
    }
    for (size_t i = 0; i < dtor_handles.size(); ++i) {
      auto *h = store.resolve(dtor_handles[i], 42u);
      check(h != nullptr && h->native_ptr == sink_objs[200 + i].get(), "dtor-allocated handle corrupted");
    }
    store.set_before_ref_release_hook_for_test(nullptr, nullptr);
    store.clear();
    check(store.active_handle_count() == 0, "store.clear() must release all handles");
    std::printf(
        "PASS_CASE_2: reentrant_realloc size %zu -> %zu dtor_fired=%d hook_fired=%d\\n",
        size_before,
        size_after,
        dtor_fired,
        hook_ctx.fired);
  }

  // 3. Re-entrant allocation inside store.clear()
  {
    GodotTSXTypedHandleStore store(&registry);
    std::vector<std::unique_ptr<Object>> sink_objs;
    std::vector<uint64_t> dtor_handles;
    int dtor_fired = 0;

    auto *rc = new ReallocatingRefCounted();
    rc->store = &store;
    rc->sink_objs = &sink_objs;
    rc->allocated_handles = &dtor_handles;
    rc->alloc_count = 150;
    rc->dtor_fired = &dtor_fired;

    const uint64_t rc_handle = store.bind_object(rc, 99u, true);
    check(rc_handle != 0, "bind rc for clear() test failed");
    check(!rc->unreference(), "rc must stay alive before clear()");
    store.clear();
    check(dtor_fired == 1, "clear() must destroy rc");
    check(dtor_handles.size() == 150, "clear() destructor callback must have run");
    check(store.active_handle_count() == 0, "clear() must also drain handles allocated during clear()");
    std::printf("PASS_CASE_3: clear_reentrant drained=%zu\\n", dtor_handles.size());
  }

  // 4. Exhaustion identity test works after fast-slot reuse
  {
    GodotTSXTypedHandleStore store(&registry);
    Object obj;
    const uint64_t h1 = store.bind_object(&obj, 1u, false);
    check(store.release(h1), "release h1 failed");
    check(store.set_next_handle_identity_for_test(UINT32_MAX, uint32_t(INT32_MAX)), "set identity failed");
    const uint64_t max_h = store.bind_object(&obj, 1u, false);
    check(max_h != 0 && GodotTSXTypedHandleStore::handle_slot(max_h) == UINT32_MAX, "must use explicit UINT32_MAX slot");
    check(store.allocation_exhausted(), "must mark exhausted after max slot/gen");
    check(store.bind_object(&obj, 1u, false) == 0, "further allocation must fail when exhausted");
    check(store.release(max_h), "release max_h failed");
    check(store.bind_object(&obj, 1u, false) == 0, "exhaustion must remain sticky");
    std::printf("PASS_CASE_4: exhaustion_after_reuse ok\\n");
  }

  return 0;
}
`;
  fs.writeFileSync(filePath, cpp, "utf8");
}

function main() {
  const { env, bin, prefix } = resolveEmpp();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "godottsx-handle-asan-"));
  try {
    const stubDir = path.join(tmpDir, "stubs");
    writeStubHeaders(stubDir);
    const coreDir = path.join(root, "native", "godottsx_runtime", "core");
    const handlesHCopy = path.join(stubDir, "godottsx_typed_handles.h");
    const handlesCppCopy = path.join(stubDir, "godottsx_typed_handles.cpp");
    fs.copyFileSync(path.join(coreDir, "godottsx_typed_handles.h"), handlesHCopy);
    fs.copyFileSync(path.join(coreDir, "godottsx_typed_handles.cpp"), handlesCppCopy);
    const harnessPath = path.join(stubDir, "harness.cpp");
    writeHarnessCpp(harnessPath);
    const outJs = path.join(tmpDir, "handle_asan_test.js");

    const compileRes = childProcess.spawnSync(
      bin,
      [
        ...prefix,
        "-std=c++20",
        "-O1",
        "-g",
        "-fsanitize=address",
        "-DGODOTTSX_ENABLE_TEST_PROBES=1",
        `-I${stubDir}`,
        "-sENVIRONMENT=node",
        "-sALLOW_MEMORY_GROWTH=1",
        "-sINITIAL_MEMORY=67108864",
        "-sEXIT_RUNTIME=1",
        handlesCppCopy,
        harnessPath,
        "-o",
        outJs,
      ],
      { cwd: root, env, encoding: "utf8", windowsHide: true },
    );
    if (compileRes.error) throw compileRes.error;
    assert.equal(
      compileRes.status,
      0,
      `ASan 编译 godottsx_typed_handles.cpp 失败:\n${compileRes.stdout || ""}\n${compileRes.stderr || ""}`,
    );

    const runRes = childProcess.spawnSync(process.execPath, [outJs], {
      cwd: tmpDir,
      encoding: "utf8",
      windowsHide: true,
    });
    if (runRes.error) throw runRes.error;
    assert.equal(
      runRes.status,
      0,
      `ASan 运行句柄存储回归失败 (exit=${runRes.status}):\n${runRes.stdout || ""}\n${runRes.stderr || ""}`,
    );
    const out = String(runRes.stdout || "");
    assert.match(out, /PASS_CASE_1:.*overflow=0/);
    assert.match(out, /PASS_CASE_2:.*dtor_fired=1 hook_fired=1/);
    assert.match(out, /PASS_CASE_3:.*drained=150/);
    assert.match(out, /PASS_CASE_4:/);
    console.log(
      `[PASS] GodotTSXTypedHandleStore 快槽复用(120k循环)与析构重入扩容 ASan 回归全部通过\n${out.trim()}`,
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

main();
