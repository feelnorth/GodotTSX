# 性能对比：GodotTSX、GodotJS、GDScript 与 C#

[English](../en/11_performance_comparison.md) | **简体中文**

本文记录 GodotTSX 与另外三种 Godot 脚本方案在同一台 Windows 电脑上的实测结果：GodotJS、静态类型 GDScript、Godot C#（.NET）。其中宿主 B（GodotTSX 默认写法与推荐写法、C#、GDScript）的数据来自 2026-12-29 基于 `v0.1.2` 运行时的 2 次正式复测；宿主 A（GodotJS、GodotTSX、GDScript）的数据来自 2026-12-14 至 2026-12-15 优化前的 4 次正式运行。表中每个数字都由各进程的原始逐轮耗时计算得到，GodotTSX 更慢的结果同样完整列出。

只在同一宿主、同一次运行之内比较。不同宿主、不同运行之间的数字不直接比较，原因见第 2.2 节。

---

## 1. 结果概要

下文的比值都是“GodotTSX 耗时 ÷ 对方耗时”，小于 1 表示 GodotTSX 更快。

- **GDScript（宿主 B，2026-12-29 `v0.1.2`）**：
  - **默认写法**（不带类型标注的 JavaScript，不使用 `TypedArray`）：25 个场景几何平均 `1.311`（排除 10 个引擎 `Packed*Array` 场景后其余 15 个场景几何平均 `0.888`）。GodotTSX 在 6 个场景更快（`builtin_vector_method` `0.259`、`property_get_set` `0.264`、`frame_mixed` `0.495`、`method_call` `0.555`、`object_identity_cache_hit` `0.755`、`signal_callback` `0.972`），在 19 个场景更慢（9 个非 packed 场景 `1.059` 到 `2.062`，10 个引擎 `Packed*Array` 逐下标读写场景 `1.427` 到 `2.938`）。
  - **推荐写法**（带类型 TypeScript 启用局部向量标量化；packed 部分改用 JS `TypedArray`、`string[]` 与 `defineStruct` 游标，工作内容差异见第 5 节）：25 个场景几何平均 `0.360`（排除 10 个独立 packed 场景后其余 15 个场景几何平均 `0.742`）。GodotTSX 在 18 个场景耗时更低（8 个非独立 packed 场景 `0.048` 到 `0.949`，含 `frame_mixed` `0.440` 与 `data_pipeline` `0.902`；10 个独立 packed 场景 `0.048` 到 `0.336`），在 7 个场景更慢（`object_return_first_materialization` `1.054`、`array_create_push_get_mutate` `1.172`、`dictionary_create_set_get_mutate` `1.191`、`scene_churn` `1.234`、`object_create_free` `1.415`、`node_parent_destroy` `1.564`、`object_explicit_free` `2.146`）。
- **C#（宿主 B，2026-12-29 `v0.1.2`）**：
  - 在双方调用同一组引擎 API、工作内容直接可比的 13 个场景中（排除 10 个 packed 场景以及 `frame_mixed`、`data_pipeline`，原因见第 5 节），默认写法在 6 个场景更快（`array_create_push_get_mutate` `0.179`、`dictionary_create_set_get_mutate` `0.228`、`object_explicit_free` `0.723`、`node_parent_destroy` `0.838`、`object_return_first_materialization` `0.879`、`scene_churn` `0.967`），在 6 个场景更慢（`vector3_write` `3.544`、`property_get_set` `1.949`、`method_call` `1.857`、`signal_callback` `1.310`、`object_identity_cache_hit` `1.286`、`object_create_free` `1.086`）；`builtin_vector_method` 几何平均为 `0.891`，但 5 组范围跨 1（`0.682–2.511`，受 .NET 默认分层编译影响）。推荐写法将 `vector3_write` 降至 `1.802`，`builtin_vector_method` 降至 `0.165`（局部标量化后可能受循环不变量外提影响，见第 5 节）。
  - 在双方均以各自语言原生数组/集合代替引擎 `Packed*Array` 的 `frame_mixed`、`data_pipeline` 与 10 个独立 packed 场景中，推荐写法在 11 个场景耗时更低（`frame_mixed` `0.616`、`data_pipeline` `0.249`、9 个 packed 场景 `0.106` 到 `0.517`），在 `packed_byte_array_create_index_read_write`（`2.759`）更慢；25 个场景推荐写法 ÷ C# 几何平均为 `0.541`。
