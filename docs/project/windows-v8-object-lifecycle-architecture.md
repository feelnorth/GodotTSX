# Windows V8 对象生命周期架构

**2026-10-30 用户最新部署约束：** 生命周期能力优先通过公开 GDExtension 在 DLL 内实现；不到万不得已不自行编译 Godot，任何引擎例外须先证明公开接口缺口并取得针对性批准。下文 Engine-resident Object Host/session-token 描述保留为当前 c88a 与历史实现事实，不再是必须保留定制引擎的产品限制。外部 pointer map＋弱引用、现有 generation/epoch、安全回收及孤儿 Node GC 义务保持。library binding 与 godot-cpp／多 Runtime 共存、构造／Ref释放和卸载事务尚未完成迁移设计，不能直接换token或删除安全检查。详见[源码审查](godottsx-stock-gdextension-feasibility-audit-2026-10-30.md)及唯一状态93.220。

最新补正（2026-09-10，18.16 Runtime-only 批）：后文按日期保留的“Ref 回调只发布／入队”及“通知严格交替／最后 bool 即当前状态”均不是当前完整合同。owner-thread true 在入队后单向提升现有根，worker 只发布；GC prologue 和首次 wrapper 绑定对未核对通知保守保活，GC 内不查 Host。正常安全点通过既有 Host V1 query_binding_state 查询实际计数；失败或出现新通知不消费旧快照，保留 queue pin、native retain 和强根，待后续核对。attach／constructor 不吞掉已到达通知；weak first-pass 只 Reset，不复活；已真正回收后的迟到 Ref 按原 4.2／12.2 冷重建许可处理。18.15 的确切一份 retain 归还、detach 后退休收尾和失败重试不变。实际产物及有限交错测试仅由 Windows 状态第三十八节维护，不称全部 GC 并发证明；18.14 的 Godot 核心改造已撤回，Host／Godot 核心、外部 identity map 与孤儿 Node GC 均未改。

本文保留当前实现与历史专项证明；目标架构以 [2026-09-07 独立审查稿及第十二节实施合同](godottsx-final-architecture-and-handoff-2026-09-04.md) 为准。当前确认业务销毁与桥接回收的职责分离，现有孤儿 GC 兜底保留；旧 D1 删减提案不是当前实施前提，GC 所有权语义未切换。

状态（2026-09-08）：第十七节安全修正优先于此前 I3 的充分性证明。release 存活/session/generation 校验及 Fast API 隔离继续保留，Host ABI 未改。普通实例 native-slot 与外部 identity map 的结构／功能验收事实见 `windows-v8-runtime-status.md` 第二十节，对当前完整候选的最新单次正式性能失败见第二十一节。实施合同在唯一目标架构第十二节；保留必要安全检查，当前不默认追加局部优化或新的生命周期改造。本次性能验收没有修改 Runtime。

历史构建记录中“主工作树已经重新闭合 Windows development-stage 与统一五产物准入”和“当前输入的 r3 clean-checkout 可重建与统一 admission 也已闭合”只对应各自旧快照，不能替代当前未提交安全增量的独立重建。

当前源码结论（2026-09-08）：Windows V8 的 identity 命中已改为 **Runtime 外部 pointer map + 现有 wrapper 弱引用／必要 roots**；Engine-resident Object Host 的 session-token instance binding 保留在 attach、失效通知与回收链，不再承担热 identity 查找。原 Runtime stable record 仅作现有存储，其 generation/GC 协议保留，没有新增第四种缓存。下文早期“当前对象链路”按日期保留为历史；本批具体实施、安全与成本只维护于目标架构第十二节，动态事实见 `windows-v8-runtime-status.md` 第二十节。

## 一、审计范围与源码版本

本次覆盖 Object 创建、返回物化、身份缓存、receiver 校验、weak callback、native free、显式释放、RefCounted、Node 所有权和 Runtime teardown。

