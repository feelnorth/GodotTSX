#pragma once

// Apple iOS / macOS JavaScriptCore 多核 WorkerPool 与原生静态 AOT 并行计算桥接层
// 仅使用 Apple 公开 <JavaScriptCore/JavaScriptCore.h> C API（零私有 SPI、符合 App Store W^X 规范）

#include <godot_cpp/variant/dictionary.hpp>
#include <godot_cpp/variant/string.hpp>

namespace godot {

class JavaScriptCoreRuntime;

// 在主线程 JSContextRef 中安装 Tier 1 WorkerPool (__jsb_wc/__jsb_wp/__jsb_wx) 与 Tier 2 AOT (__jsb_a/__jsb_ap/__jsb_aa)
bool ensure_jsc_worker_and_parallel_aot_installed(
    JavaScriptCoreRuntime *runtime,
    void *raw_js_global_context);

// 同步开发期或发布期 CommonJS 模块源码快照到 JSC Worker 线程池
void configure_jsc_worker_pool_dev_bundle(
    JavaScriptCoreRuntime *runtime,
    const Dictionary &module_sources,
    const Dictionary &parsed_manifest,
    bool hot_update_only = false);

// 快速无锁查询是否有待主线程结算的 Worker / 异步 AOT 完成项
bool has_pending_jsc_worker_completions(const JavaScriptCoreRuntime *runtime) noexcept;

// 在 Godot 主线程帧安全点排空并结算所有已完成的 WorkerPool / runTaskAsync Promise
bool drain_jsc_worker_pool_completions(JavaScriptCoreRuntime *runtime);

// 安全关闭并回收所有后台 JSContextGroup 线程、看门狗线程及受保护的 JSValue 句柄
void shutdown_jsc_worker_pool(JavaScriptCoreRuntime *runtime);

} // namespace godot
