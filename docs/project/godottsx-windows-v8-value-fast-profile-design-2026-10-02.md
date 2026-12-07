# GodotTSX Windows V8 value-fast profile 设计与成本模型（2026-10-02）

## 1. 决策摘要

本设计新增一个**可选、仅 Windows V8 speed 构建启用**的 native Variant/value-fast
profile。它不替换默认兼容 profile，不修改 Object/Node identity、Object Host ABI、Node
所有权、signal 生命周期或脚本 API，也不触碰 Android、微信、抖音构建。

value-fast 只处理 `Variant::OBJECT` 之外、现有 native wrapper factory 已支持的值类型：
Array、Dictionary、PackedArray、NodePath、RID、Callable、Signal。它沿用现有 JS wrapper
prototype 和所有容器方法，只替换 wrapper 的**所有权载体**：

- 默认兼容路径：arena record + 独立 lifetime token + weak `v8::Global<Object>`；
- value-fast 路径：arena record + wrapper 私有 `ArrayBuffer` 的 V8 `BackingStore` deleter。

这不是“照抄 GodotJS”。GodotJS 的 value wrapper 直接保存裸 `Variant *`，依赖 Environment
在 runtime 存活期间回收；value-fast 保留 GodotTSX 的 runtime-id、release-id、arena membership、
owner-thread 回收队列和 teardown barrier，只删除与 V8 已有所有权机制重复的 weak watcher 层。

## 2. 证据与结论等级

本文使用以下等级：

- **实测（源码核验）**：当前源码或非计时诊断直接给出的事实；
- **由实测推导**：只依赖已核实调用图和状态机的结论；
- **未验证假设**：必须由新 DLL 的正确性或计时证据回答，不能写成收益结论。

### 2.1 当前 GodotTSX 路径

**实测（源码核验）：** 每个 native Variant wrapper 的创建包含：ObjectTemplate
`NewInstance`、prototype 设置、arena record 分配/复用、lifetime token 取得、weak
`Global<Object>::SetWeak`、token 链表登记、两个 internal field 发布。显式 `dispose()`
执行 arena 两阶段回收、weak handle reset、token unlink/pool 回收和 wrapper tombstone。

**实测（非计时诊断）：** 当前 release speed DLL 的 `pipeline` 诊断完成后记录到
`131,328` 次显式 dispose 和 `131,327` 次 record reuse。该数字证明容器/property 路径
反复执行完整 wrapper 生命周期；它不证明其中任一步骤的纳秒成本。

### 2.2 GodotJS 对照路径

**实测（源码核验）：** GodotJS 的 primitive/container materialization 创建 JS instance，
写入 `Variant *`，再用 `ArrayBuffer::NewBackingStore` 的 deleter 把 Variant 生命周期交给
V8。Array/Dictionary/Callable 的析构转 owner-thread 队列，其他值允许直接释放。它没有
GodotTSX 的 arena ownership 检查、runtime/release-id、显式 dispose 与 weak watcher 链。

### 2.3 真实差异

**由实测推导：** `data_pipeline` 的结构性差距不是 Node 调用后状态投影导致；计时体的
GraphEdit.connections getter 及容器操作直接触发 native Variant wrapper 创建/销毁。
GodotTSX 相比 GodotJS 多出的、可以完整删除而不降低 Object identity 正确性的步骤，是
“每 wrapper 一份 weak Global/token/list bookkeeping”。

## 3. 要删除和保留的完整步骤

value-fast 创建时删除：

1. `V8NativeVariantLifetimeToken` 分配或 freelist pop；
2. token 双向链表登记；
3. `v8::Global<Object>::Reset`；
4. `Global<Object>::SetWeak`；
5. record 到 lifetime token 的反向指针发布。

value-fast 显式 dispose 时删除：

1. token/record/release-id 的第二份 watcher 交叉验证；
2. weak Global reset；
3. token unlink；
4. token freelist push；
5. `dispose_and_recycle` 的立即二次 arena 锁与 free-list 发布。

