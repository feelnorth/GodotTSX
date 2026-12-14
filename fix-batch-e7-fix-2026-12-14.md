# 第 16 节 E7 修复批交付报告（2026-12-14）

## 1. 交付范围、提交链与原始证据归档

本报告对应 `fix-work-order-2026-12-08.md` 第 16 节末尾「E7 批审核」「E7 修复批」「E7 修复批第 1、2 步审核」「基线检查第 1 次运行审核」及「基线检查改为交替计时」的全部实施、核验与基线复测结果。P7 与 P8（含 P10）保持撤回，本批原生源码改动仅有 `native/godottsx_runtime/core/godottsx_runtime.cpp` 中 `RuntimeFastSlotTable` 的墓碑容量管理一处。

### 1.1 提交清单（严格按跨平台工作与 E7 修复批拆分）

- **跨平台工作单独提交（第 1 步白名单，已通过审核）：**
  - `565fc74e`（`test: add 19 cross-platform minigame and harmonyos script keys to active-route whitelist`）：仅修改 `tests/windows-v8-active-route-regression.cjs`，补入 `package.json` 实际缺失的 19 个跨平台脚本键，不混入 E7 修复批改动。
- **E7 修复批提交：**
  - `54a30f33`（`E7 fix RuntimeFastSlotTable tombstone capacity growth, rebuild 13 artifacts and record milestone 93.356`）：修复 `RuntimeFastSlotTable` 墓碑计数与容量回收，新增 `tests/v8-fast-slot-index-churn-regression.cjs` 并接入 `test:v8-speed-correctness`，一次性统一重编 13 份原生产物并同步 H1 10 份演示副本及状态文档 `93.356`。
  - **本报告所在最终交审提交（当前 `HEAD`）：** 提交本报告 `fix-batch-e7-fix-2026-12-14.md`、逐轮原始证据包 `fix-batch-e7-fix-raw-2026-12-14.zip`、非 `godot*` 进程名的长会话打包启动修复（`tests/helpers/v8-validation-launch.cjs` 与 `tools/windows-v8-runtime-validation/run-canonical-long-session.cjs`）及状态文档 `93.356` 最终基线检查结论。工作区中 `fix-work-order-2026-12-08.md` 与用户另一项工作的 9 个未提交文件保持原状，未暂存、未提交、未还原。

### 1.2 原始数据归档包

- **文件路径**：`E:/project/cocos/workspace/godot/JsBradge/fix-batch-e7-fix-raw-2026-12-14.zip`
- **体积与文件数**：`1,245,378` 字节（`272` 个文件，`0` 份 R15 保密审计细节文件）
- **SHA256**：`180806d3b912108f1655d478aeaacc8ce96403b7d57de7cc368f388977b11d53`
- **离线独立校验**：已解包至独立临时目录执行内置 `python verify.py` 通过（`ok: true`），离线复算交替计时全部 `18` 个进程（试跑 `2` 个 + 正式 4 组 `16` 个）共 `9,000` 个逐轮采样值与逐轮中位数比值、第 1 次顺序运行保留的 `14` 份已采集 `sample.json`、E1 `shipping-release` `4,000` 项配对业务值，以及 `16` 个与 `24` 个热点函数的 PE 非重定位机器码逐字节比对结果（差异字节均为 `0`）。

---

## 2. 采样 Profile 说明、结论及五项审核补充更正（`a8c7011b` vs `823dd645`）

### 2.1 被测产物、`/MAP` 诊断库 `.text` 一致性与事先定好的判定结论

- **被测产物与宿主**：在 E1 共同宿主（SHA256 `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`）与阶段 B 同一工程、18 份相同 SDK JS 模块上，对比 `ac00c3b7` 的 `speed release`（`a8c7011b75c43b39b28bab5bc8d68ded83a14e498ad2814467a613ef6905903f`）与 E7 批 `9c9479ec` 的 `speed release`（`823dd645545ab1c9fd69e342f04481deb6903d34753f4d41d6d9aa3aa2b924a2`）。采样全程加载原始被测 DLL，未改源码、未重编产品产物。
- **`/MAP` 诊断链接核验**：在 `.generated-checks/e7-fix-profile-20261213/diag-{ac00c3b7-a8c7011b,head-823dd645}/` 下用同一工具链仅加 `/MAP` 链接诊断副本，两版诊断 DLL 的 `.text` 节（`43e6ef18c8996b6ad9e7ee4b5dc86898abf75ab3c452ec239d109041ef3af8df` 与 `e115173c3227d8adc78022f80cdbb6de6d34d09e54aad57de284daf05a45e9a6`）及 `.pdata` 节与被测 DLL **逐字节完全一致（差异字节数 `0`）**，符号解析覆盖 `godottsx`、静态链接 `wee8.lib`（V8）与 `godot-cpp`。
- **判定结论（已通过第 1、2 步审核）**：
  1. 四个场景（`packed_string`、`scene_churn`、`packed_int32` 及同容器模板对照 `packed_float32`）中，两版的 **52 个确定性运行时计数（`runtimeMetrics`）全部逐项相等**，我们的代码执行的工作量完全相同；
  2. `scenario.run` 计时区间内无任何 `ac00c3b7` 没有的新增热点函数（`scene_churn` 与 `packed_float32` 单侧采到函数为 `0`；`packed_string` 与 `packed_int32` 至多 `1` 个样本落在两版均有的函数上）；
  3. 四个场景两版 Top 15 涉及的全部 **24 个 `godottsx` 与 `V8` 热点函数**长度相同、非重定位机器码差异字节全为 **`0`**；
  4. 按事先定好的判定规则，三项均无代码原因，归为**「代码位置」**并接受，P8 保持撤回。
- **关于具体微观原因的边界声明（原因未证实）**：
  - 本地初版说明曾推测“移动过的函数本身的缓存行、DSB、页内对齐变了”，**该解释不被数据支持，具体原因未证实**：在 `packed_string` 中，多出的采样时间主要落在并未移动的代码上——宿主自身的 `VariantConstructor<String,String>::ptr_construct`（`+0.01478 µs/次`）与 `CowData<char32_t>::_unref`（`+0.01052 µs/次`），以及静态链接在前段、RVA 平移为 `0` 的 V8 `GlobalHandles::Create`（`+0.01097 µs/次`）。
  - 数据能够确定的是：两版做的工作完全相同、热点函数相同、机器码无非重定位变化，耗时相差数个百分点（可能涉及代码或数据布局交互，**原因未证实**）。按事先定好的“同样的函数变慢即归为代码位置并接受”规则，判定结论不变。

### 2.2 按审核要求补充与更正的五项记录

1. **第一轮 `traces-pass1/` 采样过程、外部终止原因及第一轮结果**：
   - 第一轮 8 个进程保存在 `.generated-checks/e7-fix-profile-20261213/traces-pass1/`（已打入归档 `profile/traces-pass1-summary.json`），当时直接使用原宿主路径 `.tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462comparison.v8136shared.exe` 启动。
   - 运行至 `packed_float32-ac00c3b7` 时，本机另一项外部任务按 `godot*` 通配进程名清理进程，将该宿主进程中途终止，`host.log` 仅留下 1 行启动横幅（`Godot Engine v4.6.2.stable.custom_build.001aa128b...`），未产出 `sample.json`。
   - 处理方式：保留 `traces-pass1/` 原目录不改动，随后将共同宿主复制改名为 `.generated-checks/e7-fix-profile-20261213/host/e1_common_host_v8136shared.exe`（每次运行前后核对 SHA256 = `32ab0338…`），在 `traces/` 下完整重跑全部 8 个进程（0 终止、0 ETW 丢包）。
   - `traces-pass1/` 已完成 3 对（及 `packed_float32` 单侧）的实测均值结果：
     - `packed_string`：`a8c7011b` `1.98949 µs/次`（PID `28068`） vs `823dd645` `2.03095 µs/次`（PID `24272`），差值 **`+2.08%`（约 `+2.1%`）**；
     - `scene_churn`：`a8c7011b` `1404.553 µs/次`（PID `26976`） vs `823dd645` `1595.757 µs/次`（PID `17272`），差值 **`+13.61%`（约 `+13.6%`）**；
     - `packed_int32`：`a8c7011b` `0.63053 µs/次`（PID `23484`） vs `823dd645` `0.61313 µs/次`（PID `3148`），差值 **`−2.76%`（约 `−2.8%`）**；
     - `packed_float32`：`a8c7011b` 被外部终止无样本；`823dd645` 为 `0.60211 µs/次`（PID `35012`）。
