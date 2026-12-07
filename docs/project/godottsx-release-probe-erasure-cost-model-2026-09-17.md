# Windows V8 speed release 空诊断调用减法：设计、成本与实施计划

> 执行方式：按 executing-plans 在当前研发工作树顺序执行；用户已要求持续推进到必须授权测试的边界，不另建分支、不派代理、不提交。

**Goal:** 消除已经关闭的诊断功能在 speed release 中仍残留的跨翻译单元函数调用，不改变任何生命周期或分发语义。

**Architecture:** 仅把三个无参数、无返回值、release 函数体为空的内部 C++ 方法在对应配置下变成类内空定义，使调用方编译器能直接消除调用。probes 保留原计数实现；compact 和非 V8 注册表实现保留原路径。

**Tech Stack:** C++ / MSVC COFF / Node 离线审计 / Windows V8。

**Spec:** 本文第 1–4 节为本计划的设计与验收规范。

## 1. 已确认事实与 GodotJS 对照

**实测（源码与 COFF，不是耗时）：** 当前正式 DLL 为 `806e74cb952bfd0d6619f2a0b7d8ab15f8260c4e14ecc9991c198705eda12274`。原始 COFF 审计 `.generated-checks/v8-scalar-boundary-audit/release-probe-calls-1789605533136.json` 的 SHA 为 `4c9c3a92f1911c710692ca7c9100f58ea26d9d8d6d46bad7a28edd7bd052701e`。`note_v8_method_plan_build`、`note_v8_method_plan_dispatch`、`note_node_token_validation_after_callback` 的 release 函数体均为三字节 `c2 00 00`（RET 0），但仍分别有 1、8、6 个代码重定位引用；这是 15 个静态引用，不是每次调用 15 次。成功的零实参标量 callback 中确有后两者各一次调用。

**实测（范围排除）：** `note_native_slot_dispatch` 虽然 release 同样为空，但没有 release 代码引用，本次不改。`note_generated_method_dispatch` 和 `note_generated_property_dispatch` 有生产统计副作用，必须保留。当前 speed 零 Object 实参的调用后路径只验证 invocation lease / liveness，不再查询 Node Host 状态；不能继续用旧版 `query_binding_state` 解释当前普通调用差距。

**实测（参照源码）：** 当前参照 GodotJS 的 `_godot_object_method` 经 `MethodBind::call`，按实际 argc 构造 Variant 参数并转回 JS；GodotTSX 当前标量路径已经使用 generated scalar thunk + Host raw ptrcall，不能把“首次改用 typed dispatch”当方案。GodotJS receiver 通过内部字段及 `object_db_.has_object` 校验；GodotTSX 另有 runtime/generation/registry/class 证明和 invocation lease。两者安全协议与 Runtime 分离边界不同，这些步骤是否还能减少需要独立证明，本次不动。三个空 probe 调用不是架构所必需的安全成本，是关闭功能后未在调用方编译掉的实现冗余。

## 2. 成本与安全模型

### 2.1 技术路线为何不同（源码核验，不是组件耗时排序）

| 环节 | 当前参照 GodotJS | 当前 GodotTSX speed | 取舍与本次判断 |
| --- | --- | --- | --- |
| 方法元数据 | callback Data 直接保存 MethodBind 指针 | 私有 callback slot / immutable plan，校验 owner、epoch、kind 等 | Runtime 会话失效边界不同；不能仅凭指令更多就删 session 防线 |
| receiver | wrapper 内字段 + ObjectDB pointer membership | record 地址 / generation / runtime / class 证明，调用期 lease | 一方付对象表查找成本，一方付记录校验与 lease 成本；源码不能给两者纳秒排序 |
| 执行 | 普通 callback → MethodBind::call，实参数组与 Variant 返回 | 标量 callback → generated thunk → Engine Typed Host → raw ptrcall | GodotTSX 避免该路径通用 Variant 调用，但引入模块边界和生成代码；不是所有形状都自动更快 |
| 普通 Node 完成 | 普通方法 callback 无 Node ownership query | 当前 speed 零 Object 实参也无该 query，只保留 liveness | 不能再以旧查询作为当前 method_call 差距解释 |
| 非 Ref 对象管理 | bind_godot_object 的 external_rc 初值 1，非 Ref 分支不改它，wrapper 初始为 strong Global | JS-owned Node 按 attached 状态选 strong/weak，并有 GC / safepoint 收敛 | 用户要求自动孤儿回收，不能偷换成始终强保活以减少维护成本；该语义差异不证明它占当前方法耗时多少 |
| 本次空诊断 | 没有这三个 GodotTSX 私有 probe API | 关闭计数后仍跨 TU 调空函数 | 不产生任何契约价值，直接在对应 release 配置删除完整调用 |

