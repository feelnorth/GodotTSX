# MethodBind Object Handle 签名族设计

## 背景

当前 `MethodBind::ptrcall` 签名族已经覆盖 `bool`、`int`、`float`、`String`、`StringName`、`NodePath`、`Vector2`、`Vector3`、`Color` 的 0/1/2/3 参数方法。审计报告仍明确保留一个重要边界：Object 参数/返回值还没有进入通用签名族，`Node.add_child` 和 `Node.get_node` 仍依赖手写分支。

这不是最终商业级形态。商业项目会大量传递 `Node`、`Resource`、`RefCounted`、`Animation`、`Control` 等 Godot 对象。如果这些路径不能走统一 generated binding，就会继续滑向“每个 API 特调”的不可维护状态。

## 目标

本阶段把 MethodBind 签名族从“ABI 安全值类型”扩展到“ABI 安全值类型 + Godot Object handle + enum-as-int”：

- analyzer 从真实 Godot Full API Registry 自动识别 Object 参数/返回值候选；
- generated hotspot metadata 携带返回 class id 与参数 class id；
- runtime 用 typed object handle 解析 Object 参数，按 Godot class 名做继承校验；
- Object 返回值重新绑定为 typed object handle；
- `Node.add_child`、`Node.get_node` 删除手写分支后仍通过 Godot headless 验证；
- audit 报告明确新增候选数量与剩余边界。

## 非目标

- 不把 `Variant`、`Array`、`Dictionary`、`Callable`、`Signal`、`RID`、`PackedArray`、vararg 纳入本阶段高性能声明。
- 不新增 PAPI fallback。
- 不新增平台侧游戏业务逻辑。
- 不保留 `Node.add_child`、`Node.get_node` 的手写 MethodBind 分支作为 fallback。
- 不声明全量 MethodBind ptrcall 完成。

## 架构

### 候选筛选

`tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` 使用 Full API Registry 中的 class 集合判断 Object 类型。满足以下条件的方法进入签名族：

- 非 `_` 开头；
- 非 virtual；
- 非 vararg；
- 参数数量不超过 3；
- 返回类型是 `void`、`Nil`、ABI 安全值类型或 Godot class；
- 参数类型是 ABI 安全值类型、Godot class 或 `enum::...`。

`enum::...` 在 ptrcall 中按 `int64_t` 编码，不作为独立对象类型。

### Metadata

`JsBradgeMethodBindPtrcallHotspot` 新增：

- `return_class_id`：返回类型是 Godot class 时写入对应 typed class id；
- `argument_class_ids[3]`：参数类型是 Godot class 时写入对应 typed class id，否则为 0。

这让 runtime 不需要在热路径反复做字符串到 id 的生成器查找。

### Runtime

`dispatch_signature_family_methodbind_ptrcall()` 继续作为统一入口：

- 值类型沿用现有 fixed slot；
- enum 参数按 `int64_t` 解码；
- Object 参数要求 `JsBradgeTypedValueKind::OBJECT`，通过 handle store 解析 native object；
- Object 参数 class 校验用 `Object::is_class(expectedType)`，允许传入子类；
- Object 参数传给 ptrcall 时使用 `GDExtensionObjectPtr`；
- Object 返回值用 `GDExtensionObjectPtr` 接收，再通过 `internal::get_object_instance_binding()` 转回 `Object*`；
- 返回对象绑定 class id 优先使用 `jsbradge_typed_class_id_for_object()`，失败时使用 metadata 的 `return_class_id`。

## 错误模型

- Object handle 缺失、已释放、类型不匹配：返回 `JSB_TYPE_MISMATCH` 或 `JSB_OBJECT_DISPOSED`，不落回 generated typed thunk 伪装成功。
- ptrcall 接口不可用：返回 `JSB_METHOD_NOT_BOUND`。
- 不支持的复杂签名：不进入 Object handle 签名族，继续走 generic Variant path。

## 验收证据

- 静态门禁证明 Object/enum 候选进入 `methodBindSignatureFamilyCandidates`。
- 静态门禁证明 `Node.add_child`、`Node.get_node` 不再有手写 helper。
- Godot headless 验证证明：
  - `Node.add_child(Node,bool,enum)` 命中通用 ptrcall；
  - `Node.get_node(NodePath): Node` 命中通用 ptrcall；
  - 返回 handle 可继续调用 `Object.get_instance_id`。
- 聚合门禁：
  - `npm.cmd run test:godot-methodbind-ptrcall-object-handle-signature-family`
  - `npm.cmd run test:godot-methodbind-ptrcall-dispatch`
  - `npm.cmd run test:high-performance-commercial-next`

## 剩余边界

完成本阶段后，审计报告仍不能声明最终完整商业级。剩余边界至少包括：

- Variant 容器；
- Callable/Signal 更深层原生语义；
- RID；
- PackedArray；
- vararg；
- 全量外部 C#/GodotJS 性能声明。
