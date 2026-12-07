#include "v8_runtime_internal.h"
#include "../../core/godottsx_bundle_crypto.h"
#if GODOTTSX_SHIPPING
#include "v8_shipping_kernels_enc.inc"
#endif

#include <charconv>
#include <chrono>
#include <cmath>

namespace godot {

#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

namespace {

std::string v8_value_to_utf8_std_string(v8::Isolate *iso, v8::Local<v8::Value> value) {
  if (value->IsString()) {
    const auto str = value.As<v8::String>();
    const size_t ulen = str->Utf8LengthV2(iso);
    if (ulen == 0) return std::string();
    std::string out(ulen, '\0');
    str->WriteUtf8V2(iso, out.data(), ulen, v8::String::WriteFlags::kReplaceInvalidUtf8);
    return out;
  }
  v8::String::Utf8Value text(iso, value);
  return *text == nullptr ? std::string() : std::string(*text, size_t(text.length()));
}

std::string utf16_to_utf8_replace_invalid(const uint16_t *src, size_t len) {
  if (len == 0) return std::string();
  std::string out;
  out.reserve(len);
  for (size_t i = 0; i < len; ++i) {
    const uint16_t c = src[i];
    if (c < 0x80u) {
      out.push_back(static_cast<char>(c));
    } else if (c < 0x800u) {
      out.push_back(static_cast<char>(0xC0u | (c >> 6)));
      out.push_back(static_cast<char>(0x80u | (c & 0x3Fu)));
    } else if (c >= 0xD800u && c <= 0xDBFFu) {
      if (i + 1 < len && src[i + 1] >= 0xDC00u && src[i + 1] <= 0xDFFFu) {
        const uint32_t cp = 0x10000u +
            (((static_cast<uint32_t>(c) - 0xD800u) << 10) |
             (static_cast<uint32_t>(src[i + 1]) - 0xDC00u));
        out.push_back(static_cast<char>(0xF0u | (cp >> 18)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 12) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | ((cp >> 6) & 0x3Fu)));
        out.push_back(static_cast<char>(0x80u | (cp & 0x3Fu)));
        ++i;
      } else {
        out.append("\xEF\xBF\xBD", 3);
      }
    } else if (c >= 0xDC00u && c <= 0xDFFFu) {
      out.append("\xEF\xBF\xBD", 3);
    } else {
      out.push_back(static_cast<char>(0xE0u | (c >> 12)));
      out.push_back(static_cast<char>(0x80u | ((c >> 6) & 0x3Fu)));
      out.push_back(static_cast<char>(0x80u | (c & 0x3Fu)));
    }
  }
  return out;
}

bool parse_packed_fast_console_string(
    v8::Isolate *v8_isolate,
    v8::Local<v8::String> packed_str,
    std::vector<V8Runtime::FastConsoleEntry> &out_entries) {
  const uint32_t total_len = static_cast<uint32_t>(packed_str->Length());
  if (total_len < 1) {
    return false;
  }
  uint16_t stack_buf[2048];
  std::vector<uint16_t> heap_buf;
  uint16_t *buf = stack_buf;
  if (total_len > 2048) {
    heap_buf.resize(total_len);
    buf = heap_buf.data();
  }
  packed_str->WriteV2(v8_isolate, 0, total_len, buf);
  size_t pos = 0;
  const uint32_t count = buf[pos++];
  if (count == 0 || count > 8) {
    return false;
  }
  out_entries.reserve(out_entries.size() + count);
  for (uint32_t idx = 0; idx < count; ++idx) {
    if (pos >= total_len) break;
    const uint32_t lv_len = buf[pos++];
    if (pos + lv_len > total_len) break;
    std::string lv = utf16_to_utf8_replace_invalid(buf + pos, lv_len);
    pos += lv_len;

    if (pos >= total_len) break;
    const uint32_t msg_len = buf[pos++];
    if (pos + msg_len > total_len) break;
    std::string msg = utf16_to_utf8_replace_invalid(buf + pos, msg_len);
    pos += msg_len;

    if (pos >= total_len) break;
    const uint32_t ts_len = buf[pos++];
    if (ts_len == 0 || ts_len > 64 || pos + ts_len > total_len) break;
    char ts_ascii[65];
    for (uint32_t k = 0; k < ts_len; ++k) {
      ts_ascii[k] = static_cast<char>(buf[pos + k] & 0x7Fu);
    }
    ts_ascii[ts_len] = '\0';
    pos += ts_len;
    double ts_val = 0.0;
#if defined(_MSC_VER)
    (void)std::from_chars(ts_ascii, ts_ascii + ts_len, ts_val);
#else
    char *ts_end = nullptr;
    ts_val = std::strtod(ts_ascii, &ts_end);
    if (!std::isfinite(ts_val)) ts_val = 0.0;
#endif

    if (pos >= total_len) break;
    const uint32_t vlen = buf[pos++];
    if (vlen > 8) break;
    V8Runtime::FastConsoleEntry entry;
    entry.level = std::move(lv);
    entry.message = std::move(msg);
    entry.timestamp = ts_val;
    entry.value_strings.resize(vlen);
    entry.value_is_null.resize(vlen, 0);
    for (uint32_t j = 0; j < vlen; ++j) {
      if (pos >= total_len) break;
      const uint32_t tag = buf[pos++];
      if (tag == 0) {
        entry.value_is_null[j] = 1;
      } else {
        const uint32_t slen = tag - 1u;
        if (pos + slen > total_len) break;
        entry.value_strings[j] = utf16_to_utf8_replace_invalid(buf + pos, slen);
        pos += slen;
      }
    }
    out_entries.push_back(std::move(entry));
  }
  return true;
}

Array materialize_fast_console_entries_array(
    const std::vector<V8Runtime::FastConsoleEntry> &fast_entries) {
  Array out;
  out.resize(int64_t(fast_entries.size()));
  for (size_t idx = 0; idx < fast_entries.size(); ++idx) {
    const auto &fe = fast_entries[idx];
    Array vals;
    const size_t n = fe.value_is_null.size();
    vals.resize(int64_t(n));
    for (size_t j = 0; j < n; ++j) {
      vals[int64_t(j)] = fe.value_is_null[j] != 0
          ? Variant()
          : Variant(String(fe.value_strings[j].c_str()));
    }
    Dictionary d;
    d["level"] = String(fe.level.c_str());
    d["message"] = String(fe.message.c_str());
    d["values"] = vals;
    d["timestamp"] = fe.timestamp;
    out[int64_t(idx)] = d;
  }
  return out;
}

} // namespace

