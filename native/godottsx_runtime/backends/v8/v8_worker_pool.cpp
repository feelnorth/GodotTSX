#include "v8_worker_pool.h"
#include "v8_runtime_internal.h"
#include "../../core/godottsx_native_class_registry.h"
#if GODOTTSX_SHIPPING
#include "v8_shipping_kernels_enc.inc"
#endif

#include <godot_cpp/classes/worker_thread_pool.hpp>

#if defined(GODOTTSX_WITH_V8)
#include <v8-value-serializer.h>
#endif

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstdlib>
#include <cstring>
#include <deque>
#include <functional>
#include <limits>
#include <memory>
#include <mutex>
#include <optional>
#include <string>
#include <thread>
#include <unordered_map>
#include <utility>
#include <vector>

#if defined(_WIN32)
#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#include <windows.h>
#endif

namespace godot {

#if defined(GODOTTSX_WITH_V8)

namespace {

uint64_t current_os_thread_id() noexcept {
#if defined(_WIN32)
  return static_cast<uint64_t>(::GetCurrentThreadId());
#else
  return static_cast<uint64_t>(std::hash<std::thread::id>{}(std::this_thread::get_id()));
#endif
}

uint32_t default_worker_pool_thread_count() noexcept {
  const unsigned int hw = std::thread::hardware_concurrency();
  if (hw <= 2u) {
    return 1u;
  }
  const unsigned int target = hw - 1u;
  return static_cast<uint32_t>(std::min<unsigned int>(4u, target));
}

// ---------------------------------------------------------------------------
// Cross-Isolate Zero-Copy Structured Clone + BackingStore / SAB Transfer
// ---------------------------------------------------------------------------
struct V8CrossIsolatePayload {
  uint8_t *raw_bytes = nullptr;
  size_t raw_size = 0;
  std::vector<std::shared_ptr<v8::BackingStore>> transferred_stores;
  std::vector<std::shared_ptr<v8::BackingStore>> shared_stores;
  std::optional<v8::SharedValueConveyor> shared_conveyor;

  V8CrossIsolatePayload() = default;

  ~V8CrossIsolatePayload() {
    reset();
  }

  V8CrossIsolatePayload(const V8CrossIsolatePayload &) = delete;
  V8CrossIsolatePayload &operator=(const V8CrossIsolatePayload &) = delete;

  V8CrossIsolatePayload(V8CrossIsolatePayload &&other) noexcept
      : raw_bytes(other.raw_bytes),
        raw_size(other.raw_size),
        transferred_stores(std::move(other.transferred_stores)),
        shared_stores(std::move(other.shared_stores)),
        shared_conveyor(std::move(other.shared_conveyor)) {
    other.raw_bytes = nullptr;
    other.raw_size = 0;
  }

  V8CrossIsolatePayload &operator=(V8CrossIsolatePayload &&other) noexcept {
    if (this == &other) {
      return *this;
    }
    reset();
    raw_bytes = other.raw_bytes;
    raw_size = other.raw_size;
    transferred_stores = std::move(other.transferred_stores);
    shared_stores = std::move(other.shared_stores);
    shared_conveyor = std::move(other.shared_conveyor);
    other.raw_bytes = nullptr;
    other.raw_size = 0;
    return *this;
  }

  void reset() noexcept {
    if (raw_bytes != nullptr) {
      std::free(raw_bytes);
      raw_bytes = nullptr;
    }
    raw_size = 0;
    transferred_stores.clear();
    shared_stores.clear();
    shared_conveyor.reset();
  }

  class SerializerDelegate final : public v8::ValueSerializer::Delegate {
   public:
    SerializerDelegate(v8::Isolate *iso, V8CrossIsolatePayload &dst)
        : isolate_(iso), dst_(dst) {}

    void ThrowDataCloneError(v8::Local<v8::String> message) override {
      isolate_->ThrowException(v8::Exception::TypeError(message));
    }

    bool HasCustomHostObject(v8::Isolate *) override {
      return true;
    }

    v8::Maybe<bool> IsHostObject(v8::Isolate *, v8::Local<v8::Object> object) override {
      if (object->IsArrayBufferView()) {
        return v8::Just(false);
      }
      return v8::Just(object->InternalFieldCount() > 0);
    }

    v8::Maybe<bool> WriteHostObject(v8::Isolate *iso, v8::Local<v8::Object>) override {
      iso->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(
          iso,
          "JSB_WORKER_GODOT_HANDLE_FORBIDDEN: Live Godot object handles cannot cross thread boundaries.")));
      return v8::Nothing<bool>();
    }

    v8::Maybe<uint32_t> GetSharedArrayBufferId(
        v8::Isolate *,
        v8::Local<v8::SharedArrayBuffer> sab) override {
      std::shared_ptr<v8::BackingStore> store = sab->GetBackingStore();
      const void *data_key = store ? store->Data() : nullptr;
      for (size_t i = 0; i < dst_.shared_stores.size(); ++i) {
        if (dst_.shared_stores[i] == store ||
            (data_key != nullptr && dst_.shared_stores[i] && dst_.shared_stores[i]->Data() == data_key)) {
          return v8::Just(static_cast<uint32_t>(i));
        }
      }
      const uint32_t id = static_cast<uint32_t>(dst_.shared_stores.size());
      dst_.shared_stores.push_back(std::move(store));
      return v8::Just(id);
    }

    bool AdoptSharedValueConveyor(
        v8::Isolate *,
        v8::SharedValueConveyor &&conveyor) override {
      dst_.shared_conveyor.emplace(std::move(conveyor));
      return true;
    }

   private:
    v8::Isolate *isolate_;
    V8CrossIsolatePayload &dst_;
  };

  class DeserializerDelegate final : public v8::ValueDeserializer::Delegate {
   public:
    explicit DeserializerDelegate(V8CrossIsolatePayload &src) : src_(src) {}

    v8::MaybeLocal<v8::SharedArrayBuffer> GetSharedArrayBufferFromId(
        v8::Isolate *iso,
        uint32_t clone_id) override {
      if (clone_id >= src_.shared_stores.size() || !src_.shared_stores[clone_id]) {
        return v8::MaybeLocal<v8::SharedArrayBuffer>();
      }
      return v8::SharedArrayBuffer::New(iso, src_.shared_stores[clone_id]);
    }

    const v8::SharedValueConveyor *GetSharedValueConveyor(v8::Isolate *) override {
      return src_.shared_conveyor.has_value() ? &(*src_.shared_conveyor) : nullptr;
    }

   private:
    V8CrossIsolatePayload &src_;
  };

  static bool try_extract_detachable_array_buffer(
      v8::Isolate *isolate,
      v8::Local<v8::Context> context,
      v8::Local<v8::Value> candidate,
      v8::Local<v8::ArrayBuffer> &out_ab) {
    if (candidate.IsEmpty()) {
      return false;
    }
    if (candidate->IsArrayBuffer()) {
      v8::Local<v8::ArrayBuffer> ab = candidate.As<v8::ArrayBuffer>();
      if (!ab->WasDetached() && ab->IsDetachable()) {
        out_ab = ab;
        return true;
      }
      return false;
    }
    if (candidate->IsArrayBufferView()) {
      v8::Local<v8::ArrayBufferView> view = candidate.As<v8::ArrayBufferView>();
      v8::Local<v8::Value> buf_val;
      if (view->Get(context, v8::String::NewFromUtf8Literal(isolate, "buffer")).ToLocal(&buf_val) &&
          buf_val->IsArrayBuffer()) {
        v8::Local<v8::ArrayBuffer> ab = buf_val.As<v8::ArrayBuffer>();
        if (!ab->WasDetached() && ab->IsDetachable()) {
          out_ab = ab;
          return true;
        }
      }
    }
    return false;
  }

  bool serialize(
      v8::Isolate *isolate,
      v8::Local<v8::Context> context,
      v8::Local<v8::Value> value,
      v8::Local<v8::Value> transfer_list_val,
      bool auto_transfer_top_level_buffer,
      std::string &out_error) {
    reset();
    v8::TryCatch try_catch(isolate);

    std::vector<v8::Local<v8::ArrayBuffer>> transfer_abs;
    auto push_unique_ab = [&](v8::Local<v8::ArrayBuffer> ab) {
      for (const auto &existing : transfer_abs) {
        if (existing->StrictEquals(ab)) {
          return;
        }
      }
      transfer_abs.push_back(ab);
    };

    if (!transfer_list_val.IsEmpty() && transfer_list_val->IsArray()) {
      v8::Local<v8::Array> t_arr = transfer_list_val.As<v8::Array>();
      const uint32_t t_len = t_arr->Length();
      for (uint32_t i = 0; i < t_len; ++i) {
        v8::Local<v8::Value> item;
        if (!t_arr->Get(context, i).ToLocal(&item)) {
          continue;
        }
        v8::Local<v8::ArrayBuffer> ab;
        if (try_extract_detachable_array_buffer(isolate, context, item, ab)) {
          push_unique_ab(ab);
        }
      }
    }

    if (auto_transfer_top_level_buffer) {
      v8::Local<v8::ArrayBuffer> ret_ab;
      // 仅对 >= 1 KB 的独立缓冲区自动执行零拷贝所有权转移；< 1 KB 的微型缓冲区走 30ns 拷贝，避免误分离 Worker 模块级小常量表
      if (try_extract_detachable_array_buffer(isolate, context, value, ret_ab) &&
          ret_ab->ByteLength() >= 1024u) {
        push_unique_ab(ret_ab);
      }
    }

    SerializerDelegate delegate(isolate, *this);
    v8::ValueSerializer serializer(isolate, &delegate);
    serializer.WriteHeader();

    transferred_stores.reserve(transfer_abs.size());
    for (size_t i = 0; i < transfer_abs.size(); ++i) {
      transferred_stores.push_back(transfer_abs[i]->GetBackingStore());
      serializer.TransferArrayBuffer(static_cast<uint32_t>(i), transfer_abs[i]);
    }

    bool wrote = false;
    if (!serializer.WriteValue(context, value).To(&wrote) || !wrote || try_catch.HasCaught()) {
      if (try_catch.HasCaught()) {
        v8::String::Utf8Value msg(isolate, try_catch.Exception());
        out_error = *msg != nullptr ? *msg : "worker_serialize_failed";
      } else {
        out_error = "worker_serialize_failed";
      }
      reset();
      return false;
    }

    std::pair<uint8_t *, size_t> released = serializer.Release();
    raw_bytes = released.first;
    raw_size = released.second;

    for (auto &ab : transfer_abs) {
      (void)ab->Detach(v8::Local<v8::Value>());
    }
    return true;
  }

  bool deserialize(
      v8::Isolate *isolate,
      v8::Local<v8::Context> context,
      v8::Local<v8::Value> &out_value,
      std::string &out_error) {
    if (raw_bytes == nullptr || raw_size == 0) {
      out_value = v8::Undefined(isolate);
      return true;
    }
    v8::TryCatch try_catch(isolate);
    DeserializerDelegate delegate(*this);
    v8::ValueDeserializer deserializer(isolate, raw_bytes, raw_size, &delegate);

    for (size_t i = 0; i < transferred_stores.size(); ++i) {
      if (transferred_stores[i]) {
        v8::Local<v8::ArrayBuffer> dst_ab =
            v8::ArrayBuffer::New(isolate, std::move(transferred_stores[i]));
        deserializer.TransferArrayBuffer(static_cast<uint32_t>(i), dst_ab);
      }
    }

    bool header_ok = false;
    if (!deserializer.ReadHeader(context).To(&header_ok) || !header_ok ||
        !deserializer.ReadValue(context).ToLocal(&out_value) || try_catch.HasCaught()) {
      if (try_catch.HasCaught()) {
        v8::String::Utf8Value msg(isolate, try_catch.Exception());
        out_error = *msg != nullptr ? *msg : "worker_deserialize_failed";
      } else {
        out_error = "worker_deserialize_failed";
      }
      return false;
    }
    return true;
  }
};

