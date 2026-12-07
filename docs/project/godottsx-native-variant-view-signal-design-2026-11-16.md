# Native Variant view signal 路径设计与成本模型

日期：2026-11-16

## 目标

审查 Windows V8 生成的类型化信号入口（例如 `connectTreeExited(callable)`）中 `CallableVariant` 的重复物化。旧路径把合法 Native Variant wrapper 编码成 `GodotTSXTypedValue::VARIANT`，再在生成 signal thunk 中还原为 `Variant`，随后从 `Variant` 复制出 `Callable`。本设计评估删除中间 `Variant` 物化的通用内部路径，保留原 JS API、公开 GDExtension 和生命周期合同。

## 当前完整步骤

源码调用图如下。

1. `v8_direct_typed_signal_connect` 读取 `CallableVariant` wrapper。
2. `read_v8_typed_argument_envelope` 校验 registry、arena、record ownership、active 状态和 Variant 类型。
3. `v8_value_to_typed_descriptor` 把 `native_variant_view` 再编码成 `GodotTSXTypedValue::VARIANT`。
4. `GodotTSXTypedCallFrame::push_v2` 同时保存 descriptor 和普通 value 副本。
5. `jsb_typed_signal_connect` 调用 `decode_variant_value`，重新构造一个 `Variant`。
6. 生成 thunk 再从该 `Variant` 复制一个 `Callable`。
7. `Object::connect`、`Object::is_connected` 或 `Object::disconnect` 消费这个 `Callable`。

步骤 3、5 和中间 `Variant` 临时值属于同一参数的重复物化。步骤 2 的校验、步骤 6 的 `Callable` 所有权复制和步骤 7 的 Godot 语义必须保留。

## 候选设计

为 signal direct route 增加一个只读 `GodotTSXTypedCallFrame` 入口。Native Variant wrapper 进入该入口时保留 `native_variant_view`，不生成普通 `GodotTSXTypedValue::VARIANT` 副本。生成 signal thunk 优先读取 `call_frame.native_variant_view(0)`，校验 `input`、类型和 active record，随后只构造一次 `Callable(*native_view.input)`。非 Native Variant 输入继续使用现有普通 value 路径。

生成器同时输出旧的 `GodotTSXTypedSignalThunk` 和新的 frame signal thunk。注册表保留旧入口作为兼容 fallback，Windows V8 direct signal route 仅在 frame thunk 存在时使用新入口。其它平台、旧 Host 和无 frame thunk 的路径继续走旧入口。

## 删除的完整步骤

- 删除 Native Variant wrapper 到普通 `GodotTSXTypedValue::VARIANT` 的一次编码。
- 删除普通 value 到临时 `Variant` 的一次解码。
- 删除承载上述中间值的 frame value 副本。

最终仍保留一次 `Callable` 拷贝，因为 Godot `Object::connect` 的连接槽必须拥有自己的 Callable 语义。

## 通用性

候选按参数表示形状识别 Native Variant wrapper，按 signal thunk 的 frame 能力选择。它不识别 `scene_churn`、Node 类名或单个 signal 名称。所有使用同一 Native Variant signal 参数合同的 `connect`、`is_connected` 和 `disconnect` 都可复用。普通 Variant、String、Object、PackedArray 和 inout 参数保留原路由。

## 线程、重入、ABA 与回收安全

- `require_v8_native_variant` 在进入 frame 前验证 wrapper brand、registry、arena ownership、runtime id、record active 和 Variant type。
- `native_variant_view` 只在同一 owner thread 的 callback 内借用。它不进入全局 map、不跨线程、不保存到 JS turn 或异步队列。
- 借用只持续到 `Callable(*native_view.input)` 完成。该 C++ 拷贝不执行 JS，也不触发 V8 getter。随后 Godot 只消费已经独立拥有的 Callable。
- Godot `Node::connect`、`Node::is_connected`、`Node::disconnect` 通过 owner-thread guard 进入 Object signal map。候选路径不把 Variant view 指针传入这些调用。
- frame thunk 在使用前再次检查 `native_view.input`、类型和 record active。失败时返回现有 type/disposed 错误，不使用裸指针。
- 不新增 identity 缓存、generation 变体或跨调用保活。record 的现有 weak lifetime、explicit dispose、release id、owner-thread recycle 和 GC safepoint 继续负责回收。
- 如果未来某个信号 thunk 需要在读取 view 后执行可能重入 JS 的转换，该 thunk 不得启用借用入口，自动回退普通复制路径。

