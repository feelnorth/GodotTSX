# scene_churn 对象参数状态投影减法设计

日期：2026-11-13。范围是 Windows V8 speed、公开 GDExtension、当前公共 Host
`b6c6`。不修改 Godot 引擎、共同 Host ABI、identity map 或冻结平台。

## 已确认的调用链差异

**实测。** 正式 run
`windows-v8-canonical-mechanisms-20261113T012625Z-286592` 中，当前 Runtime 的
`scene_churn` 每个计时执行段包含 20,480 个瞬态 Node。test-probes 的
`before_run -> after_run` 增量为：

| 计数 | 增量 | 对应调用 |
| --- | ---: | --- |
| `v8DirectRequiredObjectDispatchCount` | 40,960 | `root.addChild(node)` 与 `root.removeChild(node)` |
| `nodeStateJournalFallbackCount` | 61,440 | 20,480 次构造准入尝试，加 40,960 次对象参数完成 |
| `nodeStateQueryCount` | 40,960 | 挂接和脱离对象参数的 Host 状态查询 |
| `nodeStateTransitionCount` | 40,960 | 上述查询后的 attached 状态投影 |
| `nodeStateJournalEnqueueCount` | 0 | journal 已被现有持久 Node 占满 |

证据是
`.generated-checks/windows-v8-public-gdextension-full-nontiming/1794490432586-288140/test-probes-full-nontiming-v2/report.json`。
`scene_churn` 的 journal 上限是 64，计时体开始时已有持久 Node 占用该容量，因而
挂接和脱离的对象参数都落入即时 fallback。

**源码核验。** 当前 required-Object 完成路径位于
`native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`。native thunk 返回后，
对象参数进入 `mark_js_owned_node_state_dirty_after_validated_call`。journal 满时，
路径转到 `refresh_js_owned_node_state`，再经公开 Host 的
`query_binding_state`。公开 Host 的 `write_binding_state` 随后调用 Node 的
`get_parent` 和 `is_inside_tree`，最后写回 wrapper root 状态。

**源码核验。** GodotJS 的同一业务操作位于
`.tools/godotjs-source/bridge/jsb_object_bindings.cpp` 的
`_godot_object_method`。它验证 receiver，构造 Variant 参数，执行
`MethodBind::call`，销毁 Variant 参数并物化返回值。没有 GodotTSX 的 JS-owned Node
journal、Host binding-state 查询或 wrapper root 投影。

## 采用的减法

对公开 GDExtension 的 required-Object 路由，若第一个必需对象参数实际是 Node，且
该参数是 Runtime 当前回合创建的 JS-owned Node，native 回调完成后直接从已经完成
ABA/generation 校验的 `native_ptr` 读取与 Host 相同的状态表达式

```text
node->get_parent() != nullptr || node->is_inside_tree()
```

然后复用现有 `set_js_owned_node_attached_on_owner_thread`。这删除的是对象参数的
journal admission、journal 满时的 Host map 查询和 Host 状态结构填充。它不删除
receiver/argument token 校验、generation/ABA 证明、native-destroy 检查、root
切换、identity map、native-free 回调或销毁准入。

这不是按 benchmark 名称挑选。生成器按“required-Object 路由的首个必需参数是
Node”这一签名语义标注统一的 `NODE_NATIVE_STATE_PROJECTION` 策略。非 Node 参数、
非 JS-created 记录、外部物化记录、RefCounted、compact 和非公开 Host 路径继续走
原 journal/Host 路径。

## 安全性证明

- **线程。** required-Object 回调和状态投影都在 arena owner thread。Node 的
  `get_parent` 与 `is_inside_tree` 只读取引擎状态，不执行 JavaScript 回调。
- **重入。** add/remove 的 native 调用返回后，先执行现有 callback-local
  address proof、arena、runtime epoch、generation、active、finalization 和
  `native_destroyed` 检查。只有这些检查成功后才读取 `native_ptr`。native 回调若
  在引擎通知中释放或复用对象，检查失败并保留原错误路径。
- **状态等价。** 公开 Host 的 `write_binding_state` 对 Node 的 attached 判定正是
  `get_parent() != nullptr || is_inside_tree()`。新路径只改变状态观察入口，不改变
  attached 的定义。
- **回收。** attached 为 true 时仍通过原 setter 保持 wrapper strong root，false
  时仍按原逻辑转 weak。journal 没有入队，所以不会留下需要异步 flush 的记录。free、
  native-free、signal disconnect、identity revoke 和 record recycle 完全不变。
