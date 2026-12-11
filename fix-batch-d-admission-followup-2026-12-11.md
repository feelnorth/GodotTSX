# D 批准入复核

截至本次准入，E1 speed release 与 shipping 正式进程数均为 0。产品仍使用 93.349 所列的 13 个原生产物。R3 全量商业安全门禁待审核者运行。

## 交审验证

最终代码提交为 `df8bf8da5ab559a761fb5a7913d12a6691f4151f`。两个 npm 门禁在该提交上依次运行。相对于上一轮审核的 `a28c19ad`，R3 修复全部位于 `tests/`，产品编译器与原生代码沿用已审核版本。

| 命令 | 退出码 | 可核对的结果 |
| --- | ---: | --- |
| `npm test` | 0 | 末项 Windows V8 soak 通过，100 个样本、50,000 次派发。日志为 `.generated-checks/d-admission-followup/npm-test-repro-final.log` |
| `npm run test:high-performance-path-gates` | 0 | 4 份 Windows、Android 发版库通过品牌扫描，末项 C16 帧级检查通过。日志为 `.generated-checks/d-admission-followup/high-performance-repro-final.log` |
| `node tests/aot-msvc-operands-regression.cjs --msvc --basketball` | 0 | 快速正负例、完整 PE 相等、真实篮球 AOT 子检查通过。日志为 `.generated-checks/d-admission-followup/r3-operands-repro.log` |
| shipping 包 `--check-admission` | 0 | 只读复核回执、包内文件和 25 项业务结果。正式样本 0 |
| `node tests/v8-native-variant-hotpath-regression.cjs` | 1 | 独立的非阻塞回归停在第 133 行，要求调用方函数体含 `IsUndefined()`。具体转换已委托给共享实现，原断言按工单保留 |
| `npm run test:windows-v8-commercial-security`（完整 R3） | 待审核者运行 | 审核者在交审提交上复跑 |