| 源码 | 提交 |
| --- | --- |
| Puerts | `f2fc1b44ec1a9b94b7e231a133f64b5df5b9eee3` |
| GodotJS | `b1d8b3f4d4688d216657364ddc53db0813444411` |
| Godot 4.6.2 | `001aa128b1cd80dc4e47e823c360bccf45ed6bad` |
| godot-cpp | `6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d` |
| GodotTSX | `codex/full-commercial-framework@c43b5967` 当前工作树 |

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

## 四、GodotTSX 当前对象链路

主要源码：

- `native/godottsx_runtime/core/godottsx_engine_object_host_abi.h`
- `native/godottsx_runtime/core/godottsx_engine_object_host_client.cpp`
- `native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp`
- `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`

Windows 产品通过公开的 GDExtension 接口管理这些绑定。2026-12-10 的 E1 对比模板仅增加 GodotJS 模块，原来的 GodotTSX 引擎模块已移除。宿主回执见[状态文档 93.350](windows-v8-runtime-status.md)。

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

| 事件 | Puerts | GodotJS | GodotTSX 当前实现 |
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
| GodotTSX 旧实现 | godot-cpp instance binding、Object Host session binding lookup、stable record 校验、Global 读取 |
| GodotTSX 当前 direct V8 主链 | raw Engine Object、Object Host session binding lookup、stable record 校验、Global 读取 |

这一步证明推荐路线可以在不复制 GodotJS ObjectDB 的前提下删除 Runtime 自己引入的 wrapper-first 成本，但它还没有覆盖所有 generated thunk。

### 12.2 第一阶段实施结果

1. 非 RefCounted 对象返回、V8 materialization、identity hit/rebind 和 arena allocation 已按 raw Engine Object 路线实现。
2. constructor 与 stable record 已保存 raw Engine Object，wrapperless construct/native-free/GC 已闭环；wrapperless explicit free 的机制已存在，但旧实现错误复用了自动 GC 所有权限制，修复见第十三节。
3. direct V8 method signature family 已优先携带 raw receiver 和 raw Object 参数进入 required Engine Typed Host。
4. RefCounted 返回继续保持立即 retain 语义；`retain + attach + binding state` 单事务仍是后续公共优化，不得在事务完成前缩短对象生存期。

### 12.3 当前审核通过的第二阶段

下一步只做一个系统性改动：把 generated method/property thunk 的 Engine Typed Host 分支统一前移到 wrapper 物化之前。

1. receiver ABI 使用 `GodotTSXValidatedObject`/raw Engine owner，不以 `Object *` 作为 Host 热链入口。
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

该方案在理论上严格少于 GodotJS 的 ObjectDB lock + pointer map + slot 成本，也少于 GodotTSX 当前的 wrapper-first 成本；这是值得实施并进入后续正式性能准入的结构性优势。源码成本减少不等同于已证明超过 20%，正式结论仍只能来自既定 canonical 门禁。

## 十三、源码设计评审：显式 Object.free 与自动 GC 所有权分离

### 13.1 正式失败与精确调用链

2026-09-03 的单次正式 run 在 GodotJS slot 1 发布有效样本后，于 GodotTSX slot 1 的 raw publication 前失败。非计时、同 DLL 的场景隔离确认：`object_create_free` 按正式 10,000 次、20 轮预热、20 轮测量完整通过；失败精确发生在紧随其后的 `object_return_first_materialization` 第 1 次预热：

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

返回对象被标为 Engine-owned 本身不是根因。GodotJS 也只把 JS constructor 创建的非 Ref 对象标为 `js_owned_non_ref`，普通方法返回对象默认不获得自动 GC 销毁权。根因是 GodotTSX 把这项 **自动 GC 策略** 错误地复用于用户明确调用的 **显式 Godot API**。

Godot 4.6.2 的 `Object::callp("free")` 对任意有效非 RefCounted Object 直接 `memdelete(this)`；GodotJS 的 `_godot_object_free` 同样直接调用 `free`，不检查 `js_owned_non_ref`。`js_owned_non_ref` 只在 weak GC finalization 中决定是否自动释放 native Object。因此当前 GodotTSX 的 Engine-owned 拒绝和 Node attached 拒绝都不是 Godot/GodotJS 兼容语义。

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