2. **`scene_churn` 多出的内核时间是无用户态栈帧的系统突发活动，而非缺页**：
   - 第二轮 `traces/` 中 `scene_churn` 的 `823dd645` 主线程共有 `402` 个内核样本（`scenario.run` 内 `348` 个），其中约 **`340` 个没有任何用户态栈帧**，内核入口地址相同，且全部集中在采样开始后的前约 `2.5` 秒内。用户态代码触发缺页异常或系统调用时，ETW 调用栈会保留用户态栈帧；这类无用户态栈帧的突发属于中断等系统背景活动（`ac00c3b7` 同场景也有约 `50` 个同类突发样本，`packed_float32` 的 `823dd645` 结尾亦出现约 `140` 个同类样本）。
   - 扣除该段无用户态栈帧的系统突发后，第二轮 profile 中 `scene_churn` 两版之差约为 **`+33 µs/次`（`+2.3%`）**。
3. **单进程计时波动说明（不将单进程差值表述为某版“更快”）**：
   - Profile 中每版每场景仅运行 1 个进程。第二轮单进程中 `packed_int32` 为 `−2.22%`、`packed_float32` 为 `−5.93%`，仅代表单次进程采样结果，不能表述为“`823dd645` 更快”；`scene_churn` 在第一轮（`+13.61%`）与第二轮（`+4.22%`）之间相差逾 9 个百分点，直接体现了单进程计时的波动幅度。版本间耗时结论统一以第 5.2 节 4 组交替计时基线检查为准。
4. **`packed_int32` 单独运行未复现变慢**：
   - `packed_int32` 在第一轮（`−2.76%`）与第二轮（`−2.22%`）脱离 25 场景套件单独循环运行时均未出现变慢，因此本次独立采样 profile **单独运行未复现**其在 25 场景套件中慢约 `4%–5.5%` 的现象，无法由独立进程采样定位套件内变慢的具体位置。
5. **24 个 Profile 热点函数的逐字节比对结果归档**：
   - 已对四个场景两版 Top 15 涉及的全部 **24 个 `godottsx` 与 `V8` 热点函数**（`22` 个带 `.pdata` 表项的函数 + `2` 个无 `.pdata` 的叶函数，叶函数通过 COFF `.obj` / `wee8.lib` 节表与 `/MAP` 符号起止精确定界）完成重定位归一化逐字节比对，保存于 `.generated-checks/e7-fix-20261214/hot-functions-24-profile-comparison.json` 并收入归档包 `hot-functions/hot-functions-24-profile-comparison.json`：**`24/24` 个函数长度完全相等，非重定位差异字节数全为 `0`**。

### 2.3 第二轮完整 8 进程（`traces/`）运行概况与四场景独占样本 Top 15 汇总

| 场景 | 版本 | PID | 总迭代数 | 进程前忙碌率 | 采样期忙碌率 | `scenario.run` 主线程样本 | ETW 丢包 | 单进程均值 `µs/次` | 两版单进程差值 |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- | ---: | ---: |
| `packed_string` | `a8c7011b` | 35936 | `6,800,000` | 9.63% | 18.29% | 12,976 | `0 / 0` | 1.91373 | — |
| `packed_string` | `823dd645` | 36128 | `6,800,000` | 4.76% | 16.88% | 13,623 | `0 / 0` | 2.00103 | `+0.08729 µs` (`+4.56%`) |
| `scene_churn` | `a8c7011b` | 15284 | `10,400` | 8.06% | 15.99% | 14,931 | `0 / 0` | 1436.32942 | — |
| `scene_churn` | `823dd645` | 4332 | `10,400` | 6.47% | 13.54% | 15,563 | `0 / 0` | 1496.92586 | `+60.59644 µs` (`+4.22%`，扣系统突发约 `+33 µs` / `+2.3%`) |
| `packed_int32` | `a8c7011b` | 32560 | `19,600,000` | 9.48% | 19.51% | 12,082 | `0 / 0` | 0.61693 | — |
| `packed_int32` | `823dd645` | 35736 | `19,600,000` | 8.40% | 15.07% | 11,840 | `0 / 0` | 0.60321 | `−0.01372 µs` (`−2.22%`，单独运行未复现变慢) |
| `packed_float32` | `a8c7011b` | 35220 | `19,600,000` | 9.31% | 17.80% | 12,518 | `0 / 0` | 0.63870 | — |
| `packed_float32` | `823dd645` | 26348 | `19,600,000` | 11.88% | 14.76% | 11,752 | `0 / 0` | 0.60084 | `−0.03786 µs` (`−5.93%`，单进程对照) |

四个场景两版各自独占样本前 15 个函数、`µs/次` 与两版之差的完整表格及 JSON 已保存在归档包 `profile/sampling-profile-report-2026-12-13.md` 与 `profile/sampling-profile-summary.json`（与第 1、2 步交审时审核者已核对的原始表逐字一致，其中主要正负差值函数摘要如下）：
- **`packed_string`**：Top 15 为 `ntdll!RtlAllocateHeap+0xcb0`（`0.1885 → 0.1838 µs`）、`<v8-jit>`（`0.1071 → 0.1156 µs`）、`ntdll!memset`（`0.0853 → 0.0833 µs`）、`CowData<char32_t>::_ref`（`0.0802 → 0.0815 µs`）、`VariantConstructor<String,String>::ptr_construct`（`0.0501 → 0.0649 µs`，`+0.0148 µs`）、`CowData<char32_t>::_unref`（`0.0510 → 0.0616 µs`，`+0.0105 µs`）、`v8::internal::GlobalHandles::Create`（`0.0487 → 0.0596 µs`，`+0.0110 µs`）、`read_short_v8_primitive_string`（`0.0472 → 0.0447 µs`）、`GodotTSXNativeVariantArena::allocate`（`0.0389 → 0.0439 µs`）、`StringNameCache::equal_range`（`0.0488 → 0.0420 µs`）、`v8::String::ComputeAndSetRawHash`（`0.0341 → 0.0372 µs`）、`v8::Value::IsExternal`（`0.0329 → 0.0357 µs`）、`ImmutableTextCache::insert`（`0.0305 → 0.0353 µs`）、`v8::Factory::AllocateRaw`（`0.0382 → 0.0342 µs`）、`find_string_input`（`0.0307 → 0.0279 µs`）。
- **`scene_churn`**：Top 15 为 `ntdll!RtlAllocateHeap+0xcb0`（`58.01 → 59.92 µs`）、`RtlAcquireSRWLockExclusive`（`50.89 → 47.90 µs`）、`ntdll!memset`（`48.87 → 48.09 µs`）、`<v8-jit>`（`34.05 → 43.57 µs`）、`RtlReleaseSRWLockExclusive`（`37.13 → 34.92 µs`）、`Node3D::_notification`（`36.36 → 34.92 µs`）、`ntoskrnl.exe`（`5.87 → 33.47 µs`，其中约 `340` 个样本为前 2.5 秒无用户态栈帧的系统突发）、`snapshot_v8_typed_object_receiver`（`41.75 → 24.82 µs`）、`Node::_validate_child_name`（`19.34 → 21.64 µs`）、`construct_typed_object`（`19.91 → 21.06 µs`）、`v8_required_object_native_method_call`（`21.36 → 18.08 µs`）及宿主 `Node` / `HashMap` / `v8::Object::InternalFieldCount` 函数。
- **`packed_int32` 与 `packed_float32`**：两版 Top 15 完全由同一组 `<v8-jit>`、`ntdll!RtlAllocateHeap`、`v8::Value::IsExternal`、`GodotTSXNativeVariantArena::{allocate,is_owner_thread}`、`packed_{get,set,push}_callback<30|32>`、`require_trusted_v8_native_variant_callback`、`GlobalHandles::Create`、`Factory::CopyJSObjectWithAllocationSite`、`v8::Isolate::GetCurrentContext`、`v8::Object::InternalFieldCount` 组成。