#if GODOTTSX_ENABLE_TEST_PROBES
void record_fast_console_drain_probe(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    void *&console_drain_script,
    uint64_t &console_drain_compiles,
    uint64_t &console_drain_cache_hits,
    uint64_t &console_drain_empty_replies,
    bool is_empty) {
  if (console_drain_script == nullptr) {
    v8::ScriptOrigin origin(v8::String::NewFromUtf8Literal(v8_isolate, "godottsx-v8-console-drain.js"));
    v8::Local<v8::Script> compiled;
    if (v8::Script::Compile(local_context, v8::String::NewFromUtf8Literal(v8_isolate,
            "(function(){ const entries = globalThis.__godottsxConsoleEntries || []; globalThis.__godottsxConsoleEntries = []; return JSON.stringify(entries); })()"),
            &origin).ToLocal(&compiled)) {
      console_drain_script = new v8::Global<v8::Script>(v8_isolate, compiled);
      ++console_drain_compiles;
    }
  } else {
    ++console_drain_cache_hits;
  }
  if (is_empty) {
    ++console_drain_empty_replies;
  }
}
#endif

bool parse_packed_fast_console_drain_box(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    std::vector<V8Runtime::FastConsoleEntry> &out_entries) {
  if (dispatch == nullptr || dispatch->drain_box.IsEmpty()) {
    return false;
  }
  const auto box = dispatch->drain_box.Get(v8_isolate);
  v8::Local<v8::Value> fresh_val, packed_val;
  if (!box->Get(local_context, 0).ToLocal(&fresh_val) || !fresh_val->IsArray() ||
      !box->Get(local_context, 1).ToLocal(&packed_val) || !packed_val->IsString()) {
    return false;
  }
  dispatch->verified_console_entries.Reset(v8_isolate, fresh_val.As<v8::Array>());
  return parse_packed_fast_console_string(v8_isolate, packed_val.As<v8::String>(), out_entries);
}

void flush_buffered_fast_console_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    std::vector<V8Runtime::FastConsoleEntry> &out_entries) {
  if (dispatch == nullptr || dispatch->flush_console_ring.IsEmpty() ||
      guard == nullptr || guard->epoch_words == nullptr || guard->epoch_words[6] == 0) {
    return;
  }
  v8::TryCatch tc(v8_isolate);
  const auto flush_fn = dispatch->flush_console_ring.Get(v8_isolate);
  const auto undef_recv = v8::Undefined(v8_isolate);
  uint32_t safety = 0;
  while (guard->epoch_words[6] > 0 && safety++ < 32) {
    v8::Local<v8::Value> chunk_val;
    if (!flush_fn->Call(local_context, undef_recv, 0, nullptr).ToLocal(&chunk_val) ||
        !chunk_val->IsString()) {
      break;
    }
    if (!parse_packed_fast_console_string(
            v8_isolate, chunk_val.As<v8::String>(), out_entries)) {
      break;
    }
  }
}

