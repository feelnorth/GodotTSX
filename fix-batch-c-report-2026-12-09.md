# C 批交付报告（2026-12-10）

第 12 节复核更正了 E5 的计数口径。下文的 84 项指默认模式，审核者在 `fe86cae4` 逐项运行的 27 个编译模式中有 13 个失败。R11 对独立接收者的 3,702 个行为用例重新编译并执行。收尾提交、逐项复测及官方宿主结果见[C 批收尾报告](fix-batch-c-closeout-2026-12-10.md)。

基线与范围：B 批终审通过提交为 `cd2fefbd`，本报告覆盖 C 批全部工作项（`C15` 含补充与补充二、`C16`、`P3`、`E3`、`E4`、`E5` 含补充至补充七）以及第 5 节门禁验证结果。

---

## 1. 提交列表（`cd2fefbd..HEAD`）

1. `0d6744ec` — `E4 记录帧时间测量及 E5 回收边界复核`
2. `4cbc30cf` — `C15 Clear published Host identity before advancing record generation`
3. `e5295984` — `E5 Check current arena, scalar callbacks and typed input contracts`
4. `e0882dba` — `E5 Verify current exception mapping, receiver leases and zero-argument callbacks`
5. `09c3b0ff` — `Record C15 verification and explicit disposal behavior after generation exhaustion`
6. `777f38f6` — `C15 Reject explicit JS free on an exhausted arena before destruction`
7. `44bcf2c9` — `Verify AOT link inputs against the shipping build and record stamped artifact provenance`
8. `518a0a90` — `Generate typed Godot calls and hoist decoded constants for hot gdclass methods`
9. `7bb2528c` — `Record C15 explicit free results and the deferred disposal admission finding`
10. `6e2b54d9` — `Reject JS queueFree before issuing a disposal ticket on exhaustion`
11. `3607760b` — `Exercise current destroy paths against the isolated behavioral reference`
12. `70665cc5` — `P3 Measure 1000-node frame times and numeric loops in paired Windows exports`
13. `a4716d13` — `C15 Install verified runtime builds and record the 13-variant provenance check`
14. `eea1c77b` — `Count each generated Host method or property cache once`
15. `b473bebc` — `E5 Verify Host accessors and V8 value completion against current source`
16. `18bd910e` — `E5 Remove whole-source hash locks and verify lease epoch and busy-first wipe`
17. `b68a0aea` — `C16 Remove per-call shipping security tick from C++20 gdclass dispatch`
18. `ac00c3b7` — `C16 Install verified 13-variant runtime builds and record 93.347 milestone`
19. `c88af92d` — `E5 同步 binding-plan 探针现行计数合同与官方 Godot 验证宿主回退`
20. 本交付报告定稿提交（仅修改 `fix-batch-c-report-2026-12-09.md`；`fix-work-order-2026-12-08.md` 按要求保留未提交状态）。

---

## 2. 逐项说明

### 2.1 `C15`（含补充、补充二）：记录 generation 用尽时的 Host 绑定清零与 JS `free()` / `queueFree()` 拒绝

- **状态**：已修复。
- **改动文件**：
  - `native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp`
  - `native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp`
  - `tests/v8-arena-recycle-regression.py`
  - `tests/fixtures/v8-arena-recycle.cpp`
  - `tests/fixtures/v8-arena-explicit-free.cpp`
  - `tests/fixtures/v8-arena-queue-free.cpp`
  - `tests/v8-typed-object-arena-regression.cjs`
  - `package.json`（将 `python tests/v8-arena-recycle-regression.py` 接入 `test:v8-speed-correctness`）
- **新增/更新的测试**：
  - `tests/v8-arena-recycle-regression.py`：从当前生产源码直接提取 `recycle_record_on_owner_thread`、`dispose_validated_receiver`、`v8_free_direct_typed_godot_object`、`dispatch_v8_generated_destructive_method` 等函数，使用 MSVC 编译 `compact`（`GODOTTSX_NATIVE_CALL_SPEED=0`）与 `speed`（`GODOTTSX_NATIVE_CALL_SPEED=1`）独立可执行用例，不使用任何反向补丁链。
  - `tests/v8-typed-object-arena-regression.cjs`：直接读取当前源码校验清零顺序（先清 `host_binding_runtime_id` 等字段，再 `advance_generation`）。
- **修复内容**：
  1. **主项（`4cbc30cf`）**：在 `V8TypedObjectArena::recycle_record_on_owner_thread` 完成可选 detach 之后、`advance_generation` 之前，对 `already_detached_and_cleared == false` 与 `true` 两条路径无条件执行 `host_binding_runtime_id.store(0, memory_order_release)`、`host_binding_generation.store(0, memory_order_release)`、`direct_native_release_confirmed = false`、`host_object_key = 0`，并保留 `reset_record_for_free_list` 内的同名清零。
  2. **补充（`777f38f6`）**：在 `dispose_validated_receiver` 开头检查对象区耗尽（`generation_exhausted` / `runtime_epoch_exhausted`），JS 显式 `free()` 在耗尽状态下立即走普通 receiver 失效路径返回 `JSB_OBJECT_DISPOSED`，销毁替身调用次数为 0，不读取 `last_signal_lifecycle_failure()` 残留错误；内部 teardown、GC 回收与原生销毁队列排空不受影响。
  3. **补充二（`6e2b54d9`）**：在 `dispatch_v8_generated_destructive_method` 开头、`prepare_disposal_ticket` 取票之前检查对象区耗尽状态，耗尽时直接返回 `JSB_OBJECT_DISPOSED`，票据准入与销毁调用次数均为 0；内部 `dispose()` 共用的 `prepare_disposal_ticket` 保持不变。
- **测试命令与输出摘录（先失败、后通过）**：
  - 修复前：
    - 回收耗尽路径（`initial=4294967295`）在 `advance_generation` 处提前返回，保留旧 `host_id=7 / host_generation=4294967295 / key=42 / confirmed=1`，用例退出 `1`；
    - 显式 `free()` 在 `exhausted=1` 时仍进入销毁替身（`destroy_calls=1`），退出 `1`；
    - `queueFree()` 在 `exhausted=1` 时普通 receiver 准入拒绝但 `prepare_disposal_ticket` 通过（`accepted=1`），退出 `1`。
  - 修复后运行 `python tests/v8-arena-recycle-regression.py`（退出 `0`，共 22 组执行矩阵全部 `PASS`）：
    ```text
    already_detached=0 initial=11 host_id=0 host_generation=0 key=0 confirmed=0 generation=12 exhausted=0 free=1 PASS
    already_detached=0 initial=4294967295 host_id=0 host_generation=0 key=0 confirmed=0 generation=0 exhausted=1 free=0 PASS
    already_detached=1 initial=11 host_id=0 host_generation=0 key=0 confirmed=0 generation=12 exhausted=0 free=1 PASS
    already_detached=1 initial=4294967295 host_id=0 host_generation=0 key=0 confirmed=0 generation=0 exhausted=1 free=0 PASS
    speed=0 exhausted=1 ref=0 destroy_succeeds=1 method_error=JSB_OBJECT_DISPOSED free_error=JSB_OBJECT_DISPOSED destroy_calls=0 signal_error_reads=0 PASS
    speed=1 exhausted=1 ref=0 destroy_succeeds=1 method_error=JSB_OBJECT_DISPOSED free_error=JSB_OBJECT_DISPOSED destroy_calls=0 signal_error_reads=0 PASS
    speed=0 exhausted=1 stable_callback=0 accepted=0 error=JSB_OBJECT_DISPOSED ticket_calls=0 destroy_calls=0 PASS
    speed=1 exhausted=1 stable_callback=1 accepted=0 error=JSB_OBJECT_DISPOSED ticket_calls=0 destroy_calls=0 PASS
    ```
  - 使用官方 Godot 4.6.2 运行 `node tests/run-engine-object-host-arena-validation.cjs` 与 `node tests/run-engine-object-host-arena-validation.cjs --binding-profile=speed` 均退出 `0`。

