#pragma once

// V8 Fast API 零分配向量变换直通桥头文件：
// 为编译期逃逸分析确认不逃逸的 Node3D / Node2D / Control 向量变换读写提供直接标量通道。

#include "../../core/godottsx_build_config.h"

#if defined(GODOTTSX_WITH_V8)
#include <v8.h>
#endif

namespace godot {

class V8TypedObjectArena;

#if defined(GODOTTSX_WITH_V8)

// 在 V8 Context 上挂载只读隐藏对象 `__jsb_vf`（含 v8::CFunction 快路径与 4-double 暂存槽）
void install_v8_fast_vector_transform_bridge(
    v8::Isolate *isolate,
    v8::Local<v8::Context> context,
    V8TypedObjectArena *arena);

// 在 TypedObjectArena 拆卸前释放关联的向量直通桥状态
void dispose_v8_fast_vector_transform_bridge(V8TypedObjectArena *arena) noexcept;

#endif // defined(GODOTTSX_WITH_V8)

} // namespace godot
