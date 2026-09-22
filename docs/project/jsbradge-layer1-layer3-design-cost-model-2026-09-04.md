# JsBradge Layer 1 / Layer 3 设计与成本模型

本文保留历次成本与提案的历史记录。当前唯一目标设计为 [2026-09-07 独立审查稿](jsbradge-final-architecture-and-handoff-2026-09-04.md)，含 D1 非 Ref 生命周期取舍、BindingPlan、四条路径及版本化 Fast 资格；历史理论或批量缓冲约定与新稿冲突时不得继续作为实施依据。

**2026-09-15 supersession：** 本文原先“Host atomic 计数保留”的历史决定已被当前 speed DLL 的 COFF 机器码核验推翻。新的 release/test-probes 分工、证据契约和安全边界以 [Host 调用计数热路径减法与成本模型](jsbradge-host-call-telemetry-cost-model-2026-09-15.md) 为准；本文件中的旧表格不再授权把 success 计数原子 RMW 放在商业 release 热路径。

**日期：** 2026-09-04  
**最新状态回写：** 2026-09-07  
**分支：** `codex/full-commercial-framework`  
**用途：** 在任何 Runtime 改动前冻结本轮设计假设、成本边界和验收顺序。

## 0. 证据口径

本文只把三种状态写进结论：

- **实测：** 已有本地源码、产物或非计时诊断直接观察到。
- **由实测推导：** 由源码调用图、工作负载契约或已保存的原始样本计算得到，计算过程写明。
- **未验证假设：** 尚未在本阶段允许的 Windows 非计时闭环中证明；不作为性能或平台承诺。

正式性能 run `windows-v8-canonical-mechanisms-20260903T091857Z-17784` 保留为 Layer 1 之前的历史基线，不重跑、不补样。用户于 2026-09-07 新授权的唯一一次正式 run `windows-v8-canonical-mechanisms-20260907T002139Z-11832` 已执行并消耗授权，同样不得重跑或补样。本文不改变 `main@c17d2846`。用户已批准恢复构建期动态 `MethodBind + Variant` 基线，但不恢复旧 `stock-gdextension` 同包运行时可选模式，也不改变当前 Windows V8 唯一路线。

## 1. 当前热路径事实

### 1.1 builtin 入口

**实测（源码）：** full generated facade 在加载期把 builtin 方法安装到值类型 prototype。`Vector3.normalized` 和 `Vector3.dot` 当前由生成的 JS 本地规则直接计算；没有命中本地规则的 builtin 才调用：

```text
generated facade
  -> getGodotRuntimeBridge().callBuiltinMethod(classId, methodId, base, args)
  -> v8_call_builtin_typed_method_internal
  -> snapshot/convert/resolve
  -> JsBradgeTypedBindingRegistry::call_builtin_method_v2_validated
  -> generated native builtin binding
```

因此 `vector3` 诊断模式同时覆盖两类事实：固定输入 `(3, 0, 4)` 的基本结果检查，以及 `callBuiltinMethod` callback 的进入次数。它不能把单点健康检查写成完整语义一致性，也不能把本地 JS 计算次数冒充 V8 Fast API 次数。

### 1.2 对象方法入口

**实测（源码）：** generated zero-argument/int/bool/float 家族进入 `dispatch_v8_generated_*`，当前每次调用仍会取得 isolate/arena、读取 receiver token、做形状与类兼容性验证、调用 direct thunk。Fast API 命中/拒绝只在 test-probes 计数，但 `note_generated_method_dispatch()` 与 Engine Typed Host 成功/失败原子计数当前也存在于 release 热路径。receiver token 的失效路径已按 I1/I2/I3 清单置空；该修改尚未取得计时证据。

### 1.3 本轮已完成的诊断工作面

1. 已新增 test-probes-only 的 `callBuiltinMethod` 计数器并补齐诊断 bundle。
2. 已运行一次只统计次数的 `vector3` 诊断；`jsCallCount=400000`、`callBuiltinMethodCount=0`、Fast API 两项均为 0，不计时、未写正式 benchmark 样本。
3. 已证明所测 `normalized/dot` 是 generated JS 本地 facade；完整 builtin 语义一致性仍未验证。
4. 用户已批准构建期动态基线并承诺两层 API；Layer 1 调用图核验、安全减法及一次正式预测验证均已完成。
5. 已完成 per-arena 512 项 StringName LRU 的非计时闭合；当前主工作树完整 development-stage 与统一五产物准入均通过。该结果只证明路由、容量、碰撞与回收，不证明性能预测。

