# GodotTSX 全 25 场景超越 GodotJS 整层机制消除架构方案（2026-11-23）

## 1. 背景与现状（基于 `93.284` 正式配对基线 `windows-v8-canonical-mechanisms-20261123T110153Z-41912`）

在第二轮整层优化（`release` DLL SHA256 `9ffee6b1b243ee686936126303647a13ffb7e3b553edeefc44a82ec9717020a9`）后：
- **实测**：`canonical-mechanism-report.json` 中 `7/7` 机制族与 `3/3` 商业负载（`frame_mixed = 0.672190`、`scene_churn = 0.919454`、`data_pipeline = 0.964418`）全部小于 `1.0` 且通过正式预算，`windowsCanonicalPerformanceClosed = true`。
- **实测**：`godotjs-core-comparison.json`（严格要求全部 22 个原子核心场景 `5/5` 配对进程比值全部 `< 1.0`、`geometricMean < 1.0` 且 `bootstrapUpper < 1.0`）当前 `20/22` 通过，仅剩以下 **2 个场景**触发 `slowerScenarios`，使 `coreComparisonNoSlowerObserved = false`：
  1. `object_return_first_materialization`：`geometricMean = 1.008974`、`bootstrapUpper = 1.035736`（5 对进程均值 GodotTSX `[21448.5, 21563.9, 22015.4, 22831.1, 22357.6] ns` vs GodotJS `[21084.1, 21167.0, 23519.2, 21472.4, 22054.0] ns`）。
  2. `node_parent_destroy`：`geometricMean = 0.965633`、`bootstrapUpper = 1.047673`（前 3 对进程 GodotTSX `[2879.4, 2826.0, 2850.4] ns` 显著快于 GodotJS `[3164.6, 3126.0, 3318.3] ns`，但第 4、5 对进程出现整进程恒定双峰偏移 `[3601.8, 3578.3] ns` vs `[3275.2, 3311.7] ns`，配对比值 `[0.9099, 0.9040, 0.8590, 1.0997, 1.0805]`）。

本轮严格遵循工程约束：**禁止任何针对场景名或单一 API 的局部微调**，直接从引擎返回对象物化模型、标准 public GDExtension 动态类反射与绑定关联协议、默认基础类型参数方法入口、以及级联原生销毁时的 V8 强根回收机制四个通用架构层面消除与 GodotJS 的结构性差异。

---

## 2. 与 GodotJS 的四层机制级差异对比与根因剖析

### 机制层一：引擎返回对象的 V8 包装物化模型（Dictionary-Mode 实例自持属性 vs Fast Prototype 共享模型）
- **GodotJS 机制**（`jsb_type_convert.cpp:449-460`）：
  `TypeConvert::gd_obj_to_js` 调用 `class_info->clazz.NewInstance(context)`，其 `InstanceTemplate` 仅含 2 个 Internal Field、**0 个实例自持属性（own property）**，所有方法与属性访问器均挂在类共享的 `PrototypeTemplate` 上，V8 通过固定快速 `Map` 克隆空壳对象。
- **GodotTSX 现状差异**（`v8_typed_bindings.cpp:7914-8223`、`v8_typed_object_arena.cpp:4978-4995`）：
  1. 第二轮虽将 JS `new Class()` 构造路径迁移至 `FunctionTemplate` + `configure_v8_typed_prototype_template`，但**所有引擎返回对象的首次物化路径**（`materialize_v8_typed_record`、`materialize_v8_borrowed_non_ref_engine_object`、`materialize_v8_typed_object`）调用的 `make_v8_typed_object_template` 仍走旧版 `configure_v8_typed_object_template`，把整条继承链上的 **383+ 个方法、属性访问器与信号直接安装在 `ObjectTemplate` 实例自身**。这导致每次引擎返回新对象（如 `duplicate()`、`instantiate()`、`get_node()` 等）时，`ObjectTemplate::NewInstance` 被迫实例化庞大的多描述符/字典模式 `JSObject`，并与 `new Class()` 产出的快速 `Map` 分裂为两套不兼容的 V8 隐藏类。
  2. `V8TypedObjectArena::find_object_template(class_id)` 对 `std::vector<std::unique_ptr<ObjectTemplateCacheEntry>>` 做线性扫描，而非按 `class_id` 的 `O(1)` 直接索引。
- **整层优化**：
  1. 在 `GODOTTSX_NATIVE_CALL_SPEED` 下，`create_v8_typed_object_template` 统一采用 `v8::FunctionTemplate::New(isolate)`：将 `InstanceTemplate()` 设为纯 `GODOTTSX_TYPED_OBJECT_TOKEN_FIELD_COUNT`（2 个内部槽、0 个实例自持属性），并将成员统一注册在 `tpl->PrototypeTemplate()`（复用 `configure_v8_typed_prototype_template`），返回 `tpl->InstanceTemplate()`。使所有引擎返回对象与 JS 构造对象共享同构的极轻量 Fast-Mode 实例布局。
  2. 在 `V8TypedObjectArena` 中增加按 `class_id` 直接索引的 `fast_object_templates` 表（并在 `reset_cached_templates_and_handles` / `teardown` 中完整清零），将模板查找降为 `O(1)` 单次数组读取。

### 机制层二：非 `RefCounted` 引擎返回对象的动态类反射与 Public Host 绑定/显式销毁协议
- **GodotJS 机制**（`jsb_type_convert.cpp:449`、`jsb_environment.cpp:861-902`）：
  1. 通过驻留 `StringName`（零堆分配指针哈希）解析引擎对象的动态类名；
  2. 绑定引擎借用对象时直接建立实例绑定回调，无需查询 `Node` 父节点或场景树挂载状态；
  3. 显式 `free()` 时直接按已验证绑定执行销毁。
