# 对象周转与 GodotJS 的逐步骤审查（2026-09-17）

本文是源码及既有二进制审计，不是新的目标架构或性能状态表。当前正式成绩与授权消耗状态仍以 `windows-v8-runtime-status.md` 第七十九节为准。本次未修改 Runtime、Host、引擎，未构建、运行 Runtime 或采样。

**范围补正（后续接线审查）：第五节的三步清理仅针对已登记 typed-signal 缓存的连接；正式 `scene_churn` 使用通用 `Object.connect`，不进入该登记路径。不得把第五节当成该场景销毁成本的来源。第九节取代此前把 Callable 事务复用列为场景周转优先优化项的建议。第八节的一次 recycle 重复删除已实施，验收见状态第八十一节。**

## 一、结论及不能推出的结论

**实测（源码与机器码核验）：** 当前生命周期实现中存在多层重复清理；信号生命周期操作还反复重建 Callable。这不是从 benchmark 差额反推的热点，而是可定位到函数、分支及最终 DLL 的执行步骤。

**由实测推导：** 下一项工作应是同一生命周期事务内的清理职责去重，保留既有安全协议；不应该再优化单个 Node 方法，不应该改引擎，也不应该为追分直接换成 GodotJS 的保活策略。

**未验证：** 这些步骤分别消耗多少纳秒、解释了多少正式差距、删除后能否整体追平，均没有独立证据。本文不把“确实执行了重复工作”写成“已解释全部性能差距”，也不把跨轮变慢归因于上一项空诊断调用删除。

## 二、比较的是相同业务事务，但保活合同不完全相同

**实测（源码）：** `object_create_free` 两边都是创建 Node3D、挂树、摘树、显式 free。`scene_churn` 的计时循环每轮有 40 个 cycle、每 cycle 512 个同类对象事务，并增加 parent identity 检查及前 64 个对象的 `tree_exited` 连接。256 个常驻节点的创建与最终清理在计时外。没有显式 GC 不等于没有自动 GC。

| 环节 | GodotTSX 当前路径 | 当前正式参照 GodotJS 路径 |
| --- | --- | --- |
| 创建及身份 | Runtime record、Host construct/attach、外部 identity map、V8 wrapper | ClassDB instantiate、ObjectDB/handle、instance binding、V8 wrapper |
| 新建非 Ref Node 保活 | JS-owned Node 按实际 attached 状态管理强弱引用，保留孤儿自动回收 | `external_rc` 初值 1，非 Ref 路径不减为 0，初始 Global 为强引用 |
| 挂树/摘树后 | Object 实参 token 走 Node 状态核对；speed receiver 自身只核对存活，不再做每调用 ownership query | 本次检查的普通绑定路径没有同构的 Host Node 状态投影 |
| 显式 free | 校验、信号断连事务、先失效、Host destroy、销毁确认/取消恢复、清理及 record 回收 | receiver 转换后 `Object::callp("free")`，由引擎析构及 binding callback 收尾 |

出处：`tools/windows-v8-benchmark-core/{godottsx,godotjs}-runner.cjs` 的对象场景；`tools/windows-v8-canonical-commercial/workload-runtime-source.cjs:164`；GodotTSX `v8_typed_object_arena.cpp:3220`；参照 `.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_environment.cpp:812`、`jsb_transpiler.h` constructor、`jsb_object_bindings.cpp:268`。参照是正式宿主所用的本地版本，不把结论外推为所有上游版本。

**由实测推导：** GodotTSX 多承担了 Runtime/Host 分离下的失效及回收协调，而且非 Ref Node 的保活策略不同；这些职责解释了为什么不能照抄几条 free 调用就获得语义等价实现。反过来，这些职责并不要求同一事务重复删除索引，也不证明当前实现已经最优。

**实测（接线）：** generated native spec 的 Node 方法 3003/3004 分别对应 `add_child`/`remove_child`，签名均含一个 Object 实参；V8 generated entry 连接 `v8_signature_native_method_call`。该入口将 Object snapshot 放入 `refresh_tokens`，调用后进入 `refresh_v8_typed_node_tokens_after_native_call`，Object 实参分支进入 `refresh_js_owned_node_state`。对于仍存活的 JS-owned Node，最终调用 Host `query_binding_state` 并按变化更新投影。两次成功操作因此各有一次这种查询的源码可达路径；这是源码推导，不是本轮新采集的动态计数。

出处：`generated/godot_native_method_plans.cpp:2357,45851`、`generated/godot_v8_native_method_entries.inc` 的 3003/3004；`v8_typed_bindings.cpp:3953,7469`；`v8_typed_object_arena.cpp:1956,2004`。不能再沿用“每个零参数 Node 方法都 query”这个旧解释。

## 三、确定问题一：同一 record 的索引撤销被重复执行

**实测（源码）：** 在成功销毁、同步 native-free 确认、没有 lease/队列阻止立即回收的路径上：

1. `accept_engine_object_host_native_free` 先置 binding inactive，再按 pointer/runtime/generation 删除 identity，之后才发布 direct-release confirmed。
2. raw destroy 看到 confirmed 后调用 `detach_engine_object_host_binding`；inactive 分支再次调用 identity erase。
3. 随后的 recycle 再调用 detach；同一 inactive 分支再次 erase。
4. recycle 在 detach 成功之后又显式调用一次 erase，随后才将 key/绑定 generation 归零。

`erase_engine_identity_record` 对仍非零的 key/runtime/generation 加同一 mutex 并查 map；第 2–4 次不是“函数快速返回而不查表”。匹配已被删除时它们不再删除元素，但仍执行加锁及查找。这里的四次是上述控制流的源码计数，不是无条件声称所有销毁分支都执行四次。

出处：`v8_typed_object_arena.cpp:2384,4310,4467,4913`。最终 DLL 中 raw destroy、detach、recycle 的非重定位函数字节与原 COFF 完整匹配；recycle 的 detach 调用后仍保留独立 erase 调用。未把 detach 两个互斥分支的静态引用数相加当作动态次数。

**由实测推导（已具备局部证明）：** recycle 内紧接成功 detach 的那一次 erase 重复了 helper 自己保证执行的 erase；两者之间没有用户回调，也没有 generation 推进。保留第一轮撤销的锁和 generation 比较，删除这一次重复调用不需要新缓存或无锁 map。