源码锚点：GodotJS `bridge/jsb_object_bindings.cpp` 的 `_godot_object_method`、`bridge/jsb_type_convert.cpp` 的 `js_to_gd_obj`、`bridge/jsb_environment.cpp` 的 `bind_godot_object / bind_pointer / free_object`；GodotTSX `v8_typed_bindings.cpp` 的 `v8_direct_typed_zero_arg_scalar_method_call / refresh_v8_typed_node_tokens_after_native_call`、`v8_typed_object_arena.cpp` 的 `keep_wrapper_strong / refresh_js_owned_node_states_at_safepoint`。参照是本仓库已打补丁的固定源码，不冒充所有上游版本。当前自动孤儿回收合同不改；不是照抄另一套所有权协议。

### 2.2 本次减法

- **删除完整步骤：** 删除三个选定诊断方法的 release 调用及返回；标量成功路径删除其中两次。不删除它们前后的校验、生产统计、返回转换或 lease 析构。
- **通用性：** 在内部声明边界处理，覆盖所有引用它们的方法，不按 Node / getChildCount 或 benchmark 名称特判；不改生成 API 表。
- **线程 / ABA / 回收：** 原 release 方法无读写、无原子操作、无参数求值副作用。删除空调用不改变 C++ 原子同步关系；owner / generation / native_destroyed / lease 和回收逻辑原样保留。这证明的是本次等价减法，不是证明现有完整并发协议无缺陷。probes 仍保留 owner-thread 判断及计数。
- **包体：** 不增加生成入口、数据或缓存；实际 DLL 可能因对齐不变，必须报告字节差，不能用函数字节直接预测整个包体。
- **平台：** Windows V8 speed release 是唯一构建验收对象。注册表变化由 `defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED && !GODOTTSX_ENABLE_TEST_PROBES` 限定；V8 arena 方法本就位于 speed 条件内。Android 若未来选择同一配置会采用同一编译规则，但未验证；微信、抖音维持冻结，不假定其 JIT / Fast API 能力，不构建、同步或验收。compact / 非 V8 注册表分支不改；本轮不宣称新 compact 二进制通过。
- **维护：** 两个注册表方法与一个 arena 方法，各一组声明 / 定义条件。用真实 release/probes COFF 和现有非计时诊断验收，防止未来计数关闭却残留调用或误删 probes。无新公共 C ABI，无用户配置项。
- **Amdahl：** 删除部分占原总耗时的 p 未知，理想上限为 `1 / (1-p)`。不能从两次调用、15 个引用或三个字节推导纳秒，更不能声称解释 26.8% 差距。
- **参照补齐后价值：** 这项是实现卫生修复，不是产品护城河。产品价值仍需构建 / 诊断 / 热重载 / 稳定性及可选包体模式分别验收，不用这项宣称通用领先。

## 3. 全局边界

main 保持 `c17d284652206d48a49c8a8095776f5898c6d383`；只在现有脏研发树增量编辑。禁止改引擎、Host、GC 协议、identity 或 lease；禁止新缓存、per-API 特调。最新正式 run 仍为 `windows-v8-canonical-mechanisms-20260916T122254Z-36172`。本计划不含正式 benchmark，不能继承其成绩到新 DLL。

