# GodotTSX `scene_churn` 超越 GodotJS（`< 1.0x`）整层减法设计说明（2026-11-23）

## 1. 背景与当前实测基线

### 1.1 Round 1 正式验收快照（实测）
- 正式单次授权运行：`windows-v8-canonical-mechanisms-20261123T082123Z-21516`
- 模式与约束：标准 `public-gdextension`（`directEngineCalls=false`）、官方未打补丁 Godot `4.6.2-stable`、冻结 Common Host（SHA256 `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`）、冻结共享 V8 `13.6.233.17`、默认弱包装生命周期（`GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`）。
- 正式结果（实测）：
  - `canonicalMechanismMatrixClosed = true`，`passedScenarioCount = 24 / 25`；
  - 唯一未过项 `scene_churn`：`ratioOfGeometricMeans = 1.115961`，`upper95Bootstrap = 1.163909`（门禁 `<= 1.05 / <= 1.10`）；
  - 其中 Slot 4 与 Slot 5 单槽比值已达 `1.038574` 与 `1.049747`，但前序槽位涡轮频率漂移叠加剩余 Runtime 整层桥接开销，使 5 槽几何均值停留在 `1.116x`。

### 1.2 Round 2 非正式对称 4-Slot ETW Kernel + V8 JIT 栈采样归因（实测）
- 归因目录：`.generated-checks/scene-churn-mirror-20261123/verified-attribution.json`（`formalBenchmark: false`，零丢包，顺序 `["godotjs", "832729c7", "832729c7", "godotjs"]`，每槽 `warmup=80, measured=1600` 个 512 节点周期，共 `819,200` 节点）。
- 单周期挂钟均值（实测）：
  - `s1 (godotjs)`：`1,563.39 µs`（`p50 = 1,522.24 µs`）
  - `s2 (832729c7)`：`1,677.09 µs`（`p50 = 1,674.95 µs`）
  - `s3 (832729c7)`：`1,779.01 µs`（`p50 = 1,739.11 µs`，比相邻 `s4` 快 `-79.31 µs`）
  - `s4 (godotjs)`：`1,858.32 µs`（`p50 = 1,805.24 µs`）
  - 对称双槽算术均值：`GodotTSX = 1,728.05 µs/cycle` vs `GodotJS = 1,710.86 µs/cycle`（差距 `+17.20 µs/cycle`，即 `1.010x`）。

- 分阶段 ETW 硬件采样精确拆解（实测，单位：`µs / 512-node cycle`）：

| 阶段（每周期调用数） | GodotTSX `832729c7` 总计 | GodotJS 总计 | 差值（GodotTSX - GodotJS） | GodotTSX 内部栈热点（实测叶子/包含栈） |
| --- | ---: | ---: | ---: | --- |
| `construct`（`512`） | `411.25`（`bridge 236.25` / `native 170.63`） | `481.88`（`bridge 295.63` / `native 180.63`） | **`-70.63`** | `v8_construct_typed_godot_object` 无条件 `GetCurrentContext`；`binding_create` 逐对象 `new PublicBinding`（`HeapAlloc`） |
| `attach` `addChild`（`512`） | `483.75`（`bridge 124.38` / `native 351.88` / `unclass 7.50`） | `454.38`（`bridge 85.63` / `disp 21.88` / `native 344.38`） | **`+29.38`**（桥接 `+38.75`） | `v8_required_object_native_method_call` -> 泛型闭包 `dispatch_v8_method_post_call_strategy` + 3 次 `from_isolate` + TLS `raw_ptrcall` + 跨 TU `is_typed_class_compatible` + 空操作 `accept_strong_non_ref` |
| `getParent`（`518.4`） | `113.13`（`bridge 93.13` / `unclass 18.13`） | `88.13`（`bridge 80.00` / `disp 6.88`） | **`+25.00`** | 单次调用 7 次外联 `is_owner_thread()`（`_Thrd_id` -> `kernel32!GetCurrentThreadId`）+ `release_invocation_lease` 无条件调 `try_recycle_record_on_owner_thread` + `engine_identity_mutex`（`std::mutex` 80B 状态机锁） |
| `connect`（`64`） | `95.63`（`bridge 26.88` / `native 57.50` / `unclass 11.25`） | `90.00` | **`+5.63`** | 字典模式原型分发 + `is_owner_thread` 重复调用 |
| `detach` `removeChild`（`512`） | `266.88`（`bridge 88.75` / `native 158.75` / `unclass 18.75`） | `258.75`（`bridge 77.50` / `native 178.13`） | **`+8.13`**（桥接+未归类 `+29.38`） | 与 `attach` 完全同源的泛型单必选 Object 分发壳与重复校验 |
| `free`（`512`） | `301.88`（`bridge 89.38` / `native 120.00` / `reentry 65.63` / `unclass 26.88`） | `314.38`（`bridge 35.63` / `disp 26.88` / `native 121.88` / `reentry 128.75`） | **`-12.50`**（但 `bridge +53.75`、`unclass +25.63`） | `clear_published_receiver_token` 二次物化 `record->js_object.Get(isolate)`；`binding_free` 逐对象 `std::mutex` + `delete PublicBinding`（`ntdll!RtlFreeHeap` 占 `~25–30 µs/cycle`） |
| `unassigned`（外层 JS 循环与 IC 分发） | **`55.00`** | **`18.75`** | **`+36.25`**（慢 `2.93x`） | `Node3D.prototype` 被标记为 `is_prototype_map` 后执行 383 次 `Set`/`SetAccessorProperty` 退化为字典模式，且方法由 `v8::Function::New`（`DoNotCache`）创建，阻断 V8 TurboFan `CallApiCallbackOptimized` 常量折叠 |