## 2. Layer 1：删除按调用计费、且不属于引擎调用本身的步骤

### 2.1 调用图复核后的保留、撤销与暂缓

| 候选 | 源码复核结果 | 本批决定 | 五维边界 |
| --- | --- | --- | --- |
| 通用 JS string → `StringName` 缓存 | `prepare_v8_generated_fixed_vararg_string_name_method()` 每次执行 `v8::String::Utf8Value` → `String::utf8` → `StringName`；当前覆盖 `Object.emit_signal`、`Node.rpc`、`TreeItem.call_recursive` 三个 generated direct 入口 | **已实施并非计时闭合：** per-arena、512 项 LRU；identity hash 只作桶索引，命中还必须做 V8 handle equality；任意名字走同一实现 | 删除命中时的 UTF-8 分配/转换和 StringName 表查询；最多持有 512 个强 `v8::Global<String>`，teardown/session reset 全量 `Reset()`；不改变对象 identity 或 Godot 调用语义 |
| 三个已知 signal 白名单 | `KnownGeneratedSignalId`、三个 `cached_signal_name_*`、`v8_known_signal_to_string_name()`、`class_has_known_generated_signal()` 只有定义，没有调用 | **删除死代码** | 删除 benchmark 名字特例；包体只减少少量固定代码，维护面变窄 |
| 类兼容性前移 | prototype 安装期虽有 `generated_typed_class_inherits()`，但 FunctionTemplate 使用空 `Signature`；JS 可借用方法或用 `Function.prototype.call` 把 thunk 调到其他 typed receiver | **撤销：保留按调用 `is_typed_class_compatible()`** | 删除会让错误 MethodBind 作用于不兼容对象，正确性优先；除非未来先建立不可绕过的 receiver signature 契约，否则不得再提此前移 |
| isolate/arena TLS 复用 | 当前没有多 Runtime、session restart、teardown 与线程迁移下的 TLS 失效证明 | **暂缓，不实现** | 可能减少查找，但引入悬空 arena/跨 session 复用风险；包体收益可忽略、维护成本上升，Amdahl 占比未知 |
| Engine Typed Host “跨 DLL 跳转前移” | 实际链为 generated thunk → `jsbradge_call_engine_typed_raw_ptrcall` → `host->call_raw_ptrcall` → `MethodBind::ptrcall`；换成 `gdextension_interface::object_method_bind_ptrcall` 仍要进入引擎模块边界 | **撤销原表述；本批不改** | 最多能删自定义 adapter 的重复空值检查/诊断原子计数，不能删除引擎跨界；正式报告又依赖 Host 成功计数，需先另做非侵入证据设计 |
| release generated dispatch / Engine Host 计数 | `note_generated_method_dispatch()` 被正式 runner 的 raw metrics、native Variant 运行验证和容器直连诊断读取；Engine Typed Host `callSuccessCount/callRejectCount` 更被正式报告明确要求 success>0、reject=0 | **保留，不实施** | 当前没有隔离出单次计数成本；删除会降低路径/provenance 可诊断性，并迫使重写正式证据契约。Host atomic 尤其不能在本批移除 |
| receiver 单次读取 | 上一批已实现 field 0 一次对齐指针读 + null 检查；失效路径负责先置空 | **保持现状，不重复实现** | I3 对所有失效点统一成立；仍需非计时回归，尚无新计时证据 |

**边界：** 不删除真正的 Godot MethodBind/ptrcall、必要的参数转换、类兼容检查、异常回退、Host capability 校验或对象生命周期登记；不引入 PIC、ObjectDB、listener/observer、字符串 op、JSON 分发或 PAPI。

### 2.2 线程、ABA 与回收证明

Layer 1 依赖三条已写入架构的前提：

```text
I1  JS -> native 调用只在 Runtime owner thread 发生。
I2  已发布 record 的失效写入只在 owner thread safepoint 发生，不在一次 JS 调用内部交错。
I3  每一处失效写入先把对应 wrapper 的 internal field 0 置空。
```

**由不变量推导：** 一次调用在 `[t0, t1]` 读取到非空 field 0 时，失效要么发生在 `t0` 前且已被 I3 拦截，要么发生在 `t1` 后；所以按调用重复读取 generation/epoch/active 的行为与单次 token 读取等价。该证明只支撑已经实现的 receiver 单次读取，不支撑删除类兼容检查或创建跨 session TLS 缓存。

