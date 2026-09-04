# JsBradge Runtime 最终阶段交接文档

**文档日期：** 2026-09-03  
**文档性质：** 中文事实交接、源码审计结论、正式 benchmark 证据和路线 Go/No-Go 定案  
**本轮原则：** 只读审计和证据整理；没有修改 Runtime 实现，没有启动新的 benchmark，没有迁移工作树，没有使用 Superpowers。

## 一、必须先读的结论

当前没有证据证明 JsBradge 拥有一套通用对象 Runtime 架构，可以稳定超过 GodotJS 20%。此前设计的 `Engine Object Host + instance binding + stable record` 热 identity 路线已经被正式结果否决；此前提出的 per-thunk PIC、owner-thread 无锁 ObjectDB 等补救方向也没有满足通用性、线程安全和可证明收益要求。

已证实的 JsBradge 优势集中在能够删除完整通用转换层的路径：generated typed direct binding、builtin value、Variant/container 和 PackedArray。它们是有效的工程实现优势，但不是 GodotJS 永远无法复制的理论壁垒。

因此，项目不能再被描述为“已经设计出下一代通用高性能 Object Runtime”。严谨定位只有两种：

1. 以 GodotJS 类似的成熟对象生命周期结构为底座，提供 JsBradge 的 TypeScript、生成器、direct/container 通路、Windows V8 工程化和商业支持；或者
2. 如果不可接受“工程化增强 GodotJS”这个定位，停止独立 Runtime 投入，改用 GodotJS、GDScript、C# 或 C++/GDExtension。

在重新做出产品路线决定前，不应再改 ObjectDB、listener、route、observer、stable record、ABI 4 或 signal ownership，也不应再用全量 benchmark 搜索架构。

## 二、目标、边界与不可修改事实

### 2.1 用户原始目标

目标是把 JsBradge 的高性能 Runtime 做成可正式用于大型商业项目的完整框架，重点是 Windows V8 通用 Godot API 绑定的正确性、易用性、生命周期安全和性能；Windows 完成后一次性同步 Android、微信和抖音。iOS、macOS、JSC、Node.js 不在本阶段范围内。

### 2.2 不可违反的边界

- `main@c17d2846` 是稳定可交付版本，不得修改、重写、重新冻结或合并实验代码。
- 当前工作分支是 `codex/full-commercial-framework@c43b5967e65cb32c45783a2856d71a16107129e1`。
- 当前工作树包含大量未提交成果。不得执行 `git reset --hard`、`git clean`、`git checkout --` 或任何整树覆盖操作。
- ABI 4 `InstanceBindingLifetimeInterest` 是未完成实验，必须停止；不要继续给 ABI 4 叠加补丁。
- 不得继续使用 PAPI、字符串 op、JSON 分发、GDScript 业务 fallback、小游戏业务重绘或 benchmark 单 API 特调。
- 性能结论必须来自同机、等价语义、独立进程、正式 DLL 和完整 provenance；不删除不利样本，不放宽门禁。
- Windows API、语义、生命周期和性能冻结前，不同步四端。
- 不达到完整目标，不得宣称“完整商业级”或最终验收通过。

### 2.3 交接文档事实

用户最初给出的 `docs/project/high-performance-runtime-handoff-2026-08-14.md` 当前工作树中不存在，Git HEAD 和可见日志中也没有该文件。本文件不假装已经读取不存在的文件；以下判断只基于当前工作树源码、已有项目文档和正式报告。

当前可见的项目事实文档：

- `docs/project/windows-v8-object-lifecycle-architecture.md`
- `docs/project/windows-v8-performance-acceptance.md`
- `docs/project/windows-v8-runtime-status.md`

这些文件保存了实现阶段和准入过程证据，但部分段落仍记录正式 run 尚未启动或尚未产生样本的历史状态。本文件以最新正式报告和本次源码反向审计为准；历史段落不得覆盖最新事实。

### 2.4 项目是什么

JsBradge 是面向 Godot 的 JavaScript/TypeScript Runtime 和 Godot API binding 框架。它的工作是把 Godot 的类、方法、属性、信号、Variant、容器和 PackedArray 以可生成、可类型检查、可维护的方式提供给 JS/TS 代码，并在 V8 与 Godot native 对象之间维护正确的生命周期和线程边界。

项目的目标用户是使用 TypeScript/JavaScript、又需要大型商业项目级别构建、诊断、热重载和长期运行稳定性的 Godot 团队。它不是游戏业务代码，不是小游戏业务重绘层，不是 GDScript fallback，也不是试图替代 Godot 引擎本身的 fork。

GodotJS 和 Puerts 在本项目中是源码架构与性能参照，用来验证对象 identity、wrapper、weak callback、native free、MethodBind 和类型转换等问题的通用边界；它们不是本项目要直接迁移的工程，也不应被描述为可以无条件复制的全部实现。

当前最诚实的产品定位是“以成熟对象生命周期为底座的 GodotJS 工程化增强版候选”：保留 JsBradge 已经证实的 TypeScript 生成、direct binding、builtin/container/PackedArray 通路、商业 ABI、构建 provenance 和中文验收体系；不再把原创 ObjectDB 或新的 instance-binding 热路径当作卖点。

### 2.5 完整系统组成

