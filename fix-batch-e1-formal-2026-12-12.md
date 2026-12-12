# E1 正式对比报告：speed release 与 shipping 发版对比（P10 修复后，2026-12-12）

按用户 2026-12-12 单次明确授权，在已通过 R3 商业安全门禁的提交 `5af2b195c875260f82bb1fb9820c617b0a4ad44d` 上，依次串行运行了 **E1 `speed release` 正式对比**与 **`shipping 发版对比`**各一次（无重试、无补样，正式运行期间未执行任何并行构建、报告整理或 Git 操作）。两组均以退出码 **0** 完成：

- **`speed release` 正式组（`d-20261212-speed-release`）**：北京时间 `16:21:13.378` 至 `16:35:14.493`（`841.12` 秒），5 对共 10 个进程、5,000 个采样耗时。22 个核心场景、7 个机制族与 3 个商业工作负载全部通过正式合同预算（`canonicalMechanismMatrixClosed=true`、`commercialWorkloadsClosed=true`、`windowsCanonicalPerformanceClosed=true`；唯一剩余项为未在本次单次授权内的 30 分钟长会话 `long-session:evidence-missing`）。基础报告附加的逐配对无减速检查达到 **22/22 核心场景、25/25 全部场景每对进程耗时比均 ≤ 1（共 125/125 对全胜，全部 25 项的单侧 95% 上界均 < 0.98）**，恢复了 11-28 的全胜记录。与 12-11（P8 修复前）相比，四种 packed 值数组绝对耗时下降 **33.52%–41.54%**，与 11-28 相比变化为 **−0.73% 至 −2.65%**（同期 GodotJS 对照变化 −0.85% 至 +0.39%）。
- **`shipping 发版对比`组（`formal-d-20261212-speed-release`）**：北京时间 `16:35:41.317` 至 `16:46:58.363`（`677.05` 秒），5 对共 10 个进程全部退出 `0`（未出现 R15 `[E_ENV_799]` 误杀），5 个 GodotTSX 发版进程的 5,000 个预热与采样业务结果逐 slot 与本次 `speed release` 完全一致。按发版验收单独报告（不作原合同闭合声明；进程内 V8 版本和九项原生计数为**未验证**）：25/25 个场景的五对几何均值耗时比均 `< 1`（其中 23/25 项五对均 ≤ 1，`frame_mixed` 比值 `0.6380`、`data_pipeline` `0.8700`、`scene_churn` `0.9943` 与 GodotJS 持平）。

原始样本、报告、准入回执与控制器日志已完整打包于 [`fix-batch-e1-formal-raw-2026-12-12.zip`](fix-batch-e1-formal-raw-2026-12-12.zip)（SHA256 `ff1dc30adcd53c32f5d080bf8269b97e526593c6c64d1f23552e01feda487237`）。

---

## 1. E1 `speed release` 正式对比（`d-20261212-speed-release`）

### 1.1 宿主、产物与启动前机器空闲核验

- **共同宿主**：仅含 GodotJS 自定义模块（`b1d8b3f4d4688d216657364ddc53db0813444411`）的 Godot 4.6.2 Windows `template_release`，SHA256 `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`（与 12-11 相同，与历史 11-28 双模块宿主 `b6c6efe7…` 不同）。
- **GodotTSX 运行库**：公开 GDExtension `windows-release-v8-speed` DLL，SHA256 `03039eae6a89f6318a44a5878c632bfe304971f9d6b5a333786bc27e66498672`（`sourceFingerprint` `6a64d5279e9ca9ac0c869f98aa086c59d0648e81b53d3489d2794ea18fd12dfd`），启动前已核对 `.generated-checks/native-runtime-speed/`、演示工程 `windows/release/` 及非计时准入回执 `1797052898537-33156.json`（SHA256 `fa1b6062ea553b3d1b9ae390a2a5809e7bad953637c0d6756af36aa83859a014`）均未变化。
- **V8 版本与调度**：构建回执与 10 个进程实测均报告 V8 `13.6.233.17`（`v8-version.h` SHA256 `7a945b923eec649417fc366a50b1439af006869ca764f37d1d07be15eed47802`），亲和掩码 `0xfff`、优先级 `High`。
- **与旧原合同记录的边界差异**：自 `26db456f` 起，`godottsx-runner.cjs` 在每个场景的计时边界之外记录 20 个 `warmupResults` 与 20 个 `measuredResults`（每进程各 500 项，供 `shipping` 组逐轮对照），计时区间仍严格只包住场景执行本身。
- **启动前机器状态**（系统可见物理内存 `32,639.93 MiB`，无 `godot*`/`ShippingCase*`/`cl`/`link`/`scons*` 竞争进程）：