**未验证（更大的去重范围）：** 将正常销毁的四次统一为一次，需要完整覆盖同步确认、异步销毁、未确认、取消析构、deferred retire、shutdown 的调用者。不能仅凭 binding inactive 位推断所有路径的 identity 都已撤销；不能取消 native-free 返回 Host 前的同步失效。尚未实现该整体去重。

## 四、确定问题二：记录回收与重新分配重复初始化原子字段

**实测（源码及最终机器码）：** `allocate_in_valid_context` 对 5 个字段执行默认内存序的原子 store；recycle 对同样 5 个字段及 3 个 Ref 队列字段执行默认序 store。当前 x64 产物分别生成 5 条和 8 条内存 `xchg`。在回收成功后再次分配的路径上，两组共 13 条；这不是整个对象事务全部原子操作的计数。

重复的 5 个字段：`pending_gc_next`、`pending_native_destroy_next`、`queued_for_gc_release`、`queued_for_native_destroy`、`native_destroyed`。回收另有 `pending_ref_transition_next`、`queued_for_ref_transition`、`ref_transition_published`。

**未验证：** 尚未证明这些字段在所有复用入口都处于无并发 producer 的私有阶段，因此不能仅凭“owner thread 执行”就改成 relaxed 或删除初始化。队列 pin、在途 Host callback、weak callback、Ref 通知与 epoch/generation 发布顺序必须分别证明。本文没有做内存序降级，也不把 13 条指令兑换成纳秒收益。

## 五、确定问题三：信号清理反复构造同身份 Callable

**实测（源码；仅指已登记 typed-signal 缓存的连接）：** 对一条仍连接的函数回调，成功的 pre-disconnect 事务执行 QUERY_CONNECTED → DISCONNECT → QUERY_CONNECTED。每次均经 lifecycle hook 新建 `V8JsFunctionCallable`，内部另建 shared state、设置 context/function Global、在全局 mutex 下登记 weak state；临时对象结束时执行自身清理。不是只传一个已有回调标识。通用 `Object.connect` 创建的连接不因此自动登记此缓存。

出处：`v8_typed_object_arena.cpp:3756,3920,3986`；`v8_typed_bindings.cpp:1295,1546,1597`。事务、dispatch 两个函数已与正式 DLL 匹配。无连接对象早返回，不能用这一项解释不连接信号的整个 `object_create_free` 场景。

**实测（Godot 语义）：** Godot `Object::~Object` 本来就清理出入信号，再移除 ObjectDB，最后执行 instance-binding free callback。但更早的 PREDELETE 可以取消销毁；Node PREDELETE 可以摘树并递归销毁子节点。GodotTSX 当前在这之前断连，并在取消后恢复连接，且测试明确要求这一顺序。因此“引擎反正会断连”不足以证明整段事务可删除。

出处：`.tools/godot-4.6.2-src/core/object/object.cpp:273,2420`；`scene/main/node.cpp:276`；`tests/v8-single-validation-free-regression.cjs` 与 `tests/godot-typed-signal-native-cache-regression.cjs`。

**由实测推导：** 应保留查询/断连/验证/回滚合同，优先审查能否在事务内一次准备 Callable 并复用，而不是把三次检查一并删掉。事务局部持有延长 callable owner 的生命期，可能影响最后一个引用释放时机，必须在设计时覆盖取消、释放通知和同步重入，不能擅自改成长期连接缓存。

## 六、下一项工作的边界与成本模型

**工程决策：** 先完成公共 record 退役路径的去重证明与实现设计；信号事务内准备复用单独列为第二项，原子内存序降级不进入首项实现。保留现有 architecture、compact/speed、Host ABI、pointer map、自动回收及回调协议。此顺序以安全证明是否完整为依据，不声称是按已测热点排名。

| 必答约束 | 首项公共退役去重的要求 |
| --- | --- |
| 删除完整步骤 | 删除已经完成索引撤销后的重复 mutex/find 调用，不仅缩短函数名或移动分支；失败路径仍执行必要撤销 |
| 通用性 | 按生命周期状态和调用者前置条件处理，不能按 Node3D、benchmark 场景或方法 ID 开分支 |
| 线程/ABA/回收 | 第一撤销保留 pointer/runtime/generation 比较和锁；Host 回调同步失效不变；lease/队列阻止复用不变；cancel_free 不进入不可逆回收 |
| 包体 | 不新增模板 API 家族、缓存、record 字段或 ABI；预期仅代码删减，实际 DLL 增量必须构建后核对，不能承诺精确 bytes |
| 四平台 | Windows V8 可做当前实现验证；Android V8 仅可说生命周期原则相通，ARM64 代码与性能未验证；微信/抖音不得假定使用此 V8/Host 路径，冻结不构建，不能继承收益 |
| 维护成本 | 用一个明确的成功后置条件约束清理 helper，减少调用者兜底重复；不能新增与原状态机并行的 published/erased 标志体系 |
| Amdahl | 被删除部分占比 p 未测；即使该部分完全消除，上限也是 1/(1-p)，目前不能填入数值，不能由 1.3539/1.5207 反推 p |
| 对手补齐后价值 | 不依赖对手永远慢；自动孤儿回收、可诊断的 Runtime 会话/销毁边界、可选体积配置及构建交付是产品要求，不代表这些商业能力现已全部验收 |

首项设计必须列出所有 detach/recycle 调用者及其成功/失败后置条件，再补非计时回归证明调用次数减少且保留 identity/ABA、cancel_free、异步销毁、Ref/GC、重入与 shutdown 行为。之后核对最终机器码。**正式性能只能在新的明确单次授权后执行；非计时正确性通过不等于性能追平。**

## 七、证据与工具边界

当前核对 DLL：`7bd7e3160aa1d07ad442380a07f68d51e7028b276a2641f581b2f9aa80e915f8`。COFF 报告：`.generated-checks/v8-scalar-boundary-audit/objects-1789610713501/report.json`，SHA `58490711b39a98ed31bb918e25f7c79853db5ea3504d5ae17c47423573694598`。

