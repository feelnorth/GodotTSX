# GodotTSX 与 GodotJS 调用路线审计

日期：2026-09-21
范围：Windows V8、当前 `codex/full-commercial-framework` 工作树；不包含 Android、微信、抖音、iOS、macOS、JavaScriptCore 或 Node.js。

## 结论摘要

这不是“同一条实现路线，GodotTSX 还没有调完”的问题。两者在对象生命周期、身份和回收契约上选择了不同的路线，因此热路径的调用图本来就不同。

* **实测/源码核验**：GodotJS 的原生方法回调是 `MethodBind::call` 路线；GodotTSX 的 typed speed 标量方法是稳定 callback 元数据、receiver token/代际校验、invocation lease、生成 thunk、Host `ptrcall` 和回收校验路线。
* **实测/源码核验**：GodotTSX 的 JS-owned Node 必须在 native 调用后观察 Host 的 attached 状态，并把结果投影为强/弱 JS 引用；GodotJS 没有这个独立的 detached/attached 弱引用契约，所以没有对应的每次调用后状态投影。
* **实测/源码核验**：`getChildCount()` 的标量专用路由调用 `refresh_v8_typed_node_tokens_after_native_call(..., 0, ...)`，不创建 fused context，也不执行 Node binding-state query。不能用 Node query 解释 `method_call` 差距。
* **实测**：正式 run `windows-v8-canonical-mechanisms-20260921T044133Z-23772` 的 GodotTSX/GodotJS 比值为：`object_create_free 1.454042`、`method_call 1.146198`、`scene_churn 1.546868`、`data_pipeline 1.236778`。该 run 的物理内存/commit 环境与上一轮不同，且未改的 GodotJS 绝对耗时也上升，不能把这些比值直接归因给某一个 Runtime 改动。
* **未验证**：每个调用边界步骤分别占多少纳秒；最近草拟的“空目标不构造 fused context”没有进入正式 DLL，已撤回，不作为性能证据或方案依据。

因此下一阶段不应继续做单接口特调。应保留当前生命周期/identity 契约，把调用边界分为两个明确的 profile：无对象参数、无生命周期副作用的标量 lane；以及需要对象参数或 Node 状态收敛的安全 lane。任何新的删除步骤都必须先证明它属于前一个 lane 且不改变后一个 lane 的契约。

## 1. GodotJS 的实际调用图

源码：`.tools/godotjs-source/bridge/jsb_object_bindings.cpp:344`。

`_godot_object_method` 的实际步骤是：

1. 从 V8 callback data 取得 `MethodBind*`。
2. `Environment::check_internal_state()`。
3. 用 `TypeConvert::js_to_gd_obj` 把 `this` 转为 Godot `Object*`。
4. 检查 argc/default 参数。
5. 在栈上建立 `Variant**` 和 `Variant` 数组，逐个把 JS 参数转成 `Variant`。
6. `method_bind->call(gd_object, argv, argc, error)`。
7. 析构参数 Variant。
8. 把返回 Variant 转回 JS。

GodotJS 的构造器在 `.tools/godotjs-source/bridge/jsb_transpiler.h:293-353`：

1. `ClassDB::instantiate(original_name)`。
2. `Environment::bind_godot_object(...)`。
3. `bind_pointer` 写入 ObjectDB 和 V8 internal fields，并按 `external_rc` 决定强/弱 handle。
4. `get_instance_binding` 注册 GodotJS 的 instance-binding callbacks。

GodotJS 的 wrapper 回收在 `.tools/godotjs-source/bridge/jsb_environment.cpp:925-1050` 及 `.tools/godotjs-source/bridge/jsb_environment.h:662-696`：

* V8 弱回调第一阶段只清理 weak handle，第二阶段把 GC free 排入环境队列。
* instance-binding `free_callback` 在发现 native 地址即将失效时立即从 ObjectDB 删除，避免地址复用时异步删除打到新对象。
* Node wrapper 没有 GodotTSX 那种“attached 时强、detached 后弱”的独立 Node 状态投影步骤。

这里的“没有 query”不是“没有生命周期处理”：GodotJS 仍有 ObjectDB、instance binding、引用计数和 GC 回调；只是生命周期状态由 ObjectDB/handle 契约表达，而不是每次可能改变 Node 所有权的 native 调用后再查询一份 Host 状态。

## 2. GodotTSX 的实际调用图

### 2.1 构造、绑定与 identity

源码：`native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp:3265-3357`、`native/godottsx_engine_typed_host/engine_object_host.cpp:422-474`。

`new Node3D()` 的 typed 路线是：

1. arena 预留 `V8TypedObjectRecord`，分配 runtime id/generation，并准备 identity 记录。
2. Host `construct_attached`。
3. Host 内部 `ClassDB::instantiate`，必要时初始化 RefCounted。
4. Host `attach`，调用 `get_instance_binding`、写 binding state，并维护 live binding 计数。
5. Runtime 把 engine object、binding flags、Node 状态写回 record。
6. 发布外部 pointer map identity，创建 V8 wrapper，并把 wrapper token 与 record/generation 关联。

这些步骤共同提供了跨 materialize、native free、record recycle 和地址复用的 identity/ABA 证明。它们不是 GodotJS 的 `ClassDB::instantiate + bind_pointer` 的同构实现，因此不能用一个汇总 benchmark 数字推断其中某一步的成本。

### 2.2 标量 method_call

`getChildCount()` 的生成回调：

