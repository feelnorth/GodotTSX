# 第 15 节 P11 归因实测（2026-12-11）

**P11 已测到三种不同的结果。** 从 `ac00c3b7` 到 `67ad5a24`，节点方法段快 0.84%，单独运行身份查询慢 3.57%，两组字符串键字典分别慢 4.30% 和 5.89%。单独身份查询在加入 P7 的区间变慢，字典在此前已变慢。四种 packed 数组也在 P7 之前出现了回退。字典差值首次出现的区间同时包含 P9 和 P8，目前的证据无法将其定位到其中一项具体改动。

## 构建和输入

临时运行库来自 `c1294cdddd27f0823c84c0ea6d97e41d6b340171`。DLL 大小为 72,231,936 字节，SHA256 为 `6ce0550f38401e2198c9630ecdc196b092a02a80b262ac550bf54e8b46c3b29c`。文件位于 `.generated-checks/p11/src/.generated-checks/native-runtime-speed/windows/release-v8-speed/godottsx_runtime.dll`。它只在私有诊断工程中加载。

| Windows speed release | DLL SHA256 | SDK 的 Git 树 |
| --- | --- | --- |
| ac00c3b7 | `a8c7011b75c43b39b28bab5bc8d68ded83a14e498ad2814467a613ef6905903f` | `997eb0ce00590d7c5b5bcc153542db89e2dd01b2` |
| c1294cdd | `6ce0550f38401e2198c9630ecdc196b092a02a80b262ac550bf54e8b46c3b29c` | `67663424322b180fcafbadd89cd3b7a13dda5590` |
| 67ad5a24 | `674154633efba957cc895a4a533ffe3dc5692f157d83cf3a0aa55d9cab646087` | `67663424322b180fcafbadd89cd3b7a13dda5590` |

在 `.generated-checks/p11/src` 解出历史源码，使用 MSVC 19.51.36252、仓库锁定的 godot-cpp 和 V8 13.6.233.17。复用已核对哈希的 godot-cpp 与 V8 静态库，SCons 参数包括 `build_library=no`、`target=template_release`、`binding_profile=speed`、`shipping=no`、`enable_test_probes=no`、`direct_engine_calls=no` 与 `value_fast=no`。只链接了一份历史运行库。准备期间修正了 Git 未跟踪的 API 文件路径、内核检查所用的小游戏文件，以及生成器在临时目录输出分片的位置。第一次 SCons 因找不到分片退出 2，尚未链接 DLL。补齐分片后继续编译，SCons 和独立 provenance 检查均退出 0。完整命令和各次退出码见原始记录中的 `build/commands.jsonl`。

对 140 个原生源码输入逐项核对，其中 32 个生成文件按换行归一化核对，其余 108 个与该提交的 Git 内容核对。历史产物的 1,275 个构建输入与 `ac00c3b7` 一致，两份回执的构建输入集合指纹均为 `931fca2ce7c84b19cd17d4cadc3143769d81752d86e7db4c341ee675fc50cb40`。三组使用同一份业务入口，每组均配同提交的 18 个 SDK 模块。第一段只有编译后的 `godot-typed-api.js` 不同，第二段 18 个 SDK 模块全部相同。三个 DLL 的 PE 链接器版本均为 14.51。复测结束后再次读取现行产品 speed release，其 SHA256 与表中 `67ad5a24` 一致。

## 运行方法

共同宿主 SHA256 为 `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d`。每个计时进程均核对 V8 13.6.233.17、公共 GDExtension 路径、能力位 131071、CPU 亲和掩码 `0xfff`、High 优先级、每一轮业务值和退出码。六组计时各自按三个版本、每版四个新进程交替运行。两组全量保留 R17 的全部 25 项，各做 20 轮预热、20 轮测量。其余四组分别是 26 项分段、六项独立诊断、八项对照及只运行 `getChild(0)` 的单场景，各做 8 轮预热、12 轮测量。下表对每个进程先算实测轮的算术均值，再对四个进程取几何均值。全量的每个进程均记录了 64,119,452 次方法派发和 42,720,007 次属性派发。正式 E1 样本数为 0。