正式 run `windows-v8-canonical-mechanisms-20260903T081206Z-39948` 的失败发生在 `runWindowsJobContainedProcessSync` 之前：controller pre 调用 `captureWindowsProcessScheduling` 应用 affinity/priority 并采集系统资源时，固定 10 秒的 PowerShell 子进程返回 `ETIMEDOUT`。manifest SHA-256 为 `2aa0ffdcbe09694d7c35dc3c68610309a55f2f0e5a2974e4745301d015c2317c`，双方所有 process lineage 均为 `null`，无 raw sample、sample 或 provenance。因此它只能证明旧调度证据基础设施存在启动前阻断，不能支持任何 GodotJS/GodotTSX 性能判断。

### 14.2 方案判断

旧实现的系统资源证据来自 `Win32_OperatingSystem` 与 `Win32_PerfRawData_PerfOS_Memory`，祖先链来自 `Win32_Process`。这些值本身有效，但正常正式链路把服务型 WMI/CIM provider 冷启动置于单个固定 10 秒调用中；即使热状态重放通常只需约 0.75 至 1.56 秒，也无法证明冷启动不会再次阻断。单纯增大 timeout 只扩大等待窗口，不消除服务依赖，否决。

审核通过的通用方案是直接使用 Windows 内核/PSAPI 已有快照接口：`GetPerformanceInfo` 提供 physical available/total 与 commit total/limit，Toolhelp32 进程快照提供 parent PID 链；进程自身 Working Set/Private Bytes 仍来自 `System.Diagnostics.Process`。该方案不改变对象绑定、wrapper、weak callback、native free 或任何 benchmark 场景语义，也不含具体 API 特调。

### 14.3 证据版本与失败不变量

- 不放宽固定 10 秒上限；超时和启动失败继续硬失败。
- 新资源来源使用 `godottsx-windows-benchmark-resource-snapshot-v2`，新调度 envelope 使用 schema 5；历史 schema 4/v1 只能按旧 WMI source map 验证，不能混用。
- controller 的 lightweight capture 不加载 native provider；pre/post 资源采集加载 PSAPI 但不执行祖先链；Godot 子进程同时采集 Toolhelp32 祖先链和 PSAPI 资源。
- 失败必须写入 code、timeout、policy mode、ancestry/resources 开关和 provider 列表；不得只留下无法定位的 `spawnSync powershell.exe ETIMEDOUT`。
- 该修复只恢复正式采样基础设施资格。最新授权已消耗且本轮不得重试；下一次正式 run 仍需用户新的单次明确授权。

原生祖先与资源联合采集的非计时实测约 0.62 秒。真实 Windows Job 调度回归、engine affinity、benchmark core、编排、GodotJS/GodotTSX runner、处理器拓扑、证据扩展以及 canonical contract/runner/report 回归全部以退出码 0 通过。它们不属于正式性能样本，正式性能仍无结论。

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

field 1 的 generation 读取与 `IsUint32` 检查从热路径消失。18 项校验整体降级到 `GODOTTSX_ENABLE_TEST_PROBES` 构建，并继续在 test-probes 回归中作为 I3 的守卫断言运行；release 与 test-probes 仍编译同一实现，差异只限探针，符合第十节约束。

### 15.7 残余风险与必须新增的负向回归

I3 是唯一新增的人工不变量，它的失效方式是"新增了一条失效路径却忘了置空"。因此必须同时加入静态与动态防回归：

1. 静态：禁止在 `V8TypedObjectRecord` 上出现新的 `active = false`、`native_destroyed.store(true)` 或 generation 推进位置而不伴随 token 置空；这一条按位置清单断言，不按具体类名或方法名断言。
2. 动态：对每一条 15.3 中标记为"是"的路径，验证失效后从旧 wrapper 调用方法会稳定抛出，而不是访问已回收 record。现有双 session arena、reload、长会话与 soak 门禁已经覆盖这些路径的销毁与归零，需要补的是"旧 receiver 再调用"这一侧的断言。
3. 显式 free 路径今天已经通过 `tombstone_v8_typed_object_token` 满足 I3（`v8_typed_bindings.cpp:5593`），可作为其余路径的实现样板。