- **GodotTSX 现状差异**：
  1. **每次首次返回分配堆 `String`**：`resolve_v8_engine_non_ref_return_class`（`v8_typed_bindings.cpp:5727-5738`）每次通过 `MethodBind` `ptrcall` 调用 `Object::get_class()`，在堆上构造并析构 UTF-32 `CowData<char32_t>` `String`，再逐字符哈希查找 `class_id`。而标准 public GDExtension 自 Godot 4.1 起原生提供 `gdextension_interface::object_get_class_name(object, library, r_string_name)`，可直接写回驻留 `StringName`（零字符串堆分配）。
  2. **借用非 `Ref` 对象 `attach` 重复执行 5 次跨边界调用**：`allocate_borrowed_non_ref_engine_object`（`v8_typed_object_arena.cpp:1236-1245`）先调一次 `object_get_instance_id`，随后进入通用 `engine_object_host->attach` -> `write_binding_state`（`godottsx_public_object_api.cpp:607-622`），**再次**调用 `object_get_instance_id`、`is_refcounted`（`object_cast_to`）、`is_node`（`object_cast_to`）以及 `node_attached`（`get_parent` + `is_inside_tree` 两次 `MethodBind` `ptrcall`）。然而此时动态具体类 `class_id` 已证明非 `RefCounted` 且可由生成继承表 `O(1)` 判定是否为 `Node`，且 `ENGINE_OWNED_OBJECT` 借用包装在存活期内恒为强引用（`keep_wrapper_strong` 返回 `true`），从不使用 `node_attached` 决定 GC 弱化。
  3. **借用 `Node` 显式 `free()` 未命中已准入快速销毁**：`destroy_validated_raw_engine_record_on_owner_thread`（`v8_typed_object_arena.cpp:7070-7077`）将 `godottsx_public_destroy_admitted_node` 限定在 `JS_OWNED_OBJECT && record->js_created`，导致所有引擎返回的非 `Ref` `Node`（如 `duplicate()`、`instantiate()` 产物）调用 `.free()` 时回退至通用 `engine_object_host->destroy`，重复执行 `lookup_record`（哈希桶 + `SRWLOCK`）与 `is_refcounted`（`object_cast_to`）。
- **整层优化**：
  1. 在 `godottsx_typed_class_id` 中新增驻留 `StringName -> class_id` 静态映射 `godottsx_generated_typed_class_id_for_string_name`，并在 `godottsx_public_object_api` 中封装标准 `gdextension_interface::object_get_class_name` + 进程级/线程安全或 owner-thread `StringName` 指针快表，`O(1)` 零分配解析动态类 ID（若未命中生成类表则平滑回退原有 `Object::get_class()` 路径，100% 保持兼容）。
  2. 在 `godottsx_public_object_api` 中新增 `godottsx_public_attach_borrowed_non_ref_object`（对应 `InitialBindingState::BORROWED_NON_REF_NODE` / `BORROWED_NON_REF_OBJECT`），在新建关联时仅执行 1 次 `object_get_instance_id`，直接写入已证类型标志，省去冗余的第二次 `object_get_instance_id`、2 次 `object_cast_to` 与 2 次 `node_attached` `ptrcall`（若对象在该会话已有关联则回退通用状态读取，不改变任何重入或并发契约）。
  3. 在 `destroy_validated_raw_engine_record_on_owner_thread` 中，将 `RawDestroyAdmission::EXPLICIT_RECEIVER` 下的 `godottsx_public_destroy_admitted_node` 准入覆盖至全部已验证关联的非 `Ref` `Node`（`JS_OWNED_OBJECT` 与 `ENGINE_OWNED_OBJECT`），与通用 `destroy(..., GODOTTSX_OBJECT_OWNERSHIP_EXPLICIT)` 保持 100% 等价的生命周期与 `PREDELETE` 取消回滚语义。

### 机制层三：带默认基础类型参数的原生方法直通入口（`try_v8_native_direct_primitive_method_call`）
- **现状差异**（`v8_typed_bindings.cpp:10219-10354`）：
  1. `try_v8_native_direct_primitive_method_call` 在第 `10228` 行写有运行时判断 `if (args.Length() == 0) return V8NativePrimitiveFastCallResult::NOT_ELIGIBLE;`，导致所有“形式参数全为 `bool/int/float` 且带默认值、调用方实参个数为 0”的方法（如 `Node::duplicate(int flags = 15)`、`Node::get_child_count(bool include_internal = false)` 泛型入口等）全部被拒之门外，退入重量级 `_NO_INLINE_ v8_signature_native_method_call_impl` 通用帧。
  2. 该路径未复用已有的 `resolve_pinned_receiver_after_callback_validation` / `pin_receiver_for_js_turn`，导致同一 JS turn 内对同一 receiver 的重复调用每次都执行原子 `V8InvocationLease` 加减；且虽然该路径绝不含 `Object` 参数、从不压入融合后置查询栈，仍调用带 TLS 栈检查的 `godottsx_call_engine_typed_raw_ptrcall`。
- **整层优化**：
  1. 将 `if (args.Length() == 0)` 修正为编译期 `if constexpr (sizeof...(ArgumentKinds) == 0)`，使全部带默认基础类型参数的 0 实参调用直接命中直通模板（其内部 `snapshot_v8_direct_primitive_arguments` 与 `prepare_v8_direct_primitive_signature_arguments` 本就完整支持 `0..N` 任意已绑定默认参数个数）。
  2. 接入 `resolve_pinned_receiver_after_callback_validation` + `pin_receiver_for_js_turn` 消除同 turn 重复原子租约，并在无融合上下文时走 `godottsx_invoke_prepared_native_method_unfused`（完整保留全部统计与测试探针计数）。

### 机制层四：级联原生销毁时的 V8 强根即时释放与零分配安全点排空（消除 `node_parent_destroy` 双峰 GC 抖动）
- **GodotJS 机制**（`jsb_environment.cpp:984-1023`）：
  `parent.free()` 触发引擎析构挂载子节点 `child` 时，主线程 `free_callback` 同步调用 `free_object(child, FinalizationType::None)`，**立即执行 `obj_ref.Reset()`** 释放 `child` 的强 `v8::Global<v8::Object>` 句柄。因此在高频循环中，已死子节点的 JS 包装器在下一轮 `new Node3D()` 触发 V8 新生代 Scavenge GC 时具有 **0 个强根（存活率 0%）**，零拷贝回收。
- **GodotTSX 现状差异**（`v8_typed_object_arena.cpp:4050-4186, 6840-6927`）：
  1. `parent.addChild(child)` 将 `child->js_object` 提升为 **强 `v8::Global` 根**（`ClearWeak()`）。
  2. `parent.free()` 同步触发 `accept_engine_object_host_native_free(child_record)` 时，虽同步撤销了 `engine_identity_records` 并置 `native_destroyed = true`，但将 `child_record` 推入延迟队列 `pending_native_destroy_head`（满 `kRecordsPerPage = 256` 才排空），**期间最多 255 个已死子节点的 `child->js_object` 仍保持强 `v8::Global` 根状态**！
  3. 在 `node_parent_destroy` 每轮 20,000 个对象分配中，V8 Scavenge 一旦在队列积压窗口触发，就会把多达 255 个已死 `child` 包装器当作存活根扫描、复制甚至晋升至老生代（并触发 V8 SemiSpace 容量策略在不同进程间分化为小空间高频拷贝 vs 大空间低频拷贝，直接造成第 4、5 对进程恒定 `+740 ns/iter` 的双峰退化）。
  4. 此外，安全点排空 `drain_native_destroy_queue_at_safepoint` -> `retire_externally_destroyed_record_on_owner_thread` 存在三处整批冗余：
     - 第 `6866` 行 `if (record->has_signal_connections || signal_connection_cache_by_record.find(record) != ...)` 在 `has_signal_connections == false`（常态）时因 `||` 短路求值反而 **100% 触发 `std::unordered_map::find` 哈希查找**；
     - `drain_native_destroy_queue_at_safepoint` 已校验 `is_owner_thread()` 与 `owns_record_address(record)`（页区间二分查找），进入 `retire_externally_destroyed_record_on_owner_thread` 后又重复执行一次；
     - `clear_published_receiver_token` 在批处理循环内逐条记录重复构造/析构 **256 次 `v8::HandleScope`**。
