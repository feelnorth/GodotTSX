# D 批交审记录

12 月 11 日的补充记录包含 R3 子检查、品牌扫描、P7、E7 和 shipping 准入结果。[准入复核](fix-batch-d-admission-followup-2026-12-11.md)

P7、P8、P9 已实现，13 个产品产物和演示工程副本已核验。P7 的四个构建分别测量后都默认关闭。E1 共同宿主与 speed release 准入已通过，正式采样数为 0。当前交审的是正式运行前的准入材料。Android 发版品牌扫描和 shipping 的正式准入各有一项待确认，商业安全门禁 R3 待审核者运行。

## 产品提交

| 项目 | 提交 | 可复核的内容 |
| --- | --- | --- |
| R14 | `81c11535` | 从官方发行归档重新生成 Godot 校验回执 |
| P7 设计与实现 | `265a03ab`、`1b12ce14`、`dcfbefd4`、`74ea4b37` | 生成有 Godot 源码证据的零参标量方法名单，将 CFunction 注册到原生方法模板。在官方宿主区分 SDK 属性辅助函数与原生方法，验证四组异常定位和两种实际工作负载 |
| P8 | `c1294cdd` | 每个 V8 对象区私有的 16 个 double 暂存槽，JS 工厂同步构造独立的值对象 |
| P9 | `7fe40b33` | 原生 `parallelFor` 在 32,768 个元素以下由调用线程执行原分片 |
| 统一重编与 H1 | `67ad5a24` | Windows 6 份、Android 6 份、Web 1 份。逐一校验源码和构建输入，核对 10 个演示工程副本、两种 Android ABI 和 22 个 SDK 类型声明 |
| E1 宿主与准入 | `b4a3cbcc` | 生成并验证仅含 GodotJS 自定义模块的共同模板，删除旧引擎模块的 8 个跟踪文件，迁移准入和篮球工程准备入口 |

13 个 SHA256 见状态文档 93.349。原生源码截止 `dcfbefd4`。商业安全门禁 R3 待审核者运行。[Windows V8 Runtime 状态](docs/project/windows-v8-runtime-status.md)

## P7 调用合同

902 个方法分属 288 个类。其中 625 个返回 bool、228 个返回 int32、49 个返回 uint32。819 个方法同时用作属性 getter。名单的生成依据和每类排除原因见设计说明。日常门禁逐项与仓库的 Godot API 描述核对，升级引擎时单独运行源码提取器。[P7 设计](p7-fast-api-design.md)

以真实 V8 13.6.233.17 编译当前回调，compact 和 speed 分别运行 release、shipping、jitless。每组从冷入口连续抛错 16,000 次，作用域内计数均为 22 → 22。快入口成功、冷入口完成和冷入口拒绝三种调用的原生执行次数分别为 1、1、0。可用 `node tests/v8-scalar-query-regression.cjs --compile` 复验。[编译夹具](tests/v8-scalar-query-regression.cjs)

真实探针的热循环分别调用 `isFloorStopOnSlopeEnabled()`、`getProcessPriority2()` 和 `getPlatformFloorLayers2()`。后两个带后缀的名字是生成器发布的原生方法。SDK 同时公开同拼写的属性辅助函数，测试对辅助函数和直接属性读取另设了校验。compact 与 speed 的开关两侧均验证布尔值、负数和 uint32 上界，以及函数名、长度、描述符、toString、构造错误、错误 receiver 的异常、已销毁对象的异常及首个 JS 栈帧。[实机夹具](tests/v8-query-benchmark.cjs)

| 探针开启 | bool 快 / 普通 | int32 快 / 普通 | uint32 快 / 普通 |
| --- | ---: | ---: | ---: |
| compact | 926,096 / 5,104 | 926,557 / 244,647 | 926,245 / 4,959 |
| speed | 928,395 / 2,805 | 928,810 / 242,394 | 928,500 / 2,704 |

关闭后上述快入口计数均为 0。普通查询和独立属性入口分别计数。官方宿主的异常定位覆盖 compact、speed 各自的 release 与 test-probes，每组检查 8 种错误及源位置。

## 测量条件