最终链接证明：`.generated-checks/v8-scalar-boundary-audit/linked-lifecycle-proof-1789611113178.json`，SHA `5ba43bb1f0a819bec2714b4d780ff36b478aeb3111054fb1c91164b09f2dda34`。六个函数均做完整非重定位字节唯一匹配，不是短前缀搜索。该工具首次因未支持 raw destroy 的 TLS SECREL 重定位而拒绝；核对本机 Windows SDK `winnt.h` 中 32-bit SECREL 定义后补齐掩码，再通过。这是离线证据工具修正，不是 Runtime 测试失败或重跑 benchmark。

新增离线校验脚本 `verify-lifecycle-linked-code.cjs`；扩展原 COFF 脚本的 `--lifecycle` 选项。所有现有正式样本与产物保持原样。机器码匹配证明步骤保留在最终产物中，不证明其动态时间占比。

## 八、首项实施设计：recycle 不重复执行 detach 的成功后置条件

本节在修改 Runtime 之前补充。此次只删除 recycle 内紧随成功 detach 的显式 erase，不把第三区域的四次一次性改为一次，不动信号或原子内存序。

**实测（调用者核对）：** detach 的八个源码调用点分布在 teardown、分配失败回滚、raw destroy、deferred retire、finalize release（三处）和 recycle。其它调用点及各自兜底 erase 全部保留。helper 的两个成功出口都先调用 erase；active 分支还必须先得到 Host detach 的 OK 并发布 inactive。null/Host 缺失/key 无效/Host 失败均返回 false。recycle 遇 false 立即返回，不能推进 generation 或放入 free list。

**由实测推导（此次安全证明）：** recycle 在 helper 成功返回到旧显式 erase 之间没有回调、重新发布或 key/generation 改写；删掉后者不改变首次撤销的锁和三元匹配。其它线程 native-free 只会撤销/入队，不会重新发布同一 record；发布调用在 allocation/constructor，必须在 owner-thread 的 free-list 复用之后，不能发生在这两行之间。即使同一原生地址已出现不同 generation 的 entry，helper 原有匹配也不会删除它，第二次原有匹配同样无权删除。lease 和三条队列 guard、generation 推进、receiver tombstone、native-free 同步通知、取消销毁和 shutdown 分支均保持原样。

**成本模型：** 成功 recycle 少一次完整加锁/查表函数调用，不引入新字段/缓存/ABI/方法特化。失败 recycle 不变。所有调用者复用同一后置条件，维护成本是锁定两个成功出口和 recycle 顺序的回归断言。五维及 Amdahl 限制沿用第六节，p 仍未知；只有 Windows V8 speed 产物计划重建和非计时验证，其它模式不得继承验证结论。

**验收计划：** 先加静态回归，让旧实现因 recycle 重复 erase 失败；实施后检查成功/失败出口及原有 arena/free/lease 回归。重建 speed release/probes，检查 recycle 对独立 erase 的引用从 1 降为 0、detach 和同步 native-free 等安全函数不变，再运行既有非计时正确性。任何正式 benchmark 都不在本项授权内。

## 九、正式 scene_churn 信号入口补正与实际差异

### 9.1 排除没有命中的清理路径

**实测（归档输入及源码）：** 最新正式 run 五份 GodotTSX 入口均调用 `node.connect("tree_exited", state.signalCallback)`；五份 GodotJS 入口均调用 `node.connect("tree_exited", state.signalCallable)`。十份入口 SHA 均与各自 provenance 一致。不是由当前生成器内容推测历史实际负载。

GodotTSX 的注册表明确区分：

| JS 入口 | 注册内容 | 连接登记 |
| --- | --- | --- |
| `connect(signal, fn, flags)` | Object method 215627；native signature 为 StringName/Callable/int | 通用函数转 Callable；不调用 `remember_v8_direct_signal_connection` |
| `connectTreeExited(fn)` | Node typed-signal 5001 | 调用 `remember_v8_direct_signal_connection` |
| `isTreeExitedConnected(fn)` | 同一 typed-signal query | 成功查询时可以登记同一缓存 |

`remember_signal_connection` 是 arena 源码中唯一将 `record->has_signal_connections` 置 true 的入口；`begin_signal_disconnect_transaction_for_record` 在该位 false 时直接返回。scene_churn 循环创建的是新节点，没有另行调用上述 typed-signal connector/query。因此，**由源码与归档输入推导，该场景新节点的 generic connect 不触发第五节 pre-disconnect 事务**。共享 root 在其它场景的 typed-signal 登记不能转移到这些新节点。

本次检查的 bindings、generated method/signal 注册、native signature entry 三个源码文件哈希与正式 DLL provenance 输入完全一致；arena 上一轮只删除了 recycle 中一次 erase，没有更改这里的信号接线。

### 9.2 真正落在负载上的转换工作差异

**实测（归档及源码）：** GodotJS 在准备阶段执行一次 `Callable.create(state.signalCallback)`；计时循环传入这个已有 Callable。其 `TypeConvert::js_to_gd_var` 对 Callable wrapper 读取内部 Variant，并非每次重新包装 JS 函数。

GodotTSX 此循环传原始 JS function。native signature 的 Callable 参数走 compatibility snapshot、encoded-value 转换，最终 `v8_value_to_variant_with_context` 的 Function 分支调用 `make_v8_function_callable`，每次新建 `V8JsFunctionCallable`。该构造包含 shared state、context/function Global 和全局 weak-state 登记，未传 typed-signal owner；当前销毁由原生连接持有的 Callable 生命周期及引擎析构处理，而不是第五节的 owner/cache 事务。

**实测（源码）：** 此函数输入还先经过通用对象转换的 builtin tag/结构探测，之后才到 Function 分支；不能把期望类型已经是 Callable，误写成当前已有专用 Function 快路。函数属性、Proxy/getter 及异常顺序存在可观察性，任何前移 Function 判定的实现必须先明确兼容合同，不能直接跳过这些行为。

**由实测推导：** 双方本场景在“函数适配为 Callable”的准备摊销上确有差异；这是计时区内工作量的确定差异，不是对 1.5207 的完整解释，也不是判定原正式合同无效。每个 cycle 仅 64/512 个新节点连接信号；不能把这项成本算到所有节点，更不能拿它解释无信号的 object_create_free。

### 9.3 复用建议的处理

**工程决策：** 暂不实施 typed-signal 事务 Callable 复用，因为它没有命中当前优先解决的 scene_churn 新节点路径。原有事务重复准备仍是可独立审查的通用问题，但不能假借此场景证明优化价值。

