# JsBradge 目标架构与静态成本模型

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
5. 标量和固定值优先使用按签名共享的 native slots；真实 Variant、变参及尚未证明合适的复杂类型可采用已批准范围内的 MethodBind + Variant 基线。每个 API 在一个发行 profile 内只选择一条 native 路线，不恢复 stock-gdextension 运行时模式。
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
2. **单 API 唯一路线。** 每个 API 在当前 profile 中只有一条 native 路线，注册后不可按实参试探 static/dynamic。不同 profile 可以选择不同执行器，但不恢复 stock-gdextension 模式，不维护两个对象系统。V8 普通／Fast callback 的既有区分不因此获得新资格，Fast 仍按第六节隔离。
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