| 目录/组件 | 责任 | 当前交接口径 |
| --- | --- | --- |
| `js-core/` | TypeScript Runtime、类型 facade、generated API、脚本侧工具 | 生成式 API 和 Runtime 基础已形成，继续以 Windows V8 为活动目标 |
| `native/jsbradge_runtime/` | GDExtension Runtime、V8 适配、对象 arena、Variant/容器编解码、脚本生命周期 | 大量正确性和稳定性能力已通过；对象 identity 热路径性能未闭合 |
| `native/jsbradge_engine_typed_host/` | Engine Typed Host C ABI、MethodBind ptrcall 元数据、typed host 调用面 | 已构建并通过顺序/ABI 相关门禁，属于 direct binding 基础设施 |
| `native/jsbradge_benchmark_evidence/` | 正式 benchmark 的共同 Host、独立进程协议、provenance 和报告生成 | 最新正式报告已产生；当前报告仍为未闭合状态 |
| `tools/` | API registry、代码生成、构建、验证、benchmark 编排和门禁 | 生成器幂等、Windows 构建和证据工具链已形成 |
| `godot-js-bridge-demo/` | Godot demo、测试场景、模板和 release/editor 产物 | 用于非计时正确性、构建和回归验证，不等于商业项目验收 |
| `.tools/godotjs-source/` | GodotJS 源码参照 | 仅作审计和对比输入，不是迁移目录 |
| `.tools/puerts/` | Puerts 源码参照 | 仅作 mapper、wrapper 和生命周期对比输入，不是迁移目录 |
| `.generated-checks/` | clean-checkout、构建、回归和 benchmark 证据 | 保存 provenance、报告和非计时检查结果，不应篡改不利样本 |
| `android/`、`wechat-host/`、`douyin-host/` 等历史输入 | 早期跨平台适配、产物或宿主输入 | 不在当前验收闭包；Windows 冻结前不得继续同步 |

### 2.6 平台和后端状态

“目录中存在产物”不等于“平台已经可交付”。只有同时进入当前构建、正确性、生命周期、性能和 provenance 闭包的平台，才可以称为本阶段可用。

| 平台/后端 | 当前状态 | 交付说明 |
| --- | --- | --- |
| Windows V8 | 当前唯一活动目标；已构建、测试并完成一次正式 benchmark | API、ABI、生命周期正确性已大量闭合，但 canonical performance 未通过，尚未冻结，不能宣称正式商业可用 |
| Windows QuickJS/JSC | 非当前活动路线 | 仅保留源码/历史输入，不在当前构建与验收闭包 |
| Android V8 | 有历史产物或输入 | 当前不继续实现、不构建、不验收；待 Windows 全面冻结后一次性同步 |
| 微信小游戏 | 有历史适配输入 | 当前不继续实现、不构建、不验收；待 Windows 全面冻结后一次性同步 |
| 抖音小游戏 | 有历史适配输入 | 当前不继续实现、不构建、不验收；待 Windows 全面冻结后一次性同步 |
| Web/WASM | 有历史代码或产物 | 当前不在 Windows V8 活动闭包，不宣称平台可交付 |
| iOS | 本阶段不纳入 | 不设计、不构建、不验收 |
| macOS | 本阶段不纳入 | 不设计、不构建、不验收 |
| JavaScriptCore | 本阶段不纳入 | 不设计、不构建、不验收 |
| Node.js | 本阶段不纳入 | 不设计、不构建、不验收 |

当前默认 Runtime 方式为：

```text
Windows V8
  -> GDExtension Runtime
  -> generated TypeScript/typed facade
  -> V8 callback/Fast API
  -> Engine Typed Host required mode
  -> MethodBind ptrcall / direct native path
  -> Engine Object Host
  -> session-token instance binding
  -> Runtime stable record
  -> weak callback / owner-thread safepoint
```

其中最后几层代表当前实验实现和生命周期控制面，不代表已经选定为未来的高频 identity 数据面。后续若继续，必须先裁决是否回到 GodotJS/Puerts 类 Runtime pointer map 基线。

## 三、仓库、源码与产物事实

### 3.1 Git 状态

- 分支：`codex/full-commercial-framework`
- HEAD：`c43b5967e65cb32c45783a2856d71a16107129e1`
- HEAD 提交：`feat: add callable variant-slot direct binding`
- 工作树：大量修改、删除和未跟踪文件，包含生成器、Runtime、Engine Typed Host、测试、Windows DLL、Android/Web 产物及文档。
- 工作树不能视为可直接发布的干净提交；任何新工作必须先明确保留现有脏成果，不得清场式覆盖。

### 3.2 对比源码版本

| 组件 | 版本/提交 |
| --- | --- |
| JsBradge | 当前工作树 `c43b5967` |
| GodotJS | `.tools/godotjs-source`，`b1d8b3f4d4688d216657364ddc53db0813444411` |
| Puerts | `.tools/puerts`，源码审计对应 `f2fc1b44ec1a9b94b7e231a133f64b5df5b9eee3` |
| Godot | 4.6.2，`001aa128b1cd80dc4e47e823c360bccf45ed6bad` |
| godot-cpp | `6c9ee5d7ea2d94051968c4c048309eb6b3b04b5d` |

### 3.3 Windows 产物和非计时验证

当前输入已经完成以下非计时证据：