---

### 2.2 `C16`：`@gdclass` C++20 实例派发移除逐次调用的 shipping 安全扫描计数

- **状态**：已修复。
- **改动文件**：
  - `native/godottsx_runtime/godot/godottsx_script_instance.cpp`（第 471–476 行 `call_func`、第 943–947 行 `notification_func`）
  - `tests/gdclass-aot-shipping-tick-regression.cjs`
  - `tests/gdclass-aot-position-benchmark.cjs`
  - `package.json`（将 `tests/gdclass-aot-shipping-tick-regression.cjs` 接入 `test:high-performance-path-gates`，由 `npm test` 调用）
- **新增/更新的测试**：
  - `tests/gdclass-aot-shipping-tick-regression.cjs`：通过 `tests/helpers/current-cpp-definition.cjs` 提取当前源码函数体，静态断言 `call_func` 和 `notification_func` 的 C++20 分支不调用 `godottsx_periodic_shipping_security_tick()`、派发前保留 `godottsx_is_shipping_security_tripped()`（触发后 `call_func` 返回 `GDEXTENSION_CALL_ERROR_INVALID_METHOD`、`notification_func` 直接 `return`），且 `GodotTSXScriptLanguage::_frame` 在 `#if GODOTTSX_SHIPPING` 下继续调用 `godottsx_periodic_shipping_security_tick()`；含 4 项破坏反例。
  - `tests/gdclass-aot-position-benchmark.cjs`：为 `--control` 对照场景补上与主场景一致的 `Cpp20 <= V8` 帧间隔中位数门禁断言。
- **按代码核实的两类工程每帧计数次数与重扫描间隔**：
  `godottsx_periodic_shipping_security_tick()`（`native/godottsx_runtime/core/godottsx_bundle_crypto.cpp:3869`）本身未做任何改动，仍保持每 **64 次调用**触发一次重扫描（调试器标志、模块与代理篡改 / 按需 `WinVerifyTrust`、轮流代码段哈希、AOT 代码段完整 SHA256）及 `urgent_wintrust` 立即扫描。全库现存 4 处帧级调用点：
  1. `GodotTSXScriptLanguage::_frame()`（`godottsx_script_language.cpp:877`）：Godot 主循环每帧调用 1 次。
  2. `GodotTSXRuntime::tick_language_frame()`（`godottsx_runtime.cpp:6323`）：仅当 `default_runtime != nullptr && initialized` 时由 `_frame()` 每帧调用 1 次。
  3. `GodotTSXRuntime::_notification(NOTIFICATION_PROCESS)`（`godottsx_runtime.cpp:9179`，`speed` 公共目标）或 `GodotTSXRuntime::_process(double)`（`godottsx_runtime.cpp:1718`，`compact`）：仅当场景树中存在已初始化且开启处理的 `GodotTSXRuntime`（发版名 `GdNativeCoreNode`）节点时每帧调用 1 次。
  - **第一类：有 V8 脚本的工程（或混有 V8 与 C++20 类的工程）**
    - 标准零运行时节点工程（V8 实例经 `resolve_runtime_node` 创建语言托管 `default_runtime`，不在场景树内）：每帧触发 `_frame`（1 次）+ `tick_language_frame`（1 次）= **2 次/帧**，固定每 **32 帧**（60 FPS 下约 0.53 秒）做 1 次重扫描。
    - 场景树中显式放置 `GodotTSXRuntime` / `GdNativeCoreNode` 节点的工程：若未使用 `default_runtime`，每帧触发 `_frame`（1 次）+ 场景节点 `_notification` / `_process`（1 次）= **2 次/帧**（每 **32 帧**重扫描 1 次）；若同时创建了 `default_runtime`，则加上 `tick_language_frame` 共 **3 次/帧**（每 **64 / 3 ≈ 21.3 帧**重扫描 1 次）。
    - 每帧计数为常数（2–3 次），与 C++20 或 V8 节点数量无关。
  - **第二类：只有 C++20 类的工程（如 P3 的 C++20 发版包，且场景中未显式放置 `GodotTSXRuntime` 节点）**
    - 所有 `@gdclass` 实例均绑定 `native_aot_vtable != nullptr`，不调用 `resolve_runtime_node()`，因此 `default_runtime` 保持 `nullptr`。
    - 每帧仅 `GodotTSXScriptLanguage::_frame()` 计数 **1 次**，固定每 **64 帧**（60 FPS 下约 1.07 秒）做 1 次重扫描（修复前 1000 节点每帧计数约 2001 次、每帧做约 31.3 次重扫描）。
- **测试命令与输出摘录（先失败、后通过）**：
  - 修复前（`a4716d13` 产物，机器无构建任务）：
    - `node tests/gdclass-aot-position-benchmark.cjs --measure-only`：C++20 帧间隔 p50 `51.880 ms` > V8 `3.924 ms`，退出 `1`。
    - 对修复前 `--control` 数据应用新断言：C++20 帧间隔 p50 `53.590 ms` > V8 `3.131 ms`，断言失败（退出 `1`）。
  - 修复并完成 13 变体重编后（`ac00c3b7` 产物，机器无任何编译/导出任务）：
    - `node tests/gdclass-aot-shipping-tick-regression.cjs`：
      ```text
      C16 shipping security tick frequency gate passed: C++20 instance dispatch checks tripped flag only; frame-level periodic ticks retained.
      ```
    - `node tests/gdclass-aot-position-benchmark.cjs --measure-only`：退出 `0`（见 2.3 节完整数据表）。
    - `node tests/gdclass-aot-position-benchmark.cjs --control --measure-only`：退出 `0`（见 2.3 节完整数据表）。

---

### 2.3 `P3`：`@gdclass` C++20 引擎访问缓存 `MethodBind` + `ptrcall` 与热路径常量解码外提

- **状态**：已修复。
- **改动文件**：
  - `tools/godottsx-aot/aot-eligibility-and-gdclass-compiler.cjs`（`518a0a90`）
  - `tests/gdclass-aot-hot-path-regression.cjs`
  - `tests/gdclass-aot-position-benchmark.cjs`
  - `package.json`（将 `tests/gdclass-aot-hot-path-regression.cjs` 接入 `test:breakthrough-trifecta`）