// ---------------------------------------------------------------------------
// Shared Worker Pool & Async WorkerThreadPool State
// ---------------------------------------------------------------------------
struct WorkerBundleSnapshot {
  uint64_t generation = 0;
  bool valid = false;
  bool is_protected_jse = false;
  std::string archive_path_utf8;
  std::string manifest_json_utf8;
  std::string entry_module_utf8;
  std::unordered_map<std::string, std::string> dev_module_sources;
};

enum class WorkerCancelReason : uint8_t {
  None = 0,
  Aborted = 1,
  Timeout = 2,
};

std::string format_worker_cancel_error(WorkerCancelReason reason, const std::string &detail) {
  if (reason == WorkerCancelReason::Timeout) {
    return detail.empty()
        ? std::string("JSB_WORKER_TASK_TIMEOUT: Worker task exceeded timeoutMs.")
        : (std::string("JSB_WORKER_TASK_TIMEOUT: ") + detail);
  }
  return detail.empty()
      ? std::string("JSB_WORKER_TASK_ABORTED: Worker task was aborted.")
      : (std::string("JSB_WORKER_TASK_ABORTED: ") + detail);
}

struct PendingWorkerIsolateJob {
  uint64_t callback_id = 0;
  std::string task_id;
  std::string export_spec;
  V8CrossIsolatePayload args_payload;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

struct ActiveWorkerSlot {
  uint32_t worker_index = 0;
  v8::Isolate *isolate = nullptr;
  uint64_t active_callback_id = 0;
  WorkerCancelReason cancel_reason = WorkerCancelReason::None;
  std::string cancel_detail;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

enum class CompletionKind : uint8_t {
  WorkerIsolateResult = 0,
  AsyncAotResult = 1,
};

struct CompletedAsyncJob {
  CompletionKind kind = CompletionKind::WorkerIsolateResult;
  uint64_t callback_id = 0;
  bool ok = false;
  std::string error_message;
  V8CrossIsolatePayload worker_result_payload;
  GodotTSXAotValue aot_result{};
  std::string aot_owned_string;
};

struct CallbackPair {
  v8::Global<v8::Function> resolve_fn;
  v8::Global<v8::Function> reject_fn;
};

struct ActiveAsyncAotCancelEntry {
  std::shared_ptr<std::atomic<uint8_t>> state_flag;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

struct V8WorkerPoolSharedQueue {
  std::mutex mutex;
  std::condition_variable cv;
  std::condition_variable watchdog_cv;
  bool shutting_down = false;
  bool watchdog_spawned = false;
  bool watchdog_poke = false;
  uint32_t configured_max_workers = default_worker_pool_thread_count();
  uint32_t spawned_workers = 0;
  uint64_t completed_task_count = 0;

  std::mutex bundle_load_mutex;
  WorkerBundleSnapshot bundle;

  std::deque<PendingWorkerIsolateJob> pending_jobs;
  std::deque<CompletedAsyncJob> completed_jobs;
  std::vector<v8::Isolate *> active_worker_isolates;
  std::vector<std::shared_ptr<ActiveWorkerSlot>> active_worker_slots;
  std::unordered_map<uint64_t, ActiveAsyncAotCancelEntry> active_aot_jobs;
  std::vector<WorkerThreadPool::TaskID> active_wtp_tasks;

  V8Runtime *owner_runtime = nullptr;
};

struct V8WorkerPoolState {
  std::shared_ptr<V8WorkerPoolSharedQueue> shared = std::make_shared<V8WorkerPoolSharedQueue>();
  std::vector<std::thread> worker_threads;
  std::thread watchdog_thread;
  uint64_t next_callback_id = 1;
  std::unordered_map<uint64_t, CallbackPair> main_callbacks;
};

bool cancel_worker_or_aot_job_locked(
    V8WorkerPoolSharedQueue &q,
    uint64_t target_callback_id,
    WorkerCancelReason reason,
    const std::string &detail) {
  if (q.shutting_down || target_callback_id == 0 || reason == WorkerCancelReason::None) {
    return false;
  }

  for (auto it = q.pending_jobs.begin(); it != q.pending_jobs.end(); ++it) {
    if (it->callback_id == target_callback_id) {
      q.pending_jobs.erase(it);
      CompletedAsyncJob comp;
      comp.kind = CompletionKind::WorkerIsolateResult;
      comp.callback_id = target_callback_id;
      comp.ok = false;
      comp.error_message = format_worker_cancel_error(reason, detail);
      q.completed_task_count += 1;
      q.completed_jobs.push_back(std::move(comp));
      if (q.owner_runtime != nullptr) {
        q.owner_runtime->note_worker_completion_ready();
      }
      return true;
    }
  }

  for (const auto &slot : q.active_worker_slots) {
    if (slot && slot->active_callback_id == target_callback_id) {
      if (slot->cancel_reason == WorkerCancelReason::None) {
        slot->cancel_reason = reason;
        slot->cancel_detail = detail;
        slot->has_deadline = false;
        if (slot->isolate != nullptr) {
          slot->isolate->TerminateExecution();
        }
      }
      return true;
    }
  }

  auto aot_it = q.active_aot_jobs.find(target_callback_id);
  if (aot_it != q.active_aot_jobs.end()) {
    std::shared_ptr<std::atomic<uint8_t>> flag = aot_it->second.state_flag;
    q.active_aot_jobs.erase(aot_it);
    uint8_t expected_zero = 0u;
    if (flag && flag->compare_exchange_strong(expected_zero, 1u, std::memory_order_acq_rel)) {
      CompletedAsyncJob comp;
      comp.kind = CompletionKind::AsyncAotResult;
      comp.callback_id = target_callback_id;
      comp.ok = false;
      comp.error_message = format_worker_cancel_error(reason, detail);
      q.completed_task_count += 1;
      q.completed_jobs.push_back(std::move(comp));
      if (q.owner_runtime != nullptr) {
        q.owner_runtime->note_worker_completion_ready();
      }
      return true;
    }
  }

  return false;
}

void worker_deadline_watchdog_main(std::shared_ptr<V8WorkerPoolSharedQueue> shared) {
  std::unique_lock<std::mutex> lock(shared->mutex);
  while (!shared->shutting_down) {
    const auto now = std::chrono::steady_clock::now();
    bool has_any_deadline = false;
    std::chrono::steady_clock::time_point earliest_deadline{};

    std::vector<uint64_t> expired_ids;
    for (const auto &job : shared->pending_jobs) {
      if (!job.has_deadline) continue;
      if (now >= job.deadline) {
        expired_ids.push_back(job.callback_id);
      } else if (!has_any_deadline || job.deadline < earliest_deadline) {
        has_any_deadline = true;
        earliest_deadline = job.deadline;
      }
    }

    for (const auto &slot : shared->active_worker_slots) {
      if (!slot || slot->active_callback_id == 0 || !slot->has_deadline ||
          slot->cancel_reason != WorkerCancelReason::None) {
        continue;
      }
      if (now >= slot->deadline) {
        expired_ids.push_back(slot->active_callback_id);
      } else if (!has_any_deadline || slot->deadline < earliest_deadline) {
        has_any_deadline = true;
        earliest_deadline = slot->deadline;
      }
    }

    for (const auto &kv : shared->active_aot_jobs) {
      if (!kv.second.has_deadline) continue;
      if (now >= kv.second.deadline) {
        expired_ids.push_back(kv.first);
      } else if (!has_any_deadline || kv.second.deadline < earliest_deadline) {
        has_any_deadline = true;
        earliest_deadline = kv.second.deadline;
      }
    }

    if (!expired_ids.empty()) {
      for (uint64_t id : expired_ids) {
        (void)cancel_worker_or_aot_job_locked(*shared, id, WorkerCancelReason::Timeout, "");
      }
      continue;
    }

    if (!has_any_deadline) {
      shared->watchdog_cv.wait(lock, [&]() {
        return shared->shutting_down || shared->watchdog_poke;
      });
      shared->watchdog_poke = false;
    } else {
      shared->watchdog_cv.wait_until(lock, earliest_deadline, [&]() {
        return shared->shutting_down || shared->watchdog_poke;
      });
      shared->watchdog_poke = false;
    }
  }
}

struct ScopedAotInvocationLease {
  GodotTSXAotDispatchFn dispatch = nullptr;
  const GodotTSXAotHostApi *host_api = nullptr;
  bool active = false;

  ScopedAotInvocationLease() noexcept {
    active = godottsx_try_acquire_aot_invocation(dispatch, host_api);
  }

  ~ScopedAotInvocationLease() {
    release();
  }

  ScopedAotInvocationLease(const ScopedAotInvocationLease &) = delete;
  ScopedAotInvocationLease &operator=(const ScopedAotInvocationLease &) = delete;

