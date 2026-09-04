# Windows V8 对象生命周期架构

状态：当前唯一架构仍有效。2026-09-03 正式 run 暴露的显式 `Object.free()` 与自动 GC 所有权混用问题，已经按第十三节完成通用 intent 分离，并通过真实 generated 返回物与前五生命周期场景的动态正确性验证。raw Engine Object 的构造、返回物化、identity 和 direct V8 调用主链保持不变；主工作树已经重新闭合 Windows development-stage 与统一五产物准入，当前输入的 r3 clean-checkout 可重建与统一 admission 也已闭合。最新正式 run 在启动双方引擎进程前因调度证据采集超时失败，这不推翻对象生命周期设计，也不产生性能结论；基础设施修复见第十四节。正式性能准入尚未闭合。

结论：Windows V8 使用 **Engine-resident Object Host + session-token instance binding + Runtime stable record**。仓库只维护这一套对象身份与销毁模型。本文只维护源码调用图、成本判断和架构不变量；实现进度见 `windows-v8-runtime-status.md`。

## 一、审计范围与源码版本

本次覆盖 Object 创建、返回物化、身份缓存、receiver 校验、weak callback、native free、显式释放、RefCounted、Node 所有权和 Runtime teardown。

| 源码 | 提交 |
| --- | --- |
| Puerts | `f2fc1b44ec1a9b94b7e231a133f64b5df5b9eee3` |
| GodotJS | `b1d8b3f4d4688d216657364ddc53db0813444411` |
| Godot 4.6.2 | `001aa128b1cd80dc4e47e823c360bccf45ed6bad` |
| godot-cpp | `6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d` |
| JsBradge | `codex/full-commercial-framework@c43b5967` 当前工作树 |

历史 benchmark 不参与本次架构判断。判断依据是源码调用链、共同成本和可消除成本。

## 二、Puerts 对象链路

源码入口：

- `.tools/puerts/unity/native/papi-v8/source/DataTransfer.cpp`
- `.tools/puerts/unity/native/papi-v8/source/CppObjectMapper.cpp`
- `.tools/puerts/unity/native/papi-v8/include/CppObjectMapper.h`
- `.tools/puerts/unity/native/papi-v8/include/ObjectCacheNode.h`

对象返回与缓存：

```text
DataTransfer::FindOrAddCData
  -> FCppObjectMapper::FindOrAddCppObject
  -> CDataCache.find(raw pointer)
  -> FObjectCacheNode::Find(TypeId)
  -> hit: Global.Get
  -> miss: InstanceTemplate::NewInstance
  -> BindCppObject
  -> internal fields + CDataCache + weak Global
```

GC 与解绑：

```text
CDataGarbageCollectedWithFree / WithoutFree
  -> optional class finalizer
  -> FCppObjectMapper::UnBindCppObject
  -> remove TypeId node
  -> erase pointer cache when the last node leaves
```

Puerts 的命中路径短，说明通用 mapper 不应承载多余控制面。但 raw pointer cache 与 TypeId 链没有覆盖 Godot native external free、地址复用、Node 所有权和 GDExtension reload 的完整语义，不能直接替代 Godot 生命周期模型。

## 三、GodotJS 对象链路

源码入口：

- `.tools/godotjs-source/bridge/jsb_type_convert.cpp`
- `.tools/godotjs-source/bridge/jsb_environment.cpp`
- `.tools/godotjs-source/bridge/jsb_environment.h`
- `.tools/godotjs-source/bridge/jsb_object_db.h`

对象返回与缓存：

```text
TypeConvert::gd_obj_to_js
  -> Environment::try_get_object
  -> ObjectDB.try_get_object(raw Object*)
  -> hit: ObjectHandle.Global.Get
  -> miss: expose class + NewInstance
  -> Environment::bind_godot_object
  -> RefCounted ownership setup
  -> ObjectDB slot + pointer index
  -> internal fields + Global
  -> Object::get_instance_binding(Environment token, callbacks)
```

GC：

```text
V8 first pass
  -> ObjectDB lookup
  -> Global.Reset
  -> second pass async request
  -> owner-thread free_object
  -> ObjectDB lookup/remove
  -> finalizer + native release
```

native free：

```text
Godot instance-binding free callback
  -> EnvironmentStore::access(token)
  -> Environment::verify_object
  -> ObjectDB lookup/remove
  -> Global.Reset
```