- **整层优化**：
  1. 在 `DirectNativeReleaseContext` 中携带当前同步 `free()` 回调证明 `callback_scope`（仅来自 owner 线程已打开 `FunctionCallbackInfo` 句柄域的 `v8_free_direct_typed_godot_object`）。当 `accept_engine_object_host_native_free` 在 owner 线程同步处理级联销毁对象（`record != direct->record`）、且该记录无活跃 `invocation_lease`、无信号连接、无句柄/Ref 保留时，**当场调用 `clear_published_receiver_token(record, callback_scope)` 并 `record->js_object.Reset()`**，随后照常推入 `pending_native_destroy_head` 完成延迟槽位回收。
     - 效果：与 GodotJS 一样在 `parent.free()` 内即时解除已死子节点的强 `v8::Global` 根，彻底消除 V8 Scavenge 假存活晋升与双峰抖动；同时 **100% 保留** `enqueue_native_destroy`、`pending < kRecordsPerPage`、`native_destroy_deferred_drain_count` 等有界延迟回收队列语义与契约。
  2. 在 `drain_native_destroy_queue_at_safepoint` 中：若仍有未清空 `js_object` 的跨线程/外部销毁记录，仅在循环外按需惰性构造 **1 个 `v8::HandleScope`**；向 `invalidate_external_object_on_owner_thread` / `retire_externally_destroyed_record_on_owner_thread` 传入已验证地址标记以省去二次 `owns_record_address` 二分查找；并为 `signal_connection_cache_by_record.find(record)` 增加 `!signal_connection_cache_by_record.empty()` 前置短路保护。

---

## 3. 五维成本模型评估（由实测推导）

| 维度 | 机制层一（返回模板 Fast Prototype + O(1) 索引） | 机制层二（`StringName` 类反射 + 借用 `Node` 直连 `attach/destroy`） | 机制层三（0 实参默认基础类型参数直通） | 机制层四（级联销毁即时清强根 + 排空去重） |
| :--- | :--- | :--- | :--- | :--- |
| **调用频次** | 每次引擎新对象首次返回省去 ~383 个实例自持属性物化与模板线性扫描 | 每次首次返回省去 1 次 `get_class` 字符串 `ptrcall` + 1 次 `get_instance_id` + 2 次 `object_cast_to` + 2 次 `node_attached` `ptrcall`；显式 `free()` 省去 `lookup_record` + `is_refcounted` | 每次 `duplicate()` 等默认参数调用省去通用签名帧与原子租约 | 每次级联销毁省去 V8 Scavenge 强根扫描/晋升、省去每记录 `HandleScope`、二次二分地址校验与 `unordered_map::find` |
| **内存与 GC** | 引擎返回包装器从字典模式大对象降为 2 内部槽极小 `JSObject`，大幅降低 V8 新生代分配带宽 | 消除每次返回的 UTF-32 `CowData<char32_t>` 堆分配与原子引用计数 | 零堆分配，栈帧显著缩小 | 级联死亡子节点在 V8 新生代存活率降为 `0%`，消除 SemiSpace 双峰抖动 |
| **分支与锁** | 模板缓存从 `O(K)` 指针追逐降为 `O(1)` 下标读取 | 借用 `Node` 显式 `free()` 省去 `PublicBinding` `SRWLOCK` 加锁查询 | 复用 `receiver_turn_pin` 省去原子 `fetch_add/sub` | 消除无信号时的 `unordered_map` 桶探测 |
| **预期净收益** | `object_return_first_materialization` 预计下降 `~1,400–2,000 ns/iter`（比值从 `1.009` 降至 `~0.91–0.94`） | 叠加贡献 `object_return_first_materialization`、`scene_churn` 等场景 | 叠加贡献所有默认基础类型参数方法 | `node_parent_destroy` 消除 `+740 ns` 双峰并进一步压低基线至 `~2,550–2,750 ns/iter`（比值从 `0.966 / upper95 1.048` 降至 `~0.82–0.88`），同步加速 `scene_churn` 级联子树释放 |
| **不变量与回退** | 保持原型链只读元数据、`instanceof`/类隔离校验 100% 不变 | 严格使用标准 public GDExtension `object_get_class_name`，未注册扩展类自动回退 `Object::get_class()`；`PREDELETE` `cancel_free` 回滚与单身份索引 100% 不变 | 参数类型不匹配时原样走既有错误/兼容路径 | 仅在 `native_destroyed` 已不可逆置位且无租约/信号/句柄保留时清理 V8 句柄，跨线程与有界队列排空语义 100% 不变 |

---

## 4. 第三轮实测结果（`6cb61782`）与第四轮全 `5/5` 配对闭环整层消除方案

### 4.1 第三轮实测证据（`windows-v8-canonical-mechanisms-20261123T125748Z-40244`）
- **实测**：标准 `public-gdextension` `release` DLL（`6cb6178207e22b318f0bae1bfa405d47c2a2ac32cf1a2e4b55101127421f8a3d`）在正式 5 对进程 × 25 场景基准中实现 **全部 `25/25` 场景 `geometricMean < 1.0`**，`canonicalMechanismMatrixClosed = true`、`commercialWorkloadsClosed = true`、`windowsCanonicalPerformanceClosed = true`：
  - `object_return_first_materialization`：由 `1.008974 / 1.035736` 降至 **`0.958105 / 0.984842`**（配对比值 `[0.9526, 1.0108, 0.9756, 0.9615, 0.8938]`，仅 P2 高出 `228 ns`）；
  - 商业负载全部 `5/5` 配对胜出：`frame_mixed = 0.636971 / 0.663320`、`scene_churn = 0.936458 / 0.968728`、`data_pipeline = 0.885679 / 0.928316`。