---

## 2. 五层可安全删除的整层 Runtime 成本设计

为确保在正式 5-slot 配对评测中不仅低于 `1.05 / 1.10`，而且**稳定超越 GodotJS（目标非正式对称比值 `< 0.90x`，提供 `> 170 µs/cycle` 安全裕度以抵御 CPU 涡轮漂移）**，本轮不改任何单 API 小分支、不碰冻结的 Common Host 与 V8，直接在全产品通用绑定层删除以下五层冗余成本：

### 整层减法 1：V8 生成类构造器按需 `FunctionTemplate` + `PrototypeTemplate()` 快速描述符原型层
- **定位**：`native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`（`configure_v8_typed_constructor_prototype`、`ensure_v8_typed_constructor_prototype`、`v8_construct_typed_godot_object`、`register_v8_generated_class_constructor`）。
- **根因（实测 + V8 13.6 源码核实）**：
  1. 启动注册期对全部 944 个生成类急切调用 `tpl->GetFunction(context)`，使空 `constructor.prototype` 的 Map 已被 V8 标记为 `is_prototype_map = true`；首次 `new Node3D()` 时再对该 `JSObject` 执行 383 次动态 `Set` 与 `SetAccessorProperty`，导致原型退化为 Dictionary Mode；
  2. 原型方法使用 `v8::Function::New(context, callback, data)` 注册，V8 内部强制设置 `DoNotCache` 与 `ConstructorBehavior::kAllow`，使 TurboFan 无法将 `node.getParent()` / `node.addChild()` / `node.free()` 内联优化为直接 `CallApiCallbackOptimized`；
  3. `v8_construct_typed_godot_object` 每次 `new` 无条件调用 `isolate->GetCurrentContext()`（`512 次/cycle`）。