- **新增测试**：
  - `tests/gdclass-aot-hot-path-regression.cjs`：校验生成的 `@gdclass` C++20 代码对引擎方法和属性 getter/setter 按类静态缓存 `MethodBind*` 并使用 `ptrcall`（不再调用 `Object::get`/`set`/`callv` 反射），循环体及每帧生命周期方法不包状态机、不在循环内做 `volatile` 常量解码，常量解码全部外提到函数入口。
  - `tests/gdclass-aot-position-benchmark.cjs`：导出配对的 Windows speed 发版包（同一 1000 节点场景，分别晋升 0 个或 1 个 `@gdclass` 类），支持主场景（读写 `Node3D.position` + 调用 `translate` + $10^6$ 次数值循环）与 `--control` 对照场景（仅对字段 `ticks += 1` + $10^6$ 次数值循环）。
- **测量方法与修复前后测量数字**：
  - **方法**：每个进程预热 20 帧、采样 100 帧，按 `V8 → C++20 → C++20 → V8` 交替运行 4 个进程（每条路径汇总 200 个帧样本与 20 次 $10^6$ 迭代数值循环样本），测量期间本机无原生编译或导出任务；同时核对全部 1000 个节点的最终坐标 / `ticks` 计数以及数值循环返回值 `124999875000`。
  - **测量结果对比（单位：ms）**：

| 阶段 | 场景 | 路径 | 帧间隔 p50 / p95 | 回调区间 p50 / p95 | $10^6$ 数值循环 p50 / p95 | `--measure-only` 退出码 |
| :--- | :--- | :--- | ---: | ---: | ---: | :---: |
| C16 修复前（`a4716d13`） | 主场景（读写 `position` + `translate`） | V8 | 3.924 / 9.284 | 3.884 / 8.751 | 1.162 / 1.507 | — |
| C16 修复前（`a4716d13`） | 主场景（读写 `position` + `translate`） | C++20 | 51.880 / 63.880 | 51.842 / 63.846 | 1.294 / 1.318 | `1`（未通过） |
| C16 修复前（`a4716d13`） | 对照场景（`ticks += 1`） | V8 | 3.131 / 5.674 | 3.035 / 5.538 | 1.081 / 1.236 | — |
| C16 修复前（`a4716d13`） | 对照场景（`ticks += 1`） | C++20 | 53.590 / 67.132 | 53.509 / 67.096 | 1.296 / 1.371 | 旧版无断言（加断言后为 `1`） |
| **C16 修复并重编后（`ac00c3b7`）** | **主场景（读写 `position` + `translate`）** | **V8** | **3.730 / 5.414** | **3.696 / 4.458** | **1.126 / 1.280** | — |
| **C16 修复并重编后（`ac00c3b7`）** | **主场景（读写 `position` + `translate`）** | **C++20** | **0.538 / 0.970** | **0.532 / 0.891** | **1.304 / 1.335** | **`0`（通过，快 6.93×）** |
| **C16 修复并重编后（`ac00c3b7`）** | **对照场景（`ticks += 1`）** | **V8** | **3.166 / 5.895** | **3.105 / 5.410** | **1.076 / 1.379** | — |
| **C16 修复并重编后（`ac00c3b7`）** | **对照场景（`ticks += 1`）** | **C++20** | **0.053 / 0.121** | **0.049 / 0.074** | **1.299 / 1.342** | **`0`（通过，快 59.7×）** |

  - 汇总证据文件：`.generated-checks/gdclass-aot-position-benchmark/summary.json`、`.generated-checks/gdclass-aot-callback-control/summary.json`。

---

### 2.4 `E3`：单体重链接（Monolithic Link）的指纹校验、provenance 落盘与工具链文档

- **状态**：已修复。
- **改动文件**：
  - `tools/godottsx-aot/link-monolithic-native-runtime.cjs`
  - `tools/godottsx-aot/read-scons-link-inputs.py`
  - `tools/godottsx-cli/godottsx-cli.cjs`
  - `doc/zhcn/06_performance_and_aot.md`
  - `tests/aot-link-inputs-regression.cjs`
  - `package.json`（将 `tests/aot-link-inputs-regression.cjs` 接入 `test:breakthrough-trifecta`）
- **新增测试**：
  - `tests/aot-link-inputs-regression.cjs`：校验目标文件缓存目录拒绝过期指纹/不匹配的 `.sconsign.dblite`、篡改任一 `.obj`/`.os` 哈希必报错，以及重链接产物必写出完整 `.provenance.json`。
- **修复与实机导出核验**：
  1. `link-monolithic-native-runtime.cjs` 不再仅按目录修改时间盲选 `config-*`，而是校验基础 shipping 库 provenance 的 `sourceFingerprint` / `inputFingerprint`，并通过 `read-scons-link-inputs.py` 解析 `.sconsign.dblite` 逐个核对全部链接目标文件的 SHA256。
  2. 单体重链接完成后，在最终产物旁写出配套 `.provenance.json`（记录基础 shipping 库路径与 SHA256、`sourceFingerprint`、全部基础目标文件 SHA256、本次生成的 AOT 编译单元哈希及最终 `artifactSha256`）。
  3. `doc/zhcn/06_performance_and_aot.md` 已补充发版机器启用原生 AOT 所需的工具链说明（Windows 导出需 MSVC Build Tools 与 Python；Android 导出需 Android NDK 与 Python）。
  4. 在最终 `ac00c3b7` 原生产物（`sourceFingerprint = d749e6c8e5deda4b9a4bd618febcac360cf964ce430f5ea958f0729a7d8a0bbf`）上端到端重新导出 Windows speed 与 Android compact arm64 工程，复算全部 65 个基础目标文件、基础发版库与最终重链接库 SHA256，全部一致（记录于 `.generated-checks/batch-c-20261209/e3-final-summary.json`）：

| 平台 | 基础 shipping 产物 SHA256 | 重链接最终 DLL / APK 内 SO SHA256 | 整包 APK SHA256 | 核验目标文件数 |
| :--- | :--- | :--- | :--- | ---: |
| Windows speed | `51ea567995ed8f89e3d5a718da0a6562938b3264fcc84a6dc60b6c0bbc9e4cbb` | `32f00dab1e72c1dfe64ff69a21de3450ad3560d2cf865b0575884927baa3b9ec` | — | 65 |
| Android compact arm64 | `d42600c4516506b09fef329075ba0eed70fafc2ba0770ee674f7f5f64b0c5fe3` | `c81296fcf721833f4fd8d02a88d6acf6737830b0e00c47a0dac7b4f177622f22` | `7b2ca6d78bdf2e6a446222ba6cda13e0f9a7a5c8e17bb0cee9b2c05fa6221754` | 65 |

---

### 2.5 `E4`：shipping 与 release 构建的 60 秒帧时间分布（只测量、只报告）

