# 官方 Godot + 纯 GDExtension 可行性源码审查

日期：2026-10-30。

**审查后用户明确的执行约束（同日）：** “不到万不得已，不要自行编译godot引擎，尽量使用GDExtension 接口”。后续以官方编辑器／导出模板＋公开GDExtension为默认目标；旧Host唯一路线限制被取代，当前产物保持不变。引擎例外须先证明公开接口不能满足不可放弃要求、提出最小改动和成本，并取得用户针对性批准。此约束更新见唯一状态93.220；下文仍为先前源码审查，不冒充迁移或动态验收完成。

范围：用户要求“先审查一下能否使用 GDExtension 就实现”。本次读取当前 Runtime、两个 Host、godot-cpp 和固定 Godot 源码，并直接核对 Godot 官方源码。仅新增本文；没有修改 Runtime、Host、SDK、生成器、既有资格记录或活动路线，没有构建、启动引擎、诊断采集、benchmark 或补样。

## 1. 审查结论

**由实测（源码核验）推导：功能层面具备纯 GDExtension 的实现路径。没有发现类型化调用、对象构造/销毁、Ref 通知或脚本语言接入必须使用引擎私有 Host 才能实现的能力缺口。**

这支持开展“移除定制引擎依赖”的改造；不代表当前 c88a 已能运行在官方原版 Godot，也不代表可以把 Host cpp 原样编入 DLL。绑定 token/所有权、构造初始化、签名准入及 DLL 卸载必须重新接线和验证。完整迁移安全性与性能仍未验证。

**实测（源码核验）：** 当前 Runtime 本身确实经 `GDExtensionBinding::InitObject` 加载；造成定制引擎依赖的是强制获取 `jsbradge_get_engine_typed_host_v1` 和 `jsbradge_get_engine_object_host_v1`。`jsbradge_runtime.cpp:796` 的 required-mode 会拒绝缺少私有接口的 Host。Host 模块是部署依赖，不能因 Runtime 为 DLL 就称为官方引擎即插即用。

**实测（历史记录核验）：** 2026-09-04 的 `040349fd` 已包含上述 Host 和 required-mode。历史文档的 stock 路线禁令只能说明当时采用了什么路线，不能充当公开 API 不具备能力的证明。用户本次明确要求重新审查；本文不自行改变活动配置。

## 2. 基准和证据身份

- JsBradge 分支 `codex/full-commercial-framework`，HEAD `1d2f048ff467ba9083f463497573c0c7469a3657`；原脏成果保留。
- main 保持 `c17d284652206d48a49c8a8095776f5898c6d383`。
- 固定 Godot 源码 HEAD `001aa128b1cd80dc4e47e823c360bccf45ed6bad`。
- 本次核对的 `gdextension_interface.cpp`、`object.cpp`、`ref_counted.cpp`、`gdextension_manager.cpp` 相对该 Godot HEAD 没有工作区 diff。
- 已通过既定性能/长期合同的 c88a 仍是定制 b6c6 Host 下的结果，不向任何未来纯扩展产物转授。
- c88a 独立包的 `starter/addons/jsbradge_runtime/runtime.gdextension` 实际为 `compatibility_minimum="4.6"`、`reloadable=false`；旧 demo 配置的 `reloadable=true` 不能代表当前独立包。

关键文件 SHA256：