---

## 3. 快速槽位索引（`RuntimeFastSlotTable`）墓碑容量管理修复与先失败后通过测试

### 3.1 缺陷根因与源码修复位置

- **源码位置**：[godottsx_runtime.cpp](file:///E:/project/cocos/workspace/godot/JsBradge/native/godottsx_runtime/core/godottsx_runtime.cpp#L804-L925)、构造函数初始化 [godottsx_runtime.cpp](file:///E:/project/cocos/workspace/godot/JsBradge/native/godottsx_runtime/core/godottsx_runtime.cpp#L965-L971)、`test-probes` 健康度导出 [godottsx_runtime.cpp](file:///E:/project/cocos/workspace/godot/JsBradge/native/godottsx_runtime/core/godottsx_runtime.cpp#L7620-L7628)。
- **修复内容**：
  1. 将原混合计数 `index_used` 拆分为活跃记录计数 `index_live` 与墓碑计数 `index_tombstones`（基础容量常量 `kMinIndexBuckets = 512`）。
  2. 新增 `target_index_capacity_for_live(size_t live_needed)`：按活跃记录数取 `max(512, live_needed * 4)` 并向上取 2 的幂定容，不再在每次重建时无条件将旧桶数翻倍。
  3. `ensure_index_capacity_for_insert()`：当 `(index_live + index_tombstones + 1) * 2 > index_buckets.size()` 时，按 `target_index_capacity_for_live(index_live + 1)` 原地或缩容/扩容重建并清零全部墓碑；活跃节点数恒定时桶数恒定不增长。
  4. `maybe_compact_index_after_erase()` 与 `clear_index()`：当活跃记录删空时直接缩回 `512`（或空表释放）；当 `size > 512` 且 `index_tombstones > index_live` 且 `(index_live + 1) * 8 <= size` 时自动紧缩回收桶表；`clear_index()` 在容量大于 `512` 时缩回 `512` 并归零 `index_live` 与 `index_tombstones`。
  5. `get_runtime_health()` 仅在 `#if GODOTTSX_V8_PUBLIC_TARGET && GODOTTSX_NATIVE_CALL_SPEED && GODOTTSX_RUNTIME_VARIANT_V8 && GODOTTSX_ENABLE_TEST_PROBES` 下报出 `fastSlotIndexBucketCount`（与 `materializedFastScriptRecordCount` 同一门控，`release` 与 `shipping` 零额外导出）。

### 3.2 回归测试先失败、后通过记录

- **测试文件**：[v8-fast-slot-index-churn-regression.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tests/v8-fast-slot-index-churn-regression.cjs)（并已接入 `package.json` 的 `test:v8-speed-correctness`）。
- **测试负载**：在 `speed test-probes` 构建与官方 Godot `4.6.2-stable` 宿主下保持 `100` 个活跃 `@gdclass` `Node3D` 脚本节点，在脚本内循环创建并 `free()` 销毁 `100,000` 个带 TS 脚本节点，断言 `fastSlotIndexBucketCount <= 2,048`、清空后桶数缩回 `<= 512`，同时校验初始存活节点 `alive[0]` 与最后新建存活节点 `alive[99]` 的单接收者通用派发查找结果与 `O(1)` 物化增量（均为 `1`）。
- **修复前失败（Fail-First，日志存于归档 `fail-first/`）**：
  1. 对未改动的修复前 `6f736e6d`（`speed-test-probes`）运行：`initialBuckets = -1`，退出码 **`1`**；
  2. 在 `.generated-checks/` 临时仅补上 `fastSlotIndexBucketCount` 探针字段而不修 `RuntimeFastSlotTable` 运行：`initialBuckets = 512`，10 万次创建销毁后 **`postChurnBuckets = 131,072`（远超 `2,048` 上限，翻倍 8 次）**，清空全部脚本节点后仍停留在 **`postClearBuckets = 131,072`**，断言失败退出码 **`1`**（临时诊断 DLL 验证后立即删除）。
- **修复后通过（Pass-After）**：
  - 对统一重编后的 `a1e4403b`（`speed-test-probes`）运行：`initialBuckets = 512`、**`postChurnBuckets = 512`（`<= 2,048`）**、**`postClearBuckets = 512`**、`firstLookupMatDelta = 1`、`secondLookupMatDelta = 1`、`failedDispatchCount = 0`，退出码 **`0`**。
  - 既有单接收者按需物化回归 [v8-single-receiver-materialization-regression.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tests/v8-single-receiver-materialization-regression.cjs)（`N=20` 与 `N=200`）同步运行通过，退出码 **`0`**。

---

## 4. 13 份原生产物统一重编、16 个热点函数核对、第 5 节门禁与 E1 非计时准入

### 4.1 13 份原生产物一次性统一重编与 H1 同步（里程碑 `93.356`）

- **12 份 V8 原生产物共享同一 `sourceFingerprint`**：`fe1565ac5faf3a45500edee29725d64eab1a2de5bedbebbf921334bdd6ddfbfc`（`140` 份源码）。
- **Web WASM 侧模块 `sourceFingerprint`**：`16877aa4a56bb7172dd6496cf65d0bc22f31a451fd4efe8db7c98661861d5388`（`183` 份源码）。
- 全部 `13/13` 份产物均通过 `assertNativeRuntimeArtifactProvenance` 核验；H1 规定的 `godot-js-bridge-demo` 与 `projects/basketball-comparison/godottsx` 共 10 份二进制及 `.provenance.json` 副本、22 份 SDK `.d.ts` 已全部同步一致。

| # | 构建标签 | 产物路径 | `artifactSha256` | `inputFingerprint` |
| ---: | --- | --- | --- | --- |
| 1 | `windows-release-v8` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/windows/release-v8/godottsx_runtime.dll` | `c8845b6e1d259ee1e45e969fd4631f569c0a1cdc303916aec420cf02c460b09f` | `c61079c8d965fef6216bd6936db129a2200f7339567325eca8a31c997b2ef937` |
| 2 | `windows-release-v8-test-probes` | `.generated-checks/native-runtime-test-probes/windows/release-v8-test-probes/godottsx_runtime.dll` | `02dae6dda4db5bccf7c7631fad4eee207649639b71d7daa87f2bffca4ef2bd48` | `b4798c1cb106672b11d2816eae31b8732bb973062d74ef851e8aca2cfe3e1529` |
| 3 | `windows-release-v8-shipping` | `.generated-checks/native-runtime-shipping/windows/release-v8-shipping/godottsx_runtime.dll` | `111f75de1b1ade4a50e0778aa0af196f7bd82eef62bda24a87d9474de3febb44` | `c6957eeaa0f2d8d6029b0aa56ce0f788f903dc7f6405814f5402c038e19f5b58` |
| 4 | `windows-release-v8-speed` | `.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll` | `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804` | `83eb3841fe37087cf6b6cf32bd0d3a0689c54ceed2efc82b58bdc5760e805841` |
| 5 | `windows-release-v8-speed-test-probes` | `.generated-checks/native-runtime-speed/windows/release-v8-speed-test-probes/godottsx_runtime.dll` | `a1e4403b239d6f1d2e69e9349f6c3aeb9169b5b5909567ddc2982ecffc5cd404` | `90953cef3e51a85d6e4fade8b59112ecb28cdf2e42ed0e2f9b174e2e83f67261` |
| 6 | `windows-release-v8-speed-shipping` | `.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll` | `128dd89969d338c56aa6fdf8fed14284dc8d22004b2bceeb78d0cb9a7587fa66` | `03ac44a5aee6737e1710d79dc66f8d2f34539c77f99262211dee80b8c48284e3` |
| 7 | `android-release-v8-arm64` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/arm64/libgodottsx_runtime.so` | `acea71032fd14ca2a36b02eafddc74e4ca8f32c1ff8dfcf508102fb62ca37a16` | `8f7fbd25b7d5c47b6ddfbfe155ca7d4366ceaa5c8cb0fca3916b9fc921c99898` |
| 8 | `android-release-v8-x86_64` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/android/release-v8/x86_64/libgodottsx_runtime.so` | `ec136be92a96c78dac232ad85a9eb76db5242adb1c42fa5835be556546cdf946` | `f8794a9cbea263d73ade50c8eb3e5ff729a7cd75af4a281f0ef69da63eff2c69` |
| 9 | `android-release-v8-shipping-arm64` | `.generated-checks/native-runtime-shipping/android/release-v8-shipping/arm64/libgodottsx_runtime.so` | `bffc71153ba36bbe112573e84bf0943e877bb7b2c05d8987c455ac05502fe4fa` | `e8934bfe7f5f044480cda97f431567484de562aa2c661684144abedd0b80481b` |
| 10 | `android-release-v8-speed-arm64` | `.generated-checks/native-runtime-speed/android/release-v8-speed/arm64/libgodottsx_runtime.so` | `b72cddd14a83eb8100b367319954664844b20f6995fa914ac5be246dc91c14f8` | `b81d1e158533de809d33fe50d8c45e6f16b2794a667bad398aec196c4942f923` |
| 11 | `android-release-v8-speed-x86_64` | `.generated-checks/native-runtime-speed/android/release-v8-speed/x86_64/libgodottsx_runtime.so` | `4de143b00d2a1977d211761cddbbf5100fd95a8e6a3bd98f9839c42cd1eaf2e4` | `1bf72cdc50d819cccf017d26b54998d0d65c802184a38340024798f7e794cc8a` |
| 12 | `android-release-v8-speed-shipping-arm64` | `.generated-checks/native-runtime-shipping/android/release-v8-speed-shipping/arm64/libgodottsx_runtime.so` | `ef123e6653a82b6054980893d295b6afa121f0a641f848ac9562a7e39a278250` | `3ba58ea36ad6ff2d39a9dcbacd33861b3f34f315cbdd93654b81f3034851de37` |
| 13 | `web-release-wasm` | `godot-js-bridge-demo/addons/godottsx_runtime/bin/web/release/godottsx_runtime.wasm` | `9ebdf07d5379ffbe5e245cdea2e6401a3507262e549a2101ce46c771474e8a6a` | `447ea4545f89ab99b416be82d2b8660f78270a353eac51a554bd836ce5f09d7f` |

### 4.2 16 个热点函数与 `823dd645` 逐字节核对结果

通过 PE `.pdata` + COFF `.obj` 重定位掩码将最终构建 `8afd9526` 与重编前 `823dd645`（及 `ac00c3b7` 的 `a8c7011b`）逐字节比对（明细见归档 `hot-functions/hot-functions-16-comparison.json`）：
- **`823dd645` → `8afd9526`**：全部 **16 / 16** 个热点函数（`v8_value_to_godot_variant_input`、`try_godot_scalar_variant_to_v8_value`、`dispatch_v8_direct_typed_method_entry`、`v8_direct_typed_zero_arg_borrowed_object_method_call`、`decode_v8_registered_direct_method_data`、`v8_direct_typed_zero_arg_scalar_method_call`、`is_v8_native_variant_wrapper`、`require_v8_native_variant_callback`、`validate_container_receiver_after_input`、`public_variant_value`、`get_callback`、`set_callback`、`erase_callback`、`resolve_record_pointer_after_callback_validation`、`read_v8_primitive_string`、`v8_native_aot_parallel_for_callback`）函数字节长度完全不变、起始 RVA 统一平移 `+368` 字节（`+0x170`，来自 `godottsx_runtime.cpp` 中 `RuntimeFastSlotTable` 的代码增减），**非重定位差异字节数全为 `0`（总计 `0` 字节）**。
- **`ac00c3b7` → `8afd9526`**：除 P9 新增的 `v8_native_aot_parallel_for_callback` 外，其余 **15 / 15** 个共同热点函数非重定位差异字节数同样全为 **`0`**；MSVC 静态断言门禁继续确认 `V8DirectTypedMethodDispatchData(size=64, method_callback_active=56)` 与 `V8TypedObjectArena(size=3400, cached_names=1776)` 与 `ac00c3b7` 完全一致。

### 4.3 第 5 节门禁结果、运行前后 `git status` 与其他工作未提交文件触达说明

除按工单由审核者在最终提交上运行的 **R3（`npm run test:windows-v8-commercial-security`）** 以及无外接真机 / 外部开发者工具 GUI 的可选测试外，第 5 节全部 **18 项门禁均以退出码 `0` 通过**（日志存于 `.generated-checks/e7-fix-20261214/gates-and-admissions/logs/`，摘要收入归档 `gates-and-admissions/summary.json`）：
- `npm run check`（`0`）、`node tests/v8-fast-slot-index-churn-regression.cjs`（`0`）、`node tests/v8-single-receiver-materialization-regression.cjs`（`0`）、`npm run test:zero-constraint-optimizations`（`0`）、`npm run test:full-stack-performance-optimizations`（`0`）、`npm run test:breakthrough-trifecta`（`0`）、`npm run test:developer-guide-patterns`（`0`）、`npm run test:cross-platform-multithreading`（`0`）、`npm run test:v8-multithreading`（`0`）、`npm run test:high-performance-path-gates`（`0`）、`npm run test:windows-v8-active-route`（`0`）、`npm run test:project-doc-status`（`0`）、`npm run test:source-chinese-readability`（`0`）、`npm run test:v8-speed-correctness`（`28/28` 编译回归全过，`0`）、`npm test`（`0`）、`npm run test:mobile-shipping-and-jsc`（`0`）、`npm run test:cross-platform-stage`（`0`）、`node tests/v8-native-variant-hotpath-regression.cjs`（`0`）。

**门禁运行前后记录的 `git status --short`（前后逐字一致，`gitStatusUnchanged = true`）：**

```text
 M doc/README.md
 M doc/zhcn/01_install.md
 M doc/zhcn/08_build_and_hotupdate.md
 M doc/zhcn/09_faq_and_cli.md
 M fix-work-order-2026-12-08.md
 M godot-js-bridge-demo/export_presets.cfg
 M tests/developer-guide-and-patterns-regression.cjs
 M tools/godottsx-cli/godottsx-cli.cjs
 M tools/package-domestic-minigame/minigame-package-auditor.cjs
?? doc/zhcn/10_ts2cpp_v2_gdclass_guide.md
```

**哪些门禁用到了上述用户另外安排工作的未提交文件：**
- `doc/README.md`、`doc/zhcn/{01_install,08_build_and_hotupdate,09_faq_and_cli,10_ts2cpp_v2_gdclass_guide}.md`、`tests/developer-guide-and-patterns-regression.cjs`：由 `npm run test:developer-guide-patterns` 读取/执行（同时 `test:source-chinese-readability` 扫描已跟踪测试脚本）；
- `tools/godottsx-cli/godottsx-cli.cjs`：由 `npm run test:developer-guide-patterns`、`npm run test:full-stack-performance-optimizations`、`npm run test:breakthrough-trifecta`、`npm run test:mobile-shipping-and-jsc` 及 `npm run test:source-chinese-readability` 调用或扫描；
- `godot-js-bridge-demo/export_presets.cfg` 与 `tools/package-domestic-minigame/minigame-package-auditor.cjs`：由预刷新步骤 `npm run package:sample-{wechat,douyin}-minigame`、`npm run test:cross-platform-stage`、`npm run test:mobile-shipping-and-jsc`（及 `test:source-chinese-readability`）读取或调用；
- 上述 9 个文件均不在 13 份原生产物的构建输入指纹（`windowsV8RuntimeBuildInputPaths` / Android / Web 构建输入）中，也未被 E1 准入或 R17 交替计时基线检查读取。

### 4.4 E1 两组非计时重新准入（正式样本为 0）

1. **`speed release` 正式对比准入**：`build-common-host-shared-v8.cjs --check`、`run-windows-v8-shared-host-smoke.cjs`、`validate-admission.cjs --binding-profile=speed --typed-host-mode=public-gdextension` 全部退出 `0`，产出回执 `.generated-checks/windows-v8-canonical-commercial/admission/1797212736993-16700.json`（SHA256 `bebb85c4d421f402a5463fa35da59059c1fbbffe9abdd5e324a8d712fc97ca43`，绑定 `8afd9526…` 与共同宿主 `32ab0338…`，`formalProcessCount = 0`、`rawSampleCount = 0`）。
2. **`shipping` 发版对比准入**：`shipping-comparison.cjs --admission` 与 `--check-admission` 退出 `0`，产出回执 `.generated-checks/windows-v8-canonical-commercial/shipping/admission-ij26XM/admission.json`（SHA256 `2f0ff1dccbe59fc63c5aad2632d6090beaf5c3f036e9c919da5eb6b4d4ded3b6`，基底 `128dd899…`，加盖 `gd_native_core.dll` `85817612…`、`ShippingCase.pck` `eb70b659…`，4,000 项逐轮业务结果核对一致，`formalProcesses = 0`、`formalSamples = 0`）。
3. **篮球对比工程准备**：`prepare-basketball.cjs` 退出 `0`（`.generated-checks/windows-v8-canonical-commercial/basketball-current-hKHNch`，`formalProcessCount = 0`、`rawTimingSampleCount = 0`）。

---

## 5. 基线检查：第 1 次顺序运行（作废保留）与正式交替计时（通过）

### 5.1 第 1 次顺序运行记录（`.generated-checks/r17-e7-fix-nov28-20261214`，标明作废并原样保留）

按旧顺序运行方式（单进程依次运行，运行期全机 CPU 忙碌率门限 `<= 20%`）执行时，因本机后台 `CompatTelRunner.exe` 及桌面驻留应用突发负载：
- **`main-series`（12 个进程）**：第 `1、6、7、8、9、10、11、12` 共 **8 个进程**运行期全机忙碌率超过 `20%`（`20.60%–42.25%`），按规则**整组作废**；
- **`main-series-rerun`（重跑组，3 个槽位）**：第 2 个进程 `02-ac00c3b7` 运行期全机忙碌率达 **`31.03% > 20%`**，该重跑组同样不合格、**整组作废**；
- **`main-series-rerun/03-WORKTREE` 仅有启动横幅无样本的停下原因**：`run-step6-baseline-check.cjs` 在 `02-ac00c3b7` 记录 `31.03%` 后尚未提前跳出循环，继续通过 `r17.runOne` 启动了第 3 个进程 `03-WORKTREE`（`stdout.log` 写入 105 字节启动横幅 `Godot Engine v4.6.2.stable.custom_build.001aa128b...`，最后写入时间 `2026-12-14 10:23:26+08:00`）。由于 `run-step6-baseline-check.cjs` 在 `r17.runOne` 子进程返回后才落盘 `pre-launch-idle.json` 与 `launch.json`，而在 `03-WORKTREE` 尚处于预热/采样中途时（约 `10:23:26–10:24:24+08:00`），承载该后台任务的 T3 会话进程树中断重启，父 Node 驱动与运行中的 `03-WORKTREE` 子进程一并终止，因此目录内原样保留了 `105` 字节的 `stdout.log` 与 `0` 字节的 `stderr.log`，无 `sample.json`。两组原始文件均完整保留，不用于验收。

| 组别（均作废） | 槽位 | 版本 | 区组 | PID | 启动时间 (UTC) | 结束时间 (UTC) | 开始前忙碌率 (`preLaunchBusyPct`) | 运行期忙碌率 (`duringProcessBusyPct`) | 状态说明 |
| --- | --- | --- | ---: | ---: | --- | --- | ---: | ---: | --- |
| `main-series` | `01-nov28` | `d6662409` | 1 | 36728 | `02:06:58.440Z` | `02:07:52.967Z` | 8.57% | **21.63%** | 超 `20%`（作废） |
| `main-series` | `02-ac00c3b7` | `ac00c3b7` | 1 | 1304 | `02:08:05.458Z` | `02:08:58.979Z` | 8.04%（首测 20.12% 等待 11.4s） | 17.85% | 完成（同组作废） |
| `main-series` | `03-WORKTREE` | `8afd9526` | 1 | 36300 | `02:09:03.286Z` | `02:09:55.879Z` | 9.55% | 14.31% | 完成（同组作废） |
| `main-series` | `04-ac00c3b7` | `ac00c3b7` | 2 | 640 | `02:10:00.143Z` | `02:10:52.824Z` | 8.43% | 16.27% | 完成（同组作废） |
| `main-series` | `05-WORKTREE` | `8afd9526` | 2 | 25268 | `02:10:57.093Z` | `02:11:50.424Z` | 6.36% | 17.03% | 完成（同组作废） |
| `main-series` | `06-nov28` | `d6662409` | 2 | 27956 | `02:11:54.723Z` | `02:12:48.796Z` | 10.32% | **22.88%** | 超 `20%`（作废） |
| `main-series` | `07-WORKTREE` | `8afd9526` | 3 | 37168 | `02:12:53.095Z` | `02:13:49.386Z` | 11.18% | **30.33%** | 超 `20%`（作废） |
| `main-series` | `08-nov28` | `d6662409` | 3 | 37800 | `02:13:53.838Z` | `02:14:50.145Z` | 14.58% | **29.72%** | 超 `20%`（作废） |
| `main-series` | `09-ac00c3b7` | `ac00c3b7` | 3 | 7892 | `02:14:54.476Z` | `02:15:54.558Z` | 9.86% | **40.90%** | 超 `20%`（作废） |
| `main-series` | `10-nov28` | `d6662409` | 4 | 27144 | `02:16:07.044Z` | `02:17:01.251Z` | 8.47%（首测 33.14% 等待 11.4s） | **20.68%** | 超 `20%`（作废） |
| `main-series` | `11-WORKTREE` | `8afd9526` | 4 | 29088 | `02:17:14.030Z` | `02:18:16.168Z` | 10.34%（首测 40.46% 等待 11.4s） | **42.25%** | 超 `20%`（作废） |
| `main-series` | `12-ac00c3b7` | `ac00c3b7` | 4 | 35692 | `02:19:01.493Z` | `02:19:55.463Z` | 12.18%（25%–34% 等待 44.2s） | **20.60%** | 超 `20%`（作废） |
| `main-series-rerun` | `01-nov28` | `d6662409` | 1 | 8116 | `02:20:00.166Z` | `02:20:52.549Z` | 9.65% | 18.00% | 完成（同组作废） |
| `main-series-rerun` | `02-ac00c3b7` | `ac00c3b7` | 1 | 16728 | `02:20:56.847Z` | `02:21:54.135Z` | 9.94% | **31.03%** | 超 `20%`（重跑组作废） |
| `main-series-rerun` | `03-WORKTREE` | `8afd9526` | 1 | 未落盘 | 约 `02:21:58Z` | 约 `02:23:26Z` 中断 | 未落盘 | 未落盘 | 仅 `stdout.log` 启动横幅（T3 会话中断，无样本） |

---

### 5.2 正式交替计时基线检查（`.generated-checks/r17-e7-fix-interleaved-20261214`）

#### 5.2.1 交替计时机制与试跑结果（试跑不含最终构建、不计入正式结果）

- **实现机制**：每组同时启动全部被测进程，加载改名共同宿主副本 `.generated-checks/r17-e7-fix-interleaved-20261214/host/e1_common_host_v8136shared.exe`（每组运行前后均核对 SHA256 = `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`），17 份核心运行时 SDK JS 模块（除跨平台热更新辅助模块 `hot-update.js` 外）与 `ac00c3b7` 逐字节相同，本次 4 个并发槽位的全部 18 份模块、入口与驱动逐字节一致。Node 协调器通过本机回环 TCP 1 字节令牌调度：工作进程在计时区间外的等待阶段调用 `StreamPeerTCP.getU8()`（底层 Winsock `select(..., nullptr)` 内核阻塞等待，等待期 `0%` CPU 占用），收到令牌后执行单场景单轮 `prepare` → `Time.get_ticks_usec()` 包裹的 `run` → `cleanup` 并回传完成字节；20 轮预热与 20 轮采样全程任一时刻仅 1 个进程运行，每轮按槽位循环轮换先后顺序，同一场景同一轮 4 个版本的测量间隔小于 1 秒，逐轮核对全部 25 个场景的业务结果一致。
- **双进程试跑（`pilot-2proc`，仅 `nov28-a` 与 `nov28-b`，不计入正式结果）**：
  - `nov28-a`（`d6662409`，PID `11496`，`03:53:20.110Z`–`03:55:12.423Z`，`112.31s`，运行期全机忙碌率 `30.93%`）；
  - `nov28-b`（`d6662409`，PID `12852`，`03:53:20.128Z`–`03:55:12.367Z`，`112.24s`，运行期全机忙碌率 `30.93%`，纯采样期忙碌率 `31.42%`）；
  - 25 场景逐轮中位数比值的几何均值：**`nov28-b / nov28-a = 1.0064x`（`+0.64%`）**，`0` 次外部终止，确认阻塞轮转与同库比值正常。

#### 5.2.2 正式 4 组 × 4 进程 PID、起止时间与全机忙碌率（`pass-1` 一次有效，0 作废、0 重跑）

| 组别 | 轮换起始顺序 | 槽位 | 版本 / DLL SHA256 前 8 位 | PID | 启动时间 (UTC) | 结束时间 (UTC) | 时长 (s) | 组前忙碌率 | 进程运行期忙碌率 | 采样期忙碌率 | 退出码 |
| --- | --- | --- | --- | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Group 1 | `nov28-a, nov28-b, ac00c3b7, WORKTREE` | `0` | `nov28-a` (`d6662409`) | 37036 | `03:55:33.952Z` | `03:59:29.236Z` | 235.28 | 33.54% | 38.22% | 41.78% | 0 |
| Group 1 | 同上 | `1` | `nov28-b` (`d6662409`) | 36532 | `03:55:33.988Z` | `03:59:29.111Z` | 235.12 | 33.54% | 38.23% | 41.78% | 0 |
| Group 1 | 同上 | `2` | `ac00c3b7` (`a8c7011b`) | 36720 | `03:55:34.001Z` | `03:59:29.155Z` | 235.15 | 33.54% | 38.22% | 41.78% | 0 |
| Group 1 | 同上 | `3` | `WORKTREE` (`8afd9526`) | 26976 | `03:55:34.016Z` | `03:59:29.200Z` | 235.18 | 33.54% | 38.21% | 41.78% | 0 |
| Group 2 | `nov28-b, WORKTREE, nov28-a, ac00c3b7` | `0` | `nov28-a` (`d6662409`) | 37496 | `03:59:32.144Z` | `04:03:11.881Z` | 219.74 | 22.95% | 26.05% | 22.66% | 0 |
| Group 2 | 同上 | `1` | `nov28-b` (`d6662409`) | 37088 | `03:59:32.178Z` | `04:03:11.909Z` | 219.73 | 22.95% | 26.05% | 22.66% | 0 |
| Group 2 | 同上 | `2` | `ac00c3b7` (`a8c7011b`) | 36392 | `03:59:32.192Z` | `04:03:11.816Z` | 219.62 | 22.95% | 26.06% | 22.66% | 0 |
| Group 2 | 同上 | `3` | `WORKTREE` (`8afd9526`) | 8416 | `03:59:32.270Z` | `04:03:11.883Z` | 219.61 | 22.95% | 26.04% | 22.66% | 0 |
| Group 3 | `ac00c3b7, nov28-a, WORKTREE, nov28-b` | `0` | `nov28-a` (`d6662409`) | 37552 | `04:03:14.702Z` | `04:07:00.139Z` | 225.44 | 16.92% | 32.57% | 35.92% | 0 |
| Group 3 | 同上 | `1` | `nov28-b` (`d6662409`) | 27608 | `04:03:14.738Z` | `04:07:00.076Z` | 225.34 | 16.92% | 32.57% | 35.92% | 0 |
| Group 3 | 同上 | `2` | `ac00c3b7` (`a8c7011b`) | 21448 | `04:03:14.777Z` | `04:07:00.122Z` | 225.35 | 16.92% | 32.56% | 35.92% | 0 |
| Group 3 | 同上 | `3` | `WORKTREE` (`8afd9526`) | 19200 | `04:03:14.798Z` | `04:07:00.124Z` | 225.33 | 16.92% | 32.55% | 35.92% | 0 |
| Group 4 | `WORKTREE, ac00c3b7, nov28-b, nov28-a` | `0` | `nov28-a` (`d6662409`) | 16160 | `04:07:02.973Z` | `04:10:40.835Z` | 217.86 | 20.43% | 25.12% | 23.56% | 0 |
| Group 4 | 同上 | `1` | `nov28-b` (`d6662409`) | 36700 | `04:07:02.987Z` | `04:10:40.824Z` | 217.84 | 20.43% | 25.12% | 23.56% | 0 |
| Group 4 | 同上 | `2` | `ac00c3b7` (`a8c7011b`) | 21908 | `04:07:02.999Z` | `04:10:40.837Z` | 217.84 | 20.43% | 25.12% | 23.56% | 0 |
| Group 4 | 同上 | `3` | `WORKTREE` (`8afd9526`) | 38812 | `04:07:03.011Z` | `04:10:40.855Z` | 217.84 | 20.43% | 25.12% | 23.56% | 0 |

#### 5.2.3 有效性与验收汇总判定

- **同 DLL 有效性检验（`nov28-b / nov28-a`）**：25 个场景 4 组几何均值的总几何均值为 **`1.0074x`（`+0.74%`）**，位于 `[0.99, 1.01]` 有效区间内（各组自身 25 场景几何均值分别为 `0.9977x`、`0.9903x`、`1.0190x`、`1.0232x`），且 **25 个场景无任何单项超出 `[0.95, 1.05]`**（最小 `frame_mixed = 0.9800x`，最大 `signal_callback = 1.0430x`），**`pass-1` 首次测量即有效**。
- **`ac00c3b7 / nov28-a` 总体几何均值**：**`1.0055x`（`+0.55%`）**。
- **最终构建 `8afd9526 / nov28-a` 总体几何均值**：**`1.0167x`（`+1.67%` ≤ `1.02` 门限，通过）**；相对 `ac00c3b7` 总体几何均值为 `1.0103x`（`+1.03%`）。
- **最终构建 `8afd9526 / nov28-a` 单场景最大比值**：`node_parent_destroy =` **`1.0819x`（`+8.19%` ≤ `1.10` 门限，25 / 25 全部通过）**。

#### 5.2.4 全部 25 个场景逐组中位数比值与 4 组几何均值表

| # | 场景 | `FINAL / nov28-a` G1 | G2 | G3 | G4 | **`FINAL / nov28-a` 几何均值** | `ac00c3b7 / nov28-a` 几何均值 | `nov28-b / nov28-a` 几何均值 | `FINAL / ac00c3b7` 几何均值 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | `object_create_free` | 1.0083 | 1.0012 | 1.0478 | 1.0350 | **1.0229** (`+2.29%`) | 1.0080 (`+0.80%`) | 1.0179 (`+1.79%`) | 1.0094 (`+0.94%`) |
| 2 | `object_return_first_materialization` | 1.0128 | 1.0086 | 0.9775 | 1.0534 | **1.0127** (`+1.27%`) | 1.0032 (`+0.32%`) | 0.9978 (`−0.22%`) | 1.0048 (`+0.48%`) |
| 3 | `object_identity_cache_hit` | 1.0053 | 1.0242 | 1.0144 | 1.0225 | **1.0166** (`+1.66%`) | 1.0045 (`+0.45%`) | 1.0056 (`+0.56%`) | 1.0134 (`+1.34%`) |
| 4 | `object_explicit_free` | 1.0335 | 0.9874 | 1.1055 | 1.0759 | **1.0496** (`+4.96%`) | 1.0548 (`+5.48%`) | 1.0134 (`+1.34%`) | 0.9973 (`−0.27%`) |
| 5 | `node_parent_destroy` | 0.9994 | 1.0020 | 1.0678 | 1.2814 | **1.0819** (`+8.19%`) | 1.0112 (`+1.12%`) | 1.0316 (`+3.16%`) | 1.0732 (`+7.32%`) |
| 6 | `method_call` | 1.0115 | 1.0080 | 1.0225 | 0.9588 | **0.9999** (`−0.01%`) | 0.9797 (`−2.03%`) | 0.9997 (`−0.03%`) | 1.0276 (`+2.76%`) |
| 7 | `property_get_set` | 1.0143 | 0.9471 | 1.0322 | 0.9912 | **0.9957** (`−0.43%`) | 0.9910 (`−0.90%`) | 0.9884 (`−1.16%`) | 1.0021 (`+0.21%`) |
| 8 | `vector3_write` | 0.9451 | 0.9237 | 1.0744 | 1.0079 | **0.9860** (`−1.40%`) | 0.9781 (`−2.19%`) | 0.9856 (`−1.44%`) | 1.0040 (`+0.40%`) |
| 9 | `builtin_vector_method` | 0.9995 | 0.9995 | 1.0021 | 0.9984 | **0.9999** (`−0.01%`) | 0.9972 (`−0.28%`) | 0.9957 (`−0.43%`) | 1.0031 (`+0.31%`) |
| 10 | `signal_callback` | 0.9622 | 0.9888 | 0.9938 | 0.9907 | **0.9838** (`−1.62%`) | 0.9799 (`−2.01%`) | 1.0430 (`+4.30%`) | 1.0036 (`+0.36%`) |
| 11 | `array_create_push_get_mutate` | 0.9930 | 0.9303 | 1.0153 | 0.9761 | **0.9782** (`−2.18%`) | 0.9917 (`−0.83%`) | 0.9840 (`−1.60%`) | 0.9769 (`−2.31%`) |
| 12 | `dictionary_create_set_get_mutate` | 1.0673 | 1.0211 | 1.0095 | 1.0124 | **1.0273** (`+2.73%`) | 1.0139 (`+1.39%`) | 0.9814 (`−1.86%`) | 1.0074 (`+0.74%`) |
| 13 | `packed_byte_array_create_index_read_write` | 1.0450 | 1.0169 | 1.0435 | 1.0174 | **1.0306** (`+3.06%`) | 1.0281 (`+2.81%`) | 1.0391 (`+3.91%`) | 1.0030 (`+0.30%`) |
| 14 | `packed_int32_array_create_index_read_write` | 1.0678 | 1.0480 | 1.0454 | 1.0602 | **1.0553** (`+5.53%`) | 1.0056 (`+0.56%`) | 1.0188 (`+1.88%`) | 1.0689 (`+6.89%`) |
| 15 | `packed_int64_array_create_index_read_write` | 1.0343 | 1.0873 | 1.0628 | 1.0676 | **1.0628** (`+6.28%`) | 1.0092 (`+0.92%`) | 1.0023 (`+0.23%`) | 1.0538 (`+5.38%`) |
| 16 | `packed_float32_array_create_index_read_write` | 1.0085 | 0.9869 | 1.0094 | 0.9899 | **0.9986** (`−0.14%`) | 1.0843 (`+8.43%`) | 1.0228 (`+2.28%`) | 0.9293 (`−7.07%`) |
| 17 | `packed_float64_array_create_index_read_write` | 1.0774 | 0.9677 | 0.9603 | 0.9730 | **0.9935** (`−0.65%`) | 0.9694 (`−3.06%`) | 1.0270 (`+2.70%`) | 1.0084 (`+0.84%`) |
| 18 | `packed_string_array_create_index_read_write` | 1.0652 | 1.0221 | 1.0546 | 1.0257 | **1.0417** (`+4.17%`) | 1.0107 (`+1.07%`) | 1.0333 (`+3.33%`) | 1.0252 (`+2.52%`) |
| 19 | `packed_vector2_array_create_index_read_write` | 1.0053 | 0.9903 | 1.0124 | 0.9986 | **1.0016** (`+0.16%`) | 0.9942 (`−0.58%`) | 1.0088 (`+0.88%`) | 1.0018 (`+0.18%`) |
| 20 | `packed_vector3_array_create_index_read_write` | 1.0236 | 1.0203 | 1.0618 | 1.0546 | **1.0399** (`+3.99%`) | 1.0315 (`+3.15%`) | 1.0110 (`+1.10%`) | 0.9997 (`−0.03%`) |
| 21 | `packed_vector4_array_create_index_read_write` | 0.9648 | 0.9904 | 1.0364 | 1.0081 | **0.9996** (`−0.04%`) | 0.9941 (`−0.59%`) | 0.9936 (`−0.64%`) | 1.0060 (`+0.60%`) |
| 22 | `packed_color_array_create_index_read_write` | 0.9755 | 1.0132 | 1.0122 | 0.9945 | **0.9987** (`−0.13%`) | 0.9813 (`−1.87%`) | 0.9878 (`−1.22%`) | 1.0374 (`+3.74%`) |
| 23 | `frame_mixed` | 1.0166 | 0.9916 | 0.9998 | 0.9982 | **1.0015** (`+0.15%`) | 0.9781 (`−2.19%`) | 0.9800 (`−2.00%`) | 1.0064 (`+0.64%`) |
| 24 | `scene_churn` | 1.0145 | 1.0281 | 1.0433 | 1.0615 | **1.0367** (`+3.67%`) | 1.0481 (`+4.81%`) | 1.0365 (`+3.65%`) | 0.9922 (`−0.78%`) |
| 25 | `data_pipeline` | 1.0256 | 1.0418 | 0.9871 | 0.9935 | **1.0118** (`+1.18%`) | 0.9979 (`−0.21%`) | 0.9858 (`−1.42%`) | 1.0119 (`+1.19%`) |
| — | **25 场景总几何均值** | **1.0145** | **1.0013** | **1.0271** | **1.0242** | **1.0167 (`+1.67%`)** | **1.0055 (`+0.55%`)** | **1.0074 (`+0.74%`)** | **1.0103 (`+1.03%`)** |

> 注：`ac00c3b7 / nov28-a` 与 `nov28-b / nov28-a` 各场景的逐组（G1..G4）中位数比值完整保存在归档包 `interleaved-baseline/analysis.json` 与 `interleaved-baseline/summary.csv`。

#### 5.2.5 超过 `1.05x`（均 `<= 1.10x`）的 3 个场景逐进程 20 轮均值与慢进程分布说明

| 场景（4 组几何均值） | 慢进程分布判定 | 组别 | `nov28-a` 均值 (`ns`) | `nov28-b` 均值 (`ns`) | `ac00c3b7` 均值 (`ns`) | `WORKTREE` (`8afd9526`) 均值 (`ns`) | 同组逐轮中位数比值 (`FINAL / nov28-a`) |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| `node_parent_destroy` (`1.0819x`) | **仅部分进程慢**：G1、G2 与 `nov28-a` 持平（`0.9994x`、`1.0020x`），G4 的 `WORKTREE` 单个进程落入约 `3,704 ns` 的慢双态（`1.2814x`）拉高均值 | Group 1 | 3,496.91 | 3,543.50 | 3,405.87 | 3,430.53 | 0.9994 |
| 同上 | 同上 | Group 2 | 2,926.37 | 3,012.60 | 3,003.82 | 2,991.76 | 1.0020 |
| 同上 | 同上 | Group 3 | 2,941.99 | 3,143.92 | 3,116.14 | 3,185.38 | 1.0678 |
| 同上 | 同上 | Group 4 | 2,891.70 | 3,005.55 | 2,928.64 | **3,703.91** | **1.2814** |
| `packed_int32_array_create_index_read_write` (`1.0553x`) | **所有 4 组进程均慢**（4 组逐轮中位数比值 `1.0454–1.0678x`，属该版 DLL 的固定位置差别；对照同模板 `packed_float32` 为 `0.9986x` / 较 `ac00c3b7` 快 `7.07%`） | Group 1 | 810.06 | 784.88 | 833.76 | 866.02 | 1.0678 |
| 同上 | 同上 | Group 2 | 754.07 | 759.93 | 762.77 | 783.68 | 1.0480 |
| 同上 | 同上 | Group 3 | 809.12 | 851.62 | 826.58 | 891.00 | 1.0454 |
| 同上 | 同上 | Group 4 | 770.45 | 828.36 | 762.00 | 839.96 | 1.0602 |
| `packed_int64_array_create_index_read_write` (`1.0628x`) | **所有 4 组中位数比值均慢**（`1.0343–1.0873x`；G1 的 20 轮算术均值 `988.47 ns` 略低于 `nov28-a` `992.66 ns`，其余 3 组均值与中位数均慢，属同类容器回调固定位置差别） | Group 1 | 992.66 | 944.80 | 988.27 | 988.47 | 1.0343 |
| 同上 | 同上 | Group 2 | 866.97 | 854.32 | 890.79 | 967.92 | 1.0873 |
| 同上 | 同上 | Group 3 | 985.67 | 984.04 | 969.73 | 1,020.26 | 1.0628 |
| 同上 | 同上 | Group 4 | 909.04 | 915.00 | 932.24 | 975.97 | 1.0676 |

---

## 6. 对 `fix-batch-e7-2026-12-13.md` 的四处更正与 30 分钟长会话运行准备

### 6.1 对上一份 E7 批报告（`fix-batch-e7-2026-12-13.md`）的四处更正

1. **更正 3.3 节对剩余超标项的归因（审核第 2 条）**：
   - 原报告 3.3 节把 `packed_int32`、`scene_churn`、`packed_string` 和 `node_parent_destroy` 笼统归为“轻微跨轮次、堆布局波动”，与数据不符，更正如下：
   - `packed_string` 与 `scene_churn` 在 E7 批阶段 B 空闲组（及首组无干扰区组）每个区组、每个进程都比 `11-28` 和 `ac00c3b7` 慢（`packed_string` 4 区组 `1.066–1.094`、`scene_churn` `1.026–1.054`），`packed_int32` 在 4 个区组中有 3 个超过 `1.04`，它们是该份 DLL 的**固定差别**而非随机跨轮次波动。因 `ac00c3b7` 与最终构建的 JS 模块、入口和驱动哈希一致，保留的 E7、P9、R15 改动均不在三者的执行路径上，最可能与重编后代码/数据布局位置变化有关，**但具体原因未证实**（已在第 2 节经采样 profile 按事先定好的规则验证无代码原因）。
   - `node_parent_destroy` 属于**进程双态现象**（同一进程的 20 轮持续处于约 `2,650–3,000 ns` 快态或约 `3,300–3,700 ns` 慢态，`ac00c3b7` 也会出现慢态进程）：当最终构建 4 个进程中恰好有 1 个落入慢态时，4 组几何均值因此抬高约 `8%`。
2. **更正 3.2 节第 1 步与阶段 A 数据的证明效力（审核第 3 条）**：
   - 原报告 3.2 节第 1 步（全机 CPU 忙碌率 `22%–99%`，其中称为“空闲组”的一组实际为 `30%–64%`，区组比值波动达 `0.63–1.43`）以及阶段 A（主测忙碌率 `16%–46%`，值返回对比未记录忙碌率且紧接在 `59%–63%` 一组之后运行；不含 D 批代码的 `ac00c3b7` 自身也有多项比 `11-28` 慢 `9%–14%`）均在机器繁忙时采集，分辨不出 `3%` 量级的差别，**不能作为“阶段 A 11 项超标”或“E7 没有拖慢 E1”的依据**。
   - 相关结论由另外两项干净证据支撑，处理结果不变：（a）E7 的三项改动不在 E1 25 个场景的调用路径上，且在干净的阶段 B 空闲组（`14.5%–18.6%`）中最终构建对 `ac00c3b7` 的 25 场景总几何均值为 `0.9968`；（b）`12-12` 正式 E1 中 `object_identity_cache_hit` 与 `dictionary_create_set_get_mutate` 慢 `10.4%` 与 `10.6%`，撤掉 P7、P8、P10 后在阶段 B 空闲组中回到 `−1.05%` 与 `−0.90%`（本次交替计时中亦在 `1.0166x` 与 `1.0273x`），但现有数据不能单独区分这两项是由 P7 还是 P8 造成。
3. **更正第 5 节白名单缺失键数量与键名（审核第 4 条）**：
   - 原报告第 5 节写“白名单缺 18 个脚本键”并列出了 `upgrade:godot-cpp`、`package:sample-jd-minigame`、`test:hot-update-13-platforms` 等 `package.json` 中不存在的名字，特此更正：`package.json` 实际缺失的是 **19 个**跨平台脚本键，已在提交 `565fc74e` 中精确补入 [windows-v8-active-route-regression.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tests/windows-v8-active-route-regression.cjs)：
     - `package:{alipay,bilibili,honor,huawei,kuaishou,meituan,oppo,qq,taobao,vivo,xiaomi}-minigame`（11 个）；
     - `package:sample-domestic-minigames`、`package:sample-harmonyos-next`（2 个）；
     - `test:domestic-minigames`、`test:harmonyos-next-native-jsvm`、`test:minigame-13platform-hotupdate`、`test:minigame-profiles-and-auditor`、`test:minigame-remote-pck-cache`、`test:ts2cpp-v2-il2cpp`（6 个）。
4. **更正 6.2 节 30 分钟长会话命令路径及进程名防护（工单「30 分钟长会话」更正条）**：
   - 原报告 6.2 节写的 `tools/windows-v8-canonical-commercial/run-long-session.cjs` 文件不存在。实际与 `93.290` 相同的官方导出模板 30 分钟三并发长会话工具为 [run-canonical-long-session.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tools/windows-v8-runtime-validation/run-canonical-long-session.cjs)（3 个独立打包进程并行 × 60 轮 × 30 秒 / 12 次 `reload_bundle` 热重载，`performanceComparisonAllowed: false`）。
   - 同时已在 [v8-validation-launch.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tests/helpers/v8-validation-launch.cjs) 与 [run-canonical-long-session.cjs](file:///E:/project/cocos/workspace/godot/JsBradge/tools/windows-v8-runtime-validation/run-canonical-long-session.cjs) 中完成两项加固：（1）修复 `E6` 重构遗留的 `editorSha256` 未绑定变量，并将打包器与语法预检改用非 `godot*` 命名的编辑器副本 `tsx_editor_host_462.exe`（运行前后核对 SHA256 = `975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0`）；（2）将长会话 3 个并发工作进程的打包可执行文件名由 `godottsx_validation.exe` 改为不以 `godot` 开头的 **`tsx_validation_host.exe`**（配对 `tsx_validation_host.pck`，每个进程启动前与退出后均强制核对 SHA256 = 官方 Windows release 导出模板 `3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1`），支持 `--public-gdextension --current-speed-release` 直接绑定当前 `windows-release-v8-speed`（`8afd9526…`）。

### 6.2 审核与 R3 通过后的 30 分钟长会话单次执行命令

现按工单第 7 步停下交审。待审核者在当前最终提交上运行 R3（`npm run test:windows-v8-commercial-security`）并审核通过后，无需用户停止本机其他工作、亦无需再次等待授权，直接单次执行（不重试、不补样，若被外部终止则停下交审）：

```powershell
node tools/windows-v8-runtime-validation/run-canonical-long-session.cjs --public-gdextension --current-speed-release
```