## 十六、2026-09-07 正式验证对生命周期结论的影响

**实测：** 最新单次正式 run `windows-v8-canonical-mechanisms-20260907T002139Z-11832` 中，`method_call` 几何均值/上界为 `0.761720/0.773476`，达到 Layer 1 的 `≤0.95` 预测。该结果与 I3 落地后“release receiver 只读一次 token”的设计相容，但端到端样本没有隔离 receiver、Host、MethodBind 和其他同时存在的成本，不能把全部变化单独归因给 I3。

**实测：** 对象域仍未闭合：`object_identity_cache_hit` 为 `8.965893/9.150671`，是唯一未通过的原子场景；五场景等权的 `object_lifecycle` family 为 `1.601605/1.619130`，超过 `1.05/1.10` 持平预算。五个 identity 进程比值分别为 `8.819708`、`8.851838`、`9.301394`、`9.169743`、`8.701117`，不是单进程离群。

**由实测推导：** I3 正确性证明与 receiver 热路径减法没有被正式样本推翻，但它没有解决对象 identity 主 blocker。**未验证假设：** identity 剩余成本具体落在哪些 pointer-map、弱引用、Host 或物化步骤尚未由最新调用图重新量化；不得从 family 汇总值反推，也不得发明第四种缓存。既定结构仍是 Runtime 外部 pointer map + 弱引用，产品目标只求持平。

## 十七、2026-09-07 调用安全修正设计（实施前冻结）

本节取代第十五节“非空 token 即有效”的证明与第十六节对该证明的认可。用户已授权先处理正确性，再评估共享 typed 调用内核；本批不实现新 identity 缓存、不恢复动态运行时双路、不实现 Layer 3、不运行正式 benchmark。

### 17.1 源码事实与失效窗口

**实测（源码）：** `accept_engine_object_host_native_free` 在原生析构回调中设置 `native_destroyed=true` 后入队，不立即清空 V8 token；`drain_native_destroy_queue_at_safepoint` 才执行失效清理。release 的 `resolve_record_pointer_fields` 却把 native-destroyed、active、session 与 generation 校验编译掉。`parent.free()` 可以同步销毁 child，child 的 record 尚未回收而 native pointer 已失效；同一段 JS 随后的 child 调用不能依赖下一次 safepoint。

**由实测推导：** record 存储稳定不等于 native Object 存活，单线程不排除同步重入。I3 仍是回收前清空旧 token 的必要防线，但不是删除 release 存活/generation 校验的充分条件。新设计恢复 release 与 test-probes 相同的有效性判定；探针只增加计数，不再独占安全检查。

### 17.2 本批修改边界

1. receiver snapshot 从 wrapper 的 field 1 读取 generation，不提前解引用尚未验证的 record。保留 field 0 单次读取。
2. `resolve_record_pointer` 恢复 arena 地址区间验证；`resolve_record_pointer_fields` 恢复 owner thread、session/epoch、generation、active、native-destroyed、registry 与 owner-record 一致性验证。参数转换可进入 JS，转换后必须使用此前捕获的 generation 再验证，不能从已复用 record 读取“新 generation”冒充旧 token。
3. 继续在回收前清空 token、Reset Global，并保留现有 MPSC 与回收顺序。通知已经发生、但清理尚未 drain 的窗口由 native-destroyed 检查拒绝；不在每次调用前偷偷 drain 队列。
4. 暂时隔离 generated Fast API 的注册资格：所有无安全契约证明的签名统一使用已有普通 callback；`GODOTTSX_V8_FAST_API=1` 不能绕过隔离。生成表与实现保留，不含方法名白名单，不修改普通 typed/ptrcall 语义或 StringName LRU。
5. Fast API 恢复前必须独立证明无 JS 重入/JS 堆分配及完整错误等价性。当前 V8 13.6 的 `FastApiCallbackOptions` 实际结构不含 `fallback` 字段，不能照抄头部旧示例实现不存在的回退接口。