- **整层改造方案**：
  1. **保留急切元数据与事务错误注入契约**：`register_v8_generated_class_constructor` 继续急切执行 `own_v8_constructor_data(...)` 与 `make_v8_generated_constructor_callback_data(...)`，100% 保持注册期回调槽位分配故障回滚探针（`run_callback_failure_scenario` `fault_kind 1..5`）及不可构造类元数据行为不变；
  2. **命名空间惰性属性挂载**：将 `context->namespace_object->Set(name, constructor)` 替换为 `SetLazyDataProperty(context->context, make_v8_string(context->isolate, info.name), v8_lazy_generated_class_constructor_getter, constructor_token)`；
  3. **首次访问即一次性构建 Fast Prototype**：当 JS 首次读取 `godot.<ClassName>`（无论是 `new`、`extends` 还是读取 `.prototype`）时，在 `tpl->GetFunction(context)` **之前**通过 `configure_v8_typed_prototype_template(isolate, tpl->PrototypeTemplate(), data->class_id)` 用 `v8::FunctionTemplate::New(..., v8::ConstructorBehavior::kThrow)` 一次性填好 `PrototypeTemplate()`（保留每类独立 `class_id` 回调隔离，**绝不使用 `tpl->Inherit` 共享父类回调**，从而严格保持 `dispatch_snapshot.class_id == receiver.class_id` 类隔离契约；对于 `<= 1020` 属性的类如 `Node3D` 的 383 项保持 V8 Fast DescriptorArray 原型，对于超限大类如 `CodeEdit` 的 1,345 项由 V8 `ObjectTemplate` 自动安全回退字典原型），随后实例化 `GetFunction(context)` 并置 `data->prototype_configured = true`；
  4. **构造热链省去 `GetCurrentContext()`**：`v8_construct_typed_godot_object` 仅在 `!data->prototype_configured` 冷分支才调用 `isolate->GetCurrentContext()`。

### 整层减法 2：单必选 Object 原生方法（`v8_required_object_native_method_call`）扁平直达快路径
- **定位**：`native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`（`v8_required_object_native_method_call`、`invoke_v8_required_object_native_signature_impl`）。
- **根因（实测栈归因）**：`addChild` 与 `removeChild`（共 `1,024 次/cycle`）虽已有生成入口 `v8_required_object_native_method_call`，但内部仍退回通用 `dispatch_v8_direct_typed_method_entry_impl` -> `try_v8_direct_required_object_method` -> `dispatch_v8_method_post_call_strategy` 闭包，每次调用重复执行 3 次 `from_isolate`、TLS `g_post_call_context` 读取（`godottsx_call_engine_typed_raw_ptrcall`）、跨 TU 虚表/函数调用 `registry->is_typed_class_compatible`、默认弱策略下恒返回 `false` 的跨 TU `accept_strong_non_ref_object_after_native_call`，以及 void 返回值冗余 `args.GetReturnValue().Set(v8::Undefined(isolate))`。
- **整层改造方案**：
  - 在 `v8_required_object_native_method_call` 内，针对 `args.Length() == 1 && args[0]->IsObject()` 且 `arena->js_turn_journal_active()` 的全通用单 Object 调用（覆盖全部 `Node.add_child`、`Node.remove_child` 等所有单必选 Object void 原生方法，零方法名特判）：
    1. 单次 `V8TypedObjectArena::from_isolate(isolate)` 复用于 receiver 快照、trusted method dispatch 快照与 argument 快照；
    2. 保持原 `prove_wrapper_token_address`（槽位 0 与 1）+ `admit_record_pointer_pair(..., V8TypedPairContext::CALLBACK_VALIDATED)` 完整 ABA / generation / owner / 存活校验，以及 `dispatch_snapshot.class_id == receiver->opaque.class_id` 类隔离检查；
    3. 内联使用 `argument_class_id == expected_class_id || generated_godot_typed_class_compatibility(argument_class_id, expected_class_id) == 1` 快速判定兼容类（不命中时再回退 `registry->is_typed_class_compatible`）；
    4. 因为 `arena->js_turn_journal_active()` 已证明无 fused post-call 上下文，直接调用 `godottsx_call_engine_typed_raw_ptrcall_unfused` 省去 TLS 查询；
    5. 调用后仅在 `arena->strong_non_ref_wrapper_policy_enabled()` 为真时才调用 `accept_strong_non_ref_object_after_native_call`，默认弱模式下直接走 `project_js_owned_node_state_from_native_after_validated_call`（若未投影则走原 `refresh_v8_typed_node_tokens_after_native_call<false, true>`）；
    6. 省去冗余 `Set(v8::Undefined(isolate))`（V8 `FunctionCallbackInfo` 默认返回槽即为 `undefined`）；
    7. 凡不满足 `args.Length() == 1`、非 Object 参数（如 `null` / 原始值 / 缺参）或非活跃 journal 的调用，一律原样转发给 `dispatch_v8_direct_typed_method_entry_impl`，100% 保持错误码、getter 副作用求值顺序与非 journal 融合路径不变。

