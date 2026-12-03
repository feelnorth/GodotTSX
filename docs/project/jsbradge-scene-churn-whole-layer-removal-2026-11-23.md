# `scene_churn` 完整调用链对比、整层成本删除设计与五维成本模型（2026-11-23）

## 1. 背景与现有实测证据边界

**实测。** 最新标准公开契约正式报告 `windows-v8-canonical-mechanisms-20261123T050133Z-12064`（Windows V8 `speed`、`public-gdextension`、`directEngineCalls=false`、默认 `weak` 生命周期、共同 Host `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`、V8 `13.6.233.17`、release DLL `838eebf8ceac3d742342927ccadd4c5e77c2595cd29c077d69294159c8b3a7bf`）显示：25 个正式场景中 24 个通过，7/7 机制族通过，唯一工作负载阻塞项为 `scene_churn`：

| 指标 | JsBradge (`838eebf8`) | GodotJS | 几何比值 | Bootstrap 95% 上界 | 预算门槛 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `scene_churn`（每 512 节点周期） | `1,692,704.935 ns` (`1,692.705 µs`) | `1,542,481.826 ns` (`1,542.482 µs`) | `1.097391` | `1.130990` | `≤ 1.05 / ≤ 1.10` |
| `object_create_free`（同批次） | `2,591.047 ns` | `2,553.252 ns` | `1.014802` | `1.031520` | `≤ 1.05 / ≤ 1.10` |
| `object_explicit_free`（同批次） | `1,134.934 ns` | `1,200.652 ns` | `0.945265` | `0.971828` | `≤ 1.05 / ≤ 1.10` |
| `node_parent_destroy`（同批次） | `16,036.021 ns` | `16,155.975 ns` | `0.992575` | `1.014076` | `≤ 1.05 / ≤ 1.10` |
| `object_identity_cache_hit`（同批次） | `124.289 ns` | `127.969 ns` | `0.971245` | `0.985411` | `≤ 1.05 / ≤ 1.10` |

**实测。** `20261123T050133Z-12064` 五对进程的 `scene_churn` 周期均值比依次为 `1.165790`、`1.044987`、`1.128164`、`1.069814`、`1.082416`。同批 JsBradge 与 GodotJS 几何均值绝对差为 `+150,223.109 ns/周期`（`+150.223 µs/周期`）；若对照同批 GodotJS 基线达到 `1.05` 点值上限（`1,619.606 µs/周期`），至少需净降约 `73.1 µs/周期`，并进一步压缩尾部分散以使 bootstrap 上界低于 `1.10`（注：跨批 GodotJS 绝对耗时存在波动，正式达标以同批配对采样重测为准，不由历史比值反推）。

**实测（工作负载源码核对）。** `tools/windows-v8-canonical-commercial/workload-runtime-source.cjs` 中单轮（40 周期）`scene_churn` 的精确操作计数为：
1. 轮首对 256 个常驻子节点各调用 1 次 `node.getParent() === churnRoot`（`256` 次）。
2. 40 个周期 × 每周期 512 个瞬态 `Node3D`：
   - `new Node3D()`：`20,480` 次（`512/周期`）；
   - `churnRoot.addChild(node)`：`20,480` 次（`512/周期`）；
   - `node.getParent() === churnRoot`：`20,480` 次（连同轮首共 **`20,736` 次/轮**，平均 `518.4 次/周期`；注：此前交接文档第 144 行写作 `30,720` 系算术笔误，探针实测 `identityMapHitCount = 20,736` 已证实精确次数为 `20,736`）；
   - 每 8 个瞬态节点执行 1 次 `node.connect("tree_exited", state.commercialChurnCallable)`：`2,560` 次/轮（`64/周期`）；
   - `churnRoot.removeChild(node)`：`20,480` 次/轮（其中已连接节点同步触发 `2,560` 次 `tree_exited` 信号回调进入 JS 函数）；
   - `node.free()`：`20,480` 次/轮（`512/周期`）。

---

## 2. `scene_churn` 六阶段完整调用链与 GodotJS 逐层对比

**由实测推导。** 在同一正式批次 `20261123T050133Z-12064` 中，`object_create_free` 已覆盖 `new Node3D()` + `addChild(node)` + `removeChild(node)` + `node.free()` 四个核心动作，每节点几何均值仅比 GodotJS 高 `37.795 ns`（512 节点折合仅约 `+19.35 µs`，几何比 `1.014802`）。而 `scene_churn` 在相同四步之外仅新增 `getParent()`（`518.4 次/周期`）、`connect("tree_exited", callable)`（`64 次/周期`）与 `tree_exited` 信号重入（`64 次/周期`），周期差距却扩大至 `+150.223 µs`。结合封存的 1 ms 主线程调用栈归因（`.generated-checks/scene-construct-mirror-20261119-v2/verified-attribution.json`）与 `93.278` 前后 `test-probes` 全量非计时探针差分（`7ed29068` 对 `e66709b8`），逐阶段核对如下：