* `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp:7745-7847` 的 `v8_direct_typed_zero_arg_scalar_method_call`。
* 生成 thunk：`native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp:10487` 附近的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count`。
* Host 原始调用：`native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp:261-292` 和 `native/godottsx_engine_typed_host/engine_typed_host.cpp:348-360`。

实际步骤：

1. V8 callback 建立 HandleScope。
2. 读取 wrapper token，检查 runtime epoch/generation/arena。
3. 从 callback data 解析 stable callback slot，并校验 class/plan。
4. `resolve_record_pointer_after_callback_validation` 校验 record 地址、active、代际和 native state。
5. 获取 invocation lease，防止调用期间 record 被 recycle。
6. 进入生成标量 thunk，准备默认 bool 参数。
7. 通过 Host `call_raw_ptrcall` 进入 `MethodBind::ptrcall`。
8. 调用后再次验证 invocation lease/generation；此标量调用的 refresh target 数为 0，不查询 Node binding state。
9. 建立 V8 返回值。

这条路线的安全收益是可以在 JS/V8 wrapper、native object、Host binding 和 arena record 之间同时证明代际不变；它的成本是多了 callback slot、record/epoch、lease 和 Host ABI 边界。当前证据只能确认这些步骤存在，不能声称某一步单独造成了 `method_call` 的全部 1.146198 比值。

只读 COFF 核验也与源码一致：旧正式 speed 对象 `v8_typed_bindings.cpp.obj`（SHA-256 `94be44ffbf37d23f0555d6c5ca30f841c5fa8424b7a1d1b32355457863695ac6`）中，`v8_direct_typed_zero_arg_scalar_method_call` 的代码节为 1510 bytes，`snapshot_v8_native_method_entry` 为 371 bytes；生成的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 代码节为 444 bytes，并包含对 `godottsx_call_engine_typed_raw_ptrcall` 的重定位。这是机器码/符号事实，不是计时，也不是当前未构建源码的性能承诺。

### 2.3 对象参数与 Node 状态收敛

源码：`native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp:4347-4469`、`native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp:1956-2002`、`native/godottsx_engine_typed_host/engine_typed_host.cpp:363-408`。

带 Node 对象参数的调用会为参数保存 token，并在 native 返回后：

1. 由 Host `call_raw_ptrcall_with_binding_state` 执行 `ptrcall`。
2. Host 对每个 target 做 `is_alive` 反向回调。
3. Host 仍执行 `query_binding_state`，校验 session/object/expected binding 并复制 state。
4. Runtime 根据 attached 位更新 JS wrapper 强/弱引用。
5. runtime id/generation/active/ABA 校验继续有效。

重要更正：这个 fused Host 函数**没有删除** Host session 验证或 `query_binding_state`；它把 native 调用和状态查询放在同一 Host 入口，并增加 target 数组、反向 `is_alive`、state/status 写回。因而文档中“删除了重复 session entry”的说法没有源码依据。

Node 状态 query 的必要性来自 `query_and_apply_js_owned_node_state_in_valid_context`：JS-owned Node detached 时 wrapper 可变弱，重新 attach 时必须变强；不查询就无法知道 native `add_child/remove_child` 是否改变了这一事实。这个成本是生命周期契约的成本，不是忘记调用 GodotJS 某个 API。

### 2.4 `method_call` 的实际调用图

基准源码中的两条入口不是抽象名称，而是同一语义负载 `Node.getChildCount()`：

* GodotTSX runner 的 `runMethodCall` 在 `tools/windows-v8-benchmark-core/godottsx-runner.cjs:2053-2058` 循环调用 `state.methodProbeNode.getChildCount()`。
* GodotJS runner 的对应循环在 `tools/windows-v8-benchmark-core/godotjs-runner.cjs:929-934` 调用 `state.methodProbeNode.get_child_count()`。

**实测（源码调用图）**：GodotTSX 的 optional-zero-arg wrapper 在 `js-core/generated/godot.typed.generated.ts:1924-1935` 先取 direct native method；零参数时通过 `nativeMethod.call(nativeObject)` 进入 `v8_direct_typed_zero_arg_scalar_method_call`。该 callback 在 `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp:7758-7896` 执行 receiver token snapshot、trusted callback-slot/plan snapshot、scalar/class/record admission、`V8InvocationLease`、生成 scalar thunk、post-call token refresh 和标量返回封装。

**实测（源码调用图）**：`Node.get_child_count` 的生成 scalar thunk 在 `native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp:10487-10525` 预置 `includeInternal=false`，使用静态缓存的 Host `MethodBind` descriptor，并在每次调用中经过 `godottsx_call_engine_typed_raw_ptrcall`；Host 入口为 `native/godottsx_engine_typed_host/engine_typed_host.cpp:348-361` 的 `call_raw_ptrcall`。

**实测（源码调用图）**：GodotJS 的对象 callback 在 `.tools/godotjs-source/bridge/jsb_object_bindings.cpp:349-430` 取 `MethodBind*`，调用 `js_to_gd_var` 构造参数 Variant，直接执行 `method_bind->call(gd_object, argv, argc, error)`，再执行 `gd_var_to_js` 返回转换。该 callback 没有 GodotTSX 的 runtime epoch/generation、invocation lease 或 JS-owned Node attached/detached projection。

**由源码调用图推导**：GodotTSX 的 scalar lane 已经删除了 Variant 参数构造和通用动态分发，但它没有、也不能删除为 stale wrapper/ABA/回收安全提供证明的 admission、lease 和 post-call liveness。因而“走了 scalar fast lane 仍高于 GodotJS”并不等于 scalar 入口没有生效；它反映的是两边比较的是不同的安全与生命周期合同。具体每个步骤的 ns 占比仍未测量，不能从总 ratio 拆分。

## 3. 为什么两条路线不同

| 维度 | GodotJS | GodotTSX |
|---|---|---|
| 方法调用 | 通用 `MethodBind::call` + Variant 转换 | 生成 typed thunk + Host `ptrcall` |
| 对象身份 | ObjectDB/instance binding handle | Runtime pointer map + record/generation + Host binding |
| JS-owned Node | 由 external handle/ObjectDB 生命周期管理 | detached 弱、attached 强，需状态投影 |
| native free | instance-binding callback 立即删 ObjectDB | Host 回调、identity erase、队列/lease/record recycle |
| 线程/ABA | ObjectDB 与环境队列约束 | owner-thread + runtime epoch + generation + invocation lease |
| 包体 | 通用桥接代码较集中 | 生成 bindings、Host ABI、arena 和安全检查更大 |

这不是简单的“GodotTSX 选择了更复杂但更快的同一方案”。GodotTSX 选择的是更显式的跨语言生命周期/identity 契约，换取 typed API、可验证的 stale-wrapper 拒绝和可选的标量 fast lane；它必须支付额外的记录、代际和 Host 边界成本。

## 4. 五个约束维度的判断

### 性能

* **实测**：最新正式 run 的 `method_call` 仍高于 GodotJS，`builtin_vector_method` 则远低于 GodotJS；说明不能把所有方法都视为同一个热路径。
* **由实测和源码推导**：对象创建/释放与 scene churn 的结构差距主要来自 arena/Host/identity/生命周期收敛；标量 `getChildCount` 的差距来自 callback admission、lease 和 Host ptrcall 边界，而不是 Node query。
* **未验证**：删掉哪一个 scalar admission 步骤可以得到多少 ns；在没有新的受控测量前不能承诺追平或超过 GodotJS。

### 包体

当前生成 bindings、Host ABI 和 arena 已是 Windows V8 正式路线的一部分。将更激进的标量入口、更多专用 thunk 设为 PC speed profile 是可行的，但会增加二进制/生成代码；小游戏/WASM 等冻结平台不能继承这个结论，也不能在本阶段构建验收。

### 平台矩阵

当前只有 Windows V8 的源码/机器码/benchmark 证据。不能把 Host ABI、V8 callback 或 weak-handle 行为外推到微信/抖音 WASM、Android V8 或其它平台。

### 维护成本

两个 profile 必须共享同一份 record/generation/identity 验证；不能为每个 thunk 复制一套生命周期逻辑。生成 scalar lane 只允许调用统一的 admission/lease helper，object-bearing lane 继续走统一的 state-convergence helper。

### 正确性

现有 record/generation、owner-thread、Host binding 和 identity map 是安全证明的一部分。删除 Node query、放宽 generation、取消 invocation lease 或改为裸 native pointer 都会破坏 ABA/回收保证，不能为了 benchmark 采用。

## 5. 推荐架构（不是再加一层缓存）

1. **保留** Runtime 外部 pointer map + weak reference 的 identity 方案；不引入第四种 identity cache。
2. **保留** JS-owned Node attached/detached 投影；它是当前回收语义的实现，不把 GodotJS 的强 handle 语义偷偷替换进来。
3. **明确 scalar lane**：只接收无对象参数、无 Node 生命周期副作用、返回固定标量的生成方法。该 lane 允许在一次统一 admission 中完成 callback metadata、receiver validation、class check 和 lease 获取；不要为每个 thunk 发明独立 PIC/缓存。
4. **明确 object/lifecycle lane**：对象参数、可能改变 Node 树归属、返回对象或需要 signal/ref 处理的调用，保留 Host fused state path；其优化目标是减少重复的 Runtime 包装和分配，而不是删除权威 state query。
5. **批量 API** 是跨平台可选的产品层：在 PC speed profile 使用生成的批量标量入口；小包平台只编译兼容节点 API。批量 API 必须以同一个 Host/arena 契约为底座，不能通过绕过 identity 或生命周期来获得速度。

## 6. Amdahl 边界与下一步

当前证据允许的 Amdahl 表述只有：

* `method_call` 的可优化上限不等于整个 1.146198 比值，因为其中还包含 V8 callback、Host ptrcall、Godot 方法本身和计时噪声；必须先对 scalar lane 做步骤计数或单次 boundary trace。
* `object_create_free`/`scene_churn` 中由 arena/Host/identity/生命周期契约引入的步骤不能全部删除；最多只能合并入口、减少重复验证和临时分配。
* `data_pipeline` 的计时体不包含 Node 创建/释放，不能从生命周期差距推导其 Amdahl 上限。

下一步应是**对已实现的统一 scalar admission/lease/raw-ptrcall 边界做离线机器码核验**，不是再改一个具体 API：

1. 用旧 speed COFF 和当前源码确认 scalar helper 的真实机器码与调用层数。
2. 核对新 unfused raw 入口只被 44 个通用默认参数 scalar thunk 消费，generic/object-bearing 路线仍走原 fused-capable 入口。
3. 只在该设计通过后，申请一次新的受控 speed benchmark；没有新 DLL 的正式成绩不能继承。

本文件不宣称已经达到 GodotJS，也不把未验证的 Amdahl 数字写成结论。它的目的，是把 GodotJS 与 GodotTSX 的真实技术分歧固定下来，停止按汇总分数反复猜测。

## 7. 本轮实施边界（2026-09-21）

已在 `v8_typed_bindings.cpp` 中把 Windows V8 的零参数标量 callback admission 收口到 `snapshot_v8_direct_scalar_call_admission`。它只复用并集中已有的 receiver snapshot、trusted direct dispatch、scalar kind、record/代际校验和 class 校验；`V8InvocationLease`、生成 thunk、失败时的 lease validity、post-call Node token refresh 和 V8 返回值转换仍由 callback 保持。

**实测（静态回归）**：`v8-direct-scalar-admission-regression.cjs`、`v8-scalar-carrier-regression.cjs`、`v8-trusted-direct-scalar-regression.cjs` 均通过。

**实测（静态回归契约）**：`v8-invocation-lease-regression.cjs` 的匹配已放宽为同时接受当前 `true, fused_scope.context()` 形态；修正后通过。该调整只修正测试契约与现有 fused-call 拼写的漂移，没有改变 Runtime。

本轮又加入了 `acquire_invocation_lease_after_callback_validation`。它只用于 scalar callback 已经完成同一份 `resolve_record_pointer_after_callback_validation` 证明之后，跳过已经证明过的 pre-CAS 所有权/代际/active 等重复检查；lease 计数 CAS、post-CAS 的 arena/runtime/generation/active/finalization/native-destroyed 检查、失败释放、RAII 析构和 `invocation_lease.valid` 均保留。generic method callback 仍使用原有完整 lease 获取路径。这样删除的是重复检查步骤，不是 ABA、线程或回收保护。

**实测（静态回归）**：`v8-validated-lease-admission-regression.cjs`、`v8-invocation-lease-model-regression.cjs`、`v8-invocation-lease-regression.cjs`、`v8-direct-scalar-admission-regression.cjs`、`v8-scalar-carrier-regression.cjs`、`v8-trusted-direct-scalar-regression.cjs`、`v8-fast-api-method-regression.cjs` 均通过。

## 8. 下一项已落地的 scalar 边界减法设计

**实测（源码核验）**：当前生成产物共有 3,244 个 zero-arg scalar thunk，其中 44 个带默认参数的 thunk（`get_child_count` 属于此类）必须经过 `godottsx_call_engine_typed_raw_ptrcall`。该入口每次先读取 TLS `g_post_call_context`，再判断 enabled/consumed/targets/count/Host fused 函数指针；zero-arg scalar callback 本身没有 `ScopedV8FusedPostCallContext`，并且其 post-call 只做 receiver lease/generation 校验。

**设计成本模型**：为这 44 个通用 scalar thunk 增加 `godottsx_call_engine_typed_raw_ptrcall_unfused`，直接调用同一 Host ABI 的 `call_raw_ptrcall`，删除的是 TLS fused-context 判定和 fused Host 分支，不删除 Host 调用、MethodBind::ptrcall、lease 或 post-call liveness。包体只增加一个 Runtime client 符号和少量生成调用文本；不增加每 API 的缓存/闭包。Windows V8 speed 使用该入口；其它 profile 仍可保留原入口。

**安全证明**：scalar callback 在 thunk 前已完成 receiver token、record/epoch/generation、class、lease admission；它没有 object argument，也没有 fused target 列表。直接 raw ptrcall 不会绕过 Host session/MethodBind 校验。若外层 native 调用重入 JS，unfused 入口还不会错误消费外层 callback 的 fused TLS context；scalar 返回后仍由现有 lease validity 与 receiver refresh 完成 ABA/native-destroyed 证明。线程模型仍是原 owner-thread；没有新增共享状态或回收窗口。

**五维边界**：这是 Windows V8 scalar lane 的通用入口优化，不对对象/生命周期 lane 生效；不会改变 Android、微信、抖音等冻结平台的构建结论。Amdahl 上限只能覆盖该 scalar thunk 的 TLS 分支，不能由总 `method_call` 比值推算。必须在新 DLL 中读取机器码并经另行授权的 Windows V8 run 验证，不能把源码删除步骤写成 ns/op 承诺。

**实测（生成与静态门禁）**：生成器已刷新 native 产物；`v8-scalar-unfused-ptrcall-regression.cjs` 通过，确认 3,244 个 scalar thunk 中 44 个走 unfused raw 入口、scalar lane 不再走 fused raw 入口，且通用路由仍保留原入口。`v8-fused-post-call-host-regression.cjs`、`engine-typed-host-regression.cjs`、`godot-typed-binding-generator-regression.cjs`、`v8-direct-scalar-admission-regression.cjs`、lease 两项回归均通过。

**未验证**：本轮没有构建 DLL、没有读取新机器码、没有重跑 benchmark。因此不能声称该收口改善了 ns/op、包体或与 GodotJS 的相对性能；这些结论必须等待新 DLL 和另行授权的受控 Windows V8 run。

## 9. 2026-09-22 direct-engine-call 正式对照后的确定性边界

**实测（源码与正式产物核验）：** 唯一进入采样的正式 run 为 `windows-v8-direct-route-20260922T-formal2`。speed direct 产物的 `GODOTTSX_DIRECT_GDEXTENSION_CALL` 使生成 scalar thunk 的 `engine_host_available=false`，因此 `Node.get_child_count` 走 `require_validated_receiver_native_ptr` 后直接调用 `Node::get_child_count`；该函数最终仍通过 godot-cpp 的静态 `MethodBind` 与 `object_method_bind_ptrcall` 进入引擎。它没有使用 Object Host 的 `call_raw_ptrcall`，但没有绕过 Runtime receiver admission。

**实测（method_call 调用图）：** direct scalar callback 仍依次执行 wrapper token snapshot、trusted callback-slot/plan snapshot、record epoch/generation/active/native-destroyed 校验、`V8InvocationLease` 的原子增计数、生成 thunk、`invocation_lease_valid` 的调用后校验和 V8 标量返回封装。该零参数路径的 `refresh_v8_typed_node_tokens_after_native_call` 参数数为 0，不执行 `query_binding_state`。因此 `method_call` 的剩余差距不能归因于 Node 状态投影或独立 Object Host query。

**实测（参照调用图）：** GodotJS `_godot_object_method` 对本负载只做 callback data 取 `MethodBind`、`check_internal_state`、`js_to_gd_obj`/ObjectDB `has_object`、零参数 argc 检查、`MethodBind::call` 和 Variant 返回转换；零参数时没有 Variant 参数元素构造。它没有 GodotTSX 的 record generation、callback plan admission 或 invocation lease。

**由实测推导（普通方法的真实成本来源）：** direct 路线只删除了 Object Host client/session 边界和 Host method handle 读取，未删除 GodotTSX 为 stale wrapper、ABA、native-free 与 record recycle 提供的 per-call 证明。`method_call` 仍高于 GodotJS，说明当前主要待审查的不是 `query_binding_state`，而是“callback metadata + record validation + lease + post-call validation”这一整段安全协议与 V8 返回封装的固定成本。该判断是步骤集合的因果边界，不把总比值拆成单步骤纳秒。

**实测（生命周期边界）：** direct scalar route 不触达 `construct_typed_object` 的 arena reservation/Host attach/identity publication，也不触达 `dispose_validated_receiver` 的 native destroy、identity erase、binding detach 和 record recycle。因此 object lifecycle、identity cache hit、scene churn 的失败不能由 direct scalar 路线修复；两者必须分开设计。

## 10. 下一项设计：效果限定的 leaf-scalar lane（未实现）

这不是单 API 特调，也不是第四种 identity cache。生成 metadata 只有在以下条件全部成立时才可选择该 lane：无对象参数、无对象返回、无 Ref/Callable/Variant/容器返回、无 signal/Node 树/脚本回调副作用、引擎方法契约标记为不可重入。其余 scalar 或普通方法继续使用现有安全 lane。

设计上复用同一 record/token/identity 结构，只把安全证明前移到 JS turn 的受控入口：在 owner-thread 且“不可重入”条件成立时，执行一次现有 token/plan/class/record admission；不建立 invocation lease，不做调用后重复 lease validation，直接调用已解析的 native method pointer；若生成元数据不满足不可重入、运行时处于 reload/teardown、或入口发现状态异常，立即回退现有 lane。该方案的收益是删除完整的 lease acquire/release 与 post-call validation 步骤，而不是放宽 generation/ABA 或使用裸指针。

**安全边界：** 该 lane 不能用于 `add_child`、`remove_child`、`free`、对象返回、会触发脚本/信号的调用，也不能跨线程保存 target。若 native 方法可以重入 JS 或触发 native-free，必须回退带 lease 的路径。当前仓库没有足够的引擎效果元数据证明这项资格，故本节只是设计，不是实现或性能承诺。

**五维成本：** 性能收益未验证；包体只增加 speed profile 的共享入口与资格元数据，compact 不启用；Windows V8 之外不成立；维护成本是生成器资格规则、引擎效果清单、回退覆盖和 reentry/native-free 回归；正确性依赖“不可重入”证明而非 benchmark。只有完成资格来源和失败回退夹具后，才有资格考虑下一次单次正式 benchmark。

## 11. 更通用的第一实施候选：JS-turn receiver pin（未实现）

第 10 节的 leaf-scalar lane 需要维护引擎方法“不可重入”资格表，通用性不足。因此第一实施候选改为复用现有 `ScopedV8JsTurn` 与 Node-state journal：同一 owner-thread JS turn 内，第一次通过完整 record admission 的 receiver 进入一个有界 turn-pin 链表；后续同一 token/generation 只做轻量 pinned-record 检查，不重复执行 `V8InvocationLease` 的原子 CAS、完整 post-CAS 字段验证和 lease release。该 pin 在最外层 turn 结束时撤销；record 在 pin 期间禁止 recycle。

**删除的完整步骤：** 只删除同一 JS turn 内重复的 lease acquire/release 与 post-call full validation；保留第一次的 epoch/generation/arena/record/active/native-destroyed 证明、owner-thread 限制、identity map、native-free tombstone 和 record recycle gate。若 turn-pin 容量达到上限、generation 不匹配、跨线程进入、session 正在关闭，立即回退现有 per-call lease 路径。

**安全证明边界：** native-free 通知仍先设置 `native_destroyed` 并进入既有 owner-thread 队列；turn-pin 只阻止 record slot recycle，不阻止 native object 被标记失效。所有需要使用 receiver native pointer 的返回路径仍必须检查 `native_destroyed`；pin 不允许跨 turn、跨 Runtime epoch 或跨线程保存，因此不会制造新的 ABA 身份。最外层 turn 结束后先解除 pin，再按现有 safepoint 顺序 drain native-destroy/GC/Ref 队列。该方案不能直接复用 `node_state_journal_queued` 字段，因为状态 journal 还承担 Node attached 查询和 weak-root 恢复，必须使用独立的 pin bookkeeping。

**通用性：** 适用于普通方法、属性和 scalar callback，不按具体 API 名称选择；对象参数路径仍可同时加入现有 state journal。任何调用后需要 materialize 对象返回或可能 re-enter JS 的路径仍保留 native-destroyed 检查与异常回退。它不改变 JS-owned Node 的 attached/detached 语义，也不改变显式 `free()` 的业务语义。

**五维成本模型（未验证）：** 性能上限是“一个 JS turn 内调用次数越多，重复 lease 成本占比越高”；不能由现有总 ratio 换算收益。包体只增加 speed profile 的独立 intrusive pin 字段和共享 helper，compact 不启用。平台只对 Windows V8 成立；Android、WASM/小游戏冻结平台不构建。维护成本包括嵌套 turn、pin 上限、native-free/GC/Ref/reload/teardown 回归。正确性必须先通过非计时夹具证明：同 turn 重复调用、重入 free、跨线程 native-free、generation recycle、pin 溢出回退和 teardown 清零。该夹具未实现、未验证，不能宣称性能收益。

**当前决定：** 在没有完成上述夹具和源码接线前，不修改 Runtime、不把 `query_binding_state` 从对象路径删除，也不启动下一次 benchmark。该候选比第 10 节的 per-effect 白名单更通用；第 10 节保留为后续可选的更激进 speed 优化，而不是当前第一步。

## 12. 2026-09-22 turn-pin 的非计时闭环

**实测：** 第 11 节候选已接入 Windows V8 speed，并完成 release/test-probes 构建。binding-plan 非计时诊断的直接计数为：10,240 次 JS 调用、3,120 次 zero-arg scalar dispatch、8 次首次 pin、3,124 次同 turn pin 复用、8 次释放、峰值 6、容量回退 0；teardown 后 pin count 为 0。20,000 次 release safety 夹具和 identity/Ref/转换/teardown 断言通过。证据 `.generated-checks/v8-binding-plan/speed/test-probes.json` 的 `formalBenchmark=false`、`timingClaim=null`。

**边界（当时状态）：** 这些计数证明 receiver pin 已被真实调用和复用，不证明任何 ns/op 收益；正式 direct run `windows-v8-direct-route-20260922T-formal2` 的结果保持封存，不能继承到当前 DLL。pin 溢出、跨线程 native-free、generation recycle、嵌套 turn 和 teardown 清零的专门动态夹具在本节写入时仍待补齐；容量回退、recycle gate 与 teardown 的后续闭环见第 13 节，跨线程 native-free、generation recycle、嵌套 turn 仍未验证。

## 13. 2026-09-22 receiver turn-pin 容量回退闭环

**实测（speed test-probes）：** 非计时 fixture 在一个 JS turn 内先 pin 64 个不同 `Node3D` 并 free，再创建 64 个替代对象，最后创建 16 个容量溢出对象并全部释放；总计 144 次零参 scalar 调用。容量为 64 时直接计数为 `acquire=64`、`fallback=80`、`peak=64`、`release=64`；`recordReuseCount` 增量为 16，等于未 pin 的 16 个 overflow record，turn 返回后 pin count 为 0，teardown active record/native-destroy/GC release 均为 0。证据 `.generated-checks/v8-receiver-turn-pin/speed/test-probes.json`（SHA-256 `f72c95d6475db89503d8ff50fb8f796a3f6957505bb3649583ef49f69a074639`），`formalBenchmark=false`、`timingClaim=null`。

**实测（speed release）：** 相同 144-object fixture 退出码 0，释放和 teardown 归零通过；release 没有 probe 字段，因此没有把字段缺失解释为零。证据 `.generated-checks/v8-receiver-turn-pin/speed/release.json`（SHA-256 `16b416e7b71bdd08a9d004142be09f90cdccf45b62dca0e920f79b4b1bfc56be`）。

**由实测推导：** pin 是有界的 turn-local safety optimization，不是新的 identity cache。超过容量仍走旧 lease 路径；turn 结束先释放 pin，record recycle gate 才能继续。该证据闭合了 overflow、fallback、outermost-turn release 和 teardown 四个边界，但没有闭合跨线程 native-free、generation recycle 或嵌套 turn；这些继续标为未验证。正式 benchmark 仍未重跑，旧成绩不可继承。

## 14. 2026-09-22 receiver turn-pin 正式 speed 结果

**实测：** 用户授权的唯一正式 run 为 `windows-v8-canonical-mechanisms-20260922T073302Z-15472`，5 对／10 进程，22 个机制场景与 3 个商业负载完整采样。Runtime SHA-256 为 `53198665d14ae22c1758928eba2ed1e507820f85e72676ed89e404d9a35d82a6`，sourceFingerprint 为 `f4b0f91674eda2dd49d59d4f1fe00d984437deccad1e643082350fd048dc8b53`，共同 Host 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，V8 双方为 `13.6.233.17`。

**实测（直接统计）：** `object_create_free=1.447343`、`object_identity_cache_hit=1.509650`、`method_call=1.284147`、`object_lifecycle=1.278746`、`receiver_method_signature=1.284147`、`signal_callable=1.149033`、`frame_mixed=0.887859`、`scene_churn=1.506928`、`data_pipeline=1.235451`。本轮所有 commercial closure flags 仍为 false。

**实测（环境负向对照）：** 本轮 GodotJS 的 `data_pipeline` 平均绝对耗时约 `927693 ns`，上一正式 run 约 `860321 ns`；本轮采样前可用物理内存约 `2.5–6.2 GiB`，上一轮约 `9.3–13.0 GiB`。因此这轮差异不能唯一归因于 pin；本轮也没有证据证明 pin 带来性能收益。

**结论（由实测推导）：** turn-pin 安全闭环已验证，但正式结果没有追平 GodotJS，且 `method_call` 从上一轮的 `1.213289` 变为 `1.284147`；该跨轮变化受资源环境和源码版本共同影响，不能拆成 pin 的单独成本。后续应先固定资源环境并审查 object/method/data 的真实调用图，再决定是否实施下一项通用减法；不再按单一 ratio 猜测。

证据：`.generated-checks/windows-v8-canonical-commercial/mechanism-runs/windows-v8-canonical-mechanisms-20260922T073302Z-15472/canonical-mechanism-report.json`（SHA-256 `737138a7d1096c72aaf572b3132fe39473a285b0ab94582d505d6829b3193c21`）。

## 15. 2026-09-23 validated turn-pin admission reuse（先设计，未实现）

### 15.1 目标与删除步骤

**实测（当前源码调用图）：** 当前 zero-argument scalar callback 每次先执行
`snapshot_v8_direct_scalar_call_admission`，其中包含
`resolve_record_pointer_after_callback_validation`；随后再执行
`pin_receiver_for_js_turn`。同一 JS turn 内已经存在有效 pin 时，这两次调用会重复读取
record 的 arena／epoch／generation／active／native-destroyed 等字段，并重复做一次 record
shape／地址归属证明。现有 pin 只消除了 lease CAS 与 lease release，没有消除这段 admission
重复工作。

**设计（未实现）：** 增加一个共享的
`resolve_pinned_receiver_after_callback_validation` 入口。scalar admission 先尝试使用当前
turn 已存在的 pin；成功时直接生成同一份 `ValidatedV8TypedReceiver`，不再调用完整
`resolve_record_pointer_after_callback_validation`，也不再次调用 pin admission。若 pin 不存在、
epoch／generation／native-destroyed／shape 检查任一失败，则回退现有完整 admission + pin + lease
路径。该减法不按 API 名称选择，适用于所有已有 zero-arg scalar thunk。

### 15.2 安全证明边界

- 仍从 V8 wrapper internal fields 读取 token，并验证 callback slot／method plan／class。
- 复用入口先验证 record 地址属于当前 arena，再验证 pin 的 arena、runtime epoch、generation、
  active、finalization 和 `native_destroyed`；随后重新检查 registry、owner record 与 namespace／
  engine-object shape，才能填充 `ValidatedV8TypedReceiver`。
- pin 在本 turn 内禁止 record recycle；因此复用入口不引入新的 ABA 身份。native-free 仍以
  原子 tombstone 为准；调用后的 `receiver_turn_pin_valid` 仍保留，不能因本减法删除 post-call
  liveness 证明。
- 任一复用条件不满足都走旧路径；不跨 turn、线程、Runtime epoch 保存指针，不改 identity map、
  Host ABI、GC 或 Node ownership 协议。

### 15.3 五维成本模型与平台边界

- **性能：** 删除的是同 turn 重复的 record 地址／shape admission 和第二次 pin admission；
  具体 ns、Amdahl 上限和是否改善 `method_call` 仍未验证，不能由总 ratio 推算。
- **包体：** 只增加一个 speed 共享 helper、一个 admission 标志和 test-probes 计数；不增加
  per-thunk PIC、identity cache 或每 API 闭包。compact 不编译该路径。
- **平台：** 只在 Windows V8 speed 编译与验证；Android、微信、抖音、iOS、macOS 和其它
  冻结／排除平台不构建、不同步、不验收。
- **维护：** 需要保持 pin 溢出回退、重入／native-free、generation recycle、嵌套 turn、teardown
  以及 compact 排除回归；生成器和 Host ABI 无需改动。
- **正确性：** 复用入口必须先有完整 admission 建立 pin，失败即回退；不能把它升级为跨 turn
  缓存，也不能移除调用后 liveness 检查。

**当前决定：** 先以静态回归和 test-probes 非计时计数证明复用入口确实命中、stale wrapper／
native-free／generation／teardown 仍安全，再构建新的 speed DLL。没有新的正式 benchmark 授权前，
不测时、不宣称性能收益。

## 16. 2026-09-24 identity erase 一次性收口（先设计，未实现）

### 16.1 源码事实与删除步骤

**实测（源码核验）：** `v8_free_direct_typed_godot_object` 的显式销毁路径进入
`destroy_validated_raw_engine_record_on_owner_thread`。对于 JS-owned 对象，Host 的
`destroy` 会同步触发 `accept_engine_object_host_native_free`；该回调已经按
`(record, runtime_id, generation, host_object_key)` 从 Runtime pointer map 撤销 identity。
随后当前代码仍会在 `detach_engine_object_host_binding` 中再次调用
`erase_engine_identity_record`。**2026-09-24 再核对更正：raw destroy 末尾没有第三次
erase；该路径共两次。** 通用 `finalize_record_release_on_owner_thread` 则在成功
detach/ref-release 后还有末尾 erase，Ref 分支还有一次 inactive detach 内的 erase。
这些后续调用只是在 `std::mutex` 下确认“已经没有匹配项”，不会增加新的安全证明。

**设计（未实现）：** 给现有 detach helper 增加可选的 `identity_revoked` 输入/输出，并在每个
owner-thread 收口事务内维护一个局部证明位：Host native-free 回调、成功 detach 或
retained-Ref release 已经完成 identity 撤销后，inactive detach 与末尾 cleanup 不再重复获取 map mutex；若
任何前置步骤没有提供该证明，保留原来的最终 `erase_engine_identity_record`。删除的完整步骤
只是不必要的“成功撤销后的重复 map lookup/lock”，不删除首次撤销、generation／ABA 检查、
Host detach、token tombstone、signal/Ref/GC 收口或 record recycle。

### 16.2 通用性与安全证明

- 规则按“本次事务已取得 identity 撤销证明”选择，不按 `Node3D`、场景名或 benchmark
  特判；覆盖显式 JS-owned free、native-free 已确认的 raw destroy，以及普通 finalization
  中成功 detach/ref-release 的分支。
- `erase_engine_identity_record` 的首次调用仍在原有 mutex 下执行，并继续核对 record、
  host key、runtime id、generation；局部证明位不跨 callback、JS turn、线程或 Runtime
  epoch 保存。ABA 防线仍由 record generation 与 map entry tuple 提供。
- 如果 Host destroy 未确认 native-free、detach/ref-release 失败、或事务进入取消/回滚路径，
  不凭 native_destroyed/binding_active 布尔状态推断撤销完成。raw destroy 的确认缺失分支
  保留自己的显式 erase；失败/取消仍走原有返回/回滚。只有 acquire 读取到本次 direct
  context 的确认（回调先 erase 再 release 发布确认）、成功的 erase-bearing helper 才能
  提供证明。跨线程通知尚未完成 erase 时，未持证明的 detach 仍查表。
- detach 的 active-binding 分支始终保留 Host detach 和 erase；仅 inactive-binding 且
  已有本事务证明时跳过 erase。finalize 未执行任何提供证明的步骤时仍保留末尾 erase。
- 不新增共享缓存、线程、原子状态或回收协议；只传递当前调用栈内的结果。owner-thread
  约束、native-free queue、weak/strong root 和 `try_recycle_record_on_owner_thread` 均不变。

### 16.3 五维成本模型与平台边界

- **性能（未验证）：** 只覆盖显式 free／finalization 的 identity 收口；理论上每次成功
  事务最多删除两次无效 mutex-protected lookup，但不能把该步骤数换算为 ns，也不能从总
  `object_create_free` ratio 推算收益。Amdahl 上限取决于该 workload 中销毁路径的真实占比。
- **包体：** 一个可选输出参数和局部 bool；不增加 per-thunk 代码、identity cache 或生成
  API。另加 test-probes-only 的 erase attempt 计数，在原 mutex 下递增，release 不含
  该字段/计数。预期没有可见包体结构变化，仍须用新旧机器码/产物核对。
- **平台：** 代码语义可在 Windows V8 speed/compact 编译；本轮只构建和验证 Windows V8，
  不同步、不构建、不验收 Android、微信、抖音及其它冻结平台。
- **维护：** 需要覆盖 native-free confirmed、detach success、Ref release、PREDELETE
  cancel、Host failure、teardown 和 generation recycle 的回归；不会改变 Host ABI。
- **正确性：** 这是对已有撤销结果的线性化证明优化，不是放宽 identity map 或裸 pointer
  路径。只有完成静态合同、非计时 release/test-probes 夹具和失败回退检查后，才允许申请
  一次新的正式 speed 对照。

### 16.4 参照实现与产品价值边界

GodotJS 的 `_godot_object_free` 验证 JS receiver 后调用 `Object::callp("free")`，后续
对象管理由其 binding/native free callback 承担；不能据入口短就认定它没有 identity
表或回收成本。本节删除的冗余由 GodotTSX 自身的实际调用链证明，不要求 GodotJS 改路线。
即使参照实现补齐同等能力，GodotTSX 仍保留 typed generated API、跨平台可选 binding
profile、可诊断的 ABA/GC/热重载合同和商业构建 provenance；本减法不改变这些产品价值。

**当前决定：** 先实现一次性 identity revoke 证明并完成非计时回归；不启动正式 benchmark，
不把旧成绩转移到新 DLL，也不宣称已追平 GodotJS。

验证使用既有 binding-plan create-free 的 1,024 个真实 Node，不新增 benchmark：先仅
加入 attempt 计数，要求一次销毁恰好一次 identity erase 查表，旧行为应报告 2,048 次并
失败；实现后应为 1,024 次，实际删除计数及 native-free 删除计数仍各为 1,024。后续复用
真实生命周期、取消销毁、Ref retirement、回收和 teardown 夹具，不以源码字符串测试替代。

## 17. 2026-09-24 identity revoke proof 已实现并完成非计时验收

### 17.1 实际改动与调用图闭合

**实测（源码与构建核验）：** 第 16 节的设计已落到
`native/godottsx_runtime/backends/v8/v8_typed_object_arena.{h,cpp}`。证明位现在沿着
`accept_engine_object_host_native_free` → `destroy_validated_raw_engine_record_on_owner_thread`
→ `detach_engine_object_host_binding` → `try_recycle_record_on_owner_thread` →
`recycle_record_on_owner_thread` 传递；`finalize_record_release_on_owner_thread`、
`rollback_failed_allocation_on_owner_thread` 和 deferred-retire 路径也显式传递同一事务内的
证明。`detach_engine_object_host_binding` 的参数是 input/output：active detach 或 Host
native-free/retained-Ref 成功撤销后置位；inactive 分支只有在没有证明时才再次查表。

**实测（调用图校正）：** create/free 的旧路径不是只有 raw destroy 两次查表；raw destroy
返回后还会进入 recycle，而 recycle 原先再次调用 detach。此前第一次动态诊断在证明没有
传入 recycle 时报告 `identityMapEraseAttemptCount=2048`、实际删除 `1024`；补上传递后，
重复的 inactive detach lookup 消失。这个接线是通过源码调用图和分支计数同时确认的，不是由
benchmark ratio 反推。

### 17.2 非计时动态证据

**实测（Windows V8 speed test-probes binding-plan）：** 既有 1,024 个真实 create/free
事务通过，报告声明 `formalBenchmark=false`、`timingClaim=null`。create-free phase 的
增量为：

- `identityMapEraseAttemptCount=1024`
- `identityMapEraseCount=1024`
- `identityMapNativeFreeEraseCount=1024`
- `identityMapNativeFreeCallbackCount=1024`
- `identityMapDirectProofCount=1024`
- `identityMapDetachInactiveAttemptCount=0`
- `identityMapRawFallbackAttemptCount=0`

这同时证明每次 native-free callback 的首次撤销仍存在、证明确实传到回收收口、未走错误的
raw fallback，且没有通过“直接把 erase 删除掉”伪造计数。test-probes DLL 为
`.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll`，
SHA-256 `e7451bf1bb462a3d5740e3f20b93a9b45c73d9a483b107a624625340b0e3c9c0`；其
`sourceFingerprint` 为 `0dfeadde57c4ffe4b9fc48cc51e400f20d64a7f9f1b4c00a41406dedc4d15739`。
诊断证据 `.generated-checks/v8-binding-plan/speed/test-probes.json` 的 SHA-256 为
`86d208b62541c2dba555f2e924cd0592879afcea1c42af77c0571783c01c56c5`。

**实测（release 非计时语义）：** 同一 binding-plan release 诊断通过，release 不暴露
test-probes 字段；DLL SHA-256 为
`d062fbba36c28375056b6014fc6a5e6f89e5d0275325dda3393769a54f92c73a`，
`sourceFingerprint` 同为 `0dfeadde57c4ffe4b9fc48cc51e400f20d64a7f9f1b4c00a41406dedc4d15739`，
证据 `.generated-checks/v8-binding-plan/speed/release.json` SHA-256 为
`9bf9e1cfe559a710cb689b3a50b7987cee468285ce86c097fc335fdbc289d6c1`。这只证明 release
构建的语义夹具通过，不能把缺少 probe 字段解释成计数为零。

**实测（静态回归）：** `v8-typed-object-arena-regression.cjs`、
`v8-native-primitive-argument-route-regression.cjs`、`v8-js-turn-receiver-pin-regression.cjs`、
`v8-direct-scalar-admission-regression.cjs`、`v8-validated-lease-admission-regression.cjs`、
`node --check tests/helpers/v8-binding-plan-source.cjs` 和 `git diff --check` 均通过。

### 17.3 结论边界与未闭合项

**由实测推导：** explicit free 的一条真实调用链现在只做一次 identity map erase 查表；
删除的是已经被 native-free callback 线性化后、回收阶段重复执行的 mutex/map lookup。证明位
只在当前 owner-thread 事务内流动，不跨线程、JS turn、Runtime epoch 或 generation；首次
erase 的 tuple 校验、Host detach、native-free 队列、generation/ABA、token tombstone 和
recycle gate 都保留。该结论可推广到同样使用该收口 helper 的事务分支，但不能推广到所有
方法调用或所有 GC 状态。

**未验证：** 没有新的正式 benchmark，没有 ns/op、ratio、Amdahl 上限或 GodotJS parity
结论；旧正式成绩不能继承到这些 DLL。包体仅完成构建产物核对，尚未以独立旧 DLL 做机器码
逐函数差分。`run-engine-object-host-arena-validation.cjs` 的 closing/fail-once case 3
仍是历史性的 teardown retry failure（disposed 后 journal flush 被拒绝），这不是本次
identity proof 的通过证据，也没有被本次改动声称修复。Android、微信、抖音及其它冻结平台
没有构建、同步或验收。

**当前决策：** 这项减法已达到“可进入候选性能版本”的非计时准入，但尚未达到性能验收。若
后续重新申请并获得一次正式 Windows V8 speed 对照，必须使用完整新 DLL/provenance 与共同
Host，并把结果作为新 run 独立记录；不得把本节的 1,024 次计数换算成 benchmark 收益。

## 18. 2026-09-24 下一候选：Windows V8 `speed-direct` 路径（先设计，再构建）

### 18.1 先固定已读源码事实

**实测（正式 run 的 provenance 与生成源码）：** 最新正式 run
`windows-v8-canonical-mechanisms-20260924T083530Z-30608` 的构建描述是
`directEngineCalls=false`。因此该 run 不能证明 `speed-direct` 的性能，也不能把它当成
直连路径的失败样本。当前默认 speed 生成 thunk 在
`native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp` 中进入
`godottsx_call_engine_typed_raw_ptrcall_unfused`，随后经过
`godottsx_engine_typed_host_client.cpp` 的 Host 函数指针/opaque handle 调用。

**实测（工程配置）：** `native/godottsx_runtime/SConstruct` 已有显式构建门：只有
`platform=windows`、`runtime_variant=v8`、`binding_profile=speed` 才接受
`direct_engine_calls=yes`，输出变体为 `v8-speed-direct`；生成 thunk 的
`GODOTTSX_DIRECT_GDEXTENSION_CALL` 分支直接取已验证的 native pointer 并调用对应
Godot C++ 方法。它是已有的 PC 可选 profile，不是把 portable/compact 默认路线改成
stock GDExtension，也不是引入运行时开关。

**实测（对照实现）：** GodotJS 的 `_godot_object_method` 仍有
`check_internal_state`、`js_to_gd_obj`/ObjectDB 验证、Variant 参数栈、MethodBind call、
Variant 销毁与返回转换；它没有 GodotTSX 当前的 Node 状态投影回收步骤。这个事实只说明
两条调用图不同，不足以从总 benchmark 数字推断每个步骤的成本。

### 18.2 要删除的完整步骤，以及明确不删除的步骤

**设计目标（未计时验证）：** 对所有生成器已经提供 direct 分支、且在同一进程内直接绑定
Godot 头文件的 eligible thunk，删除下面这一段完整边界：

1. 由生成 thunk 组装 Typed Host raw-ptrcall 参数；
2. `godottsx_call_engine_typed_raw_ptrcall_unfused` 取得 Host client/session；
3. 通过 typed Host ABI 的函数指针和 opaque handle 再回到 Godot 方法。

这不是按 API 名称特调，而是按生成器是否能生成同一签名的 direct C++ 调用统一适用。

下列步骤**保留**：V8 receiver token 的 record/generation 校验、stable callback slot 与 epoch
校验、owner-thread lease/pin、native-free/ABA/recycle gate、JS-owned Node 的 identity
pointer map、返回值 codec、异常边界、热重载失效、Node 所有权与回收协议，以及 direct
分支需要的同一构建 fingerprint。也不绕过 Node 状态投影、Host native-free 回调或回收
收口；直连只替换 engine-call boundary。

### 18.3 五维成本模型与安全证明边界

| 维度 | 可证明结论 | 尚未验证的部分 |
| --- | --- | --- |
| 性能 | 每个 eligible native call 至少少一层 Host client/session/函数指针边界；这是调用图层面的上界候选，不是 ns/op 结果。 | receiver admission、lease、返回转换、对象生命周期仍在；不能承诺 parity。 |
| 包体 | 只作为 PC Windows V8 可选产物；portable/compact 与小游戏路径不增包。 | direct 与默认 speed 的实际 DLL 增量要在隔离构建后读取，不能用源码行数估算。 |
| 平台矩阵 | 本阶段只在 Windows V8 成立；Android、微信、抖音冻结，不构建、不同步、不验收。 | 其它平台是否有等价 in-process ABI 不在本阶段结论内。 |
| 正确性/线程 | 只允许同一 Godot/V8 构建 fingerprint；所有 token/generation/epoch/lease 和 owner-thread 规则继续生效；MethodBind/ptrcall 描述不跨热重载持久化。 | 还需用构建 provenance、非计时语义夹具和生成源码/机器码核对 direct 分支确实被消费。 |
| 维护成本 | 需要维护 Windows V8 头文件/符号/构建 fingerprint 与 Host profile 两套入口；API 生成器必须同时保持两种调用。 | 对 Godot 升级的实际修复量和包体增量尚未实测。 |

**线程/ABA/回收安全（设计约束）：** direct 调用只接受当前 callback admission 产生的
validated record；在调用前 pin/lease，在调用后按既有 owner-thread 收口。native-free
仍先线性化 identity revoke，再向回收传递 proof；generation/epoch 不因跳过 Host ABI
而消失。因此没有把裸指针缓存跨 turn 或跨线程，也没有引入第四种 identity cache。

**Amdahl 上限（由调用图推导，非 benchmark）：** 若某场景总耗时中只有比例 `p` 落在
上述 Host boundary，且该段理想化为零，整体加速上限是 `1/(1-p)`；由于 `p` 尚未由独立
计数器测得，本节不填数字。生命周期、V8 转换和 Godot 工作本身不受该上限影响。

**参照实现补齐后的剩余产品价值：** 即使 GodotJS 未来也提供等价 in-process fast path，
GodotTSX 仍保留 TS/JS API 生成、Windows/portable profile 选择、生命周期/ABA/GC 诊断、
热重载失效协议与可审计的构建/provenance；不能把“有 direct path”单独包装成永久性能承诺。

### 18.4 执行决定

**决定：** 先构建隔离的 Windows V8 `speed-direct` 候选并完成 provenance、生成源码、
非计时语义和 DLL 大小核对；本步骤不启动正式 benchmark，也不修改默认 speed、portable
或任何冻结平台。只有候选在这些准入项均通过后，才有理由申请一次单独、可复现的正式
Windows V8 对照。历史的 `windows-v8-direct-route-20260922T-formal2` 只能证明该 profile
曾经构建并运行过，不能继承为本候选的性能证据。

## 19. 2026-09-24 调用图审查结论：`direct_required_object_thunk` 在 native-plan V8 路径不可达

### 19.1 确定性根因（源码交叉核对）

**实测（源码调用图）：** `Node.add_child`、`Node.remove_child` 和同一签名族的方法在
`godot_typed_bindings_shard_000.cpp` 中同时拥有
`direct_required_object_thunk` 与 `GODOTTSX_GENERATED_NATIVE_METHOD_SPEC(...)`。但是
`v8_callback_for_generated_method()` 的顺序是：

1. zero-arg scalar 才选择 `v8_direct_typed_zero_arg_scalar_method_call`；
2. 只要 `native_spec` 存在，就选择 `generated_v8_native_method_callback()`；
3. 只有没有 native spec 的方法才落到 `v8_direct_typed_method_call()`。

`generated_v8_native_method_callback()` 的模板实现随后调用
`godottsx_invoke_prepared_native_method()`；`godottsx_native_method_kernel.cpp:404–424`
只有一个 engine 调用出口 `godottsx_call_engine_typed_raw_ptrcall()`，没有读取
`direct_required_object_thunk`。因此 direct object thunk 虽被生成、被存进
`V8DirectTypedMethodData`，对带 native plan 的 V8 方法却从未进入调用图。这个结论由
分支源码和生成元数据直接得到，不由 benchmark 汇总数倒推。

**实测（COFF 交叉核对）：** direct 与默认对象文件都包含
`jsb_typed_direct_required_object_call_Node_add_child`；direct 对象的函数体有
`Node::add_child` 重定位而没有 Host raw-ptrcall 重定位。但最新正式 run 的
`directEngineCalls=false`，而且当前 V8 native callback 选择如上，所以这些 direct 符号
不能被当成“正式 run 已使用”。

### 19.2 本轮修复的完整步骤与通用性

**设计（Windows V8 `speed-direct` בלבד）：** 对编译时
`GODOTTSX_DIRECT_GDEXTENSION_CALL` 开启、且方法具有 generated
`direct_required_object_thunk` 的 V8 方法，先尝试“required object 参数直连”分支；只有
该分支不适用（参数不是对象、可选参数数量不等于 required count、或 thunk 明确拒绝）才
回退现有 native-plan/Host 路径。这样 `addChild(child)`、`removeChild(child)` 的常见
最小参数调用会删除：V8 native-signature frame/Host 参数准备、
`godottsx_invoke_prepared_native_method` 和 Typed Host raw-ptrcall 边界；receiver/argument
token、class/generation、owner-thread、post-call Node 投影和回收协议全部保留。

这是按生成器的签名族能力适用，不按 `Node` 或方法名白名单；默认 speed（无 direct 宏）、
compact、portable 和冻结平台不改变调用图。

### 19.3 安全、成本与上限

**线程/ABA/回收：** 直连只使用当前 callback admission 的 receiver/argument token，仍经
`resolve_v8_direct_object_tokens()` 的 arena/range/epoch/generation/class 校验；native
调用前不保存跨 turn 裸指针，调用后复用现有 `refresh_v8_typed_node_tokens_after_native_call`
并进入同一 owner-thread 回收收口。native-free 的 identity revoke proof、lease/回收 gate
不改。若 direct thunk 返回 false，保持原 generic fallback；若 token 在 admission 后失效，
按既有 `JSB_OBJECT_DISPOSED` 终止，不执行 native。

**五维成本：** 性能收益只覆盖 eligible required-object 调用；包体只增加/改变可选 PC
Windows V8 direct 产物，portable/小游戏不增；平台成立范围仍只有 Windows V8；维护成本
增加一条 callback 选择和一项计数器/回归合同，但不复制 API 实现；正确性依赖同一 Godot
构建 fingerprint。Amdahl 上限仍是该类调用占总时间比例 `p_obj` 时的 `1/(1-p_obj)`，
`p_obj` 尚未由计时或独立成本计数器测得，本节不填数字。

**验收证据：** 增加非计时 `v8DirectRequiredObjectDispatchCount`，在 binding-plan 中
执行一次真实 `addChild/removeChild` 往返；direct profile 必须计数为 2 且同一阶段
`v8NativeHostPtrcallCount` 不增加，默认 speed 必须保持 direct-object 计数为 0 并保留
Host 调用。这样能证明调用图真的切换，而不是只看到 COFF 中存在函数。

### 19.4 实施结果：调用图修复已闭合，性能尚未重新验收

**实测（源码与静态回归）：** 已在 `v8_callback_for_generated_method()` 的 direct
profile 分支把带 `direct_required_object_thunk` 的 native-plan 方法导入外层 direct
callback；外层 callback 先执行有界的 required-Object token admission，再调用生成的
direct thunk，形状不匹配时回到原 native-plan/Host 路径。新增的
`try_v8_direct_required_object_method()` 不保存跨 turn 的裸指针，也没有改变默认 speed、
compact、portable 或冻结平台的编译门。以下非计时回归均通过：

* `v8-method-plan-regression.cjs`：generated method 15,678、instance method 15,554、
  receiver class 944、dispatch slot 152,676；
* `v8-native-slot-kernel-regression.cjs`：13/13 破坏变异拒绝；zero-Object post-call
  4/4；Node-state projection 5/5；
* `v8-generated-direct-object-method-regression.cjs`、
  `v8-node-state-projection-regression.cjs`、binding-plan fixture syntax check：通过。

**实测（Windows V8 direct 构建）：** 使用同一源码分别构建了隔离的 release 与
test-probes 产物，构建命令实际带有 `/DGODOTTSX_DIRECT_GDEXTENSION_CALL=1`：

| 产物 | DLL SHA-256 | 大小 | sourceFingerprint | inputFingerprint |
| --- | --- | ---: | --- | --- |
| `v8-speed-direct` release | `578dd8d43d96dd607bcac8a229c163f43223c0529a0f47e9640fb0208ed8ae0f` | 60,525,568 B | `4545d087701a09657a9b63418cc4cc1fd2a32d239708c8d40940ed004f57e850` | `82482f9afd42ffa0814d0103ba6a4c732609d0a1d95ced428e6301c49feffdba` |
| `v8-speed-direct` test-probes | `01e55b4a5a592d871785a7c06e419cde32ac5dbce291d1d770d4e8016fe4447a` | 60,981,760 B | `4545d087701a09657a9b63418cc4cc1fd2a32d239708c8d40940ed004f57e850` | `e0c0646080a970beaf07669d5be9c385239cda7c1f33ba6c0b1275b486ffa641` |

同一构建中默认 `speed` 产物的文件大小为 70,016,000 B、SHA-256 为
`d062fbba36c28375056b6014fc6a5e6f89e5d0275325dda3393769a54f92c73a`；这只是不同编译
profile 的产物事实，不能把大小差额当成运行时性能收益，也不能据此推断各步骤成本。

**实测（非计时 binding-plan）：** 证据文件
`.generated-checks/v8-binding-plan/speed/direct-engine-calls/test-probes.json`
（SHA-256 `28662e60c6b6fa78bd6adb84fc9bfa9b3eb14cb7c9c47443f7b21b850d68d5e8`）中，
direct-object 阶段真实执行 `addChild/removeChild` 各一次，计数增量为：

```text
v8DirectRequiredObjectDispatchCount: 1 -> 3  (delta 2)
v8NativeHostPtrcallCount:           112 -> 112 (delta 0)
engineTypedHost.callSuccessCount:   112 -> 112 (delta 0)
bindingPlanDispatchCount:           161 -> 163 (delta 2)
```

同一证据中的 10,240 次 binding-plan 语义、identity、回收与 teardown 检查全部通过；
报告明确标记 `formalBenchmark=false`、`timingClaim=null`。这组计数证明该调用图在
direct profile 中已经实际可达，并且该阶段没有经过 Host ptrcall；它不证明 ns/op，也不
证明与 GodotJS 持平。

**实测（release safety）：** 使用 release direct DLL 的 safety 诊断通过，证据文件为
`.generated-checks/v8-call-safety/speed/direct-engine-calls/release.json`（SHA-256
`aedab51116b78c9254df47e29e826497fcf1ed0281398a7c14d121344c8fa0a1`）。该诊断完成
20,000 次 JS 调用、256 次 safety health callback，以及 teardown/restart；报告同样标记
`formalBenchmark=false`、`timingClaim=null`。

**边界（未验证）：** 本轮没有重新执行正式 benchmark，因此没有新的 ns/op、ratio、
GodotJS 对照或 Amdahl 实测值。最近正式 run
`windows-v8-canonical-mechanisms-20260924T083530Z-30608` 使用
`directEngineCalls=false`，其中 object_create_free=1.5003、node_parent_destroy=1.2708、
method_call=1.1355、data_pipeline=1.1811；这些数字不能继承给本次 direct DLL。当前诊断
Host 文件 SHA-256 为 `fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，
也不能未经核对当作该正式 run 的旧 Host（旧正式 run 记录的是另一 SHA）。本轮未构建、
未同步、未验收 Android、微信、抖音或其它冻结平台。

