# C 批阶段记录 · 2026-12-09

基于已通过 B 批审核的 `cd2fefbd`。E4 已测量，E5 触发工单规定的暂停条件。P3 尚未修改，E3 已核实链接器按目标文件修改时间选择缓存目录，修改草稿留在本机。C 批待继续，全批门禁尚未运行。

## E5 · generation 耗尽时的 Host 绑定标识

将 [arena 回归](tests/v8-typed-object-arena-regression.cjs) 的源码读取改成直接读取当前文件，保留原断言。该用例退出 1，停在 `recycleIdentity` 的顺序检查。它要求 detach 成功后清除记录对外发布的 Host runtime ID，再推进 generation。

在 [记录回收函数](native/godottsx_runtime/backends/v8/v8_typed_object_arena.cpp) 中，成功推进 generation 后才调用 `reset_record_for_free_list`。该函数负责清零 `host_binding_runtime_id`、`host_binding_generation` 和 `host_object_key`。若 generation 已经达到上限，回收函数把 `opaque.generation` 置零，设置 `generation_exhausted` 并提前返回。上限分支因此留有上次绑定的字段值。`git show 4e8d5b8c^:native/jsbradge_runtime/backends/v8/v8_typed_object_arena.cpp` 可核对先前实现，清零位于 `advance_generation` 之前。

在 Windows x64 上，从当前源码提取 `recycle_record_on_owner_thread`、`advance_generation` 和 token 上限，用 MSVC 编译独立用例。输入为 finalization 已完成、无 lease 或待清理队列的记录。夹具模拟成功 detach 和正常重置的字段写入。两次使用相同的 Host runtime ID 7、object key 42，以 Host 标识归零作为断言。

| 输入 generation | 退出时 generation | 已耗尽 | 加入 free list | Host runtime ID | Host generation | Host key |
| ---: | ---: | --- | --- | ---: | ---: | ---: |
| 11 | 12 | 否 | 是 | 0 | 0 | 0 |
| 4294967295 | 0 | 是 | 否 | 7 | 4294967295 | 42 |

独立用例退出 1。证据覆盖记录内部字段和提前返回顺序，未观察到错误派发或记录重用。原性质断言保留。按 E5，需先决定是否在独立的原生修复中恢复清零顺序，再继续测试迁移。

本机复核材料在 `.generated-checks/batch-c-20261209/`。执行 `node .generated-checks/batch-c-20261209/read-current-arena-test.cjs` 可在内存替换读取函数并复现原断言的失败。`check-recycle-input.py` 从当前源码生成独立用例，`check-recycle.cpp`、`check-recycle-result.log` 分别是编译输入和实测输出。这个用例只编译了独立夹具。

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