GodotJS 的优势是身份、RefCounted、native free、V8 两阶段 GC、线程转交和 teardown 位于同一个模型。其通用成本也很清楚：ObjectDB 同时维护 slot array、pointer index 和锁；receiver、native free 与 GC 会重复进入对象表。源码中的 raw pointer index 标记和 free path TODO 也说明它不是无条件最优实现。

## 四、JsBradge 当前对象链路

主要源码：

- `native/jsbradge_engine_typed_host/engine_object_host.cpp`
- `native/jsbradge_runtime/core/jsbradge_engine_object_host_abi.h`
- `native/jsbradge_runtime/core/jsbradge_engine_object_host_client.cpp`
- `native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp`
- `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`

JS 构造：

```text
generated constructor
  -> V8TypedObjectArena::construct_typed_object
  -> Object Host construct / ClassDB::instantiate
  -> arena stable record allocation
  -> Object Host attach
  -> Object::get_instance_binding(session, callbacks)
  -> V8 receiver token + Global
  -> godot-cpp wrapper only on a later cold path when required
```

对象返回：

```text
generated OBJECT_POINTER return
  -> temporary RefCounted guard when required
  -> materialize_v8_typed_object
  -> Object Host lookup
  -> hit: existing Global
  -> miss: V8 receiver + arena record + Object Host attach
```

native free：

```text
Object destructor
  -> Engine Object Host free callback
  -> session in-flight guard
  -> Runtime native-free MPSC
  -> owner-thread safepoint
  -> tombstone + Global reset + record finalize
```

weak GC：

```text
V8 weak callback
  -> Global.Reset
  -> GC MPSC
  -> owner-thread safepoint
  -> Host detach/release or destroy
  -> record recycle
```

Runtime 不维护全局 pointer-to-record 对象数据库。Godot Object 的 instance binding 是 native identity 索引，V8 internal-field token 是 JS 到 stable record 的热路径。

## 五、成本判断与当前缺口

| 事件 | Puerts | GodotJS | JsBradge 当前实现 |
| --- | --- | --- | --- |
| identity 命中 | pointer map + TypeId 链 | ObjectDB lock + pointer map + slot | Object 本地 binding mutex + token 短数组 |
| receiver 参数 | raw pointer | internal field + ObjectDB verify | arena + epoch + generation |
| native free | 通用 mapper未闭合 Godot 语义 | EnvironmentStore + ObjectDB 查找/移除 | Host callback 直接携带 stable record + MPSC |
| teardown | mapper cache drain | ObjectDB drain | arena record detach + callback barrier |

当前架构相对 GodotJS 删除了 Runtime 全局 ObjectDB、slot array、receiver ObjectDB verify 和 native-free 重复 map probe。8 月 31 日源码已经完成以下通用减法：

1. stable record 保存 raw Engine Object；receiver 存活、identity、direct V8 method 调用和显式 `.free()` 不再依赖 godot-cpp wrapper。显式销毁与自动 GC 的所有权语义已经按第十三节分离。
2. 非 RefCounted 对象构造和返回物化先查 Object Host identity，命中时直接复用 record/Global；首次需要 Variant 或 godot-cpp 冷路径时才惰性创建 wrapper。
3. arena allocation 不再把 wrapper 作为 record 存活前提，wrapperless 构造、native free、Node 所有权和 RefCounted GC 已通过动态整链。
4. `Node.add_child/remove_child/reparent/set_owner` 只是 object-argument signature family 的代表性门禁，生成器对该 direct Host 族统一使用 raw receiver/raw Object 参数，不是逐接口特调。

当前仍存在的公共成本与未冻结边界：

1. identity miss 仍必须分配 V8 wrapper、stable record、Global 与 instance binding；这些是首次物化成本，不能用借用对象跳过生命周期登记。
2. RefCounted 初始 retain 与 Host attach 尚未合并为一个事务；在该事务完成前不得为减少调用步骤而缩短其生存期。
3. Runtime 与 Object Host 之间仍有版本化 C ABI 边界；Object 本地 binding 仍使用 mutex 与短数组扫描，并非无锁。
4. 全量 generated method/property Host 分支和 Object 参数已经统一前移到 wrapper 冷路径之前，但仍需通过当前源码的完整 development-stage、clean-checkout 与正式性能门禁证明没有正确性或组合负载退化。
5. 类模型已经把“extension API 暴露类型”和“当前宿主可构造类型”拆开。editor 与 template-release 已按本次 Object Host ABI 重建，但完整 Windows 非计时门禁尚未基于该输入重新闭合。