## 性能、包体和平台矩阵

- 性能删除了参数编码、临时 Variant 解码和一次中间值生命周期。实际 ns 收益必须在非计时正确性后另行测量，不能从 `scene_churn` 汇总值推导。
- 包体只增加内部 frame thunk 选择和生成器分支，不增加公共导出、Host ABI 或第三方库。预计影响集中在 Windows V8 speed/probes 生成代码。
- Windows V8 公开 GDExtension 是本阶段唯一验证平台。compact 可复用同一源逻辑但必须单独构建验证。Android、微信、抖音不构建、不同步、不验收。
- Godot 引擎不改动，官方 GDExtension Host 不改动。

## 维护成本

生成器、generated header/shard、registry signal entry 和 V8 direct route 必须保持同一 frame thunk 选择规则。回归需要覆盖普通 CallableVariant、raw Function 转换、重复连接、断开、wrapper dispose、GC、registry teardown、foreign runtime 和无 frame thunk fallback。

## Amdahl 上限

正式 `scene_churn` 每轮包含固定数量的 `connect`，但现有 phase 诊断的批量树布局与正式逐节点布局不同，不能用 phase ns/op 乘调用数估算总收益。该候选的可测上限只能由同一 DLL、同一 Host/V8、同一资源环境下的原合同前后对照给出。

## 参照实现补齐后的产品价值

GodotJS 仍保留其 `Callable` 和 MethodBind/Variant 兼容语义。GodotTSX 通过生成 typed signal route、公开 GDExtension、诊断计数、可选包体模式和长期生命周期验证保留独立产品价值。该候选只减少 GodotTSX 内部重复物化，不改变兼容 API 或引擎行为。

## 实施门槛

先完成源码静态回归和非计时 fixture，证明借用入口只在无 JS 重入的 Callable 消费点使用。release/probes 两份 DLL 的完整非计时验证通过后，再申请一次正式 Windows V8 speed 测试。旧成绩不继承，冻结平台不触碰。

## 本轮实施与验证记录

实测已完成以下改动。

- registry 增加 frame signal thunk 入口，保留旧 value thunk fallback。
- 生成器为全部 signal 生成 `jsb_typed_signal_connect_frame`，并在 shard 0 注册默认 frame thunk。
- Windows V8 direct `connect` 与 `is_connected` 使用 signal argument snapshot。合法 Callable Native Variant 保留 view，其它 Variant 形状回退旧 value 路径。
- frame thunk 在进入 Godot 前复制 `Callable`。无效 view 返回既有类型错误，非 Callable Native Variant 回退旧 thunk。

实测通过以下无计时验证。

- release 与 test-probes speed DLL 均成功编译并链接。
- release 与 test-probes 各完成原 25 场景×40 轮完整非计时路线，进程退出码为 0，原入口和源 DLL 未被改写。
- release 与 test-probes safety 诊断通过。
- release 与 test-probes session 诊断通过。
- signal 生成回归、signal cache 回归和 80 文件生成幂等门禁通过。

2026-11-17 复核（实测，源码与注册表）：正式 `scene_churn` 的 `node.connect("tree_exited", callable)` 由普通 `Object.connect` 方法注册项进入 `native_signature_14`。`GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(23)` 中的 23 是方法表下标。普通方法的 `callable_slot` 分支已经从合法 Native Variant wrapper 直接构造原生 `Callable`。`snapshot_v8_typed_signal_argument` 和新增 frame thunk 属于类型化信号入口。完整生命周期路线通过证明 workload 行为兼容，借用入口的执行需看对应的类型化调用。`node_parent_destroy` 的工作负载没有连接调用。