ABA 不由裸地址解决：stable record 位于不移动的 arena，record 回收前必须完成 host binding 移除、队列排空并推进 generation；旧 wrapper 的 field 0 已为空，地址复用不能重新获得旧 token。后台 native-free、weak callback、RefCount transition 只原子标记并入队，实际 tombstone/recycle 仍在 owner-thread safepoint 完成。

**必须保留的防线：** test-probes 继续执行完整校验并对每个 I3 失效点做负向回归；新增失效路径若未置空必须让静态门禁失败。I1/I2/I3 的全量动态覆盖仍是待完成验收，不把“代码看起来满足”写成已验证性能结论。

字符串缓存不保存 Object record、native pointer 或 generation，因此没有对象 ABA 面。它只在 arena owner thread 的 JS→native 调用中读写；key 是受容量上限约束的强 V8 string handle，identity hash 冲突必须继续用 handle equality 判别。`reset_runtime_caches()`、teardown 和 session restart 清空所有 handle、索引及 LRU 节点，旧 isolate/session 的 key 不得跨边界存活。

## 3. Layer 1 成本模型

### 3.1 性能

**由工作负载契约推导：** `frame_mixed` 每帧 2,144 个操作，其中 method/property 为 1,536 个，占 `1536 / 2144 = 71.64%` 的操作数；这只是操作数占比，不是时间占比。它说明 Layer 1 的候选减法覆盖面足够大，但不能从该比例直接推出帧耗时下降。

真正的 Amdahl 形式为：

```text
S = 1 / (1 - f * r)
f = 可删除步骤在总时间中的占比
r = 该步骤可删除的比例
```

当前没有把 receiver 校验、自定义 Host adapter、字符串转换和引擎本身耗时分离的计时样本，因此 `f` 未验证；任何“Layer 1 必然达到某倍率”的数字均不得写入结论。字符串缓存的单次可删除成本只存在于命中后的 StringName 转换段，miss 与淘汰反而增加少量索引维护，故其理论上限小于 `signal_callback` 中该转换段占比，当前没有数值。后续若用户授权正式性能 run，必须先用源码对应的计数/微观证据确认命中和淘汰行为，再比较 `method_call <= 0.95`、`signal_callback <= 1.10`、`frame_mixed <= 0.85` 三个既定预测。

### 3.2 包体与构建

**实测：** 当前全面静态生成的 release DLL 为 81,356,800 bytes，full generated JS 约 6.6 MB（demo CJS 产物），generated C++ shard 源码约 123 MB。紧邻本批之前归档的 release DLL（SHA-256 `8c969f5eaa9d2642238caa92e8be0b2b8f09a0183218d514a3889db45716776e`）为 81,353,216 bytes；当前 DLL（SHA-256 `d12b216d98e353add472cfb15375657151f08b1ad264bd8559abea8c439828f8`）净增 3,584 bytes，约 0.0044%。这是整批相邻产物差，包含缓存、死代码删除及 probes 条件编译后的链接布局，不能进一步冒充“纯缓存符号大小”。Layer 1 不新增生成 API 面，也不是 77.6 MB 包体问题的解决方案。

动态基线已经获批。按项目用量生成静态子集有机会显著缩小发行包，但会把静态/动态语义测试矩阵翻倍。该收益目前仍是未验证的构建估计，不得用现有 77.6 MB 直接外推最终大小；实现必须是构建期选路，不允许同一发行包运行时双路切换。

### 3.3 正确性、维护与诊断

- **正确性：** 本批只删除命中后的重复字符串转换和不可达白名单，不删除 receiver 类兼容、生命周期授权、Host capability、owner thread、异常回退或显式 free intent。
- **维护：** 缓存是一个 arena 级通用组件，三个现有 fixed-vararg StringName 入口共用；静态门禁必须禁止信号名白名单，并验证容量、碰撞后二次相等比较和 reset。Godot 小版本升级仍需 clean-checkout 重建与全量非计时阶段。
- **诊断：** test-probes 暴露 hit/miss/eviction/entry 数；release 保留有界缓存本身但不累加这些诊断计数。源码调用图复核后，`note_generated_method_dispatch()` 与 Host atomic 计数均保留：前者仍服务 raw path evidence，后者是正式报告准入条件；在没有隔离成本证据和替代 provenance 设计前不再删。

## 4. 四个平台的成立条件