- **每帧回调（宿主 B，2026-12-29 `v0.1.2`）**：6 个单元（1000 / 4000 节点 × 3 种模式）中，GodotTSX 每帧耗时是 GDScript 的 `0.889` 到 `1.272` 倍（几何平均 `1.090`；其中 `signal_2arg` 在 1000 和 4000 节点下分别为 `0.941` 和 `0.889`，5 组均低于 GDScript；`empty` 为 `1.135` 和 `1.124`；`method_call` 为 `1.238` 和 `1.272`），是 C# 的 `1.299` 到 `2.602` 倍（几何平均 `1.755`）。
- **GodotJS 与宿主 A（2026-12-14 至 2026-12-15 优化前基线）**：release 运行中，25 个场景的 GodotTSX 耗时都低于 GodotJS，比值 `0.012` 到 `0.986`（其中 `object_return_first_materialization` `0.986`、`node_parent_destroy` `0.918`、`scene_churn` `0.977` 存在单组大于 1）；shipping 发布包运行中，25 个场景也都更低，比值 `0.014` 到 `0.936`（`signal_callback` `0.936` 有 1 组为 `1.055`）。同一批优化前宿主 A 运行中，每帧回调耗时是 GodotJS 的 `1.020` 到 `1.292` 倍。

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
| GodotTSX（宿主 B，`v0.1.2`） | 2026-12-29 宿主 B 复测使用的 Windows 运行时 DLL（`speed` 绑定配置，Windows 和 Android 上 V8 新工程的默认配置），SHA256 `45e283c60fe13071213c9887ca8d26e1195bb68ebec2fe4cf48d250fb2d5be38`，V8 13.6.233.17，由官方编辑器以宿主 B 为导出模板导出成发布包 |
| GodotTSX（宿主 A 优化前 release） | 2026-12-14/15 宿主 A 运行使用的 Windows 运行时 DLL（`speed` 配置），SHA256 `8afd9526b420b63617e211079ac8061ee560d6613e288bbdbf8d9edd96865804`，V8 13.6.233.17 |
| GodotTSX（宿主 A 优化前 shipping） | 2026-12-15 宿主 A shipping 运行使用的运行时 DLL（`speed` 配置），导出前的 SHA256 为 `128dd89969d338c56aa6fdf8fed14284dc8d22004b2bceeb78d0cb9a7587fa66`。由官方 Godot 4.6.2 编辑器以宿主 A 为导出模板导出成发布包：脚本以 V8 字节码存放在 PCK 中，包内的运行时 DLL 由导出流程从上述 DLL 生成（SHA256 `33077ed3cf1351daa74c2306e1119c3c7181d0eac81ee6ca827b630c08c28abe`），包内可执行文件就是宿主 A。发布包运行时不报告 V8 版本，13.6.233.17 取自构建记录 |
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
- 每次正式运行只采用第一次满足第 3.3 节同库对照有效判定的结果，不挑选场景。例外有两次：一是宿主 A 的 shipping 对比，第一次运行在第 4 组中止（运行期间仓库文件被修改，工作区一致性检查使一个 GodotJS 进程退出，未产生结果），随后用同一个发布包完整重跑了一次；二是 2026-12-29 宿主 B 参考组复测，第一次尝试的总 A/A 为 `0.9850`（低于有效下限 `0.99`），按规则整体判为无效并保留原始无效记录，随即完整重跑第二次（总 A/A `1.0001`），本文使用第二次的结果。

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
| 参考组（宿主 A，优化前） | 2026-12-15 | A | GodotTSX a、GodotTSX b、GDScript | GodotTSX | 1.0004 | 0.99–1.01 | 0.965–1.018 | 16%–47% |
| 每帧组（宿主 A，优化前） | 2026-12-15 | A | GodotJS a、GodotJS b、GodotTSX、GDScript | GodotJS | 0.9996 | 0.98–1.02 | 0.991–1.006 | 28%–41% |
| 参考组与推荐写法（宿主 B，`v0.1.2`） | 2026-12-29 | B | GodotTSX a、GodotTSX b、GodotTSX 推荐写法、C#、GDScript | GodotTSX | 1.0001 | 0.99–1.01 | 0.969–1.041 | 18%–51% |
| 每帧组（宿主 B，`v0.1.2`） | 2026-12-29 | B | GodotTSX a、GodotTSX b、C#、GDScript | GodotTSX | 0.9990 | 0.98–1.02 | 0.976–1.026 | 26%–78% |

