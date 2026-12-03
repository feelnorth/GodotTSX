# 弱模式构造复用 ClassDB 已解析的原生类型

## 证据和范围

**实测。** `f049b7ba` 的 `scene_churn` 为 1,770.775 µs/周期，同批 GodotJS 为 1,516.101 µs，差距 254.674 µs。五对比值为 1.19162、1.17451、1.16647、1.17626、1.13190。点值 1.16798、上界 1.18167，两个门槛分别为 1.05、1.10。最低一对也超过上界门槛。相对 `4c01a361`，JsBradge 少 79.375 µs，固定 GodotJS 少 11.362 µs。启动前可用物理内存两个批次的范围分别为 1.32–2.97 GiB 和 6.06–9.77 GiB。两份 DLL 的 `connect` 栈探测差异已能由链接指令证明，跨批绝对差额没有独占计时归因。

**实测（源码和负载计数）。** 两版每个 40 周期窗口均有 20,480 次新生 Node 延迟归属、40,960 次挂接/脱离投影准入、20,736 次 identity 全命中、20,480 次原生销毁和零计时体状态查询。普通 `connect` 使用预建 Callable，managed Signal 缓存插入为零。构造经公开 ClassDB 构造、`PublicBinding` 实例关联、pointer map、receiver token、Global 和 weak journal。挂接/脱离经已解析的类型化 `ptrcall`、Object 实参校验和 journal 合并。`getParent` 读同一 pointer map。`free` 保留 PREDELETE、同步 identity 撤销和取消后的回滚。GodotJS 在构造时检查一次 Ref 类型，再登记 ObjectDB 和实例绑定。其普通方法通过 Variant 和 `MethodBind::call` 进入同一引擎操作，`getParent` 通过 ObjectDB 返回现有 wrapper，销毁用 `Object::callp` 和 binding 回调。GodotJS 的非 Ref wrapper 持有策略无本项目的弱回收 journal 职责。

**实测（欲移除的步骤）。** 在 b6c6 的 Godot 4.6.2 非 tools 模板上，公开构造已选定 `classdb_construct_object`。`construct_native` 仍通过 `object_cast_to` 判断 RefCounted；接着 `attach_with_state` 的通用 `write_binding_state` 再判断 RefCounted 和 Node，才设置延迟归属。对可证明的原生 Node 类，这三次动态分类和通用状态采集的调度都可以从该构造事务移出。真实 ObjectID 读取、实例关联和后续归属观察必须保留。c4d 的 1 ms 栈和 cfc 的对照栈分别能定位构造、原生树工作及桥接，现有样本无法把 f049 的 254.674 µs 分摊到这些步骤。

## 在现有类句柄里保存构造选择

以 `f049b7ba` 为唯一构建基线。在现有 `resolve_class` 的冷建表时，仅当原构造器已经选中 Godot 4.6.2 的模板 raw 路径，并且公开 ClassDB 报告类是 `API_CORE` 且继承 `Node`，选定无需 Ref 探测的 native 构造函数。复用 `EngineObjectClassHandle::constructor` 指针承载该选择。未获证明、RefCounted、普通 Object、扩展类、官方编辑器和其他引擎版保留原构造器。

同一原生 Node 构造在主线程上已获准延后归属时，实例关联仍执行同一事务。新建关联后只发布真实 ObjectID、`NODE`、零 Ref 和**归属尚待观察**，并设置原 `ancestry_deferred`。重复关联仍返回原 record，继续执行通用状态采集和原回滚。安全点继续从 Godot 读取最终归属。若构造重入占满 journal，沿原 arena 回退立即查询。非 journal 的弱调用继续读取真实初始状态。原 strong 路线仍使用自己的初始状态策略。改动位于 Runtime 的公开接口适配器，使用既有公开 GDExtension 函数和 ClassDB 反射。

## 安全和成本

