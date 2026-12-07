#include "javascriptcore_worker_pool.h"
#include "javascriptcore_runtime.h"
#include "../../core/jsbradge_bundle_crypto.h"

#if defined(__APPLE__) || defined(JSBRADGE_JSC_HOST_SYNTAX_CHECK)
#include <JavaScriptCore/JavaScriptCore.h>
#include <godot_cpp/classes/worker_thread_pool.hpp>
#include <pthread.h>

#include <algorithm>
#include <atomic>
#include <chrono>
#include <cmath>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <deque>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <unordered_map>
#include <unordered_set>
#include <utility>
#include <vector>
#endif

namespace godot {

#if defined(__APPLE__) || defined(JSBRADGE_JSC_HOST_SYNTAX_CHECK)

namespace {

// 获取当前 Apple Mach / POSIX 原生线程 ID
uint64_t current_apple_os_thread_id() noexcept {
#if defined(__APPLE__)
  uint64_t tid = 0;
  (void)pthread_threadid_np(nullptr, &tid);
  if (tid != 0) {
    return tid;
  }
#endif
  return static_cast<uint64_t>(std::hash<std::thread::id>{}(std::this_thread::get_id()));
}

uint32_t default_jsc_worker_thread_count() noexcept {
  const unsigned int hw = std::thread::hardware_concurrency();
  if (hw <= 2u) {
    return 1u;
  }
  return static_cast<uint32_t>(std::min<unsigned int>(4u, hw - 1u));
}

// UTF-8 <-> JSStringRef 转换辅助
JSStringRef jsc_make_str(const char *utf8) {
  return JSStringCreateWithUTF8CString(utf8 != nullptr ? utf8 : "");
}

JSStringRef jsc_make_str_std(const std::string &utf8) {
  return JSStringCreateWithUTF8CString(utf8.c_str());
}

std::string jsc_str_to_utf8(JSStringRef str) {
  if (str == nullptr) {
    return {};
  }
  const size_t cap = JSStringGetMaximumUTF8CStringSize(str);
  if (cap <= 1u) {
    return {};
  }
  std::string buf(cap, '\0');
  const size_t written = JSStringGetUTF8CString(str, buf.data(), cap);
  if (written == 0u) {
    return {};
  }
  buf.resize(written - 1u);
  return buf;
}

std::string jsc_val_to_utf8(JSContextRef ctx, JSValueRef val) {
  if (ctx == nullptr || val == nullptr) {
    return {};
  }
  JSStringRef s = JSValueToStringCopy(ctx, val, nullptr);
  std::string out = jsc_str_to_utf8(s);
  if (s != nullptr) {
    JSStringRelease(s);
  }
  return out;
}

JSValueRef jsc_make_error_val(JSContextRef ctx, const std::string &msg) {
  JSStringRef s = jsc_make_str_std(msg);
  JSValueRef arg = JSValueMakeString(ctx, s);
  JSStringRelease(s);
  JSValueRef err = JSObjectMakeError(ctx, 1, &arg, nullptr);
  return err != nullptr ? err : arg;
}

void jsc_set_prop(JSContextRef ctx, JSObjectRef obj, const char *name, JSValueRef val) {
  if (ctx == nullptr || obj == nullptr || name == nullptr || val == nullptr) {
    return;
  }
  JSStringRef k = jsc_make_str(name);
  JSObjectSetProperty(ctx, obj, k, val, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(k);
}

JSValueRef jsc_get_prop(JSContextRef ctx, JSObjectRef obj, const char *name, JSValueRef *exc = nullptr) {
  if (ctx == nullptr || obj == nullptr || name == nullptr) {
    return JSValueMakeUndefined(ctx);
  }
  JSStringRef k = jsc_make_str(name);
  JSValueRef v = JSObjectGetProperty(ctx, obj, k, exc);
  JSStringRelease(k);
  return v;
}

bool jsc_has_prop(JSContextRef ctx, JSObjectRef obj, const char *name) {
  if (ctx == nullptr || obj == nullptr || name == nullptr) {
    return false;
  }
  JSStringRef k = jsc_make_str(name);
  const bool has = JSObjectHasProperty(ctx, obj, k);
  JSStringRelease(k);
  return has;
}

// ---------------------------------------------------------------------------
// 跨 JSContextGroup 零拷贝托管缓冲区注册表
// 使 Worker -> Main 返回及多轮跨线程流转全程走 JSObjectMakeArrayBufferWithBytesNoCopy
// ---------------------------------------------------------------------------
class JscManagedBufferRegistry {
 public:
  static JscManagedBufferRegistry &instance() {
    static JscManagedBufferRegistry reg;
    return reg;
  }

  std::shared_ptr<std::vector<uint8_t>> adopt_or_copy(const uint8_t *ptr, size_t byte_len) {
    if (byte_len == 0u || ptr == nullptr) {
      return std::make_shared<std::vector<uint8_t>>();
    }
    {
      std::lock_guard<std::mutex> lock(mutex_);
      auto it = by_ptr_.find(ptr);
      if (it != by_ptr_.end()) {
        std::shared_ptr<std::vector<uint8_t>> pinned = it->second.lock();
        if (pinned && pinned->size() == byte_len) {
          return pinned;
        }
      }
    }
    auto fresh = std::make_shared<std::vector<uint8_t>>(ptr, ptr + byte_len);
    register_holder(fresh);
    return fresh;
  }

  void register_holder(const std::shared_ptr<std::vector<uint8_t>> &holder) {
    if (!holder || holder->empty()) {
      return;
    }
    std::lock_guard<std::mutex> lock(mutex_);
    by_ptr_[holder->data()] = holder;
  }

  void unregister_ptr(const void *ptr) {
    if (ptr == nullptr) {
      return;
    }
    std::lock_guard<std::mutex> lock(mutex_);
    auto it = by_ptr_.find(ptr);
    if (it != by_ptr_.end() && it->second.expired()) {
      by_ptr_.erase(it);
    }
  }

 private:
  std::mutex mutex_;
  std::unordered_map<const void *, std::weak_ptr<std::vector<uint8_t>>> by_ptr_;
};

void jsc_managed_vec_deallocator(void *bytes, void *deallocator_ctx) {
  auto *holder_ptr = static_cast<std::shared_ptr<std::vector<uint8_t>> *>(deallocator_ctx);
  delete holder_ptr;
  JscManagedBufferRegistry::instance().unregister_ptr(bytes);
}

void jsc_noop_shared_deallocator(void *, void *) {
  // SharedArrayBuffer 底层内存由主线程受保护对象持有，Worker 侧释放视图时不销毁物理内存
}

bool jsc_is_shared_array_buffer(JSContextRef ctx, JSObjectRef obj) {
  if (ctx == nullptr || obj == nullptr) {
    return false;
  }
  JSObjectRef global = JSContextGetGlobalObject(ctx);
  JSValueRef sab_ctor_val = jsc_get_prop(ctx, global, "SharedArrayBuffer");
  if (sab_ctor_val == nullptr || !JSValueIsObject(ctx, sab_ctor_val)) {
    return false;
  }
  JSObjectRef sab_ctor = JSValueToObject(ctx, sab_ctor_val, nullptr);
  if (sab_ctor == nullptr) {
    return false;
  }
  return JSValueIsInstanceOfConstructor(ctx, obj, sab_ctor, nullptr);
}

const char *typed_array_ctor_name(JSTypedArrayType kind, size_t &out_elem_shift) {
  out_elem_shift = 0;
  switch (kind) {
    case kJSTypedArrayTypeInt8Array:
      out_elem_shift = 0;
      return "Int8Array";
    case kJSTypedArrayTypeUint8Array:
      out_elem_shift = 0;
      return "Uint8Array";
    case kJSTypedArrayTypeUint8ClampedArray:
      out_elem_shift = 0;
      return "Uint8ClampedArray";
    case kJSTypedArrayTypeInt16Array:
      out_elem_shift = 1;
      return "Int16Array";
    case kJSTypedArrayTypeUint16Array:
      out_elem_shift = 1;
      return "Uint16Array";
    case kJSTypedArrayTypeInt32Array:
      out_elem_shift = 2;
      return "Int32Array";
    case kJSTypedArrayTypeUint32Array:
      out_elem_shift = 2;
      return "Uint32Array";
    case kJSTypedArrayTypeFloat32Array:
      out_elem_shift = 2;
      return "Float32Array";
    case kJSTypedArrayTypeFloat64Array:
      out_elem_shift = 3;
      return "Float64Array";
    case kJSTypedArrayTypeBigInt64Array:
      out_elem_shift = 3;
      return "BigInt64Array";
    case kJSTypedArrayTypeBigUint64Array:
      out_elem_shift = 3;
      return "BigUint64Array";
    default:
      return nullptr;
  }
}

// ---------------------------------------------------------------------------
// 跨线程结构化传输节点（支持零拷贝 TypedArray / ArrayBuffer / SharedArrayBuffer 及 Godot 句柄拦截）
// ---------------------------------------------------------------------------
struct JscSerializedNode {
  enum class Kind : uint8_t {
    Undefined = 0,
    Null = 1,
    Bool = 2,
    Number = 3,
    String = 4,
    Array = 5,
    Object = 6,
    ManagedBuffer = 7,
    SharedRawBuffer = 8,
  };

  Kind kind = Kind::Undefined;
  bool bool_val = false;
  double num_val = 0.0;
  std::string str_val;
  JSTypedArrayType view_kind = kJSTypedArrayTypeNone;
  size_t byte_offset = 0;
  size_t elem_length = 0;
  std::shared_ptr<std::vector<uint8_t>> managed_bytes;
  uint8_t *shared_raw_ptr = nullptr;
  size_t shared_raw_byte_len = 0;
  std::vector<JscSerializedNode> array_items;
  std::vector<std::pair<std::string, JscSerializedNode>> object_entries;
};

struct JscCrossGroupPayload {
  JscSerializedNode root;
  std::vector<JSObjectRef> main_protected_objects;

  void reset_unprotected() {
    root = JscSerializedNode{};
  }
};

bool is_forbidden_godot_live_object(JSContextRef ctx, JSObjectRef obj) {
  if (JSObjectGetPrivate(obj) != nullptr) {
    return true;
  }
  JSValueRef gt_val = jsc_get_prop(ctx, obj, "__godotType");
  if (gt_val != nullptr && JSValueIsString(ctx, gt_val)) {
    if (jsc_val_to_utf8(ctx, gt_val) == "TypedObjectRef") {
      return true;
    }
  }
  const bool has_handle =
      jsc_has_prop(ctx, obj, "typedObjectHandle") || jsc_has_prop(ctx, obj, "objectHandle");
  const bool has_class =
      jsc_has_prop(ctx, obj, "typedClassId") || jsc_has_prop(ctx, obj, "classId");
  return has_handle && has_class;
}

bool serialize_jsc_node_recursive(
    JSContextRef ctx,
    JSValueRef val,
    JscSerializedNode &dst,
    std::vector<JSObjectRef> *main_protected_out,
    std::unordered_set<const void *> &visited,
    uint32_t depth,
    std::string &out_error) {
  if (depth > 64u) {
    out_error = "JSB_WORKER_MESSAGE_INVALID: Maximum object nesting depth exceeded.";
    return false;
  }
  if (val == nullptr || JSValueIsUndefined(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Undefined;
    return true;
  }
  if (JSValueIsNull(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Null;
    return true;
  }
  if (JSValueIsBoolean(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Bool;
    dst.bool_val = JSValueToBoolean(ctx, val);
    return true;
  }
  if (JSValueIsNumber(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Number;
    dst.num_val = JSValueToNumber(ctx, val, nullptr);
    return true;
  }
  if (JSValueIsString(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::String;
    dst.str_val = jsc_val_to_utf8(ctx, val);
    return true;
  }
  if (!JSValueIsObject(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Undefined;
    return true;
  }

  JSObjectRef obj = JSValueToObject(ctx, val, nullptr);
  if (obj == nullptr) {
    dst.kind = JscSerializedNode::Kind::Undefined;
    return true;
  }
  if (JSObjectIsFunction(ctx, obj)) {
    out_error = "JSB_WORKER_MESSAGE_INVALID: Functions cannot be cloned across Worker threads.";
    return false;
  }

  // 检查 TypedArray / ArrayBuffer / SharedArrayBuffer
  JSValueRef ta_exc = nullptr;
  const JSTypedArrayType ta_type = JSValueGetTypedArrayType(ctx, val, &ta_exc);
  if (ta_exc == nullptr && ta_type != kJSTypedArrayTypeNone) {
    if (ta_type == kJSTypedArrayTypeArrayBuffer) {
      const size_t byte_len = JSObjectGetArrayBufferByteLength(ctx, obj, nullptr);
      auto *raw_ptr = static_cast<uint8_t *>(JSObjectGetArrayBufferBytesPtr(ctx, obj, nullptr));
      if (main_protected_out != nullptr && jsc_is_shared_array_buffer(ctx, obj)) {
        JSValueProtect(ctx, obj);
        main_protected_out->push_back(obj);
        dst.kind = JscSerializedNode::Kind::SharedRawBuffer;
        dst.view_kind = kJSTypedArrayTypeArrayBuffer;
        dst.shared_raw_ptr = raw_ptr;
        dst.shared_raw_byte_len = byte_len;
        return true;
      }
      dst.kind = JscSerializedNode::Kind::ManagedBuffer;
      dst.view_kind = kJSTypedArrayTypeArrayBuffer;
      dst.managed_bytes = JscManagedBufferRegistry::instance().adopt_or_copy(raw_ptr, byte_len);
      return true;
    }

    const size_t byte_off = JSObjectGetTypedArrayByteOffset(ctx, obj, nullptr);
    const size_t elem_len = JSObjectGetTypedArrayLength(ctx, obj, nullptr);
    const size_t view_byte_len = JSObjectGetTypedArrayByteLength(ctx, obj, nullptr);
    JSObjectRef ab_obj = JSObjectGetTypedArrayBuffer(ctx, obj, nullptr);
    auto *ab_ptr = ab_obj != nullptr
        ? static_cast<uint8_t *>(JSObjectGetArrayBufferBytesPtr(ctx, ab_obj, nullptr))
        : nullptr;
    const size_t ab_byte_len = ab_obj != nullptr
        ? JSObjectGetArrayBufferByteLength(ctx, ab_obj, nullptr)
        : 0u;

    if (main_protected_out != nullptr && ab_obj != nullptr && jsc_is_shared_array_buffer(ctx, ab_obj)) {
      JSValueProtect(ctx, ab_obj);
      main_protected_out->push_back(ab_obj);
      dst.kind = JscSerializedNode::Kind::SharedRawBuffer;
      dst.view_kind = ta_type;
      dst.shared_raw_ptr = ab_ptr;
      dst.shared_raw_byte_len = ab_byte_len;
      dst.byte_offset = byte_off;
      dst.elem_length = elem_len;
      return true;
    }

    dst.kind = JscSerializedNode::Kind::ManagedBuffer;
    dst.view_kind = ta_type;
    if (ab_ptr != nullptr && byte_off == 0u && view_byte_len == ab_byte_len) {
      dst.managed_bytes = JscManagedBufferRegistry::instance().adopt_or_copy(ab_ptr, ab_byte_len);
      dst.byte_offset = 0u;
      dst.elem_length = elem_len;
    } else {
      const uint8_t *slice_ptr = (ab_ptr != nullptr && byte_off <= ab_byte_len) ? (ab_ptr + byte_off) : nullptr;
      dst.managed_bytes = JscManagedBufferRegistry::instance().adopt_or_copy(slice_ptr, view_byte_len);
      dst.byte_offset = 0u;
      dst.elem_length = elem_len;
    }
    return true;
  }

  // SharedArrayBuffer 在部分老版本 JSC 中 JSValueGetTypedArrayType 可能返回 None，单独兜底检测
  if (main_protected_out != nullptr && jsc_is_shared_array_buffer(ctx, obj)) {
    const size_t byte_len = JSObjectGetArrayBufferByteLength(ctx, obj, nullptr);
    auto *raw_ptr = static_cast<uint8_t *>(JSObjectGetArrayBufferBytesPtr(ctx, obj, nullptr));
    JSValueProtect(ctx, obj);
    main_protected_out->push_back(obj);
    dst.kind = JscSerializedNode::Kind::SharedRawBuffer;
    dst.view_kind = kJSTypedArrayTypeArrayBuffer;
    dst.shared_raw_ptr = raw_ptr;
    dst.shared_raw_byte_len = byte_len;
    return true;
  }

  if (is_forbidden_godot_live_object(ctx, obj)) {
    out_error = "JSB_WORKER_GODOT_HANDLE_FORBIDDEN: Live Godot object handles cannot cross thread boundaries.";
    return false;
  }

  if (!visited.insert(obj).second) {
    out_error = "JSB_WORKER_MESSAGE_INVALID: Cyclic object graphs are not supported in Worker payloads.";
    return false;
  }

  if (JSValueIsArray(ctx, val)) {
    dst.kind = JscSerializedNode::Kind::Array;
    JSValueRef len_val = jsc_get_prop(ctx, obj, "length");
    const uint32_t len = (len_val != nullptr && JSValueIsNumber(ctx, len_val))
        ? static_cast<uint32_t>(std::max<double>(0.0, JSValueToNumber(ctx, len_val, nullptr)))
        : 0u;
    dst.array_items.resize(len);
    for (uint32_t i = 0; i < len; ++i) {
      JSValueRef elem_exc = nullptr;
      JSValueRef elem = JSObjectGetPropertyAtIndex(ctx, obj, i, &elem_exc);
      if (elem_exc != nullptr) {
        visited.erase(obj);
        out_error = jsc_val_to_utf8(ctx, elem_exc);
        return false;
      }
      if (!serialize_jsc_node_recursive(
              ctx, elem, dst.array_items[i], main_protected_out, visited, depth + 1u, out_error)) {
        visited.erase(obj);
        return false;
      }
    }
    visited.erase(obj);
    return true;
  }

  dst.kind = JscSerializedNode::Kind::Object;
  JSPropertyNameArrayRef prop_names = JSObjectCopyPropertyNames(ctx, obj);
  const size_t prop_count = prop_names != nullptr ? JSPropertyNameArrayGetCount(prop_names) : 0u;
  dst.object_entries.reserve(prop_count);
  for (size_t i = 0; i < prop_count; ++i) {
    JSStringRef prop_name = JSPropertyNameArrayGetNameAtIndex(prop_names, i);
    JSValueRef prop_exc = nullptr;
    JSValueRef prop_val = JSObjectGetProperty(ctx, obj, prop_name, &prop_exc);
    if (prop_exc != nullptr) {
      JSPropertyNameArrayRelease(prop_names);
      visited.erase(obj);
      out_error = jsc_val_to_utf8(ctx, prop_exc);
      return false;
    }
    if (prop_val != nullptr && JSValueIsObject(ctx, prop_val)) {
      JSObjectRef fn_cand = JSValueToObject(ctx, prop_val, nullptr);
      if (fn_cand != nullptr && JSObjectIsFunction(ctx, fn_cand)) {
        continue;
      }
    }
    JscSerializedNode child;
    if (!serialize_jsc_node_recursive(
            ctx, prop_val, child, main_protected_out, visited, depth + 1u, out_error)) {
      JSPropertyNameArrayRelease(prop_names);
      visited.erase(obj);
      return false;
    }
    dst.object_entries.emplace_back(jsc_str_to_utf8(prop_name), std::move(child));
  }
  if (prop_names != nullptr) {
    JSPropertyNameArrayRelease(prop_names);
  }
  visited.erase(obj);
  return true;
}

JSValueRef make_typed_view_from_ab(
    JSContextRef ctx,
    JSObjectRef ab_obj,
    JSTypedArrayType view_kind,
    size_t byte_offset,
    size_t elem_length,
    std::string &out_error) {
  if (view_kind == kJSTypedArrayTypeArrayBuffer) {
    return ab_obj;
  }
  size_t shift = 0;
  const char *ctor_name = typed_array_ctor_name(view_kind, shift);
  if (ctor_name == nullptr) {
    out_error = "worker_unsupported_typed_array_kind";
    return nullptr;
  }
  JSObjectRef global = JSContextGetGlobalObject(ctx);
  JSValueRef ctor_val = jsc_get_prop(ctx, global, ctor_name);
  JSObjectRef ctor_obj = (ctor_val != nullptr && JSValueIsObject(ctx, ctor_val))
      ? JSValueToObject(ctx, ctor_val, nullptr)
      : nullptr;
  if (ctor_obj == nullptr) {
    out_error = std::string("worker_typed_array_ctor_missing:") + ctor_name;
    return nullptr;
  }
  JSValueRef args[3] = {
      ab_obj,
      JSValueMakeNumber(ctx, static_cast<double>(byte_offset)),
      JSValueMakeNumber(ctx, static_cast<double>(elem_length)),
  };
  JSValueRef exc = nullptr;
  JSObjectRef view_obj = JSObjectCallAsConstructor(ctx, ctor_obj, 3, args, &exc);
  if (exc != nullptr || view_obj == nullptr) {
    out_error = exc != nullptr ? jsc_val_to_utf8(ctx, exc) : "worker_typed_array_construct_failed";
    return nullptr;
  }
  return view_obj;
}

JSValueRef deserialize_jsc_node_recursive(
    JSContextRef ctx,
    const JscSerializedNode &node,
    std::string &out_error) {
  switch (node.kind) {
    case JscSerializedNode::Kind::Undefined:
      return JSValueMakeUndefined(ctx);
    case JscSerializedNode::Kind::Null:
      return JSValueMakeNull(ctx);
    case JscSerializedNode::Kind::Bool:
      return JSValueMakeBoolean(ctx, node.bool_val);
    case JscSerializedNode::Kind::Number:
      return JSValueMakeNumber(ctx, node.num_val);
    case JscSerializedNode::Kind::String: {
      JSStringRef s = jsc_make_str_std(node.str_val);
      JSValueRef v = JSValueMakeString(ctx, s);
      JSStringRelease(s);
      return v;
    }
    case JscSerializedNode::Kind::ManagedBuffer: {
      std::shared_ptr<std::vector<uint8_t>> holder =
          node.managed_bytes ? node.managed_bytes : std::make_shared<std::vector<uint8_t>>();
      auto *heap_holder = new std::shared_ptr<std::vector<uint8_t>>(holder);
      void *raw_ptr = holder->empty() ? nullptr : holder->data();
      const size_t byte_len = holder->size();
      JSValueRef exc = nullptr;
      JSObjectRef ab_obj = JSObjectMakeArrayBufferWithBytesNoCopy(
          ctx,
          raw_ptr,
          byte_len,
          &jsc_managed_vec_deallocator,
          heap_holder,
          &exc);
      if (exc != nullptr || ab_obj == nullptr) {
        delete heap_holder;
        out_error = exc != nullptr ? jsc_val_to_utf8(ctx, exc) : "worker_nocopy_buffer_alloc_failed";
        return nullptr;
      }
      return make_typed_view_from_ab(
          ctx, ab_obj, node.view_kind, node.byte_offset, node.elem_length, out_error);
    }
    case JscSerializedNode::Kind::SharedRawBuffer: {
      JSValueRef exc = nullptr;
      JSObjectRef ab_obj = JSObjectMakeArrayBufferWithBytesNoCopy(
          ctx,
          node.shared_raw_ptr,
          node.shared_raw_byte_len,
          &jsc_noop_shared_deallocator,
          nullptr,
          &exc);
      if (exc != nullptr || ab_obj == nullptr) {
        out_error = exc != nullptr ? jsc_val_to_utf8(ctx, exc) : "worker_shared_buffer_wrap_failed";
        return nullptr;
      }
      return make_typed_view_from_ab(
          ctx, ab_obj, node.view_kind, node.byte_offset, node.elem_length, out_error);
    }
    case JscSerializedNode::Kind::Array: {
      std::vector<JSValueRef> items(node.array_items.size());
      for (size_t i = 0; i < node.array_items.size(); ++i) {
        items[i] = deserialize_jsc_node_recursive(ctx, node.array_items[i], out_error);
        if (items[i] == nullptr) {
          return nullptr;
        }
      }
      JSValueRef exc = nullptr;
      JSObjectRef arr = JSObjectMakeArray(
          ctx, items.size(), items.empty() ? nullptr : items.data(), &exc);
      if (exc != nullptr || arr == nullptr) {
        out_error = exc != nullptr ? jsc_val_to_utf8(ctx, exc) : "worker_array_deserialize_failed";
        return nullptr;
      }
      return arr;
    }
    case JscSerializedNode::Kind::Object: {
      JSObjectRef obj = JSObjectMake(ctx, nullptr, nullptr);
      for (const auto &kv : node.object_entries) {
        JSValueRef child = deserialize_jsc_node_recursive(ctx, kv.second, out_error);
        if (child == nullptr) {
          return nullptr;
        }
        jsc_set_prop(ctx, obj, kv.first.c_str(), child);
      }
      return obj;
    }
  }
  return JSValueMakeUndefined(ctx);
}

// ---------------------------------------------------------------------------
// Tier 2: 原生静态 AOT 参数零拷贝封送与结果转换
// ---------------------------------------------------------------------------
struct ScopedJscAotLease final {
  JsBradgeAotDispatchFn dispatch = nullptr;
  const JsBradgeAotHostApi *host = nullptr;
  bool acquired = false;

  ScopedJscAotLease() noexcept {
    acquired = jsbradge_try_acquire_aot_invocation(dispatch, host);
  }
  ~ScopedJscAotLease() {
    if (acquired) {
      jsbradge_release_aot_invocation();
    }
  }
  ScopedJscAotLease(const ScopedJscAotLease &) = delete;
  ScopedJscAotLease &operator=(const ScopedJscAotLease &) = delete;
};

bool extract_jsc_aot_arg_value(
    JSContextRef ctx,
    JSValueRef val,
    JsBradgeAotValue &dst,
    std::vector<std::string> &temp_utf8_strings,
    std::vector<JSObjectRef> *out_protected_buffers = nullptr) {
  dst = JsBradgeAotValue{};
  if (val == nullptr || JSValueIsUndefined(ctx, val) || JSValueIsNull(ctx, val)) {
    dst.tag = 0u;
    return true;
  }
  if (JSValueIsNumber(ctx, val)) {
    dst.tag = 1u;
    dst.num = JSValueToNumber(ctx, val, nullptr);
    return true;
  }
  if (JSValueIsBoolean(ctx, val)) {
    dst.tag = 2u;
    dst.num = JSValueToBoolean(ctx, val) ? 1.0 : 0.0;
    return true;
  }
  if (JSValueIsString(ctx, val)) {
    dst.tag = 3u;
    temp_utf8_strings.push_back(jsc_val_to_utf8(ctx, val));
    const std::string &s = temp_utf8_strings.back();
    dst.str_ptr = s.data();
    dst.str_len = static_cast<uint32_t>(s.size());
    return true;
  }
  if (JSValueIsObject(ctx, val)) {
    JSValueRef exc = nullptr;
    const JSTypedArrayType ta_type = JSValueGetTypedArrayType(ctx, val, &exc);
    if (exc == nullptr) {
      uint8_t tag = 0u;
      if (ta_type == kJSTypedArrayTypeFloat32Array) tag = 4u;
      else if (ta_type == kJSTypedArrayTypeFloat64Array) tag = 5u;
      else if (ta_type == kJSTypedArrayTypeInt32Array) tag = 6u;
      else if (ta_type == kJSTypedArrayTypeUint32Array) tag = 7u;
      else if (ta_type == kJSTypedArrayTypeUint8Array || ta_type == kJSTypedArrayTypeUint8ClampedArray) tag = 8u;

      if (tag != 0u) {
        JSObjectRef view_obj = JSValueToObject(ctx, val, nullptr);
        const size_t elem_len = view_obj != nullptr ? JSObjectGetTypedArrayLength(ctx, view_obj, nullptr) : 0u;
        const size_t byte_off = view_obj != nullptr ? JSObjectGetTypedArrayByteOffset(ctx, view_obj, nullptr) : 0u;
        JSObjectRef ab_obj = view_obj != nullptr ? JSObjectGetTypedArrayBuffer(ctx, view_obj, nullptr) : nullptr;
        auto *ab_base = ab_obj != nullptr
            ? static_cast<const char *>(JSObjectGetArrayBufferBytesPtr(ctx, ab_obj, nullptr))
            : nullptr;
        dst.tag = tag;
        dst.str_len = static_cast<uint32_t>(elem_len);
        dst.str_ptr = (ab_base != nullptr && elem_len > 0u) ? (ab_base + byte_off) : nullptr;
        if (out_protected_buffers != nullptr && ab_obj != nullptr) {
          JSValueProtect(ctx, ab_obj);
          out_protected_buffers->push_back(ab_obj);
        }
        return true;
      }
    }
  }
  return false;
}

JSValueRef aot_result_to_jsc_value(JSContextRef ctx, const JsBradgeAotValue &res, const std::string *owned_str = nullptr) {
  if (res.tag == 1u) {
    return JSValueMakeNumber(ctx, res.num);
  }
  if (res.tag == 2u) {
    return JSValueMakeBoolean(ctx, res.num != 0.0);
  }
  if (res.tag == 3u) {
    std::string text;
    if (owned_str != nullptr) {
      text = *owned_str;
    } else if (res.str_ptr != nullptr && res.str_len > 0u) {
      text.assign(res.str_ptr, res.str_len);
    }
    JSStringRef s = jsc_make_str_std(text);
    JSValueRef v = JSValueMakeString(ctx, s);
    JSStringRelease(s);
    return v;
  }
  return JSValueMakeUndefined(ctx);
}

// __jsb_a(slotId, ...args): 同步零拷贝静态 AOT 调用（主线程与 Worker 线程共用）
JSValueRef jsc_aot_call_sync_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *exception) {
  if (argc < 1u || !JSValueIsNumber(ctx, argv[0])) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_AOT_INVALID_SLOT: Missing numeric slotId.");
    }
    return JSValueMakeUndefined(ctx);
  }
  ScopedJscAotLease lease;
  if (!lease.acquired || lease.dispatch == nullptr || lease.host == nullptr) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_AOT_NOT_REGISTERED: Static AOT module is not registered.");
    }
    return JSValueMakeUndefined(ctx);
  }

  const uint32_t slot_id = static_cast<uint32_t>(JSValueToNumber(ctx, argv[0], nullptr));
  const size_t kernel_argc = argc - 1u;
  JsBradgeAotValue stack_args[16];
  std::vector<JsBradgeAotValue> heap_args;
  JsBradgeAotValue *arg_buf = stack_args;
  if (kernel_argc > 16u) {
    heap_args.resize(kernel_argc);
    arg_buf = heap_args.data();
  }
  std::vector<std::string> temp_strings;
  temp_strings.reserve(4u);

  for (size_t i = 0; i < kernel_argc; ++i) {
    if (!extract_jsc_aot_arg_value(ctx, argv[i + 1u], arg_buf[i], temp_strings, nullptr)) {
      if (exception != nullptr) {
        *exception = jsc_make_error_val(ctx, "JSB_AOT_ARG_UNSUPPORTED: Unsupported AOT argument type.");
      }
      return JSValueMakeUndefined(ctx);
    }
  }

  JsBradgeAotValue out_res{};
  const int32_t rc = lease.dispatch(
      slot_id,
      static_cast<int32_t>(kernel_argc),
      kernel_argc > 0u ? arg_buf : nullptr,
      &out_res,
      lease.host);
  if (rc != 0) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, std::string("JSB_AOT_EXECUTION_FAILED:") + std::to_string(rc));
    }
    return JSValueMakeUndefined(ctx);
  }
  return aot_result_to_jsc_value(ctx, out_res);
}

// __jsb_ap(slotId, rangeOffset, totalCount, grainSize, ...baseArgs): 多核同步零拷贝并行切片
struct JscParallelGroupContext {
  JsBradgeAotDispatchFn dispatch = nullptr;
  const JsBradgeAotHostApi *host_api = nullptr;
  uint32_t slot_id = 0;
  int32_t range_offset = 0;
  int32_t total_count = 0;
  int32_t grain_size = 1;
  const JsBradgeAotValue *base_args = nullptr;
  int32_t base_argc = 0;
  std::atomic<bool> any_failed{false};
};

void jsc_parallel_aot_group_thunk(void *userdata, uint32_t chunk_index) {
  auto *pctx = static_cast<JscParallelGroupContext *>(userdata);
  if (pctx == nullptr || pctx->any_failed.load(std::memory_order_relaxed)) {
    return;
  }
  const int64_t begin64 = static_cast<int64_t>(chunk_index) * static_cast<int64_t>(pctx->grain_size);
  if (begin64 >= static_cast<int64_t>(pctx->total_count)) {
    return;
  }
  const int64_t end64 = std::min<int64_t>(
      static_cast<int64_t>(pctx->total_count),
      begin64 + static_cast<int64_t>(pctx->grain_size));

  const int32_t full_argc = pctx->base_argc + 2;
  JsBradgeAotValue stack_argv[16];
  std::vector<JsBradgeAotValue> heap_argv;
  JsBradgeAotValue *argv_ptr = stack_argv;
  if (full_argc > 16) {
    heap_argv.resize(static_cast<size_t>(full_argc));
    argv_ptr = heap_argv.data();
  }

  const int32_t ro = std::clamp<int32_t>(pctx->range_offset, 0, pctx->base_argc);
  for (int32_t i = 0; i < ro; ++i) {
    argv_ptr[i] = pctx->base_args[i];
  }
  argv_ptr[ro] = JsBradgeAotValue{};
  argv_ptr[ro].tag = 1u;
  argv_ptr[ro].num = static_cast<double>(begin64);

  argv_ptr[ro + 1] = JsBradgeAotValue{};
  argv_ptr[ro + 1].tag = 1u;
  argv_ptr[ro + 1].num = static_cast<double>(end64);

  for (int32_t i = ro; i < pctx->base_argc; ++i) {
    argv_ptr[i + 2] = pctx->base_args[i];
  }

  JsBradgeAotValue ignored_out{};
  const int32_t rc = pctx->dispatch(pctx->slot_id, full_argc, argv_ptr, &ignored_out, pctx->host_api);
  if (rc != 0) {
    pctx->any_failed.store(true, std::memory_order_release);
  }
}

JSValueRef jsc_aot_parallel_range_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *exception) {
  if (argc < 4u) {
    return JSValueMakeUndefined(ctx);
  }
  const uint32_t slot_id = static_cast<uint32_t>(JSValueToNumber(ctx, argv[0], nullptr));
  const int32_t range_offset = static_cast<int32_t>(JSValueToNumber(ctx, argv[1], nullptr));
  const int32_t total_count = static_cast<int32_t>(JSValueToNumber(ctx, argv[2], nullptr));
  int32_t grain_size = static_cast<int32_t>(JSValueToNumber(ctx, argv[3], nullptr));
  if (total_count <= 0) {
    return JSValueMakeUndefined(ctx);
  }

  ScopedJscAotLease lease;
  if (!lease.acquired || lease.dispatch == nullptr || lease.host == nullptr) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_AOT_NOT_REGISTERED: Static AOT module is not registered.");
    }
    return JSValueMakeUndefined(ctx);
  }

  const size_t base_argc = argc - 4u;
  std::vector<JsBradgeAotValue> base_args(base_argc);
  std::vector<std::string> temp_strings;
  for (size_t i = 0; i < base_argc; ++i) {
    if (!extract_jsc_aot_arg_value(ctx, argv[i + 4u], base_args[i], temp_strings, nullptr)) {
      if (exception != nullptr) {
        *exception = jsc_make_error_val(ctx, "JSB_AOT_ARG_UNSUPPORTED: Unsupported parallelFor argument.");
      }
      return JSValueMakeUndefined(ctx);
    }
  }

  if (grain_size <= 0) {
    const int32_t hw = static_cast<int32_t>(std::max<unsigned int>(2u, std::thread::hardware_concurrency()));
    grain_size = std::max<int32_t>(64, (total_count + hw * 4 - 1) / (hw * 4));
  }
  const int32_t chunk_count = (total_count + grain_size - 1) / grain_size;

  JscParallelGroupContext group_ctx;
  group_ctx.dispatch = lease.dispatch;
  group_ctx.host_api = lease.host;
  group_ctx.slot_id = slot_id;
  group_ctx.range_offset = range_offset;
  group_ctx.total_count = total_count;
  group_ctx.grain_size = grain_size;
  group_ctx.base_args = base_args.empty() ? nullptr : base_args.data();
  group_ctx.base_argc = static_cast<int32_t>(base_argc);

  WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
  if (wtp != nullptr && chunk_count > 1) {
    const WorkerThreadPool::GroupID gid = wtp->add_native_group_task(
        &jsc_parallel_aot_group_thunk,
        &group_ctx,
        chunk_count,
        -1,
        true,
        "JsBradgeJscParallelAot");
    wtp->wait_for_group_task_completion(gid);
  } else {
    for (int32_t c = 0; c < chunk_count; ++c) {
      jsc_parallel_aot_group_thunk(&group_ctx, static_cast<uint32_t>(c));
    }
  }

  if (group_ctx.any_failed.load(std::memory_order_acquire) && exception != nullptr) {
    *exception = jsc_make_error_val(ctx, "JSB_AOT_PARALLEL_FAILED: Native parallel kernel returned non-zero status.");
  }
  return JSValueMakeUndefined(ctx);
}