首组全量的第二批次中，`c1294cdd` 和 `67ad5a24` 两个进程期间全机 CPU 忙碌率为 48.3% 和 49.7%，E 盘队列在两次进程交界处读到 18 和 15。首轮全部数据保留。为检验这对端点差值的影响，事先确定第二组完整的 25 场景运行，三个版本轮换首位，每版再取四个独立进程。启动前三次观察全机 CPU 为 18%、22%、16%，D、E 盘队列均为 0。两次全量测量分开统计。另有九个独立 ETW 进程，各自运行一个负载，采样期间的耗时不进入任何比较表。

## 两次完整套件

首组全量结果如下。

| 场景 | 单位 | ac00c3b7 | c1294cdd | 67ad5a24 | ac00 → c129 | c129 → 67ad |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| PackedVector2Array | ns/次 | 1,614.29 | 2,915.84 | 2,867.81 | +80.6% | −1.6% |
| PackedVector3Array | ns/次 | 1,832.07 | 2,931.29 | 2,807.61 | +60.0% | −4.2% |
| PackedVector4Array | ns/次 | 1,986.86 | 3,554.30 | 3,470.55 | +78.9% | −2.4% |
| PackedColorArray | ns/次 | 1,967.07 | 3,519.96 | 3,514.78 | +78.9% | −0.1% |
| data_pipeline | µs/轮 | 772.31 | 920.40 | 928.37 | +19.2% | +0.9% |
| frame_mixed | µs/轮 | 432.77 | 462.70 | 472.10 | +6.9% | +2.0% |
| object_identity_cache_hit | ns/次 | 118.39 | 126.37 | 134.08 | +6.7% | +6.1% |
| dictionary_create_set_get_mutate | ns/次 | 2,069.76 | 2,263.80 | 2,338.73 | +9.4% | +3.3% |

第二组使用同一份输入和相同的业务校验。

| 场景 | 单位 | ac00c3b7 | c1294cdd | 67ad5a24 | ac00 → c129 | c129 → 67ad |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| PackedVector2Array | ns/次 | 1,693.97 | 2,771.88 | 2,689.91 | +63.6% | −3.0% |
| PackedVector3Array | ns/次 | 1,908.96 | 2,719.23 | 2,695.12 | +42.4% | −0.9% |
| PackedVector4Array | ns/次 | 2,026.38 | 3,277.35 | 3,300.66 | +61.7% | +0.7% |
| PackedColorArray | ns/次 | 2,033.63 | 3,267.01 | 3,301.05 | +60.6% | +1.0% |
| data_pipeline | µs/轮 | 814.83 | 892.18 | 865.20 | +9.5% | −3.0% |
| frame_mixed | µs/轮 | 451.70 | 448.13 | 435.17 | −0.8% | −2.9% |
| object_identity_cache_hit | ns/次 | 126.47 | 117.96 | 117.50 | −6.7% | −0.4% |
| dictionary_create_set_get_mutate | ns/次 | 2,152.23 | 2,172.95 | 2,168.65 | +1.0% | −0.2% |

首组全量身份查询从基线到最终版本慢 13.25%，第二组相同套件快 7.09%。第二组的四个区组中最终版本均快于基线。完整 `frame_mixed` 两组的端点变化也分别为 +9.09%、−3.66%。这些数据不能证明主测身份查询和整帧有可重复的固定回退。四种 packed 数组在两组共八个区组中全部慢于基线，且每组在中间版本已经变慢。

