# JsBradge 与 GodotJS 调用路线审计

日期：2026-09-21
范围：Windows V8、当前 `codex/full-commercial-framework` 工作树；不包含 Android、微信、抖音、iOS、macOS、JavaScriptCore 或 Node.js。

## 结论摘要

这不是“同一条实现路线，JsBradge 还没有调完”的问题。两者在对象生命周期、身份和回收契约上选择了不同的路线，因此热路径的调用图本来就不同。

* **实测/源码核验**：GodotJS 的原生方法回调是 `MethodBind::call` 路线；JsBradge 的 typed speed 标量方法是稳定 callback 元数据、receiver token/代际校验、invocation lease、生成 thunk、Host `ptrcall` 和回收校验路线。
* **实测/源码核验**：JsBradge 的 JS-owned Node 必须在 native 调用后观察 Host 的 attached 状态，并把结果投影为强/弱 JS 引用；GodotJS 没有这个独立的 detached/attached 弱引用契约，所以没有对应的每次调用后状态投影。
* **实测/源码核验**：`getChildCount()` 的标量专用路由调用 `refresh_v8_typed_node_tokens_after_native_call(..., 0, ...)`，不创建 fused context，也不执行 Node binding-state query。不能用 Node query 解释 `method_call` 差距。
* **实测**：正式 run `windows-v8-canonical-mechanisms-20260921T044133Z-23772` 的 JsBradge/GodotJS 比值为：`object_create_free 1.454042`、`method_call 1.146198`、`scene_churn 1.546868`、`data_pipeline 1.236778`。该 run 的物理内存/commit 环境与上一轮不同，且未改的 GodotJS 绝对耗时也上升，不能把这些比值直接归因给某一个 Runtime 改动。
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
* Node wrapper 没有 JsBradge 那种“attached 时强、detached 后弱”的独立 Node 状态投影步骤。

这里的“没有 query”不是“没有生命周期处理”：GodotJS 仍有 ObjectDB、instance binding、引用计数和 GC 回调；只是生命周期状态由 ObjectDB/handle 契约表达，而不是每次可能改变 Node 所有权的 native 调用后再查询一份 Host 状态。

## 2. JsBradge 的实际调用图

### 2.1 构造、绑定与 identity

源码：`native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp:3265-3357`、`native/jsbradge_engine_typed_host/engine_object_host.cpp:422-474`。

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