| 平台 | Layer 1 是否有适用部分 | 当前证据状态 | 本阶段动作 |
| --- | --- | --- | --- |
| Windows V8 | 有：direct thunk、Host 跳转、receiver 路径、Fast API | Fast API 计数诊断已观察到 92.3% 进入 generated C 函数；最新正式 run 的三条 Layer 1 预测全部达标，但整体 canonical/商业闭合仍为 false | 不重跑、不补样；剩余 blocker 先回源码与成本模型 |
| Android V8 | 有：同一 V8 C API/Host 结构可编译链接 | arm64/x64 依赖含 `v8-fast-api-calls.h`、`v8::CFunction` 与 `libwee8.a`；真实 JIT/运行命中率未验证 | 冻结前不构建、不验收、不同步 |
| 微信小游戏 | WASM 路线不嵌入本项目 V8 C++ backend；Layer 1 中跨 DLL/Fast API 项不成立，生成/转换减法仍可能成立 | 官方运行环境为 iOS JavaScriptCore、Android V8；WASM-Godot 路线已由官方文档确认；客户端 JIT 契约未验证 | Windows 冻结前只保留输入，不构建/验收 |
| 抖音小游戏 | 同微信：平台 JS VM 加载 WASM，不调用本项目 V8 embedder Fast API | 官方运行环境与 `TTWebAssembly`/Godot 小游戏路线已确认；JIT 契约未验证；官方当前明确小游戏不支持 GDExtension，与历史 side-module 路线冲突 | Windows 冻结前只保留输入，不构建/验收；恢复时先裁决路线 |

“WASM 路线没有 V8 Fast API”是由 API 边界推导的架构结论，不等价于“宿主一定没有 JIT”；宿主 JIT 只影响 JS 胶水优化，不能让平台 JS 代码调用本项目的 V8 embedder C API。

## 5. Layer 3：批量标量 API 预设计

### 5.1 要删除的完整步骤

兼容节点 API 的每次 `get/set/call` 都要重复跨边界、解码 receiver、建立参数帧并回到 JS。批量 API 把同一类操作编码成一次提交：

```text
JS: 句柄/标量数组 -> 一次 batch submit
native/WASM: 顺序校验、批量执行、写回结果缓冲
JS: 一次读取结果或显式 flush barrier
```

它删除的是 N 次边界与 N 次固定控制面，不删除 Godot 的实际对象/属性语义，也不改变 pointer-map + weak-reference identity。

### 5.2 v1 产品边界与建议 API

**产品提案（尚未实现）：** v1 只接受同类型、列式排列的 `bool`、`int32`、`int64`、`float32`、`float64` 和固定宽度扁平值（例如 Vector2/3/4、12 个 float 的 Transform3D）。字符串、通用 Variant、Array、Dictionary、Callable、Signal、任意方法调用和对象返回全部排除。属性由生成的强类型 descriptor 标识，不接受运行时字符串 op；这样 batch codec 的规模随“类型族数量”增长，而不是随 Godot API 数量增长。

建议的 TypeScript 形状如下，名称在实现授权前仍可调整，但语义在本提案中冻结：

```ts
const targets = godot.batch.capture(nodes); // 冷路径，一次批量取得弱 target token
const batch = godot.batch.createScalar({ commandCapacity, byteCapacity });

batch.setFloat32(targets, GodotBatchProperty.Node3D_position_x, xs);
batch.setTransform3D(targets, GodotBatchProperty.Node3D_transform, matrices, 12);
const writeResult = batch.flush();

batch.getFloat32(targets, GodotBatchProperty.Node3D_position_x, outXs);
const readResult = batch.readBarrier();
```

`capture()` 返回 session-bound 的不透明 `BatchTargetSet`。ABI 内部只保存 `slot + generation`，session token 由集合头部持有；不向 JS 暴露 native pointer，不保存 V8 wrapper 强引用，也不替对象续命。`set*`/`get*` 只在 JS 侧向有界线性 command buffer 追加描述，不进入 native；`flush()` 或 `readBarrier()` 才发生一次 JS→native 提交。动态绑定构建若将某属性分配到动态路线，只允许在 target-set/descriptor 准备阶段解析一次，不能退化成每元素字符串查找。

### 5.3 flush / read barrier 与可观察顺序

