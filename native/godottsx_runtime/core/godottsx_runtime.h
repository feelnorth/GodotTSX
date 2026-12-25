#pragma once

#include "godottsx_build_config.h"
#include "godottsx_public_gdextension.h"
#include "godottsx_bundle_crypto.h"
#include "godottsx_typed_binding_registry.h"
#include "godottsx_runtime_payload_store.h"
#include "v8_runtime.h"
#if !GODOTTSX_RUNTIME_VARIANT_V8
#include "javascriptcore_runtime.h"
#include "quickjs_runtime.h"
#include "unsupported_native_runtime_backend.h"
#endif

#include <godot_cpp/classes/node.hpp>
#include <godot_cpp/classes/input_event.hpp>
#include <godot_cpp/classes/java_script_object.hpp>
#include <godot_cpp/classes/ref.hpp>
#include <godot_cpp/classes/ref_counted.hpp>
#include <godot_cpp/templates/hash_map.hpp>
#include <godot_cpp/templates/hash_set.hpp>
#include <godot_cpp/variant/array.hpp>
#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>
#include <godot_cpp/variant/variant.hpp>

#include <vector>
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
#include <memory>
#include <optional>
#include <utility>
#include <variant>
#endif

#ifndef JSB_GDCLASS
#define JSB_GDCLASS_IMPL(m_class, m_inherits) GDCLASS(m_class, m_inherits)
#define JSB_GDCLASS(m_class, m_inherits) JSB_GDCLASS_IMPL(m_class, m_inherits)
#endif

namespace godot {

class GodotTSXRuntime : public Node {
  JSB_GDCLASS(GodotTSXRuntime, Node)

public:
  using ScriptLanguageDebugSnapshotProvider = Dictionary (*)();
  using ScriptLanguageDebugSnapshotUpdater = void (*)(const Dictionary &snapshot);
  using ScriptLanguageDebugSnapshotClearer = void (*)();

  GodotTSXRuntime();
  ~GodotTSXRuntime() override;

  static void set_script_language_debug_bridge(
      ScriptLanguageDebugSnapshotProvider provider,
      ScriptLanguageDebugSnapshotUpdater updater,
      ScriptLanguageDebugSnapshotClearer clearer);