- **适用边界。** native_ptr 缺失、类型不兼容、记录不是当前 JS-created Node、
  公开状态读取失败或策略不匹配时返回“未应用”，调用者立即走原 Host/journal 路径。
  这保证兼容 API 的保守语义不依赖类名或业务循环。

## 五维成本模型

| 维度 | 判断 |
| --- | --- |
| 性能 | 每个合格 Node 对象参数删除一次 journal admission 和一次 Host `query_binding_state`。保留两次等价的 public Node 状态读取和全部 token 安全检查。当前 scene 每轮理论删除 40,960 次 Host 查询。 |
| 包体 | 只增加一个策略枚举、一个共享 arena 投影函数和生成 wrapper 的策略参数。无 record 字段、identity 表或 Host ABI 字段。release/probes 字节数以构建产物实测。 |
| 平台矩阵 | 仅 Windows V8 speed、公开 GDExtension 开启。compact、Android、微信、抖音、iOS、macOS 不继承本实现或验收结果。 |
| 维护成本 | 策略由签名类型生成，Runtime 只有一个共享投影入口。Godot 升级时复核 Node 的 attached 定义和两项公开读方法。 |
| 正确性 | 保留 receiver/argument ABA、native death、identity、journal fallback、signal、GC 和 teardown 旧路径。新路径失败自动回退。 |

令 `q` 为当前 scene 执行中 40,960 次 Host 查询的时间占比，`r` 为两次公开 Node
读取和新分支的新增占比。该层的 Amdahl 上限是 `1 / (1 - q + r)`。正式汇总差额
不能用来反推 `q`，所以本轮只把 40,960 次查询作为可删除的完整步骤计数，收益必须由
新 DLL 的受控非计时证据和后续单次正式 speed run 测量。

## 验证门

先更新生成器和 Runtime，做生成源码回归、两份 DLL 构建、原 14 项正确性、官方模板
与编辑器准入、release/probes 各 25×40 完整非计时。重点检查：

- 合格 Node 参数的 `nodeStateQueryCount` 不再因 add/remove 增加，状态投影与 destroy
  增量保持一致。
- 非 Node、外部物化 Node、Ref、native-free 重入、错误调用和 journal 满/未满仍走
  原路径。
- 最终 active records、pending native destroy、pending GC release、Host live
  bindings、journal 和 signal cache 全部归零。

正式 Windows V8 speed 测试不在本设计和本轮实现中自动启动，需完成上述验证后单次
授权。

## 2026-11-13 实测修订

注册期最终策略只覆盖 Node.add_child 与 Node.remove_child。两者的 receiver attached
状态不变，首个必需 Node 参数是唯一发生父子关系变化的对象。Node.reparent 等会改变
receiver attached 状态的方法没有进入策略族。策略由类 ID、方法 ID、required 参数数和
首参类型确定，计时循环不按 benchmark 名称分支。

第一次投影探针没有命中，根因是 v8_typed_bindings.cpp 漏含定义
GODOTTSX_PUBLIC_GDEXTENSION 的公共头文件，预处理器把公开 GDExtension 分支裁掉。
补齐 include 后，投影函数在 callback-local ABA、generation、active、native-destroy、
Host binding 和 JS-owned Node 检查之后复用已有 godot-cpp instance binding 取得 Node
视图。这个视图取得不经过 Object Host query，也不改变 identity map。

speed probes DLL 887c37655f3f92bed9d580b433683628f562cca47839143351a55a756c503981
完成原 25×40 非计时验证。投影尝试和成功均为 2,899,846，token/ABA、record 资格、
Node cast、setter 失败均为 0。nodeStateQueryCount 为 8,658，
nodeStateTransitionCount 为 2,899,846，nodeStateJournalFallbackCount 为 1,047,883，
nativeDestroyCount 为 2,449,965，结果和 teardown 全部通过。

无探针 release DLL 00bc2c46f21b0982f6a98393dda2417279618a30f9cb89c6cd0e1f350fc6e44e
也完成原 25×40 非计时路由验证。两次验证都没有启动正式 speed benchmark。

生成器收紧后的最终产物为 probes 4651e86d32a66c2c0540ca46cf6bba3ca8e2514753a38e92f43bddd9808544fb
和 release 28b7d515003e44d8416ed0f38c4bb225ba8a9350c6fa2e6433fd34f79f1053f2。最终
probes/release 均完成原 25×40 非计时路由，Fast API 生成文件只保留
add_child/remove_child 两个策略标记。

