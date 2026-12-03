# JsBradge 目标架构与静态成本模型

**2026-10-30 最新状态（优先于下文历史 Host 限制）：** 默认使用官方 Godot 编辑器／官方导出模板和公开 GDExtension。Windows V8 speed 已实际迁移为 b947 release／67fc probes，在官方4.6.2上完成原正确性、两库完整非计时、TS脚本槽工程及官方模板导出验收；独立包已产出。新DLL正式性能和长期未测，c88a的定制Host资格不能转授。当前事实见Windows状态93.221及[迁移验收结果](../../artifacts/windows-v8-public-gdextension/20261030-02/验收结果.md)，设计与成本见[实施合同](jsbradge-public-gdextension-implementation-2026-10-30.md)。不到万不得已，不自行编译或定制Godot；引擎例外仍须证明公开接口缺口、说明最小改动和成本并取得针对性批准。

**设计日期：2026-09-07；当前更新：2026-09-14。18.23可选speed公共容器入口去重的实现、专项验证及d90正式性能结果分别见Windows状态第五十三、五十四节；正式结果显示局部容器族通过，但整体仍未追平。不得把结构减法或汇总比值差当作组件成本或追平证明。旧0cd／880结果保留，不继承、不拼接。**

本文取代本文件之前的“最终架构”正文。旧稿已按原始字节归档到 [历史副本](../../.generated-checks/architecture-history/20260907-before-independent-design-b2fce88dd077.md)，SHA-256 为 b2fce88dd077dbfca3bed5dac74dd65347a2fc5537b63225b4eecbb2949495a2；它只用于追溯，不再作为执行指令。既有源码、脏工作树和正式样本均保留。

## 0. 结论、授权与证据口径

**由实测推导（设计选择）：** 主案是“Godot 生命周期优先 + 不可变绑定计划 + 共享 typed 调用器”。普通 callback 必须独立满足成本预算；Fast API 只为已证明适用的调用提供可选入口；兼容 API 与显式批量 API 共享同一套转换与生命周期语义。

**2026-09-08 用户补充的设计约束：** 凡主动增加运行包代码或静态数据以换取速度的优化，必须作为可选构建模式。采用 compact（紧凑，统一默认）与 speed（速度优先，PC 可显式选择）两种 profile；PC 可不设硬包体上限，但不免除体积、内存、构建成本和正确性核算。具体合同见 8.2.1；该目标的 Windows 首批构建选项和 native 准备内核已按第十五节接入，实际构建／验证状态只见 Windows 状态第二十五节；不能将首批实现视为全部特化能力或性能已闭合。

这不是“全面静态”和“全面 Variant”二选一，更不是恢复一条慢路径后逐接口试删代码。当前主案先保留公开生命周期与 GC 兼容性，删除可证明重复的绑定发现、元数据复制与转运代码；所有权同步能否离开热路径必须单独证明，不再把删除孤儿 GC 当成实现前提。

**D1 当前执行口径：业务销毁与桥接回收职责分开。** 用户确认按最新推荐推进；业务表达销毁/场景寿命，引擎与框架自动处理实际销毁、wrapper、句柄、引用计数、失效与队列。**不取消现有孤儿 Node GC 兜底。** 这次确认不能解释为批准删除已有 GC 行为，也不能据此承诺所有权轮询已可完全删除。

证据只分三类：

- **实测：** 已保存的运行结果，或已读取的源码/官方资料。源码核验不冒充动态测试。
- **由实测推导：** 写出依据、前提和推导范围的判断；“结构步骤减少”不等于“保证某个纳秒数”。
- **未验证假设：** 尚未完成语义、实现或性能验证，不进入产品承诺。

当前实现事实仍只以 [Windows 状态](windows-v8-runtime-status.md) 为准。旧 d23ecd7e、ce03a7a6、a322、0cbf6776 的正式结果分别保留于第二十三、三十一、三十三、三十九节；最近 8bb5ad92 speed 的完整正式结果、SHA、复算与边界见第四十一节，单次授权已消耗，不重试、不补样。第 1–10 节为目标设计，后续各节为实施合同；不能以功能、诊断或包体通过代替正式性能通过，也不把某次失败当成要求用户重新裁决目标。

边界保持：main@c17d2846 不动；研发分支 codex/full-commercial-framework@040349fd 的脏成果保留；不迁移 GodotJS；Windows V8 唯一活动。Android、微信、抖音继续冻结；iOS/macOS/JSC/Node.js 原生后端不进入本阶段。不恢复 ABI 4 InstanceBindingLifetimeInterest、listener/route/observer 叠补丁、per-thunk PIC、owner-thread 无锁 ObjectDB、stable record 缓存变体、引擎状态镜像、PAPI、字符串 op、JSON 分发、GDScript 业务 fallback 或单 API benchmark 特调。“通用稳定领先 GodotJS 20%”仍是永久 No-Go，不重新论证。

## 1. 本轮必须更正的事实

| 旧判断 | 本轮核验 | 状态与影响 |
| --- | --- | --- |
| GodotJS receiver 只读一次指针 | js_to_gd_obj 还调用 verify_object，后者进入 ObjectDB.has_object | **实测（G1/G2）：** 不能把参照的必要检查删出成本比较 |
| GodotJS 和 JsBradge 只差身份表实现，Node GC 语义相同 | 固定参照对非 RefCounted 以 external_rc=1 绑定强 Global；JsBradge 还实现离树 Node 弱 GC 销毁及挂树强弱切换 | **实测（G1/J1）：** 所有权是产品取舍，不是无成本实现细节 |
| V8 Fast API 没有 fallback 字段，因此不能正确抛错 | 13.6.233.17 lowering 有 PropagateException；官方 fast-api-calls-throw.js 检查优化调用抛错，fast_count=1、slow_count=0；d8 native 测试直接 ThrowError | **实测（V1–V3）：** “不能抛异常”的绝对结论撤销，不代表任意 Godot 调用均可进入 fast |
| typed/ptrcall 对所有类型必然比 Variant 少工作 | Array 默认构造分配 ArrayPrivate；ptrcall 的非平凡输出需要符合其 encode/赋值契约的存储。复杂返回可能引入额外构造 | **实测（G3/J3）：** codec 需逐类型核算，不能用“typed”一词证明更快 |
| 零参数调用会初始化整批 16 个 Variant | 当前 CallFrame 与 ArgumentSnapshot 使用原始存储，按 push/emplace placement-new；零实参不构造这些参数元素 | **实测（J2）：** 不能用结构体容量推导构造次数或耗时 |
| 静态生成源码缩小多少，DLL 就缩小多少 | V8、godot-cpp、链接折叠、元数据、专用代码都影响产物 | **未验证：** 不从行数或签名数推导 MB |
| Windows DLL 约 77.6 MiB，因此 WASM 包必不可发 | Windows 与 WASM 是不同产物和边界 | **由实测推导：** 两端必须分开核算，不能跨产物推结论 |

**实测：** 当前 400,000 次 Vector3 诊断的 callBuiltinMethodCount=0，确认的是 generated JS 本地 fast facade 路由；不是 native 跨界成本，也不是完整数学语义等价证明。[原探针与平台证据](jsbradge-platform-assumption-verification-2026-09-04.md) 仍保留。

**实测（固定参照）：** 本地 GodotJS 为 b1d8b3f4d4688d216657364ddc53db0813444411 且此次检查工作树干净。它是当前参照快照，不代表所有 GodotJS 版本，也不能替代 JsBradge 自己的并发、ABA、方法借用及关闭证明。

## 2. 主案的职责边界

~~~text
Godot API 元数据 + native ABI + 项目 profile
              ↓ 构建/注册
        不可变 BindingPlan
              ↓
兼容 API ─ 普通 callback ─ 共享 codec / 选定 invoker ─ 现有 Host ─ Godot
              ↑                    ↑
        受限 Fast 入口       显式批量 API
              └──── 同一对象/值/错误语义 ────┘
~~~

- **绑定计划层：** 决定调用目标、ABI、默认参数、转换、返回与路线；不保存引擎业务状态。
- **调用层：** 执行已确定的计划，不做重载列表复制与通用注册查询。确有动态语义的 API 进入明确的对应路径。
- **生命周期层：** 负责唯一 identity、有效性、所有权、失效和回收；同步成本单独记账，不能混入参数转运成本后凭整体数字猜测其可删性。
- **Host：** 保留当前 required C ABI、能力验证和实际引擎调用边界。不能把“删掉 Host 自定义 adapter”写成“删掉引擎跨界”。
- **工具层：** 类型声明、profile、provenance、错误映射、reload/rollback 与审计；开发资产不全部装入运行包。

不新增第二个对象身份索引，不迁移 GodotJS 工程，不建设通用命令虚拟机。

### 2.1 D1：业务销毁与桥接回收职责（当前采用）

**已确认的推荐范围：** 用户只负责“敌人死亡、窗口关闭、关卡退出”等业务生命周期，不负责配对 native 引用、释放每个 wrapper 或维护 Root/Weak 状态。父节点/场景承担的销毁不要求业务逐个释放子对象；remove_child/removeFromParent 不是销毁指令。

| 类别 | 业务侧责任 | 框架/引擎责任 |
| --- | --- | --- |
| 场景/父节点持有的 Node | 表达场景切换或显式销毁意图 | 执行销毁和子树级联，旧 wrapper 自动失效 |
| JS 创建的离树孤儿 Node | 保持原有使用约定；可显式 free/queue_free | 本批保留现有 GC 兜底，不要求额外内存记账 |
| RefCounted | 使用正常 API，不手动维护引用计数 | 精确桥接 native 引用与 GC，保持现有 strong/weak/最终释放协议 |
| 借用/Engine-owned 对象 | 不因一次 get 返回就额外 free | 不误取所有权，清理 wrapper/句柄不误删 native 对象 |
| JS 值、容器 wrapper、ScriptInstance | 按既有公开语义使用 | 管理内部回收、必要 roots、失效与 reload 状态 |

pointer map + 弱引用继续作为身份结构，必要生命周期 roots 不成为另一套 identity 缓存。当前存储及孤儿 GC、Ref transition、teardown 用例保持，不让“优化成功”建立在偷偷移除功能之上。

**行业事实与取舍分开：** Godot、Unity、Cocos 都有显式销毁场景对象的 API；这证明业务销毁意图是正常责任，但不能推出必须删除 JsBradge 已有的孤儿 GC 兜底。这里的父子寿命责任也不等于 Godot Node.owner 的序列化归属字段。

**旧 D1 提案不再是主案强制条件。** 如果将来单独批准“非 Ref Node 不由 GC 销毁、JS root 只随 native 寿命变化”，其确实能移除附加的 attached 状态推断；但目前没有该授权，成本预算仍必须计入现行 GC 语义所需的同步。

**未验证假设：** 在保留当前 GC/expando/root 契约时，哪些生命周期同步可按明确的变化事件、调用效果或冷边界执行。不能仅凭 is_const 标签删查询，也不能宣称保持全部原行为却免费获得旧 D1 的零查询成本。不引入新的 listener/observer、第四种身份缓存或逐 API 特调。

### 2.2 已比较但不选择的终态

| 候选 | 不作为主案的理由 |
| --- | --- |
| 所有平台强制全面静态 + 尽量扩大 Fast 覆盖 | 类型签名不能替代效果与错误契约；普通回调的成本不能依赖 JIT 入口遮盖。这里否决的是跨平台唯一默认，不否决 8.2.1 中 PC 用户显式选择的增量静态生成；Fast 准入另行保持 |
| 只保留全动态 Variant | 可以是稳定基线，但放弃已有可通用的 scalar/flat/packed codec；不能证明它是所有类型的最优选择 |
| 仅凭 is_const 标签省掉全部生命周期同步 | 标签不足以覆盖间接修改、重入和 GC；保留 GC 兼容性不等于这种删法已经成立 |
| 把整个 Runtime 移入 Godot 只为省 DLL 跳转 | 会增加引擎交付耦合；现有 Host/raw ptrcall 已提供窄边界，尚无证据说明搬家能消除主要多余步骤 |
| 用 batch 替代普通 API 性能验收 | 改变业务写法与可观察时序，不能解决普通方法、identity 或容器往返的正确性与成本 |

上述均为基于当前源码与合同的设计取舍，不是新的平台或候选实现；本轮不并行建设这些方案。

## 3. BindingPlan：编译期选路，调用期不再发现绑定

每个公开 API 绑定一个不可变计划，至少包括：

~~~text
session/ABI fingerprint、declaring type、调用种类（instance/static/vararg）
已解析 MethodBind/Host handle
实参数量与 undefined/default 策略
参数的 native 编码类型、对齐、JS 表示、构造/析构和约束
返回值 codec 与构造/持有/释放规则
一个编译期选定的 invoker（typed 或 Variant）
仅用于 Fast 准入的版本/效果/错误证据
~~~

1. JS Function 的 callback data 经现有 callback-slot/token 验证后直接指向计划。不经 method ID → 字符串 → MethodBind 回查。当前 generated thunk 本已缓存 MethodBind，这一点是“新路径不得退步”，不是新增收益。
2. 单一 Godot 方法无需每次复制 V8DirectMethodDispatchSnapshot 或遍历无关候选。继承、别名与参数数量选择在注册期形成确定规则；确需按值分派的情况仍有显式判定，不谎称所有重载均可提前消除。
3. native 固定签名可以有 JS 默认参数。例如“JS 零实参”不等于“native 零参数”；默认 bool 等仍须按目标 ABI 填充。可变默认值的共享/复制语义必须与引擎一致。
4. ABI 以 Godot PtrToArg/Host 已验证契约为准，不能照 C++ 拼写 memcpy。int 元信息、Number/BigInt 策略、real_t 单双精度、指针宽度、TypedArray 类型约束均需记录。
5. 标量和固定值优先使用按签名共享的 native slots；真实 Variant、变参及尚未证明合适的复杂类型可采用已批准范围内的 MethodBind + Variant 基线。每个 API 在一个发行 profile 内只选择一条 native 路线；后续优先通过公开 GDExtension 执行，不增加按调用猜测的 Host／stock 双路切换。
6. 参数按公开语义顺序转换。输入转换可以执行 getter/valueOf/proxy，必须保持异常与副作用顺序；不能以“先扫所有参数方便验证”改变该顺序。
7. 将构造/析构与错误清理固化在 codec 中。不能默认把所有返回存储当零字节 buffer，特别是 Array、String、Variant 等非平凡类型。
8. 不在每个 API 再生成一套完整通用框架。compact 中共享代码规模随 codec/ABI 形状增长，方法名、ID、默认值和约束主要是数据；speed 可选择更广的签名特化、逐 API stub 和内联，但仅生成通过同一语义资格的执行代码，不复制生命周期框架。所有额外代码按 8.2.1 单独计费，未选中不得进入 compact 产物。

### 3.1 计划生命周期与 reload 的线性化点

**由实测推导（条件证明）：** callback-slot 的内存稳定性不等于 payload 生命周期。一次 native 入口需建立 owner-thread InvocationScope，确认 session/slot/epoch 有效，并把当前计划借用到返回/异常展开结束。

- 同一 Runtime 的 reload/close 若发生在活动 invocation 内，返回明确 BUSY/重入拒绝，不隐式等待自己、不销毁当前 isolate，也不把未执行的 reload 报为成功。
- 深度归零、入口关闭后才能交换/释放计划 payload；旧 JS 函数留下的 callback token 按 epoch/tombstone 拒绝。
- 继续复用已有 callback-slot 生命周期约束，不复活 per-thunk PIC 或长期 TLS arena 缓存。
- 该 scope 保护的是 Runtime/计划，不是给每个 Godot Object 加 native lifetime pin。
- 计划不可变也不等于 native MethodBind 永远有效。受控 TS/JS reload 与外部 native GDExtension 模块卸载是不同事件；后者若不能阻止活动调用、撤销旧句柄并重新解析，就不在该 profile 的支持合同内，不能仅检查 Runtime epoch 后继续使用悬空 MethodBind。当前普通引擎模块的进程期句柄不能被类推成所有插件句柄。

**未验证：** 现有全部 JS/native 回调入口能否统一覆盖该 scope，及与现有同步 reload 返回契约是否完全一致。这是实现准入项 P1，不是可以留给 benchmark 判断的事情。

### 3.2 P1 的明确状态协议

区分两种借用：JS activation 保护正在使用的 isolate/context，native plan lease 保护当前 callback 读取的 BindingPlan。只保护后者仍可能在 JS 正在执行、但暂时没有 native 方法调用时销毁 isolate。

~~~text
READY
  → 外部 JS activation / native plan lease（可嵌套，异常展开同样归还）
  → 有借用时 close/reload 返回 BUSY，不改 session/plan/epoch/bundle-ready
  → 无借用时关闭外部入口，进入 QUIESCING
QUIESCING（旧 payload 仍有效）
  → 受控 cleanup 可以执行内部 JS activation，不能冒充已关闭
  → detach 未来生产者；等待已有 Host callback 退出；完成合法队列清理
  → activation=0 且 lease=0 且 producer 已关闭且 in-flight=0 且 queue 已排空
  → tombstone 旧 callback payload，再销毁 isolate/存储，进入 CLOSED
CLOSED
  → 新 epoch 的 STARTING；bootstrap 只允许内部 activation
  → 成功提交 READY；失败先完整关闭 candidate，rollback 也创建新 epoch
~~~

- BUSY 可以记录拒绝诊断，但不能先清空实例/句柄/元数据再返回错误。现有 dispose_runtime 返回 void，也必须在高层控制入口拒绝执行并保留原状态，不能只让最底层 V8Runtime::dispose 提前 return。
- scope 必须包住可能执行 JS 的前置 drain、函数查找 getter、参数转换、Script::Run/Function::Call、后置 microtask、结果 toJSON/错误字符串转换，以及相关 HandleScope/ContextScope 的使用期；不只包住 Function::Call 那一行。
- cleanup/bootstrap 的内部 capability 来自 loader/关闭协议，不是 JS 可传入的布尔参数。它允许必要内部回调，但不会重新开放任意外部入口。
- 旧 epoch 不因 rollback 恢复，旧 JS token 不得重新有效。callback slot 的 tombstone 存储寿命与 payload 的释放是不同事件。
- 本协议不自动保护外部 C++ 绕过入口 memdelete Runtime owner，也不把“in-flight 恰好为零的一次观察”当作生产者永远关闭；这些需要 P2 的真实宿主边界证明。

**由实测推导（协议条件下的归纳）：** 初始状态没有借用；每次进入都在 payload 存活且 epoch 有效时记录借用，退出只归还当前借用。唯一释放转换要求所有使用者/生产者退出，故活动帧不能失去 payload。epoch 只在旧 session 已关闭后前进，故旧 token 不能在新 session 中通过。此结论依赖所有真实入口和释放入口均遵守协议，不能由协议本身证明接线完整性。

### 3.3 P1 的当前源码接线账本

| 入口/释放面 | 已读源码 | 必须覆盖的范围 |
| --- | --- | --- |
| evaluate | v8_runtime.cpp:814 | 首次 drain、Compile/Run、后置 drain 与最终值转换 |
| call_function / TS dispatch | v8_runtime.cpp:853；jsbradge_runtime.cpp:536、2461 | 全局函数查找、参数转换、调用、microtask、结果 stringify |
| Signal/Callable 直接进入 JS | v8_typed_bindings.cpp 的 V8JsFunctionCallable::invoke_function | 绕过 call_function 的直接 Function::Call 也需 activation |
| API callback/参数 getter | v8_typed_bindings.cpp 的普通 method/property callback | callback data 借用以及转换后继续读取计划的整个区间 |
| reload 控制 | jsbradge_runtime.cpp:2764 | reload_in_progress 只表示已有 reload 事务，不替代 activation/lease 检查 |
| dispose 控制 | jsbradge_runtime.cpp:5171、teardown_backend_session | 任何清理开始前做准入拒绝；不能在底层拒绝后继续清高层状态 |
| payload 与 isolate 释放 | v8_typed_object_arena.cpp:4159、4184；v8_runtime.cpp:1664 | direct data.clear、payload tombstone、Global/Context/Isolate 销毁均属于同一关闭协议 |
| inspector/内部回调/native owner 析构 | 尚需逐入口补全 | 不把上表已读入口当成全量完成，不据此直接删除 snapshot |

上表是生命周期覆盖账本，不是 method_call 的耗时分解。call_function 中已有的高层 payload JSON 处理包住整个 JS 入口，不能当成每一次 Godot 方法调用都在 JSON 往返，也不是本方案新增 JSON 分发。

### 3.4 P1 有限模型结果与未闭合边界

**实测（只运行设计模型）：** tests/v8-binding-plan-lifetime-model.cjs 不启动 Godot，不读写 Runtime 状态，不计时。其深度上限为 3、三个抽象 epoch 标签、至多一个模型内 Host 回调并发，遍历 355 个状态、1,228 条转换；84 个 BUSY 拒绝保持模型状态不变，没有发现协议不变量反例。

两项故意破坏得到反例：缺借用保护时 enter_external_js → unsafe_dispose_while_active 让活动帧失去 payload；缺 epoch 验证时 close → detach → dispose → 新 session → commit 之后旧 token 被接受。模型输出明确 runtimeValidated=false、timingClaim=null；epoch 标签 0/1/2 不是生产 token 的合法值声明。

**未验证：** 有限遍历不是无限状态证明、真实线程调度证明或 Runtime 动态验证；模型把 detach/drain 抽象成 P2 已正确完成的事件，也不证明终止性、所有入口已接线或当前源码必然触发上述反例。模型阶段没有修改 Runtime；后续第十一节才用实际 entered 区间与关闭准入落实有限接线和 snapshot 减法。P2 全交错与 P3 集成资格不能由该模型代替，Fast 仍不重开。

## 4. 四条必须成立的完整调用路径

### 4.1 普通标量/固定签名方法

~~~text
普通 V8 callback
→ session + callback token/BindingPlan 验证
→ 捕获 receiver 与 Object 参数的 token（不先解引用未知地址）
→ 按计划解码，补默认值，构造实际需要的 native slots
→ 转换结束后验证 native 对象的地址归属/session/generation/alive/type
→ 一次选定的 Host ptrcall
→ 完成现行生命周期契约仍要求的后处理（未证明可删的同步保留）
→ 按返回 codec 写入 JS，销毁本次临时值，退出 scope
~~~

正常标量路径的结构预算：

| 步骤 | 预算/约束 |
| --- | --- |
| JS → native | 1 次普通 callback；不依赖 JIT 是否已优化 |
| 绑定发现、元数据列表复制 | 热调用 0 次 |
| 参数元素构造 | 按实际 native 参数数，不按 MAX_ARGS 上限 |
| 对象检查 | 每个参与对象在最后可能执行 JS 的转换之后有效验证；不跨可重入点复用旧结论 |
| 引擎方法执行 | 1 次，不把失败静默变成 0/false |
| Node 所有权同步 | 保留当前契约；每项删除必须有时序/效果证明，不预设热路径为 0 次 |
| 返回值处理 | 一次正确 codec；必要的 V8 Number/对象分配不谎称为零 |

不承诺 native glue 的减少等于所有 JS 堆分配为零；也不把一次校验扩展成“调用期间原生对象永远不会死”。

### 4.2 Object 返回与 identity

~~~text
普通 callback + 参数/receiver 验证
→ 引擎返回 native Object
→ RefCounted 返回若需要，立即取得受控引用
→ 唯一 pointer map 短临界区 lookup
  → hit：确认记录状态，取得既有 Global 的 Local，退出锁
  → miss：解析动态 native 类型、创建受控 wrapper/record、attach 通知、发布唯一表项
→ 返回；释放仅用于本次转交的临时引用
~~~

- 命中不先创建 godot-cpp wrapper，不再用 Object.get_instance_binding 作每次热 identity 查询。
- miss 不调用用户 JS constructor 来“重建”引擎对象；prototype/类型绑定来自受控注册计划。
- 已有 ScriptInstance/Behaviour 关联必须先按现行身份合同复用其已发布的 native wrapper；不能因 native 类型物化而发布第二个 active identity，也不能擅自把业务实例与 native wrapper 合并。跨线程加载形成的未完成脚本实例关联属于冷路径事务，不能跳过它取得命中数字。
- weak Global 已清空而 native 对象仍存活时，允许冷重建 wrapper，但要避免两个 active identity 同时发布。现存强 JS 引用期间的 === 必须保持。
- pointer map 使用有同步保护的成熟结构。地址只是索引，session/generation/ObjectID 或等价寿命凭据决定是否同一生命周期；不构造 owner-thread 无锁 ObjectDB。
- map 锁只保护表和记录读取，不能宣称锁住了 Godot 本体的析构；不得持 map 锁调用 Host、Godot、JS 或析构任意用户可回调值。

### 4.3 容器与 TypedArray 往返

~~~text
捕获并验证容器 wrapper/token
→ 构造本次独立有效的 native 值/引用（按类型的 alias/COW 语义）
→ 一次引擎调用
→ 将返回值交给唯一 native-value wrapper/arena 所有者
→ 临时值按逆序清理；既有 .dispose/失效语义保持
~~~

**实测（G3/J3）：** GraphEdit.connections 实际调用 set_connections 与 _get_connection_list；getter 在引擎中创建新 TypedArray。JsBradge 当前还默认构造返回存储，然后转换为 Variant 返回。不能把这个 getter 的新对象替换成输入数组，也不能按“内容同为空”做 identity 缓存。

**由实测推导：** Array/Dictionary 的共享、PackedArray 的 COW、TypedArray 的约束，以及 JS wrapper 的 === 是不同契约，不能混用。V8 Local 保持 JS wrapper 存活，不阻止用户在重入中显式 .dispose；跨可重入点需要保值的 native 引用/快照，不能只借 record 内裸指针。

typed 不作为复杂返回的宗教：先列出具体构造、赋值、引用增减、约束转换、wrapper 物化和清理步骤，再在构建期选择 invoker。Variant 基线可能更合适，不允许为了“全 ptrcall”增加生命周期层。参数 frame 使用 raw storage 的事实也意味着不能凭结构体大小估算当前分配成本。

### 4.4 free、级联销毁与重入

~~~text
显式 free：验证 → Alive 转 Disposing → Host destroy
  → 成功：native 通知确认 → Dead/tombstone → 同步撤销身份索引 → 延迟回收
  → 拒绝：恢复原 token、generation、alive/root 与连接状态 → 返回原错误

原生销毁通知：发布 Dead + 从 pointer map 撤销旧生命周期
  → 入队 owner-thread 的 V8/资源清理
  → 队列与调用引用满足回收条件后推进 generation、复用存储
~~~

- 逻辑失效不能等待下一帧；清理与内存回收可以延迟。
- 同步 JS 回调可能销毁 receiver、参数或后续 batch target。native 调用后不得无验证地继续解引用之前捕获的对象。
- 失败回滚必须恢复 JS 可见 token，不能只恢复 C++ record 后留下一个永久 tombstone 的存活对象。
- self/parent/cascade、转换 getter 内 free+重建、重复 free、RefCounted.free 拒绝都必须作为非计时契约用例。
- 未确认 native 销毁成功，不推进 generation 或提交回收；已经发生的 Godot 副作用也不能靠重复慢调用伪装回滚。

## 5. 安全证明的范围，不用“成熟实现”替代证明

**由实测推导（必须落实的不变量）：**

1. Runtime/计划：所有 JS 入口有有效 session；活动调用阻止相关 payload/isolate 被关闭。
2. receiver：每个 native 解引用前，token 的归属、epoch/generation、alive、类型成立；I3 清空仍保留，但不是代替这些检查的万能前提。
3. ABA：native free 通知同步撤销旧索引；地址复用不能让旧 token 命中新生命周期；发布/撤销与 map 同步协议有明确线性化点。
4. GC：V8 first-pass 只做其允许的 handle 操作及受控入队；释放 native 引用和可能进入 JS 的析构放在合法 owner-thread 边界。
5. 锁序：map 临界区不进入 Host/JS；native 回调不从后台线程操作 V8；session in-flight 归零前不卸载 Runtime。
6. RefCounted：保留恰好一份 wrapper native 引用、外部引用变更与 strong/weak 切换的专用协议；不能为减小查询成本把全部 Ref wrapper 改成永久强 root，造成循环。
7. typed slots：所有正常、抛错、重入、部分转换失败路径恰好析构已构造元素一次；返回 Ref 的转交前不能撤掉最后一份引用。
8. teardown：borrowed native 对象不误删，所有索引/绑定/队列/脚本记录按关闭契约归零；父子级联不会重复销毁。

**无法由绑定层单独保证的情况：** 任意外部 C++ 线程在一次合法性检查之后、ptrcall 正在使用对象时直接 memdelete 同一对象。一个 map 读写锁或 atomic alive 都不会自动阻止它。遵守 Godot 的线程与生命周期契约是输入条件；如果产品要求额外保证这种并发，当前边界内不能宣称已解决，应 No-Go/提出明确的宿主契约变更，而不是暗增 pin、RCU 或监听层。Godot 官方也不把活动 SceneTree 定义为线程安全。[官方线程边界](https://docs.godotengine.org/en/stable/tutorials/performance/thread_safe_apis.html)

**未验证（P2）：** 跨线程 native free / Ref transition 与 V8 GC、close 的全部交错证明尚未完成；尤其不能把“回调已入队”当成 strong/weak root 及时生效。现有测试是资产，不是对所有交错的数学证明。P2 未闭合的能力不能进入发布声明。

## 6. Fast API 的真实版本契约

**实测：** V8 13.6.233.17 的 FastApiCallbackOptions 含 isolate 与 data，没有旧示例的 fallback 字段；但 lowering 检测 pending exception 并调用 PropagateException，官方回归验证了不调用 slow callback 的 fast 抛错。因此撤销“Fast API 不能抛异常”的绝对结论。[V8 官方抛错测试](https://github.com/v8/v8/blob/13.6.233.17/test/mjsunit/compiler/fast-api-calls-throw.js)

**由实测推导：** 不能据此反推所有 V8/JavaScript 操作都获准在 Fast callback 中执行。终态的 fast 准入是“ABI 签名 + 成功路径的行为证明 + 当前 backend 能力 + 错误/数值语义等价”，不是方法名白名单，也不是仅凭 is_const。

- 可能同步进入 JS 的 Godot 调用，默认普通 callback；签名是标量并不能证明无回调。
- 对已审核的路径，研究使用本版本支持的异常通道；失败必须抛正确错误，不能默默返回 0/false，也不能在有副作用后再执行一遍 slow。
- ordinary/fast 共用同一 BindingPlan 与 native/codec 语义；优化层级变化不能改变调用结果或错误。
- Object/String 返回仍按所用版本的 CFunction 返回能力处理，不能用 raw pointer 暴露替代 JS 对象 identity。
- 进入率只描述特定输入与 JIT 状态，不代表 API 面覆盖率；不以“Fast 覆盖越广”作为产品目标。

**当前不重开 Fast API。** 现有隔离仍是未通过安全资格审核时的过渡措施，不是永久技术结论；本轮也未运行官方 d8 测试或证明它与本项目二进制集成等价。P3 必须完成合法/非法 receiver、数值边界、抛错栈、重入、GC 压力、不同优化阶段的非计时一致性验证。

## 7. 两层 API、值类型与批量内存契约

两层 API 的产品承诺保持：兼容 API 是完整默认面，不被降格为“只能写冷代码”；batch 只用于同类型、多对象、允许显式提交的循环，不用它掩盖普通方法或容器缺陷。

**由实测推导（设计约束）：**

- 延续显式 flush/read barrier、固定容量背压、前缀提交、commandIndex/elementIndex 错误和逐元素临近调用校验。
- 兼容 API 不隐式 flush；也不在每次兼容调用里检查是否有 batch。
- v1 输入在追加时复制进私有固定容量缓冲；executing 期间不仅拒绝再次 flush，也拒绝 clear、追加、dispose 等对同一 batch 的修改。
- 输出使用受控 staging，在规定的返回/错误边界检查用户 out buffer 仍有效后复制已完成前缀。明确：引擎回调能看到已完成的引擎写入，不能提前假定看到尚未提交回写的 JS out buffer。
- 输入/输出 alias、detach、ResizableArrayBuffer、SharedArrayBuffer 与 transfer 必须显式定义；v1 不承诺零拷贝。同步调用期间“借用指针”不足以证明重入期间安全。
- 多次同属性写不擅自合并成一次，因为 setter 通知与回调次数属于语义；N 次 Godot 操作仍是 N 次。
- 本节是对尚未实现提案的缓冲语义细化；与旧提案不一致之处需在公开 API 冻结前确认，不直接实施。

Layer 0 的 generated JS 本地 fast facade 只保留经 Godot 差分语料证明的纯操作。real_t 精度、NaN/Infinity、负零、退化输入和错误语义未闭合时，不能拿 builtin benchmark 优势替代兼容性证据；不另维护小游戏手写数学库。相关原始诊断见 [旧成本记录](jsbradge-layer1-layer3-design-cost-model-2026-09-04.md)。

## 8. 五维成本与八问账本

### 8.1 删除的完整步骤与通用性

| 改变 | 完整步骤减法 | 不能删除/需要付出的成本 |
| --- | --- | --- |
| 不可变计划 + 共享 adapter | 单目标调用的分发元数据复制、无关候选循环、重复通用转运代码生成 | slot/session 检查、参数约束、真正的动态分派与计划寿命保护 |
| D1 职责分离与兼容性保留 | 不计入未经证明的 GC 功能删减收益；同步优化另证 | 现有孤儿 GC、roots、引用桥接、关闭和必要后处理成本保留 |
| 外部 pointer map | identity hit 上 Object Host lookup、对象 binding mutex/扫描、命中前 wrapper 冷物化 | 一张表的内存与同步、miss attach/native 通知仍必须存在 |
| 统一 native-value codec | 可确认冗余的中间载体、重复包装及类型规则副本 | 非平凡值构造、引用/COW/TypedArray 约束和返回 wrapper 分配 |
| 批量共享内核 | 同类 N 次边界/公共 header 解码降为一次提交 | N 次有效性检查、Godot 操作、回调和输入/输出复制 |

通用性来源是 ABI 形状、明确的所有权类别及单一生命周期协议，不是哪个 benchmark 方法名。不能把图上的合并箭头当成实现中已经删除的步骤。

### 8.2 包体、内存与维护

**实测（只读清点）：** 当前 API 中有 hash 的非虚、非变参方法为 14,919；按参数/返回 type、meta、static 标记分组有 3,251 种文本签名，其中 6,388 个纯标量方法对应 116 种文本签名。这不是完整 codec/效果族计数，也没有合并默认值、类约束和所有权。

~~~text
B = B_VM + B_Host + B_codec(K) + B_descriptor(M) + B_hot_stub(H)
Memory = native/JS 对象本体 + identity 索引 + record/Global/root
       + 同时活动调用的临时 slots + 固定容量 batch 缓冲
~~~

- K 最坏可接近 M，不承诺神奇的渐进压缩。当前 Windows release 约 77.6 MiB 不能推导其中 V8/生成器各占多少，也不能推导 WASM 大小。
- 声明文件与审计资产属于开发包；运行包按 profile 输出实际所需描述符、codec 与 JS 初始化模块。动态访问使用明确 keep 集，不从一次运行画像断言代码永远不会用到某 API。
- pointer map、必要 roots 与保留的 GC 协议都占常驻内存；因此不能只汇报 DLL 缩小。批量 staging 也必须计入峰值。
- 资源上限要同时检查数量与字节：例如 StringName LRU 的 512 项上限并不等于固定字节预算，长字符串及其 native/JS 双边保留也要进入内存账。
- 复用现有生成器、Host、native-value arena、callback slots 和测试资产。新固定成本是 ABI codec、计划 schema、profile 与语义矩阵维护；共享 codec 错误的影响面更大。
- 同一 API 的路线构建期固定，不在一个发行包里运行时试探 static/dynamic；V8 的普通/优化入口差异不改变该 native 路线。
- 不以去掉诊断计数换漂亮数字。现有正式证据计数先保留；任何迁移到注册期/抽样诊断都需另有等价可观测性合同。

### 8.2.1 可选的包体／速度构建模式（2026-09-08 目标合同；首批实施见第十五节）

**用户要求：** 多平台不能被迫承担 PC 为速度付出的包体代价；增加包体的加速方式必须可选，PC 项目允许选择不以包体为硬约束的速度模式。此处可选的是加速实现，不是安全检查、回收职责或必需的正确性修复。

**实测（只读来源）：** [Puerts 主仓说明](https://github.com/Tencent/puerts#why-should-i-use-puerts) 同时列出反射访问和静态 wrapper 生成。另已读取本地 Puerts 固定快照 f2fc1b44ec1a9b94b7e231a133f64b5df5b9eee3 的 doc/unity/zhcn/wrapper/wrapper.md 与 doc/unity/zhcn/performance/il2cpp.md：前者说明可按需要选择 wrapper 生成，后者区分 Static Wrapper、Reflection 与 Minimal Bridge 生成方式。详细网页本次抓取失败，后两项仅记为本地快照源码核验，不宣称 Puerts 当前所有版本有统一的“PC 不限包体”默认策略，也不引入其 PAPI 或 IL2CPP 实现。

**设计决定（由上述机制及用户约束推导）：** 两种模式共用 API 元数据、转换语义、生成器规则、identity 与生命周期内核；模式只在生成／编译／链接期选择代码形态。以下是完整目标范围，第十五节只落实 Windows native 参数与返回存储准备，不表示表中全部特化能力已经发布。

| 模式 | 生成策略 | 包体策略 | 适用范围 |
| --- | --- | --- | --- |
| compact（紧凑，统一默认） | 共享描述符和通用 codec／执行器，保留不依赖代码膨胀的通用 native 通道；不等于所有 API 强制 Variant | 不包含未选中的签名展开、逐 API 加速 stub 等增量；适用实际目标的包体预算 | Windows 可用的目标设计；Android／微信／抖音恢复时优先采用，当前仍冻结 |
| speed（速度优先，显式选择） | 对满足语义资格的类型族展开转换、默认参数、清理及返回代码；允许更广的共享签名特化、逐 API stub 和内联 | 允许额外机器码／只读数据；PC 可关闭硬字节上限，但必须报告成本和实测收益 | PC 推荐选项，本阶段仅 Windows；Android 或小游戏只有在将来完成各自后端资格与预算审核后才能选择 |

两模式的共同合同：

1. **真正可移除。** 未选择 speed 时，其增量代码不生成或不编译／链接进运行包；不能在所有产物塞入两套实现，再用运行时布尔值关闭其中一套。需要在生成覆盖清单和链接产物中核实排除，不把“从未调用”当成“没有包体”。
2. **单 API 唯一路线。** 每个 API 在当前 profile 中只有一条 native 路线，注册后不可按实参试探 static/dynamic。不同 profile 可以选择不同执行器；引擎接入以公开 GDExtension 为后续默认目标，不维护两个对象系统。V8 普通／Fast callback 的既有区分不因此获得新资格，Fast 仍按第六节隔离。
3. **功能与安全等价。** 对同一声明 API 集，两模式具有相同 TS/JS 面、错误、getter 次序、缺席/default、Ref 持有、容器事务、Node 孤儿 GC、失效和 reload 语义。API 裁剪／keep 集是另一项显式构建输入，不能借 compact 隐式删 API，也不能把紧凑模式降格为仅供冷代码使用。
4. **线程、ABA 与回收不分模式。** 特化代码只替代当前调用内确定的转换／执行步骤；沿用相同 epoch/generation、owner-thread、native-free、pointer-map 锁序、重入后复核和逆序析构规则。不因 PC 包体宽松增加缓存变体、长期对象 pin 或监听器，也不以 TS 声明代替实际 JS 参数校验。
5. **通用生成，不按跑分选接口。** 候选以签名、所有权和事务资格形成统一规则；一个规则覆盖全部符合条件的方法。speed 允许更多代码，不意味着必须全量生成，更不能按代码越多推断速度越快。选定规则在验收前固定。

**五维成本与八问补充：**

- **完整步骤与通用性：** speed 的候选减法是调用期对既定签名的解释、存储选择和重复转运；不能把构建期已缓存的 MethodBind 再记一次收益。compact 继续复用共享内核，两模式均不删除真正的 JS 转换、对象校验、引擎工作或未证明可删的 Node 同步。
- **包体／内存：** 按同一目标、ABI、工具链、API 集和功能集记录 Delta B = B_speed - B_compact，分别列机器码、静态数据、压缩运行包、加载／常驻内存和调用栈；同时记录生成量、构建时间与编译峰值内存。PC 的无硬包体上限只改变取舍权重，不取消这些记录。Windows DLL 字节不能外推 WASM 包体，Delta B 及净提速目前均未验证。
- **平台矩阵：** Windows 唯一可实施；Android V8 的 ABI、精度与运行资格仍需独立验证。微信／抖音只共享语义和计划源，使用各自 JS→WASM 边界，不生成或携带 native V8 专用胶水，不因 speed 启动冻结构建。抖音既有 GDExtension 集成冲突不由 profile 解决。
- **维护：** 维持同一语义源和生成器，增加两种代码输出及其等价测试，而非复制两套 Runtime。每个新 codec／特化规则必须覆盖正常、非法输入、重入、GC/Ref 和清理失败；release/test-probes 的语义不分叉。平台组合的验证成本必须列入交付计划，未验证组合不发布。
- **Amdahl：** 同一 workload/profile 下仍采用 S=1/(1-f*r+h)，其中 h 必须包含新增代码形态带来的实际执行成本。f/r/h 未知，不从 stub 数量、旧 benchmark 或包体增量推导必然提速；speed 只是优化意图，不是已获性能资格。
- **参照补齐后的价值：** 可按项目／平台选择取舍、完整 TS API、诊断、可靠热重载、可复现产物和长期兼容；不把可选代码生成当作不可复制的独占算法。

**验收与历史边界：** profile、选定规则、API 集、后端／ABI 和生成清单必须进入产物指纹与来源记录；不同 profile 的性能报告不得混样、继承或互相代替。原性能阈值、同版本比较资格、正式 benchmark 单次授权和冻结边界不变。本节最初制定时只有文档更新，旧 DLL 不追认属于新模式；随后第十五节才开始实际接入和构建，事实以 Windows 状态第二十五节为准。

### 8.3 四个平台的成立条件

| 平台 | 可共享部分 | 不能外推的部分与当前动作 |
| --- | --- | --- |
| Windows V8 | BindingPlan、现有 Host、native codecs、identity/lifecycle | 唯一活动平台；第十一节有限候选已实施，完整目标内核仍未完成 |
| Android V8 | 元数据和可移植 C++ 规则 | ABI/精度、JIT/错误通道、并发与包体须独立验证；冻结不构建 |
| 微信小游戏 | API/所有权语义和计划源数据 | JS VM → WASM exports 是不同边界；V8 Fast API 结构性不适用；不复用 native 指针布局或宣称零拷贝；冻结 |
| 抖音小游戏 | 同样只能共享上层合同 | 官方当前限定 Godot 版本且 GDExtension 暂不支持，历史 side-module 路线未闭合；不能把该平台写为“以后直接同步即可” |

平台来源与只读事实见 [平台核验](jsbradge-platform-assumption-verification-2026-09-04.md)；[抖音官方指引](https://developer.open-douyin.com/docs/resource/zh-CN/mini-game/develop/guide/game-engine/godot/godot-engine-integration-guide) 已于本轮再次读取。共享的是语义与计划源，不是一套 native 二进制。

### 8.4 Amdahl、参照比较与产品价值

~~~text
T_new = T_necessary + T_remaining_glue + T_added_safety_or_codec
S = 1 / (1 - f*r + h)
f：可删除段占同一真实负载原时间的比例
r：其中删除比例
h：新增成本相对原时间的比例
~~~

f、r、h 当前没有逐段证据；不得由两个整体验证 run 的比值、不同 API 的时间差或逻辑操作数占比填写。当前 frame_mixed 的 2,144 是逻辑操作组，源码中 method 组有两个方法、property 组有读写、container 组有多个操作；不能把它当 2,144 次边界，更不能当时间权重。

**由实测推导：** 可以证明本主案在明确契约下移除了哪些结构步骤，不能证明它在每个平台/CPU/所有工作负载上必然快于 GodotJS。GodotJS 的普通回调已经包含 ObjectDB 验证；采用成熟结构也不等于自动继承它的成本或正确性。上一轮的 9.918611 倍是过渡实现观测，不是安全校验的物理下限。

如果参照实现补齐相同调用器，剩余价值应是可用的 TS API、受控 reload/rollback、可解释错误、可复现构建/profile、跨版本语义准入与长期支持；不是不可复制的绑定算法。这套工具链自身也需要用户验证，不能只因有大量门禁就称商业级。

## 9. 一次收敛、有限验收，不再用 benchmark 搜索架构

设计/实现按以下门推进；不能跳过失败的门进入下一个，也不保持多个实验 Runtime：

1. **D1 契约门：** 按已确认的职责边界推进，现有孤儿 GC 兜底保留。取消它或改变其他可观察语义需另行明确批准，不作为当前主案的隐含前置条件。
2. **P1/P2/P3 证明门：** 补齐 invocation/reload、native free/Ref/GC 交错、codec 初始化与错误、Fast 版本资格的书面证明。不能证明的能力不进入实现准入；Fast 可不启用，但普通基线必须自洽。
3. **实现门：** 在一个研发分支把四条路径及其共享协议作为完整工作包完成；生成/ABI/正确性非计时测试用来检验实现是否遵守已经写下的设计，不用计时挑选单 API 补丁。
4. **交付门：** clean-checkout、profile 包体/常驻内存、默认与异常输入、release/test-probes 等价、reload/teardown 全部闭合。既有 GC 与销毁用例必须保留；若将来批准版本化契约变更，再明确迁移对应测试，不是为过门删断言。
5. **性能验收门：** 用户新的单次明确授权之后才运行既定 canonical。坏样本全保留，不补样、不换配比、不放宽既定门槛；失败则判定设计/实现尚未满足目标，回到可陈述的模型缺口，不继续逐接口追分。
6. **商业门：** 原子/组合吞吐不能替代真实业务帧尾、正式 30 分钟长会话、当前输入独立重建与人工交付验收。其他平台继续遵循冻结边界。

**主案交付边界：** D1 按职责分离、保留 GC 兼容性的范围推进；P1 有限模型不代替真实接线，P2 全交错与 P3 本项目集成仍未闭合，因此不是“最终高性能保证”。后续第十一节仅落实调用寿命与方法元数据减法并作实际正确性验收，不代表共享 codec、identity 或 batch 主案全部完成；正式 run 与所有商业闭合标志不改。

## 10. 证据索引（固定版本优先）

以下是本轮实际读取的依据；链接和行号用于复核，不把源码示例当本项目运行结果。

| 编号 | 来源 | 核对重点 |
| --- | --- | --- |
| V1 | [V8 13.6.233.17 header](https://github.com/v8/v8/blob/13.6.233.17/include/v8-fast-api-calls.h) 24–54、490–505 | 旧 fallback 注释与实际 options 结构不一致 |
| V2 | [V8 lowering](https://github.com/v8/v8/blob/13.6.233.17/src/compiler/turboshaft/fast-api-call-lowering-reducer.h) 74–127 | 初始化 options.data/isolate；异常传播 |
| V3 | [V8 d8 native test](https://github.com/v8/v8/blob/13.6.233.17/src/d8/d8-test.cc) 54–75；[JS 回归](https://github.com/v8/v8/blob/13.6.233.17/test/mjsunit/compiler/fast-api-calls-throw.js) | fast 抛错、catch、调用计数与栈 |
| G1 | .tools/godotjs-source/bridge/jsb_environment.cpp 812–901、984–1044；jsb_transpiler.h 342–385 | 非 Ref 的 external_rc=1、构造与 finalizer |
| G2 | .tools/godotjs-source/bridge/jsb_object_bindings.cpp 344–430；jsb_type_convert.cpp 659–693；jsb_environment.h 495–498 | 普通 callback、参数 Variant、ObjectDB 验证 |
| G3 | .tools/godot-4.6.2-src/core/variant/array.cpp 952–969、method_ptrcall.h 的 PtrToArg/TypedArray；scene/gui/graph_edit.cpp 2533–2558 | 构造与 encode 语义、getter 创建新数组 |
| G4 | [Godot 固定提交的 ptrcall 实现](https://github.com/godotengine/godot/blob/001aa128b1cd80dc4e47e823c360bccf45ed6bad/core/extension/gdextension_interface.cpp#L1345) | public GDExtension ptrcall 也是引擎边界，不能声称跨界消失 |
| G5 | [Godot Object](https://docs.godotengine.org/en/stable/classes/class_object.html)、[RefCounted](https://docs.godotengine.org/en/stable/classes/class_refcounted.html) | 显式非 Ref 生命周期与引用计数的区别 |
| J1 | native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp 1620–1670、2000–2115；v8_typed_bindings.cpp 5329–5345、9095–9129 | 当前 Node 查询/强弱切换与关闭行为 |
| J2 | native/jsbradge_runtime/core/jsbradge_typed_call_frame.h/.cpp；v8_typed_bindings.cpp 3443–3495、6542–6585 | raw storage、按需构造、分发 snapshot |
| J3 | native/jsbradge_runtime/generated/godot_typed_bindings_shard_000.cpp 80178–80241 | TypedArray 输出存储、Variant 中间表示 |
| J4 | native/jsbradge_runtime/core/jsbradge_engine_typed_host_abi.h 87–168 | 已有 descriptor 与 raw ptrcall 能力，可复用而非重造 |

本轮抽查源 SHA：v8_typed_bindings.cpp 为 8eec94e8dbf52b0f3038d6ac1aa066f51d446df122d13c8623cdb9e96e16f82c；v8_typed_object_arena.cpp 为 178b1f11a0e235b016b473b4f9bf3c3c6bd8f777952702b9119d2533931d10c3；GodotJS jsb_environment.cpp 为 b70abd1e1b22857f314bdf170cec73e5b7f5f8252e2d5f47d3aec5570a839b13。当前产物与全部性能证据只维护在 [运行状态](windows-v8-runtime-status.md)，本文不新增第二份状态报告。

## 十一、Windows 可执行候选：调用寿命与方法元数据减法

用户要求继续至可验收版本。本节在修改 Runtime 前冻结本批范围，取代前文“本次仅静态设计、不实施”的执行措辞，不宣称整个目标内核已完成。

**实测（固定依赖源码）：** V8 13.6.233.17 的 v8-isolate.h:875–878 要求 Dispose 时没有线程 Enter；1719–1723 的 IsInUse 判断任一线程是否已 Enter。evaluate、call_function、V8 function callable 与 signal callback 已有 Isolate::Scope；本批补齐 inspector protocol 与 GC 清理执行区间。A→B 嵌套时 A 仍 entered，不能只比较当前 isolate 是否为 A。

**由实测推导（实现协议）：** 复用 IsInUse 作为关闭时的冷路径准入，不新增逐方法 activation 计数器。initialize、prepare、load/replace、reload、dispose 在改 options/bundle/records/epoch 前拒绝活动 V8，返回或记录 runtime_session_busy；底层 bindings teardown/dispose 同样防御。仅允许 Godot owner thread 调用这些控制 API，本检查不是跨线程互斥锁。正常退出 entered 区间后仍使用原 teardown/detach/in-flight/slot 协议；不重写 P2。

Runtime owner 的 PREDELETE 在 isolate entered 时调用 Godot cancel_free，防止 Node 析构销毁活动栈。**这只取消实际析构，不保证场景事务回滚：** Godot Node PREDELETE 仍可能摘树/销毁子节点。业务应以 queue_free 表达异步销毁，不需要配对 wrapper/native 内存；忙时 free 的错误不能报告为已销毁，也不隐式安排一次未来成功。

现有 Object Host destroy 的 OK 只说明执行过 memdelete，未考虑 cancel_free。Runtime 在没有 native-free 确认的冷分支用保存的 ObjectID 经原有 ObjectDB 查实例，并核对 raw owner；仍为同一实例时按取消处理。它不是新 identity 缓存。拒绝/取消回滚恢复相同 generation、active、JS token、回收请求与连接事务，按实际 Node 状态同步 roots；只在确认仍存活时恢复，绝不凭一次错误码复活死亡对象。正常确认销毁路径不加 ObjectDB 查询。

方法元数据由 arena 的独立 unique_ptr 分配，发布后不再改写，reset_runtime_caches 只在 teardown 释放。关闭准入成立后，dispatch snapshot 改为 const 方法指针的固定数组；仍复制候选指针，避免 lazy 注册使原 vector 扩容失效。不跨重入借原 vector，不新增缓存，不更改候选顺序/默认参数/错误语义。属性 snapshot 暂不改。

### 11.1 八问与五维成本

- **完整减法：** 删除每次普通方法调用对最大候选数个 MethodData 的默认构造和实际候选的完整元数据复制，替换为实际候选指针复制；对象检查、转换、Host、Node GC 同步全部保留。
- **通用性：** 所有 generated 普通/破坏性方法共用同一 snapshot；控制准入按 Runtime 状态，不按 benchmark 方法名。此批不是共享 codec 或 pointer-map 终态的冒充实现。
- **线程/ABA/回收：** entered 区间内不能释放本 arena 的方法数据；独立 heap 地址不受 vector 扩容影响。对象仍保留原 epoch/generation/native-destroyed 验证；取消销毁按原 ObjectID 验证存活且不推进 generation。不承诺任意外部线程同时 memdelete 活动对象安全。
- **包体：** 无新 per-API 生成物/身份表；少量冷检查与取消回滚增加代码。构建后只记录整批 DLL 字节差，不预支 MB 收益；调用临时存储从 16 个完整元数据变为 16 个指针，实际编译栈布局不冒充实测。
- **四平台：** Windows V8 实施及动态验证；Android V8 原理可复用但 ABI/运行未验证；微信/抖音 WASM 不使用此 V8 入口。三者保持冻结，不构建不验收。
- **维护：** 复用 V8/Godot 官方寿命原语与现有 Host ABI；增加 release/test-probes 相同重入控制、原生取消、旧 wrapper 与 teardown 回归。现有 GC、信号、reload 用例不删。
- **Amdahl：** 若完整复制/初始化原占比为 f，删除比例 r，新冷检查摊销 h，则 S=1/(1-f*r+h)；f/r/h 未计时，不能由旧 aggregate ratio 填值，不保证本批达到原性能阈值。
- **参照补齐后价值：** 调用安全、诊断、可重建产物与 reload 交付质量；不是元数据借用算法独占优势。

### 11.2 验收出口

先静态红绿验证，再构建 release/test-probes，真实覆盖同步信号、microtask、返回 toJSON、A→B→A 控制重入、Runtime free/父级联与取消后 wrapper、lazy 元数据及正常关闭/重启；运行完整 Windows development-stage 与统一 admission。正式性能需新的单次授权，旧样本不可继承；未做本批 clean-checkout、正式长会话和性能前，只能提交功能候选验收，不能称商业性能达标。动态事实仅回填 Windows 状态文档。

## 十二、2026-09-08 完整普通调用／Object 返回工作包

用户在明确“停止局部调优，完整普通调用链与 Object 返回链一起收口”的建议后授权继续。本批仅在研发分支实施和作结构／正确性验收，不运行正式 benchmark。下述子项允许分工实施，但不得把其中一个子项完成当成整包完成或再次申请跑分的理由。

### 12.1 实施前源码事实与边界

**实测（只读源码）：** generated 公开成员名已经在构建期避开继承／属性／信号冲突。当前 15,678 条方法元数据中，15,554 条进入实例方法注册；展开 944 类后的 152,676 个 `(receiver class, JS name)` 槽最大候选数为 1，没有真实多候选槽。这是全表静态枚举，不是动态覆盖。现 ordinary callback 仍复制候选指针并反复扫描；下一步改为注册期唯一性验证，不能硬选第一个碰撞目标。

**实测（只读源码）：** identity hit 仍经 arena.lookup_engine_identity_record → Host.lookup → Godot get_instance_binding 的 mutex/token 扫描；命中已有 Global 已直接复用 wrapper，不能重复计入“删除热命中 wrapper 创建”的收益。现有 unordered_map 是 StringName／signal 索引，并非对象身份表。

**实测（只读源码）：** call frame 已按需构造实参，但一个 JsBradgeTypedValue 本身仍包含 String、RID、十种 PackedArray 和 Variant 等非平凡成员；JsBradgeTypedCallResult/ReturnValue 又嵌套该值。PackedArray 的默认构造真实调用 godot-cpp builtin constructor，不能将它们当成纯 POD。共享 codec／调用器需消除非本类型的构造和重复转运，不再只优化 metadata 指针。

安全语义保持：显式 undefined 与缺席参数不擅自合并；错误 arity 现有转换副作用顺序、方法借用的精确 receiver class、转换后 generation 复核、可重入后的 callback-slot 复核继续成立。cached registry 当前本已不做 methods 哈希发现；要证明删除的是旧 adapter／转运，而不是声称删除不存在的查表。

### 12.2 Object 返回链的实施合同（已获本批实现准入）

1. arena 只建立一张受 std::mutex 保护的外部 `native pointer → {record, runtime epoch, generation}` map。Global、强弱 roots 继续在现有 record 中；这不是第二套 wrapper 缓存，不缓存引擎业务状态。普通命中不再调 Host.lookup。
2. 锁只覆盖 find/emplace/exact erase；锁内不调用 Host、Godot、V8、用户代码或可能回调的析构。现有 native-free 回调可能在引擎锁内取得 map 锁，反向 map→Host 边必须为零。读出 entry 后依旧验证原 record/epoch/generation/native-destroyed，不把 map 锁当 native lifetime pin。
3. allocate／construct_attached 在原 attach、ObjectID、所有权与必要 roots 成功后 publish，之后才返回可发布 record。同 raw key 不得覆盖另一条有效生命周期。受控插入失败沿原分配回滚路径撤销 native/Ref/Host/record，不能留下半个 identity。
4. 现有 native-free 通知带有 record、raw owner 和 binding epoch/generation，足以同步 tombstone 并 exact erase，之后才进入已有 owner-thread 清理队列；direct-native-release 的确认早返回分支同样必须撤销。旧 tuple 的迟到撤销不得删掉同地址的新 tuple，不新增通知层。
5. **可取消销毁不制造需要重新分配的回滚。** intent 阶段以 active/native-destroyed/disposal 状态禁止命中，但保留原 entry 容量；真实 native-free 时同步删除，cancel_free 恢复同一 record/token/generation 后原 entry 自然恢复有效。Host 主动 detach 会抑制 free 回调，故 detach/abort/retained-Ref 的成功脱绑和最终 finalize 也必须 exact erase；其释放过程仍由原 tombstone 状态保护，不凭错误码复活对象。
6. weak Global 已清但 record 仍存活时允许在同 record 冷重建唯一 wrapper，不能发布两个 active identity。recycle 在 generation 前进前兜底 exact erase；新对象同地址只有原 tuple 已不可命中且 Host attach 已成功时才能发布，新旧 cleanup 通过 tuple 区分。
7. teardown 排空既有 callback/in-flight/队列，检查 entry=0 后释放 bucket 存储；不能靠 map.clear 掩盖漏撤销。既有 Node GC、Ref transition、取消销毁、双 session 和晚到通知回归保留。

### 12.3 结构门与八问成本

- **完整步骤减法：** Object identity 命中删除 Host.lookup 与引擎 instance-binding token 查找；普通方法删除每次候选快照/选择循环，后续共享 codec 子项必须另列实际删除的 adapter/构造/转运。普通调用与返回链全部闭合前不宣布整包完成。
- **通用性：** 按公开方法唯一性、ABI/codec 形状和对象寿命处理；不按 benchmark 方法名或少数信号特判。
- **线程／ABA／回收：** 按 12.2 的短锁、同步失效、exact tuple、原 owner recycle 和 Host callback barrier 证明；原子检查不保护任意外部线程绕过 Godot 约束同时 memdelete 活动对象。对象状态同步和必要 roots 不删。
- **包体与内存：** 64 位下 map 逻辑 key/record/epoch/generation 约 24 bytes/entry，bucket/node/allocator 额外成本另计，不能当精确常驻值。发布 entry/bucket/peak 计数；新 caller 的 descriptor/invoker/code-shape 数及整批 DLL 字节差必须实际统计，不从源码行数推 MB。
- **平台：** Windows V8 唯一实施／运行验收；Android V8 仅有可移植源码条件，未做 ABI/设备验收；微信／抖音 WASM 不使用 native V8 布局与入口。三者继续冻结，不同步、不构建。
- **维护成本：** 复用现有 Host ABI、通知和回归；新增一张表的发布撤销审计、唯一方法计划与 codec 生命周期规则。旧重复实现须退出对应生产链，不能为旧正则门禁留下并行实现。
- **Amdahl：** `S=1/(1-f*r+h)`，本批没有 f/r/h 的逐段计时证据；只能证明步骤减法，不能从 9.122315 或 8.491380 倍推导某一步耗时或保证持平。
- **参照补齐后价值：** 仍是 TS API、reload/诊断、可重建交付与长期语义维护，不把通用 map 或共享调用器当不可复制壁垒。

非计时完成门：完整生成面唯一性／单 API 唯一路线报告；实际 plan 正向计数及旧 callback/adapter/候选负向计数；identity hit 的 map 命中、Host lookup=0、wrapper/record 新增=0及 ===；真实 native-free、取消／失败回滚、GC/Ref/ABA/reload/teardown；release/test-probes 同语义；整批包体／内存与完整 Windows stage/admission。未有动态样例的 codec 形状必须列为未闭合，不用静态覆盖冒充运行覆盖。共享调用器的具体接口与迁移范围在实施前追加到本节，不能把上述事实审计当成已交付。

### 12.4 共享 native-slot 调用器的具体合同（实施前冻结）

**实测（逐方法静态枚举）：** 当前 typed-fast、签名闭合、非销毁方法共 14,432 条，其中非 static／非 singleton 普通实例 12,314 条。任一参数属于 Variant／Array／Dictionary／TypedArray／TypedDictionary／PackedArray 的 424 条需要现有容器事务语义；其余 11,890 条可采用同一 native-slot 路线。这些数量必须由生成报告重算并核对，不能硬编码成覆盖保证。后者的 542 条 Object 返回中，410 条声明 RefCounted、132 条声明普通 Object；复杂返回不能当成复杂输入一并排除。

编译期选择 native-slot／container-transaction／vararg-dynamic／disposal 等路线。包含容器事务参数的 API 始终保持事务路线，不能根据本次是否传 inout 在两套 native 实现间 fallback。static／singleton／虚方法／特殊销毁保留其既有明确路线并列入覆盖清单，不计入本批普通实例 native-slot 迁移数。Fast 继续隔离。

每 API 生成不可变 MethodSpec（class/method ID、hash、声明 class、默认值、返回所有权和路线）；相同 ABI/codec 形状共用 SignaturePlan 和 TypeOps。Host MethodHandle 在方法绑定／首次发布 callback 前解析验证并保存；热执行不重新发现名字或 MethodBind。默认值为生成期解析的 POD 数据或纯 native 初始化器，不把 C++ 表达式字符串带进 Runtime 解析，也不在全局静态对象构造时调用尚未初始化的 Godot API。

输入继续两阶段：先按旧 JS 分类／鸭子类型字段读取顺序 snapshot 全部 supplied 参数，再按计划核对签名、补缺席默认值、复核 callback-slot／receiver／Object 参数。第一个参数类型不符不能跳过后续 getter；显式 undefined 不等于缺席；unsafe integral Number 对 float 签名也仍被拒绝。采用只构造实际种类的 tagged native slot，与旧入口共享分类代码或经差分证明相同；Object 先保存原 token，不提前物化 godot-cpp wrapper或增加引用。转换后 native 直接使用这些 slot，String→StringName／NodePath 等必要转换仍保留。无关 String/RID/PackedArray/Variant 不再随整数参数／返回值成批构造，不经 dense JsBradgeTypedValue/CallResult 转运。

返回按 native 类型只构造一份符合 PtrToArg encode 契约的存储。TypedArray/TypedDictionary 返回的 EncodeT 分别是 Array/Dictionary，保留 native 产生的 typing；对应参数仍留在事务路线，不把签名 descriptor 验证当成元素验证。Packed 返回交给现有 native-container arena，不重新展开成 JS 数组。

Ref 返回所有权由**声明返回类型**固定为 BORROWED_OBJECT 或 PTRCALL_REF_TRANSFER，不能根据动态 class 猜。后者在 ptrcall 前建立零初始化 raw Ref-slot RAII，复用固定 Godot ABI 的 ref_get_object/ref_set_object；物化／identity 命中并完成 arena 必需的引用持有后清空 slot，正常、异常、物化失败和后处理失败都恰好释放一次临时返回引用。普通 Object* 返回不得执行该减引用。须有 ABI size/alignment 断言和真实 Ref-return／失败回归，不改 Host ABI。

旧胶水退出对应生产链：已迁移的 Windows native-slot 条目不再保存或注册逐 API typed thunk，registry 的数字 ID 兼容入口调用同一个 bound spec／共享 native invoker；不能只给普通 callback 加直通支路而让另一入口继续执行旧实现。非 V8 的旧编译分支仅保留历史源，不构建／同步冻结平台。仍保留的 Fast 资产、容器事务、static/singleton 等旧 thunk 用途必须在报告列明，不用旧函数总数冒充新内核覆盖。

**由源码推导（八问补充）：** 完整删除对象是逐 API decoder/carrier/return 胶水及 dense carrier 的无关构造与复制；共享资格由 ABI 类型和事务语义决定，非 benchmark 名单。调用期 slot 自动析构、原 token/generation 及 Ref guard 承担回收，map/Host锁序维持12.2。包体从逐 API 代码改为描述符+共享TypeOps，但 code-shape 数、ROM数据、默认值和构造成本仍要计费；不承诺缩小多少 MB。Windows实现后实测 DLL/内存，三冻结平台仅记录未验证条件。维护代价是共享codec错误影响整类签名，必须有全表覆盖及每新codec形状的正负样例。f/r/h仍未知，不给Amdahl数值；参照补齐后产品价值仍在类型、诊断、热重载和交付。12.4未完成时，12.1/12.2的成功只能记子项完成，不请求正式跑分。

## 十三、2026-09-08 剩余调用成本定位与通用减法合同

用户已明确目标不变，并批准“真实热点证据 → 共享实现修复 → 正确性回归”的执行顺序。旧路线暂停建议不再作为等待用户重选目标的理由；正式 benchmark 的单次授权没有恢复。本批不改公开 API、生命周期契约、性能阈值或冻结平台。

### 13.1 诊断边界与结束条件

**实测（源码）：** native-slot 入口已经删除 dense carrier，但仍声明固定 16 个 JsBradgeNativeValue；std::variant 只构造 monostate，不会因此构造十种 PackedArray。外层 v8_direct_typed_method_call 还包含保留事务路线所需的大临时帧。实际初始化／析构与栈探测成本必须核对当前优化机器码，不能从 C++ 数组容量推出耗时。

tests/run-windows-v8-native-cost-profile.cjs 使用当前 release，按固定次数检查标量／默认参数、Object identity、Vector3／StringName 三组共享签名路径；预热、安装和清理在采样区间外。只采 ETW CPU 调用栈，不加每调用计时器，不运行 GodotJS、不输出 ns/op 或倍率、不进入 canonical 目录。保留 PID、DLL/Host SHA、命令、失败、原始 ETL 与语义检查；按目标 PID 分析，采样率和符号缺失必须明示。

若 release 无 PDB，只允许使用“同一现有对象文件隔离重链接生成 MAP，且 .text 的 RVA、长度、字节完全相等”的地址映射。链接副本不得覆盖 release；MAP 无内联行信息，近邻符号不能冒充精确源码行。无法满足一致性时停止借用该符号表，不能拿不同编译产物给旧 DLL 归因。

本轮诊断出口是具体函数／调用栈样本、机器码与可删除步骤清单，不是新的架构选择。采样占比不拆填旧正式 384.5761 ns；未观测或不能证明可删的步骤继续保留。必要时只为已经确认的共享修复执行一次修后诊断，仍不是正式验收。

### 13.2 实施前成本与安全账本

以下是待机器码／采样确认的候选减法，不是已验证性能结论：

- **完整步骤：** 若确认固定容量初始化／析构和旧分支栈帧实际留在热入口，采用按需构造的有界 native 参数存储，将不执行的旧事务分支放到独立非内联函数。删除未使用槽的构造／析构和未执行路径的栈帧负担；不删实际参数/default/返回值的构造或任何 token 检查。
- **通用性：** 依赖 native-slot 路线与实际签名参数数，不依赖类名、方法名或 benchmark。共享入口继续服务所有该路线方法，数字 ID 入口也应使用同一参数存储规则。
- **线程／ABA／回收：** 存储为调用栈局部、固定上限、按对齐 placement-new；只暴露已构造槽，失败逆序析构。supplied 参数仍先全部分类，之后验证 receiver/Object/slot，再补真正缺席默认值；不跨重入省验证。旧 arena、原子失效、generation、Ref guard、pointer map 锁序和孤儿 GC 不变。
- **包体／内存：** 不增加每 API stub 或常驻缓存；共享 buffer 与冷分支隔离的 DLL 净字节变化构建后记录。原始存储仍占栈空间，逻辑容量不是动态栈测量。
- **四平台：** Windows V8 唯一实施／验证；Android V8 的可移植存储规则仅有源码条件，设备／ABI未验；微信／抖音不走该 V8 入口。三者继续冻结，不同步、不构建。
- **维护：** 复用既有 raw-storage 模式，增加构造数量、部分转换失败、默认参数及最大 supplied 数的回归；冷分支拆分保持原有函数体次序，不另建调用语义。
- **Amdahl：** 对同一诊断负载，S=1/(1-f*r+h)。采样 inclusive 数会重叠，不能相加当可删占比 f；没有独立证据不填数，不保证该批达到门槛。
- **参照补齐后的价值：** 类型与完整 API、自动桥接回收、诊断、reload/rollback、可审计交付和长期兼容；不把按需存储／冷分支隔离当不可复制优势。

### 13.3 已取得的实施依据与具体接口

**实测（当前 099746f3 DLL）：** 隔离 MAP 的 .text/.pdata 字节与当前 release 相同。标量诊断目标主线程 14,403 个样本，13,394 个含普通调用栈；其中 native 参数数组构造／析构辅助函数、NativeValue 构造／variant 析构、ValidatedObjectCall 构造均有直接 self 命中，identity 组也有同类命中。反汇编在 native-slot 入口显示元素宽 0x58、数量 0x10 的数组构造调用；外层 callback 的序言无条件申请 0xB1F8（45,560）bytes 并调用 __chkstk。样本／机器码一起确认步骤实际执行，尚不证明删后速度达到门槛。

本批实施明确为：

1. 新建仅栈内使用的 JsBradgeCallLocalArray<T, Capacity>，使用标准非分配 placement array-new 一次建立实际 count 个 T 的数组，明确对齐、上限、禁止复制/移动、逆序析构；与逐个 placement-new 后跨对象指针算术不同，向内核传递的是实际数组的 span。零 count 不构造元素。
2. native 值构造数为 max(supplied, native signature count)，包含尚需补的缺席默认槽，但 default initializer 仍只在全部 supplied 分类及 receiver/Object 验证后执行。V8 token/descriptor/校验参数仅为 supplied 数，refresh 列表仅为实际 Object 参数数；不会读取未构造元素。
3. JsBradgeNativeValidatedCall 为调用期借用 view，含 registry、单 receiver、Object 参数 span 和调用种类，不内嵌 16 槽数组。数字 ID 用既有 validated carrier 建立 view，普通 native-slot 不再构造旧 carrier。invoker 同时检查 span 长度，避免默认参数越界。
4. 旧事务／vararg／direct-required 路线原函数体移入明确非内联 helper，外层 callback 保留原先 token/slot/arity 上限检查及 native-slot 选择；不重复分类，不调整 getter、错误或 Host 次序。这不是并行候选实现，只是既有唯一编译路线的栈帧隔离。
5. Node 后处理仍逐个执行原 refresh，只取消 visited 指针数组的未使用区间清零；visited_count 写入前缀的不变量不变。新增 test-probes 记录传入 invoker 的实际 native 参数 span 长度，配合 0/1/多实参、默认和 16 槽上限回归，不向 release 加计数。

### 13.4 新增异常用例暴露的共享分类中断修正

**实测（56efc400 DLL／源码）：** 普通和 identity 阶段及原有 22 项语义检查通过，新增 16 实参顺序通过，但第二个 Vector3 的 x getter 抛错后观察序列为 0,1,1,1。共享分类器的 duck Vector3 读取失败后仍尝试 Color、Vector2 和 Variant；末尾才检查 pending exception，所以重复进入同一 getter。这不属于按需存储的回收问题，也不能放宽新用例掩盖它。

修正仅在一次形状试探失败、即将尝试另一形状的分支上检查 pending exception，抛错即返回原异常；同时覆盖 __godotType 和 tagged slow-codec 失败。正常分类成功立即返回，默认参数和无异常的多形状探测次序不变。适用于 native/legacy 共用的所有分类入口，不做 Vector3 方法特调。

**八问补充：** 删除的是错误发生之后的整次后续形状读取，不是正常转换或安全检查；线程/ABA/GC/Ref 仍沿原失败展开，不进入 Host、不运行剩余参数，调用栈存储逆序释放。只增加共享失败分支，包体构建后核实，无常驻缓存或每 API 代码；Windows V8 验证，Android V8 源码条件未验，微信/抖音入口不适用且仍冻结。维护成本是为原异常传播与字段副作用增加负向回归。异常路径没有性能采样，Amdahl 收益不填数，不计入正常吞吐承诺；参照补齐后的价值仍为一致错误语义与工程交付。

## 十四、2026-09-08 分阶段校验去重合同（修改 Runtime 前冻结）

用户批准继续整理共享调用与生命周期，并询问与 GodotJS 的设计关系。本批实施原架构内部的校验去重，不另建 Runtime 路线、不变更 Host ABI、不运行正式 benchmark。

### 14.1 与固定 GodotJS 参照的关系及比较限制

**实测（源码）：** 固定 GodotJS b1d8b3f4 的普通方法以 V8 External 保存 MethodBind，检查 receiver 后按目标 Variant 类型转换实际 supplied 参数，再直接 MethodBind::call。其 js_to_gd_obj 仍调用 verify_object → ObjectDB.has_object，不能说参照没有安全检查。非 RefCounted 的初始 external_rc=1，Global 保持 strong；js_owned_non_ref 控制最终释放责任，不会把此初始 strong 变成 JsBradge 的离树 Node 弱 GC／挂树强弱切换协议。

JsBradge 的实现并非 GodotJS 上的薄补丁：独立 Runtime／Host C ABI、callback slot、arena epoch/generation、两阶段参数快照、native-slot／事务分路与调用后 Node 同步都是当前自己的代码和合同。共同采用 V8、Godot 方法绑定、对象索引和 weak/strong handle 等成熟机制；不能因此继承参照的性能，也不能把额外开销都美化成“更安全”的必要成本。

**实测（重大口径补正）：** 最新正式 raw 记录 GodotJS 的版本标签为 v8-12.4.254.21，JsBradge 为 v8 13.6.233.17。GodotJS 标签来自 godot-jsb.impl → JSB_IMPL_VERSION_STRING → V8_VERSION_STRING；其被记录的 include/v8-version.h 也为 12/4/254/21。现有两套配置不是同 V8 版本的绑定层隔离实验。原报告／原始样本保留，可描述当前两套产品配置的耗时差距；不能将全部差距归因于绑定设计或声称“同 V8 版本已对齐”。V8 版本因素的性能贡献未验证，本批不更换参照、不补样、不借此撤销已观察到的额外工作。

### 14.2 本批删除范围与明确保留

**实测（当前调用图）：**

- decode_v8_callback_data → resolve_callback_slot → resolve_callback_slot_fields，在 pointer-set 查询两侧重复同一 owner/session/registry/epoch 前置判定。
- resolve_record_pointer 在不可信地址查找前完成完整上下文校验，随后 fields helper 又重复校验。pair 入口已经共同验证两个 token，fields 仍再次检查部分 token 上下文。
- refresh_js_owned_node_state 在进入 query_and_apply_js_owned_node_state 前已做地址归属与捕获 token 检查；后者在 Host 查询之前再次查地址。Host 查询之后的 setter 另作存活判定，属于后置边界，本批保留。
- construct_typed_object 的 owner/disposed 检查紧接 allocate 的同类上下文检查；实际 reserve/attach/publish/rollback 工作不是冗余，全部保留。

实施为四组共享去重：

1. callback：公共／trusted 入口各执行一次同一上下文 validator；公共入口仍必须做 callback_slot_membership 查询，fields helper 只验证 owner/isolate/kind/role/tombstone/epoch/payload。
2. record：抽取完整 record context validator。普通／pair 入口完成完整上下文和地址归属后，以 private 的“本段 token 已验证”标记进入字段判定；原 trusted 入口仍做完整检查，after-callback 入口保留原有捕获 token 检查。标记只在当前 C++ 调用中传递，不存入 record/TLS/JS，不是新缓存或 stable record 变体。
3. Node：token 入口在读取 record 前检查 owner/disposed、地址归属及原 epoch/generation，然后进入 private 的查询主体；cold/safepoint 入口仍自己完成前置检查。Host.query_binding_state 调用次数不变；Host 后的 setter 仍保留其完整防御，不跨 Host 或 JS 重入复用对象存活结论。
4. 分配：公开 allocate 与 constructor 各做一次相同的分配上下文判定，再进入 private reserve 主体；所有 record 初始化、Ref、attach、identity 发布和失败回滚原样保留。显式销毁路径已有单 membership 的融合入口；本批审查并保留，不为声称“所有地方都改了”跨信号／Host 调用删除销毁检查。

### 14.3 安全证明与测量合同

**由源码推导（限定条件）：** 上下文判定到 pointer membership/range 查找、再到字段判定之间只有整数／指针比较、只读容器查找，没有 V8、Host、Godot 或用户回调。session 关闭受现有 entered/slot 协议约束，record/page 的回收与 generation 前进仍只由 owner 完成，因此同一连续片段无需重复验证同一上下文。每个对象的 active、native_destroyed acquire、原始捕获 generation、registry/arena、类型形状及 callback tombstone 等实质判定保留。native-free 先失效后入队的窗口仍由 acquire 判定拒绝；不声称检查可阻止任意外部线程并发 memdelete。

参数 getter、信号、native 调用、关闭/重载或其他可能重入边界两侧不得传播“已验证”标记。原公开入口的错误行为保留；private helper 无法由 JS 指定信任标记。新增 test-probes 只计上下文 validator/Node token/cold 入口调用次数，release 无新增计数；旧正式 generated/Host 诊断不删除。

正确性完成门包括：源码调用图与负向变异；普通／identity／创建销毁的单阶段计数；零 epoch/generation、越界与非归属地址、错误 class、getter 内销毁重建、native-free 在 drain 前、双 Runtime、取消销毁、Ref/GC、reload/teardown；release/test-probes 同语义。再次正式性能仍需单独授权，不能继承 d23ecd7e 的结果。

### 14.4 八问及五维成本

- **完整步骤：** 删除同一无重入片段里的重复上下文判定／地址查找，不删除一次真正必要的对象验证、native 调用、GC 同步或释放事务。
- **通用性：** 按共享 callback/record/Node/allocation 入口，不按 benchmark 方法名、具体类或新 per-API stub。
- **线程／ABA／回收：** 依赖 14.3 的连续片段与现有 owner/epoch/native-free 协议；过重入边界必须重验。构造和销毁的提交／回滚时序不改。
- **包体／内存：** 只增加少量共享 helper/private 标记及探针计数，无新 map、监听器、TLS、引擎状态镜像或常驻业务状态。构建后记录 DLL 净字节与内存回归，不预支提速或缩包数值。
- **四平台：** Windows V8 唯一构建验证；Android V8 只有可移植源码条件，未验证；微信/抖音的 JS→WASM 边界不同，不能直接沿用此次 native 验证结论。三者冻结。
- **维护：** 共用前置 validator 与只验证字段的 private helper；代价是必须审计所有进入 helper 的调用点，测试明确拒绝无前置验证、跨重入复用和丢失存活检查。
- **Amdahl：** f（实际可删成本）仍未知，S=1/(1-f*r+h) 不填数字；不能用普通调用 2.81 倍或诊断 inclusive 占比反推重复检查的耗时，更不能承诺本批追平。
- **参照补齐后的价值：** 这些减法可复制；产品价值继续来自 TS API、自动桥接回收、诊断、可靠 reload/rollback、构建与长期兼容，不宣称绑定算法独占优势。

## 十五、2026-09-08 可选 speed 的首个实施批次：native 参数与返回存储特化

用户要求继续推进而不是停留于不确定性说明。本批仅实现 8.2.1 内一个有界代码生成差异，不切换为全动态绑定，不修改公开 API、Host ABI 或对象生命周期；不运行正式 benchmark。

**实测（当前源码／生成清单，只读）：** 11,890 条 native-slot 方法共享 1,119 份带对象约束的签名描述；若只按参数 kind、返回 kind 和返回所有权分组，执行代码形状为 723。当前 invoker 每次遍历实参／默认参数，按 kind 分支准备 slot，经通用 storage visitor 取地址，再按返回 kind 初始化存储。JS 分类与最后的 Node 同步均在该内核之外。

### 15.1 接口与完整减法

1. 构建入口新增显式 binding profile，默认 compact；speed 本批仅接受 Windows V8。speed 的 DLL、对象文件、test-probes 和诊断证据使用独立路径，不覆盖现有正式产物或旧证据。profile 进入构建描述／指纹。冻结平台在构建前拒绝 speed 请求。
2. 将 native 单 kind 的准备／返回初始化规则收敛为同一组类型模板。compact 保留通用 switch／遍历调用这些模板；speed 由生成器为每个签名引用对应的模板执行器，参数序列在编译期展开，直接取得已知类型的存储地址。相同 kind 序列共享执行器，对象 class 约束仍读取原签名数据；不为每个 API 复制主体。
3. speed 描述中增加只读执行器引用及其签名匹配函数；仅在方法首次绑定的冷路径核对 count／参数 kind／返回 kind／所有权与生成描述一致，成功后才允许发布已解析 MethodBind。不按本次 JS 实参选择执行器，不在失败后再尝试 compact。
4. 两条代码形态都沿用同一 invoker 的 receiver／class／arity／span 检查和唯一 Host 调用。speed 只替代参数准备循环、kind 分发、重复地址 visitor 和返回 kind 分发；V8 的 supplied 参数快照、getter／异常顺序、重入后 token 检查、Node 后处理及 JS 返回物化均保留。
5. 默认参数仍在全部 supplied 转换及对象校验结束后处理；只对真正缺席参数调用原 initializer，按参数次序短路失败。Ref 返回仍在进入 Host 前建立同一 raw Ref-slot RAII，所有成功／失败退出路径只归还一次临时引用。不得把 std::variant 的备选类型数说成实际构造数。

### 15.2 安全、五维成本与验收边界

- **线程／ABA／回收：** 执行器和签名仅为不可变代码／元数据，不保存对象。参数 span、native 地址表及返回引用属于当前调用；依赖既有最后可重入点之后的 receiver/Object 复核、owner-thread、epoch/generation、native-free 和关闭协议。类型模板不能新增用户回调或提前持有 Object/Ref；构造失败沿现有逆序展开。两个模式共用语义源，不复制一套回收规则。
- **包体／内存：** speed 的展开代码与执行器引用只在显式选择时编译／链接；compact release 不包含该展开实现。测试探针可做不调用 Host 的代码形态一致性自测，不改变 release 的路由。723 是代码形状数，不是 DLL MB 或耗时预测；记录实际产物大小、构建时间与内存约束，单编译进程执行。
- **平台：** Windows V8 唯一实施／动态验证。Android 和两家小游戏保持冻结，只记录未来 profile 接入条件；不生成／同步它们的产物。新生成仅使用 native-only 输出边界；Fast 继续关闭。
- **维护：** 复用现有生成器、binding plan、codec 和非计时诊断；增加 mode 选择／路径隔离、生成映射和冷匹配错误拒绝测试。共享模板错误影响一个类型族，必须覆盖已有正负类型、自定义默认值、Ref 返回及实际调用语义。不得删除原断言来接受新路线。
- **Amdahl：** 本批删除段的 f 与新增间接调用／代码布局成本 h 未知，S=1/(1-f*r+h) 不填数字；原调用 2.81 倍不能用于拆解组件，也不承诺本批即追平。此批交付的是已实现并正确性验证的可选执行形态，性能仍需之后的单次正式授权。
- **参照补齐后价值：** 可选代码／包体取舍、统一安全语义、类型与诊断、热重载和可复现交付；不宣称模板展开不可复制。

完成门是：默认 profile 不变、非法 profile／冻结目标拒绝、对象与 DLL 输出隔离；全量签名到实际执行器映射一致且错误映射被拒绝；compact/speed 的 release/test-probes 构建与定向语义、Ref/GC/重入回归按实际完成项记账；speed 的真实正向计数与 compact 的零计数分开保存。未完成的整阶段／独立重建／性能门必须如实保留，旧 DLL 的结果不继承到新源码或新模式。

## 十六、2026-09-09 speed 验收接入与同版本资格（工具合同，Runtime 不变）

本批把第十五节产物接入原有单次正式工具链，不增加 Runtime 优化、不换 V8、不构建冻结平台，也不启动正式 benchmark。

**实测（只读调用图）：** canonical 的 runtimeDll 选项目前只用于 captureRuntime，未传给实际 runJsBradgeBenchmark，因此不能仅凭入口记录证明进程暂存／加载的是所选 DLL。底层已有 runtimeArtifactPath 暂存入口，但其构建检查固定为默认 compact。原 canonical 报告又没有 profile 与双方实际 V8 版本的一致性门；这些缺口必须在下一次正式运行前补齐。

### 16.1 单次产物选择与证据链

1. 只增加构建模式选择 compact／speed，默认 compact，选择对整批五对进程固定。保留原次数、迭代、预热、场景、统计、预算、失败保留和不补样规则；不增加第二套 benchmark 或逐 API 参数。
2. selected profile 决定 release/probes 验证对象；正式执行只能用 release，显式拒绝探针版和 profile 不匹配。将已核实的 Runtime 路径和 profile 从 canonical 入口传入真正的项目暂存／执行器；对实际暂存文件、加载证据及每个进程的 provenance SHA 做闭合核对，不依赖文件夹名字猜模式。
3. 新输入／报告显式记录 profile 和每对进程从实际 raw 转换得到的 V8 版本标签，禁止一批混入不同 profile。旧无标签记录仅按历史规则读取／复核，不追认为 compact，不改旧报告，也不把旧结果继承给 speed。

### 16.2 比较资格与非计时准入

原要求的同 Godot/V8 版本保持。准入先验证选定产物及共同宿主来源，再读取与构建 provenance 中 SHA 相符的 V8 版本头文件，给出构建版本是否一致的结果；它不能代替实际运行标签或所有构建选项的因果隔离证明。构建版本不一致或缺乏版本证据时，在正式进程启动前拒绝；当前 13.6.233.17 与 12.4.254.21 的差异不得被静默接受。

正式运行若将来获准启动，报告还必须核对全部实际 V8 标签与已记录构建版本。偏差作为资格 blocker 保留，不删除不利样本；预算计算不能把资格失败变成性能闭合。新准入命令只产生非计时检查结果，不调用采样 orchestrator，不创建正式 run 或消费单次 benchmark 授权。其他仍缺的独立重建、长会话／人工验收及 speed 完整覆盖不能因版本检查通过而自动闭合。

### 16.3 成本、安全与本批完成门

- 本批删除的是工具链里的错误默认选择与资格盲区，不改变任何热调用步骤，Amdahl 提速不适用；运行包字节、ABI、对象 identity、线程／ABA／GC 均不变。
- 共用原暂存、来源检查、采样与报告器；维护成本是 profile 的全链一致性和历史证据兼容测试。不同平台仍分别验收，本批只支持 Windows V8，不同步其他平台。
- 静态和合成 fixture 必须覆盖默认／speed 路径实际转交、探针和模式混淆拒绝、版本头 SHA 不符／版本不一致拒绝、实际标签不一致阻止闭合，以及旧输入报告可复核；测试不得启动真实 benchmark。
- 最后对两种当前产物执行非计时准入，明确区分“产物来源通过”与“同版本资格通过”。Runtime DLL、冻结输入、main 和旧正式报告前后 SHA 必须一致。参照补齐此能力后的价值仍是可信且可复现的交付证据，不宣称算法独占或性能已达标。

## 十七、2026-09-09 同库 V8 13.6 的隔离共同宿主（先行合同与实施补正）

**设计选择：** 保持当前四份 JsBradge DLL 不变；固定 GodotJS b1d8b3f4 源码的 Windows 比较构建使用与 JsBradge 完全相同的 Puerts 13.6.233.17 头文件与 wee8 静态库。旧 12.4 宿主、provenance、生成型模块及原始 checkout 保留，不把一个降版本 JsBradge 候选的结果继承给当前 DLL。不声明更换依赖会提速。

**实测（只读源码／非计时链接）：** 当前 GodotJS SCsub 对自身及父构建环境添加 V8_COMPRESS_POINTERS，并按固定 v8/include 路径取头。JsBradge 使用 13.6 库时没有定义该宏。独立 Windows C++ 探针以 /MT、C++20、BUILDING_V8_SHARED、无指针压缩／sandbox 初始化相同库，实际版本与头文件均为 13.6.233.17；对象／ArrayBuffer 的固定表达式返回 84，派生 ArrayBuffer allocator 的 RTTI 链接通过。该探针不加载 Godot，也不计时，不能代替 GodotJS 集成验证。

### 17.1 隔离与构建实现

1. 使用 Godot 已有 custom_modules 同名覆盖能力选择新的生成型 GodotJS 模块，不移动原 checkout，不修改现有 modules/GodotJS junction，不覆盖旧模块树。复制仅为固定源码的构建派生输入，不迁移 GodotJS 项目；V8 只放入 Windows x86_64 依赖，字节 SHA 与 JsBradge 构建记录对应。
2. 只允许生成型 config.py／SCsub 的构建适配：V8 消费翻译单元使用 C++20、/MT 和实际库匹配的无指针压缩／sandbox 规则，指向新头文件目录。GodotJS 的对象调用、转换、identity／GC 和 benchmark 业务源码不得特调。既有上游已经按 V8_MAJOR_VERSION 处理 ScriptOrigin 差异；其他 API 若不兼容，先记录具体编译点，不能暗改测量逻辑。
3. 新模块的搜索路径不能污染不消费 V8 的引擎翻译单元，使用模块私有 include/defines。原上游给非 V8 引擎环境留下的全局构建选项不作为 V8 ABI 证据；必须记录并核对真正 V8 翻译单元的有效配置，tests=no 的 template_release 范围不外推到引擎测试构建。
4. 用独立最终程序名称和 provenance 保留旧宿主文件；复用 SCons 对真实未变输入的缓存，不手工复制／伪造对象文件或缓存签名。新构建和 --check 必须核对源、构建适配、头／库 SHA、模块选择、实际编译选项及产物。

### 17.2 成本与完成门

- 本批不删除 Runtime 热步骤，Amdahl 提速不填值；目的是固定比较依赖，不是优化方法调用。JsBradge 运行包字节应保持完全不变，共同宿主的新包体／构建成本单独记录。
- 线程／ABA／回收模型不变，但新 V8 依赖的 GodotJS 环境仍需实际初始化、Object identity、Ref、值／容器、回调及关闭检查；不能仅凭版本字符串允许正式采样。
- Windows V8 唯一活动，Android、微信、抖音和 Apple/JSC 不构建、不同步、不验收。PC 验收宿主是隔离选项，不把新增宿主体积施加到小游戏产物。
- 维护成本是显式、可重放的构建适配和依赖资格检查；所有非生成 GodotJS 业务／绑定源须与固定输入相同。若需要新的运行语义补丁或不能在资源约束内完成，要说明具体缺口，不伪造闭合。
- 完成门：链接／配置探针；生成型输入与模块选择检查；共同宿主构建；双方非计时版本和基础语义验证；选定 profile 的准入；旧宿主、四份 DLL、main、冻结输入及旧正式报告不变。正式 benchmark 仍须之后新的单次明确授权。

### 17.3 编译期头文件次序兼容

**实测（2026-09-09 编译及最小复现）：** 隔离模块的 register_types.cpp 在 V8 13.6 的 v8-array-buffer.h:405 触发 C2990；其 friend class TypedArray 与此前已可见的 Godot 全局 TypedArray<T> 冲突。仅声明全局模板再包含原 V8 头的独立翻译单元也产生相同错误。该失败与 Runtime 性能无关，保留完整编译日志。

构建适配限定为模块私有 CXXFLAGS 提前包含原库已有的 v8-forward.h，使 v8::TypedArray 在解析 friend 声明前已经存在。不修改 GodotJS 业务／绑定源码，不修改任何 V8 头／库字节，不改变 release 优化选项。回归使用 SCons 实际导出的模块参数编译同一最小翻译单元，并保留移除预包含后的 C2990 负向对照；只证明编译期名字隔离，不替代模块链接或运行语义验证。该适配不添加热调用步骤、对象状态或回收规则，无 Amdahl 提速主张；仅用于本节 Windows 隔离宿主，冻结平台不执行。

### 17.4 来源守卫与完成记账

**实施合同补全：** SDK 的完整输入集合及字节必须与四份 Runtime 构建 provenance 一致；模块文件集合在生成前后精确校验，不允许新增源码被事后纳入。所有构建入口以 finally 校验本次调用前后的四份 DLL／provenance；整个对齐工作批另以已有固定 SHA 核对旧宿主、候选与冻结输入。共同宿主可复用 provenance 绑定 SDK、Host ABI、源码与构建适配，不依赖未来 Runtime 候选的代码字节；候选变化由其自身 provenance 与共同准入核验，不能因 Runtime 代码变化强迫未变宿主重新构建。

**实测：** 隔离宿主构建、实际版本／基础语义、四份候选的定向调用，以及两种模式的非计时前置资格已经通过，具体产物、日志、边界与限制统一记录于 Windows 状态第二十七节。新宿主没有改动 Runtime 热调用步骤；Amdahl 提速仍不适用。随后获授权的一次正式启动失败见状态第二十八节；产物／依赖检查没有覆盖正式 runner 的用户目录写入条件，不从这些检查或编译成功推出“已追平”。

## 十八、普通对象调用完整边界：2026-09-09 设计与 09-10 实施记录

以下 18.1—18.8 保留 2026-09-09 的设计与源码审查时点；09-10 的实施以 18.9—18.10 和 Windows 状态第三十二节为准。本节承接已设定的 Windows V8 追平目标，不是新的架构完成声明。设计依据是 Windows 状态第三十一节的旧 ce03a7a6 结果；当前 a322ac1b 同 V8／共同宿主的单次正式结果、未通过的预算及授权消耗统一见第三十三节，正式运行后的同 DLL CPU／机器码诊断见 33.5。目标、原预算与全部安全合同不变；新 DLL 没有继承旧成绩，以下历史设计中的倍率不代表当前测量。

### 18.1 已定位的步骤，不把热点当作倍率归因

- **实测（既有 CPU 诊断）：** 状态 31.5 的 ce03a7a6 调用栈中，scalar 的调用后 Node 同步 inclusive 为 1,880／7,699；values 的参数快照／转换为 1,566／2,209，其中 String 字面量比较在真实调用栈上。不同诊断、重叠 inclusive 与正式场景不能相减或相加计算可删除成本。
- **实测（源码检查）：** v8_typed_bindings.cpp 的普通入口仍依次经过 receiver token 快照、callback plan 解析、通用 supplied 参数快照、可能重入后的复核、对象／签名检查、native kernel、Node 后同步、通用返回物化。第十五节 speed 特化的是 kernel 的 prepare，不是整个 V8 FunctionCallback。生成器现有 specialized callback 表主要是固定 vararg StringName 路线，不能充当全部 native-slot 方法已特化的证明。
- **由实测推导（源码调用计数）：** 正常带 __godotType="Vector3" 的值先在 v8_builtin_object_to_typed_value 中失配 23 次，再在 is_native_codec_builtin_godot_type 中失配 13 次，最后走 x／y／z 结构读取。它并未因此进入 Variant 慢路径。godot-cpp 的 String::operator==(const char *) 每次构造 String(p_str)，后者调用 string_new_with_latin1_chars；因此这条路径有 36 次临时字面量 String 构造，而不只是 36 次无分配字符比较。这里没有动态 malloc 次数或新耗时测量。
- **由实测推导：** 这项字符串工作属于 values 的已定位浪费，不能解释没有显式 JS 参数的 getChildCount 正式倍率。普通调用、值转换、对象返回分别设结构完成门，不能用修好 Vector3 代替修好普通方法。
- **实测（源码检查）：** Node 后同步进入 Object Host 的 query_binding_state，再进入带 BinaryMutex 的 Object::get_instance_binding，并读取实际 parent／inside_tree、应用既有 Global 强弱状态。锁存在不等于已测到锁竞争；同步有回收责任，不是可直接删除的诊断计数。

### 18.2 选择与分工

**设计选择，收益未验证：** 主案是“共享语义 + 构建期可选的完整 V8 回调特化”，并将生命周期降频作为独立安全资格项，而不是在通用入口下面再加一层执行器。

| 路线 | 完整步骤与成本取舍 | 本工作包结论 |
| --- | --- | --- |
| 完整回调按签名共享，compact／speed 分离 | speed 可在调用最外层消除通用 frame／已知签名分发；代码增长显式可选；需要同源错误语义与生成覆盖审计 | 推荐主案 |
| 保持通用回调，只继续缩小 native prepare | 维护增量较小，但不覆盖已经定位的前后处理与值转换 | 不作为本次架构主案；已有成果保留 |
| 普通方法全面改为 MethodBind::call／Variant | 能采用另一种成熟调用形式，但当前 Host V1 没有通用 call 入口，需要 ABI、转换与生命周期适配；也不会自动删掉 Node 同步 | 本包不切换，不以“像 GodotJS”当作已证提速 |

对用户仍是一套兼容 API。compact 是完整可用模式；speed 的额外展开代码可从产物中完全排除。两种模式共享类型、错误、回收与 reload 合同。无需业务管理 wrapper／roots，不新增业务 fallback，不开启 Fast API，也不改对象 identity 结构。

### 18.3 两种模式共用的减法：类型标签只识别一次

保留当前一次 __godotType 属性读取及 V8 String 转换，随后以现有 Godot String 的有界 char32 内容和长度，对只读编译期标签表做无临时 Godot String 的分类，得到内部枚举。现有 builtin reader 与 native-codec 判定共用该枚举。这里的枚举是内部转换分类，不是新增字符串 op／业务分发协议。

完整删除的是反复构造／销毁字面量 String 以及两处重复标签识别；不宣称删除最初 V8→Godot String 转换，也不承诺所有参数转换零分配。Vector3／Vector2／Color 保留原来的结构读取；不能因为标签已知就改变现有输入接纳规则或属性访问次序。

此改动不依赖 JIT、Fast API 或 native 对象状态，适用于所有使用同一转换器的调用，不以 benchmark API 名单筛选。必须覆盖全部标签、未知／空／超长标签、大小写、Unicode、嵌入 NUL、标签与成员 getter 的日志次序、抛错短路，以及标签可写／可配置的既有行为。长未知输入先按长度拒绝候选比较，禁止无界 strlen 或把嵌入 NUL 当字符串结束。

### 18.4 speed：特化的是完整 V8 入口，不仅是 native prepare

注册时根据不可变签名和返回所有权选择共享 FunctionCallback，直接绑定到 V8 函数；每个 API 仍只有一条预定 native 路线。相同签名共用代码，对象 class 约束和默认值留在原计划数据里。新增映射必须记录“实际 V8 callback 形态”，不能仅记录已有 native executor 命中。

目标调用链为：捕获 receiver／Object token → 保留顺序的 supplied 快照 → 最后可重入点后的有效性与参数合同检查 → 实际 native slot／默认值准备 → 同一 Host ptrcall → 既定生命周期处理 → 按声明返回类型物化。异常与不规则输入进入共享兼容解码器，但仍在已选 callback 内完成，不重试另一 native invoker，不产生第二次 Host 调用。

完整减法与限制如下：

1. 对零 supplied 参数的固定签名，不进入通用参数快照函数／通用辅助 frame；但仍按原顺序处理必要的缺席默认参数。对可无副作用读取的标量，使用签名固定的实际存储和来源分类，避免必经 NativeValue 中转／地址 visitor。原实现已按实际数量构造元素，不能把零参数说成仍构造 16 个对象。
2. 对带 getter、复杂值、envelope／容器描述的输入，复用既有快照语义；未证明等价前保留其必要中间存储。不能按预期类型提前跳过实际值会触发的标签／成员 getter，也不能因为第一个参数类型不对而不再读取旧路径会读取的后续参数。
3. callback 的私有数据只能在来源与生命周期证明成立时使用已有 trusted slot 入口。receiver 和 Object 实参仍是不可信地址，不能因 callback 数据可信而跳过它们的 address membership、owner、epoch、generation、active、native_destroyed 与 class 校验。所有 getter 后的 token／plan 复核保留。
4. 参数不足、额外参数、undefined 与真正缺席分别遵守原合同；StringName／NodePath 等可能有可观察资源行为的最终构造和默认值初始化，不提前到后续 getter 之前。类型失败的抛出次序由共享错误阶段保持。
5. 标量／void 返回直接使用声明类型存储和返回编码，删除通用 result variant／返回 visitor 的必经步骤。Object 返回仍进原 external pointer map／弱引用物化；Ref 返回在 Host 前建立 raw Ref-slot RAII，保持原有持有和释放时点。容器事务／vararg／销毁路线不因本次输入换路。

**通用性与维护：** 按签名性质生成，不按 API 名字、调用频率或 benchmark 白名单生成。复用现有生成器、codec、计划与验证原语；提取共享语义时先有回归，不复制第二套错误／GC 实现。新增展开仅在 speed 编译；compact 获得 18.3 的公共减法，但不承受 speed 代码体积。

### 18.5 Node 后同步：候选为 GC 前根准备，未获安全准入

**实测（固定 V8 13.6.233.17 源码／头文件）：** CollectGarbage 在禁止 JS 执行的范围内调用 GC prologue，再进入本轮实际收集；全局句柄的强根遍历读取当时的强弱状态，major 最终阶段会重新 MarkRoots。本仓库当前只有 test-probes 的 GC 计时 hook，没有生产 root 准备 hook。这些是 V8 机制条件，不是 JsBradge 集成正确性证明。[heap.cc](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/heap/heap.cc)、[global-handles.cc](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/handles/global-handles.cc)、[mark-compact.cc](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/heap/mark-compact.cc)。

**待验证设计：** 在 owner-thread 的 collector 边界遍历已有 JS-owned Node 链表，从同一 Host 查询实际挂接状态，更新已有 Global roots；不是新增 identity map、引擎 listener／observer、状态镜像或每节点事件补丁。只有证明所有相关收集入口都在根遍历前执行该准备，才允许删除普通方法末尾仅为 GC root 同步而存在的 receiver／Object 参数查询。构造、首次物化、销毁、取消销毁、失败回滚的必要查询与 native-free 同步失效仍保留；实际自动销毁前必须重新核实离树状态。

该候选不并入 18.3／18.4 的无条件实施范围。删除后同步前必须逐项满足：

- minor／major、增量／并发标记结束、强制 GC、分配触发 GC、native→JS 回调和嵌套调用均满足同一根准备次序；不能只测 LowMemoryNotification。
- GC 前只做 root 决策，不执行 JS，不运行可能析构 Godot 对象／回调业务的完整 drain_gc_releases／record 回收。现有 Ref transition drain 含 recycle，不能整段搬入 prologue。
- Object binding 的 BinaryMutex 与 Host／native→JS 重入路径不能形成递归取锁或锁序反转；若调用点不能证明安全，不启用降频。不能用“主线程”代替锁／重入证明。
- Ref 跨线程发布的强弱变化需要覆盖 GC 判定期间的竞态；prologue 一次扫描不能自动证明并发协议正确。不改变既有原子 epoch／generation 发布，不以永久 root Ref 回避回收。
- 查询失败不能当作离树；必须有保持安全的失败协议。第一次弱回调触发后不能再通过 ClearWeak 恢复该 wrapper 来补救漏 root。
- 全链扫描成本为 O(存活 JS-owned Node 数／次收集)；必须记录大存活集的暂停／保留内存上界，不能限制扫描数量却仍宣称全部 roots 已准确。若得不偿失，此候选不准入，现有调用后同步保持，其他减法可独立交付。

**由实测推导（API 合同风险，未复现故障）：** 当前 v8_typed_object_weak_callback 有 keep_wrapper_strong 后 ClearWeak 并返回的分支。V8 的第一遍 weak callback 合同要求 Reset，且 global-handles.cc 会检查句柄已释放；该分支一旦在第一遍被走到，不能作为合法的复活机制。需先完成可达性／回收协议审查，不能把原测试通过当作此分支合法的证明，更不能直接删除该分支而丢掉仍需保持的 identity。依据为实际 SDK v8-weak-callback-info.h 与上述固定版本 global-handles.cc。

### 18.6 成本模型、安全与四平台条件

**Amdahl 模型：** 对同一负载，T旧＝V8 边界＋快照／校验＋native 准备／Host＋生命周期处理＋返回；T新＝保留步骤＋替代步骤＋新增的代码布局／间接调用／GC 成本。若经对应证据确定可删比例 f、其中实际删掉比例 r、新增成本比例 h，则 S＝1／(1−f×r＋h)。当前 f、r、h 未测，不填预测纳秒、不把 inclusive 当 f，也不把正式 2.543465 的倒数当成某组件成本。若 GC 降频获得准入，其成本比较必须同时计入 M 次调用的参与对象查询与 G 次收集扫描各自的 Node 数，不能只报热调用端的减少。

- **性能：** 18.3 消除已确认的临时构造；18.4 从 V8 入口消除签名已知却仍必经的通用步骤；18.5 只在根协议证明后改变查询频率。消除步骤可由代码和计数验证，最终净收益仍由新候选正式验收决定。Object map、Host 实际工作、必要校验和回收成本不归零。
- **包体：** 现有 speed 相对 compact 增 475,648 bytes，仅属于 native prepare 首批，不能外推为完整 callback 特化的体积。18.3 使用有限只读字符表，无按 API 展开，实际 DLL 增减仍须重建记录；18.4 的生成源码／对象／DLL／构建峰值内存单独记账，仅 speed 承担。18.5 不增第二套对象记录／map，但会改变 GC 工作量，必须计入运行内存与暂停成本。
- **线程／ABA／回收：** 新执行代码不长期保存 raw Object；计划只读且沿原 slot 关闭／tombstone 协议，调用期存储按原作用域逆序析构。用户 getter、Host、native 回调与返回物化的可重入边界不能被融合校验跨越。pointer map 的 native-free exact erase、Ref RAII、显式销毁与自动 GC、关闭顺序均保留。18.5 的额外根条件未证明前不得当成已具备。
- **维护：** 一份转换／错误／所有权语义，两种可审计代码形态；每次 Godot API 生成审计签名到 callback 的全量映射，V8 升级单独审查根遍历／weak callback 合同。需要持续维护的是生成器、差分语义测试和边界资格，不是人工逐 API 补丁。

| 平台 | 共享转换／签名方案 | GC 根准备候选与本阶段状态 |
| --- | --- | --- |
| Windows V8 | 18.3 可实施；18.4 为独立 speed 构建选项；不依赖 Fast API | 能访问 embedder GC API，但上述集成条件仍未验证；本阶段唯一动态验证平台 |
| Android V8 | C++／签名原则可复用，具体 ABI、构建体积／编译资源和运行语义需另验 | 有嵌入式 V8 不等于根协议已成立；冻结，不同步／构建／验收 |
| 微信小游戏 | WASM／宿主适配层仅可采用有相应源码与接口的转换原则；不声称直接复用 V8 callback | 不能假定可访问宿主 GC／Fast API；保留原平台回收策略，冻结，仅历史条件输入 |
| 抖音小游戏 | 同样要求对应 WASM／宿主 ABI 接入条件，不能把 Windows speed 产物施加到包体预算 | 不假定宿主 GC 能力；既有 WASM／扩展兼容条件未因本案闭合，冻结 |

平台 JIT 与 GC API 权限是不同条件；本包不以小游戏 JIT 的未知状态推断这些优化可用。所有增大包体的展开能力是可选模式，但任何发现的正确性修复不能成为 speed 专享。

**参照补齐后的产品价值：** 这些步骤减法均可复制，不把 GodotJS 不能做到作为商业前提。追平兼容调用是准入；可选包体／速度构建、统一 TS API 与生成验收、自动生命周期、诊断、可靠 reload／rollback、可复现构建及长期兼容才是持续交付价值。批量 API 可另有通用收益，但不代偿本工作包的失败。

### 18.7 固定交付顺序与退出门

1. 设计确认后先落 18.3：复现旧临时构造路径与现有属性访问日志，增加正负语义测试，再修改分类器。测试探针只数不计时；必须证明移除的是临时字面量构造，而非绕过 getter 或特调 Vector3。无新增正式 run。
2. 落 18.4：按声明签名生成完整 callback，先覆盖零 supplied 参数／标量／Object 返回，再按同一机制扩展支持类型；分组只按签名性质，未覆盖的 API 路线和原因可审计。每组先锁定失败语义，再验证一条 native Host 调用、重入／错误 token／ABA／Ref／默认值／异常展开；不以局部覆盖宣称全量完成。
3. 18.5 独立先做根协议资格证明及必要的非计时 GC 语义验证。在查询、并发、锁、first-pass 任一条件不成立时，禁止删除普通调用后同步；不追加其他 lifetime cache／listener 绕过。该项不是前两项可承诺的性能收益。
4. compact／speed 的 release／probes 按实际完成批次重建、运行完整 Windows 正确性与产物来源／可重建检查，交付绑定精确源码的候选。必要的定向计数／CPU 诊断用于验明步骤，不创建第二套成绩，也不据此宣布追平。
5. 候选就绪后才申请一次新正式验收授权，沿用原场景、次数、统计和预算；所有不利结果保留。method_call、Object 返回、生命周期和组合负载均须满足原门槛，长会话／发布条件另行真实完成，才可关闭目标。未达门槛不得转去用 batch 或 builtin 覆盖失败。

**2026-09-09 设计时点的产出边界：** 仅为源码审查与设计草案。当时尚未实施分类器、完整 callback 或 GC 根准备；没有新构建／测试性能、没有将旧 DLL 成绩继承给设计。本节不修改当前正式报告、Host ABI、main、冻结平台输入或工作树既有成果。

### 18.8 同日只读安全审查补正：Ref 发布窗口与持锁回调

以下补充的是 18.5 的资格证据与缺失测试，不改变前两项的推荐设计，不将 GC 降频升级为可实施方案。

**时序说明：** 本小节下文保留运行前的只读推导。后续 18.12 获批的隔离诊断已在当前 speed release／probes 复现 owner-thread ShaderMaterial 场景的 first-pass GC fatal；实际结果与尚未修复的商业阻断统一见 [Windows 状态第三十五节](windows-v8-runtime-status.md#三十五ref-发布窗口真实-gc-隔离诊断2026-09-10)。跨线程、增量交错和持锁重入仍未验证，不因一个真实复现而宣布这些条件全部闭合。

**实测（当前源码）：** Godot RefCounted::reference 在引用数增加到 2 时，经 Object::_instance_binding_reference(true) 调用 Host reference_callback。JsBradge 的 instance_binding_reference_callback → accept_engine_object_host_ref_transition → publish_ref_transition／enqueue_ref_transition 只发布原子状态并入队，owner-thread 同样没有立即更新 V8 Global。Global 的强弱更新位于 drain_ref_transition_queue_at_safepoint → set_refcounted_wrapper_external_reference_on_owner_thread。普通 native-slot 回调末尾只刷新 JS-owned Node；Ref 对象在该刷新函数开头直接返回，不会顺带消费 Ref 队列。

**由实测推导（条件时序，不是已复现崩溃）：** 初始 refcount=1、Global 为 weak 的合法 Ref wrapper，增加一个引擎持有引用后，可以出现“published=true，但 Global 仍 weak”的窗口。如果 JS 已不再持有该 wrapper，并在队列消费前触发实际 GC，现有 weak callback 会读取 published=true，走 18.5 指出的 ClearWeak 分支。该条件不必依赖跨线程：同线程的原生引用增加与随后脚本分配之间也需要覆盖。一个有源码依据的业务测试候选是 ShaderMaterial::set_shader 持有 Shader 的 Ref；此 API 在当前清单中是 native-slots。该候选尚未运行，不能宣布其必然崩溃或给出发生概率。

**实测（测试覆盖检查）：** v8_typed_bindings.cpp 中现有 refcountedStrongAfterReference／refcountedWeakAfterDereference 检查，均先手动调用 drain_gc_queue_at_safepoint，再检查 Global；末尾还以 Reset／enqueue 模拟释放。它们验证了“消费队列后的状态收敛”，没有覆盖“发布后、消费前发生真实 GC”。V8Runtime::run_gc 自身也是先 LowMemoryNotification、后 drain_gc_queue_at_safepoint；不能假定显式 GC 入口已自动消除此窗口。此处不否定其他既有测试的已验证范围。

**实测（参照调用图）：** 固定 GodotJS 源码的 InstanceBindingCallbacks::reference_callback 经 Environment::add_async_call；后者仅在非 owner-thread 时入队，owner-thread 直接 exec_async_call → reference_object → ClearWeak／SetWeak。不能只看到函数名含 async 就说两者行为相同，也不能由此推出 GodotJS 的全部跨线程 GC 行为已经被本次审查证明。JsBradge 是否可安全采用同线程即时 root 更新，仍需结合本仓库的 Isolate 进入／关闭与回收协议验证；不能机械复制这一分支。

**实测（引擎锁范围）：** Windows 的 BinaryMutex 是非递归 mutex。Object::get_instance_binding 在持锁期间可调用 create_callback；free_instance_binding 在持锁期间调用 free_callback；_instance_binding_reference 在持锁期间调用 reference_callback。JsBradge 自己已检查的 create／free／Ref Host 回调没有直接执行 V8，但这不证明同一 Object 的其他 token 回调都不会 native→JS 重入。

**未验证的集成条件：** 如果另一 binding 回调持有某个已被 Runtime 跟踪的 Node 的 mutex 时重入 JS 并触发 GC，prologue 全量 Node 查询可能再次取同一把锁。当前没有这样的实际死锁复现；设计也不能用“只在主线程运行”排除此条件。不得为了通过而取消锁、跳过 identity 校验，或假定所有第三方回调永不重入。

安全门据此增加明确检查：

1. Ref 从 weak 所需状态转为 strong 所需状态后，在任何队列 drain 之前触发真实 GC；验证 wrapper 的可观察状态／identity 保留，first-pass 没有非法 V8 操作，随后解除引擎引用可回收。分别覆盖 owner-thread 和跨线程发布，不以手动 Reset 代替收集。
2. 覆盖增量标记的根准备之前／之后发布 Ref 转换，以及完成收集前的交错；仅证明一次 prologue 看到了队列，不等于证明整段竞态安全。
3. 用有界、可退出的语义测试检查持锁 binding 回调→JS→GC 的路径；先确认实际入口和锁范围，不把无输出的超时直接解释为死锁，也不在未隔离的用户进程里制造挂死。
4. 若确定 first-pass 非法分支可达，修复必须满足 compact／speed 相同正确性合同，并先完成原回归不能覆盖的新用例；不可仅移除 ClearWeak 分支、永久保活所有 Ref，或依靠每个普通 API 额外清队列掩盖 GC 边界缺口。

本次只读审查进一步说明：18.5 目前不能贡献任何已承诺的性能收益，Ref 根协议也需要单独闭合；18.3／18.4 的入口与转换减法不以降低这些安全要求为前提。尚未修改 Runtime／Host、运行新 GC 用例、构建 DLL 或启动正式 benchmark。

### 18.9 2026-09-10 实施确认

用户以“可以”批准实施 18.3 的类型标签减法与 18.4 的可选 speed 完整回调特化，18.5 的 GC 降频仍不启用。执行细目保留在 [本轮内部实施台账](../../.superpowers/sdd/jsbradge-windows-v8-call-boundary-implementation-2026-09-10/jsbradge-windows-v8-call-boundary-implementation-2026-09-10.md)，不新增并行活动设计或状态文件。该批准不是新正式 benchmark 授权；本节前述来源审查和未验证条件保留，新的实际实现／产物按 Windows 状态记账，不回写历史成绩。

### 18.10 2026-09-10 已实施结构与验收边界

**实测（源码、生成、构建与非计时调用）：** 18.3 已在共享转换路径实施，23 种标签的真实 C++ 零分配分类和 V8 getter 顺序／异常用例通过。18.4 已实现 11,890 个 native-slot 方法到 723 个完整 callback 形态的注册期映射，保留 1,119 个元数据签名、108 个真正缺席时初始化的默认值函数，以及全部既定非 native-slot 路线；没有按 benchmark API 筛选。

compact／speed 的 release／test-probes 四产物已完成编译／链接并分别通过 safety／binding-plan，speed 两份 session 通过。固定 probes 用例中 speed ordinary 完整入口命中 8,192 次、Host 8,192 次；identity 命中 2,048 次、兼容解码为 0、Host 2,048 次。原复杂值、默认值／错误次序、getter 后 token 与 plan 校验、Node 后同步、Object map 和 Ref 返回 RAII 均保留。动态覆盖限于所列签名族，不能将全量生成映射数说成 11,890 个 API 都已经实际调用验收。

**实测（成本）：** 同源 speed release 比 compact 增加 3,939,328 bytes（约 3.757 MiB）；compact 本批仅增加 1,536 bytes，不承担 speed 展开。完整 callback 生成源码为 3,695,975 bytes，源／对象／DLL 分别记账，精确 SHA、对象大小、验证日志与剩余门见 [Windows 状态第三十二节](windows-v8-runtime-status.md#三十二2026-09-10-完整调用入口工作包实施与验证记账)。没有以当前计数估计 Amdahl 数值或追平倍率。

**实测后的验收边界：** 本工作包的 a322 候选已有一次独立正式性能结果，但仍未追平，见 Windows 状态第三十三节。完整 Windows 阶段与最终工作包审查的已验证范围由第三十二节记录，不能继承到后续改动。33.5 另记录 full callback 的 supplied frame 整块清零证据，不将源码层的实际数量构造等同于机器码没有容量级初始化。后续 18.11 已产生新 e2a 候选，其限定验证与未测性能边界见第三十四节。18.5 GC 降频未实现、未启用；18.8 Ref 发布／first-pass 合同缺口仍待独立闭合。本包的结构完成不能代替这些安全资格、独立重建和最终性能／发布验收。

### 18.11 supplied frame 初始化修复：实施前成本与安全合同（2026-09-10）

用户明确确认“按此范围修复”：仅给 V8NativeSuppliedFrame 增加用户自定义默认构造函数，保留成员默认值、实际参数数量构造与逆序析构；不改通用容器、GC、identity、Host，不启动正式 benchmark。此项修正 18.4 的已实现入口，不扩大为新的缓存、回收协议或架构迁移。实施与新产物证据仍统一写入 Windows 状态。

**实测依据与完整步骤减法：** 33.5 已在 a322 的三种 callback 机器码与两种直接调用者栈偏移上确认额外的 3,640-byte memset。当前编译器 optional::emplace → _Construct → _Construct_in_place 使用带空括号的 placement new；当前 frame 没有用户自定义构造函数，产生 frame 值初始化的预清零。采用空函数体的默认构造，令其成员执行既有默认初始化，从源头删除整个“对未使用容量清零”的步骤，不删除任何已构造对象的初始化，也不以手写 memset 长度或编译器专用 pragma 掩盖问题。

**通用性与范围：** 修改只在 speed 的统一 V8NativeSuppliedFrame 定义处，不按 API／参数值／benchmark 名称选择。所有使用该 frame 的带实参 callback 共享修复。零 supplied 参数本就跳过 emplace，不承诺因此缩短其路径。JsBradgeCallLocalArray 原文件不变，不把修复扩散到 compact 或其他容器；现有 callback 签名数、默认值函数、映射和 native 路线不变。

**线程、ABA、重入与回收证明义务：** frame 仍是当前 C++ 调用栈局部对象，不向 TLS、record 或 JS 发布。三个数组的指针=nullptr、count=0、initialized=false，frame 的 refresh_count=0／reentered=false 均来自现有成员默认值；未使用 raw bytes 不可读取。仍由 placement array-new 构造实际数量的元素，构造中途异常按 C++ 数组规则回滚，已完成数组按原成员／元素逆序析构。receiver／Object token 捕获、getter 顺序与异常、重入后 plan／generation 复核、默认值与 Ref RAII、Host 后 Node 状态同步、identity map 与 GC 全部不动。本修复不证明或修复 18.8 的独立 Ref 发布窗口。

**包体与平台条件：** 不增加数据成员、记录、堆分配、签名展开或生成表；C++ 对象布局保持原成员集合。源代码修改不以增大包体换速度，但 DLL 字节与代码布局仍须重建实测，不能预先宣称必然减小。Windows V8 在本轮重建并核对实际指令；Android V8 原则上可复用相同 C++ 初始化规则，须另验其编译器／ABI，仍冻结。微信／抖音的既定 WASM／宿主适配不使用此 Windows V8 callback，本修复不为它们引入包体或宣称运行收益；两平台不生成、同步、构建或验收。compact／speed 选择与各平台预算不变。

**维护成本与 Amdahl：** 只维护一处明确构造意图及回归，不增加第二套参数／错误语义。回归须能拒绝把构造恢复为隐式或首次声明 =default 的变异；同时检查真实局部数组的元数据、0／1／16 元素构造／逆序析构与异常回滚，不能仅用正则匹配当成行为证明。机器码验证另绑定新 DLL 和精确 MAP，确认删除容量级清零，保留实际数量初始化。对某一同源负载，若被删除的清零实际占比为 f、其他变化代价为 h，则速度比上限模型为 1/(1−f+h)；当前 f、h 未测，ETW memset self 不是 f，不填收益纳秒或追平承诺。零 supplied 的本步骤 f=0，不用该修复解释或承诺关闭正式 method_call 缺口。

**参照补齐后的价值与验证退出门：** 此实现纠偏可被任何参照复制，不把它当竞争壁垒。产品目标仍是兼容 API 的性能准入、可选体积模式、自动生命周期、可靠 reload／诊断与可重建交付。先锁定旧代码失败，再做最小修复；保留构造／析构、错误、Ref／GC 与 session 正确性，并以新精确源码／DLL 记录验证范围。不得继承 a322 的正式成绩；修复完成不等于追平目标或商用门通过。

**实测后的执行状态：** 本限定修复已完成，真实编译 RED／GREEN 与两项构造变异、四 DLL 重建、12 组语义／两组 arena、两模式非计时准入及新 DLL 的三类实际机器码检查均通过。精确成本、输入、证据和未完成门只维护于 [Windows 状态第三十四节](windows-v8-runtime-status.md#三十四supplied-frame-限定修复与新产物验证2026-09-10)；不扩大原授权，不将本次非计时验证写成新正式成绩。

### 18.12 Ref 发布窗口隔离诊断：批准范围与执行计划（2026-09-10）

用户明确批准“该非计时诊断”。本项只新增诊断与证据，使用当前 speed release e2a565b3 与同源 test-probes 1aba8cb2；不修改 Runtime／Host／GC，不重建任何 DLL，不构建冻结平台，不启动正式 benchmark。按 writing-plans／executing-plans 在当前研发工作树内执行，不创建新工作树、提交或另建活动架构文档。

**目标与假设：** 实际检验 18.8 的 owner-thread 发布窗口。ShaderMaterial 经 setShader2 持有 Shader，在同一次 call_ts_instance 的 JS 函数内撤去直接 JS 引用并分配，检查实际 GC 是否触发 first-pass 合同错误；若正常返回，则通过 Shader 上的独有 expando 与控制组的严格 identity 检查原 wrapper 保留。创建／赋值使用独立 JS 子函数，返回后才分配，不创建 Shader 的 JS WeakRef，不跨 host→JS 边界提前清队列。该候选尚未运行，不能先宣布必现。

**隔离与观测：** 每个 DLL 各运行“JS 强引用保留”和“仅引擎 Ref 保留”两个独立子进程。每进程最长 60 秒；V8 old-space 上限 256 MiB，固定 256 次、每次 524,288 个数组元素，最多保留 16 个数组；累计元素载荷约 1 GiB、保留载荷约 64 MiB，不等于进程总内存。监控进程 private／working-set，超过 1 GiB 后终止，轮询间隔 200 ms，故不是操作系统硬内存沙箱。保留 stdout、stderr、退出码与超限原因，超时／超限／OOM 均归为诊断未完成，不当作目标缺陷证据。probes 现有 observer 内部包含时钟读取，此诊断不增加计时、不输出 pause 字段、不产生性能样本，只读取 GC 次数与 arena 状态；release 不伪造不存在的计数。

**计划与文件责任：**

- [x] 新增 tests/helpers/v8-ref-gc-publication-fixture.cjs：真实 SDK bundle 与 GDScript 夹具；JS 阶段执行赋值／固定分配／expando 核验，随后另一阶段解除 Ref，最多 8 次既有 run_runtime_gc 检查 active record、identity、Host binding 与待处理队列归初值。缺失 GC 证据记为未充分触发，不算安全通过。
- [x] 新增 tests/helpers/run-bounded-godot-diagnostic.ps1：仅监控本次 Start-Process 创建的隐藏 Godot 子进程，记录资源终止原因，不碰既有用户进程。
- [x] 新增 tests/run-v8-ref-gc-publication-diagnostic.cjs：严格绑定当前 DLL／provenance／宿主／SDK，生成独立项目，串行运行四个固定进程；保存全部结果，区分合同 fatal、语义失败和基础设施未完成，不循环加压、重试或挑选结果。
- [x] 先运行 Node／PowerShell 语法检查，再运行 node tests/run-v8-ref-gc-publication-diagnostic.cjs；依据真实输出记录结果。运行前后对既定 Runtime／Host／正式工具、四 DLL／provenance、110 项冻结输入和正式证据重新封存比较；结果统一追加 Windows 状态，不重写旧报告。

**成本与边界：** 本项不删除生产步骤，不改变线程、ABA、回收协议或四平台产品代码，发行包体增量为零；诊断仅在 Windows 执行。维护内容限于隔离夹具、资源保护和证据分类。Amdahl／追平收益不适用，不从 GC 次数推导耗时。即使复现，也需另行提交安全修复设计，不能自动批准 18.5 的 Node GC 降频。当前诊断不是跨线程或增量标记交错证明；产品价值仍是性能合格且自动安全回收的兼容 API，不能把缺陷修复本身宣称为竞争壁垒。

**实测后的夹具修正：** 首次固定四进程已完成：release／probes 的 engine-ref-only 均报 V8 first-pass handle 未 Reset 的 fatal，两个 JS 保留组均完成分配、expando／identity 检查，但后续 setShader2(null) 被当前绑定以类型错误拒绝，未完成回收。因此只修正测试清理阶段为撤去材质及 Shader 的 JS 引用，让真实材质析构解除引擎 Ref；不修 Runtime，不更改先前赋值／分配阶段或压力参数。使用固定 --reclamation-controls-only 仅补完两份 DLL 的控制组，保留初次全部原始文件，不重复已复现的崩溃组。该补完不属于性能采样或修后正确性通过，精确结果见 Windows 状态后续诊断节。

**执行完成边界：** 两份修正后的控制均以退出码 0 完成保留／自动回收检查，两个 engine-ref-only 的原始 fatal 保持失败结论；诊断完成不等于缺陷修复。最终证据审计通过，SHA 与 290 项边界核对由 Windows 状态第三十五节维护。本轮只增加诊断与记录，没有把此结果自动升级为任何 Runtime／GC 修改或正式 benchmark 授权。

### 18.13 Ref 根同步修复授权与首个限定实施段（2026-09-10）

**授权事实：** 用户随后批准“完成中文安全设计并修复 Ref 根同步缺陷，验证同线程、跨线程与关闭回收；保留 GC／identity 合同，不启动正式 benchmark”。因此修复工作已获准，不再将 18.12 的“仅诊断”写成当前权限；该授权不等于完整协议已经定案或正确性通过。

**已确定的第一段：** 合法 owner-thread 的 referenced=true 回调，在既有原子发布与入队之后、返回引擎之前，对已绑定且仍活动的现有 Global 立即执行已有的保活 setter。只提升，不在这个回调里降级、消费队列、查询 Host 或回收 record。发布／消费序号、ref_external_reference 的已消费状态及队列 pin 保持原义；referenced=false 仍由原安全点消费。

**实测依据：** 第三十五节的实际 release／probes 失败用例已经是本段 RED：同一次 JS 执行中 setShader2 完成后再分配，原 wrapper 进入不合法 first-pass。固定 V8 上游的 ClearWeak 调用链没有分配、JS 执行或 Godot 调用。本段不通过业务保留额外 JS 引用、克隆 wrapper 或改变 Shader API 来绕开错误。

**安全与成本模型（设计论证，不是新 DLL 实测）：**

- 删除的是同线程“已经发布需要保活、却等到下一次 host→JS 边界才应用 root”的等待阶段；不删除原队列／校验／回收步骤。所有 RefCounted 使用同一 Host 回调，生产分支没有 Shader、方法名或 benchmark 场景特判。
- is_owner_thread 必须先于任何 owner-only 的 disposed／active／Global 读取。只有未 disposed、未 detached、仍活动、未 finalization_complete 且 Global 非空的 record 才尝试提升；setter 再检查 owner、record 归属、Ref 类型与 native_destroyed。空 Global 不能复活。关闭过程中不新建 wrapper、不改 isolate 所属线程。
- 保持 Host 已有 callback-in-flight、binding runtime/generation 校验，以及 GC／native-free／Ref 三队列 pin；提升不推进 generation、不撤销 pin、不改变 consumed count，因此不引入 record 复用／ABA 新窗口。
- Host 当前在 Object binding mutex 内回调。本段只调用已审查的 Global 强弱状态写入，不进入 Host 查询、ObjectDB、完整 drain、native 析构、业务 JS 或新锁，故没有添加 Object mutex→另一把锁→Object mutex 的锁链。首次保活是单向提升；回调中不运行 SetWeak 或 GC。
- 保证的起点是合法 owner-thread true binding 回调，不是原生引用计数变化前。Godot 的脚本／extension refcount hooks 先于 instance binding；这些 hooks 发生的同线程重入仍需完整协议覆盖，不能由本段保证外推。
- 当前 V8 GC first-pass 中反向 ClearWeak 的旧错误分支**尚未删除**。在完整跨线程收集协议闭合前直接改为 Reset 并允许丢失 wrapper 状态，会掩盖另一条失败路线。本段通过避免已证明的同线程过晚保活来修复对应触发条件，不把剩余错误分支称为正确实现。
- 不增加 record 字段、身份表、Host ABI、生成签名或平台 SDK；compact／speed 共用同一实现。包体实际变化由四份 DLL 重建后记录，不能提前报零字节。Windows 本轮动态验证；Android 仅同类 owner-thread V8 原理适用，未构建或验收；微信／抖音仍按冻结的实际 JS/WASM 后端条件单独实现，不能把 V8 Global 修复当成小游戏已具备该能力。
- 热成本只落在 Ref 状态回调的 owner 判断及必要 root 提升，普通零 Ref 方法没有新增入口工作；false 消费与 native 回收仍在原处。没有可用组件耗时测量，Amdahl 可改善占比未知，本段不承诺加速或追平。维护面为已有 arena 回调及真实 GC 回归，不新增分发或监听层。参照可复制此纠错；产品价值仍由兼容 API 性能、自动生命周期、构建诊断、reload 与长期稳定性共同形成。

**跨线程尚未闭合的具体问题：** 原 Godot RefCounted::reference/unreference 在进入 Object binding 回调前先改变原子引用计数；现有 Runtime 只能看到后到的通知。仅在 GC prologue 消费一次，或在 Host 回调内增加 mutex，都不能据此证明覆盖计数已改变、回调尚未到达的交错。本轮不把这个未验证方案实现成生产同步层；跨线程真实 GC 与关闭交错仍属于本次获准修复的待办，而非通过项。第一段不改变 worker 发布路径，不代表完整 Ref 根同步修复完成。

**首段执行计划（在现有脏工作树，不提交或另建工作树）：**

- [x] 备份现有四 DLL／provenance、两份 Runtime 文件和相关测试／文档，封存冻结输入及原正式证据。
- [x] 先在既有 test-probes arena 真实 Ref 用例中要求保活在 drain 前发生，并检查消费账本与弱化仍延后；重建旧生产逻辑的 speed probes，确认新断言 RED，不用手工 Reset 当成真实 GC 证明。
- [x] 在 accept_engine_object_host_ref_transition 的成功入队之后加入单向 owner-thread 提升；不改 weak callback、Host、identity 或其他 GC 路径。重建四份 Windows compact／speed release／probes。
- [x] 让原固定分配／expando／自动回收夹具针对精确新产物运行，保持原失败证据；补跑原 safety／binding-plan／session 与 arena 正确性检查，核对队列及关闭归零。当前阶段只有这些检查实际完成后才可记通过。
- [x] 记录本段实际通过范围、精确 DLL／源码输入和包体，明确完整跨线程协议与正式性能仍开放；不以部分修复关闭商业验收目标。

**实测后的边界：** 本限定段完成。另一个真实 Godot Thread 在同一次 JS 执行内先取得 Ref、完成通知并 join，后续才分配的固定诊断，仍在新 speed release／probes 触发 first-pass fatal；保留 JS 引用的控制组通过。精确产物、8 个同线程成功、12+2 既有验证和 4 个跨线程用例统一见 Windows 状态第三十六节。当前仅同线程已证明的窗口被修复，整体修复未完成。

### 18.14 完整 Ref 根协议的必要条件与变更边界（2026-09-10）

**撤回与适用范围补正：** 用户明确要求继续 Godot TS 脚本方案、不扩到修改 Godot 核心。下文提出的引擎改造方向撤回，不是待用户批准的活动方案。其中“原生对象尚存活就必须永远保留原 wrapper 状态”超过本稿 4.2／12.2 允许弱 wrapper 冷重建的原合同，不能作为修改引擎的前提。保留下面的源码反例供追溯，但不能把它外推成 Runtime-only 修复不可能；当前执行以 18.15 为准。

**源码核实与由实测推导：** 以下论证排除单次 prologue 快照作为完整方案，不声称已经运行了 GC 中途并发交错，也不把尚未定案的同步方法当成产品结论。

固定 Godot 4.6.2 的 ResourceCache 在 resource.cpp:840 的 get_ref 中，持缓存 mutex 从 Resource* 构造 Ref；资源析构在同一 mutex 下删除缓存项。core_bind.cpp:122 的公开 ResourceLoader.get_cached_ref 直接进入该路径。只需预先给内建 Resource 设置固定缓存路径，worker 仅获取引用、不修改资源，就能从非持有型缓存获得一个新的合法 Ref。这不能被概括为业务无保护使用裸指针。

对“prologue 只提升已发布根”的候选，存在下列源码允许的交错：

1. 原 wrapper 已 weak，原生 Resource 仍由 Runtime 的一个 Ref 保持存活；GC prologue 读取到无外部引用并返回。
2. worker 经 ResourceCache 锁内获取新 Ref，完整完成 1→2 和 Host 发布，并返回持有引用；不必卡在原子计数与回调之间。
3. owner 的 V8 GC 到达弱对象判定，Global 仍未提升；现有 first-pass 分支非法，若只改 Reset 则原 wrapper 状态丢失。

这个反例不要求在原生析构后取得悬空对象，也不要求调用者自己保留额外 JS 引用。第三十六节已复现的是更早的 join-before-allocation 窗口；本段交错尚未动态安排，不把两者混写为同一个实测。它也不证明所有可能的 Runtime-only 协议都不存在，只证明“一次扫描当前队列”的必要关系不够。

**必须同时满足的两段关系：**

- 引擎获得外部 Ref 与 GC 的根判定有共同线性化点：获得先完成，就必须保留原 wrapper；回收先决定，就不能让随后成功获得的 Ref 指向仍存活 native Object，却意外丢掉该 Object 原 wrapper 的状态。
- 同步不能在 V8 弱判定结束后就无条件解除：现有 native retain 要等 owner safepoint 才释放，原生对象在此期间仍可由缓存取得。需要把“决定回收、禁止新引用取得或确认仍须保活、延迟 native 析构”放进同一个生命周期协议。仅锁住 GC 的前半段不自动解决后半段。

当前 Host V1 的 referenced 布尔通知发生在 Godot 计数变更之后，没有在计数变化前仲裁获取／回收的能力；回调还位于 Object binding mutex 内。不能把新增一把回调锁当成此前计数变化已被序列化，也不能在锁内同步等待 owner 执行业务／Host 查询。owner 的 pre-binding 脚本／extension hooks、GC 嵌套、回调入队 pin、generation、CLOSING 后生产者退出都必须纳入同一证明。

**明确不采用的捷径：** 不将 Global 写入搬到 worker；不从 first-pass／second-pass 复活被 V8 清掉的 handle；不永久 root 全部 Ref，不丢失 expando 后新建 wrapper 冒充保留；不把 ResourceCache 单入口作为覆盖全部 Ref 的特例；不新增 identity 缓存或恢复 ABI 4／listener 叠层；不通过删除测试或放宽自动 GC 语义宣布成功。

**下一范围建议（设计方向，尚未实施）：** 将 Windows 引擎侧的 Ref 获取／回收与 Runtime GC 根决策作为一个事务来设计，必要时触及 Godot 核心 RefCounted／SafeRefCount 的边界，而不是继续修改一个晚到通知消费者。当前不指定未证明安全的全局锁实现：它会影响整个引擎的 Ref 热路径，且必须处理缓存锁、Object binding mutex、脚本重入和延迟析构。修改通用 Godot 核心是比本次 Runtime 局部修复更大的作用范围，未按此建议修改或重建引擎；需先明确这一扩展范围，再以精确实现和交错验证证明它。

**五维成本与八问约束：** 该方向删除的是“引用取得已成功，却只能在收集后补救 root”的错误阶段，不是普通调用成本；通过 Ref 获取／回收基本操作通用化，不按 Shader、缓存路径或 benchmark API 特判。线程／ABA／关闭安全尚未形成可执行证明，因此不是已定案实施合同。引擎同步的 CPU 代价、包体和宿主 ABI 增量未测，不填零，也不承诺提速；普通方法无 Ref 的 Amdahl 可改善占比不能由本修复推得，更不能声称关闭约两倍调用差距。Windows 是唯一可实施／验证平台；Android V8 只列同类引擎集成条件，微信／抖音须依真实 WASM 与宿主 GC 接口分别设计，三者继续冻结。compact／speed 仍仅在包体与调用代码生成上可选，同一后端的正确性合同不得成为可关闭选项。维护代价是 Godot 更新时审查引用计数、资源缓存、hooks、GC 和 session 关闭的共同协议；不向业务转嫁保活责任。参照补齐后，本项仍只是应有的正确性，JsBradge 的产品价值须来自性能合格的兼容 API、可选体积、构建／诊断、reload 与长期稳定性，而不是这个修复本身。

### 18.15 回到原 wrapper 合同的 Runtime-only Ref 修复（2026-09-10）

**范围与依据：** 用户要求按原 TS／JS Runtime 目标继续。只改 V8 arena／绑定生命周期及测试，不改 Godot 核心、Host 实现／ABI、V8 SDK 或生成内核，不重跑正式性能。采用系统化调试、测试先行与完成前验证；在现有研发脏工作树内执行，不提交、不迁移 GodotJS，不另建平行架构。

**合同澄清（源码核实／设计判断）：** 原 4.2／12.2 明确允许 Global 已空且 native 仍活时冷重建唯一 wrapper，已有强 JS 引用期间 === 必须保持。不能从这个许可推导“已完成的外部保活可随意漏掉”：36.4 的 worker 已完成并入队、之后才开始分配，必须保留原 expando，原断言不改。另一方面，V8 已回收弱 wrapper 后的迟到通知不能复活句柄、误删仍被 native Ref 持有的对象，或把合法通知计成非法 token。原生对象寿命与 wrapper 寿命分开，框架自动处理，不要求业务配对引用。

固定 GodotJS 的 reference_object 对已空 Global 返回失败、不复活句柄，weak first-pass Reset 后走延迟 free_object，最终释放自己持有的 native 引用；该参照不是同源新运行证据，也不证明它覆盖所有交错。Puerts 固定 CppObjectMapper 以弱缓存管理包装对象，并区分是否负责 native finalize；其引擎对象模型并非 Godot RefCounted，不移植 PAPI／缓存结构。

**限定实施：**

1. 在 arena 所属 isolate 注册 GC prologue，类型限 Scavenge、MinorMarkSweep、MarkSweepCompact、IncrementalMarking，排除已经到弱回调处理阶段的 ProcessWeakCallbacks。从现有 Ref 队列 acquire 读取当前链，对已发布 true、仍活动且句柄非空的 Ref 只提升根。不摘链、不修改 consumed ledger、不降级、不执行 Host／Godot／JS／分配／回收。析构及 detach_for_isolate_dispose 成对注销。
2. V8 weak first-pass 只 Reset 此 handle 并按既有机制入队；删除反向 ClearWeak。必要根的生效在收集前完成，first-pass 不承诺复活或恢复 expando。
3. 合法 record 的迟到 Ref 通知遇已空 Global，不访问该 handle；按原子发布／消费账本收敛，再沿原冷重建／回收机制处理。失效地址、epoch／generation 或错误线程仍必须拒绝，不能以“迟到”为由放开这些检查。
4. 原生 Ref 最终释放统一调用现有 release_retained_refcounted_through_host，归还框架确切持有的一份 Ref，以 Host 实际返回判断 native 是否销毁。删除“从已消费外部状态推断一定只剩一份，选择要求必然销毁的入口”的分支；不改 Host，不手工多减一次或失败后重复释放。Ref 退役先撤销 active／receiver，不把“准备归还”写成 native_destroyed；保留尚欠的 direct_ref_retained、native pointer 和 awaiting_gc_release，Host 失败可重试，只有成功才记一次 release。Node 销毁的原事务不改。
5. 已进入退役但仍在 detach 前的合法通知照常发布，不接触 Global。一般安全点与关闭均处理退休队列：binding 未脱离时保留 pin 并推迟消费；已 detach 才无 V8 地消费。关闭还须先确认每份引用已归还、所有 binding 已脱离、live bindings／callbacks in flight 为零，再消费退休通知，最后 finish_close，不能清零掩盖漏项。

**审查边界（源码条件推导，尚无动态交错复现）：** Godot 计数先变、回调后拿 binding mutex，通知可能乱序。活动记录现有“布尔状态严格交替”的 parity 检查存在合法交错反例；这不是非法 token，不能直接删检查后相信最后一个 bool。本次退休记录不再要求 parity，因为不会再据其操作 V8；活动记录的并发乱序根协议仍是独立开放项，本包不将其标成修复或全并发安全。

**线程／ABA／重入证明范围：** 队列节点已有 queued pin，owner 不会在 GC prologue 同时执行 drain/recycle；外线程仅向头部发布，既有链在该遍历中不会被 owner 摘除。prologue 不查询 Object binding mutex，避免 GC 发生在引擎回调内部时反向加锁。登记／注销与 arena／isolate 寿命绑定。迟到通知不创建 wrapper，不更改 generation；旧队列完全退出、binding 已 detach 后才允许 record 复用。最终 native 归还使用已有 detach-before-unreference 事务，外部 Ref 仍由 Godot 原有原子引用计数保护。本包不声称所有 GC 中途新获得的 Ref 都保证保留旧 expando；对已回收对象仍按原冷重建许可，不将未覆盖交错写成通过。

**五维成本（源码步骤已核实，耗时未验证）：** 完整步骤减法为删除 first-pass 的非法保活尝试、删除最终释放时旧状态推断的双分支；增加每个实际 GC 的待处理 Ref 链遍历，不增加新的身份缓存。O(p) 遍历中的 p 是当时待处理队列长度，不扫描全部 API／全部记录。退休收尾还在每次 arena GC 安全点末尾增加一次 Ref 队列检查／消费，空队列也有 owner 校验与原子 exchange 成本。调用图位于 V8Runtime 的 run_gc／drain_pending_jobs；没有给每个 native-slot ptrcall 插入一遍此扫描，但不能说整个普通调用、signal 或 frame 负载零增量。若长期没有普通安全点，后续 GC 可能再次遍历未消费链。两模式 release 实际各净增 512 bytes，probes 各增 16,384 bytes，详细产物见状态 37.2；这些是文件大小，不是暂停或 CPU 成本。实现 compact／speed 共用，不能让 GC 正确性成为体积模式的可关闭选项。Windows 实测；Android V8 只列源码适用条件，微信／抖音依宿主 JS／WASM 合同，不构建、同步或验收三冻结平台。维护面限 arena 回调生命周期、原释放入口与回归，不新建引擎引用计数维护分支。无组件计时，Amdahl f 和新增 h 未知，模型仍为 1/(1−f+h)，不能由修复崩溃推出追平速度。参照补齐后，此项仍是应有正确性；价值须由普通 API 性能、构建／诊断、reload、包体选择与长期稳定性兑现。

**执行与验证计划：**

- [x] 封存当前四产物、相关脏源码、14 份动态证据和 Godot 核心参考文件；目标目录为 .generated-checks/v8-ref-root-gc/before-1789026977638-45368/，299 项清单 SHA 为 eca9eaf9fa8214221944a08c329283ee9254e454aceb2771d3314ca0eb45902f。
- [x] 使用原 worker engine-ref-only fatal 作收集前漏根 RED；新增真实 arena 探针的旧逻辑 RED 退出 1：两 session 均实际 GC 清空后才由 worker 持 Ref，refGcBeforeLateReference=true，随后 release／冷重建／最终释放三项 false，rejected 增 1。隔离证据及原 DLL／provenance 在 .generated-checks/v8-ref-root-gc/red-1789027633158-43920/，不以手工 Reset 冒充 GC。
- [x] 修改上述限定生产路径，保持现有 safety／binding-plan／session／arena 断言，按精确新产物运行原 owner／worker 有界分配夹具；先 speed probes 定位正确性，再重建四 Windows 产物。原失败全部保留，不重采正式样本。
- [x] 检查关闭与迟到发布、实际回收和 source／DLL provenance；两模式 16 个固定进程、12 组语义与两组 arena 均通过，compact 完整阶段（含有限内存／稳定性）与两模式非计时准入退出 0，统一回填 Windows 状态。独立重建、新正式性能和本包未覆盖的并发仍开放，不以本包完成关闭商业目标。

**实测后的执行状态：** 本限定修复与上述验证已完成；本次未修改 Godot 核心／Host、未构建冻结平台、未重跑正式性能。精确产物、退出码、资源观察及保护清单仅维护于 Windows 状态第三十七节。活动 Ref 通知乱序未闭合，不把既有测试通过当成全部并发安全或追平 GodotJS 的证明。

### 18.16 Ref 通知失效提示与原生状态核对（2026-09-10，已批准的限定修复）

用户已确认：Ref 通知只表示状态需要核对，不把最后到达的布尔值当成真实引用状态。只修改 Runtime arena／绑定及测试，复用 Host V1 的 query_binding_state；不改 Godot 核心、Host 实现／ABI、V8 SDK、Node 后同步或 identity，不启动正式 benchmark。本节先记录中文设计与成本；动态结论仍以 Windows 状态的新精确证据为准。

**源码核实与实测：** Godot RefCounted 先修改原子计数，再执行 ScriptInstance hook，最后在 Object binding mutex 内发通知。因此 2→1 的 false 可晚于随后 1→2 的 true 到达。旧 Runtime 按 delta 奇偶和最后 bool 判定活动记录，既可误拒合法通知，又可能使用过期状态操作根。现有 Host 的 binding-state 已返回真实 reference_count，本修复无须增加引擎接口。该真实乱序现已在两份旧逻辑探针复现，修后同组通过，精确失败／成功证据统一见 Windows 状态第三十八节；不把有限测试外推为全部交错证明。

**完整步骤减法与通用性：** 删除通知“必须交替”的 parity 判定、最后 bool 到 wrapper 强弱状态的推断，以及 attach 将尚未处理的通知提前记为已消费的步骤。发布计数仍用于检测遗漏／并发新通知，不再承担 native 状态镜像。所有 RefCounted 共用同一消费者，生产分支没有类名、API 或 benchmark 特判。GC prologue 对现有待办链的有效活动 Ref 仅保守提升根；新 wrapper 也对尚未核对的通知保守保活。正常 owner 安全点才通过现有 Host 查询真实计数并应用根状态；弱句柄已空时不复活，最终只归还框架的一份 retain。

**线程、ABA、重入与回收：** 外线程只发布／入队，原 owner-thread true 单向提升保留；GC prologue 不查询 Host、不摘链、不分配。正常消费者保留 membership、runtime/generation、binding、ownership 与存活检查；现有队列 pin 和框架 retain 分别保护 record 与 native。查询后再次核实记录及发布序号；有新通知则保留待办与保守根，不根据旧快照提前弱化。Host 查询失败不得把待办当成成功消费，不清空引用或伪造 native_destroyed。已退役记录维持 18.15 的 detach 后无 V8 消费与归还失败可重试；不引入 worker 操作 Global、新锁、额外身份缓存或引擎引用计数维护分支。attach 返回的真实状态仅作为初始快照，不能覆盖并发发布的序号。GC 中途新取得引用与任意第三方 hook 的全部组合不因有限用例通过而自动闭合。

**真实非计时复现：** 仅在 test-probes 中，利用现有 GDExtension ScriptInstance 接口给独立 RefCounted 测试对象安装可控 refcount hook；不修改 Godot 或生产 ScriptInstance。线程 A 实际释放外部 Ref 后停在 binding 通知之前；线程 B 在 Runtime 仍持有 native retain 的保护下实际取得 Ref，并先完成通知；随后允许 A 的旧通知到达。核对真实计数、发布计数、拒绝数、原 wrapper／expando、正常弱化、实际 GC 与最终 native 回收。另覆盖相反最终状态、查询期间新发布、关闭及既有迟到／失败重试用例；阻塞只针对隔离测试对象，使用有界等待和子进程超时。先保存旧逻辑失败，再重建新逻辑，不修改旧原始报告。

**五维成本：** 新增的是正常安全点对待处理活动 Ref 的原生状态查询，每个本轮被取出的记录至多一次，不在每个 native-slot callback／ptrcall 内新增查询。GC prologue 仍为 O(p) 待办链遍历；待办未消费可能多保活一次 GC，实际暂停与峰值内存须验证，不能报零成本。没有每 API 代码展开、新 record 身份表或平台 SDK，DLL 净增量须四产物重建实测；compact／speed 同安全合同，正确性不是可关闭的体积选项。Windows V8 本轮实施；Android V8 将来须有等价原生计数查询和 owner 安全点，当前冻结。微信／抖音的 JS／WASM 桥接并无本 Windows Host 合同，须按各自后端另行适配，当前不生成、同步、构建或验收。

**维护、Amdahl 与产品价值：** 维护面为原 Ref 通知消费者、初始 wrapper 保活和真实交错回归，避免再维护一套从 bool 重建引擎计数的算法。若同源负载被删除步骤占比 f、新查询等增量占比 h，模型为 1/(1−f+h)；f、h 未测，本项不是提速或追平承诺。参照实现同样能采用该正确性处理，产品价值仍须由普通 API 性能合格、可选体积模式、自动生命周期、构建诊断、reload 与长期稳定性兑现，不能拿修复自身缺陷当竞争壁垒。

**本批执行清单：**

- [x] 备份四 DLL／provenance、27 份相关文件及 14 份当前动态证据；.generated-checks/v8-ref-notice-state/before-1789032125673-13632/ 的 304 项清单 SHA 为 c2f741844d7f184322c96657be2555a3770b4d784c5e77044493c0c2cfee8647。
- [x] 先完成真实乱序 test-probes RED，并封存精确 DLL、源码来源、退出码和失败报告；c0a31b55 两 session 均实际出现发布值 5→6（后到 false）、原生计数 2，漏根／状态／最终释放三项 false，拒绝数各增 1。证据路径及 SHA 见当前 Windows 状态。
- [x] 实施限定消费者／初始保活修复，运行同一真实用例 GREEN、查询期间增减、失败重试与创建／冷绑定路径；两个 session 原乱序四项和 18 项边界断言均通过。首轮构造夹具二次申请错误及其失败证据保留，纠正到生产已有 record 绑定路径后通过。
- [x] 重建四份 Windows 产物，原 owner／worker GC 的 16 个固定进程、12+2 动态语义组、speed 正确性、compact 完整阶段与两模式非计时准入通过；两份 release 本次各净增 1,024 bytes，probes 分别净增 25,600／24,576 bytes，不继承旧正式性能。
- [x] 独立源码审查未发现本批新增阻断问题，304 项相关输入及全部证据审计通过，统一回填 Windows 状态第三十八节；独立重建、正式性能和未覆盖并发不冒充通过。

**实测后的完成边界：** 本批 Runtime-only 限定修复完成，当前源指纹、四产物 SHA、失败／成功用例与完整阶段均由 Windows 状态第三十八节维护。设计中的新增 query 使用已有 Object binding mutex；构造类型判定也有实际工作，未测其独立 CPU 成本。查询前后校验不构成任意 Host／第三方 JS 重入的证明，现有 Host query 无该重入。修复交付后另获一次正式测试授权，当前 speed 候选的同库五对结果与复算见 Windows 状态第三十九节，整体性能仍未通过；本项不宣称追平或全部并发闭合，不用跨 run 的比值变化给本次 Ref 步骤单独归因。

### 18.17 普通方法的连续区间校验合并（2026-09-10，先设计后实施，限定验证已完成）

**实测依据：** 当前 0cbf6776 的普通方法 full callback 使用通用 callback-slot membership 入口，随后 receiver 再检查一次相同 owner／session 上下文。调用后 Node token 做地址与 generation 检查，Host query 返回后 setter 再做 owner／地址检查。既有属性入口已经使用受信 callback 数据，但本节不照搬其省略 receiver membership 的做法；普通方法仍明确保留 receiver 地址合法性检查。正式 getChildCount() 为零 supplied，不进入此前 frame 清零分支，不能把该修复作为本节的性能依据。

**实施范围与完整步骤减法（设计，不是性能结论）：** 仅在现有可选 speed 模式的完整 native callback 接入新入口，compact 与 legacy／销毁／signal／属性入口保持原路线。删除三项完整操作：不可从 JS 构造的 callback data 的集合查找；receiver 在同一已验证 callback 区间重复执行的 owner／session 前置检查；Node query 无重入返回后的重复 owner／地址范围检查。普通无重入 receiver 的独立 recordContextValidationCount 应从每次 1 降为 0，但仍执行一次 receiver membership、全部 generation／native-destroyed／类型形状验证；回调上下文计数、Host ptrcall 次数和 Node query 次数不降。普通 Node 成功路径的 record membership 源码次数由 3 变为 2，不宣称为 1 或零。

1. speed 的私有栈局部 method-entry view 保存本次已验证的 arena／epoch 与现有不可变 plan 指针。callback slot 仍检查 owner thread、disposed、runtime epoch、kind、role、owner、isolate、tombstone、active epoch 和 payload。只从实际 V8 FunctionCallbackInfo.Data 进入受信入口，旧公共 resolve_callback_slot 继续先查 membership，非法 C++ token 入口不放宽。
2. receiver token 仍在实参转换前捕获。转换可能执行 getter／JS 时，原 reentered 标记强制重新解析 callback 数据并比较计划；只有该最终无重入片段才能使用 callback-context 已验证入口。该入口先查 receiver 地址归属，再读取 record；保留 epoch／generation 范围、generation exhausted、active、registry、owner record、native destroyed 及 namespace／engine object 形状检查。Object 实参继续走原公共 resolver，不把不同 arena 的验证合并。
3. Node 查询仍由原 token 或 cold 入口先检查 owner／membership／epoch／generation。现有 Host V1 query_binding_state 只校验 session、锁住并读取 binding，读取 ObjectID、祖先标志、parent／tree 状态；不调用 JS、V8、销毁／回收或修改 Runtime session。返回后 speed setter 仅省去已成立的 owner／地址判定，仍保留 active、finalization、JS-owned、Node-compatible 和 native_destroyed 检查，再按原状态切换 root。不得跨其他 Host API 套用这个证明；compact 仍执行原完整 setter guards。

**线程／ABA／回收证明边界：** callback slot 的存储到 isolate 释放才销毁，JS 无法制作其 internal field 指针；旧函数依靠 epoch／tombstone 拒绝，不把 payload 当成永生。method-entry view 不写入 record、TLS、JS 或新缓存，不新增 native pin。receiver membership 在任何解引用前成立；用户 getter 后重做 callback 校验并使用原 captured generation，不能把复用后的同地址 record 当成原对象。Node query 的跨线程 native-free 通知仍只同步失效／撤索引并入队，record 回收只由 owner 安全点执行，query 不进入该安全点；返回后的 native_destroyed 检查保留。该限定证明不覆盖任意第三方 Host 替身或新引擎行为；Host V1 实现变化后必须重审。

**明确不做的减法：** 不按 is_const、方法名或 benchmark 名单省 Node 查询；不添加调用效果白名单，不改 GC 频率，不增加 observer／route／listener、对象缓存或引擎状态镜像。Godot 元数据尚不足以证明所有间接调用的生命周期效果，完整 Node 归属事务本批仍保留。Ref 根通知、identity pointer map、孤儿 Node GC、native retain、Host ABI 和引擎均不改。本节也不把祖先标志检查误称为昂贵 RTTI 树遍历。

**五维成本与平台条件：** 不增加逐 API 代码或状态表；新增入口仅由 JSBRADGE_NATIVE_CALL_SPEED 编译，compact 不承担加速代码。栈局部 view 只增加 arena／epoch 信息，实际布局和四 DLL 字节、构建资源必须记录，不能以源码行数推包体。Windows V8 是唯一构建／验证平台；Android V8 将来只有在同等受信 callback 数据、owner 回收和无重入 Host query 合同下才能复用，当前不编译。微信／抖音当前 JS／WASM 路线不使用本 V8 native callback，不宣称可直接复用或已获收益，仍冻结。安全合同和用户 API 在 compact／speed 之间相同，变化只在已证明连续区间的冗余步骤。

**维护成本、Amdahl 与参照补齐后价值：** 维护一处 speed method-entry admission、一个保留 membership 的 receiver 阶段入口和 Node setter 的条件 guard，旧公共不可信入口保留。静态门须限定 helper 调用点，动态门须覆盖 getter 重入、ABA、失效、错误参数顺序、错误线程、关闭及 Node 原生销毁。对同源负载，若本节可删步骤占比为 f、布局／新 helper 等增量为 h，则上限模型为 1/(1−f+h)；f、h 未测，不填写纳秒或追平承诺。Node query、引擎执行、参数／返回和计数器成本均仍在，不能将本节当成已经消除全部 2.063377 倍差距。参照实现可以采用同样减法；产品价值仍须由兼容 API 性能合格、可选体积、自动生命周期、构建诊断、reload 和长期稳定性兑现。

**执行与退出清单：**

- [x] 封存本批 311 项相关输入，备份 32 份文件、四 DLL／provenance 与 14 份既有动态证据；路径 .generated-checks/v8-method-boundary/before-1789040215577-12840/，边界 SHA 为 73c814b862ec5a3fc961551c40ccd247d5f5e93dc97cff971441fa69f954089a，正式 run 保持 15 项。
- [x] 新结构回归在旧代码上退出 1，接线后通过并拒绝 7/7 新破坏变异；公共 resolver 与原 9/9 phase 变异继续保留。
- [x] speed-only 接线完成；speed 两 session 的 C++ self-test 为 40／40，compact 仍为 22。Node setter 的新增六项只检验状态 guards，不冒充真实 GC 交错。
- [x] 四产物重建，COFF 定义符号确认新入口只进入 speed；普通与 identity 的独立 receiver 上下文计数归零，Node query 保持原值。原 Ref-GC 16 进程、12+2 动态语义／arena、speed 正确性和 compact 完整阶段通过。首次完整阶段的旧 helper 名称断言失败保留，只对齐两处测试名称后原入口退出 0，未因此再改 Runtime。
- [x] 两模式非计时准入、311 项相关输入及补充 kernel 测试、全部新证据审计通过，统一回填 Windows 状态第四十节。speed release 净减 140.5 KiB、compact 大小不变；新 DLL 无正式性能，不继承第三十九节。

**完成边界：** 当前完成上述限定减法和所列验证，随后独立增量审查未发现本次新增阻断，见 Windows 状态 40.6；无需因本次审查继续改动或重复完整测试。未删除 Node 状态查询事务，不承诺已追平。精确四产物、失败／成功日志、步骤计数与包体只维护于 Windows 状态第四十节；新输入独立重建、任意原生并发销毁、第三方 Host 变更及完整商业目标未自动闭合。binding mutex 不是 Object lifetime pin，不将 record-ABA 的限定证明扩成任意跨线程 native free 保证。

**随后正式验收：** 新获单次授权后，8bb5ad92 已完成固定五对正式测试和复算，精确结果见 Windows 状态第四十一节。普通调用耗时比下降到 1.861794，但仍未追平，数据管线出现不利变化；这些跨 run 比值不是各项已删步骤的独立成本。保持当前候选与全部样本，不把本节结构完成升级为性能或商业闭合。

### 18.18 普通 String 输入共享转换：可选 speed 有界 UTF-16 路径（2026-09-11，已实施并完成 Windows 非计时验证）

**实测依据：** Windows 状态 42.4 的当前 DLL 栈包含 Dictionary 输入转换、V8 Utf8Value 和 PackedStringArray 操作。已读源码为 v8_typed_bindings.cpp 的 v8_value_to_godot／scalar Variant／signature String 分支，以及 v8_native_variant_container_methods.cpp 的两处 PackedStringArray 输入。它们反复创建 UTF-8 中间表示，再由 Godot 解码；不是 Godot String 返回 JS 的 make_v8_string，不能把已有返回方向优化重算一次。固定 GodotJS 默认采用 UTF-16，还可利用已有 StringName；后者的命中率本次未知。

**目标与范围（工程设计，不是已实现收益）：** 在 v8_string_conversion 中集中一个只接受 primitive v8::String 的共享输入转换器；普通方法的 String 参数、primitive String→Variant，以及通用／typed PackedStringArray 输入统一调用。原 v8_value_to_godot 对非 primitive 的强制转换继续沿原路径，不改变 ToString／getter／异常次序。返回方向、StringName 缓存、Object identity、Node/Ref 根协议、Host ABI 和生成器不改。本包不顺带调整 Number→Variant 规则、容器 receiver 验证或生命周期。

**完整步骤减法与物理路径：** compact 保留紧凑输入路径；speed 对长度不超过 256 个 UTF-16 code unit 的 primitive String，复制到本次调用拥有的固定上限缓冲区，验证编码兼容条件，再由现有 Godot UTF-16 接口构造 String。该路径删除 UTF-8 长度计算／编码、中间 UTF-8 动态缓冲的申请与释放，以及 Godot 因负长度额外进行的 strlen；保留一次 V8 字符数据复制、必要的 Godot 解码和最终 String 存储。由于 V8 `WriteV2` 使用 `uint16_t`、Godot 接口使用 `char16_t`，实际实现采用两个各 257 元素的有界数组，逻辑容量为 1,028 bytes；不能称为实际机器栈增量。超过上限或未获语义准入的输入直接使用原转换；不引入按输入长度增长的栈分配、常驻字符串表或新 Global。

当前固定 [V8 13.6.233.17 官方头文件](https://raw.githubusercontent.com/v8/v8/13.6.233.17/include/v8-primitive.h) 的 String::Length 以 UTF-16 code unit 计数，WriteV2 可按给定 offset/length 写入调用方缓冲；要求自行保证容量，终止位须显式计入。实现只使用公开 API，不借用 V8 内部字符指针跨越 Godot 调用，不依赖 Fast API／JIT。256 是内存上界的初始工程选择，不是依据某个 benchmark key 调出来的最佳参数；本包不扫阈值挑成绩。

**实施前补充（2026-09-11）：** 本地 SDK 的 WriteV2 接收 uint16_t，而 Godot String::utf16 接收 char16_t。为避免靠不同 C++ 字符类型的指针别名成立，使用两个各 257 元素的有界数组，在兼容检查循环中逐项复制已写入的前缀；未使用容量不初始化也不读取。逻辑缓冲总容量因此为 1,028 bytes，而不是单数组的 514 bytes；复制增量须计入 h，机器栈和净性能仍待验证。新计数仅在 test-probes 的既有 registry 中保存，不新增 release 状态或对象根；原生差分探针复用既有 arena 验证入口，分别覆盖通用／typed PackedStringArray 转换，不假称公开 wrapper 一定同时走两条内部路线。

**正确性与准入：** 不直接假设 UTF-8 和 UTF-16 解码对全部 JS 字符串等价。Godot 两个入口都解释 BOM、遇 NUL 截止；UTF-16 还处理字节序和孤立代理项。初始直达路径只接收已验证无 NUL、无需 BOM 处理且代理项配对合法的短输入；其余走原转换，保持旧错误／替换行为。空串独立处理；传入 Godot 的长度有界，检查乘法／终止位容量。不得把本包扩大为重定义公开 NUL、BOM 或 Unicode 合同。primitive String→Variant 仍必须是 STRING，不仿照参照的动态缓存分支改成 STRING_NAME；相等字符串、不同字符串、Typed Dictionary 类型要求、String／StringName 区分均纳入差分。

**线程／ABA／回收证明义务：** 缓冲属于当前 callback 的 C++ 栈，重入有独立实例，不放 TLS、record 或脚本堆；转换结束后不得保存其地址。V8 Local 保持源值可达，获取字符时可能发生 V8 内部工作／GC，不能把字符串复制声明为全程禁止 GC。新路径仅在 IsString 后进入，不执行业务 ToString/getter；非字符串保持旧路径和最终 token/plan 复核。该转换不读取或缓存 native Object 指针，不增加原生引用，不移动或回收 identity record，因此不新增一套 ABA 协议；它也不替代原调用的 owner/generation/native-free 检查或证明任意跨线程销毁安全。异常、部分构造与长输入 fallback 必须按原 RAII 清理，无待办跨越 callback。

**性能 × 包体 × 平台矩阵 × 维护 × 正确性：** 性能上有具体被删步骤，但新增长度判定、UTF-16 兼容检查与 Godot UTF-16 解码仍有成本，尤其 Godot UTF-16 内部可能多遍历，不能仅由“少一层编码”断言净提速。所有增大代码以换速度的分支只编入已有可选 speed；compact 不承担该缓冲／分支，错误和类型合同相同。共享函数不按 API 或签名复制代码；两模式 release/probes 的 DLL 净字节、构建资源和实际机器码应在实施后记录，当前未知，不预支包体收益。Windows V8 是唯一实施／验证平台；Android V8 未来须核对同一公开 API 和 Godot 编码合同，当前冻结。微信／抖音 JS/WASM 后端没有该 native V8 转换入口，不能直接搬代码或外推收益，也不增加 SDK；它们仍冻结。维护新增一处有界转换与一个语义差分集，不维护两套对象寿命或每 API 特例。

**Amdahl 与参照补齐后的价值：** 对同一负载，若可删 UTF-8 路径实际成本占比为 f，删除比例 r，新增分类／复制／布局等成本为 h，则 S=1/(1−f×r+h)，理想上限为 1/(1−f)。本轮 inclusive 2,103 既不是精确 f，也不是可删除的全部编码成本，不能填入该公式承诺倍数。此包对零 supplied 的 getChildCount 普通调用不提供字符串收益，不能代偿该项失败。GodotJS 也能采用同一有界复制；产品价值仍需由普通 API 合格性能、可选体积、框架自动回收、构建诊断、reload 和长期兼容兑现，不把通用编解码改进当不可复制壁垒。

**单包执行与退出门（已完成，不追加正式诊断场景）：**

- 先封存现候选与脏源码，建立非计时新旧路径差分：ASCII、Latin-1、中文、合法代理对、空串、255／256／257 边界、长串、内嵌 NUL、正反 BOM、孤立代理项、拼接／slice 字符串，以及非 primitive 转换的 getter 日志和异常次序。
- 完成共享转换接线；test-probes 只计直达／原路径次数。覆盖普通 String 方法、Variant Dictionary 键和值、两条 PackedStringArray 输入，证明未按方法名或固定 key 特调。compact 保持原物理路径。失败不得削弱旧断言、静默改类型或跳过 getter。
- 用新四产物执行原 Windows 正确性与相关 codec／生命周期回归，核对源码指纹、实际 DLL、机器码和包体。阶段结果归入唯一 Windows 状态文档，不继承 8bb5ad92 的正式性能。
- 本包以结构减法及语义验证为实施完成门；正式提速需新的单次授权后才可测。若语义不等价或新成本抵消收益，保留失败、停在该包，不扩大缓存／代码生成或转投 Layer 3 掩盖结果。普通方法 Node 同步仍是独立尚未获安全删除准入的工作，不在本包尾部顺手修改。

**实测（实现状态）：** 共享 `read_v8_primitive_string` 已接入普通 String 参数、primitive String→Variant 和通用／typed PackedStringArray 输入；非 primitive Value 保留原 Utf8Value 强制转换。compact 不启用 UTF-16 直达；speed 仅接收短、无 NUL、无需解释开头 BOM 且代理项合法的 primitive String，内部 U+FEFF 仍可作为普通内容。原生新旧解码差分、实际公开 API 和两种 profile 路径回归已接线并执行。

四 DLL 身份、包体、具体路径计数、COFF 反汇编、Windows 阶段及审计只由 [Windows 状态第四十三节](windows-v8-runtime-status.md#四十三普通-string-输入共享转换windows-非计时完成2026-09-11) 维护，本架构不再复制一份动态结果。COFF 中看到的是 speed 对 `WriteV2` 和 Godot `String::utf16` 的引用／调用，不是 Runtime 自己定义了 V8 函数；它也不等于完整 DLL 的逐行归因。

**完成边界：** 本包的结构减法与非计时语义通过不证明 ns/op 改善，剩余阶段的完成情况以唯一状态记录为准。Node 后同步、identity、Ref GC、Host ABI 和平台冻结边界均不改。正式性能必须另获单次授权，仍使用完整的原场景集、五对进程与原预算，既观察 data_pipeline 也检查其他机制是否回退；不以只测字符串或容器代替全套测试，不预支追平结论。

**随后正式验证：** 用户单次授权后，315549f1 已完成完整固定五对测试及原始值复算，见 [Windows 状态第四十四节](windows-v8-runtime-status.md#四十四315549f1-单次正式结果容器改善混合帧通过普通调用仍未追平2026-09-11)。结果支持保留该通用减法，但不等于普通方法、对象生命周期或全部商业负载达标；信号的不利跨 run 变化也保留。下一工作仍以普通调用／对象往返的实际步骤为重点，不由本次汇总数字许可删除 Node 同步、增设缓存或扩大 Layer 3。该次授权已消耗。

### 18.19 私有回调数据与已知分配地址的重复检查减法（2026-09-11，限定实施与验证完成）

**实测（本轮源码，不是新增计时）：** 当前 speed 普通回调的 `snapshot_v8_native_method_entry` 再次调用 IsObject／InternalFieldCount 检查 Data；但两个生产安装入口都先通过 `make_v8_callback_data` 创建并校验私有两字段对象，写入 slot 与编码 epoch，失败时不发布 callback。JS 不得到这个 Data 对象，不能通过借用方法、改 prototype 或参数 getter 修改它。对象 receiver 并无这个信任条件，仍须在读取记录之前检查地址归属。

当前普通回调在原生调用前已解析 receiver，调用后 `refresh_js_owned_node_state` 又对同一地址进行一次 `owns_record_address` 二分范围查询。arena 的页由独立数组拥有，`pages` 扩容只移动所有者，已发布数组不搬迁；回收／teardown 只更新记录和 generation，不释放这些页。V8Runtime 拒绝在 IsInUse 时 dispose，真正销毁 arena 在 isolate Dispose 之后。因此本 callback 已验证记录的**分配地址归属**可持续到返回，但其**对象存活／generation**不能持续假定。identity map 则只由检查过归属的私有 publish 入口写入，lookup 从锁内复制的记录地址已有内部来源保证；锁和当前 tuple 校验仍必要。

**本包范围与完整步骤减法：** 只在现有可选 speed 启用，不改字符串路径、Host、引擎、GC 时机或 identity 存储结构。

1. speed 完整普通方法只从实际 FunctionCallbackInfo.Data 读取注册器保证的布局，不再重复 IsObject／InternalFieldCount。保留 slot、编码 epoch 解码及 owner／session／isolate／kind／role／tombstone／active epoch 验证；getter 后的 callback/plan 重验证完全保留。通用公共 decoder 及其他 callback 的形状检查不变。
2. 普通方法调用后只对**已由本次 resolver 验证的 receiver**复用分配地址归属：传入该 resolver 输出的 record，与原 token 指针核对；owner、disposed、arena、captured epoch/generation 及记录当前字段重新检查，然后仍执行原 Node query/root 更新。Object 实参仍走原 token 入口及地址查询，不把 receiver 的证明扩到其他对象。公共／cold 入口继续完整地址检查。
3. speed identity hit 复用 map 私有发布入口已证明的地址归属，不再二分查页；保留 map mutex、snapshot tuple、active／finalization／disposal、arena／registry、epoch／generation、native_destroyed acquire、binding-active 及 engine pointer/key 校验。publish、exact erase、native-free 同步失效、弱引用与冷物化均不改；没有第四种对象缓存。

**线程／ABA／回收证明边界：** 复用的是“这个 record 的内存仍属于 arena”，绝不是“native Object 仍然活着”。native 调用可以重入、销毁对象和复用记录，新入口必须读取原 captured generation 与当前 generation 并拒绝 ABA；不能刷新 token 后把新对象误当旧对象。arena 析构仍受已进入 isolate 的寿命边界约束，跨线程 native-free 仍同步置位并撤销 map 后入队；不改变其锁、原子或回收时序。本包不新增 native pin，也不证明任意外部线程绕过 Godot 约束同时 memdelete 安全。若未来允许页缩容、Data 暴露、其他 map 写入者或 entered isolate 下释放 arena，必须同时撤销本包优化。原地址不可信的 receiver／Object 实参仍不可跳过 membership。

**结构验收预测（不计时）：** speed 普通 receiver 的 native-call 前地址查询仍为 1；post-call 该 receiver 的地址查询从 1 降为 0，Node token/current-state 检查和 Host query 次数不减。speed identity 命中从每次 1 个地址范围查询降为 0，map 查询／锁、generation 和物化行为不变。compact 保持原路径。新 test-probes 分别计 Node 地址查询／已知地址重验、identity 地址查询／已知地址读取；计数只证明指定步骤，不能推出纳秒或追平。

**性能 × 包体 × 平台 × 维护 × 正确性：** 删除的是共享普通调用入口的 V8 元数据形状查询及上述重复二分地址查询，不按 API 名称或 benchmark 场景筛选。新增的是少量 speed 分路、记录指针对照和私有字段重验 helper，无新常驻对象表／JS root／逐 API 生成体。所有增大代码以换速度的部分仍可由 compact 排除；DLL／COFF／构建资源在实施后逐产物记录，不预支体积收益。Windows V8 是唯一实施和验证平台；Android V8 将来须满足相同私有 Data、稳定页寿命及关闭合同；微信／抖音 JS/WASM 后端无本 native V8 入口，不能直接套用，三者均冻结。维护面是一个受信元数据入口、一份公共/已知地址分流和不变量测试，不引入新的生命周期算法。

**Amdahl 与产品价值：** 若这些可删步骤在同源负载中的占比为 f、实际删除比例 r、新分流和代码布局成本为 h，模型为 S=1/(1−f×r+h)，理想上限 1/(1−f)。f/r/h 没有独立计时；旧 CPU inclusive 和 1.914201 总耗时比均不能填入 f。Node 实际状态查询、native 调用、其他校验仍在，不能承诺本包单独追平。参照实现也能利用相同的元数据／内存寿命不变量；JsBradge 的产品价值仍须来自合格普通 API 性能、可选体积、自动回收、诊断、reload 和长期稳定性。

**执行门：** 先封存 315549f1 与脏源码，新增静态 RED／破坏变异；再落限定实现与 probe guard 测试，实际验证页扩容不搬地址、旧 generation、跨 arena／错误线程／关闭拒绝及既有 getter/ABA/生命周期回归。guard 人工变异不冒充真实并发销毁。四 Windows DLL 的 safety/session/binding-plan、arena、字符串原用例和阶段验证必须绑定新产物；公开步骤计数与 Node query 保持原语义。正式 benchmark 本轮不运行，任何新性能结果仍须另外的单次授权。未达到安全或计数门就停在本包，不追加缓存或转投 Layer 3。

**实测后的完成边界：** 上述 Runtime-only 限定减法、非计时计数、真实原生→JS 重入页扩容、guard、四产物回归及 Windows 阶段已完成，精确产物和证据只见 [Windows 状态第四十五节](windows-v8-runtime-status.md#四十五受信回调元数据与已知地址重验2026-09-11实施与验证记录)。实际 Node 查询、map 锁与可变存活字段检查保留，未新增身份缓存或改 GC／Host。该完成不等于当前 997219a7 的正式性能达标，不继承 315549f1 数字；本轮不继续修改 Runtime 或追加正式采样。

**随后正式结果：** 用户另获单次授权后的完整测试与复算见 [Windows 状态第四十六节](windows-v8-runtime-status.md#四十六997219a7-单次正式结果普通调用与-identity-改善整体仍未追平2026-09-11)。预定的普通调用／identity 方向出现有利结果，但目标未完成，其他机制的不利变化也保留；不能因此宣称每步成本已测出、所有路径无回退或实际 Node 同步可删除。该次授权已消耗，未重试、补样或修改 Runtime。

### 18.20 固定 native 计划的冷准入与调用期动态校验分离（2026-09-11，先行合同；限定非计时验证完成）

**实测（源码核验，不是计时）：** 997219a7 的 speed 完整回调已经在 getter 后重验 callback／receiver／Object 参数，再检查 dispatch 的实际 class_id 和实参数量，随后仍调用 `jsbradge_validate_native_method_call`。该通用函数重新检查 plan／signature／MethodBind、registry／receiver、INSTANCE、类兼容、参数数量、容量及存储。固定 callback 的生成映射已在发布时运行 signature matcher；`resolve_native_method_plan` 只返回解析成功的句柄。两处 prototype／template 安装入口已有继承筛选，但 `get_direct_method_data` 尚未显式核对其参数数量元数据与 native spec 完全一致。默认参数的表地址／索引／initializer 也在每次缺席时重复验证。因此本包先补齐发布端的完整合同，再删除相应热检查，不把“生成器应该正确”当作接线证明。

**完整步骤减法及通用性：** 只对现有可选 speed 的固定 native callback 实施；覆盖全部合格签名，不按方法名或 benchmark 选择。compact、数字 ID、legacy、static、vararg、销毁及 container-transaction 路径不借用新准入条件。

1. 在 `get_direct_method_data` 复用旧 data 或新建 data 之前，验证 native spec 的 declaring／method ID、fixed／instance 合同、required／total 数量、参数类型表和 Host descriptor 的形状，以及完整尾默认值表（连续 index、非空 initializer／initialize_storage）。不执行 initializer，不构造／缓存默认对象。MethodBind 仍由原冷解析器取得，不新增 Host 能力或 ABI。
2. native candidate 发布前须由不可变生成类表明确返回兼容；未知类不使用可变 parent map 为这条专用路线补证。实际 receiver 在调用期仍必须与 dispatch.class_id 一致。于是借用方法不能绕过类边界，namespace 的零 class_id 不能进入 ptrcall。未来新增动态类专用入口须重新证明，不自动沿用这项减法。
3. 保留原参数捕获、转换及异常顺序，getter 后 plan／epoch 重验、receiver membership／generation／native_destroyed、Object 实参校验、实际 class_id 和实参数量检查。随后固定模板直接准备参数并进入原唯一 prepared Host 边界，不再调用通用 validator。模板 arity 与存储容量由实际生成 matcher 证明；通用入口仍完整调用该 validator，不能全局删校验。
4. 缺席参数仍在本次独立 actual storage 中调用原 initializer，按原 RAII 清理；只删除已在冷端证明的默认值表空值／索引／函数指针分支。不共享可变默认值，不改显式 undefined／null 的既有拒绝语义，不提前抛 arity 错误而跳过原本应执行的 getter。

**线程／ABA／回收证明边界：** 冷准入只读取不可变生成元数据和原 bound plan，不缓存 engine 状态或对象地址。旧 callback 仍必须通过 slot owner／epoch／tombstone 检查，活动 isolate 保护计划存储；转换 getter 后的 plan 身份重验保留。实际对象有效性依旧由原 resolver 在最后可能执行 JS 的转换之后证明，且 native 调用后的 Node query、原 captured generation 和 native-free 检查不变。本包不把 metadata 的稳定性扩展成对象存活、不引入 native pin，也不覆盖外部 native 模块卸载或任意违规跨线程销毁。若允许已发布 spec／签名／默认表可变，须先撤销该准入合同。

**性能 × 包体 × 平台 × 维护 × 正确性：** 删除一个通用 validator 调用及其重复分支／类兼容查询，并从缺席参数准备中移走表结构检查；Host ptrcall、默认值实际构造、必要原子计数和 Node 状态查询次数不减。不新增表、缓存、每 API stub 或常驻 root；新增冷端校验仅编入 speed，模板热分支有望减少，但四 DLL 的净字节／机器码必须实查，不能从源代码行数预支收益。Windows V8 是唯一实现／验证平台；Android V8 将来须满足同样 immutable metadata、callback 发布和关闭合同；微信／抖音 JS/WASM 没有本 native V8 callback，本包不产生其性能收益或包体负担，三者继续冻结。维护面是一个冷端资格函数、一个生成类边界，以及仍然独立的通用校验器；源码变异和实际错误顺序测试必须约束二者的分工。

**Amdahl 与参照补齐后的价值：** 若本次可删工作在相同负载中占比为 f，新冷启动和布局等摊销增量为 h，则稳态模型为 S=1/(1−f+h)，理想上限为 1/(1−f)。f/h 未独立测量，不用普通调用 1.721290 或 identity 1.549015 反推它们，不承诺本包单独追平。固定 GodotJS 也验证 receiver，并检查 arity／转换参数；本包不是将对方描述成“没有校验”。参照可以复制相同分期方法，产品价值仍须由普通 API 达标、可选体积、自动回收、构建诊断、reload 与长期兼容兑现。

**单包完成门：** 当前 997219a7、四 DLL／provenance、44 份文件和14份原动态证据已封存于 `.generated-checks/v8-native-plan-admission/before-1789130783723-55160/`，边界 SHA 为 `5f8628aed540cdc5fee8f6070520a6147b9020e4b6619bc73e6097e315148e69`，保护输入538项、正式run仍18项。先在旧源码得到新静态门 RED，再以实际资格函数的编译用例拒绝错误 metadata／默认表，保留原 matcher 及 getter／ABA／借用／超量参数测试。四 Windows 产物绑定新来源做非计时正确性与相关 arena／阶段验证；机器码确认 speed 专用入口不再引用 validator，公共入口仍引用。未通过就停在本包，不修改 GC／引擎或扩大缓存。正式授权已消耗，本包不启动 benchmark；实际完成及任何未完成项只维护于 Windows 状态。

**实测后的限定完成：** 冷准入、热动态校验保留和默认参数独立构造均按本合同接线；新源码变异、生产函数编译检查、四产物调用／arena、原Ref/GC及Windows阶段／准入已通过，精确证据只见 [Windows状态第四十七节](windows-v8-runtime-status.md#四十七固定-native-计划冷准入与热校验分离2026-09-11限定非计时验证完成)。上段机器码门中的“公共入口仍引用”以实际编译结果补正为“公共入口仍包含原校验”：编译器会在同一翻译单元内联，不能把没有外部call误判为删掉校验。speed实际包体增加、compact字节大小不变，不能用源码减法承诺产物缩小。当前88067ec8无正式性能；本包不继续加代码，不升级追平／商业或任意并发结论，下一步只对这个固定候选等待新的单次正式授权。

**随后正式结果：** 用户另给单次明确授权后，88067ec8完成原完整五对测试和原始值复算，见 [Windows状态第四十八节](windows-v8-runtime-status.md#四十八88067ec8单次正式结果普通调用与identity继续改善整体未追平2026-09-11)。普通调用／identity／混合帧的预定方向有实测支持，支持保留本包；普通调用、对象生命周期及部分组合负载仍不达标，不能从总比值推validator或Node同步的独立成本。未改Runtime／Host／GC、预算或平台边界；本次正式授权已消耗，不重试或补样，不继续在本轮叠加实现。

### 18.21 speed 无 Object 参数调用的后处理去重（2026-09-14，限定实现与验证；物理路径补正见下）

**实测（当前源码，不是计时）：** `refresh_v8_typed_node_tokens_after_native_call` 的所有调用都先在栈上声明 `JSBRADGE_TYPED_MAX_ARGS + 1` 个 arena 指针和 record 指针，并建立 `refresh_once` 去重闭包；speed 固定 native callback 在无 Object 参数时传入 `argument_count == 0`，其后只会刷新 receiver。此时去重集合没有第二个候选，但 receiver 的 `owner／disposed／arena／epoch／generation／active／native_destroyed` 检查和 JS-owned Node 的 Host 状态查询仍在下层执行。非 speed 路径、带 Object 参数路径和销毁／signal／property 路径不能从此源码事实推导同样条件。

**完整步骤减法与通用性：** 只在 `JSBRADGE_NATIVE_CALL_SPEED` 分支的共享后处理入口增加零参数早分支，覆盖所有固定 native callback 的无 Object 参数调用，不按方法名、返回值或 benchmark 场景选择。

1. `argument_count == 0` 时，speed 且 `ValidatedReceiver` 的调用直接进入已有 `refresh_js_owned_node_state_after_validated_call(receiver_token, known_receiver)`；公共／legacy speed 调用直接进入已有 `refresh_js_owned_node_state(receiver_token)`。绕过去重闭包装配、调用及visited访问；不是证明栈空间消失。
2. `argument_count > 0` 完全保留原 visited 去重逻辑；同一 arena／record 的 receiver 与 Object 参数仍只刷新一次。compact不启用；其他speed路线仅在实际调用该共享helper且Object token数为0时使用，不按API名字推断。
3. 早分支调用的下层函数不改：已知地址只复用 arena 分配归属，仍检查 token 与 record 的 epoch／generation；`query_and_apply_js_owned_node_state_in_valid_context` 仍按 ownership、Node 兼容性、Host session、binding key 查询并更新 wrapper 强弱；失败仍返回原错误。返回值物化顺序、异常和后置清理不改变。

**线程／ABA／回收证明：** 早分支不保存地址、Global、TLS 或 record 外部状态，只缩短当前栈临时容器的生命周期。validated receiver 的 known-record 对照和下层 generation／native-destroyed acquire 检查仍是唯一对象有效性依据；native-free 通知、页寿命、pointer map、Ref transition、孤儿 Node GC 与关闭协议不动。参数数量由当前调用现场决定，若用户 getter 产生 Object 参数则仍走原非零分支；这不是把“无 Object 参数”扩展成“无 JS 重入”，也不把一次调用期间的 record 视为永生。异常和 Host 重入返回后仍执行同一 refresh 函数。

**性能 × 包体 × 平台 × 维护 × 正确性：** 删除的执行段是去重闭包装配和调用及相应visited访问；实际栈预留不因此消失；Host query、Node 状态切换、必要原子读取和错误路径均保留。新增是一个 speed-only 早分支，没有新表、缓存、监听器或逐 API 代码；compact 包体和机器码路线不承担该分支。Windows V8 是唯一实施／验证平台；Android V8 将来只有在相同 callback 入口、arena 页寿命和 owner-thread Host 合同下才能复用，微信／抖音 JS/WASM 无该 native V8 入口，继续冻结。维护只增加一份共享分支与零参数／非零参数变异门，不增加生命周期算法。

**Amdahl 与参照补齐后的价值：** 若零参数后处理临时框架在目标负载中的占比为 f、可删除比例为 r、新分支和代码布局增量为 h，则模型仍为 `S = 1 / (1 − f×r + h)`；f、r、h 未独立测量，不从普通调用 1.519723 或 identity 1.386230 反推。Host 查询和 Node 生命周期同步仍在，故本包不能承诺消除剩余差距。GodotJS 也可以在其兼容回调中按实参数量走同样的空参数分支；产品价值仍来自兼容 API、可选 speed 包体、自动回收、诊断与 reload，而不是不可复制的单接口技巧。

**实施与退出门：** 修改 Runtime 前封存当前 88067ec8 正式结果及脏工作树；新增静态 RED／破坏变异，验证零参数早分支不改变下层 Node query 计数，非零 Object 参数仍经过完整 visited 去重。四份 Windows DLL 重新构建并绑定当前来源，执行原 safety／session／binding-plan／arena／阶段回归和机器码／包体检查；不启动正式 benchmark。若编译器未删除临时框架、包体增量抵消或任一语义／ABA 门失败，保留失败并停止，不转投 GC 降频或 Layer 3。

**实测后的限定完成：** 新 speed／compact 四产物均重建；speed safety／session／binding-plan／arena、compact完整 development-stage、4/4零参数早分支源码变异、8/8既有trusted-boundary变异和既有生成／生命周期门均通过。probe增量仍保留普通8,200次Node query及8,192次Host调用和2,056次identity Node query；4组Ref/GC有界诊断全部通过。speed相对88067ec8增加512 bytes，compact大小不变；本包没有独立纳秒测量，不从正式1.519723或任何汇总数反推组件成本。详细结果只见 [Windows状态第四十九节](windows-v8-runtime-status.md#四十九18.21-speed零-object-参数后处理去重2026-09-14非计时验证完成)，本包不修改GC／Host／引擎或平台边界，也不启动新的正式benchmark。

**2026-09-14机器码补正（实测）：** 之前把C++数组声明容量说成已删除的物理栈开销不准确。当前speed两个refresh实例在共同序言仍预留384 bytes，零Object路径实际跳过闭包装配／调用和visited访问；无逐元素初始化的指针数组不能按17槽推构造成本。范围按共享helper的真实调用点和Object token数确定，不能把legacy一概排除。实际COFF、偏移和原字节只记录于Windows状态50.3；不为这项口径补正重建DLL或重跑benchmark。

### 18.22 Host 状态查询后的 wrapper 状态投影融合（2026-09-14，先行合同；限定非计时验证完成）

**实测（当前源码，不是计时）：** `query_and_apply_js_owned_node_state_in_valid_context` 在每次 JS-owned Node 查询后，已经检查 active／finalization／native_destroyed／binding-active、ownership 和 Node 兼容性，再把 Host 返回的 flags／reference_count 写入 record，最后调用 `set_js_owned_node_attached_on_owner_thread`。speed 的 validated 和普通刷新入口都已建立 owner-thread 与 record 归属前提；setter 仍重复检查同一 ownership／Node／finalization 条件，并在 `node_attached` 未变化时立即返回。对 JS-owned Node，Host 的 `NODE` 类型位在 attach 时建立且不会改变，reference_count 恒为 0；唯一可变投影是 `NODE_ATTACHED` 位和 `node_attached`。

**完整步骤减法及通用性：** 仅在 speed 的共享 Host 状态投影中融合这段已成立的连续区间，覆盖所有 JS-owned Node 的 post-call 与 safepoint 查询，不按 API 名称、返回值或 benchmark 选择。

1. Host query 返回成功并通过既有前置检查后，若 `node_attached` 与 Host 的 attached 位相同，且最后一次 `native_destroyed.load(acquire)` 仍为 false，直接结束；删除一次 setter 调用及其重复的 ownership／finalization／Node 条件分支。若状态变化，仍写入 flags、按原 setter 更新强／弱 Global 和链表。
2. speed 的不变状态不再重复写入 `engine_object_host_binding_flags` 与 `engine_object_host_reference_count`；状态变化路径保留原写入。compact 完整保留原投影和 setter。
3. Host query、binding key／session／owner-thread 校验、native_destroyed 原子语义、Node attached 状态变化、wrapper root 切换、异常返回和后续 GC 队列完全不变。不是删除 Host query，也不是把 record 字段当成引擎状态镜像或新的 identity 缓存。

**线程／ABA／回收证明：** 早返回只发生在同一次 owner-thread Host query 的成功返回之后；Host query 本身不进入 JS、不回收 record、不改变 session。`native_destroyed.load(acquire)` 是与原 setter 相同的最后存活检查；若跨线程 native-free 在检查后发生，原 setter也同样只能在下一安全点观察，native-free 的撤索引与 record generation 协议不变。record 地址、epoch／generation、identity map、Ref transition、页寿命、孤儿 Node GC 和关闭线性化点均不改变。状态变化仍进入原 setter，故不会因早返回跳过强弱 Global 切换。

**五维成本与 Amdahl：** speed 可删除的是一次共享 setter 调用、重复条件分支和两个不变字段写入；Host 查询与状态读取仍在，故上限只针对投影尾部。若这段尾部占比 f、实际删除比例 r、早返回与代码布局成本 h，则 `S = 1/(1−f×r+h)`；f/r/h 未测，不用普通调用或 identity 总比值填充。speed 增加的代码必须由实际 DLL 记录，compact 不承担；Windows V8 先验证，Android V8 需同等 Host／owner 合同后再评估，微信／抖音 WASM 无该入口继续冻结。维护新增一份“状态不变／状态变化”变异和原子竞态边界，不引入 listener／observer、Host ABI 或新缓存。

**参照与退出门：** GodotJS 没有 JsBradge 的 JS-owned Node 强弱投影事务，因此可以复制这个“成功查询后不变状态不再重复投影”的局部结构，但不能把参照缺少该事务当作删除安全性的证明。先用静态 RED、Host 状态变化／native-free／GC 正确性和真实 speed probes 证明 query／transition 计数保持；再四产物重建和完整非计时回归。本包不启动正式 benchmark；若 setter 早返回无法通过原子失效、wrapper 强弱、ABA 或包体门，停止本包并保留原路径。

**实测后的限定完成：** speed不变状态分支在当前COFF中跳过两次record投影写入和setter，保留最后native_destroyed检查；变化／失效仍沿原setter。实际四DLL调用、arena、原16个Ref/GC进程、完整Windows阶段与两模式准入通过；compact／speed各17项编译控制流夹具也通过，夹具使用受控替身，不冒充真实GC并发。四DLL大小相对18.21不变，query函数的局部代码有增量，不能把文件大小不变当成零代码成本。精确结果只见 [Windows状态第五十节](windows-v8-runtime-status.md)。当前无正式性能，本包不继续扩大缓存、Host ABI或GC协议；新的完整正式对比需要单次明确授权。

**随后单次正式结果：** 用户新授权的0cdadc85完整五对测试及5,000原始值复算通过，精确结果见 [Windows状态第五十一节](windows-v8-runtime-status.md)。本次比较同时包含18.21和18.22，不是单项隔离测量；主攻的普通调用／identity变化在约5%容差内，创建销毁与数据管线有不利变化，不把本包宣称为整体净改进或追平。结构和正确性证据仍保留，根因未验证，不从差额推成某个组件成本或授权删除Node同步。本轮无Runtime修改、重试或补样；单次授权已消耗。

### 18.23 公共容器写入口形状证明复用（2026-09-14，实施前合同）

**实测（授权／源码／COFF）：** 用户在Windows状态第五十二节后确认继续限定修复。仅处理正常或显式receiver已通过wrapper形状检查后，又在require_callback中重复检查的路径。覆盖Array.set／push、Dictionary.set及各typed PackedArray.set／push，不改字符串转换、Node同步、GC、Host、引擎、公开API或identity结构，不启动正式benchmark。

**由实测推导（步骤减法）：** 私有选择器在选择receiver时同时返回本次调用局部的shape判别结果；新的共享写入口先按旧顺序获得callback registry，再在shape已证实时调用既有require_trusted_v8_native_variant_callback。后者仍执行record非空、registry归属、runtime_id、active和expected_type检查。未找到合法形状时仍进入旧错误路径，保留registry错误优先级。this形状合格时始终优先于显式参数，即使this已dispose也不偷换到另一个参数。只删除一轮完整的InternalFieldCount／field 1／IsExternal形状识别，不删除生存期判定，不把互斥候选探测算作重复成本。

**正确性／线程／ABA／回收边界：** 局部bool不是record存活证明，不缓存record地址。它只跨越既有callback数据读取和registry指针读取，这段代码不调用用户getter、不进入JS、不改变weak或回收队列。所有用户参数转换仍在原生存期／类型检查之后，判别结果不传到转换之后；不得借机删除或扩大任何重入后的检查。原记录回收、失效、跨runtime与owner线程合同不变。须以实际V8回归覆盖正常、借用、显式、this优先、错误类型、已dispose、foreign registry及getter重入；模型／源码变异不能冒充真实GC并发证明。

**性能×包体×平台×维护×正确性成本：** 复用一条共享helper，无新生成表、签名副本、长期缓存或堆分配。适用于全部容器写callback，兼容与typed入口统一保留，非mutator入口不改。compact／speed都可删除已有重复步骤；不主动引入增大包体换速度的模式，实际四DLL大小必须记录，若出现增长先解释而非继承旧数字。Windows V8验证；Android V8只共享源码、保持冻结，微信／抖音非V8路径不声称获得收益，不做跨平台同步或构建。维护增加一条局部选择证明和对应异常回归，不引入Host ABI或新的GC协议。

**未验证（预算和价值）：** 删除步骤的互斥时间份额f尚未测量，Amdahl上限仅可表达为1/(1−f)。不能拿第五十二节包含式栈计数换算纳秒、承诺追回历史退步或保证追平。若GodotJS也做相同入口合并，这不是独占壁垒；产品价值仍需由TS工具链、诊断、热重载、构建profile和生命周期质量兑现，不借局部减法宣布商业闭合。结构、正确性、包体及新DLL身份验证后停止；下一次正式性能测试须另获单次授权。

**实施中实测／范围收紧：** 首次speed release为a913f609，69,212,160 bytes，比0cd增加1,024 bytes，117项真实V8公开调用检查通过。为遵守“增大包体换速度必须可选”，最终生产减法仅启用JSBRADGE_NATIVE_CALL_SPEED；compact按预处理保留原选择器和原调用入口。上述“compact／speed都可删除”不是最终执行要求，compact不强制接受这个增量。测试夹具可覆盖两种模式，但探针增量不作为发布包体。本次不是因为性能测试失败而回退，也没有正式采样。
## 18.24 const 方法的 Node 后处理减法设计（历史候选，2026-09-15 安全审查否决直接实施）

**实测依据：** Godot `MethodBind` 提供 `is_const()`；GodotJS 普通方法路径只做 wrapper/ObjectDB 有效性检查、参数转换、MethodBind 调用和返回转换。JsBradge 当前 native method spec 尚未携带 const 标志，所有普通 native method 在调用后统一进入 Node token／Host 状态收敛。既有 Windows V8 非计时栈证据显示该后处理是普通 callback 的主要独有成本之一。

**拟删除的完整步骤：** 对生成元数据明确标记为 `is_const` 的实例方法，仅跳过 receiver 自身的 Node 状态投影／Host 查询；仍保留 receiver 的 callback admission、generation／ABA／销毁验证，以及所有 Object 参数的完整 refresh。该方案不跳过返回对象物化、不跳过 identity map、不改变 JS-owned Node 自动回收。

**安全性：** C++ const 方法不能通过 `this` 修改 Node 层级或其生命周期状态；receiver 在 native 调用后仍执行轻量 record/token 存活验证。若方法带 Object 参数，参数可能被方法间接影响，因此参数 token 仍走旧 refresh。析构、deferred free、vararg、virtual、重入或无 const 元数据的方法全部走旧路径。任何 metadata 缺失或生成输入漂移默认保守回退完整路径。

**实现边界：** 先把 API 的 `isConst` 传入 `JsBradgeNativeMethodSpec`，生成表和 callback 只读取不可变 bit；不新增运行时 map、不跨调用缓存、不改 Host/GC/identity 协议。speed 与 compact 共用元数据，但只有 speed 允许该后处理分支，compact 保持原行为以控制包体和平台矩阵风险。需要新增的验证是：生成输入幂等、const/non-const 对照、receiver 被外部释放、Object 参数修改、重入 getter、错误 receiver 和四 profile 正确性。

**成本模型（未验证）：** 删除的候选步骤是 receiver 的 Host 状态查询与 roots 投影，理论上限等于该步骤在 callback 中的真实独占时间；既有 inclusive 栈样本不能直接换算百分比。包体影响预计为 NativeMethodSpec 增加一个布尔字段及一个分支，必须以四产物实测为准。若 GodotJS 后续也采用等价 const 快路径，JsBradge 不获得永久性能壁垒；产品价值仍在 TS/JS 类型生成、热重载、诊断、生命周期正确性和商业构建门禁。

### 18.24.1 安全更正与最小修复范围（2026-09-15，先于 Runtime 修改）

**实测（源码核验）：** 上文“C++ const 证明不会重入”的前提不成立。生成表将 `Node.duplicate` 标为 const；Godot `Node::duplicate` 调用 `_duplicate_properties`，后者调用原对象 `get(name)`，而 `Object::get` 可进入 `script_instance->get`。所以 const 位不是无回调、无别名副作用或无 Node 状态变化的效应证明。当前实现也没有上文所要求的重入回退机制；不得凭 const 删除 Host 状态收敛。另有 speed-only lambda 未捕获 `receiver_const_method` 的编译缺陷；compact 测试不能覆盖该条件编译区。

**限定修复：** 保留 `is_const` 作为描述性生成元数据，仅删除本次基于它跳过 receiver refresh 的分支和两处调用参数，恢复原有零 Object 参数／已验证地址的 post-call 路由。保留 Object 参数去重、callback admission、owner-thread、epoch/generation、回收及 Host 状态查询，不增加缓存，不扩展 Host/GC 协议，不引入按 API 名单的跑分特例。原来的 compact 非计时通过不能作为 speed 候选准入。

**五维成本与安全边界：** 本修复是安全恢复，不宣称性能提升；删除的是不安全分支，不是必要的生命周期步骤，故可声称的性能增益/Amdahl 收益为零。无新增表或缓存分配，实际 DLL 包体差额待匹配构建核实。线程/ABA/回收沿用此前完整协议；重入后继续做 Node 状态收敛。Windows V8 为唯一构建和验证平台；Android、微信、抖音仅保留同一 const 不充分的语言语义结论，未作平台验收。维护成本为一条阻止 const 直接充当副作用证明的回归；产品价值不依赖这种错误捷径。只有未来具备可验证的通用效应证明才可另立方案，本次不实施该扩展。

## 18.25 PC direct dispatch 双模式架构（2026-09-15，正式设计提案）

### 18.25.1 结论先行

**实测根因：** 当前普通 Node 调用必须经过 Engine Typed Host raw ptrcall，调用后还必须经过 Engine Object Host `query_binding_state`；GodotJS 的对应路径直接从 `info.Data()` 取得 `MethodBind*` 后调用。speed binding-plan 已实测 ordinary 8,192 次调用对应 8,192 次 Node post-call 收敛和 8,192 次 native Host 调用。该结构差异不能靠 callback slot、identity map 或单个 const 标志消除。

**架构决定：** JsBradge 不复制 GodotJS 的 bridge、ObjectDB、wrapper 或环境管理；只在 Windows PC 可选构建模式中复用 Godot 原生的 `MethodBind/ptrcall` 入口。JsBradge 自己的 TypeScript API 生成、V8 wrapper、runtime pointer identity map、ABA/generation、JS-owned Node 回收和热重载协议全部保留。portable 模式继续使用现有 Host ABI，direct 模式是同一生成 API 的另一 native dispatch backend。

**重要更正（实测源码）：** 当前 `native/jsbradge_engine_typed_host/engine_typed_host.cpp` 的 `call_raw_ptrcall` 已经在引擎模块内把 opaque method handle 转为 `MethodBind*` 并执行 `method->ptrcall`。因此无需复制 GodotJS 的 bridge，也不能把“Runtime 再直接持有 MethodBind”当作已证明的第一步。更现实的第一阶段是 portable-compatible 的可选 fused host entry：同一引擎侧函数完成 ptrcall 与 Node binding state 读取，Runtime 删除独立的第二次 Object Host 查询；只有 fused entry 仍不足时，才评估 PC 同模块 direct backend。

### 18.25.2 两种构建模式

| 模式 | 调用入口 | 适用 | 包体/耦合 | 性能结论 |
|---|---|---|---|---|
| `portable/compact` | V8 → JsBradge → Typed Host ABI → Godot | 小包、便携构建、Host 边界明确的发行版 | 当前包体与 ABI；引擎版本约束较弱 | 当前实测，普通 Node 方法保留 Host/状态收敛成本 |
| `pc-speed/in-process` | V8 → JsBradge generated typed dispatch → `MethodBind/ptrcall` | Windows PC 商业包、包体不敏感 | 需要与 Godot 构建同模块/同版本链接，耦合更强 | 只承诺删除完整 Host 往返候选；收益必须新 DLL 正式测量 |

direct 模式不改变 JS 可见 API，不建立第二套 TypeScript facade，也不改变对象 identity 结构。模式选择在 native build profile 中完成，不能由脚本环境变量热切换。

### 18.25.3 direct 调用链与删除的完整步骤

生成器继续输出同一 `JsBradgeNativeMethodSpec`、签名和 class/method id；direct backend 在生成注册阶段保存与当前 class/method 对应的 `MethodBind*`/ptrcall descriptor。热路径为：

1. V8 callback 从 wrapper 读取 candidate/generation，并完成一次 callback slot admission；
2. JsBradge record proof 校验 arena、runtime epoch、generation、class id；
3. 生成 typed dispatch 直接调用已注册的 `MethodBind::ptrcall`/等价直接入口；
4. 返回值按 JsBradge 自己的 typed codec/materialization 输出；
5. 仍执行必要的 receiver/argument generation 与回收证明；Node 状态投影由 direct backend 在同一引擎侧调用边界完成，不再通过独立 Engine Typed Host 和 Engine Object Host 两次 ABI。

**删除的完整步骤（第一阶段设计目标，未验证）：** 调用后独立 `query_binding_state` Host ABI 往返；`call_raw_ptrcall` 的一次 ABI 函数指针调用仍然存在，因为现有 Host 已经在引擎模块内执行真实 `MethodBind::ptrcall`。不是删除 receiver liveness、ABA、identity map、回收或错误语义。

### 18.25.4 线程、ABA、重入与回收证明要求

- `MethodBind*` 只在与 Godot 同构建、同版本的 direct profile 注册；禁止从 portable DLL 伪造或跨引擎缓存。
- direct profile 仍先完成 JsBradge record/generation admission；MethodBind 指针不能替代 wrapper liveness 或 ABA 证明。
- 任何可触发 JS getter、脚本回调、Host 回调或重入的参数转换后，必须重新验证 dispatch identity、arena epoch、record generation；不能把“同模块”当作永生证明。
- native free、deferred destroy、JS-owned Node detach 和 isolate dispose 继续由现有生命周期协议处理；direct 调用不能直接删除 record 或绕过 owner-thread 队列。
- direct backend 的 Node 状态投影必须由引擎侧同一 owner-thread 边界完成，并提供与当前 `query_binding_state` 等价的 state transition 证据；没有该证明时回退 portable 完整路径。

### 18.25.5 包体、平台矩阵与维护成本

- portable 构建不引入 MethodBind 指针或 Godot 私有头依赖，保持现有包体和 ABI 路径。
- PC direct 构建允许增大包体，增加 Godot 原生链接/注册代码；增量大小必须由匹配构建实测，当前不能猜数字。
- Windows V8 是本阶段唯一验收平台。Android、微信、抖音不构建、不同步、不验收；其模式只保留设计上的 portable fallback 说明。
- direct profile 维护成本明显高于 portable：每个 Godot minor/patch 版本需要重新生成/核对 MethodBind descriptor、ptrcall ABI、调用错误语义和对象状态投影。版本 fingerprint 必须成为构建准入条件。

### 18.25.6 Amdahl 边界与产品价值

正式 speed 样本只证明 `method_call=1.5650`、`object_create_free=1.3061`，不能把二者换算为 direct 模式的具体收益。可验证的 Amdahl 上限只能写成：direct 模式最多删除上述两个 Host 边界及其独立状态查询所占的真实独占时间；V8 callback、wrapper proof、typed conversion、MethodBind 本体、返回 materialization 和回收成本仍存在。必须通过 direct DLL 的新正式 benchmark 才能给出百分比。

即使 direct 模式追平 GodotJS，JsBradge 的产品价值仍是 TS/JS API 生成、商业级热重载、跨构建 profile、生命周期正确性、诊断证据和可选的小包 portable 发行路径；不是复制 GodotJS 的 bridge 实现。

### 18.25.7 实施准入顺序

1. 先写 direct host integration 的 C++ 接口和版本 fingerprint，不碰现有 portable 路径；
2. 先实现一个通用 generated MethodBind registration/ptrcall backend，不按 benchmark 单接口特调；
3. 做 compile-time descriptor/ABI 断言、重入/ABA/释放/错误语义非计时夹具；
4. 对 portable/direct 生成输入、包体、调用计数和完整 API 语义做对照；
5. 只有上述证据通过，才申请一次新的 Windows V8 speed 正式 benchmark。

## 18.26 speed callback invocation lease（2026-09-15，下一实施项）

### 18.26.1 为什么是下一步

**实测：** speed binding-plan ordinary 的 8,192 次调用有 16,384 次 receiver record resolve；前一次 resolve 在 native entry 前，后一次在 ptrcall 返回后。Node ownership query 已从 ordinary speed 路径移除，但正式 speed `method_call` 仍为 1.5760，故不能继续沿 ownership query 方向修改。

**实施目标：** 不按方法名、`is_const` 或 benchmark 场景特调；在同一次 callback 内以通用 invocation lease 固定当前 record 的回收边界，使 post-call 只需检查 native-free 状态，不再重复执行完整地址归属/generation 字段解析。

### 18.26.2 调用协议

```text
callback admission
  → 参数转换/可能 JS reentry
  → resolve receiver record（唯一完整 proof，转换后）
  → acquire invocation lease(record, epoch, generation)
  → revalidate dispatch plan；若参数转换发生 reentry，拒绝旧 plan
  → Engine Typed Host ptrcall
  → 检查 lease.native_destroyed / cancelled / generation
  → release invocation lease
  → 返回值物化
```

lease 不是 identity 缓存、不是永久 strong root、不是 owner-thread 无锁 ObjectDB。它只在当前 native callback 的 entered 区间存在，禁止 record recycle；native-free 可以发布 destroyed/cancelled 状态，但只能在 lease 归还后完成 record recycle。若调用期间 native 已销毁，返回既有 `JSB_OBJECT_DISPOSED`；不能静默返回旧 receiver。

### 18.26.3 安全证明要求

- **ABA：** lease 保存 arena、runtime epoch、generation 和 record 指针；record 在 lease 期间不得进入 free list 或复用 generation。释放时 exact tuple 必须匹配。
- **native-free：** Host free callback 先原子标记 record destroyed，再入 owner-thread queue；lease 只延迟回收，不延迟失效。post-call 读取 acquire 状态后失败，不能解引用 native pointer。
- **重入：** 参数 getter、Host callback、MethodBind 内部回调都允许重入；dispatch plan 仍按现有 revalidated entry 规则重新确认。lease 不把旧 plan 或旧 native object 变成永久有效。
- **线程：** acquire/release 只在 owner thread 的 callback 进入/退出执行；跨线程只发布已有 native-free/ref notice，不直接触碰 lease 计数或 record recycle。
- **异常：** 参数转换、Host ptrcall、返回 codec、JS 异常展开都必须 RAII 归还 lease；任何失败路径都保留 tombstone/generation 规则。
- **compact：** compact 保留现有完整 post-call 路径；lease 只出现在 `JSBRADGE_NATIVE_CALL_SPEED`，包体影响可选。

### 18.26.4 可证明成本边界

删除的完整步骤是 post-call 的 `owns_record_address`、range 查找和重复 `resolve_record_pointer_fields`；保留一次 native-destroy/generation 状态检查和现有 Host ptrcall。Amdahl 上限只能写成“第二次完整 receiver proof 的真实独占时间”，当前没有纳秒值。若 lease 的原子状态、RAII 和回收屏障成本抵消删除步骤，则该方案必须判定无收益并回退；不能凭结构声称提速。

### 18.26.5 实施/验收顺序

1. 先写 lease 状态模型和源码负向变异：recycle-before-release、double-release、wrong-generation、native-free-during-call、exception unwind；
2. 只在 arena/record 内增加临时 lease 字段和 owner-thread回收屏障，不改 identity map、Host ABI、GC协议公开能力；
3. release/test-probes 编译，非计时验证 ordinary、Object 参数、同步回调、native-free、reload/teardown、Ref/GC；
4. probe 计数确认 ordinary 从两次 receiver resolve 变为一次，native-free 仍 fail-closed；
5. 通过完整 Windows development-stage 后，另行申请正式 speed benchmark。

## 18.27 显式销毁返回边界消费既有 native-destroy 队列（2026-10-11，实施前合同）

本节只处理已确认的死亡记录滞留，不以它解释两版普通调用的耗时变化。
当前事实、失败诊断与证据 SHA 只维护于 Windows 状态 93.48／93.49，正式验收结果见 93.51；不在目标架构复制动态数字或推定单组件耗时。

**实测（源码与现有探针观测）：** native-free 回调在返回 Host 前已设置 destroyed
并删除 pointer-map identity；不是延迟失效。直接销毁的自身 record 使用原确认
事务收尾，级联销毁的其他 record 进入 MPSC 队列。正常消费者原来只由外层
drain_pending_jobs 调用，长 JS turn 内的成功 free 不消费该队列。GodotJS 当前
共同 Host 的 free_callback 则立即移除 ObjectDB entry／Reset Global。两者都
立即撤销 identity，区别是随后 record／wrapper 的清理时点，不是第四种缓存。

**实施决定：** 只在可选 speed 的通用 Object.free callback 确认 COMMITTED、
完成当前 receiver token tombstone 后，调用已有
drain_native_destroy_queue_at_safepoint。消费者保留 owner-thread／disposed 检查、
原 exchange-acquire、所有 epoch/generation 验证及 recycle 阻挡条件；speed
额外以 head acquire-load 的空队列早返回避免对无级联销毁的 free 做空 exchange。
不在普通方法、getter、constructor 或 Fast API 添加轮询；compact 保留原路径。
没有新增消费者、队列、record、Host ABI、Engine 修改或 GC 回调工作。

**删除的完整步骤与通用性：** 不删除销毁、入队或最终清理本身，删除的是重复
显式销毁事务之间因死亡 record 无法复用而产生的新增页分配、256 个 record
构造及地址区间扩容；只在确有这些滞留时成立。任意合法非 Ref Object 的显式
free 共用该路径，无类名、接口 ID 或 benchmark 场景特判。间接原生销毁、
queue_free 和 GC 仍由原外层安全点消费，不能声称所有任意长 JS turn 均有界。

**线程／ABA／重入／回收证明：**

- 消费发生在正常 owner-thread V8 callback 的 HandleScope 内且 Host destroy
  已返回，不在 native-free 回调或 weak first-pass 中访问 V8。原回调仍只同步
  失效并发布；发布后的 producer 不再访问 record，Host 返回后的尾部只更新
  session 计数，消费者沿用已有 acquire 发布关系，不新增线程契约。
- 只走 COMMITTED 分支。Ref 显式拒绝、信号事务失败、PREDELETE/cancel_free
  及回滚继续提前返回，不能在失败分支偷偷消费或改写原错误。消费者 guard
  若在关闭状态拒绝，则保持原队列和外层处理，不把已经提交的 free 改成失败。
- finalize 对已 native_destroyed 的对象不解引用旧 Engine pointer；先清 wrapper
  token／Global，再经原 recycle gate 推进 generation。旧 JS wrapper 必须继续
  被拒绝，不允许通过新分配地址复活。
- 递归回调／外层 native invocation 持有的 lease、turn-pin、journal、GC／Ref
  队列 pin 均不移除；可先 finalize，但这些阻挡归还前不能复用 slot。新边界
  不消费 signal/ref/GC 队列，不做微任务 checkpoint，不释放仍存活的原生对象。
- 以上是源码控制流及既有 Godot/Host 契约范围的证明义务，不扩大为任意线程
  在裸指针使用中同时 memdelete 的支持。必须覆盖同步嵌套销毁、旧 wrapper
  保留后重建、取消 free、Ref 拒绝、关闭与原 worker 诊断，才报告限定通过。

**五维成本、平台与产品价值：** 性能多付一次 free 边界的 head acquire-load；
有队列时原清理工作提前，不能预支耗时下降。内存影响按
ceil(滞留记录数/256) × 256 × sizeof(V8TypedObjectRecord) 与实际 pageCount 核对，
不捏造 sizeof 或把进程内存全归给 record。包体只增一个 speed 调用点及消费者
空分支，没有每 API 生成代码、表或堆缓存；确切链接大小待构建，compact 不启用。
Windows V8 在本阶段验证；Android V8 的共享源码仅为可移植设计，尚未构建；
微信／抖音 WASM 不走本 native V8 callback，冻结且不外推结果。维护成本是
一项公共调度顺序、源码破坏变异和有界同 turn 回收夹具，复用原 lease／arena／
session 安全测试，不建立另一生命周期实现。Amdahl 只能写作
T_new = T_old - T_额外页分配 + T_free边界空检查 + T_调度及布局变化；没有组件
独占耗时，不能给出百分比或承诺追平。即使参照补齐同能力，产品价值仍须来自
TS API、自动回收、诊断、热重载和可选包体 profile，不来自这种清理时点差异。

**实施顺序：** 先以现有 DLL 的同 turn／保留旧 wrapper 夹具证明滞留，再加
公共调用点及空队列 guard、源码变异和原安全回归；只重建 Windows speed 两个
产物并核对机器码、原正确性与同一夹具。正式 benchmark 不在本项自动执行，
新的 DLL 不继承 dd7d2e70 成绩；最后正式验收仍按单次明确授权和原合同执行。

## 18.28 满容量 Node journal 只结算已挂接强根（2026-10-12，实施前合同）

本节承接状态 93.52 的双边源码及既有 40 窗口审查；不把次数当成纳秒归因。
不采用“满了就完整 flush”：它会在外层 native invocation 尚未返回时弱化孤儿。
也不提高 64 条容量、不驱逐 receiver turn-pin、不取消自动回收。

**实测（源码）：** 非 RefCounted GodotJS 对象初始 external_rc=1，Global 保持强根；
JsBradge 的 JS-owned Node 还需支持孤儿自动回收。二者的 Node 根合同不同。
目前 newborn 和 Object 参数共享 journal；持久节点的条目未结算时，后续新节点
退到原即时查询。这是调用步骤的确定来源，不代表已解释全部性能差距。

**单一实施决定：** 只在 speed 的两个现有 journal 准入点遇到满容量时，扫描
原链表至多 MAX 条。对完整 epoch/generation/Host binding 证明有效、wrapper
非空且已经为强根的条目，调用原 Host query。仅当 Host 成功返回 NODE 与
NODE_ATTACHED、原状态应用成功且条目仍存活／同代／强根时，复用原 O(1)
cancel 解除 journal 占位。未挂接、查询失败、旧代、失效和空／弱 Global 一律
保留原条目；新准入仍满则走原 fallback。不是全量 flush 或提前回收。

**删除哪些完整步骤／为何通用：** 已挂接 Node 由原 attached 强根保活，不再
需要同一条 journal 临时保活记录占用容量。释放这类冗余占位后，短期节点可复用
原入队／free 取消路径，删除因容量占满而发生的逐 Object 参数 Host 状态查询
及其临时 attached→detached 投影。不检查类名、方法 ID、场景或迭代数；任何
相同所有权和根条件的 Node 都走同一规则。一般容器、普通无 Object 参数方法
与 receiver turn-pin 不变；不能预支所有负载都会受益。

**线程／重入／ABA／回收证明义务：**

- 扫描只在正常 owner-thread V8 callback 及活动 turn 内发生。原 Host query
  检查 session、owner-thread 和 expected binding；write_binding_state 只读取
  原生 parent/tree/ref 状态，不调用 JS、销毁或消费队列。不能外推支持任意线程
  裸指针同时 memdelete；沿用现有 Node 使用线程合同。
- 查询前后都保留原 arena、runtime epoch、generation、Host binding tuple、
  active/finalized/native_destroyed acquire 检查。无 owner 重入的查询期间不复用
  record；取消不回收存活 record，native-destroy/GC/Ref 和 invocation lease／
  turn-pin 的原 recycle gate 不变。旧 wrapper 不能因占位取消恢复有效。
- 只应用 attached=true，绝不在压力路径投影 detached、SetWeak、Reset 或
  finalize。取消后 Global 仍强，原 js_owned_node 链不移除，last_flush_serial
  清零；外层原 safepoint 仍查询这些条目，因此不遗漏后续 detach 或原生改变。
  嵌套 native→JS 回调也不降低任何根或 ABA 借用保护，不依赖 depth==1 猜安全。
- 临时强 pin 的未挂接条目仍留在原链，只有原外层 flush 决定弱化；显式销毁
  仍由原 cancel/native-destroy 边界处理。Host 查询失败不偷改根或宣布成功。

**扫描成本上限：** 每次满容量扫描至多 MAX。只有一次扫描取消至少 MAX/2
条，或原自然取消将占用降至 MAX/2 以下，才允许再次压力扫描；外层新 turn
重置许可，嵌套 turn 不重置。否则保留原 fallback，防止 64 条未挂接节点导致
每个后续调用重新扫描 64 条。除一个失败尾批外，压力查询可按每个取消条目
至多两次查询摊销；只是一项调度 bool，不是对象状态／identity 缓存或保活证明。

**五维、平台与维护成本：** 性能增加满容量时的有界查询和 guard，换取可重复
利用原容量；只减少步骤，不承诺纳秒。内存不增 per-record 字段、队列、Global
或堆分配，仅 arena 调度 bool 及 probes 计数；确切 sizeof／链接包体待编译。
compact 不启用；Windows V8 在本阶段验证，Android V8 仅共享设计待冻结后验证；
微信／抖音 WASM 不走该 native V8 journal，冻结、不外推性能。维护面为一个
私有 pressure helper、两个原满容量接线、原 cancel／turn reset 和负向测试；
若无法通过不弱化／旧代／失败／扫描限额／嵌套／退出证明，不实施替代协议。

**Amdahl 与参照补齐后的价值：** 上限只能写作
T_new = T_old - T_容量回退查询/投影 + T_压力扫描/调度/布局变化，组件独占
耗时未知，不能给百分比或承诺 scene_churn 追平。GodotJS 若补齐孤儿自动回收，
也需解决根同步，但不能推测它必然同样慢。产品价值仍须是 TS API、稳定
自动回收、诊断、热重载和可选包体模式，不能用语义差异豁免现有性能预算。

**实施验证顺序：** 先冻结原 40 窗口和双方实际消费源码；写公共生产控制流
的正／破坏变异检查，覆盖全未挂接限额、部分取消、失败、同代和嵌套；只
修改 speed arena 调度，重建两个 Windows DLL，再验证原安全／session／arena、
孤儿回收和同一非计时场景窗口。旧 93.51 性能仅属于 db492b03；正式 benchmark
须等新 DLL 正确性及来源门通过，不补样、不改预算或冻结平台。

## 18.29 固定容器属性返回的局部 Variant 载体（2026-10-12，实施前合同）

**源码核验／由实测推导：** 当前 78 个 Array／17 个 Dictionary native 属性 getter
使用默认物理容器→Host ptrcall→Variant 的返回路径。Array 默认构造经 godot-cpp
builtin constructor 到 Engine Array::Array，确实 memnew(ArrayPrivate)；赋值前
先构造是正确要求，但这次空私有存储分配不是业务返回容器本身所需。原管线
每窗 76,800 次 getter 是已有窗口与原合同的推导，不是 allocator 事件实测。
GodotJS 的非 indexed 属性直接以 MethodBind::call 返回 Variant，没有这层
默认 Array 载体。不能由此将管线 12.9% 差距全归给它，也不重复 93.38 已完成
的 TypedArray→Array 减法。

**单一路径设计：** 可选 speed 在每个 registry 中拥有两个私有、不暴露给 JS
的空 Variant 值（Array／Dictionary）。每次固定容器 getter 复制对应值到新的
局部 Variant return frame，经现有 godot-cpp VariantInternal 的类型匹配指针
getter 将局部内部容器作为原 Host ptrcall 的合法输出对象；成功后将局部值
move 到原 out_value，再走原 JS wrapper／dispose。只借空值初始化，不共享
可写返回区。compact 保留默认物理容器路径；非容器、Variant 动态返回、setter、
方法 native-slot、Host descriptor/hash/constraint/ABI 和公开 TS/JS 接口不改。
全部 95 个固定容器属性按物理类型规则处理，无 GraphEdit／场景／ID 特判。

**删除的步骤与保留成本：** 删除每次 getter 为合法输出对象单独 memnew/free
空容器私有存储的步骤；用共享空值的一次引用复制及原生赋值解除该引用替代。
业务 getter 仍可构造自身结果，局部 Variant 仍有构造／析构，ptrcall、wrapper
分配／弱回调、显式 dispose 均保留。不能把“boxing 换成种子复制”说成取消
全部 Variant 物化或所有引用计数；新增内部指针取址和参数传递成本须核对。

**接口与类型安全：** 实际 godot-cpp 的 gen/include loader、gen/src loader 和
VariantInternal::init_bindings 已装载该公开 GDExtension API（since 4.4）；不用
升级／改 godot-cpp、Host 或另加 get_proc 路线。此前只查非 gen 目录得出的
“loader 没有该接口”假设被实际源码否定，不作为设计依据。Array/Dictionary
编码器是对合法对象赋值，不能使用 uninitialized storage、memset、改 Variant
type bit、推测布局或裸放置构造覆盖持有引用的值。局部 frame 的类型由私有
种子和编译期物理类型共同确定；不能把动态 Variant 套进这种指针 getter。

**线程／ABA／回收／失败证明义务：**

- 种子属于原 registry，不是静态全局或 TLS 缓存，不保存 Engine Object、JS
  Global、对象 identity 或引擎业务状态。只在原 owner-thread 合法 registry
  生命周期构造／销毁；不接入 native-free、weak first-pass 或 Ref/GC 协议。
- 每次调用拥有自己的 Variant 和内部 Array/Dictionary 对象。底层初始空数据
  可被引用共享，但 Host 的返回赋值改变的是局部对象的引用，不修改种子数据；
  该赋值合同必须由当前 EncodeT 源码和实际测试覆盖。原 receiver、session、
  generation、类型／class constraint 检查保留，不借返回 frame 证明对象存活。
- native→JS 重入使用独立局部 frame。种子只在 native call 前复制；不能在
  Host 返回后通过借用的 registry/种子增加新的访问，不能共享上次结果。
- 输出 out_value 只在 Host 成功后 move，失败／异常保持原输出合同；局部
  RAII 释放所有已构造引用。结果含 RefCounted／Node 的保活、只读、typed、
  alias/COW、wrapper identity 和后续 dispose 继续由原值与 wrapper 协议处理。
- 未覆盖接口缺失、seed/frame 类型混用、失败写回、跨 Runtime、重入、reload
  或关闭时不得报正确性闭合；有限 fixture 不等同任意并发证明。

**成本模型／平台／维护：** 每个 speed registry 多两个 Variant 与两份空私有
存储，没有 per-record、每 API 缓存、第四种 identity map 或脚本堆状态镜像；
确切 sizeof、冷分配及链接字节待构建。局部 frame 可能比旧 Array 输出对象大，
不能假设栈成本下降。包体增加按生成的整类规则计量，不无条件进入 compact。
Windows V8 当前实施验证；Android V8 仅设计可复用，冻结前不构建；微信／抖音
WASM 不启用该 native V8 speed 载体，不继承收益。Apple/JSC/Node 不在本阶段。
维护面是一个公共 frame/种子类型、private getter 的显式 speed 参数、三个原
V8 getter 调用点和一条生成规则；不用 ambient TLS、猜 class 名或并行分派。

**Amdahl／产品价值／验收：** T_new = T_old - T_空私有存储分配释放
+ T_种子复制/取址/参数/布局差异 - T_被替代的转换差异，独占纳秒未知，不能
给百分比或承诺单独追平。参照若补齐相同输出 ABI，仍须用 TS 兼容 API、
诊断、自动回收、热重载和可选包体模式兑现产品价值。先保存当前 native-only
生成基线及源码审计，写 frame 类型/失败/重入/别名正负证明，再整类 native-only
生成与两 DLL 构建、机器码及原完整正确性／非计时负载验证。接口、SDK、预算、
工作量或冻结平台生成物不改，旧 c0245c59 成绩不继承；正式测试另按原规则。

## 18.30 已验证短字符串的直接 UTF-32 填充（2026-10-12，Runtime 修改前合同）

本项依据当前 release 的双边完整 data CPU 栈和实际转换源码，不依据跨批次
ratio 相减；动态 SHA／范围仅维护于 Windows 状态。不能将它声称为整个
lifecycle/scene/data 差距的唯一原因，不能预支整体追平。

**源码核验：** 当前 speed 短字符串先 WriteV2 到 uint16 数组，逐单位验证并
复制到 char16 数组，再 String::utf16。实际 godot-cpp 经现有公开接口进入
Engine String::append_utf16；后者再次完整计数／检查，再遍历并写 UTF-32。
GodotJS 的偏好 UTF-16 路线也调用该 Engine decoder，但没有 JsBradge 前一段
同用途验证／数组复制。本项不把它说成 GodotJS 完全没有字符串转换。

**单一实施决定与完整减法：** 只改已有 speed 短 primitive String decoder。
保留长度上限 256、原 WriteV2 和全部拒绝条件；第一遍验证并计有效 Unicode
scalar 数，成功后在新局部 godot-cpp String 上以 resize(scalar_count+1)／ptrw
获取合法 UTF-32 缓冲，第二遍写所有标量和末尾 NUL，完成后才赋给 out。
使用现有公开 String API，不构造未初始化 String，不推测 opaque 布局，不
修改引擎／SDK。删除 char16 中间数组复制及 Engine append_utf16 的计数／
验证／编码器路径；保留一次 Native String 存储分配、COW／Variant 引用、V8
字符读取和两个公开接口调用，不声称零分配或零 ABI 调用。

**通用性与语义：** 对所有共享 read_v8_primitive_string 的短 primitive String
输入生效，无 API/class/key/value/场景特判，不转 StringName，不加缓存。
空串沿用原分支；长串、起始 FEFF/FFFE、嵌入 NUL、孤立／错误 surrogate
仍进入原 UTF-8 legacy decoder。合法 surrogate pair 合成 0x10000–0x10FFFF；
scalar_count 区别于 UTF-16 length。resize 的大小包括 terminator：实际 SDK
string_resize 调 Engine resize_uninitialized，随后必须填写每个字符和 NUL。
失败不发布半成品 out，局部 String RAII 清理并保留原 fallback。普通对象、
boxed String／转换 getter 仍由原 caller 处理，不增用户 JS 求值。

**线程／ABA／回收：** 只在现有 owner V8 callback 读取 primitive String，不
保存 JS Global、Object pointer、arena slot、Host 状态或跨调用借用指针。
局部 String 构造、resize、ptrw 和析构属于值缓冲操作，没有 Object 虚调用／
user JS；输出仅在完整初始化后发布。不能在 ptrw 之后对同一 String resize
或调用可能使 COW 分离的操作；不借此删 receiver epoch/generation 或原重入
检查。V8 WriteV2 原来就可能分配／GC，caller 的既有安全边界仍完整保留。

**五维成本与四平台：** 性能删除重复 decoder 扫描／中间复制，但增加明确
resize/ptrw 入口，净收益未知；包体仅一个公共函数，无 API 生成膨胀、表或
per-record 字段，确切链接差待测。原两份 uint16/char16 栈数组改为一份
uint16 数组，禁止依声明大小报告机器码栈已缩小。Windows V8 speed 实施；
compact 保留原 UTF-8；Android V8 仅共享设计、不构建验证；微信／抖音 WASM
不启用这个 native V8 分支，冻结平台不外推收益。维护成本是一段有界 Unicode
写入和原 String 差分／COW／GC/重入门；不增加 cache、GC 协议或并行分派。

**Amdahl／参照补齐后价值：** T_new = T_old - T_中间复制/Engine重复解码
+ T_resize/ptrw/布局差异。现有 CPU inclusive samples 不相加，也不等于可删
独占纳秒，不能给出百分比或追平承诺。参照若补齐同能力，价值仍依 TS API、
诊断、热重载、自动回收和可选包体模式，而不是这种字符串实现差异。

**验证顺序：** 保存原 decoder；先原拒绝条件和 surrogate/count/terminator
破坏变异，再 Runtime-only 修改、两 speed DLL 构建、原字符串差分与 COW/
PackedString/错误/GC/重入安全门，以及机器码无短路 String::utf16 调用核对。
原属性／容器／完整非计时负载工作量不减，不用新路径结果继承旧正式成绩。
新的正式测试仍须新的单次明确授权；未取得净收益前不连续追加优化。

## 18.31 私有 required-Object 解析器复用本次已初始化载体（2026-10-12，实施前合同）

**依据与实施顺序调整：** 93.60 已以当前 DLL 的三条链接后 E8 指令、真实
CPU 栈和两处调用者证明：公共 required-Object 入口默认构造载体后，fallback
解析器又构造临时完整载体并赋值回输出。本节据这份独立证据修订 18.30
末句的后续顺序：允许删除已证明重复且安全合同可闭合的步骤，不因尚未
正式测量字符串净收益而搁置确定的重复工作；仍不追加猜测性路线。保留
18.30 的独立产物／来源供追溯，之后若正式测试合并版本，不能拆分归因。

**删除什么／通用性：** 仅对 speed 的私有 resolve_v8_direct_object_tokens
删除入口处 out_validated = JsBradgeValidatedObjectCall()。保留两调用者
本地载体的首次默认构造、16 个参数槽的默认值、类型布局、thunk 签名及
所有 receiver/参数解析。compact 保留原 reset。不是未初始化存储，也不是
按 Node/add_child 名称特判；所有走该 required-Object 解析器的声明形状
共用这项减法。其他 typed/Variant 解析器不改，生成器／Host ABI 不改。

**两处完整调用合同：**

- ordinary try_v8_direct_required_object_method 在 pin 前默认构造局部
  direct_validated。pin 尝试只写 registry、receiver 和 [0, argc) 槽位，
  不写 call kind 或其余槽。fallback 成功覆盖 registry/receiver 和全部
  [0, argc)；失败立即抛原错误并 TERMINAL 返回，载体不再交给 thunk。
- dispatch_v8_generated_required_object_method 默认构造 validated_call，
  当前 Fast API 注册仍隔离；仍维护其编译与语义合同。pin 成功才一次写齐
  三项；fallback 仅一 Object，成功覆盖三项，失败 finish/return，未读失败
  输出。其 class check、pin、direct thunk、post-call 及计数顺序不变。

这两个入口每次均是新局部载体，没有上一调用数据。初始 method_call_kind
始终为 INSTANCE；未使用的槽保持首次默认值。partial pin 的局部写入不会
逃逸；成功由完整解析覆盖，失败由调用者丢弃。生成的 thunk 只读取 receiver
与声明 required 参数槽，optional 参数另由原生成规则构造默认值。源码门
必须锁住私有解析器的完整调用点集合；未来增加调用者须重新证明此合同。

**线程／ABA／回收／重入：** 删除的是纯指针／整数／布尔字段的临时构造及
赋值，不触发 JS、Godot、分配或引用计数。record 地址、epoch/generation、
registry、class、pin、native-free 和 Ref/GC 的原检查全部保留。V8 snapshot
与解析顺序不动；native→JS 重入只在后续原生调用发生，嵌套调用拥有自己
完整初始化的局部载体，不共享内存。失败载体只析构，不交给原生；本项不
借此放宽任意并发证明，也不移除首次初始化或其它 resolver 的 reset。

**五维成本／平台：** 性能删除一次完整临时默认构造及复制回写，首次初始化
与 16 槽容量仍在；不按声明大小假定编译器清了多少字节。包体不增数据／
模板实例／缓存，确切链接差待构建，不能预报节省字节。Windows V8 speed
实施；compact 行为保持，Android V8 仅共享设计、冻结前不构建；微信／抖音
WASM 不执行此 V8 helper，不继承收益。维护代价是私有 caller 前置合同与
差分门，而非新 ABI、GC、identity、pin 策略或双路业务逻辑。

**Amdahl／价值／验证：** T_new = T_old - T_二次构造及回写 + T_布局差异，
独占纳秒未知。构造器 self samples 包含首次构造；不能把全部删除，也不能
给出消除全差距的保证。参照按 argc 构造 Variant，仍有自身转换与校验；该
减法不构成独有产品壁垒，产品价值仍须由 TS API、诊断、热重载、自动回收
及可选包体兑现。先以原真实函数与修改函数做 compact/speed 非计时差分，
覆盖 1..16 参数、partial pin、失败丢弃、未用槽默认值和嵌套局部隔离；再两
speed DLL 构建、COFF／链接后 reset 调用消失核对及原正确性／完整非计时
序列。受控 resolver 替身不冒充真实 GC／线程，仍保留原实际 DLL 门。新
DLL 不继承 07fb QA／CPU／历史性能，新的正式测试另按单次授权规则。

## 18.32 完整事务与值表示审查（2026-10-12，源码审计，尚无新 Runtime 方案）

**审查原则：** 18.30／18.31 删除了真实重复步骤，但当前正式结果没有证明
整体收益。后续优化的对象必须是完整机制：输入表示、receiver 准入、Engine
调用、返回物化、保活、释放。某函数能删几条指令只证明局部减法，不能代替
主要差距的成本解释。本节记录选择理由与完整调用图，不引入新的缓存／ABI，
不修改负载／预算，不预先认定已有架构各层都不可删除。

**源码核验一：Engine Object 调用及场景事务。** GodotJS 实际构造入口为
bridge/jsb_transpiler.h 的 ObjectTemplate::constructor：检查 new.target，
ClassDB::instantiate，Environment::bind_godot_object/bind_pointer，ObjectDB
注册、Global 保活和 instance binding。方法入口 _godot_object_method 验证
原生对象，按实际 argc 构造 Variant，MethodBind::call，析构参数、转换返回。
free 走 Object::callp，instance-binding free callback 清理 Environment 的
ObjectDB／Global。对方有身份表、保活、线程同步及原生释放处理，不是裸指针
无安全模型；不能把这些共享工作全部算成 JsBradge 独有成本。

JsBradge 当前普通构造入口先解析 callback／constructor 元数据，arena 保留
record，Engine Object Host construct_attached 在引擎内创建并 attach binding，
再在 Runtime 发布 identity、Node 所有权状态及 wrapper。required-Object 方法
先读 receiver／argument token，再走已有 turn pin 或完整地址／generation
解析，构造完整调用载体，generated thunk → Engine Typed Host ptrcall，随后
原 Node 状态收敛。显式 free 验证销毁事务，经 Host destroy，native-free notice
进入 Runtime；owner safepoint 失效／撤根／回收 record。Host raw ptrcall 本身
只查 handle/static/receiver 并 ptrcall，并没有强制每调用执行 ObjectDB 查找。
当前 journal 常见场景的实际 Node query 为零，不能再用旧 query 故事解释主要差距。

分层承担 DLL 隔离、session/reload、native-free、Ref 保活及 owner-thread V8
句柄操作；这些是产品责任。固定载体、pin 容量回退、元数据形状和通知结算
如何实现，则是可审查的实现选择，不是上述产品责任的必然形式。保留外部
pointer map＋weak identity 结构，逐层解释或删除重复责任；不增加第四种缓存。

**源码核验二：返回容器的完整事务。** 当前 data_pipeline 的 Array／Dictionary／
PackedArray 操作之外，每个完整 batch 有 600×128=76,800 次 typed Array
属性往返。GraphEdit 在这里是原负载锚点；共同机制是所有原生容器返回／包装。

| 阶段 | GodotJS | JsBradge 当前 speed |
| --- | --- | --- |
| property 输入 | 原生 receiver；输入 wrapper 的 Variant 转换；MethodBind::call | callback/record 准入；native Variant record；generated setter → raw ptrcall |
| 引擎取值 | GraphEdit::_get_connection_list 构造 TypedArray<Dictionary> | 同一个引擎函数和同样的 typed Array |
| 返回载体 | Engine Variant | godot-cpp 局部返回 frame／Variant，跨 SDK 的类型／复制接口 |
| JS 物化 | primitive class NewInstance；VariantAllocator 池分配；bind_valuetype；ArrayBuffer/BackingStore 删除器 | ObjectTemplate NewInstance＋prototype；arena record；lifetime token＋weak Global |
| 读取长度 | 原生 Variant wrapper → size builtin | branded wrapper／registry/runtime/active/type 验证 → Array.size |
| 计时体释放 | 没有显式 dispose；由 V8 deleter 与 allocator 回收／owner queue | 每次 dispose；claim release id、值释放、record recycle、weak handle 撤销、wrapper 墓碑 |

GodotJS 的 V8 SetDeleter 还会创建 ArrayBuffer/BackingStore 并存为 wrapper
索引属性，删除器持有 Variant 指针及 Environment。不能只读 bind_valuetype
的内部字段赋值就称物化没有额外 V8 分配。其值类型不注册到 ObjectDB，使用
VariantAllocator；但其 V8 版本仍用
线程安全 PagedAllocator，Array／Dictionary 的后台释放仍 free_safe → owner
drain。不能称对方无分配、无锁或无回收成本。JsBradge 的 record／token 提供
显式失效、隔离、reload 与迟到回调的回收合同；其 allocate 有 state_mutex，
dispose_and_recycle 分两次持锁，中间在 owner-thread 释放值。两次锁分别保护
认领和回收，不能因数到两次就删除其中一次。

原负载的同步释放边界不对称是源码事实，不是本轮才发现，也不据此改正式
合同。V8 可能在 GodotJS 的计时窗口内 GC，也可能之后回收；没有 GC pause
遥测就不能断言对方的回收全部排除在计时外。完整性能判定仍使用原报告，
不删 dispose、不选择有利子样本。真正要审查的是整个返回包装／生命周期
实现能否低成本完成现有合同，而不是继续改某个 getter 的临时变量。

**源码核验三：数学值表示跨边界的交易。** JsBradge 当前 Vector3/Color 为
JS 数值字段；PackedArray 输入走 decode_v8_typed_vector3/color，读取 brand
及各字段，检查数值，再写原生数组；get 走 encode_v8_typed_*，用已缓存
prototype／字段名一次 Object::New 重建 JS 值。它没有每次逐字段 Set 的旧
成本，不得复活那个误判。GodotJS 对应值持有原生 Variant，输入转换可从
内部字段复制 Variant；输出分配池中 Variant 并绑定 JS wrapper，字段读取
则通过其 primitive getter。双方付费位置不同，不能直接用 JS-local vector
方法的优势外推频繁进出 Engine 的值搬运性能。

原 data batch 的 vector3/color 两组各 32 个，每组每轮各两次输入和两次
输出；合计 76,800 次数学值输入、76,800 次数学值输出。这个分布与只做
PackedByteArray 或只做 JS-local math 的子项不同。次数只限定执行机会，
不代表已知哪组占总时间的多少，更不能把剩余 30% 全归给数学值表示。

**由实测推导（仅总目标约束）：** 若保持 GodotJS 对照耗时不变，从当前均值
到原 1.05 门，data 需减少约 19.3% 当前总耗时，scene 需约 23.5%。这只是
1−目标比／当前比的数学约束；不是组件成本估计，上界门还需另满足。没有
证据表明新方案能覆盖该量级，就不继续投入一个小公共函数的实现／正式测试。

**五维与架构判断：** 生成 typed/ptrcall 在普通调用已有实测优势，当前不
整体撤销。JS 数学值表示有利于 JS 内计算，跨 Engine 的代价必须独立核对；
owner/session/ABA/自动回收继续是安全要求，record/token/结算方式可重新审查。
未来会增加模板或原生值代码的方案须作为可选构建模式，并报链接包体；
Windows V8 目前实际审查，Android V8 只保留可移植设计，微信／抖音 WASM
不能继承 native V8 ABI 成本。维护评估须包括 Unicode、COW/alias、显式
dispose、getter 重入、GC/reload，而非只数分发函数。参照补齐相同能力后，
价值仍来自 TS API、构建、诊断、热重载和自动回收，不依赖独有的缓存结构。

**源码核验四：容器操作的边界粒度。** GodotJS 的 VariantBind<T> 用原生
Variant 指针，indexed/keyed 入口由 Engine Variant 一次完成类型分发、范围
检查及访问；builtin 入口按实际参数构造 Engine Variant，调用已有缓存函数。
这两种入口不可混用作成本对照：原 data 的 Dictionary.get/set 实际走
后者，不是 get_keyed/set_keyed；2026-10-13 的逐名接线核对见 18.34。
JsBradge 用 godot-cpp 的 opaque 值，SDK 的 get_type 是 GDExtension 函数
指针调用，VariantInternal::get_internal_value 也调用冷绑定的 Engine getter，
并非把引擎 Variant 布局内联到 DLL。生成的 size/get/set/push/clear 又各自
通过 cached builtin ptrcall 进入 Engine；没有每次查方法名，但仍有各次边界。

例如 packed get 在 receiver 类型验证后，packed_size_typed 提取一次内部
指针并调用 size；packed_get_typed 再提取指针并调用 get。单参数 push 在
输入转换后提取指针、size_before、push_back、size_after，随后为 JS push
的返回长度再提取指针并调用 size。get/set 的抛错范围、push 的返回长度与
失败合同有实际用途，不能简单删掉来对齐 GodotJS 的 push_back 返回值。
这里数的是源码边界形状，不把次数换成独占纳秒或预报链接后的净收益。

Array 有独立 callback；Dictionary 的原型仍安装通用 get/set/erase 入口，
ANY receiver 准入后重复读 Engine Variant 类型并判断 Array/Dictionary，再
转换 key/value、取内部 Dictionary 指针及调用操作。整数输入当前先走通用
NumberValue／finite／trunc／safe-integer 判断；GodotJS 泛型转换对 Int32／
Uint32 先直接取数。JsBradge 的 Variant 默认构造、类型构造、析构、get_type
和标量读出均跨 SDK；对方这些步骤处于同一个引擎二进制内。双方都可能有
Variant 引用计数／Dictionary typed-key/value 校验及 COW，不能算为全部冗余。

选择这条路线的原因是 Runtime DLL 隔离、公共 SDK 布局及多平台实现边界，
不是已经证明该便利层比引擎内部更快。typed/ptrcall 对普通 Object 方法的
优势，不自动覆盖通用容器及其值转换。对现有容器实现的架构判断是：安全
责任有依据，但公共转换与操作还被分割得过细；应审查整类事务，不继续以
一个小函数的局部代码删减代表完成这一层优化。

**GodotJS 字符串策略的语义差别：** 其泛型 JS string → Variant 转换先查
现有 StringName cache，命中输出 STRING_NAME，未命中才转 String；这个
try 查询自身不填缓存。JsBradge 的泛型 JS string 始终转换为 STRING。
因此直接照搬前者不是纯性能改动，会改变原生 Variant 类型、typed 容器
校验及公开快照语义。当前双方栈中确有字符串／StringName 工作，但尚无
按 key 的 hit/miss 遥测，不能写“某个负载 key 全命中”、计算命中收益或
添加该 key 的专项缓存。产品合同应先于一种有利跑分的字符串替代表示。
上述“尚无”是 18.32 当时的证据边界；18.34 已加入原生存储类型的有界
观测，但仍没有正式交错中的逐调用命中率，不能扩写成全部命中。

**实测（限定诊断，不是正式性能）：** 当前 release 的双边完整 data CPU 栈
已完成，执行与审计见状态 93.63。分类器依据真实函数及同一 ETL 修正了
MSVC chained-unwind 分段的符号归属；旧报告不覆盖、不新增 CPU 样本。
Windows 的 chained unwind 主函数归属依据
[微软 x64 异常处理文档](https://learn.microsoft.com/en-us/cpp/build/exception-handling-x64?view=msvc-170#chained-unwind-info-structures)。
ICF 多别名、系统帧、内联及 JIT 未知区域继续保留，不把首个别名当业务类型。

JsBradge 已识别主线程样本中，通用容器 callback 后代占约 45.5%，Array
约 13.4%，四类 PackedArray 合计约 17.1%；property 约 9.0%，显式 dispose
约 2.4%，未归属约 12.6%。通用入口在本负载的原型安装中用于 Dictionary，
但无逐调用 receiver 类型遥测；它不是 45.5% 的纯 Dictionary 绑定开销。
所有大类包含 Engine/V8/分配/转换，不能当成全部可删除工作。GodotJS 的
builtin 家族覆盖多类型且可能 ICF 折叠，不与上述分列直接作组件速度比。

**由实测推导（方向而非达标保证）：** 现有证据不支持继续把返回包装当作
唯一或主要突破口，也不支持把跨 DLL 或 Node 保活称为全差距的唯一原因。
下一优先范围明确为原生 Variant 容器的完整访问事务：按输入／receiver／
操作／返回／回收核对 Dictionary 主负载及其与 Array/PackedArray 共享的
转换边界。不是改某一个 API 的常量、挑 key 或删原 dispose 合同。

下一次 Runtime 设计必须列出保留的安全责任和可删除的完整步骤，说明借用
指针在哪些 user getter／分配／重入边界失效，generation/ABA、owner 释放及
GC/reload 如何保持；不因为减少类型查询就缓存可变引擎状态。可增包体模式
仍须可选、四平台分别论证并报告维护成本。Amdahl 中可删除比例尚未测定，
不能把 callback 百分比代入；未形成足以覆盖总目标的成本依据之前，不新增
Runtime 小补丁或申请另一轮正式测试。诊断不复现正式 25 场景交错，不能
据此排除 GC／环境影响；scene/object 生命周期的完整因果解释也未由本节闭合。

## 18.33 容器访问事务的转换边界（2026-10-12，正确性前置，不是性能减法）

**实测／源码核验：** 当前两 speed DLL 的八个隔离用例已确认：Dictionary
set/get/has/erase、Array set/push、PackedVector3Array set/push 在参数 getter
中 dispose receiver 并新建同类型容器后，原调用访问了替代容器。旧 wrapper
事后访问仍被拒绝，说明墓碑发布存在，缺的是本次转换与原生访问之间的
再次验证。动态身份及证据只在状态文档维护；不是把该安全缺陷当原纯标量
benchmark 的性能根因。原正确性用例没覆盖这个交错，不等于原回收协议错误。

**完整事务分界：** receiver 准入及原参数数量／下标前置检查 → 按原顺序转换
输入 → 在可执行用户 JS 的转换后重新验证原 wrapper → 必要时重新核对当前
下标范围 → 原生操作 → 原结果编码。通用 callback 的 Array／Dictionary／
Packed 分支、typed callback、单值及变参输入必须同样遵守；constructor 的
initializer 复用这些 callback，不开另一条业务路。不得只修八个夹具的名字。

双方的技术路线在此有实际语义差别：GodotJS 对已经绑定的数学／Variant
wrapper 从内部字段复制原生值，输入转换不依赖公开 x/y/z getter；JsBradge
接受 JS 字段数学值及结构化输入，必须读取公开属性。因此不能以对方没有
这项 getter 交错为依据，把我们的转换后校验删掉。是否改值表示必须另按
JS-local 数学、Engine 互操作、公开可变性与平台成本一并论证。

第一步只闭合已实证的参数 getter 边界。复用 require_v8_native_variant_callback
读取原 wrapper 的内部 record、marker／registry／runtime／active 检查；与本
次原 record 比较。不新增 arena lease、generation 缓存、pin、强根或 ABI。
捕获的是 args.This 或准入已选择的 args[0]，不是 getter 后重新选择的 JS
变量；FunctionCallbackInfo 中的 Local 在 callback 期间保留原对象。显式
dispose 同步清空原 wrapper 的字段 0 并发布墓碑，后续 record 即使在同地址
复用，原 wrapper 仍为空；不能通过读新 record 的 active 来证明旧借用有效。

**快慢责任分开：** primitive undefined/null/bool/Number/BigInt/String 的现有
转换不执行用户 getter，不新增该后置验证。Object／Function／Proxy／JS
Array 统一走后置验证，不能用某类数学对象“通常没有 getter”豁免。转换
失败保留已有异常并退出，不在原异常后继续操作。每个成功转换立即核对，
变参期间失效时不得再转换后续参数或进入提交。对 get 的 default 参数也
核对，不能只保护 key。Arena／GC／Host 所有权协议、显式 dispose 和
释放顺序不动；compact 和 speed 同样修复，unsafe 行为不能作为包体选项。

Array／Packed set 保留旧“非法下标先拒绝，不执行 value getter”的顺序。
Object value 转换成功及 receiver 核对后，再检查当前 size：getter 可能只
clear/resize receiver 而未 dispose。失败抛原范围错误，不让错误下标进入
Engine 产生 ERROR。Dictionary getter 的原生指针推迟到 key/default 全部
转换与验证后取得；Array push 的指针推迟到输入转换后取得。其余借用需
逐调用点证明没有跨越已允许的用户 JS，不能把一次入口验证当整次调用证明。

**线程／ABA／回收证明范围：** 这是 owner-thread JS getter 的有界交错，不
是新增并发回收协议。原 wrapper 的 callback Local 使 GC 不能自动回收它；
显式 dispose 可立即回收 record，但原 wrapper 的永久墓碑用于拒绝地址复用。
回读复用原检查，不只比较裸指针。完整 isolate/session teardown 的禁止
嵌套销毁合同继续由既有 Runtime 管理。Engine 内部释放旧 Ref/Callable 或
第三方 hook 的任意重入尚未由这八例闭合；这次不声称整个事务所有重入都
已证明安全，也不因此擅自增加容器持有副本或改变 COW/alias 语义。

**五维成本与四平台：** 本项不删除完整执行步骤，安全优先，不能记性能
收益。Object 输入增加既有 callback 验证与必要的当前 size 查询，primitive
输入只增加形状分路；确切机器码／包体需构建核对，没有新增常驻表或堆缓存。
Windows V8 两 speed DLL 验证，compact 的相同源码合同须保留；Android V8
仅共享此 callback 源码，仍冻结不构建。微信／抖音 WASM 不执行 V8 callback，
但“getter 转换后再验证原 receiver”的语义可移植，不能声称该端已通过。
性能增包体路线仍须可选；安全修复不能保留可选的跨对象误访问版本。

维护成本是统一转换后验证 helper、所有转换调用点清单和真实交错回归；
不是新的 wrapper 状态机或每 API 跑分分支。Amdahl 可删除比例为零，本项
不用于解释或预测 data 的约 19.3% 总耗时需求。参照无公开容器 dispose，
其原 receiver wrapper 存活期间不走这个显式回收交错；这不是取消 JsBradge
dispose 的理由。产品价值仍是确定类型、诊断、reload、自动回收和兼容 API。

**验证顺序：** 封存修改前源码／两 DLL 的原八例失败；源码门锁住全部输入
转换及 default/variadic/explicit receiver 接线，加入破坏变异；再构建两 DLL，
原失败用例改为失效当场拒绝且替代容器不变。扩充“清空而未 dispose”的
下标用例、变参中途失效、getter 原异常、正常输入及正常重入；执行原完整
speed 正确性和容器回归。正确性完成不代替性能验收，不继承旧 DLL 的
93.62 正式成绩，不自动启动新正式 benchmark。整类性能设计继续以 18.32
的完整成本依据为门，不把本项修复包装成追平方案。

## 18.34 容器完整输入事务工作包（2026-10-13，实施前成本模型及限定正确性）

**本节裁定范围：** 下一工作包是共享容器输入事务，不继续改 Node 生命周期、
新 Host ABI、Object identity 或某个 benchmark API。以下先区分已经核实的
差别与实施前设计。18.34.1—18.34.5 保留实施前推导与准入义务，实际执行
补正在 18.34.6；动态产物、证据和失败日志只记在状态 93.66／93.67。新
DLL 的限定正确性与一次正式测量均已完成，整体仍未达标，不把本节设计
写成通用稳定领先或全部追平。

### 18.34.1 真正的双边调用图

**源码核验：** 原负载使用 Dictionary.get/set/erase，不是 get_keyed/set_keyed。
实际 GodotJS 的 bridge/jsb_primitive_bindings_reflect.cpp 将 keyed 方法注册为
独立名字；get/set 是 builtin 方法循环注册的 _instance_method 路线。它按
known_argc/实际 argc 构造局部 Variant、补默认值、调用 validated builtin、
析构参数、转换返回。Dictionary.get 的 key/default 以及 Dictionary.set 的
key/value 都是动态 Variant 参数，不能拿另一条 keyed getter 的短调用图代替。

两边最终调用相同的 Engine Dictionary.get/set/erase。Engine get 先复制并
validate key，再调用 getptr，后者又复制并 validate key；set 校验 read-only，
复制、校验 key/value，再写入表；erase 复制／校验 key 并删除。以上是当前
两边共享的引擎步骤，不改引擎也不算成我们的独有冗余。cached ptrcall 避免
反复按名字查找，但不消除 Runtime 的 SDK 输入／输出边界。

### 18.34.2 字符串差别不是抽象猜测

**实测（仅隔离、非计时类型诊断）：** 原完整 data.run 函数逐字复用，并与
最新正式 run 封存的实际 GJS source 核对一致。一个 batch 按原 600 轮执行，
输出 checksum 与独立算术 oracle 一致。原生 Dictionary 直接交给 var_to_bytes，
从 Godot marshalls.cpp 的原始 type header 解码，不把 keys() 的结果转换成
JS 字符串后再观测。冷控制得到 STRING，显式 StringName 参数控制得到
STRING_NAME；原 data.prepare 后以及选定首次插入点的 value 键得到 STRING_NAME。

**由实测推导／源码核验：** untyped Dictionary 不自行把 STRING 改成 STRING_NAME；
GodotJS 泛型字符串转换中的 try_get_string_name 命中分支正好产生这个类型。
因此这些首次插入观测点确实走了缓存表示，不再只是从 StringName 栈猜测。
第二次 set 可能沿用表内原 key，不能单凭该次存储类型证明新输入的命中。
本诊断不是正式 25 场景交错，没有逐调用 hit/miss 计数，不报“全部命中”。

Engine Variant::hash 对 STRING 调 String::hash，后者遍历 UTF-32 字符；对
STRING_NAME 读取 StringName 的已有 hash，相同名字的比较使用 interned data
指针。我们的 primitive String→Variant 保持 STRING，且当前短字符串输入
每次 WriteV2、验证 Unicode、分配 UTF-32 String、填写字符，再进入 Variant。
对方缓存命中则复用 StringName，不执行这整段解码／字符分配。这里还包含
引擎哈希表示的差别，并非仅是一个 C++ 调用或 V8 版本号的差别。

**不能采用的捷径：** 不把我们的泛型字符串改成动态 STRING_NAME，不改变
负载 key、typed-key/value 校验、快照或类型合同。也不拿 StringName 的原生
hash 优势承诺保持 STRING 的实现能全部获得。两个协议的产品语义不同。

### 18.34.3 输入载体的 SDK 步骤账本

**源码核验：** godot-cpp 的 Variant 默认构造调用 variant_new_nil，类型构造
调用 from_type_constructor，析构无条件调用 variant_destroy。当前公共 scalar
转换是已默认构造的 out_value = Variant(decoded_value)；move assignment 交换
opaque 数组，所以临时对象持有旧 NIL，随后仍调用 variant_destroy。GodotJS
的 Engine Variant 默认初始化、NIL/INT 析构和原生 scalar 读出则在引擎内完成。
不能将 godot-cpp 的 destructor 当成编译器必然删除的空析构。

**由源码推导（不是动态计数或耗时）：** 对合法 Dictionary、primitive String
key、Int value／返回，当前成功路径的 SDK 调用机会如下。排除 String 解码
及其构造／析构、V8 API、引擎内部调用、allocator、引用计数和错误路径。

| SDK 步骤 | 一次 set | 一次 get（无显式 default） | 一次 erase |
| --- | ---: | ---: | ---: |
| receiver get_type | 3 | 3 | 2 |
| 输入 Variant 默认 NIL | 2 | 1 | 1 |
| 输入 Variant 类型构造 | 2 | 1 | 1 |
| 移走后临时 NIL 的析构 | 2 | 1 | 1 |
| 最终输入 Variant 的析构 | 2 | 1 | 1 |
| default Variant 构造＋析构 | 0 | 2 | 0 |
| 返回 Variant 构造＋析构 | 0 | 2 | 0 |
| 返回 get_type＋Int 读出 | 0 | 2 | 0 |
| Dictionary internal getter＋builtin ptrcall | 2 | 2 | 2 |
| 合计 | 13 | 15 | 8 |

原 set/get/set/get/erase 小事务合计 64 次以上述范围定义的源码执行机会；
不是每项同价的 64 次“开销”，不包含完整成本。完整 data 中有 256 组此事务，
但不能据此乘成纳秒。get 的返回必须是已构造 Variant：Engine PtrToArg 的
encode 对该对象赋值，不能换成未初始化字节来省默认构造。复杂输入的原
异常／析构顺序和 Ref/Callable 回收不得因为这张表被删除。

### 18.34.4 唯一后续实现形态：共享输入事务，而非逐 API 特调

**实施前设计（本包执行见 18.34.6，正式结果见状态 93.67）：** 保留兼容 API、物理容器、公共 SDK、既有
wrapper／arena、18.33 的 getter 后验证和原返回／dispose 合同。将同一次
容器访问的 scalar 分类、最终参数构造和接收者类型分路集中为共享内核。
可增加代码或常驻内存的形态仅进入已有可选 speed，compact 不承担此成本。

1. 用 callback 局部、延迟构造的最终 Variant slot。primitive 在语义检查通过
   后直接调用对应合法 C++ Variant 构造；不是先构造 NIL，再构造临时 Variant、
   交换并析构 NIL。Object／结构化输入仍先建立合法 Variant，复用原慢转换，
   成功后立即执行原 18.33 验证。失败不读未构造 slot，已构造部分按原顺序清理。
2. Int32/Uint32 分路只删除通用 NumberValue／finite／trunc 判别，保持其既有
   INT 类型；其余 Number、-0、NaN/Infinity、大整数与 BigInt 沿原严格规则。
   不借 GodotJS 的宽松大整数转换改变我们的 range／lossless 合同。
3. 每个无用户重入段读取一次实际容器类型，复用本次分路结果，不再先判断
   container、再单独判断 Array 和 Dictionary。它是 callback 栈上快照，不是
   record 中的引擎状态镜像／新缓存。Object 转换后仍重新验证原 wrapper；
   若新的段需要类型或范围证明，再读取，不将一次检查扩成整个事务永远有效。
4. 重复 primitive String 的复用保持 STRING，而不是 STRING_NAME。设计使用
   有界、私有、不可变转换结果；缓存 miss 仍走原 decoder，特殊 Unicode /
   NUL/BOM／长串行为不重定义。覆盖公共 String 输入转换，不按 API、key、
   类名、负载或调用频率设白名单。此部分须先通过下面的所有权与内存门，
   不因本次观测到 value 就直接向 Runtime 填一个缓存。

完整减法目标是“反复字符串解码／字符分配 → 复用不可变 STRING”“NIL→
临时→交换→临时析构 → 最终参数一次构造”“同一段重复类型分类 → 一次分类”。
不删除 Engine 字典操作、必要引用计数、错误检查、返回物化或显式 dispose。
仅按源码机会，第 1 项对上述七个新 scalar 输入可删除 14 个 NIL 构造／临时
析构入口，第 3 项无重入时可删除 8 个重复 receiver 类型查询；64→42 是
范围账本，不是 34.4% 性能预测。不能先只改其中一个小函数，再据它申请
一轮正式测试；必须作为同一完整工作包核对净成本与全部语义。

### 18.34.5 所有权、ABA、回收与成本的准入条件

**待实现必须证明的安全条件：** 最终参数 slot 不放 TLS、record 或共享缓冲，
嵌套 callback 各自持有合法 C++ 对象；不改 opaque 布局、不绕 SDK 构造／析构。
getter 后的原 wrapper 墓碑、registry/runtime/active 和 record 核对保留，借用
物理容器指针仍在输入转换完成后获得。String 参数在后续 user getter／Engine
调用前即持有自己的 COW 引用，不能跨重入借用可能被 LRU 驱逐的 entry 地址。

String 转换缓存不得强引用原输入 String：短 sliced/cons String 可能留住很大
父串，按 length 限流不证明保留内存有界。entry 只能持有复制出来的独立、有界
JS 文本快照和私有 const Godot String；以输入 hash 作桶提示、以字符串内容
相等处理碰撞，hash 不作为正确性证明。不假设相同内容的不同 V8 句柄必有
相同 identity hash：不同 hash 可以 miss，绝不能错误命中。不得把原 String
对象或其父串、ExternalString 的外部所有权留在缓存中。

只接受 primitive String，不省略原 Object ToString／getter；entry 发布前完成
decoder 和独立快照，不发布部分结果。cache 是 owner-thread 私有状态，session
关闭必须先清 Global 再释放 isolate，LRU 驱逐不影响已构造参数的 COW 引用。
没有 native Object 指针、generation、listener 或根状态镜像，因此不是 Object
identity 第四缓存，也不替代原 Object/Ref 的 ABA 和 owner-thread 规则。实际
V8 GC/reload、跨 registry、内存失败与析构重入仍须原 DLL 用例证明，不能以
这段所有权设计宣称已经验证。

**五维／包体模型：** 性能上同时报 hit、miss、插入／驱逐、V8 Global 与 GC
维护成本，不仅报告解码减少；不假设短 key 才是全部成本。设计容量上限为
512 项、每项至多 256 UTF-16 units；文本有效载荷的上界是
512×(256×2＋256×4)=786,432 bytes，再加真实 entry、桶、handle、COW 与 V8
对象头。它是 live payload 模型，不是实测总内存上限，不包括堆预留、GC 前
已驱逐快照或 allocator 碎片；不能写“缓存只有几 KiB”。实际 sizeof、长父串
释放、最坏 miss 峰值和链接 DLL 增量必须记账。禁止扩大全 API 静态代码面
来填容器缺口；新增代码／缓存仅 speed 可选，不把 PC 的内存模式强加小游戏。

| 平台 | 本工作包成立范围 | 当前验证边界 |
| --- | --- | --- |
| Windows V8 | 公共 SDK＋共享 scalar slot；私有 String 快照缓存可选 | speed 限定正确性及一次正式测量完成；整体／compact 未闭合 |
| Android V8 | 原理可共享，需核对实际 V8 API、ABI 和峰值 | 冻结，不构建、不同步、不验收 |
| 微信小游戏 WASM | 事务与确定 STRING 语义可移植；本 V8 cache/callback 不直接成立 | 冻结，不宣称 native V8 收益 |
| 抖音小游戏 WASM | 同上；采用其 JS/WASM 边界时需另计复制与内存成本 | 冻结，不宣称已验证 |

维护成本包括一套 shared converter／slot、固定生命周期、Unicode 差分、碰撞／
驱逐／父串释放／GC/reload、getter 交错和 compact/speed 接线；不新增另一套
容器业务实现、API 专项函数表或每 thunk PIC。若无法共享语义或证明缓存
所有权，就保持原路径，不偷偷降低正确性来得到数据。

**Amdahl 与退出门：** 令 f 为本负载真正可删除的成本比例，r 为删除比例，
h 为查表、插入、代码布局与 GC 等新增比例，S=1/(1−f×r+h)。目前 f/r/h
未测；旧 CPU 的 generic-container 45.5% 和 string-conversion inclusive 15.2%
不是 f，互相不能相加。旧正式 data 从 1.3010 到 1.05 所需约 19.3% 减时
只用于说明目标量级，新 DLL 未测，不能继承它为当前缺口。不能承诺此包
单独追平，不能用 batch 或 JS-local builtin 优势代偿失败。

执行顺序是先用非计时构造／析构及真实输入差分锁住最终载体和缓存所有权，
再一次性接入同一工作包，核对实际机器码、包体、正确性及完整原序列；验证
完成也不自动启动正式测试。未证明完整步骤减法或新增 h 的边界，不继续
投入新的小修补；正式性能仍另需新的单次授权，结果不利也不补样。

参照补齐相同 String 复用和参数构造后，持续产品价值仍是完整 TS API、
可选体积／速度模式、可重建构建、诊断、可靠 reload 与自动生命周期，而非
声称一种不可复制的缓存或“通用稳定领先 20%”。本节不关闭任何商业标志。

### 18.34.6 完整工作包的实际执行及剩余成本

**源码核验／实测（限定正确性，不是性能）：** 四项设计作为同一个工作包
接入公共输入路径。speed 最终参数使用 callback 局部的合法 optional Variant，
scalar 通过检查后直接 emplace；复杂输入仍合法初始化并使用原 slow converter。
compact 保留已初始化 Variant 的赋值，缺省参数 ensure_default 不增加额外 NIL。
没有使用 opaque 字节、共享 frame、TLS 或新 Object 缓存。Int32/Uint32 只在
speed 分类；其余 Number／BigInt 的原安全范围、lossless 和类型合同保留。

公共容器读写在本次入场取得实际类型，并在同一输入段复用；原 19 个转换
调用点的 getter 后 wrapper 校验、default／变参／显式 receiver 的后置验证
和当前范围复查保留。所有输入成功后才取得物理容器指针，失败不提前提交。
这不将一次类型判别扩成跨第三方 native hook 的永久状态证明。

primitive String 的缓存仅 speed 启用，容量 512、长度至多 256 UTF-16 units。
miss 用原 Unicode decoder，成功后用 NewFromTwoByte 复制独立快照；不持有
原 sliced/cons/external 源串。hash 仅选桶，StrictEquals 核对内容；不同 hash
允许 miss，碰撞不能错命中。命中先复制 Godot String 的 COW 引用再返回，
后一个参数 getter 引发驱逐不使前一个参数悬空。对象 ToString／getter、
特殊 Unicode、BOM/NUL／长串原路径不省略，输出物理类型仍是 STRING。

**实测（证明边界）：** 生产模板受控构造／析构差分、真实 V8 碰撞／驱逐、
大 external 父串的负控制与有界 GC、实际 DLL 的 scalar／范围／类型／
重入 COW、原 getter 交错、GC／两次 reload／teardown、原公共容器矩阵和
完整非计时序列均通过。有限用例不证明 arbitrary hook、全部并发或 std/V8
OOM 恢复。std::bad_alloc／V8 OOM 注入及最坏 miss 瞬时内存尚未验证，不能
据 entry 上限宣称整体进程内存峰值有界或“内存失败义务已全部闭合”。

**实测（机器码）／由源码推导（成本）：** 六个关键函数的 COFF 非重定位
字节已与真实 DLL 匹配，并直接对 DLL 定址反汇编。scalar 成功后返回，
不先默认构造输入 NIL；缺省 NIL、复杂 fallback 的合法初始化和最终析构
保留。optional 的 engaged 检查和条件析构分支仍在，不称零成本。String
命中跳过 decoder 和快照分配；miss 多一次 UTF-16 快照复制、V8 分配、
Global、表插入／驱逐，命中也有查表、内容比较、LRU 和 COW 引用成本。
STRING 的引擎字符 hash 没有变成 STRING_NAME 的缓存 hash 优势。

新增代码／常驻缓存仍仅 speed 可选；实际 DLL 增量、entry sizeof、非计时
全序列观测和净成本证据只见状态 93.66。compact 目前只通过模板差分和
源码接线，本包没有重建 compact 实际 DLL，更没有 Android／小游戏验证。
平台表和五维模型不因 Windows 正确性通过而升级。f/r/h 仍未分别测量，
64→42 不升级为减时比例。后续新授权下的一次原合同正式测量已完成，
数据管线／混合帧和 signal 族本轮通过，对象生命周期／场景周转仍未过；
精确身份、指标及全部原始审计只见状态 93.67。不把独立批次改善全归因
给 cache 或 slot，不把本工作包写成通用稳定领先。保留共享输入内核，
下一范围回到共用对象／场景完整事务的源码成本核对，不继续追加容器的
逐 API 补丁来换测试；未来另一正式入口仍需新的单次明确授权。

## 18.35 对象／场景事务的共享调用准入减法（2026-10-13，实施前设计）

### 18.35.1 原事务、参照合同与确定性问题

**源码核验：** `scene_churn` 的 prepare 在计时外保留 256 个已挂接节点。
每个 run 有 256 次持久节点 getParent 身份核对，再执行 40×512 次
new／addChild／getParent 身份核对／removeChild／free；每 cycle 前 64 个
节点连接已经创建的 native Callable，removeChild 同步触发 tree_exited。
即 20,480 个完整短命节点事务、20,736 次 getParent、2,560 次 connect／
同步回调。没有名称／位置属性设置、root.free 或每节点 Callable.create。
不得按错误的属性调用图、单个 free 或单接口特调解释这项负载。

**源码核验（架构取舍，不是组件时间）：** GodotJS 的 bind_godot_object／
bind_pointer 为非 Ref 对象设置 external_rc=1，并保持强 Global；只有
external_rc=0 才 SetWeak。js_owned_non_ref 决定销毁归属，不将已失去 JS
引用的非 Ref Node 变为弱自动孤儿回收。显式／原生 free 和 Environment
dispose 是它的销毁边界。JsBradge 保留原自动孤儿节点回收、owner-thread
投影、销毁墓碑／generation 和回收队列，不能以删除该合同追平参照。
双方对象返回仍复用 Runtime 外部 pointer map 的既有 JS wrapper；不发明
第四缓存、不迁移 GodotJS，也不把它的 Ref 协议误套到此处的普通 Node。

**实测（既有隔离非计时证据，非本轮新采样）：** 93.66 当前 probes 的
完整 40 轮 scene 快照均在 run 前后达到 64 live turn pin，run 新 acquire=0，
nodeStateQuery／journalFallback 增量为 0。capture 本身通过 emitSignal，
delta 含前次 capture 尾部和下一次 capture 准入，不扣一份 calibration，
不升级为 release 正式命中率／组件纳秒。它与源码的 live pin 不驱逐规则
共同说明：持久工作集占满准入预算，短命节点依赖合法回退。不能再宣称
当前每次 Node 方法都独立 query_binding_state，或按 256／512 扩容量。

**源码核验／实测（当前 DLL 指令）：** 固定 CALLABLE signature 进入共享
compatibility snapshot 时没有传递已知 CALLABLE kind；已有 owned Callable
snapshot 分支因默认 false 不可达。固定 receiver 完整准入后第一次 lease
仍用通用 pre-CAS 检查，而其他共享 scalar callback 已用现成的 validated
helper。required-Object 复用 receiver pin、argument 完整准入并第一次尝试
pin 后，纯局部区间又在公共尾段尝试同一个 argument pin，返回值被忽略。
这些是可定位的实现重复，不是根据正式差额猜测的热点。baseline 的 COFF
非重定位字节已唯一匹配实际 d3c DLL，末尾 callable_slot=false 指令真实
存在；进一步支路／新产物指令核对作为实施门，不当作动态执行次数。

### 18.35.2 单个共享内核工作包与完整减法范围

仅在已有 speed 共享 callback 内核一次性修复以下三条接线，不增加另一
套对象 API、thunk/PIC、Host ABI、record 字段或生命周期路线：

| 路径 | 删除完整步骤 | 必须保留 |
| --- | --- | --- |
| 固定 CALLABLE compatibility 输入 | 已知合法 Callable 仍先复制成 transient Variant、再在 codec 解出 Callable 的表示往返 | envelope 的 mode/value 观察、native wrapper 品牌／registry／runtime／active／类型、真实拥有引用的 Callable 副本、原 codec/storage 与析构 |
| 固定 signature 第一次 lease | 同 callback 完整 receiver 准入后重复的 pre-CAS record tuple 检查 | owner/session、CAS/溢出、post-CAS arena/epoch/generation/active/finalization/native_destroyed 检查、失败 release 和 RAII |
| required-Object 参数 pin | 原完整 receiver-pin 分支中已经尝试过的同 argument 第二次 pin 准入 | 第一次完整 argument 解析／pin、class、完整 fallback、原未尝试参数 pin、native 调用和调用后失效／journal 收敛 |

CALLABLE 资格只由生成 signature 的 Kind 决定，extra argc 仍 false；不设
argument.direct=true，不跳 flags/inout/output 拒绝。静态覆盖为 23 个 method
entry、13 个完整 callback tuple、10 个输入 shape、25 个 CALLABLE slot。
这些是生成覆盖，不表示所有方法已在 Host 成功运行。原始 JS Function
仍走原适配／function-cache；该减法不只给 Object.connect 使用。

lease 只修改 argument snapshot／getter 后、receiver 完整解析之后的第一
次 emplacement。从该准入到 CAS 之间没有 JS、Host、Ref 复制或回收。
prepare 后另一个 rare fallback emplacement不复用该前提，保持原路径。
不删除跨 native／同步 JS 回调后的 receiver 或 Object 参数证明。

required-Object 用 callback 局部整数 mask，只表示“这个 index 确实已经
尝试 pin”，不是“pinned”或“对象仍活着”。只在已有 receiver pin 分支、
argument 完整准入且第一次 pin 调用完成后置位；整个参数循环完整成功
时才可使用。partial/break／foreign arena／完整 resolver fallback使该
mask 失效。原已经 pinned、没有第一次 attempt的参数仍保持尾段尝试。
不扩 64 容量、不持有另一个全局或 record 缓存，也不改变强／弱根寿命。

### 18.35.3 安全、五维成本与平台范围

**由源码推导（安全边界，实施须回归）：** Callable 快照使用合法 SDK
值构造并持有 CallableCustom 的 SafeRefCount，不是借 wrapper record 裸
指针。后参数 getter dispose／同类型复用、连接自身保活、失败清理和
reload仍必须检查。codec 和最终 storage 的必要 Callable 复制没有全部
消失，不能按“无 Variant”称零 copy／零引用计数。shared envelope 的异常
和 getter 顺序不重定义；receiver 仍在所有 getter 后核对 generation。

worker native-free 可以在两次 pin 间标记 native_destroyed／发布队列，
但不在 worker 操作 turn-pin 链／容量、owner recycle、record generation。
纯局部区间没有 owner drain 或用户回调。第一次成功 pin 仍阻止 recycle；
容量失败不会因第二次调用凭空获得容量；第二次返回值原本未被用作
native 活性错误门。此减法不证明 arbitrary concurrent memdelete 安全，
也不改变原线程使用合同；不能拿它替代 ObjectDB/Host 同步或 ABA 协议。

**五维成本模型：** 性能减少表示往返／重复准入，新增一次 kind 传递和
本地 bit-mask／分支，代码布局、SDK 引用复制和 fallback 成本仍在；净
收益未验证。包体不扩生成表／wrapper 数，不加常驻缓存／JS 根；局部
mask 不增加 record 大小，实际编译栈和 DLL 增量必须核对，不承诺零字节。
正确性由原 guard、owned snapshot、CAS及原后处理承担，不借取消自动
GC 或缩窄错误合同换速度。维护面是一条 shared converter接线和两个
现成准入 helper 的调用规则，需以破坏变异、partial pin／getter／lease
失效回归锁住；不得给 23 方法各写一份特殊入口。

| 平台 | 成立范围 | 当前边界 |
| --- | --- | --- |
| Windows V8 | 仅可选 speed callback 局部减法；compact 原路径不变 | 实施／限定正确性见状态 93.68；后续正式见 93.69，整体仍未闭合 |
| Android V8 | 值所有权／局部证明原则可共享，须核对 ABI 与实际编译 | 冻结，不构建、不同步、不验收 |
| 微信小游戏 WASM | 值语义／事务思想可移植；本 V8 callback／lease机器码不直接成立 | 冻结，不宣称收益 |
| 抖音小游戏 WASM | 同上，JS/WASM 边界与体积须独立记账 | 冻结，不宣称收益 |

**Amdahl／退出门：** S=1/(1−f×r+h)，当前可删除步骤的真实耗时份额 f、
删除比例 r及新增开销 h没有测量。调用次数和既有非计时 delta不等于 f。
从最新 scene 比值 1.275259862 达到原 1.05 点门需约 17.7% 总减时，
该数字只是缺口量级，不是本包预测；对象族也不能用 scene改善代偿。
先整包实现、限定正确性、实际 linked机器码及全序列非计时核对，不将
每个小点各换一次正式测试。不在本节承诺追平或重启永久20% No-Go。

参照补齐同类输入或局部证明后，可持续价值仍是完整 TS/JS API、可选
speed/compact、可重建构建／诊断／reload及明确自动生命周期，而不是
不可复制的调用技巧。若三条减法不能进入机器码或安全回归失败，停在
具体失败处；不改 Host／GC 来救跑分。另一正式测试仍须新单次授权。

### 18.35.4 异常交错暴露的既有 shared envelope 缺陷及限定修复

**实测／源码核验：** 新的严格 Callable mode 异常用例在第一版实施产物
失败，表现为 caught=null、后两个 getter 仍各运行一次。封存的 d3c 旧
release 加载同一 entry／SDK、同一共同 Host，也重现相同失败，证明不是
新增 owned Callable 表示才出现。旧版复现同时带有原 typed-input 负向
用例的 Engine ERROR，故它不作为干净正确性准入；保留报告和非零审计，
不能因目标失败一致就将整份旧复现宣称通过。后续最小隔离用例另核对。

原因是 shared envelope 将 mode.Get 的 empty result 放在 if 条件中，
失败只当“不是 inout”继续转换。在当前固定版本的
[V8 Object::Get](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/api/api.cc)
与[API 进入宏](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/api/api-macros.h)
源码中，下一次属性 Get 会清前一次 internal exception；因此后参数观察
不是合法异常恢复，可能吞掉原异常并进入 native。这是确定性正确性
缺陷，不计作性能差距原因或优化收益。

有限修复只在共享 mode.Get 返回 empty 时立即 return false，保留原
value getter 失败返回、成功观察顺序、inout、wrapper、range／generation
和失败清理。不给 Function／Callable 加专属 TryCatch，不 Reset/ReThrow，
不以 TypedError 替换原异常，不等到 native 前才补 pending 检查。该共享
正确性修复同时作用 fixed／generic／numeric descriptor及 compact，不
称 compact 字节完全未变；可选 speed 的三条减法及冻结平台边界不变。
新增仅失败早返回的分支，成功路径仍读相同 mode；实际栈、链接包体和
新 DLL 回归仍需重新核对，第一版实施 DLL 的 QA 不转移至修复后产物。
固定三 Callable 的严格 sentinel identity、later=0、native 不提交，以及
原 wrapper／receiver 失效用例不得放宽；不是新一轮架构／benchmark猜测。

### 18.35.5 诊断 SDK 身份补正，不修改参照或正式合同

**源码核验／实测：** 新夹具最初复制篮球 demo 中的旧 SDK。该旧
Callable.create facade 没有 Function 重载，转发 fn／undefined 两参数；
undefined 经 NIL 转 StringName 得到 `<null>`，Engine 为 Callable 查这个
不存在的 builtin 方法，打印 method-null 并产生无效 VariantCallable。
这是诊断的真实消费输入错误，不是六个 prototype 方法不适用，也不是
已证明的 Function cache／GC 所有权错误。不得据日志数量改引擎或 GC。
正式 runner 从当前 TS 源转译完整 CommonJS／speed SDK，已有 native
Function factory；五个正式 slot 的 SDK 与封存逐项一致，旧成绩不被
这项诊断错误追改为无效，也不认为修诊断本身产生性能收益。

正确性入口现在在各自全新的 Windows 诊断目录，从当前 TS 源转译整组
九个所需模块，保留正式资源工具相同的 ES2020/CommonJS 参数、speed
marker 物化与全局 Object.defineProperty 规则；不直接复制 ESM dist，
不混搭只修两个文件，不覆盖 demo／发布或冻结平台目录。每模块记录
source／output SHA 和 TypeScript 版本，源在转译前后不变；输出 factory
缺失直接拒绝。它是测试输入的身份闭包，不是新业务 dispatcher／平台
Runtime。当前九个输出与最新被测 canonical SDK 逐字 SHA 相同。

**实测（受控旧／新非计时对照）：** 使用相同当前 SDK 和相同 entry，旧
d3c DLL 严格重现 mode 异常被吞；修复版 release／probes 全部 18 个
用例及两次 GC 后 Engine-held Callable 保活通过，日志无 ERROR／泄漏。
因此保留异常早返修复，也保留三条 speed 减法；不再因为无效旧 facade
输入而改 Runtime 的 Callable／对象生命周期。原三 session／两 reload
与 61／22／37 输入回归不删，完整执行事实只见状态 93.68。新增源码
变异仍须拒绝失败 mode Get继续转换；本节不替代最终 linked／整段验证。

### 18.35.6 最终包正式测量后的解释边界

用户新的单次授权已完成最终 release 的原合同 speed 正式测试及完整
离线证据复核，精确身份／数据只维护于 Windows 状态 93.69。限定
正确性／指令与动态步骤证据仍见 93.68；整体性能没有闭合，不能再
以“步骤确实删除”代替达到目标，也不能把本轮写成未测或继承旧 DLL。

**实测结论：** 对象生命周期点估计与场景周转预算未通过，正式
longSession 缺失；其余六机制族／两商业负载通过不是整体冻结。跨
批比值有利变化伴随双方绝对耗时上升，故本包受控净收益、组件
独占时间和环境／GC／布局各自贡献仍未验证，不加入确定性结论。

保留本节安全合同、shared mode 异常早返和现有实现，不因此迁移
GodotJS 或取消孤儿 Node 自动回收。下一范围仍是完整对象事务中的
通用步骤，先对齐双方真实调用图，区分产品语义必需成本与实现
重复；不能按接口填缝、扩 live-pin 缓存或依据比值猜删除比例。
尚未给出能覆盖剩余缺口的已证明完整减法，不承诺本包必然追平。
冻结平台和五维／Amdahl 门不变；另一次正式测试须新单次授权。

## 18.36 声明零参方法的共享栈帧隔离（2026-10-13，先设计后实施）

### 18.36.1 完整事务对照与本次确定性问题

**源码核验：** 双方真实 scene 仍是 new→addChild→getParent→可选 connect→
removeChild→free；GodotJS 普通方法经实际参数数量的 Variant 数组、
MethodBind::call 和结果转换，Object 返回查外部 pointer map。JsBradge
required-Object 走共享 token 准入和 Host raw ptrcall，getParent/connect
走固定 native signature；不是所有方法都退化到字符串／Variant 分发。
GodotJS 非 Ref Node external_rc=1 保持强 Global，JsBradge 保留弱自动
孤儿回收、销毁 generation、owner-thread 队列与原日志边界。强根、
native-free 失效、回收和取消析构回滚属于合同差异，不可直接删除。

**源码／既有实测核验：** 当前 complete 非计时序列 nodeStateQuery=0，
JS turn 走日志，不复活“每方法独立 Host query”的旧瓶颈。required
载体首次仍初始化 16 个槽，冷 pin miss 后仍可能重复地址证明；它们
是实际步骤差异，但此包不改载体 ABI、pin 解析或容量，也不据旧 CPU
栈算当前份额。SDK constructor 还有 runtime bridge、materialization
和构造器 Map 查找，但 directNativeObjectInstances 路径返回原生对象，
不能据 JS constructor 语句宣称多创建一份 wrapper。信号销毁使用每
record 索引且无连接早返，不是每次 free 扫描所有全局连接。

**实测（现有 bf22 链接指令的只读复核）：** 声明零参／borrowed Object
返回的共享 callback 在入口先 mov eax,1868h、call __chkstk、sub rsp,rax，
随后才进入任何业务分支；栈预留为 6,248 bytes。COFF 非重定位字节
唯一匹配当前 DLL；__chkstk 名称取自本函数 relocation，relative target
取自实际 DLL，原报告该 callee 独立匹配为 null，保持此限度。源码中
std::optional<V8NativeSuppliedFrame> 仍占完整函数栈，argc=0 只免构造，
没有免掉大帧序言。不是 6,248 bytes 清零、内存峰值或独占时间证明。
该 callback 与 Node.get_parent 的生成 registration 形状精确一致。

[MSVC /Gs 官方说明](https://learn.microsoft.com/en-us/cpp/build/reference/gs-control-stack-checking-calls?view=msvc-170)
说明默认栈探测阈值为 4,096 bytes（包括 x64），探测在函数入口执行，
必要时让操作系统提交更多栈页。另一通用 __chkstk 页面给出的 x64
8 KiB 口径不用于推翻本次实际机器码；也不据阈值推纳秒。不能通过
提高 /Gs、禁用 stack check／security cookie 来删除安全机制。

注册表只读统计有 5,086 条声明零参映射、39 个 signature/ownership
形状；其中 borrowed Object 为 87 条。包含继承映射及被其他路线选走
的项，不等于 5,086 个独立方法都动态命中，也不保证各形状的原栈帧
都是 6,248 bytes。完整来源／精确 SHA 只维护于 Windows 状态。

### 18.36.2 完整减法与错误合同

保持原 generated callback 名字、函数指针表、signature matches 和
冷元数据准入；只把其共享实现分为编译期 FrameMayBeSupplied 两种。
原入口仅在声明参数包为空且实际 argc=0 时选择无 supplied-frame 实现；
实际 argc>0、非零声明、可选默认参数及其失败全部进入原完整实现。
两个实现共用同一份生产 callback 逻辑，不复制两套转换／错误策略。

无 supplied 实例的局部 storage 类型为一个 byte，而不是 optional
完整 V8NativeSuppliedFrame；frame view 恒为 nullptr。有 supplied 实例
保持原 optional Frame 按真实 argc 构造，view 指向其生命周期内。
private implementation 设 NO_INLINE，防止外层调度把大帧合并回入口。
无 supplied 的声明非零参数在 compile-time static_assert 拒绝。

删除的是合法零参路径的完整 supplied 容量栈对象及其引出的栈探测／
参数框架分支，不是取消必要 stack check，也不把冷错误路径错误码
硬写为 argc 失败。原 primitive trial 对空参数包的 all-primitive fold
为 true，因此声明零参但 supplied>0 原本先拒绝 argc，不观察 getter；
该优先级必须保留，不能让测试强行要求先读 mode。确实进入普通转换
的非零声明路径，其 mode/value、异常、后参数停止、重入后 metadata／
receiver 重核对和清理继续走原实现。新增夹具首版的错误 getter 期待
已失败留存；核对修改前 helper 同一控制流后修正测试，不修改 Runtime。
合法零参仍保留 callback token、record 地址／generation／namespace
形状、lease CAS/post-CAS、pin 合法回退、native 调用后存活证明、返回
所有权和既有 identity map。Fast API 不开、方法 ID／类名不特判。

### 18.36.3 安全、五维、Amdahl 与实施门

**由源码推导（待回归）：** wrapper 分路只观察 V8 info.Length 和编译期
参数包，没有 JS／Host／GC 回调，不产生新证明缓存或 raw Object pin。
两实现内原 HandleScope、值 storage／result、optional lease 的 RAII
寿命与析构顺序保留；有参 frame view 不能逃出同 callback。native→JS
重入、worker 通知、ABA、cancel_free、owner recycle 继续由原协议负责。
不修改 record／Host ABI、root 强弱或线程合同，不把栈隔离当并发证明。

**五维成本：** 性能减少合法零参大栈及相关序言／框架，新增一次入口
长度判断和实现调用；实际净收益及所有形状机器码待验证。包体多一套
零参共享形状实现，而非逐方法复制；不增加生成表或常驻缓存，stack
和 DLL 净增必须实测，不能凭 39 乘经验大小报 bytes。它仅在可选 V8
speed 源段生效；compact 原实现／输出不扩，PC 可选性能模式不强加给
小游戏。维护为一个模板实现、一个有明确守卫的调度入口；原七个
source guard 的检查对象迁移到真实实现，保留全部原破坏变异，另加
调度边界、非零声明拒绝和错误实参数路由回归，不能删断言适配改动。

| 平台 | 成立范围 | 当前边界 |
| --- | --- | --- |
| Windows V8 | 可选 speed 共用 C++ callback 栈框架隔离 | 须核对当前 MSVC 产物／原正确性／非计时序列，正式须新授权 |
| Android V8 | 源码分路原则可用，栈探测及指令收益不等同 Windows | 冻结，不构建、同步或验收 |
| 微信 WASM | 仅可共享按实际形状隔离工作空间的原则 | 不直接复用 V8 callback；冻结，包体与收益未验证 |
| 抖音 WASM | 同上 | 冻结，不宣称跨平台净收益 |

**Amdahl：** S=1/(1−f×r+h)，f 为本包删除步骤的当前独占耗时份额，h
包含额外入口／布局开销。现有字节、调用次数和旧 CPU 栈都不等于 f。
不能承诺该包覆盖状态 93.69 的 scene 缺口，亦不能因实现进入机器码
就关闭正式门。若零参新帧仍含完整 supplied 容量／__chkstk，或 getter／
lease／返回正确性失败，则停止于具体失败，不动 GC／Host 来救结果。
只做这一个共享框架包，不把其它载体／pin／SDK 小点混成一次无法归因
的试改。参照实现若补齐同类框架，产品价值仍为完整 TS/JS API、明确
自动生命周期、可选体积模式及构建／诊断／reload，不是独占调用技巧。

### 18.36.4 本包实施完成边界

共享栈框架隔离已进入两份 Windows speed DLL，限定正确性、Object
两种 ownership 的实际 frame／原错误实参入口、原完整非计时序列及
来源审计通过，精确 SHA／bytes／失败／限度只维护于 Windows 状态
93.70。原 primitive trial 错误优先级逐字保留；首测试期待错误与
机器码短锚／内联／文件名冲突的失败均留存，不以改 Runtime 救断言。
compact 实际产物、全表动态行为、完整阶段和净性能尚未由本包闭合。
不把栈预留减少当总减时，不继承旧 DLL 正式结果；后续正式须新单次
授权，不能依据本节实现通过就宣布场景追平、商业完成或同步冻结端。

### 18.36.5 正式验证后的解释边界

用户随后明确授权的一次原合同 Windows speed 测试及完整离线来源／
报告重建已经完成，当前 release 的实际成绩与证据仅维护于 Windows
状态 93.71。整体预算仍未通过；本包没有证明覆盖对象／场景主差距。
实际大栈及探测步骤删除的源码／机器码事实仍成立，但不能据此声称
占据了主要耗时、净提速已确定或下一次微调就能追平。

两批独立观测中未改变的参照同样变化，不把比值恶化直接归因于本包，
也不把己方小幅绝对变化当作受控优化收益。不给 GC、分页、降频或
代码布局分配未经测量的份额。保持现有安全合同，不自动回退整个
工作树、取消回收或扩 pin 工作集救成绩。后续只读审查须回到完整
对象事务的双方步骤账本；没有新成本／安全证明前不叠加 Runtime
补丁、不把尚未确认的路线写成根因。本次正式授权已消耗。

## 18.37 完整对象事务的源证据账本与成本归属门（2026-10-13，只读审查）

**范围：** 对齐实际共同 Host 消费的 GodotJS 与当前 Runtime／SDK，不
修改实现或重跑正式测试。精确输入、既有非计时计数与封印只维护于
Windows 状态 93.72。不同步骤的存在不等于各自纳秒，也不直接解释
正式 scene 的全部差距。本节不是另一套 lifecycle／identity 方案。

### 18.37.1 实际事务与双方取舍

| 阶段 | GodotJS 实际路线 | JsBradge 当前路线 | 能成立的判断 |
| --- | --- | --- | --- |
| 构造 | native class callback→ClassDB→ObjectDB／Global→instance binding | generated TS constructor→缓存的 native constructor→record reservation→Host construct_attached→identity／Global／newborn journal | SDK 多一段接线；不是多建 JS wrapper，也不是 namespace fallback 线性查找 |
| 挂摘 | Object internal-field／ObjectDB membership→实参数量 Variant→MethodBind::call | required-Object snapshot／generation／record proof→固定载体／Host ptrcall→callback-local 后置证明 | 通用固定载体及更强准入是差异；当前独立 Node query 不在这条热路径 |
| 对象返回 | MethodBind::call→Variant→pointer map／Global | 固定 native signature→当前 lease/pin 路由→外部 pointer map／generation→Global | identity 路线不能另造；命中场景不能拿首次物化成本替代 |
| 同步 callback | 预建 Callable 执行→V8 Function | 预建 Callable 执行→V8 Function／已有 turn 边界 | 本负载不创建 typed JS-function 连接缓存，不能算那套事务的成本 |
| 显式销毁 | wrapper pointer membership→Object.callp(free)→native binding free→ObjectDB removal／Global Reset | token／ownership proof→Host destroy→同步 tombstone／identity revoke／native-free confirmation→Global／journal 清理→generation／recycle | native→JS、cancel_free、旧 wrapper、ABA、关闭与自动回收合同不能直接删掉 |

GodotJS 非 Ref Object 初始化 external_rc=1；JsBradge 保留现有孤儿 Node
自动回收与严格 runtime/generation。GodotJS Object 参数转换的所读
分支以 pointer membership 判断存活，未比较旧 this 与当前 Global
身份；这不等于本轮动态复现了竞品缺陷。不能先把双方更强／更弱合同
视为等价，再以照抄较短实现消除差距。其 ObjectDB 有条件 RWLock，
不称为裸指针无校验或天然无锁方案。

### 18.37.2 已排除的解释

正常构造命中 bridge 的原生构造器 Map，直接 new 注册函数；
find_constructor_data 的线性扫描只在 namespace fallback 等路由，
不能据其源码存在便给 scene 算成本。derived TS constructor 在
directNativeObjectInstances 分支、super 前返回实际对象；不推断额外
JS wrapper 分配。地址归属是页范围二分与对齐，不是扫描全部对象。

既有完整 25 场景序列的 40 个 scene body 都是：新建／复用／销毁
20,480 record，首次 record 分配增量 0；identity 命中 20,736、miss 0。
newborn journal enqueue／cancel 各 20,480，独立 Node query、状态
transition、journal fallback／pressure 及 native-destroy queue 增量
均为 0。由源码及该路径证据，不能再将每次挂摘强弱切换、队列堆积、
逐 free 全局 signal 扫描或新 record 页分配当作本负载根因。
typed signal cache insert／erase 均 0，实际使用预建 Callable。
这些是 probes 的既有路径证据，不是新 release 独占耗时或正式 GC 证据。

### 18.37.3 同步步骤的证明与不实施边界

当前 lease 的两 acquire 有 owner 门；holder 只有四处 optional 和
一处直接栈对象，不复制，不通过当前调用点转移。生产动态计数写入
是两 acquire、release、owner 回收 reset 和关闭清零。三个当前 DLL
helper 都确有 lock cmpxchg；这是具体同步步骤，不是 C++ 语法推测。
外线程 native-free／Ref producer 的所读实现不写这个 lease 计数，
其原子失效／队列协议另行保留。release helper 本身没有前置 owner
拒绝，不能把受信 caller 的观察扩成任意外部调用的安全承诺。

owner-writer 条件下不用多写者 CAS 的可能性只列入机会账本，本轮不
实施：required-Object 挂摘入口根本没有 V8InvocationLease holder，
pin fallback 数不等于 lease 或 CAS 动态次数，也不能等于时间。
没有独占成本证明前，不将其升格为解决主要差距的新包。

若将来准入该减法，删除对象只能是共享 owner 计数的 CAS 重试／locked
RMW，不删 lease、溢出／失败 unwind、最后存活／generation 检查或
回收门；保留原 atomic 字段／record／Host ABI，无新缓存。必须先
锁住所有合法写入与同步重入、非 owner 入口合同、关闭／GC／ABA
边界，再按原实际 DLL 回归证明，而不是放宽测试的 CAS 字符串门。
当前未给这项实现授权，也没有把尚未证明的外部调用安全写成结论。

**五维／Amdahl：** 性能的潜在删除只是这套计数更新，独占 f 未知，
不能覆盖未使用 lease 的挂摘、构造或 free。现阶段包体／内存均零
改动；未来 exact bytes 须核验，不新增按方法实例或状态缓存。
Windows V8 是唯一活动实现；Android V8 只能条件复用 owner-writer
原则、仍冻结；微信／抖音 WASM 不执行该 V8 callback，不能继承
收益或强加 speed 包体。维护成本是 writer／caller 闭包和重入证明，
不是新的引擎状态监听器。S=1/(1−f×r+h)，f/r/h 没有独占测量；
不以 CAS 数、旧 CPU inclusive 栈或两批 ratio 推上限。参照补齐后
仍须由 TS API、构建／诊断、reload、自动回收与体积选择兑现价值。

### 18.37.4 下一步成本证据门

93.60 的完整事务 CPU 栈属于旧 DLL，已确认的第二次载体初始化已删；
不复活旧缺陷，不把其 self 样本或隔离环境 pin 占用转移为当前 f。
下一项应是当前 release 与 GodotJS 的完整 scene／create-free 双边
非正式 CPU 调用栈与来源核对，而不是另一轮正式 benchmark 或 CAS
小补丁。沿现有诊断工具保持原完整函数、操作量、结果／identity／
信号门；不以单 API 计时、受控替身或调整 pin 容量救数字。
需确认当前 pin／journal 形状与正式序列差异，保留 self／inclusive、
unknown／JIT／ICF 和 lost-event 限度；CPU 样本不相除成速度比，
不能将 callback inclusive 内的共同引擎工作全部算成绑定开销。

这一步才负责区分构造、调用准入、共同引擎工作与销毁的成本分布。
只有源步骤、实际路径及当前成本证据相互支持，才提出下一整包减法；
若采集不足，保留具体缺项，不猜主因。本轮没有执行该诊断，未来
执行须明确绑定范围，不从本只读审查自动推导新的正式测试权限。

### 18.37.5 当前完整事务 CPU 证据后的工程判断（2026-10-13）

上述四进程授权范围已经执行；产物、源、采集、缺栈和详细数字只维护
于唯一 Windows 状态 93.73。没有修改 Runtime／Host／SDK，也没有
新的正式成绩。隔离加 MAP 的重链接已证明当前 DLL 完整 .text／.pdata
一致，原 DLL 未替换；不把旧映射或旧 CPU 成本继承到当前版本。

**实测／源码核验：** 当前对象地址归属、callback 槽 membership、
receiver/generation／pin 准入、固定 Object 载体初始化及后置存活
证明都有直接 self IP 样本和调用者证据。GodotJS 仍承担自身对象表
锁、Variant 转换、V8 查找和共同引擎工作。不能把双方 callback 的
inclusive 样本相减作为胶水成本，也不能把 ICF 的首个 HashMap 类型
名当成实际业务容器。完整事务出现这些步骤已经不是未验证猜想；
它们各自可删的份额、全部正式差距归属仍未验证。

**由实测推导（本隔离窗口限定）：** lease acquire/release helper 的
self 足迹很小，第一份 Object 固定载体也只占小份额。仅改 CAS 或
再缩一点局部载体，现有证据不支持它能解决主要 scene 问题，故不
进入这样的下一补丁。已修的第二次载体初始化不复活。不将若干有限
self 份额拼成已证明可删除的大成本；正式序列的 pin/JIT 历史并未
由这个独立事务控制器复现。

**下一工作单元：** 继续对共享对象调用准入的整个闭包做源与实际
调用者核对，而非逐 API 特调：callback 私有元数据资格、第一次
地址归属、record/pin 准入、native 调用、重入后的最终存活证明须
作为一个整体列出。只有证明属于同一无用户代码／无可回收边界的
重复资格，才允许设计 callback-local 的一次性证明传递。不同
getter／native→JS／session／回收边界上的 generation、原子失效
和最后检查不因源码看起来相似而合并。没有增加永久缓存、第四种
identity、observer 或 per-thunk PIC，也不更改 Host 协议。

当前没有批准或实施新减法。新设计仍须先回答删除的完整步骤、一般
适用性、owner／ABA／回收证明、包体／四平台／维护成本与参照补齐
后的产品价值。Amdahl 中 f 必须绑定可删步骤及同一有效负载：这次
CPU self 足迹不是完整正式 f，也不是正确性步骤可删的许可。Windows
只做来源与成本诊断；Android、微信、抖音继续冻结，不转移 CPU 比例
或提前构建。若源闭包没有足够规模的安全减法，就如实记录，不因
追平目标而放宽安全合同或把小补丁包装成整体解决方案。

## 18.38 共享对象准入的 callback-local 证明复用包（2026-10-13，实施前设计记录）

**定位：** 这是现有 Runtime 的共享控制流减法，不是第四种 identity、
新的生命周期协议或迁移 GodotJS。实施前源码闭包由 Windows
状态 93.74 维护，限定实施身份见 93.75、其独立正式验证见 93.76；
18.37 的 CPU 证据不能给
本包预支性能成绩。本节
保留实施前的删除对象、安全与成本模型；实际实施、限定 caller 闭包、
新 DLL／验证与成本只见唯一状态 93.75，不把设计当作已覆盖全部入口。
默认 compact
不变，只在现有可选 speed 模式实施；不增加生成方法／API 白名单。

### 18.38.1 已确认的问题与双方路线差异

**实测（源码核验）：** 我方 pin 探测先做 record 地址归属；pin miss
后，full／pair resolver 又证明同一地址。完成准入后调用通用 pin
发布入口，那里再次做地址归属。后处理也存在未消费已有地址证明
而重新查范围的路线。它们并非同一次“存活校验”的全部组成：地址
证明可在限定生命周期内复用，generation／失效／class／所有权则
必须遵守各自动态边界。公共参数快照仅复制指针和 generation，
不算完成第一次地址证明，不能在其后直接解引用 record。

私有 callback Data 在注册时由 make_v8_callback_data 产生，成为
FunctionTemplate／Function 或 accessor 的 Data；93.74 基线的普通 Object
方法与构造仍经公共 membership 集合。已有 trusted slot helper
省掉该集合查找，但保留 owner、isolate、kind／role、tombstone、
epoch、payload 检查。对自己注册的 Data 可复用出生资格；它不让
args.This() 或 Object 实参变可信。任意值解码／C++ 非受信入口仍
保留公共集合查找；不得把通用 decode 函数全局改成 trusted。

GodotJS 的普通方法走 raw MethodBind Data、对象表 membership、
supplied argc 个 Variant 和 MethodBind::call。它没有我方这一套
pin 探测／fallback／发布链。我方选择不同路线，是为了现有自动
回收、runtime/generation、native-free 失效与严格旧 wrapper 合同，
而不是因为这些重复操作更快；重复证明属于控制流整合不充分。
GodotJS 也有对象表锁、转换与引擎工作，不能将其整段 inclusive 当
胶水基线，或将其较短的存活合同视为我方可直接删保护的许可。
当前 Typed Host raw ptrcall 只核对 handle／static receiver 条件
并进入 MethodBind::ptrcall，不逐参数执行另一次完整类型验证。

### 18.38.2 三类完整步骤减法与限定接线

1. **注册 Data 的重复 membership 操作。** 对自己注册的实际 V8
   Data 接入已有 trusted 字段检查，保留原形状、角色、epoch、
   tombstone 和 getter 后 plan 复核。普通 Object 方法、构造与
   其他同源 callback 按数据来源资格接线，不按方法名特调。
2. **pin／fallback／发布之间重复的 record 范围查找。** 首次未受信
   token 仍完整证明地址。pin 探测需区分“地址已证明但 pin 不可用”
   与“地址尚未证明”；只把前者的地址资格传给原 full／pair 路线。
   成功准入后，pin 发布消费本次地址资格，不重做同一查找。
3. **后处理重复的地址查找。** 仅对原 caller 已完整准入、且 token
   原封不动的 receiver／Object 参数复用 record 页地址资格。保持
   owner／session、原 captured generation、atomic native_destroyed、
   active／形状、journal／fused query 及旧 fallback 的动态语义。
   未取得证明或 token 来源改变的入口仍走原公共路线。

实现优先保留原 pin 探测、部分成功、发布与 fallback 顺序，不把它们
重写为提前统一所有字段的“新 validator”。现有 pin 与 full 路线
的前置条件并不完全相同；不能因字段相似便改变其接受域、错误优先
级或失败时的根／pin 副作用。原 pair 的同页范围复用保留，不能以
逐参数新 walk 取代而在同页负载增加成本。原 argument_pin_attempt_mask
仍只管尝试调度，不升级为地址、存活或 pin 证明。

地址资格只属于当前 callback 的原 snapshot／arena／epoch。可用
独立局部位标记绑定原 token 索引，逻辑存储上界一个 uint32_t；16
个参数加 receiver 仍在 32 位内，必须 static_assert 边界。这个位
不能表示 generation 仍相同，也不能存入 record、TLS、JS 堆或下一
次调用。token 重新快照／转换重入时，重新建立相应资格，不让旧位
套到新 token。不要持有 RecordAddressRange* 或 vector iterator：
页扩容可能移动范围索引，只有独立页中的 record 地址保持不变。

**pair 成本补正：** 位标志不能告诉 resolver 第一次命中的页范围。
若跳过 first 的查找后又独立查 second，就丢掉了原同页复用。需要
复用 first 范围时，只保存本次 receiver 页范围的 POD 值副本，而
非索引地址：当前 x64 的 start／end／slot_count 逻辑共 24 bytes。
资格位加该可选副本的逻辑容量上界 28 bytes，实际 ABI 对齐／栈
仍未知；不能说整包只增加 4 bytes。该副本只证明分配页边界，不
含 Object 状态或 identity，不跨 callback／token 变化使用。

### 18.38.3 线程、ABA、GC／关闭证明

**实测（源码核验）：** RecordPage 是独立 unique_ptr 数组，活动
代码只增加页，不在回收单个 record 时释放页。Runtime 拒绝拆除
bindings／销毁 entered isolate，arena 在 Isolate Dispose 之后才
销毁。因此同一合法 callback 中已经证明的 record 页地址可复用；
这不是 native Object 生命周期的保证。record 可以被同步回调失效
或在安全点推进 generation 后复用，所有原 captured generation
与 native_destroyed acquire 检查仍保留。不能用 address_checked
来跳过它们，更不能依据 native 指针地址相同接受新对象。

getter、native→JS、Ref／Callable 释放、Host 调用及 pin cleanup 的
潜在回收均列为动态边界；不跨这些边界保留“仍存活／字段不变”结论。
其中 pin cleanup 能调用回收 gate，不能当成完全无副作用的 setter。
本包不移动它、不增加容量、不删除排队标志、lease 或最后回收门。
native-free producer 的失效、撤索引和队列写入不改；owner 仍是唯一
record 回收方。地址证明不持有额外 Global／Ref，也不提前弱化孤儿。

callback slot 是独立堆分配，发布失败时不会产生 Function Data；
已发布 slot 存储保留到 isolate 关闭。teardown 先墓碑化／清 payload，
旧函数依旧靠 epoch／tombstone 拒绝；trusted 不等于永生 payload。
此处仅证明当前受信 caller 闭包，不承诺任意第三方绕过 Runtime
直接删除 arena 或任意并发 memdelete 的新安全合同。

### 18.38.4 五维成本及 Amdahl

- **性能：** 删除集合 membership 与重复范围查找，不删 Object
  类型转换、原生事务、第一份固定载体、必需的最终检查。局部位设置、
  分支／proof 匹配与布局是新增 h；净收益未验证。当前 CPU 的
  owns_record_address 和 callback-slot 整个 self 足迹都不是本包
  可删 f：前者含必需首次证明，后者含仍保留的字段检查，full／pair
  的内联范围操作又可能落在别的符号内。不得直接相加后承诺收益。
- **包体／内存：** 无新常驻索引、record 字段、JS 模块、Global 或
  每方法 metadata；不改 thunk／Host ABI。局部位标志 4 bytes；若
  保留 pair 页范围值副本，逻辑总上界 28 bytes，不是实测栈增量。
  只新增少数共享 helper／profile 分路，不能每个
  thunk 复制验证器；真实 DLL／机器码净字节仍须在实施后核对。
- **平台：** Windows V8 是唯一实施与验证对象，speed 可选、compact
  保留原路线。Android V8 将来可条件复用同一公开 API 与 owner／页
  生命周期证明，当前不构建。微信／抖音 JS/WASM 不执行这套 native
  V8 callback，不继承收益或增加包体；其 backend 必须另做来源／
  回收证明，当前冻结。不是四个平台都已经成立的性能承诺。
- **维护：** 维护共享 proof 生产／消费、Data 注册闭包与分阶段测试，
  不增加四套缓存或新 Host 协议。新增 caller 必须明确取得地址资格，
  未审计 caller 默认原安全路线；原始公共错误路径和断言不能删。
- **正确性：** 优先核对输出、错误顺序、partial pin／满容量、重入
  后旧 token、旧 callback、跨 arena、页面扩容与 teardown，而不是
  只比较调用成功次数。方案接受域不扩大，原自动回收／identity 保留。

S=1/(1−f×r+h)，理想上限 1/(1−f)。本包可删 f、r 和新增 h 尚未在
同一有效负载确认，没有追平或领先的性能结论。原正式失败预算不
放宽；不能拿隔离 CPU 清单、跨批 ratio 或步骤次数填入公式。
参照实现也可复用局部资格；产品价值仍由 TS API／构建、诊断、
reload、自动回收与可选体积兑现，不把通用校验减法当竞争壁垒。

### 18.38.5 单包验证与退出条件

先将旧生产控制流作为 oracle，覆盖正常、无 pin、有效 pin、partial
pin、64-live overflow、同页／跨页、外国 arena、null／越界／未对齐
地址、旧 epoch／generation、native_destroyed、namespace 形状及
getter 重入。静态破坏变异必须拒绝未证明地址就消费标志、token
变化后复用旧位、跳过 generation、清掉原 partial pin 语义或改为
静态／TLS 状态。受控差分只证明局部分支，不冒充真实 GC 或 ABA。

真实 DLL 仍执行原 speed 正确性、arena／Ref-GC／session/reload 和
原非计时完整序列；新计数仅编入 probes、release 擦除。核对实际
调用次数、第一次 membership 必须保留、重复步骤确实消失、退出
零残留及机器码／包体，再单独申请正式性能测试。不因为真实复杂
负载的计数不同而改 workload、pin 容量或挑子样本。任一接受域／
错误顺序／回收断言改变即停止此包；步骤删除通过而预算仍失败，
只说明本包不足，不以收益猜测接续零碎补丁。

## 18.39 wrapper 发布链的地址资格贯通（2026-10-13，实施前设计）

本节保留实施前成本／安全模型。实际实施与限定正确性见唯一状态
93.77，独立正式验证及完成边界见93.78。删除重复步骤已经确认，
本包仍未解决性能目标；停止扩大此包，不以次数或跨批比值预支净
收益。下一宏观实施包须重新满足完整成本解释门，不更换生命周期
合同或把当前失败宣称为整个通用架构不可能；不重跑、补样或降预算。

**实测（源码核验）：** 当前构造的成功发布链为
`construct_typed_object → bind_v8_typed_object_receiver → write token →
watch_v8_typed_object → bind_wrapper → keep_wrapper_strong →
retain_new_js_owned_node_for_js_turn`。 detached JS-created Node 的这条
链在 constructor receiver 检查、Global 绑定、强弱引用判断和 newborn
journal 准入分别执行一次 record 页范围查询。四次查的是同一 arena
中的同一个 record；后三次并不提供新的分配地址信息。18.38 的证明
尚未接入这条发布链。普通返回物化也经过同一个 watch helper。

实际共同 Host 消费的 GodotJS 在 `ObjectTemplate::constructor` 创建
Object 后，通过 `bind_godot_object → bind_pointer` 绑定其对象表和
Global；没有我方上述四层页范围验证。双方的 identity、原生创建、
Global 和引擎通知仍是必需工作。我方额外的 newborn journal 是现有
自动回收合同的组成，不能为缩短这条链直接删除。

### 18.39.1 完整步骤减法与通用范围

仅在可选 speed 模式贯通既有 `V8TypedCallbackAddressProof`：构造
receiver 的首次 membership 产生局部资格，同一个 record 原封不动
进入 watch，bind／keep／retain 消费这份资格。非构造物化的 watch
建立自己的一份局部资格，仍在 bind 首次证明地址。每个不带资格的
arena 公共入口保留原范围查询；rollback 使用原入口重新验证，不
消费成功分支的资格。没有“新创建所以永远安全”的无验证捷径。

删除的是成功 detached Node 发布中的三个重复完整范围查询，而不
是 active、Global 空值、Ref 通知序列、ownership、generation、
native_destroyed、owner、journal 压力／满容量或 Weak 语义检查。
不按 Node3D、方法名或 benchmark 场景分路，所有原 watch 使用者
共享同一实现；不新增生成 thunk、Host ABI 或 identity 缓存。

**由源码推导：** 原 scene body 创建40×512=20,480个 Node；若均
通过这条四次查询成功链，其三次重复查询共有61,440次。这是控制流
预测，尚未用新 DLL 计数核对，不是纳秒成本或净提速结论。journal
满容量仍要走原失败回退，其他所有权类型的实际经过次数不同。

### 18.39.2 安全和五维成本

- **线程／ABA／回收：** 资格只证明同一 callback 内已分配页地址，
  不承诺 Object 或字段仍存活。独立 record 页不在 callback 内释放；
  不持有范围 vector 的 iterator。最初 Host 构造完成后才建立资格。
  watch 内 token／Global 的 V8 操作不执行用户 getter；native-free
  acquire、原 active／finalization、Ref publication 和 journal 压力
  检查保持原序。压力 Host query 不把旧存活结论传给下一步。本包不
  搬动回收 gate、native-free producer、pin 或失效顺序，不扩大既有
  任意并发 memdelete 的安全承诺。记录指针／arena 不得中途更换。
- **性能：** 一次首次查询加局部位复用代替四次范围 walk；新增 proof
  分支、局部初始化及 ABI 参数是 h。带默认无资格参数的共享入口
  仍有新增 null 分支／传参，不能说未审计 caller 的机器码零变化；
  它们只保证原 membership 与动态语义保留。首次查询不可删；现有93.73旧
  DLL 的 CPU self并非本包可删 f，93.76跨批差值亦不能给本包归因。
- **包体／内存：** 复用现有32-byte局部 proof；构造和 watch 共用
  时不再增加第二份有效 ledger，不增加 record／常驻索引／Global。
  真正栈帧、helper机器码和两DLL净字节在实施后核对，未预支零增长。
- **平台：** Windows V8 speed实施；compact保留原查询与root语义。
  Android V8以后须独立验证页／owner合同，当前不构建。微信、抖音
  JS/WASM不执行native V8 callback，不继承收益或包体，当前冻结。
- **维护／正确性：** 扩展原共享 proof 的生产消费闭包，不新增第二
  生命周期方案。保持原函数动态判断／副作用逐项等价；旧公共 caller
  的默认无资格路线不可改变。新增源变异和旧生产分支差分；真实
  DLL继续原arena、GC／session／reload、销毁与完整非计时序列。

### 18.39.3 上限、价值及验证边界

Amdahl仍是 `S=1/(1−f×r+h)`，理想上限 `1/(1−f)`；当前没有本包
可删 f 的有效测量，不能承诺本包填平scene剩余20.8%或通用领先。
这是确定重复步骤的消除，不是确定的耗时归因；实施后步骤／字节
成立也不能写成已提速。参照实现若补齐该减法，产品价值仍在TS API、
构建诊断、reload、自动回收及可选体积，而非重复校验的局部优化。

先保存当前3e产物和旧生产wrapper发布函数作为oracle，再执行源
变异、compact/speed受控差分及原真实正确性。错误优先级、首次
membership、root／journal或rollback任何改变即拒绝；不改负载、
预算和pin64上限。正式benchmark／新CPU采集须另获单次授权；没有
授权不采样，不继承93.76到新DLL。动态实施事实只写唯一状态文档。

## 18.40 共享原生值入口的私有元数据一次初始化（2026-10-14，实施前限定设计）

本节只处理已经由源码、当前DLL及原CPU调用点共同证明的重复初始化。
实际证据与未完成边界见唯一Windows状态93.85；本节不是新的生命周期／
identity架构，也不宣称解释了整个scene差距。本节为实施前锁定的设计，
实际实施与限定验证只见唯一Windows状态93.86。这个局部范围不单独触发正式benchmark；不以“找到
真实冗余”替代主要成本规模的证明，不回到每改一处就正式跑分的路线。

### 18.40.1 问题在哪里，为什么与参照实现不同

**源码核验：** container的array_get、generic get、entries、duplicate、
snapshot先用callback_state(args.Data())取得输出物化所需state，又通过
require_receiver／require_typed_receiver传入args.Data()，由callback_registry
再次callback_state。两个helper接口没有传递第一次解析结果，因而相同
私有Data被读取、判别External、提取指针两遍。它们不处于两个不同的
用户代码／native重入阶段；重复本身不是registry／生命周期安全所必需。

factory与dispose callback另有同类表达式：先args.Data()->IsExternal()，
成功分支再args.Data().As<External>()->Value()。这里重复的是Data读取，
不是两次类型判别。错误Data分支本来只有一次读取，不写成所有分支都减半。

所用V8版本的FunctionCallbackInfo::Data不是一个纯成员取值表达式，而会
调用GetFunctionTemplateData；[官方头文件](https://raw.githubusercontent.com/v8/v8/13.6.233.17/include/v8-function-callback.h)
和[官方实现](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/api/api.cc)
均可核对。所读合法实现从Api target取得callback_data并形成Local，不
执行用户getter。当前DLL确有两组独立call，不依赖“优化器应该合并”的猜想。

GodotJS的对应VariantBind入口用method index取得方法信息，读取Data后
验证公共receiver，再转换参数／调用builtin；普通Object方法使用私有
MethodBind。它们在本次实际release路径没有上述为输出state和receiver
registry各解一次相同Data的组合。这是初始化接口组合的差别，不是选择
Engine Object Host／generation路线必然付出的代价，也不需要迁移GodotJS。

### 18.40.2 完整步骤减法与通用范围

只归一同一个callback、首次可能执行用户代码之前的私有Data初始化：

1. container首次准入共享state／registry解析结果，receiver helper可将
   已解析state交回调用者，不要求调用者先独立再解析一遍。接口可用
   局部结果或out-state实现，不新增常驻对象、TLS、per-thunk缓存或表。
2. 五类入口合法成功路径由两组Data读取／External判别／Value提取变一组；
   registry可用性、公共wrapper、runtime／active／type和原错误顺序仍保留。
3. factory／dispose在本次callback局部保存一次Local Data，类型判别和
   Value提取使用这个Local。合法External分支的两次Data读取变一次；
   非External错误分支仍保留原判别及拒绝行为，不直接盲转External。
4. 所有Array／Dictionary／PackedArray及其泛型共享入口按协议归一，
   不按benchmark方法名、key、场景或迭代次数选择。没有重复解析的入口
   不因本包被强迫增加一套上下文、参数转换或第二份carrier。

**不能并入的工作：** is_v8_native_variant_wrapper读公共receiver field1的
IsExternal、release token的marker／state／release-id验证、getter后
重新验证、显式receiver选择和范围复查都不是上述私有Data重复。即使
V8允许Persistent／Local句柄比较，也不据此把公共brand协议换成另一个
未经证明的快分支。本包不更换wrapper布局、标记值、arena或回收协议。

### 18.40.3 owner、重入、ABA与回收证明

私有Data来自本isolate的FunctionTemplate注册，首次两次读取之间没有
用户getter、参数转换或Host调用。callback_state只判别／解External，
registry helper只读取原state中的registry并保持原错误处理。因此这里只
合并同一初始化段的重复观察；不将state来源资格当record存活证明。

局部结果不超出callback；不增加Global、强根、weak callback或释放责任。
原state的创建／销毁仍由Runtime owner流程管理，不允许外线程使用V8
句柄。本包不扩大已有的任意并发dispose安全承诺，不改record generation、
release-id、回收认领、pin、native-free producer或关闭先后次序。

不能把首次registry／record指针跨输入getter作为有效证明复用。原
validate_container_receiver_after_input及所有转换后的wrapper／record
核对仍在原位置，后参数失效、dispose/reuse、reload、异常短路的原
合同不变。factory active检查、foreign-registry、bad Data、disposed
receiver和错误优先级必须用旧生产分支作oracle，不靠改测试放行。

### 18.40.4 五维成本、上限及产品价值

- **性能：** 可删除的对象是上述完整重复读取／解码，不是整段V8 API、
  所有IsExternal或receiver验证。新增h包括局部结果传递、可能的out
  参数／分支、内联与代码布局；编译后须核对，不能预支净收益。
- **包体：** 不增加生成API、缓存或常驻payload。若用state／registry
  两指针局部结果，Win64有效载荷为16字节，但不代表真实栈帧只增16
  字节或一定增长。新增代码仅可放可选speed；compact保留原路径。
  真实链接DLL、实际栈与helper是否内联后核对，不写未经验证的零字节。
- **平台：** Windows V8是唯一实施验证平台；Android V8只在以后满足
  同一Data／owner合同后移植，继续冻结。微信／抖音JS-WASM入口不
  执行本native V8 callback，不继承收益、代码体积或指针布局，继续冻结。
- **维护：** 仍一套receiver／转换／回收合同，只在共享入口传递已解析
  元数据；不新增第二套容器业务或专用API表。原generic helper与未
  审计caller保留安全fallback，禁止把首次解析传播成跨重入缓存。
- **正确性：** bad Data、foreign state、wrong receiver、disposed／复用、
  typed容器、getter异常与后置校验均按原结果和顺序验证；无Host／GC
  修改，不关闭自动回收。受控差分不冒充真实V8、并发或GC证明。

令f_d为真正重复初始化在同一有效负载中的独占成本比例，r为实际删除
比例，h为新增成本，则S=1/(1−f_d×r+h)，理想上限1/(1−f_d)。目前
f_d、r的时间比例和h未测；“两组变一组”只说明步骤，不是整个入口
提速50%。不能把GetFunctionTemplateData全部self或第二call-site的
样本数直接代为f_d，也不能用data的局部机会填scene预算。

本包不是追平的主要性能方案，不能承诺其消除37%缺口。参照实现若
补齐相同元数据一次初始化，产品价值仍应来自完整TS API、构建／诊断、
可靠reload、自动生命周期及可选包体，而不是声称这项去重不可复制。

### 18.40.5 后续实施准入，不新增正式测试入口

先保留旧生产函数及现有产物／provenance，以受控差分锁住合法／非法
Data、registry错误优先级及原初始化顺序；检查全部生产caller，而非
只修负载中的get。实现后核对当前DLL中重复Data call确实消失，公共
brand及getter后的验证仍存在，报告两模式与真实包体／栈成本。原
speed正确性、容器／getter交错、session／GC／reload和完整非计时
序列不得删减或替换。验证不是吞吐，不继承旧正式成绩到新DLL。

只有把主要剩余差距的成本依据和一个可验收实现包一起准备好，才
按原规则请求下一次正式性能授权；不为这项局部去重单开正式测试。
不重采同一DLL、补样、改负载／预算或以单API计时制造实施理由。

## 18.41 对象准入与turn-pin保活分责（2026-10-14，实施前设计）

### 18.41.1 确定的结构问题与本包边界

**源码核验：** 当前pin-first路线并非一次轻量pin标志探测。
`resolve_pinned_record_after_callback_validation`先检查上下文、地址，
再经`receiver_turn_pin_valid`检查tuple／活性，最后检查registry／
owner／namespace形状并填充完整view。pin miss后，full／pair resolver
再执行准入。固定signature还在参数转换前探测pin，转换后再次校验
或full fallback。18.38已经复用了地址查找，但未删除这套推测准入。

**由源码推导（待差分与实际产物验证）：** 将“对象能否进入本次调用”
交给现有canonical full／pair resolver；在该resolver刚刚成功、没有
用户代码／Host／回收介入的位置，同时读出旧turn-pin是否匹配。
pin仍承担现有保活／回收阻挡，不再先充当另一套对象准入器。本包
不是取消pin、扩容量、统一receiver与实参完成合同，也不改Host。

这不是完整性能根因或追平保证。已存在的原生CPU足迹支持审查这条
重复边界，不给新包预支独占耗时。实施按一个共享准入包完成，不给
每个helper或API各开一轮正式测试。

### 18.41.2 删除的完整阶段与保持的执行顺序

1. **固定signature：** 保留receiver／所有Object token的原始快照、
   参数观察顺序与getter后私有计划复核；删除转换前的推测pin准入。
   在转换后，由既有after-callback full resolver执行一次准入并返回
   pin disposition。已有pin走原保活路径；无pin仍在原位置持有lease、
   尝试发布pin。prepare、native、返回物化及原分角色完成路径不改。
2. **恰好一个required Object实参：** 在无getter的既有精确形状中，
   使用原pair resolver一次完成receiver／argument地址和字段准入，
   保留同页查找复用，并同时返回两者原pin disposition。删除先尝试
   receiver／argument pin resolver、再full fallback的整段推测路线。
   若receiver原已pinned、argument未pinned，仍在原class检查之前进行
   第一次argument pin，并记录原attempt mask；class失败时的原副作用
   也保留。其余receiver／argument尾段发布顺序、失败／错误及native
   完成保持。多Object实参继续原partial-pin／full fallback路线，
   不以提前全量准入改变其部分成功副作用。

覆盖按生成形状及共享callback选择，不按Node、方法名、API ID或
benchmark分支；可选speed使用，compact原控制流不变。primitive
试探、数字ID、legacy、static、销毁及未审计入口不借用该准入结果。

### 18.41.3 资格与安全证明义务

pin disposition只在canonical resolver内部、字段校验成功后计算，
不增加record／TLS／JS堆字段或跨callback缓存。它只读取当前turn是否
活动、原queued／pin epoch／pin generation及finalization状态；
arena／registry／地址／active／captured tuple／native_destroyed／
namespace形状仍由同一次原full resolver证明。不得在字段校验前解引
candidate，不把pin bool用作Object类型或调用后存活资格。

owner是pin链、finalization及generation的原写入者；外线程native-free
仍写原atomic失效和队列，Host及回收协议不改。此处从full字段成功到
计算disposition没有JS、Host、Global操作或回收。保留原acquire失效
读取，不声称解决任意并发memdelete；沿用既有合法线程使用合同。
getter重入后仍重验原私有slot／计划／epoch，并用原captured generation
重新full准入。native之后仍执行原pin／lease／resolver及journal／
fused／refresh，receiver与实参的不同接受域不合并。

单Object pair的pin信息仅说明刚完成准入时原pin是否匹配。首次pin
发布可触发容量清理，故不把准入结果用于跳过该发布、其动态检查或
后处理；不跨该回收边界合并更多步骤。多Object partial分支不改。
record页寿命、ABA失效、队列、identity map、孤儿自动回收、Ref、关闭
及旧callback墓碑全部保留。不得将本包退化为“active就够了”。

### 18.41.4 五维、Amdahl与参照补齐后的价值

- **性能：** 删除整次推测准入及其miss分路，而不是再删一个范围查找。
  pin-hit路径必须消费full准入刚证明的字段，只读pin专属条件，不能
  full之后再调用完整`receiver_turn_pin_valid`造成双重tuple校验。
  新增的是局部disposition输出及形状分支；净收益未验证。
- **包体／内存：** 仅少数共享helper／分支及最多两个局部bool，不增加
  每方法thunk、表、永久根、缓存或record大小。实际ABI参数／栈和DLL
  净字节必须核对；不把逻辑bool容量称机器栈增量。speed为既有可选
  模式，不向compact或小游戏强加包体。
- **平台：** Windows V8唯一实施。Android V8只在同等owner／callback
  ／页寿命合同下可讨论复用，当前冻结；微信／抖音WASM不执行这套
  native V8准入，不继承收益或代码，仍冻结。Apple／JSC／Node不在本包。
- **维护／正确性：** 保留一套canonical full字段判断；只在其成功出口
  产生局部pin状态，不新增另一套validator。维护代价是两类caller的
  阶段／错误顺序、单Object首次pin位置和多Object旧fallback闭包。

若可删推测阶段在同一有效负载的独占比例为f、实际删去比例为r、
新增开销为h，则S=1/(1−f×r+h)，理想上限1/(1−f)。f／r的时间比例及h
目前未测，不以pin miss次数、函数self或旧正式ratio差额填公式。
本包不能承诺单独消除scene约37%差距，更不能复活通用稳定领先20%。
GodotJS也可采用同类分责；可持续价值仍由TS API、构建／诊断／reload、
自动生命周期和可选包体兑现，不把调用技巧写成壁垒。

### 18.41.5 同包验证与退出

保存本包前真实生产片段及来源，先以原控制流为oracle做非计时差分：
无pin／双方pin／单方pin、64满容量、部分失败、namespace／class错误、
空／越界／未对齐／外国地址、旧epoch／generation、native失效、异常／
getter重入、多Object保留路线、第一次pin的副作用及lease失败清理。
破坏变异必须拒绝提前输出pin资格、漏tuple／失效、改变原首次pin
位置、误用bool跳过full、取消getter后复核或调用后检查。

随后核对原speed release／probes正确性、arena／Ref-GC／reload与原
完整非计时序列；对linked指令确认推测helper不再由新路线调用，
并记录实际栈／包体和源码指纹。受控替身不冒充真实GC／并发，
步骤删除不冒充净提速。正式benchmark仍另取单次明确授权；不补样、
更换workload、放宽预算或给单个接口单开性能入口。任一原行为不等价
先修本包，不把失败改名为“更严格”放行；动态完成事实只写唯一状态。

## 18.42 required-Object 的共享原生传输合并（2026-10-15，实施前设计）

### 18.42.1 已核实的结构问题与参照差异

**实测（源码核验）：** 普通固定签名已消费注册期解析的native plan，
required-Object形状却仍优先选择另一条旧转运链：canonical对象准入
→填充`JsBradgeValidatedObjectCall`的receiver／参数槽→逐方法thunk
再解出engine pointer、准备默认值→其私有static MethodBind→同一Host
raw ptrcall。旧载体仍首次初始化16个参数槽。18.31删除的是第二次
reset，18.41删除的是推测准入；二者都没有删除这层传输。

源码中的选择理由是绕开普通signature的supplied frame，不是已证明
旧carrier比直接native传输快。参照实际GodotJS仍用MethodBind::call
及实际argc个Variant，没有我方这层旧typed carrier；它的ObjectDB、
强根及自动回收合同也不同，不能直接替换整个生命周期模型。

**实测（全生成面核验）：** 15,678条visitor中的全部57条required-Object
入口均已有native spec及固定签名映射；来自28个声明类，当前required
argc全部为1，总argc分布48／7／2条，合计7种签名。返回均为void，
首参均为非Ref Object；缺席尾参实际涉及bool、int、float、Vector2i、
Rect2i。旧thunk与native spec的参数kind、Object目标类及方法class／
name／hash逐项一致。不能只看add/remove两条，也不能把尾参全部当
标量。新动态证据和SHA只维护在唯一状态，不在此复制进度。

### 18.42.2 删除整层传输，不合并生命周期接受域

只在现有可选speed、directEngineCalls=false中替换上述生成形状的
热转运，不新增模式、业务API、逐方法特调或另一Host边界：

1. 生成映射按既有required-Object资格和完整native签名选择共享入口。
   仅7种签名共享薄callback／编码器，不按方法名、ID或负载白名单。
   现有Function Data、slot、epoch及callback安装协议不改，不给每个
   method／record增加encoder缓存字段，不扩大生成表的entry布局。
2. 共用原receiver／实参token快照及canonical pair准入，产生本次
   receiver／argument借用view。删除16槽旧载体的首次构造、从view
   写入旧槽再解回raw pointer，以及逐API thunk这段调用期转运。
   原Object类兼容检查仍在相同阶段执行，不因有native plan而取消。
3. 签名编码器直接消费已验证view，用声明类型的当前调用局部storage
   准备Object pointer及缺席尾参，使用现有native default initializer；
   不构造通用NativeValue／Variant，不给缺席值增加JS getter，也不
   缓存引擎状态。正常／失败／异常按原局部所有权逆序清理。
4. 使用callback发布前已验证的同一native plan／engine_method，删除
   此热链对逐API私有句柄的依赖。旧句柄原为static冷解析，不能把
   删除它夸大为每次省一次ClassDB／descriptor查找。仍调用原
   `jsbradge_call_engine_typed_raw_ptrcall`，保留fused/TLS消费及Host结果。
5. canonical准入、首次pin的class前副作用、尾段pin／attempt mask、
   容量64清理、原错误／fallback以及按角色的完成后缀不改。receiver
   的存活证明不能替代Object实参journal的接受域，反之亦然。

不直接把selector切回普通fixed callback：那会重引入supplied frame，
还改变partial pin／错误顺序。非exact-required argc、非Object／坏品牌、
错误class及编码失败仍在原位置进入原native-plan fallback；必须复用
已捕获token／dispatch，不重新捕获generation或重进另一callback。
当前未覆盖的多Object及无native plan入口保留旧转运。compact、direct
实验、销毁、Fast API隔离、static、container及数字入口不借用新前提。

当前prepared kernel在Host调用前记录generated dispatch，而旧required
入口在Host及post成功后记录。因此不能机械替换成该kernel并提前／
重复计数；新编码器只负责编码和原raw Host调用，计数继续由原外层
完成位置负责。首次逐API冷resolve的消失应如实反映在诊断中，不伪造
调用以凑旧数，也不降低正确性、ERROR／泄漏或性能门。

### 18.42.3 owner、重入、ABA及回收证明义务

共享encoder只是本次C++调用的函数参数／不可变代码，不存入record、
TLS、JS或另一identity表。元数据仍由原entered／slot／payload寿命
保护；注册期必须证明生成callback、native spec、required／total argc
及返回ownership一致，旧epoch／tombstone照旧拒绝。

两对象的raw view来自原canonical resolver，不从未验证candidate读取。
raw engine pointer、class、registry必须取自相同准入时刻的view，不在
pin清理后重读record、重新捕获token或把同地址新generation当旧对象。
Object类检查继续用原规则及native spec中已核对的目标class_id。
非namespace／engine pointer非空由原字段判断证明，不能把这项前提
推广到公共typed carrier或其他调用者。

首参Object不是Ref，尾参范围也不含Object／Ref／Callable／容器；但
Vector2i／Rect2i仍按实际SDK构造、对齐及析构，不能按名字假设ABI。
初始化器不引入用户代码；这是限定生成面，未来新增种类必须重新
证明，不由“required Object”名字自动放行。getter输入走原fallback，
不跨JS、Host、pin清理或native调用复用存活证明。

native-free acquire、原pin／lease与队列、generation推进、取消销毁、
自动孤儿GC、Ref和旧wrapper行为均不更改；不声称解决任意外线程
同时memdelete，不复制GodotJS的永久非Ref强根来取消我方义务。

### 18.42.4 五维成本、Amdahl及产品价值

- 性能：删除的是旧carrier／逐API转运整层，不再重做18.31的reset
  小补丁。新签名默认值initializer仍有真实调用成本，编码器与薄
  callback也有成本；不声称把旧thunk全部self变成可删时间。
- 包体：复用现有映射布局，不加每API encoder或常驻对象字段；7种
  共享代码仍可能增加DLL字节。旧thunk为compact／direct等保留，不能
  假定其链接节消失或预报省MB。实际栈、代码形状及两DLL净字节另核对。
- 平台：仅Windows V8的既有可选speed实施。Android V8需同等ABI／
  owner／slot合同才可讨论复用，当前冻结；微信／抖音WASM不执行该
  V8 callback，不继承收益，不同步、构建或验收。Apple/JSC不在范围。
- 正确性：保留整个准入／pin／完成及fallback闭包，只替换表示传输；
  全部57方法的默认ABI、类错误和失败前缀必须差分，不能只验两接口。
- 维护：新增的是一套共享签名encoder及生成映射资格，非57份手写
  thunk。代价是原旧转运仍服务其它profile，需锁住两种接线，不得
  复制arena／GC协议或增加新的可选业务执行器。

若旧传输整层真实独占时间占比为f、实际删除比例为r、新增占比为h，
则S=1/(1−f×r+h)，理想上限1/(1−f)。当前f/r/h均没有受控时间证据，
不能用CPU self、16槽容量或正式ratio差额代填。这个结构精简不等于
完整剩余差距的解释，也不承诺单包追平或通用稳定领先20%。

GodotJS同样能改为typed/ptrcall。可持续价值仍须由完整TS API、可选
speed/compact、构建／诊断／reload及明确自动生命周期兑现，不能把
本次可复制的传输技巧当壁垒。

### 18.42.5 整包验证与退出门

先保存原实际生产源码及产物来源，再用旧真实Host分支／控制流作
oracle，离线差分全部57个方法、7签名及11个缺省槽：合法／坏class、
别名、缺席／显式undefined／多参、namespace、外arena、旧tuple、
native失效、pin各组合／64满容量、partial失败、Host失败及后处理拒绝。
新形状不得修改失败前缀、提前Host、默认值构造顺序或吞原异常。
替身只证明限定传输／控制流，不冒充真实V8／GC／线程。

通过后才进入产品实施、原两speed DLL正确性及完整非计时序列；
linked核对旧carrier构造和逐API thunk不再由新共享路径调用，记录
实际代码／栈／包体。原57×2／47／24／570等既有义务不得因重构删掉，
需要迁移接线断言而不是放宽行为。无等价证明则不实施；有步骤删除
也不继承9592的QA或正式成绩。正式benchmark仍须新的单次明确授权，
不以本设计或本次只读审计自动启动，不补样、不单接口计时。

## 18.43 注册method Data的格式冷准入复用（2026-10-15，实施前设计）

### 18.43.1 已核实的问题与非目标

**实测（源码核验）：** snapshot_v8_direct_method_dispatch_impl的speed
受信调用仍执行Data的IsObject及InternalFieldCount公共格式探测。
其三个消费点（registered wrapper、direct scalar admission、
single-scalar void callback）均只传入当前args.Data()。两类method
安装工厂都调用make_v8_callback_data，后者先NewInstance并检查两字段
格式、再写slot/encoded_epoch；失败不发布callback。现有fixed native
entry已依据同一私有来源不重复执行这两次格式探测。

实际GodotJS普通方法直接取私有External，release的jsb_check格式断言
不执行；它不是零ObjectDB/转换成本。这是我方同源私有入口接线不一致，
不是Object Host ABI或独立Runtime必然需要的工作。它也不是完整正式
缺口的成本归因，不用CPU self、代码字节或两次call补算纳秒。

同一required-Object调用的callback、registry、pair虽重复检查owner，
pair还承担generation耗尽/范围及两对象准入，且有未先验证callback的
调用者。本包不扩大callback-context proof，不把整个pair/lease/post
改成“已经验证”。93.102的强制inline方案不接入。

### 18.43.2 删除、通用范围及保持项

只在现有可选speed、且trusted_data为真的私有method Data路径删除
IsObject及InternalFieldCount重复探测；保留isolate/empty前置。
public任意值、compact及原false分支保留原格式拒绝、membership和错误域。
不改helper签名、输出布局、方法表、callback选择、原fallback或业务体。

slot解码、encoded epoch范围、callback owner/isolate/kind/role、
tombstone/active_epoch/payload以及method/plan判定全部保留；receiver
和Object实参完全不借用Data来源证明，地址、generation、native-free
acquire、类型、pin/cleanup、Host和完成后缀不变。通用范围由注册私有
Data来源和三个共享消费点决定，不按API名、ID或benchmark条件分流。
其他private External/容器decoder不因相似名字扩入本包。

### 18.43.3 线程、ABA、回收及错误边界

Function Data是安装时传入的V8私有callback关联值，非用户receiver或
参数；本项目不把该Data对象作为业务属性发布，也没有活动写路径改变
它的InternalFieldCount。slot内容仍可在关闭/重载变动，所以动态验证
仍每次执行。V8 Local/函数保活原有Data对象，slot/payload寿命仍由原
entered/session协议承担，本包不作新的根或并发保证。

脚本借用方法、修改prototype/constructor、错误this或坏Object实参不
改变Function Data；它们仍在原Object校验及原错误位置拒绝。C++任意
Local仍须走public decoder，不能把trusted参数当成用户可声明的标签。
源码门须核对全部受信caller都来自args.Data()，冷工厂先验证再发布；
关闭/重载的旧slot/epoch必须照旧拒绝，不以格式稳定替代存活证明。

### 18.43.4 五维成本、八问及退出门

- 完整步骤：删除受信method Data重复公共格式探测，不删除对象准入或
  callback动态校验。通用性来自闭合的工厂/caller来源，不来自跑分API。
- 性能：少两次公开V8格式探测，但新增条件分路及编译形状仍有h；实际
  路径/函数/栈及净收益未知，不预报追平或将小修当全部根因。
- 包体：没有新表/载体/常驻对象字段/SDK/ABI。speed实际DLL净字节另测；
  compact预处理后helper须与旧生产原样对齐，不让默认模式负担新分路。
- 平台：只实施Windows固定V8。Android需未来独立SDK/ABI核对；微信/
  抖音WASM不执行该native路径、不继承收益，本轮均冻结不构建同步。
- 正确性：原slot/epoch/owner/Object/ABA/回收协议不改；先用冻结旧生产
  helper做两profile的受控控制流差分，随后沿原两DLL suite验证。
- 维护：复用一处canonical decoder，不复制验证器；新增来源/冷发布/
  public负例及compact旧行为门，未来受信caller增减必须更新来源证明。

Amdahl仍S=1/(1−f×r+h)，f/r/h未知。GodotJS也能复用冷准入保证；
产品价值仍须由普通API合格、可选包体、构建诊断、reload及长期稳定兑现。
单个Data技巧不构成壁垒，也不更改通用稳定领先20%的永久No-Go。

先冻结旧helper/产物来源，旧代码须在“受信格式探测为零”新门失败；
修复后public坏形状、有效私有Data的动态失败域与输出reset必须差分，
compact保持原探测次数。替身不冒充真实V8/GC/线程；真实两speed DLL
仍须原调用安全/session/binding-plan/arena、容器/销毁与完整非计时序列。
linked必须证明受信路径跳过两探测且public保留，记录代码/栈/包体。
有步骤删除也不继承089b的QA/正式结果；净性能未测前不宣称改善。
正式benchmark仍须新单次明确授权，不为本小修单开或补样。

## 18.44 required-Object共享前端按调用形状分离工作区（2026-10-15，实施前设计）

### 18.44.1 来源与要删除的完整工作

**实测（当前源码及真实linked核验）：** 单Object原生encoder已经接入，
不是18.42失效。但try_v8_direct_required_object_method仍同时容纳
raw／legacy及多Object路线：当前3107-byte函数在选择raw前，以41条
store覆盖完整16槽token的384 bytes，随后才捕获实际参数。其0xD88
栈预留还有其他工作区，不能把3464 bytes全算成清零。raw成功分支
已经跳过legacy carrier初始化，不能将这项旧减法重复计作新收益。

实际GodotJS普通方法按实际argc准备Variant工作区，仍执行对象
membership和转换；其非Ref强根合同不同，本设计不复制该根策略。
本设计删除单Object原生路线对通用16槽工作区的构建、多Object分支
和raw／legacy运行期选择责任，而不是删除canonical对象准入。
余下1槽token、pair的完整判断、pin与完成处理仍是必要工作。

### 18.44.2 一套算法、两个编译期表示

现有raw选择谓词为raw_encoder!=nullptr且实际argc==1。只在现有
可选speed按同一谓词选择共享函数的NativeSingleObject=true／false
两份实例；全部57方法／7签名生成映射不变，不增加per-API入口。
true仍自检nonnull encoder和argc1，使用1槽token且不具备legacy
carrier存储；false使用原16槽及legacy carrier，compact不实例化
新的true路线。旧方法数量／thunk资格门及全部错误顺序保留。

两表示共用同一函数算法，不手写第二份validator或完成后缀。实际
argc作为callback内不可变整数捕获一次；它不随getter、嵌套调用或
GC改变。原错误／多参数／参数非Object／Host失败仍走原fallback，
不是因为生成签名而提前拒绝getter或跳过旧转换。
按布尔谓词分区而不是API名字、class_id或benchmark判定选路。

### 18.44.3 线程、重入、ABA与回收

只改变本次C++调用的栈表示及编译组织，不增加TLS、缓存、record
字段、对象状态镜像或Host ABI。receiver／参数token仍在原位置
捕获；pair与其输出发布完全复用当前canonical函数，generation、
地址归属、native-free acquire和namespace形状一项不删。

pin首次发布、满容量清理、失败前缀及legacy fallback次序保持；
不能在pin清理后重读／重抓旧token来代替原已验证view。fused scope
及后置journal的寿命、receiver／Object不同接受域和计数位置原样
保留。模板选择先于工作区构建，不跨JS／Host复用新的存活证明。
原native／getter重入、自动孤儿GC、Ref及任意外线程限制不改变。

旧false路线里optional carrier原来必然emplace，新表示可直接持有
同一POD载体；true不持有它。不得将未初始化指针用于实际读取，
不得借编译期分支删掉失败时的输出reset或取消原析构／scope。

### 18.44.4 五维成本、Amdahl与产品价值

- 性能：目标为删除通用工作区构建和无关控制流，非只改栈声明。
  true新增资格分路／自检，最终call／栈／初始化及所有开销实际核对；
  不按384 bytes、41条store或CPU self预报纳秒、倍率或完整根因。
- 包体：speed新增的是两份共享形状而非57份算法，仍可能增加代码。
  实际DLL／ICF字节必须核算；compact无true实例，不强制小游戏承担。
- 平台：仅Windows固定V8实施；Android未来须独立ABI／编译验证，
  微信／抖音WASM不执行该native函数，不继承收益，三者本轮冻结。
- 正确性：现有准入、pin、Host、错误和完成合同不变；新旧完整前端
  的分区、失败、fallback与计数必须差分，不能只测成功两个接口。
- 维护：一套canonical算法，两种局部表示；新增源码／差分门及形状
  分区来源义务。已有门随接线迁移，原破坏变异及语义义务不删。

Amdahl仍S=1/(1−f×r+h)，f/r/h未知，理想上限1/(1−f)也不能填数。
本轮不是承诺解释旧正式全部40.7%缺口。GodotJS能采用同类编译组织，
可持续价值仍要由兼容API合格、可选包体、构建诊断／reload和长期
稳定兑现，而非这项可复制技巧；通用稳定领先20%仍永久No-Go。

### 18.44.5 准入与退出

先归档真实旧生产函数／两DLL和COFF，核对实际热初始化，冻结oracle。
新旧完整前端以实际生产函数体作受控差分，覆盖两profile、encoder
有无、argc0/1/2/16/超界、非Object／坏token、metadata／class错误、
pair失败、pin组合／64满容量／清理、原生失败／post失败与原计数。
已有1140项准入／48 cleanup／48 fixed边界和57条传输检查全部保留。
替身不冒充真实V8、GC、并发或吞吐。

差分及原源码门通过后再两speed DLL构建／原正确性套件与完整非计时
序列；真实linked须确认true删除通用token初始化及legacy分路，而非
仅把工作移入另一helper，记录false／compact的变化与实际栈／包体。
无等价或无实际步骤删除则不接入／不称完成。旧7d2的QA与089b正式
均不继承；净性能未测不宣称提速。正式测试仍另需明确单次授权。

## 18.45 普通V8回调的句柄作用域单一所有者（2026-10-16，实施前设计）

### 18.45.1 已核实的重复与边界

**实测（源码）：** 当前固定13.6.233.17的x64普通API回调由
CallApiFunctionAndReturn建立／恢复HandleScope；构造的
BUILTIN(HandleApiConstruct)另建HandleScope后调用同一callback。
实际共同Host消费的GodotJS普通method、free及ObjectTemplate
constructor没有我方相同的一层显式scope。它仍承担V8自动作用域，
不是GodotJS完全没有handles或GC成本。

权威来源为固定tag的[V8 x64入口](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/codegen/x64/macro-assembler-x64.cc)
与[构造入口](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/builtins/builtins-api.cc)。
四份原主仓文本和SHA保存在本轮忽略证据目录，不执行下载源码。

**实测（同库非计时）：** 独立同SDK／wee8.lib程序在默认与jitless
各完成25项检查。每种显式／隐式写法连续4096次callback，入口handle
计数均39→39；正常／构造、超handle block分配、GC、native→JS→
native重入、原异常身份与返回值保活一致。直接C++helper负控制会
向外层积累handles，因此不能全局删除或借此删冷回收作用域。
这不是产品调用闭包、全部GC并发或净性能证明。

25个直接scope候选中，仅22个匿名namespace私有FunctionCallbackInfo
入口／共享dispatcher拟借用V8边界。三个对外generated零参桥接impl
保留原scope；PropertyCallbackInfo、Callable进入JS、Runtime根入口、
arena回收、fixture循环作用域也保留。22个候选的全部native引用已
列出：26个地址引用为同型V8注册工厂／callback选择返回，10个直接
转发携带原args，转发路径不循环调用并且返回后不执行JS。源码枚举
不是任意C++alias或外部插件证明，新增调用点必须重新核对闭包。

### 18.45.2 删除的完整步骤与通用实施

仅可选Windows speed的这22个私有入口，将本地v8::HandleScope替换
为只接受const FunctionCallbackInfo<Value>&的私有作用域适配类型。
Windows speed的适配类型无数据／无V8调用；其它配置内部仍持有原
HandleScope。不能从Isolate*或PropertyCallbackInfo构造该类型，
不能把它扩用到GC／safepoint或无callback边界的C++入口。

删除的是每次普通回调重复的HandleScope构造／析构及异常清理责任，
不是删除V8本身的回调作用域、Local句柄、Global、对象验证或GC。
作用域所有者仍是V8，callback退出时按原SDK清理扩展并取返回值。
不按Godot API名、ID、class或benchmark选路；覆盖共享构造／方法／
属性函数／signal／utility前端。容器热callback原本没有这层scope，
本包不声称解决PackedArray下界失败。

除这22处scope语句及私有类型外，原函数的错误顺序、conversion、
callback Data、epoch／generation／native-free、pair／pin、Host、
post／journal和计数均逐字保留。不加入fused前检重排等第二项改动，
不再扩张资格缓存或修改Host／identity／自动回收协议。

### 18.45.3 线程、ABA、回收和局部寿命

回调由当前isolate的V8边界进入，原owner／arena检查不变；本类型
不作为对象存活或线程证明。地址／generation及native失效仍按原
代码每次核对，pin容量和清理不变，不创建跨callback状态。

本包不让Local逃逸到C++返回值；原ReturnValue槽或Global仍负责
结果保活。短转发的Local最多保留到同一V8回调退出，不跨下次JS
业务调用；嵌套V8调用自行建立自己的边界。C++进入JS的Callable、
GC回收及普通helper继续保留显式scope，不能依赖“有一个外层scope”
掩盖循环积累或在无scope时创建Local。

### 18.45.4 五维成本、上限及产品价值

- 性能：少一整层重复scope的动态进入／退出；SDK仍清理其本身scope，
  不是句柄操作归零。实际linked call／unwind与代码布局必须核对。
  旧CPU只作caller线索，不继承为新DLL时间；本包不是33.1%根因结论。
- 包体：不新增表、常驻record字段、Host ABI或JS堆数据；22个共享
  前端替换加一个私有类型。DLL／代码／unwind实际字节另核对，不
  以源码少几行宣称包体下降。默认compact必须保持原scope责任。
- 平台：借用只在_WIN32且speed启用。Android原显式scope保持；
  微信／抖音WASM不执行此V8文件，三者冻结不构建同步，也不继承
  Windows jitless夹具为小游戏资格。
- 正确性：现有全部对象／容器／Ref／重入／自动回收义务保留；
  独立夹具只证明固定SDK限定行为，随后仍须当前两DLL原套件。
- 维护：只有一个私有适配类型和共享入口闭包，不生成逐API实现。
  SDK升级和新增C++caller需重证作用域来源，不能机械全文件替换。

Amdahl仍S=1/(1−f×r+h)，f/r/h未知；不能从scope次数或旧self填入。
参照已经采用该责任分工，本包是消除我方冗余，不形成技术壁垒。
产品价值仍由兼容API合格、可选包体、构建／诊断／reload与长期
稳定兑现；通用稳定领先20%的永久No-Go和全部原验收预算不变。

### 18.45.5 实施／验证与退出

先冻结22个旧真实函数的逐字SHA、scope表达式和保护输入，再修改。
源码门须通过恢复旧scope后逐函数原文比较，保留所有非scope行为；
错参数、扩到冷入口、compact丢scope、新调用源或动态分支都须拒绝。
同库夹具再使用实际生产适配类型编译两个profile，保留上述默认／
jitless、异常／GC／重入与C++负控制，不把替身计数当产品证明。

随后才构建两speed DLL、执行原完整suite／容器／销毁及两DLL完整
非计时序列。实际linked须确认选定共享入口不再调用额外scope
构造／析构，而原动态合同保留；默认／冷scope不得误删。任一语义
或步骤删除不成立就不称完成，不跳过原ERROR／leak门。旧7c28正式
不继承，新DLL净性能未测不宣称改善；本轮不自动启动正式或CPU。

## 18.46 Profiler接线的双方资格前提（2026-10-16，未实施）

### 18.46.1 修正单侧接线即可配对的前提

**实测（已消费源码及构建记录）：** 当前共同Host为template_release，
GodotJS实际编译参数有NDEBUG，无DEBUG_ENABLED或JSB_DEBUG覆盖。
已消费的jsb.config.h在未定义DEBUG_ENABLED时将JSB_DEBUG设为0，
并直接定义JSB_WITH_DEBUGGER为JSB_DEBUG。jsb.gen.h没有覆盖；
Inspector桥的声明、实现以及start_debugger函数体均受该宏保护。

**由实测推导（编译条件，不是动态试验）：** 现有release Host没有
这条GodotJS Inspector接入，不能靠设置端口或只加我方Profiler.enable
完成双方同类profile。93.110提议漏核对了参照端实际构建资格；不应
先改我方并重建，再发现参照端无法采集。固定V8库含Profiler能力，
不等于当前GodotJS发布产物接好了入口；也不是性能差距根因。

本轮核验脚本在依赖快照尚未结束时被主代理提前启动，读取before.json
即失败，未调用编译器；因此不能写成真实预处理、正控制或Profiler
检查通过。原错误及未执行范围只见唯一状态93.111。遵守本次失败
即停、不重试的条件，Runtime接线、两DLL构建和完整配对采集均未实施。

### 18.46.2 若扩大为隔离诊断Host，须另获授权

这不是改引擎对象机制或照搬GodotJS架构的理由。若后续允许补双方
同类Profiler，建议先评审独立的仅诊断Host资格，保留当前共同Host、
GodotJS来源和正式入口，不能替换原参照物；具体实现尚未获授权。

- 完整步骤：诊断接线不删任何业务步骤，没有直接提速；不以采到
  profile冒充找到可删成本。通用性来自V8域，不按Godot接口选路。
- 正确性：沿原isolate owner及Inspector寿命处理start／stop／异常／
  重复／teardown；不改Host ABI、record、generation、ABA、identity
  或自动回收。新资格仍须真实两端验证，不能以源码条件替代运行。
- 性能与包体：Profiler及调试桥的CPU／内存扰动和产物增量未知；
  若只为诊断构建，不记为产品包体改善或正式性能。不启全局JSB_DEBUG
  或DEBUG_ENABLED来偷开入口，它们还改变其它检查／日志责任。
- 平台矩阵：仅Windows可选诊断，不同步或构建Android／微信／抖音，
  也不将Windows Inspector能力外推到小游戏或其它VM。
- 维护：会新增隔离参照来源、构建／符号证明和配对校准责任；不能
  让诊断Host悄悄成为第二正式入口。原200事件上限、资源门和原25
  场景×40轮保持；通知过大／丢失／覆盖缺口应拒绝而非放宽。

Amdahl没有可填入的业务减法f/r，诊断本身不承诺提速。参照已具有
调试构建的Inspector能力，本项产品价值只能是诊断可靠性，不是
独占性能优势。ETW与V8 profile分账，不能相加样本比例推总耗时；
正式benchmark仍须单独授权。没有新Host范围前，不先实施上述提议。

## 18.47 隔离release诊断Host与现有Profiler通道（2026-10-16，实施前设计）

### 18.47.1 已核实输入与授权范围

用户在18.46范围说明后同意继续。只新增Windows仅诊断Host，原共同
Host、来源记录、GodotJS checkout／junction与正式入口不得替换；
承接我方现有Profiler接线、两speed DLL与正确性，通过后至多一对
原25场景×40轮CPU诊断。不是重跑正式benchmark的许可。

**实测（源码及现有构建记录）：** 现有Host链接有79份obj／lib输入，
GodotJS库内有46份编译单元；Environment的debugger成员受开关控制。
因此不能只替换debugger.cpp一个对象而混用旧Environment布局。
现有Host的MAP见证已证明与原74531451的text／pdata相同，其链接
命令及每项输入可复用为构建来源，不继承为新Host的性能或符号地址。

GodotJS的Essentials另建console对象，没有profile方法，故它经现有
Inspector WebSocket的Profiler.start／stop控制；不修改业务console。
固定V8两种启停均进入同一Profiler agent的startProfiling／stopProfiling。
我方公开V8快照位于runtimeHealth.quickjs.v8InspectorDebugHook，旧
QuickJS命名的drain公开方法在V8构建中未编入，不能假定可以调用。

### 18.47.2 精确实施范围

隔离证据目录9413中复制已封印的GodotJS模块输入，只改两处：
jsb.config.h的JSB_WITH_DEBUGGER为1；debugger.cpp绑定地址固定
127.0.0.1。JSB_DEBUG、DEBUG_ENABLED、检查与日志级别保持原release
条件，不改对象／Variant／Host逻辑。全部46单元按原实际参数重编，
其余78份链接输入逐字保留，替换该模块库后链接到新文件并生成MAP。
不运行原SCons图来覆盖原module库、引擎生成文件或构建缓存。

我方Runtime仅改v8_runtime.cpp的现有三个冷入口：

- Windows speed显式enable_debug_hook时发送Profiler.enable；默认
  未启钩子时不创建session／profiler，不新增业务轮询或API分支。
- 同一配置的disable_debug_hook在清enabled前发送Profiler.disable；
  teardown仍由原Inspector session析构处理活动profile，不改GC协议。
- 仅在该配置且显式启钩子时，在既有v8InspectorDebugHook字典增加
  只读protocolEvents字段，复制原通知队列。经原runtimeHealth快照
  返回，不新增公开方法、任意CDP入口或另一个业务分发协议。

原200事件上限、原队列记录方式及旧字段不变；不靠扩容保证采集。
此为既有诊断返回内容扩展，不是业务API或Hot Path优化。调用方须
在负载外读取，按eventIndex／title识别开始与完成通知；必要通知
丢失或协议错误必须失败，不把空队列／没有样本说成没有GC或成本。

### 18.47.3 五维成本与安全证明边界

- 完整步骤与性能：不删除任何业务步骤，没有直接提速承诺。Profiler
  扰动VM，Debugger域也可能改变代码状态；新记录只用于诊断，不
  晋升为正式倍率或从差额反算组件纳秒。不存在本包的业务Amdahl
  收益f/r；有了完整profile也不等于已证明可删成本。
- 包体与内存：新Host／模块／MAP只留本地诊断目录，逐项记实际字节；
  不进入发布包或冻结平台。两speed DLL冷代码增量另核对。复制事件
  有时间与内存成本，默认关闭不复制；原目标private内存观察界、
  超时和ETW日志容量不放宽。不能把仅debug断言当真实release字节界。
- 正确性与线程：全部操作沿原owner／Inspector session；profile数据
  只含诊断值，不保活业务Object，不新增record／identity缓存，不改
  generation、ABA、pin、弱引用或回收次序。重复启用、协议失败、
  异常及活动profile teardown必须验证，不以源码门代替真实DLL。
- 平台矩阵：只在_WIN32且speed加我方接线；默认compact保持旧行为。
  Android／微信／抖音不构建、不同步、不验收，也不外推其VM能力。
- 维护：只复用固定SDK与既有两端Inspector，但隔离模块必须全量
  编译、封印输入并核对符号。诊断Host不得被原正式选择器消费。
  SDK／GodotJS升级需复核协议、宏及布局，而非长期复制业务实现。

参照已有Profiler，本项价值是补齐商业诊断可用性，不是独占性能
优势。保留兼容API、可选包体、构建、reload与稳定性目标；通用稳定
领先20%的永久No-Go、自动回收、全部原性能预算不变。

### 18.47.4 验证顺序与失败边界

先完整保护快照并等待完成，再复制输入／核对两个允许差异，使用
实际编译器做release宏正反控制。新Host全部46单元与链接成功后，
核对原Host及78份输入未变；两DLL再顺序构建并执行原正确性套件。
短非计时协议夹具只验start／stop、数据结构、异常／重复／teardown，
不分析或发布其采样时间，不作为性能补样。实际门失败不自动重跑。

最后才准备新授权回执、同源完整body、资源与阶段校准，执行一次
配对CPU诊断。ETW原生账与V8 JS／GC分类分账，采样数／比例不能
直接相加；边界校准误差、未解析、VM缺项和观察扰动全部保留。
业务期间不读快照／写profile文件，通知取回及序列化在完整body外。
结果不替代正式benchmark或长期会话；实际执行只记唯一状态93.112。

## 18.48 零参标量共享前端一次准入（2026-10-16，实施前设计）

### 已核实的问题、完整减法及通用范围

**实测（源码核验）：** GodotJS的`_godot_object_method`通过
`TypeConvert::js_to_gd_obj`和其ObjectDB核验receiver，之后准备参数并
调用MethodBind；没有我方turn-pin试探／miss后第二套准入。两者的
生命周期合同不相同，因此不能照搬其指针核验、删除我方保活或GC。
当前我方固定signature和单Object已采用18.41的一次准入，而生成的
bool/int/float零参callback和共享零参scalar入口仍先调用完整pin
resolver，miss后再调用canonical resolver。前者已经做上下文、地址
和pin条件检查；后者还必须重做准入。该结构事实不等于完整性能根因。

本包沿用18.41现有resolver的`out_turn_pinned`，删除这两个入口的
整段推测pin准入及其miss分路。每次直接执行一次canonical字段准入，
其成功出口只读pin专属条件。生成入口仍先核对owner／registry，
共享入口仍先完成私有callback Data准入；shape、generation、epoch、
native_destroyed、class、首次pin、lease和调用后义务均保留。
同次局部address proof贯穿首次pin与调用后收敛，避免重查已经证明
且不会释放的record页；不是新增缓存。只覆盖可选speed共享形状，
不按API名称／ID、scene、循环次数或benchmark作分流。

### 线程、ABA、回收与错误等价

生成入口不是私有Data准入的caller，`from_isolate`不证明arena未关闭。
因此canonical成功后还须用原`js_turn_journal_active`限定pin disposition；
关闭中不得因已有pin跳过原lease拒绝，原class／错误顺序仍保留。
canonical resolver首次检查地址后才能读record，所有原tuple／形状／
acquire失效读取保持。pin状态只在该次成功后产生，不能跨用户代码
当成存活证明；新增pin清理、lease及原native后检查原样保留。
record页只在arena关闭时释放，局部proof不引用可被扩容移动的vector
元素；epoch、generation、销毁和GC队列仍动态复核。owner前提不得
仅由`from_isolate`推定。旧pin tuple异常时仍走相同fallback，零参
多传参数仍走原完整转换。外线程只保留原atomic通知／owner回收合同，
不宣称解决原合同外并发memdelete。无Host、GC、identity、record布局
或pin容量改动；不以新计数器代替实际安全回归。

### 同一保活义务的primitive共享入口（实施前补充）

**实测（源码核验）：** 同一signature内的primitive试探成功入口
`try_v8_native_direct_primitive_method_call`在参数为原生bool/int/float时，
始终创建invocation lease，即使receiver已被本turn pin保活。这不是
GodotJS必须承担的工作，也不是我方Host／ABA合同要求叠加两份保活。
与前两入口一并消费现有canonical resolver的pin disposition；仅在
已有pin为true时删除完整lease acquire／release阶段（含两次CAS）。
没有已有pin时仍执行原after-callback lease，不新增首次pin尝试或
容量清理，保持primitive输入／缺省初始化／错误／native／返回物化。
本次局部address proof用于原后处理，原native_destroyed、generation
和class核验不删。它保护的是同一个record回收条件，不能替代原生
对象调用合法线程约束，也不能把两次CAS当作完整差距的主要来源。

这里不能声称pin在整个turn内无条件保留：满容量清理会摘除已经
失效的pin，随后可能回收record。真正的安全界是：活的匹配record
不会被这条清理驱逐；准入到native入口之间，本族只持有独立的
primitive参数和纯字面量缺省构造，不进入JS。68个实际primitive
缺省初始化均逐一核对。核心invoke在进入Host前取出engine owner，
返回之后不访问receiver／native_ptr_slot；Runtime在发布任何返回值
前执行原captured epoch／generation／native_destroyed／pin检查。
即使native重入期间清退了失效pin并同址复用record，原捕获token
仍失败，返回Object／Ref／值的物化不继续。arena页本身不释放：
V8Runtime::dispose对entered isolate以runtime_session_busy拒绝，
包括A→B嵌套；原合法线程使用合同不扩大。

因此删除的是尚有效pin路径的重复保活，证明依赖完整前后边界，
不是“pin永远不回收”的假设。无pin原lease仍在，失败不调用native。
对照包含失效清退／同址新generation的受控交错并使用实际完成
guard；它不冒充真实并发memdelete或任意Engine hook证明。
本共享模板不按单API选择；可选speed的所有纯primitive形状适用，
可能增加模板分支代码，实际包体／栈及净收益必须重测。

### 五维成本、上限与验证

- 性能：删去一次推测准入及miss分路，不删必需canonical核验。
  对已有pin仍核验动态字段，不能承诺scene或全局一定提速。
- 包体：复用现有resolver，增加一个共享入口的局部proof，实测DLL
  字节和linked调用后再报告；不生成新per-API thunk／表／常驻状态。
- 平台：仅Windows V8 speed实施；compact原流程保留。Android V8
  在相同owner／页寿命前提下才可能复用，当前不构建；微信／抖音
  WASM无此native V8路径，不继承收益或同步代码。其它平台不在范围。
- 正确性：先冻结旧完整生产片段作oracle，覆盖pin miss/hit/满容量、
  外国／越界地址、旧tuple、销毁、namespace／class、首次pin与lease
  失败，保持原错误及回收义务，再执行两DLL原正确性和完整负载。
- 维护：不增加第二套validator，代价是这两类caller的owner前置条件、
  局部proof寿命和原pin副作用顺序的回归。

若这段独占占比为f，删去比例r且新增成本h，整体加速为
`1/(1-f*r+h)`，理想上限`1/(1-f)`；现有CPU采样不能提供该独占f，
不得用self计数或跨批ratio差额代入。GodotJS补齐同类能力后，我方
价值仍须靠typed API、构建／诊断／热重载、自动生命周期和可选
包体兑现，不把此调用技巧当成壁垒。实施、实测性能和未闭合门只写
唯一状态文档。用户本轮明确要求修复并验证实际性能；先完成构建和
正确性，再使用一次原完整Windows speed正式入口，不重试／补样、
不变workload／预算，不把旧DLL成绩继承给新DLL。

## 18.49 原生实参传输与identity发布的重复整步删除（2026-10-16，实施前设计）

### 18.49.1 对照事实与范围

**实测（源码核验，不是新计时）：** 当前Signal循环的emitSignal由
生成specialized表选择固定StringName变参入口；GodotJS则由普通
Object方法转换实际argc的Variant后调用MethodBind。两者最终执行
同一引擎信号逻辑，不能把我方路线说成JSON或通用Variant分发。
scene中的Callable在计时前创建，不能再以逐节点回调创建解释差距。
实际调用路径与剩余原预算见唯一状态93.116，不由汇总差值推组件成本。

我方已有RawArgs thunk把实际参数放在const void**中，但仍接收
JsBradgeValidatedObjectCall，并在共享前端构造16个未使用的Object
实参槽和method_call_kind。该族只消费registry／receiver和显式
native arguments；应全族核对生成声明、定义、表和生产消费者，
不能只改emitSignal。本包复用既有JsBradgeValidatedScalarCall：
所选speed使用仅含receiver的载体，compact别名仍是旧完整类型。
不改变原参数转换、原生签名、错误、wrapper或生命周期合同，
不通过reinterpret_cast假装布局兼容，不启用Fast API或direct模式。

**实测（源码核验）：** 现有identity发布在同一个mutex内先lookup；
缺项后insert_or_assign再次find_index，再从头探测插入位置；替换
已失效旧tuple时replace_existing也再次查找。GodotJS的ObjectDB
仍是外部pointer map＋Global／弱引用关系，不能称其没有查表或校验。
本包只减少我方同一锁内的重复探测，不替换map、不新增缓存、TLS、
record索引或跨调用ticket，不删除锁、旧tuple／native失效检查。

### 18.49.2 完整步骤与安全证明

1. RawArgs全族使用既有小载体，删除无Object实参槽的完整构造／传输
   阶段。native arguments和receiver来源完全相同，转换顺序及所有
   完成／错误路径不变。只有已证明不读arguments／method_call_kind
   的生成函数可以迁移；所有其它Object调用保留旧类型。
2. speed的identity发布在map内部一次线性探测同时得到已存在项或
   首个可用插入位置；已有tuple相同仍无副作用成功。冲突旧项仍按
   原owns_record_address、epoch／generation、同key和native_destroyed
   判据拒绝或替换，失败计数与发布／替换计数保持。判据由同一锁内
   的私有同步函数执行，不是引擎通知、listener／observer或新路由。
3. miss仍按原75% occupied阈值决定原增长／同容量tombstone重建。
   发生rehash后必须重新探测，绝不复用旧slot地址／下标；正常不
   rehash的miss只保留一次探测。OOM／容量溢出／冲突失败不覆盖旧值。
   compact沿原lookup＋insert／replace控制流；不修改表容量政策。

map的调用者仍持engine_identity_mutex，位置只存于该次函数局部，
未释放锁、进入V8或调用Host，不返回slot引用。外线程native-free
仍以原锁和完整record／runtime／generation进行条件擦除；不能删
其同步失效或用owner-thread假设去掉锁。record页与原代际合同不改。
RawArgs只改变局部载体，不延长或缩短Object／Callable／Ref生命期；
已核验receiver仍按原顺序产生和消费。任意并发memdelete不增加承诺。

### 18.49.3 五维成本、上限与维护

- 性能：删除无效实参槽构造和同锁重复probe，不从槽字节、probe次数
  或旧CPU self换算纳秒。新增map分支／私有判据及代码布局均有成本。
- 包体：不增加per-API thunk、签名种类、常驻槽或根；生成声明／定义
  只迁移内部参数类型。复用既有小载体，实际DLL／栈／linked代码
  必须构建后核对，不能预支零增长或假定编译器原来一定写了整块。
- 平台：只实施验证Windows V8可选speed，compact保留原类型／发布
  路线。Android V8只在未来独立资格后考虑；微信／抖音WASM无本
  native V8链，不继承收益或同步。三冻结平台不构建、不验收。
- 正确性：原动态准入、identity引用语义、GC、自动孤儿回收和Host
  协议保持；必须先冻结旧真实生产片段，再做两profile差分、冲突／
  tombstone／rehash／OOM／旧代条件擦除反例和原两DLL实际门。
- 维护：沿原生成器全族迁移，不手工维护API名单；map只新增封闭的
  私有发布操作，旧通用map API及compact原算法保留。代价是生成
  签名一致性和发布predicate纯同步／不重入的回归，不能弱化原测试。

若两步可删独占比例为f、删除率r、新增成本为h，S=1/(1-f*r+h)，
理想上限1/(1-f)。本包没有当前DLL的独占f测量，旧CPU足迹只用于
定位源码，不能承诺填平Signal的12.26%或scene的19.15%剩余差距。
GodotJS若补齐同类表示／探测优化，我方价值仍须由TS API、可选包体、
构建诊断、热重载和自动生命周期兑现，而非声称局部技巧不可复制。

实施前保存当前3432／4275 DLL及来源、原被改源码和原正式证据。
原完整suite与两DLL非计时序列通过后才请求新单次正式授权；本轮
继续不等于重跑93.116、补样或放宽预算。实施与结果只记唯一状态。

## 18.50 删除对象记录中无消费者的名称缓存（2026-10-17，实施前限定设计）

### 18.50.1 源码事实及完整步骤

**实测（当前源码核验）：** 当前V8对象记录仍包含opaque中的
cached_node_name（原生StringName）、cached_node_name_valid和record中的
cached_node_name（V8 Global<String>）。包含忽略目录的生产C++／头文件／
生成inc及SDK搜索中，只有三处声明和arena中的清理，没有赋值为有效
缓存、读取、Get／Set或用于结果物化的消费者。实际getName路径不依赖
这组字段。修改前须封存来源及完整引用清单，不能只依据普通rg的忽略
规则或字段名称断定无用。

正常显式销毁先在destroy_validated_raw_engine_record_on_owner_thread中
赋空StringName，随后复用记录时在reset_record_for_free_list再次赋空。
godot-cpp的默认构造及析构经既有GDExtension builtin函数指针调用；
赋值使用移动交换。故这是实际执行的废弃载荷维护，不只是声明容量。
V8 Global始终为空，其Reset不能冒称一次真实弱化或GC根释放。

删除三项私有字段及全部相关清理，连同页元素的无用StringName构造／
析构责任一起删除；不替换成新缓存、有效位、旁表或另一种record。
按V8共用源码删除，覆盖所有Object／Ref／namespace及失败回滚／关闭
路径，不按类名、方法名、场景或迭代数分流。实际GodotJS ObjectHandle
没有对应的这组无消费者载荷；其ObjectDB、弱引用和锁仍需照常承担。

### 18.50.2 线程、ABA、回收和公开语义

待删字段无读者或发布者，不承担保活、Node状态投影、native-free通知、
代际或identity。保留js_object、全部atomic通知、epoch／generation、
record membership、原map／mutex、Host token及所有队列／pin／lease。
不更改孤儿Node自动回收、显式销毁前失效、cancel_free回滚或Ref协议。

这是Runtime私有布局变更，相关翻译单元必须依赖新头重新编译，不能
混用旧对象文件或向活跃会话热换DLL。页范围和槽步幅继续使用同一
sizeof(V8TypedObjectRecord)，实际布局／对齐及旧wrapper拒绝须核验。
Host只持有opaque token，不读record布局；Host ABI及引擎不改。
getName／setName仍调用当前原生API，不改名称、Unicode或异常合同。

### 18.50.3 五维成本、上限及验证

- 性能：删除整个无用载荷及维护责任；正常成功销毁／回收的两次
  StringName赋空应在新机器码中消失。其它清理和失效检查不删。
  不能按调用数推纳秒，也不能把旧CPU里的StringName总栈全算给缓存。
- 包体／内存：不增加thunk或常驻状态，record尺寸应减少；实际字节
  及DLL／代码布局影响编译后报告，不能预报净吞吐或全部差距归因。
- 平台：仅构建验证Windows V8。共用头在Windows的compact／speed
  都须通过源码／布局门；未构建的profile不继承产物资格。Android V8
  的同类删除只有后续重新编译后才可能成立；微信／抖音WASM不执行
  此V8记录，不继承收益，冻结平台不改产物、不构建或验收。
- 正确性：先封存429／891两DLL、来源和原COFF；锁住只删除上述字段
  和清理的差分。核对新旧真实布局及COFF，再执行原两DLL非计时门、
  名称／旧wrapper／销毁／GC／reload和完整负载，不缩减原断言。
- 维护：减少废弃字段，不新增资格或生命周期分支。新增门须拒绝将
  无消费者缓存及其清理重新引入，不能为源码门放松实际回收测试。

**未验证项（不作收益结论）：** 当前正式scene慢26.46%的完整成本
归因仍未闭合，本项独占f及布局新增成本h未知。若删除比例r，
S=1/(1-f*r+h)，理想上限1/(1-f)；不能据两次赋空保证达到原预算。
这是独立可证明的废弃工作删除，不为单项局部整理另开正式跑分。
若参照补齐相同能力，价值仍须由TS API、可选体积／性能模式、构建、
诊断、热重载及既有安全／自动回收兑现，不依赖竞品保留无用工作。
实施、实际证据和未闭合门只记唯一状态，不复制成第二份状态报告。

## 18.51 native输入快照向最终调用槽转移所有权（2026-10-17，实施前限定设计）

### 18.51.1 双方源码差异与删除对象

**实测（当前源码核验）：** fixed native入口先按原公开合同把supplied
实参快照到独立JsBradgeNativeValue；StringName／NodePath在prepare
转换，随后prepare_v8_signature_argument又用storage.emplace(*prepared)
复制到最终V8NativeActualStorage。已是Callable的快照还会先经
set_native<Callable>(Kind, *value.get_if<Callable>())按值复制参数、销毁
同类型原alternative、移动构造同类型alternative。两步都没有取得
新的业务输入，只多建相同资源的临时所有权。

实际GodotJS普通方法使用actual argc的Variant快照，再交MethodBind::call，
没有我方这个fixed-signature“兼容快照→同类型重建→最终槽复制”的
后两层转运。这不等于GodotJS没有自己的Variant／Callable复制，也不
等于两层就是scene全部差距。当前原始getter、类型和默认参数合同
保持，不以传参表面类型猜测没有用户代码。

1. native codec遇到source kind正确且alternative已经是Callable时，
   仅走原有尾部prepared_kind／prepared标记，不重建同一alternative。
   Variant→Callable的真正转换、wrong type及prepared错kind拒绝不变。
2. fixed入口在原全部snapshot、epoch／Object、arity及flags准入之后，
   把prepared值移动到原有最终槽，删除又取得一份所有权的copy阶段。
   原direct、default、失败／error及最终native参数地址合同不变。
   不向原wrapper借用payload指针，不提前清空快照，不改容器或类型表。

规则作用于共享参数通道，不按API或负载选择，不新增callback、缓存、
常驻状态或逐API thunk。POD移动保持值；拥有资源的既有godot-cpp
类型经其移动构造转交原所有权，而不是再reference同一资源。

### 18.51.2 getter、重入、线程、ABA和释放顺序

原生Callable wrapper也允许mode getter；原18项实际夹具已覆盖该
getter抛错、释放receiver、释放前面的Callable并创建替代值等情况。
因此不把native wrapper当作无重入，不清frame.reentered，也不删
转换后callback／receiver／Object复核。早期独立快照继续拥有其值，
必须等全部getter完成后才转交；不借用可能已被dispose／复用的record。

V8NativeActualStorage仍是最终所有者，声明位置和析构顺序不变；frame
先析构的只是合法moved-from值，最终资源仍由原final storage在原位置
释放。不得改成native_arguments直接指向compatibility：那会把最后
一次Callable释放提前到frame析构，改变原相邻参数及错误unwind顺序。
若后一个参数准备失败，已转交参数同样由原storage unwind。slot、
arena、identity／generation、pin／lease、GC及Host协议完全不改。

### 18.51.3 五维、成本上限与准入

- 性能：删除同类型Callable重建及最终槽额外copy的所有权取得／释放。
  保留独立快照、真正类型转换、移动及最终析构。不把所有Callable或
  StringName CPU栈都计为可删，不把复制数乘猜测的ns报告收益。
- 包体：不增加签名实例、API名单、缓存／根或record字段；复用原
  storage与move构造。具体机器码、调用target及DLL字节编译后核验。
- 平台：fixed部分只在可选Windows V8 speed实施验证；codec保留同一
  规范语义，compact中实际Variant转换分支不改。Android V8未来重新
  构建资格后才考虑；微信／抖音WASM不执行这套fixed V8 storage，
  不继承收益、不同步、构建或验收冻结平台，也不要求JIT新能力。
- 正确性：修改前封存旧真实两函数和产物。先编译原／新生产控制流，
  核对值、错误、重复prepare、空值／默认、后参数失败、嵌套及最终
  释放时序；恢复copy或改为borrow的负控制必须失败。替身只证明
  算法／所有权路由，不冒称真实V8 GC或NativeCustom全并发证明。
  再用原两DLL完整套件、18项Callable交错、GC／reload及原完整负载。
- 维护：两处共享数据流变更，不另建输入validator或生命周期路线。
  NativeValue source kind及prepared合同保留，原错误／断言不删。

**未验证项（不作收益结论）：** 可删独占f及布局成本h未知，
S=1/(1-f*r+h)，理想上限1/(1-f)；这不是26.46%差距的完整归因或
追平保证。正式只在整包正确性／来源通过且新单次授权后沿原合同
执行，不为该helper单开计时、重试或补样。参照若补齐同类优化，
我方仍须靠TS API、构建／诊断、reload、体积模式及既有安全价值，
不依赖多一层copy的竞品缺陷或承诺通用稳定领先20%。
具体实施与实际证据只进入唯一Windows状态，不在这里继承旧成绩。

## 18.52 按StringName目标类型直接快照，复用既有有界名称缓存（2026-10-18，实施前限定设计）

### 18.52.1 双方实际调用图及完整删除步骤

**实测（源码核验）：** 实际参测GodotJS的js_to_gd_var遇STRING_NAME
原始字符串，直接交给环境内既有StringNameCache。命中时返回拥有
引用的StringName，不再执行StringName(String)的全局名称池查找。
固定共同Godot源码显示后者需要String hash、Table::mutex及名称链查找。
这些是确定执行步骤，不能据此宣称其耗时占scene差距的某个比例。

我方已有512项per-arena StringName LRU，用于固定首StringName变参等
旧路径；但snapshot_v8_signature_argument只直接处理bool／数值／String。
普通fixed StringName的原始字符串仍经compatibility NativeValue、通用
envelope／encoder、String快照，再在codec构造StringName和转移到最终槽。
本项在该共享模板按Kind新增STRING_NAME原始字符串分支，复用已有
v8_value_to_string_name及既有LRU，取得独立拥有引用的StringName后移到
原final storage并标记direct。非原始字符串仍走完整旧fallback，默认、
错误、getter及动态准入／调用／完成后缀均不变，不改生成族或API名单。

删除的是这一类型的通用compatibility快照／descriptor解码／encoder及
codec prepare完整中间层；缓存命中还不再进入名称池。miss仍转换，
仍有cache lookup、拥有引用、move与最终析构，不声称零分配或零成本。
清单有326个非static、非singleton的closed native-slot StringName输入
候选；实际采用者继续由原fixed callback选择器决定，不扩大返回类型
支持，不对connect、scene或任何名字设快路径。

**源码裁定：** 不同时提前构造NodePath。固定引擎NodePath(String)会对
不合法路径发出ERROR；将它从getter后prepare提前，可能在本应先抛
出后参数原异常的调用中新增日志。因此NodePath保留旧时序，不以
“都是字符串派生值”扩大减法。StringName(String)没有输入语法错误
或用户回调，其构造仅处理名称池；配置有效性仍由固定Host前提保证。

### 18.52.2 既有缓存的根边界，不增加缓存

现有名称LRU直接强持原始V8 key。扩大其消费者之前，speed分支必须
按既有string-input-cache相同原则保存独立短字符串：只缓存≤256个
UTF16代码单元，miss先复制成独立NewFromTwoByte key；长串转换但
不入LRU。比较改为hash桶内StrictEquals内容比较，复制后的key不再
依赖同一个V8字符串对象地址，碰撞必须逐内容拒绝。
capacity仍512，list／index与逐会话清空协议保留；compact保持旧分支。
不新增StringName旁表、额外LRU、record字段或任何Object identity缓存。

派生上界：独立key的UTF16有效载荷至多512×256×2=256 KiB；按最大
同长度UTF32内容估算原生名称有效载荷至多512 KiB，不含V8／表节点／
共享名称池管理开销，不把此式当进程RSS保证。旧缓存可能被更充分
填充，实际内存峰值须核对，不能以“没有新槽”声称实际驻留零增长。

### 18.52.3 getter、所有权、线程、ABA及回收证明边界

只对value->IsString()成立的原始值直入；不执行ToString、mode、value
或自定义getter。后参数原始异常顺序及全部wrapper／receiver复核不改。
StringName在原final storage中独立拥有引用，不借用LRU entry地址；
后参数重入、清空／驱逐缓存不能使已快照值悬空。失败unwind仍由
同一final storage析构，不改变Callable／Ref／Object的所有权或释放。

LRU查找／驱逐只在owner线程与有效arena／isolate中执行；缓存存的
是不可变API值，不镜像引擎状态。StringName引用由Godot既有线程安全
名称池处理；本项不改变跨线程native-free、ObjectID、generation、
record membership、pin／lease、Host或GC协议。独立key不得持有切片／
cons／external父串，需真实外部大串负控制与有界GC验证，不只做文本门。
其它Object identity仍是原外部pointer map＋弱引用，完全不触碰。

### 18.52.4 五维成本、Amdahl及验证

- 性能：删除完整中间值路径及命中时的名称池查找；新增一次现有LRU
  查找，冷miss还要复制key，未证明全场景净收益或剩余17.61%归因。
- 包体：只增共享Kind分支及旧cache speed安全分路，不增per-API thunk
  或常驻字段；DLL、链接调用点和代码体积构建后核对，默认compact
  不为此扩张fast生成表。PC可选speed定位不变。
- 平台：只实施／构建／验证Windows V8 speed；compact保留原路径。
  Android V8未来须重新取得独立资格；微信／抖音WASM不运行此native
  V8通道，不继承收益，不同步、构建或验收冻结平台。
- 正确性：先封存当前41ac／11d6两DLL、来源、COFF及被改源码；锁住
  只增加目标Kind分支和cache根政策的差分。旧碰撞、512项LRU、清空、
  原18项Callable交错及两DLL完整原门保留。新增独立同内容key命中、
  长串不入表、external大父串强根负控制、驱逐后快照仍可用、Unicode
  与后getter原异常／销毁receiver／cache churn，全部非计时。
- 维护：复用现有缓存，不另建转换器或名单；新增根边界与按类型
  快照回归。原NodePath与复杂输入回退、compact分支逐字保持，旧门
  如需接线迁移必须先独立锁定新差分再还原原源码进行原baseline比较。

**未验证项（不作收益结论）：** 当前可删独占f、命中分布及新增成本h
未知。S=1/(1-f*r+h)，理想上限1/(1-f)，不能承诺此包单独追平scene。
不使用汇总差额分配纳秒，不为该类型开单API计时。两DLL构建、原
完整正确性／非计时业务及linked步骤证明完成后才考虑新单次正式，
93.123许可已消耗，不重跑或补样。参照若补齐相同传输能力，产品
价值仍是TS API、构建／诊断、reload、体积模式及安全自动回收，
不依赖这个可复制技巧，也不恢复通用稳定领先20%的No-Go目标。
实际实施、证据与未闭合事项只进入唯一Windows状态。

## 18.53 显式销毁事务的一次准入与一次失效发布（2026-10-19，实施前限定设计）

### 18.53.1 源码事实与删除范围

**实测（当前源码核验）：** dispose_validated_receiver在owner线程验证
record membership、arena／registry、捕获epoch／generation、active、
disposal、native失效、ObjectID、Engine指针及ownership，随后仅经过
私有explicitly_destroy包装调用raw destroy；中间没有JS、Host、分配、
pin清退或回收。raw destroy又执行同一批字段准入，额外检查finalized
及host key与Engine指针相等。后两项必须保留，不能因合并而丢失。

同一raw事务先通过tombstone_host_binding_before_release清空wrapper
token，才进入Host.destroy。成功后再次clear_published_receiver_token，
外层free回调还再次tombstone。唯一恢复同一wrapper指针的生产分支
是cancel_free，该分支恢复record／root、回滚signal并返回false，不
经过成功提交后缀。完整字段写入者已核对，测试注入不属于生产发布。

本项只在可选Windows speed中贯通私有“显式receiver已准入”枚举，
不保存在record、TLS或JS中，不作为可跨调用的缓存。外层在ownership
拒绝之后补齐finalization／host key谓词；私有raw入口跳过重复的
owner字段准入，但在原位置保留native_destroyed acquire，且signal
准备之后、Host之前的第二次native复核不动。自动GC及其它私有入口
仍走完整原准入，compact保留原完整控制流。

成功raw后缀与外层free的两次重复token发布在speed删除；保留Host前
的第一次清空、cancel_free恢复、Global.Reset、回收前兜底清空、
外部native-free队列及父子级联drain。compact原三处仍保留。不是
删除generation、native-free、pin／lease或自动GC，也不新增Host协议。

### 18.53.2 线程、重入、ABA与错误顺序

私有枚举只有dispose_validated_receiver这一条生产调用链可产生。
owner字段证明不能跨越signal准备、Host、回调、清退或回收；新的
共享入口必须先消费证明，再执行原signal事务。跨线程native-free
仍由原acquire接收，未删CAS、binding失效、identity撤销或确认。
无效地址仍先membership，RefCounted仍在原位置返回类型错误；新增
的两个外层检查在ownership之后，不改变旧RefCounted拒绝优先级。

成功token减法依赖原先Host前的清空，不以“原生已销毁”替代它。
若cancel_free成立，必须恢复同一wrapper指针且返回失败；若Host
失败且对象仍活，保留原恢复／signal rollback；确认缺失、对象已死
的原冷回退也保留。没有成功路径重新发布该wrapper，Global.Reset
之前不再需要二次Get／HandleScope／字段检查／清空。回收推进原
generation前的兜底不动，旧JS wrapper不能借同址新代际复活。

### 18.53.3 五维成本、对照与验收边界

- 性能：删除完整重复准入和两次重复失效发布，不仅替换一个store。
  新增私有stage分支及outer两个原已有谓词；实际linked须核对。
  原CPU中相关self及V8子调用有足迹，但不是可删独占f，不能宣称
  本项解释全部scene差距，更不为本项单开API或正式计时。
- 包体：无record／wrapper／identity常驻字段、无per-method生成体；
  只改共享事务及私有枚举。两DLL及linked函数增量构建后记录，
  默认compact不获得本项跳过资格，PC可选speed定位不变。
- 平台：本轮仅Windows speed实施／验证。Android V8未来另验；
  微信／抖音WASM不走此原生事务，均不继承结论、不构建或同步。
- 正确性：以改前完整生产函数作为差分oracle，核对合法／非法
  receiver、ownership、finalized、host key、signal失败、Host确认
  缺失、cancel_free与嵌套重入。受控替身只证明控制流，不冒充
  真实V8／Host／GC；两DLL仍须跑原完整正确性与非计时业务。
- 维护：仅明确已有事务的准入及失效发布责任，不增加旁表或新
  生命周期。原门迁移必须先独立锁定限定差分并还原旧函数哈希，
  不删除原错误／取消／回收负例，不把回归通过当性能通过。

GodotJS先js_to_gd_obj／对象表验证，再callp(free)，其对象表失效
与finalizer路径不等同我方Host确认／取消恢复合同。本项删除我方
同一事务的重复责任，不照搬其生命周期或取消孤儿自动回收。
若参照做相同减法，产品价值仍需由完整TS API、可选包体、构建、
诊断、reload与长期正确性兑现，而非这项可复制的局部技巧。

**未验证：** 净收益、可删f及新增h未知。S=1/(1-f*r+h)，理想上限
1/(1-f)；不以原self比例或正式比值填写f，不承诺单包追平。
先做真实生产片段差分、源码负控制、构建与完整非计时，之后仍继续
完整共享事务审查；本项不自动触发新的CPU或正式benchmark。
当前a395旧成绩不继承到新DLL，实施事实只维护于唯一Windows状态。

## 18.54 Callable返回值中的NIL空事务减法（2026-10-19，实施前限定设计）

### 18.54.1 双方源码与完整删除步骤

**实测（源码核验）：** 当前V8JsFunctionCallable::call在任何线程／
状态拒绝前执行r_return_value=Variant()。固定godot-cpp的默认构造
调用variant_new_nil，move赋值交换24字节载荷，临时析构又调用
variant_destroy；已有NIL输出也执行这套临时值寿命。随后invoke_function
的complete_call对成功且非discard结果新建converted_result，走完整
v8_value_to_variant_slow_path，再复制到return_value。undefined／null
会创建新的转换上下文、再次构造NIL并执行复制提交，即使结果本就NIL。

共同Host消费的GodotJS仍为b1d8b3f4，其Environment::_call把V8结果
转换到局部原生Variant并返回，TypeConvert的null／undefined分支
赋NIL；不能把它说成不转换返回值或不清理输出。此处确定的是我方
额外NIL中间事务，不是全部scene／Signal差距的纳秒归因。

仅可选speed在现有两生产函数中做以下限定变更：

1. 入口先读取输出类型；已为NIL时不再构造／move／析构NIL临时值。
   非NIL仍执行原r_return_value=Variant()，且仍在原owner／状态检查
   之前，保持原资源释放与错误先后顺序。
2. 成功、非discard且V8返回null或undefined时，直接完成NIL结果，
   不创建通用转换上下文、converted_result、再次NIL构造或复制提交。
   必须重新读取输出类型，不能假定JS调用前的NIL跨重入仍成立。
3. 若回调已把输出改成非NIL，用一个NIL局部及原copy赋值完成恢复，
   保留原copy clear的资源释放顺序；不改成move或直接写字节。
4. 所有非NIL返回值继续原完整转换／独立临时／复制／失败回滚路径。
   失败的Function::Call不观察空result；discard策略、TryCatch和错误
   合同不变。compact逐字保留旧算法，不同时改metadata、cache或pin。

这是按公开值语义工作的共享Callable返回事务，不按Godot API、名字、
方法ID或benchmark选路；也不把variant_get_type检查算作零成本。

### 18.54.2 线程、重入、ABA、回收及反例

原函数已允许在拒绝错误线程前清理Variant，新检查只调用同一SDK的
纯类型读取；V8 isolate／context、callable_valid acquire、owner检查、
fallback mutex、HandleScope、TryCatch及Function／Context强根均不变。
不添加字段、表、TLS、第四identity缓存或GC／Host通知协议。
Object record、generation、native-free、取消销毁和孤儿自动GC完全不动。

入口非NIL的最后资源释放位置不变；NIL没有待释放拥有资源。回调后
重新检查输出，覆盖原生重入通过别名改写输出的情况；恢复分支仍走
原copy语义，保留NativeCustom／Ref／Callable最后释放时序。
不将非NIL转换直接写入输出，不省略复杂转换失败后的临时清理；
不把“JS callback通常返回void”当作任意返回值或任意输出槽的证明。
首次转换上下文固定depth=0、visited=0，预算常量64／4096，NIL无
getter／递归，因此省掉这一空事务不会绕过实际深度或节点预算失败。

验证先冻结旧call／invoke_function完整原文与哈希。受控夹具编译
新旧完整生产函数，使用真实固定V8 SDK，Variant／转换世界是替身，
必须标明不能代替实际Godot ABI／任意并发。覆盖两profile、两context、
零／带参、null／undefined／非NIL／转换失败／JS异常／discard、
预填非NIL、回调别名改写输出及失效／错误线程；负控制必须失败。
之后执行两实际DLL原完整正确性与25×40非计时业务，并核对实际
linked NIL分支及非NIL旧路径。没有新单次许可不启动正式或CPU采样。

### 18.54.3 五维成本、Amdahl与产品价值

- 性能：删除NIL临时值寿命及NIL通用返回转换／复制事务；新增入口
  类型检查、结果分类与必要的回调后类型检查。非NIL／重入改写输出
  的冷路径可能多一次检查，实际净收益未验证，不保证本包填平差距。
- 包体：不新增record／wrapper／缓存常驻数据，不复制生成族；只改
  两个共享生产函数，实际DLL、代码和栈／unwind变化构建后记录。
- 平台：本轮仅构建验证Windows V8 speed。compact旧路径保留；Android
  V8未来须独立资格，微信／抖音WASM不运行此文件，不继承收益，
  不同步、构建或验收冻结平台；iOS／macOS／JSC不在范围。
- 正确性：保留非NIL复杂转换及原错误／保活／释放顺序，以真实库
  回归约束替身证明边界；不为省临时值触碰Host、引擎或安全合同。
- 维护：两处共享分支及完整旧算法差分门；没有新的生命周期、ABI、
  方法名单或元数据格式。SDK／转换器更新后重新核验NIL语义与预算。

f及新增成本h未知，S=1/(1-f*r+h)、理想上限1/(1-f)；不能按NIL次数、
旧CPU self或93.130汇总差额填写收益，更不能声称解释全部剩余差距。
参照可采用同类减法，产品价值仍由完整TS API、可选包体、构建、诊断、
reload与长期正确性兑现；不依赖这项可复制技巧或复活通用领先20%。
实际实现、失败、产物、限定验证及正式资格只维护在唯一Windows状态。

## 18.55 私有 callback Data 的既有 slot 索引表示（2026-10-19，实施前设计）

### 18.55.1 源码证据、完整删除对象及非目标

**实测（源码与当前0077机器码）：** 私有Data工厂为两字段V8对象。
普通方法、固定signature、构造及属性等从该对象分别提取slot指针与
捕获epoch，再执行原生slot验证。当前method/native snapshot中两次
Map分路、字段读取及epoch解码真实存在，不把source helper名字当成本。
GodotJS的普通方法Data是External MethodBind，但没有我方旧callback
跨reload的epoch合同；不能直接把我方Data换成裸MethodBind指针。

**实测（独立V8，不是产品证明）：** 固定13.6.233.17的默认／jitless
各61项无计时检查通过，覆盖uint64边界、Function Data保活、向量
扩容、旧epoch／墓碑／owner／isolate／kind／role拒绝及越界。slot及
arena仍是受控模型，不能拿122项代替产品发布闭包、Host或GC证明。

本包替换全部经`make_v8_callback_data`发布的私有元数据载体：使用
`(uint64_t(captured_epoch) << 32) | slot_index`的无损BigInt Data，
索引只指向既有callback_slots向量。不新增map、永久索引、对象缓存、
observer、PAPI、字符串操作或脚本层数字分派；不修改Object identity。

完整删除Data的ObjectTemplate／NewInstance、两内部字段读写和对齐
epoch编解码。新增BigInt创建／解码、向量下标范围及同一slot匹配。
BigInt仍是一个V8分配值，不能说零分配。所有owner/thread/session、
slot owner／isolate／kind／role／tombstone／active_epoch／payload
检查仍由原验证器承担。本包不做静态guard删除，也不缩receiver view。

Signal固定StringName发射callback没有消费这份Data，不能声称本包
直接填平Signal差距；场景构造／普通方法／属性／元数据消费者按同一
来源接入，不按benchmark/API白名单选路，不预支整体达标。

### 18.55.2 线程、epoch、ABA与回收

slot新增只读下标，在首次入既有向量时确定。向量扩容只移动unique_ptr，
不移动slot；slot顺序不重排、不删除，只有尚未发布且membership
插入失败的最后新slot可pop。索引容量耗尽在新分配前fail-closed，
不得回绕或以函数地址当索引。公开任意Data解码先检查BigInt及无损
uint64；注册私有Data可以消费工厂已证明的表示，不放宽用户receiver。

必须在owner及捕获epoch合法后才读向量；边界检查在解引用slot之前。
索引定位后仍调用既有完整slot字段验证器，不将“在向量内”当作可用。
跨arena不串接还依赖现有全局epoch分配器：每次arena／reload取得
全局单调且未复用的epoch，耗尽即拒绝，不回绕。不是仅靠非零判断；
跨runtime及reload仍须由原真实产品门核对，本包不改该分配器。
旧Data持有旧epoch，slot即便按相同identity重新激活也仍拒绝旧闭包。
故障注入、slot hash碰撞后精确identity比较、publication失败墓碑及
getter重入后的计划／epoch复核保留。compact及任意值旧对象表示的
原算法保留，未审查的NativeVariant私有External Data不迁移。

没有外线程修改向量或slot的新增路径；record generation、native-free
原子发布、pin／journal、孤儿自动回收、Ref、Host及关闭顺序全部不改。
不得从元数据epoch证明推导native对象存活。原template分配故障在
speed改为私有Data分配前的同等回滚注入，不假称新路线仍创建模板。

### 18.55.3 五维成本、上限和实施门

- 性能：删除共享元数据的整套V8对象载体，不删安全谓词；新增一次
  uint64解码及依赖向量读取。实际linked应证明五类手写解码点切到
  新表示；旧fallback保留不等于热路径仍执行。净收益尚未验证。
  冷发布还新增membership探测、下标一致性和原完整字段验证；它们
  不是零成本，不能只记热读取删除而漏记注册／reload的新增工作。
- 包体／内存：仅既有可选speed，compact表示和布局保留。slot_index
  可能利用原padding，但必须编译实测；新增共享代码、实际栈、两DLL
  净字节及注册内存另记，不按逻辑字段数预报包体。
- 平台：只实施Windows V8；Android、微信、抖音冻结，不构建、同步
  或验收。BigInt载体不把整数伪装成C++指针，未来Android仍须独立
  验证V8/owner合同；小游戏JS/WASM不继承native收益。Apple/JSC不在内。
- 正确性：受控差分须使用完整生产slot验证器，对两表示逐项比较，
  旧会话、越界、错误role、重入、hash碰撞及失败回滚均不减。之后
  两speed DLL的原正确性、完整非计时负载和关闭门全部通过才可采样。
- 维护：需要统一工厂和所有手写解码点，锁住slot向量不重排及index
  不回绕；不建立第二套对象validator或长期缓存。新源码门先核对
  精确新增块，恢复旧表示后仍通过原完整断言，不能删除旧安全负例。

Amdahl仍为`1/(1-f*r+h)`；f/r/h未知，不以self、31/27样本、函数大小
或正式差额承诺收益。若真实机器码未删除载体工作、新增成本不能
说明，或行为不等价，不启动正式测试。参照同样能采用该技巧，长期
价值仍在TS API、构建／诊断、reload、自动生命周期及可选包体。
本包不承诺单独追平、更不复活通用稳定领先20%。实际进度只写唯一
Windows状态；新正式测试仍需单次明确授权，不重试补样。

## 18.56 调用完成去重直接消费既有输入快照（2026-10-19，已撤回的历史设计）

本节不再作为活动实施路线或待测能力。保留原设计供追溯；撤回范围、
证据和当前产物只见唯一Windows状态93.139，不据此重新启用实验。

### 18.56.1 源码依据及完整删除步骤

**实测（源码）：** 当前`refresh_v8_typed_node_tokens_after_native_call`
在有Object实参时，先建立两个MAX_ARGS＋1的局部visited数组和计数，
逐个完成receiver／实参后再把arena、record写入这两组数组；后续
按arena＋candidate去重。各调用点原本已经持有不可变的receiver
快照和完整Object实参快照。实际GodotJS没有这份调用完成去重载体，
但两边生命周期责任不同，不能据此取消我方完成检查。

仅可选Windows speed把已处理集合表示为“receiver＋原输入前缀”：
receiver先按原路完成；第i个实参与receiver及[0,i)快照比较同样的
arena＋candidate；首次出现才进入原refresh_once。删掉整份visited
载体、计数和成功后的二次快照写入，不删去重规则或动态安全谓词。
compact保留完整原算法。零Object分支保持逐字不变，不叠加私有
callback Data、token表示、Fused Host、pin、GC或identity方案。

需要先核对全部当前调用点的快照存储，证明在完成函数返回前没有
任何写入者和悬空；不能因为参数为const就自动认定原始存储不可变。
实际调用者限本TU中已捕获的局部数组／supplied frame，native调用
结束后才进入完成链；不从JS对象动态重读token、不借用容器可变内存。

### 18.56.2 等价性、重入、ABA与回收

归纳不变量：处理第i个实参前，旧visited的键集合恰为receiver与
已成功处理的[0,i)输入的去重集合。此前若有失败，双方都已返回，
不会到第i步。因此直接扫描原前缀与旧集合的重复判定相同；重复
时不再检查generation正是原去重合同，不能擅自改成按完整tuple
去重，也不能把这项规则推广成任意跨调用存活证明。

原receiver先完成、实参按索引处理、同arena／candidate别名只完成
一次、失败立即退出、proof_index=index＋1，以及跨arena分路均保留。
null／失效、native-free、getter之后的epoch／generation检查及按
角色不同的接受域不删。仅复制的集合消失，没有缓存跨callback，
没有新地址／epoch有效期。record页、invocation lease、turn pin、
journal、Host通知与回收次序完全保持原协议。

原完成过程中即便既有Host／GC／回收边界产生副作用，后续是否再
处理旧键也与原算法一致；但输入快照本身不得被这些边界改写。新增
受控差分必须覆盖前一处理使另一record失效、别名、不同generation、
错误arena、重复输入及早失败，不将替身称实际并发／GC证明。

### 18.56.3 五维成本、上限与验证门

- 性能：删除两组指针写入、局部计数与相应lambda捕获；原检查和
  去重仍执行。新扫描按原快照步长读取，重复密集且后置新键时可能
  比旧unique数组多比较，不能声称任意参数分布都更快。上限仍16个
  Object实参，最坏比较数有界；实际机器码核对不可拿声明容量代替
  已消失的初始化，更不能用旧self／跨批差额预报纳秒。
- 包体／内存：没有新长期内存或表，speed不再需要visited局部载体；
  编译器可能保留其它栈预留，必须记实际COFF／linked和两DLL净变化，
  不能提前写“整链栈减少多少”。默认compact源码投影和产物策略不变。
- 平台矩阵：只实施、构建与验证Windows V8可选speed。Android以及
  微信／抖音冻结，不同步或构建；未来同类快照前缀算法在相同存储
  不变量下可研究，不将Windows native收益转给WASM或其它引擎。
- 正确性：冻结完整旧生产函数作为oracle；先编译旧／新完整函数，
  精确比较返回值、全部有序外部调用／失败副作用及元组，故意破坏
  别名、arena、proof_index、失败顺序的算法必须被拒绝。compact完整
  投影不变；后续仍须两speed DLL原14项门、两完整25×40非计时、实际
  机器码核对，全部通过后才有资格请求新单次正式，不自动重采。
- 维护：保留一份refresh_once安全实现，不复制第二套validator；旧
  测试义务与负例不删。新差分独立锁住后，继承的精确旧TU门通过
  逐字逆向本包读取旧算法，不能直接更新旧哈希或放开其它源变化。

Amdahl仍`1/(1-f*r+h)`，f/r/h未测，不能承诺独立填平12.65%差距。
GodotJS即便补齐等价自动生命周期也可选择更紧凑的完成表示，JsBradge
长期价值仍在TS API、构建诊断、热重载、自动生命周期和可选体积。
本包不降低“追平”目标为“过宽预算”，不复活稳定领先20%的承诺。
任何差分反例、实际机器码未删除或新增成本不清时停止扩大本包，
保留失败，不用连续正式测试代替源码判断。实施事实只写唯一状态。

## 18.57 变参固定前缀的 Engine Typed Host 整层传输（2026-10-19，实施前设计）

### 18.57.1 完整步骤与明确的适用域

**实测（93.140源码／现用机器码）：** 现有生成器已经按签名选择
“实例、非虚、非销毁、一个必需StringName、vararg、返回void或整数”
的方法。专用普通V8 callback仅在实参恰为一个原始JS字符串时使用
固定前缀thunk；有额外变参、对象形式名称或其它签名走原通用路径。
其成功链仍是godot-cpp wrapper→参数Variant构造→GDExtension
object_method_bind_call→Engine MethodBind::call→跨边界返回Variant
转整数／析构。GodotJS在Engine内直接调用同一MethodBind::call。

本包将上述完整ABI装拆责任移到既有Typed Host，而不是缩小helper：
Runtime传已拥有的StringName原生存储和已验证Engine receiver，Host
本地构造一个必要参数Variant，本地执行MethodBind::call并本地取出
整数结果／析构。删除Runtime的receiver godot-cpp wrapper需求、参数
Variant的扩展构造／析构、返回Variant的预初始化、扩展入口及CallError
往返适配、返回值扩展转换／析构；不删除Engine内必要Variant或引擎体。
所有符合上述签名的方法统一生成，不按emit_signal、Node或跑分白名单
选路。生成器当前该族覆盖三个方法，不把“按签名通用”说成全API覆盖。

本次不改变额外变参的旧callv语义（含其潜在脚本动态派发），也不扩大
原始字符串专用callback的接受域。其它返回类型、默认参数、静态／虚
方法继续旧路；不以新Host句柄悄悄替换动态callv。Signal回调入站、
普通Callable的this／返回值、场景创建销毁、pin／journal与18.56均不动。
因此本包针对发射桥，不承诺填平scene的另一条事务或全部Signal缺口。

### 18.57.2 ABI、一次执行与兼容性

在Typed Host V1表尾追加可选VARARG_STRING_NAME能力、冷解析函数和
一个同步调用函数，不改旧字段偏移、Object Host或Godot核心。冷解析
核对class／method／hash、vararg、非static、一个StringName固定实参及
精确void／int返回资格；仍返回原MethodBind指针，不分配plan或对象／
形状缓存。沿用既有Typed Host的static冷解析模式，将这一族原先
godot-cpp内部的MethodBind查找迁至生成thunk；每成员新增一个句柄
槽及初始化guard，旧fallback的缓存代码仍保留，不称缓存内存减少。
它不是按参数类型更新的PIC；热入口没有字符串op、JSON或逐次查找。

新客户端必须以旧表尾边界作基础最小struct_size，读取新增字段前同时
检查capability、完整新尾部长度及两个非空指针。原Host仍是required；
仅缺新增能力时保留原godot-cpp桥，不恢复stock模式。旧客户端看到
扩大的表仍使用原前缀。compact不启用新生成分路，保持原函数投影；
不为本包重建或宣称compact完整资格。

调用返回的布尔值只表示“已执行”，不是业务成功：所有空句柄／对象／
输入拒绝均在native前；进入MethodBind::call后无论CallError或整数
业务错误均返回已执行，绝不重走fallback。Host在返回前完成必要
Variant析构，不把Engine C++对象寿命伪装成godot-cpp对象寿命。原
godot-cpp固定调用忽略CallError，整数取实际Variant转换结果；新路径
保持这一可观察合同，不新增JS异常，不删除原引擎日志或业务错误值。
void仍销毁实际返回Variant但不转换为JS；int通过现有Number出口返回。

### 18.57.3 线程、重入、ABA与回收证明责任

只消费原owner callback已经取得的动态receiver资格；不把冷MethodBind
资格当作对象存活。StringName仍是本次callback的拥有快照，Host仅同步
借用，入场先构造本地Variant。没有新TLS、锁、队列、长期对象指针或
identity记录。嵌套emit各自拥有栈值；回调期间断连、销毁或reload仍
走既有通知／失效协议。native调用返回后Host不得再次解引用receiver，
也不得从旧wrapper重读状态；MethodBind的原class注册期寿命不变。

固定发射原来不取得turn-pin、不执行Node后查询，本包也不新增或
删除这些责任。native-free同步撤销、generation、旧wrapper拒绝、
PREDELETE取消、弱引用／Ref、孤儿自动回收与关闭顺序全部保留。
其它线程调用仍由原V8／owner准入拒绝；不声称新函数本身是任意
外部原生指针的安全沙箱。可重入／销毁的实际回归须通过，受控替身
只证明路由／寿命／一次执行分支，不能充作真实GC／并发证明。

### 18.57.4 五维成本、上限与验证顺序

- 性能：整层扩展装拆消失，必要Engine参数／结果Variant仍在；新增
  一个Host间接调用、原生句柄缓存及可选能力判断。机器码必须核对
  生成thunk不再调用godot-cpp vararg包装，Host进入同一MethodBind::call。
  不以API次数、函数长度或旧CPU self当独占时间；净收益未验证。
- 包体：仅Windows可选speed消费；ABI尾部两个指针、一个能力位，
  无新对象缓存／常驻plan，三个新增方法句柄及guard仍须计入。Host和两DLL的实际净字节、栈及冷缓存
  构建后记录，不预称零增大。通用签名共享Host体，不为每API复制
  Engine实现；默认compact保留旧路线，不强制小游戏承担此代码。
- 平台矩阵：Windows V8为本次唯一实施／构建／验证对象。未来Android
  V8在相同Godot ABI下可独立评估，不继承本次资格；微信／抖音WASM
  不经过本native桥，保留其紧凑通路。三冻结平台均不改产物／不构建／
  不验收；iOS／macOS／JSC／Node不在范围，Fast API不作为成立条件。
- 正确性：锁定原生成器资格及三函数compact投影；新旧表短长度、
  空指针、错误hash／签名、一次执行、业务错误、nested调用和返回
  寿命须有负控制。保留全部旧门和原两DLL实际正确性、容器／销毁、
  完整25×40非计时；共同Host改变后双方只用同一新Host，不继承旧
  Host／DLL正式成绩。新正式须以后单次明确许可，不重试或补样。
- 维护：仅一份Engine共享执行体和签名解析、一个客户端能力门及
  生成模板；仍依赖固定Engine／godot-cpp ABI，不增加第二套生命周期。
  SDK更新须重新核对StringName存储、MethodBind资格和返回转换；旧
  fallback不是可随意扩张的第二主线，API名单／单接口优化仍禁止。
  尾追加虽具二进制前缀兼容性，原统一来源门仍要求Windows editor／
  普通template也记录当前ABI，因此本包还承担两份既有Host的重建及
  staging成本；不豁免原SHA相等门。历史翻译stamp缺失时原editor入口
  还会再生八个翻译聚合构建文件，须先明确记录缺失并备份精确旧目标，
  不把构建再生混作新的引擎补丁，更不能拿此维护成本换性能结论。

Amdahl模型仍为S=1/(1-f*r+h)，f为该桥的独占比例，r为真正删掉的
比例，h为新增Host／分支成本；三者尚无独立实测，理想上限1/(1-f)。
不能用Signal慢7.04%反推f或保证本包追平，更不能挪用它解释scene。
若GodotJS补齐相同直达能力（其原本就在Engine内），本包的价值是消除
我方可避免的扩展差距，不是独有算法壁垒。产品仍须靠完整TS兼容API、
可选包体、构建诊断、热重载和自动生命周期达标；永久No-Go不变。
实际实现／失败／成本与验证只记录在唯一Windows状态，不另开候选线。

## 18.58 Object→Variant 的惰性 wrapper 接线修复（2026-10-20，实施前）

**实测：** 18.57 的真实额外变参回归返回 Number 0、回调一次，却收到
null；原 failed 与加强消息后的诊断均保留。源码显示两个实参不进入
新固定前缀桥，而走原 callv。构造／验证载体允许仅有 engine_object_ptr
和 native_ptr_slot；生成的 decode_variant_value 却只读 native_ptr。
前端已完成的存活／代际验证并不保证 godot-cpp wrapper 已物化。
因此这是表示迁移遗漏的通用参数转换问题，不是 === 可拦截性、V8
版本或新增 identity 缓存问题。真实改前失败与完整函数编译反例共同
约束修复；不拿它解释正式 Signal／scene 耗时差额。

改动仅在原 Windows V8 可选 speed 的共享生成 helper 中：验证索引与
resolved 后，经已有 jsbradge_require_validated_native_ptr 取得或惰性
物化 wrapper，再构造必要 Variant。若 Engine 指针非空而物化失败，
返回转换失败，不能默默发送 null。resolved 的全空 Object 载体仍可
表示合法空对象；非 Object 值、native Variant view 和全部调用顺序
不变。compact 的预处理投影保持原完整 helper；不改 Host、V8 前端、
Object Host、identity map 或 GC，不为 emit_signal 写例外。

这项正确性修复**没有删除性能步骤**，反而在原本错误发送 null 的
冷首次转换上补回必需 wrapper 取得；已有 wrapper／slot 复用既有
helper。不把它包装成优化或第十八种缓存。覆盖所有使用该共享
Object→Variant helper 的参数／属性／变参，不以 API 名称挑选。

安全前提仍为原 owner 回调中已验证的载体和既有调用寿命；不跨
getter／线程／callback 缓存资格。wrapper 只写回原记录既有 slot，
不新增 Engine 指针、generation 或地址的存活期；ABA、native-free
同步失效、Ref 保活及自动孤儿回收完全沿用原协议。受控测试必须
包含原生 wrapper、slot-only、engine-only、合法 null、物化失败、
未验证／越界和非 Object；旧算法须在 engine-only／slot-only 上失败。
替身不代替真实 reload／GC／销毁回归。

五维成本：性能不承诺改善；包体是20个生成 TU 的同一 helper 变化，
最终链接是否折叠及两 DLL 净字节构建后记录，无新常驻表；Windows
speed 本轮构建验证，compact 投影不变且不重建，Android／微信／抖音
均冻结，不同步／构建／验收；维护只补既有表示转换接线及负例，不
增加第二套解析／回收协议；正确性先完整函数编译，再两库原全部门
和完整非计时。原所有失败保留，产物更新不继承旧正式成绩。

内存也不声称零成本：此前只有Engine指针的对象首次进入此兼容桥，
会补回原本被错误跳过的标准godot-cpp wrapper物化；已有slot随后复用，
不是每次新增wrapper或新的identity表。具体类实例／绑定分配的独占
字节尚未采集，不填写经验值。共享helper改动需两模式各重编20个
分片，实际构建代价见日志，不能只按新增源码行数评估维护成本。

Amdahl 的 f/r/h 无独占实测，本包没有可声称的正提速上限；正确发送
对象是产品底线。GodotJS 已按其对象表示转 Variant，修正我方接线
不是独有竞争能力；长期价值仍需普通 API 性能、TS、构建诊断、热
重载、自动生命周期和可选包体兑现。18.57 的桥提速与本修复分别记账。

## 18.59 固定名称输入的同步消耗：删除中间拥有寿命（2026-10-20，实施前）

### 18.59.1 已核实的差异与限定目标

**实测（当前f9c1完整对照及源码）：** 新Typed Host桥在实际Signal栈中
正命中，不是旧Host回退。182个我方Signal主线程run样本中，10个
StringName拷贝／释放self样本的caller属于缓存到Runtime拥有快照，
另有2个释放self属于固定前缀dispatcher；必要Host Variant和Engine
内部名称转换分别记账。GodotJS亦有名称快照、Variant与回调工作，
不能描述为零拷贝或按两个self差额推纳秒。双方Signal binding self
均36，不支持把回调入站当已确定主因。

本包只删除“缓存命中→构造本次Runtime StringName→赋值增加拥有引用
→返回后释放”的完整中间寿命；Host必要Variant及Engine内部寿命
不删。它不改变scene的挂摘／free链，不声称填平其13.34%差距。

### 18.59.2 接受域、所有权和完整消费闭包

仅Windows可选speed中现有“实例、一个原始JS字符串、一个必需StringName
固定前缀、vararg、void/int返回”的完整签名族消费；当前三个成员，
不使用API名单。查询只读／移动**原512项LRU**的既有条目，没有第二
缓存、对象identity键、pin、租约、延迟驱逐或新ABI。

owner／disposed／isolate／空值／256代码单元上限、hash碰撞时的内容
比较保留。命中返回原条目StringName的短借用，更新原LRU及原命中／
碰撞计数；未命中不插入、不改计数／LRU，随后原拥有转换原样执行。
空optional仅在回退时构造StringName。复杂输入、额外变参、带后续
参数getter的通用native签名和compact完全保留原路。

借用不得泛化为“const参数可跨重入借用”。本族逐一读取的闭包为：
dispatcher→既有生成thunk→冷MethodBind解析／Engine receiver取得→
同步Typed Host；Host在method->call之前构造本地拥有Variant，之后
不再解引用输入。原godot-cpp回退同样先用名称构造本地Variant，再
进入emit_signal／rpc／call_recursive内部方法。冷ClassDB解析和
godot-cpp标准wrapper物化不进入JS或操作Runtime名称LRU；不得扩张
到任意用户原生hook，未来消费闭包变化必须重审。

固定V8的GetIdentityHash直接取EnsureHash，StrictEquals直接进入内部
严格比较，不执行用户getter，见[V8 13.6 api.cc](https://raw.githubusercontent.com/v8/v8/13.6.233.17/src/api/api.cc)。
查询返回后至必要拥有拷贝前，没有第二次名称插入、cache clear或JS
调用。list的splice不使条目地址失效。原生调用中可嵌套、驱逐或清空
LRU，但此时必要Variant已拥有名称；dispatcher返回后只读结果／
registry，不再读借用指针或条目。必须以清空／驱逐反例锁住最后读取
位置，不把保留一个未解引用的失效指针说成延长源对象寿命。

### 18.59.3 安全、五维成本和可证伪预测

对象generation／ABA、native-free、Ref／GC、turn-pin／Node journal、
关闭／reload与receiver错误合同不变；名称是不可变值，不是Engine
状态镜像。普通Callable的this、错误／返回值／一次执行不改。

性能删除中间名称的默认构造、拥有赋值与析构，但增加借用命中判断
和optional状态，miss多一次有界查询，不能预称净收益。包体无新
常驻表／每对象字段，增加共享查询代码及探针计数；两DLL实际字节
和栈构建后记录。平台仅Windows speed实施／验证，compact投影保持；
Android V8将来独立验证，微信／抖音WASM不执行此native分路，三冻结
平台不改产物、不构建、不验收。维护增加一个严格限定消费者的
借用入口及与原LRU比较语义的对照，不演变为通用借用协议。正确性
先完整生产借用函数的受控检查／坏算法反例、旧消费闭包完整字节
逆向与compact投影，再两DLL原门及完整非计时；
替身不代替真实GC／Host。

步骤预测：已热固定前缀调用不再构造／释放Runtime拥有StringName，
真实int／void窗口的borrow-hit计数各增1，Host调用、回调及结果次数
不减。miss、长名、碰撞、嵌套驱逐、断连／销毁、reload和通用后getter
拥有快照必须通过。机器码须核实热分路跳过整个拥有寿命。

Amdahl仍为S=1/(1−f×r+h)，f/r/h无独占实测；12个self不能当可删f，
也不承诺稳定追平。新正式须另获单次许可，不为该项定向补样，不以
正确性通过冒充净性能改善。GodotJS也可删除其冗余快照，不是独有
壁垒；产品价值仍须由普通API、TS兼容、构建诊断、热重载、自动
生命周期和可选包体兑现。
## 18.60 required-Object 完整入口保留签名：类型擦除实验（2026-10-20，已撤回）

**源码核验：** 原scene事务是new／挂接／parent identity／部分连接与
回调／摘树／free，不是单个销毁helper。当前挂摘的生成表已有57个
合格方法、7个共享签名；注册时已选定required-Object的固定native
callback，进入v8_required_object_native_method_call后却把该编码器
转成V8RawRequiredObjectInvoker，传给非内联通用entry。通用entry
再次选择raw／legacy分路，再由try调用这个运行时函数指针。GodotJS
的同阶段直接进入自己的MethodBind调用，不承担这层我方签名擦除／
恢复；它仍有ObjectDB、Variant转换和全部共同引擎工作。

这是一项确定存在的执行链差异，不是scene全部15.96%差距的归因。
93.144旧f9c1栈只能佐证当时调用者；当前c78a及修后实际机器码另核，
不继承旧self比例。pin容量仍64，persistent节点256；不能按“全部
命中pin”的假设整改，不调容量、预算或原业务表达式。CAS、名称、
更小载体、第四种identity缓存均不作为本包追加项。

### 18.60.1 完整步骤减法与一般适用域

仅在可选speed、原57方法／7签名的既有callback接线内，令编码器
作为无数据的类型化函数对象贯穿共享entry及try；不再把它写入热调用的函数
指针参数。原raw encoder空值、参数个数及元数据适用性检查完整保留；
仅空函数对象的非空比较可常量折叠，其调用可静态绑定／内联，是否实际
删除该选择与间接转运须核对机器码。不是按
Node、方法名、ID或benchmark特判，不新增逐API stub、PIC或计划表。

原控制流仍只有一份模板算法。普通／legacy及未满足该精确参数
形状的调用保留原通用entry；非Object、disposed wrapper、额外／缺席
参数和Host未执行的失败仍走原native fallback和错误顺序。原源码
冻结的cold选择器必须继续证明native spec相同、required_count=1、
首参数Object、void/value返回及合法默认类型；多候选／失效slot的
拒绝和旧callback epoch复核不删。模板实例只按7个签名，不按57个
方法或运行时receiver类型增殖。

不删token快照、canonical pair、record地址／generation／native失效／
类型、原首次pin位置和容量清理、Node journal／fused、Host ptrcall、
原计数顺序及完成检查。不修改构造、free、identity、孤儿自动回收、
Ref、Host／GC／pin协议或SDK。cold资格之外的伪造C++元数据不能被
静态入口信任；任意值decoder和原通用entry仍保留全部拒绝域。

### 18.60.2 线程、重入、ABA与回收证明边界

编码器是只含编译期签名、没有实例数据的空函数对象，不随arena／record状态改变，无新增根、
锁或缓存。私有Function Data仍用原slot／epoch编码和同一验证器；
保留注册期单目标及签名匹配，不能据编译期编码器跳过动态slot存活。
receiver／实参仍从本次wrapper捕获旧generation，先证明地址再解引，
原pair及pin阶段的顺序／副作用保持；不从复用record读取新generation。

该精确单Object快照不执行用户getter；原native调用及信号仍可重入，
故原调用后存活／generation、argument journal和回收屏障全部保留。
形状不匹配进入完整旧转换链，getter后的计划／对象复核不变。外线程
仍只走原native-free／Ref发布，identity同步撤销与原锁、取消销毁和
teardown barrier不动。不声称解决任意外线程绕过Godot约束memdelete。

### 18.60.3 五维成本、Amdahl与验证退出

- 性能：删除编译期签名被擦除后的选择／转运层。实际是否形成直接
  call／内联，以及还保留哪些调用帧，须由两实际产物与COFF核对；
  不以C++模板语法冒称机器码已减少，不以函数大小换算纳秒。
- 包体：只允许speed共享签名实例，compact完整预处理投影不变；
  实际DLL、代码／栈增量分别记录。没有新record字段、常驻对象缓存
  或更大的pin／journal。若出现逐API展开则拒绝，不让小游戏负担PC
  可选模式代码。
- 平台：Windows固定V8唯一构建验证；Android V8只列同等C++／Host
  条件的将来适用性，仍冻结。微信／抖音WASM无此native V8入口，
  不继承收益、不构建或同步；Apple／JSC／Node不进入本包。
- 维护／正确性：同一原算法的编译期／通用实例，不复制第二套对象
  validator。新增成本是cold签名资格、完整错误／fallback顺序与7个
  code shape的源码／差分／linked门；原断言、负例、业务和预算不减。

若同一有效负载中该可删层独占比例为f、实际删除比例r、新增代价h，
则S=1/(1-f*r+h)，理想上限1/(1-f)。f/r/h尚无独占计时，不能从
正式倍率或旧CPU样本填数，不承诺这一包独自闭合scene。参照也可
采用编译期签名，产品价值仍由兼容TS API、构建／诊断、reload、
自动生命周期、可选包体与长期稳定兑现，不把此技巧当竞争壁垒。

先封存c78a源码、两DLL／来源及完整原正式／失败保护。新门须让旧
入口在“固定签名不再擦除”断言上失败；修后必须编译完整旧／新
entry／try的受控差分，覆盖原普通、单／多Object、64满容量、class
错误、token失败、Host失败、fallback／getter和完成失败，全部原
外部事件顺序相同。cold形状之外仍测原通用算法；原坏算法负控制
不得改绿。再重建两speed DLL，原14门及两库各原25×40完整非计时，
核对实际指令与包体。无新正式成绩；正式测试另取一次明确授权，
任何原安全／错误合同不等价先修本包，不靠放宽门或扩大容量通过。

### 18.60.4 实际退出：全量准入失败，精确撤回

**实测：** 原14门及受控差分通过、机器码确实删除间接encoder，
release包体增加15,360 bytes，但cf28 release两次原300秒完整非计时
均超时，分别只有597／642与632／642快照；旧c78a在同预算对照
完整40轮及teardown通过。新probes原420秒通过不能转给release。
资源不足时新侧尚未启动的阻断保留，恢复后只接续未执行侧，无
正式测试、补样或预算放宽。超时独占根因仍未验证，不能将代码
步骤减少等同净改善，也不能据此推论模板技术普遍更慢。

**由实测推导／决定：** 本包不满足准入，不接受为性能整改。完整
源码／DLL／COFF／测试和两次失败归档后，精确撤回Runtime、四份
原测试及两DLL／来源至c78a／54a3；四个新增实验测试归档后移出
活动测试。原源码和两库哈希与实施前相同，无新增性能收益。
唯一状态93.148记录保护核对。不得使用当前编译缓存中新实验对象
解释旧c78a机器码；应使用精确旧COFF与旧MAP见证。另获单次
当前c78a／GodotJS完整CPU／V8栈对照许可，不重建或正式跑分。

## 18.61 Object调用事务按既有后处理策略分路（2026-10-20，实施事实见93.150）

本节基于93.149本次c78a双边业务窗口caller，不继承旧f9c1 self。
两目标均因最后merge超时未完整退出，整体诊断仍失败；业务窗口
取证不等于完整采集、调度资格或正式性能。场景本方701个强符号
binding self中，普通Object方法427、构造98、显式销毁97，尚不能
按差额量化正式15.96%差距。93.149许可不改Runtime／Host，本节当时
先设计、未实施；其后用户新许可的实施与验证只见唯一状态93.150。

### 18.61.1 删除的完整步骤与通用边界

源码4422的prepare_v8_fused_post_call_context在参数基础门之后，先
supports_fused_post_call、Object Host／session访问，再因既有
js_turn_journal_active拒绝fused策略。故当前journal调用仍执行了
不会采用的备用策略准备前缀。raw客户端本身已有static Host缓存，
不能扩大成“每次ptrcall都重新发现Host”。optional载体在拒绝路径
不构造数组，不能把其声明容量说成反复清零或性能成本。

下一包的单位是公共Object方法事务，不按Node、方法名、ID或场景
特判。仅speed将“准入／参数完成后的journal执行”与“原完整fused
备用执行”分到共享非内联worker：journal worker不携带fused工作区，
不调用fused能力探测／Host访问／备用策略安装；fallback worker保留
原完整行为。无Object实参签名的可用域须由真实模板参数及错误
路径证明，不能因当前get_parent为零参就做单API特判。

原7个raw encoder函数指针传递、默认参数初始化器与native ptrcall
保持；不复活18.60编译期编码器实例，不复制57套入口或引入PIC。
准入、token捕获、成对canonical验证、class、pin尝试／容量副作用、
返回identity及全部native后检查不作为本包删除项。只移出“这次
策略确定不用”的完整备用执行，而非降低生命周期合同。

### 18.61.2 线程、重入、ABA、回收义务

- 策略选择必须在本次所有可执行JS转换及其原计划重验证之后，不能
  把转换前journal观察跨过getter。required单Object内部字段快照无
  用户getter，但仍保留原地址、generation、epoch及错误顺序。
- mode仅说明本次不安装fused上下文，绝不是record存活或pin证明。
  native调用仍可重入／销毁／取消free；原post-call动态复核、Node
  journal写入、失效拒绝及fallback保持，不能假设调用后模式未变。
- worker只借用外层已拥有参数／结果和原record，不新增根或缓存。
  外层存储必须覆盖native与所有重入，原lease／pin／队列／关闭屏障
  完整保留；外线程只沿既有发布协议，不引入owner-thread无锁ObjectDB。
- 必须证明嵌套fused上下文仍栈式消费／恢复，journal调用不错误消费
  外层上下文；错误、默认、fallback和计数事件顺序与原算法一致。

### 18.61.3 五维成本模型、Amdahl与退出

性能删除的是备用策略的准备／携带，不是整个Object调用。新分支、
worker边界、寄存器溢出和代码布局可能抵消；机器码必须证明热
worker不再引用备用探测／上下文，也要分别列栈预留与实际内存写入。
不从self或函数大小推纳秒，不以“删掉步骤”担保净收益。

包体只允许按既有策略少量共享worker，不按API展开；实际.text／
DLL／栈增量必须重建后核实。不得增加record字段、identity缓存、
pin/journal容量或产品常驻表。compact完整预处理投影及既有运行
路线保持，PC可选speed的包体成本不得强加小游戏。

平台只实施／验证Windows V8；Android V8将来须满足同一生命周期
模式和编译条件才讨论，当前不构建。微信／抖音WASM不假设具有
该native模式，不同步、不继承收益；其它平台和引擎不进入本包。

维护成本是共享事务worker、嵌套上下文和错误路径的差分义务；应
复用一份原准入／完成算法，不维护第二套validator。原14门、完整
旧／新事件差分、破坏反例、两实际DLL及原25×40非计时必须过。
18.60已证明受控差分通过不能代替实际全量退出；任何前置失败均
先停止性能推进，不移转旧DLL或probes资格。

Amdahl仍S=1/(1-f*r+h)，f/r/h无独占实测。本包不承诺独自追平，
不拿701或427 self当可删f，不重新论证永久No-Go的通用+20%。
参照也可预选生命周期策略；本方价值仍由兼容TS API、构建诊断、
热重载、自动孤儿回收、可选包体与长期稳定兑现，不是这一技巧。
正式收益只能在前置通过、另获单次原合同许可后验证。

### 18.61.4 本次实施细化（2026-10-20，先于Runtime修改）

用户已批准Runtime实施、重建和原正确性／完整非计时验证，未批准
新正式性能测试。为避免在journal热路新增一次函数指针调用，采用
共享内联策略选择器：journal在既有调用事务中直接执行同一完成
函数体，完整fused备用策略经一个共享NO_INLINE worker执行。选择器
只把冷分支的函数体擦型，不擦型journal热调用；不是18.60的七签名
encoder静态化。五个原调用点的准入及完成正文各保留一份。

两个原snapshot调用点的fused token收集也移到备用worker，不能只
移出optional而把它专用的MAX_ARGS数组留在journal栈帧。已有token
调用点借用原数组。备用scope覆盖native调用、post检查、返回物化
及异常退出；必须在native调用之后读取fused_completed，不能把
调用前的null context跨过native。journal不push或pop TLS，原外层
上下文的消费规则由不变的raw客户端保证；嵌套／异常差分须核对。

实际机器码应证明journal分支不进入备用worker、不预留其payload，
并如实记录新增闭包、分支和冷adapter的代码／栈成本。即使这些
结构义务成立，也不预支净收益；原完整非计时失败不得送正式测试。

## 18.62 固定native调用借用生成期标量默认值，删除逐调用默认槽构造（2026-10-20，实施前设计）

### 18.62.1 实际源码差异与完整删除单位

**源码核验：** 当前GodotJS的普通Object方法经MethodBind.call进入
Godot binder_common.h的call_with_variant_args_dv。缺席尾参数指向
MethodBind已有default_values，不重新调用Runtime默认值构造器。
我方固定V8 signature、primitive及required-Object native传输则在
prepare阶段调用initialize_storage函数指针，在每次调用的实际类型
槽内placement构造默认值，再让该槽参与原局部寿命。它不属于必要
的receiver／Object实参安全准入，也不等于原生业务执行。

现有生成清单有108种共享默认表达式；其中bool／int／float共68种，
747个默认参数位置、477个native方法使用。三个输入种类按ABI类型
统一选择，不使用方法名、class ID、场景或跑分白名单。Vector／Rect、
String、StringName、NodePath、Object null、Callable及其它资源类型
本包一律保留原初始化／独立拥有合同，不因“看起来可平凡复制”扩域。

**本包删除：** 对真正缺席且具有生成期标量literal的尾参数，native
argv直接指向编译期只读、实际C++类型的bool／int64_t／double单元。
该次调用不再进入initialize_storage、不placement构造该默认值，也
不为它建立已构造局部槽的寿命。不是仅把初始化器改为内联；全局
literal必须为constexpr，不允许静态构造Godot对象、Variant或缓存
引擎状态。已有initialize／initialize_storage仍给旧通用／numeric及
复杂默认值路线使用；没有literal的metadata完整回退原算法。

只改原三处固定V8准备消费者及原生成元数据，不改通用call-local
容器、JS SDK、Host／引擎或业务负载。原参数快照、getter顺序、cold
资格、callback epoch、canonical对象准入、class、pin／lease、native
后动态检查、journal、identity及返回／错误合同全部保持。
显式undefined不是缺席，不得因此采用默认值；supplied argc拒绝／
default index及原nullable／类型限制不改变。

### 18.62.2 类型、只读、线程、重入、ABA和回收证明

生成一个speed专用只读标量default结构，tag与实际union成员同时由
constexpr类型化构造函数决定。生成器只为原严格解析器接受的三个
标量种类生成literal；constexpr失败必须编译拒绝，不在启动时求值。
原DefaultSpec追加可空literal指针，冷准入检查非空literal种类等于
该参数声明且属于三标量域；原连续index／initializer非空门仍保留。
热准备按编译期Kind取对应实际成员地址，不能以uint64字节重解释
double／bool，不能让错误kind或资源值走新路。

Godot原ptrcall参数是const void**；实际PtrToArg把bool转为值，
int64／double返回const引用，方法以值或只读引用消费，不是输出／
inout槽。当前cold fixed instance、签名／Host
descriptor及事务排除门保持。literal是const静态数据，native不得
写回；必须对照实际bool／int／double PtrToArg及重入调用核对，
不能以const参数表指针误证所有复杂参数都不可变。

没有新增JS句柄、对象根、identity表、arena字段或mutable cache。
literal寿命覆盖整个已加载Runtime模块，所有嵌套调用只读同一值；
不依赖当前record、session或generation，不跨GC保存native对象。
原方法计划及DLL卸载仍受entered-isolate／session关闭协议保护。
receiver／实参的native失效、ABA及回收仍由原算法证明；本包不能
把“默认值可共享”扩大成“对象可省验证”。资源默认值继续逐调用
独立拥有，避免早期释放／重入改写／线程共享的语义改变。

### 18.62.3 五维成本、Amdahl及参照补齐后的价值

- 性能：删除默认标量的运行期initializer调用和临时构造步骤，新增
  可空literal判断及只读元数据寻址；实际linked必须证明分支跳过
  完整initializer调用并直接取const成员，不能用C++写法或构造计数
  冒称纳秒改善。无默认值及显式实参不认领收益。
- 包体：仅可选speed增加DefaultSpec一指针和68个literal，预估表
  增量8×968＋16×68＝8832 bytes（Windows x64原布局假设）；实际
  对齐、ICF、代码和DLL增量构建后记录，不冒充精确产物增长。
  compact完整投影不变，不把PC可选成本强加小游戏默认产物。
- 平台：当前只构建／验证Windows V8。Android V8将来需独立确认
  实际标量ABI和readonly参数语义；微信／抖音WASM不执行此native
  V8入口，默认compact不携带本表；冻结平台不构建、不同步、不验收。
- 维护：共享生成规则和三处准备消费者，增加literal kind冷门与
  类型化读取、完整旧源逆向及嵌套／错误／复杂默认值回退的回归义务。
  不按API生成新callback，不扩大七encoder或LTCG变体。
- 正确性：默认值只有不可变标量；所有生命周期、错误及实际argc
  义务保持。原14门及两DLL原25×40完整非计时必须各自通过，受控
  差分／源码门不替代真实DLL，probes资格不转给release。

S=1/(1-f*r+h)，理想上限1/(1-f)。f/r/h无独占实测，不能从93.153
的binding self或正式13.80%差额填写；不承诺该包独自追平scene。
这不是通用稳定领先20%的重新论证。GodotJS本已借用其Variant
默认值，也可以实现同样typed literal；本方产品价值仍须由兼容TS
API、构建诊断、reload、自动生命周期、可选包体和长期稳定兑现，
不是这项技巧本身。

### 18.62.4 实施／验证顺序与失败边界

先封存14bc／6f49、原源码／测试／全部正式及当前CPU证据，再让新
源码门在旧实现明确失败。新门必须锁住完整三准备函数、冷准入、
实际类型、生成表达式和只读单元；逆向之后旧完整文件哈希／compact
投影不变，旧门全部负控制和旧fallback差分不删。

编译实际生产三准备函数、真实metadata／Godot ABI头；逐项比较全部
默认表达式、缺席／显式参数、partial／失败、复杂资源回退、不同
默认值／嵌套重入、const成员字节不变及原default index。错误kind、
把undefined当缺席、改写共享单元等坏算法必须被拒绝。三标量的
值／Host事件相同，只有本包明确删除的标量构造事件可不同。

随后只重建两speed Runtime，不重建Host；通过原14项实际正确性
以及两库各原25场景×40轮完整非计时／teardown，再核对真正linked
步骤、包体及保护输入。任何前置失败先修本包／诊断，不放宽原
预算、不删样本、不恢复失败为首次通过。本轮没有正式性能许可，
新DLL不继承14bc成绩；只有全部前置通过后再求一次原合同正式许可。

### 18.62.5 撤回决定（2026-10-21）

本节取代18.62的活动实施指令，前述设计与所有验证记录保留为历史。
用户接受建议：停止扩张默认值小补丁，精确撤回整套scalar literal
元数据／生成和三消费者分路，八份原测试恢复原字节，五新增实验
测试先归档再移出活动面。产品恢复实验前14bc／6f49，不撤回18.61
及其它既有成果，不改Host、GC、identity或冻结平台。

这是删除未证明净收益的复杂度，不是“18.62导致全部退步”的结论。
正式与正确性、linked步骤减法是不同证明；不能由少构造预报纳秒，
也不能由恢复旧DLL宣称当前环境已经恢复旧性能。实际撤回、来源和
测试只维护在唯一Windows状态93.157；93.156仍是历史d95d正式证据。

五维决策：不认领性能收益；移除本包实际包体增量；只恢复Windows
可选speed，compact及冻结平台不动；删除新增维护分支与接线负担；
所有线程、重入、ABA、回收与参数错误合同回到原完整算法。f/r/h仍
无独占实测，不填Amdahl收益，不重新承诺通用稳定领先20%。

后续必须沿完整Object事务区分参数转运与动态安全责任。构造本已
走raw construct_attached，单required-Object也已有原生argv路线，
不能把过去已删除的层当成当前优化目标；参照同样维护pointer map
与失效处理。没有证明可安全删除的完整步骤之前，不再为小helper
增开产品变体或申请一轮正式跑分。

## 18.63 共享调用控制快照：别名隔离与成本模型（2026-10-21）

### 18.63.1 已核验的问题与待证解释

实测（源码／14bc原COFF及对应DLL核验）：五个共享方法事务由
dispatch_v8_method_post_call_strategy在journal／无目标路线直接
执行body，在备用路线将body地址交给同步冷worker。五个body均为
引用捕获。声明零参且实际零参的Object返回实例中，frame只被初始化
为nullptr，仍在机器码中保留多段frame测试、参数扫描代码、冷策略
选择和13个地址的闭包组装。不是每次真的扫描了参数，更不能把未
执行的分支字节当作正式耗时或全部13.80%差距。

未验证假设：被引用捕获的局部可变指针／标量经过不透明冷worker
边界逃逸，限制了编译器常量传播和寄存器保存。需以同一MSVC、原
优化参数、完整生产TU对照验证；不得先写进根因结论。GodotJS普通
MethodBind事务没有这层后处理策略闭包，但仍有实际argc的Variant
转换、ObjectDB会员检查及原生失效处理，不能抄其较弱的孤儿保活合同。

### 18.63.2 限定实验、完整步骤与安全条件

先只在隔离证据目录编译原TU和机械变换后的TU，不改活动Runtime、
COFF缓存、DLL、Host或测试。变换只把五body在调用前已经固定的
指针／标量／V8 Local值显式按值传入；拥有资源的frame、typed_args、
validated、result输出、error与地址资格仍在原作用域／释放位置。
不能复制完整容器、Validated对象或变更底层记录状态读取时机。

目标不是再删一个默认值／分支helper，而是核验能否删除共享body
对不可变控制局部的“先取地址→形成可写别名→冷worker解引用”的
转运，并让已知零参数实例不再具备动态supplied-frame／fused路线。
若仅改变少数指令、增加复制／包体，或无法证明热路不再组装原层，
不升级为产品整改包，不为此申请正式性能测试。

五个消费者分别是direct typed、numeric typed、native plan、固定
signature、required Object。每个完整body的执行顺序、返回类型和
错误退出必须逐字保留；只允许显式捕获列表变化。引用输出／拥有
资源不可按值，指向资源的只读快照不得提前销毁底层资源。冷worker
同步执行，不保存body；其scope仍跨native、完成、返回转换及异常。
fused context仍在native之后读取，不能提前读取或删除嵌套raw TLS
消费。所有动态generation／native_destroyed、pin／lease、journal、
身份发布及自动回收仍由原控制流证明，值快照不是存活证明。原owner
线程与entered-isolate约束不变；不新增跨调用状态、缓存或回收协议，
也不据本实验省略ABA／重入后的原检查。

### 18.63.3 五维成本、Amdahl和停止条件

- 性能：原TU完整函数／重定位必须先与14bc旧COFF匹配，再比较同一
  五事务及全部声明零参族。引用改为值可能增加复制，只有实际指令
  才证明转运减法；栈／代码字节与self样本都不是纳秒。净性能未验证。
- 包体：本实验无产品增量。未来若进入产品，只限可选Windows speed；
  必须记录完整TU代码／冷thunk增减，最终DLL增量另测，不能把局部
  函数缩小冒充DLL缩小；默认compact的完整预处理算法必须不变。
- 平台：Windows V8仅作离线编译核验。Android V8同类C++写法是否
  获益未验证；微信／抖音WASM不因此取得资格。四平台均不依赖新的
  引擎功能，但优化选择仍须平台隔离；本轮不触碰三冻结平台。
- 维护：只允许五个共享捕获边界，不加逐API版本、静态签名入口族、
  LTCG变体、Host ABI或cache。增加快照／引用分类的证明义务；若
  必须重写body或保留复杂双算法才能成立，则停止，不扩大试错。
- 正确性：原body、输出写回、拥有寿命、getter顺序、异常和销毁／
  重入后的动态检查不变。隔离编译成功不等于语义或实际DLL通过。

S=1/(1-f*r+h)，理想上限1/(1-f)。f／r／h没有独占实测，不从formal
比值或双方binding self差额填数，不承诺该项追平scene。即使参照
补齐typed调用和这种编译组织，本方价值仍须由兼容TS API、构建／
诊断、reload、自动回收、可选包体和稳定性兑现，不以技巧独占立论。

本节只批准上述隔离编译取证，不批准产品接线或新Runtime执行；
后续若形成完整且安全的整改包，必须先补足具体捕获清单、完整旧／
新语义差分及中文实施决定，再改Runtime。原正确性和两DLL完整
非计时不可省略，正式性能／CPU采集仍须新的单次授权。实际进展只
记唯一Windows状态，不另建并行架构或性能结论。

### 18.63.4 编译核验后的限定实施决定

实测（隔离编译）：同编译器／原O2完整TU的42,982个函数及重定位
先与14bc旧COFF全部吻合。首次变换把ReturnValue误列为值捕获，
实际V8头的Set为非const成员，编译拒绝；保留原失败，只将此输出
恢复原引用后编译通过，不重编已匹配的原TU。两次均没有产品写入
或Runtime执行。临时源路径改变匿名namespace名字，原始比较不应
将这些重命名算作新增步骤；另作一一名字归一后核对完整闭包。

实测（COFF指令而非性能）：零参Object返回入口2332→1527 bytes，
共同栈预留616→488 bytes；原参数Object解析／动态frame扫描及
fused策略选择的引用消失。它的native／完成body仍是独立lambda，
498→474 bytes，没有删除这次调用，不能谎称整条桥接已消失。
single-Object共享入口1855→1015 bytes，保留pair首次准入及pin，
不再保留不适用的通用multi-Object准入循环；实际外层同样3063→
1482 bytes，不是把该循环搬进新worker。legacy多Object与fallback
仍有完整原算法。direct typed入口反而412→417，legacy required
栈1328→1344 bytes，这些新增成本必须保留，不只选有利函数。

由源码／编译核验推导：现在可实施的是共享调用控制快照的别名
隔离，不是发明新生命周期、再做逐API入口或删除动态安全检查。
它删除不适用参数框架与策略的实际传递／控制步骤，但未证明净
耗时或足以填平scene。按用户继续优化并在正式前征求授权的范围，
准许把已经编译的五处捕获接入Windows可选speed，之后必须通过
原正确性、两库各原25×40非计时及实际linked核验才可交付候测。
正式性能不在本决定内，也不为这项结构减法预报提升百分比。

具体值捕获：direct typed的isolate/context、实参指针和数量、固定
分路bool、original_args；numeric typed的isolate/context、method_id、
实参数量及original_args；native plan的isolate/context/registry、
借用span及refresh数量；fixed signature的frame指针、已完成的pin
bool、isolate/context/registry/spec；required Object的encoder函数
指针、direct_validated指针、已完成pin bool、实参数量及isolate。
其它原引用不变，ReturnValue／error／address_proof及所有拥有资源
特别保留原引用。完整五body只改捕获列表，精确逆向须恢复14bc
原完整TU SHA；不能放宽既有断言或改写旧oracle。

这些被捕获的控制变量在进入body前已完成赋值，body从不改写它们，
其地址也不是Host／native／JS的合法可写输出。底层record、frame
内容、argv、结果、journal、native_destroyed等仍是原共享对象，
并没有按值镜像进新状态。V8 Local只复制同一局部句柄引用，不创建
Global／根；span只复制借用指针和长度，不复制容器或NativeValue。
外层资源仍活到同步worker返回／异常展开结束。原getters发生在
快照之前，native之后的状态读取与TLS消费时间不变；原回收／ABA
证明不削弱。必须在原真实V8和异常／reload／GC门中验证这些边界，
不把COFF成功代替正确性。

## 18.64 模块源码的数据通道减法设计（2026-10-21，实施进度只见状态）

### 18.64.1 已核验的整链差异与因果边界

实测（当前9422／b6c6，完成事实只见唯一状态93.161）：原正式长期
合同在启动阶段触发384MiB Private Bytes上限，未进入60轮。另一次
独立有界阶段诊断确认峰值位于完整SDK的load_bundle_manifest窗口，
不是已经观测到的逐轮泄漏；但一次短诊断也不能证明没有长期泄漏。
启动峰值和正式方法／Signal的热循环是两种问题，不能相互归因。

实测（源码）：prepare_bundle_source_image为每个.js正文同时添加带
扩展名及不带扩展名的键；本次9个SDK模块共22693524 bytes，加entry
得到10个模块、20个source键。Godot Dictionary的深复制不等于每份
String正文都物理复制，别名在native侧也可能共享，不能由键数推内存。
但execute_bundle_source_image将整个moduleSources交给set_global_json；
V8Runtime::set_global_json确实执行dictionary_to_json，再拼接
globalThis赋值的JS源，并经evaluate_checked／Script::Compile／Run
把这份数据重新安装进脚本堆。JSON文本必须重复表达两种键的正文。
之后CommonJS loader再用Function逐模块编译正文，故前一道“编译
全量数据赋值脚本”不是模块业务代码的必要编译。

实际共同Host消费的GodotJS：bridge/jsb_module_resolver.cpp的
DefaultModuleResolver::load由FileAccessSourceReader读取单模块，
read_all_bytes_with_shebang只组装该模块包装，再compile_function
并调用evaluator；没有同样的全模块正文JSON赋值编译层。此源码
差异不等于已经测得GodotJS的相对内存优势，也不证明我方峰值的
所有字节都来自该层。原native source image、V8真实模块编译、
反射表及allocator保留成本仍存在，不能用峰值差额填组件成本。

### 18.64.2 下一完整整改包应删除什么、必须保留什么

目标是给内部CommonJS模块正文增加直接数据安装能力：在已进入的
当前V8 context中创建普通对象并安装String键／String值，不先生成
全量JSON赋值脚本，也不编译数据脚本；原逐模块Function编译保留。
这不是变更业务API、迁移GodotJS或增加identity／字符串缓存。能力
覆盖所有合法模块及任意正文／数量，不设类名、方法或benchmark白名单。
不是先裁小SDK、只加载本次Node3D或提高内存上限来取得通过。

原committed source image、cached-source rollback、manifest校验、
module cache／require归一化、entry及health check、候选提交／回滚
全部保留。传输去重不等于删除恢复用的native源码。通用set_global_json
的数值、对象字面量及错误语义不能未经证明全部替换；优先使用内部
模块数据操作，其他后端保持原实现。Windows可选speed之外不改路线。

安全证明必须先覆盖：owner-thread／entered-context，原safepoint与
JS-turn起止、前后drain及失败传播；V8 Local只在当前HandleScope存活，
安装后由原global持有，不跨reload保存借用指针。对象／record的
generation、native_destroyed、pin／journal、ABA和自动回收协议不动。
原字面量的__proto__特殊语义、键序、Unicode／NUL、global setter、
异常身份／filename、结果的ToString副作用及失败后的原global状态，
均须用固定V8和真实旧函数作受控差分；不能仅凭普通输入相同声称
所有语义等价。如果需要削弱这些义务，停止，不靠测试放宽推进。

### 18.64.3 五维成本、上限与验收决定点

性能：删除完整数据序列化／拼接／整图编译，不承诺具体MiB或毫秒。
原样式可能已有String共享，V8仍须编译SDK，不能从641.6MiB减去
247.9MiB就认领可删393.7MiB。正式热循环中这条加载层不执行，
因此对已预热API吞吐的本项Amdahl收益为零；startup／reload的
S=1/(1-f*r+h)中f、r、h无独占实测，不填数或承诺稳定领先20%。

包体：不新增生成thunk、静态API全集或持久cache，只允许一个共享
后端数据入口；源码小不等于DLL必小，若实施须报告两库实际增减。
平台：仅Windows V8 speed进入本轮实现／验证；Android V8理论上
可复用V8数据操作但未验，微信／抖音不使用该native V8入口，仍为
原冻结路线，不能继承Windows内存成绩。默认compact与冻结平台
不因PC优化扩大包体或构建矩阵。维护：单入口及旧传输回退，新增
语义差分／长会话证据义务，不扩散到每API或引擎／Host ABI。

如果参照也增加事务式reload和源码快照，双方仍都应避免把源码数据
整体二次编译。本方价值是可验收的TS兼容API、构建诊断、事务恢复
和自动回收，而不是拥有一条竞品永远不会补齐的技巧。

本节是完整Runtime单元的实施前设计，不是当前9422已修复或
已通过长期内存门。进入实现后将产生新DLL，不能继承93.160的正式
性能；必须保留原384／512MiB及32MiB增量门、两库原正确性／完整
非计时和3×60／30分钟实际验证，最后才进行新版本的一次正式对比。
未通过时保留原失败，不提高门槛、删模块或补样挑成绩。当前固定
产物的收尾结果仍只在唯一Windows状态93.161维护。

### 18.64.4 实施选型与语义边界（2026-10-21，实施前）

实测（源码复核）：旧赋值是非严格JS表达式，globalThis也可能被全局
词法绑定或getter替换。因此直接对Context::Global调用Set并不等价；
不能仅检查普通全局属性后宣称安全。选用内部set_module_sources操作：
默认后端及compact回调原set_global_json，仅Windows speed将String→
String字典按Godot原字符串排序直接创建V8普通对象／own data属性。
非String形状回退旧传输；String值的__proto__键按原对象字面量忽略。

赋值仍通过固定短函数执行globalThis[name]=sources并返回原{ok:true}，
用同filename、非严格模式和原context编译，不插入任何模块正文。
这是为保留全局词法解析、setter／非可写属性及异常行为的控制边界；
删除的是整图JSON生成、正文拼接和大型数据脚本编译，不宣称完全
消灭所有控制函数编译。函数不缓存、无新Global／持久表；真实模块
Function编译、别名和回滚source image不变。删除的数据脚本帧不会
保留原巨大正文所在的源码列号，错误类别／message／filename与赋值
顺序要保持；诊断源码位置的结构变化不算业务或生命周期语义削弱。

原前后drain、JS-turn、VariantCell释放、evaluationCount及返回对象
ToString的先后位置保持。数据对象在turn内创建但不调用继承setter；
赋值和返回值转换仍可能执行用户JS，必须继承原异常／重入保护。
所有V8 Local只在当前HandleScope有效；无跨reload借用。固定V8受控
差分须覆盖globalThis词法替换／getter、target Proxy、非可写和throw、
__proto__、键序、Unicode／NUL及返回ToString副作用，并用错误算法
证明反例可检出。实际Godot的reload／GC／原完整非计时另验，不把
替身或静态门替代真实DLL资格。

新增成本是单个短控制函数编译／Call和共享后端入口；原set_global_json
不改，核心只切换moduleSources这一调用。包体必须实测，新API热循环
Amdahl收益仍为零，启动内存能否低于原384MiB尚未验证。平台、维护、
参照补齐后的价值与18.64.3相同，不增加每API或第五条缓存路线。

### 18.64.5 只读UTF-8源码快照与转换期别名保持（2026-10-21，实施前）

实测：9d66完成原正确性、两库完整非计时与reload回滚，但原长期
批次在第五轮窗口因Private Bytes 442585088超过384MiB而拒绝；
其余两进程仅随批取消。一次独立五轮／首次reload阶段诊断正常
完成业务、2048 identity重建和清理，448102400采样峰落在
before-reload到after-reload窗口。该1GiB／120秒诊断不是长期
合同放宽或通过，不能证明长期无泄漏。

实测（源码／正文核算）：reload在关闭旧session前先prepare候选
source image，旧正文要支持cached rollback，确实同时保留两份
独立文件解码的源码。Godot String正文为UTF-32；本次10模块含entry
的规范UTF-8为22698957 bytes，UTF-32正文含终止符为90794756 bytes。
这是逐文件有效UTF-8／code point核算和固定引擎存储实现推导的
正文payload，不包括allocator、Dictionary、V8或临时解码，不等于
已经归因了448MB峰的全部字节。String的Dictionary深复制本身仍
只是共享正文，不能改口说每次duplicate都复制String数据。

实现改为仅Windows V8 speed保留FileAccess原解码／规范化，再将
正文存为私有PackedByteArray UTF-8。旧／新source image、全部模块、
别名、元数据、预检及cached rollback不删。特别注意固定Godot的
Variant::recursive_duplicate对PackedByteArray确实调用Vector::duplicate，
直接换类型后继续整图deep duplicate会造成新的多重正文复制，禁止
这样实施。共享clone必须仅把moduleSources正文视为私有只读值，
它的字典外壳独立复制；其余元数据仍原深复制，原键序保持。
无编码标志、非模块、compact及非Windows／非V8仍走原深复制。

只读证明：完整生产者／消费者闭包必须限定为prepare一次写入、
快照持有及V8直接复制；public snapshot只给摘要，不暴露原生字节。
V8只收到拥有自身存储的String，不返回ArrayBuffer或外部借用视图。
metadata隔离、失败不提交、文件变化后的cached恢复及所有原生命周期
检查都要保留。PackedByteArray的共享不能被误说成任意可写别名安全。

V8对同一原生正文块的两个文件别名只转换一次。为此只允许一次
set_module_sources内的临时native-buffer→Local<String>索引：正文
由当前const字典强持有，指针与长度共同验证，完成建图后在执行用户
setter前销毁；不跨HandleScope、context或reload保存，不增加Runtime
成员、Global、持久字符串缓存或对象identity缓存。它恢复数据图的
共享，不缓存引擎存活状态。空正文、Unicode／NUL、错误和独立buffer
不得错误合并；分配失败必须不发布半张图。owner-thread、ABA、回收
仍由原输入拥有期和V8复制合同保障，Node／Host协议不改。

五维成本：删除常驻UTF-32升格和源码快照的重复blob展开，删除别名
的重复V8字符串转换；编译真正模块仍保留。正文节省只能按实际字符
编码计算，不把payload差额当Private Bytes净收益；API热循环本项
Amdahl收益仍为零，启动／reload的独占f及净耗时仍未验证。新增一次
编码、少量metadata外壳和转换期索引，包体须两库实测。Android／
微信／抖音保持冻结与旧路径，不继承本轮资格；compact原算法不变。
维护成本是一个共享快照clone、一个私有字节分支和对应隔离／别名／
编码差分，不扩散到每API。即使参照补齐事务恢复，完整诊断、TS兼容、
可靠回滚和自动回收仍是产品价值，不以该存储优化声称永久性能护城河。

### 18.64.6 合法UTF-8文件直接进入只读快照（2026-10-21，实施前）

实测（93.162）：2823／15da原正确性、两完整非计时与八类reload回滚
通过，但原长期批次在进程1完成39轮、2／3完成38轮后拒绝；进程1
采样Private为416464896 bytes，超过原384MiB，其余按同批取消。
已记录各轮业务、2048 identity和待回收队列正常；未完成60轮／最终
清理，不能宣称没有泄漏。3进程在已完成重载后的Private同样上升，
不是只剩一个瞬时峰；原失败保留，不重跑2823，不启动正式性能。

实测（源码闭包）：我方prepare仍执行get_as_text().to_utf8_buffer()。
固定Godot FileAccess::get_as_text保存位置、seek(0)，get_as_utf8_string
先读字节，再String::append_utf8，最后恢复位置。append_utf8按输入
长度先分配UTF-32。实际共同Host消费的GodotJS resolver则直接读取
字节交给V8编译。当前13903276字节纯ASCII生成文件必经55613108字节
UTF-32正文逻辑表示（含终止符），随后又编码回原UTF-8；这是源码与
逐文件字节核算，不把OS差额分配给这层，也未证它独占全部增长。

唯一改造：仅Windows V8 speed模块文件生产者增加共享只读读取helper。
保存／恢复原FileAccess位置，按完整长度读取PackedByteArray；只在
长度完整、严格合法UTF-8、没有NUL、开头没有BOM时直接交给原快照。
验证器只判断字节形状，不解码、不重写正文、不按文件名／类／API
特判；ASCII和任意合法Unicode均适用。BOM、NUL、无效／截断UTF-8、
短读或超可处理长度均回原get_as_text().to_utf8_buffer()，保留原
剥BOM、遇NUL终止、替换及错误行为，不另造宽松错误恢复解码器。
异常输入可能多一次I/O，原方法本就不提供并发文件修改的原子快照；
不承诺增强此语义。正常输入只保留UTF-8字节读取与一个有界验证遍历，
删除整文件UTF-32构造及再编码这一完整层，不改实际模块编译。

正确性：验证完整1—4字节边界、最短形式、surrogate禁区和U+10FFFF
上限；输入被当前PackedByteArray拥有，验证期只读，无跨调用指针、
Global或cache。所有特殊输入回原FileAccess，位置须在成功与回退前
恢复；短读不能发布半张图。回滚快照、元数据深复制、临时别名索引、
safepoint／turn、GC／Host／identity及旧isolate释放顺序完全不动。
先编译完整生产helper，穷举Unicode标量及字节边界、对照固定Godot
解码事实与独立UTF-8 oracle，再做真实DLL原门与输入差分；受控模型
不替代真实文件后端、OOM、长期内存或净性能。

五维成本：仅共享生产者变更，无thunk扩张；合法输入少整图转码，
异常输入新增一次读取，实际DLL字节必须核对。纯API热循环Amdahl
收益仍为零，启动／reload独占比例与全部增长归因未验证。可选speed
启用；compact／非V8仍原分支，Android／微信／抖音保持冻结、不构建
或继承资格。维护成本是短的严格UTF-8谓词和一个位置／回退helper，
不是自建Unicode转换器；原Unicode错误策略不复制。参照已具备字节
读取，不把这项追齐说成永久优势；价值仍是完整TS API、诊断、回滚
和自动回收。新版本必须过原3×60／30分钟、384／512MiB峰与32MiB
增量全部门；若仍失败，只保留失败并重新定位，不能提高预算或拿
前39轮代替完整长期。实施前后唯一进度仍只在93.162维护。

### 18.64.7 客户端Dictionary移动赋值所有权修复（2026-10-21，实施前）

实测（源码、869b实际DLL反汇编、独立默认堆）：固定godot-cpp
6c9ee5d7的生成器为Dictionary保留“以复制实现移动”的既有语义，
但移动赋值只调用copy constructor，没有析构目标原值。869b实际
0x182fc30a0函数也确实只有该构造调用；相邻copy assignment则有
析构和构造两个调用。不是重生成源码后推测旧DLL含有缺陷。
committed_bundle_source_image接收duplicate返回的临时Dictionary，
确实选择该移动赋值，覆盖旧快照后丢失其引用；多个回滚赋值也触达。

实测（原869b诊断，不重采）：只做12次reload、不做对象业务，默认
堆的四种大型SDK字节块从各1块变为各13块，Runtime.free后各留12块；
Godot CowData的refcount/capacity/size三词及正文指纹均可在原采集
中核对。它们是HeapWalk返回的busy块，不是仅有Private Bytes曲线。
原分析器错用正文offset0，matchingSourceBlocks=0须保留，另外离线
按实际24字节header校对offset32/48，不为修分析器重跑目标。
由实测推导：旧快照覆盖泄漏足以解释每次reload保留一份SDK的机制；
尚不把全部OS增长、所有长期失败都独占归于此，仍须修复后原长期。

实测（参照源码）：共同Host实际消费的GodotJS使用Godot内部Dictionary，
其赋值调用_ref并处理旧引用及self assignment；它不经过本GDExtension
客户端生成operator=。这不是JsBradge与GodotJS必然的架构成本，而是
锁定客户端依赖的实现缺陷。不改引擎、Host、Node生命周期或V8 GC。

唯一修复：在原godot-cpp允许补丁链增加第二个小补丁，只改生成器
needs_copy_instead_of_move分支的移动赋值：self move直接返回；
非self先析构目标原值，再按原copy constructor复制源。保留源可用、
typed Dictionary信息及原全部构造/析构协议，不改成未初始化swap。
copy assignment和其它builtin生成结果保持；不在committed单点clear
或绕开所有右值，不创建新缓存、延后回收队列或source special case。
同步登记patch/result SHA和allowedDirtyFiles，更新旧patch数量断言，
原补丁链负例、基线SHA、内容校验和路径安全检查全部保留。

正确性：不同Dictionary即使共享同private也各持一个引用，释放目标后
源仍拥有该private；self move须在析构前返回，禁止自我use-after-free。
析构按引擎既有引用计数递归释放Variant/PBA；无新跨线程共享或裸指针，
无ABA窗口、weak变化或owner-thread放宽。以独立小GDExtension链接旧
库和新库，8次替换1MiB带标记正文，作用域结束检查实际busy块：旧库
末尾再赋空字典后旧库应残留8块，新库应归零；另外覆盖共享private、
自移动及源继续可读。copy替换对照末尾也赋空右值，因此旧库该项
预期残留1块，不误称这一用例完全没有移动赋值。
旧库失败必须保留为反例，不能只跑模型或只改源码正则。

五维成本：删除的是覆盖后永久失去释放机会的旧引用，不删除应有的
析构义务。正确实现比坏实现增加self判定及一次必要析构；不承诺热
Object/Signal调用提速，本项纯API Amdahl收益为0。全流程收益仅限
避免reload泄漏与相应内存压力，净时间及OS峰仍待实测。客户端库和
两DLL均须重建并记录实际字节，不以源行数估包体。没有新增thunk或
持久表；此正确性补丁本身不应是付费speed特性。Windows本轮验证，
Android/微信/抖音不构建、不同步、不继承资格；其它平台编译效果
未验证。维护成本是一个锁定生成器小补丁及真实ownership回归，
不是长期维护自制Dictionary。参照补齐热重载也不消灭TS完整API、
诊断、事务恢复和自动回收的产品价值；不以此承诺永久性能领先。

验证顺序：先保存869b/旧lib/锁/生成器，跑旧库失败回归；再改生成器
并核对生成结果仅Dictionary移动赋值变化，重建两库；原18源码门、
原14正确性、两完整25×40非计时、原reload与原3×60/30分钟长期均
通过后，才消耗本完整单元的一次正式speed对比。不能继续宣称原
1273构建输入完全未变；新增允许变更需逐项列出，原失败不覆盖。

### 18.64.8 先核验长期报告输出的整串复制（2026-10-21，仅诊断设计）

实测：9df4原长期1792594731116-172280完成三个60轮／30分钟及完整
最终报告。进程1/2通过原门；进程3在收尾Private435253248超过384MiB，
原passed=false，不运行正式、不将两个通过当作三进程通过。三个原
stdout都有完整报告，单份约10222370 bytes，其中finalHandles约
9835332 bytes；业务结束与实际清理计数另按原记录逐项核对。

实测（源码）：fixture最后先JSON.stringify(report)，再以%s格式化
成带marker的新String。固定Godot JSON::stringify构造完整String，
String为UTF-32；String::sprintf的%s分支向独立formatted追加正文。
因此可确定存在一份额外整串字符复制，但尚不把435MB全部归给它。
get_methodbind_ptrcall_report确实返回完整bindings明细，不能偷偷删
明细、改成summary或提前排除收尾样本。原内存门涵盖收尾，不能改绿。

下一步只用原完整报告做独立对照：固定共同Host、不加载Runtime，
旧版仍原JSON.stringify＋%s；新版先拥有相同JSON String，再printraw
固定marker、print该String，删除的完整步骤仅为marker格式化的大串
复制。两边完整stdout须逐字节相同，全部binding／session／清理字段
保留；另外用小的Unicode、数字、转义输入覆盖边界。每侧一次，独立
1GiB／120秒保护，非canonical、非API计时，不是重跑9df4长期。

正确性／五维成本：两次原生输出须只在原最终清理后执行，不能允许
其它日志插入marker与正文；若无法证明该顺序，就不采用两调用路线。
原数值格式与转义仍交给同一个JSON.stringify，不自建JSON编码器。
不改Runtime、Host、GC、identity、业务数量、原报告字段、阈值或统计。
DLL包体0、API热路径Amdahl收益0；诊断导出少一个O(报告字符数)复制，
只是控制面分配候选，不宣称API性能提升。没有新持有、线程或ABA，
String由脚本局部强持有到print结束。当前只验证Windows共同Host，
冻结平台不构建、不继承资格；维护成本是一处报告发射和字节等价门。
参照是否有此功能不影响TS API／可靠回滚的产品价值。

只有上述真实对照证明等价后，才判断是否应更改canonical发射源码。
当前不修改原长期脚本、不覆盖原失败、不重跑同DLL原长期；若要
采用新报告发射并重新资格验证，须明确解决与本轮一次／不重跑纪律
的冲突，不能暗中换输入后称原批次通过。唯一执行事实仍在93.162。

### 18.64.9 长期报告使用一个序列化String向两端发射（2026-10-30，控制面决策）

长期验证的最终report必须保留全部bindings、sessions及清理字段，OS内存门
继续覆盖收尾。最终disposed record增加固定布尔传输标记，在原disposed
时点生成timestamp，仅JSON.stringify一次；progress.store_line／flush后
保持close、owner.free、runtime.free顺序，随后单次print同一String。
原ready／cycle的_emit、GC／reload／identity和业务完全保持。

删除第二次完整序列化的遍历、排序、编码与大String增长，保留两端必要I/O
及UTF-8编码。不拆stdout两次写，不定制JSON编码器，不删报告明细或提高门。
String持有独立字符数据，Node析构后不再读原生报告；无新线程、ABA、cache、
弱引用或回收协议。解析器兼容旧marker、历史单key envelope及当前共享record，
严格剥固定外壳，再交原长期分析器；不修改原内存和业务oracle。

这是Windows验收控制面的减法，Runtime／Host／SDK及包体变化0，API热路径
Amdahl收益0，不认领API性能提升。全进程Private改善和当前长期资格须看实际
完整验收，不由String大小推全进程峰值。冻结平台不构建、同步或继承资格。
维护成本为一处收尾块、兼容解析器和完整payload回归；不形成竞品性能壁垒。

设计、原件与精确源码逆向见
[共享输出补充设计](../../artifacts/windows-v8-long-session-report/20261030-01/共享输出补充设计.md)。
本决定替代18.64.8两调用诊断候选；实际执行、失败及是否通过只见唯一状态。

## 18.65 required-Object 连续区间的 callback 环境准入复用（2026-10-22，实施前）

### 18.65.1 已核验的重复步骤与参照差异

**实测（现有完整栈、源码及当前COFF，不是新采样）：** 93.165的
scene链、现有CPU完整caller与9df4实际指令均经过私有callback解码、
`resolve_indexed_callback_slot`、required-Object共享前端及
`resolve_record_pointer_pair`。后者在0x9B调用完整
`record_context_valid`；这不是仅存在于源码的内联空检查。

私有slot解码已经通过`callback_context_valid`及slot字段验证，证明
当前owner线程、非disposed、registry存在、runtime epoch未耗尽、
捕获epoch有效且等于slot当前epoch和arena当前epoch。随后共享入口
只读取argc、元数据和receiver／argument内部字段，再进入pair；
这段没有JS属性Get、Host调用、native执行、分配record、pin清理、
session切换或队列消费。单Object原生／legacy传输共用此区间。
pair此时重新执行owner／disposed／registry／runtime-epoch环境门，
属于同一调用的重复环境准入。它仍须独立验证两个Object的地址和
tuple，不能把callback有效等同于receiver／argument有效。

实际GodotJS的`_godot_object_method`从私有External读取MethodBind，
通过Environment和ObjectDB取得receiver，再转换参数并调用引擎；
不能描述成无校验裸指针，也不以它省略的生命周期义务为删除依据。
本包删除依据是我方连续区间已建立的环境前提，不复制其生命周期。

### 18.65.2 唯一实现范围与安全证明

只在现有pair resolver增加显式callback环境阶段选择。默认仍完整
准入；只有共享single-required-Object helper在上述连续区间选择
CALLBACK_VALIDATED。原pair主体只有一份，compact完整投影不变。
不新增对象表、缓存、稳定record变体、永久有效位或Host ABI。

选择已验证环境时仍保留generation耗尽、当前epoch相等、双方非零
generation及上界、同arena、地址范围／对齐／槽边界、canonical全部
字段、namespace形状、native_destroyed acquire及原pin disposition。
未知阶段值退回完整检查。公共／多Object及其它未审查调用不选择它。

线程证明仅覆盖这两个私有caller闭包：owner／disposed／registry及
runtime epoch只能由owner在已排除的切换／关闭入口改变；外线程
仍可发布native death，所以原acquire及两record动态字段检查不删。
原生前后重入、参数getter的其它路线、pin首次发布／容量清理、lease、
journal、PREDELETE取消和回收门完全不动。地址proof不是存活proof；
旧wrapper的generation仍不得从已复用record反取。

### 18.65.3 五维成本、Amdahl与产品价值

- 性能删除整段第二次callback环境准入，不删除pair或完整生命周期。
  新增一个栈上阶段参数及分支；它们与寄存器／代码布局成本必须记账，
  不能把源码减少直接称为净提速。现有采样只定位caller，不提供该门
  独占纳秒，也不证明它解释scene或data的全部差距。
- 包体无新常驻表／record字段；可选speed增加少量共享分路代码，
  实际DLL、COFF和栈增量重建后记录。compact不支付新增参数或分支。
- 平台只实施Windows V8。Android V8未来须重证同一连续区间；微信／
  抖音当前WASM路线不继承native前提或收益。三冻结平台不构建或同步。
- 正确性先冻结旧完整三源／产物及原测试，用完整pair控制流对照旧
  接受域，覆盖错误上下文、epoch／generation、地址、native death、
  namespace、pin和失败输出。默认公共入口不得获得复用特权。
- 维护成本是一种明确阶段及一个封闭caller，不复制validator、不按
  API名字／ID／场景设白名单。源码门须拒绝把它扩到未验证调用者，
  或从阶段选择中删除dynamic Object checks。

Amdahl仍为S=1/(1-f*r+h)，f、r、h无独占计时，不能填入数值上限或
承诺本包追平。参照即使补齐同等安全与准入复用，产品价值仍须由
完整TS兼容API、构建诊断、热重载、自动回收和可选包体兑现，不把
这一减法当永久壁垒或复活通用稳定领先20%的No-Go目标。

实施顺序：先源码闭包／旧新受控差分及反例，再构建两speed DLL，
核对实际pair分路指令与新增成本，执行原14项实际正确性及两DLL各
原25场景×40轮完整非计时。前置失败不进入性能；不新增采集，不
重跑旧正式或长期。全部完成事实只记唯一状态；正式性能另获单次
用户授权，旧9df4成绩不得继承。

## 18.66 required-Object 原生路线删除通用输出投影层（2026-10-22，实施前）

### 18.66.1 删除边界与完整调用链

实测（源码、既有完整栈及ee45编译对象）：scene的普通Object方法链为
私有callback／slot准入→内部字段token快照→pair地址与canonical准入→
两份ValidatedV8TypedReceiver投影→pin／class→共享原生encoder→原Host
ptrcall→原Node收敛。pair与其消费者之间仍传递两份六字段通用视图；
原生encoder不消费native_ptr、native_ptr_slot等兼容字段。93.102／
93.152的编译组织实验没有消除此层，不能再靠inline／LTCG认领减法。

实际GodotJS的ObjectReflectBindingUtil::_godot_object_method取得receiver、
将实参转Variant，直接交MethodBind::call，再处理返回。它有ObjectDB与
类型检查，并非无校验裸指针。这里不复制其生命周期，也不删我方安全
义务；只让已经完成双对象准入的封闭原生路线不再格式化兼容输出。

拟删除的完整步骤：pair成功输出的两份通用视图组装／复制、共享前端
保存／传递这些视图及encoder从视图再提取原生指针。只覆盖生成签名
选出的单required Object、void返回、其余参数为既有字面量默认值路线，
不按方法名字、ID或benchmark场景设特例。原57方法／7共享签名不扩张。

### 18.66.2 唯一算法与安全证明义务

speed在同一个pair主体增加编译期“是否投影输出”，无输出实例仍调用
同一canonical字段检查，保留地址范围／对齐／页槽、epoch／generation、
registry／arena／owner_record、active、native_destroyed acquire及namespace
形状；pin disposition在同一成功点产生。完整输出实例保留失败清零、
双对象全成功后发布、输出别名语义。默认／未知context仍完整准入。
compact预处理后的完整三文件保持，不新增表、record字段或identity缓存。

原单Object共享helper保留首次argument pin在class检查之前、partial mask
与容量清理顺序。无输出原生路线只在准入成功后读取原token的record，
供同一封闭调用的class及原生编码；不是跨调用复用的stable-record变体。
从准入至encoder取值不得执行JS、getter、session切换、队列消费、record
分配或任意业务hook。pin容量清理只能撤去已失效的其它记录；其回收
调用Host显式detach，该受控回调不回Runtime、不执行JS。须用完整生产
pin／回收／Host detach闭包核验，不以“通常不重入”替代证明。

外线程可发布native death，原acquire及原完成检查不删；它不改record
的opaque class／engine ptr／generation。owner上的正常失效先撤销active，
没有JS／队列消费时不能把本次已准入的活record回收复用。native前先
捕获registry及实际原生实参，native期间即使重入、释放或复用，完成路径
只使用原token和捕获registry，不在native后从record补读这些字段。
不取消pin／lease／journal、自动孤儿回收、PREDELETE取消或原Host检查。

### 18.66.3 五维成本、反例与验收顺序

性能收益只定位为删除通用中间表示层，不把现有self样本、栈容量或
scene差额换算成该层纳秒。新实例／分支／参数及潜在代码布局成本另账；
实际linked必须证明无输出路线不再写两份视图，而非只看源码少了局部。
包体不增加常驻表／对象字段，仅可选Windows speed增加两种共享实例，
按两DLL和真实COFF记录字节；若只有转移步骤、没有删除，不进入正式。
Android V8需重证相同连续区间；微信／抖音WASM不继承本native前提或
收益，三冻结平台不构建不同步。compact投影不变也不是跨端已验收。

维护成本是一份canonical谓词、两个显式输出模式和一条封闭原生消费者；
不复制validator或引入第二套寿命协议。原全部源码断言／负例用严格限定
逆向保持，另以真实新旧生产片段验证新路径，不能用逆向替代新行为测试。
先在忽略源码副本编译旧新准入、失败输出／别名／未知context、pin清理及
全部57方法原生ABI／默认／嵌套反例，再接入Runtime。之后两speed库、原
15源码门／14实际正确性与各25场景×40轮完整非计时，失败保留且不放宽
预算。没有新profile或正式许可；全量通过后才请求单次正式Windows对比。

Amdahl仍为S=1/(1-f*r+h)，f、r、h没有独占计时，数值上限与净提速未验证，
不能承诺此包追平scene或继承ee45成绩。参照补齐同样能力后，产品仍需靠
完整TS兼容API、构建诊断、热重载、自动回收及可选包体模式兑现价值；
不以此制造永久领先壁垒，不复活稳定通用领先20%的No-Go目标。

## 18.67 同一identity表删除收拢：先验证完整墓碑管理层的可删性（2026-10-23，实施前）

### 18.67.1 完整事务对照与因果边界

**实测（源码／原证据只读核验）：** 场景的每个临时对象依次经过构造、
identity发布、addChild/getParent/removeChild和显式free。新对象已经直接
由原journal保持强根，不存在每次重装全部prototype方法或新生SetWeak再
ClearWeak的往返；当前原40轮场景的record页增长、Node Host query及销毁
入队为零。18.66确实删除中间输出，但保留了这些原有事务，不能用输出
字段少了就预报场景时间。93.169的双边原值没有证明本包场景净提速；
参照跨批变慢及布局／VM／环境的独占影响仍未验证，不将任何一个补成
唯一根因，不重采profile来替代源码分析。

**实测（已有7f99完整非计时，不是新采样）：** scene第2个窗口开始时，
现有identity表为1024槽、262活项、413墓碑；其后20480次发布／删除后
仍为262活项、416墓碑。其它窗口包含304、333、0个初始墓碑。完整序列
结束为2048槽、1活项、1437墓碑。这些是已保存的实际表状态，不说明
每个key的探测长度或该层纳秒。现有9df4完整栈在publication probe和
find_index有足迹；不将旧采样份额继承为10d7独占成本。

**实测（参照源码）：** 实际共同Host消费的GodotJS ObjectDB通过Godot
HashMap维护pointer到object ID。其erase收拢Robin-Hood探测链，没有我方
SLOT_TOMBSTONE和同容量墓碑清扫重建。参照仍加锁、维护ObjectHandle及
自己的失效语义，不能称其没有identity工作。当前我方是普通线性探测，
不能照搬参照“遇到离home距离为零就停”的Robin-Hood条件。

### 18.67.2 唯一候选与安全证明义务

先只改忽略目录中的现有arena副本，编译实际旧／新map函数，验证以下
算法与成本，再决定是否接入Runtime。仍然只有同一个外部pointer map、
同一vector槽、同一hash、同一mutex、同一record/epoch/generation和弱
wrapper；不新建第四种缓存、不改record布局或Host／GC协议。

仅speed在精确tuple删除成功后维护一个hole，顺环形线性簇走到EMPTY。
对每个后继占用槽，只有当其从home到当前槽的环形探测路径跨过hole，
才把完整key和entry搬到hole并推进hole；最后清空最终hole。判定为
((scan-home)&mask) >= ((scan-hole)&mask)。必须越过home距离为零但不应
移动的槽继续查后继，处理回绕／多home混合簇，不能留下不可达活项。
删除前的record＋runtime_id＋generation全部相等条件不变。

由此speed不再产生墓碑：可删除publication的首墓碑追踪／复用记账、
容量门的墓碑占用与同容量清扫重建。增长仍按原75%活项负载及原幂二
容量执行；真正增长／首次分配失败仍须失败，不能隐藏OOM。compact
完整预处理投影保持原算法；保留旧墓碑字段供compact及诊断兼容，
speed实际值应始终为零。没有扩大容量或预分配掩盖成本。

- 线程：原全部查找／发布／删除都由engine_identity_mutex串行。slot
  引用、index或迭代器不逃出临界区，lookup只复制entry；搬槽不是搬
  record或V8 Global。并发native-free仍同步失效、持原锁删同一tuple。
- ABA：只改变桶位置，不改变key、record、epoch或generation；迟到的
  旧tuple删除仍拒绝，同址新对象不被旧通知误删。原native失效和发布
  替换谓词、callback barrier、队列及回收gate完全保持。
- 回收：不释放native、record或wrapper，不添加root、借用寿命或延迟
  回收；erase中无分配、Host或V8调用。失败删除必须完全无副作用。
- 可观察变化：speed桶位置／墓碑数和因清扫导致的额外分配不属于对象
  identity语义；有空槽时不再为清墓碑分配，所以旧清扫OOM可能变成
  无分配成功。不能强行伪造旧OOM失败或删掉原OOM测试；旧oracle保持，
  新侧另证明真正增长OOM仍拒绝、原tuple／所有权事件保持。

### 18.67.3 五维成本、Amdahl与验收顺序

性能删除的是完整墓碑穿越／管理及同容量重建层，但新增删除时的簇
扫描、hash与entry搬移，不能宣称零成本或保证更快。隔离夹具须逐项
记真实生产循环的探测、搬移和分配次数，覆盖实际记录所见的活／死
比例、重复key周转及非理想碰撞。合成key不是原native地址轨迹，不
将步骤数换成纳秒或套用正式倍率。若仅转移工作且无可靠减法，停止
接入，而不是强推新的产品变体或申请正式测试。

包体：无新常驻表、record字段、第三方库或更大pin预算；原slot大小
与增长门保持。speed可选代码的DLL／.text变化须构建核对，compact
不负担此分支。平台：只构建Windows V8；Android V8将来须独立核验
相同整数／锁及调用者前提，微信／抖音WASM不继承native成本结论，
三冻结平台不同步、不构建、不验收。维护：一份通用环形删除算法，
增加跨home／回绕／OOM／旧tuple／并发串行及坏算法反例义务，不按
Node方法名或benchmark场景分路，不替换已有正确性断言。

先保存10d7两DLL与2201原保护输入；独立编译真实旧／新map及完整
publication，和无共享实现的关联容器oracle逐操作核对。必须覆盖
任意删除次序、连续回绕、混合home簇、同址新generation、拒绝删除、
重复发布／条件替换、真实vector分配失败和持锁并发；错误停止条件、
漏搬entry、丢tuple或删除其它记录的算法必须被负例拒绝。接入前
先通过此门；接入后原源码门／负例和原14项正确性、两speed DLL各
原25场景×40轮完整非计时／teardown及实际linked步骤核验，不放宽
预算。没有新profile或正式许可，全部通过后才请求一次原合同正式。

Amdahl仍S=1/(1-f*r+h)，理想上限1/(1-f)。墓碑层独占f及新增搬移h
未计时，不能承诺填平场景差距或把整条identity路径算成可删f。
GodotJS已经有删除收拢；本方价值必须由完整TS API、构建诊断、
热重载、自动生命周期、可选包体和长期稳定兑现，不能把基础表算法
说成永久壁垒，也不重新论证通用稳定领先20%。

### 18.67.4 隔离验证后的限定实施决定

**实测（受控生产代码，不是产品耗时）：** 原map与候选map的完整函数
经固定MSVC编译，独立关联容器oracle、环形混合home的120种删除次序、
随机操作／旧tuple、真实分配失败及持原锁线程world共374625项检查通过。
错误照搬Robin-Hood停止条件、无条件搬移和忽略generation三种算法均
被反例拒绝。compact整个TU预处理文本相同，外部完整publication未改。
最初预处理器只认speed条件和C++夹具auto类型错误留存，不属于Runtime
失败，没有因此改动产品或放宽断言。

262个持久key＋400个创建后删除的key＋20480次16-key重复周转的合成
world中，原实际map循环探测192531次，候选94929次；候选另扫描后继
1945次、搬移207次。两者均8次增长、1016次增长重建槽访问，均没有
本段同容量清扫。不能把被删除的一半map探测说成场景加速一半，亦不
宣称实际scene发生过同容量重建。它证明在保留存活对象、删除临时对象
的通用输入下，有真实墓碑遍历可删，而不是只改变helper组织。

据此仅接入上述同表删除算法；不修改其它调用准入、SDK构造分发、
Host、GC、record、pin或journal。删除扫描另限制不绕回原起点，即使
未来内部满表也能有界退出；正常75%门仍保持。先独立冻结五个完整
函数及compact投影，再保留原所有源码门／负例，经精确逆向维持旧
oracle，独立新门检验当前真实算法。实际DLL原资格及性能仍待验证，
不预支任何正式结果或把这条差异当全部剩余根因。

## 18.68 私有Object token按现有页表定位：删除热地址目录反查层（2026-10-23）

以下保留实施前成本模型和隔离纠正；实际接入、原全量资格、增量
成本及全部失败只见唯一Windows状态93.172。结构减法已验证，但
6974／8ae5尚无正式性能，不继承91fe，正式前须新单次授权。

### 18.68.1 已有整链证据、删除对象与归因边界

**实测（源码及原证据）：** 91fe的scene仍经SDK构造、现有arena／Host
发布、required-Object双对象准入、原生getParent／identity、预建Callable
及显式销毁。实际GodotJS使用自己的ObjectDB／对象品牌、Variant及
MethodBind，不是无校验裸指针；其较短边界不提供我方自动回收合同。
现有三方完整CPU将我方额外足迹主要定位在共享对象边界，canonical
pair、token读取、私有callback及保活／收尾多段都有足迹；不能相加
inclusive caller，也不能把旧采样百分比或缓存中断PC转移成91fe独占
纳秒。91fe和10d7的完整bindings COFF相同，18.65／18.66已移出的
环境门与通用输出视图不再立项；18.67墓碑层已删但未交付scene达标。

91fe已有probes的40个完整scene run窗口，callbackAddressFirstLookupCount
每窗均增加125696；该窗口含原诊断调用，不把总数全当业务或分摊
纳秒。当前JS Object token的首字段携带任意record地址，因此进入
原canonical判定之前，必须反查record_address_ranges、确定页、检查
边界／对齐／槽位。现有局部proof只避免同一次调用的重复查找，不能
消除下一次调用的首次目录反查。此层与唯一pointer map不同，不是
再次调整identity、map墓碑、GC频率、pin容量或单个Node方法。

**待证明的整层减法：** 私有token不再暴露任意地址，而使用既有
pages的页序号＋页内槽号定位；在V8输入边界以O(1)页表界限核验
取得record和临时页所有权见证，后续canonical／pin／完成链导入
该地址资格，不再恢复任意地址的全局目录归属。公开C++任意指针
入口仍完整查目录。不是把原检查无条件删除或将生命状态缓存进JS。

### 18.68.2 表示、线程／ABA／回收与原接受域

只在可选Windows speed改私有token首字段为对齐编码的
(page_ordinal * 256 + slot + 1)，零仍为tombstone；第二字段generation
继续原Uint32表示。JS对象仍为两个InternalField，不新增Global、
对象缓存、pointer map、引擎镜像或record类型。V8TypedObjectRecord
完整字段及布局不改；原map／mutex、Host ABI、native-free／Ref／
journal／pin／lease、PREDELETE取消、自动孤儿回收全部保持。

现有pages的拥有元素可包含只读owner及ordinal页头；record数组仍
固定256槽、不移动。现有排序地址范围附上所属页的只读指针，用于
冷发布的地址→locator编码。不是新增一张缓存或按API分路。每次
读token先检查owner线程、编码对齐／非零、页序号边界与页头一致性，
再从该页计算槽地址；不从任意传入地址解引用record或页头。只有
arena能在调用局部snapshot中写入私有页见证，原四字段原生构造的
snapshot没有见证，仍走原任意地址验证。copy只复制局部资格，不
跨callback、JS堆、队列或Host保留它。

导入见证必须核对snapshot.arena、页owner、candidate所在页范围／
对齐／槽位；之后才发布既有address-proof位和接收者页范围。公开
candidate／arena被改写不能借旧见证绕过其它arena的目录，导入失败
仍由原完整路径处理。页对象只在arena寿命结束释放；原entered-isolate
及调用关闭屏障保持，扩页只移动拥有指针vector，不移动页／records。
不把页归属资格当作active、class、epoch、generation或native存活。

canonical全部原字段、namespace形状、registry、owner_record、epoch／
generation及native_destroyed acquire检查仍执行；旧token在槽复用、
reload或同址新对象上不得复活。外线程继续只按原Host record与队列
协议失效／撤索引，不访问新V8 token。所有回收gate及原锁序不变。
缺失／错误generation、null字段及错误receiver的原拒绝顺序保持；
非零但越界的私有locator不得解引用，也不能提前覆盖原callback元数据
错误，最终由原对象准入拒绝。取消析构必须恢复原编码，不误写raw
record地址；原失效／恢复检查逐项迁移表示，不删除原断言。

### 18.68.3 五维成本、独立证明与接入条件

- 性能：删除合法私有token热链的排序目录反查，不删除canonical与
  实际业务；新成本是输入边界owner／页序号检查、页表读取及局部
  见证导入。冷发布增加一次locator编码，原生任意指针仍查目录。
  不能只报删除而隐去这些新工作；若实际linked仅搬家或引入更大
  通用框架，停止接入，不凭源码行数申请正式测试。
- 包体／内存：JS wrapper及record不增；页头／地址范围增加少量
  每页元数据，snapshot增加一个调用局部页见证指针。其对16槽通用
  参数工作区、栈页探测、两个DLL与真实指令的增量必须实测列出，
  不能把“每页少”当成“每调用免费”。compact完整预处理投影保持。
- 平台：只实施Windows V8可选speed，默认compact和三冻结平台不
  构建／同步／验收。Android未来须独立核对uintptr宽度、对齐编码
  与页寿命；微信／抖音WASM不继承native资格或收益。编码溢出必须
  拒绝，不截断；不能为跑分扩大页／pin／业务或资源上限。
- 正确性：先在忽略副本编译完整旧／新token、页分配及地址资格函数，
  对照独立locator oracle，覆盖空／最大值／对齐／越界、非单调页
  地址、所有槽、扩页、旧generation／epoch、跨arena、改写candidate、
  真实分配失败、取消恢复和原错误优先级。真实V8用例保持generation
  Uint32／错误类型、失效、GC／嵌套及异常；坏算法必须由反例拒绝。
  受控Host／队列不是实际并发证明，后续原14正确性全部保留。
- 维护：一份页定位／私有见证生产者；既有任意指针validator仍是
  回退，canonical主体不复制。显式列全首字段读写者、恢复及探针
  内省点；老源码门用严格差分逆向保持原全部断言／负例，新行为由
  独立门验证，不把逆向旧逻辑称作新token测试。

当前只批准进入隔离证明，尚未接入Runtime。先封存91fe／f6d1和全部
2722保护输入及旧正式／失败，再验证上述旧新接受域／反例；通过且
确有整层减法，才按同一算法接入、构建两speed库、检查实际linked／
包体／栈，完成原正确性和两库各原25×40完整非计时及teardown。
没有新增profile或正式采样许可；净性能另由用户新单次正式授权验证。

Amdahl仍S=1/(1-f*r+h)，理想上限1/(1-f)。现有查询次数与self只定位
可审查层，不能填独占f、h或预报scene纳秒／追平。GodotJS若补齐同等
安全和直接定位，该减法也不成为永久壁垒；价值仍由完整TS API、
构建／诊断、可靠reload、自动回收及可选包体模式兑现，不复活通用
稳定领先20%的No-Go。全部实施／实际结果只由唯一Windows状态维护。
### 18.68.4 隔离审查纠正：来源epoch必须在token中，而非从当前arena补写

**实测（真实V8受控反例）：** 初版只编码页号／槽号，虽然通过了快照
字段改写的跨arena检查，却没有覆盖“把A的真实wrapper交给B来snapshot”。
补入两arena不同runtime epoch、相同槽号／generation的完整入口反例后，
旧路径拒绝，初版提案错误接受（隔离程序exit41）；尚未接入Runtime，
91fe及全部旧失败保持。此前受控通过不构成来源隔离证明。

**实施前修正：** Windows x64首字段的高32位携带已存在、全局不重用的
runtime epoch，低32位携带对齐槽号并用低位2区分索引表示。V8官方固定
SDK允许2字节对齐的opaque pointer；不得解引用编码值。输入先核对编码
epoch，再接触页表。原generation仍单独捕获，不用record当前值补写。
源epoch耗尽继续原拒绝；没有额外全局表、随机cookie或JS可见状态。

为了不新增分配上限，超过低32位可表达范围的极大arena保留原raw对齐
record token（低三位0），不给私有页见证，继续原全目录验证；正常索引
token低三位2。其它低位拒绝；raw分支不能凭解码成功跳过地址验证。
真实record对齐须静态证明至少8，uintptr为64；compact完整投影仍不变。
该兼容溢出分支增加一次表示分路，不是新的对象identity缓存或新生命周期。

接入条件另增加：实际V8从epoch1到UINT32_MAX的高位往返、真实外国
wrapper、错epoch坏算法、raw溢出表示与任意地址拒绝。任何高位截断、
跨arena接受或raw误发布proof都禁止接入，不能通过减少负例解决。

### 18.68.5 隔离通过后的限定接入决定

**实测（受控，不是Runtime耗时）：** 修正后的固定V8默认／jitless各
29251项检查通过，包含真实外国wrapper、epoch高位往返、四个物理页
逆序、1024全槽、实际new/reserve失败、旧generation／失效及原canonical。
漏generation、越界页钳制、漏页owner、漏对齐和漏epoch五种坏算法均
由反例拒绝。旧／新canonical均执行4096次，目录查询4096变为冷发布
1024次；不把这项受控world当作正式scene指令数或纳秒。

据此只接入同一页定位算法及共享入口的地址proof导入。capture与导入
定义对绑定TU可见，避免新增强制跨TU转发；是否实际内联／新增指令和
栈必须由新DLL／COFF核对，不能据inline关键字宣称免费。普通原生指针、
raw溢出与无私有见证snapshot仍走原validator；canonical主体、角色、
post-conversion复核和pin／lease／完成事务不改。probe只迁移Object
token恢复表示；NativeVariant、RID、callback Data及其身份内省不变。

新独立源码门冻结完整三源／全部接线及compact投影，并编译实际新路径；
继承门经严格逆向保留全部旧断言和负例。两DLL和原全量资格仍待本轮
实际验证，任何失败保留，不预支91fe正式成绩；无新增profile或正式许可。

## 18.69 Object边界一次地址资格：删除可变快照的页见证转运层（2026-10-23，实施前）

本节先给出完整边界审查与成本模型，再进入隔离生产代码证明；不是
净提速结论。当前正式事实仍是唯一状态93.173，不能继承旧成绩。
用户本次只授权现有证据分析、证明后修Runtime、原正确性和完整
非计时；没有新正式或重复CPU／V8／硬件采集许可。

### 18.69.1 三方整链中确认的工作，不把计数当时间

**实测（源码／原快照／COFF）：** scene的每次新对象事务为构造及
Host发布、add_child、get_parent与既有identity返回、条件connect、
remove_child、显式free及原回收。真实GodotJS经ObjectReflectBinding、
外部ObjectDB、Variant／MethodBind和instance-binding销毁；我方是
生成签名／Typed Host、canonical、pin／journal和显式销毁确认。对方
不是无检查裸指针，且不能通过删掉我方自动回收或跨线程失效追平。

6974与91fe原40个scene窗口的80个run前后快照均为3页／768槽。
因此删除的是此处小目录上的查询，不能用大规模O(log N)优势预报
该负载收益。首次地址探针不覆盖publish_engine_identity_record、
dispose_validated_receiver、journal取消／回收等全部地址路径，
6974新增encode_record_locator的upper_bound也不在该探针中。
构造bind已有地址proof，写token却另从raw record反查同一目录；
随后watch／bind／root路径在部分物化入口仍无同一个局部proof。

输入方向中，6974先解码epoch／页号得到record和私有address_page，
再因公开candidate／arena可改写而核对页owner、range和alignment，
之后才导入原callback proof，最后仍执行原canonical。快照24→32B，
在16槽通用输入及refresh两个数组中增加256B。这并非纯减法。
显式free捕获了页资格却只把raw record／epoch／generation交下去，
其原地址查询仍在；不能由125696→20480推断这些完整步骤已删除。

独立四个原COFF单元（容器、native wrapper、runtime、字符串）中
1070＋1444＋2694＋845个同名函数的完整代码及重定位均与91fe相同，
虽然若干COFF文件哈希因非代码记录变化不同。容器业务不能直接
归因为新增Object解码；data还含GraphEdit属性及原时钟边界，需要
分开核对，不能将其整体差额派给一个Object helper或把布局影响当
已证实原因。未独立映射的函数不冒称实际DLL相同地址或耗时相同。

**由实测推导：** 上述已确认额外工作和不完整计数说明“删除过步骤”
不等于净成本下降；没有现有证据分配其独占纳秒，不能宣布已解释
全部9.17%差距或每一项跨批回退。下一修改只删除已能证明冗余的
整个地址资格转运／重复发布查询层，不继续为helper写法预报收益。

### 18.69.2 限定方案与安全证明义务

仅Windows可选speed保持现有V8 locator、同一record／页拥有vector、
pointer map／锁、弱Global和Host协议。将调用局部token变为24B的
只读四字段值：arena、candidate、捕获epoch、捕获generation。字段
为const，只有整个值的合法复制／替换，不允许保留旧页资格后单独
改candidate或arena。不加record字段、JS对象字段、常驻表或缓存。

唯一V8输入生产者继续在原位置读取wrapper generation；由arena
先检查owner线程、编码epoch、页界限、页owner／ordinal，再产生
只读token。raw溢出必须在产生非空candidate之前完整查原目录。
公开四字段原生构造同样先检验地址属于该arena；未证地址保留空
candidate。失败仍保留原非零输入的metadata错误先后顺序，不从
当前record补写generation或将外来wrapper归入本arena。

私有的已证明地址构造只允许arena的已审查生产点；独立门枚举
其全部调用，不向普通caller开放。由此非空candidate在token整个
局部寿命内都有arena地址资格，导入callback proof只需检查所属
arena、非空和index并发布原bit，不再存储／搬运address_page、
重新读取页header或重复算range／alignment。canonical、类型、
generation、native_destroyed acquire、pin／lease及后置复核不删。

页寿命沿用现有entered-isolate屏障：V8Runtime::dispose在IsInUse
时拒绝；arena只在isolate Dispose之后销毁。native-free及回收只
改原状态／generation，不释放页。因此address资格不是存活资格，
重入后原metadata和canonical仍按原位置复核。外线程不读页／V8，
只走原Host通知及队列。token只在既有调用局部／fused作用域复制，
不得跨队列、callback或arena寿命存放。

只读字段的完整值赋值采用先按值复制、再在原非const完整对象／
普通成员／数组元素位置析构并construct_at同型对象；不得const_cast
修改字段，不得用于base或no_unique_address重叠子对象。类型final，
当前使用点不含这些子对象；无引用指向被替换字段跨越重建。
依据固定C++20 N4861 [basic.life]/8的同型透明替换规则：
https://timsong-cpp.github.io/cppwp/n4861/basic.life#8 。仍须实际MSVC
验证自赋值、数组、optional、span、异常及非分配placement-array。

输出方向沿同一次wrapper发布的已有callback proof传递地址：将
proof中恒定256的receiver_page_slots槽位改存原拥有页指针，大小
不增；原pair需要的槽数从该固定页类型取得。encoder优先消费
这个已证页及原range，未知／无proof仍查原目录。构造、首次物化、
watch、bind和root使用同一局部proof，既不扩大信任入口，也不让
vector元素引用跨V8／Host调用逃逸。错误proof／range须拒绝或走
完整回退，不得凭mask直接接受另一record。显式free只复用本次
输入的地址资格，所有原ownership、取消析构、确认及回收义务保留。

### 18.69.3 五维成本与验收顺序

- 性能：移除页见证中间载体及其几何重证、冷发布重复目录查询，
  不是删除真正业务。输入epoch／页表核验仍有成本，raw原生构造
  增加一次地址资格，新的值赋值可能产生额外复制；必须核对完整
  入口实际指令与调用次数。若只把这些工作换地方，禁止接入。
- 包体：token目标32→24B，callback proof维持32B、record仍296B，
  现有页头／map不增。通用frame的结构预期减256B，但实际prologue、
  __chkstk、DLL／.text以新COFF／DLL为准；不由sizeof代替指令证据。
- 平台：只构建Windows V8 speed。compact整个预处理投影须相同；
  Android将来独立核对编译器／整数表示／寿命，微信／抖音WASM
  不继承native成本结论，三平台仍冻结，不同步、不构建、不验收。
- 正确性：先隔离编译完整旧6974／新生产片段及真实V8，保留原
  接受域、错误顺序、跨arena、generation／epoch、raw溢出、扩页、
  分配失败、复制、自赋值及失效负例。直接改只读字段必须编译失败；
  漏地址、漏epoch／generation、错误proof或raw资格的坏算法须拒绝。
  继承门只严格逆向本包，原断言／负例不变，新协议另独立验证。
- 维护：一个不可局部改写的局部值类型，唯一V8捕获与少量arena
  内部生产者；不按Node方法或benchmark分支，不引入第三方依赖。
  原所有调用者、取消恢复与probe仍枚举；不能隐藏只读赋值的语言
  前提、原生构造目录成本或无proof回退。

先封存6974两库、原来源与全部2776保护输入；隔离证明通过才可
接入上述同一算法。随后原源码门、两speed构建、完整机器码／
新增成本账、原14实际正确性及两库各原25×40完整非计时／清理。
任何失败保留且不缩业务／预算；新正式前再请求用户单次授权。
Amdahl仍为S=1/(1-f*r+h)，f和h未计时，不承诺净收益或追平。
GodotJS若补齐同等安全及地址资格，价值仍来自完整TS API、构建
诊断、热重载、自动生命周期与可选包体，不复活通用稳定领先20%。

### 18.69.4 实施与验证边界：不要将结构减法当成净提速

**实测（源码、实际编译和原正确性）：** 本节限定实现已进入Windows
可选speed；compact三文件的完整投影与6974相同，record仍296B，
局部地址proof仍32B。唯一V8捕获先核验owner线程，再读取可变session
epoch及页表；错线程原生捕获返回空token。owner线程的非零foreign
locator仍保留metadata错误顺序。raw溢出先完整核验地址，generation
始终来自wrapper；不从当前record补写。输入tuple变为24B只读整值，
删除address_page搬运及导入时页几何重证；构造／首次物化沿已有局部
proof编码、watch、bind、root，显式free复用本次地址资格。

原canonical、native_destroyed acquire、pin／lease、后getter复核、
Host销毁确认／取消、identity表／锁、journal及自动回收均保留。
私有已证地址构造的生产点封闭；原非法字段改写改为受检整值构造，
原断言及guard不删，另六类直接改字段／调用私有构造必须编译失败。
固定真实V8默认及jitless最终各37204项检查，十坏算法拒绝；新源码门
22项破坏反例拒绝。继承门精确逆向至6974及更早实现，不把逆向oracle
当作新协议证明。原16项源码资格及builtin-tag实际C++门通过。

**实测（机器码，不是耗时）：** ab51 release相对6974减少42496 bytes，
.text虚拟字节减少43648。snapshot入口491→519B、冷encoder405→470B，
并非所有入口变小；带snapshot的decoder343→208B、共享Object dispatcher
1487→1289B。冷bind 708→816B、两类物化342→513B及1319→1536B、free
562→588B的增长同样保留。不能相加这些代码字节，换算整条链独占纳秒。
145个选定COFF函数中55个映射到真实两版DLL；原pin／native-free／回收
主体及canonical完整COFF代码、重定位不变，canonical独立DLL副本未定位。
两侧2962个相关模板函数的有界扫描没有新增chkstk；165项栈候选变化
不是总栈证明。两16槽数组的结构容量减少256B，也不是每次少初始化256B。

**实测（完整业务，附条件）：** 最终ab51／1450原14组实际正确性通过。
probes首次原25×40、642快照、420秒／1GiB门及清理通过。release默认
调度首次300秒门超时，停在第27轮附近，未生成完整report；失败保留。
封存6974的一次隔离旧库对照完整通过，活动DLL未交换。随后只将ab51
子进程设为正式合同已有High／0xfff，保留原计时器、内存监视和原业务，
300秒／1GiB内完整25×40及清理通过。设置在创建后立即核验，未延后
原300秒计时器；这是显式改变的验证环境，不能把首批说成全通过。

probes 160个窗口的原16项业务／安全计数逐项与6974相同；scene首次
目录计数仍20480、Node query仍0，新增free地址复用恰对应20480次，
不能据此推该目录以外全部操作的成本。release固定调度完整报告与
6974逐字段相同，release不存在的pin探针字段仍记为不存在，不当0。
两库各43个业务／prepare／cleanup函数原文、17份SDK、40轮／25项
结果和清理均独立复核；所有clock调用保持0。

**由实测推导：** 6974的探针减少没有涵盖冷编码、free等全部地址工作，
且新增32B载体和重复几何验证，所以不能以计数减少证明净场景收益。
本轮删除的是上述真实中间层，不是改GodotJS路线、删安全或单API特调。
**未验证：** 默认调度超时与此前跨批其它项退步的唯一原因；High条件
通过不证明调度是唯一原因，更不证明Runtime已提速。新库尚无正式性能，
不继承6974／91fe成绩。完整身份、全部失败及执行保护只见唯一状态93.174。

## 18.70 本轮只读对照及重复方案误启动撤回（2026-10-23）

本节不是新的Runtime实施许可。18.69的实际正式结论只见唯一状态
93.175；当前仍为ab51／1450，不继承或预支任何提速。

本轮按原证据复核ab51与6974两批10000个原值、双方实际输入和完整
构造／方法／identity／Callable／销毁链。普通方法及data的上界变宽
与平均值同步退步不是同一事实；测量期间资源首尾点显著变化，仍不
足以唯一确定分页、GC、CPU频率或某段Runtime的独占因果。

审查中误把纯标量默认值借用重新当作新方案，写入三个源码文件；
重读完整18.62.5及93.157后确认它已被明确撤回，没有新依据可复活。
这三份未构建修改和拟议设计完整归档至
artifacts/windows-v8-scene-transaction/20261023-01/withdrawn-repeat。
随后只逆向本轮确切差分，恢复ab51原始源码字节，不碰其它成果。
没有生成、构建、Runtime执行、正确性／非计时重验或正式测试。
这次误重提不是产品改进，原18.62全部失败及撤回决定保持。

没有确认主要独占成本及可安全删除的完整层以前，不为默认值、
小型token／metadata helper继续增开变体或申请正式跑分。现有旧
CPU／cache栈只能对应其真实旧DLL，不能移作ab51的热点份额。
实际逐项来源、审查结果和保护仅见本轮证据及唯一Windows状态。

进一步审查的纯字段getter也没有成为本轮实施方案。Node.get_parent
的函数体虽只返回字段，但不能把它、const或固定API签名提升为整个
Host调度／原生调用／返回物化区间的无重入契约。现有Typed Host ABI
没有提供该效应保证；不得据此删除lease、后置存活检查或Root协议。
只给某个Node API白名单、扩Host合同或重新设计保活均不在本轮
已证明的Runtime减法内。现有完整非计时窗口中的pin容量回退事实
同样不是独占成本，也不是调整容量或取消pin的安全许可。

## 18.71 普通Object方法移除通用callback-slot转运层（2026-10-25，先证明再实施）

本节承接唯一状态93.177的当前ab51完整栈，不再采集、不继承旧DLL
成绩。此时尚未修改Runtime；下面是待固定真实V8差分证明的限定方案。
不是删除Object生命周期协议、复活静态签名、扩大Fast API准入，亦不
把元数据helper的样本数当作已解释原正式scene慢11.59%的独占成本。

**实测（当前源码和当前完整栈）：** 普通生成Object方法的Function
Data是BigInt(epoch,index)，每次回调须解码、查append-only vector、
检查slot index／owner／isolate／kind／role／墓碑／epoch／payload，
然后才取得本来已经由context拥有的dispatch及唯一method。GodotJS
此处直接取注册时的External MethodBind，但它仍另有ObjectDB、参数
转换和返回转换，不能说参照无安全检查。当前scene的indexed resolver
有44个互斥self样本；它不是44份可删时间或整层Amdahl份额。

### 删除范围、通用覆盖及不能删除的职责

只在可选Windows speed模式，为disposal_mode=NONE的普通生成方法，
让私有Function Data直接保存现有dispatch指针与captured epoch。
删除这类方法的通用slot分配／membership登记，以及热链的BigInt
编解码、索引vector和slot字段校验整段。不是另建Object identity表、
per-thunk PIC、NativeObject stable-record变体或脚本堆引擎状态镜像。
两个既有注册入口仍通过原add_direct_method_candidate证明单目标；
实际class、method_id和公开名字共同决定同一逻辑身份，不按跑分API
名单选择。构造、属性、Signal、销毁方法及compact完整保留原路线。

不能把“不可变元数据”当作回调永不失效。旧factory会先激活同一slot，
后续Data分配失败则将它墓碑化，已经发布的旧函数也随之失效。
因此现有dispatch增加一个speed专用发布有效位；仅实际factory激活，
失败撤销，不能在candidate幂等登记或重复名字跳过时提前激活。
它只承接回调发布状态，不承接Object存活、Host状态或GC所有权。
getter之后仍重新检查此状态及原plan／method／class相等；原错误先后、
receiver／argument canonical、generation、native-free、pin／lease、
Node journal、identity map／锁、PREDELETE取消及自动孤儿回收均不减。

### 线程、ABA、回收与输入边界证明义务

只有两个封闭注册点生成该私有Data，只有原注册Function Data消费者
可使用直接指针分支。公共任意值decoder继续slot membership验证，
不得将普通JS对象、receiver或参数提升为可信Data。读取dispatch前
必须先检查owner、disposed、registry、epoch耗尽及captured epoch与
当前epoch一致。实际全局epoch分配不复用、不回绕；reset释放dispatch
前必先disposed=true。因此旧context、已释放dispatch或跨arena旧Data
应在解引用前拒绝。有效位及metadata只由原owner线程写，不新增锁或
放宽原线程合同；V8负责私有Data可达性，dispatch仍由原arena拥有。

隔离真实V8差分必须覆盖同身份再次发布成功／失败、失败后恢复、不同
身份互不撤销、getter重入改变epoch／销毁session／发布失败、旧epoch
在metadata释放及地址复用后拒绝、owner／registry／耗尽、GC与两种
V8执行模式，以及公共任意值入口拒绝。原通用slot负例原样保留，新的
独立反例须能识别省略有效位、错epoch、提前指针读取及getter后不复核。
隔离模型不等于真实Host／GC并发；之后仍须原14组实际正确性和两库
各原25×40完整非计时，原预算、sink、轮转及清理不变。

### 五维成本、Amdahl和产品价值

性能：删除的是普通Object方法统一适配层，不声称删除整个方法事务。
新增两内部字段V8对象替代BigInt；须检查linked代码确实绕过索引slot，
不能从源码行数、44个样本或字节数换算净纳秒。可删f及新载体开销h
尚未验证，Amdahl仅能写为1/(1-f+h)，不能承诺本包追平或固定百分比。

包体／内存：只在speed增加factory／decoder及dispatch有效位；compact
的完整生产预处理投影不变。减少普通方法的原生slot与索引登记，但
私有V8对象相对BigInt可能增加堆成本；须记录两库真实bytes、dispatch
布局和完整非计时内存，不用结构sizeof相减冒充完整总内存收益。

平台矩阵：仅Windows V8实施和验证，不碰Android／微信／抖音。方案
本身不依赖JIT，但不因此授予其它三平台能力或可用性资格；后续仍须
逐平台证明V8封装、指针字段和epoch合同。小游戏继续保留compact选择，
不能把Windows可选speed包体转为跨端默认负担。

维护：复用原dispatch、原epoch及Data模板，不引入第二套对象协议；
新增发布有效位和私有消费者封闭性是明确维护成本。新源码门与真实
V8差分独立证明本包；继承门只能精确逆向已审查差分，旧hash和负例
不变，不能靠放宽测试放行。若参照也补齐此能力，本包无独占壁垒；
产品价值仍是Godot TS／JS完整API、可选包体策略、自动安全生命周期、
诊断／热重载和长期稳定性，不恢复“通用稳定领先20%”承诺。

本轮证据封存于artifacts/windows-v8-method-callback-payload/20261025-01。
实际实施、失败、正确性／非计时及产物身份只回填唯一Windows状态；
正式性能仍须用户新的单次授权，不能让新DLL继承ab51成绩。

实施中的可见性修正：callback_context_valid原为arena私有成员，初次
release编译明确拒绝binding直接调用（C2248），没有生成新DLL或运行
业务。保留该失败，不将通用验证器改成public；在arena内增加仅speed
的registered_method_callback_epoch_valid，复用原私有context检查并
补captured epoch相等。冷factory先检查owner再读取当前epoch；热
decoder在读取dispatch前经此入口。隔离夹具亦保留private访问边界，
重新编译实际正文及坏算法；旧Object／Host／回收协议不变。

## 18.72 固定native调用删除通用receiver转运载体（2026-10-26，实施前设计）

本节承接d4df原正式之后的完整scene审查。正式事实只见唯一状态
93.179；不重采栈、不继承ab51的份额或将本包预报为场景已达标。
只改Windows可选speed内部表示，既有Host、GC、identity map／锁、
record、pin／lease、journal和孤儿自动回收协议保持。

### 源码责任和删除的完整层

**实测（当前源与COFF调用关系）：** scene仍完整执行构造、挂接、
getParent／identity、可选connect、摘除、free。d4df与ab51在以下
固定native载体上相同：canonical首先产生ValidatedV8TypedReceiver；
V8端再将其投影为JsBradgeValidatedObject，塞入包含registry、完整
receiver、Object参数span及method_call_kind的JsBradgeNativeValidatedCall；
跨TU的prepared kernel只取registry及jsbradge_validated_engine_object
解析出的引擎指针，再调用原Typed Host。固定回调的参数prepare
只使用registry和Object参数span，不读取receiver或method_call_kind。
当前COFF中952个固定／primitive本体或lambda仍引用这个载体ABI，
这不是952次动态调用或952份独占时间。

GodotJS在普通方法中直接将已验证Object指针传给MethodBind::call，
没有这一层Runtime调用载体；它的ObjectDB校验、Variant参数及返回
转换仍存在。不能由其源码更短或双方self样本差额得出本层的ns。

**限定方案：** 固定native回调的参数prepare改用只含registry与
Object参数span的借用视图；primitive无需该视图。prepared kernel
增加内部speed重载，直接接收canonical已产生的registry和引擎指针。
删除固定回调的完整receiver复制、resolved／native_ptr／slot／class
投影及跨TU后的通用引擎指针再选择。数字ID／通用native入口仍保留
原完整校验和载体，并经同一实际Host调用体；compact完整投影不变。
不新增生成签名、逐API thunk、PIC、对象缓存或另一套参数算法。

原参数codec只把其Object上下文类型模板化，算法不复制：OBJECT仍
要求registry、resolved、范围和class兼容，其它Kind按原类型算法。
固定view故意没有receiver／method_call_kind；任何代码重引入这些
读取必须编译拒绝。输入mode／value getter的原观察顺序及descriptor
权威保持，不能因native Callable带内部字段就跳过envelope或重入复核。

### 安全、线程、ABA与回收

1. 原callback Data／epoch、参数快照、getter后metadata复核、canonical
   receiver及Object实参准入、class／argc／descriptor检查全部保留，
   只是最后跨层输入改为已得到的值。不能从新重载的签名反推任何
   公共任意值可以跳过准入。
2. 固定入口的canonical保证engine_object_ptr非空，故原通用helper
   必走该字段，不会读取native_ptr及native_ptr_slot后备字段。新重载传同一个值，
   不再读record，也不创造native存活保证。转换失败／stale metadata
   ／错误receiver必须在原位置拒绝。
3. lease、turn pin和Host返回后的动态失效／generation检查原样保留；
   不改变record复用或关闭屏障。重入释放旧对象、回收队列、ABA、
   PREDELETE取消、Ref返回槽及异常展开的所有权和错误路径不变。
   参数视图和raw指针都只在原callback栈内借用，不缓存或跨线程发布。
4. prepared kernel的原dispatch／Host计数在同一实际Host调用前各记
   一次，错误写回及返回值所有权保持。通用入口的适配须核对真实
   调用次数、计数顺序、寄存器及栈成本，不能预设编译器一定尾调用，
   也不能把移动工作说成删除。原engine-pointer选择只读三个后备字段，
   不分配、物化wrapper或调用JS；适配中的先后调整不新增可观察重入。

### 五维成本、Amdahl及验收门

性能：目标是删除整个重复receiver载体与再选择，不是取消安全准入。
原canonical输出、参数转换、getter、native方法、identity和回收仍有
成本。必须比较d4df实际COFF与新链接产物，确认载体写入／旧ABI调用
确实消失，并列出新增参数、尾转发、栈及代码增长；不由结构字节或
原值比推组件ns。f是该层真实独占份额，新增开销h未知，Amdahl仅为
S=1/(1-f+h)；没有“本包必填平6.89%”或通用领先20%的承诺。

包体：只在可选speed增加参数借用视图及内部重载；没有每API扩展。
compact整个相关源的预处理投影须与d4df相同。view／旧载体的实际
sizeof和offset、两个DLL的真实bytes及机器码须实测，不把栈容量
相减称为初始化量或净内存收益。

平台矩阵：只构建和验证Windows V8。Android V8未来需独立确认
ABI／编译器／指针表示；微信与抖音的WASM／宿主路线不继承native
结论，继续保留compact选择。三冻结平台不修改、同步、构建或验收。

维护：一份codec算法、一个实际Host调用体，通用旧入口保留为适配。
新增负担是内部重载的信任边界及参数视图无receiver的编译约束，
必须由独立完整生产差分和破坏反例锁住，不靠放宽旧断言通过。
若参照补齐同等能力，此项无独占壁垒；产品价值仍须由完整TS／JS
API、可选包体、构建诊断、热重载和长期稳定性兑现。

实施前先封存d4df／f430及原输入；隔离编译完整旧／新生产prepared
kernel、codec与固定调用段，对照全部类型、Object参数、默认值、
Host成功／拒绝、计数、异常与嵌套；错误registry／错误引擎指针／
重复Host调用等坏算法必须被识别。旧门只作本包精确逆向，原hash、
断言及负例不减，新路径另独立检查。之后原全部源码门、两speed库、
原14项实际正确性、两库各原25×40完整非计时及退出清理，原预算
和业务不变。任何失败保留；新正式性能前另请求用户单次授权。

## 18.73 零实参固定调用移除临时record保活事务（2026-10-26，实施前设计）

本节承接bb57正式未过scene门后的完整对象周转源码审查。正式事实只见
唯一状态93.181；不新采集，不从旧栈样本差额换算纳秒，不继承旧DLL成绩。

### 完整链、真实成本与适用范围

**实测（源码及已有完整诊断）：** 构造仍经construct_attached、原record、
identity map发布和V8 Global绑定；add/remove仍经required-Object准入、
同一Typed Host及journal；free仍经原tombstone、Host确认、队列和回收。
GodotJS也执行节点分配、命名、树通知及instance binding，不能删除这些
引擎职责。当前scene没有逐次Host Node query，也不是全局Signal扫描。

原25×40非计时的40个scene窗口均有64个存活turn pin，窗口内pin新增／
复用／清理扫描皆为0，fallback各64197；不是新采样或时间份额。旧完整
ab51调用栈实际命中过fixed Object返回回调、acquire/release lease及其
回收检查；其后bb57没有改这段保活算法，但旧份额不移给当前DLL。

固定native回调中，声明零参数且实际零参数的唯一封闭入口已经使用
FrameMayBeSupplied=false：没有参数getter、Object参数、record派生参数
槽、借用输出descriptor或fused目标。prepared Host只收到准入时复制的
Engine指针，以及独立的返回存储；Host返回后先核对捕获token，再物化
返回值。没有原record成员引用跨过Host边界。GodotJS普通方法没有这个
Runtime record lease事务；它仍有ObjectDB、Variant和返回转换。

**限定减法：** 只在这一编译期封闭调用族移出临时V8InvocationLease
的申请、CAS递增／递减、RAII收尾及其try_recycle调用；原新建turn pin
的尝试和已有pin复用全部保留。无pin完成路径改为使用
原captured epoch/generation和已拥有地址资格的完整canonical resolver，
保留owner/disposed、native death、generation、registry及形状检查。
原lease在准入后对native_destroyed的acquire复查及finalization_complete
拒绝在原位置保留，不能因为没有JS就删除跨线程动态失效检查。其余
有实参／缺省／兼容入口、scalar、required-Object和公共lease协议不变。
不改变pin容量，不驱逐活pin，不改变record结构、Host、GC或identity。

### 线程、ABA、回收与失败安全证明义务

1. 私有false实例只能由声明零参数且args.Length()==0的原wrapper进入，
   意外额外实参继续原true实例，不跳过其getter及错误顺序。
2. page存储在entered isolate期间不释放；V8Runtime::dispose及
   dispose_typed_godot_bindings均先拒绝is_in_use。元数据／registry的
   原寿命不缩短，不新增TLS、全局ticket或另一份对象状态。
3. record可以在native重入中死亡并按原回收门复用，但callback不再
   持有成员引用，Host后的第一次record读取必须走原捕获tuple校验。
   页稳定只证明可读内存，不证明对象存活；不读取复用后的generation
   覆盖旧token。原非回绕generation、tombstone、跨线程失效及队列
   pin继续保持；失败必须先拒绝，再阻止返回值物化。
4. native之前复制的Engine指针不会在Host返回后解引用。返回槽独立，
   Object／Ref返回继续原所有权与析构；不把record lease当Engine锁。
   本族没有fused目标，不能将此证明扩大到有Object参数的fallback。
5. 完成采用完整环境和canonical检查，不沿用“callback之前证明过”
   跨Host跳过disposed／epoch。线程错误、关闭、ABA、finalized、native
   death、Host拒绝和异常须在受控差分中覆盖，坏算法必须被拒绝。
6. Signal重入不能暗借外层receiver lease：实际V8JsFunctionCallable
   持有独立shared state及signal owner；owner只存不可变的epoch、
   generation、ObjectID等值，不存record指针。invoke_function跨JS只
   保存V8 local及独立Variant，不在回调返回后读取外层receiver。
   字符串callback路由同样只绑定runtime／callbackId／signalName；
   connection entry的原tuple校验、清理和队列协议不改。这个结论来自
   实际源码，不把受控Host替身说成全并发Signal／GC的动态证明。

### 五维成本、Amdahl与准入

性能：删除整个临时record保活事务，而不是优化CAS实现。增加无pin的
完整返回后canonical及局部输出写入；地址已由immutable token证明，
不得再做区间目录查询。旧18.26用lease替代重地址解析的成本前提已随
18.68／18.69改变，但这不自动证明改回tuple完成更快。scene声明零参
调用为20736，非计时预计这部分旧临时lease事务消失、pin尝试保持；record context
与receiver resolve按实际无pin完成次数增加；业务／Host调用／identity
和native销毁次数不能减少。f及新增h尚无计时，Amdahl仍为1/(1-f+h)，
不能保证填平14.43%，也不能将它写成全部差距的独占原因。

首版曾同时移出首次pin尝试；实际原binding-plan探针在identity阶段
因新增1024次context检查而拒绝，原断言没有修改。该策略会失去独立
零参getter原有的后续pin复用，因此首版c28b／80f3归档，不进入正式。
修正仅恢复原首次pin尝试，所有原计数断言保持；保留的是临时lease
事务减法，完整新旧差分及全部实际门必须重新验证，首版资格不继承。

包体：只在Windows可选speed删除零参实例的保活控制流；不加签名、
生成API名单、缓存或record字段。conditional资源存储必须让false
实例无法访问lease，真实linked代码和两库bytes另核，不拿栈容量换算
初始化或内存收益。compact整个生产预处理投影必须逐字保持。

**实施后核对更正（非计时）：** 原prepare阶段为59个持久节点取得
pin；run准入直接报告已有pin，不增加pin_record的reuse计数，故run
的reuse=0不等于所有调用都无pin。原20736次getParent仍完整执行，
40轮每轮新增完整canonical实际为20736-59=20677；两版prepare的
59次pin增量及run原pin各项计数必须同时相同。首个离线核对遗漏59
而失败已保留，不修改原实际测试断言、不重跑业务来掩盖预测错误。

平台：本轮只实施、构建和验证Windows V8；Android V8未来须独立证明
entered-isolate／页寿命及ABI，微信／抖音须按宿主JS／WASM寿命合同
重新证明，不继承native结论，三冻结平台不改动。该机制不依赖JIT，
也不因此声明四平台已经成立；compact仍为包体敏感模式。

维护：复用原false/true实例分界、原canonical及原lease实现，不引入
第二个回收器。新增维护义务是“false实例没有record派生引用跨Host”
的封闭控制流证明；若以后添加参数、descriptor、fused或异步返回，
必须撤销本族资格。若参照补齐同等能力，无独占性能壁垒；产品价值
仍须靠完整API、可选包体、构建诊断、热重载和长期稳定性兑现。

先以完整旧／新生产回调和真实canonical／Host边界进行隔离差分，
覆盖存活、native失效、同地址复用、关闭／epoch、嵌套、异常、返回
所有权、错误优先级和意外实参。通过后才接入Runtime；保留全部原
断言和负例，新增独立门，继承门仅作精确逆向。之后原全部源码门、
原14正确性及两库各原25×40非计时、同300/420秒及1GiB/High/0xfff。
未通过不得进入正式；正式仍须另获单次授权。所有失败及事实只见
唯一Windows状态，证据根artifacts/windows-v8-zero-argument-completion/20261026-01。

## 18.74 生成构造器移除通用callback-slot适配层（2026-10-26；实施事实仅见唯一状态93.184）

本节接9a74原正式之后的完整场景链审查。当前成绩和实施事实只见唯一
Windows状态，不将旧ab51的self样本当9a74独占耗时。本包不改Host、
引擎、SDK、Object identity、record、pin／lease、journal或孤儿自动回收。

### 源码责任与限定减法

**实测（源码核验）：** 当前场景使用bare原生构造prototype，getParent
命中已存在root；不经过首次返回的full own-API模板。通用Object.connect
传入预建CallableVariant，不登记managed Signal连接，故不能将其销毁
归因为Signal预断开事务。add/remove已经没有临时V8InvocationLease；
显式free仍须识别PREDELETE取消，不能以Host返回OK代替实际销毁确认。

生成构造器仍使用通用BigInt(epoch,index) Function Data：热调用解码后
经vector索引、slot owner／isolate／kind／role／墓碑／epoch／payload，
才得到已有constructor metadata。GodotJS注册的原生构造回调直接取得
class数据；其ObjectDB、instance binding和Global仍有成本，不一并删除。

当前生成主visitor只调用20个shard各一次，944条class条目没有重复
class symbol；唯一构造器factory只由register_typed_godot_bindings的
visitor调用。每次完整注册先start_session；再次注册分配新全局epoch，
关闭旧会话后才发布新metadata。因此限定生产域不是任意可重复发布
的callback身份目录。通用slot的“旧Function转向最新payload／失败撤销”
语义仍须留给通用factory，不能把fresh指针替换推广到任意C++调用者。

本包只在Windows可选speed，为该封闭generated factory使用原两内部
字段Data模板，保存constructorData指针及captured epoch。删除生成
构造器的slot分配／membership登记、BigInt编解码、vector索引和通用
slot字段校验整层。旧任意值decoder、通用factory、非构造回调及compact
不变；private构造decoder仍接受原BigInt路线，不改变其通用校验。

在单次注册context增加临时class-id集合，重复条目在创建metadata或
发布Function之前令原注册事务失败，经原fail_registration teardown。
该集合只用于冷注册唯一性，不参与new、不存Object、不形成身份缓存。
独立源码门锁住当前生成器输入、生成类唯一性和唯一publisher／visitor，
不修改生成器或依赖口头约定。

### 失败、线程、ABA与回收证明义务

1. 私有Data仅由唯一generated factory创建，仅由原生构造callback读取。
   先验证Data字段数、captured epoch及原完整callback环境门，再加载
   metadata指针；owner／disposed／registry／epoch耗尽及当前epoch一致
   都保留。复用既有registered_method_callback_epoch_valid的环境语义，
   不把其函数名误当Object或方法准入资格。
2. epoch由原全局分配器提供且不回绕；metadata释放前disposed=true。
   旧会话Data即使保存已释放或复用地址，也须在指针读取之前拒绝。
   不缓存native Object、class状态或record存活，不改任何通知线程。
3. 无合法same-epoch再次发布，因此不增加另一份callback active状态。
   Data分配、GetFunction、prototype读取、namespace发布或setter重入失败
   仍经原注册失败teardown。仅在关闭已提交或新epoch之后，半发布逃逸
   Function才须在metadata解引用前拒绝。原teardown可在journal、lease、
   disconnect或Host close阶段早失败，此时尚未disposed、metadata未释放，
   旧slot与新Data都可能仍有效；不声称所有失败已无条件撤销，不新增
   active状态去改变原失败协议。通用重复发布及早失败行为对照保留。
4. 构造调用的IsConstructCall、prototype配置、Host构造／失败回滚、
   identity发布、token／Global／root以及错误顺序不改。不得从私有
   metadata资格推导receiver、native存活或跨Host安全。
5. 先用固定真实V8编译完整旧／新factory、decoder、注册者和构造callback，
   覆盖错误epoch／线程／registry／dispose、GC、默认与jitless、分配失败、
   构造拒绝、prototype失败、namespace发布失败、半发布及旧地址禁读。
   guard缺失、提前指针读取、漏epoch等坏算法必须被独立反例拒绝。

### 五维成本、Amdahl及实施门

性能：删除构造metadata适配事务，不删除Host或wrapper生命周期。新增
的是两字段V8对象读取及epoch环境门；可删独占份额f、新增h均未计时，
Amdahl只写S=1/(1-f+h)，不能承诺填平scene的12%或认定完整主因。
源码数量、旧inclusive／self和linked bytes都不换算组件纳秒。

包体／内存：没有per-API thunk、新Object缓存或record字段；增加少数
共享factory／decoder及冷注册guard。原BigInt变为两字段Data对象可能
增加V8堆成本，原生slot数量减少；两库实际bytes、注册slot差额和原
全量内存须核对，不能仅凭sizeof宣称总内存下降。compact完整生产
预处理投影必须逐字保持，PC可选speed成本不强加包体敏感平台。

平台：只实施／构建／验证Windows V8。Android将来须另验指针／epoch／
V8嵌入合同；微信与抖音WASM不继承该私有Data表示，继续冻结且不构建。
方案不依赖JIT，也不因此授予其它平台资格。维护成本是封闭publisher、
生成类唯一性和失败teardown的长期不变量；若开放动态构造注册，应退回
原通用slot，而不是放松guard。竞品可有同等直连，无独占性能壁垒；
产品价值仍由完整TS API、构建诊断、热重载、自动安全回收与稳定性兑现。

先封存9a74／0561及原输入，再隔离证明，之后才修改活动Runtime。
原22源码门、原14正确性和两库各原25×40／642快照及退出清理全部保留，
原300/420秒、1GiB、High／0xfff不变。linked代码必须证明构造入口不再
走通用slot，列出新增Data、栈与代码成本。任何失败保留；新正式前另获
用户单次授权。证据根artifacts/windows-v8-constructor-callback-publication/20261026-01。

## 18.75 纯值调用的完成合同：限定实施与原非计时已完成，正式性能未验证（2026-10-26）

### 已核验的差异，不将其称为完整性能根因

**实测（源码／机器码核验）：** 已把既有ab51完整栈的642个胶水self
样本原样保留，并与当前341c的实际COFF／DLL对应。snapshot、pair、
receiver pin完成、journal、构造主体、raw销毁及identity发布／删除的
所选主体仍可匹配；普通方法metadata入口、构造callback及固定调用
主体已有变化。旧样本不能当作当前份额，ICF多匹配、未选／未链接
COMDAT单列，不能把名字消失当成本消失。原2992项输入两遍核对不变。

实际GodotJS的ObjectReflectBindingUtil::_godot_object_method在
MethodBind::call后处理CallError、参数析构和返回转换，不重新要求
receiver继续存活。我方refresh_v8_typed_node_tokens_after_native_call
及固定回调则仍有receiver的pin／lease／canonical完成校验。原受控
夹具明确要求native后死亡、旧generation、关闭或finalization时不得
物化返回值；因此，直接删掉检查不是保留既有行为的重构。

**未验证：** 上述差异占当前scene差距的时间、删除后的净收益和是否
足以通过原门，均未知。不从旧self、调用数或机器码长度填写组件纳秒。

### 需决定的行为合同及拟议封闭范围

建议研究的合同是：引擎方法已经正常完成，且其后的返回／清理不再
需要receiver存储时，不因receiver在该次调用中销毁而额外抛错。
之后再次使用该wrapper仍按原入口拒绝。这个建议是行为合同变更，
不是已确认的安全优化；未经用户批准，不修改Runtime或原测试期望。

拟议首包仅限原生固定签名的VOID／BOOL／INT／FLOAT、VALUE返回，
并须证明参数和返回存储独立拥有、Host后不再读取receiver的成员／
派生引用。Object／Ref／Variant／容器／借用输出仍走原完成路径；
Object实参若与receiver别名，也先保留原路径，不擅改按角色去重和
根收敛。不是按Node3D、方法名或benchmark场景选择入口。

要删除的是这类调用在native成功后对receiver的第二次对象存活准入，
不是调用前的品牌、地址、generation、类、参数、metadata或native-free
检查。session／owner／关闭边界、Host错误、Object实参完成及Node状态
收敛必须保持。首包不取消pin／lease，不改自动回收、identity表、record
布局、Host或引擎，也不宣称Object返回路线已经获相同证明。

### 安全证明义务与不可绕过的反例

1. 完整数据流须证明Host后只使用拥有的返回值、独立参数槽和原session
   寿命内的元数据；不能以“通常没有重入”替代证明。仍需receiver存储的
   调用必须保留旧路径。异常展开及返回转换触发GC同样在证明范围内。
2. 原owner线程、entered-isolate关闭拒绝、session epoch和元数据释放
   次序不变。跨线程native-free仍同步失效并撤销原identity；后续wrapper
   使用必须拒绝。不能放宽原子序或将线程亲和变成无锁ObjectDB。
3. ABA不靠忽略generation解决：只在完成阶段完全不再使用该record时
   才能不重新准入它。任何后续地址、成员或借用引用消费，均须旧捕获
   tuple和原资格。Object返回及别名暂不进入首包，避免把危险物化扩大化。
4. 自动孤儿回收、native-free队列、取消销毁恢复和Signal回滚不变；
   Node实参状态仍需收敛，不把receiver与实参的接受域合为一个谓词。
5. 若用户批准，须先做实际生产片段的旧／新差分，显式区分“调用前
   已失效仍拒绝”与“调用成功后receiver销毁允许返回纯值”。旧失败与
   旧合同保留，只能逐项修改明确被批准的期望，不能删负例或改绿历史。
   此后仍需原正确性和完整非计时；批准设计不等于批准正式性能采样。

### 五维成本、跨平台一致性与退出条件

性能：少完整receiver完成准入，但仍支付session、实参收敛、返回转换
和原pin／lease费用。可删除独占份额f、新增条件／回退费用h均未知；
Amdahl只写S=1/(1-f+h)、理想上限1/(1-f)，不能承诺追平或填平缺口。
若完整数据流证明不成立，即退出，不改成关闭安全检查或API白名单。

包体／内存：不新增每API thunk、对象表或持久状态；共享完成规则可能
增加分路／备用代码。没有编译或新DLL，实际bytes／栈／内存变化尚未
测量，不能声称零成本或减包；不能让小游戏承受PC额外静态代码。

平台矩阵：Windows V8是唯一允许实施／验证的平台。Android V8及微信／
抖音WASM继续冻结，没有同步、构建或验收。本合同是公开调用行为，
不能偷偷让Windows speed和compact采用不同的业务语义；若批准，应
先明确Windows各模式的共同合同及验证范围，再为冻结平台记录未来
同步义务，不将Windows结果继承过去。现阶段四平台均未获新资格。

维护：代价是一套明确的完成合同、保守类型边界和Host后数据流门，
以及新旧行为的差分；不是一串方法特判。参照已采用相近的完成行为，
本建议没有独占性能壁垒。JsBradge的产品价值仍须由完整TS API、构建
诊断、可靠热重载、自动回收和长期稳定性兑现，不复活通用领先20%。

**当前决定更新：** 用户以“同意”批准上述限定合同，进入证明与实施，
不是正式性能或新profile许可。上文“未经批准／若批准”为批准前的
决策背景，不再作为等待同一批准的理由；未验证项仍未验证。

实施接线只依据类型／所有权和实际Object别名，不按方法名选择。
固定ActualStorage／ActualReturn、required-Object的Host前Engine指针
拷贝及共享scalar独立输出必须逐条核验；原pin／lease寿命保留。
session继续使用既有callback_context_valid与同epoch谓词，禁止
把不再读取receiver误当成可继续使用已关闭registry。compact原receiver
刷新还负责Node状态投影，保留该职责，但在无别名纯值完成时不再
将receiver死亡作为结果否决条件；Object实参失败及别名仍按原合同。
Windows各模式采用同一公开完成合同，其它平台仍冻结、尚未同步。

compact错误边界收紧：receiver状态刷新返回false不等于receiver死亡。
既有query在inactive／finalized／native-destroyed时本就返回true，false
还包括Host／query／状态／setter失败。无别名纯值的刷新失败须先复核
session，再以原捕获tuple执行既有canonical；仍可准入的receiver必须
保留错误拒绝。仅在原tuple已不能消费时才允许独立纯值完成，不把
Host错误吞成成功，也不为此修改Host／arena／回收协议。该工作只在
compact失败冷路，正常speed不新增此步骤。条件投影必须同时处理
SPEED及!SPEED，受控caller shim不得替真实compact宏环境作假证明。

独立生产片段新旧差分先于活动Runtime修改；旧合同oracle及所有
负例通过精确逆向保留，新门必须另读实际新生产源。之后原源码门、
Windows构建、原14正确性与两库各原25×40完整非计时、linked／包体
和原输入核验不可省略；不得继承341c正式性能。实现细化与成本证明
归档artifacts/windows-v8-owned-value-completion/20261026-01/implementation-design.md。

**实施完成更新：** 上述“拟议／尚未编译”等表述保留为批准前的设计
与成本假设，不再代表当前进度。限定Runtime实现、原正确性与两份
speed库的原完整非计时已经完成，Windows compact仅完成原三项有限
实际回归；实际产物、代码／栈／包体成本、失败历史和证明边界统一
见唯一状态93.187。没有新正式或profile，没有净收益或达标结论；
不继承旧版性能，不把本合同同步到冻结平台。

## 18.76 独立纯值固定调用的临时receiver retention减法（2026-10-27，实施前限定设计）

本包承接8c7e的93.188正式证据，目标仍为场景完整链，不认领旧ab51
栈的当前份额。逐条核实：Object返回命中已有pointer map和弱wrapper，
无第二次创建；场景使用预建Callable，不登记managed Signal缓存；
直接同步free已通过原确认上下文避免重复native-destroy排队。不能将
这些已无额外工作或未执行的路径再写成整改依据。

**源码核验：** 有参数/default的固定native入口仍在canonical后创建
V8InvocationLease，即使返回满足18.75的纯值VALUE完成规则，且实际
Object实参与receiver无别名。此时参数拥有各自快照/最终槽，Host后
结果、session与其它Object实参的消费者均不再读取receiver record。
GodotJS普通方法没有这套Runtime临时record lease，但仍有ObjectDB、
Variant参数和返回处理；不把差异直接换算成scene成本。

限定在现有Windows speed固定callback，按既有返回谓词和实际token
别名决定是否需要临时lease；Object/Ref/Variant/容器/借用返回及同
arena/record别名全部保留原路径。原入口失效/最终化/饱和拒绝、
首次pin、参数观察顺序和Object实参收敛不删。删除的是无消费者域的
临时CAS取得/释放与最后释放回收尝试，不改lease或回收机制本身，
不扩大18.75公开合同，也不改direct primitive/required-Object入口。

安全义务：canonical到retention分路无JS；现有strict native codec和
默认槽初始化不能执行Object脚本stringify。保留NativeValue与最终槽
的拥有移动/析构次序；Host后无record派生引用。早回收/同址复用必须
由原捕获epoch/generation、别名保留及session门证明安全，entered
isolate的页/registry/metadata寿命、Host、GC、journal及identity锁不改。

五维：以整次临时retention换按实际argc的别名扫描和显式入口否决，
新增分路不能称零成本；没有新record字段、表或thunk，真实DLL/栈
另核。只实施/验证Windows V8，compact整源投影保持，三冻结平台不
同步构建或验收。维护一条既有类型/别名规则，不复制参数或validator。
f/h未知，Amdahl仅S=1/(1-f+h)，不承诺本包填平10.14%。若参照补齐，
产品价值仍须由API、构建诊断、热重载、可选包体及长期安全兑现。

先封存8c7e和原输入，以完整生产callback/canonical/lease/完成正文
作受控差分，拒绝恢复lease、丢别名/入口/饱和/非纯值保留等坏算法；
不修改旧oracle。通过后才改Runtime，再保留原26源码门、原14正确性
及两库原25×40完整非计时和原预算，核对真实机器码及新增成本。
正式前另取单次授权，本轮不正式跑分或采集。详细成本/证明义务见
artifacts/windows-v8-independent-call-retention/20261027-01/implementation-design.md；
本节为实施前设计，不替代唯一Windows状态或宣称实际净收益。

**实施完成更新：** 上述限定分路已实现，原正确性和两份speed库的
原完整非计时、机器控制流及来源核验已完成；Windows compact仅
完成原三项有限回归。具体产物、代码/栈/包体新增成本、旧测试提取
失败和证明边界只见唯一状态93.189。没有新正式性能或profile，
不继承8c7e结果，不宣称净提速、scene达标或长期商业目标完成。

## 18.77 单Object完成与多Object事务分责（2026-10-27，实施前设计）

承接93.190的b4a4正式。完整场景的构造、required-Object add/remove、
零参getParent和直接free未经过18.76新分路，connect才经过；每次
原scene的add/remove完成40960次，connect2560次。调用数不是时间
份额，旧ab51栈也不能提供当前份额；其它退步的唯一根因仍未验证。

当前required-Object完成实际仍建立支持MAX_ARGS的visited集合、计数
和闭包，真实入口预留0x1b0栈；未逐元素初始化，不能称每次清零。
限定把0/1个Object实参的完成与多Object集合表示分开，多入参保留
原visited算法并放入非内联worker；单份安全/Node收敛正文共用，
receiver先行、成功后记键、别名及proof_index/失败顺序不改。
这不是18.56的输入前缀扫描，不替换多Object去重，也不新增缓存、
字段、thunk、API名单或跨callback证明。Host/GC/identity/record、
pin/lease/journal协议和孤儿自动回收保持。

先以完整旧/新生产完成算法作独立差分，覆盖0到MAX参数及完成副作用，
坏算法须编译成功后被拒绝；compact整份生产投影保持。原27源码门、
14实际正确性、两库各原25x40完整非计时及原预算均保留。真实机器码
须证明单入参不再进入多对象账本/工作区，包体/栈及新增分路另量。
f/h未知，Amdahl仅S=1/(1-f+h)，不承诺填平7.86%或认领净收益。
仅Windows V8可选speed实施，三冻结平台不动；参照补齐后价值仍在
API、构建诊断、热重载和长期安全。详细成本/证明见
artifacts/windows-v8-unary-object-completion/20261027-01/implementation-design.md。
本节是实施前设计，实际进度只见唯一Windows状态；正式须另取单次授权。

**实施完成更新：** 限定完成事务分责已实现，425600例完整旧／新生产
算法差分、7个编译坏算法反例、原正确性及两份speed库各原25×40完整
非计时通过。真实机器码确认单入参绕过多Object账本，保留共享安全
正文；新增调用、栈、代码和包体成本均记录在唯一状态93.191。
Windows compact仅来源重建及原三项有限回归，冻结平台未动。
本包没有新正式或profile，不继承b4a4成绩，不认领净性能改善；
其它退步的唯一底层原因仍未验证，正式前须新的单次授权。

## 18.78 固定 required-Object 的静态调用边界（2026-10-27，实施前设计）

95ed相对b4a4的全面退步不等于完成器独占因果。完整TU／PE显示固定
签名回调发生额外的构造析构代码展开，不能把代码字节差说成时间；
构造、free、wrapper及required入口／编码器的代码和重定位保持。
原GodotJS消费输入相同也有跨批绝对耗时增加，唯一底层原因尚未证明。

剩余场景成本中，原57方法／7形状的required-Object callback在冷绑定
时已知道编码签名，仍把编码器交给通用入口作运行时分路和间接调用。
限定以编译期函数参数贯穿同一份entry和required算法，删除固定调用
进入共享通用函数的适配边界及编码器间接分发；错误参数仍保留全部
原fallback。原canonical、class、pin、Host、完成、计数和错误顺序不变。
不复制验证器、不增API名单／缓存／record字段／Host ABI，也不迁移GodotJS。

完整生产entry的1260分区差分及编译坏算法、完整required正文精确
可逆核验先于Runtime修改；旧源码门通过严格读取适配保留原oracle。
原14正确性及两份speed库各原25×40完整非计时／原预算保持，实际链接
必须证明适配边界和间接encoder确已移出。release/probes实际.text
新增各不得超过16KiB；compact整源投影及原三项有限回归保持，冻结
平台不动。f/h未知，Amdahl仅S=1/(1-f+h)，不承诺填平正式差距。
详细线程／ABA／回收、四平台和五维成本模型见
artifacts/windows-v8-scene-chain-regression/20261027-01/implementation-design.md。
本节不代表性能改善已测得；实际产物与资格只见唯一状态，正式须新授权。

**实施完成更新：** 限定静态调用边界已实现，原准入、两份speed库的
原完整非计时及真实链接核验通过；Windows compact仅原三项有限回归。
完整成本、原核验失败、一次内存观测缺口与实际产物只见唯一状态93.193。
当前没有新正式性能或profile，不继承旧库成绩；仍未证明95ed全局
退步的唯一底层原因，不宣称净提速、scene达标或整体商业目标完成。

## 18.79 回调作用域职责补齐：生成标量与显式free的token失效

本节只定义作用域责任，不把结构减法当成已测净性能。实施前完整
调用链、独立批次的归因边界和成本模型见
artifacts/windows-v8-callback-scope-completion/20261027-01/实施设计.md；
实际产物和验证事实只以唯一状态为准。

原22个私有FunctionCallback入口已经借用V8自动句柄作用域，但跨
生成TU的bool/int/float零参转发仍自建HandleScope；显式free沿原
准入和raw销毁到Host前token失效，又进入C++通用helper的独立
HandleScope。限定补齐这两段职责：三个标量转发使用既有适配器，
全部3244个生成callback按同一规则覆盖，不按API名选择。显式free
将真实FunctionCallbackInfo的局部参数沿同步调用链传到Host前，
仅Windows speed、同isolate时借用；普通C++、GC、Host通知和无
参数入口继续保留原显式作用域。不能从当前Context、entered
isolate或active JS turn推断存在V8回调边界。

参数类型本身不是任意C++调用者的证明；安全依据还包括完整调用
闭包、真实V8 SDK及实际产物分支验证。该指针不存入record、arena
成员、TLS、队列或JS，不在Host返回后消费，不替代liveness/ABA
检查。token仍从原Global取得canonical wrapper后失效，不能直接
用args.This替代。原准入、原pin/lease/journal、Host前失效时机、
取消销毁恢复、同步native-free确认、identity锁及回收均保留。

这项减法移出重复作用域的构造/退出与块恢复，正常Local句柄创建
仍保留；栈预留不等于实际工作，不宣称清除了全部句柄管理。新增
参数转发、isolate比较、optional标志和冷分支都是成本，实际两TU、
DLL/.text须公开核对，额外.text各不得超过16KiB。没有新缓存、
record字段或每API thunk；compact完整预处理投影须保持。仅构建
验证Windows V8，Android、微信、抖音继续冻结，不继承本机收益。

维护代价是新增同步参数闭包和冷入口负控制；未来出现非回调调用
者必须重新证明，保守回退原作用域。可删份额f与新增开销h未知，
Amdahl只写S=1/(1-f+h)，不从旧栈或独立批次差额计算ns。GodotJS
补齐同等能力后，这项减法没有独占壁垒；产品价值仍在构建/诊断、
热重载、兼容TS API、可选包体和长期安全。正式性能仍须单次授权。

## 18.80 固定值输入与Object参数事务分责（2026-10-28）

实施前中文设计、五维成本和安全义务见
artifacts/windows-v8-closed-value-inputs/20261028-01/实施前设计.md。
11进程对照中的场景四对均慢，但未唯一定位7449相对0610的底层
原因；不能将两版共有的参数成本指认为这4.32%的独占原因。
GodotJS使用Variant参数及不同的Node回收责任，不能直接删去本方
receiver、generation、pin／lease、Node journal或销毁确认协议。

仅对无Object形参、原独立VALUE标量／void返回、实际1至签名容量
个primitive或既有native Variant输入，移出完整Object参数边车：
预快照、validated_objects／refresh_tokens构造、Object准入／alias
扫描与参数Node完成组装。全BOOL／INT／FLOAT签名保持既有primitive
入口；未知对象、Function、typed Object、tag外壳、零或超额实参
仍走完整原分路。复用原参数快照、canonical解码和同一安全正文，
不增逐API名单、缓存、Host ABI或生命周期协议。场景的Object.connect
属于该签名闭包，其StringName／Callable拥有及default顺序保持。

形状门不执行JS、不解引用native record，但品牌读取可能创建Local
并扩展句柄块，不声明零分配。原getter／异常、ANY_TYPE快照、晚期
flags／type错误、重入重验、entry-death／overflow否决和prepare后
首次pin时点均保留。完整新旧生产算法的隔离差分和真实V8默认／
jitless形状证明先于Runtime修改；外部Host／V8模型的受控部分不能
替代两DLL原14正确性和各原25×40完整非计时。

只在Windows可选speed选择新实例，compact完整源投影保持，冻结
平台不构建／同步／验收。新增形状门、fallback前缀和模板实例均是
成本；release／probes各实际.text净增上限64KiB，另核链接分路及栈。
f、r、h尚未知，Amdahl仅S=1/(1-f*r+h)，不承诺填平场景差距。
维护义务是输入闭包、Local边界、错误顺序和机器码回归；参照补齐
后无独占壁垒，产品价值仍在API、构建诊断、热重载及长期安全。
实际验证和新产物只见唯一状态；正式测试另取单次授权，不继承7449成绩。

**代码生成修正：** 首版完整回调双实例实际使release的完整PE .text
新增834128B，超过原64KiB门，故不进入Runtime准入或正式测试。
保留输入闭包证明，改为单份回调主体与延迟构造Object边车，避免
按闭包维度复制277份完整实现；新增bool/optional/段级分支另核，
不承诺静态栈缩小或chkstk消失。设计和完整责任见
artifacts/windows-v8-closed-value-inputs/20261028-02/实施前设计.md。
原失败及产物保留，不调整体积门，当前进度只见唯一状态。

**已测PC成本裁决：** 单实例786e的完整.text净增90016B，原64KiB
内部设计门仍记录失败；DLL增94720B，约0.1354%，759完整模板键保持。
依据用户允许PC可选模式增大包体的要求，接受这份明确隔离的代码
成本，不再为超出的24480B反复改调用架构。原体积失败不改写，原
正确性/资源/正式性能标准不放宽，实际机器码和产品验证仍须完成。
五维取舍和适用域见
artifacts/windows-v8-closed-value-inputs/20261028-02/包体成本裁决.md；
它不授权其它源码/平台增量或宣称新性能成绩。

### 18.81 非Ref返回对象按需取得godot-cpp包装（2026-10-28）

实测（源码核验）：首次返回负载为duplicate加free，当前物化路径在
identity miss后先建立godot-cpp包装/binding，再多次查询动态class，
最终建立原arena/Host/JS包装。GodotJS直接绑定引擎Object；我方已有
ensure_native_wrapper及不持有godot-cpp包装的构造记录，故可以复用
同一所有权模型，把非Ref返回对象的第二包装层移出首次物化。

实施范围仅可选Windows speed；按已注册声明类与Ref继承关系选择，
不按API名称选择。动态class仍读取同一Object.get_class，通过既有
unfused Typed Host；不得用可能返回exposed父类的接口代替。实际
Ref、未知/不适用类与旧兼容入口保留原路径。原Host attach、外部
identity map/锁、ObjectID、generation、模板/own属性、强弱Global、
失败回滚及native-free确认保持；兼容调用需要时才取得原C++包装。

完整链、受控证明、五维成本及Amdahl限制见
artifacts/windows-v8-engine-return-materialization/20261028-01/设计与成本模型.md。
255个提案受控用例和八个编译坏算法已通过；实际源码接入、机器码、
原正确性及完整非计时另验。该减法针对首次物化；scene getParent为
identity hit，不借此承诺scene提速，更不能把8.66%认作包装层独占。
现有ObjectTemplate已内部缓存，不采用Clone补丁；不取消pin/journal
或更换identity结构。当前正式资格仍只授予786e，不传给后续DLL。

### 18.82 满容量时直接选择非pin路径（2026-10-28）

实测：786e/db50既有原40轮scene中，每轮pin入口/出口均64，新取得
及复用均0，capacity fallback均64197。源码对应add/remove、零形参
getParent及带实参connect；没有新采集或以汇总耗时推组件成本。

在canonical成功且无JS的内部区间，容量已满、无待清理pin、record
未queued且未报告native death时，直接选择原非pin安全路径。其它
情况保留原完整pin算法；不增预算、不取消原检查/lease/journal，
不授予新的liveness证明。只覆盖单required-Object与固定零形参
分支，带实参connect仍旧。预期删除61637次失败优化准入/scene轮，
由新probes在原完整非计时负载中核验；不能按次数宣称节省ns。

1008个受控世界及八个编译坏算法已验证原canonical、pin与新策略的
组合；真实并发/GC与全部实际调用点另核。完整责任、五维成本和
Amdahl边界见
artifacts/windows-v8-engine-return-materialization/20261028-01/场景满容量策略减法.md。
该改造与18.81合为一次完整验证，原正确性/完整非计时通过后，正式
测试仍须新单次授权；不继承786e成绩。

### 18.83 Object返回的命中／首次发布边界隔离（2026-10-29，实施前合同）

用户接受完整Object边界审查后批准继续。生命周期决策、安全顺序、八问成本及
验收边界只维护于`windows-v8-object-lifecycle-architecture.md`第十九节；依据为
[完整Object事务审查](../../artifacts/windows-v8-object-transaction-review/20261029-01/架构与差距审查.md)。
目标是将完整首次物化事务的frame责任移出公共identity命中入口，保留原map／锁、
session／generation、GC／Ref、journal、取消销毁和回滚，不扩大Fast或改Host。
先核对真实机器码及完整相邻调用链、原正确性和完整非计时；正式测试另取授权。
源步骤减法及静态指令数均不能预支端到端收益，也不能独占解释原6.98%差距。

### 18.84 2026-10-30：从0390核心合同进入独立工程交付

当前事实只见唯一状态93.219。保留0390／b6c6的现有性能与长期原件，c88a独立包复用
原speed SDK及事务reload，不重新论证绑定路线，不更改Host／GC／identity。
开发工具采用包内TypeScript，Windows分发以同Host的PCKPacker生成资源，exe
逐字复制b6c6；默认导出模板不得混入。Native DLL放exe同目录，遵循Windows
Host真实加载规则。GDScript仅负责运行壳、reload、诊断和打包，业务仍在TS。

实际项目发现V8默认异常结果丢弃栈和行号，原核心合同通过不能抹掉该产品缺口。
诊断设计及成本仅维护在
[异常诊断缺口与修复设计](../../artifacts/windows-v8-acceptance-package/20261030-01/异常诊断缺口与修复设计.md)。
采用isolate内16帧详细捕获和既有失败分支统一描述；不读取用户stack属性，不给
成功API调用加JS代理或observer。Error创建有界诊断成本如实记录，源码不变的
成功调用正文不能替代新DLL实际验证。新DLL不得继承0390正式／长期资格，先过
原正确性和完整非计时，正式测试再单次授权。此处不自动形成无边界商业发版或跨端许可。

93.214已更新实施事实：c88a的原14正确性、两库完整非计时、16项真实异常及独立
工程／分发／解压实跑均已通过。Native第三处接线位于core/jsbradge_runtime.cpp
原错误分支，采用后端实际sourcePath修复跨模块导航；其余106份Native源不变。
包已封存；93.218的c88a原五对／25项正式及93.219的同DLL原长期3/3均已通过，
原报告器汇总后Windows现有合同闭合。原件和判断只维护于唯一状态，不继承0390
成绩或宣称稳定全项领先；本轮没有Runtime／Host／SDK修改或新的性能测量。
