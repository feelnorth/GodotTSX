# MethodBind 多参数签名族扩展设计

## 背景

当前高性能阶段已经把 `MethodBind::ptrcall` 从 11 个 profile 热点扩展到 7519 个 0/1 参数 ABI 安全签名族候选。这个结果解决了“不能只靠篮球样例或少数手写热点”的问题，但阶段 4 的审计仍明确保留边界：多参数方法、对象参数/返回值、复杂 Variant 容器还没有整体进入通用 ptrcall 路径。

下一步必须继续缩小与 GodotJS 的通用性差距，同时保持 Puerts 式 typed binding 的性能方向。不能新增 PAPI fallback，不能按微信、抖音、篮球或单个 Godot API 名称做特调。

## 目标

将 `MethodBind::ptrcall` 签名族从 0/1 参数扩展到固定容量的多参数 ABI 安全值类型方法。第一批覆盖 2/3 参数，类型范围限定为 `bool`、`int`、`float`、`String`、`StringName`、`NodePath`、`Vector2`、`Vector3`、`Color`，返回值限定为 `void/Nil` 和同一批值类型。

完成后，`methodBindSignatureFamilyCandidates` 应由 analyzer 从真实 Godot API registry 自动筛选，不再依赖手写签名 key 列表；runtime 应用同一个通用签名 parser 与固定容量 ptrcall slot 分发 0/1/2/3 参数方法。

## 非目标

- 不实现 Object 参数/返回值的通用 ptrcall。`Node.add_child`、`Node.get_node` 这类对象签名继续由既有 profile 专用闭环承接，后续单独进入 Object handle ABI 子阶段。
- 不支持 `Array`、`Dictionary`、`Variant`、`Callable`、`Signal`、`RID`、`Packed*`、typed array、vararg 或 virtual 方法的 ptrcall 泛化。
- 不声明全量 MethodBind ptrcall 已完成。
- 不声明性能超过 GodotJS、Puerts 或 Godot C#。对外性能结论仍必须依赖同机 benchmark。

## 方案对比

### 方案 A：继续按 API 名称补手写热点

优点是短期改动小，容易让个别场景过验收。缺点是不可维护，无法支撑商业项目，也会持续制造“每优化一次又坏一个平台”的风险。该方案不采用。

### 方案 B：直接全量接入所有 MethodBind 签名

优点是目标完整。缺点是 Object、Variant、容器、Callable、RID 的 ABI 编解码边界复杂，直接全量推进风险过高，容易把未验证类型伪装成高性能路径。该方案拆分到后续阶段，不在本阶段一次完成。

### 方案 C：先做 ABI 安全多参数值类型签名族

这是本阶段采用方案。它保持通用生成、通用 runtime dispatch 和可验证边界，能显著增加真实 Godot API 的 ptrcall 覆盖，同时避免 Object/Variant 复杂 ABI 在没有证据时混入高性能路径。

## 架构设计

`tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` 不再维护固定 `methodBindSignatureFamilyAllowlist`。它改为基于规则筛选候选：

- 方法必须来自真实 Full API registry。
- 方法不得是 vararg、virtual、下划线内部方法。
- 参数数量必须小于等于 3。
- 参数和返回值必须属于 ABI 安全值类型集合。
- 仍保留 `ptrcallCandidates/profilePtrcallCandidates` 的 profile 语义，不把签名族候选误标为 profile 热点。

`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` 使用固定容量 `PtrcallArgSlot` 数组和 `GDExtensionConstTypePtr` 数组。签名解析结果写入固定容量结构，不在热路径创建 `std::vector`，也不通过字符串 op 分发。解析后的参数类型逐个调用已有 `decode_ptrcall_arg()`，返回值复用 `prepare_ptrcall_return_slot()` 与 `encode_ptrcall_return()`。

`generated/godot_ptrcall_bindings.cpp` 继续只保存真实 Godot metadata：class、member、method hash、argument count、signature key。它不写业务逻辑，不按平台或样例定制。

## 数据流

1. Full API registry 生成真实 Godot API 数据。
2. typed fast path analyzer 根据 ABI 安全规则生成 `methodBindSignatureFamilyCandidates`。
3. ptrcall binding generator 读取候选并生成 MethodBind hotspot metadata。
4. native runtime 启动时通过 `classdb_get_method_bind` 解析 MethodBind。
5. TS 调用 typed method 时进入 `try_call_methodbind_ptrcall_method()`。
6. runtime 解析 `signature_key`，校验参数数量，构造 ptrcall 参数 slot。
7. 调用 `object_method_bind_ptrcall`。
8. 编码返回值，并在 `get_methodbind_ptrcall_report()` 中保留 dispatch 证据。

## 验证设计

新增静态门禁：

- analyzer 输出的 `methodBindSignatureFamilyCandidates` 必须包含 2/3 参数签名族。
- 候选数量必须大于上一阶段 7519。
- 生成文件中的 MethodBind hotspot 数量必须随候选扩展增长。
- runtime 不允许新增面向单个 API 的热点 helper，例如 `is_node3d_look_at_hotspot` 这类命名。
- runtime 不允许继续只有 `method_signature_single_argument_type` 或 `GDExtensionConstTypePtr active_args[1]`。

新增 Godot headless 门禁：

- 调用真实多参数 Godot API，并验证语义生效。
- 代表性方法包括 `Node3D.look_at(Vector3, Vector3, bool)`、`CanvasItem.set_draw_behind_parent(bool)` 这类多参数值类型方法中可稳定实例化的候选。
- 验证 `methodPtrcallDispatchCount` 增长，且目标 hotspot 的 `dispatchCount >= 1`。
- 不允许出现 `ERROR` 或 `SCRIPT ERROR`。

## 审计边界

最终审计必须新增或更新以下字段：

- `methodBindMultiArgSignatureFamilyExpansion=true`
- `methodBindMultiArgSignatureFamilyCandidates=<number>`
- `methodBindMultiArgSignatureFamilyMaxArgs=3`
- `methodBindMultiArgSignatureFamilyBoundary=<中文边界说明>`

审计结论必须继续写明：这是 ABI 安全值类型多参数签名族扩展，不代表全量 MethodBind ptrcall，也不包含 macOS/iOS/JSC/Node.js 验收。
