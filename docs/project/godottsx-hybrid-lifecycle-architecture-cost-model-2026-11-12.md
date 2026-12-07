# GodotTSX 混合生命周期架构与有界销毁排空成本模型

日期：2026-11-12  
范围：Windows V8、公开 GDExtension、当前 51a3 speed 来源；Android、微信、抖音冻结，不构建、不验收。

## 结论先行

当前最合理的路线不是重写成 GodotJS，也不是继续给单个 thunk 加特判，而是采用两层架构：

1. **对象与生命周期层**保留 GodotTSX 的 Runtime pointer map、弱引用、record/generation、owner-thread、native-free tombstone、Host binding 和回收门；这些步骤共同证明 stale wrapper、ABA、native free 和热重载安全。
2. **调用与值层**保留 GodotTSX 已生成的 typed dispatch、ptrcall、标量值和容器路径；Windows V8 speed 默认优先使用公开 GDExtension 的 Host-first 入口，direct wrapper 路线只作为可选 PC profile。
3. 本轮已经实施并完成非计时验证的整层减法，是将显式 `free()` 后的 **逐次 eager native-destroy drain** 改为 **按一页 record 容量触发的有界批量 drain**。native-free 回调仍同步撤销 identity，owner safepoint 仍完成外部句柄失效和 record recycle；变化只在回收调度，不在所有权或 GC 协议。

“达到或超过 GodotJS”不是本文件的实测结论。当前证据只证明局部阶段差异与调用图差异，不能由总 ratio 推导单步纳秒。

## 证据等级和当前阶段数据

以下均来自已经封存的只读证据，不是旧 benchmark 数字的继承：

| 结论 | 等级 | 证据 |
| --- | --- | --- |
| GodotJS 使用 `ObjectDB` pointer map、V8 `Global` weak/strong handle；free 时先从 ObjectDB 删除再清理 handle | 实测（源码） | `.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_environment.cpp:812-901,984-1049`、`jsb_object_db.h:186-268` |
| GodotJS 普通对象方法直接做 receiver 转换、Variant 参数帧、`MethodBind::call` 和返回转换 | 实测（源码） | `jsb_object_bindings.cpp:268-423` |
| GodotTSX 构造保留 arena reservation、公开 Host `construct_attached`、binding state、identity publish 和 wrapper watch | 实测（源码） | `v8_typed_object_arena.cpp:4877-5054`、`v8_typed_bindings.cpp:12124-12279` |
| GodotTSX native-free 回调先设置 `native_destroyed`、同步擦除 identity，再入 native-destroy queue | 实测（源码） | `v8_typed_object_arena.cpp:3782-3880` |
| 当前 owner safepoint drain 才做外部句柄失效和 record recycle | 实测（源码） | `v8_typed_object_arena.cpp:3859-3950` |
| parent-destroy 阶段 GodotTSX 约 5.316 µs、GodotJS 约 3.239 µs；signal Callable 阶段约 7.104 µs 对 4.435 µs；普通 create/attach/detach/free 阶段本批 GodotTSX 约 2.142 µs、GodotJS 约 2.792 µs | 实测（受控阶段诊断） | `.generated-checks/windows-v8-scene-phase-analysis/current-51a3-vs-godotjs.json` |
| parent-destroy 诊断产生 70,000 次 native-destroy enqueue 和 70,000 次 drain；record recycle 仍只在 drain 后完成 | 实测（计数器） | 同一 JSON 的 `counters.parentDestroy` |
| 51a3 与 d4a5 的场景 churn 方法 dispatch、wrapper dispose、native destroy 计数完全相同；版本回退未被 A/B 证明 | 实测（受控 A/B） | `.generated-checks/windows-v8-scene-churn-controlled-ab/1794455635810-134132/analysis.json` |
| direct typed signal 10.790 µs，反而慢于兼容 Callable 7.104 µs；typed signal 不作为性能路线 | 实测 | `docs/project/godottsx-typed-signal-api-cost-model-2026-11-12.md` |

本轮实现后的产物与证据：speed release DLL SHA-256 为
`3d42c31feddba5cf1e9c71510a70f0f33248fea67e9ce14f460f71825dd03148`，大小
`69,963,264` bytes；speed test-probes DLL SHA-256 为
`504f714c642def84ca23d757200ccda2d40db07cc04cd3d10156a8c670e8cd97`，大小
`70,469,632` bytes。两份 provenance 的 source fingerprint 为
`38700151c5951f430e42dca34e69d778d6b05a26d281d555cd2c0db120420dbc`，均为
`bindingProfile=speed`、`directEngineCalls=false`；正式 release 未启用 test probes。