### 17.3 非计时验证与安全证明边界

静态门禁先对当前实现产生预期失败，再验证 release 预处理结果仍有完整守卫、snapshot 不提前解引用 record、两个 prototype 安装入口共用不可被环境变量覆盖的 Fast API 隔离点。动态验证分别加载正式 release 与 test-probes DLL，覆盖热调用后 free 的错误、父销毁后立即访问旧 child、旧 child 作为 Object 参数、方法借用的类型拒绝、同步信号回调中的级联销毁、转换 getter 内销毁/重建、session restart 和 teardown 归零；test-probes 热循环 Fast API 计数必须为 0。全部只检查结果、错误与计数，不采集耗时。

**证明范围：** 失效通知已发布时，acquire 读取 native-destroyed 将拒绝旧 receiver；record 回收复用时，wrapper 捕获的 generation/session 阻止 ABA。此证明不声称“一次 atomic 检查可阻止任意线程在检查之后并发 memdelete 同一个 Object”；那仍依赖既有 Godot/Host 的线程与所有权契约，本批不更改或悄悄缩减承诺，也不新增 pin/listener/observer。

### 17.4 五维成本与八问

- **完整步骤减法：** 本批是正确性修复，不是提速方案；删除的是未经语义证明的 Fast API 注册及“仅探针有安全检查”的分歧，运行时反而恢复必要检查。
- **通用性：** 所有 receiver/Object 参数与 generated 方法走相同规则，不按类名、信号名或 benchmark 场景特判。
- **线程/ABA/回收：** 按 17.3 的限定范围证明；队列推迟回收而非推迟安全拒绝，现有 pointer-map 目标与生命周期模型不在本批改写。
- **包体：** 保留 generated 代码与 V8，不预支裁剪收益；修复后记录相邻 release DLL 差值，但不把链接布局变化归因给单个守卫。
- **平台矩阵：** 只在 Windows V8 构建、验证；Android V8 源码可共享但真机未验证；微信/抖音 WASM 不使用本 native V8 Fast API，仍冻结，不以 Windows 修复冒充跨端闭合。
- **维护：** 增加 release/test-probes 两套相同负向动态用例；暂时减少 Fast/slow 语义分歧，后续恢复资格必须有版本绑定的证据。
- **Amdahl：** `T_new = T_old + T_restored_checks + T_slow_callback_difference`，没有新的正式样本，增量未知；旧 run 的三项性能阈值不能迁移到修复产物，不重跑或补样。
- **参照补齐后的价值：** 类型生成、可审计构建、reload/rollback、错误诊断与交付稳定性；不靠省掉安全检查或扩大 Fast API 数量宣称领先。

## 十八、2026-09-07 独立静态审查补正

**实测（权威源码核验）：** V8 13.6.233.17 的 FastApiCallbackOptions 确实没有 fallback 字段，但 compiler lowering 已包含 PropagateException，官方 d8/test/mjsunit 用例验证 fast callback 抛错且不进入 slow callback。因此“没有旧 fallback 接口”不能推出“Fast API 无法正确报错”。当前隔离不自动解除；JS 重入、成功路径行为与本项目错误/数值集成仍需独立资格证明。

**实测（参照源码）：** 固定 GodotJS 快照对非 RefCounted 通常以 external_rc=1 保持 strong Global；receiver 转换也并非只读裸指针，还调用 ObjectDB 验证。GodotTSX 自动孤儿 Node GC/挂树强弱切换不是与参照完全相同的免费语义。当前调用帧用 raw storage 按需 placement-new，不能把 MAX_ARGS 容量算成零实参时的构造次数。

**由实测推导（设计选择，未实施）：** 新主案建议以显式非 Ref 生命周期换取职责层面的状态轮询减法，配合不可变 BindingPlan 与共享 codec；这涉及 D1 产品契约，未确认前不删除旧 GC 用例或实现。完整路径、条件证明、五维成本和 P1/P2/P3 门只维护于目标设计稿。本轮未修改 Runtime、生成器、Host 或二进制，也未运行 benchmark。