- 上表 6 次正式运行的总 A/A 都在有效范围内，且没有任何单个场景或单元的 A/A 超出 `0.95–1.05`。
- 整机 CPU 占用是协调进程在每组运行期间统计的全部逻辑处理器平均占用，包括被测进程自己。每帧组取该组 6 个单元的平均。
- 2026-12-29 的宿主 B 参考组在同一轮中同时测量了默认写法（GodotTSX a/b）、推荐写法、C#（含以托管数组执行的 10 个 packed 场景）和 GDScript，第 4.3 节和第 4.4 节均取自这次运行。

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
- 每 13 帧为一段，每段第 1 帧丢弃。宿主 A（2026-12-15）先预热 60 个有效帧（5 段），宿主 B（2026-12-29）先预热 360 个有效帧（30 段），随后均计时 180 个有效帧（15 段）。各进程按段交替执行，每组的单元顺序轮换。结束时逐个核对节点的累加值。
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

### 4.2 GodotTSX 与 GDScript（宿主 A，2026-12-15 优化前基线）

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

### 4.3 GodotTSX 默认写法与 C#、GDScript（宿主 B，`v0.1.2`）

| 场景 | C#（ns/次） | GDScript（ns/次） | GodotTSX 默认（ns/次） | GodotTSX 默认 ÷ C#（小于 1 表示 GodotTSX 更快） | GodotTSX 默认 ÷ GDScript（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | ---: | :--- | :--- |
| `object_create_free` | 1,565 | 1,194 | 1,698 | 1.086 (1.033–1.130) | 1.422 (1.400–1.454) |
| `object_return_first_materialization` | 20,124 | 16,694 | 17,682 | 0.879 (0.856–0.897) | 1.059 (1.032–1.108) |
| `object_identity_cache_hit` | 39.40 | 67.09 | 50.66 | 1.286 (1.196–1.490) | 0.755 (0.703–0.865) |
| `object_explicit_free` | 1,016 | 356.1 | 734.5 | 0.723 (0.675–0.802) | 2.062 (1.986–2.102) |
| `node_parent_destroy` | 2,553 | 1,387 | 2,141 | 0.838 (0.770–0.877) | 1.544 (1.480–1.607) |
| `method_call` | 9.67 | 32.33 | 17.95 | 1.857 (1.790–2.014) | 0.555 (0.519–0.583) |
| `property_get_set` | 19.08 | 140.6 | 37.19 | 1.949 (1.413–2.682) | 0.264 (0.239–0.275) |
| `vector3_write` | 44.71 | 125.7 | 158.5 | 3.544 (3.352–3.756) | 1.261 (1.131–1.412) |
| `builtin_vector_method` | 10.55 | 36.29 | 9.40 | 0.891 (0.682–2.511) | 0.259 (0.255–0.264) |
| `signal_callback` | 142.2 | 191.7 | 186.3 | 1.310 (1.263–1.368) | 0.972 (0.942–0.998) |
| `array_create_push_get_mutate` | 5,506 | 826.5 | 985.5 | 0.179 (0.169–0.186) | 1.192 (1.169–1.213) |
| `dictionary_create_set_get_mutate` | 4,530 | 850.4 | 1,033 | 0.228 (0.223–0.234) | 1.214 (1.162–1.242) |
| `packed_byte_array_create_index_read_write`（C# 用托管数组） | 11.76 | 238.0 | 483.3 | 41.087 (36.951–44.284) | 2.030 (2.004–2.072) |
| `packed_int32_array_create_index_read_write`（C# 用托管数组） | 63.60 | 214.5 | 481.9 | 7.576 (7.201–7.977) | 2.246 (2.174–2.332) |
| `packed_int64_array_create_index_read_write`（C# 用托管数组） | 158.6 | 226.9 | 630.9 | 3.979 (3.281–4.386) | 2.780 (2.718–2.848) |
| `packed_float32_array_create_index_read_write`（C# 用托管数组） | 227.3 | 226.2 | 544.6 | 2.396 (2.317–2.514) | 2.407 (2.309–2.457) |
| `packed_float64_array_create_index_read_write`（C# 用托管数组） | 93.96 | 230.2 | 548.6 | 5.839 (5.541–6.119) | 2.383 (2.320–2.459) |
| `packed_string_array_create_index_read_write`（C# 用托管数组） | 312.8 | 697.3 | 995.2 | 3.182 (2.623–3.491) | 1.427 (1.370–1.457) |
| `packed_vector2_array_create_index_read_write`（C# 用托管数组） | 86.94 | 311.0 | 913.9 | 10.511 (8.207–25.104) | 2.938 (2.900–2.981) |
| `packed_vector3_array_create_index_read_write`（C# 用托管数组） | 115.1 | 325.1 | 901.4 | 7.830 (5.191–8.963) | 2.773 (2.674–2.858) |
| `packed_vector4_array_create_index_read_write`（C# 用托管数组） | 105.9 | 371.3 | 937.8 | 8.853 (8.672–8.962) | 2.526 (2.485–2.605) |
| `packed_color_array_create_index_read_write`（C# 用托管数组） | 156.7 | 396.5 | 962.6 | 6.142 (5.226–8.825) | 2.428 (2.308–2.624) |
| `frame_mixed`（C# 工作内容不同） | 213,648 | 299,263 | 148,138 | 0.693 (0.653–0.726) | 0.495 (0.481–0.524) |
| `scene_churn` | 1,105,113 | 871,515 | 1,068,904 | 0.967 (0.926–0.985) | 1.226 (1.175–1.262) |
| `data_pipeline`（C# 工作内容不同） | 1,104,633 | 304,396 | 347,771 | 0.315 (0.300–0.322) | 1.142 (1.113–1.179) |