P7 使用官方编辑器运行 release DLL。shipping 通过 `export-windows` 生成实际字节码包，运行官方发版模板。两种 profile 的四份工程和 P9 的原生 AOT 工程都在测量前完成准备。2026-12-10 19:23:59 开始测量时，31.87 GiB 内存中可用 12.94 GiB，D 盘和 E 盘的活动率及队列均为 0，可用空间分别为 493.34 和 228.97 GiB。编译、链接和导出进程均已退出。

每种配置使用六个独立进程，开关顺序为关、开、开、关、关、开。每个进程在 48 个调用点各取前 100 次，在 4 种方法上预热 30,000 次后各取九轮 100,000 次调用，并校验结果。帧场景有 1,000 个节点，预热 60 帧后收集 180 个帧间隔。浮点查询是排除项。shipping 使用自身的字节码启动参数，各构建独立判定。

## P8 值类型

每个 arena 为所属 isolate 和当前 context 绑定一个私有 Float64Array 和同步物化函数。暂存区覆盖最大类型 Projection 的 16 个分量。JS 每次构造新的值对象，嵌套分量也随返回值独立。上下文变化时重新绑定，arena 清理时释放强引用。独立 V8 夹具覆盖嵌套调用、不同上下文和不同线程。实际项目的属性、方法以及回调重入另在两个构建配置上验证。[实现与测试](tests/v8-staged-value-regression.cjs)

分配量使用 HeapProfiler 每 64 字节采样一次，计入回收的对象。每行在 4,096 次调用后读取分配字节数，报告的是估计字节数。独立的精确覆盖率在 1,024 次调用中统计由 C++ 进入 JS 值物化函数的次数。每次测量先用 64 次已知的原生信号回调校验计数器，并用复用同一对象的 cached 路线作对照。每种配置有 16 种值类型的属性、方法和 cached 三组数据，以及 Node3D 的 position、getPosition、transform、getTransform 四行。[测量入口](tests/v8-value-return-profile.cjs)

两个配置的 52 行测量均完成。compact 的 Transform3D 动态属性每次约从 2,184.5 降至 675.1 字节，speed 从 1,190.3 降至 669.2 字节，后者构造一个 Transform3D 的原生进入 JS 次数由 4 降为 1。speed 的简单值有反向结果，例如动态读取 Vector2 从 85.2 增至 188.4 字节，进入 JS 仍为每次 1 次。speed 的实际 Node3D.position 为 109.7 → 108.1 字节。这些差异按类型和入口保留在逐项表中。

## P9 分片

阈值取自改动前的 speed AOT 发版包。对逐元素加一的核函数，16,384 个元素的一次串行调用为 25.00 µs，原生线程池为 42.94 µs。32,768 个元素两者为 49.67 和 47.00 µs，65,536 个元素为 88.92 和 56.08 µs。小任务按原来的区间顺序在调用线程上运行，从 32,768 个元素开始允许多分片提交工作线程。单个分片继续在调用线程完成。每组执行七轮，用批次耗时的中位数除以批次重复数。[发版测量入口](tests/parallel-for-overhead-benchmark.cjs)

修改后的发版包通过全部 16 种规模、两类核函数和四条调用路线的结果校验。用 SDK 执行逐元素加一，在 256 个元素时由 18.06 降至 1.49 µs，在 16,384 个元素时由 43.94 降至 26.25 µs。32,767 个元素的一次调用为 48.58 µs，32,768 个为 44.08 µs。编译夹具核对分片覆盖、失败后停止、工作池提交和等待次数。[分片回归](tests/v8-parallel-for-range-regression.cjs)

## E1 篮球对比工程

运行 `node tools/windows-v8-canonical-commercial/prepare-basketball.cjs` 会从封存工程复制两份场景、资源、导入设置、工程配置和 `__pair` 驱动。在临时副本里安装当前 speed SDK、运行时和两个现行 TS 挂载脚本，从 `sample-game/basketball` 生成同配置的 bundle，再用官方编辑器导入。对比驱动负责创建共享运行时。封存主场景的相机、灯光、碰撞形状和逐轮输入得以保留。[准备入口](tools/windows-v8-canonical-commercial/prepare-basketball.cjs)

