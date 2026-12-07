# GodotTSX Windows V8 研发交接（2026-09-22）

> 状态：未验收 WIP。本文档用于把当前研发状态、证据边界、已否决路线和下一位 AI 必须先确认的事项固定下来。
>
> 本文档不授权新的 benchmark，不把任何未验证假设写成性能结论。
>
> 2026-09-23 接手提示：本文是 2026-09-22 交接时的历史快照。后续正式 run、构建变量与 pin 测试盲区已补入 `windows-v8-runtime-status.md` 的 93.14／93.15；当前事实以该唯一状态文档为准。特别是每次 scalar 调用仍执行完整 admission，不能把第 6 节读成只在首次调用执行。

## 1. 接手结论（先读）

当前项目没有达到“追平 GodotJS”的可验收状态。

最近一次正式 Windows V8 speed run 已完成且证据完整，但失败项仍集中在对象生命周期、receiver method、scene churn 和 data pipeline。最近加入的 speed-only JS-turn receiver pin 已完成构建和非计时安全夹具，但正式 run 没有证明它带来性能收益。

当前最重要的事实不是再提出一个优化候选，而是：

1. 不要把不同 `directEngineCalls` 配置的 run 直接做因果对照。
2. 不要用低内存环境解释全部回归；内存变化只能作为混杂变量记录。
3. 不要从一个 ratio 拆出某个步骤的 ns 成本。
4. 在继续修改 Runtime 前，先处理 receiver pin 的完整生命周期证据：`pin -> free -> turn end -> next turn reuse`。
5. 在没有新授权前，不得再次执行正式 benchmark；最近一次正式授权已用于本文件第 6 节所列 run。

## 2. 仓库、分支与硬边界

| 项目 | 当前值 |
| --- | --- |
| 工作树 | `E:\project\cocos\workspace\godot\JsBradge` |
| 研发分支 | `codex/full-commercial-framework` |
| 当前 HEAD（交接前） | `040349fd61ebcb93c6c13b1b6aa3f28a40ce6a34` |
| 稳定 main | `main@c17d284652206d48a49c8a8095776f5898c6d383` |
| 远端 | `origin https://cnb.cool/godmud-2026/godmud/GodotGodotTSX.git` |
| 活动平台 | Windows V8 |
| 冻结平台 | Android、微信小游戏、抖音小游戏；本阶段不得构建、同步、验收 |
| 排除平台 | iOS、macOS、JavaScriptCore、Node.js；不得迁移 GodotJS 工程 |

禁止：`git reset --hard`、`git clean`、`git checkout --`、整树覆盖、修改 main、用旧 benchmark 成绩继承新 DLL。

提交本交接时只纳入 Windows V8 研发源码、测试、生成器和项目文档；冻结平台变更、本地产物、二进制和生成证据留在工作树但不进入提交。

## 3. 最新正式性能证据

### 3.1 当前正式 run

Run：`windows-v8-canonical-mechanisms-20260922T073302Z-15472`

证据目录：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260922T073302Z-15472/
```

本次执行：5 对／10 个独立进程，22 个机制场景，3 个商业负载；无重试、补样、筛样或历史拼接。

产物：

```text
common Host SHA-256:
fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435

speed release DLL SHA-256:
53198665d14ae22c1758928eba2ed1e507820f85e72676ed89e404d9a35d82a6

Runtime sourceFingerprint:
f4b0f91674eda2dd49d59d4f1fe00d984437deccad1e643082350fd048dc8b53

V8:
13.6.233.17
```

报告：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260922T073302Z-15472/canonical-mechanism-report.json
SHA-256: 737138a7d1096c72aaf572b3132fe39473a285b0ab94582d505d6829b3193c21
```