- C#：在工作内容直接可比的 13 个场景中，GodotTSX 默认写法在 6 个场景更快（5 组都小于 1），在 6 个场景更慢（5 组都大于 1）；`builtin_vector_method` 几何平均为 `0.891`，但 5 组范围为 `0.682–2.511`（部分组内新启动的 C# 进程停留在 .NET 默认分层编译初阶层）。10 个 packed 场景、`frame_mixed` 和 `data_pipeline` 中 C# 使用托管数组而非引擎 `Packed*Array`（见第 5 节），与默认写法的引擎容器跨边界调用做的不是同一件事。
- GDScript：GodotTSX 默认写法在 6 个场景更快（5 组都小于 1），在 19 个场景更慢（5 组都大于 1）。

### 4.4 推荐写法（宿主 B，`v0.1.2`）

推荐写法只改动下面 14 个场景，其余 11 个场景与默认写法运行相同的代码。数据与第 4.3 节来自同一次宿主 B 正式运行（2026-12-29），因此可直接在同次运行内与默认写法、C# 和 GDScript 比较。

- `vector3_write`：在带类型的 TypeScript 模块中写 `rootNode.position = new Vector3(...)`，release 构建把它改写为标量写入，不分配 `Vector3` 对象。
- `builtin_vector_method`：对局部 `Vector3` 调用 `normalized()` 和 `dot()`，release 构建改写为局部浮点运算。
- 10 个 packed 场景：用 JS 数组代替引擎 `Packed*Array`。数值类型用 `Uint8Array(1)`、`Int32Array(1)`、`BigInt64Array(1)`、`Float32Array(1)`、`Float64Array(1)`；String 用 `string[]`；Vector2、Vector3、Vector4、Color 用长度 2 到 4 的 `Float32Array`。
- `frame_mixed`：Vector3 部分同上；PackedByteArray 部分改用 `Uint8Array(1)`；其余引擎调用不变。
- `data_pipeline`：Packed*Array 部分改用 `Uint8Array(1)`、`string[]` 和 `defineStruct` 游标（构建时内联）；Array、Dictionary、TypedArray 的引擎往返不变。