本机副本位于 `.generated-checks/windows-v8-canonical-commercial/basketball-current-oa30ir/godottsx`。主场景 SHA256 为 `e7b74f618b21e03166406f4c84a6f6b33479fb1f3e570ba86733fb6a1215bf56`，与封存工程逐字节一致。当前 bundle 清单 SHA256 为 `bde2f52bec00b02451756328fdb122145746dacf79e7e33d3e027694ce5483c9`。脚本和 SDK 已随 D 批重建，历史篮球性能数字继续归属原来的构建。

## P7 发行库实测

**四个构建均保持默认关闭。** compact 的 release 与 shipping、speed 的 release 三组中，开启后的千节点帧间隔均上升。speed shipping 的帧间隔中位数均为 6.90 ms，但 int32 热调用在三对中有两对变慢，且第三对前百次调用从 15 增至 16 µs。显式设置 `GODOTTSX_V8_FAST_API=1` 可复验。每个调用点、热循环轮次和帧的原始观测值见[测量数据](fix-batch-d-measurements-2026-12-10.json)。

官方 Windows 编辑器 SHA256 为 `975bf1d254b989ee12b64df4d07da692a31175f72424baa180f1078bfc0d71b0`，官方发版模板为 `3b2d3f99bd640961aad1a1a200f0f7233b7de45b02801ce22d3224dc294d93d1`。两份实际导出包中的 `gd_native_core.dll` 分别为 compact `b525dae9d2ad8902646e71608752527f2ca634ceb84e42830af987f781b161e7` 和 speed `1a45c81b7c4521221976a6b8495dbf4c6c377ccde77deb8192573cf68b22396a`。打包前的基础库散列见 93.349。

每格依次为关闭和开启。热循环耗时单位为毫秒／十万次，前百次为微秒／调用点，帧间隔为毫秒。每个进程先取样本中位数，每组再取三个独立进程的中位数。前百次的汇总取三个准入方法各 12 个调用点，浮点对照的逐点数据另存。

| 构建 | bool 热 | int32 热 | uint32 热 | 浮点对照热 | 前百次 | 帧间隔 P50 | 帧间隔 P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| compact release | 16.53 / 6.25 | 16.72 / 6.43 | 17.95 / 6.40 | 9.76 / 9.49 | 38.0 / 38.0 | 97.61 / 99.72 | 107.75 / 111.87 |
| compact shipping | 16.86 / 6.34 | 16.69 / 6.39 | 18.32 / 6.36 | 9.59 / 9.47 | 28.0 / 28.0 | 65.76 / 71.53 | 71.65 / 76.25 |
| speed release | 6.65 / 6.41 | 6.78 / 6.40 | 7.89 / 6.57 | 8.61 / 8.57 | 22.0 / 22.0 | 163.58 / 166.48 | 169.17 / 176.65 |
| speed shipping | 6.82 / 6.46 | 6.63 / 6.67 | 8.21 / 6.53 | 8.64 / 8.63 | 14.0 / 14.0 | 6.90 / 6.90 | 6.93 / 6.93 |

三组相邻进程的配对结果如下，可直接核对测量波动。

