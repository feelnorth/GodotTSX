# JsBradge 可选 typed signal API 成本模型

## 当前证据

Windows V8、同一 b6c6 Host、V8 13.6.233.17、50,000 次循环下，speed DLL 51a3 的阶段耗时如下。

| 阶段 | 51a3 | GodotJS | 差值 |
| --- | ---: | ---: | ---: |
| explicit free | 1.409 µs | 1.163 µs | +0.246 µs |
| 创建、挂接、脱离、销毁 | 2.142 µs | 2.792 µs | -0.650 µs |
| parent destroy | 5.316 µs | 3.239 µs | +2.076 µs |
| signal full，双方使用 Callable | 7.104 µs | 4.435 µs | +2.669 µs |

51a3 的 raw signal 内部拆分为 baseline 2.375 µs、connect-free 5.035 µs、full 6.145 µs。connect 额外增加 2.660 µs，挂接与脱离额外增加 1.110 µs。parent destroy 诊断记录 70,000 次 native destroy enqueue 和 70,000 次 drain。该 drain 已用于避免长 JS turn 内 record 页持续增长，当前证据不支持直接删除。

上述数字是实测。信号的 2.669 µs 差距来自双方都使用 `Callable` 的对照。GodotJS 直接接收 JS Function 会报 `Expected: Callable`，该失败记录已保留。

## 方案形态

保留兼容 API `node.connect(signalName, callable)`。新增生成的 typed signal 入口，信号 ID 来自已经生成的 `GODOT_TYPED_SIGNAL_IDS`。

```ts
node.connectTypedSignalById(NodeSignal.treeExited, callback);
node.disconnectTypedSignalById(NodeSignal.treeExited, callback);
```

Windows V8 speed 的 direct native object 需要一个公开 helper，使 raw native object 能调用已有 `connectSignal(signalId, callbackId)`。compact wrapper 可以复用 `TypedGodotObject.connectTypedSignalById`。不改变兼容 API 的行为和错误顺序。

## 删除的完整步骤

typed signal 入口删除通用 `Object.connect` 的字符串 signal name 转换、MethodBind 通用 Variant 参数帧、Callable Variant 的通用转换和普通方法路由。它保留 callback ID 注册、receiver 验证、signal ID 校验、Host 连接、断开、目标销毁清理和旧 wrapper 失效。

这套减法对所有已生成 signal ID 的类通用。它不按 `tree_exited` 或 benchmark 场景特调。未知字符串信号继续走兼容 API。

## 安全证明边界

callback 表继续使用现有 WeakMap、target registration 和 callback ID。native 连接继续通过 `connectSignal` 使用 signal ID 与 callback ID。目标销毁时先由现有 Host/identity/lifecycle 协议撤销连接，再调用 `releaseTypedSignalCallbacksForTarget`。同一个 callback 在同一 target 和 signal ID 上继续复用稳定 identity。session、generation、native_destroyed、owner-thread 和回收顺序不变。

必须覆盖连接成功、重复连接、断开失败、同步回调、回调中销毁 target、target 先销毁、旧 callback ID、session restart、teardown 和 GC。未完成这些非计时负向用例前不能删兼容路由，也不能声称 typed signal 已经替代普通 signal。

## 五维成本

性能收益来自删除通用字符串和 Variant 路由。当前 2.660 µs 的 connect 增量是上界参考，typed helper 的 JS callback map、callback ID 分配和 native signal cache 仍会占用一部分，实际收益未验证。

包体只增加一组通用 helper 和生成的 signal ID 调用入口。Windows V8 speed 可以启用，compact、Android、WASM 和冻结小游戏平台继续使用已有兼容入口。需要维护生成器、ID manifest、TS facade、direct native object helper 和 signal 生命周期回归。

Amdahl 上限只能写成模型。若一段 workload 中 signal connect 占比为 `f`，其中通用路由可删除比例为 `r`，上限为 `1 / (1 - f*r)`。当前没有商业 workload 的 signal 时间占比，因此没有诚实的全局百分比承诺。

如果 GodotJS 增加同样的 typed signal helper，signal 路径的性能优势会消失。JsBradge 仍保留构建 provenance、TypeScript 生成、热重载事务、错误诊断和 Windows 发布闭包等产品价值。

## 试验结果与决定

已对 direct native object 执行 50,000 次 typed signal full 诊断。`connectSignal(signalId, callbackId)` 为 10.790 µs，兼容 `connect(signalName, Callable)` 为 7.104 µs，raw callback 的兼容路径为 6.145 µs。typed signal 入口没有形成性能收益，额外 callback ID 和 typed signal 生命周期管理抵消并超过了字符串/Variant 路由节省。

因此本方案不进入 Runtime 或生成器实现。现有 `connectTypedSignalById` 继续作为语义接口保留，不能把它写成 Windows V8 的性能优化路径。parent destroy 同样不删除现有 native destroy drain。后续只有在找到能删除完整通用步骤的独立调用图后才重新设计，正式 benchmark 保持独立授权。