// ---------------------------------------------------------------------------
// Tier 1 WorkerPool 队列与单任务抢占熔断状态机
// ---------------------------------------------------------------------------
enum class JscCancelReason : uint8_t {
  None = 0,
  Aborted = 1,
  Timeout = 2,
};

std::string format_jsc_cancel_error(JscCancelReason reason, const std::string &detail) {
  if (reason == JscCancelReason::Timeout) {
    return detail.empty()
        ? std::string("JSB_WORKER_TASK_TIMEOUT: Worker task exceeded timeoutMs.")
        : (std::string("JSB_WORKER_TASK_TIMEOUT: ") + detail);
  }
  return detail.empty()
      ? std::string("JSB_WORKER_TASK_ABORTED: Worker task was aborted.")
      : (std::string("JSB_WORKER_TASK_ABORTED: ") + detail);
}

struct JscWorkerBundleSnapshot {
  uint64_t generation = 0;
  bool valid = false;
  std::string entry_module_utf8 = "entry.js";
  std::unordered_map<std::string, std::string> dev_module_sources;
};

struct PendingJscWorkerJob {
  uint64_t callback_id = 0;
  std::string task_id;
  std::string export_spec;
  JscCrossGroupPayload args_payload;
  std::shared_ptr<std::atomic<uint8_t>> settle_flag;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

struct ActiveJscWorkerSlot {
  uint32_t worker_index = 0;
  uint64_t active_callback_id = 0;
  std::shared_ptr<std::atomic<uint8_t>> active_settle_flag;
  std::atomic<uint8_t> cancel_reason{0};
  std::string cancel_detail;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

enum class JscCompletionKind : uint8_t {
  WorkerGroupResult = 0,
  AsyncAotResult = 1,
};

struct CompletedJscJob {
  JscCompletionKind kind = JscCompletionKind::WorkerGroupResult;
  uint64_t callback_id = 0;
  bool ok = false;
  std::string error_message;
  JscCrossGroupPayload worker_result;
  JsBradgeAotValue aot_result{};
  std::string aot_owned_string;
};

struct JscMainCallbackEntry {
  JSObjectRef resolve_fn = nullptr;
  JSObjectRef reject_fn = nullptr;
  std::vector<JSObjectRef> protected_buffers;
};

struct ActiveJscAsyncAotEntry {
  std::shared_ptr<std::atomic<uint8_t>> settle_flag;
  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
};

struct JscWorkerPoolSharedQueue {
  std::mutex mutex;
  std::condition_variable cv;
  std::condition_variable watchdog_cv;
  bool shutting_down = false;
  bool watchdog_spawned = false;
  bool watchdog_poke = false;
  uint32_t configured_max_workers = default_jsc_worker_thread_count();
  uint32_t spawned_workers = 0;
  uint64_t completed_task_count = 0;