因此源码审计只能证明控制面更少、native-free 链更短，不能预先证明端到端一定超过 GodotJS 20%。下一步是重新闭合通用正确性与五产物准入；若后续正式性能不达门槛，只能继续寻找跨 API 的结构性减法，不能回到逐接口特调。

## 六、类型暴露与宿主可构造性

类模型必须拆成两个互不替代的维度：

1. **类型可暴露**：generated metadata 足以注册 JS constructor symbol、prototype、继承关系、静态成员和实例成员。
2. **当前宿主可构造**：Engine Object Host 通过 `ClassDB::class_exists` 与 `ClassDB::can_instantiate` 确认当前 editor/template 构建确实可以创建 native instance。

宿主缺失或不可实例化的类仍必须完成类型与原型注册，constructor data 以空 `engine_class` 表示当前宿主不可构造。只有用户实际执行构造时才抛出稳定错误 `JSB_CLASS_NOT_CONSTRUCTIBLE`；constructor registry 自身缺失才使用 `JSB_METHOD_NOT_BOUND`。任何具体类名都不得进入 Runtime 特判。

该拆分已经在当前源码中实现并通过静态回归。wrapperless 阶段曾由完整 Windows development-stage 验证 typed namespace 初始化、full-property 与对象生命周期闭包；本次 Object Host intent/ABI 变化后该总门禁必须重新执行。该模型不改变 Object Host identity、session、stable record 或销毁路线，也不重新开放旧路线。

## 七、身份、record 与 ABA 不变量

1. Object Host session 由 Engine 分配并作为 Godot instance-binding token；Runtime 只持 opaque handle。
2. attach 前 record 不可发布给 V8；attach 返回 existing 时只能复用已通过 arena、epoch、generation 和状态校验的 record。
3. stable record 位于分页 arena，在 callback 期间不移动；回收必须同时满足 binding 已移除、队列已排空且 generation 已推进。
4. V8 receiver 必须校验 arena、runtime epoch、generation、active 和 native-destroyed。
5. Object 地址不参与跨生命周期 identity；地址复用不能复活旧 record。
6. native free、weak GC 和 RefCount transition callback 只入队，不直接调用 V8 或释放 Runtime C++ 对象。

## 八、所有权语义

### Engine-owned Object

native Object 存活期间保持唯一 JS identity。native destructor 的 Host callback 是销毁确认，Runtime 不凭预测提前回收 record。Engine-owned 只表示 V8 weak GC 不得自动销毁 native Object，不表示用户不能显式调用 Godot 的 `Object.free()`。

### Node

JS 创建的 Node 在无 parent 且不在 SceneTree 中时才允许由 V8 weak GC 自动释放；进入树后由 Engine 所有权规则约束。该规则只属于自动 GC。用户显式调用 `Object.free()` 时应遵循 Godot 本身的同步销毁语义，不能被自动 GC 的 attached 状态规则拦截。

### RefCounted

Runtime wrapper 精确持有一次引用。外部引用变化由 Host callback 投递到 owner thread，并在 strong/weak Global 间切换。最终 `unreference` 与 `memdelete` 由 Host 在受控 release transaction 内完成。

### 显式释放

显式释放意图与自动 GC 所有权正交。对任意有效的非 RefCounted Object，Runtime 请求 Host 执行同步显式 destroy；Host 校验 owner thread、session、record 和 instance binding，但不以 Engine-owned 或 Node attached 拒绝用户明确的 `free()`。RefCounted 继续拒绝 `free()`，由引用计数释放。Object destructor callback 提供最终确认，record 只在确认后回收。

## 九、线程、reload 与关闭

- attach、construct、显式释放和 ptrcall 只在 Runtime owner thread 发生。
- V8 weak callback、native-free callback 和 RefCount callback 只做原子状态与 MPSC 入队。
- reload 先停止 JS 入口，再把 session 置为 closing，detach 全部 active record，排空队列并等待 in-flight callback 为零。
- live binding、active record、pending queue 或 callback 未归零时，session close 必须失败，Runtime DLL 不得卸载。

## 十、ABI 与实现约束

