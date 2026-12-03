# 公开 GDExtension 场景周转 turn-pin 容量回退成本模型

2026-11-11，Windows V8 speed，fresh attach 正式批次
`windows-v8-canonical-mechanisms-20261111T045306Z-217124`。

## 最终实现状态（2026-11-11）

本文件前面的容量分析记录了 d4a5 基线和两个已撤回候选。最终采用的减法已经完成编译和
完整非计时验证，正式 speed benchmark 尚未执行。

**实测。** 最终 test-probes 批次
`artifacts/windows-v8-public-gdextension/20261111-21/test-probes-full-nontiming-v2`
的 scene_churn 第 0 轮，在 `before_run` 到 `after_run` 区间内
`receiverTurnPinFallbackCount` 增量为 0，`receiverTurnPinCapacityBypassCount` 增量为
0，`receiverTurnPinCount` 保持 2。`nodeStateQueryCount` 仍未在计时体内增加。期间
`receiverTurnPinAcquireCount` 和 `receiverTurnPinReleaseCount` 各增加 2,560，说明
重复使用的短生命周期 receiver 完成了有界 pin 生命周期，未留下跨场景 turn pin。

**实测。** 最终 release 和 test-probes 的原 25 场景×40 轮完整非计时批次均通过。
release DLL 为 `51a3514ca7af9c5c50a1cf78238d02ad710e876cf24c8099360acd4e8596758c`，
test-probes DLL 为 `f25ba3bf06fda4e2f369b0ba6caf3524598171b131ee90b24b88483da65cf7cb`。
原正确性 1、2、3、4、6、8、9、10、11、12、13 项通过，binding-plan 原业务断言在
`20261111-20` 通过，官方 GDExtension Object Host arena 在最终 DLL 上通过。

**未验证假设。** 88.642 µs 的绝对差距和 scene upper bound 是否在正式计时中闭合，
仍不能由非计时计数推出。必须用新 DLL 做一次新的正式 speed benchmark 才能判断，d4a5
成绩不能继承。

## 1. 已确认的真实差异

**实测。** 当前正式 release 的 provenance 将 `directEngineCalls` 记录为 `false`。
因此 `V8TypedObjectArena::construct_typed_object` 中由
`JSBRADGE_DIRECT_GDEXTENSION_CALL` 包围的 generated direct constructor 分支没有执行。
前置 test-probes 的 `v8DirectConstructorDispatchCount` 为 `0`。fresh attach 已有代码
在这批 release 中没有成为实际构造入口，不能把正式场景结果写成该分支的收益证明。

**实测。** 当前 scene_churn 的计时体是每轮 512 个新 `Node3D`，每个对象依次执行
`addChild`、`getParent`、前 64 个 `connect`、`removeChild` 和 `free`。40 轮为
20,480 个新对象、40,960 个必需 Object 参数调用、20,480 个新生 Node journal
入队和取消，状态查询增量为 0。

**实测。** 同一份 test-probes 非计时回执中，单次 scene_churn round 的
`receiverTurnPinCount` 为 64，`receiverTurnPinFallbackCount` 增量为 64,197，
`receiverTurnPinCleanupScanCount` 和访问增量为 0，`nodeStateQueryCount` 增量为 0。
对应的 `object_create_free` round 没有持久 Node，`receiverTurnPinFallbackCount` 为
0，获得 10,000 次 pin、10,000 次 pin reuse。

**由实测推导。** scene_churn 的额外回退不是 Godot 的 SceneTree 操作本身造成的。
它来自同一 JS turn 内的持久 Node 占满了 Runtime 的 bounded turn-pin admission cache。
`prepareCommercialSceneChurn` 先创建并保留 256 个持久 Node。Runtime 当前
`JSBRADGE_RECEIVER_TURN_PIN_MAX` 为 64。进入计时体前，持久对象已经使 pin list 达到
上限。之后每个 add/remove 的对象参数仍须完整 pair resolver，pin admission 反复走
capacity fallback。

## 2. 实际调用链

### JsBradge

`new Node3D()` 进入现有 typed constructor。随后对象参数方法经过
`v8_required_object_native_method_call`、
`dispatch_v8_direct_typed_method_entry_impl`、
`try_v8_direct_required_object_method` 和
`resolve_v8_single_required_object_inputs`。pair resolver 已完成 receiver／argument
的 generation、record address 和 class proof。成功后仍会尝试把 receiver 与 Object
argument 放入同一个 intrusive turn-pin list。对象参数的 post-call 在 journal active
时只标脏并延迟状态收敛，不执行 Host state query。

### GodotJS

`new Node3D()` 走 `ClassDB::instantiate`、`Environment::bind_godot_object`，方法调用
走 GodotJS 的对象绑定和 `MethodBind::call`。它没有 JsBradge 的 record generation、
turn-pin list 或 Node-state journal admission 层。GodotJS 源码为
`.tools/godotjs-source/bridge/jsb_transpiler.h` 与
`.tools/godotjs-source/bridge/jsb_environment.cpp`。