* `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:7745-7847` 的 `v8_direct_typed_zero_arg_scalar_method_call`。
* 生成 thunk：`native/jsbradge_runtime/generated/godot_typed_bindings_shard_000.cpp:10487` 附近的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count`。
* Host 原始调用：`native/jsbradge_runtime/core/jsbradge_engine_typed_host_client.cpp:261-292` 和 `native/jsbradge_engine_typed_host/engine_typed_host.cpp:348-360`。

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

只读 COFF 核验也与源码一致：旧正式 speed 对象 `v8_typed_bindings.cpp.obj`（SHA-256 `94be44ffbf37d23f0555d6c5ca30f841c5fa8424b7a1d1b32355457863695ac6`）中，`v8_direct_typed_zero_arg_scalar_method_call` 的代码节为 1510 bytes，`snapshot_v8_native_method_entry` 为 371 bytes；生成的 `jsb_typed_direct_zero_arg_int_call_Node_get_child_count` 代码节为 444 bytes，并包含对 `jsbradge_call_engine_typed_raw_ptrcall` 的重定位。这是机器码/符号事实，不是计时，也不是当前未构建源码的性能承诺。

### 2.3 对象参数与 Node 状态收敛

源码：`native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:4347-4469`、`native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp:1956-2002`、`native/jsbradge_engine_typed_host/engine_typed_host.cpp:363-408`。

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

* JsBradge runner 的 `runMethodCall` 在 `tools/windows-v8-benchmark-core/jsbradge-runner.cjs:2053-2058` 循环调用 `state.methodProbeNode.getChildCount()`。
* GodotJS runner 的对应循环在 `tools/windows-v8-benchmark-core/godotjs-runner.cjs:929-934` 调用 `state.methodProbeNode.get_child_count()`。

**实测（源码调用图）**：JsBradge 的 optional-zero-arg wrapper 在 `js-core/generated/godot.typed.generated.ts:1924-1935` 先取 direct native method；零参数时通过 `nativeMethod.call(nativeObject)` 进入 `v8_direct_typed_zero_arg_scalar_method_call`。该 callback 在 `native/jsbradge_runtime/backends/v8/v8_typed_bindings.cpp:7758-7896` 执行 receiver token snapshot、trusted callback-slot/plan snapshot、scalar/class/record admission、`V8InvocationLease`、生成 scalar thunk、post-call token refresh 和标量返回封装。

**实测（源码调用图）**：`Node.get_child_count` 的生成 scalar thunk 在 `native/jsbradge_runtime/generated/godot_typed_bindings_shard_000.cpp:10487-10525` 预置 `includeInternal=false`，使用静态缓存的 Host `MethodBind` descriptor，并在每次调用中经过 `jsbradge_call_engine_typed_raw_ptrcall`；Host 入口为 `native/jsbradge_engine_typed_host/engine_typed_host.cpp:348-361` 的 `call_raw_ptrcall`。

**实测（源码调用图）**：GodotJS 的对象 callback 在 `.tools/godotjs-source/bridge/jsb_object_bindings.cpp:349-430` 取 `MethodBind*`，调用 `js_to_gd_var` 构造参数 Variant，直接执行 `method_bind->call(gd_object, argv, argc, error)`，再执行 `gd_var_to_js` 返回转换。该 callback 没有 JsBradge 的 runtime epoch/generation、invocation lease 或 JS-owned Node attached/detached projection。

**由源码调用图推导**：JsBradge 的 scalar lane 已经删除了 Variant 参数构造和通用动态分发，但它没有、也不能删除为 stale wrapper/ABA/回收安全提供证明的 admission、lease 和 post-call liveness。因而“走了 scalar fast lane 仍高于 GodotJS”并不等于 scalar 入口没有生效；它反映的是两边比较的是不同的安全与生命周期合同。具体每个步骤的 ns 占比仍未测量，不能从总 ratio 拆分。

## 3. 为什么两条路线不同

| 维度 | GodotJS | JsBradge |
|---|---|---|
| 方法调用 | 通用 `MethodBind::call` + Variant 转换 | 生成 typed thunk + Host `ptrcall` |
| 对象身份 | ObjectDB/instance binding handle | Runtime pointer map + record/generation + Host binding |
| JS-owned Node | 由 external handle/ObjectDB 生命周期管理 | detached 弱、attached 强，需状态投影 |
| native free | instance-binding callback 立即删 ObjectDB | Host 回调、identity erase、队列/lease/record recycle |
| 线程/ABA | ObjectDB 与环境队列约束 | owner-thread + runtime epoch + generation + invocation lease |
| 包体 | 通用桥接代码较集中 | 生成 bindings、Host ABI、arena 和安全检查更大 |

这不是简单的“JsBradge 选择了更复杂但更快的同一方案”。JsBradge 选择的是更显式的跨语言生命周期/identity 契约，换取 typed API、可验证的 stale-wrapper 拒绝和可选的标量 fast lane；它必须支付额外的记录、代际和 Host 边界成本。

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

本文件不宣称已经达到 GodotJS，也不把未验证的 Amdahl 数字写成结论。它的目的，是把 GodotJS 与 JsBradge 的真实技术分歧固定下来，停止按汇总分数反复猜测。

## 7. 本轮实施边界（2026-09-21）

已在 `v8_typed_bindings.cpp` 中把 Windows V8 的零参数标量 callback admission 收口到 `snapshot_v8_direct_scalar_call_admission`。它只复用并集中已有的 receiver snapshot、trusted direct dispatch、scalar kind、record/代际校验和 class 校验；`V8InvocationLease`、生成 thunk、失败时的 lease validity、post-call Node token refresh 和 V8 返回值转换仍由 callback 保持。

**实测（静态回归）**：`v8-direct-scalar-admission-regression.cjs`、`v8-scalar-carrier-regression.cjs`、`v8-trusted-direct-scalar-regression.cjs` 均通过。

**实测（静态回归契约）**：`v8-invocation-lease-regression.cjs` 的匹配已放宽为同时接受当前 `true, fused_scope.context()` 形态；修正后通过。该调整只修正测试契约与现有 fused-call 拼写的漂移，没有改变 Runtime。

本轮又加入了 `acquire_invocation_lease_after_callback_validation`。它只用于 scalar callback 已经完成同一份 `resolve_record_pointer_after_callback_validation` 证明之后，跳过已经证明过的 pre-CAS 所有权/代际/active 等重复检查；lease 计数 CAS、post-CAS 的 arena/runtime/generation/active/finalization/native-destroyed 检查、失败释放、RAII 析构和 `invocation_lease.valid` 均保留。generic method callback 仍使用原有完整 lease 获取路径。这样删除的是重复检查步骤，不是 ABA、线程或回收保护。

**实测（静态回归）**：`v8-validated-lease-admission-regression.cjs`、`v8-invocation-lease-model-regression.cjs`、`v8-invocation-lease-regression.cjs`、`v8-direct-scalar-admission-regression.cjs`、`v8-scalar-carrier-regression.cjs`、`v8-trusted-direct-scalar-regression.cjs`、`v8-fast-api-method-regression.cjs` 均通过。

## 8. 下一项已落地的 scalar 边界减法设计

**实测（源码核验）**：当前生成产物共有 3,244 个 zero-arg scalar thunk，其中 44 个带默认参数的 thunk（`get_child_count` 属于此类）必须经过 `jsbradge_call_engine_typed_raw_ptrcall`。该入口每次先读取 TLS `g_post_call_context`，再判断 enabled/consumed/targets/count/Host fused 函数指针；zero-arg scalar callback 本身没有 `ScopedV8FusedPostCallContext`，并且其 post-call 只做 receiver lease/generation 校验。

**设计成本模型**：为这 44 个通用 scalar thunk 增加 `jsbradge_call_engine_typed_raw_ptrcall_unfused`，直接调用同一 Host ABI 的 `call_raw_ptrcall`，删除的是 TLS fused-context 判定和 fused Host 分支，不删除 Host 调用、MethodBind::ptrcall、lease 或 post-call liveness。包体只增加一个 Runtime client 符号和少量生成调用文本；不增加每 API 的缓存/闭包。Windows V8 speed 使用该入口；其它 profile 仍可保留原入口。

**安全证明**：scalar callback 在 thunk 前已完成 receiver token、record/epoch/generation、class、lease admission；它没有 object argument，也没有 fused target 列表。直接 raw ptrcall 不会绕过 Host session/MethodBind 校验。若外层 native 调用重入 JS，unfused 入口还不会错误消费外层 callback 的 fused TLS context；scalar 返回后仍由现有 lease validity 与 receiver refresh 完成 ABA/native-destroyed 证明。线程模型仍是原 owner-thread；没有新增共享状态或回收窗口。

**五维边界**：这是 Windows V8 scalar lane 的通用入口优化，不对对象/生命周期 lane 生效；不会改变 Android、微信、抖音等冻结平台的构建结论。Amdahl 上限只能覆盖该 scalar thunk 的 TLS 分支，不能由总 `method_call` 比值推算。必须在新 DLL 中读取机器码并经另行授权的 Windows V8 run 验证，不能把源码删除步骤写成 ns/op 承诺。

**实测（生成与静态门禁）**：生成器已刷新 native 产物；`v8-scalar-unfused-ptrcall-regression.cjs` 通过，确认 3,244 个 scalar thunk 中 44 个走 unfused raw 入口、scalar lane 不再走 fused raw 入口，且通用路由仍保留原入口。`v8-fused-post-call-host-regression.cjs`、`engine-typed-host-regression.cjs`、`godot-typed-binding-generator-regression.cjs`、`v8-direct-scalar-admission-regression.cjs`、lease 两项回归均通过。

**未验证**：本轮没有构建 DLL、没有读取新机器码、没有重跑 benchmark。因此不能声称该收口改善了 ns/op、包体或与 GodotJS 的相对性能；这些结论必须等待新 DLL 和另行授权的受控 Windows V8 run。

## 9. 2026-09-22 direct-engine-call 正式对照后的确定性边界

**实测（源码与正式产物核验）：** 唯一进入采样的正式 run 为 `windows-v8-direct-route-20260922T-formal2`。speed direct 产物的 `JSBRADGE_DIRECT_GDEXTENSION_CALL` 使生成 scalar thunk 的 `engine_host_available=false`，因此 `Node.get_child_count` 走 `require_validated_receiver_native_ptr` 后直接调用 `Node::get_child_count`；该函数最终仍通过 godot-cpp 的静态 `MethodBind` 与 `object_method_bind_ptrcall` 进入引擎。它没有使用 Object Host 的 `call_raw_ptrcall`，但没有绕过 Runtime receiver admission。

**实测（method_call 调用图）：** direct scalar callback 仍依次执行 wrapper token snapshot、trusted callback-slot/plan snapshot、record epoch/generation/active/native-destroyed 校验、`V8InvocationLease` 的原子增计数、生成 thunk、`invocation_lease_valid` 的调用后校验和 V8 标量返回封装。该零参数路径的 `refresh_v8_typed_node_tokens_after_native_call` 参数数为 0，不执行 `query_binding_state`。因此 `method_call` 的剩余差距不能归因于 Node 状态投影或独立 Object Host query。

**实测（参照调用图）：** GodotJS `_godot_object_method` 对本负载只做 callback data 取 `MethodBind`、`check_internal_state`、`js_to_gd_obj`/ObjectDB `has_object`、零参数 argc 检查、`MethodBind::call` 和 Variant 返回转换；零参数时没有 Variant 参数元素构造。它没有 JsBradge 的 record generation、callback plan admission 或 invocation lease。

**由实测推导（普通方法的真实成本来源）：** direct 路线只删除了 Object Host client/session 边界和 Host method handle 读取，未删除 JsBradge 为 stale wrapper、ABA、native-free 与 record recycle 提供的 per-call 证明。`method_call` 仍高于 GodotJS，说明当前主要待审查的不是 `query_binding_state`，而是“callback metadata + record validation + lease + post-call validation”这一整段安全协议与 V8 返回封装的固定成本。该判断是步骤集合的因果边界，不把总比值拆成单步骤纳秒。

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