  JscWorkerBundleSnapshot bundle;
  std::deque<PendingJscWorkerJob> pending_jobs;
  std::deque<CompletedJscJob> completed_jobs;
  std::vector<std::shared_ptr<ActiveJscWorkerSlot>> active_worker_slots;
  std::unordered_map<uint64_t, ActiveJscAsyncAotEntry> active_aot_jobs;
  std::vector<WorkerThreadPool::TaskID> active_wtp_tasks;

  JavaScriptCoreRuntime *owner_runtime = nullptr;
};

struct JscWorkerPoolState {
  JSGlobalContextRef main_global_ctx = nullptr;
  std::shared_ptr<JscWorkerPoolSharedQueue> shared = std::make_shared<JscWorkerPoolSharedQueue>();
  std::vector<std::thread> worker_threads;
  std::thread watchdog_thread;
  uint64_t next_callback_id = 1;
  std::unordered_map<uint64_t, JscMainCallbackEntry> main_callbacks;
};

std::mutex g_jsc_pool_lookup_mutex;
std::unordered_map<JSGlobalContextRef, JscWorkerPoolState *> g_jsc_pool_by_main_ctx;
thread_local ActiveJscWorkerSlot *g_tls_jsc_worker_slot = nullptr;

JscWorkerPoolState *lookup_jsc_pool_state(JSContextRef ctx) {
  if (ctx == nullptr) {
    return nullptr;
  }
  JSGlobalContextRef gctx = JSContextGetGlobalContext(ctx);
  std::lock_guard<std::mutex> lock(g_jsc_pool_lookup_mutex);
  auto it = g_jsc_pool_by_main_ctx.find(gctx);
  return it != g_jsc_pool_by_main_ctx.end() ? it->second : nullptr;
}

JscWorkerPoolState *get_or_create_jsc_pool_state(JavaScriptCoreRuntime *runtime) {
  if (runtime == nullptr) {
    return nullptr;
  }
  auto *existing = static_cast<JscWorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (existing != nullptr) {
    return existing;
  }
  auto *created = new JscWorkerPoolState();
  created->shared->owner_runtime = runtime;
  created->main_global_ctx = static_cast<JSGlobalContextRef>(runtime->get_raw_js_context());
  runtime->set_worker_pool_state_raw(created);
  if (created->main_global_ctx != nullptr) {
    std::lock_guard<std::mutex> lock(g_jsc_pool_lookup_mutex);
    g_jsc_pool_by_main_ctx[created->main_global_ctx] = created;
  }
  return created;
}

bool cancel_jsc_job_locked(
    JscWorkerPoolSharedQueue &q,
    uint64_t target_id,
    JscCancelReason reason,
    const std::string &detail) {
  if (q.shutting_down || target_id == 0u || reason == JscCancelReason::None) {
    return false;
  }

  for (auto it = q.pending_jobs.begin(); it != q.pending_jobs.end(); ++it) {
    if (it->callback_id == target_id) {
      std::shared_ptr<std::atomic<uint8_t>> flag = it->settle_flag;
      q.pending_jobs.erase(it);
      uint8_t expected = 0u;
      if (!flag || flag->compare_exchange_strong(expected, 1u, std::memory_order_acq_rel)) {
        CompletedJscJob comp;
        comp.kind = JscCompletionKind::WorkerGroupResult;
        comp.callback_id = target_id;
        comp.ok = false;
        comp.error_message = format_jsc_cancel_error(reason, detail);
        q.completed_task_count += 1;
        q.completed_jobs.push_back(std::move(comp));
        if (q.owner_runtime != nullptr) {
          q.owner_runtime->note_worker_completion_ready();
        }
      }
      return true;
    }
  }

  for (const auto &slot : q.active_worker_slots) {
    if (slot && slot->active_callback_id == target_id) {
      slot->cancel_reason.store(static_cast<uint8_t>(reason), std::memory_order_release);
      slot->cancel_detail = detail;
      slot->has_deadline = false;
      uint8_t expected = 0u;
      if (slot->active_settle_flag &&
          slot->active_settle_flag->compare_exchange_strong(expected, 1u, std::memory_order_acq_rel)) {
        CompletedJscJob comp;
        comp.kind = JscCompletionKind::WorkerGroupResult;
        comp.callback_id = target_id;
        comp.ok = false;
        comp.error_message = format_jsc_cancel_error(reason, detail);
        q.completed_task_count += 1;
        q.completed_jobs.push_back(std::move(comp));
        if (q.owner_runtime != nullptr) {
          q.owner_runtime->note_worker_completion_ready();
        }
      }
      return true;
    }
  }

  auto aot_it = q.active_aot_jobs.find(target_id);
  if (aot_it != q.active_aot_jobs.end()) {
    std::shared_ptr<std::atomic<uint8_t>> flag = aot_it->second.settle_flag;
    q.active_aot_jobs.erase(aot_it);
    uint8_t expected = 0u;
    if (flag && flag->compare_exchange_strong(expected, 1u, std::memory_order_acq_rel)) {
      CompletedJscJob comp;
      comp.kind = JscCompletionKind::AsyncAotResult;
      comp.callback_id = target_id;
      comp.ok = false;
      comp.error_message = format_jsc_cancel_error(reason, detail);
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

void jsc_watchdog_thread_main(std::shared_ptr<JscWorkerPoolSharedQueue> shared) {
  std::unique_lock<std::mutex> lock(shared->mutex);
  while (!shared->shutting_down) {
    const auto now = std::chrono::steady_clock::now();
    bool has_next = false;
    std::chrono::steady_clock::time_point next_tp{};
    std::vector<uint64_t> expired_ids;

    for (const auto &job : shared->pending_jobs) {
      if (!job.has_deadline) continue;
      if (now >= job.deadline) {
        expired_ids.push_back(job.callback_id);
      } else if (!has_next || job.deadline < next_tp) {
        has_next = true;
        next_tp = job.deadline;
      }
    }
    for (const auto &slot : shared->active_worker_slots) {
      if (!slot || slot->active_callback_id == 0u || !slot->has_deadline) continue;
      if (now >= slot->deadline) {
        expired_ids.push_back(slot->active_callback_id);
      } else if (!has_next || slot->deadline < next_tp) {
        has_next = true;
        next_tp = slot->deadline;
      }
    }
    for (const auto &kv : shared->active_aot_jobs) {
      if (!kv.second.has_deadline) continue;
      if (now >= kv.second.deadline) {
        expired_ids.push_back(kv.first);
      } else if (!has_next || kv.second.deadline < next_tp) {
        has_next = true;
        next_tp = kv.second.deadline;
      }
    }

    for (uint64_t id : expired_ids) {
      (void)cancel_jsc_job_locked(*shared, id, JscCancelReason::Timeout, "");
    }
    if (!expired_ids.empty()) {
      continue;
    }

    shared->watchdog_poke = false;
    if (has_next) {
      shared->watchdog_cv.wait_until(lock, next_tp, [&]() {
        return shared->shutting_down || shared->watchdog_poke;
      });
    } else {
      shared->watchdog_cv.wait(lock, [&]() {
        return shared->shutting_down || shared->watchdog_poke;
      });
    }
  }
}

void ensure_jsc_watchdog_started_locked(JscWorkerPoolState *state) {
  if (!state->shared->watchdog_spawned && !state->shared->shutting_down) {
    state->shared->watchdog_spawned = true;
    state->watchdog_thread = std::thread(&jsc_watchdog_thread_main, state->shared);
  }
}

// Worker 线程内协作式中断探测钩子（供 CommonJS require 与循环边界快速退出）
JSValueRef jsc_worker_check_cancelled_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t,
    const JSValueRef[],
    JSValueRef *exception) {
  if (g_tls_jsc_worker_slot != nullptr) {
    const uint8_t r = g_tls_jsc_worker_slot->cancel_reason.load(std::memory_order_acquire);
    if (r != 0u) {
      if (exception != nullptr) {
        *exception = jsc_make_error_val(
            ctx, format_jsc_cancel_error(static_cast<JscCancelReason>(r), ""));
      }
    }
  }
  return JSValueMakeUndefined(ctx);
}

constexpr const char *kJscWorkerCommonJsBootstrapJs =
    "(function(){"
    "globalThis.__jsbradgeIsWorkerThread = true;"
    "globalThis.__jsb_iw = true;"
    "globalThis.__jsb_wt = globalThis.__jsb_wt || new Map();"
    "globalThis.__jsbradgeNativeNormalizeModuleId = function(request, parent) {"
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
    "  const cache = {};"
    "  const norm = globalThis.__jsbradgeNativeNormalizeModuleId;"
    "  const entryNorm = norm(entryId || 'entry.js', '');"
    "  const entryTrimmed = entryNorm.replace(/\\.js$/, '');"
    "  function load(req, parent) {"
    "    if (typeof globalThis.__jsbradgeWorkerCheckCancelled === 'function') {"
    "      globalThis.__jsbradgeWorkerCheckCancelled();"
    "    }"
    "    const id = norm(req, parent || '');"
    "    if (cache[id]) return cache[id].exports;"
    "    const trimmed = id.replace(/\\.js$/, '');"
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
    "  globalThis.__jsb_wr = function(spec) {"
    "    const p = String(spec).indexOf('::');"
    "    if (p < 0) return undefined;"
    "    const ex = load(spec.slice(0, p), '');"
    "    return ex ? ex[spec.slice(p + 2)] : undefined;"
    "  };"
    "  globalThis.__jsb_ws = function(tid) {"
    "    if (!sources) return;"
    "    for (const k of Object.keys(sources)) {"
    "      if (k === entryNorm || k === entryTrimmed || k.startsWith('jsbradge/') || !k.endsWith('.js')) continue;"
    "      if (globalThis.__jsb_wt && globalThis.__jsb_wt.has(tid)) return;"
    "      try { load(k, ''); } catch (_) {}"
    "    }"
    "  };"
    "  try { if (sources && (sources['jsbradge/godot.js'] || sources['jsbradge/index.js'])) load('jsbradge/godot.js', ''); } catch (_) {}"
    "};"
    "const noop = function(){};"
    "if (!globalThis.console) {"
    "  globalThis.console = { log: noop, info: noop, warn: noop, error: noop, debug: noop };"
    "}"
    "})();";

void install_jsc_func(JSContextRef ctx, JSObjectRef global, const char *name, JSObjectCallAsFunctionCallback cb) {
  JSStringRef s = jsc_make_str(name);
  JSObjectRef fn = JSObjectMakeFunctionWithCallback(ctx, s, cb);
  JSObjectSetProperty(ctx, global, s, fn, kJSPropertyAttributeNone, nullptr);
  JSStringRelease(s);
}

bool reload_bundle_into_jsc_worker_context(
    JSContextGroupRef group,
    JSGlobalContextRef &io_worker_ctx,
    uint32_t worker_index,
    const JscWorkerBundleSnapshot &snapshot,
    std::string &out_error) {
  if (io_worker_ctx != nullptr) {
    JSGlobalContextRelease(io_worker_ctx);
    io_worker_ctx = nullptr;
  }
  JSGlobalContextRef fresh = JSGlobalContextCreateInGroup(group, nullptr);
  if (fresh == nullptr) {
    out_error = "jsc_worker_context_create_failed";
    return false;
  }

  JSObjectRef global = JSContextGetGlobalObject(fresh);
  jsc_set_prop(fresh, global, "__jsbradgeWorkerIndex", JSValueMakeNumber(fresh, static_cast<double>(worker_index)));
  jsc_set_prop(fresh, global, "__jsbradgeOsThreadId", JSValueMakeNumber(fresh, static_cast<double>(current_apple_os_thread_id())));
  install_jsc_func(fresh, global, "__jsb_a", &jsc_aot_call_sync_cb);
  install_jsc_func(fresh, global, "__jsbradgeWorkerCheckCancelled", &jsc_worker_check_cancelled_cb);

  JSStringRef boot_s = jsc_make_str(kJscWorkerCommonJsBootstrapJs);
  JSValueRef boot_exc = nullptr;
  (void)JSEvaluateScript(fresh, boot_s, nullptr, nullptr, 1, &boot_exc);
  JSStringRelease(boot_s);
  if (boot_exc != nullptr) {
    out_error = jsc_val_to_utf8(fresh, boot_exc);
    JSGlobalContextRelease(fresh);
    return false;
  }

  JSValueRef wboot_val = jsc_get_prop(fresh, global, "__jsb_wboot");
  JSObjectRef wboot_fn = (wboot_val != nullptr && JSValueIsObject(fresh, wboot_val))
      ? JSValueToObject(fresh, wboot_val, nullptr)
      : nullptr;
  if (wboot_fn == nullptr || !JSObjectIsFunction(fresh, wboot_fn)) {
    out_error = "jsc_worker_bootstrap_fn_missing";
    JSGlobalContextRelease(fresh);
    return false;
  }

  JSObjectRef sources_obj = JSObjectMake(fresh, nullptr, nullptr);
  for (const auto &kv : snapshot.dev_module_sources) {
    JSStringRef v_str = jsc_make_str_std(kv.second);
    jsc_set_prop(fresh, sources_obj, kv.first.c_str(), JSValueMakeString(fresh, v_str));
    JSStringRelease(v_str);
  }
  JSStringRef entry_s = jsc_make_str_std(snapshot.entry_module_utf8.empty() ? "entry.js" : snapshot.entry_module_utf8);
  JSValueRef boot_args[2] = { sources_obj, JSValueMakeString(fresh, entry_s) };
  JSStringRelease(entry_s);

  JSValueRef call_exc = nullptr;
  (void)JSObjectCallAsFunction(fresh, wboot_fn, global, 2, boot_args, &call_exc);
  if (call_exc != nullptr) {
    out_error = jsc_val_to_utf8(fresh, call_exc);
    JSGlobalContextRelease(fresh);
    return false;
  }

  io_worker_ctx = fresh;
  return true;
}

void jsc_worker_thread_main(
    std::shared_ptr<JscWorkerPoolSharedQueue> shared,
    uint32_t worker_index) {
  JSContextGroupRef group = JSContextGroupCreate();
  if (group == nullptr) {
    return;
  }

  auto my_slot = std::make_shared<ActiveJscWorkerSlot>();
  my_slot->worker_index = worker_index;
  g_tls_jsc_worker_slot = my_slot.get();

  {
    std::lock_guard<std::mutex> lock(shared->mutex);
    if (shared->shutting_down) {
      g_tls_jsc_worker_slot = nullptr;
      JSContextGroupRelease(group);
      return;
    }
    shared->active_worker_slots.push_back(my_slot);
  }

  uint64_t loaded_generation = 0;
  JSGlobalContextRef worker_ctx = nullptr;

  while (true) {
    PendingJscWorkerJob job;
    JscWorkerBundleSnapshot bundle_snapshot;
    bool need_reload = false;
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
        uint8_t expected = 0u;
        if (!job.settle_flag ||
            job.settle_flag->compare_exchange_strong(expected, 1u, std::memory_order_acq_rel)) {
          CompletedJscJob expired;
          expired.kind = JscCompletionKind::WorkerGroupResult;
          expired.callback_id = job.callback_id;
          expired.ok = false;
          expired.error_message = format_jsc_cancel_error(JscCancelReason::Timeout, "");
          shared->completed_task_count += 1;
          shared->completed_jobs.push_back(std::move(expired));
          if (shared->owner_runtime != nullptr) {
            shared->owner_runtime->note_worker_completion_ready();
          }
        }
        continue;
      }

      my_slot->active_callback_id = job.callback_id;
      my_slot->active_settle_flag = job.settle_flag;
      my_slot->cancel_reason.store(0u, std::memory_order_release);
      my_slot->cancel_detail.clear();
      my_slot->has_deadline = job.has_deadline;
      my_slot->deadline = job.deadline;
      notify_watchdog = job.has_deadline;

      if (!shared->bundle.valid || shared->bundle.generation != loaded_generation) {
        bundle_snapshot = shared->bundle;
        need_reload = true;
      }
    }

    if (notify_watchdog) {
      {
        std::lock_guard<std::mutex> wlock(shared->mutex);
        shared->watchdog_poke = true;
      }
      shared->watchdog_cv.notify_one();
    }

    CompletedJscJob completion;
    completion.kind = JscCompletionKind::WorkerGroupResult;
    completion.callback_id = job.callback_id;

    do {
      if (need_reload || worker_ctx == nullptr) {
        if (!bundle_snapshot.valid) {
          completion.ok = false;
          completion.error_message = "worker_bundle_not_loaded";
          break;
        }
        std::string load_err;
        if (!reload_bundle_into_jsc_worker_context(
                group, worker_ctx, worker_index, bundle_snapshot, load_err)) {
          completion.ok = false;
          completion.error_message = load_err;
          break;
        }
        loaded_generation = bundle_snapshot.generation;
      }

      std::string deser_err;
      JSValueRef args_val = deserialize_jsc_node_recursive(worker_ctx, job.args_payload.root, deser_err);
      if (args_val == nullptr || !JSValueIsArray(worker_ctx, args_val)) {
        completion.ok = false;
        completion.error_message = deser_err.empty() ? "worker_args_deserialize_failed" : deser_err;
        break;
      }

      JSObjectRef global = JSContextGetGlobalObject(worker_ctx);
      JSObjectRef target_fn = nullptr;

      if (!job.task_id.empty()) {
        JSStringRef tid_s = jsc_make_str_std(job.task_id);
        JSValueRef tid_val = JSValueMakeString(worker_ctx, tid_s);
        JSStringRelease(tid_s);

        auto lookup_wt_map = [&]() -> bool {
          JSValueRef wt_val = jsc_get_prop(worker_ctx, global, "__jsb_wt");
          if (wt_val != nullptr && JSValueIsObject(worker_ctx, wt_val)) {
            JSObjectRef wt_obj = JSValueToObject(worker_ctx, wt_val, nullptr);
            JSValueRef get_val = jsc_get_prop(worker_ctx, wt_obj, "get");
            JSObjectRef get_fn = (get_val != nullptr && JSValueIsObject(worker_ctx, get_val))
                ? JSValueToObject(worker_ctx, get_val, nullptr)
                : nullptr;
            if (get_fn != nullptr && JSObjectIsFunction(worker_ctx, get_fn)) {
              JSValueRef found = JSObjectCallAsFunction(worker_ctx, get_fn, wt_obj, 1, &tid_val, nullptr);
              if (found != nullptr && JSValueIsObject(worker_ctx, found)) {
                JSObjectRef cand = JSValueToObject(worker_ctx, found, nullptr);
                if (cand != nullptr && JSObjectIsFunction(worker_ctx, cand)) {
                  target_fn = cand;
                  return true;
                }
              }
            }
          }
          return false;
        };

        if (!lookup_wt_map()) {
          JSValueRef ws_val = jsc_get_prop(worker_ctx, global, "__jsb_ws");
          JSObjectRef ws_fn = (ws_val != nullptr && JSValueIsObject(worker_ctx, ws_val))
              ? JSValueToObject(worker_ctx, ws_val, nullptr)
              : nullptr;
          if (ws_fn != nullptr && JSObjectIsFunction(worker_ctx, ws_fn)) {
            (void)JSObjectCallAsFunction(worker_ctx, ws_fn, global, 1, &tid_val, nullptr);
          }
          (void)lookup_wt_map();
        }
      }

      if (target_fn == nullptr && !job.export_spec.empty()) {
        JSValueRef wr_val = jsc_get_prop(worker_ctx, global, "__jsb_wr");
        JSObjectRef wr_fn = (wr_val != nullptr && JSValueIsObject(worker_ctx, wr_val))
            ? JSValueToObject(worker_ctx, wr_val, nullptr)
            : nullptr;
        if (wr_fn != nullptr && JSObjectIsFunction(worker_ctx, wr_fn)) {
          JSStringRef spec_s = jsc_make_str_std(job.export_spec);
          JSValueRef spec_val = JSValueMakeString(worker_ctx, spec_s);
          JSStringRelease(spec_s);
          JSValueRef wr_exc = nullptr;
          JSValueRef resolved = JSObjectCallAsFunction(worker_ctx, wr_fn, global, 1, &spec_val, &wr_exc);
          if (wr_exc == nullptr && resolved != nullptr && JSValueIsObject(worker_ctx, resolved)) {
            JSObjectRef cand = JSValueToObject(worker_ctx, resolved, nullptr);
            if (cand != nullptr && JSObjectIsFunction(worker_ctx, cand)) {
              target_fn = cand;
            }
          }
        }
      }

      if (target_fn == nullptr) {
        completion.ok = false;
        completion.error_message = std::string("worker_task_not_found:") +
            (!job.task_id.empty() ? job.task_id : job.export_spec);
        break;
      }

      JSObjectRef args_arr = JSValueToObject(worker_ctx, args_val, nullptr);
      JSValueRef len_val = jsc_get_prop(worker_ctx, args_arr, "length");
      const uint32_t call_argc = (len_val != nullptr && JSValueIsNumber(worker_ctx, len_val))
          ? static_cast<uint32_t>(std::max<double>(0.0, JSValueToNumber(worker_ctx, len_val, nullptr)))
          : 0u;
      std::vector<JSValueRef> call_argv(call_argc);
      for (uint32_t i = 0; i < call_argc; ++i) {
        call_argv[i] = JSObjectGetPropertyAtIndex(worker_ctx, args_arr, i, nullptr);
        if (call_argv[i] == nullptr) {
          call_argv[i] = JSValueMakeUndefined(worker_ctx);
        }
      }

      JSValueRef call_exc = nullptr;
      JSValueRef call_res = JSObjectCallAsFunction(
          worker_ctx,
          target_fn,
          nullptr,
          call_argc,
          call_argv.empty() ? nullptr : call_argv.data(),
          &call_exc);
      if (call_exc != nullptr) {
        completion.ok = false;
        completion.error_message = jsc_val_to_utf8(worker_ctx, call_exc);
        break;
      }

      std::unordered_set<const void *> ser_visited;
      std::string ser_err;
      completion.ok = serialize_jsc_node_recursive(
          worker_ctx,
          call_res,
          completion.worker_result.root,
          nullptr,
          ser_visited,
          0u,
          ser_err);
      if (!completion.ok) {
        completion.error_message = ser_err;
      }
    } while (false);

    bool exit_loop = false;
    {
      std::lock_guard<std::mutex> lock(shared->mutex);
      exit_loop = shared->shutting_down;
      my_slot->active_callback_id = 0u;
      my_slot->active_settle_flag.reset();
      my_slot->cancel_reason.store(0u, std::memory_order_release);
      my_slot->cancel_detail.clear();
      my_slot->has_deadline = false;

      if (!exit_loop) {
        uint8_t expected = 0u;
        if (!job.settle_flag ||
            job.settle_flag->compare_exchange_strong(expected, 2u, std::memory_order_acq_rel)) {
          shared->completed_task_count += 1;
          shared->completed_jobs.push_back(std::move(completion));
          if (shared->owner_runtime != nullptr) {
            shared->owner_runtime->note_worker_completion_ready();
          }
        }
      }
    }
    if (exit_loop) {
      break;
    }
  }

  {
    std::lock_guard<std::mutex> lock(shared->mutex);
    auto sit = std::find(shared->active_worker_slots.begin(), shared->active_worker_slots.end(), my_slot);
    if (sit != shared->active_worker_slots.end()) {
      shared->active_worker_slots.erase(sit);
    }
  }

  g_tls_jsc_worker_slot = nullptr;
  if (worker_ctx != nullptr) {
    JSGlobalContextRelease(worker_ctx);
  }
  JSContextGroupRelease(group);
}

void ensure_jsc_workers_spawned_locked(JscWorkerPoolState *state) {
  auto &shared = state->shared;
  uint32_t cancelled_busy = 0u;
  for (const auto &slot : shared->active_worker_slots) {
    if (slot && slot->active_callback_id != 0u &&
        slot->cancel_reason.load(std::memory_order_acquire) != 0u) {
      cancelled_busy += 1u;
    }
  }
  const uint32_t allowed_cap = shared->configured_max_workers + std::min<uint32_t>(2u, cancelled_busy);
  const uint32_t needed = std::min<uint32_t>(
      allowed_cap,
      std::max<uint32_t>(1u, static_cast<uint32_t>(shared->pending_jobs.size()) + cancelled_busy));
  while (shared->spawned_workers < needed && !shared->shutting_down) {
    const uint32_t idx = shared->spawned_workers++;
    state->worker_threads.emplace_back(&jsc_worker_thread_main, shared, idx);
  }
}

// __jsb_wc(maxWorkers?): 配置或查询 JSC WorkerPool 并发统计
JSValueRef jsc_worker_pool_configure_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *) {
  JscWorkerPoolState *state = lookup_jsc_pool_state(ctx);
  uint32_t max_w = default_jsc_worker_thread_count();
  uint32_t active_w = 0u;
  uint64_t completed = 0u;
  if (state != nullptr) {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (argc >= 1u && JSValueIsNumber(ctx, argv[0])) {
      const double req = JSValueToNumber(ctx, argv[0], nullptr);
      if (std::isfinite(req) && req >= 1.0) {
        state->shared->configured_max_workers =
            static_cast<uint32_t>(std::clamp<int>(static_cast<int>(req), 1, 16));
      }
    }
    max_w = state->shared->configured_max_workers;
    active_w = state->shared->spawned_workers;
    completed = state->shared->completed_task_count;
  }
  JSObjectRef out = JSObjectMake(ctx, nullptr, nullptr);
  jsc_set_prop(ctx, out, "maxWorkers", JSValueMakeNumber(ctx, static_cast<double>(max_w)));
  jsc_set_prop(ctx, out, "activeWorkers", JSValueMakeNumber(ctx, static_cast<double>(active_w)));
  jsc_set_prop(ctx, out, "completedTasks", JSValueMakeNumber(ctx, static_cast<double>(completed)));
  jsc_set_prop(ctx, out, "mainOsThreadId", JSValueMakeNumber(ctx, static_cast<double>(current_apple_os_thread_id())));
  return out;
}

// __jsb_wp(taskId, exportSpec, argsArray, transferList, resolve, reject, timeoutMs?)
JSValueRef jsc_worker_pool_post_task_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *exception) {
  JscWorkerPoolState *state = lookup_jsc_pool_state(ctx);
  if (state == nullptr || argc < 6u) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_WORKER_POOL_NOT_INITIALIZED");
    }
    return JSValueMakeUndefined(ctx);
  }

  JSObjectRef resolve_fn = JSValueIsObject(ctx, argv[4]) ? JSValueToObject(ctx, argv[4], nullptr) : nullptr;
  JSObjectRef reject_fn = JSValueIsObject(ctx, argv[5]) ? JSValueToObject(ctx, argv[5], nullptr) : nullptr;
  if (resolve_fn == nullptr || !JSObjectIsFunction(ctx, resolve_fn) ||
      reject_fn == nullptr || !JSObjectIsFunction(ctx, reject_fn)) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_WORKER_CALLBACK_INVALID");
    }
    return JSValueMakeUndefined(ctx);
  }

  PendingJscWorkerJob job;
  job.task_id = JSValueIsString(ctx, argv[0]) ? jsc_val_to_utf8(ctx, argv[0]) : std::string();
  job.export_spec = JSValueIsString(ctx, argv[1]) ? jsc_val_to_utf8(ctx, argv[1]) : std::string();
  job.settle_flag = std::make_shared<std::atomic<uint8_t>>(0u);

  if (argc >= 7u && JSValueIsNumber(ctx, argv[6])) {
    const double tms = JSValueToNumber(ctx, argv[6], nullptr);
    if (std::isfinite(tms) && tms > 0.0) {
      job.has_deadline = true;
      job.deadline = std::chrono::steady_clock::now() +
          std::chrono::milliseconds(static_cast<int64_t>(std::ceil(tms)));
    }
  }

  std::unordered_set<const void *> visited;
  std::string ser_err;
  if (!serialize_jsc_node_recursive(
          ctx,
          argv[2],
          job.args_payload.root,
          &job.args_payload.main_protected_objects,
          visited,
          0u,
          ser_err)) {
    for (JSObjectRef pobj : job.args_payload.main_protected_objects) {
      JSValueUnprotect(ctx, pobj);
    }
    JSValueRef err_val = jsc_make_error_val(ctx, ser_err);
    (void)JSObjectCallAsFunction(ctx, reject_fn, nullptr, 1, &err_val, nullptr);
    return JSValueMakeNumber(ctx, 0.0);
  }

  const uint64_t cb_id = state->next_callback_id++;
  job.callback_id = cb_id;

  JSValueProtect(ctx, resolve_fn);
  JSValueProtect(ctx, reject_fn);
  JscMainCallbackEntry cb_entry;
  cb_entry.resolve_fn = resolve_fn;
  cb_entry.reject_fn = reject_fn;
  cb_entry.protected_buffers = std::move(job.args_payload.main_protected_objects);
  state->main_callbacks.emplace(cb_id, std::move(cb_entry));

  const bool wake_watchdog = job.has_deadline;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (wake_watchdog) {
      ensure_jsc_watchdog_started_locked(state);
      state->shared->watchdog_poke = true;
    }
    state->shared->pending_jobs.push_back(std::move(job));
    ensure_jsc_workers_spawned_locked(state);
  }
  state->shared->cv.notify_one();
  if (wake_watchdog) {
    state->shared->watchdog_cv.notify_one();
  }
  return JSValueMakeNumber(ctx, static_cast<double>(cb_id));
}