### 整层减法 3：`PublicBinding` 块池化复用与轻量 `SRWLOCK` 同步层
- **定位**：`native/godottsx_runtime/core/godottsx_public_object_api.cpp`（`PublicBinding`、`binding_create`、`binding_free`、`godottsx_public_shutdown_bindings`）。
- **根因（实测栈归因）**：`s2`/`s3` 的 `construct` 与 `free|reentry`、`free|unclassified` 清晰采样到 `ntdll!RtlAllocateHeap` / `RtlFreeHeap`（单 `free` 阶段占 `~25–30 µs/cycle`）以及 MSVC `std::mutex`（80 字节，每次 `_Mtx_lock` 调 `GetCurrentThreadId`）。每创建并释放 512 个 `Node3D`，就对系统堆执行 512 次 `new PublicBinding` 与 512 次 `delete PublicBinding`。
- **整层改造方案**：
  1. 在 Windows 平台将 `PublicBinding::mutex`、`binding_list_mutex` 封装为零分配 8 字节 `PublicFastMutex`（`_WIN32` 下基于 `SRWLOCK` `SRWLOCK_INIT` / `AcquireSRWLockExclusive` / `ReleaseSRWLockExclusive`；非 Windows 保持 `std::mutex`），将 `sizeof(PublicBinding)` 显著压缩并消除锁内 `GetCurrentThreadId()` 调用；
  2. 为 `PublicBinding` 引入线程安全块池分配器（每块固定 `512` 个槽位 + 侵入式空闲链表，由 `SRWLOCK` 保护）：`binding_create` 直接从空闲链表 O(1) 弹出并复位字段（仅在单会话无溢出时不释放 `overflow` 容量，若有 `overflow` 则 `clear()`），`binding_free` 在锁外完成回调后 O(1) 归还空闲链表，彻底消除稳态 `HeapAlloc` / `RtlFreeHeap`；
  3. 在 `godottsx_public_shutdown_bindings()` 清空全部孤儿绑定并确认 `session_count == 0` 后，统一释放全部 `PublicBinding` 池块内存，保证库卸载零残留。

### 整层减法 4：内联 TEB 线程归属判定、`SRWLOCK` Identity 锁与 `release_invocation_lease` 空转回收短路
- **定位**：`native/godottsx_runtime/backends/v8/v8_typed_object_arena.h`、`v8_typed_object_arena.cpp`、`godottsx_public_object_api.cpp`。
- **根因（实测栈归因）**：
  1. `V8TypedObjectArena::is_owner_thread()` 为外联函数且调用 `std::this_thread::get_id() == owner_thread`，MSVC 下每次调用 `_Thrd_id()` -> `__imp_GetCurrentThreadId`，单次 `getParent()` 调用高达 7 次，每周期累计超过 `10,000` 次；
  2. `V8TypedObjectArena::release_invocation_lease` 在 `previous == 1 && is_owner_thread()` 时**无条件**调用外联 `try_recycle_record_on_owner_thread(record)`，而 `99.9999%` 正常未重入销毁调用中 `record->finalization_complete == false`，造成每周期 `518+` 次白跑；
  3. `engine_identity_mutex` 使用 `std::mutex`，每次 `lookup_engine_identity_record` / `publish_engine_identity_record` / `erase_engine_identity_record` 均走 `_Mtx_lock` 状态机与 `_Thrd_id`。