| 构建 | 进程对 | bool 热 | int32 热 | uint32 热 | 前百次 | 帧间隔 P50 | 帧间隔 P95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| compact release | 1 | 16.78 / 6.67 | 16.72 / 6.15 | 18.01 / 7.38 | 38.0 / 39.0 | 98.08 / 99.72 | 107.75 / 106.25 |
| compact release | 2 | 16.25 / 6.18 | 16.55 / 6.43 | 17.95 / 6.29 | 38.0 / 38.0 | 97.61 / 100.21 | 106.78 / 114.51 |
| compact release | 3 | 16.53 / 6.25 | 16.84 / 6.63 | 17.79 / 6.40 | 37.0 / 37.0 | 96.90 / 99.70 | 108.43 / 111.87 |
| compact shipping | 1 | 17.09 / 6.18 | 17.28 / 6.39 | 18.57 / 6.36 | 27.5 / 28.0 | 65.70 / 69.70 | 70.51 / 78.58 |
| compact shipping | 2 | 16.81 / 6.34 | 16.69 / 6.42 | 18.32 / 6.36 | 28.0 / 29.0 | 66.78 / 71.53 | 71.88 / 74.11 |
| compact shipping | 3 | 16.86 / 6.95 | 16.39 / 6.07 | 18.12 / 6.34 | 28.0 / 27.5 | 65.76 / 71.65 | 71.65 / 76.25 |
| speed release | 1 | 6.65 / 6.26 | 6.78 / 6.38 | 7.89 / 6.40 | 22.0 / 22.0 | 163.58 / 168.11 | 173.56 / 180.71 |
| speed release | 2 | 6.42 / 6.41 | 6.61 / 6.40 | 7.61 / 6.57 | 22.0 / 22.0 | 163.31 / 166.13 | 169.17 / 176.65 |
| speed release | 3 | 6.97 / 6.49 | 6.94 / 6.58 | 8.28 / 7.87 | 22.0 / 36.5 | 163.99 / 166.48 | 167.24 / 172.38 |
| speed shipping | 1 | 6.62 / 6.06 | 6.63 / 6.02 | 10.41 / 6.33 | 14.0 / 14.0 | 6.90 / 6.90 | 6.93 / 6.93 |
| speed shipping | 2 | 7.14 / 6.64 | 6.88 / 7.98 | 8.21 / 6.82 | 14.0 / 14.0 | 6.90 / 6.90 | 6.93 / 6.93 |
| speed shipping | 3 | 6.82 / 6.46 | 6.62 / 6.67 | 8.00 / 6.53 | 15.0 / 16.0 | 6.90 / 6.90 | 6.93 / 6.92 |

## P7 产品场景计数

两个 profile、两个开关下，P4 的 25 个场景逐轮业务结果一致。四组都记录到 0 次准入方法调用和属性访问。篮球的 compact 两组各记录 102 次属性访问，speed 两组均为 0。四组篮球均为 0 次准入方法调用。计数来自 test-probes 中实际到达的入口，无法据此给这些场景宣称方法加速。

speed 会把计分事件中的球对象打印为 `{}`。用修改前的 speed DLL `a8c7011b…` 与从 `81c11535` 源码生成的同配置篮球 bundle 已复现这一表现。本次按每次出手到计分事件之间的真实 Area3D 信号确认球名、触发顺序和得分。退出时已发布的活跃记录、队列、Host 绑定及导出实例缓存均为 0。接收者回合 pin 计数只在 speed test-probes 发布，该构建收尾为 0。

每格依次为成功快调用／普通方法调用／方法总调用／同一准入 getter 的属性访问。P4 每场执行 40 轮。篮球运行真实主场景，每球均先经过 PrescoreTrigger 再经过 ScoredTrigger，累计 1、2、3，第四次出手前均已结算。

| 场景 | compact 关 | compact 开 | speed 关 | speed 开 |
| --- | --- | --- | --- | --- |
| object_create_free | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| object_return_first_materialization | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| object_identity_cache_hit | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| object_explicit_free | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| node_parent_destroy | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| method_call | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| property_get_set | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| vector3_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| builtin_vector_method | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| signal_callback | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| array_create_push_get_mutate | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| dictionary_create_set_get_mutate | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_byte_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_int32_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_int64_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_float32_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_float64_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_string_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_vector2_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_vector3_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_vector4_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| packed_color_array_create_index_read_write | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| frame_mixed | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| scene_churn | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| data_pipeline | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 | 0/0/0/0 |
| basketball | 0/0/0/102 | 0/0/0/102 | 0/0/0/0 | 0/0/0/0 |

## P8 分配与原生进入 JS 的次数

每个字节栏为修改前／后每次调用的估计分配字节。次数栏为修改前／后 1,024 次调用中进入 JS 值物化函数的总次数。每一种类型的 cached 对照均随原始记录提交。

