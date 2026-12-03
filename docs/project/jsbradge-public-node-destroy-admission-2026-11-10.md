# 公开 GDExtension 的原生 Node 显式销毁准入

2026-11-10。实现前审查。以 5f22 为本轮基线，6583 和 GodotJS 为对照。

## 完整链和证据

**实测（源码及来源核验）。** 场景循环每轮创建 512 个 Node，逐个挂接、读父节点、脱离和显式销毁，前 64 个另走一次普通 Object.connect。5f22 和 6583 的生成负载、V8 arena 和调用分派相同。两版唯一的 Runtime 源码差异在公开 Object provider 的构造和 Ref 初始持有。6583 经 ClassDB 单例的 ptrcall 取得 Variant 再取回 Object 指针。5f22 的模板运行时先检查 editor hint，经公开 classdb_construct_object 取得指针，RefCounted 使用 init_ref。两版接着走相同的 arena reservation、PublicBinding 首份关联、真实类型和 Node 状态采集、identity 发布和 wrapper 根处理。

挂接及脱离执行已生成的 Object 参数准入与公开 ptrcall，保留重入后的 token 校验和 journal。读父节点走原生返回及 Runtime pointer map 命中。普通 Object.connect 使用既有 Callable，脱离时 Godot 原生发出 tree_exited。显式 free 先在 arena 校验 wrapper 的 epoch、generation、所有权和 native death，再准备 Signal、撤销 wrapper 准入、进入 provider 的 destroy。provider 重新经 Godot instance binding 查找和 PublicBinding 锁核对同一个 association，再判 RefCounted，最后调用公开 object_destroy。Godot 的 PREDELETE 和析构回调确认死亡，回调同步撤销原 identity，原 arena 回收。父节点递归销毁子节点仍经外部销毁通知及队列。

