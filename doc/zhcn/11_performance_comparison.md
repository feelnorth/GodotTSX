# 性能对比：GodotTSX、GodotJS、GDScript 与 C#

[English](../en/11_performance_comparison.md) | **简体中文**

本文记录 GodotTSX 与另外三种 Godot 脚本方案在同一台 Windows 电脑上的实测结果：GodotJS、静态类型 GDScript、Godot C#（.NET）。数据来自 2026-12-14 至 2026-12-15 的 7 次正式运行，表中每个数字都由各进程的原始逐轮耗时计算得到。GodotTSX 更慢的结果同样列出。后续优化工作完成后会重新测量，并更新本文。

只在同一宿主、同一次运行之内比较。不同宿主、不同运行之间的数字不直接比较，原因见第 2.2 节。

---

## 1. 结果概要

下文的比值都是“GodotTSX 耗时 ÷ 对方耗时”，小于 1 表示 GodotTSX 更快。

- **GodotJS（宿主 A）**：release 运行中，25 个场景的 GodotTSX 耗时都低于 GodotJS，比值 0.012 到 0.986。其中 3 个场景有比值大于 1 的组：`object_return_first_materialization`（0.986，2 组大于 1）、`node_parent_destroy`（0.918，1 组为 1.113）、`scene_churn`（0.977，1 组为 1.020）。shipping 发布包运行中，25 个场景也都更低，比值 0.014 到 0.936；`signal_callback`（0.936）有 1 组为 1.055。
- **GDScript**：宿主 A 上 GodotTSX 在 23 个场景更慢（1.095 到 4.507），在 `property_get_set`（0.882）和 `builtin_vector_method`（0.230）更快。宿主 B 上 GodotTSX 在 24 个场景更慢（1.029 到 5.635），只有 `builtin_vector_method` 更快（0.260）。
- **C#（宿主 B）**：在双方都执行的 15 个场景中，GodotTSX 在 8 个场景更慢：`property_get_set` 10.362、`method_call` 7.905、`vector3_write` 4.045、`object_identity_cache_hit` 3.043、`builtin_vector_method` 2.510、`signal_callback` 2.289、`scene_churn` 1.223、`object_create_free` 1.075。在 5 个场景更快：`array_create_push_get_mutate` 0.272、`dictionary_create_set_get_mutate` 0.389、`object_explicit_free` 0.898、`object_return_first_materialization` 0.905、`node_parent_destroy` 0.932。`frame_mixed`（1.796）和 `data_pipeline`（0.612）中 C# 用托管数组代替引擎 `Packed*Array`，这两项不作快慢结论。10 个 packed 场景 C# 没有测。
- **每帧回调**：宿主 A 上 GodotTSX 每帧耗时是 GodotJS 的 1.020 到 1.292 倍，是 GDScript 的 1.870 到 3.506 倍。宿主 B 上是 C# 的 3.604 到 5.884 倍，是 GDScript 的 1.956 到 3.825 倍。
- **推荐写法（宿主 B）**：与默认写法相比，`vector3_write` 的耗时比为 0.746，`builtin_vector_method` 为 0.185，`frame_mixed` 为 0.930，`data_pipeline` 为 0.782。packed 场景为 0.014 到 0.084，但推荐写法不再创建引擎容器，做的不是同一件事（见第 5 节）。

---

## 2. 测试环境

### 2.1 机器

| 项目 | 内容 |
| :--- | :--- |
| CPU | Intel Core i5-10400F（6 核 12 线程） |
| 内存 | 32 GB |
| 系统 | Windows 10 专业版 10.0.19045 |
| 进程设置 | 被测进程以 High 优先级运行，可以使用全部 12 个逻辑处理器（亲和掩码 `0xfff`） |

测量期间这台电脑上还在运行其他工作。每次运行按组记录了整机 CPU 占用（见第 3.3 节的表），这个值只作记录，不作为判定条件。测量是否有效，由交替计时加同库对照来判断（见第 3 节）。

### 2.2 宿主

GodotJS 是 Godot 的引擎模块，需要和引擎一起编译；C# 需要官方 .NET 版的导出模板。所以测量用了两个宿主程序：

| 宿主 | 内容 | 在其上运行 | SHA256 |
| :--- | :--- | :--- | :--- |
| 宿主 A | 用 Godot 4.6.2-stable 源码（提交 `001aa128b1cd80dc4e47e823c360bccf45ed6bad`）编译的 Windows x86_64 `template_release`，启用 GodotJS 模块 | GodotJS、GodotTSX、GDScript | `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d` |
| 宿主 B | 官方 Godot 4.6.2 .NET 版的 Windows release 导出模板 `windows_release_x86_64.exe`（来自 `Godot_v4.6.2-stable_mono_export_templates.tpz`），工程用官方编辑器 `Godot_v4.6.2-stable_mono_win64` 导出 | GodotTSX、C#、GDScript | `fe1c9fc57e1f97b3b1143a7120cb16e4afaf35655bceaf0e5d7d374c8cfe09fa` |

- 宿主 A 不是官方发布的二进制。它启用了 GodotJS 模块，源码带有本地补丁，其中 `core/extension/gdextension.cpp` 的补丁让 release 模板也保留 GDExtension 方法的参数类型信息，GodotJS 需要这项信息。宿主 A 上除 shipping 发布包以外的进程，都用 `--path` 直接运行工程目录。
- 宿主 B 上的进程运行由官方编辑器导出的发布包。每次运行前后都核对了导出的可执行文件与上表 SHA256 一致。
- 两个宿主的构建不同，同一组语言在两个宿主上的比值也不完全相同。例如 `property_get_set` 的 GodotTSX ÷ GDScript 在宿主 A 为 0.882，在宿主 B 为 1.029。所以本文不跨宿主比较。

### 2.3 运行时与编译设置

