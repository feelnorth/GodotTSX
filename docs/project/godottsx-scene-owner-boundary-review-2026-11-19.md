# a680bf95 挂接、脱离和销毁复核

正式基线是显式 weak 的 Windows V8 speed、公开 GDExtension、共同 Host `b6c6` 与 V8 13.6.233.17。正式五对进程的几何均值为 GodotTSX 1,771.364 µs／周期、GodotJS 1,620.020 µs／周期，差 151.344 µs。比值 1.0934，上界 1.1303，门槛为 1.05／1.10。以下复核使用上一轮已封存的六进程交错栈、两份实际链接产物与原 40 轮非计时探针。[正式报告](../../.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20261119T060417Z-10988/canonical-mechanism-report.json)

## 已识别的阶段成本

**实测（已有栈复算）。** 每个诊断进程使用同一 Host、原逐节点周转，20 个 40 周期计时窗口和 1 ms CPU 栈采样。单位为独占采样量折合的 µs／周期，正数表示 GodotTSX 多。前组为 a680bf95 s3 对 GodotJS s1，后组为 a680bf95 s4 对 GodotJS s6。

| 阶段 | 桥接（前／后） | 共享引擎调用内（前／后） | 引擎分派（前／后） | 已识别重入（前／后） | 未归类（前／后） |
|---|---:|---:|---:|---:|---:|
| 挂接 | +30.00／+47.50 | +22.50／+6.25 | −31.25／−32.50 | 0／0 | +2.50／+5.00 |
| 脱离 | +17.50／+40.00 | +30.00／+11.25 | −1.25／−2.50 | 0／0 | +27.50／+16.25 |
| 销毁 | +40.00／+41.25 | +36.25／+41.25 | −25.00／−30.00 | −28.75／−47.50 | +23.75／+37.50 |
| 合计 | **+87.50／+128.75** | **+88.75／+58.75** | **−57.50／−65.00** | −28.75／−47.50 | +53.75／+58.75 |

上表保留原诊断的分类口径。补入 `object_destroy` 的尾跳后，free 的原生与桥接分账见下文显式销毁部分。共享引擎调用内含固定场景树工作及其下的分配和通知，无法从该分类单独推出某个底层操作增加或减小。用实际链接的 COFF 和 PE 定位了挂脱的成对准入、固定签名参数准备、Node 投影，以及销毁的 token 撤销与 V8 Global 释放。现有可识别的 `tree_exited` Callable 栈在 GodotTSX 为 17／12，GodotJS 为 12／13。其中含被调函数的栈不是该 Callable 桥接的独占时间，原未归类样本保留。[离线栈和探针证据](../../.generated-checks/v8-scene-owner-boundary-review-20261119/existing-stack-attribution.json)

**实测（环境及跨进程变化）。** 两组诊断的全场景 wall 差为 317.886 和 204.461 µs／周期。相同的 a680bf95 自身跨两个诊断进程相差 65.286 µs，同一 GodotJS 相差 48.139 µs，变化方向相反。可识别的主线程离 CPU 时间各小于 0.014 µs／周期。**由实测推导。** 诊断显示原生阶段与跨进程环境都有可见变化，正式五对进程的 151.344 µs 缺少同窗口的阶段采样，无法从这两组数中分账。共享 Godot 方法中的样本差也不能作为 Runtime 层能删的时间。

## 完整路径与可删边界

| 责任 | GodotTSX a680bf95 | GodotJS |
|---|---|---|
| 挂接前 | 读取已注册的 callback metadata，取 receiver 和参数 token，成对校验 arena、epoch、generation、类型和原生存活。按签名准备对象指针和默认槽，通过公开 `object_method_bind_ptrcall` | 查验 receiver 和参数 ObjectDB。实际参数转为 Variant，默认值由 MethodBind 处理，再执行 `MethodBind::call` |
| 原生挂接／脱离 | 同一 `Node::add_child`／`remove_child`，执行名称、父子索引、场景树变化和通知。返回后复核重入中的原 tuple，已有同世代日志项直接合并 | 同一原生方法与通知。Node wrapper 采用强 Global，生命周期策略无需本方的弱根观察 |
| 摘树信号 | `_propagate_after_exit_tree` → `tree_exited` → 公开 `CallableCustomExtension` → `V8JsFunctionCallable` → 实际 JS 回调。在当前上下文走零实参入口，undefined 结果走 NIL 快路径 | 同一原生信号，经模块内 `JSCallable` 进入 Environment 和 JS 函数。公开扩展与模块内回调的运输层不同 |
| 销毁前后 | `free` 验证 tuple、所有权和原生存活，先使 wrapper token 失效，经公开 `object_destroy`。PREDELETE 可取消。实例绑定通知确认死亡、同步撤销 identity，释放 V8 Global，取消日志，按原门槛推进 generation 并回收槽 | 验证 ObjectDB 后经 `Object::callp("free")` 进入 `memdelete`。原生实例绑定回调同样同步删除指针映射并重置 Global |