| 阶段（每周期调用数） | GodotJS 路径与实测阶段样本 (`s1 / s6 µs`) | JsBradge 现状路径与实测证据 | 对比结论 |
| --- | --- | --- | --- |
| 1. `new Node3D()` (`512`) | `ClassDB::instantiate` + `ObjectDB` 槽与引擎内 `InstanceBinding` + V8 包装与 weak Global；`construct`: `416.25 / 428.75`（`bridge 278.75 / 287.50`） | `v8_construct_typed_godot_object` -> `jsbradge_public_construct_attached_fresh_non_ref_node` + 记录页复用 + `EngineIdentityMap` 发布 + 首轮 `node_state_journal` 延迟强根；`construct`: `436.25 / 366.25`（`bridge 226.25 / 202.50`） | **实测**桥接层耗时已低于 GodotJS，无冗余整层。 |
| 2. `addChild` (`512`) | `_godot_object_method` 解包双对象内部字段 + `ObjectDB::get_instance` + `MethodBind`；`attach`: `482.50 / 457.50`（`bridge 98.75 / 75.00`） | `v8_required_object_native_method_call` 单必选对象静态生成入口 + 成对地址/世代准入 + raw `ptrcall` + 原生父指针附着态投影；`attach`: `506.25 / 483.75`（`bridge 128.75 / 122.50`） | 已走单对象专用通道，与 `object_create_free` 的 `1.0148x` 表现一致。 |
| 3. `getParent` (`518.4`) | `_godot_object_method` -> `MethodBind` -> `gd_obj_to_js` 直接由 `ObjectDB` 命中既有 `Persistent<Object>` 返回；无 turn-pin 表操作、无命中态 `Context` 获取；`getParent`: `88.75 / 96.25` | **实测（探针 `e66709b8`）：** `93.278` 虽已命中 `v8_direct_typed_zero_arg_borrowed_object_method_call`（`v8NativeFullCallbackCount` 从 `23,296` 降至 `2,560`），但**引入了整层 turn-pin 溢出退化**，且保留了命中路径的 `Context` / `Local` 物化与 `_NO_INLINE_ materialize_v8_engine_object` 跨帧调用（详见第 3.1 节）。 | **存在两项可安全删除的整层冗余成本。** |
| 4. `connect` (`64`) | `_godot_object_method` 识别预建 `Callable` 包装器的内部字段，直接复制 `Callable` 进入 `MethodBind`；无 JS 属性查找、无兼容帧、无二次入口复核；**实测** `connect`: `57.50 / 50.00`（`bridge` 仅 `12.50 / 10.00`） | **实测（栈归因 + 探针 `e66709b8`）：** 仍走 `_NO_INLINE_ v8_signature_native_method_call_impl`，每轮 `v8NativeCompatibilityDecodeCount = 2,560`；构造约 3 KB `V8NativeSharedArgumentsFrame<V8NativeCallableSuppliedArgument>`、每次分配 `"mode"` V8 字符串并调用 `Object::Get`、假阳性触发 `frame->reentered` 导致二次 `snapshot_v8_native_method_entry` 与地址证明清零；**实测** `connect`: `141.25 / 146.25`（`bridge 62.50 / 80.00`，单此 64 次调用桥接层即多出 `+50 ~ +70 µs/周期`）。 | **存在完整的兼容帧/属性探测/假重入复核整层冗余成本（详见第 3.2 节）。** |
| 5. `removeChild` + `tree_exited` (`512` / `64`) | 解绑子节点并同步触发 64 次 `CallableCustom` 回调；`detach`: `230.00 / 227.50`，`free.reentry`: `92.50 / 106.25` | `removeChild` 走单对象生成入口；`V8JsFunctionCallable::call` 零参分支直接复用当前 `Isolate`/`Context` 调用 `Function::Call`；**实测** `free.reentry`: `63.75 / 58.75`（快于 GodotJS）。 | 信号重入执行层本身已优于 GodotJS。 |
| 6. `node.free()` (`512`) | `memdelete` + `InstanceBinding` 释放回调清理包装器；`free`: `253.75 / 280.00` | `v8_free_direct_typed_godot_object` -> `dispose_validated_receiver` 公开 Host 销毁事务 + `EngineIdentityMap` 擦除 + 单页阈值延迟排空；若记录被 turn-pin 挂住则无法当场回收到空闲链。 | 消除 `getParent`/`connect` 对瞬态节点的无效 turn-pin 后，`free()` 当场完成全部记录回收。 |

---

## 3. 拟删除的整层成本与精确安全边界

本次修改严格遵循架构红线：**仅按编译期生成的完整方法签名形状与运行期无副作用类型事实分派，零 API 名称名单、零 benchmark 特判、不改公开 GDExtension ABI、不增设第 4 套身份缓存、不触碰任何生命周期不变量**。

### 3.1 整层删除一：零参数借用 `Object` 返回入口（`v8_direct_typed_zero_arg_borrowed_object_method_call`）

**适用范围（按生成签名选择）。** 全部 `is_const == true`、`argument_count == 0`、`return_type.kind == OBJECT`、`return_ownership == BORROWED_OBJECT` 的生成方法（保持 `93.278` 的注册期选择条件不变）。