**由源码推导的成本限制：** 整批预建 Callable 会让多条连接的临时 shared state/V8 Global 同时存活，峰值从单条临时量变为按连接数增长。只有相邻操作局部复用能避免该峰值，但仍需证明 `owner_count/owner_generation`、最后引用释放通知和回滚时序；本轮没有实现，也没有宣称其语义已验证。

**验证缺口：** 现有 session fixture 的取消销毁连接是 `owner.connect("lifetime_probe", callback)`，也走 generic 路线。它验证了取消销毁后 generic 连接仍可用，不能单独证明 typed-signal pre-disconnect/rollback 被执行。此前相关源码断言仍有效，但不能将这个动态夹具描述成覆盖两条路线。

**下一步范围：** 后续只对当前命中的通用 JS Function→Callable 转换及参照的 Callable 持有/释放链做完整对照，先判断能在原 API 和自动生命周期合同下删除哪些步骤。不能为了成绩改成让业务手工管理 native Callable、改正式 workload、增加未经审查的长期缓存，或再用无关路线的正确性夹具证明命中。各步骤纳秒占比、可安全删除范围及改后性能均未验证。

证据：`.generated-checks/v8-scalar-boundary-audit/scene-signal-route-1789618251894.json`，SHA `ab0851b801e5fbe542440e2f7ec34a8dde70ce3d5404d54592f434ac87667e2b`。生成工具 `audit-scene-signal-route.cjs` 只读取十个归档入口及源码，不执行 Runtime、不采样。原正式证据未改动。

## 十、对象参数生命周期差异的源码闭环

本节回答此前一直被混在一起的两个问题：GodotJS 是否也做对象存活校验，以及为什么 GodotTSX 的对象周转路径仍然多出一段 Host 工作。结论来自双方实际消费的源码和已归档 workload，不是从总耗时反推。

### 10.1 命中的共同路径

**实测（源码及生成签名）：** Node 的 `add_child`/`remove_child` 分别是 generated method id 3003/3004，两个方法都带一个 Object 参数。当前 speed 路径的真实接线是：

```text
GodotTSX: root.addChild(child)
  -> generated direct callback
  -> snapshot receiver/child token
  -> native thunk/plan
  -> refresh receiver (lease/generation proof only)
  -> refresh child token
  -> query_and_apply_js_owned_node_state_in_valid_context
  -> Host query_binding_state
  -> state changed时更新 attached/引用投影
```

`refresh_v8_typed_node_tokens_after_native_call` 对零 Object 参数只做 receiver 的 lease/generation 校验；不会把“每个零参数 Node 方法都 query”当成当前事实。只有本次调用携带的非 receiver Object token 才进入 `refresh_js_owned_node_state`，对仍有效的 JS-owned Node 调用 Host `query_binding_state`。因此 `object_create_free` 的挂树和摘树各有一条源码可达的参数侧查询路径；`scene_churn` 的同类挂树/摘树也命中这条路径。这里的“两次”是每个事务的静态可达次数，不是本轮新采集的动态计数。

**实测（GodotJS 源码）：** 同一事务走：

```text
GodotJS: root.add_child(child)
  -> _godot_object_method
  -> TypeConvert::js_to_gd_obj(receiver)
  -> TypeConvert::js_to_gd_var(child)
  -> MethodBind::call
  -> return conversion
```

`js_to_gd_obj` 通过 GodotJS 的 ObjectDB/绑定句柄确认对象，参数转换得到引擎对象指针；本次检查的普通绑定路径没有对应的 Runtime Host `query_binding_state` 或 JS-owned Node attached 投影。GodotJS 不是“完全不校验生命周期”，而是把校验和保活放在引擎 ObjectDB、binding handle 及 V8 `Global<Object>` 合同里，不维护 GodotTSX 这层显式的 Host 状态投影。

### 10.2 为什么两条路线不同

**由实测推导：** 这不是任意选择的两种写法。GodotTSX 的合同同时要求：Runtime 独立于 Host 管理 pointer/generation/lease，JS-owned Node 能按引擎 attached 状态在强/弱引用之间切换，并在 native 调用可能重入或改变树关系后收敛该状态。因此对象参数在调用后必须重新向 Host 询问，才能证明弱引用和孤儿自动回收仍与引擎状态一致。

GodotJS 采用的是引擎对象直接绑定：V8 wrapper 由 ObjectDB/instance binding 持有，普通方法直接交给 MethodBind；本次源码没有一条同构的“Host 查询后再投影”协议。它的路径更短，但依赖引擎对象表和绑定回调作为唯一权威。把 GodotJS 的少一步误写成“它没有生命周期安全”是错误的；把 GodotTSX 的多一步误写成“实现失误”也没有源码依据。

### 10.3 对性能差距能确定到什么程度

**由实测推导：** 这是目前第一个同时满足“命中正式共同负载”和“能在双方调用图中逐步对齐”的结构性差异。它能解释为什么对象创建/销毁及场景周转比零参数普通调用更容易落后；它不能单独解释 `object_create_free`、`scene_churn` 的全部几何差距，也不能把 Host 查询成本换算成纳秒。Generic Function→Callable 的每次转换、显式 create/free/record 退役和引擎对象绑定差异仍是同一事务中的其它已确认差异。

**未验证：** 不能安全地把这条查询直接删除：`add_child`/`remove_child` 恰好会改变 child 的 attached 状态，跳过查询可能使自动回收投影错误。也不能按方法 ID 对这两个 API 做特调；若要减少成本，必须先设计一个通用、可证明的“native 调用报告对象所有权转移/状态”的协议，覆盖同步重入、ABA/generation、Host 失败、取消销毁、GC/弱回调及线程归属，再比较其包体和维护成本。当前没有为该协议改 Runtime，也没有宣称它已实现或有性能收益。

### 10.4 下一步边界

下一步不是再猜一个缓存或照抄 GodotJS，而是完成一份通用状态转移协议设计：明确哪些 native 方法可以由 Host 在同一次调用结果中返回受影响对象的最终 binding state，哪些情况仍必须独立 query；证明报告丢失、重复、过期时的安全退回路径；然后只做非计时静态/正确性验证。只有该协议的删除步骤、线程/ABA/回收安全、包体、四平台适用性、维护成本和 Amdahl 上限都写清楚，才有资格进入 Runtime 修改评审。正式 benchmark 仍需新的单次授权。