- 主工作树完整 `test:windows-v8-development-stage` 退出码为 0。
- 隔离 clean-checkout r3 快照 `137e1b2d6e86bb0d2fb2b6e20f1e213a8d7c6c98` 可从源码重建。
- r3 的 release Runtime、test-probes Runtime、editor Host、template-release Host 与 canonical 共同宿主均重新构建。
- 主工作树和隔离 clean-checkout 的 `validate:windows-v8-canonical-admission` 均以退出码 0 通过。
- 当前 generated 代码 20 个 shard 重新生成；幂等门禁覆盖 72 个生成文件，重复生成后内容 SHA 不变。
- 全量 Host 顺序门禁扫描 34,680 个 generated thunk，其中 1,035 个含 Object 参数；Host 分支之前的 wrapper 物化和 wrapper 解码为 0，Object 参数先解码为 raw Engine Object。
- Object Host arena 两个独立 Runtime session 的动态回归通过：显式非 Ref 销毁、attached Node 显式销毁、RefCounted 显式 free 拒绝、直接 native release confirmation miss 为 0，最终 live binding 和 pending queue 归零。
- CommonJS ScriptInstance：5 次成功 reload、11 次预期失败、8 次 rollback，身份和 teardown 归零。
- 长会话：3 个独立进程各完成 12 次 reload、3,000 次 dispatch，零失败；最大 Working Set 中位增量 17,641,472 bytes，最大 Private Bytes 中位增量 17,653,760 bytes，均低于 32 MiB 门槛。
- stability 和 50,000 次 dispatch soak 门禁通过。

这些事实说明：当前实现的构建、基本 ABI、对象 Host、reload、长会话和一批生命周期语义已经完成大量工程工作；它们不等于通用对象性能架构成功，也不等于完整商业验收闭合。

## 四、最新正式 benchmark 证据

### 4.1 运行身份和证据协议

最新正式 run：

```text
runId: windows-v8-canonical-mechanisms-20260903T091857Z-17784
report: .generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260903T091857Z-17784/canonical-mechanism-report.json
```

报告事实：

- 固定独立进程对：5/5。
- 每个 Runtime 每个 slot 启动一个正式进程。
- 同一 Windows 机器、等价场景、共同宿主、正式 release DLL。
- 调度、CPU affinity、物理核拓扑、process lineage、provenance 和 common host 全部验证为有效。
- 没有重试、不追加样本、不读取旧样本补样、不删除不利结果。
- GodotJS 源码提交：`b1d8b3f4d4688d216657364ddc53db0813444411`。
- JsBradge Runtime artifact SHA-256：`9a356b2899eda689edf866415fc8b3deb36f3eaac5a0f977134b1fc16c72d9a8`。
- 共同 Host artifact SHA-256：`53d59efc4416d7a9e0fa1573b37afbac71bda19eb721ca2b2eab2e33b2198c58`。
- 报告输入 SHA-256：`19c0aca406d0ce46bd6146d7e11c92cbc2c231be8b8a352a5267a204f078b55c`。
- 报告完整性 SHA-256：`238b3380fd04480756303a07699d025b5b7cfbd3d9319e9722e88bb028da5e5c`。

以下倍率统一为：

```text
rawRatio = JsBradge 耗时 / GodotJS 耗时
```

大于 1 表示 JsBradge 更慢，小于 1 表示 JsBradge 更快。

### 4.2 生命周期与常用机制场景

| 场景 | rawRatio 几何均值 | 含义 | 95% bootstrap 速度比下界 |
| --- | ---: | --- | ---: |
| `object_create_free` | 1.2441 | 慢 24.4% | 0.7731 |
| `object_return_first_materialization` | 1.2901 | 慢 29.0% | 0.7473 |
| `object_identity_cache_hit` | 9.5965 | 慢约 9.6 倍 | 0.1006 |
| `object_explicit_free` | 0.8920 | 快约 10.8% | 1.0828 |
| `node_parent_destroy` | 1.0874 | 慢 8.7% | 0.8809 |
| `method_call` | 1.0566 | 慢 5.7%，接近误差/轻微退化 | 0.8851 |
| `property_get_set` | 1.0118 | 基本持平 | 0.9621 |
| `vector3_write` | 1.0071 | 基本持平 | 0.9494 |
| `signal_callback` | 1.9761 | 慢约 2 倍 | 0.4803 |

### 4.3 已证实的 direct/container 优势

| 场景 | rawRatio 几何均值 | JsBradge 速度比 | 结论 |
| --- | ---: | ---: | --- |
| `builtin_vector_method` | 0.01495 | 66.90x | 明确的结构性优势 |
| `array_create_push_get_mutate` | 0.8485 | 1.18x | 有效优势 |
| `dictionary_create_set_get_mutate` | 0.9253 | 1.08x | 小幅优势，未达到 20% 稳定门槛 |
| PackedArray 总体 | 0.7580 | 1.32x | 明确的 direct codec 优势 |
| `packed_string_array...` | 0.6531 | 1.53x | 明确优势 |
| `packed_byte_array...` | 0.7516 | 1.33x | 明确优势 |
| `packed_int32_array...` | 0.7998 | 1.25x | 明确优势 |
| `packed_vector3_array...` | 0.8499 | 1.18x | 有效但幅度较小 |
| `packed_color_array...` | 0.9776 | 1.02x | 基本持平 |

### 4.4 商业组合负载

| 负载 | rawRatio 几何均值 | 95% bootstrap 速度比下界 | 结果 |
| --- | ---: | ---: | --- |
| `frame_mixed` | 0.8890 | 1.0707 | 相对通过，快约 12.5% |
| `scene_churn` | 2.0464 | 0.4650 | 失败，慢约 2 倍 |
| `data_pipeline` | 1.3926 | 0.6857 | 失败，慢约 39% |