// __jsb_wx(jobId, reasonText?, reasonKind?): 取消单个 WorkerPool 或 runTaskAsync 任务
JSValueRef jsc_worker_pool_cancel_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *) {
  JscWorkerPoolState *state = lookup_jsc_pool_state(ctx);
  if (state == nullptr || argc < 1u || !JSValueIsNumber(ctx, argv[0])) {
    return JSValueMakeBoolean(ctx, false);
  }
  const uint64_t job_id = static_cast<uint64_t>(JSValueToNumber(ctx, argv[0], nullptr));
  const std::string detail = (argc >= 2u && JSValueIsString(ctx, argv[1]))
      ? jsc_val_to_utf8(ctx, argv[1])
      : std::string();
  JscCancelReason reason = JscCancelReason::Aborted;
  if (argc >= 3u && JSValueIsNumber(ctx, argv[2]) &&
      static_cast<int>(JSValueToNumber(ctx, argv[2], nullptr)) == 2) {
    reason = JscCancelReason::Timeout;
  }
  bool cancelled = false;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    cancelled = cancel_jsc_job_locked(*state->shared, job_id, reason, detail);
  }
  return JSValueMakeBoolean(ctx, cancelled);
}

// __jsb_aa(slotId, argsArray, resolve, reject, timeoutMs?): 异步 WorkerThreadPool 原生 AOT 任务
struct JscAsyncAotTaskPayload {
  std::shared_ptr<JscWorkerPoolSharedQueue> shared;
  uint64_t callback_id = 0;
  uint32_t slot_id = 0;
  std::vector<JsBradgeAotValue> args;
  std::vector<std::string> temp_strings;
  std::shared_ptr<std::atomic<uint8_t>> settle_flag;
};