| 类型 | 入口 | compact 字节 | compact 次数 | speed 字节 | speed 次数 |
| --- | --- | ---: | ---: | ---: | ---: |
| Vector2 | get | 289.6 / 199.1 | 0 / 1024 | 85.2 / 188.4 | 1024 / 1024 |
| Vector2 | call | 291.9 / 186.7 | 0 / 1024 | 80.3 / 119.5 | 1024 / 1024 |
| Vector2 | cached | 0.6 / 0.6 | 0 / 0 | 1.9 / 1.7 | 0 / 0 |
| Vector2i | get | 259.3 / 197.3 | 0 / 1024 | 107.2 / 125.3 | 0 / 1024 |
| Vector2i | call | 258.1 / 171.4 | 0 / 1024 | 105.4 / 122.5 | 0 / 1024 |
| Vector2i | cached | 0.7 / 0.8 | 0 / 0 | 0.8 / 0.6 | 0 / 0 |
| Vector3 | get | 403.1 / 160.8 | 0 / 1024 | 107.4 / 156.1 | 1024 / 1024 |
| Vector3 | call | 401.2 / 156.4 | 0 / 1024 | 104.0 / 154.8 | 1024 / 1024 |
| Vector3 | cached | 0.7 / 0.6 | 0 / 0 | 0.8 / 0.7 | 0 / 0 |
| Vector3i | get | 353.5 / 104.8 | 0 / 1024 | 108.0 / 107.0 | 0 / 1024 |
| Vector3i | call | 353.9 / 106.8 | 0 / 1024 | 105.6 / 105.5 | 0 / 1024 |
| Vector3i | cached | 0.7 / 0.5 | 0 / 0 | 0.9 / 0.6 | 0 / 0 |
| Vector4 | get | 354.5 / 194.3 | 0 / 1024 | 133.8 / 188.4 | 1024 / 1024 |
| Vector4 | call | 352.2 / 187.6 | 0 / 1024 | 131.4 / 185.2 | 1024 / 1024 |
| Vector4 | cached | 0.7 / 0.7 | 0 / 0 | 0.5 / 0.7 | 0 / 0 |
| Vector4i | get | 352.2 / 185.4 | 0 / 1024 | 106.8 / 189.2 | 0 / 1024 |
| Vector4i | call | 352.7 / 185.1 | 0 / 1024 | 105.0 / 185.6 | 0 / 1024 |
| Vector4i | cached | 0.6 / 0.7 | 0 / 0 | 0.8 / 0.6 | 0 / 0 |
| Color | get | 402.5 / 187.1 | 0 / 1024 | 130.1 / 186.6 | 1024 / 1024 |
| Color | call | 404.4 / 186.9 | 0 / 1024 | 128.7 / 186.7 | 1024 / 1024 |
| Color | cached | 0.8 / 0.7 | 0 / 0 | 0.7 / 0.8 | 0 / 0 |
| Rect2 | get | 771.9 / 294.1 | 0 / 1024 | 418.2 / 292.7 | 2048 / 1024 |
| Rect2 | call | 772.9 / 291.3 | 0 / 1024 | 421.6 / 291.6 | 2048 / 1024 |
| Rect2 | cached | 0.7 / 0.8 | 0 / 0 | 0.8 / 0.8 | 0 / 0 |
| Rect2i | get | 771.1 / 292.6 | 0 / 1024 | 467.0 / 292.8 | 0 / 1024 |
| Rect2i | call | 769.8 / 291.7 | 0 / 1024 | 465.9 / 294.2 | 0 / 1024 |
| Rect2i | cached | 0.7 / 0.7 | 0 / 0 | 0.8 / 0.7 | 0 / 0 |
| Transform2D | get | 1282.3 / 531.0 | 0 / 1024 | 757.6 / 533.0 | 3072 / 1024 |
| Transform2D | call | 1287.8 / 534.6 | 0 / 1024 | 752.4 / 533.4 | 3072 / 1024 |
| Transform2D | cached | 0.6 / 0.7 | 0 / 0 | 0.7 / 0.8 | 0 / 0 |
| Transform3D | get | 2184.5 / 675.1 | 0 / 1024 | 1190.3 / 669.2 | 4096 / 1024 |
| Transform3D | call | 2178.4 / 665.6 | 0 / 1024 | 1193.7 / 667.2 | 4096 / 1024 |
| Transform3D | cached | 0.7 / 0.9 | 0 / 0 | 0.7 / 0.7 | 0 / 0 |
| Basis | get | 1571.0 / 511.5 | 0 / 1024 | 826.4 / 520.7 | 3072 / 1024 |
| Basis | call | 1577.5 / 516.4 | 0 / 1024 | 828.2 / 516.4 | 3072 / 1024 |
| Basis | cached | 0.6 / 0.7 | 0 / 0 | 0.7 / 0.8 | 0 / 0 |
| Quaternion | get | 419.5 / 187.9 | 0 / 1024 | 129.2 / 186.6 | 1024 / 1024 |
| Quaternion | call | 419.4 / 186.1 | 0 / 1024 | 129.3 / 187.2 | 1024 / 1024 |
| Quaternion | cached | 0.8 / 0.5 | 0 / 0 | 0.7 / 0.7 | 0 / 0 |
| AABB | get | 964.4 / 257.6 | 0 / 1024 | 465.5 / 257.5 | 2048 / 1024 |
| AABB | call | 965.1 / 257.7 | 0 / 1024 | 467.1 / 259.4 | 2048 / 1024 |
| AABB | cached | 0.8 / 0.7 | 0 / 0 | 0.7 / 0.7 | 0 / 0 |
| Plane | get | 613.2 / 211.6 | 0 / 1024 | 361.7 / 209.6 | 1024 / 1024 |
| Plane | call | 607.9 / 210.4 | 0 / 1024 | 362.5 / 208.0 | 1024 / 1024 |
| Plane | cached | 0.7 / 0.8 | 0 / 0 | 0.8 / 0.7 | 0 / 0 |
| Projection | get | 1928.9 / 805.3 | 0 / 1024 | 1031.5 / 813.3 | 4096 / 1024 |
| Projection | call | 1932.2 / 802.2 | 0 / 1024 | 1029.8 / 809.8 | 4096 / 1024 |
| Projection | cached | 0.7 / 0.7 | 0 / 0 | 0.8 / 0.7 | 0 / 0 |
| Vector3 | position | 354.6 / 104.4 | 0 / 1024 | 109.7 / 108.1 | 1024 / 1024 |
| Vector3 | getPosition | 354.5 / 106.0 | 0 / 1024 | 108.0 / 107.8 | 1024 / 1024 |
| Transform3D | transform | 2187.8 / 666.5 | 0 / 1024 | 1189.6 / 673.4 | 4096 / 1024 |
| Transform3D | getTransform | 2178.5 / 668.5 | 0 / 1024 | 1190.6 / 666.2 | 4096 / 1024 |