  void release() noexcept {
    if (active) {
      active = false;
      dispatch = nullptr;
      host_api = nullptr;
      godottsx_release_aot_invocation();
    }
  }
};

V8WorkerPoolState *get_or_create_worker_pool_state(V8Runtime *runtime) {
  if (runtime == nullptr) {
    return nullptr;
  }
  auto *existing = static_cast<V8WorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (existing != nullptr) {
    return existing;
  }
  auto *created = new V8WorkerPoolState();
  created->shared->owner_runtime = runtime;
  runtime->set_worker_pool_state_raw(created);
  return created;
}

// ---------------------------------------------------------------------------
// Minimal Pure-Compute Worker Isolate Bootstrap & Execution Loop
// ---------------------------------------------------------------------------
#if !GODOTTSX_SHIPPING
constexpr const char *kWorkerCommonJsBootstrapJs =
    "(function(){"
    "globalThis.__godottsxIsWorkerThread = true;"
    "globalThis.__jsb_iw = true;"
    "globalThis.__jsb_wt = globalThis.__jsb_wt || new Map();"
    "globalThis.__godottsxNativeNormalizeModuleId = function(request, parent) {"
    "  let id = String(request || '').replace(/\\\\/g, '/');"
    "  if (id.startsWith('./') || id.startsWith('../')) {"
    "    const base = parent ? String(parent).replace(/\\\\/g, '/').split('/').slice(0, -1) : [];"
    "    for (const part of id.split('/')) {"
    "      if (!part || part === '.') continue;"
    "      if (part === '..') base.pop(); else base.push(part);"
    "    }"
    "    id = base.join('/');"
    "  }"
    "  return id.endsWith('.js') ? id : id + '.js';"
    "};"
    "globalThis.__jsb_wboot = function(sources, entryId) {"
    "  const _mfKey = String.fromCharCode(95,95,106,115,98,95,109,102);"
    "  let factories = globalThis[_mfKey] || null;"
    "  const isProt = factories !== null;"
    "  const cache = {};"
    "  const norm = globalThis.__godottsxNativeNormalizeModuleId;"
    "  const entryNorm = norm(entryId || (isProt ? '_0.js' : 'entry.js'), '');"
    "  const entryTrimmed = entryNorm.replace(/\\.js$/, '');"
    "  function load(req, parent) {"
    "    const id = norm(req, parent || '');"
    "    if (cache[id]) return cache[id].exports;"
    "    const trimmed = id.replace(/\\.js$/, '');"
    "    const fac = factories && (factories[id] || factories[trimmed]);"
    "    if (typeof fac === 'function') {"
    "      try { delete factories[id]; delete factories[trimmed]; } catch (_) {}"
    "      const mod = { id: id, exports: {} };"
    "      cache[id] = mod;"
    "      try {"
    "        fac(function(c){ return load(c, id); }, mod, mod.exports);"
    "      } catch (e) {"
    "        delete cache[id];"
    "        throw e;"
    "      }"
    "      return mod.exports;"
    "    }"
    "    const src = sources && (sources[id] || sources[trimmed]);"
    "    if (typeof src !== 'string') throw new Error('worker_module_missing:' + id);"
    "    const mod = { id: id, exports: {} };"
    "    cache[id] = mod;"
    "    const clean = src.replace(/\\/{2}[#@]\\s*sourceMappingURL=[^\\r\\n]+/g, '');"
    "    try {"
    "      const fn = (0, eval)('(function(require, module, exports) {' + clean + '\\n});\\n//# sourceURL=' + id);"
    "      fn(function(c){ return load(c, id); }, mod, mod.exports);"
    "    } catch (e) {"
    "      delete cache[id];"
    "      throw e;"
    "    }"
    "    if (mod.exports && (typeof mod.exports === 'object' || typeof mod.exports === 'function')) {"
    "      for (const k of Object.keys(mod.exports)) {"
    "        const f = mod.exports[k];"
    "        if (typeof f === 'function' && f._w === undefined) {"
    "          try { Object.defineProperty(f, '_w', { value: id + '::' + k, configurable: true }); } catch (_) {}"
    "        }"
    "      }"
    "    }"
    "    return mod.exports;"
    "  }"
    "  if (!isProt) {"
    "    globalThis.__jsb_wr = function(spec) {"
    "      const p = String(spec).indexOf('::');"
    "      if (p < 0) return undefined;"
    "      const ex = load(spec.slice(0, p), '');"
    "      return ex ? ex[spec.slice(p + 2)] : undefined;"
    "    };"
    "    globalThis.__jsb_ws = function(tid) {"
    "      if (!sources) return;"
    "      for (const k of Object.keys(sources)) {"
    "        if (k === entryNorm || k === entryTrimmed || k.startsWith('godottsx/') || !k.endsWith('.js')) continue;"
    "        if (globalThis.__jsb_wt && globalThis.__jsb_wt.has(tid)) return;"
    "        try { load(k, ''); } catch (_) {}"
    "      }"
    "    };"
    "    try { if (sources && (sources['godottsx/godot.js'] || sources['godottsx/index.js'])) load('godottsx/godot.js', ''); } catch (_) {}"
    "  } else {"
    "    if (factories) {"
    "      for (const fk of Object.keys(factories)) {"
    "        if (fk === entryNorm || fk === entryTrimmed || !fk.endsWith('.js')) continue;"
    "        try { load(fk, ''); } catch (_) {}"
    "      }"
    "    }"
    "    load(entryNorm, '');"
    "    if (factories) {"
    "      for (const fk of Object.keys(factories)) { try { delete factories[fk]; } catch (_) {} }"
    "      factories = null;"
    "    }"
    "    try { delete globalThis[_mfKey]; } catch (_) {}"
    "    try { delete globalThis.__jsb_wboot; } catch (_) {}"
    "  }"
    "};"
    "const noop = function(){};"
    "if (!globalThis.console) {"
    "  globalThis.console = { log: noop, info: noop, warn: noop, error: noop, debug: noop };"
    "}"
    "})();";
#endif

bool load_bundle_into_worker_isolate(
    v8::Isolate *isolate,
    v8::Local<v8::Context> &io_context,
    v8::Global<v8::Context> &global_context,
    uint32_t worker_index,
    const WorkerBundleSnapshot &snapshot,
    std::mutex &bundle_load_mutex,
    std::string &out_error) {
  v8::Local<v8::Context> fresh_ctx = v8::Context::New(isolate);
  if (fresh_ctx.IsEmpty()) {
    out_error = "worker_context_alloc_failed";
    return false;
  }
  v8::Context::Scope ctx_scope(fresh_ctx);
  v8::TryCatch try_catch(isolate);

  v8_install_utf8_text_codec_for_isolate(isolate, fresh_ctx);
  (void)ensure_v8_aot_bridge_installed(isolate, fresh_ctx);

  v8::Local<v8::Object> global = fresh_ctx->Global();
  {
    JSB_SCOPED_OBF_STR(k_wi, "__godottsxWorkerIndex", 0x54a2b301u);
    JSB_SCOPED_OBF_STR(k_tid, "__godottsxOsThreadId", 0x54a2b302u);
    (void)global->Set(
        fresh_ctx,
        v8::String::NewFromUtf8(isolate, k_wi.c_str()).ToLocalChecked(),
        v8::Integer::NewFromUnsigned(isolate, worker_index));
    (void)global->Set(
        fresh_ctx,
        v8::String::NewFromUtf8(isolate, k_tid.c_str()).ToLocalChecked(),
        v8::Number::New(isolate, static_cast<double>(current_os_thread_id())));
  }

#if GODOTTSX_SHIPPING
  if (!v8_compile_and_run_encrypted_kernel(
          isolate,
          fresh_ctx,
          shipping_kernels::kWorkerBootstrapData,
          shipping_kernels::kWorkerBootstrapLen,
          shipping_kernels::kWorkerBootstrapSeedLo,
          shipping_kernels::kWorkerBootstrapSeedHi,
          nullptr,
          true)) {
    out_error = "E_783";
    return false;
  }
#else
  v8::Local<v8::String> boot_src;
  v8::Local<v8::Script> boot_script;
  if (!v8::String::NewFromUtf8(isolate, kWorkerCommonJsBootstrapJs).ToLocal(&boot_src) ||
      !v8::Script::Compile(fresh_ctx, boot_src).ToLocal(&boot_script) ||
      boot_script->Run(fresh_ctx).IsEmpty()) {
    out_error = "worker_bootstrap_eval_failed";
    return false;
  }
#endif

  v8::Local<v8::Value> wboot_val;
  if (!global->Get(fresh_ctx, v8::String::NewFromUtf8Literal(isolate, "__jsb_wboot")).ToLocal(&wboot_val) ||
      !wboot_val->IsFunction()) {
    out_error = "worker_bootstrap_fn_missing";
    return false;
  }
  v8::Local<v8::Function> wboot_fn = wboot_val.As<v8::Function>();

  if (snapshot.is_protected_jse) {
    GodotTSXDecodedProtectedBundle decoded;
    {
      std::lock_guard<std::mutex> disk_lock(bundle_load_mutex);
      const String archive_str = String::utf8(snapshot.archive_path_utf8.c_str());
      if (!godottsx_load_protected_bundle(
              archive_str,
              v8::ScriptCompiler::CachedDataVersionTag(),
              decoded)) {
        decoded.wipe_modules();
#if GODOTTSX_SHIPPING
        out_error = "E_780";
#else
        out_error = "worker_protected_bundle_load_failed";
#endif
        return false;
      }
    }
    struct WipeGuard {
      GodotTSXDecodedProtectedBundle &b;
      ~WipeGuard() { b.wipe_modules(); }
    } wipe_guard{decoded};

    v8::Local<v8::Object> factories = v8::Object::New(isolate);
    std::vector<uint8_t> blank_buffer;
    for (size_t i = 0; i < decoded.modules.size(); ++i) {
      GodotTSXProtectedModuleEntry &entry = decoded.modules[i];
      std::vector<uint8_t> transient_bc;
      struct ScopedWorkerTransientWiper {
        std::vector<uint8_t> &buf;
        ~ScopedWorkerTransientWiper() {
          if (!buf.empty()) {
            godottsx_secure_zero_memory(buf.data(), buf.size());
            buf.clear();
          }
        }
      } transient_wiper{transient_bc};

      if (!godottsx_decrypt_protected_module_entry(entry, transient_bc) ||
          entry.module_id.is_empty() ||
          transient_bc.empty()) {
        entry.wipe_in_place();
#if GODOTTSX_SHIPPING
        out_error = "E_781";
#else
        out_error = "worker_bytecode_entry_invalid";
#endif
        return false;
      }
      v8::Local<v8::UnboundScript> unbound;
      if (entry.wrapped_utf16_length == 0u) {
        if (entry.require_sourceless_bytecode) {
          godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
          transient_bc.clear();
          out_error = GODOTTSX_SHIPPING ? "E_781" : "worker_bytecode_required";
          return false;
        }
        v8::Local<v8::String> code_str;
        const bool str_ok = v8::String::NewFromOneByte(
                isolate,
                transient_bc.data(),
                v8::NewStringType::kNormal,
                static_cast<int>(transient_bc.size()))
                .ToLocal(&code_str);
        godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
        transient_bc.clear();
        if (!str_ok) {
#if GODOTTSX_SHIPPING
          out_error = "E_782";
#else
          out_error = "worker_protected_source_alloc_failed";
#endif
          return false;
        }
        v8::ScriptOrigin origin(make_v8_string(isolate, entry.module_id));
        v8::ScriptCompiler::Source source(code_str, origin);
        if (!v8::ScriptCompiler::CompileUnboundScript(isolate, &source).ToLocal(&unbound)) {
#if GODOTTSX_SHIPPING
          out_error = "E_783";
#else
          out_error = "worker_protected_source_compile_failed";
#endif
          return false;
        }
      } else {
        if (blank_buffer.size() < entry.wrapped_utf16_length) {
          blank_buffer.assign(entry.wrapped_utf16_length, static_cast<uint8_t>(' '));
        }
        v8::Local<v8::String> dummy_str;
        if (!v8::String::NewFromOneByte(
                isolate,
                blank_buffer.data(),
                v8::NewStringType::kNormal,
                static_cast<int>(entry.wrapped_utf16_length))
                .ToLocal(&dummy_str)) {
#if GODOTTSX_SHIPPING
          out_error = "E_784";
#else
          out_error = "worker_bytecode_dummy_alloc_failed";
#endif
          return false;
        }
        v8::ScriptOrigin origin(make_v8_string(isolate, entry.module_id));
        auto *cached_data = new v8::ScriptCompiler::CachedData(
            transient_bc.data(),
            static_cast<int>(transient_bc.size()),
            v8::ScriptCompiler::CachedData::BufferNotOwned);
        v8::ScriptCompiler::Source source(dummy_str, origin, cached_data);
        const bool ok = v8::ScriptCompiler::CompileUnboundScript(
                isolate,
                &source,
                v8::ScriptCompiler::kConsumeCodeCache)
                .ToLocal(&unbound);
        const bool rejected = (source.GetCachedData() == nullptr || source.GetCachedData()->rejected);
        // 单模块瞬时解密缓冲立即清零，零跨模块明文驻留
        godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
        transient_bc.clear();
        transient_bc.shrink_to_fit();
        if (!ok || rejected) {
#if GODOTTSX_SHIPPING
          out_error = "E_785";
#else
          out_error = "worker_bytecode_consume_failed";
#endif
          return false;
        }
      }
      v8::Local<v8::Value> fac_val;
      if (!unbound->BindToCurrentContext()->Run(fresh_ctx).ToLocal(&fac_val) || !fac_val->IsFunction()) {
#if GODOTTSX_SHIPPING
        out_error = "E_786";
#else
        out_error = "worker_bytecode_factory_failed";
#endif
        return false;
      }
      (void)factories->CreateDataProperty(fresh_ctx, make_v8_string(isolate, entry.module_id), fac_val);
      if (entry.module_id.ends_with(".js")) {
        (void)factories->CreateDataProperty(
            fresh_ctx,
            make_v8_string(isolate, entry.module_id.trim_suffix(".js")),
            fac_val);
      }
    }
    decoded.wipe_modules();

    JSB_SCOPED_OBF_STR(mf_sym, "__jsb_mf", 0x1e70b38au);
    v8::Local<v8::String> mf_key =
        v8::String::NewFromUtf8(isolate, mf_sym.c_str(), v8::NewStringType::kInternalized).ToLocalChecked();
    (void)global->Set(fresh_ctx, mf_key, factories);

    const std::string entry_str = snapshot.entry_module_utf8.empty() ? "_0.js" : snapshot.entry_module_utf8;
    v8::Local<v8::Value> boot_args[2] = {
        v8::Object::New(isolate),
        v8::String::NewFromUtf8(isolate, entry_str.c_str()).ToLocalChecked(),
    };
    if (wboot_fn->Call(fresh_ctx, global, 2, boot_args).IsEmpty() || try_catch.HasCaught()) {
      v8::String::Utf8Value msg(isolate, try_catch.Exception());
      out_error = *msg != nullptr ? *msg : (GODOTTSX_SHIPPING ? "E_787" : "worker_protected_entry_failed");
      return false;
    }
    (void)global->Delete(fresh_ctx, mf_key);
  } else {
    v8::Local<v8::Object> sources_obj = v8::Object::New(isolate);
    for (const auto &kv : snapshot.dev_module_sources) {
      v8::Local<v8::String> k_str;
      v8::Local<v8::String> v_str;
      if (v8::String::NewFromUtf8(isolate, kv.first.c_str()).ToLocal(&k_str) &&
          v8::String::NewFromUtf8(isolate, kv.second.data(), v8::NewStringType::kNormal, static_cast<int>(kv.second.size())).ToLocal(&v_str)) {
        (void)sources_obj->CreateDataProperty(fresh_ctx, k_str, v_str);
      }
    }
    const std::string entry_str = snapshot.entry_module_utf8.empty() ? "entry.js" : snapshot.entry_module_utf8;
    v8::Local<v8::Value> boot_args[2] = {
        sources_obj,
        v8::String::NewFromUtf8(isolate, entry_str.c_str()).ToLocalChecked(),
    };
    if (wboot_fn->Call(fresh_ctx, global, 2, boot_args).IsEmpty() || try_catch.HasCaught()) {
      v8::String::Utf8Value msg(isolate, try_catch.Exception());
      out_error = *msg != nullptr ? *msg : "worker_dev_entry_failed";
      return false;
    }
  }

  isolate->PerformMicrotaskCheckpoint();
  global_context.Reset(isolate, fresh_ctx);
  io_context = fresh_ctx;
  return true;
}

void worker_isolate_thread_main(
    std::shared_ptr<V8WorkerPoolSharedQueue> shared,
    uint32_t worker_index) {
  if (!v8_acquire_worker_isolate_slot()) {
    return;
  }

  v8::ArrayBuffer::Allocator *allocator = v8::ArrayBuffer::Allocator::NewDefaultAllocator();
  if (allocator == nullptr) {
    v8_release_worker_isolate_slot();
    return;
  }

  v8::Isolate::CreateParams params;
  params.array_buffer_allocator = allocator;
  params.constraints.set_initial_young_generation_size_in_bytes(4ULL * 1024ULL * 1024ULL);
  params.constraints.set_max_young_generation_size_in_bytes(16ULL * 1024ULL * 1024ULL);
  params.constraints.set_max_old_generation_size_in_bytes(128ULL * 1024ULL * 1024ULL);

  v8::Isolate *isolate = v8::Isolate::New(params);
  if (isolate == nullptr) {
    delete allocator;
    v8_release_worker_isolate_slot();
    return;
  }
  isolate->SetCaptureStackTraceForUncaughtExceptions(true, 12, v8::StackTrace::kDetailed);

  auto my_slot = std::make_shared<ActiveWorkerSlot>();
  my_slot->worker_index = worker_index;
  my_slot->isolate = isolate;

  {
    std::lock_guard<std::mutex> lock(shared->mutex);
    if (shared->shutting_down) {
      isolate->Dispose();
      delete allocator;
      v8_release_worker_isolate_slot();
      return;
    }
    shared->active_worker_isolates.push_back(isolate);
    shared->active_worker_slots.push_back(my_slot);
  }

  uint64_t loaded_generation = 0;
  v8::Global<v8::Context> worker_context;

  while (true) {
    PendingWorkerIsolateJob job;
    WorkerBundleSnapshot bundle_snapshot;
    bool need_reload_bundle = false;
    bool notify_watchdog = false;
    {
      std::unique_lock<std::mutex> lock(shared->mutex);
      shared->cv.wait(lock, [&]() {
        return shared->shutting_down || !shared->pending_jobs.empty();
      });
      if (shared->shutting_down) {
        break;
      }
      job = std::move(shared->pending_jobs.front());
      shared->pending_jobs.pop_front();

      if (job.has_deadline && std::chrono::steady_clock::now() >= job.deadline) {
        CompletedAsyncJob expired_comp;
        expired_comp.kind = CompletionKind::WorkerIsolateResult;
        expired_comp.callback_id = job.callback_id;
        expired_comp.ok = false;
        expired_comp.error_message = format_worker_cancel_error(WorkerCancelReason::Timeout, "");
        shared->completed_task_count += 1;
        shared->completed_jobs.push_back(std::move(expired_comp));
        if (shared->owner_runtime != nullptr) {
          shared->owner_runtime->note_worker_completion_ready();
        }
        continue;
      }

      my_slot->active_callback_id = job.callback_id;
      my_slot->cancel_reason = WorkerCancelReason::None;
      my_slot->cancel_detail.clear();
      my_slot->has_deadline = job.has_deadline;
      my_slot->deadline = job.deadline;
      notify_watchdog = job.has_deadline;

      if (!shared->bundle.valid || shared->bundle.generation != loaded_generation) {
        bundle_snapshot = shared->bundle;
        need_reload_bundle = true;
      }
    }
    if (notify_watchdog) {
      {
        std::lock_guard<std::mutex> wlock(shared->mutex);
        shared->watchdog_poke = true;
      }
      shared->watchdog_cv.notify_one();
    }

    CompletedAsyncJob completion;
    completion.kind = CompletionKind::WorkerIsolateResult;
    completion.callback_id = job.callback_id;

    bool should_exit_worker_loop = false;
    {
      v8::Isolate::Scope iso_scope(isolate);
      do {
        v8::HandleScope handle_scope(isolate);

        v8::Local<v8::Context> local_ctx;
        if (need_reload_bundle || worker_context.IsEmpty()) {
          if (!bundle_snapshot.valid) {
            completion.ok = false;
            completion.error_message = "worker_bundle_not_loaded";
          } else {
            std::string load_err;
            if (load_bundle_into_worker_isolate(
                    isolate,
                    local_ctx,
                    worker_context,
                    worker_index,
                    bundle_snapshot,
                    shared->bundle_load_mutex,
                    load_err)) {
              loaded_generation = bundle_snapshot.generation;
            } else {
              completion.ok = false;
              completion.error_message = load_err;
            }
          }
        } else {
          local_ctx = worker_context.Get(isolate);
        }

        if (local_ctx.IsEmpty()) {
          break;
        }

        v8::Context::Scope ctx_scope(local_ctx);
        v8::TryCatch try_catch(isolate);

        v8::Local<v8::Value> args_val;
        std::string deser_err;
        if (!job.args_payload.deserialize(isolate, local_ctx, args_val, deser_err) || !args_val->IsArray()) {
          completion.ok = false;
          completion.error_message = deser_err.empty() ? "worker_args_deserialize_failed" : deser_err;
          break;
        }

        v8::Local<v8::Object> global = local_ctx->Global();
        v8::Local<v8::Function> target_fn;

        if (!job.task_id.empty()) {
          v8::Local<v8::String> task_id_str =
              v8::String::NewFromUtf8(isolate, job.task_id.c_str()).ToLocalChecked();
          auto lookup_task_map = [&]() -> bool {
            v8::Local<v8::Value> wt_val;
            if (global->Get(local_ctx, v8::String::NewFromUtf8Literal(isolate, "__jsb_wt")).ToLocal(&wt_val) &&
                wt_val->IsMap()) {
              v8::Local<v8::Value> found;
              if (wt_val.As<v8::Map>()->Get(local_ctx, task_id_str).ToLocal(&found) &&
                  found->IsFunction()) {
                target_fn = found.As<v8::Function>();
                return true;
              }
            }
            return false;
          };
          if (!lookup_task_map()) {
            JSB_SCOPED_OBF_STR(ws_sym, "__jsb_ws", 0x6d72e83fu);
            v8::Local<v8::Value> ws_val;
            if (global->Get(local_ctx, v8::String::NewFromUtf8(isolate, ws_sym.c_str()).ToLocalChecked())
                    .ToLocal(&ws_val) &&
                ws_val->IsFunction()) {
              v8::TryCatch scan_catch(isolate);
              v8::Local<v8::Value> scan_arg = task_id_str;
              (void)ws_val.As<v8::Function>()->Call(local_ctx, global, 1, &scan_arg);
              if (isolate->IsExecutionTerminating() || scan_catch.HasTerminated()) {
                break;
              }
              scan_catch.Reset();
            }
            (void)lookup_task_map();
          }
        }

        if (isolate->IsExecutionTerminating() || try_catch.HasTerminated()) {
          break;
        }
        {
          std::lock_guard<std::mutex> lock(shared->mutex);
          if (shared->shutting_down || my_slot->cancel_reason != WorkerCancelReason::None) {
            break;
          }
        }

        if (target_fn.IsEmpty() && !job.export_spec.empty()) {
          JSB_SCOPED_OBF_STR(wr_sym, "__jsb_wr", 0x5c61d72eu);
          v8::Local<v8::Value> wr_val;
          if (global->Get(local_ctx, v8::String::NewFromUtf8(isolate, wr_sym.c_str()).ToLocalChecked())
                  .ToLocal(&wr_val) &&
              wr_val->IsFunction()) {
            v8::Local<v8::Value> spec_arg =
                v8::String::NewFromUtf8(isolate, job.export_spec.c_str()).ToLocalChecked();
            v8::Local<v8::Value> resolved;
            if (wr_val.As<v8::Function>()->Call(local_ctx, global, 1, &spec_arg).ToLocal(&resolved) &&
                resolved->IsFunction()) {
              target_fn = resolved.As<v8::Function>();
            }
          }
        }

        if (isolate->IsExecutionTerminating() || try_catch.HasTerminated()) {
          break;
        }

        if (target_fn.IsEmpty()) {
          completion.ok = false;
          completion.error_message = try_catch.HasCaught()
              ? std::string(*v8::String::Utf8Value(isolate, try_catch.Exception()))
              : (std::string("worker_task_not_found:") +
                 (!job.task_id.empty() ? job.task_id : job.export_spec));
          break;
        }

        v8::Local<v8::Array> js_args = args_val.As<v8::Array>();
        const uint32_t argc = js_args->Length();
        std::vector<v8::Local<v8::Value>> call_argv(argc);
        for (uint32_t i = 0; i < argc; ++i) {
          if (!js_args->Get(local_ctx, i).ToLocal(&call_argv[i])) {
            call_argv[i] = v8::Undefined(isolate);
          }
        }

        v8::Local<v8::Value> call_res;
        if (!target_fn
                 ->Call(local_ctx, v8::Undefined(isolate), static_cast<int>(argc), call_argv.data())
                 .ToLocal(&call_res) ||
            try_catch.HasCaught()) {
          if (isolate->IsExecutionTerminating() || try_catch.HasTerminated()) {
            break;
          }
          v8::String::Utf8Value ex_str(isolate, try_catch.Exception());
          completion.ok = false;
          completion.error_message = *ex_str != nullptr ? *ex_str : "worker_execution_exception";
          break;
        }

        if (call_res->IsPromise()) {
          v8::Local<v8::Promise> prom = call_res.As<v8::Promise>();
          isolate->PerformMicrotaskCheckpoint();
          if (isolate->IsExecutionTerminating() || try_catch.HasTerminated()) {
            break;
          }
          if (prom->State() == v8::Promise::kFulfilled) {
            call_res = prom->Result();
            std::string ser_err;
            completion.ok = completion.worker_result_payload.serialize(
                isolate, local_ctx, call_res, v8::Local<v8::Value>(), true, ser_err);
            if (!completion.ok) {
              completion.error_message = ser_err;
            }
          } else if (prom->State() == v8::Promise::kRejected) {
            v8::String::Utf8Value rej_str(isolate, prom->Result());
            completion.ok = false;
            completion.error_message = *rej_str != nullptr ? *rej_str : "worker_promise_rejected";
          } else {
            completion.ok = false;
            completion.error_message = "worker_unresolved_async_promise";
          }
        } else {
          isolate->PerformMicrotaskCheckpoint();
          if (isolate->IsExecutionTerminating() || try_catch.HasTerminated()) {
            break;
          }
          std::string ser_err;
          completion.ok = completion.worker_result_payload.serialize(
              isolate, local_ctx, call_res, v8::Local<v8::Value>(), true, ser_err);
          if (!completion.ok) {
            completion.error_message = ser_err;
          }
        }
      } while (false);

      WorkerCancelReason final_cancel_reason = WorkerCancelReason::None;
      std::string final_cancel_detail;
      {
        std::lock_guard<std::mutex> lock(shared->mutex);
        should_exit_worker_loop = shared->shutting_down;
        final_cancel_reason = my_slot->cancel_reason;
        final_cancel_detail = std::move(my_slot->cancel_detail);
        my_slot->active_callback_id = 0;
        my_slot->cancel_reason = WorkerCancelReason::None;
        my_slot->has_deadline = false;
      }

      if (should_exit_worker_loop) {
        if (isolate->IsExecutionTerminating()) {
          isolate->CancelTerminateExecution();
        }
      } else if (isolate->IsExecutionTerminating() || final_cancel_reason != WorkerCancelReason::None) {
        isolate->CancelTerminateExecution();
        completion.ok = false;
        completion.worker_result_payload.reset();
        completion.error_message = format_worker_cancel_error(
            final_cancel_reason != WorkerCancelReason::None
                ? final_cancel_reason
                : WorkerCancelReason::Aborted,
            final_cancel_detail);
      }
    }

    if (should_exit_worker_loop) {
      break;
    }

    {
      std::lock_guard<std::mutex> lock(shared->mutex);
      if (shared->shutting_down) {
        break;
      }
      shared->completed_task_count += 1;
      shared->completed_jobs.push_back(std::move(completion));
      if (shared->owner_runtime != nullptr) {
        shared->owner_runtime->note_worker_completion_ready();
      }
    }
  }

  {
    std::lock_guard<std::mutex> lock(shared->mutex);
    auto it = std::find(shared->active_worker_isolates.begin(), shared->active_worker_isolates.end(), isolate);
    if (it != shared->active_worker_isolates.end()) {
      shared->active_worker_isolates.erase(it);
    }
    auto sit = std::find(shared->active_worker_slots.begin(), shared->active_worker_slots.end(), my_slot);
    if (sit != shared->active_worker_slots.end()) {
      shared->active_worker_slots.erase(sit);
    }
  }

  worker_context.Reset();
  isolate->Dispose();
  delete allocator;
  v8_release_worker_isolate_slot();
}

// ---------------------------------------------------------------------------
// Parallel Range & Async Task Dispatchers on Godot's Native WorkerThreadPool
// ---------------------------------------------------------------------------
struct ParallelAotGroupContext {
  GodotTSXAotDispatchFn dispatch = nullptr;
  const GodotTSXAotHostApi *host_api = nullptr;
  uint32_t slot_id = 0;
  int32_t range_offset = 0;
  int32_t total_count = 0;
  int32_t grain_size = 1;
  const GodotTSXAotValue *base_args = nullptr;
  int32_t base_argc = 0;
  std::atomic<bool> any_failed{false};
};

void parallel_aot_group_thunk(void *userdata, uint32_t chunk_index) {
  auto *ctx = static_cast<ParallelAotGroupContext *>(userdata);
  if (ctx == nullptr || ctx->any_failed.load(std::memory_order_relaxed)) {
    return;
  }
  const int64_t begin64 = static_cast<int64_t>(chunk_index) * static_cast<int64_t>(ctx->grain_size);
  if (begin64 >= static_cast<int64_t>(ctx->total_count)) {
    return;
  }
  const int64_t end64 = std::min<int64_t>(
      static_cast<int64_t>(ctx->total_count),
      begin64 + static_cast<int64_t>(ctx->grain_size));

  const int32_t full_argc = ctx->base_argc + 2;
  GodotTSXAotValue stack_argv[16];
  std::vector<GodotTSXAotValue> heap_argv;
  GodotTSXAotValue *argv_ptr = stack_argv;
  if (full_argc > 16) {
    heap_argv.resize(static_cast<size_t>(full_argc));
    argv_ptr = heap_argv.data();
  }

  const int32_t ro = std::clamp<int32_t>(ctx->range_offset, 0, ctx->base_argc);
  for (int32_t i = 0; i < ro; ++i) {
    argv_ptr[i] = ctx->base_args[i];
  }
  argv_ptr[ro] = GodotTSXAotValue{};
  argv_ptr[ro].tag = 1u;
  argv_ptr[ro].num = static_cast<double>(begin64);

  argv_ptr[ro + 1] = GodotTSXAotValue{};
  argv_ptr[ro + 1].tag = 1u;
  argv_ptr[ro + 1].num = static_cast<double>(end64);

  for (int32_t i = ro; i < ctx->base_argc; ++i) {
    argv_ptr[i + 2] = ctx->base_args[i];
  }

  GodotTSXAotValue out_res{};
  const int32_t rc = ctx->dispatch(ctx->slot_id, full_argc, argv_ptr, &out_res, ctx->host_api);
  if (rc != 0) {
    ctx->any_failed.store(true, std::memory_order_relaxed);
  }
}

void dispatch_parallel_aot_group(ParallelAotGroupContext &group) {
  // 轻量逐元素内核在约 32K 个元素时才抵消线程池的提交和等待开销。
  constexpr int32_t min_parallel_count = 32768;
  const int32_t num_chunks = 1 + (group.total_count - 1) / group.grain_size;
  if (group.total_count >= min_parallel_count && num_chunks > 1) {
    if (WorkerThreadPool *pool = WorkerThreadPool::get_singleton()) {
      const WorkerThreadPool::GroupID id = pool->add_native_group_task(
          &parallel_aot_group_thunk, &group, num_chunks, std::min<int>(num_chunks, 16), true);
      pool->wait_for_group_task_completion(id);
      return;
    }
  }
  // 即使在主线程执行，内核接收的 begin/end 和原来的分片完全一致。
  for (int32_t chunk = 0; chunk < num_chunks; ++chunk) {
    parallel_aot_group_thunk(&group, static_cast<uint32_t>(chunk));
  }
}

void v8_native_aot_parallel_for_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (godottsx_is_shipping_security_tripped()) {
    args.GetReturnValue().SetUndefined();
    return;
  }
  ScopedAotInvocationLease aot_lease;
  if (!aot_lease.active || args.Length() < 4 ||
      !args[0]->IsNumber() || !args[1]->IsNumber() || !args[2]->IsNumber() || !args[3]->IsNumber()) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_752")));
    return;
  }