### 10.5 现有 ABI 对“顺手带回状态”的硬约束

**实测（当前 Host ABI）：** `GodotTSXEngineTypedHostV1::call_raw_ptrcall` 只有 `(method, object, arguments, return_value)` 四个参数，返回值仅是 `uint8_t` 成功/失败；`engine_typed_host.cpp` 内部直接执行 `MethodBind::ptrcall`，没有绑定状态报告槽。Runtime 的 `godottsx_invoke_prepared_native_method` 在 ptrcall 返回后也只得到成功布尔值，然后由 V8 层单独调用 `refresh_v8_typed_node_snapshots_after_native_call`。因此当前协议没有一个可以免费复用的“调用结果已包含 Node 最终状态”的隐藏通道。

**由实测推导：** 想把参数侧 query 安全地变成一次调用内的报告，只有三类路线：

1. 扩展 Host/engine ABI，让 `call_raw_ptrcall` 返回受影响对象的最终 `GodotTSXObjectBindingStateV1`（需要同步修改 Host、Runtime、ABI 版本/准入和所有构建产物）；
2. 在 Host/引擎增加 Node 树变更通知并由 Runtime 消费（改变引擎回调协议和线程/重入合同）；
3. 依赖生成器对每个有副作用的方法声明状态转移并在 Runtime 里乐观更新（必须处理 Godot 方法失败、内部重入、跨对象副作用和未知扩展类）。

这三项都不是当前 Runtime 内的一行删减：前两项违反本阶段“不改 Host/引擎/GC 协议”的边界，第三项会把通用生命周期安全降级为逐 API 语义白名单，也不能覆盖用户扩展方法。故在现有 ABI 和正确性合同下，参数侧 query 不是可以凭猜测删除的冗余；当前可实施的减法应继续寻找不依赖状态观测的重复工作（例如已证明的 recycle 重复 erase），而不是硬改这一步。

**未验证：** 尚未实现或评估任何 ABI 扩展；也没有把“未来可扩展”写成当前性能收益。若以后用户明确改变 Host/ABI 边界，必须先单独立项做版本兼容、报告丢失/重复、ABA/generation、线程和四平台构建矩阵设计，再进行非计时验证。

## 十一、通用 Function→Callable 的可实施设计边界

### 11.1 参照实现与当前缺口

**实测（GodotJS 源码及正式负载）：** GodotJS 的 `Environment::get_cached_function` 以 V8 弱引用为键；命中时只给对应 `TStrongRef` 增加引用计数，未命中才创建一个强 `Global<Function>` 并插入 `function_bank_`。`JSCallable` 每个连接仍是一个 Godot `CallableCustom`，但在 `Callable` 销毁时只释放该 callback id 的一份引用。正式 `scene_churn` 在计时外执行一次 `Callable.create(state.signalCallback)`，循环内传入同一 Callable。

**实测（GodotTSX 源码）：** Runtime 已在 JS Function 上写入稳定 identity token（arena 的 V8 Private），但 `make_v8_function_callable` 每次都 `memnew(V8JsFunctionCallable)`，构造新的 `shared_ptr<V8FunctionCallableState>`、context/function `Global`，并在全局 mutex 下登记 weak state；generic `connect` 的原始 Function 转换在计时循环内发生。现有 token 因而只保证比较/断连身份，没有承担 Callable 准备复用。

### 11.2 设计（只覆盖 generic Function→Callable）

**工程提案（尚未实现）：** 在每个 `V8TypedObjectArena` 内增加“函数 token → `weak_ptr<V8FunctionCallableState>`”的弱缓存，仅对 `signal_owner == nullptr` 的 generic Function→Callable 转换启用。命中时创建一个新的轻量 `V8JsFunctionCallable` wrapper，共享已有 state；未命中时按当前路径创建 state 并以弱引用写入缓存。typed-signal 路径带有独立 `V8DirectSignalCallableOwner`，继续走现有构造，不能借 generic 缓存复用 owner。

这不是对象 pointer map 的第四种 identity cache：不改变对象 identity、Host binding、GC 或 Node ownership，只复用同一 JS Function 已经被 Callable 持有期间的 V8 context/function Global。缓存本身不持有强 `shared_ptr`；最后一个 Callable wrapper 释放后，state 清理 V8 Global，缓存条目自然失效并由 owner-thread prune。

### 11.3 必须先证明的生命周期条件

1. `V8JsFunctionCallable` 析构不能再无条件 invalidate 共享 state；只有最后一个 wrapper 释放时才清理 state。任何 engine `Callable` copy 都必须保持现有 `CallableCustom` 引用语义。
2. cache key 至少包含 arena/registry 语境和 function identity token；arena teardown 先使所有 state 无效，再清空弱缓存，禁止旧 runtime 的 token 进入新 arena。
3. 缓存不得强持有 V8 Function；当连接断开且没有其它 Callable 时，V8 Function 必须可以按原合同回收。反向验证需覆盖“JS 仍有函数、native 连接已断”“JS 函数只被 native 连接持有”“GC/弱回调与 runtime teardown 同时发生”。
4. generic `Callable` 的 `CallableCustom` 仍须按连接独立创建，避免把对象连接、target、flags 或未来扩展 owner 误共享；只共享 function execution state。
5. 任何 state 失效、registry close、跨线程析构或同步重入失败，都必须回退到现有 invalid/deferred-cleanup 路径，不能复活已失效的 Function Global。

### 11.4 五维成本模型与验收顺序