FastConsoleDrainStatus try_drain_fast_console_in_scope(
    v8::Isolate *v8_isolate,
    v8::Local<v8::Context> local_context,
    RegisteredLifecycleDispatch *dispatch,
    V8ContextGuardState *guard,
    bool debug_hook_enabled,
    uint64_t &evaluation_count,
    std::vector<V8Runtime::FastConsoleEntry> *out_entries
#if GODOTTSX_ENABLE_TEST_PROBES
    , void *&console_drain_script,
    uint64_t &console_drain_compiles,
    uint64_t &console_drain_cache_hits,
    uint64_t &console_drain_empty_replies
#endif
    , bool record_turn_probe) {
  if (debug_hook_enabled || dispatch == nullptr ||
      dispatch->json_object.IsEmpty() || dispatch->canonical_json_stringify.IsEmpty() ||
      dispatch->object_prototype.IsEmpty() || dispatch->array_prototype.IsEmpty()) {
    return FastConsoleDrainStatus::Declined;
  }
#if GODOTTSX_ENABLE_TEST_PROBES
  if (use_legacy_console_drain_for_probe()) return FastConsoleDrainStatus::Declined;
#endif
  const auto global = local_context->Global();
  if (guard != nullptr && guard->epoch_words != nullptr &&
      guard->epoch_words[0] != 0 &&
      guard->epoch_words[0] == guard->epoch_words[2] &&
      !dispatch->fast_console_drain.IsEmpty() &&
      !dispatch->verified_console_entries.IsEmpty()) {
    v8::Local<v8::Value> drain_arg = out_entries != nullptr
        ? v8::True(v8_isolate).As<v8::Value>()
        : v8::False(v8_isolate).As<v8::Value>();
    v8::Local<v8::Value> drain_res;
    if (dispatch->fast_console_drain.Get(v8_isolate)
            ->Call(local_context, v8::Undefined(v8_isolate), 1, &drain_arg)
            .ToLocal(&drain_res)) {
      if (drain_res->IsNull()) {
        if (record_turn_probe) {
#if GODOTTSX_ENABLE_TEST_PROBES
          record_fast_console_drain_probe(
              v8_isolate, local_context,
              console_drain_script, console_drain_compiles,
              console_drain_cache_hits, console_drain_empty_replies,
              /*is_empty=*/true);
#endif
          evaluation_count += 1;
        }
        return FastConsoleDrainStatus::Empty;
      }
      if (out_entries != nullptr && drain_res->IsInt32() &&
          drain_res.As<v8::Int32>()->Value() == 2) {
        if (record_turn_probe) {
#if GODOTTSX_ENABLE_TEST_PROBES
          record_fast_console_drain_probe(
              v8_isolate, local_context,
              console_drain_script, console_drain_compiles,
              console_drain_cache_hits, console_drain_empty_replies,
              /*is_empty=*/false);
#endif
          evaluation_count += 1;
        }
        return FastConsoleDrainStatus::Drained;
      }
      if (out_entries != nullptr && drain_res->IsArray() &&
          parse_packed_fast_console_drain_box(
              v8_isolate, local_context, dispatch, *out_entries)) {
        if (record_turn_probe) {
#if GODOTTSX_ENABLE_TEST_PROBES
          record_fast_console_drain_probe(
              v8_isolate, local_context,
              console_drain_script, console_drain_compiles,
              console_drain_cache_hits, console_drain_empty_replies,
              /*is_empty=*/false);
#endif
          evaluation_count += 1;
        }
        return FastConsoleDrainStatus::Drained;
      }
    }
    guard->epoch_words[2] = 0;
  }
  const auto decline = [&]() -> FastConsoleDrainStatus {
    if (guard != nullptr && guard->epoch_words != nullptr) {
      guard->epoch_words[2] = 0;
    }
    return FastConsoleDrainStatus::Declined;
  };
  if (global->IsProxy() || global->HasNamedLookupInterceptor()) {
    return decline();
  }
  const auto known_own_data = [&](v8::Local<v8::Object> obj,
                                  v8::Local<v8::String> key,
                                  v8::Local<v8::Value> &out) -> bool {
    return !obj->HasRealNamedCallbackProperty(local_context, key).FromMaybe(true) &&
        obj->HasRealNamedProperty(local_context, key).FromMaybe(false) &&
        obj->Get(local_context, key).ToLocal(&out);
  };
  v8::Local<v8::Value> gt_val;
  if (!known_own_data(global, dispatch->key_global_this.Get(v8_isolate), gt_val) ||
      !gt_val->StrictEquals(global)) {
    return decline();
  }
  const auto obj_proto = dispatch->object_prototype.Get(v8_isolate);
  const auto arr_proto = dispatch->array_prototype.Get(v8_isolate);
  const auto to_json_key = dispatch->key_to_json.Get(v8_isolate);
  if (!obj_proto->GetPrototype()->IsNull() ||
      !arr_proto->GetPrototype()->StrictEquals(obj_proto) ||
      obj_proto->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true) ||
      arr_proto->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true)) {
    return decline();
  }
  const auto json_obj = dispatch->json_object.Get(v8_isolate);
  v8::Local<v8::Value> cur_json;
  v8::Local<v8::Value> cur_stringify;
  if (!known_own_data(global, dispatch->key_json.Get(v8_isolate), cur_json) ||
      !cur_json->StrictEquals(json_obj) ||
      json_obj->IsProxy() || json_obj->HasNamedLookupInterceptor() ||
      !known_own_data(json_obj, dispatch->key_stringify.Get(v8_isolate), cur_stringify) ||
      !cur_stringify->StrictEquals(dispatch->canonical_json_stringify.Get(v8_isolate))) {
    return decline();
  }
  const auto console_key = dispatch->key_console_entries.Get(v8_isolate);
  v8::Local<v8::Value> entries_val;
  if (!known_own_data(global, console_key, entries_val) ||
      !entries_val->IsArray()) {
    return decline();
  }
  const auto arr = entries_val.As<v8::Array>();
  if (!arr->GetPrototype()->StrictEquals(arr_proto) ||
      arr->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true)) {
    return decline();
  }
  if (dispatch->verified_console_entries.IsEmpty() ||
      !arr->StrictEquals(dispatch->verified_console_entries.Get(v8_isolate))) {
    if (arr->IsProxy() || arr->IsApiWrapper() || arr->InternalFieldCount() != 0 ||
        arr->HasNamedLookupInterceptor() || arr->HasIndexedLookupInterceptor()) {
      return decline();
    }
    v8::PropertyAttribute len_attrs = v8::None;
    if (!arr->GetRealNamedPropertyAttributes(
            local_context, v8::String::NewFromUtf8Literal(v8_isolate, "length")).To(&len_attrs) ||
        (len_attrs & v8::ReadOnly) != 0) {
      return decline();
    }
    dispatch->verified_console_entries.Reset(v8_isolate, arr);
    if (!dispatch->bind_console_array.IsEmpty()) {
      v8::Local<v8::Value> bind_arg = arr;
      v8::Local<v8::Value> spec_res;
      (void)dispatch->bind_console_array.Get(v8_isolate)
          ->Call(local_context, global, 1, &bind_arg)
          .ToLocal(&spec_res);
    }
  }
  const uint32_t len = arr->Length();
  if (len == 0) {
    if (guard != nullptr && guard->epoch_words != nullptr) {
      guard->epoch_words[2] = guard->epoch_words[0];
    }
    if (record_turn_probe) {
#if GODOTTSX_ENABLE_TEST_PROBES
      record_fast_console_drain_probe(
          v8_isolate, local_context,
          console_drain_script, console_drain_compiles,
          console_drain_cache_hits, console_drain_empty_replies,
          /*is_empty=*/true);
#endif
      evaluation_count += 1;
    }
    return FastConsoleDrainStatus::Empty;
  }

  if (out_entries == nullptr || len > 8) {
    return decline();
  }
  v8::PropertyAttribute queue_attrs = v8::None;
  if (!global->GetRealNamedPropertyAttributes(local_context, console_key).To(&queue_attrs) ||
      (queue_attrs & v8::ReadOnly) != 0) {
    return decline();
  }

  std::vector<V8Runtime::FastConsoleEntry> parsed;
  parsed.reserve(len);
  const auto k_level = dispatch->key_level.Get(v8_isolate);
  const auto k_msg = dispatch->key_message.Get(v8_isolate);
  const auto k_vals = dispatch->key_values.Get(v8_isolate);
  const auto k_ts = dispatch->key_timestamp.Get(v8_isolate);

  for (uint32_t i = 0; i < len; ++i) {
    if (arr->HasRealNamedCallbackProperty(local_context, dispatch->idx_keys[i].Get(v8_isolate)).FromMaybe(true) ||
        !arr->HasRealIndexedProperty(local_context, i).FromMaybe(false)) {
      return decline();
    }
    v8::Local<v8::Value> item_val;
    if (!arr->Get(local_context, i).ToLocal(&item_val) ||
        !item_val->IsObject() || item_val->IsProxy() ||
        item_val->IsFunction() || item_val->IsArray()) {
      return decline();
    }
    const auto item = item_val.As<v8::Object>();
    const auto item_proto = item->GetPrototype();
    const bool valid_item_proto = item_proto->StrictEquals(obj_proto) ||
        (guard != nullptr && !guard->console_entry_prototype.IsEmpty() &&
            item_proto->StrictEquals(guard->console_entry_prototype.Get(v8_isolate)));
    if (item->IsApiWrapper() || item->InternalFieldCount() != 0 ||
        item->HasNamedLookupInterceptor() || item->HasIndexedLookupInterceptor() ||
        !valid_item_proto ||
        item->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true)) {
      return decline();
    }
    v8::Local<v8::Array> own_names;
    if (!item->GetOwnPropertyNames(
            local_context, static_cast<v8::PropertyFilter>(v8::ALL_PROPERTIES)).ToLocal(&own_names) ||
        own_names->Length() != 4) {
      return decline();
    }
    v8::Local<v8::Value> v_level, v_msg, v_vals, v_ts;
    if (!known_own_data(item, k_level, v_level) || !v_level->IsString() ||
        !known_own_data(item, k_msg, v_msg) || !v_msg->IsString() ||
        !known_own_data(item, k_vals, v_vals) || !v_vals->IsArray() ||
        !known_own_data(item, k_ts, v_ts) || !v_ts->IsNumber()) {
      return decline();
    }
    const double ts = v_ts.As<v8::Number>()->Value();
    if (!std::isfinite(ts)) {
      return decline();
    }
    const auto vals = v_vals.As<v8::Array>();
    const uint32_t vlen = vals->Length();
    if (vlen > 8 || vals->IsProxy() || vals->IsApiWrapper() || vals->InternalFieldCount() != 0 ||
        vals->HasNamedLookupInterceptor() || vals->HasIndexedLookupInterceptor() ||
        !vals->GetPrototype()->StrictEquals(arr_proto) ||
        vals->HasRealNamedProperty(local_context, to_json_key).FromMaybe(true)) {
      return decline();
    }
    V8Runtime::FastConsoleEntry entry;
    entry.level = v8_value_to_utf8_std_string(v8_isolate, v_level);
    entry.message = v8_value_to_utf8_std_string(v8_isolate, v_msg);
    entry.timestamp = ts;
    entry.value_strings.resize(vlen);
    entry.value_is_null.resize(vlen, 0);
    for (uint32_t j = 0; j < vlen; ++j) {
      if (vals->HasRealNamedCallbackProperty(local_context, dispatch->idx_keys[j].Get(v8_isolate)).FromMaybe(true)) {
        return decline();
      }
      if (!vals->HasRealIndexedProperty(local_context, j).FromMaybe(false)) {
        if (arr_proto->HasRealIndexedProperty(local_context, j).FromMaybe(true) ||
            obj_proto->HasRealIndexedProperty(local_context, j).FromMaybe(true)) {
          return decline();
        }
        entry.value_is_null[j] = 1;
        continue;
      }
      v8::Local<v8::Value> elem;
      if (!vals->Get(local_context, j).ToLocal(&elem)) {
        return decline();
      }
      if (elem->IsString()) {
        entry.value_strings[j] = v8_value_to_utf8_std_string(v8_isolate, elem);
      } else if (elem->IsUndefined() || elem->IsNull()) {
        entry.value_is_null[j] = 1;
      } else {
        return decline();
      }
    }
    parsed.push_back(std::move(entry));
  }

  v8::Local<v8::Array> fresh_arr = v8::Array::New(v8_isolate, 0);
  if (!global->Set(local_context, console_key, fresh_arr).FromMaybe(false)) {
    return decline();
  }
  dispatch->verified_console_entries.Reset(v8_isolate, fresh_arr);
  if (!dispatch->bind_console_array.IsEmpty()) {
    v8::Local<v8::Value> bind_arg = fresh_arr;
    v8::Local<v8::Value> spec_res;
    (void)dispatch->bind_console_array.Get(v8_isolate)
        ->Call(local_context, global, 1, &bind_arg)
        .ToLocal(&spec_res);
  }
  if (guard != nullptr && guard->epoch_words != nullptr) {
    guard->epoch_words[2] = guard->epoch_words[0];
  }
  if (out_entries->empty()) {
    *out_entries = std::move(parsed);
  } else {
    out_entries->reserve(out_entries->size() + parsed.size());
    for (auto &e : parsed) out_entries->push_back(std::move(e));
  }
  if (record_turn_probe) {
#if GODOTTSX_ENABLE_TEST_PROBES
    record_fast_console_drain_probe(
        v8_isolate, local_context,
        console_drain_script, console_drain_compiles,
        console_drain_cache_hits, console_drain_empty_replies,
        /*is_empty=*/false);
#endif
    evaluation_count += 1;
  }
  return FastConsoleDrainStatus::Drained;
}