| 文件 | SHA256 |
| --- | --- |
| native/jsbradge_engine_typed_host/engine_object_host.cpp | 234f1f87103d03b68f04ee4927a51753602d8b9d83c799018a35de37e1bd1956 |
| native/jsbradge_engine_typed_host/engine_typed_host.cpp | d4fc9c2bd93917f4e6b6ff7d31deb7f737015638f62ac75126128ff4da3b78ab |
| native/jsbradge_runtime/core/jsbradge_native_method_kernel.cpp | d07fcc38ee974266f5757538c851562f7b13d9e2b25e1082c2a7952a11bb9cd1 |
| native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp | 597f97acc1e313c30d2e26f36f45df9de00988395491c0fe1a3593cc73376e0a |
| .tools/godot-4.6.2-src/core/extension/gdextension_interface.cpp | 5f3836249a8dfbc86b40276e2ff12d46f308b3d9ca7835bf64825de43315c8f2 |
| .tools/godot-4.6.2-src/core/object/object.cpp | c30136c7f3b8f2d21870a5c2d497ab97fff1b0b5a9fba136542a718cb3d6241e |
| .tools/godot-4.6.2-src/core/object/ref_counted.cpp | a0960ff2a265976dcd171de399c2fe7eaa458afdd208e4459bf81d9cd0ddbecc |
| .tools/godot-4.6.2-src/core/extension/gdextension_manager.cpp | dd0e6a6185c934ccbf26f6d4bb302b2acb78a0fd89a6ab9b1d7ea039f4758b79 |

下文行号均针对本次读取的源码，不把函数名匹配当作调用行为等价证明。

## 3. Engine Typed Host 的替代关系

**实测（源码核验）：** 当前 `engine_typed_host.cpp:348` 的执行核心是 `MethodBind::ptrcall`。公开 `gdextension_interface.cpp:1345` 的 `object_method_bind_ptrcall` 同样直接调用 `MethodBind::ptrcall`，不要求把全部参数先构造成 Variant。

| 当前职责 | 公开接口/实现路径 | 审查判断 |
| --- | --- | --- |
| resolve_method / resolve_method_descriptor | `classdb_get_method_bind`，配合已有生成签名和注册期元数据检查 | 可替代；不能只拿到非空指针就跳过签名准入 |
| call_bool/int/float_*、call_raw_ptrcall | `object_method_bind_ptrcall` + 当前 native 参数/返回槽 | 执行核心有直接替代；保留 receiver、实参、返回和生命周期校验 |
| static 方法 | 公开 ptrcall、空 receiver、已审核 static 元数据 | 功能路径存在；静态属性不能仅凭 hash 推断 |
| fixed StringName vararg | `object_method_bind_call` + 原固定参数 Variant | 功能路径存在；仍为 call，不能错用 ptrcall；不得调用后按错误再执行一遍 |
| raw ptrcall 后状态收敛 | 普通 ptrcall 返回后，在 DLL 内执行相同的有效性检查和必要状态查询 | 可组合实现；不保证与现有 fused 入口相同成本 |

**由源码推导：** 可保留 `BindingPlan -> native slots -> typed call -> return codec`。替换应发生在通用调用适配层，删除私有 Host proc-address/函数表依赖，直接使用公开函数指针；不必恢复按名称的逐调用反射、JSON/PAPI 分发，也不必每次物化 godot-cpp Object wrapper。

**实测（签名核验的差异）：**

1. 私有 Host 使用 `ClassDB::get_method`、精确 hash，以及参数/返回 `PropertyInfo`、static、vararg、类型化容器约束检查。
2. 公开 `classdb_get_method_bind` 会使用兼容 hash 查找；不等同于原精确匹配策略。
3. `MethodInfo::get_compatibility_hash`（`object.cpp:194`）不覆盖所有当前 Host 审核字段，例如 static 位和全部类型提示约束。不能把 hash 相同当作原全部审核已通过。
4. 公开 `ClassDB.class_get_method_list` 调用 `ClassDB::get_method_list`；固定源码 debug/release 两分支都由 `info_from_bind` 提供参数、返回、flags、默认值。可在注册期读取，与锁定的生成资料核对；这会有冷启动成本，不应放进热调用。

**未验证：** 注册期元数据的具体实现、兼容方法处理、数值宽度/精度和复杂返回槽的完整差分，以及替代后的机器码与耗时。

## 4. Engine Object Host 的逐项审查