| 维度 | 约束 |
| --- | --- |
| 删除的完整步骤 | 重复创建 shared state、重复建立两份 V8 Global、重复向全局 weak-state 列表登记；不删除 `CallableCustom` 连接对象或清理路径 |
| 通用性 | 按 Function identity/arena 生命周期工作，适用于所有 generic Callable 参数，不按 `connect`、Node3D 或 benchmark 方法号分支 |
| 线程/ABA/回收 | owner-thread map；token 单调且绑定 runtime arena；缓存弱持有；最后 wrapper 才 invalidate；旧 state/新 state 不混用 |
| 包体 | 增加一个按 arena 的弱缓存和共享 state 构造/释放分支；不改 Host ABI、不新增对象 record 字段。实际 DLL/内存增量必须构建后核对 |
| 平台 | Windows V8 可验证；Android V8 只可在未来独立构建/验收后继承；微信/抖音/其它冻结平台不继承；非 V8 实现需另行适配 |
| 维护成本 | 需要维护 callable cache、state invalidation、teardown、GC/跨线程回归；不能复用对象 identity 状态机 |
| Amdahl 上限 | 只作用于 generic Function→Callable 准备部分；该部分没有独立计时值，不能由 `scene_churn` 总比值反推上限 |
| 参照实现补齐后价值 | 仍保留 GodotTSX 的 typed direct method/属性路由、可诊断 Runtime/Host 边界、可选包体模式与长期稳定性；不能把缓存设计写成已追平 GodotJS |

**验收顺序（未执行）：** 先增加非计时 state-sharing/invalidating 回归：同一 Function 生成多个 generic Callable、逐个断开、最后断开、GC 后再次转换、registry teardown、跨线程 deferred cleanup；再做静态/COFF 检查确认 Host/Node/identity 路径不变；最后若用户重新授权，才用同一 Windows V8 speed 合同正式采样。没有这些证明，不实施该缓存。

证据入口：`generated/godot_native_method_plans.cpp:2357,45851`；`v8_typed_bindings.cpp:3953,7469`；`v8_typed_object_arena.cpp:1943-2004`；GodotJS `.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_object_bindings.cpp`、`jsb_transpiler.h`、`jsb_environment.cpp:812`；正式 workload `tools/windows-v8-benchmark-core/godottsx-runner.cjs` 与 `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs`。本节只读源码和归档输入，不执行 Runtime、不采样。

## 十二、2026-09-20 Function→Callable 共享状态已实施并完成非计时闭环

**实测（源码实施）：** 第十一节的“仅 generic、暂不实现”提案已被当前命中链路修正并实施为统一的 Function→Callable 弱状态缓存。缓存键包含 V8 isolate、Context、typed binding registry 与 Function identity token；值是 weak state，不强持有 JS Function。每个 `V8JsFunctionCallable` 仍是独立的 `CallableCustom`，因此每条连接继续拥有自己的 `signal_owner`、signal 返回值丢弃策略和断开/释放通知；共享的只有 `Context/Function Global` 与执行状态。`active_wrapper_count` 独立于 `shared_ptr` 计数，只有最后一个 wrapper 释放时才执行 owner-thread invalidate；跨线程最后释放仍进入原有 deferred cleanup。Runtime/Host ABI、Object identity map、Node attached 投影、GC 协议均未修改。

**实测（行为验证）：** 新增了先红后绿的 `tests/v8-function-callable-state-cache-regression.cjs`；Windows V8 speed test-probes DLL `65a3b5adfe13f9948b7b171678c0501be5d424dd60bd55b9134aba4a7ba5f784` 在真实自定义 Godot arena fixture 中返回：

| 检查 | 结果 |
| --- | --- |
| 同一 JS Function 的两个不同 signal-owner 共享执行 state | `true` |
| 释放一个 wrapper 后另一个仍可调用 | `true` |
| 释放最后一个 wrapper 后 Context/Function/registry 清理一次 | `true` |
| 既有 dispose、foreign-context、signal 返回值及 Object Host arena 回归 | `true` |

该验证由 `run_v8_runtime_function_callable_dispose_probe` 返回字段
`sharedFunctionStateReused`、`sharedFunctionStateSurvivesOneWrapper`、
`sharedFunctionStateCleansAfterLastWrapper`，并由 `run-engine-object-host-arena-validation.cjs --binding-profile=speed` 实际加载；退出码为 0，未计时、未采样 benchmark。

**实测（构建）：** 当前 speed release DLL 为 `d0eac09da4ee1ab7f45066877275a3473fb024ec15d98a14dac89a247a7f13c0`（69,700,096 bytes），sourceFingerprint `e5713056726d249cd814cf1e0313d1a68f9406ec6bdfdb5c95851a36ec83dcd0`；test-probes 为上述 SHA（70,135,808 bytes），两者均为 Windows V8 speed、engine-object-host-v1。包体变化只在 Windows V8 产物中实测；compact、Android、微信/抖音冻结平台没有构建或验收，不能继承本结论。

**由实测源码推导（命中边界）：** 正式 `scene_churn` 的 GodotTSX 入口传原始 Function 给 generic `Object.connect`，GodotJS 在计时外复用一次 `Callable`；因此缓存位于双方同一条实际 Function→Callable 转换入口上。但该场景每次只为当前新节点建立一个 transient wrapper，随后立即 `free()` 节点并释放连接；源码不能证明跨 cycle 存在同时存活的第二个 wrapper，当前也没有运行时命中计数。因此不能把“缓存位于差异入口”写成“正式 scene_churn 已命中缓存”，更不能把它写成性能收益。它不会删除 `add_child/remove_child` 的对象状态 query，也不会减少 Node free/Host 生命周期步骤；正式 benchmark 仍需新的单次授权。

**未验证：** 当前尚无新正式计时，缓存的实际命中率、独立耗时占比、scene_churn/object_create_free 的比值变化及长期会话收益均未验证。后续只有在新的单次 Windows V8 speed 授权后，才可以用当前 DLL 做一轮完整正式样本；不得把旧 DLL 成绩继承给本产物。

## 十三、GodotJS Callable 持有链与 GodotTSX 当前 ABI 的最终边界

### 13.1 已闭合的路线差异

**实测（GodotJS 源码）：** `Callable.create(fn)` 不是 Godot 原生 `Callable.create(variant, method)` 的普通调用。在 GodotJS 注入层，它被替换为 `godot-jsb.callable`；该 helper 先把 JS Function 放入 `Environment::function_refs_`/`function_bank_` 的弱键+强引用表，再分配一个 `JSCallable`。返回给 JS 的是一个持有 `Variant::CALLABLE` 的持久 primitive wrapper。正式 `scene_churn` 在计时外建立一次该 wrapper，循环中只复制其中的 Variant Callable。