商业对比的 contract、report 和 workload-source 三个独立回归分别退出 0。`test:project-doc-status` 和 `test:source-chinese-readability` 均退出 0。固定 MSVC 对照在已提交的 `df8bf8da` 上另跑 `--msvc` 也退出 0，完整 PE 的 SHA256 与含篮球的组合命令一致。[Variant 现有断言](tests/v8-native-variant-hotpath-regression.cjs#L133) · [转换实现](native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp#L18126)

## R3 与发版库扫描

| 项目 | 提交 | 实测 |
| --- | --- | --- |
| Android、Windows 品牌字节扫描 | `6ee918fa` | ASCII、UTF-16LE、UTF-16BE 大小写变体及奇地址均覆盖。独立出现、贴在基线前后及只覆盖部分基线的反例均被拒绝。Windows、Android 各两份实际发版库通过 |
| Variant 创建路径 | `c4341c6a` | `NewBackingStore` 断言只检查包装器创建函数。单跑仍退出 1，停在后续要求 `try_v8_scalar_value_to_godot_variant` 本体包含 `IsUndefined()` 的既有断言。该函数现在委托给 `convert_v8_scalar_to_variant_sink`。工单要求保留其余断言，此项独立于默认门禁 |
| R3 篮球 AOT 子检查 | `58430908`、`5c158170`、`df8bf8da` | 最终快速单测、跨秒 MSVC 逐字节对照和篮球子检查均退出 0 |

R3 在 `a28c19ad` 的审核记录是退出 1。日志 `.generated-checks/r3-d-batch.log` 记录了 `Expected 0 int3 (0xCC) alignment padding runs in .text, got 1`。独立编译的第 15 个篮球 PE 位于 `.generated-checks/d-admission-followup/aot-readonly-QZFGL0/14/business.bin`，SHA256 为 `e58ccdbd7ac1b739a7e2ad96183f4dbda0d289e4abc7e8a98d0c25d823be86a9`。审核者核对了文件偏移 8008，即 `.text+0x1b48`。测试用固定指令 `48 8b 0d cc cc 00 00` 覆盖了同一 RIP 位移。

第 15 个样本保存了业务 PE、机器码清单和导出函数区间，链接 MAP 未随样本保留。新测试在同一次编译中取得 MSVC 机器码清单、原始 DLL 和生产链接器已经写出的 MAP。编译器可以重试，每次读取新 PE 都会清空前一次 MAP，随后只接受同目录本轮读取的 MAP。缺少最终 MAP 的回归用例被拒绝。每一段连续两个以上的 `0xCC` 都需要唯一的函数地址与清单指令，整段字节必须处于该指令的立即数或位移内。函数间间隙、节尾、相邻两条 `int3`、操作数与下条指令拼接、清单无法定位这五类负例全部被拒绝。另外覆盖了符号折叠和指令字节不一致。收集器在 `finally` 中恢复 `_CL_`、文件读取函数并清理临时清单。

在 `5c158170` 上复跑时，固定 MSVC 夹具的完整 PE 相等断言曾退出 1。原先两次链接恰好同秒，未检出本机 MSVC 14.51.36231 以 `LNK4044` 忽略 `/TIMESTAMP:12345`。两次都关闭清单、跨秒链接时也出现了差异。文件偏移 200 是 COFF 头时间戳，1540 是 `.rdata` 中调试目录项的时间戳，两个时间戳随链接时间同时变化。原始对照保存在 `.generated-checks/d-admission-followup/operand-pe-control-5nJG0x/`。

`df8bf8da` 在固定夹具两侧都启用 MSVC 编译和链接的 `/Brepro`，并将被忽略的选项视为测试失败。两次关闭清单的链接跨过一个时钟秒，再开启清单链接一次。三份完整 PE 逐字节相同，SHA256 均为 `2b29daf9a9e328fe564881364388ea164a1d79dba57078d847a9be90c2a9208c`，在文件偏移 1025 唯一确认了 `mov` 立即数中的两个字节。实际篮球编译沿用生产选项。最终命令 `node tests/aot-msvc-operands-regression.cjs --msvc --basketball` 退出 0，该次随机篮球 PE 的 SHA256 为 `23ee33631692789815d0f2c9f11a08d98346b76c3fc9089cb7666aea65845a29`，自身含 0 段连续标记。早先完整门禁的失败样本已被门禁清理。[子检查](tests/aot-msvc-operands-regression.cjs) · [字节判定](tests/helpers/aot-msvc-operands.cjs)

## 帧测量的环境与复现

测量夹具和真实导出入口在 `659fc674`，release 调用栈及调试状态对照在 `002e2be3`，逐帧归档和失败记录在 `f47a3487`。2026-12-11 09:21:43 开始本机测量时，可用物理内存为 11,922,992 / 33,423,292 KiB。Windows 性能计数器当时报告 D 盘活动时间 0%、队列 0，E 盘活动时间 140%、队列 2，进程清单中没有正在运行的构建。启动快照在 `.generated-checks/d-admission-followup/frame-machine.json`。13:07 在 4,000 节点进程执行期间再次检查，可用内存为 5,655,336 KiB，D、E 两盘在该次观测中的活动时间与队列均为 0。

以下命令从当前原生产物准备夹具。官方编辑器使用开发包，非 shipping 模板实际执行 Godot 导出，shipping 通过 SDK 导出并加载加盖后的 DLL。共同宿主使用 E1 speed release 的脚本启动方式。35 种运行方式和脚本层的组合均通过短冒烟。下文的帧时间全部来自随后独立启动的测量进程。

```powershell
foreach ($bindingProfile in @('compact','speed')) {
    foreach ($frameFlavor in @('release','template','shipping','probes')) {
        node tests/v8-query-benchmark.cjs $bindingProfile $frameFlavor --frame-project --prepare-only
        if ($LASTEXITCODE -ne 0) { throw "Failed to prepare $bindingProfile $frameFlavor" }
    }
}
node tests/v8-frame-dispatch-benchmark.cjs --smoke
node tests/v8-frame-dispatch-benchmark.cjs --measure
```

每帧在 Main 开始时读取微秒时钟，在 Finish 进入回调时再次读取。连续 60 帧预热后保留 180 个回调区间，同时保留 180 个相邻帧间隔。最后逐个核查工作节点的处理状态、优先级及累计值。采样和诊断使用独立进程。三次诊断窗口中，临时共同宿主工程在创建测量场景前等待诊断结束，之后才开始预热和计时。已复核恢复后的启动脚本与仓库夹具 SHA256 相同，均为 `57675ceb62c913aa5dc2b93bb5fa2ac1cfd39de84f8571cf2039bec62831ca2a`。

E7 共 105 种组合，每种分三轮各启动一个独立进程。P7 在其中四种配置上另加开启 Fast API 的三轮，共计划 327 项。第 80 项（speed shipping、空回调、4,000 节点）在写出帧数据前以 `3221226505`（`0xc0000409`）退出，输出为 `[E_ENV_799]`。最初的启动器未记录该进程的 PID 和开始时间。相同 EXE、DLL、PCK 的第二轮、第三轮以及最后的补测（PID 8120）均完成 180 帧和 4,000 个节点的业务校验。首次退出的具体原因未确定。

保留首次失败后，原计划汇总退出 1，`--supplement` 补测退出 0，报告校验退出 0。328 次启动中有 327 份有效记录，每种组合均有 3 份，合计 58,860 帧。下列原始文件按实际发生顺序保存最初 327 次尝试，并在最后追加补测行。SHA256 为 `b149df0ca0f72a3300caffad7e82659bb193736fff6ebf55005dce74b2550310`。[逐配置 P50、P95、每节点耗时和宿主哈希](fix-batch-d-frames-2026-12-11.md) · [完整逐帧原始记录](fix-batch-d-frame-raw-2026-12-11.jsonl.gz)

用以下命令从本机记录生成交付文件。在独立临时目录复跑后，Markdown 和压缩原始数据均与提交文件逐字节一致。

```powershell
node tests/helpers/v8-frame-dispatch-report.cjs .generated-checks/v8-frame-dispatch/measure-QcKIrB fix-batch-d-frames-2026-12-11.md fix-batch-d-frame-raw-2026-12-11.jsonl.gz
```

## P7 帧中的 24 万次查询

提交 `70a9c3fd` 使用官方 Godot 4.6.2 编辑器和两份 test-probes DLL。每个配置分别运行 1,000 个节点只取原生节点和取节点后查询优先级两层，各自测量开、关两个状态。全程 240 帧，在相同帧边界、检查业务结果之前取快照。启动时连续读取两次快照，观测计数相同。八个进程的原始快照见 `.generated-checks/v8-frame-dispatch/route-counts-ePyi8v/records.json`，SHA256 为 `1761117c08d7104dfa85aa1c4702594cc3db5642fc263daf761595c705979c78`。

| Fast API 开启 | 查询调用总数 | 直接走 V8 普通回调 | 进入 CFunction 后执行普通校验 | 快路径成功 |
| --- | ---: | ---: | ---: | ---: |
| compact | 240,000 | 3,016 | 236,984 | 0 |
| speed | 240,000 | 506 | 239,494 | 0 |

关闭开关时，两种配置各有 240,000 次普通查询。打开后，普通路由计数仍各为 240,000。逐帧扣除只取原生节点的对照，再比较打开和关闭时的 `recordContextValidationCount`、`receiverResolveCount` 和 `callbackContextValidationCount`，三个差值在每一个观测点都相等。多出的一次校验来自 CFunction 冷入口捕获并解析当前有效接收者，随后才调用原来的方法。每个方法只缓存最近一次接收者的定位信息。1,000 个不同节点轮流调用同一方法，相邻接收者都不同，所以已走到 CFunction 的查询每次仍需冷校验。compact 到第 4 帧已有 984 次冷入口，speed 到第 1 帧已有 494 次。默认值继续关闭。[冷入口与接收者匹配](native/godottsx_runtime/backends/v8/v8_typed_bindings.cpp#L13655) · [逐帧对照](tests/v8-query-frame-route-diagnostic.cjs)

### 四个构建的帧间隔复测

1,000 个节点每帧各调用一次 `getProcessPriority2()`。每个开关状态有 3 个独立进程，共 540 帧。表中为 P50 / P95，单位为毫秒。

| 构建 | 关闭时回调区间 | 开启时回调区间 | 关闭时帧间隔 | 开启时帧间隔 |
| --- | ---: | ---: | ---: | ---: |
| compact 官方编辑器开发包 | 104.249 / 131.517 | 106.121 / 124.088 | 104.397 / 131.642 | 106.231 / 124.300 |
| compact 官方模板 shipping | 70.930 / 91.311 | 71.493 / 81.236 | 71.231 / 91.413 | 71.657 / 81.340 |
| speed 官方编辑器开发包 | 171.023 / 218.564 | 175.746 / 214.897 | 171.294 / 218.932 | 175.827 / 215.571 |
| speed 官方模板 shipping | 0.601 / 1.574 | 1.678 / 2.210 | 0.611 / 1.746 | 1.694 / 2.651 |

speed shipping 开启后的帧间隔中位数增加了 1.083 ms，Main 至 Finish 增加了 1.077 ms。四个构建开启后的帧间隔 P50 均较高，P95 的变化方向各异。四个构建均维持默认关闭。本次只复测了帧场景，热循环和前 100 次调用的实测值见原交审记录。[P7 初次测量](fix-batch-d-admission-2026-12-10.md)

## E7 的 1,000 节点分层结果

关闭 Fast API。表中数字为 Main 至 Finish 的 P50 / P95，单位为 ms/帧。每帧有 1,000 个节点，同一数值也表示每节点的微秒数。GDScript 对照每帧读一次节点优先级并累加，TS 查询层执行相同业务。

| 配置 | 运行方式 | 空回调 | 字段加一 | 取原生节点 | 查询优先级并累加 | GDScript |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| compact | 官方编辑器开发包 | 101.591 / 115.324 | 102.397 / 117.013 | 107.787 / 135.691 | 104.249 / 131.517 | 0.284 / 0.389 |
| compact | 官方模板 release | 95.371 / 108.091 | 98.081 / 119.046 | 101.120 / 121.940 | 99.350 / 118.506 | 0.192 / 0.247 |
| compact | 官方模板 shipping | 73.762 / 106.499 | 72.532 / 88.525 | 69.673 / 78.858 | 70.930 / 91.311 | 0.190 / 0.233 |
| speed | 官方编辑器开发包 | 174.163 / 213.980 | 171.874 / 226.849 | 182.330 / 228.597 | 171.023 / 218.564 | 0.282 / 0.391 |
| speed | 官方模板 release | 0.524 / 0.947 | 0.556 / 1.072 | 0.537 / 0.829 | 0.703 / 1.231 | 0.190 / 0.279 |
| speed | 官方模板 shipping | 0.451 / 0.772 | 0.467 / 0.894 | 0.473 / 0.880 | 0.601 / 1.574 | 0.192 / 0.294 |
| speed | E1 共同宿主 | 0.537 / 0.971 | 0.541 / 0.779 | 0.561 / 1.180 | 0.710 / 1.032 | 0.205 / 0.411 |

speed 的空函数在官方编辑器上已花费 174.163 ms，同一 DLL 在官方 release 模板上为 0.524 ms，在 E1 共同宿主为 0.537 ms。compact 的三个启动方式在空函数上也已花费 73.762–101.591 ms。四层脚本的结果将主要差距定位在每节点的生命周期派发，调用栈和调试状态进一步区分了两种构建的原因。

节点数从 100 增至 1,000、4,000 时，speed 官方编辑器的空回调区间中位数依次为 6.645、174.163、2,625.642 ms，折合每节点 66.450、174.163、656.4105 µs。相同三个规模下，compact 官方编辑器每节点为 91.900、101.591、103.471 µs，speed 官方 release 模板为 0.500、0.524、0.686 µs，E1 共同宿主为 0.540、0.537、0.715 µs。节点数增大时每节点开销同步大幅增加的现象集中在 speed 编辑器。

## E7 官方编辑器的 release 采样

在官方编辑器上让 1,000 个节点运行空 `_process`。每个配置先预热 60 帧，再单独为后续 40 帧采集 Windows ETW CPU 栈。compact 主线程取得 4,101 个样本，speed 取得 7,043 个。采样只覆盖这两份开发运行的 release DLL。进程分别为 40640、25496。两份 ETL 的 `xperf -a tracestats` 均报告丢失缓冲区和事件为 0。

下表按当前运行时源码能定位的函数排列，每个样本对栈中同一函数最多计一次。数字包含子调用，所以各行可以重叠。名称来自已构建 MSVC 对象的函数机器码与实际 DLL 的 x64 unwind 范围对照，排除 COFF 明确标记的重定位字段。compact 的 `call_typed_lifecycle` 在保留的对象中有一份旧类名的同形实现，两者的方法名和形参相同。官方编辑器的宿主函数另外列在表后。

| 顺位 | compact 函数及源码 | 样本 | speed 函数及源码 | 样本 |
| ---: | --- | ---: | --- | ---: |
| 1 | [notification_func](native/godottsx_runtime/godot/godottsx_script_instance.cpp#L931) | 3,995 | [call_func](native/godottsx_runtime/godot/godottsx_script_instance.cpp#L459) | 6,968 |
| 2 | [call_typed_lifecycle](native/godottsx_runtime/core/godottsx_runtime.cpp#L5257) | 3,986 | [call_typed_delta_lifecycle_fast](native/godottsx_runtime/core/godottsx_runtime.cpp#L5073) | 6,959 |
| 3 | [call_typed_lifecycle_internal](native/godottsx_runtime/core/godottsx_runtime.cpp#L5565) | 3,959 | [call_typed_lifecycle_internal](native/godottsx_runtime/core/godottsx_runtime.cpp#L5565) | 6,920 |
| 4 | [call_runtime_function_at_safepoint](native/godottsx_runtime/core/godottsx_runtime.cpp#L969) | 1,904 | [materialize_fast_script_records](native/godottsx_runtime/core/godottsx_runtime.cpp#L3764) | 4,048 |
| 5 | [V8Runtime::call_function](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L2659) | 1,785 | [call_runtime_function_at_safepoint](native/godottsx_runtime/core/godottsx_runtime.cpp#L969) | 1,056 |
| 6 | [V8Runtime::call_function_internal](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L2805) | 1,783 | [V8Runtime::call_script_instance_function](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L2682) | 940 |
| 7 | [V8Runtime::dictionary_to_json](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L3871) | 908 | [V8Runtime::call_function_internal](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L2805) | 939 |
| 8 | [set_runtime_global_json_at_safepoint](native/godottsx_runtime/core/godottsx_runtime.cpp#L1080) | 704 | [prepare_registered_lifecycle_arguments](native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp#L843) | 465 |
| 9 | [V8Runtime::set_global_json](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L3036) | 700 | [make_script_instance_data](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L51) | 457 |
| 10 | [V8Runtime::evaluate_checked](native/godottsx_runtime/backends/v8/v8_runtime.cpp#L3257) | 389 | [set_runtime_global_json_at_safepoint](native/godottsx_runtime/core/godottsx_runtime.cpp#L1080) | 441 |

compact 的 `NOTIFICATION_PROCESS` 将 delta 装入 Variant，再通过通用生命周期入口派发。即使 JS 方法为空，运行时仍然构造事件和调试上下文，转换字典、序列化 JSON 并调用 V8。speed 在通用回调中，每次 `_process` 都满足 `!typed_input`，会调用 `materialize_fast_script_records()`。其中的循环遍历全部注册记录，对已物化记录仍执行 `script_records.has(kv.key)`。N 个节点各派发一次，单帧的记录检查数按 N² 增长。speed 样本中有 4,048 / 7,043 个主线程栈经过此函数（57.5%），其中 474 个指令指针直接落在函数体内。[compact 派发](native/godottsx_runtime/godot/godottsx_script_instance.cpp#L1016) · [通用生命周期入口](native/godottsx_runtime/core/godottsx_runtime.cpp#L5569) · [记录表遍历](native/godottsx_runtime/core/godottsx_runtime.cpp#L3803)

宿主映像保留的错误消息、函数名与源码路径可对照部分地址。speed 在 RVA `0x3a06f40` 的 622 个直接样本位于 Godot 的 `Dictionary::has`（`core/variant/dictionary.cpp:224`）。RVA `0x51e4fb0` 对应 `CowData::_unref`（`core/templates/cowdata.h:226`），compact、speed 分别有 360、613 个直接样本。compact 的 `Dictionary::_unref`（`core/variant/dictionary.cpp:355`）另有 122 个。宿主存在缺少符号名称的指令范围，保留原始地址供复核。

按指令指针直接落入扩展函数的次数计，compact 的 `make_v8_string` 为 48 次。speed 的 `materialize_fast_script_records` 为 474 次，`prepare_registered_lifecycle_arguments` 为 20 次，`drain_console_entries` 为 19 次。[字符串转换](native/godottsx_runtime/backends/v8/v8_string_conversion.cpp#L178) · [参数准备](native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp#L843) · [控制台队列](native/godottsx_runtime/backends/v8/v8_fast_console.cpp#L821)

原始 ETL 位于本机 `.generated-checks/v8-frame-dispatch/etw-fhIVnY/`。compact 的 `cpu.etl` SHA256 为 `8a70e47a77d6e5d5f7cb4505eac20dfce1ed6cdd936f9171c5bb56574d9030c0`，speed 为 `1ac24e152a992516372fc1777df54167c93e9a8188ac10c55783e07b9e5ca614`。各子目录的 `release-hotspots.json` 记录线程、函数起止 RVA、独占样本、含子调用样本和所有匹配符号。[采样入口](tests/v8-frame-dispatch-profile.cjs) · [ETW 与构建对象核对工具](tests/helpers/v8-frame-dispatch-etw.py)

### speed 为什么在官方编辑器上进入通用派发

另用五个独立进程运行同一份 speed release DLL 和 1,000 个空回调节点。第 5 至 12 帧记录回调区间，最后才读取调试状态。全部进程的业务派发数均为 13,003，V8 函数调用数均为 14,006。下表是定位原因的短对照，完整分层测量使用每进程 180 帧。

| 启动方式 | Godot debug build | V8 调试钩子 | 8 帧回调区间原始值（µs） | P50（ms） |
| --- | --- | --- | --- | ---: |
| 官方编辑器，默认设置 | 是 | 开 | 189641, 194448, 183388, 176606, 170464, 169303, 185054, 178799 | 178.799 |
| 官方编辑器，临时工程设置 `auto_start_cdp=false` | 是 | 关 | 1344, 1695, 1324, 1060, 663, 799, 550, 516 | 0.799 |
| 官方编辑器，使用共同宿主的脚本启动参数 | 是 | 开 | 169715, 171251, 167972, 166272, 170396, 167612, 171310, 181972 | 169.715 |
| 官方 Windows 模板导出的 release 包 | 否 | 关 | 2473, 1152, 694, 601, 548, 514, 491, 512 | 0.548 |
| E1 共同宿主，使用其实际脚本启动方式 | 否 | 关 | 1369, 585, 536, 532, 528, 515, 525, 549 | 0.532 |

Godot 在 `main/main.cpp:1444` 消费 `--headless`，随后在第 2171 行将剩余参数交给 OS。实测普通入口的 `OS.get_cmdline_args()` 为空，脚本入口只剩 `--script` 和资源路径。运行时默认依据 `is_debug_build()` 及该参数列表判断是否自动启动 CDP，因而在 headless 编辑器进程启用了调试钩子。调试钩子让 speed 缓存派发和 V8 快速生命周期入口退回通用路径。在同一个编辑器进程配置中仅关闭自动 CDP，空回调即恢复到亚毫秒区间。E1 的实际 release 宿主报告 `debugBuild=false`，本对照没有观察到编辑器的这项开销。[自动启动判断](native/godottsx_runtime/core/godottsx_runtime.cpp#L6926) · [CDP 启用调试钩子](native/godottsx_runtime/backends/v8/v8_inspector_debug.cpp#L638) · [缓存派发条件](native/godottsx_runtime/core/godottsx_runtime.cpp#L4854) · [V8 入口](native/godottsx_runtime/backends/v8/v8_lifecycle_dispatch.cpp#L1724)

这些对照可用 `node tests/v8-frame-dispatch-profile.cjs --health-only` 重现。最初用 100 个节点试运行辅助诊断时，官方模板拒绝通过 `--path` 打开松散工程，退出 1，日志为 `.generated-checks/d-admission-followup/dispatch-health.log`。上表五个进程采用 1,000 节点，官方模板在临时工程通过已有的 Windows 预设实际导出。最终命令退出 0，原始状态位于 `.generated-checks/v8-frame-dispatch/dispatch-health-KLcx8e/results.json`，SHA256 为 `344d7cabb846da44af1108157118b72ce4a1f43a3aa6e9c02165675654c1cbec`。

可供后续决策的修改有三项。自动启动 CDP 可依据实际使用的 DisplayServer 判断 headless，并保留显式调试选项优先。通用派发可按当前接收者物化业务记录，将整表遍历留给明确要求完整快照的入口。compact 可单独评估直接传递生命周期参数，减少每次回调的字典复制和 JSON 转换，同时复核异常、调试事件与资源清理合同。

## shipping 发版对比

提交 `26db456f`。准入使用单 GodotJS 模块共同宿主、正式 SDK 导出的 speed 字节码包和真实 shipping DLL。最终非计时冒烟在 PID 44820 上执行 25 个场景，退出 0。逐项对照 P4 release 的 40 轮，1,000 项场景名称、业务值和迭代次数全部一致。P4 对照文件为 `.generated-checks/windows-v8-public-gdextension-full-nontiming/routes-sFe1mn/release/route-results.json`，SHA256 为 `e1b1517944e075fc1ff8b9d2506571705b1af8d73acead5b0f2356955275c25b`。启动和退出的调度回执均为 `High`、亲和性 `0xfff`。本地回执为 `.generated-checks/windows-v8-canonical-commercial/shipping/admission-h4BtdV/admission.json`。

开发阶段还运行了一次非计时冒烟（PID 36104，退出 0），当时的程序尚未记录进程调度信息。该回执为 `.generated-checks/windows-v8-canonical-commercial/shipping/admission-JfNJ7x/admission.json`，SHA256 为 `65e410e8b6a8d667ec6ce153e0165f4da48d3eeb2bfd1b48c2a2ba9f85b2c16a`。两次使用相同的工作负载源码，25 项业务结果逐项相同。合计两次非计时启动，两组 E1 正式进程数和样本数均为 0。

| 证据 | SHA256 |
| --- | --- |
| 共同宿主及导出 EXE | `32ab03388cc6ac3d5855bb9754affbd7565b5549cd462b49b0f8bcbb40871d0d` |
| 原始 speed shipping DLL | `c33313bc065bff8bcef4d3610b34e149240f06c23d7b14191c75a57f02835ef6` |
| 原始 DLL 的 provenance 文件 | `eb1ab8a34e3672a50061fd5ec263bc0e8900c8720a07958428646e5b6b92bf4f` |
| 导出包中加盖后的 DLL | `4b5e2b5b9ba9a1a14bfb48c2bd95109c88e897510fdd40f878de9705cf5adff2` |
| PCK | `28320c6ea5fa76d7f958e755c04d7c425374e4d5b4a04b60feac74ce29aff883` |
| 本次准入回执 | `0010eaf9e0cde07710bdc1c81f71f90b0afa90fb0ce3b9c63dc013473f37a0d1` |

SDK 在导出前后核对所选基础 DLL 的 SHA256，导出回执记录包内 DLL 和 PCK 的 SHA256。只读准入检查再次核验这条关联、源码指纹、工作负载、EXE、PCK 与运行时文件，退出 0。两侧构建回执使用 V8 `13.6.233.17`，版本头文件 SHA256 均为 `7a945b923eec649417fc366a50b1439af006869ca764f37d1d07be15eed47802`。

**shipping 进程内 V8 版本和九个原生计数均为未验证。** 九项分别为 `wrapperAllocationCount`、`nativeCellCreateCount`、`releaseQueueDrainCount`、`reservedRecordCount`、`awaitingGcReleaseCount`、`recordAllocationCount`、`recordReuseCount`、`gcEnqueueCount`、`drainedRecordCount`。正式运行将对照同一个 release 进程位置、同一个场景的 20 个预热业务值和 20 个采样业务值，分别保留两侧原始耗时。GodotJS 复用 release 组的项目生成器、输入、版本检查和启动方式。五对进程按 GodotJS 先、GodotTSX 先、GodotJS 先、GodotTSX 先、GodotJS 先的顺序交替。

准入冒烟和只读检查的命令如下。第一条会创建一个新的临时导出目录。

```powershell
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --admission
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --check-admission .generated-checks/windows-v8-canonical-commercial/shipping/admission-h4BtdV/admission.json
```

审核通过后，两组各正式运行一次。预计每组 20–30 分钟，依据同规模上一次正式运行约 20 分 24 秒。执行前记录可用内存和 D、E 盘负载。任一进程失败或中断时保留已经产生的输入和输出，重跑需用户重新授权。以下命令本次均未执行。

```powershell
node tools/windows-v8-canonical-commercial/run-common-host-mechanisms.cjs --binding-profile=speed --typed-host-mode=public-gdextension --run-id d-20261211-speed-release
node tools/windows-v8-canonical-commercial/shipping-comparison.cjs --formal .generated-checks/windows-v8-canonical-commercial/shipping/admission-h4BtdV/admission.json .generated-checks/windows-v8-canonical-commercial/mechanism-runs/d-20261211-speed-release
```

GodotJS 子进程的参数为 `--headless --path <slot 工程> --quit-after 120 -- --godottsx-windows-v8-benchmark-core`。shipping 子进程在上述加盖 DLL 和 PCK 所在目录执行 `ShippingCase.exe --headless`。双方均使用上表共同宿主。工作负载计时边界仍然只围住场景调用，事务清理和逐轮业务检查在边界外执行。[shipping 准入与运行入口](tools/windows-v8-canonical-commercial/shipping-comparison.cjs) · [共同场景实现](tools/windows-v8-benchmark-core/godottsx-runner.cjs)