| 当前职责 | 公开能力或 DLL 内可保留的机制 | 判断/必须保留的条件 |
| --- | --- | --- |
| open_session / begin_close / finish_close | DLL 内 session、原子状态、owner-thread、live/in-flight 计数 | 不需要引擎私有数据；关闭条件不能删除 |
| resolve_class | ClassDB 的公开 class_exists/can_instantiate、class tag | 功能可实现，保留类可见性和当前 editor/template 可构造性区别 |
| construct / construct_attached | 公开构造接口 + binding + Ref 初始引用事务 | 可实现，但初始化次序不是原样等价，见第5节 |
| attach / lookup / detach | `object_get_instance_binding` / `object_free_instance_binding` | 核心机制相同；token 与 godot-cpp 共存是关键改造点 |
| native-free 通知 | `GDExtensionInstanceBindingCallbacks.free_callback` | 无需增加引擎 listener；保留同步失效、精确撤销 identity，再入队 |
| Ref 增减通知 | `reference_callback` | 公开回调可参与能否删除的决定；不能把 bool 当成实时计数或通知严格顺序 |
| 当前 Node/Ref 状态 | Object ID、cast/class tag、Node.get_parent/is_inside_tree、RefCounted.get_reference_count | 公开方法可查询，不必镜像进 JS 堆；从引擎内直接访问改为 ABI 调用有成本风险 |
| 显式/GC 销毁 | `object_destroy` | 固定源码同样使用 memdelete；保留所有权、挂树检查和取消销毁后的回滚 |
| Ref 最后释放 | 公开绑定的 init_ref/reference/unreference/get_reference_count，受控成功后 object_destroy | 功能机制存在；必须保留一份 retain 的精确归还、回调确认及失败处理 |
| release_retained / abort_constructed | 公开状态查询、detach、unreference、object_destroy 的事务组合 | 可重建，不能用无条件 object_destroy 替代 |

**实测（源码核验）：** `gdextension_interface.cpp:1360/1370` 直接进入 `Object::get_instance_binding/free_instance_binding`。私有 Host 调用的也是这两个函数。因此公开路线并未天然失去原 instance-binding 锁及 free/reference 通知机制。

**实测（源码核验）：** `RefCounted::_bind_methods` 公开绑定了四个引用方法；`unreference` 把 instance-binding reference callback 的结果纳入最终是否删除。当前 Host 的受控释放、通知抑制和 Runtime 队列是我们自己的协议，不是只能存在于引擎里的能力。

**安全证明义务（待实现验证）：**

- native-free 回调返回前，旧 record 必须同步标记失效，并按 pointer/runtime/generation 精确撤销原 identity；不等到下次 JS 安全点才失效。
- record 回收前，binding 已解除，所有引用/销毁/GC 队列和在途回调已收敛；generation 与 epoch 继续防 ABA。
- 非 owner-thread 回调继续只执行允许的原子发布/队列操作；不进入 V8。owner-thread Ref true 的既有保活行为必须保留。
- 引用通知不作为计数镜像；按当前实际计数和通知序列复核决定降根。不能恢复已经否决的“最后一个 bool 就是当前状态”。
- GC 孤儿 Node 的挂树保护、显式 free 与自动回收的不同授权、cancel_free 后回滚继续存在。
- 任意线程并发销毁正在访问的 Object，不会因为换成公开 ABI 自动安全；本次不扩大原 Godot 线程/所有权合同。

## 5. 三个不能机械替换的边界

### 5.1 公开 binding token 与 godot-cpp 共存

**实测（源码核验）：** 当前 Host 使用每个 Runtime 的 session 指针作为 token（`engine_object_host.cpp:302` 附近）。公开接口说明的 token 是扩展入口收到的 library token。固定实现虽然按 `void*` 比较，不能据此承诺任意 session 指针就是稳定公开合同。

`GDExtensionManager::track_instance_binding` 只匹配已加载扩展的 library 指针（`gdextension_manager.cpp:290`）；`clear_instance_bindings` 以这个 token 清理。与此同时，godot-cpp 已把 `token=p_library`，并期望该 binding 指向自己的 Object wrapper。

**由源码推导：** 把 session 换成 library 指针会与现有 godot-cpp binding 争用；保留 session 指针又不能依赖编辑器自动追踪它。多 Runtime 同时绑定同一个原生对象也必须继续成立。这是实际的架构接线问题，不能靠“多挂一个回调”绕过去。