**实测定位的整层冗余与删除方案：**

1. **删除首次接收者无条件 turn-pin 占槽与满额回退层（修复 `93.278` 退化）：**
   - **实测事实：** `93.278`（探针 `e66709b8`）在 `v8_direct_typed_zero_arg_borrowed_object_method_call`（`v8_typed_bindings.cpp:9323-9328`）中未检查 `receiver_turn_record_seen_before`，对所有首次出现的接收者无条件调用 `pin_receiver_for_js_turn`。在 `scene_churn` 单轮中，轮首前 62 个常驻节点立即填满 `JSBRADGE_RECEIVER_TURN_PIN_MAX = 64` 槽位且全轮存活，导致后续 **`20,674` 次 `getParent()`** 每次都跨编译单元进入 `pin_record_for_js_turn`（执行线程归属、地址证明、7 项记录状态核验与容量分支），全部失败（`receiverTurnPinFallbackCount` 从 `7ed29068` 的 `0` 暴涨至 `20,674`，`receiverTurnPinCleanupSkippedCount` 从 `0` 涨至 `20,673`），随后仍需再走一遍 `V8InvocationLease`。
   - **整层删除方案：** 恢复与通用固定签名一致的复用准入条件：仅当 `receiver_turn_pinned` 已成立或 `arena->receiver_turn_record_seen_before(receiver.record)` 为真（同一 JS turn 内第 2 次及以上复用同一存活接收者）时才调用 `pin_receiver_for_js_turn`；单次使用的接收者直接使用 `V8InvocationLease`。
   - **由实测推导的效果：** `scene_churn` 中 256 个常驻节点与 20,480 个瞬态节点各自仅调用 1 次 `getParent()`，每轮 `20,674` 次失败的 `pin_record_for_js_turn` 调用整层归零；同时在 `object_identity_cache_hit` 与 `binding-plan.identity` 等同一接收者高频复用场景中，第 2 次调用建立单个 turn-pin（`receiverTurnPinAcquireCount = 1`），后续调用继续免除 `V8InvocationLease` 的原子 `compare_exchange_weak` 开销。
2. **删除空返回与 `EngineIdentityMap` 命中路径上的重复 `from_isolate`、`GetCurrentContext`、局部句柄创建及 `_NO_INLINE_ materialize_v8_engine_object` 栈帧：**
   - **实测（源码核对）：** 当前 `v8_direct_typed_zero_arg_borrowed_object_method_call` 每调用执行 3 次 `V8TypedObjectArena::from_isolate(isolate)`（接收者快照、callback Data 解码、`materialize_v8_engine_object`），调用带融合上下文 TLS 读取的 `jsbradge_call_engine_typed_raw_ptrcall`，并在每次返回前无条件调用 `isolate->GetCurrentContext()`、`_NO_INLINE_ materialize_v8_engine_object` 及 `record->js_object.Get(isolate)`（在 `V8FunctionCallbackHandleScope` 复用外层 `HandleScope` 时每次向 V8 句柄块分配新的局部句柄槽）。
   - **整层删除方案：**
     - 入口处仅解析一次 `V8TypedObjectArena *arena = V8TypedObjectArena::from_isolate(isolate)`，直接传入 `snapshot_v8_typed_object_receiver(arena, ...)` 与新增 `arena` 重载的 `snapshot_v8_trusted_direct_method_dispatch(arena, ...)`（保留原非空/篡改定位器时先报 `JSB_METHOD_NOT_BOUND` 后报 `JSB_OBJECT_DISPOSED` 的错误码次序）。同时修复 `93.278` 在 `args.Length() != 0` 时转调 `v8_direct_typed_method_call(args)` 导致多余实参先触发 `mode` getter 的契约回归（在接收者快照、callback Data 与 0 参签名元数据核验后，若 `args.Length() != 0` 直接按 `JSBRADGE_TYPED_MAX_ARGS` 与 `JSB_METHOD_NOT_BOUND` 拒绝，不执行多余实参 getter，与 `zeroArityInputs` 原契约完全一致）。
     - 零参只读借用 `Object` 调用无对象入参后置状态目标，直接调用 `jsbradge_call_engine_typed_raw_ptrcall_unfused`，删除无意义的融合 TLS 读取；返回后补齐 `arena->note_node_token_validation_after_callback()` 探针计数（`release` 下为空内联，零指令增量）。
     - 返回值处理：若 `returned_object == nullptr`，直接 `args.GetReturnValue().SetNull()`；否则查询 `arena->find_engine_identity_record(returned_object)`，当命中且 `!returned_record->js_object.IsEmpty()`（`scene_churn` 全部 `20,736` 次与 `object_identity_cache_hit` 全部 `100,000` 次均为 100% 命中）时，直接通过 V8 内联句柄槽写入 `args.GetReturnValue().SetNonEmpty(returned_record->js_object)` 返回——**整层省去 `isolate->GetCurrentContext()`、`NewLocal` 句柄分配、第 3 次 `from_isolate` 与 `_NO_INLINE_ materialize_v8_engine_object` 函数调用**；仅当未命中或 `js_object.IsEmpty()` 时才获取 `GetCurrentContext()` 进入原有的 `materialize_v8_typed_record` / `materialize_v8_engine_object_identity_miss` 慢路径。

