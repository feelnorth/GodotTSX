# JsBradge Windows V8 零参数标量普通 Callback 直达设计（2026-09-15）

## 结论

这是一次已由源码调用图证明的通路修正，不是由 benchmark 汇总数字猜测出来的优化。

- GodotJS 的普通方法 callback 在 `info.Data()` 中保存 `MethodBind*`，完成 receiver 转换后直接执行 `method_bind->call(...)`。
- JsBradge 的 `Node.getChildCount()`（以及同一生成谓词覆盖的其他方法）已经有生成的 `bool/int/float` 零参数 direct thunk，但当前 `v8_fast_api_enabled()` 永久返回 `false`，因此这些 thunk 在普通 JS 调用路径上不可达；调用实际落到 `v8_signature_native_method_call<...>`，仍要建立通用参数 storage、签名默认值、Host plan 调用和通用收尾。
- 本设计只在 `JSBRADGE_NATIVE_CALL_SPEED` 的 Windows V8 普通 callback 中接通这些现成 thunk。它不启用 V8 Fast API，也不改变 portable/compact 路径。

## 删除与保留的完整步骤

对满足生成器既有 `directZeroArgScalarMethodKind` 谓词的方法，且本次 JS 调用参数数为零时，删除普通签名模板中的：

1. `V8NativeSuppliedFrame`/参数 descriptor 的建立；
2. 零参数场景不必要的签名默认参数 storage tuple 和 generic native-slot prepare；
3. 通用 `jsbradge_invoke_prepared_native_method` 的二次 plan/codec 路由。

保留并显式执行：

1. callback slot/epoch/role 校验；
2. receiver token 的地址、generation、registry/class 校验；
3. `V8InvocationLease`，以及 native 返回后的 lease/generation/`native_destroyed` 复核；
4. 现有生成 direct thunk 的 Host raw ptrcall 或无 Host 的 C++ fallback；
5. 现有零对象参数收尾规则（不新增每次调用的 Node Host state query）；
6. bool/int/float 的现有 V8 标量返回编码。

显式 optional 参数的调用不走新分支，回退到原通用 callback，以保留 getter 顺序、类型错误和默认参数合同。

## 为什么可通用

生成器谓词同时证明：实例方法、非 virtual、非 vararg、零个 required 参数、所有 trailing default 可由现有 direct wrapper 初始化、无 disposal、返回值为 bool/int/float、hash 有效。thunk 是同一份生成器根据 Godot API 生成的，不为 `get_child_count` 单独写代码。注册期用生成器产生的 `(class_id, method_id)` 表将 thunk 填入方法记录；普通 callback 只有一个共享实现。

## 线程、ABA、回收安全

- 只接受当前已通过 callback slot 的 owner isolate/thread；不引入跨线程访问。
- 调用前通过现有 `resolve_record_pointer_after_callback_validation` 得到 record，再获取 invocation lease。lease 期间记录不可回收。
- native 方法可能重入或释放对象；返回后调用现有 `refresh_v8_typed_node_tokens_after_native_call<true>(..., receiver.record, true)`，复核 arena、epoch、generation、active、`native_destroyed` 和 lease。失败时抛出既有 `JSB_OBJECT_DISPOSED`，不把失效对象返回给 JS。
- 没有新增 identity cache、stable record 或 owner-thread 无锁 ObjectDB；记录回收协议保持不变。

## 性能、包体与平台

- **性能：** 删除的是已读源码中确定存在的通用 storage/prepare/plan 路由；Host raw ptrcall、V8 callback、receiver proof 仍在。因此只能断言热路径步骤减少，不能在未重新授权正式 benchmark 前声称具体 ns 或 GodotJS 比值。
- **包体：** 复用已存在 direct thunk；新增一个共享 callback 和一个按 key 排序的注册期查找表。表只在 `JSBRADGE_NATIVE_CALL_SPEED` 编译，compact 不增加这部分；预计为少量只读方法元数据，最终以 DLL size 实测记录。
- **平台：** 本轮只编译/验证 Windows V8 speed 与 test-probes。Android、微信、抖音以及其他冻结平台不构建、不验收；其路径保持原实现。
- **维护：** 生成器从同一个 scalar predicate 产生 lookup 表，禁止手工列 API。显式 optional 参数自动回退 generic，避免新分支复制完整参数语义。