| 北京时间 | 可用内存 (MiB) | CPU 忙碌 (%) | D 盘空闲 (%) | D 盘队列 | D 盘 (KiB/s) | E 盘空闲 (%) | E 盘队列 | E 盘 (KiB/s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16:20:59.035 | 16,638.28 | 8.0 | 99.0 | 0 | 0.00 | 99.0 | 0 | 0.00 |
| 16:21:07.410 | 16,590.23 | 8.0 | 99.0 | 0 | 0.00 | 99.0 | 0 | 0.00 |
| 16:21:10.057 | 16,584.04 | 8.0 | 87.0 | 0 | 990.53 | 99.0 | 0 | 0.00 |
| 16:21:12.698 | 16,580.92 | 7.0 | 99.0 | 0 | 0.00 | 99.0 | 0 | 0.00 |

执行命令：
```powershell
node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension --run-id d-20261212-speed-release
```

### 1.2 进程配对、原生计数与机制族预算判定

| 对次 | 先启动引擎 | GodotJS PID | GodotTSX PID | GodotJS 启动 (UTC) | GodotTSX 启动 (UTC) |
| ---: | --- | ---: | ---: | --- | --- |
| 1 | GodotJS | 28372 | 29112 | `08:21:47.697Z` | `08:23:19.380Z` |
| 2 | GodotTSX | 14944 | 20724 | `08:25:32.768Z` | `08:24:33.976Z` |
| 3 | GodotJS | 25072 | 22068 | `08:26:48.358Z` | `08:28:20.097Z` |
| 4 | GodotTSX | 27716 | 17220 | `08:30:35.042Z` | `08:29:36.237Z` |
| 5 | GodotJS | 31864 | 2520 | `08:31:50.616Z` | `08:33:22.453Z` |

五个 GodotTSX 正式进程实测的九项原生计数与两项派发计数全部逐进程一致（能力位 `131071`）：

| 指标 | 每进程实测值 | 指标 | 每进程实测值 |
| --- | ---: | --- | ---: |
| `wrapperAllocationCount` | 7,897,762 | `recordAllocationCount` | 10,001 |
| `nativeCellCreateCount` | 0 | `recordReuseCount` | 7,887,761 |
| `releaseQueueDrainCount` | 2 | `gcEnqueueCount` | 0 |
| `reservedRecordCount` | 0 | `drainedRecordCount` | 0 |
| `awaitingGcReleaseCount` | 0 | `generatedMethodDispatchCount` / `Property` | 64,119,452 / 42,720,007 |

**7 个机制族与 3 个商业工作负载合同预算判定（全部通过）**：

| 类别 / ID | 预算规则 | 耗时比几何均值 | 单侧 95% 上界 | 加速比 95% 下界 | 判定 |
| --- | --- | ---: | ---: | ---: | --- |
| 机制族 `object_lifecycle` | 均值 ≤ 1.05，上界 ≤ 1.10 | 0.8889 | 0.8939 | 1.1187x | 通过 |
| 机制族 `receiver_method_signature` | 均值 ≤ 1.05，上界 ≤ 1.10 | 0.7047 | 0.7308 | 1.3684x | 通过 |
| 机制族 `property_basic_value` | 均值 ≤ 1.05，上界 ≤ 1.10 | 0.3632 | 0.3678 | 2.7191x | 通过 |
| 机制族 `builtin_utility` | 加速比 95% 下界 ≥ 1.20x | 0.0129 | 0.0130 | 76.6655x | 通过 |
| 机制族 `signal_callable` | 均值 ≤ 1.10，上界 ≤ 1.15 | 0.9312 | 0.9495 | 1.0532x | 通过 |
| 机制族 `variant_container` | 加速比 95% 下界 ≥ 1.05x | 0.5710 | 0.5755 | 1.7377x | 通过 |
| 机制族 `packed_array` | 加速比 95% 下界 ≥ 1.20x | 0.6281 | 0.6335 | 1.5785x | 通过 |
| 商业负载 `frame_mixed` | 均值 ≤ 1.05，上界 ≤ 1.10 + 绝对帧门 | 0.6526 | 0.6606 | 1.5137x | 通过 |
| 商业负载 `scene_churn` | 均值 ≤ 1.05，上界 ≤ 1.10 | 0.9358 | 0.9458 | 1.0573x | 通过 |
| 商业负载 `data_pipeline` | 均值 ≤ 1.05，上界 ≤ 1.10 | 0.8979 | 0.9022 | 1.1084x | 通过 |

**正式报告八项标志**：`canonicalMechanismMatrixClosed=true`、`commercialWorkloadsClosed=true`、`windowsCanonicalPerformanceClosed=true`、`longSessionAbsoluteMemoryClosed=false`、`windowsCanonicalCommercialClosed=false`、`runtimeModificationAllowed=false`、`finalCommercialClaimAllowed=false`、`crossPlatformSynchronizationAllowed=false`；`blockers=["long-session:evidence-missing"]`。

### 1.3 `speed release` 25 个场景完整结果

P50、P95 取每侧 5 个进程共 100 个采样耗时的最近秩分位数（单位 `ns/op`）。22 个核心场景均满足原子预算（均值 ≤ 1.25、上界 ≤ 1.35），且 **25/25 项均满足五对进程每一对耗时比 ≤ 1**。

| 场景 | GodotJS P50 | GodotJS P95 | GodotTSX P50 | GodotTSX P95 | 耗时比 | 95% 上界 | 五对 ≤ 1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `object_create_free` | 2,462.20 | 2,539.80 | 2,208.30 | 2,269.90 | 0.8946 | 0.9060 | 5/5 |
| `object_return_first_materialization` | 20,583.40 | 20,994.20 | 20,073.60 | 20,497.90 | 0.9752 | 0.9774 | 5/5 |
| `object_identity_cache_hit` | 153.02 | 160.61 | 126.40 | 128.46 | 0.8202 | 0.8324 | 5/5 |
| `object_explicit_free` | 1,038.70 | 1,080.00 | 884.70 | 922.80 | 0.8484 | 0.8586 | 5/5 |
| `node_parent_destroy` | 2,982.70 | 3,074.10 | 2,728.10 | 2,805.60 | 0.9143 | 0.9233 | 5/5 |
| `method_call` | 92.16 | 99.15 | 65.02 | 67.90 | 0.7047 | 0.7308 | 5/5 |
| `property_get_set` | 181.90 | 195.08 | 134.65 | 143.28 | 0.7375 | 0.7523 | 5/5 |
| `vector3_write` | 769.23 | 807.12 | 138.05 | 143.91 | 0.1789 | 0.1799 | 5/5 |
| `builtin_vector_method` | 716.00 | 751.23 | 9.28 | 9.48 | 0.0129 | 0.0130 | 5/5 |
| `signal_callback` | 369.60 | 459.90 | 351.80 | 369.10 | 0.9312 | 0.9495 | 5/5 |
| `array_create_push_get_mutate` | 2,699.70 | 2,848.90 | 1,561.70 | 1,623.30 | 0.5752 | 0.5816 | 5/5 |
| `dictionary_create_set_get_mutate` | 3,620.50 | 3,756.60 | 2,057.00 | 2,104.90 | 0.5669 | 0.5704 | 5/5 |
| `packed_byte_array_create_index_read_write` | 1,128.80 | 1,213.70 | 695.60 | 725.60 | 0.6185 | 0.6246 | 5/5 |
| `packed_int32_array_create_index_read_write` | 1,175.70 | 1,272.10 | 691.90 | 728.30 | 0.5871 | 0.5901 | 5/5 |
| `packed_int64_array_create_index_read_write` | 1,319.00 | 1,438.00 | 830.70 | 897.70 | 0.6250 | 0.6374 | 5/5 |
| `packed_float32_array_create_index_read_write` | 1,186.60 | 1,268.60 | 717.40 | 770.10 | 0.6094 | 0.6123 | 5/5 |
| `packed_float64_array_create_index_read_write` | 1,191.40 | 1,314.40 | 713.40 | 759.30 | 0.5998 | 0.6068 | 5/5 |
| `packed_string_array_create_index_read_write` | 2,374.20 | 2,542.20 | 2,117.70 | 2,265.50 | 0.8926 | 0.9107 | 5/5 |
| `packed_vector2_array_create_index_read_write` | 3,704.00 | 3,959.10 | 1,589.40 | 1,657.90 | 0.4264 | 0.4295 | 5/5 |
| `packed_vector3_array_create_index_read_write` | 3,775.20 | 4,087.40 | 1,737.00 | 1,824.60 | 0.4549 | 0.4573 | 5/5 |
| `packed_vector4_array_create_index_read_write` | 3,825.80 | 4,099.00 | 1,887.30 | 2,030.60 | 0.4959 | 0.5017 | 5/5 |
| `packed_color_array_create_index_read_write` | 4,114.00 | 4,426.50 | 1,855.70 | 2,026.30 | 0.4520 | 0.4539 | 5/5 |
| `frame_mixed` | 638,888.33 | 660,480.00 | 417,121.67 | 423,240.00 | 0.6526 | 0.6606 | 5/5 |
| `scene_churn` | 1,500,875.00 | 1,551,450.00 | 1,406,250.00 | 1,443,850.00 | 0.9358 | 0.9458 | 5/5 |
| `data_pipeline` | 830,165.00 | 849,331.67 | 746,410.00 | 756,426.67 | 0.8979 | 0.9022 | 5/5 |

---

## 2. `shipping 发版对比`（`formal-d-20261212-speed-release`）

> 按第 14 节发版验收规则单独报告：shipping 出于商业安全设计物理剥离了调试与诊断导出接口，**进程内 V8 版本与九项原生计数均为未验证**，本节不写成原合同闭合通过。

### 2.1 构建回执证明、加盖产物对应关系与启动方式

1. **V8 版本与加盖产物对应链**：
   - 两侧构建回执均绑定 V8 `13.6.233.17`（`v8-version.h` SHA256 均为 `7a945b923eec649417fc366a50b1439af006869ca764f37d1d07be15eed47802`）。
   - 基础发版库 `.generated-checks/native-runtime-shipping/windows/release-v8-speed-shipping/godottsx_runtime.dll`（SHA256 `f7352495df4dc2220569a396892cc2af35abb50079eb1a0def054912b5db7f1e`，provenance SHA256 `ee5f7f178f57cb0b3bb743766351da50da2f8e10a7da5adf661a956926c1b64a`，`inputFingerprint` `391cccadc305395ac52f60fce20af83ef1b73e44c9d3c09e2678055250e8c93b`）由 `runExportWindows` 导出前、后两次校验哈希，加盖单包白盒密钥与宿主 `.text` 摘要及离线 `Ed25519` 公钥后生成包内 `gd_native_core.dll`（70,947,328 字节，SHA256 `8a086374388fa899b90019c3fb2f87c07e1e5ae64615b395e5bd6a0caf8d47be`），与 `ShippingCase.pck`（3,007,384 字节，SHA256 `5265f68bfdd698d777e77b672ce5e57e70aa49622979a92402a73f4357af24eb`，内含 V8 字节码加密容器 `.jse` SHA256 `a442399e…`，明文 JS/TS 计数为 0，未开启 `@gdclass` C++20 晋升）和 `ShippingCase.exe`（即共同宿主 `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`）一并记录于导出回执 `distribution.json` 及准入回执 `shipping/admission-NFCsPp/admission.json`（SHA256 `d3ef5f9fe2ee4dbcb11cc114ca374bf4a8eac68e0446e464a4df9a176cfc6bcf`）。
2. **两侧启动方式与控制器采样差异**：
   - **GodotJS 一侧**：复用 `release` 组相同的工程生成器与工作负载，启动命令为 `<common-host.exe> --headless --path <slot/godotjs/project/benchmark> --quit-after 120 -- --godottsx-windows-v8-benchmark-core`。
   - **GodotTSX shipping 一侧**：在 `admission-NFCsPp/game/` 目录启动 `ShippingCase.exe --headless`，环境变量传入 `GODOTTSX_SHIPPING_COMPARISON_MODE=formal`、输出路径及相同的 `High` 优先级与 `0xfff` 亲和掩码。
   - **五对交错顺序**：与 `release` 组完全一致，依次为 `GodotJS → GodotTSX`、`GodotTSX → GodotJS`、`GodotJS → GodotTSX`、`GodotTSX → GodotJS`、`GodotJS → GodotTSX`。
   - **与 `release` 组控制器的差异**：`shipping` 正式运行在每个子进程（含 GodotJS 和 GodotTSX 两侧）启动前和退出后，各在计时区间外启动一次 PowerShell 读取可用物理内存与磁盘计数器；`release` 组没有这一步。
   - **逐轮业务等价性**：5 个 GodotTSX shipping 进程各自的 25 个场景 ×（20 轮预热 + 20 轮测量）共 **5,000 个业务结果**，已与 `d-20261212-speed-release` 同一 slot 的原始样本逐项比对，100% 相等。

### 2.2 启动前机器核验与 10 个正式进程前后机器快照

Group 2 启动前（Group 1 退出并完成只读 `--check-admission` 后）四次采样：

| 北京时间 | 可用内存 (MiB) | CPU 忙碌 (%) | D 盘空闲 (%) | D 盘队列 | D 盘 (KiB/s) | E 盘空闲 (%) | E 盘队列 | E 盘 (KiB/s) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 16:35:32.458 | 17,116.85 | 12.0 | 99.0 | 0 | 47.91 | 100.0 | 0 | 0.00 |
| 16:35:35.410 | 17,105.06 | 6.0 | 99.0 | 0 | 543.64 | 99.0 | 0 | 367.75 |
| 16:35:38.043 | 17,103.64 | 10.0 | 99.0 | 0 | 127.85 | 99.0 | 0 | 239.72 |
| 16:35:40.677 | 17,100.84 | 10.0 | 99.0 | 0 | 143.73 | 99.0 | 0 | 0.00 |

执行命令：
```powershell
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --formal .generated-checks/windows-v8-canonical-commercial/shipping/admission-NFCsPp/admission.json .generated-checks/windows-v8-canonical-commercial/mechanism-runs/d-20261212-speed-release
```

10 个正式进程按实际启动顺序的起止时间、PID、退出码及前后机器快照（全程 20 次采样 D、E 盘队列均为 `0`）：

| 顺序 | Slot | 引擎 | PID | 进程启动 (UTC) | 进程结束 (UTC) | 退出码 | 启动前可用内存 (MiB) | 启动前 D/E 空闲% (队列) | 退出后可用内存 (MiB) | 退出后 D/E 空闲% (队列) |
| ---: | ---: | --- | ---: | --- | --- | ---: | ---: | --- | ---: | --- |
| 1 | 1 | GodotJS | 30600 | `08:35:58.706Z` | `08:37:10.220Z` | 0 | 17,022.32 | 99 / 99 (0 / 0) | 16,997.00 | 99 / 99 (0 / 0) |
| 2 | 1 | GodotTSX | 30440 | `08:37:18.693Z` | `08:38:12.900Z` | 0 | 16,990.95 | 99 / 99 (0 / 0) | 16,987.63 | 99 / 99 (0 / 0) |
| 3 | 2 | GodotTSX | 23644 | `08:38:13.893Z` | `08:39:07.719Z` | 0 | 16,987.01 | 99 / 99 (0 / 0) | 17,162.37 | 99 / 99 (0 / 0) |
| 4 | 2 | GodotJS | 21236 | `08:39:10.203Z` | `08:40:21.445Z` | 0 | 17,173.91 | 99 / 99 (0 / 0) | 17,169.59 | 99 / 99 (0 / 0) |
| 5 | 3 | GodotJS | 8472 | `08:40:26.634Z` | `08:41:37.873Z` | 0 | 17,171.72 | 99 / 99 (0 / 0) | 17,187.23 | 99 / 99 (0 / 0) |
| 6 | 3 | GodotTSX | 29388 | `08:41:41.367Z` | `08:42:35.187Z` | 0 | 17,181.63 | 99 / 99 (0 / 0) | 17,179.96 | 99 / 100 (0 / 0) |
| 7 | 4 | GodotTSX | 25192 | `08:42:36.180Z` | `08:43:30.278Z` | 0 | 17,180.49 | 100 / 100 (0 / 0) | 17,207.55 | 99 / 99 (0 / 0) |
| 8 | 4 | GodotJS | 31076 | `08:43:32.812Z` | `08:44:44.433Z` | 0 | 17,209.81 | 99 / 99 (0 / 0) | 17,221.49 | 99 / 99 (0 / 0) |
| 9 | 5 | GodotJS | 30932 | `08:44:49.342Z` | `08:46:00.296Z` | 0 | 17,216.82 | 99 / 99 (0 / 0) | 17,201.13 | 99 / 99 (0 / 0) |
| 10 | 5 | GodotTSX | 33784 | `08:46:03.747Z` | `08:46:57.475Z` | 0 | 17,184.29 | 77 / 90 (0 / 0) | 17,202.68 | 99 / 99 (0 / 0) |

### 2.3 `shipping 发版对比` 25 个场景完整结果

后三列按同一统计算法给出五对进程的参考耗时比几何均值、单侧 95% 上界与逐对无减速对数（`node_parent_destroy` 第 1、3 对为 `1.0076`、`1.0136`，`scene_churn` 第 4、5 对为 `1.0075`、`1.0029`，两项单侧 95% 上界分别为 `1.0063` 与 `1.0017`，与 GodotJS 持平；其余 23 项均明显快于 GodotJS）。7 个机制族参考几何均值 / 95% 上界依次为：`object_lifecycle` `0.9177 / 0.9238`、`receiver_method_signature` `0.6957 / 0.7006`、`property_basic_value` `0.3667 / 0.3681`、`builtin_utility` `0.0140 / 0.0141`（加速比下界 `71.14x`）、`signal_callable` `0.9213 / 0.9305`、`variant_container` `0.7434 / 0.7491`（加速比下界 `1.335x`）、`packed_array` `0.6259 / 0.6274`（加速比下界 `1.594x`）。

| 场景 | GodotJS P50 | GodotJS P95 | shipping P50 | shipping P95 | 参考耗时比 | 参考 95% 上界 | 五对 ≤ 1 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | :---: |
| `object_create_free` | 2,469.80 | 2,538.20 | 2,366.60 | 2,426.80 | 0.9583 | 0.9622 | 5/5 |
| `object_return_first_materialization` | 20,436.10 | 20,873.90 | 20,081.30 | 20,408.10 | 0.9853 | 0.9880 | 5/5 |
| `object_identity_cache_hit` | 152.62 | 157.17 | 115.38 | 119.39 | 0.7565 | 0.7603 | 5/5 |
| `object_explicit_free` | 1,043.90 | 1,094.40 | 957.70 | 998.10 | 0.9164 | 0.9341 | 5/5 |
| `node_parent_destroy` | 3,009.20 | 3,086.90 | 3,001.20 | 3,083.60 | 0.9945 | 1.0063 | 3/5 |
| `method_call` | 90.08 | 94.34 | 63.00 | 64.64 | 0.6957 | 0.7006 | 5/5 |
| `property_get_set` | 181.52 | 187.35 | 134.55 | 141.92 | 0.7460 | 0.7508 | 5/5 |
| `vector3_write` | 761.16 | 806.39 | 138.55 | 142.98 | 0.1803 | 0.1821 | 5/5 |
| `builtin_vector_method` | 713.41 | 739.78 | 9.96 | 10.10 | 0.0140 | 0.0141 | 5/5 |
| `signal_callback` | 366.90 | 407.20 | 343.00 | 368.50 | 0.9213 | 0.9305 | 5/5 |
| `array_create_push_get_mutate` | 2,684.60 | 2,825.70 | 1,763.00 | 1,837.80 | 0.6550 | 0.6627 | 5/5 |
| `dictionary_create_set_get_mutate` | 3,596.10 | 3,750.70 | 3,036.10 | 3,102.30 | 0.8436 | 0.8474 | 5/5 |
| `packed_byte_array_create_index_read_write` | 1,121.20 | 1,206.40 | 648.70 | 685.70 | 0.5791 | 0.5842 | 5/5 |
| `packed_int32_array_create_index_read_write` | 1,160.60 | 1,277.60 | 686.50 | 719.70 | 0.5879 | 0.5914 | 5/5 |
| `packed_int64_array_create_index_read_write` | 1,313.70 | 1,434.90 | 767.50 | 814.40 | 0.5830 | 0.5904 | 5/5 |
| `packed_float32_array_create_index_read_write` | 1,178.90 | 1,249.60 | 680.20 | 726.50 | 0.5782 | 0.5856 | 5/5 |
| `packed_float64_array_create_index_read_write` | 1,196.70 | 1,290.40 | 673.20 | 714.50 | 0.5640 | 0.5682 | 5/5 |
| `packed_string_array_create_index_read_write` | 2,367.20 | 2,524.90 | 2,210.80 | 2,324.90 | 0.9320 | 0.9361 | 5/5 |
| `packed_vector2_array_create_index_read_write` | 3,752.90 | 4,002.70 | 1,546.30 | 1,629.80 | 0.4120 | 0.4171 | 5/5 |
| `packed_vector3_array_create_index_read_write` | 3,752.20 | 4,040.90 | 1,745.30 | 1,828.20 | 0.4609 | 0.4634 | 5/5 |
| `packed_vector4_array_create_index_read_write` | 3,772.40 | 4,102.40 | 1,867.70 | 1,948.90 | 0.4917 | 0.4937 | 5/5 |
| `packed_color_array_create_index_read_write` | 4,128.00 | 4,409.50 | 1,896.10 | 2,021.40 | 0.4582 | 0.4623 | 5/5 |
| `frame_mixed` | 635,880.00 | 647,276.67 | 405,416.67 | 412,741.67 | 0.6380 | 0.6397 | 5/5 |
| `scene_churn` | 1,505,950.00 | 1,549,525.00 | 1,495,525.00 | 1,522,075.00 | 0.9943 | 1.0017 | 3/5 |
| `data_pipeline` | 822,256.67 | 842,126.67 | 715,351.67 | 733,656.67 | 0.8700 | 0.8739 | 5/5 |

---

## 3. GodotTSX 自身耗时与前两次正式结果的跨批次比较（按 1.3，以 GodotJS 为对照）

下表列出全部 25 个场景在四组正式运行中的**五个进程平均耗时的几何均值**（单位 `ns/op`）：
- **11-28**：`windows-v8-canonical-mechanisms-20261128T154225Z-46920`（运行库 `d6662409…`，旧双模块宿主 `b6c6efe7…`）
- **12-11（P8 修复前）**：`d-20261211-speed-release`（运行库 `67415463…`，新单模块宿主 `32ab0338…`）
- **12-12 release（本次 P10 修复后）**：`d-20261212-speed-release`（运行库 `03039eae…`，宿主 `32ab0338…`）
- **12-12 shipping（本次发版包）**：`formal-d-20261212-speed-release`（基础库 `f7352495…` → 加盖 `8a086374…`，宿主 `32ab0338…`）

| 场景 | GodotTSX `11-28 → 12-11 → 12-12 rel`（`12-12 ship`） | GTX 对 12-11 | GJS 对 12-11 | GTX 对 11-28 | GJS 对 11-28 | 耗时比 `11-28 → 12-11 → 12-12 rel`（`ship`） |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `packed_vector2_array_create_index_read_write` | 1,608.2 → 2,689.4 → **1,596.5** (1,557.2) | **−40.6%** | −3.3% | **−0.7%** | −0.2% | 0.429 → 0.695 → **0.426** (0.412) |
| `packed_vector3_array_create_index_read_write` | 1,790.6 → 2,625.7 → **1,745.6** (1,753.6) | **−33.5%** | −3.6% | **−2.5%** | +0.4% | 0.468 → 0.659 → **0.455** (0.461) |
| `packed_vector4_array_create_index_read_write` | 1,961.5 → 3,188.1 → **1,909.6** (1,878.1) | **−40.1%** | −2.7% | **−2.6%** | +0.2% | 0.510 → 0.806 → **0.496** (0.492) |
| `packed_color_array_create_index_read_write` | 1,912.3 → 3,211.7 → **1,877.5** (1,911.0) | **−41.5%** | −2.6% | **−1.8%** | −0.9% | 0.456 → 0.753 → **0.452** (0.458) |
| `data_pipeline` | 714,246 → 858,273 → **747,688** (717,486) | **−12.9%** | −3.0% | +4.7% | +2.4% | 0.878 → 0.999 → **0.898** (0.870) |
| `object_identity_cache_hit` | 114.70 → 133.11 → **126.61** (115.68) | −4.9% | −0.7% | +10.4% | +0.0% | 0.743 → 0.856 → **0.820** (0.757) |
| `dictionary_create_set_get_mutate` | 1,861.5 → 2,157.9 → **2,058.9** (3,045.5) | −4.6% | −2.2% | +10.6% | +4.1% | 0.534 → 0.581 → **0.567** (0.844) |
| `frame_mixed` | 407,514 → 442,500 → **418,806** (405,761) | −5.4% | −2.5% | +2.8% | +0.6% | 0.639 → 0.673 → **0.653** (0.638) |
| `object_create_free` | 2,236.6 → 2,274.7 → **2,208.0** (2,373.1) | −2.9% | +0.6% | −1.3% | +1.1% | 0.916 → 0.928 → **0.895** (0.958) |
| `object_return_first_materialization` | 19,684.1 → 20,849.8 → **20,118.5** (20,182.8) | −3.5% | −0.8% | +2.2% | +2.5% | 0.978 → 1.003 → **0.975** (0.985) |
| `object_explicit_free` | 863.74 → 902.84 → **887.47** (964.76) | −1.7% | −1.7% | +2.7% | −2.6% | 0.804 → 0.848 → **0.848** (0.916) |
| `node_parent_destroy` | 2,758.5 → 2,927.7 → **2,735.9** (2,997.8) | −6.6% | −1.0% | −0.8% | −0.7% | 0.915 → 0.968 → **0.914** (0.994) |
| `method_call` | 63.96 → 66.38 → **65.58** (63.53) | −1.2% | +0.4% | +2.5% | +2.0% | 0.701 → 0.716 → **0.705** (0.696) |
| `property_get_set` | 134.16 → 141.96 → **135.57** (135.78) | −4.5% | −0.9% | +1.1% | +0.7% | 0.735 → 0.765 → **0.737** (0.746) |
| `vector3_write` | 137.70 → 143.04 → **138.26** (138.76) | −3.3% | −1.5% | +0.4% | +2.6% | 0.183 → 0.182 → **0.179** (0.180) |
| `builtin_vector_method` | 9.35 → 9.47 → **9.31** (9.97) | −1.6% | −2.6% | −0.4% | +0.5% | 0.013 → 0.013 → **0.013** (0.014) |
| `signal_callback` | 353.33 → 347.87 → **354.30** (345.38) | +1.8% | −0.6% | +0.3% | −0.6% | 0.923 → 0.909 → **0.931** (0.921) |
| `array_create_push_get_mutate` | 1,580.2 → 1,654.1 → **1,565.2** (1,766.4) | −5.4% | −3.1% | −0.9% | +1.2% | 0.588 → 0.589 → **0.575** (0.655) |
| `packed_byte_array_create_index_read_write` | 699.21 → 720.04 → **699.10** (652.72) | −2.9% | −2.0% | −0.0% | +0.6% | 0.622 → 0.624 → **0.619** (0.579) |
| `packed_int32_array_create_index_read_write` | 698.03 → 712.13 → **696.54** (690.67) | −2.2% | −2.8% | −0.2% | +0.2% | 0.590 → 0.583 → **0.587** (0.588) |
| `packed_int64_array_create_index_read_write` | 802.22 → 855.18 → **836.46** (773.63) | −2.2% | −1.9% | +4.3% | +0.4% | 0.602 → 0.627 → **0.625** (0.583) |
| `packed_float32_array_create_index_read_write` | 735.73 → 745.33 → **725.97** (686.61) | −2.6% | −2.5% | −1.3% | −0.8% | 0.612 → 0.610 → **0.609** (0.578) |
| `packed_float64_array_create_index_read_write` | 743.10 → 745.67 → **722.65** (678.32) | −3.1% | −3.4% | −2.8% | −2.2% | 0.603 → 0.598 → **0.600** (0.564) |
| `packed_string_array_create_index_read_write` | 2,025.2 → 2,160.5 → **2,141.3** (2,223.0) | −0.9% | −4.2% | +5.7% | +0.5% | 0.848 → 0.862 → **0.893** (0.932) |
| `scene_churn` | 1,430,574 → 1,469,122 → **1,409,307** (1,497,104) | −4.1% | +0.7% | −1.5% | +1.8% | 0.967 → 0.983 → **0.936** (0.994) |

**主要观察**：
1. **P8 造成的 packed 值数组与数据管线回退已完全消除**：四种 packed 向量/颜色数组相对 12-11 快了 **33.5%–41.5%**（同期同宿主 GodotJS 对照变化为 −2.6% 至 −3.6%），与 11-28 相比还略快 **0.7%–2.6%**。`data_pipeline` 在 `release` 组由 `858.3 µs` 降至 `747.7 µs`（快 12.9%，比值由持平的 `0.999` 回到明显领先的 `0.898`），在 `shipping` 组进一步降至 `717.5 µs`（比值 `0.870`）。
2. **P11 相关的两项剩余差值及 `shipping` 对照**：`release` 组中 `object_identity_cache_hit`（`126.61 ns`，较 11-28 +10.4%，同期 GodotJS +0.0%）与 `dictionary_create_set_get_mutate`（`2,058.9 ns`，较 11-28 +10.6%，其中新宿主上 GodotJS 对照亦 +4.1%）与返工批非正式测量的幅度吻合。值得注意的是，单独链接的 `shipping` DLL 上 `object_identity_cache_hit` 回到 **`115.68 ns`**（与 11-28 仅差 +0.86%），与审核意见中指出的函数链接地址偏移 / Comet Lake JCC 边界敏感性及 `V8DirectTypedMethodDispatchData` 布局因素相符；而 `shipping` 的 `dictionary_create_set_get_mutate`（`3,045.5 ns`，仍比 GodotJS 快 15.6%）及 `object_create_free`/`node_parent_destroy`（多 6%–9.6%）体现了发版包内联混淆、控制流平坦化及字节码模式（`--no-lazy --no-flush-bytecode`）的保护层成本。P7 与 P8 改动的两处结构体布局将按用户决定在下一批（E7 批）统一恢复并重测。

---

## 4. 返工批报告（`fix-batch-p10-p11-2026-12-12.md`）的四处更正记录

按第 15 节“返工批审核”要求，将以下四项不影响结论的报告更正正式记入本报告：

1. **`android-release-v8-x86_64` 的 SHA256 笔误更正**：`fix-batch-p10-p11-2026-12-12.md` 第 4 节表格正文中该单元格末尾误写为重复片段 `…6223a0b2c363d6e6223a0`；正确的完整 SHA256 为同表脚注 1、provenance 回执以及状态文档 `93.353` 所载的 `2b83855f0279ea8860b4ec1227c946e50bb2c363d6e6223a0b2420a7ff30e6d9`。
2. **5 属性值类型在 `Object.create` 下的对象外属性数组开销说明更正**：返工批报告第 2.1 节“V8 堆对象壳大小对照”只比较了 `Object.create(proto)` 对象本体的浅大小 `56 B`（默认 4 个对象内属性槽），未计入拥有 **5 个自有属性**的类型（含 `__godotType` 在内的 `Vector4`、`Vector4i`、`Color`、`Quaternion`、`Projection`）在写入第 5 个属性时额外分配的对象外属性数组。按 V8 `13.6.233.17`（Node 24.19.0 保留 100 万个对象实测与夹具采样一致）：
   - 5 个自有属性：`Object.create` 每个对象占 **160 B**，固定原型构造函数与带 `__proto__` 的字面量均为 **128 B**（与夹具测得的 `compact` `Vector4` 约 `160 B/次`、`speed` 扁平专用构造约 `130 B/次` 一致）；
   - 3 个自有属性：`Object.create` 每个对象占 **88 B**，固定原型构造函数为 **80 B**。
   因此 5 属性类型选用 `Object.create` 实际每个对象比固定构造函数多 **32 B**，换取的是构造速度收益（`trials.csv` 中复合类型快 `9%–18%`，5 属性类型在 `compact` 中快 `5.6%–7.0%`，在 `speed` 的 `Vector4i` 上慢 `3.6%`）。
3. **`speed release` 下 `Vector4i` 分配增量的补列**：返工批报告第 3 节差异汇总漏列了 `speed` 的 `Vector4i`（4 个入口）：其采样分配从基线 `ac00c3b7` 的 `104.22–105.13 B/次` 增加到修复版 `Object.create` 暂存工厂的 `160.12–161.28 B/次`（P8 为 `186.08–186.84 B/次`），同时读取耗时较 `ac00c3b7` 快 **30.88%–63.91%**。用户已确认接受 5 属性类型与 `AABB` 的分配差额并保留 `Object.create`。
4. **空闲复测组 `control-series` 受干扰区组的完整说明更正**：返工批报告第 2.2 节只提及空闲复测组 `control-series` 第 1 区组的 `HEAD` 进程受瞬态负载干扰（纯 JS Map 对照慢 78%），遗漏了同组 **第 4 区组的 `67ad5a24` 进程**同样受到系统瞬态干扰（纯 JS Map 对照慢 **79%**，原生对照慢 **84%–97%**）。两处单进程干扰使空闲组 `control-series` 的几何均值偏高，引用 `control-series` 对照结果时以四个区组纯 JS 整数递推均在 `±2%` 以内的**首轮保留组**为准。

---

## 5. 原始证据归档与离线复核

[`fix-batch-e1-formal-raw-2026-12-12.zip`](fix-batch-e1-formal-raw-2026-12-12.zip)（SHA256 `ff1dc30adcd53c32f5d080bf8269b97e526593c6c64d1f23552e01feda487237`，共 117 个文件）完整收录：
- `release/`：`d-20261212-speed-release` 的 `canonical-mechanism-input.json`、`canonical-mechanism-report.json`、`godotjs-core-comparison.json`、Markdown 报告及 5 对 slot 共 40 个样本、原始样本、日志与 provenance 文件（5,000 个采样耗时）；
- `shipping/`：`formal-d-20261212-speed-release` 的 `shipping-report.json`、`shipping-report.md`、10 个进程样本/日志/回执（5,000 个采样耗时 + 5,000 个逐轮业务结果）及 `admission-NFCsPp` 准入与导出回执；
- `controller/`：两组启动前机器空闲采样、控制器起止记录与日志、执行脚本及交叉复算结果 `analysis.json`；
- `verify.py` 与 `SHA256.json`：解压后仅用 Python 3.10+ 标准库运行 `python verify.py`，即可离线核对全部 117 个文件哈希、40 份 release slot 证据、5,000 个 release 耗时与 20,000 次固定种子 bootstrap 上界、以及 5,000 个 shipping 与 release 逐 slot 配对业务结果。

本批工作按工单在此停下交审；下一批为 E7 的三项修复、R15 排查及 P7/P8 两处结构体布局恢复。