**未验证/进入实现前要定稿：** 一份 library binding 的所有权、与 godot-cpp wrapper 的协作、多个 Runtime 记录如何注册/解除。原外部 pointer map 和弱引用 identity 结构保持，不新增第四种 identity 缓存，也不复活 listener/route/observer 叠补丁。本文没有批准或实现新的 binding 布局。

### 5.2 构造完成阶段与错误回滚

**实测（源码核验）：** 当前 Host 调用 `ClassDB::instantiate`；公开 `classdb_construct_object2` 使用 `instantiate_without_postinitialization`。公开接口要求补发 `NOTIFICATION_POSTINITIALIZE`。两者对 editor placeholder 的处理也有区别，不能只替换函数名。

公开 ClassDB 单例的 `instantiate` 确实调用同一 `::ClassDB::instantiate`（`core_bind.cpp:1602`），但它返回 Variant，对 RefCounted 会形成 Ref。这提供了保留原构造行为的公开路径，同时引入不同的返回引用事务。较直接的 construct_object2 路线需要审查通知、引用、发布和失败回滚次序；两条不能未经验证混用。

**未验证：** 最终采用的构造路径及其完整语义等价。不得省掉 postinitialize、重复 init_ref，或在失败时释放尚有外部引用的对象。

### 5.3 TS/JS 热重载与 DLL 热卸载

**实测（源码/包核验）：** TS/JS reload 可以保持 DLL 已加载；当前 c88a 独立包实际为 `reloadable=false`。因此保持脚本热重载不要求同时实现原生 DLL 带活对象热卸载。

把回调实现移入 DLL 后，必须在释放回调地址前完成解除绑定、断开 Signal、停止生产者、排空队列及在途调用。当前 `finish_engine_object_host_close` 的多项归零门可以成为迁移基础，不能改成清空计数。公开反初始化回调本身不能被误当成一个任意时刻可安全拒绝卸载的完整协议。

**未验证：** 官方编辑器中带活对象的原生 DLL 热替换，包含其他扩展持有的 Callable/Ref。这项不从当前脚本 reload 验收继承，也不假称本轮已经解决。

## 6. 已有脚本/编辑器接入能否保留

**实测（源码核验）：**

- `godot/jsbradge_script_language.h` 继承公开的 `ScriptLanguageExtension`，通过 `Engine.register_script_language` 注册。
- `godot/jsbradge_script.h` 继承 `ScriptExtension`。
- `godot/jsbradge_script_instance.cpp:519` 使用 `script_instance_create3` 和 `object_set_script_instance`。
- ResourceLoader/ResourceSaver 接入也在扩展 DLL 内。
- Signal 回调类使用 godot-cpp 的 `CallableCustom`；该部分已有公开 GDExtension 接线。私有 fixed-vararg 发射入口仍需按第3节替换。

**由源码推导：** 不需要为了恢复官方编辑器支持重写 V8、TS 编译器、JS SDK 或整个 ScriptLanguage。应集中替换 Native/Engine 边界，并保留现有调用、安全、诊断和 reload 语义。

**未验证：** 官方原版编辑器的完整 TS 挂脚本/Inspector/资源导入/导出工作流。源码入口存在不等于这些产品流程已经验收。

## 7. 成本与平台审查

| 维度 | 由源码推导的影响 | 未验证部分 |
| --- | --- | --- |
| 性能 | 普通方法可保留 native slots 和同一 ptrcall 执行核心；Node/Ref 状态查询、构造完成和 binding 整合可能增加边界调用 | 任何 ns、百分比、是否仍达到 GodotJS；不能继承 c88a |
| 包体 | 删除随引擎分发的私有模块依赖，部分状态机代码转移到 DLL；V8 与生成绑定仍存在 | DLL/完整分发体积变化，不宣称一定更小；PC speed 的额外代码仍须可选 |
| 平台 | 公开 ABI 降低与引擎私有 C++ 的耦合 | Windows 以外的可用性和收益不从本审查继承 |
| 维护 | 可消除为 Host 定制编辑器/模板的交付要求；需要维护公开 ABI 版本、签名生成和完整生命周期适配 | 升级工时及自动兼容范围 |
| 正确性 | 原校验、外部 identity map、弱引用/roots、通知账本和回收队列可保留 | token 整合、构造/失败回滚、并发与卸载的新接线验证 |