## 2026-11-13 正式计时反馈与 raw ptrcall 修订

wrapper 物化版本的正式 run
windows-v8-canonical-mechanisms-20261113T065215Z-248584 已完成五对进程和 25
场景。该版本 scene_churn 几何均值比为 1.436564，object_create_free 为 1.276457，
node_parent_destroy 为 1.245962。源码调用图和非计时计数共同确认回退来自
ensure_native_wrapper 为每个 transient Node 建立 godot-cpp wrapper，不能把 Host
query 数下降直接当作计时成本下降。

修订后的投影不再要求或创建 native_ptr wrapper。它复用公开 GDExtension 已有的
Node.get_parent 和 Node.is_inside_tree MethodBind ptrcall，通过
godottsx_public_query_node_attached 读取同一 attached 定义。这样删除的是 Object Host
map/ABI 状态查询和 wrapper 物化，保留 raw engine object、token/ABA、generation、
native-destroy、identity 和原 setter。

raw ptrcall 版本的最终 probes DLL SHA256 为
db7ecb01743ce639ed48e8ca0f818b4a734abfa3703c899ad2600052c5e2da95，最终 release DLL
SHA256 为 7e333cd1a33086010392d315ab8f031f2d2dbc429ee1adde837548dd5a216f3c。两者均
完成原 25×40 非计时路由，投影成功 2,899,846/2,899,846，安全失败 0，Host query
8,658，teardown 完成。raw ptrcall 版本尚未进行新的正式 speed 计时。

## 2026-11-13 journal 合并版：删除直接对象参数的即时投影层

**源码核验。** raw ptrcall 版仍在每次 Node.add_child/remove_child 返回后调用独立的
`project_js_owned_node_state_from_native_after_validated_call`。此前该函数在完成
token、generation、ownership、native-destroy 和 JS-created Node 证明后，仍立即执行
attached 查询与 root setter。这样虽然已经删除了 Object Host map/ABI 查询和 wrapper
物化，仍保留了每次对象参数完成的一次完整生命周期收敛。

本轮改为先复用同一 owner-thread JS turn 内已有的 bounded journal：在同一 token/ABA
安全入口之后调用 `mark_js_owned_node_state_dirty_after_validated_call`，由 journal
合并同一 record 的 add/remove 状态，并在既有 safepoint 统一执行 authoritative
状态观察和 weak/strong root 更新。journal 不能接收时才回到原 raw GDExtension
`Node.get_parent`/`Node.is_inside_tree` 查询；一次查询后允许一次原有 bounded
pressure pass 回收已 attached 的旧项。没有新增 identity 表、Host ABI、record 字段或
线程模型。

**安全性证明。** 新入口位于原投影函数的全部 admission checks 之后；journal 仍保存
token、generation、record 地址证明和 owner-thread 约束。`free`、native-free、
finalization、identity revoke 和 record recycle 仍调用既有 cancel/retire 路径。journal
达到上限时保留旧 fallback；只在 fallback 已观察当前 record 后重开一次压力扫描，且
扫描继续使用原 attached/liveness/native-destroy 条件。因此删除的是“每次调用立即收敛”
这一个时序步骤，不删除最终状态观察或回收安全边界。

**实测（非计时）。** 新 speed probes DLL
`d4a6a6b98ded903f38116ca4fc70fe77199977ec0a445b92787850b669dc022d` 和新 speed
release DLL `64276ef201fb121336de89a9127866bd8791dfe04d3209523bafb471b0ea88f4`，均使用
同一 b6c6 Host（`b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`）。
两份 DLL 均通过原 25 场景×40 轮完整非计时路由，结果和 teardown 通过。证据分别为：

- probes：`../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1794564383861-31612/test-probes-full-nontiming-v2/report.json`
- release：`../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1794564777204-27644/release-full-nontiming-v2/report.json`

与本轮前的 probes 报告
`../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1794558666233-14220/test-probes-full-nontiming-v2/report.json`
逐轮对齐后，scene_churn 的每轮计数为：

| 计数 | raw ptrcall 旧版 | journal 合并版 | 变化 |
| --- | ---: | ---: | ---: |
| `nodeStateTransitionCount` | 40,960 | 0 | 删除计时段内即时 transition |
| `nodeStateJournalFallbackCount` | 平均 17,920（最大 20,480） | 0 | 不再因对象参数完成落即时 fallback |
| `nodeStateJournalEnqueueCount` | 平均 2,560 | 20,480 | add/remove 全部进入有界 journal |
| `nativeDestroyCount` | 20,480 | 20,480 | 生命周期结果不变 |