  const uint32_t slot_id = static_cast<uint32_t>(args[0].As<v8::Number>()->Value());
  const int32_t range_offset = static_cast<int32_t>(args[1].As<v8::Number>()->Value());
  const int32_t total_count = static_cast<int32_t>(args[2].As<v8::Number>()->Value());
  int32_t grain_size = static_cast<int32_t>(args[3].As<v8::Number>()->Value());

  if (total_count <= 0) {
    args.GetReturnValue().SetUndefined();
    return;
  }
  if (grain_size <= 0) {
    grain_size = std::max<int32_t>(64, 1 + (total_count - 1) / 16);
  }

  const int base_argc = args.Length() - 4;
  GodotTSXAotValue stack_base[16];
  std::vector<GodotTSXAotValue> heap_base;
  GodotTSXAotValue *base_ptr = stack_base;
  if (base_argc > 16) {
    heap_base.resize(static_cast<size_t>(base_argc));
    base_ptr = heap_base.data();
  }

  std::vector<std::string> temp_utf8_strings;
  for (int i = 0; i < base_argc; ++i) {
    if (!extract_v8_aot_arg_value(isolate, context, args[i + 4], base_ptr[i], temp_utf8_strings, nullptr)) {
      return;
    }
  }

  ParallelAotGroupContext group_ctx;
  group_ctx.dispatch = aot_lease.dispatch;
  group_ctx.host_api = aot_lease.host_api;
  group_ctx.slot_id = slot_id;
  group_ctx.range_offset = range_offset;
  group_ctx.total_count = total_count;
  group_ctx.grain_size = grain_size;
  group_ctx.base_args = base_ptr;
  group_ctx.base_argc = base_argc;