| 平台 | 本次判断范围 |
| --- | --- |
| Windows V8 | 固定 Godot 源码中存在所需公开能力，支持进入迁移设计；尚无纯扩展新产物 |
| Android V8 | 原生 GDExtension 的适配方向可供后续审查，未构建、未验收，继续冻结 |
| 微信小游戏 | DLL/原生 GDExtension 结论不适用其 Web/WASM 加载边界；须按宿主实际能力另审，冻结 |
| 抖音小游戏 | 同样不能把 Windows C ABI 映射当作小游戏支持；冻结 |

**Amdahl 与收益边界：** 这里只能写 `T新 = T旧 - 私有边界成本 + 公开边界成本 + 新绑定/构造差额`。没有对应分项测量，不能填写数值。即便某部分理论可全部删除，整体加速上限也取决于其占比 f，即 `1/(1-f)`；当前没有证据给 f 赋值。此次改造首先恢复官方引擎插件交付，不能预支性能收益。

**可通用性：** 替换对象是两类 Host 的公共职责和整层引擎接入，不按 benchmark API 名称筛选。参数/返回计划仍由同一 API 元数据生成；方法/属性/容器/Signal 共用原语义。

**参照补齐后的价值：** 官方 Godot 插件交付、类型化 API、可选 speed/compact、构建和诊断、TS/JS 热重载与回滚、可追溯版本/验收。不能靠省略生命周期义务来证明产品价值。

## 8. 后续实施顺序建议（尚未执行）

1. 先定稿 library binding 所有权和多 Runtime/godot-cpp 共存设计；同时固定构造、Ref 释放和卸载事务。未解决这些接线前，不只做能启动的 Node 单接口演示。
2. 在 DLL 内建立统一公开 ABI 适配，替换私有 Typed/Object Host 依赖；保留生成计划、codec、identity、generation/epoch、根和回收协议。此项是整层迁移，不是两个后端运行时猜测切换。
3. 使用锁定的官方原版 Godot 验证启动、原正确性与完整非计时负载；保留原多 Runtime、外部销毁、父子销毁、Ref/GC、取消销毁、重入、reload/teardown 义务。
4. 完整正确性通过后，再按用户要求单次授权正式性能对照。官方 Host 与原共同 Host 不相同，新测试必须明确双方执行环境；不得把新旧独立批次当成只改变一个变量的 A/B。

本轮没有实施上述步骤。当前 c88a 及其资格封存保持原样；本文是可行性审查，不是纯扩展版本验收或新 benchmark 许可。

## 9. 官方来源

- [GDExtension 定义](https://docs.godotengine.org/en/4.6/tutorials/scripting/gdextension/what_is_gdextension.html)：共享库形式及公开接口边界。
- [固定 Godot 的公开接口实现](https://github.com/godotengine/godot/blob/001aa128b1cd80dc4e47e823c360bccf45ed6bad/core/extension/gdextension_interface.cpp)：方法调用、binding、销毁、构造、Ref、ScriptInstance。
- [固定 Godot 的接口声明资料](https://github.com/godotengine/godot/blob/001aa128b1cd80dc4e47e823c360bccf45ed6bad/core/extension/gdextension_interface.json)：library token 与 postinitialize 要求。
- [固定 Godot RefCounted 实现](https://github.com/godotengine/godot/blob/001aa128b1cd80dc4e47e823c360bccf45ed6bad/core/object/ref_counted.cpp)：公开绑定与引用通知/删除判定。
- [固定 Godot 扩展管理器](https://github.com/godotengine/godot/blob/001aa128b1cd80dc4e47e823c360bccf45ed6bad/core/extension/gdextension_manager.cpp)：binding 追踪与库重载顺序。