新增步骤：

1. 创建指向 `record->value` 的 V8 BackingStore；
2. 创建一个不公开给脚本的 ArrayBuffer，并通过 `v8::Private` 挂到 wrapper；
3. 显式 dispose 先释放 Variant payload，再 detach ArrayBuffer；
4. BackingStore deleter 用 record + release-id 进入现有 arena 回收状态机。

始终保留：JS wrapper/prototype、record、runtime-id、generation、release-id、active/type
校验、owner-thread queue、GC safepoint、teardown barrier、公开 `dispose()` 及错误码。

## 4. 通用性

方案按 wrapper 所有权机制生效，不检查 GraphEdit、属性名、benchmark 场景或单个 API。
所有由 `make_v8_native_variant_wrapper` 产生、且不是 `Variant::OBJECT` 的受支持 value wrapper
共享同一路径；构造器、属性返回、方法返回、Array/Dictionary/PackedArray 的嵌套返回都适用。

Object/Node 返回继续使用 Runtime 外部 pointer map + weak reference，不进入 value-fast。
因此它不发明第四种 identity cache，也不改变 JS `===` 语义。

## 5. 线程、ABA、回收与 teardown 证明

### 5.1 ABA

arena record 在 `release_callback_pending=true` 时不得进入 free list。当前实现的
BackingStore deleter 只持有 reserved record 指针，在唯一析构回调中读取其 `release_id`；
它没有另一份捕获的 release-id/token。安全前提是：同一 BackingStore 只有一次析构，且
record 在该回调取得回收权前不能复用。arena 再核对
`record->arena/registry/runtime_id/generation/release_id` 并用 pending CAS 取得回收权。
generation 在最终回收时前进。不能据此宣称一个任意迟到、重复调用的裸 record 回调也能
识别新一代；wrapper 从不主动模拟或重放该 deleter。

### 5.2 显式 dispose 与 GC 竞争

显式 dispose 只在 owner thread 执行，先在 arena 锁内把 payload 交换为空、标记 inactive/
awaiting；成功后先清空 wrapper field 0 并发布 disposed marker，再 detach 私有
ArrayBuffer。这样即使 detach 同步触发 deleter，旧 wrapper 已无法读取可能回收的 record。
detach 使用带 key 的 `Maybe<bool>` API 检查结果。若失败，wrapper 保持 disposed，private
buffer 继续持有 reserved record，最终 GC/teardown 回收，不能恢复已析构的 payload。

**2026-10-09 实测（权威源码核验）：** 固定版本 V8 `13.6.233.17` 的
`JSArrayBuffer::DetachInternal` 调用 `RemoveExtension` 移走原 BackingStore 的 shared_ptr；
extension 壳留到后续 GC，并不继续持有原 payload。参见
[V8 JSArrayBuffer](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/objects/js-array-buffer.cc)。
这说明当前无外部 shared_ptr 的私有 buffer 可在 detach 中触发原 BackingStore 析构；
实际回调计数仍需新 DLL 诊断，不从 API 名称推导。

**由实测源码推导的资源代价：** Array/Dictionary/Callable 的回调仍进入既有 owner-thread
queue，即便 detach 同步发生，也不会在 dispose 内立即进入 free list。一个 JS turn 内
连续创建/显式 dispose 的 wrapper 可累积 reserved record，直到既有 safepoint 排空。
这与默认路径的立即复用不同，可能抵消删掉 watcher 的收益；必须记录 page、allocation、
reuse、pending 和 reserved 的峰值，不允许只报告 teardown 零泄漏。

### 5.3 线程

Array/Dictionary/Callable 的 deleter只做原子 claim 并进入现有无锁 owner-thread release
queue；真正的 Variant 析构在 owner thread safepoint。PackedArray、RID、NodePath、Signal
等既有规则允许在 deleter线程直接回收。value-fast 不新增跨线程 map、无锁 ObjectDB、
hazard pointer 或脚本堆里的引擎状态镜像。

