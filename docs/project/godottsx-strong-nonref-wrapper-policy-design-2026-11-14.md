# GodotTSX Windows V8 strong-non-ref wrapper policy

## 结论

源码对照确认，GodotJS 与 GodotTSX 的主要生命周期差异不是 `ptrcall` 传输，而是
非 Ref Godot 对象的 JS wrapper 根策略。

- GodotJS 在 `Environment::bind_godot_object` 中把非 Ref 对象的 external reference
  初始化为 1，`ObjectHandle::ref_` 保持 strong。它不根据 Node 是否 attached 改变
  wrapper 根，也没有 Node 状态 journal。
- GodotTSX 当前只在 JS-owned Node attached 时保持 strong，detached 时允许 weak GC。
  因此每次 Node 参数调用后需要验证 attached 状态，进入 bounded journal，并在 safepoint
  做 weak/strong 根切换。

这解释了 scene_churn 中每个 `addChild/removeChild` 都存在而 GodotJS 没有的生命周期
投影层。当前 f5db 的非计时 scene round 每轮有 40,960 次 projection attempt、20,480
journal enqueue 和 20,480 journal cancel。它们不是 benchmark 特调计数，而是所有匹配
required-Object Node 方法的共用生命周期入口。

## 可选模式

新增 Windows V8 运行时选项 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=1`，默认关闭。
开启后只改变 JS-owned、非 Ref wrapper 的根策略：

1. wrapper 物化后保持 strong，不在 detached 状态切换 weak。
2. 该策略下跳过 Node.addChild/removeChild 的状态投影、journal 入队和 safepoint
   attached 扫描，但仍完成 callback token、generation、地址证明、active、
   native-destroy 和 identity 检查。
3. 显式 `free()`、native-free 回调、signal disconnect、Host association detach、
   identity erase 和 generation recycle 不改变。
4. 非 Node、RefCounted、engine-owned wrapper 和错误/重入路径保持旧策略。

强模式会让 detached JS-owned 非 Ref 对象继续被 Runtime strong root 持有，直到显式
`free()`、native 侧销毁或 Runtime teardown。它与 GodotJS 的行为一致，但会牺牲 GodotTSX
当前 weak-wrapper 模式的 detached 自动回收能力。默认模式不变，产品可以在 Windows PC
包中选择该策略，移动和小游戏平台不继承或验收该选项。

## 安全边界

强模式不改变 pointer map，也不引入第四种 identity cache。native-free 仍先在回调线程
撤销 identity，再由 owner thread 清除 wrapper token 和回收 record。post-call 快速跳过
只允许在当前 callback 的 argument token 重新验证通过、记录仍 active、generation 未变、
ownership 为 JS-owned 非 Ref 且未 native-destroy 时发生。验证失败继续旧路径并返回原错误。

## 五维成本模型

| 维度 | 默认 weak/journal | 可选 strong-non-ref |
| --- | --- | --- |
| 性能 | 每次 Node parent mutation 有生命周期 admission | 删除该层热路径，接近 GodotJS 的对象调用链 |
| 内存 | detached wrapper 可由 V8 回收 | detached wrapper 由 Runtime 保持，长会话占用更高 |
| 包体 | 无额外产物 | 仅增加一个策略分支，不增加 binding 数量 |
| 正确性 | 支持 detached 自动回收 | 对象必须显式 free 或等待 native/Runtime 销毁 |
| 维护 | journal、projection、pressure scan | 两种明确生命周期策略，需要双模式非计时回归 |

Amdahl 上限不能由正式汇总比值反推。scene round 中实测存在 40,960 次投影 admission，
它是可删除步骤的计数上界。强模式的实际收益仍需独立 DLL 的受控非计时验证和一次新
正式 speed 测量，不能继承 f5db 成绩。

## 当前实现验证

当前 probes DLL `6f753c2fb268c916d3606b8226f7463ebddcde82dd2141ae569936529f5c3b46` 与
release DLL `28cc9d203dc5e50469888f8d3e50f6a56683b99a777961ebe6861c27b1f0b0f8` 已通过
原25场景×40轮完整非计时。strong 模式 scene round 的计数从 weak 的
`nodeStateJournalEnqueueCount=20,480`、`publicNativeNodeStateProjectionAttemptCount=40,960`
降为 0，`nativeDestroyCount`、`explicitDisposeCount`、identity erase 和 teardown
保持一致。strong safety、session 和 release 完整路由也通过。

默认 weak 模式使用同一新 Runtime 的 probes/release 完整非计时同样通过，说明可选策略
没有改变默认产品行为。strong 模式尚未进行正式 speed，不能把计数变化当成时间收益。

## 正式 speed 结果

2026-11-14 在 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=1` 下完成一次原合同 Windows V8
speed 对照。使用 release DLL
`28cc9d203dc5e50469888f8d3e50f6a56683b99a777961ebe6861c27b1f0b0f8`、共同 b6c6 Host、
V8 13.6.233.17、五对进程和原25场景。run 为
`windows-v8-canonical-mechanisms-20261113T213009Z-24016`。