- Object Host 使用独立、版本化、带 `struct_size` 的 proc-address C ABI。
- Host fingerprint、Godot version、capability 或 ABI 不匹配时 fail-closed。
- release 与 test-probes 编译相同实现；测试变体只增加故障探针。
- generated constructor、对象返回、receiver/Object 参数和 MethodBind ptrcall 统一使用 core Object pointer 与 stable record。
- Variant、容器、TypedHandleStore 不能成为 Windows V8 的对象 identity 或 native-free backend。

## 十一、正式准入

正确性先覆盖 constructor、identity、external native destroy、RefCounted、Node、explicit free、多 Runtime、reload 和长会话。随后才执行 `windows-v8-performance-acceptance.md` 定义的唯一正式性能准入。

当前设计不以 `object_create_free` 单项结果成立；只有生命周期 family 下置信界达到约 `1.20` 且 canonical 负载不恶化超过约 5%，Windows 才具备性能冻结条件。

## 十二、源码设计评审：raw Engine Object 优先物化

### 12.1 已确认并已删除的第一层公共冗余

源码逐调用核对曾确认，旧对象返回链在 Object Host identity lookup 前创建 godot-cpp wrapper，并在 arena allocation 中重复查询 identity。当前源码已经删除这两项公共冗余：非 RefCounted raw Object 返回先进入 Object Host，identity hit 直接复用 stable record，identity miss 才进入必要的冷路径；constructor、identity、`.free()` 与 native-free 也统一以 record 中的 raw Engine owner 为依据。

三者在非 RefCounted 对象返回命中上的公共成本如下：

| 实现 | identity 命中前的必要步骤 |
| --- | --- |
| Puerts | raw pointer hash lookup、TypeId 节点 lookup |
| GodotJS | ObjectDB 读锁、pointer hash lookup、slot lookup、Global 读取 |
| JsBradge 旧实现 | godot-cpp instance binding、Object Host session binding lookup、stable record 校验、Global 读取 |
| JsBradge 当前 direct V8 主链 | raw Engine Object、Object Host session binding lookup、stable record 校验、Global 读取 |

这一步证明推荐路线可以在不复制 GodotJS ObjectDB 的前提下删除 Runtime 自己引入的 wrapper-first 成本，但它还没有覆盖所有 generated thunk。

### 12.2 第一阶段实施结果

1. 非 RefCounted 对象返回、V8 materialization、identity hit/rebind 和 arena allocation 已按 raw Engine Object 路线实现。
2. constructor 与 stable record 已保存 raw Engine Object，wrapperless construct/native-free/GC 已闭环；wrapperless explicit free 的机制已存在，但旧实现错误复用了自动 GC 所有权限制，修复见第十三节。
3. direct V8 method signature family 已优先携带 raw receiver 和 raw Object 参数进入 required Engine Typed Host。
4. RefCounted 返回继续保持立即 retain 语义；`retain + attach + binding state` 单事务仍是后续公共优化，不得在事务完成前缩短对象生存期。

### 12.3 当前审核通过的第二阶段

下一步只做一个系统性改动：把 generated method/property thunk 的 Engine Typed Host 分支统一前移到 wrapper 物化之前。

1. receiver ABI 使用 `JsBradgeValidatedObject`/raw Engine owner，不以 `Object *` 作为 Host 热链入口。
2. Object 参数在 Host 分支解码为 raw Engine owner；只有 Host 不可用的冷路径才解码为 godot-cpp wrapper。
3. scalar、flat value、native Variant 与普通 property thunk 使用同一 raw receiver 原则，不允许 property accessor 在 Host 前调用 `internal::get_object_instance_binding`。
4. 生成器必须覆盖全族、重复生成 SHA 幂等，并由静态门禁证明没有具体类名或方法名特调。
5. release/test-probes/editor/template-release、Object Host、full-property 与完整 Windows correctness/stability stage 曾在 wrapperless 输入上闭合；2026-09-03 的正式 run 随后暴露显式 free 语义缺口，修复与当前重新验收状态由第十三节记录。

### 12.4 正确性不变量

- raw Engine Object 只能在 owner thread 同步使用；native free callback 仍只携带 stable record 入队。
- raw pointer 不是跨生命周期 identity。identity 仍由 session-token binding、record generation 和 runtime epoch 共同决定。
- raw lookup miss 之后创建 wrapper 前，RefCounted 必须已有受控 retain；没有 retain 事务时必须使用旧安全路径。
- weak callback 后重新物化必须复用原 record，不能让同一 session、同一 native Object 同时存在两个 active record。
- 动态派生类型在首次 miss 时仍由 godot-cpp wrapper/registry 确认；identity hit 直接采用 record 已冻结的动态 class id。