  dispatch_parallel_aot_group(group_ctx);

  if (group_ctx.any_failed.load(std::memory_order_relaxed)) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_753")));
    return;
  }
  args.GetReturnValue().SetUndefined();
}

struct AsyncAotTaskJob {
  std::shared_ptr<V8WorkerPoolSharedQueue> shared;
  uint64_t callback_id = 0;
  std::shared_ptr<std::atomic<uint8_t>> cancel_state = std::make_shared<std::atomic<uint8_t>>(0u);
  GodotTSXAotDispatchFn dispatch = nullptr;
  const GodotTSXAotHostApi *host_api = nullptr;
  bool holds_aot_lease = false;
  uint32_t slot_id = 0;
  std::vector<GodotTSXAotValue> argv;
  std::vector<std::string> owned_strings;
  std::vector<std::shared_ptr<v8::BackingStore>> pinned_stores;

  ~AsyncAotTaskJob() {
    release_lease();
  }

  void release_lease() noexcept {
    if (holds_aot_lease) {
      holds_aot_lease = false;
      dispatch = nullptr;
      host_api = nullptr;
      godottsx_release_aot_invocation();
    }
  }
};

void ensure_watchdog_thread_started_locked(V8WorkerPoolState *state) {
  if (state == nullptr || state->shared->shutting_down) {
    return;
  }
  if (!state->shared->watchdog_spawned) {
    state->shared->watchdog_spawned = true;
    state->watchdog_thread = std::thread(&worker_deadline_watchdog_main, state->shared);
  }
  state->shared->watchdog_poke = true;
}

