# Windows V8 Host 调用计数热路径减法与成本模型

**日期：** 2026-09-15  
**分支：** `codex/full-commercial-framework`  
**范围：** 只针对 Windows V8 的 Engine Typed Host client；不改变 Godot 引擎、Host ABI、对象 identity、GC 或冻结平台。

## 1. 证据和问题定义

### 1.1 已实测

当前正式 speed 产物 `23e4471aed266b91ad08c019a4be66cf042d4e83364d23b37de7fa321da1416e` 的 provenance 明确为 `bindingProfile=speed`、`testProbes=false`。该产物对应的 `jsbradge_call_engine_typed_raw_ptrcall` 机器码在 Host 函数返回后包含：

```text
test al, al
cmovne rcx, rdx
lock inc qword ptr [rcx]
```

这不是源码推测：当前 speed COFF 的反汇编直接包含该 locked RMW。源码中 `jsbradge_engine_typed_host_client.cpp` 的所有 Engine Typed Host 调用也无条件更新 `g_call_success_count/g_call_reject_count`；正式 slot 样本的 `engineTypedHostCallSuccessCount` 达到 104,903,459，说明该代码真实执行。

GodotJS 的同一 `Node.getChildCount()` 路径有 receiver/MethodBind/Variant 处理，但没有 JsBradge 这组进程级 Host 调用原子计数。该差异已经由两侧源码和 JsBradge 当前机器码核对，不能把它写成“GodotJS 没有任何安全开销”。

### 1.2 本次要删除的完整步骤

在 **release speed** 成功调用路径中删除：

```text
根据调用结果选择 success/reject 全局计数器
 -> 对全局计数器执行一次原子 RMW
```

失败路径仍保留冷路径 reject 计数，便于发现 ABI/对象/MethodBind 拒绝；`test-probes` 仍保留 success/reject 的精确计数。这样成功热路径没有全局 locked RMW，失败诊断和非计时验证不会消失。

保留不变：Host capability/ABI 校验、MethodBind 解析、raw `ptrcall`、receiver lease、异常/返回值语义、owner-thread 生命周期、外部 pointer map + weak-reference identity，以及 generated dispatch 计数。

## 2. 为什么这是通用减法

该计数器位于所有 `bool/int/float` 参数/返回、discard 和 raw ptrcall 的共享 Host client helper，而不是某个类、方法名或 benchmark 分支。删除的是“商业 release 中每次成功跨 Host 调用都写诊断计数”这一完整横切步骤，因此覆盖所有使用该 ABI 的 generated 方法和属性；不会为 `getChildCount` 做特调。

## 3. 安全证明边界

- **线程：** 计数器只用于诊断，不参与 Host 指针、MethodBind、record、lease 或回收的授权。去掉 success 计数不会改变任何同步关系。失败计数仍使用原子写，test-probes 的完整计数仍使用原子写。
- **ABA：** 本改动不读取、缓存或比较对象指针，不改变 stable record generation，也不改变 pointer map。旧 wrapper 置空、generation 推进、owner-thread recycle 的既有协议完全保留。
- **回收：** 计数器不保护对象存活；`V8InvocationLease`、Host binding 和回收队列仍是唯一生存期防线。计数器删除不能被解释为释放 lease 或提前回收的许可。
- **失败语义：** Host helper 仍返回原来的 `bool`；只有成功统计被编译掉。reject 分支仍记录并返回失败，调用者的 fallback/错误处理不变。

## 4. 性能、包体与 Amdahl 上限

**由实测推导：** 每次成功 Host 调用至少少一个 `lock inc` 以及其计数器选择指令；当前没有隔离计时，不能把它换算成固定纳秒、百分比或声称单独解释 `method_call=1.4785` 的全部差距。

Amdahl 上限写成：

```text
S_max = 1 / (1 - f_success_telemetry)
```

其中 `f_success_telemetry` 是成功 Host 计数在总场景时间中的实际占比，目前未测量。因此本改动的净收益百分比标为**未验证**，不继承旧 benchmark 数字。

**包体：** release speed 的计数器、选择逻辑和 success 原子 RMW可被链接器删除；精确字节数必须在新 DLL 构建后读取，当前不预估。test-probes 保留完整计数，compact/其他平台不因本改动改变。没有新增 API、生成方法或运行时缓存。

## 5. 平台矩阵

| 平台/构建 | 处理 | 证据边界 |
| --- | --- | --- |
| Windows V8 speed release | 实施成功计数的 release gate，保留冷 reject 计数 | 本阶段唯一活动平台；需重新构建后才有新机器码证据 |
| Windows V8 test-probes | 保留精确 success/reject 计数 | 用于非计时回归和诊断，不作为正式性能产物 |
| Windows V8 compact | 不改变 ABI 语义；若使用同一 client 源，遵循 release gate | 当前不据此宣称性能 |
| Android V8 | 冻结，不构建、不验收 | 仅保留源代码可移植性判断 |
| 微信/抖音 WASM | 冻结；没有本项目 V8 embedder Host client | 不宣称该减法适用于小游戏 VM/JIT |
| iOS/macOS/JSC/Node | 本阶段不处理 | 无构建或验收承诺 |

## 6. 维护成本和证据契约

Runtime health 增加显式 `callSuccessCounterEnabled`：

- `true`：test-probes 提供精确 success/reject 计数，原有诊断断言继续有效；
- `false`：release 不提供 success 计数（值为 0），正式报告改用 ABI/能力有效、reject 为 0、以及 generated method/property dispatch 的正向执行证据；
- 旧样本没有该字段时，报告解析器维持旧计数契约，避免重写历史证据。

这不会把诊断字段误当成安全协议；正式报告仍必须验证 artifact provenance、Host ABI 和 workload 输入。维护上只增加一个编译门和一个报告分支，不引入新的线程模型或平台实现。

## 7. 参照实现后的剩余产品价值

即使 GodotJS 后续补上等价的计数/诊断，JsBradge 仍保留 typed raw ptrcall、生成式签名路由、直接 native object、lease/owner-thread 生命周期和可选批量标量 API；本改动只是让 release 不为诊断付出每调用一次的全局原子成本，不是把 JsBradge 退回 GodotJS 的 Variant 路线。

**状态：** 本文冻结设计边界。新 DLL、COFF、非计时回归和正式性能收益在本文件创建时均未验证；正式 benchmark 不在本步骤启动。
