# PackedArray typed value 类型族实现计划

> 执行要求：使用 Superpowers 的 `subagent-driven-development` 或 `executing-plans` 流程逐项执行；所有结论必须由自动门禁或人工验收记录支撑。

## 目标

把 Godot registry 中真实存在的 `Packed*Array` 类型族纳入 JsBradge full typed binding，避免常见 PackedArray API 被统一压回 generic Variant slow path。

完整类型族包括：

- `PackedByteArray`
- `PackedInt32Array`
- `PackedInt64Array`
- `PackedFloat32Array`
- `PackedFloat64Array`
- `PackedStringArray`
- `PackedVector2Array`
- `PackedVector3Array`
- `PackedVector4Array`
- `PackedColorArray`

`PackedScene` 是 Godot class，不属于 PackedArray 类型族，本计划不处理它。

## 架构原则

- 以 Godot API registry 为事实来源，不按篮球示例或单个 API 特调。
- analyzer、TypeScript facade、C++ typed value codec、typed return、QuickJS/V8/JSC 后端和小游戏 typed ABI 必须使用同一组类型语义。
- PackedArray 参数和返回值必须使用真实 Godot `Packed*Array` 存储和编码，不转 JSON，不伪装成普通 `Array`。
- MethodBind::ptrcall 的 PackedArray 参数/返回主路径使用 typed codec 与 typed return；Variant 兼容只作为边界输入，不作为高性能主路径。

## 文件职责

| 文件 | 职责 |
| --- | --- |
| `tests/godot-packed-array-typed-value-regression.cjs` | 锁定 PackedArray typed value 类型族，不允许空占位或单 API 特调 |
| `tests/minigame-typed-abi-regression.cjs` | 锁定小游戏 complex variant kind 与 typed ABI 编码 |
| `tests/godot-complex-variant-types-regression.cjs` | 锁定 native/小游戏 ABI 的复杂类型覆盖 |
| `tests/godot-methodbind-ptrcall-packed-array-signature-family-regression.cjs` | 锁定 MethodBind::ptrcall PackedArray 签名族、参数 decode 与返回 encode |
| `tools/godot-typed-fast-path/analyze-typed-fast-path.cjs` | 将 PackedArray 类型族纳入 typed/native direct 值类型 |
| `tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs` | 生成 TS 类型、C++ 参数 decode、返回 encode、manifest tag |
| `native/jsbradge_runtime/core/jsbradge_typed_value_codec.*` | PackedArray typed value encode/decode/to_variant/from_variant |
| `native/jsbradge_runtime/core/jsbradge_typed_return.h` | PackedArray typed return kind |
| `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.cpp` | MethodBind::ptrcall PackedArray 参数和返回桥接 |
| `native/jsbradge_runtime/core/jsbradge_runtime.cpp` | typed return 到 Godot Variant 的统一返回编码 |
| `native/jsbradge_runtime/backends/quickjs/quickjs_typed_bindings.cpp` | QuickJS 输入/返回 PackedArray 转换 |
| `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp` | V8 输入/返回 PackedArray 转换 |
| `native/jsbradge_runtime/backends/javascriptcore/javascriptcore_typed_bindings.cpp` | JSC 输入/返回 PackedArray 源码同构证据 |
| `mini-game-host/shared-sdk/godot-typed-abi.js` | 小游戏宿主 JSVM 的 PackedArray ABI kind 与识别 |
| `tools/full-commercial-framework-audit/generate-final-audit.cjs` | 生成最终审计中的 PackedArray typed value family 证据 |

## 任务清单

### Task 1：测试先行

- [x] 增加 `tests/godot-packed-array-typed-value-regression.cjs`。
- [x] 增加 `PackedVector4Array` 覆盖，避免完整类型族缺口。
- [x] 扩展小游戏 typed ABI、complex variant、MethodBind ptrcall PackedArray 回归。

### Task 2：analyzer 与生成器

- [x] 在 typed fast path analyzer 中把完整 PackedArray 类型族判定为 typed/native direct value。
- [x] 在 typed binding 生成器中补齐 TS 类型、type tag、C++ 参数/返回类型、codec suffix、typed return kind。
- [x] 重新生成 `js-core/generated`、`dist/js-core/generated`、`native/jsbradge_runtime/generated` 和小游戏 manifest。

### Task 3：native codec 与三后端

- [x] 在 `JsBradgeTypedValueKind` 和 `JsBradgeTypedReturnKind` 中补齐 PackedArray 类型族。
- [x] 在 native typed codec 中实现 encode/decode/to_variant/from_variant。
- [x] 在 QuickJS、V8、JSC 后端补齐输入对象识别与返回对象构造。
- [x] 在小游戏 typed ABI 中补齐 `PackedByteArray`、`PackedInt64Array`、`PackedStringArray`、`PackedVector4Array` 等 kind。

### Task 4：MethodBind::ptrcall 参数与返回闭环

- [x] 修复 `decode_ptrcall_packed_array_arg()`：使用 `JsBradgeTypedValueCodec::decode_packed_*`，兼容 typed kind 和 Variant 包装输入。
- [x] 修复 `encode_ptrcall_packed_array_return()`：返回 PackedArray typed return，不再把主路径压回 `VARIANT_SLOW_PATH`。
- [x] 修复 `encode_typed_return_value()`：支持 PackedArray typed return 转回真实 Godot Variant。
- [x] 通过 `Gradient.set_offsets/get_offsets` 等真实 Godot headless 样本验证。

### Task 5：审计与文档

- [x] 更新最终审计生成器，输出 `packedArrayTypedValueFamilyEvidence`。
- [x] 更新 `full-commercial-framework-final-audit.md`、`godotjs-full-commercial-gap-audit.md` 和 `api-overview.md`。
- [ ] 跑完整商业聚合门禁后提交推送。

## 已发现并修复的真实缺口

- `Gradient.set_offsets` 曾出现 `typed_arg_type_mismatch`：根因是 ptrcall PackedArray 参数只接受 Variant 包装，未接受新 typed codec 输出。已改为 typed codec decode。
- `Gradient.get_offsets` 曾返回 Nil：根因是 `encode_typed_return_value()` 未覆盖 PackedArray typed return。已补齐所有 PackedArray 返回编码。
- 回归测试曾误判 `encode_typed_return_value` 不存在：根因是测试辅助函数只识别 `bool` 返回类型，而该函数真实返回 `Variant`。已修正测试提取规则。

## 验收边界

- 本计划闭合 PackedArray 类型族，不声明所有 `Array/Dictionary/Variant/Callable` 都已 typed 化。
- 本计划不把虚方法、下划线方法、无法证明 ABI-safe 的 API 伪装成 ptrcall。
- 本计划不把 macOS/iOS/JSC 目标机人工验收纳入完成条件；但 JSC 源码路径必须保持同构实现，不能留空。