### 5.4 teardown

每次 record 分配增加 `outstandingBackingStoreCount`；只有唯一 deleter claim 才减少。
arena teardown 在该计数非零时返回 `BACKING_STORE_PENDING`。V8 runtime 必须先让 wrapper/
ArrayBuffer 释放并 drain safepoint，再销毁 arena。BackingStore callback 不读取已销毁的
wrapper state，只访问在 barrier 内仍存活的 record/arena。

**2026-10-09 实测（权威源码核验）：** V8 ArrayBufferSweeper 析构先 `EnsureFinished()`，
后台 job 的 finish 会 `Join()`，再释放 young/old extension；参见
[V8 ArrayBufferSweeper](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/heap/array-buffer-sweeper.cc)。
GodotTSX 当前顺序是 wrapper globals reset → isolate Dispose → native arena safepoint →
arena teardown；私有 buffer 不导出给其它 isolate/embedder，不留下外部 BackingStore owner。
该顺序的源码证明仍须由 reload/反复 teardown 的实际产物夹具验证。

## 6. 兼容性与失败回滚

- build flag 未启用时，原 weak-token 路径逐行保留；
- value-fast 只允许 Windows + V8 + speed，禁止 compact、test-probes 和冻结平台；
- BackingStore/ArrayBuffer/private property 安装任一步失败时，必须取消未发布 record；
- `dispose()`、重复 dispose、foreign runtime、wrong type、stale wrapper 的公开语义不变；
- value-fast 下显式 dispose 允许“payload 已立即释放、record 待 deleter 回收”，不承诺
  free-list 立即增加；这是内部资源时序差异，不是 API 行为差异。

## 7. 五维成本模型

| 维度 | 结论 |
| --- | --- |
| 性能 | **由实测推导：** 删除每 wrapper 的 weak Global/token/list bookkeeping；新增 BackingStore/ArrayBuffer/private property。净收益必须由同 DLL 的隔离诊断与正式 benchmark 验证，当前不填 ns。 |
| 包体 | 新增一个受宏保护的 V8 路径和 build/provenance flag；compact 与移动/小游戏不包含该路径。实际 DLL 增量须构建后记录。 |
| 平台矩阵 | Windows V8 speed 可选；compact、Android、微信、抖音保持原实现。以后若移植，只能在目标引擎具有等价 finalizer/owner-thread barrier 后单独验收。 |
| 正确性 | 保留 arena membership、runtime/release-id、generation、callback-once、owner-thread queue 与 teardown barrier；新增 detach/GC 交错回归。 |
| 维护成本 | 两种 value lifetime carrier，但共享同一 record/arena/容器方法。build provenance 显式记录 `valueFast`，避免产物混用。 |

## 8. Amdahl 上限

**实测（调用图）：** value-fast 只覆盖 wrapper materialization/dispose；Host raw ptrcall、
TypedArray/Variant 拷贝、ObjectTemplate instance、prototype、容器方法本身和 JS 循环不变。

**未验证假设：** 目前没有把 weak watcher 与 BackingStore 两条路径在同一 DLL 中独立计时，
所以不能从 `data_pipeline=1.1769` 倒推出预期 ratio。理论上即使被删除步骤成本归零，也不会
消除 Host ptrcall和 Variant 拷贝；若隔离诊断不能显示稳定收益，就停止扩展该 profile，而
不是继续按单 API 打补丁。

## 9. 参照实现补齐后的产品价值

若 GodotJS 后续补齐同等 runtime/session 校验、teardown barrier、诊断与 build provenance，
GodotTSX 的剩余价值仍是：商业级可复现构建、双 profile 包体策略、TS descriptor/生成器、
热重载事务、跨 Host 生命周期审计、故障证据链和可选批量标量 API。value-fast 本身不是
产品护城河，只是消除当前兼容 API 上一项可证明的重复成本。

## 10. 验收门槛