- **实测**：`godotjs-core-comparison.json`（严格要求 22 个核心场景同时满足 `5/5` 配对进程 `< 1.0` + `geometricMean < 1.0` + `bootstrapUpper < 1.0`）仍剩 4 个 `object_lifecycle` 场景未满 `5/5`：
  - `object_create_free`（P4 `1.0954`）、`object_explicit_free`（P4 `1.3054`）、`node_parent_destroy`（P4 `1.0885`）：P4 中 3 个场景在全部 20 个交替采样轮同步出现恒定 **`+536 ns / new Node3D()`** 偏移；
  - `object_return_first_materialization`（P2 `1.0108`）：`21,390 ns` vs GodotJS `21,161 ns`。

### 4.2 根因定位（对比 GodotJS `require("godot")` 与 `jsb_v8_class.h`）
1. **机制层五（生成类 JS 派生构造器门面与超多态 `bridge.constructObject` 跳板）**：
   - **GodotJS**（`godotjs-runner.cjs:506-533`、`jsb_v8_class.h:33-36`）：`const { Node3D } = require("godot")` 直接导出 C++ `v8::FunctionTemplate::GetFunction` 原生构造器，`new Node3D()` 零 JS 栈帧直入 C++。且 GodotTSX 自身的原生容器（`GodotArray`、`GodotDictionary`、`Packed*Array`）同样已采用原生构造器直出。
   - **GodotTSX 现状差异**（`godot.typed.generated.ts`、`godot-typed-api.ts:1293-1305`）：900+ 个生成 `Object/Node` 类导出三层 ES6 派生类（`class Node3D extends Node extends Object extends TypedGodotObject`），每次 `new` 均执行 `getGodotRuntimeBridge()` -> `peekTypedObjectMaterialization(new.target)` -> `bridge.constructObject`（`Map.prototype.get(classId)` + 所有类共享同一个 **Megamorphic** `new directConstructor()` 字节码位点）-> `finishTypedObjectMaterialization(new.target)` -> 派生构造器显式对象返回覆盖，最终扔掉 JS 实例、原样返回 C++ `JSObject`。这不仅给每次构造凭空增加 `~280–320 ns` 基础开销，更使后台并发 TurboFan 一旦遭遇超多态内联预算截断即退化 `+536 ns`。
2. **机制层六（JS 构造与引擎返回对象的 `v8::FunctionTemplate` 分裂与慢速模板实例化）**：
   - **GodotJS**（`jsb_v8_class.h:39-42`）：每个类仅构建唯一 `v8::FunctionTemplate`，`new Class()` 与引擎返回对象共用同一模板、同一 `Prototype` 与同一隐藏类 `Map`。
   - **GodotTSX 现状差异**（`v8_typed_bindings.cpp:8250, 14323`）：`lazy_getter`（JS `new`）与 `create_v8_typed_object_template`（引擎返回对象物化）各自独立创建一套 `FunctionTemplate`（每套分配数百个成员模板序列号），不仅导致两者 `Map`/`Prototype` 分裂，且使 `InstanceTemplate()` 的序列号突破 V8 `kFastTemplateInstantiationsCacheSize = 1024`，每次 `NewInstance(context)` 退入 `slow_template_instantiations_cache` 字典哈希查找与 `InstantiateObject`（约 `350–450 ns`）；同时 `V8TypedObjectArena::construct_typed_object` 每次构造仍重复查询 `registry->is_typed_class_compatible`。

### 4.3 第四轮整层消除实现
1. **生成类构造器惰性直绑原生 `v8::Function`（`build-minigame-js-resources.cjs` + `godot-typed-api.ts`）**：
   - 在 `speed` 构建产物的 `godot.typed.generated.js` 导出边界上，当运行时声明 `globalThis.__godottsxTypedGodot?.directNativeObjectInstances === true` 时，为每个生成类安装按需惰性导出描述符（导入期零全量预热，仅在模块实际引用该类名时触发一次）：若原生命名空间存在该类的构造器函数，则将其静态元数据/静态方法完整挂载到原生 `v8::Function` 上并原地记忆化为普通快属性导出；单例与抽象不可构造类原样保留 JS 类导出。
   - 同步在 `wrapTypedGodotObject` 中对已处于直连原生对象模式的 `isDirectNativeTypedGodotObject(value)` 直接返回原对象，省去冗余的 `Reflect.construct` 栈帧。
2. **单类唯一 `v8::FunctionTemplate` 统一 + 洁净样板对象 `v8::Object::Clone(isolate)` 快速物化 + 构造元数据预计算（`v8_typed_object_arena.h/.cpp` + `v8_typed_bindings.cpp`）**：
   - 在 `V8TypedConstructorData` 中预计算 `is_refcounted` / `is_node`、建立 `O(1)` `fast_constructor_data` 索引，并持有单类唯一的 `v8::Global<v8::FunctionTemplate>`（`reset_runtime_caches` 完整释放），使 `lazy_getter` 与 `create_v8_typed_object_template` 100% 共享同一 `FunctionTemplate`、`Prototype` 与 V8 `Map`，同步补齐 `SetClassName`。
   - 在 `V8TypedObjectArena` 中维护按 `class_id` 索引的洁净零指针样板表 `fast_object_boilerplates`（内部槽清零、绝不绑定任何原生记录或弱回调，`reset_runtime_caches` 完整释放），在 `instantiate_v8_typed_object_wrapper` 中通过 `boilerplate->Clone(isolate)` 直接浅拷贝 2 内部槽空壳包装器（校验 `InternalFieldCount() >= 2`，否则自动无损回退 `NewInstance(context)`），消除每次引擎对象物化的 `NewInstance(context)` 慢路径开销。

---

## 5. 第四轮实测结果（`7e849edb`）与第五轮最终全满贯整层收口

### 5.1 第四轮实测证据（`windows-v8-canonical-mechanisms-20261123T141312Z-42068`）
- **实测**：生成类惰性原生构造器直绑（机制层五）完全消除了 JS 派生构造器与超多态跳板层，跨进程 JIT 双峰彻底消失：
  - `object_create_free`：`geo = 0.891337 / up95 = 0.900493`，`5/5` 配对全胜 `[0.8939, 0.8705, 0.8904, 0.9125, 0.8899]`；
  - `object_explicit_free`：`geo = 0.827647 / up95 = 0.843193`，`5/5` 配对全胜 `[0.8400, 0.8019, 0.8402, 0.8554, 0.8022]`；
  - `node_parent_destroy`：`geo = 0.900447 / up95 = 0.917891`，`5/5` 配对全胜 `[0.8942, 0.8746, 0.9294, 0.9262, 0.8793]`；
  - 商业负载 `3/3` 全胜：`frame_mixed = 0.688696`、`scene_churn = 0.933868`、`data_pipeline = 0.987095`；
  - `godotjs-core-comparison.json` 核心 `5/5` 不慢场次达到 **`21/22`**，仅剩唯一场景 `object_return_first_materialization`（`geo = 0.993208`，配对比值 `[1.0052, 0.9993, 0.9997, 0.9741, 0.9881]`，仅 P1 高出 `104 ns`）。