只计时 `getChild(0)` 的复核为每版四个独立进程，每轮执行 100,000 次。三版依次为 **127.90、116.16、132.46 ns/次**。从基线到中间版本为 −9.18%，从中间版本到含 P7 的最终版本为 +14.04%，后一段四个区组都变慢。最终相对基线为 +3.57%，四个区组中两个变慢、两个变快，几何均值超过 1.03 倍。所有预热和采样轮次都观测到 100,000 次身份相等。在保留六项诊断的套件中，端点差值为 −2.00%。仅运行身份查询可以复现加入 P7 这一步的差值，仍无法确定这 14.04% 中有多少来自普通方法派发结构的字段偏移。

## 三项剩余差值

- **身份查询。** 原 25 场景套件的首组全量从 118.39 到 134.08 ns，四个交替批次仅两个变慢。保留身份、方法和字典的六项独立诊断为 118.73、118.81、116.36 ns，26 项分段组为 118.10、121.01、115.68 ns。这些套件和只运行身份查询时的测量均确认，每轮 100,000 次查询都返回同一个子对象。
- **节点方法。** 分段循环由 179.96 变为 192.71 再变为 178.44 µs/帧。每帧有 2,048 次原生调用，两段变化折合每次 +6.22 和 −6.97 ns。最终相对基线为 −0.74 ns/次。只用一个接收者时两段为 +5.8%、−6.5%。只调 getChildCount 的两段为 −0.8%、+1.1%。将剩余差值统一算到 P7 的方法元数据字段，与这些实测方向不符。
- **字典。** 原分段的两段为 +9.14%、−4.43%，每个批次均为相同方向。最终 384.54 µs 比 368.68 µs 基线慢 4.30%，超过 1.03 倍。独立重复同一段，字符串键为 +10.46%、−4.14%，最终 +5.89%。改成整数键后为 +17.75%、−13.59%，最终 +1.75%。整数键完全跳过短字符串缓存，仍出现更大的中间版本差值。两种键的对照都没有调用返回结构值的 SDK 工厂。

| 场景 | 单位 | ac00c3b7 | c1294cdd | 67ad5a24 | ac00 → c129 | c129 → 67ad |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 每帧 1,024 对节点方法 | µs/轮 | 179.96 | 192.71 | 178.44 | +7.1% | −7.4% |
| 每轮 256 组字典操作 | µs/轮 | 368.68 | 402.37 | 384.54 | +9.1% | −4.4% |
| 分段套件中的 getChild(0) | ns/次 | 118.10 | 121.01 | 115.68 | +2.5% | −4.4% |

| 场景 | 单位 | ac00c3b7 | c1294cdd | 67ad5a24 | ac00 → c129 | c129 → 67ad |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| getChild(0) 身份查询 | ns/次 | 118.73 | 118.81 | 116.36 | +0.1% | −2.1% |
| 单个节点的 getChildCount() | ns/次 | 67.40 | 65.54 | 65.88 | −2.8% | +0.5% |
| 创建、读写及销毁整数键字典 | ns/次 | 1,277.47 | 1,459.46 | 1,334.57 | +14.2% | −8.6% |
| 只创建字典 | ns/次 | 320.92 | 331.40 | 330.22 | +3.3% | −0.4% |

## 接收者与键的对照

| 场景 | 单位 | ac00c3b7 | c1294cdd | 67ad5a24 | ac00 → c129 | c129 → 67ad |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| 两个方法，512 个节点 | µs/轮 | 178.59 | 183.36 | 176.80 | +2.7% | −3.6% |
| 两个方法，1 个节点 | µs/轮 | 140.57 | 148.70 | 139.05 | +5.8% | −6.5% |
| 只调用 getChildCount()，512 个节点 | µs/轮 | 87.45 | 86.75 | 87.73 | −0.8% | +1.1% |
| 只调用 isInsideTree()，512 个节点 | µs/轮 | 84.28 | 89.56 | 83.60 | +6.3% | −6.7% |
| 256 个字典，字符串键 value | µs/轮 | 362.69 | 400.63 | 384.04 | +10.5% | −4.1% |
| 同一批字典，整数键 5 | µs/轮 | 197.30 | 232.31 | 200.74 | +17.7% | −13.6% |
| 相同字符串读写，JS Map | µs/轮 | 25.69 | 26.37 | 27.73 | +2.7% | +5.1% |
| 纯 JS 整数递推 | ns/次 | 1.02 | 1.02 | 1.02 | −0.2% | +0.7% |