输入：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260922T073302Z-15472/canonical-mechanism-input.json
SHA-256: 92ee39b5dab05e8aa58f2f5ab32c0d43e596dd9c255c9d9d99951a8f91bdc3d
```

### 3.2 当前直接结果

以下均为 report 直接统计的几何均值 ratio（GodotTSX / GodotJS），不能从中拆解单步骤成本：

| 场景/族 | ratio | 状态 |
| --- | ---: | --- |
| `object_create_free` | 1.447343 | 失败，catastrophic |
| `object_identity_cache_hit` | 1.509650 | 失败，catastrophic |
| `method_call` | 1.284147 | 失败 |
| `object_lifecycle` | 1.278746 | 失败 |
| `receiver_method_signature` | 1.284147 | 失败 |
| `signal_callable` | 1.149033 | 失败 |
| `property_basic_value` | 0.968898 | 通过 |
| `builtin_utility` | 0.015026 | 通过 |
| `variant_container` | 0.725264 | 通过 |
| `packed_array` | 0.673374 | 通过 |
| `frame_mixed` | 0.887859 | 通过 |
| `scene_churn` | 1.506928 | 失败 |
| `data_pipeline` | 1.235451 | 失败 |

所有闭合标志均为 `false`：

```text
canonicalMechanismMatrixClosed=false
commercialWorkloadsClosed=false
windowsCanonicalPerformanceClosed=false
longSessionAbsoluteMemoryClosed=false
windowsCanonicalCommercialClosed=false
finalCommercialClaimAllowed=false
```

### 3.3 结果解释边界

本轮采样前可用物理内存约 2.5–6.2 GiB、committed 约 57.9–59.0 GiB；上一正式 run 可用物理内存约 9.3–13.0 GiB、committed 约 32.2–37.4 GiB。当前 run 中 GodotJS 的 `data_pipeline` 平均绝对耗时约 927693 ns，上一轮约 860321 ns。

这证明跨轮环境不同，不能把当前回归全部归因于 pin；同样不能把环境差异当作性能修复的解释。底层 paging、频率、GC 停顿各自占比均未测量。

## 4. 之前的对照必须如何理解

| Run | 关键配置 | 主要结果 | 是否可与当前 run 做因果对照 |
| --- | --- | --- | --- |
| `windows-v8-canonical-mechanisms-20260921T121440Z-24908` | speed，非 direct，sourceFingerprint `7a5fc3…` | `method_call=1.213289`、`object_lifecycle=1.272762`、`data_pipeline=1.243320` | 只能做事实对比；资源和源码均不同 |
| `windows-v8-direct-route-20260922T-formal2` | speed，`directEngineCalls=true`，sourceFingerprint `851895…` | `method_call=1.238924`、`object_lifecycle=1.197127`、`frame_mixed=0.847836` | 不能与当前非-direct run 归因对照 |
| `windows-v8-canonical-mechanisms-20260922T073302Z-15472` | speed，`directEngineCalls=false`，receiver pin，sourceFingerprint `f4b0…` | 本文第 3 节 | 当前唯一最新正式结果 |

特别注意：direct 与非-direct 不是同一 DLL 路线。不能用 direct run 证明 pin 的收益，也不能用本轮非-direct run 证明 direct route 的失败。

## 5. GodotJS 与 GodotTSX 的已确认技术路线差异

### 5.1 GodotJS 方法调用

源码对照已确认 GodotJS 的对象方法 callback 主要执行：

1. callback data 取 `MethodBind`；
2. `check_internal_state`；
3. `js_to_gd_obj` 与 ObjectDB 检查；
4. argc/Variant 参数处理；
5. `MethodBind::call`；
6. 返回值 Variant 转换。

零参方法不创建 Variant 参数元素。

### 5.2 GodotTSX 方法调用

当前 zero-arg scalar callback 主要执行：

1. wrapper token snapshot；
2. trusted callback slot/plan snapshot；
3. record、runtime epoch、generation、active、native-destroyed admission；
4. receiver turn-pin，失败时回退 `V8InvocationLease`；
5. generated scalar thunk；
6. raw ptrcall 或 direct native route；
7. pin validation 或 lease post-call validation；
8. 标量返回值 boxing；
9. Node token refresh（零 object 参数路径不执行 `query_binding_state`）。

因此当前 `method_call` 差距不能再归因于“每次 Node 方法后的 `query_binding_state`”。该路径的确定性额外成本是 stale wrapper、ABA、native-free、record recycle 和 Runtime session 安全证明。

### 5.3 为什么 GodotTSX 有 Node 状态投影

GodotJS 对非 Ref Object 通过强持有 external handle/ObjectDB 维持 wrapper；显式 free 或 native callback 收口。GodotTSX 选择 JS-owned detached Node 可弱持有、挂树 Node 强持有，因此需要根据真实 parent/tree 状态在 weak/strong root 间投影。不能简单删除 Node 状态投影而声称仍保持同一 ownership 合同。

### 5.4 data_pipeline 的确定差异

`GraphEdit.connections` 路径会经过 typed property getter/setter、Variant/TypedArray 转换、native-container record 和显式 `typed.dispose()`；GodotJS 走 MethodBind/Variant primitive wrapper，合同中没有同一轮显式 dispose。Node 创建/释放不在该 workload 的计时体内，不能把它归因于 object lifecycle。

## 6. 当前已实现但未验收的 receiver turn-pin

实现文件：

```text
native/godottsx_runtime/backends/v8/v8_typed_object_arena.h
native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp
native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp
```

当前接线范围仅为 Windows V8 speed 的 zero-argument scalar callback；generic/object-bearing method、属性、对象返回仍使用旧 lease/state 收敛路径。

删除的步骤：同一 owner-thread JS turn 内，后续同 token/generation 调用重复的 lease acquire/release 和完整 post-call lease validation。

保留的步骤：第一次完整 admission、generation/ABA、identity map、native-free tombstone、owner-thread 限制、record recycle gate、失败 fallback。

有界容量：64。超限回退到旧 lease 路径。

### 6.1 已有非计时证据

`receiver-turn-pin` test-probes fixture：同一 JS turn 先 pin 64 个对象并 free，再创建 64 个替代对象，最后创建 16 个 overflow 对象；总计 144 次 scalar 调用。

```text
pinAcquire=64
pinFallback=80
pinPeak=64
pinRelease=64
recordReuse=16（正好是 16 个未 pin overflow record）
outer turn 后 receiverTurnPinCount=0
teardown activeRecordCount=0
```

证据：

```text
.generated-checks/v8-receiver-turn-pin/speed/test-probes.json
.generated-checks/v8-receiver-turn-pin/speed/release.json
```

这证明容量回退和当前 fixture 中的 recycle gate 行为；不证明跨线程 native-free、generation recycle、嵌套 turn 或性能收益。

### 6.2 必须优先复核的问题

`release_receiver_turn_pins_at_outermost_turn()` 在 `native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp:2133` 清除 pin 链表字段，但是否在 pin 解除后重新触发等待中的 record recycle，必须由下一 turn 的复用夹具确认。上一轮“pin 安全闭环”的说法因此过强，应视为未完全闭合。

不要先改实现。先写一个明确的非计时语义检查：

```text
turn 1: pin receiver -> free -> end turn
turn 2: allocate enough records to force reuse -> verify stale wrapper rejected and new generation accepted
```

如果发现 recycle 只在后续某个既有 safepoint 发生，记录它的真实触发点；不要为了夹具强行新增回收入口。

## 7. 已验证、已否决和不可复活的路线

### 7.1 已验证为有效的基础方向

- Runtime 外部 pointer map + weak reference identity 结构；目标是持平，不引入第四种 cache。
- generated typed binding + raw ptrcall scalar lane。
- speed-only Node state journal：有界 turn、authoritative Host query、失败回退。
- scalar admission 集中化、validated lease admission、zero-arg unfused raw-ptrcall（已进入旧正式 run，但没有闭合全部预算）。
- receiver turn-pin 作为有界 safety optimization；目前未证明性能收益。

### 7.2 永久否决

- ABI 4 InstanceBindingLifetimeInterest；
- listener/route/observer 叠补丁；
- per-thunk PIC；
- owner-thread 无锁 ObjectDB；
- stable record 变体；
- 把引擎状态镜像进脚本堆；
- PAPI；
- 字符串 op、JSON 分发；
- GDScript 业务 fallback；
- 单 API benchmark 特调；
- 删除 identity map 或改裸 pointer；
- 为了 ratio 删除 generation、ABA、native-free 或回收保护；
- “通用稳定领先 GodotJS 20%”永久 No-Go。

## 8. 代码、诊断和证据入口

### 8.1 热路径源码

```text
native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp
native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp
native/godottsx_runtime/backends/v8/v8_typed_object_arena.h
native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp
native/godottsx_engine_typed_host/engine_typed_host.cpp
native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp
```

### 8.2 诊断入口

```text
tests/run-v8-fast-api-dispatch-diagnostic.cjs
tests/v8-js-turn-receiver-pin-regression.cjs
tests/v8-direct-engine-call-mode-regression.cjs
tests/v8-direct-scalar-admission-regression.cjs
tests/v8-validated-lease-admission-regression.cjs
tests/windows-v8-canonical-commercial-report-regression.cjs
```

非计时诊断命令示例（不会产生性能结论）：

```powershell
node tests/run-v8-fast-api-dispatch-diagnostic.cjs --mode=receiver-turn-pin --runtime=test-probes --binding-profile=speed
node tests/run-v8-fast-api-dispatch-diagnostic.cjs --mode=receiver-turn-pin --runtime=release --binding-profile=speed
```

正式 benchmark 命令（本次授权已消耗，禁止自动重跑）：

```powershell
npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed
```

## 9. 交接后的建议顺序

1. 先完成第 6.2 节的 pin 生命周期语义复核；不要先改性能代码。
2. 若 pin 语义有缺陷，修复并只做非计时回归；不要继承当前正式 ratio。
3. 若 pin 语义正确，明确决定是否保留它。当前正式数据没有证明收益，不能因为代码已写就继续扩大适用范围。
4. 对 `method_call`、object lifecycle、`data_pipeline` 分开做源码调用图；不从总 ratio 拆成本。
5. 只有在新 DLL、Host、资源环境变量和配置完全固定后，才申请一次新的正式 speed 对照。
6. 任何新架构方案必须同时说明：删除步骤、通用性、线程/ABA/回收证明、包体、平台矩阵、维护成本、Amdahl 上限，以及参照实现补齐能力后 GodotTSX 的剩余产品价值。

## 10. 当前提交说明

本次交接提交应标为未验收 WIP。提交内容：Windows V8 研发源码、测试、生成器、相关项目文档和本交接文档。不得提交：Android/微信/抖音/iOS/macOS 产物或源码改动、本地 `.generated-checks` 证据、DLL/WASM/SO 产物、编辑器缓存和其它不可复现二进制。

推送后，接手者应先阅读本文件和：

```text
docs/project/godottsx-godotjs-route-audit-2026-09-21.md
docs/project/windows-v8-runtime-status.md
docs/project/windows-v8-object-lifecycle-architecture.md
docs/project/godottsx-final-architecture-and-handoff-2026-09-04.md
```
