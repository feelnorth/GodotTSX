# C 批阶段记录 · 2026-12-09

B 批验收提交为 `cd2fefbd`。C15 已在 `4cbc30cf` 修复。E5 已迁移 13 个回归入口，分两次提交，分别为 `e5295984` 和 `e0882dba`。复核显式销毁路径时发现了一个影响验收范围的问题，需要用户决定。E4 测量已完成。P3 待实施，E3 已确认链接器按修改时间选择缓存目录，草稿保存在本机。本记录供阶段复核。

## C15 · 两条记录回收路径

`recycle_record_on_owner_thread` 在完成可选 detach 后、调用 `advance_generation` 前无条件清除两个 Host ID、释放确认位和 Host key。两个 ID 使用 release 写入。正常分支仍调用 `reset_record_for_free_list`。普通 detach 和调用者已 detach 的路径共用这段逻辑。

`python tests/v8-arena-recycle-regression.py` 从当前源码提取回收函数、generation 上限及推进函数，编译独立 MSVC 用例。该用例已接入 `test:v8-speed-correctness`。下表的两条回收路径分别执行并得到相同结果。

| 初始 generation | 修改前的 Host ID / Host generation / key / 确认位 | 修改后 | 最终 generation | 耗尽 | 空闲列表条数 |
| ---: | --- | --- | ---: | --- | ---: |
| 11 | 0 / 0 / 0 / false | 0 / 0 / 0 / false | 12 | 否 | 1 |
| 4294967295 | 7 / 4294967295 / 42 / true | 0 / 0 / 0 / false | 0 | 是 | 0 |

修改前退出 1，两条耗尽路径都失败。修改后退出 0，四组通过。`tests/v8-typed-object-arena-regression.cjs` 直接读取当前源码后，原有的清零顺序断言也已通过。

## E5 · 显式 free 的准入范围待决定

工单 C15 按“耗尽后拒绝所有 receiver 校验”描述全局停用。在 `v8_free_direct_typed_godot_object` 中，已有 wrapper 的 token 经快照和地址检查，随后直接进入 `dispose_validated_receiver`。后者核对记录仍活跃、epoch、记录自身的 generation 和所有权，但没有检查对象区的 `generation_exhausted`。普通的 `record_context_valid` 和 `allocation_context_valid` 均检查该位。

独立 MSVC 用例编译了当前源码中的这两项普通检查、`binding_registry` 和 `dispose_validated_receiver`。输入为同一对象区里仍然存活的另一条记录，epoch 为 7，generation 为 11。用计数替身模拟销毁事务入口。两个 profile 均得到以下结果。

| 对象区耗尽 | 分配准入 | 普通 receiver 准入 | 显式 free 准入 | 销毁替身调用次数 |
| --- | --- | --- | --- | ---: |
| 否 | 通过 | 通过 | 通过 | 1 |
| 是 | 拒绝 | 拒绝 | 通过 | 1 |

以全局停用同时适用于显式 free 为预期，compact 和 speed 均退出 1。用例未启动 Godot、未实际销毁节点，也没有观察到耗尽记录被重用。以上四个生产函数、wrapper 快照与 free 回调的对应定义均与基线 `e29590f1` 相同。本机可运行 `python .generated-checks/batch-c-20261209/exhausted-explicit-free/run.py`，原始输出在同目录的 `result.log`。

待决定的是耗尽后对另一条合法记录调用 JS `free()` 应被拒绝，还是保留这个显式清理例外。内部 teardown 的行为是独立问题。现有断言已保留。

## C 批剩余验证

在提交 `e0882dba` 上逐一运行 13 个已迁移入口以及 C15 独立用例，退出码全部为 0。已迁移的 E5 回归覆盖 arena 回收、生成标量入口、Fast API、原生计划准入、参数分类、调用后状态刷新、异常定位和 lease。其余反向补丁链和全批门禁仍待处理。E5 全部迁移后还需在临时工作区给四个指定源文件加注释，再运行所有改过的静态测试。C 批原生运行库尚未重编，provenance、H1 安装和状态文档里程碑留待最终一次构建。R3 商业安全门禁为**待审核者运行**。

## E4 · Windows V8 speed 的帧间隔

同一场景在根节点下创建 100 或 1000 个挂载 `Moving.ts` 的节点，每个节点在 `_process` 中对导出字段 `ticks` 加一。预热 5 帧后按 `Time.get_ticks_usec()` 采集根节点相邻两次回调的间隔，持续至少 60 秒。逐一读取节点的计数，四组的最小值和最大值相等。分位数取排序后第 `ceil(p × 帧数)` 个样本。

| 运行方式 | 节点 | 采样秒数 | 帧间隔数 | 每节点回调计数 | p50 (ms) | p95 (ms) | p99 (ms) | 最大 (ms) |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| release | 100 | 60.008 | 6903 | 6908 | 7.376 | 15.728 | 26.021 | 197.162 |
| shipping | 100 | 60.003 | 8693 | 8698 | 6.900 | 6.943 | 7.862 | 25.291 |
| release | 1000 | 60.067 | 314 | 319 | 180.189 | 248.571 | 344.109 | 412.302 |
| shipping | 1000 | 60.001 | 8695 | 8700 | 6.898 | 6.933 | 7.000 | 17.096 |

**周期性。** 定义尖峰为严格大于本组 p99 的帧。shipping 两组各有 86 个尖峰；按 64 帧取模，最密集的相位各只有 6 个。相隔恰好 64 帧的尖峰对分别为 1 对和 0 对。release 两组各有 69 个和 3 个尖峰，相邻尖峰间隔分别为 1–729 帧和 1–5 帧。此次未观察到固定的 64 帧周期。帧采样没有记录内部函数调用次数，不能据此验证工单提到的“每 64 次调用”的机制。

**测量条件。** release 使用 Godot 4.6.2 官方控制台编辑器 headless 运行开发包，临时工程的 debug 库副本与 speed release DLL 的 SHA256 同为 `e724ccc57087a34aaeacc2638ca7afe3b07e18cd877512c7489e22cb2f653293`。shipping 由同一工程执行 `export-windows` 并禁用类 AOT，运行官方发版模板与 PCK，项目专用 DLL 的 SHA256 为 `e1f844d7be87d6c609770f7cdbead0c94597d9f87ff92ec9356954644bfecffc`。两种运行方式的宿主和脚本交付形式有差异。机器上同时有其他工程导出任务。结果描述两条实际运行路径；无法从帧间隔单独归因于 DLL、某个检查或机器负载。

本机复现命令为 `node .generated-checks/batch-c-20261209/measure-e4.cjs`。同目录的 `e4-{release,shipping}-{100,1000}.json` 保存每一帧的原始微秒值和节点计数。运行次序为 release/100、shipping/100、shipping/1000、release/1000。E4 只新增测量记录。