- **根因诊断**：
  1. **V8 `v8::Object::Clone` 对 `JS_API_OBJECT_TYPE` 的退化分配**：V8 13.6 的 `Object::Clone(isolate)` 仅浅拷贝普通 `JS_OBJECT_TYPE`，对含 2 个 Embedder Field 的 `JS_API_OBJECT_TYPE` 返回 `InternalFieldCount() == 0` 的普通对象。导致第四轮 `instantiate_v8_typed_object_wrapper` 永不写入 `fast_object_boilerplates`，反而在每次引擎新对象物化（每进程 400,000 次 `duplicate()`）中额外白做一次无效的 `created->Clone(isolate)` 堆分配（凭空增加约 `+700 ns` 并使年轻代分配带宽翻倍、触发 18–35 ms Scavenge/GC 尖峰）。
  2. **借用非 `Ref` 对象物化链上的三重重复哈希表与继承表扫描**：每次 `resolve_v8_engine_non_ref_return_class` -> `allocate_borrowed_non_ref_engine_object` -> `materialize_v8_borrowed_non_ref_engine_object` 重复执行 **3 次 `registry->is_typed_class_registered`（`std::unordered_map::find`）**、**4 次 `generated_godot_typed_class_compatibility` 查表**及 1 次已由 `publish_engine_identity_record` 证明过的冗余 `owns_record` 校验。
  3. **原生 Variant 容器返回包装的无条件 `SetPrototype` 慢路径**（`v8_native_variant_wrapper.cpp:1135-1141`）：`make_v8_native_variant_wrapper` 从 `constructor_template->InstanceTemplate()->NewInstance(context)` 实例化出的包装器原型本就等于 `container_prototypes[type_index]`，却在每次引擎返回容器（如 `GraphEdit.connections`、`duplicate()` 等）时无条件调用 `object->SetPrototype(context, prototype)`，触发 V8 慢速原型设置通道。

### 5.2 第五轮整层消除实现
1. **移除无效 `Clone(isolate)` 并保留单类唯一 `FunctionTemplate` + `O(1)` `fast_object_templates`**：`instantiate_v8_typed_object_wrapper` 直接走 `fast_object_templates` + `object_template->NewInstance(context)`，消除全部额外堆分配与 GC 尖峰。
2. **借用非 `Ref` 返回全链路零哈希表查找**：在 `V8TypedObjectArena` 中增加按声明 `class_id` 索引的单字节 `fast_declared_non_ref_return_status` 快表（`reset_runtime_caches` 清零），并在 `BorrowedClassIdCacheEntry` 中内联缓存已验证的 `known_node` 布尔位；命中 `StringName` 缓存后直接向 `allocate_borrowed_non_ref_engine_object` 传递已校验标记，省去全部 3 次 `unordered_map::find` 与 4 次继承兼容表查询。
3. **原生 Variant 容器包装器跳过恒等原型的 `SetPrototype`**：在 `make_v8_native_variant_wrapper` 中先以 `object->GetPrototypeV2()->StrictEquals(expected_prototype)` 做寄存器级恒等判别，恒等时零开销直接跳过 `object->SetPrototype`。

---

## 6. 第五轮实测归因（`5e437d01`）与第六轮全满贯收口方案

### 6.1 第四轮 vs 第五轮对照归因（`windows-v8-canonical-mechanisms-20261123T150606Z-28844`）
- **实测对照揭示两个关键事实**：
  1. 在第五轮移除 `boilerplate->Clone(isolate)` 后，`object_return_first_materialization` 均值由第四轮的 `19,847.5 ns`（`geo = 0.9932`）升至 `20,000.7 ns`（`geo = 1.0026`），证明 **V8 13.6 的 `v8::Object::Clone(isolate)` 确实保留了 2 个 Internal Field 并比慢速 `NewInstance(context)` 快约 `150–200 ns`**；同时第五轮所有构造场景继续稳定超越 GodotJS（`object_explicit_free = 0.7931`、`node_parent_destroy = 0.8929`、`object_create_free = 0.9135`、`signal_callback = 0.9053`、`21/22` 核心 `5/5` 胜出）。
  2. 对比第三轮（`object_return_first_materialization = 0.9581`、`data_pipeline = 0.8857`、`coldStartNs = 961,000 ns`）与第四/五轮（`coldStartNs = 49,000 ns`）定位到真正的跨轮差异根源：第四轮将 `ns[className]` 放在 `exports` 的属性 `get()` 中，导致业务脚本顶层执行 `const { Animation, AudioStreamWAV, ..., WorldBoundaryShape3D } = require("godottsx/godot")` 解构导入 38 个类时（其中 32 个类全生命周期从未构造实例），在导入期一次性提前触发了全部 38 个类的 `configure_v8_typed_prototype_template`（额外生成约 1.2 万个未使用的 `v8::FunctionTemplate` 与 `callback_data` 对象），既把 `Node3D` 的 `InstanceTemplate` 序列号挤出 V8 `kFastTemplateInstantiationsCacheSize = 1024` `O(1)` 快表，又增大了 V8 堆常驻对象集。

### 6.2 第六轮整层消除实现
1. **按类独立 `SharedFunctionInfo` 的首调惰性单态构造器（`build-minigame-js-resources.cjs`）**：
   - 在 `speed` 构建产物中，不再在 `exports` 属性读取（`require()` 解构）时访问 `ns[className]`，而是为每个可构造类生成具备独立源码函数体（独立 `SharedFunctionInfo`、独立 `ContextCell` 常量槽 `__c_<Class>`、独立单态 `new c()` 反馈槽）的极简基类构造器跳板：
     - `require()` 解构期**零次访问** `ns[className]`，未实例化的导入类永不分配任何 V8 `FunctionTemplate` 或回调数据对象，`Node3D` 在首次 `new` 时保持序列号 `< 1024`；
     - 首次 `new` 解析 `ns.<Class>` 后写入单次赋值的词法常量槽并同步对齐 `.prototype`，后续调用被 V8 TurboFan 常量折叠与逃逸分析完全内联为直接 C++ 原生构造调用，兼得第三轮的洁净堆/低序列号与第四/五轮的单态零桥接构造速度。
2. **保留借用返回零哈希快表 + 原生容器原型恒等快路径 + 带单次熔断位的 `boilerplate->Clone(isolate)`**：
   - 恢复 `fast_object_boilerplates` 并增加 `boilerplate_clone_disabled` 单次探测熔断位：首次克隆成功即缓存洁净样板加速后续全部物化；若未来任何 V8 版本不支持 API 对象浅拷贝则首调即永久熔断回退 `fast_object_templates`，绝不产生重复无效分配。