**结论（实测/推导分开）：** 已确认并修复的是一个确定的调用图错误：生成了 direct
thunk 并不等于会被调用，原 native-plan 注册优先级把它截到了 Host callback；现在
Windows V8 `speed-direct` 的 required-Object 路由已通过计数和 release safety 闭合。由
此可推导 direct profile 删除了 Host raw-ptrcall 边界，但“性能达到或超过 GodotJS”仍是
未验证命题；下一项有意义的验收是对这个隔离 direct DLL 做一次同合同、同 Host、同机器
亲和性与同 workload 的正式 Windows V8 对照测试，而不是继续凭汇总数字改代码。

## 19.5 2026-09-24 第二个确定性差异：生成的 direct constructor 原先未进入 V8 构造路径

### 19.5.1 对照源码事实：不是“抄 GodotJS”，而是补回已经生成却未消费的能力

**实测（GodotJS 源码）：** GodotJS 的 TS/JS 原生类构造器在
`.tools/godotjs-source/bridge/jsb_transpiler.h` 与 `weaver/jsb_script.cpp` 直接执行
`ClassDB::instantiate(original_name)`，随后由 `Environment::bind_godot_object` 建立 JS
对象绑定。它没有经过 GodotTSX 的 Engine Object Host `construct_attached` ABI。