- **整层改造方案**：
  1. 在 Windows x64（`_WIN32 && defined(_M_X64)`）下，通过 `<intrin.h>` 的 `__readgsdword(0x48)` 直接读取 `NtCurrentTeb()->ClientId.UniqueThread`（与 Win32 `GetCurrentThreadId()` 返回值逐位严格等价的单条 `mov eax, gs:[48h]` 指令，零函数调用、零导入表跳转）；在 `V8TypedObjectArena` 构造时缓存 `owner_os_thread_id`，将 `V8TypedObjectArena::is_owner_thread()` 内联在头文件中（非 Windows x64 保留 `std::this_thread::get_id() == owner_thread`）；同理优化 `godottsx_public_object_api.cpp` 中的 `current_os_thread_id()`；
  2. 在 `V8TypedObjectArena::release_invocation_lease` 中增加前置判断 `if (previous == 1 && record->finalization_complete && is_owner_thread())`，仅当重入期间确实完成了 finalization 时才进入 `try_recycle_record_on_owner_thread`（由于 `finalization_complete` 仅在 owner 线程写且 lease 归零前若有待回收必已置 `true`，跨线程回调只入队不置 `finalization_complete`，语义 100% 等价）；
  3. 将 `V8TypedObjectArena` 的 `engine_identity_mutex` 在 `_WIN32` 下替换为与 `std::lock_guard` 兼容的轻量 `SRWLOCK` 互斥体（`V8ArenaFastMutex`），保留同名成员 `engine_identity_mutex` 与全部锁内不变量。

### 整层减法 5：`v8_free_direct_typed_godot_object` 直接清空已知 Receiver 内部字段
- **定位**：`native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`（`v8_free_direct_typed_godot_object`）与 `v8_typed_object_arena.cpp`（`clear_published_receiver_token`）。
- **根因（实测栈归因）**：`node.free()` 入口已持有并校验了 `args.This()`（即 `receiver` 包装对象），但 `clear_published_receiver_token(record, callback_scope)` 仍重新调用 `record->js_object.Get(isolate)` 物化第二个 `Local<Object>` 并再次调用 `wrapper->InternalFieldCount()` 检查，末尾还多做一次 `args.GetReturnValue().Set(v8::Undefined(isolate))`。
- **整层改造方案**：
  - 当 `callback_scope != nullptr && callback_scope->GetIsolate() == isolate` 时（同步 `v8_free_direct_typed_godot_object` 链路，该链路已通过 `snapshot_v8_typed_object_receiver` 与 `dispose_validated_receiver` 证明 `callback_scope->This()` 正是绑定该 `record` 的 wrapper），若 `!record->js_object.IsEmpty()`，直接在 `callback_scope->This()` 上调用 `SetAlignedPointerInInternalField(0, nullptr)` 并递增 `receiver_token_clear_count`（若遇到极冷的代理/原型链 `This()` 与 `record->js_object` 不一致场景：用 `record->js_object == callback_scope->This()` 零分配句柄等价比较，相等则直接清 `callback_scope->This()`，不等则回退 `record->js_object.Get(isolate)`，100% 严密无漏洞！）；若后续 `PREDELETE` 触发 `cancel_free`，原 `lines 7134–7144` 从 `record->js_object.Get(isolate)` 恢复 `locator` 的回滚逻辑原封不动；同时省去 `v8_free_direct_typed_godot_object` 末尾冗余的 `Set(v8::Undefined(isolate))`。

---

## 3. 生命周期与安全语义不变量矩阵（由实测与源码推导）

| 安全 / 生命周期契约 | 保持机制 |
| --- | --- |
| 标准 `public-gdextension`（`directEngineCalls=false`） | 零引擎补丁、零私有 ABI 绕行；Common Host 与共享 V8 DLL 字节级冻结不变 |
| 默认弱包装策略（`GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`） | 零强引用驻留改动；脱离树且无 JS 引用的非 Ref 对象照常由 GC 回收 |
| Identity 唯一性与防第四套缓存 | 唯一外部索引仍为 `V8TypedObjectArena::engine_identity_records`；`PublicBinding` 块池仅复用原扩展绑定槽内存，不新增任何对象身份缓存 |
| 每类回调隔离（Class Isolation） | `configure_v8_typed_prototype_template` 按具体 `class_id` 独立注册方法与属性，不使用 `FunctionTemplate::Inherit` 共享回调，`dispatch_snapshot.class_id == receiver.class_id` 100% 保持 |
| ABA / Generation / Epoch 校验 | `prove_wrapper_token_address` + `admit_record_pointer_pair` + 调用后 generation/active 复核一字不减 |
| 重入安全与 `InvocationLease` | `getParent` 等借用返回链完整保留 `InvocationLease`；仅在 `!record->finalization_complete` 时跳过空转 `try_recycle_record_on_owner_thread`，重入期间发生析构的记录在 `finalization_complete == true` 时照常立即回收 |
| `PREDELETE` `cancel_free` 回滚 | `destroy_validated_raw_engine_record_on_owner_thread` 的 `ObjectDB::get_instance(object_id_before)` 存活复核与 `record->js_object` token 恢复完整保留 |
| 跨线程 Native Free 安全性 | `PublicBinding` 池与 `PublicFastMutex`、`V8ArenaFastMutex` 均使用跨线程安全 `SRWLOCK`，worker 线程 `gdextension_interface::object_destroy` 同步撤销与通知顺序由 `godottsx_public_binding_ownership_probe` 实测验证 |
| 零残留关闭（`teardown` / `shutdown`） | 会话关闭照常要求 `live_binding_count == 0` 且 `engine_identity_map_empty()`；扩展卸载时 `godottsx_public_shutdown_bindings()` 释放全部 `PublicBinding` 池块 |