该方案在理论上严格少于 GodotJS 的 ObjectDB lock + pointer map + slot 成本，也少于 JsBradge 当前的 wrapper-first 成本；这是值得实施并进入后续正式性能准入的结构性优势。源码成本减少不等同于已证明超过 20%，正式结论仍只能来自既定 canonical 门禁。

## 十三、源码设计评审：显式 Object.free 与自动 GC 所有权分离

### 13.1 正式失败与精确调用链

2026-09-03 的单次正式 run 在 GodotJS slot 1 发布有效样本后，于 JsBradge slot 1 的 raw publication 前失败。非计时、同 DLL 的场景隔离确认：`object_create_free` 按正式 10,000 次、20 轮预热、20 轮测量完整通过；失败精确发生在紧随其后的 `object_return_first_materialization` 第 1 次预热：

```text
Node::duplicate()
  -> generated Engine Typed Host ptrcall
  -> OBJECT_POINTER / raw Engine Object
  -> materialize_v8_engine_object
  -> Object Host identity miss + stable record attach
  -> ENGINE_OWNED_OBJECT
  -> duplicate.free()
  -> V8TypedObjectArena::dispose_validated_receiver
  -> 以 ENGINE_OWNED_OBJECT 拒绝
```

返回对象被标为 Engine-owned 本身不是根因。GodotJS 也只把 JS constructor 创建的非 Ref 对象标为 `js_owned_non_ref`，普通方法返回对象默认不获得自动 GC 销毁权。根因是 JsBradge 把这项 **自动 GC 策略** 错误地复用于用户明确调用的 **显式 Godot API**。

Godot 4.6.2 的 `Object::callp("free")` 对任意有效非 RefCounted Object 直接 `memdelete(this)`；GodotJS 的 `_godot_object_free` 同样直接调用 `free`，不检查 `js_owned_non_ref`。`js_owned_non_ref` 只在 weak GC finalization 中决定是否自动释放 native Object。因此当前 JsBradge 的 Engine-owned 拒绝和 Node attached 拒绝都不是 Godot/GodotJS 兼容语义。

### 13.2 否决方案

1. 不把 `Node.duplicate` 或 benchmark 场景列为特例；这会形成单 API 补丁，且遗漏 `PackedScene.instantiate` 等同类新对象返回。
2. 不把所有 Object 返回值改成 JS-owned；extension API 没有足够的通用 ownership 元数据，借用返回值会被 weak GC 误删。
3. 不放宽自动 GC 的 Engine-owned/attached 规则；自动回收仍必须 fail-closed，避免删除 Engine 持有对象。
4. 不经 Variant、PAPI、字符串 `free` 分发或 GDScript fallback；显式销毁继续走 raw Engine Object + Object Host。

### 13.3 审核通过的方案

在现有 Object Host v1 函数表中增加显式销毁能力与显式 intent 值，不新增 listener、observer、sidecar 或 ABI 4 路线：

```text
JS Object.free()
  -> 一次 receiver token 校验
  -> stable record（保留 ENGINE_OWNED / JS_OWNED 原分类）
  -> 拒绝 REF_COUNTED
  -> Object Host destroy(EXPLICIT)
  -> Host 校验 owner thread/session/record/binding
  -> memdelete(Object)
  -> instance-binding free callback 同步确认
  -> tombstone + record recycle
```

自动 GC 路线继续只允许 JS-owned 且未 attached 的非 Ref Object，并使用原 JS ownership intent；两条路线共享 record、binding callback 和销毁确认，但不共享授权条件。Object Host capability 与 fingerprint 必须更新，旧宿主必须 fail-closed，不能静默接受新 Runtime。

### 13.4 正确性与验收不变量