object_create_free 的 `nodeStateTransitionCount` 从每轮 20,000 变为 0，
`nativeDestroyCount` 仍为每轮 10,000；method_call 与 data_pipeline 没有新增
Node 投影计数。上述是计数实测，不是计时收益；scene_churn、object_create_free 相对
GodotJS 的正式 speed 结果仍不能从非计时报告继承。

**维护与平台边界。** 该减法只依赖现有 journal 和 owner-thread safepoint，适用于
Windows V8 speed 的公开 GDExtension 路由；compact、Android、微信、抖音、iOS、macOS
不继承实现或验收结论。新增代码是一个共享入口的分支和一次 bounded pressure 重开，
不扩大产物中的 binding 数量。正式 speed 尚未启动，需新的单次授权；此前任何正式 DLL
成绩都不作为本版收益证据。

## 2026-11-13 正式 speed 反馈：scene 有收益但 newborn receiver 回退

**实测。** journal 合并版 `64276e` 的正式 run
`windows-v8-canonical-mechanisms-20261113T102614Z-30916` 完成五对进程、原 25
场景。`scene_churn` 几何均值比从 raw ptrcall 版的 `1.208250` 降到 `1.114409`，
实测下降约 7.77%；`node_parent_destroy` 却从 `1.018335` 升到 `1.327993`。
所以“即时投影改为 journal”确实减少了 scene 的计时成本，但不能把这项收益扩大成
所有对象生命周期路径的收益。

**源码调用图。** `node_parent_destroy` 的每轮顺序是
`new parent -> new child -> parent.addChild(child) -> parent.free()`。两个新对象在
同一 JS turn 中先经过 `retain_new_js_owned_node_for_js_turn`，parent 自身仍有
`node_state_journal_queued`。上一版在 `addChild` 返回后仍把 child 加入 journal；
parent 的级联销毁随后要取消 parent 和 child 的 journal entry。这个完整步骤在源码
上可确认，正式样本只证明回退发生，不能仅凭 ratio 证明它占回退的全部时间。

## 2026-11-13 receiver-aware journal admission 修订

**设计。** 投影函数增加可选的 callback-local receiver token。参数只在 receiver 已
完成地址、epoch、active、Node-compatible 和非 journal-queued 检查时进入 bounded
journal；若 receiver 仍为 newborn journal，参数走原 raw GDExtension Node 查询，失败
再走原 refresh/journal fallback。direct required-object 和 generated required-object
调用点传递同一 receiver token，不新增缓存或 Host ABI。

**安全证明。** receiver token 只作为当前 callback 的前置状态证明，不替代 argument
token 的 generation/ABA、native-destroy、ownership、identity 或 owner-thread 检查。
parent 仍由原 newborn journal strong root 保活；child 若不能安全合并，仍执行原公开
`get_parent`/`is_inside_tree` 观察。native-free、cancel、flush 和 recycle 仍走现有
边界，因此不会把未观察的 parent 状态当作 child 的已知状态，也不会把 weak root
提前恢复。

**实测（非计时）。** probes `fa1dd7e7c2e6519ab225725d43fd0e865e30621523e2a41ad87f60cc2b0c25db`
和 release `b239aa9b4ea306d98c522855ba28f3e69a272a9562a8631421e924520c096450` 均通过
原 25×40 完整非计时路由；`node-state-journal`、test-probes session、release
session 以及 `parent_free` 检查均通过。scene 的非计时计数仍为 20,480 destroy、
20,480 journal enqueue、0 immediate transition；没有安全拒绝、query failure 或
teardown 残留。是否收回正式 `node_parent_destroy` 回退以及 scene 收益能否保留，仍
需新 release 的一次正式 speed 对照。

## 2026-11-13 b239 正式 speed 反馈

**实测。** receiver-aware journal admission 版 b239 的正式 run
`windows-v8-canonical-mechanisms-20261113T123557Z-33716` 已完成五对进程、原 25
场景。`scene_churn` 几何均值比为 `1.106154`，相比上一批 journal 合并版的
`1.114409` 仅小幅下降，bootstrap upper 为 `1.213887`，仍超过 `1.10`。因此这一版
没有闭合 scene 商业门槛。