`node_parent_destroy` 的几何均值比为 `0.989050`，`scene_churn` 为 `1.110116`。
前者通过 1.25 的单场景预算，后者仍超过 1.05 的商业工作负载预算。完整报告中 22 个
机制场景以及 `frame_mixed`、`data_pipeline` 均通过，唯一性能 blocker 是
`workload:scene_churn:relative-budget-exceeded`。长期会话证据仍缺失。

与 f5db 弱策略批次相比，`node_parent_destroy` 的 GodotTSX 绝对几何均值下降约 23.1%，
而 GodotJS 同批绝对值变化约 1.5%。这与非计时计数中投影和 journal 三项归零相互印证。
`scene_churn` 只下降约 0.8%，因此 strong wrapper 策略删除了真实的通用生命周期层，
但该层不是 scene 剩余 10% 差距的全部来源。剩余部分需要新的分段调用计数和源码对照，
不能从这次总耗时继续推断具体函数成本。

本次正式结果不能继承到默认 weak 模式。strong 模式继续保持 Windows V8 可选，产品默认
仍由 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS` 关闭。

## 参照实现补齐后的产品价值

强模式会缩小 GodotJS 在非 Ref Node 生命周期上的实现差距，但不会抹掉 GodotTSX 的
typed direct dispatch、公开 GDExtension 部署、不改引擎、容器/packed-array codec、
identity ABA 防护和可选 weak-wrapper 回收策略。默认模式仍保留比 GodotJS 更严格的
detached 自动回收语义。

## 强模式构造新 Node 时删除初始归属读取

### 设计目标

强模式下，生成构造回调创建的是当前 Runtime 尚未向 JS 暴露的新、非 Ref、Node
对象。公开 provider 现在仍在 `construct_attached` 完成后调用 `write_binding_state`，
而 `write_binding_state` 会调用 `Node.get_parent` 和 `Node.is_inside_tree`。这两次读取
只用于弱 wrapper 的 attached 或 detached 根切换。强模式不建立 detached Node 的 weak
journal 根，也不在显式 `free()` 前用这两个初始位决定是否允许销毁。

新增一个仅供公开 GDExtension strong 构造分支使用的 provider 入口。它复用同一份
构造、binding association、ObjectID、失败回滚和 owner-thread 规则，只把初始状态写成
`NODE`、未附着、零 RefCount，并跳过 `get_parent` 和 `is_inside_tree`。普通
`construct_attached`、弱模式、RefCounted、外部物化和未知对象继续读取完整状态。

### 安全边界

- 入口只能由 `V8TypedObjectArena::construct_typed_object` 在 strong policy、主线程、
  非 Ref、Node-compatible、直接生成构造和公开 provider 同时成立时调用。
- provider 仍在构造返回后重新检查 session、owner、OPEN、binding association 和
  attach-created。构造期间的 native reentry 不会绕过 association 或 generation
  检查。
- 强模式 wrapper 保持 strong，不依赖 `node_attached` 进入 weak journal 或压力扫描。
  explicit `free()` 的 destroy admission 不读取初始 `node_attached`，native-free 仍
  通过现有 binding callback 撤销 identity 并排队 owner-thread 回收。
- 所有 record 的 epoch、generation、address、active、native-destroyed 和 identity
  检查保持不变。没有新缓存、无锁、线程共享字段或 ABA 例外。
- 如果入口准入不成立，继续原完整 `write_binding_state` 路径。provider 返回失败仍
  走原 abort、identity 撤销、record 回收和异常合同。

### 五维成本模型

| 维度 | 评估 |
| --- | --- |
| 性能 | 每个 strong Node 构造删除 `get_parent` 和 `is_inside_tree` 两次公开 ptrcall。scene 每轮 512 个构造，收益上限由这两次调用的实际成本决定，不能从总比值反推 |
| 包体 | 增加一个共享 provider 入口和一个分支，不增加生成 binding、record 字段或第三方库 |
| 平台 | 只在 Windows V8 speed 公开 GDExtension strong 模式成立。compact、Android、微信和抖音不继承 |
| 维护 | provider 保留一个 fresh-state 合同，弱模式继续唯一的完整状态路径。未来 Godot 升级只需复查新构造对象的状态字段语义 |
| 正确性 | strong 模式的 wrapper 根、explicit free、native-free、identity、ABA 和 teardown 继续使用原协议，弱模式行为不变 |

Amdahl 上限暂记为 `1 / (1 - f + h)`。`f` 是两次构造状态 ptrcall 在 strong scene 构造段的
排他占比，`h` 是 fresh provider 分支的摊销成本。当前没有独立阶段计时，因此不写入
数值上限。

如果参照实现补齐同一能力，GodotTSX 仍保留公开 GDExtension 部署、typed direct
dispatch、跨 Runtime identity ABA 防护、容器 codec、诊断和可选 weak wrapper 模式。
本设计只改变 strong Windows 构造热路径，不能作为通用领先承诺。


## 2026-11-16 addChild/removeChild strong post-call 重复查询减法

### 源码事实

公开 GDExtension 的 `Node.add_child` 和 `Node.remove_child` exact required-Object
入口先通过 `resolve_v8_single_required_object_raw_inputs` 完成 receiver 与 Object 参数的
pair admission。该 admission 已检查 owner、arena、epoch、generation、record 地址、
active、native-destroyed、binding 和类型条件，并生成当前 callback 的地址证明。

在 strong non-Ref wrapper 模式下，入口随后仍进入通用
`dispatch_v8_method_post_call_strategy`。它为同一个 Object 参数创建 fused post-call
payload，公开 typed API 执行 native ptrcall 后调用 Object Host
`query_binding_state`。返回到 callback 后，`accept_strong_non_ref_object_after_native_call`
再次检查当前 record 的 arena、registry、epoch、generation、地址、active、binding、
ownership、非 Ref 和 Node 条件。检查成功后 wrapper 保持 strong，fused 查询得到的
attached 状态不会被应用，查询结果也不会被消费。

这构成一整层可删除的重复工作。它不是把 post-call liveness proof 删除，而是删除
strong 模式不需要的状态读取和 payload/TLS 交易。

### 改动边界

只在注册期标记为 `node_argument_post_call_state_projection` 的 exact required-Object
入口，并且只在当前 Object record 满足 strong non-Ref 条件时，跳过 fused payload 创建和
Host `query_binding_state`。pair admission、native ptrcall、callback 后
`accept_strong_non_ref_object_after_native_call` 和失败时的原 projection/refresh fallback
全部保留。

weak wrapper、RefCounted、engine-owned wrapper、非 Node 参数、非 Node mutation 入口和
fused Host 不可用的路径继续使用原流程。跳过选择是一个 callback 内优化提示，不写入
record、identity map 或线程共享缓存。

### 安全证明

- 线程。选择发生在已有 owner-thread callback admission 之后。它不调用 Host、Godot、
  V8 或用户代码，也不改变线程归属。
- ABA。pair admission 产生的 epoch、generation、record 地址证明仍是 native 调用前的
  唯一输入。native 调用可能重入并回收 record，callback 返回后 strong admission 重新
  验证这些字段和 `native_destroyed`。验证失败继续原 fallback。
- 回收。跳过 fused 查询不增加 pin，也不延长 record 生命周期。native-free callback、
  identity erase、wrapper token 失效和 recycle 协议没有改动。
- 语义。strong wrapper 的根策略不依赖 attached 位。原 fused 查询结果在 strong
  admission 成功时本来就不会写回 record，因此删除它不会改变脚本可见状态。

### 五维成本模型

| 维度 | 影响 |
| --- | --- |
| 性能 | 每次 exact `addChild/removeChild` 删除一次 bounded fused payload 构造、TLS push/pop、公开 Host binding-state query 及其 `get_parent/is_inside_tree` 读取。收益以阶段实测为准。 |
| 包体 | 只增加一个策略字段和一个 strong eligibility 分支，不增加 binding、record 或 Host ABI。 |
| 平台 | 只在 Windows V8 speed strong public GDExtension 路径成立。weak、compact 和冻结平台不继承。 |
| 维护 | `prepare_v8_fused_post_call_context` 保留给需要 attached 投影的路径，strong exact route 的条件集中在一个 helper。 |
| 正确性 | pair admission 和 callback 后 strong liveness proof 保持不变，失败仍走原查询/refresh。 |

Amdahl 上限由 exact mutation 调用中 fused payload 和 Host 状态查询所占比例决定。当前
没有把这层单独计时，因此不写入百分比。若 strong admission 失败，优化只增加一次
eligibility 判断，不改变 fallback 路径。

如果 GodotJS 以后补齐同样的 strong wrapper 生命周期策略，GodotTSX 仍保留公开
GDExtension 部署、typed direct dispatch、identity ABA 防护、容器 codec、诊断和 weak
wrapper 可选模式。

## 2026-11-16 public explicit free 的 signal 前置事务候选（已否决）

> 审计结论：该候选不适用于当前 scene_churn。scene_churn 使用生成的普通
> node.connect("tree_exited", CallableVariant)，不会进入 signal_connection_cache；
> bounded strong scene round 的 cache entry 保持 1，insert/erase 均为 0。因此本节候选
> 已撤回，未实施 Runtime 改动，也不能用来解释 12.1% 差距。

### 源码事实

当前 scene_churn 的计时体每个周期创建、挂接、读取 parent、对前 64 个 Node 连接
`tree_exited`、脱离并 `free()`；40 个周期共 2,560 个带 signal connection 的显式
销毁。GodotTSX 的 `destroy_validated_raw_engine_record_on_owner_thread` 在调用公开
Host `object_destroy` 前无条件进入 `begin_signal_disconnect_transaction_for_record`。
该事务对每条缓存连接执行 connected 查询、disconnect、connected 查询，并在 native
销毁取消时执行恢复。公开 Host 的 `destroy` 最终直接调用
`gdextension_interface::object_destroy`；Godot 的 `Object::~Object` 会在对象析构中
清理 signal map 和 reverse connections。成功析构后的 GodotTSX 路径已经在
`clear_signal_connection_cache_for_record` 清理 JS 侧缓存。

因此，在公开 GDExtension 的 explicit receiver destroy 已确定走原生
`object_destroy` 时，前置 signal 查询/断开/再查询是重复的整层步骤。不能把这项减法
扩大到弱 GC release、非公开 Host、未知 destroy 实现或取消析构路径。

### 原拟设计与改动边界（未采用）

新增一个 callback-local 的 `native_destructor_owns_signal_cleanup` 选择，仅当
Windows V8 speed、公开 GDExtension、explicit receiver、JS-owned object、已建立公开
binding、非 Ref、Node-compatible、无 owned handle 且当前 Host 为公开 provider 时跳过
`SignalDisconnectTransaction`。所有其他路径保留原事务和 rollback。成功 native destroy
后继续原 `clear_signal_connection_cache_for_record`；如果 PREDELETE/cancel 使对象仍存活，
不清缓存、不执行 rollback，因为 native signal 和 JS cache 都从未被前置事务改动。

### 原拟安全边界（未采用）

- 线程：选择发生在已有 owner-thread explicit dispose admission 后；不调用用户代码、V8
  或 Host，只选择是否建立事务对象。
- ABA：receiver 的 epoch、generation、address 和 native-destroy admission 不变；
  native 返回后原有 `direct_native_release_confirmed`、ObjectID surviving lookup 和
  binding callback 仍决定成功或取消。跳过事务不放宽 record proof。
- 回收：公开 binding 的 `binding_free` 在 `object_destroy` 期间同步通知当前 record，
  现有 native-free callback 仍撤销 identity、设置 native-destroyed 并由现有 owner
  drain/recycle 协议完成回收。成功路径清理 signal cache，取消路径保持 cache 和
  native signal 不变。
- 语义：Godot 析构负责 native signal map/reverse connection 的权威清理；JS cache 是
  对 native 状态的镜像，只有在 native 销毁确认后清除。非公开或无法证明原生析构拥有
  signal 清理的路径继续旧事务。

### 原拟五维成本模型（未采用）

| 维度 | 评估 |
| --- | --- |
| 性能 | 每个带连接的 explicit free 删除一组 connected 查询、disconnect、connected 查询及其 Callable 重建/typed signal 往返；scene_churn 当前直接计数为 2,560 个连接对象，收益必须用独立计时验证 |
| 包体 | 一个条件分支和一个事务创建选择；不增加 ABI、record 字段或生成 binding |
| 平台 | 只在 Windows V8 speed public GDExtension explicit destroy 成立；compact、弱模式、Android、微信和抖音不继承 |
| 维护 | 公开 `object_destroy` 的 signal 清理合同必须随 Godot 升级复查；未知 Host 继续保守事务 |
| 正确性 | 保留 native-free、identity、ABA、cancel/recycle 和成功后 cache clear；只移除已由公开 Godot 析构承担的前置镜像同步 |

Amdahl 上限取决于带 signal 的显式 free 在 scene_churn 中的占比以及每条连接三次 lifecycle
往返的实际成本。当前只有操作计数，没有独立阶段计时，因此不写百分比。

如果参照实现补齐同样的 signal 生命周期能力，GodotTSX 仍保留公开 GDExtension、typed
direct dispatch、identity ABA 防护、容器 codec、可选 strong/weak wrapper 策略和跨 Host
诊断；本减法不能单独构成通用领先承诺。

## 2026-11-16 无 Object 参数 native signature 的 sidecar 延迟分配

### 源码事实

Windows V8 的 v8_signature_native_method_call_impl 对非 closed-value signature 使用
V8NativeSharedArgumentsFrame。原 initialize 在参数快照之前无条件 emplace 并初始化
V8NativeObjectSidecars，其中包含 validated_objects 和 refresh_tokens 两个 bounded
数组。Object.connect(StringName, Callable, int)、disconnect(StringName, Callable) 和
is_connected(StringName, Callable) 的生成签名没有 typed Object 参数；Callable 是
native Variant 输入，不是 typed Object token。因此这些调用支付了永远不会读取的
Object sidecar 层。GodotJS 的 _godot_object_method 只构造 Variant 参数和 argv，没有
同类 sidecar。

### 改动边界

Shared frame 先只初始化参数数组并完成原有 object-kind 快照；参数转换完成后，仅当
某个参数实际产生 has_object_token 时才 emplace/initialize V8NativeObjectSidecars。
无 Object token 的 signature 直接保持 object_sidecars=nullptr，后续
validated-object 和 refresh-token 循环自然为空。非 Windows、V8NativeSuppliedFrame、
带 Object 参数、reentry、异常和 fallback 路径不改变。

### 安全证明与成本

- 线程/ABA：只延迟本地 bounded storage；receiver admission、Callable 转换、native
  ptrcall、invocation lease 和调用后 receiver proof 均保留。
- 回收：sidecar 不持有 record、identity 或 Host 资源；无 token 时不存在需要释放的
  wrapper 引用。若转换产生 token，再按原路径创建并填充 sidecar。
- 语义：仅删除未使用的 POD 数组初始化；参数顺序、异常、Callable ownership 和原生
  signal 行为不变。
- 包体：只改变 Shared frame 的一个延迟分支，不增加 ABI、record 或生成 binding。
- 平台/维护：Windows V8 speed 的 Shared frame 先受益，其他 profile 保持旧布局；未来
  新增 Object 参数只会自动进入原 sidecar 路径。

这是一个通用参数形状减法，不是 scene_churn 名称特调。其独立耗时收益尚未测量；
Amdahl 上限由无 Object 参数 signature 调用中两组 sidecar 初始化占比决定。
