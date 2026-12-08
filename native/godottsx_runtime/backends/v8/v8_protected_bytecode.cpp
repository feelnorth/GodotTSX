#include "v8_runtime_internal.h"
#include "v8_worker_pool.h"
#include "../../core/godottsx_bundle_crypto.h"
#if GODOTTSX_SHIPPING
#include "v8_shipping_kernels_enc.inc"
#endif

#include <godot_cpp/variant/packed_byte_array.hpp>
#include <godot_cpp/variant/packed_string_array.hpp>

#include <cmath>
#include <cstring>
#include <limits>

namespace godot {

#if !GODOTTSX_SHIPPING
Dictionary V8Runtime::compile_module_bytecode(const String &module_source, const String &module_id) {
#if defined(GODOTTSX_WITH_V8)
  last_error.clear();
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return last_error.duplicate(true);
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  if (!drain_pending_jobs()) {
    return last_error.duplicate(true);
  }
  v8::TryCatch try_catch(v8_isolate);

  PackedStringArray raw_lines = module_source.split("\n");
  PackedStringArray filtered_lines;
  for (int64_t i = 0; i < raw_lines.size(); ++i) {
    const String trimmed = raw_lines[i].strip_edges();
    if (trimmed.begins_with("//# sourceMappingURL=") || trimmed.begins_with("//@ sourceMappingURL=")) {
      continue;
    }
    filtered_lines.push_back(raw_lines[i]);
  }
  const String clean_source = String("\n").join(filtered_lines);
  const String wrapped = String("(function(require, module, exports) {") + clean_source + String("\n});");

  v8::Local<v8::String> v8_src = make_v8_string(v8_isolate, wrapped);
  if (try_catch.HasCaught() || v8_src.IsEmpty()) {
    return make_exception_error("v8_bytecode_source_invalid", try_catch, module_id);
  }
  const int utf16_len = v8_src->Length();
  if (!v8_src->IsOneByte()) {
    return make_error(
        "v8_bytecode_requires_ascii_source",
        "Protected bytecode compiler requires ASCII-escaped module source (esbuild charset=ascii).",
        module_id);
  }

  v8::ScriptOrigin origin(make_v8_string(v8_isolate, module_id));
  v8::ScriptCompiler::Source compiler_source(v8_src, origin);
  v8::Local<v8::UnboundScript> unbound;
  if (!v8::ScriptCompiler::CompileUnboundScript(
          v8_isolate,
          &compiler_source,
          v8::ScriptCompiler::kEagerCompile)
          .ToLocal(&unbound)) {
    last_error = make_exception_error("v8_bytecode_compile_failed", try_catch, module_id);
    return last_error.duplicate(true);
  }

  std::unique_ptr<v8::ScriptCompiler::CachedData> cache(
      v8::ScriptCompiler::CreateCodeCache(unbound));
  if (!cache || cache->data == nullptr || cache->length <= 0) {
    return make_error("v8_bytecode_cache_empty", "V8 CreateCodeCache returned null or empty buffer.", module_id);
  }

  // Live build-time verification: consume the generated cache with sourceless blank padding.
  std::vector<uint8_t> blanks(static_cast<size_t>(utf16_len), static_cast<uint8_t>(' '));
  v8::Local<v8::String> dummy_str;
  if (!v8::String::NewFromOneByte(
          v8_isolate,
          blanks.data(),
          v8::NewStringType::kNormal,
          utf16_len)
          .ToLocal(&dummy_str)) {
    return make_error("v8_bytecode_dummy_alloc_failed", "Failed to allocate blank verification string.", module_id);
  }
  auto *verify_cached = new v8::ScriptCompiler::CachedData(
      cache->data,
      cache->length,
      v8::ScriptCompiler::CachedData::BufferNotOwned);
  v8::ScriptCompiler::Source verify_source(dummy_str, origin, verify_cached);
  v8::Local<v8::UnboundScript> verified_unbound;
  if (!v8::ScriptCompiler::CompileUnboundScript(
          v8_isolate,
          &verify_source,
          v8::ScriptCompiler::kConsumeCodeCache)
          .ToLocal(&verified_unbound) ||
      verify_source.GetCachedData() == nullptr ||
      verify_source.GetCachedData()->rejected) {
    return make_error(
        "v8_bytecode_self_verify_rejected",
        "Generated V8 bytecode failed sourceless kConsumeCodeCache self-verification.",
        module_id);
  }

  PackedByteArray out_bytes;
  out_bytes.resize(cache->length);
  std::memcpy(out_bytes.ptrw(), cache->data, static_cast<size_t>(cache->length));
  godottsx_secure_zero_memory(
      const_cast<uint8_t *>(cache->data),
      static_cast<size_t>(cache->length));

  Dictionary result;
  result["ok"] = true;
  result["moduleId"] = module_id;
  result["utf16Length"] = int64_t(utf16_len);
  result["versionTag"] = int64_t(v8::ScriptCompiler::CachedDataVersionTag());
  result["bytecode"] = out_bytes;
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked.", module_id);
#endif
}
#endif

#if defined(GODOTTSX_WITH_V8)
#if GODOTTSX_SHIPPING
#define JSB_BC_ERR(ship_code, dev_code, dev_msg) (ship_code), (ship_code)
#else
#define JSB_BC_ERR(ship_code, dev_code, dev_msg) (dev_code), (dev_msg)
#endif
#endif

Dictionary V8Runtime::install_bytecode_module_factories(
    const String &name,
    std::vector<GodotTSXProtectedModuleEntry> &modules) {
  struct WipeModulesOnExit final {
    std::vector<GodotTSXProtectedModuleEntry> &items;
    ~WipeModulesOnExit() {
      for (auto &m : items) {
        m.wipe_in_place();
      }
      items.clear();
    }
  } wipe_guard{modules};

#if defined(GODOTTSX_WITH_V8)
  const size_t total_modules = modules.size();
  last_error.clear();
  if (isolate == nullptr || context == nullptr) {
    if (!initialize()) {
      return last_error.duplicate(true);
    }
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  if (!drain_pending_jobs()) {
    return last_error.duplicate(true);
  }
  v8::TryCatch try_catch(v8_isolate);

#if GODOTTSX_NATIVE_CALL_SPEED
  struct BytecodeInstallTurnScope final {
    V8TypedObjectArena *arena_;
    explicit BytecodeInstallTurnScope(V8TypedObjectArena *arena) : arena_(arena) {
      if (arena_ != nullptr) arena_->begin_js_turn_fast();
    }
    ~BytecodeInstallTurnScope() {
      if (arena_ != nullptr) arena_->end_js_turn_fast();
    }
  } turn_scope(typed_object_arena);
#endif

  (void)ensure_v8_worker_and_parallel_aot_installed(this, v8_isolate, local_context);

  v8::Local<v8::Object> factories = v8::Object::New(v8_isolate);
  std::vector<uint8_t> blank_buffer;

  for (size_t i = 0; i < total_modules; ++i) {
    GodotTSXProtectedModuleEntry &entry = modules[i];
    std::vector<uint8_t> transient_bc;
    struct ScopedTransientWiper {
      std::vector<uint8_t> &buf;
      ~ScopedTransientWiper() {
        if (!buf.empty()) {
          godottsx_secure_zero_memory(buf.data(), buf.size());
          buf.clear();
        }
      }
    } transient_wiper{transient_bc};

    if (!godottsx_decrypt_protected_module_entry(entry, transient_bc) ||
        entry.module_id.is_empty() ||
        transient_bc.empty() ||
        transient_bc.size() > static_cast<size_t>(std::numeric_limits<int>::max()) ||
        entry.wrapped_utf16_length > static_cast<uint32_t>(std::numeric_limits<int>::max())) {
      entry.wipe_in_place();
      last_error = make_error(JSB_BC_ERR("E_740", "v8_bytecode_entry_invalid", "Bytecode module entry is empty or exceeds size limit."), entry.module_id);
      return last_error.duplicate(true);
    }

    v8::Local<v8::UnboundScript> unbound;
    if (entry.wrapped_utf16_length == 0u) {
      if (entry.require_sourceless_bytecode) {
        godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
        transient_bc.clear();
        last_error = make_error(JSB_BC_ERR("E_740", "v8_bytecode_required", "Sourceless V8 bytecode is required."), entry.module_id);
        return last_error.duplicate(true);
      }
      v8::Local<v8::String> code_str;
      const bool str_ok = v8::String::NewFromOneByte(
              v8_isolate,
              transient_bc.data(),
              v8::NewStringType::kNormal,
              static_cast<int>(transient_bc.size()))
              .ToLocal(&code_str);
      godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
      transient_bc.clear();
      if (!str_ok) {
        last_error = make_error(JSB_BC_ERR("E_741", "v8_protected_source_alloc_failed", "Cannot allocate encrypted module buffer."), entry.module_id);
        return last_error.duplicate(true);
      }
      v8::ScriptOrigin origin(make_v8_string(v8_isolate, entry.module_id));
      v8::ScriptCompiler::Source source(code_str, origin);
      if (!v8::ScriptCompiler::CompileUnboundScript(v8_isolate, &source).ToLocal(&unbound)) {
        last_error = make_exception_error(
            GODOTTSX_SHIPPING ? "E_742" : "v8_protected_source_compile_failed",
            try_catch,
            entry.module_id);
        return last_error.duplicate(true);
      }
    } else {
      if (blank_buffer.size() < entry.wrapped_utf16_length) {
        blank_buffer.assign(entry.wrapped_utf16_length, static_cast<uint8_t>(' '));
      }
      v8::Local<v8::String> dummy_str;
      if (!v8::String::NewFromOneByte(
              v8_isolate,
              blank_buffer.data(),
              v8::NewStringType::kNormal,
              static_cast<int>(entry.wrapped_utf16_length))
              .ToLocal(&dummy_str)) {
        last_error = make_error(JSB_BC_ERR("E_741", "v8_bytecode_dummy_alloc_failed", "Cannot allocate sourceless placeholder string."), entry.module_id);
        return last_error.duplicate(true);
      }

      v8::ScriptOrigin origin(make_v8_string(v8_isolate, entry.module_id));
      auto *cached_data = new v8::ScriptCompiler::CachedData(
          transient_bc.data(),
          static_cast<int>(transient_bc.size()),
          v8::ScriptCompiler::CachedData::BufferNotOwned);
      v8::ScriptCompiler::Source source(dummy_str, origin, cached_data);
      const bool compiled_ok = v8::ScriptCompiler::CompileUnboundScript(
              v8_isolate,
              &source,
              v8::ScriptCompiler::kConsumeCodeCache)
              .ToLocal(&unbound);
      const bool cache_rejected =
          (source.GetCachedData() == nullptr || source.GetCachedData()->rejected);

      // 单模块瞬时解密缓冲在 V8 消费后微秒级立即原地擦除，内存中永远不存在跨模块明文驻留
      godottsx_secure_zero_memory(transient_bc.data(), transient_bc.size());
      transient_bc.clear();
      transient_bc.shrink_to_fit();

      if (!compiled_ok) {
        last_error = make_exception_error(
            GODOTTSX_SHIPPING ? "E_742" : "v8_bytecode_deserialize_failed",
            try_catch,
            entry.module_id);
        return last_error.duplicate(true);
      }
      if (cache_rejected) {
        last_error = make_error(
            JSB_BC_ERR("E_743", "v8_bytecode_cache_rejected", "V8 rejected protected bytecode cache (version or startup flag mismatch)."),
            entry.module_id);
        return last_error.duplicate(true);
      }
    }

    v8::Local<v8::Script> bound_script = unbound->BindToCurrentContext();
    v8::Local<v8::Value> factory_val;
    if (!bound_script->Run(local_context).ToLocal(&factory_val) || !factory_val->IsFunction()) {
      last_error = try_catch.HasCaught()
          ? make_exception_error(GODOTTSX_SHIPPING ? "E_744" : "v8_bytecode_factory_eval_failed", try_catch, entry.module_id)
          : make_error(JSB_BC_ERR("E_744", "v8_bytecode_factory_not_function", "Bytecode module did not evaluate to a factory function."), entry.module_id);
      return last_error.duplicate(true);
    }

    const v8::Maybe<bool> prop_ok = factories->CreateDataProperty(
        local_context,
        make_v8_string(v8_isolate, entry.module_id),
        factory_val);
    if (prop_ok.IsNothing() || !prop_ok.FromJust()) {
      last_error = make_error(JSB_BC_ERR("E_745", "v8_bytecode_property_failed", "Cannot install module factory property."), entry.module_id);
      return last_error.duplicate(true);
    }
    if (entry.module_id.ends_with(".js")) {
      const String trimmed_id = entry.module_id.trim_suffix(".js");
      (void)factories->CreateDataProperty(
          local_context,
          make_v8_string(v8_isolate, trimmed_id),
          factory_val);
    }
  }

  const v8::Maybe<bool> global_ok = local_context->Global()->Set(
      local_context,
      make_v8_string(v8_isolate, name),
      factories);
  if (global_ok.IsNothing() || !global_ok.FromJust()) {
    last_error = make_error(JSB_BC_ERR("E_746", "v8_bytecode_global_install_failed", "Cannot install module factories onto globalThis."), name);
    return last_error.duplicate(true);
  }
  if (!drain_pending_jobs()) {
    return last_error.duplicate(true);
  }
#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bump_descriptor_mutation_epoch();
#endif
  memory_sample_dirty = true;
  evaluation_count += 1;

  Dictionary result;
  result["ok"] = true;
  result["moduleCount"] = int64_t(total_modules);
  return result;
#else
  return make_error("v8_runtime_dependency_missing", "V8 SDK is not linked.", name);
#endif
}

void V8Runtime::scrub_protected_bootstrap_globals() {
#if defined(GODOTTSX_WITH_V8)
  if (isolate == nullptr || context == nullptr) {
    return;
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8::TryCatch try_catch(v8_isolate);

  v8::Local<v8::Object> global = local_context->Global();
  JSB_SCOPED_OBF_STR(k_mf, "__jsb_mf", 0x1e70b38au);
  JSB_SCOPED_OBF_STR(k_fac, "__godottsxNativeModuleFactories", 0x2f81c49bu);
  JSB_SCOPED_OBF_STR(k_man, "__godottsxNativeBundleManifest", 0x3a92d50cu);
  JSB_SCOPED_OBF_STR(k_ins, "__godottsxNativeInstallCommonJsBundle", 0x4b03e61du);

  const char *keys[4] = { k_mf.c_str(), k_fac.c_str(), k_man.c_str(), k_ins.c_str() };
  for (const char *raw_k : keys) {
    v8::Local<v8::String> s_key;
    if (v8::String::NewFromUtf8(v8_isolate, raw_k).ToLocal(&s_key)) {
      (void)global->Delete(local_context, s_key);
    }
  }
#endif
}

#if GODOTTSX_SHIPPING && defined(GODOTTSX_WITH_V8)
bool v8_compile_and_run_encrypted_kernel(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    const uint8_t *enc_data,
    size_t enc_len,
    uint32_t seed_lo,
    uint32_t seed_hi,
    v8::Local<v8::Value> *out_result,
    bool scrub_heap_after) {
  if (v8_isolate == nullptr || enc_data == nullptr || enc_len == 0 ||
      enc_len > static_cast<size_t>(std::numeric_limits<int>::max())) {
    return false;
  }

  std::vector<uint8_t> plain(enc_len);
  std::vector<uint8_t> bc_vec;
  struct ScopedBufferZeroer {
    std::vector<uint8_t> &a;
    std::vector<uint8_t> &b;
    ~ScopedBufferZeroer() {
      if (!a.empty()) godottsx_secure_zero_memory(a.data(), a.size());
      if (!b.empty()) godottsx_secure_zero_memory(b.data(), b.size());
    }
  } zeroer{plain, bc_vec};

  uint32_t s0 = seed_lo;
  uint32_t s1 = seed_hi;
  for (size_t i = 0; i < enc_len; ++i) {
    s0 = static_cast<uint32_t>(s0 * 0x85ebca6bu + 0x9e3779b9u + static_cast<uint32_t>(i));
    s1 = static_cast<uint32_t>(((s1 << 13u) | (s1 >> 19u)) ^ s0);
    const uint8_t mask = static_cast<uint8_t>((s0 ^ (s1 >> 7u) ^ (s0 >> 16u)) & 0xffu);
    plain[i] = static_cast<uint8_t>(enc_data[i] ^ mask);
  }

  // Sourceless precompiled V8 CachedData branch ("V8BC" header, Win64):
  // ZERO JS source code ever enters RAM or V8 Script::source heap, AND zero runtime CreateCodeCache dependency!
  v8::EscapableHandleScope temp_scope(v8_isolate);
  v8::TryCatch temp_tc(v8_isolate);
  if (plain.size() > 16u) {
    uint32_t magic = 0u;
    std::memcpy(&magic, plain.data(), sizeof(uint32_t));
    if (magic == 0x56384243u) {
      uint32_t utf16_len = 0u;
      std::memcpy(&utf16_len, plain.data() + 4u, sizeof(uint32_t));
      if (utf16_len == 0u || utf16_len > 16u * 1024u * 1024u) {
        return false;
      }
      std::vector<uint8_t> blanks(static_cast<size_t>(utf16_len), static_cast<uint8_t>(' '));
      v8::Local<v8::String> blank_src;
      if (!v8::String::NewFromOneByte(
               v8_isolate,
               blanks.data(),
               v8::NewStringType::kNormal,
               static_cast<int>(utf16_len))
               .ToLocal(&blank_src) ||
          blank_src.IsEmpty()) {
        return false;
      }
      auto *cached = new v8::ScriptCompiler::CachedData(
          plain.data() + 8u,
          static_cast<int>(plain.size() - 8u),
          v8::ScriptCompiler::CachedData::BufferNotOwned);
      v8::ScriptOrigin empty_origin(v8::String::Empty(v8_isolate));
      v8::ScriptCompiler::Source consume_src(blank_src, empty_origin, cached);
      v8::Local<v8::UnboundScript> bc_unbound;
      const bool consumed_ok =
          v8::ScriptCompiler::CompileUnboundScript(
              v8_isolate,
              &consume_src,
              v8::ScriptCompiler::kConsumeCodeCache)
              .ToLocal(&bc_unbound) &&
          consume_src.GetCachedData() != nullptr &&
          !consume_src.GetCachedData()->rejected;
      godottsx_secure_zero_memory(plain.data(), plain.size());
      if (!consumed_ok || bc_unbound.IsEmpty()) {
        return false;
      }
      v8::Local<v8::Value> wrapper_val;
      if (!bc_unbound->BindToCurrentContext()->Run(local_context).ToLocal(&wrapper_val) ||
          !wrapper_val->IsFunction()) {
        return false;
      }
      v8::Local<v8::Value> undef = v8::Undefined(v8_isolate);
      v8::Local<v8::Value> argv[3] = { undef, undef, undef };
      v8::Local<v8::Value> val;
      if (!wrapper_val.As<v8::Function>()->Call(local_context, local_context->Global(), 3, argv).ToLocal(&val)) {
        return false;
      }
      if (scrub_heap_after) {
        v8_isolate->LowMemoryNotification();
      }
      if (out_result != nullptr) {
        *out_result = temp_scope.Escape(val);
      }
      return true;
    }
  }

  v8::Local<v8::String> temp_src;
  const bool alloc_ok = v8::String::NewFromOneByte(
      v8_isolate,
      plain.data(),
      v8::NewStringType::kNormal,
      static_cast<int>(enc_len)).ToLocal(&temp_src);
  godottsx_secure_zero_memory(plain.data(), plain.size());
  if (!alloc_ok || temp_src.IsEmpty()) {
    return false;
  }

  v8::ScriptOrigin empty_origin(v8::String::Empty(v8_isolate));
  v8::ScriptCompiler::Source compile_src(temp_src, empty_origin);
  v8::Local<v8::UnboundScript> temp_unbound;
  if (!v8::ScriptCompiler::CompileUnboundScript(
          v8_isolate,
          &compile_src,
          v8::ScriptCompiler::kEagerCompile)
          .ToLocal(&temp_unbound)) {
    return false;
  }
  v8::Local<v8::Value> val;
  if (!temp_unbound->BindToCurrentContext()->Run(local_context).ToLocal(&val)) {
    return false;
  }
  if (scrub_heap_after) {
    v8_isolate->LowMemoryNotification();
  }
  if (out_result != nullptr) {
    *out_result = temp_scope.Escape(val);
  }
  return true;
}

Dictionary V8Runtime::install_shipping_runtime_bootstraps() {
  last_error.clear();
  if (isolate == nullptr || context == nullptr) {
    return make_error("E_780", "E_780", "");
  }
  v8::Isolate *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  v8::Local<v8::Context> local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  v8::TryCatch try_catch(v8_isolate);

  if (!v8_compile_and_run_encrypted_kernel(
          v8_isolate,
          local_context,
          shipping_kernels::kCoreBootstrapData,
          shipping_kernels::kCoreBootstrapLen,
          shipping_kernels::kCoreBootstrapSeedLo,
          shipping_kernels::kCoreBootstrapSeedHi,
          nullptr,
          false)) {
    last_error = make_error("E_781", "E_781", "");
    return last_error.duplicate(true);
  }

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  const bool host_ok = v8_compile_and_run_encrypted_kernel(
      v8_isolate,
      local_context,
      shipping_kernels::kHostBootstrapSpeedData,
      shipping_kernels::kHostBootstrapSpeedLen,
      shipping_kernels::kHostBootstrapSpeedSeedLo,
      shipping_kernels::kHostBootstrapSpeedSeedHi,
      nullptr,
      true);
#else
  const bool host_ok = v8_compile_and_run_encrypted_kernel(
      v8_isolate,
      local_context,
      shipping_kernels::kHostBootstrapCompactData,
      shipping_kernels::kHostBootstrapCompactLen,
      shipping_kernels::kHostBootstrapCompactSeedLo,
      shipping_kernels::kHostBootstrapCompactSeedHi,
      nullptr,
      true);
#endif
  if (!host_ok || !drain_pending_jobs()) {
    last_error = make_error("E_782", "E_782", "");
    return last_error.duplicate(true);
  }

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  bump_descriptor_mutation_epoch();
#endif
  Dictionary ok_res;
  ok_res["ok"] = true;
  return ok_res;
}
#endif

} // namespace godot