**实测（40 个已有探针窗口）。** 每个窗口的 40,960 次 post-call Node 投影准入没有进入即时投影、Host 状态查询或压力扫描。20,480 次显式销毁各有一次 native-free 撤销。没有销毁队列入队或 drain、重复 identity 擦除、受管 Signal 缓存插入或清理。每次 free 的队列阈值检查仍存在。普通 Callable 的连接由 Godot 自身管理，受管 Signal 事务在空标志处分支返回。weak 路径的 strong-policy 探测立即返回。

**由实测推导。** 挂脱最明显的实际桥接主体是一次成对对象准入和一次 raw 参数准备。前者是 ptrcall 的类型、地址、generation、线程与死亡边界，后者是公开接口所需的实参形状。后置检查跨越可重入原生通知。销毁采样较集中的 Global 释放负责释放原句柄，原生回调承担所有 session 的同步 identity 及 SDK 关联收口。删除这些完整责任会改变 weak、重入、PREDELETE、同址复用或会话关闭处理。已确认的空探测不构成可安全删除的完整路径。

## 成对 Object 准入到公开 ptrcall（2026-11-20）

**实测（封存 a680bf95 的链接控制流）。** 一实参的 `addChild`／`removeChild` 进入 `admit_record_pointer_pair`。成对准入复用本次调用已有的地址证明，逐对象校验 arena、epoch、generation 和原生存活。这个实例只返回准入成败，两个 `ValidatedV8TypedReceiver` 和可分派的通用参数帧都不构造。两条 journal 路径分别在 DLL RVA `0x3010F4E`、`0x30119CE` 用直接 `call` 进入固定签名编码器。编码器各自只调用一次 raw transport。成功结果在外层跳过通用 method plan，后置失败也直接返回错误。40 个已有探针窗口各记录 40,960 次成对分派成功及 23,296 次其他 native-plan ptrcall，Typed Host 成功总计 64,256 次。[封存 bindings 源码](../../.generated-checks/scene-4c01-review-20261119/build-v8_typed_bindings.cpp) [链接见证](../../.generated-checks/v8-closed-call-regression-20261119/linked-comparison.json) [原非计时报告](../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1795083504149-22192/test-probes-full-nontiming-v2/report.json)