- **状态**：已完成测量并报告（按要求未为 E4 修改生产代码；E4 背景中“AOT 实例每次调用也会触发周期检查”已由 C16 单独确认并经用户授权修复）。
- **测量方法**：
  - 同一场景在根节点下创建 $N=100$ 或 $N=1000$ 个挂载 `Moving.ts` 的节点，每个节点在 `_process` 中对导出字段 `ticks` 加一（禁用类 AOT，纯 V8 执行）。
  - 预热 5 帧后按 `Time.get_ticks_usec()` 连续采集至少 60 秒的相邻帧间隔；结束时核对所有节点的 `ticks` 最小值与最大值相等。分位数取排序后第 $\lceil p \times \text{帧数} \rceil$ 个样本。
- **测量结果（Windows V8 speed）**：

| 运行方式 | 节点数 $N$ | 采样秒数 | 帧间隔样本数 | 每节点回调计数 | p50 (ms) | p95 (ms) | p99 (ms) | 最大 (ms) |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| release | 100 | 60.008 | 6,903 | 6,908 | 7.376 | 15.728 | 26.021 | 197.162 |
| shipping | 100 | 60.003 | 8,693 | 8,698 | 6.900 | 6.943 | 7.862 | 25.291 |
| release | 1,000 | 60.067 | 314 | 319 | 180.189 | 248.571 | 344.109 | 412.302 |
| shipping | 1,000 | 60.001 | 8,695 | 8,700 | 6.898 | 6.933 | 7.000 | 17.096 |

- **尖峰周期性与测量条件说明**：
  - 定义尖峰为严格大于本组 p99 的帧。shipping 两组各有 86 个尖峰；按 64 帧取模，最密集相位各仅有 6 个，间隔恰好 64 帧的尖峰对分别为 1 对（$N=100$）与 0 对（$N=1000$）。纯 V8 shipping 路径下未观察到显著的 64 帧尖峰周期（与 C16 代码分析一致：纯 V8 工程每帧仅触发 2 次帧级 tick，约 32 帧才执行一次扫描，单次扫描耗时远低于帧周期；而此前 C++20 `@gdclass` 慢是因为 1000 节点每帧触发 2000 次 tick、约 31 次重扫描/帧）。
  - release 组使用官方 Godot 4.6.2 控制台编辑器 headless 加载开发包（含编辑器宿主与开发期观测开销，且测量当时机器另有导出负载）；shipping 组使用 `export-windows`（禁用类 AOT）导出的官方发版模板与加密字节码包。原始逐帧微秒数据保存在 `.generated-checks/batch-c-20261209/e4-{release,shipping}-{100,1000}.json`。

---

### 2.6 `E5`（含补充至补充七）：移除锁定整份生产源码的反向补丁链与 SHA256 哈希断言

- **状态**：已修复。
- **修改前的复现失败输出**：
  - 基线及 B 批交付后，`npm test` 与 `npm run test:v8-speed-correctness` 均停在反向补丁链对整份生产源码（`v8_typed_object_arena.h`、`v8_typed_bindings.cpp` 等）的 `sourceSha256` / `afterNormalizedSha256` 断言上；解除前几层哈希锁后，还依次暴露出：
    - `node tests/engine-typed-host-regression.cjs`：`AssertionError [ERR_ASSERTION]: Every Host cache site must be classified as a method or property accessor. 69360 !== 34680`（补充三）；
    - `node tests/v8-zero-argument-completion-regression.cjs --compile`：旧夹具在对象区用尽（用例 13）及仅替身 `arena_runtime_id` 递增（用例 4）处退出 `41`（补充四、补充五）；
    - `node tests/v8-method-plan-regression.cjs`：硬编码 `V8DirectTypedMethodData` 字段数为 12，未区分 3 个派生字段（补充六）；
    - `node tests/v8-session-lifetime-regression.cjs`：`dispose_runtime_internal` 与 `teardown_backend_session` 首句为 `wipe_staged_protected_modules()` 而非 `if (reject_v8_session_mutation(...))`（补充七）；
    - `node tests/run-v8-fast-api-dispatch-diagnostic.cjs --mode=binding-plan --runtime=test-probes`：旧报告适配器在 `compact` 下误加 `pureCalls` 次 `callbackContextValidationCount`，`speed` 下未计入 93.281 的 `receiverTurnPinAdmissionReuseCount` 与 `child.getParent()` 零参借用对象直接槽的 2 个 turn pin。

- **删除的文件清单（共 63 个文件；无回归测试入口被删成空文件，`package.json` 的 npm 入口名称全部保持不变）**：
  - **删除的反向补丁 / 历史归档读取辅助脚本（41 个，`tests/helpers/`）**：
    1. `tests/helpers/engine-typed-host-vararg-source.cjs`
    2. `tests/helpers/generated-object-variant-source.cjs`
    3. `tests/helpers/sealed-json-text.cjs`
    4. `tests/helpers/v8-call-single-admission-fixture.cjs`
    5. `tests/helpers/v8-callable-nil-completion-source.cjs`
    6. `tests/helpers/v8-callback-scope-completion-source.cjs`
    7. `tests/helpers/v8-closed-value-inputs-legacy-fixture-reader.cjs`
    8. `tests/helpers/v8-closed-value-inputs-source.cjs`
    9. `tests/helpers/v8-constructor-callback-publication-fixture.cjs`
    10. `tests/helpers/v8-constructor-callback-publication-source.cjs`
    11. `tests/helpers/v8-engine-return-materialization-legacy-reader.cjs`
    12. `tests/helpers/v8-engine-return-materialization-source.cjs`
    13. `tests/helpers/v8-identity-delete-source.cjs`
    14. `tests/helpers/v8-independent-call-retention-source.cjs`
    15. `tests/helpers/v8-indexed-callback-data-fixture.cjs`
    16. `tests/helpers/v8-journal-strategy-source.cjs`
    17. `tests/helpers/v8-method-callback-payload-fixture.cjs`
    18. `tests/helpers/v8-method-callback-payload-source.cjs`
    19. `tests/helpers/v8-method-post-call-capture-source.cjs`
    20. `tests/helpers/v8-name-immediate-copy-source.cjs`
    21. `tests/helpers/v8-native-call-transport-fixture.cjs`
    22. `tests/helpers/v8-native-call-transport-source.cjs`
    23. `tests/helpers/v8-object-return-boundary-source.cjs`
    24. `tests/helpers/v8-object-token-boundary-fixture.cjs`
    25. `tests/helpers/v8-object-token-boundary-source.cjs`
    26. `tests/helpers/v8-object-token-index-fixture.cjs`
    27. `tests/helpers/v8-object-token-index-source.cjs`
    28. `tests/helpers/v8-owned-value-completion-source.cjs`
    29. `tests/helpers/v8-pair-context-source.cjs`
    30. `tests/helpers/v8-raw-destroy-once-source.cjs`
    31. `tests/helpers/v8-registered-method-data-fixture.cjs`
    32. `tests/helpers/v8-required-object-frontend-fixture.cjs`
    33. `tests/helpers/v8-required-object-native-transport-fixture.cjs`
    34. `tests/helpers/v8-required-object-pin-attempt-fixture.cjs`
    35. `tests/helpers/v8-required-object-projection-fixture.cjs`
    36. `tests/helpers/v8-required-object-projection-source.cjs`
    37. `tests/helpers/v8-required-object-projection-transport-fixture.cjs`
    38. `tests/helpers/v8-static-required-object-source.cjs`
    39. `tests/helpers/v8-turn-pin-capacity-source.cjs`
    40. `tests/helpers/v8-unary-object-completion-source.cjs`
    41. `tests/helpers/v8-zero-argument-completion-source.cjs`
  - **删除的封存源码哈希与反推补丁夹具（22 个，`tests/fixtures/`）**：
    1. `tests/fixtures/v8-callback-scope-completion-source.json`
    2. `tests/fixtures/v8-closed-value-inputs-source.json`
    3. `tests/fixtures/v8-constructor-callback-publication-source.json`
    4. `tests/fixtures/v8-engine-return-materialization-source.json`
    5. `tests/fixtures/v8-identity-delete-source.json`
    6. `tests/fixtures/v8-independent-call-retention-source.json`
    7. `tests/fixtures/v8-indexed-callback-data-baseline.json`
    8. `tests/fixtures/v8-indexed-callback-data-line-endings.json`
    9. `tests/fixtures/v8-journal-strategy-baseline.json`
    10. `tests/fixtures/v8-method-callback-payload-source.json`
    11. `tests/fixtures/v8-native-call-transport-source.json`
    12. `tests/fixtures/v8-native-name-input-baseline.json`
    13. `tests/fixtures/v8-object-return-boundary-source.json`
    14. `tests/fixtures/v8-object-token-boundary-source.json`
    15. `tests/fixtures/v8-object-token-index-source.json`
    16. `tests/fixtures/v8-owned-value-completion-source.json`
    17. `tests/fixtures/v8-raw-destroy-once-source` 对应旧反推改由独立参考头文件 `tests/fixtures/v8-raw-destroy-reference.inc` 替代；删除 `tests/fixtures/v8-raw-args-transport-baseline.json`
    18. `tests/fixtures/v8-required-object-projection-source.json`
    19. `tests/fixtures/v8-static-required-object-source.json`
    20. `tests/fixtures/v8-turn-pin-capacity-source.json`
    21. `tests/fixtures/v8-unary-object-completion-source.json`
    22. `tests/fixtures/v8-zero-argument-completion-source.json`