#endif // defined(GODOTTSX_WITH_V8) && defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

uint32_t V8Runtime::get_buffered_fast_console_count() const noexcept {
#if defined(GODOTTSX_WITH_V8)
  const auto *guard = static_cast<const V8ContextGuardState *>(context_guard_state);
  return (guard != nullptr && guard->epoch_words != nullptr) ? guard->epoch_words[6] : 0u;
#else
  return 0u;
#endif
}

bool V8Runtime::flush_buffered_fast_console_entries(std::vector<FastConsoleEntry> &out_entries) {
  out_entries.clear();
  if (isolate == nullptr || context == nullptr || get_buffered_fast_console_count() == 0) {
    return true;
  }
#if defined(GODOTTSX_WITH_V8)
  if (typed_object_arena != nullptr && !typed_object_arena->is_owner_thread()) {
    return false;
  }
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  flush_buffered_fast_console_in_scope(v8_isolate, local_context, dispatch, guard, out_entries);
  return guard == nullptr || guard->epoch_words == nullptr || guard->epoch_words[6] == 0;
#else
  return false;
#endif
}

bool V8Runtime::try_drain_console_entries_fast(std::vector<FastConsoleEntry> &out_entries) {
  out_entries.clear();
  if (isolate == nullptr || context == nullptr) {
    return true;
  }
#if defined(GODOTTSX_WITH_V8)
  auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
  v8::Isolate::Scope isolate_scope(v8_isolate);
  v8::HandleScope handle_scope(v8_isolate);
  const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
  v8::Context::Scope context_scope(local_context);
  auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
  auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
  std::vector<FastConsoleEntry> tail_entries;
  const auto status = try_drain_fast_console_in_scope(
      v8_isolate, local_context, dispatch, guard, debug_hook_enabled, evaluation_count, &tail_entries
#if GODOTTSX_ENABLE_TEST_PROBES
      , console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies
#endif
      );
  if (status == FastConsoleDrainStatus::Declined) {
    return false;
  }
  flush_buffered_fast_console_in_scope(v8_isolate, local_context, dispatch, guard, out_entries);
  if (!tail_entries.empty()) {
    if (out_entries.empty()) {
      out_entries = std::move(tail_entries);
    } else {
      out_entries.reserve(out_entries.size() + tail_entries.size());
      for (auto &e : tail_entries) out_entries.push_back(std::move(e));
    }
  }
  return true;
#else
  return false;
#endif
}