  void initialize_runtime(const Dictionary &options);
  Dictionary load_bundle_manifest(const Dictionary &manifest);
  bool is_bundle_manifest_loaded(const String &manifest_path) const;
  Dictionary dispatch_behaviour_event(const Dictionary &event);
  Dictionary register_ts_instance(const Dictionary &payload);
  Dictionary unregister_ts_instance(const String &handle);
  bool register_native_ts_instance(const Dictionary &payload, Dictionary &result);
  void unregister_native_ts_instance(
      const String &handle,
      void *cached_fast_rec = nullptr,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  enum class NativeFastRegisterStartStatus : uint8_t {
    DECLINED_TO_SLOW = 0,
    OK = 1,
    OBJECT_REGISTER_FAILED = 2,
    INSTANCE_REGISTER_FAILED = 3,
  };
  struct NativeFastRegisterStartCallbacks {
    void (*on_registered)(void *ctx, void *fast_record_ptr) = nullptr;
    void *ctx = nullptr;
  };
  NativeFastRegisterStartStatus register_and_start_native_ts_instance_fast(
      Object *owner_object,
      uint64_t known_owner_id,
      bool known_node,
      const String &handle,
      const String &class_name,
      const String &manifest_path,
      const String &source_path,
      const String &owner_kind,
      const Dictionary *source_member_lines,
      bool plain_source_lines,
      const NativeFastRegisterStartCallbacks &callbacks,
      std::unique_ptr<Dictionary> &out_failure,
      uint32_t known_typed_class_id = 0,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0,
      void *known_owner_record_hint = nullptr);
  void *try_prebind_borrowed_node_owner_fast(Object *owner_object, uint32_t typed_class_id);
  static inline std::atomic<GodotTSXRuntime *> s_single_canonical_runtime{nullptr};
  _FORCE_INLINE_ static bool try_dispatch_script_instance_delta_fused_fast(
      GodotTSXRuntime *cached_runtime_ptr,
      void *cached_fast_rec,
      uint32_t method_id,
      double delta,
      bool &out_dispatched_in_call);
  bool call_typed_delta_lifecycle_cached_fast(
      void *cached_fast_rec,
      uint32_t method_id,
      double delta);
  bool call_typed_exit_tree_cached_fast(void *cached_fast_rec);
  void call_typed_delta_lifecycle_fast(
      const String &instance_handle,
      void *cached_fast_rec,
      uint32_t method_id,
      double delta,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0);
  static void retain_fast_record_ref(void *raw) noexcept;
  static void release_fast_record_ref(void *raw) noexcept;
  static bool is_live_runtime_ptr(const GodotTSXRuntime *ptr) noexcept;
  void register_process_script_instance();
  void unregister_process_script_instance();
  void refresh_runtime_process_mode();
#endif
  Dictionary call_ts_instance(const String &event_type, const Dictionary &payload);
  Dictionary call_typed_lifecycle(const String &instance_handle, int64_t method_id, const Array &args);
  void call_typed_delta_lifecycle_compact(const String &instance_handle, uint32_t method_id, double delta);
  bool read_exported_field(const String &handle, const StringName &name, Variant::Type type, Variant &out);
  void call_typed_lifecycle(
      const String &instance_handle,
      uint32_t method_id,
      const Variant **args,
      int arg_count,
      void *cached_fast_rec = nullptr,
      const char *ascii_handle = nullptr,
      uint32_t ascii_handle_len = 0);
  Dictionary reload_bundle();
  Dictionary get_runtime_snapshot() const;
  Dictionary get_runtime_health() const;
  Dictionary get_runtime_stability_report() const;
  Dictionary get_methodbind_ptrcall_report() const;
  Dictionary get_variant_cell_store_report() const;
#if GODOTTSX_ENABLE_TEST_PROBES
  Dictionary run_reload_transaction_failure_probe(
      const String &failure_stage,
      int64_t failure_ordinal = 0,
      bool fail_rollback = false);
  Dictionary run_v8_native_variant_cross_runtime_typed_call_probe(
      GodotTSXRuntime *source_runtime);
  Dictionary run_v8_typed_object_arena_probe(
      GodotTSXRuntime *other_runtime,
      const Variant &signal_reconnect_target = Variant());
  Dictionary run_typed_handle_store_exhaustion_probe();
  Dictionary run_engine_object_host_probe(
      Object *external_object,
      const Ref<RefCounted> &external_refcounted);
#endif
#if GODOTTSX_ENABLE_NATIVE_VARIANT_TESTS
  Dictionary run_native_variant_arena_self_test();
#endif
#if defined(DEBUG_ENABLED) || GODOTTSX_ENABLE_TEST_PROBES
  Dictionary run_v8_native_variant_container_self_test(int stress_wrapper_count);
#endif
#ifdef DEBUG_ENABLED
  Dictionary run_v8_native_variant_lifetime_self_test();
  Dictionary prepare_v8_native_variant_teardown_fixture(int wrapper_count);
#endif
  Dictionary run_native_binding_self_test();
  void run_runtime_gc();
#if !GODOTTSX_SHIPPING
  Dictionary compile_v8_module_bytecode(const String &module_source, const String &module_id);
  int64_t get_v8_cached_data_version_tag() const;
#endif
  Dictionary debug_snapshot() const;
  void set_language_managed_runtime(bool enabled);
  bool is_language_managed_runtime() const noexcept { return language_managed_runtime; }
  void tick_language_frame();
  Dictionary start_cdp_inspector(int32_t port = 9229, const String &host = "127.0.0.1", bool wait_for_debugger = false);
  Dictionary stop_cdp_inspector();
  Dictionary get_cdp_inspector_status() const;
  Dictionary set_hot_reload_watch_enabled(bool enabled, int64_t poll_interval_ms = 500);
  Dictionary get_hot_reload_status() const;
  Dictionary poll_hot_reload();
  Dictionary set_debug_breakpoint(const Dictionary &breakpoint);
  Dictionary clear_debug_breakpoint(const Dictionary &breakpoint);
  void clear_debug_breakpoints();
  Dictionary get_debug_protocol_snapshot() const;
  Dictionary pause_debugger(const Dictionary &reason);
  Dictionary resume_debugger();
  Dictionary step_debugger();
  Dictionary inspect_debug_variables(const Dictionary &query);
  Dictionary evaluate_debug_expression(const Dictionary &query);
#if !GODOTTSX_RUNTIME_VARIANT_V8
  Dictionary enable_quickjs_vm_debug_hook();
  Dictionary disable_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_debug_hook();
  Dictionary step_quickjs_vm_source_line();
  Array drain_quickjs_vm_debug_hook_events();
#endif
  Dictionary get_script_language_debug_snapshot() const;
  void record_runtime_diagnostic(const Dictionary &diagnostic);
  Array get_recent_diagnostics() const;
  Array get_recent_console_entries();
  void record_commercial_script_diagnostic(const Dictionary &diagnostic);
  void register_script_instance();
  void unregister_script_instance();
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bool uses_session_frame_timers() const;
  static GodotTSXRuntime *try_resolve_single_canonical_runtime(uint64_t *out_instance_id = nullptr);
  static void note_confirmed_at_canonical_main_path(GodotTSXRuntime *rt) noexcept;
#else
  bool uses_session_frame_timers() const { return false; }
#endif
  void dispose_runtime();
  void prepare_typed_abi_dispatcher(const Dictionary &options);
  Dictionary register_external_object(const String &handle, Object *object, const String &type_hint = String());
  void record_api_signal(const String &callback_id, const String &signal_name, const Array &args);
  void _on_api_signal_0(const String &callback_id, const String &signal_name);
  void _on_api_signal_1(const Variant &arg0, const String &callback_id, const String &signal_name);
  void _on_api_signal_2(const Variant &arg0, const Variant &arg1, const String &callback_id, const String &signal_name);
  void _on_api_signal_3(const Variant &arg0, const Variant &arg1, const Variant &arg2, const String &callback_id, const String &signal_name);
  void _on_api_signal_4(const Variant &arg0, const Variant &arg1, const Variant &arg2, const Variant &arg3, const String &callback_id, const String &signal_name);
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_PUBLIC_GDEXTENSION && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  void _on_scene_tree_node_removed();
#endif
  void _ready() override;
#if !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8)
  void _process(double delta) override;
  void _input(const Ref<InputEvent> &event) override;
#endif

protected:
  static void _bind_methods();
  void _notification(int what);

private:
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  void on_process_notification();
  static void complete_fused_delta_non_trivial_outcome_cold(
      void *runtime_ctx,
      void *fast_rec,
      uint32_t method_id,
      V8Runtime::NativeFastLifecycleOutcome &outcome);
  void finish_fused_clean_delta_variant_flush_cold(
      void *fast_rec,
      uint32_t method_id,
      double delta);
#if GODOTTSX_PUBLIC_GDEXTENSION
  void attach_watched_scene_tree();
  void detach_watched_scene_tree(bool allow_godot_disconnect);
  bool connect_watched_scene_tree_signal_now();
  static bool connect_watched_scene_tree_signal_thunk(void *raw);
  ObjectID watched_scene_tree_id;
  void *watched_scene_tree_owner = nullptr;
  bool watched_scene_tree_signal_connected = false;
#endif
#endif
  bool reject_v8_session_mutation(const String &operation);
  void maybe_auto_start_cdp_inspector();
  void maybe_auto_enable_hot_reload();
  Dictionary refresh_hot_reload_watch_mtimes();
  String resolve_hot_reload_entry_path(const Dictionary &manifest, const String &manifest_path) const;
  void dispose_runtime_internal(bool preserve_reload_state);
  bool initialized = false;
  bool deferred_free_scheduled = false;
  bool bundle_loaded = false;
  bool has_debug_breakpoints = false;
  bool cached_is_host_js_dispatcher = false;
  bool debugger_paused = false;
  bool debug_step_mode = false;
  bool active_backend_session_is_host = false;
  bool typed_bindings_installed = false;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bool runtime_process_enabled = false;
  bool is_at_canonical_main_path = false;
  bool canonical_main_path_checked = false;
  uint32_t fast_records_epoch = 1;
  uint32_t last_memory_sample_seq = 0;
  uint64_t last_session_timer_frame = uint64_t(-1);
  int active_process_script_instance_count = 0;
#endif
  int instance_count = 0;
  uint64_t dispatch_count = 0;
  uint64_t failed_dispatch_count = 0;
  uint64_t memory_sample_count = 0;
  uint64_t peak_memory_used_size = 0;
  uint64_t peak_malloc_size = 0;
  String bundle_name;
  static constexpr int history_capacity = 200;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  struct FastNativeScriptRecord {
    struct ColdData {
      mutable String handle;
      String class_name;
      String manifest_path;
      String source_path;
      String owner;
      mutable String node_path;
      Dictionary source_member_lines;
      ObjectID owner_object_id;
      String payload_object_handle;
      mutable std::unique_ptr<Dictionary> record_ref;
      bool has_source_member_lines = false;
      mutable bool dict_materialized = false;
      uint8_t ascii_handle_len = 0;
      char ascii_handle[120] = {};
    };
    // Hot _process / _physics_process fields packed into 56 bytes (contiguous slab).
    GodotTSXRuntime *owner_runtime = nullptr;
    uint64_t typed_object_handle = 0;
    V8Runtime::FastSlotHint v8_slot_hint{};
    uint32_t typed_class_id = 0;
    uint32_t generation_epoch = 0;
    mutable uint32_t ref_count = 0;
    bool active_in_map = false;
    bool plain_source_lines = true;
    bool from_slab = false;
    std::unique_ptr<ColdData> cold;

    const String &ensure_handle() const;
    Dictionary ensure_dictionary() const;
  };
  struct FastScriptRecordPool;
  static FastScriptRecordPool &fast_script_record_pool();
  static FastNativeScriptRecord *acquire_fast_script_record();
  static void recycle_fast_script_record(FastNativeScriptRecord *rec) noexcept;
  static void purge_fast_script_record_pool_cold() noexcept;

  class FastRecordRef {
  public:
    FastRecordRef() noexcept = default;
    FastRecordRef(std::nullptr_t) noexcept {}
    explicit FastRecordRef(FastNativeScriptRecord *p) noexcept : ptr_(p) {
      if (ptr_ != nullptr) ++ptr_->ref_count;
    }
    FastRecordRef(const FastRecordRef &o) noexcept : ptr_(o.ptr_) {
      if (ptr_ != nullptr) ++ptr_->ref_count;
    }
    FastRecordRef(FastRecordRef &&o) noexcept : ptr_(o.ptr_) { o.ptr_ = nullptr; }
    FastRecordRef &operator=(const FastRecordRef &o) noexcept {
      if (ptr_ != o.ptr_) {
        reset();
        ptr_ = o.ptr_;
        if (ptr_ != nullptr) ++ptr_->ref_count;
      }
      return *this;
    }
    FastRecordRef &operator=(FastRecordRef &&o) noexcept {
      if (this != &o) {
        reset();
        ptr_ = o.ptr_;
        o.ptr_ = nullptr;
      }
      return *this;
    }
    ~FastRecordRef() { reset(); }
    void reset() noexcept {
      if (ptr_ != nullptr) {
        FastNativeScriptRecord *old = ptr_;
        ptr_ = nullptr;
        if (--old->ref_count == 0) GodotTSXRuntime::recycle_fast_script_record(old);
      }
    }
    FastNativeScriptRecord *get() const noexcept { return ptr_; }
    FastNativeScriptRecord *operator->() const noexcept { return ptr_; }
    explicit operator bool() const noexcept { return ptr_ != nullptr; }
    bool operator==(std::nullptr_t) const noexcept { return ptr_ == nullptr; }
    bool operator!=(std::nullptr_t) const noexcept { return ptr_ != nullptr; }

  private:
    FastNativeScriptRecord *ptr_ = nullptr;
  };

  struct SnapshotKeyCache;

  struct LifecycleEvent {
    struct SlowFields {
      bool has_raw_dict = false;
      int64_t slow_method_id = 0;
      Dictionary raw_dict;
      String event_type;
      Variant payload;
      Variant record_ref;
      String handle;
    };
    std::unique_ptr<SlowFields> slow;
    FastRecordRef fast_record;
    double delta = 0.0;
    uint32_t method_id = 0;
    bool has_delta = false;
    static LifecycleEvent from_raw_dictionary(const Dictionary &dict) {
      LifecycleEvent ev;
      ev.slow = std::make_unique<SlowFields>();
      ev.slow->has_raw_dict = true;
      ev.slow->raw_dict = dict;
      return ev;
    }
    Dictionary to_dictionary(const SnapshotKeyCache *keys = nullptr) const;
  };

  struct LifecycleResult {
    struct SlowFields {
      bool has_raw_dict = false;
      Dictionary raw_dict;
      String event_type;
      String handle;
      Variant js_result;
      Variant last_error;
    };
    std::unique_ptr<SlowFields> slow;
    FastRecordRef fast_record;
    uint64_t duration_usec = 0;
    uint8_t fast_method_id = 0;
    V8Runtime::FastLifecycleStatus fast_status = V8Runtime::FastLifecycleStatus::FallbackOrDecoded;
    static LifecycleResult from_raw_dictionary(const Dictionary &dict) {
      LifecycleResult res;
      res.slow = std::make_unique<SlowFields>();
      res.slow->has_raw_dict = true;
      res.slow->raw_dict = dict;
      return res;
    }
    Dictionary to_dictionary(const SnapshotKeyCache *keys = nullptr) const;
  };

  template <typename Record>
  class RecentHistory {
  public:
    void push(Record &&entry) {
      if (entries.size() < history_capacity) {
        if (entries.empty()) entries.reserve(history_capacity);
        entries.push_back(std::move(entry));
        return;
      }
      auto retired = std::exchange(entries[oldest], std::move(entry));
      oldest = (oldest + 1) % history_capacity;
    }

    void push(const Dictionary &dict) {
      push(Record::from_raw_dictionary(dict));
    }

    Record *try_acquire_fast_slot(FastNativeScriptRecord *rec_ptr) {
      if (entries.size() < history_capacity) {
        if (entries.empty()) entries.reserve(history_capacity);
        entries.emplace_back();
        Record &added = entries.back();
        added.fast_record = FastRecordRef(rec_ptr);
        return &added;
      }
      Record &existing = entries[oldest];
      if (existing.slow != nullptr) {
        existing.slow.reset();
      }
      oldest = (oldest + 1) % history_capacity;
      if (existing.fast_record.get() != rec_ptr) {
        existing.fast_record = FastRecordRef(rec_ptr);
      }
      return &existing;
    }

    int64_t size() const { return int64_t(entries.size()); }

    void clear() {
      decltype(entries) retired;
      entries.swap(retired);
      oldest = 0;
    }

    Array snapshot(const SnapshotKeyCache *keys = nullptr) const {
      Array result;
      result.resize(size());
      for (size_t index = 0; index < entries.size(); ++index) {
        const Record &entry = entries[(oldest + index) % entries.size()];
        result[int64_t(index)] = (entry.slow != nullptr && entry.slow->has_raw_dict)
            ? entry.slow->raw_dict.duplicate(true)
            : entry.to_dictionary(keys);
      }
      return result;
    }

  private:
    std::vector<Record> entries;
    size_t oldest = 0;
  };

  RecentHistory<LifecycleEvent> recent_events;
  RecentHistory<LifecycleResult> recent_dispatch_results;
#else
  class RecentHistory {
  public:
    void push(const Dictionary &entry) {
      entries.push_back(entry);
      while (entries.size() > history_capacity) entries.remove_at(0);
    }
    int64_t size() const { return entries.size(); }
    void clear() { entries.clear(); }
    Array snapshot() const { return entries.duplicate(true); }

  private:
    Array entries;
  };

  RecentHistory recent_events;
  RecentHistory recent_dispatch_results;
#endif
  Array recent_diagnostics;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  class ConsoleEntryRing {
  public:
    struct Item {
      bool is_fast = false;
      V8Runtime::FastConsoleEntry fast;
      mutable std::unique_ptr<Variant> cached_or_raw;

      Dictionary to_dictionary() const {
        if (cached_or_raw != nullptr && cached_or_raw->get_type() == Variant::DICTIONARY) {
          return Dictionary(*cached_or_raw).duplicate(true);
        }
        if (!is_fast) {
          return Dictionary();
        }
        Array vals;
        const size_t n = fast.value_is_null.size();
        vals.resize(int64_t(n));
        for (size_t i = 0; i < n; ++i) {
          vals[int64_t(i)] = fast.value_is_null[i] != 0
              ? Variant()
              : Variant(String(fast.value_strings[i].c_str()));
        }
        Dictionary d;
        d["level"] = String(fast.level.c_str());
        d["message"] = String(fast.message.c_str());
        d["values"] = vals;
        d["timestamp"] = fast.timestamp;
        cached_or_raw = std::make_unique<Variant>(d);
        return d.duplicate(true);
      }

      Variant to_variant() const {
        if (is_fast || (cached_or_raw != nullptr && cached_or_raw->get_type() == Variant::DICTIONARY)) {
          return to_dictionary();
        }
        return cached_or_raw != nullptr ? cached_or_raw->duplicate(true) : Variant();
      }
    };

    void push_fast(V8Runtime::FastConsoleEntry &&entry) {
      Item item;
      item.is_fast = true;
      item.fast = std::move(entry);
      push_item(std::move(item));
    }

    void push_back(const Variant &raw) {
      Item item;
      item.is_fast = false;
      item.cached_or_raw = std::make_unique<Variant>(raw);
      push_item(std::move(item));
    }

    int64_t size() const { return int64_t(entries.size()); }

    void clear() {
      std::vector<Item> retired;
      entries.swap(retired);
      oldest = 0;
    }

    Array snapshot() const {
      Array result;
      result.resize(int64_t(entries.size()));
      for (size_t i = 0; i < entries.size(); ++i) {
        result[int64_t(i)] = entries[(oldest + i) % entries.size()].to_variant();
      }
      return result;
    }

  private:
    void push_item(Item &&item) {
      if (entries.size() < history_capacity) {
        if (entries.empty()) entries.reserve(history_capacity);
        entries.push_back(std::move(item));
        return;
      }
      entries[oldest] = std::move(item);
      oldest = (oldest + 1) % history_capacity;
    }

    std::vector<Item> entries;
    size_t oldest = 0;
  };
  mutable ConsoleEntryRing recent_console_entries;
  class CommercialDiagnosticRing {
  public:
    void push_back(const Dictionary &entry) {
      if (entries.size() < history_capacity) {
        if (entries.empty()) entries.reserve(history_capacity);
        entries.push_back(entry);
        return;
      }
      if (*reinterpret_cast<const uintptr_t *>(entries[oldest]._native_ptr()) !=
          *reinterpret_cast<const uintptr_t *>(entry._native_ptr())) {
        entries[oldest] = entry;
      }
      oldest = (oldest + 1) % history_capacity;
    }
    void clear() {
      std::vector<Dictionary> retired;
      entries.swap(retired);
      oldest = 0;
    }
    Array snapshot() const {
      Array result;
      result.resize(int64_t(entries.size()));
      for (size_t i = 0; i < entries.size(); ++i) {
        result[int64_t(i)] = entries[(oldest + i) % entries.size()].duplicate(true);
      }
      return result;
    }
  private:
    std::vector<Dictionary> entries;
    size_t oldest = 0;
  };
  CommercialDiagnosticRing commercial_script_diagnostics;
#else
  Array recent_console_entries;
  Array commercial_script_diagnostics;
#endif
  Dictionary runtime_selection_options;
  Dictionary last_backend_session_teardown;
  Dictionary loaded_bundle_manifest;
  String loaded_bundle_manifest_path;
  Dictionary committed_bundle_source_image;
  mutable Dictionary script_records;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  HashMap<String, FastRecordRef> fast_script_records;
  String ev_start = "godot.behaviour.start";
  String ev_update = "godot.behaviour.update";
  String ev_physics_update = "godot.behaviour.physics_update";
  String ev_input = "godot.behaviour.input";
  String ev_dispose = "godot.behaviour.dispose";
  String ev_enter_tree = "godot.behaviour.enter_tree";
  String ev_unknown = "godot.behaviour.unknown";
  const String &lifecycle_event_type_ref(uint32_t method_id) const;
  void materialize_fast_script_records() const;
  void materialize_fast_script_record_for_handle(const String &handle, void *cached_fast_rec = nullptr) const;
#if GODOTTSX_ENABLE_TEST_PROBES
  mutable uint64_t materialized_fast_script_record_count = 0;
  mutable uint64_t materialize_fast_script_record_call_count = 0;
#endif
  void flush_buffered_v8_console_entries() const;
  void sync_fast_script_records_from_dictionary();
  void append_drained_console_entries(const Variant &drained);
  void append_fast_console_entries(std::vector<V8Runtime::FastConsoleEntry> &entries);
#endif
  Dictionary last_reload_result;
  bool language_managed_runtime = false;
  bool hot_reload_watch_enabled = false;
  int64_t hot_reload_poll_interval_ms = 500;
  uint64_t hot_reload_last_poll_msec = 0;
  uint64_t hot_reload_watched_manifest_mtime = 0;
  uint64_t hot_reload_watched_entry_mtime = 0;
  String hot_reload_watched_manifest_path;
  String hot_reload_watched_entry_path;
  Dictionary hot_reload_watched_module_stamps;
  uint64_t hot_reload_auto_trigger_count = 0;
  Dictionary last_hot_reload_result;
  Dictionary debug_breakpoints;
  Array recent_debug_hits;
  Dictionary debug_pause_reason;
#ifdef DEBUG_ENABLED
  Array test_packed_array_signature_overrides;
#endif
  String requested_runtime_engine =
      GODOTTSX_RUNTIME_VARIANT_V8 ? String("v8") : String("quickjs-ng");
  String native_runtime_platform =
      GODOTTSX_RUNTIME_VARIANT_V8 ? String("windows") : String("editor");
  String dispatcher_backend = "native-cpp";
  String engine_typed_host_mode = GODOTTSX_TYPED_HOST_MODE_NAME;
  String backend_selection_error;
  GodotTSXRuntimePayloadStore payload_store;
  GodotTSXTypedBindingRegistry typed_binding_registry;
  HashSet<uint64_t> backend_payload_handles;
  HashMap<uint64_t, uint64_t> host_js_event_object_handles;
  uint32_t host_js_event_next_sweep_threshold = 64;
  V8Runtime v8_backend;
#if GODOTTSX_RUNTIME_VARIANT_V8
  NativeJsRuntimeBackend *active_runtime_backend = &v8_backend;
#else
  QuickJsRuntime quickjs;
  JavaScriptCoreRuntime javascriptcore_backend;
  UnsupportedNativeRuntimeBackend nodejs_backend;
  NativeJsRuntimeBackend *active_runtime_backend = &quickjs;
#endif
  Dictionary input_mouse_down_edges;
  Dictionary input_mouse_up_edges;
  Dictionary input_touches;
  int64_t input_touch_start_edges = 0;
  uint32_t web_typed_abi_runtime_id = 0;
  NativeJsRuntimeBackend *typed_bindings_backend = nullptr;
  uint64_t last_reload_unix_ms = 0;
  uint64_t reload_count = 0;
  uint64_t reload_failure_count = 0;
  uint64_t reload_rollback_count = 0;
  bool reload_in_progress = false;
  String reload_transaction_state = "idle";
  uint64_t gc_run_count = 0;
  uint64_t last_gc_unix_ms = 0;
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  V8Runtime::MemorySample last_memory_sample;
#else
  Dictionary last_memory_sample;
#endif

  static ScriptLanguageDebugSnapshotProvider script_language_debug_snapshot_provider;
  static ScriptLanguageDebugSnapshotUpdater script_language_debug_snapshot_updater;
  static ScriptLanguageDebugSnapshotClearer script_language_debug_snapshot_clearer;

  Dictionary make_dispatch_error(const String &code, const String &message, const Dictionary &payload) const;
  Dictionary load_bundle_manifest_internal(
      const Dictionary &manifest,
      const Dictionary &source_image,
      Dictionary &out_source_image);
  Dictionary prepare_bundle_source_image(const Dictionary &manifest);
  Dictionary execute_bundle_source_image(
      const Dictionary &source_image,
      const Dictionary &selection_manifest,
      Dictionary &out_health_check);
  Dictionary reload_bundle_transaction(
      const Dictionary &candidate_manifest,
      const String &success_code);
  Dictionary preflight_reload_records(
      const Dictionary &records,
      Array &out_sorted_handles) const;
  Dictionary restore_reload_records(
      const Dictionary &records,
      const Array &sorted_handles,
      const String &phase,
      Dictionary &out_staged_records);
  Dictionary register_ts_instance_internal(
      const Dictionary &payload,
      bool publish_record, bool *success_without_receipt = nullptr);
  Dictionary unregister_ts_instance_internal(const String &handle, bool require_receipt);
  Dictionary teardown_reload_session();
  Dictionary finish_reload_transaction(
      const Dictionary &result,
      const String &state);
#if GODOTTSX_ENABLE_TEST_PROBES
  bool should_inject_reload_failure(
      const String &stage,
      int64_t ordinal) const;
#endif
#ifdef DEBUG_ENABLED
  Dictionary consume_test_packed_array_signature_override_environment();
  Dictionary apply_test_packed_array_signature_overrides(const Array &overrides);
#endif
  Dictionary make_dispatch_ok(const String &event_type, const Dictionary &payload, const Dictionary &js_result, uint64_t duration_usec) const;
  Dictionary make_dispatcher_stats() const;
  Dictionary attach_typed_object_metadata(Dictionary ref, Object *object);
  bool release_backend_payload_object_ref(const Variant &value);
  void release_backend_payload_handles();
  void sweep_dead_host_js_event_object_handles();
  uint64_t acquire_host_js_event_object_handle(
      Object *object,
      uint32_t class_id,
      std::vector<uint64_t> &transient_handles,
      bool *out_is_ref_counted = nullptr);
  Variant serialize_host_js_event_value(
      const Variant &value,
      std::vector<uint64_t> &transient_handles,
      int depth = 0);
  void release_transient_host_js_event_handles(
      const std::vector<uint64_t> &transient_handles);
  int32_t try_emit_host_js_signal_binary(
      const String &callback_id,
      const String &signal_name,
      const Variant *const *arg_ptrs,
      int64_t arg_count);
#if defined(WEB_ENABLED) && defined(GODOTTSX_COLOCATED_HOTUPDATE_VM)
 public:
  uint32_t get_web_typed_abi_runtime_id_colocated() const noexcept { return web_typed_abi_runtime_id; }
  uint64_t acquire_colocated_signal_object_handle(
      Object *object,
      uint32_t *out_class_id,
      bool *out_is_ref_counted);
  void release_colocated_signal_ref_handle(uint64_t handle);
 private:
#endif
  void record_api_signal_internal(
      const String &callback_id,
      const String &signal_name,
      const Array &args,
      bool binary_already_attempted);
  void register_builtin_typed_objects();
  NativeJsRuntimeBackend &runtime_backend();
  const NativeJsRuntimeBackend &runtime_backend() const;
  void call_typed_lifecycle_internal(const String &instance_handle, int64_t method_id,
      const Array &args, Dictionary *receipt, void *cached_fast_rec = nullptr);
  bool should_record_v8_lifecycle_history(bool has_receipt) const noexcept;
  bool should_record_host_js_signal_history() const noexcept;
  Dictionary call_runtime_function_at_safepoint(const String &function_name,
      const Dictionary &payload, bool script_instance_data = false, bool native_lifecycle = false,
      bool *success_without_receipt = nullptr, const Variant *input_event = nullptr);
  Dictionary evaluate_runtime_source_at_safepoint(const String &source, const String &filename);
  Dictionary set_runtime_global_json_at_safepoint(const String &name, const Variant &value,
      bool script_instance_data = false);
  Dictionary set_runtime_module_sources_at_safepoint(const String &name, const Dictionary &value);
  GodotTSXVariantCellError flush_variant_cell_releases_at_safepoint();
  String normalize_requested_runtime_engine(const Dictionary &options) const;
  String normalize_native_runtime_platform(const Dictionary &options) const;
  bool enforce_engine_typed_host_mode(const Dictionary &options);
  NativeJsRuntimeBackend *select_runtime_backend_instance(const String &engine);
  Array available_engines_for_runtime_platform(const String &platform) const;
  bool runtime_engine_supported_for_platform(const String &platform, const String &engine) const;
  String build_gate_for_runtime_backend(const String &platform, const String &engine) const;
  String artifact_kind_for_runtime_backend(const String &platform, const String &engine) const;
  String target_evidence_gate_for_runtime_backend(const String &platform, const String &engine) const;
  bool target_evidence_required_for_runtime_backend(const String &platform, const String &engine) const;
  bool target_evidence_matches_runtime_backend(const Dictionary &manifest, const String &platform, const String &engine) const;
  bool target_evidence_closed_for_runtime_backend(const String &platform, const String &engine, const Dictionary &backend) const;
  String target_evidence_status_for_runtime_backend(const String &platform, const String &engine, bool target_evidence_closed) const;
  Dictionary make_backend_selection_diagnostic() const;
  Dictionary select_runtime_backend() const;
  void switch_backend_session(
      NativeJsRuntimeBackend *selected_backend,
      bool host_dispatcher);
  void teardown_backend_session();
  void install_typed_bindings_if_initialized();
  void dispose_typed_bindings_if_installed();
  bool install_web_typed_abi_v2_session();
  void dispose_web_typed_abi_v2_session();
  Ref<JavaScriptObject> cached_web_event_receiver_root;
  Ref<JavaScriptObject> resolve_cached_web_event_receiver_root();
  bool call_cached_web_event_receiver(const String &serialized);
  void invalidate_web_event_receiver_cache();
  bool emit_web_ts_lifecycle_event(const String &event_type, const Dictionary &payload);
  Dictionary make_debug_probe_state(const String &event_type, const Dictionary &payload) const;
  String make_debug_breakpoint_key(const Dictionary &breakpoint) const;
  String debug_method_for_event(const String &event_type) const;
  bool is_breakpoint_line_in_method_range(const Dictionary &breakpoint, const Dictionary &payload, const String &event_type) const;
  int64_t normalize_debug_hit_condition(const Dictionary &breakpoint) const;
  Dictionary check_debug_breakpoint_hit(const String &event_type, const Dictionary &payload);
  Dictionary make_debugger_paused_event(const String &event_type, const Dictionary &payload, const Dictionary &hit);
  void record_diagnostic(const Dictionary &diagnostic);
  void collect_console_entries();
  void sample_runtime_memory();
#if GODOTTSX_RUNTIME_VARIANT_V8 && !(GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED)
  bool lifecycle_observations_pending = false;
  uint64_t last_compact_timer_pump_frame = UINT64_MAX;
#endif
  void load_source_maps_from_manifest(const Dictionary &manifest, const String &manifest_path);
  void publish_debug_snapshot(const Dictionary &snapshot) const;
  Dictionary make_debug_snapshot_from_pause(const String &event_type, const Dictionary &payload, const Dictionary &hit, const Dictionary &variables) const;
  Dictionary make_debug_snapshot_from_diagnostic(const Dictionary &diagnostic) const;
#if GODOTTSX_ENABLE_TEST_PROBES
  String reload_probe_failure_stage;
  int64_t reload_probe_failure_ordinal = -1;
  bool reload_probe_fail_rollback = false;
#endif
  String default_dispatcher_backend() const;
  void set_dispatcher_backend(const String &backend);
  bool is_host_js_dispatcher() const noexcept { return cached_is_host_js_dispatcher; }
  void wipe_staged_protected_modules() noexcept;
  std::vector<GodotTSXProtectedModuleEntry> staged_protected_modules;
};

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
_FORCE_INLINE_ bool GodotTSXRuntime::try_dispatch_script_instance_delta_fused_fast(
    GodotTSXRuntime *runtime,
    void *cached_fast_rec,
    uint32_t method_id,
    double delta,
    bool &out_dispatched_in_call) {
  if (runtime == nullptr || cached_fast_rec == nullptr) [[unlikely]] {
    return false;
  }
  if (s_single_canonical_runtime.load(std::memory_order_acquire) != runtime &&
      !is_live_runtime_ptr(runtime)) [[unlikely]] {
    return false;
  }
  auto *cand = static_cast<FastNativeScriptRecord *>(cached_fast_rec);
  if (cand->owner_runtime != runtime || !cand->active_in_map ||
      cand->generation_epoch != runtime->fast_records_epoch || !cand->plain_source_lines ||
      !runtime->initialized || !runtime->bundle_loaded ||
      runtime->active_runtime_backend != &runtime->v8_backend ||
      runtime->cached_is_host_js_dispatcher || runtime->has_debug_breakpoints ||
      runtime->debugger_paused || runtime->debug_step_mode ||
      runtime->v8_backend.is_debug_hook_enabled() ||
      runtime->v8_backend.has_cdp_ws_client_fast()) [[unlikely]] {
    return false;
  }
  out_dispatched_in_call = true;
  const int fused_res = runtime->v8_backend.try_dispatch_fused_clean_delta_turn_fast(
      cand->typed_class_id,
      cand->typed_object_handle,
      method_id,
      delta,
      cand->v8_slot_hint,
      runtime,
      cand,
      &GodotTSXRuntime::complete_fused_delta_non_trivial_outcome_cold);
  if (fused_res <= 0) [[unlikely]] {
    out_dispatched_in_call = false;
    return false;
  }
  if (fused_res == 1) [[likely]] {
    if (runtime->typed_binding_registry.variant_cells().flush_release_queue_at_safepoint() !=
        JSB_VARIANT_CELL_OK) [[unlikely]] {
      runtime->finish_fused_clean_delta_variant_flush_cold(cand, method_id, delta);
      return true;
    }
    runtime->dispatch_count += 1;
    if (const uint32_t clean_seq = runtime->v8_backend.peek_memory_sample_seq();
        clean_seq != 0 && clean_seq == runtime->last_memory_sample_seq) [[likely]] {
      runtime->memory_sample_count += 1;
    } else {
      runtime->sample_runtime_memory();
    }
  }
  return true;
}
#endif

} // namespace godot