- **新增的当前源码读取与编译辅助文件**：
  - `tests/helpers/current-cpp-definition.cjs`、`tests/helpers/current-v8-files.cjs`、`tests/helpers/msvc-fixture-environment.cjs`
  - 独立 MSVC 行为测试与非反推参考头文件：`tests/fixtures/v8-independent-call-retention.cpp`、`tests/fixtures/v8-owned-value-completion.cpp`、`tests/fixtures/v8-identity-map-reference.inc`、`tests/fixtures/v8-native-value-copy-reference.inc`、`tests/fixtures/v8-raw-destroy-reference.inc`、`tests/fixtures/v8-unary-object-completion-reference.inc`

- **保留的回归测试中删除与修改的断言汇总**：
  1. **全部 80 个迁移的静态/独立编译源码测试**（完整名单见下文末尾加注释检验列表）：
     - **删除**：全部对整份生产 C++ 文件或翻译单元做 `sourceSha256` / `afterNormalizedSha256` / `historicalBytes()` / `restore()` 逐字节比较的断言、仅在反推历史源码上成立的旧分支断言，以及仅用于证明整份文件哈希锁生效的字节篡改反例。
     - **保留并改为直接读取当前源码**：函数签名与结构性质断言、禁止 `thread_local` / 禁止二次查找 / 精确调用点数量断言，以及全部语义破坏反例（在当前提取出的函数体上注入语义破坏并断言被行为/结构门禁拒绝）。
  2. **补充（93.189 → 93.281 临时 receiver 保活合同变化）**：
     - 文件：`tests/v8-independent-call-retention-regression.cjs`、`tests/helpers/v8-independent-call-retention-fixture.cjs`、`tests/fixtures/v8-independent-call-retention.cpp`。
     - 变化说明：93.189“首用未 pin receiver 零 lease”已被 93.281 的 `receiver_turn_record_seen_before` 复用准入策略取代。测试改为直接编译当前回调，断言：**首用且未 pin 的 receiver** 在调用期间持有恰好 `1` 个 lease、返回（含全部错误与提前返回分支）后归 `0`；**本回合复用且已 pin 的 receiver** 在调用期间 lease 峰值为 `0`；保留别名检测、`UINT32_MAX` 饱和拒绝、入口否决、借用返回继续持有与失效记录拒绝；删除依赖旧源码的 `restore-lease` 反例，`lost-alias`、`lost-entry-veto`、`lost-overflow`、`lost-borrowed-retention` 等破坏反例全部作用在当前源码上并被拒绝。已在 `docs/project/windows-v8-runtime-status.md` 末尾里程碑写明该合同替代关系。
  3. **补充二（删除依赖已丢失 10 月 `artifacts/` 历史归档的检查）**：
     - 同时删除 `tests/SKILL.md` 第 34 行对 `artifacts/windows-v8-engine-return-materialization/20261028-01/source-reader-bootstrap.cjs` 的说明。
     - 四个保留测试中删除的历史归档读取及其原引用路径：
       - `tests/v8-engine-return-materialization-regression.cjs`：原读取 `artifacts/windows-v8-engine-return-materialization/20261028-01/proof-v1/` 及同轮提案；现直接检查当前源码的非 Ref 身份、首次包装、发布与失败回滚。
       - `tests/v8-turn-pin-capacity-regression.cjs`：原读取 `artifacts/windows-v8-engine-return-materialization/20261028-01/pincap-proof-v1/`、`pre-pincap/` 及同轮提案；现直接检查当前源码的 pin 容量、计数与成对复用准入。
       - `tests/v8-object-return-boundary-regression.cjs`：原读取 `artifacts/windows-v8-object-return-boundary/20261029-01/`（含 `proof/`）；现直接检查当前源码的命中直返、未命中类型解析与首次包装。
       - `tests/v8-closed-value-inputs-regression.cjs`：原读取 `artifacts/windows-v8-closed-value-inputs/20261028-01/`（含 `revision-2`、`revision-3` 及 shape 回执）；现直接检查当前源码的签名、输入形状、参数存储、辅助数组、完成顺序及 10 个破坏反例。
  4. **补充三（Host 缓存点双计修正，属构建输入，已并入统一重编）**：
     - 文件：`tools/generate-godot-typed-bindings/generate-godot-typed-bindings.cjs`（`eea1c77b`）、`tests/engine-typed-host-regression.cjs`。
     - 修改：`generatedEngineTypedHostCacheSites` 改为只统计每个缓存点在 `#else` 分支的唯一声明（23,966 方法 + 10,714 属性访问器 = **34,680**），生成的 C++ 双互斥分支共声明 **69,360** 次（恰好 `2 × 34,680`）；`tests/engine-typed-host-regression.cjs` 断言总数等于方法加属性之和，且声明文本数恰好等于总数的 2 倍，退出 `0`。
  5. **补充四与补充五（零实参调用完成合同、`invocation_lease_valid` 补 `captured_epoch == arena_runtime_id`、compact 与 speed 差异说明）**：
     - 文件：`native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp`（第 1593 行，`18bd910e`，已并入统一重编）、`tests/v8-zero-argument-completion-regression.cjs`、`tests/helpers/v8-zero-argument-completion-fixture.cjs`。
     - **合同变化说明**：入口准入通过并完成原生 Host 调用后，返回阶段只核对 receiver 自身的存活与上下文一致性（owner 线程、对象区未关闭、epoch、generation、记录活跃、未最终化、未销毁），**不读取对象区的用尽标志**（用例 12、13 在 Host 返回后正常写回返回值且 lease 回到 `0`；篡改生产期不可变字段的故障注入用例 6、7、8、11 按同一原则断言完成调用且 lease 回到 `0`）。
     - **`invocation_lease_valid` 修改说明**：在 `V8TypedObjectArena::invocation_lease_valid` 中补上 `captured_epoch == arena_runtime_id`（与 `receiver_turn_pin_valid` 和 `record_context_valid` 对齐）。补上之前，speed 非纯值返回在用例 4（仅递增 `arena_runtime_id`）的首用与 pin 满路径未拒绝；补上之后，speed 下真实失效用例 **1（原生销毁）、2（ABA 重用）、3（对象区关闭）、4（epoch 变化）、5（最终化）、9（离开 owner 线程）** 在 `pinned`、首用、`pin 满` 三种状态下全部返回 `JSB_OBJECT_DISPOSED` 且不写回返回值。同时新增静态检查：用 `current-cpp-definition.cjs` 提取 `V8TypedObjectArena::teardown`，确认真实会话切换释放活跃记录时将 `invocation_lease_count` 清零并设置 `finalization_complete = true`。
     - **speed 与 compact 在用例 1、5 上的差异与原因**：`compact` 保持基线 `e29590f1` 源码未改——其完成路径 `refresh_js_owned_node_state` → `query_and_apply_js_owned_node_state_in_valid_context` 的职责是做 JS 自有 Node 状态投影而非存活否决，当记录在调用中途已原生销毁（用例 1）或已最终化（用例 5）且 generation 尚未推进时，因无状态可投影而返回 `true`（做 0 次 Node 状态查询）并写回已执行完毕的原生返回值；用例 2、3、4、9 在 `compact` 下仍全部拒绝。测试已在断言旁注明该基线语义，所有用例结束后 lease 均回到 `0`，6 项破坏反例全部被拒绝。
  6. **补充六（`V8DirectTypedMethodData` 派生字段单点赋值与相等比较）**：
     - 文件：`tests/v8-method-plan-regression.cjs`。
     - 修改：不再硬编码字段数为 12，改为解析 `V8DirectTypedMethodData` 的全部 15 个成员声明（含无默认初始值的成员）；明确列出 3 个派生字段（`node_argument_post_call_state_projection` 由 `declaring_class_id / method_id / required_argument_count / signature` 在 `get_direct_method_data` 唯一赋值；`direct_zero_arg_scalar`、`direct_single_scalar_arg_void` 由 `declaring_class_id / method_id` 在 `configure_v8_direct_*` 唯一赋值）并做静态单点赋值校验，其余 12 个非派生字段全部必须在 `add_direct_method_candidate` 相等比较中出现。
  7. **补充七（两个会话变更入口将擦除暂存保护模块移到忙碌检查之后，经用户授权，已并入统一重编）**：
     - 文件：`native/godottsx_runtime/core/godottsx_runtime.cpp`（第 9234 行 `dispose_runtime_internal`、第 9550 行 `teardown_backend_session`，`18bd910e`）、`tests/v8-session-lifetime-regression.cjs`。
     - 修改：两个函数均改为先执行 `if (reject_v8_session_mutation(...)) return;`，紧接下一句执行 `wipe_staged_protected_modules();`，避免在 `install_bytecode_module_factories` 遍历暂存模块期间忙碌重入误擦除，并遵守 `reject_v8_session_mutation`“忙碌时不清除会话状态”的约定。`tests/v8-session-lifetime-regression.cjs` 保留 7 个会话变更入口首句忙碌检查断言，并新增上述两个函数忙碌检查后首句即为 `wipe_staged_protected_modules();` 的静态检查。
  8. **其余按现行源码更新的局部断言**：
     - `tests/full-property-family-direct-binding-regression.cjs`：快照辅助函数名在当前文件中出现 6 次（定义 1 次 + 4 个属性入口各 1 次 + 扁平值 setter 转换后复核 1 次），按逐入口校验并更新全文件计数为 6。
     - `tests/helpers/v8-owned-value-binding-plan-report.cjs` 与 `tests/helpers/v8-binding-plan-source.cjs`（`c88af92d`）：`compact` 的 `dispatch_v8_native_method_plan_without_object_inputs` 不额外递增 `pureCalls` 次 `callbackContextValidationCount`（`addedContext` 在 `compact` 下为 `0`、`speed` 下为 `6144`）；`speed` 下将 `receiverTurnPinAdmissionReuseCount` 纳入“单次 canonical 准入或已验证 turn-pin 复用准入”精确守恒断言（`receiverResolveCount + receiverTurnPinAdmissionReuseCount === expectedCalls`），并计入 `identity` 阶段 `child.getParent()` 经 `v8_direct_typed_zero_arg_borrowed_object_method_call` 发布的第 2 个 turn pin。离线回归 `node tests/v8-owned-value-binding-plan-report-regression.cjs`（24 个负向控制）及 `compact`/`speed` 两组 `--mode=binding-plan --runtime=test-probes` 实机运行均退出 `0`。
     - `tests/helpers/v8-validation-host.cjs` 与 `tests/run-engine-object-host-arena-validation.cjs`（`c88af92d`）：未显式设置 `GODOTTSX_OFFICIAL_GODOT_BIN` 且未指定 `--common-host` 时，默认选用经官方归档 SHA512 回执核验的 `.tools/godot-standard-4.6.2/Godot_v4.6.2-stable_win64.exe`（`public-gdextension-v1`），不再默认回退到因 1.3 禁止重编引擎而未更新的旧定制宿主。