## 十九、2026-10-29 Object返回边界的正常／首次发布事务隔离（实施前）

用户接受完整Object边界审查后以“继续”批准实施及原正确性、完整非计时验证；
正式性能测试仍须另取单次授权。依据与八问成本模型见
[完整Object事务审查](../../artifacts/windows-v8-object-transaction-review/20261029-01/架构与差距审查.md)，
本包证据根为`artifacts/windows-v8-object-return-boundary/20261029-01/`。

**实测（真实COFF／唯一PE匹配）：** 63b2的公共Object返回命中分支因首次物化
冷事务被内联，较786e从44增为55条本地解码指令，公共栈预留0x58→0x70，
带入安全cookie检查。该静态路径计数不是硬件退休数，也未独占解释6.98%场景差距。

本包只在Windows可选speed隔离完整identity miss事务：动态non-Ref类解释、
原按需物化、原godot-cpp兼容物化和原失败出口。公共entry保持原registry／arena／
engine_object检查、同一identity map命中与同一Global返回；miss之后才进入冷事务。
共享entry与冷事务均采用明确的不内联边界，防止首次发布frame进入命中入口，
也防止缩小后的公共入口被复制进所有签名callback。不关闭编译器安全保护。

**不变量：** 不改变任何身份、generation、所有权、引用、Host、GC、journal、
pin、销毁确认或取消销毁协议；不改变原检测、物化、析构和失败顺序。首次发布
有副作用后失败直接返回原失败，不重新尝试兼容物化。V8 Local仍归原callback
HandleScope，不新增提前释放handle的scope。constructor／free不转经miss发现。
compact及非Windows预处理正文保持；原未验证平台不构建、不继承Windows结果。

**成本：** 命中不承担miss临时状态，miss增加一次共享函数边界及传参；不新增
缓存、记录表示、per-API thunk或callback模板维度。实际机器码、整段.text、DLL及
相邻调用家族一并核对。新增冷调用和布局可能抵消收益，源码减法不作性能通过。
维护代价是明确的normal／miss接口；配置间相同兼容后缀必须由原文等价检查约束。
Amdahl仍为`1/((1-p)+p/s)`，没有当前独占p，不预测必能闭合scene。
参照补齐后产品价值仍为typed API、工具、诊断、热重载和稳定回收，不豁免性能门。

先验证完整生产正文的事件顺序／失败出口差分及坏算法反例，再接入Runtime。
接入后保持原30源门和原14实际正确性、两库各25×40完整非计时、2560原指标与
960 pin差分；原断言不改，旧source fixture的读取适配必须精确封存并可逆。
本包没有正式benchmark或新profile入口，全部失败保留，不靠补样选择结果。

### 19.1 首次编译发现的继发内联与实施细化（2026-10-29）

首份825b/48b1未进入产品执行。真实release的公共命中入口已经从55恢复44条
本地指令、栈0x70→0x48，但完整相邻检查确认：共享兼容物化正文由1536变为1085
bytes后被编译器展开进typed_return、Variant和backend payload。typed_return正文
2192→3108、公共栈0x70→0xB8；payload正文970→1512、公共栈0x98→0xC0。
这证明缩小一个函数可能改变其它调用者的内联决策，不能只以目标入口通过交付。
首份真实DLL、COFF与来源已逐项SHA透明压缩封存于本包compile-v1.zip，不称为
Runtime正确性失败或已测性能回退。

本包进一步固定共享兼容Object物化函数的调用边界：仅Windows speed给原
materialize_v8_typed_object声明不内联，其完整正文、参数、失败和回滚保持。
这样normal/miss/兼容发布均为共享边界，防止发布状态机扩散进Variant等其它值类型
入口；不按API名选择、不复制验证算法、不关闭编译安全。正常命中与三个相邻
消费者的真实frame／callee必须一并核验。该细化是编译结果驱动的同包隔离修正，
不是靠新benchmark试选分支；仍没有净性能结论。