| 场景 | 默认写法（ns/次） | 推荐写法（ns/次） | 推荐 ÷ 默认 | 推荐 ÷ C# | 推荐 ÷ GDScript |
| :--- | ---: | ---: | :--- | :--- | :--- |
| `object_create_free` | 1,698 | 1,690 | 0.995 (0.970–1.024) | 1.080 (1.013–1.150) | 1.415 (1.360–1.479) |
| `object_return_first_materialization` | 17,682 | 17,598 | 0.995 (0.967–1.007) | 0.874 (0.862–0.883) | 1.054 (1.040–1.072) |
| `object_identity_cache_hit` | 50.66 | 52.05 | 1.027 (0.859–1.226) | 1.321 (1.225–1.474) | 0.776 (0.708–0.862) |
| `object_explicit_free` | 734.5 | 764.2 | 1.040 (0.931–1.137) | 0.752 (0.699–0.782) | 2.146 (1.956–2.258) |
| `node_parent_destroy` | 2,141 | 2,169 | 1.013 (0.984–1.037) | 0.849 (0.776–0.902) | 1.564 (1.491–1.606) |
| `method_call` | 17.95 | 18.42 | 1.026 (0.998–1.064) | 1.906 (1.823–2.047) | 0.570 (0.527–0.603) |
| `property_get_set` | 37.19 | 36.20 | 0.973 (0.929–1.025) | 1.897 (1.449–2.627) | 0.257 (0.245–0.264) |
| `vector3_write` | 158.5 | 80.58 | 0.509 (0.472–0.545) | 1.802 (1.720–1.928) | 0.641 (0.580–0.667) |
| `builtin_vector_method` | 9.40 | 1.75 | 0.186 (0.180–0.192) | 0.165 (0.123–0.468) | 0.048 (0.047–0.050) |
| `signal_callback` | 186.3 | 181.9 | 0.976 (0.937–1.027) | 1.279 (1.229–1.324) | 0.949 (0.907–0.967) |
| `array_create_push_get_mutate` | 985.5 | 968.7 | 0.983 (0.958–1.000) | 0.176 (0.168–0.184) | 1.172 (1.147–1.195) |
| `dictionary_create_set_get_mutate` | 1,033 | 1,013 | 0.981 (0.955–1.010) | 0.224 (0.218–0.229) | 1.191 (1.160–1.209) |
| `packed_byte_array_create_index_read_write` | 483.3 | 32.45 | 0.067 (0.066–0.068) | 2.759 (2.481–2.920) | 0.136 (0.133–0.139) |
| `packed_int32_array_create_index_read_write` | 481.9 | 32.85 | 0.068 (0.066–0.071) | 0.517 (0.492–0.537) | 0.153 (0.152–0.154) |
| `packed_int64_array_create_index_read_write` | 630.9 | 76.21 | 0.121 (0.115–0.131) | 0.481 (0.430–0.517) | 0.336 (0.327–0.359) |
| `packed_float32_array_create_index_read_write` | 544.6 | 31.46 | 0.058 (0.056–0.061) | 0.138 (0.135–0.141) | 0.139 (0.136–0.143) |
| `packed_float64_array_create_index_read_write` | 548.6 | 30.46 | 0.056 (0.054–0.057) | 0.324 (0.311–0.349) | 0.132 (0.128–0.140) |
| `packed_string_array_create_index_read_write` | 995.2 | 33.19 | 0.033 (0.033–0.034) | 0.106 (0.086–0.116) | 0.048 (0.046–0.050) |
| `packed_vector2_array_create_index_read_write` | 913.9 | 35.05 | 0.038 (0.037–0.039) | 0.403 (0.307–0.975) | 0.113 (0.110–0.115) |
| `packed_vector3_array_create_index_read_write` | 901.4 | 34.96 | 0.039 (0.038–0.041) | 0.304 (0.201–0.352) | 0.108 (0.103–0.116) |
| `packed_vector4_array_create_index_read_write` | 937.8 | 36.03 | 0.038 (0.037–0.040) | 0.340 (0.327–0.355) | 0.097 (0.095–0.100) |
| `packed_color_array_create_index_read_write` | 962.6 | 38.94 | 0.040 (0.039–0.041) | 0.248 (0.215–0.358) | 0.098 (0.095–0.102) |
| `frame_mixed` | 148,138 | 131,565 | 0.888 (0.850–0.912) | 0.616 (0.591–0.639) | 0.440 (0.415–0.452) |
| `scene_churn` | 1,068,904 | 1,075,859 | 1.007 (0.981–1.031) | 0.974 (0.942–0.991) | 1.234 (1.195–1.259) |
| `data_pipeline` | 347,771 | 274,596 | 0.790 (0.760–0.808) | 0.249 (0.239–0.258) | 0.902 (0.896–0.910) |