- **四份核心 C++ 文件末尾加注释检验结果**：
  - 在 `v8_typed_bindings.cpp`、`v8_typed_object_arena.h`、`v8_typed_object_arena.cpp`、`godottsx_runtime.cpp` 末尾各追加一行注释 `// E5 trailing comment check` 后，逐一独立运行本批涉及的全部 **84 个静态源码回归测试**（含本批新增的 `aot-link-inputs-regression.cjs`、`gdclass-aot-hot-path-regression.cjs`、`gdclass-aot-shipping-tick-regression.cjs` 及全部 81 个迁移/更新的 `*-regression.cjs`），**84 / 84 全部退出 `0`**；检验完毕已立即还原四份文件字节，`git status native/` 为空。
  - 按 E5 验收要求列出**不在该项注释检验范围内**（专门校验原生产物二进制与当前构建输入源码 `sourceFingerprint` / provenance 一致性）的测试与校验脚本：
    - `tools/native-runtime-build-toolchain/native-runtime-artifact-freshness.cjs`（`assertNativeRuntimeArtifactFresh` / `assertNativeRuntimeArtifactProvenance`）
    - `tools/engine-typed-host-build/build-windows-editor.cjs --check`（`validate:engine-typed-host-windows-editor`）
    - `tools/engine-typed-host-build/build-windows-template-release.cjs --check`（`validate:engine-typed-host-windows-template-release`）
    - `tools/engine-typed-host-build/validate-windows-stage.cjs`（`validate:engine-typed-host-windows-stage-artifacts`）
    - `tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs --check`（`validate:windows-v8-canonical-common-host`）
    - `tools/windows-v8-canonical-commercial/validate-admission.cjs`（`validate:windows-v8-canonical-admission`）
    - 以及启动 Godot 前调用 `assertNativeRuntimeArtifactFresh` 校验 DLL 与当前 `native/` 源码指纹匹配的运行期验证脚本（`tests/run-*.cjs`、`tests/gdclass-*-regression.cjs`、`tests/full-stack-performance-optimizations-regression.cjs` 等）。