void async_aot_task_thunk(void *userdata) {
  std::unique_ptr<AsyncAotTaskJob> job(static_cast<AsyncAotTaskJob *>(userdata));
  if (!job || !job->shared) {
    return;
  }

  if (job->cancel_state && job->cancel_state->load(std::memory_order_acquire) != 0u) {
    job->release_lease();
    job->pinned_stores.clear();
    return;
  }

  CompletedAsyncJob comp;
  comp.kind = CompletionKind::AsyncAotResult;
  comp.callback_id = job->callback_id;

  GodotTSXAotValue out_res{};
  const int32_t rc = job->dispatch(
      job->slot_id,
      static_cast<int32_t>(job->argv.size()),
      job->argv.data(),
      &out_res,
      job->host_api);
  if (rc != 0) {
    comp.ok = false;
    comp.error_message = "E_754";
  } else {
    comp.ok = true;
    comp.aot_result = out_res;
    if (out_res.tag == 3u && out_res.str_ptr != nullptr && out_res.str_len > 0u) {
      comp.aot_owned_string.assign(out_res.str_ptr, out_res.str_len);
      comp.aot_result.str_ptr = nullptr;
    }
  }

  // Release AOT executable lease and pinned BackingStores before notifying main thread
  job->release_lease();
  job->pinned_stores.clear();

  {
    std::lock_guard<std::mutex> lock(job->shared->mutex);
    job->shared->active_aot_jobs.erase(job->callback_id);
    uint8_t expected_zero = 0u;
    const bool claimed = !job->cancel_state ||
        job->cancel_state->compare_exchange_strong(expected_zero, 2u, std::memory_order_acq_rel);
    if (claimed && !job->shared->shutting_down) {
      job->shared->completed_task_count += 1;
      job->shared->completed_jobs.push_back(std::move(comp));
      if (job->shared->owner_runtime != nullptr) {
        job->shared->owner_runtime->note_worker_completion_ready();
      }
    }
  }
}

void v8_native_aot_run_async_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  auto *runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
  if (runtime == nullptr || godottsx_is_shipping_security_tripped()) {
    args.GetReturnValue().SetUndefined();
    return;
  }

  GodotTSXAotDispatchFn dispatch = nullptr;
  const GodotTSXAotHostApi *host_api = nullptr;
  if (!godottsx_try_acquire_aot_invocation(dispatch, host_api)) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_754")));
    return;
  }

  auto job = std::make_unique<AsyncAotTaskJob>();
  job->dispatch = dispatch;
  job->host_api = host_api;
  job->holds_aot_lease = true;

  if (args.Length() < 4 ||
      !args[0]->IsNumber() || !args[1]->IsArray() || !args[2]->IsFunction() || !args[3]->IsFunction()) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_754")));
    return;
  }

  auto *state = get_or_create_worker_pool_state(runtime);
  job->shared = state->shared;
  job->slot_id = static_cast<uint32_t>(args[0].As<v8::Number>()->Value());

  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
  if (args.Length() >= 5 && args[4]->IsNumber()) {
    const double raw_timeout = args[4].As<v8::Number>()->Value();
    if (std::isfinite(raw_timeout) && raw_timeout > 0.0) {
      const int64_t ms = static_cast<int64_t>(std::min<double>(raw_timeout, 86400000.0));
      has_deadline = true;
      deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(std::max<int64_t>(1, ms));
    }
  }

  v8::Local<v8::Array> js_args = args[1].As<v8::Array>();
  const uint32_t argc = js_args->Length();
  job->argv.resize(argc);
  job->owned_strings.reserve(argc);

  // First collect strings & BackingStores so string buffer reallocation never invalidates str_ptr!
  std::vector<int> str_indices(argc, -1);
  for (uint32_t i = 0; i < argc; ++i) {
    v8::Local<v8::Value> item;
    if (!js_args->Get(context, i).ToLocal(&item)) {
      item = v8::Undefined(isolate);
    }
    const size_t before_str_count = job->owned_strings.size();
    if (!extract_v8_aot_arg_value(isolate, context, item, job->argv[i], job->owned_strings, &job->pinned_stores)) {
      return;
    }
    if (job->owned_strings.size() > before_str_count) {
      str_indices[i] = static_cast<int>(job->owned_strings.size() - 1);
    }
  }
  for (uint32_t i = 0; i < argc; ++i) {
    if (str_indices[i] >= 0) {
      const std::string &s = job->owned_strings[static_cast<size_t>(str_indices[i])];
      job->argv[i].str_ptr = s.data();
      job->argv[i].str_len = static_cast<uint32_t>(s.size());
    }
  }

  const uint64_t cb_id = state->next_callback_id++;
  job->callback_id = cb_id;
  CallbackPair pair;
  pair.resolve_fn.Reset(isolate, args[2].As<v8::Function>());
  pair.reject_fn.Reset(isolate, args[3].As<v8::Function>());
  state->main_callbacks.emplace(cb_id, std::move(pair));

  WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
  if (wtp != nullptr) {
    bool notify_wd = false;
    {
      std::lock_guard<std::mutex> lock(state->shared->mutex);
      ActiveAsyncAotCancelEntry entry;
      entry.state_flag = job->cancel_state;
      entry.has_deadline = has_deadline;
      entry.deadline = deadline;
      state->shared->active_aot_jobs[cb_id] = std::move(entry);
      if (has_deadline) {
        ensure_watchdog_thread_started_locked(state);
        notify_wd = true;
      }
    }
    const WorkerThreadPool::TaskID tid = wtp->add_native_task(&async_aot_task_thunk, job.release(), false);
    {
      std::lock_guard<std::mutex> lock(state->shared->mutex);
      state->shared->active_wtp_tasks.erase(
          std::remove_if(
              state->shared->active_wtp_tasks.begin(),
              state->shared->active_wtp_tasks.end(),
              [wtp](WorkerThreadPool::TaskID id) { return wtp->is_task_completed(id); }),
          state->shared->active_wtp_tasks.end());
      state->shared->active_wtp_tasks.push_back(tid);
    }
    if (notify_wd) {
      state->shared->watchdog_cv.notify_one();
    }
  } else {
    async_aot_task_thunk(job.release());
  }
  args.GetReturnValue().Set(static_cast<double>(cb_id));
}

// ---------------------------------------------------------------------------
// Main Isolate WorkerPool Native Dispatch & Cancel Callbacks (__jsb_wp, __jsb_wx, __jsb_wc)
// ---------------------------------------------------------------------------
void v8_native_worker_pool_dispatch_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  auto *runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
  if (runtime == nullptr || godottsx_is_shipping_security_tripped()) {
    args.GetReturnValue().SetUndefined();
    return;
  }

  // Signature: __jsb_wp(taskId, exportSpec, argsArray, transferList, resolveFn, rejectFn, timeoutMs?)
  if (args.Length() < 6 || !args[2]->IsArray() || !args[4]->IsFunction() || !args[5]->IsFunction()) {
    isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(isolate, "E_755")));
    return;
  }

  auto *state = get_or_create_worker_pool_state(runtime);
  PendingWorkerIsolateJob job;
  if (args[0]->IsString()) {
    v8::String::Utf8Value s(isolate, args[0]);
    if (*s != nullptr) job.task_id.assign(*s, static_cast<size_t>(s.length()));
  }
  if (args[1]->IsString()) {
    v8::String::Utf8Value s(isolate, args[1]);
    if (*s != nullptr) job.export_spec.assign(*s, static_cast<size_t>(s.length()));
  }
  if (args.Length() >= 7 && args[6]->IsNumber()) {
    const double raw_timeout = args[6].As<v8::Number>()->Value();
    if (std::isfinite(raw_timeout) && raw_timeout > 0.0) {
      const int64_t ms = static_cast<int64_t>(std::min<double>(raw_timeout, 86400000.0));
      job.has_deadline = true;
      job.deadline = std::chrono::steady_clock::now() + std::chrono::milliseconds(std::max<int64_t>(1, ms));
    }
  }

  std::string ser_err;
  if (!job.args_payload.serialize(isolate, context, args[2], args[3], false, ser_err)) {
    v8::Local<v8::Value> err_obj = v8::Exception::TypeError(
        v8::String::NewFromUtf8(isolate, ser_err.c_str()).ToLocalChecked());
    (void)args[5].As<v8::Function>()->Call(context, v8::Undefined(isolate), 1, &err_obj);
    args.GetReturnValue().Set(0.0);
    return;
  }

  const uint64_t cb_id = state->next_callback_id++;
  job.callback_id = cb_id;
  CallbackPair pair;
  pair.resolve_fn.Reset(isolate, args[4].As<v8::Function>());
  pair.reject_fn.Reset(isolate, args[5].As<v8::Function>());
  state->main_callbacks.emplace(cb_id, std::move(pair));

  uint32_t to_spawn_index = 0;
  bool should_spawn_worker = false;
  const bool has_job_deadline = job.has_deadline;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (has_job_deadline) {
      ensure_watchdog_thread_started_locked(state);
    }
    state->shared->pending_jobs.push_back(std::move(job));
    const size_t q_depth = state->shared->pending_jobs.size();
    if (state->shared->spawned_workers < state->shared->configured_max_workers &&
        (state->shared->spawned_workers == 0u || q_depth > state->shared->spawned_workers)) {
      state->shared->spawned_workers += 1u;
      to_spawn_index = state->shared->spawned_workers;
      should_spawn_worker = true;
    }
  }

  if (should_spawn_worker) {
    state->worker_threads.emplace_back(&worker_isolate_thread_main, state->shared, to_spawn_index);
  }
  state->shared->cv.notify_one();
  if (has_job_deadline) {
    state->shared->watchdog_cv.notify_one();
  }
  args.GetReturnValue().Set(static_cast<double>(cb_id));
}

void v8_native_worker_pool_cancel_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  auto *runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
  if (runtime == nullptr || args.Length() < 1 || !args[0]->IsNumber()) {
    args.GetReturnValue().Set(false);
    return;
  }
  auto *state = static_cast<V8WorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (state == nullptr) {
    args.GetReturnValue().Set(false);
    return;
  }
  const double raw_id = args[0].As<v8::Number>()->Value();
  if (!std::isfinite(raw_id) || raw_id <= 0.0) {
    args.GetReturnValue().Set(false);
    return;
  }
  const uint64_t target_id = static_cast<uint64_t>(raw_id);
  std::string custom_detail;
  if (args.Length() >= 2 && args[1]->IsString()) {
    v8::String::Utf8Value s(isolate, args[1]);
    if (*s != nullptr && s.length() > 0) {
      custom_detail.assign(*s, static_cast<size_t>(s.length()));
    }
  }
  WorkerCancelReason reason = WorkerCancelReason::Aborted;
  if (args.Length() >= 3 && args[2]->IsNumber() &&
      static_cast<int>(args[2].As<v8::Number>()->Value()) == 2) {
    reason = WorkerCancelReason::Timeout;
  }

  bool cancelled = false;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    cancelled = cancel_worker_or_aot_job_locked(*state->shared, target_id, reason, custom_detail);
  }
  args.GetReturnValue().Set(cancelled);
}

void v8_native_worker_pool_ctl_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  auto *runtime = static_cast<V8Runtime *>(args.Data().As<v8::External>()->Value());
  if (runtime == nullptr) {
    args.GetReturnValue().SetUndefined();
    return;
  }
  auto *state = get_or_create_worker_pool_state(runtime);
  uint32_t max_w = 0;
  uint32_t spawned_w = 0;
  uint64_t completed = 0;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (args.Length() >= 1 && args[0]->IsNumber()) {
      const double raw = args[0].As<v8::Number>()->Value();
      if (std::isfinite(raw) && raw >= 1.0) {
        state->shared->configured_max_workers =
            static_cast<uint32_t>(std::clamp<int>(static_cast<int>(raw), 1, 16));
      }
    }
    max_w = state->shared->configured_max_workers;
    spawned_w = state->shared->spawned_workers;
    completed = state->shared->completed_task_count;
  }

  v8::Local<v8::Object> info = v8::Object::New(isolate);
  (void)info->Set(context, v8::String::NewFromUtf8Literal(isolate, "maxWorkers"), v8::Integer::NewFromUnsigned(isolate, max_w));
  (void)info->Set(context, v8::String::NewFromUtf8Literal(isolate, "activeWorkers"), v8::Integer::NewFromUnsigned(isolate, spawned_w));
  (void)info->Set(context, v8::String::NewFromUtf8Literal(isolate, "completedTasks"), v8::Number::New(isolate, static_cast<double>(completed)));
  (void)info->Set(context, v8::String::NewFromUtf8Literal(isolate, "mainOsThreadId"), v8::Number::New(isolate, static_cast<double>(current_os_thread_id())));
  args.GetReturnValue().Set(info);
}