**实测（GodotTSX 生成物与注册路径）：** GodotTSX 的生成头
`native/godottsx_runtime/generated/godot_typed_bindings.h` 已定义
`GodotTSXGeneratedDirectConstructor`；生成 shard 也已经为 `Node3D`、`GraphEdit`、
`Node`、`RefCounted` 等可构造类生成 `jsb_typed_direct_construct_*`，函数体是
`memnew(...)`。但是此前 `register_v8_generated_class_constructor()` 只传入类名，
`V8TypedConstructorData` 没有保存 `info.direct_constructor`；运行时因此始终走：

```text
V8 constructor callback
  -> construct_typed_object
  -> reserve arena record
  -> Host::construct_attached
       -> Host::construct
            -> ClassDB::instantiate
       -> RefCounted::init_ref
       -> Host::attach
  -> publish identity / wrapper
```

这不是由 benchmark 差值猜出来的，而是“生成字段存在、注册时丢弃、构造函数唯一调用点
只调用 Host”三处源码交叉核对得到的确定性不可达路径。

### 19.5.2 修复范围与删除的完整步骤

**设计/实施（Windows V8 `speed-direct` only）：** 构造注册现在保存生成的
`direct_constructor`。在 `GODOTTSX_DIRECT_GDEXTENSION_CALL` 下，如果该指针存在，
`construct_typed_object()` 直接调用生成 thunk，然后把返回的 `Object*` 交给既有
`allocate_in_valid_context(..., GENERATED_FRESH_CONSTRUCTOR)`。该分配函数继续负责：