非计时 test-probes binding-plan 证据
`.generated-checks/v8-binding-plan/speed/test-probes.json` 的业务报告 `ok=true`、
`formalBenchmark=false`、`timingClaim=null`。专门证据脚本输出：
`nativeDestroyDeferredDrainCount=1634`、`nativeDestroyEnqueueCount=3`、
`nativeDestroyDrainCount=3`、`pendingNativeDestroyCount=0`、`pageCount=3`、
`recordReuseCount=1040`、`recordAllocationCount=603`。这证明阈值路径实际执行且最终队列归零，
不构成性能结论。

## 两边的完整调用链

### GodotJS 对象构造与回收

```text
JS constructor
  -> ClassDB::instantiate
  -> bind_godot_object / bind_pointer
  -> ObjectDB pointer map + V8 Global
  -> external_rc 决定 strong / weak

JS free / GC
  -> get verified Object*
  -> Object::callp("free") 或 finalizer
  -> free_object
  -> move/reset Global
  -> ObjectDB::remove_object
  -> finalizer / reference release
```

GodotJS 的路线短，是因为它把对象 liveness 直接委托给引擎 ObjectDB 和 Environment handle。它没有 GodotTSX 的 JS-owned Node “脱离场景树后弱、重新挂接后强”的独立投影合同。

### GodotTSX 对象构造与回收

```text
JS constructor
  -> generated constructor callback
  -> arena record reservation / generation
  -> public GDExtension Host construct_attached
  -> attach / binding state / ownership
  -> Runtime pointer-map identity publish
  -> V8 token + weak/strong wrapper watch

JS free / native free
  -> receiver token / generation / owner-thread admission
  -> disposal transaction / signal disconnect
  -> Host destroy or detach
  -> native-free callback:
       native_destroyed = true
       binding_active = false
       identity erase (synchronous)
       enqueue native destroy
  -> owner safepoint:
       invalidate external token
       recycle record when all pins/queues are clear
```

前四项不是“多余的 GodotJS 代码”：它们是 GodotTSX 当前公开 GDExtension 方案为 stale wrapper、跨 turn 回收、generation/ABA 和热重载增加的安全合同。没有新证明，不能删除。

## 为什么当前 default 不是 GodotJS 的同一路线

当前 speed 的 `directEngineCalls=false` 只表示生成方法优先走公开 Engine Typed Host；它不表示 Runtime 已经拥有 GodotJS 的 `MethodBind*` 或 ObjectDB。direct profile 的某些生成 thunk 仍经过 godot-cpp wrapper 和 GDExtension `ptrcall`，因此只删除了自建 Typed Host 入口，未删除 arena、Host binding、identity 和回收层。

这解释了“删除 Host 边界后仍有场景差距”：两边的差异主要不在某一个 callback helper，而在对象构造/销毁的安全合同不同。把 GodotJS 的裸 `Variant*` 或 `Object*` internal field 直接移植，会同时改变 alias、GC、显式 dispose、热重载和 ABA 语义，当前没有足够证据证明净收益。

## 本轮可实施的整层减法：有界 native-destroy drain

### 原路径

`v8_free_direct_typed_godot_object()` 在 disposal transaction 成功后无条件调用 `drain_native_destroy_queue_at_safepoint()`。在 parent free 触发大量子节点同步 native-free 时，队列中每个 record 仍会立刻进入 owner-thread drain；计数器显示 parent-destroy 诊断中 enqueue 与 drain 均为 70,000。

### 新路径

speed profile 下，显式 free 成功后只在 `pending_native_destroy_count >= kRecordsPerPage` 时 drain；低于阈值的队列交给现有 `drain_pending_jobs()`／owner safepoint。`kRecordsPerPage` 当前为 256，因此不会用固定 benchmark 数量作为阈值。

```text
native-free callback:
  native_destroyed=true
  erase identity
  enqueue record

explicit free return:
  if pending count >= one record page:
    drain existing queue
  else:
    return; next owner safepoint drains
```

### 删除了哪些完整步骤

删除的是“每次显式 free 都进行一次 eager queue drain 的调度步骤”，不是 native-free 回调、identity erase、generation、token invalidation、queue CAS 或 recycle gate。

它对所有 speed 下显式 free 通用，不按 `Node3D`、signal 或 benchmark 场景命名；阈值来自 record page 的固定内存单位。compact、冻结平台和非 speed profile 保留原 eager drain。

### 线程、ABA 与回收安全证明