## 源码与对照

MSVC 按三个版本各自的 Git 头文件和 speed release 宏输出类布局。使用 `/Zs /d1reportSingleClassLayoutV8`，三个检查只做语法分析。字节偏移均从结构体开头算起。

| 大小或偏移（字节） | ac00c3b7 | c1294cdd | 67ad5a24 |
| --- | ---: | ---: | ---: |
| `sizeof(V8TypedObjectArena)` | 3400 | 3432 | 3432 |
| arena 的值返回暂存区 | 无此成员 | 1776（32 字节） | 1776（32 字节） |
| arena 的注册表 / 对象身份表 / pin 计数 | 8 / 136 / 344 | 8 / 136 / 344 | 8 / 136 / 344 |
| arena 的 `cached_names` / `string_input_cache` | 1776 / 2000 | 1808 / 2032 | 1808 / 2032 |
| arena 的 `runtime_epoch_exhausted` / `generation_exhausted` / `disposed` | 3392 / 3393 / 3394 | 3424 / 3425 / 3426 | 3424 / 3425 / 3426 |
| `sizeof(V8DirectTypedMethodDispatchData)` | 64 | 64 | 72 |
| 方法指针 / `callback_key` / `method_callback_active` | 40 / 48 / 56 | 40 / 48 / 56 | 40 / 56 / 64 |
| `sizeof(V8TypedObjectRecord)` / `sizeof(V8StableCallbackSlot)` | 328 / 96 | 328 / 96 | 328 / 96 |