### 3.2 整层删除二：闭合值与原生 `Callable` 固定签名直达快路径（`try_v8_native_direct_closed_callable_method_call`）

**适用范围（按生成签名选择）。** 编译期谓词 `v8_direct_closed_callable_signature<ReturnKind, ReturnOwnership, ArgumentKinds...>()` 覆盖全部满足以下条件的固定原生方法签名：
- `sizeof...(ArgumentKinds) > 0`；
- 至少包含一个 `JSBRADGE_ENGINE_TYPED_VALUE_CALLABLE` 形参；
- 全部形参种类均属于闭合非 `Object` 直接种类集合 `{BOOL, INT, FLOAT, STRING, STRING_NAME, CALLABLE}`。
**实测（生成表统计）：** 在 `godot_v8_native_method_entries.inc` 全部 `720` 个唯一签名模板中，满足该谓词的唯一签名恰有 **`10` 个**（涵盖 `Object.connect`、`Object.disconnect`、`Object.is_connected`、`Control.set_drag_forwarding` 等全部同类方法）。

**实测定位的整层冗余与删除方案：**

1. **当前路径的整层开销（源码与栈归因实测）：**
   - 每次调用进入 `_NO_INLINE_ v8_signature_native_method_call_impl`，在栈上预留 `std::optional<V8NativeSharedArgumentsFrame<V8NativeCallableSuppliedArgument>>`（16 槽 `JsBradgeCallLocalArray`，每槽含 `std::optional<JsBradgeNativeValue>`、对象快照、描述符及 `pending_callable` 析构链，栈帧约 3 KB，触发 `__chkstk` 与逐元素构造/析构）。
   - 即使实参已是 `CallableVariant.create(fn)` 生成的品牌化原生 `V8NativeVariantWrapper`，仍进入 `snapshot_v8_native_compatibility_argument` -> `snapshot_v8_native_call_argument` -> `read_v8_typed_argument_envelope`：每次调用通过 `make_v8_ascii_string(isolate, "mode")` 在 V8 堆上新建非内化字符串，再执行 `object->Get(context, "mode")` 跨原型链属性读取。
   - `snapshot_v8_native_call_argument` 将 `conversion_may_have_reentered = value->IsObject()` 置为 `true` 且不清除，导致 `frame->reentered == true`，强制每调用**第二次执行** `snapshot_v8_native_method_entry` 并清空 `address_proof`。
   - 当瞬态节点在同一周期先执行 `getParent()`（标记 `receiver_turn_seen_serial`）再执行 `connect()` 时，若走通用路径还会把每周期 64 个即将 `free()` 的瞬态节点塞入 64 槽 turn-pin 链表（如 `7ed29068` 实测：`receiverTurnPinAcquireCount = 2,560`、`receiverTurnPinCleanupScanCount = 2,560`，并阻塞 `free()` 当场回收记录）。