`node_parent_destroy` 几何均值比为 `1.339619`，上一批为 `1.327993`，仍然失败。
绝对几何均值中 GodotTSX `4,179.690 ns`、GodotJS `3,120.059 ns`，上一批分别为
`4,247.748 ns`、`3,198.622 ns`；两边都变快而 GodotJS 变得更多。这个结果说明
receiver-aware 修复没有消除相对差距，不能继续把 journal admission 当成唯一根因。

**决策。** b239 已完成一次正式验证，但不是验收版。下一轮源码工作应直接对比
`new parent -> new child -> addChild -> parent.free` 的完整链路：构造记录发布、
`addChild` 的 required-object dispatch、级联 native-free 通知、journal cancel/flush、
identity revoke 和 record recycle 的每个调用计数。只有在确认某个完整步骤在 GodotJS
不存在、且不承担 JS identity/GC/ABA 安全职责后，才允许删除；不再按汇总 ratio 增加
局部 helper。新的正式 speed 需要另行授权。

## 2026-11-13 外部级联 native-free 回收减法

**确定差异。** GodotJS 的 `free_callback` 直接从 ObjectDB 移除即将失效的指针并清理
`v8::Global`，不再进入对象 finalizer。GodotTSX 的 native-free 回调已经在任意线程完成
identity map erase 后，旧 owner-thread drain 仍调用通用 release。该通用路径会再次检查
Host detach、Node ancestry、signal、handle 和 identity。这个差异来自源码调用图，不由
benchmark 汇总数字反推。

**安全删除。** 新增外部销毁记录的专用 owner-thread retire。它要求 identity revoke
证明、Host association 已失效、无 signal/owned handle/Ref retain/GC/ref queue/invocation
lease。native-destroyed 记录的 journal 与 receiver-turn pin 只承担投影调度和同 turn 复用，
其有效条件已经失败，owner thread 可以直接取消它们。wrapper token 清空、active record
减少、POD 指针清除、generation 推进和既有 recycle gate 全部保留。条件不满足时继续走
通用 release，所以该减法不会改变带信号、带 handle、RefCounted 或并发调用对象的语义。

**非计时证据。** 1024 次 parent-destroy 中，probe counter 显示 1024 次 native-free
enqueue、1024 次 drain、2048 次 identity erase callback，以及 1024 次专用 retire。
pendingNativeDestroy、activeRecord 和 Host live binding 在 teardown 均为零。当前 probes
`8258ffece550acebaf6eca2e772c308c17172a5bfa6281f24f6784039acfde43` 与 release
`f5dbbd07ec8754be1acf14e1b6022c3adeb1081a09680d6e84f2b32c9c2c3f5` 均通过原 25×40
完整非计时路由和生命周期诊断。没有把这份计数当成 ns/op 收益，正式 speed 需要新的
单次授权。

## 2026-11-14 f5db 正式 speed 反馈

**实测。** 外部级联 native-free 回收减法的正式 run 为
`windows-v8-canonical-mechanisms-20261113T171213Z-27248`。`node_parent_destroy` 几何
均值比为 `1.305962`，bootstrap upper 为 `1.311895`。相对 b239 的 `1.339619` 有下降，
GodotTSX 绝对几何均值由 `4,179.690 ns` 降为 `4,033.625 ns`，GodotJS 同批为
`3,088.622 ns`。这项改动确实删除了级联外部销毁记录上的通用 release 成本，但仍未达到
1.25 的场景门槛。

`scene_churn` 本批为 `1.118016`，bootstrap upper 为 `1.127363`，比 b239 的
`1.106154` 更差，仍未达到 1.05/1.10 门槛。`data_pipeline` 为 `1.005792`，
`frame_mixed` 为 `0.737531`，均通过。该结果不能把 scene 回退归因于快速回收路径，
因为本轮没有为 scene 单独改动代码，且正式报告只证明两边本批的整体耗时。

**决策。** 外部级联销毁快速回收路径保留。它已完成源码安全证明、probe/release 完整
非计时验证和一次正式 speed 验证。`node_parent_destroy` 的剩余差距与 `scene_churn`
不是同一个已证明根因。下一轮应回到 scene 的构造、挂接、脱离、信号连接和销毁完整链路，
逐段找 GodotJS 不存在且不承担 identity、GC、ABA 或回收职责的步骤。正式计时授权已消耗，
新 DLL 若需重新测量，必须再次单次授权。

