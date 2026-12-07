#pragma once

#include "../../core/godottsx_build_config.h"
#include "../../core/godottsx_bundle_crypto.h"

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#endif

#include <cstdint>
#include <memory>
#include <string>
#include <vector>

namespace godot {

class V8Runtime;

#if defined(GODOTTSX_WITH_V8)

bool extract_v8_aot_arg_value(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    v8::Local<v8::Value> val,
    GodotTSXAotValue &dst,
    std::vector<std::string> &temp_utf8_strings,
    std::vector<std::shared_ptr<v8::BackingStore>> *out_pinned_stores = nullptr);

bool ensure_v8_aot_bridge_installed(v8::Isolate *isolate, v8::Local<v8::Context> context);

bool ensure_v8_worker_and_parallel_aot_installed(
    V8Runtime *runtime,
    v8::Isolate *isolate,
    v8::Local<v8::Context> context);

#endif

void configure_v8_worker_pool_dev_bundle(
    V8Runtime *runtime,
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only = false);

void configure_v8_worker_pool_protected_bundle(
    V8Runtime *runtime,
    const String &archive_path,
    const Dictionary &parsed_manifest);

bool drain_v8_worker_pool_completions(V8Runtime *runtime);

void shutdown_v8_worker_pool(V8Runtime *runtime);

} // namespace godot