---

## 4. 五维成本模型评估（由实测推导）

1. **Amdahl / CPU 周期预算（由实测推导）**：
   - 整层 1（Fast Prototype + TurboFan `CallApiCallbackOptimized` + 构造省 `GetCurrentContext`）：预计消除 `unassigned` 差距并加速全部 IC 分发与构造入口，收益约 **`-55 ~ -75 µs/cycle`**；
   - 整层 2（单必选 Object 扁平直达 + unfused ptrcall + 内联类兼容 + 跳过弱模式无效跨 TU 调用）：覆盖每周期 `1,024` 次 `addChild`/`removeChild`，预计收益 **`-55 ~ -75 µs/cycle`**；
   - 整层 3（`PublicBinding` 块池 + `SRWLOCK`）：消除每周期 `512` 次 `HeapAlloc` + `512` 次 `RtlFreeHeap` 及 80B `std::mutex` 开销，预计收益 **`-35 ~ -50 µs/cycle`**；
   - 整层 4（内联 `gs:[0x48]` `is_owner_thread` + `SRWLOCK` identity 锁 + `release_invocation_lease` 空转短路）：消除每周期 `10,000+` 次 `kernel32!GetCurrentThreadId` 调用与 `518+` 次无效回收检查，预计收益 **`-35 ~ -50 µs/cycle`**；
   - 整层 5（`free` 直接 `This()` 句柄比对清零 + 省冗余返回值写入）：覆盖每周期 `512` 次 `free()`，预计收益 **`-12 ~ -18 µs/cycle`**；
   - **合计预计收益（由实测推导，待构建后 ETW 实测验证）**：**`-190 ~ -265 µs/cycle`**，可将对称 4-slot 均值从 `1,728 µs`（`1.010x`）压降至 **`~1,480 – 1,535 µs`（约 `0.86x – 0.90x` GodotJS）**，一举反超 GodotJS 并留出充足抗漂移裕度。
2. **二进制体积成本**：仅涉及 C++ 模板内联与百余行池化/原型模板逻辑，预计 DLL 体积变化 `< 0.1%`（`< 64 KB`），零新增生成代码膨胀。
3. **跨平台隔离度**：所有 Win32 TEB `__readgsdword(0x48)` 与 `SRWLOCK` 优化均严格置于 `#if defined(_WIN32)` 宏保护内，Linux / macOS / 移动端编译路径 100% 保持标准 C++ `std::thread::id` 与 `std::mutex`。
4. **全产品通用收益与可维护性**：五项改动不含任何 `scene_churn`、`Node3D`、`addChild` 等场景或 API 名字特判——全部 944 个生成类原型均升级为 Fast Prototype + 可内联 `FunctionTemplate`，全部单必选 Object 方法、全部对象创建/销毁、全部主线程方法调用与身份查找全面提速。
5. **非计时与非正式验证门禁**：
   - 全部活动静态门禁（含 `source-chinese-readability`、`engine-object-host`、`v8-native-method-entry`、`v8-session-lifetime` 等）全绿；
   - 官方 Godot 4.6.2 全部正确性/生命周期/探针回归（含 `godottsx_public_binding_ownership_probe`、`validation_phase_self_test`、`trusted_call_boundary_self_test`）及 `release` + `test-probes` 双变体 `25 × 40` 全量非计时矩阵全绿；
   - 非正式 4-slot ETW 对称镜像（`formalBenchmark: false`）实测确认 `< 1.0x` 超越 GodotJS 后，停止并向用户申请单次正式 benchmark 授权。