void v8_native_aot_sync_dispatch_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  if (godottsx_is_shipping_security_tripped()) {
    args.GetReturnValue().SetUndefined();
    return;
  }
  ScopedAotInvocationLease aot_lease;
  if (!aot_lease.active || args.Length() < 1 || !args[0]->IsNumber()) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_750")));
    return;
  }

  const double raw_slot = args[0].As<v8::Number>()->Value();
  if (!std::isfinite(raw_slot) || raw_slot < 0.0 || raw_slot > 65535.0) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_750")));
    return;
  }
  const uint32_t slot_id = static_cast<uint32_t>(raw_slot);
  const int user_argc = args.Length() - 1;

  GodotTSXAotValue stack_argv[16];
  std::vector<GodotTSXAotValue> heap_argv;
  GodotTSXAotValue *argv_ptr = stack_argv;
  if (user_argc > 16) {
    heap_argv.resize(static_cast<size_t>(user_argc));
    argv_ptr = heap_argv.data();
  }

  std::vector<std::string> temp_utf8_strings;
  for (int i = 0; i < user_argc; ++i) {
    const v8::Local<v8::Value> value = args[i + 1];
    if (value->IsString() && temp_utf8_strings.empty()) {
      // 已写入 argv 的小字符串指针在整次同步调用内保持稳定。
      temp_utf8_strings.reserve(static_cast<size_t>(user_argc - i));
    }
    if (!extract_v8_aot_arg_value(isolate, context, value, argv_ptr[i], temp_utf8_strings, nullptr)) {
      return;
    }
  }

  GodotTSXAotValue out_res{};
  const int32_t rc = aot_lease.dispatch(
      slot_id, static_cast<int32_t>(user_argc), argv_ptr, &out_res, aot_lease.host_api);
  if (rc != 0) {
    isolate->ThrowException(v8::Exception::Error(v8::String::NewFromUtf8Literal(isolate, "E_751")));
    return;
  }

  switch (out_res.tag) {
    case 1u:
      args.GetReturnValue().Set(out_res.num);
      break;
    case 2u:
      args.GetReturnValue().Set(out_res.num != 0.0);
      break;
    case 3u: {
      v8::Local<v8::String> out_s;
      if (v8::String::NewFromUtf8(
              isolate,
              out_res.str_ptr != nullptr ? out_res.str_ptr : "",
              v8::NewStringType::kNormal,
              static_cast<int>(out_res.str_len))
              .ToLocal(&out_s)) {
        args.GetReturnValue().Set(out_s);
      }
      break;
    }
    default:
      args.GetReturnValue().SetUndefined();
      break;
  }
}

void v8_native_hotpatch_override_callback(const v8::FunctionCallbackInfo<v8::Value> &args) {
  v8::Isolate *isolate = args.GetIsolate();
  if (args.Length() < 2 || !args[0]->IsUint8Array() || !args[1]->IsUint8Array()) {
    args.GetReturnValue().Set(false);
    return;
  }
  v8::Local<v8::Uint8Array> payload_ua = args[0].As<v8::Uint8Array>();
  v8::Local<v8::Uint8Array> sig_ua = args[1].As<v8::Uint8Array>();
  if (sig_ua->ByteLength() != 64u || payload_ua->ByteLength() < 4u) {
    args.GetReturnValue().Set(false);
    return;
  }
  v8::Local<v8::Context> context = isolate->GetCurrentContext();
  auto read_bytes = [&](v8::Local<v8::Uint8Array> ua, std::vector<uint8_t> &out) -> bool {
    const size_t len = ua->ByteLength();
    out.resize(len);
    if (len == 0u) return true;
    v8::Local<v8::Value> buf_val;
    if (ua->Get(context, v8::String::NewFromUtf8Literal(isolate, "buffer")).ToLocal(&buf_val)) {
      std::shared_ptr<v8::BackingStore> store;
      size_t backing_len = 0u;
      if (buf_val->IsArrayBuffer()) {
        v8::Local<v8::ArrayBuffer> ab = buf_val.As<v8::ArrayBuffer>();
        if (!ab->WasDetached()) {
          store = ab->GetBackingStore();
          backing_len = ab->ByteLength();
        }
      } else if (buf_val->IsSharedArrayBuffer()) {
        v8::Local<v8::SharedArrayBuffer> sab = buf_val.As<v8::SharedArrayBuffer>();
        store = sab->GetBackingStore();
        backing_len = sab->ByteLength();
      }
      if (store && store->Data() != nullptr && ua->ByteOffset() + len <= backing_len) {
        std::memcpy(out.data(), static_cast<const uint8_t *>(store->Data()) + ua->ByteOffset(), len);
        return true;
      }
    }
    return false;
  };
  std::vector<uint8_t> payload_vec;
  std::vector<uint8_t> sig_vec;
  if (!read_bytes(payload_ua, payload_vec) || !read_bytes(sig_ua, sig_vec) || sig_vec.size() != 64u) {
    args.GetReturnValue().Set(false);
    return;
  }
  const bool applied = godottsx_apply_signed_hotpatch_class_overrides(
      payload_vec.data(),
      payload_vec.size(),
      sig_vec.data());
  args.GetReturnValue().Set(applied);
}

} // namespace

bool extract_v8_aot_arg_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> val,
    GodotTSXAotValue &dst,
    std::vector<std::string> &temp_utf8_strings,
    std::vector<std::shared_ptr<v8::BackingStore>> *out_pinned_stores) {
  dst = GodotTSXAotValue{};
  if (val.IsEmpty() || val->IsUndefined() || val->IsNull()) {
    dst.tag = 0u;
    return true;
  }
  if (val->IsNumber()) {
    dst.tag = 1u;
    dst.num = val.As<v8::Number>()->Value();
    return true;
  }
  if (val->IsBoolean()) {
    dst.tag = 2u;
    dst.num = val->BooleanValue(isolate) ? 1.0 : 0.0;
    return true;
  }
  if (val->IsString()) {
    v8::String::Utf8Value utf8(isolate, val);
    temp_utf8_strings.emplace_back(*utf8 != nullptr ? *utf8 : "", static_cast<size_t>(utf8.length()));
    const std::string &stored = temp_utf8_strings.back();
    dst.tag = 3u;
    dst.str_ptr = stored.data();
    dst.str_len = static_cast<uint32_t>(stored.size());
    return true;
  }
  // Unwrap StructArrayView (or any contiguous struct view exposing an own `.bytes` Uint8Array) zero-copy!
  if (val->IsObject() && !val->IsArrayBufferView()) {
    v8::Local<v8::Object> obj = val.As<v8::Object>();
    v8::Local<v8::String> bytes_key = v8::String::NewFromUtf8Literal(isolate, "bytes");
    bool has_own_bytes = false;
    v8::Local<v8::Value> bytes_val;
    if (obj->HasOwnProperty(context, bytes_key).To(&has_own_bytes) && has_own_bytes &&
        obj->Get(context, bytes_key).ToLocal(&bytes_val) && bytes_val->IsUint8Array()) {
      val = bytes_val;
    }
  }
  if (val->IsTypedArray()) {
    uint8_t tag = 0u;
    size_t elem_bytes = 0u;
    if (val->IsFloat32Array()) {
      tag = 4u;
      elem_bytes = sizeof(float);
    } else if (val->IsFloat64Array()) {
      tag = 5u;
      elem_bytes = sizeof(double);
    } else if (val->IsInt32Array()) {
      tag = 6u;
      elem_bytes = sizeof(int32_t);
    } else if (val->IsUint32Array()) {
      tag = 7u;
      elem_bytes = sizeof(uint32_t);
    } else if (val->IsUint8Array() || val->IsUint8ClampedArray()) {
      tag = 8u;
      elem_bytes = sizeof(uint8_t);
    }

    if (tag != 0u) {
      v8::Local<v8::TypedArray> ta = val.As<v8::TypedArray>();
      v8::Local<v8::Value> buf_val;
      std::shared_ptr<v8::BackingStore> store;
      size_t backing_byte_len = 0;
      if (ta->Get(context, v8::String::NewFromUtf8Literal(isolate, "buffer")).ToLocal(&buf_val)) {
        if (buf_val->IsArrayBuffer()) {
          v8::Local<v8::ArrayBuffer> ab = buf_val.As<v8::ArrayBuffer>();
          if (out_pinned_stores != nullptr && ab->IsResizableByUserJavaScript()) {
            isolate->ThrowException(v8::Exception::TypeError(v8::String::NewFromUtf8Literal(
                isolate,
                "JSB_AOT_RESIZABLE_ARRAYBUFFER_FORBIDDEN: Use fixed ArrayBuffer or SharedArrayBuffer for async AOT tasks.")));
            return false;
          }
          if (!ab->WasDetached()) {
            store = ab->GetBackingStore();
            backing_byte_len = ab->ByteLength();
          }
        } else if (buf_val->IsSharedArrayBuffer()) {
          v8::Local<v8::SharedArrayBuffer> sab = buf_val.As<v8::SharedArrayBuffer>();
          store = sab->GetBackingStore();
          backing_byte_len = sab->ByteLength();
        }
      }
      const size_t elem_len = ta->Length();
      const size_t byte_off = ta->ByteOffset();
      const size_t byte_len = ta->ByteLength();
      const bool bounds_valid =
          store &&
          store->Data() != nullptr &&
          byte_off <= backing_byte_len &&
          byte_len <= backing_byte_len - byte_off &&
          byte_len == elem_len * elem_bytes;
      uint8_t *base_bytes = bounds_valid
          ? (static_cast<uint8_t *>(store->Data()) + byte_off)
          : nullptr;
      const size_t valid_elem_len = bounds_valid ? elem_len : 0u;
      dst.tag = tag;
      dst.str_ptr = reinterpret_cast<const char *>(base_bytes);
      dst.str_len = static_cast<uint32_t>(
          std::min<size_t>(valid_elem_len, static_cast<size_t>(std::numeric_limits<uint32_t>::max())));
      if (out_pinned_stores != nullptr && store && bounds_valid) {
        out_pinned_stores->push_back(std::move(store));
      }
      return true;
    }
  }
  dst.tag = 0u;
  return true;
}

bool ensure_v8_aot_bridge_installed(v8::Isolate *isolate, v8::Local<v8::Context> context) {
  JSB_SCOPED_OBF_STR(bridge_sym, "__jsb_a", 0x71e2d3c4u);
  v8::Local<v8::String> key;
  if (!v8::String::NewFromUtf8(isolate, bridge_sym.c_str(), v8::NewStringType::kInternalized).ToLocal(&key)) {
    return false;
  }
  v8::Local<v8::Object> global = context->Global();
  bool already = false;
  if (global->HasOwnProperty(context, key).To(&already) && already) {
    return true;
  }
  v8::Local<v8::Function> fn;
  if (!v8::Function::New(context, v8_native_aot_sync_dispatch_callback).ToLocal(&fn)) {
    return false;
  }
  return global->DefineOwnProperty(
                    context,
                    key,
                    fn,
                    static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum))
      .FromMaybe(false);
}