P8 在 arena 内嵌 `V8NativeValueReturnStage`。身份查找使用的表仍在偏移 136，而校验接收者、校验回调、短字符串缓存所读的状态或容器位置向后移了 32 字节。`c1294cdd` 的声明在 `v8_typed_object_arena.h:1928`，校验在同版 `v8_typed_object_arena.cpp:1904、2298、5660`。P7 随后在通用方法派发数据的偏移 48 加入 `scalar_query` 指针。普通方法注册数据仍检查 `method_callback_active`。相对偏移 64 只给出结构体内位置，不能据此判定某次访问产生了缓存未命中。[arena 定义](native/godottsx_runtime/backends/v8/v8_typed_object_arena.h#L1939) · [方法派发结构](native/godottsx_runtime/backends/v8/v8_typed_object_arena.h#L420) · [方法准入](native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp#L794)

`getChild(0)` 的原生签名返回借用的 Node。已有 JS 包装对象可以从身份记录返回。`frame.methodCalls` 每帧执行 1,024 对 `getChildCount()` 和 `isInsideTree()`。release 诊断的 `GODOTTSX_V8_FAST_API=0`，非探针注册路径在查询已生成的准入表之前返回。P9 的调度变化只由原生 AOT `parallelFor` 入口调用，这些业务函数没有调度 AOT 分片。[身份场景](tools/windows-v8-benchmark-core/godottsx-runner.cjs#L2086) · [节点方法循环](tools/windows-v8-canonical-commercial/workload-runtime-source.cjs#L96) · [Fast API 开关](native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp#L13606) · [P9 调度](native/godottsx_runtime/backends/v8/v8_worker_pool.cpp#L1376)

字典原循环在 256 个已建立的容器上依次执行两次 set、两次 get、一次 erase，结果是整数。三个回调使用 Native Variant 容器记录。字符串键还会调用 `read_v8_primitive_string` 和 `find_string_input`。整数键的转换跳过这次查找。两种键都不创建 P8 结构值，字典入口也不读取 P7 的方法派发数据。相同业务量下单独替换了键。纯 JS Map 对照保留两次写入、两次读取、一次删除。另保留纯 JS 整数递推来观察宿主负载。[字典循环](tools/windows-v8-canonical-commercial/workload-runtime-source.cjs#L278) · [容器读取](native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp#L2298) · [容器写入](native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp#L2390) · [删除](native/godottsx_runtime/backends/v8/v8_native_variant_container_methods.cpp#L2658) · [短字符串输入](native/godottsx_runtime/backends/v8/v8_string_conversion.cpp#L131)

## 链接位置与实际 CPU 样本

对已链接的 PE 用展开信息中的函数起止 RVA 定界，在已有 MSVC 对象中要求唯一匹配。下表六个函数的代码长度、重定位字节的位置、屏蔽这些字节以后的完整函数体在三版中都相同。回调起点在中间版本发生移动，其中四个进入字典的函数在最终版本恢复了原来的相对位置。目标指令地址、完整指纹和重定位字节位置见归档中的 `code-layout.json`。

| 函数 | 指令字节数 | ac00 / c129 / 67ad 起点对 64 的余数 | 移除重定位差异后的 SHA256 前 12 位 |
| --- | ---: | --- | --- |
| `get_callback` | 1087 | 0 / 16 / 0 | `8f8ef887f58e` |
| `set_callback` | 2584 | 48 / 0 / 48 | `dbd5a1f00d37` |
| `erase_callback` | 859 | 32 / 48 / 32 | `3c023dde3858` |
| `read_v8_primitive_string` | 407 | 48 / 0 / 48 | `2057800e1408` |
| `try_godot_scalar_variant_to_v8_value` | 496 | 32 / 48 / 48 | `3aebca9abac2` |
| `v8_value_to_godot_variant_input` | 139 | 48 / 0 / 32 | `465857b8166b` |

每个版本在三个只运行单个负载的进程中独立采集 ETW。采样窗口包住一次业务入口，含本次入口的准备、8 轮预热、运行和清理。身份、方法和字典场景分别取 160、24 和 85 个诊断轮。通过共同宿主的 PE 入口 RVA 与 ETW 线程起始地址确认主线程。下表用采样点或栈帧落入已核对的函数区间计数，同一个样本可以含父函数及子函数。

| DLL | 身份场景主线程样本 | 节点方法场景主线程样本 | 字典场景主线程样本 | 字典采样栈含 get / set / erase / 短字符串读取 |
| --- | ---: | ---: | ---: | --- |
| ac00c3b7 | 2681 | 4022 | 2820 | 754 / 922 / 385 / 500 |
| c1294cdd | 2527 | 4029 | 2954 | 715 / 730 / 334 / 405 |
| 67ad5a24 | 2520 | 4048 | 2872 | 834 / 872 / 389 / 542 |

九份 ETL 均无丢失缓冲区和丢失事件。xperf 接受了 CacheMisses 和 BranchMispredictions 的采样请求，主线程导出的 CPU 样本均标为 `Unbatched`，没有可按这两种硬件事件区分的目标样本，无法据此计算事件次数或把地址变化量化成延迟。原始 ETL 位于 `.generated-checks/r17-p11-20261211/pmc-source/`，各文件哈希、目标主线程的逐样本 PC、模块和运行库栈 RVA 随归档提供。

## 审核决定所需的下一项实验

P7 的 CFunction 在这些 release 进程中关闭，字典回调绕开 P7 的方法派发结构。整数键读写不经过 P8 的 SDK 值工厂，三项业务也没有调用 P9 改动的 AOT 分片函数。P8 改变了 arena 尾部字段的偏移，两个相邻版本的链接布局也变了。字符串与整数对照、机器码和 ETW 还不能把早期区间的这些因素独立开来。

已检查演示工程、`.generated-checks/`、`artifacts/`、`projects/`、1,354 个相关本机临时目录，并补查 R17 已列出的 1,971 个 DLL 路径。找到 935 份 DLL 回执，成功读取 935 份，其中 549 份是 Windows 非探针、非 shipping 的 speed release。按 P9 的 worker pool、P8 之前的绑定和 arena 三个源文件的哈希同时核对，未找到可验证的 P9 单独构建回执。三个早期提交在 Git 中保存的 DLL 为同一 blob。查找范围、读取记录与三个源文件的哈希见归档的 `p9-retained-check.json`。

建议单独构建一次 `7fe40b33` 的 Windows speed release。它含 P9，尚无 P8。沿用此次临时构建的历史输入核验、MSVC、依赖和路径处理，配同提交 SDK，保留现有三份 DLL。在同一宿主按至少四个交替区组复跑字典字符串键、整数键、单一身份查询及节点方法，并核对实际链接位置。若字典差值在这版已经出现，可排除 P8 是其起点。若到 `c1294cdd` 才出现，就把区间缩到 P8 的提交。这项实验用于拆开 P9 和 P8，P7 区间中单一身份查询的具体成因仍须独立验证。

按工单第 15 节，这份额外构建需用户批准。本次只完成了 `c1294cdd` 的历史 DLL。P10、P11 生产修复、13 个产品产物的统一重编、H1 安装及两组重新准入均待后续。P8 修复前的正式 E1 记录保留，返工批新增正式样本为 0。[D 批交付报告](fix-batch-d-report-2026-12-11.md)

## 原始记录

包含 72 次独立计时启动、1,092 个进程/场景均值、17,904 个逐轮耗时和 144 份机器快照。Windows 在不同启动之间会复用 PID，原始记录可按套件、顺序、PID 与起止时间复核。ZIP SHA256 为 `791bc94510eb82fed01a95213748105adf26de4eb56bd1140a00893dd4ec211c`。逐文件哈希、ZIP CRC 和解压后重算的五份 CSV 已校验。[P11 原始记录](fix-batch-p11-raw-2026-12-11.zip)

## 复核入口

解压原始记录，在解压目录执行下列命令。`recompute.py` 会校验各版本的运行时、PID、逐轮业务值、调度策略及计时数，再由原始样本重建五份 CSV。各进程的 `launch.json`、`stdout.log`、`stderr.log` 和 `sample.json` 均已保留。`build/commands.jsonl`、各次构建日志、三份 DLL 回执和 `isolated-build-inputs.json` 供核对构建。

```powershell
python recompute.py .
python build/cohort-summary.py .
```

可用已保存的 DLL 另起诊断目录复测。以下命令只写入私有输出目录，正式对比工具的样本目录保持原样。第一个全量沿用 R17 的区组顺序，第二个全量、分段和对照让三个版本轮流处在区组的首位。分别保留每一轮、每个进程和每个配对区组的数据。

```powershell
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$env:GODOTTSX_R17_DIRECTORY = 'r17-p11-review-01'
$runner = 'tests/windows-v8-retained-runtime-timing.cjs'
$revisions = @('ac00c3b7', 'c1294cdd', '67ad5a24')
foreach ($v in $revisions) {
    node $runner --prepare $v
    node $runner --prepare-sections $v
    node $runner --prepare-independent $v
    node $runner --prepare-controls $v
    node $runner --prepare-identity $v
}
node $runner --measure main-series @revisions
node $runner --sections section-series @revisions
node $runner --independent independent-series @revisions
node $runner --controls control-series @revisions
node $runner --measure main-repeat @revisions
node $runner --identity identity-only @revisions
```

R16 的 Variant 热路径回归和 `npm run test:project-doc-status` 本轮复跑均退出 0。R16 已在 `ecf11f4c` 提交，D 批截至 R17 的报告已在 `e474511d` 提交。