2. **直达快路径与零副作用回退设计：**
   - 在 `v8_signature_native_method_call` 外层入口（进入 `_NO_INLINE_ v8_signature_native_method_call_impl` 之前），对满足 `v8_direct_closed_callable_signature` 的 10 个签名调用 `try_v8_native_direct_closed_callable_method_call`。
   - **与原契约一致的前置错误顺序：** 若 `args.Length() == 0` 返回 `NOT_ELIGIBLE`；随后用单次 `arena = V8TypedObjectArena::from_isolate(isolate)` 完成接收者 token 快照（失败抛 `throw_invalid_v8_typed_receiver`）、callback Data 解码（失败抛 `JSB_METHOD_NOT_BOUND`）与 `JSBRADGE_TYPED_MAX_ARGS` 上限检查（失败抛 `JSB_TYPE_MISMATCH`）；若 `!v8_direct_method_accepts_argument_count(*dispatch_snapshot.method, args.Length())` 则返回 `NOT_ELIGIBLE`（不提前抛错，确保错误实参个数下带 getter 的对象实参仍按 `wrongArityConvertedInOrder` 原顺序求值）。
   - **无副作用全实参预检（`can_snapshot_v8_direct_closed_callable_arguments`）：** 从左至右检查 `0 .. args.Length() - 1` 的全部供给实参，任何一项不满足即刻在**零异常、零 JS 执行、零缓存写入、零探针计数修改**的前提下返回 `NOT_ELIGIBLE`，交由原 `v8_signature_native_method_call_impl` 处理：
     - `BOOL`：`value->IsBoolean()`；
     - `INT`：`value->IsInt32()`，或有限安全整数 `Number`（`std::isfinite(d) && std::trunc(d) == d && std::abs(d) <= double(JSBRADGE_MAX_SAFE_INTEGER)`）；`BigInt` 或超界整数回退原路径按原位置报错；
     - `FLOAT`：`value->IsInt32()`，或有限且非超界整数的 `Number`；
     - `STRING / STRING_NAME`：`value->IsString()`；
     - `CALLABLE`：必须是对象、通过 `is_v8_native_variant_wrapper(object)` 品牌检查且 `!object->HasNamedLookupInterceptor()`；沿 `GetPrototypeV2()` 检查有界原型链（上限 4 跳：兼容裸原生包装器 `nativePrototype -> Object.prototype -> null` 两级原型，以及真实 SDK `attachNativeBuiltinPrototype("Callable", CallableVariant.prototype)` 挂载后的 `nativePrototype -> CallableVariant.prototype -> Object.prototype -> null` 三级原型），确认每一跳均为非 `Proxy`、无命名拦截器（`!HasNamedLookupInterceptor()`）的普通 `Object` 且最终收敛到 `null`；使用 `V8TypedObjectArena` 缓存的内化属性名 `V8CachedName::MODE`（`"mode"`，每 Isolate 仅首次内化一次，随 `reset_runtime_caches` 清理）调用 `object->GetRealNamedPropertyAttributes(context, mode_key)`，确认返回 `IsNothing()`（即实例及原型链各层均不存在任何自有或继承的数据属性或 getter 访问器 `"mode"`，且该 V8 API 不触发任何 getter 或拦截器）；最后核验内部槽 0 的 `JsBradgeNativeVariantRecord *` 非空、`owns_record`、`record->registry == registry`、`record->runtime_id == owner_thread_runtime_id()`、`record->active` 且 `record->value.get_type() == Variant::CALLABLE`，并缓存该 `record` 指针供下一步直接拷贝。凡定义了 `mode` getter、`{ mode: "inout" }` 包装、已 `dispose()` 的 `CallableVariant`、错误容器类型（如 `GodotArray`）或直接传入裸 JS `Function` 的调用，均零副作用返回 `NOT_ELIGIBLE` 进入原兼容路径，18 项 `fixedCallableInputs` 边界（含 `mode` 观察顺序、异常短路、后续实参销毁前置实参等）100% 原样保持。
   - **零兼容帧直接物化与单次准入调用：** 预检全部通过后，直接将实参构造进紧凑的 `std::tuple<V8NativeActualStorage<...>>`（`STRING_NAME` 直接调 `arena->string_name_from_v8` 持有独立 `StringName` 拷贝，`CALLABLE` 直接由已验证的 `record->value` 原位构造 `Callable`，缺省尾参调用 `initialize_storage`）；由于预检与物化全程无任何 JS 代码执行，无需二次 `snapshot_v8_native_method_entry` 复核；接收者准入复用既有 `receiver_turn_pinned` 或采用 `V8InvocationLease`（与 `try_v8_native_direct_primitive_method_call` 一致，不首次发布 turn-pin，彻底避免瞬态节点污染 64 槽 pin 表）；调用 `jsbradge_invoke_prepared_native_method` 穿越标准公开 Host raw `ptrcall`，完成后执行 `refresh_v8_typed_node_tokens_after_native_call` 核验接收者存活，并以无额外句柄分配的快速返回写回结果。

### 3.3 全部保留的生命周期与安全不变量核对

| 安全/语义维度 | 保留机制核对 |
| --- | --- |
| 线程与会话边界 | 所有入口保留 `V8TypedObjectArena::from_isolate`、callback Data `runtime_epoch`、接收者 `runtime_epoch` 与 `is_owner_thread()` / `!disposed` 校验。 |
| 包装器地址与世代 ABA | 完整保留 `prove_wrapper_token_address`、`resolve_record_pointer_after_callback_validation`、`generation` 比对与 `class_id` 精确匹配。 |
| 调用期重入与 `PREDELETE` 防护 | 每次 `ptrcall` 前后均持有已建立的 `receiver_turn_pinned` 或 `V8InvocationLease`；若 `ptrcall` 内部信号重入释放或复用接收者，后置 `receiver_turn_pin_valid` / `invocation_lease->valid` / `refresh_v8_typed_node_tokens_after_native_call` 照常检出并抛 `JSB_OBJECT_DISPOSED`。 |
| 对象身份唯一性与 weak GC | `EngineIdentityMap` 查找逻辑（互斥锁、`runtime_id`、`generation`、`active`、`engine_object_host_binding_active`、`!native_destroyed`）一行不改；`SetNonEmpty(returned_record->js_object)` 返回同一 `Global<Object>`，不改变 weak 回调、首轮 `node_state_journal` 或孤儿节点 GC 释放。 |
| 原生 `Callable` 生命周期 | 快路径在 `ptrcall` 前将 `Callable(record->value)` 独立拷贝至栈槽 `V8NativeActualStorage<Callable>`，引擎 `Object::connect` 取得自有 `CallableCustom` 引用；源 `CallableVariant` 随后 `dispose()` 或两轮 GC 均不影响已连接信号（由 `source-disposed-engine-connection-held-for-gc` 验证）。 |
| Teardown 清零 | `V8CachedName::MODE` 存入既有 `cached_names` 数组，在 `reset_runtime_caches()` / `teardown()` 中与其余缓存名一同 `Reset()`，不新增任何全局或堆常驻根。 |

---