void jsc_async_aot_task_thunk(void *userdata) {
  std::unique_ptr<JscAsyncAotTaskPayload> task(static_cast<JscAsyncAotTaskPayload *>(userdata));
  if (!task || !task->shared) {
    return;
  }
  if (task->settle_flag && task->settle_flag->load(std::memory_order_acquire) != 0u) {
    return;
  }

  CompletedJscJob comp;
  comp.kind = JscCompletionKind::AsyncAotResult;
  comp.callback_id = task->callback_id;

  ScopedJscAotLease lease;
  if (!lease.acquired || lease.dispatch == nullptr || lease.host == nullptr) {
    comp.ok = false;
    comp.error_message = "JSB_AOT_NOT_REGISTERED: Static AOT module is not registered.";
  } else {
    const int32_t rc = lease.dispatch(
        task->slot_id,
        static_cast<int32_t>(task->args.size()),
        task->args.empty() ? nullptr : task->args.data(),
        &comp.aot_result,
        lease.host);
    if (rc != 0) {
      comp.ok = false;
      comp.error_message = std::string("JSB_AOT_EXECUTION_FAILED:") + std::to_string(rc);
    } else {
      comp.ok = true;
      if (comp.aot_result.tag == 3u && comp.aot_result.str_ptr != nullptr && comp.aot_result.str_len > 0u) {
        comp.aot_owned_string.assign(comp.aot_result.str_ptr, comp.aot_result.str_len);
        comp.aot_result.str_ptr = nullptr;
      }
    }
  }

  uint8_t expected = 0u;
  if (task->settle_flag &&
      !task->settle_flag->compare_exchange_strong(expected, 2u, std::memory_order_acq_rel)) {
    return;
  }

  std::lock_guard<std::mutex> lock(task->shared->mutex);
  task->shared->active_aot_jobs.erase(task->callback_id);
  if (task->shared->shutting_down) {
    return;
  }
  task->shared->completed_task_count += 1;
  task->shared->completed_jobs.push_back(std::move(comp));
  if (task->shared->owner_runtime != nullptr) {
    task->shared->owner_runtime->note_worker_completion_ready();
  }
}