报告最终状态：

```text
canonicalMechanismMatrixClosed = false
commercialWorkloadsClosed = false
windowsCanonicalPerformanceClosed = false
longSessionAbsoluteMemoryClosed = false
windowsCanonicalCommercialClosed = false
runtimeModificationAllowed = false
finalCommercialClaimAllowed = false
crossPlatformSynchronizationAllowed = false
```

报告 blocker：

- `object_return_first_materialization` catastrophic regression
- `object_identity_cache_hit` catastrophic regression
- `signal_callback` catastrophic regression
- `object_lifecycle` speedup below minimum
- `receiver_method_signature` budget exceeded
- `signal_callable` budget exceeded
- `scene_churn` relative budget exceeded
- `data_pipeline` relative budget exceeded
- long-session evidence missing

### 4.5 benchmark 的含义

这些数据已经远超 5% 正常误差范围。它们不是调度偶然，也不是 GodotJS 被 benchmark 特殊偏置：同一批正式进程中 JsBradge 已经在 builtin、PackedArray、Variant/container 和 `frame_mixed` 上获胜，而在 identity、signal 和 scene churn 上显著失败。

因此可以排除以下解释：

- “只是样本噪声”；
- “只要再跑几轮就会反转”；
- “DLL 或调度整体偏向 GodotJS”；
- “只需要再调一两个接口”；
- “性能结果尚未足够正式”。

可以确认的是：正式证据可信，但当前性能准入没有闭合，Windows 也没有冻结。

## 五、Puerts、GodotJS、JsBradge 源码对比

### 5.1 Puerts

Puerts V8 C++ mapper 的主要路径：

```text
DataTransfer::FindOrAddCData
  -> FCppObjectMapper::FindOrAddCppObject
  -> CDataCache.find(raw pointer)
  -> FObjectCacheNode::Find(TypeId)
  -> hit: Global.Get
  -> miss: NewInstance + BindCppObject
  -> internal fields + weak Global
```

关键文件：

- `.tools/puerts/unity/native/papi-v8/source/DataTransfer.cpp`
- `.tools/puerts/unity/native/papi-v8/source/CppObjectMapper.cpp`
- `.tools/puerts/unity/native/papi-v8/include/CppObjectMapper.h`
- `.tools/puerts/unity/native/papi-v8/include/ObjectCacheNode.h`

Puerts 的 map 命中路径很短，说明通用 mapper 不应把生命周期控制面重新塞进每次返回查询。但是它针对 Unreal/Unity 的对象删除监听和所有权模型，不能直接替换 Godot 的 native free、Node ownership、GDExtension reload 语义。

### 5.2 GodotJS

GodotJS 的通用对象返回路径：

```text
TypeConvert::gd_obj_to_js
  -> Environment::try_get_object
  -> ObjectDB.try_get_object(raw Object*)
  -> hit: ObjectHandle.Global.Get
  -> miss: expose class + NewInstance
  -> bind_godot_object / bind_pointer
  -> ObjectDB slot + pointer index
  -> Object::get_instance_binding(Environment token, callbacks)
```

关键文件：

- `.tools/godotjs-source/bridge/jsb_type_convert.cpp:419`
- `.tools/godotjs-source/bridge/jsb_environment.h:463`
- `.tools/godotjs-source/bridge/jsb_environment.cpp:812`
- `.tools/godotjs-source/bridge/jsb_environment.cpp:863`
- `.tools/godotjs-source/bridge/jsb_object_db.h:131`

GodotJS 的 `ObjectDB` 同时维护：

```text
Object* -> NativeObjectID HashMap
NativeObjectID -> ObjectHandle SArray
```

读取时用 RWLock 保护 map 和 slot 地址；返回的 scoped handle 在 `Global.Get` 完成前保持读锁。native free 时拿写锁立即删除 pointer index 和 slot。

GodotJS 的设计不是完美的：RWLock、HashMap、slot 和对象表都会产生成本；静态绑定在源码配置中仍标记为未实现，普通反射方法仍有 MethodBind/Variant 通用转换。但对象 identity/lifecycle 这一类约束下，它已经属于正确的通用结构类别。

### 5.3 JsBradge 当前实现

当前 JsBradge 的对象路径：

```text
generated OBJECT_POINTER return
  -> Engine Typed Host C ABI
  -> materialize_v8_typed_object
  -> arena.find_engine_identity_record
  -> Object Host C ABI lookup
  -> Object::get_instance_binding(session, nullptr)
  -> Godot 对象 mutex + binding 数组扫描
  -> stable record 多字段校验
  -> Global.Get
```

主要文件：

- `native/jsbradge_runtime/generated/godot_typed_bindings_shard_000.cpp`
- `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp`
- `native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp`
- `native/jsbradge_engine_typed_host/engine_object_host.cpp`
- `native/jsbradge_runtime/core/jsbradge_engine_object_host_client.cpp`

当前记录包含 arena、runtime id、session、generation、epoch、active/native-destroyed 状态、ownership、signal/ref 状态、队列和 callback barrier 等大量生命周期字段。这些状态对安全有价值，但它们被放到了对象返回的高频数据路径上，并且还要重新进入 Godot instance binding。

## 六、正式失败的根因