---

## 3. 与本工单不一致的地方及原因

1. **`npm test` 在定制 Godot 引擎新鲜度门禁处停止（工单 1.3 严禁重编 Godot 引擎；E5 已要求在报告中列出其他真实失败与原因）**：
   - `npm run test:v8-speed-correctness` 已完整通过，退出码为 **`0`**。
   - `npm test`（`test:windows-v8-development-stage`）顺序通过了前半段全部静态、生成幂等、patch 链与 E5 源码回归门禁，随后在 `validate:engine-typed-host-windows-editor` 退出 `1`：
     `Error: engine_typed_host_windows_editor_stale:expected=48e168d7de781a0e0632e00263c33f6e79beeb40e9912790b06b87ad8ca06217;actual=fa292381931766cd2c960e3a04256b51a93fd9247369320aac9d0fd24c06d963`。
   - **原因**：`.tools/godot-4.6.2-src/bin/godot.windows.{editor,template_release}.x86_64.exe` 及其 `.generated-checks/engine-typed-host-build/*.provenance.json` 仍是 12-07 品牌改名（`jsbradge` → `godottsx`）之前的构建（provenance 记录的模块路径仍为 `native/jsbradge_engine_typed_host`，ABI 头哈希为 `bdcb162c...`，而现行 `native/godottsx_engine_typed_host` 的 ABI 头哈希为 `e85a7d6f...`）。按工单 **1.3“严禁编译 Godot 引擎”**，不得运行 `scons` 重编 `.tools/godot-4.6.2-src`。
   - **后续子步骤逐项排查结果**：为确认该处之后不存在任何隐藏的业务或 E5 失败，执行者逐条单独运行了 `npm test` 在 `validate:engine-typed-host-windows-stage-artifacts` 之后的全部 21 个子步骤：
     - **全部 13 个不依赖重编定制 Godot 引擎的子步骤均退出 `0`**：`npm run test:engine-object-host-arena`、`npm run validate:v8-string-name-cache`、`npm run test:v8-call-safety`（含 `compact` 下 `release`/`test-probes` 的 `safety`、`session`、`binding-plan` 全部 6 次实机诊断）、`node tests/run-godot-methodbind-ptrcall-resolver-validation.cjs`，以及全部 9 个 `node tests/windows-v8-*-regression.cjs` 门禁。
     - **其余 8 个强制要求重编 `.tools/godot-4.6.2-src` 定制引擎二进制的子步骤**因同一改名前引擎 ABI 哈希（`bdcb162c...` vs `e85a7d6f...`）或旧 `custom-engine` 模式检查退出 `1`：`test:engine-typed-host-runtime`、`test:engine-typed-host-full-property`、`test:engine-object-host-runtime`、`test:windows-v8-runtime-reload-transaction`、`test:windows-v8-commonjs-script-instance-lifecycle`、`test:windows-v8-runtime-long-session`、`test:windows-v8-runtime-stability`、`test:windows-v8-runtime-soak`。
2. **原生重编次数说明**：
   - C15 完成后按当时工单执行过一次 13 变体重编（`a4716d13`，里程碑 `93.346`）；之后工单新增 C16 及 E5 补充三、补充五、补充七并明确指示“与 C16 共用 C 批第二次、也是最后一次重编”。上述四项涉及原生/生成输入的提交（`eea1c77b`、`18bd910e`、`b68a0aea`）全部提交后，仅统一执行了这一次 13 变体重编（`ac00c3b7`，里程碑 `93.347`），此后未再改动任何原生构建输入。

---

## 4. 原生重编产物哈希、provenance 文件与状态文档位置

### 4.1 统一重编的全部 13 个原生产物（构建源码 `b68a0aea`，安装提交 `ac00c3b7`）

- 12 个 Windows/Android V8 产物的统一 `sourceFingerprint`：`d749e6c8e5deda4b9a4bd618febcac360cf964ce430f5ea958f0729a7d8a0bbf`
- Web Wasm 产物的 `sourceFingerprint`：`215df360eb73c43ce435fa0fc631ef240b750b42275d377c05d3615df03d66ae`
- 全部 13 个产物均通过 `assertNativeRuntimeArtifactProvenance` 严格新鲜度与 provenance 核验（汇总于 `.generated-checks/batch-c-20261209/rebuild-all-13-summary.json`）：