## 4. 五维成本模型

### 4.1 性能（Amdahl 模型）

设 `scene_churn` 单周期总耗时中，本次整层删除覆盖的桥接路径占比为 $f \in (0, 1)$，被覆盖部分的净消除比例为 $r \in (0, 1]$，快路径预检（原型非 Proxy 检查与 `GetRealNamedPropertyAttributes`）引入的相对整周期增量开销比为 $h \ge 0$，则理论加速比为：

$$
S = \frac{1}{1 - f \cdot r + h}
$$

- **实测依据与不确定性说明：**
  1. 在封存栈归因（`verified-attribution.json`）中，`connect|bridge` 占 `62.50 ~ 80.00 µs/周期`（GodotJS 仅 `10.00 ~ 12.50 µs/周期`）；在 `e66709b8` 探针中，`scene_churn` 每轮实测发生 `2,560` 次 `v8NativeCompatibilityDecodeCount`（`64/周期`）以及 `20,674` 次失败的 `receiverTurnPinFallbackCount`（`516.85/周期`）与 `20,736` 次 `getParent` 返回物化跨帧调用（`518.4/周期`）。
  2. **未验证假设（待授权后正式配对测量验证）：** $f$、$r$、$h$ 在当前 `838eebf8` 机器码布局与同批操作系统调度下的精确端到端净值无法仅靠历史栈样本或探针计数静态推算，禁止由总比值做乘法反推。本次先以 `test-probes` 非计时探针验证结构计数精确归零（`receiverTurnPinFallbackCount: 20,674 -> 0`、`v8NativeCompatibilityDecodeCount: 2,560 -> 0`），再申请单次正式五对进程测量检验是否满足 `≤ 1.05 / ≤ 1.10`。

### 4.2 包体（Binary Size）

- **由源码推导：**
  1. `v8_direct_typed_zero_arg_borrowed_object_method_call` 为全表共享的单一函数实例（仅 1 份机器码），内联 `EngineIdentityMap` 命中返回与 `seen_before` 判断预计增减在数百字节以内。
  2. `try_v8_native_direct_closed_callable_method_call` 通过 `v8_direct_closed_callable_signature` 编译期门控，在全部 `720` 个生成签名中**仅实例化 `10` 个模板特化**，其余 `710` 个签名零机器码膨胀；`V8CachedName` 枚举仅增加 1 个 `v8::Global<v8::String>` 槽位（8 字节/Isolate）。
- **实测包体核验：**
  - `release`（`832729c76c7962ebe5798ae3983a9b903240bbdd3d976fe7b14ead2118d6c710`）：`70,447,616` 字节，对比 `838eebf8`（`70,420,992` 字节）增加 `+26,624` 字节（`+26.0 KiB`，`+0.0378%`）；
  - `test-probes`（`8aebfb087e42383f4c4c9337391d2f0ce06efa030a51bac048bf63ebf11da37d`）：`70,963,200` 字节，对比 `e66709b8`（`70,935,552` 字节）增加 `+27,648` 字节（`+27.0 KiB`，`+0.0390%`）；
  - 两份产物共享完全一致的 `sourceFingerprint = 6d40d1cabddf1474190255e9c25c378bc3d14f406e03dd04c5604ec1b9b5099f` 与 `buildInputFingerprint = 7479ab61ecd171f4892cd121892a01686cc6514ba629428f148d09639a86d9cb`。

### 4.3 跨平台影响

- **实测范围：** 仅激活目标 Windows x86_64 V8 `speed`（`public-gdextension`，`directEngineCalls=false`）。
- **隔离边界：**
  - Windows V8 `compact` 构建不启用 `JSBRADGE_NATIVE_CALL_SPEED`，投影字节不变；
  - Android V8、微信小游戏 WASM、抖音小游戏 WASM、iOS/macOS JSC 与开发工具宿主均为冻结边界，本次不重编、不修改、亦不外推任何收益结论。

### 4.4 维护性与产品价值

- **维护性：** 两个快路径均完全复用既有生成签名表（`godot_v8_native_method_entries.inc`）、既有 `V8CachedName` 缓存基础设施、既有 `V8NativeActualStorage` 槽类型与 `jsbradge_invoke_prepared_native_method` 公共内核，不引入新代码生成器分支、不新增独立缓存表或监听钩子。
- **产品价值：** 在严格保持**官方未修改 Godot 4.6.2 可直接加载的标准公开 GDExtension**、默认 `weak` 自动回收、完整类型检查与热重载安全的前提下，消除通用绑定层在高频对象图查询与信号连接上的无谓开销，使商业游戏高频节点池/弹幕/特效周转场景在不退回引擎模块侵入式方案的条件下逼近同进程引擎模块级吞吐。

### 4.5 正确性与非计时验证门禁