### 6.1 identity cache hit：理论模型错误，不是实现粗糙

此前比较错误地把成本写成：

```text
GodotJS = ObjectDB lock + pointer hash + slot + Global.Get
JsBradge = local instance binding + stable record + Global.Get
```

真实路径是：

```text
JsBradge
  = Typed Host ABI
  + Object Host ABI
  + Godot Object::get_instance_binding
  + Godot 对象级 mutex
  + binding 数组线性扫描
  + stable record/arena/epoch/generation 多字段校验
  + Global.Get
```

GodotJS 只有首次绑定才进入 `get_instance_binding`；后续 identity 命中走自己的 ObjectDB pointer map。正式结果：

```text
JsBradge identity: 9.5965x GodotJS
```

这证明“少一张 Runtime ObjectDB”不等于“总热路径更短”。当前方案把低频生命周期登记机制放入了高频查询数据面。

### 6.2 首次物化：安全控制面没有从冷路径合并掉

JsBradge 首次 materialization 额外承担：

- stable record 分配和初始化；
- 多组 atomic、generation、epoch、队列链和 ownership 状态初始化；
- Engine Typed Host 和 Object Host 两级 C ABI；
- `get_instance_binding` 加锁和扫描；
- `get_instance_id`、RefCounted/Node 类型检查和 attached 状态检查；
- record 发布、weak Global 安装和回滚。

这些是架构固定成本和事务未合并成本，正式结果慢 29%。

### 6.3 signal callback：优化目标错位

正式 workload 是连接一次、发射大量 signal。JsBradge 每次 emit 仍执行 receiver snapshot/decode、继承检查、UTF-8 转换、StringName 构造/查询、通用 callable 状态检查和 V8 callback 链。

GodotJS 有 StringName cache。连接缓存、owner、rollback 不会摊销每次 callback，因此之前只优化 connect/disconnect 生命周期无法解释 signal 热路径。正式结果慢约 2 倍。

### 6.4 scene churn：独立缺陷叠加

scene churn 同时包含：

```text
new Node3D -> addChild -> getParent identity -> signal connect
-> removeChild -> free
```

它放大 identity、首次物化、signal、native destroy 和 record recycle 的全部成本。正式结果慢约 2 倍，不需要另造第四种理论原因。

### 6.5 explicit free：局部理论优势成立

JsBradge 的 Host callback 携带 stable record，native-free 通知和显式销毁链比 GodotJS 少一次 Runtime ObjectDB 查找，因此 explicit free 快约 10.8%。

但这是低频销毁端的收益，不能抵消大型项目中高频 identity、materialization 和 signal 的损失。

## 七、反向思考后的架构定案

### 7.1 为什么没有采用此前提出的 PIC

此前的 per-thunk PIC 不是 V8 真正的 call-site PIC：

- `Node.get_child` 等 generated thunk 是一个 C++ 函数，被多个派生类和所有 JS 调用位置共享。
- native callback 无法取得 V8 JIT 的具体 inline-cache slot。
- 一个全局 API 缓存只能保存最后一个或少数返回对象，面对不同 Node、索引和场景会快速变成 megamorphic。
- 按 receiver/调用位置保存缓存会引入额外 wrapper 状态、缓存失效和内存膨胀。

因此 PIC 不是一个通用、可证明的优化方向，已否决。

### 7.2 为什么没有采用 owner-thread 无锁 ObjectDB

GodotJS 源码明确记录 instance-binding free callback 可能来自后台线程，并且旧地址在 owner thread 处理队列前被新对象复用的 ABA 事故已经真实发生。

简单的“后台 free 入队、owner thread 稍后删除”不安全。generation 只能检测已失效的 slot，不能阻止并发读取一个正在删除或复用的 slot。

要实现真正的无锁结构，需要 RCU、hazard pointer、epoch reclamation、稳定非移动记录和 V8 isolate 访问约束；新增的原子操作、回收和间接寻址成本没有理论保证低于 GodotJS 的无竞争/低竞争 RWLock，更没有 20% 整体优势证明。

因此 owner-thread 无锁路线已否决。

### 7.3 通用 Object identity 的可行结构边界

在不修改 Godot Object 布局、不改变 native free 合同、不做单接口特调的前提下，任意 `Object*` 找回唯一 JS wrapper 只有三类信息来源：

1. 对象本地 instance binding：当前 JsBradge 热查询路线，已被 9.6x 正式结果否决。
2. Runtime 外部 pointer map：GodotJS/Puerts 的结构类别，当前最可行的通用方案。
3. 调用点/接口假设缓存：不具备通用 identity 语义，且不能从普通 native thunk 获得真正调用点。

没有一个额外的、免费且通用的第四种方案。

### 7.4 GodotJS 的真实缺口与 JsBradge 的真实机会

GodotJS 的明显缺口不是 ObjectDB 架构，而是通用反射和静态绑定层：

- 静态绑定在其配置中仍是未实现项；
- 普通方法需要 MethodBind、Variant 参数和返回转换；
- 它没有为本项目提供 JsBradge 专用的商业 ABI、构建 provenance、中文验收门禁和 generated TypeScript 工具链。

这些是可以做出产品价值的方向，但属于工程能力，不是 GodotJS 无法复制的理论优势。若 GodotJS 补上同等 generated/direct binding，JsBradge 的这部分速度优势会缩小或消失。

## 八、路线决策表

