# 第 16 节 E7 修复批：30 分钟三并发官方导出模板长会话交付报告（2026-12-14）

## 1. 执行背景、单次运行边界与原始证据归档

本报告对应 [fix-work-order-2026-12-08.md](file:///E:/project/cocos/workspace/godot/JsBradge/fix-work-order-2026-12-08.md) 第 16 节末尾「E7 修复批审核（2026-12-14，审核者核对 `e598fa14`）」答复要求：在交替计时基线检查与审核者 R3（`e598fa14` 上退出码 `0`、用时 `471` 秒）均通过后，在本机其他工作照常进行的情况下，单次执行 30 分钟三并发官方导出模板长会话并提交结果与两项报告更正。

### 1.1 执行命令与单次运行完整性

- **执行提交（运行期 `HEAD`）**：`e598fa1416068bce78ce1c170e87cbc391d8d16f`（未修改任何 C++ Runtime、TS/JS SDK、宿主或长会话工具源码，`sourceUnchanged = true`）。
- **执行命令**：
  ```powershell
  node tools/windows-v8-runtime-validation/run-canonical-long-session.cjs --public-gdextension --current-speed-release
  ```
- **运行目录与主报告**：`.generated-checks/windows-v8-canonical-long-session/1797233807655-31884/report.json`（SHA256 `d1c88d7fdd78590f8c9ba0621009b3ffae34f5e25cd21cf9f3482b88d4ec9e30`），**`passed = true`**，`workers = 3`，`retries = 0`，`formalPerformanceSamples = 0`，`performanceComparisonAllowed = false`，`apiTimingCollected = false`。
- **关于启动前外层忙碌率监控包装器异常的透明说明**：
  - 首次尝试用外层 PowerShell 脚本采集全机忙碌率时（目录 `.generated-checks/windows-v8-canonical-long-session/1797233681954-39404`，原样保留不删），外层脚本自身在 `t = 30s` 因 `[System.IO.File]::ReadAllText` 读取 `Start-Process -RedirectStandardOutput` 占用的重定向日志触发文件共享锁 `IOException` 退出；此时 `run-canonical-long-session.cjs` 尚处于 `prepareTemplate` 转译 TypeScript SDK 阶段，**尚未写入 `inputs.json`、尚未执行语法预检与 `.pck` 打包、更未启动任何 `tsx_validation_host.exe` 工作进程（工作进程数 `0`、内存采样数 `0`）**。
  - 随后外层忙碌率监控改为纯 Node 内存管道流（`run-authorized-long-session-with-busy-monitor.cjs`），长会话本身仅运行 `1797233807655-31884` 这 **1 次**（3 个并发进程一次性跑满 30 分钟并全部以退出码 `0` 通过，无重试、无补样）。

### 1.2 原始数据归档包

- **文件路径**：[fix-batch-e7-long-session-raw-2026-12-14.zip](file:///E:/project/cocos/workspace/godot/JsBradge/fix-batch-e7-long-session-raw-2026-12-14.zip)
- **体积与文件数**：`3,443,669` 字节（`37` 个文件，`0` 份 R15 保密审计细节文件）
- **SHA256**：`c8a6353ef549671b445a3f76630d63e5905656aafb53c5d9d0878ed81c6a2a5c`
- **离线独立校验**：已解包至独立临时目录运行内置 `python verify.py` 通过（`ok: true`，校验全部 `36` 份受控文件 SHA256，并从 3 个进程的 `os-memory-samples.json`、`progress.jsonl`、`godot.stdout.log` 独立重算 `21,171` 条 OS 内存样本、180 个轮末握手距离、峰值内存、中位内存增长、12 次热重载与退出清理全零计数，与 `report.json` 逐字节一致）。

---

## 2. 被测二进制、非 `godot*` 进程名与运行前后 SHA256 核验

| 项目 | 路径 / 进程文件名 | SHA256（启动前与退出后双重核验一致） | 说明 |
| --- | --- | --- | --- |
| Windows `speed release` Runtime DLL | `.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll`（各进程硬链接至 `addons/runtime/runtime.dll`） | `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804` | `sourceFingerprint` `fe1565ac…`，`public-gdextension-v1`，`testProbes=false` |
| 官方 Windows release 导出模板宿主 | `%APPDATA%/Godot/export_templates/4.6.2.stable/windows_release_x86_64.exe` → 各进程工作目录 **`tsx_validation_host.exe`** | `3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1` | 进程名不以 `godot` 开头；3 个工作进程退出后均逐一复核 SHA256 不变 |
| 打包业务资源包 | 各进程工作目录 **`tsx_validation_host.pck`** | `28cf83f7...`（见 `template-launch/launch.json`，3 个工作进程退出后复核一致） | 仅封装 `GodotTSXValidationMainLoop` 入口，0 新增场景节点 |
| 语法预检与打包编辑器副本 | `.generated-checks/windows-v8-public-gdextension-hosts/tsx_editor_host_462.exe` | `975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0` | 官方 Godot `4.6.2-stable` 编辑器改名副本，运行前后核对一致 |
| 长期商业合同文件 | `tools/windows-v8-canonical-commercial/canonical-commercial-contract.json`（`public-gdextension` 模式） | `9047bb0c144cc9808be458f4ad28afb723ebca51c9e8d1957ba9d296585e4283` | 3 并发进程 × 60 轮 × 30 秒 / 每 5 轮 `reload_bundle` 热重载 |

---

## 3. 三个并发工作进程内存、采样间隔、热重载与清理结果

### 3.1 逐进程核心指标与合同门限对照表

| 指标 | 合同门限 | Worker 1 (`process-1`) | Worker 2 (`process-2`) | Worker 3 (`process-3`) | 判定 |
| --- | --- | --- | --- | --- | --- |
| 工作进程 PID / 文件名 | 不以 `godot` 开头 | **`39096`** (`tsx_validation_host.exe`) | **`20952`** (`tsx_validation_host.exe`) | **`25120`** (`tsx_validation_host.exe`) | 通过（3 独立 PID） |
| 活跃运行时长 (`durationMinutes`) | `>= 30.000 min` (`1,800,000 ms`) | **`30.006 min`** (`1,800,350 ms`) | **`30.005 min`** (`1,800,294 ms`) | **`30.005 min`** (`1,800,288 ms`) | **3/3 通过** |
| OS 内存采样总次数 (`osSampleCount`) | `>= 20`（目标 ~250 ms/次） | **`7,062`** | **`7,053`** | **`7,056`** | **3/3 通过** |
| **峰值 Working Set** (`maximumWorkingSetPeakBytes`) | `<= 512.00 MiB` (`536,870,912` B) | **`423.12 MiB`** (`443,670,528` B) | **`423.30 MiB`** (`443,858,944` B) | **`423.07 MiB`** (`443,617,280` B) | **3/3 通过** |
| **峰值 Private Bytes** (`maximumPrivateBytesPeakBytes`) | `<= 384.00 MiB` (`402,653,184` B) | **`296.47 MiB`** (`310,874,112` B) | **`295.57 MiB`** (`309,932,032` B) | **`296.39 MiB`** (`310,792,192` B) | **3/3 通过** |
| **Working Set 中位内存增长**（第 58–60 轮 vs 第 3–5 轮） | `<= 32.00 MiB` (`33,554,432` B) | **`+10.05 MiB`** (`10,543,104` B) | **`+11.92 MiB`** (`12,496,896` B) | **`+12.41 MiB`** (`13,008,896` B) | **3/3 通过** |
| **Private Bytes 中位内存增长**（第 58–60 轮 vs 第 3–5 轮） | `<= 32.00 MiB` (`33,554,432` B) | **`+8.85 MiB`** (`9,281,536` B) | **`+10.36 MiB`** (`10,858,496` B) | **`+11.88 MiB`** (`12,460,032` B) | **3/3 通过** |
| **轮末内存采样对账间隔** (`sampleDistanceMs` 最小 / 中位 / **最大**) | 最大值 `<= 750 ms` | `0 / 6.0 /` **`36 ms`** | `1 / 14.0 /` **`590 ms`** | `1 / 11.5 /` **`269 ms`** | **3/3 通过** |
| 连续两次周期 OS 采样原始间隔（最小 / 中位 / 最大，参考项） | 无独立门限（配置 `250 ms` + `.ready` 快采） | `16 / 252 / 788 ms` | `15 / 252 / 698 ms` | `15 / 252 / 499 ms` | 正常记录 |
| **真实热重载次数 (`reloadCount`)** / 会话数 | `12` 次热重载（`13` 个会话） | **`12` 次**（`13` 会话） | **`12` 次**（`13` 会话） | **`12` 次**（`13` 会话） | **3/3 通过** |
| 显式 `run_runtime_gc` 轮数 | `60` 次 | **`60` 次** | **`60` 次** | **`60` 次** | **3/3 通过** |
| 持久原生 `Node3D` 身份跨 12 次热重载一致性 | `2,048` 个实例 ID 13 会话全等 | `2,048 / 2,048` 全等 | `2,048 / 2,048` 全等 | `2,048 / 2,048` 全等 | **3/3 通过** |
| 进程期间全机 CPU 忙碌率（`ready` 至 `disposed`） | 仅记录、不作门限 | **`29.08%`** | **`29.08%`** | **`29.08%`** | 已记录 |
| 进程退出码与日志错误检查 | 退出码 `0`，无 `ERROR:` / `SCRIPT ERROR:` / 泄漏告警 | `0`（零报错、零泄漏） | `0`（零报错、零泄漏） | `0`（零报错、零泄漏） | **3/3 通过** |

### 3.2 最终销毁与六项关键资源归零核验

三个并发工作进程在完成第 60 轮与最后一次内存对账确认后，均执行退役包装器访问拒绝校验与 `dispose_runtime()` 完整卸载，实测结果全部一致：
- `retiredWrapperRejected = true`、`teardown.ok = true`、`allBackendsDisposed = true`、`nativeVariantSafepointError = 0`、`nativeVariantTeardownError = 0`；
- `typedObjectArenaAfter`：`engineObjectHostSessionOpen = false`、`activeRecordCount = 0`、`identityMapEntryCount = 0`、`signalConnectionCacheEntryCount = 0`、`engineObjectHostLiveBindingCount = 0`、`engineObjectHostCallbacksInFlight = 0`、`pendingGcReleaseCount = 0`、`pendingNativeDestroyCount = 0`、`pendingRefTransitionCount = 0`、`rejectedRefTransitionCount = 0`、`jsOwnedNodeCount = 0`（`lifetimeBackend = "public-gdextension-v1"`、`strongNonRefWrapperPolicy = false`）；
- `nativeVariantAfter`：`activeRecordCount = 0`、`pendingGcReleaseCount = 0`、`awaitingGcReleaseCount = 0`、`reservedRecordCount = 0`、`outstandingBackingStoreCount = 0`；
- `variantCellAfter.activeCount = 0`、`finalHandles.activeHandleCount = 0`、`finalSnapshot.instanceCount = 0`、`finalSnapshot.dispatcherStats.payloadStore.objectCount = 0`。

---

## 4. 运行期间的全机 CPU 忙碌率记录

按用户决定，长会话运行期间本机上的其他工作全部照常进行，由外层 Node 监控器通过 `os.cpus()`（Win32 系统空闲与总处理器时间增量）按 30 秒固定时间窗全程记录（完整 61 个时间窗序列见归档 `busy-monitor/long-session-system-busy-20261214.json`）：

- **启动前 3 秒全机忙碌率**：**`29.30%`**（启动前可用物理内存 `10,231.78 MiB`）；
- **命令全周期（`2026-12-14T07:36:47.573Z` 至 `08:07:22.109Z`，共 `1,834.54` 秒）全机平均忙碌率**：**`29.10%`**；
- **3 个工作进程并发活跃区间（`07:37:12Z` 至 `08:07:13Z`）全机平均忙碌率**：**`29.08%`**；
- **61 个 30 秒时间窗忙碌率分布**：
  - 最小值：**`11.67%`**（第 19 窗，约 `9.5` 分钟处）；
  - 中位数：**`25.24%`**；
  - 最大值：**`69.57%`**（中段后台并发任务突发期；在此期间单进程句柄 `NtQueryInformationProcess` + `15 ms` `.ready` 轮询仍将轮末采样对账间隔控制在最高 `590 ms <= 750 ms`）。

---

## 5. 对 `fix-batch-e7-fix-2026-12-14.md` 的两处非阻塞更正说明

按「E7 修复批审核」列出的两项非阻塞更正补充如下：

1. **更正 `fix-batch-e7-fix-2026-12-14.md` 第 5.2.5 节对 `packed_int32`、`packed_int64` 的原因表述**：
   - 原报告 5.2.5 节表格中将 `packed_int32_array_create_index_read_write` 与 `packed_int64_array_create_index_read_write` 写作“属该版 DLL 的固定位置差别 / 属同类容器回调固定位置差别”。
   - 因代码或数据布局导致这几项差别的微观原因并未证实，现统一更正为**「属该版 DLL 的固定差别，原因未证实」**，与该报告第 2.1 节及第 6.1 节一致。
2. **补充说明 `fix-batch-e7-fix-2026-12-14.md` 第 4.3 节（第 5 节门禁）运行的提交号**：
   - 该报告第 4.3 节记录的 18 项第 5 节门禁（运行时间 `2026-12-14 08:48–09:47+08:00` / `00:48–01:47 UTC`，`summary.json` 中 `headCommit = 54a30f3315b1b191f1b1e920163adebd63ef3da4`）是在提交 **`54a30f33`** 上运行的，早于最后一个交付提交 **`e598fa14`**。
   - `54a30f33` 至 `e598fa14` 之间的代码改动仅涉及 `tests/helpers/v8-validation-launch.cjs` 与 `tools/windows-v8-runtime-validation/run-canonical-long-session.cjs` 中官方导出模板打包启动路径（常规门禁不走该打包启动路径，13 份原生产物与 SDK 均无变化）；在该改动完成后，`test:windows-v8-active-route`、`test:project-doc-status`、`test:source-chinese-readability`、3 轮打包启动预检、审核者在 `e598fa14` 上运行的 R3 以及本次 30 分钟官方导出模板长会话均已实际走通并以退出码 `0` 通过。