在申请单次正式性能基准前，必须顺序一次性通过以下全部非计时验证（禁止失败掩盖或静默重试）：
1. 构建标准 `speed` `release` 与 `speed` `test-probes` 两份 DLL，校验 `provenance` 与一致的源码输入指纹，确认共同 Host 仍为 `b6c6efe7...`。
2. 静态与单元门禁：`v8-native-method-entry-regression.cjs`、`v8-turn-pin-saturation-regression.cjs`、`v8-native-callable-method-regression.cjs`、`v8-native-callable-generic-entry-regression.cjs`、`v8-container-input-kernel-regression.cjs`、`v8-string-input-regression.cjs`、`v8-builtin-tag-regression.cjs`、`v8-native-slot-generation-regression.cjs`、`v8-session-lifetime-regression.cjs`、`source-chinese-readability-regression.cjs`、`high-performance-path-gates-regression.cjs`、`release-resource-purity-regression.cjs`、`windows-v8-active-route-regression.cjs`、`verify:godot-cpp-patch`、`validate:windows-v8-canonical-common-host`。
3. Godot 真实运行期正确性门禁（`release` + `test-probes`）：
   - `run-v8-fast-api-dispatch-diagnostic.cjs --mode=safety`（双配置）
   - `run-v8-fast-api-dispatch-diagnostic.cjs --mode=session`（双配置）
   - `run-engine-object-host-arena-validation.cjs --binding-profile=speed --common-host`
   - `run-v8-typed-return-carrier-validation.cjs`（双配置，含 3 代会话 × 2 轮 GC 的全部 18 项 `fixedCallableInputs` 正反例！）
   - `run-v8-container-receiver-validation.cjs --binding-profile=speed`（双配置）
   - `run-v8-invocation-lease-native-free-validation.cjs --binding-profile=speed --native-destroy-boundary`（双配置）
   - `run-v8-native-callable-method-diagnostic.cjs --binding-profile=speed`
4. 共同 Host 全量 25 场景 × 40 轮非计时验收：
   - `node tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs release`
   - `node tests/run-windows-v8-public-gdextension-current-full-nontiming.cjs test-probes`
   - 核验 1,000 项 `observableSink` / `coreObservableSink` 与基线完全一致；核验 `scene_churn` 每轮 `identityMapHitCount = 20,736`、`nativeDestroyCount = 20,480`、`receiverTurnPinFallbackCount = 0`、`v8NativeCompatibilityDecodeCount = 0`，且会话关闭后全部活跃记录、句柄、信号与队列计数归零。

---

## 5. 非计时验收实测结果汇总（`832729c7` / `8aebfb08`）

**实测。** 标准 Windows V8 `speed`（`public-gdextension`，`directEngineCalls=false`）构建与全套正确性、非计时验证已全部一次性通过：
- **产物与来源指纹：**
  - `release`：`832729c76c7962ebe5798ae3983a9b903240bbdd3d976fe7b14ead2118d6c710`（`70,447,616` 字节，输入指纹 `b2c0f5b0dea935ea3248b05158b07c4fdbc313e6e6febbdd142e504501cb0544`）；
  - `test-probes`：`8aebfb087e42383f4c4c9337391d2f0ce06efa030a51bac048bf63ebf11da37d`（`70,963,200` 字节，输入指纹 `af0af2b73ef1448af6b3c34c8554b00e7ed9390b6270c7e816d53169e76fed7f`）；
  - 共同 `sourceFingerprint`：`6d40d1cabddf1474190255e9c25c378bc3d14f406e03dd04c5604ec1b9b5099f`；共同 Host 仍为 `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9`。
- **迭代过程中的两个实测拦截与根因修复记录：**
  1. 初版在 `run-v8-typed-return-carrier-validation.cjs` 捕获 `93.278` 既有缺陷：`v8_direct_typed_zero_arg_borrowed_object_method_call` 对多余实参转调 `v8_direct_typed_method_call` 导致先读取多余实参 `mode` getter，已在接收者、callback Data 与 0 参签名核验后直接按 `JSBRADGE_TYPED_MAX_ARGS` / `JSB_METHOD_NOT_BOUND` 拒绝修复；
  2. 第二版（`038aafce` / `488e329e`）首次运行 `release` 全量 25×40 非计时目录 `1795418369481-37964` 时，业务全部 40 轮、`642` 次快照与 `teardown` 已完整输出（`outputSha256 = acb8c86e...` 与 `838eebf8` 字节级一致），但旧监控夹具每秒同步 `execFileSync("powershell.exe")` 阻塞 `stdout` 管道且硬编码 `300 s` 超时（早于 `--quit-after 600`），在进程退出瞬间触发 `SIGTERM`（原始目录 `1795418369481-37964` 完整保留）；将适配脚本改为异步 `execFile` 并对齐 `600 s` 超时后，继续执行 `test-probes`（`1795419433579-31860`）发现真实 SDK `CallableVariant` 具有三级原型链，遂修正有界原型链核验并重编为当前 `832729c7` / `8aebfb08`。
