# JsBradge Windows V8 零参数标量 carrier 成本模型（2026-09-16）

## 改动前的已证事实

**实测（源码）：** `JsBradgeValidatedObjectCall` 在 `native/jsbradge_runtime/core/jsbradge_typed_binding_registry.h` 中包含一个 receiver 加 `JSBRADGE_TYPED_MAX_ARGS` 个 `JsBradgeValidatedObject arguments` 槽；零参数标量 generated thunk 的函数签名仍接收 `const JsBradgeValidatedObjectCall &`。`v8_direct_typed_zero_arg_scalar_method_call` 每次在栈上构造该 carrier 的 receiver view 后调用 thunk，尽管本调用没有参数。

**实测（COFF）：** 当前 speed release `v8_direct_typed_zero_arg_scalar_method_call` 目标代码大小 1,726 bytes，机器码序言预留 `0x328` bytes 栈空间；speed test-probes 为 1,737 bytes。相同对象文件中的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 为 444 bytes。该证据来自 `.generated-checks/v8-scalar-boundary-audit/objects-1789536634552/report.json` 及对应 assembly 摘录；没有运行时计时。

## 候选方案

新增一个 receiver-only validated view 和对应的 zero-arg scalar thunk 类型：

```cpp
struct JsBradgeValidatedScalarCall {
  JsBradgeTypedBindingRegistry *registry = nullptr;
  JsBradgeValidatedObject receiver;
};
using JsBradgeTypedDirectIntScalarThunk =
    bool (*)(const JsBradgeValidatedScalarCall &, int64_t &);
```

生成器复用已有 `bool/int/float` scalar 入口，只改变其 carrier 签名，不复制生成函数。资格仍由原 `directZeroArgScalarMethodKind` 判定：实例方法、非 singleton、零个必需参数、全部默认值受支持、非销毁方法和有效 hash；因此包括 `get_child_count(bool=false)` 的零个实际传入参数形状，不等于声明参数数量为零。显式传参回到原通用 callback。

新结构只在 `defined(JSBRADGE_WITH_V8) && JSBRADGE_NATIVE_CALL_SPEED` 下启用；其余配置通过类型别名继续使用 `JsBradgeValidatedObjectCall`。保留原完整 carrier 和全部有参数/对象/容器 thunk。现有但未启用注册的 Fast API 三类标量 helper 共享这组生成函数，签名同步调整；不重新启用 Fast API。

## 删除的完整步骤

删除零参数 scalar callback carrier 中未使用的 16 个参数槽和 method_call_kind 字段；函数仍按引用传递 carrier，不能称为删除了一次 ABI 调用或完整参数传递。实际栈帧变化以机器码为准，也不能从声明容量推断有相同数量的逐槽写入。不删除 receiver snapshot、trusted callback Data 解码、class/generation/ABA proof、invocation lease、Host ptrcall、Node refresh 或 scalar return conversion。

## 安全证明

- receiver-only view 只借用已经通过 `resolve_record_pointer_after_callback_validation` 的 receiver；不存储裸地址之外的新状态。
- zero-arg 资格在生成注册表中由 argument count、vararg、return kind 三者共同证明；显式参数调用继续 generic callback。
- lease/native-destroy/exception unwind 仍由现有 `V8InvocationLease` 覆盖；新 view 不拥有对象、不改变回收。
- 有参数/复杂返回 thunk ABI 保留；不同 C++ 函数指针类型和生成表保证 speed 下不会混用两种 carrier，无 reinterpret_cast 桥接。普通 callback 仍检查 scalar kind 和对应非空 thunk。

## 五维成本与退出条件

- 性能：删除零参数路径的固定 carrier 栈形状；实际收益未验证。
- 包体：复用既有三个指针字段和 3,244 个生成函数，不新增另一套入口。speed 最终 DLL 增量待最终构建记录；compact 的类型布局维持原样，不据此声称其二进制已验证相同。
- 平台：本轮仅验证 Windows V8 speed；Android V8 若未来启用 speed 可消费同类型条件，但 ABI、包体和性能均未验证。微信/抖音非该 V8 speed 条件时维持完整 carrier，不依赖 JIT，不据此声称小游戏已验收；冻结平台均不构建。
- 维护：生成器、method entry manifest、native-slot admission 和 3 类返回值静态回归各增加一条形状；旧 carrier 继续维护。
- 正确性：如果任一签名映射、异常路径或非零参数负向夹具失败，撤销本候选，不进入 benchmark。

当前未承诺该 carrier 占 `method_call` 差距的具体比例；需要先完成编译、COFF 栈形状复核与非计时 safety/session/binding-plan，再申请正式 speed benchmark。

## Amdahl 与产品价值边界

**由源码推导：** 若原耗时中可删除部分占比为 p，即使全部删除，单次调用加速上限也只有 `1/(1-p)`；本轮没有逐段计时证据，p 未知，不能把栈帧减少比例当 p，也不能据此预测追平 GodotJS。此改动不减少 Host 跨边界次数。

GodotJS 若消除相同 carrier 冗余（或本就没有），此项不构成 JsBradge 独有优势。产品价值仍须来自可选 speed/compact 模式、构建诊断、热重载及可证明的生命周期语义；本改动只是去掉自身无用的调用载荷，不是已达到这些商业目标的证据。

## 实施后的限定结论

**实测：** 最终 release/probes 已构建并完成 speed 全部非计时组成项及启动准入。release 69,693,440 bytes，与上一正式 DLL 相同；两种 callback 的栈预留立即数均从 808 降至 280 bytes，完整 carrier 构造调用消失。生成入口仍为 3,244 个。详见 [状态第七十六节](windows-v8-runtime-status.md) 与 [最终验收清单](../../.generated-checks/v8-scalar-boundary-audit/acceptance-1789561228935.json)。

**未验证：** 减少的实际执行时间、相对 GodotJS 的新比值和其它平台表现。没有采集正式性能数据，不能继承旧成绩。

## 正式测试回填（晚于上述非计时快照）

**实测：** 经用户单次授权，run `windows-v8-canonical-mechanisms-20260916T122254Z-36172` 已测到最终 806e74cb release。method_call=1.2681（upper 1.3395）、frame_mixed=0.8297，整体仍未闭合。完整结果及对象／信号／商业负载未通过项见 [状态第七十七节](windows-v8-runtime-status.md)。

**未验证：** carrier 的独立纳秒收益仍不能由跨轮总耗时变化唯一归因。正式新比值现已测到，但不能把“已测试”写成“已追平”。本次授权已消耗，不自动重跑或补样。