bool ensure_v8_worker_and_parallel_aot_installed(
    V8Runtime *runtime,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context) {
  if (runtime == nullptr || isolate == nullptr || context.IsEmpty()) {
    return false;
  }
  (void)ensure_v8_aot_bridge_installed(isolate, context);

  v8::Local<v8::Object> global = context->Global();
  const auto ro_attrs = static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum);

  auto install_fn = [&](const char *sym_str, v8::FunctionCallback cb, v8::Local<v8::Value> data) -> bool {
    v8::Local<v8::String> key;
    if (!v8::String::NewFromUtf8(isolate, sym_str, v8::NewStringType::kInternalized).ToLocal(&key)) {
      return false;
    }
    bool already = false;
    if (global->HasOwnProperty(context, key).To(&already) && already) {
      return true;
    }
    v8::Local<v8::Function> fn;
    if (!v8::Function::New(context, cb, data).ToLocal(&fn)) {
      return false;
    }
    return global->DefineOwnProperty(context, key, fn, ro_attrs).FromMaybe(false);
  };

  v8::Local<v8::External> ext_rt = v8::External::New(isolate, runtime);
  JSB_SCOPED_OBF_STR(sym_ap, "__jsb_ap", 0x31a4b2c9u);
  JSB_SCOPED_OBF_STR(sym_aa, "__jsb_aa", 0x42b5c3dau);
  JSB_SCOPED_OBF_STR(sym_wp, "__jsb_wp", 0x53c6d4ebu);
  JSB_SCOPED_OBF_STR(sym_wx, "__jsb_wx", 0x75e8f60du);
  JSB_SCOPED_OBF_STR(sym_wc, "__jsb_wc", 0x64d7e5fcu);
  JSB_SCOPED_OBF_STR(sym_ho, "__jsb_ho", 0x86f9071eu);

  const bool ok =
      install_fn(sym_ap.c_str(), v8_native_aot_parallel_for_callback, v8::Local<v8::Value>()) &&
      install_fn(sym_aa.c_str(), v8_native_aot_run_async_callback, ext_rt) &&
      install_fn(sym_wp.c_str(), v8_native_worker_pool_dispatch_callback, ext_rt) &&
      install_fn(sym_wx.c_str(), v8_native_worker_pool_cancel_callback, ext_rt) &&
      install_fn(sym_wc.c_str(), v8_native_worker_pool_ctl_callback, ext_rt) &&
      install_fn(sym_ho.c_str(), v8_native_hotpatch_override_callback, v8::Local<v8::Value>());

  bool has_tid = false;
  JSB_SCOPED_OBF_STR(k_tid_main, "__godottsxOsThreadId", 0x54a2b303u);
  v8::Local<v8::String> tid_key = v8::String::NewFromUtf8(isolate, k_tid_main.c_str()).ToLocalChecked();
  if (!global->HasOwnProperty(context, tid_key).To(&has_tid) || !has_tid) {
    (void)global->DefineOwnProperty(
        context,
        tid_key,
        v8::Number::New(isolate, static_cast<double>(current_os_thread_id())),
        ro_attrs);
  }
  return ok;
}

#endif // defined(GODOTTSX_WITH_V8)

void configure_v8_worker_pool_dev_bundle(
    V8Runtime *runtime,
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only) {
#if defined(GODOTTSX_WITH_V8)
  if (runtime == nullptr) {
    return;
  }
  auto *state = get_or_create_worker_pool_state(runtime);
  std::lock_guard<std::mutex> lock(state->shared->mutex);
  WorkerBundleSnapshot &b = state->shared->bundle;
  b.generation += 1;
  b.valid = true;
  b.is_protected_jse = false;
  if (!hot_update_only) {
    b.dev_module_sources.clear();
  }
  const Array keys = module_sources.keys();
  for (int64_t i = 0; i < keys.size(); ++i) {
    const String k = String(keys[i]);
    const CharString k_u8 = k.utf8();
    const Variant v = module_sources[keys[i]];
    std::string src_str;
    if (v.get_type() == Variant::PACKED_BYTE_ARRAY) {
      const PackedByteArray bytes = v;
      if (bytes.size() > 0) {
        src_str.assign(reinterpret_cast<const char *>(bytes.ptr()), static_cast<size_t>(bytes.size()));
      }
    } else {
      const CharString s_u8 = String(v).utf8();
      src_str.assign(s_u8.get_data(), static_cast<size_t>(s_u8.length()));
    }
    std::string mod_key(k_u8.get_data(), static_cast<size_t>(k_u8.length()));
    if (mod_key.size() > 3u && mod_key.compare(mod_key.size() - 3u, 3u, ".js") == 0) {
      b.dev_module_sources[mod_key.substr(0, mod_key.size() - 3u)] = src_str;
    }
    b.dev_module_sources[std::move(mod_key)] = std::move(src_str);
  }
  if (!parsed_manifest.is_empty()) {
    const String entry = String(parsed_manifest.get("entry", "entry.js"));
    const CharString e_u8 = entry.utf8();
    b.entry_module_utf8.assign(e_u8.get_data(), static_cast<size_t>(e_u8.length()));
  }
#else
  (void)runtime;
  (void)module_sources;
  (void)parsed_manifest;
  (void)hot_update_only;
#endif
}

void configure_v8_worker_pool_protected_bundle(
    V8Runtime *runtime,
    const String &archive_path,
    const Dictionary &parsed_manifest) {
#if defined(GODOTTSX_WITH_V8)
  if (runtime == nullptr) {
    return;
  }
  auto *state = get_or_create_worker_pool_state(runtime);
  std::lock_guard<std::mutex> lock(state->shared->mutex);
  WorkerBundleSnapshot &b = state->shared->bundle;
  b.generation += 1;
  b.valid = true;
  b.is_protected_jse = true;
  b.dev_module_sources.clear();
  const CharString a_u8 = archive_path.utf8();
  b.archive_path_utf8.assign(a_u8.get_data(), static_cast<size_t>(a_u8.length()));
  const String entry = String(parsed_manifest.get("entry", "_0.js"));
  const CharString e_u8 = entry.utf8();
  b.entry_module_utf8.assign(e_u8.get_data(), static_cast<size_t>(e_u8.length()));
#else
  (void)runtime;
  (void)archive_path;
  (void)parsed_manifest;
#endif
}

bool drain_v8_worker_pool_completions(V8Runtime *runtime) {
#if defined(GODOTTSX_WITH_V8)
  if (runtime == nullptr || !runtime->has_pending_worker_completions() || runtime->is_in_use()) {
    return false;
  }
  auto *state = static_cast<V8WorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (state == nullptr) {
    runtime->clear_worker_completions_flag();
    return false;
  }

  std::deque<CompletedAsyncJob> batch;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (state->shared->completed_jobs.empty()) {
      runtime->clear_worker_completions_flag();
      return false;
    }
    batch.swap(state->shared->completed_jobs);
    runtime->clear_worker_completions_flag();
  }

  v8::Isolate *isolate = runtime->get_v8_isolate_internal();
  v8::Global<v8::Context> *ctx_global = runtime->get_v8_context_internal();
  if (isolate == nullptr || ctx_global == nullptr) {
    return false;
  }

  v8::Isolate::Scope iso_scope(isolate);
  v8::HandleScope handle_scope(isolate);
  v8::Local<v8::Context> context = ctx_global->Get(isolate);
  v8::Context::Scope ctx_scope(context);
#if GODOTTSX_NATIVE_CALL_SPEED
  ScopedV8JsTurn turn_scope(runtime->get_typed_object_arena_internal());
#endif

  for (auto &comp : batch) {
    auto it = state->main_callbacks.find(comp.callback_id);
    if (it == state->main_callbacks.end()) {
      continue;
    }
    CallbackPair cb = std::move(it->second);
    state->main_callbacks.erase(it);

    v8::TryCatch try_catch(isolate);
    if (comp.ok) {
      v8::Local<v8::Value> res_val = v8::Undefined(isolate);
      bool deser_ok = true;
      std::string deser_err;
      if (comp.kind == CompletionKind::WorkerIsolateResult) {
        deser_ok = comp.worker_result_payload.deserialize(isolate, context, res_val, deser_err);
      } else {
        switch (comp.aot_result.tag) {
          case 1u:
            res_val = v8::Number::New(isolate, comp.aot_result.num);
            break;
          case 2u:
            res_val = v8::Boolean::New(isolate, comp.aot_result.num != 0.0);
            break;
          case 3u:
            res_val = v8::String::NewFromUtf8(
                          isolate,
                          comp.aot_owned_string.data(),
                          v8::NewStringType::kNormal,
                          static_cast<int>(comp.aot_owned_string.size()))
                          .ToLocalChecked();
            break;
          default:
            res_val = v8::Undefined(isolate);
            break;
        }
      }

      if (deser_ok) {
        v8::Local<v8::Function> resolve_local = cb.resolve_fn.Get(isolate);
        (void)resolve_local->Call(context, v8::Undefined(isolate), 1, &res_val);
      } else {
        v8::Local<v8::Value> err_val = v8::Exception::Error(
            v8::String::NewFromUtf8(isolate, deser_err.c_str()).ToLocalChecked());
        v8::Local<v8::Function> reject_local = cb.reject_fn.Get(isolate);
        (void)reject_local->Call(context, v8::Undefined(isolate), 1, &err_val);
      }
    } else {
      v8::Local<v8::Value> err_val = v8::Exception::Error(
          v8::String::NewFromUtf8(isolate, comp.error_message.c_str()).ToLocalChecked());
      v8::Local<v8::Function> reject_local = cb.reject_fn.Get(isolate);
      (void)reject_local->Call(context, v8::Undefined(isolate), 1, &err_val);
    }
  }

  isolate->PerformMicrotaskCheckpoint();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  runtime->flush_hookless_after_worker_turn();
#endif
  return true;
#else
  (void)runtime;
  return false;
#endif
}

void shutdown_v8_worker_pool(V8Runtime *runtime) {
#if defined(GODOTTSX_WITH_V8)
  if (runtime == nullptr) {
    return;
  }
  auto *state = static_cast<V8WorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (state == nullptr) {
    return;
  }
  runtime->set_worker_pool_state_raw(nullptr);
  runtime->clear_worker_completions_flag();

  std::vector<WorkerThreadPool::TaskID> wtp_tasks_to_wait;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    state->shared->shutting_down = true;
    state->shared->watchdog_poke = true;
    state->shared->owner_runtime = nullptr;
    state->shared->pending_jobs.clear();
    state->shared->completed_jobs.clear();
    for (auto &kv : state->shared->active_aot_jobs) {
      if (kv.second.state_flag) {
        kv.second.state_flag->store(1u, std::memory_order_release);
      }
    }
    state->shared->active_aot_jobs.clear();
    for (v8::Isolate *worker_iso : state->shared->active_worker_isolates) {
      if (worker_iso != nullptr) {
        worker_iso->TerminateExecution();
      }
    }
    wtp_tasks_to_wait.swap(state->shared->active_wtp_tasks);
  }
  state->shared->cv.notify_all();
  state->shared->watchdog_cv.notify_all();

  if (state->watchdog_thread.joinable()) {
    state->watchdog_thread.join();
  }

  for (auto &t : state->worker_threads) {
    if (t.joinable()) {
      t.join();
    }
  }
  state->worker_threads.clear();

  WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
  if (wtp != nullptr) {
    for (WorkerThreadPool::TaskID tid : wtp_tasks_to_wait) {
      if (tid != WorkerThreadPool::INVALID_TASK_ID) {
        (void)wtp->wait_for_task_completion(tid);
      }
    }
  }

  for (auto &kv : state->main_callbacks) {
    kv.second.resolve_fn.Reset();
    kv.second.reject_fn.Reset();
  }
  state->main_callbacks.clear();

  delete state;
#else
  (void)runtime;
#endif
}

} // namespace godot