## P9 真实发版包实测

轻量核只写每个分片的标记。逐元素核对每个元素加一。下表比较 SDK 的默认分片，单位为微秒／完整调用。原始数据也含单分片、相同分片的显式串行调用，以及直接原生自动分片三条对照。

| 元素 | 标记核 修改前／后 | 加一核 修改前／后 |
| ---: | ---: | ---: |
| 32 | 1.04 / 0.89 | 0.92 / 0.93 |
| 64 | 0.89 / 0.91 | 0.98 / 0.99 |
| 65 | 8.01 / 1.03 | 7.99 / 1.08 |
| 128 | 8.08 / 1.01 | 7.42 / 1.17 |
| 256 | 17.22 / 1.21 | 18.06 / 1.49 |
| 1024 | 26.54 / 2.24 | 28.17 / 3.64 |
| 4096 | 26.14 / 2.83 | 32.97 / 8.17 |
| 8192 | 26.34 / 3.66 | 40.13 / 14.44 |
| 16384 | 28.88 / 5.25 | 43.94 / 26.25 |
| 32767 | 30.50 / 6.42 | 47.67 / 48.58 |
| 32768 | 29.17 / 31.50 | 48.00 / 44.08 |
| 32769 | 30.75 / 31.17 | 47.25 / 43.75 |
| 49152 | 31.83 / 29.67 | 53.08 / 48.83 |
| 65536 | 32.17 / 29.50 | 55.83 / 52.92 |
| 131072 | 32.08 / 29.92 | 82.67 / 73.17 |
| 262144 | 31.58 / 34.83 | 110.25 / 109.08 |