1. arena record 分配与 generation；
2. `RefCounted::init_ref()` 与 ownership 判定；
3. Engine Object Host `attach` 及 binding state；
4. Runtime pointer identity map 发布；
5. JS wrapper/token、GC、native-free、ABA/recycle 和失败回滚。

因此只删除了 `Host::construct_attached` 内部的“函数指针/opaque session → Host::construct
→ 再回到 ClassDB::instantiate”这一完整构造边界；没有复制 Host 的 attach/回收协议，
也没有添加第二份 identity cache。为覆盖 record-page 分配失败，构造前先确保 arena 有
可用 record；生成 thunk 返回非空而后续 attach/identity 失败时，沿现有
`rollback_failed_allocation_on_owner_thread()` 进入 `abort_constructed`，不会把新对象
泄漏到引擎。

默认 speed（无 direct 宏）、compact、portable 与冻结平台仍走原来的
`construct_attached`；direct constructor 不是运行时猜测或按类名白名单，而是生成器提供
的统一能力门。

### 19.5.3 五维成本模型与安全边界

| 维度 | 已能证明的结论 | 尚未验证的部分 |
| --- | --- | --- |
| 性能 | 每个 eligible 构造少一次 Host `construct_attached`/`construct` 边界；对象创建的 V8 wrapper、attach、identity 与 free 仍存在。 | 不能从调用次数换算 ns/op；`object_create_free`、`node_parent_destroy` 的总收益必须用新 DLL 正式测量。 |
| 包体 | 仅改变可选 Windows V8 `speed-direct`；portable/小游戏产物不消费该分支。 | 当前两 profile 的 DLL 大小受编译宏和其它脏树改动共同影响，不能把大小差额归因给构造分支。 |
| 平台矩阵 | 只在 Windows V8 direct 编译门成立；Android、微信、抖音没有构建或验收。 | 其它平台是否能安全使用同一生成 thunk不在本阶段范围。 |
| 正确性/线程 | 仍要求 owner thread、同一 Host session、同一 Godot/V8 fingerprint；record generation、identity tuple、RefCounted 与 abort rollback 不变。 | 复杂引擎类的构造副作用/外部持有引用仍需正式合同覆盖；当前非计时夹具覆盖 Node3D 与 safety 代表路径。 |
| 维护成本 | 只维护一个新增字段、一个 direct 分支和一个计数/回归合同；生成器不需另写 API 实现。 | Godot 升级后生成 constructor 签名与类可构造性仍需由现有生成/静态回归检查。 |

**线程/ABA/回收证明（由源码和回归共同支持）：** 生成 thunk 只在当前 V8 owner
thread 的构造 callback 内调用；返回指针立即进入当前 arena record，不跨 JS turn、线程或
generation 保存。Host attach 仍通过 session 产生 binding callback，identity map 仍以
runtime/generation/object key 发布；失败先调用 Host abort，成功后的 free 仍走原 native-free
回调与 recycle gate。因此该改动没有引入裸指针缓存、无锁 ObjectDB 或第四种 identity
缓存。

**Amdahl 上限（由调用图推导，非 benchmark）：** 若某场景总耗时中构造边界占比为
`p_ctor`，并把这一个 Host construct 边界理想化为零，整体上限为 `1/(1-p_ctor)`；
`p_ctor` 尚未由独立计时器测得，本节不填写数字。`free()`、wrapper、attach、identity
与 Godot 构造本体不受该上限影响。

**参照实现补齐后的产品价值：** 即使 GodotJS 保持其直接 `ClassDB::instantiate` 路径，
GodotTSX 仍提供生成式完整 TS/JS API、可选 PC direct/portable profile、跨热重载的
generation/ABA/GC 生命周期协议、可审计 provenance 与非计时分发诊断；本修复本身不被
包装为永久性能领先承诺。

### 19.5.4 非计时验收证据

**实测（静态与构建）：** 以下回归通过：

* `v8-method-plan-regression.cjs`：generated method 15,678、instance method 15,554、
  receiver class 944、dispatch slot 152,676；
* `v8-generated-direct-object-method-regression.cjs`：生成 constructor 字段、注册传递、
  `GENERATED_FRESH_CONSTRUCTOR` 分支均存在；
* `v8-typed-object-arena-regression.cjs`、`v8-method-boundary-regression.cjs`、
  `v8-js-turn-receiver-pin-regression.cjs`、`v8-node-state-projection-regression.cjs`：通过；
* `v8-native-slot-kernel-regression.cjs`：13/13 破坏变异拒绝，非计时；
* `git diff --check`：通过。

**实测（隔离 Windows V8 构建）：** 当前源码构建的 direct artifacts 为：

| 产物 | DLL SHA-256 | 大小 | sourceFingerprint | inputFingerprint |
| --- | --- | ---: | --- | --- |
| `v8-speed-direct` release | `6882e18633dc92b87122c7ff32e641e5025d1eadc648550bd7f1588c09c3c512` | 60,526,080 B | `522351a59e40e9946e09ff664e3e0b5439d76f15b77d27aa9b944dc6a5ce5458` | `578465833daadc00c19dd174983bc6f8239c8fabec0547d3265615e078243dd4` |
| `v8-speed-direct` test-probes | `055e516a87e4c4c2e5d3bfe233ea8d0b3134985fb86bb7f4a99019aa743b6c4f` | 60,981,248 B | `522351a59e40e9946e09ff664e3e0b5439d76f15b77d27aa9b944dc6a5ce5458` | `94c6f4ed2d722aa09f670f2a80d6b3eed07be4cef7d9018ace2825a2aff62ca8` |

**实测（binding-plan，明确无计时）：** 证据文件
`.generated-checks/v8-binding-plan/speed/direct-engine-calls/test-probes.json`
（SHA-256 `61ce49790f4278f17e5b8b2cca1c2904b52847172b15a6c775cb686e2db91673`）中：

* `direct-object` 阶段的 `new Node3D()` 两次使
  `v8DirectConstructorDispatchCount` 增加 2，且该阶段语义、identity 与显式 free 成功；
* `create-free` 的 1,024 次 `new Node3D(); free()` 使 direct constructor 计数增加 **1,024**；
* 同一 `create-free` 阶段 `engineTypedHost.callSuccessCount` 增量为 **0**，
  `activeRecordCount` 增量为 **0**；完整报告的 teardown 中
  `activeRecordCount=0`、`engineObjectHostLiveBindingCount=0`、`identityMapEntryCount=0`；
* 报告明确 `formalBenchmark=false`、`timingClaim=null`，因此这些是路由/生命周期证据，
  不是性能样本。

**实测（release safety）：** 使用 release direct DLL 的
`.generated-checks/v8-call-safety/speed/direct-engine-calls/release.json`
（SHA-256 `1794070208bd4e3f5ab44010b593e65f7032fb5e3ea764f9949af6e158b938f9`）完成
20,000 次 JS 调用、256 次 safety callback、Ref/Node 失效、重入与 teardown/restart；
报告 `ok=true`，并明确不含计时/不含 test-probes 分发计数器。

### 19.5.5 结论与下一步

**实测结论：** 第二个确定性调用图问题已经修复并闭合：Windows V8 `speed-direct` 的
生成 constructor thunk 现在真正被 V8 构造路径消费，且 1,024 次创建/释放、identity、
Host binding 和 release safety 均通过。默认 speed/compact 与冻结平台没有被此分支修改。

**未验证结论：** 本轮没有重新执行正式 benchmark；因此没有新的 ns/op、ratio、GodotJS
对照或 Amdahl 实测值。最近正式 run
`windows-v8-canonical-mechanisms-20260924T083530Z-30608` 使用
`directEngineCalls=false`，不能继承给当前 DLL。下一步若要回答“是否达到 GodotJS”，只需
在获得单独授权后，以当前 release direct DLL、同一 Host/机器亲和性/工作负载执行一轮新
正式 Windows V8 对照；在此之前继续改代码会重新回到无证据特调，不应把本节计数当作性能
结论。

## 19.6 2026-09-28 第三个确定性差异：单标量参数 direct thunk 已生成但普通回调不可达

### 19.6.1 调用图事实

**实测（生成器与运行时源码）：** 生成器的
`collectV8FastSingleScalarArgVoidMethods()` 为非静态、非变参、恰好一个必填
`bool/int/float` 参数、`void` 返回的方法生成 `jsb_typed_direct_*_arg_void_call_*`，并
生成 V8 Fast API `CFunction`。但 `v8_fast_api_enabled()` 固定返回 `false`，这些 CFunction
不会安装。原普通回调只选择零参数标量和 required-Object 两族 direct callback，单标量方法
随后进入 `v8_direct_typed_method_call()`、`dispatch_v8_native_method_plan()`，最终调用
`godottsx_call_engine_typed_raw_ptrcall`。生成函数存在、生成表有记录、普通调用却跨 Host
的三处源码证据形成了确定的不可达路径；这不是由 benchmark 汇总数字反推。

### 19.6.2 修复与删除的完整步骤

**设计/实施（仅 Windows V8 `speed-direct`）：** 新增生成的单标量描述表和普通 callback
适配器。注册时把 `bool/int/float` thunk 保存到每个 `V8DirectTypedMethodData`；回调只在
`GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_DIRECT_GDEXTENSION_CALL` 下被选中，并且只接受
恰好一个参数。

命中后删除的完整步骤是：

```text
V8 argument descriptor/compatibility frame
  -> GodotTSX native value storage
  -> native-slot plan admission
  -> Engine Object Host raw ptrcall
  -> Host return/error carrier
```

回调保留既有 primitive 快照（布尔、safe-integer/BigInt、浮点）、trusted callback slot、
receiver generation/ABA 校验、turn pin 或 `V8InvocationLease`、生成 thunk、调用后 token
refresh 和错误回退。类型或 arity 不匹配回到原普通回调，因此既有类型错误和 getter 观察
顺序保持不变。Fast API helper 没有被普通 callback 复用，因为它不能抛 JS 异常、不能持有
callback-local lease，也没有调用后状态收敛。

### 19.6.3 五维成本模型与安全边界

| 维度 | 已证明 | 尚未验证 |
| --- | --- | --- |
| 性能 | 每个 eligible 单标量调用少一次 compatibility/native-slot/Host raw ptrcall 边界；direct thunk 本体、wrapper、post-call liveness 仍存在。 | ns/op、整体场景收益、与 GodotJS 的差距必须用新的正式 run 测量。 |
| 包体 | 当前 `v8-speed-direct` release 为 60,624,384 B；前一直接产物 60,526,080 B，观察到 +98,304 B。test-probes 为 61,082,624 B；前一直接 probes 60,981,248 B，观察到 +101,376 B。 | 该差额对应当前整棵源码输入，不把全部差额宣称为单表唯一成本；compact/非 direct 不消费此分支。 |
| 平台矩阵 | 只有 Windows V8 direct 宏选择该 callback。 | Android、微信、抖音未构建、未同步、未验收；本轮不扩展到它们。 |
| 维护成本 | 生成器只维护一套 descriptor/lookup；运行时只有一个通用 callback 和一个 probe counter，不按接口加白名单。 | Godot API 变更后仍需重新生成并运行静态/非计时合同。 |
| 正确性 | 既有 turn pin/lease、generation、identity map、post-call refresh 和 generic fallback 均保留；release safety 通过。 | 没有正式性能样本，不能声称性能收益已兑现。 |

**线程、ABA、回收证明（实测 + 源码）：** direct thunk 只在 V8 owner-thread callback 内
调用；receiver 在 callback slot 验证后由 pin 或 lease 保护，调用期间不依赖裸 `Object*`
跨 turn；generation 复核阻止记录复用，调用完成后沿原
`refresh_v8_typed_node_tokens_after_native_call` 收敛 Node 状态。对象 free、identity erase、
GC 和 teardown 仍走原 arena/recycle gate，没有新增 ObjectDB 读取、无锁缓存或第四种
identity cache。

**Amdahl 上限（由调用图推导，非计时）：** 若某场景总耗时中这类单标量调用及其被删除
边界占比为 `p_scalar_host`，把该边界理想化为零的上限是 `1/(1-p_scalar_host)`；
`p_scalar_host` 尚未由独立计时器测得，本节不填写百分比。构造、复杂值、容器、属性、信号
和 free 不受这个上限直接影响。

**参照实现补齐后的产品价值：** 即使 GodotJS 保持其 `MethodBind::call`/Variant 路径，
GodotTSX 仍保留生成式 TS/JS API、可选 PC direct/portable profile、统一 identity/GC/ABA
生命周期协议、热重载诊断和可审计 provenance；本修复只消除一条已生成却不可达的通用路径，
不构成永久领先承诺。

### 19.6.4 非计时验收证据

**实测（静态）：** 新增的
`tests/v8-generated-direct-scalar-argument-regression.cjs` 与既有
`v8-fast-api-method-regression.cjs`、`v8-native-primitive-argument-route-regression.cjs`、
`v8-method-plan-regression.cjs` 均通过。静态检查确认 descriptor 由生成器产生、注册时
保存、callback 具备类型不匹配回退、lease/ABA/post-call refresh，且没有调用 Fast API-only
helper。

**实测（Windows V8 speed-direct test-probes，明确无计时）：** 构建 DLL SHA
`2042d98118d04cc47597f0a2df0a72d667817a14ab8154a5a743af1fde81c453`，input SHA
`64ff6761e2fad74fbaead975bdaf35b1f4697d37827af5f70ce0789debe05965`。证据文件
`.generated-checks/v8-binding-plan/speed/direct-engine-calls/test-probes.json`，SHA
`d56986a6971baaec64a2402330f3b6af09f5ab0d0abb561b1fba37577bfac408`；文件标记
`formalBenchmark=false`、`timingClaim=null`。`ordinary` 阶段 1,024 轮、8,192 JS 调用
增量为：`v8DirectZeroArgScalarDispatchCount=3,072`、
`v8DirectSingleScalarArgVoidDispatchCount=1,024`、`v8NativeFullCallbackCount=4,096`、
`v8NativeHostPtrcallCount=4,096`、`nativeSlotDispatchCount=4,096`、
`nativeSlotArgumentStorageCount=2,048`、`generatedMethodDispatchCount=8,192`。
同一报告的 create-free 回到原活动集，identity erase/native-free/teardown 通过，完整
binding-plan `ok=true`。

**实测（默认 Windows V8 speed，non-direct 对照）：** 默认 speed test-probes 构建和
同一 binding-plan 通过。DLL SHA 为
`26d3a72f4b0230226ee224e0d1ae5ba6fc73e82c0d0e5990c69dfc52b82f06e7`，证据
`.generated-checks/v8-binding-plan/speed/test-probes.json` SHA 为
`9b69098a68aa357993434129c5e92d35a28f7f879b2f40309a6e6a7082d321db`。同样 8,192 次
ordinary 调用中，zero-arg 生成 wrapper 为 3,072 次，新增单标量 direct route 为 0 次，
generic native callback/native-slot 为 5,120 次，Host success 为 8,192 次；说明默认
profile 未选择新增 direct callback，原 zero-arg wrapper 内部仍调用 Host。helper 曾把
“生成 wrapper 数”和“绕过 Host 数”混作一个量，造成 non-direct 计数断言失败；已按两条
源码路线分开期望公式。只修正 helper 后 direct/non-direct 两组均通过，未改 Runtime
迎合计数。

**实测（Windows V8 speed-direct release safety）：** release DLL SHA
`58a557540d6c9eef3435d851a7fe53ed7f1293fe7948fc95e7edf63a241d9d3b`，安全证据
`.generated-checks/v8-call-safety/speed/direct-engine-calls/release.json`，SHA
`8d017a4b9553c370b1504a67c216a3832879dc4e45dce31ca3171376a1d89252`。20,000 次安全调用、
256 次回调、失效对象、重入、teardown/restart 均 `ok=true`；release 没有 test-probes
计数器，缺少字段不能解释为零次调用。

**未验证边界：** 最新正式 run `windows-v8-canonical-mechanisms-20260924T083530Z-30608`
的 `directEngineCalls=false`，不消费本节 direct callback；本轮没有重跑正式 benchmark，
因此没有新的 ns/op、ratio、GodotJS 对照或 Amdahl 实测值。