#endif // defined(_WIN32) && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8

void V8Runtime::inject_console_capture() {
  if (isolate == nullptr || context == nullptr) {
    return;
  }
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  if (context_guard_state != nullptr && !debug_hook_enabled && !is_cdp_server_active()) {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    v8::Context::Scope context_scope(local_context);
    {
      v8::Local<v8::Value> c_val;
      if (local_context->Global()->Get(local_context, v8::String::NewFromUtf8Literal(v8_isolate, "console")).ToLocal(&c_val) &&
          c_val->IsObject()) {
        v8::Local<v8::Object> c_obj = c_val.As<v8::Object>();
        JSB_SCOPED_OBF_STR(k_orig_console, "__godottsxOrigConsole", 0x56a2b301u);
        v8::Local<v8::String> orig_key = v8::String::NewFromUtf8(v8_isolate, k_orig_console.c_str()).ToLocalChecked();
        bool has_orig = false;
        if (c_obj->HasOwnProperty(local_context, orig_key).To(&has_orig) && !has_orig) {
          v8::Local<v8::Object> orig_obj = v8::Object::New(v8_isolate);
          static constexpr const char *kMethods[] = {"log", "warn", "error", "info", "debug"};
          for (const char *m : kMethods) {
            v8::Local<v8::String> m_key = v8::String::NewFromUtf8(v8_isolate, m).ToLocalChecked();
            v8::Local<v8::Value> fn_val;
            if (c_obj->Get(local_context, m_key).ToLocal(&fn_val) && fn_val->IsFunction()) {
              (void)orig_obj->Set(local_context, m_key, fn_val);
            }
          }
          (void)c_obj->DefineOwnProperty(
              local_context,
              orig_key,
              orig_obj,
              static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum));
        }
      }
    }
    auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
    if (drain_pending_jobs()) {
      v8::TryCatch try_catch(v8_isolate);
      v8::Local<v8::Value> factory_val;
#if GODOTTSX_SHIPPING
      const bool cap_compiled_ok =
          v8_compile_and_run_encrypted_kernel(
              v8_isolate,
              local_context,
              shipping_kernels::kConsoleCaptureKernelData,
              shipping_kernels::kConsoleCaptureKernelLen,
              shipping_kernels::kConsoleCaptureKernelSeedLo,
              shipping_kernels::kConsoleCaptureKernelSeedHi,
              &factory_val,
              false) &&
          factory_val->IsFunction();
#else
      v8::ScriptOrigin origin(v8::String::NewFromUtf8Literal(v8_isolate, "godottsx-v8-console-capture.js"));
      v8::Local<v8::Script> script;
      static constexpr const char kConsoleCaptureKernelSource[] =
#include "v8_console_capture_js.inc"
          ;
      const bool cap_compiled_ok =
          v8::Script::Compile(
              local_context,
              v8::String::NewFromUtf8Literal(v8_isolate, kConsoleCaptureKernelSource),
              &origin)
              .ToLocal(&script) &&
          script->Run(local_context).ToLocal(&factory_val) &&
          factory_val->IsFunction();
#endif
      if (cap_compiled_ok) {
        v8::Local<v8::Value> c_arg = !guard->console_entry_factory.IsEmpty()
            ? guard->console_entry_factory.Get(v8_isolate).As<v8::Value>()
            : v8::Null(v8_isolate).As<v8::Value>();
        v8::Local<v8::Value> g_arg = !guard->console_entry_get_vals.IsEmpty()
            ? guard->console_entry_get_vals.Get(v8_isolate).As<v8::Value>()
            : v8::Null(v8_isolate).As<v8::Value>();
        v8::Local<v8::Value> p_arg = !guard->console_entry_prototype.IsEmpty()
            ? guard->console_entry_prototype.Get(v8_isolate).As<v8::Value>()
            : v8::Null(v8_isolate).As<v8::Value>();
        v8::Local<v8::Value> ep_arg = !guard->epoch_array.IsEmpty()
            ? guard->epoch_array.Get(v8_isolate).As<v8::Value>()
            : v8::Null(v8_isolate).As<v8::Value>();
        v8::Local<v8::Value> argv[] = { c_arg, g_arg, p_arg, ep_arg };
        v8::Local<v8::Value> res_val;
        bool ran = false;
        {
          ScopedV8JsTurn turn_scope(typed_object_arena);
          ran = factory_val.As<v8::Function>()->Call(local_context, local_context->Global(), 4, argv).ToLocal(&res_val);
        }
        if (ran && res_val->IsArray() && drain_pending_jobs()) {
          const auto arr = res_val.As<v8::Array>();
          v8::Local<v8::Value> s0, s1, s2, s3, s4;
          if (arr->Get(local_context, 0).ToLocal(&s0) && s0->IsFunction() &&
              arr->Get(local_context, 1).ToLocal(&s1) && s1->IsFunction() &&
              arr->Get(local_context, 2).ToLocal(&s2) && s2->IsObject() &&
              arr->Get(local_context, 3).ToLocal(&s3) && s3->IsFunction()) {
            guard->console_entry_factory.Reset(v8_isolate, s0.As<v8::Function>());
            guard->console_entry_get_vals.Reset(v8_isolate, s1.As<v8::Function>());
            guard->console_entry_prototype.Reset(v8_isolate, s2.As<v8::Object>());
            guard->bind_fast_console_push.Reset(v8_isolate, s3.As<v8::Function>());
            if (arr->Get(local_context, 4).ToLocal(&s4) && s4->IsFunction()) {
              JSB_SCOPED_OBF_STR(k_fast_log2_ts, "__godottsxFastLog2WithTs", 0x56a2b302u);
              (void)local_context->Global()->DefineOwnProperty(
                  local_context,
                  v8::String::NewFromUtf8(v8_isolate, k_fast_log2_ts.c_str()).ToLocalChecked(),
                  s4,
                  static_cast<v8::PropertyAttribute>(v8::ReadOnly | v8::DontDelete | v8::DontEnum));
            }
            if (auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
                dispatch != nullptr) {
              if (!dispatch->bind_console_get_vals.IsEmpty()) {
                v8::Local<v8::Value> bind_arg = s1;
                (void)dispatch->bind_console_get_vals.Get(v8_isolate)->Call(
                    local_context, local_context->Global(), 1, &bind_arg);
              }
              if (!dispatch->fast_console_push.IsEmpty()) {
                v8::Local<v8::Value> bind_args[2] = {
                  dispatch->fast_console_push.Get(v8_isolate),
                  !dispatch->fast_log2_direct.IsEmpty()
                      ? dispatch->fast_log2_direct.Get(v8_isolate).As<v8::Value>()
                      : v8::Null(v8_isolate).As<v8::Value>(),
                };
                (void)s3.As<v8::Function>()->Call(
                    local_context, local_context->Global(), 2, bind_args);
              }
            }
          }
          bump_descriptor_mutation_epoch();
          memory_sample_dirty = true;
          evaluation_count += 1;
          return;
        }
      }
    }
  }