| 路线 | 已证实事实 | 决策 |
| --- | --- | --- |
| ABI 4 `InstanceBindingLifetimeInterest` | 未完成实验，未形成可测闭环 | 停止，不恢复 |
| 当前 Object Host + instance binding 热 identity | 正式 hit 慢 9.6x | 淘汰，不再修补 |
| stable record 承担全部热/冷状态 | 首次物化慢 29%，热路径过厚 | 不作为未来主架构 |
| per-thunk PIC | 不是实际 JS call-site PIC，无通用命中/失效证明 | 淘汰 |
| owner-thread 无锁 map | 无法处理后台 free/ABA，安全回收无证明 | 淘汰 |
| GodotJS/Puerts 类 Runtime pointer map | 通用 identity 的可行结构，已有成熟生命周期语义 | 作为对象域基线，不等于全量代码迁移 |
| generated typed direct binding | 删除反射/Variant/动态分发，已产生有效结果 | 保留 |
| builtin value direct | 正式 66.9x | 保留，作为明确优势 |
| Variant/container direct | 正式约 13% | 保留，继续做通用族而非单 API |
| PackedArray direct codec | 正式约 32% | 保留 |
| signal listener/route/observer 叠补丁 | 只处理控制面，热 emit 仍慢 2x | 停止 |
| PAPI、字符串 op、JSON 分发、GDScript fallback | 违反边界且不能形成可维护 Runtime | 永久禁止 |
| 单接口 benchmark 特调 | 无法代表通用 API | 永久禁止 |
| Android/微信/抖音同步 | Windows canonical performance 尚未闭合 | 禁止启动 |

### 8.1 功能完成度矩阵

下表区分“工程能力已经实现/通过回归”和“商业验收已经闭合”。前者不能自动推出后者。

| 能力 | 当前状态 | 证据或限制 |
| --- | --- | --- |
| Full API Registry 与生成式 binding | 已完成大部分基础能力 | registry、20 个 generated shard、签名族和幂等生成门禁已通过；仍需持续覆盖 API 变更 |
| 稳定 class/method/property ID | 已完成 | 已用于 generated facade、Host ABI 和构建验证 |
| generated typed facade | 已完成基础框架 | TypeScript 类型与 native thunk 已建立；不等于所有 API 族都达到商业性能预算 |
| MethodBind ptrcall metadata | 已完成多签名族 | direct native path 已存在；复杂 Variant/对象返回仍受对象域成本影响 |
| scalar/basic property | 已完成且接近持平 | `property_get_set` rawRatio 1.0118，`vector3_write` 1.0071 |
| builtin value direct path | 已完成，明确领先 | `builtin_vector_method` 约 66.9x；优势来自删除完整通用转换层 |
| Array/Dictionary/Variant container direct path | 已完成部分族 | family 约快 11.4%；Dictionary 单场景幅度较小，不能单独外推整体优势 |
| PackedArray direct codec | 已完成主要族 | family 约快 31.9%；不同元素类型收益不一致，仍需以通用族门禁约束 |
| Engine Typed Host C ABI | 已完成基础闭包 | required mode、顺序门禁和 generated thunk Host 分支审计通过 |
| Engine Object Host / stable record arena | 正确性基础已完成，架构不准入 | explicit free、Node ownership、RefCounted 拒绝、ABA 相关回归通过；identity hit 慢约 9.6 倍，首次物化慢 29% |
| object constructor / object return materialization | 语义大部分闭合，性能失败 | `object_create_free` 慢 24.4%，`object_return_first_materialization` 慢 29.0% |
| object identity cache hit | 当前路线失败 | 正式 rawRatio 9.5965；不得继续在 instance binding 热路径上打补丁 |
| native free / explicit free | 语义链完成，收益局部 | explicit free 快约 10.8%；native free、队列、generation 和 owner-thread 回收已回归 |
| signal/callable | 正确性链存在，性能失败 | `signal_callback` 慢约 2 倍；连接控制面优化不能替代 emit 热路径设计 |
| Node ownership 与 attached destroy | 已完成基础语义 | attached Node 显式销毁、ownership 和 recycle 回归通过；scene churn 仍慢约 2 倍 |
| weak callback、callback barrier、owner-thread safepoint | 已完成基础机制 | 稳定 callback slot、pending queue、回收归零和长会话回归通过 |
| RefCounted 保护 | 已完成基础语义 | 对 RefCounted 的显式 free 拒绝和生命周期检查通过 |
| CommonJS ScriptInstance / reload / rollback | 已完成回归能力 | 5 次成功 reload、11 次预期失败、8 次 rollback；不是性能闭环证明 |
| 多 Runtime 隔离与长会话稳定性 | 已完成非计时回归 | 3 个独立进程、12 次 reload、3,000 次 dispatch 零失败；正式 commercial `longSession` 仍为 null |
| editor/template-release 构建 | 已完成输入级验证 | release DLL、editor Host、template-release Host 和 clean-checkout 可重建 |
| Windows canonical commercial acceptance | 未完成 | canonical matrix、commercial workloads、performance、long-session memory 均未闭合 |
| Android/微信/抖音交付 | 未开始本阶段验收 | 仅保留历史输入，必须等待 Windows 全面冻结 |

### 8.2 已完成、继续完成与明确停止

**已完成并应保留：** Windows 工程基础、API registry 和生成器、typed facade、MethodBind 元数据、Engine Typed Host、direct builtin、Variant/container、PackedArray、Object Host 基础生命周期语义、weak callback 与 owner-thread 回收、CommonJS reload、长会话非计时回归、benchmark provenance 和中文门禁。

