# Godot 信号 Payload 自动转换实现计划

> 执行要求：按 Superpowers 的 TDD 与 verification-before-completion 流程执行。每个运行时代码改动必须先有失败测试，完成前必须重新跑门禁。

**目标：** 让 Full API Registry 生成的 signal handler 不只具备类型声明，还能在运行时把 Godot signal payload 自动转换成对应的 TS wrapper 或值类型。

**架构：** native 与小游戏侧继续只上报 `godot.signal` 事件和 payload 数组。`TypedGodotObject.connectTypedSignalById()` 支持可选参数 normalizer 列表；Full API 生成器根据 `signals[].arguments[].type` 为对象引用、`Vector2`、`Vector3`、`Color` 生成 normalizer，其它 Variant、集合和基础类型保持原样。

**技术栈：** TypeScript、Full API Registry 生成器、Node.js 回归测试、Superpowers TDD。

## Task 1：runtime normalizer 支持

涉及文件：

- `js-core/godot-typed-api.ts`
- `tests/godot-typed-signal-payload-normalizer-regression.mjs`

- [x] 新增失败测试，验证 `Area3D.connectBodyShapeEntered(fn)` 能把 raw `TypedObjectRef` 包装成 `Node3D`。
- [x] 新增失败测试，验证 `ColorPickerButton.connectColorChanged(fn)` 能把 raw Color payload 包装成 `Color`。
- [x] 确认测试在实现前失败，失败点是 generated connect 仍原样透传 payload。
- [x] 在 runtime 增加 `TypedSignalArgumentNormalizer`、`normalizeTypedSignalVector2`、`normalizeTypedSignalVector3`、`normalizeTypedSignalColor`。
- [x] 让 `registerTypedSignalCallback(callback, normalizers?)` 在调用 handler 前按参数位执行 normalizer。
- [x] 让 `connectTypedSignalById(signalId, callback, normalizers?)` 把 normalizer 列表传给 callback registry。

## Task 2：Full API 生成器 signal normalizer

涉及文件：

- `tools/generate-godot-full-api/generate-godot-full-api.cjs`
- `js-core/generated/godot.full.generated.ts`
- `dist/js-core/generated/godot.full.generated.js`
- `tests/godot-full-api-signal-callback-facade-regression.cjs`

- [x] 更新生成器回归测试，要求 `Area3D.body_shape_entered` 生成 `this.wrapTypedObject(Node3D, value)`。
- [x] 更新生成器回归测试，要求 `ColorPickerButton.color_changed` 生成 `normalizeTypedSignalColor`。
- [x] 确认 `npm.cmd run test:godot-full-api-typescript-facade` 在生成器实现前失败。
- [x] 在生成器中导入 `normalizeTypedSignalColor`、`normalizeTypedSignalVector2`、`normalizeTypedSignalVector3`。
- [x] 为 signal 参数生成 normalizer：`Vector2`、`Vector3`、`Color` 使用值类型 normalizer；registry class 类型使用 `this.wrapTypedObject(ClassName, value)`；其它类型生成 `undefined`。
- [x] 只有存在至少一个 normalizer 时才生成 `connectTypedSignalById` 的第三参数。
- [x] 修正 non-instantiable Godot class 的内部包装类型问题：外部仍不能随意 `new`，内部 wrapper 可根据 handle 构造 TS 对象。

## Task 3：审计与边界更新

涉及文件：

- `tools/full-commercial-framework-audit/generate-final-audit.cjs`
- `docs/project/full-commercial-framework-final-audit.md`
- `docs/project/godotjs-full-commercial-gap-audit.md`
- `tests/full-commercial-framework-final-audit-regression.cjs`

- [x] 先更新审计回归断言，要求报告出现 `signalPayloadNormalizerEvidence=true`。
- [x] 先更新审计回归断言，要求报告明确“对象引用、Vector2、Vector3、Color 已接入 Full API generated facade”。
- [x] 确认审计生成器实现前回归测试失败。
- [x] 更新审计生成器，把对象和值类型 signal payload 自动转换移入已完成证据。
- [x] 保留边界：当前仍不宣称任意 Callable 参数完整闭合，复杂嵌套容器 payload 自动转换仍是后续深化方向。
- [x] 同步更新 GodotJS 差距报告，避免继续把对象/值类型 signal payload 自动转换列为未完成。

## Task 4：验证与提交

- [x] `npm.cmd run test:godot-typed-api`
- [x] `npm.cmd run test:godot-full-api-typescript-facade`
- [x] `npm.cmd run test:full-commercial-framework-v2`
- [x] `npm.cmd run test:high-performance-commercial-next`
- [x] `npm.cmd run test:commercial-source-chinese-readability`
- [x] `git diff --check`
- [x] 提交并推送：`feat: normalize typed signal payloads`

## 当前明确边界

- 已覆盖：对象引用、`Vector2`、`Vector3`、`Color` 的 signal payload 自动转换。
- 未宣称：任意 `Callable` 参数完整闭合。
- 未宣称：复杂嵌套容器 payload 自动递归转换完整闭合。
- 不改动：native 和小游戏侧 signal 链路仍只传事件和 payload，不写游戏业务逻辑。