JSValueRef jsc_aot_run_async_cb(
    JSContextRef ctx,
    JSObjectRef,
    JSObjectRef,
    size_t argc,
    const JSValueRef argv[],
    JSValueRef *exception) {
  JscWorkerPoolState *state = lookup_jsc_pool_state(ctx);
  if (state == nullptr || argc < 4u || !JSValueIsNumber(ctx, argv[0])) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_AOT_ASYNC_INVALID_CALL");
    }
    return JSValueMakeUndefined(ctx);
  }

  JSObjectRef resolve_fn = JSValueIsObject(ctx, argv[2]) ? JSValueToObject(ctx, argv[2], nullptr) : nullptr;
  JSObjectRef reject_fn = JSValueIsObject(ctx, argv[3]) ? JSValueToObject(ctx, argv[3], nullptr) : nullptr;
  if (resolve_fn == nullptr || !JSObjectIsFunction(ctx, resolve_fn) ||
      reject_fn == nullptr || !JSObjectIsFunction(ctx, reject_fn)) {
    if (exception != nullptr) {
      *exception = jsc_make_error_val(ctx, "JSB_AOT_ASYNC_CALLBACK_INVALID");
    }
    return JSValueMakeUndefined(ctx);
  }

  auto payload = std::make_unique<JscAsyncAotTaskPayload>();
  payload->shared = state->shared;
  payload->slot_id = static_cast<uint32_t>(JSValueToNumber(ctx, argv[0], nullptr));
  payload->settle_flag = std::make_shared<std::atomic<uint8_t>>(0u);

  std::vector<JSObjectRef> protected_buffers;
  if (JSValueIsArray(ctx, argv[1])) {
    JSObjectRef arr = JSValueToObject(ctx, argv[1], nullptr);
    JSValueRef len_val = jsc_get_prop(ctx, arr, "length");
    const uint32_t len = (len_val != nullptr && JSValueIsNumber(ctx, len_val))
        ? static_cast<uint32_t>(std::max<double>(0.0, JSValueToNumber(ctx, len_val, nullptr)))
        : 0u;
    payload->args.resize(len);
    payload->temp_strings.reserve(4u);
    for (uint32_t i = 0; i < len; ++i) {
      JSValueRef item = JSObjectGetPropertyAtIndex(ctx, arr, i, nullptr);
      if (!extract_jsc_aot_arg_value(
              ctx, item, payload->args[i], payload->temp_strings, &protected_buffers)) {
        for (JSObjectRef pb : protected_buffers) {
          JSValueUnprotect(ctx, pb);
        }
        JSValueRef err_val = jsc_make_error_val(ctx, "JSB_AOT_ARG_UNSUPPORTED");
        (void)JSObjectCallAsFunction(ctx, reject_fn, nullptr, 1, &err_val, nullptr);
        return JSValueMakeNumber(ctx, 0.0);
      }
    }
    // 修复 temp_strings 重分配可能失效的指针
    size_t str_idx = 0u;
    for (uint32_t i = 0; i < len; ++i) {
      if (payload->args[i].tag == 3u && str_idx < payload->temp_strings.size()) {
        payload->args[i].str_ptr = payload->temp_strings[str_idx].data();
        payload->args[i].str_len = static_cast<uint32_t>(payload->temp_strings[str_idx].size());
        str_idx += 1u;
      }
    }
  }

  const uint64_t cb_id = state->next_callback_id++;
  payload->callback_id = cb_id;

  bool has_deadline = false;
  std::chrono::steady_clock::time_point deadline{};
  if (argc >= 5u && JSValueIsNumber(ctx, argv[4])) {
    const double tms = JSValueToNumber(ctx, argv[4], nullptr);
    if (std::isfinite(tms) && tms > 0.0) {
      has_deadline = true;
      deadline = std::chrono::steady_clock::now() +
          std::chrono::milliseconds(static_cast<int64_t>(std::ceil(tms)));
    }
  }

  JSValueProtect(ctx, resolve_fn);
  JSValueProtect(ctx, reject_fn);
  JscMainCallbackEntry cb_entry;
  cb_entry.resolve_fn = resolve_fn;
  cb_entry.reject_fn = reject_fn;
  cb_entry.protected_buffers = std::move(protected_buffers);
  state->main_callbacks.emplace(cb_id, std::move(cb_entry));

  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    ActiveJscAsyncAotEntry aot_entry;
    aot_entry.settle_flag = payload->settle_flag;
    aot_entry.has_deadline = has_deadline;
    aot_entry.deadline = deadline;
    state->shared->active_aot_jobs[cb_id] = std::move(aot_entry);
    if (has_deadline) {
      ensure_jsc_watchdog_started_locked(state);
      state->shared->watchdog_poke = true;
    }
  }
  if (has_deadline) {
    state->shared->watchdog_cv.notify_one();
  }

  WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
  if (wtp != nullptr) {
    const WorkerThreadPool::TaskID tid = wtp->add_native_task(
        &jsc_async_aot_task_thunk,
        payload.release(),
        true,
        "JsBradgeJscAsyncAot");
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    state->shared->active_wtp_tasks.push_back(tid);
  } else {
    jsc_async_aot_task_thunk(payload.release());
  }

  return JSValueMakeNumber(ctx, static_cast<double>(cb_id));
}

} // namespace