## Amdahl 边界

对 `method_call`，计时体中的调用全部是 `Node.getChildCount()` 零参数，故该场景理论上可覆盖新分支；仍不可消除 V8 callback、slot/receiver proof、lease、Host ABI/raw ptrcall 和 scalar return。对含参数、对象返回、容器/Variant、可重入 getter 的方法，收益不外推。正式收益必须用新 DLL 新 run 单独测量。

## 与 GodotJS 的关系

这不是把 GodotJS 的裸 `MethodBind*` 保存方式搬进 Runtime。GodotJS 没有 JsBradge 的 JS wrapper identity/ABA/GC 回收合同；JsBradge 保留这些正确性边界，只把已经生成且可证明的标量执行器接到普通 callback。若参照实现以后补齐同样的生成 typed direct route，JsBradge 仍保留跨平台 V8/非 V8 适配、typed API、批量容器路径和商业诊断/热重载生命周期协议。

## 证据状态

- **实测（源码/生成物核验）：** direct scalar thunk 存在；普通 callback 当前选中 generic signature callback；Fast API admission 当前返回 `false`；GodotJS callback 直接调用 `MethodBind`。
- **由实测推导：** 新分支删除上述完整步骤，并保留现有 lease/ABA 收尾，适用于生成谓词覆盖的方法族。
- **未验证：** 新 DLL 的计时收益、包体增量的最终数值、所有生成 scalar 方法在真实项目中的调用分布。

## 2026-09-15 非计时闭合补充

**实测（生成物与 Windows V8 speed test-probes binding-plan）：** 当前生成表含 **3,244** 个零参数标量方法条目；8,192 次 ordinary 调用中，新增的 `v8DirectZeroArgScalarDispatchCount` 增加 3,072 次；generic `v8NativeFullCallbackCount`、`nativeSlotDispatchCount` 和 `v8NativeHostPtrcallCount` 各增加 5,120 次。`generatedMethodDispatchCount` 仍增加 8,192，`receiverResolveCount`/`nodeTokenValidationCount` 各增加 8,192，Node state query 只增加固定 8 次，`nodePostCallKnownAddressCount` 为 0。该计数证明 direct 分支实际被执行，不能把 generic Host counter 的减少误读成调用丢失。证据：`.generated-checks/v8-binding-plan/speed/test-probes.json`。

**实测（release/probes 运行时）：** release 与 test-probes 的 binding-plan、safety、session、Engine Object Host arena、invocation-lease native-free 诊断均通过，所有这些诊断的 `timingCollected`/`timingClaim` 均为 false。release 继续按既定策略关闭 Host success counter（`callSuccessCounterEnabled=false`），所以 release 中的 0 success count 不是 0 次调用；语义与 test-probes 计数由同一 speed 源码/生成物构建验证。最新 speed release DLL 为 69,692,928 bytes、SHA `512e2d1faa7daa0d72bb32d1215d8defc776d9be77aa782a6e173fa013a3b8d2`；test-probes 为 70,124,032 bytes、SHA `d1f8dd6e5069dfaa19ba42000f792f3d24bb03dfde363ad3b1159e39501c900f`。

**由实测推导（包体）：** 相对上一候选 release `d3ef3e5...` 的 69,553,664 bytes，speed release 增加 139,264 bytes；增加来自通用标量元数据表及共享路径，不是按 API 手工复制。该增量只存在于 `JSBRADGE_NATIVE_CALL_SPEED`，compact 产物不接入此表。

**未验证：** 任何 ns/op、与 GodotJS 的新比例、真实项目方法分布和长期热重载压力下的收益仍未验证；旧 benchmark 不能继承。下一步只有新 DLL 的一次正式 speed benchmark 获得授权后，才能测量收益。