| 方案 | 版本与设置 |
| :--- | :--- |
| GodotTSX（release） | Windows 运行时 DLL，`speed` 绑定配置（Windows 和 Android 上 V8 新工程的默认配置），SHA256 `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804`，V8 13.6.233.17 |
| GodotTSX（shipping） | shipping 版运行时 DLL（`speed` 配置），导出前的 SHA256 为 `128dd89969d338c56aa6fdf8fed14284dc8d22004b2bceeb78d0cb9a7587fa66`。由官方 Godot 4.6.2 编辑器以宿主 A 为导出模板导出成发布包：脚本以 V8 字节码存放在 PCK 中，包内的运行时 DLL 由导出流程从上述 DLL 生成（SHA256 `33077ed3cf1351daa74c2306e1119c3c7181d0eac81ee6ca827b630c08c28abe`），包内可执行文件就是宿主 A。发布包运行时不报告 V8 版本，13.6.233.17 取自构建记录 |
| GodotJS | 源码提交 `b1d8b3f4d4688d216657364ddc53db0813444411`（[GodotJS](https://github.com/godotjs/GodotJS)），链接与 GodotTSX 相同的 V8 13.6.233.17 静态库。该提交默认使用 V8 12.4.254.21，这里为了让两者的 V8 版本一致改为 13.6.233.17 |
| GDScript | 测试脚本使用静态类型写法 |
| C# | `Godot.NET.Sdk/4.6.2`，目标框架 `net8.0`，以 `ExportRelease` 配置编译（Release 优化）；运行时为 .NET 8.0.29（各 C# 进程记录的 `dotnetRuntimeVersion`）。测量工具没有设置 `DOTNET_*` 运行参数，分层编译保持默认 |

所有 GodotTSX 测试都只运行普通 JavaScript，由 V8 执行：没有使用 `ts2cpp` AOT，也没有使用 `@gdclass` AOT（`--gdclass-aot`）。

---

## 3. 测量方法

### 3.1 交替计时

- 每次正式运行分 5 组。每组同时启动这次运行的全部进程，例如 GodotJS a、GodotJS b 和 GodotTSX；每组都换一批新进程。
- 一个协调进程通过本机 TCP 控制所有进程。每次只放行一个进程执行一步（一个场景的一轮），这一步完成后才放行下一个进程。工具记录并核对了任意时刻最多只有一个进程在执行。
- 在每一轮里，所有进程先依次执行同一个场景，再进入下一个场景。进程的先后顺序每轮轮换，场景的起始位置每轮轮换，每组的初始顺序也不同。
- 每个场景先预热 20 轮，再计时 20 轮。计时只包住场景循环本身，清理在计时之外。计时用 Godot 的 `Time.get_ticks_usec()`，每轮耗时除以迭代次数，得到“纳秒/次”。
- 各进程的业务结果（校验值）都经过比对，必须一致，用来确认各方做的是同一件事。
- 每次正式运行只执行一次，不挑选结果。唯一的例外是 shipping 对比：第一次正式运行在第 4 组中止，原因是运行期间仓库里的文件被修改，工具的工作区一致性检查让一个 GodotJS 进程以非零状态退出，这次运行没有产生结果。随后用同一个发布包完整重跑了一次，本文使用重跑的结果。

### 3.2 统计方法

- 每个进程的每个场景：取 20 轮计时的算术平均（每帧组取 180 帧的平均）。
- 比值：在同一组内，用其他进程的平均值除以基准进程 a 的平均值，得到 5 个组比值。表中比值是这 5 个组比值的几何平均，括号内是其中的最小值和最大值。
- 表中耗时是各进程 5 个组平均值的几何平均，所以两列耗时相除正好等于比值列。
- 表中比值统一写成“GodotTSX ÷ 对方”。基准进程为 GodotTSX a 的运行里，它是“对方 ÷ GodotTSX a”的倒数，几何平均的结果不变。

### 3.3 同库对照（A/A）

每组都有两个运行相同代码的基准进程 a 和 b。按上面的方法算出每个场景（每帧组为每个单元）b ÷ a 的几何平均，再对所有场景取几何平均，得到总 A/A 值。总 A/A 值在 0.99 到 1.01 之间（每帧组为 0.98 到 1.02）时，这次运行判为有效。单个场景的 A/A 超出 0.95 到 1.05 时单独标出。

| 运行 | 日期（UTC） | 宿主 | 每组进程 | 基准 a、b | 总 A/A | 有效范围 | 单场景 A/A 范围 | 各组整机 CPU 占用 |
| :--- | :--- | :---: | :--- | :--- | ---: | :---: | :---: | :---: |
| GodotJS 对比（release） | 2026-12-14 | A | GodotJS a、GodotJS b、GodotTSX | GodotJS | 0.9943 | 0.99–1.01 | 0.976–1.008 | 23%–45% |
| GodotJS 对比（shipping） | 2026-12-15 | A | GodotJS a、GodotJS b、GodotTSX 发布包 | GodotJS | 0.9998 | 0.99–1.01 | 0.973–1.013 | 16%–25% |
| 参考组（宿主 A） | 2026-12-15 | A | GodotTSX a、GodotTSX b、GDScript | GodotTSX | 1.0004 | 0.99–1.01 | 0.965–1.018 | 16%–47% |
| 参考组（宿主 B） | 2026-12-15 | B | GodotTSX a、GodotTSX b、C#、GDScript | GodotTSX | 0.9974 | 0.99–1.01 | 0.965–1.028 | 17%–40% |
| 推荐写法（宿主 B） | 2026-12-15 | B | GodotTSX a、GodotTSX b、GodotTSX 推荐写法、C#、GDScript | GodotTSX | 0.9964 | 0.99–1.01 | 0.968–1.014 | 15%–22% |
| 每帧组（宿主 A） | 2026-12-15 | A | GodotJS a、GodotJS b、GodotTSX、GDScript | GodotJS | 0.9996 | 0.98–1.02 | 0.991–1.006 | 28%–41% |
| 每帧组（宿主 B） | 2026-12-15 | B | GodotTSX a、GodotTSX b、C#、GDScript | GodotTSX | 0.9885 | 0.98–1.02 | 0.947–1.021 | 30%–41% |

- 7 次运行的总 A/A 都在有效范围内。只有每帧组（宿主 B）的 `empty_1000` 单元 A/A 为 0.947，低于 0.95，这个单元的结果误差较大。
- 整机 CPU 占用是协调进程在每组运行期间统计的全部逻辑处理器平均占用，包括被测进程自己。每帧组取该组 6 个单元的平均。
- “推荐写法（宿主 B）”这次运行中，5 个 C# 进程有 4 个在部分场景没有完成 JIT 优化，所以本文不使用这次运行的 C# 和 GDScript 数字，只使用其中“推荐写法 ÷ 默认写法”的比值。

### 3.4 场景说明

25 个场景在所有运行中相同。“次”是一次迭代；`frame_mixed`、`scene_churn`、`data_pipeline` 的“次”分别是一个逻辑帧、一次循环、一轮。

| 场景 | 每轮次数 | 每次迭代的内容 |
| :--- | ---: | :--- |
| `object_create_free` | 10,000 | 创建 `Node3D`，`add_child` 加到根节点，再 `remove_child` 并 `free` |
| `object_return_first_materialization` | 10,000 | 对一个节点调用 `duplicate()`，检查返回值非空后 `free`（返回的节点是脚本第一次拿到的对象） |
| `object_identity_cache_hit` | 100,000 | 用 `get_child(0)` 取同一个子节点，和脚本已持有的引用比较是否相同 |
| `object_explicit_free` | 10,000 | 创建 `Node3D` 后立即 `free` |
| `node_parent_destroy` | 10,000 | 创建父、子两个 `Node3D`，`add_child` 后 `free` 父节点 |
| `method_call` | 100,000 | 调用 `get_child_count()` 并累加 |
| `property_get_set` | 100,000 | 交替写入 `process_mode`（INHERIT / ALWAYS），再读回累加 |
| `vector3_write` | 100,000 | 给 `position` 赋一个新建的 `Vector3` |
| `builtin_vector_method` | 100,000 | 对同一个 `Vector3` 调用 `normalized()`，再和结果做 `dot()` 并累加 |
| `signal_callback` | 10,000 | 在根节点上发出 `tree_exited` 信号，引擎调用一个已连接的脚本回调（每轮开始时检查连接，未连接才连接） |
| `array_create_push_get_mutate` | 10,000 | 新建引擎 `Array`，追加一个字符串，读出、拼接后写回，再读出 |
| `dictionary_create_set_get_mutate` | 10,000 | 新建引擎 `Dictionary`，写入一个键，读出、加 1 写回、再读出，然后删除这个键 |
| `packed_*_array_create_index_read_write`（10 个） | 10,000 | 新建对应的引擎 `Packed*Array`（Byte、Int32、Int64、Float32、Float64、String、Vector2、Vector3、Vector4、Color），追加一个值，改写下标 0，再读出 |
| `frame_mixed` | 600 | 一个逻辑帧：在 512 个常驻节点上做 1024 次方法调用、512 次属性读写、256 次 Vector3 运算、64 次信号发射、256 次 Array / Dictionary / PackedByteArray 修改、32 次 `get_parent` 身份核对 |
| `scene_churn` | 40 | 一次循环：创建 512 个 `Node3D`，加入场景树并调用 `get_parent`，其中 64 个连接 `tree_exited`，然后移出并 `free`（另有 256 个常驻节点） |
| `data_pipeline` | 600 | 一轮：256 次 Array 修改、256 次 Dictionary 修改、128 次 `GraphEdit.connections`（TypedArray 属性）写入并读回、128 次 Packed*Array 修改（Byte、String、Vector3、Color 各 32 次） |

各方的写法：

- 四方调用同一组引擎 API，只是命名风格不同：GDScript 和 GodotJS 用 snake_case（`add_child`），C# 用 PascalCase（`AddChild`），GodotTSX 用 camelCase（`addChild`）。
- GDScript 测试脚本使用静态类型，例如 `var n := Node3D.new()`。
- GodotTSX 的默认写法是不带类型标注的 JavaScript，结构与 GodotJS 的测试代码相同，发布构建的向量标量化不会作用于它。第 4.4 节的推荐写法改用带类型的 TypeScript。
- `signal_callback`：GodotTSX 用生成的类型化方法 `isTreeExitedConnected()` / `connectTreeExited()` 检查和连接，再调用 `emitSignal("tree_exited")`；GodotJS 和 GDScript 用 `is_connected` / `connect` / `emit_signal`；C# 用 `IsConnected` / `Connect` / `EmitSignal(Node.SignalName.TreeExited)`。
- Array / Dictionary：GodotTSX 为 `GodotArray` / `GodotDictionary`，GodotJS 为 `GArray` / `GDictionary`，C# 为 `Godot.Collections.Array` / `Godot.Collections.Dictionary`，GDScript 为 `Array` / `Dictionary`。容器在计时之外清理，GodotTSX 调用 `dispose()`，C# 调用 `Dispose()`。
- `object_return_first_materialization` 和 `object_identity_cache_hit` 在 GDScript 中没有脚本包装对象这一步：前者测到的是引擎 `duplicate()` 加 `free()`，后者直接比较对象引用。C# 在前者中要为返回的节点创建托管包装和 GCHandle，在后者中命中 GodotSharp 的托管包装缓存。
- `builtin_vector_method` 每次迭代都对同一个向量做相同的计算。

### 3.5 每帧回调

每帧组测的是引擎每帧调用脚本的开销。每个单元在场景中放 1000 或 4000 个带脚本的 `Node3D`（`process_priority = 7`），以 `--headless --max-fps 0` 运行，`low_processor_mode_sleep_usec = 0`。

| 单元 | 每个节点的脚本做什么 |
| :--- | :--- |
| `empty` | `_process` 是空函数 |
| `method_call` | `_process` 调用一次 `get_process_priority()`，结果累加到成员变量 |
| `signal_2arg` | 不处理 `_process`。驱动节点每帧发出一次带两个整数参数的信号 `frame_tick(1, 6)`，每个节点都连接了这个信号，回调把两个参数相加后累加 |

- 每帧的计时从驱动节点的 `_process`（`process_priority = -10`）开始，到收尾节点的 `_process`（`process_priority = 10`）结束，覆盖这一帧中全部节点的脚本调用。
- 每 13 帧为一段，每段第 1 帧丢弃。先预热 60 帧（5 段），再计时 180 帧（15 段）。各进程按段交替执行，每组的单元顺序轮换。结束时逐个核对节点的累加值。
- 各方写法：

| 方案 | 脚本形式 | `method_call` 的 `_process` | `signal_2arg` 的连接 |
| :--- | :--- | :--- | :--- |
| GDScript | `extends Node3D` | `sum += get_process_priority()` | `connect("frame_tick", on_frame_tick)` |
| C# | 继承 `Node3D` 的 `partial class` | `_sum += GetProcessPriority();` | `Connect("frame_tick", Callable.From<long, long>(OnFrameTick))` |
| GodotJS | 继承 `Node3D` 的类 | `this.sum += Number(this.process_priority);` | `connect("frame_tick", Callable.create((a, b) => this.onFrameTick(a, b)))` |
| GodotTSX | `@gdclass` 类，继承 `GodotBehaviour<Node3D>` | `this.sum += Number(this.getNativeNode<Node3D>().getProcessPriority2());` | `this.listenSignal(main, "frame_tick", (a, b) => this.onFrameTick(a, b))` |

GodotTSX 中 `getProcessPriority2()` 对应引擎方法 `get_process_priority()`。GodotJS 读的是 `process_priority` 属性，其他三方调用方法。GodotTSX 脚本按 `speed` 配置做 release 打包，没有使用 AOT。

---

## 4. 结果

表中耗时单位为纳秒/次（每帧组为微秒/帧），比值后括号内是 5 个组比值的最小值和最大值。

### 4.1 GodotTSX 与 GodotJS（宿主 A）

**release 运行**（GodotTSX 使用 speed release 运行时 DLL）

| 场景 | GodotJS（ns/次） | GodotTSX（ns/次） | GodotTSX 耗时 ÷ GodotJS 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 2,634 | 2,462 | 0.935 (0.920–0.960) |
| `object_return_first_materialization` | 21,867 | 21,567 | 0.986 (0.956–1.009) |
| `object_identity_cache_hit` | 164.5 | 123.6 | 0.751 (0.721–0.772) |
| `object_explicit_free` | 1,209 | 963.4 | 0.797 (0.764–0.829) |
| `node_parent_destroy` | 3,364 | 3,087 | 0.918 (0.850–1.113) |
| `method_call` | 97.82 | 69.26 | 0.708 (0.693–0.732) |
| `property_get_set` | 196.4 | 146.8 | 0.748 (0.721–0.761) |
| `vector3_write` | 895.8 | 148.2 | 0.165 (0.157–0.171) |
| `builtin_vector_method` | 804.3 | 9.74 | 0.012 (0.012–0.013) |
| `signal_callback` | 404.3 | 354.7 | 0.877 (0.852–0.917) |
| `array_create_push_get_mutate` | 3,037 | 1,775 | 0.585 (0.576–0.600) |
| `dictionary_create_set_get_mutate` | 3,973 | 2,217 | 0.558 (0.550–0.576) |
| `packed_byte_array_create_index_read_write` | 1,307 | 818.1 | 0.626 (0.594–0.663) |
| `packed_int32_array_create_index_read_write` | 1,368 | 818.3 | 0.598 (0.584–0.609) |
| `packed_int64_array_create_index_read_write` | 1,541 | 969.3 | 0.629 (0.591–0.658) |
| `packed_float32_array_create_index_read_write` | 1,364 | 782.9 | 0.574 (0.563–0.585) |
| `packed_float64_array_create_index_read_write` | 1,367 | 800.8 | 0.586 (0.569–0.595) |
| `packed_string_array_create_index_read_write` | 2,776 | 2,274 | 0.819 (0.794–0.833) |
| `packed_vector2_array_create_index_read_write` | 4,314 | 1,745 | 0.404 (0.389–0.417) |
| `packed_vector3_array_create_index_read_write` | 4,425 | 1,936 | 0.438 (0.433–0.446) |
| `packed_vector4_array_create_index_read_write` | 4,379 | 2,069 | 0.473 (0.463–0.482) |
| `packed_color_array_create_index_read_write` | 4,755 | 2,084 | 0.438 (0.436–0.442) |
| `frame_mixed` | 717,477 | 453,386 | 0.632 (0.622–0.647) |
| `scene_churn` | 1,632,984 | 1,595,073 | 0.977 (0.947–1.020) |
| `data_pipeline` | 935,534 | 810,075 | 0.866 (0.856–0.874) |

- 25 个场景的几何平均都小于 1。
- `object_return_first_materialization`（2 组大于 1）、`node_parent_destroy`（1 组为 1.113）、`scene_churn`（1 组为 1.020）的组间结果不一致。`object_return_first_materialization` 和 `scene_churn` 与 1 的差距（1.4% 和 2.3%）和这次运行单场景 A/A 的偏差（最大 2.4%）大小相近。

**shipping 发布包运行**（GodotTSX 使用导出的 shipping 发布包）

| 场景 | GodotJS（ns/次） | GodotTSX（ns/次） | GodotTSX 耗时 ÷ GodotJS 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 2,477 | 2,136 | 0.862 (0.837–0.882) |
| `object_return_first_materialization` | 22,110 | 20,302 | 0.918 (0.908–0.931) |
| `object_identity_cache_hit` | 158.4 | 118.3 | 0.747 (0.721–0.773) |
| `object_explicit_free` | 1,124 | 902.7 | 0.803 (0.761–0.857) |
| `node_parent_destroy` | 3,197 | 2,703 | 0.846 (0.803–0.875) |
| `method_call` | 94.42 | 66.43 | 0.704 (0.678–0.732) |
| `property_get_set` | 189.0 | 139.5 | 0.738 (0.726–0.768) |
| `vector3_write` | 775.3 | 141.1 | 0.182 (0.177–0.186) |
| `builtin_vector_method` | 725.0 | 10.16 | 0.014 (0.014–0.014) |
| `signal_callback` | 379.9 | 355.7 | 0.936 (0.869–1.055) |
| `array_create_push_get_mutate` | 2,879 | 1,757 | 0.610 (0.590–0.623) |
| `dictionary_create_set_get_mutate` | 3,885 | 3,032 | 0.780 (0.773–0.802) |
| `packed_byte_array_create_index_read_write` | 1,138 | 710.3 | 0.624 (0.610–0.649) |
| `packed_int32_array_create_index_read_write` | 1,184 | 709.9 | 0.600 (0.576–0.614) |
| `packed_int64_array_create_index_read_write` | 1,373 | 827.4 | 0.603 (0.595–0.616) |
| `packed_float32_array_create_index_read_write` | 1,202 | 809.0 | 0.673 (0.668–0.685) |
| `packed_float64_array_create_index_read_write` | 1,220 | 723.3 | 0.593 (0.578–0.609) |
| `packed_string_array_create_index_read_write` | 2,589 | 2,110 | 0.815 (0.806–0.827) |
| `packed_vector2_array_create_index_read_write` | 3,719 | 1,639 | 0.441 (0.434–0.447) |
| `packed_vector3_array_create_index_read_write` | 3,825 | 1,802 | 0.471 (0.467–0.476) |
| `packed_vector4_array_create_index_read_write` | 3,881 | 1,921 | 0.495 (0.488–0.507) |
| `packed_color_array_create_index_read_write` | 4,147 | 1,937 | 0.467 (0.453–0.480) |
| `frame_mixed` | 650,347 | 420,289 | 0.646 (0.625–0.670) |
| `scene_churn` | 1,519,151 | 1,375,331 | 0.905 (0.886–0.913) |
| `data_pipeline` | 859,411 | 740,982 | 0.862 (0.836–0.883) |

- 25 个场景的几何平均都小于 1。`signal_callback` 有 1 组为 1.055。
- 这次运行和 release 运行是两次独立的运行，GodotJS 基准进程不同，两张表的耗时不互相比较。

### 4.2 GodotTSX 与 GDScript（宿主 A）

| 场景 | GDScript（ns/次） | GodotTSX（ns/次） | GodotTSX 耗时 ÷ GDScript 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | :--- |
| `object_create_free` | 1,345 | 2,342 | 1.742 (1.713–1.785) |
| `object_return_first_materialization` | 19,007 | 20,821 | 1.095 (1.069–1.127) |
| `object_identity_cache_hit` | 83.38 | 119.8 | 1.437 (1.392–1.451) |
| `object_explicit_free` | 411.3 | 959.5 | 2.333 (2.253–2.388) |
| `node_parent_destroy` | 1,542 | 3,065 | 1.987 (1.884–2.340) |
| `method_call` | 38.77 | 64.82 | 1.672 (1.648–1.703) |
| `property_get_set` | 158.8 | 140.0 | 0.882 (0.822–0.957) |
| `vector3_write` | 121.6 | 137.7 | 1.132 (1.063–1.162) |
| `builtin_vector_method` | 40.98 | 9.43 | 0.230 (0.228–0.232) |
| `signal_callback` | 204.0 | 348.8 | 1.710 (1.664–1.753) |
| `array_create_push_get_mutate` | 984.8 | 1,610 | 1.635 (1.573–1.719) |
| `dictionary_create_set_get_mutate` | 1,001 | 2,091 | 2.089 (2.049–2.131) |
| `packed_byte_array_create_index_read_write` | 276.2 | 752.7 | 2.726 (2.661–2.834) |
| `packed_int32_array_create_index_read_write` | 252.0 | 799.3 | 3.172 (3.118–3.267) |
| `packed_int64_array_create_index_read_write` | 255.3 | 898.4 | 3.519 (3.363–3.610) |
| `packed_float32_array_create_index_read_write` | 258.5 | 730.8 | 2.827 (2.780–2.867) |
| `packed_float64_array_create_index_read_write` | 258.8 | 743.5 | 2.873 (2.735–3.002) |
| `packed_string_array_create_index_read_write` | 739.3 | 2,066 | 2.794 (2.759–2.866) |
| `packed_vector2_array_create_index_read_write` | 353.8 | 1,575 | 4.452 (4.359–4.560) |
| `packed_vector3_array_create_index_read_write` | 389.0 | 1,753 | 4.507 (4.422–4.558) |
| `packed_vector4_array_create_index_read_write` | 434.5 | 1,874 | 4.313 (4.190–4.476) |
| `packed_color_array_create_index_read_write` | 456.6 | 1,874 | 4.104 (4.017–4.141) |
| `frame_mixed` | 359,008 | 421,574 | 1.174 (1.158–1.188) |
| `scene_churn` | 974,373 | 1,493,947 | 1.533 (1.492–1.578) |
| `data_pipeline` | 372,564 | 772,186 | 2.073 (2.045–2.098) |

- GodotTSX 在 23 个场景更慢，5 组结果都大于 1；在 `property_get_set` 和 `builtin_vector_method` 更快，5 组结果都小于 1。
- 10 个 packed 场景的比值在 2.726 到 4.507 之间。

### 4.3 GodotTSX 与 C#、GDScript（宿主 B）

| 场景 | C#（ns/次） | GDScript（ns/次） | GodotTSX（ns/次） | GodotTSX 耗时 ÷ C# 耗时（小于 1 表示 GodotTSX 更快） | GodotTSX 耗时 ÷ GDScript 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | ---: | :--- | :--- |
| `object_create_free` | 2,071 | 1,232 | 2,226 | 1.075 (1.025–1.104) | 1.806 (1.783–1.839) |
| `object_return_first_materialization` | 20,737 | 17,505 | 18,775 | 0.905 (0.881–0.926) | 1.073 (1.051–1.096) |
| `object_identity_cache_hit` | 40.04 | 72.33 | 121.8 | 3.043 (2.901–3.194) | 1.685 (1.578–1.819) |
| `object_explicit_free` | 1,002 | 368.6 | 899.9 | 0.898 (0.858–0.919) | 2.441 (2.242–2.709) |
| `node_parent_destroy` | 2,876 | 1,368 | 2,682 | 0.932 (0.866–0.963) | 1.960 (1.879–2.053) |
| `method_call` | 9.17 | 34.46 | 72.46 | 7.905 (7.317–8.221) | 2.103 (1.808–2.294) |
| `property_get_set` | 14.40 | 145.0 | 149.2 | 10.362 (9.683–11.256) | 1.029 (0.921–1.139) |
| `vector3_write` | 46.22 | 131.0 | 187.0 | 4.045 (3.882–4.176) | 1.428 (1.339–1.503) |
| `builtin_vector_method` | 3.85 | 37.14 | 9.67 | 2.510 (2.411–2.642) | 0.260 (0.244–0.282) |
| `signal_callback` | 144.7 | 195.3 | 331.2 | 2.289 (2.191–2.411) | 1.696 (1.632–1.789) |
| `array_create_push_get_mutate` | 6,088 | 886.5 | 1,654 | 0.272 (0.258–0.293) | 1.866 (1.790–2.073) |
| `dictionary_create_set_get_mutate` | 4,784 | 905.3 | 1,861 | 0.389 (0.380–0.401) | 2.056 (2.021–2.120) |
| `packed_byte_array_create_index_read_write` | 未测 | 257.0 | 784.8 | 未测 | 3.053 (3.019–3.094) |
| `packed_int32_array_create_index_read_write` | 未测 | 224.5 | 793.4 | 未测 | 3.534 (3.411–3.774) |
| `packed_int64_array_create_index_read_write` | 未测 | 231.6 | 917.2 | 未测 | 3.960 (3.782–4.375) |
| `packed_float32_array_create_index_read_write` | 未测 | 234.8 | 814.1 | 未测 | 3.467 (3.340–3.667) |
| `packed_float64_array_create_index_read_write` | 未测 | 236.5 | 808.2 | 未测 | 3.418 (3.318–3.530) |
| `packed_string_array_create_index_read_write` | 未测 | 714.4 | 2,118 | 未测 | 2.965 (2.895–3.108) |
| `packed_vector2_array_create_index_read_write` | 未测 | 322.7 | 1,695 | 未测 | 5.251 (5.088–5.346) |
| `packed_vector3_array_create_index_read_write` | 未测 | 334.7 | 1,886 | 未测 | 5.635 (5.403–5.906) |
| `packed_vector4_array_create_index_read_write` | 未测 | 378.8 | 2,043 | 未测 | 5.391 (5.201–5.873) |
| `packed_color_array_create_index_read_write` | 未测 | 405.3 | 2,023 | 未测 | 4.991 (4.793–5.256) |
| `frame_mixed`（C# 工作内容不同） | 240,764 | 308,617 | 432,423 | 1.796 (1.741–1.833) | 1.401 (1.339–1.444) |
| `scene_churn` | 1,163,851 | 886,822 | 1,422,934 | 1.223 (1.180–1.250) | 1.605 (1.534–1.653) |
| `data_pipeline`（C# 工作内容不同） | 1,182,139 | 316,585 | 723,249 | 0.612 (0.602–0.633) | 2.285 (2.219–2.397) |

- C#：在可比的 13 个场景中，GodotTSX 在 8 个场景更慢，5 个场景更快，5 组结果的方向都一致。
- GDScript：GodotTSX 在 24 个场景更慢，只有 `builtin_vector_method` 更快。`property_get_set` 为 1.029，5 组在 0.921 到 1.139 之间，有的组大于 1，有的组小于 1。
- “未测”：这次运行中 C# 跳过了 10 个 packed 场景，原因见第 5 节。`frame_mixed` 和 `data_pipeline` 中 C# 的工作内容不同，比值只作参考。

### 4.4 推荐写法（宿主 B）

推荐写法只改动下面这些场景，其余 11 个场景两边运行相同的代码。数据来自“推荐写法（宿主 B）”这次运行，比较对象是同一次运行中的 GodotTSX a（默认写法）。

- `vector3_write`：在带类型的 TypeScript 模块中写 `rootNode.position = new Vector3(...)`，release 构建把它改写为标量写入，不分配 `Vector3` 对象。
- `builtin_vector_method`：对局部 `Vector3` 调用 `normalized()` 和 `dot()`，release 构建改写为局部浮点运算。
- 10 个 packed 场景：用 JS 数组代替引擎 `Packed*Array`。数值类型用 `Uint8Array(1)`、`Int32Array(1)`、`BigInt64Array(1)`、`Float32Array(1)`、`Float64Array(1)`；String 用 `string[]`；Vector2、Vector3、Vector4、Color 用长度 2 到 4 的 `Float32Array`。
- `frame_mixed`：Vector3 部分同上；PackedByteArray 部分改用 `Uint8Array(1)`；其余引擎调用不变。
- `data_pipeline`：Packed*Array 部分改用 `Uint8Array(1)`、`string[]` 和 `defineStruct` 游标（构建时内联）；Array、Dictionary、TypedArray 的引擎往返不变。

| 场景 | 默认写法（ns/次） | 推荐写法（ns/次） | 推荐写法耗时 ÷ 默认写法耗时（小于 1 表示推荐写法更快） |
| :--- | ---: | ---: | :--- |
| `vector3_write` | 171.2 | 127.6 | 0.746 (0.705–0.797) |
| `builtin_vector_method` | 9.31 | 1.72 | 0.185 (0.183–0.189) |
| `packed_byte_array_create_index_read_write` | 732.9 | 33.38 | 0.046 (0.043–0.047) |
| `packed_int32_array_create_index_read_write` | 728.3 | 34.26 | 0.047 (0.045–0.049) |
| `packed_int64_array_create_index_read_write` | 888.3 | 74.49 | 0.084 (0.079–0.086) |
| `packed_float32_array_create_index_read_write` | 770.9 | 34.84 | 0.045 (0.044–0.046) |
| `packed_float64_array_create_index_read_write` | 764.2 | 30.66 | 0.040 (0.039–0.043) |
| `packed_string_array_create_index_read_write` | 2,043 | 27.79 | 0.014 (0.013–0.014) |
| `packed_vector2_array_create_index_read_write` | 1,635 | 36.01 | 0.022 (0.021–0.023) |
| `packed_vector3_array_create_index_read_write` | 1,842 | 35.46 | 0.019 (0.019–0.020) |
| `packed_vector4_array_create_index_read_write` | 1,908 | 36.43 | 0.019 (0.018–0.020) |
| `packed_color_array_create_index_read_write` | 1,889 | 38.62 | 0.020 (0.020–0.021) |
| `frame_mixed` | 401,432 | 373,187 | 0.930 (0.916–0.949) |
| `data_pipeline` | 685,092 | 535,401 | 0.782 (0.767–0.800) |

- 两边代码相同的 11 个场景中，这个比值在 0.941 到 1.026 之间。所以两边相差 6% 以内的结果，不能归因于写法改动。
- packed 场景的推荐写法不创建引擎容器，和默认写法做的不是同一件事，见第 5 节。
- `builtin_vector_method` 的推荐写法结果可能受循环不变量外提影响，见第 5 节。

### 4.5 每帧回调

**宿主 A：GodotTSX、GodotJS、GDScript**

| 单元 | 节点数 | GodotJS（µs/帧） | GodotTSX（µs/帧） | GDScript（µs/帧） | GodotTSX 耗时 ÷ GodotJS 耗时（小于 1 表示 GodotTSX 更快） | GodotTSX 耗时 ÷ GDScript 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 538.4 | 549.1 | 189.1 | 1.020 (0.987–1.065) | 2.903 (2.809–2.967) |
| `empty` | 4000 | 2,293.6 | 2,686.9 | 861.2 | 1.171 (1.148–1.229) | 3.120 (2.967–3.221) |
| `method_call` | 1000 | 802.2 | 867.1 | 247.3 | 1.081 (1.052–1.130) | 3.506 (3.306–3.909) |
| `method_call` | 4000 | 3,218.3 | 3,702.1 | 1,083.3 | 1.150 (1.114–1.215) | 3.417 (3.244–3.622) |
| `signal_2arg` | 1000 | 325.6 | 420.6 | 204.0 | 1.292 (1.188–1.356) | 2.061 (2.013–2.125) |
| `signal_2arg` | 4000 | 1,414.3 | 1,809.8 | 967.6 | 1.280 (1.251–1.333) | 1.870 (1.808–1.960) |

- 6 个单元中 GodotTSX 都比 GodotJS 慢。`empty`（1000 节点）为 1.020，5 组在 0.987 到 1.065 之间，有 1 组小于 1。
- 6 个单元中 GodotTSX 都比 GDScript 慢。

**宿主 B：GodotTSX、C#、GDScript**

| 单元 | 节点数 | C#（µs/帧） | GDScript（µs/帧） | GodotTSX（µs/帧） | GodotTSX 耗时 ÷ C# 耗时（小于 1 表示 GodotTSX 更快） | GodotTSX 耗时 ÷ GDScript 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 185.9 | 192.5 | 669.9 | 3.604 (2.824–4.789) | 3.480 (2.904–4.229) |
| `empty` | 4000 | 709.0 | 830.5 | 2,784.7 | 3.928 (3.690–4.087) | 3.353 (3.123–3.653) |
| `method_call` | 1000 | 164.3 | 210.9 | 806.9 | 4.912 (4.648–5.299) | 3.825 (3.728–4.071) |
| `method_call` | 4000 | 779.6 | 1,039.2 | 3,763.0 | 4.827 (4.463–5.088) | 3.621 (3.394–3.885) |
| `signal_2arg` | 1000 | 80.2 | 178.2 | 404.7 | 5.048 (4.910–5.188) | 2.271 (2.130–2.378) |
| `signal_2arg` | 4000 | 360.3 | 1,083.7 | 2,120.1 | 5.884 (5.664–6.284) | 1.956 (1.640–2.181) |

- 6 个单元中 GodotTSX 都比 C# 和 GDScript 慢。
- `empty`（1000 节点）这个单元的 A/A 为 0.947，组间范围也较宽（2.824 到 4.789），误差比其他单元大。

---

## 5. 不可直接比较的项

- **C# 的 `frame_mixed` 和 `data_pipeline`**：C# 中 Packed*Array 部分用托管数组（`frame_mixed` 为 `List<byte>`，`data_pipeline` 为 `List<byte>`、`List<string>`、`List<Vector3>`、`List<Color>`），不调用引擎的 Packed*Array，工作内容与其他方不同。表中比值只作参考，不作快慢结论。
- **C# 的 packed 场景**：GodotSharp 没有引擎侧的 Packed*Array 容器类型，C# 的常规写法是托管数组 `T[]`，不调用引擎的 Packed*Array API。宿主 B 正式运行中 C# 跳过了这 10 个场景。
- **推荐写法的 packed 场景**：用 JS TypedArray（`Uint8Array` 等）、`string[]` 和 `Float32Array`，不创建引擎容器，也不经过引擎边界，与默认写法和 GDScript 的 Packed*Array 做的不是同一件事。如果拿它和 C# 的托管数组写法比较，比较的是 V8 与 .NET 各自的数组处理，与引擎交互无关；在补测推荐写法的那次运行中，C# 在部分轮次出现 GC 尖峰，本文没有给出这组对比。
- **`builtin_vector_method` 的推荐写法**：循环中的向量不变，每次迭代的计算结果相同。改写为局部浮点运算后，V8 可能把计算移到循环外，1.72 ns/次可能低于每次实际计算的成本。
- **GDScript 的 `object_return_first_materialization` 和 `object_identity_cache_hit`**：GDScript 没有脚本包装对象这一步，测到的工作比 JS 方案和 C# 少。
- **跨宿主、跨运行**：宿主 A 是自行编译的版本，宿主 B 是官方模板；每次运行的基准进程和机器负载也不同。不同表之间的耗时不直接比较。

---

## 6. 复现方法

以下命令都在仓库根目录、Windows 上执行。正式运行期间不要修改仓库文件：GodotJS 对比和 shipping 对比的工具会检查工作区，发现改动会让运行失败。

**前置构建**

```powershell
# V8 13.6.233.17 预编译库
npm run bootstrap:v8-backend
# 宿主 A：需要 .tools/godot-4.6.2-src 下的 Godot 4.6.2-stable 源码；脚本会按固定提交获取 GodotJS 源码
npm run build:windows-v8-canonical-common-host
# GodotTSX speed 运行时，以及同一源码的 test-probes 版本（GodotJS 对比运行会核对两者）
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed
node tools/native-runtime-build-toolchain/build-windows-v8.cjs --binding-profile=speed --test-probes
# shipping 运行时（compact 与 speed 两种配置）
npm run build:native-runtime-windows-shipping-v8
```

**GodotJS 对比（release）**

```powershell
# 工具默认使用 compact 配置，需要显式指定 speed；可加 --run-id <目录名>
npm run benchmark:windows-v8-canonical-mechanisms -- --binding-profile=speed
```

**GodotJS 对比（shipping）**

```powershell
# 1. 导出发布包并做不计时的准入检查（需要官方 Godot 4.6.2 编辑器，放置方法见 01 安装文档），输出 admission.json 的路径
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --admission
# 2. 正式运行：传入准入回执和一次已完成的 release 运行目录
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --formal <admission.json> <release 运行目录> [--run-id=<目录名>]
```

**参考组与每帧组**

```powershell
node tools/windows-v8-section17/run-reference-group.cjs --formal --host=host-a --run-id=<运行名>
node tools/windows-v8-section17/run-reference-group.cjs --formal --host=host-b --run-id=<运行名>
node tools/windows-v8-section17/run-per-frame-group.cjs --formal --host=host-a --run-id=<运行名>
node tools/windows-v8-section17/run-per-frame-group.cjs --formal --host=host-b --run-id=<运行名>
```

- 两个工具都支持 `--admission`（只做不计时的业务核对）和 `--pilot`（只跑一组 a/b 对照）。
- 两个工具在准备阶段会同时准备两个宿主的工程，所以只跑宿主 A 时也需要下面的宿主 B 文件和 .NET SDK。
- 参考组工具在本文宿主 A、宿主 B 两次运行之后加入了推荐写法进程，并让 C# 以托管数组运行 10 个 packed 场景。现在执行 `--formal`，得到的进程组合与“推荐写法（宿主 B）”这次运行相同：宿主 A 为 4 个进程，宿主 B 为 5 个进程。

**宿主 B 的准备**

宿主 B 使用放在仓库之外的官方 Godot 4.6.2 .NET 版文件。工具默认读取仓库同级目录 `godot-4.6.2-dotnet`，也可以用环境变量 `GODOTTSX_HOST_B_ROOT` 指定其他目录。该目录需要包含：

- 从 [Godot 4.6.2 官方构建发布页](https://github.com/godotengine/godot-builds/releases/tag/4.6.2-stable) 下载的 `SHA512-SUMS.txt`、`Godot_v4.6.2-stable_mono_win64.zip`、`Godot_v4.6.2-stable_mono_export_templates.tpz`；
- 解压后的编辑器 `editor/Godot_v4.6.2-stable_mono_win64/Godot_v4.6.2-stable_mono_win64.exe`，以及同目录下的 `GodotSharp/Tools/nupkgs`；
- 解压后的导出模板 `export_templates/windows_release_x86_64.exe` 和 `export_templates/icudt_godot.dat`。

工具会核对 `SHA512-SUMS.txt` 中记录的两个压缩包校验和，以及编辑器和导出模板可执行文件的 SHA256。还需要安装 .NET SDK，并能在命令行中执行 `dotnet`。

---

上一篇：[`TS2CPP v2` 业务类与跨模块机器码编译规范](./10_ts2cpp_v2_gdclass_guide.md) ｜ 相关章节：[性能优化、`defineStruct` 与 `ts2cpp`](./06_performance_and_aot.md) ｜ 返回首页：[文档总目录](../README.md)