bool ensure_jsc_worker_and_parallel_aot_installed(
    JavaScriptCoreRuntime *runtime,
    void *raw_js_global_context) {
  if (runtime == nullptr || raw_js_global_context == nullptr) {
    return false;
  }
  auto *ctx = static_cast<JSGlobalContextRef>(raw_js_global_context);
  (void)get_or_create_jsc_pool_state(runtime);

  JSObjectRef global = JSContextGetGlobalObject(ctx);
  jsc_set_prop(
      ctx,
      global,
      "__jsbradgeOsThreadId",
      JSValueMakeNumber(ctx, static_cast<double>(current_apple_os_thread_id())));
  install_jsc_func(ctx, global, "__jsb_wc", &jsc_worker_pool_configure_cb);
  install_jsc_func(ctx, global, "__jsb_wp", &jsc_worker_pool_post_task_cb);
  install_jsc_func(ctx, global, "__jsb_wx", &jsc_worker_pool_cancel_cb);
  install_jsc_func(ctx, global, "__jsb_a", &jsc_aot_call_sync_cb);
  install_jsc_func(ctx, global, "__jsb_ap", &jsc_aot_parallel_range_cb);
  install_jsc_func(ctx, global, "__jsb_aa", &jsc_aot_run_async_cb);
  return true;
}