1. `accept_engine_object_host_native_free()` 在返回 Host 之前把 `native_destroyed` 置为 true，并在同一 owner/回调序列中擦除 identity。后续 receiver/object admission 看到 dead bit 或 identity miss，不能再把旧地址当作活对象。
2. `queued_for_native_destroy` 使用 CAS 防止重复入队；`pending_native_destroy_count` 与无锁链表只承担通知，不发布新的可调用对象。
3. record 在 `try_recycle_record_on_owner_thread()` 中仍要求 `queued_for_native_destroy=false`、lease/pin/journal/ref queue 全部清零；延迟 drain 只延迟 recycle，不允许 generation 复用，因此没有 ABA 窗口。
4. 现有 `V8Runtime::drain_pending_jobs()` 在 owner safepoint 继续执行 native-destroy drain。外部句柄失效和 record recycle 的顺序不变。
5. 阈值以一页为上限控制：队列小于一页时只保留最多一页的待回收 record；超过一页时立即批量 drain。即使单次 parent destroy 超过阈值，单次操作结束后也会进入 drain，不会把无限增长交给 JS turn。

这些是源码和状态机推导。当前 speed release/test-probes 的 safety 与 session 诊断均通过，
parent/GC/identity 负向检查在 binding-plan 业务报告中通过；旧的封存源码哈希门禁仍因工作树
已有前轮改动而失败，不能把该门禁失败误报为 Runtime 语义失败。没有启动正式 benchmark，旧成绩
不继承给新 DLL。

## 五维成本模型

| 维度 | 影响 | 当前判断 |
| --- | --- | --- |
| 性能 | 少做大量空队列检查和小批次链表遍历；达到一页后仍批量 drain | 由调用图推导；净 ns 尚未实测 |
| 包体 | speed 增加一个阈值判断和一个 arena 入口；不新增表、缓存、ABI 或 wrapper | 未构建，字节数未验证；compact 不变 |
| 平台矩阵 | 只在 Windows V8 speed 编译启用；Android/小游戏不构建不验收 | Windows V8 成立；其他平台未验证 |
| 维护成本 | 增加 drain policy、pending-count probe 和一个边界回归；生命周期状态机不分叉 | 低于另造 identity/GC 协议；仍需维护阈值与长 turn 证据 |
| 正确性 | native-free/identity/ABA/recycle 顺序保持，仅改变回收时点 | 设计上安全；必须通过非计时正确性和长 turn 诊断 |

### Amdahl 上限

如果目标 workload 中“显式 free 后 eager drain”占总时间比例为 `f`，其中可合并的 drain 调度比例为 `r`，阈值判断及批量 drain 的新增成本为 `h`，则：

```text
S = 1 / (1 - f * r + h)
```

`f/r/h` 没有独立计时，不能用 parent-destroy 与 GodotJS 的总差额代填。当前唯一诚实结论是：该改动只可能改善包含大量显式 free 的 workload，对 method_call、data_pipeline 和 signal callback 没有直接收益。

## 方案边界与退出门

不实施以下路线：

- 删除 native-free 同步 identity erase；
- 让 record 在 pending queue 中仍可被 generation 复用；
- 把 Host state 或引擎状态镜像进 JS 堆；
- 复制 GodotJS 的裸 `Variant*` 容器 wrapper；
- 为 typed signal 增加只为 benchmark 服务的专用缓存；
- 修改 Godot 引擎、Host ABI、GC 协议或冻结平台构建。

本轮实施后的验收门：

1. 原有 Runtime 正确性、native-free boundary、identity delete、record reuse、turn pin、GC/ref 和 teardown 回归全部通过；
2. 非计时 parent-destroy 诊断中 `pending_native_destroy_count` 不超过一页阈值后持续可回收，最终为零；
3. compact 和 speed 的源/编译条件明确，speed DLL 的 provenance 与机器码可核对；
4. 不把旧 benchmark 成绩继承给新 DLL。正式 Windows V8 speed 对照必须另行单次授权。

当前第 1、2、3 项已由上述非计时证据满足；第 4 项仍保持未执行。`run-engine-object-host-arena-validation.cjs`
的独立入口因用户清理了其自定义 Host provenance 而在启动前失败，未把该失败当作本改动的行为失败，
也未重建 Host 或冻结平台。

## 参照实现补齐后的产品价值

如果 GodotJS 将来也加入相同的有界批量回收或 typed dispatch，GodotTSX 仍保留：TypeScript API 生成、可选 Windows speed/compact 构建、热重载事务、构建 provenance、生命周期诊断、公开 GDExtension 部署和跨平台 API 兼容层。性能局部优势不是唯一产品价值，也不能用它替代正确性与商业可维护性。