## 3. 本轮安全减法

本轮删除的是 required-Object 和 generic signature 路由中把短生命周期 receiver 留在
整个 JS turn 的重复准入缓存步骤。容量上限仍为 64。把容量扩大到 512，以及每次回收
立即扫描失效链表的候选，均已在完整非计时批次中撤回。

1. generated required-Object 路由只做一次 canonical pair resolve。它不再尝试把
   receiver 或 Object argument 放进 turn-pin list，native 返回后仍执行原有 generation、
   native-free 和 Node journal 收敛。
2. generic signature 路由对每个 record 维护 owner-thread 的当前 turn reuse serial。
   第一次使用的 transient receiver 使用 callback-local invocation lease。相同 record
   在同一 turn 再次使用时才进入 bounded pin cache，turn 结束按原路径释放。这样
   scene_churn 的一次性 Node 不占缓存，而 binding-plan 的重复 `child.getParent()` 仍
   保留一次 pin/reuse 语义。
3. Object argument 的 callback 后释放保留，避免参数 record 在回调完成后继续占用缓存。

本轮没有把 fresh attach 接到当前 `construct_attached` ABI 路径。当前 formal provenance
仍为 `directEngineCalls=false`，fresh direct constructor 分支没有成为实际入口，不能把
它写成 DLL 的收益证明。

没有删除 pair resolver、receiver／argument generation 校验、invocation lease、
post-call journal、native-free callback、identity 撤销或 teardown。

## 4. 安全性证明

**线程。** turn-pin list 只由 arena owner thread 修改。finalization 和
`try_recycle_record_on_owner_thread` 已经要求 owner thread。本轮摘除在相同线程执行，
不增加锁和跨线程访问。

**ABA。** turn reuse serial 只决定是否值得进入重复准入缓存，不是 liveness 或 identity
证明。第一次使用依靠 invocation lease，重复使用仍先经过 record address、runtime
epoch、generation、class 和 native-free 检查。pin validity 只在本次 callback 的无 JS
窗口内使用。任何地址复用都必须使用新的 generation，旧 token 不能通过。

**回收。** 失效 pin 摘除后才进入原 `try_recycle_record_on_owner_thread`。仍活跃的
record 不会被摘除。journal、invocation lease、native destroy queue、identity map 和
Host binding 的回收条件保持原样。

**重入。** 第一次使用的 receiver 在 native call 全程由 invocation lease 保护。重复
receiver 在 native call 全程由 pin validity 保护。Object argument 在 callback 完成后才
释放。native→JS 重入期间仍使用原 lease／pin／generation 证明。

## 5. 成本模型

旧 d4a5 round 的 64,197 次 capacity fallback 已在最终路由中变为场景区间增量 0。
最终 scene round 仍执行 canonical receiver/argument resolve 和 journal 账本，删除的
是跨调用缓存保留与容量回退分支，不是 SceneTree 工作量。

本轮新增一个 64-bit turn serial 字段和一个 record reuse marker。它们只用于调度缓存，
不改变 GDExtension ABI、identity map、record generation 或固定 pin 容量。理论上限只能
从旧回退路径的执行步骤估计，不能把 88.642 µs 由汇总耗时反推为某个单独 helper 的
收益。正式收益仍需新 DLL 的独立 benchmark。

## 6. 平台、包体和维护

代码只改变 Windows V8 speed 的 bounded admission scheduling。compact 不启用该
speed 宏，Android、微信、抖音和其他平台不构建、不验收。没有 Godot 引擎、Host ABI、
SDK 或 GDExtension 接口变化。record 只增加一个当前 turn serial marker，包体增量为
每 record 8 字节加少量 owner-thread 分支。

维护点是 reuse serial、lease 和 pin 的边界顺序。未来版本需要复核 owner-thread
finalization、record recycle 时 marker 清零和 generation guard。若参照实现补齐同一
admission cache，JsBradge 仍保留公开 GDExtension 部署、类型化 API、诊断、构建和
热重载能力。

## 7. 验证顺序

最终版本已完成源码控制流、编译和非计时 probes，确认

- scene_churn 的 `receiverTurnPinFallbackCount` 和 `receiverTurnPinCapacityBypassCount`
  在计数区间内不增加
- 一次性 transient receiver 走 lease，重复 receiver 才进入 bounded pin
- `nodeStateQueryCount`、identity hit、native destroy、journal cancel 和 teardown
  与原合同保持
- object_create_free、parent destroy、explicit free、Ref/GC 和官方模板／编辑器
  正确性不变

正式 Windows V8 speed 仍需要新的单次授权，不能继承 d4a5 的 25 项结果。