1. `flush()` 是 owner thread 上的**同步写屏障**。返回前，成功完成的写已经对 Godot 可见；返回后 command buffer 被消费并清空，不自动重试。
2. `readBarrier()` 先提交同一 batch 中排队的写，再顺序执行排队的读并填充调用者提供的 TypedArray；若写阶段失败，不开始读阶段。它同样同步返回，不返回 Promise。
3. 兼容节点 API 不检查 batch 状态，也不隐式 flush。未提交写对引擎不可见；其间发生的普通节点调用立即执行，后续 `flush()` 再按实际提交时刻生效。这样不会给 Layer 1 的每个兼容调用新增隐藏分支。
4. batch 不承诺事务原子性。提交先完整校验 header、buffer 边界、类型 descriptor、session 与初始 target token；该阶段失败时零写入。执行阶段严格按 command/element 顺序运行，首个引擎拒绝后停止，已完成前缀保留、后缀不执行。
5. 引擎 setter 可能同步回调 JS。回调只能观察已经完成的前缀；同一 batch 处于 `executing` 时再次 `flush/readBarrier` 必须以 `REENTRANT_SUBMIT` 拒绝，不能递归修改正在读取的缓冲。
6. 读阶段失败时，已完成前缀已经写入 out buffer，其余元素保持调用前内容。调用者必须检查结果，不能把整批当成隐式全成功。

### 5.4 错误索引、背压与缓冲所有权

每次 barrier 返回固定宽度结果，不在热路径构造异常字符串：

```ts
interface BatchResult {
  code: BatchErrorCode;       // OK / SHAPE / TYPE / FULL / SESSION / STALE_TARGET /
                              // CLASS / PROPERTY / ENGINE_REJECT / REENTRANT_SUBMIT
  phase: "validate" | "write" | "read";
  commandIndex: number;       // 无错误时为 -1
  elementIndex: number;       // 无错误时为 -1
  completedCommands: number;
  completedElements: number;
}
```

command/element 两级索引以提交缓冲中的稳定顺序为准；日志层可在 barrier 返回后把 descriptor 映射成人类可读名称。批次一旦提交，无论成功或失败都消费整份缓冲，防止用户误重放已经产生副作用的前缀。

背压采用**显式固定容量**：创建时声明 command/byte capacity，并受 Runtime capability 给出的硬上限约束；追加超过任一上限时在 JS 侧返回 `FULL`，既不增长内存、也不偷偷 flush。用户只能选择显式 `flush()`、`clear()` 或把工作拆成下一批。v1 禁止 SharedArrayBuffer、ResizableArrayBuffer、已 detach 的 buffer，以及在一次 native 提交返回后继续保存 backing-store 指针；native 只在同步 barrier 调用期间借用输入/输出内存。

### 5.5 线程、ABA 与回收证明

**由现有不变量推导：** `capture()` 和 barrier 只允许 Runtime owner thread 调用。TargetSet 是弱意图，不做 pin、不增加 RefCount、不新增 InstanceBindingLifetimeInterest。每个 element 在真正调用 Godot 前仍要核对 batch session、slot generation、record active/native-destroyed 与 class compatibility；前一元素触发的同步回调可能销毁后一目标，因此只在批次开头验证一次不够，逐元素临近调用校验不得删除。

旧 target token 不能因 record 地址复用重新生效：session 不同先报 `SESSION`，同 session 的 slot 复用必须 generation 不同并报 `STALE_TARGET`。native-free/weak callback 继续只入队，owner-thread safepoint 负责 tombstone/recycle；batch 不持有裸 Object pointer 跨 barrier，也不改变现有 Runtime pointer map + 弱引用 identity。teardown 后所有 TargetSet 统一失效，不跨 restart 迁移。

### 5.6 删除的完整步骤与 Amdahl 上限

对同一 homogeneous command 的 N 个元素，v1 目标是把下面这些完整步骤从 N 次降到 1 次：V8/JS→native callback、callback 参数框架、异常边界、command header 解码，以及属性 descriptor 的公共解析。它**不删除** N 次对象 generation/存活检查、N 次真正的 Godot 属性/方法执行，也不删除可能发生的引擎回调。

若可批量部分在真实帧时间中占比为 `f_batch`，其中可由合批删除的比例为 `r_batch(N)`，则上限仍是：

```text
S(N) = 1 / (1 - f_batch * r_batch(N))
```

即使 N→∞，对象检查和 Godot 工作仍令 `r_batch < 1`。当前只知道 canonical `frame_mixed` 的 method/property 操作数占 71.64%，不知道它们的时间占比或其中可合批比例，所以没有可诚实填写的数值上限。逐项 barrier 会让 N 接近 1，收益归零甚至转负；该 API 的适用条件必须由 profiler 显示“同类型、多对象、可延迟可见”的循环，而不是由单 API benchmark 决定。