- 显式 free 不改变 record 的来源 ownership；它只携带本次调用 intent。
- Engine-owned、JS-owned、detached Node、attached Node 均必须按 Godot 语义同步销毁并使旧 receiver tombstone。
- RefCounted.free 必须稳定拒绝，不能退化成一次 wrapper `unreference`。
- Host destroy 失败前不得遗留半 tombstone record；成功必须观察到 destructor callback，且 live binding、pending queue 和 active record 最终归零。
- 动态回归必须覆盖 `duplicate().free()`、Engine-owned 借用对象显式 free、attached Node 显式 free、RefCounted 拒绝、native external free、weak GC 与 teardown；静态回归必须证明不存在具体类名/方法名特调。
- 修复后重建 release/test-probes/editor/template-release/共同宿主，重新运行 Windows 完整非计时门禁。不得重试本次正式 benchmark；下一次正式 run 仍需用户新的单次授权。

### 13.5 实施与动态审核结果

当前实现已经把显式意图落实为 Object Host 的独立 capability 与 ownership intent。`dispose_validated_receiver` 只对 RefCounted 返回专用拒绝；Engine-owned 与 JS-owned 非 Ref Object 都进入同一受控销毁事务。事务在调用 Host 前先保护 stable record 与 signal disconnect 状态；Host 拒绝时恢复 record、Node 链和 signal transaction，Host 成功时以同步 instance-binding free callback 确认 native 销毁，再 tombstone receiver、推进 generation 并回收 record。自动 GC 路线仍只允许 JS-owned 且未 attached 的 Node，不受显式 intent 放宽影响。

动态审核已经通过以下两层：

1. Object Host arena 在两个独立 Runtime session 中真实从 Node prototype 调用 generated `duplicate()`，返回 record 保持 `ENGINE_OWNED_OBJECT`，随后从返回 wrapper 调用 `free()`；两次均得到 `generatedReturnExplicitFreeCommitted=true`，generation 推进、raw owner 清空、ObjectDB 实例消失、Host live binding 减一且 confirmation miss 不增加。
2. 隔离诊断工程使用当前正式 release DLL，按正式源码中的前五生命周期场景、原迭代数、20 轮预热和 20 轮完整重放。五个场景全部完成，generated method dispatch 为 5,600,210 次，显式销毁与 native destroy 均为 1,600,005，Engine Typed Host reject 为 0，释放队列归零。

## 十四、正式调度证据基础设施审核

### 14.1 最新失败边界

正式 run `windows-v8-canonical-mechanisms-20260903T081206Z-39948` 的失败发生在 `runWindowsJobContainedProcessSync` 之前：controller pre 调用 `captureWindowsProcessScheduling` 应用 affinity/priority 并采集系统资源时，固定 10 秒的 PowerShell 子进程返回 `ETIMEDOUT`。manifest SHA-256 为 `2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c`，双方所有 process lineage 均为 `null`，无 raw sample、sample 或 provenance。因此它只能证明旧调度证据基础设施存在启动前阻断，不能支持任何 GodotJS/JsBradge 性能判断。

### 14.2 方案判断

旧实现的系统资源证据来自 `Win32_OperatingSystem` 与 `Win32_PerfRawData_PerfOS_Memory`，祖先链来自 `Win32_Process`。这些值本身有效，但正常正式链路把服务型 WMI/CIM provider 冷启动置于单个固定 10 秒调用中；即使热状态重放通常只需约 0.75 至 1.56 秒，也无法证明冷启动不会再次阻断。单纯增大 timeout 只扩大等待窗口，不消除服务依赖，否决。

审核通过的通用方案是直接使用 Windows 内核/PSAPI 已有快照接口：`GetPerformanceInfo` 提供 physical available/total 与 commit total/limit，Toolhelp32 进程快照提供 parent PID 链；进程自身 Working Set/Private Bytes 仍来自 `System.Diagnostics.Process`。该方案不改变对象绑定、wrapper、weak callback、native free 或任何 benchmark 场景语义，也不含具体 API 特调。

### 14.3 证据版本与失败不变量

- 不放宽固定 10 秒上限；超时和启动失败继续硬失败。
- 新资源来源使用 `jsbradge-windows-benchmark-resource-snapshot-v2`，新调度 envelope 使用 schema 5；历史 schema 4/v1 只能按旧 WMI source map 验证，不能混用。
- controller 的 lightweight capture 不加载 native provider；pre/post 资源采集加载 PSAPI 但不执行祖先链；Godot 子进程同时采集 Toolhelp32 祖先链和 PSAPI 资源。
- 失败必须写入 code、timeout、policy mode、ancestry/resources 开关和 provider 列表；不得只留下无法定位的 `spawnSync powershell.exe ETIMEDOUT`。
- 该修复只恢复正式采样基础设施资格。最新授权已消耗且本轮不得重试；下一次正式 run 仍需用户新的单次明确授权。