- 两边代码相同的 11 个场景中，“推荐 ÷ 默认”的几何平均在 `0.973` 到 `1.040` 之间，属于同进程测量波动范围。
- 10 个 packed 场景的推荐写法不创建引擎容器，与 GDScript 的引擎 `Packed*Array` 做的不是同一件事（与 C# 托管数组写法同属各自虚拟机的原生数组操作），详见第 5 节。
- `builtin_vector_method` 的推荐写法结果可能受循环不变量外提影响，详见第 5 节。

### 4.5 每帧回调

**宿主 A：GodotTSX、GodotJS、GDScript（2026-12-15 优化前基线）**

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

**宿主 B：GodotTSX、C#、GDScript（2026-12-29 `v0.1.2`）**

| 单元 | 节点数 | C#（µs/帧） | GDScript（µs/帧） | GodotTSX（µs/帧） | GodotTSX 耗时 ÷ C# 耗时（小于 1 表示 GodotTSX 更快） | GodotTSX 耗时 ÷ GDScript 耗时（小于 1 表示 GodotTSX 更快） |
| :--- | ---: | ---: | ---: | ---: | :--- | :--- |
| `empty` | 1000 | 152.6 | 177.9 | 201.8 | 1.323 (1.077–1.801) | 1.135 (1.094–1.280) |
| `empty` | 4000 | 707.2 | 817.7 | 918.7 | 1.299 (1.206–1.366) | 1.124 (0.980–1.175) |
| `method_call` | 1000 | 173.7 | 227.4 | 281.5 | 1.621 (1.516–1.788) | 1.238 (1.163–1.396) |
| `method_call` | 4000 | 787.4 | 977.0 | 1,242.5 | 1.578 (1.392–1.698) | 1.272 (1.163–1.427) |
| `signal_2arg` | 1000 | 65.6 | 177.9 | 167.4 | 2.551 (2.425–2.892) | 0.941 (0.912–0.998) |
| `signal_2arg` | 4000 | 291.2 | 852.4 | 757.9 | 2.602 (2.355–2.968) | 0.889 (0.839–0.946) |

- 6 个单元几何平均：GodotTSX ÷ C# 为 `1.755`，GodotTSX ÷ GDScript 为 `1.090`。
- 与 C# 相比，6 个单元中 GodotTSX 都更慢；与 GDScript 相比，`empty` 和 `method_call` 四个单元更慢（其中 `empty` 4000 节点有 1 组为 `0.980`），`signal_2arg` 两个单元更快（5 组均小于 1）。

---

## 5. 不可直接比较的项

- **C# 的 `frame_mixed` 和 `data_pipeline`**：C# 中 Packed*Array 部分用托管集合（`frame_mixed` 为 `List<byte>`，`data_pipeline` 为 `List<byte>`、`List<string>`、`List<Vector3>`、`List<Color>`），不调用引擎的 Packed*Array。它们与默认写法和 GDScript 做的不是同一件事；与同样改用语言原生数组/游标的推荐写法相比时，这一部分测到的是 V8 与 .NET 各自的内存操作加其余引擎调用。
- **C# 与推荐写法的 10 个 packed 场景**：GodotSharp 的常规写法是托管数组 `T[]`，推荐写法用 JS `TypedArray`（`Uint8Array` 等）、`string[]` 和 `Float32Array`。两者都不创建引擎侧 `Packed*Array` 容器，也不经过引擎边界，因此与默认写法和 GDScript 的引擎 `Packed*Array` 做的不是同一件事；推荐写法与 C# 在这 10 项上的比值反映的是 V8 与 .NET 各自的原生数组创建和下标读写（其中部分场景如 `packed_vector2_array` 的 C# 组间范围较宽，受 .NET 默认分层编译影响）。
- **`builtin_vector_method` 的推荐写法**：循环中的向量不变，每次迭代的计算结果相同。改写为局部浮点运算后，V8 可能把计算移到循环外，1.75 ns/次可能低于每次实际计算的成本。
- **GDScript 的 `object_return_first_materialization` 和 `object_identity_cache_hit`**：GDScript 没有脚本包装对象这一步，测到的工作比 JS 方案和 C# 少。
- **跨宿主、跨运行**：宿主 A 是 2026-12-14/15 自行编译的版本（运行优化前 DLL），宿主 B 是官方模板（2026-12-29 运行 `v0.1.2` DLL）；每次运行的基准进程和机器负载也不同。不同表之间的耗时不直接比较。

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