---

## 7. 第六轮实测归因（`f43f482b`）与第七轮 `22/22` 核心 + `3/3` 商业全 `5/5` 配对收口方案

### 7.1 第六轮实测证据（`windows-v8-canonical-mechanisms-20261123T154628Z-42032`）
- **实测**：第六轮 `release` DLL（`f43f482bb49e77340bea52fe460d997e2905ea5dd3cb504e761d726d68136205`）在正式 5 对进程 × 25 场景基准中取得历史最优全面突破：
  - `canonical-mechanism-report.json`（SHA256 `46ab56a47ddf1e352e64867e837f4cb04f2e5579d70be4ca93819e602e8a0030`）：`canonicalMechanismMatrixClosed = true`、`commercialWorkloadsClosed = true`、`windowsCanonicalPerformanceClosed = true`，**全部 `7/7` 机制族 `< 0.94`**，**全部 `3/3` 商业负载实现 `5/5` 配对全胜**（`frame_mixed = 0.681482 / 0.686530`、`scene_churn = 0.921042 / 0.927399`、`data_pipeline = 0.975498 / 0.979368`），**全部 `25/25` 场景 `geometricMean < 1.0`**；
  - `godotjs-core-comparison.json`（SHA256 `1bc292627d12daaedc9683d897b1462a04a8bb2dafabb4352ef0ba1add3246d6`）：**`21/22` 核心场景实现 `5/5` 配对全胜（且最差配对比值均 `< 0.95`）**；唯一剩余场景 `object_return_first_materialization` 几何均值已达 `0.995765`（GodotTSX `p50 = 19,708.2 ns` 已快于 GodotJS `p50 = 19,909.9 ns` 约 `202 ns`），仅在 P2（`1.0031`，差 `62 ns`）与 P3（`1.0081`，差 `161 ns`）因两轮 V8 GC 尾延迟尖峰而以不到 `0.8%` 的毫厘之差未达 `5/5`。

### 7.2 逐指令级调用链与机制差异审计（GodotTSX vs GodotJS）
在 `duplicate() + free()`（以及全引擎所有基础类型参数调用、包装器读取、引擎对象物化与显式销毁路径）上，仍存在以下 **4 个通用整层机制冗余**：

1. **机制层七：基础类型参数原生方法入口被迫进入 `3,640` 字节 `_NO_INLINE_` 慢速栈帧（`__chkstk`）与重复上下文加载（`v8_typed_bindings.cpp`）**
   - `v8_signature_native_method_call` 对所有带基础类型参数（`bool/int/float`，如 `Node::duplicate`、`PackedScene::instantiate`、`Node::get_child` 等数百个生成方法）先调用 `v8_closed_value_inputs_shape`，再进入 `_NO_INLINE_ v8_signature_native_method_call_impl<true, ...>`。因后者栈上声明了 `3,640` 字节的 `std::optional<SuppliedFrameStorage>`，MSVC 在函数序言无条件执行 Windows x64 `__chkstk` 栈页探测与 10+ 个非易失寄存器压栈，随后才在第 1 行调用 `try_v8_native_direct_primitive_method_call` 立即返回；且内部重复调用 3 次 `V8TypedObjectArena::from_isolate`、在 `OBJECT` 返回时未走 `SetNonEmpty` / `materialize_v8_engine_object_identity_miss` 直通路径。
   - **整层优化**：在 `v8_signature_native_method_call` 编译期判断 `all_direct_primitive_arguments` 为真时直接调用 `try_v8_native_direct_primitive_method_call`（并在 `_impl` 中编译期跳过二次重试），彻底消除 `_NO_INLINE_` 跳转与 `3,640` 字节 `__chkstk` 栈帧；内部合并单次 `arena` 加载、优先走 `decode_v8_registered_direct_method_data` + `resolve_pinned_receiver_after_callback_validation`，并在 `OBJECT` 返回时直通 `find_engine_identity_record` -> `SetNonEmpty` / `materialize_v8_engine_object_identity_miss`。

2. **机制层八：每次 V8 包装器读取均触发 3 次跨 DLL 调用与 1 次 `HandleScope` 槽分配（`snapshot_v8_typed_object_receiver`）**
   - 当前每次方法调用、属性读写、对象参数快照与 `free()` 读取槽位 1 的 `generation` 时，均执行 `receiver->GetInternalField(1)` + `IsUint32()` + `As<v8::Uint32>()->Value()`，每次读取产生 **3 次 `wee8` 跨库调用 + 1 次 `v8::HandleScope` 局部句柄槽分配**（每轮基准额外累积数万个句柄槽并放大 GC 根扫描成本）。
   - **整层优化**：在保持槽位 1 仍由 `SetInternalField(1, v8::Integer::NewFromUnsigned(...))` 写入（100% 保持与 `NativeVariantWrapper` `External` 品牌的严格类型隔离）的前提下，在 `InternalFieldCount() >= 2` 且 `locator != nullptr` 之后，利用 `<v8-object.h>` 公开内联的 `v8::internal::ValueHelper` / `v8::internal::Internals` 直接读取非压缩非沙箱模式下的内联 64 位 `Smi` 槽位：若 `!HasHeapObjectTag(raw_slot1)`，2 条移位指令直接取出正 32 位 `generation`（零跨库调用、零 `HandleScope` 分配）；若为 `HeapObject`（如超大代数 `HeapNumber` 或外部对象）则无损回退原 `GetInternalField(1)->IsUint32()` 完整路径。

3. **机制层九：借用非 `Ref` 对象记录分配的预约-回退往返与多重二分地址证明（`v8_typed_object_arena.h/.cpp`）**
   - `allocate_borrowed_non_ref_engine_object` 先走 `allocate_in_valid_context` 构造预约（置 `JS_OWNED_OBJECT`、`active = true`、`active_record_count += 1`）旋即清零重写；随后在 `publish_engine_identity_record`、`encode_record_locator`、`bind_wrapper`、`keep_wrapper_strong` 中对同一条刚从 `free_list` 弹出的记录重复执行 4 次地址范围校验/`std::upper_bound` 二分查找与非 2 幂 `sizeof(V8TypedObjectRecord)` 除法。
   - **整层优化**：在 `allocate_page()` 页初始化时一次性为每条 `V8TypedObjectRecord` 赋予终生不变的 1-based `arena_slot_ordinal`（槽位重用永不改变其页归属与偏移）；`allocate_borrowed_non_ref_engine_object` 直接从 `free_list` 单遍初始化记录并由 `arena_slot_ordinal` `O(1)` 填充 `V8TypedCallbackAddressProof`，`encode_record_locator` 直接用 `arena_slot_ordinal` 编码定位符，`materialize_v8_borrowed_non_ref_engine_object` 通过 `bind_borrowed_non_ref_wrapper_after_allocation` 单步完成强包装绑定。