### 19.6.5 结论

**实测结论：** 第三个确定性调用图问题已修复并闭合：单标量参数生成 thunk 在 Windows V8
`speed-direct` 普通回调中实际可达，普通阶段每轮少一次 Host raw ptrcall/slot 参数存储，
语义、生命周期、ABA、回收和 release safety 均通过。默认 speed、compact 与冻结平台没有
选择该 direct callback。

**由实测推导：** 这次改动消除了一个通用 Host 边界，具备获得 direct profile 性能收益的
必要条件；它不能单独推出与 GodotJS 持平。要回答性能目标，必须用当前 direct release DLL
取得一轮新的、同合同的正式 Windows V8 对照结果。

## 19.7 2026-09-28 `data_pipeline` 的真实调用图：容器记录协议与 GodotJS primitive wrapper 的路线差异

### 19.7.1 先固定计时体，避免把其它场景或汇总比值混进来

**实测（workload 源码）：** `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs`
的 `runCommercialDataPipeline()` 计时体只做四组操作，且所有容器与 `GraphEdit` 的创建在
prepare 阶段、释放在 cleanup 阶段：

1. 256 次 Array 的 `clear/push/get/set/get`；
2. 256 次 Dictionary 的 `set/get/set/get/erase`；
3. 128 次 `GraphEdit.connections = typedSource`、再次读取
   `GraphEdit.connections`、读取 TypedArray 的 `length/size()`；GodotTSX 版本在每次
   读取后显式调用 `typed.dispose()`；
4. 128 次 PackedArray 的 `clear/push/get/set/get`，codec 分布为 byte/string/vector3/color。

因此，`data_pipeline` 计时体没有 `Node` 创建、`Node.free()` 或 `Node` 的普通方法调用。
不能把 `object_create_free` 或 `node_parent_destroy` 的汇总差额分摊给本场景，也不能用本
场景差额反推 Node 生命周期协议的成本。

### 19.7.2 GodotTSX 的实际路径

**实测（源码调用图）：** GodotTSX 的 native Variant 容器回调位于
`native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp`。以 Array 为例：

```text
V8 callback
  -> callback_state(args.Data()) / callback_registry()
  -> require_typed_receiver() 或 speed 下的 require_mutating_receiver()
  -> record 的类型、generation、runtime/registry 与 disposed 状态校验
  -> VariantInternal::get_array(&record->value)
  -> Godot Array clear/push/get/set 或 Variant 转换
  -> 标量直接转 V8，容器结果重新 make_v8_native_variant_wrapper()
```

`array_get_callback`、`array_set_callback`、`array_push_callback`、`array_clear_callback`、
`get_callback`、`set_callback`、`push_callback`、`clear_callback` 和 `erase_callback` 都
经过该记录/回调槽校验；speed 的 `require_mutating_receiver()` 只优化 receiver 形状选择，
源码明确保留后续 lifetime 检查，形状本身不是生命周期证明。

`GraphEdit.connections` 的生成 accessor 位于
`native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp`：

* getter 调用 `GraphEdit::get_connection_list()`，把 `TypedArray<Dictionary>` 变成
  `Variant`；
* setter 先把 `Variant` 解码为 `TypedArray<Dictionary>`，再调用
  `GraphEdit::set_connections()`；
* direct 宏下 accessor 直接走生成的 native C++ accessor，非 direct 下才解析
  `GodotTSXEngineTypedMethodHandleV1` 并调用 Engine Typed Host；
* V8 属性 wrapper
  `v8_direct_typed_property_get_function()` / `v8_direct_typed_property_set_function()`
  对 native Variant 属性直接调用 accessor，再用 `make_v8_native_variant_value()` 生成
  JS 容器 wrapper；这条路径没有调用 Node 的 `query_binding_state` 或 Node post-call
  refresh。

### 19.7.3 GodotJS 的对应路径

**实测（GodotJS 源码）：** GodotJS 的 primitive 容器方法在
`.tools/godotjs-source/bridge/jsb_primitive_bindings_reflect.cpp`：

```text
_instance_method()
  -> info.This() 的 V8 internal field 直接取 Variant*
  -> call_builtin_function()
  -> 栈上分配 Variant args/argv
  -> TypeConvert::js_to_gd_var()
  -> FBuiltinMethodInfo::builtin_func(self, argv, ...)
  -> TypeConvert::gd_var_to_js()
```

`gd_var_to_js()` 对 Array/Dictionary/PackedArray 创建 Godot primitive class instance，
由 `Environment::alloc_variant()` 与 `bind_valuetype()` 管理；方法 callback 没有 GodotTSX
的 native Variant record、callback slot、generation/dispose 校验链。

GodotJS 的 `GraphEdit.connections` 属性位于
`.tools/godotjs-source/bridge/jsb_object_bindings.cpp` 的
`_godot_object_get2()` / `_godot_object_set2()`：先 `env->check_internal_state()`，再把
receiver 转成 Godot `Object*`，构造 property index/value `Variant`，调用 getter/setter
的 `Callable`，最后用 `TypeConvert::gd_var_to_js()` 转回 JS。该源码路径没有 GodotTSX
独有的 `query_binding_state`；它也没有在每个属性访问后做 Node 状态投影。

### 19.7.4 已能确定的路线差异与不能越界的结论

| 结论 | 证据等级 | 含义 |
| --- | --- | --- |
| `data_pipeline` 计时体不含 Node create/free | 实测（workload 源码） | 本场景不能用 Node 生命周期改动解释全部差额。 |
| GodotTSX 容器每次 callback 都经过 record/slot/generation/lifetime 路径 | 实测（GodotTSX 源码） | 这是通用正确性协议的固定步骤，不是单 API 特调。 |
| GodotJS primitive wrapper 通过 `Variant*` internal field 进入 builtin callback | 实测（GodotJS 源码） | 两者在容器入口的结构确实不同；不能把 GodotJS 的内部指针直接复制到 GodotTSX 而不改变回收协议。 |
| GodotTSX 读取 `GraphEdit.connections` 后显式 `dispose()` | 实测（workload/API 适配源码） | 这是一项额外的 JS-visible 生命周期动作；它与 GodotJS 的 Environment/GC wrapper 不是同一合同。 |
| record 校验与 wrapper dispose 是 `data_pipeline` 的固定额外步骤 | 由实测调用图推导 | 说明了确定的开销来源类别，但没有独立计时器，不能声称它们各自占了某个 ns 或 18.11%。 |
| “只要改成 GodotJS 的 Variant* internal field 就能追平” | 未验证假设，且不应直接采用 | 会改变 cross-container alias、显式 dispose、GC、teardown、ABA 与热重载语义；当前证据不足以证明净收益。 |

### 19.7.5 五维成本模型与安全边界

* **性能（由调用图推导）：** GodotTSX 的记录/槽校验、Variant wrapper 创建和显式
  `dispose()` 是可定位的固定步骤；GodotJS 的直接 `Variant*` 与 Environment wrapper
  路径较短。它们解释“为什么实现路线不同”，但不等于已测得的比例。
* **包体（未验证）：** 任何 turn-local record pin 或容器 wrapper 重用方案都会改变
  Runtime 代码与可选 direct 产物大小；当前没有为此新增方案，也没有可归因的包体数据。
* **平台矩阵（实测边界）：** 本节只审查 Windows V8 的现有实现与仓内 GodotJS 对照
  源码；Android、微信、抖音未构建、未同步、未验收，因此不能把任何替代方案宣称为
  四平台通用。
* **维护成本（由调用图推导）：** 复制 GodotJS 的裸 `Variant*` 入口会要求同时重写
  wrapper 所有权、显式 dispose、GC finalizer、cross-container 返回值和 teardown，
  不是一个局部 callback 优化；保留现有记录协议的维护面更小。
* **正确性/线程/ABA/回收（实测现状）：** 现有 GodotTSX 记录校验、generation、registry
  一致性和 dispose 路径仍是 object identity、热重载和跨 turn 回收的安全边界。没有证据
  表明可以删除它们而保持相同语义；本节没有改动这些协议。

### 19.7.6 为什么本轮不实施“容器缓存”或“直接抄 GodotJS”

**由实测调用图推导：** 这两种做法都不是当前证据支持的修复：

1. 现有对象 identity 的三重锁定只允许 Runtime 外部 pointer map + 弱引用；为容器
   record 再加稳定缓存会引入被明确否决的第四种缓存/稳定 record 变体。
2. `typed.dispose()` 说明 wrapper 的显式失效是 API 合同的一部分；把同一 record 在多个
   wrapper/turn 间复用，必须先证明 alias、dispose 顺序、GC finalizer、teardown 和
   generation recycle 的完整状态机。
3. GodotJS 的 `Variant*` internal field 依赖其 Environment allocator 和 GC 管理；直接
   移植该入口会把引擎状态/裸指针所有权重新引入 GodotTSX，而不是删除一个可独立证明的
   完整步骤。

因此本节只记录真实路线差异，不提交未经独立生命周期证明的缓存或裸指针改造，也不修改
benchmark 合同来规避显式 dispose。

### 19.7.7 当前结论与下一测量门

**实测结论：** 已经可以确定 `data_pipeline` 与 GodotJS 的性能差异来自两条不同的容器/属性
绑定路线：GodotJS 直接从 primitive wrapper 的 `Variant*` 进入 builtin/Callable；GodotTSX
先经过通用 native Variant record/slot/lifetime 协议，再访问 Godot 容器或生成 accessor。
本场景没有 Node post-call `query_binding_state`，所以不能继续把该 Node 生命周期步骤当作
本场景根因。

**未验证结论：** 目前没有独立计时证据可以把 record 校验、wrapper 创建、显式 dispose、
Variant 转换或 Godot C++ 容器本体分别量化，也没有证据证明某一种缓存能在四个平台与所有
GC/热重载语义下安全成立；不要从正式 run 的 1.1811 汇总比值推导其中任一步的百分比。

**下一步（需新的正式测试授权后）：** 使用当前已通过非计时合同的 Windows V8 `speed-direct`
release DLL，保持同一 `data_pipeline` workload 与 GodotJS 对照，新增只读的分阶段计数/边界
证据（不改 workload 语义、不移除 `dispose()`），再决定是否值得为容器协议设计一个独立的、
可证明安全的优化。没有这组新证据前，不继续做容器缓存、裸指针重用或“两边代码强行统一”。

## 19.8 2026-09-28 `method_call` 与 `signal_callback`：一条是 Host/生命周期复核，一条是 Callable 回调

### 19.8.1 `method_call` 的确定性差异

**实测（计时体）：** 两个 runner 的 `runMethodCall()` 都只循环调用同一个已连接的
`Node3D.get_child_count()`/`getChildCount()`，每轮 100,000 次；没有创建、释放或信号
连接动作混入计时体。

**实测（GodotTSX 生成路由）：**
`native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp` 的
`jsb_typed_direct_zero_arg_int_call_Node_get_child_count()` 提供零参数整数 direct thunk。
Windows V8 speed 普通 callback 由
`v8_direct_typed_zero_arg_scalar_method_call()` 接收：

```text
V8 callback
  -> callback slot / receiver generation 校验
  -> pin 或 invocation lease
  -> generated zero-arg scalar thunk
       direct profile: Node::get_child_count()
       non-direct profile: Engine Typed Host raw ptrcall
  -> note generated/method-plan dispatch
  -> zero-object completion: receiver generation/lease re-check only
  -> V8 Number
```

这里必须区分“调用后安全复核”和“Node 状态查询”：当前
`refresh_v8_typed_node_tokens_after_native_call()` 的
`GODOTTSX_NATIVE_CALL_SPEED && argument_count == 0` 分支只复核 receiver 的
generation/lease/record 是否仍有效，并明确注释“不是 ownership transition”，不会调用
`refresh_js_owned_node_state()` 或 Engine Host `query_binding_state`。18.21 减掉的是零 token
路径的重复参数载体与状态投影；因此 `method_call` 不能再归因于每次调用都做 Node 状态查询。

**实测（GodotJS 路由）：**
`.tools/godotjs-source/bridge/jsb_object_bindings.cpp` 的
`_godot_object_method()` 直接把 `info.This()` 转成 `Object*`，栈上构造 `Variant` 参数，
调用 `MethodBind::call()`，再把返回值转回 V8。该源码路径没有 GodotTSX 的
`refresh_v8_typed_node_tokens_after_native_call()`，也没有 Object Host `query_binding_state`
步骤。

**结论标签：**

* **实测：** 两条实现确实执行了不同的完整步骤；GodotTSX 的 receiver callback
  slot/record/lifetime 复核是 `method_call` 路径中的固定步骤，GodotJS 源码没有对应步骤。
* **实测修正：** 对当前零对象参数路径，固定步骤是 callback slot/record generation/lease
  复核，不是 Node 状态投影或 `query_binding_state`。
* **由实测推导：** 在 non-direct speed 中，Host raw ptrcall 属于 GodotTSX 的额外边界；
  在 direct speed 中该 Host 边界消失，但 slot/record/lease 复核仍在，因此 direct 仍不能
  被描述为“与 GodotJS 调用图完全相同”。
* **未验证：** 没有独立计时证据可把 Host ptrcall、slot/lease 校验分别换算成 ns；不能从
  `method_call` 的总 ratio 反推出任何一个子步骤的百分比。

### 19.8.2 `signal_callback` 的确定性差异

**实测（计时体）：** 两个 runner 的 `runSignalCallback()` 每轮发出 10,000 次
`tree_exited`。`is_connected()` 查询与首次连接发生在该函数前段，但回调触发的主体是
Godot signal emission；回调函数只把 `signalCallbackInvocationCount` 加一。

**实测（发射入口）：** GodotTSX 生成表把 `Object.emit_signal(StringName, ...)` 选择为
`dispatch_v8_generated_fixed_vararg_string_name_int_method()`；单一 `StringName` 参数命中
`jsb_typed_direct_fixed_vararg_string_name_int_call_Object_emit_signal()`，直接执行
`Object::emit_signal()` 并返回整数错误码。该专用入口不走普通 argument Variant frame，
也不做 Node post-call refresh。

GodotJS 的 `emit_signal()` 走 `_godot_object_method()` 的通用 MethodBind 路径，需把
JS 字符串转换成 `Variant/StringName`，调用 MethodBind，再把返回值转回 JS。两者的
“发射入口”结构因此不同，但不是同一条容器路线。

**实测（回调入口）：** GodotTSX 信号连接使用
`V8JsFunctionCallable::call()`；在同一 isolate/context 下，它创建 callback-local
`HandleScope`，把参数转成 V8 值，调用 JS Function，并在带 signal owner 时丢弃返回值。
回调状态仍检查 owner thread、registry、`callable_valid` 和 signal owner 生命周期。

GodotJS 信号使用 `JSCallable::call()` → `Environment::call_function()` → `_call()`；
源码每次回调都会执行 Environment 状态检查、isolate/context scope、function-bank 索引
校验、Variant→V8 参数转换、`TryCatch`、Function::Call，再尝试把 JS 返回值转回 Variant。
因此 GodotJS 没有 GodotTSX 的 callable state/owner 原子校验，但有自己的 Environment 与
返回值转换步骤；GodotTSX 对 signal owner 明确跳过无用的返回值转换。

另一个可以由源码直接确认、但尚未量化的差异是参数载体：GodotTSX 的
`V8JsFunctionCallable::invoke_function()` 每次都声明固定容量的
`std::array<v8::Local<v8::Value>, GODOTTSX_TYPED_MAX_ARGS>`，即使本场景回调没有参数；
GodotJS 的 `_call()` 按 `p_argcount` 用 `jsb_stackalloc`，零参数时不遍历或填充参数数组。
这是一个通用 callback 路线差异，不等于已经测得的成本；编译器是否消除固定数组的部分
初始化仍属未验证。

**结论标签：**

* **实测：** 信号发射和回调两端都存在真实路线差异，不能把 `signal_callback` 简化成
  “GodotTSX 多了一次 Node query”；发射入口反而是 GodotTSX 的专用 direct route。