---

## 5. 构建产物、非计时验收与非正式对称 4-Slot ETW 实测结果

### 5.1 标准 `public-gdextension` `speed` 双产物（实测）
- `sourceFingerprint`：`2ad5e443457fa27adce00643b81a5a15b94f8ffca1e89814b6ccf98595d3455d`（`directEngineCalls = false`，`lifetimeBackend = "public-gdextension-v1"`，共同 Host 仍为 `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`）：
  - `release`：`9ffee6b1b243ee686936126303647a13ffb7e3b553edeefc44a82ec9717020a9`（`70,460,416` 字节，较 `832729c7` 仅增 `+12,800` 字节 / `+0.0182%`，输入指纹 `2a2cbcb04d1858df73ac0fa5b9573705081dd5a8b18e2d1397545657a88033db`）；
  - `test-probes`：`c9a55cb245d054a197d3cf2c7e98753541c3b62373e24f7826bcd6b823292418`（`70,976,512` 字节，较 `8aebfb08` 仅增 `+13,312` 字节 / `+0.0188%`，输入指纹 `78d9ad93d8344c84e0cc14023bef6c24335275c4273b8bfef56b906358b620ab`）。

### 5.2 非计时门禁与全量 25×40 验证（实测）
- 活动静态源码门禁、`validate-windows-stage.cjs --binding-profile=speed --runtime-only`、`build-common-host-shared-v8.cjs --check` 与 `inspectCanonicalAdmission`（`artifactsValid=true`、`preSamplingVersionQualified=true`、`blockers=[]`）全部通过；
- 12 项官方未打补丁 Godot `4.6.2-stable` 正确性与探针套件（`safety`、`session`、`engine-object-host-arena`、`typed-return-carrier`、`container-receiver`、`invocation-lease-native-free --native-destroy-boundary`、`native-callable-method-diagnostic`）全部通过；
- 全量 25 场景 × 40 轮非计时验收在 `release`（`.generated-checks/windows-v8-public-gdextension-full-nontiming/1795429153804-42692`，`outputSha256 = acb8c86e...` 与 `832729c7` / `838eebf8` 逐字节一致）与 `test-probes`（`.generated-checks/windows-v8-public-gdextension-full-nontiming/1795429383783-15884`）一次性通过。

### 5.3 非正式对称 4-Slot ETW 镜像实测对比（`formalBenchmark: false`）
- 归因报告：`.generated-checks/scene-churn-mirror-9ffee6b1-20261123/verified-attribution.json`（顺序 `["godotjs", "9ffee6b1", "9ffee6b1", "godotjs"]`，零丢包，默认弱包装 `GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`）：
  - `s1 (godotjs)`：`mean = 1,562.97 µs`（`p50 = 1,534.16 µs`，`p95 = 1,799.23 µs`）
  - `s2 (9ffee6b1)`：**`mean = 1,432.03 µs`**（`p50 = 1,430.01 µs`，`p95 = 1,464.40 µs`；首对 `s2 / s1 = 0.9162x`，单周期快 `-130.95 µs`）
  - `s3 (9ffee6b1)`：`mean = 1,606.04 µs`（`p50 = 1,555.09 µs`）
  - `s4 (godotjs)`：`mean = 1,577.30 µs`（`p50 = 1,551.70 µs`）
  - **对称双槽均值**：`9ffee6b1 = 1,519.03 µs/cycle`（`p50` 均值 `1,492.55 µs`）vs `godotjs = 1,570.14 µs/cycle`（`p50` 均值 `1,542.93 µs`）-> **比值 `0.9675x`（反超 GodotJS `-51.10 µs/cycle`，较上一版 `832729c7` 的 `1,728.05 µs/cycle` 净降 `-209.02 µs/cycle`，与第 4 节五维成本模型预测区间 `1,480–1,535 µs` 吻合）**。