4. **机制层十：显式销毁与 `PublicBinding` 主线程池的冗余 `SEQ_CST` 屏障、二分查找与 `SRWLOCK` 争用（`v8_typed_object_arena.cpp` + `godottsx_public_object_api.cpp`）**
   - `tombstone_host_binding_before_release` 默认使用 `std::memory_order_seq_cst`（`LOCK XCHG` 全核存储缓冲刷空屏障）写 `native_destroyed`，改为与全文件加载端 `acquire` 严格配对的 `std::memory_order_release`；
   - `clear_published_receiver_token` 对 `dispose_validated_receiver` 已验证的 `args.This()` 仍做跨库 `record->js_object == callback_receiver` 比较，改为已准入回调直接清零槽位 0；
   - `cancel_js_owned_node_state_journal` 先执行 `owns_record_address` 二分查找再判 `record->node_state_journal_queued`，在 `destroy_validated_raw_engine_record_on_owner_thread` 等已验证地址上下文中前置 `!record->node_state_journal_queued` 短路跳过二分查找，并消除同一回收事务内的二次 `detach_engine_object_host_binding` 与被 `reset_record_for_free_list` 立即覆盖的重复原子写；
   - 在 `godottsx_public_object_api.cpp` 中为 `PublicBinding` 池增加严格仅由 `is_main_thread()` 访问的主线程本地空闲链（后台线程继续走 `binding_pool_mutex` 全局空闲链，`godottsx_public_shutdown_bindings` 在主线程统一清空），每次主线程对象绑定与销毁省去 2 对 `AcquireSRWLockExclusive`/`ReleaseSRWLockExclusive` 系统导入调用与 4 条原子 `LOCK` 指令。

---

## 8. 第七轮实测验证（`96efce63`）与第八轮信号回调 + 固定前缀 `StringName` 变参整层消除方案

### 8.1 第七轮实测证据（`windows-v8-canonical-mechanisms-20261123T165841Z-15628`）
- **实测**：第七轮四项整层机制优化全面命中预期，原唯一卡点 `object_return_first_materialization` 与全部对象生命周期、方法与属性场景实现跨越式提升：
  - **`object_return_first_materialization` 实现 `5/5` 配对全胜**：`geometricMean = 0.979874`、`bootstrapUpper = 0.982313`、最差配对 `0.9832`，五对进程比值 `[0.9824, 0.9812, 0.9803, 0.9723, 0.9832]`（GodotTSX `19,755.5 ns` vs GodotJS `20,161.2 ns`，`p50` `19,524.1 ns` vs `20,093.7 ns`）；
  - 全链路受益显著：`object_identity_cache_hit` 由 `0.8869` 大幅降至 **`0.7628`**（`116.9 ns` vs `153.3 ns`），`method_call` 由 `0.7408` 降至 **`0.7044`**（`64.6 ns` vs `91.8 ns`），`property_get_set` 由 `0.8220` 降至 **`0.7957`**（`145.2 ns` vs `182.5 ns`），`object_explicit_free = 0.7848`，商业负载 `3/3` 全胜（`frame_mixed = 0.671202`、`scene_churn = 0.932169`、`data_pipeline = 0.983585`）；
  - `godotjs-core-comparison.json` 仍为 `21/22` 核心 `5/5` 胜出，唯一翻转至临界线微上方的场景为 `signal_callback`（`geo = 1.022562`：`385.0 ns` vs GodotJS `376.5 ns`，仅慢 `8.5 ns`）。

### 8.2 信号发射与 `V8JsFunctionCallable` 整层调用链对比（GodotTSX vs GodotJS）
对比 GodotJS 的变参信号发射与 `JSCallable::call -> Environment::call_function`（`jsb_environment.cpp:2120-2157`），GodotTSX 在固定前缀 `StringName` 变参入口、`StringName` 借用快表与 `V8JsFunctionCallable::call` 三层上存在超过 `100+ ns` 的通用结构性冗余：
1. **机制层十一：固定前缀 `StringName` 变参分发缺少句柄域、未走 `receiver_turn_pin` 且每次查动态继承哈希表（`v8_typed_bindings.cpp`）**
   - `prepare_v8_generated_fixed_vararg_string_name_method` 每次调用走完整 `decode_v8_typed_object_receiver`（未复用 `resolve_pinned_receiver_after_callback_validation`），随后无条件调用 `registry->is_typed_class_compatible(class_id, declaring_class_id)` 对 `std::unordered_map` 做多跳父类链哈希查找（未先查 `O(1)` 生成兼容表 `generated_godot_typed_class_compatibility`）；且 `dispatch_v8_generated_fixed_vararg_string_name_int_method` 未开 `V8FunctionCallbackHandleScope` 并以 `v8::Number::New(isolate, double(result))` 分配浮点句柄返回整数错误码。
   - **整层优化**：补齐 `V8FunctionCallbackHandleScope`，优先命中 `resolve_pinned_receiver_after_callback_validation` + 同 turn 复用 pin，前置 `class_id == declaring_class_id || generated_godot_typed_class_compatibility == 1` 常量时间判定，对 `int32_t` 范围内的返回值直接 `Set(static_cast<int32_t>(result))` 零句柄返回。
2. **机制层十二：`StringName` 立即拷贝借用缓存的 MRU 单指令直中（`v8_typed_object_arena.cpp`）**
   - `borrow_cached_string_name_for_immediate_copy` 即使面对连续命中的最近使用键（`string_name_cache_lru.back()`），每次仍执行 `Length()`、`GetIdentityHash()`、`std::unordered_multimap::equal_range`、`entry->key.Get(isolate)` 句柄分配、`StrictEquals` 跨库调用与无条件 `std::list::splice`。
   - **整层优化**：在 `speed` 生产构建中，利用已有 `string_name_cache_lru.back()`（其长度准入与驻留生命期已在入表时建立，且与 `clear_string_name_cache`/LRU 淘汰天然同步）执行单次 `mru.key == value` 句柄相等比较，命中即 `O(1)` 返回 `&mru.value`；非 MRU 命中时仅在未处于链表尾部时才执行 `splice`。