* **由实测推导：** 该场景的可优化边界应优先看 `V8JsFunctionCallable::call()` 的通用
  callable 状态/owner 检查与 Godot signal dispatch 的交互，而不是再改 Node post-call
  refresh；后者不在 `emit_signal` 专用入口中。
* **未验证：** 现有正式 run 没有按 signal callback 的每次调用拆分 native/V8 子计时，且
  release GC 计数为 null；不能声称某一个 state check 或 `TryCatch` 单独造成全部 ratio。

### 19.8.3 本节对架构决策的影响

1. `method_call` 的确定性差异目前是：non-direct 仍经过 Engine Typed Host raw ptrcall，
   direct 版本则经过 GodotTSX 自己的 callback slot/record generation/lease 复核；当前
   零对象参数分支没有 `query_binding_state`。因此不能再用“按方法副作用分类、跳过 Node
   refresh”作为未经证实的修复方向；18.21 已经把零对象路径的状态投影减掉。
2. `signal_callback` 已有专用 `emit_signal` 入口，不能把其余差距继续归因于 Host raw
   ptrcall；下一步若获得正式测试授权，应做隔离的 callback-only 计数/非计时诊断，保留
   `V8JsFunctionCallable` 的 owner/ABA/reentry 语义，不引入裸 JS function 指针缓存。
3. 这两条结论与 19.7 一致：先按源码边界拆分完整步骤，再决定是否有通用、可证明、可跨
   profile 的减法；在没有分阶段证据前，不做第三次单接口特调。

### 19.9、`directEngineCalls` 的实际分流（非计时）

**实测：** 当前 source fingerprint 下，binding-plan test-probes 的 direct 与 non-direct
报告都执行了同一 `ordinary` phase（8,192 次 JS 调用，其中 zero-arg scalar 3,072 次、
single-scalar-arg/void 1,024 次），且 `formalBenchmark=false`、`timingClaim=null`。direct
报告的 ordinary phase `engineTypedHost.callSuccessCount` 增量为 `4,096`，non-direct 为
`8,192`；direct 报告的 `v8DirectSingleScalarArgVoidDispatchCount` 增量为 `1,024`，
non-direct 为 0；两者的 `v8DirectZeroArgScalarDispatchCount` 增量均为 `3,072`。独立的
direct-object phase 另覆盖 required-object，不混入 ordinary 增量。由此可见，
zero-arg 生成回调在两种配置都存在，但只有 direct profile 的 generated thunk 把
`engine_host_available` 编译为 false，真正落到 C++ 直接调用。

**实测（源码）：** generic/native-slot 入口 `godottsx_invoke_prepared_native_method()` 无条件
调用 Engine Typed Host `call_raw_ptrcall`；它只服务于 direct profile 未覆盖的 generic 形状。
因此 direct profile 的 4,096 次 Host call 是剩余 generic 路线；ordinary phase 比
non-direct 确实少执行 4,096 次 Host call。
这也解释了为什么最新正式报告的 `directEngineCalls=false` 不能用于评价 direct 候选；必须把
开关作为构建输入重新取得独立正式样本。

**边界：** 以上是源码和非计时计数的路线证明，不是性能收益证明。当前不把 4,096 次 Host
调用减少换算成 ns/op，也不把 test-probes DLL 字节差异当作 release 包体结论。下一步只需在
同一 workload、同一宿主和同一统计合同下评价 direct profile；未取得新的正式授权前，不启动
计时或补样。binding-plan direct/non-direct 报告 SHA-256 分别为
`6d2d4469d1f0105f8d2fe0a3d998bd3a46a3bb126175b4933947812c1773165f`、
`9b69098a68aa357993434129c5e92d35a28f7f879b2f40309a6e6a7082d321db`；node-only 诊断报告
分别为 `2763cc5f0bf79e087ad6e36a102896b00a4fca0868a2383fcce9c75e6c9ef7bc`、
`6e95450c93b49d22f9827d73db3c5d7a9db1294c5ad33b68e58dbac61c359739`。

**源码限定（更正）：** `GraphEdit.connections` 的 native Variant getter/setter 与容器 callback
本来就走 generated/native-wrapper 路线，所以 `directEngineCalls` 不会把它改成普通 method
callback；但生成的 native Variant getter/setter 内部同样受 `GODOTTSX_DIRECT_GDEXTENSION_CALL`
控制，direct profile 会跳过 Engine Typed Host，直接取已验证 receiver 对应的 native object 并调用
`get_connection_list`／`set_connections`。因此它对 `method_call`、构造／销毁、带 Node method
的 `scene_churn` 以及 `data_pipeline` 的 GraphEdit property 子路径都有待测影响；容器自身的
clear/push/get/set/erase callback 仍是另一条 generated/native-wrapper 路径，不能凭 method Host
计数推算其收益。

### 19.10、direct release 产物的非计时准入

**实测：** 当前 `windows-release-v8-speed-direct` release DLL（SHA-256
`58a557540d6c9eef3435d851a7fe53ed7f1293fe7948fc95e7edf63a241d9d3b`）使用同一
source fingerprint `0eb87639ddacd4e0f440af674a0da1e7f23f2b51ce1d5abba9453e0ee7c59f86`，运行
`mode=safety` 与 `mode=binding-plan` 均退出码 0，失败列表为空。安全回归覆盖 20,000 次
标量调用及生命周期／重入／转换负向用例；binding-plan 覆盖 10,240 次调用、27 个字符串输入
case、identity、Ref、容器和 teardown 语义，`timingCollected=false`。报告 SHA-256 分别为
`.generated-checks/v8-call-safety/speed/direct-engine-calls/release.json` 的
`7acccbcd47d1b94fa79494c48f915ea32aa7644cded4039876baaa88807dc741`，以及
`.generated-checks/v8-binding-plan/speed/direct-engine-calls/release.json` 的
`095329244beccfbb2486bd21092045ac925646da4a21090a967317827b72495b`。

**边界：** release 诊断明确写入 `formalBenchmark=false`、`timingClaim=null`；它证明 direct
构建的调用语义和清理协议可用，不能证明 ns/op、GodotJS 比值或包体收益。`mode=node` 的计数器
诊断仍要求 test-probes，这是工具的保护条件，不能把 release 缺少计数器解释成零调用。

### 19.11、data_pipeline 的容器校验差异（源码核验）

**实测（源码）：** GodotJS 的 builtin 容器实例方法先用 `TypeConvert::is_variant()` 做
`InternalFieldCount` 检查，再从一个 internal field 取 `Variant*`；`call_builtin_function()`
随后按方法元数据准备 `Variant` 参数、调用 builtin 函数并把返回值转换回 V8。对象属性则由
`_godot_object_get2/_set2` 做 `Environment::check_internal_state`、`js_to_gd_obj`、
`MethodBind::call` 和 `gd_var_to_js/js_to_gd_var`。

**实测（源码）：** GodotTSX 的 Array/Dictionary/PackedArray callback 先从 callback data 取得
wrapper state，再经 `require_v8_native_variant_callback` 检查 record 指针、registry、runtime
id、active 和 expected type；speed 的变更操作还经过 `require_mutating_receiver` 的 shape
选择和 trusted callback 校验。容器读出的非标量值走 `public_variant_value()`；若仍是容器，
会分配新的 native Variant record、安装 weak lifetime，并返回新的 wrapper。GraphEdit getter
同样把 `TypedArray<Dictionary>` 封装为 native Variant wrapper，脚本每次显式 `dispose()`。

**由源码推导：** 这是 `data_pipeline` 中可以确认的公共步骤差异：GodotJS 的容器访问依赖
internal-field 指针和 Environment 的对象表；GodotTSX 保留显式 dispose、arena ownership、
runtime/active/ABA 检查和 weak lifetime。不能删除这些检查来追求 GodotJS 的裸指针路径；任何
可行优化必须复用现有 record/weak lifetime，不新增稳定 record 或第四种 identity cache。当前
canonical 合同每轮执行 256 次 Array、256 次 Dictionary、128 次 GraphEdit property round-trip
和 128 次 PackedArray mutation，共 600 轮；这说明 wrapper/record 检查是通用高频路径，但源码
仍不能单独证明其中某一步主导 1.181111 的正式比值。

### 19.12、data_pipeline 差距的可证边界与下一条工程路线

**实测（既有正式样本的反向对照）：** 三次已经封存的 non-direct Windows V8 正式 run 中，
同一 slot 的 GodotTSX `data_pipeline` 绝对耗时范围分别为：

| run | 5 个 slot 的范围（ns/600-round） | `wrapperAllocationCount` | `typedObjectWrapperAllocationCount` | `generatedMethodDispatchCount` / `generatedPropertyDispatchCount` |
| --- | ---: | ---: | ---: | ---: |
| `20260911T140528Z-9508` | 1,014,509–1,031,677 | 7,897,761 | 2,849,966 | 64,119,452 / 42,720,007 |
| `20260914T031930Z-54876` | 1,197,958–1,404,129 | 7,897,761 | 2,849,966 | 64,119,452 / 42,720,007 |
| `20260924T083530Z-30608` | 948,404–1,059,176 | 7,897,762 | 2,849,966 | 64,119,452 / 42,720,007 |

**实测结论：** 计数几何完全相同（最新轮只有一个与场景无关的 native record 计数增量），
但绝对耗时在三轮之间大幅移动；未改的 GodotJS 也在相同轮次移动。因此，不能把
`20260914` 相对 `20260911` 的变慢归因于 18.21/18.22，也不能把 `20260924` 的改善归因于
某一个生命周期补丁。计数证明了执行规模和主要物化步骤未变；它不提供 CPU 降频、分页或 GC
各自的 ns 占比，故不把环境因素写成唯一根因。

**实测（源码计数）：** 每个 `data_pipeline` round 的 JS→native callback 转换至少为
`256×5` 个 Array 操作、`256×5` 个 Dictionary 操作、`128×4` 个 GraphEdit property
往返步骤和 `128×5` 个 PackedArray 操作，即 3,712 个 callback/property 步骤；600 round
为 2,227,200 个步骤。`directEngineCalls` 只改变 GraphEdit 生成 getter/setter 的 Host
调用体，覆盖其中 256 个步骤（6.90%，按步骤数计算）；容器 callback 的 record/weak-lifetime
路径、`typed.length` 和 `typed.dispose()` 不受该开关删除。这个比例是源码计数，不是时间比例。

**由源码推导的工程结论：** 目前差距的确定性来源不是“误加了一次 Node post-call query”，
而是两套 builtin-container ownership 方案不同：GodotJS 用 `VariantAllocator` 分配一个由
V8 weak deleter 回收的 `Variant*`，调用时只做 internal-field 形状检查和指针解引用；GodotTSX
用 arena record + runtime/active/type/ABA 证明 + weak lifetime token + 显式 `dispose()`。后者
能证明 stale wrapper、reload、GC、跨 runtime 和 teardown 合同，代价是每次 callback 的检查与
record/lifetime 管理。删掉这些证明不是通用优化，而是改语义。

**决定（不再候选摇摆）：** 兼容节点／容器 API 保留现有安全路径；不复制 GodotJS 的裸
`Variant*`，不引入稳定 record 变体，不为 `data_pipeline` 做单场景特调。高吞吐场景唯一值得
继续实现的是可选的批量标量／容器操作层：一次 V8 调用提交带 runtime、slot、generation、kind
和长度边界的二进制 operation buffer，native 侧先全量 validate，再在 owner thread 两阶段
commit，返回标量结果 buffer；无法编码的对象／嵌套容器回退兼容 API。它复用现有 web ABI v2
的 batch record/两阶段提交思想，不改变 identity map 或 wrapper 生命周期。

**成本模型（设计先行，尚未实现／尚未测时）：** 该批量层删除的是每个元素一次 V8 callback、
一次 JS 参数解码和一次 wrapper admission，而不是删除 record 的 ABA/回收证明；批次入口仍做
一次 runtime/epoch 校验，操作句柄仍做 generation/kind 校验。单线程 owner-thread 执行、批次内
禁止回调 JS，故不存在批次内重入；ABA 由入口快照加逐操作 generation 校验，回收由现有 arena
lease 在 commit 结束后统一释放。Windows V8 speed 可编译该层；移动／无 JIT 平台只暴露兼容
API，不增加必选包体。新增协议、codec、错误映射和跨端测试的维护成本是确定的；release DLL
字节增量、四平台实际收益和 Amdahl 百分比尚未验证，不能提前写成性能承诺。

**下一步边界：** 先写并审查 batch operation 的 ABI/TS 设计与失败矩阵，再做静态／非计时
正确性夹具；没有新的正式授权，不运行 timing，不把上述 6.90% 或历史 ratio 换算成收益。

### 19.13、2026-09-28 directEngineCalls 正式 A/B 结果

**实测（正式执行）：** 在获得单次明确授权后，仅将 canonical runner 切换为
`--binding-profile=speed --direct-engine-calls`，共同宿主、V8 版本、workload、5 对独立进程、
20 轮采样和统计合同不变。run 为
`windows-v8-canonical-mechanisms-20260928T064120Z-14564`；direct release Runtime SHA-256 为
`58a557540d6c9eef3435d851a7fe53ed7f1293fe7948fc95e7edf63a241d9d3b`，共同宿主 SHA-256 为
`fc365b61eb0cc4b8db3b2d18f1fee2243ee455610361ae7235660bc152733435`，双方 V8 均为
`13.6.233.17`。10 个正式进程全部通过 smoke validation，无补样；report SHA-256 为
`306f4eb6ddf30285edb0f5330a0272e7046f2538c1a7f975d730d7add948fd2f`，input SHA-256 为
`d1c310d25c5405c116202fc90c17bebf60c9551a141c332a1f69f3ce62705e13`。

**实测（关键结果）：** direct profile 的几何均值 ratio 为：
`object_create_free=1.530269`、`object_return_first_materialization=1.064749`、
`object_identity_cache_hit=1.046867`、`object_explicit_free=1.417114`、
`node_parent_destroy=1.441953`、`method_call=1.160564`、`property_get_set=1.137812`、
`vector3_write=1.056658`、`signal_callback=1.116077`、`frame_mixed=1.018274`、
`scene_churn=1.731150`、`data_pipeline=1.179329`。容器独立场景仍保持优势：
Array `0.599897`、Dictionary `0.784583`，PackedArray 族 `0.560991–0.820592`。
canonical 闭合仍为 false；object lifecycle、receiver method、property、signal、
frame_mixed、scene_churn、data_pipeline 和 long-session 仍有 blocker。

**实测（路径证据）：** direct release 的五个 GodotTSX sample 中
`engineTypedHostCallSuccessCount=0`，而 `generatedMethodDispatchCount=64,119,452`、
`generatedPropertyDispatchCount=42,720,007`、`wrapperAllocationCount=7,897,762` 和
`typedObjectWrapperAllocationCount=2,849,966` 完全一致。这证明 direct profile 确实去掉了
计数器可观测的 Engine Typed Host call；但 `method_call=1.160564`、
`object_create_free=1.530269` 和 `scene_churn=1.731150` 仍未接近 GodotJS。

**由实测推导：** Engine Typed Host 不是当前主要瓶颈。去掉 Host ptrcall 后，普通方法和对象
生命周期仍慢，说明剩余成本在 receiver/record/generation/lease、对象参数转换、identity
materialization、销毁与回收协议等公共路径；不能再继续围绕 Host 开关猜测，也不能把 direct
profile 当作 GodotJS 路线的替代实现。`data_pipeline=1.179329` 基本未变，符合此前源码计数：
direct 只覆盖 GraphEdit getter/setter 的一小部分，不改变容器 callback admission。

**结论：** 不需要重新做一套 GodotJS Runtime。当前 A/B 已证明“只复制 GodotJS 的 Host/方法
入口”不是解决方案；下一步应停止 direct 开关特调，转向对象生命周期公共 admission／回收链和
可选 batch API 的实现设计。该结论来自本次正式实测，不是旧 ratio 推导。

### 19.14、2026-09-28 源码闭合：directEngineCalls 不是 GodotJS 的引擎内直调