**可以继续，但必须先裁决产品定位：** 若接受“工程化增强 GodotJS”，则只围绕成熟 pointer-map/lifecycle 基线、TypeScript 类型生成、direct/container 通路、商业 ABI、诊断、构建复现和 Windows 发布闭包继续；每个新设计先提交中文成本模型和验收条件。

**明确停止：** ABI 4 `InstanceBindingLifetimeInterest`；当前 Object Host + instance binding identity 热路径；stable record 变体重做；per-thunk PIC；owner-thread 无锁 ObjectDB；listener/route/observer 叠加补丁；PAPI、字符串 op、JSON 分发、GDScript fallback；单接口 benchmark 特调；Windows 未冻结前的 Android/微信/抖音同步。

**如果产品要求通用整体领先 GodotJS 20%，直接 No-Go：** 当前 GDExtension 边界内没有可信、可证明、可交付的结构性方案。除非接受 Godot 引擎 fork、对象布局或生命周期契约变化，否则不应再投入新的原创 Object Runtime 缓存实验。

## 九、与 GDScript/C# 的定位结论

Godot 官方文档把 GDScript 定位为与引擎集成最紧的专用语言，把 C# 定位为成熟 .NET 生态和编译执行的折中方案，把 C++/GDExtension 定位为性能上限。官方也说明 C# 的 GodotObject 属性需要 native interop，字符串和数组会产生 marshalling 成本；GDScript 没有 tracing GC，C# 和 JavaScript/V8 都需要考虑 GC。

因此：

- GodotJS + 静态绑定不能理论保证全面超过 GDScript 和 C#。
- API-heavy、容器密集或 builtin 密集场景，generated/direct binding 可以缩小差距，部分场景可能超过 C# 的 marshalling 路径。
- 纯计算场景中，V8 可能超过 GDScript，是否超过 C# 取决于 JIT、数据布局和 GC，不能作统一承诺。
- 如果用户只想要 Godot 脚本最快，GDScript/C#/C++ 已经有官方定位和成熟工具链，JsBradge 没有单纯性能上的选择理由。
- GodotJS/JsBradge 的产品理由只能是 TypeScript 生态、类型生成、商业 ABI、可复现构建、诊断和 API-heavy 场景的可接受性能组合。

官方参考：