| 构建变体 | 产物路径 | Provenance 文件路径 | `artifactSha256` |
| :--- | :--- | :--- | :--- |
| `windows-release-v8-speed` | `.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll` | `.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll.provenance.json` | `a8c7011b75c43b39b28bab5bc8d68ded83a14e498ad2814467a613ef6905903f` |
| `windows-release-v8-speed-shipping` | `.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll` | `.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll.provenance.json` | `51ea567995ed8f89e3d5a718da0a6562938b3264fcc84a6dc60b6c0bbc9e4cbb` |
| `windows-release-v8-speed-test-probes` | `.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll` | `.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll.provenance.json` | `c0041ff383c28c9fafa158f81630ccdc52eac57770b1f2a262b639d13853e979` |
| `windows-release-v8` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll.provenance.json` | `6dbcf9bcadb3ead55597aeb46d03936b7dc1e6025b376479c1e76bdeda05e8aa` |
| `windows-release-v8-shipping` | `.generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll` | `.generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll.provenance.json` | `5d810068bdbd121b63934830ce5527c8d474561401f7dbffc6f9c8e0d382a82d` |
| `windows-release-v8-test-probes` | `.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll` | `.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll.provenance.json` | `d861d1f3e0235e19ba5d8fd78681a7a3f6c41121b836938f09354784101e9cc5` |
| `android-release-v8-shipping-arm64` | `.generated-checks/native-runtime-shipping/android/release-v8-shipping/arm64/libgodottsx_runtime.so` | `.generated-checks/native-runtime-shipping/android/release-v8-shipping/arm64/libgodottsx_runtime.so.provenance.json` | `d42600c4516506b09fef329075ba0eed70fafc2ba0770ee674f7f5f64b0c5fe3` |
| `android-release-v8-arm64` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so.provenance.json` | `2ad70853c5ab4e602a2ec4f683250d786e94f81581c7f852cd30edf2b4ee4c2f` |
| `android-release-v8-x86_64` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/x86_64/libgodottsx_runtime.so` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/x86_64/libgodottsx_runtime.so.provenance.json` | `260e2449baac7ef653df43d1e2059d2b1fe97d416e302b75bf9eb60e96895c26` |
| `android-release-v8-speed-shipping-arm64` | `.generated-checks/native-runtime-shipping/android/release-v8-speed-shipping/arm64/libgodottsx_runtime.so` | `.generated-checks/native-runtime-shipping/android/release-v8-speed-shipping/arm64/libgodottsx_runtime.so.provenance.json` | `b57217c528c28acded102a827e3cfe5b1c2e1d9ae9c8d08bb270736861604cce` |
| `android-release-v8-speed-arm64` | `.generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so` | `.generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so.provenance.json` | `4009335f327982a93e8a1719f718025143c30ec25a062f28a8b0565561d1202e` |
| `android-release-v8-speed-x86_64` | `.generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so` | `.generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so.provenance.json` | `210e39b2cf2a621a77c8055eb1d1d9b132985797b47439899fd1b3294f5b9ea2` |
| `web-release-wasm` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm.provenance.json` | `f3f9e850b823a7b2e6ecd4c2e146ce3f11b7228a0a4054f37544960c1ebf2c39` |

### 4.2 H1 演示工程副本核对与 `windows-v8-runtime-status.md` 位置

- **H1 演示工程同步核对**：演示工程 `native-runtime-selection.json` 为 `speed`。同步后：
  - `godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/{debug,release}/godottsx_runtime.dll` SHA256 均为 `a8c7011b75c43b39b28bab5bc8d68ded83a14e498ad2814467a613ef6905903f`（等于 `windows-release-v8-speed`）；
  - `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release/{arm64,x86_64}/libgodottsx_runtime.so` SHA256 分别为 `4009335f327982a93e8a1719f718025143c30ec25a062f28a8b0565561d1202e` 与 `210e39b2cf2a621a77c8055eb1d1d9b132985797b47439899fd1b3294f5b9ea2`（等于 `android-release-v8-speed-{arm64,x86_64}`）；
  - `windows/release-v8` 与 `android/release-v8/{arm64,x86_64}` 保持 `compact` 构建来源不变；全部 10 份运行库副本及其 `.provenance.json` 均逐字节核对一致。
- **状态文档新增条目位置**：
  - `docs/project/windows-v8-runtime-status.md` 顶部当前产物摘要：**第 5 行**（更新为 `93.347` 及当前 speed release / test-probes SHA256 与 `sourceFingerprint`）；
  - 文末新增里程碑 `93.346`：**第 28147–28151 行**；
  - 文末新增里程碑 `93.347`：**第 28153–28156 行**。

---

## 5. 第 5 节门禁运行结果与未运行门禁说明

### 5.1 已运行门禁结果

| 门禁命令 | 退出码 | 结果摘要 |
| :--- | :---: | :--- |
| `npm run check` | `0` | TypeScript 类型检查通过 |
| `npm run test:zero-constraint-optimizations` | `0` | 向量快读写与结构体游标内联回归通过 |
| `npm run test:full-stack-performance-optimizations` | `0` | 全栈 6 项优化、@gdclass 语义差分、篮球 Area3D 30/120 FPS 开发与发版计分、输入与导出属性回归全部通过 |
| `npm run test:breakthrough-trifecta` | `0` | 含 `aot-link-inputs-regression`（E3）与 `gdclass-aot-hot-path-regression`（P3）全部通过 |
| `npm run test:developer-guide-patterns` | `0` | 开发者指南与写法模式回归通过 |
| `npm run test:cross-platform-multithreading` | `0` | 跨平台 AOT 与 Wasm 多线程回归通过 |
| `npm run test:v8-multithreading` | `0` | V8 多线程与零拷贝回归通过 |
| `npm run test:high-performance-path-gates` | `0` | 含发版品牌字符串检查（4 份发版库）与 C16 `gdclass-aot-shipping-tick-regression` 全部通过 |
| `npm run test:windows-v8-active-route` | `0` | Windows V8 唯一活动主线门禁通过 |
| `npm run test:project-doc-status` | `0` | 状态文档八 flag 与当前产物哈希核对通过 |
| `npm run test:source-chinese-readability` | `0` | 中文可读性门禁通过 |
| `npm run test:v8-speed-correctness` | `0` | C15 MSVC 22 组矩阵、E5 全部 speed 静态源码门禁、speed release/probes `safety`/`session`/`binding-plan`、官方 Godot arena 验证与 typed-return 验证全部通过 |
| `npm run test:mobile-shipping-and-jsc` | `0` | Android 发版导出与 iOS JSC 多线程回归通过 |
| `npm run test:cross-platform-stage` | `0` | 重新打包微信/抖音样例小游戏包后，Android V8 GDExtension 导出校验与 Web/小游戏 15 项门禁（含 WebGL 篮球会话）全部通过 |
| `npm test` | `1`（见第 3 节） | 前半段全部门禁及后续 13 项非定制引擎子步骤均退出 `0`；仅因 1.3 禁止重编 `.tools/godot-4.6.2-src` 定制 Godot 引擎而在 `validate:engine-typed-host-windows-editor` 报改名前旧引擎 provenance 指纹不匹配 |

### 5.2 没跑的门禁及原因

1. **`npm run test:windows-v8-commercial-security`**：**待审核者运行**。按工单第 8 节 R3、第 2 节 C15 与 C16 明确规定，该门禁包含针对自启动 `VaultGame.exe` 的红蓝对抗注入测试，执行者不运行，在全部原生重编完成且代码与报告全部提交后由审核者在最终提交上运行（明文品牌字符串快速自查门禁 `tests/shipping-brand-strings-regression.cjs` 已在重编后的 4 份 Windows/Android 发版库上通过）。
2. **Android / iOS 物理真机安装运行**：本机无已连接的 `adb` Android 设备或 macOS/iOS 设备；Android APK 导出、SO 链接对象追溯与包体结构核验已通过 `test:mobile-shipping-and-jsc`、`test:cross-platform-stage` 和 E3 实际导出完成。
3. **E1 原合同 25 场景正式性能对比基准（`benchmark:windows-v8-canonical-mechanisms`）**：按工单 D4 / E1 规定需用户单次明确授权，本批未运行。