#endif
#if GODOTTSX_SHIPPING && defined(GODOTTSX_WITH_V8)
  {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    v8::Context::Scope context_scope(local_context);
    (void)v8_compile_and_run_encrypted_kernel(
        v8_isolate,
        local_context,
        shipping_kernels::kConsoleCaptureFallbackData,
        shipping_kernels::kConsoleCaptureFallbackLen,
        shipping_kernels::kConsoleCaptureFallbackSeedLo,
        shipping_kernels::kConsoleCaptureFallbackSeedHi,
        nullptr,
        false);
  }
#else
  evaluate(
      "globalThis.__godottsxConsoleEntries = globalThis.__godottsxConsoleEntries || [];"
      "globalThis.console = globalThis.console || {};"
      "(function(){"
      "  function fmt(value) {"
      "    if (typeof value === 'string') return value;"
      "    try { return JSON.stringify(value); } catch (_) { return String(value); }"
      "  }"
      "  function capture(level, args) {"
      "    const len = args.length;"
      "    const ts = Date.now ? Date.now() : 0;"
      "    if (len === 1) {"
      "      const s0 = fmt(args[0]);"
      "      globalThis.__godottsxConsoleEntries.push({ level: level, message: s0 === undefined ? '' : s0, values: [s0], timestamp: ts });"
      "      return;"
      "    }"
      "    if (len === 2) {"
      "      const s0 = fmt(args[0]);"
      "      const s1 = fmt(args[1]);"
      "      globalThis.__godottsxConsoleEntries.push({ level: level, message: (s0 === undefined ? '' : s0) + ' ' + (s1 === undefined ? '' : s1), values: [s0, s1], timestamp: ts });"
      "      return;"
      "    }"
      "    const values = new Array(len);"
      "    for (let i = 0; i < len; i += 1) {"
      "      values[i] = fmt(args[i]);"
      "    }"
      "    globalThis.__godottsxConsoleEntries.push({ level: level, message: values.join(' '), values: values, timestamp: ts });"
      "  }"
      "  let orig = console.__godottsxOrigConsole;"
      "  if (!orig) {"
      "    orig = {"
      "      log: typeof console.log === 'function' ? console.log : null,"
      "      warn: typeof console.warn === 'function' ? console.warn : null,"
      "      error: typeof console.error === 'function' ? console.error : null,"
      "      info: typeof console.info === 'function' ? console.info : null,"
      "      debug: typeof console.debug === 'function' ? console.debug : null"
      "    };"
      "    try { Object.defineProperty(console, '__godottsxOrigConsole', { value: orig, configurable: false, enumerable: false, writable: false }); } catch (_) { console.__godottsxOrigConsole = orig; }"
      "  }"
      "  console.log = function(){ capture('log', arguments); if (orig.log) orig.log.apply(console, arguments); };"
      "  console.info = function(){ capture('log', arguments); if (orig.info) orig.info.apply(console, arguments); };"
      "  console.debug = function(){ capture('log', arguments); if (orig.debug) orig.debug.apply(console, arguments); };"
      "  console.warn = function(){ capture('warn', arguments); if (orig.warn) orig.warn.apply(console, arguments); };"
      "  console.error = function(){ capture('error', arguments); if (orig.error) orig.error.apply(console, arguments); };"
      "})();",
      "godottsx-v8-console-capture.js");