- [Godot scripting languages](https://docs.godotengine.org/en/stable/getting_started/step_by_step/scripting_languages.html)
- [Godot FAQ: Which programming language is fastest?](https://docs.godotengine.org/en/4.4/about/faq.html#which-programming-language-is-fastest)
- [Godot C# performance notes](https://docs.godotengine.org/en/stable/tutorials/scripting/c_sharp/c_sharp_basics.html#performance-of-c-in-godot)

## 十、下一位执行者的明确指令

### 10.1 不得做的事

在产品路线没有重新裁决前，不得：

- 修改当前 Object Host identity 热路径；
- 添加新的 listener、route、observer 或 callback 旁路；
- 再设计一套 PIC、无锁 map、stable record 变体；
- 为单个 Godot API 追加 benchmark 特调；
- 重新启动 ABI 4；
- 运行新的全量正式 benchmark 以“寻找”架构；
- 进行 Android、微信或抖音同步；
- 宣称性能冻结、完整商业级或最终验收。

### 10.2 如果继续做 JsBradge

唯一合理的收缩方向是：

```text
成熟 ObjectDB/lifecycle 结构作为对象域基线
+ generated typed API
+ direct ptrcall / direct builtin
+ Variant/container/PackedArray 专用通路
+ TypeScript 类型和编辑器工具链
+ Windows 商业构建、ABI、诊断、provenance
```

此方向的验收不应再写成“新 Object Runtime 超过 GodotJS”，而应写成：

- 对象 identity/lifecycle 正确、稳定、性能不出现灾难性退化；
- direct/container/builtin 在通用族上持续保持已证实优势；
- TypeScript 和商业工程能力比直接使用 GodotJS 更省成本、更可维护；
- 若 GodotJS 可以用相同成本补齐这些能力，则不维护独立 Runtime。

### 10.3 如果必须坚持整体领先 20%

当前没有可交付路线。唯一具有结构性删除性质的方向是修改 Godot 引擎对象布局或生命周期契约，例如专用 O(1) runtime binding slot 或强制 native free 与 Runtime owner thread 同步；这会引入 Godot fork、ABI、升级和跨平台维护成本，已经超出当前通用 GDExtension/商业 Runtime 边界。

在不接受 Godot fork 的情况下，继续追求“通用对象 Runtime 整体领先 20%”应判定为不可行目标，不得继续消耗实现和 benchmark 资源。

## 十一、最终 Go/No-Go

### Go 条件

仅当项目接受“工程化增强 GodotJS”的产品定位，并确认以下价值足以覆盖维护成本时继续：

- TypeScript/JavaScript 团队确实是目标用户；
- generated API、类型系统、商业 ABI、构建/诊断和 direct/container 路径有明确交付价值；
- 对象域采用成熟结构，不再以原创 ObjectDB 为卖点；
- 性能目标改为特定 direct 族的结构性优势和对象域不灾难性退化；
- Windows 先闭合，跨平台延后。

### No-Go 条件

出现以下任一情况，应停止独立 Runtime 维护：

- 必须通用、稳定地超过 GodotJS 20%；
- 用户选择理由只能是“比 GodotJS 快”；
- generated/direct 优势与 GodotJS 未来补齐的成本相当；
- 工程化增强不能降低用户的集成、维护或商业交付成本。

## 十二、证据入口

最新正式报告：

```text
.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260903T091857Z-17784/canonical-mechanism-report.json
```

唯一正式入口（仅供已取得新的明确授权后使用；当前本文件不授权运行）：

```powershell
npm run validate:windows-v8-canonical-admission
npm run benchmark:windows-v8-canonical-mechanisms
```

非计时 Windows development-stage：

```powershell
npm run test:windows-v8-development-stage
```

重要口径：

- `validate:windows-v8-canonical-admission` 只验证产物新鲜度、共同宿主、provenance 和非计时准入，不产生性能结论。
- 正式 benchmark 固定 5 对独立进程，不得追加 `batch-count`、重试、旧输入或采样调节。
- `canonicalMechanismMatrixClosed=false`、`windowsCanonicalPerformanceClosed=false` 和 `finalCommercialClaimAllowed=false` 是当前有效状态。

## 十三、交接者最后一句话

这几个月已经证明了大量工程能力，也证明了一个更重要的否定结论：当前 JsBradge 没有找到能替代 GodotJS 通用对象生命周期、并且理论上稳定领先 20% 的新架构。继续把失败的 Object Host identity 路线包装成“只差最后优化”，是不负责任的；下一位执行者应先执行本文件的 Go/No-Go，而不是继续猜测下一种缓存或锁。

## 十四、交给下一模型的接续提示词

以下提示词可以直接复制给下一位模型。它把本文件的事实、边界和第一步行动固定下来，避免重新做已经完成的审计或再次进入逐接口调参循环。

```text
你正在接手 JsBradge 项目。请先完整阅读并以最新事实为准：

docs/project/jsbradge-runtime-final-handoff-2026-09-03.md
docs/project/windows-v8-runtime-status.md
docs/project/windows-v8-object-lifecycle-architecture.md
docs/project/windows-v8-performance-acceptance.md

项目是 Godot 的 JavaScript/TypeScript Runtime 和 Godot API binding，目标用户是大型商业项目中的 TS/JS 团队。当前唯一活动平台是 Windows V8；Android、微信、抖音仅保留历史输入，Windows 全面冻结前不得同步、构建或验收；iOS、macOS、JavaScriptCore、Node.js 不在本阶段。不要迁移 GodotJS 工程。

严格遵守以下边界：

1. 不使用 Superpowers。
2. 不执行 `git reset --hard`、`git clean`、`git checkout --` 或任何整树覆盖操作。
3. `main@c17d2846` 是稳定版本，禁止修改、重写、重新冻结或合并实验代码。当前研发分支是 `codex/full-commercial-framework@c43b5967e65cb32c45783a2856d71a16107129e1`，工作树很脏，必须保留现有成果。
4. ABI 4 `InstanceBindingLifetimeInterest` 已停止；不得恢复，也不得继续给 listener、route、observer 叠补丁。
5. 禁止 PAPI、字符串 op、JSON 分发、GDScript 业务 fallback、小游戏业务重绘和 benchmark 单 API 特调。
6. 不得把“GodotJS 尚未实现静态绑定”当成不可复制的理论壁垒，也不得把 JsBradge 当前 generated/direct 优势夸大为永恒架构优势。
7. 正式 benchmark 的最新 run 是 `windows-v8-canonical-mechanisms-20260903T091857Z-17784`，报告位于 `.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260903T091857Z-17784/canonical-mechanism-report.json`。其中 `canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed`、`finalCommercialClaimAllowed` 均为 false。除非用户明确重新授权，不得重跑或补样。
8. 已完成的源码对比证明：GodotJS 和 Puerts 都以 Runtime 外部 pointer map 作为通用对象 identity 基线；当前 JsBradge 的 `Object Host + instance binding` 热路径 identity hit 正式慢约 9.6 倍，首次物化慢约 29%，signal callback 慢约 2 倍。不要重新设计 stable record、PIC、owner-thread 无锁 ObjectDB 或另一种 instance-binding 缓存，也不要先改代码再用 benchmark 猜方向。

你的第一步必须是写出中文 Go/No-Go 判断，而不是修改 Runtime：

- 如果接受“工程化增强 GodotJS”，建议采用成熟 pointer-map/lifecycle 结构作为对象域基线，只保留并完善 TypeScript 类型生成、generated/direct binding、builtin、Variant/container、PackedArray、商业 ABI、诊断、构建 provenance 和 Windows 交付闭包。
- 如果必须通用、稳定地超过 GodotJS 20%，请明确判定当前 GDExtension 边界内不可行；除非用户接受 Godot fork、对象布局或生命周期契约变化，否则停止独立 Object Runtime 投入，不再发明新缓存。

在产品路线被用户裁决前，只允许补充中文事实文档、平台/功能矩阵、成本模型和交接资料；不改 Runtime，不跑 benchmark，不同步其他平台，不宣称 Windows 冻结或“完整商业级”。任何新方案都必须先写出：删除了哪些完整步骤、为什么可通用、线程/ABA/回收如何证明安全、维护成本是什么、Amdahl 上限是多少，以及如果 GodotJS 复制该能力后 JsBradge 还剩什么产品价值。
```