- 分阶段硬件栈采样实测演进表（单位：`µs / 512-node cycle`）：

| 阶段 | 上一版 `832729c7` | 本轮 `9ffee6b1` | 同批 `godotjs` | `9ffee6b1 - godotjs` | 栈顶符号实测核验 |
| --- | ---: | ---: | ---: | ---: | --- |
| `construct` | `411.25` | **`351.25`** | `426.25` | **`-75.00`** | `CopyJSObjectWithAllocationSite` + `GlobalHandles::Create`，`GetCurrentContext` 与 `new PublicBinding` 已消除 |
| `attach` | `483.75` | **`441.25`** | `464.38` | **`-23.13`** | 扁平 `v8_required_object_native_method_call`（`bridge` 由 `124.38` 降至 `86.25 µs`） |
| `getParent` | `113.13` | **`80.63`** | `83.75` | **`-3.13`** | `kernel32!GetCurrentThreadId` 与空转 `try_recycle_record_on_owner_thread` 已归零 |
| `connect` | `95.63` | `96.88` | `60.63` | `+36.25` | 原型查找已转为快速 `LookupInRegularHolder`（字典原型 `SwissNameDictionary` 已消失） |
| `detach` | `266.88` | **`252.50`** | `241.25` | `+11.25` | `bridge` 由 `88.75` 降至 `75.63 µs` |
| `free` | `301.88` | **`255.00`** | `269.38` | **`-14.38`** | `reentry` 由 `65.63` 降至 `46.25 µs`，`ntdll!RtlFreeHeap` 堆锁开销已消失 |
| `unassigned` | `55.00` | **`41.25`**（`s2` 为 `26.25`） | `21.25`（`s1` 为 `28.75`） | `+20.00`（`s2-s1` 为 `-2.50`） | Fast Prototype 描述符数组生效 |
| **合计挂钟均值** | `1,728.05` | **`1,519.03`** | `1,570.14` | **`-51.10`（`0.9675x`）** | **非正式镜像下已整体反超 GodotJS** |

> **边界说明**：上述 4-slot ETW 对照属于 `formalBenchmark: false` 非正式工程验证，不能替代原合同 5 对 10 业务进程、25 场景正式验收；待获得用户新的单次明确授权后，再运行正式入口。


### 5.4 单次授权原合同正式验收结果（`93.284`，实测）
- 正式 run：`windows-v8-canonical-mechanisms-20261123T110153Z-41912`（标准 `public-gdextension` `speed` `release = 9ffee6b1b243ee686936126303647a13ffb7e3b553edeefc44a82ec9717020a9`、冻结 `b6c6efe7…` Host、V8 `13.6.233.17`、五对十业务进程、原 25 场景，无重试、无补样）。
- **`scene_churn` 正式配对结果（实测）**：
  - 几何均值比：**`0.919454`**（速度比 **`1.087602x`**，比 GodotJS 快 **`8.76%`**），单侧 95% bootstrap 上界：**`0.940110`**（下置信速度比 **`1.063705x`**），大幅通过 `1.05 / 1.10` 门禁且统计显著超越 GodotJS（上界 `< 1.0`）；
  - 绝对几何均值：GodotTSX **`1,461,311.161 ns`** vs GodotJS **`1,589,324.406 ns`**（单周期快 `-128.01 µs`）；
  - 五对进程单槽比值全数 `< 1.0`：`[0.959935, 0.917033, 0.874338, 0.932208, 0.915865]`。
- **整体正式闭合状态（实测）**：
  - 7/7 机制族、22/22 原子场景、3/3 商业工作负载（`frame_mixed = 0.672190 / 0.699216`、`scene_churn = 0.919454 / 0.940110`、`data_pipeline = 0.964418 / 0.980934`）**100% 通过**；
  - `canonicalMechanismMatrixClosed = true`、`commercialWorkloadsClosed = true`、`windowsCanonicalPerformanceClosed = true`；
  - 因该入口固定 `longSession = null`，唯一剩余 blocker 为 `["long-session:evidence-missing"]`，其余长期与最终商业声明标志保持 `false`。