### 5.7 五维成本与四平台结论

| 维度/平台 | 产品结论 | 证据状态 |
| --- | --- | --- |
| 性能 | 通用来源是减少边界与固定控制面次数；不承诺减少 Godot 本体或对象存活检查 | **由调用图推导；未实现、未计时** |
| 包体 | 只新增固定类型族 codec、TargetSet 和少量声明，不生成第二份全 API thunk；首版将“native DLL + generated JS 的可归因未压缩增量 ≤512 KiB”设为准入预算，超过即回到设计审查 | **预算，不是实测** |
| Windows V8 | 一次普通 V8 callback 即可同步读写 TypedArray；是否再用 Fast API 只是实现细节，不能改变语义 | **当前唯一可实施平台；尚未授权实现** |
| Android V8 | 同一 V8/C++ codec 在静态输入上可编译，但真实 JIT、命中率、包体和设备行为均未验证 | **冻结，不构建/验收** |
| 微信小游戏 | 同一 wire format 可设计为一次 JS→WASM 调用；不存在 JsBradge embedder Fast API。共享线性内存能否零拷贝未验证 | **API 机制可推导，backend 未验证且冻结** |
| 抖音小游戏 | API 层同样可表达一次 JS→WASM 提交，但当前官方“不支持 GDExtension”与历史交付路线冲突，先要解决 backend 路线 | **实现成立性未验证且冻结** |
| 正确性 | 显式 barrier、顺序前缀提交、索引化错误、无隐式 flush、弱 target token 与逐元素 generation 校验是不可删契约 | **设计冻结，待负向回归** |
| 维护 | 新增一个 versioned batch ABI、生成 descriptor、TS facade、inspector 映射，以及类型族×读写×错误×session 生命周期矩阵；v1 窄类型面用于控制组合爆炸 | **长期固定成本** |

### 5.8 诊断与实现准入

release 的诊断按**每次 barrier**产生一个 `BatchResult` 和可选 trace event，不做每元素全局 atomic 累加；test-probes 才维护 submitted command/element、bytes、stale、reject、capacity、reentrant 和 barrier 次数。Inspector 以 batch id、session id、descriptor、command/element error index 展示一次提交，但默认不复制整个数值 buffer。

实现前必须先有纯 JS codec/状态机与 ABI contract 回归；实现后在 Windows V8 依次覆盖：无隐式 flush、写后 barrier 可见、write→read 顺序、preflight 零写入、执行前缀失败、回调重入拒绝、回调销毁后续 target、generation ABA、restart/teardown 全失效、FULL 不扩容/不自动提交、detached/SAB 拒绝、out buffer 前缀语义。随后才可申请把真实批量业务负载加入非单 API 的正式矩阵；不得用批量接口替换兼容 API 的语义验收。

如果 GodotJS 补齐完全相同的 batch API，这一性能来源本身不再是 JsBradge 护城河。剩余产品价值仍是可审计构建 profile、跨版本 ABI/provenance、TS descriptor 生成、热重载事务、错误索引与 Inspector 诊断，以及把同一契约约束到 Windows 与未来 WASM backend 的交付能力。

## 6. Amdahl 上限与参照实现补齐后的残值

### 6.1 上限口径

**已知上限：** 当前只能确认 Layer 1 触及的 `frame_mixed` 操作数上限为 71.64%（method/property），不能把它当作可删除时间上限。最新正式 run 已给出 `frame_mixed=0.701845` 的端到端观测，但没有把 receiver、Host、字符串转换和引擎 MethodBind 的时间贡献隔离；因此各组件可删除比例 `r` 与 Amdahl 归因仍为**未验证**，不能由端到端倍率反推出某一步的纳秒收益。

### 6.2 GodotJS 补齐同等 direct binding 后

**由参照代码与生成器结构推导：** generated direct binding、值类型 codec、PackedArray 快路径本身都可被 GodotJS 复制；它们不应作为永久护城河。JsBradge 仍有产品价值的部分是：

1. 可审计、可复现的构建与 artifact/provenance 门禁。
2. 面向 TS/JS 团队的完整类型生成、声明文件、调试映射和热重载事务。
3. 商业 ABI/Engine Typed Host 合同、失败可诊断性和跨版本准入工具。
4. 在不改变 Godot 场景图权威性的前提下，把批量标量 API 做成稳定产品契约。

这些是工程与交付能力，不承诺“通用稳定领先 GodotJS 20%”。