## 4. 实施与验收

涉及文件：

- 修改 `native/godottsx_runtime/core/godottsx_typed_binding_registry.h/.cpp`：两个注册表方法的限定配置空内联定义。
- 修改 `native/godottsx_runtime/backends/v8/v8_typed_object_arena.h/.cpp`：一个 arena 方法的 release 空内联定义。
- 新建 `tests/v8-release-probe-codegen-regression.cjs`：消费真实 COFF 审计报告，release 不得存在三个诊断调用引用；probes 必须仍有非空实现和引用。
- 复用 `.generated-checks/v8-native-cost-tools/audit-release-probe-calls.cjs` 解析已构建对象文件，不启动 Runtime、不计时。

- [x] 先运行代码生成回归对照旧报告，因 release 仍有 1 / 8 / 6 处空 probe 引用而失败（不是输入缺失）。
- [x] 只修改上述四个 Runtime 文件。注册表 release 定义使用 `#if defined(GODOTTSX_WITH_V8) && GODOTTSX_NATIVE_CALL_SPEED && !GODOTTSX_ENABLE_TEST_PROBES`，其余声明和 cpp 定义互补；arena 复用已有 speed 外层条件，probes 与 release 分支互补。
- [x] 执行相关既有静态回归；构建 Windows speed release 和 test-probes，不构建其它平台。
- [x] 重跑离线 COFF 审计和回归：三个 release 代码引用为 0，probes 非空计数实现和引用保留；生产计数与受检 lease / Host 机器码一致，release DLL 减少 512 bytes。追加最终链接 DLL 完整函数匹配，证明两次空调用真实存在于旧 DLL、消失于新 DLL。
- [x] 分拆执行 `test:v8-speed-correctness` 的全部组成项，并执行 `npm run validate:windows-v8-canonical-admission -- --binding-profile=speed`，均通过且确认实际消费新 DLL。有限非计时用例不扩大为商业长期会话证明。
- [x] 回填状态文档与产物哈希；到正式 benchmark 授权边界停止，不自行补样，不提交或合并。

## 5. 未验证项

新 DLL 的正式性能、独立纳秒收益、其它负载变化、长期会话均未验证。只有完成上述证据才能称“空调用已删除并通过限定非计时回归”，不能称“已经追平”。

## 6. 执行结果

**实测：** 第 4 节已完成。release 为 `7bd7e316…`，test-probes 为 `3a486578…`；计数 API 调用删除且原计数版保留，原安全 / 生命周期协议未改。完整哈希、机器码差、非计时用例与准入证据集中见 [当前状态第七十八节](windows-v8-runtime-status.md#七十八2026-09-17-release-空诊断调用删除与限定非计时验收) 和 [验收清单](../../.generated-checks/v8-scalar-boundary-audit/acceptance-1789607183841.json)。未启动正式 benchmark。

## 7. 随后单次授权的正式结果（2026-09-17）

**实测：** 用户随后批准一次正式 benchmark，run `windows-v8-canonical-mechanisms-20260917T011341Z-7536` 完整结束。method_call 比值 1.2681→1.1633，当前 upper 1.2203；GodotTSX 绝对均值 120.562→116.570 ns（下降约 3.31%），GodotJS 95.289→100.322 ns（增加约 5.28%）。scene_churn=1.5207、object_create_free=1.3539，整体仍未通过。完整证据与 25 场景跨轮对照见 [当前状态第七十九节](windows-v8-runtime-status.md#七十九2026-09-17-空诊断调用减法单次正式-speed-结果)。

**由实测推导：** 本次消除真实冗余的机器码证明成立，但不能把跨轮比值改善全部归因于该改动，不能宣称整体追平。独立纳秒收益、其它负载波动原因和长期会话仍未验证。该单次正式授权已消耗，没有重跑或补样。