- **类型证明。** 4.6.2 的 `ClassDB::can_instantiate` 对已经存在的名字检查精确的 `ClassInfo`，`API_CORE` 与可卸载的扩展类分开。`classdb_construct_object` 走 `instantiate_no_placeholders`，原生可构造类调用 `creator<T>`，只有不可构造的名字才走兼容回退。公开 ClassDB 没有运行中禁用或重注册原生内建类的入口。`Node` 和 `RefCounted` 在 ClassDB 的单继承树为不同分支。postinitialize 可重入并改变树位置，构造结果的原生继承类型仍固定。本路径只预先证明类型，归属通过原 journal 延后处理。
- **线程、ABA、回收。** 照旧只在主线程解析 ClassDB。新对象 native ctor 和 attach 不跨线程。构造后重新验证 session、owner、OPEN 和唯一关联。原 association、epoch/generation、原生死亡、identity 发布/撤销、wrapper 保活、容量、回退和销毁均保留。状态写入失败沿原 abort；未成功的构造不产生可见 wrapper。实际类型证明不以对象地址为键，无新增对象缓存。
- **性能。** 删除一个完整构造类型识别阶段，包含三次公开 cast 和通用状态采集路径。场景每周期 512 个新对象。新增反射只在首次类句柄解析做一次，延迟分路增加一次既有函数指针比较。按当前对照固定，点值过门仍需少 178.869 µs/周期。Amdahl 上限为 `1/(1-f+h)`，`f` 为原动态阶段独占份额，`h` 为新增分路摊销。两项未独立测量。
- **包体及平台。** 复用现有类句柄和绑定状态结构，只有 Windows V8 speed 模板启用。Windows compact 走原流程，Android、微信、抖音不构建或继承。本轮验证记录实际 DLL、代码节和类句柄字节。
- **维护及产品价值。** 一个依赖现有公开版本选择和 ClassDB 反射的判定，无 API 名单、额外 native thunk 表或缓存清理。参照实现亦可预判类型。官方 Godot 扩展部署、TS 构建、诊断、热重载及 weak 孤儿回收仍是产品能力。

验证实际链接的 raw 构造选择和两条状态采集路径，官方编辑器及同一 Host 的 Node/Ref/普通 Object 类型和实际状态，原 14 项正确性与两库各 25×40 原完整非计时业务输出、identity、销毁、journal 及关闭。正式测试另行单次授权。

## 构建和验收结果

**实测。** Release 为 `a680bf95601c7422772504ded74968ab64654ee0e1369f40897c50ae21866797`。探针版为 `5fad6c7a394d29ff9c55667d9d61fdf72306502e0e201594104db5853938426d`。已验证两份 DLL 的类句柄赋值、原生构造分流和新关联的状态分支。两份实际链接产物都只增加同一 Runtime 适配器源码的变更。Release 和 `.text` 各增加 512 字节。探针版分别增加 1,536 和 1,024 字节。类句柄仍为 16 字节，`PublicBinding` 仍为 184 字节。identity 查表、发布、返回 wrapper、挂接投影、销毁准入的已核对指令除重定位外一致。

**实测。** 官方 Godot 4.6.2 编辑器选中原分类。官方导出模板和 b6c6 选中新路径。三个环境均核对了 Ref 路径、Node 构造状态与原采集结果等值、重复绑定、同步销毁通知及会话关闭。原正确性 11 条命令通过，另 3 条复现 `f049b7ba` 的静态断言。其中两份原运行时报告另由原断言复核通过。两份 DLL 各完成原 25 场景×40 轮完整非计时回放，各 1,000 个业务结果与对应的 `f049b7ba` 一致。40 轮场景每轮 20,736 次 identity 全命中、20,480 次新建 journal 登记及撤销和原生销毁，状态查询与 managed Signal 缓存插入均为 0。两个回放的关闭计数归零。

**未验证。** 新 DLL 的独立计时收益及正式生命周期族和场景门槛。正式结果仍引用 `f049b7ba`。
