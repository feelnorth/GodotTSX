# MethodBind ptrcall 4-8 参数签名族设计

## 背景

当前阶段 4 的高性能路径已经把 `MethodBind::ptrcall` 从少量 profile 热点推进到生成式签名族：0-3 参数、Object handle、RID、Variant 容器、PackedArray、Callable 和 vararg Variant call 都有对应门禁。现有核心上限仍写死为 `JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 3`，这会让真实 Godot API 中一批 4 参数以上的 ABI 安全方法继续停留在 generated typed thunk 或 generic 路径。

这个缺口不应该用手写 API 特调解决。下一阶段必须沿用 GodotJS 式全量 API 可用性和 Puerts 式 typed/ptrcall 高性能路线：候选来自真实 Full API Registry，metadata 由生成器输出，runtime 只做通用签名解析和固定容量参数槽分发。

## 目标

把 MethodBind ptrcall 签名族从 0-3 参数扩展到 0-8 参数，并补齐候选报告的结构化证据：

- analyzer 为每个 `methodBindSignatureFamilyCandidates` 输出 `argumentCount`、`argumentTypes`、`returnType` 和 `maxSupportedArgumentCount`。
- native 固定容量参数槽从 3 扩展到 8，仍不在 ptrcall 热路径使用 `std::vector`。
- generated `godot_ptrcall_bindings.cpp` 为 4-8 参数候选生成 MethodBind hotspot metadata。
- Godot headless runtime 使用真实 4 参数 API 验证 ptrcall 命中，不用截图、不用平台触摸、不用篮球业务逻辑。
- 审计报告明确记录 `methodBindExtendedArgSignatureFamilyMaxArgs=8` 和 4-8 参数候选数量。

## 非目标

- 不声明全量 MethodBind ptrcall 已完成。vararg 已走 MethodBind Variant call，其他复杂语义仍按已声明边界推进。
- 不新增 PAPI、字符串 op fallback 或 GDScript fallback。
- 不为篮球、微信、抖音或某个样例写特调。
- 不把无法稳定实例化或依赖渲染设备、网络、编辑器状态的 API 放进 runtime 验收样本。
- 不声明性能超过 GodotJS、Puerts 或 Godot C#；对外性能结论仍只基于同机 benchmark。

## 方案比较

### 方案 A：只把 `JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS` 改为 8

改动最小，但证据不足。它不能证明 analyzer 真的纳入了 4-8 参数候选，也不能防止生成器和审计继续用旧的 3 参数口径。这会把风险藏在门禁外，不采用。

### 方案 B：直接全量 MethodBind ptrcall

目标完整，但范围过大。Godot API 中仍有 vararg、虚方法、平台服务、资源导入、渲染设备和复杂 Variant 语义。一次性全量切换会混入无法验证的路径，不符合商业级可审计要求，不采用。

### 方案 C：结构化候选 + 固定容量 8 参数 + 真实 4 参数 runtime 验证

这是本阶段采用方案。它扩大真实 Godot API 的高性能覆盖，同时保持候选可审计、runtime 通用、测试可复现。4 参数 runtime 样本选用 `TextEdit.search(text, flags, from_line, from_column): Vector2i`，因为它可以 headless 实例化，参数和返回值都是当前 ABI 支持的类型，语义可直接验证。

## 架构设计

### Analyzer

`tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` 新增常量：

```js
const methodBindPtrcallMaxArgs = 8;
```

`isMethodBindSignatureFamilyCandidate()` 使用该常量，不再写死 `args.length <= 3`。候选对象从只有 `member/kind/reason/signatureKey` 扩展为：

```json
{
  "member": "TextEdit.search",
  "kind": "method",
  "reason": "methodbind-signature-family",
  "signatureKey": "method:Vector2i(String,int,int,int)",
  "returnType": "Vector2i",
  "argumentTypes": ["String", "int", "int", "int"],
  "argumentCount": 4
}
```

报告顶层新增：

```json
{
  "methodBindSignatureFamilyMaxArgs": 8,
  "methodBindExtendedArgSignatureFamilyCandidates": 160
}
```

其中 extended count 表示 `argumentCount >= 4 && argumentCount <= 8` 的签名族候选数量。

### Generator

`tools/godot-ptrcall-bindings/generate-godot-ptrcall-bindings.cjs` 已经从 registry 重新解析 method 参数和返回值。下一步只需要保证：

- `fixedMethodBindArgumentClassIds()` 输出 8 个槽位；
- generated hotspot 的 `argument_count` 可以大于 3；
- 静态门禁断言 `TextEdit.search` metadata 存在，`signatureKey` 为 `method:Vector2i(String,int,int,int)`。

### Native Runtime

`native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` 将：

```cpp
static constexpr int JSBRADGE_METHODBIND_PTRCALL_MAX_ARGS = 8;
```

`JsBradgeMethodBindPtrcallHotspot::argument_class_ids` 自动扩展为 8 个槽位。`PtrcallMethodSignature`、`PtrcallArgSlot`、`GDExtensionConstTypePtr active_args` 全部复用该常量，初始化必须使用 `{}`，不能继续写 `{ nullptr, nullptr, nullptr }`。

runtime 继续通过 `dispatch_signature_family_methodbind_ptrcall()` 统一分发，不新增 `TextEdit.search` 专用 helper。

### Runtime 验证

新增 Godot headless 脚本：

`godot-js-bridge-demo/tests/headless_methodbind_ptrcall_extended_arg_signature_family_validation.gd`

验证步骤：

1. 创建 `JsBradgeRuntime`。
2. 创建 `TextEdit`，设置文本为 `"alpha\nbeta\ngamma"`。
3. 注册为 typed object handle。
4. 通过 `typed.object.call` 调用 `TextEdit.search("beta", 0, 0, 0)`。
5. 校验返回值为 `Vector2i(0, 1)`。
6. 读取 `get_methodbind_ptrcall_report()`，断言 `TextEdit.search` hotspot `dispatchCount >= 1`，签名为 `method:Vector2i(String,int,int,int)`。

## 错误模型

- 参数数量超过 8：不进入 ptrcall，计入 dispatch miss，继续由现有 typed thunk/generic 路径承担。
- 参数类型不匹配：返回 `JSB_TYPE_MISMATCH`，不静默回退到 PAPI。
- MethodBind 未解析：返回 `JSB_METHOD_NOT_BOUND` 或 dispatch miss，门禁需要暴露具体 hotspot。
- runtime 验证出现 Godot `ERROR` 或 `SCRIPT ERROR`：验收失败。

## 验收证据

自动门禁必须证明：

- `methodBindSignatureFamilyMaxArgs === 8`。
- `TextEdit.search` 出现在 analyzer 报告和 generated metadata 中。
- `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` 的 ptrcall 容量为 8。
- runtime 不包含 `GDExtensionConstTypePtr active_args[3]`、`TextEdit.search` 专用 helper 或 PAPI fallback。
- Godot headless 验证真实命中 `TextEdit.search` ptrcall。
- `test:godot-methodbind-ptrcall-dispatch` 聚合包含本阶段门禁。

## 审计边界

完成后可以声明：阶段 4 的 MethodBind ptrcall 参数容量从 0-3 扩展到 0-8，且已有真实 4 参数 API runtime 证据。

仍不能声明：

- 全量 MethodBind ptrcall 完成。
- macOS/iOS/JSC/Node.js 商业闭合。
- JsBradge 整体性能超过 GodotJS、Puerts 或 C#。