## E1 对比宿主与准入

2026-12-10 19:34 开始，执行一次 `node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs`。SCons 用时 7 分 40 秒，退出 0。编译前可用内存为 12.83 GiB，D、E 两盘的活动率和队列均为 0。使用 Godot 4.6.2 源码 `001aa128b1cd80dc4e47e823c360bccf45ed6bad`、GodotJS `b1d8b3f4d4688d216657364ddc53db0813444411` 和 V8 13.6.233.17 的 `wee8.lib`。SCons 的 `custom_modules` 只有暂存的 GodotJS，生成的模块启用表与注册源码均已核对。[宿主构建入口](tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs)

| 核验对象 | SHA256 |
| --- | --- |
| 共同模板 EXE，84,976,128 字节 | `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d` |
| 同构建控制台 EXE | `b1c4d0598ff512b56e2bcced32fef94843d35b33d15a1800b1eff1cfbc654375` |
| 构建回执中的 1,590 项输入指纹 | `38f7045f5590600bc5dbc71220a01ca6a1389b38591906a261f481bd1989ee45` |
| V8 静态库 | `6ace4ae8b09d5db79afab40f52a173e94a0018bd9b96283e73a5bb91d257b7ea` |
| speed release GDExtension | `674154633efba957cc895a4a533ffe3dc5692f157d83cf3a0aa55d9cab646087` |
| 本轮 release 启动准入回执 | `2189093b7e9dc198810d63b6a7fa5289e173463b4442d30331d99c0d503e04ec` |

构建保留了旧中间对象目录的 SCons 后缀，成品写入新文件 `.tools/godot-4.6.2-src/bin/godot.windows.template_release.x86_64.godotjs462comparison.v8136shared.exe`。完整构建回执位于 `.generated-checks/windows-v8-canonical-commercial/comparison-host.provenance.json`。可用以下只读检查复验。

```powershell
node tools/windows-v8-canonical-commercial/build-common-host-shared-v8.cjs --check
node tests/run-windows-v8-shared-host-smoke.cjs
node tools/windows-v8-canonical-commercial/validate-admission.cjs --binding-profile=speed --typed-host-mode=public-gdextension
```

更新后的准入逐项核对新回执的模块、宿主二进制、V8 头文件、依赖和所选 DLL 的源码指纹。旧宿主 `b6c6efe7184816b6a11e3f036460f41567835f6477d160ad7f2434a77e5945b9` 仍归属 `d6662409` 等历史结果。新回执还逐一记录本地 Godot 树已有修改的 7 个源文件。旧回执只足以核对其中的 `core/extension/gdextension.cpp`。新旧正式数字的差异无法单独归因于去掉引擎模块。[状态文档 93.350](docs/project/windows-v8-runtime-status.md)

非计时冒烟通过 GodotJS 的 9 项行为检查。实际进程报告 `v8-13.6.233.17`，同一宿主中的 GodotTSX compact/speed 各自的 release/test-probes 四个进程均报告 `v8 13.6.233.17`。独立的启动准入完成 10 次空场景启动，产物、版本输入和启动环境三项均通过。正式进程数和样本数均为 0。启动回执可在 `.generated-checks/windows-v8-canonical-commercial/admission/1796903002896-16336.json` 中复核。[准入入口](tools/windows-v8-canonical-commercial/validate-admission.cjs)

### 两组正式运行的准备状态

**speed release 已完成运行前准入。** 工单指定的完整命令如下，待审核并通过 R3 后执行一次。

```powershell
node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension
```

合同规定同一模板、5 对独立进程、交错启动、每场景预热 20 轮并记录 20 轮，保留逐轮结果和逐进程版本及产物证据。25 个场景中包括 3 个商业工作负载。中断或失败时保留失败记录并停止。预计本组约 20–30 分钟，依据是旧宿主 2026-11-28 的同合同运行用时约 20 分 24 秒。正式运行前另记当时的可用内存、磁盘负载及构建、导出进程。[正式采样合同](tools/windows-v8-canonical-commercial/workload-contract-public-gdextension.json)

