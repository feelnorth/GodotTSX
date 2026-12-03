# 公开 GDExtension fresh Node attach 成本模型

2026-11-11，Windows V8 speed，候选基线 ee25。

## 1. 已确认的差异

**实测。** `scene_churn` 的计时体每轮创建、挂接、读取父节点、连接前 64 个
`tree_exited`、脱离并显式释放 512 个 `Node3D`。生成源码位于
`tools/windows-v8-canonical-commercial/workload-runtime-source.cjs`。

**实测。** JsBradge 的 direct constructor 路径是
`jsb_typed_direct_construct_Node3D` → `memnew(Node3D)` →
`V8TypedObjectArena::allocate_in_valid_context` →
`attach_engine_object_host_binding` → 公开 Object Host `attach` → `write_binding_state`。
当前 `write_binding_state` 对每个 Node 执行 `object_get_instance_id`、RefCounted 判断、
Node 判断、`Node.get_parent()` 和 `Node.is_inside_tree()`。

**实测。** GodotJS 的 native 构造路径是 `ClassDB::instantiate` →
`Environment::bind_godot_object`。它把对象加入 ObjectDB、设置 V8 引用并调用
`get_instance_binding`，没有构造期的 parent／tree 状态查询。源码位于
`.tools/godotjs-source/bridge/jsb_transpiler.h`、`jsb_environment.cpp`。

**实测。** ee25 与 b4b2 的差异只有公开 Object provider 的构造入口。direct constructor
绕过 `construct_attached_with_state`，因此 ee25 的 73 字节 public constructor 对
scene_churn 的 direct Node 路径没有执行作用。ee25 场景为 1.873702 ms，b4b2 为
1.839123 ms，GodotJS 为 1.589637 ms。ee25 的完整非计时计数仍为每轮 20,480 次
构造归属延迟、20,480 次销毁确认、20,736 次 identity 命中和零状态查询。

## 2. 修改范围

为公开 provider 增加 Runtime 内部的 fresh non-Ref Node attach 路径。它复用原有
session、owner、OPEN、binding record、native-free callback、identity map 和回收协议，
只把构造后第一次数态采集替换为已知状态发布。

已知状态直接写入

- `object_id = object_get_instance_id(object)`
- `NODE` 标志
- `NODE_ATTACHED` 清零
- `reference_count = 0`

此路径只由生成的 direct constructor 在 `memnew` 返回后、对象进入 V8 或发生任何用户
可见重入前调用。RefCounted、非 Node、Variant 构造、编辑器回退和普通现有对象 attach
仍使用原 `write_binding_state`。

## 3. 安全性证明

**线程。** direct constructor 和新 attach 都在 arena owner thread。公开 provider
继续检查 session magic、owner thread 和 OPEN 状态。

**对象状态。** 生成 direct constructor 返回的是新分配的 native 对象。调用顺序在
`construct_typed_object` 内，V8 wrapper 尚未发布，JS 代码尚未获得对象。新对象没有
父节点，也没有进入 SceneTree。非 Ref 和 Node 条件来自已注册的生成 class metadata。

**ABA。** fresh path 仍分配同一个 arena record，随后发布相同 runtime id、generation、
host binding tuple 和 pointer map。没有新增缓存或地址复用规则。

**回收。** Host binding 仍在对象销毁前注册。`node.free()`、引擎 native-free callback、
identity erase、journal 和 teardown 继续走原路径。构造返回后的普通调用仍能通过
`query_binding_state` 观察真实 attached 状态。

**重入。** fresh path 不调用 `Node.get_parent()`、`Node.is_inside_tree()` 或其他
可能触发额外引擎调用的查询。公开 provider 的 binding 发布仍在原 `pending_attach`
保护下，构造完成后 arena 仍执行原 record 和 identity 发布。

## 4. 成本与适用范围

**性能。** 每个 fresh non-Ref Node 删除一次完整构造期状态采集。scene_churn 每轮
20,480 个对象，frame_mixed 每个准备阶段创建 512 个对象。独立纳秒收益尚未测量。

**包体。** 只增加一个 provider 分支和一个调用入口，不增加对象 record 字段、identity
表、生成类副本或 Host ABI 字段。预计只影响 Windows speed DLL。compact 保留原路径。

**实测。** release DLL 为 70,097,920 字节，test-probes DLL 为 70,600,704 字节。ee25
对应产物分别为 70,097,408 和 70,601,216 字节。release 增加 512 字节，test-probes
减少 512 字节，均未增加对象 record 或 Host ABI 字段。

**平台。** 代码只在公开 GDExtension 的 Windows V8 speed 条件下启用。Android、微信、
抖音和其他平台不构建、不验收。引擎和共同 Host 不修改。

**维护。** fresh 条件集中在一个 provider 函数。未来 Godot 版本只需复核 direct
constructor 对象尚未暴露、Node 初始 detached 语义和 class metadata 条件。

**Amdahl。** 设构造期 `write_binding_state` 占整个 scene_churn 时间比例为 `f`，
新分支开销为 `h`，理论加速为 `1 / (1 - f + h)`。当前没有把 `f` 单独计时，不能
从总耗时推导收益。

**产品价值。** GodotJS 若补齐同一 fresh attach 优化，JsBradge 仍保留公开 GDExtension
部署、类型化 API、诊断、构建和热重载能力。

## 5. 验证计划

先做源码和编译控制流验证，再构建 Windows V8 speed release 与 test-probes。两份 DLL
分别通过原 14 项正确性、官方模板和编辑器准入、两库各 25×40 完整非计时。重点核对
scene_churn 每轮 `nodeStateQueryCount = 0`、identity 命中、native destroy、journal
cancel 和 teardown 计数保持原值。正式性能测试需要新的单次授权。