**实测（GodotTSX 当前路径）：** stock `CallableVariant.create` 仍只发出 Godot builtin 的 `(variant, method)` 调用；generic `Object.connect(signal, fn)` 中的 `fn` 每次进入 `v8_value_to_variant_with_context` 的 Function 分支，创建一个新的 `V8JsFunctionCallable`/`CallableCustom`。第十二节实施的弱状态缓存只共享 V8 `Context/Function Global`，不共享 engine-owned `CallableCustom`；因为当前 Godot-cpp GDExtension ABI 不暴露 engine 的 `CallableCustom` 引用计数和“最后一份 Callable 已释放”通知。

**实测（ABI 所有权）：** Godot 引擎内部 `CallableCustom` 的 intrusive refcount 是私有成员；GodotTSX 实际通过 godot-cpp 的 `callable_custom_create2` 和 `free_func` 交给引擎管理。Runtime 若按裸 `CallableCustom*` 建表，会在最后一份引擎副本释放时遇到 use-after-free/ABA；若表里强持有一个 `Callable`，则没有安全的最后副本通知，会把 Function 和 Callable 连接长期保留到 registry teardown。故“把当前 weak state cache 改成裸 CallableCustom cache”不是通用优化，而是不安全的所有权改写。

### 13.2 可实施的产品 API（只先做单函数形式）

**工程决策（设计，不是性能结论）：** 增加一个 Windows V8 可选的 `Callable.create(fn)` 单函数形式。它由 Runtime 一次创建 `V8JsFunctionCallable`，立即把 `Variant::CALLABLE` 放入现有 native Variant wrapper；之后 JS 侧传入的是持久 wrapper，generic `connect` 只复制 `Variant::CALLABLE`，不再在每次连接点重新执行 Function→Callable 适配。原有 `Callable.create(variant, method)` 语义保持不变；两个参数的 `self` 绑定形式暂不伪装成已支持，必须另行设计 `this`/ObjectID 语义。

这条 API 不是把引擎的私有 refcount 复制到 Runtime：持久 wrapper 自己拥有一份正常的 engine `Callable`，其余连接按 Godot 的值语义复制；wrapper 由现有 native Variant weak lifetime 回收，最后一份 engine Callable 释放时仍由引擎调用原有 `free_func`。它只把参照实现已经公开给业务的“准备阶段”前移到计时外，不改变 Object identity map、Host ABI、Node 状态投影、GC 协议或 signal owner。

### 13.3 五维成本与安全证明要求

| 维度 | 设计边界 |
| --- | --- |
| 删除的完整步骤 | 只删除循环内重复的 Function 属性/类型转换、`V8JsFunctionCallable` 分配及一次性 V8 Global 建立；不删除每条连接自己的 engine Callable copy、signal disconnect、Node free 或 record 退役。 |
| 通用性 | 按“显式 `Callable.create(fn)` 返回的 native Callable wrapper”工作，适用于所有 generic Callable 参数；不按 `scene_churn`、Node3D、方法号或 benchmark 分支。 |
| 线程/ABA/回收 | native wrapper record 由现有 arena/weak lifetime 管理；每个 engine Callable copy 仍由 Godot ABI 管理；Function state 的最后 wrapper invalidate 规则保持不变。跨 context/registry 的 wrapper 必须被现有 runtime-mismatch 检查拒绝；不能把裸指针放进新全局表。 |
| 包体 | 增加一个可选 V8 bridge callback、一个 JS facade 分支和一条非生成的 Callable factory 路由；不改 Host ABI。实际 Windows V8 DLL/脚本增量需构建后实测，compact/冻结平台不继承。 |
| 平台矩阵 | Windows V8 可实现和验收；Android V8 只在以后独立构建后继承；微信/抖音当前冻结且引擎/JIT 假设不同，不接入、不验收；非 V8 后端保留原 `(variant, method)` 形式。 |
| 维护成本 | 需要维护 factory callback、native wrapper 回收、JS 类型声明、bridge 缺失时的明确错误，以及与 generated API 的幂等生成检查；不新增第二套 Object identity 或 Host 状态机。 |
| Amdahl 上限 | 只覆盖显式 Callable 准备部分。该部分没有独立计时样本，不能从 `scene_churn=1.5207` 反推出 p；任何收益必须用同合同新 DLL 实测。 |
| 参照实现补齐后的产品价值 | 仍保留 GodotTSX 的 generated typed API、可诊断 Host/Runtime 边界、可选 compact/speed 交付和自动生命周期合同；这些是产品能力，不等于性能已追平。 |

### 13.4 验收顺序与当前结论

1. 先用源码回归让旧实现失败，证明 `Callable.create(fn)` 只在单函数形式走新 bridge，普通 builtin 形式和无 factory 的后端不被静默改写。
2. 构建 Windows V8 speed/probes，使用非计时 fixture 验证：返回值确为 branded `Variant::CALLABLE` wrapper；同一 wrapper 可被两个连接复制；释放一个连接不使另一个失效；wrapper GC/显式 dispose 后 arena record 和 Function state 都按原协议回收；跨 registry/context 被拒绝。
3. 只读核对 Host/GC/identity 源码和机器码没有被 factory 路由绕过。通过后，若要知道它是否改善正式场景，必须重新取得一次 Windows V8 speed benchmark 授权；旧 run 不可继承。

**由实测推导：** 当前差距的这一个确定来源不是“GodotTSX 选错了更复杂的架构”，而是双方公开 API 的准备时机不同：GodotJS 有持久 Callable helper，GodotTSX 只有循环内 raw Function 自动适配。第十二节的 weak state cache 是正确的安全减法，但不能把 transient wrapper 变成持久 Callable，因此不能闭合这条差异。

**未验证：** 单函数 factory 的独立纳秒收益、正式 `scene_churn` 的总比值变化、两参数 `self` 语义、长期会话峰值和四平台包体均未验证。本节不承诺追平或超过 GodotJS，也不授权新的正式 benchmark。

## 十四、2026-09-20 Callable.create(Function) Windows V8 非计时实现验收

**实测（实现范围）：** 已按第十三节只实现单参数 `Callable.create(fn)`：`NativeTypedBindingBridge`/`GlobalTypedGodotNamespace` 增加可选 `createCallableFromFunction`；full API generator 与生成的 `CallableVariant.create` 保留原 `(variant, method)` overload，并在单 Function 形态走该可选 bridge；V8 namespace 安装带独立 callback identity 的 `createCallableFromFunction`。callback 只调用既有 `make_v8_function_callable`，随后通过既有 `make_v8_native_variant_value(Variant(callable))` 返回 branded Callable wrapper。没有增加 Host ABI、Object identity map、Node projection、GC 协议或 engine-side refcount 镜像。

