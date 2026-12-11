# D 批 E1 speed release 正式对比

2026-12-11 在 `76924a7990dffeeb7810239d2bf15dc97c54c6ae` 上运行一次，退出码 **0**。北京时间 14:53:38.124 开始，15:09:27.614 结束，共 949.49 秒。5 对进程完成全部 25 个场景，每场景 20 轮预热、20 轮采样，合计取得 5,000 个原始耗时。

22 个单项、7 个机制族和 3 个商业工作负载均满足正式合同预算。基础报告另有一项逐场景无减速判定，20/22 通过。首次物化对象返回值的平均耗时比几何均值为 1.0027。父节点销毁为 0.9683，其中第 2 对为 1.1053。这两项的单侧 95% 上界分别为 1.0143 和 1.0256。长会话内存仍缺实测，正式报告保留 `long-session:evidence-missing`。

## 宿主与启动条件

共同宿主仅含 GodotJS 模块，SHA256 为 `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`。GodotTSX 使用公开 GDExtension 的 speed release DLL，SHA256 为 `674154633efba957cc895a4a533ffe3dc5692f157d83cf3a0aa55d9cab646087`。十个进程均报告 V8 13.6.233.17，宿主、运行库、调度及进程序列均通过核验。本次宿主与历史正式轮次 `d6662409` 不同。

启动前未发现构建、导出或其他基准进程。系统可见内存 32,640 MiB。D、E 共用一块物理盘，两个逻辑卷在以下采样中的队列均为 0。

| 北京时间 | 可用内存 MiB | CPU % | D 空闲 % | E 空闲 % | D KiB/s | E KiB/s |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 14:53:31 | 13,006 | 14.54 | 79.56 | 100.00 | 339.9 | 0.0 |
| 14:53:33 | 13,050 | 9.23 | 90.66 | 99.96 | 205.6 | 25.9 |
| 14:53:35 | 13,055 | 7.45 | 81.44 | 99.92 | 335.9 | 22.0 |
| 14:53:37 | 13,064 | 7.36 | 79.18 | 99.98 | 518.0 | 12.0 |

执行命令如下。

```powershell
node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension --run-id d-20261211-speed-release
```

## 进程与原生计数

| 对次 | 先启动 | GodotJS PID | GodotTSX PID |
| ---: | --- | ---: | ---: |
| 1 | GodotJS | 4108 | 30268 |
| 2 | GodotTSX | 6264 | 28720 |
| 3 | GodotJS | 29172 | 30424 |
| 4 | GodotTSX | 30484 | 26300 |
| 5 | GodotJS | 24216 | 23640 |

五个 GodotTSX 进程各自记录的九项原生计数完全一致。

| 原生计数 | 每个进程实测值 |
| --- | ---: |
| `wrapperAllocationCount` | 7,897,762 |
| `nativeCellCreateCount` | 0 |
| `releaseQueueDrainCount` | 2 |
| `reservedRecordCount` | 0 |
| `awaitingGcReleaseCount` | 0 |
| `recordAllocationCount` | 10,001 |
| `recordReuseCount` | 7,887,761 |
| `gcEnqueueCount` | 0 |
| `drainedRecordCount` | 0 |

## 25 个场景

P50 和 P95 按每个场景每侧的 100 个采样耗时取最近秩，单位为 ns/op。耗时比采用合同算法，先求每对进程的 GodotTSX/GodotJS 平均耗时比，再对五对取几何均值。最后一列为该比值的单侧 95% bootstrap 上界。