**speed shipping 的准入条件待确认。** 实际发版库使用字节码启动，公开接口中没有 `get_runtime_health`、`get_runtime_snapshot` 等诊断方法。原发版导出流程已在 P7 四组测量中实测，原 E1 release 驱动还依赖开发期脚本实例调用和对象注册。只替换 DLL 无法启动相同驱动。[运行时公开接口](native/godottsx_runtime/core/godottsx_runtime.cpp)

原合同的基础证据要求每个采样进程实际报告 V8 版本。九个必需计数分别为包装对象分配、原生 cell 创建、释放队列排空、保留记录、等待 GC、记录分配、记录复用、GC 入队和排空记录。正式 shipping 若采用真实导出工程，可保留同宿主、相同业务输入、5 对进程、20+20 轮、原始时间、业务输出与产物 SHA256。进程内缺少的观测需要在报告中标为未验证。基于构建回执的 V8 版本与进程内实测分别列出。另一选择是保留原准入要求，暂缓该组。待确认后才能提供经验证的完整命令和该组时长估计。P7 的 shipping 微基准结果已独立记录。[原始计数校验](tools/windows-v8-benchmark-core/report-writer.cjs)

## 产品门禁与待确认项

| 验证 | 退出码 | 实测结果 |
| --- | ---: | --- |
| `GODOTTSX_V8_FAST_API=1`，compact 的 `npm run test:v8-call-safety` | 0 | release、test-probes 的调用安全、会话生命周期和派发计数均通过 |
| `GODOTTSX_V8_FAST_API=1`，`npm run test:v8-speed-correctness` | 0 | speed 的运行时行为验收通过，当前源码编译回归 30/30 通过 |
| `npm run test:windows-v8-public-nontiming` | 0 | 官方宿主上 release 和 test-probes 各跑 25 场景 × 40 轮，业务输出逐轮一致，退出清理通过 |
| `npm run test:project-doc-status` 与全部 13 份 provenance | 0 | 删除宿主模块后逐一复核，产物与当前产品源码相符 |
| `npm run test:developer-guide-patterns` | 0 | 用户文档链接、示例类型检查、开发包与商业构建均通过 |
| `npm test`、`npm run test:high-performance-path-gates` | 1 | 两个入口均停在同一个 Android compact arm64 shipping 品牌字符串检查 |
| R3 商业安全门禁 | — | 待审核者运行 |

在 `b4a3cbcc` 上复跑 `npm test` 得到同一错误。将开发门禁在此之后的 27 个原命令按原顺序逐个执行，27/27 退出 0，包括重载事务、三个独立进程的长会话、稳定性和 50,000 次派发的 soak。高性能路径组合门禁中排在品牌扫描之后的 C16 静态检查也单独退出 0。逐项命令和退出码保存在测量数据的 `developmentAfterBrandGate` 中。[测量与验证记录](fix-batch-d-measurements-2026-12-10.json)

R5 扫描在该 Android SO 中读到一串以 `4ONSt6…` 开头的字节。ELF 的相对重定位从 `.data.rel.ro` 指向 `.rodata` 内的 `NSt6…`，此处开始的 371 字节 RTTI 名称与已有基线一致。扫描器还读入了名称前相邻的两个可打印字节。Windows compact、speed 均通过，本次扫描只报告这一个 SO 的一个差异。门禁和品牌基线维持原值。待确认能否用重定位确定这类 RTTI 的边界，并用负例验证仍能拒绝新增的品牌字符串。[品牌扫描回归](tests/shipping-brand-strings-regression.cjs)

补充检查中，独立运行 `node tests/v8-native-variant-hotpath-regression.cjs` 也退出 1。它断言整个 `v8_native_variant_wrapper.cpp` 都不出现 `NewBackingStore(`，该文件第 586 行已有此调用。对照 D 批前的 `81c11535`，测试和生产文件内容均相同。该入口不在默认门禁中。[独立回归](tests/v8-native-variant-hotpath-regression.cjs)