原生祖先与资源联合采集的非计时实测约 0.62 秒。真实 Windows Job 调度回归、engine affinity、benchmark core、编排、GodotJS/JsBradge runner、处理器拓扑、证据扩展以及 canonical contract/runner/report 回归全部以退出码 0 通过。它们不属于正式性能样本，正式性能仍无结论。

修复后的项目文档、唯一活动路线、中文可读性门禁与 `validate:windows-v8-canonical-admission` 也已以退出码 0 通过；这仍不构成新的正式 run 授权。

### 14.4 当前生命周期证据状态

上述证据同时覆盖 attached Engine-owned Node 显式释放、RefCounted 拒绝、external native free、weak GC、父子销毁和双 session teardown。`duplicate` 只出现在 test-probe 与既有 benchmark 场景中，生产销毁判断不含具体类名或方法名，因此不是单 API 特调。该审核只关闭本次正确性根因；主工作树已经基于当前输入重新通过完整 Windows development-stage 与统一五产物准入。当前 canonical 共同宿主 SHA-256 为 `53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`，输入指纹为 `5a1d796493ce3f161fb0be23e84be1c74b53d4e3f8f76428de8243b2c4541b7c`，provenance SHA-256 为 `2a039154afa9b12a9a08060f31059fee7edaef64b82f6c14e4dad69bd82d080f`。当前输入的 r3 clean-checkout 已从源码重建五个 Windows 产物，并以退出码 0 通过完整 development-stage 与统一 admission；正式性能仍无结论。

## 十五、receiver token safepoint 不变量与失效路径清单

### 15.1 为什么需要这一节

每次 generated 方法/属性调用都要经过 `snapshot_v8_typed_object_receiver` 与 `resolve_record_pointer_fields`：两次 internal field 读取（field 1 是 tagged value，还要 `IsUint32` 类型检查）、约 18 项分支校验、一次 `native_destroyed` 的 atomic acquire 载入、六项输出写入，跨三个 cache line；Object 参数走的非 trusted 变体还要再加一次地址区间二分与一次取模除法。GodotJS 的同一位置只有一次 internal field 对齐指针读取。

这笔按调用计费的开销把 `ptrcall + typed metadata` 相对通用 Variant 调用的删除红利整额抵消掉了，是 `method_call`、`property_get_set`、`vector3_write` 停在持平的直接原因。本节的任务是确定：这 18 项校验能否被一次 null 测试替代，以及替代之后正确性由什么保证。

### 15.2 需要成立的三条不变量

```text
I1  所有 JS → native 调用只在 Runtime owner thread 发生。
I2  所有会使已发布 record 失效的写入，只在 owner thread 且不在一次 JS 调用内部发生。
I3  每一处使已发布 record 失效的位置，都会把该 record 对应 wrapper 的 internal field 0 置空。
```

I1 与 I2 已经是本文第九节的既有约束；I3 是需要补齐的部分。三条同时成立时，调用中读到非空 field 0 即等价于"该 record 在本次调用期间有效"，因为任何使其失效的写入都必须先经过 I3 把指针置空，而 I2 保证那件事不可能发生在本次调用中途。

### 15.3 失效点全清单

只读审计覆盖 `v8_typed_object_arena.cpp` 中所有 `active = false`、`native_destroyed.store(true)` 与 generation 推进的位置：

| 位置 | 函数 | 阶段 | 是否需要 I3 |
| --- | --- | --- | --- |
| 707、761 | `allocate` | 分配期，record 未发布给 V8 | 否 |
| 2360 | `release_rid` | `V8OwnedTypedRid`，不是对象 receiver | 否 |
| 2454 | `construct_typed_object` | 构造失败，attach 前未发布 | 否 |
| 3403 | `rollback_failed_allocation_on_owner_thread` | owner thread，安装失败回滚 | 是（wrapper 可能已创建） |
| 3595 | `destroy_validated_raw_engine_record_on_owner_thread` | owner thread，显式销毁 | 是 |
| 3635 | `retire_validated_deferred_record_on_owner_thread` | owner thread safepoint | 是 |
| 3749、3759、3856 | `finalize_record_release_on_owner_thread` | owner thread safepoint | 是 |
| 3878、3879 | `tombstone_host_binding_before_release` | owner thread，native 销毁确认 | 是 |
| 3921、3959 | `recycle_record_on_owner_thread` | owner thread，generation 推进与回收 | 是 |
| 2017、2101 | `teardown` | owner thread，session 关闭 | 是 |
| 4005 | `reset_runtime_caches` | owner thread | 是 |