## 7. 用户裁决（2026-09-04，已闭合）

用户已给出两项明确裁决：

1. **动态绑定基线：批准。** 只用于构建期静态子集/包体调节；不得复活旧 `stock-gdextension` 同包运行时模式，不得在当前 Windows 唯一路线中加入运行时双路选择。
2. **两层 API：承诺。** 产品面固定为兼容节点 API + 显式批量标量 API；flush/read barrier 是用户可观察契约。当前批准 Layer 3 产品提案细化，不等同于授权直接实现接口。

## 8. 进入下一阶段的验收门

1. ~~test-probes `callBuiltinMethod` 计数器与 full generated bundle 补齐，并完成 `vector3` 只计数诊断。~~ 已完成。
2. ~~用户裁决两项门槛。~~ 已闭合。
3. ~~逐项读取完整调用图，仅实施可证明安全且通用的 Layer 1 减法。~~ 已实施 receiver 单次读取与通用 StringName 有界缓存；其余候选经调用图否决或暂缓。最新单次正式性能测量已完成。
4. ~~将 Layer 3 细化为产品提案，冻结 flush/read barrier、错误索引、背压与诊断契约。~~ 已完成第 5 节产品提案；未授权前不实现公开 API。
5. ~~若三个既定预测任一不达标，停止 Layer 2，回到调用图重判。~~ 三项均达标，未触发该回退条件；不得据此用 benchmark 汇总数字推断剩余 blocker。
6. 在任何新 Runtime 方案前，分别读取 `object_identity_cache_hit`、`scene_churn`、`data_pipeline` 的实际调用图，写出完整步骤删除、通用性、线程/ABA/回收、包体、四平台、维护成本、Amdahl 上限和参照补齐后的残值；当前没有由正式 report 自动产生的实现授权。

## 9. 当前阻塞点、非计时闭合与正式验证

**实测（2026-09-04，非计时）：** Windows V8 release 与 test-probes 均已重建；release DLL SHA-256 为 `d12b216d98e353add472cfb15375657151f08b1ad264bd8559abea8c439828f8`，test-probes DLL SHA-256 为 `47744ba6adbc2f9fa29524749c29eda872c93292a15310c67246826d34c99127`。`string-name` 诊断由 JS 发起 516 次调用，观察到 cache hit=2、miss=514、eviction=2、entry/live global 峰值均为 512；teardown 与 session restart 后均为 0。Engine Object Host arena 两轮验证同时覆盖同 handle 命中、强制 identity-hash 冲突后二次相等检查、LRU 上限与 clear 零残留，结果全部通过。证据写入 `.generated-checks/v8-string-name-cache/latest.json`，SHA-256 为 `1359ba1ebfeff7bbc1b70a4fd3da24cc4f14224ea79254cd5c47592304832059`，没有覆盖 builtin 锚点，也没有生成正式 benchmark 样本。

**实测（当前主工作树）：** 完整 `test:windows-v8-development-stage` 与 `validate:windows-v8-canonical-admission` 均以退出码 0 通过；统一门禁确认 release、test-probes、editor、template-release 与第 5 个 canonical 共同宿主同时新鲜。该结果没有替代当前未提交增量的 clean-checkout 重建证明，也不构成性能样本。

**实测（2026-09-07，正式）：** admission 退出码 0 后只运行一次 `npm run benchmark:windows-v8-canonical-mechanisms`；run `windows-v8-canonical-mechanisms-20260907T002139Z-11832` 自然结束，5/5 对进程均退出码 0。`method_call` 几何均值/上界为 `0.761720/0.773476`，`signal_callback` 为 `0.947378/0.960075`，`frame_mixed` 为 `0.701845/0.705433`，三条既定预测全部达标；`frame_mixed` 的绝对 p50/p95 预算也通过。

**实测（证据完整性）：** canonical input 文件 SHA-256 为 `b3e8e8b443dee9ccae87f38e47a390a0e21da5604d231a2b3d8a51058911c3ee`，report 声明的 canonical input SHA-256 为 `c233bf982a8a19b378e2582872b391926892e60542a334366c7240109ded3369`；canonical report 文件 SHA-256 为 `aa5a6895842b67a924f0d7fbcc77f9d92994cb288367097508415609bf49b3f4`，report 内部完整性 SHA-256 为 `2418db2be58279f97fcfb6fa39f0341f438185bc5a4020a44825422b020a1ec5`；GodotJS core comparison 文件 SHA-256 为 `90c4b0b8a76ddfcd9af9b0c7a82aa42b96c05fff0f2b96f05ebf33338a747433`，内部完整性 SHA-256 为 `215e55d03a8e6538916a2c131ccb3b5c4828e4daf4d64307d6c8cb770908eeb9`。run 正常完成，因此没有单独的 `failure-manifest.json`；失败清单由 canonical report 的 `blockers` 字段承载。