1. 静态契约证明 profile 隔离、OBJECT 拒绝、BackingStore deleter 和默认路径并存；
2. Windows V8 value-fast release 构建，记录 DLL/source/input SHA 与包体差异；
3. 非计时 lifecycle/container/GC/teardown 验证通过，包含显式 dispose 与 GC 交错，以及
   同一 JS turn 内 retained/queued record 的资源增长；
4. 非 canonical 隔离诊断仅用于判断方向，不继承旧 benchmark；
5. 只有获得一次新的正式授权后，才运行 canonical speed benchmark；正式结果必须使用
   新 DLL、自身 provenance 和完整五对十进程证据。

## 11. 2026-10-09 实现验证与不启用决策

**实测（产物）：** 默认 speed DLL 为
`4a4c445dbe45dac1eb80951fca03b1eee85e7ce2bf2b62faae384507808a5027`，70,417,408 bytes；
可选 value-fast 为 `4add8c99c3df2345a5a2728f4e89d9d134d20441fce60c34bbd352bf46dd3f0d`，
70,420,480 bytes，增量 3,072 bytes。两者 sourceFingerprint 都是
`2b59bc92be5fcf54da3bf4dc173cf8a914f95008a2c85d35799649cd033e8c52`，输出和 object
目录独立，provenance 明确区分 valueFast。

**实测（非计时正确性）：** 两种 DLL 的 16 类 native value 构造/显式 dispose、8,192 次
错误 receiver/失效包装检查、保留 3,088 个 disposed wrapper 后 GC/槽复用、Callable 和
Shader Ref 保活、两次带活动 payload 的 reload、三代 session 的最终 teardown 均通过。
最终每一代分配/复用总数等于 recordReleaseCount，outstanding/pending/reserved/rejected
归零。最终扩展夹具证据为：

- 默认：`.generated-checks/windows-v8-native-cost/1791551787225-40380/value-lifetime/evidence.json`；
- 可选：`.generated-checks/windows-v8-native-cost/1791551797220-44132/value-lifetime/evidence.json`。

须保留两个前置失败诊断：第一次扩展夹具错误要求 JS Function 对应的 Callable 是 native
wrapper；默认 DLL 同样失败。`make_v8_callable_value` 的 V8JsFunctionCallable 分支返回原
JS Function，故按源码合同检查函数可调用和返回值，而不是改变 Runtime 迁就夹具。

**实测（资源，固定 1,024 轮 pipeline、无计时）：** 默认路径 1 页，recordAllocationCount
为 642、recordReuseCount 为 131,327；value-fast 为 33 页，分别为 131,713 和 256，
gcEnqueueCount 为 131,328。两者 activeRecordCount 都保持 641 且 teardown 均成功。
原始证据见 `1791551036783-51852/pipeline`（默认）与 `1791550963835-11060/pipeline`
（可选），都在上述 native-cost 根目录。这个差异与 5.2 的 queue/复用调用图一致，
不能把“无泄漏”写成“没有资源代价”。

**实测（固定非 canonical A/B）：** `tests/run-v8-value-lifetime-profile-ab.cjs` 固定 ABBA、
每进程完整 pipeline 600 轮，四个 ns/整轮原值依次为 977,541.667、1,181,643.333、
1,171,011.667、1,694,571.667。默认同版两个进程跨度很大；不能从此证明净收益或唯一
底层原因，也不删除后一个样本、不补样。四个进程源码/负载/SDK/Host hash 一致，
canonical 根目录的 4,013 份 JSON hash 前后相同。证据为
`.generated-checks/v8-value-lifetime-ab/1791551162199-20632/report.json`。

**工程决策（由上述实测推导）：** 不启用 value-fast 作为默认或正式验收产物。它确实
删除 watcher 层，但以 BackingStore/private property 和整 turn 延迟复用替换，净收益
没有通过证据门。保留为默认关闭、隔离的实验实现与负向对照，不再给 queue 加专用补丁。
正式 speed 仍选 valueFast=false；该决策不是新的对象缓存或 GC 协议重写。