**实测（正式结果）：** `windows-v8-canonical-mechanisms-20260928T064120Z-14564` 的五个
GodotTSX 进程中 `engineTypedHostCallSuccessCount` 均为 `0`，但
`object_create_free=1.530269`、`object_explicit_free=1.417114`、
`node_parent_destroy=1.441953`、`method_call=1.160564`、`scene_churn=1.731150`。
因此“计数器为零”只证明自建 Engine Typed Host 的方法调用函数没有被调用；它没有证明
引擎 ABI、GDExtension ptrcall、Object Host 的 attach/destroy 或 wrapper 生命周期成本为零。

**实测（GodotJS 源码）：** GodotJS 的 JS 原生对象构造在
`.tools/godotjs-source/bridge/jsb_transpiler.h:348-352` 调用
`ClassDB::instantiate(original_name)`，随后在
`.tools/godotjs-source/bridge/jsb_environment.cpp:812-901` 通过
`bind_godot_object/bind_pointer` 把真实 Engine `Object*` 写入 V8 internal fields，并登记
`ObjectDB` handle／V8 weak 或 external reference。普通方法在
`.tools/godotjs-source/bridge/jsb_object_bindings.cpp:344-423` 执行
`js_to_gd_obj`、栈上 `Variant` 参数、`MethodBind::call` 和返回值转换；`free` 在
`:268-286` 通过同一真实 `Object*` 调用 `free`。

**实测（GodotTSX 源码）：** direct Node3D 构造函数
`native/godottsx_runtime/generated/godot_typed_bindings_shard_005.cpp:17618` 是
`memnew(Node3D)`。这里的 `Node3D` 是 godot-cpp wrapper，不是 GodotJS 使用的 Engine
`Object*`；`.tools/godot-cpp/src/classes/wrapped.cpp:76-104` 会先分配 wrapper，调用
`classdb_construct_object2`，再安装 godot-cpp 的 instance binding，并执行 postinitialize。
随后仍进入 `v8_typed_object_arena.cpp:3791` 的 `construct_typed_object` 和
`:717-930` 的 `allocate_in_valid_context`，包括 record 字段重置、Ref/ownership 处理、
`attach_engine_object_host_binding`、identity map 发布和 lifetime guard，最后由
`v8_typed_bindings.cpp:10507-10584` 写 V8 token 并安装 weak watch。

**实测（GodotTSX 方法入口）：** direct required-object thunk
`native/godottsx_runtime/generated/godot_typed_bindings_shard_000.cpp:10558-10621`
调用的是 `target->add_child(node, ...)`；`.tools/godot-cpp/gen/src/classes/node.cpp:80-87`
又通过 `_call_native_mb_no_ret` 进入 GDExtension `object_method_bind_ptrcall`。同理，
`get_child_count` 的 direct scalar thunk（同文件约 `11019`）调用 godot-cpp `Node` wrapper，
不是 GodotJS 的引擎内 `MethodBind::call`。direct `free` 也没有移除 Object Host：
`v8_typed_bindings.cpp:6335` → `dispose_validated_receiver` →
`v8_typed_object_arena.cpp:5077-5207` → `engine_object_host->destroy`，之后还要完成
native-free 确认、detach、identity erase、token 清除和 record recycle。

**实测（计数器语义）：** `native/godottsx_runtime/core/godottsx_engine_typed_host_client.cpp`
的 `g_call_success_count` 只在 `call_*`／`call_raw_ptrcall` 客户端函数中递增；它不统计
Object Host 的 `construct_attached/attach/destroy/detach`，也不统计 godot-cpp 内部的
GDExtension `object_method_bind_ptrcall`。所以 19.13 中“Engine Typed Host 不是当前主要
瓶颈”的措辞过宽，本节将其更正为：“direct profile 去掉了一个自建 Typed Host 方法调用
入口，但没有复现 GodotJS 的引擎内 Object/MethodBind 路线；该开关本身不能证明瓶颈已被
隔离。”

**由源码推导的根因：** 当前两边是不同的运行时边界：

| 路线 | JS wrapper 持有的对象 | 普通方法 | 构造／销毁 | 额外生命周期层 |
| --- | --- | --- | --- | --- |
| GodotJS | Engine `Object*` | `MethodBind::call` | `ClassDB::instantiate`／`Object::free` | Environment `ObjectDB` + V8 handle |
| GodotTSX direct | godot-cpp wrapper + `_owner` Engine ptr | wrapper → GDExtension `ptrcall`（部分 scalar／object thunk） | `memnew(wrapper)` + arena + Object Host | arena record、generation、identity、Host binding、weak token |
| GodotTSX Host-first | 目标是 Engine ptr；wrapper 仅冷回退 | Engine Typed Host `MethodBind::ptrcall` | Object Host `construct_attached`／`destroy` | 同一安全 arena，不新增 identity |

这解释了为什么“只把 Engine Typed Host 换成 generated direct thunk”没有追平：它移除的
是自建 ABI 函数表，不是 GodotJS 的引擎边界；在对象／scalar 专用路径上反而选择了
godot-cpp wrapper。这个结论是源码已证 + 正式结果交叉验证，不是由总 ratio 猜出的 ns 分解。

**下一条工程方案（设计，不代表已实现）：**

1. 把 **Host-first** 定为 Windows V8 commercial 默认：构造、Node/Object 参数方法、零参／
   单标量方法和可描述属性，优先复用已有 Engine Typed Host 的真实 Engine-object
   `ptrcall`；`direct_required_object_thunk`、zero-arg scalar thunk 不再无条件抢在 Host
   之前。只有 Host descriptor 不可用或必须依赖 wrapper-only 语义时，才回退 generated
   wrapper thunk。
2. Host-first 构造使用已有 `construct_attached`，不再用 `memnew(Node3D)` 作为热路径入口；
   record、generation、identity map、weak token、owner-thread 和 ABA/回收证明全部保留。
   这删除的是 wrapper 分配／postinitialize／instance-binding 和 wrapper method
   `_call_native_mb_*` 的完整步骤，不删除生命周期安全步骤。
3. direct profile 仍保留为 PC 可选实验模式，但不再作为商业默认，也不把它的
   `engineTypedHostCallSuccessCount=0` 当作“已经对齐 GodotJS”。移动／无 JIT 平台继续只
   暴露兼容 API；本节没有构建或验收冻结平台。

**安全证明边界：** Host-first 仍以 receiver 与 Object 参数的 arena record、runtime id、
generation、active、native-destroyed 和 owner-thread proof 为前置；Engine Host 只接收已
验证的 `_owner` 指针。一次调用内不进入 JS，invocation lease 覆盖 ptrcall 到 post-call
检查，回收只能在 lease 归零后推进 generation，因此不引入无锁 ObjectDB、第四种 identity
缓存或 ABA 窗口。复杂返回值仍走现有 identity materialization；失败时回退兼容路线。

**成本模型（尚未实现／尚未计时）：** 删除步骤是 wrapper C++ 对象分配、godot-cpp
instance-binding/postinitialize、wrapper 参数 carrier 和 wrapper → GDExtension ptrcall
中间层；新增或保留步骤是一次 Host descriptor/ptrcall 和现有 record admission。对于
`object_create_free`、`method_call`、`scene_churn` 这是通用公共路线，不能从本次 ratio
预言收益；Amdahl 上限、release 包体字节、四平台收益和维护成本必须在实现后的同合同证据
中重新测量。实现前先做生成器 route-proof、constructor/free/addChild/getChildCount
非计时回归；不先改 arena/GC/identity 协议，也不重跑本次已封存正式 run。

### 19.15、2026-09-28 Host-first 路由切片已实现，非计时证据闭合

**源码变更（实测源码）：** `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`
的 `v8_callback_for_generated_method` 现在在 `!GODOTTSX_DIRECT_GDEXTENSION_CALL` 的
Windows V8 speed 分支先检查匹配的 `native_spec`，优先返回
`generated_v8_native_method_callback`；zero-arg scalar、single-scalar 和
required-Object wrapper thunk 只保留在显式 direct profile 的选择链中。没有修改 arena、
Object Host ABI、GC、identity map、generation/lease 或 owner-thread 协议。

**非计时实测：** 通过 `tests/v8-host-first-callback-selection-regression.cjs`、
`tests/v8-generated-direct-scalar-argument-regression.cjs`、native-slot/kernel、
validation-phase 和文档门禁。Windows V8 speed release DLL 编译成功，SHA-256 为
`1f3e25d2a830c3bd4beda6f17fb1e59ab3d6045d2f5ded23df6d966de480a400`；speed test-probes
DLL SHA-256 为 `19458f77dc4efa75b3c7b0e7d1b38500d8c79dc4bb635676d1656fa0d8336db8`。

**非计时诊断实测：** `tests/run-v8-fast-api-dispatch-diagnostic.cjs
--mode=binding-plan --runtime=test-probes --binding-profile=speed` 通过，证据为
`.generated-checks/v8-binding-plan/speed/test-probes.json`，`formalBenchmark=false`、
`timingClaim=null`。Host call success 与 native host ptrcall 均为：ordinary `8192`、
identity `2048`、direct-object `2`；generated/native-slot dispatch 差为 `0`；
`v8DirectZeroArgScalarDispatchCount=0`、`v8DirectSingleScalarArgVoidDispatchCount=0`、
`v8DirectRequiredObjectDispatchCount=0`；create-free 的 active record、Host live binding
和 identity entry 均回到零。Host-first 诊断的 turn-pin reuse 为 `0`，这是旧 direct-scalar
优化合同不再适用于默认 Host callback 的已知变化，不是 GC/ABA 协议变化。

**结论标签：** “默认 speed 的 public generated method 已实际进入 Host-first route”是
源码已证 + 非计时实测；“性能改善多少、是否追平 GodotJS”仍未验证。下一步只需在同一
workload 合同下做一次新的 Windows V8 speed timing A/B；不把本节计数换算成 ns 或收益，
也不验收 direct profile。

### 19.16、2026-09-28 路由顺序复核：scalar 专用必须先于 generic Host

本节修正并 supersede 19.15 中“generic Host 先于 scalar”的路由描述；19.15 保留为已
执行过的历史记录。

**源码已证：** 上一节记录的“generic Host 先选”会覆盖零参 scalar 专用 callback。正式
`method_call` 的源码循环调用的是 `Node.getChildCount()`，它属于零参数、返回 int 的
生成 scalar family。`v8_direct_typed_zero_arg_scalar_method_call` 已经通过生成的
`jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 调用 Engine Typed Host
`raw_ptrcall_unfused`（默认 speed）；它不是 wrapper-only，也不是绕开 Host。把 generic
`v8_signature_native_method_call<INT, VALUE>` 放在它前面，会保留同一个 Host 边界，额外
执行 method-entry 快照、通用签名/参数框架、泛型 lease/返回适配和通用 post-call。

**实测（上一版正式 run，适用于错误的 generic-first 顺序）：** run
`windows-v8-canonical-mechanisms-20260928T092719Z-27432` 的 `method_call` 五进程几何均值
为 `1.793540521`，GodotTSX 原始绝对均值为 `166.1185–173.9515 ns/op`，同对 GodotJS
为 `91.9160–97.6565 ns/op`。上一版 run
`windows-v8-canonical-mechanisms-20260928T064120Z-14564` 的对应 GodotTSX 原始均值为
`115.131 ns/op`，GodotJS 为 `96.232 ns/op`，ratio 为 `1.160563763`。同一新 run 中
`object_create_free=1.411909905`、`data_pipeline=1.185276596`、`frame_mixed=0.974738395`；
这些数值不证明 scalar 路由以外路径的单独成本。

**已实施的修正：** `v8_callback_for_generated_method` 已恢复为：speed 下先选择
zero-arg scalar 专用 callback；direct profile 再选择 single-scalar/required-Object
实验；默认 speed 对其余 generated signature 选择 generic Engine Typed Host callback。
这保留 Host-first 架构，也保留 direct profile 隔离，不改 arena、Host ABI、GC、identity、
generation/lease 或线程协议。

**非计时实测：** 当前 speed release DLL SHA-256 为
`84aec242398b7a49a96033f895a39c69cc67f9e5b3161d21e5c0a94f8bb03b5a`，test-probes DLL
SHA-256 为 `3b6c1eeb3b3d7ba4b3108da8dab4a0eb4132e328810180c4a2ab967a6c5540e5`。
`tests/run-v8-fast-api-dispatch-diagnostic.cjs --mode=binding-plan --runtime=test-probes
--binding-profile=speed` 通过：ordinary `8192` 次，其中 zero-arg scalar `3072` 次、
generic native-slot `5120` 次；Engine Typed Host success `8192` 次；generic registry
Host ptrcall `5120` 次；zero-arg scalar dispatch `3072` 次；identity `2048`、
direct-object `2` 均通过，teardown clean。该诊断只证明路由与正确性，不产生 ns/op 结论。

**结论标签：** “generic-first 覆盖 scalar 专用是确定的结构性错误”是源码已证；“它对
正式 run 的全部 0.657 ns/op 增量只占多少”仍是未隔离假设，因为两次正式 run 的 source
fingerprint 不同。当前修正 DLL 尚未有新的正式 timing 证据；上一 run 的 timing 不能继承。

### 19.17、2026-09-28 修正 DLL 正式 speed timing：method_call 回归已消除，但生命周期仍未达标

**实测（正式 Windows V8 speed run）：** 用户单次授权后执行
`windows-v8-canonical-mechanisms-20260928T120358Z-15408`。五对进程、共同
Godot 4.6.2 宿主、V8 `13.6.233.17`，GodotTSX speed DLL SHA-256 为
`84aec242398b7a49a96033f895a39c69cc67f9e5b3161d21e5c0a94f8bb03b5a`；report SHA-256
为 `c11b20a014b347505485715fcd1e4730ca3d18f9865d7d2b21e41e6b256a4cae`，input SHA-256
为 `c8d36338778fdf70fb71726df9a64786cd90e47e654bff3bb7e993766fb0aa91`。两边的
processor affinity 均为 `0xfff`、priority 均为 `High`，产物 provenance verified。

**实测（相对 GodotJS 的几何均值 ratio，`<1` 表示 GodotTSX 更快）：**

| 场景 | ratio | 结论 |
| --- | ---: | --- |
| `method_call` | `1.163843937` | 已回到旧基线 `1.160563763` 附近；仍慢约 16.4% |
| `object_create_free` | `1.388240802` | catastrophic regression，未闭合 |
| `object_return_first_materialization` | `1.110925555` | 未闭合 |
| `object_identity_cache_hit` | `1.074398991` | 未闭合 |
| `object_explicit_free` | `1.089781697` | 未闭合 |
| `node_parent_destroy` | `1.211826108` | 未闭合 |
| `property_get_set` | `0.964237956` | 该场景通过 |
| `vector3_write` | `1.026428532` | 轻微落后 |
| `builtin_vector_method` | `0.015194949` | GodotTSX 保持数量级优势 |
| `signal_callback` | `1.044890714` | 接近但未闭合 |
| `frame_mixed` | `0.980061402` | workload 绝对预算通过 |
| `scene_churn` | `1.490060950` | 相对预算失败 |
| `data_pipeline` | `1.176954594` | 相对预算失败 |

**实测（与错误 generic-first run 的直接对照）：** `method_call` 从
`1.793540521` 降至 `1.163843937`；这是修正后正式 run 的观察结果，说明错误的
generic-first 顺序造成了真实的大幅回归。由于两次 run 的 source fingerprint 不同，
不能把这 `0.629696584` 的改善全部归因于单一代码改动；“scalar 专用先于 generic
Host”本身仍是源码已证，精确 ns 成本占比未隔离。当前值与前一稳定对照
`1.160563763` 基本一致，说明该修正恢复了原有 method 路线，但没有带来超越 GodotJS
的新收益。

**源码已证／实测边界：** 该 run 证明默认 speed 选择链不再走 generic-first 覆盖
zero-arg scalar；同时证明对象创建／销毁、scene churn、data pipeline 仍是主要未闭合项。
它没有证明 Host-first 架构已经追平 GodotJS，也没有证明对象生命周期差额来自某一个
record、lease、identity 或 GC 步骤；这些需要新的非计时调用图或受控 A/B 证据，不能由
本次总 ratio 倒推。正式闭合仍为 `false`，本次授权已消耗，不自动重跑或补样。