**当前阻塞点（实测）：** `object_identity_cache_hit=8.965893`、`object_lifecycle=1.601605`、`scene_churn=1.906431`、`data_pipeline=1.262613`，并且 `longSession=null`；`canonicalMechanismMatrixClosed`、`commercialWorkloadsClosed`、`windowsCanonicalPerformanceClosed`、`longSessionAbsoluteMemoryClosed`、`windowsCanonicalCommercialClosed` 与 `finalCommercialClaimAllowed` 均为 `false`。**由实测推导：** Layer 1 的三项验收没有被推翻，但 Windows 仍未冻结。**未验证假设：** 四个倍率 blocker 的源码根因尚未闭合，不能从这些汇总值继续推断。Layer 3 仍停留在产品契约设计，用户承诺两层 API 不等于授权实现公开 API。

## 10. 2026-09-07 独立评审后的执行裁决

用户授权按独立评审继续：先修 receiver 失效窗口与 Fast API 语义边界，再评估“共享 typed 调用内核 + 少量安全专用路径”。安全修改的完整前置设计、五维成本与证明边界见 `windows-v8-object-lifecycle-architecture.md` 第十七节，优先于本文原有 I1/I2/I3 的充分性表述。旧 run 三项阈值达标只属于旧 DLL，不证明安全检查可删除。

**实测（API 清点，非计时）：** `extension_api.json` 中有 hash 的非虚、非变参方法为 14,919 个，按参数/返回 type、meta 与 static 标记分组得到 3,251 种文本签名；其中 6,388 个纯标量方法对应 116 种文本签名。默认参数、类型约束、所有权与回调性质没有因此被合并。

**未验证假设：** 按签名族共享 typed codec 可以减少重复生成、编译与维护代码。包体模型为 `VM + shared codecs + API descriptors + hot stubs`；性能模型为 `原耗时 - 删除成本 + 共享分发成本 + 必要安全成本`。既有 Host 已提供 descriptor/raw ptrcall，但旧 Registry 签名族路径依赖 wrapper 和字符串索引，不能直接启用它冒充新方案。没有新构建/性能证据前不承诺节省大小、调用倍率或四平台成立。本批不实施该结构变更，也不实现 batch API。

**实测（本批闭合）：** 安全修正后的 release/test-probes 已按同一最终 source fingerprint 重建，十项定向检查与完整 Windows development-stage、统一五产物 admission 均退出码 0。StringName LRU 计数仍为 hit=2/miss=514/eviction=2，teardown/restart 零残留；探针安全循环 Fast API 进入次数为 0。release DLL 为 81,355,264 bytes，比旧正式 run 产物少 1,536 bytes，仅属相邻链接产物差。当前没有新正式性能、独立 clean-checkout 或正式 30 分钟长会话结论，下一项先细化共享 descriptor/codec 的独立设计，不能据此直接承诺收益。

## 11. 安全修复后的性能验证失败，停止推进

本节覆盖第十节末尾的“下一项先细化共享设计”顺序。用户要求先验证安全修复后的性能，并明确授权一次；`windows-v8-canonical-mechanisms-20260907T063543Z-31564` 已完成且授权消耗。

**实测：** method_call=9.918611、signal_callback=1.050777、frame_mixed=3.491281；method 与 frame 未达原阈值，frame 还超绝对预算，全部 canonical 商业闭合标志为 false。完整样本、SHA、十项 blockers 与调用图入口见 `windows-v8-runtime-status.md` 第十五节，不复制或混合旧样本。

**由实测推导：** 保守安全修复不是最终性能方案，必须先对普通 callback 的分发/调用帧/Node 状态刷新逐项重判，不进入 Layer 2/共享内核或 Layer 3 实现。**未验证假设：** 恢复安全检查、普通 callback 序幕、元数据处理和 Node 状态查询各占多少时间，及哪项减法可以在完整安全语义下回收成本。不得以两个整体验证 run 的差值宣称完成单因素归因，也不得为达到旧数字恢复不安全 Fast API。后续任何新正式测量仍需再次单次授权。