#endif
}

Array V8Runtime::drain_console_entries() {
  Array entries;
  if (isolate == nullptr || context == nullptr) {
    return entries;
  }
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  static const bool time_drain = std::getenv("GODOTTSX_CONSOLE_DRAIN_TIMING_PROBE") != nullptr;
  const auto began = time_drain ? std::chrono::steady_clock::now() : std::chrono::steady_clock::time_point();
#endif
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8
  {
    auto *v8_isolate = static_cast<v8::Isolate *>(isolate);
    v8::Isolate::Scope isolate_scope(v8_isolate);
    v8::HandleScope handle_scope(v8_isolate);
    const auto local_context = static_cast<v8::Global<v8::Context> *>(context)->Get(v8_isolate);
    v8::Context::Scope context_scope(local_context);
    auto *dispatch = static_cast<RegisteredLifecycleDispatch *>(registered_lifecycle_dispatch);
    auto *guard = static_cast<V8ContextGuardState *>(context_guard_state);
    std::vector<FastConsoleEntry> tail_entries;
    const auto status = try_drain_fast_console_in_scope(
        v8_isolate, local_context, dispatch, guard, debug_hook_enabled, evaluation_count, &tail_entries
#if GODOTTSX_ENABLE_TEST_PROBES
        , console_drain_script, console_drain_compiles, console_drain_cache_hits, console_drain_empty_replies
#endif
        );
    std::vector<FastConsoleEntry> fast_entries;
    flush_buffered_fast_console_in_scope(v8_isolate, local_context, dispatch, guard, fast_entries);
    if (status != FastConsoleDrainStatus::Declined) {
      if (!tail_entries.empty()) {
        if (fast_entries.empty()) {
          fast_entries = std::move(tail_entries);
        } else {
          fast_entries.reserve(fast_entries.size() + tail_entries.size());
          for (auto &e : tail_entries) fast_entries.push_back(std::move(e));
        }
      }
      if (!fast_entries.empty()) {
        entries = materialize_fast_console_entries_array(fast_entries);
      }
#if GODOTTSX_ENABLE_TEST_PROBES
      if (time_drain) {
        const auto elapsed = std::chrono::steady_clock::now() - began;
        console_drain_time_ns += uint64_t(std::chrono::duration_cast<std::chrono::nanoseconds>(elapsed).count());
      }
#endif
      return entries;
    }
    if (!fast_entries.empty()) {
      entries = materialize_fast_console_entries_array(fast_entries);
    }
  }
#endif
  String serialized = evaluate_internal(
      JSB_OBF_GD_STR(
          "(function(){ const entries = globalThis.__godottsxConsoleEntries || []; globalThis.__godottsxConsoleEntries = []; return JSON.stringify(entries); })()",
          0x56a2b303u),
      JSB_OBF_GD_STR("c_d.js", 0x56a2b304u), true);
  bool skip_parse = false;
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED
  skip_parse = serialized == "[]";
#if GODOTTSX_ENABLE_TEST_PROBES
  skip_parse = skip_parse && !use_legacy_console_drain_for_probe();
  if (skip_parse) {
    ++console_drain_empty_replies;
  }
#endif
#endif
  if (!skip_parse) {
    Variant parsed = JSON::parse_string(serialized);
    if (parsed.get_type() == Variant::ARRAY) {
      if (entries.is_empty()) {
        entries = parsed;
      } else {
        const Array parsed_arr = parsed;
        for (int64_t idx = 0; idx < parsed_arr.size(); ++idx) {
          entries.push_back(parsed_arr[idx]);
        }
      }
    }
  }
#if defined(GODOTTSX_WITH_V8) && GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_ENABLE_TEST_PROBES
  if (time_drain) {
    const auto elapsed = std::chrono::steady_clock::now() - began;
    console_drain_time_ns += uint64_t(std::chrono::duration_cast<std::chrono::nanoseconds>(elapsed).count());
  }
#endif
  return entries;
}

} // namespace godot