- **当前 `832729c7` / `8aebfb08` 全量 25×40 非计时探针差分（全部 40 轮一致）：**
  - `release` 目录：`.generated-checks/windows-v8-public-gdextension-full-nontiming/1795421154288-42020`（退出码 `0`，峰值工作集 `529,825,792` 字节，`outputSha256 = acb8c86e2b0d0b97d54d0503ffe02201c5aed05601bae1f0aa1267f83175e5be` 与 `838eebf8` 完全相同）；
  - `test-probes` 目录：`.generated-checks/windows-v8-public-gdextension-full-nontiming/1795421414979-41760`（退出码 `0`，全部 40 轮 `scene_churn` 单轮差分对比 `e66709b8`）：
    - `arena.receiverTurnPinFallbackCount`：`20,674 -> 0`（40 轮累计消除 `826,960` 次失败 turn-pin 准入）；
    - `arena.receiverTurnPinCleanupSkippedCount`：`20,673 -> 0`；
    - `arena.receiverTurnPinAcquireCount` / `ReleaseCount` / `CleanupScanCount` / `CleanupVisitedCount`：`62 / 62 / 63 / 2,017 -> 0 / 0 / 0 / 0`；
    - `registry.v8NativeCompatibilityDecodeCount`：`2,560 -> 0`（全套 25×40 总计从 `102,440` 降至 `40`，消除 `102,400` 次兼容帧解码）；
    - `arena.callbackContextValidationCount`：`89,857 -> 87,297`（每轮减少 `2,560` 次假重入二次 callback Data 核验）；
    - `arena.callbackAddressReuseCount`：`289,793 -> 269,057`（每轮减少 `20,736` 次冗余重复地址查询）；
    - `arena.identityMapHitCount = 20,736`、`arena.nativeDestroyCount = 20,480`、`arena.explicitDisposeCount = 20,480` 保持精确不变，且全套 25×40 总 `receiverTurnPinReuseCount` 从 `400,038` 提升至 `541,398`；
    - `teardown.arena` 全部活跃记录、待释放队列、Host 存活绑定、日志与 pin 计数均为 `0`，`teardownCompleted = true`。
- **未验证边界（非计时验收时点）：** 上述探针证明两层冗余调用链已在非计时全量负载中精确归零，但不等价于正式计时收益。

---

## 6. 单次授权正式对照结果（`windows-v8-canonical-mechanisms-20261123T082123Z-21516`）

**实测。** 获得单次明确授权后，对 `832729c7` 执行一次原合同五对进程正式对照（不重试、不补样）：
- 报告 SHA256：`c85f07b1b0e44b273b10d6415e29c9a5117729223d9e807c8acecc49d07358e7`；输入 SHA256：`0c9ff43dbd97ef3bc85f86f3edb6165777e513e6133544a2d491fa9c771f71c0`；核心对比报告 SHA256：`4bef7110a1bd26aa5d08cc2cf3b3274ed4aa41597469329e55bb2059e2422e8f`。
- **机制族与工作负载：** 7/7 机制族全部通过（`object_lifecycle = 0.980766 / 1.023310`、`receiver_method_signature = 0.842453 / 0.880059`、`property_basic_value = 0.915117 / 0.954562`、`builtin_utility = 0.014343 / 0.014911`、`signal_callable = 0.968968 / 1.015898`、`variant_container = 0.566884 / 0.587080`、`packed_array = 0.739566 / 0.770178`），22/22 原子项通过；`frame_mixed`（`0.721384 / 0.741448`）与 `data_pipeline`（`0.954872 / 1.005181`）通过。
- **`scene_churn` 结果（未过门）：** 几何比 **`1.115961`**，bootstrap 95% 上界 **`1.163909`**（JsBradge 几何均值 `1,832,368.165 ns`，GodotJS 几何均值 `1,641,964.394 ns`）；五对进程比值依次为 `1.206867`、`1.134036`、`1.159942`、`1.038574`、`1.049747`（第 4、5 对低于 `1.05`，第 1–3 对超门）。`blockers` 为 `["workload:scene_churn:relative-budget-exceeded", "long-session:evidence-missing"]`，单次正式许可已消耗。

**由实测推导与未验证边界：**
1. 本批非新旧 DLL 同进程交错对照，同批未改动的 GodotJS `scene_churn` 绝对几何均值较上一批上升 `+6.45%`（`1,542.482 -> 1,641.964 µs`），跨批比值不能拆分本次改动净耗时；但同批配对证明仅消除 `getParent` 满额 pin 回退与 `connect` 兼容帧不足以将 `scene_churn` 压入 `≤ 1.05 / ≤ 1.10`。
2. 同批 20 轮原始样本同时呈现两类差距：(a) 无毛刺低位样本仍比同对 GodotJS 高约 `120 ~ 160 µs/周期`（说明剩余稳态主头在每周期执行 512 次的节点构造/挂载/带连接拆卸重入/销毁组合路径或引擎侧 `CallableCustom` 连接/断开成本）；(b) 第 1–3 对 JsBradge 出现多轮 `1,950 ~ 2,948 µs` 高分位尖峰（如第 1 对后半程 7 轮落在 `2,010 ~ 2,779 µs`，将均值由 `1,620 µs` 拉升至 `1,924.8 µs`）。尖峰的具体构成（V8 GC 扫描弱全局包装器或其他停顿）在正式 `release` 样本中为**未验证**，后续须先在非正式受控采样中实测定位，禁止猜测重跑。