**实测（ABI 与对照源码）。** 成对准入确认对象记录有效，编码器用方法签名确认实参兼容声明的 `Node` 类型，再构造公开 ABI 要求的实参地址表。Godot 的 `PtrToArg<RequiredParam<Node>>` 从槽中读取 `Node*`。它依赖调用方交付正确的类型。挂接装配对象槽和两个缺省槽，脱离只装配对象槽。GodotJS 先通过自身 ObjectDB 核验 receiver 和对象实参并准备实际传入的 Variant，再由 `MethodBind::call` 引用注册好的缺省 Variant。两边各有一条参数装配路径，差别在于装配位置和 ABI。18.62 已经试过借用标量默认槽，撤回记录保留。[Godot 原生解码](../../.tools/godot-4.6.2-src/core/variant/method_ptrcall.h#L275) [GodotJS 桥接](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_object_bindings.cpp#L344) [Godot 缺省实参](../../.tools/godot-4.6.2-src/core/variant/binder_common.h#L341) [18.62 撤回](windows-v8-runtime-status.md#93157-精确撤回1862恢复14bc6f49并继续完整object事务对照2026-10-21)

**实测（现有原始 PC 复算）。** 下表合计挂接和脱离，只数落在该指令或函数上的独占样本。s3 和 s4 各含 800 个周转周期。固定签名编码器内，实参准备以前的序言及检查各有 17 个落点，实参槽及调用参数准备为 1／2 个，调用返回以后为 2／10 个。两次默认初始化间接调用在挂接机器码中可见，现有栈没有落在初始化器内的样本。raw 客户端的独占落点共三处，均位于 TLS 访问区间之外。[s3 原栈](../../.generated-checks/scene-construct-mirror-20261119-v2/s3/scene-stacks.json.gz) [s4 原栈](../../.generated-checks/scene-construct-mirror-20261119-v2/s4/scene-stacks.json.gz)

| 采样位置 | s3 | s4 |
|---|---:|---:|
| 成对准入解析器本体 | 14 | 14 |
| 固定签名编码器本体 | 20 | 29 |
| raw transport | 1 | 2 |
| 公开 provider | 0 | 1 |

**由实测推导。** 热路径已跳过 fused 策略的目标收集、状态载体和 push／pop。raw 客户端还保留线程局部的 fused 策略探测，公开 provider 保留方法句柄及 static／instance 检查。现有证据只支持把这些归为残余分支与边界检查。原始 PC 也未证明再次准备整份参数、重复执行通用分派或重复完成成对证明。**未验证。** 单个分支可省的时间，以及本段对正式 151.344 µs 差距的贡献。采样计数不足以给出这些量的上限。[raw transport](../../native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp#L275) [公开 provider](../../native/godottsx_runtime/core/godottsx_public_typed_api.cpp#L490)

## 原生通知、重入和 journal 收敛（2026-11-20）

**实测（源码及共同 Host 链接）。** 挂接在 Godot 内运行场景树进入、ready 和子节点通知。脱离先退出场景树，再清除 parent 和子表记录，此后 `Node::remove_child` 调用 `_propagate_after_exit_tree` 同步发出 `tree_exited`。信号发射复制连接槽，允许回调断连，并通过原 Callable 实现进入 JS。该阶段仍在原生调用内部。GodotJS 通过模块内 `JSCallable` 取 Environment 和函数索引，再进入 V8。a680bf95 通过公开 `CallableCustomExtension` 和 godot-cpp 转发到 `V8JsFunctionCallable`。已有栈确认走当前 context、零实参入口，负载复用预建的普通 Callable，回调只更新计数并返回 undefined。这条嵌套 V8 调用自身不建立 Runtime 回合或执行 journal flush。[Godot 脱离](../../.tools/godot-4.6.2-src/scene/main/node.cpp#L1735) [Godot 信号发射](../../.tools/godot-4.6.2-src/core/object/object.cpp#L1274) [GodotJS Callable](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_callable.cpp#L22) [封存 Runtime 回调](../../.generated-checks/scene-4c01-review-20261119/build-v8_typed_bindings.cpp#L1814)

**实测（已有原始 PC 复算）。** b6c6 Host 的 `remove_child` 在 RVA `0x2062ADD` 调用 `_propagate_after_exit_tree`，后者尾跳进入零实参信号发射。用 caller 返回地址 `0x2062AE2` 识别仍在 `tree_exited` 下的栈，补齐旧阶段分类仅依赖 JS JIT 帧时未标成重入的样本。原生树通知和其他引擎工作以同一 Host 中匹配 COFF 的 Node／SceneTree／Object 函数归属。a680 的收尾从固定签名编码器返回到两个调用闭包的 `0x3010F53` 与 `0x30119D3` 起算，仍在编码器内的栈以该返回地址为界排除。下面仅合计挂接和脱离的已定位样本，每进程 800 周期，1 ms 采样间隔。每个独占落点折合 1.25 µs／周期。[原诊断批次](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json)

| 位置 | GodotJS s1 | a680 s3 | a680 s4 | GodotJS s6 | 前／后差值 µs／周期 |
|---|---:|---:|---:|---:|---:|
| Godot 场景树通知，回调单列 | 193 | 232 | 227 | 197 | +48.75／+37.50 |
| 挂脱中其他已定位的 Godot 原生工作 | 198 | 215 | 189 | 194 | +21.25／−6.25 |
| `tree_exited` 已定位回调子栈，含 V8／JS | 12 | 18 | 12 | 13 | +7.50／−1.25 |
| 其中已识别的 Callable 适配和 JS 回调准备本体 | 2 | 1 | 0 | 2 | −1.25／−2.50 |
| a680 的挂脱返回后收尾，含校验、已有条目检查及返回处理 | — | 33 | 32 | — | a680 自身 41.25／40.00 |

**实测（非计时计数及分支）。** 40 个原窗口各有 40,960 次挂脱后准入。20,480 个 journal 新条目全部来自构造，每个在随后确认的显式销毁中取消。现有 `enqueue_node_state_for_admitted_record` 对已入队且同 epoch／generation 的条目直接返回。40 个窗口的即时投影、状态查询、journal flush、压力扫描、满载回退和挂接状态变更计数均为零。存活条目进入安全点时才查原生状态，并以 flush serial 跳过同轮扫描的重复查询。挂脱后曾经存在的第二次完整 journal 准入已在 a027 移除。[入队与合并](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L3144) [安全点去重](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L3757) [历史减法](godottsx-node-journal-admission-2026-11-17.md) [原探针报告](../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1795083504149-22192/test-probes-full-nontiming-v2/report.json)

**由实测推导。** 现有 journal 条目承诺之后观察同一代状态及维护根。同步通知允许再进入 JS，原生销毁通知也可先失效并撤销 identity，再由 owner 处理 journal。仅凭已有条目或调用前证明跳过返回后对象准入，会丢失当前存活判断。已定位的 Runtime 收尾保留了这项责任和一次同代条目检查。weak 路径上的 strong 策略探测只走早退，已有栈在这整个入口落了 5／2 个样本。GodotJS 在引擎返回后销毁实参 Variant 并转换结果，普通非 Ref 强 Global 的根策略省去了本方的 weak journal。公开 Callable 适配仍存在，其 godot-cpp 转发已是尾跳，现有样本没有证明可从这里删除一整层实际回调工作。[调用后准入](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L3398) [同步失效与回收交接](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L4062) [GodotJS 返回](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_object_bindings.cpp#L401)

**未验证。** 正式差值 151.344 µs 的逐项分账。相同的 a680 和 GodotJS 在交错诊断各自有 65.286 和 48.139 µs 的进程均值变化，通知与其他原生样本也随进程变动。正式五对进程的单对绝对差落在 51.085 至 261.655 µs；正式批次没有同窗口阶段栈，无法从这些诊断值反推正式批次的独占成本或代码净收益。当前阶段没有确认可安全删除的完整重复职责，继续使用同一封存 DLL 的正确性与 25 场景 × 40 轮非计时证据。

## 显式销毁、同步撤销与 record 回收（2026-11-20）

**实测（封存源码和链接边）。** a680bf95 先校验 receiver 的 owner、epoch、generation、所有权及原生存活，使旧 wrapper token 在进入 Godot 前失效。原生销毁调用使用已准入 Node 的公开 `object_destroy`。外层在返回后依据同步绑定通知确认销毁。没有收到确认时才按旧 ObjectID 判断 PREDELETE 是否取消，并恢复仍存活对象的 token、原记录和根策略。GodotJS 通过自身 ObjectDB 核对 receiver，再走 `Object::callp("free")`。同一 b6c6 Host 的两个入口都调用 RVA `0x3664300` 的 PREDELETE，再进入同一原生虚析构及内存释放。Godot 自身的信号断开、核心 ObjectDB 清除与实例绑定通知在这个析构里执行。[GodotTSX 显式入口](../../.generated-checks/scene-4c01-review-20261119/build-v8_typed_bindings.cpp#L7235) [GodotJS 显式入口](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_object_bindings.cpp#L268) [Godot 析构](../../.tools/godot-4.6.2-src/core/object/object.cpp#L2420)

**实测（撤销、释放与回收的实际接线）。** a680 的公开 `binding_free` 通知 Runtime association 并更新 session 的 live／in-flight 计数。arena 按指针、record、epoch 和 generation 撤销 identity，直接把确认和撤销证明交给正在执行的 free。GodotJS 的绑定回调在自己的 Environment 中撤销 ObjectDB，并就地 Reset 持久句柄。a680 的实际 `Global.Reset()` 在返回到 owner 事务后，从 RVA `0x2CB91D3` 经 `DisposeGlobal` 入口 `0x1940` 到 `0x73E10`。原先未命名的 `0x73E20` 是其 V8 Global 释放主体。该调用清空 Global 后，回收内的 token 清理兜底遇到空 Global 立即返回。原生通知后的两处通用 detach 判定都消费既有撤销证明，使用 inactive 返回分支。最后取消 journal、通过 pin／lease／队列的回收门、升代并初始化空闲槽。已有 pin 的失效记录在这些保留条件解除后才能复用。[公开绑定通知](../../native/godottsx_runtime/core/godottsx_public_object_api.cpp#L313) [撤销与确认](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L4045) [回收门](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L7529) [GodotJS 撤销与释放](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_environment.cpp#L984)

**实测（原 40 个非计时窗口逐轮核对）。** 各有 20,480 次已准入的公开销毁、原生 free 通知、token 失效、identity 擦除尝试及成功和 journal 取消。未确认销毁、inactive detach 再次擦除、兜底擦除、销毁队列入队和实际 drain 均为零。受管 Signal 缓存擦除和 legacy handle 释放为零，普通连接由 Godot 析构清理。既有 turn pin 仍有 2,560 次释放。取回 canonical wrapper 的 Global→Local 和形状检查仍有 5／6 个已定位样本，属于一次真正 token 失效的准备。历史已删除销毁前的第二套 provider 绑定准入和重复 token 写入。[原探针报告](../../.generated-checks/windows-v8-public-gdextension-full-nontiming/1795083504149-22192/test-probes-full-nontiming-v2/report.json) [历史公开销毁减法](godottsx-public-node-destroy-admission-2026-11-10.md)

**实测（已有原始 PC 复算）。** 以原 free 回调或已确认的 JIT 续点锚定 800 个周转周期，用 Host 的 PREDELETE／析构／释放调用返回地址区分原生子栈，优先按已链接的绑定通知及 `DisposeGlobal` 调用点归属叶样本。GJS 的常规 Global 释放调用点是 RVA `0x1160E2E`。已识别的 Global 释放在下表单列。a680 收尾包括同步返回链上的 journal 和槽回收，GodotJS 的 ObjectDB 记录退役在绑定通知行。两端均有少数只匹配到 free 续点、无法细分的样本。下面独占样本每个折合 1.25 µs／周期，合计与原诊断 free 阶段样本数逐进程一致。[原诊断批次](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json)

**实测（更正原生边界）。** a680 的间接调用在 RVA `0x3039381` 进入公开 `object_destroy`，返回地址是 `0x3039387`。共同 Host 的该入口在 RVA `0x3BEFC5A` 尾跳到 `Memory::free_static`，原入口栈帧因此消失。用 Runtime 返回地址恢复这个仍在进行的原生区间，原计入外层分派的 s3／s4 各 19／27 个样本归到 Godot 原生销毁。GodotJS 的 `Object::callp` 以普通 call 进入同一释放函数，原分类已覆盖这条边。重新归属后的桥接总差为 +3.75／−7.50 µs／周期，free 样本总数保持一致。[公开销毁源码](../../.tools/godot-4.6.2-src/core/extension/gdextension_interface.cpp#L1351)

| 位置 | GodotJS s1 | a680 s3 | a680 s4 | GodotJS s6 | 前／后差值 µs／周期 |
|---|---:|---:|---:|---:|---:|
| 入口准入和外层分派 | 37 | 43 | 42 | 32 | +7.50／+12.50 |
| Godot 原生销毁，通知单列 | 90 | 124 | 144 | 106 | +42.50／+47.50 |
| 实例绑定通知及 identity 撤销 | 71 | 51 | 47 | 78 | −25.00／−38.75 |
| V8 Global 释放 | 3 | 12 | 9 | 7 | +11.25／+2.50 |
| a680 同步返回后的其余收尾 | — | 8 | 13 | — | +10.00／+16.25 |
| 仅定位到 free 续点 | 2 | 2 | 3 | 1 | 0／+2.50 |
| free 合计 | 203 | 240 | 258 | 224 | +46.25／+42.50 |

**由实测推导。** 更正后的两个诊断对照中，free 的主要差额位于 Godot 原生销毁子链。PublicBinding association 负责 SDK、会话关闭与通知交接，Runtime pointer map 负责 JS identity。销毁确认、释放 Global 和允许 record 升代是独立提交条件，跨 PREDELETE 与外部通知时不能提前合并。现有证据没有找出可安全删除的第二层实际清理。

**未验证。** 正式 151.344 µs 的独占归因。两份相同 a680 的 free 样本折合相差 22.50 µs／周期，两份相同 GodotJS 相差 26.25 µs／周期。这里的数值来自诊断进程，同一 Host 的原生计数差也不能单独确定代码或批次效应。保留 a680bf95 和同产物的原正确性及 25 场景 × 40 轮非计时复验。

### free 入口到原生销毁之前

**实测（封存 DLL 和源码）。** `args.This()` 先提供 Local 和 token 快照，indexed locator 附带本次地址证明。随后 `dispose_validated_receiver` 用该证明做一次完整的 owner、世代、存活和所有权准入。RVA `0x2CB8874` 的显式销毁分支跳过 raw 通用准入。此后保留 native-death 的动态复查和公开 provider 的 session／关联证明。现有 40 个场景窗口各 20,480 次命中已准入的公开销毁入口，通用 provider 的实例绑定重查与二次 Ref 判型已在历史改动中移出这一链。[receiver 准入](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L2357) [公开销毁准入](godottsx-public-node-destroy-admission-2026-11-10.md)

**实测（已定位的销毁前样本）。** s3／s4 各识别 37／34 个已确认仍在进入 Godot 之前的样本。GodotJS s1／s6 在 receiver 转换、外层分派和 `Object::callp` 的 native 分支前各为 33／32 个。折合前置差为 +5.00／+2.50 µs／周期。a680 的 V8 scope 已由原回调借用，`clear_published_receiver_token` 在 RVA `0x2CC8A94` 调用 `CreateHandle` 从 Global 取得另一个 Local，实际命中 3／2 个取回样本，随后的形状检查另有 2／4 个。该步骤取回 record 当前发布的 wrapper，随后清空 token。复用传入的 receiver 仍需证明其与当前 Global 指向同一对象，不能从同 isolate 或地址证明直接推出。[封存 free 回调](../../.generated-checks/scene-4c01-review-20261119/build-v8_typed_bindings.cpp#L7235) [原 token 失效](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L7495)

**实测及推导。** 原场景走普通 `Object.connect`，没有受管 Signal 记录。销毁前只进入空 vector 的事务入口，该入口的独占样本为 5／0。对受管连接的查询、逐项断开和取消后的恢复只在有记录时执行，空事务的取消仍设置原错误。Godot 的析构在 PREDELETE 之后，原 Runtime 的受管连接事务发生在此前，且取消时能恢复既有连接。回滚需要保留旧 ObjectID、token、journal 和原生挂树状态收敛。原正确性夹具覆盖 Engine-owned 节点取消后恢复 identity、token 与连接，以及 JS-owned 节点取消后保持可用并按真实离树状态继续销毁。本轮能确认的重复局限于 Local 取回和空事务入口，没有第二套完整 receiver 准入或重复的销毁事务。保留原实现。[Signal 前置事务](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp#L6180) [取消销毁夹具](../../tests/helpers/v8-session-lifetime-source.cjs#L33)

## PREDELETE、析构与内存释放

**实测（共同 Host 的源码和链接代码）。** `Object::callp("free")` 和公开 `object_destroy` 都进入同一个 PREDELETE（RVA `0x3664300`），用参数 `0` 调用同一虚析构槽，成功销毁后进入同一个 `Memory::free_static`（RVA `0x35FD530`），最终调用同一个 `HeapFree` 导入。PREDELETE 取消时，两边均跳过析构和最终释放。与原有归类相比，GodotJS s1 中 `Object::callp` 的原生 free 分支 `0x365DF17` 有一个样本应从分派改归原生控制指令。以下使用统一口径，原来的 +42.50／+47.50 µs 修正为 +41.25／+47.50 µs。[Godot `Object::_predelete`](../../.tools/godot-4.6.2-src/core/object/object.cpp#L273) [公开销毁](../../.tools/godot-4.6.2-src/core/extension/gdextension_interface.cpp#L1351) [最终释放](../../.tools/godot-4.6.2-src/core/os/memory.cpp#L191)

**实测（已有原始栈）。** 下表四个进程列为样本数，末两列以 1 ms 间隔和每进程 800 周期折为 a680 减 GodotJS 的 CPU 样本量。PREDELETE、析构、最终释放按实际 caller 返回地址划分。Godot 自身 Object 析构包括尾跳的 `signal_map` 析构，仍沿用同步 binding 回调及 V8 Global 释放已单列的口径。

| 原生阶段 | GodotJS s1 | a680 s3 | a680 s4 | GodotJS s6 | s3 − s1，µs／周期 | s4 − s6，µs／周期 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原生 free 控制指令 | 1 | 8 | 6 | 0 | +8.75 | +7.50 |
| PREDELETE 及 CLEANUP | 8 | 19 | 16 | 13 | +13.75 | +3.75 |
| C++ 析构 | 68 | 86 | 101 | 71 | +22.50 | +37.50 |
| ↳ 节点名 `StringName` 的释放 | 19 | 35 | 33 | 21 | +20.00 | +15.00 |
| ↳ 可定位的基类 Object 析构 | 31 | 28 | 30 | 28 | −3.75 | +2.50 |
| ↳ 其余析构及无法再定位的尾调用 | 18 | 23 | 38 | 22 | +6.25 | +20.00 |
| 最终释放 Node 内存 | 14 | 11 | 21 | 22 | −3.75 | −1.25 |
| **合计** | **91** | **124** | **144** | **106** | **+41.25** | **+47.50** |

**实测与推导（对象状态和分配器）。** 两边各周期创建 512 个普通 `Node3D`，以相同的 `force_readable_name=false`、`internal=0` 挂接，64 个节点连 `tree_exited`，全部脱离后才调用 `free()`。同样的原生自动命名写入 `Node.data.name`。链接代码用偏移 `0x128 + 0xB0` 将 `Node::Data` 的 `StringName::unref`（返回位置 `0x2043866`）对应到 `_validate_child_name` 写入的同一成员。`StringName::unref` 在最后一个引用消失时锁定并撤销驻留名，`PagedAllocator` 析构 `_Data` 时释放字符缓冲，再回收池条目。字符缓冲的 `Memory::free_static` 返回位置 `0x3620C9D` 对应 3／16／17／11 个样本，含共享 CRT 的 `HeapFree` 子栈，折合两对 +16.25／+7.50 µs。基类 Object 的原生连接清理、ObjectDB 移除和绑定数组并未出现类似规模的同向差额。保留自动命名和原生通知，才能维护真实节点在场景树中的可观察语义。[负载](../../tools/windows-v8-canonical-commercial/workload-runtime-source.cjs#L184) [自动命名](../../.tools/godot-4.6.2-src/scene/main/node.cpp#L1515) [StringName 释放](../../.tools/godot-4.6.2-src/core/string/string_name.cpp#L109) [PagedAllocator 回收](../../.tools/godot-4.6.2-src/core/templates/paged_allocator.h#L85)

**未验证（批次与因果）。** a680 自身两次最终 Node 内存释放的样本量相差 12.50 µs／周期，GodotJS 自身相差 10.00 µs／周期。名字释放总量两对同向，字符缓冲释放的 GodotJS 两次也差 10.00 µs／周期。现有 CPU 栈和调度记录缺少逐对象的引用数、分配记录和分配器等待计数。由此可定位额外样本经过的指令，无法分账同一原生路径的命中次数、每次成本和进程环境，也无法拿这批结果逐项解释正式差值 151.344 µs。该链没有确认可安全删掉的 Runtime 完整步骤。封存的 a680 release 和 test-probes 仍与原入库哈希一致，两套 25 场景 × 40 轮报告各有 1,000 项业务结果，清场归零。[原交错诊断](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json) [封存验证](../../.generated-checks/v8-closed-call-regression-20261119/correctness-a680-4Z3bsd/acceptance-audit.json)

## 自动节点名的创建、持有和释放

**实测（真实负载、原生源码及链接代码）。** 两个诊断工程都以普通 `new Node3D()` 构造周转节点。a680 经公开 ClassDB 构造，GodotJS 经模块内 ClassDB 构造。`Node` 初始名称为空。两个 `addChild` 入口把 `Node*` 和相同的 `false, 0` 默认值送进 `Node::add_child`。原生 `_validate_child_name` 由进程内计数器构造 `@Node3D@…`，在 `0x2058B34` 前调用 `StringName(const String&, bool)`，再把驻留引用移入 `data.name`。`_add_child_nocheck` 收到的 `const StringName&` 指向同一成员。该自赋值立即返回，`children.insert` 才复制一份 key 到父节点索引。`remove_child` 以现有成员作查找键。父表元素析构在 `0x115FFC1` 前减去 key 的引用，随后经 `0x115FFCB` 对应的 `Memory::free_static` 释放表元素。脱离后 `data.name` 仍由节点持有。`free()` 进入 `Node::Data` 析构时释放该引用，最后引用触发驻留条目回收和字符缓冲释放。[原生挂接](../../.tools/godot-4.6.2-src/scene/main/node.cpp#L1652) [原生脱离](../../.tools/godot-4.6.2-src/scene/main/node.cpp#L1735) [key 持有与释放](../../.tools/godot-4.6.2-src/core/templates/hash_map.h#L325) [名称引用语义](../../.tools/godot-4.6.2-src/core/string/string_name.cpp#L109)

**由实测推导（绑定层的名称所有权）。** a680 的成对准入、固定签名和 journal 只传指针、类 ID、世代和存活／树状态证明。`V8TypedObjectRecord` 和 `PublicBinding` 不保存节点实例名称。GodotJS 的 `ObjectHandle` 保存类 ID 和 wrapper，Object 参数 Variant 从已验证指针构造。两个构造器使用的 `StringName` 是类名。`getParent` 读 parent 指针并返回已有 wrapper，`connect` 的 `StringName` 是 `tree_exited`，JavaScript 回调只更新计数。实际 a680 诊断引导中另有一次 `rootNode.getName2()` 保留根节点的 JS 字符串用于恢复，发生在周转计时之前，接收者是固定父节点。原循环没有取得或保存任一临时节点的名称或路径。基类 Object 的 binding 通知发生在 `Node::Data` 析构之后。两套桥接均未给这批名称增加创建或持有责任。[a680 记录](../../native/godottsx_runtime/backends/v8/v8_typed_object_arena.h#L227) [公开实例关联](../../native/godottsx_runtime/core/godottsx_public_object_api.cpp#L245) [GodotJS 构造](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_transpiler.h#L291) [GodotJS 记录](../../.generated-checks/godotjs-shared-v8-module/GodotJS/bridge/jsb_object_handle.h#L19) [实际 a680 引导](../../.generated-checks/scene-construct-mirror-20261119-v2/s3/project/sample-game/windows-v8-benchmark/entry.mjs.js#L270)

**实测（同一批原始栈复算）。** 自动命名按返回位置 `0x2058EA9`，父表插入按 `0x204449A`，父表删除按 `0x2062A64`，节点自身名称释放按 `0x2043A92` 与 `0x2043866` 交集定位。每个进程仍为 800 周期和 1 ms 采样，子项包含在上一行阶段内。四份栈都未在父表 key 递减处命中驻留名的最后引用分支。

| 子链 | GodotJS s1 | a680 s3 | a680 s4 | GodotJS s6 | s3 − s1，µs／周期 | s4 − s6，µs／周期 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `addChild` 自动命名 | 106 | 103 | 103 | 107 | −3.75 | −5.00 |
| ↳ 从生成的字符串构造 `StringName` | 47 | 41 | 43 | 56 | −7.50 | −16.25 |
| `addChild` 父表插入 | 47 | 46 | 29 | 40 | −1.25 | −13.75 |
| `removeChild` 父表删除 | 33 | 46 | 43 | 36 | +16.25 | +8.75 |
| ↳ 表元素 key 的引用递减 | 5 | 3 | 3 | 4 | −2.50 | −1.25 |
| ↳ 表元素内存释放 | 14 | 20 | 19 | 13 | +7.50 | +7.50 |
| `free` 中节点自身 `StringName` 释放 | 19 | 35 | 33 | 21 | +20.00 | +15.00 |
| ↳ 节点名字符缓冲释放 | 3 | 16 | 17 | 11 | +16.25 | +7.50 |

**由实测推导。** 两边的调用路径和名称持有者一致，排除本负载中重复创建或缓存节点名的解释。父表 key 与节点自身名称分别用于场景树查找和离树后的名称访问。源码审查没有发现公开 GDExtension Runtime 中可删的整层名称处理。

**未验证。** 同一 GodotJS 的两个进程在名字构造子链已有 47 与 56 个样本，字符缓冲释放为 3 与 11。现有栈量无法比较驻留表布局、实际分配次数或同一次释放的耗时，也无法量化这些因素各自对差值的贡献。[原始栈资格](../../.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json)

## 父表元素和名称字符缓冲的分配器复核

**实测（源码与 b6c6 链接代码）。** 计时前已经挂接 256 个常驻节点。原生父表容量至此至少为 389，负载阈值为 75%。计时内每次只挂一个周转节点，a680 引导多挂的相机也没有跨越扩容阈值。父表插入为新 key 在 `0x2060DE8` 调用 `operator new(32, …)`，由 Godot 进入 CRT `malloc`。`removeChild` 在 `0x115FFC6` 释放同一表元素。

**实测（字符缓冲的配对路径）。** 自动名的 `String(str)` 从空 `CowData<char32_t>` 生长，`0xE698FA` 处传给 `Memory::alloc_static` 的大小是 `24 + 4 × (9 + d)` 字节，`d` 为自动序号的十进制位数。32 位字符数含结尾零，24 字节由封存机器码确认。`StringName::_Data.name` 共享字符缓冲，驻留条目来自独立的 `PagedAllocator`。`Node::Data` 析构将名称的最后一份引用撤销时，`0x3620C98` 把字符指针减去 24 字节所得的原分配地址交给 `Memory::free_static`。这两类块都经过共同 Host 中相同的 CRT 堆句柄槽和 `HeapAlloc`／`HeapFree` 调用点 `0x3E4003E`／`0x3E3E3A6`。[HashMap 分配](../../.tools/godot-4.6.2-src/core/templates/hash_map.h#L205) [CowData 分配](../../.tools/godot-4.6.2-src/core/templates/cowdata.h#L465) [CowData 释放](../../.tools/godot-4.6.2-src/core/templates/cowdata.h#L226)

**由实测推导（逻辑次数）。** 正常成功路径每个周转节点各产生一次父表元素分配／释放和一次自动名字符缓冲分配／释放。原诊断每进程 `20 × 40 × 512` 个周转节点，两类各 409,600 对。每次命名持有的驻留条目回收到池，页分配次数与字符块次数分开。这个计数来自业务执行合同和代码路径。CRT 重试、实际字节分布、内部堆操作数和地址复用还需要逐笔事件。

**实测（原始栈按分配、释放调用点重新划分）。** 进程列为样本个数，括号内为可定位到 Windows 堆函数内的样本。末列两组为 a680 减 GodotJS，单位为原有 1 ms 采样折合的每周期 CPU 样本量。

| 路径 | GodotJS s1 | a680 s3 | a680 s4 | GodotJS s6 | 两对差值，µs／周期 |
| --- | ---: | ---: | ---: | ---: | ---: |
| 父表元素分配 | 18（16） | 21（20） | 11（8） | 17（15） | +3.75／−7.50 |
| 父表元素释放 | 14（12） | 20（19） | 19（18） | 13（11） | +7.50／+7.50 |
| 名称字符缓冲分配 | 17（17） | 20（19） | 21（20） | 24（24） | +3.75／−3.75 |
| 名称字符缓冲释放 | 3（3） | 16（14） | 17（16） | 11（9） | +16.25／+7.50 |

**未验证。** 两对释放的样本差方向一致，分配差换向。同一 a680 进程间的父表分配差为 10 个样本，同一 GodotJS 进程间的名称字符释放差为 8 个。原采集只有 CPU `Profile` 等事件，在同一热分支采样多无法区分调用时间、地址复用、实际堆操作数和进程波动。这四条链没有找到 Runtime 能安全删除的完整职责。[原诊断计划](../../.generated-checks/scene-construct-mirror-20261119-v2/plan.json)

### 待授权的四进程分配与释放对照

1. 固定 `GodotJS → a680bf95 weak → a680bf95 weak → GodotJS`、b6c6 Host／V8 13.6.233.17。仅执行原 `scene_churn` 的逐节点顺序，20 个原热身窗口和 4 个采集窗口，每窗口 40 周期。每进程覆盖 81,920 个被测节点。复用原超时，保留失败，不重试或补采。
2. 授权后先用独立合成夹具验证外部插装的入口／返回配对、计时分辨率和空探针开销。DynamoRIO 的指令插装在四处来源标记范围内，仅围绕已确认的 `HeapAlloc`／`HeapFree` 指令成对读时钟。保留原 Host、Runtime 和引擎文件。每轮记录请求字节、成功与失败次数、进程内地址配对与复用、单次经过时间的均值及分位。用预分配的记录空间，落盘上限 64 MiB。首对若业务校验失败、归属不清或记录不完整，保留记录并停。[DynamoRIO 指令插装](https://dynamorio.org/page_drmgr.html) [Windows 高分辨率时钟](https://learn.microsoft.com/en-us/windows/win32/sysinfo/acquiring-high-resolution-time-stamps)
3. 用同尺寸的配对事件区分额外次数与单次差。单次差需两对同向，而且大于空探针抖动及同版两进程之间的变化，才记为本批可复现。否则保留未验证。探针下的经过时间用于归因，正式门槛继续使用原合同。找到实证 Runtime 额外职责和安全删除证明才进入源码改动及原正确性和非计时复验。

## 决定

保留 a680bf95。按原 GodotJS 耗时固定的预算算术，达到点估计门槛还需减少 70.343 µs／周期，约占当前 GodotTSX 耗时 3.97%。可删除步骤的独占占比 `f` 仍未知，不能通过原生样本、分派差值或空探测计数许诺这个幅度。现有证据支持公开 GDExtension、原生命周期合同、Windows 可选 speed 和原包体继续共存。平台冻结范围保持，成熟基线的 TS 构建、诊断和回收能力仍适用。本轮结束于已有证据能证明的边界，Runtime 保持原版，原正确性与完整非计时资格继续由同一封存产物的复验承载。[封存产物复验](../../.generated-checks/v8-closed-call-regression-20261119/correctness-a680-4Z3bsd/acceptance-audit.json)