**全部失效点都在 owner thread，且都不在一次 JS 调用内部**（构造/安装失败回滚发生在调用内，但那时 record 尚未成为任何存活 wrapper 的有效 token）。因此 I2 成立，不需要新增线程原语。

### 15.4 已发布 record 的 wrapper handle 可用性

`V8TypedObjectRecord` 自带 `v8::Global<v8::Object> js_object`（`v8_typed_object_arena.h:170`），因此每个需要 I3 的位置手上都已经有 wrapper handle。三点实现约束：

1. `Global::Reset()` 不需要 HandleScope，但取 `Local` 需要。当前 drain/finalize/recycle 路径只做 `js_object.Reset()`，**没有** HandleScope；只有 signal 事务函数（3075、3186、3220）建立了 `Isolate::Scope + HandleScope`。因此 I3 需要在这些冷路径各加一个 HandleScope。它们每个对象死亡只跑一次，不在按调用计费的路径上。
2. 顺序必须是"先取 Local 清 field 0，再 `Reset`"。`Reset` 之后 Global 为空，就再也拿不到 wrapper。
3. `js_object.IsEmpty()` 为真时跳过：这只发生在 weak GC 已经收走 wrapper 之后，此时不可能存在任何 JS 引用，没有需要拦截的调用。V8 weak callback 第二阶段禁止访问对象，本方案不在第二阶段取 Local，因此不冲突。

### 15.5 证明

设一次 JS 方法调用在 owner thread 上从 `t0` 进入 native、到 `t1` 返回。

由 I1，`[t0, t1]` 期间不存在其他线程执行 JS 调用。由 I2，任何使 record 失效的写入也在 owner thread 上，因此它要么完全早于 `t0`，要么完全晚于 `t1`——不可能与本次调用交错。native free、weak GC 与 RefCount 回调即使来自后台线程，也只做原子状态与入队，真正的失效发生在随后的 owner-thread safepoint，即晚于 `t1`。

于是只需区分两种情况。若失效发生在 `t0` 之前，则由 I3，wrapper 的 field 0 已被置空，`t0` 读到 null，调用被拒绝。若失效发生在 `t1` 之后，则 `[t0, t1]` 内 record 一直有效，读到的非空指针可以安全使用。

因此在 I1、I2、I3 同时成立时，**一次「读 field 0 + null 测试」与现行 18 项校验在可观察行为上等价**。generation、epoch、arena 区间、`active`、`native_destroyed` 的按调用复核，在这个不变量下只用于防御 I3 自身的实现缺陷，不用于防御任何真实竞态。

### 15.6 删除后的形态

release 构建的 receiver 路径：

```text
InternalFieldCount 检查（模板固定，可在构造期一次性保证）
GetAlignedPointerFromInternalField(0)
非空测试
```

field 1 的 generation 读取与 `IsUint32` 检查从热路径消失。18 项校验整体降级到 `JSBRADGE_ENABLE_TEST_PROBES` 构建，并继续在 test-probes 回归中作为 I3 的守卫断言运行；release 与 test-probes 仍编译同一实现，差异只限探针，符合第十节约束。

### 15.7 残余风险与必须新增的负向回归

I3 是唯一新增的人工不变量，它的失效方式是"新增了一条失效路径却忘了置空"。因此必须同时加入静态与动态防回归：

1. 静态：禁止在 `V8TypedObjectRecord` 上出现新的 `active = false`、`native_destroyed.store(true)` 或 generation 推进位置而不伴随 token 置空；这一条按位置清单断言，不按具体类名或方法名断言。
2. 动态：对每一条 15.3 中标记为"是"的路径，验证失效后从旧 wrapper 调用方法会稳定抛出，而不是访问已回收 record。现有双 session arena、reload、长会话与 soak 门禁已经覆盖这些路径的销毁与归零，需要补的是"旧 receiver 再调用"这一侧的断言。
3. 显式 free 路径今天已经通过 `tombstone_v8_typed_object_token` 满足 I3（`v8_typed_bindings.cpp:5593`），可作为其余路径的实现样板。