**实测（TDD/构建）：** `tests/callable-function-factory-regression.cjs` 在实现前失败，加入实现和生成器后通过；`npm run check` 通过。Windows V8 speed release/probes 均构建退出 0。当前 DLL：release `b6fc3e9f1ecac48c51fd28e93dadbc5a256e908b7995363cb011e8b70304965e`，69,701,120 bytes；test-probes `2df224ec1cd63d53cf5c4d8188d8937141fc77aabd365df808a7a5abec1fa75e`，70,139,904 bytes。包体变化只在 Windows V8 产物中实测，未构建 compact 或冻结平台。

**实测（真实 DLL、非计时）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出码 0。每个 arena phase 的 Callable factory probe 均返回：`callableFactoryInstalled=true`、`callableFactoryReturnsNativeCallable=true`、`callableFactoryCallableCopiesPreserved=true`、`callableFactoryWrapperDisposesSafely=true`；既有 Object Host、Ref/GC、跨 context/registry、Callable state cache 回归继续通过。该 probe 直接调用已安装 namespace callback，检查 native branded `Variant::CALLABLE`、Variant copy 后的两次 callback 调用、释放一个 copy 后另一个仍有效，以及 wrapper dispose 后 record 退役；没有计时。

**由实测推导：** 现在有一个可供业务显式复用的持久 Callable wrapper，能够删除“每次 generic connect 都从 raw Function 重新适配”的完整准备步骤；它仍不能删除每条连接的 Godot Callable copy、Node free、Host 状态 query 或生命周期清理。这个实现把 GodotJS 的公开准备时机补齐了，但没有证明正式 `scene_churn` 已改用该 API，也没有证明总场景耗时已改善。

**未验证：** 正式 workload 仍传 raw Function，不能把本次非计时 probe 当作 benchmark 收益；单函数 factory 的独立成本、正式比值、两参数 `self` 绑定、长期峰值及其它平台均未验证。若要把 benchmark 入口改为显式 `Callable.create(fn)` 并采样，必须重新取得一次 Windows V8 speed 授权；旧正式 run 不继承。

## 十五、2026-09-20 Callable factory 回调身份与 receiver 校验补正

**复核更正（实现前）：** 下述初次补正只做了 snapshot，不能据此宣称 receiver generation 已校验；`snapshot_v8_typed_object_receiver` 只读取 token，`decode_v8_typed_object_receiver` 才检查 arena membership、active、epoch 和 generation。因此先补非计时反例（错误 generation、已退役 namespace、旧 callback 配新 namespace），再在 factory 入口接完整 decode。不修改共享 resolver、Host/GC/identity 或正式 workload。该修正只增加 factory 创建时的一次既有校验，不进入连接热循环；无性能减法或 Amdahl 收益主张。包体随 Windows V8 重建记录，其它平台不继承；维护成本限定为既有 resolver 的调用与负向回归。JS 单函数入口同时用实际参数个数守卫，防止多参数调用误入单函数重载。

**实测（代码审查）：** 初版 `v8_create_callable_from_function` 在取 arena/registry 前没有验证 `args.Data()` 的稳定 callback slot，也没有验证调用者仍是当前 arena 的 typed namespace wrapper。现已按其它 namespace callback 的同一顺序补正：先用 `decode_v8_callback_data` 校验 `CALLABLE_FACTORY` kind/role 与 runtime epoch，再用 `snapshot_v8_typed_object_receiver` 捕获 token，并立即调用既有 `decode_v8_typed_object_receiver` 完整验证 arena membership、active、epoch、generation 和 namespace record，最后才读取 `validated_namespace.registry` 并创建 Callable。失败只返回 `JSB_METHOD_NOT_BOUND` 或无效 receiver 错误，不触碰 Callable/Host。

**实测（回归与构建）：** `node tests/callable-function-factory-regression.cjs`、`npm run check` 均退出 0。Windows V8 speed release/probes 重建退出 0；两份 provenance 的 sourceFingerprint 均为 `87a8acd71e05cd7dd4c72465f16c5dcd3ccb1cf2b9932a6be4a38c00d9c36bde`。release DLL SHA `06599e3ce1f6bc29275912d205a2d2db662fc880de93d1c3b98ffcb38cfb2aac`、`69,701,632` bytes；test-probes SHA `a4eec663504aee330a00530b221120cd1dda7364d3a4c8f9406aae33738b9a11`、`70,145,536` bytes。此前第十四节及本节初次补正的 DLL SHA 仅对应旧产物，不能继续作为当前产物标识。

**实测（真实 DLL、非计时）：** `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 退出 0，使用 Godot host SHA `8544909a1aa457fcb57490b8cfa36c2b255c34d422210838b65b184d4a5f5e0b`。两次 arena phase 的 `callableFactoryInstalled`、`callableFactoryReturnsNativeCallable`、`callableFactoryCallableCopiesPreserved`、`callableFactoryWrapperDisposesSafely` 均为 `true`；新增 `callableFactoryBoundary` 为 `ok=true`、`checks=8`、`failures=[]`，覆盖错误 generation、旧 callback/新 namespace、新 callback/旧 namespace 及新 session 合法调用。既有 Ref/GC、foreign-context、identity、Node 状态和 shared Function state 检查同时通过。该验证不计时、不启动正式 benchmark。

**由实测推导：** factory 现在与其它稳定 namespace callback 共享同一 callback epoch 与完整 receiver generation 安全边界，旧 runtime/旧 namespace 的函数不能仅凭保存的 JS 引用继续创建 Callable。此修复只补正确性和 stale/ABA 防线，不减少正式 workload 的 Function→Callable 步骤，也不构成性能收益。

**未验证：** 正式 `scene_churn` 仍使用 raw Function；factory 独立耗时、正式比值、两参数 `self` 语义、长期内存峰值及 Android/微信/抖音等冻结平台均未验证。新的正式 Windows V8 speed benchmark 仍需用户单次授权，旧成绩不可继承。