void configure_jsc_worker_pool_dev_bundle(
    JavaScriptCoreRuntime *runtime,
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only) {
  if (runtime == nullptr) {
    return;
  }
  JscWorkerPoolState *state = get_or_create_jsc_pool_state(runtime);
  std::lock_guard<std::mutex> lock(state->shared->mutex);
  JscWorkerBundleSnapshot &b = state->shared->bundle;
  b.generation += 1u;
  b.valid = true;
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
        src_str.assign(
            reinterpret_cast<const char *>(bytes.ptr()),
            static_cast<size_t>(bytes.size()));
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
}

bool has_pending_jsc_worker_completions(const JavaScriptCoreRuntime *runtime) noexcept {
  return runtime != nullptr && runtime->peek_worker_completion_ready_flag();
}

bool drain_jsc_worker_pool_completions(JavaScriptCoreRuntime *runtime) {
  if (runtime == nullptr || runtime->get_raw_js_context() == nullptr) {
    return false;
  }
  auto *state = static_cast<JscWorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (state == nullptr) {
    return false;
  }

  std::deque<CompletedJscJob> batch;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    if (state->shared->completed_jobs.empty()) {
      runtime->clear_worker_completion_ready_flag();
      return false;
    }
    batch.swap(state->shared->completed_jobs);
    runtime->clear_worker_completion_ready_flag();
    WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
    if (wtp != nullptr && !state->shared->active_wtp_tasks.empty()) {
      auto &tasks = state->shared->active_wtp_tasks;
      tasks.erase(
          std::remove_if(
              tasks.begin(),
              tasks.end(),
              [wtp](WorkerThreadPool::TaskID tid) { return wtp->is_task_completed(tid); }),
          tasks.end());
    }
  }

  auto *ctx = static_cast<JSGlobalContextRef>(runtime->get_raw_js_context());
  bool settled_any = false;
  for (auto &item : batch) {
    auto it = state->main_callbacks.find(item.callback_id);
    if (it == state->main_callbacks.end()) {
      continue;
    }
    JscMainCallbackEntry cb = std::move(it->second);
    state->main_callbacks.erase(it);

    for (JSObjectRef pb : cb.protected_buffers) {
      JSValueUnprotect(ctx, pb);
    }

    if (item.ok) {
      JSValueRef res_val = nullptr;
      std::string deser_err;
      if (item.kind == JscCompletionKind::AsyncAotResult) {
        res_val = aot_result_to_jsc_value(ctx, item.aot_result, &item.aot_owned_string);
      } else {
        res_val = deserialize_jsc_node_recursive(ctx, item.worker_result.root, deser_err);
      }
      if (res_val != nullptr) {
        (void)JSObjectCallAsFunction(ctx, cb.resolve_fn, nullptr, 1, &res_val, nullptr);
      } else {
        JSValueRef err_val = jsc_make_error_val(
            ctx, deser_err.empty() ? "worker_result_deserialize_failed" : deser_err);
        (void)JSObjectCallAsFunction(ctx, cb.reject_fn, nullptr, 1, &err_val, nullptr);
      }
    } else {
      JSValueRef err_val = jsc_make_error_val(
          ctx, item.error_message.empty() ? "worker_task_failed" : item.error_message);
      (void)JSObjectCallAsFunction(ctx, cb.reject_fn, nullptr, 1, &err_val, nullptr);
    }

    JSValueUnprotect(ctx, cb.resolve_fn);
    JSValueUnprotect(ctx, cb.reject_fn);
    settled_any = true;
  }
  return settled_any;
}

void shutdown_jsc_worker_pool(JavaScriptCoreRuntime *runtime) {
  if (runtime == nullptr) {
    return;
  }
  auto *state = static_cast<JscWorkerPoolState *>(runtime->get_worker_pool_state_raw());
  if (state == nullptr) {
    return;
  }
  runtime->set_worker_pool_state_raw(nullptr);
  runtime->clear_worker_completion_ready_flag();

  if (state->main_global_ctx != nullptr) {
    std::lock_guard<std::mutex> lock(g_jsc_pool_lookup_mutex);
    g_jsc_pool_by_main_ctx.erase(state->main_global_ctx);
  }

  std::vector<WorkerThreadPool::TaskID> wtp_tasks;
  {
    std::lock_guard<std::mutex> lock(state->shared->mutex);
    state->shared->shutting_down = true;
    state->shared->owner_runtime = nullptr;
    for (const auto &slot : state->shared->active_worker_slots) {
      if (slot) {
        slot->cancel_reason.store(static_cast<uint8_t>(JscCancelReason::Aborted), std::memory_order_release);
      }
    }
    state->shared->pending_jobs.clear();
    state->shared->completed_jobs.clear();
    state->shared->active_aot_jobs.clear();
    wtp_tasks.swap(state->shared->active_wtp_tasks);
  }
  state->shared->cv.notify_all();
  state->shared->watchdog_cv.notify_all();

  for (auto &t : state->worker_threads) {
    if (t.joinable()) {
      t.join();
    }
  }
  if (state->watchdog_thread.joinable()) {
    state->watchdog_thread.join();
  }

  WorkerThreadPool *wtp = WorkerThreadPool::get_singleton();
  if (wtp != nullptr) {
    for (WorkerThreadPool::TaskID tid : wtp_tasks) {
      (void)wtp->wait_for_task_completion(tid);
    }
  }

  auto *ctx = static_cast<JSGlobalContextRef>(runtime->get_raw_js_context());
  if (ctx != nullptr) {
    for (auto &kv : state->main_callbacks) {
      for (JSObjectRef pb : kv.second.protected_buffers) {
        JSValueUnprotect(ctx, pb);
      }
      if (kv.second.resolve_fn != nullptr) {
        JSValueUnprotect(ctx, kv.second.resolve_fn);
      }
      if (kv.second.reject_fn != nullptr) {
        JSValueUnprotect(ctx, kv.second.reject_fn);
      }
    }
  }
  state->main_callbacks.clear();
  delete state;
}

#else // !defined(__APPLE__)

bool ensure_jsc_worker_and_parallel_aot_installed(
    JavaScriptCoreRuntime *runtime,
    void *raw_js_global_context) {
  (void)runtime;
  (void)raw_js_global_context;
  return false;
}

void configure_jsc_worker_pool_dev_bundle(
    JavaScriptCoreRuntime *runtime,
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only) {
  (void)runtime;
  (void)module_sources;
  (void)parsed_manifest;
  (void)hot_update_only;
}

bool has_pending_jsc_worker_completions(const JavaScriptCoreRuntime *runtime) noexcept {
  (void)runtime;
  return false;
}

bool drain_jsc_worker_pool_completions(JavaScriptCoreRuntime *runtime) {
  (void)runtime;
  return false;
}

void shutdown_jsc_worker_pool(JavaScriptCoreRuntime *runtime) {
  (void)runtime;
}

#endif // defined(__APPLE__)

} // namespace godot