3. **机制层十三：主线程活跃 JS Turn 内 `V8JsFunctionCallable::call` 的句柄泄漏与重复跨库上下文查询消除（`v8_typed_bindings.cpp`）**
   - `V8JsFunctionCallable::call` 每次回调执行 `std::this_thread::get_id()`、`v8::Isolate::GetCurrent()`、`isolate->InContext()`，并在打开 `v8::HandleScope` **之前**分配 `isolate->GetCurrentContext()` 与 `callable_state->context.Get(isolate)` 两个局部句柄（导致外层循环每万次发射累积 2 万个未释放句柄槽），每次还额外调用 `context->Global()` 查找全局代理对象。
   - **整层优化**：在 `V8FunctionCallableState` 上记录 `owner_os_thread_id`、`arena` 与 `global_receiver`（在 `invalidate_on_owner_thread` 同步 `Reset()` 归零）；回调入口用 `__readgsdword(0x48)` 校验线程、用 `arena->js_turn_journal_active()` 短路省去重复 TLS 查询，**先开 `v8::HandleScope`** 再做 `callable_state->context == current_context` 直接比较，并复用预存的 `global_receiver` 发起零参/多参调用。

### 8.3 第八轮终局实测收口证据（`4e1b0e49` / `windows-v8-canonical-mechanisms-20261123T174216Z-7544`）
- **实测产物**：
  - `release` DLL：`.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll`（SHA256 `4e1b0e49e79d26c10f2c3168b2636e570dfe0b712228a2c99038e71f5f254139`，构建输入 SHA256 `7312432086f740d497157a32ed5f34e647d526a7d68ea5cc4aea1d564d9130e5`）
  - `test-probes` DLL：`.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll`（SHA256 `d0c1bb1647d0f694cb0cea0a92b53cfb1ddf0d2085a4935a9fbdb070283936c4`，构建输入 SHA256 `24957a4826171c0a387da3d8a63545198292d5b7a529afb3af7f44993386f919`）
  - 25×40 非计时完整路由验证：`release` `1795455287477-41852`、`test-probes` `1795455493834-30368`（连同全部 12 项官方 Godot 4.6.2 安全性/会话/生命周期门禁全数通过）。
- **实测正式基准（`windows-v8-canonical-mechanisms-20261123T174216Z-7544`）**：
  - `canonical-mechanism-report.json`（SHA256 `ad1e579b06bf83b4b0f5ca281178b367c2ea443701c0e002a497a86f935ed23d`）：`canonicalMechanismMatrixClosed = true`、`commercialWorkloadsClosed = true`、`windowsCanonicalPerformanceClosed = true`；**全部 `7/7` 机制族 `< 0.88`（`bootstrapUpper < 0.89`）**；**全部 `3/3` 商业负载 `5/5` 配对全胜**（`frame_mixed = 0.658605 / 0.661344`、`scene_churn = 0.939656 / 0.943343`、`data_pipeline = 0.979305 / 0.983229`）。
  - `godotjs-core-comparison.json`（SHA256 `e7899a808a9e24c915ab62b9737d42dfadbda020c662f4ea77a630f8a9d92eb7`）：**`coreComparisonClosed = true`、`coreComparisonNoSlowerObserved = true`、`godottsxNotSlowerScenarios = 22`（`22/22`）、`slowerScenarios = []`、`blockers = []`**！`signal_callback` 从 `385.0 ns` 大幅降至 **`326.9 ns` vs GodotJS `373.3 ns`（`geo = 0.875613`、`up95 = 0.882982`、`5/5` 配对全胜 `[0.8585, 0.8755, 0.8930, 0.8777, 0.8738]`）**，至此 **全部 `25/25` 场景（`125/125` 配对进程）全线超越 GodotJS**。

### 8.4 官方导出模板 30 分钟三进程并行长期重载内存稳定性验收与商业合同全面闭合（`1795478289545-18604`）
- **实测长期内存与热重载零泄漏证据**（`.generated-checks/windows-v8-canonical-long-session/1795478289545-18604/report.json`，SHA256 `819445f3801d4f6330939cb97d59ceea099cc3531c48663b899954f01e62c665`）：
  - 同一标准 `public-gdextension` `release` DLL（`4e1b0e49e79d26c10f2c3168b2636e570dfe0b712228a2c99038e71f5f254139`）挂载于官方 Godot `4.6.2-stable` 导出模板（`windows_release_x86_64.exe`，SHA256 `3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1`），默认弱非 `Ref` 包装策略（`GODOTTSX_V8_STRONG_NON_REF_WRAPPERS=0`），**3 个独立进程并发运行 30 分钟、各执行 60 轮业务（每进程 `2,048` 常驻原生 `Node3D` 跨重载身份保持、`245,760` 次 Typed API 调用、`15,360` 次场景增删连接释放、`46,080` 次信号回调）与 12 次完整 VM 热重载**，一次性 `3/3` 通过（无重试、无补样，`sourceUnchanged = true`）：
    - 进程 1（PID `25908`，`30.005` 分钟，`7,022` 次 OS 采样）：Working Set 峰值 **`416.91 MiB`**（`<= 512 MiB`），Private Bytes 峰值 **`288.31 MiB`**（`<= 384 MiB`），中位增长 **`+12.71 MiB` / `+13.10 MiB`**（`<= 32 MiB`）；
    - 进程 2（PID `39212`，`30.007` 分钟，`7,023` 次 OS 采样）：Working Set 峰值 **`416.48 MiB`**，Private Bytes 峰值 **`288.23 MiB`**，中位增长 **`+15.25 MiB` / `+15.09 MiB`**；
    - 进程 3（PID `41280`，`30.008` 分钟，`7,024` 次 OS 采样）：Working Set 峰值 **`338.09 MiB`**，Private Bytes 峰值 **`341.68 MiB`**，中位增长 **`+5.82 MiB` / `+5.58 MiB`**；
    - 退出与清理断言：3 个进程最终 `finalActiveRecordCount = 0`、`finalIdentityCount = 0`、`finalHandleCount = 0`、`finalSignalCount = 0`、`finalScriptRecordCount = 0`、`finalObjectStoreCount = 0`、`teardownClosed = true`，零 Godot `ObjectDB` 实例泄漏与零脚本错误。
- **实测综合商业验收报告闭合**（`.generated-checks/windows-v8-canonical-commercial/combined-4e1b0e49-20261124/combined-canonical-report.json`，SHA256 `694f8f728a2e359dccf80ff038d9fc35ba2dc8731583f05a75296c8e1420fe46`，原性能报告保持未改写）：
  - **`canonicalMechanismMatrixClosed = true`**
  - **`commercialWorkloadsClosed = true`**
  - **`windowsCanonicalPerformanceClosed = true`**
  - **`longSessionAbsoluteMemoryClosed = true`**
  - **`windowsCanonicalCommercialClosed = true`**
  - **`blockers = []`**