| 场景 | GodotJS P50 | GodotJS P95 | GodotTSX P50 | GodotTSX P95 | 耗时比 | 95% 上界 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `object_create_free` | 2,408.40 | 2,619.20 | 2,231.30 | 2,470.90 | 0.9276 | 0.9493 |
| `object_return_first_materialization` | 20,636.20 | 21,637.10 | 20,568.30 | 22,892.50 | 1.0027 | 1.0143 |
| `object_identity_cache_hit` | 153.54 | 166.01 | 129.55 | 151.59 | 0.8561 | 0.8805 |
| `object_explicit_free` | 1,050.30 | 1,153.40 | 876.60 | 1,002.20 | 0.8480 | 0.8648 |
| `node_parent_destroy` | 2,999.50 | 3,220.10 | 2,800.70 | 3,425.60 | 0.9683 | 1.0256 |
| `method_call` | 91.43 | 98.57 | 64.28 | 75.91 | 0.7160 | 0.7328 |
| `property_get_set` | 183.99 | 197.92 | 138.95 | 166.93 | 0.7650 | 0.7813 |
| `vector3_write` | 779.90 | 848.76 | 140.07 | 162.54 | 0.1823 | 0.1863 |
| `builtin_vector_method` | 728.74 | 812.95 | 9.31 | 9.93 | 0.0128 | 0.0129 |
| `signal_callback` | 365.60 | 485.90 | 342.60 | 399.70 | 0.9092 | 0.9317 |
| `array_create_push_get_mutate` | 2,766.90 | 3,012.10 | 1,621.90 | 1,957.70 | 0.5888 | 0.5987 |
| `dictionary_create_set_get_mutate` | 3,665.20 | 4,035.50 | 2,137.50 | 2,365.90 | 0.5810 | 0.5965 |
| `packed_byte_array_create_index_read_write` | 1,139.80 | 1,246.40 | 712.30 | 776.30 | 0.6241 | 0.6282 |
| `packed_int32_array_create_index_read_write` | 1,199.50 | 1,356.50 | 701.90 | 776.60 | 0.5835 | 0.5912 |
| `packed_int64_array_create_index_read_write` | 1,345.90 | 1,519.60 | 841.80 | 927.50 | 0.6271 | 0.6394 |
| `packed_float32_array_create_index_read_write` | 1,212.00 | 1,320.00 | 729.20 | 838.00 | 0.6097 | 0.6225 |
| `packed_float64_array_create_index_read_write` | 1,230.00 | 1,353.70 | 722.60 | 835.70 | 0.5980 | 0.6050 |
| `packed_string_array_create_index_read_write` | 2,452.60 | 2,923.90 | 2,102.70 | 2,417.70 | 0.8624 | 0.8813 |
| `packed_vector2_array_create_index_read_write` | 3,815.80 | 4,324.90 | 2,623.10 | 3,091.60 | 0.6946 | 0.7177 |
| `packed_vector3_array_create_index_read_write` | 3,855.30 | 4,564.90 | 2,571.70 | 2,942.80 | 0.6594 | 0.6717 |
| `packed_vector4_array_create_index_read_write` | 3,902.70 | 4,348.90 | 3,156.10 | 3,435.10 | 0.8058 | 0.8194 |
| `packed_color_array_create_index_read_write` | 4,232.80 | 4,644.90 | 3,158.10 | 3,615.90 | 0.7533 | 0.7721 |
| `frame_mixed` | 655,125.00 | 701,086.67 | 431,768.33 | 491,873.33 | 0.6725 | 0.6820 |
| `scene_churn` | 1,475,875.00 | 1,594,700.00 | 1,436,950.00 | 1,567,400.00 | 0.9828 | 1.0159 |
| `data_pipeline` | 851,675.00 | 905,711.67 | 849,775.00 | 907,630.00 | 0.9995 | 1.0151 |

## 原始证据

`26db456f` 在 GodotTSX 原始样本中增加了每轮的 `warmupResults` 和 `measuredResults`。每个进程各有 500 个预热业务值和 500 个采样业务值。两次数组写入均在对应场景的计时区间之外。GodotJS 保留每轮耗时与场景业务校验值。[工作负载实现](tools/windows-v8-benchmark-core/godottsx-runner.cjs)

归档 SHA256 为 `9ba7155f1c0a7ee01c3c6796516d291fa3828172d4138a4063d54445320c7d2c`。`release/` 保存正式输入、两份 JSON 报告、生成的 Markdown、进程序列和十套样本。`controller/` 保存负载、实际命令、起止时间及两个输出流。已逐个核对十套原始样本、标准化样本、日志和 provenance 共 40 个文件与正式报告中的 SHA256。[下载原始证据](fix-batch-d-e1-release-raw-2026-12-11.zip)