GodotJS 经 `ClassDB::instantiate` 直接获得 Object 指针，在 `Environment::bind_godot_object` 中登记 ObjectDB 和 Global。引擎 binding 的 create 回调返回原生指针。挂接、父节点返回、普通连接和脱离由 `_godot_object_method` 准备 Variant 参数后调用 `MethodBind::call`。`free` 经 `TypeConvert::js_to_gd_obj` 的环境验证进入 `Object::callp`，再由原生析构回调同步撤销 ObjectDB。它没有 DLL 内 PublicBinding association 的销毁前重查，也没有本项目的 JS 孤儿 Node journal 职责。两边都执行 Godot 的实际场景和析构逻辑。[构造入口](../../.tools/godotjs-source/bridge/jsb_transpiler.h#L344)、[方法分派](../../.tools/godotjs-source/bridge/jsb_object_bindings.cpp#L344)、[显式释放](../../.tools/godotjs-source/bridge/jsb_object_bindings.cpp#L268)

**实测（已有非计时）。** 从两版 probes 各 40 轮的 before_run/after_run 相减，每版 scene_churn 执行段都是 819,200 次显式原生释放和同步 identity 撤销证明，819,200 次 newborn journal 登记及取消，829,440 次 identity 命中，2,465,480 次 receiver turn-pin 容量旁路。两版在这段的 journal 状态查询、压力扫描和受管 Signal 连接缓存新增都为零。object_create_free 各有 400,000 次显式原生释放及同步撤销证明。journal 的计数不包含 provider 在 attach 时单独采集的 Node 状态。

**由实测推导。** 5f22 只缩短构造链的一段，并新增 editor hint 边界，完整场景中其余重复工作仍在。正式两批中 JsBradge 的场景绝对耗时下降 1.08%，GodotJS 同期上升 1.25%。这解释了为什么移除 Variant 往返无法代表整条场景事务按同一幅度加速。现有证据不能把 1.08% 按 Variant、editor hint、JIT、GC 或机器状态分账。也不能从总耗时差推算任一锁或方法的纳秒数。

## 只删除销毁前的第二套绑定准入

**设计（待验证）。** Windows V8 speed 的公开 provider 允许原有 arena 显式销毁链消费它已经持有的绑定证明。只在主线程上、同一公开 provider 和同一打开或正在关闭的 owner session 内，给当前已验证的 JS 创建、JS 持有的原生 Node 使用。原绑定快照须明确标记 Node 且无 RefCounted 位，原 association 仍 active，绑定的 epoch 和 generation 仍与本次 record 一致。需要受管 Signal 事务或持有 legacy handle 的对象保留通用 provider 路径。外部物化、RefCounted、自动回收、脚本替换的测试 provider 也保留通用路径。这按持有和准入事实分流，不按类名、业务函数或跑分分流。

命中时删除从公开 destroy 入口重新经 engine get_instance_binding 到 PublicBinding 锁和 association 查找的整段，再省去对已证明是非 RefCounted Node 的二次 cast。保留实际公开 object_destroy、PREDELETE、原生回调和 SDK wrapper free。只保留私有 C++ 调用，公开 Godot 接口、现有 Host 表和版本均不变。调用发生前的拒绝可回原路径，调用发生后的 cancel_free 只走原确认和回滚。

### 正确性边界

- association 在 attach 或 construct_attached 确认 exact record 后才允许发布 receiver。owner thread 的显式 detach 以及 release 会撤销 active，外部 native free 在回调返回前同步撤销它和原 pointer map。SDK wrapper 单独 detach 不会更换 Runtime association。二次查找在合法同一对象调用中重复检验的是同一份授权。
- 新入口只承接已经过 arena 显式 receiver 准入的 record。动态 native death、公开 provider 身份、实际非 RefCounted Node 分类、association active、epoch、generation 与 provider session 检查仍在。准备到交接间无受管 Signal 或 legacy handle 事务，失效后的 Node 不从新入口进入引擎。类型来自同一实际原生对象的 binding snapshot，既不推断当前父节点，也不缓存引用计数。Godot 的主线程 Node 所有权合同仍适用。通用入口中先查 binding 再销毁并不能给任意线程并发销毁提供对象存活锁，本方案也不扩展该合同。
- 原 tombstone、ObjectID 的取消检查、直接确认和 native-free 入队按原逻辑执行。没有以函数返回代替真实回调，也没有修改 ABI、identity 结构、对象 record 布局、journal、回收或 Ref/GC 状态机。generation 校验和原回收门继续阻止旧 wrapper 命中新对象。
- 运行库只接公开 GDExtension。候选调用不读取引擎私有 C++ 对象成员。

## 五维与验证

| 维度 | 设计成本及边界 |
| --- | --- |
| 性能 | 每次命中去掉一套原生绑定重查和一次类型重判，换成已有记录中的可验证字段与原 session 检查。真实收益待正式测量 |
| 包体 | 增加一个私有入口和一个条件，无每类生成、每记录字段或 Runtime 新分配。probes 增加一个 arena 计数。具体 DLL 字节以构建为准 |
| 平台 | 仅 Windows V8 speed。compact 不接该路径。Android V8 的原生所有权机制可独立审查，微信和抖音没有同一 DLL 边界。三者均冻结，不能继承本轮结论 |
| 维护 | 通用 destroy 保持唯一原有入口，例外仅为已获准的 owner Node。保留原测试替身入口和所有回滚。升级时核对公开 object_destroy 和 binding callback 语义 |
| 正确性 | 沿用原绑定凭据及终结确认。验证过期 token、二次释放、父节点销毁、cancel_free、Ref、GC、重入、多会话与最终归零 |

Amdahl 上限为 1/(1-f)，其中 f 是被删的绑定重查和重判占完整事务的真实份额。若新检查占 h，则 T新/T旧 = 1-f+h。现有样本没有 f 或 h。5f22 场景点估计为 1.2022，按对侧耗时固定作预算算术，降到 1.05 需要约 12.66% 的本方整体降幅。这个门槛不代表本层能提供该降幅。

即使 GodotJS 补齐同等生命周期能力，官方 Godot 插件部署、类型化 SDK、构建诊断、脚本热重载和回滚仍是本项目的价值。

先核对真实生产分支上的删除次数与回调确认，再完成原所有权检查、官方编辑器和模板各 13 项、release 和 probes 各 25 场景 × 40 轮的原非计时验证。保留原预算和业务，正式测试单独授权。

## 实现与验证

**实测。** release 的 COFF 重定位表显示，已准入 Node 由 arena 直接进入公开 provider 的私有入口，调用 `object_destroy`。旧入口对 `lookup_record` 的调用仍在。release 为 70,095,360 字节，与 5f22 相同。probes 新增计数后的 DLL 增加 512 字节。[机器码核验](../../artifacts/windows-v8-public-gdextension/20261110-01/compiled-destroy-route.json)

**实测。** 40 轮完整非计时验证中，`scene_churn` 执行段每轮命中 20,480 次，共 819,200 次。`object_create_free` 每轮命中 10,000 次，共 400,000 次。两场景每轮的新路径、同步销毁确认和 identity 撤销次数一致，确认缺失为零。官方模板及编辑器会话夹具各观察到 4 次新入口调用、3 次销毁确认，`PREDELETE` 取消后原 wrapper 可用，并能在允许销毁后再次释放。[前置验收证据](../../artifacts/windows-v8-public-gdextension/20261110-01/验收结果.md)

**未验证。** 本轮没有计时样本。保留其余回收和调用步骤会限制整个事务的收益。实际降幅与相对 GodotJS 的性能资格须用当前 DLL 完成正式对照。
